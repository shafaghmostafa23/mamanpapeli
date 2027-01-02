import test from 'node:test';
import assert from 'node:assert/strict';
import {openDb} from '../src/db.ts';
import {buildApp} from '../src/app.ts';
import {loadConfig} from '../src/core.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
test('health, private metrics and safe correlation',async t=>{
 const db=openDb(':memory:');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mp-observe-'));
 const app=await buildApp(db,loadConfig({NODE_ENV:'test',OCR_EXTERNAL:'1',UPLOADS_DIR:root}));
 t.after(async()=>{await app.close();db.close();fs.rmSync(root,{recursive:true,force:true})});
 app.get('/api/v1/crash',async()=>{throw Error('never-expose')});
 const r=await app.inject('/api/v1/crash');
 assert.equal(r.statusCode,500);assert.ok(!r.body.includes('never-expose'));
 assert.equal(r.json().requestId,r.headers['x-request-id']);
 assert.match(String(r.headers['cache-control']),/no-store/);
 assert.equal((await app.inject('/api/v1/admin/system')).statusCode,401);
 assert.equal((await app.inject('/api/v1/ready')).statusCode,200);
});
import {admission} from '../src/admission.ts';
test('rate limits expire and isolate callers',()=>{
 const charge=admission();
 charge('a',1,1);assert.throws(()=>charge('a',1,2));
 charge('b',1,2);charge('a',1,60001);
});
import {retry,retryAfter} from '../src/resilience.ts';
import {checkpoints} from '../src/ocr/checkpoint.ts';
import {farazinOcr} from '../src/ocr/farazin.ts';
test('retry budget, Retry-After and permanent error',async()=>{
 let calls=0;
 const fail=async()=>{calls++;throw Error('busy')};
 await assert.rejects(retry(fail,3000,()=>0,5,async()=>{}));
 assert.equal(calls,3);
 await assert.rejects(retry(fail,1000,()=>retryAfter('3')));
 assert.equal(calls,4);
 await assert.rejects(retry(fail,1000,()=>null));assert.equal(calls,5);
});
test('OCR deadline covers body after headers',async()=>{
 const fetchImpl:typeof fetch=async(_,init)=>new Response(new ReadableStream({
   start(c){init?.signal?.addEventListener('abort',()=>c.error(new DOMException('deadline','AbortError')))}
 }));
 await assert.rejects(farazinOcr(Buffer.from('x'),'image/png',{apiKey:'test',endpoint:'https://example.invalid',timeoutMs:50,imageFormat:'base64',fetchImpl}),/زمان/);
});
test('page checkpoint survives reopen, invalidates on changed settings or corrupt image',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mp-check-'));
 const file=path.join(root,'job.db');
 const image='pdf-pages/1/a.jpg';
 fs.mkdirSync(path.join(root,'pdf-pages/1'),{recursive:true});
 fs.writeFileSync(path.join(root,image),'ok');
 let db=openDb(file);
 t.after(()=>{db.close();fs.rmSync(root,{recursive:true,force:true})});
 db.exec("INSERT INTO pdf_imports(id,file,path,status) VALUES(1,'a','pdf/a.pdf','processing')");
 await checkpoints(db,1,root,'v1').save({state:{image,page:1,status:'done'},picture:{questions:[],carry:null}});
 db.close();db=openDb(file,true);
 assert.ok((await checkpoints(db,1,root,'v1').load(1))?.picture);
 assert.equal(await checkpoints(db,1,root,'v2').load(1),undefined);
 fs.writeFileSync(path.join(root,image),'bad');
 assert.equal(await checkpoints(db,1,root,'v1').load(1),undefined);
});
import {indexBatch,duplicates} from '../src/ocr/lessons.ts';
test('indexed and unindexed questions keep the same duplicate semantics',async t=>{
 const db=openDb(':memory:');t.after(()=>db.close());
 db.exec("INSERT INTO lessons(id,name) VALUES(1,'test')");
 const item={text:'سؤال تست',statements:[],options:['a','b'],answer:1};
 db.prepare("INSERT INTO questions(id,grade,lesson_id,text,options,answer) VALUES(1,'test',1,?,?,1)").run(item.text,JSON.stringify(item.options));
 const find=async()=> (await duplicates(db,'.',[item]))[0]!.dupOf;
 assert.equal(await find(),1);assert.equal(indexBatch(db),1);assert.equal(await find(),1);
 db.exec("UPDATE questions SET text='new' WHERE id=1");
 assert.equal(await find(),null);
 item.text='new';assert.equal(await find(),1);
 indexBatch(db);item.options.reverse();assert.equal(await find(),null);
});
import {publish,S3} from '../src/storage.ts';
test('mirror verifies bytes, scopes key, rejects traversal and never marks corrupted object ready',async t=>{
 const db=openDb(':memory:');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mp-mirror-'));
 t.after(()=>{db.close();fs.rmSync(root,{recursive:true,force:true})});
 fs.mkdirSync(path.join(root,'pdf'));
 const opts={access:'stub',secret:'stub',environment:'staging',bucket:'isolated',region:'test',endpoint:'https://example.invalid'};
 let bytes=Buffer.alloc(0),corrupt=false;
 const store=new S3(opts,async(url,init)=>{
   assert.ok(new URL(String(url)).pathname.startsWith('/isolated/staging/pdf/'));
   if(init?.method==='PUT'){
     for await(const b of init.body as unknown as AsyncIterable<Buffer>)bytes=Buffer.concat([bytes,b]);
     return new Response('');
   }
   return new Response(corrupt?'wrong':bytes);
 });
 assert.throws(()=>store.signedUrl('pdf/../bad'));
 for(const key of ['pdf/a.pdf','pdf/b.pdf'])fs.writeFileSync(path.join(root,key),'document');
 await publish(db,root,'pdf/a.pdf',store);
 corrupt=true;
 await assert.rejects(publish(db,root,'pdf/b.pdf',store));
 assert.equal((db.prepare("SELECT count(*) n FROM media WHERE status='ready'").get() as {n:number}).n,1);
});
test('only Owner can see operational details and incidents contain no payloads',async t=>{
 const db=openDb(':memory:');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mp-owner-'));
 const app=await buildApp(db,loadConfig({NODE_ENV:'test',OCR_EXTERNAL:'1',UPLOADS_DIR:root}));
 t.after(async()=>{await app.close();db.close();fs.rmSync(root,{recursive:true,force:true})});
 db.exec("INSERT INTO staff(id,phone,role,access,status) VALUES(1,'1','Owner','{}','active'),(2,'2','Super Admin','{}','active')");
 const call=(id:number)=>app.inject({url:'/api/v1/admin/system',headers:{authorization:'Bearer '+app.jwt.sign({id,v:0,kind:'staff'})}});
 assert.equal((await call(2)).statusCode,403);
 const r=await call(1);
 assert.equal(r.statusCode,200);
 assert.equal(r.json().worker,'stale');
 assert.equal(r.json().queue.active,0);
 assert.ok(!r.body.includes('phone'));
});

