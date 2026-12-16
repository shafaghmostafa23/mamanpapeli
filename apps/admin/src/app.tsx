// Admin shell: auth, sidebar navigation (hash routes), header, toast and «پروفایل من».
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { type StaffDTO, type AccessArea, en, fa } from '@mp/shared';
import { ApiError, fileUrl, get, getToken, patch, post, put, setToken, setUnauthorizedHandler, upload } from './api';
import { Avatar, Dialog, Icon, Labeled, Toast, btnGhost, btnPrimary, input, linkBtn, useMobile } from './ui';
import { NotifBell } from './pages/notify';
import { HelpButton } from './pages/help';
import { registerSw, syncAppAuth } from './push';
import { UpdateBanner } from './update';

export type Page = 'dash' | 'mentees' | 'students' | 'student' | 'comp' | 'notify' | 'bank' | 'app' | 'team' | 'help';

interface Ctx {
  me: StaffDTO;
  setMe: (m: StaffDTO) => void;
  page: Page;
  param: string | null;
  back: Page;
  go: (p: Page, param?: string | number, back?: Page) => void;
  toast: (m: string) => void;
  fail: (e: unknown) => void;
  acc: (a: AccessArea) => 'none' | 'view' | 'full';
  ownerish: boolean;
  setTitle: (t: string, sub?: string) => void;
  badges: { requests: number; unread: number; members: number };
  refreshBadges: () => void;
}
const AdminCtx = createContext<Ctx | null>(null);
export const useAdmin = () => useContext(AdminCtx)!;

const NAV: [Page, string, string][] = [
  ['dash', 'داشبورد', 'space_dashboard'],
  ['mentees', 'شاگردای من', 'diversity_3'],
  ['students', 'دانش‌آموزان', 'school'],
  ['comp', 'رقابت', 'emoji_events'],
  ['notify', 'ارسال اعلان', 'campaign'],
  ['bank', 'بانک سؤال', 'inventory_2'],
  ['app', 'تجربه‌ی اپ', 'smartphone'],
  ['team', 'تیم و تنظیمات', 'group'],
  ['help', 'راهنما', 'menu_book'],
];

