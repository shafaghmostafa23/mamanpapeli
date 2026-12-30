import { HttpError } from '../core.ts';
import type { DB } from '../db.ts';
import { runJob, type JobDeps } from './jobs.ts';

// One dispatcher per SQLite database. In production systemd holds an exclusive lock.
// Each admin gets one turn before their next file competes for another slot.
export function waiting(db: DB) {
  return db.prepare(`SELECT p.id, COALESCE(p.created_by,0) owner FROM pdf_imports p
    LEFT JOIN pdf_turns t ON t.owner=COALESCE(p.created_by,0)
    WHERE p.status='queued'
    ORDER BY row_number() OVER (PARTITION BY p.created_by ORDER BY p.id), COALESCE(t.turn,0), p.id`).all() as {id:number; owner:number}[];
}

export function checkRoom(db: DB, owner: number) {
  const {total, mine} = db.prepare(`SELECT COUNT(*) total,
    COUNT(*) FILTER (WHERE created_by=? AND status='queued') mine
    FROM pdf_imports WHERE status IN ('queued','processing','cancelling')`).get(owner) as {total:number; mine:number};
  if (mine >= 5) throw new HttpError(429, 'pdf_admin_queue_full', 'پنج فایل در صف داری. صبر کن تا یکی شروع بشه.');
  if (total >= 100) throw new HttpError(429, 'pdf_queue_full', 'صف PDF پره. چند دقیقه دیگه دوباره تلاش کن.');
}

export function claim(db: DB) {
  return db.transaction(() => {
    if (db.prepare("SELECT 1 FROM pdf_imports WHERE status IN ('processing','cancelling') LIMIT 1").get()) return;
    const next = waiting(db)[0];
    if (!next) return;
    const result = db.prepare("UPDATE pdf_imports SET status='processing', attempts=attempts+1, error=NULL WHERE id=? AND status='queued'").run(next.id);
    if (!result.changes) return;
    db.prepare('INSERT OR REPLACE INTO pdf_turns(owner,turn) VALUES(?,(SELECT COALESCE(MAX(turn),0)+1 FROM pdf_turns))').run(next.owner);
    return next.id;
  })();
}

export function recover(db: DB) {
  db.exec(`UPDATE pdf_imports SET status='cancelled' WHERE status='cancelling';
    UPDATE pdf_imports SET status='failed', error='پردازش چند بار قطع شد. دوباره تلاش کن.' WHERE status='processing' AND attempts>=3;
    UPDATE pdf_imports SET status='queued', error=NULL, meta=json_remove(meta,'$.progress','$.pageStates') WHERE status='processing';`);
}

export function startQueue(d: JobDeps) {
  const {db} = d;
  recover(db);
  let stopped = false;
  let current: Promise<void> | undefined;
  async function tick() {
    if (!db.prepare("SELECT 1 FROM pdf_imports WHERE status='queued' LIMIT 1").get()) return;
    const id = claim(db);
    if (id == null) return;
    try {
      await runJob(d,id);
    } catch (e) {
      db.prepare("UPDATE pdf_imports SET status='failed',error=? WHERE id=? AND status='processing'")
        .run('خوندن PDF متوقف شد. ' + String((e as Error).message).slice(0,300),id);
    } finally {
      db.prepare("UPDATE pdf_imports SET status='cancelled' WHERE id=? AND status='cancelling'").run(id);
    }
  }
  function pump() {
    if (stopped || current) return;
    current = tick().catch(err => {
      console.error('PDF dispatcher error',err);
      recover(db);
    }).finally(() => { current = undefined; });
  }
  const timer = setInterval(pump, d.cfg.externalOcr ? 500 : 100);
  if (!d.cfg.externalOcr) timer.unref();
  return { async stop() { stopped = true; clearInterval(timer); await current; } };
}
