// Turns OCR text of konkur booklet pages into questions.
//
// Conventions handled (Sanjesh / Ghalamchi / Gaj style booklets):
//   «۲۱- متن سؤال …»            question start (also ۲۱. / ۲۱ـ / 21-)
//   «الف) …» … «د) …»           statements of a «چند مورد» question (before the options)
//   «۱) …  ۲) …  ۳) …  ۴) …»    four options, one per line or several on one line; «(۱» from
//                               mirrored OCR output is accepted too
//   «زیست‌شناسی ۲ – یازدهم»      a lesson / grade label that applies to the questions after it
// A question that runs onto the next page is continued. Everything is reviewed by an admin
// before it reaches the bank, so the parser prefers keeping text over dropping it.
import type { OcrBox, OcrWord } from './farazin.ts';

export interface Line {
  text: string;
  box: OcrBox | null;
  words?: OcrWord[];
}
export interface ParsedQuestion {
  /** number printed in the booklet */
  srcNum: number | null;
  page: number;
  grade: string;
  lesson: string;
  text: string;
  statements: string[];
  options: string[];
  /** boxes of the lines that belong to this question, per page (for figure detection) */
  boxes: { page: number; box: OcrBox }[];
  warnings: string[];
}

const FA = '۰۱۲۳۴۵۶۷۸۹';
const AR = '٠١٢٣٤٥٦٧٨٩';
/** digits → ASCII (for numbers we parse) */
export const asciiDigits = (s: string) => s.replace(/[۰-۹]/g, (d) => String(FA.indexOf(d))).replace(/[٠-٩]/g, (d) => String(AR.indexOf(d)));

/** Arabic letter forms → Persian, Arabic-Indic digits → Persian, tidy spaces. Latin/math is left as-is. */
export function normalizeFa(s: string): string {
  return s
    .replace(/ي/g, 'ی')
    .replace(/ى/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[٠-٩]/g, (d) => FA[AR.indexOf(d)]!)
    .replace(/‏|‎/g, '')
    .replace(/[ \t ]+/g, ' ')
    .trim();
}

const GRADE_WORDS: [RegExp, string][] = [
  [/دوازدهم/, 'دوازدهم'],
  [/یازدهم/, 'یازدهم'],
  [/دهم/, 'دهم'],
];

const Q_START = /^\s*([0-9۰-۹٠-٩]{1,3})\s*[-–—ـ.]\s*(.*)$/;
const STATEMENT = /^\s*\(?\s*(الف|ب|ج|د)\s*[)\-–]\s*(.*)$/;
const OPT_MARK = /(^|\s)(?:\(\s*([1-4۱-۴])(?=\s)|([1-4۱-۴])\s*\))/g;

/** Splits a line at option markers «۱)» … «۴)» (or «(۱» …). Returns null when it is not an option line. */
export function splitOptions(line: string, nextExpected: number): { n: number; text: string }[] | null {
  const marks: { n: number; at: number; len: number }[] = [];
  for (const m of line.matchAll(OPT_MARK)) {
    const n = Number(asciiDigits(m[2] ?? m[3]!));
    marks.push({ n, at: m.index! + m[1]!.length, len: m[0].length - m[1]!.length });
  }
  if (!marks.length || marks[0]!.at > 2 || marks[0]!.n !== nextExpected) return null;
  // keep only the run of consecutive numbers starting at nextExpected
  const run: typeof marks = [];
  for (const m of marks) if (m.n === nextExpected + run.length) run.push(m);
  return run.map((m, i) => ({ n: m.n, text: line.slice(m.at + m.len, i + 1 < run.length ? run[i + 1]!.at : undefined).trim() }));
}

export interface ParseCtx {
  lessons: string[];
  defaultGrade: string;
  defaultLesson: string;
}

/** Label line → lesson/grade, when it names a known lesson (and is short). */
function labelOf(line: string, lessons: string[]): { lesson?: string; grade?: string } | null {
  if (line.length > 60) return null;
  const plain = line.replace(/‌/g, '');
  const lesson = [...lessons].sort((a, b) => b.length - a.length).find((l) => plain.includes(l.replace(/‌/g, '')) || plain.includes(l.replace(/‌/g, ' ')));
  const grade = GRADE_WORDS.find(([re]) => re.test(line))?.[1];
  if (!lesson) return null;
  return { lesson, grade };
}

