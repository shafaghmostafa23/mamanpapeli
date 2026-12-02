// «ورود سؤال از PDF» — 3 steps: upload PDF → answer key & explanations (Excel/CSV) → final review.
// Extraction runs on the server's extractor (engine set in «تیم و تنظیمات ← هوش مصنوعی و OCR»).
// With OCR the server works in the background: the modal polls the import and shows progress per page.
// In review every question's text, statements, options and figure can be corrected before commit.
import React, { useEffect, useRef, useState } from 'react';
import { DIFFICULTIES, GRADES, OPTION_LABELS, QUESTION_SOURCES, fa, sourceChip, type ImportRowError, type OptionValue } from '@mp/shared';
import { useAdmin } from '../app';
import { ApiError, fileUrl, get, post, upload } from '../api';
import { Dialog, Icon, Labeled, btnGhost, btnPrimary, input, linkBtn } from '../ui';
import { GuideTable, QPreview, download } from './bank';

interface Item { num: number; page: number; grade: string; lesson: string; text: string; statements: string[]; options: OptionValue[]; cols: number | null; figure: string | null; figureUrl: string | null; answer: number | null; explanation: string; warnings: string[]; inc: boolean }
interface PageState { page: number; status: 'waiting' | 'done' | 'failed'; ms?: number; chars?: number; error?: string; imageUrl: string | null }
interface ImportDTO { id: number; file: string; status: 'processing' | 'extracted' | 'failed' | 'committed'; error: string | null; progress: { total: number; done: number; failed: number } | null; pages: PageState[]; items: Omit<Item, 'inc'>[] }
const optText = (o: OptionValue) => (Array.isArray(o) ? o[0] + '/' + o[1] : o);
const complete = (q: Item) => !!q.text.trim() && q.options.length === 4 && q.options.every((o) => optText(o).trim() && optText(o) !== '/');
const area: React.CSSProperties = { ...input, height: 'auto', minHeight: 64, padding: '8px 10px', lineHeight: 1.9, resize: 'vertical', fontFamily: 'inherit' };
const YEARS = Array.from({ length: 22 }, (_, i) => String(1405 - i));
const sel: React.CSSProperties = { ...input, appearance: 'auto' };
const KEY_SAMPLE = 'شماره سؤال,پاسخ,پاسخ تشریحی\n1,الف,تستوسترون در افزایش توده‌ی استخوانی نقش داره.\n2,الف,تار سفید میوگلوبین کمتر و کانال کلسیمی بیشتری داره.\n3,ب,\n4,د,طبق قضیه‌ی تالس x = ۲۴.\n5,ب,\n6,ج,\n7,الف,\n8,ب,\n';

