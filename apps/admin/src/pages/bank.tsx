// «بانک سؤال»: questions (+ phone preview, add, Excel/PDF import), structure, time/points/weights.
import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  COMBO_GRADE,
  DIFFICULTIES,
  GRADES,
  OPTION_LABELS,
  STATEMENT_LABELS,
  UNKNOWN_DIFFICULTY,
  en,
  fa,
  fmtDate,
  j2g,
  mmss,
  optionColumns,
  parseOption,
  rebalanceWeights,
  sourceChip,
  stemParts,
  textBlocks,
  plainText,
  fitFontSize,
  type AdminQuestionDTO,
  type Taxonomy,
  type ImportRowError,
  type OptionValue,
} from '@mp/shared';
import { useAdmin } from '../app';
import { ApiError, fileUrl, get, post, put, upload } from '../api';
import { DateFilter, Dialog, Empty, FilterRow, Icon, Labeled, MultiFilter, Seg, btnGhost, btnPrimary, card, input, linkBtn, type DateVal, useMobile } from '../ui';
import { RichArea, TokenField } from '../formula';
import { RichDoc } from '../doc';
import { MetaPanel, SourcePicker, YearsPicker, type QuestionMeta } from '../meta';

const PdfModal = lazy(() => import('./pdf').then((m) => ({ default: m.PdfModal })));

const wrap: React.CSSProperties = { maxWidth: 1080, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20, animation: 'adIn .25s ease' };
const sel: React.CSSProperties = { ...input, appearance: 'auto' };

export interface StructData { lessons: string[]; lessonFields: Record<string, string[]>; taxonomy: Taxonomy; tree: StructNode[]; meta: QuestionMeta }
export interface StructNode { grade: string; lesson: string; questions: number; chapters: { id: number; name: string; questions: number; topics: { id: number; name: string; questions: number }[] }[] }

/** Phone preview of a question as the student app renders it. */
/** Text with pictures cut from a PDF ([[img:…]] tokens), as the app shows them. */
export function RichText({ text, scale = 0.8 }: { text: string; scale?: number }) {
  return (
    <>
      {textBlocks(text).map((b, i) =>
        b.k === 'img' ? (
          <img key={i} src={fileUrl('/uploads/' + b.path) ?? ''} alt="فرمول" style={b.h > 90 ? { width: b.w * scale, maxWidth: '100%', height: 'auto', display: 'block', margin: '2px 0' } : { width: b.w * scale, maxWidth: '100%', height: 'auto', display: 'inline-block', verticalAlign: 'middle', margin: '0 2px', mixBlendMode: 'multiply' }} />
        ) : (
          <span key={i} style={{ whiteSpace: 'pre-line', unicodeBidi: 'isolate', direction: /[\u0600-\u06FF]/.test(b.t.replace(/[۰-۹٫،]/g, '')) ? 'rtl' : 'ltr' }}>
            {stemParts(b.t).map((p, j) => (p.ltr ? <span key={j} style={{ direction: 'ltr', unicodeBidi: 'isolate' }}>{p.t}</span> : p.t))}
          </span>
        ),
      )}
    </>
  );
}
export function RichStem({ text }: { text: string }) {
  return (
    <>
      {textBlocks(text).map((b, i) =>
        b.k === 'img' ? (
          <img key={i} src={fileUrl('/uploads/' + b.path) ?? ''} alt="فرمول" style={b.h > 90 ? { width: b.w * 0.85, maxWidth: '100%', height: 'auto', display: 'block', margin: '4px 0' } : { width: b.w * 0.85, maxWidth: '100%', height: 'auto', display: 'inline-block', verticalAlign: 'middle', margin: '0 2px', mixBlendMode: 'multiply' }} />
        ) : (
          <span key={i} style={{ whiteSpace: 'pre-line' }}>
            {stemParts(b.t).map((p, j) => (
              <span key={j} style={p.em ? { textDecoration: 'underline', textUnderlineOffset: 5, fontWeight: 800 } : p.ltr ? { direction: 'ltr', unicodeBidi: 'isolate', whiteSpace: 'nowrap', display: 'inline-block' } : undefined}>{p.t}</span>
            ))}
          </span>
        ),
      )}
    </>
  );
}

