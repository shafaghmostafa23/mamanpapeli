// Admin UI kit — styles copied from the v4 prototype.
import React, { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { MONTHS, daysAgo, fa, j2g, toJalali, type JDate, type AvatarCrop } from '@mp/shared';

/** phone-sized screen (the panel switches to a one-column layout with a bottom tab bar) */
export const MOBILE_Q = '(max-width: 760px)';
export const isMobileNow = () => typeof window !== 'undefined' && window.matchMedia(MOBILE_Q).matches;
export function useMobile(): boolean {
  const [m, setM] = useState(isMobileNow);
  useEffect(() => {
    const q = window.matchMedia(MOBILE_Q);
    const h = () => setM(q.matches);
    q.addEventListener('change', h);
    return () => q.removeEventListener('change', h);
  }, []);
  return m;
}

export const card: CSSProperties = {
  background: '#fff',
  borderRadius: 20,
  border: '1px solid rgba(42,31,45,.05)',
  boxShadow: '0 1px 2px rgba(42,31,45,.03),0 10px 28px rgba(110,60,100,.05)',
};
export const btnBase: CSSProperties = {
  height: 36,
  border: 0,
  borderRadius: 14,
  fontSize: 13.5,
  fontWeight: 600,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 6,
  whiteSpace: 'nowrap',
};
export const btnPrimary: CSSProperties = { ...btnBase, padding: '0 18px', background: '#C23174', color: '#fff', boxShadow: '0 8px 18px rgba(194,49,116,.22)' };
export const btnGhost: CSSProperties = { ...btnBase, padding: '0 16px', background: 'rgba(42,31,45,.05)', color: '#2A1F2D' };
export const input: CSSProperties = {
  height: 40,
  border: 0,
  borderRadius: 10,
  background: 'rgba(42,31,45,.045)',
  padding: '0 12px',
  fontSize: 14,
  color: '#2A1F2D',
  outline: 'none',
  width: '100%',
};
export const label: CSSProperties = { fontSize: 12.5, fontWeight: 600, color: '#6E5F6F' };

export function Icon({ name, size = 20, color, w = 300, fill = 0, style }: { name: string; size?: number; color?: string; w?: number; fill?: 0 | 1; style?: CSSProperties }) {
  return (
    <span style={{ fontFamily: "'Material Symbols Rounded'", fontSize: size, lineHeight: 1, color, fontVariationSettings: `'wght' ${w},'FILL' ${fill}`, ...style }}>{name}</span>
  );
}

const AVB = ['#FCE1EC', '#E8DDF3', '#D9F0EC', '#FDE7C9'];
/** CSS background for a photo cropped like the student chose in the app (focal point + zoom). */
function cropBg(photo: string, size: number, c?: AvatarCrop | null) {
  if (!c) return `center / cover no-repeat url(${photo})`;
  const k = (size / Math.min(c.w, c.h)) * Math.max(1, c.z);
  const W = c.w * k;
  const H = c.h * k;
  const left = Math.min(0, Math.max(size - W, size / 2 - c.x * W));
  const top = Math.min(0, Math.max(size - H, size / 2 - c.y * H));
  return `${left}px ${top}px / ${W}px ${H}px no-repeat url(${photo})`;
}

export function Avatar({ name, photo, crop, i = 0, size = 38, font = 15 }: { name: string; photo?: string | null; crop?: AvatarCrop | null; i?: number; size?: number; font?: number }) {
  return (
    <div
      style={{
        flex: 'none',
        width: size,
        height: size,
        borderRadius: '50%',
        background: photo ? cropBg(photo, size, crop) : AVB[i % 4],
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontWeight: 600,
        fontSize: font,
        color: '#4E4250',
      }}
    >
      {photo ? '' : (name || '؟').trim()[0] || '؟'}
    </div>
  );
}

export function Seg<K extends string>({ items, value, onChange }: { items: [K, string][]; value: K; onChange: (k: K) => void }) {
  return (
    <div className="noscroll" style={{ display: 'inline-flex', maxWidth: '100%', overflowX: 'auto', background: 'rgba(194,49,116,.07)', borderRadius: 12, padding: 3, gap: 2 }}>
      {items.map(([k, l]) => {
        const on = k === value;
        return (
          <button
            key={k}
            onClick={() => onChange(k)}
            style={{ flex: 'none', height: 30, padding: '0 14px', border: 0, borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap', background: on ? '#fff' : 'transparent', color: on ? '#A52862' : '#6E5F6F', boxShadow: on ? '0 2px 8px rgba(194,49,116,.14)' : 'none', transition: 'all .15s' }}
          >
            {l}
          </button>
        );
      })}
    </div>
  );
}

export function Empty({ icon = 'inbox', text }: { icon?: string; text: string }) {
  return (
    <div style={{ padding: '48px 20px', textAlign: 'center', color: '#857685' }}>
      <Icon name={icon} size={36} color="#DABFEA" />
      <div style={{ fontSize: 14, marginTop: 8 }}>{text}</div>
    </div>
  );
}

// ---------- filter dropdowns ----------
export type DateVal = 'all' | '0' | '7' | '30' | '90' | { from: JDate; to: JDate };
const DR: [Exclude<DateVal, object>, string][] = [['all', 'همه‌ی زمان‌ها'], ['0', 'امروز'], ['7', '۷ روز اخیر'], ['30', '۳۰ روز اخیر'], ['90', '۳ ماه اخیر']];
const jDays = (j: JDate) => daysAgo(j2g(j.y, j.m, j.d));
export function inDate(v: DateVal, iso: string | null | undefined): boolean {
  if (v === 'all') return true;
  if (!iso) return false;
  const d = daysAgo(iso);
  if (typeof v === 'object') return d <= jDays(v.from) && d >= jDays(v.to);
  return d <= +v;
}
const jl = (j: JDate) => fa(j.d) + ' ' + MONTHS[j.m - 1] + (j.y !== toJalali(new Date()).y ? ' ' + fa(j.y) : '');

function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (ref.current && !ref.current.contains(t) && !t.closest?.('[data-pop]')) close();
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open, close]);
  return ref;
}

