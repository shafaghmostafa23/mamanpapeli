// Exam engine: availability, building (random by grade weight), scoring and summaries.
import {
  COMBO_GRADE,
  GRADES,
  UNKNOWN_DIFFICULTY,
  apportion,
  computePoints,
  messageFor,
  negScore,
  rawScore,
  standardTime,
  type AvailabilityQuery,
  type AvailabilityResponse,
  type BuildExamBody,
  type ExamReview,
  type ExamSessionDTO,
  type ExamSummary,
  type ReviewItem,
} from '@mp/shared';
import type { DB } from './db.ts';
import { j, nowIso } from './db.ts';
import { bad, notFound } from './core.ts';
import { Q_SELECT, getSetting, pointsConfig, questionDTO, type QuestionRow } from './repo.ts';

export const MIN_TIME = 300;
export const MAX_COUNT = 50;

interface PoolQuery extends AvailabilityQuery { studentId?: number }

function poolWhere(q: PoolQuery, opts: { skipFacet?: 'src' | 'year' | 'diff' } = {}) {
  const where: string[] = ["q.status = 'approved'"];
  const args: unknown[] = [];
  const grades = q.grades?.length ? q.grades : [...GRADES];
  where.push(`q.grade IN (${grades.map(() => '?').join(',')})`);
  args.push(...grades);
  if (q.lessons?.length) {
    where.push(`l.name IN (${q.lessons.map(() => '?').join(',')})`);
    args.push(...q.lessons);
  }
  // chapter/topic only narrow a single-lesson exam
  if (q.lessons?.length === 1 && q.chapter) {
    where.push('c.name = ?');
    args.push(q.chapter);
    if (q.topic) {
      where.push('t.name = ?');
      args.push(q.topic);
    }
  }
  const F = q.filters;
  if (F?.src?.length && opts.skipFacet !== 'src') {
    where.push(`q.source IN (${F.src.map(() => '?').join(',')})`);
    args.push(...F.src);
  }
  if (F?.year?.length && opts.skipFacet !== 'year') {
    where.push(`q.year IN (${F.year.map(() => '?').join(',')})`);
    args.push(...F.year);
  }
  if (F?.diff?.length && opts.skipFacet !== 'diff') {
    const known = F.diff.filter((d) => d !== UNKNOWN_DIFFICULTY);
    const parts: string[] = [];
    if (known.length) {
      parts.push(`q.difficulty IN (${known.map(() => '?').join(',')})`);
      args.push(...known);
    }
    if (F.diff.includes(UNKNOWN_DIFFICULTY)) parts.push('q.difficulty IS NULL');
    where.push('(' + parts.join(' OR ') + ')');
  }
  return { sql: where.join(' AND '), args };
}

export function availability(db: DB, q: AvailabilityQuery): AvailabilityResponse {
  const base = `FROM questions q JOIN lessons l ON l.id = q.lesson_id LEFT JOIN chapters c ON c.id = q.chapter_id LEFT JOIN topics t ON t.id = q.topic_id`;
  // per-grade counts are shown for all three grades, even unselected ones
  const all = poolWhere({ ...q, grades: [...GRADES] });
  const byGradeRows = db.prepare(`SELECT q.grade g, COUNT(*) n ${base} WHERE ${all.sql} GROUP BY q.grade`).all(...all.args) as { g: string; n: number }[];
  const byGrade: Record<string, number> = Object.fromEntries(GRADES.map((g) => [g, 0]));
  byGradeRows.forEach((r) => (byGrade[r.g] = r.n));
  const sel = poolWhere(q);
  const total = (db.prepare(`SELECT COUNT(*) n ${base} WHERE ${sel.sql}`).get(...sel.args) as { n: number }).n;
  const facet = (col: string, k: 'src' | 'year' | 'diff') => {
    const w = poolWhere(q, { skipFacet: k });
    const rows = db.prepare(`SELECT ${col} v, COUNT(*) n ${base} WHERE ${w.sql} GROUP BY ${col}`).all(...w.args) as { v: string | null; n: number }[];
    return Object.fromEntries(rows.map((r) => [r.v ?? (k === 'diff' ? UNKNOWN_DIFFICULTY : ''), r.n]));
  };
  // chapters for a single lesson (structure, not question counts)
  let chapters: AvailabilityResponse['chapters'] = [];
  if (q.lessons?.length === 1) {
    const grades = q.grades?.length ? q.grades : [...GRADES];
    const rows = db
      .prepare(
        `SELECT c.name cn, t.name tn FROM chapters c JOIN lessons l ON l.id = c.lesson_id LEFT JOIN topics t ON t.chapter_id = c.id
         WHERE l.name = ? AND c.grade IN (${grades.map(() => '?').join(',')}) ORDER BY c.grade, c.sort, c.id, t.sort, t.id`,
      )
      .all(q.lessons[0], ...grades) as { cn: string; tn: string | null }[];
    const m = new Map<string, string[]>();
    rows.forEach((r) => {
      if (!m.has(r.cn)) m.set(r.cn, []);
      if (r.tn && !m.get(r.cn)!.includes(r.tn)) m.get(r.cn)!.push(r.tn);
    });
    chapters = [...m.entries()].map(([name, topics]) => ({ name, topics }));
  }
  return {
    total,
    byGrade,
    facets: { src: facet('q.source', 'src'), year: facet('q.year', 'year'), diff: facet('q.difficulty', 'diff') },
    chapters,
  };
}

