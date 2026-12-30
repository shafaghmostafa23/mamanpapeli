// Review helpers for imported questions: lesson/grade from a printed heading, chapter/topic
// suggestions from questions already in the bank, and duplicate detection.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { GRADES, imgTokens, plainText, type OptionValue } from '@mp/shared';
import type { DB } from '../db.ts';
import { j } from '../db.ts';

const squash = (s: string) => s.replace(/[\s‌_\-–]+/g, '').replace(/ي/g, 'ی').replace(/ك/g, 'ک');
const FA = '۰۱۲۳۴۵۶۷۸۹';

/**
 * «زیست شناسی ۳» → زیست‌شناسی, دوازدهم · «فیزیک ۱ دهم تجربی» → فیزیک, دهم.
 * Book numbers follow the high-school series: ۱ = دهم, ۲ = یازدهم, ۳ = دوازدهم.
 */
export function lessonFromHeading(heading: string, lessons: string[]): { lesson: string | null; grade: string | null } {
  const h = squash(heading);
  const lesson = [...lessons].sort((a, b) => b.length - a.length).find((l) => h.startsWith(squash(l))) ?? lessons.find((l) => h.includes(squash(l))) ?? null;
  let grade: string | null = null;
  if (/دوازدهم/.test(heading)) grade = 'دوازدهم';
  else if (/یازدهم/.test(heading)) grade = 'یازدهم';
  else if (/دهم/.test(heading)) grade = 'دهم';
  else {
    const m = /([1-3۱-۳])(?![0-9۰-۹])/.exec(heading);
    if (m) grade = GRADES[Number(m[1]!.replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)))) - 1] ?? null;
  }
  return { lesson, grade };
}

// ---------- duplicates ----------

// Compare the actual question, never its source page, OCR metadata or upload name.
type Content = {
  text: string; statements?: string[]; options: OptionValue[]; figure?: string | null;
  answer: number | null; explanation?: string | null; srcNum?: number | null; num?: number | null;
};
function normalize(s: string) {
  return s.normalize('NFC').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[۰-۹٠-٩]/g, d => String(d.charCodeAt(0) & 15))
    .replace(/[\s‌‏‎ـ]+/g, '').replace(/[؟?]$/, '');
}

export function normKey(q: Content, image: (file: string) => string = file => file) {
  // Keep image positions and option boundaries. Display sizes do not change identity.
  const part = (s: string) => {
    const pieces: string[] = [];
    let start = 0;
    for (const token of imgTokens(s)) {
      pieces.push(normalize(s.slice(start, token.index)), image(token.path));
      start = token.index + token.token.length;
    }
    return [...pieces, normalize(s.slice(start))];
  };
  return JSON.stringify([part(q.text), (q.statements ?? []).filter(s => s.trim()).map(part),
    q.options.map(o => part(Array.isArray(o) ? o.join('/') : o)), q.figure ? image(q.figure) : null,
    part(q.explanation ?? ''), q.answer]);
}

export const descriptiveKey = (text: string, answer: string) => JSON.stringify([normalize(text), normalize(answer)]);

export function descriptiveKeys(db: DB) {
  const keys = new Map<string, number>();
  for (const r of db.prepare("SELECT id,text,answer_text FROM questions WHERE kind='desc'").all() as {id:number;text:string;answer_text:string}[]) {
    keys.set(descriptiveKey(r.text, r.answer_text ?? ''), r.id);
  }
  return keys;
}

