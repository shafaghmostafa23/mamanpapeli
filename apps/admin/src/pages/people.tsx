// Dashboard, «شاگردای من», «دانش‌آموزان» and the student page.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  GRADES,
  OPTION_LABELS,
  daysAgo,
  fa,
  fmtDate,
  fmtDT,
  mmss,
  parseOption,
  pct,
  type AdminStudentDTO,
  type ChatMessage,
  type ExamReview,
  type ProfileRequestDTO,
} from '@mp/shared';
import { useAdmin } from '../app';
import { Membership } from './members';
import { RichStem, RichText } from './bank';
import { ApiError, fileUrl, get, post, put } from '../api';
import { Avatar, DateFilter, Dialog, Empty, FilterRow, Icon, Labeled, MultiFilter, Seg, btnGhost, btnPrimary, card, inDate, input, linkBtn, type DateVal, useMobile } from '../ui';

const wrap: React.CSSProperties = { maxWidth: 1080, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20, animation: 'adIn .25s ease' };

export function Dashboard() {
  const { setTitle, go, toast, fail, me, ownerish, refreshBadges } = useAdmin();
  const [d, setD] = useState<DateVal>('all');
  const [g, setG] = useState<string[]>([]);
  const [tab, setTab] = useState<'pending' | 'done'>('pending');
  const [data, setData] = useState<{ students: { id: number; grade: string; joinedAt: string }[]; exams: { studentId: number; at: string; neg: number }[] } | null>(null);
  const [reqs, setReqs] = useState<ProfileRequestDTO[]>([]);
  const [studs, setStuds] = useState<AdminStudentDTO[]>([]);
  const [reject, setReject] = useState<ProfileRequestDTO | null>(null);
  const load = useCallback(() => {
    Promise.all([get<typeof data>('/dashboard'), get<ProfileRequestDTO[]>('/requests'), get<AdminStudentDTO[]>('/students')])
      .then(([a, b, c]) => (setData(a), setReqs(b), setStuds(c)))
      .catch(fail);
  }, [fail]);
  useEffect(() => (setTitle('داشبورد'), load()), [load, setTitle]);
  if (!data) return null;
  const dU = data.students.filter((u) => !g.length || g.includes(u.grade));
  const ids = new Set(dU.map((u) => u.id));
  const dEx = data.exams.filter((e) => ids.has(e.studentId) && inDate(d, e.at));
  const avg = dEx.length ? dEx.reduce((a, e) => a + e.neg, 0) / dEx.length : 0;
  const rqAll = reqs.filter((r) => ids.has(r.studentId) && inDate(d, r.at));
  const isP = (r: ProfileRequestDTO) => r.status === 'pending';
  const list = rqAll.filter((r) => (tab === 'pending' ? isP(r) : !isP(r)));
  const stu = (id: number) => studs.find((s) => s.id === id);
  const approve = async (r: ProfileRequestDTO) => {
    try {
      await post(`/requests/${r.id}/approve`);
      toast('تأیید شد و روی پروفایل ' + (r.studentName ?? '') + ' اعمال شد');
      load();
      refreshBadges();
    } catch (e) {
      fail(e);
    }
  };
  const kpi = (l: string, v: string, s: string) => (
    <div style={{ ...card, padding: '16px 22px', display: 'flex', alignItems: 'center', gap: 16 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 700 }}>{l}</div>
        <div style={{ fontSize: 13, color: '#6E5F6F' }}>{s}</div>
      </div>
      <div style={{ fontSize: 34, fontWeight: 700, letterSpacing: -1 }}>{v}</div>
    </div>
  );
  return (
    <div style={wrap}>
      <FilterRow>
        <DateFilter value={d} onChange={setD} onError={toast} />
        <MultiFilter label="مقطع" options={[...GRADES]} value={g} onChange={setG} />
      </FilterRow>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {kpi('کل کاربران', fa(dU.length), d !== 'all' ? fa(dU.filter((u) => inDate(d, u.joinedAt)).length) + ' ثبت‌نام جدید در این بازه' : ownerish || me.scope === 'all' ? 'همه‌ی دانش‌آموزان' : 'دانش‌آموزانی که به تو اساین شدن')}
        {kpi('آزمون‌های برگزارشده', fa(dEx.length), dEx.length ? 'میانگین با نمره‌ی منفی ' + pct(avg) : 'آزمونی در این بازه نیست')}
      </div>
      <div style={{ ...card, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '18px 22px 14px', flexWrap: 'wrap' }}>
          <div style={{ fontSize: 17, fontWeight: 700, letterSpacing: -0.2, flex: 1 }}>درخواست‌های تغییر اطلاعات</div>
          <Seg items={[['pending', 'در انتظار ' + fa(rqAll.filter(isP).length)], ['done', 'بررسی‌شده ' + fa(rqAll.filter((r) => !isP(r)).length)]]} value={tab} onChange={setTab} />
        </div>
        {list.map((r) => {
          const u = stu(r.studentId);
          return (
            <div key={r.id} style={{ display: 'flex', gap: 14, alignItems: 'flex-start', padding: '16px 22px', borderTop: '1px solid rgba(42,31,45,.08)', flexWrap: 'wrap' }}>
              <button onClick={() => go('student', r.studentId, 'dash')} style={{ display: 'flex', alignItems: 'center', gap: 12, border: 0, background: 'transparent', padding: 0, cursor: 'pointer', textAlign: 'right', color: '#2A1F2D', minWidth: 200 }}>
                <Avatar name={r.studentName ?? ''} photo={fileUrl(u?.avatarUrl)} crop={u?.avatarCrop} i={r.studentId} />
                <div>
                  <div style={{ fontSize: 14.5, fontWeight: 600 }}>{r.studentName}</div>
                  <div style={{ fontSize: 12.5, color: '#857685' }}>{u ? u.grade + ' · ' + u.field + ' · ' : ''}{fmtDT(r.at)}</div>
                </div>
              </button>
              <div style={{ flex: 1, minWidth: 220, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {r.changes.map((c) => (
                  <div key={c.key} style={{ fontSize: 13.5, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ color: '#857685' }}>{c.label}</span>
                    <span style={{ textDecoration: 'line-through', color: '#A598A6' }}>{c.from}</span>
                    <Icon name="arrow_back" size={15} color="#A598A6" />
                    <span style={{ fontWeight: 600 }}>{c.to}</span>
                  </div>
                ))}
                {r.note ? <div style={{ fontSize: 12.5, color: '#6E5F6F' }}>«{r.note}»</div> : null}
              </div>
              {isP(r) ? (
                <div style={{ display: 'flex', gap: 8 }}>
                  <button onClick={() => setReject(r)} style={btnGhost}>رد</button>
                  <button onClick={() => approve(r)} style={btnPrimary}>تأیید</button>
                </div>
              ) : (
                <div style={{ fontSize: 12.5, color: r.status === 'approved' ? '#1F6157' : '#9A2E48', maxWidth: 260, lineHeight: 1.8 }}>
                  {r.status === 'approved' ? 'تأیید شد · ' + (r.by ?? '') : 'رد شد · ' + (r.by ?? '') + ' · ' + (r.reason ?? '')}
                </div>
              )}
            </div>
          );
        })}
        {!list.length ? <Empty text="درخواستی در این بازه نیست." /> : null}
      </div>
      {reject ? <RejectModal r={reject} onClose={() => setReject(null)} onDone={() => (setReject(null), load(), refreshBadges())} /> : null}
    </div>
  );
}

function RejectModal({ r, onClose, onDone }: { r: ProfileRequestDTO; onClose: () => void; onDone: () => void }) {
  const { toast } = useAdmin();
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const confirm = async () => {
    if (reason.trim().length < 5) return setErr('دلیل رد رو بنویس؛ برای دانش‌آموز نمایش داده می‌شه.');
    try {
      await post(`/requests/${r.id}/reject`, { reason: reason.trim() });
      toast('درخواست رد شد و به دانش‌آموز اطلاع داده شد');
      onDone();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'یه مشکلی پیش اومد.');
    }
  };
  return (
    <Dialog title="رد درخواست" onClose={onClose} err={err} footer={<><button onClick={onClose} style={btnGhost}>انصراف</button><button onClick={confirm} style={btnPrimary}>رد درخواست</button></>}>
      <div style={{ fontSize: 13, color: '#6E5F6F' }}>دلیل رد برای دانش‌آموز نمایش داده می‌شه.</div>
      <textarea value={reason} onChange={(e) => (setReason(e.target.value), setErr(null))} rows={3} style={{ width: '100%', border: 0, borderRadius: 10, background: 'rgba(42,31,45,.045)', padding: '10px 12px', fontSize: 14, lineHeight: 1.9, outline: 'none', color: '#2A1F2D', resize: 'vertical' }} />
    </Dialog>
  );
}

const exFilt = (d: DateVal, ls: string[]) => (e: { finishedAt: string; lessons: string[] }) => inDate(d, e.finishedAt) && (!ls.length || e.lessons.some((l) => ls.includes(l)));

export function Mentees() {
  const { setTitle, go, toast, fail } = useAdmin();
  const [list, setList] = useState<AdminStudentDTO[] | null>(null);
  const [details, setDetails] = useState<Record<number, ExamReview[]>>({});
  const [d, setD] = useState<DateVal>('all');
  const [g, setG] = useState<string[]>([]);
  const [l, setL] = useState<string[]>([]);
  const [lessons, setLessons] = useState<string[]>([]);
  useEffect(() => {
    get<AdminStudentDTO[]>('/mentees')
      .then((m) => {
        setList(m);
        setTitle('شاگردای من', fa(m.length) + ' شاگرد به تو اساین شده');
        // exam lists are needed for date / lesson filtering
        return Promise.all(m.map((s) => get<{ exams: ExamReview[] }>('/students/' + s.id).then((x) => [s.id, x.exams] as const)));
      })
      .then((rows) => {
        if (!rows) return;
        setDetails(Object.fromEntries(rows));
        setLessons([...new Set(rows.flatMap(([, ex]) => ex.flatMap((e) => e.lessons)))]);
      })
      .catch(fail);
  }, [fail, setTitle]);
  if (!list) return null;
  const filtering = d !== 'all' || l.length > 0;
  const cards = list
    .filter((u) => !g.length || g.includes(u.grade))
    .map((u) => {
      const ex = (details[u.id] ?? []).filter(exFilt(d, l));
      const avg = ex.length ? ex.reduce((a, e) => a + e.neg, 0) / ex.length : null;
      const last = ex.length ? ex.reduce((a, e) => (e.finishedAt > a ? e.finishedAt : a), ex[0]!.finishedAt) : null;
      return { u, ex, avg, last, keep: !filtering || ex.length > 0 };
    })
    .filter((x) => x.keep);
  return (
    <div style={wrap}>
      <FilterRow>
        <DateFilter value={d} onChange={setD} onError={toast} />
        <MultiFilter label="مقطع" options={[...GRADES]} value={g} onChange={setG} />
        <MultiFilter label="درس" options={lessons} value={l} onChange={setL} />
      </FilterRow>
      <div style={{ ...card, overflow: 'hidden', display: cards.length ? 'block' : 'none' }}>
        {cards.map(({ u, ex, avg, last }, i) => {
          const msg = u.lastMessage && u.lastMessage.fromStudent ? u.lastMessage : null;
          return (
            <button key={u.id} className="hov" onClick={() => go('student', u.id + (msg ? '?msgs' : ''), 'mentees')} style={{ width: '100%', border: 0, borderBottom: i === cards.length - 1 ? 0 : '1px solid rgba(42,31,45,.07)', background: 'transparent', padding: '14px 20px', cursor: 'pointer', textAlign: 'right', color: '#2A1F2D', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
              <Avatar name={u.name} photo={fileUrl(u.avatarUrl)} crop={u.avatarCrop} i={u.id} size={44} font={18} />
              <div style={{ flex: '1 1 180px', minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 600 }}>{u.name}</div>
                <div style={{ fontSize: 12.5, color: '#857685' }}>{u.grade} · {u.field} · {fa(ex.length)} آزمون · {last ? 'آخرین آزمون ' + fmtDate(last) : 'هنوز آزمونی نداده'}</div>
                {msg ? (
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4, fontSize: 12.5, color: '#A52862', maxWidth: 520 }}>
                    <span style={{ flex: 'none', width: 7, height: 7, borderRadius: '50%', background: '#C23174' }} />
                    <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{msg.text}</span>
                  </div>
                ) : null}
              </div>
              <div style={{ textAlign: 'left', minWidth: 70 }}>
                <div style={{ fontSize: 19, fontWeight: 700 }}>{avg == null ? '—' : pct(avg)}</div>
                <div style={{ fontSize: 11, color: '#857685' }}>میانگین</div>
              </div>
              <Icon name="chevron_left" size={20} color="#A598A6" />
            </button>
          );
        })}
      </div>
      {!cards.length ? <Empty icon="diversity_3" text="شاگردی با این فیلتر پیدا نشد." /> : null}
    </div>
  );
}

function useMentors() {
  const [m, setM] = useState<{ id: number; name: string; role: string }[]>([]);
  useEffect(() => {
    get<typeof m>('/mentors').then(setM).catch(() => {});
  }, []);
  return m;
}

/** «دانش‌آموزان»: the list, and (for admins) «درخواست‌های عضویت» — #/students/requests */
export function Students() {
  const { me, param, go, badges, setTitle } = useAdmin();
  const staff = me.role !== 'Member';
  const req = staff && param === 'requests';
  useEffect(() => {
    if (req) setTitle('دانش‌آموزان', 'درخواست‌های عضویت و افزودن دانش‌آموز');
  }, [req, setTitle]);
  return (
    <div style={{ ...wrap, gap: 14 }}>
      {staff ? (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {([['', 'لیست دانش‌آموزها', 'school', 0], ['requests', 'درخواست‌های عضویت', 'how_to_reg', badges.members]] as const).map(([k, l, ic, n]) => {
            const on = (param ?? '') === k || (!k && param !== 'requests');
            return (
              <button key={k} onClick={() => go('students', k || undefined)} style={{ height: 40, padding: '0 16px', borderRadius: 20, border: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 700, background: on ? '#C23174' : '#fff', color: on ? '#fff' : '#4E4250', boxShadow: on ? 'none' : '0 0 0 1px rgba(42,31,45,.1)' }}>
                <Icon name={ic} size={19} color={on ? '#fff' : '#C23174'} />{l}
                {n ? <span style={{ minWidth: 20, height: 20, padding: '0 6px', borderRadius: 10, background: on ? '#fff' : '#C23174', color: on ? '#C23174' : '#fff', fontSize: 11.5, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{fa(n)}</span> : null}
              </button>
            );
          })}
        </div>
      ) : null}
      {req ? <Membership /> : <StudentList />}
    </div>
  );
}

function StudentList() {
  const { setTitle, go, toast, fail, me, ownerish } = useAdmin();
  const mobile = useMobile();
  const [rows, setRows] = useState<AdminStudentDTO[] | null>(null);
  const mentors = useMentors();
  const [q, setQ] = useState('');
  const [d, setD] = useState<DateVal>('all');
  const [g, setG] = useState<string[]>([]);
  const [f, setF] = useState<string[]>([]);
  const [m, setM] = useState<string[]>([]);
  const load = useCallback(() => get<AdminStudentDTO[]>('/students').then(setRows).catch(fail), [fail]);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if (rows) setTitle('دانش‌آموزان', ownerish || me.scope === 'all' ? fa(rows.length) + ' دانش‌آموز' : 'فقط شاگردهای تو · دسترسی به همه رو Owner می‌ده');
  }, [rows, setTitle, ownerish, me.scope]);
  if (!rows) return null;
  const staff = me.role !== 'Member';
  const qn = q.replace(/[۰-۹]/g, (x) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(x)));
  const list = rows.filter((u) => (!g.length || g.includes(u.grade)) && (!f.length || f.includes(u.field)) && (!m.length || m.includes(u.mentorName ?? '')) && inDate(d, u.joinedAt) && (!q || u.name.includes(q) || u.phone.includes(qn)));
  const assign = async (u: AdminStudentDTO, mid: number) => {
    try {
      const r = await put<{ mentorName: string }>(`/students/${u.id}/mentor`, { mentorId: mid });
      toast('منتور به ' + r.mentorName + ' تغییر کرد');
      void load();
    } catch (e) {
      fail(e);
    }
  };
  const th: React.CSSProperties = { padding: 12, fontWeight: 500 };
  return (
    <div style={wrap}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', width: 240 }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجوی نام یا موبایل" style={{ ...input, height: 32, borderRadius: 14, paddingRight: 34, fontSize: 13 }} />
          <span style={{ position: 'absolute', right: 10, top: 7 }}><Icon name="search" size={18} color="#857685" /></span>
        </div>
        <FilterRow>
          <DateFilter value={d} onChange={setD} onError={toast} />
          <MultiFilter label="مقطع" options={[...GRADES]} value={g} onChange={setG} />
          <MultiFilter label="رشته" options={[...new Set((rows ?? []).map((r) => r.field))]} value={f} onChange={setF} />
          <MultiFilter label="منتور" options={mentors.map((x) => x.name)} value={m} onChange={setM} />
        </FilterRow>
      </div>
      {mobile ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {list.map((u) => (
            <div key={u.id} style={{ ...card, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button onClick={() => go('student', u.id, 'students')} style={{ display: 'flex', alignItems: 'center', gap: 12, border: 0, background: 'transparent', padding: 0, cursor: 'pointer', color: '#2A1F2D', textAlign: 'right' }}>
                <Avatar name={u.name} photo={fileUrl(u.avatarUrl)} crop={u.avatarCrop} i={u.id} size={44} font={17} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 15.5 }}>{u.name}</div>
                  <div style={{ fontSize: 12.5, color: '#857685' }}>{u.grade} · {u.field} · <span style={{ direction: 'ltr', unicodeBidi: 'embed' }}>{fa(u.phone)}</span></div>
                </div>
                <span style={{ display: 'flex', alignItems: 'center', fontSize: 12.5, fontWeight: 600, color: '#C23174' }}>جواب‌ها و پیام‌ها<Icon name="chevron_left" size={20} /></span>
              </button>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 6 }}>
                {[['آزمون', fa(u.exams)], ['میانگین', u.avgNeg == null ? '—' : pct(u.avgNeg)], ['عضویت', fmtDate(u.joinedAt)]].map(([k, v]) => (
                  <div key={k} style={{ padding: '7px 8px', borderRadius: 12, background: '#FAF6F9', textAlign: 'center' }}>
                    <div style={{ fontSize: 14, fontWeight: 700 }}>{v}</div>
                    <div style={{ fontSize: 11.5, color: '#857685' }}>{k}</div>
                  </div>
                ))}
              </div>
              {staff ? (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 13, color: '#6E5F6F', flex: 'none' }}>منتور:</span>
                  <select value={String(u.mentorId ?? '')} onChange={(e) => assign(u, +e.target.value)} style={{ ...input, height: 42 }}>
                    {u.mentorId == null ? <option value="">انتخاب منتور…</option> : null}
                    {mentors.map((o) => <option key={o.id} value={o.id}>{o.name + ' · ' + o.role}</option>)}
                  </select>
                </label>
              ) : <div style={{ fontSize: 13, color: '#6E5F6F' }}>منتور: <b>{u.mentorName ?? '—'}</b></div>}
            </div>
          ))}
          {!list.length ? <div style={card}><Empty icon="school" text="دانش‌آموزی با این فیلتر پیدا نشد." /></div> : null}
        </div>
      ) : (
      <div style={{ ...card, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
            <thead>
              <tr style={{ color: '#857685', fontSize: 12, textAlign: 'right' }}>
                <th style={{ ...th, padding: '12px 20px' }}>دانش‌آموز</th><th style={th}>مقطع</th><th style={th}>رشته</th><th style={th}>آزمون</th><th style={th}>میانگین</th><th style={th}>عضویت</th><th style={{ ...th, padding: '12px 20px' }}>منتور</th>
              </tr>
            </thead>
            <tbody>
              {list.map((u) => (
                <tr key={u.id} style={{ borderTop: '1px solid rgba(42,31,45,.08)' }}>
                  <td style={{ padding: '10px 20px' }}>
                    <button onClick={() => go('student', u.id, 'students')} style={{ display: 'flex', alignItems: 'center', gap: 10, border: 0, background: 'transparent', padding: 0, cursor: 'pointer', color: '#2A1F2D', textAlign: 'right' }}>
                      <Avatar name={u.name} photo={fileUrl(u.avatarUrl)} crop={u.avatarCrop} i={u.id} size={32} font={13} />
                      <div>
                        <div style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{u.name}</div>
                        <div style={{ fontSize: 12, color: '#857685', direction: 'ltr', textAlign: 'right' }}>{fa(u.phone)}</div>
                      </div>
                    </button>
                  </td>
                  <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>{u.grade}</td>
                  <td style={{ padding: '10px 12px' }}>{u.field}</td>
                  <td style={{ padding: '10px 12px' }}>{fa(u.exams)}</td>
                  <td style={{ padding: '10px 12px', fontWeight: 600 }}>{u.avgNeg == null ? '—' : pct(u.avgNeg)}</td>
                  <td style={{ padding: '10px 12px', color: '#857685', whiteSpace: 'nowrap' }}>{fmtDate(u.joinedAt)}</td>
                  <td style={{ padding: '8px 20px', minWidth: 180 }}>
                    {staff ? (
                      <select value={String(u.mentorId ?? '')} onChange={(e) => assign(u, +e.target.value)} style={{ ...input, height: 32, fontSize: 13 }}>
                        {u.mentorId == null ? <option value="">—</option> : null}
                        {mentors.map((o) => <option key={o.id} value={o.id}>{o.name + ' · ' + o.role}</option>)}
                      </select>
                    ) : (u.mentorName ?? '—')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!list.length ? <Empty icon="school" text="دانش‌آموزی با این فیلتر پیدا نشد." /> : null}
      </div>
      )}
    </div>
  );
}

const BACK_LABEL: Record<string, string> = { dash: 'داشبورد', mentees: 'شاگردای من', students: 'دانش‌آموزان' };

export function StudentPage() {
  const { param, setTitle, go, back, toast, fail, me } = useAdmin();
  const [id, hint] = (param ?? '').split('?');
  const sid = Number(id);
  const [u, setU] = useState<(AdminStudentDTO & { exams: ExamReview[] }) | null>(null);
  const [tab, setTab] = useState<'exams' | 'msgs' | 'info'>(hint === 'msgs' ? 'msgs' : 'exams');
  const [d, setD] = useState<DateVal>('all');
  const [l, setL] = useState<string[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [thread, setThread] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [pass, setPass] = useState(false);
  const mentors = useMentors();
  const chatRef = useRef<HTMLDivElement>(null);
  const load = useCallback(() => get<AdminStudentDTO & { exams: ExamReview[] }>('/students/' + sid).then((x) => (setU(x), setTitle(x.name))).catch(fail), [sid, fail, setTitle]);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if (tab === 'msgs') get<ChatMessage[]>(`/students/${sid}/chat`).then(setThread).catch(fail);
  }, [tab, sid, fail]);
  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [thread, tab]);
  if (!u) return null;
  const staff = me.role !== 'Member';
  const canAct = staff || u.mentorId === me.id;
  const ex = [...u.exams].reverse();
  const shown = ex.filter(exFilt(d, l));
  const tot = u.exams.reduce((a, e) => ({ c: a.c + e.c, w: a.w + e.w }), { c: 0, w: 0 });
  const unread = !!(u.lastMessage && u.lastMessage.fromStudent && !u.lastMessage.read);
  const send = async () => {
    const t = draft.trim();
    if (!t) return;
    setDraft('');
    try {
      const m = await post<ChatMessage>(`/students/${sid}/chat`, { text: t });
      setThread((x) => [...x, m]);
    } catch (e) {
      setDraft(t);
      fail(e);
    }
  };
  const assign = async (mid: number) => {
    try {
      const r = await put<{ mentorName: string }>(`/students/${sid}/mentor`, { mentorId: mid });
      toast('منتور به ' + r.mentorName + ' تغییر کرد');
      void load();
    } catch (e) {
      fail(e);
    }
  };
  const mentorSel = (style: React.CSSProperties) =>
    staff ? (
      <select value={String(u.mentorId ?? '')} onChange={(e) => assign(+e.target.value)} style={{ ...input, height: 34, fontSize: 13, ...style }}>
        {mentors.map((o) => <option key={o.id} value={o.id}>{o.name + ' · ' + o.role}</option>)}
      </select>
    ) : (
      <span style={{ fontSize: 14, fontWeight: 600 }}>{u.mentorName ?? '—'}</span>
    );
  return (
    <div style={wrap}>
      <button className="mhide" onClick={() => go(back)} style={{ ...linkBtn, alignSelf: 'flex-start', marginTop: -8 }}>
        <Icon name="chevron_right" size={20} />
        {BACK_LABEL[back] ?? 'داشبورد'}
      </button>
      <div style={{ ...card, padding: '20px 22px', display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
        <Avatar name={u.name} photo={fileUrl(u.avatarUrl)} crop={u.avatarCrop} i={u.id} size={60} font={24} />
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontSize: 20, fontWeight: 700 }}>{u.name}</div>
          <div style={{ fontSize: 13, color: '#6E5F6F', marginTop: 2 }}>{u.grade} · {u.field} · <span style={{ direction: 'ltr', display: 'inline-block' }}>{fa(u.phone)}</span></div>
        </div>
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
          {[
            ['آزمون', fa(u.exams.length)],
            ['میانگین درصد', u.exams.length ? pct(u.exams.reduce((a, e) => a + e.neg, 0) / u.exams.length) : '—'],
            ['دقت', tot.c + tot.w ? pct((tot.c / (tot.c + tot.w)) * 100) : '—'],
            ['عضویت', fmtDate(u.joinedAt)],
          ].map(([k, v]) => (
            <div key={k}>
              <div style={{ fontSize: 18, fontWeight: 700 }}>{v}</div>
              <div style={{ fontSize: 12, color: '#857685' }}>{k}</div>
            </div>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Seg items={[['exams', 'آزمون‌ها ' + fa(u.exams.length)], ['msgs', 'پیام‌ها' + (unread ? ' •' : '')], ['info', 'اطلاعات']]} value={tab} onChange={setTab} />
      </div>
      {tab === 'exams' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <FilterRow>
            <DateFilter value={d} onChange={setD} onError={toast} />
            <MultiFilter label="درس" options={[...new Set(u.exams.flatMap((e) => e.lessons))]} value={l} onChange={setL} />
          </FilterRow>
          {shown.map((e) => {
            const isOpen = open === e.id;
            return (
              <div key={e.id} style={{ ...card, overflow: 'hidden' }}>
                <button onClick={() => setOpen(isOpen ? null : e.id)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 14, padding: '14px 18px', border: 0, background: 'transparent', cursor: 'pointer', textAlign: 'right', color: '#2A1F2D' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 700 }}>{e.name}</div>
                    {e.goal ? <div style={{ fontSize: 13, color: '#6E5F6F', marginTop: 3, lineHeight: 1.8 }}>«{e.goal}»</div> : null}
                    <div style={{ fontSize: 12.5, color: '#857685', marginTop: 6 }}>{(e.lessons.length > 1 ? 'ترکیبی · ' + e.lessons.join('، ') : e.lessons[0]) + ' · ' + e.gradeLabel + ' · ' + fa(e.n) + ' سؤال · ' + fmtDT(e.finishedAt) + ' · مدت ' + mmss(e.time)}</div>
                    <div style={{ fontSize: 12, color: '#857685', marginTop: 6 }}>درست {fa(e.c)} · غلط {fa(e.w)} · نزده {fa(e.b)}</div>
                    <div style={{ display: 'flex', height: 4, borderRadius: 2, overflow: 'hidden', background: 'rgba(42,31,45,.06)', marginTop: 8, maxWidth: 260 }}>
                      <div style={{ width: (e.c / e.n) * 100 + '%', background: '#7CCFC2' }} />
                      <div style={{ width: (e.w / e.n) * 100 + '%', background: '#B23A55' }} />
                    </div>
                  </div>
                  <div style={{ fontSize: 18, fontWeight: 700, minWidth: 64, textAlign: 'left' }}>{pct(e.neg)}</div>
                  <span style={{ flex: 'none', width: 28, height: 28, borderRadius: '50%', background: 'rgba(42,31,45,.05)', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'transform .25s', transform: `rotate(${isOpen ? 180 : 0}deg)` }}>
                    <Icon name="expand_more" size={19} color="#6E5F6F" />
                  </span>
                </button>
                {isOpen ? (
                  <div style={{ borderTop: '1px solid rgba(42,31,45,.08)', animation: 'adIn .2s ease' }}>
                    {e.items.map((it, k) => {
                      const st = it.user == null ? 'b' : it.user === it.answer ? 'c' : 'w';
                      const S = { c: ['درست', 'rgba(187,231,225,.6)', '#1F6157'], w: ['غلط', 'rgba(242,160,180,.25)', '#9A2E48'], b: ['نزده', 'rgba(42,31,45,.05)', '#6E5F6F'] }[st];
                      const q = it.question;
                      return (
                        <div key={k} style={{ padding: '14px 18px', borderBottom: '1px solid rgba(42,31,45,.06)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                            <span style={{ flex: 'none', fontSize: 13, fontWeight: 700, color: '#857685', minWidth: 20 }}>{fa(k + 1)}</span>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: 14, lineHeight: 1.9 }}><RichStem text={q.text} /></div>
                              <div style={{ fontSize: 11.5, color: '#857685' }}>{[q.grade, q.lesson, q.chapter].filter(Boolean).join(' · ')}</div>
                            </div>
                            <span style={{ flex: 'none', height: 22, padding: '0 9px', borderRadius: 11, background: S[1], color: S[2], fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center' }}>{S[0]}</span>
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 4, paddingRight: 30 }}>
                            {q.options.map((o, j) => {
                              const K = j === it.answer;
                              const A = j === it.user;
                              const p = parseOption(o);
                              return (
                                <div key={j} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderRadius: 9, background: K ? 'rgba(187,231,225,.5)' : A ? 'rgba(242,160,180,.22)' : 'transparent', color: K ? '#1F6157' : A ? '#9A2E48' : '#2A1F2D', fontSize: 13, fontWeight: K || A ? 600 : 400 }}>
                                  <span style={{ opacity: 0.6 }}>{OPTION_LABELS[j]}</span>
                                  <span style={{ flex: 1 }}>{p.frac ? p.num + '/' + p.den : <RichText text={p.text} />}</span>
                                  {K || A ? <span style={{ fontSize: 11, whiteSpace: 'nowrap' }}>{K && A ? 'جواب شاگرد · درست' : K ? 'جواب درست' : 'جواب شاگرد'}</span> : null}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
          {!shown.length ? <div style={{ ...card, padding: 40, textAlign: 'center', color: '#857685', fontSize: 14 }}>آزمونی با این فیلتر نیست.</div> : null}
        </div>
      ) : null}
      {tab === 'msgs' ? (
        <div style={{ ...card, display: 'flex', flexDirection: 'column', height: 600, overflow: 'hidden', maxWidth: 760 }}>
          <div style={{ padding: '14px 18px', borderBottom: '1px solid rgba(42,31,45,.08)' }}>
            <div style={{ fontSize: 15, fontWeight: 700 }}>پیام‌ها</div>
            <div style={{ fontSize: 12, color: '#857685' }}>در اپ دانش‌آموز، بخش «منتور من»</div>
          </div>
          <div ref={chatRef} style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {thread.map((m) => {
              const mine = !m.fromStudent;
              return (
                <div key={m.id} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '82%', display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <div style={{ padding: '8px 13px', borderRadius: 18, background: mine ? '#C23174' : '#F3E9F0', color: mine ? '#fff' : '#2A1F2D', fontSize: 13.5, lineHeight: 1.8 }}>{m.text}</div>
                  <div style={{ fontSize: 10.5, color: '#A598A6', padding: '0 6px' }}>{fmtDT(m.at) + (mine && m.by ? ' · ' + m.by : '')}</div>
                </div>
              );
            })}
            {!thread.length ? <div style={{ margin: 'auto', textAlign: 'center', fontSize: 13, color: '#857685' }}>هنوز پیامی رد و بدل نشده.</div> : null}
          </div>
          {canAct ? (
            <div style={{ display: 'flex', gap: 8, padding: 10, borderTop: '1px solid rgba(42,31,45,.08)' }}>
              <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), void send())} placeholder={'پیام به ' + u.name} style={{ ...input, height: 38, borderRadius: 14 }} />
              <button onClick={send} style={{ flex: 'none', width: 38, height: 38, borderRadius: '50%', border: 0, background: '#C23174', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="arrow_upward" size={20} w={600} />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      {tab === 'info' ? (
        <div style={{ ...card, padding: '6px 22px 18px', maxWidth: 760 }}>
          {[
            ['نام', u.name],
            ['شماره موبایل', fa(u.phone), 'ltr'],
            ['مقطع', u.grade],
            ['رشته', u.field],
            ['مدرسه', u.school || '—'],
            ['تاریخ تولد', u.birth || '—'],
            ['تاریخ عضویت', fmtDate(u.joinedAt)],
          ].map(([k, v, dir]) => (
            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '14px 0', borderBottom: '1px solid rgba(42,31,45,.07)', fontSize: 14 }}>
              <span style={{ color: '#857685' }}>{k}</span>
              <span style={{ fontWeight: 600, direction: (dir as 'ltr') ?? 'rtl' }}>{v}</span>
            </div>
          ))}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '14px 0', borderBottom: '1px solid rgba(42,31,45,.07)', fontSize: 14 }}>
            <span style={{ color: '#857685', alignSelf: 'center' }}>منتور</span>
            <div style={{ width: 240 }}>{mentorSel({ background: '#fff', boxShadow: '0 0 0 1px rgba(42,31,45,.1)' })}</div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 14 }}>
            {canAct ? (
              <button onClick={() => setPass(true)} style={{ ...btnGhost, background: '#fff', boxShadow: '0 0 0 1px rgba(42,31,45,.1)' }}>
                <Icon name="key" size={18} />تغییر رمز عبور
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {pass ? <PassModal name={u.name} id={u.id} onClose={() => setPass(false)} /> : null}
    </div>
  );
  void daysAgo;
}

function PassModal({ name, id, onClose }: { name: string; id: number; onClose: () => void }) {
  const { toast } = useAdmin();
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    if (a.length < 6) return setErr('رمز باید حداقل ۶ کاراکتر باشه.');
    if (a !== b) return setErr('تکرار رمز یکی نیست.');
    try {
      await put(`/students/${id}/password`, { password: a, password2: b });
      onClose();
      toast('رمز ' + name + ' عوض شد · از دستگاه‌های دیگه خارج می‌شه');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'یه مشکلی پیش اومد.');
    }
  };
  return (
    <Dialog title={'تغییر رمز عبور ' + name} width={420} onClose={onClose} err={err} footer={<><button onClick={onClose} style={btnGhost}>انصراف</button><button onClick={save} style={btnPrimary}>ثبت رمز جدید</button></>}>
      <Labeled text="رمز جدید"><input type="password" value={a} onChange={(e) => (setA(e.target.value), setErr(null))} style={input} /></Labeled>
      <Labeled text="تکرار رمز"><input type="password" value={b} onChange={(e) => (setB(e.target.value), setErr(null))} style={input} /></Labeled>
      <div style={{ fontSize: 12, color: '#857685' }}>رمز جدید رو به دانش‌آموز اطلاع بده؛ از دستگاه‌های دیگه خارج می‌شه.</div>
    </Dialog>
  );
}
