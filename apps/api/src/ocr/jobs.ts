// Background reading of an uploaded PDF → questions for review.
//
// Each page is read the most exact way available:
//   1. its own text layer (PDFs exported from an editor): exact text, option positions, embedded
//      pictures and typeset formulas. Free, nothing leaves the server.
//   2. otherwise OCR with the engine picked in the admin (Farazin / Tesseract / Mistral).
// Booklets laid out as a «ردیف | سوال» table go through booklet.ts; anything else through the
// line-based parser (parse.ts). Formulas that can't be typed and pictures inside options are
// cropped from the page and written into the text as [[img:…]] tokens.
// Progress is kept on the pdf_imports row (status 'processing', meta.progress) so the admin can poll.
import path from 'node:path';
import { imgToken, splitLessonKey, type OptionValue } from '@mp/shared';
import type { DB } from '../db.ts';
import { j } from '../db.ts';
import type { Config } from '../core.ts';
import type { ExtractedQuestion } from '../pdf.ts';
import { lessons as allLessons } from '../repo.ts';
import { writeBuffer, imageSize } from '../uploads.ts';
import { engineOf, getOcrSettings, type OcrEngine, type OcrSettings } from './config.ts';
import { engineProblem, isOcrEngine, ocrImage, ocrKeys, type OcrKeys } from './engine.ts';
import { OcrError, type OcrResult, type OcrWord } from './farazin.ts';
import { figureGaps, pageLines, parsePages, type Line } from './parse.ts';
import { renderPage } from './poppler.ts';
import { cleanLayerText, hasTextLayer, readPageLayout, type Box, type PageLayout } from './textlayer.ts';
import { parseBookletPage, type BookletQuestion, type OptPiece, type StemPiece } from './booklet.ts';
import { lessonFromHeading } from './lessons.ts';
import { tesseractInfo, tesseractOcr } from './tesseract.ts';
import { parseImageBookletPage, tesseractReaders, type ImageBookletPage } from './imagebooklet.ts';

export interface PageState {
  page: number;
  status: 'waiting' | 'done' | 'failed';
  /** text: the PDF's own text layer · ocr: read by the OCR engine */
  source?: 'text' | 'ocr';
  ms?: number;
  chars?: number;
  boxes?: number;
  error?: string;
  /** rendered page image, relative to uploads */
  image?: string;
}
export interface ImportMeta {
  grade: string;
  lesson: string;
  pages: number[];
  /** lessons picked for the file («lesson@grade»); each question is matched to one of them */
  picks?: string[];
  /** fields (رشته) the file's questions are for; [] = every field */
  fields?: string[];
  progress?: { total: number; done: number; failed: number };
  pageStates?: PageState[];
  format?: 'base64' | 'dataUri';
  engine?: OcrEngine;
}
/** Extracted question as stored on the import (the shape the admin reviews). */
export type ImportItem = ExtractedQuestion & {
  srcNum: number | null;
  warnings: string[];
  hasImage?: boolean;
  hasFormula?: boolean;
  /** crop of the question as printed in the PDF (uploads path) */
  srcImage?: string | null;
  /** lesson heading as printed («زیست شناسی ۳») */
  heading?: string | null;
  /** where the question comes from, only when the PDF says so (header «نام آزمون» or «(سراسری ۹۸)») */
  source?: string | null;
  year?: string | null;
  fields?: string[];
};

export interface PageOcr {
  page: number;
  text: string;
  words: OcrWord[];
  w: number;
  h: number;
}

/** Renders one page and runs OCR on it. Shared by the import job, the panel's test and the CLI. */
export async function ocrPdfPage(pdfFile: string, page: number, s: OcrSettings, engine: OcrEngine, keys: OcrKeys, fetchImpl?: typeof fetch): Promise<{ image: Buffer; size: { w: number; h: number }; res: OcrResult }> {
  const image = await renderPage(pdfFile, page, { dpi: s.dpi, format: 'jpeg', gray: true });
  const size = imageSize(image) ?? { w: 0, h: 0 };
  const res = await ocrImage(engine, s, keys, image, 'image/jpeg', fetchImpl);
  return { image, size, res };
}