import {pushPool} from '../src/push.ts';
test('push delivery bounds running and pending work',async()=>{
 const schedule=pushPool(1,1);
 const events:number[]=[];
 const task=async()=>{events.push(1);await Promise.resolve();events.push(2)};
 assert.equal(schedule(task),true);
 assert.equal(schedule(task),true);
 assert.equal(schedule(task),false);
 await new Promise<void>(r=>setImmediate(r));
 assert.deepEqual(events,[1,2,1,2]);
});

import {pickQuestions} from '../src/exams.ts';
test('curriculum cache remains scoped and sees edits across DB connections',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mp-revision-'));
 const file=path.join(root,'db');
 const db=openDb(file),other=openDb(file,true);
 t.after(()=>{other.close();db.close();fs.rmSync(root,{recursive:true,force:true})});
 db.exec(`INSERT INTO lessons(id,name) VALUES(1,'bio'); INSERT INTO questions(id,grade,lesson_id,text,options,answer,fields) VALUES(1,'یازدهم',1,'example','[]',1,'["science"]')`);
 const ids=(field:string)=>pickQuestions(db,1,{name:'x',goal:'x',count:1,grades:['یازدهم'],lessons:['bio'],field});
 assert.deepEqual(ids('science'),[1]);
 assert.deepEqual(ids('arts'),[]);
 other.exec("UPDATE questions SET fields='[]'");
 assert.deepEqual(ids('arts'),[1]);
 assert.throws(()=>other.exec("DELETE FROM questions"),/Permanent question deletion is disabled/);
 other.exec("UPDATE questions SET status='archived'");
 assert.deepEqual(ids('science'),[]);
});

test('opening a current database preserves editorial line breaks and raw options',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mp-reopen-'));
 const file=path.join(root,'db');
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const db=openDb(file);
 const text='سؤال\n[[img:figures/x.png|25|22]]\nبعد';
 const options=JSON.stringify([text,'ب']);
 db.exec("INSERT INTO lessons(id,name) VALUES(1,'bio')");
 db.prepare("INSERT INTO questions(id,grade,lesson_id,text,options,answer) VALUES(1,'test',1,?,?,1)").run(text,options);
 db.close();
 const reopened=openDb(file);
 const row=reopened.prepare('SELECT text,options FROM questions WHERE id=1').get() as {text:string;options:string};
 assert.equal(row.text,text);
 assert.equal(row.options,options);
 reopened.close();
});
