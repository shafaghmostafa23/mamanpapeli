import {createHash,createHmac} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import path from 'node:path';
import type {DB} from './db.ts';
import {HttpError} from './core.ts';
import {combined,retry,retryAfter} from './resilience.ts';
import {digest} from './ocr/checkpoint.ts';

const types:Record<string,string>={pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',png:'image/png',svg:'image/svg+xml',gif:'image/gif',json:'application/json'};
const mime=(k:string)=>types[path.extname(k).slice(1)]??'application/octet-stream';
function validate(key:string){
 if(!/^(?:pdf|figures|avatars|assets|staff|formulas|pdf-pages\/\d+)\/[\w-]+\.[a-z0-9]+$/.test(key))throw Error('Invalid media key');
}
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const mac=(key:string|Buffer,s:string)=>createHmac('sha256',key).update(s).digest();
const encode=(s:string)=>encodeURIComponent(s).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
type Verb='GET'|'HEAD'|'PUT'|'DELETE';
type Options={endpoint:string;bucket:string;region:string;access:string;secret:string;environment:string;namespace?:'mamanpapeli/staging/uploads'|'mamanpapeli/uploads'};
export class S3 {
 private origin:string;
 constructor(private opts:Options,private transport:typeof fetch=fetch){
  if(opts.namespace && opts.namespace!==(opts.environment==='production'?'mamanpapeli/uploads':'mamanpapeli/staging/uploads'))throw Error('Invalid prefix');
  const u=new URL(opts.endpoint);
  if(u.protocol!=='https:' || u.origin!==opts.endpoint || !['staging','production'].includes(opts.environment)
    || !/^[a-z0-9][a-z0-9.-]+$/.test(opts.bucket)||!opts.access||!opts.secret||!opts.region)throw Error('Invalid storage configuration');
  this.origin=u.origin;
 }
 objectKey(key:string){validate(key);return (this.opts.namespace??this.opts.environment)+'/'+key}
 // SigV4 query authentication. Only return signed GETs to explicitly authorized consumers.
 private sign(method:Verb,key:string,now=new Date()){
  const o=this.opts, date=now.toISOString().replace(/[:-]|\.\d{3}/g,''),day=date.slice(0,8);
  const scope=day+'/'+o.region+'/s3/aws4_request';
  const uri='/'+o.bucket+'/'+this.objectKey(key);
  const query='X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential='+encode(o.access+'/'+scope)+'&X-Amz-Date='+date+'&X-Amz-Expires=180&X-Amz-SignedHeaders=host';
  const canonical=[method,uri,query,'host:'+new URL(this.origin).host+'\n','host','UNSIGNED-PAYLOAD'].join('\n');
  const signing=mac(mac(mac(mac('AWS4'+o.secret,day),o.region),'s3'),'aws4_request');
  const signature=mac(signing,['AWS4-HMAC-SHA256',date,scope,hash(canonical)].join('\n')).toString('hex');
  return this.origin+uri+'?'+query+'&X-Amz-Signature='+signature;
 }
 signedUrl(key:string){return this.sign('GET',key)}
 private async send(method:Verb,key:string,file?:string,range?:string){
  const size=file?(await stat(file)).size:0;
  return retry(async left=>{
   const signal=combined(AbortSignal.timeout(left));
   const headers:Record<string,string>={};
   if(file){headers['content-type']=mime(key);headers['content-length']=String(size)}
   if(range)headers.range=range;
   const res=await this.transport(this.sign(method,key),{method,signal,redirect:'error',headers,
     ...(file?{body:createReadStream(file),duplex:'half'}:{})} as RequestInit);
   if(res.ok || (method==='HEAD'&&res.status===404))return res;
   await res.body?.cancel();
   throw Object.assign(Error('object request failed'),{status:res.status,wait:retryAfter(res.headers.get('retry-after'))});
  },15000,e=>{
    const err=e as {status?:number;wait?:number;cause?:{code?:string}};
    return [429,502,503,504].includes(err.status??0)||['ECONNRESET','ETIMEDOUT','EAI_AGAIN'].includes(err.cause?.code??'') ? err.wait??0:null;
  });
 }
 async head(key:string){
  const r=await this.send('HEAD',key);
  return r.status===404?null:{size:Number(r.headers.get('content-length')),mime:r.headers.get('content-type')};
 }
 async get(key:string,range?:string){return this.send('GET',key,undefined,range)}
 async put(key:string,file:string,checksum:string){
  const r=await this.send('PUT',key,file);await r.body?.cancel();
  const remote=await this.get(key);
  if(!remote.body)throw Error('empty object');
  const h=createHash('sha256');
  for await(const chunk of remote.body as unknown as AsyncIterable<Uint8Array>)h.update(chunk);
  if(h.digest('hex')!==checksum)throw Error('object mismatch');
 }
 // No public delete route. Call only after the offline retention review.
 async delete(key:string){const r=await this.send('DELETE',key);await r.body?.cancel()}
}
export function remote(env=process.env){
 if(env.MEDIA_MODE!=='mirror')return;
 const environment=env.MEDIA_ENV??'';
 if(environment!=='staging')throw Error('Only staging mirror is enabled');
 return new S3({environment,namespace:'mamanpapeli/staging/uploads',endpoint:(env.MEDIA_ENDPOINT??'').replace(/\/$/,''),bucket:env.MEDIA_BUCKET??'',region:env.MEDIA_REGION??'us-east-1',
 access:env.MEDIA_ACCESS??'',secret:env.MEDIA_SECRET??''});
}
export async function publish(db:DB,root:string,key:string,store=remote()){
 validate(key);
 const file=path.join(root,key);
 const sha=await digest(file);
 const size=(await stat(file)).size;
 const provider=store?'s3':'local';
 const object=store?.objectKey(key)??key;
 const row=db.prepare('SELECT sha,provider,status FROM media WHERE path=?').get(key) as {sha:string;provider:string;status:string}|undefined;
 if(row?.sha===sha && row.status==='ready' && (!store || row.provider==='s3'))return key;
 if(row&&row.sha!==sha)throw Error('media collision');
 db.prepare("INSERT OR IGNORE INTO media(path,provider,object_key,mime,size,sha,status) VALUES(?,?,?,?,?,?,'pending')").run(key,provider,object,mime(key),size,sha);
 try{
   if(store)await store.put(key,file,sha);
   db.prepare("UPDATE media SET status='ready',provider=?,object_key=? WHERE path=? AND sha=?").run(provider,object,key,sha);
   return key;
 }catch{
   db.prepare("UPDATE media SET status='failed' WHERE path=? AND status!='ready'").run(key);
   throw new HttpError(503,'storage_unavailable','ذخیرهٔ فایل کامل نشد. وضعیت فایل‌های اخیر را بررسی کنید.');
 }
}