/** Parses "۲۱, ۳۱, 40-45" → sorted unique page numbers. */
export function parsePageList(v: string, total: number): number[] | string {
  const s = v.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[،]/g, ',').replace(/\s+/g, '');
  if (!s) return Array.from({ length: total }, (_, i) => i + 1);
  const out = new Set<number>();
  for (const part of s.split(',').filter(Boolean)) {
    const m = /^(\d+)(?:[-–](\d+))?$/.exec(part);
    if (!m) return `«${part}» شماره‌ی صفحه‌ی معتبر نیست`;
    const a = Number(m[1]);
    const b = Number(m[2] ?? m[1]);
    if (a < 1 || b < a) return `بازه‌ی «${part}» معتبر نیست`;
    if (b > total) return `PDF فقط ${total} صفحه داره`;
    for (let p = a; p <= b; p++) out.add(p);
  }
  return [...out].sort((x, y) => x - y);
}

const running = new Set<number>();
export const isRunning = (id: number) => running.has(id);

/** On start-up, imports left 'processing' by a restart can't finish: mark them failed. */
export function failStaleJobs(db: DB) {
  db.prepare("UPDATE pdf_imports SET status = 'failed', error = 'پردازش با ری‌استارت سرور نیمه‌کاره موند. دوباره بارگذاری کن.' WHERE status = 'processing'").run();
}

interface JobDeps {
  db: DB;
  cfg: Config;
  uploadsDir: string;
  fetchImpl?: typeof fetch;
}

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/**
 * Rescues question-number badges that sit alone in a page's right margin, well clear of the body
 * text (a common konkur-booklet template): a lone 1–3 digit glyph surrounded by a lot of white
 * space often doesn't look like a text block to full-page layout analysis under the engine's usual
 * settings, so it is silently dropped from the main OCR pass, and the parser then never sees a
 * question start at all. Two passes, both self-hosted Tesseract regardless of which engine read
 * the body text (it is the one running right here, free to call again):
 *   1. locate: the whole page again, in a layout mode ("assume one block") that is more willing to
 *      notice an isolated mark than the engine's usual settings — just to find WHERE a mark sits in
 *      the margin, its reading there is often wrong (too little context to tell digits apart).
 *   2. confirm: a tight crop of just that mark, read again on its own with a digits-only pass,
 *      which is reliably correct once nothing else is competing for the engine's attention.
 * A template with no such badge simply has nothing in the margin to find, so nothing changes.
 */
export async function marginBadges(pdfFile: string, page: number, dpi: number, size: { w: number; h: number }, langs: string, bodyWords: OcrWord[]): Promise<Line[]> {
  const x0 = size.w * 0.78;
  const isolationGap = size.w * 0.035; // a badge sits well clear of the body text; an option marker or stray word does not
  if (size.w < 100 || size.h < 20) return [];
  let located: OcrResult;
  try {
    const img = await renderPage(pdfFile, page, { dpi, format: 'jpeg', gray: true });
    located = await tesseractOcr(img, { langs, psm: 6, timeoutMs: 40_000 });
  } catch {
    return [];
  }
  // reject anything with body text (the question's own stem/options, or the header) close to its
  // left at the same height — only a mark truly isolated in the margin is a candidate badge
  const isIsolated = (b: { x: number; y: number; w: number; h: number }) =>
    !bodyWords.some((w) => w.box && w.box.y < b.y + b.h && w.box.y + w.box.h > b.y && w.box.x + w.box.w > b.x - isolationGap);
  const candidates = located.words.filter((w) => w.box && w.box.x >= x0 && w.box.w < size.w * 0.1 && w.box.h < size.w * 0.1 && w.text.trim() && isIsolated(w.box)).slice(0, 60);
  const out: Line[] = [];
  for (const c of candidates) {
    const b = c.box!;
    // a very thin glyph (just «۱», often a bare stroke) reads better with almost no margin around it
    // and a mode that does not try to find text blocks at all; anything thicker does better the usual
    // way, with a bit more room and still only one pass over the whole (tiny) crop
    const attempts: [number, number][] = [[12, 13], [20, 6]];
    for (const [pad, psm] of attempts) {
      const cx = Math.max(0, Math.round(b.x - pad));
      const cy = Math.max(0, Math.round(b.y - pad));
      const cw = Math.min(size.w - cx, Math.round(b.w + pad * 2));
      const ch = Math.min(size.h - cy, Math.round(b.h + pad * 2));
      if (cw < 10 || ch < 10) continue;
      try {
        const crop = await renderPage(pdfFile, page, { dpi, format: 'jpeg', gray: true, crop: { x: cx, y: cy, w: cw, h: ch } });
        const r = await tesseractOcr(crop, { langs, psm, whitelist: FA_DIGITS + '0123456789', timeoutMs: 15_000 });
        const hit = r.words.find((w) => w.box && /^[0-9۰-۹]{1,3}$/.test(w.text.trim()));
        if (hit) {
          out.push({ text: hit.text.trim(), box: { x: cx + hit.box!.x, y: cy + hit.box!.y, w: hit.box!.w, h: hit.box!.h } });
          break;
        }
      } catch {
        // try the next setting; or, if this was the last one, leave this one candidate out
      }
    }
  }
  return out;
}

