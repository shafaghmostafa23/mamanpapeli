// Formula editor: a visual math field (MathLive) with ready-made buttons per lesson (math, physics,
// chemistry, the admin's own), the raw LaTeX beside it, and a live preview of the exact picture the
// app will show (rendered by the server as SVG). Saving gives a picture token that also keeps the
// LaTeX, so the formula can be opened and edited again.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MathfieldElement, convertLatexToMarkup } from 'mathlive';
import 'mathlive/static.css';
import { FORMULA_GROUPS, fa, imgToken, imgTokens, type FormulaGroup, type FormulaSnippets, type FormulaSnippet } from '@mp/shared';
import { ApiError, fileUrl, get, post, put, upload } from './api';
import { Dialog, Icon, btnGhost, btnPrimary, input, linkBtn } from './ui';
import { CropDialog } from './crop';

MathfieldElement.fontsDirectory = import.meta.env.BASE_URL + 'mathlive/fonts/';
MathfieldElement.soundsDirectory = null;

declare module 'react' {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      'math-field': React.DetailedHTMLProps<React.HTMLAttributes<MathfieldElement>, MathfieldElement>;
    }
  }
}

interface SnipRes { custom: Partial<FormulaSnippets>; all: FormulaSnippets }
let snipCache: SnipRes | null = null;

