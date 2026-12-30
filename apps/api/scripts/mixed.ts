import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as pause} from 'node:timers/promises';
import type {FastifyInstance} from 'fastify';
import type {DB} from '../src/db.ts';
import type {Config} from '../src/core.ts';

// Invoked only on the benchmark's temporary DB. Never read service credentials.
export async function mixed(app:FastifyInstance,db:DB,cfg:Config,students:string[],admins:string[],password:string){
  assert.equal(process.env.MEDIA_MODE,undefined);
  const stats=new Map<string,number[]>(), start=performance.now();
  const worker=spawn(process.execPath,['--import','tsx','src/ocr/worker.ts'],{
    env:{PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:'test',OMP_THREAD_LIMIT:'1',
      OCR_EXTERNAL:'1',DB_FILE:cfg.dbFile,UPLOADS_DIR:cfg.uploadsDir,PDF_EXTRACTOR:'tesseract'},stdio:'inherit'});
  const exit=once(worker,'exit');
  const jobs=()=>db.prepare("SELECT count(*) n FROM pdf_imports WHERE status='processing'").get() as {n:number};
  async function call(name:string,url:string,token:string,method:'GET'|'PUT'|'POST'='GET',payload?:object,remoteAddress?:string){
    const t=performance.now();
    const r=await app.inject({method,url:'/api/v1'+url,headers:token?{authorization:'Bearer '+token}:{},payload,remoteAddress});
    assert.equal(r.statusCode,200,name+' '+r.statusCode);
    if(!stats.has(name))stats.set(name,[]);
    stats.get(name)!.push(performance.now()-t);
    return r.json();
  }
  try{
    for(let n=0;n<100 && !jobs().n;n++)await pause(100);
    assert.equal(jobs().n,1);
    let overlap=0;
    for(let i=0;i<students.length;i+=10){
      assert.equal(worker.exitCode,null);
      const active=jobs().n;
      assert.ok(active<=1);
      if(active)overlap++;
      await Promise.all([
        call('bank','/admin/questions?limit=15',admins[(i/10)%admins.length]!),
        ...students.slice(i,i+10).map(async(phone,j)=>{
          const {token}=await call('login','/auth/login','','POST',{phone,password},'192.0.2.'+(1+(i+j)%100));
          await call('config','/me/config',token);
          const ex=await call('build','/exams',token,'POST',{name:'مرور',goal:'تست',grades:['یازدهم'],lessons:['زیست‌شناسی'],count:10});
          const url='/exams/'+ex.id, answers=Array(10).fill(0);
          assert.equal(new Set(ex.questions.map((q:{id:number})=>q.id)).size,10);
          await call('progress',url+'/progress',token,'PUT',{answers,elapsed:30});
          const {exam}=await call('submit',url+'/submit',token,'POST',{answers,elapsed:120});
          assert.equal(exam.c+exam.w+exam.b,10);
          assert.equal((await call('review',url,token)).items.length,10);
        })
      ]);
    }
    console.log({overlap,totalMs:Math.round(performance.now()-start)});
    for(const [name,values] of stats){
      values.sort((a,b)=>a-b);
      console.log({name,n:values.length,p95:Math.ceil(values[Math.ceil(values.length*.95)-1]!),max:Math.ceil(values.at(-1)!)});
    }
    for(let n=0;n<180 && !db.prepare("SELECT 1 FROM pdf_imports WHERE status='extracted'").get();n++)await pause(250);
    console.log(db.prepare("SELECT status,count(*) n FROM pdf_imports WHERE status!='committed' GROUP BY status").all());
    assert.ok(db.prepare("SELECT 1 FROM pdf_imports WHERE status='extracted'").get());
    assert.equal(db.prepare("SELECT 1 FROM pdf_imports WHERE status='failed'").get(),undefined);
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
  }finally{
    worker.kill('SIGTERM');
    await exit;
  }
}
