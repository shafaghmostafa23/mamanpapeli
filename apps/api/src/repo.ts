// Data-access helpers and row → DTO mappers.
import {
  DEFAULT_DIFFICULTY_WEIGHTS,
  DEFAULT_QUESTION_YEARS,
  QUESTION_SOURCES,
  normSource,
  normYears,
  DEFAULT_FIELDS,
  DEFAULT_GRADE_WEIGHTS,
  GRADES,
  GRADUATE,
  TEXT_DEFAULTS,
  normDifficultyWeights,
  type AvatarCrop,
  type ExamKind,
  type SignupMode,
  type Taxonomy,
  jText,
  parseJ,
  type AdminQuestionDTO,
  type ChatMessage,
  type MentorCard,
  type NotificationDTO,
  type OptionValue,
  type PointsConfig,
  type ProfileRequestDTO,
  type QuestionDTO,
  type StaffDTO,
  type FormulaSnippets,
} from '@mp/shared';
import type { DB } from './db.ts';
import { push } from './push.ts';
import { j } from './db.ts';
import type { StaffRow } from './core.ts';

// ---------- settings ----------
export interface Settings {
  support: { tg: string; bale: string };
  difficultyWeights: Record<string, number>;
  gradeWeights: Record<string, number>;
  taxonomy: Taxonomy;
  /** admin overrides of popup / sheet texts (key → text) */
  texts: Record<string, string>;
  /** the admin's own formula buttons, per group (added after the built-in ones) */
  formulaSnippets: Partial<FormulaSnippets>;
  /** «منبع سؤال» choices, in the admin's order (anything typed for a question is added) */
  questionSources: string[];
  /** «سال سؤال» choices, newest first */
  questionYears: string[];
  /** student sign-up: open, or only after an admin approves (see membership.ts) */
  signupMode: SignupMode;
}
const SETTING_DEFAULTS: Settings = {
  support: { tg: 'mamanpapli_support', bale: 'mamanpapli' },
  difficultyWeights: DEFAULT_DIFFICULTY_WEIGHTS,
  gradeWeights: DEFAULT_GRADE_WEIGHTS,
  taxonomy: { fields: DEFAULT_FIELDS, grades: [...GRADES], graduate: true },
  texts: {},
  formulaSnippets: {},
  questionSources: [...QUESTION_SOURCES],
  questionYears: DEFAULT_QUESTION_YEARS,
  signupMode: 'open',
};
export function getSetting<K extends keyof Settings>(db: DB, key: K): Settings[K] {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  const v = r ? j(r.value, SETTING_DEFAULTS[key]) : SETTING_DEFAULTS[key];
  if (key === 'difficultyWeights') return normDifficultyWeights(v as Record<string, number>) as Settings[K];
  if (key === 'taxonomy') {
    const t = v as Taxonomy;
    const grades = GRADES.filter((g) => (t.grades ?? []).includes(g));
    return { fields: t.fields?.length ? t.fields : DEFAULT_FIELDS, grades: grades.length ? grades : [...GRADES], graduate: t.graduate !== false } as Settings[K];
  }
  return v;
}
/** Grades offered in sign-up: the active grades (+ «فارغ‌التحصیل» when enabled). */
export const signupGrades = (t: Taxonomy) => [...t.grades, ...(t.graduate ? [GRADUATE] : [])];
export const allTexts = (db: DB) => ({ ...TEXT_DEFAULTS, ...getSetting(db, 'texts') });
export function setSetting<K extends keyof Settings>(db: DB, key: K, value: Settings[K]) {
  db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    JSON.stringify(value),
  );
}

// ---------- lessons ----------
export interface LessonRow { id: number; name: string; seconds: number; acc_pts: number; spd_pts: number; sort: number; fields: string }
export const lessonFields = (l: LessonRow) => j<string[]>(l.fields, []);
/** Lessons a student of `field` can see ([] on the lesson = every field). */
export const lessonsForField = (db: DB, field: string | null) =>
  lessons(db).filter((l) => {
    const f = lessonFields(l);
    return !field || !f.length || f.includes(field);
  });