/** A button's face: its caption, or the formula itself drawn small. */
function SnipFace({ s }: { s: FormulaSnippet }) {
  const html = useMemo(() => {
    if (s.label) return null;
    try {
      return convertLatexToMarkup(s.tex.replace(/#[?@]/g, '\\square'));
    } catch {
      return null;
    }
  }, [s]);
  if (html) return <span dir="ltr" dangerouslySetInnerHTML={{ __html: html }} />;
  return <span>{s.label || s.tex}</span>;
}

export function FormulaDialog({ initial = '', crop, onSave, onClose }: { initial?: string; crop?: string | null; onSave: (token: string) => void; onClose: () => void }) {
  const mf = useRef<MathfieldElement | null>(null);
  const [tex, setTex] = useState(initial);
  const [tab, setTab] = useState<FormulaGroup>(/\\ce\{/.test(initial) ? 'chemistry' : /\\vec|\\mathrm/.test(initial) ? 'physics' : 'math');
  const [snips, setSnips] = useState<SnipRes | null>(snipCache);
  const [prev, setPrev] = useState<{ url: string; w: number; h: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!snipCache) void get<SnipRes>('/formula/snippets').then((r) => ((snipCache = r), setSnips(r))).catch(() => undefined);
  }, []);
  useEffect(() => {
    const el = mf.current;
    if (!el) return;
    el.value = initial;
    el.smartFence = true;
    el.mathVirtualKeyboardPolicy = 'manual';
    const on = () => setTex(el.value);
    el.addEventListener('input', on);
    setTimeout(() => el.focus(), 50);
    return () => el.removeEventListener('input', on);
  }, [initial]);

  // the exact picture the app will show
  useEffect(() => {
    if (!tex.trim()) return setPrev(null);
    const t = setTimeout(() => {
      post<{ path: string; w: number; h: number }>('/formula/render', { tex })
        .then((r) => (setPrev({ url: fileUrl('/uploads/' + r.path) ?? '', w: r.w, h: r.h }), setErr(null)))
        .catch((e) => (setPrev(null), setErr(e instanceof ApiError ? e.message : 'پیش‌نمایش ساخته نشد')));
    }, 450);
    return () => clearTimeout(t);
  }, [tex]);

  const insert = (s: string) => {
    const el = mf.current;
    if (!el) return;
    el.focus();
    el.executeCommand(['insert', s, { selectionMode: 'placeholder', focus: true }]);
    setTex(el.value);
  };
  const setCode = (v: string) => {
    setTex(v);
    if (mf.current) mf.current.value = v;
  };
  const saveSnips = async (custom: Partial<FormulaSnippets>) => {
    const r = await put<SnipRes>('/formula/snippets', custom);
    snipCache = r;
    setSnips(r);
  };
  const addMine = () => {
    if (!tex.trim() || !snips) return;
    const custom = { ...snips.custom, [tab]: [...(snips.custom[tab] ?? []), { tex: tex.trim() }] };
    void saveSnips(custom).catch(() => setErr('دکمه ذخیره نشد'));
  };
  const builtIn = (snips?.all[tab]?.length ?? 0) - (snips?.custom[tab]?.length ?? 0);
  const save = async () => {
    setBusy(true);
    try {
      const r = await post<{ token: string }>('/formula/render', { tex });
      onSave(r.token);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'فرمول ذخیره نشد');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="ویرایشگر فرمول"
      width={760}
      onClose={onClose}
      err={err}
      footer={
        <>
          <button onClick={onClose} style={btnGhost}>انصراف</button>
          <button onClick={save} disabled={!tex.trim() || busy} style={{ ...btnPrimary, opacity: !tex.trim() || busy ? 0.5 : 1 }}>ذخیره‌ی فرمول</button>
        </>
      }
    >
      {crop ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: '#857685' }}>
          <span>در PDF:</span>
          <img src={crop} alt="فرمول در PDF" style={{ maxHeight: 64, maxWidth: '80%', background: '#fff', borderRadius: 8, padding: 4, boxShadow: 'inset 0 0 0 1px rgba(42,31,45,.08)' }} />
        </div>
      ) : null}

      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        {FORMULA_GROUPS.map(([g, l]) => (
          <button key={g} onClick={() => setTab(g)} style={{ height: 30, padding: '0 12px', borderRadius: 15, border: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: tab === g ? 700 : 500, background: tab === g ? 'rgba(194,49,116,.12)' : 'rgba(42,31,45,.05)', color: tab === g ? '#A3245E' : '#4E4250' }}>{l}</button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', maxHeight: 150, overflowY: 'auto', padding: 2 }}>
        {(snips?.all[tab] ?? []).map((s, k) => (
          <span key={k} style={{ position: 'relative', display: 'inline-flex' }}>
            <button title={s.tex} onClick={() => insert(s.tex)} style={{ minWidth: 40, height: 38, padding: '0 10px', borderRadius: 10, border: 0, cursor: 'pointer', background: '#fff', boxShadow: 'inset 0 0 0 1px rgba(42,31,45,.12)', fontFamily: 'inherit', fontSize: 13, color: '#2A1F2D' }}>
              <SnipFace s={s} />
            </button>
            {k >= builtIn ? (
              <button aria-label="حذف دکمه" onClick={() => void saveSnips({ ...snips!.custom, [tab]: (snips!.custom[tab] ?? []).filter((_, j) => j !== k - builtIn) })} style={{ position: 'absolute', top: -6, left: -6, width: 18, height: 18, borderRadius: 9, border: 0, background: '#9A2E48', color: '#fff', cursor: 'pointer', fontSize: 11, lineHeight: '18px', padding: 0 }}>×</button>
            ) : null}
          </span>
        ))}
        {tab === 'custom' && !(snips?.all.custom.length) ? <span style={{ fontSize: 12, color: '#857685' }}>هنوز دکمه‌ای نساختی. یه فرمول بنویس و «افزودن به دکمه‌ها» رو بزن.</span> : null}
      </div>

      <div dir="ltr" style={{ borderRadius: 12, boxShadow: 'inset 0 0 0 1.5px rgba(194,49,116,.35)', padding: '6px 10px', background: '#fff' }}>
        <math-field ref={mf as React.Ref<MathfieldElement>} style={{ width: '100%', fontSize: 24, border: 0, outline: 'none' }} />
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button onClick={() => (mf.current?.focus(), window.mathVirtualKeyboard.show())} style={{ ...linkBtn, height: 28 }}><Icon name="keyboard" size={16} />صفحه‌کلید فرمول</button>
        <button onClick={addMine} disabled={!tex.trim()} style={{ ...linkBtn, height: 28, opacity: tex.trim() ? 1 : 0.45 }}><Icon name="add" size={16} />افزودن به دکمه‌های «{FORMULA_GROUPS.find(([g]) => g === tab)![1]}»</button>
      </div>
      <details>
        <summary style={{ cursor: 'pointer', fontSize: 12.5, color: '#6E5F6F' }}>کد LaTeX (برای شیمی: <code dir="ltr">\ce{'{H2O}'}</code> ، <code dir="ltr">\ce{'{A -> B}'}</code>)</summary>
        <textarea dir="ltr" value={tex} onChange={(e) => setCode(e.target.value)} style={{ ...input, height: 70, marginTop: 6, padding: '8px 10px', fontFamily: 'ui-monospace, monospace', fontSize: 13, resize: 'vertical' }} />
      </details>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 48, padding: '8px 12px', borderRadius: 12, background: '#FAF6F9', fontSize: 14 }}>
        <span style={{ fontSize: 12, color: '#857685' }}>در اپ:</span>
        <span>متن قبل</span>
        {prev ? <img src={prev.url} alt="پیش‌نمایش فرمول" style={{ width: prev.w, height: prev.h, verticalAlign: 'middle' }} /> : <span style={{ color: '#857685' }}>…</span>}
        <span>متن بعد</span>
      </div>
    </Dialog>
  );
}

