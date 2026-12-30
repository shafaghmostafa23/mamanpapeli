// «ورود سؤال از PDF»: upload → read (text layer first, OCR for scanned pages) → review & edit →
// answer key (Excel/CSV or by hand) → final preview and approval.
// Approval stays blocked while any selected question has no answer, is a duplicate (in the bank or
// in this file), is incomplete, or has no valid lesson.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DIFFICULTIES, GRADES, OPTION_LABELS, fa, lessonKey, lessonLabel, splitLessonKey, type ImportRowError, type OptionValue } from '@mp/shared';
import { useAdmin } from '../app';
import { openDocument, ApiError, fileUrl, get, post, upload } from '../api';
import { Dialog, Icon, Labeled, MultiFilter, btnGhost, btnPrimary, input, linkBtn, useMobile } from '../ui';
import { GuideTable, QPreview, download } from './bank';
import { RichDoc } from '../doc';
import { KEY_PROMPT } from '../key-prompt';
import { RichArea, TokenField } from '../formula';
import { SourcePicker, YearsPicker, type QuestionMeta } from '../meta';
import { Decision, FileStatus, Meter, PdfQueue, type JobStatus, type Recent } from './pdf-queue';
import { CropDialog } from '../crop';

interface TreeNode { grade: string; lesson: string; chapters: { id: number; name: string; topics: { id: number; name: string }[] }[] }
interface Suggestion { chapterId: number; topicId: number | null; score: number }
interface ApiItem {
  num: number; page: number; grade: string; lesson: string; text: string; statements: string[]; options: OptionValue[]; cols: number | null;
  figure: string | null; figureUrl: string | null; srcImageUrl: string | null; answer: number | null; explanation: string; warnings: string[];
  hasImage: boolean; hasFormula: boolean; heading?: string | null; source?: string | null; year?: string | null; years?: string[]; fields?: string[]; possibleDup?: number | null; dupOf: number | null; dupInFile: number | null; suggestion: Suggestion | null;
}
interface Item extends ApiItem { inc: boolean; chapterId: number | null; topicId: number | null; difficulty: string; suggested: boolean; fields: string[] }
interface PageState { page: number; status: 'waiting' | 'done' | 'failed'; source?: 'text' | 'ocr'; ms?: number; chars?: number; error?: string; imageUrl: string | null }
interface Stats { total: number; withImage: number; withFormula: number; both: number; warnings: number; duplicates: number; textPages: number; ocrPages: number }
interface ImportDTO extends JobStatus { draft?: string; engine: string | null; pages: PageState[]; stats: Stats; items: ApiItem[] }

const optText = (o: OptionValue) => (Array.isArray(o) ? o[0] + '/' + o[1] : o);
const complete = (q: Pick<Item, 'text' | 'options'>) => !!q.text.trim() && q.options.length === 4 && q.options.every((o) => optText(o).trim() && optText(o) !== '/');
const area: React.CSSProperties = { ...input, height: 'auto', minHeight: 64, padding: '8px 10px', lineHeight: 1.9, resize: 'vertical', fontFamily: 'inherit' };
const sel: React.CSSProperties = { ...input, appearance: 'auto' };
const small: React.CSSProperties = { ...sel, height: 32, fontSize: 12.5, padding: '0 6px' };
const PAGE = 20;
const chip = (label: string, on: boolean, onClick: () => void) => (
  <button key={label} type="button" aria-pressed={on} onClick={onClick} style={{ height: 30, padding: '0 12px', borderRadius: 15, border: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: on ? 700 : 500, background: on ? 'rgba(194,49,116,.12)' : 'rgba(42,31,45,.05)', color: on ? '#A3245E' : '#4E4250', boxShadow: on ? 'inset 0 0 0 1.5px rgba(194,49,116,.45)' : 'none' }}>
    {on ? '✓ ' : ''}{label}
  </button>
);

type Filter = 'all' | 'image' | 'formula' | 'both' | 'warn' | 'dup' | 'nokey' | 'off';
type Problem = { num: number; text: string };

/** What stops a selected question from being approved. */
function problemsOf(q: Item, lessons: string[]): string[] {
  const p: string[] = [];
  if (!complete(q)) p.push('متن یا چهار گزینه‌ی کامل نداره');
  if (q.answer == null) p.push('پاسخ صحیح مشخص نشده');
  if (q.dupOf != null) p.push('تکراریه؛ قبلاً در بانک هست (شناسه‌ی ' + fa(q.dupOf) + ')');
  if (q.dupInFile != null) p.push('تکراریه؛ همون سؤال ' + fa(q.dupInFile) + ' همین فایل');
  if (!lessons.includes(q.lesson) || !(GRADES as readonly string[]).includes(q.grade)) p.push('درس یا مقطع معتبر نیست');
  return p;
}

