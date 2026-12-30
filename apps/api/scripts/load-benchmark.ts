import assert from 'node:assert/strict';
// Fastify injection measures application latency only. No production configuration or network.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { buildApp } from '../src/app.ts';
import { openDb } from '../src/db.ts';
import { loadConfig } from '../src/core.ts';
import { seed, DEMO_PASSWORD } from '../src/seed.ts';
import { monitorEventLoopDelay } from 'node:perf_hooks';

assert.ok(!process.env.MEDIA_MODE,'Use isolated local storage');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-bench-'));
const cfg = loadConfig({ NODE_ENV: 'test', OCR_EXTERNAL:'1', PDF_EXTRACTOR:'tesseract', DB_FILE: path.join(tmp,'bench.db'), UPLOADS_DIR: path.join(tmp,'uploads') });
const db = openDb(cfg.dbFile);
await seed(db, cfg);
const students = Array.from({length:1000}, (_,i) => '09998' + String(i).padStart(6,'0'));
db.transaction(() => {
  const student = db.prepare("INSERT INTO students(code,phone,name,grade,field,pass_hash) SELECT ?,?,name,grade,field,pass_hash FROM students WHERE phone='09123456789'");
  for (const phone of students) student.run(phone,phone);
  const staff = db.prepare("INSERT INTO staff(phone,name,role,access,status,pass_hash) SELECT ?,name,role,access,status,pass_hash FROM staff WHERE phone='09121234567'");
  for (let i=0;i<20;i++) staff.run(String(99990000000+i));
  const pdf = db.prepare("INSERT INTO pdf_imports(file,path,status) VALUES(?,?,'committed')");
  for (let i=0;i<5000;i++) pdf.run(i+'.pdf','pdf/'+i+'.pdf');
  const {n} = db.prepare('SELECT COUNT(*) n FROM questions').get() as {n:number};
  const q = db.prepare("INSERT INTO questions(grade,lesson_id,chapter_id,text,options,answer,pdf_import) SELECT grade,lesson_id,chapter_id,text||?,options,answer,? FROM questions WHERE id=?");
  const ids = db.prepare('SELECT id FROM questions').all() as {id:number}[];
  for (let i=n;i<20000;i++) q.run(' '+i,1+i%5000,ids[i%n]!.id);
})();
const app = await buildApp(db,cfg);
const tokens = (table: string,kind:string,n:number) => (db.prepare('SELECT id FROM '+table+' ORDER BY id DESC LIMIT ?').all(n) as {id:number}[]).map(({id})=>app.jwt.sign({kind,id,v:0}));
const admins = tokens('staff','staff',20), pupils = tokens('students','student',1000);
const read = (url:string, token:string) => app.inject({url:'/api/v1'+url,headers:{authorization:'Bearer '+token}});
const lag = monitorEventLoopDelay({resolution:10});
async function batch(label:string, tasks:(()=>PromiseLike<{statusCode:number}>)[]) {
  const start=performance.now();
  let errors=0,limited=0;
  const timings = await Promise.all(tasks.map(async task=>{
    try { const code=(await task()).statusCode; if(code===429) {limited++;return null;} if(code!==200) {errors++;return null;} } catch {errors++;return null;}
    return Math.round(performance.now()-start);
  }));
  const elapsedMs=performance.now()-start;
  const ms=timings.filter((v):v is number=>v!==null).sort((a,b)=>a-b);
  const p=(x:number)=>ms[Math.ceil(x*ms.length)-1] ?? null;
  console.log(JSON.stringify({label,n:tasks.length,accepted:ms.length,errors,limited,elapsedMs:Math.round(elapsedMs),rps:Math.round(ms.length*1000/elapsedMs),p50:p(.5),p95:p(.95),p99:p(.99)}));
  if(errors||limited) process.exitCode=1;
}
// Optional real PDFs exercise multipart parsing and queue admission. No OCR runs here.
async function uploads(filename:string) {
  const file = fs.readFileSync(filename);
  const boundary = 'mp-bench-123456';
  const payload = Buffer.concat([
    Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="file"; filename="bench.pdf"\r\nContent-Type: application/pdf\r\n\r\n'),
    file,Buffer.from('\r\n--'+boundary+'--\r\n')
  ]);
  const url = '/api/v1/admin/pdf-imports';
  const upload = (token:string) => app.inject({method:'POST',url,payload,headers:{
    authorization:'Bearer '+token,'content-type':'multipart/form-data; boundary='+boundary
  }});
  const first = await Promise.all(admins.map(upload));
  const retry:string[] = [];
  first.forEach((r,i) => {
    if (r.statusCode === 429) retry.push(admins[i]!);
    else assert.equal(r.statusCode,200,r.body);
  });
  assert.equal(retry.length,0);
  const rows = await read('/admin/pdf-imports',admins[0]!);
  const id = rows.json()[0].id;
  assert.equal((await upload(admins[0]!)).json().id,id);
  const action=(i:number,name:string) => app.inject({method:'POST',url:url+'/'+id+'/'+name,headers:{authorization:'Bearer '+admins[i]}});
  assert.equal((await action(1,'cancel')).statusCode,400);
  assert.equal((await action(0,'cancel')).statusCode,200);
  assert.equal((await action(0,'retry')).statusCode,200);
  const result=db.prepare("SELECT COUNT(*) n FROM pdf_imports WHERE status='queued'").get() as {n:number};
  assert.equal(result.n,20);
  console.log({acceptedFirstTry:first.length-retry.length,throttled:retry.length,queued:result.n});
}
try {
  await app.ready();
  if(process.env.MIXED){
    db.exec(`INSERT OR REPLACE INTO settings(key,value) VALUES('ocr','{"engine":"tesseract","textLayer":false,"dpi":200}')`);
    await uploads('test/fixtures/booklet.pdf');
    const {mixed}=await import('./mixed.ts');
    await mixed(app,db,cfg,students.slice(0,Number(process.env.MIXED)),admins,DEMO_PASSWORD);
  }else{
  const bank=()=>admins.map(t=>()=>read('/admin/questions?limit=15',t));
  const configs=()=>pupils.map(t=>()=>read('/me/config',t));
  await batch('bank',bank());
  await batch('config',configs());
  lag.enable();
  const files=process.argv[2] ? uploads(process.argv[2]) : Promise.resolve();
  const logins=batch('login',students.slice(0,Number(process.env.BENCH_LOGINS || 1000)).map(phone=>()=>app.inject({method:'POST',url:'/api/v1/auth/login',payload:{phone,password:DEMO_PASSWORD}})));
  const start=performance.now();
  await new Promise(r=>setTimeout(r,100));
  console.log({probeStartDelayMs:Math.round(performance.now()-start-100)});
  await batch('bank during login',bank());
  await batch('config during login',configs());
  await Promise.all([logins,files]);
  lag.disable();
  console.log({maxLoopDelayMs:Math.round(lag.max/1e6),cpus:os.availableParallelism()});
  }
} finally {
  await app.close();
  db.close();
  fs.rmSync(tmp,{recursive:true,force:true});
}