export const lessons = (db: DB) => db.prepare('SELECT * FROM lessons ORDER BY sort, id').all() as LessonRow[];
export function lessonId(db: DB, name: string): number | null {
  const r = db.prepare('SELECT id FROM lessons WHERE name = ?').get(name) as { id: number } | undefined;
  return r?.id ?? null;
}
export function pointsConfig(db: DB): PointsConfig {
  const L: PointsConfig['lessons'] = {};
  for (const l of lessons(db)) L[l.name] = { seconds: l.seconds, accPts: l.acc_pts, spdPts: l.spd_pts };
  return { lessons: L, difficultyWeights: getSetting(db, 'difficultyWeights') };
}

// ---------- uploads ----------
export const uploadUrl = (p: string | null | undefined): string | null => (p ? '/uploads/' + p.replace(/^\/+/, '') : null);

// ---------- questions ----------
export interface QuestionRow {
  id: number;
  grade: string;
  lesson_id: number;
  lesson: string;
  chapter_id: number | null;
  chapter: string | null;
  topic_id: number | null;
  topic: string | null;
  text: string;
  statements: string;
  options: string;
  cols: number | null;
  answer: number;
  explanation: string | null;
  figure: string | null;
  source: string | null;
  year: string | null;
  years?: string;
  difficulty: string | null;
  kind: string;
  answer_text: string | null;
  seconds: number | null;
  pdf_import: number | null;
  created_at: string;
  usage?: number;
}
export const Q_SELECT = /* sql */ `
  SELECT q.*, l.name AS lesson, c.name AS chapter, t.name AS topic
  FROM questions q
  JOIN lessons l ON l.id = q.lesson_id
  LEFT JOIN chapters c ON c.id = q.chapter_id
  LEFT JOIN topics t ON t.id = q.topic_id`;

/** a question's years (several), and the same as one line for display */
export function yearsOf(r: { year: string | null; years?: string }): { years: string[]; year: string | null } {
  const ys = normYears(j<string[]>(r.years ?? '[]', []).length ? j<string[]>(r.years ?? '[]', []) : [r.year]);
  return { years: ys, year: ys.length ? ys.join('، ') : null };
}
/** Adds a typed source / years to the admin's lists, so they're offered next time. */
export function rememberMeta(db: DB, source: string | null | undefined, years: string[] | null | undefined) {
  const src = normSource(source);
  const srcs = getSetting(db, 'questionSources');
  if (src && !srcs.includes(src)) setSetting(db, 'questionSources', [...srcs, src]);
  const ys = normYears(years);
  const have = getSetting(db, 'questionYears');
  if (ys.some((y) => !have.includes(y))) setSetting(db, 'questionYears', normYears([...have, ...ys]));
}

export function questionDTO(r: QuestionRow): QuestionDTO {
  return {
    id: r.id,
    grade: r.grade,
    lesson: r.lesson,
    chapter: r.chapter,
    topic: r.topic,
    text: r.text,
    statements: j<string[]>(r.statements, []),
    options: j<OptionValue[]>(r.options, []),
    cols: r.cols,
    figureUrl: r.figure ? (/^(https?:|\/|assets\/)/.test(r.figure) ? r.figure : uploadUrl(r.figure)) : null,
    source: r.source,
    ...yearsOf(r),
    difficulty: r.difficulty,
    kind: (r.kind === 'desc' ? 'desc' : 'mcq') as ExamKind,
    seconds: r.kind === 'desc' ? r.seconds : null,
  };
}
export function adminQuestionDTO(r: QuestionRow): AdminQuestionDTO {
  return {
    ...questionDTO(r),
    answer: r.answer,
    answerText: r.answer_text,
    explanation: r.explanation,
    pdf: r.pdf_import != null,
    usage: r.usage ?? 0,
    createdAt: r.created_at,
    chapterId: r.chapter_id,
    topicId: r.topic_id,
  };
}