/** Inserts rescued margin badges right before the line they precede, without disturbing the
 *  existing reading order elsewhere (a full re-sort by y would scramble a genuine two-column page). */
export function insertBadges(lines: Line[], badges: Line[]): Line[] {
  if (!badges.length) return lines;
  const out = [...lines];
  for (const b of badges) {
    const by = b.box?.y ?? 0;
    const idx = out.findIndex((l) => (l.box?.y ?? Infinity) >= by - 20);
    out.splice(idx < 0 ? out.length : idx, 0, b);
  }
  return out;
}

export function startOcrJob(d: JobDeps, id: number) {
  if (running.has(id)) return Promise.resolve();
  running.add(id);
  return runJob(d, id)
    .catch((e) => {
      d.db.prepare("UPDATE pdf_imports SET status = 'failed', error = ? WHERE id = ?").run('خوندن PDF متوقف شد: ' + String((e as Error).message).slice(0, 300), id);
    })
    .finally(() => running.delete(id));
}

/** Crops render at this resolution; tokens carry the display size (≈ 1.33 px per PDF point). */
const CROP_DPI = 220;
const PX_PER_PT = 1.33;

async function runJob({ db, cfg, uploadsDir, fetchImpl }: JobDeps, id: number) {
  const row = db.prepare('SELECT * FROM pdf_imports WHERE id = ?').get(id) as { path: string; meta: string } | undefined;
  if (!row) return;
  const meta = j<ImportMeta>(row.meta, { grade: '', lesson: '', pages: [] });
  const s = getOcrSettings(db);
  let engine = engineOf(s, cfg);
  const keys = ocrKeys(db, cfg);
  // an external engine (Farazin / Mistral) that fails falls back to the self-hosted one when it is installed
  const canFallback = engine === 'farazin' || engine === 'mistral';
  let fallbackNote: string | null = null;
  let fallbackChecked: Promise<boolean> | null = null;
  const tesseractOk = () => (fallbackChecked ??= tesseractInfo().then((x) => !!x).catch(() => false));
  const pdfFile = path.resolve(uploadsDir, row.path);
  const states: PageState[] = meta.pages.map((page) => ({ page, status: 'waiting' }));
  const save = () => {
    const done = states.filter((x) => x.status !== 'waiting').length;
    const failed = states.filter((x) => x.status === 'failed').length;
    db.prepare('UPDATE pdf_imports SET meta = ? WHERE id = ?').run(JSON.stringify({ ...meta, engine, pageStates: states, progress: { total: states.length, done, failed } }), id);
  };
  save();

  const layouts = new Map<number, PageLayout>();
  const picBooklets = new Map<number, ImageBookletPage>();
  const results = new Map<number, PageOcr>();
  const marginLinesMap = new Map<number, Line[]>();
  let fatal: string | null = null;
  let next = 0;
  const worker = async () => {
    while (next < states.length) {
      const st = states[next++]!;
      const t0 = Date.now();
      try {
        // 1. the page's own text
        if (s.textLayer) {
          const l = await readPageLayout(pdfFile, st.page);
          if (hasTextLayer(l)) {
            layouts.set(st.page, l);
            st.image = writeBuffer(uploadsDir, `pdf-pages/${id}`, await renderPage(pdfFile, st.page, { dpi: 110, format: 'jpeg' }), '.jpg');
            Object.assign(st, { status: 'done', source: 'text', ms: Date.now() - t0, chars: l.words.reduce((n, w) => n + w.t.length + 1, 0), boxes: l.words.length });
            save();
            continue;
          }
        }
        // 2. a booklet table drawn as a picture: read from its layout (text lines by Tesseract when installed)
        if (s.textLayer) {
          const readers = (await tesseractOk()) ? tesseractReaders(pdfFile, st.page, s.tesseractLangs) : {};
          const ib = await parseImageBookletPage(pdfFile, st.page, readers).catch(() => null);
          if (ib && ib.questions.length) {
            picBooklets.set(st.page, ib);
            st.image = writeBuffer(uploadsDir, `pdf-pages/${id}`, await renderPage(pdfFile, st.page, { dpi: 110, format: 'jpeg' }), '.jpg');
            Object.assign(st, { status: 'done', source: 'ocr', ms: Date.now() - t0, chars: 0, boxes: ib.questions.length });
            save();
            continue;
          }
        }
        // 3. OCR
        let out: Awaited<ReturnType<typeof ocrPdfPage>>;
        try {
          const problem = fatal ?? engineProblem(engine, keys);
          if (problem) throw new OcrError(problem, null, false);
          out = await ocrPdfPage(pdfFile, st.page, s, engine, keys, fetchImpl);
        } catch (e) {
          if (!canFallback || engine === 'tesseract' || !(await tesseractOk())) throw e;
          const why = e instanceof OcrError ? e.message : String((e as Error).message).slice(0, 200);
          fallbackNote ??= `موتور OCR ${engine === 'farazin' ? 'فرازین' : 'Mistral'} خطا داد و صفحه‌ها با موتور سلف‌هاستد خونده شدن (${why.slice(0, 160)})`;
          engine = 'tesseract';
          fatal = null;
          out = await ocrPdfPage(pdfFile, st.page, s, 'tesseract', keys, fetchImpl);
        }
        const { image, size, res } = out;
        st.image = writeBuffer(uploadsDir, `pdf-pages/${id}`, image, '.jpg');
        Object.assign(st, { status: 'done', source: 'ocr', ms: res.ms, chars: res.text.length, boxes: res.words.length });
        meta.format = res.format;
        results.set(st.page, { page: st.page, text: res.text, words: res.words, w: size.w, h: size.h });
        if (await tesseractOk()) {
          const badges = await marginBadges(pdfFile, st.page, s.dpi, size, s.tesseractLangs, res.words).catch(() => []);
          if (badges.length) marginLinesMap.set(st.page, badges);
        }
      } catch (e) {
        st.status = 'failed';
        st.error = e instanceof OcrError ? e.message : String((e as Error).message).slice(0, 300);
        // a bad key or no credit fails every page: stop OCR early instead of spending requests
        if (e instanceof OcrError && (e.status === 401 || e.status === 402 || e.status === 403 || e.status == null) && !e.retryable) fatal = st.error;
      }
      save();
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(4, s.concurrency)) }, worker));

  const ocrPages = meta.pages.map((p) => results.get(p)).filter((x): x is PageOcr => !!x);
  db.prepare('UPDATE pdf_imports SET ocr = ? WHERE id = ?').run(JSON.stringify(ocrPages.map((p) => ({ page: p.page, text: p.text, w: p.w, h: p.h, words: p.words.length }))), id);
  if (!ocrPages.length && !layouts.size && !picBooklets.size) {
    db.prepare("UPDATE pdf_imports SET status = 'failed', error = ? WHERE id = ?").run(fatal ?? states.find((x) => x.error)?.error ?? 'هیچ صفحه‌ای خونده نشد.', id);
    return;
  }

  const lessonNames = allLessons(db).map((l) => l.name);
  const crop = async (page: number, b: Box, dpi = CROP_DPI, format: 'png' | 'jpeg' = 'png') => {
    const k = dpi / 72;
    const buf = await renderPage(pdfFile, page, { dpi, format, crop: { x: Math.max(0, b.x * k), y: Math.max(0, b.y * k), w: (b.x2 - b.x) * k, h: (b.y2 - b.y) * k } });
    const p = writeBuffer(uploadsDir, 'figures', buf, format === 'png' ? '.png' : '.jpg');
    rememberCrop(db, p, id, page, b);
    return p;
  };
  const token = async (page: number, b: Box, unit = PX_PER_PT) => imgToken(await crop(page, b), (b.x2 - b.x) * unit, (b.y2 - b.y) * unit);

  // ---- booklet pages (text layer, «ردیف | سوال» table) and the rest
  const items: (ImportItem & { _order: number })[] = [];
  const genericPages: { page: number; lines: Line[]; scale: number; ocr: boolean }[] = [];
  let heading: string | null = null;
  let order = 0;
  let lastNum = 0;
  for (const p of meta.pages) {
    const ib = picBooklets.get(p);
    if (ib) {
      if (ib.carry && items.length && items[items.length - 1]!.page === p - 1) {
        const prev = items[items.length - 1]!;
        prev.text += '\n' + (await token(p, ib.carry));
        prev.warnings.push('ادامه‌ی این سؤال در صفحه‌ی بعد بود؛ چکش کن');
      }
      for (const q of ib.questions) {
        // numbers run on from the previous question; the printed one wins when it was read and fits
        const n = q.numRead && q.numRead > lastNum && q.numRead <= lastNum + 3 ? q.numRead : lastNum + 1;
        lastNum = n;
        try {
          const savePng = (buf: Buffer, box?: Box) => {
            const p = writeBuffer(uploadsDir, 'figures', buf, '.png');
            if (box) rememberCrop(db, p, id, q.page, box);
            return p;
          };
          items.push({ ...(await bookletItem({ ...q, srcNum: n }, heading, meta, lessonNames, crop, token, savePng)), _order: order++ });
        } catch (e) {
          items.push({ page: p, grade: meta.grade, lesson: meta.lesson, text: '', statements: [], options: [], cols: null, figure: null, answer: null, explanation: '', srcNum: n, warnings: ['خوندن این سؤال انجام نشد: ' + String((e as Error).message).slice(0, 120)], _order: order++ });
        }
      }
      continue;
    }
    const l = layouts.get(p);
    const bp = l ? parseBookletPage(l, lessonNames) : null;
    if (l && bp) {
      if (bp.carry && items.length && items[items.length - 1]!.page === p - 1) {
        const prev = items[items.length - 1]!;
        prev.text += '\n' + bp.carry;
        prev.warnings.push('ادامه‌ی این سؤال در صفحه‌ی بعد بود؛ چکش کن');
      }
      for (const q of bp.questions) {
        if (q.heading) heading = q.heading;
        try {
          items.push({ ...(await bookletItem(q, heading ?? q.heading, meta, lessonNames, crop, token)), _order: order++ });
        } catch (e) {
          items.push({ page: p, grade: meta.grade, lesson: meta.lesson, text: '', statements: [], options: [], cols: null, figure: null, answer: null, explanation: '', srcNum: q.srcNum, warnings: ['خوندن این سؤال انجام نشد: ' + String((e as Error).message).slice(0, 120)], _order: order++ });
        }
      }
      if (bp.lastHeading) heading = bp.lastHeading;
      continue;
    }
    if (l) {
      // text layer without the table layout: words in PDF points
      const words: OcrWord[] = l.words.map((w) => ({ text: w.t, box: { x: w.x, y: w.y, w: w.x2 - w.x, h: w.y2 - w.y }, conf: 1 }));
      genericPages.push({ page: p, lines: pageLines('', words, l.w).map((x) => ({ ...x, text: cleanLayerText(x.text) })), scale: 72, ocr: false });
    } else {
      const r = results.get(p);
      if (r) genericPages.push({ page: p, lines: insertBadges(pageLines(r.text, r.words, r.w), marginLinesMap.get(p) ?? []), scale: s.dpi, ocr: true });
    }
  }

  if (genericPages.length) {
    const parsed = parsePages(genericPages.map((g) => ({ page: g.page, lines: g.lines })), { lessons: lessonNames, defaultGrade: meta.grade, defaultLesson: meta.lesson });
    for (const q of parsed) {
      let figure: string | null = null;
      const gp = genericPages.find((g) => g.page === q.page);
      if (s.figures && gp && q.boxes.some((b) => b.page === q.page)) {
        const pageW = gp.ocr ? (results.get(q.page)?.w ?? 0) : (layouts.get(q.page)?.w ?? 0);
        const gap = figureGaps(q, q.page, pageW, gp.ocr ? s.dpi * 0.5 : 36);
        if (gap) {
          try {
            const k = 72 / gp.scale; // → points
            figure = await crop(q.page, { x: gap.x * k, y: gap.y * k, x2: (gap.x + gap.w) * k, y2: (gap.y + gap.h) * k });
          } catch {
            q.warnings.push('بریدن شکل انجام نشد');
          }
        }
      }
      const hasFormula = /[=ρΔ√×÷^⁰¹²³⁴⁵⁶⁷⁸⁹⁻₀₁₂₃₄₅₆₇₈₉]/.test(q.text + q.options.join(' '));
      items.push({ page: q.page, grade: q.grade, lesson: q.lesson, text: q.text, statements: q.statements, options: q.options, cols: null, figure, answer: null, explanation: '', srcNum: q.srcNum, warnings: q.warnings, hasImage: !!figure, hasFormula, srcImage: null, heading: null, _order: 1e6 + order++ });
    }
  }

  items.sort((a, b) => a.page - b.page || a._order - b._order);
  // no source / year from the file: the admin sets them for the set (upload step) or per question
  const failedPages = states.filter((x) => x.status === 'failed');
  const err = [fallbackNote, failedPages.length ? `${failedPages.length} صفحه خونده نشد: ` + failedPages.map((x) => `${x.page} (${x.error ?? ''})`).join('، ').slice(0, 400) : null].filter(Boolean).join(' · ') || null;
  // lessons picked for the file: each question goes to the one its heading names, else the first
  const picks = (meta.picks ?? []).map(splitLessonKey);
  for (const it of items) {
    it.fields = meta.fields ?? [];
    if (!picks.length) continue;
    const exact = picks.find((p) => p.lesson === it.lesson && (!p.grade || p.grade === it.grade));
    const byLesson = picks.find((p) => p.lesson === it.lesson);
    const hit = exact ?? byLesson;
    if (hit) Object.assign(it, { lesson: hit.lesson, grade: hit.grade || it.grade });
    else {
      if (it.heading) it.warnings.push(`درس «${it.heading}» جزو درس‌های انتخاب‌شده نبود؛ اولین درس گذاشته شد`);
      Object.assign(it, { lesson: picks[0]!.lesson, grade: picks[0]!.grade || it.grade });
    }
  }
  db.prepare("UPDATE pdf_imports SET status = 'extracted', items = ?, error = ? WHERE id = ?").run(JSON.stringify(items.map(({ _order, ...x }) => x)), err, id);
}