function FilterBtn({ label, value, on, onClick }: { label: string; value: string; on: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      style={{ height: 32, padding: '0 10px 0 12px', borderRadius: 14, border: 0, background: on ? 'rgba(194,49,116,.1)' : '#fff', color: on ? '#A52862' : '#2A1F2D', boxShadow: on ? 'none' : '0 0 0 1px rgba(42,31,45,.1)', fontSize: 13, display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', whiteSpace: 'nowrap' }}
    >
      <span style={{ opacity: 0.65 }}>{label}:</span>
      <span style={{ fontWeight: 600 }}>{value}</span>
      <Icon name="expand_more" size={17} />
    </button>
  );
}
const popDesk: CSSProperties = { position: 'absolute', top: 38, right: 0, zIndex: 30, minWidth: 250, maxHeight: 340, overflow: 'auto', background: '#fff', borderRadius: 14, boxShadow: '0 18px 50px rgba(42,31,45,.16),0 0 0 .5px rgba(42,31,45,.08)', padding: 6, animation: 'adIn .15s ease' };
const popMob: CSSProperties = { position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 120, maxHeight: '70vh', overflow: 'auto', background: '#fff', borderRadius: '22px 22px 0 0', boxShadow: '0 -10px 40px rgba(42,31,45,.2)', padding: '10px 12px calc(16px + env(safe-area-inset-bottom))', animation: 'adUp .22s ease' };
/** a filter's list of choices: under the button on a computer, a sheet from the bottom on a phone */
function Pop({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const m = useMobile();
  if (!m) return <div style={popDesk}>{children}</div>;
  return createPortal(
    <>
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 119, background: 'rgba(42,31,45,.32)', animation: 'adFade .2s ease' }} />
      <div dir="rtl" data-pop style={popMob}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '4px 6px 10px' }}>
          <div style={{ flex: 1, fontSize: 16, fontWeight: 700 }}>{title}</div>
          <button onClick={onClose} style={{ ...btnPrimary, height: 34 }}>تأیید</button>
        </div>
        {children}
      </div>
    </>,
    document.body,
  );
}
function Opt({ label, on, radius, onClick }: { label: string; on: boolean; radius: string; onClick: () => void }) {
  return (
    <button className="hov2" onClick={onClick} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, minHeight: isMobileNow() ? 46 : 36, padding: '0 10px', border: 0, borderRadius: 9, background: 'transparent', cursor: 'pointer', textAlign: 'right', fontSize: 13.5, color: '#2A1F2D' }}>
      <span style={{ flex: 'none', width: 18, height: 18, borderRadius: radius, background: on ? '#C23174' : '#fff', boxShadow: `inset 0 0 0 1.5px ${on ? '#C23174' : 'rgba(42,31,45,.22)'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff' }}>
        <Icon name="check" size={14} w={700} />
      </span>
      <span style={{ whiteSpace: 'nowrap' }}>{label}</span>
    </button>
  );
}
const ClearBtn = ({ onClick }: { onClick: () => void }) => (
  <div style={{ borderTop: '1px solid rgba(42,31,45,.1)', marginTop: 4, paddingTop: 4 }}>
    <button onClick={onClick} style={{ width: '100%', height: 34, border: 0, background: 'transparent', color: '#C23174', fontSize: 13, fontWeight: 600, cursor: 'pointer', borderRadius: 9 }}>پاک کردن فیلتر</button>
  </div>
);

export function MultiFilter({ label: lb, options, value, onChange, labelOf }: { label: string; options: string[]; value: string[]; onChange: (v: string[]) => void; labelOf?: (s: string) => string }) {
  const [open, setOpen] = useState(false);
  const ref = useOutside(open, () => setOpen(false));
  const L = labelOf ?? ((x: string) => x);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <FilterBtn label={lb} value={value.length ? (value.length <= 2 ? value.map(L).join('، ') : fa(value.length) + ' مورد') : 'همه'} on={value.length > 0} onClick={() => setOpen(!open)} />
      {open ? (
        <Pop title={lb} onClose={() => setOpen(false)}>
          {options.map((o) => (
            <Opt key={o} label={L(o)} on={value.includes(o)} radius="5px" onClick={() => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o])} />
          ))}
          {value.length ? <ClearBtn onClick={() => (onChange([]), setOpen(false))} /> : null}
        </Pop>
      ) : null}
    </div>
  );
}

const selStyle: CSSProperties = { height: 32, border: 0, borderRadius: 8, background: 'rgba(42,31,45,.045)', padding: '0 6px', fontSize: 13, color: '#2A1F2D' };
export function DateFilter({ value, onChange, onError }: { value: DateVal; onChange: (v: DateVal) => void; onError: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const ref = useOutside(open, () => (setOpen(false), setCustom(false)));
  const obj = typeof value === 'object';
  const [cr, setCr] = useState<{ from: JDate; to: JDate }>(obj ? value : { from: toJalali(new Date(Date.now() - 30 * 864e5)), to: toJalali(new Date()) });
  const y0 = toJalali(new Date()).y;
  const row = (k: 'from' | 'to', l: string) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <span style={{ fontSize: 12.5, color: '#6E5F6F', width: 18 }}>{l}</span>
      <select value={cr[k].d} onChange={(e) => setCr({ ...cr, [k]: { ...cr[k], d: +e.target.value } })} style={selStyle}>
        {Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{fa(i + 1)}</option>)}
      </select>
      <select value={cr[k].m} onChange={(e) => setCr({ ...cr, [k]: { ...cr[k], m: +e.target.value } })} style={selStyle}>
        {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
      </select>
      <select value={cr[k].y} onChange={(e) => setCr({ ...cr, [k]: { ...cr[k], y: +e.target.value } })} style={selStyle}>
        {[y0 - 1, y0].map((y) => <option key={y} value={y}>{fa(y)}</option>)}
      </select>
    </div>
  );
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <FilterBtn label="تاریخ" value={obj ? jl(value.from) + ' تا ' + jl(value.to) : DR.find((d) => d[0] === value)![1]} on={value !== 'all'} onClick={() => (setOpen(!open), setCustom(obj))} />
      {open ? (
        <Pop title="تاریخ" onClose={() => (setOpen(false), setCustom(false))}>
          {DR.map(([k, l]) => <Opt key={k} label={l} on={value === k} radius="50%" onClick={() => (onChange(k), setOpen(false), setCustom(false))} />)}
          <Opt label="بازه‌ی دلخواه…" on={obj} radius="50%" onClick={() => setCustom(true)} />
          {custom ? (
            <div style={{ borderTop: '1px solid rgba(42,31,45,.1)', marginTop: 4, padding: '10px 6px 4px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {row('from', 'از')}
              {row('to', 'تا')}
              <button
                onClick={() => {
                  if (jDays(cr.from) < jDays(cr.to)) return onError('تاریخ شروع باید قبل از تاریخ پایان باشه');
                  onChange({ from: { ...cr.from }, to: { ...cr.to } });
                  setOpen(false);
                  setCustom(false);
                }}
                style={{ ...btnPrimary, height: 32 }}
              >
                اعمال بازه
              </button>
            </div>
          ) : null}
          {value !== 'all' ? <ClearBtn onClick={() => (onChange('all'), setOpen(false), setCustom(false))} /> : null}
        </Pop>
      ) : null}
    </div>
  );
}

export function FilterRow({ children }: { children: React.ReactNode }) {
  const m = useMobile();
  return <div className={m ? 'noscroll' : undefined} style={{ display: 'flex', gap: 8, flexWrap: m ? 'nowrap' : 'wrap', alignItems: 'center', ...(m ? { overflowX: 'auto', margin: '0 -14px', padding: '2px 14px', maxWidth: 'calc(100% + 28px)' } : {}) }}>{children}</div>;
}

// ---------- modal & toast ----------
/** Centered dialog: 22×24 padding, 14px gap, 30px close button (prototype modal). */
// open dialogs, innermost last: Escape closes only the top one
const dialogStack: symbol[] = [];
export function Dialog({ title, onClose, width = 440, children, err, footer }: { title: React.ReactNode; onClose: () => void; width?: number; children?: React.ReactNode; err?: string | null; footer?: React.ReactNode }) {
  const me = useRef(Symbol('dialog'));
  const m = useMobile();
  useEffect(() => {
    const id = me.current;
    dialogStack.push(id);
    return () => void dialogStack.splice(dialogStack.indexOf(id), 1);
  }, []);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && dialogStack[dialogStack.length - 1] === me.current && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  // rendered at the end of <body>: a dialog opened from inside another one still covers the screen
  return createPortal(
    <>
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(42,31,45,.32)', backdropFilter: 'blur(3px)', animation: 'adFade .2s ease' }} />
      <div role="dialog" dir="rtl" style={m
        ? { position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 101, maxHeight: 'calc(100dvh - 24px)', overflowY: 'auto', background: '#fff', borderRadius: '22px 22px 0 0', boxShadow: '0 -10px 40px rgba(42,31,45,.2)', padding: '18px 16px 0', display: 'flex', flexDirection: 'column', gap: 14, animation: 'adUp .25s cubic-bezier(.2,.8,.2,1)' }
        : { position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', zIndex: 101, width: `min(${width}px,calc(100vw - 32px))`, maxHeight: 'calc(100vh - 48px)', overflowY: 'auto', background: '#fff', borderRadius: 20, boxShadow: '0 30px 80px rgba(42,31,45,.22)', padding: '22px 24px', display: 'flex', flexDirection: 'column', gap: 14, animation: 'adPop .22s cubic-bezier(.2,.8,.2,1)' }}>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <div style={{ flex: 1, fontSize: 18, fontWeight: 700 }}>{title}</div>
          <button onClick={onClose} aria-label="بستن" style={{ width: m ? 38 : 30, height: m ? 38 : 30, flex: 'none', borderRadius: '50%', border: 0, background: 'rgba(42,31,45,.06)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#6E5F6F' }}>
            <Icon name="close" size={18} />
          </button>
        </div>
        {children}
        {err ? <div style={{ fontSize: 13, color: '#9A2E48' }}>{err}</div> : null}
        {footer ? (
          m ? (
            <div className="mfoot" style={{ position: 'sticky', bottom: 0, margin: '0 -16px', padding: '10px 16px calc(12px + env(safe-area-inset-bottom))', background: '#fff', borderTop: '1px solid rgba(42,31,45,.07)', display: 'flex', gap: 8, flexWrap: 'wrap-reverse' }}>{footer}</div>
          ) : (
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', paddingTop: 4 }}>{footer}</div>
          )
        ) : m ? <div style={{ height: 'calc(10px + env(safe-area-inset-bottom))', flex: 'none' }} /> : null}
      </div>
    </>,
    document.body,
  );
}
export function Labeled({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontSize: 12.5, color: '#6E5F6F' }}>{text}</span>
      {children}
    </label>
  );
}
export const linkBtn: CSSProperties = { height: 32, padding: '0 4px', border: 0, background: 'transparent', color: '#C23174', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' };

export function Toast({ msg }: { msg: string }) {
  return (
    <div style={{ position: 'fixed', left: '50%', bottom: isMobileNow() ? 'calc(84px + env(safe-area-inset-bottom))' : 28, transform: 'translateX(-50%)', zIndex: 130, background: 'rgba(29,29,31,.92)', backdropFilter: 'blur(20px)', color: '#fff', borderRadius: 14, padding: '11px 18px', fontSize: 13.5, boxShadow: '0 14px 34px rgba(42,31,45,.25)', animation: 'adToast .25s ease', maxWidth: 'calc(100vw - 40px)' }}>
      {msg}
    </div>
  );
}

/** Seg control used inside modals (full width, equal columns). */
export function SegFull<K extends string>({ items, value, onChange }: { items: [K, string][]; value: K; onChange: (k: K) => void }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${items.length},1fr)`, background: 'rgba(194,49,116,.07)', borderRadius: 12, padding: 3, gap: 2 }}>
      {items.map(([k, l]) => {
        const on = k === value;
        return (
          <button key={k} onClick={() => onChange(k)} style={{ height: 30, border: 0, borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap', background: on ? '#fff' : 'transparent', color: on ? '#A52862' : '#6E5F6F', boxShadow: on ? '0 2px 8px rgba(194,49,116,.14)' : 'none' }}>
            {l}
          </button>
        );
      })}
    </div>
  );
}
