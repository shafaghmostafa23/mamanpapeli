// «منبع» and «سال» of a question: pickers for the question forms, and the panel that edits the lists
// (in «ساختار تحصیلی»). A source typed for a question, or a year added there, joins the list on save.
import React, { useState } from 'react';
import { fa, normSource, normYear, normYears } from '@mp/shared';
import { Icon, btnGhost, btnPrimary, card, input } from './ui';

export interface QuestionMeta { sources: string[]; years: string[] }

const chipBase: React.CSSProperties = { height: 34, padding: '0 12px', borderRadius: 17, border: 0, fontSize: 13.5, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' };
const chipOn: React.CSSProperties = { ...chipBase, background: '#C23174', color: '#fff' };
const chipOff: React.CSSProperties = { ...chipBase, background: '#fff', color: '#2A1F2D', boxShadow: '0 0 0 1px rgba(42,31,45,.14)' };
const hint: React.CSSProperties = { fontSize: 12, color: '#857685', lineHeight: 1.8 };

/** Source: type anything, or tap one of the saved ones. */
export function SourcePicker({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: string[] }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder="مثلاً کنکور سراسری، قلم‌چی، تألیفی…" maxLength={60} style={input} />
      {options.length ? (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {options.map((o) => {
            const on = normSource(value) === o;
            return (
              <button key={o} type="button" onClick={() => onChange(on ? '' : o)} style={on ? chipOn : chipOff}>
                {on ? <Icon name="check" size={16} /> : null}{o}
              </button>
            );
          })}
        </div>
      ) : null}
      <div style={hint}>یکی از منبع‌ها رو بزن یا اسم منبع رو خودت بنویس. منبع جدید خودش به لیست اضافه می‌شه.</div>
    </div>
  );
}

/** Years: tap any number of the saved years, or type a new one. */
export function YearsPicker({ value, onChange, options }: { value: string[]; onChange: (v: string[]) => void; options: string[] }) {
  const [t, setT] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const all = normYears([...options, ...value]);
  const add = () => {
    const y = normYear(t);
    if (!y) return setErr('سال رو چهار رقمی بنویس، مثلاً ۱۴۰۲ (یا دو رقمی: ۹۸).');
    onChange(normYears([...value, y]));
    setT('');
    setErr(null);
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {all.map((y) => {
          const on = value.includes(y);
          return (
            <button key={y} type="button" onClick={() => onChange(on ? value.filter((x) => x !== y) : normYears([...value, y]))} style={on ? chipOn : chipOff}>
              {on ? <Icon name="check" size={16} /> : null}{fa(y)}
            </button>
          );
        })}
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <input value={t} onChange={(e) => (setT(e.target.value), setErr(null))} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} placeholder="سال دیگه (مثلاً ۱۳۹۵)" inputMode="numeric" maxLength={4} style={{ ...input, maxWidth: 200 }} />
        <button type="button" onClick={add} style={{ ...btnGhost, height: 40 }}><Icon name="add" size={17} />افزودن سال</button>
      </div>
      {err ? <div style={{ fontSize: 12.5, color: '#9A2E48' }}>{err}</div> : null}
      <div style={hint}>
        {value.length ? <>انتخاب‌شده: <b>{value.map((y) => fa(y)).join('، ')}</b>. </> : <>هیچ سالی انتخاب نشده (اختیاری). </>}
        اگه سؤال توی چند سال اومده، همه‌ی اون سال‌ها رو بزن.
      </div>
    </div>
  );
}

