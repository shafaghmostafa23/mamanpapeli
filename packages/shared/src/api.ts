// REST contract for /api/v1 — DTOs shared by the API and both clients.
import type { AccessArea, AccessLevel, ExamKind, ExamMode, Role, StudentScope, LessonSettings } from './constants.ts';
import type { OptionValue } from './question.ts';
import type { JDate } from './jalali.ts';

export interface ApiError { error: string; message: string; fields?: Record<string, string> }

// ---------- auth ----------
export interface StudentSignup { name: string; phone: string; password: string; birth: JDate; grade: string; field: string }
export interface LoginBody { phone: string; password: string }
export interface AuthResponse<U> { token: string; user: U }

// ---------- student ----------
export interface StudentProfile {
  id: number;
  code: string; // PP-48213
  name: string;
  phone: string;
  birth: string; // display text «۱۴ مهر ۱۳۸۷»
  birthJ: JDate | null;
  grade: string;
  field: string;
  school: string;
  avatarUrl: string | null;
  avatarCrop: AvatarCrop | null;
  mentor: MentorCard | null;
  points: { acc: number; spd: number; total: number };
}
/** Which part of the profile photo is shown: focal point (0..1) of the image at the centre, zoom ≥ 1, image size. */
export interface AvatarCrop { x: number; y: number; z: number; w: number; h: number }

export interface MentorCard {
  id: number;
  name: string;
  first: string; // «خانم امیری»
  title: string;
  ini: string;
  photoUrl: string | null;
  tg: string;
  bale: string;
}

export interface AppConfig {
  support: { tg: string; bale: string };
  lessons: LessonInfo[];
  difficultyWeights: Record<string, number>;
  gradeWeights: Record<string, number>;
  assets: Record<string, string | null>; // slot id → live url (null = bundled default)
  sources: string[];
  years: string[];
  /** fields (رشته) and grades (مقطع) offered in sign-up and the builder; managed in the admin */
  fields: string[];
  grades: string[];
  signupGrades: string[];
  /** popup / sheet / intro texts (admin overrides merged over the defaults) */
  texts: Record<string, string>;
  /** how many questions of each kind the bank has */
  kinds: Record<ExamKind, number>;
  /** student sign-up: «open» (anyone signs up) or «approval» (name + phone, then an admin approves) */
  signupMode: SignupMode;
}
export type SignupMode = 'open' | 'approval';
/**
 * Where a phone number stands (sign-in and approval sign-up):
 * active = has an account (password) · approved = may finish sign-up (set a password) ·
 * pending = waiting for an admin · rejected = refused · none = unknown number
 */
export type PhoneState = 'active' | 'approved' | 'pending' | 'rejected' | 'none';
/** Admin → «درخواست‌های عضویت»: a sign-up request, or a student an admin added before they signed up. */
export interface StudentRequestDTO {
  id: number;
  name: string;
  phone: string;
  status: 'pending' | 'approved' | 'rejected';
  /** app = the student asked from the app · admin = added by the team */
  origin: 'app' | 'admin';
  grade: string | null;
  field: string | null;
  mentorId: number | null;
  mentorName: string | null;
  createdAt: string;
  decidedAt: string | null;
  deciderName: string | null;
}
export interface LessonInfo extends LessonSettings { name: string; fields: string[] }

/** Admin → Structure: fields, active grades and whether «فارغ‌التحصیل» is offered in sign-up. */
export interface Taxonomy { fields: string[]; grades: string[]; graduate: boolean }

export interface StructureNode {
  grade: string;
  lesson: string;
  chapters: { id: number; name: string; topics: { id: number; name: string }[] }[];
}

