// The bell (staff notifications + turning push on for this device) and «ارسال اعلان» (announcements to students).
import React, { useCallback, useEffect, useState } from 'react';
import { GRADES, fa, fmtDT, type AdminStudentDTO, type Taxonomy } from '@mp/shared';
import { useAdmin, type Page } from '../app';
import { ApiError, get, post } from '../api';
import { Dialog, Empty, Icon, Labeled, btnGhost, btnPrimary, card, input } from '../ui';
import { enablePush, pushState, type PushState } from '../push';

interface StaffNotif { id: number; kind: string; title: string; body: string; link: string; read: boolean; at: string }
const KIND_ICON: Record<string, [string, string]> = { message: ['chat', '#2E8478'], request: ['assignment_ind', '#A8741A'], team: ['person_add', '#7B52B0'] };

const PUSH_TEXT: Record<PushState, string> = {
  on: 'اعلان روی این دستگاه روشنه.',
  off: 'اعلان روی این دستگاه خاموشه؛ روشنش کن تا پیام‌ها و درخواست‌ها رو فوری بفهمی.',
  denied: 'اجازه‌ی اعلان برای این سایت بسته شده. از تنظیمات مرورگر / گوشی، اعلان مامان پاپلی رو روشن کن.',
  unsupported: 'این مرورگر اعلان نمی‌گیره. از Chrome یا اپ اندروید پنل استفاده کن.',
  'ios-install': 'روی آیفون، اول پنل رو به صفحه‌ی اصلی اضافه کن (Safari ← اشتراک‌گذاری ← Add to Home Screen) و از اون‌جا بازش کن.',
};

export function PushCard({ compact }: { compact?: boolean }) {
  const [st, setSt] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => void pushState().then(setSt).catch(() => setSt('unsupported')), []);
  if (!st) return null;
  const on = st === 'on';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: compact ? '10px 12px' : '12px 14px', borderRadius: 14, background: on ? 'rgba(187,231,225,.35)' : 'rgba(254,236,200,.5)' }}>
      <Icon name={on ? 'notifications_active' : 'notifications_off'} size={22} color={on ? '#2E8478' : '#A8741A'} />
      <span style={{ flex: 1, minWidth: 180, fontSize: 13, lineHeight: 1.8 }}>{PUSH_TEXT[st]}</span>
      {st === 'off' ? (
        <button disabled={busy} onClick={async () => { setBusy(true); try { setSt(await enablePush()); } catch { setSt('unsupported'); } finally { setBusy(false); } }} style={{ ...btnPrimary, opacity: busy ? 0.5 : 1 }}>
          <Icon name="notifications" size={18} />روشن کردن اعلان
        </button>
      ) : null}
    </div>
  );
}

