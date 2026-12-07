// «رقابت»: competition groups, this week's live board and the history of past weeks (read-only).
import React, { useEffect, useState } from 'react';
import { fa, nf, pct, type CompWeek, type LeaderRow } from '@mp/shared';
import { useAdmin } from '../app';
import { fileUrl, get } from '../api';
import { Avatar, Empty, Icon, card, useMobile } from '../ui';

const wrap: React.CSSProperties = { maxWidth: 1080, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18, animation: 'adIn .25s ease' };
const MEDAL = ['#E0A82E', '#A9A4B5', '#C98A5A'];
interface Group { key: string; name: string; size: number }
interface Hist { group: Group; current: { label: string; rows: LeaderRow[] }; weeks: CompWeek[] }

function Board({ rows }: { rows: LeaderRow[] }) {
  const mobile = useMobile();
  if (rows.length && mobile)
    return (
      <div>
        {rows.map((u, i) => (
          <div key={u.studentId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderTop: '1px solid rgba(42,31,45,.05)' }}>
            <span style={{ flex: 'none', width: 28, height: 28, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 800, background: i < 3 ? MEDAL[i] : 'rgba(42,31,45,.06)', color: i < 3 ? '#fff' : '#4E4250' }}>{fa(i + 1)}</span>
            <Avatar name={u.name} photo={fileUrl(u.avatarUrl)} crop={u.avatarCrop} i={u.studentId} size={34} font={13} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.name}</div>
              <div style={{ fontSize: 12, color: '#857685' }}>{fa(u.exams)} آزمون · دقت {pct(u.acc)} · {fa(u.secPerQ)} ثانیه برای هر سؤال</div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 16, fontWeight: 800 }}>{nf(u.points.total)}</div>
              <div style={{ fontSize: 11, color: '#857685' }}>امتیاز</div>
            </div>
          </div>
        ))}
      </div>
    );
  if (!rows.length) return <div style={{ padding: '14px 20px', fontSize: 13, color: '#857685' }}>کسی آزمون نداده.</div>;
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: '48px minmax(0,1fr) 90px 90px 90px 90px', gap: 8, padding: '8px 20px', fontSize: 12, color: '#857685', borderBottom: '1px solid rgba(42,31,45,.06)' }}>
        <span>رتبه</span><span>دانش‌آموز</span><span>آزمون</span><span>دقت</span><span>ث/سؤال</span><span style={{ textAlign: 'left' }}>امتیاز</span>
      </div>
      {rows.map((u, i) => (
        <div key={u.studentId} style={{ display: 'grid', gridTemplateColumns: '48px minmax(0,1fr) 90px 90px 90px 90px', gap: 8, alignItems: 'center', padding: '10px 20px', borderBottom: '1px solid rgba(42,31,45,.04)' }}>
          <span style={{ width: 26, height: 26, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12.5, fontWeight: 800, background: i < 3 ? MEDAL[i] : 'rgba(42,31,45,.06)', color: i < 3 ? '#fff' : '#6E5F6F' }}>{fa(i + 1)}</span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <Avatar name={u.name} photo={fileUrl(u.avatarUrl)} crop={u.avatarCrop} i={u.studentId} size={30} font={12} />
            <span style={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.name}</span>
          </span>
          <span style={{ fontSize: 13 }}>{fa(u.exams)}</span>
          <span style={{ fontSize: 13 }}>{pct(u.acc)}</span>
          <span style={{ fontSize: 13 }}>{fa(u.secPerQ)}</span>
          <span style={{ fontSize: 14, fontWeight: 800, textAlign: 'left' }}>{nf(u.points.total)}</span>
        </div>
      ))}
    </div>
  );
}

