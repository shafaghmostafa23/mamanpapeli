// All the smaller bottom sheets + overlays (countdown, celebration, toast) + tab bar.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Linking, Platform, Pressable, ScrollView, View } from 'react-native';
import { SoftBlur as BlurView } from '../ui/kit';
import {
  C,
  COMBO_GRADE,
  MEDALS,
  MONTHS,
  OPTION_LABELS,
  TAB_HUES,
  dur,
  fa,
  fmtDT,
  jMonthDays,
  jText,
  lessonColor,
  nf,
  pct,
  speedFactor,
  type CompHistoryResponse,
  type JDate,
} from '@mp/shared';
import { useApp, type DateFilter, type Screen } from '../store';
import { api } from '../api';
import { Icon, T, Tile3D, shadow } from '../ui/base';
import { Chip, CloseBtn, GhostBtn, Press, PrimaryBtn, Sheet, SheetTitle } from '../ui/kit';
import { DATE_RANGES, customRangeError, emptyFilter, passFilter } from '../filters';
import { Logo } from '../screens/Entry';
import { tr } from '../i18n';
import { APK_URL, canPrompt, installKind, onInstallChange, promptInstall } from '../install';

export function Backdrop({ onPress }: { onPress: () => void }) {
  const o = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(o, { toValue: 1, duration: 250, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [o]);
  return (
    <Animated.View style={{ position: 'absolute', inset: 0, zIndex: 40, opacity: o }}>
      <BlurView intensity={8} tint="dark" style={{ position: 'absolute', inset: 0 }} />
      <Pressable onPress={onPress} style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(42,31,45,.22)' }} />
    </Animated.View>
  );
}

// ---------- prep («آزمونت آماده‌ست!») + countdown ----------
export function Prep() {
  const { s, set, startSession, tx } = useApp();
  const ex = s.pendingExam!;
  const start = () => {
    set({ sheet: null, countdown: 3 });
    let c = 3;
    const id = setInterval(() => {
      c--;
      if (c <= 0) {
        clearInterval(id);
        startSession(ex);
      } else set({ countdown: c });
    }, 850);
  };
  const chips = [ex.chapter ?? 'همه‌ی فصل‌ها', ex.topic].filter(Boolean) as string[];
  const tile = (icon: string, bg: string, fg: string, v: string, l: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, backgroundColor: bg, paddingVertical: 10, paddingHorizontal: 14 }}>
      <Icon name={icon} size={20} color={fg} />
      <T s={13.5} w={600} c={fg} style={{ flex: 1 }}>{l}</T>
      <T s={16} w={800}>{v}</T>
    </View>
  );
  return (
    <Sheet pad={[8, 22, 38]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={shadow(6, 16, C.pink, 0.18)}><Logo kind="prep" /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T s={13} w={700} c={C.pink}>{tx('prep.kicker')}{ex.kind === 'desc' ? tr(' · تشریحی') : ex.mode === 'practice' ? tr(' · آموزشی') : ''}</T>
          <T s={21} w={800} numberOfLines={1} style={{ letterSpacing: -0.3 }}>{ex.name}</T>
        </View>
        <CloseBtn onPress={() => set({ sheet: null })} />
      </View>
      <T s={13} c={C.text2} lh={1.8} style={{ marginTop: 10 }}>{ex.gradeLabel} · {ex.lessons.join('، ')}{ex.goal ? tr(' · هدف: ') + ex.goal : ''}</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        {chips.map((c) => (
          <View key={c} style={{ backgroundColor: 'rgba(194,49,116,.09)', paddingVertical: 4, paddingHorizontal: 10, borderRadius: 8 }}>
            <T s={12} w={600} c={C.pinkDark}>{c}</T>
          </View>
        ))}
      </View>
      <View style={{ gap: 6, marginTop: 16 }}>
        {tile('format_list_numbered', 'rgba(218,191,234,.38)', '#4A3570', fa(ex.n), 'سؤال')}
        {ex.mode === 'practice' ? (
          tile('school', 'rgba(218,191,234,.38)', '#4A3570', 'بدون تایمر', 'آموزشی')
        ) : (
          <>
            {tile('schedule', 'rgba(187,231,225,.5)', C.mintInk, fa(Math.round(ex.std / 60)) + ' دقیقه', 'زمان استاندارد')}
            {tile('timer', 'rgba(254,236,200,.8)', '#7A520D', ex.min ? fa(Math.round(ex.min / 60)) + ' دقیقه' : 'ندارد', 'حداقل زمان')}
          </>
        )}
      </View>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginTop: 14 }}>
        <Icon name="info" size={18} color={C.text2} />
        <T s={12.5} c={C.body2} lh={1.9} style={{ flex: 1 }}>{ex.kind === 'desc' ? tx('prep.noteDesc') : ex.mode === 'practice' ? tx('prep.notePractice') : tx('prep.note', { sec: Math.round(ex.std / ex.n) })}</T>
      </View>
      <PrimaryBtn label={tx('prep.cta')} iconLeft="play_arrow" h={56} size={16.5} onPress={start} style={{ marginTop: 18, ...shadow(12, 28, C.pink, 0.3) }} />
    </Sheet>
  );
}

export function Countdown({ n }: { n: number }) {
  const { tx } = useApp();
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    a.setValue(0);
    Animated.timing(a, { toValue: 1, duration: 500, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: Platform.OS !== 'web' }).start();
  }, [n, a]);
  return (
    <View style={{ position: 'absolute', inset: 0, zIndex: 65, alignItems: 'center', justifyContent: 'center' }}>
      <BlurView intensity={50} tint="light" style={{ position: 'absolute', inset: 0 }} />
      <View style={{ position: 'absolute', inset: 0, backgroundColor: Platform.OS === 'web' ? 'rgba(255,249,252,.95)' : 'rgba(255,249,252,.82)' }} />
      <View style={{ width: 180, height: 180, borderRadius: 90, backgroundColor: 'rgba(255,255,255,.9)', alignItems: 'center', justifyContent: 'center', ...shadow(20, 50, C.pink, 0.16) }}>
        <Animated.View style={{ opacity: a, transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [1.6, 1] }) }] }}>
          <T s={96} w={800} c={C.pink} lh={1.1}>{fa(n)}</T>
        </Animated.View>
      </View>
      <T s={16} w={600} c={C.body2} style={{ marginTop: 22 }}>{tx('countdown.text')}</T>
    </View>
  );
}

