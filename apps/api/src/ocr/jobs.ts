// Background OCR of an uploaded PDF: render pages → Farazin OCR → questions (+ figure crops).
// Progress is kept on the pdf_imports row (status 'processing', meta.progress) so the admin can poll.
import path from 'node:path';
import type { DB } from '../db.ts';
import { j } from '../db.ts';
import type { Config } from '../core.ts';
import type { ExtractedQuestion } from '../pdf.ts';
import { lessons as allLessons } from '../repo.ts';
import { writeBuffer, imageSize } from '../uploads.ts';
import { farazinKey, getOcrSettings, type OcrSettings } from './config.ts';
import { farazinOcr, OcrError, type OcrResult, type OcrWord } from './farazin.ts';
import { figureGaps, pageLines, parsePages, type Line } from './parse.ts';
import { renderPage } from './poppler.ts';

export interface PageState {
  page: number;
  status: 'waiting' | 'done' | 'failed';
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
  progress?: { total: number; done: number; failed: number };
  pageStates?: PageState[];
  format?: 'base64' | 'dataUri';
}
/** Extracted question as stored on the import (the shape the admin reviews). */
export type ImportItem = ExtractedQuestion & { srcNum: number | null; warnings: string[] };

export interface PageOcr {
  page: number;
  text: string;
  words: OcrWord[];
  w: number;
  h: number;
}

/** Renders one page and runs OCR on it. Shared by the import job, the panel's test and the CLI. */
export async function ocrPdfPage(pdfFile: string, page: number, s: OcrSettings, key: string, fetchImpl?: typeof fetch): Promise<{ image: Buffer; size: { w: number; h: number }; res: OcrResult }> {
  const image = await renderPage(pdfFile, page, { dpi: s.dpi, format: 'jpeg', gray: true });
  const size = imageSize(image) ?? { w: 0, h: 0 };
  const res = await farazinOcr(image, 'image/jpeg', { endpoint: s.endpoint, apiKey: key, imageFormat: s.imageFormat, extra: s.extra, fetchImpl });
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

export function startOcrJob(d: JobDeps, id: number) {
  if (running.has(id)) return Promise.resolve();
  running.add(id);
  return runJob(d, id)
    .catch((e) => {
      d.db.prepare("UPDATE pdf_imports SET status = 'failed', error = ? WHERE id = ?").run('پردازش OCR متوقف شد: ' + String((e as Error).message).slice(0, 300), id);
    })
    .finally(() => running.delete(id));
}

async function runJob({ db, cfg, uploadsDir, fetchImpl }: JobDeps, id: number) {
  const row = db.prepare('SELECT * FROM pdf_imports WHERE id = ?').get(id) as { path: string; meta: string } | undefined;
  if (!row) return;
  const meta = j<ImportMeta>(row.meta, { grade: '', lesson: '', pages: [] });
  const s = getOcrSettings(db);
  const key = farazinKey(db, cfg);
  const pdfFile = path.resolve(uploadsDir, row.path);
  const states: PageState[] = meta.pages.map((page) => ({ page, status: 'waiting' }));
  const save = () => {
    const done = states.filter((x) => x.status !== 'waiting').length;
    const failed = states.filter((x) => x.status === 'failed').length;
    db.prepare('UPDATE pdf_imports SET meta = ? WHERE id = ?').run(JSON.stringify({ ...meta, pageStates: states, progress: { total: states.length, done, failed } }), id);
  };
  save();

  const results = new Map<number, PageOcr>();
  let fatal: string | null = null;
  let next = 0;
  const worker = async () => {
    while (next < states.length && !fatal) {
      const st = states[next++]!;
      try {
        const { image, size, res } = await ocrPdfPage(pdfFile, st.page, s, key, fetchImpl);
        st.image = writeBuffer(uploadsDir, `pdf-pages/${id}`, image, '.jpg');
        st.status = 'done';
        st.ms = res.ms;
        st.chars = res.text.length;
        st.boxes = res.words.length;
        meta.format = res.format;
        results.set(st.page, { page: st.page, text: res.text, words: res.words, w: size.w, h: size.h });
      } catch (e) {
        st.status = 'failed';
        st.error = e instanceof OcrError ? e.message : String((e as Error).message).slice(0, 300);
        // a bad key or no credit fails every page: stop early instead of spending requests
        if (e instanceof OcrError && (e.status === 401 || e.status === 402 || e.status === 403 || e.status == null) && !e.retryable) fatal = st.error;
      }
      save();
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(4, s.concurrency)) }, worker));

  const ocrPages = meta.pages.map((p) => results.get(p)).filter((x): x is PageOcr => !!x);
  db.prepare('UPDATE pdf_imports SET ocr = ? WHERE id = ?').run(JSON.stringify(ocrPages.map((p) => ({ page: p.page, text: p.text, w: p.w, h: p.h, words: p.words.length }))), id);
  if (!ocrPages.length) {
    db.prepare("UPDATE pdf_imports SET status = 'failed', error = ? WHERE id = ?").run(fatal ?? states.find((x) => x.error)?.error ?? 'هیچ صفحه‌ای خونده نشد.', id);
    return;
  }

  const lines: { page: number; lines: Line[] }[] = ocrPages.map((p) => ({ page: p.page, lines: pageLines(p.text, p.words, p.w) }));
  const parsed = parsePages(lines, { lessons: allLessons(db).map((l) => l.name), defaultGrade: meta.grade, defaultLesson: meta.lesson });
  const items: ImportItem[] = [];
  for (const q of parsed) {
    let figure: string | null = null;
    const pg = results.get(q.page);
    if (s.figures && pg && pg.words.length) {
      const gap = figureGaps(q, q.page, pg.w, s.dpi * 0.5);
      if (gap) {
        try {
          const png = await renderPage(pdfFile, q.page, { dpi: s.dpi, format: 'png', crop: gap });
          figure = writeBuffer(uploadsDir, 'figures', png, '.png');
        } catch {
          q.warnings.push('بریدن شکل انجام نشد');
        }
      }
    }
    items.push({ page: q.page, grade: q.grade, lesson: q.lesson, text: q.text, statements: q.statements, options: q.options, cols: null, figure, answer: null, explanation: '', srcNum: q.srcNum, warnings: q.warnings });
  }
  const failedPages = states.filter((x) => x.status === 'failed');
  const err = failedPages.length ? `${failedPages.length} صفحه خونده نشد: ` + failedPages.map((x) => x.page).join('، ') : null;
  db.prepare("UPDATE pdf_imports SET status = 'extracted', items = ?, error = ? WHERE id = ?").run(JSON.stringify(items), err, id);
}