function parseHash(): { page: Page; param: string | null } {
  const [p, param] = location.hash.replace(/^#\/?/, '').split('/');
  return { page: (NAV.some((n) => n[0] === p) || p === 'student' ? p : 'dash') as Page, param: param ?? null };
}

export function Shell({ pages }: { pages: Record<Page, React.ComponentType> }) {
  const [me, setMe] = useState<StaffDTO | null>(null);
  const [booting, setBooting] = useState(true);
  const [route, setRoute] = useState(parseHash);
  const [back, setBack] = useState<Page>('dash');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [title, setTitleS] = useState<[string, string]>(['', '']);
  const [badges, setBadges] = useState({ requests: 0, unread: 0, members: 0 });
  const [meOpen, setMeOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const mobile = useMobile();
  const tt = useRef<number>(undefined);

  const toast = useCallback((m: string) => {
    clearTimeout(tt.current);
    setToastMsg(m);
    tt.current = window.setTimeout(() => setToastMsg(null), 2800);
  }, []);
  const fail = useCallback((e: unknown) => toast(e instanceof ApiError ? e.message : 'یه مشکلی پیش اومد.'), [toast]);
  const setTitle = useCallback((t: string, sub?: string) => setTitleS((cur) => (cur[0] === t && cur[1] === (sub ?? '') ? cur : [t, sub ?? ''])), []);
  const logout = useCallback(() => {
    setToken(null);
    setMe(null);
    syncAppAuth();
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    const onHash = () => setRoute(parseHash());
    window.addEventListener('hashchange', onHash);
    if (getToken()) get<StaffDTO>('/me').then(setMe).catch(() => setToken(null)).finally(() => setBooting(false));
    else setBooting(false);
    return () => window.removeEventListener('hashchange', onHash);
  }, [logout]);

  const refreshBadges = useCallback(async () => {
    try {
      const [reqs, mentees, mem] = await Promise.all([get<{ status: string }[]>('/requests'), get<{ unread: number }[]>('/mentees'), get<{ pending: number }>('/student-requests/count').catch(() => ({ pending: 0 }))]);
      setBadges({ requests: reqs.filter((r) => r.status === 'pending').length, unread: mentees.filter((m) => m.unread > 0).length, members: mem.pending });
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    if (me) void refreshBadges();
  }, [me, refreshBadges, route.page]);
  // the Android app checks notifications in the background with this sign-in; browsers keep the push worker
  useEffect(() => {
    if (!me) return;
    syncAppAuth();
    registerSw();
  }, [me]);

  if (booting) return null;
  if (!me) return <Login onIn={setMe} />;

  const ownerish = me.role === 'Owner' || me.role === 'Super Admin';
  const acc = (a: AccessArea) => (ownerish ? 'full' : me.access[a]);
  const allowed: Record<Page, boolean> = { dash: true, mentees: true, students: true, student: true, comp: true, notify: true, bank: acc('bank') !== 'none', app: acc('app') !== 'none', team: acc('team') !== 'none', help: true };
  const page: Page = allowed[route.page] ? route.page : 'dash';
  const go = (p: Page, param?: string | number, b?: Page) => {
    if (b) setBack(b);
    location.hash = '#/' + p + (param != null ? '/' + param : '');
    window.scrollTo({ top: 0 });
  };
  const curNav = page === 'student' ? back : page;
  const P = pages[page];
  const ctx: Ctx = { me, setMe, page, param: route.param, back, go, toast, fail, acc, ownerish, setTitle, badges, refreshBadges };

  const navItems = NAV.filter(([k]) => allowed[k]);
  const badgeOf = (k: Page) => (k === 'dash' ? badges.requests : k === 'mentees' ? badges.unread : k === 'students' ? badges.members : 0);
  const Badge = ({ n, small }: { n: number; small?: boolean }) =>
    n > 0 ? <span style={{ minWidth: small ? 17 : 20, height: small ? 17 : 20, padding: '0 5px', borderRadius: 10, background: '#C23174', color: '#fff', fontSize: small ? 10.5 : 11.5, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{fa(n)}</span> : null;

  if (mobile) {
    // phone: title bar on top, the main pages as labelled tabs at the bottom, the rest in «منو»
    const TABS: Page[] = ['dash', 'mentees', 'students', 'bank'];
    const tabs = navItems.filter(([k]) => TABS.includes(k)).slice(0, 4);
    const inMenu = !tabs.some(([k]) => k === curNav);
    const SHORT: Partial<Record<Page, string>> = { mentees: 'شاگردام', students: 'دانش‌آموزا', bank: 'سؤال‌ها' };
    return (
      <AdminCtx.Provider value={ctx}>
        <div dir="rtl" style={{ minHeight: '100dvh', background: '#FAF6F9' }}>
          <header style={{ position: 'sticky', top: 0, zIndex: 40, display: 'flex', alignItems: 'center', gap: 10, padding: 'calc(10px + env(safe-area-inset-top)) 14px 10px', background: 'rgba(250,246,249,.92)', backdropFilter: 'blur(14px)', borderBottom: '1px solid rgba(42,31,45,.06)' }}>
            {page === 'student' ? (
              <button onClick={() => go(back)} aria-label="برگشت" style={{ flex: 'none', height: 38, padding: '0 10px 0 6px', borderRadius: 12, border: 0, background: '#fff', boxShadow: '0 0 0 1px rgba(42,31,45,.08)', display: 'flex', alignItems: 'center', gap: 2, fontSize: 13, fontWeight: 600, color: '#2A1F2D' }}>
                <Icon name="chevron_right" size={22} />برگشت
              </button>
            ) : (
              <div style={{ flex: 'none', width: 34, height: 34, borderRadius: 10, background: `url(${import.meta.env.BASE_URL}brand-sheet.png) no-repeat`, backgroundSize: '147px auto', backgroundPosition: '-102.6px -12.2px' }} />
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 18, fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title[0]}</div>
              {title[1] ? <div style={{ fontSize: 12, color: '#6E5F6F', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title[1]}</div> : null}
            </div>
            <HelpButton size={38} />
            <NotifBell size={38} />
            <button onClick={() => setMeOpen(true)} aria-label="پروفایل من" style={{ flex: 'none', border: 0, background: 'transparent', padding: 0 }}>
              <Avatar name={me.name} photo={fileUrl(me.photoUrl)} i={me.id} size={36} font={14} />
            </button>
          </header>
          <main style={{ minWidth: 0, padding: '14px 14px calc(96px + env(safe-area-inset-bottom))' }}>
            <UpdateBanner apk="/mamanpapeli-admin.apk" />
            <P key={page + (route.param ?? '')} />
          </main>
          <nav style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 45, display: 'grid', gridTemplateColumns: `repeat(${tabs.length + 1},1fr)`, padding: '6px 6px calc(6px + env(safe-area-inset-bottom))', background: 'rgba(255,255,255,.96)', backdropFilter: 'blur(14px)', borderTop: '1px solid rgba(42,31,45,.08)' }}>
            {[...tabs.map(([k, l, ic]) => [k, SHORT[k] ?? l, ic] as const), ['__menu', 'منو', 'menu'] as const].map(([k, l, ic]) => {
              const a = k === '__menu' ? inMenu || menu : curNav === k && !menu;
              const n = k === '__menu' ? navItems.filter(([x]) => !tabs.some(([t]) => t === x)).reduce((s2, [x]) => s2 + badgeOf(x), 0) : badgeOf(k as Page);
              return (
                <button key={k} onClick={() => (k === '__menu' ? setMenu(true) : (setMenu(false), go(k as Page)))} style={{ position: 'relative', height: 54, border: 0, borderRadius: 14, background: 'transparent', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, color: a ? '#A52862' : '#6E5F6F', cursor: 'pointer' }}>
                  <span style={{ width: 52, height: 28, borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', background: a ? 'rgba(194,49,116,.12)' : 'transparent' }}>
                    <Icon name={ic} size={22} color={a ? '#C23174' : '#6E5F6F'} fill={a ? 1 : 0} />
                  </span>
                  <span style={{ fontSize: 11.5, fontWeight: a ? 700 : 500 }}>{l}</span>
                  {n > 0 ? <span style={{ position: 'absolute', top: 2, left: '50%', marginLeft: 6 }}><Badge n={n} small /></span> : null}
                </button>
              );
            })}
          </nav>
          {menu ? (
            <>
              <div onClick={() => setMenu(false)} style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(42,31,45,.32)', animation: 'adFade .2s ease' }} />
              <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 61, background: '#fff', borderRadius: '22px 22px 0 0', padding: '16px 14px calc(16px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: 4, animation: 'adUp .22s ease', maxHeight: '85dvh', overflowY: 'auto' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '2px 6px 10px' }}>
                  <div style={{ flex: 1, fontSize: 17, fontWeight: 800 }}>همه‌ی بخش‌ها</div>
                  <button onClick={() => setMenu(false)} aria-label="بستن" style={{ width: 38, height: 38, borderRadius: '50%', border: 0, background: 'rgba(42,31,45,.06)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="close" size={20} /></button>
                </div>
                {navItems.map(([k, l, ic]) => {
                  const a = curNav === k;
                  return (
                    <button key={k} onClick={() => (setMenu(false), go(k))} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 52, padding: '0 12px', border: 0, borderRadius: 14, background: a ? 'rgba(194,49,116,.09)' : 'transparent', color: a ? '#A52862' : '#2A1F2D', textAlign: 'right', cursor: 'pointer' }}>
                      <Icon name={ic} size={23} color={a ? '#C23174' : '#6E5F6F'} fill={a ? 1 : 0} />
                      <span style={{ flex: 1, fontSize: 15.5, fontWeight: a ? 700 : 500 }}>{l}</span>
                      <Badge n={badgeOf(k)} />
                      <Icon name="chevron_left" size={20} color="#A598A6" />
                    </button>
                  );
                })}
                {/Android/i.test(navigator.userAgent) && !/MamanPapeliApp/.test(navigator.userAgent) ? (
                  <a href="/mamanpapeli-admin.apk" style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 52, padding: '0 12px', borderRadius: 14, background: 'rgba(46,132,120,.08)', color: '#1F6157', textDecoration: 'none', fontSize: 15, fontWeight: 600 }}>
                    <Icon name="android" size={23} />دانلود اپ اندروید پنل (با نوتیفیکیشن)
                  </a>
                ) : null}
                <div style={{ height: 1, background: 'rgba(42,31,45,.07)', margin: '8px 4px' }} />
                <button onClick={() => (setMenu(false), setMeOpen(true))} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 56, padding: '0 10px', border: 0, borderRadius: 14, background: 'transparent', textAlign: 'right', color: '#2A1F2D' }}>
                  <Avatar name={me.name} photo={fileUrl(me.photoUrl)} i={me.id} size={38} font={15} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 600 }}>{me.name}</div>
                    <div style={{ fontSize: 12.5, color: '#857685' }}>پروفایل من · عکس، آیدی‌ها و رمز عبور</div>
                  </div>
                </button>
                <button onClick={logout} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 50, padding: '0 12px', border: 0, borderRadius: 14, background: 'rgba(154,46,72,.06)', color: '#9A2E48', fontSize: 15, fontWeight: 600 }}>
                  <Icon name="logout" size={22} />خروج از پنل
                </button>
              </div>
            </>
          ) : null}
        </div>
        {meOpen ? <MeModal onClose={() => setMeOpen(false)} /> : null}
        {toastMsg ? <Toast msg={toastMsg} /> : null}
      </AdminCtx.Provider>
    );
  }

  return (
    <AdminCtx.Provider value={ctx}>
      <div dir="rtl" style={{ minHeight: '100vh', display: 'grid', gridTemplateColumns: '232px minmax(0,1fr)', background: '#FAF6F9' }}>
        <aside style={{ position: 'sticky', top: 0, height: '100vh', padding: '22px 12px 16px', display: 'flex', flexDirection: 'column', gap: 2, background: '#fff', borderLeft: '1px solid rgba(42,31,45,.06)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 8px 22px' }}>
            <div style={{ flex: 'none', width: 34, height: 34, borderRadius: 10, background: `url(${import.meta.env.BASE_URL}brand-sheet.png) no-repeat`, backgroundSize: '147px auto', backgroundPosition: '-102.6px -12.2px' }} />
            <div style={{ fontSize: 15, fontWeight: 700 }}>مامان پاپلی</div>
          </div>
          {NAV.filter(([k]) => allowed[k]).map(([k, l, ic]) => {
            const a = curNav === k;
            const b = badgeOf(k);
            return (
              <button key={k} className="hov" onClick={() => go(k)} style={{ display: 'flex', alignItems: 'center', gap: 10, height: 38, padding: '0 10px', border: 0, borderRadius: 9, background: a ? 'rgba(194,49,116,.09)' : 'transparent', color: a ? '#A52862' : '#4E4250', cursor: 'pointer', textAlign: 'right' }}>
                <Icon name={ic} size={20} color={a ? '#C23174' : '#6E5F6F'} fill={a ? 1 : 0} />
                <span style={{ flex: 1, fontSize: 14, fontWeight: a ? 600 : 500 }}>{l}</span>
                {b > 0 ? <span style={{ minWidth: 20, height: 20, padding: '0 6px', borderRadius: 10, background: '#C23174', color: '#fff', fontSize: 11.5, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{fa(b)}</span> : null}
              </button>
            );
          })}
          <div style={{ flex: 1 }} />
          <button className="hov" onClick={() => setMeOpen(true)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 8, border: 0, borderRadius: 12, background: 'transparent', cursor: 'pointer', textAlign: 'right', color: '#2A1F2D' }}>
            <Avatar name={me.name} photo={fileUrl(me.photoUrl)} i={me.id} size={34} font={14} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{me.name}</div>
              <div style={{ fontSize: 12, color: '#857685' }}>{me.role} · پروفایل من</div>
            </div>
          </button>
          <a href="/mamanpapeli-admin.apk" style={{ ...linkBtn, fontSize: 12.5, marginRight: 8, textDecoration: 'none' }}><Icon name="android" size={16} />اپ اندروید پنل</a>
          <button onClick={logout} style={{ ...linkBtn, color: '#9A2E48', fontSize: 12.5, alignSelf: 'flex-start', marginRight: 8 }}>
            <Icon name="logout" size={16} />خروج
          </button>
        </aside>
        <main style={{ minWidth: 0, padding: '0 36px 64px' }}>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap', maxWidth: 1080, margin: '0 auto', width: '100%', padding: '28px 0 18px' }}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ fontSize: 28, fontWeight: 800, letterSpacing: -0.5 }}>{title[0]}</div>
              {title[1] ? <div style={{ fontSize: 13, color: '#6E5F6F', marginTop: 2 }}>{title[1]}</div> : null}
            </div>
            <HelpButton size={42} />
            <NotifBell size={42} />
          </div>
          <P key={page + (route.param ?? '')} />
        </main>
      </div>
      {meOpen ? <MeModal onClose={() => setMeOpen(false)} /> : null}
      {toastMsg ? <Toast msg={toastMsg} /> : null}
    </AdminCtx.Provider>
  );
}

