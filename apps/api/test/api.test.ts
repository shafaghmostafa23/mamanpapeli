import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { openDb } from '../src/db.ts';
import { loadConfig } from '../src/core.ts';
import { buildApp } from '../src/app.ts';
import { seed, DEMO_PASSWORD } from '../src/seed.ts';

let app: FastifyInstance;
let tmp: string;

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-api-'));
  const cfg = { ...loadConfig({ NODE_ENV: 'test' }), dbFile: ':memory:', uploadsDir: path.join(tmp, 'uploads') };
  const db = openDb(':memory:');
  await seed(db, cfg);
  app = await buildApp(db, cfg);
});
after(async () => {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const call = async (method: string, url: string, body?: unknown, token?: string) => {
  const r = await app.inject({ method: method as 'GET', url: '/api/v1' + url, payload: body as object, headers: token ? { authorization: 'Bearer ' + token } : {} });
  return { status: r.statusCode, body: r.json() };
};
const multipart = (field: string, filename: string, mime: string, content: Buffer | string) => {
  const boundary = '----mp' + Math.random().toString(16).slice(2);
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`),
    Buffer.isBuffer(content) ? content : Buffer.from(content),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { payload, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
};
const login = async (phone: string, admin = false) =>
  (await call('POST', (admin ? '/admin' : '') + '/auth/login', { phone, password: DEMO_PASSWORD })).body.token as string;

test('student signup validates and logs in', async () => {
  const bad = await call('POST', '/auth/signup', { name: 'ن', phone: '0912', password: '123', password2: '1234', birth: null, grade: 'یازدهم', field: 'تجربی' });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.fields.name && bad.body.fields.phone && bad.body.fields.pass && bad.body.fields.pass2 && bad.body.fields.birth);
  const ok = await call('POST', '/auth/signup', { name: 'سارا تست', phone: '۰۹۳۰۱۱۱۲۲۳۳', password: 'abcd1234', password2: 'abcd1234', birth: { y: 1388, m: 2, d: 3 }, grade: 'دهم', field: 'تجربی' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.phone, '09301112233');
  assert.equal(ok.body.user.birth, '۳ اردیبهشت ۱۳۸۸');
  assert.ok(ok.body.user.mentor);
  const wrong = await call('POST', '/auth/login', { phone: '09301112233', password: 'nope' });
  assert.equal(wrong.status, 401);
});

test('build, run and submit an exam; points match the engine', async () => {
  const t = await login('09123456789');
  const short = await call('POST', '/exams', { name: 'x', goal: 'y', grades: ['یازدهم'], lessons: ['زیست‌شناسی'], chapter: 'تنظیم عصبی', topic: 'پتانسیل عمل', count: 50 }, t);
  assert.equal(short.status, 400);
  const ex = await call('POST', '/exams', { name: 'مرور', goal: 'تست', grades: ['یازدهم'], lessons: ['زیست‌شناسی'], count: 10 }, t);
  assert.equal(ex.status, 200);
  assert.equal(ex.body.questions.length, 10);
  assert.ok(ex.body.std >= 600, 'std = Σ 60s for biology');
  assert.equal(ex.body.questions[0].answer, undefined, 'answers never reach the session');
  const answers = ex.body.questions.map((_: unknown, i: number) => (i < 5 ? 0 : null));
  const prog = await call('PUT', `/exams/${ex.body.id}/progress`, { answers, elapsed: 30 }, t);
  assert.equal(prog.status, 200);
  const sub = await call('POST', `/exams/${ex.body.id}/submit`, { answers, elapsed: 120 }, t);
  assert.equal(sub.status, 200);
  const s = sub.body.exam;
  assert.equal(s.c + s.w + s.b, 10);
  assert.equal(s.points.total, s.points.acc + s.points.spd);
  const again = await call('POST', `/exams/${ex.body.id}/submit`, { answers, elapsed: 120 }, t);
  assert.equal(again.status, 400);
  const rv = await call('GET', `/exams/${ex.body.id}`, undefined, t);
  assert.equal(rv.body.items.length, 10);
  assert.ok(rv.body.items.every((i: { answer: number }) => i.answer >= 0 && i.answer <= 3));
  const del = await call('DELETE', `/exams/${ex.body.id}`, undefined, t);
  assert.equal(del.status, 200);
  const list = await call('GET', '/exams', undefined, t);
  assert.ok(!list.body.some((e: { id: number }) => e.id === ex.body.id));
});

test('students cannot read other students exams', async () => {
  const t = await login('09123456789');
  const other = await login('09123407351'); // student #2
  const mine = (await call('GET', '/exams', undefined, t)).body[0].id;
  assert.equal((await call('GET', `/exams/${mine}`, undefined, other)).status, 404);
  assert.equal((await call('GET', '/exams', undefined, 'garbage')).status, 401);
});

test('profile request → admin approve applies changes and notifies', async () => {
  const t = await login('09123456789');
  const none = await call('POST', '/profile-request', { name: 'نازنین رحیمی', grade: 'یازدهم', field: 'تجربی', school: 'دبیرستان فرزانگان ۲', note: '' }, t);
  assert.equal(none.status, 400);
  const rq = await call('POST', '/profile-request', { name: 'نازنین رحیمی', grade: 'یازدهم', field: 'تجربی', school: 'دبیرستان البرز', note: 'جابه‌جا شدم' }, t);
  assert.equal(rq.status, 200);
  assert.equal((await call('POST', '/profile-request', { name: 'x y z', grade: 'یازدهم', field: 'تجربی', school: 'a', note: '' }, t)).status, 400, 'one pending at a time');
  const leila = await login('09353334455', true); // Member, mentor of student 1
  const reqs = (await call('GET', '/admin/requests', undefined, leila)).body;
  const mine = reqs.find((r: { id: number }) => r.id === rq.body.id);
  assert.ok(mine);
  const rej = await call('POST', `/admin/requests/${mine.id}/reject`, { reason: 'کو' }, leila);
  assert.equal(rej.status, 400, 'reason required');
  assert.equal((await call('POST', `/admin/requests/${mine.id}/approve`, {}, leila)).status, 200);
  const me = (await call('GET', '/me', undefined, t)).body;
  assert.equal(me.school, 'دبیرستان البرز');
  const n = (await call('GET', '/notifications', undefined, t)).body;
  assert.equal(n[0].icon, 'verified');
});

test('member scope: assigned students only; no bank access', async () => {
  const leila = await login('09353334455', true);
  const studs = (await call('GET', '/admin/students', undefined, leila)).body as { mentorId: number }[];
  assert.ok(studs.length > 0 && studs.every((s) => s.mentorId === 4));
  assert.equal((await call('GET', '/admin/students/5', undefined, leila)).status, 403);
  assert.equal((await call('GET', '/admin/questions', undefined, leila)).status, 403);
  assert.equal((await call('PUT', '/admin/students/1/mentor', { mentorId: 1 }, leila)).status, 403);
});

test('owner: bank CRUD, scoring settings, simulator', async () => {
  const owner = await login('09121234567', true);
  const list = await call('GET', '/admin/questions?grade=یازدهم&lesson=زیست‌شناسی&limit=5', undefined, owner);
  assert.equal(list.status, 200);
  assert.equal(list.body.items.length, 5);
  const bad = await call('POST', '/admin/questions', { grade: 'یازدهم', lesson: 'شیمی', text: 'x', options: ['a', 'b', 'c', ''], answer: null }, owner);
  assert.equal(bad.status, 400);
  const q = await call('POST', '/admin/questions', { grade: 'یازدهم', lesson: 'ریاضی', text: 'حاصل؟', options: ['۲/۲۰', 'ب', 'ج', 'د'], answer: 0, difficulty: 'سخت' }, owner);
  assert.equal(q.status, 200);
  assert.deepEqual(q.body.options[0], ['۲', '۲۰'], 'fractions typed as ۲/۲۰ are stored stacked');
  assert.equal(q.body.difficulty, 'دشوار', 'legacy labels map onto the 5 levels');
  const sc = (await call('GET', '/admin/settings/scoring', undefined, owner)).body;
  const badW = await call('PUT', '/admin/settings/scoring', { ...sc, gradeWeights: { 'دهم': 50, 'یازدهم': 30, 'دوازدهم': 30 } }, owner);
  assert.equal(badW.status, 400);
  const okW = await call('PUT', '/admin/settings/scoring', { ...sc, gradeWeights: { 'دهم': 50, 'یازدهم': 25, 'دوازدهم': 25 } }, owner);
  assert.equal(okW.status, 200);
  const sim = await call('POST', '/admin/simulate', { grade: 'ترکیبی', lessons: [], n: 20 }, owner);
  assert.deepEqual(sim.body.alloc.map((a: { want: number }) => a.want), [10, 5, 5]);
});

test('excel/csv question import reports row errors', async () => {
  const owner = await login('09121234567', true);
  const csv = 'مقطع,درس,فصل,موضوع,متن سؤال,گزینه ۱,گزینه ۲,گزینه ۳,گزینه ۴,پاسخ صحیح\n' +
    'یازدهم,زیست‌شناسی,تنظیم عصبی,پتانسیل عمل,"پتانسیل آرامش، چند میلی‌ولت است؟",+۳۰,−۳۰,−۷۰,صفر,ج\n' +
    'یازدهم,زیست‌شناسی,ایمنی‌شناسی,,سؤال نمونه,الف,ب,ج,د,2\n' +
    'نهم,شیمی,,,x,a,b,c,d,1\n';
  const m = multipart('file', 'q.csv', 'text/csv', csv);
  const v = await app.inject({ method: 'POST', url: '/api/v1/admin/import/questions/validate', payload: m.payload, headers: { ...m.headers, authorization: 'Bearer ' + owner } });
  const body = v.json();
  assert.equal(body.ok, 1);
  assert.equal(body.errors.length, 2);
  assert.equal(body.errors[0].row, 3);
  const c = await call('POST', '/admin/import/questions/commit', { rows: body.rows }, owner);
  assert.equal(c.body.created, 1);
});

test('pdf import without OCR explains why; asset upload rules', async () => {
  const owner = await login('09121234567', true);
  const pdf = multipart('file', 'a.pdf', 'application/pdf', '%PDF-1.4\n%%EOF');
  const r = await app.inject({ method: 'POST', url: '/api/v1/admin/pdf-imports', payload: pdf.payload, headers: { ...pdf.headers, authorization: 'Bearer ' + owner } });
  assert.equal(r.statusCode, 400);
  assert.match(r.json().message, /OCR/);
  // non-square logo is rejected
  const png = Buffer.alloc(33);
  png.writeUInt32BE(0x89504e47, 0);
  png.writeUInt32BE(1024, 16);
  png.writeUInt32BE(512, 20);
  const up = multipart('file', 'logo.png', 'image/png', png);
  const a = await app.inject({ method: 'POST', url: '/api/v1/admin/assets/logo', payload: up.payload, headers: { ...up.headers, authorization: 'Bearer ' + owner } });
  assert.equal(a.statusCode, 400);
  assert.match(a.json().message, /مربع/);
  const sup = await call('PUT', '/admin/support', { tg: '@ab', bale: 'mamanpapli' }, owner);
  assert.equal(sup.status, 400);
});

test('team invite → join → login', async () => {
  const owner = await login('09121234567', true);
  const inv = await call('POST', '/admin/team/invite', { phone: '09120000001', role: 'Member', access: { bank: 'view', app: 'none', team: 'none' }, scope: 'assigned' }, owner);
  assert.equal(inv.status, 200);
  assert.equal((await call('POST', '/admin/team/invite', { phone: '09120000001', role: 'Member', access: { bank: 'view', app: 'none', team: 'none' }, scope: 'assigned' }, owner)).status, 400);
  assert.equal((await call('POST', '/admin/auth/join/check', { phone: '09129999999' })).status, 400);
  assert.equal((await call('POST', '/admin/auth/join/check', { phone: '09120000001' })).status, 200);
  const j = await call('POST', '/admin/auth/join', { phone: '09120000001', name: 'عضو جدید', password: 'abcdefgh', password2: 'abcdefgh' });
  assert.equal(j.status, 200);
  assert.equal(j.body.user.status, 'active');
  const q = await call('GET', '/admin/questions', undefined, j.body.token);
  assert.equal(q.status, 200, 'bank: view');
  const w = await call('POST', '/admin/questions', { grade: 'یازدهم', lesson: 'شیمی', text: 'x', options: ['a', 'b', 'c', 'd'], answer: 1 }, j.body.token);
  assert.equal(w.status, 403, 'view cannot write');
});

test('competition leaderboard and chat', async () => {
  const t = await login('09123456789');
  const c = await call('GET', '/competition', undefined, t);
  assert.equal(c.status, 200);
  assert.equal(c.body.group.size, 8);
  assert.ok(c.body.rows.some((r: { me: boolean }) => r.me));
  const m = await call('POST', '/chat', { text: 'سلام' }, t);
  assert.equal(m.body.fromStudent, true);
  const leila = await login('09353334455', true);
  const thread = (await call('GET', '/admin/students/1/chat', undefined, leila)).body;
  assert.equal(thread[thread.length - 1].text, 'سلام');
});
