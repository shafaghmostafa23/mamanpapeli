// Run on the host only. Secrets arrive via stdin, never via CLI arguments or output.
import {readFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {S3} from '../src/storage.ts';
import {digest} from '../src/ocr/checkpoint.ts';
const opts=JSON.parse(readFileSync(0,'utf8')).papeli;
const shared={endpoint:opts.endpoint.replace(/\/$/,''),bucket:'c669248',region:opts.region||'us-east-1',access:opts.access_key_id,secret:opts.secret_access_key};
if(shared.endpoint!=='https://c669248.parspack.net')throw Error('unexpected storage endpoint');
const stage=new S3({...shared,environment:'staging',namespace:'mamanpapeli/staging/uploads'});
const live=new S3({...shared,environment:'production',namespace:'mamanpapeli/uploads'});
const fixture='test/fixtures/booklet.pdf', key='pdf/probe-'+randomUUID()+'.pdf';
let action='legacy';
const report=(e:unknown)=>{console.error({action,status:(e as {status?:number}).status??'unavailable'});process.exitCode=1};
const sample='figures/7be58d12e988139cd3a073ac.png';
try{
 const sha=await digest('/root/mamanpapeli/apps/api/uploads/'+sample);
 for(let n=0;n<2;n++){
   const t=Date.now(),r=await live.get(sample);
   if(createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex')!==sha)throw Error();
   console.log({match:true,ms:Date.now()-t});
 }
}catch(e){report(e)}
try{
 action='put-verify';
 const t=Date.now();
 await stage.put(key,fixture,await digest(fixture));
 console.log({verified:true,ms:Date.now()-t});
 action='range';
 const r=await stage.get(key,'bytes=0-4');
 if(r.status!==206 || await r.text()!=='%PDF-')throw Error();
 console.log('range OK');
}catch(e){report(e)}
finally{
 action='clean-test';
 try{await stage.delete(key);console.log('probe removed')}catch(e){report(e)}
}