/** «منبع‌ها و سال‌ها»: the lists offered for questions and to students when they build an exam. */
export function MetaPanel({ meta, canBank, onSave }: { meta: QuestionMeta; canBank: boolean; onSave: (m: QuestionMeta) => Promise<void> }) {
  const [m, setM] = useState(meta);
  const [src, setSrc] = useState('');
  const [yr, setYr] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(m) !== JSON.stringify(meta);
  const addSrc = () => {
    const s = normSource(src);
    if (!s) return;
    if (!m.sources.includes(s)) setM({ ...m, sources: [...m.sources, s] });
    setSrc('');
  };
  const addYr = () => {
    const y = normYear(yr);
    if (!y) return setErr('سال رو چهار رقمی بنویس، مثلاً ۱۴۰۲.');
    setM({ ...m, years: normYears([...m.years, y]) });
    setYr('');
    setErr(null);
  };
  const delBtn: React.CSSProperties = { height: 26, border: 0, borderRadius: 8, padding: '0 7px', background: 'rgba(154,46,72,.08)', color: '#9A2E48', fontSize: 12, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 2 };
  return (
    <div style={{ ...card, padding: 18, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <div style={{ fontSize: 15, fontWeight: 800 }}>منبع‌ها و سال‌های سؤال</div>
        <div style={hint}>این‌ها موقع ساختن سؤال (دستی یا از PDF) پیشنهاد می‌شن، و دانش‌آموز موقع ساختن آزمون می‌تونه با همین‌ها فیلتر کنه. منبع یا سالی که موقع ساختن سؤال بنویسی هم خودش این‌جا اضافه می‌شه.</div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700 }}>منبع‌ها</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {m.sources.map((s) => (
            <div key={s} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', borderRadius: 10, background: '#FAF6F9' }}>
              <span style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>{s}</span>
              {canBank ? <button type="button" onClick={() => setM({ ...m, sources: m.sources.filter((x) => x !== s) })} style={delBtn}><Icon name="delete" size={15} />حذف از لیست</button> : null}
            </div>
          ))}
          {!m.sources.length ? <div style={hint}>هنوز منبعی نیست.</div> : null}
        </div>
        {canBank ? (
          <div style={{ display: 'flex', gap: 6 }}>
            <input value={src} onChange={(e) => setSrc(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addSrc()} placeholder="منبع جدید (مثلاً آزمون قلم‌چی)" maxLength={60} style={input} />
            <button type="button" onClick={addSrc} style={{ ...btnGhost, height: 40 }}><Icon name="add" size={17} />افزودن منبع</button>
          </div>
        ) : null}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700 }}>سال‌ها</div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {m.years.map((y) => (
            <span key={y} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 34, padding: '0 6px 0 12px', borderRadius: 17, background: '#FAF6F9', boxShadow: '0 0 0 1px rgba(42,31,45,.08)', fontSize: 14, fontWeight: 700 }}>
              {fa(y)}
              {canBank ? <button type="button" aria-label={'حذف سال ' + fa(y)} onClick={() => setM({ ...m, years: m.years.filter((x) => x !== y) })} style={delBtn}>حذف</button> : null}
            </span>
          ))}
        </div>
        {canBank ? (
          <div style={{ display: 'flex', gap: 6 }}>
            <input value={yr} onChange={(e) => (setYr(e.target.value), setErr(null))} onKeyDown={(e) => e.key === 'Enter' && addYr()} placeholder="سال جدید (مثلاً ۱۴۰۶)" inputMode="numeric" maxLength={4} style={{ ...input, maxWidth: 220 }} />
            <button type="button" onClick={addYr} style={{ ...btnGhost, height: 40 }}><Icon name="add" size={17} />افزودن سال</button>
          </div>
        ) : null}
        {err ? <div style={{ fontSize: 12.5, color: '#9A2E48' }}>{err}</div> : null}
        <div style={hint}>سال‌ها خودشون از جدید به قدیم مرتب می‌شن. حذف یه سال از لیست، سال سؤال‌هایی که قبلاً ثبت شدن رو پاک نمی‌کنه.</div>
      </div>

      {canBank && dirty ? (
        <div style={{ display: 'flex', gap: 8 }}>
          <button disabled={busy} onClick={async () => { setBusy(true); try { await onSave(m); } finally { setBusy(false); } }} style={{ ...btnPrimary, opacity: busy ? 0.5 : 1 }}>ذخیره‌ی منبع‌ها و سال‌ها</button>
          <button onClick={() => setM(meta)} style={btnGhost}>انصراف</button>
        </div>
      ) : null}
    </div>
  );
}
