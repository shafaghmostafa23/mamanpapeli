// «عملکرد من» (summary / lessons / trend) and «رقابت» (weekly leaderboard).
import React, { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { AVATAR_BGS, C, MEDALS, PODIUM_COLS, durShort, fa, fmtDT, fmtDate, lessonColor, nf, pct, type CompetitionResponse, type LeaderRow } from '@mp/shared';
import { useApp, type DateFilter } from '../store';
import { api, fileUrl } from '../api';
import { Icon, T, Tile3D, shadow } from '../ui/base';
import { Bars, Glass, Marquee, PrimaryBtn, Press, Seg } from '../ui/kit';
import { passFilter } from '../filters';
import { CroppedPhoto, EmptyExams, FilterBtn, FilterChips } from './Home';
import { tr } from '../i18n';

type PerfTab = 'summary' | 'lessons' | 'trend';

export function Perf({ px, chips, openFilter, openBuilder }: { px: DateFilter; chips: { label: string; onRemove: () => void }[]; openFilter: () => void; openBuilder: () => void }) {
  const { s, openReview } = useApp();
  const [tab, setTab] = useState<PerfTab>('summary');
  const [pm, setPm] = useState<'all' | 'acc' | 'spd'>('all');
  const hist = s.history ?? [];
  const ph = hist.filter((x) => passFilter(x, px));
  const A = ph.reduce((a, h) => ({ n: a.n + h.n, c: a.c + h.c, w: a.w + h.w, b: a.b + h.b, t: a.t + h.time }), { n: 0, c: 0, w: 0, b: 0, t: 0 });
  const pa = ph.reduce((a, h) => a + h.points.acc, 0);
  const ps = ph.reduce((a, h) => a + h.points.spd, 0);
  const pt = pa + ps;
  const stdT = ph.reduce((a, h) => a + h.std, 0);
  const kpis = [
    { label: tr('تعداد آزمون'), sub: tr('آزمون‌هایی که تموم کردی'), val: fa(ph.length), icon: 'quiz', tint: ['#FFE3F0', '#FFF6FA'], fg: C.pink },
    { label: tr('سؤال پاسخ‌داده'), sub: tr('از ') + fa(A.n) + tr(' سؤال'), val: fa(A.c + A.w), icon: 'task_alt', tint: ['#EEE2F8', '#FAF6FD'], fg: C.lilacDeep },
    { label: tr('زمان کل'), sub: tr('وقتی که برای آزمون‌ها گذاشتی'), val: durShort(A.t), icon: 'schedule', tint: ['#DDF3EF', '#F5FBFA'], fg: C.mintDeep },
    { label: tr('میانگین درصد'), sub: tr('میانگین نتیجه‌ی آزمون‌ها'), val: ph.length ? pct(ph.reduce((a, h) => a + h.neg, 0) / ph.length) : '—', icon: 'percent', tint: ['#FFF0D4', '#FFFAF0'], fg: C.vanillaInk },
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
  const trend = ph.slice(-7);
  const [selId, setSelId] = useState<number | null>(null);
  const sel = trend.find((h) => h.id === selId) ?? trend[trend.length - 1] ?? null;

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={{ paddingTop: 6, paddingHorizontal: 20, paddingBottom: 12 }}>
        <T s={27} w={800} style={{ letterSpacing: -0.3 }}>{tr('عملکرد من')}</T>
        <Seg items={[['summary', tr('خلاصه')], ['lessons', tr('دروس')], ['trend', tr('روند')]]} value={tab} onChange={setTab} h={34} style={{ marginTop: 12 }} />
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 10, alignItems: 'center' }}>
          <FilterBtn count={chips.length} onPress={openFilter} label={tr('تاریخ و فیلتر')} icon="calendar_month" />
          <View style={{ flex: 1 }}>
            <FilterChips chips={chips} />
          </View>
        </View>
      </View>
      {!hist.length ? (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20, paddingBottom: 110 }}>
          <EmptyExams onBuild={openBuilder} compact />
        </ScrollView>
      ) : (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 2, paddingHorizontal: 20, paddingBottom: 110 }}>
          {!ph.length ? (
            <Glass style={{ paddingVertical: 26, paddingHorizontal: 18, marginBottom: 12 }}>
              <T s={13.5} c={C.text2} center>{tr('آزمونی با این فیلتر نیست. فیلتر رو عوض کن.')}</T>
            </Glass>
          ) : null}
          {tab === 'summary' ? (
            <View style={{ gap: 12 }}>
              {/* 1) four stats, 2 × 2 */}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {kpis.map((k) => (
                  <View key={k.label} style={{ width: '48%', flexGrow: 1, borderRadius: 22, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,.95)', ...shadow(6, 18, 'rgb(110,60,100)', 0.07) }}>
                    <LinearGradient colors={k.tint as [string, string]} start={{ x: 1, y: 0 }} end={{ x: 0, y: 1 }} style={{ position: 'absolute', inset: 0 }} />
                    <View style={{ padding: 14, gap: 10 }}>
                      <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow(4, 12, k.fg, 0.15) }}>
                        <Icon name={k.icon} size={21} color={k.fg} fill />
                      </View>
                      <View>
                        <T s={k.val.length > 8 ? 15 : 22} w={800} c={k.fg} numberOfLines={1}>{k.val}</T>
                        <T s={13} w={700} style={{ marginTop: 2 }}>{k.label}</T>
                        <T s={11} c={C.text2} numberOfLines={1}>{k.sub}</T>
                      </View>
                    </View>
                  </View>
                ))}
              </View>

              {/* 2) points + accuracy + speed in one card with tabs */}
              <Glass style={{ padding: 16 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <T s={15} w={800} style={{ flex: 1 }}>{tr('عملکرد و امتیاز')}</T>
                  <T s={11.5} c={C.muted}>{ph.length === hist.length ? tr('همه‌ی آزمون‌ها') : fa(ph.length) + tr(' آزمونِ فیلترشده')}</T>
                </View>
                <Seg items={[['all', tr('کلی')], ['acc', tr('دقت')], ['spd', tr('سرعت')]]} value={pm} onChange={setPm} h={34} style={{ marginTop: 12 }} />
                <View style={{ marginTop: 14 }}>
                  {pm === 'all' ? (
                    <>
                      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                        <T s={34} w={800} lh={1.2} style={{ letterSpacing: -0.5 }}>{nf(pt)}</T>
                        <T s={12.5} c={C.text2}>{tr('امتیاز کل = دقت + سرعت')}</T>
                      </View>
                      <View style={{ marginTop: 12 }}>
                        <Bars h={10} radius={6} parts={[{ w: pt ? (pa / pt) * 100 : 0, c: '#B892DC' }, { w: pt ? (ps / pt) * 100 : 0, c: C.mintBar }]} />
                      </View>
                      <View style={{ gap: 4, marginTop: 10 }}>
                        {(
                          [
                            ['#B892DC', tr('امتیاز دقت'), pa, 'acc'],
                            [C.mintBar, 'امتیاز سرعت', ps, 'spd'],
                          ] as const
                        ).map(([c, l, v, k]) => (
                          <Press key={l} scale={0.99} onPress={() => setPm(k)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}>
                            <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: c }} />
                            <T s={13} c={C.body2} style={{ flex: 1 }}>{l}</T>
                            <T s={14} w={800}>{nf(v)}</T>
                            <T s={11.5} c={C.muted} style={{ width: 40, textAlign: 'left' }}>{pt ? pct((v / pt) * 100) : '—'}</T>
                            <Icon name="chevron_left" size={17} color={C.faint} />
                          </Press>
                        ))}
                      </View>
                    </>
                  ) : null}
                  {pm === 'acc' ? <AccuracyBody c={A.c} w={A.w} b={A.b} pts={pa} /> : null}
                  {pm === 'spd' ? <SpeedBody secPerQ={A.n ? A.t / A.n : 0} stdPerQ={A.n ? stdT / A.n : 0} pts={ps} /> : null}
                </View>
              </Glass>

              {/* 3) answer distribution */}
              <Glass style={{ padding: 16 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <T s={15} w={700}>{tr('توزیع پاسخ‌ها')}</T>
                  <T s={12} c={C.text2}>{fa(A.n)} {tr(' سؤال')}</T>
                </View>
                <View style={{ marginTop: 12 }}>
                  <Bars h={12} radius={6} track="transparent" parts={[{ w: A.n ? (A.c / A.n) * 100 : 0, c: C.mintBar }, { w: A.n ? (A.w / A.n) * 100 : 0, c: C.wrongBar }, { w: A.n ? (A.b / A.n) * 100 : 0, c: C.blankBar }]} />
                </View>
                <View style={{ gap: 8, marginTop: 12 }}>
                  {[
                    [C.mintBar, 'صحیح', A.c, C.mintInk],
                    [C.wrongBar, 'غلط', A.w, '#9A2E48'],
                    [C.blankBar, 'نزده', A.b, C.blankInk],
                  ].map(([c, l, v, fg]) => (
                    <View key={l as string} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c as string }} />
                      <T s={13} c={fg as string} w={600} style={{ flex: 1 }}>{l}</T>
                      <T s={14} w={800}>{fa(v as number)}</T>
                      <T s={11.5} c={C.muted} style={{ width: 40, textAlign: 'left' }}>{A.n ? pct(((v as number) / A.n) * 100) : '—'}</T>
                    </View>
                  ))}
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
                        <T s={12} c={C.text2}>{fa(x.e)} {tr(' آزمون · ')}{fa(x.n)} {tr(' سؤال')}</T>
                      </View>
                      <T s={18} w={800}>{pct(((x.c - x.w / 3) / x.n) * 100)}</T>
                    </View>
                    <View style={{ gap: 12, marginTop: 14 }}>
                      {[
                        ['دقت', pct(acc), acc],
                        ['سرعت', fa(Math.round(sp)) + ' ث/سؤال', Math.max(10, Math.min(100, ((120 - sp) / 90) * 100))],
                      ].map(([l, v, w]) => (
                        <View key={l as string}>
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
                <T s={15} w={700}>{tr('روند درصد')}</T>
                <View style={{ flexDirection: 'row', gap: 14, marginTop: 6 }}>
                  {[[C.lilacDeep, 'با نمره منفی'], ['#E4D3F3', tr('بدون نمره منفی')]].map(([c, l]) => (
                    <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: c }} />
                      <T s={11.5} c={C.text2}>{l}</T>
                    </View>
                  ))}
                </View>
                <T s={11.5} c={C.muted} style={{ marginTop: 4 }}>{tr('روی هر ستون بزن تا ببینی مال کدوم آزمونه.')}</T>
                <View style={{ height: 96, marginTop: 10, justifyContent: 'flex-end' }}>
                  {sel ? (
                    <View style={{ alignSelf: 'stretch', borderRadius: 16, backgroundColor: C.ink, paddingVertical: 10, paddingHorizontal: 14, ...shadow(10, 22, C.ink, 0.25) }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <T s={14} w={800} c="#fff" numberOfLines={1} style={{ flex: 1 }}>{sel.name}</T>
                        <T s={16} w={800} c="#FEC4E0">{pct(sel.neg)}</T>
                      </View>
                      <T s={11.5} c="rgba(255,255,255,.75)" numberOfLines={1} style={{ marginTop: 2 }}>
                        {fmtDT(sel.finishedAt)} · {sel.kind === 'desc' ? tr('تشریحی') : tr('تستی')} · {fa(sel.n)} {tr(' سؤال · ')}{sel.lessons.join('، ')}
                      </T>
                      <Press onPress={() => openReview(sel.id)} style={{ marginTop: 6, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                        <T s={12} w={700} c="#FEC4E0">{tr('مشاهده‌ی آزمون')}</T>
                        <Icon name="chevron_left" size={16} color="#FEC4E0" />
                      </Press>
                    </View>
                  ) : null}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-around', height: 150, marginTop: 14, gap: 8 }}>
                  {trend.map((h) => {
                    const ng = Math.max(0, h.neg);
                    const rw = Math.max(0, h.raw);
                    const on = sel?.id === h.id;
                    return (
                      <Press key={h.id} scale={0.96} onPress={() => setSelId(h.id)} accessibilityLabel={h.name} style={{ flex: 1, maxWidth: 40, height: '100%', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
                        {on ? <View style={{ width: 0, height: 0, borderLeftWidth: 6, borderRightWidth: 6, borderTopWidth: 7, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: C.ink }} /> : null}
                        <T s={10.5} w={on ? 800 : 700} c={on ? C.ink : C.lilacInk}>{fa(Math.abs(Math.round(h.neg))) + (h.neg <= -0.5 ? '−' : '')}</T>
                        <View style={{ width: '100%', height: `${rw * 0.8 + 8}%`, backgroundColor: on ? '#D9C2F0' : '#E4D3F3', borderRadius: 10, justifyContent: 'flex-end', borderWidth: on ? 2 : 0, borderColor: C.ink, overflow: 'hidden' }}>
                          <View style={{ height: `${rw ? (ng / rw) * 100 : 0}%`, backgroundColor: on ? C.pink : C.lilacDeep, borderRadius: 8 }} />
                        </View>
                      </Press>
                    );
                  })}
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-around', gap: 8, marginTop: 6 }}>
                  {trend.map((h) => (
                    <T key={h.id} s={10} c={sel?.id === h.id ? C.ink : C.text2} w={sel?.id === h.id ? 700 : 400} center style={{ flex: 1, maxWidth: 40 }} numberOfLines={1}>{fmtDate(h.finishedAt).split(' ').slice(0, 2).join(' ')}</T>
                  ))}
                </View>
              </Glass>
              <Glass style={{ paddingVertical: 4, paddingHorizontal: 16 }}>
                {[...ph].reverse().map((h) => (
                  <Press key={h.id} onPress={() => openReview(h.id)} scale={0.99} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: 'rgba(42,31,45,.05)' }}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <T s={13.5} w={600} numberOfLines={1}>{h.name}</T>
                      <T s={11.5} c={C.text2}>{fmtDate(h.finishedAt)} {tr(' · دقت ')}{pct(h.c + h.w ? (h.c / (h.c + h.w)) * 100 : 0)} · {fa(Math.round(h.time / h.n))} {tr(' ث/سؤال')}</T>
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

/** Accuracy: big ring of right / (right + wrong) with the three counts listed under it. */
function AccuracyBody({ c, w, b, pts }: { c: number; w: number; b: number; pts: number }) {
  const acc = c + w ? (c / (c + w)) * 100 : 0;
  const R = 34;
  const L = 2 * Math.PI * R;
  const msg = !(c + w) ? 'هنوز به سؤالی جواب ندادی.' : acc >= 80 ? 'دقتت عالیه؛ جواب‌هات بیشتر وقت‌ها درسته.' : acc >= 60 ? 'دقتت خوبه؛ سؤال‌های مطمئن‌نبودی رو نزن تا بالاتر بره.' : 'روی دقت کار کن: سؤالی که مطمئن نیستی رو نزن.';
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name="target" size={20} color={C.lilacDeep} />
        <T s={13} c={C.text2} style={{ flex: 1 }}>{tr('درست از پاسخ‌داده‌ها')}</T>
        <T s={13} w={800} c={C.lilacDeep}>{nf(pts)} {tr(' امتیاز')}</T>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 12 }}>
        <View style={{ width: 84, height: 84, alignItems: 'center', justifyContent: 'center' }}>
          <Svg width={84} height={84} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
            <Circle cx={42} cy={42} r={R} stroke="rgba(42,31,45,.07)" strokeWidth={9} fill="none" />
            {acc > 0 ? <Circle cx={42} cy={42} r={R} stroke="#B892DC" strokeWidth={9} fill="none" strokeLinecap="round" strokeDasharray={`${(L * acc) / 100} ${L}`} /> : null}
          </Svg>
          <T s={19} w={800}>{c + w ? pct(acc) : '—'}</T>
        </View>
        <View style={{ flex: 1, gap: 6 }}>
          {[
            [C.mintBar, 'درست', c],
            [C.wrongBar, 'غلط', w],
            [C.blankBar, 'نزده', b],
          ].map(([col, l, v]) => (
            <View key={l as string} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: col as string }} />
              <T s={12.5} c={C.body2} style={{ flex: 1 }}>{l}</T>
              <T s={13.5} w={800}>{fa(v as number)}</T>
            </View>
          ))}
        </View>
      </View>
      <T s={12} c={C.lilacInk} lh={1.8} style={{ marginTop: 10 }}>{msg}</T>
    </View>
  );
}

/** Speed: your seconds per question on a track against the standard time (½ standard = full speed points). */
function SpeedBody({ secPerQ, stdPerQ, pts }: { secPerQ: number; stdPerQ: number; pts: number }) {
  const has = secPerQ > 0 && stdPerQ > 0;
  const ratio = has ? secPerQ / stdPerQ : 0;
  const pos = Math.max(0, Math.min(1, ratio / 1.5)); // track spans 0 … 1.5 × standard
  const tag = !has ? '—' : ratio <= 0.5 ? 'خیلی سریع' : ratio <= 1 ? 'سریع‌تر از استاندارد' : 'کندتر از استاندارد';
  const tagC = !has ? C.muted : ratio <= 1 ? C.mintDeep : C.warningText;
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name="speed" size={20} color={C.mintDeep} />
        <View style={{ paddingVertical: 3, paddingHorizontal: 9, borderRadius: 9, backgroundColor: 'rgba(187,231,225,.45)' }}>
          <T s={11.5} w={700} c={tagC}>{tag}</T>
        </View>
        <View style={{ flex: 1 }} />
        <T s={13} w={800} c={C.mintDeep}>{nf(pts)} {tr(' امتیاز')}</T>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 10 }}>
        <T s={28} w={800}>{has ? fa(Math.round(secPerQ)) : '—'}</T>
        <T s={12.5} c={C.text2}>{tr('ثانیه برای هر سؤال')}</T>
        <View style={{ flex: 1 }} />
        <T s={12} c={C.text2}>{tr('استاندارد ')}{has ? fa(Math.round(stdPerQ)) : '—'} {tr(' ث')}</T>
      </View>
      <View style={{ marginTop: 14, height: 30, justifyContent: 'center' }}>
        <View style={{ height: 10, borderRadius: 5, flexDirection: 'row', overflow: 'hidden' }}>
          <View style={{ flex: 1, backgroundColor: 'rgba(124,207,194,.9)' }} />
          <View style={{ flex: 1, backgroundColor: 'rgba(124,207,194,.45)' }} />
          <View style={{ flex: 1, backgroundColor: 'rgba(245,196,81,.55)' }} />
        </View>
        {has ? (
          <View style={{ position: 'absolute', right: `${pos * 100}%`, marginRight: -11, width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff', borderWidth: 3, borderColor: C.ink, ...shadow(4, 10, C.ink, 0.2) }} />
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T s={10.5} c={C.muted}>{tr('سریع')}</T>
        <T s={10.5} c={C.muted}>{tr('نصف استاندارد')}</T>
        <T s={10.5} c={C.muted}>{tr('استاندارد')}</T>
        <T s={10.5} c={C.muted}>{tr('کند')}</T>
      </View>
      <T s={12} c={C.mintInk} lh={1.8} style={{ marginTop: 8 }}>{tr('در نصف زمان استاندارد یا کمتر، امتیاز سرعت کامل می‌گیری.')}</T>
    </View>
  );
}

type Metric = 'score' | 'acc' | 'spd';
const valOf = (u: LeaderRow, m: Metric) => (m === 'score' ? u.points.total : m === 'acc' ? u.points.acc : u.points.spd);

function Ava({ u, size, font, i }: { u: LeaderRow; size: number; font: number; i: number }) {
  const url = fileUrl(u.avatarUrl);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: u.me ? C.lilac : AVATAR_BGS[i % 4], overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      {url ? <CroppedPhoto url={url} crop={u.avatarCrop} size={size} /> : <T s={font} w={800}>{u.ini}</T>}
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
  const myI = Math.max(0, lb.findIndex((u) => u.me));
  const myU = lb[myI];
  const ahead = lb[myI - 1];
  const desc = { score: 'امتیاز کل = امتیاز دقت + امتیاز سرعت.', acc: 'امتیاز دقت از پاسخ‌های درستت میاد؛ هر درس امتیاز خودش رو داره.', spd: 'امتیاز سرعت یعنی چقدر زودتر از زمان استاندارد آزمون رو تموم کردی.' }[m];
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 6, paddingHorizontal: 20, paddingBottom: 190 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
          <View>
            <T s={27} w={800} style={{ letterSpacing: -0.3 }}>{tr('گروه رقابتی')}</T>
            <T s={13} c={C.text2} style={{ marginTop: 2 }}>{data.group.name} · {fa(data.group.size)} {tr(' عضو')}</T>
          </View>
          <Press onPress={() => set({ sheet: 'compInfo' })} scale={0.96} style={{ height: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: C.glassBorder, backgroundColor: 'rgba(255,255,255,.86)', flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 }}>
            <Icon name="help" size={17} color={C.lilacInk} />
            <T s={12.5} w={600} c={C.lilacInk}>{tr('چطور کار می‌کنه؟')}</T>
          </Press>
        </View>
        <View style={{ marginTop: 14, borderRadius: 22, backgroundColor: 'rgba(218,191,234,.38)', paddingVertical: 14, paddingHorizontal: 16, flexDirection: 'row', gap: 12, alignItems: 'center', overflow: 'hidden' }}>
          <View style={{ position: 'absolute', left: -14, bottom: -18, width: 64, height: 64, borderRadius: 18, backgroundColor: 'rgba(255,255,255,.4)', transform: [{ rotate: '20deg' }] }} />
          <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: 'rgba(255,255,255,.75)', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="event" size={22} color={C.lilacDeep} />
          </View>
          <View style={{ flex: 1 }}>
            <T s={14} w={700} c={C.lilacNight}>{data.period.label} · {data.period.from} {tr(' تا ')}{data.period.to}</T>
            <T s={12.5} c={C.lilacInk} style={{ marginTop: 2 }}>{data.period.daysLeft ? fa(data.period.daysLeft) + tr(' روز تا پایان دوره. ') : tr('امروز روز آخر دوره‌ست. ')}{tr('رتبه‌ها هر شب به‌روز می‌شن.')}</T>
          </View>
        </View>
        <Press onPress={() => set({ sheet: 'compHistory' })} scale={0.98} style={{ marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 18, backgroundColor: 'rgba(255,255,255,.86)', borderWidth: 1, borderColor: C.glassBorder }}>
          <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: 'rgba(254,236,200,.85)', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="event_repeat" size={20} color={C.vanillaInk} />
          </View>
          <View style={{ flex: 1 }}>
            <T s={14} w={700}>{tr('تاریخچه‌ی هفته‌ها')}</T>
            <T s={11.5} c={C.text2}>{tr('رتبه‌های هفته‌های قبل گروه')}</T>
          </View>
          <Icon name="chevron_left" size={20} color={C.faint} />
        </Press>
        <Seg items={[['score', tr('امتیاز کل')], ['acc', tr('امتیاز دقت')], ['spd', tr('امتیاز سرعت')]]} value={m} onChange={setM} h={34} style={{ marginTop: 16 }} />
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
                <T s={11.5} c={C.text2}>{fa(u.exams)} {tr(' آزمون · دقت ')}{pct(u.acc)} · {fa(u.secPerQ)} {tr(' ث/سؤال')}</T>
              </View>
              <T s={14} w={800}>{nf(valOf(u, m))}</T>
            </View>
          ))}
        </Glass>
      </ScrollView>
      {myU ? <View style={{ position: 'absolute', left: 16, right: 16, bottom: 100, borderRadius: 22, backgroundColor: 'rgba(42,31,45,.88)', flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16, zIndex: 15, ...shadow(14, 30, C.ink, 0.22) }}>
        <T s={14} w={800} c="#FEC4E0">#{fa(myI + 1)}</T>
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: C.pinkSoft, alignItems: 'center', justifyContent: 'center' }}>
          <T s={14} w={700} c="#fff">{myU.ini}</T>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T s={13.5} w={700} c="#fff">{tr('رتبه‌ی تو')}</T>
          <T s={11.5} c="#D8CAD6">{ahead ? (m === 'score' ? fa(valOf(ahead, m) - valOf(myU, m)) + tr(' امتیاز تا رتبه‌ی ') + fa(myI) : tr('یه پله تا رتبه‌ی ') + fa(myI)) : tr('صدرنشین گروه!')}</T>
        </View>
        <T s={14.5} w={800} c="#fff">{nf(valOf(myU, m))}</T>
      </View> : null}
    </View>
  );
}
