// «راهنما»: the admin guide, one tab per topic; and «راهنمای این صفحه» (HelpButton) on every page.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fa } from '@mp/shared';
import { useAdmin, type Page } from '../app';
import { GUIDE, topicsOf, type Block, type Topic } from '../guide-content';
import SIZES from '../guide-sizes.json';
import { Dialog, Icon, btnGhost, btnPrimary, card, useMobile } from '../ui';

const sizes = SIZES as unknown as Record<string, [number, number]>;
const imgUrl = (n: string) => `${import.meta.env.BASE_URL}guide/${n}.jpg`;

/** text with **bold** parts */
function Rich({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return <>{parts.map((s, i) => (i % 2 ? <b key={i} style={{ fontWeight: 700, color: '#2A1F2D' }}>{s}</b> : s))}</>;
}

function Lightbox({ name, caption, onClose }: { name: string; caption: string; onClose: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return createPortal(
    <div onClick={onClose} dir="rtl" style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(20,14,22,.88)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, padding: 16, animation: 'adFade .2s ease' }}>
      <img src={imgUrl(name)} alt={caption} style={{ maxWidth: '100%', maxHeight: 'calc(100dvh - 110px)', borderRadius: 12, objectFit: 'contain', background: '#fff' }} />
      <div style={{ color: '#fff', fontSize: 14, textAlign: 'center' }}>{caption}</div>
      <button onClick={onClose} style={{ ...btnGhost, background: 'rgba(255,255,255,.14)', color: '#fff' }}><Icon name="close" size={18} />بستن</button>
    </div>,
    document.body,
  );
}

function Shot({ name, caption, phone }: { name: string; caption: string; phone?: boolean }) {
  const [open, setOpen] = useState(false);
  const [w, h] = sizes[name] ?? [1400, 896];
  return (
    <figure style={{ margin: '4px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
      <button onClick={() => setOpen(true)} aria-label={'بزرگ کردن عکس: ' + caption} style={{ display: 'block', width: '100%', maxWidth: phone ? 300 : Math.min(w, 760), padding: 0, border: 0, borderRadius: 12, overflow: 'hidden', boxShadow: '0 0 0 1px rgba(42,31,45,.1), 0 8px 22px rgba(42,31,45,.08)', background: '#F3EDF2', cursor: 'zoom-in', aspectRatio: `${w} / ${h}` }}>
        <img src={imgUrl(name)} alt={caption} loading="lazy" style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }} />
      </button>
      <figcaption style={{ fontSize: 12.5, color: '#857685', textAlign: 'center' }}>{caption} · <span style={{ color: '#C23174' }}>برای بزرگ‌تر دیدن بزن</span></figcaption>
      {open ? <Lightbox name={name} caption={caption} onClose={() => setOpen(false)} /> : null}
    </figure>
  );
}

const pS: React.CSSProperties = { margin: 0, fontSize: 14.5, lineHeight: 2, color: '#4E4250' };

