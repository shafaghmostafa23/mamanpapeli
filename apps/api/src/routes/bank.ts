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
  type ImportRowError,
  type OptionValue,
  type QuestionInput,
} from '@mp/shared';
import type { DB } from '../db.ts';
import { j } from '../db.ts';
import { bad, makeGuards, notFound, requireArea } from '../core.ts';
import { Q_SELECT, adminQuestionDTO, getSetting, lessonFields, lessonId, lessons, questionDTO, setSetting, type QuestionRow } from '../repo.ts';
import { imageSize, readCapped, writeBuffer, removeUpload, extOf } from '../uploads.ts';
import { readSheet } from '../sheets.ts';
import path from 'node:path';
import { extractPdf, type ExtractedQuestion } from '../pdf.ts';
import type { Config } from '../core.ts';
import { engineOf, getOcrSettings } from '../ocr/config.ts';
import { parsePageList, startOcrJob, type ImportItem, type ImportMeta } from '../ocr/jobs.ts';
import { bankKeys, normKey, suggestChapters } from '../ocr/lessons.ts';
import { pageCount, PopplerMissing } from '../ocr/poppler.ts';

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
  source: z.string().nullish(),
  year: z.string().nullish(),
  difficulty: z.string().nullish(),
  figure: z.string().nullish(),
  kind: z.enum(['mcq', 'desc']).default('mcq'),
  answerText: z.string().max(5000).nullish(),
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

