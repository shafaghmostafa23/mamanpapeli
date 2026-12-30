// PDF import without OCR (the PDF's own text layer), the «ردیف | سوال» booklet parser, LaTeX and
// «لا» clean-up, duplicates, and the self-hosted (Tesseract) and foreign (Mistral) OCR engines.
// fixtures/booklet.pdf is a 3-question booklet printed from Chrome: a lesson heading, four options
// in a row, statements with a figure beside them, and a typeset unit fraction + fraction options.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { textBlocks, plainText, imgToken, optionColumns } from '@mp/shared';
import { openDb } from '../src/db.ts';
import { loadConfig } from '../src/core.ts';
import { buildApp } from '../src/app.ts';
import { seed, DEMO_PASSWORD } from '../src/seed.ts';
import { logicalWord, fixLamAlef, fixZwnj, readPageLayout, hasTextLayer } from '../src/ocr/textlayer.ts';
import { parseBookletPage } from '../src/ocr/booklet.ts';
import { latexToText } from '../src/ocr/latex.ts';
import { lessonFromHeading, normKey } from '../src/ocr/lessons.ts';
import { markdownToText, mistralOcr } from '../src/ocr/mistral.ts';
import { parseTesseractTsv, tesseractInfo, tesseractOcr } from '../src/ocr/tesseract.ts';
import { renderPage } from '../src/ocr/poppler.ts';

const FIXTURE = path.join(import.meta.dirname, 'fixtures', 'booklet.pdf');
const LESSONS = ['زیست‌شناسی', 'ریاضی', 'فیزیک', 'شیمی'];

test('visual-order words → reading order', () => {
  assert.equal(logicalWord('ناشن'), 'نشان');
  assert.equal(logicalWord('؟تسا'), 'است؟');
  assert.equal(logicalWord(')۱'), '۱)');
  assert.equal(logicalWord('(۳'), '۳)');
  assert.equal(logicalWord('۴/۵'), '۴/۵');
  assert.equal(logicalWord('۷۲cm'), '۷۲cm');
  assert.equal(logicalWord('.دهد‌یم'), 'می‌دهد.');
});

test('«لا» ligature and split ZWNJ words are repaired', () => {
  assert.equal(fixLamAlef('اختالف فشار بین دو الیه'), 'اختلاف فشار بین دو لایه');
  assert.equal(fixLamAlef('باال و احتماال'), 'بالا و احتمالا');
  assert.equal(fixLamAlef('سال و الکترون'), 'سال و الکترون'); // real «ال» stays
  assert.equal(fixZwnj('یاخت ه‌ لوزالمعده'), 'یاخته لوزالمعده');
});

test('LaTeX left in the text becomes readable', () => {
  assert.equal(latexToText('$۳\\times {{۱۰}^{-۲}}$'), '۳×۱۰⁻²');
  assert.equal(latexToText('غلظت $\\dfrac{a}{b}$ است'), 'غلظت a/b است');
  assert.equal(latexToText('$C{{H}_{3}}COO$'), 'CH₃COO');
  assert.equal(latexToText('بدون فرمول'), 'بدون فرمول');
});

test('lesson and grade from a printed heading', () => {
  assert.deepEqual(lessonFromHeading('زیست شناسی ۳', LESSONS), { lesson: 'زیست‌شناسی', grade: 'دوازدهم' });
  assert.deepEqual(lessonFromHeading('فیزیک ۱ دهم تجربی', LESSONS), { lesson: 'فیزیک', grade: 'دهم' });
  assert.deepEqual(lessonFromHeading('شیمی۲', LESSONS), { lesson: 'شیمی', grade: 'یازدهم' });
  assert.equal(lessonFromHeading('جغرافیا', LESSONS).lesson, null);
});

test('duplicate key preserves statements, images, math, option order and answers', () => {
  const q = { text: 'كدام  گزينه درست است؟', statements: ['اثر جهش', 'آب'], options: ['۱','۲','۳/۴','د'], answer: 0 };
  const key = normKey(q);
  assert.equal(key, normKey({ ...q, text: 'کدام گزینه‌ درست است', options: ['1','2',['۳','۴'],'د'] }));
  for (const change of [{statements:['کم‌خونی','آب']}, {statements:['آب','اثر جهش']}, {options:['۲','۱','۳/۴','د']},
    {options:['۱','۲','۳۴','د']}, {options:['۱','-۲','۳/۴','د']}, {answer:1}, {explanation:'توضیح'},
    {figure:'figures/a.png'}, {text:q.text + ' [[img:figures/a.png|20|10]]'}]) {
    assert.notEqual(key, normKey({...q, ...change}));
  }
});