/** Bell with the unread count; opens the list. */
export function NotifBell({ size = 38 }: { size?: number }) {
  const { go, fail, page } = useAdmin();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ unread: number; items: StaffNotif[] } | null>(null);
  const load = useCallback(() => get<{ unread: number; items: StaffNotif[] }>('/notifications').then(setData).catch(() => {}), []);
  useEffect(() => {
    void load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load, page]);
  const openItem = async (n: StaffNotif) => {
    try {
      if (!n.read) await post('/notifications/read', { id: n.id });
    } catch (e) {
      fail(e);
    }
    setOpen(false);
    void load();
    const [p, param] = n.link.split('/');
    if (p) go(p as Page, param, 'dash');
  };
  const unread = data?.unread ?? 0;
  return (
    <>
      <button aria-label={'اعلان‌ها' + (unread ? ' · ' + fa(unread) + ' خوانده‌نشده' : '')} onClick={() => (setOpen(true), void load())} style={{ position: 'relative', flex: 'none', width: size, height: size, borderRadius: '50%', border: 0, background: '#fff', boxShadow: '0 0 0 1px rgba(42,31,45,.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#4E4250' }}>
        <Icon name="notifications" size={22} fill={unread ? 1 : 0} color={unread ? '#C23174' : '#4E4250'} />
        {unread ? <span style={{ position: 'absolute', top: -3, right: -3, minWidth: 18, height: 18, padding: '0 5px', borderRadius: 9, background: '#C23174', color: '#fff', fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{fa(unread)}</span> : null}
      </button>
      {open ? (
        <Dialog title="اعلان‌ها" width={520} onClose={() => setOpen(false)}>
          <PushCard compact />
          {data?.items.length ? (
            <>
              {unread ? <button onClick={async () => { await post('/notifications/read', {}).catch(fail); void load(); }} style={{ ...btnGhost, alignSelf: 'flex-start', height: 32 }}><Icon name="done_all" size={17} />خواندن همه</button> : null}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {data.items.map((n) => {
                  const [ic, col] = KIND_ICON[n.kind] ?? ['notifications', '#857685'];
                  return (
                    <button key={n.id} className="hov" onClick={() => void openItem(n)} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '10px 10px', border: 0, borderRadius: 12, background: n.read ? 'transparent' : 'rgba(194,49,116,.06)', cursor: 'pointer', textAlign: 'right', color: '#2A1F2D' }}>
                      <span style={{ flex: 'none', width: 36, height: 36, borderRadius: 12, background: '#fff', boxShadow: '0 0 0 1px rgba(42,31,45,.08)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name={ic} size={20} color={col} /></span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'block', fontSize: 14, fontWeight: n.read ? 600 : 800 }}>{n.title}</span>
                        <span style={{ display: 'block', fontSize: 12.5, color: '#6E5F6F', lineHeight: 1.7 }}>{n.body}</span>
                        <span style={{ display: 'block', fontSize: 11.5, color: '#A598A6', marginTop: 2 }}>{fmtDT(n.at)}</span>
                      </span>
                      {!n.read ? <span style={{ flex: 'none', width: 8, height: 8, borderRadius: '50%', background: '#C23174', marginTop: 6 }} /> : null}
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <Empty icon="notifications" text="هنوز اعلانی نداری. پیام شاگردها، درخواست‌های تغییر اطلاعات و عضوهای جدید تیم این‌جا میان." />
          )}
        </Dialog>
      ) : null}
    </>
  );
}

// ---------- «ارسال اعلان» ----------
type AudKind = 'all' | 'grade' | 'field' | 'mine' | 'student';
interface Sent { id: number; title: string; body: string; audience: { kind: AudKind; value?: string }; recipients: number; at: string; by: string | null }

export function Announce() {
  const { setTitle, toast, ownerish, me } = useAdmin();
  const [aud, setAud] = useState<{ kind: AudKind; value: string }>({ kind: ownerish || me.scope === 'all' ? 'all' : 'mine', value: '' });
  const [title, setT] = useState('');
  const [body, setB] = useState('');
  const [count, setCount] = useState<number | null>(null);
  const [fields, setFields] = useState<string[]>([]);
  const [students, setStudents] = useState<AdminStudentDTO[]>([]);
  const [hist, setHist] = useState<Sent[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const everyone = ownerish || me.scope === 'all';
  useEffect(() => setTitle('ارسال اعلان', 'پیامی که توی بخش «اعلان‌ها»ی اپ دانش‌آموز می‌شینه و روی گوشیشون نوتیفیکیشن می‌شه'), [setTitle]);
  useEffect(() => {
    get<{ taxonomy: Taxonomy }>('/structure').then((s) => setFields(s.taxonomy.fields)).catch(() => {});
    get<AdminStudentDTO[]>('/students').then(setStudents).catch(() => {});
    get<Sent[]>('/broadcasts').then(setHist).catch(() => setHist([]));
  }, []);
  useEffect(() => {
    if ((aud.kind === 'grade' || aud.kind === 'field' || aud.kind === 'student') && !aud.value) return setCount(null);
    post<{ count: number }>('/broadcast/count', aud).then((r) => setCount(r.count)).catch(() => setCount(null));
  }, [aud]);
  const audLabel = (a: { kind: AudKind; value?: string }) =>
    a.kind === 'all' ? 'همه‌ی دانش‌آموزان' : a.kind === 'grade' ? 'پایه‌ی ' + a.value : a.kind === 'field' ? 'رشته‌ی ' + a.value : a.kind === 'mine' ? 'شاگردای خودم' : students.find((s) => String(s.id) === a.value)?.name ?? 'یک دانش‌آموز';
  const send = async () => {
    setBusy(true);
    try {
      const r = await post<{ sent: number }>('/broadcast', { title, body, audience: aud });
      toast('اعلان برای ' + fa(r.sent) + ' دانش‌آموز فرستاده شد');
      setT('');
      setB('');
      setConfirm(false);
      setHist(await get<Sent[]>('/broadcasts'));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'فرستاده نشد.');
      setConfirm(false);
    } finally {
      setBusy(false);
    }
  };
  const opts: [AudKind, string][] = [...(everyone ? [['all', 'همه‌ی دانش‌آموزان'], ['grade', 'یک پایه'], ['field', 'یک رشته']] as [AudKind, string][] : []), ['mine', 'شاگردای خودم'], ['student', 'یک دانش‌آموز']];
  const chip = (on: boolean): React.CSSProperties => ({ height: 38, padding: '0 14px', borderRadius: 19, border: 0, cursor: 'pointer', fontSize: 13.5, fontWeight: 600, background: on ? '#C23174' : '#fff', color: on ? '#fff' : '#2A1F2D', boxShadow: on ? 'none' : '0 0 0 1px rgba(42,31,45,.12)' });
  return (
    <div style={{ maxWidth: 820, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <PushCard />
      <div style={{ ...card, padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ fontSize: 16, fontWeight: 800 }}>اعلان جدید</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: '#4E4250' }}>۱. برای کی؟</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {opts.map(([k, l]) => <button key={k} onClick={() => (setAud({ kind: k, value: '' }), setErr(null))} style={chip(aud.kind === k)}>{l}</button>)}
          </div>
          {aud.kind === 'grade' ? (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{GRADES.map((g) => <button key={g} onClick={() => setAud({ ...aud, value: g })} style={chip(aud.value === g)}>{g}</button>)}</div>
          ) : null}
          {aud.kind === 'field' ? (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{fields.map((f) => <button key={f} onClick={() => setAud({ ...aud, value: f })} style={chip(aud.value === f)}>{f}</button>)}</div>
          ) : null}
          {aud.kind === 'student' ? (
            <select value={aud.value} onChange={(e) => setAud({ ...aud, value: e.target.value })} style={{ ...input, maxWidth: 420 }}>
              <option value="">انتخاب دانش‌آموز…</option>
              {students.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.grade} · {s.field}</option>)}
            </select>
          ) : null}
          <div style={{ fontSize: 12.5, color: count ? '#1F6157' : '#857685', fontWeight: 600 }}>
            {count == null ? 'یکی رو انتخاب کن.' : count ? fa(count) + ' دانش‌آموز این اعلان رو می‌گیرن.' : 'با این انتخاب هیچ دانش‌آموزی نیست.'}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: '#4E4250' }}>۲. چی بنویسیم؟</span>
          <Labeled text="عنوان (کوتاه؛ همینه که روی گوشی پررنگ نشون داده می‌شه)"><input value={title} onChange={(e) => (setT(e.target.value), setErr(null))} maxLength={80} placeholder="مثلاً آزمون جمع‌بندی جمعه" style={input} /></Labeled>
          <Labeled text="متن"><textarea value={body} onChange={(e) => (setB(e.target.value), setErr(null))} maxLength={500} rows={4} placeholder="مثلاً جمعه ساعت ۱۰ آزمون جمع‌بندی شیمی داریم. از بخش «آزمون جدید» بسازش." style={{ ...input, height: 'auto', padding: '10px 12px', lineHeight: 1.9, resize: 'vertical' }} /></Labeled>
          <div style={{ fontSize: 12, color: '#857685' }}>{fa(body.length)} از ۵۰۰ حرف</div>
        </div>
        {/* how it looks on the phone */}
        {title || body ? (
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: 12, borderRadius: 16, background: '#2A1F2D', color: '#fff', maxWidth: 420 }}>
            <span style={{ flex: 'none', width: 34, height: 34, borderRadius: 10, background: `url(${import.meta.env.BASE_URL}brand-sheet.png) no-repeat`, backgroundSize: '147px auto', backgroundPosition: '-102.6px -12.2px' }} />
            <span style={{ minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 11.5, opacity: 0.7 }}>مامان پاپلی · الان</span>
              <span style={{ display: 'block', fontSize: 14, fontWeight: 700 }}>{title || 'عنوان'}</span>
              <span style={{ display: 'block', fontSize: 13, opacity: 0.9, lineHeight: 1.7 }}>{body || 'متن'}</span>
            </span>
          </div>
        ) : null}
        {err ? <div style={{ fontSize: 13, color: '#9A2E48' }}>{err}</div> : null}
        <button disabled={!title.trim() || !body.trim() || !count} onClick={() => setConfirm(true)} style={{ ...btnPrimary, height: 44, alignSelf: 'flex-start', opacity: !title.trim() || !body.trim() || !count ? 0.45 : 1 }}>
          <Icon name="send" size={18} />ارسال اعلان{count ? ' برای ' + fa(count) + ' نفر' : ''}
        </button>
      </div>

      <div style={{ ...card, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 15, fontWeight: 800 }}>اعلان‌های فرستاده‌شده</div>
        {hist == null ? null : hist.length ? (
          hist.map((h) => (
            <div key={h.id} style={{ padding: '10px 12px', borderRadius: 12, background: '#FAF6F9' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <b style={{ fontSize: 14 }}>{h.title}</b>
                <span style={{ fontSize: 12, color: '#857685' }}>{audLabel(h.audience)} · {fa(h.recipients)} نفر · {fmtDT(h.at)}{h.by ? ' · ' + h.by : ''}</span>
              </div>
              <div style={{ fontSize: 13, color: '#4E4250', lineHeight: 1.8 }}>{h.body}</div>
            </div>
          ))
        ) : (
          <Empty icon="campaign" text="هنوز اعلانی نفرستادی." />
        )}
      </div>

      {confirm ? (
        <Dialog title="ارسال اعلان" width={440} onClose={() => setConfirm(false)} footer={<>
          <button onClick={() => setConfirm(false)} style={btnGhost}>انصراف</button>
          <button disabled={busy} onClick={() => void send()} style={{ ...btnPrimary, opacity: busy ? 0.5 : 1 }}>بله، بفرست</button>
        </>}>
          <div style={{ fontSize: 14, lineHeight: 1.9 }}>«{title}» برای <b>{audLabel(aud)}</b> ({fa(count ?? 0)} نفر) فرستاده بشه؟ بعد از ارسال پس گرفته نمی‌شه.</div>
        </Dialog>
      ) : null}
    </div>
  );
}
