// Domain constants shared by API, student app and admin.

export const GRADES = ['دهم', 'یازدهم', 'دوازدهم'] as const;
export type Grade = (typeof GRADES)[number];
export const COMBO_GRADE = 'ترکیبی';
export const GRADUATE = 'فارغ‌التحصیل';
export const SIGNUP_GRADES = ['دهم', 'یازدهم', 'دوازدهم', GRADUATE] as const;

/** Fields (رشته) are managed in the admin (Bank → Structure). This is only the first-run default. */
export const DEFAULT_FIELDS = ['تجربی'];

/** Short lesson names used in the source chip ("زیست ۲ · یازدهم"). */
export const LESSON_SHORT: Record<string, string> = {
  'زیست‌شناسی': 'زیست',
  'شیمی': 'شیمی',
  'فیزیک': 'فیزیک',
  'ریاضی': 'ریاضی',
};
export const GRADE_NUM: Record<string, string> = { 'دهم': '۱', 'یازدهم': '۲', 'دوازدهم': '۳' };

/** «زیست ۲ · یازدهم» */
export const sourceChip = (lesson: string, grade: string): string =>
  (LESSON_SHORT[lesson] ?? lesson) + ' ' + (GRADE_NUM[grade] ?? '') + ' · ' + grade;

/** Question source options (منبع سؤال). */
export const QUESTION_SOURCES = [
  'آزمون‌های آزمایشی',
  'کنکور داخل کشور',
  'کنکور خارج از کشور',
  'آزمون‌های تشریحی',
  'تألیفی',
  'امتحان نهایی',
  'سؤالات من',
] as const;

