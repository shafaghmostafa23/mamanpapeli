// Points engine. Accuracy + speed = total.
//
//  accuracy = Σ over correct answers: lesson accuracy points × difficulty weight
//  speed    = Σ over correct answers: lesson speed points × speedFactor
//  speedFactor = clamp(2 × (1 − time / standardTime), 0, 1)
//      full at ≤ ½ of the standard time, zero at the standard time
//  standardTime = Σ per-question seconds of each question's lesson
//
// Both the API (authoritative) and the clients (explanation sheet) use this module.
import {
  DEFAULT_DIFFICULTY_WEIGHTS,
  DEFAULT_LESSON_SETTINGS,
  FALLBACK_LESSON_SETTINGS,
  normDifficulty,
  type LessonSettings,
} from './constants.ts';
import { negScore, rawScore } from './fa.ts';

export interface PointsConfig {
  lessons: Record<string, LessonSettings>;
  difficultyWeights: Record<string, number>;
}
export const DEFAULT_POINTS_CONFIG: PointsConfig = {
  lessons: DEFAULT_LESSON_SETTINGS,
  difficultyWeights: DEFAULT_DIFFICULTY_WEIGHTS,
};

export interface ScoredItem {
  lesson: string;
  difficulty?: string | null;
  correct: boolean;
  /** own solve time (descriptive questions); falls back to the lesson's seconds */
  seconds?: number | null;
}

export const lessonCfg = (cfg: PointsConfig, lesson: string): LessonSettings =>
  cfg.lessons[lesson] ?? cfg.lessons[lesson.replace(/@.*$/, '').replace(/\s+(دهم|یازدهم|دوازدهم)$/, '')] ?? FALLBACK_LESSON_SETTINGS;

export const difficultyWeight = (cfg: PointsConfig, d: string | null | undefined): number => {
  const n = normDifficulty(d);
  return n ? (cfg.difficultyWeights[n] ?? 1) : 1;
};

export const standardTime = (cfg: PointsConfig, lessons: string[]): number =>
  lessons.reduce((a, l) => a + lessonCfg(cfg, l).seconds, 0);
/** Standard time of concrete items: a descriptive question's own seconds, else its lesson's. */
export const itemsTime = (cfg: PointsConfig, items: { lesson: string; seconds?: number | null }[]): number =>
  items.reduce((a, it) => a + (it.seconds && it.seconds > 0 ? it.seconds : lessonCfg(cfg, it.lesson).seconds), 0);

export const speedFactor = (time: number, std: number): number =>
  std > 0 ? Math.max(0, Math.min(1, 2 * (1 - time / std))) : 0;

export interface PointsResult {
  acc: number;
  spd: number;
  total: number;
  std: number;
  speedFactor: number;
  /** mean difficulty weight of the correct answers (1 when none) */
  avgWeight: number;
  /** per lesson breakdown for the explainer sheet */
  byLesson: { lesson: string; correct: number; accPts: number; spdPts: number; avgWeight: number }[];
}

export function computePoints(items: ScoredItem[], timeSec: number, cfg: PointsConfig = DEFAULT_POINTS_CONFIG): PointsResult {
  const std = itemsTime(cfg, items);
  const sf = speedFactor(timeSec || std, std);
  let acc = 0;
  let spd = 0;
  let wSum = 0;
  let cN = 0;
  const per = new Map<string, { correct: number; wSum: number }>();
  for (const it of items) {
    if (!it.correct) continue;
    const L = lessonCfg(cfg, it.lesson);
    const w = difficultyWeight(cfg, it.difficulty);
    acc += L.accPts * w;
    spd += L.spdPts * sf;
    wSum += w;
    cN++;
    const p = per.get(it.lesson) ?? { correct: 0, wSum: 0 };
    p.correct++;
    p.wSum += w;
    per.set(it.lesson, p);
  }
  const a = Math.round(acc);
  const s = Math.round(spd);
  return {
    acc: a,
    spd: s,
    total: a + s,
    std,
    speedFactor: sf,
    avgWeight: cN ? Math.round((wSum / cN) * 100) / 100 : 1,
    byLesson: [...per.entries()].map(([lesson, p]) => ({
      lesson,
      correct: p.correct,
      accPts: lessonCfg(cfg, lesson).accPts,
      spdPts: lessonCfg(cfg, lesson).spdPts,
      avgWeight: Math.round((p.wSum / p.correct) * 100) / 100,
    })),
  };
}

