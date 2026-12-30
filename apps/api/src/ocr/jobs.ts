import {HttpError} from '../core.ts';
import {publish} from '../storage.ts';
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
import {createHash} from 'node:crypto';
import {checkpoints,digest} from './checkpoint.ts';
import {jobScope} from '../resilience.ts';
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
import { figureGaps, markMath, pageLines, parsePages, type Line } from './parse.ts';
import { renderPage } from './poppler.ts';
import { cleanLayerText, hasTextLayer, readPageLayout, type Box, type PageLayout } from './textlayer.ts';
import { parseBookletPage, type BookletQuestion, type OptPiece, type StemPiece } from './booklet.ts';
import { lessonFromHeading } from './lessons.ts';
import { tesseractInfo } from './tesseract.ts';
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

export interface JobDeps {
  db: DB;
  cfg: Config;
  uploadsDir: string;
  fetchImpl?: typeof fetch;
}

/** Crops render at this resolution; tokens carry the display size (≈ 1.33 px per PDF point). */
const CROP_DPI = 220;
const PX_PER_PT = 1.33;

export async function runJob({ db, cfg, uploadsDir, fetchImpl }: JobDeps, id: number) {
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
  const identity=createHash('sha256').update(JSON.stringify([1,await digest(pdfFile),s,engine])).digest('hex');
  const cache=checkpoints(db,id,uploadsDir,identity);
  const states: PageState[] = meta.pages.map((page) => ({ page, status: 'waiting' }));
  const active = db.prepare("SELECT 1 FROM pdf_imports WHERE id=? AND status='processing'");
  const check = () => { jobScope.getStore()?.throwIfAborted(); if (!active.get(id)) throw new Error('پردازش لغو شد.'); };
  const save = () => {
    check();
    const done = states.filter((x) => x.status !== 'waiting').length;
    const failed = states.filter((x) => x.status === 'failed').length;
    db.prepare('UPDATE pdf_imports SET meta = ? WHERE id = ?').run(JSON.stringify({ ...meta, engine, pageStates: states, progress: { total: states.length, done, failed } }), id);
  };
  save();

  const layouts = new Map<number, PageLayout>();
  const picBooklets = new Map<number, ImageBookletPage>();
  const results = new Map<number, PageOcr>();
  let fatal: string | null = null;
  let next = 0;
  const worker = async () => {
    while (next < states.length) {
      const st = states[next++]!;
      check();
      const previous=await cache.load(st.page);
      if(previous){
        if(previous.layout)layouts.set(st.page,previous.layout);
        if(previous.picture)picBooklets.set(st.page,previous.picture);
        if(previous.ocr)results.set(st.page,previous.ocr);
        Object.assign(st,previous.state);
        save();
        continue;
      }
      const persist=async()=>{
        check();
        await cache.save({state:st,layout:layouts.get(st.page),picture:picBooklets.get(st.page),ocr:results.get(st.page)});
      };
      const t0 = Date.now();
      try {
        // 1. the page's own text
        if (s.textLayer) {
          const l = await readPageLayout(pdfFile, st.page).catch(() => null);
          if (l && hasTextLayer(l)) {
            layouts.set(st.page, l);
            st.image = writeBuffer(uploadsDir, `pdf-pages/${id}`, await renderPage(pdfFile, st.page, { dpi: 110, format: 'jpeg' }), '.jpg');
            await publish(db,uploadsDir,st.image);
            Object.assign(st, { status: 'done', source: 'text', ms: Date.now() - t0, chars: l.words.reduce((n, w) => n + w.t.length + 1, 0), boxes: l.words.length });
            await persist();
            save();
            continue;
          }
        }
        // 2. a booklet table drawn as a picture: read from its layout (text lines by Tesseract when installed)
        if (s.textLayer) {
          const readers = (await tesseractOk()) ? tesseractReaders(pdfFile, st.page, s.tesseractLangs) : {};
          const ib = await parseImageBookletPage(pdfFile, st.page, { ...readers, check }).catch(() => null);
          check();
          if (ib && ib.questions.length) {
            picBooklets.set(st.page, ib);
            st.image = writeBuffer(uploadsDir, `pdf-pages/${id}`, await renderPage(pdfFile, st.page, { dpi: 110, format: 'jpeg' }), '.jpg');
            await publish(db,uploadsDir,st.image);
            Object.assign(st, { status: 'done', source: 'ocr', ms: Date.now() - t0, chars: 0, boxes: ib.questions.length });
            await persist();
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
          const why = e instanceof OcrError ? e.message : 'خطای سرویس';
          fallbackNote ??= `موتور OCR ${engine === 'farazin' ? 'فرازین' : 'Mistral'} خطا داد و صفحه‌ها با موتور سلف‌هاستد خونده شدن (${why.slice(0, 160)})`;
          engine = 'tesseract';
          fatal = null;
          out = await ocrPdfPage(pdfFile, st.page, s, 'tesseract', keys, fetchImpl);
        }
        const { image, size, res } = out;
        st.image = writeBuffer(uploadsDir, `pdf-pages/${id}`, image, '.jpg');
        await publish(db,uploadsDir,st.image);
        Object.assign(st, { status: 'done', source: 'ocr', ms: res.ms, chars: res.text.length, boxes: res.words.length });
        meta.format = res.format;
        results.set(st.page, { page: st.page, text: res.text, words: res.words, w: size.w, h: size.h });
        await persist();
      } catch (e) {
        if (e instanceof HttpError) throw e;
        check();
        st.status = 'failed';
        st.error = e instanceof OcrError ? e.message : 'خواندن صفحه انجام نشد';
        // a bad key or no credit fails every page: stop OCR early instead of spending requests
        if (e instanceof OcrError && (e.status === 401 || e.status === 402 || e.status === 403 || e.status == null) && !e.retryable) fatal = st.error;
      }
      save();
    }
  };
  await worker();
  check();

  const ocrPages = meta.pages.map((p) => results.get(p)).filter((x): x is PageOcr => !!x);
  db.prepare('UPDATE pdf_imports SET ocr = ? WHERE id = ?').run(JSON.stringify(ocrPages.map((p) => ({ page: p.page, text: p.text, w: p.w, h: p.h, words: p.words.length }))), id);
  if (!ocrPages.length && !layouts.size && !picBooklets.size) {
    db.prepare("UPDATE pdf_imports SET status = 'failed', error = ? WHERE id = ? AND status = 'processing'").run(fatal ?? states.find((x) => x.error)?.error ?? 'هیچ صفحه‌ای خونده نشد.', id);
    return;
  }

  const lessonNames = allLessons(db).map((l) => l.name);
  const crop = async (page: number, b: Box, dpi = CROP_DPI, format: 'png' | 'jpeg' = 'png') => {
    check();
    const k = dpi / 72;
    const buf = await renderPage(pdfFile, page, { dpi, format, crop: { x: Math.max(0, b.x * k), y: Math.max(0, b.y * k), w: (b.x2 - b.x) * k, h: (b.y2 - b.y) * k } });
    const p = writeBuffer(uploadsDir, 'figures', buf, format === 'png' ? '.png' : '.jpg');
    await publish(db,uploadsDir,p);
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
    check();
    const ib = picBooklets.get(p);
    if (ib) {
      if (ib.carry && items.length && items[items.length - 1]!.page === p - 1) {
        const prev = items[items.length - 1]!;
        prev.text += '\n' + (await token(p, ib.carry));
        prev.warnings.push('ادامه‌ی این سؤال در صفحه‌ی بعد بود؛ چکش کن');
      }
      for (const q of ib.questions) {
        check();
        // numbers run on from the previous question; the printed one wins when it was read and fits
        const n = q.numRead && q.numRead > lastNum && q.numRead <= lastNum + 3 ? q.numRead : lastNum + 1;
        lastNum = n;
        try {
          const savePng = async (buf: Buffer, box?: Box) => {
            const p = writeBuffer(uploadsDir, 'figures', buf, '.png');
            await publish(db,uploadsDir,p);
            if (box) rememberCrop(db, p, id, q.page, box);
            return p;
          };
          items.push({ ...(await bookletItem({ ...q, srcNum: n }, heading, meta, lessonNames, crop, token, savePng)), _order: order++ });
        } catch (e) {
          if (e instanceof HttpError) throw e;
          check();
          items.push({ page: p, grade: meta.grade, lesson: meta.lesson, text: '', statements: [], options: [], cols: null, figure: null, answer: null, explanation: '', srcNum: n, warnings: ['خواندن سؤال انجام نشد. با اصل فایل مقایسه کن.'], _order: order++ });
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
        check();
        if (q.heading) heading = q.heading;
        try {
          items.push({ ...(await bookletItem(q, heading ?? q.heading, meta, lessonNames, crop, token)), _order: order++ });
        } catch (e) {
          if (e instanceof HttpError) throw e;
          check();
          items.push({ page: p, grade: meta.grade, lesson: meta.lesson, text: '', statements: [], options: [], cols: null, figure: null, answer: null, explanation: '', srcNum: q.srcNum, warnings: ['خواندن سؤال انجام نشد. با اصل فایل مقایسه کن.'], _order: order++ });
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
      if (r) genericPages.push({ page: p, lines: pageLines(r.text, r.words, r.w), scale: s.dpi, ocr: true });
    }
  }

  if (genericPages.length) {
    // Defer actual rasterization until the parser knows which lines belong
    // to questions. This avoids rendering headers and discarded pages.
    const formulas: {page:number; box:Box; original:string}[] = [];
    for (const gp of genericPages) for (const line of gp.lines) {
      const k = 72 / gp.scale;
      const marked = markMath(line, (b, original) => {
        const box = {x:b.x*k-1,y:b.y*k-1,x2:(b.x+b.w)*k+1,y2:(b.y+b.h)*k+1};
        formulas.push({page:gp.page, box, original});
        return '\uE000'+(formulas.length-1)+'\uE001';
      });
      line.text = gp.ocr ? marked : cleanLayerText(marked);
    }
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
          } catch (err) {
            if (err instanceof HttpError) throw err;
            q.warnings.push('بریدن شکل انجام نشد');
          }
        }
      }
      const restore = async (text:string) => {
        let out = '', from = 0;
        for (const m of text.matchAll(/\uE000(\d+)\uE001/g)) {
          const region = formulas[Number(m[1])];
          if (!region) continue;
          check();
          out += text.slice(from,m.index);
          try { out += await token(region.page, region.box); }
          catch (err) {
            if (err instanceof HttpError) throw err;
            check();
            out += region.original;
            q.warnings.push('تصویر فرمول ساخته نشد. متن را با PDF مقایسه کن.');
          }
          from = m.index! + m[0].length;
        }
        return out + text.slice(from);
      };
      q.text = await restore(q.text);
      for (const list of [q.options,q.statements]) {
        for (let i=0;i<list.length;i++) list[i] = await restore(list[i]!);
      }
      let srcImage:string|null = null;
      const boxes = q.boxes.filter(b=>b.page===q.page).map(b=>b.box);
      if (gp && boxes.length) {
        const k = 72/gp.scale;
        const region = {
          x: Math.min(...boxes.map(b=>b.x))*k-3, y:Math.min(...boxes.map(b=>b.y))*k-3,
          x2:Math.max(...boxes.map(b=>b.x+b.w))*k+3, y2:Math.max(...boxes.map(b=>b.y+b.h))*k+3,
        };
        srcImage = await crop(q.page,region,110,'jpeg').catch(err=>{if(err instanceof HttpError)throw err;return null});
      }
      const hasFormula = /\[\[img:|[=ρΔ√×÷^⁰¹²³⁴⁵⁶⁷⁸⁹⁻₀₁₂₃₄₅₆₇₈₉]/.test([q.text,...q.statements,...q.options].join(' '));
      items.push({ page: q.page, grade: q.grade, lesson: q.lesson, text: q.text, statements: q.statements, options: q.options, cols: null, figure, answer: null, explanation: '', srcNum: q.srcNum, warnings: q.warnings, hasImage: !!figure, hasFormula, srcImage, heading: null, _order: 1e6 + order++ });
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
  check();
  db.prepare("UPDATE pdf_imports SET status = 'extracted', items = ?, error = ? WHERE id = ? AND status = 'processing'").run(JSON.stringify(items.map(({ _order, ...x }) => x)), err, id);
  db.prepare('DELETE FROM pdf_checkpoint WHERE import_id=?').run(id);
}

async function bookletItem(
  q: BookletQuestion,
  heading: string | null,
  meta: ImportMeta,
  lessonNames: string[],
  crop: (page: number, b: Box, dpi?: number, format?: 'png' | 'jpeg') => Promise<string>,
  token: (page: number, b: Box, unit?: number) => Promise<string>,
  savePng?: (buf: Buffer, box?: Box) => Promise<string>,
): Promise<ImportItem> {
  // formulas sit inside the sentence, scaled to the text; whole figures keep their own size
  const line = async (ps: StemPiece[]) => {
    const parts: string[] = [];
    for (const pc of ps) {
      if (pc.k === 'text') parts.push(pc.t);
      else if (pc.k === 'png') parts.push(savePng ? (pc.h > 90 ? '\n' : '') + imgToken(await savePng(pc.buf, pc.box), pc.w, pc.h) + (pc.h > 90 ? '\n' : '') : '');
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
  } catch (err) {
    if (err instanceof HttpError) throw err;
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
    cols: q.cols ?? null,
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
