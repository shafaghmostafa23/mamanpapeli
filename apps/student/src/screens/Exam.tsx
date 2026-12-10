// Loading → (prep sheet) → countdown → session → results/celebration → review.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, ScrollView, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, LinearGradient as SvgLG, Stop } from 'react-native-svg';
import {
  C,
  OPTION_LABELS,
  difficultyView,
  dur,
  fa,
  nf,
  pct,
  sourceChip,
  timerText,
  type ExamReview,
} from '@mp/shared';
import { useApp } from '../store';
import { Icon, T, shadow } from '../ui/base';
import { Bars, Deco, Glass, GhostBtn, Header, Marquee, Press, PrimaryBtn } from '../ui/kit';
import { Figure, OptionGrid, OptionText, QuestionMeta, RichBlock, Statements, Stem } from '../ui/Question';
import { Logo } from './Entry';
import { tr } from '../i18n';


function Float({ children, delay, dur: d, rot = 0 }: { children: React.ReactNode; delay: number; dur: number; rot?: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(v, { toValue: 1, duration: d / 2, easing: Easing.inOut(Easing.ease), useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(v, { toValue: 0, duration: d / 2, easing: Easing.inOut(Easing.ease), useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    a.start();
    return () => a.stop();
  }, [v, d, delay]);
  return <Animated.View style={{ position: 'absolute', inset: 0, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -8] }) }, { rotate: rot + 'deg' }] }}>{children}</Animated.View>;
}

export function Loading() {
  const { s, set, tx } = useApp();
  const [step, setStep] = useState(0);
  useEffect(() => {
    let i = 0;
    const id = setInterval(() => {
      i++;
      if (i < 3) setStep(i);
      else {
        clearInterval(id);
        set({ screen: 'home', sheet: 'prep' });
      }
    }, 900);
    return () => clearInterval(id);
  }, [set]);
  void s;
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40, paddingBottom: 70 }}>
      <View style={{ width: 240, height: 240 }}>
        <View style={{ position: 'absolute', top: 10, right: 20, width: 64, height: 64 }}><Float delay={0} dur={2600} rot={14}><View style={{ flex: 1, borderRadius: 18, backgroundColor: '#DABFEA' }} /></Float></View>
        <View style={{ position: 'absolute', bottom: 20, left: 16, width: 48, height: 48 }}><Float delay={400} dur={3000}><View style={{ flex: 1, borderRadius: 24, backgroundColor: '#BBE7E1' }} /></Float></View>
        <View style={{ position: 'absolute', top: 40, left: 24, width: 26, height: 26 }}><Float delay={200} dur={2200} rot={45}><View style={{ flex: 1, borderRadius: 6, backgroundColor: '#FEECC8' }} /></Float></View>
        <View style={{ position: 'absolute', bottom: 34, right: 30, width: 18, height: 18 }}><Float delay={600} dur={2800} rot={45}><View style={{ flex: 1, borderRadius: 5, backgroundColor: '#F566AA', opacity: 0.6 }} /></Float></View>
        <View style={{ position: 'absolute', top: 60, left: 60, ...shadow(20, 44, C.pink, 0.18) }}><Logo kind="loading" /></View>
      </View>
      <T s={17} w={700} center style={{ marginTop: 28, minHeight: 28 }}>{tx('load.' + (step + 1))}</T>
      <View style={{ marginTop: 16, width: 160, height: 4, borderRadius: 4, backgroundColor: 'rgba(42,31,45,.07)', overflow: 'hidden' }}>
        <View style={{ height: '100%', width: `${((step + 1) / 3) * 100}%`, backgroundColor: C.pink, borderRadius: 4 }} />
      </View>
    </View>
  );
}