/** Parses pages in order; a question that does not finish on its page continues on the next one. */
export function parsePages(pages: { page: number; lines: Line[] }[], ctx: ParseCtx): ParsedQuestion[] {
  const out: ParsedQuestion[] = [];
  let grade = ctx.defaultGrade;
  let lesson = ctx.defaultLesson;
  let cur: ParsedQuestion | null = null;
  let lastNum: number | null = null;
  let tail: 'stem' | 'statement' | 'option' = 'stem';

  const finish = () => {
    if (!cur) return;
    cur.text = normalizeFa(cur.text);
    cur.statements = cur.statements.map(normalizeFa).filter(Boolean);
    cur.options = cur.options.map(normalizeFa);
    if (cur.options.length !== 4) cur.warnings.push(cur.options.length ? `${cur.options.length} گزینه پیدا شد (باید ۴ تا باشه)` : 'گزینه‌ها پیدا نشد');
    if (cur.options.some((o) => !o)) cur.warnings.push('یکی از گزینه‌ها خالیه');
    if (!cur.text) cur.warnings.push('متن سؤال خالیه');
    if (cur.text || cur.options.length) out.push(cur);
    cur = null;
  };

  for (const { page, lines } of pages) {
    for (const ln of lines) {
      const line = normalizeFa(ln.text);
      if (!line) continue;
      const add = (b: OcrBox | null) => b && cur?.boxes.push({ page, box: b });

      const q = Q_START.exec(line);
      const qn = q ? Number(asciiDigits(q[1]!)) : null;
      // a number at the start is a new question unless it is obviously an option or a lower number inside a question
      if (q && qn != null && qn > 0 && (lastNum == null || qn > lastNum) && !(cur && (cur as ParsedQuestion).options.length > 0 && (cur as ParsedQuestion).options.length < 4 && qn <= 4)) {
        finish();
        cur = { srcNum: qn, page, grade, lesson, text: q[2]!, statements: [], options: [], boxes: [], warnings: [] };
        lastNum = qn;
        tail = 'stem';
        add(ln.box);
        continue;
      }
      if (!cur || (cur as ParsedQuestion).options.length === 4) {
        const lb = labelOf(line, ctx.lessons);
        if (lb) {
          finish();
          if (lb.lesson) lesson = lb.lesson;
          if (lb.grade) grade = lb.grade;
          continue;
        }
        if (!cur) continue; // header / footer / instructions
      }
      const c = cur as ParsedQuestion;
      const opts = splitOptions(line, c.options.length + 1);
      if (opts && c.options.length < 4) {
        for (const o of opts) if (c.options.length < 4) c.options.push(o.text);
        tail = 'option';
        add(ln.box);
        continue;
      }
      if (c.options.length === 0) {
        const st = STATEMENT.exec(line);
        if (st) {
          c.statements.push(st[2]!);
          tail = 'statement';
          add(ln.box);
          continue;
        }
      }
      if (tail === 'option' && c.options.length) {
        if (c.options.length === 4 && line.length < 4) continue; // page number / stray mark
        c.options[c.options.length - 1] += ' ' + line;
      } else if (tail === 'statement' && c.statements.length) c.statements[c.statements.length - 1] += ' ' + line;
      else c.text += (c.text ? ' ' : '') + line;
      add(ln.box);
    }
  }
  finish();
  return out;
}

// ---------- layout: words with boxes → reading-order lines (handles two columns) ----------

/** Finds a vertical gutter between two text columns, or null for a single column. */
export function findGutter(words: OcrWord[], pageWidth: number): number | null {
  const ws = words.filter((w) => w.box && w.text.trim());
  if (ws.length < 20 || pageWidth <= 0) return null;
  const bins = 200;
  const cover = new Array<number>(bins).fill(0);
  for (const w of ws) {
    const a = Math.max(0, Math.floor((w.box!.x / pageWidth) * bins));
    const b = Math.min(bins - 1, Math.floor(((w.box!.x + w.box!.w) / pageWidth) * bins));
    for (let i = a; i <= b; i++) cover[i]!++;
  }
  // widest empty run in the middle 30%–70% of the page
  let best: [number, number] | null = null;
  let start = -1;
  for (let i = Math.floor(bins * 0.3); i <= Math.ceil(bins * 0.7); i++) {
    if (cover[i] === 0) {
      if (start < 0) start = i;
      if (!best || i - start > best[1] - best[0]) best = [start, i];
    } else start = -1;
  }
  if (!best || best[1] - best[0] + 1 < bins * 0.015) return null;
  const g = ((best[0] + best[1] + 1) / 2 / bins) * pageWidth;
  const right = ws.filter((w) => w.box!.x > g).length;
  const left = ws.length - right;
  return right > ws.length * 0.15 && left > ws.length * 0.15 ? g : null;
}