export function Competition() {
  const { setTitle, fail } = useAdmin();
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [g, setG] = useState<string | null>(null);
  const [h, setH] = useState<Hist | null>(null);
  const [open, setOpen] = useState<number | 'cur' | null>('cur');
  useEffect(() => setTitle('رقابت', 'رتبه‌های هفتگی گروه‌ها و تاریخچه‌ی هفته‌های قبل'), [setTitle]);
  useEffect(() => {
    get<Group[]>('/competition/groups')
      .then((x) => (setGroups(x), setG((cur) => cur ?? x[0]?.key ?? null)))
      .catch(fail);
  }, [fail]);
  useEffect(() => {
    if (!g) return;
    setH(null);
    get<Hist>('/competition/history?weeks=26&group=' + encodeURIComponent(g))
      .then(setH)
      .catch(fail);
  }, [g, fail]);
  if (!groups) return null;
  if (!groups.length) return <div style={wrap}><Empty icon="emoji_events" text="هنوز گروهی با دانش‌آموز نیست." /></div>;
  const section = (key: number | 'cur', title: string, sub: string, rows: LeaderRow[], badge?: string) => {
    const isOpen = open === key;
    return (
      <div key={String(key)} style={{ ...card, overflow: 'hidden' }}>
        <button className="hov" onClick={() => setOpen(isOpen ? null : key)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '14px 20px', border: 0, background: 'transparent', cursor: 'pointer', textAlign: 'right', color: '#2A1F2D' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 700 }}>{title}{badge ? <span style={{ marginRight: 8, fontSize: 11.5, fontWeight: 700, color: '#A52862', background: 'rgba(194,49,116,.1)', padding: '2px 8px', borderRadius: 7 }}>{badge}</span> : null}</div>
            <div style={{ fontSize: 12.5, color: '#857685' }}>{sub}</div>
          </div>
          {!isOpen ? (
            <div className="mhide" style={{ display: 'flex', gap: 6 }}>
              {rows.slice(0, 3).map((u, i) => (
                <span key={u.studentId} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12.5, fontWeight: 600, background: 'rgba(42,31,45,.04)', padding: '3px 10px 3px 4px', borderRadius: 12 }}>
                  <span style={{ width: 18, height: 18, borderRadius: '50%', background: MEDAL[i], color: '#fff', fontSize: 10.5, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{fa(i + 1)}</span>
                  {u.name.split(' ')[0]}
                </span>
              ))}
            </div>
          ) : null}
          <span style={{ display: 'flex', color: '#A598A6', transform: `rotate(${isOpen ? 180 : 0}deg)`, transition: 'transform .2s' }}><Icon name="expand_more" size={20} /></span>
        </button>
        {isOpen ? <Board rows={rows} /> : null}
      </div>
    );
  };
  return (
    <div style={wrap}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {groups.map((x) => (
          <button key={x.key} onClick={() => setG(x.key)} style={{ height: 34, padding: '0 14px', borderRadius: 17, border: 0, cursor: 'pointer', fontSize: 13.5, fontWeight: 600, background: g === x.key ? '#C23174' : '#fff', color: g === x.key ? '#fff' : '#2A1F2D', boxShadow: g === x.key ? 'none' : '0 1px 3px rgba(42,31,45,.08)' }}>
            {x.name} · {fa(x.size)} نفر
          </button>
        ))}
      </div>
      {!h ? null : (
        <>
          {section('cur', 'این هفته · ' + h.current.label, fa(h.current.rows.length) + ' نفر تا الان آزمون دادن · رتبه‌ها با هر آزمون عوض می‌شن', h.current.rows, 'زنده')}
          <div style={{ fontSize: 14, fontWeight: 700, marginTop: 6 }}>تاریخچه‌ی هفته‌ها</div>
          {h.weeks.length ? (
            h.weeks.map((w) => section(w.weeksAgo, w.label, (w.weeksAgo === 1 ? 'هفته‌ی پیش' : fa(w.weeksAgo) + ' هفته پیش') + ' · ' + fa(w.rows.length) + ' از ' + fa(w.size) + ' نفر شرکت کردن', w.rows))
          ) : (
            <Empty icon="event_repeat" text="هنوز هفته‌ی تموم‌شده‌ای که کسی توش آزمون داده باشه نیست." />
          )}
        </>
      )}
    </div>
  );
}