test('pictures inside text (shared helpers)', () => {
  const t = 'متن اول\n' + imgToken('figures/x.png', 120.4, 30) + '\nمتن دوم';
  assert.deepEqual(textBlocks(t), [{ k: 'text', t: 'متن اول' }, { k: 'img', path: 'figures/x.png', w: 120, h: 30 }, { k: 'text', t: 'متن دوم' }]);
  assert.equal(plainText(t), 'متن اول [فرمول] متن دوم');
  assert.deepEqual(textBlocks('بدون عکس'), [{ k: 'text', t: 'بدون عکس' }]);
  // a small picture option doesn't force a single column
  assert.equal(optionColumns([imgToken('a.png', 30, 20), imgToken('b.png', 30, 20), '۳', '۴']), 4);
});

test('booklet page: questions, heading, options, statements, figure, formula', async () => {
  const l = await readPageLayout(FIXTURE, 1);
  assert.ok(hasTextLayer(l));
  const bp = parseBookletPage(l, LESSONS);
  assert.ok(bp, 'recognised as a booklet');
  const qs = bp!.questions;
  assert.deepEqual(qs.map((q) => q.srcNum), [1, 2, 3]);
  assert.ok(qs.every((q) => q.heading === 'فیزیک ۳'));
  // 1: four options in one row; numbers stay pictures cut from the PDF (their order can't get mixed up)
  assert.equal(qs[0]!.options.length, 4);
  assert.ok(qs[0]!.options.every((o) => o.crop && !o.text));
  assert.match((qs[0]!.stem[0] as { t: string }).t, /^جسمی به جرم$/);
  assert.equal(qs[0]!.stem[1]!.k, 'crop');
  // 2: statements and a figure beside them
  assert.equal(qs[1]!.statements.length, 3);
  assert.match((qs[1]!.statements[0]![0] as { t: string }).t, /^نیروی وزن همیشه/);
  assert.ok(qs[1]!.figure && qs[1]!.hasImage);
  assert.deepEqual(qs[1]!.options.map((o) => o.text), ['یک', 'دو', 'سه', 'صفر']);
  // 3: a typeset unit becomes a crop between two text runs; stacked options stay pictures
  assert.ok(qs[2]!.hasFormula && !qs[2]!.hasImage);
  assert.ok(qs[2]!.stem.some((p) => p.k === 'crop') && qs[2]!.stem[0]!.k === 'text');
  assert.ok(qs[2]!.options.slice(0, 2).every((o) => o.crop && !o.frac));
});

