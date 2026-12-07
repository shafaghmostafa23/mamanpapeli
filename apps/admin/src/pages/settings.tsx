// «تجربه‌ی اپ» (asset slots + support IDs) and «تیم و تنظیمات» (members, roles, access, invites).
import React, { useCallback, useEffect, useState } from 'react';
import { ASSET_SLOTS, fa, type AccessArea, type AccessLevel, type AssetSlotDTO, type StaffDTO, type StudentScope } from '@mp/shared';
import { useAdmin } from '../app';
import { ApiError, del, fileUrl, get, post, put, upload } from '../api';
import { Avatar, Dialog, Icon, Labeled, Seg, btnGhost, btnPrimary, card, input, linkBtn, useMobile } from '../ui';
import { TextStudio } from './texts';
import { OcrSettings } from './ocr';

const wrap: React.CSSProperties = { maxWidth: 1080, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20, animation: 'adIn .25s ease' };
const RO = () => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderRadius: 12, background: 'rgba(254,236,200,.7)', color: '#7A520D', fontSize: 13 }}>
    <Icon name="visibility" size={18} />
    دسترسی محدود · فقط مشاهده. برای تغییر، Owner باید دسترسی کامل بده.
  </div>
);

const SCR: [string, string, string][] = [
  ['brand', 'لوگو', 'اسپلش، هدر و آیکون اپ'],
  ['onb', 'آنبوردینگ', 'سه اسلاید بعد از اسپلش'],
  ['load', 'آماده‌سازی آزمون', 'بین ساخت آزمون و شروع'],
  ['cel', 'کارنامه', 'وقتی نتیجه بالای ۶۰٪ باشه'],
  ['sup', 'پشتیبانی', 'باتم‌شیت بازیابی رمز عبور'],
  ['texts', 'متن‌ها', 'متن پاپ‌آپ‌ها، باتم‌شیت‌ها و صفحه‌ها'],
];
/** Texts edited next to each screen's images. */
const SCR_TEXTS: Record<string, string[]> = {
  brand: ['صفحه‌ی شروع'],
  onb: ['معرفی (اسلایدها)'],
  load: ['لودینگ آزمون', 'شیت «آزمونت آماده‌ست»', 'شمارش معکوس'],
  cel: ['جشن نتیجه'],
  sup: ['شیت بازیابی رمز'],
};

const SLOT_COLOR: Record<string, string> = { logo: '#FCE1EC', 'logo-mono': '#C23174', onb1: '#FCE1EC', onb2: '#E8DDF3', onb3: '#D9F0EC', load: '#FDE7C9', cel: '#FCE1EC' };
const LOGO_GUIDE = [
  { t: 'اسپلش', d: '۱۲۰×۱۲۰ در مرکز صفحه', px: 88, r: 24, bs: '381px', bp: '-266px -32px', bg: 'linear-gradient(160deg,#FDEFF5,#F3ECFA)' },
  { t: 'هدر و صفحه‌ی ورود', d: '۶۴×۶۴', px: 56, r: 16, bs: '242px', bp: '-169px -20px', bg: '#FAF6F9' },
  { t: 'آیکون اپ', d: '۱۰۲۴×۱۰۲۴ · گوشه‌ها خودکار گرد می‌شن', px: 72, r: 18, bs: '312px', bp: '-218px -26px', bg: '#FAF6F9' },
];
const LOGO_RULES = ['ابعاد مربع: ۱۰۲۴×۱۰۲۴ پیکسل (حداقل ۵۱۲×۵۱۲)', 'پس‌زمینه‌ی شفاف؛ SVG یا PNG', 'حداقل ۱۰٪ فضای خالی دور لوگو، تا در اندازه‌های کوچیک بریده نشه', 'نسخه‌ی تک‌رنگ سفید برای پس‌زمینه‌های رنگی (مثل کارنامه)', 'حداکثر حجم ۵۰۰ کیلوبایت'];

