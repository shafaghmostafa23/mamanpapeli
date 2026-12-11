// Formula editor: a visual math field (MathLive) with ready-made buttons per lesson (math, physics,
// chemistry, the admin's own), the raw LaTeX beside it, and a live preview of the exact picture the
// app will show (rendered by the server as SVG). Saving gives a picture token that also keeps the
// LaTeX, so the formula can be opened and edited again.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MathfieldElement, convertLatexToMarkup } from 'mathlive';
import 'mathlive/static.css';
import { FORMULA_GROUPS, decodeView, encodeView, fa, imgToken, imgTokens, isTableRow, parseDoc, tableText, type FormulaGroup, type FormulaSnippets, type FormulaSnippet } from '@mp/shared';
import { ApiError, fileUrl, get, post, put, upload } from './api';
import { Dialog, Icon, btnGhost, btnPrimary, input, linkBtn } from './ui';
import { CropDialog } from './crop';
import { DocLine, RichDoc } from './doc';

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
    if (/\\placeholder\{\}|#\?|\\square/.test(tex)) return setErr('جاهای خالی فرمول (مربع‌های خالی) رو پر کن، بعد ذخیره کن.');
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
  const [typing, setTyping] = useState<{ token: string; text: string } | null>(null);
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
            {!t.tex ? <ChipBtn icon="keyboard" title="تایپ به‌جاش" color="#A52862" onClick={() => setTyping({ token: t.token, text: '' })} /> : null}
            {!t.tex ? <ChipBtn icon="crop" title="کراپ" onClick={() => setCrop(t.token)} /> : null}
            <ChipBtn icon={t.tex ? 'edit' : 'functions'} title={t.tex ? 'ویرایش فرمول' : 'تبدیل به فرمول'} color={t.tex ? '#2E8478' : undefined} onClick={() => setOpen({ token: t.token, tex: t.tex, crop: t.tex ? null : fileUrl('/uploads/' + t.path) })} />
            <ChipBtn icon="delete" title="حذف" color="#9A2E48" onClick={() => onChange(value.replace(t.token, '').replace(/ {2,}/g, ' '))} />
          </span>
          {typing?.token === t.token ? (
            <span style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 11.5, color: '#4E4250', fontWeight: 600 }}>توی این عکس چی نوشته؟ همون رو تایپ کن:</span>
              <span style={{ display: 'flex', gap: 4 }}>
                <input autoFocus value={typing.text} onChange={(e) => setTyping({ ...typing, text: e.target.value })} placeholder="مثلاً A یا ۴"
                  onKeyDown={(e) => { if (e.key === 'Enter' && typing.text.trim()) { e.preventDefault(); onChange(value.replace(t.token, typing.text.trim())); setTyping(null); } if (e.key === 'Escape') setTyping(null); }}
                  style={{ ...input, height: 30, width: 110, fontSize: 13, padding: '0 8px' }} />
                <button type="button" disabled={!typing.text.trim()} onClick={() => (onChange(value.replace(t.token, typing.text.trim())), setTyping(null))} style={{ ...btnPrimary, height: 30, padding: '0 10px', fontSize: 12, opacity: typing.text.trim() ? 1 : 0.5 }}>ثبت</button>
                <button type="button" onClick={() => setTyping(null)} style={{ ...btnGhost, height: 30, padding: '0 8px', fontSize: 12 }}>انصراف</button>
              </span>
            </span>
          ) : null}
        </span>
      ))}
      <button type="button" onClick={() => setOpen({})} style={{ ...linkBtn, height: 28 }}><Icon name="functions" size={16} />افزودن فرمول</button>
      <button type="button" onClick={() => pick.current?.click()} disabled={busy} style={{ ...linkBtn, height: 28, opacity: busy ? 0.5 : 1 }}><Icon name="add_photo_alternate" size={16} />{busy ? 'در حال آپلود…' : 'افزودن عکس'}</button>
      <input ref={pick} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" style={{ display: 'none' }} onChange={(e) => void addPicture(e.target.files?.[0])} />
      {err ? <span style={{ color: '#9A2E48' }}>{err}</span> : null}
      {toks.length ? (
        <div style={{ width: '100%', fontSize: 11.5, color: '#857685', lineHeight: 1.8 }}>
          <b>⟦عکس ۱⟧ توی کادر یعنی چی؟</b> یه تیکه از PDF (مثلاً حرف A یا عدد ۴) که عین خودش به‌صورت عکس اومده. توی اپ درست و سر جاش دیده می‌شه، پس لازم نیست کاری کنی. اگه خواستی: «تایپ به‌جاش» = خودت همون حرف یا عدد رو بنویس · «کراپ» = عکس رو دوباره از PDF ببُر · «تبدیل به فرمول» = فرمول تایپ‌شده بذار · «حذف» = پاکش کن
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

/** a labelled toolbar button (icon + name, never an icon alone) */
function ToolBtn({ icon, label, onClick, hint }: { icon: string; label: string; onClick: () => void; hint?: string }) {
  return (
    <button type="button" title={hint ?? label} onMouseDown={(e) => e.preventDefault()} onClick={onClick}
      style={{ height: 34, borderRadius: 10, border: 0, background: '#fff', boxShadow: '0 0 0 1px rgba(42,31,45,.1)', color: '#2A1F2D', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, padding: '0 10px', fontSize: 12.5, fontWeight: 600, whiteSpace: 'nowrap', flex: 'none' }}>
      <Icon name={icon} size={18} color="#A52862" />{label}
    </button>
  );
}

/** the tables written in a text: their first and last line */
function tablesIn(v: string): { from: number; to: number; rows: string[][]; head: boolean }[] {
  const lines = v.replace(/\r/g, '').split('\n');
  const out: { from: number; to: number; rows: string[][]; head: boolean }[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!isTableRow(lines[i]!)) continue;
    let j = i;
    while (j + 1 < lines.length && isTableRow(lines[j + 1]!)) j++;
    const b = parseDoc(lines.slice(i, j + 1).join('\n'))[0];
    if (b && b.k === 'table') out.push({ from: i, to: j, rows: b.rows, head: b.head });
    i = j;
  }
  return out;
}

/** Build or edit a table: cells, header row, formulas inside cells, live preview. */
export function TableDialog({ initial, onSave, onClose }: { initial?: { rows: string[][]; head: boolean }; onSave: (rows: string[][], head: boolean) => void; onClose: () => void }) {
  const [rows, setRows] = useState<string[][]>(initial?.rows.map((r) => [...r]) ?? [['', ''], ['', ''], ['', '']]);
  const [head, setHead] = useState(initial?.head ?? true);
  const [cur, setCur] = useState<[number, number]>([0, 0]);
  const [formula, setFormula] = useState(false);
  const refs = useRef(new Map<string, HTMLTextAreaElement>());
  const cols = rows[0]?.length ?? 1;
  const set = (r: number, c: number, v: string) => setRows((rs) => rs.map((x, i) => (i === r ? x.map((y, j) => (j === c ? v : y)) : x)));
  const addRow = () => setRows((rs) => [...rs, Array(cols).fill('')]);
  const addCol = () => setRows((rs) => rs.map((r) => [...r, '']));
  const delRow = (r: number) => rows.length > 1 && (setRows((rs) => rs.filter((_, i) => i !== r)), setCur([0, 0]));
  const delCol = (c: number) => cols > 1 && (setRows((rs) => rs.map((r) => r.filter((_, j) => j !== c))), setCur([0, 0]));
  const putFormula = (tok: string) => {
    const [r, c] = cur;
    const el = refs.current.get(r + ':' + c);
    const v = rows[r]?.[c] ?? '';
    const at = el && el.selectionStart != null ? decodeView(el.value.slice(0, el.selectionStart), encodeView(v, false).marks).length : v.length;
    const before = v.slice(0, at), after = v.slice(at);
    set(r, c, before + (before && !/\s$/.test(before) ? ' ' : '') + tok + (after && !/^\s/.test(after) ? ' ' : '') + after);
    setFormula(false);
  };
  const filled = rows.some((r) => r.some((c) => c.trim()));
  const smallBtn: React.CSSProperties = { border: 0, background: 'rgba(154,46,72,.07)', color: '#9A2E48', borderRadius: 8, height: 26, padding: '0 6px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 2, whiteSpace: 'nowrap' };
  return (
    <Dialog title={initial ? 'ویرایش جدول' : 'افزودن جدول'} width={820} onClose={onClose}
      footer={<><button onClick={onClose} style={btnGhost}>انصراف</button><button disabled={!filled} onClick={() => onSave(rows, head)} style={{ ...btnPrimary, opacity: filled ? 1 : 0.5 }}><Icon name="check" size={18} />{initial ? 'ذخیره‌ی جدول' : 'گذاشتن جدول در پاسخ'}</button></>}>
      <div style={{ fontSize: 12.5, color: '#6E5F6F', lineHeight: 1.8 }}>توی هر خونه بنویس. برای فرمول، اول روی خونه بزن بعد «فرمول در این خونه». سطر و ستون رو با دکمه‌ها کم و زیاد کن.</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <ToolBtn icon="add_row_below" label="افزودن سطر" onClick={addRow} />
        <ToolBtn icon="add_column_left" label="افزودن ستون" onClick={() => cols < 8 && addCol()} />
        <ToolBtn icon="functions" label={'فرمول در این خونه (سطر ' + fa(cur[0] + 1) + '، ستون ' + fa(cur[1] + 1) + ')'} onClick={() => setFormula(true)} />
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
          <input type="checkbox" checked={head} onChange={(e) => setHead(e.target.checked)} style={{ width: 18, height: 18, accentColor: '#C23174' }} />سطر اول، تیتر جدول باشه
        </label>
      </div>
      <div style={{ overflowX: 'auto', margin: '0 -4px', padding: '0 4px' }}>
        <table style={{ borderCollapse: 'separate', borderSpacing: 4, minWidth: cols * 130 }}>
          <thead>
            <tr>
              {Array.from({ length: cols }, (_, c) => (
                <th key={c} style={{ fontSize: 11.5, color: '#857685', fontWeight: 600 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>ستون {fa(c + 1)}{cols > 1 ? <button type="button" onClick={() => delCol(c)} style={smallBtn} aria-label={'حذف ستون ' + (c + 1)}><Icon name="close" size={13} />حذف</button> : null}</span>
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, ri) => (
              <tr key={ri}>
                {r.map((c, ci) => {
                  const on = cur[0] === ri && cur[1] === ci;
                  return (
                    <td key={ci} style={{ verticalAlign: 'top' }}>
                      <textarea ref={(el) => void (el ? refs.current.set(ri + ':' + ci, el) : refs.current.delete(ri + ':' + ci))} aria-label={'سطر ' + (ri + 1) + ' ستون ' + (ci + 1)} value={encodeView(c, false).view} rows={1}
                        onFocus={() => setCur([ri, ci])} onChange={(e) => set(ri, ci, decodeView(e.target.value.replace(/\n/g, ' '), encodeView(c, false).marks))}
                        style={{ ...input, height: 'auto', minHeight: 40, width: '100%', minWidth: 120, padding: '8px 10px', lineHeight: 1.6, resize: 'vertical', fontFamily: 'inherit', fontSize: 13.5, fontWeight: head && ri === 0 ? 700 : 400, background: head && ri === 0 ? 'rgba(218,191,234,.35)' : undefined, boxShadow: on ? 'inset 0 0 0 2px #C23174' : undefined }} />
                    </td>
                  );
                })}
                <td style={{ verticalAlign: 'top', paddingTop: 7 }}>{rows.length > 1 ? <button type="button" onClick={() => delRow(ri)} style={smallBtn} aria-label={'حذف سطر ' + (ri + 1)}><Icon name="close" size={13} />حذف سطر</button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filled ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 12px', borderRadius: 14, background: '#FAF6F9' }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: '#6E5F6F' }}>پیش‌نمایش (همین‌جوری توی اپ دیده می‌شه)</span>
          <RichDoc text={tableText(rows, head)} />
        </div>
      ) : null}
      {formula ? <FormulaDialog onClose={() => setFormula(false)} onSave={putFormula} /> : null}
    </Dialog>
  );
}

/**
 * A long text box for answers and explanations, with a toolbar like a small word processor:
 * bold, heading, lists, table, divider, formula (math / physics / chemistry keyboard) and picture,
 * and a live preview of what the student sees. Enter = new line.
 */
export function RichArea({ value, onChange, placeholder, ariaLabel, rows = 4, maxLength, compact, previewOpen }: { value: string; onChange: (v: string) => void; placeholder?: string; ariaLabel?: string; rows?: number; maxLength?: number; compact?: boolean; /** open the preview at first (default: not when compact) */ previewOpen?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [table, setTable] = useState<{ i?: number } | null>(null);
  // the box shows pictures, formulas and tables as short labels; `put` turns its text back
  const { view, marks } = useMemo(() => encodeView(value), [value]);
  const put = (v: string) => onChange(decodeView(v, marks));
  // FormulaTools places at the caret of the stored text, not of the box
  const field = useMemo(() => ({
    get current() {
      const el = ref.current;
      return el ? ({ selectionStart: decodeView(el.value.slice(0, el.selectionStart ?? el.value.length), marks).length } as HTMLTextAreaElement) : null;
    },
  }), [marks]) as React.RefObject<HTMLTextAreaElement | null>;
  const [preview, setPreview] = useState(previewOpen ?? !compact);
  const tables = tablesIn(value);
  // change the text and put the caret / selection back
  // the caret is put back as soon as the new text is on screen (before the next key press)
  const pending = useRef<[number, number] | null>(null);
  useLayoutEffect(() => {
    const el = ref.current, p = pending.current;
    if (!el || !p) return;
    pending.current = null;
    el.focus();
    el.setSelectionRange(p[0], p[1]);
  }, [value]);
  const apply = (v: string, s0: number | null, s1 = s0) => {
    pending.current = s0 == null ? null : [s0, s1 ?? s0];
    put(v);
  };
  const sel = () => {
    const el = ref.current;
    return { a: el?.selectionStart ?? view.length, b: el?.selectionEnd ?? view.length };
  };
  const bold = () => {
    const { a, b } = sel();
    const inner = view.slice(a, b);
    // nothing selected: a placeholder, selected so typing replaces it; otherwise the caret after it
    if (!inner) return apply(view.slice(0, a) + '**متن پررنگ**' + view.slice(b), a + 2, a + 11);
    apply(view.slice(0, a) + '**' + inner + '**' + view.slice(b), b + 4);
  };
  // put `mark` at the start of every selected line (numbered: ۱. ۲. …); again removes it
  const prefix = (kind: 'h' | 'li' | 'num') => {
    const { a, b } = sel();
    const start = view.lastIndexOf('\n', a - 1) + 1;
    const endN = view.indexOf('\n', b);
    const end = endN < 0 ? view.length : endN;
    const lines = view.slice(start, end).split('\n');
    const re = kind === 'h' ? /^#{1,3}\s+/ : kind === 'li' ? /^[-•*]\s+/ : /^[0-9۰-۹]{1,2}[.)]\s+/;
    const off = lines.every((l) => re.test(l));
    const out = lines.map((l, i) => (off ? l.replace(re, '') : (kind === 'h' ? '## ' : kind === 'li' ? '- ' : fa(i + 1) + '. ') + l.replace(/^(#{1,3}|[-•*]|[0-9۰-۹]{1,2}[.)])\s+/, ''))).join('\n');
    apply(view.slice(0, start) + out + view.slice(end), start + out.length);
  };
  // a block on its own lines at the caret
  const block = (txt: string) => {
    const { b } = sel();
    const before = view.slice(0, b), after = view.slice(b);
    const pre = before && !before.endsWith('\n') ? '\n' : '';
    const post = after && !after.startsWith('\n') ? '\n' : '';
    const v = before + pre + txt + post + after;
    // a table becomes one label in the box: caret after it
    const at = before.length + pre.length + (isTableRow(txt.split('\n')[0]!) ? 0 : txt.length) + post.length;
    apply(v, isTableRow(txt.split('\n')[0]!) ? null : at);
  };
  const saveTable = (rs: string[][], head: boolean) => {
    const txt = tableText(rs, head);
    if (table?.i != null) {
      const t = tables[table.i]!;
      const lines = value.replace(/\r/g, '').split('\n');
      lines.splice(t.from, t.to - t.from + 1, ...txt.split('\n'));
      onChange(lines.join('\n'));
    } else block(txt);
    setTable(null);
  };
  const delTable = (i: number) => {
    const t = tables[i]!;
    const lines = value.replace(/\r/g, '').split('\n');
    lines.splice(t.from, t.to - t.from + 1);
    onChange(lines.join('\n'));
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <div className="noscroll" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: 6, borderRadius: 12, background: 'rgba(42,31,45,.04)' }}>
        <ToolBtn icon="format_bold" label="پررنگ" onClick={bold} hint="متن انتخاب‌شده رو پررنگ می‌کنه" />
        <ToolBtn icon="title" label="تیتر" onClick={() => prefix('h')} hint="خط فعلی رو تیتر می‌کنه" />
        <ToolBtn icon="format_list_bulleted" label="لیست" onClick={() => prefix('li')} hint="خط‌های انتخاب‌شده رو لیست نقطه‌دار می‌کنه" />
        <ToolBtn icon="format_list_numbered" label="لیست شماره‌دار" onClick={() => prefix('num')} />
        <ToolBtn icon="table" label="جدول" onClick={() => setTable({})} />
        <ToolBtn icon="horizontal_rule" label="خط جداکننده" onClick={() => block('---')} />
      </div>
      <textarea ref={ref} aria-label={ariaLabel} value={view} onChange={(e) => put(e.target.value)} placeholder={placeholder} rows={rows} maxLength={maxLength}
        style={{ ...input, height: 'auto', minHeight: compact ? 64 : 96, padding: '10px 12px', lineHeight: 1.9, resize: 'vertical', fontFamily: 'inherit', fontSize: compact ? 13.5 : 14 }} />
      <FormulaTools value={value} onChange={onChange} field={field} label="فرمول ریاضی، فیزیک، شیمی یا عکس:" />
      {tables.length ? (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 }}>
          {tables.map((t, i) => (
            <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 6px 4px 8px', borderRadius: 10, background: '#fff', boxShadow: 'inset 0 0 0 1px rgba(42,31,45,.15)' }}>
              <Icon name="table" size={16} color="#7B52B0" />
              <b style={{ fontSize: 11.5 }}>جدول {fa(i + 1)}</b>
              <span style={{ color: '#857685', fontSize: 11 }}>({fa(t.rows.length)} سطر، {fa(t.rows[0]?.length ?? 0)} ستون)</span>
              <ChipBtn icon="edit" title="ویرایش جدول" onClick={() => setTable({ i })} />
              <ChipBtn icon="delete" title="حذف" color="#9A2E48" onClick={() => delTable(i)} />
            </span>
          ))}
        </div>
      ) : null}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ flex: 1, minWidth: 180, fontSize: 11.5, color: '#857685', lineHeight: 1.7 }}><b>Enter</b> = خط بعد · عکس، فرمول و جدول همون‌جایی می‌شینه که مکان‌نما هست و توی کادر با اسمش (مثلاً ⟦جدول ۱⟧) دیده می‌شه؛ با دکمه‌های زیرش ویرایشش کن.</span>
        {value.trim() ? <button type="button" onClick={() => setPreview(!preview)} style={{ ...linkBtn, height: 28, fontSize: 12.5 }}><Icon name={preview ? 'visibility_off' : 'visibility'} size={16} />{preview ? 'بستن پیش‌نمایش' : 'پیش‌نمایش'}</button> : null}
      </div>
      {preview && value.trim() ? (
        <div style={{ padding: '10px 12px', borderRadius: 14, background: 'rgba(218,191,234,.22)', boxShadow: 'inset 0 0 0 1px rgba(123,82,176,.15)' }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: '#5B3D8A', marginBottom: 4 }}>پیش‌نمایش · دانش‌آموز همین‌جوری می‌بینه</div>
          <RichDoc text={value} />
        </div>
      ) : null}
      {table ? <TableDialog initial={table.i != null ? tables[table.i] : undefined} onClose={() => setTable(null)} onSave={saveTable} /> : null}
    </div>
  );
}


/**
 * A question text box (stem, statements, option): pictures and formulas show as short names
 * (⟦عکس ۱⟧, ⟦فرمول ۲⟧) instead of code, with their cards under the box and a line showing the result.
 */
export function TokenField({ value, onChange, multiline, rows = 3, placeholder, ariaLabel, label, height, fontSize = 14 }: { value: string; onChange: (v: string) => void; multiline?: boolean; rows?: number; placeholder?: string; ariaLabel?: string; label?: string; height?: number; fontSize?: number }) {
  const ref = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const { view, marks } = useMemo(() => encodeView(value, false), [value]);
  const put = (v: string) => onChange(decodeView(v, marks));
  const field = useMemo(() => ({
    get current() {
      const el = ref.current;
      return el ? ({ selectionStart: decodeView(el.value.slice(0, el.selectionStart ?? el.value.length), marks).length } as HTMLTextAreaElement) : null;
    },
  }), [marks]) as React.RefObject<HTMLTextAreaElement | null>;
  const hasPics = marks.size > 0;
  const box: React.CSSProperties = multiline
    ? { ...input, height: 'auto', minHeight: height ?? 64, padding: '8px 10px', lineHeight: 1.9, resize: 'vertical', fontFamily: 'inherit', fontSize }
    : { ...input, height: height ?? 36, fontSize };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
      {multiline
        ? <textarea ref={ref} aria-label={ariaLabel} value={view} rows={rows} placeholder={placeholder} onChange={(e) => put(e.target.value)} style={box} />
        : <input ref={ref} aria-label={ariaLabel} value={view} placeholder={placeholder} onChange={(e) => put(e.target.value)} style={box} />}
      {hasPics ? (
        <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap', padding: '6px 10px', borderRadius: 10, background: 'rgba(46,132,120,.07)', fontSize: 13, lineHeight: 2 }}>
          <span style={{ fontSize: 11.5, fontWeight: 700, color: '#1F6157', whiteSpace: 'nowrap' }}>این‌جوری دیده می‌شه:</span>
          <span style={{ minWidth: 0, whiteSpace: 'pre-wrap' }}><DocLine text={value} scale={0.85} /></span>
        </div>
      ) : null}
      <FormulaTools value={value} onChange={onChange} field={field} label={label} />
    </div>
  );
}