export const DIFFICULTIES = ['ساده', 'متوسط', 'سخت'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export const UNKNOWN_DIFFICULTY = 'نامشخص';

/** Older labels (five-level scale and synonyms) mapped onto the three current levels. */
export const DIFFICULTY_ALIASES: Record<string, Difficulty> = {
  'آسان': 'ساده',
  'نسبتاً ساده': 'ساده',
  'نسبتاً آسان': 'ساده',
  'نسبتاً دشوار': 'سخت',
  'نسبتاً سخت': 'سخت',
  'دشوار': 'سخت',
  'خیلی سخت': 'سخت',
};
export const normDifficulty = (d: string | null | undefined): Difficulty | null => {
  if (!d) return null;
  const x = DIFFICULTY_ALIASES[d.trim()] ?? d.trim();
  return (DIFFICULTIES as readonly string[]).includes(x) ? (x as Difficulty) : null;
};

/** Exam / question kinds: multiple choice (تستی) or descriptive, self-graded (تشریحی). */
export const EXAM_KINDS = ['mcq', 'desc'] as const;
export type ExamKind = (typeof EXAM_KINDS)[number];
export const KIND_LABEL: Record<ExamKind, string> = { mcq: 'تستی', desc: 'تشریحی' };
/** Mcq exams are timed (with a timer and speed points) or practice / «آموزشی» (no timer, the answer is shown after each question). */
export const EXAM_MODES = ['timed', 'practice'] as const;
export type ExamMode = (typeof EXAM_MODES)[number];
/** Default solve time for a descriptive question (seconds). */
export const DESC_DEFAULT_SECONDS = 300;

export const OPTION_LABELS = ['الف', 'ب', 'ج', 'د'] as const;
export const STATEMENT_LABELS = ['الف', 'ب', 'ج', 'د', 'ه'] as const;

/** Words that are auto-underlined and bolded in a question stem. */
export const EMPHASIS_WORDS = ['نادرست', 'نمی‌توان', 'نمی‌شود', 'نیست', 'غلط', 'نمی‌باشد'];

export const ROLES = ['Owner', 'Super Admin', 'Admin', 'Member'] as const;
export type Role = (typeof ROLES)[number];
export const ACCESS_AREAS = ['bank', 'app', 'team'] as const;
export type AccessArea = (typeof ACCESS_AREAS)[number];
export type AccessLevel = 'none' | 'view' | 'full';
export type StudentScope = 'all' | 'assigned';

/** Default per-lesson settings (admin → Time, points & weights). */
export interface LessonSettings {
  seconds: number;
  accPts: number;
  spdPts: number;
}
export const DEFAULT_LESSON_SETTINGS: Record<string, LessonSettings> = {
  'زیست‌شناسی': { seconds: 60, accPts: 20, spdPts: 10 },
  'شیمی': { seconds: 75, accPts: 24, spdPts: 12 },
  'فیزیک': { seconds: 90, accPts: 30, spdPts: 15 },
  'ریاضی': { seconds: 90, accPts: 30, spdPts: 15 },
};
export const FALLBACK_LESSON_SETTINGS: LessonSettings = { seconds: 72, accPts: 20, spdPts: 10 };

export const DEFAULT_DIFFICULTY_WEIGHTS: Record<Difficulty, number> = {
  'ساده': 0.8,
  'متوسط': 1,
  'سخت': 1.3,
};
/** Maps a stored weights object (possibly on the old five-level keys) onto the three levels. */
export function normDifficultyWeights(w: Record<string, number> | null | undefined): Record<Difficulty, number> {
  const out = { ...DEFAULT_DIFFICULTY_WEIGHTS };
  if (!w) return out;
  for (const d of DIFFICULTIES) if (typeof w[d] === 'number') out[d] = w[d]!;
  if (typeof w['سخت'] !== 'number' && typeof w['دشوار'] === 'number') out['سخت'] = w['دشوار']!;
  return out;
}

export const DEFAULT_GRADE_WEIGHTS: Record<Grade, number> = { 'دهم': 33.33, 'یازدهم': 33.33, 'دوازدهم': 33.34 };

/** App experience asset slots, in the order of the student path. */
export interface AssetSlot {
  id: string;
  screen: 'brand' | 'onb' | 'load' | 'cel';
  name: string;
  ratio: string;
  spec: string;
  types: string[];
  maxMB: number;
  minPx?: number;
  square?: boolean;
  def: string;
}
export const ASSET_SLOTS: AssetSlot[] = [
  { id: 'logo', screen: 'brand', name: 'لوگوی اصلی', ratio: '1/1', spec: 'SVG یا PNG شفاف · ۱۰۲۴×۱۰۲۴ · حداقل ۵۱۲×۵۱۲ · حداکثر ۵۰۰ کیلوبایت', types: ['image/png', 'image/svg+xml'], maxMB: 0.5, minPx: 512, square: true, def: 'logo-default.png' },
  { id: 'logo-mono', screen: 'brand', name: 'لوگوی تک‌رنگ (روی پس‌زمینه‌ی رنگی)', ratio: '1/1', spec: 'SVG یا PNG شفاف · سفید · ۱۰۲۴×۱۰۲۴ · حداکثر ۵۰۰ کیلوبایت', types: ['image/png', 'image/svg+xml'], maxMB: 0.5, minPx: 512, square: true, def: 'logo-white.png' },
  { id: 'onb1', screen: 'onb', name: 'اسلاید ۱', ratio: '4/5', spec: 'PNG یا WebP · ۱۰۸۰×۱۳۵۰ · حداکثر ۱ مگابایت', types: ['image/png', 'image/webp'], maxMB: 1, def: 'onboarding-1.webp' },
  { id: 'onb2', screen: 'onb', name: 'اسلاید ۲', ratio: '4/5', spec: 'PNG یا WebP · ۱۰۸۰×۱۳۵۰ · حداکثر ۱ مگابایت', types: ['image/png', 'image/webp'], maxMB: 1, def: 'onboarding-2.webp' },
  { id: 'onb3', screen: 'onb', name: 'اسلاید ۳', ratio: '4/5', spec: 'PNG یا WebP · ۱۰۸۰×۱۳۵۰ · حداکثر ۱ مگابایت', types: ['image/png', 'image/webp'], maxMB: 1, def: 'onboarding-3.webp' },
  { id: 'load', screen: 'load', name: 'انیمیشن لودینگ', ratio: '9/16', spec: 'GIF یا Lottie (JSON) · ۱۰۸۰×۱۹۲۰ · حداکثر ۳ مگابایت', types: ['image/gif', 'application/json'], maxMB: 3, def: 'loading-default.gif' },
  { id: 'cel', screen: 'cel', name: 'انیمیشن جشن', ratio: '1/1', spec: 'Lottie (JSON) یا GIF · ۱۰۸۰×۱۰۸۰ · حداکثر ۳ مگابایت', types: ['image/gif', 'application/json'], maxMB: 3, def: 'confetti-default.json' },
];

/** Figure upload rules for questions. */
export const FIGURE_RULES = {
  types: ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'],
  minWidth: 600,
  maxWidth: 1200,
  maxRatio: 2,
  maxKB: 800,
};
