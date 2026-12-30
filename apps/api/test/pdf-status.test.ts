import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/core.ts';
import { openDb } from '../src/db.ts';
import { recover } from '../src/ocr/queue.ts';
import { markMath, pageLines } from '../src/ocr/parse.ts';
import { mixInk } from '../src/ocr/imagebooklet.ts';
import { seed, DEMO_PASSWORD } from '../src/seed.ts';

test('RTL scans keep prose around a single intact inline formula, including ink omitted by OCR', () => {
  const segments = [90,70,50,30,10].map(x=>({x,x2:x+10,y:4,y2:12}));
  const pieces = mixInk(segments, [
    {text:'حاصل',conf:0.84,x:91,x2:99},
    {text:'x',conf:0.99,x:70,x2:80},
    {text:'۳',conf:0.99,x:30,x2:40},
    {text:'است؟',conf:0.9,x:10,x2:20},
  ], box=>({k:'crop',box}));
  assert.deepEqual(pieces,[{k:'text',t:'حاصل'}, {k:'crop',box:{x:30,y:4,x2:80,y2:12}}, {k:'text',t:'است؟'}]);
});

test('recent PDFs show real counts and position, cancel only own jobs, retry and recover without stale progress',async t=>{
  const uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(),'mp-status-'));
  const cfg = {...loadConfig({NODE_ENV:'test'}),externalOcr:true,uploadsDir,dbFile:':memory:'};
  const db = openDb(':memory:');
  await seed(db,cfg);
  const app = await buildApp(db,cfg);
  t.after(async()=>{ await app.close(); db.close(); fs.rmSync(uploadsDir,{recursive:true,force:true}); });
  const phone = '09121234567';
  const owner = (db.prepare('SELECT id FROM staff WHERE phone=?').get(phone) as {id:number}).id;
  const auth = await app.inject({method:'POST',url:'/api/v1/admin/auth/login',payload:{phone,password:DEMO_PASSWORD}});
  const request = (suffix='') => app.inject({
    method:suffix?'POST':'GET',url:'/api/v1/admin/pdf-imports'+suffix,
    headers:{authorization:'Bearer '+auth.json().token},payload:suffix?{}:undefined,
  });
  const add = db.prepare("INSERT INTO pdf_imports(created_by,file,path,status,meta) VALUES(?,'q.pdf','pdf/test.pdf',?,?)");
  const meta = JSON.stringify({pages:[1,2,3],progress:{done:2,total:3,failed:1}});
  const running = Number(add.run(owner,'processing',meta).lastInsertRowid);
  const other = Number(add.run(null,'queued',meta).lastInsertRowid);
  const queued = Number(add.run(owner,'queued',JSON.stringify({pages:[1,2,3]})).lastInsertRowid);
  const rows = (await request()).json();
  assert.deepEqual(rows.map((r:{id:number})=>r.id),[running,queued]);
  assert.deepEqual(rows[0].progress,{done:2,total:3,failed:1});
  assert.equal(rows[1].queuePosition,2);
  assert.equal(rows[1].progress.done,0);
  assert.ok(!('items' in rows[0]) && !('meta' in rows[0]));
  assert.equal((await request('/'+other+'/cancel')).statusCode,400);
  assert.equal((await request('/'+queued+'/cancel')).statusCode,200);
  assert.equal((await request('/'+queued+'/retry')).json().progress.done,0);
  recover(db);
  assert.equal((await request()).json()[0].progress.done,0);
  db.prepare("UPDATE pdf_imports SET status='processing' WHERE id=?").run(running);
  assert.equal((await request('/'+running+'/cancel')).statusCode,200);
  assert.equal((await request()).json()[0].status,'cancelling');
  recover(db);
  assert.equal((await request()).json().find((x:{id:number})=>x.id===running).status,'cancelled');
});

test('non-table math is cropped once without consuming question or option numbers',()=>{
  const words = ['۲۱-', 'حاصل', 'x', '=', '۵', 'چیست؟', '۱)', 'متن'].map((text,i)=>({
    text, conf:1, box:{x:100-i*12,y:6,w:10,h:12},
  }));
  const line = pageLines('',words,120)[0]!;
  const math = markMath(line,(box,text)=>{
    assert.equal(text,'x = ۵');
    assert.equal(box.w,34);
    return '[img]';
  });
  assert.equal(math,'۲۱- حاصل [img] چیست؟ ۱) متن');
});
