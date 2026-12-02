// Question booklets laid out as a table («ردیف | سوال»), as exported by online exam editors:
// the question number sits in the narrow «ردیف» column and the question fills the wide column.
// Works on a page's text layer (textlayer.ts), so text, option positions, figures and formula
// lines are exact. Each question becomes pieces that jobs.ts turns into text, crops and options.
import type { Box, PageLayout, TLWord } from './textlayer.ts';
import { cleanLayerText, isRtlWord, lineText } from './textlayer.ts';
import { hasLatex, latexToText } from './latex.ts';
import { normalizeFa } from './parse.ts';

export type StemPiece = { k: 'text'; t: string } | { k: 'crop'; box: Box };
export interface OptPiece {
  text: string;
  frac?: [string, string];
  /** formula that can't be written as text: cropped as an image */
  crop?: Box;
  /** a picture inside the option */
  image?: Box;
}
export interface BookletQuestion {
  srcNum: number;
  page: number;
  /** lesson heading («زیست شناسی ۳») in force for this question */
  heading: string | null;
  stem: StemPiece[];
  statements: string[];
  options: OptPiece[];
  figure: Box | null;
  hasImage: boolean;
  hasFormula: boolean;
  warnings: string[];
  /** the question's area on the page (for a side-by-side check in review) */
  region: Box;
}
export interface BookletPage {
  questions: BookletQuestion[];
  /** heading that starts on this page before its first question (carried to the next pages) */
  lastHeading: string | null;
  /** text above the first question that isn't a heading (a question continued from the previous page) */
  carry: string;
}

const DIGITS = /^[۰-۹0-9]{1,3}$/;
const asciiN = (s: string) => Number(s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))));
const MARK = /^([۱-۴1-4])\)$/;
const MATH = /[=ρΔ√∑∫×÷±≤≥∞πθλμαβγ⁰¹²³⁴⁵⁶⁷⁸⁹⁻₀₁₂₃₄₅₆₇₈₉→⇌]/;
export const HEADING_RE = /^(زیست\s*‌?\s*شناسی|فیزیک|شیمی|ریاضی(ات)?|هندسه|حسابان|آمار|گسسته|زمین\s*‌?\s*شناسی|ادبیات|زبان فارسی|فارسی|عربی|دین و زندگی|زبان انگلیسی|انگلیسی)(\s|$|[۰-۹0-9])/;
const STMT_FA = /^(الف|ب|ج|د|ه)\s*\)\s*/;
const STMT_ALT = /^(آ|ب|پ|ت|ث|ج)\s*\)\s*/;
const BULLET = /^[•●▪◦\-–]\s*/;

const cy = (b: Box) => (b.y + b.y2) / 2;
const cx = (b: Box) => (b.x + b.x2) / 2;
const hgt = (b: Box) => b.y2 - b.y;
const union = (bs: Box[]): Box => ({ x: Math.min(...bs.map((b) => b.x)), y: Math.min(...bs.map((b) => b.y)), x2: Math.max(...bs.map((b) => b.x2)), y2: Math.max(...bs.map((b) => b.y2)) });
const pad = (b: Box, p: number): Box => ({ x: b.x - p, y: b.y - p, x2: b.x2 + p, y2: b.y2 + p });
const inside = (w: Box, b: Box) => cx(w) >= b.x && cx(w) <= b.x2 && cy(w) >= b.y && cy(w) <= b.y2;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : 16;
};

interface Band {
  words: TLWord[];
  /** more than one baseline (stacked fraction, super/subscript) */
  stacked: boolean;
}

/**
 * Groups words into visual lines. Words whose centres are much closer than a line's height
 * (a fraction's numerator, an exponent) join the nearest line, and that line is marked stacked.
 */
const SUP: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '−': '⁻' };
const SUB: Record<string, string> = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '−': '₋' };

/**
 * Small raised / lowered numbers and charges (₁₉K⁺, CaCl₂, ۱۰⁵) become Unicode super/subscripts
 * placed on their neighbour's line, so the line stays text instead of turning into a picture.
 */
export function scriptify(words: TLWord[], h: number): TLWord[] {
  const big = words.filter((w) => hgt(w) >= h * 0.8);
  return words.map((w) => {
    const t = w.t.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
    if (hgt(w) >= h * 0.8 || !/^[0-9+\-−]{1,4}$/.test(t)) return w;
    // the full-size word level with it, nearest horizontally
    let near: TLWord | null = null;
    let dist = Infinity;
    for (const b of big) {
      if (w.y2 < b.y || w.y > b.y2) continue;
      const d = w.x >= b.x2 ? w.x - b.x2 : b.x >= w.x2 ? b.x - w.x2 : 0;
      if (d < dist) (dist = d), (near = b);
    }
    if (!near || dist > h) return w;
    const up = cy(w) < cy(near);
    return { ...w, y: near.y, y2: near.y2, t: [...t].map((c) => (up ? SUP : SUB)[c] ?? c).join(''), script: true };
  });
}

