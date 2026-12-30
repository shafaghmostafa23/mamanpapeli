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
import { mixInk, splitIllustratedGrid, keepSymbolGrid } from '../src/ocr/imagebooklet.ts';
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

test('PDF inbox handles old files, rejects without publishing and purges only unshared files',async t=>{
  const uploadsDir=fs.mkdtempSync(path.join(os.tmpdir(),'mp-discard-'));
  const cfg={...loadConfig({NODE_ENV:'test'}),uploadsDir,externalOcr:true,dbFile:':memory:'};
  const db=openDb(':memory:');
  await seed(db,cfg);
  const app=await buildApp(db,cfg);
  t.after(async()=>{await app.close();db.close();fs.rmSync(uploadsDir,{recursive:true,force:true});});
  const phone='09121234567';
  const owner=(db.prepare('SELECT id FROM staff WHERE phone=?').get(phone) as {id:number}).id;
  const auth=await app.inject({method:'POST',url:'/api/v1/admin/auth/login',payload:{phone,password:DEMO_PASSWORD}});
  const call=(method:'POST'|'GET'|'DELETE',suffix:string)=>app.inject({method,url:'/api/v1/admin/pdf-imports'+suffix,
    headers:{authorization:'Bearer '+auth.json().token},payload:method==='POST'?{}:undefined});
  const add=(status:string,file:string,by:number|null=owner)=>Number(db.prepare(
    "INSERT INTO pdf_imports(created_by,file,path,status,meta) VALUES(?,'q.pdf',?,?,?)"
  ).run(by,file,status,JSON.stringify({pages:[1,2]})).lastInsertRowid);
  const exists=(rel:string)=>fs.existsSync(path.join(uploadsDir,rel));
  const write=(rel:string)=>{
    fs.mkdirSync(path.dirname(path.join(uploadsDir,rel)),{recursive:true});
    fs.writeFileSync(path.join(uploadsDir,rel),'test');
  };
  const pdf='pdf/old.pdf';
  const old=add('extracted',pdf);
  const other=add('extracted','pdf/other.pdf',null);
  const locked=add('committed','pdf/bank.pdf');
  const active=add('processing','pdf/running.pdf');
  for(let i=0;i<32;i++) add('extracted','pdf/p'+i+'.pdf');
  const last=(await call('GET','?group=pending&page=5')).json();
  assert.equal(last.counts.pending,33);
  assert.equal(last.files[0].id,old);
  assert.equal(last.files[0].original,'/uploads/pdf/old.pdf');
  const remove=(id:number,status:string)=>call('DELETE','/'+id+'?status='+status);
  assert.equal((await remove(other,'extracted')).statusCode,404);
  assert.equal((await call('GET','/'+other)).statusCode,404);
  assert.equal((await call('POST','/'+other+'/reject')).statusCode,400);
  assert.equal((await remove(active,'queued')).statusCode,400);
  assert.equal((await remove(locked,'extracted')).statusCode,400);
  assert.equal((await call('POST','/'+old+'/reject')).statusCode,200);
  assert.equal((await call('POST','/'+old+'/commit')).statusCode,404);
  assert.equal((await remove(old,'extracted')).statusCode,400);
  const retry=add('rejected','pdf/retry.pdf');
  assert.equal((await call('POST','/'+retry+'/retry')).json().status,'queued');
  const page='pdf-pages/'+old+'/a.jpg';
  const crop='figures/crop.png', shared='figures/shared.png', sharedPdf='figures/also-used.jpg';
  for(const rel of [pdf,page,crop,shared,sharedPdf]) write(rel);
  for(const key of [pdf,page]){
    const url='/uploads/'+key;
    assert.equal((await app.inject(url)).statusCode,401);
    const r=await app.inject({url,headers:{authorization:'Bearer '+auth.json().token,range:'bytes=0-1'}});
    assert.equal(r.statusCode,206);
    assert.match(String(r.headers['cache-control']),/no-store/);
  }
  for(const rel of [crop,shared,sharedPdf]) db.prepare('INSERT INTO pdf_crops VALUES (?,?,1,0,0,1,1)').run(rel,old);
  db.prepare('UPDATE pdf_imports SET items=? WHERE id=?').run(JSON.stringify([{figure:sharedPdf}]),locked);
  db.prepare('UPDATE questions SET explanation=? WHERE id=(SELECT min(id) FROM questions)').run('[[img:'+shared+'|40|20]]');
  const guarded=add('extracted','pdf/protected.pdf');
  db.prepare('UPDATE questions SET pdf_import=? WHERE id=(SELECT min(id) FROM questions)').run(guarded);
  assert.equal((await remove(guarded,'extracted')).statusCode,400);
  assert.deepEqual((await remove(old,'rejected')).json(),{deleted:true,cleanupPending:false});
  for(const rel of [pdf,page,crop]) assert.equal(exists(rel),false);
  for(const rel of [shared,sharedPdf]) assert.equal(exists(rel),true);
  assert.equal((await call('GET','/'+old)).statusCode,404);
  assert.equal(db.prepare('SELECT 1 FROM pdf_crops WHERE import_id=?').get(old),undefined);
  assert.equal(db.prepare('SELECT 1 FROM pdf_cleanup').get(),undefined);
  const queued=add('queued','pdf/queue.pdf');
  write('pdf/queue.pdf');
  assert.equal((await remove(queued,'queued')).statusCode,200);
  assert.equal(exists('pdf/queue.pdf'),false);
  const {nextImportId}=await import('../src/ocr/discard.ts');
  const next=db.prepare('SELECT '+nextImportId+' AS id').get() as {id:number};
  assert.ok(next.id>queued);
});

test('scanned physics: keep four diagram choices in RTL order and isolate side figures from prose', () => {
  const g = {w: 600, h: 320, d: new Uint8Array(600*320).fill(255)};
  const box = (x:number,y:number,w:number,h:number) => {
    for (let j=y; j<y+h; j++) g.d.fill(0,j*g.w+x,j*g.w+x+w);
  };
  const page = {x:0,y:0,x2:g.w,y2:g.h};
  box(20,10,560,16);
  for (const y of [65,175]) for (const x of [70,370]) {
    box(x,y,100,70);
    box(x+125,y+25,12,12);
  }
  const grid = splitIllustratedGrid(g,page);
  assert.deepEqual(grid.graphs?.map(c=>[c.x,c.y]), [[370,65],[70,65],[370,175],[70,175]]);
  assert.equal(grid.first.length,1);
  box(150,90,250,10);
  assert.equal(splitIllustratedGrid(g,page).graphs,undefined);
  g.d.fill(255);
  box(10,10,170,155);
  for (const y of [15,40,65,90]) box(230,y,350,16);
  for (const y of [140,190]) for (const x of [285,485]) box(x,y,90,16);
  const side = splitIllustratedGrid(g,page);
  assert.equal(side.first.length,6);
  assert.equal(side.figures.length,1);
  assert.equal(side.figures[0]?.x2,180);
});

test('keep mathematical grids intact without replacing prose choices', () => {
  const cells = [90,100,95,98].map(x2=>({x:0,y:0,x2,y2:16}));
  assert.ok(keepSymbolGrid(cells,['','','','وه']));
  assert.ok(!keepSymbolGrid(cells,['','','','افزایش']));
  assert.ok(!keepSymbolGrid(cells,['الف','ب','پ','ت']));
});
