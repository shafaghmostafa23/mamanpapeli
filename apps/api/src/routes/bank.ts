import {publish} from '../storage.ts';
// Question bank: questions, structure, time/points/weights, simulator, Excel and PDF imports.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  COMBO_GRADE,
  DESC_DEFAULT_SECONDS,
  DIFFICULTIES,
  FIGURE_RULES,
  GRADES,
  OPTION_LABELS,
  UNKNOWN_DIFFICULTY,
  apportion,
  en,
  fa,
  normDifficulty,
  isCombinedName,
  lessonKey,
  splitLessonKey,
  type ImportRowError,
  type OptionValue,
  type QuestionInput,
  mergeSnippets,
  normSource,
  normYears,
} from '@mp/shared';
import type { DB } from '../db.ts';
import { j } from '../db.ts';
import { bad, HttpError, makeGuards, notFound, requireArea } from '../core.ts';
import { FormulaError, saveFormula } from '../formula.ts';
import { Q_SELECT, adminQuestionDTO, getSetting, lessonFields, lessonId, lessons, questionDTO, rememberMeta, setSetting, type QuestionRow } from '../repo.ts';
import { receivePdfStream, imageSize, readCapped, writeBuffer, removeUpload, extOf } from '../uploads.ts';
import { readSheet } from '../sheets.ts';
import { createHash } from 'node:crypto';
import { discard, nextImportId, originalUrl, pdfCleaner } from '../ocr/discard.ts';
import {limits} from '../policy.ts';
import {admission} from '../admission.ts';
import { checkRoom, waiting } from '../ocr/queue.ts';
import fs from 'node:fs';
import path from 'node:path';
import { extractPdf, type ExtractedQuestion } from '../pdf.ts';
import type { Config } from '../core.ts';
import { engineOf, getOcrSettings } from '../ocr/config.ts';
import { parsePageList, rememberCrop, type ImportItem, type ImportMeta } from '../ocr/jobs.ts';
import { descriptiveKey, descriptiveKeys, duplicates, suggestChapters } from '../ocr/lessons.ts';
import { pageCount, pageSize, renderPage, PopplerMissing } from '../ocr/poppler.ts';

const optionSchema = z.union([z.string(), z.tuple([z.string(), z.string()])]);
const questionSchema = z.object({
  grade: z.string(),
  lesson: z.string(),
  chapterId: z.number().int().nullish(),
  topicId: z.number().int().nullish(),
  text: z.string(),
  statements: z.array(z.string()).default([]),
  options: z.array(optionSchema),
  cols: z.number().int().nullish(),
  answer: z.number().int().nullable(),
  explanation: z.string().nullish(),
  source: z.string().max(60).nullish(),
  year: z.string().nullish(),
  years: z.array(z.string().max(8)).max(40).optional(),
  difficulty: z.string().nullish(),
  figure: z.string().nullish(),
  kind: z.enum(['mcq', 'desc']).default('mcq'),
  answerText: z.string().max(20000).nullish(),
  seconds: z.number().int().nullish(),
});

/** Splits "۲/۲۰" into a stacked fraction; anything else stays text. */
const normOption = (o: OptionValue): OptionValue => {
  if (Array.isArray(o)) return [o[0].trim(), o[1].trim()];
  const m = /^\s*([^\s/]{1,4})\s*\/\s*([^\s/]{1,4})\s*$/.exec(o);
  return m ? [m[1]!, m[2]!] : o.trim();
};

function validateQuestion(db: DB, b: z.infer<typeof questionSchema>) {
  if (!(GRADES as readonly string[]).includes(b.grade)) throw bad('مقطع معتبر نیست.');
  const lid = lessonId(db, b.lesson);
  if (!lid) throw bad('درس معتبر نیست.');
  if (!b.text.trim()) throw bad('متن سؤال رو بنویس.');
  if (b.kind === 'desc') {
    if (!b.answerText?.trim()) throw bad('پاسخ تشریحی سؤال رو بنویس؛ دانش‌آموز جوابش رو با این مقایسه می‌کنه.');
    if (b.seconds == null || b.seconds < 30 || b.seconds > 3600) throw bad('زمان حل سؤال تشریحی باید بین ۳۰ ثانیه و ۶۰ دقیقه باشه.');
  } else {
    if (b.options.length !== 4 || b.options.some((o) => (Array.isArray(o) ? !o[0] || !o[1] : !o.trim()))) throw bad('هر چهار گزینه رو پر کن.');
    if (b.answer == null || b.answer < 0 || b.answer > 3) throw bad('پاسخ صحیح رو با زدن روی شماره‌ی گزینه مشخص کن.');
  }
  if (b.chapterId) {
    const c = db.prepare('SELECT 1 FROM chapters WHERE id = ? AND grade = ? AND lesson_id = ?').get(b.chapterId, b.grade, lid);
    if (!c) throw bad('فصل زیر این درس و مقطع نیست.');
  }
  if (b.topicId) {
    if (!b.chapterId) throw bad('موضوع بدون فصل');
    if (!db.prepare('SELECT 1 FROM topics WHERE id = ? AND chapter_id = ?').get(b.topicId, b.chapterId)) throw bad('موضوع زیر این فصل نیست.');
  }
  if (b.difficulty && !normDifficulty(b.difficulty)) throw bad('سطح دشواری معتبر نیست.');
  return lid;
}

/** Stored form of the kind-specific columns. Descriptive questions keep answer = 1 so «user === answer» means «solved». */
const kindCols = (q: Pick<QuestionInput, 'kind' | 'options' | 'answer' | 'answerText' | 'seconds'>) =>
  q.kind === 'desc'
    ? { kind: 'desc', options: '[]', answer: 1, answerText: q.answerText?.trim() || null, seconds: q.seconds ?? DESC_DEFAULT_SECONDS }
    : { kind: 'mcq', options: JSON.stringify(q.options.map(normOption)), answer: q.answer, answerText: null, seconds: null };

/** a question's years from the new list, or the old single year */
const yearsIn = (q: { years?: string[] | null; year?: string | null }) => normYears(q.years?.length ? q.years : q.year ? q.year.split(/[،,\s]+/) : []);