function bands(words0: TLWord[], h: number): Band[] {
  const words = scriptify(words0, h);
  const ws = [...words].sort((a, b) => cy(a) - cy(b));
  const rows: TLWord[][] = [];
  for (const w of ws) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(cy(w) - last.reduce((s, x) => s + cy(x), 0) / last.length) <= h * 0.32) last.push(w);
    else rows.push([w]);
  }
  // rows with Persian words (or long rows) are lines of their own; short Latin / number rows that
  // sit closer than a line pitch (a fraction's numerator or denominator, an exponent row) attach to
  // the nearest such line, which is then marked stacked. Two text lines are never merged.
  const isText = (r: TLWord[]) => r.length >= 5 || r.some((w) => /[\u0600-\u06FF]/.test(w.t.replace(/[۰-۹٫،]/g, '')));
  const centre = (r: TLWord[]) => r.reduce((s, x) => s + cy(x), 0) / r.length;
  const out: Band[] = [];
  const mains = rows.filter(isText);
  const extra: TLWord[][] = [];
  const byMain = new Map<TLWord[], Band>(mains.map((r) => [r, { words: [...r], stacked: false }]));
  for (const r of rows) {
    if (byMain.has(r)) continue;
    const c = centre(r);
    let best: TLWord[] | null = null;
    for (const m of mains) if (Math.abs(centre(m) - c) < h * 0.95 && (!best || Math.abs(centre(m) - c) < Math.abs(centre(best) - c))) best = m;
    if (best) {
      const b = byMain.get(best)!;
      b.words.push(...r);
      b.stacked = true;
    } else extra.push(r);
  }
  // math-only rows with no text line nearby: neighbouring ones form one band
  let prevC = -1e9;
  const loose: Band[] = [];
  for (const r of extra) {
    const c = centre(r);
    const last = loose[loose.length - 1];
    if (last && c - prevC < h * 0.82) {
      last.words.push(...r);
      last.stacked = true;
    } else loose.push({ words: [...r], stacked: false });
    prevC = c;
  }
  out.push(...byMain.values(), ...loose);
  out.sort((a, b) => Math.min(...a.words.map(cy)) - Math.min(...b.words.map(cy)));
  // short math-only lines right above each other (a fraction's numerator and denominator)
  const mathOnly = (b: Band) => b.words.length <= 3 && b.words.every((w) => !/[\u0600-\u06FF]/.test(w.t.replace(/[۰-۹٫،]/g, '')));
  for (let i = out.length - 1; i > 0; i--) {
    const a = out[i - 1]!;
    const b = out[i]!;
    const ax = union(a.words);
    const bx = union(b.words);
    const overlap = Math.min(ax.x2, bx.x2) - Math.max(ax.x, bx.x);
    if (mathOnly(a) && mathOnly(b) && overlap > 0 && bx.y - ax.y2 < h * 0.9) {
      a.words.push(...b.words);
      a.stacked = true;
      out.splice(i, 1);
    }
  }
  // a much smaller word inside a line is an exponent / index
  for (const b of out) if (!b.stacked && b.words.some((w) => hgt(w) < h * 0.8 && /[0-9۰-۹+\-−]/.test(w.t))) b.stacked = true;
  return out;
}

const textOf = (ws: TLWord[]) => cleanLayerText(normalizeFa(lineText(ws)));

