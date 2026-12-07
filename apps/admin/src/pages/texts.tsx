// «متن‌های اپ»: every text of the student app, page by page, with a live phone preview.
// The preview is the real app (/?preview=1) in an iframe; edits are sent to it as you type.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { APP_TEXTS, APP_TEXT_PAGES, SLOT_GROUP_PAGE, TEXT_SLOTS, fa } from '@mp/shared';
import { useAdmin } from '../app';
import { get, put } from '../api';
import { Icon, btnGhost, btnPrimary, card, input, useMobile } from '../ui';

/** Texts that only show in one user state: the preview switches to it when you edit them. */
const STATE_OF: Record<string, ['exams' | 'mentor', 'has' | 'none']> = {
  'home.emptyTitle': ['exams', 'none'],
  'exams.emptyTitle': ['exams', 'none'],
  'exams.emptyBody': ['exams', 'none'],
  'امروز وقت یه آزمون تازه‌ست': ['exams', 'has'],
  'آخرین آزمون ·': ['exams', 'has'],
  'با نمره منفی': ['exams', 'has'],
  'صحیح': ['exams', 'has'],
  'غلط': ['exams', 'has'],
  'نزده': ['exams', 'has'],
  'پیام بده': ['mentor', 'has'],
  'تو:': ['mentor', 'has'],
};
const STATE_LABEL: Record<string, string> = { 'exams:none': 'وقتی آزمونی نداده', 'exams:has': 'وقتی آزمون داده', 'mentor:has': 'وقتی منتور داره', 'mentor:none': 'وقتی منتور نداره' };

interface Item { key: string; def: string; label: string | null; vars?: string[]; max: number; long: boolean }

const APP_URL: string = (import.meta.env.VITE_APP_URL as string | undefined) ?? '/';
const previewSrc = APP_URL.replace(/\/?$/, '/') + '?preview=1';
const previewOrigin = (() => {
  try {
    return new URL(previewSrc, location.href).origin;
  } catch {
    return location.origin;
  }
})();

function itemsByPage(): Record<string, Item[]> {
  const out: Record<string, Item[]> = Object.fromEntries(APP_TEXT_PAGES.map((p) => [p.id, []]));
  for (const s of TEXT_SLOTS) {
    const page = SLOT_GROUP_PAGE[s.group] ?? 'common';
    (out[page] ??= []).push({ key: s.key, def: s.def, label: s.label, vars: s.vars, max: s.max ?? 200, long: !!s.multiline || s.def.length > 60 });
  }
  for (const t of APP_TEXTS) (out[t.page] ??= []).push({ key: t.text, def: t.text, label: null, max: 300, long: t.text.length > 60 });
  return out;
}

