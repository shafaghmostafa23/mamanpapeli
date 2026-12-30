import {jobScope} from '../resilience.ts';
import {limits} from '../policy.ts';
// A PDF's own text layer (no OCR): words with their boxes and the positions of embedded images,
// read with poppler (`pdftotext -bbox-layout`, `pdftohtml -xml`). Coordinates are PDF points
// (1/72 inch) from the top-left corner of the page.
//
// pdftotext's bbox mode gives each word's glyphs in visual (left-to-right) order, so Persian words
// come out reversed («ناشن» for «نشان»). `logicalWord` puts them back in reading order. Doing it
// here instead of using `pdftotext -layout` also keeps «لا» intact, which -layout breaks into «ال».
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PopplerMissing } from './poppler.ts';

export interface Box {
  x: number;
  y: number;
  x2: number;
  y2: number;
}
export interface TLWord extends Box {
  /** text in reading order */
  t: string;
  /** a raised / lowered index written as Unicode super/subscript: joins its neighbour without a space */
  script?: boolean;
}
export interface PageLayout {
  page: number;
  w: number;
  h: number;
  words: TLWord[];
  /** embedded images, without a full-page background */
  images: Box[];
}

const run = (cmd: string, args: string[], timeoutMs = 60_000) =>
  new Promise<string>((resolve, reject) => {
    execFile(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1048576, signal:jobScope.getStore(), timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return reject(new PopplerMissing(cmd));
        return reject(new Error(`${cmd} failed: ${String(stderr || err.message).slice(0, 300)}`));
      }
      resolve(stdout);
    });
  });

const RTL = /[֐-ࣿיִ-﷿ﹰ-﻿]/; // Hebrew/Arabic letters (not digits)
const LTR = /[A-Za-z0-9۰-۹٠-٩À-ɏͰ-Ͽ⁰-₟]/; // Latin, Greek, digits, super/subscripts
const AR_PUNCT = /[،؛؟٫٬]/;
const isRtlChar = (c: string) => RTL.test(c) && !/[۰-۹٠-٩،؛؟٫٬]/.test(c);

/**
 * Visual-order glyphs of one word → reading order. Runs of Persian letters are reversed, Latin /
 * digits / math stay as they are, and the run order is reversed (the paragraph is right-to-left).
 * Neutral characters (brackets, $, =, /, spaces…) that touch a Latin or digit run belong to it.
 */