type Row = Omit<Content, 'options' | 'statements'> & { id: number; options: string; statements: string };
// Narrow candidates only. The existing content comparison remains authoritative.
const stem = (text:string)=>normalize(plainText(text,'□'));
const stemHash = (normalized:string)=>createHash('sha256').update(normalized).digest('hex');
export function indexBatch(db:DB){
  const rows=db.prepare("SELECT id,text FROM questions WHERE kind='mcq' AND stem_v1 IS NULL LIMIT 100").all() as {id:number;text:string}[];
  if(!rows.length)return 0;
  const batch=rows.map(r=>({...r,key:stemHash(stem(r.text))}));
  const update=db.prepare('UPDATE questions SET stem_v1=? WHERE id=? AND text=? AND stem_v1 IS NULL');
  db.transaction(()=>{for(const r of batch)update.run(r.key,r.id,r.text)})();
  return rows.length;
}
export async function duplicates(db: DB, dir: string, items: Content[]) {
  if (!items.length) return [];
  // Only inspect image bytes for otherwise matching questions. Never scan the uploads directory.

  const stems = new Set(items.map(x => stem(x.text)));
  const shape = (q: Content) => normKey({ ...q, answer: null }, () => '*');
  const shapes = items.map(shape);
  const wanted = new Set(shapes);
  const candidates: (Content & {id: number})[] = [];
  const repeated = new Set<string>();
  const seen = new Set<string>();
  for (const k of shapes) {
    if (seen.has(k)) repeated.add(k);
    seen.add(k);
  }
  const columns='id,text,statements,options,figure,answer,explanation';
  const keys=JSON.stringify([...stems].map(stemHash));
  const indexed=db.prepare(`SELECT ${columns} FROM questions
    WHERE kind='mcq' AND stem_v1 IN (SELECT value FROM json_each(?))`).all(keys) as Row[];
  const pending=db.prepare("SELECT id,text FROM questions WHERE kind='mcq' AND stem_v1 IS NULL").all() as {id:number;text:string}[];
  const missing=pending.filter(r=>stems.has(stem(r.text))).map(r=>r.id);
  if(missing.length)indexed.push(...db.prepare(`SELECT ${columns} FROM questions WHERE id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(missing)) as Row[]);
  for(const row of indexed.sort((a,b)=>a.id-b.id)){
    const q = { ...row, statements: j<string[]>(row.statements, []), options: j<OptionValue[]>(row.options, []) };
    const k = shape(q);
    if (wanted.has(k)) {
      candidates.push(q);
      repeated.add(k);
    }
  }
  const files = new Set<string>();
  const collect = (file: string) => { files.add(file); return file; };
  candidates.forEach(q => normKey(q, collect));
  items.forEach((q,i) => { if (repeated.has(shapes[i]!)) normKey(q, collect); });
  const digests = new Map<string,string>();
  const queue = files.values();
  async function worker() {
    for (const file of queue) {
      if (!/^(figures|formulas|sample)\/[\w-]+\.(png|jpe?g|webp|svg)$/i.test(file)) continue;
      try {
        const hash = createHash('sha256');
        for await (const chunk of createReadStream(path.join(dir, file))) hash.update(chunk);
        digests.set(file, hash.digest('hex'));
      } catch {
        // Missing files with different paths are never evidence of a match.
      }
    }
  }
  if (files.size) await Promise.all([worker(), worker(), worker(), worker()]);
  const image = (file: string) => digests.get(file) ?? 'path:' + file;
  const bank = new Map<string, number>();
  const possible = new Map<string, number>();
  const local = new Map<string, number>();
  for (const q of candidates) {
    bank.set(normKey(q, image), q.id);
    possible.set(normKey({ ...q, answer: null }, image), q.id);
  }
  return items.map((q, i) => {
    const k = normKey(q, image);
    const pending = q.answer == null;
    const dupInFile = pending ? null : local.get(k) ?? null;
    if (!pending && dupInFile == null) local.set(k, q.srcNum ?? q.num ?? i + 1);
    return { dupOf: pending ? null : bank.get(k) ?? null, dupInFile,
      possibleDup: pending ? possible.get(k) ?? null : null };
  });
}


// ---------- chapter / topic suggestions ----------

const STOP = new Set(['است', 'کدام', 'مورد', 'گزینه', 'درست', 'نادرست', 'باشد', 'می‌شود', 'می‌کند', 'دارد', 'برابر', 'چند', 'زیر', 'این', 'آن', 'در', 'از', 'به', 'با', 'که', 'را', 'و', 'یک', 'هر', 'برای', 'های', 'ها', 'تا', 'بر', 'هم', 'نیز', 'یا', 'اگر', 'شده', 'شود', 'عبارت', 'درباره', 'بیان']);
const tokens = (s: string) =>
  new Set(
    plainText(s, '')
      .replace(/[^؀-ۿA-Za-z‌\s]/g, ' ')
      .split(/[\s‌]+/)
      .map((w) => w.replace(/(ها|های|ی|ای)$/, ''))
      .filter((w) => w.length >= 3 && !STOP.has(w)),
  );

export interface Suggestion {
  chapterId: number;
  topicId: number | null;
  /** 0..1 */
  score: number;
}

/**
 * Suggests a chapter (and topic) for each question from the most similar questions already in the
 * bank for the same lesson and grade, plus words of the chapter / topic names.
 */
export function suggestChapters(db: DB, qs: { grade: string; lesson: string; text: string; options: OptionValue[] }[]): (Suggestion | null)[] {
  const bank = db
    .prepare('SELECT q.grade, l.name lesson, q.text, q.options, q.chapter_id cid, q.topic_id tid FROM questions q JOIN lessons l ON l.id = q.lesson_id WHERE q.chapter_id IS NOT NULL')
    .all() as { grade: string; lesson: string; text: string; options: string; cid: number; tid: number | null }[];
  const chapters = db
    .prepare('SELECT c.id, c.grade, l.name lesson, c.name, t.id tid, t.name tname FROM chapters c JOIN lessons l ON l.id = c.lesson_id LEFT JOIN topics t ON t.chapter_id = c.id')
    .all() as { id: number; grade: string; lesson: string; name: string; tid: number | null; tname: string | null }[];
  const bankTok = bank.map((b) => ({ ...b, tok: tokens(b.text + ' ' + j<OptionValue[]>(b.options, []).flat().join(' ')) }));
  return qs.map((q) => {
    const tok = tokens(q.text + ' ' + q.options.flat().join(' '));
    if (!tok.size) return null;
    const votes = new Map<string, number>();
    for (const b of bankTok) {
      if (b.grade !== q.grade || b.lesson !== q.lesson) continue;
      let inter = 0;
      for (const t of tok) if (b.tok.has(t)) inter++;
      const sim = inter / (tok.size + b.tok.size - inter);
      if (sim < 0.08) continue;
      const key = b.cid + ':' + (b.tid ?? '');
      votes.set(key, (votes.get(key) ?? 0) + sim);
    }
    for (const c of chapters) {
      if (c.grade !== q.grade || c.lesson !== q.lesson) continue;
      const nameTok = tokens(c.name + ' ' + (c.tname ?? ''));
      let hit = 0;
      for (const t of nameTok) if (tok.has(t)) hit++;
      if (hit) votes.set(c.id + ':' + (c.tid ?? ''), (votes.get(c.id + ':' + (c.tid ?? '')) ?? 0) + 0.25 * hit);
    }
    let best: [string, number] | null = null;
    let total = 0;
    for (const [k, v] of votes) {
      total += v;
      if (!best || v > best[1]) best = [k, v];
    }
    if (!best) return null;
    const [cid, tid] = best[0].split(':');
    return { chapterId: Number(cid), topicId: tid ? Number(tid) : null, score: Math.min(1, best[1] / Math.max(total, 0.5)) };
  });
}