export function QPreview({ q, mark }: { q: { grade: string; lesson: string; text: string; statements: string[]; options: OptionValue[]; cols?: number | null; figureUrl?: string | null; answer?: number | null; kind?: string; answerText?: string | null; explanation?: string | null; seconds?: number | null }; mark?: boolean }) {
  // the app always stacks options one under another
  const cols = 1;
  void optionColumns;
  return (
    <div style={{ flex: 'none', width: 300, borderRadius: 30, background: 'linear-gradient(160deg,#FDEFF5,#F3ECFA 60%,#EAF6F3)', padding: '16px 14px', boxShadow: 'inset 0 0 0 1px rgba(42,31,45,.06)' }}>
      <div style={{ fontSize: 11, color: '#857685', textAlign: 'center', marginBottom: 10 }}>پیش‌نمایش در اپ</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 11.5, fontWeight: 700, color: '#4E4250', background: 'rgba(255,255,255,.8)', padding: '4px 10px', borderRadius: 9 }}>{sourceChip(q.lesson, q.grade)}</span>
      </div>
      <div style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.95, marginTop: 10, textWrap: 'pretty' } as React.CSSProperties}>
        <RichStem text={q.text} />
      </div>
      {q.statements.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6, padding: '9px 11px', borderRadius: 13, background: 'rgba(255,255,255,.65)' }}>
          {q.statements.map((t, i) => (
            <div key={i} style={{ display: 'flex', gap: 6, fontSize: 12, lineHeight: 1.8 }}>
              <b style={{ color: '#7B52B0' }}>{STATEMENT_LABELS[i]})</b>
              <span style={{ minWidth: 0 }}><RichStem text={t} /></span>
            </div>
          ))}
        </div>
      ) : null}
      {q.figureUrl ? (
        <div style={{ marginTop: 8, borderRadius: 14, background: '#fff', padding: 8, display: 'flex', justifyContent: 'center' }}>
          <div role="img" aria-label="شکل سؤال" style={{ width: '100%', height: 120, background: `center / contain no-repeat url(${q.figureUrl})` }} />
        </div>
      ) : null}
      {q.kind !== 'desc' && q.explanation?.trim() ? (
        <div style={{ marginTop: 10, fontSize: 12, lineHeight: 1.9, background: 'rgba(218,191,234,.35)', borderRadius: 12, padding: '8px 10px' }}><b style={{ color: '#5B3D8A' }}>توضیح: </b><RichDoc text={q.explanation} size={12} scale={0.7} /></div>
      ) : null}
      {q.kind === 'desc' ? (
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 11.5, color: '#6E5F6F', background: 'rgba(255,255,255,.75)', borderRadius: 12, padding: '7px 10px' }}>تشریحی · زمان حل {q.seconds ? fa(Math.round(q.seconds / 60)) + ' دقیقه' : '—'}</div>
          <div style={{ fontSize: 12, lineHeight: 1.9, background: 'rgba(187,231,225,.55)', borderRadius: 12, padding: '8px 10px' }}><b style={{ color: '#1F6157' }}>پاسخ: </b>{q.answerText ? <RichDoc text={q.answerText} size={12} scale={0.7} /> : '—'}</div>
          <div style={{ display: 'flex', gap: 6 }}>
            <span style={{ flex: 1, textAlign: 'center', fontSize: 11.5, fontWeight: 700, color: '#1F6157', background: 'rgba(187,231,225,.4)', borderRadius: 11, padding: '7px 0' }}>درست حل کردم</span>
            <span style={{ flex: 1, textAlign: 'center', fontSize: 11.5, fontWeight: 700, color: '#9A2E48', background: 'rgba(242,160,180,.22)', borderRadius: 11, padding: '7px 0' }}>غلط حل کردم</span>
          </div>
        </div>
      ) : null}
      <div style={{ display: q.kind === 'desc' ? 'none' : 'grid', gridTemplateColumns: cols === 1 ? 'minmax(0,1fr)' : `repeat(${cols},minmax(0,1fr))`, gap: 6, marginTop: 10 }}>
        {q.options.map((o, j) => {
          const k = mark && j === q.answer;
          const p = parseOption(o);
          return (
            <div key={j} style={{ display: 'flex', alignItems: 'center', gap: 7, minHeight: 38, padding: '6px 8px', borderRadius: 13, background: k ? 'rgba(187,231,225,.6)' : 'rgba(255,255,255,.75)', boxShadow: '0 2px 8px rgba(110,60,100,.05)' }}>
              <span style={{ flex: 'none', width: 22, height: 22, borderRadius: '50%', background: k ? '#2E8478' : 'rgba(42,31,45,.06)', color: k ? '#fff' : '#6E5F6F', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700 }}>{OPTION_LABELS[j]}</span>
              {p.frac ? (
                <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1.2, fontSize: 12.5, fontWeight: 600 }}>
                  <span>{p.num}</span>
                  <span style={{ alignSelf: 'stretch', height: 1.2, background: '#2A1F2D' }} />
                  <span>{p.den}</span>
                </span>
              ) : (
                <span style={{ fontSize: fitFontSize(p.text, 214, 13.5, 11.5), lineHeight: 1.6, color: '#2A1F2D', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, flex: 1, minWidth: 0 }}><RichText text={p.text} scale={fitFontSize(p.text, 214, 13.5, 11.5) / 16} /></span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Bank() {
  const { setTitle, acc } = useAdmin();
  const [tab, setTab] = useState<'q' | 'a' | 's' | 't'>('q');
  const [struct, setStruct] = useState<StructData | null>(null);
  const loadStruct = useCallback(() => get<StructData>('/structure').then(setStruct), []);
  useEffect(() => void loadStruct(), [loadStruct]);
  const canBank = acc('bank') === 'full';
  useEffect(() => {
    if (struct) setTitle('بانک سؤال', fa(struct.tree.reduce((a, n) => a + n.questions, 0)) + ' سؤال');
  }, [struct, setTitle]);
  if (!struct) return null;
  return (
    <div style={wrap}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Seg items={[['q', 'سؤال‌ها'], ['a', 'بایگانی'], ['s', 'ساختار تحصیلی'], ['t', 'زمان، امتیاز و وزن']]} value={tab} onChange={setTab} />
      </div>
      {acc('bank') === 'view' ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderRadius: 12, background: 'rgba(254,236,200,.7)', color: '#7A520D', fontSize: 13 }}>
          <Icon name="visibility" size={18} />
          دسترسی محدود · فقط مشاهده. برای تغییر، Owner باید دسترسی کامل بده.
        </div>
      ) : null}
      {tab === 'q' || tab === 'a' ? <Questions key={tab} struct={struct} canBank={canBank} archived={tab === 'a'} onChanged={loadStruct} /> : null}
      {tab === 's' ? <Structure struct={struct} canBank={canBank} onChanged={loadStruct} /> : null}
      {tab === 't' ? <Scoring canBank={canBank} lessons={struct.lessons} /> : null}
    </div>
  );
}

function Questions({ struct, canBank, archived, onChanged }: { struct: StructData; canBank: boolean; archived: boolean; onChanged: () => void }) {
  const mobile = useMobile();
  const { toast, fail, param } = useAdmin();
  const [f, setF] = useState({ d: 'all' as DateVal, k: 'all' as 'all' | 'mcq' | 'desc', g: [] as string[], l: [] as string[], c: [] as string[], s: [] as string[], y: [] as string[], df: [] as string[] });
  const linkedId = param && /^\d+$/.test(param) ? param : '';
  const [questionId, setQuestionId] = useState(linkedId);
  const digits = questionId.replace(/^#\s*/, '').replace(/[۰-۹٠-٩]/g, d => String(d.charCodeAt(0) & 15));
  const invalidId = !!questionId && (!/^\d+$/.test(digits) || !Number.isSafeInteger(Number(digits)) || Number(digits) < 1);
  const [order, setOrder] = useState('desc');
  const [q, setQ] = useState('');
  const requestId = useRef(0);
  const [more, setMore] = useState(false);
  const [data, setData] = useState<{ total: number; items: AdminQuestionDTO[]; chapters: string[]; sources?: string[] } | null>(null);
  const [open, setOpen] = useState<number | null>(Number(linkedId) || null);
  const [modal, setModal] = useState<null | 'add' | 'xl' | 'pdf' | 'desc'>(null);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [confirm, setConfirm] = useState<number | null>(null);
  const [editQ, setEditQ] = useState<AdminQuestionDTO | null>(null);
  const [metaEdit, setMetaEdit] = useState<null | { all: boolean; n: number; ids: number[] }>(null);
  const filterParams = useCallback(() => {
    const p = new URLSearchParams();
    p.set('archive', archived ? 'archived' : 'active');
    const add = (k: string, v: string[]) => v.length && p.set(k, v.join(','));
    add('grade', f.g);
    add('lesson', f.l);
    add('chapter', f.c);
    add('src', f.s);
    add('year', f.y);
    add('diff', f.df);
    if (f.k !== 'all') p.set('kind', f.k);
    if (typeof f.d === 'string' && f.d !== 'all') p.set('days', f.d);
    if (typeof f.d === 'object') {
      p.set('from', j2g(f.d.from.y, f.d.from.m, f.d.from.d).toISOString());
      p.set('to', new Date(j2g(f.d.to.y, f.d.to.m, f.d.to.d).getTime() + 864e5).toISOString());
    }
    if (questionId) p.set('questionId', questionId);
    if (q) p.set('q', q);
    return p;
  }, [f, q, questionId, archived]);
  const load = useCallback((offset = 0) => {
    const current = ++requestId.current;
    setMore(true);
    const p = filterParams();
    p.set('order', order);
    p.set('limit', offset ? '20' : '15');
    p.set('offset', String(offset));
    get<{ total: number; items: AdminQuestionDTO[]; chapters: string[]; sources?: string[] }>('/questions?' + p.toString()).then(next => {
      if (current !== requestId.current) return;
      setData(old => offset && old ? {...next, items:[...old.items,...next.items.filter(x=>!old.items.some(y=>y.id===x.id))]} : next);
    }).catch(fail).finally(()=>{ if(current === requestId.current) setMore(false); });
  }, [filterParams, fail, order]);
  useEffect(() => setSel(new Set()), [f, q, questionId]);
  const doArchive = async () => {
    if (confirm === null) return;
    try {
      await post('/questions/' + confirm + (archived ? '/restore' : '/archive'), {});
      toast(archived ? 'سؤال به بانک فعال برگشت.' : 'سؤال به بایگانی منتقل شد.');
      setConfirm(null);
      setSel(new Set());
      setOpen(null);
      load();
      onChanged();
    } catch (x) {
      fail(x);
    }
  };
  useEffect(() => {
    ++requestId.current;
    setData(null);
    if (invalidId) { setMore(false); return; }
    const t = setTimeout(() => load(), q || questionId ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q, questionId, invalidId]);
  const items = data?.items ?? [];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="mfull" style={{ position: 'relative', width: 220 }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجو در متن سؤال" style={{ ...input, height: 32, borderRadius: 14, paddingRight: 34, fontSize: 13 }} />
          <span style={{ position: 'absolute', right: 10, top: 7 }}><Icon name="search" size={18} color="#857685" /></span>
        </div>
        <input type="search" inputMode="numeric" aria-label="جست‌وجو با شناسهٔ سؤال" placeholder="شناسهٔ سؤال" value={questionId}
          onChange={e => setQuestionId(e.target.value.trim())}
          style={{ ...input, width: 140, height: 32, borderRadius: 14, fontSize: 13 }} />
        {invalidId && <span role="alert" style={{ color: '#922052', fontSize: 13 }}>شناسه را به‌صورت عدد مثبت وارد کنید.</span>}
        <select aria-label="ترتیب شناسه‌ها" value={order} onChange={e => setOrder(e.target.value)}
          style={{ ...input, width: 158, height: 32, padding: '0 10px', borderRadius: 14, fontSize: 13 }}>
          <option value="desc">از آخرین شناسه</option>
          <option value="asc">از اولین شناسه</option>
        </select>
        <Seg items={[['all', 'همه'], ['mcq', 'تستی'], ['desc', 'تشریحی']]} value={f.k} onChange={(k) => setF({ ...f, k })} />
        <FilterRow>
          <DateFilter value={f.d} onChange={(d) => setF({ ...f, d })} onError={toast} />
          <MultiFilter label="مقطع" options={[...GRADES]} value={f.g} onChange={(g) => setF({ ...f, g })} />
          <MultiFilter label="درس" options={struct.lessons} value={f.l} onChange={(l) => setF({ ...f, l })} />
          <MultiFilter label="فصل" options={data?.chapters ?? []} value={f.c} onChange={(c) => setF({ ...f, c })} />
          <MultiFilter label="منبع" options={[...new Set([...struct.meta.sources, ...(data?.sources ?? [])])]} value={f.s} onChange={(s) => setF({ ...f, s })} />
          <MultiFilter label="سال" options={struct.meta.years} value={f.y} onChange={(y) => setF({ ...f, y })} labelOf={fa} />
          <MultiFilter label="دشواری" options={[...DIFFICULTIES, UNKNOWN_DIFFICULTY]} value={f.df} onChange={(df) => setF({ ...f, df })} />
        </FilterRow>
        <div style={{ flex: 1 }} />
        {canBank && !archived ? (
          <div data-cols2 className="mfull" style={{ display: 'flex', gap: 8, ...(mobile ? { display: 'grid', order: -1 } : {}) }}>
            <button onClick={() => setModal('pdf')} style={btnGhost}><Icon name="picture_as_pdf" size={18} />ورود از PDF</button>
            <button onClick={() => setModal('xl')} style={btnGhost}><Icon name="upload_file" size={18} />ورود از اکسل</button>
            <button onClick={() => setModal('desc')} style={btnGhost}><Icon name="edit_note" size={18} />سؤال تشریحی</button>
            <button onClick={() => setModal('add')} style={btnPrimary}><Icon name="add" size={19} />سؤال جدید</button>
          </div>
        ) : null}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 13, color: '#6E5F6F' }}>
        {canBank && !archived && items.length ? (
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input type="checkbox" checked={items.every((x) => sel.has(x.id))} onChange={(e) => setSel(e.target.checked ? new Set([...sel, ...items.map((x) => x.id)]) : new Set([...sel].filter((id) => !items.some((x) => x.id === id))))} />
            انتخاب همه‌ی سؤال‌های نمایش‌داده‌شده
          </label>
        ) : null}
        <span>{fa(data?.total ?? 0)} سؤال</span>
        <div style={{ flex: 1 }} />
        {canBank && !archived && sel.size ? (
          <button onClick={() => setMetaEdit({ all: false, n: sel.size, ids: [...sel] })} style={{ ...btnGhost, height: 32 }}><Icon name="edit" size={17} />تغییر منبع و سال {fa(sel.size)} سؤال</button>
        ) : null}
        {canBank && !archived && !sel.size && data?.total ? (
          <button onClick={() => setMetaEdit({ all: true, n: data.total, ids: [] })} style={linkBtn}><Icon name="edit" size={16} />تغییر منبع و سال همه‌ی {fa(data.total)} سؤالِ این فیلتر</button>
        ) : null}
      </div>
      <div style={{ ...card, overflow: 'hidden' }}>
        {items.map((x) => {
          const isOpen = open === x.id;
          const fig = fileUrl(x.figureUrl);
          return (
            <div key={x.id} style={{ borderBottom: '1px solid rgba(42,31,45,.07)', position: 'relative' }}>
              {canBank && !archived ? (
                <input
                  type="checkbox"
                  aria-label={'انتخاب سؤال ' + x.id}
                  checked={sel.has(x.id)}
                  onChange={(e) => {
                    const n = new Set(sel);
                    if (e.target.checked) n.add(x.id);
                    else n.delete(x.id);
                    setSel(n);
                  }}
                  style={{ position: 'absolute', right: 14, top: 18, zIndex: 1, cursor: 'pointer' }}
                />
              ) : null}
              <button className="hov" onClick={() => setOpen(isOpen ? null : x.id)} style={{ width: '100%', display: 'flex', gap: 14, alignItems: 'center', padding: canBank && !archived ? '13px 42px 13px 20px' : '13px 20px', border: 0, background: 'transparent', cursor: 'pointer', textAlign: 'right', color: '#2A1F2D' }}>
                {fig ? <div style={{ flex: 'none', width: 52, height: 40, borderRadius: 9, background: `#fff center / contain no-repeat url(${fig})`, boxShadow: 'inset 0 0 0 1px rgba(42,31,45,.08)' }} /> : null}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 3 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: '#922052', background: '#FCEDF4', padding: '2px 8px', borderRadius: 7 }}>شناسه {fa(x.id)}</span>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: '#4E4250', background: 'rgba(42,31,45,.05)', padding: '2px 8px', borderRadius: 7 }}>{sourceChip(x.lesson, x.grade)}</span>
                    <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 7, color: x.kind === 'desc' ? '#1F6157' : '#4A3570', background: x.kind === 'desc' ? 'rgba(187,231,225,.6)' : 'rgba(218,191,234,.45)' }}>{x.kind === 'desc' ? 'تشریحی' : 'تستی'}</span>
                    {x.statements.length ? <span style={{ fontSize: 11, color: '#7B52B0' }}>گزاره‌ای</span> : null}
                    {fig ? <span style={{ fontSize: 11, color: '#2E8478' }}>شکل‌دار</span> : null}
                    {x.pdf ? <span style={{ fontSize: 11, color: '#A52862' }}>از PDF</span> : null}
                  </div>
                  <div style={{ fontSize: 14, lineHeight: 1.85 }}><RichStem text={x.text} /></div>
                  <div style={{ fontSize: 12, color: '#857685', marginTop: 2 }}>{[x.grade, x.lesson, x.chapter || 'بدون فصل', x.topic, x.source, x.year && fa(x.year), x.difficulty].filter(Boolean).join(' · ')}</div>
                </div>
                <div style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>
                  <div style={{ fontSize: 12.5 }}>{x.kind === 'desc' ? <>زمان حل: <b>{fa(Math.round((x.seconds ?? 0) / 60))} دقیقه</b></> : <>پاسخ: <b>{OPTION_LABELS[x.answer]}</b></>}</div>
                  <div style={{ fontSize: 11.5, color: '#A598A6' }}>{fmtDate(x.createdAt)}</div>
                </div>
                <span style={{ flex: 'none', transition: 'transform .2s', transform: `rotate(${isOpen ? 180 : 0}deg)`, color: '#A598A6', display: 'flex' }}><Icon name="expand_more" size={20} /></span>
              </button>
              {isOpen ? (
                <div style={{ padding: '0 20px 18px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, animation: 'adIn .2s ease' }}>
                  <QPreview q={{ ...x, figureUrl: fig }} mark />
                  {canBank ? (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                      {!archived ? <button onClick={() => setEditQ(x)} style={{ ...btnPrimary, height: 36 }}><Icon name="edit" size={18} />ویرایش این سؤال (متن، گزینه‌ها، پاسخ)</button> : null}
                      <details style={{ alignSelf: 'flex-start' }}>
                        <summary aria-label={'عملیات بیشتر سؤال ' + x.id} style={{ ...btnGhost, height: 36, listStyle: 'none', cursor: 'pointer' }}><Icon name="more_horiz" size={22} /></summary>
                        <button onClick={() => setConfirm(x.id)} style={{ ...btnGhost, marginTop: 6, height: 36 }}><Icon name={archived ? 'unarchive' : 'archive'} size={18} />{archived ? 'بازگردانی به بانک' : 'انتقال به بایگانی'}</button>
                      </details>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
        {data && !items.length ? <Empty icon="inventory_2" text="سؤالی با این فیلتر نیست." /> : null}
        {data && data.total > items.length ? (
          <div style={{ padding: 10, textAlign: 'center' }}>
            <button disabled={more} onClick={() => load(items.length)} style={linkBtn}>نمایش بیشتر</button>
          </div>
        ) : null}
      </div>
      {confirm !== null ? <ConfirmArchive archived={archived} onCancel={() => setConfirm(null)} onConfirm={doArchive} /> : null}
      {metaEdit ? (
        <BulkMeta
          n={metaEdit.n}
          all={metaEdit.all}
          meta={struct.meta}
          onClose={() => setMetaEdit(null)}
          onSave={async (o) => {
            await post('/questions/meta', metaEdit.all ? { all: true, expect: metaEdit.n, filter: Object.fromEntries(filterParams()), ...o } : { ids: metaEdit.ids, ...o });
            toast('منبع و سال ' + fa(metaEdit.n) + ' سؤال عوض شد');
            setMetaEdit(null);
            setSel(new Set());
            load();
            onChanged();
          }}
        />
      ) : null}
      {editQ ? <AddQuestion struct={struct} edit={editQ} onClose={() => setEditQ(null)} onDone={() => (setEditQ(null), load(), onChanged())} /> : null}
      {modal === 'add' ? <AddQuestion struct={struct} initGrade={f.g[0]} initLesson={f.l[0]} onClose={() => setModal(null)} onDone={() => (setModal(null), load(), onChanged())} /> : null}
      {modal === 'desc' ? <DescModal struct={struct} onClose={() => setModal(null)} onDone={() => (setModal(null), load(), onChanged())} /> : null}
      {modal === 'xl' ? <ExcelModal kind="questions" onClose={() => setModal(null)} onDone={() => (setModal(null), load(), onChanged())} /> : null}
      {modal === 'pdf' ? (
        <Suspense fallback={<div style={{ position: 'fixed', inset: 0, zIndex: 100, display: 'grid', placeItems: 'center', background: 'rgba(42,31,45,.28)' }}>در حال بارگذاری ابزار PDF…</div>}>
          <PdfModal lessons={struct.lessons} tree={struct.tree} fields={struct.taxonomy.fields} lessonFields={struct.lessonFields} qmeta={struct.meta} onClose={() => setModal(null)} onDone={() => (setModal(null), load(), onChanged())} />
        </Suspense>
      ) : null}
    </div>
  );
}

/** Source and / or years for many questions at once. */
function BulkMeta({ n, all, meta, onClose, onSave }: { n: number; all: boolean; meta: QuestionMeta; onClose: () => void; onSave: (o: { source?: string | null; years?: string[] }) => Promise<void> }) {
  const [doSrc, setDoSrc] = useState(true);
  const [doYrs, setDoYrs] = useState(false);
  const [src, setSrc] = useState('');
  const [yrs, setYrs] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!doSrc && !doYrs) return setErr('حداقل یکی از «منبع» یا «سال‌ها» رو تیک بزن.');
    setBusy(true);
    try {
      await onSave({ ...(doSrc ? { source: src.trim() || null } : {}), ...(doYrs ? { years: yrs } : {}) });
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'ذخیره نشد.');
    } finally {
      setBusy(false);
    }
  };
  const tick = (on: boolean, set: (v: boolean) => void, label: string) => (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
      <input type="checkbox" checked={on} onChange={(e) => (set(e.target.checked), setErr(null))} style={{ width: 18, height: 18, accentColor: '#C23174' }} />{label}
    </label>
  );
  return (
    <Dialog title={'تغییر منبع و سال ' + fa(n) + ' سؤال'} width={620} onClose={onClose} err={err} footer={<>
      <button onClick={onClose} style={btnGhost}>انصراف</button>
      <button onClick={save} disabled={busy} style={{ ...btnPrimary, opacity: busy ? 0.5 : 1 }}>ثبت برای {fa(n)} سؤال</button>
    </>}>
      <div style={{ fontSize: 12.5, color: '#6E5F6F', lineHeight: 1.8 }}>
        {all ? 'روی همه‌ی سؤال‌هایی که الان با این فیلتر نشون داده می‌شن اعمال می‌شه.' : 'روی سؤال‌هایی که تیک زدی اعمال می‌شه.'} هر کدوم رو تیک نزنی، دست نمی‌خوره.
      </div>
      {tick(doSrc, setDoSrc, 'منبع رو عوض کن')}
      {doSrc ? (
        <div style={{ paddingRight: 26 }}>
          <SourcePicker value={src} onChange={setSrc} options={meta.sources} />
          <div style={{ fontSize: 12, color: '#857685', marginTop: 4 }}>خالی بذاری یعنی منبع این سؤال‌ها پاک می‌شه (توی اپ منبعی نشون داده نمی‌شه).</div>
        </div>
      ) : null}
      {tick(doYrs, setDoYrs, 'سال‌ها رو عوض کن')}
      {doYrs ? (
        <div style={{ paddingRight: 26 }}>
          <YearsPicker value={yrs} onChange={setYrs} options={meta.years} />
        </div>
      ) : null}
    </Dialog>
  );
}

function ConfirmArchive({ archived, onCancel, onConfirm }: { archived: boolean; onCancel: () => void; onConfirm: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title={archived ? 'بازگردانی سؤال' : 'انتقال سؤال به بایگانی'} onClose={() => { if (!busy) onCancel(); }}>
      <div style={{ fontSize: 13.5, lineHeight: 1.95, color: '#4E4250' }}>{archived ? 'سؤال دوباره در بانک فعال و آزمون‌های جدید قابل استفاده می‌شود.' : 'سؤال از بانک فعال و آزمون‌های جدید کنار گذاشته می‌شود. متن، تصاویر و آزمون‌های قبلی حفظ می‌شوند و امکان بازگردانی وجود دارد.'}</div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button disabled={busy} onClick={onCancel} style={btnGhost}>انصراف</button>
        <button disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); } finally { setBusy(false); } }} style={btnPrimary}>{busy ? 'در حال انجام…' : archived ? 'بازگردانی' : 'بایگانی'}</button>
      </div>
    </Dialog>
  );
}