export function insertQuestion(db: DB, q: QuestionInput & { lessonId: number; pdfImport?: number | null; createdBy?: number | null }) {
  const k = kindCols(q);
  return Number(
    db
      .prepare(
        `INSERT INTO questions(grade, lesson_id, chapter_id, topic_id, text, statements, options, cols, answer, explanation, figure, source, year, difficulty, pdf_import, created_by, kind, answer_text, seconds)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        q.grade, q.lessonId, q.chapterId ?? null, q.topicId ?? null, q.text.trim(), JSON.stringify((q.statements ?? []).map((s) => s.trim()).filter(Boolean)),
        k.options, q.cols ?? null, k.answer, q.explanation?.trim() || null, q.figure ?? null,
        q.source || null, q.year || null, normDifficulty(q.difficulty) ?? null, q.pdfImport ?? null, q.createdBy ?? null,
        k.kind, k.answerText, k.seconds,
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

const answerIndex = (v: string): number => {
  const s = String(v ?? '').trim();
  const li = (OPTION_LABELS as readonly string[]).indexOf(s);
  return li >= 0 ? li : parseInt(en(s)) - 1;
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

export function validateStructureRows(db: DB, rows: string[][]) {
  const head = rows[0]?.[0] === 'مقطع';
  const body = head ? rows.slice(1) : rows;
  const off = head ? 2 : 1;
  const ok: { grade: string; lesson: string; chapter: string; topic: string | null }[] = [];
  const errors: ImportRowError[] = [];
  body.forEach((c, i) => {
    const row = i + off;
    const [g, l, ch, tp] = c;
    if (!g || !(GRADES as readonly string[]).includes(g)) return void errors.push({ row, field: 'مقطع', message: 'مقطع «' + (g || 'خالی') + '» معتبر نیست' });
    if (!l) return void errors.push({ row, field: 'درس', message: 'درس خالیه' });
    if (!ch) return void errors.push({ row, field: 'فصل', message: 'فصل اجباریه' });
    ok.push({ grade: g, lesson: l, chapter: ch, topic: tp || null });
  });
  return { ok, errors, newLessons: [...new Set(ok.map((x) => x.lesson))].filter((l) => !lessonId(db, l)) };
}

export default async function bankRoutes(app: FastifyInstance, { db, uploadsDir, cfg }: { db: DB; uploadsDir: string; cfg: Config }) {
  const { staff } = makeGuards(db);
  app.addHook('preHandler', staff);
  const view = (req: { staff?: unknown }) => requireArea((req as { staff: never }).staff, 'bank', 'view');
  const full = (req: { staff?: unknown }) => requireArea((req as { staff: never }).staff, 'bank', 'full');

  // ---------- questions ----------
  app.get('/questions', async (req) => {
    view(req);
    const q = z
      .object({
        grade: z.string().optional(), lesson: z.string().optional(), chapter: z.string().optional(), src: z.string().optional(),
        year: z.string().optional(), diff: z.string().optional(), days: z.string().optional(), from: z.string().optional(), to: z.string().optional(),
        q: z.string().optional(), kind: z.enum(['mcq', 'desc']).optional(), limit: z.coerce.number().default(15), offset: z.coerce.number().default(0),
      })
      .parse(req.query);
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
    inList('q.year', list(q.year));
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
    if (q.q) {
      where.push('q.text LIKE ?');
      args.push('%' + q.q + '%');
    }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = (db.prepare(`SELECT COUNT(*) n FROM questions q JOIN lessons l ON l.id = q.lesson_id LEFT JOIN chapters c ON c.id = q.chapter_id ${w}`).get(...args) as { n: number }).n;
    const rows = db
      .prepare(`${Q_SELECT.replace('SELECT q.*', 'SELECT q.*, (SELECT COUNT(*) FROM exam_items ei WHERE ei.question_id = q.id) usage')} ${w} ORDER BY q.created_at DESC, q.id DESC LIMIT ? OFFSET ?`)
      .all(...args, q.limit, q.offset) as QuestionRow[];
    const chapters = (db.prepare(`SELECT DISTINCT c.name FROM chapters c JOIN lessons l ON l.id = c.lesson_id ${list(q.grade).length || list(q.lesson).length ? 'WHERE ' + [list(q.grade).length ? `c.grade IN (${list(q.grade).map(() => '?').join(',')})` : '', list(q.lesson).length ? `l.name IN (${list(q.lesson).map(() => '?').join(',')})` : ''].filter(Boolean).join(' AND ') : ''}`).all(...list(q.grade), ...list(q.lesson)) as { name: string }[]).map((r) => r.name);
    return { total, items: rows.map(adminQuestionDTO), chapters, bankTotal: (db.prepare('SELECT COUNT(*) n FROM questions').get() as { n: number }).n };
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
      `UPDATE questions SET grade=?, lesson_id=?, chapter_id=?, topic_id=?, text=?, statements=?, options=?, cols=?, answer=?, explanation=?, figure=?, source=?, year=?, difficulty=?, kind=?, answer_text=?, seconds=? WHERE id=?`,
    ).run(b.grade, lid, b.chapterId ?? null, b.topicId ?? null, b.text.trim(), JSON.stringify(b.statements.filter(Boolean)), k.options, b.cols ?? null, k.answer, b.explanation?.trim() || null, b.figure ?? null, b.source || null, b.year || null, normDifficulty(b.difficulty), k.kind, k.answerText, k.seconds, id);
    if (old.figure && old.figure !== b.figure && old.figure.startsWith('figures/')) removeUpload(uploadsDir, old.figure);
    return adminQuestionDTO(db.prepare(`${Q_SELECT} WHERE q.id = ?`).get(id) as QuestionRow);
  });
  app.delete('/questions/:id', async (req) => {
    full(req);
    const id = Number((req.params as { id: string }).id);
    if (db.prepare('SELECT 1 FROM exam_items WHERE question_id = ? LIMIT 1').get(id)) {
      db.prepare("UPDATE questions SET status = 'archived' WHERE id = ?").run(id);
      return { ok: true, archived: true };
    }
    db.prepare('DELETE FROM questions WHERE id = ?').run(id);
    return { ok: true, archived: false };
  });

  /** Figure upload: PNG/JPG/WebP/SVG, width 600–1200px, ratio ≤ 2:1, ≤ 800KB. */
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
    };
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
    if (db.prepare('SELECT 1 FROM chapters WHERE grade = ? AND lesson_id = ? AND name = ?').get(b.grade, lid, name)) throw bad('این فصل وجود داره');
    return { id: ensureChapter(db, b.grade, lid, name) };
  });
  app.post('/structure/topics', async (req) => {
    full(req);
    const b = z.object({ chapterId: z.number().int(), name: z.string() }).parse(req.body);
    const name = b.name.trim();
    if (!name) throw bad('اسم رو بنویس');
    if (!db.prepare('SELECT 1 FROM chapters WHERE id = ?').get(b.chapterId)) throw notFound('فصل پیدا نشد.');
    if (db.prepare('SELECT 1 FROM topics WHERE chapter_id = ? AND name = ?').get(b.chapterId, name)) throw bad('این موضوع وجود داره');
    return { id: ensureTopic(db, b.chapterId, name) };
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
      return { file: f.filename, ok: r.ok.length, errors: r.errors, newLessons: r.newLessons, rows };
    }
    throw notFound();
  });
  app.post('/import/:kind/commit', async (req) => {
    full(req);
    const kind = (req.params as { kind: string }).kind;
    const { rows } = z.object({ rows: z.array(z.array(z.string())) }).parse(req.body);
    if (kind === 'questions') {
      const r = validateQuestionRows(db, rows);
      const n = db.transaction(() => r.ok.map((q) => insertQuestion(db, { ...q, createdBy: req.staff!.id })).length)();
      return { created: n, skipped: r.errors.length, errors: r.errors };
    }
    if (kind === 'structure') {
      const r = validateStructureRows(db, rows);
      db.transaction(() => {
        for (const x of r.ok) {
          let lid = lessonId(db, x.lesson);
          if (!lid) lid = Number(db.prepare('INSERT INTO lessons(name, sort) VALUES (?, (SELECT COALESCE(MAX(sort),0)+1 FROM lessons))').run(x.lesson).lastInsertRowid);
          const cid = ensureChapter(db, x.grade, lid, x.chapter);
          if (x.topic) ensureTopic(db, cid, x.topic);
        }
      })();
      return { created: r.ok.length, skipped: r.errors.length, errors: r.errors };
    }
    throw notFound();
  });

  // ---------- PDF import (3 steps): upload → OCR (background) → answer key → review & commit ----------
  /** Step 1: upload. Fields: file, pages ("۲۱,۳۱" / "1-10", empty = all), grade, lesson (defaults when no label is found). */
  app.post('/pdf-imports', async (req) => {
    full(req);
    const f = await req.file();
    if (!f) throw bad('فایلی نفرستادی.');
    if (!/pdf$/i.test(f.mimetype) && !/\.pdf$/i.test(f.filename)) throw bad('فقط فایل PDF قبول می‌شه.');
    const buf = await readCapped(f, 20 * 1048576, 'حجم فایل بیشتر از ۲۰ مگابایته.');
    if (buf.subarray(0, 5).toString('ascii') !== '%PDF-') throw bad('فایل PDF معتبر نیست.');
    const field = (k: string) => {
      const v = (f.fields as Record<string, { value?: unknown } | undefined>)[k];
      return typeof v?.value === 'string' ? v.value.trim() : '';
    };
    const s = getOcrSettings(db);
    const engine = engineOf(s, cfg);
    const meta = { grade: field('grade') || 'یازدهم', lesson: field('lesson') || 'زیست‌شناسی', pages: [] as number[] };

    if (engine === 'sample') {
      const res = await extractPdf(engine, buf);
      const p = writeBuffer(uploadsDir, 'pdf', buf, '.pdf');
      const id = Number(
        db
          .prepare('INSERT INTO pdf_imports(file, path, status, items, error, meta, created_by) VALUES (?,?,?,?,?,?,?)')
          .run(f.filename, p, res.ok ? 'extracted' : 'failed', JSON.stringify(res.ok ? res.items : []), res.ok ? null : res.error, JSON.stringify(meta), req.staff!.id).lastInsertRowid,
      );
      if (!res.ok) throw bad(res.error);
      return importDTO(id);
    }
    // the text layer is read first; the OCR engine (and its key) is only needed for scanned pages
    if (!s.textLayer && engine === 'none') throw bad('خوندن متن PDF و OCR هر دو خاموشن. در «تیم و تنظیمات ← هوش مصنوعی و OCR» یکی رو روشن کن.');
    const p = writeBuffer(uploadsDir, 'pdf', buf, '.pdf');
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
      throw bad(`این PDF ${fa(total)} صفحه داره. هر بار حداکثر ${fa(s.maxPages)} صفحه خونده می‌شه؛ بازه‌ی صفحه‌ها رو مشخص کن.`);
    }
    meta.pages = pages;
    const id = Number(
      db.prepare("INSERT INTO pdf_imports(file, path, status, meta, created_by) VALUES (?,?,'processing',?,?)").run(f.filename, p, JSON.stringify(meta), req.staff!.id).lastInsertRowid,
    );
    void startOcrJob({ db, cfg, uploadsDir }, id);
    return importDTO(id);
  });

  function importDTO(id: number) {
    const r = db.prepare('SELECT * FROM pdf_imports WHERE id = ?').get(id) as { id: number; file: string; status: string; items: string; meta: string; error: string | null } | undefined;
    if (!r) throw notFound();
    const meta = j<ImportMeta>(r.meta, { grade: '', lesson: '', pages: [] });
    const items = r.status === 'processing' ? [] : j<ImportItem[]>(r.items, []);
    // duplicates: against the bank and inside this file
    const bank = items.length ? bankKeys(db) : new Map<string, number>();
    const seen = new Map<string, number>();
    const sugg = items.length ? suggestChapters(db, items) : [];
    const out = items.map((q, i) => {
      const k = normKey(q.text, q.options);
      const dupInFile = seen.has(k) ? seen.get(k)! : null;
      if (!seen.has(k)) seen.set(k, q.srcNum ?? i + 1);
      return {
        ...q,
        num: q.srcNum ?? i + 1,
        warnings: q.warnings ?? [],
        hasImage: q.hasImage ?? !!q.figure,
        hasFormula: q.hasFormula ?? false,
        figureUrl: q.figure ? '/uploads/' + q.figure : null,
        srcImageUrl: q.srcImage ? '/uploads/' + q.srcImage : null,
        dupOf: k.length > 8 ? (bank.get(k) ?? null) : null,
        dupInFile,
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
      error: r.error,
      engine: meta.engine ?? null,
      progress: meta.progress ?? null,
      pages: (meta.pageStates ?? []).map((x) => ({ ...x, imageUrl: x.image ? '/uploads/' + x.image : null, image: undefined })),
      stats,
      items: out,
    };
  }

  /** Poll an import while OCR runs. */
  app.get('/pdf-imports/:id', async (req) => {
    view(req);
    return importDTO(Number((req.params as { id: string }).id));
  });

  /** Step 2: answer key + explanations (CSV/XLSX: question number, answer الف–د, explanation). */
  app.post('/pdf-imports/:id/key', async (req) => {
    full(req);
    const id = Number((req.params as { id: string }).id);
    const imp = db.prepare("SELECT * FROM pdf_imports WHERE id = ? AND status = 'extracted'").get(id) as { items: string } | undefined;
    if (!imp) throw notFound();
    const items = j<{ srcNum?: number | null }[]>(imp.items, []);
    const nums = new Set(items.map((q, i) => q.srcNum ?? i + 1));
    const f = await req.file();
    if (!f) throw bad('فایلی نفرستادی.');
    const rows = await readSheet(f.filename, await readCapped(f, 2 * 1048576, 'حجم فایل بیشتر از ۲ مگابایته.'));
    const head = rows[0] && /شماره/.test(rows[0][0] ?? '');
    const body = head ? rows.slice(1) : rows;
    const off = head ? 2 : 1;
    const errors: ImportRowError[] = [];
    const keys: Record<number, { k: number; exp: string }> = {};
    body.forEach((c, i) => {
      const row = i + off;
      const num = parseInt(en(c[0] ?? ''));
      const v = String(c[1] ?? '').trim();
      const k = answerIndex(v);
      if (!(num >= 1)) return void errors.push({ row, field: 'شماره سؤال', message: 'شماره‌ی سؤال معتبر نیست' });
      if (!nums.has(num)) return void errors.push({ row, field: 'شماره سؤال', message: 'سؤال ' + fa(num) + ' در PDF نیست' });
      if (!(k >= 0 && k <= 3)) return void errors.push({ row, field: 'پاسخ', message: 'پاسخ «' + (v || 'خالی') + '» برای سؤال ' + fa(num) + ' معتبر نیست' });
      if (keys[num]) return void errors.push({ row, field: 'شماره سؤال', message: 'سؤال ' + fa(num) + ' تکراریه' });
      keys[num] = { k, exp: (c[2] ?? '').trim() };
    });
    return { file: f.filename, matched: Object.keys(keys).length, missing: Math.max(0, items.length - Object.keys(keys).length), errors, keys };
  });

  /** Step 3: commit the reviewed questions. Blocked while any is incomplete, unanswered or a duplicate. */
  app.post('/pdf-imports/:id/commit', async (req) => {
    full(req);
    const id = Number((req.params as { id: string }).id);
    const imp = db.prepare("SELECT * FROM pdf_imports WHERE id = ? AND status = 'extracted'").get(id) as { id: number } | undefined;
    if (!imp) throw notFound();
    const b = z
      .object({
        source: z.string().nullish(), year: z.string().nullish(), difficulty: z.string().nullish(),
        items: z.array(
          z.object({
            num: z.number().int().nullish(),
            grade: z.string(), lesson: z.string(), chapterId: z.number().int().nullish(), topicId: z.number().int().nullish(), difficulty: z.string().nullish(),
            text: z.string(), statements: z.array(z.string()).default([]), options: z.array(optionSchema), cols: z.number().nullish(), answer: z.number().int().nullable(), explanation: z.string().nullish(), figure: z.string().nullish(),
          }),
        ),
      })
      .parse(req.body);
    if (!b.items.length) throw bad('سؤالی انتخاب نشده');
    const label = (x: { num?: number | null }, i: number) => 'سؤال ' + fa(x.num ?? i + 1);
    const missing = b.items.map((x, i) => (x.answer == null || x.answer < 0 || x.answer > 3 ? label(x, i) : null)).filter(Boolean);
    if (missing.length) throw bad('پاسخ صحیح ' + missing.slice(0, 8).join('، ') + (missing.length > 8 ? ' و …' : '') + ' مشخص نشده.');
    // OCR output is edited by hand before this: make sure nothing half-read reaches the bank
    b.items.forEach((x, i) => {
      if (!x.text.trim() || x.options.length !== 4 || x.options.some((o) => (Array.isArray(o) ? !o[0]?.trim() || !o[1]?.trim() : !o.trim())))
        throw bad(`${label(x, i)} متن یا چهار گزینه‌ی کامل نداره.`);
    });
    const bank = bankKeys(db);
    const seen = new Map<string, string>();
    const dups: string[] = [];
    b.items.forEach((x, i) => {
      const k = normKey(x.text, x.options);
      if (k.length <= 8) return;
      if (bank.has(k)) dups.push(`${label(x, i)} (قبلاً در بانک با شناسه‌ی ${fa(bank.get(k)!)})`);
      else if (seen.has(k)) dups.push(`${label(x, i)} (همون ${seen.get(k)})`);
      else seen.set(k, label(x, i));
    });
    if (dups.length) throw bad('سؤال تکراری: ' + dups.slice(0, 6).join('، ') + (dups.length > 6 ? ' و …' : '') + '. تکراری‌ها رو از انتخاب دربیار.');
    const n = db.transaction(() => {
      const ids = b.items.map((q, i) => {
        const lid = lessonId(db, q.lesson);
        if (!lid || !(GRADES as readonly string[]).includes(q.grade)) throw bad(`درس یا مقطع ${label(q, i)} معتبر نیست.`);
        if (q.chapterId && !db.prepare('SELECT 1 FROM chapters WHERE id = ? AND grade = ? AND lesson_id = ?').get(q.chapterId, q.grade, lid)) throw bad(`فصل ${label(q, i)} زیر درس و مقطعش نیست.`);
        if (q.topicId && !(q.chapterId && db.prepare('SELECT 1 FROM topics WHERE id = ? AND chapter_id = ?').get(q.topicId, q.chapterId))) throw bad(`مبحث ${label(q, i)} زیر فصلش نیست.`);
        const difficulty = q.difficulty || b.difficulty;
        if (difficulty && !normDifficulty(difficulty)) throw bad('سطح دشواری معتبر نیست.');
        return insertQuestion(db, { ...q, answer: q.answer!, lessonId: lid, chapterId: q.chapterId ?? null, topicId: q.topicId ?? null, source: b.source, year: b.year, difficulty, pdfImport: imp.id, createdBy: req.staff!.id });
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
