// «تجربه‌ی اپ» (asset slots + support IDs) and «تیم و تنظیمات» (members, roles, access, invites).
import React, { useCallback, useEffect, useState } from 'react';
import { ASSET_SLOTS, TEXT_GROUPS, TEXT_SLOTS, fa, type AccessArea, type AccessLevel, type AssetSlotDTO, type StaffDTO, type StudentScope } from '@mp/shared';
import { useAdmin } from '../app';
import { ApiError, del, fileUrl, get, post, put, upload } from '../api';
import { Avatar, Dialog, Icon, Labeled, Seg, btnGhost, btnPrimary, card, input, linkBtn } from '../ui';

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

/** Editable app texts, grouped by popup / bottom sheet. Empty = the default text. */
function TextsEditor({ canApp, groups }: { canApp: boolean; groups?: string[] }) {
  const { toast, fail } = useAdmin();
  const [ov, setOv] = useState<Record<string, string> | null>(null);
  const [val, setVal] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');
  useEffect(() => {
    get<{ overrides: Record<string, string> }>('/texts')
      .then((r) => (setOv(r.overrides), setVal(r.overrides)))
      .catch(fail);
  }, [fail]);
  if (!ov) return null;
  const slots = TEXT_SLOTS.filter((t) => (!groups || groups.includes(t.group)) && (!q || (t.label + t.group + (val[t.key] ?? t.def)).includes(q)));
  const keys = new Set(slots.map((t) => t.key));
  const dirty = TEXT_SLOTS.some((t) => keys.has(t.key) && (val[t.key] ?? '') !== (ov[t.key] ?? ''));
  const save = async () => {
    try {
      // send every override (other groups included) so nothing outside this view is lost
      const r = await put<{ overrides: Record<string, string> }>('/texts', { ...ov, ...Object.fromEntries([...keys].map((k) => [k, val[k] ?? ''])) });
      setOv(r.overrides);
      setVal(r.overrides);
      toast('متن‌ها ذخیره شد · اپ با باز شدن بعدی متن جدید رو نشون می‌ده');
    } catch (e) {
      fail(e);
    }
  };
  const gs = (groups ?? [...TEXT_GROUPS]).filter((g) => slots.some((t) => t.group === g));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {!groups ? (
        <div style={{ position: 'relative', maxWidth: 320 }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجو در متن‌ها" style={{ ...input, height: 34, paddingRight: 34 }} />
          <span style={{ position: 'absolute', right: 10, top: 8 }}><Icon name="search" size={18} color="#857685" /></span>
        </div>
      ) : null}
      {gs.map((g) => (
        <div key={g} style={{ ...card, padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{g}</div>
          {slots.filter((t) => t.group === g).map((t) => {
            const v = val[t.key] ?? '';
            const changed = v.trim() !== '' && v.trim() !== t.def;
            const common = {
              value: v,
              placeholder: t.def,
              disabled: !canApp,
              maxLength: t.max,
              onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setVal({ ...val, [t.key]: e.target.value }),
            };
            return (
              <div key={t.key} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 13, fontWeight: 600, flex: 1 }}>{t.label}</span>
                  {t.vars?.length ? <span style={{ fontSize: 11.5, color: '#7B52B0' }}>باید داشته باشه: {t.vars.join('، ')}</span> : null}
                  {changed && canApp ? <button onClick={() => setVal({ ...val, [t.key]: '' })} style={{ ...linkBtn, fontSize: 12 }}>برگشت به متن پیش‌فرض</button> : null}
                </div>
                {t.multiline ? (
                  <textarea {...common} rows={2} style={{ ...input, height: 'auto', padding: '9px 12px', lineHeight: 1.9, resize: 'vertical' }} />
                ) : (
                  <input {...common} style={input} />
                )}
                <div style={{ fontSize: 11.5, color: '#A598A6' }}>{fa(v.length || t.def.length)} / {fa(t.max ?? 0)} {v.trim() ? '' : '· الان متن پیش‌فرض نشون داده می‌شه'}</div>
              </div>
            );
          })}
        </div>
      ))}
      {!gs.length ? <div style={{ fontSize: 13, color: '#857685' }}>متنی پیدا نشد.</div> : null}
      {canApp ? (
        <div style={{ display: 'flex', gap: 8, position: 'sticky', bottom: 12 }}>
          <button onClick={save} disabled={!dirty} style={{ ...btnPrimary, opacity: dirty ? 1 : 0.5 }}>ذخیره‌ی متن‌ها</button>
          {dirty ? <button onClick={() => setVal(ov)} style={btnGhost}>انصراف</button> : null}
        </div>
      ) : null}
    </div>
  );
}
const SLOT_COLOR: Record<string, string> = { logo: '#FCE1EC', 'logo-mono': '#C23174', onb1: '#FCE1EC', onb2: '#E8DDF3', onb3: '#D9F0EC', load: '#FDE7C9', cel: '#FCE1EC' };
const LOGO_GUIDE = [
  { t: 'اسپلش', d: '۱۲۰×۱۲۰ در مرکز صفحه', px: 88, r: 24, bs: '381px', bp: '-266px -32px', bg: 'linear-gradient(160deg,#FDEFF5,#F3ECFA)' },
  { t: 'هدر و صفحه‌ی ورود', d: '۶۴×۶۴', px: 56, r: 16, bs: '242px', bp: '-169px -20px', bg: '#FAF6F9' },
  { t: 'آیکون اپ', d: '۱۰۲۴×۱۰۲۴ · گوشه‌ها خودکار گرد می‌شن', px: 72, r: 18, bs: '312px', bp: '-218px -26px', bg: '#FAF6F9' },
];
const LOGO_RULES = ['ابعاد مربع: ۱۰۲۴×۱۰۲۴ پیکسل (حداقل ۵۱۲×۵۱۲)', 'پس‌زمینه‌ی شفاف؛ SVG یا PNG', 'حداقل ۱۰٪ فضای خالی دور لوگو، تا در اندازه‌های کوچیک بریده نشه', 'نسخه‌ی تک‌رنگ سفید برای پس‌زمینه‌های رنگی (مثل کارنامه)', 'حداکثر حجم ۵۰۰ کیلوبایت'];

export function AppExperience() {
  const { setTitle, acc, toast, fail } = useAdmin();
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
  const cleanId = (v: string) => v.replace(/[^A-Za-z0-9_]/g, '');
  return (
    <div style={wrap}>
      {acc('app') === 'view' ? <RO /> : null}
      <div style={{ display: 'grid', gridTemplateColumns: '240px minmax(0,1fr)', gap: 20, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, position: 'sticky', top: 20 }}>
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
          {scr === 'texts' ? <TextsEditor canApp={canApp} /> : null}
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
                                <span onClick={(e) => (e.stopPropagation(), setDelT({ slot: sl.id, id: it.id, name: it.name }))} title="حذف از سرور" style={{ position: 'absolute', bottom: 6, left: 6, width: 26, height: 26, borderRadius: '50%', background: 'rgba(255,255,255,.92)', color: '#9A2E48', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 1px 4px rgba(42,31,45,.15)' }}>
                                  <Icon name="delete" size={16} />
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
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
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
            <>
              <div style={{ fontSize: 15, fontWeight: 700, marginTop: 6 }}>متن‌های این صفحه</div>
              <TextsEditor key={scr} canApp={canApp} groups={SCR_TEXTS[scr]} />
            </>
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
  const { setTitle, acc, toast, fail, me } = useAdmin();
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