export function ConfirmBox({ title, body, strict, onCancel, onConfirm }: { title: string; body: React.ReactNode; strict: boolean; onCancel: () => void; onConfirm: () => Promise<void> }) {
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = !strict || word.trim() === 'حذف';
  return (
    <Dialog title={title} onClose={onCancel}>
      <div style={{ fontSize: 13.5, lineHeight: 1.95, color: '#4E4250' }}>{body}</div>
      {strict ? (
        <Labeled text="برای تأیید، کلمه‌ی «حذف» رو بنویس">
          <input value={word} onChange={(e) => setWord(e.target.value)} autoFocus style={input} />
        </Labeled>
      ) : null}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button onClick={onCancel} style={btnGhost}>انصراف</button>
        <button
          disabled={!ok || busy}
          onClick={async () => {
            setBusy(true);
            await onConfirm();
            setBusy(false);
          }}
          style={{ ...btnPrimary, background: '#9A2E48', opacity: ok && !busy ? 1 : 0.45 }}
        >
          {busy ? 'در حال حذف…' : 'حذف برای همیشه'}
        </button>
      </div>
    </Dialog>
  );
}

/**
 * Descriptive questions: first where they belong (grade, lesson, chapter, topic, level, time), then
 * the questions themselves, from an Excel «شماره، سؤال، جواب» or typed here. Both end up in the same
 * editable list.
 */