export function PdfModal({ lessons, tree = [], fields = [], lessonFields = {}, qmeta = { sources: [], years: [] }, onClose, onDone }: { lessons: string[]; tree?: TreeNode[]; fields?: string[]; lessonFields?: Record<string, string[]>; qmeta?: QuestionMeta; onClose: () => void; onDone: () => void }) {
  const { toast, go: goPage, ownerish } = useAdmin();
  const [step, setStep] = useState<'up' | 'work' | 'review' | 'key' | 'final'>('up');
  const [meta, setMeta] = useState({ grade: 'یازدهم', lesson: lessons[0] ?? 'زیست‌شناسی', diff: '', picks: [] as string[], fields: [] as string[], source: '', years: [] as string[], chapterId: '', topicId: '' });
  // lessons of the chosen fields (a lesson with no fields set is for every field), in each grade
  const lessonOpts = (fs: string[]) =>
    lessons.filter((l) => !fs.length || !(lessonFields[l]?.length) || lessonFields[l]!.some((f) => fs.includes(f))).flatMap((l) => GRADES.map((g) => lessonKey(l, g)));
  const [file, setFile] = useState('');
  const [id, setId] = useState<number | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [kr, setKr] = useState<{ file: string; matched: number; missing: number; missingNums?: number[]; errors: ImportRowError[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [job, setJob] = useState<ImportDTO | null>(null);
  const [edit, setEdit] = useState<number | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [shown, setShown] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const [keyView, setKeyViewS] = useState<'all' | 'missing'>('all');
  const [keyTouched, setKeyTouched] = useState<Set<number | null>>(new Set());
  const setKeyView = (v: 'all' | 'missing') => (setKeyViewS(v), setKeyTouched(new Set()));
  const alive = useRef(true);
  // the question being edited (one at a time): where a new formula goes in
  const [figCrop, setFigCrop] = useState<number | null>(null);
  // «ویرایش مشخصات» in the later steps: a draft of the step-1 settings
  const [setDraft, setSetDraft] = useState<typeof meta | null>(null);
  useEffect(() => {
    alive.current = true; // StrictMode mounts twice
    return () => void (alive.current = false);
  }, []);
  useEffect(() => setShown(PAGE), [filter, step]);

  const chaptersOf = (grade: string, lesson: string) => tree.find((n) => n.grade === grade && n.lesson === lesson)?.chapters ?? [];

  const [sent, setSent] = useState<number | null>(null);
  const initial = meta;
  const loaded = (r: ImportDTO) => {
    const meta: typeof initial = r.draft ? JSON.parse(r.draft) : initial;
    setMeta(meta);
    setJob(r);
    setId(r.id);
    setItems(
      r.items.map((q) => {
        const grade = q.grade || meta.grade;
        const lesson = q.lesson || meta.lesson;
        const s = q.suggestion && q.suggestion.score >= 0.25 && chaptersOf(grade, lesson).some((c) => c.id === q.suggestion!.chapterId) ? q.suggestion : null;
        // the set's chapter (chosen at upload) wins over the guess from similar questions
        const setCh = meta.chapterId && meta.picks.length === 1 && lessonKey(lesson, grade) === meta.picks[0] ? { chapterId: Number(meta.chapterId), topicId: meta.topicId ? Number(meta.topicId) : null } : null;
        const it: Item = {
          ...q, grade, lesson,
          chapterId: setCh?.chapterId ?? s?.chapterId ?? null, topicId: setCh ? setCh.topicId : (s?.topicId ?? null), suggested: !setCh && !!s,
          difficulty: meta.diff, inc: true, fields: q.fields ?? meta.fields,
          // source and years only from the admin (never the file's name)
          source: meta.source.trim() || null,
          years: meta.years,
        };
        // duplicates and half-read questions start unselected
        it.inc = complete(it) && it.dupOf == null && it.dupInFile == null;
        return it;
      }),
    );
    setFilter('all');
    setKr(null);
    setKeyView('all');
    setEdit(null);
    setStep('review');
  };
  const poll = async (r: ImportDTO) => {
    let cur = r;
    let failures = 0;
    while (alive.current && ['queued','processing','cancelling'].includes(cur.status)) {
      await new Promise((ok) => setTimeout(ok, cur.status === 'queued' ? 4000 : 1800));
      if (!alive.current) return;
      try {
        cur = await get<ImportDTO>('/pdf-imports/' + cur.id);
        failures = 0;
      } catch (e) {
        if (++failures >= 4 || (e instanceof ApiError && [401,403,404].includes(e.status))) throw e;
        continue;
      }
      if (alive.current) setJob(cur);
    }
    if (!alive.current) return;
    if (cur.status === 'extracted') {
      if (!cur.items.length) {
        setStep('up');
        return setErr('سؤالی در این صفحه‌ها پیدا نشد. صفحه‌ها رو چک کن یا خروجی رو در «تست زنده»ی تنظیمات OCR ببین.');
      }
      loaded(cur);
    } else {
      setStep('up');
      if (cur.status === 'cancelled') return toast('پردازش لغو شد. از فایل‌های اخیر می‌توانی دوباره شروع کنی.');
      setErr(cur.error ?? 'خوندن PDF انجام نشد.');
    }
  };
  const reopen = async (item: Recent) => {
    setErr(null);
    setJob(null);
    setSent(null);
    setFile(item.file);
    setStep('work');
    try {
      const url = '/pdf-imports/' + item.id;
      const r = ['failed','cancelled','rejected'].includes(item.status) ? await post<ImportDTO>(url+'/retry') : await get<ImportDTO>(url);
      setJob(r);
      await poll(r);
    } catch (e) {
      setStep('up');
      setErr(e instanceof ApiError ? e.message : 'دریافت وضعیت فایل انجام نشد.');
    }
  };
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) return setErr('فقط فایل PDF قبول می‌شه.');
    if (f.size > 20 * 1048576) return setErr('حجم فایل بیشتر از ۲۰ مگابایته.');
    if (!meta.picks.length) return setErr('اول درس و پایه رو انتخاب کن (می‌تونی چند تا انتخاب کنی).');
    setErr(null);
    setJob(null);
    setSent(0);
    setFile(f.name);
    setStep('work');
    try {
      const first = splitLessonKey(meta.picks[0]!);
      const r = await upload<ImportDTO>('/pdf-imports', f, { draft: JSON.stringify(meta), grade: first.grade ?? meta.grade, lesson: first.lesson, picks: JSON.stringify(meta.picks), fields: JSON.stringify(meta.fields) }, setSent);
      setJob(r);
      await poll(r);
    } catch (x) {
      setStep('up');
      setErr(x instanceof ApiError ? x.message : 'فایل خونده نشد.');
    }
  };
  const onKey = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f || id == null) return;
    try {
      const r = await upload<{ file: string; matched: number; missing: number; missingNums?: number[]; errors: ImportRowError[]; keys: Record<number, { k: number; exp: string }> }>(`/pdf-imports/${id}/key`, f);
      setItems((xs) => xs.map((q) => (r.keys[q.num] ? { ...q, dupOf: null, dupInFile: null, possibleDup: null, answer: r.keys[q.num]!.k, explanation: r.keys[q.num]!.exp || q.explanation } : q)));
      setKr(r);
      setErr(null);
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : 'فایل کلید خونده نشد.');
    }
  };
  const keySample = () => {
    const nums = items.length ? items.map((q) => q.num) : [1, 2, 3];
    // every row is a real question (no example row: it was taken for an example and deleted)
    download('mamanpapli-answer-key.csv', 'شماره سؤال,پاسخ,پاسخ تشریحی\n' + nums.map((n) => `${n},,`).join('\n') + '\n');
  };
  const onFigure = async (i: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const r = await upload<{ path: string; url: string }>('/figures', f);
      upd(i, { figure: r.path, figureUrl: r.url });
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : 'شکل بارگذاری نشد.');
    }
  };
  const upd = (i: number, o: Partial<Item>) => {
    const changed = ['answer', 'explanation', 'text', 'statements', 'options', 'figure'].some(key => key in o);
    setItems(xs => xs.map((x, j) => {
      if (j === i) return changed ? { ...x, ...o, dupOf: null, dupInFile: null, possibleDup: null } : { ...x, ...o };
      return (changed || o.inc === false) && x.dupInFile === xs[i]?.num ? { ...x, dupInFile: null } : x;
    }));
  };

  const inc = items.filter((x) => x.inc);
  const problems: Problem[] = inc.flatMap((q) => problemsOf(q, lessons).map((t) => ({ num: q.num, text: t })));
  const blocked = new Set(problems.map((p) => p.num));
  const noKey = inc.filter((x) => x.answer == null).length;
  const stats = useMemo(
    () => ({
      total: items.length,
      image: items.filter((q) => q.hasImage).length,
      formula: items.filter((q) => q.hasFormula).length,
      both: items.filter((q) => q.hasImage && q.hasFormula).length,
      warn: items.filter((q) => q.warnings.length || !complete(q)).length,
      dup: items.filter((q) => q.dupOf != null || q.dupInFile != null).length,
    }),
    [items],
  );
  const match = (q: Item) =>
    filter === 'all' ? true
    : filter === 'image' ? q.hasImage && !q.hasFormula
    : filter === 'formula' ? q.hasFormula && !q.hasImage
    : filter === 'both' ? q.hasImage && q.hasFormula
    : filter === 'warn' ? q.warnings.length > 0 || !complete(q)
    : filter === 'dup' ? q.dupOf != null || q.dupInFile != null
    : filter === 'nokey' ? q.inc && q.answer == null
    : !q.inc;
  const visible = items.map((q, i) => ({ q, i })).filter(({ q }) => match(q));

  // «مشخصات این مجموعه تست»: in step 1, and again (to change) in the later steps
  const setInfoForm = (m: typeof meta, setM: (v: typeof meta) => void, later?: boolean) => {
            const one = m.picks.length === 1 ? splitLessonKey(m.picks[0]!) : null;
    const chs = one ? chaptersOf(one.grade ?? m.grade, one.lesson) : [];
    const ch = chs.find((c) => String(c.id) === m.chapterId);
    const h: React.CSSProperties = { fontSize: 13, fontWeight: 700, color: '#4E4250' };
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: 14, borderRadius: 16, background: '#FAF6F9' }}>
        <div>
          <div style={{ fontSize: 14.5, fontWeight: 800 }}>مشخصات این مجموعه تست <span style={{ fontWeight: 400, color: '#857685', fontSize: 12 }}>(همه اختیاری)</span></div>
          <div style={{ fontSize: 12, color: '#6E5F6F', lineHeight: 1.8 }}>{later ? 'هر چی این‌جا عوض کنی، با «ذخیره» روی همه‌ی سؤال‌های این فایل می‌شینه (فقط همون موردی که عوضش کردی؛ بقیه دست نمی‌خوره).' : 'هر چی این‌جا بزنی برای همه‌ی سؤال‌های فایل پر می‌شه. منبع و سال فقط از همین‌جا میاد، نه از اسم یا متن فایل. بعداً توی «بررسی و ویرایش» می‌تونی هر سؤال رو جدا عوض کنی.'}</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={h}>منبع</span>
          <SourcePicker value={m.source} onChange={(v) => setM({ ...m, source: v })} options={qmeta.sources} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={h}>سال‌ها (چند تا هم می‌شه)</span>
          <YearsPicker value={m.years} onChange={(v) => setM({ ...m, years: v })} options={qmeta.years} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={h}>فصل و مبحث</span>
          {one ? (
            chs.length ? (
              <div data-cols style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <select aria-label="فصل مجموعه" value={m.chapterId} onChange={(e) => setM({ ...m, chapterId: e.target.value, topicId: '' })} style={sel}>
                  <option value="">— هر سؤال جدا (سیستم پیشنهاد می‌ده) —</option>
                  {chs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <select aria-label="مبحث مجموعه" value={m.topicId} disabled={!ch || !ch.topics.length} onChange={(e) => setM({ ...m, topicId: e.target.value })} style={{ ...sel, opacity: !ch || !ch.topics.length ? 0.5 : 1 }}>
                  <option value="">{ch && !ch.topics.length ? 'این فصل مبحثی نداره' : '— مبحث (اختیاری) —'}</option>
                  {(ch?.topics ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
            ) : <div style={{ fontSize: 12, color: '#857685' }}>برای «{lessonLabel(m.picks[0]!)}» هنوز فصلی تعریف نشده (بانک سؤال ← ساختار تحصیلی).</div>
          ) : (
            <div style={{ fontSize: 12, color: '#857685', lineHeight: 1.8 }}>{m.picks.length ? 'چون چند درس انتخاب کردی، فصل هر سؤال رو سیستم پیشنهاد می‌ده؛ توی مرحله‌ی بررسی گروهی هم می‌شه زد.' : 'اول درس و پایه رو بالا انتخاب کن.'} اگه همه‌ی تست‌ها از یه فصل‌ان، فقط یه درس انتخاب کن تا این‌جا فصلش رو بزنی.</div>
          )}
        </div>
        <div style={{ maxWidth: 300 }}>
          <Labeled text="سطح دشواری"><select value={m.diff} onChange={(e) => setM({ ...m, diff: e.target.value })} style={sel}><option value="">— نامشخص —</option>{DIFFICULTIES.map((v) => <option key={v}>{v}</option>)}</select></Labeled>
        </div>
      </div>
    );
  };
  // what was set in step 1, shown again in the later steps (with «ویرایش مشخصات»)
  const setInfoCard = () => {
    const one = meta.picks.length === 1 ? splitLessonKey(meta.picks[0]!) : null;
    const ch = one ? chaptersOf(one.grade ?? meta.grade, one.lesson).find((c) => String(c.id) === meta.chapterId) : undefined;
    const tp = ch?.topics.find((t) => String(t.id) === meta.topicId);
    const rows: [string, string, boolean][] = [
      ...(fields.length ? [['رشته‌ها', meta.fields.join('، ') || 'همه‌ی رشته‌ها', !!meta.fields.length] as [string, string, boolean]] : []),
      ['درس و پایه', meta.picks.map((k) => lessonLabel(k)).join('، ') || '—', !!meta.picks.length],
      ['منبع', meta.source.trim() || 'خالی', !!meta.source.trim()],
      ['سال‌ها', meta.years.map((y) => fa(y)).join('، ') || 'خالی', !!meta.years.length],
      ['فصل و مبحث', ch ? ch.name + (tp ? ' · ' + tp.name : '') : 'هر سؤال جدا', !!ch],
      ['سطح دشواری', meta.diff || 'نامشخص', !!meta.diff],
    ];
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '12px 14px', borderRadius: 16, background: '#fff', boxShadow: 'inset 0 0 0 1.5px rgba(194,49,116,.18)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Icon name="fact_check" size={20} color="#C23174" />
          <span style={{ fontSize: 14, fontWeight: 800, flex: 1, minWidth: 160 }}>مشخصات این مجموعه تست <span style={{ fontWeight: 400, fontSize: 12, color: '#857685' }}>(همونی که اول زدی)</span></span>
          <button onClick={() => setSetDraft({ ...meta })} style={{ ...btnGhost, height: 34 }}><Icon name="edit" size={17} />ویرایش مشخصات</button>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {rows.map(([k, v, on]) => (
            <span key={k} style={{ display: 'inline-flex', gap: 4, alignItems: 'baseline', padding: '5px 10px', borderRadius: 10, background: on ? 'rgba(194,49,116,.07)' : 'rgba(42,31,45,.04)', fontSize: 12.5 }}>
              <span style={{ color: '#857685' }}>{k}:</span><b style={{ color: on ? '#A52862' : '#857685', fontWeight: on ? 700 : 500 }}>{v}</b>
            </span>
          ))}
        </div>
      </div>
    );
  };
  // save «ویرایش مشخصات»: only what changed goes onto every question of the file
  const saveSetInfo = () => {
    const d = setDraft!;
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    const chChanged = d.chapterId !== meta.chapterId || d.topicId !== meta.topicId;
    const lessonChanged = d.picks.length === 1 && !same(d.picks, meta.picks);
    const to = lessonChanged ? splitLessonKey(d.picks[0]!) : null;
    setItems((xs) => xs.map((q) => {
      const n = { ...q };
      if (to) {
        n.grade = to.grade ?? n.grade;
        n.lesson = to.lesson;
        n.chapterId = null;
        n.topicId = null;
        n.suggested = false;
      }
      if (!same(d.fields, meta.fields)) n.fields = d.fields;
      if (d.source.trim() !== meta.source.trim()) n.source = d.source.trim() || null;
      if (!same(d.years, meta.years)) n.years = d.years;
      if (d.diff !== meta.diff) n.difficulty = d.diff;
      if (chChanged && d.chapterId && d.picks.length === 1 && lessonKey(q.lesson, q.grade) === d.picks[0]) {
        n.chapterId = Number(d.chapterId);
        n.topicId = d.topicId ? Number(d.topicId) : null;
        n.suggested = false;
      }
      return n;
    }));
    setMeta(d);
    setSetDraft(null);
    toast('مشخصات برای همه‌ی ' + fa(items.length) + ' سؤال این فایل ذخیره شد');
  };

  // Compare only selected questions, using their edited content and the actual answer key.
  const checkBody = step === 'final' && inc.length ? JSON.stringify(inc.map(({num, grade, lesson, text, statements, options, figure, answer, explanation}) =>
    ({num, grade, lesson, text, statements, options, figure, answer, explanation}))) : '';
  const [checked, setChecked] = useState('');
  const checking = !!checkBody && checked !== checkBody;
  useEffect(() => {
    setChecked('');
    if (!checkBody || id == null) return;
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const { matches } = await post<{ matches: Pick<ApiItem, 'dupOf' | 'dupInFile' | 'possibleDup'>[] }>(
          '/pdf-imports/' + id + '/check', { items: JSON.parse(checkBody) });
        if (stale) return;
        setItems(xs => {
          let i = 0;
          return xs.map(x => x.inc ? { ...x, ...matches[i++] } : x);
        });
        setChecked(checkBody);
      } catch {
        if (!stale) {
          setErr('بررسی تکراری‌ها انجام نشد. موقع ثبت دوباره بررسی می‌شود.');
          setChecked(checkBody);
        }
      }
    }, 250);
    return () => { stale = true; clearTimeout(timer); };
  }, [checkBody, id]);

  const commit = async () => {
    if (!inc.length || id == null) return;
    if (problems.length) return toast(fa(blocked.size) + ' سؤال انتخاب‌شده هنوز ایراد داره');
    setBusy(true);
    try {
      const r = await post<{ created: number }>(`/pdf-imports/${id}/commit`, {
        difficulty: meta.diff || null,
        items: inc.map(({ num, grade, lesson, chapterId, topicId, difficulty, text, statements, options, cols, answer, explanation, figure, source, years, fields: fs }) => ({
          num, grade, lesson, chapterId, topicId, difficulty: difficulty || null, text, statements: statements.map((x) => x.trim()).filter(Boolean), options, cols, answer, explanation, figure,
          source: source?.trim() || null, years: years ?? [], fields: fs,
        })),
      });
      toast(fa(r.created) + ' سؤال از PDF به بانک اضافه شد');
      onDone();
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : 'یه مشکلی پیش اومد.');
    } finally {
      setBusy(false);
    }
  };

  const order = { up: 0, work: 0, review: 1, key: 2, final: 3 }[step];
  const steps = ['بارگذاری', 'بررسی و ویرایش', 'کلید پاسخ', 'تأیید نهایی'];
  const go = (s: typeof step) => {
    setErr(null);
    setEdit(null);
    setStep(s);
  };
  const rules = [
    ['upload_file', 'ارسال و نوبت', 'تا پایان ارسال اینجا بمان. بعد از گرفتن نوبت، می‌توانی پنجره را ببندی. تا ۵ فایل در صف خودت جا داری.'],
    ['fact_check', 'در انتظار تأیید', 'بعد از پردازش، تعداد سؤال‌ها و کلید را بررسی کن. با تأیید نهایی سؤال‌های انتخابی وارد بانک می‌شوند. رد فایل آن را بدون ثبت به «بسته‌شده» می‌برد.'],
    ['help', 'حذف دائمی', 'تا قبل از ثبت در بانک می‌توانی فایل و خروجی‌هایش را پاک کنی. اگر در حال پردازش است، اول لغو کن و منتظر توقف بمان.'],
    ['help', 'لغو و شروع دوباره', 'در فایل‌های من، «خروج از صف» یا «لغو پردازش» را بزن و تأیید کن. فایل برای شروع دوباره می‌ماند و بانک سؤال تغییری نمی‌کند.'],
    ['description', 'اول متن خود PDF', 'اگر صفحه متن داشته باشد، همان متن خوانده می‌شود. در اسکن‌ها ممکن است حروف و اعداد اشتباه خوانده شوند. «نمایش بزرگ‌تر» را بزن و اصل سؤال را با نتیجه مقایسه کن.'],
    ['format_list_numbered', 'شماره، درس و چهار گزینه', 'ستون «ردیف»، عنوان درس (مثل «زیست شناسی ۳»)، گزاره‌ها و گزینه‌های ۱) تا ۴) تشخیص داده می‌شن.'],
    ['functions', 'فرمول و نمودار', 'فرمول‌ها و قسمت‌های ناخوانا ممکن است به شکل عکس بمانند. به ترتیب گزینه‌ها و محل شکل‌ها دقت کن.'],
    ['fact_check', 'بررسی قبل از ورود', 'تعداد سؤال‌ها، تصویردارها و فرمول‌دارها رو می‌بینی، ویرایش می‌کنی، کلید رو می‌دی و بعد تأیید.'],
    ['menu_book', 'منبع سؤال', 'فقط همونی که خودت توی «مشخصات این مجموعه تست» (یا برای هر سؤال) می‌زنی؛ از اسم یا متن فایل برداشته نمی‌شه. خالی = منبعی نشون داده نمی‌شه.'],
  ];

  const statCard = (f: Filter, n: number, label: string, icon: string, tone: [string, string]) => (
    <button key={f} onClick={() => setFilter(filter === f ? 'all' : f)} style={{ flex: '1 1 120px', textAlign: 'right', border: 0, cursor: 'pointer', padding: '12px 14px', borderRadius: 16, background: filter === f ? tone[0] : '#FAF6F9', boxShadow: filter === f ? `inset 0 0 0 1.5px ${tone[1]}` : 'none', display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#6E5F6F' }}><Icon name={icon} size={16} color={tone[1]} />{label}</span>
      <span style={{ fontSize: 22, fontWeight: 800, color: '#2A1F2D' }}>{fa(n)}</span>
    </button>
  );

  const card = (q: Item, i: number, final: boolean) => {
    const probs = q.inc ? problemsOf(q, lessons) : [];
    const chs = chaptersOf(q.grade, q.lesson);
    const tps = chs.find((c) => c.id === q.chapterId)?.topics ?? [];
    const chips: [string, string, string][] = [
      ...(q.heading ? [[q.heading, 'rgba(42,31,45,.05)', '#4E4250'] as [string, string, string]] : []),
      ...(q.source || q.years?.length ? [[[q.source ? 'منبع: ' + q.source : '', q.years?.length ? 'سال: ' + q.years.map((y) => fa(y)).join('، ') : ''].filter(Boolean).join(' · '), 'rgba(254,236,200,.6)', '#7A520D'] as [string, string, string]] : []),
      ...(q.hasImage ? [['تصویر/نمودار', 'rgba(187,231,225,.5)', '#1F6157'] as [string, string, string]] : []),
      ...(q.hasFormula ? [['فرمول', 'rgba(218,191,234,.4)', '#5B3D8A'] as [string, string, string]] : []),
      ...(q.statements.length ? [['گزاره‌ای', 'rgba(218,191,234,.25)', '#5B3D8A'] as [string, string, string]] : []),
      ...(q.dupOf != null || q.dupInFile != null ? [['تکراری', 'rgba(154,46,72,.12)', '#9A2E48'] as [string, string, string]] : []),
      ...q.warnings.map((w) => [w, 'rgba(255,159,10,.14)', '#8A5A10'] as [string, string, string]),
    ];
    return (
      <div key={q.num + ':' + i} data-q={q.num} style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, borderRadius: 18, boxShadow: `inset 0 0 0 1px ${probs.length ? 'rgba(154,46,72,.35)' : 'rgba(42,31,45,.08)'}`, opacity: q.inc ? 1 : 0.55 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button aria-label="انتخاب سؤال" onClick={() => upd(i, { inc: !q.inc })} style={{ flex: 'none', width: 22, height: 22, borderRadius: 6, border: 0, background: q.inc ? '#C23174' : '#fff', boxShadow: `inset 0 0 0 1.5px ${q.inc ? '#C23174' : 'rgba(42,31,45,.25)'}`, color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}><Icon name="check" size={15} /></button>
          <span style={{ fontSize: 14, fontWeight: 800 }}>سؤال {fa(q.num)}</span>
          {job?.pages.find((x) => x.page === q.page)?.imageUrl ? <a onClick={e=>void openDocument(e,e.currentTarget.href)} href={fileUrl(job.pages.find((x) => x.page === q.page)!.imageUrl)!} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: '#C23174' }}>صفحه‌ی {fa(q.page)}</a> : <span style={{ fontSize: 12, color: '#857685' }}>صفحه‌ی {fa(q.page)}</span>}
          {!final ? <button onClick={() => setEdit(edit === i ? null : i)} style={{ ...linkBtn, height: 24, fontSize: 12.5 }}><Icon name="edit" size={15} />{edit === i ? 'بستن ویرایش' : 'ویرایش'}</button> : null}
          {q.dupOf != null && <a href={'#/bank/' + q.dupOf} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13, fontWeight: 700, color: '#922052' }}>مشاهدهٔ سؤال {fa(q.dupOf)} در بانک ↗</a>}
          {chips.map(([t, bg, fg]) => <span key={t} style={{ fontSize: 11, padding: '2px 8px', borderRadius: 7, background: bg, color: fg }}>{t}</span>)}
        </div>
        {q.possibleDup != null && q.answer == null && <div style={{ fontSize: 13, color: '#765116' }}>
          شبیه <a href={'#/bank/' + q.possibleDup} target="_blank" rel="noopener noreferrer">سؤال {fa(q.possibleDup)}</a> است. بعد از وارد کردن کلید، در مرحلهٔ نهایی بررسی می‌شود.
        </div>}
        {probs.length && (final || q.dupOf != null || q.dupInFile != null) ? (
          <div style={{ fontSize: 12.5, color: '#9A2E48', background: 'rgba(154,46,72,.07)', borderRadius: 10, padding: '6px 10px', lineHeight: 1.8 }}>{probs.join(' · ')}</div>
        ) : !q.inc && (q.dupOf != null || q.dupInFile != null) ? (
          <div style={{ fontSize: 12.5, color: '#9A2E48', lineHeight: 1.8 }}>{q.dupOf != null ? 'این سؤال قبلاً در بانک هست (شناسه‌ی ' + fa(q.dupOf) + ')؛ از انتخاب خارج شد.' : 'همون سؤال ' + fa(q.dupInFile!) + ' همین فایله؛ از انتخاب خارج شد.'}</div>
        ) : null}

        <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          {/* what was printed */}
          {q.srcImageUrl && !final ? (
            <div style={{ flex: '1 1 300px', minWidth: 260, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <a href={fileUrl(q.srcImageUrl)!} target="_blank" rel="noopener noreferrer" style={{fontSize:12,color:'#A11F5C'}}>نمایش بزرگ‌تر سؤال اصلی در PDF ↗</a>
              <img src={fileUrl(q.srcImageUrl)!} alt={'سؤال ' + q.num + ' در PDF'} loading="lazy" style={{ width: '100%', borderRadius: 12, boxShadow: 'inset 0 0 0 1px rgba(42,31,45,.08)', background: '#fff' }} />
            </div>
          ) : null}
          {/* what will be saved */}
          <div style={{ flex: 'none', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 11, color: '#857685' }}>در اپ</span>
            <QPreview mark q={{ ...q, statements: q.statements.filter((x) => x.trim()), figureUrl: fileUrl(q.figureUrl) }} />
          </div>
        </div>

        {/* lesson / chapter / topic / difficulty */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 6 }}>
          <select aria-label="مقطع" value={q.grade} onChange={(e) => upd(i, { grade: e.target.value, chapterId: null, topicId: null, suggested: false })} style={small}>{GRADES.map((g) => <option key={g}>{g}</option>)}</select>
          <select aria-label="درس" value={q.lesson} onChange={(e) => upd(i, { lesson: e.target.value, chapterId: null, topicId: null, suggested: false })} style={small}>{lessons.map((l) => <option key={l}>{l}</option>)}{!lessons.includes(q.lesson) ? <option>{q.lesson}</option> : null}</select>
          <select aria-label="فصل" value={q.chapterId ?? ''} onChange={(e) => upd(i, { chapterId: e.target.value ? Number(e.target.value) : null, topicId: null, suggested: false })} style={{ ...small, boxShadow: q.suggested ? 'inset 0 0 0 1.5px rgba(123,82,176,.45)' : undefined }}>
            <option value="">{chs.length ? '— فصل —' : 'فصلی تعریف نشده'}</option>
            {chs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select aria-label="مبحث" value={q.topicId ?? ''} onChange={(e) => upd(i, { topicId: e.target.value ? Number(e.target.value) : null, suggested: false })} style={small} disabled={!tps.length}>
            <option value="">— مبحث —</option>
            {tps.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <select aria-label="سطح دشواری" value={q.difficulty} onChange={(e) => upd(i, { difficulty: e.target.value })} style={small}>
            <option value="">— سطح —</option>
            {DIFFICULTIES.map((v) => <option key={v}>{v}</option>)}
          </select>
          {fields.length ? <MultiFilter label="رشته" options={fields} value={q.fields} onChange={(v) => upd(i, { fields: v })} /> : null}
        </div>
        {q.suggested ? <div style={{ fontSize: 11.5, color: '#5B3D8A', marginTop: -4 }}>فصل/مبحث پیشنهاد سیستمه (از روی سؤال‌های مشابه بانک)؛ اگه درست نیست عوضش کن.</div> : null}

        {edit === i && !final ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 12, borderRadius: 14, background: '#FAF6F9' }}>
            <span style={{ fontSize: 12.5, color: '#6E5F6F' }}>متن سؤال</span>
            <TokenField multiline ariaLabel="متن سؤال" label="عکس و فرمول:" value={q.text} onChange={(v) => upd(i, { text: v })} />
            <span style={{ fontSize: 12.5, color: '#6E5F6F' }}>گزاره‌ها (هر خط یکی؛ خالی = ندارد)</span>
            <TokenField multiline rows={2} height={44} ariaLabel="گزاره‌ها" label="عکس و فرمول:" value={q.statements.join('\n')} onChange={(v) => upd(i, { statements: v.split('\n') })} />
            <div data-cols style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              {[0, 1, 2, 3].map((j) => {
                const setOpt = (v: string) => upd(i, { options: [0, 1, 2, 3].map((k) => (k === j ? v : q.options[k] != null ? optText(q.options[k]!) : '')) });
                const cur = q.options[j] != null ? optText(q.options[j]!) : '';
                return (
                  <div key={j} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <TokenField value={cur} onChange={setOpt} placeholder={'گزینه‌ی ' + OPTION_LABELS[j]} ariaLabel={'گزینه‌ی ' + OPTION_LABELS[j]} height={34} fontSize={13} />
                  </div>
                );
              })}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12.5 }}>
              <span style={{ color: '#6E5F6F' }}>شکل:</span>
              <label style={{ ...linkBtn, height: 26 }}><Icon name="add_photo_alternate" size={16} />{q.figure ? 'جایگزینی' : 'افزودن'}<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => onFigure(i, e)} style={{ display: 'none' }} /></label>
              {q.figure ? <button onClick={() => setFigCrop(i)} style={{ ...linkBtn, height: 26 }}><Icon name="crop" size={16} />کراپ شکل</button> : null}
              {q.figure ? <button onClick={() => upd(i, { figure: null, figureUrl: null, hasImage: q.options.some((o) => typeof o === 'string' && o.includes('[[img:')) })} style={{ ...linkBtn, height: 26, color: '#9A2E48' }}>حذف شکل</button> : null}
              <span style={{ color: '#857685' }}>کسر رو مثل ۲/۲۰ بنویس.</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: '#4E4250' }}>منبع سؤال (خالی = توی اپ نشون داده نمی‌شه)</span>
              <SourcePicker value={q.source ?? ''} onChange={(v) => upd(i, { source: v })} options={qmeta.sources} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: '#4E4250' }}>سال‌هایی که این سؤال اومده (چند تا هم می‌شه)</span>
              <YearsPicker value={q.years ?? []} onChange={(v) => upd(i, { years: v })} options={qmeta.years} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: '#4E4250' }}>پاسخ تشریحی (اختیاری)</span>
              <RichArea compact rows={3} ariaLabel="پاسخ تشریحی" value={q.explanation ?? ''} onChange={(v) => upd(i, { explanation: v })} />
            </div>
          </div>
        ) : null}

        {q.explanation && edit !== i ? (
          <div style={{ display: 'flex', gap: 8, padding: '9px 11px', borderRadius: 12, background: 'rgba(218,191,234,.25)', fontSize: 12.5, lineHeight: 1.85 }}>
            <Icon name="lightbulb" size={17} color="#7B52B0" style={{ flex: 'none' }} />
            <div style={{ minWidth: 0, flex: 1 }}><b style={{ color: '#5B3D8A' }}>پاسخ تشریحی: </b><RichDoc text={q.explanation} size={12.5} scale={0.7} /></div>
          </div>
        ) : null}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12.5, color: q.inc && q.answer == null ? '#9A2E48' : '#6E5F6F', fontWeight: q.inc && q.answer == null ? 700 : 400 }}>پاسخ صحیح</span>
          <div style={{ display: 'flex', gap: 6 }}>
            {OPTION_LABELS.map((n, j) => (
              <button key={n} aria-label={'پاسخ ' + n} onClick={() => upd(i, { answer: q.answer === j ? null : j })} style={{ width: 32, height: 32, borderRadius: '50%', border: 0, background: q.answer === j ? '#2E8478' : 'rgba(42,31,45,.06)', color: q.answer === j ? '#fff' : '#6E5F6F', fontWeight: 700, cursor: 'pointer' }}>{n}</button>
            ))}
          </div>
        </div>
      </div>
    );
  };

  const list = (final: boolean) => (
    <>
      {visible.slice(0, shown).map(({ q, i }) => card(q, i, final))}
      {visible.length > shown ? <button onClick={() => setShown(shown + PAGE)} style={{ ...btnGhost, alignSelf: 'center' }}>نمایش {fa(Math.min(PAGE, visible.length - shown))} سؤال بعدی (از {fa(visible.length - shown)})</button> : null}
      {!visible.length ? <div style={{ fontSize: 13, color: '#857685', textAlign: 'center', padding: 20 }}>سؤالی با این فیلتر نیست.</div> : null}
    </>
  );
  const filters = (extra: [Filter, string, number][]) => (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {([['all', 'همه', items.length], ...extra] as [Filter, string, number][]).map(([f, t, n]) => (
        <button key={f} onClick={() => setFilter(f)} style={{ height: 30, padding: '0 12px', borderRadius: 15, border: 0, cursor: 'pointer', fontSize: 12.5, fontWeight: filter === f ? 700 : 500, background: filter === f ? '#2A1F2D' : 'rgba(42,31,45,.06)', color: filter === f ? '#fff' : '#4E4250' }}>{t} · {fa(n)}</button>
      ))}
    </div>
  );

  return (
    <Dialog title="ورود سؤال از PDF" width={step === 'up' || step === 'work' ? 820 : 1080} onClose={onClose}>
      {setDraft ? (
        <Dialog title="ویرایش مشخصات این مجموعه تست" width={760} onClose={() => setSetDraft(null)}
          footer={<><button onClick={() => setSetDraft(null)} style={btnGhost}>انصراف</button><button onClick={saveSetInfo} style={btnPrimary}><Icon name="check" size={18} />ذخیره برای همه‌ی {fa(items.length)} سؤال</button></>}>
          {fields.length ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>رشته‌ها <span style={{ fontWeight: 400, color: '#857685', fontSize: 12 }}>(هیچ‌کدوم = برای همه‌ی رشته‌ها)</span></div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {fields.map((f) => chip(f, setDraft.fields.includes(f), () => setSetDraft({ ...setDraft, fields: setDraft.fields.includes(f) ? setDraft.fields.filter((x) => x !== f) : [...setDraft.fields, f] })))}
              </div>
            </div>
          ) : null}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>درس و پایه <span style={{ fontWeight: 400, color: '#857685', fontSize: 12 }}>(یکی رو بزن تا همه‌ی سؤال‌های فایل به همون برن؛ فصل‌هاشون پاک می‌شه)</span></div>
            {GRADES.map((g) => {
              const ks = lessonOpts(setDraft.fields).filter((k) => splitLessonKey(k).grade === g);
              return ks.length ? (
                <div key={g} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ width: 64, fontSize: 12.5, color: '#6E5F6F' }}>{g}</span>
                  {ks.map((k) => chip(splitLessonKey(k).lesson, setDraft.picks.length === 1 && setDraft.picks[0] === k, () => setSetDraft({ ...setDraft, picks: [k], chapterId: '', topicId: '' })))}
                </div>
              ) : null;
            })}
            {setDraft.picks.length > 1 ? <div style={{ fontSize: 12, color: '#857685' }}>الان: {setDraft.picks.map((k) => lessonLabel(k)).join('، ')} (هر سؤال درس خودش رو داره؛ برای یه سؤال جدا، درسش رو کنار همون سؤال عوض کن).</div> : null}
          </div>
          {setInfoForm(setDraft, setSetDraft, true)}
        </Dialog>
      ) : null}
      {figCrop != null && items[figCrop]?.figure ? (
        <CropDialog path={items[figCrop]!.figure!} onClose={() => setFigCrop(null)} onSave={(r) => (upd(figCrop, { figure: r.path, figureUrl: r.url }), setFigCrop(null))} />
      ) : null}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        {steps.map((t, i) => {
          const on = order === i;
          const done = order > i;
          return (
            <div key={t} style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 12, background: on ? 'rgba(194,49,116,.08)' : 'transparent' }}>
              <span style={{ flex: 'none', width: 24, height: 24, borderRadius: '50%', background: on || done ? '#C23174' : 'rgba(42,31,45,.08)', color: on || done ? '#fff' : '#6E5F6F', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{done ? '✓' : fa(i + 1)}</span>
              <span style={{ fontSize: 13, fontWeight: on ? 700 : 500, color: on ? '#A52862' : done ? '#2A1F2D' : '#857685' }}>{t}</span>
            </div>
          );
        })}
      </div>

      {step === 'up' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <PdfQueue openFile={item=>void reopen(item)} />
          <div style={{ fontSize: 13, color: '#6E5F6F', lineHeight: 1.9 }}>درس و پایه را انتخاب کن و PDF را بفرست. متن و تصویرها را با اصل سؤال مقایسه کن. فقط بعد از تأیید نهایی، سؤال‌ها وارد بانک می‌شوند.</div>
          <details style={{ borderRadius: 14, background: '#FAF6F9', padding: '10px 14px' }}>
            <summary style={{ cursor: 'pointer', fontSize: 13.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8, listStyle: 'none' }}>
              <Icon name="help" size={19} color="#C23174" />
              راهنمای فایل PDF
              <span style={{ fontSize: 12, fontWeight: 400, color: '#857685' }}>(چی خونده می‌شه و چطور)</span>
            </summary>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 10, marginTop: 10 }}>
              {rules.map(([ic, t, d]) => (
                <div key={t} style={{ display: 'flex', gap: 10, padding: '12px 14px', borderRadius: 14, background: '#fff' }}>
                  <Icon name={ic!} size={20} color="#C23174" style={{ flex: 'none' }} />
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 700 }}>{t}</div>
                    <div style={{ fontSize: 12, color: '#6E5F6F', lineHeight: 1.8, marginTop: 2 }}>{d}</div>
                  </div>
                </div>
              ))}
            </div>
          </details>
          {fields.length ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>رشته‌ها <span style={{ fontWeight: 400, color: '#857685', fontSize: 12 }}>(هیچ‌کدوم = برای همه‌ی رشته‌ها)</span></div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {fields.map((f) => chip(f, meta.fields.includes(f), () => {
                  const v = meta.fields.includes(f) ? meta.fields.filter((x) => x !== f) : [...meta.fields, f];
                  setMeta({ ...meta, fields: v, picks: meta.picks.filter((k) => lessonOpts(v).includes(k)) });
                }))}
              </div>
            </div>
          ) : null}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>درس و پایه <span style={{ fontWeight: 400, color: '#857685', fontSize: 12 }}>(یک یا چند تا)</span></div>
            {GRADES.map((g) => {
              const ks = lessonOpts(meta.fields).filter((k) => splitLessonKey(k).grade === g);
              return ks.length ? (
                <div key={g} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ width: 64, fontSize: 12.5, color: '#6E5F6F' }}>{g}</span>
                  {ks.map((k) => chip(splitLessonKey(k).lesson, meta.picks.includes(k), () => (setMeta({ ...meta, picks: meta.picks.includes(k) ? meta.picks.filter((x) => x !== k) : [...meta.picks, k], chapterId: '', topicId: '' }), setErr(null))))}
                </div>
              ) : null;
            })}
          </div>
          {meta.picks.length > 1 ? <div style={{ fontSize: 12, color: '#6E5F6F', lineHeight: 1.8, marginTop: -4 }}>هر سؤال به درسی می‌ره که عنوانش توی فایل اومده؛ اگه عنوانی نبود، به «{lessonLabel(meta.picks[0]!)}». توی مرحله‌ی بررسی می‌تونی گروهی عوضش کنی.</div> : null}
          {setInfoForm(meta, setMeta)}
          <label style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, padding: 26, borderRadius: 16, border: '1.5px dashed rgba(42,31,45,.18)', cursor: 'pointer', color: '#6E5F6F', textAlign: 'center' }}>
            <Icon name="upload_file" size={30} color="#C23174" />
            <div style={{ fontSize: 14, fontWeight: 700, color: '#2A1F2D' }}>انتخاب فایل PDF</div>
            <div style={{ fontSize: 12 }}>حداکثر ۲۰ مگابایت · PDF متنی یا اسکن‌شده</div>
            <input type="file" accept="application/pdf,.pdf" onChange={onFile} style={{ display: 'none' }} />
          </label>
          {err ? (
            <div style={{ fontSize: 13, color: '#9A2E48', lineHeight: 1.8 }}>
              {err}
              {ownerish && /OCR|فرازین|Mistral|موتور/.test(err) ? (
                <div><button onClick={() => goPage('team')} style={{ marginTop: 6, background: 'none', border: 0, padding: 0, color: '#C23174', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13 }}>رفتن به تنظیمات OCR ←</button></div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {step === 'work' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center', padding: '36px 0' }}>
          <Icon name="picture_as_pdf" size={40} color="#C23174" />
          <bdi style={{ fontSize:14, fontWeight:700, overflowWrap:'anywhere', maxWidth:'100%' }}>{file}</bdi>
          <div style={{width:'100%',maxWidth:440}}>
            {job ? <FileStatus job={job} /> : sent === null ? 'در حال دریافت وضعیت فایل…' :
              <Meter label={sent===100 ? 'ارسال تمام شد. در حال بررسی فایل…' : 'در حال بارگذاری'} value={sent}/>}
          </div>
          {job?.pages.some((p) => p.error) ? (
            <div style={{ fontSize: 12, color: '#9A2E48', maxWidth: 520, lineHeight: 1.8, textAlign: 'center' }}>
              {job.pages.filter((p) => p.error).slice(0, 3).map((p) => <div key={p.page}>صفحه‌ی {fa(p.page)}: {p.error}</div>)}
            </div>
          ) : null}
          <div style={{ fontSize: 12, color: '#857685' }}>{job || sent===null ? 'می‌تونی پنجره رو ببندی و بعداً از فایل‌های من نتیجه رو ببینی.' : 'تا پایان آپلود این پنجره رو باز بذار.'}</div>
          {job && <button style={btnGhost} onClick={onClose}>ادامه در پس‌زمینه</button>}
        </div>
      ) : null}

      {step === 'review' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {job?.status==='extracted' && <div style={{display:'flex',gap:10,alignItems:'center',flexWrap:'wrap',padding:'8px 14px',background:'#FFF8ED',borderRadius:12,fontSize:13}}>
            <strong style={{color:'#85510A'}}>در انتظار تأیید</strong>
            <span style={{flex:1,minWidth:180}}>فایل خوانده شد. سؤال‌ها پس از بررسی و تأیید نهایی وارد بانک می‌شوند.</span>
            <button type="button" style={{...linkBtn,color:'#992538'}} onClick={()=>setRejecting(true)}>رد فایل</button>
          </div>}
          {rejecting && job && <Dialog title="رد فایل" width={460} onClose={()=>setRejecting(false)}>
            <Decision job={job} action="reject" cancel={()=>setRejecting(false)} done={msg=>{
              setRejecting(false); setJob(null); setId(null); setItems([]); setErr(null); setStep('up'); toast(msg);
            }}/>
          </Dialog>}
          {setInfoCard()}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {statCard('all', stats.total, 'سؤال پیدا شد', 'quiz', ['rgba(194,49,116,.08)', '#C23174'])}
            {statCard('image', stats.image, 'تصویر یا نمودار دار', 'image', ['rgba(187,231,225,.35)', '#2E8478'])}
            {statCard('formula', stats.formula, 'فرمول‌دار', 'functions', ['rgba(218,191,234,.35)', '#7B52B0'])}
            {statCard('both', stats.both, 'هم فرمول، هم تصویر', 'join_inner', ['rgba(254,236,200,.6)', '#B7791F'])}
          </div>
          <div style={{ fontSize: 12, color: '#857685', marginTop: -4 }}>«تصویردار» و «فرمول‌دار» شامل سؤال‌هایی هم می‌شن که هر دو رو دارن. روی هر کارت بزنی فقط همون‌ها نمایش داده می‌شن.</div>
          {job?.stats ? (
            <div style={{ fontSize: 12.5, color: '#4E4250', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              <span><Icon name="description" size={15} /> {fa(job.stats.textPages)} صفحه از متن خود PDF</span>
              {job.stats.ocrPages ? <span><Icon name="document_scanner" size={15} /> {fa(job.stats.ocrPages)} صفحه با OCR</span> : null}
              {job.error ? <span style={{ color: '#8A5A10' }}>{job.error}</span> : null}
            </div>
          ) : null}
          {filters([['warn', 'نیاز به بررسی', stats.warn], ['dup', 'تکراری', stats.dup], ['off', 'انتخاب‌نشده', items.filter((x) => !x.inc).length]])}
          {(filter === 'image' || filter === 'formula') ? <div style={{ fontSize: 12, color: '#857685' }}>این فیلتر فقط {filter === 'image' ? 'تصویردارهای بدون فرمول' : 'فرمول‌دارهای بدون تصویر'} رو نشون می‌ده.</div> : null}

          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12.5, color: '#6E5F6F' }}>کدوم سؤال‌ها به بانک برن:</span>
            <button onClick={() => setItems((xs) => { const on = new Set(visible.map(({ i }) => i)); return xs.map((x, j) => (on.has(j) ? { ...x, inc: true } : x)); })} style={{ ...linkBtn, height: 32 }}>انتخاب همه‌ی این فیلتر</button>
            <button onClick={() => setItems((xs) => { const on = new Set(visible.map(({ i }) => i)); return xs.map((x, j) => (on.has(j) ? { ...x, inc: false } : x)); })} style={{ ...linkBtn, height: 32 }}>هیچ‌کدوم</button>
          </div>

          {list(false)}
          {err ? <div style={{ fontSize: 13, color: '#9A2E48' }}>{err}</div> : null}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', position: 'sticky', bottom: -22, background: '#fff', padding: '10px 0' }}>
            <button onClick={onClose} style={btnGhost}>انصراف</button>
            <button onClick={() => go('key')} style={btnPrimary}>ادامه: کلید پاسخ</button>
          </div>
        </div>
      ) : null}

      {step === 'key' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {setInfoCard()}
          <div style={{ fontSize: 13, color: '#6E5F6F', lineHeight: 1.9 }}>کلید و پاسخ تشریحی رو با یه فایل اکسل یا CSV بده؛ هر ردیف با شماره‌ی سؤال در PDF تطبیق داده می‌شه. می‌تونی بعدش (یا به‌جاش) پاسخ هر سؤال رو دستی هم بزنی.</div>
          <GuideTable rows={[['شماره سؤال', 'اجباری', '۱', 'همون شماره‌ی ستون «ردیف» در PDF'], ['پاسخ', 'اجباری', 'ب', 'الف، ب، ج، د یا ۱ تا ۴ («گزینه ۲» هم قبول می‌شه)'], ['پاسخ تشریحی', 'اختیاری', 'گزینه ۲ صحیح است. …', 'چندخطی، لیست، **پررنگ** و جدول هم می‌شه؛ بعد از آزمون به دانش‌آموز نشون داده می‌شه']]} />
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <button onClick={keySample} style={btnGhost}><Icon name="download" size={18} />دانلود فایل نمونه (با شماره‌ی {fa(items.length)} سؤال همین فایل)</button>
            <button onClick={() => void navigator.clipboard?.writeText(KEY_PROMPT).then(() => toast('دستور ChatGPT کپی شد؛ توی ChatGPT بچسبون و PDF رو هم بفرست.'), () => toast('کپی نشد؛ از راهنما بردار.'))} style={btnGhost}><Icon name="content_copy" size={18} />کپی دستور ChatGPT</button>
            <label style={btnPrimary}><Icon name="upload_file" size={18} />انتخاب فایل کلید<input type="file" accept=".xlsx,.csv" onChange={onKey} style={{ display: 'none' }} /></label>
            <span style={{ fontSize: 12.5, color: '#6E5F6F', direction: 'ltr' }}>{kr?.file}</span>
          </div>
          {kr ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '12px 14px', borderRadius: 14, background: '#FAF6F9' }}>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13.5 }}>
                <span style={{ color: '#1F6157', fontWeight: 700 }}>{fa(kr.matched)} پاسخ تطبیق داده شد</span>
                {kr.missing ? <span style={{ color: '#8A5A10', fontWeight: 700 }}>{fa(kr.missing)} سؤال در فایل نبود{kr.missingNums?.length ? ': سؤال ' + kr.missingNums.slice(0, 15).map((n) => fa(n)).join('، ') + (kr.missingNums.length > 15 ? ' و …' : '') : ''}</span> : null}
                {kr.errors.length ? <span style={{ color: '#9A2E48', fontWeight: 700 }}>{fa(kr.errors.length)} ردیف خطا</span> : null}
              </div>
              {kr.errors.slice(0, 6).map((e, i) => (
                <div key={i} style={{ fontSize: 12.5, display: 'flex', gap: 8 }}>
                  <span style={{ color: '#857685', whiteSpace: 'nowrap' }}>ردیف {fa(e.row)}</span>
                  <span>{e.message}</span>
                </div>
              ))}
            </div>
          ) : null}
          <div style={{ fontSize: 13, fontWeight: 700 }}>{noKey ? fa(noKey) + ' سؤال انتخاب‌شده هنوز پاسخ نداره' : 'همه‌ی سؤال‌های انتخاب‌شده پاسخ دارن'}</div>
          {inc.length ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div style={{ fontSize: 14, fontWeight: 800 }}>پاسخ دستی</div>
                  <div style={{ fontSize: 12, color: '#6E5F6F', lineHeight: 1.8 }}>روی گزینه‌ی درست هر سؤال بزن (رنگی می‌شه). اشتباه زدی؟ گزینه‌ی دیگه رو بزن، یا دوباره روی همون بزن تا پاک بشه. پاسخ تشریحی رو هم زیرش بنویس (اختیاری؛ بعد از آزمون به دانش‌آموز نشون داده می‌شه).</div>
                </div>
                <div style={{ display: 'flex', gap: 4, background: 'rgba(194,49,116,.07)', borderRadius: 12, padding: 3 }}>
                  {([['all', 'همه‌ی سؤال‌ها · ' + fa(inc.length)], ['missing', 'بی‌پاسخ‌ها · ' + fa(noKey)]] as const).map(([k, l]) => (
                    <button key={k} onClick={() => setKeyView(k)} style={{ height: 30, padding: '0 12px', border: 0, borderRadius: 9, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', background: keyView === k ? '#fff' : 'transparent', color: keyView === k ? '#A52862' : '#6E5F6F', boxShadow: keyView === k ? '0 2px 8px rgba(194,49,116,.14)' : 'none' }}>{l}</button>
                  ))}
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(290px,1fr))', gap: 8 }}>
                {items.map((q, i) => {
                  if (!q.inc) return null;
                  // a question answered while «بی‌پاسخ‌ها» is shown stays until the view changes, so a wrong tap can be fixed
                  if (keyView === 'missing' && q.answer != null && !keyTouched.has(q.num)) return null;
                  const ok = q.answer != null;
                  return (
                    <div key={q.num} style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 14, background: '#fff', boxShadow: `inset 0 0 0 1.5px ${ok ? 'rgba(46,132,120,.35)' : 'rgba(154,46,72,.28)'}` }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 13.5, fontWeight: 800, flex: 1 }}>سؤال {fa(q.num)}</span>
                        {ok ? (
                          <span style={{ fontSize: 12, fontWeight: 700, color: '#1F6157', background: 'rgba(187,231,225,.6)', padding: '2px 9px', borderRadius: 8, display: 'inline-flex', alignItems: 'center', gap: 3 }}><Icon name="check" size={14} w={700} />پاسخ: {OPTION_LABELS[q.answer!]}</span>
                        ) : (
                          <span style={{ fontSize: 12, fontWeight: 700, color: '#9A2E48', background: 'rgba(154,46,72,.08)', padding: '2px 9px', borderRadius: 8 }}>بدون پاسخ</span>
                        )}
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 6 }}>
                        {OPTION_LABELS.map((n, j) => {
                          const on = q.answer === j;
                          return (
                            <button key={n} aria-label={'سؤال ' + q.num + ' پاسخ ' + n} aria-pressed={on} onClick={() => (setKeyTouched((t) => new Set(t).add(q.num)), upd(i, { answer: on ? null : j }))} style={{ height: 38, borderRadius: 10, border: 0, cursor: 'pointer', fontSize: 14, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3, background: on ? '#C23174' : 'rgba(42,31,45,.06)', color: on ? '#fff' : '#4E4250', boxShadow: on ? '0 4px 12px rgba(194,49,116,.3)' : 'none' }}>
                              {on ? <Icon name="check" size={15} w={700} /> : null}{n}
                            </button>
                          );
                        })}
                      </div>
                      <RichArea compact rows={2} ariaLabel={'پاسخ تشریحی سؤال ' + q.num} value={q.explanation ?? ''} onChange={(v) => upd(i, { explanation: v })} placeholder="پاسخ تشریحی (اختیاری)" />
                    </div>
                  );
                })}
              </div>
              {keyView === 'missing' && !noKey ? <div style={{ fontSize: 13, color: '#1F6157', fontWeight: 700 }}>همه‌ی سؤال‌ها پاسخ دارن. برای دیدن و عوض کردن پاسخ‌ها «همه‌ی سؤال‌ها» رو بزن.</div> : null}
            </div>
          ) : null}
          {err ? <div style={{ fontSize: 13, color: '#9A2E48' }}>{err}</div> : null}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button onClick={() => go('review')} style={btnGhost}>برگشت به بررسی</button>
            <button onClick={() => (go('final'), setFilter('all'))} style={btnPrimary}>ادامه: پیش‌نمایش نهایی</button>
          </div>
        </div>
      ) : null}

      {step === 'final' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {setInfoCard()}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '12px 14px', borderRadius: 14, background: problems.length ? 'rgba(154,46,72,.06)' : 'rgba(187,231,225,.35)' }}>
            <Icon name={problems.length ? 'error' : 'check_circle'} size={22} color={problems.length ? '#9A2E48' : '#2E8478'} />
            <span style={{ fontSize: 14, fontWeight: 700, flex: 1 }}>
              {fa(inc.length)} سؤال انتخاب شده · {checking ? 'در حال بررسی تکراری‌ها…' : problems.length ? fa(blocked.size) + ' سؤال هنوز ایراد داره و تا رفع نشه تأیید ممکن نیست' : 'همه آماده‌ی ورود به بانک'}
            </span>
          </div>
          {problems.length ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 180, overflowY: 'auto', padding: '8px 12px', borderRadius: 12, boxShadow: 'inset 0 0 0 1px rgba(154,46,72,.2)' }}>
              {problems.map((p, k) => (
                <button key={k} onClick={() => (setFilter('all'), setShown(items.length), setTimeout(() => document.querySelector(`[data-q="${p.num}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50))} style={{ textAlign: 'right', border: 0, background: 'none', cursor: 'pointer', fontSize: 12.5, color: '#9A2E48', padding: '2px 0' }}>
                  سؤال {fa(p.num)}: {p.text}
                </button>
              ))}
            </div>
          ) : null}
          {filters([['nokey', 'بدون پاسخ', noKey], ['dup', 'تکراری', stats.dup], ['off', 'انتخاب‌نشده', items.filter((x) => !x.inc).length]])}
          {list(true)}
          {err ? <div style={{ fontSize: 13, color: '#9A2E48', lineHeight: 1.8 }}>{err}</div> : null}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', position: 'sticky', bottom: -22, background: '#fff', padding: '10px 0' }}>
            <button onClick={() => go('key')} style={btnGhost}>برگشت</button>
            <button onClick={commit} disabled={busy || checking || !inc.length || problems.length > 0} title={problems.length ? 'اول ایرادها رو برطرف کن' : undefined} style={{ ...btnPrimary, opacity: !busy && inc.length && !problems.length ? 1 : 0.45, cursor: problems.length ? 'not-allowed' : 'pointer' }}>
              {checking ? 'در حال بررسی…' : busy ? 'در حال ثبت…' : inc.length ? 'تأیید و افزودن ' + fa(inc.length) + ' سؤال به بانک' : 'سؤالی انتخاب نشده'}
            </button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