/**
 * Formulas inside a text field: each picture (cut from the PDF or made here) as a chip to open in
 * the editor, and a button to add a new one at the caret. `field` is the textarea / input, so a
 * new formula lands where the admin is typing.
 */
export function FormulaTools({ value, onChange, field, label }: { value: string; onChange: (v: string) => void; field?: React.RefObject<HTMLTextAreaElement | HTMLInputElement | null>; label?: string }) {
  const [open, setOpen] = useState<{ token?: string; tex?: string; crop?: string | null } | null>(null);
  const [crop, setCrop] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const pick = useRef<HTMLInputElement | null>(null);
  const toks = imgTokens(value);
  // a picture from the admin's computer, placed at the caret like a formula
  const addPicture = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    if (!/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(f.type)) return setErr('فقط عکس (PNG، JPG، WebP یا SVG).');
    setBusy(true);
    const src = URL.createObjectURL(f);
    try {
      const im = await new Promise<HTMLImageElement>((ok, no) => {
        const x = new Image();
        x.onload = () => ok(x);
        x.onerror = () => no(new Error('img'));
        x.src = src;
      });
      const nw = im.naturalWidth || 300, nh = im.naturalHeight || 150;
      // stored as PNG, at most 1600 px wide
      const k = Math.min(1, 1600 / nw);
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(nw * k));
      cv.height = Math.max(1, Math.round(nh * k));
      cv.getContext('2d')!.drawImage(im, 0, 0, cv.width, cv.height);
      const blob = await new Promise<Blob>((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('png'))), 'image/png'));
      if (blob.size > 3 * 1048576) throw new ApiError(400, 'حجم عکس زیاده (حداکثر ۳ مگابایت).');
      const r = await upload<{ path: string }>('/crops/upload', new File([blob], 'picture.png', { type: 'image/png' }));
      // shown size in the question: as big as it is, but no wider than 320 and no taller than 200
      const d = Math.min(1, 320 / nw, 200 / nh);
      place(imgToken(r.path, Math.max(8, Math.round(nw * d)), Math.max(8, Math.round(nh * d))));
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : 'عکس اضافه نشد.');
    } finally {
      URL.revokeObjectURL(src);
      setBusy(false);
      if (pick.current) pick.current.value = '';
    }
  };
  const place = (token: string) => {
    if (open?.token) return onChange(value.replace(open.token, token));
    const el = field?.current;
    const at = el && el.selectionStart != null ? el.selectionStart : value.length;
    const before = value.slice(0, at), after = value.slice(at);
    onChange(before + (before && !/\s$/.test(before) ? ' ' : '') + token + (after && !/^\s/.test(after) ? ' ' : '') + after);
  };
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', fontSize: 12 }}>
      {label ? <span style={{ color: '#857685' }}>{label}</span> : null}
      {toks.map((t, k) => (
        <span key={k} style={{ padding: '6px 8px', borderRadius: 12, background: '#fff', boxShadow: `inset 0 0 0 1px ${t.tex ? 'rgba(46,132,120,.45)' : 'rgba(42,31,45,.15)'}`, display: 'inline-flex', flexDirection: 'column', alignItems: 'stretch', gap: 6, maxWidth: '100%' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: t.tex ? '#2E8478' : '#857685', whiteSpace: 'nowrap' }}>{t.tex ? 'فرمول' : 'عکس'} {fa(k + 1)}</span>
            <img src={fileUrl('/uploads/' + t.path) ?? ''} alt="" style={{ maxHeight: 30, maxWidth: 160, minWidth: 0 }} />
          </span>
          <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {!t.tex ? <ChipBtn icon="crop" title="کراپ" onClick={() => setCrop(t.token)} /> : null}
            <ChipBtn icon={t.tex ? 'edit' : 'functions'} title={t.tex ? 'ویرایش فرمول' : 'تبدیل به فرمول'} color={t.tex ? '#2E8478' : undefined} onClick={() => setOpen({ token: t.token, tex: t.tex, crop: t.tex ? null : fileUrl('/uploads/' + t.path) })} />
            <ChipBtn icon="delete" title="حذف" color="#9A2E48" onClick={() => onChange(value.replace(t.token, '').replace(/ {2,}/g, ' '))} />
          </span>
        </span>
      ))}
      <button type="button" onClick={() => setOpen({})} style={{ ...linkBtn, height: 28 }}><Icon name="functions" size={16} />افزودن فرمول</button>
      <button type="button" onClick={() => pick.current?.click()} disabled={busy} style={{ ...linkBtn, height: 28, opacity: busy ? 0.5 : 1 }}><Icon name="add_photo_alternate" size={16} />{busy ? 'در حال آپلود…' : 'افزودن عکس'}</button>
      <input ref={pick} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" style={{ display: 'none' }} onChange={(e) => void addPicture(e.target.files?.[0])} />
      {err ? <span style={{ color: '#9A2E48' }}>{err}</span> : null}
      {toks.length ? (
        <div style={{ width: '100%', fontSize: 11.5, color: '#857685', lineHeight: 1.8 }}>
          «کراپ» = عکس رو دوباره از PDF ببُر (کوچیک‌تر یا بزرگ‌ترش کن) · «تبدیل به فرمول» = به‌جای عکس، فرمول تایپ‌شده بذار · «حذف» = از متن برش دار
        </div>
      ) : null}
      {open ? <FormulaDialog initial={open.tex ?? ''} crop={open.crop} onClose={() => setOpen(null)} onSave={(tok) => (place(tok), setOpen(null))} /> : null}
      {crop ? (() => {
        const t = toks.find((x) => x.token === crop);
        if (!t) return null;
        return (
          <CropDialog
            path={t.path}
            onClose={() => setCrop(null)}
            onSave={(r) => (onChange(value.replace(t.token, imgToken(r.path, t.w * r.fw, t.h * r.fh))), setCrop(null))}
          />
        );
      })() : null}
    </div>
  );
}

