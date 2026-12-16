// «درخواست‌های عضویت» (Students page): how students sign up (open / with approval), the requests
// students sent from the app, and students the team adds before they sign up (one, or a list).
import React, { useCallback, useEffect, useState } from 'react';
import { GRADUATE, fa, type SignupMode, type StudentRequestDTO, type Taxonomy } from '@mp/shared';
import { useAdmin } from '../app';
import { del, get, post, put } from '../api';
import { Dialog, Empty, Icon, Labeled, btnGhost, btnPrimary, card, input, linkBtn, useMobile } from '../ui';

const sel: React.CSSProperties = { ...input, appearance: 'auto' };
const fmt = (iso: string) => new Date(iso).toLocaleDateString('fa-IR', { month: 'long', day: 'numeric' });

interface Opts { grades: string[]; fields: string[]; mentors: { id: number; name: string }[] }
function useOpts(): Opts {
  const [o, setO] = useState<Opts>({ grades: [], fields: [], mentors: [] });
  useEffect(() => {
    void Promise.all([get<{ taxonomy: Taxonomy }>('/structure'), get<{ id: number; name: string }[]>('/mentors')])
      .then(([s, m]) => setO({ grades: [...s.taxonomy.grades, ...(s.taxonomy.graduate ? [GRADUATE] : [])], fields: s.taxonomy.fields, mentors: m }))
      .catch(() => {});
  }, []);
  return o;
}

/** grade / field / mentor the team may fill in ahead (the student can still change grade and field) */
function Extras({ o, v, set }: { o: Opts; v: { grade: string; field: string; mentorId: string }; set: (x: { grade: string; field: string; mentorId: string }) => void }) {
  return (
    <div data-cols style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 8 }}>
      <Labeled text="مقطع (اختیاری)"><select value={v.grade} onChange={(e) => set({ ...v, grade: e.target.value })} style={sel}><option value="">— خودش انتخاب کنه —</option>{o.grades.map((g) => <option key={g}>{g}</option>)}</select></Labeled>
      <Labeled text="رشته (اختیاری)"><select value={v.field} onChange={(e) => set({ ...v, field: e.target.value })} style={sel}><option value="">— خودش انتخاب کنه —</option>{o.fields.map((g) => <option key={g}>{g}</option>)}</select></Labeled>
      <Labeled text="منتور (اختیاری)"><select value={v.mentorId} onChange={(e) => set({ ...v, mentorId: e.target.value })} style={sel}><option value="">— خودکار —</option>{o.mentors.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Labeled>
    </div>
  );
}
const extrasBody = (v: { grade: string; field: string; mentorId: string }) => ({ grade: v.grade || null, field: v.field || null, mentorId: v.mentorId ? Number(v.mentorId) : null });

function AddOne({ o, onClose, onDone }: { o: Opts; onClose: () => void; onDone: () => void }) {
  const { toast } = useAdmin();
  const [v, setV] = useState({ name: '', phone: '' });
  const [x, setX] = useState({ grade: '', field: '', mentorId: '' });
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    try {
      await post('/student-requests', { ...v, ...extrasBody(x) });
      toast(v.name.trim() + ' اضافه شد؛ حالا می‌تونه با شماره‌اش ثبت‌نامش رو کامل کنه');
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'اضافه نشد.');
    }
  };
  return (
    <Dialog title="افزودن دانش‌آموز" width={620} onClose={onClose} err={err} footer={<><button onClick={onClose} style={btnGhost}>انصراف</button><button onClick={save} style={btnPrimary}><Icon name="person_add" size={18} />افزودن</button></>}>
      <div style={{ fontSize: 13, color: '#6E5F6F', lineHeight: 1.9 }}>دانش‌آموز رو از قبل اضافه کن. بعد توی اپ، از «ورود» شماره‌اش رو می‌زنه، رمز می‌سازه و ثبت‌نامش کامل می‌شه؛ دیگه منتظر تأیید نمی‌مونه.</div>
      <div data-cols style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <Labeled text="اسم و فامیل"><input value={v.name} onChange={(e) => (setV({ ...v, name: e.target.value }), setErr(null))} placeholder="مثلاً نازنین رحیمی" style={input} /></Labeled>
        <Labeled text="شماره موبایل"><input value={v.phone} onChange={(e) => (setV({ ...v, phone: e.target.value }), setErr(null))} placeholder="09…" inputMode="numeric" maxLength={11} style={{ ...input, direction: 'ltr', textAlign: 'right' }} /></Labeled>
      </div>
      <Extras o={o} v={x} set={setX} />
    </Dialog>
  );
}

