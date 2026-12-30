// Exam engine: availability, building (random by grade weight), scoring and summaries.
import {
  isCombinedName,
  lessonLabel,
  splitLessonKey,
  splitTopicKey,
  COMBO_GRADE,
  GRADES,
  UNKNOWN_DIFFICULTY,
  apportion,
  computePoints,
  messageFor,
  negScore,
  rawScore,
  itemsTime,
  type AvailabilityQuery,
  type AvailabilityResponse,
  type BuildExamBody,
  type ChapterInfo,
  type ExamKind,
  type LessonPick,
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
export const MAX_COUNT = 300;

const BASE = `FROM questions q JOIN lessons l ON l.id = q.lesson_id LEFT JOIN chapters c ON c.id = q.chapter_id LEFT JOIN topics t ON t.id = q.topic_id`;
const IN = (n: number) => Array(n).fill('?').join(',');

/**
 * The lessons of an exam with their own chapter / topic / difficulty, in the student's order.
 * Built from `per` when sent; older clients send `lessons` + a single-lesson chapter/topic and a global difficulty filter.
 */
export function picksOf(q: AvailabilityQuery): LessonPick[] {
  const lessons = [...new Set(q.lessons ?? [])];
  const per = new Map((q.per ?? []).map((p) => [p.lesson, p]));
  const gDiff = q.filters?.diff ?? [];
  const uniq = (a: (string | null | undefined)[]) => [...new Set(a.filter((x): x is string => !!x && !!x.trim()))];
  return lessons.map((lesson) => {
    const p = per.get(lesson);
    const legacy = lessons.length === 1 && !p ? { chapter: q.chapter ?? null, topic: q.chapter ? (q.topic ?? null) : null } : {};
    const chapters = uniq(p?.chapters?.length ? p.chapters : [p?.chapter ?? legacy.chapter]);
    const topics = chapters.length ? uniq(p?.topics?.length ? p.topics : [p?.topic ?? legacy.topic]) : [];
    return { lesson, chapters, topics, diff: p?.diff?.length ? p.diff : gDiff };
  });
}

function diffSql(diff: string[], args: unknown[]): string | null {
  if (!diff.length) return null;
  const known = diff.filter((d) => d !== UNKNOWN_DIFFICULTY);
  const parts: string[] = [];
  if (known.length) {
    parts.push(`q.difficulty IN (${IN(known.length)})`);
    args.push(...known);
  }
  if (diff.includes(UNKNOWN_DIFFICULTY)) parts.push('q.difficulty IS NULL');
  return '(' + parts.join(' OR ') + ')';
}

function poolWhere(q: AvailabilityQuery, opts: { skipFacet?: 'src' | 'year' | 'diff'; only?: string; allGrades?: boolean } = {}) {
  const where: string[] = ["q.status = 'approved'", 'q.kind = ?'];
  const args: unknown[] = [q.kind === 'desc' ? 'desc' : 'mcq'];
  const grades = opts.allGrades || !q.grades?.length ? [...GRADES] : q.grades;
  where.push(`q.grade IN (${IN(grades.length)})`);
  args.push(...grades);
  // questions marked for some fields only reach students of those fields
  if (q.field) {
    where.push("(q.fields = '[]' OR q.fields LIKE ?)");
    args.push('%' + JSON.stringify(q.field) + '%');
  }
  const picks = picksOf(q).filter((p) => !opts.only || p.lesson === opts.only);
  if (picks.length) {
    const ors = picks.map((p) => {
      const c: string[] = ['l.name = ?'];
      const lk = splitLessonKey(p.lesson);
      args.push(lk.lesson);
      if (lk.grade) {
        c.push('q.grade = ?');
        args.push(lk.grade);
      }
      if (p.chapters?.length) {
        // each chapter on its own: the topics picked in it, or the whole chapter (its «ترکیبی»,
        // including questions tagged with the chapter only). Older clients send bare topic names,
        // which keep the old meaning: those topics in any chosen chapter.
        const keyed = (p.topics ?? []).map(splitTopicKey);
        const bare = keyed.filter((k) => k.chapter == null).map((k) => k.topic);
        if (bare.length) {
          c.push(`c.name IN (${IN(p.chapters.length)})`, `t.name IN (${IN(bare.length)})`);
          args.push(...p.chapters, ...bare);
        } else {
          const parts = p.chapters.map((ch) => {
            const tps = keyed.filter((k) => k.chapter === ch).map((k) => k.topic);
            args.push(ch, ...tps);
            return tps.length ? `(c.name = ? AND t.name IN (${IN(tps.length)}))` : '(c.name = ?)';
          });
          c.push('(' + parts.join(' OR ') + ')');
        }
      }
      if (opts.skipFacet !== 'diff') {
        const d = diffSql(p.diff ?? [], args);
        if (d) c.push(d);
      }
      return '(' + c.join(' AND ') + ')';
    });
    where.push('(' + ors.join(' OR ') + ')');
  }
  const F = q.filters;
  if (F?.src?.length && opts.skipFacet !== 'src') {
    where.push(`q.source IN (${IN(F.src.length)})`);
    args.push(...F.src);
  }
  if (F?.year?.length && opts.skipFacet !== 'year') {
    where.push(`EXISTS (SELECT 1 FROM json_each(q.years) yy WHERE yy.value IN (${IN(F.year.length)}))`);
    args.push(...F.year);
  }
  return { sql: where.join(' AND '), args };
}

function chaptersOf(db: DB, lesson: string, grades: string[]): ChapterInfo[] {
  const rows = db
    .prepare(
      `SELECT c.name cn, t.name tn FROM chapters c JOIN lessons l ON l.id = c.lesson_id LEFT JOIN topics t ON t.chapter_id = c.id
       WHERE l.name = ? AND c.grade IN (${IN(grades.length)}) ORDER BY c.grade, c.sort, c.id, t.sort, t.id`,
    )
    .all(lesson, ...grades) as { cn: string; tn: string | null }[];
  const m = new Map<string, string[]>();
  rows.forEach((r) => {
    if (isCombinedName(r.cn)) return; // the app adds «ترکیبی» itself
    if (!m.has(r.cn)) m.set(r.cn, []);
    if (r.tn && !isCombinedName(r.tn) && !m.get(r.cn)!.includes(r.tn)) m.get(r.cn)!.push(r.tn);
  });
  return [...m.entries()].map(([name, topics]) => ({ name, topics }));
}

export function availability(db: DB, q: AvailabilityQuery): AvailabilityResponse {
  const count = (w: { sql: string; args: unknown[] }) => (db.prepare(`SELECT COUNT(*) n ${BASE} WHERE ${w.sql}`).get(...w.args) as { n: number }).n;
  // per-grade counts are shown for all three grades, even unselected ones
  const all = poolWhere(q, { allGrades: true });
  const byGradeRows = db.prepare(`SELECT q.grade g, COUNT(*) n ${BASE} WHERE ${all.sql} GROUP BY q.grade`).all(...all.args) as { g: string; n: number }[];
  const byGrade: Record<string, number> = Object.fromEntries(GRADES.map((g) => [g, 0]));
  byGradeRows.forEach((r) => (byGrade[r.g] = r.n));
  const total = q.lessons?.length ? count(poolWhere(q)) : 0;
  const facet = (col: string, k: 'src' | 'year' | 'diff', only?: string) => {
    const w = poolWhere(q, { skipFacet: k, only });
    const rows = db.prepare(`SELECT ${col} v, COUNT(*) n ${BASE} WHERE ${w.sql} GROUP BY ${col}`).all(...w.args) as { v: string | null; n: number }[];
    return Object.fromEntries(rows.map((r) => [r.v ?? (k === 'diff' ? UNKNOWN_DIFFICULTY : ''), r.n]));
  };
  // a question set in two years counts under each of them
  const yearFacet = () => {
    const w = poolWhere(q, { skipFacet: 'year' });
    const rows = db.prepare(`SELECT yy.value v, COUNT(*) n ${BASE} JOIN json_each(q.years) yy WHERE ${w.sql} GROUP BY yy.value`).all(...w.args) as { v: string; n: number }[];
    return Object.fromEntries(rows.map((r) => [r.v, r.n]));
  };
  const grades = q.grades?.length ? q.grades : [...GRADES];
  const picks = picksOf(q);
  const byLesson: Record<string, number> = {};
  const diffByLesson: Record<string, Record<string, number>> = {};
  const chaptersByLesson: Record<string, ChapterInfo[]> = {};
  for (const p of picks) {
    const lk = splitLessonKey(p.lesson);
    byLesson[p.lesson] = count(poolWhere(q, { only: p.lesson }));
    diffByLesson[p.lesson] = facet('q.difficulty', 'diff', p.lesson);
    chaptersByLesson[p.lesson] = chaptersOf(db, lk.lesson, lk.grade ? [lk.grade] : grades);
  }
  // where each lesson exists: a grade with chapters or questions of this kind
  const lessonGrades: Record<string, string[]> = {};
  const lg = db
    .prepare(
      `SELECT l.name n, c.grade g FROM chapters c JOIN lessons l ON l.id = c.lesson_id
       UNION SELECT l.name n, q.grade g FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE q.status = 'approved' AND q.kind = ?`,
    )
    .all(q.kind === 'desc' ? 'desc' : 'mcq') as { n: string; g: string }[];
  for (const r of lg) (lessonGrades[r.n] ??= []).push(r.g);
  for (const k of Object.keys(lessonGrades)) lessonGrades[k] = GRADES.filter((g) => lessonGrades[k]!.includes(g));
  return {
    total,
    byGrade,
    byLesson,
    facets: q.lessons?.length
      ? { src: facet('q.source', 'src'), year: yearFacet(), diff: facet('q.difficulty', 'diff') }
      : { src: {}, year: {}, diff: {} },
    chapters: picks.length === 1 ? chaptersByLesson[picks[0]!.lesson]! : [],
    chaptersByLesson,
    diffByLesson,
    lessonGrades,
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

type Candidate={id:number;grade:string;lesson:string};
const pools=new WeakMap<DB,{revision:number;until:number;rows:number;entries:Map<string,Candidate[]>}>();
function candidates(db:DB,w:ReturnType<typeof poolWhere>){
  const {revision}=db.prepare('SELECT revision FROM curriculum_revision WHERE id=1').get() as {revision:number};
  let cache=pools.get(db);
  if(!cache || cache.revision!==revision || cache.until<=Date.now()){
    cache={revision,until:Date.now()+30000,rows:0,entries:new Map()};
    pools.set(db,cache);
  }
  const key=JSON.stringify([w.sql,w.args]);
  const hit=cache.entries.get(key);
  if(hit)return hit;
  const rows=db.prepare(`SELECT q.id,q.grade,l.name lesson ${BASE} WHERE ${w.sql}`).all(...w.args) as Candidate[];
  if(cache.entries.size<32 && cache.rows+rows.length<=40000 && key.length<=8192){
    cache.entries.set(key,rows);
    cache.rows+=rows.length;
  }
  return rows;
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
  const rows=candidates(db,w);
  // Keep student history request-local, including unfinished exams.
  const history=db.prepare(`SELECT ei.question_id id,COUNT(*) n FROM exams e
    JOIN exam_items ei ON ei.exam_id=e.id WHERE e.student_id=? GROUP BY ei.question_id`)
    .all(studentId) as {id:number;n:number}[];
  const seen=new Map(history.map(r=>[r.id,r.n]));
  const ordered=(xs:Candidate[])=>history.length
    ? shuffle(xs).sort((a,c)=>(seen.get(a.id)??0)-(seen.get(c.id)??0))
    : shuffle(xs);
  const picked = new Set<number>();
  const ls = picksOf(b).map((p) => splitLessonKey(p.lesson));
  // a grade gets its share only if some chosen lesson is in it («ریاضی دوازدهم» is only in دوازدهم)
  const used = grades.filter((g) => ls.some((p) => !p.grade || p.grade === g));
  const uq = apportion(b.count, used.map((g) => gw[g] ?? 1));
  used.forEach((g, gi) => {
    const mine = ls.filter((p) => !p.grade || p.grade === g);
    const lq = apportion(uq[gi]!, mine.map(() => 1));
    mine.forEach((p, li) => {
      ordered(rows.filter((r) => r.grade === g && r.lesson === p.lesson))
        .slice(0, lq[li])
        .forEach((r) => picked.add(r.id));
    });
  });
  void gq;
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
  if (!b.lessons?.length) errs.lesson = 'حداقل یه درس انتخاب کن.';
  if (!b.grades?.length) errs.grade = 'حداقل یه مقطع لازمه';
  if (!(Number.isInteger(b.count) && b.count >= 1 && b.count <= MAX_COUNT)) errs.count = 'تعداد سؤال باید بین ۱ و ۳۰۰ باشه.';
  if (Object.keys(errs).length) throw bad(Object.values(errs)[0]!, errs);
  const kind: ExamKind = b.kind === 'desc' ? 'desc' : 'mcq';
  const mode = kind === 'mcq' && b.mode === 'practice' ? 'practice' : 'timed';
  const grades = GRADES.filter((g) => b.grades.includes(g));
  if (!grades.length) throw bad('مقطع معتبر نیست.', { grade: 'مقطع معتبر نیست.' });
  const per = picksOf(b);
  const body = { ...b, kind, grades, per };
  const ids = pickQuestions(db, studentId, body);
  if (ids.length < b.count) {
    throw bad('سؤال کافی برای این انتخاب نیست', { count: String(ids.length) });
  }
  const cfg = pointsConfig(db);
  const qs = db
    .prepare(`SELECT l.name lesson, q.kind, q.seconds FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE q.id IN (${IN(ids.length)})`)
    .all(...ids) as { lesson: string; kind: string; seconds: number | null }[];
  const std = itemsTime(cfg, qs.map((r) => ({ lesson: r.lesson, seconds: r.kind === 'desc' ? r.seconds : null })));
  const one = per.length === 1 ? per[0]! : null;
  const tx = db.transaction(() => {
    const r = db
      .prepare(
        `INSERT INTO exams(student_id, kind, mode, name, goal, grade_label, grades, lessons, chapter, topic, filters, per, n, std, min_time)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        studentId,
        kind,
        mode,
        name,
        (b.goal ?? '').trim(),
        gradeLabel(grades),
        JSON.stringify(grades),
        JSON.stringify(per.map((p) => lessonLabel(p.lesson))),
        one?.chapters?.length ? one.chapters.join('، ') : null,
        one?.topics?.length ? one.topics.map((k) => splitTopicKey(k).topic).join('، ') : null,
        b.filters ? JSON.stringify(b.filters) : null,
        JSON.stringify(per),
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
  id: number; student_id: number; kind: string; mode: string; per: string | null; name: string; goal: string; grade_label: string; grades: string; lessons: string;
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
  // the answer comes with its own item, so an item whose question was deleted can't shift the rest
  const rows = db
    .prepare(`${Q_SELECT.replace('SELECT q.*', 'SELECT q.*, ei.answer AS ei_answer')} JOIN exam_items ei ON ei.question_id = q.id WHERE ei.exam_id = ? ORDER BY ei.idx`)
    .all(examId) as (QuestionRow & { ei_answer: number | null })[];
  return rows.map((r) => ({ q: r, user: r.ei_answer ?? null }));
}

export function sessionDTO(db: DB, e: ExamRow): ExamSessionDTO {
  const it = itemsOf(db, e.id);
  const desc = e.kind === 'desc';
  const practice = e.mode === 'practice';
  return {
    id: e.id,
    kind: desc ? 'desc' : 'mcq',
    mode: practice ? 'practice' : 'timed',
    // practice shows the key after each question, so the client needs it up front
    keys: it.map((x) => (practice ? x.q.answer : null)),
    explanations: it.map((x) => (practice ? x.q.explanation : null)),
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
    answerTexts: it.map((x) => (desc ? (x.q.answer_text ?? '') : null)),
    answers: it.map((x) => x.user),
    elapsed: e.elapsed,
    status: e.status as ExamSessionDTO['status'],
  };
}

export function saveProgress(db: DB, e: ExamRow, answers: (number | null)[], elapsed: number) {
  if (e.status === 'finished') throw bad('این آزمون تموم شده.');
  const up = db.prepare('UPDATE exam_items SET answer = ? WHERE exam_id = ? AND idx = ?');
  const max = e.kind === 'desc' ? 1 : 3; // descriptive: 1 = solved correctly, 0 = wrong
  db.transaction(() => {
    answers.slice(0, e.n).forEach((a, i) => up.run(a != null && Number.isInteger(a) && a >= 0 && a <= max ? a : null, e.id, i));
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
    return { lesson: x.q.lesson, difficulty: x.q.difficulty, correct: ok, seconds: x.q.kind === 'desc' ? x.q.seconds : null };
  });
  const time = Math.max(1, Math.round(elapsed));
  const p = computePoints(scored, time, pointsConfig(db));
  // practice exams have no timer: no speed points
  if (e.mode === 'practice') p.spd = 0;
  const neg = scoreOf(e.kind, c, w, e.n);
  const msg = messageFor(neg, e.id);
  db.prepare(
    `UPDATE exams SET status='finished', c=?, w=?, b=?, acc_pts=?, spd_pts=?, avg_weight=?, std=?, elapsed=?, msg=?, finished_at=? WHERE id=?`,
  ).run(c, w, e.n - c - w, p.acc, p.spd, p.avgWeight, p.std, time, JSON.stringify(msg), nowIso(), e.id);
  return { msg, neg };
}

/** Mcq exams use negative marking (3 wrong cancel 1 right); self-graded descriptive exams don't. */
export const scoreOf = (kind: string, c: number, w: number, n: number) => (kind === 'desc' ? rawScore(c, n) : negScore(c, w, n));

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
    kind: e.kind === 'desc' ? 'desc' : 'mcq',
    mode: e.mode === 'practice' ? 'practice' : 'timed',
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
    neg: scoreOf(e.kind, c, w, e.n),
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
    answerText: x.q.answer_text,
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