function MeModal({ onClose }: { onClose: () => void }) {
  const { me, setMe, toast } = useAdmin();
  const [d, setD] = useState({ name: me.name, tg: me.tg, bale: me.bale });
  const [pwd, setPwd] = useState({ old: '', next: '', confirm: '' });
  const [photo, setPhoto] = useState<File | null>(null);
  const [removePhoto, setRemove] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const preview = photo ? URL.createObjectURL(photo) : removePhoto ? null : fileUrl(me.photoUrl);
  const clean = (v: string) => v.replace(/[^A-Za-z0-9_]/g, '');
  const save = async () => {
    if (!d.name.trim()) return setErr('اسم رو بنویس.');
    try {
      if (pwd.old || pwd.next || pwd.confirm) {
        const r = await put<{ token: string }>('/me/password', pwd);
        setToken(r.token);
      }
      let m = await patch<StaffDTO>('/me', { ...d, removePhoto });
      if (photo) m = await upload<StaffDTO>('/me/photo', photo);
      setMe(m);
      onClose();
      toast('پروفایل ذخیره شد · شاگردهات در اپ همین رو می‌بینن');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'یه مشکلی پیش اومد.');
    }
  };
  return (
    <Dialog title="پروفایل من" width={460} onClose={onClose} err={err} footer={<><button onClick={onClose} style={btnGhost}>انصراف</button><button onClick={save} style={btnPrimary}>ذخیره</button></>}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <Avatar name={d.name} photo={preview} i={me.id} size={76} font={30} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
          <label style={btnGhost}>
            <Icon name="photo_camera" size={18} />انتخاب عکس
            <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              if (!f.type.startsWith('image/')) return setErr('فقط تصویر');
              if (f.size > 2 * 1048576) return setErr('حجم عکس باید کمتر از ۲ مگابایت باشه.');
              setPhoto(f);
              setRemove(false);
              setErr(null);
            }} />
          </label>
          {preview ? <button onClick={() => (setPhoto(null), setRemove(true))} style={{ ...linkBtn, color: '#9A2E48', height: 24 }}>حذف عکس</button> : null}
        </div>
      </div>
      <Labeled text="نام"><input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} style={input} /></Labeled>
      <div data-cols style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <Labeled text="آیدی تلگرام"><input value={d.tg} onChange={(e) => setD({ ...d, tg: clean(e.target.value) })} style={{ ...input, direction: 'ltr', textAlign: 'left' }} /></Labeled>
        <Labeled text="آیدی بله"><input value={d.bale} onChange={(e) => setD({ ...d, bale: clean(e.target.value) })} style={{ ...input, direction: 'ltr', textAlign: 'left' }} /></Labeled>
      </div>
      <div style={{ fontSize: 12, color: '#857685', lineHeight: 1.8 }}>شاگردهات در اپ، بخش «منتور من»، عکس و اسمت رو می‌بینن و می‌تونن از داخل اپ، تلگرام یا بله بهت پیام بدن.</div>
      <details>
        <summary style={{ cursor: 'pointer', fontSize: 13.5, fontWeight: 700 }}>تغییر رمز عبور</summary>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
          <Labeled text="رمز فعلی"><input type="password" autoComplete="current-password" value={pwd.old} onChange={(e) => setPwd({ ...pwd, old: e.target.value })} style={input} /></Labeled>
          <Labeled text="رمز جدید (حداقل ۸ کاراکتر)"><input type="password" autoComplete="new-password" value={pwd.next} onChange={(e) => setPwd({ ...pwd, next: e.target.value })} style={input} /></Labeled>
          <Labeled text="تکرار رمز جدید"><input type="password" autoComplete="new-password" value={pwd.confirm} onChange={(e) => setPwd({ ...pwd, confirm: e.target.value })} style={input} /></Labeled>
          <div style={{ fontSize: 12, color: '#857685' }}>با «ذخیره» رمز عوض می‌شه و از دستگاه‌های دیگه خارج می‌شی.</div>
        </div>
      </details>
    </Dialog>
  );
}