function DescModal({ struct, onClose, onDone }: { struct: StructData; onClose: () => void; onDone: () => void }) {
  const { toast } = useAdmin();
  const [m, setM] = useState({ grade: 'یازدهم', lesson: struct.lessons[0] ?? '', chapterId: '', topicId: '', diff: '', min: '5' });
  const [rows, setRows] = useState<{ num: number | null; text: string; answer: string }[]>([{ num: 1, text: '', answer: '' }]);
  const [xl, setXl] = useState<{ file: string; errors: ImportRowError[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const node = struct.tree.find((n) => n.grade === m.grade && n.lesson === m.lesson);
  const ch = node?.chapters.find((c) => String(c.id) === m.chapterId);
  const sel: React.CSSProperties = { ...input, appearance: 'auto' };
  const filled = rows.filter((r) => r.text.trim() || r.answer.trim());
  const bad = filled.filter((r) => !r.text.trim() || !r.answer.trim()).length;
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const r = await upload<{ file: string; items: { num: number | null; text: string; answer: string }[]; errors: ImportRowError[] }>('/import/desc/validate', f);
      const keep = rows.filter((x) => x.text.trim() || x.answer.trim());
      setRows([...keep, ...r.items]);
      setXl({ file: r.file, errors: r.errors });
      setErr(null);
      toast(fa(r.items.length) + ' سؤال از فایل اضافه شد');
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : 'فایل خونده نشد.');
    }
  };
  const commit = async () => {
    if (!filled.length) return setErr('حداقل یه سؤال با جوابش بنویس یا فایل بده.');
    if (bad) return setErr(fa(bad) + ' ردیف سؤال یا جوابش خالیه.');
    setBusy(true);
    try {
      const r = await post<{ created: number }>('/questions/desc-batch', {
        grade: m.grade,
        lesson: m.lesson,
        chapterId: m.chapterId ? Number(m.chapterId) : null,
        topicId: m.topicId ? Number(m.topicId) : null,
        difficulty: m.diff || null,
        minutes: Number(en(m.min)) || 5,
        items: filled.map((x, i) => ({ num: x.num ?? i + 1, text: x.text.trim(), answer: x.answer.trim() })),
      });
      toast(fa(r.created) + ' سؤال تشریحی به بانک اضافه شد');
      onDone();
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : 'یه مشکلی پیش اومد.');
    } finally {
      setBusy(false);
    }
  };
  const upd = (i: number, o: Partial<{ text: string; answer: string }>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...o } : r)));
  return (
    <Dialog
      title="سؤال تشریحی"
      width={860}
      onClose={onClose}
      err={err}
      footer={<><button onClick={onClose} style={btnGhost}>انصراف</button><button onClick={commit} disabled={busy} style={{ ...btnPrimary, opacity: busy || !filled.length ? 0.5 : 1 }}>{busy ? 'در حال ثبت…' : 'افزودن ' + fa(filled.length) + ' سؤال'}</button></>}
    >
      <div style={{ fontSize: 13, fontWeight: 700 }}>۱. این سؤال‌ها مال کجان؟</div>
      <div data-cols style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 10 }}>
        <Labeled text="مقطع"><select value={m.grade} onChange={(e) => setM({ ...m, grade: e.target.value, chapterId: '', topicId: '' })} style={sel}>{GRADES.map((g) => <option key={g}>{g}</option>)}</select></Labeled>
        <Labeled text="درس"><select value={m.lesson} onChange={(e) => setM({ ...m, lesson: e.target.value, chapterId: '', topicId: '' })} style={sel}>{struct.lessons.map((l) => <option key={l}>{l}</option>)}</select></Labeled>
        <Labeled text="فصل (اختیاری)">
          <select value={m.chapterId} onChange={(e) => setM({ ...m, chapterId: e.target.value, topicId: '' })} style={sel}>
            <option value="">{node?.chapters.length ? '— همه‌ی کتاب (ترکیبی) —' : 'فصلی تعریف نشده'}</option>
            {node?.chapters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Labeled>
        <Labeled text="موضوع (اختیاری)">
          <select value={m.topicId} onChange={(e) => setM({ ...m, topicId: e.target.value })} style={sel} disabled={!ch?.topics.length}>
            <option value="">{ch ? '— ترکیبی (همه‌ی موضوع‌های فصل) —' : '— اول فصل —'}</option>
            {ch?.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Labeled>
        <Labeled text="سطح دشواری (اختیاری)"><select value={m.diff} onChange={(e) => setM({ ...m, diff: e.target.value })} style={sel}><option value="">— نامشخص —</option>{DIFFICULTIES.map((v) => <option key={v}>{v}</option>)}</select></Labeled>
        <Labeled text="زمان حل هر سؤال (دقیقه)"><input value={fa(m.min)} onChange={(e) => setM({ ...m, min: en(e.target.value).replace(/[^\d.]/g, '') })} inputMode="decimal" style={input} /></Labeled>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
        <div style={{ fontSize: 13, fontWeight: 700, flex: 1 }}>۲. سؤال‌ها و جواب‌ها: از اکسل یا دستی</div>
        <button onClick={() => download('mamanpapli-descriptive-sample.csv', 'شماره,سؤال,جواب\n1,دلیل تفاوت فشار خون در سرخرگ و سیاهرگ رو توضیح بده.,دیواره‌ی سرخرگ ضخیم و کشسان است و …\n2,نقش آنزیم‌های گوارشی پانکراس رو بنویس.,تریپسین پروتئین‌ها را …\n')} style={btnGhost}><Icon name="download" size={18} />فایل نمونه</button>
        <label style={btnGhost}><Icon name="upload_file" size={18} />انتخاب فایل اکسل<input type="file" accept=".xlsx,.csv" onChange={onFile} style={{ display: 'none' }} /></label>
      </div>
      <GuideTable rows={[['شماره', 'اختیاری', '۱', 'ترتیب سؤال‌ها'], ['سؤال', 'اجباری', '…', 'متن سؤال تشریحی'], ['جواب', 'اجباری', '…', 'پاسخ کامل؛ بعد از حل به دانش‌آموز نشون داده می‌شه']]} />
      {xl ? <RowErrors ok={filled.length} errors={xl.errors} note={xl.file} /> : null}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {rows.map((r, i) => (
          <div data-cols key={i} style={{ display: 'grid', gridTemplateColumns: '36px 1fr 1fr 56px', gap: 8, alignItems: 'start', padding: 8, borderRadius: 12, background: '#FAF6F9' }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: '#857685', paddingTop: 10, textAlign: 'center' }}>{fa(r.num ?? i + 1)}</span>
            <RichArea compact rows={3} ariaLabel={'سؤال ' + (i + 1)} value={r.text} onChange={(v) => upd(i, { text: v })} placeholder="سؤال" />
            <RichArea compact rows={3} ariaLabel={'جواب ' + (i + 1)} value={r.answer} onChange={(v) => upd(i, { answer: v })} placeholder="جواب" />
            <button aria-label={'حذف ردیف ' + (i + 1)} onClick={() => setRows(rows.length > 1 ? rows.filter((_, j) => j !== i) : [{ num: 1, text: '', answer: '' }])} style={{ border: 0, borderRadius: 8, height: 30, marginTop: 6, padding: '0 6px', background: 'rgba(154,46,72,.07)', color: '#9A2E48', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', justifySelf: 'start' }}><Icon name="delete" size={15} />حذف</button>
          </div>
        ))}
        <button onClick={() => setRows([...rows, { num: Math.max(0, ...rows.map((r, j) => r.num ?? j + 1)) + 1, text: '', answer: '' }])} style={{ ...linkBtn, alignSelf: 'flex-start' }}><Icon name="add" size={18} />افزودن سؤال</button>
      </div>
    </Dialog>
  );
}

/** «سؤال جدید», and with `edit` the same form filled with a question of the bank («ویرایش این سؤال»). */
function AddQuestion({ struct, initGrade, initLesson, edit, onClose, onDone }: { struct: StructData; initGrade?: string; initLesson?: string; edit?: AdminQuestionDTO; onClose: () => void; onDone: () => void }) {
  const { toast } = useAdmin();
  const optStr = (o: OptionValue) => (Array.isArray(o) ? o[0] + '/' + o[1] : o);
  const [a, setA] = useState(() =>
    edit
      ? {
          kind: (edit.kind === 'desc' ? 'desc' : 'mcq') as 'mcq' | 'desc', grade: edit.grade, lesson: edit.lesson, chapterId: edit.chapterId ? String(edit.chapterId) : '', topicId: edit.topicId ? String(edit.topicId) : '',
          text: edit.text, o: [0, 1, 2, 3].map((j) => (edit.options[j] != null ? optStr(edit.options[j]!) : '')), k: edit.kind === 'desc' ? null : edit.answer, list: edit.statements.join('\n'),
          src: edit.source ?? '', years: edit.years ?? [], diff: edit.difficulty ?? '', ans: edit.answerText ?? '', exp: edit.explanation ?? '', min: edit.seconds ? String(Math.round(edit.seconds / 6) / 10) : '5',
        }
      : { kind: 'mcq' as 'mcq' | 'desc', grade: initGrade ?? 'یازدهم', lesson: initLesson ?? struct.lessons[0] ?? '', chapterId: '', topicId: '', text: '', o: ['', '', '', ''], k: null as number | null, list: '', src: '', years: [] as string[], diff: '', ans: '', exp: '', min: '5' },
  );
  const desc = a.kind === 'desc';
  const [fig, setFig] = useState<{ path: string; url: string } | null>(edit?.figureUrl ? { path: edit.figureUrl.replace(/^\/uploads\//, ''), url: edit.figureUrl } : null);
  const [err, setErr] = useState<string | null>(null);
  const upd = (o: Partial<typeof a>) => (setA({ ...a, ...o }), setErr(null));
  const node = struct.tree.find((n) => n.grade === a.grade && n.lesson === a.lesson);
  const ch = node?.chapters.find((c) => String(c.id) === a.chapterId);
  const statements = a.list.split('\n').map((x) => x.trim()).filter(Boolean);
  const save = async () => {
    if (!a.text.trim()) return setErr('متن سؤال رو بنویس.');
    const mins = Number(en(a.min));
    if (desc) {
      if (!a.ans.trim()) return setErr('پاسخ تشریحی رو بنویس؛ دانش‌آموز جوابش رو با این مقایسه می‌کنه.');
      if (!(mins >= 0.5 && mins <= 60)) return setErr('زمان حل باید بین نیم دقیقه و ۶۰ دقیقه باشه.');
    } else {
      if (a.o.some((x) => !x.trim())) return setErr('هر چهار گزینه رو پر کن.');
      if (a.k == null) return setErr('پاسخ صحیح رو با زدن روی شماره‌ی گزینه مشخص کن.');
    }
    try {
      const body = {
        kind: a.kind, grade: a.grade, lesson: a.lesson, chapterId: a.chapterId ? +a.chapterId : null, topicId: a.topicId ? +a.topicId : null,
        text: a.text.trim(), statements, options: desc ? [] : a.o.map((x) => x.trim()), answer: desc ? null : a.k, source: a.src.trim() || null, years: a.years, difficulty: a.diff || null, figure: fig?.path ?? null,
        explanation: desc ? null : a.exp.trim() || null, answerText: desc ? a.ans.trim() : null, seconds: desc ? Math.round(mins * 60) : null,
        ...(edit ? { cols: edit.cols } : {}),
      };
      if (edit) await put('/questions/' + edit.id, body);
      else await post('/questions', body);
      toast(edit ? 'تغییرات سؤال ذخیره شد' : 'سؤال به بانک اضافه شد');
      onDone();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'یه مشکلی پیش اومد.');
    }
  };
  const onFig = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!/image\/(png|jpeg|webp|svg\+xml)/.test(f.type)) return setErr('فرمت شکل باید PNG، JPG، WebP یا SVG باشه.');
    if (f.size > 800 * 1024) return setErr('حجم شکل بیشتر از ۸۰۰ کیلوبایته.');
    try {
      setFig(await upload<{ path: string; url: string }>('/figures', f));
      setErr(null);
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : 'آپلود نشد.');
    }
  };
  return (
    <Dialog title={edit ? 'ویرایش سؤال' : 'سؤال جدید'} width={980} onClose={onClose} err={err} footer={<><button onClick={onClose} style={btnGhost}>انصراف</button><button onClick={save} style={btnPrimary}>{edit ? 'ذخیره‌ی تغییرات' : 'افزودن به بانک'}</button></>}>
      {edit?.usage ? (
        <div style={{ display: 'flex', gap: 8, padding: '10px 12px', borderRadius: 12, background: 'rgba(201,122,26,.1)', color: '#7A4A0E', fontSize: 13, lineHeight: 1.8 }}>
          <Icon name="info" size={19} style={{ flex: 'none', marginTop: 3 }} />
          <span>این سؤال تا حالا توی {fa(edit.usage)} آزمون اومده. نمره‌ی اون آزمون‌ها عوض نمی‌شه، ولی دانش‌آموز توی «مرور پاسخ‌ها» متن و پاسخ جدید رو می‌بینه.</span>
        </div>
      ) : null}
      <div style={{ display: 'flex', gap: 20, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 320, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Labeled text="نوع سؤال *">
            <Seg items={[['mcq', 'تستی (چهارگزینه‌ای)'], ['desc', 'تشریحی']]} value={a.kind} onChange={(kind) => upd({ kind })} />
          </Labeled>
          <div data-cols style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Labeled text="مقطع *"><select value={a.grade} onChange={(e) => upd({ grade: e.target.value, chapterId: '', topicId: '' })} style={sel}>{GRADES.map((g) => <option key={g}>{g}</option>)}</select></Labeled>
            <Labeled text="درس *"><select value={a.lesson} onChange={(e) => upd({ lesson: e.target.value, chapterId: '', topicId: '' })} style={sel}>{struct.lessons.map((l) => <option key={l}>{l}</option>)}</select></Labeled>
            <Labeled text="فصل (اختیاری)">
              <select value={a.chapterId} onChange={(e) => upd({ chapterId: e.target.value, topicId: '' })} style={sel}>
                <option value="">— بدون فصل —</option>
                {node?.chapters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Labeled>
            <Labeled text="موضوع (اختیاری)">
              {ch ? (
                <select value={a.topicId} onChange={(e) => upd({ topicId: e.target.value })} style={sel}>
                  <option value="">— بدون موضوع —</option>
                  {ch.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              ) : (
                <div style={{ ...input, display: 'flex', alignItems: 'center', color: '#A598A6', fontSize: 13 }}>اول فصل رو انتخاب کن</div>
              )}
            </Labeled>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '12px 14px', borderRadius: 14, background: '#FAF6F9' }}>
            <div style={{ fontSize: 13, fontWeight: 700 }}>مشخصات تکمیلی</div>
            <div style={{ fontSize: 12, color: '#6E5F6F', lineHeight: 1.8 }}>برای فیلتر کردن سؤال‌ها در بانک و ساخت آزمون در اپ استفاده می‌شه.</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: '#4E4250' }}>منبع سؤال (اختیاری)</span>
              <SourcePicker value={a.src} onChange={(v) => upd({ src: v })} options={struct.meta.sources} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: '#4E4250' }}>سال‌هایی که این سؤال اومده (اختیاری · چند تا هم می‌شه)</span>
              <YearsPicker value={a.years} onChange={(v) => upd({ years: v })} options={struct.meta.years} />
            </div>
            <div style={{ maxWidth: 320 }}>
              <Labeled text="سطح دشواری (اختیاری)"><select value={a.diff} onChange={(e) => upd({ diff: e.target.value })} style={sel}><option value="">— نامشخص —</option>{DIFFICULTIES.map((v) => <option key={v}>{v}</option>)}</select></Labeled>
            </div>
          </div>
          <span style={{ fontSize: 12.5, color: '#6E5F6F', marginBottom: -8 }}>متن سؤال *</span>
          <TokenField multiline ariaLabel="متن سؤال" label="فرمول:" value={a.text} onChange={(v) => upd({ text: v })} />
          {desc ? (
            <>
              <span style={{ fontSize: 12.5, color: '#6E5F6F', marginBottom: -8 }}>پاسخ تشریحی * · بعد از «نمایش پاسخ» به دانش‌آموز نشون داده می‌شه</span>
              <RichArea value={a.ans} onChange={(v) => upd({ ans: v })} rows={5} maxLength={20000} ariaLabel="پاسخ تشریحی" previewOpen={false} />
              <Labeled text="زمان حل (دقیقه) * · جمع زمان سؤال‌ها، زمان استاندارد آزمون می‌شه">
                <input value={a.min} onChange={(e) => upd({ min: e.target.value })} inputMode="decimal" style={{ ...input, width: 140 }} />
              </Labeled>
            </>
          ) : null}
          <div style={{ display: desc ? 'none' : 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 12.5, color: '#6E5F6F' }}>گزینه‌ها · روی شماره‌ی گزینه‌ی درست بزن</span>
            {a.o.map((t, j) => (
              <div key={j} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button onClick={() => upd({ k: j })} style={{ flex: 'none', width: 32, height: 32, borderRadius: '50%', border: 0, background: a.k === j ? '#7CCFC2' : 'rgba(42,31,45,.06)', color: a.k === j ? '#fff' : '#6E5F6F', fontWeight: 700, cursor: 'pointer' }}>{OPTION_LABELS[j]}</button>
                <div style={{ flex: 1, minWidth: 0 }}><TokenField value={t} ariaLabel={'گزینه‌ی ' + OPTION_LABELS[j]} onChange={(v) => upd({ o: a.o.map((x, i) => (i === j ? v : x)) })} /></div>
              </div>
            ))}
          </div>
          {desc ? null : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 12.5, color: '#6E5F6F' }}>پاسخ تشریحی (اختیاری) · بعد از جواب دادن به دانش‌آموز نشون داده می‌شه</span>
              <RichArea value={a.exp} onChange={(v) => upd({ exp: v })} rows={3} ariaLabel="پاسخ تشریحی" placeholder="مثلاً: چون …" previewOpen={false} />
            </div>
          )}
          <Labeled text="گزاره‌ها (اختیاری) · هر خط یک گزاره؛ با الف، ب، ج، د نمایش داده می‌شن">
            <textarea value={a.list} onChange={(e) => upd({ list: e.target.value })} rows={3} placeholder="برای سؤال‌های «چند مورد…»" style={{ ...input, height: 'auto', padding: '10px 12px', fontSize: 13.5, lineHeight: 1.9, resize: 'vertical' }} />
          </Labeled>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span style={{ fontSize: 12.5, color: '#6E5F6F' }}>شکل یا نمودار (اختیاری)</span>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              {fig ? <div style={{ flex: 'none', width: 96, height: 72, borderRadius: 12, background: `#fff center / contain no-repeat url(${fileUrl(fig.url)})`, boxShadow: 'inset 0 0 0 1px rgba(42,31,45,.1)' }} /> : null}
              <label style={btnGhost}>
                <Icon name="add_photo_alternate" size={18} />{fig ? 'تغییر شکل' : 'افزودن شکل'}
                <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={onFig} style={{ display: 'none' }} />
              </label>
              {fig ? <button onClick={() => setFig(null)} style={{ border: 0, background: 'transparent', color: '#9A2E48', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>حذف</button> : null}
            </div>
            <div style={{ fontSize: 11.5, color: '#857685', lineHeight: 1.8 }}>PNG، JPG، WebP یا SVG · پس‌زمینه‌ی سفید یا شفاف · عرض ۶۰۰ تا ۱۲۰۰ پیکسل · نسبت افقی (حداکثر ۲:۱) · حداکثر ۸۰۰ کیلوبایت. شکل زیر متن سؤال و در عرض کامل نمایش داده می‌شه.</div>
          </div>
          <div style={{ fontSize: 11.5, color: '#857685', lineHeight: 1.8 }}>کلمه‌هایی مثل «نادرست» و «نمی‌توان» خودکار زیرخط‌دار می‌شن. برای گزینه‌ی کسری بنویس <b>۲/۲۰</b>.</div>
        </div>
        <QPreview mark q={{ kind: a.kind, answerText: a.ans, explanation: a.exp, seconds: Math.round(Number(en(a.min)) * 60) || null, grade: a.grade, lesson: a.lesson, text: a.text, statements, options: desc ? [] : a.o.map((x, j) => x || 'گزینه‌ی ' + OPTION_LABELS[j]), figureUrl: fig ? fileUrl(fig.url) : null, answer: a.k }} />
      </div>
    </Dialog>
  );
}

