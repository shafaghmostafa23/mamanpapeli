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
import { answerIndex } from '../src/routes/bank.ts';
import { parseCSV } from '../src/sheets.ts';

let app: FastifyInstance;
let DBX: ReturnType<typeof openDb>;
let tmp: string;

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-api-'));
  const cfg = { ...loadConfig({ NODE_ENV: 'test' }), dbFile: ':memory:', uploadsDir: path.join(tmp, 'uploads') };
  const db = openDb(':memory:');
  DBX = db;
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

test('bank: exact question IDs across scripts, filters and both sort directions', async () => {
  const token = await login('09121234567', true);
  const search = (params: string) => call('GET', '/admin/questions?' + params, undefined, token);
  const first = (await search('order=asc&limit=2')).body.items;
  const last = (await search('limit=2')).body.items;
  assert.ok(first[0].id < first[1].id && last[0].id > last[1].id);
  assert.equal((await search('order=asc&offset=1&limit=1')).body.items[0].id, first[1].id);
  const id = last[0].id;
  for (const locale of ['en', 'fa-IR', 'ar-EG']) {
    const value = Number(id).toLocaleString(locale, { useGrouping: false });
    const result = await search('questionId=' + encodeURIComponent('#' + value));
    assert.equal(result.body.total, 1);
    assert.equal(result.body.items[0].id, id);
  }
  assert.equal((await search('questionId=' + id + '&q=not-a-real-question-xyz')).body.total, 0);
  assert.equal((await search('questionId=' + (id + 1))).body.total, 0);
  assert.equal((await search('questionId=12abc')).status, 400);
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
  assert.equal(q.body.difficulty, 'سخت', 'legacy labels map onto the 3 levels');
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

test('broken pdf is refused; asset upload rules', async () => {
  const owner = await login('09121234567', true);
  const pdf = multipart('file', 'a.pdf', 'application/pdf', '%PDF-1.4\n%%EOF');
  const r = await app.inject({ method: 'POST', url: '/api/v1/admin/pdf-imports', payload: pdf.payload, headers: { ...pdf.headers, authorization: 'Bearer ' + owner } });
  assert.equal(r.statusCode, 400);
  assert.match(r.json().message, /PDF/);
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

test('config: dynamic fields, grades, texts and kinds', async () => {
  const c = await call('GET', '/config');
  assert.deepEqual(c.body.fields, ['تجربی']);
  assert.deepEqual(c.body.signupGrades, ['دهم', 'یازدهم', 'دوازدهم', 'فارغ‌التحصیل']);
  assert.ok(c.body.texts['mentor.title']);
  assert.ok(c.body.kinds.desc > 0 && c.body.kinds.mcq > 0);
  assert.deepEqual(Object.keys(c.body.difficultyWeights), ['ساده', 'متوسط', 'سخت']);
  // a field the admin hasn't defined is rejected at sign-up
  const r = await call('POST', '/auth/signup', { name: 'رشته تست', phone: '09301110000', password: 'abcd1234', password2: 'abcd1234', birth: { y: 1388, m: 1, d: 1 }, grade: 'دهم', field: 'انسانی' });
  assert.equal(r.status, 400);
  assert.ok(r.body.fields.field);
  // the admin adds a field and limits a lesson to it
  const a = await login('09121234567', true);
  const tx = await call('PUT', '/admin/structure/taxonomy', { fields: ['تجربی', 'انسانی'], grades: ['دهم', 'یازدهم', 'دوازدهم'], graduate: false }, a);
  assert.equal(tx.status, 200);
  await call('POST', '/admin/structure/lessons', { name: 'ادبیات', fields: ['انسانی'] }, a);
  const c2 = await call('GET', '/config');
  assert.deepEqual(c2.body.fields, ['تجربی', 'انسانی']);
  assert.ok(!c2.body.signupGrades.includes('فارغ‌التحصیل'));
  const ok = await call('POST', '/auth/signup', { name: 'رشته تست', phone: '09301110000', password: 'abcd1234', password2: 'abcd1234', birth: { y: 1388, m: 1, d: 1 }, grade: 'دهم', field: 'انسانی' });
  assert.equal(ok.status, 200);
  const mc = await call('GET', '/me/config', undefined, ok.body.token);
  assert.ok(mc.body.lessons.some((l: { name: string }) => l.name === 'ادبیات'));
  const tc = await call('GET', '/me/config', undefined, await login('09123456789'));
  assert.ok(!tc.body.lessons.some((l: { name: string }) => l.name === 'ادبیات'), 'lesson of another field is hidden');
  await call('PUT', '/admin/structure/taxonomy', { fields: ['تجربی'], grades: ['دهم', 'یازدهم', 'دوازدهم'], graduate: true }, a);
});

test('admin texts override defaults and validate placeholders', async () => {
  const a = await login('09121234567', true);
  const bad = await call('PUT', '/admin/texts', { 'finish.blanks': 'بدون عدد' }, a);
  assert.equal(bad.status, 400);
  const ok = await call('PUT', '/admin/texts', { 'mentor.title': 'گفتگو با مشاور', 'finish.blanks': '{n} تا مونده' }, a);
  assert.equal(ok.status, 200);
  const c = await call('GET', '/config');
  assert.equal(c.body.texts['mentor.title'], 'گفتگو با مشاور');
  // any literal app text can be overridden; unknown keys are ignored
  const lit = await call('PUT', '/admin/texts', { 'عملکرد من': 'کارنامه‌ی کلی من', 'متن ناشناخته': 'x' }, a);
  assert.equal(lit.status, 200);
  const c2 = await call('GET', '/config');
  assert.equal(c2.body.texts['عملکرد من'], 'کارنامه‌ی کلی من');
  assert.equal(c2.body.texts['متن ناشناخته'], undefined);
  await call('PUT', '/admin/texts', {}, a);
  assert.equal((await call('GET', '/config')).body.texts['mentor.title'], 'ارتباط با منتور');
});

test('per-lesson builder settings narrow each lesson separately', async () => {
  const t = await login('09123456789');
  const all = await call('POST', '/builder/availability', { grades: ['یازدهم'], lessons: ['زیست‌شناسی', 'شیمی'] }, t);
  const per = await call(
    'POST',
    '/builder/availability',
    { grades: ['یازدهم'], lessons: ['زیست‌شناسی', 'شیمی'], per: [{ lesson: 'زیست‌شناسی', chapter: 'تنظیم عصبی', diff: ['متوسط'] }, { lesson: 'شیمی' }] },
    t,
  );
  assert.equal(per.status, 200);
  assert.ok(per.body.byLesson['زیست‌شناسی'] < all.body.byLesson['زیست‌شناسی']);
  assert.equal(per.body.byLesson['شیمی'], all.body.byLesson['شیمی']);
  assert.equal(per.body.total, per.body.byLesson['زیست‌شناسی'] + per.body.byLesson['شیمی']);
  assert.ok(per.body.chaptersByLesson['شیمی'].length > 0);
  assert.ok(Object.keys(per.body.diffByLesson['زیست‌شناسی']).length > 1, 'difficulty counts ignore the lesson’s own difficulty pick');
  const n = Math.min(4, per.body.total);
  const ex = await call('POST', '/exams', { name: 'ترکیبی', goal: 'تست', grades: ['یازدهم'], lessons: ['زیست‌شناسی', 'شیمی'], per: [{ lesson: 'زیست‌شناسی', chapter: 'تنظیم عصبی', diff: ['متوسط'] }, { lesson: 'شیمی' }], count: n }, t);
  assert.equal(ex.status, 200);
  for (const q of ex.body.questions) if (q.lesson === 'زیست‌شناسی') assert.equal(q.chapter, 'تنظیم عصبی');
  // several chapters at once
  const two = await call('POST', '/builder/availability', { grades: ['یازدهم'], lessons: ['زیست‌شناسی'], per: [{ lesson: 'زیست‌شناسی', chapters: ['تنظیم عصبی', 'حواس'] }] }, t);
  const one = await call('POST', '/builder/availability', { grades: ['یازدهم'], lessons: ['زیست‌شناسی'], per: [{ lesson: 'زیست‌شناسی', chapters: ['حواس'] }] }, t);
  const nerve = await call('POST', '/builder/availability', { grades: ['یازدهم'], lessons: ['زیست‌شناسی'], per: [{ lesson: 'زیست‌شناسی', chapters: ['تنظیم عصبی'] }] }, t);
  assert.equal(two.body.total, one.body.total + nerve.body.total);
  assert.ok(one.body.total > 0);
  const re = await call('POST', `/exams/${ex.body.id}/retake`, undefined, t);
  assert.equal(re.status, 200);
});

test('descriptive exam: model answers, self-grading, no negative marking', async () => {
  const t = await login('09123456789');
  const av = await call('POST', '/builder/availability', { kind: 'desc', grades: ['دهم', 'یازدهم', 'دوازدهم'], lessons: ['زیست‌شناسی'] }, t);
  assert.equal(av.body.total, 3);
  const ex = await call('POST', '/exams', { name: 'تشریحی', goal: 'تست', kind: 'desc', grades: ['دهم', 'یازدهم', 'دوازدهم'], lessons: ['زیست‌شناسی'], count: 3 }, t);
  assert.equal(ex.status, 200);
  assert.equal(ex.body.kind, 'desc');
  assert.ok(ex.body.questions.every((q: { kind: string; options: unknown[] }) => q.kind === 'desc' && q.options.length === 0));
  assert.ok(ex.body.answerTexts.every((a: string) => a.length > 0));
  assert.equal(ex.body.std, 240 + 300 + 300, 'std = Σ own solve times');
  const sub = await call('POST', `/exams/${ex.body.id}/submit`, { answers: [1, 0, null], elapsed: 400 }, t);
  assert.equal(sub.status, 200);
  assert.deepEqual([sub.body.exam.c, sub.body.exam.w, sub.body.exam.b], [1, 1, 1]);
  assert.equal(sub.body.exam.kind, 'desc');
  assert.equal(Math.round(sub.body.exam.neg), 33, 'no negative marking');
  const rv = await call('GET', `/exams/${ex.body.id}`, undefined, t);
  assert.ok(rv.body.items[0].answerText);
  // mcq pool never includes descriptive questions
  const m = await call('POST', '/exams', { name: 'تستی', goal: 'تست', grades: ['یازدهم'], lessons: ['زیست‌شناسی'], count: 10 }, t);
  assert.ok(m.body.questions.every((q: { kind: string }) => q.kind === 'mcq'));
  const wrongLen = await call('POST', `/exams/${m.body.id}/submit`, { answers: [0], elapsed: 10 }, t);
  assert.equal(wrongLen.status, 400);
});

test('admin creates descriptive questions with validation', async () => {
  const a = await login('09121234567', true);
  const base = { grade: 'دهم', lesson: 'شیمی', text: 'سؤال تشریحی تست', options: [], answer: null, kind: 'desc' };
  assert.equal((await call('POST', '/admin/questions', { ...base, seconds: 120 }, a)).status, 400, 'needs a model answer');
  assert.equal((await call('POST', '/admin/questions', { ...base, answerText: 'پاسخ', seconds: 5 }, a)).status, 400, 'time range');
  const ok = await call('POST', '/admin/questions', { ...base, answerText: 'پاسخ کامل', seconds: 120, difficulty: 'سخت' }, a);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.kind, 'desc');
  assert.equal(ok.body.seconds, 120);
  assert.equal(ok.body.answerText, 'پاسخ کامل');
  const list = await call('GET', '/admin/questions?kind=desc&limit=50', undefined, a);
  assert.ok(list.body.items.every((q: { kind: string }) => q.kind === 'desc'));
  assert.equal((await call('POST', '/admin/questions', { ...base, difficulty: 'نسبتاً سخت', answerText: 'x', seconds: 60 }, a)).body.difficulty, 'سخت');
});

test('avatar crop is stored and returned', async () => {
  const t = await login('09123456789');
  const none = await call('PUT', '/me/avatar-crop', { x: 0.5, y: 0.5, z: 1, w: 100, h: 100 }, t);
  assert.equal(none.status, 400, 'no photo yet');
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
  const mp = multipart('file', 'a.png', 'image/png', png);
  const up = await app.inject({ method: 'POST', url: '/api/v1/me/avatar', payload: mp.payload, headers: { ...mp.headers, authorization: 'Bearer ' + t } });
  assert.equal(up.statusCode, 200);
  const c = await call('PUT', '/me/avatar-crop', { x: 0.3, y: 0.6, z: 1.5, w: 800, h: 600 }, t);
  assert.equal(c.status, 200);
  assert.deepEqual(c.body.avatarCrop, { x: 0.3, y: 0.6, z: 1.5, w: 800, h: 600 });
  assert.equal((await call('PUT', '/me/avatar-crop', { x: 2, y: 0.6, z: 1.5, w: 800, h: 600 }, t)).status, 400);
  const comp = await call('GET', '/competition', undefined, t);
  assert.equal(comp.body.group.league, undefined);
  assert.ok(comp.body.rows.find((r: { me: boolean }) => r.me).avatarCrop);
});

test('practice («آموزشی») exam: keys sent up front, no speed points, retake keeps mode', async () => {
  const t = await login('09123456789');
  const ex = await call('POST', '/exams', { name: 'آموزشی', goal: 'تمرین', kind: 'mcq', mode: 'practice', grades: ['یازدهم'], lessons: ['زیست‌شناسی'], count: 5 }, t);
  assert.equal(ex.status, 200);
  assert.equal(ex.body.mode, 'practice');
  assert.ok(ex.body.keys.every((k: number) => k >= 0 && k <= 3));
  const sub = await call('POST', `/exams/${ex.body.id}/submit`, { answers: ex.body.keys, elapsed: 5 }, t);
  assert.equal(sub.body.exam.c, 5);
  assert.equal(sub.body.exam.points.spd, 0, 'no speed points without a timer');
  assert.ok(sub.body.exam.points.acc > 0);
  assert.equal(sub.body.exam.mode, 'practice');
  const re = await call('POST', `/exams/${ex.body.id}/retake`, undefined, t);
  assert.equal(re.body.mode, 'practice');
  // timed exams never leak the keys
  const timed = await call('POST', '/exams', { name: 'زمان‌دار', goal: 'تست', grades: ['یازدهم'], lessons: ['زیست‌شناسی'], count: 3 }, t);
  assert.equal(timed.body.mode, 'timed');
  assert.ok(timed.body.keys.every((k: unknown) => k === null));
  // desc ignores mode
  const d = await call('POST', '/exams', { name: 'ت', goal: 'ت', kind: 'desc', mode: 'practice', grades: ['دهم', 'یازدهم', 'دوازدهم'], lessons: ['زیست‌شناسی'], count: 1 }, t);
  assert.equal(d.body.mode, 'timed');
});

test('weekly competition history: past weeks ranked, visible to the student and the admin', async () => {
  const t = await login('09123456789');
  const { weekRange } = await import('../src/competition.ts');
  const cur = weekRange();
  const lastWeek = new Date(cur.from.getTime() - 4 * 864e5).toISOString(); // middle of last week
  const twoAgo = new Date(cur.from.getTime() - 10 * 864e5).toISOString();
  // two students finish exams last week, one two weeks ago
  const me = DBX.prepare("SELECT id FROM students WHERE phone = '09123456789'").get() as { id: number };
  const other = DBX.prepare("SELECT id FROM students WHERE grade = (SELECT grade FROM students WHERE id = ?) AND field = (SELECT field FROM students WHERE id = ?) AND id != ? LIMIT 1").get(me.id, me.id, me.id) as { id: number };
  const ins = DBX.prepare(`INSERT INTO exams(student_id, name, grade_label, grades, lessons, n, std, status, c, w, b, acc_pts, spd_pts, elapsed, finished_at) VALUES (?, 'هفته', 'یازدهم', '[]', '[]', 10, 600, 'finished', ?, 1, 0, ?, ?, 300, ?)`);
  ins.run(me.id, 8, 160, 40, lastWeek);
  ins.run(other.id, 9, 300, 50, lastWeek);
  ins.run(me.id, 5, 100, 0, twoAgo);
  const h = await call('GET', '/competition/history?weeks=4', undefined, t);
  assert.equal(h.status, 200);
  const w1 = h.body.weeks.find((w: { weeksAgo: number }) => w.weeksAgo === 1);
  assert.ok(w1, 'last week listed');
  const meRow = w1.rows.find((r: { me: boolean }) => r.me);
  assert.ok(meRow.points.total >= 200);
  assert.equal(w1.rows[0].points.total >= w1.rows[1].points.total, true, 'sorted by points');
  assert.equal(w1.myRank, w1.rows.findIndex((r: { me: boolean }) => r.me) + 1);
  assert.ok(w1.rows.every((r: { exams: number }) => r.exams > 0), 'only participants are ranked');
  assert.ok(h.body.weeks.some((w: { weeksAgo: number }) => w.weeksAgo === 2));
  assert.equal(h.body.weeks[0].weeksAgo < h.body.weeks[h.body.weeks.length - 1].weeksAgo || h.body.weeks.length === 1, true, 'newest first');
  // admin sees the same group's history
  const a = await login('09121234567', true);
  const groups = await call('GET', '/admin/competition/groups', undefined, a);
  assert.equal(groups.status, 200);
  const ah = await call('GET', '/admin/competition/history?group=' + encodeURIComponent(h.body.group.key) + '&weeks=4', undefined, a);
  assert.equal(ah.status, 200);
  assert.deepEqual(ah.body.weeks.map((w: { label: string }) => w.label), h.body.weeks.map((w: { label: string }) => w.label));
  assert.equal((await call('GET', '/admin/competition/history?group=g:9999', undefined, a)).status, 404);
});

test('deleting questions removes them from the database; finished exams keep their score', async () => {
  const owner = await login('09121234567', true);
  const st = await login('09123456789');
  // a finished exam and one in progress, both using bank questions
  const mk = async () => (await call('POST', '/exams', { name: 'حذف', goal: 'تست', grades: ['یازدهم'], lessons: ['زیست‌شناسی'], count: 5 }, st)).body;
  const done = await mk();
  const doneQ = done.questions.map((q: { id: number }) => q.id) as number[];
  await call('POST', `/exams/${done.id}/submit`, { answers: [0, 1, 2, 3, 0], elapsed: 60 }, st);
  const running = await mk();
  const victim = doneQ[1]!;
  const runningUsesIt = running.questions.some((q: { id: number }) => q.id === victim);

  const before = (DBX.prepare('SELECT c, w, b FROM exams WHERE id = ?').get(done.id) as object);
  const r = await call('DELETE', '/admin/questions/' + victim, undefined, owner);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.deleted, 1);
  assert.equal((DBX.prepare('SELECT COUNT(*) n FROM questions WHERE id = ?').get(victim) as { n: number }).n, 0);
  assert.equal((DBX.prepare('SELECT COUNT(*) n FROM exam_items WHERE question_id = ?').get(victim) as { n: number }).n, 0);
  // the finished exam is still there with its score; review shows the other four with their answers
  assert.deepEqual(DBX.prepare('SELECT c, w, b FROM exams WHERE id = ?').get(done.id), before);
  const rv = (await call('GET', `/exams/${done.id}/session`, undefined, st)).body;
  assert.equal(rv.questions.length, 4);
  assert.deepEqual(rv.answers, [0, 2, 3, 0]);
  if (runningUsesIt) assert.equal((DBX.prepare('SELECT COUNT(*) n FROM exams WHERE id = ?').get(running.id) as { n: number }).n, 0);

  // bulk: chosen ids, and «everything this filter shows» guarded by the expected count
  const two = (DBX.prepare("SELECT id FROM questions WHERE kind = 'mcq' LIMIT 2").all() as { id: number }[]).map((x) => x.id);
  const b1 = await call('POST', '/admin/questions/delete', { ids: two }, owner);
  assert.equal(b1.body.deleted, 2);
  const lesson = (DBX.prepare('SELECT l.name FROM questions q JOIN lessons l ON l.id = q.lesson_id LIMIT 1').get() as { name: string }).name;
  const n = (DBX.prepare('SELECT COUNT(*) n FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE l.name = ?').get(lesson) as { n: number }).n;
  const wrong = await call('POST', '/admin/questions/delete', { all: true, expect: n + 1, filter: { lesson } }, owner);
  assert.equal(wrong.status, 400);
  const all = await call('POST', '/admin/questions/delete', { all: true, expect: n, filter: { lesson } }, owner);
  assert.equal(all.body.deleted, n);
  assert.equal((DBX.prepare('SELECT COUNT(*) n FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE l.name = ?').get(lesson) as { n: number }).n, 0);
  // viewers can't delete
  const member = await login('09353334455', true);
  assert.equal((await call('POST', '/admin/questions/delete', { ids: [1] }, member)).status, 403);
});

test('structure: Excel per field and for everything, order, move and delete', async () => {
  const owner = await login('09121234567', true);
  const commit = (rows: string[][], field?: string) => call('POST', '/admin/import/structure/commit', { rows, field }, owner);
  const tree = async () => (await call('GET', '/admin/structure', undefined, owner)).body;

  // whole structure with a «رشته» column; columns found by header, file order kept
  const all = await commit([
    ['مقطع', 'درس', 'فصل', 'موضوع', 'رشته'],
    ['دهم', 'نجوم', 'ستاره‌ها', 'خورشید', 'تجربی، ریاضی'],
    ['دهم', 'نجوم', 'ستاره‌ها', 'غول سرخ', 'تجربی'],
    ['دهم', 'نجوم', 'سیاره‌ها', '', 'تجربی'],
    ['دهم', 'هنر', 'رنگ', '', 'هنر'],
  ]);
  assert.equal(all.status, 200, JSON.stringify(all.body));
  let s = await tree();
  assert.deepEqual(s.lessonFields['نجوم'], ['تجربی', 'ریاضی']);
  assert.ok(s.taxonomy.fields.includes('هنر'), 'unknown field added');
  assert.equal(s.lessons[0], 'نجوم');
  const node = s.tree.find((n: { grade: string; lesson: string }) => n.grade === 'دهم' && n.lesson === 'نجوم');
  assert.deepEqual(node.chapters.map((c: { name: string }) => c.name), ['ستاره‌ها', 'سیاره‌ها']);
  assert.deepEqual(node.chapters[0].topics.map((t: { name: string }) => t.name), ['خورشید', 'غول سرخ']);

  // one field: lessons open to every field stay open; others gain the field; chapters follow the file
  const one = await commit([['مقطع', 'درس', 'فصل'], ['دهم', 'نجوم', 'سیاره‌ها'], ['دهم', 'نجوم', 'کهکشان']], 'انسانی');
  assert.equal(one.status, 200, JSON.stringify(one.body));
  s = await tree();
  assert.deepEqual(s.lessonFields['نجوم'], ['تجربی', 'ریاضی', 'انسانی']);
  const n2 = s.tree.find((n: { grade: string; lesson: string }) => n.grade === 'دهم' && n.lesson === 'نجوم');
  assert.deepEqual(n2.chapters.map((c: { name: string }) => c.name), ['سیاره‌ها', 'کهکشان', 'ستاره‌ها']);
  assert.equal((await commit([['رشته', 'مقطع', 'درس', 'فصل'], ['ریاضی', 'دهم', 'نجوم', 'x']], 'انسانی')).status, 400);

  // move and delete
  const ch = n2.chapters;
  await call('POST', '/admin/structure/move', { kind: 'chapter', id: ch[2].id, dir: -1 }, owner);
  s = await tree();
  assert.deepEqual(s.tree.find((n: { grade: string; lesson: string }) => n.grade === 'دهم' && n.lesson === 'نجوم').chapters.map((c: { name: string }) => c.name), ['سیاره‌ها', 'ستاره‌ها', 'کهکشان']);
  await call('POST', '/admin/structure/move', { kind: 'lesson', name: 'هنر', dir: -1 }, owner);
  assert.equal((await tree()).lessons[0], 'هنر');
  const topic = ch[2].topics[1];
  assert.equal((await call('POST', '/admin/structure/delete', { kind: 'topic', id: topic.id }, owner)).status, 200);
  assert.equal((await call('POST', '/admin/structure/delete', { kind: 'chapter', id: ch[0].id }, owner)).status, 200);
  // a lesson goes with its questions
  const lid = (DBX.prepare("SELECT id FROM lessons WHERE name = 'هنر'").get() as { id: number }).id;
  DBX.prepare("INSERT INTO questions(grade, lesson_id, text, options, answer) VALUES ('دهم', ?, 'سؤال هنر', '[\"a\",\"b\",\"c\",\"d\"]', 0)").run(lid);
  const dl = await call('POST', '/admin/structure/delete', { kind: 'lesson', name: 'هنر' }, owner);
  assert.equal(dl.body.deleted, 1);
  assert.ok(!(await tree()).lessons.includes('هنر'));
  assert.equal((DBX.prepare('SELECT COUNT(*) n FROM questions WHERE lesson_id = ?').get(lid) as { n: number }).n, 0);
});

test('«ترکیبی» is built by the app: skipped on import, per-chapter combined in the builder', async () => {
  const owner = await login('09121234567', true);
  const st = await login('09123456789');
  const rows = [
    ['مقطع', 'درس', 'فصل', 'موضوع'],
    ['دهم', 'شیمی', 'کیهان', 'گفتار ۱: الفبای کیهان'],
    ['دهم', 'شیمی', 'کیهان', 'گفتار ۲: عنصرها'],
    ['دهم', 'شیمی', 'کیهان', 'ترکیبی'],
    ['دهم', 'شیمی', 'هوا', 'گفتار ۱: هواکره'],
    ['دهم', 'شیمی', 'هوا', 'ترکیبی'],
    ['دهم', 'شیمی', 'ترکیب کتاب درسی', 'ترکیبی'],
  ];
  const v = await call('POST', '/admin/import/structure/commit', { rows }, owner);
  assert.equal(v.status, 200, JSON.stringify(v.body));
  const node = (await call('GET', '/admin/structure', undefined, owner)).body.tree.find((n: { grade: string; lesson: string }) => n.grade === 'دهم' && n.lesson === 'شیمی');
  const names = node.chapters.map((c: { name: string }) => c.name);
  assert.ok(names.includes('کیهان') && names.includes('هوا') && !names.some((n: string) => n.startsWith('ترکیب')));
  const kh = node.chapters.find((c: { name: string }) => c.name === 'کیهان');
  assert.deepEqual(kh.topics.map((t: { name: string }) => t.name), ['گفتار ۱: الفبای کیهان', 'گفتار ۲: عنصرها']);
  assert.equal((await call('POST', '/admin/structure/topics', { chapterId: kh.id, name: 'ترکیبی' }, owner)).status, 400);

  // questions: two topics of کیهان, one in کیهان without a topic, one in هوا
  const lid = (DBX.prepare("SELECT id FROM lessons WHERE name = 'شیمی'").get() as { id: number }).id;
  const ids = Object.fromEntries((DBX.prepare("SELECT c.name cn, t.name tn, c.id cid, t.id tid FROM chapters c LEFT JOIN topics t ON t.chapter_id = c.id WHERE c.lesson_id = ? AND c.grade = 'دهم' AND c.name IN ('کیهان','هوا')").all(lid) as { cn: string; tn: string | null; cid: number; tid: number | null }[]).map((r) => [r.cn + '|' + (r.tn ?? ''), r]));
  const ins = (cid: number, tid: number | null, t: string) => DBX.prepare("INSERT INTO questions(grade, lesson_id, chapter_id, topic_id, text, options, answer) VALUES ('دهم', ?, ?, ?, ?, '[\"a\",\"b\",\"c\",\"d\"]', 0)").run(lid, cid, tid, t);
  const k1 = ids['کیهان|گفتار ۱: الفبای کیهان']!;
  const k2 = ids['کیهان|گفتار ۲: عنصرها']!;
  const h1 = ids['هوا|گفتار ۱: هواکره']!;
  ins(k1.cid, k1.tid, 'ک۱'); ins(k2.cid, k2.tid, 'ک۲'); ins(k1.cid, null, 'ک-ترکیبی'); ins(h1.cid, h1.tid, 'ه۱');
  const av = async (per: object) => (await call('POST', '/builder/availability', { grades: ['دهم'], lessons: ['شیمی'], per: [{ lesson: 'شیمی', ...per }] }, st)).body.total as number;
  const app = (await call('POST', '/builder/availability', { grades: ['دهم'], lessons: ['شیمی'] }, st)).body.chaptersByLesson['شیمی'];
  assert.ok(!app.some((c: { name: string; topics: string[] }) => c.name.startsWith('ترکیب') || c.topics.includes('ترکیبی')));
  // «ترکیبی» of کیهان = all three of its questions (with or without a topic)
  assert.equal(await av({ chapters: ['کیهان'] }), 3);
  // کیهان › گفتار ۱ only, plus the whole of هوا
  assert.equal(await av({ chapters: ['کیهان', 'هوا'], topics: ['کیهان›گفتار ۱: الفبای کیهان'] }), 2);
  // «ترکیب کتاب درسی» = everything in the lesson for that grade (at least our four)
  assert.ok((await av({})) >= 4);
});

test('descriptive questions: Excel «شماره، سؤال، جواب» or typed, for a chosen lesson / chapter', async () => {
  const owner = await login('09121234567', true);
  const csv = 'شماره,سؤال,جواب\n1,چرا آسمان آبی است؟,پراکندگی ریلی نور آبی بیشتر است.\n2,فتوسنتز را تعریف کن.,ساخت مواد آلی از کربن دی‌اکسید و آب با انرژی نور.\n3,,بدون سؤال\n';
  const f = multipart('file', 'd.csv', 'text/csv', csv);
  const v = await app.inject({ method: 'POST', url: '/api/v1/admin/import/desc/validate', payload: f.payload, headers: { ...f.headers, authorization: 'Bearer ' + owner } });
  assert.equal(v.statusCode, 200, v.body);
  assert.equal(v.json().items.length, 2);
  assert.equal(v.json().errors.length, 1);
  const ch = (DBX.prepare("SELECT c.id FROM chapters c JOIN lessons l ON l.id = c.lesson_id WHERE l.name = 'زیست‌شناسی' AND c.grade = 'یازدهم' LIMIT 1").get() as { id: number }).id;
  const items = [...v.json().items, { num: 3, text: 'نقش کلیه در هم‌ایستایی را بنویس.', answer: 'تنظیم آب و یون‌ها.' }];
  const r = await call('POST', '/admin/questions/desc-batch', { grade: 'یازدهم', lesson: 'زیست‌شناسی', chapterId: ch, difficulty: 'نسبتا دشوار', minutes: 4, items }, owner);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.created, 3);
  const saved = DBX.prepare("SELECT kind, answer_text, seconds, chapter_id, difficulty FROM questions WHERE text = 'چرا آسمان آبی است؟'").get() as { kind: string; answer_text: string; seconds: number; chapter_id: number; difficulty: string };
  assert.deepEqual({ ...saved }, { kind: 'desc', answer_text: 'پراکندگی ریلی نور آبی بیشتر است.', seconds: 240, chapter_id: ch, difficulty: 'سخت' });
  // the same again → refused as duplicates; an empty answer → refused
  const dup = await call('POST', '/admin/questions/desc-batch', { grade: 'یازدهم', lesson: 'زیست‌شناسی', items: items.slice(0, 1) }, owner);
  assert.equal(dup.status, 400);
  assert.match(dup.body.message, /تکراری/);
  const empty = await call('POST', '/admin/questions/desc-batch', { grade: 'یازدهم', lesson: 'زیست‌شناسی', items: [{ text: 'سؤال بی‌جواب تازه', answer: ' ' }] }, owner);
  assert.equal(empty.status, 400);
});

test('lesson + grade: builder picks one grade, renames keep exams working, delete one grade only', async () => {
  const owner = await login('09121234567', true);
  const st = await login('09123456789');
  // a lesson that still has questions in یازدهم and also exists in دهم (earlier tests delete some)
  const L = (DBX.prepare("SELECT l.name n FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE q.grade = 'یازدهم' AND q.kind = 'mcq' GROUP BY l.name HAVING COUNT(*) >= 4 ORDER BY COUNT(*) DESC LIMIT 1").get() as { n: string }).n;
  const av = (await call('POST', '/builder/availability', { grades: ['دهم', 'یازدهم'], lessons: [L + '@یازدهم'], per: [{ lesson: L + '@یازدهم' }] }, st)).body;
  assert.ok(av.lessonGrades[L].includes('یازدهم'));
  const onlyEleventh = av.byLesson[L + '@یازدهم'];
  const eleventh = (DBX.prepare("SELECT COUNT(*) n FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE l.name = ? AND q.grade = 'یازدهم' AND q.kind = 'mcq'").get(L) as { n: number }).n;
  assert.equal(onlyEleventh, eleventh);
  // an exam of «زیست‌شناسی یازدهم» has only that grade's questions and shows the label
  const exR = await call('POST', '/exams', { name: 'پایه', goal: 'تست', grades: ['دهم', 'یازدهم'], lessons: [L + '@یازدهم'], per: [{ lesson: L + '@یازدهم' }], count: 4 }, st);
  assert.equal(exR.status, 200, JSON.stringify(exR.body));
  const ex = exR.body;
  assert.ok(ex.questions.every((q: { grade: string }) => q.grade === 'یازدهم'));
  assert.deepEqual(ex.lessons, [L + ' یازدهم']);

  // rename the lesson: exams keep their settings and a retake still works
  const r = await call('POST', '/admin/structure/rename', { kind: 'lesson', name: L, to: 'زیست' }, owner);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const per = JSON.parse((DBX.prepare('SELECT per, lessons FROM exams WHERE id = ?').get(ex.id) as { per: string }).per);
  assert.equal(per[0].lesson, 'زیست@یازدهم');
  await call('POST', `/exams/${ex.id}/submit`, { answers: [0, 0, 0, 0], elapsed: 30 }, st);
  const again = await call('POST', `/exams/${ex.id}/retake`, undefined, st);
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.deepEqual(again.body.lessons, ['زیست یازدهم']);
  // chapter / topic / field renames
  const ch = DBX.prepare("SELECT c.id, c.name FROM chapters c JOIN lessons l ON l.id = c.lesson_id WHERE l.name = 'زیست' LIMIT 1").get() as { id: number; name: string };
  assert.equal((await call('POST', '/admin/structure/rename', { kind: 'chapter', id: ch.id, to: 'فصل تازه' }, owner)).status, 200);
  assert.equal((DBX.prepare('SELECT name FROM chapters WHERE id = ?').get(ch.id) as { name: string }).name, 'فصل تازه');
  assert.equal((await call('POST', '/admin/structure/rename', { kind: 'chapter', id: ch.id, to: 'ترکیبی' }, owner)).status, 400);
  const fr = await call('POST', '/admin/structure/rename', { kind: 'field', name: 'تجربی', to: 'علوم تجربی' }, owner);
  assert.equal(fr.status, 200);
  assert.equal((DBX.prepare("SELECT COUNT(*) n FROM students WHERE field = 'تجربی'").get() as { n: number }).n, 0);

  // delete «زیست» from دهم only
  const before11 = (DBX.prepare("SELECT COUNT(*) n FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE l.name = 'زیست' AND q.grade = 'یازدهم'").get() as { n: number }).n;
  const d = await call('POST', '/admin/structure/delete', { kind: 'lesson', name: 'زیست', grade: 'دهم' }, owner);
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.equal((DBX.prepare("SELECT COUNT(*) n FROM chapters c JOIN lessons l ON l.id = c.lesson_id WHERE l.name = 'زیست' AND c.grade = 'دهم'").get() as { n: number }).n, 0);
  assert.equal((DBX.prepare("SELECT COUNT(*) n FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE l.name = 'زیست' AND q.grade = 'دهم'").get() as { n: number }).n, 0);
  assert.equal((DBX.prepare("SELECT COUNT(*) n FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE l.name = 'زیست' AND q.grade = 'یازدهم'").get() as { n: number }).n, before11);
  const av2 = (await call('POST', '/builder/availability', { grades: ['دهم', 'یازدهم'], lessons: [] }, st)).body;
  assert.ok(!av2.lessonGrades['زیست']?.includes('دهم') && av2.lessonGrades['زیست'].includes('یازدهم'));
});

test('formula editor: LaTeX (and \\ce chemistry) → stored SVG token; broken LaTeX is refused', async () => {
  const owner = await login('09121234567', true);
  const r = await call('POST', '/admin/formula/render', { tex: '\\ce{2H2 + O2 -> 2H2O}' }, owner);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.token, /^\[\[img:formulas\/[0-9a-f]+\.svg\|\d+\|\d+\|tex=/);
  const bad = await call('POST', '/admin/formula/render', { tex: '\\frac{1' }, owner);
  assert.equal(bad.status, 400);
  const sn = await call('PUT', '/admin/formula/snippets', { custom: [{ label: 'من', tex: 'E=mc^2' }] }, owner);
  assert.equal(sn.status, 200);
  assert.equal(sn.body.all.custom.at(-1).tex, 'E=mc^2');
});

test('question sources and years: admin lists, several years per question, typed values remembered, filters', async () => {
  const owner = await login('09121234567', true);
  const st0 = (await call('GET', '/admin/structure', undefined, owner)).body;
  assert.ok(st0.meta.sources.length && st0.meta.years.includes('1405'));
  // the admin edits the lists (years cleaned: «۹۸» → 1398, newest first, no repeats)
  const m = await call('PUT', '/admin/structure/meta', { sources: ['کنکور سراسری', ' کنکور سراسری ', 'قلم‌چی'], years: ['۹۸', '1401', '1401'] }, owner);
  assert.equal(m.status, 200, JSON.stringify(m.body));
  assert.deepEqual(m.body, { sources: ['کنکور سراسری', 'قلم‌چی'], years: ['1401', '1398'] });
  // a question set in two years, with a source typed by hand
  const q = await call('POST', '/admin/questions', { grade: 'یازدهم', lesson: 'شیمی', text: 'سؤال چندسالهٔ آزمایشی', options: ['a', 'b', 'c', 'd'], answer: 2, source: 'گاج', years: ['1398', '۱۴۰۳'] }, owner);
  assert.equal(q.status, 200, JSON.stringify(q.body));
  assert.deepEqual(q.body.years, ['1403', '1398']);
  // the typed source and the new year joined the lists
  const st1 = (await call('GET', '/admin/structure', undefined, owner)).body;
  assert.ok(st1.meta.sources.includes('گاج'));
  assert.ok(st1.meta.years.includes('1403'));
  // the bank filter finds it under each of its years
  for (const y of ['1398', '1403']) {
    const r = await call('GET', '/admin/questions?q=' + encodeURIComponent('چندسالهٔ') + '&year=' + y, undefined, owner);
    assert.equal(r.body.total, 1, 'year ' + y);
  }
  assert.equal((await call('GET', '/admin/questions?q=' + encodeURIComponent('چندسالهٔ') + '&year=1401', undefined, owner)).body.total, 0);
  // students are offered the admin's lists
  const stu = await login('09123456789');
  const cfg = (await call('GET', '/config', undefined, stu)).body;
  assert.ok(cfg.sources.includes('گاج') && cfg.years.includes('1403'));
});

test('bulk source / years change for selected questions', async () => {
  const owner = await login('09121234567', true);
  const a = (await call('POST', '/admin/questions', { grade: 'دهم', lesson: 'شیمی', text: 'منبع گروهی یک', options: ['a', 'b', 'c', 'd'], answer: 0, source: 'فاطمه صادقی' }, owner)).body.id;
  const b = (await call('POST', '/admin/questions', { grade: 'دهم', lesson: 'شیمی', text: 'منبع گروهی دو', options: ['a', 'b', 'c', 'd'], answer: 1, source: 'فاطمه صادقی', years: ['1399'] }, owner)).body.id;
  const r = await call('POST', '/admin/questions/meta', { ids: [a, b], source: 'کنکور سراسری', years: ['1402', '98'] }, owner);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const list = (await call('GET', '/admin/questions?q=' + encodeURIComponent('منبع گروهی'), undefined, owner)).body.items;
  assert.ok(list.every((x: { source: string; years: string[] }) => x.source === 'کنکور سراسری' && x.years.join() === '1402,1398'));
  // only the years, source kept
  await call('POST', '/admin/questions/meta', { ids: [a], years: [] }, owner);
  const one = (await call('GET', '/admin/questions?q=' + encodeURIComponent('منبع گروهی یک'), undefined, owner)).body.items[0];
  assert.equal(one.source, 'کنکور سراسری');
  assert.deepEqual(one.years, []);
});

test('notifications: student message and request reach staff; announcements reach students; push key', async () => {
  const key = await call('GET', '/push/key');
  assert.equal(key.status, 200);
  assert.ok(key.body.publicKey.length > 40);
  const owner = await login('09121234567', true);
  const stu = await login('09123456789');
  const me = (await call('GET', '/me', undefined, stu)).body;
  // a message from the student: a bell notification for the mentor (or the leads)
  const before = (await call('GET', '/admin/notifications', undefined, owner)).body.unread;
  await call('POST', '/chat', { text: 'سلام، یه سؤال داشتم' }, stu);
  const after = (await call('GET', '/admin/notifications', undefined, owner)).body;
  const mentorTok = me.mentor ? null : owner;
  if (mentorTok) assert.ok(after.unread > before, 'leads hear about it when there is no mentor');
  // the owner sends an announcement to one grade
  const cnt = await call('POST', '/admin/broadcast/count', { kind: 'grade', value: me.grade }, owner);
  assert.ok(cnt.body.count >= 1);
  const sent = await call('POST', '/admin/broadcast', { title: 'آزمون جمعه', body: 'جمعه ساعت ۱۰ آزمون داریم.', audience: { kind: 'grade', value: me.grade } }, owner);
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal(sent.body.sent, cnt.body.count);
  const notes = (await call('GET', '/notifications', undefined, stu)).body;
  assert.ok(notes.some((n: { title: string; kind: string }) => n.title === 'آزمون جمعه' && n.kind === 'broadcast'));
  assert.equal((await call('GET', '/admin/broadcasts', undefined, owner)).body[0].title, 'آزمون جمعه');
  // empty title refused; mark all read
  assert.equal((await call('POST', '/admin/broadcast', { title: ' ', body: 'x', audience: { kind: 'all' } }, owner)).status, 400);
  await call('POST', '/admin/notifications/read', {}, owner);
  assert.equal((await call('GET', '/admin/notifications', undefined, owner)).body.unread, 0);
  // subscribing a browser
  const sub = await call('POST', '/push/subscribe', { endpoint: 'https://push.example.com/abc', keys: { p256dh: 'BNc'.padEnd(87, 'x'), auth: 'a'.repeat(22) } }, stu);
  assert.equal(sub.status, 200);
});

test('answer key cells: the forms ChatGPT and people write', () => {
  const cases: [string, number][] = [['ب', 1], ['۲', 1], ['2', 1], ['گزینه ۲', 1], ['گزینه‌ی ج', 2], ['(د)', 3], ['۳)', 2], ['«الف»', 0], ['گزینه 4 صحیح است', 3], ['', -1], ['۵', -1], ['هیچ', -1]];
  for (const [v, k] of cases) assert.equal(answerIndex(v), k, v);
  // a multi-line explanation keeps its first line («گزینه ۲ صحیح است»)
  const rows = parseCSV('﻿شماره سؤال,پاسخ,پاسخ تشریحی\n1,ب,"گزینه ۲ صحیح است.\nدلیل"\n');
  assert.deepEqual(rows[1], ['1', 'ب', 'گزینه ۲ صحیح است.\nدلیل']);
});

test('exam builder: description is optional; up to 300 questions', async () => {
  const t = await login('09123456789');
  const body = (goal: string, count: number) => ({ name: 'آزمون', goal, grades: ['یازدهم'], lessons: ['زیست‌شناسی'], count });
  // the description is never the reason for a refusal
  const noGoal = await call('POST', '/exams', body('', 5), t);
  assert.ok(noGoal.status === 200 || !noGoal.body.fields?.goal, JSON.stringify(noGoal.body));
  // 300 passes the size check (it may still lack questions); 301 does not
  const big = await call('POST', '/exams', body('', 300), t);
  assert.ok(big.status === 200 || !/۳۰۰/.test(big.body.message), JSON.stringify(big.body));
  const tooBig = await call('POST', '/exams', body('', 301), t);
  assert.equal(tooBig.status, 400);
  assert.match(tooBig.body.message, /۳۰۰/);
});

test('approval sign-up: request → admin approves / adds → student finishes sign-up; switchable', async () => {
  const owner = await login('09121234567', true);
  const cfg0 = (await call('GET', '/config')).body as { fields: string[]; signupGrades: string[] };
  const F = cfg0.fields[0]!, G = cfg0.signupGrades[0]!;
  const profile = { password: 'abcd1234', password2: 'abcd1234', birth: { y: 1387, m: 5, d: 6 }, grade: G, field: F };
  // a Member can't switch the mode or see requests
  const member = await login('09353334455', true);
  assert.equal((await call('PUT', '/admin/signup-mode', { mode: 'approval' }, member)).status, 403);
  assert.equal((await call('PUT', '/admin/signup-mode', { mode: 'approval' }, owner)).status, 200);
  assert.equal((await call('GET', '/config')).body.signupMode, 'approval');
  assert.equal((await call('GET', '/admin/student-requests', undefined, member)).status, 403);

  // the old sign-up form is closed
  assert.equal((await call('POST', '/auth/signup', { name: 'کسی', phone: '09350000001', ...profile })).status, 403);
  // unknown number → ask; waits for an admin
  assert.equal((await call('POST', '/auth/phone', { phone: '09350000001' })).body.state, 'none');
  const ask = await call('POST', '/auth/request', { name: 'مریم جدید', phone: '۰۹۳۵۰۰۰۰۰۰۱' });
  assert.equal(ask.body.state, 'pending');
  assert.equal((await call('POST', '/auth/phone', { phone: '09350000001' })).body.state, 'pending');
  assert.equal((await call('POST', '/auth/complete', { phone: '09350000001', ...profile })).status, 403, 'not approved yet');
  assert.equal((await call('GET', '/admin/student-requests/count', undefined, owner)).body.pending, 1);
  // the leads were told
  const bell = await call('GET', '/admin/notifications', undefined, owner);
  assert.ok(JSON.stringify(bell.body).includes('درخواست عضویت'));

  // admin approves → the number finishes sign-up (password etc.) → signed in
  const list = (await call('GET', '/admin/student-requests', undefined, owner)).body as { id: number; phone: string; status: string }[];
  const rq = list.find((x) => x.phone === '09350000001')!;
  assert.equal(rq.status, 'pending');
  assert.equal((await call('POST', `/admin/student-requests/${rq.id}/approve`, {}, owner)).status, 200);
  const ph = (await call('POST', '/auth/phone', { phone: '09350000001' })).body;
  assert.equal(ph.state, 'approved');
  assert.equal(ph.name, 'مریم جدید');
  assert.equal((await call('POST', '/auth/complete', { phone: '09350000001', ...profile, password2: 'x' })).status, 400);
  const done = await call('POST', '/auth/complete', { phone: '09350000001', ...profile });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.user.name, 'مریم جدید');
  assert.equal((await call('POST', '/auth/phone', { phone: '09350000001' })).body.state, 'active');
  assert.equal((await call('POST', '/auth/login', { phone: '09350000001', password: 'abcd1234' })).status, 200);
  assert.equal((await call('POST', '/auth/complete', { phone: '09350000001', ...profile })).status, 400, 'only once');

  // admin adds a student ahead of time (with a mentor) → straight to finishing sign-up
  const mentors = (await call('GET', '/admin/mentors', undefined, owner)).body as { id: number; name: string }[];
  const add = await call('POST', '/admin/student-requests', { name: 'علی پیش‌ثبت', phone: '09350000002', grade: G, field: F, mentorId: mentors[1]!.id }, owner);
  assert.equal(add.status, 200);
  assert.equal(add.body.status, 'approved');
  assert.equal(add.body.origin, 'admin');
  const pre = (await call('POST', '/auth/phone', { phone: '09350000002' })).body;
  assert.deepEqual([pre.state, pre.grade], ['approved', G]);
  // «ثبت‌نام» with an added number says so instead of waiting
  assert.equal((await call('POST', '/auth/request', { name: 'علی', phone: '09350000002' })).body.state, 'approved');
  const ali = await call('POST', '/auth/complete', { phone: '09350000002', ...profile });
  assert.equal(ali.status, 200);
  assert.equal(ali.body.user.mentor.name, mentors[1]!.name);
  // an existing student can't be added again
  assert.equal((await call('POST', '/admin/student-requests', { name: 'تکراری', phone: '09350000002' }, owner)).status, 400);

  // a list at once: bad lines are reported, not added
  const bulk = await call('POST', '/admin/student-requests/bulk', { text: 'رضا یک، 09350000003\n۰۹۳۵۰۰۰۰۰۰۴\tنگار دو\nبدون شماره\n09350000002 علی پیش‌ثبت' }, owner);
  assert.equal(bulk.body.added, 2);
  assert.deepEqual(bulk.body.skipped.map((x: { line: number }) => x.line), [3, 4]);
  assert.equal((await call('POST', '/auth/phone', { phone: '09350000004' })).body.name, 'نگار دو');

  // rejected: asking again doesn't reopen it
  await call('POST', '/auth/request', { name: 'رد شده', phone: '09350000005' });
  const r5 = ((await call('GET', '/admin/student-requests', undefined, owner)).body as { id: number; phone: string }[]).find((x) => x.phone === '09350000005')!;
  await call('POST', `/admin/student-requests/${r5.id}/reject`, {}, owner);
  assert.equal((await call('POST', '/auth/request', { name: 'رد شده', phone: '09350000005' })).body.state, 'rejected');

  // back to open: the old form works again
  await call('PUT', '/admin/signup-mode', { mode: 'open' }, owner);
  assert.equal((await call('POST', '/auth/request', { name: 'کسی', phone: '09350000006' })).status, 400);
  assert.equal((await call('POST', '/auth/signup', { name: 'آزاد ثبت', phone: '09350000006', ...profile })).status, 200);
});
