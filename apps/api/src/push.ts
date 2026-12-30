// Notifications for staff (bell in the panel) and push to phones / browsers.
//
// Push goes two ways:
//  - Web Push (browsers, home-screen web apps): the VAPID keys are made once and kept in `settings`;
//    each browser that allowed notifications is a row in `push_subs`.
//  - The Android apps (WebView) can't receive Web Push: they ask the notification lists below every
//    ~15 minutes in the background and show what's new themselves.
import webpush from 'web-push';
import type { DB } from './db.ts';

export type PushWho = 'student' | 'staff';
export interface PushPayload { title: string; body: string; url: string; tag?: string }

export function migratePush(db: DB) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS staff_notifs (
      id INTEGER PRIMARY KEY, staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
      kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, link TEXT NOT NULL DEFAULT '',
      read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
    CREATE INDEX IF NOT EXISTS staff_notifs_staff ON staff_notifs(staff_id, id);
    CREATE TABLE IF NOT EXISTS push_subs (
      id INTEGER PRIMARY KEY, who TEXT NOT NULL, owner_id INTEGER NOT NULL, endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
    CREATE TABLE IF NOT EXISTS broadcasts (
      id INTEGER PRIMARY KEY, staff_id INTEGER, title TEXT NOT NULL, body TEXT NOT NULL, audience TEXT NOT NULL,
      recipients INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
  `);
}

let ready = false;
/** VAPID keys: made on first start, then reused (changing them would drop every subscription). */
export function vapidKey(db: DB, subject: string): string {
  const r = db.prepare("SELECT value FROM settings WHERE key = 'vapid'").get() as { value: string } | undefined;
  let k = r ? (JSON.parse(r.value) as { publicKey: string; privateKey: string }) : null;
  if (!k) {
    k = webpush.generateVAPIDKeys();
    db.prepare("INSERT OR REPLACE INTO settings(key, value) VALUES ('vapid', ?)").run(JSON.stringify(k));
  }
  if (!ready) {
    webpush.setVapidDetails(/^https?:|^mailto:/.test(subject) ? subject : 'https://mamanpapeli.ir', k.publicKey, k.privateKey);
    ready = true;
  }
  return k.publicKey;
}

export function saveSubscription(db: DB, who: PushWho, ownerId: number, s: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  db.prepare(
    `INSERT INTO push_subs(who, owner_id, endpoint, p256dh, auth) VALUES (?,?,?,?,?)
     ON CONFLICT(endpoint) DO UPDATE SET who = excluded.who, owner_id = excluded.owner_id, p256dh = excluded.p256dh, auth = excluded.auth`,
  ).run(who, ownerId, s.endpoint, s.keys.p256dh, s.keys.auth);
}
export const dropSubscription = (db: DB, endpoint: string) => db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(endpoint);

// Bound outbound sockets across simultaneous broadcasts. In-app notifications remain durable.
export function pushPool(concurrency=4,capacity=4096){
  let running=0;
  const pending:(()=>Promise<void>)[]=[];
  const pump=()=>{
    while(running<concurrency && pending.length){
      const task=pending.shift()!;
      running++;
      void Promise.resolve().then(task).catch(()=>console.warn('push failed')).finally(()=>{running--;pump()});
    }
  };
  return (task:()=>Promise<void>)=>{
    if(pending.length>=capacity)return false;
    pending.push(task);
    pump();
    return true;
  };
}
const schedule=pushPool();
/** Sends to every browser of these people; never throws, never waits for the answer. */
export function push(db: DB, who: PushWho, ids: number[], p: PushPayload) {
  if (!ready || !ids.length || process.env.NODE_ENV === 'test') return;
  const subs = db.prepare(`SELECT * FROM push_subs WHERE who = ? AND owner_id IN (${ids.map(() => '?').join(',')})`).all(who, ...ids) as { endpoint: string; p256dh: string; auth: string }[];
  const body = JSON.stringify(p);
  let overflow=0;
  for (const s of subs) {
    if(!schedule(async()=>{
      await webpush
      .sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 3 * 86400, timeout:10000 })
      .catch((e: { statusCode?: number }) => {
        // the browser dropped the subscription (uninstalled, permission removed)
        if (e?.statusCode === 404 || e?.statusCode === 410) dropSubscription(db, s.endpoint);
      });
    }))overflow++;
  }
  if(overflow)console.warn('push queue full',overflow);
}

/** A bell notification (and push) for some staff members. */
export function notifyStaff(db: DB, staffIds: number[], kind: string, title: string, body: string, link: string) {
  const ids = [...new Set(staffIds)].filter((x) => Number.isFinite(x));
  const ins = db.prepare('INSERT INTO staff_notifs(staff_id, kind, title, body, link) VALUES (?,?,?,?,?)');
  for (const id of ids) ins.run(id, kind, title, body, link);
  push(db, 'staff', ids, { title, body, url: '/admin/#/' + link, tag: kind });
}

/** Staff who look after everyone: Owner and Super Admin (active). */
export const leadStaff = (db: DB) =>
  (db.prepare("SELECT id FROM staff WHERE status = 'active' AND role IN ('Owner','Super Admin')").all() as { id: number }[]).map((r) => r.id);