const GUIDE_Q = [['مقطع', 'اجباری', 'یازدهم', 'دهم، یازدهم یا دوازدهم'], ['درس', 'اجباری', 'زیست‌شناسی', 'همون اسمی که در ساختار تحصیلی هست'], ['فصل', 'اختیاری', 'تنظیم عصبی', 'اگه پر بشه باید زیر همون درس باشه'], ['موضوع', 'اختیاری', 'پتانسیل عمل', 'فقط وقتی فصل پر شده'], ['متن سؤال', 'اجباری', '…', ''], ['گزینه ۱ تا ۴', 'اجباری', 'چهار ستون جدا', ''], ['پاسخ صحیح', 'اجباری', 'ب', 'الف، ب، ج یا د (عدد ۱ تا ۴ هم قبول می‌شه)'], ['پاسخ تشریحی', 'اختیاری', '…', 'بعد از آزمون به دانش‌آموز نمایش داده می‌شه']];
const GUIDE_S = [['مقطع', 'اجباری', 'یازدهم', 'دهم، یازدهم یا دوازدهم'], ['درس', 'اجباری', 'زیست‌شناسی', 'اگه نباشه، ساخته می‌شه'], ['فصل', 'اجباری', 'تنظیم عصبی', ''], ['موضوع', 'اختیاری', 'پتانسیل عمل', 'هر موضوع در یک ردیف جدا']];
const SAMPLE_Q = 'مقطع,درس,فصل,موضوع,متن سؤال,گزینه ۱,گزینه ۲,گزینه ۳,گزینه ۴,پاسخ صحیح,پاسخ تشریحی\nیازدهم,زیست‌شناسی,تنظیم عصبی,پتانسیل عمل,پتانسیل آرامش نورون حدوداً چند میلی‌ولت است؟,+۳۰,−۳۰,−۷۰,صفر,ج,\nیازدهم,زیست‌شناسی,حواس,,کدام گیرنده به نور حساس است؟,مکانیکی,شیمیایی,نوری,دمایی,ج,\nدهم,فیزیک,,,یکای SI نیرو کدام است؟,ژول,نیوتون,وات,پاسکال,ب,\n';
const SAMPLE_S = 'مقطع,درس,فصل,موضوع\nیازدهم,زیست‌شناسی,ایمنی,دفاع غیراختصاصی\nیازدهم,زیست‌شناسی,ایمنی,دفاع اختصاصی\nیازدهم,زیست‌شناسی,تنظیم عصبی,یاخته‌های بافت عصبی\n';
const GUIDE_S_ALL = [['رشته', 'اختیاری', 'تجربی، ریاضی', 'خالی = همه‌ی رشته‌ها'], ...GUIDE_S];
const SAMPLE_S_ALL = 'رشته,مقطع,درس,فصل,موضوع\nتجربی,یازدهم,زیست‌شناسی,ایمنی,دفاع غیراختصاصی\nتجربی,یازدهم,زیست‌شناسی,ایمنی,دفاع اختصاصی\n"تجربی، ریاضی",یازدهم,فیزیک,الکتریسیته ساکن,بار الکتریکی\nریاضی,یازدهم,هندسه,دایره,زاویه‌های محاطی\n,یازدهم,فارسی,ستایش,\n';
export function download(name: string, txt: string) {
  const b = new Blob(['﻿' + txt], { type: 'text/csv;charset=utf-8' });
  const u = URL.createObjectURL(b);
  const a = document.createElement('a');
  a.href = u;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
export function GuideTable({ rows }: { rows: string[][] }) {
  return (
    <div style={{ borderRadius: 14, overflow: 'hidden', boxShadow: '0 0 0 .5px rgba(42,31,45,.1)' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead>
          <tr style={{ background: '#FAF6F9', color: '#6E5F6F', fontSize: 12, textAlign: 'right' }}>
            <th style={{ padding: '9px 12px', fontWeight: 500 }}>ستون</th><th style={{ padding: '9px 12px', fontWeight: 500 }} /><th style={{ padding: '9px 12px', fontWeight: 500 }}>نمونه</th><th style={{ padding: '9px 12px', fontWeight: 500 }}>توضیح</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([c, r, e, n]) => (
            <tr key={c} style={{ borderTop: '1px solid rgba(42,31,45,.07)' }}>
              <td style={{ padding: '8px 12px', fontWeight: 600, whiteSpace: 'nowrap' }}>{c}</td>
              <td style={{ padding: '8px 12px', color: r === 'اجباری' ? '#C23174' : '#857685', fontSize: 12 }}>{r}</td>
              <td style={{ padding: '8px 12px', color: '#4E4250' }}>{e}</td>
              <td style={{ padding: '8px 12px', color: '#857685', fontSize: 12 }}>{n}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function RowErrors({ ok, errors, note }: { ok: number; errors: ImportRowError[]; note?: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '12px 14px', borderRadius: 14, background: '#FAF6F9' }}>
      <div style={{ display: 'flex', gap: 16, fontSize: 13.5 }}>
        <span style={{ color: '#1F6157', fontWeight: 600 }}>{fa(ok)} ردیف درست</span>
        <span style={{ color: '#9A2E48', fontWeight: 600 }}>{fa(errors.length)} ردیف خطا</span>
      </div>
      {errors.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {errors.slice(0, 6).map((e, i) => (
            <div key={i} style={{ fontSize: 12.5, display: 'flex', gap: 8 }}>
              <span style={{ color: '#857685', whiteSpace: 'nowrap' }}>ردیف {fa(e.row)}</span>
              <span>{e.message}</span>
            </div>
          ))}
          <div style={{ fontSize: 12, color: '#857685' }}>{note ?? 'ردیف‌های خطادار وارد نمی‌شن؛ اصلاح کن و دوباره آپلود کن.'}</div>
        </div>
      ) : null}
    </div>
  );
}

export function ExcelModal({ kind, mode = 'all', fields = [], onClose, onDone }: { kind: 'questions' | 'structure'; mode?: 'field' | 'all'; fields?: string[]; onClose: () => void; onDone: () => void }) {
  const { toast } = useAdmin();
  const [field, setField] = useState(fields[0] ?? '');
  const one = kind === 'structure' && mode === 'field';
  const [res, setRes] = useState<{ file: string; ok: number; errors: ImportRowError[]; rows: string[][] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const isQ = kind === 'questions';
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      setRes(await upload(`/import/${kind}/validate`, f));
      setErr(null);
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : 'فایل خونده نشد.');
    }
  };
  const commit = async () => {
    if (!res) return;
    try {
      const r = await post<{ created: number; lessons?: number; chapters?: number; topics?: number }>(`/import/${kind}/commit`, { rows: res.rows, field: one ? field : null });
      toast(isQ ? fa(r.created) + ' سؤال به بانک اضافه شد' : `ساختار به‌روز شد: ${fa(r.lessons ?? 0)} درس، ${fa(r.chapters ?? 0)} فصل، ${fa(r.topics ?? 0)} موضوع${one ? ' برای رشته‌ی ' + field : ''}`);
      onDone();
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : 'یه مشکلی پیش اومد.');
    }
  };
  return (
    <Dialog
      title={isQ ? 'ورود سؤال از اکسل' : one ? 'ساختار یک رشته از اکسل' : 'کل ساختار تحصیلی از اکسل'}
      width={680}
      onClose={onClose}
      err={err}
      footer={<><button onClick={onClose} style={btnGhost}>انصراف</button>{res && res.ok ? <button onClick={commit} style={btnPrimary}>افزودن {fa(res.ok)} ردیف</button> : null}</>}
    >
      <div style={{ fontSize: 13, color: '#6E5F6F', lineHeight: 1.9 }}>
        {isQ
          ? 'هر ردیف یک سؤال. ردیف اول عنوان ستون‌هاست. ترتیب ستون‌ها باید همین باشه.'
          : one
            ? 'درس‌ها، فصل‌ها و موضوع‌های یک رشته. درس‌های فایل به این رشته اضافه می‌شن (درسی که برای همه‌ی رشته‌هاست همون‌طور می‌مونه) و فصل‌ها و موضوع‌ها به ترتیب فایل مرتب می‌شن.'
            : 'کل ساختار: درس‌ها، فصل‌ها و موضوع‌های همه‌ی رشته‌ها در یک فایل. ستون «رشته» مشخص می‌کنه هر درس مال کدوم رشته‌هاست (چند رشته با «،» جدا؛ خالی = همه‌ی رشته‌ها) و ترتیب درس‌ها، فصل‌ها و موضوع‌ها همون ترتیب فایل می‌شه.'}{' '}
        ردیف اول عنوان ستون‌هاست. فایل xlsx یا CSV (UTF-8) قبول می‌شه. چیزی حذف نمی‌شه؛ برای حذف از دکمه‌های کنار هر مورد استفاده کن.
      </div>
      {one ? (
        <Labeled text="رشته">
          <select value={field} onChange={(e) => setField(e.target.value)} style={{ ...input, appearance: 'auto' }}>{fields.map((f) => <option key={f}>{f}</option>)}</select>
        </Labeled>
      ) : null}
      <GuideTable rows={isQ ? GUIDE_Q : one ? GUIDE_S : GUIDE_S_ALL} />
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button onClick={() => download(isQ ? 'mamanpapli-questions-sample.csv' : one ? `mamanpapli-structure-${field || 'field'}.csv` : 'mamanpapli-structure-all.csv', isQ ? SAMPLE_Q : one ? SAMPLE_S : SAMPLE_S_ALL)} style={btnGhost}><Icon name="download" size={18} />دانلود فایل نمونه</button>
        <label style={btnPrimary}><Icon name="upload_file" size={18} />انتخاب فایل<input type="file" accept=".csv,.xlsx" onChange={onFile} style={{ display: 'none' }} /></label>
        <span style={{ fontSize: 12.5, color: '#6E5F6F', direction: 'ltr' }}>{res?.file}</span>
      </div>
      {res ? <RowErrors ok={res.ok} errors={res.errors} /> : null}
    </Dialog>
  );
}

