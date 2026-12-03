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
/** A question's lesson as the student sees it: lesson + grade, e.g. «ریاضی دوازدهم». */
export const sourceChip = (lesson: string, grade: string): string => (grade ? lesson + ' ' + grade : lesson);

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
  'خیلی ساده': 'ساده',
  'بسیار ساده': 'ساده',
  'نسبتاً ساده': 'ساده',
  'نسبتاً آسان': 'ساده',
  'نسبتاً دشوار': 'سخت',
  'نسبتاً سخت': 'سخت',
  'دشوار': 'سخت',
  'خیلی سخت': 'سخت',
  'بسیار سخت': 'سخت',
  'خیلی دشوار': 'سخت',
  'بسیار دشوار': 'سخت',
  'متوسط رو به بالا': 'متوسط',
  'متوسط رو به پایین': 'متوسط',
};
/** Spelling-insensitive key: «نسبتا  دشوار», «نسبتاً‌دشوار» and «نسبتاً دشوار» are the same. */
const diffKey = (s: string) =>
  s
    .replace(/[\u064B-\u0652]/g, '') // tanvin and short vowels («نسبتاً» → «نسبتا»)
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u200c\s_\-]+/g, ' ')
    .trim();
const ALIAS_BY_KEY: Record<string, Difficulty> = Object.fromEntries([...DIFFICULTIES.map((d) => [diffKey(d), d]), ...Object.entries(DIFFICULTY_ALIASES).map(([k, v]) => [diffKey(k), v])]);
/** «نسبتاً دشوار» → سخت, «نسبتا ساده» → ساده, «آسان» → ساده …; null when it isn't a difficulty. */
export const normDifficulty = (d: string | null | undefined): Difficulty | null => {
  if (!d) return null;
  return ALIAS_BY_KEY[diffKey(d)] ?? null;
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

/**
 * «ترکیبی» isn't something the admin defines: the app builds it on its own. A chapter's «ترکیبی» is
 * all of its topics together; «ترکیب کتاب درسی» is every chapter of the book. Chapters / topics
 * named like that in imported structure files are skipped.
 */
export const COMBINED_TOPIC = 'ترکیبی';
export const COMBINED_BOOK = 'ترکیب کتاب درسی';
export const isCombinedName = (s: string | null | undefined) => /^(ترکیبی|ترکیب[\s\u200c]|ترکیب$|مسائل[\s\u200c]*ترکیبی|سؤال‌?های[\s\u200c]*ترکیبی)/.test(String(s ?? '').replace(/ي/g, 'ی').trim());
/** A topic chosen in the builder, tied to its chapter so equal names in two chapters stay apart. */
export const topicKey = (chapter: string, topic: string) => chapter + '›' + topic;
export const splitTopicKey = (k: string): { chapter: string | null; topic: string } => {
  const i = k.indexOf('›');
  return i < 0 ? { chapter: null, topic: k } : { chapter: k.slice(0, i), topic: k.slice(i + 1) };
};

/**
 * A lesson of one grade, as the student picks it in the builder: «ریاضی@دوازدهم», shown as
 * «ریاضی دوازدهم». A bare lesson name (older clients) means that lesson in every chosen grade.
 */
export const lessonKey = (lesson: string, grade: string) => lesson + '@' + grade;
export const splitLessonKey = (k: string): { lesson: string; grade: string | null } => {
  const i = k.lastIndexOf('@');
  return i < 0 ? { lesson: k, grade: null } : { lesson: k.slice(0, i), grade: k.slice(i + 1) || null };
};
export const lessonLabel = (k: string) => {
  const { lesson, grade } = splitLessonKey(k);
  return grade ? lesson + ' ' + grade : lesson;
};
/** «ریاضی دوازدهم» / «ریاضی@دوازدهم» / «ریاضی» → «ریاضی» (for colours, icons and times). */
export const baseLesson = (s: string) => splitLessonKey(s).lesson.replace(/\s+(دهم|یازدهم|دوازدهم)$/, '');