// ---------- session sheets ----------
export function NavSheet() {
  const { s, set } = useApp();
  const ss = s.session!;
  const answered = ss.ans.filter((x) => x != null).length;
  return (
    <Sheet pad={[8, 20, 38]} bg="rgba(255,251,253,.94)">
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <T s={18} w={800}>{tr('همه‌ی سؤال‌ها')}</T>
        <T s={12} c={C.text2}>{fa(answered)} {tr(' پاسخ‌داده · ')}{fa(ss.exam.n - answered)} {tr(' نزده')}</T>
      </View>
      <View style={{ flexDirection: 'row', gap: 14, marginTop: 10 }}>
        {[[C.ink, 'فعلی'], [C.lilac, 'پاسخ‌داده'], ['#fff', tr('نزده')]].map(([c, l]) => (
          <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: c, borderWidth: c === '#fff' ? 1 : 0, borderColor: 'rgba(42,31,45,.15)' }} />
            <T s={11.5} c="#6E5E70">{l}</T>
          </View>
        ))}
      </View>
      <ScrollView style={{ maxHeight: 280, marginTop: 16 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, padding: 2 }}>
        {ss.exam.questions.map((_, i) => {
          const cur = i === ss.qi;
          const done = ss.ans[i] != null;
          return (
            <Press key={i} scale={0.94} onPress={() => set({ session: { ...ss, qi: i, qTick: ss.qTick + 1 }, sheet: null })} style={{ width: '17.5%', height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: cur ? C.pink : done ? C.lilac : '#fff', ...(cur ? shadow(6, 14, C.pink, 0.3) : done ? {} : { borderWidth: 1, borderColor: 'rgba(42,31,45,.08)' }) }}>
              <T s={15} w={700} c={cur ? '#fff' : done ? C.lilacNight : C.text2}>{fa(i + 1)}</T>
            </Press>
          );
        })}
      </ScrollView>
      <PrimaryBtn label={tr('پایان آزمون')} h={52} size={15} bg={C.ink} onPress={() => set({ sheet: 'finish' })} style={{ marginTop: 18 }} />
    </Sheet>
  );
}

export function FinishSheet() {
  const { s, set, finish, tx } = useApp();
  const ss = s.session!;
  const blanks = ss.ans.filter((x) => x == null).length;
  const [busy, setBusy] = useState(false);
  return (
    <Sheet pad={[8, 24, 38]} bg="rgba(255,251,253,.94)">
      <T s={20} w={800}>{tx('finish.title')}</T>
      <T s={14} c="#6E5E70" lh={1.9} style={{ marginTop: 6 }}>
        {blanks ? tx('finish.blanks', { n: blanks }) : tx('finish.done')}
      </T>
      {blanks ? (
        <Press onPress={() => set({ session: { ...ss, qi: ss.ans.findIndex((x) => x == null), qTick: ss.qTick + 1 }, sheet: null })} style={{ marginTop: 10, alignSelf: 'flex-start', backgroundColor: 'rgba(254,236,200,.8)', borderRadius: 14, paddingVertical: 8, paddingHorizontal: 12 }}>
          <T s={12.5} w={600} c="#6B4C12">{ss.exam.kind === 'desc' ? tr('برو به اولین سؤال تصحیح‌نشده') : tr('برو به اولین سؤال نزده')}</T>
        </Press>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 20 }}>
        <GhostBtn flat label={tx('finish.back')} onPress={() => set({ sheet: null })} style={{ flex: 1 }} />
        <PrimaryBtn label={tx('finish.cta')} h={52} size={14.5} busy={busy} onPress={async () => (setBusy(true), await finish(), setBusy(false))} style={{ flex: 1 }} />
      </View>
    </Sheet>
  );
}

export function TimeUpSheet() {
  const { s, set, finish, tx } = useApp();
  const ss = s.session!;
  const answered = ss.ans.filter((x) => x != null).length;
  return (
    <Sheet pad={[8, 24, 38]} bg="rgba(255,251,253,.94)">
      <View style={{ alignItems: 'center' }}>
        <View style={{ width: 76, height: 76 }}>
          <View style={{ position: 'absolute', inset: 0, borderRadius: 24, backgroundColor: '#FEECC8', transform: [{ rotate: '10deg' }] }} />
          <View style={{ position: 'absolute', inset: 6, borderRadius: 20, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="hourglass_bottom" size={32} color={C.vanillaInk} />
          </View>
        </View>
        <T s={16.5} w={700} lh={1.9} center style={{ marginTop: 16 }}>{tx('timeup.body')}</T>
        <T s={12.5} c={C.text2} style={{ marginTop: 4 }}>{fa(answered)} {tr(' پاسخ‌داده · ')}{fa(ss.exam.n - answered)} {tr(' نزده')}</T>
      </View>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 20 }}>
        <GhostBtn flat label={tx('finish.back')} onPress={() => set({ sheet: null })} style={{ flex: 1 }} />
        <PrimaryBtn label={tx('finish.cta')} h={52} size={14.5} onPress={finish} style={{ flex: 1 }} />
      </View>
    </Sheet>
  );
}

// ---------- exams list sheets ----------
export function ExLessonsSheet() {
  const { s, openReview } = useApp();
  const X = s.history?.find((x) => x.id === s.exSel);
  if (!X) return null;
  return (
    <Sheet maxH="80%" scroll>
      <T s={18} w={800}>{X.name}</T>
      <T s={12.5} c={C.text2} style={{ marginTop: 2 }}>{X.gradeLabel} · {fa(X.n)} {tr(' سؤال · ')}{fmtDT(X.finishedAt)}</T>
      <View style={{ gap: 8, marginTop: 14 }}>
        {X.perLesson.map((l) => (
          <View key={l.lesson} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 18, backgroundColor: '#fff', ...shadow(4, 14, 'rgb(110,60,100)', 0.05) }}>
            <View style={{ width: 10, height: 36, borderRadius: 5, backgroundColor: lessonColor(l.lesson).bg }} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T s={14.5} w={700}>{l.lesson}</T>
              <T s={12} c={C.text2}>{fa(l.n)} {tr(' سؤال')}</T>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <T s={12} c={C.mintInk}>{tr('درست ')}{fa(l.c)}</T>
              <T s={12} c="#9A2E48">{tr('غلط ')}{fa(l.w)}</T>
              <T s={12} c={C.blankInk}>{tr('نزده ')}{fa(l.b)}</T>
            </View>
          </View>
        ))}
      </View>
      <PrimaryBtn label={tr('مشاهده آزمون')} h={52} size={15} onPress={() => openReview(X.id)} style={{ marginTop: 16 }} />
    </Sheet>
  );
}