// ---------- questions ----------
export interface QuestionDTO {
  id: number;
  grade: string;
  lesson: string;
  chapter: string | null;
  topic: string | null;
  text: string;
  statements: string[];
  options: OptionValue[];
  cols: number | null;
  figureUrl: string | null;
  source: string | null; // منبع سؤال
  /** the years shown («۱۳۹۸، ۱۴۰۱»): years joined */
  year: string | null;
  /** years the question was set in (several allowed), newest first */
  years: string[];
  difficulty: string | null;
  kind: ExamKind;
  /** solve time of a descriptive question (seconds) */
  seconds: number | null;
}
export interface AdminQuestionDTO extends QuestionDTO {
  answer: number;
  answerText: string | null;
  explanation: string | null;
  pdf: boolean;
  usage: number; // how many times used in exams
  createdAt: string;
  chapterId: number | null;
  topicId: number | null;
}
export interface QuestionInput {
  grade: string;
  lesson: string;
  chapterId?: number | null;
  topicId?: number | null;
  text: string;
  statements?: string[];
  options: OptionValue[];
  cols?: number | null;
  answer: number;
  explanation?: string | null;
  source?: string | null;
  year?: string | null;
  years?: string[];
  difficulty?: string | null;
  figure?: string | null; // uploaded path
  kind?: ExamKind;
  /** descriptive: the model answer the student compares with */
  answerText?: string | null;
  seconds?: number | null;
  /** fields (رشته) the question is for; empty = every field */
  fields?: string[];
}

// ---------- exam builder ----------
export interface BuilderFilters {
  src: string[];
  year: string[];
  diff: string[];
}
/** Per-lesson settings of the builder, in the order the student picked the lessons. */
export interface LessonPick {
  /** lesson name, or «lesson@grade» for that lesson in one grade */
  lesson: string;
  /** several chapters / topics of this lesson ([] = all) */
  chapters?: string[];
  topics?: string[];
  /** legacy single chapter / topic */
  chapter?: string | null;
  topic?: string | null;
  diff?: string[];
}
export interface BuildExamBody {
  name: string;
  goal: string;
  kind?: ExamKind;
  /** mcq only: timed (default) or practice («آموزشی») */
  mode?: ExamMode;
  grades: string[];
  lessons: string[];
  /** per-lesson chapter / topic / difficulty (overrides chapter/topic) */
  per?: LessonPick[];
  /** legacy single-lesson narrowing */
  chapter?: string | null;
  topic?: string | null;
  filters?: BuilderFilters;
  /** set by the server from the student */
  field?: string | null;
  count: number;
}
export interface AvailabilityQuery {
  kind?: ExamKind;
  grades: string[];
  lessons: string[];
  per?: LessonPick[];
  chapter?: string | null;
  topic?: string | null;
  filters?: BuilderFilters;
  /** set by the server from the student: only questions for this field (or for every field) */
  field?: string | null;
}
export interface ChapterInfo { name: string; topics: string[] }
export interface AvailabilityResponse {
  total: number;
  byGrade: Record<string, number>;
  /** questions per lesson with that lesson's own chapter/topic/difficulty applied */
  byLesson: Record<string, number>;
  facets: { src: Record<string, number>; year: Record<string, number>; diff: Record<string, number> };
  /** chapters of the first lesson (legacy) */
  chapters: ChapterInfo[];
  chaptersByLesson: Record<string, ChapterInfo[]>;
  /** difficulty counts per lesson (with that lesson's chapter/topic applied) */
  diffByLesson: Record<string, Record<string, number>>;
  /** grades in which each lesson has chapters or questions (the builder offers «lesson + grade» only there) */
  lessonGrades?: Record<string, string[]>;
}

export interface ExamSessionDTO {
  id: number;
  kind: ExamKind;
  mode: ExamMode;
  /** practice exams only: correct option and explanation per question */
  keys: (number | null)[];
  explanations: (string | null)[];
  name: string;
  goal: string;
  gradeLabel: string;
  lessons: string[];
  chapter: string | null;
  topic: string | null;
  n: number;
  std: number; // seconds
  min: number; // seconds
  questions: QuestionDTO[];
  /** descriptive exams only: model answers, revealed by the student before self-grading */
  answerTexts: (string | null)[];
  /** mcq: option index · descriptive: 1 = solved correctly, 0 = wrong · null = not answered */
  answers: (number | null)[];
  elapsed: number;
  status: 'ready' | 'running' | 'finished';
}

