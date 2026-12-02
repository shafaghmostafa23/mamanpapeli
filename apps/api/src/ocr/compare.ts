// Compares OCR output with a reference text (the PDF's own text layer, or a hand-typed page).
// Persian PDFs often store presentation forms or visual (reversed) order, so besides the
// character error rate we report order-independent word, number and Latin/formula recall.
import { asciiDigits, normalizeFa } from './parse.ts';

export interface CompareReport {
  refChars: number;
  ocrChars: number;
  /** character error rate over text without spaces (0 = identical) */
  cer: number;
  /** share of reference words found in the OCR output (order-independent) */
  wordRecall: number;
  /** share of OCR words that are in the reference */
  wordPrecision: number;
  /** numbers (Persian or Latin digits) */
  numbers: { ref: number; found: number; missing: string[]; extra: string[] };
  /** Latin / formula tokens such as x, AB, sin, H2O */
  latin: { ref: number; found: number; missing: string[]; extra: string[] };
  /** reference words most often missing from the OCR output */
  missingWords: string[];
}

export function normForCompare(s: string): string {
  return normalizeFa(s.normalize('NFKC'))
    .replace(/[ً-ٰٟ]/g, '') // harakat
    .replace(/ـ/g, '') // tatweel
    .replace(/[‌‍]/g, ' ')
    .replace(/[«»"'`،؛:؟?!.,;()[\]{}<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const words = (s: string) => normForCompare(s).split(' ').filter((w) => w.length > 0);
const numbersOf = (s: string) => (asciiDigits(normForCompare(s)).match(/\d+(?:[/.٫]\d+)?/g) ?? []).map((n) => n.replace('٫', '.'));
const latinOf = (s: string) => normForCompare(s).match(/[A-Za-z][A-Za-z0-9]*/g) ?? [];

function bagDiff(ref: string[], got: string[]) {
  const pool = new Map<string, number>();
  for (const g of got) pool.set(g, (pool.get(g) ?? 0) + 1);
  const missing: string[] = [];
  let found = 0;
  for (const r of ref) {
    const n = pool.get(r) ?? 0;
    if (n > 0) {
      pool.set(r, n - 1);
      found++;
    } else missing.push(r);
  }
  const extra = [...pool.entries()].flatMap(([k, n]) => Array<string>(n).fill(k));
  return { found, missing, extra };
}

/** Levenshtein distance, two rows. */
export function editDistance(a: string, b: string): number {
  const A = [...a];
  const B = [...b];
  if (!A.length) return B.length;
  if (!B.length) return A.length;
  let prev = Array.from({ length: B.length + 1 }, (_, i) => i);
  let cur = new Array<number>(B.length + 1);
  for (let i = 1; i <= A.length; i++) {
    cur[0] = i;
    for (let k = 1; k <= B.length; k++) cur[k] = Math.min(prev[k]! + 1, cur[k - 1]! + 1, prev[k - 1]! + (A[i - 1] === B[k - 1] ? 0 : 1));
    [prev, cur] = [cur, prev];
  }
  return prev[B.length]!;
}

export function compareTexts(ocr: string, ref: string): CompareReport {
  const a = normForCompare(ocr).replace(/ /g, '');
  const b = normForCompare(ref).replace(/ /g, '');
  const cer = b.length ? Math.min(1, editDistance(a.slice(0, 20000), b.slice(0, 20000)) / Math.min(b.length, 20000)) : a.length ? 1 : 0;
  const rw = words(ref);
  const ow = words(ocr);
  const wd = bagDiff(rw, ow);
  const nd = bagDiff(numbersOf(ref), numbersOf(ocr));
  const ld = bagDiff(latinOf(ref), latinOf(ocr));
  const counts = new Map<string, number>();
  for (const w of wd.missing) counts.set(w, (counts.get(w) ?? 0) + 1);
  const round = (x: number) => Math.round(x * 1000) / 1000;
  return {
    refChars: b.length,
    ocrChars: a.length,
    cer: round(cer),
    wordRecall: rw.length ? round(wd.found / rw.length) : 1,
    wordPrecision: ow.length ? round(wd.found / ow.length) : 1,
    numbers: { ref: numbersOf(ref).length, found: nd.found, missing: nd.missing.slice(0, 40), extra: nd.extra.slice(0, 40) },
    latin: { ref: latinOf(ref).length, found: ld.found, missing: ld.missing.slice(0, 40), extra: ld.extra.slice(0, 40) },
    missingWords: [...counts.entries()].sort((x, y) => y[1] - x[1]).slice(0, 30).map(([w]) => w),
  };
}