export function ExMoreSheet() {
  const { s, set, toast, fail, openReview, startLoading, refreshHistory, refreshMe, withBusy } = useApp();
  const X = s.history?.find((x) => x.id === s.exSel);
  if (!X) return null;
  const acts = [
    { icon: 'visibility', label: tr('مشاهده آزمون'), fg: C.ink, onPress: () => openReview(X.id) },
    {
      icon: 'replay',
      label: tr('آزمون دوباره با همین تنظیمات'),
      fg: C.ink,
      onPress: async () => {
        const ex = await withBusy(tr('داریم آزمونت رو آماده می‌کنیم…'), () => api.retake(X.id));
        if (ex) startLoading(ex);
      },
    },
    {
      icon: 'delete',
      label: tr('حذف از تاریخچه'),
      fg: C.errorText,
      onPress: async () => {
        try {
          await api.deleteExam(X.id);
          set({ sheet: null, history: (s.history ?? []).filter((x) => x.id !== X.id) });
          toast(tr('آزمون حذف شد'));
          void refreshHistory();
          void refreshMe();
        } catch (e) {
          fail(e);
        }
      },
    },
  ];
  return (
    <Sheet maxH="80%">
      <T s={16} w={800} numberOfLines={1} style={{ marginBottom: 10 }}>{X.name}</T>
      <View style={{ backgroundColor: '#fff', borderRadius: 18, overflow: 'hidden', ...shadow(4, 14, 'rgb(110,60,100)', 0.05) }}>
        {acts.map((a) => (
          <Press key={a.label} scale={0.99} onPress={a.onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: 54, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: 'rgba(42,31,45,.06)' }}>
            <Icon name={a.icon} size={22} color={a.fg} w={400} />
            <T s={15} w={600} c={a.fg}>{a.label}</T>
          </Press>
        ))}
      </View>
    </Sheet>
  );
}