function BlockView({ b }: { b: Block }) {
  switch (b.t) {
    case 'p':
      return <p style={pS}><Rich text={b.text} /></p>;
    case 'steps':
      return (
        <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {b.items.map((s, i) => (
            <li key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <span style={{ flex: 'none', width: 26, height: 26, marginTop: 3, borderRadius: '50%', background: 'rgba(194,49,116,.12)', color: '#A52862', fontSize: 13, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{fa(i + 1)}</span>
              <span style={pS}><Rich text={s} /></span>
            </li>
          ))}
        </ol>
      );
    case 'bullets':
      return (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {b.items.map((s, i) => (
            <li key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <span style={{ flex: 'none', width: 7, height: 7, marginTop: 12, borderRadius: '50%', background: '#C23174' }} />
              <span style={pS}><Rich text={s} /></span>
            </li>
          ))}
        </ul>
      );
    case 'tip':
    case 'warn': {
      const w = b.t === 'warn';
      return (
        <div style={{ display: 'flex', gap: 10, padding: '10px 12px', borderRadius: 12, background: w ? 'rgba(201,122,26,.1)' : 'rgba(46,132,120,.09)', color: w ? '#7A4A0E' : '#1F6157' }}>
          <Icon name={w ? 'warning' : 'lightbulb'} size={20} style={{ marginTop: 5, flex: 'none' }} />
          <span style={{ ...pS, color: 'inherit' }}><b>{w ? 'حواست باشه: ' : 'نکته: '}</b><Rich text={b.text} /></span>
        </div>
      );
    }
    case 'img':
      return <Shot name={b.name} caption={b.caption} phone={b.phone} />;
    case 'table':
      return (
        <div style={{ borderRadius: 12, overflow: 'hidden', boxShadow: '0 0 0 1px rgba(42,31,45,.1)' }}>
          {b.rows.map(([a, c], i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(90px,30%) 1fr', background: i === 0 ? 'rgba(194,49,116,.08)' : i % 2 ? '#fff' : '#FCFAFC', borderTop: i ? '1px solid rgba(42,31,45,.07)' : 0 }}>
              <div style={{ padding: '8px 12px', fontSize: 13.5, fontWeight: 700, color: i === 0 ? '#A52862' : '#2A1F2D' }}>{a}</div>
              <div style={{ padding: '8px 12px', fontSize: 13.5, fontWeight: i === 0 ? 700 : 400, color: i === 0 ? '#A52862' : '#4E4250', lineHeight: 1.8 }}><Rich text={c} /></div>
            </div>
          ))}
        </div>
      );
  }
}

/** one topic: intro, then each section as a card */
export function TopicView({ topic, flat }: { topic: Topic; flat?: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ flex: 'none', width: 44, height: 44, borderRadius: 14, background: 'rgba(194,49,116,.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name={topic.icon} size={24} color="#C23174" /></span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 20, fontWeight: 800 }}>{topic.title}</div>
          <div style={{ fontSize: 13.5, color: '#6E5F6F', lineHeight: 1.8 }}>{topic.intro}</div>
        </div>
      </div>
      {topic.sections.map((s, i) => (
        <section key={i} style={flat ? { display: 'flex', flexDirection: 'column', gap: 10, paddingTop: i ? 12 : 0, borderTop: i ? '1px solid rgba(42,31,45,.07)' : 0 } : { ...card, padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {s.h ? <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#2A1F2D' }}>{s.h}</h3> : null}
          {s.blocks.map((b, j) => <BlockView key={j} b={b} />)}
        </section>
      ))}
    </div>
  );
}

/** topic tabs: a sideways-scrolling row of chips on phones, a list on desktop */
function TopicTabs({ items, value, onChange, vertical }: { items: Topic[]; value: string; onChange: (id: string) => void; vertical?: boolean }) {
  const m = useMobile();
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!vertical) row.current?.querySelector<HTMLElement>('[data-on="1"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [value, vertical]);
  return (
    <div ref={row} role="tablist" className={vertical ? undefined : 'noscroll'} style={vertical ? { display: 'flex', flexDirection: 'column', gap: 2 } : { flex: 'none', display: 'flex', gap: 8, overflowX: 'auto', margin: m ? '0 -14px' : 0, padding: m ? '2px 14px 4px' : '2px 0 4px', flexWrap: m ? 'nowrap' : 'wrap' }}>
      {items.map((t) => {
        const a = t.id === value;
        return (
          <button key={t.id} role="tab" aria-selected={a} data-on={a ? '1' : undefined} onClick={() => onChange(t.id)} className={vertical ? 'hov' : undefined}
            style={vertical
              ? { display: 'flex', alignItems: 'center', gap: 10, minHeight: 40, padding: '0 10px', border: 0, borderRadius: 10, background: a ? 'rgba(194,49,116,.09)' : 'transparent', color: a ? '#A52862' : '#4E4250', fontSize: 14, fontWeight: a ? 700 : 500, textAlign: 'right', cursor: 'pointer' }
              : { flex: 'none', display: 'flex', alignItems: 'center', gap: 6, height: 40, padding: '0 14px', border: 0, borderRadius: 20, background: a ? '#C23174' : '#fff', color: a ? '#fff' : '#4E4250', boxShadow: a ? 'none' : '0 0 0 1px rgba(42,31,45,.1)', fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', cursor: 'pointer' }}>
            <Icon name={t.icon} size={19} color={a ? (vertical ? '#C23174' : '#fff') : '#6E5F6F'} fill={a ? 1 : 0} />
            {t.title}
          </button>
        );
      })}
    </div>
  );
}

/** the «راهنما» page; #/help/<topic> opens a topic */
export function Help() {
  const { param, go, setTitle } = useAdmin();
  const m = useMobile();
  const topic = GUIDE.find((t) => t.id === param) ?? GUIDE[0];
  const i = GUIDE.indexOf(topic);
  useEffect(() => setTitle('راهنما', m ? 'آموزش قدم‌به‌قدم هر بخش' : 'آموزش قدم‌به‌قدم هر بخش پنل؛ موضوع رو از سمت راست انتخاب کن'), [setTitle, m]);
  const open = (id: string) => go('help', id);
  const pageOf = topic.pages[0];
  const nav = (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'space-between' }}>
      {i > 0 ? <button onClick={() => open(GUIDE[i - 1].id)} style={btnGhost}><Icon name="chevron_right" size={20} />قبلی: {GUIDE[i - 1].title}</button> : <span />}
      {i < GUIDE.length - 1 ? <button onClick={() => open(GUIDE[i + 1].id)} style={btnGhost}>بعدی: {GUIDE[i + 1].title}<Icon name="chevron_left" size={20} /></button> : null}
    </div>
  );
  const body = (
    <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <TopicView topic={topic} />
      {pageOf && pageOf !== 'student' ? (
        <button onClick={() => go(pageOf)} style={{ ...btnPrimary, alignSelf: m ? 'stretch' : 'flex-start', justifyContent: 'center' }}><Icon name="arrow_back" size={18} />برو به همین بخش</button>
      ) : null}
      {nav}
    </div>
  );
  if (m)
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <TopicTabs items={GUIDE} value={topic.id} onChange={open} />
        {body}
      </div>
    );
  return (
    <div style={{ maxWidth: 1080, margin: '0 auto', display: 'grid', gridTemplateColumns: '220px minmax(0,1fr)', gap: 20, alignItems: 'start' }}>
      <div style={{ ...card, padding: 8, position: 'sticky', top: 16 }}>
        <TopicTabs items={GUIDE} value={topic.id} onChange={open} vertical />
      </div>
      {body}
    </div>
  );
}

/** «راهنمای این صفحه»: the guide topics of the current page, in a dialog */
export function HelpButton({ size }: { size: number }) {
  const { page, go } = useAdmin();
  const m = useMobile();
  const topics = topicsOf(page as Page);
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState('');
  if (!topics.length) return null;
  const topic = topics.find((t) => t.id === cur) ?? topics[0];
  return (
    <>
      <button onClick={() => (setCur(topics[0].id), setOpen(true))} aria-label="راهنمای این صفحه" title="راهنمای این صفحه"
        style={{ flex: 'none', height: size, padding: m ? '0 10px 0 12px' : '0 14px', borderRadius: size / 2, border: 0, background: '#fff', boxShadow: '0 0 0 1px rgba(42,31,45,.08)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: m ? 4 : 6, color: '#A52862', fontSize: m ? 13 : 13.5, fontWeight: 600, cursor: 'pointer' }}>
        <Icon name="help" size={m ? 22 : 20} color="#C23174" />
        {m ? 'راهنما' : 'راهنمای این صفحه'}
      </button>
      {open ? (
        <Dialog title="راهنمای این صفحه" width={780} onClose={() => setOpen(false)}
          footer={<><button onClick={() => setOpen(false)} style={btnGhost}>بستن</button><button onClick={() => (setOpen(false), go('help', topic.id))} style={btnPrimary}><Icon name="menu_book" size={18} />دیدن کل راهنما</button></>}>
          {topics.length > 1 ? <TopicTabs items={topics} value={topic.id} onChange={setCur} /> : null}
          <TopicView key={topic.id} topic={topic} flat />
        </Dialog>
      ) : null}
    </>
  );
}