function shuffle<T>(a: T[]): T[] {
  const x = [...a];
  for (let i = x.length - 1; i > 0; i--) {
    const k = Math.floor(Math.random() * (i + 1));
    [x[i], x[k]] = [x[k]!, x[i]!];
  }
  return x;
}

/**
 * Picks `count` questions. Mixed-grade exams are split by the admin's grade weights
 * (renormalised over the selected grades); lessons share each grade's quota equally.
 * Questions this student hasn't seen yet are preferred. Shortfalls are refilled from
 * the rest of the pool so the exam always has `count` questions when the pool allows.
 */
export function pickQuestions(db: DB, studentId: number, b: BuildExamBody): number[] {
  const grades = b.grades.length ? b.grades : [...GRADES];
  const gw = getSetting(db, 'gradeWeights');
  const gq = apportion(b.count, grades.map((g) => gw[g] ?? 1));
  const w = poolWhere(b);
  const rows = db
    .prepare(
      `SELECT q.id, q.grade, l.name lesson,
         (SELECT COUNT(*) FROM exam_items ei JOIN exams e ON e.id = ei.exam_id WHERE ei.question_id = q.id AND e.student_id = ?) seen
       FROM questions q JOIN lessons l ON l.id = q.lesson_id LEFT JOIN chapters c ON c.id = q.chapter_id LEFT JOIN topics t ON t.id = q.topic_id
       WHERE ${w.sql}`,
    )
    .all(studentId, ...w.args) as { id: number; grade: string; lesson: string; seen: number }[];
  const ordered = (xs: typeof rows) => shuffle(xs).sort((a, c) => a.seen - c.seen);
  const picked = new Set<number>();
  grades.forEach((g, gi) => {
    const ls = b.lessons;
    const lq = apportion(gq[gi]!, ls.map(() => 1));
    ls.forEach((l, li) => {
      ordered(rows.filter((r) => r.grade === g && r.lesson === l))
        .slice(0, lq[li])
        .forEach((r) => picked.add(r.id));
    });
  });
  if (picked.size < b.count) {
    for (const r of ordered(rows.filter((r) => !picked.has(r.id)))) {
      if (picked.size >= b.count) break;
      picked.add(r.id);
    }
  }
  return shuffle([...picked]);
}

export function gradeLabel(grades: string[]): string {
  return grades.length === GRADES.length ? COMBO_GRADE : grades.join('، ');
}