/** Rename, move up / down and delete, under the selected lesson / chapter / topic, each with its name. */
function ItemTools({ first, last, onMove, onDelete, onRename, label }: { first: boolean; last: boolean; onMove: (d: -1 | 1) => void; onDelete?: () => void; onRename?: () => void; label: string }) {
  const b: React.CSSProperties = { height: 30, border: 0, borderRadius: 9, background: '#fff', boxShadow: '0 0 0 1px rgba(42,31,45,.1)', color: '#4E4250', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3, padding: '0 9px', fontSize: 12.5, fontWeight: 600, whiteSpace: 'nowrap' };
  return (
    <span style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }} onClick={(e) => e.stopPropagation()}>
      {onRename ? <button aria-label={'ویرایش اسم ' + label} onClick={onRename} style={b}><Icon name="edit" size={15} />تغییر اسم</button> : null}
      <button aria-label={'بالا بردن ' + label} disabled={first} onClick={() => onMove(-1)} style={{ ...b, opacity: first ? 0.35 : 1 }}><Icon name="arrow_upward" size={15} />بالاتر</button>
      <button aria-label={'پایین بردن ' + label} disabled={last} onClick={() => onMove(1)} style={{ ...b, opacity: last ? 0.35 : 1 }}><Icon name="arrow_downward" size={15} />پایین‌تر</button>
      {onDelete ? <button aria-label={'حذف ' + label} onClick={onDelete} style={{ ...b, color: '#9A2E48', boxShadow: '0 0 0 1px rgba(154,46,72,.25)' }}><Icon name="delete" size={15} />حذف</button> : null}
    </span>
  );
}

type StructDel = { kind: 'lesson' | 'chapter' | 'topic'; id?: number; name: string; questions: number; grade?: string };
type StructRen = { kind: 'lesson' | 'chapter' | 'topic' | 'field'; id?: number; name: string };
/** Shared by the field panel and the chapter / topic columns. */
function useStructureOps(onChanged: () => void) {
  const { toast, fail } = useAdmin();
  const [del, setDel] = useState<StructDel | null>(null);
  const [ren, setRen] = useState<StructRen | null>(null);
  const [to, setTo] = useState('');
  const askRename = (r: StructRen) => (setRen(r), setTo(r.name));
  const doRename = async () => {
    if (!ren) return;
    try {
      await post('/structure/rename', { kind: ren.kind, id: ren.id, name: ren.kind === 'lesson' || ren.kind === 'field' ? ren.name : undefined, to });
      toast('اسم «' + ren.name + '» شد «' + to.trim() + '»');
      setRen(null);
      onChanged();
    } catch (e) {
      fail(e);
    }
  };
  const move = async (kind: StructDel['kind'], dir: -1 | 1, id?: number, name?: string) => {
    try {
      await post('/structure/move', { kind, dir, id, name });
      onChanged();
    } catch (e) {
      fail(e);
    }
  };
  const renameDialog = ren ? (
    <Dialog title={'ویرایش اسم ' + ({ lesson: 'درس', chapter: 'فصل', topic: 'موضوع', field: 'رشته' } as const)[ren.kind]} onClose={() => setRen(null)}>
      <Labeled text="اسم جدید">
        <input autoFocus value={to} onChange={(e) => setTo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && to.trim() && doRename()} maxLength={ren.kind === 'field' ? 30 : ren.kind === 'lesson' ? 40 : 80} style={input} />
      </Labeled>
      <div style={{ fontSize: 12, color: '#857685', lineHeight: 1.8 }}>{ren.kind === 'field' ? 'رشته‌ی دانش‌آموزها و همکارها و درس‌های این رشته هم به‌روز می‌شه.' : 'سؤال‌ها و آزمون‌های ساخته‌شده با همین مورد می‌مونن و اسم جدید رو نشون می‌دن.'}</div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button onClick={() => setRen(null)} style={btnGhost}>انصراف</button>
        <button onClick={doRename} disabled={!to.trim() || to.trim() === ren.name} style={{ ...btnPrimary, opacity: !to.trim() || to.trim() === ren.name ? 0.45 : 1 }}>ذخیره</button>
      </div>
    </Dialog>
  ) : null;
  const dialog = del ? (
    <ConfirmBox
      title={(del.kind === 'lesson' ? 'حذف درس' : del.kind === 'chapter' ? 'حذف فصل' : 'حذف موضوع') + ' «' + del.name + '»' + (del.grade ? ' از پایه‌ی ' + del.grade : '')}
      strict={del.kind === 'lesson' && del.questions > 0}
      onCancel={() => setDel(null)}
      onConfirm={async () => {
        try {
          const r = await post<{ deleted?: number; unassigned?: number }>('/structure/delete', { kind: del.kind, id: del.id, name: del.kind === 'lesson' ? del.name : undefined, grade: del.grade });
          toast('«' + del.name + '» حذف شد' + (r.deleted ? ' · ' + fa(r.deleted) + ' سؤال هم حذف شد' : r.unassigned ? ' · ' + fa(r.unassigned) + ' سؤال بدون ' + (del.kind === 'chapter' ? 'فصل' : 'موضوع') + ' موند' : ''));
          setDel(null);
          onChanged();
        } catch (e) {
          fail(e);
        }
      }}
      body={
        del.kind === 'lesson' && del.grade ? (
          <>فقط فصل‌ها و موضوع‌های این درس در پایه‌ی <b>{del.grade}</b> حذف می‌شن{del.questions ? <>، اما حذف درس دارای سؤال مجاز نیست</> : ''}. این درس در پایه‌های دیگه دست نمی‌خوره و در اپ هم برای پایه‌ی {del.grade} دیگه نشون داده نمی‌شه.</>
        ) : del.kind === 'lesson' ? (
          <>این درس با همه‌ی فصل‌ها و موضوع‌هاش در همه‌ی مقطع‌ها حذف می‌شه{del.questions ? <>، اما حذف درس دارای سؤال مجاز نیست</> : ''}. برای حذف فقط از یک پایه، از ستون «درس» پایین همین صفحه استفاده کن.</>
        ) : del.kind === 'chapter' ? (
          <>این فصل با موضوع‌هاش حذف می‌شه.{del.questions ? <> {fa(del.questions)} سؤالش در بانک می‌مونن ولی دیگه فصل ندارن.</> : null}</>
        ) : (
          <>این موضوع حذف می‌شه.{del.questions ? <> {fa(del.questions)} سؤالش در بانک می‌مونن ولی دیگه موضوع ندارن.</> : null}</>
        )
      }
    />
  ) : null;
  return { move, ask: setDel, rename: askRename, dialog: <>{dialog}{renameDialog}</> };
}