test('admin flow: import a text PDF with no OCR engine, stats, key, duplicates block approval', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-tl-'));
  const cfg = { ...loadConfig({ NODE_ENV: 'test' }), dbFile: ':memory:', uploadsDir: path.join(tmp, 'uploads') };
  const db = openDb(':memory:');
  await seed(db, cfg);
  const app = await buildApp(db, cfg);
  try {
    const req = async (method: string, url: string, body?: unknown, token?: string) => {
      const r = await app.inject({ method: method as 'GET', url: '/api/v1/admin' + url, payload: body as object, headers: token ? { authorization: 'Bearer ' + token } : {} });
      return { status: r.statusCode, body: r.json() };
    };
    const owner = (await req('POST', '/auth/login', { phone: '09121234567', password: DEMO_PASSWORD })).body.token as string;
    const up = (file: Buffer) => {
      const b = '----mp' + Math.random().toString(16).slice(2);
      const payload = Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="b.pdf"\r\nContent-Type: application/pdf\r\n\r\n`), file, Buffer.from(`\r\n--${b}--\r\n`)]);
      return app.inject({ method: 'POST', url: '/api/v1/admin/pdf-imports', payload, headers: { 'content-type': `multipart/form-data; boundary=${b}`, authorization: 'Bearer ' + owner } });
    };
    const run = async () => {
      const r = await up(fs.readFileSync(FIXTURE));
      assert.equal(r.statusCode, 200, r.body);
      let st = r.json();
      for (let i = 0; i < 500 && ['queued','processing'].includes(st.status); i++) {
        await new Promise((ok) => setTimeout(ok, 50));
        st = (await req('GET', '/pdf-imports/' + st.id, undefined, owner)).body;
      }
      assert.equal(st.status, 'extracted', JSON.stringify(st).slice(0, 400));
      return st;
    };

    // OCR engine is «none» (the default): the text layer alone is enough
    assert.equal((await req('GET', '/settings/ocr', undefined, owner)).body.engine, 'none');
    const st = await run();
    assert.deepEqual(st.stats, { total: 3, withImage: 1, withFormula: 2, both: 0, warnings: 0, duplicates: 0, textPages: 1, ocrPages: 0 });
    assert.ok(st.items.every((q: { lesson: string; grade: string }) => q.lesson === 'فیزیک' && q.grade === 'دوازدهم'));
    const q3 = st.items[2];
    assert.ok(textBlocks(q3.text).filter((b) => b.k === 'img').length >= 1);
    const img = textBlocks(q3.text).find((b) => b.k === 'img') as { path: string };
    assert.ok(fs.existsSync(path.join(cfg.uploadsDir, img.path)), 'formula crop saved');
    assert.ok(st.items[1].figureUrl && fs.existsSync(path.join(cfg.uploadsDir, st.items[1].figure)));
    assert.ok(st.items.every((q: { srcImageUrl: string | null }) => q.srcImageUrl), 'each question has its PDF crop');

    const items = st.items.map((q: Record<string, unknown>, i: number) => ({ ...q, answer: i % 4 }));
    // approval is refused without an answer
    const noAns = await req('POST', `/pdf-imports/${st.id}/commit`, { items: items.map((q: object, i: number) => (i === 1 ? { ...q, answer: null } : q)) }, owner);
    assert.equal(noAns.status, 400);
    assert.match(noAns.body.message, /پاسخ صحیح سؤال ۲/);
    // twice the same question in one batch
    const twice = await req('POST', `/pdf-imports/${st.id}/commit`, { items: [items[0], items[0]] }, owner);
    assert.equal(twice.status, 400);
    assert.match(twice.body.message, /تکراری/);
    const ok = await req('POST', `/pdf-imports/${st.id}/commit`, { difficulty: 'متوسط', items }, owner);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.created, 3);
    const saved = db.prepare("SELECT text, options, difficulty FROM questions WHERE pdf_import = ? ORDER BY id").all(st.id) as { text: string; options: string; difficulty: string }[];
    assert.match(saved[2]!.text, /\[\[img:figures\/[0-9a-f]+\.png\|\d+\|\d+\]\]/);
    // printed fractions are stored as pictures cut from the PDF
    assert.ok(JSON.parse(saved[2]!.options).slice(0, 2).every((o: unknown) => typeof o === 'string' && /^\[\[img:/.test(o)));

    // the same PDF again: every question is flagged and approval is refused
    const again = await run();
    assert.equal(again.stats.duplicates, 0);
    assert.ok(again.items.every((q: { possibleDup: number | null }) => q.possibleDup != null));
    const reviewed = again.items.map((q: object, i: number) => ({...q, answer: i % 4}));
    const check = await req('POST', '/pdf-imports/' + again.id + '/check', {items:reviewed}, owner);
    assert.ok(check.body.matches.every((q: {dupOf: number | null}) => q.dupOf != null));
    const changed = [{...reviewed[0], answer: 1}, {...reviewed[1], statements:['گزاره جدید']}, {...reviewed[2], options:['1','2','3','4']}];
    const different = await req('POST', '/pdf-imports/' + again.id + '/check', {items:changed}, owner);
    assert.ok(different.body.matches.every((q: {dupOf: number | null}) => q.dupOf == null));
    const dup = await req('POST', `/pdf-imports/${again.id}/commit`, { items: again.items.map((q: object) => ({ ...q, answer: 0 })) }, owner);
    assert.equal(dup.status, 400);
    assert.match(dup.body.message, /تکراری/);

    const newQuestions = await req('POST', '/pdf-imports/' + again.id + '/commit', { items: changed }, owner);
    assert.equal(newQuestions.body.created, 3, JSON.stringify(newQuestions.body));

    // live test without OCR: the text layer and the booklet summary
    const b = '----mpt';
    const payload = Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="engine"\r\n\r\ntext\r\n--${b}\r\nContent-Disposition: form-data; name="file"; filename="b.pdf"\r\nContent-Type: application/pdf\r\n\r\n`), fs.readFileSync(FIXTURE), Buffer.from(`\r\n--${b}--\r\n`)]);
    const lt = await app.inject({ method: 'POST', url: '/api/v1/admin/settings/ocr/test', payload, headers: { 'content-type': `multipart/form-data; boundary=${b}`, authorization: 'Bearer ' + owner } });
    assert.equal(lt.statusCode, 200, lt.body);
    assert.deepEqual(lt.json().raw.booklet, { questions: 3, withImage: 1, withFormula: 2 });

    // Mistral needs its own key; it's write-only like Farazin's
    const s0 = (await req('GET', '/settings/ocr', undefined, owner)).body;
    assert.equal(s0.keys.mistral.set, false);
    const k = await req('PUT', '/settings/ocr/key', { key: 'mistral-key-123456', provider: 'mistral' }, owner);
    assert.equal(k.body.keys.mistral.set, true);
    assert.equal(k.body.keys.farazin.set, false);
    assert.ok(!JSON.stringify(k.body).includes('mistral-key-123456'));
    const d = await req('DELETE', '/settings/ocr/key?provider=mistral', undefined, owner);
    assert.equal(d.body.keys.mistral.set, false);
  } finally {
    await app.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Mistral OCR: request shape, key only in the header, Markdown → text', async () => {
  let seen: { auth?: string; body?: { model: string; document: { type: string; image_url: string } } } = {};
  const srv = http.createServer((rq, rs) => {
    let raw = '';
    rq.on('data', (c) => (raw += c));
    rq.on('end', () => {
      seen = { auth: rq.headers.authorization, body: JSON.parse(raw) };
      rs.setHeader('content-type', 'application/json');
      rs.end(JSON.stringify({ pages: [{ index: 0, markdown: '# فیزیک ۳\n\n۲۱- غلظت $3\\times 10^{-2}$ مولار است؟\n\n| ۱) ۲ | ۲) ۵ |\n|---|---|\n![img-0](img-0.jpeg)' }] }));
    });
  });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  try {
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/v1/ocr`;
    const r = await mistralOcr(Buffer.from([0xff, 0xd8, 0xff]), 'image/jpeg', { endpoint: url, model: 'mistral-ocr-latest', apiKey: 'sk-test-abcdef' });
    assert.equal(seen.auth, 'Bearer sk-test-abcdef');
    assert.equal(seen.body!.model, 'mistral-ocr-latest');
    assert.equal(seen.body!.document.type, 'image_url');
    assert.match(seen.body!.document.image_url, /^data:image\/jpeg;base64,/);
    assert.equal(r.text, 'فیزیک ۳\n۲۱- غلظت 3×10⁻² مولار است؟\n۱) ۲  ۲) ۵');
    assert.ok(!JSON.stringify(r.raw).includes('sk-test-abcdef'));
  } finally {
    srv.close();
  }
  assert.equal(markdownToText('**پررنگ** و ![x](y.png)'), 'پررنگ و');
});

test('Tesseract TSV → words with boxes', () => {
  const tsv = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n5\t1\t1\t1\t1\t1\t100\t20\t40\t18\t91.5\tسلام\n5\t1\t1\t1\t1\t2\t50\t20\t40\t18\t88\tدنیا\n5\t1\t1\t1\t2\t1\t100\t60\t30\t18\t-1\t \n';
  const r = parseTesseractTsv(tsv);
  assert.equal(r.text, 'سلام دنیا');
  assert.deepEqual(r.words[0], { text: 'سلام', box: { x: 100, y: 20, w: 40, h: 18 }, conf: 0.915 });
});

test('Tesseract (self-hosted) reads a rendered page when installed', async (t) => {
  const info = await tesseractInfo();
  if (!info?.langs.includes('fas')) return t.skip('tesseract-ocr-fas not installed');
  const img = await renderPage(FIXTURE, 1, { dpi: 200, format: 'png', gray: true });
  const r = await tesseractOcr(img);
  assert.ok(r.words.length > 30, 'words with boxes');
  assert.ok(r.words.every((w) => w.box));
  assert.match(r.text, /کیلوگرم|نیروی|فشار/);
});