function AddList({ o, onClose, onDone }: { o: Opts; onClose: () => void; onDone: () => void }) {
  const { toast } = useAdmin();
  const [text, setText] = useState('');
  const [x, setX] = useState({ grade: '', field: '', mentorId: '' });
  const [res, setRes] = useState<{ added: number; skipped: { line: number; text: string; reason: string }[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const lines = text.split('\n').filter((l) => l.trim()).length;
  const save = async () => {
    try {
      const r = await post<{ added: number; skipped: { line: number; text: string; reason: string }[] }>('/student-requests/bulk', { text, ...extrasBody(x) });
      setRes(r);
      if (r.added) toast(fa(r.added) + ' دانش‌آموز اضافه شد');
      if (!r.skipped.length) onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'اضافه نشد.');
    }
  };
  return (
    <Dialog title="افزودن لیست دانش‌آموزها" width={720} onClose={res?.added ? onDone : onClose} err={err}
      footer={<><button onClick={res?.added ? onDone : onClose} style={btnGhost}>{res ? 'بستن' : 'انصراف'}</button><button onClick={save} disabled={!lines} style={{ ...btnPrimary, opacity: lines ? 1 : 0.5 }}><Icon name="group_add" size={18} />افزودن {fa(lines)} نفر</button></>}>
      <div style={{ fontSize: 13, color: '#6E5F6F', lineHeight: 1.9 }}>هر خط یه نفر: <b>اسم و فامیل، شماره</b>. ترتیب مهم نیست؛ می‌تونی از اکسل کپی کنی و این‌جا بچسبونی.</div>
      <textarea value={text} onChange={(e) => (setText(e.target.value), setRes(null))} rows={8} placeholder={'نازنین رحیمی، 09121112233\nعلی محمدی  09351234567'} style={{ ...input, height: 'auto', padding: '10px 12px', lineHeight: 1.9, fontFamily: 'inherit', resize: 'vertical' }} />
      <div style={{ fontSize: 12.5, fontWeight: 700, color: '#4E4250' }}>برای همه‌ی این لیست (اختیاری):</div>
      <Extras o={o} v={x} set={setX} />
      {res ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 12px', borderRadius: 12, background: '#FAF6F9', fontSize: 13 }}>
          <b style={{ color: '#1F6157' }}>{fa(res.added)} نفر اضافه شد.</b>
          {res.skipped.length ? <b style={{ color: '#9A2E48' }}>{fa(res.skipped.length)} خط اضافه نشد:</b> : null}
          {res.skipped.slice(0, 20).map((s) => (
            <div key={s.line} style={{ display: 'flex', gap: 8 }}><span style={{ color: '#857685', whiteSpace: 'nowrap' }}>خط {fa(s.line)}</span><span style={{ minWidth: 0 }}>«{s.text}» · {s.reason}</span></div>
          ))}
        </div>
      ) : null}
    </Dialog>
  );
}