/** Fields (رشته), active grades and which lessons belong to which field: drives sign-up and the app's builder. */
function TaxonomyPanel({ struct, canBank, onChanged }: { struct: StructData; canBank: boolean; onChanged: () => void }) {
  const { toast, fail } = useAdmin();
  const [t, setT] = useState<Taxonomy>(struct.taxonomy);
  const [nf, setNf] = useState('');
  const [nl, setNl] = useState('');
  useEffect(() => setT(struct.taxonomy), [struct.taxonomy]);
  const dirty = JSON.stringify(t) !== JSON.stringify(struct.taxonomy);
  const saveTax = async () => {
    try {
      await put('/structure/taxonomy', t);
      toast('رشته‌ها و مقطع‌ها ذخیره شد · ثبت‌نام و اپ همین الان از این‌ها استفاده می‌کنن');
      onChanged();
    } catch (e) {
      fail(e);
    }
  };
  const addField = () => {
    const v = nf.trim();
    if (!v) return;
    if (t.fields.includes(v)) return toast('این رشته وجود داره');
    setT({ ...t, fields: [...t.fields, v] });
    setNf('');
  };
  const setLessonFields = async (lesson: string, fields: string[]) => {
    try {
      await put('/structure/lessons/fields', { lesson, fields });
      onChanged();
    } catch (e) {
      fail(e);
    }
  };
  const addLesson = async () => {
    const v = nl.trim();
    if (!v) return toast('اسم درس رو بنویس');
    try {
      await post('/structure/lessons', { name: v, fields: [] });
      setNl('');
      toast('درس «' + v + '» اضافه شد');
      onChanged();
    } catch (e) {
      fail(e);
    }
  };
  const ops = useStructureOps(onChanged);
  const moveField = (f: string, d: -1 | 1) => {
    const i = t.fields.indexOf(f);
    const k = i + d;
    if (k < 0 || k >= t.fields.length) return;
    const fs = [...t.fields];
    [fs[i], fs[k]] = [fs[k]!, fs[i]!];
    setT({ ...t, fields: fs });
  };
  const lessonQuestions = (l: string) => struct.tree.filter((n) => n.lesson === l).reduce((a, n) => a + n.questions, 0);
  const chip = (label: string, on: boolean, onClick?: () => void, onRemove?: () => void) => (
    <span key={label} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: 30, padding: '0 12px', borderRadius: 15, fontSize: 13, fontWeight: 600, background: on ? 'rgba(194,49,116,.1)' : 'rgba(42,31,45,.05)', color: on ? '#A52862' : '#6E5F6F', cursor: onClick && canBank ? 'pointer' : 'default' }} onClick={canBank ? onClick : undefined}>
      {on ? <Icon name="check" size={15} /> : null}
      {label}
      {onRemove && canBank ? <button aria-label={'حذف ' + label} onClick={(e) => (e.stopPropagation(), onRemove())} style={{ border: 0, background: 'transparent', color: '#9A2E48', cursor: 'pointer', display: 'flex', padding: 0 }}><Icon name="close" size={15} /></button> : null}
    </span>
  );
  return (
    <div style={{ ...card, padding: 18, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <div style={{ fontSize: 15, fontWeight: 800 }}>رشته‌ها و مقطع‌ها</div>
        <div style={{ fontSize: 12.5, color: '#6E5F6F', lineHeight: 1.9 }}>همین‌ها توی فرم ثبت‌نام اپ نشون داده می‌شن. هر درس فقط برای رشته‌هایی که تیک خورده دیده می‌شه (بدون تیک = همه‌ی رشته‌ها).</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 700 }}>رشته‌ها</div>
        <div style={{ fontSize: 12, color: '#857685', marginTop: -4 }}>ترتیب همین‌جا ترتیب نمایش رشته‌ها توی اپه.</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {t.fields.map((f, i) => {
            const tb: React.CSSProperties = { height: 30, border: 0, borderRadius: 9, background: '#fff', boxShadow: '0 0 0 1px rgba(42,31,45,.1)', color: '#4E4250', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3, padding: '0 9px', fontSize: 12.5, fontWeight: 600, whiteSpace: 'nowrap' };
            return (
              <div key={f} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '8px 10px', borderRadius: 12, background: 'rgba(194,49,116,.05)' }}>
                <span style={{ flex: 1, minWidth: 90, fontSize: 14.5, fontWeight: 700, color: '#A52862' }}>{fa(i + 1)}. {f}</span>
                {canBank ? (
                  <span style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    {struct.taxonomy.fields.includes(f) ? <button aria-label={'ویرایش اسم ' + f} onClick={() => ops.rename({ kind: 'field', name: f })} style={tb}><Icon name="edit" size={15} />تغییر اسم</button> : null}
                    <button aria-label={'جابه‌جایی ' + f + ' به راست'} disabled={i === 0} onClick={() => moveField(f, -1)} style={{ ...tb, opacity: i === 0 ? 0.35 : 1 }}><Icon name="arrow_upward" size={15} />بالاتر</button>
                    <button aria-label={'جابه‌جایی ' + f + ' به چپ'} disabled={i === t.fields.length - 1} onClick={() => moveField(f, 1)} style={{ ...tb, opacity: i === t.fields.length - 1 ? 0.35 : 1 }}><Icon name="arrow_downward" size={15} />پایین‌تر</button>
                    {t.fields.length > 1 ? <button aria-label={'حذف ' + f} onClick={() => setT({ ...t, fields: t.fields.filter((x) => x !== f) })} style={{ ...tb, color: '#9A2E48', boxShadow: '0 0 0 1px rgba(154,46,72,.25)' }}><Icon name="delete" size={15} />حذف</button> : null}
                  </span>
                ) : null}
              </div>
            );
          })}
          {canBank ? (
            <span style={{ display: 'flex', gap: 6 }}>
              <input value={nf} onChange={(e) => setNf(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addField()} placeholder="اسم رشته‌ی جدید (مثلاً انسانی)" maxLength={30} style={{ ...input, height: 40 }} />
              <button onClick={addField} style={{ ...btnGhost, height: 40, padding: '0 14px' }}><Icon name="add" size={17} />افزودن رشته</button>
            </span>
          ) : null}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 700 }}>مقطع‌های فعال در ثبت‌نام و ساخت آزمون</div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {GRADES.map((g) => chip(g, t.grades.includes(g), () => {
            const on = t.grades.includes(g);
            if (on && t.grades.length === 1) return toast('حداقل یه مقطع باید فعال باشه');
            setT({ ...t, grades: GRADES.filter((x) => (x === g ? !on : t.grades.includes(x))) });
          }))}
          {chip('فارغ‌التحصیل', t.graduate, () => setT({ ...t, graduate: !t.graduate }))}
        </div>
      </div>
      {canBank && dirty ? (
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={saveTax} style={btnPrimary}>ذخیره‌ی رشته‌ها و مقطع‌ها</button>
          <button onClick={() => setT(struct.taxonomy)} style={btnGhost}>انصراف</button>
        </div>
      ) : null}
      <div>
        <div style={{ fontSize: 13, fontWeight: 700 }}>درس‌ها و رشته‌هاشون</div>
        <div style={{ fontSize: 12, color: '#857685', lineHeight: 1.8 }}>روی اسم رشته‌ها بزن تا تیک بخوره: این درس فقط برای رشته‌های تیک‌خورده نشون داده می‌شه. بدون تیک = برای همه‌ی رشته‌ها.</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 0, borderRadius: 14, boxShadow: 'inset 0 0 0 1px rgba(42,31,45,.08)', overflow: 'hidden', marginTop: -8 }}>
        {struct.lessons.map((l, li) => {
          const lf = struct.lessonFields[l] ?? [];
          return (
            <div key={l} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderBottom: '1px solid rgba(42,31,45,.06)', flexWrap: 'wrap' }}>
              <div style={{ width: 140, fontSize: 14.5, fontWeight: 700 }}>{l}</div>
              <div style={{ flex: 1, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {struct.taxonomy.fields.map((f) => chip(f, lf.includes(f), () => setLessonFields(l, lf.includes(f) ? lf.filter((x) => x !== f) : [...lf, f])))}
                {!lf.length ? <span style={{ fontSize: 12, color: '#857685' }}>برای همه‌ی رشته‌ها</span> : null}
              </div>
              {canBank ? <div style={{ width: '100%' }}><ItemTools label={l} first={li === 0} last={li === struct.lessons.length - 1} onMove={(d) => ops.move('lesson', d, undefined, l)} onRename={() => ops.rename({ kind: 'lesson', name: l })} onDelete={lessonQuestions(l) ? undefined : () => ops.ask({ kind: 'lesson', name: l, questions: 0 })} /></div> : null}
            </div>
          );
        })}
        {canBank ? (
          <div style={{ display: 'flex', gap: 8, padding: '10px 14px', alignItems: 'center' }}>
            <input value={nl} onChange={(e) => setNl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addLesson()} placeholder="درس جدید (مثلاً ادبیات)" maxLength={40} style={{ ...input, height: 34, maxWidth: 260 }} />
            <button onClick={addLesson} style={{ ...btnGhost, height: 34 }}><Icon name="add" size={17} />افزودن درس</button>
          </div>
        ) : null}
      </div>
      {ops.dialog}
    </div>
  );
}