async function bookletItem(
  q: BookletQuestion,
  heading: string | null,
  meta: ImportMeta,
  lessonNames: string[],
  crop: (page: number, b: Box, dpi?: number, format?: 'png' | 'jpeg') => Promise<string>,
  token: (page: number, b: Box, unit?: number) => Promise<string>,
  savePng?: (buf: Buffer, box?: Box) => string,
): Promise<ImportItem> {
  // formulas sit inside the sentence, scaled to the text; whole figures keep their own size
  const line = async (ps: StemPiece[]) => {
    const parts: string[] = [];
    for (const pc of ps) {
      if (pc.k === 'text') parts.push(pc.t);
      else if (pc.k === 'png') parts.push(savePng ? (pc.h > 90 ? '\n' : '') + imgToken(savePng(pc.buf, pc.box), pc.w, pc.h) + (pc.h > 90 ? '\n' : '') : '');
      else {
        const tall = (pc.box.y2 - pc.box.y) * (q.unit ?? PX_PER_PT) > 90;
        parts.push(tall ? '\n' + (await token(q.page, pc.box)) + '\n' : await token(q.page, pc.box, q.unit));
      }
    }
    return parts.join(' ').replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').replace(/ {2,}/g, ' ').trim();
  };
  const text = await line(q.stem);
  const statements: string[] = [];
  for (const st of q.statements) statements.push(await line(st));
  const option = async (o: OptPiece): Promise<OptionValue> => {
    if (o.frac) return o.frac;
    let t = o.pieces ? await line(o.pieces) : o.text;
    if (o.crop) t = (t ? t + ' ' : '') + (await token(q.page, o.crop, q.unit));
    if (o.image) t = (t ? t + ' ' : '') + (await token(q.page, o.image));
    return t;
  };
  const options: OptionValue[] = [];
  for (const o of q.options) options.push(await option(o));
  const figure = q.figure ? await crop(q.page, q.figure) : null;
  let srcImage: string | null = null;
  try {
    srcImage = await crop(q.page, q.region, 110, 'jpeg');
  } catch {
    /* only a convenience for review */
  }
  const lg = heading ? lessonFromHeading(heading, lessonNames) : null;
  const warnings = [...q.warnings];
  if (heading && !lg?.lesson) warnings.push(`درس «${heading}» در بانک پیدا نشد؛ درس رو انتخاب کن`);
  return {
    page: q.page,
    grade: lg?.grade ?? meta.grade,
    lesson: lg?.lesson ?? meta.lesson,
    text,
    statements,
    options,
    cols: null,
    figure,
    answer: null,
    explanation: '',
    srcNum: q.srcNum,
    warnings,
    hasImage: q.hasImage,
    hasFormula: q.hasFormula,
    srcImage,
    heading,
  };
}

/** Remembers where a picture was cut from (PDF points), so it can be cut again from the PDF. */
export function rememberCrop(db: DB, path: string, importId: number, page: number, b: Box) {
  db.prepare('INSERT OR REPLACE INTO pdf_crops(path, import_id, page, x, y, x2, y2) VALUES (?,?,?,?,?,?,?)').run(path, importId, page, b.x, b.y, b.x2, b.y2);
}