export function TextStudio({ canApp, onBack }: { canApp: boolean; onBack: () => void }) {
  const { toast, fail } = useAdmin();
  const byPage = useMemo(itemsByPage, []);
  const [saved, setSaved] = useState<Record<string, string> | null>(null);
  const [val, setVal] = useState<Record<string, string>>({});
  const [page, setPage] = useState(APP_TEXT_PAGES[0]!.id);
  const [q, setQ] = useState('');
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ signedIn: boolean; screen: string } | null>(null);
  // which user state the preview shows (a student with or without exams / a mentor)
  const [ust, setUst] = useState<{ exams: 'has' | 'none'; mentor: 'has' | 'none' }>({ exams: 'has', mentor: 'has' });
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    get<{ overrides: Record<string, string> }>('/texts')
      .then((r) => (setSaved(r.overrides), setVal(r.overrides)))
      .catch(fail);
  }, [fail]);

  // the preview tells us whether a student is signed in and which screen it shows
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin !== previewOrigin || e.data?.type !== 'mp-preview') return;
      setPreview((p) => (p && p.signedIn === e.data.signedIn && p.screen === e.data.screen ? p : { signedIn: !!e.data.signedIn, screen: String(e.data.screen) }));
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, []);

  // live: every edit goes to the preview (empty = back to the default text)
  const effective = useMemo(() => {
    const all: Record<string, string> = {};
    for (const items of Object.values(byPage)) for (const it of items) all[it.key] = (val[it.key] ?? '').trim() || it.def;
    return all;
  }, [val, byPage]);
  useEffect(() => {
    const t = setTimeout(() => frame.current?.contentWindow?.postMessage({ type: 'mp-texts', texts: effective }, previewOrigin), 120);
    return () => clearTimeout(t);
  }, [effective, preview?.screen]);

  useEffect(() => {
    if (preview?.signedIn) frame.current?.contentWindow?.postMessage({ type: 'mp-state', state: ust }, previewOrigin);
  }, [ust, preview?.signedIn, preview?.screen]);

  if (!saved) return null;
  const stateOf = (key: string) => STATE_OF[key] ?? null;
  const isChanged = (it: Item) => !!(val[it.key] ?? '').trim() && (val[it.key] ?? '').trim() !== it.def;
  const isDirty = (it: Item) => ((val[it.key] ?? '').trim() || '') !== ((saved[it.key] ?? '').trim() || '');
  const allItems = Object.values(byPage).flat();
  const dirtyN = new Set(allItems.filter(isDirty).map((i) => i.key)).size;
  const changedN = new Set(allItems.filter(isChanged).map((i) => i.key)).size;
  const searching = q.trim().length > 0;
  const list = (searching ? allItems.filter((it) => (it.def + ' ' + (val[it.key] ?? '') + ' ' + (it.label ?? '')).includes(q.trim())) : byPage[page] ?? []).filter(
    (it, i, a) => (!onlyChanged || isChanged(it)) && a.findIndex((x) => x.key === it.key) === i,
  );
  const pg = APP_TEXT_PAGES.find((p) => p.id === page)!;
  const showPage = (id: string) => {
    setPage(id);
    setQ('');
    const p = APP_TEXT_PAGES.find((x) => x.id === id);
    if (p?.screen) frame.current?.contentWindow?.postMessage({ type: 'mp-go', screen: p.screen, sheet: id === 'builder' ? 'builder' : undefined }, previewOrigin);
  };
  const save = async () => {
    const out: Record<string, string> = {};
    for (const it of allItems) {
      const v = (val[it.key] ?? '').trim();
      if (v && v !== it.def) out[it.key] = v;
    }
    try {
      const r = await put<{ overrides: Record<string, string> }>('/texts', out);
      setSaved(r.overrides);
      setVal(r.overrides);
      toast('متن‌ها ذخیره شد · اپ دانش‌آموزها با باز شدن بعدی متن جدید رو نشون می‌ده');
    } catch (e) {
      fail(e);
    }
  };
  const needsLogin = pg.screen && !['splash', 'onb', 'auth'].includes(pg.screen) && preview && !preview.signedIn;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, animation: 'adIn .25s ease' }}>
      {/* toolbar */}
      <div style={{ ...card, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', position: 'sticky', top: 8, zIndex: 5 }}>
        <button onClick={onBack} style={{ ...btnGhost, height: 34, padding: '0 12px' }}><Icon name="arrow_forward" size={18} />تجربه‌ی اپ</button>
        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ fontSize: 16, fontWeight: 800 }}>متن‌های اپ</div>
          <div style={{ fontSize: 12, color: '#857685' }}>{fa(allItems.length)} متن در {fa(APP_TEXT_PAGES.length)} صفحه · {fa(changedN)} متن عوض شده</div>
        </div>
        <div style={{ position: 'relative', width: 260 }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجو در همه‌ی متن‌ها" style={{ ...input, height: 36, paddingRight: 34 }} />
          <span style={{ position: 'absolute', right: 10, top: 9 }}><Icon name="search" size={18} color="#857685" /></span>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#4E4250', cursor: 'pointer' }}>
          <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} />
          فقط تغییرکرده‌ها
        </label>
        {canApp ? (
          <>
            {dirtyN ? <button onClick={() => setVal(saved)} style={{ ...btnGhost, height: 36 }}>دور انداختن تغییرها</button> : null}
            <button onClick={save} disabled={!dirtyN} style={{ ...btnPrimary, height: 36, opacity: dirtyN ? 1 : 0.5 }}>{dirtyN ? 'ذخیره · ' + fa(dirtyN) + ' تغییر' : 'ذخیره شده'}</button>
          </>
        ) : null}
      </div>

      <div data-cols style={{ display: 'grid', gridTemplateColumns: '210px minmax(0,1fr) 340px', gap: 16, alignItems: 'start' }}>
        {/* pages */}
        <div className="mrow noscroll" style={{ ...card, padding: 6, display: 'flex', flexDirection: 'column', gap: 2, position: 'sticky', top: 84 }}>
          {APP_TEXT_PAGES.map((p) => {
            const its = byPage[p.id] ?? [];
            if (!its.length) return null;
            const ch = its.filter(isChanged).length;
            const on = !searching && page === p.id;
            return (
              <button key={p.id} onClick={() => showPage(p.id)} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 10px', border: 0, borderRadius: 10, cursor: 'pointer', textAlign: 'right', background: on ? 'rgba(194,49,116,.09)' : 'transparent', color: on ? '#A52862' : '#2A1F2D' }}>
                <span style={{ flex: 1, fontSize: 13.5, fontWeight: on ? 700 : 500 }}>{p.name}</span>
                {ch ? <span title="تغییرکرده" style={{ fontSize: 11, fontWeight: 700, color: '#fff', background: '#C23174', borderRadius: 8, padding: '1px 6px' }}>{fa(ch)}</span> : null}
                <span style={{ fontSize: 11.5, color: '#A598A6' }}>{fa(its.length)}</span>
              </button>
            );
          })}
        </div>

        {/* texts */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <div style={{ fontSize: 17, fontWeight: 800 }}>{searching ? 'نتیجه‌ی جست‌وجو' : pg.name}</div>
            <div style={{ fontSize: 12.5, color: '#857685' }}>{fa(list.length)} متن</div>
          </div>
          {list.map((it) => {
            const v = val[it.key] ?? '';
            const ch = isChanged(it);
            const dirty = isDirty(it);
            const f = focus === it.key;
            const shown = v.trim() || it.def;
            const missing = (it.vars ?? []).filter((ph) => !shown.includes(ph));
            const common = {
              value: v,
              placeholder: it.def,
              disabled: !canApp,
              maxLength: it.max,
              onFocus: () => {
                setFocus(it.key);
                // show the text in the state where it appears
                const st = stateOf(it.key);
                if (st) setUst((u) => ({ ...u, [st[0]]: st[1] }));
              },
              onBlur: () => setFocus((x) => (x === it.key ? null : x)),
              onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setVal({ ...val, [it.key]: e.target.value }),
            };
            return (
              <div key={it.key} style={{ ...card, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8, boxShadow: f ? '0 0 0 2px rgba(194,49,116,.35), 0 4px 14px rgba(110,60,100,.08)' : (card.boxShadow as string), borderInlineStart: ch ? '3px solid #C23174' : '3px solid transparent' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 12, color: '#857685', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {it.label ? <b style={{ color: '#4E4250' }}>{it.label} · </b> : null}
                    متن اصلی: «{it.def}»
                  </span>
                  {stateOf(it.key) ? <span title="فقط در این حالت دیده می‌شه" style={{ fontSize: 11, fontWeight: 600, color: '#2F5D8A', background: 'rgba(170,200,240,.3)', padding: '2px 8px', borderRadius: 7, whiteSpace: 'nowrap' }}>{STATE_LABEL[stateOf(it.key)!.join(':')]}</span> : null}
                  {dirty ? <span style={{ fontSize: 11, fontWeight: 700, color: '#7A520D', background: 'rgba(254,236,200,.85)', padding: '2px 8px', borderRadius: 7 }}>ذخیره نشده</span> : ch ? <span style={{ fontSize: 11, fontWeight: 700, color: '#A52862', background: 'rgba(194,49,116,.1)', padding: '2px 8px', borderRadius: 7 }}>تغییرکرده</span> : null}
                  {ch && canApp ? (
                    <button title="برگشت به متن اصلی" onClick={() => setVal({ ...val, [it.key]: '' })} style={{ border: 0, borderRadius: 8, height: 26, padding: '0 8px', background: 'rgba(42,31,45,.05)', cursor: 'pointer', color: '#4E4250', display: 'flex', alignItems: 'center', gap: 3, fontSize: 12, fontWeight: 600 }}><Icon name="restart_alt" size={16} />برگشت به متن اصلی</button>
                  ) : null}
                </div>
                {it.long ? <textarea {...common} rows={Math.min(5, Math.ceil(shown.length / 60) + 1)} style={{ ...input, height: 'auto', padding: '9px 12px', lineHeight: 1.9, resize: 'vertical' }} /> : <input {...common} style={input} />}
                {missing.length || f ? (
                  <div style={{ display: 'flex', gap: 10, fontSize: 11.5, color: missing.length ? '#9A2E48' : '#A598A6' }}>
                    {missing.length ? <span>باید داشته باشه: {missing.join('، ')}</span> : it.vars?.length ? <span>جای عدد: {it.vars.join('، ')}</span> : null}
                    <span style={{ marginInlineStart: 'auto' }}>{fa(shown.length)} / {fa(it.max)}</span>
                  </div>
                ) : null}
              </div>
            );
          })}
          {!list.length ? <div style={{ ...card, padding: 24, textAlign: 'center', fontSize: 13, color: '#857685' }}>متنی پیدا نشد.</div> : null}
        </div>

        {/* live preview */}
        <div className="mhide" style={{ position: 'sticky', top: 84, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          <div style={{ fontSize: 12.5, color: '#6E5F6F', display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: preview ? '#2E8478' : '#E0A82E' }} />
            {preview ? 'پیش‌نمایش زنده · تغییرها همین‌جا دیده می‌شن' : 'پیش‌نمایش در حال بارگذاری…'}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: 320, padding: '8px 10px', borderRadius: 14, background: '#FAF6F9' }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#4E4250' }}>وضعیت کاربر در پیش‌نمایش</div>
            {([['exams', 'آزمون', [['has', 'آزمون داده'], ['none', 'هنوز آزمونی نداده']]], ['mentor', 'منتور', [['has', 'منتور داره'], ['none', 'منتور نداره']]]] as const).map(([k, , opts]) => (
              <div key={k} style={{ display: 'flex', gap: 4 }}>
                {opts.map(([v, t]) => (
                  <button key={v} onClick={() => setUst({ ...ust, [k]: v })} style={{ flex: 1, height: 28, border: 0, borderRadius: 8, cursor: 'pointer', fontSize: 12, fontWeight: ust[k] === v ? 700 : 500, background: ust[k] === v ? '#2A1F2D' : 'rgba(42,31,45,.06)', color: ust[k] === v ? '#fff' : '#4E4250' }}>{t}</button>
                ))}
              </div>
            ))}
            {preview && !preview.signedIn ? <div style={{ fontSize: 11.5, color: '#7A520D' }}>برای عوض کردن وضعیت، داخل پیش‌نمایش با یه حساب دانش‌آموز وارد شو.</div> : null}
          </div>
          <div style={{ width: 320, height: 660, borderRadius: 44, padding: 10, background: '#2A1F2D', boxShadow: '0 20px 50px rgba(42,31,45,.25)' }}>
            <iframe ref={frame} title="پیش‌نمایش اپ" src={previewSrc} style={{ width: '100%', height: '100%', border: 0, borderRadius: 34, background: '#FFF9FC' }} />
          </div>
          {pg.screen && !searching ? (
            <button onClick={() => showPage(page)} style={{ ...btnGhost, height: 32, fontSize: 12.5 }}><Icon name="open_in_new" size={16} />نمایش «{pg.name}» در پیش‌نمایش</button>
          ) : !searching ? (
            <div style={{ fontSize: 12, color: '#857685', textAlign: 'center', lineHeight: 1.8, maxWidth: 300 }}>این صفحه وسط آزمون نشون داده می‌شه؛ برای دیدنش داخل پیش‌نمایش یه آزمون بساز.</div>
          ) : null}
          {needsLogin ? (
            <div style={{ fontSize: 12, color: '#7A520D', background: 'rgba(254,236,200,.8)', borderRadius: 10, padding: '8px 10px', lineHeight: 1.8, maxWidth: 320 }}>
              برای دیدن این صفحه، داخل پیش‌نمایش با یه حساب دانش‌آموز (مثلاً حساب تست) وارد شو.
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