function groupLines(ws: OcrWord[]): Line[] {
  const sorted = [...ws].sort((a, b) => a.box!.y + a.box!.h / 2 - (b.box!.y + b.box!.h / 2));
  const lines: OcrWord[][] = [];
  for (const w of sorted) {
    const cy = w.box!.y + w.box!.h / 2;
    const last = lines[lines.length - 1];
    if (last) {
      const ref = last.reduce((s, x) => s + x.box!.y + x.box!.h / 2, 0) / last.length;
      const h = Math.max(...last.map((x) => x.box!.h), w.box!.h);
      if (Math.abs(ref - cy) < h * 0.5) {
        last.push(w);
        continue;
      }
    }
    lines.push([w]);
  }
  return lines.map((l) => {
    const ordered = l.sort((a, b) => b.box!.x + b.box!.w - (a.box!.x + a.box!.w)); // RTL: right edge first
    const x = Math.min(...l.map((w) => w.box!.x));
    const y = Math.min(...l.map((w) => w.box!.y));
    const x2 = Math.max(...l.map((w) => w.box!.x + w.box!.w));
    const y2 = Math.max(...l.map((w) => w.box!.y + w.box!.h));
    return { words: ordered, text: ordered.map((w) => w.text).join(' '), box: { x, y, w: x2 - x, h: y2 - y } };
  });
}

/** Reading-order lines for one page. With boxes: right column first, then left. Without: the text's own lines. */
export function pageLines(text: string, words: OcrWord[], pageWidth: number): Line[] {
  const boxed = words.filter((w) => w.box && w.text.trim());
  // boxes that look like whole lines (few, long) are already lines; words need grouping either way
  if (boxed.length < 3 && text.trim()) return text.split('\n').map((t) => ({ text: t, box: null }));
  if (!boxed.length) return [];
  const g = findGutter(boxed, pageWidth);
  if (g == null) return groupLines(boxed);
  const right = boxed.filter((w) => w.box!.x + w.box!.w / 2 >= g);
  const left = boxed.filter((w) => w.box!.x + w.box!.w / 2 < g);
  return [...groupLines(right), ...groupLines(left)];
}

/**
 * Figure candidates: tall vertical gaps between the lines of a question (inside its column).
 * Returns crop boxes in the page image's pixels.
 */
export function figureGaps(q: ParsedQuestion, page: number, pageW: number, minGap: number): OcrBox | null {
  const bs = q.boxes.filter((b) => b.page === page).map((b) => b.box).sort((a, b) => a.y - b.y);
  if (bs.length < 2) return null;
  const colX = Math.max(0, Math.min(...bs.map((b) => b.x)) - 10);
  const colX2 = Math.min(pageW, Math.max(...bs.map((b) => b.x + b.w)) + 10);
  let best: OcrBox | null = null;
  for (let i = 1; i < bs.length; i++) {
    const top = Math.max(...bs.slice(0, i).map((b) => b.y + b.h));
    const gap = bs[i]!.y - top;
    if (gap >= minGap && (!best || gap > best.h)) best = { x: colX, y: top + 4, w: colX2 - colX, h: gap - 8 };
  }
  return best;
}

// General, non-table layouts. Preserve line/option numbers for parsePages.
// A run of adjacent mathematical symbols is one crop in visual order.
export function markMath(line:Line, register:(box:OcrBox, original:string)=>string):string {
  if (!line.words?.length) return line.text;
  const result:string[] = [];
  let run:OcrWord[] = [];
  const flush = () => {
    if (!run.length) return;
    const text = run.map(w=>w.text).join(' ');
    const boxes = run.map(w=>w.box!);
    const x = Math.min(...boxes.map(b=>b.x)), y = Math.min(...boxes.map(b=>b.y));
    const w = Math.max(...boxes.map(b=>b.x+b.w))-x, h = Math.max(...boxes.map(b=>b.y+b.h))-y;
    const formula = /[A-Za-zα-ωΑ-Ω=+×÷±√∑∫^≤≥∞⁰-₉]/u.test(text) || /\p{N}\s*[-−/]\s*\p{N}/u.test(text);
    result.push(formula && w>0 && h>0 ? register({x,y,w,h},text) : text);
    run = [];
  };
  for (const word of line.words) {
    const t = word.text.trim();
    const prev = run.at(-1)?.box;
    if (!word.box || /^[A-Za-z]{3,}$/.test(t) || /[آ-غف-يپچژگکی]/u.test(t) || /^(?:\p{N}{1,3}[-–—ـ.]|\p{N}\)|\(\p{N})$/u.test(t) ||
      !/^[A-Za-zα-ωΑ-Ω\p{N}=+×÷±√∑∫^≤≥∞⁰-₉./()−٪%٫<>-]+$/u.test(t)) {
      flush();
      result.push(t);
    } else {
      if (prev && prev.x-word.box.x-word.box.w > Math.max(prev.h,word.box.h)) flush();
      run.push(word);
    }
  }
  flush();
  return result.join(' ');
}