/** the mode switch: open sign-up, or name + phone and an admin approves */
function ModeCard({ mode, canSwitch, onChange }: { mode: SignupMode; canSwitch: boolean; onChange: (m: SignupMode) => void }) {
  const opt = (m: SignupMode, icon: string, t: string, d: string) => {
    const on = mode === m;
    return (
      <button key={m} disabled={!canSwitch || on} onClick={() => onChange(m)} style={{ flex: '1 1 240px', display: 'flex', gap: 10, alignItems: 'flex-start', textAlign: 'right', padding: '12px 14px', borderRadius: 14, border: 0, cursor: canSwitch && !on ? 'pointer' : 'default', background: on ? 'rgba(194,49,116,.08)' : '#fff', boxShadow: on ? 'inset 0 0 0 2px #C23174' : 'inset 0 0 0 1px rgba(42,31,45,.1)', color: '#2A1F2D' }}>
        <Icon name={on ? 'radio_button_checked' : 'radio_button_unchecked'} size={20} color={on ? '#C23174' : '#A598A6'} style={{ marginTop: 2 }} />
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 14, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}><Icon name={icon} size={18} color="#A52862" />{t}</span>
          <span style={{ fontSize: 12.5, color: '#6E5F6F', lineHeight: 1.8 }}>{d}</span>
        </span>
      </button>
    );
  };
  return (
    <div style={{ ...card, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ fontSize: 15, fontWeight: 800 }}>روش ثبت‌نام دانش‌آموزها</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {opt('open', 'lock_open', 'آزاد', 'هر کسی اپ رو داره خودش ثبت‌نام می‌کنه (اسم، شماره، رمز، تاریخ تولد، مقطع، رشته) و وارد می‌شه.')}
        {opt('approval', 'how_to_reg', 'با تأیید ادمین', 'دانش‌آموز فقط اسم و شماره‌اش رو می‌فرسته. بعد از تأیید شما (یا اگه از قبل اضافه‌اش کرده باشید)، با شماره‌اش وارد می‌شه، رمز می‌سازه و ثبت‌نامش رو کامل می‌کنه.')}
      </div>
      {!canSwitch ? <div style={{ fontSize: 12, color: '#857685' }}>عوض کردن روش ثبت‌نام با کسیه که دسترسی کامل «تیم و تنظیمات» داره.</div> : null}
    </div>
  );
}