export function parseBookletPage(l: PageLayout, lessons: string[] = []): BookletPage | null {
  // the «ردیف» column: question numbers alone at the right edge, clear of the question text
  // (the table's header and borders are often drawn, not text)
  const nums = l.words.filter((w) => w.x > l.w * 0.91 && DIGITS.test(w.t));
  if (!nums.length) return null;
  const numX = Math.min(...nums.map((w) => w.x)) - 4;
  // the question text must stay clear of that column (otherwise it's an ordinary page)
  const body = l.words.filter((w) => w.x2 < numX);
  const crossing = l.words.filter((w) => w.x < numX && w.x2 >= numX && w.y > Math.min(...nums.map((n) => n.y)) - 4);
  if (body.length < 5 || crossing.length > 2) return null;
  const head = l.words.find((w) => w.t === 'ردیف' && w.x >= numX - 20);
  const top = head ? head.y2 + 2 : 0;
  const anchors = nums.filter((w) => w.y > top).sort((a, b) => a.y - b.y);
  const content = l.words.filter((w) => cx(w) < numX && w.y > top - 1 && !(w.y < top + 4 && /^سؤ?و?ال$/.test(w.t)));
  const images = l.images.filter((b) => cx(b) < numX && b.y2 > top);
  const H = median(content.map(hgt));
  const lessonRe = lessons.length ? new RegExp('^(' + lessons.map((x) => x.replace(/[‌\s]+/g, '[‌\\s]*')).join('|') + ')(\\s|$|[۰-۹0-9])') : null;
  const isHeading = (t: string) => t.split(' ').length <= 7 && (HEADING_RE.test(t) || !!lessonRe?.test(t));

  // headings: short lines naming a lesson, right above a question
  const lines = bands(content, H);
  const headings: { y: number; t: string; words: TLWord[] }[] = [];
  for (const b of lines) {
    const t = textOf(b.words);
    if (!b.stacked && isHeading(t) && !b.words.some((w) => MARK.test(w.t))) headings.push({ y: Math.min(...b.words.map((w) => w.y)), t, words: b.words });
  }
  const headingWords = new Set(headings.flatMap((x) => x.words));

  const out: BookletPage = { questions: [], lastHeading: null, carry: '' };
  const firstY = anchors[0] ? anchors[0].y - 4 : l.h;
  out.carry = textOf(content.filter((w) => !headingWords.has(w) && w.y2 < firstY && w.y > top));
  let heading: string | null = null;

  anchors.forEach((a, i) => {
    const y0 = a.y - 4;
    const y1 = anchors[i + 1] ? anchors[i + 1]!.y - 4 : l.h;
    const ws = content.filter((w) => !headingWords.has(w) && cy(w) >= y0 && cy(w) < y1);
    // the heading that applies: the last one above this question's first line (it may sit above
    // the number, or level with it inside the question's cell)
    const firstY = ws.length ? Math.min(...ws.map((w) => w.y)) : y1;
    for (const hd of headings) if (hd.y < firstY) heading = hd.t;
    const imgs = images.filter((b) => cy(b) >= y0 && cy(b) < y1);
    const q = parseRegion(asciiN(a.t), l.page, heading, ws, imgs, H);
    const all = [...ws, ...imgs];
    q.region = all.length ? pad({ x: Math.min(...all.map((b) => b.x)), y: y0 + 2, x2: numX + 30, y2: Math.max(...all.map((b) => b.y2)) }, 4) : { x: 20, y: y0, x2: numX + 30, y2: y1 };
    out.questions.push(q);
  });
  out.lastHeading = heading;
  for (const hd of headings) if (!anchors.length || hd.y > anchors[anchors.length - 1]!.y) out.lastHeading = hd.t;
  return out;
}