// ---------- points explainer ----------
export function PtsInfoSheet() {
  const { s, set, pointsCfg, tx } = useApp();
  const e = s.result!.exam;
  const sf = speedFactor(e.time, e.std);
  const l0 = e.perLesson[0]?.lesson ?? e.lessons[0]!;
  const cfg = pointsCfg.lessons[l0];
  const multi = e.perLesson.length > 1;
  const accF = multi
    ? e.perLesson.map((p) => fa(p.c) + ' × ' + fa(pointsCfg.lessons[p.lesson]?.accPts ?? 20)).join(' + ') + ' × ضریب دشواری ' + fa(e.avgWeight) + ' = ' + nf(e.points.acc)
    : fa(e.c) + ' پاسخ درست × ' + fa(cfg?.accPts ?? 20) + ' امتیاز ' + l0 + ' × ضریب دشواری ' + fa(e.avgWeight) + ' = ' + nf(e.points.acc);
  const spdF = multi
    ? e.perLesson.map((p) => fa(p.c) + ' × ' + fa(pointsCfg.lessons[p.lesson]?.spdPts ?? 10)).join(' + ') + ' × ضریب ' + fa(Math.round(sf * 100)) + '٪ = ' + nf(e.points.spd)
    : fa(e.c) + ' × ' + fa(cfg?.spdPts ?? 10) + ' × ضریب ' + fa(Math.round(sf * 100)) + '٪ = ' + nf(e.points.spd);
  return (
    <Sheet maxH="88%" scroll>
      <SheetTitle title={tx('pts.title')} onClose={() => set({ sheet: null })} />
      <View style={{ gap: 10 }}>
        <View style={{ borderRadius: 20, backgroundColor: 'rgba(218,191,234,.32)', paddingVertical: 14, paddingHorizontal: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="target" size={20} color={C.lilacDeep} />
            <T s={14.5} w={800} c={C.lilacNight} style={{ flex: 1 }}>{tr('امتیاز دقت')}</T>
            <T s={14.5} w={800} c={C.lilacNight}>{nf(e.points.acc)}+</T>
          </View>
          <T s={13} lh={1.9} c={C.body2} style={{ marginTop: 6 }}>{tx('pts.acc')}</T>
          <T s={13} w={700} c={C.lilacNight} style={{ marginTop: 6 }}>{accF}</T>
        </View>
        <View style={{ borderRadius: 20, backgroundColor: 'rgba(187,231,225,.4)', paddingVertical: 14, paddingHorizontal: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="speed" size={20} color={C.mintDeep} />
            <T s={14.5} w={800} c={C.mintInk} style={{ flex: 1 }}>{tr('امتیاز سرعت')}</T>
            <T s={14.5} w={800} c={C.mintInk}>{nf(e.points.spd)}+</T>
          </View>
          <T s={13} lh={1.9} c={C.body2} style={{ marginTop: 6 }}>{tx('pts.spd')}</T>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 }}>
            <T s={12} c="#226A60">{tr('زمان تو ')}{dur(e.time)}</T>
            <T s={12} c="#226A60">{tr('استاندارد ')}{dur(e.std)}</T>
          </View>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(42,31,45,.07)', marginTop: 5, overflow: 'hidden' }}>
            <View style={{ height: '100%', width: `${Math.min(100, (e.time / e.std) * 100)}%`, backgroundColor: C.mintBar, borderRadius: 3 }} />
          </View>
          <T s={13} w={700} c={C.mintInk} style={{ marginTop: 8 }}>{spdF}</T>
        </View>
        <View style={{ borderRadius: 20, backgroundColor: C.ink, paddingVertical: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <T s={14.5} w={800} c="#fff" style={{ flex: 1 }}>{tr('امتیاز این آزمون')}</T>
          <T s={13} c="rgba(255,255,255,.75)">{tr('دقت + سرعت =')}</T>
          <T s={20} w={800} c="#fff">{nf(e.points.total)}</T>
        </View>
        <T s={12} c={C.muted} center lh={1.8}>{tr('امتیاز کل تو جمع امتیاز همه‌ی آزمون‌هاته.')}</T>
      </View>
    </Sheet>
  );
}

export function CompInfoSheet() {
  const { set, tx } = useApp();
  const rules = [
    { t: tr('چه کسانی توی گروهن؟'), b: tr('دانش‌آموزای هم‌مقطع و هم‌رشته که مشاور به این گروه اضافه کرده.'), icon: 'group', bg: 'rgba(218,191,234,.5)', fg: C.lilacDeep },
    { t: tr('دوره‌ی رقابت'), b: tr('هر دوره یک هفته‌ست (شنبه تا جمعه). رتبه‌ها هر شب به‌روز می‌شن و آخر هفته صفر می‌شن.'), icon: 'event_repeat', bg: 'rgba(187,231,225,.55)', fg: C.mintDeep },
    { t: tr('سه معیار رتبه‌بندی'), b: tr('امتیاز کل، دقت و سرعت. بالای جدول می‌تونی بین این سه جابه‌جا شی.'), icon: 'leaderboard', bg: 'rgba(254,236,200,.85)', fg: C.vanillaInk },
    { t: tr('چطور بالا برم؟'), b: tr('آزمون منظم بده، با دقت جواب بده و سؤال مطمئن‌نبودی رو نزن؛ هر ۳ غلط یه درست رو حذف می‌کنه.'), icon: 'rocket_launch', bg: 'rgba(254,196,224,.5)', fg: C.pink },
  ];
  return (
    <Sheet maxH="84%" scroll pad={[8, 22, 36]} bg="rgba(255,251,253,.95)">
      <SheetTitle title={tx('comp.title')} onClose={() => set({ sheet: null })} />
      <View style={{ gap: 12 }}>
        <T s={13.5} c="#6E5E70" lh={1.95}>{tx('comp.intro')}</T>
        {rules.map((c) => (
          <View key={c.t} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start', padding: 14, borderRadius: 18, backgroundColor: '#fff', ...shadow(4, 14, 'rgb(110,60,100)', 0.05) }}>
            <Tile3D size={38} radius={12} icon={c.icon} iconSize={20} bg={c.bg} fg={c.fg} />
            <View style={{ flex: 1 }}>
              <T s={14} w={700}>{c.t}</T>
              <T s={12.5} c="#6E5E70" lh={1.85} style={{ marginTop: 2 }}>{c.b}</T>
            </View>
          </View>
        ))}
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <Icon name="info" size={15} color={C.muted} />
          <T s={11.5} c={C.muted} lh={1.8} style={{ flex: 1 }}>{tr('فرمول دقیق «امتیاز کل» توسط تیم آموزشی تعیین می‌شه و ممکنه در طول ترم تغییر کنه.')}</T>
        </View>
      </View>
    </Sheet>
  );
}

/** Past weeks of the competition group: who took part and in which order. */
export function CompHistorySheet() {
  const { set, fail } = useApp();
  const [data, setData] = useState<CompHistoryResponse | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    api.compHistory(12).then((d) => (setData(d), setOpen(d.weeks[0]?.weeksAgo ?? null))).catch(fail);
  }, [fail]);
  return (
    <Sheet maxH="88%" scroll pad={[8, 20, 36]}>
      <SheetTitle title={tr('تاریخچه‌ی هفته‌ها')} sub={data ? data.group.name + tr(' · رتبه‌های هفته‌های قبل') : undefined} onClose={() => set({ sheet: null })} />
      {!data ? (
        <View style={{ paddingVertical: 40, alignItems: 'center' }}>
          <T s={13} c={C.text2}>{tr('داریم تاریخچه رو میاریم…')}</T>
        </View>
      ) : !data.weeks.length ? (
        <View style={{ paddingVertical: 30, alignItems: 'center', gap: 6 }}>
          <Icon name="event_repeat" size={34} color={C.lilacDeep} />
          <T s={14.5} w={700}>{tr('هنوز هفته‌ی تموم‌شده‌ای نداریم')}</T>
          <T s={12.5} c={C.text2} center lh={1.8}>{tr('آخر هر هفته (جمعه) رتبه‌های گروه اینجا ثبت می‌شه.')}</T>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {data.weeks.map((w) => {
            const isOpen = open === w.weeksAgo;
            const top = w.rows.slice(0, 3);
            return (
              <View key={w.weeksAgo} style={{ borderRadius: 20, backgroundColor: '#fff', overflow: 'hidden', borderWidth: isOpen ? 1.5 : 1, borderColor: isOpen ? 'rgba(194,49,116,.3)' : 'rgba(42,31,45,.06)', ...shadow(4, 14, 'rgb(110,60,100)', 0.05) }}>
                <Press scale={0.99} onPress={() => setOpen(isOpen ? null : w.weeksAgo)} style={{ padding: 14, gap: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <T s={14.5} w={800}>{w.label}</T>
                      <T s={11.5} c={C.text2}>{w.weeksAgo === 1 ? tr('هفته‌ی پیش') : fa(w.weeksAgo) + tr(' هفته پیش')} · {fa(w.rows.length)} {tr(' نفر شرکت کردن')}</T>
                    </View>
                    <View style={{ paddingVertical: 4, paddingHorizontal: 10, borderRadius: 10, backgroundColor: w.myRank ? 'rgba(194,49,116,.1)' : 'rgba(42,31,45,.05)' }}>
                      <T s={12} w={800} c={w.myRank ? C.pinkDark : C.muted}>{w.myRank ? tr('رتبه‌ی تو ') + fa(w.myRank) : tr('شرکت نکردی')}</T>
                    </View>
                    <Icon name={isOpen ? 'expand_less' : 'expand_more'} size={22} color={C.text2} />
                  </View>
                  {!isOpen ? (
                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                      {top.map((u, i) => (
                        <View key={u.studentId} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4, paddingLeft: 10, paddingRight: 4, borderRadius: 14, backgroundColor: u.me ? 'rgba(218,191,234,.45)' : 'rgba(42,31,45,.04)' }}>
                          <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: MEDALS[i], alignItems: 'center', justifyContent: 'center' }}>
                            <T s={10.5} w={800} c="#fff">{fa(i + 1)}</T>
                          </View>
                          <T s={12} w={700}>{u.name.split(' ')[0]}</T>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </Press>
                {isOpen ? (
                  <View style={{ borderTopWidth: 1, borderTopColor: 'rgba(42,31,45,.06)' }}>
                    {w.rows.map((u, i) => (
                      <View key={u.studentId} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 14, backgroundColor: u.me ? 'rgba(218,191,234,.25)' : 'transparent', borderBottomWidth: i === w.rows.length - 1 ? 0 : 1, borderBottomColor: 'rgba(42,31,45,.04)' }}>
                        <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: i < 3 ? MEDALS[i] : 'rgba(42,31,45,.06)', alignItems: 'center', justifyContent: 'center' }}>
                          <T s={11.5} w={800} c={i < 3 ? '#fff' : C.text2}>{fa(i + 1)}</T>
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <T s={13.5} w={u.me ? 800 : 600} numberOfLines={1}>{u.name}{u.me ? tr(' (تو)') : ''}</T>
                          <T s={11} c={C.text2}>{fa(u.exams)} {tr(' آزمون · دقت ')}{pct(u.acc)}</T>
                        </View>
                        <T s={14} w={800}>{nf(u.points.total)}</T>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}
    </Sheet>
  );
}

// ---------- auth sheets ----------
export function ForgotSheet() {
  const { s, set, tx } = useApp();
  const sup = s.config?.support ?? { tg: 'mamanpapli_support', bale: 'mamanpapli' };
  const row = (hue: [number, number], fg: string, icon: string, title: string, id: string, url: string) => (
    <Press onPress={() => void Linking.openURL(url)} scale={0.98} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: '#fff', ...shadow(4, 16, 'rgb(110,60,100)', 0.07) }}>
      <Tile3D size={42} radius={13} icon={icon} iconSize={21} hue={hue} fg={fg} />
      <View style={{ flex: 1 }}>
        <T s={14.5} w={700}>{title}</T>
        <T s={12} c={C.text2} style={{ writingDirection: 'ltr' }}>@{id}</T>
      </View>
      <Icon name="open_in_new" size={18} color={C.text2} />
    </Press>
  );
  return (
    <Sheet pad={[8, 22, 40]}>
      <View style={{ width: 68, height: 68 }}>
        <View style={{ position: 'absolute', inset: 0, borderRadius: 22, backgroundColor: C.mint, transform: [{ rotate: '10deg' }] }} />
        <View style={{ position: 'absolute', inset: 6, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="lock_reset" size={30} color={C.mintDeep} />
        </View>
      </View>
      <T s={20} w={800} style={{ marginTop: 14 }}>{tx('forgot.title')}</T>
      <T s={13.5} c={C.body2} lh={1.95} style={{ marginTop: 4 }}>{tx('forgot.body')}</T>
      <View style={{ gap: 10, marginTop: 18 }}>
        {row([201, 92], '#1E88C7', 'send', 'پیام در تلگرام', sup.tg, 'https://t.me/' + sup.tg)}
        {row([172, 47], C.mintDeep, 'chat', 'پیام در بله', sup.bale, 'https://ble.ir/' + sup.bale)}
      </View>
      <GhostBtn flat label={tr('بازگشت به ورود')} h={50} onPress={() => set({ sheet: null })} style={{ marginTop: 16 }} />
    </Sheet>
  );
}

/** Jalali birth-date picker: three scrollable columns (day / month / year). */
export function BirthSheet({ value, onConfirm }: { value: JDate | null; onConfirm: (j: JDate) => void }) {
  const { set } = useApp();
  const [p, setP] = useState<JDate>(value ?? { d: 14, m: 7, y: 1387 });
  const maxD = jMonthDays(p.y, p.m);
  const pick = (o: Partial<JDate>) =>
    setP((x) => {
      const n = { ...x, ...o };
      const md = jMonthDays(n.y, n.m);
      if (n.d > md) n.d = md;
      return n;
    });
  const years = useMemo(() => Array.from({ length: 21 }, (_, i) => 1395 - i), []);
  const col = (items: { label: string; on: boolean; onPress: () => void }[], idx: number) => (
    <Column items={items} sel={idx} />
  );
  return (
    <Sheet pad={[8, 20, 38]}>
      <SheetTitle title={tr('تاریخ تولد')} onClose={() => set({ sheet: null })} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[['روز', 1], ['ماه', 1.5], ['سال', 1.2]].map(([l, f]) => (
          <T key={l as string} s={12} c={C.text2} center style={{ flex: f as number }}>{l}</T>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
        <View style={{ flex: 1 }}>{col(Array.from({ length: maxD }, (_, i) => ({ label: fa(i + 1), on: p.d === i + 1, onPress: () => pick({ d: i + 1 }) })), p.d - 1)}</View>
        <View style={{ flex: 1.5 }}>{col(MONTHS.map((m, i) => ({ label: m, on: p.m === i + 1, onPress: () => pick({ m: i + 1 }) })), p.m - 1)}</View>
        <View style={{ flex: 1.2 }}>{col(years.map((y) => ({ label: fa(y), on: p.y === y, onPress: () => pick({ y }) })), years.indexOf(p.y))}</View>
      </View>
      <T s={15} w={700} center style={{ marginTop: 14 }}>{jText(p)}</T>
      <PrimaryBtn label={tr('تأیید')} size={15.5} onPress={() => onConfirm(p)} style={{ marginTop: 14 }} />
    </Sheet>
  );
}
function Column({ items, sel }: { items: { label: string; on: boolean; onPress: () => void }[]; sel: number }) {
  const ref = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    const t = setTimeout(() => ref.current?.scrollTo({ y: Math.max(0, sel * 40 - 110 + 20), animated: false }), 50);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <ScrollView ref={ref} style={{ height: 220, borderRadius: 18, backgroundColor: 'rgba(42,31,45,.035)' }} contentContainerStyle={{ padding: 6, gap: 2 }} showsVerticalScrollIndicator={false}>
      {items.map((o) => (
        <Press key={o.label} scale={1} onPress={o.onPress} style={{ height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: o.on ? 'rgba(194,49,116,.12)' : 'transparent' }}>
          <T s={14} w={o.on ? 700 : 500} c={o.on ? C.pinkDark : C.ink}>{o.label}</T>
        </Press>
      ))}
    </ScrollView>
  );
}

/** Exams / performance filter sheet: date ranges (+ custom), grades and lessons, multi-select. */
export function FilterSheet({ value, onApply }: { value: DateFilter; onApply: (f: DateFilter) => void }) {
  const { s, set } = useApp();
  const [D, setD] = useState<DateFilter>(JSON.parse(JSON.stringify(value)));
  const [err, setErr] = useState<string | null>(null);
  const hist = s.history ?? [];
  const n = hist.filter((x) => passFilter(x, D)).length;
  const lessons = [...new Set(hist.flatMap((x) => x.lessons))];
  const tog = (k: 'grades' | 'lessons', v: string) => setD((x) => ({ ...x, [k]: x[k].includes(v) ? x[k].filter((y) => y !== v) : [...x[k], v] }));
  const crRow = (k: 'from' | 'to', l: string) => {
    const j = D.cr[k];
    const step = (o: Partial<JDate>) => (setD((x) => ({ ...x, cr: { ...x.cr, [k]: { ...x.cr[k], ...o } } })), setErr(null));
    const stepper = (label: string, dec: () => void, inc: () => void, flex: number) => (
      <View style={{ flex, flexDirection: 'row', alignItems: 'center', height: 42, borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(42,31,45,.08)' }}>
        <Press onPress={inc} style={{ width: 26, alignItems: 'center' }}><Icon name="add" size={16} color={C.text2} /></Press>
        <T s={14} center style={{ flex: 1 }} numberOfLines={1}>{label}</T>
        <Press onPress={dec} style={{ width: 26, alignItems: 'center' }}><Icon name="remove" size={16} color={C.text2} /></Press>
      </View>
    );
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <T s={13} w={600} c={C.text2} style={{ width: 20 }}>{l}</T>
        {stepper(fa(j.d), () => step({ d: Math.max(1, j.d - 1) }), () => step({ d: Math.min(jMonthDays(j.y, j.m), j.d + 1) }), 1)}
        {stepper(MONTHS[j.m - 1]!, () => step({ m: j.m === 1 ? 12 : j.m - 1 }), () => step({ m: j.m === 12 ? 1 : j.m + 1 }), 1.4)}
        {stepper(fa(j.y), () => step({ y: Math.max(1404, j.y - 1) }), () => step({ y: Math.min(1405, j.y + 1) }), 1)}
      </View>
    );
  };
  return (
    <Sheet maxH="88%" scroll>
      <SheetTitle title={tr('فیلتر آزمون‌ها')} onClose={() => set({ sheet: null })} />
      <View style={{ gap: 18 }}>
        <View>
          <T s={13} w={700} c={C.body2} style={{ marginBottom: 8 }}>{tr('تاریخ')}</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {DATE_RANGES.map(([k, l]) => <Chip key={k} dark label={l} on={D.date === k} onPress={() => setD({ ...D, date: k })} />)}
          </View>
          {D.date === 'custom' ? (
            <View style={{ gap: 8, marginTop: 10, padding: 12, borderRadius: 16, backgroundColor: 'rgba(194,49,116,.05)' }}>
              {crRow('from', 'از')}
              {crRow('to', 'تا')}
              {err ? <T s={12} c={C.errText}>{err}</T> : null}
            </View>
          ) : null}
        </View>
        <View>
          <T s={13} w={700} c={C.body2} style={{ marginBottom: 8 }}>{tr('مقطع ')}<T s={13} c={C.muted}>{tr('· چندتایی')}</T></T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {['دهم', 'یازدهم', 'دوازدهم', COMBO_GRADE].map((g) => <Chip key={g} dark label={g} on={D.grades.includes(g)} onPress={() => tog('grades', g)} />)}
          </View>
        </View>
        <View>
          <T s={13} w={700} c={C.body2} style={{ marginBottom: 8 }}>{tr('درس ')}<T s={13} c={C.muted}>{tr('· چندتایی')}</T></T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {lessons.map((l) => <Chip key={l} dark label={l} on={D.lessons.includes(l)} onPress={() => tog('lessons', l)} />)}
          </View>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 22 }}>
        <GhostBtn flat label={tr('پاک کردن')} h={54} onPress={() => (setD(emptyFilter()), setErr(null))} />
        <PrimaryBtn
          label={n ? tr('نمایش ') + fa(n) + tr(' آزمون') : tr('آزمونی پیدا نشد')}
          dim={!n}
          size={15}
          onPress={() => {
            const e = customRangeError(D);
            if (e) return setErr(e);
            onApply(D);
          }}
          style={{ flex: 1 }}
        />
      </View>
    </Sheet>
  );
}

// ---------- celebration ----------
const CONF_COLS = ['#F566AA', '#DABFEA', '#BBE7E1', '#FEECC8', '#FEC4E0', '#C23174'];
function Confetto({ i, n, h }: { i: number; n: number; h: number }) {
  const y = useRef(new Animated.Value(0)).current;
  const cfg = useMemo(() => ({ left: Math.random() * 100, sz: 6 + Math.random() * 8, dur: 2600 + Math.random() * 2400, delay: Math.random() * 1800 }), []);
  useEffect(() => {
    const a = Animated.loop(Animated.sequence([Animated.delay(cfg.delay), Animated.timing(y, { toValue: 1, duration: cfg.dur, easing: Easing.bezier(0.25, 0.6, 0.4, 1), useNativeDriver: Platform.OS !== 'web' })]));
    a.start();
    return () => a.stop();
  }, [y, cfg]);
  const shape = i % 3;
  return (
    <Animated.View
      style={{
        position: 'absolute',
        top: -20,
        left: `${cfg.left}%`,
        width: cfg.sz,
        height: shape === 1 ? cfg.sz * 1.6 : cfg.sz,
        borderRadius: shape === 0 ? cfg.sz : 3,
        backgroundColor: CONF_COLS[i % CONF_COLS.length],
        transform: [{ translateY: y.interpolate({ inputRange: [0, 1], outputRange: [-40, h] }) }, { rotate: y.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '540deg'] }) }],
      }}
    />
  );
  void n;
}

export function Celebration() {
  const { s, set, tx } = useApp();
  const R = s.result!;
  const [h, setH] = useState(900);
  const N = R.tier >= 70 ? 64 : 40;
  const pop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(pop, { toValue: 1, friction: 5, tension: 60, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [pop]);
  return (
    <View onLayout={(e) => setH(e.nativeEvent.layout.height + 40)} style={{ position: 'absolute', inset: 0, zIndex: 60, backgroundColor: C.appBg, overflow: 'hidden', alignItems: 'center' }}>
      <View style={{ position: 'absolute', width: 320, height: 320, borderRadius: 160, backgroundColor: '#FEC4E0', opacity: 0.35, top: 40, left: -80 }} />
      <View style={{ position: 'absolute', width: 300, height: 300, borderRadius: 150, backgroundColor: '#DABFEA', opacity: 0.35, top: 300, right: -90 }} />
      <View style={{ position: 'absolute', width: 260, height: 260, borderRadius: 130, backgroundColor: '#FEECC8', opacity: 0.5, bottom: -40, left: 20 }} />
      <View pointerEvents="none" style={{ position: 'absolute', inset: 0 }}>
        {Array.from({ length: N }, (_, i) => <Confetto key={i} i={i} n={N} h={h} />)}
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 60, paddingHorizontal: 28 }}>
        <Animated.View style={{ transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }], opacity: pop, ...shadow(24, 50, C.pink, 0.22) }}>
          <CelebrationArt />
        </Animated.View>
        <T s={14} w={700} c={C.lilacDeep} style={{ marginTop: 22 }}>{R.tier >= 70 ? tr('بالای ۷۰ درصد') : tr('بالای ۶۰ درصد')}</T>
        <T s={32} w={800} center style={{ marginTop: 2, letterSpacing: -0.4 }}>{R.message.t}</T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12, height: 38, paddingHorizontal: 16, borderRadius: 19, backgroundColor: C.ink }}>
          <Icon name="stars" size={20} color="#FEC4E0" />
          <T s={15} w={800} c="#fff">{nf(R.exam.points.total)}{tr('+ امتیاز')}</T>
        </View>
        <View style={{ marginTop: 16, flexDirection: 'row', alignItems: 'baseline', gap: 8, backgroundColor: 'rgba(255,255,255,.7)', borderWidth: 1, borderColor: 'rgba(255,255,255,.95)', borderRadius: 20, paddingVertical: 10, paddingHorizontal: 20 }}>
          <T s={30} w={800}>{pct(R.exam.neg)}</T>
          <T s={12.5} c={C.text2}>{R.exam.kind === 'desc' ? tr('درصد') : tr('با نمره منفی')}</T>
        </View>
        <T s={14} c="#6E5E70" lh={1.9} center style={{ marginTop: 16, maxWidth: 290 }}>{R.message.b}</T>
      </View>
      <View style={{ width: '100%', paddingTop: 20, paddingHorizontal: 24, paddingBottom: 44 }}>
        <PrimaryBtn label={tx('cel.cta')} onPress={() => set({ celebrate: false })} style={shadow(10, 24, C.pink, 0.25)} />
      </View>
    </View>
  );
}
function CelebrationArt() {
  const { s } = useApp();
  const live = s.config?.assets.cel;
  // GIF/Lottie uploaded from the admin is an image URL; JSON Lottie needs a player, so we keep the mascot then.
  if (live && !/\.json$/i.test(live)) {
    const { Image } = require('react-native') as typeof import('react-native');
    const { fileUrl } = require('../api') as typeof import('../api');
    return <Image source={{ uri: fileUrl(live)! }} style={{ width: 150, height: 150, borderRadius: 42 }} />;
  }
  const { Sprite } = require('../ui/kit') as typeof import('../ui/kit');
  return <Sprite w={150} h={150} sheetW={647.2} x={-451.7} y={-53.5} radius={42} />;
}

// ---------- loading overlay ----------
/** Full-screen «please wait» with the logo and a spinner (building an exam, opening a review, submitting). */
export function BusyOverlay({ msg }: { msg: string }) {
  const a = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: 180, useNativeDriver: Platform.OS !== 'web' }).start();
    const l = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' }));
    l.start();
    return () => l.stop();
  }, [a, spin]);
  return (
    <Animated.View accessibilityRole="progressbar" accessibilityLabel={msg} style={{ position: 'absolute', inset: 0, zIndex: 90, opacity: a, backgroundColor: 'rgba(255,249,252,.94)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40 }}>
      <View style={{ width: 120, height: 120, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View style={{ position: 'absolute', inset: 0, borderRadius: 60, borderWidth: 4, borderColor: 'rgba(194,49,116,.12)', borderTopColor: C.pink, transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }} />
        <Logo kind="prep" />
      </View>
      <T s={15.5} w={700} center style={{ marginTop: 22 }}>{msg}</T>
    </Animated.View>
  );
}

// ---------- toast ----------
export function Toast({ msg }: { msg: string }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    a.setValue(0);
    Animated.timing(a, { toValue: 1, duration: 300, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [msg, a]);
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', bottom: 104, alignSelf: 'center', zIndex: 80, opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }], backgroundColor: 'rgba(42,31,45,.88)', borderRadius: 22, paddingVertical: 11, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '92%', ...shadow(12, 28, C.ink, 0.22) }}>
      <Icon name="check_circle" size={18} color={C.mint} />
      <T s={13.5} w={500} c="#fff" numberOfLines={1}>{msg}</T>
    </Animated.View>
  );
}

// ---------- tab bar ----------
export function TabBar() {
  const { s, go } = useApp();
  const tabs: [keyof typeof TAB_HUES, string, string][] = [
    ['home', tr('خانه'), 'cottage'],
    ['exams', tr('آزمون'), 'assignment'],
    ['perf', tr('عملکرد'), 'monitoring'],
    ['comp', tr('رقابت'), 'trophy'],
  ];
  return (
    <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 88, zIndex: 20, borderTopWidth: 1, borderTopColor: 'rgba(42,31,45,.05)', overflow: 'hidden' }}>
      <BlurView intensity={60} tint="light" style={{ position: 'absolute', inset: 0 }} />
      <View style={{ position: 'absolute', inset: 0, backgroundColor: Platform.OS === 'web' ? 'rgba(255,255,255,.94)' : 'rgba(255,255,255,.7)' }} />
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-around', paddingTop: 8, paddingHorizontal: 10 }}>
        {tabs.map(([k, label, icon]) => {
          const a = s.screen === k;
          const [H, S, L] = TAB_HUES[k];
          return (
            <Press key={k} onPress={() => go(k as Screen)} scale={0.94} style={{ flex: 1, alignItems: 'center', gap: 3, paddingVertical: 2 }}>
              {a ? (
                <Tile3D size={34} radius={13} icon={icon} iconSize={23} bg={`hsl(${H}, ${S}%, ${L}%)`} fg="#fff" style={{ width: 46, shadowColor: `hsl(${H}, ${S}%, ${L - 10}%)`, shadowOpacity: 0.35 }} />
              ) : (
                <View style={{ width: 46, height: 34, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name={icon} size={23} color={`hsl(${H}, ${S - 10}%, ${L + 4}%)`} fill w={500} />
                </View>
              )}
              <T s={10.5} w={a ? 800 : 600} c={a ? `hsl(${H}, ${S}%, ${L - 14}%)` : '#8E808F'}>{label}</T>
            </Press>
          );
        })}
      </View>
    </View>
  );
}
export { OPTION_LABELS };

/**
 * «Install the app»: on iPhone the steps for Safari's «Add to Home Screen»; on Android the app
 * download (APK) and, when Chrome offers it, one-tap install.
 */
export function InstallSheet() {
  const { set, toast } = useApp();
  const kind = installKind();
  const [, bump] = useState(0);
  useEffect(() => onInstallChange(() => bump((n) => n + 1)), []);
  const close = () => set({ sheet: null });
  const step = (n: string, icon: string, body: React.ReactNode, hue: [number, number], fg: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 18, backgroundColor: '#fff', ...shadow(4, 16, 'rgb(110,60,100)', 0.06) }}>
      <Tile3D size={42} radius={13} icon={icon} iconSize={22} hue={hue} fg={fg} />
      <View style={{ flex: 1 }}>
        <T s={11.5} w={700} c={C.faint}>{tr('قدم')} {n}</T>
        <T s={13.5} lh={1.8}>{body}</T>
      </View>
    </View>
  );
  const B = ({ children }: { children: React.ReactNode }) => <T s={13.5} w={800}>{children}</T>;
  const head = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Logo kind="prep" />
        <View style={{ flex: 1 }}>
          <T s={19} w={800}>{tr('مامان پاپلی رو نصب کن')}</T>
          <T s={12.5} c={C.body2} lh={1.8}>{tr('مثل یه اپ واقعی، تمام‌صفحه و با یه لمس از صفحه‌ی اصلی گوشی باز می‌شه.')}</T>
        </View>
      </View>
    </>
  );
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.origin + '/');
      toast(tr('لینک کپی شد؛ توی Safari باز کن'));
    } catch {
      toast(location.origin);
    }
  };
  return (
    <Sheet pad={[8, 20, 34]} maxH="92%" scroll>
      {head}
      {kind === 'ios-safari' ? (
        <View style={{ gap: 9, marginTop: 18 }}>
          {step('۱', 'ios_share', <>{tr('پایین صفحه دکمه‌ی')} <B>{tr('اشتراک‌گذاری')}</B> {tr('(مربع با فلش رو به بالا) رو بزن. اگه نبود، اول')} <B>⋯</B> {tr('رو بزن.')}</>, [201, 92], '#1E88C7')}
          {step('۲', 'add_box', <>{tr('لیست رو بکش بالا و')} <B>Add to Home Screen</B> {tr('یا')} <B>{tr('افزودن به صفحه‌ی اصلی')}</B> {tr('رو بزن.')}</>, [278, 80], C.lilacDeep)}
          {step('۳', 'check_circle', <>{tr('بالای صفحه')} <B>Add</B> {tr('یا')} <B>{tr('افزودن')}</B> {tr('رو بزن. تموم! آیکون مامان پاپلی روی صفحه‌ی اصلیه.')}</>, [172, 77], C.mintDeep)}
          <View style={{ alignItems: 'center', marginTop: 4 }}>
            <Icon name="south" size={26} color={C.pink} />
            <T s={11.5} c={C.text2}>{tr('دکمه‌ی اشتراک‌گذاری پایین صفحه‌ست')}</T>
          </View>
        </View>
      ) : kind === 'ios-other' ? (
        <View style={{ gap: 10, marginTop: 18 }}>
          <T s={13.5} c={C.body2} lh={1.95}>{tr('نصب روی آیفون فقط از مرورگر Safari انجام می‌شه. لینک رو کپی کن، Safari رو باز کن و لینک رو اونجا بزن؛ بعد همین راهنما رو می‌بینی.')}</T>
          <PrimaryBtn label={tr('کپی لینک')} icon="content_copy" onPress={() => void copy()} />
        </View>
      ) : (
        <View style={{ gap: 10, marginTop: 18 }}>
          <PrimaryBtn label={tr('دانلود اپ اندروید')} icon="android" onPress={() => void Linking.openURL(APK_URL)} />
          <T s={12} c={C.text2} lh={1.9}>{tr('بعد از دانلود، فایل رو باز کن و «نصب» رو بزن. اگه گوشی پرسید، اجازه‌ی «نصب از این منبع» رو بده.')}</T>
          {canPrompt() ? (
            <GhostBtn label={tr('یا نصب سریع بدون دانلود')} onPress={() => void promptInstall().then((ok) => ok && close())} />
          ) : null}
        </View>
      )}
      <GhostBtn flat label={tr('بعداً')} h={48} onPress={close} style={{ marginTop: 12 }} />
    </Sheet>
  );
}