// ---------- staff ----------
export function staffDTO(r: StaffRow): StaffDTO {
  return {
    id: r.id,
    name: r.name,
    phone: r.phone,
    role: r.role as StaffDTO['role'],
    tg: r.tg,
    bale: r.bale,
    photoUrl: uploadUrl(r.photo),
    access: j(r.access, { bank: 'none', app: 'none', team: 'none' }),
    scope: r.scope as StaffDTO['scope'],
    status: r.status as StaffDTO['status'],
    fields: j<string[]>(r.fields, []),
    title: r.title,
  };
}
export function mentorCard(r: StaffRow | undefined): MentorCard | null {
  if (!r) return null;
  const parts = r.name.trim().split(/\s+/);
  const last = parts.length > 1 ? parts[parts.length - 1] : parts[0];
  return {
    id: r.id,
    name: r.name,
    first: 'خانم ' + (last ?? ''),
    title: r.title || 'مشاور تحصیلی',
    ini: r.name.trim()[0] ?? '؟',
    photoUrl: uploadUrl(r.photo),
    tg: r.tg,
    bale: r.bale,
  };
}

// ---------- avatars ----------
export const avatarCrop = (s: string | null | undefined): AvatarCrop | null => {
  const c = j<AvatarCrop | null>(s ?? null, null);
  return c && [c.x, c.y, c.z, c.w, c.h].every((n) => typeof n === 'number' && isFinite(n)) ? c : null;
};

// ---------- student birth ----------
export const birthText = (b: string | null) => jText(b ? parseJ(b) : null);

// ---------- messages / notifications / requests ----------
export interface MessageRow { id: number; student_id: number; staff_id: number | null; from_student: number; text: string; read_at: string | null; created_at: string; by_name?: string | null }
export const messageDTO = (m: MessageRow): ChatMessage => ({
  id: m.id,
  fromStudent: !!m.from_student,
  by: m.by_name ? m.by_name.split(' ')[0]! : null,
  text: m.text,
  at: m.created_at,
  read: !!m.read_at,
});

export interface NotificationRow { id: number; kind: string; title: string; body: string; icon: string; read: number; created_at: string }
export const notificationDTO = (n: NotificationRow): NotificationDTO => ({
  id: n.id, title: n.title, body: n.body, icon: n.icon, kind: n.kind, read: !!n.read, at: n.created_at,
});
export function notify(db: DB, studentId: number, kind: string, title: string, body: string, icon: string) {
  db.prepare('INSERT INTO notifications(student_id, kind, title, body, icon) VALUES (?,?,?,?,?)').run(studentId, kind, title, body, icon);
  push(db, 'student', [studentId], { title, body, url: kind === 'message' ? '/?open=mentor' : '/?open=notifs', tag: kind });
}

export interface RequestRow { id: number; student_id: number; status: string; note: string; changes: string; reason: string | null; reviewer_id: number | null; created_at: string; reviewed_at: string | null; student_name?: string; reviewer_name?: string | null }
export const requestDTO = (r: RequestRow): ProfileRequestDTO => ({
  id: r.id,
  studentId: r.student_id,
  studentName: r.student_name,
  status: r.status as ProfileRequestDTO['status'],
  note: r.note,
  changes: j(r.changes, []),
  reason: r.reason,
  by: r.reviewer_name ?? null,
  at: r.created_at,
  reviewedAt: r.reviewed_at,
});

/** Student code shown on the profile («PP-48213»). */
export function nextStudentCode(db: DB): string {
  for (;;) {
    const code = 'PP-' + String(10000 + Math.floor(Math.random() * 90000));
    if (!db.prepare('SELECT 1 FROM students WHERE code = ?').get(code)) return code;
  }
}