/** a small button with its icon and its name (never an icon alone) */
function ChipBtn({ icon, title, onClick, color = '#4E4250' }: { icon: string; title: string; onClick: () => void; color?: string }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} style={{ height: 28, borderRadius: 8, border: 0, background: 'rgba(42,31,45,.05)', color, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3, padding: '0 8px', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>
      <Icon name={icon} size={15} color={color} />{title}
    </button>
  );
}

/**
 * A long text box (answers, explanations): several lines (Enter = new line), and pictures or
 * formulas placed where the caret is, like the question text.
 */
export function RichArea({ value, onChange, placeholder, ariaLabel, rows = 4, maxLength, compact }: { value: string; onChange: (v: string) => void; placeholder?: string; ariaLabel?: string; rows?: number; maxLength?: number; compact?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <textarea ref={ref} aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} rows={rows} maxLength={maxLength}
        style={{ ...input, height: 'auto', minHeight: compact ? 64 : 96, padding: '10px 12px', lineHeight: 1.9, resize: 'vertical', fontFamily: 'inherit', fontSize: compact ? 13.5 : 14 }} />
      <FormulaTools value={value} onChange={onChange} field={ref} />
      <div style={{ fontSize: 11.5, color: '#857685', lineHeight: 1.7 }}>برای رفتن به خط بعد <b>Enter</b> رو بزن · عکس و فرمول همون‌جایی می‌شینه که مکان‌نما هست.</div>
    </div>
  );
}
