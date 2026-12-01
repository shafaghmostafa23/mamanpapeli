// Account maintenance for production. Never prints passwords, hashes or secrets.
//
//   pnpm --filter @mp/api cli status                 # data counts + accounts that still accept a default password
//   pnpm --filter @mp/api cli set-password 0912…     # hidden prompt; staff or student; logs out other sessions
//   pnpm --filter @mp/api cli lock-defaults          # disable every account that still accepts a default password
//   pnpm --filter @mp/api cli backup /var/backups/x.db  # consistent copy of the live DB
//   pnpm --filter @mp/api cli reset-accounts         # backup, delete all staff + demo/test students, create test Owner + test student
//
// Reads DB_FILE like the server (load /etc/mamanpapeli.env first, see README "Deploy").
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { loadConfig, normPhone, pw } from './core.ts';
import { openDb } from './db.ts';
import { DEMO_PASSWORD, DEMO_STUDENT_PHONES, TEST_ADMIN_PHONE, TEST_PASSWORD, TEST_STUDENT_PHONE } from './seed.ts';

const DEFAULTS = [DEMO_PASSWORD, TEST_PASSWORD];
const cfg = loadConfig({ ...process.env, JWT_SECRET: process.env.JWT_SECRET || 'cli-does-not-sign' });
if (!fs.existsSync(cfg.dbFile)) {
  console.error(`Database not found: ${cfg.dbFile}`);
  process.exit(1);
}
const db = openDb(cfg.dbFile);

type Acc = { kind: 'staff' | 'student'; id: number; phone: string; name: string; role: string; status: string; pass_hash: string | null };
const accounts = (): Acc[] => [
  ...(db.prepare("SELECT 'staff' kind, id, phone, name, role, status, pass_hash FROM staff").all() as Acc[]),
  ...(db.prepare("SELECT 'student' kind, id, phone, name, 'Student' role, 'active' status, pass_hash FROM students").all() as Acc[]),
];
const usesDefault = async (a: Acc) => {
  if (!a.pass_hash) return false;
  for (const d of DEFAULTS) if (await bcrypt.compare(d, a.pass_hash)) return true;
  return false;
};

async function readHidden(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) {
    // piped input: first line
    const chunks: Buffer[] = [];
    for await (const c of process.stdin) chunks.push(c as Buffer);
    return Buffer.concat(chunks).toString('utf8').split(/\r?\n/)[0] ?? '';
  }
  process.stdout.write(prompt);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  let s = '';
  return new Promise((resolve) => {
    const on = (b: Buffer) => {
      for (const ch of b.toString('utf8')) {
        if (ch === '\r' || ch === '\n') {
          process.stdin.off('data', on);
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdout.write('\n');
          return resolve(s);
        }
        if (ch === '\u0003') process.exit(130);
        if (ch === '\u007f' || ch === '\b') s = s.slice(0, -1);
        else s += ch;
      }
    };
    process.stdin.on('data', on);
  });
}

const [cmd, arg] = process.argv.slice(2);