export function PdfModal({ lessons, onClose, onDone }: { lessons: string[]; onClose: () => void; onDone: () => void }) {
  const { toast } = useAdmin();
  const [step, setStep] = useState<'up' | 'work' | 'key' | 'review'>('up');
  const [meta, setMeta] = useState({ grade: 'یازدهم', lesson: 'زیست‌شناسی', src: '', year: '', diff: '' });
  const [file, setFile] = useState('');
  const [id, setId] = useState<number | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [kr, setKr] = useState<{ file: string; matched: number; missing: number; errors: ImportRowError[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pages, setPages] = useState('');
  const [job, setJob] = useState<ImportDTO | null>(null);
  const [edit, setEdit] = useState<number | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true; // StrictMode mounts twice
    return () => void (alive.current = false);
  }, []);
  const loaded = (r: ImportDTO) => {
    setJob(r);
    setId(r.id);
    setItems(r.items.map((q) => ({ ...q, grade: q.grade || meta.grade, lesson: q.lesson || meta.lesson, inc: complete({ ...q, inc: true } as Item) })));
    setStep('key');
  };
  const poll = async (r: ImportDTO) => {
    let cur = r;
    while (alive.current && cur.status === 'processing') {
      await new Promise((ok) => setTimeout(ok, 1500));
      try {
        cur = await get<ImportDTO>('/pdf-imports/' + cur.id);
      } catch {
        continue; // keep polling through a network blip
      }
      if (alive.current) setJob(cur);
    }
    if (!alive.current) return;
    if (cur.status === 'extracted') {
      if (!cur.items.length) {
        setStep('up');
        return setErr('سؤالی در این صفحه‌ها پیدا نشد. صفحه‌ها رو چک کن یا خروجی OCR رو در تست زنده‌ی تنظیمات ببین.');
      }
      loaded(cur);
    } else {
      setStep('up');
      setErr(cur.error ?? 'خوندن PDF انجام نشد.');
    }
  };
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) return setErr('فقط فایل PDF قبول می‌شه.');
    if (f.size > 20 * 1048576) return setErr('حجم فایل بیشتر از ۲۰ مگابایته.');
    setErr(null);
    setFile(f.name);
    setStep('work');
    try {
      const r = await upload<ImportDTO>('/pdf-imports', f, { pages, grade: meta.grade, lesson: meta.lesson });
      setJob(r);
      if (r.status === 'processing') await poll(r);
      else loaded(r);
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
      const r = await upload<{ file: string; matched: number; missing: number; errors: ImportRowError[]; keys: Record<number, { k: number; exp: string }> }>(`/pdf-imports/${id}/key`, f);
      setItems((xs) => xs.map((q) => (r.keys[q.num] ? { ...q, answer: r.keys[q.num]!.k, explanation: r.keys[q.num]!.exp } : q)));
      setKr(r);
      setErr(null);
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : 'فایل کلید خونده نشد.');
    }
  };
  const inc = items.filter((x) => x.inc);
  const noKey = inc.filter((x) => x.answer == null).length;
  const broken = inc.filter((x) => !complete(x)).length;
  const pageImg = (p: number) => fileUrl(job?.pages.find((x) => x.page === p)?.imageUrl);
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
  const commit = async () => {
    if (!inc.length || id == null) return;
    if (broken) return toast(fa(broken) + ' سؤال انتخاب‌شده متن یا چهار گزینه‌ی کامل نداره؛ ویرایشش کن یا از انتخاب درش بیار');
    if (noKey) return toast('برای همه‌ی سؤال‌های انتخاب‌شده پاسخ صحیح رو مشخص کن');
    try {
      const r = await post<{ created: number }>(`/pdf-imports/${id}/commit`, {
        source: meta.src || null,
        year: meta.year || null,
        difficulty: meta.diff || null,
        items: inc.map(({ grade, lesson, text, statements, options, cols, answer, explanation, figure }) => ({ grade, lesson, text, statements: statements.map((x) => x.trim()).filter(Boolean), options, cols, answer, explanation, figure })),
      });
      toast(fa(r.created) + ' سؤال از PDF به بانک اضافه شد');
      onDone();
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : 'یه مشکلی پیش اومد.');
    }
  };
  const upd = (i: number, o: Partial<Item>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...o } : x)));
  const order = { up: 0, work: 0, key: 1, review: 2 }[step];
  const steps = ['بارگذاری سؤال‌ها', 'کلید و پاسخ تشریحی', 'تأیید نهایی'];
  const rules = [
    ['label', 'برچسب درس و پایه', 'بالای هر سؤال، مثل «زیست ۲ یازدهم». مقطع و درس از همین خونده می‌شه.'],
    ['format_list_numbered', 'شماره و چهار گزینه', 'هر سؤال شماره داره و گزینه‌ها با ۱) تا ۴) شروع می‌شن.'],
    ['checklist', 'گزاره‌ها', 'گزاره‌های الف) تا د) جدا تشخیص داده و به‌صورت فهرست نمایش داده می‌شن.'],
    ['image', 'شکل و نمودار', 'شکل کنار یا زیر متن سؤال جدا می‌شه و در اپ زیر متن سؤال میاد.'],
  ];
  return (
    <Dialog title="ورود سؤال از PDF" width={820} onClose={onClose}>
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
          <div style={{ fontSize: 13, color: '#6E5F6F', lineHeight: 1.9 }}>سؤال‌ها از روی فایل PDF خونده می‌شن و همون ساختار در اپ نمایش داده می‌شه: برچسب درس و پایه، متن سؤال، گزاره‌ها، شکل و چهار گزینه. قبل از ورود به بانک، همه رو بررسی می‌کنی و پاسخ صحیح رو مشخص می‌کنی.</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 10 }}>
            {rules.map(([i, t, d]) => (
              <div key={t} style={{ display: 'flex', gap: 10, padding: '12px 14px', borderRadius: 14, background: '#FAF6F9' }}>
                <Icon name={i!} size={20} color="#C23174" style={{ flex: 'none' }} />
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>{t}</div>
                  <div style={{ fontSize: 12, color: '#6E5F6F', lineHeight: 1.8, marginTop: 2 }}>{d}</div>
                </div>
              </div>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Labeled text="مقطع پیش‌فرض (اگه برچسب سؤال پیدا نشد)"><select value={meta.grade} onChange={(e) => setMeta({ ...meta, grade: e.target.value })} style={sel}>{GRADES.map((g) => <option key={g}>{g}</option>)}</select></Labeled>
            <Labeled text="درس پیش‌فرض"><select value={meta.lesson} onChange={(e) => setMeta({ ...meta, lesson: e.target.value })} style={sel}>{lessons.map((l) => <option key={l}>{l}</option>)}</select></Labeled>
          </div>
          <Labeled text="صفحه‌ها (اختیاری؛ مثل ۲۱، ۳۱ یا ۴۰-۴۵ · خالی = همه‌ی صفحه‌ها)">
            <input value={pages} onChange={(e) => setPages(e.target.value)} placeholder="۲۱، ۳۱" style={input} />
          </Labeled>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '12px 14px', borderRadius: 14, background: '#FAF6F9' }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>مشخصات تکمیلی</div>
            <div style={{ fontSize: 12, color: '#6E5F6F', lineHeight: 1.8 }}>روی همه‌ی سؤال‌های این فایل ثبت می‌شه و بعداً برای هر سؤال قابل تغییره. اگه خالی بمونه، سؤال «نامشخص» ثبت می‌شه.</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 10 }}>
              <Labeled text="منبع سؤال (اختیاری)"><select value={meta.src} onChange={(e) => setMeta({ ...meta, src: e.target.value })} style={sel}><option value="">— انتخاب نشده —</option>{QUESTION_SOURCES.map((v) => <option key={v}>{v}</option>)}</select></Labeled>
              <Labeled text="سال طراحی (اختیاری)"><select value={meta.year} onChange={(e) => setMeta({ ...meta, year: e.target.value })} style={sel}><option value="">— انتخاب نشده —</option>{YEARS.map((v) => <option key={v} value={v}>{fa(v)}</option>)}</select></Labeled>
              <Labeled text="سطح دشواری (اختیاری)"><select value={meta.diff} onChange={(e) => setMeta({ ...meta, diff: e.target.value })} style={sel}><option value="">— نامشخص —</option>{DIFFICULTIES.map((v) => <option key={v}>{v}</option>)}</select></Labeled>
            </div>
          </div>
          <label style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, padding: 26, borderRadius: 16, border: '1.5px dashed rgba(42,31,45,.18)', cursor: 'pointer', color: '#6E5F6F', textAlign: 'center' }}>
            <Icon name="upload_file" size={30} color="#C23174" />
            <div style={{ fontSize: 14, fontWeight: 700, color: '#2A1F2D' }}>انتخاب فایل PDF</div>
            <div style={{ fontSize: 12 }}>حداکثر ۲۰ مگابایت · تا ۶۰ صفحه · PDF متنی یا اسکن‌شده</div>
            <input type="file" accept="application/pdf,.pdf" onChange={onFile} style={{ display: 'none' }} />
          </label>
          {err ? <div style={{ fontSize: 13, color: '#9A2E48', lineHeight: 1.8 }}>{err}</div> : null}
        </div>
      ) : null}

      {step === 'work' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center', padding: '36px 0' }}>
          <Icon name="picture_as_pdf" size={40} color="#C23174" />
          <div style={{ fontSize: 14.5, fontWeight: 700 }}>{file}</div>
          <div style={{ width: 280, height: 6, borderRadius: 3, background: 'rgba(42,31,45,.06)', overflow: 'hidden' }}>
            {job?.progress ? (
              <div style={{ height: '100%', width: Math.max(4, (job.progress.done / Math.max(1, job.progress.total)) * 100) + '%', background: '#C23174', borderRadius: 3, transition: 'width .4s ease' }} />
            ) : (
              <div style={{ height: '100%', width: '60%', background: '#C23174', borderRadius: 3, animation: 'adFade 1s ease infinite alternate' }} />
            )}
          </div>
          <div style={{ fontSize: 12.5, color: '#6E5F6F' }}>
            {job?.progress ? `خوندن صفحه‌ها با OCR: ${fa(job.progress.done)} از ${fa(job.progress.total)}${job.progress.failed ? ' · ' + fa(job.progress.failed) + ' خطا' : ''}` : 'تشخیص سؤال‌ها و گزینه‌ها…'}
          </div>
          {job?.pages.some((p) => p.error) ? (
            <div style={{ fontSize: 12, color: '#9A2E48', maxWidth: 520, lineHeight: 1.8, textAlign: 'center' }}>
              {job.pages.filter((p) => p.error).slice(0, 3).map((p) => <div key={p.page}>صفحه‌ی {fa(p.page)}: {p.error}</div>)}
            </div>
          ) : null}
          {job?.progress ? <div style={{ fontSize: 12, color: '#857685' }}>می‌تونی این پنجره رو باز بذاری؛ هر صفحه چند ثانیه طول می‌کشه.</div> : null}
        </div>
      ) : null}

      {step === 'key' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 14, background: 'rgba(187,231,225,.35)' }}>
            <Icon name="check_circle" size={20} color="#2E8478" />
            <span style={{ fontSize: 13.5, fontWeight: 700, color: '#1F6157', flex: 1 }}>{fa(items.length)} سؤال از PDF استخراج شد</span>
            <span style={{ fontSize: 12, color: '#226A60', direction: 'ltr' }}>{file}</span>
          </div>
          {job?.error ? <div style={{ fontSize: 12.5, color: '#8A5A10', padding: '8px 12px', borderRadius: 10, background: 'rgba(255,159,10,.1)' }}>{job.error}</div> : null}
          <div style={{ fontSize: 13, color: '#6E5F6F', lineHeight: 1.9 }}>کلید و پاسخ تشریحی این مجموعه رو با یه فایل اکسل بفرست. سیستم هر ردیف رو با شماره‌ی سؤال در PDF تطبیق می‌ده.</div>
          <GuideTable rows={[['شماره سؤال', 'اجباری', '۱', 'همون شماره‌ی سؤال در PDF'], ['پاسخ', 'اجباری', 'ب', 'الف، ب، ج یا د (۱ تا ۴ هم قبول می‌شه)'], ['پاسخ تشریحی', 'اختیاری', '…', 'بعد از آزمون در مرور پاسخ‌ها نمایش داده می‌شه']]} />
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <button onClick={() => download('mamanpapli-answer-key-sample.csv', KEY_SAMPLE)} style={btnGhost}><Icon name="download" size={18} />دانلود فایل نمونه</button>
            <label style={btnPrimary}><Icon name="upload_file" size={18} />انتخاب فایل کلید<input type="file" accept=".xlsx,.csv" onChange={onKey} style={{ display: 'none' }} /></label>
            <span style={{ fontSize: 12.5, color: '#6E5F6F', direction: 'ltr' }}>{kr?.file}</span>
          </div>
          {kr ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '12px 14px', borderRadius: 14, background: '#FAF6F9' }}>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13.5 }}>
                <span style={{ color: '#1F6157', fontWeight: 700 }}>{fa(kr.matched)} پاسخ تطبیق داده شد</span>
                {kr.missing ? <span style={{ color: '#8A5A10', fontWeight: 700 }}>{fa(kr.missing)} سؤال بدون پاسخ</span> : null}
                {kr.errors.length ? <span style={{ color: '#9A2E48', fontWeight: 700 }}>{fa(kr.errors.length)} ردیف خطا</span> : null}
              </div>
              {kr.errors.slice(0, 5).map((e, i) => (
                <div key={i} style={{ fontSize: 12.5, display: 'flex', gap: 8 }}>
                  <span style={{ color: '#857685', whiteSpace: 'nowrap' }}>ردیف {fa(e.row)}</span>
                  <span>{e.message}</span>
                </div>
              ))}
            </div>
          ) : null}
          {err ? <div style={{ fontSize: 13, color: '#9A2E48' }}>{err}</div> : null}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button onClick={() => (setStep('review'), setErr(null))} style={btnGhost}>بدون کلید، دستی وارد می‌کنم</button>
            <button onClick={() => (kr ? (setStep('review'), setErr(null)) : setErr('اول فایل کلید رو بارگذاری کن، یا دستی ادامه بده.'))} style={{ ...btnPrimary, opacity: kr ? 1 : 0.45 }}>ادامه به تأیید نهایی</button>
          </div>
        </div>
      ) : null}

      {step === 'review' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 14px', borderRadius: 14, background: '#FAF6F9' }}>
            <span style={{ fontSize: 13.5, fontWeight: 700, flex: 1 }}>{fa(items.length)} سؤال پیدا شد · {fa(inc.length)} انتخاب‌شده</span>
            <span style={{ fontSize: 12.5, color: broken || noKey ? '#8A5A10' : '#1F6157' }}>{broken ? fa(broken) + ' سؤال ناقص · ' : ''}{noKey ? fa(noKey) + ' سؤال پاسخ صحیح نداره' : broken ? '' : 'همه آماده‌ی ورود'}</span>
          </div>
          {items.map((q, i) => {
            const flags = [
              ['برچسب: ' + sourceChip(q.lesson, q.grade), 'rgba(42,31,45,.05)', '#4E4250'],
              ...(q.figure ? [['شکل جدا شد', 'rgba(187,231,225,.5)', '#1F6157']] : []),
              ...(q.statements.length ? [['گزاره‌ای', 'rgba(218,191,234,.4)', '#5B3D8A']] : []),
              ...(q.options.some(Array.isArray) ? [['گزینه‌ی کسری', 'rgba(218,191,234,.4)', '#5B3D8A']] : []),
              ...(q.answer == null ? [['پاسخ صحیح در فایل نبود', 'rgba(255,159,10,.14)', '#8A5A10']] : []),
              ...q.warnings.map((w) => [w, 'rgba(154,46,72,.1)', '#9A2E48']),
            ];
            return (
              <div key={q.num} style={{ display: 'flex', gap: 16, alignItems: 'flex-start', padding: 14, borderRadius: 16, boxShadow: `inset 0 0 0 1px ${q.inc ? (q.answer == null ? 'rgba(255,159,10,.45)' : 'rgba(42,31,45,.08)') : 'rgba(42,31,45,.06)'}`, opacity: q.inc ? 1 : 0.5, flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 280, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <button onClick={() => upd(i, { inc: !q.inc })} style={{ flex: 'none', width: 22, height: 22, borderRadius: 6, border: 0, background: q.inc ? '#C23174' : '#fff', boxShadow: `inset 0 0 0 1.5px ${q.inc ? '#C23174' : 'rgba(42,31,45,.25)'}`, color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}><Icon name="check" size={15} /></button>
                    <span style={{ fontSize: 13, fontWeight: 700 }}>سؤال {fa(q.num)}</span>
                    {pageImg(q.page) ? (
                      <a href={pageImg(q.page)!} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: '#C23174' }}>صفحه‌ی {fa(q.page)}</a>
                    ) : (
                      <span style={{ fontSize: 12, color: '#857685' }}>صفحه‌ی {fa(q.page)}</span>
                    )}
                    <button onClick={() => setEdit(edit === i ? null : i)} style={{ ...linkBtn, height: 24, fontSize: 12.5 }}><Icon name="edit" size={15} />{edit === i ? 'بستن ویرایش' : 'ویرایش'}</button>
                    {flags.map(([t, bg, fg]) => <span key={t} style={{ fontSize: 11, padding: '2px 8px', borderRadius: 7, background: bg, color: fg }}>{t}</span>)}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <select value={q.grade} onChange={(e) => upd(i, { grade: e.target.value })} style={{ ...sel, height: 34, fontSize: 13 }}>{GRADES.map((g) => <option key={g}>{g}</option>)}</select>
                    <select value={q.lesson} onChange={(e) => upd(i, { lesson: e.target.value })} style={{ ...sel, height: 34, fontSize: 13 }}>{lessons.map((l) => <option key={l}>{l}</option>)}</select>
                  </div>
                  {edit === i ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <Labeled text="متن سؤال"><textarea value={q.text} onChange={(e) => upd(i, { text: e.target.value })} style={area} /></Labeled>
                      <Labeled text="گزاره‌ها (هر خط یکی؛ خالی = ندارد)"><textarea value={q.statements.join('\n')} onChange={(e) => upd(i, { statements: e.target.value.split('\n') })} style={{ ...area, minHeight: 44 }} /></Labeled>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                        {[0, 1, 2, 3].map((j) => (
                          <input key={j} value={q.options[j] != null ? optText(q.options[j]!) : ''} placeholder={'گزینه‌ی ' + OPTION_LABELS[j]} onChange={(e) => upd(i, { options: [0, 1, 2, 3].map((k) => (k === j ? e.target.value : q.options[k] != null ? optText(q.options[k]!) : '')) })} style={{ ...input, height: 34, fontSize: 13 }} />
                        ))}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12.5 }}>
                        <span style={{ color: '#6E5F6F' }}>شکل:</span>
                        <label style={{ ...linkBtn, height: 26 }}><Icon name="add_photo_alternate" size={16} />{q.figure ? 'جایگزینی' : 'افزودن'}<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => onFigure(i, e)} style={{ display: 'none' }} /></label>
                        {q.figure ? <button onClick={() => upd(i, { figure: null, figureUrl: null })} style={{ ...linkBtn, height: 26, color: '#9A2E48' }}>حذف شکل</button> : null}
                        <span style={{ color: '#857685' }}>کسر رو مثل ۲/۲۰ بنویس.</span>
                      </div>
                    </div>
                  ) : null}
                  {q.explanation ? (
                    <div style={{ display: 'flex', gap: 8, padding: '9px 11px', borderRadius: 12, background: 'rgba(218,191,234,.25)', fontSize: 12.5, lineHeight: 1.85 }}>
                      <Icon name="lightbulb" size={17} color="#7B52B0" style={{ flex: 'none' }} />
                      <span><b style={{ color: '#5B3D8A' }}>پاسخ تشریحی: </b>{q.explanation}</span>
                    </div>
                  ) : null}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12.5, color: '#6E5F6F' }}>پاسخ صحیح</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {OPTION_LABELS.map((n, j) => (
                        <button key={n} onClick={() => upd(i, { answer: j })} style={{ width: 32, height: 32, borderRadius: '50%', border: 0, background: q.answer === j ? '#2E8478' : 'rgba(42,31,45,.06)', color: q.answer === j ? '#fff' : '#6E5F6F', fontWeight: 700, cursor: 'pointer' }}>{n}</button>
                      ))}
                    </div>
                  </div>
                </div>
                <div style={{ flex: 'none', transform: 'scale(.86)', transformOrigin: 'top left', marginBottom: -40 }}>
                  <QPreview mark q={{ ...q, statements: q.statements.filter((x) => x.trim()), figureUrl: fileUrl(q.figureUrl) }} />
                </div>
              </div>
            );
          })}
          {err ? <div style={{ fontSize: 13, color: '#9A2E48' }}>{err}</div> : null}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button onClick={onClose} style={btnGhost}>انصراف</button>
            <button onClick={commit} style={{ ...btnPrimary, opacity: inc.length && !noKey && !broken ? 1 : 0.45 }}>{inc.length ? 'افزودن ' + fa(inc.length) + ' سؤال به بانک' : 'سؤالی انتخاب نشده'}</button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