export interface SubmitBody { answers: (number | null)[]; elapsed: number }

export interface ExamSummary {
  id: number;
  kind: ExamKind;
  mode: ExamMode;
  name: string;
  goal: string;
  gradeLabel: string;
  lessons: string[];
  chapter: string | null;
  n: number;
  c: number;
  w: number;
  b: number;
  time: number;
  neg: number;
  raw: number;
  points: { acc: number; spd: number; total: number };
  avgWeight: number;
  std: number;
  finishedAt: string;
  perLesson: { lesson: string; n: number; c: number; w: number; b: number }[];
}
export interface ReviewItem {
  question: QuestionDTO;
  answer: number; // correct (descriptive: always 1)
  answerText: string | null;
  explanation: string | null;
  user: number | null;
}
export interface ExamReview extends ExamSummary { items: ReviewItem[] }
export interface SubmitResponse { exam: ExamSummary; message: { t: string; b: string; i: string }; tier: number }

// ---------- competition ----------
export interface LeaderRow {
  studentId: number;
  name: string;
  ini: string;
  avatarUrl: string | null;
  avatarCrop: AvatarCrop | null;
  exams: number;
  acc: number; // accuracy percent
  secPerQ: number;
  points: { acc: number; spd: number; total: number };
  me: boolean;
}
/** One finished week of a competition group: who took part, ranked. */
export interface CompWeek {
  label: string; // «۱ آذر تا ۷ آذر»
  from: string;
  to: string;
  weeksAgo: number;
  rows: LeaderRow[];
  /** the signed-in student's rank (null when they didn't take part) */
  myRank: number | null;
  size: number;
}
export interface CompHistoryResponse { group: { key: string; name: string; size: number }; weeks: CompWeek[] }

export interface CompetitionResponse {
  group: { name: string; size: number };
  period: { label: string; daysLeft: number; from: string; to: string };
  rows: LeaderRow[];
}

// ---------- chat / notifications / requests ----------
export interface ChatMessage { id: number; fromStudent: boolean; by: string | null; text: string; at: string; read: boolean }
export interface NotificationDTO { id: number; title: string; body: string; icon: string; kind: string; read: boolean; at: string }
export interface ProfileChange { key: 'name' | 'birth' | 'grade' | 'field' | 'school'; label: string; from: string; to: string }
export interface ProfileRequestDTO {
  id: number;
  studentId: number;
  studentName?: string;
  status: 'pending' | 'approved' | 'rejected';
  note: string;
  changes: ProfileChange[];
  reason: string | null;
  by: string | null;
  at: string;
  reviewedAt: string | null;
}

// ---------- staff ----------
export interface StaffDTO {
  id: number;
  name: string;
  phone: string;
  role: Role;
  tg: string;
  bale: string;
  photoUrl: string | null;
  access: Record<AccessArea, AccessLevel>;
  scope: StudentScope;
  status: 'active' | 'invited';
  fields: string[];
  title: string;
}

export interface AdminStudentDTO {
  id: number;
  code: string;
  name: string;
  phone: string;
  grade: string;
  field: string;
  school: string;
  birth: string;
  mentorId: number | null;
  mentorName: string | null;
  joinedAt: string;
  exams: number;
  avgNeg: number | null;
  lastExamAt: string | null;
  lastExamName: string | null;
  lastMessage: ChatMessage | null;
  unread: number;
  avatarUrl: string | null;
  avatarCrop: AvatarCrop | null;
  points: { acc: number; spd: number; total: number };
}

export interface AssetItemDTO { id: number; name: string; url: string; isDefault: boolean; mime: string; size: number; createdAt: string }
export interface AssetSlotDTO { slot: string; items: AssetItemDTO[]; liveId: number | null }

export interface ImportRowError { row: number; field: string; message: string }
export interface ImportReport { created: number; skipped: number; errors: ImportRowError[] }

export interface Page<T> { items: T[]; total: number }
