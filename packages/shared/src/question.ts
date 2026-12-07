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

// Latin / math runs, including chemical symbols with Unicode indices («₁₉K⁺», «CaCl₂», «۱۰⁵»).
// A Persian comma or word ends a run, so «₁₉K⁺، ₁₇Cl⁻» stay two items read right to left.
const MATH_RE = /(?:[A-Za-z(₀-₉⁰-⁹¹²³ΔρθλμαβπΩ√][A-Za-z0-9۰-۹()+\-−=∥/ .٫₀-₉⁰-⁹¹²³⁺⁻₊₋ΔρθλμαβπΩ√'‘’“”]*[A-Za-z0-9۰-۹)₀-₉⁰-⁹¹²³⁺⁻'‘’“”]|[A-Za-z₀-₉⁰-⁹¹²³])/g;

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
  // a picture counts by its width (≈ 9px per character)
  const len = (o: string) => (/\[\[img:/.test(o) ? o.replace(/\[\[img:[^|\]]+\|(\d+)\|\d+(?:\|tex=[^\]\s]*)?\]\]/g, (_, w: string) => 'x'.repeat(Math.ceil(Number(w) / 9))).length : o.length);
  const mx = Math.max(0, ...options.map((o) => (typeof o === 'string' && !parseOption(o).frac ? len(o) : 4)));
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

// ---------- pictures inside text ----------
// Questions read from a PDF keep formulas that can't be typed (stacked fractions, exponents) and
// small pictures inside options as images. They're written into the text as
//   [[img:<uploads path>|<width>|<height>]]      (display size in px at 1×)
// A formula typed in the admin's formula editor also carries its LaTeX (URI-encoded), so it can
// be opened and edited again:  [[img:formulas/<hash>.svg|<w>|<h>|tex=<encoded LaTeX>]]
// so the stem / option stays one string in the bank, Excel exports and the API.

export interface ImgRef {
  path: string;
  w: number;
  h: number;
  /** LaTeX of a formula made in the formula editor */
  tex?: string;
}
export type TextBlock = { k: 'text'; t: string } | ({ k: 'img' } & ImgRef);
const IMG_RE = /\[\[img:([^|\]\s]+)\|(\d+)\|(\d+)(?:\|tex=([^\]\s]*))?\]\]/g;
/** one picture token, anywhere in a string (not global) */
export const IMG_TOKEN_RE = /\[\[img:([^|\]\s]+)\|(\d+)\|(\d+)(?:\|tex=([^\]\s]*))?\]\]/;

const decodeTex = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
export const imgToken = (path: string, w: number, h: number, tex?: string) =>
  `[[img:${path}|${Math.round(w)}|${Math.round(h)}${tex ? '|tex=' + encodeURIComponent(tex) : ''}]]`;
/** every picture in a string, with where it sits */
export function imgTokens(s: string): (ImgRef & { token: string; index: number })[] {
  return [...String(s ?? '').matchAll(IMG_RE)].map((m) => ({ token: m[0], index: m.index!, path: m[1]!, w: Number(m[2]), h: Number(m[3]), ...(m[4] ? { tex: decodeTex(m[4]) } : {}) }));
}
export const hasImgToken = (s: string | null | undefined) => !!s && /\[\[img:/.test(s);

/** Splits text into text runs and pictures, in order. */
export function textBlocks(s: string | null | undefined): TextBlock[] {
  const out: TextBlock[] = [];
  const str = String(s ?? '');
  let last = 0;
  for (const m of str.matchAll(IMG_RE)) {
    const before = str.slice(last, m.index).replace(/^\n+|\n+$/g, '');
    if (before.trim()) out.push({ k: 'text', t: before });
    out.push({ k: 'img', path: m[1]!, w: Number(m[2]), h: Number(m[3]), ...(m[4] ? { tex: decodeTex(m[4]) } : {}) });
    last = m.index! + m[0].length;
  }
  const rest = str.slice(last).replace(/^\n+|\n+$/g, '');
  if (rest.trim() || !out.length) out.push({ k: 'text', t: rest });
  return out;
}

/** Text with pictures replaced by a short label (lists, search, exports). */
export const plainText = (s: string | null | undefined, label = '[فرمول]') => String(s ?? '').replace(IMG_RE, ' ' + label + ' ').replace(/\s{2,}/g, ' ').trim();

/**
 * Largest font size (from `base` down to `min`, in 0.5 steps) at which `text` fits in `maxLines`
 * lines of `width` px. Persian glyphs average ≈ 0.5em; pictures count by their width.
 * When even `min` doesn't fit, `min` is returned and the text simply wraps further.
 */
export function fitFontSize(text: string, width: number, base: number, min: number, maxLines = 3): number {
  if (!width || width < 40) return base;
  const imgW = [...text.matchAll(/\[\[img:[^|\]]+\|(\d+)\|\d+(?:\|tex=[^\]\s]*)?\]\]/g)].reduce((a, m) => a + Number(m[1]), 0);
  const chars = plainText(text, '').length;
  for (let s = base; s > min; s -= 0.5) {
    const lines = Math.ceil((chars * s * 0.5 + imgW * (s / 16)) / (width * 0.96));
    if (lines <= maxLines) return s;
  }
  return min;
}

// ---------- منبع و سال سؤال ----------
/** default years offered for new questions (the admin edits the list) */
export const DEFAULT_QUESTION_YEARS = Array.from({ length: 14 }, (_, i) => String(1405 - i));
const toAscii = (s: string) => s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
/** One year as stored: four western digits; «۹۸» → «1398», «02» → «1402». Null when it isn't a year. */
export function normYear(y: string | number | null | undefined): string | null {
  const n = toAscii(String(y ?? '')).replace(/\D/g, '');
  if (n.length === 4 && +n >= 1300 && +n <= 1500) return n;
  if (n.length === 2) return (+n >= 50 ? '13' : '14') + n;
  return null;
}
/** Years as stored on a question: valid, no repeats, newest first. */
export const normYears = (ys: (string | number | null | undefined)[] | null | undefined): string[] =>
  [...new Set((ys ?? []).map(normYear).filter((x): x is string => !!x))].sort((a, b) => +b - +a);
/** A source as stored: trimmed, single spaces, at most 60 characters. */
export const normSource = (s: string | null | undefined): string | null => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || null;