function parseRegion(num: number, page: number, heading: string | null, words: TLWord[], images: Box[], H: number): BookletQuestion {
  const q: BookletQuestion = { srcNum: num, page, heading, stem: [], statements: [], options: [], figure: null, hasImage: false, hasFormula: false, warnings: [], region: { x: 0, y: 0, x2: 0, y2: 0 } };

  // ---- option markers: the last ۱) that has a ۲), ۳) and ۴) at or below it
  const marks = words.filter((w) => MARK.test(w.t));
  const val = (w: TLWord) => asciiN(MARK.exec(w.t)![1]!);
  let picked: TLWord[] | null = null;
  for (const m1 of marks.filter((m) => val(m) === 1).sort((a, b) => b.y - a.y)) {
    const seq = [m1];
    for (const k of [2, 3, 4]) {
      const c = marks.filter((m) => val(m) === k && m.y >= m1.y - H * 0.8).sort((a, b) => a.y - b.y)[0];
      if (c) seq.push(c);
    }
    if (seq.length === 4) {
      picked = seq;
      break;
    }
  }
  const optStart = picked ? Math.min(...picked.map((m) => m.y)) - H * 0.6 : Infinity;

  // ---- images: one inside an option's band is that option's picture; the rest form the figure
  const cols: TLWord[][] = [];
  if (picked) {
    for (const m of [...picked].sort((a, b) => b.x2 - a.x2)) {
      const c = cols.find((c) => Math.abs(c[0]!.x2 - m.x2) < 16);
      if (c) c.push(m);
      else cols.push([m]);
    }
    cols.forEach((c) => c.sort((a, b) => a.y - b.y));
  }
  const colOf = (b: Box) => {
    // the nearest marker column to the right of the element
    let best: TLWord[] | null = null;
    for (const c of cols) if (c[0]!.x2 >= cx(b) - 2 && (!best || c[0]!.x2 < best[0]!.x2)) best = c;
    return best;
  };
  // markers sit level with an option's first line or centred on a wrapped one: take the nearest
  const markOf = (b: Box, col: TLWord[]) => col.reduce((m, x) => (Math.abs(cy(x) - cy(b)) < Math.abs(cy(m) - cy(b)) ? x : m), col[0]!);
  const bandOf = (m: TLWord, col: TLWord[], yEnd: number) => {
    const i = col.indexOf(m);
    return { y: m.y - H * 0.6, y2: col[i + 1] ? col[i + 1]!.y - H * 0.6 : yEnd };
  };
  const yEnd = Math.max(...words.map((w) => w.y2), ...images.map((b) => b.y2), 0) + 2;
  const optImages = new Map<TLWord, Box[]>();
  const figImages: Box[] = [];
  for (const im of images) {
    const col = cy(im) >= optStart ? colOf(im) : null;
    if (col) {
      const m = markOf(im, col);
      const band = bandOf(m, col, yEnd);
      if (im.y >= band.y - 4 && im.y2 <= band.y2 + 4 && hgt(im) < H * 9) {
        optImages.set(m, [...(optImages.get(m) ?? []), im]);
        continue;
      }
    }
    figImages.push(im);
  }
  let figBox: Box | null = null;
  if (figImages.length) {
    figBox = pad(union(figImages), 3);
    // labels drawn as text on top of the picture (ⅰ, A, «شکل ۱») belong to the crop
    const labels = words.filter((w) => inside(w, pad(figBox!, 6)) && !MARK.test(w.t));
    if (labels.length) figBox = pad(union([figBox, ...labels]), 2);
  }
  const inFig = (w: TLWord) => !!figBox && inside(w, figBox);
  const optImgBoxes = [...optImages.values()].flat();
  const rest = words.filter((w) => !inFig(w) && !optImgBoxes.some((b) => inside(w, pad(b, 3))));
  q.figure = figBox;

  // ---- stem
  const stemWords = rest.filter((w) => cy(w) < optStart);
  const stemLines: string[] = [];
  const pieces: StemPiece[] = [];
  let mode: 'stem' | 'stmt' = 'stem';
  // «آ) ب) پ) ت)» items are referred to by those letters in the options: keep them in the text
  const altStyle = bands(stemWords, H).some((b) => /^(آ|پ|ت|ث)\s*\)/.test(textOf(b.words)));
  const pushText = (t: string) => {
    const last = pieces[pieces.length - 1];
    if (last && last.k === 'text') last.t += (/^[آبپتثج]\)/.test(t) || /\n$/.test(last.t) ? '\n' : ' ') + t;
    else pieces.push({ k: 'text', t });
  };
  for (const b of bands(stemWords, H)) {
    const t = textOf(b.words);
    if (!t) continue;
    if (b.stacked) {
      q.hasFormula = true;
      if (mode === 'stmt' && q.statements.length) {
        // a formula inside a statement can't be cropped into it: keep the readable text
        q.statements[q.statements.length - 1] += ' ' + latexToText(t);
        q.warnings.push('یکی از گزاره‌ها فرمول داره؛ متنش رو چک کن');
        continue;
      }
      for (const pc of splitFormulaBand(b.words, H)) {
        if (pc.k === 'crop') pieces.push(pc);
        else pushText(latexToText(pc.t));
      }
      stemLines.push(t);
      continue;
    }
    if (hasLatex(t) || MATH.test(t)) q.hasFormula = true;
    const tt = latexToText(t);
    if ((!altStyle && STMT_FA.test(tt)) || (BULLET.test(tt) && /^\S\s/.test(tt) && tt.length > 6)) {
      q.statements.push(tt.replace(STMT_FA, '').replace(BULLET, ''));
      mode = 'stmt';
      continue;
    }
    if (mode === 'stmt' && q.statements.length && !STMT_ALT.test(tt)) {
      q.statements[q.statements.length - 1] += ' ' + tt;
      continue;
    }
    pushText(tt);
    stemLines.push(tt);
  }
  q.stem = pieces.map((p) => (p.k === 'text' ? { k: 'text', t: p.t.trim() } : p));

  // ---- options
  if (picked) {
    const optWords = rest.filter((w) => cy(w) >= optStart && !MARK.test(w.t));
    const byMark = new Map<TLWord, TLWord[]>(picked.map((m) => [m, []]));
    for (const w of optWords) {
      const col = colOf(w);
      if (!col) continue;
      byMark.get(markOf(w, col))?.push(w);
    }
    q.options = picked.map((m) => {
      const ws = byMark.get(m) ?? [];
      const o: OptPiece = { text: '' };
      const img = optImages.get(m);
      if (img?.length) o.image = pad(union(img), 2);
      if (!ws.length) return o;
      const bs = bands(ws, H);
      if (bs.length === 1 && bs[0]!.stacked) {
        const rows = [...ws].sort((a, b) => cy(a) - cy(b));
        const mid = (cy(rows[0]!) + cy(rows[rows.length - 1]!)) / 2;
        const num = rows.filter((w) => cy(w) < mid);
        const den = rows.filter((w) => cy(w) >= mid);
        const nt = textOf(num);
        const dt = textOf(den);
        q.hasFormula = true;
        if (num.length && den.length && nt.length <= 6 && dt.length <= 6 && !/\s/.test(nt + dt)) o.frac = [nt, dt];
        else o.crop = pad(union(ws), 2);
        return o;
      }
      const t = bs.map((b) => textOf(b.words)).join(' ');
      if (hasLatex(t) || MATH.test(t)) q.hasFormula = true;
      if (bs.some((b) => b.stacked)) {
        o.crop = pad(union(ws), 2);
        return o;
      }
      o.text = latexToText(t);
      return o;
    });
  } else q.warnings.push('گزینه‌های ۱) تا ۴) پیدا نشد');

  q.hasImage = !!q.figure || q.options.some((o) => o.image);
  if (!stemLines.length && !q.stem.length) q.warnings.push('متن سؤال پیدا نشد');
  return q;
}