/** Result tiers drive the message card and the celebration (≥ 60%). */
export const CELEBRATE_AT = 60;
export const tierOf = (neg: number): 70 | 60 | 40 | 0 => (neg >= 70 ? 70 : neg >= 60 ? 60 : neg >= 40 ? 40 : 0);

export interface TierMessage { t: string; b: string; i: string }
export const RESULT_MESSAGES: Record<70 | 60 | 40 | 0, TierMessage[]> = {
  70: [
    { t: 'شاهکار کردی!', b: 'این نتیجه یعنی حسابی روی این مبحث مسلطی. همین ریتم رو نگه دار.', i: 'workspace_premium' },
    { t: 'درخشیدی!', b: 'دقت و تمرکزت عالی بود. وقتشه یه مبحث سخت‌تر رو امتحان کنی.', i: 'auto_awesome' },
  ],
  60: [
    { t: 'آفرین، عالی بود!', b: 'از مرز ۶۰ درصد رد شدی. با مرور چند تا غلط، قدم بعدی ۷۰ درصده.', i: 'celebration' },
    { t: 'داری اوج می‌گیری!', b: 'نتیجه‌ت خیلی خوبه. غلط‌ها رو یه بار دیگه مرور کن.', i: 'trending_up' },
  ],
  40: [{ t: 'داری خوب پیش میری', b: 'پایه‌ت محکمه. روی سؤال‌هایی که نزدی وقت بذار تا درصدت بالاتر بره.', i: 'sentiment_satisfied' }],
  0: [{ t: 'هر آزمون یه قدم جلوتره', b: 'غلط‌هات بهترین معلمت هستن. یه بار دیگه مبحث رو مرور کن و دوباره امتحان بده.', i: 'favorite' }],
};
export const messageFor = (neg: number, seed: number): TierMessage => {
  const list = RESULT_MESSAGES[tierOf(neg)];
  return list[Math.abs(seed) % list.length]!;
};

export interface ExamTally { n: number; c: number; w: number; b: number; neg: number; raw: number }
export const tally = (answers: (number | null)[], keys: number[]): ExamTally => {
  let c = 0;
  let w = 0;
  answers.forEach((a, i) => {
    if (a == null) return;
    if (a === keys[i]) c++;
    else w++;
  });
  const n = keys.length;
  return { n, c, w, b: n - c - w, neg: negScore(c, w, n), raw: rawScore(c, n) };
};

/**
 * Mixed-exam grade weights always sum to 100. Changing one weight rebalances the others
 * proportionally to their current share.
 */
export function rebalanceWeights<K extends string>(w: Record<K, number>, key: NoInfer<K>, value: number): Record<K, number> {
  const v = Math.max(0, Math.min(100, value));
  const others = (Object.keys(w) as K[]).filter((k) => k !== key);
  const rest = others.reduce((a, k) => a + w[k], 0);
  const out = { ...w, [key]: v } as Record<K, number>;
  const left = 100 - v;
  others.forEach((k, i) => {
    out[k] = rest > 0 ? (w[k] / rest) * left : left / others.length;
    if (i === others.length - 1) {
      // fix rounding so the sum is exactly 100
      const sum = (Object.keys(out) as K[]).reduce((a, kk) => a + (kk === k ? 0 : Math.round(out[kk] * 100) / 100), 0);
      out[k] = Math.round((100 - sum) * 100) / 100;
    } else out[k] = Math.round(out[k] * 100) / 100;
  });
  out[key] = Math.round(v * 100) / 100;
  return out;
}

/** Splits `total` into integer parts proportional to `weights` (largest remainder). */
export function apportion(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const raw = weights.map((w) => (w / sum) * total);
  const base = raw.map(Math.floor);
  let left = total - base.reduce((a, b) => a + b, 0);
  raw
    .map((r, i) => ({ i, f: r - Math.floor(r) }))
    .sort((a, b) => b.f - a.f)
    .forEach(({ i }) => {
      if (left > 0) {
        base[i]!++;
        left--;
      }
    });
  return base;
}
