import {jobScope} from '../resilience.ts';
import {limits} from '../policy.ts';
// Question booklets («ردیف | سوال» table) exported as page pictures, with no text layer
// (e.g. an editor's «download PDF» that draws each page as one image).
// The layout is read from the picture itself: the table's ruling lines give one row per question,
// blank gaps split each row into lines and blocks (XY-cut), and the options are found by their
// layout (four in a row, two by two, or one under another, possibly beside a figure).
// Plain lines are read with Tesseract when it is confident; formulas, figures and anything it is
// not sure of are cropped from the page and shown as pictures, so nothing is read wrong.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import type { BookletQuestion, StemPiece } from './booklet.ts';
import type { Box } from './textlayer.ts';
import { tesseractOcr } from './tesseract.ts';

/** analysis resolution: enough for lines and gaps, cheap to scan */
const DPI = 100;
const K = 72 / DPI; // px → PDF points

interface Gray {
  w: number;
  h: number;
  d: Uint8Array;
}
interface R {
  x: number;
  y: number;
  x2: number;
  y2: number;
}

export async function renderGray(pdfFile: string, page: number, dpi = DPI): Promise<Gray> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-gray-'));
  try {
    const prefix = path.join(dir, 'p');
    await new Promise<void>((resolve, reject) =>
      execFile('pdftoppm', ['-f', String(page), '-l', String(page), '-r', String(dpi), '-singlefile', '-gray', pdfFile, prefix], { signal:jobScope.getStore(), timeout: 60_000 }, (e) => (e ? reject(e) : resolve())),
    );
    return parsePgm(fs.readFileSync(prefix + '.pgm'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function parsePgm(buf: Buffer): Gray {
  // P5\n<w> <h>\n<max>\n<bytes>
  let i = 0;
  const tok = () => {
    while (i < buf.length) {
      const c = buf[i]!;
      if (c === 0x23) while (i < buf.length && buf[i] !== 0x0a) i++;
      else if (c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09) i++;
      else break;
    }
    const s = i;
    while (i < buf.length && ![0x20, 0x0a, 0x0d, 0x09].includes(buf[i]!)) i++;
    return buf.subarray(s, i).toString('ascii');
  };
  if (tok() !== 'P5') throw new Error('not a PGM');
  const w = Number(tok()), h = Number(tok());
  tok();
  i++;
  return { w, h, d: new Uint8Array(buf.subarray(i, i + w * h)) };
}

const DARK = 170;
const dark = (g: Gray, x: number, y: number) => g.d[y * g.w + x]! < DARK;
/** table rules are often light grey */
const rule = (g: Gray, x: number, y: number) => g.d[y * g.w + x]! < 232;

/** positions (grouped) where a straight dark run of at least `min` pixels exists */
function lines(g: Gray, dir: 'h' | 'v', min: number): { at: number; from: number; to: number }[] {
  const n = dir === 'h' ? g.h : g.w;
  const len = dir === 'h' ? g.w : g.h;
  const hits: { at: number; from: number; to: number }[] = [];
  for (let a = 0; a < n; a++) {
    let run = 0, best = 0, bestEnd = 0;
    for (let b = 0; b < len; b++) {
      const on = dir === 'h' ? rule(g, b, a) : rule(g, a, b);
      // tolerate 2 px breaks (anti-aliasing, crossings)
      if (on) run++;
      else if (run && b + 2 < len && (dir === 'h' ? rule(g, b + 1, a) || rule(g, b + 2, a) : rule(g, a, b + 1) || rule(g, a, b + 2))) run++;
      else run = 0;
      if (run > best) (best = run), (bestEnd = b);
    }
    if (best >= min) hits.push({ at: a, from: bestEnd - best + 1, to: bestEnd });
  }
  const out: { at: number; from: number; to: number }[] = [];
  for (const h of hits) {
    const last = out[out.length - 1];
    if (last && h.at - last.at <= 3) (last.from = Math.min(last.from, h.from)), (last.to = Math.max(last.to, h.to));
    else out.push({ ...h });
  }
  return out;
}

/** tight box of the ink inside r (null if blank), ignoring `skip` (ruling lines) */
function inkBox(g: Gray, r: R): R | null {
  let x = Infinity, y = Infinity, x2 = -1, y2 = -1;
  for (let yy = Math.max(0, r.y); yy < Math.min(g.h, r.y2); yy++)
    for (let xx = Math.max(0, r.x); xx < Math.min(g.w, r.x2); xx++)
      if (dark(g, xx, yy)) {
        if (xx < x) x = xx;
        if (xx > x2) x2 = xx;
        if (yy < y) y = yy;
        if (yy > y2) y2 = yy;
      }
  return x2 < 0 ? null : { x, y, x2: x2 + 1, y2: y2 + 1 };
}

function rowInk(g: Gray, r: R): number[] {
  const out: number[] = [];
  for (let y = r.y; y < r.y2; y++) {
    let n = 0;
    for (let x = r.x; x < r.x2; x++) if (dark(g, x, y)) n++;
    out.push(n);
  }
  return out;
}
function colInk(g: Gray, r: R): number[] {
  const out: number[] = [];
  for (let x = r.x; x < r.x2; x++) {
    let n = 0;
    for (let y = r.y; y < r.y2; y++) if (dark(g, x, y)) n++;
    out.push(n);
  }
  return out;
}
/** splits a projection into ink runs separated by blank gaps of at least `gap` */
function runs(p: number[], gap: number): [number, number][] {
  const out: [number, number][] = [];
  let s = -1, blank = 0;
  for (let i = 0; i < p.length; i++) {
    if (p[i]! > 0) {
      if (s < 0) s = i;
      else if (blank >= gap) {
        out.push([s, i - blank]);
        s = i;
      }
      blank = 0;
    } else if (s >= 0) blank++;
  }
  if (s >= 0) out.push([s, p.length - blank]);
  return out;
}

/** horizontal bands (lines) of r */
const bandsOf = (g: Gray, r: R, gap = 3): R[] =>
  runs(rowInk(g, r), gap).map(([a, b]) => inkBox(g, { x: r.x, y: r.y + a, x2: r.x2, y2: r.y + b })!).filter(Boolean);
/** blocks of a band split at wide blank columns */
const segsOf = (g: Gray, r: R, gap: number): R[] =>
  runs(colInk(g, r), gap).map(([a, b]) => inkBox(g, { x: r.x + a, y: r.y, x2: r.x + b, y2: r.y2 })!).filter(Boolean);

const W = (r: R) => r.x2 - r.x;
const Hh = (r: R) => r.y2 - r.y;
const union = (rs: R[]): R => ({ x: Math.min(...rs.map((r) => r.x)), y: Math.min(...rs.map((r) => r.y)), x2: Math.max(...rs.map((r) => r.x2)), y2: Math.max(...rs.map((r) => r.y2)) });
const toPt = (r: R, pad = 2): Box => ({ x: Math.max(0, (r.x - pad) * K), y: Math.max(0, (r.y - pad) * K), x2: (r.x2 + pad) * K, y2: (r.y2 + pad) * K });

export interface ImageBookletPage {
  questions: (BookletQuestion & { numRead: number | null })[];
  /** ink at the top of the table without a number: the previous page's last question goes on */
  carry: Box | null;
}

type LineRead = {
  text: string; conf: number; minConf: number;
  words?: { text:string; conf:number; x:number; x2:number }[];
};
export interface ImageBookletOpts {
  check?: () => void;
  /** reads a small area (PDF points) as one line of text; null when not sure */
  readLine?: (b: Box) => Promise<LineRead | null>;
  readNumber?: (b: Box) => Promise<number | null>;
}

/** Finds the booklet table on a page picture; null when the page isn't laid out that way. */
export async function parseImageBookletPage(pdfFile: string, page: number, o: ImageBookletOpts = {}): Promise<ImageBookletPage | null> {
  const g = await renderGray(pdfFile, page);

  const vs = lines(g, 'v', g.h * 0.2);
  // the «ردیف» column: two long vertical lines close to the right edge
  const right = vs.filter((v) => v.at > g.w * 0.8).sort((a, b) => b.at - a.at);
  const outer = right[0];
  if (!outer) return null;
  const leftLine = vs.filter((v) => v.at < g.w * 0.2).sort((a, b) => a.at - b.at)[0];
  const left = leftLine ? leftLine.at : Math.round(g.w * 0.02);
  // Some booklets have row rules but no printed separator. Verify the
  // isolated number in the right margin of each row before accepting it.
  const borderless = right.length === 1;
  if (borderless && !leftLine) return null;
  const sep = right[1] ?? {
    at: Math.round(outer.at-g.w*0.12), from: Math.min(outer.from,leftLine!.from), to:outer.to
  };
  if (outer.at - sep.at < g.w * 0.025 || outer.at - sep.at > g.w * 0.14) return null;
  const top = sep.from, bottom = sep.to;
  const hs = lines(g, 'h', (sep.at - left) * 0.8).filter((h) => h.at >= top - 4 && h.at <= bottom + 4);
  const ys = [...new Set([top, ...hs.map((h) => h.at), bottom])].sort((a, b) => a - b).filter((y, i, a) => i === 0 || y - a[i - 1]! > 6);
  if (ys.length < 2) return null;

  o.check?.();
  const hi = await renderGray(pdfFile, page, HI_DPI);
  eraseRules(g, Math.round((sep.at - left) * 0.3), Math.round(g.h * 0.15));
  const out: ImageBookletPage = { questions: [], carry: null };
  for (let i = 0; i + 1 < ys.length; i++) {
    const y0 = ys[i]! + 3, y1 = ys[i + 1]! - 2;
    if (y1 - y0 < 10) continue;
    let split = sep.at;
    if (borderless) {
      const row = { x:left+4, y:y0, x2:outer.at-4, y2:y1 };
      const blocks = segsOf(g,row,Math.round(g.w*0.023)).filter(b => b.x < outer.at-g.w*0.045);
      const badge = blocks.at(-1), content = blocks.at(-2);
      if (!badge || !content || badge.x < g.w*0.85 || W(badge)>g.w*0.055 || Hh(badge)>g.h*0.035) continue;
      split = Math.round((badge.x+content.x2)/2);
    }
    const numCell: R = { x: split + 3, y: y0, x2: borderless ? Math.round(outer.at-g.w*0.045) : outer.at - 3, y2: y1 };
    const cell: R = { x: left + 4, y: y0, x2: split - 3, y2: y1 };
    const numInk = inkBox(g, numCell);
    const ink = inkBox(g, cell);
    if (!ink) continue;
    // header row «ردیف | سوال»: a wide word in the number cell, one short line in the cell
    if (numInk && W(numInk) > W(numCell) * 0.5 && Hh(ink) < 30) continue;
    if (!numInk) {
      if (!out.questions.length) out.carry = toPt(ink, 3);
      continue;
    }
    o.check?.();
    const numRead = o.readNumber ? await o.readNumber(toPt(numInk, 4)).catch(() => null) : null;
    const q = await readQuestion(g, hi, ink, page, o);
    out.questions.push({ ...q, numRead, region: toPt({ x: cell.x, y: y0, x2: outer.at, y2: y1 }, 0) });
  }
  return out.questions.length || out.carry ? out : null;
}

type Group = R[];

export function keepSymbolGrid(cells: R[], words: string[]) {
  if (cells.length !== 4 || words.length !== 4 || words.filter(Boolean).length > 2 ||
      words.some(t => t.length > 4 || /\s/.test(t))) return false;
  const widths = cells.map(W), heights = cells.map(Hh);
  return Math.min(...widths) > 40 && Math.min(...widths) >= Math.max(...widths) * 0.7 &&
    Math.min(...heights) >= Math.max(...heights) * 0.62 && Math.max(...heights) < 40;
}

export function splitIllustratedGrid(g: Gray, ink: R) {
  let first = bandsOf(g, ink);
  const figures: R[] = [];
  // A chart overlapping a 2x2 grid can join the whole stem into one
  // band. Recover the prose column before estimating typical line height.
  if (first.length === 2 && Hh(first[0]!) > 65 && Hh(first[1]!) < 45) {
    const parts = segsOf(g, ink, 15);
    const right = parts.at(-1)!;
    if (parts.length >= 2 && W(right) > W(ink) * .45 && right.x < first[1]!.x) {
      const col = bandsOf(g, right);
      if (col.length >= 3) {
        const a = segsOf(g, col.at(-2)!, 32), b = segsOf(g, col.at(-1)!, 32);
        if (a.length === 2 && b.length === 2 && a.every((r,i) => Math.abs(r.x2 - b[i]!.x2) < 12)) {
          figures.push(union(parts.slice(0, -1)));
          first = col;
        }
      }
    }
  }
  const lineH = pct(first.filter(b => Hh(b) < 40 && Hh(b) > 9).map(Hh), 0.3) || 14;
  // Two stacked rows of graph choices: each half contains a large plot
  // and a small isolated option marker. Keep axes and labels together.
  let graphs: R[] | undefined;
  if (first.length >= 3 && first.slice(-2).every(b => Hh(b) > lineH * 2.6)) {
    const cells = first.slice(-2).flatMap(b => {
      const split = Math.round((b.x + b.x2) / 2);
      if (colInk(g, b).slice(split - b.x - 6, split - b.x + 6).some(Boolean)) return [];
      return [inkBox(g, {...b, x:split}), inkBox(g, {...b, x2:split})].filter((r): r is R => !!r);
    });
    if (cells.length === 4 && cells.every((c,i) => Hh(c) > lineH * 2.6 && W(c) > lineH * 4 &&
        Math.abs(c.x2 - cells[i%2]!.x2) < lineH && W(segsOf(g, c, 8).at(-1)!) < lineH * 1.5)) {
      graphs = cells;
      first = first.slice(0, -2);
    }
  }
  return { first, figures, graphs, lineH };
}

async function readQuestion(g: Gray, hi: Gray, ink: R, page: number, o: ImageBookletOpts): Promise<BookletQuestion> {
  const q: BookletQuestion = { srcNum: 0, page, heading: null, stem: [], statements: [], options: [], figure: null, hasImage: false, hasFormula: false, warnings: [], region: { x: 0, y: 0, x2: 0, y2: 0 } };
  const { figures, graphs, lineH, first: bands } = splitIllustratedGrid(g, ink);
  let first = bands;
  // A faint chart can be split vertically into many short fragments.
  for (const b of graphs ? [] : first.slice(0, -1)) {
    const lower = inkBox(g, {...ink, y:b.y2});
    if (!lower || Hh(lower) < 4*lineH) continue;
    const blocks = segsOf(g, lower, Math.round(lineH*3));
    const column = blocks.at(-1);
    if (!column || blocks.length < 2 || W(column) > W(ink)*0.55) continue;
    const chart = union(blocks.slice(0,-1));
    if (W(chart) > W(ink)*0.48 || Hh(chart) < lineH*2 || W(chart) < lineH*2) continue;
    const answers = bandsOf(g, column, Math.round(lineH*0.7));
    if (answers.length !== 4 || !answers.every(a=>Math.abs(a.x2-column.x2)<=4 && Hh(a)>lineH*0.45)) continue;
    figures.push(chart);
    first = [...first.filter(r=>r.y2<=b.y2), ...answers];
    break;
  }
  // fractions and exponents leave thin gaps inside a line: only a real line gap splits
  const top: R[] = [];
  for (const b of first) {
    const last = top[top.length - 1];
    // a fraction's numerator, bar or denominator, or a raised index: joins the line next to it
    if (last && b.y - last.y2 <= 6 && (Hh(b) < lineH * 0.75 || Hh(last) < lineH * 0.75 || W(b) < lineH * 2.5 || W(last) < lineH * 2.5)) top[top.length - 1] = union([last, b]);
    else top.push(b);
  }

  const segGap = Math.max(14, Math.round(lineH * 1.1));
  // pictures cut from the high-resolution page; a printed line shows ~19 px tall at the base size
  const scale = 19 / lineH;
  const png = (r: R): StemPiece => {
    const p = 1;
    const box = { x: r.x - p, y: r.y - p, x2: r.x2 + p, y2: r.y2 + p };
    return { k: 'png', buf: cutPng(hi, box, HI_DPI / DPI), w: W(box) * scale, h: Hh(box) * scale, box: toPt(box, 0) };
  };
  // Recognize a complete line for context. Only replace ink covered by
  // trusted words. Unmatched runs stay together (e.g. a whole equation).
  const uncertain = new Set<string>();
  const wordsMixed = async (b: R): Promise<StemPiece[]> => {
    o.check?.();
    if (!o.readLine || W(b) < lineH * 1.15 || (Hh(b) > lineH * 1.35 && W(b) < lineH * 8)) return [png(b)];
    const line = await o.readLine(toPt(b, 3)).catch(() => null);
    if (!line) return [png(b)];
    if (!line.words?.length) {
      return good(line) && line.text.trim().split(/\s+/).every(isProse)
        ? [{ k:'text', t:line.text }] : [png(b)];
    }
    const pieces = mixInk(segsOf(g, b, 2).reverse(), line.words, png, uncertain);
    // Repeated dot loss in scanned Persian units. Restrict corrections to
    // unambiguous word boundaries and context, never change digits.
    for (const pc of pieces) if (pc.k === 'text') {
      pc.t = pc.t.replace(/(^|\s)تانیه(?=$|[\s،.؟])/gu,'$1ثانیه')
        .replace(/شتاب تابت(?=$|[\s،.؟»])/gu,'شتاب ثابت');
    }
    return pieces;
  };
  const tall = (r: R) => Hh(r) > lineH * 2.6;

  // flatten: a band holding a tall block (figure) beside other blocks → figure + the others' lines
  const seq: R[] = [];
  for (const b of top) {
    const segs = segsOf(g, b, segGap);
    // Axis labels often extend just above the plot into the stem.
    const prev = seq.at(-1);
    if (prev && segs.length === 2 && tall(segs[0]!) && tall(segs[1]!)) {
      const pair = segsOf(g, prev, segGap);
      if (pair.length === 2 && pair[0]!.x >= segs[0]!.x-lineH && pair[0]!.x2 <= segs[0]!.x2+lineH
        && W(pair[0]!) < lineH*3 && b.y-prev.y2 < lineH && pair[1]!.x >= segs[1]!.x-lineH) {
        figures.push(pair[0]!);
        seq[seq.length-1] = pair[1]!;
      }
    }
    const row = mergeMarkers(segs, lineH);
    const pitch = row.length === 4 ? (row[0]!.x2-row[3]!.x2)/3 : 0;
    const graphOptions = pitch > lineH*5 && row.every((cell,i)=>Math.abs(cell.x2+i*pitch-row[0]!.x2)<lineH && tall(cell));
    if (!graphOptions && tall(b) && segs.length > 1 && segs.some(tall)) {
      // right to left: the text / options column sits at the right, the figure beside it
      const byX = [...segs].sort((a, c) => c.x2 - a.x2);
      const figs = byX.slice(1).filter((s) => tall(s) || !looksLikeText(g, s, lineH));
      const rest = segs.filter((s) => !figs.includes(s));
      if (figs.length && rest.length) {
        figures.push(...figs);
        const sub = rest.flatMap((s) => bandsOf(g, s));
        seq.push(...sub.sort((a, c) => a.y - c.y || c.x2 - a.x2));
        continue;
      }
    }
    seq.push(b);
  }

  // ---- options, searched from the end
  const maxX2 = Math.max(...seq.map((b) => b.x2));
  let opts: Group[] | null = null;
  let used = 0; // bands consumed by the options (from the end)
  const last = seq[seq.length - 1];
  const prev = seq[seq.length - 2];
  const cut = (b: R) => mergeMarkers(segsOf(g, b, segGap), lineH);
  // four in a row may sit closer than the usual gap: try narrower gaps on the last line
  const cut4 = (b: R) => {
    for (const gp of [segGap, Math.round(segGap * 0.8), Math.round(segGap * 0.65)]) {
      const r = mergeMarkers(segsOf(g, b, gp), lineH);
      if (r.length === 4) return r;
    }
    return cut(b);
  };
  if (graphs) { opts = graphs.map(r => [r]); q.hasImage = true; }
  else if (last) {
    const s1 = cut4(last);
    if (s1.length === 4) (opts = s1.sort((a, c) => c.x2 - a.x2).map((r) => [r])), (used = 1);
    else if (prev && s1.length === 2) {
      const s0 = cut(prev);
      if (s0.length === 2) {
        const [a, b] = s0.sort((x, y) => y.x2 - x.x2);
        const [c, d] = s1.sort((x, y) => y.x2 - x.x2);
        opts = [[a!], [b!], [c!], [d!]];
        used = 2;
      }
    }
  }
  if (!opts) {
    // one under another: each option's first line ends at the same right edge (its number);
    // wrapped lines are indented. Options are often indented a little from the question.
    const tail = seq.slice(-12);
    const cands = [...new Set(tail.map((b) => b.x2))].sort((a, c) => c - a);
    const stemX2 = Math.max(...seq.map((b) => b.x2));
    for (const v of cands) {
      const starts: number[] = [];
      for (let i = seq.length - 1; i >= 0 && starts.length < 4; i--) if (Math.abs(seq[i]!.x2 - v) <= 3) starts.unshift(i);
      if (starts.length !== 4) continue;
      const after = seq.slice(starts[0]);
      if (after.some((b) => b.x2 > v + 3)) continue;
      const groups = starts.map((s, k) => seq.slice(s, k < 3 ? starts[k + 1] : seq.length));
      if (groups.some((gr) => gr.length > 3)) continue;
      const width = stemX2 - Math.min(...seq.map((b) => b.x));
      // with no indent, options must at least be shorter than the question's lines
      if (v >= stemX2 - 3 && !figures.length && !groups.every((gr) => W(union(gr)) < width * 0.92)) continue;
      opts = groups;
      used = seq.length - starts[0]!;
      break;
    }
  }
  if (!opts) {
    // A faint chart may be split across several text bands. Recover the original
    // column across the full grid before attempting to OCR its axis labels.
    const grid = optionGrid(g, ink, first, lineH);
    if (grid) {
      opts = grid.options.map(cell => [cell]);
      seq.splice(0, seq.length, ...grid.stem);
      figures.splice(0, figures.length, ...grid.charts);
      used = 0;
      q.warnings.push('چیدمان گزینه‌ها از روی ستون‌ها تشخیص داده شد. ترتیب را بررسی کن.');
    }
  }
  if (!opts) q.warnings.push('گزینه‌ها پیدا نشدن؛ چکش کن');

  // ---- the question text, line by line: clean lines as text, the rest as their words cut out
  // in reading order, so the sentence keeps flowing and every symbol looks as printed
  const stemBands = seq.slice(0, seq.length - used);
  for (const b of stemBands) {
    if (q.stem.length) q.stem.push({ k:'text', t:'\n' });
    if (Hh(b) > Math.max(44, lineH * 3.5) && !looksLikeText(g, b, lineH)) {
      q.stem.push(png(b));
      q.hasImage = true;
      continue;
    }
    const pieces = await wordsMixed(b);
    q.stem.push(...pieces);
    if (pieces.some(p => p.k === 'png')) q.hasFormula = true;
  }
  if (figures.length) {
    q.figure = toPt(union(figures), 4);
    q.hasImage = true;
  }

  // ---- options: number removed; plain ones as text, the rest as pictures
  const optionBodies: R[] = [];
  for (const gr of opts ?? []) {
    const body = dropMarker(g, gr, lineH);
    if (!body) {
      q.options.push({ text: '' });
      q.warnings.push('یکی از گزینه‌ها خالی خونده شد');
      continue;
    }
    optionBodies.push(body);
    const pieces: StemPiece[] = [];
    if (gr.length === 1 && tall(body) && !looksLikeText(g, body, lineH)) {
      pieces.push(png(body));
      q.hasImage = true;
    } else {
      for (const band of gr) {
        const part = gr.length === 1 ? body : inkBox(g, clip(band, body));
        if (!part) continue;
        if (pieces.length) pieces.push({ k:'text', t:'\n' });
        pieces.push(...await wordsMixed(part));
      }
      if (pieces.some(p => p.k === 'png')) q.hasFormula = true;
    }
    q.options.push({ text:'', pieces });
  }
  // The Persian recognizer sometimes inserts one invented syllable into
  // a row of equations (e.g. between two refractive indices). Keep the
  // expression intact only when all four single-line choices have matching
  // dimensions and none contains a substantial phrase.
  if (optionBodies.length === 4 && opts?.every(group => group.length === 1)) {
    const words = q.options.map(o => (o.pieces ?? []).map(p => p.k === 'text' ? p.t : '').join('').trim());
    if (keepSymbolGrid(optionBodies, words)) {
      q.options.forEach((o, i) => { o.pieces = [png(optionBodies[i]!)]; });
      q.hasFormula = true;
    }
  }
  if (opts?.length === 4) {
    const columns = opts.filter(gr => Math.abs(gr[0]!.y - opts![0]![0]!.y) < lineH).length;
    if (columns === 1 || columns === 2 || columns === 4) q.cols = columns;
  }
  if (opts && q.options.length !== 4) q.warnings.push(`${q.options.length} گزینه پیدا شد (باید ۴ تا باشه)`);
  if (uncertain.size) {
    q.warnings.push('این واژه‌ها را با اصل سؤال مقایسه کن — '+[...uncertain].slice(0,5).join('، '));
  }
  if (q.stem.some(x=>x.k==='png') || q.options.some(x=>x.pieces?.some(p=>p.k==='png'))) {
    q.warnings.push('بخش‌هایی از متن یا فرمول به صورت تصویر حفظ شده‌اند. با فایل اصلی مقایسه کن.');
  }
  // display pixels per PDF point: a printed line shows about as tall as the app's text
  q.unit = scale / K;
  return q;
}

function isProse(t:string) {
  return /^[آ-غف-يپچژگکیۀءؤئ\u200c\u064b-\u065f،.؟!…؛:«»]+$/u.test(t) &&
    (/[آ-غف-يپچژگکی]{2}/u.test(t.replace(/[\u200c\u064b-\u065f]/gu,'')) || t === 'و');
}

export function mixInk(segments:R[], raw:NonNullable<LineRead['words']>, png:(r:R)=>StemPiece, uncertain?:Set<string>): StemPiece[] {
  // Oversized RTL TSV boxes sometimes overlap the preceding words.
  const sorted = [...raw].sort((a,b) => b.x-a.x);
  const words = sorted.map((w,i) => ({
    ...w, text:w.text.replace(/[\u200e\u200f]/g,'').trim().replace(/,/g,'،').replace(/ك/g,'ک').replace(/ي/g,'ی'),
    x2: Math.min(w.x2, sorted[i-1]?.x ?? Infinity),
  }));
  const out:StemPiece[] = [];
  const seen = new Set<number>();
  const pending:R[] = [];
  const flush = () => {
    if (pending.length) out.push(png(union(pending.splice(0))));
  };
  for (const seg of segments) {
    const i = words.findIndex(w => w.x <= seg.x+5 && w.x2 >= seg.x2-5 &&
      Math.min(w.x2,seg.x2)-Math.max(w.x,seg.x) >= W(seg)*0.55);
    const word = words[i];
    if (!word || !isProse(word.text) || (/^(.)\1+$/u.test(word.text) && word.conf<0.85) || word.conf < (word.text.length >= 4 ? 0.5 : 0.65)) {
      pending.push(seg);
      continue;
    }
    if (seen.has(i)) continue;
    seen.add(i);
    if (word.conf < 0.78) uncertain?.add(word.text);
    flush();
    const last = out.at(-1);
    if (last?.k === 'text') last.t += ' ' + word.text;
    else out.push({k:'text', t:word.text});
  }
  flush();
  return out;
}

function optionGrid(g: Gray, ink: R, lines: R[], h: number) {
  const gap = Math.max(19, Math.round(h*1.45));
  for (const line of lines.slice(0,-1)) {
    const body = inkBox(g, {...ink, y:line.y2});
    if (!body) continue;
    const cols = segsOf(g, body, gap).reverse();
    const stem = lines.filter(b=>b.y2 <= line.y2);
    if (cols.length >= 2 && Hh(body) > 2*h) {
      const right = bandsOf(g,cols[0]!,Math.ceil(h*1.3));
      const left = bandsOf(g,cols[1]!,Math.ceil(h*1.3));
      if (right.length === 2 && left.length === 2 &&
          right.every((r,i)=>Math.abs(r.y-left[i]!.y)<h && Hh(r)>h/2 && Hh(left[i]!)>h/2) &&
          [right,left].every(pair=>Math.abs(pair[0]!.x2-pair[1]!.x2)<=3) &&
          Math.abs(right[0]!.x2-ink.x2)<h && right[0]!.x2-left[0]!.x2>h*5) {
        const charts = cols.slice(2);
        // A left-side chart can extend upwards into the question text.
        const across = segsOf(g,ink,gap);
        if (across.length>1 && across.at(-1)!.x <= cols[1]!.x && across.at(-1)!.x2===ink.x2) {
          const chart = union(across.slice(0,-1));
          if (Hh(chart)>h*3 && chart.y<line.y2 && chart.y2>line.y2) {
            const text = inkBox(g,{...ink,x:across.at(-1)!.x,y2:line.y2});
            if (text) return {stem:bandsOf(g,text),options:[right[0]!,left[0]!,right[1]!,left[1]!],charts:[chart]};
          }
        }
        return {stem,options:[right[0]!,left[0]!,right[1]!,left[1]!],charts};
      }
    }
    // Four equally spaced graphs in one row, each with its own number.
    if (cols.length===8 && Hh(body)>h*3) {
      const cells = [0,2,4,6].map(i=>union([cols[i]!,cols[i+1]!]));
      const pitch = (cells[0]!.x2-cells[3]!.x2)/3;
      if (pitch>h*6 && cells.every((c,i)=>Math.abs(c.x2+i*pitch-cells[0]!.x2)<h &&
          Math.abs(c.y-body.y)<h && Math.abs(c.y2-body.y2)<h && W(c)<pitch))
        return {stem,options:cells,charts:[]};
    }
  }
  return null;
}

const clip = (b: R, body: R): R => ({ x: Math.max(b.x, body.x), y: b.y, x2: Math.min(b.x2, body.x2 + 1), y2: b.y2 });

/** a narrow block right of another one in the same band is an option number «۱)»: keep it with its option */
function mergeMarkers(segs: R[], lineH: number): R[] {
  const s = [...segs].sort((a, b) => b.x2 - a.x2);
  const out: R[] = [];
  for (let i = 0; i < s.length; i++) {
    const cur = s[i]!;
    const nxt = s[i + 1];
    if (nxt && cur.x-nxt.x2 < lineH*2.4 && W(cur) <= lineH * 1.3 && Hh(cur) <= lineH * 1.5) {
      s[i + 1] = union([cur, nxt]);
      continue;
    }
    out.push(cur);
  }
  return out;
}

/** the option's content without its number «۱)» at the right */
function dropMarker(g: Gray, gr: Group, lineH: number): R | null {
  const first = gr[0]!;
  const rs = runs(colInk(g, first), 3);
  let cutAt: number | null = null;
  // the number: the rightmost one or two runs of ink, together no wider than a digit and a bracket
  for (const n of [1, 2]) {
    if (rs.length <= n) break;
    const span = rs[rs.length - 1]![1] - rs[rs.length - n]![0];
    if (span <= lineH * 1.4) {
      cutAt = rs[rs.length - n - 1]![1];
      break;
    }
  }
  const head = cutAt == null ? first : inkBox(g, { x: first.x, y: first.y, x2: first.x + cutAt, y2: first.y2 });
  const rest = [head, ...gr.slice(1)].filter((r): r is R => !!r);
  return rest.length ? union(rest) : null;
}

/** a tall block made of evenly spaced lines of ink is text (a multi-line statement), not a figure */
function looksLikeText(g: Gray, r: R, lineH: number): boolean {
  const bs = bandsOf(g, r, 2);
  return bs.length >= 2 && bs.every((b) => Hh(b) <= lineH * 1.6);
}

export function good(t: { text: string; conf: number; minConf: number }, min = 0.85): boolean {
  if (!t.text.trim()) return false;
  if (t.conf < min || t.minConf < 0.55) return false;
  const hasFa = /[؀-ۿ]/.test(t.text);
  // a 3+ letter Latin "word" inside Persian prose is almost always a misread word, not a real variable
  // name (those print as one or two bare letters: «a», «x», «AB»), so only the long runs mean trouble
  if (hasFa && /[A-Za-z]{3,}/.test(t.text)) return false;
  // a line with no Persian at all but a short stray Latin bit is noise (should've read as a formula)
  if (/[A-Za-z]{1,2}\b/.test(t.text) && !hasFa) return false;
  if (/[|\\{}[\]<>~^_@#$%&*=¢]/.test(t.text)) return false;
  return true;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : 0;
}

// ---------- Tesseract helpers (a line, a number) ----------

const OCR_DPI = 300;
export function tesseractReaders(pdfFile: string, page: number, langs = 'fas+eng'): Required<Omit<ImageBookletOpts, 'check'>> {
  // Render once for all lines on this page. Tesseract reads binary PGM directly.
  let pagePixels: Promise<Gray> | undefined;
  const img = async (b: Box) => {
    const g = await (pagePixels ??= renderGray(pdfFile, page, OCR_DPI));
    const k = OCR_DPI / 72;
    const x = Math.max(0, Math.floor(b.x*k)), y = Math.max(0, Math.floor(b.y*k));
    const w = Math.min(g.w, Math.ceil(b.x2*k)) - x, h = Math.min(g.h, Math.ceil(b.y2*k)) - y;
    if (w <= 0 || h <= 0) throw new Error('Empty OCR region');
    const header = Buffer.from('P5\n'+w+' '+h+'\n255\n');
    const out = Buffer.alloc(header.length + w*h);
    out.set(header);
    for (let i = 0; i < h; i++) {
      const offset = (y+i)*g.w+x;
      out.set(g.d.subarray(offset, offset+w), header.length+i*w);
    }
    return out;
  };
  // a plain Persian line is read with the Persian model alone: with «eng» also loaded, Tesseract's
  // English dictionary routinely "corrects" ordinary Persian words into fake Latin ones (e.g. «آن» → «Job»),
  // which then looks exactly like a misread formula and sends perfectly good text to the image fallback.
  // A genuine formula (real Latin letters, e.g. f(x)) still won't read as clean Persian either way, so it
  // keeps falling back to a picture, same as before — only the false alarms on real Persian text go away.
  const lineLangs = 'fas';
  return {
    readLine: async (b) => {
      const pixels = await img(b);
      let r = await tesseractOcr(pixels, { langs: lineLangs, psm: 7, timeoutMs: 30_000 });
      // Raw-line mode rescues thin scans rejected as empty by normal segmentation.
      if (!r.words.length && b.x2-b.x > 90) {
        r = await tesseractOcr(pixels, { langs: lineLangs, psm: 13, timeoutMs: 30_000 });
      }
      const cs = r.words.map((w) => w.conf ?? 0);
      if (!cs.length) return null;
      const origin = Math.floor(b.x * OCR_DPI / 72);
      const words = r.words.flatMap(w=>w.box ? [{
        text:w.text, conf:w.conf ?? 0,
        x:(origin+w.box.x)*DPI/OCR_DPI,
        x2:(origin+w.box.x+w.box.w)*DPI/OCR_DPI,
      }] : []);
      return { words, text: r.words.map((w) => w.text).join(' ').replace(/\s+/g, ' ').trim(), conf: cs.reduce((a, c) => a + c, 0) / cs.length, minConf: Math.min(...cs) };
    },
    readNumber: async (b) => {
      const r = await tesseractOcr(await img(b), { langs, psm: 7, timeoutMs: 20_000 });
      const t = r.words.map((w) => w.text).join('').replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[^0-9]/g, '');
      return t && t.length <= 3 ? Number(t) : null;
    },
  };
}

/** whitens long straight rules (table borders, row lines) so only the content is left */
function eraseRules(g: Gray, minH: number, minV: number) {
  const kill: [number, number][] = [];
  for (let y = 0; y < g.h; y++) {
    let s = -1;
    for (let x = 0; x <= g.w; x++) {
      const on = x < g.w && rule(g, x, y);
      if (on && s < 0) s = x;
      if (!on && s >= 0) {
        if (x - s >= minH) for (let k = s; k < x; k++) kill.push([k, y]);
        s = -1;
      }
    }
  }
  for (let x = 0; x < g.w; x++) {
    let s = -1;
    for (let y = 0; y <= g.h; y++) {
      const on = y < g.h && rule(g, x, y);
      if (on && s < 0) s = y;
      if (!on && s >= 0) {
        if (y - s >= minV) for (let k = s; k < y; k++) kill.push([x, k]);
        s = -1;
      }
    }
  }
  for (const [x, y] of kill) g.d[y * g.w + x] = 255;
}

function pct(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))]! : 0;
}

// ---------- transparent PNG crops ----------

const HI_DPI = 200;

/** cuts r (analysis pixels) from the high-resolution page as a PNG whose paper is transparent */
export function cutPng(hi: Gray, r: R, k: number): Buffer {
  const x0 = Math.max(0, Math.floor(r.x * k)), y0 = Math.max(0, Math.floor(r.y * k));
  const x1 = Math.min(hi.w, Math.ceil(r.x2 * k)), y1 = Math.min(hi.h, Math.ceil(r.y2 * k));
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
  const raw = Buffer.alloc((w * 2 + 1) * h);
  for (let y = 0; y < h; y++) {
    const o = y * (w * 2 + 1);
    raw[o] = 0;
    for (let x = 0; x < w; x++) {
      const v = hi.d[(y0 + y) * hi.w + x0 + x] ?? 255;
      // ink keeps its darkness as opacity; white paper becomes see-through
      raw[o + 1 + x * 2] = 0;
      raw[o + 2 + x * 2] = v > 245 ? 0 : 255 - v;
    }
  }
  return encodePng(w, h, raw);
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b: Buffer): number {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** grey + alpha, 8 bit; `raw` holds filtered scanlines (filter byte 0) */
function encodePng(w: number, h: number, raw: Buffer): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 4;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
