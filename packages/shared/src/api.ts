// REST contract for /api/v1 — DTOs shared by the API and both clients.
import type { AccessArea, AccessLevel, Role, StudentScope, LessonSettings } from './constants.ts';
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
  mentor: MentorCard | null;
  points: { acc: number; spd: number; total: number };
}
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
}
export interface LessonInfo extends LessonSettings { name: string }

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
  year: string | null;
  difficulty: string | null;
}
export interface AdminQuestionDTO extends QuestionDTO {
  answer: number;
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
  difficulty?: string | null;
  figure?: string | null; // uploaded path
}

// ---------- exam builder ----------
export interface BuilderFilters {
  src: string[];
  year: string[];
  diff: string[];
}
export interface BuildExamBody {
  name: string;
  goal: string;
  grades: string[];
  lessons: string[];
  chapter?: string | null;
  topic?: string | null;
  filters?: BuilderFilters;
  count: number;
}
export interface AvailabilityQuery {
  grades: string[];
  lessons: string[];
  chapter?: string | null;
  topic?: string | null;
  filters?: BuilderFilters;
}
export interface AvailabilityResponse {
  total: number;
  byGrade: Record<string, number>;
  facets: { src: Record<string, number>; year: Record<string, number>; diff: Record<string, number> };
  chapters: { name: string; topics: string[] }[];
}

export interface ExamSessionDTO {
  id: number;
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
  answers: (number | null)[];
  elapsed: number;
  status: 'ready' | 'running' | 'finished';
}

export interface SubmitBody { answers: (number | null)[]; elapsed: number }

export interface ExamSummary {
  id: number;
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
  answer: number; // correct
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
  exams: number;
  acc: number; // accuracy percent
  secPerQ: number;
  points: { acc: number; spd: number; total: number };
  me: boolean;
}
export interface CompetitionResponse {
  group: { name: string; size: number; league: string };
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
  points: { acc: number; spd: number; total: number };
}

export interface AssetItemDTO { id: number; name: string; url: string; isDefault: boolean; mime: string; size: number; createdAt: string }
export interface AssetSlotDTO { slot: string; items: AssetItemDTO[]; liveId: number | null }

export interface ImportRowError { row: number; field: string; message: string }
export interface ImportReport { created: number; skipped: number; errors: ImportRowError[] }

export interface Page<T> { items: T[]; total: number }