export function insertQuestion(db: DB, q: QuestionInput & { lessonId: number; pdfImport?: number | null; createdBy?: number | null }) {
  const k = kindCols(q);
  const ys = yearsIn(q);
  rememberMeta(db, q.source, ys);
  return Number(
    db
      .prepare(
        `INSERT INTO questions(grade, lesson_id, chapter_id, topic_id, text, statements, options, cols, answer, explanation, figure, source, year, years, difficulty, pdf_import, created_by, kind, answer_text, seconds, fields)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        q.grade, q.lessonId, q.chapterId ?? null, q.topicId ?? null, q.text.trim(), JSON.stringify((q.statements ?? []).map((s) => s.trim()).filter(Boolean)),
        k.options, q.cols ?? null, k.answer, q.explanation?.trim() || null, q.figure ?? null,
        normSource(q.source), ys[0] ?? null, JSON.stringify(ys), normDifficulty(q.difficulty) ?? null, q.pdfImport ?? null, q.createdBy ?? null,
        k.kind, k.answerText, k.seconds, JSON.stringify([...new Set((q.fields ?? []).map((f) => f.trim()).filter(Boolean))]),
      ).lastInsertRowid,
  );
}

export function structureTree(db: DB) {
  const rows = db
    .prepare(
      `SELECT c.id cid, c.grade, l.name lesson, c.name cname, t.id tid, t.name tname,
        (SELECT COUNT(*) FROM questions q WHERE q.chapter_id = c.id) cq,
        (SELECT COUNT(*) FROM questions q WHERE q.topic_id = t.id) tq
       FROM chapters c JOIN lessons l ON l.id = c.lesson_id LEFT JOIN topics t ON t.chapter_id = c.id
       ORDER BY l.sort, c.sort, c.id, t.sort, t.id`,
    )
    .all() as { cid: number; grade: string; lesson: string; cname: string; tid: number | null; tname: string | null; cq: number; tq: number }[];
  const counts = db
    .prepare('SELECT q.grade, l.name lesson, COUNT(*) n FROM questions q JOIN lessons l ON l.id = q.lesson_id GROUP BY q.grade, l.name')
    .all() as { grade: string; lesson: string; n: number }[];
  const map = new Map<string, { grade: string; lesson: string; questions: number; chapters: { id: number; name: string; questions: number; topics: { id: number; name: string; questions: number }[] }[] }>();
  for (const g of GRADES)
    for (const l of lessons(db))
      map.set(g + '|' + l.name, { grade: g, lesson: l.name, questions: counts.find((c) => c.grade === g && c.lesson === l.name)?.n ?? 0, chapters: [] });
  for (const r of rows) {
    const node = map.get(r.grade + '|' + r.lesson);
    if (!node) continue;
    let ch = node.chapters.find((c) => c.id === r.cid);
    if (!ch) node.chapters.push((ch = { id: r.cid, name: r.cname, questions: r.cq, topics: [] }));
    if (r.tid) ch.topics.push({ id: r.tid, name: r.tname!, questions: r.tq });
  }
  return [...map.values()];
}

function ensureChapter(db: DB, grade: string, lid: number, name: string) {
  const c = db.prepare('SELECT id FROM chapters WHERE grade = ? AND lesson_id = ? AND name = ?').get(grade, lid, name) as { id: number } | undefined;
  if (c) return c.id;
  const sort = (db.prepare('SELECT COALESCE(MAX(sort),0)+1 s FROM chapters WHERE grade = ? AND lesson_id = ?').get(grade, lid) as { s: number }).s;
  return Number(db.prepare('INSERT INTO chapters(grade, lesson_id, name, sort) VALUES (?,?,?,?)').run(grade, lid, name, sort).lastInsertRowid);
}
function ensureTopic(db: DB, cid: number, name: string) {
  const t = db.prepare('SELECT id FROM topics WHERE chapter_id = ? AND name = ?').get(cid, name) as { id: number } | undefined;
  if (t) return t.id;
  const sort = (db.prepare('SELECT COALESCE(MAX(sort),0)+1 s FROM topics WHERE chapter_id = ?').get(cid) as { s: number }).s;
  return Number(db.prepare('INSERT INTO topics(chapter_id, name, sort) VALUES (?,?,?)').run(cid, name, sort).lastInsertRowid);
}

/** «ب»، «۲»، «گزینه ۲»، «(د)»، «۳)»، «گزینه‌ی ج صحیح است» → 0–3; anything else → -1 */
export const answerIndex = (v: string): number => {
  const s = en(String(v ?? '')).replace(/[\u200c\u200f\u200e]/g, ' ').replace(/گزینه(?:\s*ی)?|پاسخ(?:\s*صحیح)?|جواب|کلید|صحیح|درست|است|[()«»\[\]{}:：.\-–_*"'،,]/g, ' ').trim();
  const t = s.split(/\s+/)[0] ?? '';
  const li = (OPTION_LABELS as readonly string[]).indexOf(t);
  if (li >= 0) return li;
  return /^[1-4]$/.test(t) ? Number(t) - 1 : -1;
};
/** the correct option named on the first line of an explanation: «گزینه ۲ صحیح است»، «پاسخ: گزینه (ب)» */
const answerInText = (exp: string): number => {
  const first = en(exp.split('\n')[0] ?? '').replace(/[\u200c*]/g, ' ');
  const m = first.match(/^\s*(?:پاسخ\s*(?:صحیح)?\s*[:：]?\s*)?گزینه(?:\s*ی)?\s*[«(\[]?\s*([1-4]|الف|ب|ج|د)\s*[»)\]]?\s*(?:صحیح|درست|است|$|[.،:])/);
  return m ? answerIndex(m[1]!) : -1;
};

// ---------- Excel import validation (matches the column guides in the admin) ----------
export function validateQuestionRows(db: DB, rows: string[][]) {
  const head = rows[0]?.[0] === 'مقطع';
  const body = head ? rows.slice(1) : rows;
  const off = head ? 2 : 1;
  const ok: (QuestionInput & { lessonId: number })[] = [];
  const errors: ImportRowError[] = [];
  body.forEach((c, i) => {
    const row = i + off;
    const err = (field: string, message: string) => errors.push({ row, field, message });
    const [g, l, ch, tp, t] = c;
    if (!g || !(GRADES as readonly string[]).includes(g)) return err('مقطع', 'مقطع «' + (g || 'خالی') + '» معتبر نیست');
    if (!l) return err('درس', 'درس خالیه');
    const lid = lessonId(db, l);
    if (!lid) return err('درس', 'درس «' + l + '» در ساختار نیست');
    let cid: number | null = null;
    let tid: number | null = null;
    if (ch) {
      const C = db.prepare('SELECT id FROM chapters WHERE grade = ? AND lesson_id = ? AND name = ?').get(g, lid, ch) as { id: number } | undefined;
      if (!C) return err('فصل', 'فصل «' + ch + '» زیر «' + g + ' · ' + l + '» نیست');
      cid = C.id;
    }
    if (tp && !ch) return err('موضوع', 'موضوع بدون فصل');
    if (tp) {
      const T = db.prepare('SELECT id FROM topics WHERE chapter_id = ? AND name = ?').get(cid, tp) as { id: number } | undefined;
      if (!T) return err('موضوع', 'موضوع «' + tp + '» زیر فصل «' + ch + '» نیست');
      tid = T.id;
    }
    if (!t) return err('متن سؤال', 'متن سؤال خالیه');
    const o = c.slice(5, 9);
    if (o.length < 4 || o.some((x) => !x)) return err('گزینه‌ها', 'هر چهار گزینه لازمه');
    const k = answerIndex(c[9] ?? '');
    if (!(k >= 0 && k <= 3)) return err('پاسخ صحیح', 'پاسخ صحیح باید الف، ب، ج یا د باشه');
    ok.push({ grade: g, lesson: l, lessonId: lid, chapterId: cid, topicId: tid, text: t, options: o, answer: k, explanation: c[10] || null });
  });
  return { ok, errors };
}

export interface StructureRow {
  fields: string[];
  grade: string;
  lesson: string;
  chapter: string;
  topic: string | null;
}
const STRUCT_COLS: Record<string, keyof StructureRow> = { رشته: 'fields', 'رشته‌ها': 'fields', مقطع: 'grade', پایه: 'grade', درس: 'lesson', فصل: 'chapter', موضوع: 'topic', مبحث: 'topic', 'زیرموضوع': 'topic' };

/**
 * Structure sheet: [رشته,] مقطع, درس, فصل, [موضوع]. Columns are found by their header, so «رشته»
 * is optional and can be anywhere; without a header the order is مقطع, درس, فصل, موضوع.
 * «رشته» may list several fields separated by «،» or «,»; empty = every field.
 */
export function validateStructureRows(db: DB, rows: string[][]) {
  const norm = (h: string) => h.replace(/[\s‌]+/g, ' ').trim().replace('رشته ها', 'رشته‌ها');
  const header = (rows[0] ?? []).map((h) => STRUCT_COLS[norm(String(h ?? ''))] ?? null);
  const hasHead = header.filter(Boolean).length >= 2;
  const idx: Partial<Record<keyof StructureRow, number>> = {};
  if (hasHead) header.forEach((k, i) => k && idx[k] == null && (idx[k] = i));
  else Object.assign(idx, { grade: 0, lesson: 1, chapter: 2, topic: 3 });
  const body = hasHead ? rows.slice(1) : rows;
  const off = hasHead ? 2 : 1;
  const ok: StructureRow[] = [];
  const errors: ImportRowError[] = [];
  let combined = 0;
  const cell = (c: string[], k: keyof StructureRow) => (idx[k] != null ? String(c[idx[k]!] ?? '').trim() : '');
  body.forEach((c, i) => {
    const row = i + off;
    if (!c.some((x) => String(x ?? '').trim())) return; // empty line
    const g = cell(c, 'grade');
    const l = cell(c, 'lesson');
    const ch = cell(c, 'chapter');
    if (!g || !(GRADES as readonly string[]).includes(g)) return void errors.push({ row, field: 'مقطع', message: 'مقطع «' + (g || 'خالی') + '» معتبر نیست (دهم، یازدهم یا دوازدهم)' });
    if (!l) return void errors.push({ row, field: 'درس', message: 'درس خالیه' });
    if (l.length > 40) return void errors.push({ row, field: 'درس', message: 'اسم درس طولانیه' });
    if (!ch) return void errors.push({ row, field: 'فصل', message: 'فصل اجباریه' });
    // «ترکیبی» is built by the app from the chapters' topics: skip it here
    if (isCombinedName(ch)) return void combined++;
    const fields = cell(c, 'fields').split(/[،,]/).map((x) => x.trim()).filter(Boolean);
    if (fields.some((f) => f.length > 30)) return void errors.push({ row, field: 'رشته', message: 'اسم رشته طولانیه' });
    const tp = cell(c, 'topic');
    if (tp && isCombinedName(tp)) combined++;
    ok.push({ fields, grade: g, lesson: l, chapter: ch, topic: tp && !isCombinedName(tp) ? tp : null });
  });
  return { ok, errors, combined, hasFields: idx.fields != null, newLessons: [...new Set(ok.map((x) => x.lesson))].filter((l) => !lessonId(db, l)) };
}

/** Sorts siblings: the ones named in `order` first (in that order), then the rest as they were. */
function resort(db: DB, table: 'lessons' | 'chapters' | 'topics', where: string, args: unknown[], order: number[]) {
  const rows = (db.prepare(`SELECT id FROM ${table} ${where} ORDER BY sort, id`).all(...args) as { id: number }[]).map((r) => r.id);
  const seq = [...order.filter((id) => rows.includes(id)), ...rows.filter((id) => !order.includes(id))];
  const up = db.prepare(`UPDATE ${table} SET sort = ? WHERE id = ?`);
  seq.forEach((id, i) => up.run(i + 1, id));
}

/**
 * Applies a structure sheet. Lessons, chapters and topics are created when missing and put in the
 * sheet's order. `field` (one-field upload): the sheet's lessons are added to that field. Whole-
 * structure upload with a «رشته» column: each lesson's fields become exactly what the sheet says
 * (empty = every field) and unknown fields are added to the field list.
 */
export function applyStructure(db: DB, rows: StructureRow[], o: { field?: string | null; hasFields?: boolean }) {
  const tax = getSetting(db, 'taxonomy');
  const newFields = o.field ? [o.field] : o.hasFields ? [...new Set(rows.flatMap((r) => r.fields))] : [];
  const fieldsList = [...tax.fields, ...newFields.filter((f) => !tax.fields.includes(f))];
  if (fieldsList.length !== tax.fields.length) setSetting(db, 'taxonomy', { ...tax, fields: fieldsList });
  const lessonOrder: number[] = [];
  const chapterOrder = new Map<string, number[]>();
  const topicOrder = new Map<number, number[]>();
  const lessonFieldsInSheet = new Map<number, Set<string>>();
  for (const x of rows) {
    let lid = lessonId(db, x.lesson);
    const isNew = !lid;
    if (!lid) lid = Number(db.prepare('INSERT INTO lessons(name, sort, fields) VALUES (?, (SELECT COALESCE(MAX(sort),0)+1 FROM lessons), ?)').run(x.lesson, '[]').lastInsertRowid);
    if (!lessonOrder.includes(lid)) lessonOrder.push(lid);
    if (o.field) {
      // a lesson open to every field stays that way; otherwise it gains this field
      const cur = j<string[]>((db.prepare('SELECT fields FROM lessons WHERE id = ?').get(lid) as { fields: string }).fields, []);
      if (isNew || cur.length) db.prepare('UPDATE lessons SET fields = ? WHERE id = ?').run(JSON.stringify([...new Set([...cur, o.field])]), lid);
    } else if (o.hasFields) {
      const set = lessonFieldsInSheet.get(lid) ?? new Set<string>();
      x.fields.forEach((f) => set.add(f));
      lessonFieldsInSheet.set(lid, set);
    }
    const cid = ensureChapter(db, x.grade, lid, x.chapter);
    const ck = x.grade + '|' + lid;
    const co = chapterOrder.get(ck) ?? [];
    if (!co.includes(cid)) co.push(cid);
    chapterOrder.set(ck, co);
    if (x.topic) {
      const tid = ensureTopic(db, cid, x.topic);
      const to = topicOrder.get(cid) ?? [];
      if (!to.includes(tid)) to.push(tid);
      topicOrder.set(cid, to);
    }
  }
  for (const [lid, set] of lessonFieldsInSheet) db.prepare('UPDATE lessons SET fields = ? WHERE id = ?').run(JSON.stringify([...set]), lid);
  if (!o.field) resort(db, 'lessons', '', [], lessonOrder);
  for (const [k, order] of chapterOrder) {
    const [grade, lid] = k.split('|');
    resort(db, 'chapters', 'WHERE grade = ? AND lesson_id = ?', [grade, Number(lid)], order);
  }
  for (const [cid, order] of topicOrder) resort(db, 'topics', 'WHERE chapter_id = ?', [cid], order);
  return { lessons: lessonOrder.length, chapters: [...chapterOrder.values()].reduce((a, x) => a + x.length, 0), topics: [...topicOrder.values()].reduce((a, x) => a + x.length, 0) };
}

/** Descriptive sheet: «شماره، سؤال، جواب» (columns found by header; without one, in that order). */
export function readDescRows(rows: string[][]) {
  const norm = (h: string) => String(h ?? '').replace(/[\s‌]+/g, ' ').trim();
  const head = (rows[0] ?? []).map(norm);
  const find = (re: RegExp) => head.findIndex((h) => re.test(h));
  let iNum = find(/^(شماره|ردیف|#)/);
  let iQ = find(/(سؤال|سوال|متن)/);
  let iA = find(/(جواب|پاسخ)/);
  const hasHead = iQ >= 0 && iA >= 0;
  if (!hasHead) [iNum, iQ, iA] = [0, 1, 2];
  const items: { num: number | null; text: string; answer: string }[] = [];
  const errors: ImportRowError[] = [];
  const seenNum = new Set<number>();
  (hasHead ? rows.slice(1) : rows).forEach((c, i) => {
    const row = i + (hasHead ? 2 : 1);
    const text = String(c[iQ] ?? '').trim();
    const answer = String(c[iA] ?? '').trim();
    if (!text && !answer) return; // empty line
    const n = iNum >= 0 ? parseInt(en(String(c[iNum] ?? ''))) : NaN;
    const num = Number.isFinite(n) ? n : null;
    if (!text) return void errors.push({ row, field: 'سؤال', message: 'متن سؤال خالیه' });
    if (!answer) return void errors.push({ row, field: 'جواب', message: 'جواب خالیه' });
    if (text.length > 5000 || answer.length > 5000) return void errors.push({ row, field: 'سؤال', message: 'متن خیلی طولانیه' });
    if (num != null && seenNum.has(num)) return void errors.push({ row, field: 'شماره', message: 'شماره‌ی ' + fa(num) + ' تکراریه' });
    if (num != null) seenNum.add(num);
    items.push({ num, text, answer });
  });
  return { items, errors };
}

// Published media stays immutable. Reclaim only after an independent reference audit.
export function deleteQuestions(db: DB, uploadsDir: string, ids: number[]) {
  const uniq = [...new Set(ids)];
  let examsRemoved = 0;
  let deleted = 0;
  db.transaction(() => {
    for (let i = 0; i < uniq.length; i += 400) {
      const part = uniq.slice(i, i + 400);
      const ph = part.map(() => '?').join(',');
      examsRemoved += db.prepare(`DELETE FROM exams WHERE status != 'finished' AND id IN (SELECT exam_id FROM exam_items WHERE question_id IN (${ph}))`).run(...part).changes as number;
      db.prepare(`DELETE FROM exam_items WHERE question_id IN (${ph})`).run(...part);
      deleted += db.prepare(`DELETE FROM questions WHERE id IN (${ph})`).run(...part).changes as number;
    }
  })();
  return { deleted, examsRemoved };
}

export default async function bankRoutes(app: FastifyInstance, { db, uploadsDir, cfg }: { db: DB; uploadsDir: string; cfg: Config }) {
  const charge=admission();
  const { staff } = makeGuards(db);
  app.addHook('preHandler', staff);
  const view = (req: { staff?: unknown }) => requireArea((req as { staff: never }).staff, 'bank', 'view');
  const full = (req: { staff?: unknown }) => requireArea((req as { staff: never }).staff, 'bank', 'full');

  // ---------- formulas ----------
  /** LaTeX (\\ce{…} for chemistry) → stored SVG picture and its token */
  app.post('/formula/render', async (req) => {
    full(req);
    const b = z.object({ tex: z.string().max(2000) }).parse(req.body);
    try {
      const saved=saveFormula(uploadsDir,b.tex);
      await publish(db,uploadsDir,saved.path);
      return saved;
    } catch (e) {
      if (e instanceof FormulaError) throw bad(e.message);
      throw e;
    }
  });
  app.get('/formula/snippets', async (req) => {
    view(req);
    return { custom: getSetting(db, 'formulaSnippets'), all: mergeSnippets(getSetting(db, 'formulaSnippets')) };
  });
  app.put('/formula/snippets', async (req) => {
    full(req);
    const snip = z.array(z.object({ label: z.string().max(40).optional(), tex: z.string().min(1).max(500) })).max(200);
    const b = z.object({ math: snip.optional(), physics: snip.optional(), chemistry: snip.optional(), custom: snip.optional() }).parse(req.body);
    setSetting(db, 'formulaSnippets', b);
    return { custom: b, all: mergeSnippets(b) };
  });

  // ---------- questions ----------
  const filterSchema = z.object({
    grade: z.string().optional(), lesson: z.string().optional(), chapter: z.string().optional(), src: z.string().optional(),
    year: z.string().optional(), diff: z.string().optional(), days: z.string().optional(), from: z.string().optional(), to: z.string().optional(),
    questionId: z.string().trim().transform(v => v.replace(/^#\s*/, '').replace(/[۰-۹٠-٩]/g, d => String(d.charCodeAt(0) & 15)))
      .pipe(z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().positive().safe())).optional(),
    q: z.string().optional(), kind: z.enum(['mcq', 'desc']).optional(), pdfImport: z.coerce.number().int().optional(),
  });
  /** WHERE clause for the bank list (also used by «delete everything this filter shows»). */
  const questionFilter = (q: z.infer<typeof filterSchema>) => {
    const list = (s?: string) => (s ? s.split(',').filter(Boolean) : []);
    const where: string[] = [];
    const args: unknown[] = [];
    const inList = (col: string, vals: string[]) => {
      if (!vals.length) return;
      where.push(`${col} IN (${vals.map(() => '?').join(',')})`);
      args.push(...vals);
    };
    inList('q.grade', list(q.grade));
    inList('l.name', list(q.lesson));
    inList('c.name', list(q.chapter));
    inList('q.source', list(q.src));
    const ys = normYears(list(q.year));
    if (ys.length) {
      where.push(`EXISTS (SELECT 1 FROM json_each(q.years) y WHERE y.value IN (${ys.map(() => '?').join(',')}))`);
      args.push(...ys);
    }
    if (q.kind) {
      where.push('q.kind = ?');
      args.push(q.kind);
    }
    const diffs = list(q.diff);
    if (diffs.length) {
      const known = diffs.filter((d) => d !== UNKNOWN_DIFFICULTY);
      const parts = known.length ? [`q.difficulty IN (${known.map(() => '?').join(',')})`] : [];
      args.push(...known);
      if (diffs.includes(UNKNOWN_DIFFICULTY)) parts.push('q.difficulty IS NULL');
      where.push('(' + parts.join(' OR ') + ')');
    }
    if (q.days) {
      where.push(`q.created_at >= ?`);
      args.push(new Date(Date.now() - (Number(q.days) + 1) * 864e5).toISOString());
    }
    if (q.from && q.to) {
      where.push('q.created_at >= ? AND q.created_at < ?');
      args.push(q.from, q.to);
    }
    if (q.questionId != null) {
      where.push('q.id = ?');
      args.push(q.questionId);
    }
    if (q.q) {
      where.push('q.text LIKE ?');
      args.push('%' + q.q + '%');
    }
    if (q.pdfImport) {
      where.push('q.pdf_import = ?');
      args.push(q.pdfImport);
    }
    return { where: where.length ? 'WHERE ' + where.join(' AND ') : '', args };
  };

  app.get('/questions', async (req) => {
    charge('bank:'+req.staff!.id,120);
    view(req);
    const q = filterSchema.extend({ order: z.enum(['asc', 'desc']).default('desc'), limit: z.coerce.number().int().min(1).max(200).default(15), offset: z.coerce.number().int().nonnegative().default(0) }).parse(req.query);
    const list = (s?: string) => (s ? s.split(',').filter(Boolean) : []);
    const { where: w, args } = questionFilter(q);
    const total = !w ? (db.prepare("SELECT COUNT(*) n FROM questions").get() as { n: number }).n : (db.prepare(`SELECT COUNT(*) n FROM questions q JOIN lessons l ON l.id = q.lesson_id LEFT JOIN chapters c ON c.id = q.chapter_id ${w}`).get(...args) as { n: number }).n;
    const rows = db
      .prepare(`${Q_SELECT.replace('SELECT q.*', 'SELECT q.*, (SELECT COUNT(*) FROM exam_items ei WHERE ei.question_id = q.id) usage')} ${w} ORDER BY q.id ${q.order === 'asc' ? 'ASC' : 'DESC'} LIMIT ? OFFSET ?`)
      .all(...args, q.limit, q.offset) as QuestionRow[];
    const chapters = (db.prepare(`SELECT DISTINCT c.name FROM chapters c JOIN lessons l ON l.id = c.lesson_id ${list(q.grade).length || list(q.lesson).length ? 'WHERE ' + [list(q.grade).length ? `c.grade IN (${list(q.grade).map(() => '?').join(',')})` : '', list(q.lesson).length ? `l.name IN (${list(q.lesson).map(() => '?').join(',')})` : ''].filter(Boolean).join(' AND ') : ''}`).all(...list(q.grade), ...list(q.lesson)) as { name: string }[]).map((r) => r.name);
    const sources = (db.prepare("SELECT DISTINCT source FROM questions WHERE source IS NOT NULL AND source != '' ORDER BY source").all() as { source: string }[]).map((r) => r.source);
    return { total, items: rows.map(adminQuestionDTO), chapters, sources, bankTotal: (db.prepare('SELECT COUNT(*) n FROM questions').get() as { n: number }).n };
  });

  app.post('/questions', async (req) => {
    full(req);
    const b = questionSchema.parse(req.body);
    const lid = validateQuestion(db, b);
    const id = insertQuestion(db, { ...b, answer: b.answer ?? 1, lessonId: lid, createdBy: req.staff!.id });
    return adminQuestionDTO(db.prepare(`${Q_SELECT} WHERE q.id = ?`).get(id) as QuestionRow);
  });
  app.put('/questions/:id', async (req) => {
    full(req);
    const id = Number((req.params as { id: string }).id);
    const b = questionSchema.parse(req.body);
    const lid = validateQuestion(db, b);
    const old = db.prepare('SELECT figure FROM questions WHERE id = ?').get(id) as { figure: string | null } | undefined;
    if (!old) throw notFound('سؤال پیدا نشد.');
    const k = kindCols({ ...b, answer: b.answer ?? 1 });
    db.prepare(
      `UPDATE questions SET grade=?, lesson_id=?, chapter_id=?, topic_id=?, text=?, statements=?, options=?, cols=?, answer=?, explanation=?, figure=?, source=?, year=?, difficulty=?, kind=?, answer_text=?, seconds=?, years=? WHERE id=?`,
    ).run(b.grade, lid, b.chapterId ?? null, b.topicId ?? null, b.text.trim(), JSON.stringify(b.statements.filter(Boolean)), k.options, b.cols ?? null, k.answer, b.explanation?.trim() || null, b.figure ?? null, normSource(b.source), yearsIn(b)[0] ?? null, normDifficulty(b.difficulty), k.kind, k.answerText, k.seconds, JSON.stringify(yearsIn(b)), id);
    rememberMeta(db, b.source, yearsIn(b));
    return adminQuestionDTO(db.prepare(`${Q_SELECT} WHERE q.id = ?`).get(id) as QuestionRow);
  });
  /** Deletes questions for good (rows and their pictures). See deleteQuestions for exams that used them. */
  app.delete('/questions/:id', async (req) => {
    full(req);
    const id = Number((req.params as { id: string }).id);
    if (!db.prepare('SELECT 1 FROM questions WHERE id = ?').get(id)) throw notFound('سؤال پیدا نشد.');
    return { ok: true, ...deleteQuestions(db, uploadsDir, [id]) };
  });
  /** Bulk delete: chosen ids, or everything the given filter shows (all: true). */
  app.post('/questions/delete', async (req) => {
    full(req);
    const b = z.object({ ids: z.array(z.number().int()).max(5000).optional(), all: z.boolean().optional(), filter: filterSchema.optional(), expect: z.number().int().optional() }).parse(req.body);
    let ids: number[];
    if (b.all) {
      const { where, args } = questionFilter(b.filter ?? {});
      ids = (db.prepare(`SELECT q.id FROM questions q JOIN lessons l ON l.id = q.lesson_id LEFT JOIN chapters c ON c.id = q.chapter_id ${where}`).all(...args) as { id: number }[]).map((r) => r.id);
      // the admin confirmed a number: refuse if the filter now matches something else
      if (b.expect != null && b.expect !== ids.length) throw bad(`تعداد سؤال‌های این فیلتر عوض شده (${fa(ids.length)}). صفحه رو تازه کن و دوباره امتحان کن.`);
    } else ids = b.ids ?? [];
    if (!ids.length) throw bad('سؤالی انتخاب نشده.');
    return { ok: true, ...deleteQuestions(db, uploadsDir, ids) };
  });

  /** Source and / or years of many questions at once (selected ids, or everything a filter shows). */
  app.post('/questions/meta', async (req) => {
    full(req);
    const b = z
      .object({
        ids: z.array(z.number().int()).max(5000).optional(), all: z.boolean().optional(), filter: filterSchema.optional(), expect: z.number().int().optional(),
        // undefined = keep; '' / [] = clear
        source: z.string().max(60).nullable().optional(), years: z.array(z.string().max(8)).max(40).optional(),
      })
      .parse(req.body);
    if (b.source === undefined && b.years === undefined) throw bad('منبع یا سال رو مشخص کن.');
    let ids: number[];
    if (b.all) {
      const { where, args } = questionFilter(b.filter ?? {});
      ids = (db.prepare(`SELECT q.id FROM questions q JOIN lessons l ON l.id = q.lesson_id LEFT JOIN chapters c ON c.id = q.chapter_id ${where}`).all(...args) as { id: number }[]).map((r) => r.id);
      if (b.expect != null && b.expect !== ids.length) throw bad(`تعداد سؤال‌های این فیلتر عوض شده (${fa(ids.length)}). صفحه رو تازه کن و دوباره امتحان کن.`);
    } else ids = b.ids ?? [];
    if (!ids.length) throw bad('سؤالی انتخاب نشده.');
    const ys = b.years === undefined ? undefined : normYears(b.years);
    db.transaction(() => {
      const setSrc = db.prepare('UPDATE questions SET source = ? WHERE id = ?');
      const setYrs = db.prepare('UPDATE questions SET years = ?, year = ? WHERE id = ?');
      for (const id of ids) {
        if (b.source !== undefined) setSrc.run(normSource(b.source), id);
        if (ys) setYrs.run(JSON.stringify(ys), ys[0] ?? null, id);
      }
      rememberMeta(db, b.source, ys);
    })();
    return { ok: true, changed: ids.length };
  });

  /** Figure upload: PNG/JPG/WebP/SVG, width 600–1200px, ratio ≤ 2:1, ≤ 800KB. */
  // ---------- cutting a PDF picture again ----------
  const cropSource = (p: string) => {
    const r = db.prepare('SELECT c.*, i.path pdf FROM pdf_crops c JOIN pdf_imports i ON i.id = c.import_id WHERE c.path = ?').get(p) as
      | { import_id: number; page: number; x: number; y: number; x2: number; y2: number; pdf: string }
      | undefined;
    if (!r) return null;
    const pdf = path.resolve(uploadsDir, r.pdf);
    return fs.existsSync(pdf) ? { ...r, pdf } : null;
  };
  /** the area around a picture on its PDF page, to draw a new box on */
  app.get('/crops/context', async (req) => {
    full(req);
    const p = String((req.query as { path?: string }).path ?? '');
    const src = cropSource(p);
    if (!src) throw notFound('این تصویر از PDF نیست یا فایل PDFش دیگه نیست.');
    const size = await pageSize(src.pdf, src.page);
    const bw = src.x2 - src.x, bh = src.y2 - src.y;
    const padX = Math.max(60, bw * 0.6), padY = Math.max(36, bh * 0.8);
    const ctx = { x: Math.max(0, src.x - padX), y: Math.max(0, src.y - padY), x2: Math.min(size.w, src.x2 + padX), y2: Math.min(size.h, src.y2 + padY) };
    const dpi = 170, k = dpi / 72;
    const png = await renderPage(src.pdf, src.page, { dpi, format: 'png', crop: { x: ctx.x * k, y: ctx.y * k, w: (ctx.x2 - ctx.x) * k, h: (ctx.y2 - ctx.y) * k } });
    return { image: 'data:image/png;base64,' + png.toString('base64'), ctx, box: { x: src.x, y: src.y, x2: src.x2, y2: src.y2 }, page: { w: size.w, h: size.h } };
  });
  /** cuts the picture again with a new box (PDF points), at full quality */
  app.post('/crops/recut', async (req) => {
    full(req);
    const b = z.object({ path: z.string(), box: z.object({ x: z.number(), y: z.number(), x2: z.number(), y2: z.number() }) }).parse(req.body);
    const src = cropSource(b.path);
    if (!src) throw notFound('این تصویر از PDF نیست یا فایل PDFش دیگه نیست.');
    const size = await pageSize(src.pdf, src.page);
    const box = { x: Math.max(0, Math.min(b.box.x, b.box.x2)), y: Math.max(0, Math.min(b.box.y, b.box.y2)), x2: Math.min(size.w, Math.max(b.box.x, b.box.x2)), y2: Math.min(size.h, Math.max(b.box.y, b.box.y2)) };
    if (box.x2 - box.x < 2 || box.y2 - box.y < 2) throw bad('کادر خیلی کوچیکه.');
    const k = 220 / 72;
    const png = await renderPage(src.pdf, src.page, { dpi: 220, format: 'png', crop: { x: box.x * k, y: box.y * k, w: (box.x2 - box.x) * k, h: (box.y2 - box.y) * k } });
    if (!db.prepare('SELECT 1 FROM pdf_imports WHERE id=?').get(src.import_id)) throw notFound();
    const np = writeBuffer(uploadsDir, 'figures', png, '.png');
    await publish(db,uploadsDir,np);
    rememberCrop(db, np, src.import_id, src.page, box);
    return { path: np, url: '/uploads/' + np, box };
  });
  /** a picture cut in the browser (pictures with no PDF behind them can only be made smaller) */
  app.post('/crops/upload', async (req) => {
    full(req);
    const f = await req.file();
    if (!f || f.mimetype !== 'image/png') throw bad('فقط PNG.');
    const buf = await readCapped(f, 3 * 1048576, 'حجم تصویر زیاده.');
    if (!imageSize(buf)) throw bad('تصویر خونده نشد.');
    const p = writeBuffer(uploadsDir, 'figures', buf, '.png');
    await publish(db,uploadsDir,p);
    return { path: p, url: '/uploads/' + p };
  });

  app.post('/figures', async (req) => {
    full(req);
    const f = await req.file();
    if (!f) throw bad('فایلی نفرستادی.');
    if (!FIGURE_RULES.types.includes(f.mimetype)) throw bad('فرمت شکل باید PNG، JPG، WebP یا SVG باشه.');
    const buf = await readCapped(f, FIGURE_RULES.maxKB * 1024, 'حجم شکل بیشتر از ۸۰۰ کیلوبایته.');
    if (f.mimetype !== 'image/svg+xml') {
      const d = imageSize(buf);
      if (!d) throw bad('ابعاد شکل خونده نشد.');
      if (d.w < FIGURE_RULES.minWidth) throw bad('عرض شکل حداقل ۶۰۰ پیکسل باشه (الان ' + fa(d.w) + ').');
      if (d.w > FIGURE_RULES.maxWidth) throw bad('عرض شکل حداکثر ۱۲۰۰ پیکسل باشه (الان ' + fa(d.w) + ').');
      if (d.w / d.h > FIGURE_RULES.maxRatio + 0.05) throw bad('شکل خیلی پهنه؛ نسبت حداکثر ۲ به ۱.');
    }
    const p = writeBuffer(uploadsDir, 'figures', buf, extOf(f));
    await publish(db,uploadsDir,p);
    return { path: p, url: '/uploads/' + p };
  });

  // ---------- structure ----------
  app.get('/structure', async (req) => {
    view(req);
    return {
      lessons: lessons(db).map((l) => l.name),
      lessonFields: Object.fromEntries(lessons(db).map((l) => [l.name, lessonFields(l)])),
      taxonomy: getSetting(db, 'taxonomy'),
      tree: structureTree(db),
      meta: { sources: getSetting(db, 'questionSources'), years: getSetting(db, 'questionYears') },
    };
  });
  /** «منبع» and «سال» choices offered for questions (and to students when they build an exam). */
  app.put('/structure/meta', async (req) => {
    full(req);
    const b = z.object({ sources: z.array(z.string().max(60)).max(80), years: z.array(z.string().max(8)).max(80) }).parse(req.body);
    const sources = [...new Set(b.sources.map(normSource).filter((x): x is string => !!x))];
    const years = normYears(b.years);
    setSetting(db, 'questionSources', sources);
    setSetting(db, 'questionYears', years);
    return { sources, years };
  });
  /** Fields (رشته), active grades and the «فارغ‌التحصیل» option used by sign-up and the builder. */
  app.put('/structure/taxonomy', async (req) => {
    full(req);
    const b = z.object({ fields: z.array(z.string().max(30)).max(20), grades: z.array(z.string()), graduate: z.boolean() }).parse(req.body);
    const fields = [...new Set(b.fields.map((f) => f.trim()).filter(Boolean))];
    if (!fields.length) throw bad('حداقل یه رشته لازمه.');
    const grades = GRADES.filter((g) => b.grades.includes(g));
    if (!grades.length) throw bad('حداقل یه مقطع باید فعال باشه.');
    db.transaction(() => {
      setSetting(db, 'taxonomy', { fields, grades, graduate: b.graduate });
      // lessons keep only fields that still exist
      for (const l of lessons(db)) {
        const f = lessonFields(l).filter((x) => fields.includes(x));
        db.prepare('UPDATE lessons SET fields = ? WHERE id = ?').run(JSON.stringify(f), l.id);
      }
    })();
    return getSetting(db, 'taxonomy');
  });
  /** Which fields a lesson belongs to ([] = every field). */
  app.put('/structure/lessons/fields', async (req) => {
    full(req);
    const b = z.object({ lesson: z.string(), fields: z.array(z.string()) }).parse(req.body);
    const lid = lessonId(db, b.lesson);
    if (!lid) throw notFound('درس پیدا نشد.');
    const known = getSetting(db, 'taxonomy').fields;
    db.prepare('UPDATE lessons SET fields = ? WHERE id = ?').run(JSON.stringify(b.fields.filter((f) => known.includes(f))), lid);
    return { ok: true };
  });
  app.post('/structure/lessons', async (req) => {
    full(req);
    const b = z.object({ name: z.string().max(40), fields: z.array(z.string()).default([]) }).parse(req.body);
    const name = b.name.trim();
    if (!name) throw bad('اسم درس رو بنویس');
    if (lessonId(db, name)) throw bad('این درس وجود داره');
    const known = getSetting(db, 'taxonomy').fields;
    const sort = (db.prepare('SELECT COALESCE(MAX(sort),0)+1 s FROM lessons').get() as { s: number }).s;
    db.prepare('INSERT INTO lessons(name, sort, fields) VALUES (?,?,?)').run(name, sort, JSON.stringify(b.fields.filter((f) => known.includes(f))));
    return { ok: true };
  });
  app.post('/structure/chapters', async (req) => {
    full(req);
    const b = z.object({ grade: z.string(), lesson: z.string(), name: z.string() }).parse(req.body);
    const name = b.name.trim();
    if (!name) throw bad('اسم رو بنویس');
    const lid = lessonId(db, b.lesson);
    if (!lid || !(GRADES as readonly string[]).includes(b.grade)) throw bad('درس یا مقطع معتبر نیست.');
    if (isCombinedName(name)) throw bad('«ترکیبی» رو لازم نیست بسازی؛ اپ خودش برای هر فصل و کل کتاب می‌سازدش.');
    if (db.prepare('SELECT 1 FROM chapters WHERE grade = ? AND lesson_id = ? AND name = ?').get(b.grade, lid, name)) throw bad('این فصل وجود داره');
    return { id: ensureChapter(db, b.grade, lid, name) };
  });
  app.post('/structure/topics', async (req) => {
    full(req);
    const b = z.object({ chapterId: z.number().int(), name: z.string() }).parse(req.body);
    const name = b.name.trim();
    if (!name) throw bad('اسم رو بنویس');
    if (!db.prepare('SELECT 1 FROM chapters WHERE id = ?').get(b.chapterId)) throw notFound('فصل پیدا نشد.');
    if (isCombinedName(name)) throw bad('«ترکیبی» رو لازم نیست بسازی؛ اپ خودش از همه‌ی موضوع‌های این فصل می‌سازدش.');
    if (db.prepare('SELECT 1 FROM topics WHERE chapter_id = ? AND name = ?').get(b.chapterId, name)) throw bad('این موضوع وجود داره');
    return { id: ensureTopic(db, b.chapterId, name) };
  });

  /**
   * Descriptive questions for one grade / lesson / chapter / topic: just «سؤال» and «جواب» per item
   * (from the Excel «شماره، سؤال، جواب» or typed in the admin). Duplicates are refused.
   */
  app.post('/questions/desc-batch', async (req) => {
    full(req);
    const b = z
      .object({
        grade: z.string(), lesson: z.string(), chapterId: z.number().int().nullish(), topicId: z.number().int().nullish(),
        difficulty: z.string().nullish(), minutes: z.number().min(0.5).max(60).default(DESC_DEFAULT_SECONDS / 60),
        items: z.array(z.object({ num: z.number().int().nullish(), text: z.string().max(20000), answer: z.string().max(20000) })).min(1).max(2000),
      })
      .parse(req.body);
    const label = (x: { num?: number | null }, i: number) => 'سؤال ' + fa(x.num ?? i + 1);
    const empty = b.items.map((x, i) => (!x.text.trim() ? label(x, i) + ' متن نداره' : !x.answer.trim() ? label(x, i) + ' جواب نداره' : null)).filter(Boolean);
    if (empty.length) throw bad(empty.slice(0, 6).join('، ') + (empty.length > 6 ? ' و …' : '') + '.');
    const bank = descriptiveKeys(db);
    const seen = new Map<string, string>();
    const dups: string[] = [];
    b.items.forEach((x, i) => {
      const k = descriptiveKey(x.text, x.answer);
      if (bank.has(k)) dups.push(`${label(x, i)} (قبلاً در بانک)`);
      else if (seen.has(k)) dups.push(`${label(x, i)} (همون ${seen.get(k)})`);
      else seen.set(k, label(x, i));
    });
    if (dups.length) throw bad('سؤال تکراری: ' + dups.slice(0, 6).join('، ') + (dups.length > 6 ? ' و …' : '') + '.');
    const seconds = Math.round(b.minutes * 60);
    const ids = db.transaction(() =>
      b.items.map((x) => {
        const q = { kind: 'desc' as const, grade: b.grade, lesson: b.lesson, chapterId: b.chapterId ?? null, topicId: b.topicId ?? null, text: x.text, statements: [], options: [], cols: null, answer: null, explanation: null, source: null, year: null, difficulty: b.difficulty || null, figure: null, answerText: x.answer, seconds };
        const lid = validateQuestion(db, q);
        return insertQuestion(db, { ...q, answer: 1, lessonId: lid, createdBy: req.staff!.id });
      }),
    )();
    return { created: ids.length };
  });

  /**
   * Renames a lesson, chapter, topic or field everywhere it's used: the structure, students' and
   * staff's fields, and saved exam settings (so «آزمون دوباره» keeps working).
   */
  app.post('/structure/rename', async (req) => {
    full(req);
    const b = z.object({ kind: z.enum(['lesson', 'chapter', 'topic', 'field']), id: z.number().int().optional(), name: z.string().optional(), to: z.string() }).parse(req.body);
    const to = b.to.replace(/\s+/g, ' ').trim();
    if (!to) throw bad('اسم جدید رو بنویس.');
    if (to.length > (b.kind === 'field' ? 30 : b.kind === 'lesson' ? 40 : 80)) throw bad('اسم طولانیه.');
    if (b.kind !== 'field' && b.kind !== 'lesson' && isCombinedName(to)) throw bad('«ترکیبی» رو اپ خودش می‌سازه؛ اسم دیگه‌ای بذار.');
    if (/[@›]/.test(to)) throw bad('اسم نباید @ یا › داشته باشه.');
    // saved exam settings carry names: rewrite them with the new one
    const rewritePer = (fn: (p: { lesson: string; chapters?: string[]; topics?: string[]; chapter?: string | null; topic?: string | null }) => void, labels?: (l: string) => string) => {
      for (const e of db.prepare('SELECT id, per, lessons FROM exams').all() as { id: number; per: string | null; lessons: string }[]) {
        const per = e.per ? j<{ lesson: string; chapters?: string[]; topics?: string[] }[]>(e.per, []) : null;
        if (per) per.forEach(fn);
        const lessons = labels ? j<string[]>(e.lessons, []).map(labels) : null;
        db.prepare('UPDATE exams SET per = COALESCE(?, per), lessons = COALESCE(?, lessons) WHERE id = ?').run(per ? JSON.stringify(per) : null, lessons ? JSON.stringify(lessons) : null, e.id);
      }
    };
    return db.transaction(() => {
      if (b.kind === 'field') {
        const from = (b.name ?? '').trim();
        const tax = getSetting(db, 'taxonomy');
        if (!tax.fields.includes(from)) throw notFound('رشته پیدا نشد.');
        if (from === to) return { ok: true };
        if (tax.fields.includes(to)) throw bad('این رشته وجود داره.');
        setSetting(db, 'taxonomy', { ...tax, fields: tax.fields.map((f) => (f === from ? to : f)) });
        for (const l of lessons(db)) {
          const f = lessonFields(l);
          if (f.includes(from)) db.prepare('UPDATE lessons SET fields = ? WHERE id = ?').run(JSON.stringify(f.map((x) => (x === from ? to : x))), l.id);
        }
        db.prepare('UPDATE students SET field = ? WHERE field = ?').run(to, from);
        for (const st of db.prepare('SELECT id, fields FROM staff').all() as { id: number; fields: string }[]) {
          const f = j<string[]>(st.fields, []);
          if (f.includes(from)) db.prepare('UPDATE staff SET fields = ? WHERE id = ?').run(JSON.stringify(f.map((x) => (x === from ? to : x))), st.id);
        }
        return { ok: true };
      }
      if (b.kind === 'lesson') {
        const lid = b.id ?? (b.name ? lessonId(db, b.name) : null);
        const old = lid ? (db.prepare('SELECT name FROM lessons WHERE id = ?').get(lid) as { name: string } | undefined)?.name : undefined;
        if (!lid || !old) throw notFound('درس پیدا نشد.');
        if (old === to) return { ok: true };
        if (lessonId(db, to)) throw bad('درسی با این اسم وجود داره.');
        db.prepare('UPDATE lessons SET name = ? WHERE id = ?').run(to, lid);
        rewritePer(
          (p) => {
            const k = splitLessonKey(p.lesson);
            if (k.lesson === old) p.lesson = k.grade ? lessonKey(to, k.grade) : to;
          },
          (l) => (l === old ? to : l.startsWith(old + ' ') ? to + l.slice(old.length) : l),
        );
        return { ok: true };
      }
      if (b.kind === 'chapter') {
        const c = db.prepare('SELECT id, grade, lesson_id, name FROM chapters WHERE id = ?').get(b.id) as { id: number; grade: string; lesson_id: number; name: string } | undefined;
        if (!c) throw notFound('فصل پیدا نشد.');
        if (c.name === to) return { ok: true };
        if (db.prepare('SELECT 1 FROM chapters WHERE grade = ? AND lesson_id = ? AND name = ?').get(c.grade, c.lesson_id, to)) throw bad('فصلی با این اسم در همین درس و پایه وجود داره.');
        db.prepare('UPDATE chapters SET name = ? WHERE id = ?').run(to, c.id);
        rewritePer((p) => {
          p.chapters = p.chapters?.map((x) => (x === c.name ? to : x));
          p.topics = p.topics?.map((k) => (k.startsWith(c.name + '›') ? to + k.slice(c.name.length) : k));
          if (p.chapter === c.name) p.chapter = to;
        });
        return { ok: true };
      }
      const t = db.prepare('SELECT t.id, t.name, t.chapter_id, c.name cn FROM topics t JOIN chapters c ON c.id = t.chapter_id WHERE t.id = ?').get(b.id) as { id: number; name: string; chapter_id: number; cn: string } | undefined;
      if (!t) throw notFound('موضوع پیدا نشد.');
      if (t.name === to) return { ok: true };
      if (db.prepare('SELECT 1 FROM topics WHERE chapter_id = ? AND name = ?').get(t.chapter_id, to)) throw bad('موضوعی با این اسم در همین فصل وجود داره.');
      db.prepare('UPDATE topics SET name = ? WHERE id = ?').run(to, t.id);
      rewritePer((p) => {
        p.topics = p.topics?.map((k) => (k === t.cn + '›' + t.name ? t.cn + '›' + to : k === t.name ? to : k));
        if (p.topic === t.name) p.topic = to;
      });
      return { ok: true };
    })();
  });

  /** Moves a lesson, chapter or topic one place up / down among its siblings. */
  app.post('/structure/move', async (req) => {
    full(req);
    const b = z.object({ kind: z.enum(['lesson', 'chapter', 'topic']), id: z.number().int().optional(), name: z.string().optional(), dir: z.union([z.literal(-1), z.literal(1)]) }).parse(req.body);
    let table: 'lessons' | 'chapters' | 'topics';
    let where = '';
    let args: unknown[] = [];
    let id: number | null;
    if (b.kind === 'lesson') {
      table = 'lessons';
      id = b.id ?? (b.name ? lessonId(db, b.name) : null);
    } else if (b.kind === 'chapter') {
      table = 'chapters';
      id = b.id ?? null;
      const c = db.prepare('SELECT grade, lesson_id FROM chapters WHERE id = ?').get(id) as { grade: string; lesson_id: number } | undefined;
      if (!c) throw notFound('فصل پیدا نشد.');
      where = 'WHERE grade = ? AND lesson_id = ?';
      args = [c.grade, c.lesson_id];
    } else {
      table = 'topics';
      id = b.id ?? null;
      const t = db.prepare('SELECT chapter_id FROM topics WHERE id = ?').get(id) as { chapter_id: number } | undefined;
      if (!t) throw notFound('موضوع پیدا نشد.');
      where = 'WHERE chapter_id = ?';
      args = [t.chapter_id];
    }
    if (!id) throw notFound();
    const ids = (db.prepare(`SELECT id FROM ${table} ${where} ORDER BY sort, id`).all(...args) as { id: number }[]).map((r) => r.id);
    const i = ids.indexOf(id);
    const k = i + b.dir;
    if (i < 0 || k < 0 || k >= ids.length) return { ok: true };
    [ids[i], ids[k]] = [ids[k]!, ids[i]!];
    db.transaction(() => resort(db, table, where, args, ids))();
    return { ok: true };
  });
  /**
   * Deletes a lesson (with its chapters, topics and every question in it), a chapter (with its
   * topics; its questions stay, without a chapter) or a topic (its questions stay, without a topic).
   */
  app.post('/structure/delete', async (req) => {
    full(req);
    const b = z.object({ kind: z.enum(['lesson', 'chapter', 'topic']), id: z.number().int().optional(), name: z.string().optional(), grade: z.string().optional() }).parse(req.body);
    if (b.kind === 'lesson' && b.grade) {
      // only this grade: its chapters, topics and questions; the lesson stays for the other grades
      const lid = b.id ?? (b.name ? lessonId(db, b.name) : null);
      if (!lid) throw notFound('درس پیدا نشد.');
      if (!(GRADES as readonly string[]).includes(b.grade)) throw bad('مقطع معتبر نیست.');
      const qids = (db.prepare('SELECT id FROM questions WHERE lesson_id = ? AND grade = ?').all(lid, b.grade) as { id: number }[]).map((r) => r.id);
      const r = qids.length ? deleteQuestions(db, uploadsDir, qids) : { deleted: 0, examsRemoved: 0 };
      const ch = db.prepare('DELETE FROM chapters WHERE lesson_id = ? AND grade = ?').run(lid, b.grade).changes;
      return { ok: true, ...r, chapters: ch };
    }
    if (b.kind === 'lesson') {
      const lid = b.id ?? (b.name ? lessonId(db, b.name) : null);
      if (!lid) throw notFound('درس پیدا نشد.');
      if ((db.prepare('SELECT COUNT(*) n FROM lessons').get() as { n: number }).n <= 1) throw bad('حداقل یه درس باید بمونه.');
      const qids = (db.prepare('SELECT id FROM questions WHERE lesson_id = ?').all(lid) as { id: number }[]).map((r) => r.id);
      const r = qids.length ? deleteQuestions(db, uploadsDir, qids) : { deleted: 0, examsRemoved: 0 };
      db.prepare('DELETE FROM lessons WHERE id = ?').run(lid);
      return { ok: true, ...r };
    }
    if (b.kind === 'chapter') {
      if (!b.id || !db.prepare('SELECT 1 FROM chapters WHERE id = ?').get(b.id)) throw notFound('فصل پیدا نشد.');
      const n = (db.prepare('SELECT COUNT(*) n FROM questions WHERE chapter_id = ?').get(b.id) as { n: number }).n;
      db.transaction(() => {
        db.prepare('UPDATE questions SET chapter_id = NULL, topic_id = NULL WHERE chapter_id = ?').run(b.id);
        db.prepare('DELETE FROM chapters WHERE id = ?').run(b.id);
      })();
      return { ok: true, unassigned: n };
    }
    if (!b.id || !db.prepare('SELECT 1 FROM topics WHERE id = ?').get(b.id)) throw notFound('موضوع پیدا نشد.');
    const n = (db.prepare('SELECT COUNT(*) n FROM questions WHERE topic_id = ?').get(b.id) as { n: number }).n;
    db.transaction(() => {
      db.prepare('UPDATE questions SET topic_id = NULL WHERE topic_id = ?').run(b.id);
      db.prepare('DELETE FROM topics WHERE id = ?').run(b.id);
    })();
    return { ok: true, unassigned: n };
  });

  // ---------- time, points & weights ----------
  app.get('/settings/scoring', async (req) => {
    view(req);
    return {
      lessons: lessons(db).map((l) => ({ name: l.name, seconds: l.seconds, accPts: l.acc_pts, spdPts: l.spd_pts })),
      gradeWeights: getSetting(db, 'gradeWeights'),
      difficultyWeights: getSetting(db, 'difficultyWeights'),
    };
  });
  app.put('/settings/scoring', async (req) => {
    full(req);
    const b = z
      .object({
        lessons: z.array(z.object({ name: z.string(), seconds: z.number().int().min(1).max(600), accPts: z.number().int().min(0).max(1000), spdPts: z.number().int().min(0).max(1000) })),
        gradeWeights: z.record(z.string(), z.number().min(0).max(100)),
        difficultyWeights: z.record(z.string(), z.number().min(0).max(5)),
      })
      .parse(req.body);
    const sum = GRADES.reduce((a, g) => a + (b.gradeWeights[g] ?? 0), 0);
    if (Math.abs(sum - 100) > 0.05) throw bad('جمع وزن مقطع‌ها باید ۱۰۰٪ باشه.');
    if (DIFFICULTIES.some((d) => b.difficultyWeights[d] == null)) throw bad('وزن همه‌ی سطح‌های دشواری لازمه.');
    db.transaction(() => {
      const up = db.prepare('UPDATE lessons SET seconds = ?, acc_pts = ?, spd_pts = ? WHERE name = ?');
      b.lessons.forEach((l) => up.run(l.seconds, l.accPts, l.spdPts, l.name));
      setSetting(db, 'gradeWeights', Object.fromEntries(GRADES.map((g) => [g, b.gradeWeights[g]!])));
      setSetting(db, 'difficultyWeights', Object.fromEntries(DIFFICULTIES.map((d) => [d, b.difficultyWeights[d]!])));
    })();
    return { ok: true };
  });

  /** Exam-engine simulator: picks questions at random by grade weight and computes the exam time. */
  app.post('/simulate', async (req) => {
    view(req);
    const b = z.object({ grade: z.string(), lessons: z.array(z.string()), n: z.number().int().min(1).max(100) }).parse(req.body);
    const W = getSetting(db, 'gradeWeights');
    const grades = b.grade === COMBO_GRADE ? [...GRADES] : [b.grade];
    const want = b.grade === COMBO_GRADE ? apportion(b.n, grades.map((g) => W[g] ?? 0)) : [b.n];
    const secs = Object.fromEntries(lessons(db).map((l) => [l.name, l.seconds]));
    const picked: QuestionRow[] = [];
    const alloc = grades.map((g, i) => {
      const pool = db
        .prepare(`${Q_SELECT} WHERE q.grade = ? AND q.status='approved' ${b.lessons.length ? `AND l.name IN (${b.lessons.map(() => '?').join(',')})` : ''} ORDER BY RANDOM()`)
        .all(g, ...b.lessons) as QuestionRow[];
      const got = pool.slice(0, want[i]);
      picked.push(...got);
      return { grade: g, want: want[i]!, got: got.length, pool: pool.length };
    });
    const per = new Map<string, number>();
    picked.forEach((q) => per.set(q.lesson, (per.get(q.lesson) ?? 0) + 1));
    return {
      alloc,
      total: picked.reduce((a, q) => a + (secs[q.lesson] ?? 72), 0),
      lessons: [...per.entries()].map(([lesson, n]) => ({ lesson, n, seconds: n * (secs[lesson] ?? 72) })),
      sample: picked.sort(() => Math.random() - 0.5).slice(0, 6).map((q) => ({ text: q.text, grade: q.grade, lesson: q.lesson })),
    };
  });

  // ---------- Excel / CSV import ----------
  app.post('/import/:kind/validate', async (req) => {
    full(req);
    const kind = (req.params as { kind: string }).kind;
    const f = await req.file();
    if (!f) throw bad('فایلی نفرستادی.');
    if (!/\.(csv|xlsx|txt|tsv)$/i.test(f.filename)) throw bad('فقط فایل CSV یا XLSX قبول می‌شه.');
    const rows = await readSheet(f.filename, await readCapped(f, 5 * 1048576, 'حجم فایل بیشتر از ۵ مگابایته.'));
    if (kind === 'questions') {
      const r = validateQuestionRows(db, rows);
      return { file: f.filename, ok: r.ok.length, errors: r.errors, rows };
    }
    if (kind === 'structure') {
      const r = validateStructureRows(db, rows);
      return { file: f.filename, ok: r.ok.length, errors: r.errors, newLessons: r.newLessons, hasFields: r.hasFields, combined: r.combined, rows };
    }
    if (kind === 'desc') {
      const r = readDescRows(rows);
      return { file: f.filename, ok: r.items.length, errors: r.errors, items: r.items };
    }
    throw notFound();
  });
  app.post('/import/:kind/commit', async (req) => {
    full(req);
    const kind = (req.params as { kind: string }).kind;
    const { rows, field } = z.object({ rows: z.array(z.array(z.string())), field: z.string().max(30).nullish() }).parse(req.body);
    if (kind === 'questions') {
      const r = validateQuestionRows(db, rows);
      const n = db.transaction(() => r.ok.map((q) => insertQuestion(db, { ...q, createdBy: req.staff!.id })).length)();
      return { created: n, skipped: r.errors.length, errors: r.errors };
    }
    if (kind === 'structure') {
      const r = validateStructureRows(db, rows);
      const f = field?.trim() || null;
      if (f && r.hasFields) throw bad('برای اکسل یک رشته، ستون «رشته» لازم نیست؛ یا رشته رو بالا انتخاب نکن و از «اکسل کل ساختار» استفاده کن.');
      const res = db.transaction(() => applyStructure(db, r.ok, { field: f, hasFields: r.hasFields }))();
      return { created: r.ok.length, skipped: r.errors.length, errors: r.errors, ...res };
    }
    throw notFound();
  });

  // ---------- PDF import (3 steps): upload → OCR (background) → answer key → review & commit ----------
  /** Step 1: upload. Fields: file, pages ("۲۱,۳۱" / "1-10", empty = all), grade, lesson (defaults when no label is found). */
  // Nginx buffers the incoming body. Read at most the configured number of PDFs into Node at once.
  const uploading = new Set<number>();
  const slots: Array<() => void> = [];
  let activeUploads = 0;
  app.post('/pdf-imports', async (req) => {
    full(req);
    const owner = req.staff!.id;
    charge('upload:'+owner,6);
    const busy = () => new HttpError(429,'pdf_busy','آپلود دیگری در جریانه. کمی بعد دوباره تلاش کن.');
    if (uploading.has(owner) || slots.length >= 20) throw busy();
    uploading.add(owner);
    try {
      if (activeUploads < limits.uploads) activeUploads++;
      else await new Promise<void>((resolve,reject) => {
        const resume = () => { clearTimeout(timer); resolve(); };
        const timer = setTimeout(() => {
          slots.splice(slots.indexOf(resume),1);
          reject(busy());
        }, 30_000);
        slots.push(resume);
      });
      try {
        return await receivePdf(req);
      } finally {
        const next = slots.shift();
        if (next) next();
        else activeUploads--;
      }
    } finally {
      uploading.delete(owner);
    }
  });
  async function receivePdf(req: import('fastify').FastifyRequest) {
    const f = await req.file();
    if (!f) throw bad('فایلی نفرستادی.');
    if (!/pdf$/i.test(f.mimetype) && !/\.pdf$/i.test(f.filename)) throw bad('فقط فایل PDF قبول می‌شه.');
    const s = getOcrSettings(db);
    const engine = engineOf(s,cfg);
    if(!s.textLayer && engine==='none')throw bad('خواندن متن و OCR خاموش هستند.');
    const {key:p,hash}=await receivePdfStream(uploadsDir,f,limits.upload);
    const field = (k: string) => {
      const v = (f.fields as Record<string, { value?: unknown } | undefined>)[k];
      return typeof v?.value === 'string' ? v.value.trim() : '';
    };
    const list = (k: string) => {
      try {
        const v = JSON.parse(field(k) || '[]');
        return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()).slice(0, 60) : [];
      } catch {
        return [];
      }
    };
    // several lessons (lesson@grade) and fields may be picked for one file; the first is the default
    const picks = list('picks').filter((k) => {
      const { lesson, grade } = splitLessonKey(k);
      return !!lessonId(db, lesson) && (!grade || (GRADES as readonly string[]).includes(grade));
    });
    const fields = list('fields').filter((f) => getSetting(db, 'taxonomy').fields.includes(f));
    const first = picks[0] ? splitLessonKey(picks[0]) : null;
    const meta = { grade: first?.grade || field('grade') || 'یازدهم', lesson: first?.lesson || field('lesson') || 'زیست‌شناسی', pages: [] as number[], picks, fields };

    if (engine === 'sample') {
      const res = await extractPdf(engine, await fs.promises.readFile(path.join(uploadsDir,p)));
      await publish(db,uploadsDir,p);
      const id = Number(
        db
          .prepare(`INSERT INTO pdf_imports(id,file, path, status, items, error, meta, created_by) VALUES (${nextImportId},?,?,?,?,?,?,?)`)
          .run(f.filename, p, res.ok ? 'extracted' : 'failed', JSON.stringify(res.ok ? res.items : []), res.ok ? null : res.error, JSON.stringify(meta), req.staff!.id).lastInsertRowid,
      );
      if (!res.ok) throw bad(res.error);
      return importDTO(id);
    }
    // the text layer is read first; the OCR engine (and its key) is only needed for scanned pages
    if (!s.textLayer && engine === 'none') throw bad('خوندن متن PDF و OCR هر دو خاموشن. در «تیم و تنظیمات ← هوش مصنوعی و OCR» یکی رو روشن کن.');

    let total: number;
    try {
      total = await pageCount(path.resolve(uploadsDir, p));
    } catch (e) {
      removeUpload(uploadsDir, p);
      throw bad(e instanceof PopplerMissing ? 'ابزار تبدیل PDF (poppler-utils) روی سرور نصب نیست.' : 'PDF باز نشد؛ شاید خراب یا رمزدار باشه.');
    }
    const pages = parsePageList(field('pages'), total);
    if (typeof pages === 'string') {
      removeUpload(uploadsDir, p);
      throw bad(pages);
    }
    if (pages.length > s.maxPages) {
      removeUpload(uploadsDir, p);
      throw bad(`این PDF ${fa(total)} صفحه داره و هر فایل حداکثر ${fa(s.maxPages)} صفحه می‌تونه باشه. فایل رو به چند بخش تقسیم کن، یا سقف رو در «تیم و تنظیمات ← هوش مصنوعی و OCR» بیشتر کن.`);
    }
    if (!pages.length) {
      removeUpload(uploadsDir,p);
      throw bad('صفحه‌ای برای پردازش انتخاب نشده.');
    }
    meta.pages = pages;
    const draft = field('draft');
    if (draft && draft.length <= 8192) {
      const strings = z.array(z.string());
      const data = z.object({
        grade:z.string(), lesson:z.string(), diff:z.string(), picks:strings, fields:strings,
        source:z.string(), years:strings, chapterId:z.string(), topicId:z.string(),
      }).safeParse(j(draft, null));
      if (data.success) Object.assign(meta, {draft:JSON.stringify(data.data)});
    }
    const fingerprint = hash.update(JSON.stringify(meta)).digest('hex');
    const duplicate=db.prepare("SELECT id FROM pdf_imports WHERE created_by=? AND fingerprint=? AND status IN ('queued','processing')").get(req.staff!.id,fingerprint) as {id:number}|undefined;
    if(duplicate){removeUpload(uploadsDir,p);return importDTO(duplicate.id)}
    let id: number;
    try {
      checkRoom(db,req.staff!.id);
      await publish(db,uploadsDir,p);
      id = Number(db.transaction(() => {
        const same = db.prepare("SELECT id FROM pdf_imports WHERE created_by=? AND fingerprint=? AND status IN ('queued','processing')").get(req.staff!.id,fingerprint) as {id:number}|undefined;
        if (same) return -same.id;
        checkRoom(db, req.staff!.id);
        return db.prepare(`INSERT INTO pdf_imports(id,file,path,status,meta,created_by,fingerprint) VALUES (${nextImportId},?,?,'queued',?,?,?)`).run(f.filename,p,JSON.stringify(meta),req.staff!.id,fingerprint).lastInsertRowid;
      })());
    } catch (e) {
      db.prepare("UPDATE media SET status='quarantine' WHERE path=?").run(p);
      removeUpload(uploadsDir, p);
      throw e;
    }
    if (id < 0) {
      db.prepare("UPDATE media SET status='quarantine' WHERE path=?").run(p);
      removeUpload(uploadsDir,p);
    }
    return importDTO(Math.abs(id));
  }

  const cleaner = pdfCleaner(db,uploadsDir);
  app.addHook('onClose',async()=>cleaner.stop());
  app.get('/pdf-imports', async (req) => {
    full(req);
    const {group,page} = z.object({
      group:z.enum(['all','active','pending','closed']).optional(),
      page:z.coerce.number().int().min(1).max(1000000).default(1),
    }).parse(req.query);
    const groups = {
      active:"status IN ('queued','processing','cancelling')",
      pending:"status='extracted'",
      closed:"status IN ('cancelled','failed','rejected','committed')",
      all:'1',
    };
    const owner = req.staff!.id;
    const limit = group ? 8 : 30;
    const condition = group ? groups[group] : "status!='committed'";
    return db.transaction(() => {
      const positions = new Map(waiting(db).map((x,i) => [x.id, i+1]));
      const rows = db.prepare(`SELECT id,file,path,status,error,created_at,
          json_array_length(meta,'$.pages') total, json_extract(meta,'$.progress.done') done,
          json_extract(meta,'$.progress.failed') failed, json_extract(meta,'$.lesson') lesson,
          CASE WHEN status IN ('extracted','rejected') THEN json_array_length(items)
               WHEN status='committed' THEN (SELECT count(*) FROM questions WHERE pdf_import=pdf_imports.id) END questions
        FROM pdf_imports WHERE created_by=? AND ${condition}
        ORDER BY status IN ('processing','cancelling') DESC, status='queued' DESC,
          CASE WHEN status='queued' THEN id END, id DESC LIMIT ? OFFSET ?`).all(owner,limit,(page-1)*limit) as
        { id:number; path:string; status:string; total:number|null; done:number|null; failed:number|null }[];
      const history=db.prepare(`SELECT job_id,status,at FROM (
        SELECT job_id,status,at,row_number() OVER(PARTITION BY job_id ORDER BY id DESC) AS seq
        FROM job_event WHERE job_id IN (SELECT value FROM json_each(?))
      ) WHERE seq<=20 ORDER BY job_id,seq`).all(JSON.stringify(rows.map(r=>r.id))) as
        {job_id:number;status:string;at:number}[];
      const files = rows.map(({total,done,failed,path,...r}) => ({
        ...r, history:history.filter(h=>h.job_id===r.id).map(({status,at})=>({status,at})), original:originalUrl(path), queuePosition: positions.get(r.id) ?? null,
        progress: total ? { total, done:r.status === 'queued' ? 0 : done ?? 0, failed:failed ?? 0 } : null,
      }));
      if (!group) return files;
      const counts = db.prepare(`SELECT COUNT(*) AS "all", COUNT(*) FILTER (WHERE ${groups.active}) active,
        COUNT(*) FILTER (WHERE ${groups.pending}) pending, COUNT(*) FILTER (WHERE ${groups.closed}) closed
        FROM pdf_imports WHERE created_by=?`).get(owner);
      return {files,counts,limit};
    })();
  });

  app.post('/pdf-imports/:id/reject',async req=>{
    full(req);
    const id = Number((req.params as {id:string}).id);
    const result = db.prepare(`UPDATE pdf_imports SET status='rejected'
      WHERE id=? AND created_by=? AND status='extracted'
        AND NOT EXISTS(SELECT 1 FROM questions WHERE pdf_import=?)`).run(id,req.staff!.id,id);
    if (!result.changes) throw bad('فقط فایل در انتظار تأیید خودت را می‌توانی رد کنی.');
    return {ok:true};
  });

  app.delete('/pdf-imports/:id',async req=>{
    full(req);
    const id = Number((req.params as {id:string}).id);
    const {status} = z.object({status:z.enum(['queued','failed','cancelled','rejected','extracted'])}).parse(req.query);
    discard(db,id,req.staff!.id,status);
    return {deleted:true, cleanupPending: !(await cleaner.run(id))};
  });

  app.post('/pdf-imports/:id/cancel', async (req) => {
    full(req);
    const id = Number((req.params as {id:string}).id);
    const res = db.prepare(`UPDATE pdf_imports SET status=CASE status WHEN 'queued' THEN 'cancelled' ELSE 'cancelling' END
      WHERE id=? AND created_by=? AND status IN ('queued','processing')`).run(id,req.staff!.id);
    if (!res.changes) throw bad('این فایل دیگر در صف یا در حال پردازش نیست.');
    return {ok:true};
  });

  app.post('/pdf-imports/:id/retry', async (req) => {
    full(req);
    const id = Number((req.params as {id:string}).id);
    const owner = req.staff!.id;
    db.transaction(()=>{
      checkRoom(db,owner);
      const result = db.prepare(`UPDATE pdf_imports SET status='queued', error=NULL, attempts=0,
          meta=json_remove(meta,'$.progress','$.pageStates')
        WHERE id=? AND created_by=? AND status IN ('failed','cancelled','rejected') AND json_array_length(meta,'$.pages')>0
          AND NOT EXISTS (SELECT 1 FROM pdf_imports other WHERE other.created_by=? AND other.status IN ('processing','queued') AND other.fingerprint=pdf_imports.fingerprint)`).run(id,owner,owner);
      if (!result.changes) throw bad('این فایل قابل تلاش دوباره نیست یا در صف قرار دارد.');
    })();
    return importDTO(id);
  });

  async function importDTO(id: number) {
    const r = db.prepare('SELECT id,file,status,items,meta,error FROM pdf_imports WHERE id = ?').get(id) as { id: number; file: string; status: string; items: string; meta: string; error: string | null } | undefined;
    if (!r) throw notFound();
    const meta = j<ImportMeta>(r.meta, { grade: '', lesson: '', pages: [] });
    const items = r.status === 'processing' ? [] : j<ImportItem[]>(r.items, []);
    // duplicates: against the bank and inside this file
    const matches = await duplicates(db, uploadsDir, items);
    const sugg = items.length ? suggestChapters(db, items) : [];
    const out = items.map((q, i) => {
      return {
        ...q,
        num: q.srcNum ?? i + 1,
        warnings: q.warnings ?? [],
        hasImage: q.hasImage ?? !!q.figure,
        hasFormula: q.hasFormula ?? false,
        figureUrl: q.figure ? '/uploads/' + q.figure : null,
        srcImageUrl: q.srcImage ? '/uploads/' + q.srcImage : null,
        ...matches[i]!,
        suggestion: sugg[i] ?? null,
      };
    });
    const stats = {
      total: out.length,
      withImage: out.filter((q) => q.hasImage).length,
      withFormula: out.filter((q) => q.hasFormula).length,
      both: out.filter((q) => q.hasImage && q.hasFormula).length,
      warnings: out.filter((q) => q.warnings.length).length,
      duplicates: out.filter((q) => q.dupOf != null || q.dupInFile != null).length,
      textPages: (meta.pageStates ?? []).filter((x) => x.source === 'text').length,
      ocrPages: (meta.pageStates ?? []).filter((x) => x.source === 'ocr').length,
    };
    return {
      id: r.id,
      file: r.file,
      status: r.status,
      draft: (meta as ImportMeta & {draft?:string}).draft,
      queuePosition: r.status === 'queued'
        ? waiting(db).findIndex(x=>x.id===id)+1
        : null,
      error: r.error,
      engine: meta.engine ?? null,
      progress: meta.progress ?? (meta.pages?.length ? { total:meta.pages.length, done:0, failed:0 } : null),
      history:db.prepare('SELECT status,at FROM job_event WHERE job_id=? ORDER BY id DESC LIMIT 20').all(id),
      pages: (meta.pageStates ?? []).map((x) => ({ ...x, imageUrl: x.image ? '/uploads/' + x.image : null, image: undefined })),
      stats,
      items: out,
    };
  }

  /** Poll an import while OCR runs. */
  app.get('/pdf-imports/:id', async (req) => {
    view(req);
    const id = Number((req.params as { id:string }).id);
    if (!db.prepare('SELECT 1 FROM pdf_imports WHERE id=? AND created_by=?').get(id,req.staff!.id)) throw notFound();
    return importDTO(id);
  });

  /** Step 2: answer key + explanations (CSV/XLSX: question number, answer الف–د, explanation). */
  app.post('/pdf-imports/:id/key', async (req) => {
    full(req);
    const id = Number((req.params as { id: string }).id);
    const imp = db.prepare("SELECT * FROM pdf_imports WHERE id = ? AND created_by = ? AND status = 'extracted'").get(id,req.staff!.id) as { items: string } | undefined;
    if (!imp) throw notFound();
    const items = j<{ srcNum?: number | null }[]>(imp.items, []);
    const nums = new Set(items.map((q, i) => q.srcNum ?? i + 1));
    const f = await req.file();
    if (!f) throw bad('فایلی نفرستادی.');
    const rows = await readSheet(f.filename, await readCapped(f, 2 * 1048576, 'حجم فایل بیشتر از ۲ مگابایته.'));
    // a title or header row (any wording) on top is skipped; a row that starts with a number never is
    let skip = 0;
    const isNum = (c: string | undefined) => /^\s*(?:سؤال|سوال|#)?\s*\d{1,4}\s*[.)]?\s*$/.test(en(c ?? ''));
    while (skip < rows.length && skip < 3 && !isNum(rows[skip]![0])) skip++;
    // columns by their names when there is a header, else شماره | پاسخ | پاسخ تشریحی
    let cNum = 0, cKey = 1, cExp = 2;
    const head = skip ? rows[skip - 1]! : null;
    if (head) {
      const at = (re: RegExp, not?: RegExp) => head.findIndex((h) => re.test(h) && !(not && not.test(h)));
      const n = at(/شماره|ردیف|سؤال|سوال|^#|num/i, /پاسخ|تشریح|توضیح/);
      const e = at(/تشریح|توضیح|explan/i);
      const k = at(/پاسخ|کلید|گزینه|جواب|answer|key/i, /تشریح|توضیح/);
      if (n >= 0) cNum = n;
      if (k >= 0) cKey = k;
      if (e >= 0) cExp = e;
    }
    const body = rows.slice(skip);
    const off = skip + 1;
    const errors: ImportRowError[] = [];
    const keys: Record<number, { k: number; exp: string }> = {};
    body.forEach((c, i) => {
      const row = i + off;
      const num = parseInt(en(c[cNum] ?? '').replace(/[^\d]/g, ' ').trim());
      const v = String(c[cKey] ?? '').trim();
      const exp = String(c[cExp] ?? '').trim();
      // an empty row (template rows left unfilled) is not an error; questions without an answer are listed in missingNums
      if (!v && !exp) return;
      // no answer column value: take it from «گزینه ۲ صحیح است» on the explanation's first line
      const k = v ? answerIndex(v) : answerInText(exp);
      if (!(num >= 1)) return void errors.push({ row, field: 'شماره سؤال', message: 'شماره‌ی سؤال معتبر نیست' });
      if (!nums.has(num)) return void errors.push({ row, field: 'شماره سؤال', message: 'سؤال ' + fa(num) + ' در PDF نیست' });
      if (!(k >= 0 && k <= 3)) return void errors.push({ row, field: 'پاسخ', message: 'پاسخ «' + (v || 'خالی') + '» برای سؤال ' + fa(num) + ' معتبر نیست' });
      if (keys[num]) return void errors.push({ row, field: 'شماره سؤال', message: 'سؤال ' + fa(num) + ' تکراریه' });
      keys[num] = { k, exp };
    });
    // which questions of the PDF the file has no answer for (e.g. a row someone deleted)
    const missingNums = [...nums].filter((n) => !keys[n]).sort((a, b) => a - b);
    return { file: f.filename, matched: Object.keys(keys).length, missing: missingNums.length, missingNums, errors, keys };
  });

  /** Step 3: commit the reviewed questions. Blocked while any is incomplete, unanswered or a duplicate. */
  for (const action of ['check', 'commit']) app.post('/pdf-imports/:id/' + action, async (req) => {
    full(req);
    const id = Number((req.params as { id: string }).id);
    const imp = db.prepare("SELECT * FROM pdf_imports WHERE id = ? AND created_by = ? AND status = 'extracted'").get(id,req.staff!.id) as { id: number } | undefined;
    if (!imp) throw notFound();
    const b = z
      .object({
        source: z.string().nullish(), year: z.string().nullish(), difficulty: z.string().nullish(),
        items: z.array(
          z.object({
            num: z.number().int().nullish(),
            grade: z.string(), lesson: z.string(), chapterId: z.number().int().nullish(), topicId: z.number().int().nullish(), difficulty: z.string().nullish(),
            text: z.string(), statements: z.array(z.string()).default([]), options: z.array(optionSchema), cols: z.number().nullish(), answer: z.number().int().nullable(), explanation: z.string().nullish(), figure: z.string().nullish(),
            source: z.string().max(60).nullish(), year: z.string().max(4).nullish(), years: z.array(z.string().max(8)).max(40).optional(),
            fields: z.array(z.string()).max(20).optional(),
          }),
        ),
      })
      .parse(req.body);
    if (action === 'check') return { matches: await duplicates(db, uploadsDir, b.items) };
    if (!b.items.length) throw bad('سؤالی انتخاب نشده');
    const known = new Set(getSetting(db, 'taxonomy').fields);
    const badField = b.items.flatMap((x) => x.fields ?? []).find((f) => !known.has(f));
    if (badField) throw bad(`رشته‌ی «${badField}» تعریف نشده.`);
    const label = (x: { num?: number | null }, i: number) => 'سؤال ' + fa(x.num ?? i + 1);
    const missing = b.items.map((x, i) => (x.answer == null || x.answer < 0 || x.answer > 3 ? label(x, i) : null)).filter(Boolean);
    if (missing.length) throw bad('پاسخ صحیح ' + missing.slice(0, 8).join('، ') + (missing.length > 8 ? ' و …' : '') + ' مشخص نشده.');
    // OCR output is edited by hand before this: make sure nothing half-read reaches the bank
    b.items.forEach((x, i) => {
      if (!x.text.trim() || x.options.length !== 4 || x.options.some((o) => (Array.isArray(o) ? !o[0]?.trim() || !o[1]?.trim() : !o.trim())))
        throw bad(`${label(x, i)} متن یا چهار گزینه‌ی کامل نداره.`);
    });
    // Image reads yield to other requests. Recheck if another writer committed while we waited.
    const snapshot = () => (db.prepare('SELECT total_changes() n').get() as {n:number}).n;
    let before = snapshot();
    let matches = await duplicates(db, uploadsDir, b.items);
    if (snapshot() !== before) {
      before = snapshot();
      matches = await duplicates(db, uploadsDir, b.items);
      if (snapshot() !== before) throw bad('اطلاعات تغییر کرد. لطفاً دوباره تأیید کن.');
    }
    const dups: string[] = [];
    matches.forEach(({ dupOf, dupInFile }, i) => {
      const name = label(b.items[i]!, i);
      if (dupOf != null) dups.push(name + ' (قبلاً در بانک با شناسه‌ی ' + fa(dupOf) + ')');
      else if (dupInFile != null) dups.push(name + ' (همون سؤال ' + fa(dupInFile) + ')');
    });
    if (dups.length) throw bad('سؤال تکراری: ' + dups.slice(0, 6).join('، ') + (dups.length > 6 ? ' و …' : '') + '. تکراری‌ها رو از انتخاب دربیار.');
    const n = db.transaction(() => {
      if (!db.prepare("SELECT 1 FROM pdf_imports WHERE id=? AND created_by=? AND status='extracted'").get(id, req.staff!.id)) throw notFound();
      const ids = b.items.map((q, i) => {
        const lid = lessonId(db, q.lesson);
        if (!lid || !(GRADES as readonly string[]).includes(q.grade)) throw bad(`درس یا مقطع ${label(q, i)} معتبر نیست.`);
        if (q.chapterId && !db.prepare('SELECT 1 FROM chapters WHERE id = ? AND grade = ? AND lesson_id = ?').get(q.chapterId, q.grade, lid)) throw bad(`فصل ${label(q, i)} زیر درس و مقطعش نیست.`);
        if (q.topicId && !(q.chapterId && db.prepare('SELECT 1 FROM topics WHERE id = ? AND chapter_id = ?').get(q.topicId, q.chapterId))) throw bad(`مبحث ${label(q, i)} زیر فصلش نیست.`);
        const difficulty = q.difficulty || b.difficulty;
        if (difficulty && !normDifficulty(difficulty)) throw bad('سطح دشواری معتبر نیست.');
        // the source comes from the PDF (per question); the batch-level one is only a fallback for old clients
        return insertQuestion(db, { ...q, answer: q.answer!, lessonId: lid, chapterId: q.chapterId ?? null, topicId: q.topicId ?? null, source: q.source?.trim() || b.source || null, years: yearsIn(q).length ? yearsIn(q) : yearsIn({ year: b.year }), difficulty, pdfImport: imp.id, createdBy: req.staff!.id });
      });
      db.prepare("UPDATE pdf_imports SET status = 'committed' WHERE id = ?").run(imp.id);
      return ids.length;
    })();
    return { created: n };
  });

  // student-facing preview of a single question (used by the admin's phone preview)
  app.get('/questions/:id/preview', async (req) => {
    view(req);
    const r = db.prepare(`${Q_SELECT} WHERE q.id = ?`).get(Number((req.params as { id: string }).id)) as QuestionRow | undefined;
    if (!r) throw notFound();
    return questionDTO(r);
  });
}