/**
 * A line with a typeset formula → text before it, the formula as a crop, text after it (in reading
 * order). Only the formula is cropped, so it shows at the size of the surrounding text on a phone.
 */
export function splitFormulaBand(words: TLWord[], H: number): StemPiece[] {
  const rows: TLWord[][] = [];
  for (const w of [...words].sort((a, b) => cy(a) - cy(b))) {
    const r = rows.find((r) => Math.abs(cy(r[0]!) - cy(w)) <= H * 0.32);
    if (r) r.push(w);
    else rows.push([w]);
  }
  const main = rows.reduce((a, b) => (b.length > a.length ? b : a), rows[0]!);
  const isOff = (w: TLWord) => !main.includes(w) || hgt(w) < H * 0.8;
  const off = words.filter(isOff).sort((a, b) => a.x - b.x);
  if (!off.length) return [{ k: 'crop', box: pad(union(words), 2) }];
  // clusters of raised / lowered words, grown over the Latin and number words around them
  const regions: TLWord[][] = [];
  for (const w of off) {
    const last = regions[regions.length - 1];
    if (last && w.x - Math.max(...last.map((x) => x.x2)) < H * 1.2) last.push(w);
    else regions.push([w]);
  }
  const mainRest = main.filter((w) => !isOff(w));
  for (const r of regions) {
    for (let grew = true; grew; ) {
      grew = false;
      const u = union(r);
      for (const w of mainRest) {
        if (r.includes(w)) continue;
        const overlaps = w.x < u.x2 && w.x2 > u.x;
        const near = w.x2 <= u.x ? u.x - w.x2 < H * 0.8 : w.x - u.x2 < H * 0.8;
        if (overlaps || (near && !isRtlWord(w.t))) {
          r.push(w);
          grew = true;
        }
      }
    }
  }
  // merge regions that now overlap
  const merged: TLWord[][] = [];
  for (const r of regions.sort((a, b) => union(a).x - union(b).x)) {
    const last = merged[merged.length - 1];
    if (last && union(r).x <= union(last).x2 + 2) last.push(...r.filter((w) => !last.includes(w)));
    else merged.push([...r]);
  }
  const used = new Set(merged.flat());
  type Seg = { x2: number; crop?: Box; words?: TLWord[] };
  const segs: Seg[] = merged.map((r) => ({ x2: union(r).x2, crop: pad(union(r), 2) }));
  for (const w of mainRest.filter((w) => !used.has(w))) segs.push({ x2: w.x2, words: [w] });
  segs.sort((a, b) => b.x2 - a.x2); // right to left
  const out: (StemPiece | { k: 'ws'; ws: TLWord[] })[] = [];
  for (const sg of segs) {
    if (sg.crop) {
      out.push({ k: 'crop', box: sg.crop });
      continue;
    }
    const last = out[out.length - 1];
    if (last && last.k === 'ws') last.ws.push(...sg.words!);
    else out.push({ k: 'ws', ws: [...sg.words!] });
  }
  return out.map((p): StemPiece => (p.k === 'ws' ? { k: 'text', t: textOf(p.ws) } : p)).filter((p) => p.k === 'crop' || p.t);
}