export function AppExperience() {
  const { setTitle, acc, toast, fail } = useAdmin();
  const mobile = useMobile();
  const [scr, setScr] = useState('onb');
  const [slots, setSlots] = useState<AssetSlotDTO[] | null>(null);
  const [active, setActive] = useState<Record<string, number>>({});
  const [sup, setSup] = useState({ tg: '', bale: '' });
  const [supSaved, setSupSaved] = useState({ tg: '', bale: '' });
  const [delT, setDelT] = useState<{ slot: string; id: number; name: string } | null>(null);
  const canApp = acc('app') === 'full';
  const load = useCallback(
    () =>
      get<{ slots: AssetSlotDTO[]; support: { tg: string; bale: string } }>('/assets')
        .then((r) => {
          setSlots(r.slots);
          setActive((a) => Object.fromEntries(r.slots.map((s) => [s.slot, a[s.slot] && s.items.some((i) => i.id === a[s.slot]) ? a[s.slot]! : s.liveId!])));
          setSup(r.support);
          setSupSaved(r.support);
        })
        .catch(fail),
    [fail],
  );
  useEffect(() => (setTitle('تجربه‌ی اپ', 'فایل‌ها و متن‌هایی که دانش‌آموز در اپ می‌بینه'), void load()), [load, setTitle]);
  if (!slots) return null;
  const replace = (s: AssetSlotDTO) => setSlots((xs) => xs!.map((x) => (x.slot === s.slot ? s : x)));
  const cur = SCR.find((x) => x[0] === scr)!;
  const dirtyOf = (k: string) => ASSET_SLOTS.some((x) => x.screen === k && slots.find((s) => s.slot === x.id)?.liveId !== active[x.id]);
  const onUpload = (slotId: string) => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const sl = ASSET_SLOTS.find((x) => x.id === slotId)!;
    const okT = sl.types.includes(f.type) || (/\.json$/i.test(f.name) && sl.types.includes('application/json'));
    if (!okT) return toast('فرمت «' + (f.name.split('.').pop() ?? '') + '» مجاز نیست');
    if (f.size > sl.maxMB * 1048576) return toast('حجم فایل بیشتر از ' + fa(sl.maxMB) + ' مگابایته');
    try {
      const s = await upload<AssetSlotDTO>('/assets/' + slotId, f);
      replace(s);
      setActive((a) => ({ ...a, [slotId]: s.items[s.items.length - 1]!.id }));
      toast('«' + f.name + '» آپلود شد · برای اعمال در اپ ذخیره کن');
    } catch (x) {
      fail(x);
    }
  };
  const supDirty = sup.tg !== supSaved.tg || sup.bale !== supSaved.bale;
  if (scr === 'texts') return <div style={{ ...wrap, maxWidth: 1320 }}><TextStudio canApp={canApp} onBack={() => setScr('onb')} /></div>;
  const cleanId = (v: string) => v.replace(/[^A-Za-z0-9_]/g, '');
  return (
    <div style={wrap}>
      {acc('app') === 'view' ? <RO /> : null}
      {mobile ? (
        // phone: the app's screens as a row of chips to scroll sideways
        <div>
          <div style={{ fontSize: 12.5, color: '#857685', paddingBottom: 6 }}>کدوم صفحه‌ی اپ رو می‌خوای عوض کنی؟</div>
          <div className="noscroll" style={{ display: 'flex', gap: 8, overflowX: 'auto', margin: '0 -14px', padding: '2px 14px 4px' }}>
            {SCR.map(([k, l], i) => {
              const on = scr === k;
              return (
                <button key={k} onClick={() => setScr(k)} style={{ flex: 'none', height: 40, padding: '0 14px', borderRadius: 20, border: 0, background: on ? '#C23174' : '#fff', color: on ? '#fff' : '#2A1F2D', boxShadow: on ? 'none' : '0 0 0 1px rgba(42,31,45,.1)', fontSize: 14, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 12, opacity: 0.7 }}>{fa(i + 1)}</span>{l}
                  {dirtyOf(k) ? <span title="ذخیره نشده" style={{ width: 7, height: 7, borderRadius: '50%', background: '#E0A82E' }} /> : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      <div data-cols style={{ display: 'grid', gridTemplateColumns: '240px minmax(0,1fr)', gap: 20, alignItems: 'start' }}>
        <div className="mhide" style={{ display: 'flex', flexDirection: 'column', gap: 2, position: 'sticky', top: 20 }}>
          <div style={{ fontSize: 12, color: '#857685', padding: '0 12px 8px' }}>به ترتیب مسیر دانش‌آموز</div>
          {SCR.map(([k, l, w], i) => {
            const on = scr === k;
            return (
              <button key={k} onClick={() => setScr(k)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', border: 0, borderRadius: 12, background: on ? '#fff' : 'transparent', boxShadow: on ? '0 1px 3px rgba(42,31,45,.08),0 0 0 .5px rgba(42,31,45,.04)' : 'none', cursor: 'pointer', textAlign: 'right', color: '#2A1F2D' }}>
                <span style={{ flex: 'none', fontSize: 12, color: '#857685', minWidth: 14 }}>{fa(i + 1)}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{l}</div>
                  <div style={{ fontSize: 11.5, color: '#857685' }}>{w}</div>
                </div>
                {dirtyOf(k) ? <span title="ذخیره نشده" style={{ width: 7, height: 7, borderRadius: '50%', background: '#E0A82E' }} /> : null}
              </button>
            );
          })}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          <div>
            <div style={{ fontSize: 17, fontWeight: 700, letterSpacing: -0.2 }}>{cur[1]}</div>
            <div style={{ fontSize: 13, color: '#6E5F6F' }}>در اپ: {cur[2]}</div>
          </div>
          {scr === 'brand' ? (
            <div style={{ ...card, padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ fontSize: 15, fontWeight: 700 }}>راهنمای سایز لوگو</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 12 }}>
                {LOGO_GUIDE.map((g) => (
                  <div key={g.t} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '14px 10px', borderRadius: 16, background: g.bg }}>
                    <div style={{ height: 96, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <div style={{ width: g.px, height: g.px, borderRadius: g.r, background: `url(${import.meta.env.BASE_URL}brand-sheet.png) no-repeat`, backgroundSize: g.bs + ' auto', backgroundPosition: g.bp, boxShadow: '0 0 0 1px rgba(42,31,45,.06)' }} />
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>{g.t}</div>
                    <div style={{ fontSize: 11.5, color: '#6E5F6F', textAlign: 'center', lineHeight: 1.7 }}>{g.d}</div>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, color: '#4E4250', lineHeight: 1.9 }}>
                {LOGO_RULES.map((r) => <div key={r} style={{ display: 'flex', gap: 8 }}><span style={{ color: '#C23174' }}>•</span><span>{r}</span></div>)}
              </div>
            </div>
          ) : null}
          {scr === 'texts' ? null : scr !== 'sup' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {ASSET_SLOTS.filter((x) => x.screen === scr).map((sl) => {
                const S = slots.find((x) => x.slot === sl.id)!;
                const act = active[sl.id] ?? S.liveId;
                const live = S.items.find((i) => i.id === S.liveId) ?? S.items[0]!;
                const dirty = act !== S.liveId;
                const savedName = live.name + (live.isDefault ? ' (پیش‌فرض)' : '');
                return (
                  <div key={sl.id} style={{ ...card, padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                      <div style={{ fontSize: 15, fontWeight: 700 }}>{sl.name}</div>
                      <div style={{ fontSize: 12, color: '#857685', flex: 1 }}>{sl.spec}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 12, overflowX: 'auto', padding: '4px 3px 6px' }}>
                      {S.items.map((it) => {
                        const on = act === it.id;
                        const img = it.mime.startsWith('image/') ? fileUrl(it.url) : null;
                        return (
                          <div key={it.id} style={{ flex: 'none', width: 104, display: 'flex', flexDirection: 'column', gap: 6 }}>
                            <button onClick={() => canApp && setActive({ ...active, [sl.id]: it.id })} style={{ position: 'relative', width: '100%', aspectRatio: sl.ratio, border: 0, borderRadius: 12, background: img ? `center / cover no-repeat url(${img})` : `repeating-linear-gradient(135deg,${SLOT_COLOR[sl.id]} 0 8px,#fff 8px 16px)`, boxShadow: on ? '0 0 0 2.5px #C23174' : '0 0 0 1px rgba(42,31,45,.1)', cursor: 'pointer', transition: 'box-shadow .15s' }}>
                              {on ? <span style={{ position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: '50%', background: '#C23174', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="check" size={15} w={700} /></span> : null}
                              {!it.isDefault && canApp ? (
                                <span onClick={(e) => (e.stopPropagation(), setDelT({ slot: sl.id, id: it.id, name: it.name }))} title="حذف از سرور" style={{ position: 'absolute', bottom: 6, left: 6, height: 26, padding: '0 8px', gap: 2, fontSize: 12, fontWeight: 700, borderRadius: 13, background: 'rgba(255,255,255,.92)', color: '#9A2E48', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 1px 4px rgba(42,31,45,.15)' }}>
                                  <Icon name="delete" size={15} />حذف
                                </span>
                              ) : null}
                            </button>
                            <div style={{ fontSize: 11.5, color: '#4E4250', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', direction: 'ltr', textAlign: 'right' }}>{it.name}</div>
                            <div style={{ display: 'flex', gap: 4 }}>
                              {it.isDefault ? <span style={{ fontSize: 10.5, padding: '1px 7px', borderRadius: 8, background: 'rgba(42,31,45,.06)', color: '#6E5F6F' }}>پیش‌فرض</span> : null}
                              {S.liveId === it.id ? <span style={{ fontSize: 10.5, padding: '1px 7px', borderRadius: 8, background: 'rgba(187,231,225,.6)', color: '#1F6157' }}>در اپ</span> : null}
                            </div>
                          </div>
                        );
                      })}
                      {canApp ? (
                        <label style={{ flex: 'none', width: 104, aspectRatio: sl.ratio, borderRadius: 12, border: '1.5px dashed rgba(42,31,45,.18)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, color: '#6E5F6F', fontSize: 12, cursor: 'pointer', alignSelf: 'flex-start' }}>
                          <Icon name="add" size={22} />آپلود
                          <input type="file" accept={sl.types.join(',') + (sl.types.includes('application/json') ? ',.json' : '')} onChange={onUpload(sl.id)} style={{ display: 'none' }} />
                        </label>
                      ) : null}
                    </div>
                    {dirty ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 12, background: 'rgba(254,236,200,.7)', flexWrap: 'wrap' }}>
                        <span style={{ flex: 1, fontSize: 13, color: '#7A520D' }}>تغییر ذخیره‌نشده · الان اپ «{savedName}» رو نشون می‌ده</span>
                        <button onClick={() => setActive({ ...active, [sl.id]: S.liveId! })} style={{ ...linkBtn, color: '#6E5F6F' }}>برگشت به قبلی</button>
                        <button
                          onClick={async () => {
                            try {
                              replace(await put<AssetSlotDTO>(`/assets/${sl.id}/live`, { id: act }));
                              toast('روی سرور ذخیره شد · اپ «' + (S.items.find((i) => i.id === act)?.name ?? '') + '» رو نشون می‌ده');
                            } catch (x) {
                              fail(x);
                            }
                          }}
                          style={{ ...btnPrimary, height: 32 }}
                        >
                          ذخیره روی سرور
                        </button>
                      </div>
                    ) : (
                      <div style={{ fontSize: 12.5, color: '#857685', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Icon name="cloud_done" size={17} color="#7CCFC2" />روی سرور: {savedName}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div style={{ ...card, padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ fontSize: 13, color: '#6E5F6F' }}>وقتی دانش‌آموز «رمز عبورت رو فراموش کردی؟» رو می‌زنه، یه باتم‌شیت با این دو دکمه باز می‌شه.</div>
              <div data-cols style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                {(['tg', 'bale'] as const).map((k) => (
                  <label key={k} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ fontSize: 12.5, color: '#6E5F6F' }}>{k === 'tg' ? 'آیدی تلگرام' : 'آیدی بله'}</span>
                    <input value={sup[k]} disabled={!canApp} onChange={(e) => setSup({ ...sup, [k]: cleanId(e.target.value) })} style={{ ...input, direction: 'ltr', textAlign: 'left' }} />
                    <span style={{ fontSize: 11.5, color: '#A598A6', direction: 'ltr', textAlign: 'right' }}>{(k === 'tg' ? 't.me/' : 'ble.ir/') + sup[k]}</span>
                  </label>
                ))}
              </div>
              {supDirty ? (
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <button onClick={() => setSup(supSaved)} style={btnGhost}>برگشت به قبلی</button>
                  <button
                    onClick={async () => {
                      try {
                        const r = await put<{ tg: string; bale: string }>('/support', sup);
                        setSupSaved(r);
                        setSup(r);
                        toast('آیدی‌های پشتیبانی ذخیره شد');
                      } catch (x) {
                        fail(x);
                      }
                    }}
                    style={btnPrimary}
                  >
                    ذخیره روی سرور
                  </button>
                </div>
              ) : null}
            </div>
          )}
          {SCR_TEXTS[scr] ? (
            <button onClick={() => setScr('texts')} style={{ ...card, border: 0, cursor: 'pointer', padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 12, textAlign: 'right', color: '#2A1F2D' }}>
              <span style={{ width: 40, height: 40, borderRadius: 12, background: 'rgba(194,49,116,.09)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="edit_note" size={22} color="#C23174" /></span>
              <span style={{ flex: 1 }}>
                <span style={{ display: 'block', fontSize: 14.5, fontWeight: 700 }}>ویرایش متن‌های اپ</span>
                <span style={{ display: 'block', fontSize: 12.5, color: '#857685' }}>همه‌ی متن‌های همه‌ی صفحه‌ها، با پیش‌نمایش زنده</span>
              </span>
              <Icon name="chevron_left" size={20} color="#A598A6" />
            </button>
          ) : null}
        </div>
      </div>
      {delT ? (
        <Dialog title="حذف فایل" width={400} onClose={() => setDelT(null)} footer={<>
          <button onClick={() => setDelT(null)} style={btnGhost}>انصراف</button>
          <button
            onClick={async () => {
              try {
                replace(await del<AssetSlotDTO>(`/assets/${delT.slot}/${delT.id}`));
                setActive((a) => {
                  const n = { ...a };
                  if (n[delT.slot] === delT.id) delete n[delT.slot];
                  return n;
                });
                void load();
                toast('«' + delT.name + '» از سرور پاک شد');
                setDelT(null);
              } catch (x) {
                fail(x);
              }
            }}
            style={{ ...btnPrimary, background: '#B23A55' }}
          >
            حذف از سرور
          </button>
        </>}>
          <div style={{ fontSize: 14, lineHeight: 1.9 }}>«{delT.name}» برای همیشه از سرور پاک می‌شه. اگه الان در اپ نمایش داده می‌شه، اپ به فایل پیش‌فرض برمی‌گرده.</div>
        </Dialog>
      ) : null}
    </div>
  );
}

// ---------- team ----------
type Member = StaffDTO & { students: number };
const AL: Record<AccessLevel, [string, string]> = { none: ['—', '#857685'], view: ['محدود', '#A8741A'], full: ['کامل', '#2A1F2D'] };
const RB: Record<string, [string, string]> = { 'Super Admin': ['rgba(194,49,116,.07)', '#A52862'], Owner: ['rgba(194,49,116,.1)', '#A52862'], Admin: ['rgba(218,191,234,.45)', '#4A3570'], Member: ['rgba(42,31,45,.05)', '#4E4250'] };
interface Draft { role: string; access: Record<AccessArea, AccessLevel>; scope: StudentScope }

function AccessEditor({ d, setD, roles }: { d: Draft; setD: (d: Draft) => void; roles: string[] }) {
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ flex: 1, fontSize: 14 }}>نقش</span>
        <Seg items={roles.map((r) => [r, r] as [string, string])} value={d.role} onChange={(role) => setD({ ...d, role })} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {([['bank', 'بانک سؤال'], ['app', 'تجربه‌ی اپ'], ['team', 'تیم و تنظیمات']] as [AccessArea, string][]).map(([k, l]) => (
          <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ flex: 1, fontSize: 14, minWidth: 110 }}>{l}</span>
            <Seg items={[['none', 'بدون دسترسی'], ['view', 'محدود'], ['full', 'کامل']]} value={d.access[k]} onChange={(v) => setD({ ...d, access: { ...d.access, [k]: v } })} />
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ flex: 1, fontSize: 14, minWidth: 110 }}>دیدن دانش‌آموزان</span>
        <Seg items={[['assigned', 'فقط شاگردای خودش'], ['all', 'همه‌ی دانش‌آموزان']]} value={d.scope} onChange={(scope) => setD({ ...d, scope })} />
      </div>
    </>
  );
}

export function Team() {
  const { setTitle, acc, toast, fail, me, ownerish } = useAdmin();
  const mobile = useMobile();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [inv, setInv] = useState<(Draft & { phone: string }) | null>(null);
  const [edit, setEdit] = useState<(Draft & { m: Member }) | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const canTeam = acc('team') === 'full';
  const load = useCallback(() => get<Member[]>('/team').then(setMembers).catch(fail), [fail]);
  useEffect(() => (setTitle('تیم و تنظیمات'), void load()), [load, setTitle]);
  if (!members) return null;
  const roles = me.role === 'Owner' ? ['Super Admin', 'Admin', 'Member'] : ['Admin', 'Member'];
  const a3 = (m: Member, k: AccessArea) => AL[m.role === 'Owner' ? 'full' : m.access[k]];
  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : 'یه مشکلی پیش اومد.');
    }
  };
  const th: React.CSSProperties = { padding: 12, fontWeight: 500 };
  return (
    <div style={wrap}>
      {acc('team') === 'view' ? <RO /> : null}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 13, color: '#6E5F6F', flex: 1 }}>اعضای دعوت‌شده با همون شماره در پنل ثبت‌نام می‌کنن و رمز عبور می‌سازن.</div>
          <button onClick={() => (void navigator.clipboard?.writeText(location.origin + '/#/join'), toast('آدرس صفحه‌ی ثبت‌نام اعضا کپی شد'))} style={linkBtn}>صفحه‌ی ثبت‌نام اعضا</button>
          {canTeam ? (
            <button onClick={() => (setErr(null), setInv({ phone: '', role: 'Member', access: { bank: 'none', app: 'none', team: 'none' }, scope: 'assigned' }))} style={btnPrimary}>
              <Icon name="person_add" size={18} />افزودن عضو
            </button>
          ) : null}
        </div>
        {mobile ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {members.map((m) => {
              const canEdit = canTeam && m.role !== 'Owner' && !(m.role === 'Super Admin' && me.role !== 'Owner');
              return (
                <div key={m.id} style={{ ...card, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <Avatar name={m.name || '؟'} photo={fileUrl(m.photoUrl)} i={m.id} size={44} font={17} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 15.5, color: m.name ? '#2A1F2D' : '#857685' }}>{m.name || 'در انتظار ثبت‌نام'}</div>
                      <div style={{ fontSize: 12.5, color: '#857685', direction: 'ltr', textAlign: 'right' }}>{fa(m.phone)}</div>
                    </div>
                    <span style={{ height: 24, padding: '0 10px', borderRadius: 12, background: RB[m.role]![0], color: RB[m.role]![1], fontSize: 12, fontWeight: 600, display: 'inline-flex', alignItems: 'center' }}>{m.role}</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '8px 10px', borderRadius: 12, background: '#FAF6F9', fontSize: 13 }}>
                    {([['bank', 'بانک سؤال'], ['app', 'تجربه‌ی اپ'], ['team', 'تیم و تنظیمات']] as [AccessArea, string][]).map(([k, l]) => (
                      <div key={k} style={{ display: 'flex' }}><span style={{ flex: 1, color: '#6E5F6F' }}>{l}</span><b style={{ color: a3(m, k)[1] }}>{a3(m, k)[0]}</b></div>
                    ))}
                    <div style={{ display: 'flex' }}><span style={{ flex: 1, color: '#6E5F6F' }}>دانش‌آموزهایی که می‌بینه</span><b>{m.role === 'Owner' || m.scope === 'all' ? 'همه' : 'فقط شاگردای خودش'}</b></div>
                    <div style={{ display: 'flex' }}><span style={{ flex: 1, color: '#6E5F6F' }}>تعداد شاگرد</span><b>{fa(m.students)}</b></div>
                  </div>
                  {canEdit ? (
                    <button onClick={() => (setErr(null), setEdit({ m, role: m.role, access: { ...m.access }, scope: m.scope }))} style={{ ...btnGhost, height: 44 }}>
                      <Icon name="manage_accounts" size={19} />ویرایش نقش و دسترسی
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
        <div style={{ ...card, overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
              <thead>
                <tr style={{ color: '#857685', fontSize: 12, textAlign: 'right' }}>
                  <th style={{ ...th, padding: '12px 20px' }}>عضو</th><th style={th}>نقش</th><th style={th}>بانک سؤال</th><th style={th}>تجربه‌ی اپ</th><th style={th}>تیم و تنظیمات</th><th style={th}>دانش‌آموزان</th><th style={th}>شاگرد</th><th style={{ padding: '12px 20px' }} />
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.id} style={{ borderTop: '1px solid rgba(42,31,45,.08)' }}>
                    <td style={{ padding: '10px 20px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <Avatar name={m.name || '؟'} photo={fileUrl(m.photoUrl)} i={m.id} size={34} font={14} />
                        <div>
                          <div style={{ fontWeight: 600, whiteSpace: 'nowrap', color: m.name ? '#2A1F2D' : '#857685' }}>{m.name || 'در انتظار ثبت‌نام'}</div>
                          <div style={{ fontSize: 12, color: '#857685', direction: 'ltr', textAlign: 'right' }}>{fa(m.phone)}</div>
                        </div>
                      </div>
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <span style={{ height: 22, padding: '0 9px', borderRadius: 11, background: RB[m.role]![0], color: RB[m.role]![1], fontSize: 12, fontWeight: 600, display: 'inline-flex', alignItems: 'center' }}>{m.role}</span>
                    </td>
                    {(['bank', 'app', 'team'] as AccessArea[]).map((k) => <td key={k} style={{ padding: '10px 12px', color: a3(m, k)[1] }}>{a3(m, k)[0]}</td>)}
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>{m.role === 'Owner' || m.scope === 'all' ? 'همه' : 'شاگردای خودش'}</td>
                    <td style={{ padding: '10px 12px' }}>{fa(m.students)}</td>
                    <td style={{ padding: '10px 20px', textAlign: 'left', whiteSpace: 'nowrap' }}>
                      {m.status === 'invited' ? <span style={{ fontSize: 12, color: '#7A520D', marginLeft: 10 }}>در انتظار ثبت‌نام</span> : null}
                      {canTeam && m.role !== 'Owner' && !(m.role === 'Super Admin' && me.role !== 'Owner') ? (
                        <button onClick={() => (setErr(null), setEdit({ m, role: m.role, access: { ...m.access }, scope: m.scope }))} style={linkBtn}>ویرایش</button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        )}
        {ownerish ? <OcrSettings /> : null}
      </div>
      {inv ? (
        <Dialog title="افزودن عضو" width={560} onClose={() => setInv(null)} err={err} footer={<>
          <button onClick={() => setInv(null)} style={btnGhost}>انصراف</button>
          <button onClick={() => run(async () => {
            const m = await post<StaffDTO>('/team/invite', { phone: inv.phone, role: inv.role, access: inv.access, scope: inv.scope });
            setInv(null);
            toast('دعوت برای ' + fa(m.phone) + ' ثبت شد');
            void load();
          })} style={btnPrimary}>ارسال دعوت</button>
        </>}>
          <Labeled text="شماره موبایل"><input value={inv.phone} onChange={(e) => (setInv({ ...inv, phone: e.target.value }), setErr(null))} placeholder="09…" inputMode="tel" style={{ ...input, direction: 'ltr', textAlign: 'left' }} /></Labeled>
          <AccessEditor d={inv} setD={(d) => setInv({ ...inv, ...d })} roles={['Admin', 'Member']} />
          <div style={{ fontSize: 12, color: '#857685', lineHeight: 1.8 }}>عضو با همین شماره در پنل («صفحه‌ی ثبت‌نام اعضا») ثبت‌نام می‌کنه و رمز خودش رو می‌سازه.</div>
        </Dialog>
      ) : null}
      {edit ? (
        <Dialog title={edit.m.name || fa(edit.m.phone)} width={560} onClose={() => setEdit(null)} err={err} footer={<>
          <button onClick={() => run(async () => {
            const r = await del<{ ok: true }>('/team/' + edit.m.id);
            void r;
            setEdit(null);
            toast((edit.m.name || fa(edit.m.phone)) + ' از تیم حذف شد · شاگردهاش به Owner منتقل شدن');
            void load();
          })} style={{ ...linkBtn, color: '#9A2E48' }}>حذف از تیم</button>
          <div style={{ flex: 1 }} />
          <button onClick={() => setEdit(null)} style={btnGhost}>انصراف</button>
          <button onClick={() => run(async () => {
            await put('/team/' + edit.m.id, { role: edit.role, access: edit.access, scope: edit.scope });
            setEdit(null);
            toast('دسترسی‌ها ذخیره شد');
            void load();
          })} style={btnPrimary}>ذخیره</button>
        </>}>
          <div style={{ fontSize: 13, color: '#6E5F6F', direction: 'ltr', textAlign: 'right', marginTop: -10 }}>{fa(edit.m.phone)}</div>
          <AccessEditor d={edit} setD={(d) => setEdit({ ...edit, ...d })} roles={roles} />
        </Dialog>
      ) : null}
    </div>
  );
}