export function Session() {
  const { s, set, pointsCfg } = useApp();
  const ss = s.session!;
  const { exam, qi } = ss;
  const n = exam.n;
  const q = exam.questions[qi]!;
  const answered = ss.ans.filter((a) => a != null).length;
  const rem = exam.std - ss.elapsed;
  const tt = timerText(rem);
  const strip = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const a = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    a.setValue(0);
    Animated.timing(a, { toValue: 1, duration: 300, useNativeDriver: Platform.OS !== 'web' }).start();
    strip.current?.scrollTo({ x: Math.max(0, qi * 42 - 120), animated: true });
  }, [qi, a]);
  const goQ = (i: number) => {
    if (i < 0 || i >= n || i === qi) return;
    set({ session: { ...ss, qi: i, qTick: ss.qTick + 1 }, sheet: null });
  };
  const practice = exam.mode === 'practice';
  const shown = practice && !!ss.revealed[qi];
  const pick = (i: number) => {
    if (shown) return; // answer locked once the key was shown
    const ans = [...ss.ans];
    ans[qi] = i;
    set({ session: { ...ss, ans } });
  };
  const clear = () => {
    const ans = [...ss.ans];
    ans[qi] = null;
    set({ session: { ...ss, ans } });
  };
  const desc = exam.kind === 'desc';
  const reveal = () => {
    const revealed = [...ss.revealed];
    revealed[qi] = true;
    set({ session: { ...ss, revealed } });
  };
  const sel = ss.ans[qi];
  const diff = difficultyView(q.difficulty, pointsCfg.difficultyWeights);
  const last = qi === n - 1;
  const timer = ss.timerHidden
    ? { bg: 'rgba(255,255,255,.6)', fg: C.muted, icon: 'visibility_off', text: tr('تایمر') }
    : tt.over
      ? { bg: 'rgba(254,236,200,.85)', fg: C.warningText, icon: 'more_time', text: tt.text }
      : { bg: 'rgba(255,255,255,.66)', fg: C.text2, icon: 'schedule', text: tt.text };
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 6, paddingHorizontal: 20, paddingBottom: 8 }}>
        <Press onPress={() => set({ sheet: 'finish' })} accessibilityLabel="پایان آزمون" style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: C.glassBorder, backgroundColor: 'rgba(255,255,255,.86)', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="close" size={21} />
        </Press>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <T s={15} w={700}>{tr('سؤال ')}{fa(qi + 1)} {tr(' از ')}{fa(n)}</T>
          <T s={11.5} c={C.text2}>{fa(answered)} {desc ? tr('تصحیح‌شده') : tr('پاسخ‌داده')} · {fa(n - answered)} {desc ? tr('مونده') : tr('نزده')}</T>
        </View>
        {practice ? (
          <View style={{ height: 36, minWidth: 84, borderRadius: 18, backgroundColor: 'rgba(218,191,234,.45)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 12 }}>
            <Icon name="school" size={17} color={C.lilacDeep} />
            <T s={13} w={700} c={C.lilacInk}>{tr('آموزشی')}</T>
          </View>
        ) : (
        <Press onPress={() => set({ session: { ...ss, timerHidden: !ss.timerHidden } })} style={{ height: 36, minWidth: 84, borderWidth: 1, borderColor: C.glassBorder, borderRadius: 18, backgroundColor: timer.bg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 12 }}>
          <Icon name={timer.icon} size={17} color={timer.fg} />
          <T s={13.5} w={600} c={timer.fg} style={{ writingDirection: 'ltr', fontVariant: ['tabular-nums'] }}>{timer.text}</T>
        </Press>
        )}
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 8, paddingHorizontal: 20, paddingBottom: 16 }}>
        <Animated.View style={{ opacity: a, transform: [{ translateX: a.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] }) }] }}>
          <QuestionMeta q={q} src={sourceChip(q.lesson, q.grade)} diff={diff} />
          <View style={{ marginTop: 12 }}>
            <Stem text={q.text} s={18.5} w={700} />
            <Statements list={q.statements} s={15.5} />
            <Figure url={q.figureUrl} />
          </View>
          {desc ? (
            <DescAnswer
              seconds={q.seconds}
              answer={exam.answerTexts[qi] ?? ''}
              revealed={!!ss.revealed[qi]}
              grade={sel ?? null}
              onReveal={reveal}
              onGrade={pick}
              onClear={clear}
            />
          ) : (
          <OptionGrid cols={1}>
            {q.options.map((o, i) => {
              const on = sel === i;
              const key = exam.keys[qi];
              const isKey = shown && i === key;
              const isWrong = shown && on && i !== key;
              const rv = isKey
                ? { borderColor: C.mintBar, backgroundColor: 'rgba(187,231,225,.55)' }
                : isWrong
                  ? { borderColor: C.wrongBar, backgroundColor: 'rgba(242,160,180,.25)' }
                  : shown
                    ? { opacity: 0.6 }
                    : null;
              return (
                <Press
                  key={i}
                  scale={shown ? 1 : 0.985}
                  onPress={() => pick(i)}
                  style={[{
                    minHeight: 58,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    paddingVertical: 10,
                    paddingHorizontal: 8,
                    borderRadius: 18,
                    borderWidth: on ? 1.5 : 1,
                    borderColor: on ? '#B892DC' : C.glassBorder,
                    backgroundColor: on ? 'rgba(236,224,248,.85)' : 'rgba(255,255,255,.66)',
                    ...(on ? shadow(8, 20, C.lilacDeep, 0.1) : shadow(4, 16, 'rgb(110,60,100)', 0.05)),
                  }, rv ? { ...rv, borderWidth: 1.5 } : null]}
                >
                  <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: on ? C.lilacDeep : 'rgba(42,31,45,.05)', alignItems: 'center', justifyContent: 'center' }}>
                    <T s={13} w={700} c={on ? '#fff' : '#6E5E70'}>{OPTION_LABELS[i]}</T>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <OptionText o={o} s={15.5} />
                  </View>
                  {isKey ? <Icon name="check_circle" size={22} color={C.mintDeep} fill w={400} /> : isWrong ? <Icon name="cancel" size={22} color={C.errText} fill w={400} /> : on ? <Icon name="check_circle" size={22} color={C.lilacDeep} fill w={400} /> : null}
                </Press>
              );
            })}
          </OptionGrid>
          )}
          {shown && !desc ? (
            <View style={{ marginTop: 14, gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 16, backgroundColor: sel == null ? C.blankBg : sel === exam.keys[qi] ? 'rgba(187,231,225,.5)' : 'rgba(242,160,180,.22)' }}>
                <Icon name={sel == null ? 'remove' : sel === exam.keys[qi] ? 'check_circle' : 'cancel'} size={20} color={sel == null ? C.blankInk : sel === exam.keys[qi] ? C.mintDeep : C.errText} />
                <T s={13.5} w={700} c={sel == null ? C.blankInk : sel === exam.keys[qi] ? C.mintInk : '#9A2E48'} style={{ flex: 1 }}>
                  {sel == null ? tr('جواب ندادی · پاسخ درست گزینه‌ی ') + OPTION_LABELS[exam.keys[qi] ?? 0] : sel === exam.keys[qi] ? tr('آفرین! درست جواب دادی.') : tr('پاسخ درست گزینه‌ی ') + OPTION_LABELS[exam.keys[qi] ?? 0] + tr(' بود.')}
                </T>
              </View>
              {exam.explanations[qi] ? (
                <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 16, backgroundColor: 'rgba(218,191,234,.3)' }}>
                  <Icon name="lightbulb" size={19} color={C.lilacDeep} />
                  <View style={{ flex: 1 }}>
                    <T s={12.5} w={700} c={C.lilacInk}>{tr('توضیح')}</T>
                    <View style={{ marginTop: 2 }}><RichBlock text={exam.explanations[qi]!} s={14} /></View>
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}
          {sel != null && !desc && !shown ? (
            <Press onPress={clear} style={{ marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, alignSelf: 'flex-start' }}>
              <Icon name="undo" size={17} color={C.text2} />
              <T s={13} w={500} c={C.text2}>{tr('پاک کردن پاسخ')}</T>
            </Press>
          ) : null}
        </Animated.View>
      </ScrollView>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 8, paddingHorizontal: 20 }}>
        <View style={{ flex: 1, minWidth: 0, borderRadius: 24, backgroundColor: 'rgba(255,255,255,.86)', ...shadow(6, 18, 'rgb(110,60,100)', 0.06) }}>
          <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 6, gap: 6 }}>
            {exam.questions.map((_, i) => {
              const cur = i === qi;
              const done = ss.ans[i] != null;
              return (
                <Press key={i} onPress={() => goQ(i)} scale={0.94} style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: cur ? C.pink : done ? C.lilac : '#fff', ...(cur ? shadow(6, 14, C.pink, 0.3) : done ? {} : { borderWidth: 1, borderColor: 'rgba(42,31,45,.08)' }) }}>
                  <T s={13} w={700} c={cur ? '#fff' : done ? C.lilacNight : C.text2}>{fa(i + 1)}</T>
                </Press>
              );
            })}
          </ScrollView>
        </View>
        <Press onPress={() => set({ sheet: 'nav' })} accessibilityLabel="همه‌ی سؤال‌ها" style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,.86)', alignItems: 'center', justifyContent: 'center', ...shadow(6, 18, 'rgb(110,60,100)', 0.06) }}>
          <Icon name="grid_view" size={20} />
        </Press>
      </View>
      <View style={{ flexDirection: 'row', gap: 10, paddingTop: 10, paddingHorizontal: 20, paddingBottom: 38 }}>
        <Press onPress={() => goQ(qi - 1)} style={{ width: 54, height: 54, borderRadius: 27, borderWidth: 1, borderColor: C.glassBorder, backgroundColor: 'rgba(255,255,255,.86)', alignItems: 'center', justifyContent: 'center', opacity: qi === 0 ? 0.35 : 1, ...shadow(6, 18, 'rgb(110,60,100)', 0.06) }}>
          <Icon name="arrow_forward" size={22} />
        </Press>
        {practice && !shown ? (
          <PrimaryBtn label={tr('مشاهده‌ی پاسخ')} iconLeft="visibility" bg={C.lilacDeep} size={15} onPress={reveal} style={{ flex: 1, ...shadow(10, 22, C.lilacDeep, 0.2) }} />
        ) : (
          <PrimaryBtn label={last ? tr('پایان آزمون') : tr('سؤال بعد')} icon={last ? 'flag' : 'arrow_back'} bg={last ? C.ink : C.pink} size={15} onPress={() => (last ? set({ sheet: 'finish' }) : goQ(qi + 1))} style={{ flex: 1, ...shadow(10, 22, C.ink, 0.12) }} />
        )}
      </View>
    </View>
  );
}