function Structure({ struct, canBank, onChanged }: { struct: StructData; canBank: boolean; onChanged: () => void }) {
  const { toast, fail } = useAdmin();
  const [g, setG] = useState('یازدهم');
  const [l, setL] = useState(struct.lessons[0] ?? '');
  const [c, setC] = useState<number | null>(null);
  const mobile = useMobile();
  const [adding, setAdding] = useState<null | 'c' | 't'>(null);
  const [val, setVal] = useState('');
  const [xl, setXl] = useState<null | 'field' | 'all'>(null);
  const ops = useStructureOps(onChanged);
  const node = struct.tree.find((n) => n.grade === g && n.lesson === l);
  const cur = node?.chapters.find((x) => x.id === c);
  const save = async (k: 'c' | 't') => {
    const v = val.trim();
    if (!v) return toast('اسم رو بنویس');
    try {
      if (k === 'c') {
        const r = await post<{ id: number }>('/structure/chapters', { grade: g, lesson: l, name: v });
        setC(r.id);
      } else await post('/structure/topics', { chapterId: c, name: v });
      toast('«' + v + '» اضافه شد');
      setAdding(null);
      onChanged();
    } catch (e) {
      fail(e);
    }
  };
  // the tools show under the selected lesson / chapter (topics can't be selected: theirs always show)
  const item = (key: string | number, label: string, sub: string, on: boolean, onClick?: () => void, tools?: React.ReactNode) => (
    <div key={key} className="hov" onClick={onClick} role={onClick ? 'button' : undefined} style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: mobile ? '12px 12px' : '9px 10px', borderRadius: 12, background: on ? 'rgba(194,49,116,.08)' : 'transparent', boxShadow: on ? 'inset 0 0 0 1px rgba(194,49,116,.18)' : 'none', color: on ? '#A52862' : '#2A1F2D', cursor: onClick ? 'pointer' : 'default', textAlign: 'right' }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
          <span style={{ fontSize: 14.5, fontWeight: 600 }}>{label}</span>
          <span style={{ fontSize: 11.5, color: '#857685' }}>{sub}</span>
        </span>
        {onClick ? <Icon name="chevron_left" size={18} color={on ? '#C23174' : '#B9AEBA'} /> : null}
      </span>
      {canBank && (on || !onClick) ? tools : null}
    </div>
  );
  const toCol = (k: 'c' | 't') => mobile && setTimeout(() => document.querySelector(`[data-col=${k}]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  const col = (title: string, sub: string, items: React.ReactNode[], empty: string, k: 'l' | 'c' | 't') => (
    <div data-col={k} style={{ ...card, padding: 8, display: 'flex', flexDirection: 'column', gap: 2, minHeight: mobile ? 0 : 360, scrollMarginTop: 76 }}>
      <div style={{ padding: '8px 10px 10px' }}>
        <div style={{ fontSize: 12, color: '#857685' }}>{sub}</div>
        <div style={{ fontSize: 15, fontWeight: 700 }}>{mobile ? { l: '۱. ', c: '۲. ', t: '۳. ' }[k] : ''}{title}</div>
        {canBank && k !== 't' ? <div style={{ fontSize: 11.5, color: '#857685', marginTop: 2 }}>روی هر {title} بزن تا {k === 'l' ? 'فصل‌هاش' : 'موضوع‌هاش'} بیاد و دکمه‌های تغییر اسم، جابه‌جایی و حذفش رو ببینی.</div> : null}
      </div>
      {items}
      {!items.length ? <div style={{ padding: '16px 10px', fontSize: 13, color: '#857685' }}>{empty}</div> : null}
      {k !== 'l' && adding === k ? (
        <div style={{ display: 'flex', gap: 6, padding: 6 }}>
          <input autoFocus value={val} onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save(k)} placeholder={'اسم ' + title} style={{ ...input, height: 34 }} />
          <button onClick={() => save(k)} style={{ ...btnPrimary, height: 34, padding: '0 14px' }}>افزودن</button>
        </div>
      ) : null}
      {canBank && k !== 'l' && adding !== k && (k !== 't' || cur) ? (
        <button onClick={() => (setAdding(k), setVal(''))} style={{ ...linkBtn, marginTop: 'auto', padding: '0 10px' }}><Icon name="add" size={18} />افزودن {title}</button>
      ) : null}
    </div>
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <TaxonomyPanel struct={struct} canBank={canBank} onChanged={onChanged} />
      <MetaPanel key={JSON.stringify(struct.meta)} meta={struct.meta} canBank={canBank} onSave={async (m) => {
        try {
          await put('/structure/meta', m);
          toast('منبع‌ها و سال‌ها ذخیره شد');
          onChanged();
        } catch (e) {
          fail(e);
        }
      }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Seg items={GRADES.map((x) => [x, x] as [string, string])} value={g} onChange={(x) => (setG(x), setC(null), setAdding(null))} />
        <div style={{ flex: 1 }} />
        {canBank ? (
          <>
            <button onClick={() => setXl('field')} style={btnGhost}><Icon name="upload_file" size={18} />اکسل یک رشته</button>
            <button onClick={() => setXl('all')} style={btnGhost}><Icon name="upload_file" size={18} />اکسل کل ساختار</button>
          </>
        ) : null}
      </div>
      <div data-cols style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 14 }}>
        {col('درس', g, struct.lessons.map((x, i) => {
          const n = struct.tree.find((t) => t.grade === g && t.lesson === x);
          const all = struct.tree.filter((t) => t.lesson === x).reduce((a, t) => a + t.questions, 0);
          return item(x, x, fa(n?.chapters.length ?? 0) + ' فصل · ' + fa(n?.questions ?? 0) + ' سؤال', l === x, () => (setL(x), setC(null), setAdding(null), toCol('c')),
            <ItemTools label={x + ' ' + g} first={i === 0} last={i === struct.lessons.length - 1} onMove={(d) => ops.move('lesson', d, undefined, x)} onRename={() => ops.rename({ kind: 'lesson', name: x })} onDelete={n?.questions ? undefined : () => ops.ask({ kind: 'lesson', name: x, grade: g, questions: 0 })} />);
        }), '', 'l')}
        {col('فصل', l, (node?.chapters ?? []).map((x, i, arr) => item(x.id, x.name, fa(x.topics.length) + ' موضوع · ' + fa(x.questions) + ' سؤال', c === x.id, () => (setC(x.id), setAdding(null), toCol('t')),
          <ItemTools label={x.name} first={i === 0} last={i === arr.length - 1} onMove={(d) => ops.move('chapter', d, x.id)} onRename={() => ops.rename({ kind: 'chapter', id: x.id, name: x.name })} onDelete={() => ops.ask({ kind: 'chapter', id: x.id, name: x.name, questions: x.questions })} />)), 'فصلی تعریف نشده', 'c')}
        {col('موضوع', cur?.name ?? '', (cur?.topics ?? []).map((t, i, arr) => item(t.id, t.name, fa(t.questions) + ' سؤال', false, undefined,
          <ItemTools label={t.name} first={i === 0} last={i === arr.length - 1} onMove={(d) => ops.move('topic', d, t.id)} onRename={() => ops.rename({ kind: 'topic', id: t.id, name: t.name })} onDelete={() => ops.ask({ kind: 'topic', id: t.id, name: t.name, questions: t.questions })} />)), cur ? 'موضوعی تعریف نشده' : 'یه فصل انتخاب کن', 't')}
      </div>
      {xl ? <ExcelModal kind="structure" mode={xl} fields={struct.taxonomy.fields} onClose={() => setXl(null)} onDone={() => (setXl(null), onChanged())} /> : null}
      {ops.dialog}
    </div>
  );
}

interface ScoringData { lessons: { name: string; seconds: number; accPts: number; spdPts: number }[]; gradeWeights: Record<string, number>; difficultyWeights: Record<string, number> }
function Scoring({ canBank, lessons }: { canBank: boolean; lessons: string[] }) {
  const { toast, fail } = useAdmin();
  const [d, setD] = useState<ScoringData | null>(null);
  const [dwTxt, setDwTxt] = useState<Record<string, string>>({});
  const [sim, setSim] = useState({ grade: COMBO_GRADE as string, lessons: [] as string[], n: 20 });
  const [simRes, setSimRes] = useState<null | { alloc: { grade: string; want: number; got: number; pool: number }[]; total: number; lessons: { lesson: string; n: number; seconds: number }[]; sample: { text: string; grade: string; lesson: string }[] }>(null);
  useEffect(() => {
    get<ScoringData>('/settings/scoring').then((x) => (setD(x), setDwTxt(Object.fromEntries(Object.entries(x.difficultyWeights).map(([k, v]) => [k, fa(v)]))))).catch(fail);
  }, [fail]);
  if (!d) return null;
  const num = (s: string) => parseInt(en(s).replace(/\D/g, '')) || 0;
  const setL = (name: string, o: Partial<ScoringData['lessons'][number]>) => setD({ ...d, lessons: d.lessons.map((l) => (l.name === name ? { ...l, ...o } : l)) });
  const setW = (g: string, v: number) => !isNaN(v) && setD({ ...d, gradeWeights: rebalanceWeights(d.gradeWeights as Record<string, number>, g, v) });
  const wSum = GRADES.reduce((a, g) => a + (d.gradeWeights[g] ?? 0), 0);
  const save = async () => {
    try {
      await put('/settings/scoring', d);
      toast('زمان‌ها و وزن‌ها ذخیره شد · آزمون‌های جدید از این تنظیمات استفاده می‌کنن');
    } catch (e) {
      fail(e);
    }
  };
  const runSim = async () => {
    try {
      setSimRes(await post('/simulate', sim));
    } catch (e) {
      fail(e);
    }
  };
  const smallIn: React.CSSProperties = { ...input, height: 34, textAlign: 'center' };
  const secOf = (l: string) => d.lessons.find((x) => x.name === l)?.seconds ?? 72;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ ...card, padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ fontSize: 17, fontWeight: 700, letterSpacing: -0.2 }}>زمان و امتیاز هر سؤال به تفکیک درس</div>
        <div style={{ fontSize: 13, color: '#6E5F6F', marginBottom: 10 }}>زمان آزمون = جمع زمان سؤال‌ها بر اساس درس هر سؤال. امتیاز دقت = پاسخ‌های درست × عدد ستون دقت. امتیاز سرعت = پاسخ‌های درست × عدد ستون سرعت × ضریب سرعت (اگه آزمون در نصف زمان استاندارد یا کمتر تموم بشه کامل، و اگه به زمان استاندارد برسه صفر). امتیاز کل = دقت + سرعت؛ توی کارنامه، عملکرد، پروفایل و لیدربورد اپ نمایش داده می‌شه.</div>
        {d.lessons.map((r) => (
          <div key={r.name} style={{ display: 'flex', alignItems: 'center', gap: 14, rowGap: 8, flexWrap: 'wrap', padding: '10px 0', borderTop: '1px solid rgba(42,31,45,.07)' }}>
            <span style={{ flex: 1, minWidth: 150, fontSize: 14, fontWeight: 600 }}>{r.name}</span>
            <span style={{ fontSize: 12, color: '#857685' }}>آزمون ۲۰ سؤالی: {mmss(r.seconds * 20)}</span>
            {([['accPts', 'دقت', 1000], ['spdPts', 'سرعت', 1000], ['seconds', 'ثانیه', 600]] as const).map(([k, lb, mx]) => (
              <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 6, width: 130, flex: '1 1 90px', maxWidth: 160 }}>
                <input value={fa(r[k])} disabled={!canBank} onChange={(e) => setL(r.name, { [k]: Math.min(mx, num(e.target.value)) })} inputMode="numeric" style={smallIn} />
                <span style={{ fontSize: 12.5, color: '#857685', whiteSpace: 'nowrap' }}>{lb}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div style={{ ...card, padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 700 }}>وزن سطح دشواری</div>
          <div style={{ fontSize: 13, color: '#6E5F6F' }}>امتیاز دقت هر پاسخ درست در این ضریب ضرب می‌شه. دانش‌آموز سطح دشواری و ضریب رو موقع آزمون کنار هر سؤال می‌بینه.</div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 10 }}>
          {DIFFICULTIES.map((l) => {
            const v = d.difficultyWeights[l] ?? 1;
            return (
              <label key={l} style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 12, borderRadius: 14, background: '#FAF6F9' }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{l}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 13, color: '#857685' }}>×</span>
                  <input
                    value={dwTxt[l] ?? ''}
                    disabled={!canBank}
                    inputMode="decimal"
                    onChange={(e) => {
                      setDwTxt({ ...dwTxt, [l]: e.target.value });
                      const n = parseFloat(en(e.target.value));
                      if (!isNaN(n)) setD({ ...d, difficultyWeights: { ...d.difficultyWeights, [l]: Math.min(5, Math.max(0, n)) } });
                    }}
                    style={{ ...input, height: 36, background: '#fff', padding: '0 10px', textAlign: 'center' }}
                  />
                </div>
                <span style={{ fontSize: 11.5, color: '#857685' }}>مثال: زیست ۲۰ × {fa(v)} = {fa(Math.round(20 * v * 10) / 10)} امتیاز</span>
              </label>
            );
          })}
        </div>
        <div style={{ fontSize: 12, color: '#857685' }}>سؤال‌های «نامشخص» با ضریب ×۱ حساب می‌شن.</div>
      </div>
      <div style={{ ...card, padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 17, fontWeight: 700, letterSpacing: -0.2 }}>وزن مقاطع در آزمون ترکیبی</div>
            <div style={{ fontSize: 13, color: '#6E5F6F' }}>با تغییر یکی، بقیه به نسبت تنظیم می‌شن تا جمع ۱۰۰٪ بمونه. جمع فعلی: {fa(wSum.toFixed(2))}٪</div>
          </div>
          {canBank ? <button onClick={() => setD({ ...d, gradeWeights: { 'دهم': 33.33, 'یازدهم': 33.33, 'دوازدهم': 33.34 } })} style={linkBtn}>برگشت به ۳۳٫۳۳٪</button> : null}
        </div>
        {GRADES.map((g) => (
          <div key={g} style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <span style={{ width: 70, fontSize: 14, fontWeight: 500 }}>{g}</span>
            <input type="range" min={0} max={100} step={0.01} disabled={!canBank} value={d.gradeWeights[g] ?? 0} onChange={(e) => setW(g, parseFloat(e.target.value))} style={{ flex: 1 }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: 96 }}>
              <input value={fa((d.gradeWeights[g] ?? 0).toFixed(2))} disabled={!canBank} onChange={(e) => setW(g, parseFloat(en(e.target.value)))} style={{ ...input, height: 32, textAlign: 'center', fontSize: 13 }} />
              <span style={{ fontSize: 12.5, color: '#857685' }}>٪</span>
            </div>
          </div>
        ))}
      </div>
      <div style={{ ...card, padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 700, letterSpacing: -0.2 }}>شبیه‌ساز موتور آزمون</div>
          <div style={{ fontSize: 13, color: '#6E5F6F' }}>سؤال‌ها به نسبت وزن مقطع‌ها از بانک به‌صورت تصادفی انتخاب می‌شن. زمان آزمون از روی درس هر سؤال حساب می‌شه.</div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <Seg items={[...GRADES, COMBO_GRADE].map((x) => [x, x] as [string, string])} value={sim.grade} onChange={(grade) => setSim({ ...sim, grade })} />
          <MultiFilter label="درس" options={lessons} value={sim.lessons} onChange={(ls) => setSim({ ...sim, lessons: ls })} />
          <Seg items={[10, 20, 30, 40].map((n) => [String(n), fa(n)] as [string, string])} value={String(sim.n)} onChange={(n) => setSim({ ...sim, n: +n })} />
          <button onClick={runSim} style={btnGhost}><Icon name="play_arrow" size={18} />اجرای شبیه‌ساز</button>
        </div>
        {simRes ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 14px', borderRadius: 14, background: '#FAF6F9' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5 }}>
              <b>{fa(simRes.alloc.reduce((a, x) => a + x.got, 0))} سؤال · {sim.grade} · {sim.lessons.length ? sim.lessons.join('، ') : 'همه‌ی درس‌ها'}</b>
              <span>زمان آزمون: <b>{mmss(simRes.total)}</b></span>
            </div>
            {simRes.alloc.map((a) => (
              <div key={a.grade} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13 }}>
                <span style={{ width: 70 }}>{a.grade}</span>
                <div style={{ flex: 1, height: 6, borderRadius: 3, background: 'rgba(42,31,45,.07)', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: (sim.n ? (a.got / sim.n) * 100 : 0) + '%', background: a.got < a.want ? '#E0A82E' : '#C23174' }} />
                </div>
                <span style={{ width: 110, textAlign: 'left' }}>{fa(a.got) + (a.got < a.want ? ' از ' + fa(a.want) : '')} سؤال</span>
              </div>
            ))}
            {simRes.alloc.some((a) => a.got < a.want) ? (
              <div style={{ fontSize: 12.5, color: '#8A5A10', display: 'flex', gap: 6, alignItems: 'center' }}>
                <Icon name="warning" size={17} />
                {simRes.alloc.filter((a) => a.got < a.want).map((a) => a.grade + ': فقط ' + fa(a.pool) + ' سؤال در بانک').join(' · ')}
              </div>
            ) : null}
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12.5, color: '#6E5F6F' }}>
              {simRes.lessons.map((x) => <span key={x.lesson}>{x.lesson}: {fa(x.n)} سؤال · {mmss(x.n * secOf(x.lesson))}</span>)}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {simRes.sample.map((x, i) => (
                <div key={i} style={{ fontSize: 12.5, display: 'flex', gap: 8 }}>
                  <span style={{ color: '#857685' }}>{fa(i + 1)}</span>
                  <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{plainText(x.text)}</span>
                  <span style={{ color: '#857685', whiteSpace: 'nowrap' }}>{x.grade} · {x.lesson}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      {canBank ? (
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button onClick={save} style={btnPrimary}>ذخیره‌ی تنظیمات آزمون</button>
        </div>
      ) : null}
    </div>
  );
}