export function buildExam(db: DB, studentId: number, b: BuildExamBody): number {
  const errs: Record<string, string> = {};
  const name = (b.name ?? '').trim();
  if (!name) errs.name = 'یه اسم برای آزمونت بنویس.';
  else if (name.length > 40) errs.name = 'نام آزمون حداکثر ۴۰ کاراکتره.';
  if (!(b.goal ?? '').trim()) errs.goal = 'هدفت از این آزمون چیه؟ یه جمله کافیه.';
  if (!b.lessons?.length) errs.lesson = 'حداقل یه درس انتخاب کن.';
  if (!b.grades?.length) errs.grade = 'حداقل یه مقطع لازمه';
  if (!(b.count >= 1 && b.count <= MAX_COUNT)) errs.count = 'تعداد سؤال باید بین ۱ و ۵۰ باشه.';
  if (Object.keys(errs).length) throw bad(Object.values(errs)[0]!, errs);
  const grades = GRADES.filter((g) => b.grades.includes(g));
  const ids = pickQuestions(db, studentId, { ...b, grades });
  if (ids.length < b.count) {
    throw bad('سؤال کافی برای این انتخاب نیست', { count: String(ids.length) });
  }
  const cfg = pointsConfig(db);
  const qLessons = db
    .prepare(`SELECT l.name FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE q.id IN (${ids.map(() => '?').join(',')})`)
    .all(...ids) as { name: string }[];
  const std = standardTime(cfg, qLessons.map((r) => r.name));
  const single = b.lessons.length === 1;
  const tx = db.transaction(() => {
    const r = db
      .prepare(
        `INSERT INTO exams(student_id, name, goal, grade_label, grades, lessons, chapter, topic, filters, n, std, min_time)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        studentId,
        name,
        b.goal.trim(),
        gradeLabel(grades),
        JSON.stringify(grades),
        JSON.stringify(b.lessons),
        single ? b.chapter || null : null,
        single && b.chapter ? b.topic || null : null,
        b.filters ? JSON.stringify(b.filters) : null,
        ids.length,
        std,
        Math.min(MIN_TIME, std),
      );
    const id = Number(r.lastInsertRowid);
    const ins = db.prepare('INSERT INTO exam_items(exam_id, idx, question_id) VALUES (?,?,?)');
    ids.forEach((qid, i) => ins.run(id, i, qid));
    return id;
  });
  return tx();
}

export interface ExamRow {
  id: number; student_id: number; name: string; goal: string; grade_label: string; grades: string; lessons: string;
  chapter: string | null; topic: string | null; filters: string | null; n: number; std: number; min_time: number;
  status: string; elapsed: number; c: number | null; w: number | null; b: number | null; acc_pts: number | null;
  spd_pts: number | null; avg_weight: number | null; msg: string | null; hidden: number; created_at: string;
  started_at: string | null; finished_at: string | null;
}

export function getExam(db: DB, id: number, studentId?: number): ExamRow {
  const e = db.prepare('SELECT * FROM exams WHERE id = ?').get(id) as ExamRow | undefined;
  if (!e || (studentId != null && e.student_id !== studentId)) throw notFound('آزمون پیدا نشد.');
  return e;
}

function itemsOf(db: DB, examId: number) {
  const rows = db
    .prepare(`${Q_SELECT} JOIN exam_items ei ON ei.question_id = q.id WHERE ei.exam_id = ? ORDER BY ei.idx`)
    .all(examId) as (QuestionRow & { idx: number; exam_answer?: number })[];
  const ans = db.prepare('SELECT idx, answer FROM exam_items WHERE exam_id = ? ORDER BY idx').all(examId) as { idx: number; answer: number | null }[];
  return rows.map((r, i) => ({ q: r, user: ans[i]?.answer ?? null }));
}

export function sessionDTO(db: DB, e: ExamRow): ExamSessionDTO {
  const it = itemsOf(db, e.id);
  return {
    id: e.id,
    name: e.name,
    goal: e.goal,
    gradeLabel: e.grade_label,
    lessons: j(e.lessons, []),
    chapter: e.chapter,
    topic: e.topic,
    n: e.n,
    std: e.std,
    min: e.min_time,
    questions: it.map((x) => questionDTO(x.q)),
    answers: it.map((x) => x.user),
    elapsed: e.elapsed,
    status: e.status as ExamSessionDTO['status'],
  };
}

export function saveProgress(db: DB, e: ExamRow, answers: (number | null)[], elapsed: number) {
  if (e.status === 'finished') throw bad('این آزمون تموم شده.');
  const up = db.prepare('UPDATE exam_items SET answer = ? WHERE exam_id = ? AND idx = ?');
  db.transaction(() => {
    answers.slice(0, e.n).forEach((a, i) => up.run(a != null && a >= 0 && a <= 3 ? a : null, e.id, i));
    db.prepare(`UPDATE exams SET status = 'running', elapsed = ?, started_at = COALESCE(started_at, ?) WHERE id = ?`).run(
      Math.max(0, Math.round(elapsed)),
      nowIso(),
      e.id,
    );
  })();
}

export function submitExam(db: DB, e: ExamRow, answers: (number | null)[], elapsed: number) {
  saveProgress(db, e, answers, elapsed);
  const it = itemsOf(db, e.id);
  let c = 0;
  let w = 0;
  const scored = it.map((x) => {
    const ok = x.user != null && x.user === x.q.answer;
    if (x.user != null) ok ? c++ : w++;
    return { lesson: x.q.lesson, difficulty: x.q.difficulty, correct: ok };
  });
  const time = Math.max(1, Math.round(elapsed));
  const p = computePoints(scored, time, pointsConfig(db));
  const neg = negScore(c, w, e.n);
  const msg = messageFor(neg, e.id);
  db.prepare(
    `UPDATE exams SET status='finished', c=?, w=?, b=?, acc_pts=?, spd_pts=?, avg_weight=?, std=?, elapsed=?, msg=?, finished_at=? WHERE id=?`,
  ).run(c, w, e.n - c - w, p.acc, p.spd, p.avgWeight, p.std, time, JSON.stringify(msg), nowIso(), e.id);
  return { msg, neg };
}

export function summaryDTO(db: DB, e: ExamRow): ExamSummary {
  const it = itemsOf(db, e.id);
  const per = new Map<string, { n: number; c: number; w: number }>();
  it.forEach((x) => {
    const p = per.get(x.q.lesson) ?? { n: 0, c: 0, w: 0 };
    p.n++;
    if (x.user != null) x.user === x.q.answer ? p.c++ : p.w++;
    per.set(x.q.lesson, p);
  });
  const c = e.c ?? 0;
  const w = e.w ?? 0;
  return {
    id: e.id,
    name: e.name,
    goal: e.goal,
    gradeLabel: e.grade_label,
    lessons: j(e.lessons, []),
    chapter: e.chapter,
    n: e.n,
    c,
    w,
    b: e.b ?? e.n - c - w,
    time: e.elapsed,
    neg: negScore(c, w, e.n),
    raw: rawScore(c, e.n),
    points: { acc: e.acc_pts ?? 0, spd: e.spd_pts ?? 0, total: (e.acc_pts ?? 0) + (e.spd_pts ?? 0) },
    avgWeight: e.avg_weight ?? 1,
    std: e.std,
    finishedAt: e.finished_at ?? e.created_at,
    perLesson: [...per.entries()].map(([lesson, p]) => ({ lesson, n: p.n, c: p.c, w: p.w, b: p.n - p.c - p.w })),
  };
}

export function reviewDTO(db: DB, e: ExamRow): ExamReview {
  const it = itemsOf(db, e.id);
  const items: ReviewItem[] = it.map((x) => ({
    question: questionDTO(x.q),
    answer: x.q.answer,
    explanation: x.q.explanation,
    user: x.user,
  }));
  return { ...summaryDTO(db, e), items };
}

export function finishedExams(db: DB, studentId: number, includeHidden = false): ExamRow[] {
  return db
    .prepare(
      `SELECT * FROM exams WHERE student_id = ? AND status = 'finished' ${includeHidden ? '' : 'AND hidden = 0'} ORDER BY finished_at`,
    )
    .all(studentId) as ExamRow[];
}

export function studentPoints(db: DB, studentId: number, since?: string) {
  const r = db
    .prepare(
      `SELECT COALESCE(SUM(acc_pts),0) a, COALESCE(SUM(spd_pts),0) s FROM exams WHERE student_id = ? AND status='finished' ${since ? 'AND finished_at >= ?' : ''}`,
    )
    .get(...(since ? [studentId, since] : [studentId])) as { a: number; s: number };
  return { acc: r.a, spd: r.s, total: r.a + r.s };
}
