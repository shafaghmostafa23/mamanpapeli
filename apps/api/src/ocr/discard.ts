import fs from 'node:fs';
import path from 'node:path';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import type { DB } from '../db.ts';
import { bad, notFound } from '../core.ts';

// These two insert sites use INTEGER PRIMARY KEY on existing installations.
// Keep a numeric high-water mark even after permanent deletion of the newest PDF.
export const nextImportId = '(SELECT max(last_id, coalesce((SELECT max(id) FROM pdf_imports),0))+1 FROM pdf_id_floor WHERE singleton=1)';

const source = /^pdf\/[\w-]+\.pdf$/i;
const figure = /^figures\/[\w-]+\.(?:jpg|jpeg|png)$/i;
const picture = /^[\w-]+\.(?:jpg|jpeg|png)$/i;
export function originalUrl(file:string) {
  return source.test(file) ? '/uploads/'+file : null;
}

export function discard(db:DB, id:number, owner:number, expected:string) {
  if (!Number.isSafeInteger(id) || id<1) throw notFound();
  db.transaction(()=>{
    const row = db.prepare('SELECT path,status FROM pdf_imports WHERE id=? AND created_by=?').get(id,owner) as
      {path:string;status:string}|undefined;
    if (!row) throw notFound();
    if (row.status!==expected) throw bad('وضعیت فایل عوض شده. دوباره بررسی کن.');
    if (!['queued','extracted','rejected','cancelled','failed'].includes(row.status) ||
        db.prepare('SELECT 1 FROM questions WHERE pdf_import=? LIMIT 1').get(id)) {
      throw bad('حذف فایل در حال پردازش یا ثبت‌شده در بانک مجاز نیست.');
    }
    const crops = db.prepare('SELECT path FROM pdf_crops WHERE import_id=?').all(id) as {path:string}[];
    if (!source.test(row.path) || crops.some(c=>!figure.test(c.path))) throw bad('مسیر فایل برای حذف معتبر نیست.');
    // Store only generated storage keys for crash-safe cleanup. No OCR data,
    // original filenames, user metadata or questions remain here.
    db.prepare('INSERT INTO pdf_cleanup VALUES (?,?)').run(id,JSON.stringify([row.path,...crops.map(c=>c.path)]));
    db.prepare('UPDATE pdf_id_floor SET last_id=max(last_id,?) WHERE singleton=1').run(id);
    db.prepare('DELETE FROM pdf_crops WHERE import_id=?').run(id);
    db.prepare('DELETE FROM pdf_imports WHERE id=? AND created_by=?').run(id,owner);
  })();
}

function safeFolder(root:string, sub:string) {
  const dir = path.join(root,sub);
  try {
    if (fs.realpathSync(dir)!==dir) throw new Error('Unexpected upload directory');
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code==='ENOENT') return false;
    throw e;
  }
}

// Walk references once per batch, instead of scanning the whole bank once
// per crop. Yield between batches so sign-in and other requests can proceed.
async function cleanup(db:DB, uploads:string, id:number) {
  const job = db.prepare('SELECT paths FROM pdf_cleanup WHERE import_id=?').get(id) as {paths:string}|undefined;
  if (!job) return;
  const root = fs.realpathSync(uploads);
  const paths = new Set<string>(JSON.parse(job.paths));
  const dir = 'pdf-pages/'+id;
  const hasPages = safeFolder(root,dir);
  if (hasPages) {
    for (const file of fs.readdirSync(path.join(root,dir))) {
      if (picture.test(file)) paths.add(dir+'/'+file);
    }
  }
  for (const sql of [
    "SELECT id, path,items,meta FROM pdf_imports WHERE id>? ORDER BY id LIMIT 60",
    "SELECT id,figure,text,statements,options,explanation,answer_text FROM questions WHERE id>? ORDER BY id LIMIT 300",
  ]) {
    const query = db.prepare(sql);
    let cursor=0;
    while (paths.size) {
      const rows = query.all(cursor) as {id:number; [key:string]:unknown}[];
      if (!rows.length) break;
      for (const row of rows) {
        for (const field of Object.values(row)) {
          if (typeof field !== 'string') continue;
          for (const match of field.matchAll(/(?:pdf|figures|pdf-pages\/\d+)\/[\w-]+\.(?:pdf|jpe?g|png)/gi)) paths.delete(match[0]);
        }
        cursor=row.id;
      }
      await yieldTurn();
    }
  }
  let removed = 0;
  for (const rel of paths) {
    if (!source.test(rel) && !figure.test(rel) && !(path.dirname(rel)===dir && picture.test(path.basename(rel)))) {
      throw new Error('Unexpected cleanup key');
    }
    db.prepare("UPDATE media SET status='quarantine' WHERE path=?").run(rel);
    if (safeFolder(root,path.dirname(rel))) fs.rmSync(path.join(root,rel),{force:true});
    if (++removed%32===0) await yieldTurn();
  }
  if (hasPages && !fs.readdirSync(path.join(root,dir)).length) fs.rmdirSync(path.join(root,dir));
  db.prepare('DELETE FROM pdf_cleanup WHERE import_id=?').run(id);
}

// Serialize sweeps and resume any interrupted cleanup on the next API start.
export function pdfCleaner(db:DB, uploads:string) {
  let current = Promise.resolve();
  function run(id:number) {
    const result = current.then(()=>cleanup(db,uploads,id)).then(()=>true, err=>{
      console.error('PDF cleanup will retry',id,(err as NodeJS.ErrnoException).code);
      return false;
    });
    current = result.then(()=>{});
    return result;
  }
  function resume() {
    for (const r of db.prepare('SELECT import_id FROM pdf_cleanup').all() as {import_id:number}[]) void run(r.import_id);
  }
  resume();
  const timer = setInterval(resume,60000);
  timer.unref();
  return {run, async stop(){ clearInterval(timer); await current; }};
}