/** Conic ring: pink → lilac up to the score, track after it. */
function ScoreRing({ p, children }: { p: number; children: React.ReactNode }) {
  const R = 70;
  const L = 2 * Math.PI * R;
  return (
    <View style={{ width: 150, height: 150, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={150} height={150} style={{ position: 'absolute', transform: [{ rotate: '90deg' }] }}>
        <Defs>
          <SvgLG id="ring" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#F566AA" />
            <Stop offset="1" stopColor="#B892DC" />
          </SvgLG>
        </Defs>
        <Circle cx={75} cy={75} r={R} stroke="rgba(42,31,45,.06)" strokeWidth={10} fill="none" />
        {p > 0 ? <Circle cx={75} cy={75} r={R} stroke="url(#ring)" strokeWidth={10} fill="none" strokeDasharray={`${(L * Math.min(100, p)) / 100} ${L}`} /> : null}
      </Svg>
      <View style={{ width: 130, height: 130, borderRadius: 65, backgroundColor: '#FFFBFD', alignItems: 'center', justifyContent: 'center' }}>{children}</View>
    </View>
  );
}

export function Results() {
  const { s, set, go, openReview } = useApp();
  const R = s.result!;
  const e = R.exam;
  const desc = e.kind === 'desc';
  const stat = (l: string, v: string, dot: string, last?: boolean) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 16, borderBottomWidth: last ? 0 : 1, borderBottomColor: 'rgba(42,31,45,.05)' }}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: dot }} />
      <T s={14} w={600} style={{ flex: 1 }}>{l}</T>
      <T s={18} w={800}>{v}</T>
    </View>
  );
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 8, paddingHorizontal: 20, paddingBottom: 20, gap: 12 }}>
        <View style={{ alignItems: 'center', paddingVertical: 4 }}>
          <T s={12.5} w={600} c={C.text2}>{tr('کارنامه')}</T>
          <T s={21} w={800} center style={{ marginTop: 2 }}>{e.name}</T>
          {e.mode === 'practice' ? (
            <View style={{ marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 3, paddingHorizontal: 10, borderRadius: 10, backgroundColor: 'rgba(218,191,234,.45)' }}>
              <Icon name="school" size={15} color={C.lilacDeep} />
              <T s={12} w={700} c={C.lilacInk}>{tr('آموزشی · بدون امتیاز سرعت')}</T>
            </View>
          ) : null}
        </View>
        <Press onPress={() => set({ sheet: 'ptsInfo' })} scale={0.98} style={{ borderRadius: 22, overflow: 'hidden', paddingVertical: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, ...shadow(10, 24, C.pink, 0.22) }}>
          <LinearGradient colors={['#F566AA', '#C23174']} start={{ x: 1, y: 0 }} end={{ x: 0, y: 1 }} style={{ position: 'absolute', inset: 0 }} />
          <View style={{ width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,.2)' }}>
            <Icon name="stars" size={26} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <T s={12} c="rgba(255,255,255,.85)">{tr('امتیاز این آزمون')}</T>
            <T s={24} w={800} c="#fff" lh={1.3}>{nf(e.points.total)}+</T>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <T s={11.5} c="rgba(255,255,255,.85)" lh={1.8}>{tr('دقت ')}{nf(e.points.acc)}{tr('+ · سرعت ')}{nf(e.points.spd)}+</T>
            <T s={11.5} c="rgba(255,255,255,.85)" lh={1.8}>{tr('امتیاز کل ')}<T s={11.5} w={700} c="#fff">{nf(s.me?.points.total ?? 0)}</T></T>
          </View>
          <Icon name="info" size={20} color="rgba(255,255,255,.85)" />
        </Press>
        <Glass strong radius={28} style={{ paddingVertical: 22, paddingHorizontal: 18, alignItems: 'center' }}>
          <ScoreRing p={Math.max(0, e.neg)}>
            <T s={30} w={800} lh={1.15}>{pct(e.neg)}</T>
            <T s={11.5} c={C.text2}>{desc ? tr('درصد') : tr('با نمره منفی')}</T>
          </ScoreRing>
          <View style={{ gap: 8, marginTop: 16, alignSelf: 'stretch' }}>
            {desc ? null : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 14, backgroundColor: 'rgba(194,49,116,.06)', paddingVertical: 10, paddingHorizontal: 14 }}>
                <Icon name="percent" size={18} color={C.pink} />
                <T s={13} c={C.body2} style={{ flex: 1 }}>{tr('بدون نمره منفی')}</T>
                <T s={16} w={800}>{pct(e.raw)}</T>
              </View>
            )}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 14, backgroundColor: 'rgba(194,49,116,.06)', paddingVertical: 10, paddingHorizontal: 14 }}>
              <Icon name="schedule" size={18} color={C.pink} />
              <T s={13} c={C.body2} style={{ flex: 1 }}>{tr('زمان صرف‌شده')}</T>
              <T s={15} w={800}>{dur(e.time)}</T>
            </View>
          </View>
          <T s={11.5} c={C.text2} style={{ marginTop: 10 }}>{desc ? tr('آزمون تشریحی نمره‌ی منفی نداره؛ درصد = سؤال‌های درست حل‌شده.') : tr('هر ۳ پاسخ غلط، ۱ پاسخ صحیح رو حذف می‌کنه.')}</T>
        </Glass>
        <Glass style={{ overflow: 'hidden' }}>
          {stat(desc ? 'درست حل‌شده' : 'صحیح', fa(e.c), C.mintBar)}
          {stat('غلط', fa(e.w), C.wrongBar)}
          {stat(desc ? 'بی‌جواب' : 'نزده', fa(e.b), C.blankBar, true)}
        </Glass>
        <View style={{ borderRadius: 22, padding: 16, flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: 'rgba(254,196,224,.32)', borderWidth: 1, borderColor: 'rgba(194,49,116,.1)' }}>
          <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={R.message.i} size={26} color={C.pink} />
          </View>
          <View style={{ flex: 1 }}>
            <T s={15} w={800} c={C.pinkDark}>{R.message.t}</T>
            <T s={13} c={C.body2} lh={1.85} style={{ marginTop: 2 }}>{R.message.b}</T>
          </View>
        </View>
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 10, paddingTop: 10, paddingHorizontal: 20, paddingBottom: 40 }}>
        <GhostBtn label={tr('بازگشت به خانه')} onPress={() => go('home')} style={{ flex: 1 }} />
        <PrimaryBtn label={tr('مرور پاسخ‌ها')} iconLeft="fact_check" h={52} size={14.5} onPress={() => openReview(e.id)} style={{ flex: 1, paddingHorizontal: 10 }} />
      </View>
    </View>
  );
}

