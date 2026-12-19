// OCR: Farazin client, response normalisation, question parser, layout, comparison, and the
// full admin flow (settings → write-only key → PDF upload → background OCR → key → commit)
// against a local mock of the Farazin API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { openDb } from '../src/db.ts';
import { loadConfig } from '../src/core.ts';
import { tesseractInfo } from '../src/ocr/tesseract.ts';
import { buildApp } from '../src/app.ts';
import { seed, DEMO_PASSWORD } from '../src/seed.ts';
import { farazinOcr, normalizeOcrResponse, toBox, OcrError } from '../src/ocr/farazin.ts';
import { findGutter, pageLines, parsePages, splitOptions, normalizeFa } from '../src/ocr/parse.ts';
import { compareTexts } from '../src/ocr/compare.ts';
import { parsePageList, insertBadges } from '../src/ocr/jobs.ts';
import { popplerVersion } from '../src/ocr/poppler.ts';

const KEY = 'test-key-1234567890-SECRET';

// ---------- a tiny valid PDF (Latin text; the mock OCR ignores the image anyway) ----------
function makePdf(pages: string[]): Buffer {
  const objs: string[] = [];
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  pages.forEach((t, i) => {
    const stream = `BT /F1 24 Tf 72 700 Td (${t}) Tj ET`;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const offs: number[] = [];
  objs.forEach((o, i) => {
    offs.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

const PAGE1 = `زیست‌شناسی ۲ - یازدهم
۲۱- در ارتباط با تنظیمات شیمیایی بدن، کدام مورد درست است؟
۱) هورمون جنسی مردانه بر تراکم استخوان اثر دارد.
۲) کورتیزول تولید اکتین را افزایش می‌دهد.
۳) گلیسرول خون کاهش می‌یابد.
۴) ترشح گلوکاگون کاهش می‌یابد.
۲۲- چند مورد به درستی بیان شده است؟
الف) بزرگ‌ترین بخش هیپوفیز پایین‌تر است.
ب) بخش میانی در ساقه شرکت نمی‌کند.
۱) ۱   ۲) ۲   ۳) ۳   ۴) ۴
۲۳- اگر (۴x + ۵y) / (۵y − ۴x) = ۸/۷ باشد، حاصل x/y کدام است؟`;
const PAGE2 = `ادامه‌ی صورت سؤال از صفحه‌ی قبل
۱) ۱/۱۲     ۲) ۵/۱۲
۳) −۴       ۴) ۲
۱۲`;

// ---------- mock Farazin ----------
let mock: http.Server;
let mockUrl = '';
const seen: { key: string | undefined; body: Record<string, unknown> }[] = [];
let mode: 'ok' | 'unauthorized' = 'ok';
let call = 0;

before(async () => {
  mock = http.createServer((req, res) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      const body = JSON.parse(data || '{}');
      seen.push({ key: req.headers['x-api-key'] as string | undefined, body });
      res.setHeader('content-type', 'application/json');
      if (mode === 'unauthorized' || req.headers['x-api-key'] !== KEY) return res.writeHead(401).end(JSON.stringify({ message: 'invalid api key ' + req.headers['x-api-key'] }));
      if (typeof body.image !== 'string' || body.image.length < 100) return res.writeHead(422).end(JSON.stringify({ message: 'image required' }));
      call++;
      res.end(JSON.stringify({ success: true, data: { text: call % 2 === 1 ? PAGE1 : PAGE2 } }));
    });
  });
  await new Promise<void>((r) => mock.listen(0, '127.0.0.1', r));
  mockUrl = `http://127.0.0.1:${(mock.address() as AddressInfo).port}/api/v3/uncategorized/general/persian-ocr`;
});
after(() => mock.close());

// ---------- unit ----------
test('response normalisation: text at any depth, words with several box shapes', () => {
  assert.equal(normalizeOcrResponse({ result: { text: 'سلام' } }).text, 'سلام');
  assert.equal(normalizeOcrResponse({ data: [{ full_text: 'متن' }] }).text, 'متن');
  assert.equal(normalizeOcrResponse('خام').text, 'خام');
  const n = normalizeOcrResponse({
    words: [
      { text: 'دوم', bbox: [10, 0, 50, 20], confidence: 0.9 },
      { text: 'اول', bbox: [60, 0, 100, 20], confidence: 0.8 },
      { text: 'سوم', box: { x: 60, y: 40, w: 40, h: 20 } },
    ],
  });
  assert.equal(n.words.length, 3);
  // no top-level text: lines are rebuilt right-to-left
  assert.equal(n.text, 'اول دوم\nسوم');
  assert.deepEqual(toBox([[0, 0], [10, 0], [10, 5], [0, 5]]), { x: 0, y: 0, w: 10, h: 5 });
  assert.deepEqual(toBox({ left: 1, top: 2, width: 3, height: 4 }), { x: 1, y: 2, w: 3, h: 4 });
});

test('farazin client: header, body, auto format fallback, retry, masked errors', async () => {
  const calls: { headers: Record<string, string>; body: { image: string } }[] = [];
  let n = 0;
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    calls.push({ headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    n++;
    if (n === 1) return new Response('{"message":"bad image"}', { status: 422 }); // base64 rejected → dataUri
    if (n === 2) return new Response('busy', { status: 503 }); // retried
    return new Response(JSON.stringify({ text: 'متن' }), { status: 200 });
  }) as typeof fetch;
  const img = Buffer.alloc(200, 1);
  const r = await farazinOcr(img, 'image/jpeg', { endpoint: 'https://x/ocr', apiKey: KEY, imageFormat: 'auto', fetchImpl, sleep: async () => {} });
  assert.equal(r.text, 'متن');
  assert.equal(r.format, 'dataUri');
  assert.equal(calls[0]!.headers['X-API-Key'], KEY);
  assert.equal(calls[0]!.body.image, img.toString('base64'));
  assert.match(calls[1]!.body.image, /^data:image\/jpeg;base64,/);

  const echo = (async () => new Response(JSON.stringify({ message: 'bad key ' + KEY }), { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(farazinOcr(img, 'image/jpeg', { endpoint: 'https://x', apiKey: KEY, imageFormat: 'base64', fetchImpl: echo }), (e: OcrError) => {
    assert.equal(e.status, 401);
    assert.ok(!e.message.includes(KEY), 'key must be masked');
    assert.match(e.message, /کلید/);
    return true;
  });
  await assert.rejects(farazinOcr(img, 'image/jpeg', { endpoint: 'https://x', apiKey: '', imageFormat: 'base64' }), /تنظیم نشده/);
});

test('parser: numbers, inline options, statements, labels, page continuation', () => {
  const qs = parsePages(
    [
      { page: 21, lines: PAGE1.split('\n').map((text) => ({ text, box: null })) },
      { page: 22, lines: PAGE2.split('\n').map((text) => ({ text, box: null })) },
    ],
    { lessons: ['زیست‌شناسی', 'ریاضی'], defaultGrade: 'دهم', defaultLesson: 'ریاضی' },
  );
  assert.equal(qs.length, 3);
  assert.deepEqual(qs.map((q) => q.srcNum), [21, 22, 23]);
  assert.equal(qs[0]!.lesson, 'زیست‌شناسی');
  assert.equal(qs[0]!.grade, 'یازدهم');
  assert.equal(qs[0]!.options.length, 4);
  assert.equal(qs[0]!.options[0], 'هورمون جنسی مردانه بر تراکم استخوان اثر دارد.');
  assert.deepEqual(qs[1]!.statements, ['بزرگ‌ترین بخش هیپوفیز پایین‌تر است.', 'بخش میانی در ساقه شرکت نمی‌کند.']);
  assert.deepEqual(qs[1]!.options, ['۱', '۲', '۳', '۴']);
  // continued on the next page; the page number «۱۲» is not glued to option 4
  assert.equal(qs[2]!.page, 21);
  assert.match(qs[2]!.text, /ادامه‌ی صورت سؤال/);
  assert.deepEqual(qs[2]!.options, ['۱/۱۲', '۵/۱۲', '−۴', '۲']);
  assert.deepEqual(qs[2]!.warnings, []);
  assert.deepEqual(splitOptions('(۱ الف   (۲ ب', 1), [{ n: 1, text: 'الف' }, { n: 2, text: 'ب' }]);
  assert.equal(splitOptions('۳) جواب', 1), null);
  assert.equal(normalizeFa('علي  كتاب ٣'), 'علی کتاب ۳');
});

test('layout: two columns are read right column first', () => {
  const W = 2000;
  const words = [];
  for (let i = 0; i < 12; i++) {
    words.push({ text: 'راست' + i, box: { x: 1200, y: i * 50, w: 600, h: 30 }, conf: null });
    words.push({ text: 'چپ' + i, box: { x: 150, y: i * 50 + 5, w: 600, h: 30 }, conf: null });
  }
  assert.ok(findGutter(words, W)! > 750 && findGutter(words, W)! < 1200);
  const lines = pageLines('', words, W);
  assert.equal(lines[0]!.text, 'راست0');
  assert.equal(lines[12]!.text, 'چپ0');
});

test('compare: CER, numbers and Latin tokens', () => {
  const r = compareTexts('اگر x = ۲ و y = ۵ باشد', 'اگر x = 2 و AB = 5 باشد');
  assert.equal(r.numbers.found, 2);
  assert.deepEqual(r.latin.missing, ['AB']);
  assert.ok(r.cer > 0 && r.cer < 0.5);
  assert.equal(compareTexts('سلام دنیا', 'سلام دنیا').cer, 0);
});

test('page list parsing', () => {
  assert.deepEqual(parsePageList('۲۱، ۳۱', 40), [21, 31]);
  assert.deepEqual(parsePageList('3-5,4', 10), [3, 4, 5]);
  assert.deepEqual(parsePageList('', 3), [1, 2, 3]);
  assert.match(parsePageList('50', 40) as string, /۴۰|40/);
  assert.equal(typeof parsePageList('a', 4), 'string');
});

// ---------- end to end ----------
test('admin flow: write-only key, settings, background OCR of selected pages, key by booklet number, commit', async (t) => {
  if (!(await popplerVersion())) return t.skip('poppler-utils not installed');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-ocr-'));
  const cfg = { ...loadConfig({ NODE_ENV: 'test' }), dbFile: ':memory:', uploadsDir: path.join(tmp, 'uploads') };
  const db = openDb(':memory:');
  await seed(db, cfg);
  const app: FastifyInstance = await buildApp(db, cfg);
  try {
    const req = async (method: string, url: string, body?: unknown, token?: string) => {
      const r = await app.inject({ method: method as 'GET', url: '/api/v1/admin' + url, payload: body as object, headers: token ? { authorization: 'Bearer ' + token } : {} });
      return { status: r.statusCode, body: r.json(), raw: r.body };
    };
    const login = async (phone: string) => (await req('POST', '/auth/login', { phone, password: DEMO_PASSWORD })).body.token as string;
    const owner = await login('09121234567');
    const admin = await login('09122223344');
    const upload = (url: string, file: Buffer, name: string, mime: string, fields: Record<string, string>) => {
      const b = '----mp' + Math.random().toString(16).slice(2);
      const parts = Object.entries(fields).map(([k, v]) => Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
      const payload = Buffer.concat([...parts, Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${mime}\r\n\r\n`), file, Buffer.from(`\r\n--${b}--\r\n`)]);
      return app.inject({ method: 'POST', url: '/api/v1/admin' + url, payload, headers: { 'content-type': `multipart/form-data; boundary=${b}`, authorization: 'Bearer ' + owner } });
    };

    // only Owner / Super Admin
    assert.equal((await req('GET', '/settings/ocr', undefined, admin)).status, 403);
    const s0 = await req('GET', '/settings/ocr', undefined, owner);
    assert.equal(s0.body.engine, 'none');
    assert.equal(s0.body.key.set, false);

    // the key is write-only and stored encrypted
    const k = await req('PUT', '/settings/ocr/key', { key: KEY }, owner);
    assert.equal(k.status, 200);
    assert.equal(k.body.key.set, true);
    assert.equal(k.body.key.source, 'panel');
    assert.ok(!k.raw.includes(KEY) && !(await req('GET', '/settings/ocr', undefined, owner)).raw.includes(KEY));
    const stored = (db.prepare("SELECT value FROM settings WHERE key = 'ocrKey'").get() as { value: string }).value;
    assert.ok(!stored.includes(KEY) && !stored.includes(Buffer.from(KEY).toString('base64')));

    // endpoint must be https (http only for localhost)
    const base = { engine: 'farazin', imageFormat: 'auto', extra: {}, dpi: 150, maxPages: 5, concurrency: 1, figures: false };
    assert.equal((await req('PUT', '/settings/ocr', { ...base, endpoint: 'http://evil.example/ocr' }, owner)).status, 400);
    const s1 = await req('PUT', '/settings/ocr', { ...base, endpoint: mockUrl }, owner);
    assert.equal(s1.status, 200);
    assert.equal(s1.body.engine, 'farazin');

    // too many pages without a range
    const pdf = makePdf(['page one', 'page two', 'page three', 'four', 'five', 'six']);
    const tooMany = await upload('/pdf-imports', pdf, 'k.pdf', 'application/pdf', {});
    assert.equal(tooMany.statusCode, 400);
    assert.match(tooMany.json().message, /حداکثر ۵ صفحه/);

    // pages 2 and 4 → background job
    const up = await upload('/pdf-imports', pdf, 'konkur.pdf', 'application/pdf', { pages: '۲,۴', grade: 'دهم', lesson: 'ریاضی' });
    assert.equal(up.statusCode, 200, up.body);
    const id = up.json().id as number;
    let st = up.json();
    for (let i = 0; i < 100 && st.status === 'processing'; i++) {
      await new Promise((r) => setTimeout(r, 50));
      st = (await req('GET', '/pdf-imports/' + id, undefined, owner)).body;
    }
    assert.equal(st.status, 'extracted', JSON.stringify(st));
    assert.deepEqual(st.pages.map((p: { page: number }) => p.page), [2, 4]);
    assert.ok(st.pages.every((p: { imageUrl: string }) => p.imageUrl.startsWith('/uploads/pdf-pages/')));
    assert.deepEqual(st.items.map((q: { num: number }) => q.num), [21, 22, 23]);
    assert.equal(st.items[0].page, 2);
    assert.equal(st.items[2].options.length, 4);
    // what the service got: the key in the header only, a base64 JPEG in the body
    const last = seen[seen.length - 1]!;
    assert.equal(last.key, KEY);
    assert.ok(Buffer.from(String(last.body.image), 'base64').subarray(0, 2).equals(Buffer.from([0xff, 0xd8])));
    assert.ok(!JSON.stringify(db.prepare('SELECT meta, ocr, items, error FROM pdf_imports').all()).includes(KEY));

    // answer key uses the booklet's numbers
    const csv = 'شماره سؤال,پاسخ\n21,الف\n22,ب\n23,د\n5,الف\n';
    const kr = await upload(`/pdf-imports/${id}/key`, Buffer.from(csv), 'key.csv', 'text/csv', {});
    assert.equal(kr.json().matched, 3);
    assert.equal(kr.json().errors.length, 1);
    const items = st.items.map((q: Record<string, unknown>, i: number) => ({ ...q, answer: [0, 1, 3][i] }));
    const c = await req('POST', `/pdf-imports/${id}/commit`, { items }, owner);
    assert.equal(c.status, 200, c.raw);
    assert.equal(c.body.created, 3);

    // a bad key stops after the first page instead of spending requests on every page
    const before = seen.length;
    mode = 'unauthorized';
    const bad = await upload('/pdf-imports', pdf, 'x.pdf', 'application/pdf', { pages: '1-3' });
    let b = bad.json();
    for (let i = 0; i < 100 && b.status === 'processing'; i++) {
      await new Promise((r) => setTimeout(r, 50));
      b = (await req('GET', '/pdf-imports/' + b.id, undefined, owner)).body;
    }
    mode = 'ok';
    // with Tesseract installed the job falls back to it and says why; without it, the job fails
    assert.equal(b.status, (await tesseractInfo()) ? 'extracted' : 'failed');
    assert.match(b.error, /کلید/);
    if (b.status === 'extracted') assert.match(b.error, /سلف‌هاستد/);
    assert.ok(!b.error.includes(KEY));
    assert.equal(seen.length - before, 1);

    // live test endpoint on a PDF page compares with the text layer
    const tr = await upload('/settings/ocr/test', pdf, 't.pdf', 'application/pdf', { page: '1' });
    assert.equal(tr.statusCode, 200, tr.body);
    assert.equal(tr.json().kind, 'pdf');
    assert.match(tr.json().textLayer, /page one/);
    assert.ok(tr.json().compare);
    assert.ok(!tr.body.includes(KEY));

    // clearing the key
    const cl = await req('DELETE', '/settings/ocr/key', undefined, owner);
    assert.equal(cl.body.key.set, false);
    // a page without a text layer needs OCR: the import fails with the reason, no request is made
    const nokey = await upload('/pdf-imports', pdf, 'y.pdf', 'application/pdf', { pages: '1' });
    assert.equal(nokey.statusCode, 200, nokey.body);
    let nk = nokey.json();
    for (let i = 0; i < 100 && nk.status === 'processing'; i++) {
      await new Promise((r) => setTimeout(r, 50));
      nk = (await req('GET', '/pdf-imports/' + nk.id, undefined, owner)).body;
    }
    assert.equal(nk.status, (await tesseractInfo()) ? 'extracted' : 'failed');
    assert.match(nk.error, /کلید/);
  } finally {
    await app.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('parser: a question number with no dash (an isolated margin badge, see jobs.ts marginBadges)', () => {
  // the badge sits alone on its own line, exactly as `insertBadges` places a recovered one
  const page1 = ['۱', 'سؤال اول چیست؟', '۱) آ', '۲) ب', '۳) ج', '۴) د', '۲', 'سؤال دوم چیست؟', '۱) آ', '۲) ب', '۳) ج', '۴) د'];
  const qs = parsePages([{ page: 1, lines: page1.map((text) => ({ text, box: null })) }], { lessons: ['ریاضی'], defaultGrade: 'دهم', defaultLesson: 'ریاضی' });
  assert.deepEqual(qs.map((q) => q.srcNum), [1, 2]);
  assert.equal(qs[0]!.text, 'سؤال اول چیست؟');
  assert.equal(qs[1]!.text, 'سؤال دوم چیست؟');
  assert.equal(qs[0]!.options.length, 4);
  assert.equal(qs[1]!.options.length, 4);

  // a bare number only starts a question when it is exactly the next one expected — never a stray digit,
  // and never while still mid-way through collecting a question's four options
  const notNext = ['۱', 'اول', '۱) آ', '۲) ب', '۳) ج', '۴) د', '۹', 'نهم اما نهم انتظار نمی‌رفت'];
  const q2 = parsePages([{ page: 1, lines: notNext.map((text) => ({ text, box: null })) }], { lessons: ['ریاضی'], defaultGrade: 'دهم', defaultLesson: 'ریاضی' });
  assert.equal(q2.length, 1, 'the stray «۹» is not mistaken for a new question');
  assert.match(q2[0]!.options[3]!, /نهم/);

  const midOptions = ['۱', 'اول', '۱) آ', '۲', '۲) ب', '۳) ج', '۴) د'];
  const q3 = parsePages([{ page: 1, lines: midOptions.map((text) => ({ text, box: null })) }], { lessons: ['ریاضی'], defaultGrade: 'دهم', defaultLesson: 'ریاضی' });
  assert.equal(q3.length, 1, 'a bare «۲» mid-options is an option marker, not question 2');
  assert.equal(q3[0]!.options.length, 4);
});

test('jobs: insertBadges slots a recovered margin number right before the line it precedes, without reordering anything else', () => {
  const lines = [
    { text: 'سطر اول', box: { x: 0, y: 100, w: 10, h: 20 } },
    { text: 'سطر دوم', box: { x: 0, y: 300, w: 10, h: 20 } },
    { text: 'سطر سوم', box: { x: 0, y: 500, w: 10, h: 20 } },
  ];
  const badges = [{ text: '۲', box: { x: 900, y: 290, w: 5, h: 10 } }];
  const out = insertBadges(lines, badges);
  assert.deepEqual(out.map((l) => l.text), ['سطر اول', '۲', 'سطر دوم', 'سطر سوم']);
  // a badge after every line lands at the end instead of being dropped
  const out2 = insertBadges(lines, [{ text: '۹', box: { x: 900, y: 999, w: 5, h: 10 } }]);
  assert.deepEqual(out2.map((l) => l.text), ['سطر اول', 'سطر دوم', 'سطر سوم', '۹']);
  assert.deepEqual(insertBadges(lines, []), lines);
});
