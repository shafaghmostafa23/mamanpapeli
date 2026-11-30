// «عملکرد من» (summary / lessons / trend) and «رقابت» (weekly leaderboard).
import React, { useEffect, useState } from 'react';
import { Image, ScrollView, View } from 'react-native';
import { AVATAR_BGS, C, MEDALS, PODIUM_COLS, durShort, fa, fmtDate, lessonColor, nf, pct, type CompetitionResponse, type LeaderRow } from '@mp/shared';
import { useApp, type DateFilter } from '../store';
import { api, fileUrl } from '../api';
import { Icon, T, Tile3D, shadow } from '../ui/base';
import { Bars, Glass, Marquee, PrimaryBtn, Press, Seg } from '../ui/kit';
import { passFilter } from '../filters';
import { FilterBtn, FilterChips } from './Home';

type PerfTab = 'summary' | 'lessons' | 'trend';

export function Perf({ px, chips, openFilter, openBuilder }: { px: DateFilter; chips: { label: string; onRemove: () => void }[]; openFilter: () => void; openBuilder: () => void }) {
  const { s, openReview } = useApp();
  const [tab, setTab] = useState<PerfTab>('summary');
  const hist = s.history ?? [];
  const ph = hist.filter((x) => passFilter(x, px));
  const A = ph.reduce((a, h) => ({ n: a.n + h.n, c: a.c + h.c, w: a.w + h.w, b: a.b + h.b, t: a.t + h.time }), { n: 0, c: 0, w: 0, b: 0, t: 0 });
  const pa = ph.reduce((a, h) => a + h.points.acc, 0);
  const ps = ph.reduce((a, h) => a + h.points.spd, 0);
  const pt = pa + ps;
  const kpis = [
    { label: 'تعداد آزمون', val: fa(ph.length), icon: 'quiz', bg: 'rgba(254,196,224,.5)', fg: C.pink },
    { label: 'سؤال پاسخ‌داده', val: fa(A.c + A.w), icon: 'task_alt', bg: 'rgba(218,191,234,.5)', fg: C.lilacDeep },
    { label: 'درصد دقت', val: A.c + A.w ? pct((A.c / (A.c + A.w)) * 100) : '—', icon: 'target', bg: 'rgba(187,231,225,.55)', fg: C.mintDeep },
    { label: 'میانگین هر سؤال', val: A.n ? fa(Math.round(A.t / A.n)) + ' ثانیه' : '—', icon: 'speed', bg: 'rgba(254,236,200,.85)', fg: C.vanillaInk },
    { label: 'زمان کل', val: durShort(A.t), icon: 'schedule', bg: 'rgba(187,231,225,.55)', fg: C.mintDeep },
    { label: 'میانگین درصد', val: A.n ? pct(((A.c - A.w / 3) / A.n) * 100) : '—', icon: 'percent', bg: 'rgba(218,191,234,.5)', fg: C.lilacDeep },
  ];
  // per lesson, using each exam's per-lesson breakdown; time is split by question share
  const lm = new Map<string, { c: number; w: number; n: number; t: number; e: number }>();
  ph.forEach((h) =>
    h.perLesson.forEach((p) => {
      const x = lm.get(p.lesson) ?? { c: 0, w: 0, n: 0, t: 0, e: 0 };
      x.c += p.c;
      x.w += p.w;
      x.n += p.n;
      x.t += (h.time * p.n) / h.n;
      x.e++;
      lm.set(p.lesson, x);
    }),
  );
  const trend = ph.slice(-6);

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={{ paddingTop: 6, paddingHorizontal: 20, paddingBottom: 12 }}>
        <T s={27} w={800} style={{ letterSpacing: -0.3 }}>عملکرد من</T>
        <Seg items={[['summary', 'خلاصه'], ['lessons', 'دروس'], ['trend', 'روند']]} value={tab} onChange={setTab} h={34} style={{ marginTop: 12 }} />
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 10, alignItems: 'center' }}>
          <FilterBtn count={chips.length} onPress={openFilter} label="تاریخ و فیلتر" icon="calendar_month" />
          <View style={{ flex: 1 }}>
            <FilterChips chips={chips} />
          </View>
        </View>
      </View>
      {!hist.length ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40, paddingBottom: 140, gap: 6 }}>
          <View style={{ width: 96, height: 96, marginBottom: 12 }}>
            <View style={{ position: 'absolute', inset: 0, borderRadius: 28, backgroundColor: C.lilac, opacity: 0.6, transform: [{ rotate: '12deg' }] }} />
            <View style={{ position: 'absolute', inset: 10, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="insights" size={34} color={C.lilacDeep} />
            </View>
          </View>
          <T s={17} w={700}>هنوز داده‌ای نداریم</T>
          <T s={13.5} c={C.text2} lh={1.85} center>بعد از اولین آزمون، دقت، سرعت و روند پیشرفتت اینجا نشون داده می‌شه.</T>
          <PrimaryBtn label="ساخت آزمون" h={46} size={14} onPress={openBuilder} style={{ marginTop: 14 }} />
        </View>
      ) : (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 2, paddingHorizontal: 20, paddingBottom: 110 }}>
          {!ph.length ? (
            <Glass style={{ paddingVertical: 26, paddingHorizontal: 18, marginBottom: 12 }}>
              <T s={13.5} c={C.text2} center>آزمونی با این فیلتر نیست. فیلتر رو عوض کن.</T>
            </Glass>
          ) : null}
          {tab === 'summary' ? (
            <View style={{ gap: 12 }}>
              <Glass style={{ padding: 16 }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 }}>
                  <View>
                    <T s={12.5} w={600} c={C.text2}>امتیاز کل</T>
                    <T s={32} w={800} lh={1.2} style={{ letterSpacing: -0.5 }}>{nf(pt)}</T>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <T s={11.5} c={C.muted} lh={1.7}>امتیاز کل = دقت + سرعت</T>
                    <T s={11.5} c={C.muted} lh={1.7}>{ph.length === hist.length ? 'همه‌ی آزمون‌ها' : fa(ph.length) + ' آزمونِ فیلترشده'}</T>
                  </View>
                </View>
                <View style={{ marginTop: 14 }}>
                  <Bars h={10} radius={6} parts={[{ w: pt ? (pa / pt) * 100 : 0, c: '#B892DC' }, { w: pt ? (ps / pt) * 100 : 0, c: C.mintBar }]} />
                </View>
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                  {[
                    ['target', 278, 80, C.lilacDeep, nf(pa), 'امتیاز دقت'],
                    ['speed', 172, 77, C.mintDeep, nf(ps), 'امتیاز سرعت'],
                  ].map(([icon, h, sat, fg, v, l]) => (
                    <View key={icon as string} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Tile3D size={34} radius={11} icon={icon as string} iconSize={19} hue={[h as number, sat as number]} fg={fg as string} />
                      <View>
                        <T s={15} w={800}>{v}</T>
                        <T s={11} c={C.text2}>{l}</T>
                      </View>
                    </View>
                  ))}
                </View>
                <T s={11.5} c={C.muted} lh={1.8} style={{ marginTop: 10 }}>دقت: هر پاسخ درست امتیاز درس خودش رو داره. سرعت: هرچی سریع‌تر از زمان استاندارد تموم کنی، امتیاز سرعت بیشتری می‌گیری.</T>
              </Glass>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {kpis.map((k) => (
                  <Glass key={k.label} radius={20} style={{ width: '47.5%', flexGrow: 1, paddingVertical: 14, paddingHorizontal: 16 }}>
                    <Tile3D size={32} radius={10} icon={k.icon} iconSize={18} bg={k.bg} fg={k.fg} />
                    <T s={12} c={C.text2} style={{ marginTop: 10 }}>{k.label}</T>
                    <Marquee s={20} w={800} style={{ marginTop: 1 }}>{k.val}</Marquee>
                  </Glass>
                ))}
              </View>
              <Glass style={{ padding: 16 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <T s={15} w={700}>توزیع پاسخ‌ها</T>
                  <T s={12} c={C.text2}>{fa(A.n)} سؤال</T>
                </View>
                <View style={{ marginTop: 12 }}>
                  <Bars h={10} radius={6} track="transparent" parts={[{ w: A.n ? (A.c / A.n) * 100 : 0, c: C.mintBar }, { w: A.n ? (A.w / A.n) * 100 : 0, c: C.wrongBar }, { w: A.n ? (A.b / A.n) * 100 : 0, c: '#E4DAE3' }]} />
                </View>
                <View style={{ flexDirection: 'row', gap: 16, marginTop: 10 }}>
                  <T s={12.5} c={C.body2}>صحیح {fa(A.c)}</T>
                  <T s={12.5} c={C.body2}>غلط {fa(A.w)}</T>
                  <T s={12.5} c={C.body2}>نزده {fa(A.b)}</T>
                </View>
              </Glass>
            </View>
          ) : null}
          {tab === 'lessons' ? (
            <View style={{ gap: 10 }}>
              {[...lm.entries()].map(([k, x]) => {
                const c = lessonColor(k);
                const acc = x.c + x.w ? (x.c / (x.c + x.w)) * 100 : 0;
                const sp = x.t / x.n;
                return (
                  <Glass key={k} style={{ padding: 16 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Tile3D size={38} radius={12} icon={c.icon} iconSize={20} bg={c.bg} fg={c.fg} />
                      <View style={{ flex: 1 }}>
                        <T s={15} w={700}>{k}</T>
                        <T s={12} c={C.text2}>{fa(x.e)} آزمون · {fa(x.n)} سؤال</T>
                      </View>
                      <T s={18} w={800}>{pct(((x.c - x.w / 3) / x.n) * 100)}</T>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 12, marginTop: 14 }}>
                      {[
                        ['دقت', pct(acc), acc],
                        ['سرعت', fa(Math.round(sp)) + ' ث/سؤال', Math.max(10, Math.min(100, ((120 - sp) / 90) * 100))],
                      ].map(([l, v, w]) => (
                        <View key={l as string} style={{ flex: 1 }}>
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                            <T s={12} c={C.text2}>{l}</T>
                            <T s={12} w={700}>{v}</T>
                          </View>
                          <View style={{ height: 6, borderRadius: 4, backgroundColor: 'rgba(42,31,45,.06)', marginTop: 6, overflow: 'hidden' }}>
                            <View style={{ height: '100%', width: `${w as number}%`, backgroundColor: c.bar, borderRadius: 4 }} />
                          </View>
                        </View>
                      ))}
                    </View>
                  </Glass>
                );
              })}
            </View>
          ) : null}
          {tab === 'trend' ? (
            <View style={{ gap: 12 }}>
              <Glass style={{ padding: 16 }}>
                <T s={15} w={700}>روند درصد</T>
                <View style={{ flexDirection: 'row', gap: 14, marginTop: 6 }}>
                  {[[C.lilacDeep, 'با نمره منفی'], ['#E4D3F3', 'بدون نمره منفی']].map(([c, l]) => (
                    <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: c }} />
                      <T s={11.5} c={C.text2}>{l}</T>
                    </View>
                  ))}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-around', height: 150, marginTop: 16, gap: 8 }}>
                  {trend.map((h) => {
                    const ng = Math.max(0, h.neg);
                    const rw = h.raw;
                    return (
                      <View key={h.id} style={{ flex: 1, maxWidth: 38, height: '100%', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
                        <T s={10.5} w={700} c={C.lilacInk}>{fa(Math.round(ng))}</T>
                        <View style={{ width: '100%', height: `${rw * 0.88 + 6}%`, backgroundColor: '#E4D3F3', borderRadius: 10, justifyContent: 'flex-end' }}>
                          <View style={{ height: `${rw ? (ng / rw) * 100 : 0}%`, backgroundColor: C.lilacDeep, borderRadius: 10 }} />
                        </View>
                      </View>
                    );
                  })}
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-around', gap: 8, marginTop: 6 }}>
                  {trend.map((h) => (
                    <T key={h.id} s={10.5} c={C.text2} center style={{ flex: 1, maxWidth: 38 }} numberOfLines={1}>{fmtDate(h.finishedAt).split(' ').slice(0, 2).join(' ')}</T>
                  ))}
                </View>
              </Glass>
              <Glass style={{ paddingVertical: 4, paddingHorizontal: 16 }}>
                {[...ph].reverse().map((h) => (
                  <Press key={h.id} onPress={() => openReview(h.id)} scale={0.99} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(42,31,45,.05)' }}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <T s={13.5} w={600} numberOfLines={1}>{h.name}</T>
                      <T s={11.5} c={C.text2}>{fmtDate(h.finishedAt)} · دقت {pct(h.c + h.w ? (h.c / (h.c + h.w)) * 100 : 0)} · {fa(Math.round(h.time / h.n))} ث/سؤال</T>
                    </View>
                    <T s={14} w={800}>{pct(h.neg)}</T>
                    <Icon name="chevron_left" size={19} color={C.pinkDark} w={400} />
                  </Press>
                ))}
              </Glass>
            </View>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

type Metric = 'score' | 'acc' | 'spd';
const valOf = (u: LeaderRow, m: Metric) => (m === 'score' ? u.points.total : m === 'acc' ? u.points.acc : u.points.spd);

function Ava({ u, size, font, i }: { u: LeaderRow; size: number; font: number; i: number }) {
  const url = fileUrl(u.avatarUrl);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: u.me ? C.lilac : AVATAR_BGS[i % 4], overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      {url ? <Image source={{ uri: url }} style={{ width: '100%', height: '100%' }} /> : <T s={font} w={800}>{u.ini}</T>}
    </View>
  );
}

export function Comp() {
  const { s, set, fail } = useApp();
  const [data, setData] = useState<CompetitionResponse | null>(null);
  const [m, setM] = useState<Metric>('score');
  useEffect(() => {
    api.competition().then(setData).catch(fail);
  }, [fail, s.history]);
  if (!data) return <View style={{ flex: 1 }} />;
  const lb = [...data.rows].sort((a, b) => valOf(b, m) - valOf(a, m));
  const top3 = lb.slice(0, 3);
  const podium = [top3[1], top3[0], top3[2]].filter(Boolean) as LeaderRow[];
  const myI = lb.findIndex((u) => u.me);
  const myU = lb[myI]!;
  const ahead = lb[myI - 1];
  const desc = { score: 'امتیاز کل = امتیاز دقت + امتیاز سرعت.', acc: 'امتیاز دقت از پاسخ‌های درستت میاد؛ هر درس امتیاز خودش رو داره.', spd: 'امتیاز سرعت یعنی چقدر زودتر از زمان استاندارد آزمون رو تموم کردی.' }[m];
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 6, paddingHorizontal: 20, paddingBottom: 190 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
          <View>
            <T s={27} w={800} style={{ letterSpacing: -0.3 }}>گروه رقابتی</T>
            <T s={13} c={C.text2} style={{ marginTop: 2 }}>{data.group.name} · {fa(data.group.size)} عضو</T>
          </View>
          <Press onPress={() => set({ sheet: 'compInfo' })} scale={0.96} style={{ height: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: C.glassBorder, backgroundColor: 'rgba(255,255,255,.86)', flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 }}>
            <Icon name="help" size={17} color={C.lilacInk} />
            <T s={12.5} w={600} c={C.lilacInk}>چطور کار می‌کنه؟</T>
          </Press>
        </View>
        <View style={{ marginTop: 14, borderRadius: 22, backgroundColor: 'rgba(218,191,234,.38)', paddingVertical: 14, paddingHorizontal: 16, flexDirection: 'row', gap: 12, alignItems: 'center', overflow: 'hidden' }}>
          <View style={{ position: 'absolute', left: -14, bottom: -18, width: 64, height: 64, borderRadius: 18, backgroundColor: 'rgba(255,255,255,.4)', transform: [{ rotate: '20deg' }] }} />
          <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: 'rgba(255,255,255,.75)', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="event" size={22} color={C.lilacDeep} />
          </View>
          <View style={{ flex: 1 }}>
            <T s={14} w={700} c={C.lilacNight}>{data.period.label} · {data.period.from} تا {data.period.to}</T>
            <T s={12.5} c={C.lilacInk} style={{ marginTop: 2 }}>{data.period.daysLeft ? fa(data.period.daysLeft) + ' روز تا پایان دوره. ' : 'امروز روز آخر دوره‌ست. '}رتبه‌ها هر شب به‌روز می‌شن.</T>
          </View>
        </View>
        <Glass radius={20} style={{ marginTop: 12, paddingVertical: 12, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Tile3D size={44} radius={14} icon="diamond" iconSize={24} bg="#FEE1EF" fg={C.pink} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <T s={14.5} w={800}>{data.group.league}</T>
            <T s={12} c={C.text2} style={{ marginTop: 1 }}>۳ نفر اول به لیگ الماس صعود می‌کنن · ۲ نفر آخر سقوط</T>
          </View>
        </Glass>
        <Seg items={[['score', 'امتیاز کل'], ['acc', 'امتیاز دقت'], ['spd', 'امتیاز سرعت']]} value={m} onChange={setM} h={34} style={{ marginTop: 16 }} />
        <T s={12} c={C.text2} lh={1.8} style={{ marginTop: 8 }}>{desc}</T>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingTop: 16 }}>
          {podium.map((u) => {
            const rk = lb.indexOf(u);
            const av = rk === 0 ? 66 : 54;
            return (
              <View key={u.studentId} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
                <View style={{ borderWidth: 3, borderColor: 'rgba(255,255,255,.95)', borderRadius: av, ...shadow(8, 20, 'rgb(110,60,100)', 0.1) }}>
                  <Ava u={u} size={av - 6} font={18} i={rk} />
                  <View style={{ position: 'absolute', bottom: -10, alignSelf: 'center', width: 22, height: 22, borderRadius: 11, backgroundColor: MEDALS[rk], borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
                    <T s={11} w={800} c="#fff">{fa(rk + 1)}</T>
                  </View>
                </View>
                <T s={12.5} w={600} style={{ marginTop: 6 }}>{u.name.split(' ')[0]}</T>
                <View style={{ width: '100%', height: [104, 78, 60][rk], borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, backgroundColor: PODIUM_COLS[rk], borderWidth: 1, borderColor: C.glassBorder, alignItems: 'center', paddingTop: 10 }}>
                  <T s={13.5} w={800}>{nf(valOf(u, m))}</T>
                </View>
              </View>
            );
          })}
        </View>
        <Glass style={{ marginTop: 14, overflow: 'hidden' }}>
          {lb.slice(3).map((u, i) => (
            <View key={u.studentId} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: 'rgba(42,31,45,.05)', backgroundColor: u.me ? 'rgba(218,191,234,.25)' : 'transparent' }}>
              <T s={13} w={700} c={C.text2} center style={{ width: 20 }}>{fa(i + 4)}</T>
              <Ava u={u} size={36} font={14} i={i + 3} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <T s={14} w={600}>{u.name}</T>
                <T s={11.5} c={C.text2}>{fa(u.exams)} آزمون · دقت {pct(u.acc)} · {fa(u.secPerQ)} ث/سؤال</T>
              </View>
              <T s={14} w={800}>{nf(valOf(u, m))}</T>
              {i + 4 > lb.length - 2 ? <Icon name="south" size={16} color={C.errText} w={500} /> : null}
            </View>
          ))}
        </Glass>
      </ScrollView>
      <View style={{ position: 'absolute', left: 16, right: 16, bottom: 100, borderRadius: 22, backgroundColor: 'rgba(42,31,45,.88)', flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16, zIndex: 15, ...shadow(14, 30, C.ink, 0.22) }}>
        <T s={14} w={800} c="#FEC4E0">#{fa(myI + 1)}</T>
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: C.pinkSoft, alignItems: 'center', justifyContent: 'center' }}>
          <T s={14} w={700} c="#fff">{myU.ini}</T>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T s={13.5} w={700} c="#fff">رتبه‌ی تو</T>
          <T s={11.5} c="#D8CAD6">{ahead ? (m === 'score' ? fa(valOf(ahead, m) - valOf(myU, m)) + ' امتیاز تا رتبه‌ی ' + fa(myI) : 'یه پله تا رتبه‌ی ' + fa(myI)) : 'صدرنشین گروه!'}</T>
        </View>
        <T s={14.5} w={800} c="#fff">{nf(valOf(myU, m))}</T>
      </View>
    </View>
  );
}