const ST = {
  correct: { l: tr('درست'), i: 'check', bg: 'rgba(187,231,225,.6)', fg: C.mintInk },
  wrong: { l: tr('غلط'), i: 'close', bg: 'rgba(242,160,180,.28)', fg: '#9A2E48' },
  blank: { l: tr('نزده'), i: 'remove', bg: C.blankBg, fg: C.blankInk },
} as const;
type St = keyof typeof ST;

export function Review() {
  const { s, go, pointsCfg } = useApp();
  const X = s.review as ExamReview;
  const desc = X.kind === 'desc';
  const [f, setF] = useState<'all' | St>('all');
  const stOf = (i: number): St => (X.items[i]!.user == null ? 'blank' : X.items[i]!.user === X.items[i]!.answer ? 'correct' : 'wrong');
  const cnt = useMemo(() => {
    const c = { all: X.n, correct: 0, wrong: 0, blank: 0 };
    X.items.forEach((_, i) => c[stOf(i)]++);
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [X]);
  const items = X.items.map((it, i) => ({ it, i, st: stOf(i) })).filter((x) => f === 'all' || x.st === f);
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <Header title={X.name} sub={[X.lessons.join('، '), X.chapter, X.gradeLabel].filter(Boolean).join(' · ')} onBack={() => go(s.reviewReturn === 'results' ? 'exams' : s.reviewReturn)} />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 4, paddingHorizontal: 20, paddingBottom: 40, gap: 12 }} stickyHeaderIndices={[1]}>
        <Glass style={{ padding: 16 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(desc
              ? [
                  [pct(X.neg), 'درصد', 20],
                  [dur(X.time), 'زمان', 15],
                ]
              : [
                  [pct(X.neg), 'با نمره منفی', 20],
                  [pct(X.raw), 'بدون نمره منفی', 20],
                  [dur(X.time), 'زمان', 15],
                ]
            ).map(([v, l, sz]) => (
              <View key={l as string} style={{ flex: 1, alignItems: 'center' }}>
                <T s={sz as number} w={800} center style={{ marginTop: sz === 15 ? 3 : 0 }}>{v}</T>
                <T s={11} c={C.text2} center style={{ marginTop: sz === 15 ? 3 : 0 }}>{l}</T>
              </View>
            ))}
          </View>
          <View style={{ marginTop: 14 }}>
            <Bars parts={[{ w: (X.c / X.n) * 100, c: C.mintBar }, { w: (X.w / X.n) * 100, c: C.wrongBar }, { w: (X.b / X.n) * 100, c: C.blankBar }]} />
          </View>
        </Glass>
        <View style={{ flexDirection: 'row', backgroundColor: 'rgba(250,240,246,.92)', borderRadius: 14, padding: 3 }}>
          {(['all', 'wrong', 'blank', 'correct'] as const).map((k) => {
            const on = f === k;
            return (
              <Press key={k} scale={1} onPress={() => setF(k)} style={{ flex: 1, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? '#fff' : 'transparent', ...(on ? shadow(2, 10, C.pink, 0.16) : {}) }}>
                <T s={12.5} w={600} c={on ? C.pinkDark : C.text2}>{(k === 'all' ? tr('همه') : ST[k].l) + ' ' + fa(cnt[k])}</T>
              </Press>
            );
          })}
        </View>
        {items.map(({ it, i, st }) => {
          const S = ST[st];
          const q = it.question;
          const L = OPTION_LABELS;
          const foot = desc
            ? st === 'blank'
              ? 'این سؤال رو تصحیح نکردی.'
              : st === 'correct'
                ? 'خودت زدی که درست حل کردی.'
                : 'خودت زدی که غلط حل کردی؛ پاسخ رو یه بار دیگه مرور کن.'
            : st === 'blank'
              ? 'این سؤال رو نزدی · پاسخ درست: گزینه‌ی ' + L[it.answer] + ' (نمره‌ی منفی نداشت)'
              : st === 'correct'
                ? 'آفرین! گزینه‌ی ' + L[it.answer] + ' رو درست انتخاب کردی.'
                : 'پاسخ تو: گزینه‌ی ' + L[it.user!] + ' · پاسخ درست: گزینه‌ی ' + L[it.answer] + ' (یک‌سوم نمره کم شد)';
          return (
            <Glass key={q.id + '-' + i} style={{ padding: 16, gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(42,31,45,.06)', alignItems: 'center', justifyContent: 'center' }}>
                  <T s={12.5} w={700}>{fa(i + 1)}</T>
                </View>
                <Marquee s={12} c={C.text2} style={{ flex: 1 }}>{q.topic || q.chapter || q.lesson}</Marquee>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 26, paddingHorizontal: 10, borderRadius: 13, backgroundColor: S.bg }}>
                  <Icon name={S.i} size={15} color={S.fg} w={500} />
                  <T s={12} w={700} c={S.fg}>{S.l}</T>
                </View>
              </View>
              <View>
                <View style={{ alignSelf: 'flex-start', backgroundColor: 'rgba(42,31,45,.05)', paddingVertical: 3, paddingHorizontal: 10, borderRadius: 8, marginBottom: 6 }}>
                  <T s={11.5} w={700} c={C.body2}>{sourceChip(q.lesson, q.grade)}</T>
                </View>
                <Stem text={q.text} s={15.5} w={600} />
                <Statements list={q.statements} s={12.5} />
                <Figure url={q.figureUrl} />
              </View>
              {desc ? (
                <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, backgroundColor: 'rgba(187,231,225,.35)' }}>
                  <Icon name="lightbulb" size={18} color={C.mintDeep} />
                  <View style={{ flex: 1 }}>
                    <T s={12} w={700} c={C.mintInk}>{tr('پاسخ')}</T>
                    <View style={{ marginTop: 2 }}><RichBlock text={it.answerText || '—'} s={13.5} /></View>
                  </View>
                </View>
              ) : null}
              {/* options always stacked so long answers load fully */}
              <View style={{ gap: 7, display: desc ? 'none' : 'flex' }}>
                {q.options.map((o, j) => {
                  const isC = j === it.answer;
                  const isU = j === it.user;
                  const v = isC
                    ? { bg: 'rgba(187,231,225,.42)', ring: C.mintBar, cbg: C.mintDeep, cfg: '#fff', tag: isU ? tr('پاسخ تو · درست') : tr('پاسخ درست'), tfg: C.mintInk, icon: 'check_circle' }
                    : isU
                      ? { bg: 'rgba(242,160,180,.2)', ring: C.wrongBar, cbg: C.errText, cfg: '#fff', tag: tr('پاسخ تو'), tfg: '#9A2E48', icon: 'cancel' }
                      : { bg: 'rgba(42,31,45,.03)', ring: null, cbg: 'rgba(42,31,45,.06)', cfg: C.text2, tag: null, tfg: '', icon: null };
                  return (
                    <View key={j} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 14, backgroundColor: v.bg, borderWidth: v.ring ? 1.5 : 0, borderColor: v.ring ?? 'transparent' }}>
                      <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: v.cbg, alignItems: 'center', justifyContent: 'center' }}>
                        <T s={12} w={700} c={v.cfg}>{L[j]}</T>
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <OptionText o={o} s={14} w={400} lh={1.8} />
                      </View>
                      {v.tag ? <T s={11} w={700} c={v.tfg} numberOfLines={1} style={{ maxWidth: '38%' }}>{v.tag}</T> : null}
                      {v.icon ? <Icon name={v.icon} size={19} color={v.tfg} fill w={400} /> : null}
                    </View>
                  );
                })}
              </View>
              <View style={{ paddingTop: 10, borderTopWidth: 1, borderTopColor: 'rgba(42,31,45,.06)' }}>
                <T s={12.5} c={C.body2}>{foot}</T>
              </View>
              {it.explanation ? (
                <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, backgroundColor: 'rgba(218,191,234,.25)' }}>
                  <Icon name="lightbulb" size={18} color={C.lilacDeep} />
                  <View style={{ flex: 1 }}>
                    <T s={12} w={700} c={C.lilacInk}>{tr('پاسخ تشریحی')}</T>
                    <View style={{ marginTop: 2 }}><RichBlock text={it.explanation} s={13} lh={1.9} /></View>
                  </View>
                </View>
              ) : null}
            </Glass>
          );
        })}
        {!items.length ? (
          <View style={{ alignItems: 'center', paddingVertical: 40, paddingHorizontal: 20 }}>
            <Icon name="done_all" size={40} color={C.mintBar} />
            <T s={13.5} c={C.text2} center lh={1.9}>{tr('سؤالی توی این دسته نیست.')}</T>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}
/** Descriptive question: solve on paper → open the model answer → grade yourself. */
function DescAnswer({ seconds, answer, revealed, grade, onReveal, onGrade, onClear }: { seconds: number | null; answer: string; revealed: boolean; grade: number | null; onReveal: () => void; onGrade: (v: number) => void; onClear: () => void }) {
  const mins = seconds ? Math.max(1, Math.round(seconds / 60)) : null;
  if (!revealed)
    return (
      <View style={{ marginTop: 18, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 18, backgroundColor: 'rgba(255,255,255,.7)', borderWidth: 1, borderColor: C.glassBorder }}>
          <Icon name="draw" size={22} color={C.lilacDeep} />
          <T s={13.5} c={C.body2} lh={1.9} style={{ flex: 1 }}>{tr('این سؤال رو روی کاغذ حل کن')}{mins ? tr('؛ زمان پیشنهادی حدود ') + fa(mins) + tr(' دقیقه‌ست') : ''}{tr('. بعد پاسخ رو ببین و خودت تصحیح کن.')}</T>
        </View>
        <Press onPress={onReveal} style={{ height: 54, borderRadius: 27, backgroundColor: C.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <Icon name="visibility" size={20} color="#fff" />
          <T s={15} w={700} c="#fff">{tr('نمایش پاسخ')}</T>
        </Press>
      </View>
    );
  const btn = (v: 1 | 0, label: string, icon: string, bg: string, on: string, fg: string) => {
    const sel = grade === v;
    return (
      <Press onPress={() => onGrade(v)} scale={0.97} style={{ flex: 1, minHeight: 58, borderRadius: 18, alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: sel ? on : bg, borderWidth: sel ? 0 : 1, borderColor: 'rgba(42,31,45,.06)', ...(sel ? shadow(8, 18, on, 0.3) : {}) }}>
        <Icon name={icon} size={22} color={sel ? '#fff' : fg} fill={sel} />
        <T s={14} w={700} c={sel ? '#fff' : fg}>{label}</T>
      </Press>
    );
  };
  return (
    <View style={{ marginTop: 18, gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 8, padding: 14, borderRadius: 18, backgroundColor: 'rgba(187,231,225,.45)' }}>
        <Icon name="lightbulb" size={20} color={C.mintDeep} />
        <View style={{ flex: 1 }}>
          <T s={12.5} w={700} c={C.mintInk}>{tr('پاسخ')}</T>
          <View style={{ marginTop: 2 }}><RichBlock text={answer || '—'} s={15} lh={2} /></View>
        </View>
      </View>
      <T s={13.5} w={700} c={C.body2}>{tr('جوابت رو با پاسخ مقایسه کن. درست حل کردی؟')}</T>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {btn(1, 'درست حل کردم', 'thumb_up', 'rgba(187,231,225,.4)', C.mintDeep, C.mintInk)}
        {btn(0, 'غلط حل کردم', 'thumb_down', 'rgba(242,160,180,.22)', C.errText, '#9A2E48')}
      </View>
      {grade != null ? (
        <Press onPress={onClear} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, alignSelf: 'flex-start' }}>
          <Icon name="undo" size={17} color={C.text2} />
          <T s={13} w={500} c={C.text2}>{tr('پاک کردن تصحیح')}</T>
        </Press>
      ) : null}
    </View>
  );
}
export { Deco };