// ---------- login + «ثبت‌نام با دعوت» ----------
const authInput: React.CSSProperties = { ...input, height: 46, background: '#fff', boxShadow: '0 0 0 .5px rgba(42,31,45,.12)' };
function Login({ onIn }: { onIn: (m: StaffDTO) => void }) {
  const [mode, setMode] = useState<'login' | 'phone' | 'set' | 'done'>(location.hash.includes('join') ? 'phone' : 'login');
  const [f, setF] = useState({ phone: '', pass: '', name: '', pw: '', pw2: '' });
  const [err, setErr] = useState<string | null>(null);
  const [user, setUser] = useState<StaffDTO | null>(null);
  const upd = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => (setF({ ...f, [k]: e.target.value }), setErr(null));
  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'یه مشکلی پیش اومد.');
    }
  };
  const ph = en(f.phone).replace(/\s/g, '');
  return (
    <div dir="rtl" style={{ position: 'fixed', inset: 0, background: '#FAF6F9', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ width: 'min(380px,100%)', display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'stretch', textAlign: 'center' }}>
        <div style={{ margin: '0 auto', width: 64, height: 64, borderRadius: 18, background: `url(${import.meta.env.BASE_URL}brand-sheet.png) no-repeat`, backgroundSize: '277px auto', backgroundPosition: '-193.5px -23px', boxShadow: '0 6px 20px rgba(194,49,116,.15)' }} />
        {mode === 'login' ? (
          <form style={{ display: 'flex', flexDirection: 'column', gap: 12 }} onSubmit={(e) => (e.preventDefault(), run(async () => {
            const r = await post<{ token: string; user: StaffDTO }>('/auth/login', { phone: ph, password: f.pass });
            setToken(r.token);
            onIn(r.user);
          }))}>
            <div style={{ fontSize: 24, fontWeight: 800 }}>ورود به پنل</div>
            <div style={{ fontSize: 13, color: '#6E5F6F' }}>با شماره موبایل و رمز عبورت وارد شو.</div>
            <input value={f.phone} onChange={upd('phone')} placeholder="09…" inputMode="tel" style={{ ...authInput, textAlign: 'center', direction: 'ltr', fontSize: 16 }} />
            <input type="password" value={f.pass} onChange={upd('pass')} placeholder="رمز عبور" style={authInput} />
            <button type="submit" style={{ ...btnPrimary, height: 46 }}>ورود</button>
            <button type="button" onClick={() => (setMode('phone'), setErr(null))} style={{ ...linkBtn, alignSelf: 'center' }}>دعوت شدی؟ ثبت‌نام در پنل</button>
          </form>
        ) : null}
        {mode === 'phone' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 24, fontWeight: 800 }}>ثبت‌نام در پنل</div>
            <div style={{ fontSize: 13, color: '#6E5F6F' }}>شماره‌ای که باهاش دعوت شدی رو وارد کن.</div>
            <input value={f.phone} onChange={upd('phone')} placeholder="09…" inputMode="tel" style={{ ...authInput, height: 48, textAlign: 'center', direction: 'ltr', fontSize: 16 }} />
            <button onClick={() => run(async () => (await post('/auth/join/check', { phone: ph }), setMode('set')))} style={{ ...btnPrimary, height: 46 }}>ادامه</button>
            <button onClick={() => (setMode('login'), setErr(null))} style={{ ...linkBtn, alignSelf: 'center' }}>حساب دارم، وارد می‌شم</button>
          </div>
        ) : null}
        {mode === 'set' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 24, fontWeight: 800 }}>ساخت حساب</div>
            <div style={{ fontSize: 13, color: '#6E5F6F', direction: 'ltr' }}>{ph.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]!)}</div>
            <input value={f.name} onChange={upd('name')} placeholder="نام و نام خانوادگی" style={authInput} />
            <input type="password" value={f.pw} onChange={upd('pw')} placeholder="رمز عبور (حداقل ۸ کاراکتر)" style={authInput} />
            <input type="password" value={f.pw2} onChange={upd('pw2')} placeholder="تکرار رمز عبور" style={authInput} />
            <button onClick={() => run(async () => {
              if (!f.name.trim()) throw new ApiError(400, 'اسمت رو بنویس.');
              if (f.pw.length < 8) throw new ApiError(400, 'رمز عبور حداقل ۸ کاراکتر باشه.');
              if (f.pw !== f.pw2) throw new ApiError(400, 'تکرار رمز یکی نیست.');
              const r = await post<{ token: string; user: StaffDTO }>('/auth/join', { phone: ph, name: f.name, password: f.pw, password2: f.pw2 });
              setToken(r.token);
              setUser(r.user);
              setMode('done');
            })} style={{ ...btnPrimary, height: 46 }}>ساخت حساب</button>
          </div>
        ) : null}
        {mode === 'done' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' }}>
            <Icon name="check_circle" size={56} color="#7CCFC2" />
            <div style={{ fontSize: 22, fontWeight: 800 }}>خوش اومدی</div>
            <div style={{ fontSize: 13, color: '#6E5F6F' }}>حسابت ساخته شد و به پنل دسترسی داری.</div>
            <button onClick={() => user && (location.hash = '#/dash', onIn(user))} style={{ ...btnPrimary, height: 44, width: '100%' }}>ورود به پنل</button>
          </div>
        ) : null}
        {err ? <div style={{ fontSize: 13, color: '#9A2E48' }}>{err}</div> : null}
      </div>
    </div>
  );
}
