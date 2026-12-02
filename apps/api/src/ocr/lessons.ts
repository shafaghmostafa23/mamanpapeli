// Review helpers for imported questions: lesson/grade from a printed heading, chapter/topic
// suggestions from questions already in the bank, and duplicate detection.
import { GRADES, plainText, type OptionValue } from '@mp/shared';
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

/** Text reduced to what identifies a question: no spaces, punctuation, pictures or letter variants. */
export function normKey(text: string, options: OptionValue[]): string {
  const n = (s: string) =>
    plainText(s, '')
      .replace(/ي|ى/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/[ة]/g, 'ه')
      .replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[\s‌‏‎ـ.,،؛:;!?؟«»"'()[\]{}\-–—_/\\]+/g, '')
      .toLowerCase();
  return n(text) + '|' + options.map((o) => n(Array.isArray(o) ? o.join('/') : o)).join('|');
}

/** Map of normKey → id for every question in the bank. */
export function bankKeys(db: DB): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of db.prepare('SELECT id, text, options FROM questions').all() as { id: number; text: string; options: string }[]) {
    const k = normKey(r.text, j<OptionValue[]>(r.options, []));
    if (k.length > 8 && !m.has(k)) m.set(k, r.id);
  }
  return m;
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