export function logicalWord(vis: string): string {
  // an option / item mark drawn right-to-left: «)۱» or «۱(» → «۱)»
  const mk = /^[)(]\s*([0-9۰-۹]{1,2})$|^([0-9۰-۹]{1,2})\s*\($/.exec(vis);
  if (mk) return (mk[1] ?? mk[2]) + ')';
  if (!RTL.test(vis)) return vis; // pure Latin / numbers / math: already in reading order
  const ch = [...vis];
  const dir: ('r' | 'l' | 'n')[] = ch.map((c) => (isRtlChar(c) || AR_PUNCT.test(c) ? 'r' : LTR.test(c) ? 'l' : 'n'));
  // neutrals touching an LTR run join it; the rest are RTL
  for (let i = 0; i < ch.length; i++) {
    if (dir[i] !== 'n') continue;
    let j = i;
    while (j < ch.length && dir[j] === 'n') j++;
    const touchesL = (i > 0 && dir[i - 1] === 'l') || (j < ch.length && dir[j] === 'l');
    const touchesR = (i > 0 && dir[i - 1] === 'r') || (j < ch.length && dir[j] === 'r');
    const d = touchesL && (!touchesR || /^[$^_{}=+\-*/.,']+$/.test(ch.slice(i, j).join(''))) ? 'l' : 'r';
    for (let k = i; k < j; k++) dir[k] = d;
    i = j - 1;
  }
  const runs: { d: 'r' | 'l'; s: string }[] = [];
  ch.forEach((c, i) => {
    const d = dir[i] as 'r' | 'l';
    const last = runs[runs.length - 1];
    if (last && last.d === d) last.s += c;
    else runs.push({ d, s: c });
  });
  return runs
    .reverse()
    .map((r) => (r.d === 'r' ? [...r.s].reverse().join('') : r.s))
    .join('');
}

/** Does this (reading-order) word contain Persian letters? */
export const isRtlWord = (t: string) => RTL.test(t.replace(/[۰-۹٠-٩،؛؟٫٬]/g, ''));

/**
 * Words of one visual line (any order) → reading order: right to left, except that consecutive
 * Latin / number / math words keep their left-to-right order ("P ۰ = ۱۰ Pa").
 */
export function lineText(words: TLWord[]): string {
  const ws = [...words].sort((a, b) => b.x2 - a.x2);
  const out: string[] = [];
  let ltr: TLWord[] = [];
  const flush = () => {
    if (ltr.length) {
      const ws = ltr.sort((a, b) => a.x - b.x);
      // no space after a touching glyph run («F e» → «Fe») or around a super/subscript
      out.push(ws.map((w, i) => (i && !(w.x - ws[i - 1]!.x2 < 0.9 || (/^[A-Za-z]$/.test(w.t) && /[A-Z]$/.test(ws[i - 1]!.t) && w.x - ws[i - 1]!.x2 < 2.5) || ((w.script || ws[i - 1]!.script) && w.x - ws[i - 1]!.x2 < 3)) ? ' ' : '') + w.t).join(''));
    }
    ltr = [];
  };
  for (const w of ws) {
    // a Persian comma ends a Latin run: «₁₉K⁺، ₁₇Cl⁻» are separate items read right to left
    if (isRtlWord(w.t) || /[،؛]/.test(w.t)) {
      flush();
      out.push(w.t);
    } else ltr.push(w);
  }
  flush();
  return out.join(' ');
}

const dec = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** Parses `pdftotext -bbox-layout` output (one or more pages). */
export function parseBbox(xhtml: string): { w: number; h: number; words: TLWord[] }[] {
  const pages: { w: number; h: number; words: TLWord[] }[] = [];
  for (const pm of xhtml.matchAll(/<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g)) {
    const words: TLWord[] = [];
    for (const m of pm[3]!.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)) {
      const t = logicalWord(dec(m[5]!).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim());
      if (t) words.push({ x: +m[1]!, y: +m[2]!, x2: +m[3]!, y2: +m[4]!, t });
    }
    pages.push({ w: +pm[1]!, h: +pm[2]!, words });
  }
  return pages;
}

/** Parses `pdftohtml -xml -zoom 1` image tags; drops full-page backgrounds. */
export function parseImages(xml: string, pageW: number, pageH: number): Box[] {
  const out: Box[] = [];
  for (const m of xml.matchAll(/<image top="(-?[\d.]+)" left="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)) {
    const [y, x, w, h] = [+m[1]!, +m[2]!, +m[3]!, +m[4]!];
    if (w * h > pageW * pageH * 0.6 || w < 6 || h < 6) continue;
    out.push({ x: Math.max(0, x), y: Math.max(0, y), x2: Math.min(pageW, x + w), y2: Math.min(pageH, y + h) });
  }
  return out;
}

/** Words and images of one page. */
export async function readPageLayout(pdfFile: string, page: number): Promise<PageLayout> {
  const bbox = await run('pdftotext', ['-bbox-layout', '-enc', 'UTF-8', '-f', String(page), '-l', String(page), pdfFile, '-']);
  const p = parseBbox(bbox)[0] ?? { w: 595, h: 842, words: [] };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-tl-'));
  let images: Box[] = [];
  try {
    await run('pdftohtml', ['-xml', '-zoom', '1', '-q', '-nodrm', '-f', String(page), '-l', String(page), pdfFile, path.join(dir, 'o')]);
    images = parseImages(fs.readFileSync(path.join(dir, 'o.xml'), 'utf8'), p.w, p.h);
  } catch (e) {
    if (e instanceof PopplerMissing) throw e;
    // images are optional: the text still works without them
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return { page, w: p.w, h: p.h, words: p.words, images };
}

/** A page has a usable text layer when it has a reasonable amount of real text. */
export const hasTextLayer = (l: PageLayout) => l.words.filter((w) => isRtlWord(w.t) || /[A-Za-z]{2}/.test(w.t)).length >= 12;

// ---------- text clean-up specific to text layers ----------

// Words written with the «لا» ligature come out of many PDFs as «ال» («اختالف», «الیه»): the
// ligature glyph keeps its two letters in reading order while the rest of the word is reversed.
// A real «ال» looks the same, so only known words are fixed, plus «اال», which never occurs in Persian.
const LA_STEMS = [
  'لایه', 'اختلاف', 'خلاف', 'اطلاع', 'پلاسم', 'پلاست', 'پلاک', 'پلانکتون', 'پلاناری', 'پلاتین', 'مولار', 'علاوه', 'کلاس', 'تلاش',
  'علامت', 'ملاحظه', 'دلایل', 'طلا', 'صلاح', 'تلاقی', 'ملاقات', 'سلاح', 'خلاصه', 'بلافاصله', 'لازم', 'لاغر', 'لامپ', 'لاشه',
  'لانه', 'لارو', 'لاکتیک', 'لاکتوز', 'لاکتات', 'گلابی', 'کلاژن', 'فلاژل', 'آلای', 'سلامت', 'لاستیک', 'ژلاتین', 'بلاست',
  'گاسترولا', 'مورولا', 'بلاستولا', 'لاک‌پشت', 'کلاه', 'انقلاب', 'اسلاید', 'فلاسک', 'ملایم', 'تلاطم', 'حلال', 'هلال',
  'ابتلا', 'استیلا', 'ولایت', 'کلاسیک', 'اکسالات', 'کلات', 'سیلاب', 'اسلام', 'غلاف', 'تلاقی', 'شلاق', 'دلار', 'ملات',
  'کلامیدوموناس', 'گلاسه', 'اولاد', 'سلاله', 'آبلا', 'جلا', 'طلایی', 'لاله', 'لاتکس', 'لاروی', 'لاتین', 'لاپلاس',
];
const LA_FIX: [string, string][] = LA_STEMS.map((s) => [s.replace(/لا/g, 'ال'), s]);
export function fixLamAlef(s: string): string {
  let out = s.replace(/اال/g, 'الا').replace(/آال/g, 'آلا').replace(/الئ/g, 'لائ');
  for (const [bad, good] of LA_FIX) if (out.includes(bad)) out = out.split(bad).join(good);
  return out;
}

/** Joins pieces of a word that the text layer split around a zero-width non-joiner. */
export const fixZwnj = (s: string) =>
  s
    .replace(/(\S) ([هی]) ?‌/g, '$1$2‌')
    .replace(/\s+‌/g, '‌')
    .replace(/‌\s+/g, ' ')
    .replace(/‌(?=[.،؛؟!:)»]|$)/g, '');

export const cleanLayerText = (s: string) =>
  fixZwnj(fixLamAlef(s))
    .replace(/ ([،؛])/g, '$1')
    // quotes read in visual order: »۱« → «۱», ۱«» → «۱»
    .replace(/»([^«»\n]{1,40})«/g, '«$1»')
    .replace(/([^\s«»]{1,20})«»/g, '«$1»');

// ---------- where the questions come from ----------

/** «نام آزمون: آلا فلائی» / «منبع: …» in the top part of the first page, or null. */
export function documentSource(l: PageLayout): string | null {
  const top = l.words.filter((w) => w.y < l.h * 0.3).sort((a, b) => a.y - b.y);
  const rows: TLWord[][] = [];
  for (const w of top) {
    const r = rows.find((r) => Math.abs(r[0]!.y - w.y) < 5);
    if (r) r.push(w);
    else rows.push([w]);
  }
  for (const r of rows) {
    const t = cleanLayerText(lineText(r));
    const m = /(?:نام آزمون|عنوان آزمون|منبع)\s*[:：]\s*(.+?)(?=\s+[^\s:：]+(?:\s[^\s:：]+)?\s*[:：]|$)/.exec(t);
    const v = m?.[1]?.trim();
    if (v && v.length >= 2 && v.length <= 40 && !/[:：]/.test(v)) return v;
  }
  return null;
}

const SOURCE_RE = /[(\[]\s*((?:سراسری|کنکور|خارج(?: از کشور)?|داخل|آزمایشی|قلم[‌\s]?چی|گاج|سنجش|ماز|کانون|المپیاد)[^)\]]{0,30})[)\]]/;
/**
 * «… (سراسری ۹۸)» at the start or end of a question: its source and year, and the text without it.
 * Two-digit years are read as solar years (۹۸ → ۱۳۹۸, ۰۲ → ۱۴۰۲).
 */
export function questionSource(text: string): { text: string; source: string; year: string | null } | null {
  const m = SOURCE_RE.exec(text);
  if (!m) return null;
  const before = text.slice(0, m.index).trim();
  const after = text.slice(m.index + m[0].length).trim();
  // only a mark at the start or the end of the stem, not a phrase in the middle
  if (before && after && after.length > 3) return null;
  const src = m[1]!.replace(/\s+/g, ' ').trim();
  const d = /([۰-۹0-9]{2,4})\s*$/.exec(src);
  let year: string | null = null;
  if (d) {
    const n = d[1]!.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)));
    year = n.length === 4 ? n : n.length === 2 ? (Number(n) >= 50 ? '13' : '14') + n : null;
  }
  return { text: (before + ' ' + after).trim(), source: src.replace(/\s*[۰-۹0-9]{2,4}$/, '').trim() || src, year };
}
