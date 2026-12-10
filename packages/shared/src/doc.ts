// Answers and explanations as a small document: one block per line.
//   ## تیتر            → heading
//   - مورد / • مورد    → bullet
//   ۱. مورد / 1. مورد  → numbered item
//   ---               → divider
//   | a | b |          → table row (consecutive rows form a table; a «|---|---|» row after the
//                        first marks it as the header). Cells may hold [[img:…]] pictures/formulas.
//   **پررنگ**          → bold, inside any line or cell
// Anything else is a paragraph; an empty line is a small gap. Stored as plain text, so Excel/CSV
// imports keep working and old explanations look the same.

export type DocBlock =
  | { k: 'p'; t: string }
  | { k: 'h'; t: string }
  | { k: 'li'; t: string; n: number | null }
  | { k: 'hr' }
  | { k: 'gap' }
  | { k: 'table'; head: boolean; rows: string[][] };

const toEn = (s: string) => s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));

/** «| a | b |» → ['a', 'b'], leaving the «|» inside [[img:…]] tokens alone; «\|» is a literal bar */
export function tableCells(line: string): string[] {
  const toks: string[] = [];
  let s = line.replace(/\[\[[^\]]*\]\]/g, (m) => '\u0000' + (toks.push(m) - 1) + '\u0000').replace(/\\\|/g, '\u0001');
  s = s.trim().replace(/^\|/, '').replace(/\|$/, '');
  return s.split('|').map((c) => c.replace(/\u0000(\d+)\u0000/g, (_, i) => toks[+i]!).replace(/\u0001/g, '|').trim());
}
export const isTableRow = (l: string) => /^\s*\|.*\|\s*$/.test(l);
const isHeadRule = (l: string) => /^\s*\|(\s*:?-{2,}:?\s*\|)+\s*$/.test(l);

/** rows → «| a | b |» lines (header rule after the first row when `head`) */
export function tableText(rows: string[][], head: boolean): string {
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const line = (r: string[]) => '| ' + Array.from({ length: cols }, (_, i) => (r[i] ?? '').replace(/\n/g, ' ').replace(/\|(?![^[]*\]\])/g, '\\|').trim() || ' ').join(' | ') + ' |';
  return rows.map((r, i) => line(r) + (i === 0 && head && rows.length > 1 ? '\n|' + ' --- |'.repeat(cols) : '')).join('\n');
}

export function parseDoc(text: string | null | undefined): DocBlock[] {
  const lines = String(text ?? '').replace(/\r/g, '').split('\n');
  const out: DocBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (isTableRow(l)) {
      const rows: string[][] = [];
      let head = false;
      for (; i < lines.length && isTableRow(lines[i]!); i++) {
        if (isHeadRule(lines[i]!)) { if (rows.length === 1) head = true; continue; }
        rows.push(tableCells(lines[i]!));
      }
      i--;
      const cols = Math.max(...rows.map((r) => r.length));
      out.push({ k: 'table', head, rows: rows.map((r) => Array.from({ length: cols }, (_, j) => r[j] ?? '')) });
      continue;
    }
    const t = l.trim();
    let m: RegExpMatchArray | null;
    if (!t) out.push({ k: 'gap' });
    else if (/^-{3,}$|^_{3,}$/.test(t)) out.push({ k: 'hr' });
    else if ((m = t.match(/^#{1,3}\s+(.*)$/))) out.push({ k: 'h', t: m[1]! });
    else if ((m = t.match(/^[-•*]\s+(.*)$/))) out.push({ k: 'li', t: m[1]!, n: null });
    else if ((m = t.match(/^([0-9۰-۹]{1,2})[.)]\s+(.*)$/))) out.push({ k: 'li', t: m[2]!, n: Number(toEn(m[1]!)) });
    else out.push({ k: 'p', t: l });
  }
  // no gap at the start or end, and never two in a row
  return out.filter((b, i, a) => b.k !== 'gap' || (i > 0 && i < a.length - 1 && a[i - 1]!.k !== 'gap'));
}

/** «x **y** z» → [{t:'x ',b:false},{t:'y',b:true},{t:' z',b:false}] */
export function boldParts(s: string): { t: string; b: boolean }[] {
  return s.split('**').map((t, i) => ({ t, b: i % 2 === 1 })).filter((p) => p.t);
}

// ---- editing view: pictures, formulas and tables shown as short labels in a text box ----
const IMG_G = /\[\[img:[^|\]\s]+\|\d+\|\d+(?:\|tex=[^\]\s]*)?\]\]/g;
const MARK_G = /⟦[^⟦⟧\n]*⟧/g;
const toFa = (n: number) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]!);

/**
 * text → what the text box shows: each picture «⟦عکس ۱⟧», formula «⟦فرمول ۲⟧» (numbered like the
 * chips under the box) and table «⟦جدول ۱⟧» on one line. `marks` turns them back.
 */
export function encodeView(v: string, tables = true): { view: string; marks: Map<string, string> } {
  const marks = new Map<string, string>();
  const src = v.replace(/\r/g, '');
  // where the tables are (characters), so their own pictures stay inside them
  const ranges: [number, number][] = [];
  if (tables) {
    let off = 0, start = -1;
    const lines = src.split('\n');
    lines.forEach((l, i) => {
      if (isTableRow(l)) { if (start < 0) start = off; }
      if (start >= 0 && (!isTableRow(l) || i === lines.length - 1)) {
        const end = isTableRow(l) ? off + l.length : off - 1;
        ranges.push([start, end]);
        start = -1;
      }
      off += l.length + 1;
    });
  }
  const inTable = (i: number) => ranges.some(([a, b]) => i >= a && i <= b);
  let out = '', last = 0, k = 0;
  for (const m of src.matchAll(IMG_G)) {
    k++;
    if (inTable(m.index!)) continue;
    const mark = `⟦${/\|tex=/.test(m[0]) ? 'فرمول' : 'عکس'} ${toFa(k)}⟧`;
    marks.set(mark, m[0]);
    out += src.slice(last, m.index) + mark;
    last = m.index! + m[0].length;
  }
  out += src.slice(last);
  if (!tables) return { view: out, marks };
  const lines = out.split('\n'), res: string[] = [];
  let t = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!isTableRow(lines[i]!)) { res.push(lines[i]!); continue; }
    let j = i;
    while (j + 1 < lines.length && isTableRow(lines[j + 1]!)) j++;
    const mark = `⟦جدول ${toFa(++t)}⟧`;
    marks.set(mark, lines.slice(i, j + 1).join('\n'));
    res.push(mark);
    i = j;
  }
  return { view: res.join('\n'), marks };
}

/** the text box's text → stored text; a label the admin broke is dropped */
export function decodeView(view: string, marks: Map<string, string>): string {
  return view
    .replace(MARK_G, (m, at: number, s: string) => {
      const raw = marks.get(m);
      if (raw == null) return '';
      if (!raw.includes('\n') && !isTableRow(raw)) return raw;
      // a table keeps its own lines
      return (at > 0 && s[at - 1] !== '\n' ? '\n' : '') + raw + (at + m.length < s.length && s[at + m.length] !== '\n' ? '\n' : '');
    })
    .replace(/⟦[^⟦⟧\n]*⟧?|⟧/g, '');
}
