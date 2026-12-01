// Question presentation logic shared by the student app (session + review) and the admin preview.
import { EMPHASIS_WORDS, DIFFICULTIES, normDifficulty, type Difficulty, UNKNOWN_DIFFICULTY } from './constants.ts';
import { DIFFICULTY_COLORS } from './tokens.ts';

/** An option is plain text or a stacked fraction [numerator, denominator]. */
export type OptionValue = string | [string, string];

export interface StemPart {
  t: string;
  /** auto-emphasised negative word (underline + weight 800) */
  em: boolean;
  /** Latin / math run that must be isolated LTR and never wrapped */
  ltr: boolean;
}

const MATH_RE = /(?:[A-Za-z(][A-Za-z0-9۰-۹()+\-−=∥/ .٫]*[A-Za-z0-9۰-۹)])/g;

/** Splits a stem into runs: emphasised words, isolated LTR math, and plain text. */
export function stemParts(text: string | null | undefined): StemPart[] {
  const re = new RegExp('(' + EMPHASIS_WORDS.join('|') + ')', 'g');
  const out: StemPart[] = [];
  String(text || 'متن سؤال')
    .split(re)
    .filter(Boolean)
    .forEach((x) => {
      if (EMPHASIS_WORDS.includes(x)) {
        out.push({ t: x, em: true, ltr: false });
        return;
      }
      let last = 0;
      x.replace(MATH_RE, (m: string, off: number) => {
        if (off > last) out.push({ t: x.slice(last, off), em: false, ltr: false });
        out.push({ t: m, em: false, ltr: true });
        last = off + m.length;
        return m;
      });
      if (last < x.length) out.push({ t: x.slice(last), em: false, ltr: false });
    });
  return out;
}

/** Parses "۲/۲۰" style text into a fraction; arrays pass through. */
export function parseOption(o: OptionValue | null | undefined):
  | { frac: true; num: string; den: string }
  | { frac: false; text: string } {
  if (Array.isArray(o)) return { frac: true, num: o[0], den: o[1] };
  const m = /^\s*([^\s/]{1,4})\s*\/\s*([^\s/]{1,4})\s*$/.exec(o || '');
  return m ? { frac: true, num: m[1]!, den: m[2]! } : { frac: false, text: o || '—' };
}

/**
 * Number of option columns. ≤6 chars → 4 columns, ≤24 → 2, longer → 1.
 * Fractions count as 4 chars. An explicit `cols` wins.
 */
export function optionColumns(options: OptionValue[], cols?: number | null): 1 | 2 | 4 {
  if (cols === 1 || cols === 2 || cols === 4) return cols;
  const mx = Math.max(0, ...options.map((o) => (typeof o === 'string' && !parseOption(o).frac ? o.length : 4)));
  return mx <= 6 ? 4 : mx <= 24 ? 2 : 1;
}

export interface DifficultyView {
  label: Difficulty;
  level: number; // 0..2
  bg: string;
  fg: string;
  weight: number;
}
export function difficultyView(
  d: string | null | undefined,
  weights: Record<string, number>,
): DifficultyView | null {
  const n = normDifficulty(d);
  if (!n) return null;
  const [bg, fg] = DIFFICULTY_COLORS[n] ?? DIFFICULTY_COLORS['متوسط']!;
  return { label: n, level: DIFFICULTIES.indexOf(n), bg, fg, weight: weights[n] ?? 1 };
}
export const difficultyLabel = (d: string | null | undefined) => normDifficulty(d) ?? UNKNOWN_DIFFICULTY;