type Tab = 'pending' | 'approved' | 'rejected';
export function Membership({ onCount }: { onCount?: (n: number) => void }) {
  const { toast, fail, acc, refreshBadges } = useAdmin();
  const mobile = useMobile();
  const o = useOpts();
  const [mode, setMode] = useState<SignupMode | null>(null);
  const [rows, setRows] = useState<StudentRequestDTO[] | null>(null);
  const [tab, setTab] = useState<Tab>('pending');
  const [dlg, setDlg] = useState<null | 'one' | 'list'>(null);
  const load = useCallback(() => {
    void get<StudentRequestDTO[]>('/student-requests').then((r) => (setRows(r), onCount?.(r.filter((x) => x.status === 'pending').length))).catch(fail);
    refreshBadges();
  }, [fail, onCount, refreshBadges]);
  useEffect(() => {
    void get<{ mode: SignupMode }>('/signup-mode').then((r) => setMode(r.mode)).catch(fail);
    load();
  }, [load, fail]);
  const switchMode = async (m: SignupMode) => {
    if (m === 'approval' && !window.confirm('از این به بعد دانش‌آموز جدید فقط با تأیید شما وارد اپ می‌شه. دانش‌آموزهای فعلی مثل قبل وارد می‌شن. ادامه؟')) return;
    try {
      setMode((await put<{ mode: SignupMode }>('/signup-mode', { mode: m })).mode);
      toast(m === 'approval' ? 'ثبت‌نام از این به بعد با تأیید ادمینه' : 'ثبت‌نام آزاد شد');
    } catch (e) {
      fail(e);
    }
  };
  const act = async (x: StudentRequestDTO, a: 'approve' | 'reject' | 'delete') => {
    if (a === 'delete' && !window.confirm('«' + x.name + '» از این لیست پاک بشه؟' + (x.status === 'approved' ? ' دیگه نمی‌تونه با این شماره ثبت‌نام کنه.' : ''))) return;
    try {
      if (a === 'delete') await del('/student-requests/' + x.id);
      else await post(`/student-requests/${x.id}/${a}`, {});
      toast(a === 'approve' ? x.name + ' تأیید شد؛ حالا با شماره‌اش وارد اپ می‌شه' : a === 'reject' ? 'درخواست ' + x.name + ' رد شد' : 'پاک شد');
      load();
    } catch (e) {
      fail(e);
    }
  };
  if (!rows || !mode) return null;
  const n = (t: Tab) => rows.filter((x) => x.status === t).length;
  const list = rows.filter((x) => x.status === tab);
  const tabs: [Tab, string][] = [['pending', 'در انتظار تأیید'], ['approved', 'تأییدشده، هنوز ثبت‌نام نکرده'], ['rejected', 'ردشده']];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <ModeCard mode={mode} canSwitch={acc('team') === 'full'} onChange={switchMode} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button onClick={() => setDlg('one')} style={btnPrimary}><Icon name="person_add" size={18} />افزودن دانش‌آموز</button>
        <button onClick={() => setDlg('list')} style={btnGhost}><Icon name="group_add" size={18} />افزودن لیست (از اکسل)</button>
      </div>
      {mode === 'open' ? <div style={{ fontSize: 12.5, color: '#857685', lineHeight: 1.8 }}>الان ثبت‌نام آزاده؛ کسایی که این‌جا اضافه می‌کنی هم از «ثبت‌نام» معمولی با همین شماره عضو می‌شن.</div> : null}
      <div className={mobile ? 'noscroll' : undefined} style={{ display: 'flex', gap: 6, flexWrap: mobile ? 'nowrap' : 'wrap', overflowX: mobile ? 'auto' : undefined }}>
        {tabs.map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} style={{ flex: 'none', height: 36, padding: '0 14px', borderRadius: 18, border: 0, cursor: 'pointer', fontSize: 13, fontWeight: 600, background: tab === k ? '#C23174' : '#fff', color: tab === k ? '#fff' : '#4E4250', boxShadow: tab === k ? 'none' : '0 0 0 1px rgba(42,31,45,.1)', display: 'flex', alignItems: 'center', gap: 6 }}>
            {l}
            <span style={{ minWidth: 22, height: 22, padding: '0 6px', borderRadius: 11, fontSize: 12, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', background: tab === k ? '#fff' : 'rgba(194,49,116,.1)', color: '#A52862' }}>{fa(n(k))}</span>
          </button>
        ))}
      </div>
      {!list.length ? (
        <Empty icon="how_to_reg" text={tab === 'pending' ? 'درخواست تازه‌ای نیست.' : tab === 'approved' ? 'کسی منتظر کامل کردن ثبت‌نام نیست.' : 'درخواست ردشده‌ای نیست.'} />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {list.map((x) => (
            <div key={x.id} style={{ ...card, padding: '12px 14px', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 700, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  {x.name}
                  <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 7, background: x.origin === 'app' ? 'rgba(218,191,234,.45)' : 'rgba(187,231,225,.6)', color: x.origin === 'app' ? '#4A3570' : '#1F6157' }}>{x.origin === 'app' ? 'درخواست از اپ' : 'اضافه‌شده توسط تیم'}</span>
                </div>
                <div style={{ fontSize: 12.5, color: '#857685', marginTop: 2 }}>
                  <span style={{ direction: 'ltr', unicodeBidi: 'embed' }}>{fa(x.phone)}</span>
                  {'  |  '}{fmt(x.createdAt)}
                  {[x.grade, x.field, x.mentorName && 'منتور: ' + x.mentorName].filter(Boolean).map((t) => '  |  ' + t).join('')}
                  {x.deciderName && x.status !== 'pending' ? '  |  ' + (x.status === 'approved' ? 'تأیید: ' : 'رد: ') + x.deciderName : ''}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {x.status !== 'approved' ? <button onClick={() => act(x, 'approve')} style={{ ...btnPrimary, height: 36 }}><Icon name="check" size={18} />تأیید</button> : null}
                {x.status === 'pending' ? <button onClick={() => act(x, 'reject')} style={{ ...btnGhost, height: 36, color: '#9A2E48' }}><Icon name="close" size={18} />رد</button> : null}
                <button onClick={() => act(x, 'delete')} style={{ ...linkBtn, height: 36, color: '#9A2E48' }}><Icon name="delete" size={17} />پاک کردن</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {dlg === 'one' ? <AddOne o={o} onClose={() => setDlg(null)} onDone={() => (setDlg(null), setTab('approved'), load())} /> : null}
      {dlg === 'list' ? <AddList o={o} onClose={() => setDlg(null)} onDone={() => (setDlg(null), setTab('approved'), load())} /> : null}
    </div>
  );
}