if (cmd === 'status') {
  const n = (t: string) => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
  console.log(`DB: ${cfg.dbFile}`);
  console.log(`lessons=${n('lessons')} questions=${n('questions')} staff=${n('staff')} students=${n('students')} exams=${n('exams')}`);
  const seeded = (db.prepare("SELECT COUNT(*) n FROM students WHERE phone = '09123456789'").get() as { n: number }).n > 0;
  console.log(`demo seed data present: ${seeded ? 'yes' : 'no'}`);
  const weak: Acc[] = [];
  for (const a of accounts()) if ((a.kind === 'student' || a.status === 'active') && (await usesDefault(a))) weak.push(a);
  if (!weak.length) console.log('OK: no active account accepts a default password.');
  else {
    console.log(`WARNING: ${weak.length} active account(s) still accept a default password:`);
    for (const a of weak) console.log(`  ${a.kind.padEnd(7)} ${a.phone}  ${a.role}`);
  }
} else if (cmd === 'set-password') {
  const phone = normPhone(arg);
  if (!phone) {
    console.error('Usage: cli set-password 09xxxxxxxxx');
    process.exit(1);
  }
  const a = accounts().find((x) => x.phone === phone);
  if (!a) {
    console.error('No staff or student with that phone.');
    process.exit(1);
  }
  const p1 = pw(await readHidden('New password (min 10 chars): '));
  if (p1.length < 10) {
    console.error('Too short. Nothing changed.');
    process.exit(1);
  }
  if (DEFAULTS.includes(p1)) {
    console.error('That is a known default password. Nothing changed.');
    process.exit(1);
  }
  if (process.stdin.isTTY) {
    const p2 = pw(await readHidden('Repeat: '));
    if (p1 !== p2) {
      console.error('Passwords do not match. Nothing changed.');
      process.exit(1);
    }
  }
  const h = await bcrypt.hash(p1, 10);
  if (a.kind === 'staff') db.prepare("UPDATE staff SET pass_hash = ?, status = 'active', token_ver = token_ver + 1 WHERE id = ?").run(h, a.id);
  else db.prepare('UPDATE students SET pass_hash = ?, token_ver = token_ver + 1 WHERE id = ?').run(h, a.id);
  console.log(`Password updated for ${a.kind} ${a.phone} (${a.role}). Other sessions were signed out.`);
} else if (cmd === 'lock-defaults') {
  let n = 0;
  for (const a of accounts()) {
    if (!(await usesDefault(a))) continue;
    // a random hash nobody knows; staff are also disabled
    const h = await bcrypt.hash(crypto.randomBytes(24).toString('base64url'), 10);
    if (a.kind === 'staff') db.prepare("UPDATE staff SET pass_hash = ?, status = 'disabled', token_ver = token_ver + 1 WHERE id = ?").run(h, a.id);
    else db.prepare('UPDATE students SET pass_hash = ?, token_ver = token_ver + 1 WHERE id = ?').run(h, a.id);
    console.log(`locked ${a.kind.padEnd(7)} ${a.phone}  ${a.role}`);
    n++;
  }
  console.log(n ? `Locked ${n} account(s).` : 'Nothing to lock.');
} else if (cmd === 'reset-accounts') {
  // Deletes ALL staff and the demo/test students, then creates one Owner (09100000002) and one test student (09100000001)
  // with the password read from the prompt/stdin. Real students who signed up are kept. A backup is written first.
  const p1 = pw(await readHidden('Password for both new accounts (min 8 chars): '));
  if (p1.length < 8) {
    console.error('Too short. Nothing changed.');
    process.exit(1);
  }
  if (process.stdin.isTTY && pw(await readHidden('Repeat: ')) !== p1) {
    console.error('Passwords do not match. Nothing changed.');
    process.exit(1);
  }
  const dir = fs.existsSync('/var/backups/mamanpapeli') ? '/var/backups/mamanpapeli' : '.';
  const bak = `${dir}/before-reset-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
  db.prepare('VACUUM INTO ?').run(bak);
  fs.chmodSync(bak, 0o600);
  console.log(`Backup written: ${bak}`);

  const h = await bcrypt.hash(p1, 10);
  const remove = [...DEMO_STUDENT_PHONES, TEST_STUDENT_PHONE];
  const max = (t: string) => (db.prepare(`SELECT COALESCE(MAX(id), 0) m FROM ${t}`).get() as { m: number }).m;
  db.transaction(() => {
    // new ids above every old id, so no token issued to a deleted account can ever match a new one
    const staffId = max('staff') + 1;
    const studentId = max('students') + 1;
    const ns = db.prepare('DELETE FROM staff').run().changes;
    const nt = db.prepare(`DELETE FROM students WHERE phone IN (${remove.map(() => '?').join(',')})`).run(...remove).changes;
    db.prepare(
      `INSERT INTO staff(id, name, phone, pass_hash, role, title, access, scope, status) VALUES (?, 'ادمین تست', ?, ?, 'Owner', 'حساب تست', ?, 'all', 'active')`,
    ).run(staffId, TEST_ADMIN_PHONE, h, JSON.stringify({ bank: 'full', app: 'full', team: 'full' }));
    db.prepare(
      `INSERT INTO students(id, code, name, phone, pass_hash, birth, grade, field, school, mentor_id) VALUES (?, 'PP-TEST1', 'دانش‌آموز تست', ?, ?, '1388/01/01', 'یازدهم', 'تجربی', 'دبیرستان تست', ?)`,
    ).run(studentId, TEST_STUDENT_PHONE, h, staffId);
    console.log(`Deleted ${ns} staff and ${nt} demo/test student(s).`);
  })();
  console.log(`Created Owner   ${TEST_ADMIN_PHONE}  (admin panel)`);
  console.log(`Created student ${TEST_STUDENT_PHONE}  (student app)`);
} else if (cmd === 'backup') {
  // consistent online copy (safe while the server runs)
  if (!arg) {
    console.error('Usage: cli backup /path/to/file.db');
    process.exit(1);
  }
  if (fs.existsSync(arg)) {
    console.error('Target exists. Nothing written.');
    process.exit(1);
  }
  db.prepare('VACUUM INTO ?').run(arg);
  fs.chmodSync(arg, 0o600);
  console.log(`Backup written: ${arg} (${Math.round(fs.statSync(arg).size / 1024)} KB)`);
} else {
  console.log('Commands: status | set-password <phone> | lock-defaults | reset-accounts | backup <file>');
  process.exit(cmd ? 1 : 0);
}
db.close();
