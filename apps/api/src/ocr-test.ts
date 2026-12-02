// Real OCR test on chosen PDF pages, from the command line. Prints no key.
//
//   read -rs FARAZIN_API_KEY && export FARAZIN_API_KEY      # type the key (hidden), or set it in the panel
//   pnpm --filter @mp/api ocr-test /path/konkur.pdf --pages 21,31 [--dpi 300] [--out dir] [--ref ref-21.txt,ref-31.txt]
//
// For each page it writes to --out (default ./ocr-test-out): the rendered image, the OCR text, the PDF's
// own text layer, the raw response, the parsed questions, and report.md comparing OCR with the text
// layer (or with --ref files, typed by hand, one per page). Key: FARAZIN_API_KEY, else the key saved
// in the admin panel (needs DB_FILE and the same JWT_SECRET as the server).
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './core.ts';
import { openDb } from './db.ts';
import { getOcrSettings, OCR_DEFAULTS, type OcrEngine, type OcrSettings } from './ocr/config.ts';
import { engineProblem, isOcrEngine, ocrKeys, type OcrKeys } from './ocr/engine.ts';
import { compareTexts, type CompareReport } from './ocr/compare.ts';
import { ocrPdfPage, parsePageList } from './ocr/jobs.ts';
import { pageLines, parsePages } from './ocr/parse.ts';
import { pageCount, pageText } from './ocr/poppler.ts';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : undefined;
};
const pdf = args.find((a) => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--'));
if (!pdf || !fs.existsSync(pdf)) {
  console.error('Usage: ocr-test <file.pdf> --pages 21,31 [--dpi 300] [--out dir] [--ref a.txt,b.txt]');
  process.exit(1);
}

const cfg = loadConfig({ ...process.env, JWT_SECRET: process.env.JWT_SECRET || 'cli-does-not-sign' });
let settings: OcrSettings = { ...OCR_DEFAULTS };
let keys: OcrKeys = { farazin: cfg.farazinKeyEnv, mistral: cfg.mistralKeyEnv };
let lessons: string[] = ['زیست‌شناسی', 'ریاضی', 'فیزیک', 'شیمی', 'زمین‌شناسی', 'ادبیات فارسی', 'عربی', 'دین و زندگی', 'زبان انگلیسی'];
if (fs.existsSync(cfg.dbFile)) {
  const db = openDb(cfg.dbFile);
  settings = getOcrSettings(db);
  keys = ocrKeys(db, cfg);
  lessons = (db.prepare('SELECT name FROM lessons').all() as { name: string }[]).map((r) => r.name);
  db.close();
}
// --engine farazin | tesseract | mistral (default: the one saved in the panel, else farazin)
const engine = (opt('engine') ?? (settings.engine && isOcrEngine(settings.engine) ? settings.engine : 'farazin')) as OcrEngine;
const problem = isOcrEngine(engine) ? engineProblem(engine, keys) : 'Unknown engine ' + engine;
if (problem) {
  console.error(problem + ' (or set FARAZIN_API_KEY / MISTRAL_API_KEY with: read -rs NAME && export NAME)');
  process.exit(1);
}
if (opt('dpi')) settings.dpi = Number(opt('dpi'));
if (opt('endpoint')) settings.endpoint = opt('endpoint')!;

const total = await pageCount(pdf);
const pages = parsePageList(opt('pages') ?? '', total);
if (typeof pages === 'string') {
  console.error(pages);
  process.exit(1);
}
if (pages.length > 20) {
  console.error(`${pages.length} pages selected; pass --pages to test at most 20 (each page is a paid request).`);
  process.exit(1);
}
const refs = (opt('ref') ?? '').split(',').filter(Boolean);
const out = path.resolve(opt('out') ?? 'ocr-test-out');
fs.mkdirSync(out, { recursive: true });

const report: string[] = [`# OCR test: ${path.basename(pdf)}`, '', `engine: ${engine} · endpoint: ${engine === 'mistral' ? settings.mistralEndpoint : settings.endpoint} · dpi: ${settings.dpi} · pages: ${pages.join(', ')}`, ''];
const rows: string[] = ['| page | ms | chars | boxes | reference | CER | word recall | numbers | Latin/formula |', '|---|---|---|---|---|---|---|---|---|'];
const detail: string[] = [];
const parsedIn: { page: number; text: string; words: Parameters<typeof pageLines>[1]; w: number }[] = [];

for (const [i, page] of pages.entries()) {
  process.stdout.write(`page ${page} … `);
  try {
    const { image, size, res } = await ocrPdfPage(pdf, page, settings, engine, keys);
    const layer = await pageText(pdf, page).catch(() => '');
    const ref = refs[i] ? fs.readFileSync(refs[i]!, 'utf8') : layer;
    const refName = refs[i] ? path.basename(refs[i]!) : layer.trim() ? 'PDF text layer' : '—';
    fs.writeFileSync(path.join(out, `p${page}.jpg`), image);
    fs.writeFileSync(path.join(out, `p${page}.ocr.txt`), res.text);
    fs.writeFileSync(path.join(out, `p${page}.layer.txt`), layer);
    fs.writeFileSync(path.join(out, `p${page}.raw.json`), JSON.stringify(res.raw, null, 2));
    parsedIn.push({ page, text: res.text, words: res.words, w: size.w });
    let c: CompareReport | null = null;
    if (ref.trim()) {
      c = compareTexts(res.text, ref);
      detail.push(
        `## Page ${page} (vs ${refName})`,
        '',
        `- missing numbers: ${c.numbers.missing.join(' ') || '—'}`,
        `- extra numbers: ${c.numbers.extra.join(' ') || '—'}`,
        `- missing Latin/formula tokens: ${c.latin.missing.join(' ') || '—'}`,
        `- extra Latin/formula tokens: ${c.latin.extra.join(' ') || '—'}`,
        `- most-missed words: ${c.missingWords.join('، ') || '—'}`,
        '',
      );
    }
    const pct = (x: number) => Math.round(x * 100) + '%';
    rows.push(`| ${page} | ${res.ms} | ${res.text.length} | ${res.words.length} | ${refName} | ${c ? pct(c.cer) : '—'} | ${c ? pct(c.wordRecall) : '—'} | ${c ? `${c.numbers.found}/${c.numbers.ref}` : '—'} | ${c ? `${c.latin.found}/${c.latin.ref}` : '—'} |`);
    console.log(`ok (${res.ms} ms, ${res.text.length} chars, ${res.words.length} boxes${c ? `, CER ${pct(c.cer)}` : ''})`);
  } catch (e) {
    rows.push(`| ${page} | — | — | — | — | error: ${String((e as Error).message).replace(/\|/g, '/')} | | | |`);
    console.log('failed: ' + (e as Error).message);
  }
}

const qs = parsePages(
  parsedIn.map((p) => ({ page: p.page, lines: pageLines(p.text, p.words, p.w) })),
  { lessons, defaultGrade: 'یازدهم', defaultLesson: lessons[0] ?? '' },
);
fs.writeFileSync(path.join(out, 'questions.json'), JSON.stringify(qs.map(({ boxes: _b, ...q }) => q), null, 2));
report.push(...rows, '', `Questions parsed: ${qs.length} (${qs.filter((q) => q.warnings.length).length} with warnings) → questions.json`, '', ...detail);
report.push('Notes: CER is computed without spaces after normalising Arabic/Persian letter forms. A PDF text layer can itself be wrong (presentation forms, reversed order); for a fair score pass --ref with hand-typed text.');
fs.writeFileSync(path.join(out, 'report.md'), report.join('\n'));
console.log(`\nQuestions parsed: ${qs.length}. Report: ${path.join(out, 'report.md')}`);
