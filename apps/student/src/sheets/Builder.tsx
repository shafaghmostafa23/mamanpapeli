// «ساخت آزمون» bottom sheet:
//   1) kind (تستی / تشریحی)  2) name & goal  3) grades + lessons  4) each lesson's chapter / topic / level
//   5) question count + summary.
// Everything is a vertical list. Availability comes from the bank via the API, per lesson.
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import {
  C,
  COMBO_GRADE,
  DESC_DEFAULT_SECONDS,
  DIFFICULTIES,
  GRADES,
  dur,
  fa,
  lessonColor,
  standardTime,
  type AvailabilityResponse,
  type ExamKind,
  type ExamMode,
  type LessonPick,
  splitTopicKey,
  topicKey,
  lessonKey,
  lessonLabel,
  splitLessonKey,
  baseLesson,
} from '@mp/shared';
import { useApp } from '../store';
import { api, ApiError } from '../api';
import { Icon, T, Tile3D, shadow } from '../ui/base';
import { CloseBtn, Field, Input, Press, PrimaryBtn, Seg, Toggle } from '../ui/kit';
import { tr } from '../i18n';

type Step = 1 | 2 | 3 | 4 | 5;
const STEPS = ['', tr('نوع آزمون'), tr('نام و هدف'), tr('مقطع و درس'), tr('تنظیم هر درس'), tr('تعداد سؤال')];
interface Per { chapters: string[]; topics: string[]; diff: string[] }
interface B {
  step: Step;
  kind: ExamKind | null;
  mode: ExamMode | null;
  name: string;
  goal: string;
  grades: string[];
  lessons: string[]; // in the order the student picked them
  per: Record<string, Per>;
  src: string[];
  year: string[];
  count: number;
}
const P0: Per = { chapters: [], topics: [], diff: [] };

/** most questions in one exam (the API's MAX_COUNT) */
const MAX_Q = 300;

export function Builder() {
  const { s, set, toast, tx, startLoading, pointsCfg, withBusy } = useApp();
  const activeGrades = (s.config?.grades?.length ? s.config.grades : [...GRADES]).filter((g) => (GRADES as readonly string[]).includes(g));
  const g0 = s.me && activeGrades.includes(s.me.grade) ? s.me.grade : activeGrades[activeGrades.length - 1]!;
  const kinds = s.config?.kinds ?? { mcq: 1, desc: 1 };
  const [b, setB] = useState<B>({ step: 1, kind: null, mode: null, name: '', goal: '', grades: [g0], lessons: [], per: {}, src: [], year: [], count: 30 });
  const [err, setErr] = useState<Record<string, string | undefined>>({});
  const [av, setAv] = useState<AvailabilityResponse | null>(null);
  const [open, setOpen] = useState<string | null>(null); // expanded lesson in step 4
  const [page, setPage] = useState<null | 'src' | 'year'>(null);
  const [busy, setBusy] = useState(false);
  const upd = (o: Partial<B>) => setB((x) => ({ ...x, ...o }));
  const perOf = (l: string) => b.per[l] ?? P0;
  const setPer = (l: string, o: Partial<Per>) => setB((x) => ({ ...x, per: { ...x.per, [l]: { ...(x.per[l] ?? P0), ...o } } }));

  const picks: LessonPick[] = useMemo(
    () => b.lessons.map((l) => ({ lesson: l, chapters: b.per[l]?.chapters ?? [], topics: b.per[l]?.chapters.length ? (b.per[l]?.topics ?? []) : [], diff: b.per[l]?.diff ?? [] })),
    [b.lessons, b.per],
  );
  const query = useMemo(
    () => ({ kind: b.kind ?? 'mcq', grades: b.grades, lessons: b.lessons, per: picks, filters: { src: b.src, year: b.year, diff: [] } }),
    [b.kind, b.grades, b.lessons, picks, b.src, b.year],
  );
  useEffect(() => {
    if (!b.kind) return;
    let live = true;
    api.availability(query).then((r) => live && setAv(r)).catch(() => {});
    return () => {
      live = false;
    };
  }, [query, b.kind]);

  const total = b.lessons.length ? (av?.total ?? 0) : 0;
  const short = b.lessons.length > 0 && av != null && b.count > total;
  const lessonsAll = s.config?.lessons.map((l) => l.name) ?? [];
  // every lesson of the student's field, once per chosen grade in which it has chapters or questions
  const lessonOpts = lessonsAll.flatMap((l) => b.grades.filter((g) => !av?.lessonGrades || av.lessonGrades[l]?.includes(g)).map((g) => lessonKey(l, g)));
  const combo = b.grades.length === GRADES.length;
  const desc = b.kind === 'desc';
  const std = !b.lessons.length ? 0 : desc ? DESC_DEFAULT_SECONDS * b.count : Math.round((standardTime(pointsCfg, b.lessons.map(baseLesson)) / b.lessons.length) * b.count);

  const next = async () => {
    const e: Record<string, string> = {};
    if (b.step === 1 && !b.kind) e.kind = tr('نوع آزمون رو انتخاب کن.');
    else if (b.step === 1 && b.kind === 'mcq' && !b.mode) e.kind = tr('مدل آزمون تستی رو انتخاب کن.');
    if (b.step === 2) {
      if (!b.name.trim()) e.name = tr('یه اسم برای آزمونت بنویس.');
      else if (b.name.trim().length > 40) e.name = tr('نام آزمون حداکثر ۴۰ کاراکتره.');
    }
    if (b.step === 3 && !b.lessons.length) e.lesson = tr('حداقل یه درس انتخاب کن.');
    if (Object.keys(e).length) return setErr(e);
    setErr({});
    if (b.step === 3) setOpen(b.lessons[0] ?? null);
    if (b.step === 4 && total > 0 && b.count > total) upd({ count: Math.max(1, Math.min(total, b.count)) });
    if (b.step < 5) return upd({ step: (b.step + 1) as Step });
    if (short || busy || !total) return;
    setBusy(true);
    const ex = await withBusy(tr('داریم آزمونت رو آماده می‌کنیم…'), () =>
      api.buildExam({
        name: b.name.trim(),
        goal: b.goal.trim(),
        kind: b.kind ?? 'mcq',
        mode: b.kind === 'mcq' && b.mode === 'practice' ? 'practice' : 'timed',
        grades: b.grades,
        lessons: b.lessons,
        per: picks,
        filters: { src: b.src, year: b.year, diff: [] },
        count: b.count,
      }),
    );
    setBusy(false);
    if (ex) startLoading(ex);
  };

  const chk = (on: boolean, round: boolean) => (
    <View style={{ width: 22, height: 22, borderRadius: round ? 11 : 7, backgroundColor: on ? C.pink : '#fff', borderWidth: 1.5, borderColor: on ? C.pink : 'rgba(42,31,45,.22)', alignItems: 'center', justifyContent: 'center' }}>
      {on ? <Icon name="check" size={15} color="#fff" w={700} /> : null}
    </View>
  );
  const radio = (on: boolean) => (
    <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: on ? 6.5 : 1.5, borderColor: on ? C.pink : 'rgba(42,31,45,.22)', backgroundColor: '#fff' }} />
  );
  /** One row of a vertical list. */
  const row = (key: string, label: string, sub: string | null, on: boolean, onPress: () => void, mark: React.ReactNode, last = false) => (
    <Press key={key} scale={0.99} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingVertical: 8, paddingHorizontal: 14, borderBottomWidth: last ? 0 : 1, borderBottomColor: 'rgba(42,31,45,.06)', backgroundColor: on ? 'rgba(194,49,116,.05)' : 'transparent' }}>
      {mark}
      <T s={14.5} w={on ? 700 : 500} style={{ flex: 1 }} numberOfLines={2}>{label}</T>
      {sub ? <T s={12} c={on ? C.pinkDark : C.muted}>{sub}</T> : null}
    </Press>
  );
  const card = (children: React.ReactNode) => (
    <View style={{ borderRadius: 18, backgroundColor: '#fff', overflow: 'hidden', ...shadow(4, 14, 'rgb(110,60,100)', 0.06) }}>{children}</View>
  );
  const label = (t: string, hint?: string) => (
    <T s={13} w={700} c={C.text2}>{t}{hint ? <T s={12.5} c={C.muted}>{' · ' + hint}</T> : null}</T>
  );

  const toggleLesson = (l: string) => {
    const on = b.lessons.includes(l);
    upd({ lessons: on ? b.lessons.filter((x) => x !== l) : [...b.lessons, l] });
    setErr({});
  };
  const perSummary = (l: string) => {
    const p = perOf(l);
    const many = (a: string[], all: string, unit: string) => (!a.length ? all : a.length <= 2 ? a.join('، ') : fa(a.length) + ' ' + unit);
    return [many(p.chapters, tr('ترکیب کتاب درسی'), 'فصل'), p.chapters.length && p.topics.length ? many(p.topics.map((k) => splitTopicKey(k).topic), '', 'موضوع') : '', p.diff.length && p.diff.length < DIFFICULTIES.length ? p.diff.join('، ') : 'همه‌ی سطح‌ها'].filter(Boolean).join(' · ');
  };
  const fparts = [
    b.src.length && 'منبع: ' + (b.src.length > 1 ? fa(b.src.length) + ' مورد' : b.src[0]),
    b.year.length && 'سال: ' + (b.year.length > 1 ? fa(b.year.length) + ' مورد' : fa(b.year[0]!)),
  ].filter(Boolean) as string[];
  const summary: [string, string][] = [
    ['نوع', desc ? 'تشریحی' : b.mode === 'practice' ? 'تستی · بدون زمان (آموزشی)' : 'تستی · زمان‌دار'],
    ['نام آزمون', b.name.trim() || '—'],
    ['مقطع', combo ? COMBO_GRADE : b.grades.join('، ')],
    ...b.lessons.map((l) => [lessonLabel(l), perSummary(l)] as [string, string]),
    ['زمان استاندارد', (desc ? '≈ ' : '') + dur(std)],
  ];
  if (fparts.length) summary.push(['فیلترها', fparts.join(' · ')]);
  const fxLists = { src: ['منبع سؤال', s.config?.sources ?? []], year: ['سال طراحی سؤال', s.config?.years ?? []] } as const;

  return (
    <View style={{ flex: 1 }}>
      <View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: 'rgba(42,31,45,.14)', alignSelf: 'center', marginTop: 8 }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 14, paddingHorizontal: 20 }}>
        <View style={{ flex: 1 }}>
          <T s={19} w={800}>{tr('ساخت آزمون')}{b.kind ? <T s={13} w={700} c={C.pink}>{'  ' + (desc ? tr('تشریحی') : b.mode === 'practice' ? tr('تستی · آموزشی') : tr('تستی'))}</T> : null}</T>
          <T s={12} c={C.text2} style={{ marginTop: 1 }}>{tr('مرحله‌ی ')}{fa(b.step)} {tr(' از ۵ · ')}{STEPS[b.step]}</T>
        </View>
        <CloseBtn onPress={() => set({ sheet: null })} />
      </View>
      <View style={{ flexDirection: 'row', gap: 5, paddingTop: 14, paddingHorizontal: 20, paddingBottom: 2 }}>
        {[1, 2, 3, 4, 5].map((i) => (
          <View key={i} style={{ flex: 1, height: 4, borderRadius: 4, backgroundColor: i <= b.step ? C.pink : 'rgba(194,49,116,.12)' }} />
        ))}
      </View>
      {/* keyed by step: every step starts scrolled to the top */}
      <ScrollView key={b.step} style={{ flex: 1 }} contentContainerStyle={{ padding: 20, paddingTop: 16, gap: 18 }} keyboardShouldPersistTaps="handled">
        {b.step === 1 ? (
          <>
            <T s={17} w={800}>{tx('builder.kindTitle')}</T>
            {(
              [
                ['mcq', tr('تستی'), tx('builder.mcq'), 'checklist', '#7B52B0', 'rgba(218,191,234,.5)'],
                ['desc', tr('تشریحی'), tx('builder.desc'), 'edit_note', '#2E8478', 'rgba(187,231,225,.6)'],
              ] as const
            ).map(([k, t, d, icon, fg, bg]) => {
              const on = b.kind === k;
              const empty = kinds[k] === 0;
              return (
                <Press
                  key={k}
                  disabled={empty}
                  onPress={() => {
                    // changing the kind changes the pool: reset per-lesson picks
                    upd({ kind: k, per: b.kind && b.kind !== k ? {} : b.per });
                    setErr({});
                  }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 22, backgroundColor: '#fff', opacity: empty ? 0.5 : 1, borderWidth: on ? 2 : 1, borderColor: on ? C.pink : 'rgba(42,31,45,.06)', ...(on ? shadow(8, 20, C.pink, 0.14) : shadow(4, 14, 'rgb(110,60,100)', 0.06)) }}
                >
                  <Tile3D size={54} radius={17} icon={icon} iconSize={28} bg={bg} fg={fg} />
                  <View style={{ flex: 1 }}>
                    <T s={17} w={800}>{t}</T>
                    <T s={13} c={C.text2} lh={1.8} style={{ marginTop: 2 }}>{empty ? tr('فعلاً سؤال ') + t + tr(' توی بانک نیست.') : d}</T>
                  </View>
                  {radio(on)}
                </Press>
              );
            })}
            {b.kind === 'mcq' ? (
              <View style={{ gap: 10, marginTop: 4 }}>
                <T s={15} w={800}>{tx('builder.modeTitle')}</T>
                {(
                  [
                    ['timed', tr('زمان‌دار'), tx('builder.timed'), 'timer', C.pink, 'rgba(254,196,224,.55)'],
                    ['practice', tr('بدون زمان (آموزشی)'), tx('builder.practice'), 'school', C.lilacDeep, 'rgba(218,191,234,.5)'],
                  ] as const
                ).map(([m, t, d, icon, fg, bg]) => {
                  const on = b.mode === m;
                  return (
                    <Press
                      key={m}
                      onPress={() => (upd({ mode: m }), setErr({}))}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, backgroundColor: '#fff', borderWidth: on ? 2 : 1, borderColor: on ? C.pink : 'rgba(42,31,45,.06)', ...(on ? shadow(8, 20, C.pink, 0.12) : shadow(4, 14, 'rgb(110,60,100)', 0.05)) }}
                    >
                      <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
                        <Icon name={icon} size={23} color={fg} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <T s={15.5} w={800}>{t}</T>
                        <T s={12.5} c={C.text2} lh={1.8} style={{ marginTop: 2 }}>{d}</T>
                      </View>
                      {radio(on)}
                    </Press>
                  );
                })}
              </View>
            ) : null}
            {err.kind ? <T s={12} c={C.errText}>{err.kind}</T> : null}
          </>
        ) : null}

        {b.step === 2 ? (
          <>
            <View style={{ gap: 6 }}>
              <T s={13} w={600} c={C.text2}>{tr('نام آزمون')}</T>
              <Input value={b.name} onChangeText={(v) => (upd({ name: v }), setErr({}))} maxLength={40} placeholder={tr('مثلاً مرور فصل تنظیم عصبی')} style={{ backgroundColor: '#fff' }} error={!!err.name} />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T s={12} c={C.errText}>{err.name ?? ''}</T>
                <T s={12} c={C.muted}>{fa(b.name.length)} {tr(' / ۴۰')}</T>
              </View>
            </View>
            <Field label={<T s={13} w={600} c={C.text2}>{tr('توضیح آزمون ')}<T s={13} c={C.muted}>{tr('(اختیاری · برای خودت)')}</T></T>} error={err.goal}>
              <Input value={b.goal} onChangeText={(v) => (upd({ goal: v }), setErr({}))} maxLength={200} multiline placeholder={tr('مثلاً آمادگی برای امتحان کلاسی شنبه')} style={{ backgroundColor: '#fff' }} error={!!err.goal} />
            </Field>
          </>
        ) : null}

        {b.step === 3 ? (
          <>
            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>{label('مقطع', 'چندتایی')}</View>
                {combo ? <View style={{ backgroundColor: 'rgba(218,191,234,.45)', paddingVertical: 3, paddingHorizontal: 10, borderRadius: 9 }}><T s={12} w={700} c={C.lilacInk}>{tr('ترکیبی')}</T></View> : null}
              </View>
              {card(
                activeGrades.map((g, i) => {
                  const on = b.grades.includes(g);
                  return row(
                    g,
                    g,
                    b.lessons.length && av ? fa(av.byGrade[g] ?? 0) + ' سؤال' : null,
                    on,
                    () => {
                      const ng = on ? b.grades.filter((x) => x !== g) : [...b.grades, g];
                      if (!ng.length) return toast(tr('حداقل یه مقطع لازمه'));
                      // lessons are per grade («ریاضی دوازدهم»): drop the ones of a grade that was unticked
                      upd({ grades: GRADES.filter((x) => ng.includes(x)), lessons: b.lessons.filter((k) => ng.includes(splitLessonKey(k).grade ?? '')) });
                    },
                    chk(on, false),
                    i === activeGrades.length - 1,
                  );
                }),
              )}
            </View>
            <View style={{ gap: 8 }}>
              {label('درس', 'چندتایی · به ترتیب انتخاب')}
              {lessonOpts.length ? (
                card(
                  lessonOpts.map((l, i) => {
                    const on = b.lessons.includes(l);
                    const lc = lessonColor(l);
                    const order = b.lessons.indexOf(l);
                    return (
                      <Press key={l} scale={0.99} onPress={() => toggleLesson(l)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingHorizontal: 14, borderBottomWidth: i === lessonOpts.length - 1 ? 0 : 1, borderBottomColor: 'rgba(42,31,45,.06)', backgroundColor: on ? 'rgba(194,49,116,.05)' : 'transparent' }}>
                        <Tile3D size={34} radius={11} icon={lc.icon} iconSize={19} bg={lc.bg} fg={lc.fg} />
                        <T s={15} w={on ? 700 : 500} style={{ flex: 1 }}>{lessonLabel(l)}</T>
                        {on && av ? <T s={12} c={C.pinkDark}>{fa(av.byLesson[l] ?? 0)} {tr(' سؤال')}</T> : null}
                        {on ? (
                          <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: C.pink, alignItems: 'center', justifyContent: 'center' }}>
                            <T s={12.5} w={800} c="#fff">{fa(order + 1)}</T>
                          </View>
                        ) : (
                          chk(false, true)
                        )}
                      </Press>
                    );
                  }),
                )
              ) : (
                <T s={13} c={C.text2}>{tr('برای رشته‌ی تو هنوز درسی تعریف نشده.')}</T>
              )}
              {err.lesson ? <T s={12} c={C.errText}>{err.lesson}</T> : null}
            </View>
            {b.lessons.length ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, backgroundColor: 'rgba(194,49,116,.06)' }}>
                <T s={12.5} c={C.text2} style={{ flex: 1 }}>{b.lessons.length > 1 ? tr('سؤال‌ها به نسبت مساوی از هر درس میان') : tr('همه‌ی سؤال‌ها از ') + lessonLabel(b.lessons[0]!)}</T>
                <T s={12.5} w={800} c={C.pinkDark}>{av ? fa(total) : '—'} {tr(' سؤال')}</T>
              </View>
            ) : null}
          </>
        ) : null}

        {b.step === 4 ? (
          <>
            <T s={12.5} c={C.text2} lh={1.9}>{tr('برای هر درس جدا فصل، موضوع و سطح سؤال‌ها رو انتخاب کن. اگه چیزی انتخاب نکنی، از همه‌ی فصل‌ها و سطح‌ها میاد.')}</T>
            {b.lessons.map((l, li) => {
              const p = perOf(l);
              const lc = lessonColor(l);
              const isOpen = open === l;
              const n = av?.byLesson[l];
              const chapters = av?.chaptersByLesson[l] ?? [];
              // topics are picked per chapter (chapter›topic); a chapter with none picked is its «ترکیبی»
              const picked = chapters.filter((c) => p.chapters.includes(c.name));
              const togCh = (name: string) => {
                const on = p.chapters.includes(name);
                const next = on ? p.chapters.filter((x) => x !== name) : [...p.chapters, name];
                setPer(l, { chapters: chapters.map((c) => c.name).filter((x) => next.includes(x)), topics: p.topics.filter((k) => next.includes(splitTopicKey(k).chapter ?? '')) });
              };
              const togTp = (ch: string, t: string) => {
                const k = topicKey(ch, t);
                setPer(l, { topics: p.topics.includes(k) ? p.topics.filter((x) => x !== k) : [...p.topics, k] });
              };
              const comboOf = (ch: string) => setPer(l, { topics: p.topics.filter((k) => splitTopicKey(k).chapter !== ch) });
              const dc = av?.diffByLesson[l] ?? {};
              return (
                <View key={l} style={{ borderRadius: 20, backgroundColor: '#fff', overflow: 'hidden', borderWidth: isOpen ? 1.5 : 1, borderColor: isOpen ? 'rgba(194,49,116,.35)' : 'rgba(42,31,45,.06)', ...shadow(4, 14, 'rgb(110,60,100)', 0.06) }}>
                  <Press scale={0.99} onPress={() => setOpen(isOpen ? null : l)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
                    <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' }}>
                      <T s={12.5} w={800} c="#fff">{fa(li + 1)}</T>
                    </View>
                    <Tile3D size={34} radius={11} icon={lc.icon} iconSize={19} bg={lc.bg} fg={lc.fg} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <T s={15} w={800}>{lessonLabel(l)}</T>
                      <T s={12} c={C.text2} numberOfLines={1}>{perSummary(l)}</T>
                    </View>
                    <T s={12.5} w={700} c={n === 0 ? C.errText : C.pinkDark}>{n == null ? '—' : fa(n)} {tr(' سؤال')}</T>
                    <Icon name={isOpen ? 'expand_less' : 'expand_more'} size={22} color={C.text2} />
                  </Press>
                  {isOpen ? (
                    <View style={{ paddingHorizontal: 14, paddingBottom: 14, gap: 14 }}>
                      <View style={{ gap: 8 }}>
                        {label('فصل', 'چندتایی')}
                        <View style={{ borderRadius: 14, borderWidth: 1, borderColor: 'rgba(42,31,45,.07)', overflow: 'hidden' }}>
                          {row('all', tr('ترکیب کتاب درسی'), tr('همه‌ی فصل‌ها با هم'), !p.chapters.length, () => setPer(l, { chapters: [], topics: [] }), chk(!p.chapters.length, false), !chapters.length)}
                          {chapters.map((c, ci) => row(c.name, c.name, null, p.chapters.includes(c.name), () => togCh(c.name), chk(p.chapters.includes(c.name), false), ci === chapters.length - 1))}
                        </View>
                      </View>
                      {picked.length ? (
                        <View style={{ gap: 8 }}>
                          {label('موضوع', 'برای هر فصل · چندتایی')}
                          {picked.map((c) => {
                            const mine = p.topics.filter((k) => splitTopicKey(k).chapter === c.name);
                            return (
                              <View key={c.name} style={{ gap: 6 }}>
                                {picked.length > 1 ? <T s={12.5} w={700} c={C.text2}>{c.name}</T> : null}
                                <View style={{ borderRadius: 14, borderWidth: 1, borderColor: 'rgba(42,31,45,.07)', overflow: 'hidden' }}>
                                  {row(c.name + '|combo', tr('ترکیبی'), c.topics.length ? tr('همه‌ی موضوع‌های این فصل با هم') : null, !mine.length, () => comboOf(c.name), chk(!mine.length, false), !c.topics.length)}
                                  {c.topics.map((t, ti) => {
                                    const on = mine.includes(topicKey(c.name, t));
                                    return row(c.name + '|' + t, t, null, on, () => togTp(c.name, t), chk(on, false), ti === c.topics.length - 1);
                                  })}
                                </View>
                              </View>
                            );
                          })}
                        </View>
                      ) : null}
                      <View style={{ gap: 8 }}>
                        {label('سطح', 'چندتایی · هیچی = همه')}
                        <View style={{ borderRadius: 14, borderWidth: 1, borderColor: 'rgba(42,31,45,.07)', overflow: 'hidden' }}>
                          {DIFFICULTIES.map((d, di) => {
                            const on = p.diff.includes(d);
                            return row(d, d, fa(dc[d] ?? 0) + ' سؤال', on, () => setPer(l, { diff: on ? p.diff.filter((x) => x !== d) : DIFFICULTIES.filter((x) => x === d || p.diff.includes(x)) }), chk(on, false), di === DIFFICULTIES.length - 1);
                          })}
                        </View>
                      </View>
                      {n === 0 ? <T s={12.5} c={C.errText}>{tr('با این انتخاب سؤالی از ')}{lessonLabel(l)} {tr(' نیست؛ فصل یا سطح رو بازتر کن.')}</T> : null}
                      {li < b.lessons.length - 1 ? (
                        <Press onPress={() => setOpen(b.lessons[li + 1]!)} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, height: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: 'rgba(194,49,116,.08)' }}>
                          <T s={13} w={700} c={C.pinkDark}>{tr('درس بعدی: ')}{b.lessons[li + 1]}</T>
                          <Icon name="arrow_back" size={17} color={C.pinkDark} />
                        </Press>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              );
            })}
            <View style={{ gap: 8 }}>
              {label('فیلترهای بیشتر', 'اختیاری')}
              {card(
                (['src', 'year'] as const).map((k, i) => {
                  const a = b[k];
                  const on = a.length > 0;
                  return (
                    <Press key={k} onPress={() => setPage(k)} scale={0.99} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54, paddingHorizontal: 16, borderBottomWidth: i ? 0 : 1, borderBottomColor: 'rgba(42,31,45,.06)' }}>
                      <T s={15} w={600} style={{ flex: 1 }}>{fxLists[k][0]}</T>
                      <T s={12.5} w={on ? 700 : 500} c={on ? C.pink : '#A598A6'} numberOfLines={1} style={{ maxWidth: 150 }}>
                        {on ? (a.length <= 2 ? a.map((x) => (k === 'year' ? fa(x) : x)).join('، ') : fa(a.length) + tr(' مورد')) : tr('همه')}
                      </T>
                      <Icon name="chevron_left" size={22} color="#A598A6" />
                    </Press>
                  );
                }),
              )}
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, backgroundColor: total ? 'rgba(194,49,116,.06)' : 'rgba(242,160,180,.22)' }}>
              <T s={12.5} c={C.text2}>{tr('جمع سؤال‌های قابل انتخاب')}</T>
              <T s={13} w={800} c={total ? C.pinkDark : '#9A2E48'}>{av ? fa(total) : '—'}</T>
            </View>
          </>
        ) : null}

        {b.step === 5 ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 24, paddingVertical: 8 }}>
              <Press accessibilityLabel="کم کردن" onPress={() => upd({ count: Math.max(1, Math.ceil(b.count / 10) * 10 - 10) })} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', opacity: b.count <= 1 ? 0.4 : 1, ...shadow(4, 14, 'rgb(110,60,100)', 0.08) }}>
                <Icon name="remove" size={24} />
              </Press>
              <View style={{ alignItems: 'center', minWidth: 90 }}>
                <T s={46} w={800} lh={1.1} c={short ? C.errText : C.ink}>{fa(b.count)}</T>
                <T s={12} c={C.text2}>{tr('سؤال')}</T>
              </View>
              <Press accessibilityLabel="زیاد کردن" onPress={() => upd({ count: Math.min(MAX_Q, Math.floor(b.count / 10) * 10 + 10) })} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', opacity: b.count >= MAX_Q ? 0.4 : 1, ...shadow(4, 14, 'rgb(110,60,100)', 0.08) }}>
                <Icon name="add" size={24} />
              </Press>
            </View>
            <Seg items={[30, 100, 200, 300].map((n) => [String(n), fa(n)] as [string, string])} value={String(b.count)} onChange={(v) => upd({ count: +v })} size={13.5} />
            {short ? (
              <View style={{ borderRadius: 18, backgroundColor: 'rgba(242,160,180,.22)', padding: 14 }}>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <Icon name="error" size={18} color="#9A2E48" w={400} />
                  <T s={13.5} w={700} c="#9A2E48">{tr('سؤال کافی برای این انتخاب نیست')}</T>
                </View>
                <T s={12.5} c={C.body2} lh={1.8} style={{ marginTop: 4 }}>{tr('با تنظیم‌هایی که زدی فقط ')}{fa(total)} {tr(' سؤال توی بانک هست.')}</T>
                <View style={{ flexDirection: 'row', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
                  {total > 0 ? (
                    <Press onPress={() => upd({ count: total })} style={{ height: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: '#fff', justifyContent: 'center' }}>
                      <T s={12.5} w={600} c="#9A2E48">{tr('کاهش به ')}{fa(total)} {tr(' سؤال')}</T>
                    </Press>
                  ) : null}
                  <Press onPress={() => upd({ step: 4 })} style={{ height: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: '#fff', justifyContent: 'center' }}>
                    <T s={12.5} w={600} c="#9A2E48">{tr('تغییر تنظیم درس‌ها')}</T>
                  </Press>
                </View>
              </View>
            ) : null}
            <View style={{ borderRadius: 18, backgroundColor: '#fff', paddingVertical: 2, paddingHorizontal: 16, ...shadow(4, 14, 'rgb(110,60,100)', 0.05) }}>
              {summary.map(([k, v], i) => (
                <View key={k + i} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingVertical: 10, borderBottomWidth: i === summary.length - 1 ? 0 : 1, borderBottomColor: 'rgba(42,31,45,.05)' }}>
                  <T s={13} c={C.text2}>{k}</T>
                  <T s={13} w={600} style={{ flexShrink: 1, textAlign: 'left' }}>{v}</T>
                </View>
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 10, paddingTop: 10, paddingHorizontal: 20, paddingBottom: 38 }}>
        {b.step > 1 ? (
          <Press accessibilityLabel="مرحله‌ی قبل" onPress={() => (upd({ step: (b.step - 1) as Step }), setErr({}))} style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow(4, 14, 'rgb(110,60,100)', 0.08) }}>
            <Icon name="arrow_forward" size={22} />
          </Press>
        ) : null}
        <PrimaryBtn
          label={b.step === 5 ? tr('ساخت آزمون') : tr('ادامه')}
          size={15.5}
          busy={busy}
          dim={(b.step === 5 && (short || !total)) || (b.step === 4 && av != null && !total)}
          onPress={next}
          style={{ flex: 1 }}
        />
      </View>

      {page ? (
        <View style={{ position: 'absolute', inset: 0, zIndex: 3, backgroundColor: '#FFFBFD', borderTopLeftRadius: 30, borderTopRightRadius: 30 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 20, paddingHorizontal: 20, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: 'rgba(42,31,45,.08)' }}>
            <Press accessibilityLabel="برگشت" onPress={() => setPage(null)} style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(194,49,116,.08)', alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="arrow_forward" size={22} color={C.pink} />
            </Press>
            <T s={18} w={800} style={{ flex: 1 }}>{fxLists[page][0]}</T>
            <Press onPress={() => upd({ [page]: b[page].length ? [] : [...fxLists[page][1]] } as Partial<B>)}>
              <T s={13} w={700} c={C.pink}>{b[page].length ? tr('برداشتن همه') : tr('انتخاب همه')}</T>
            </Press>
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 6, paddingHorizontal: 20 }}>
            {fxLists[page][1].map((x) => {
              const on = b[page].includes(x);
              const n = av?.facets[page][x] ?? 0;
              return (
                <Press key={x} scale={1} onPress={() => upd({ [page]: on ? b[page].filter((y) => y !== x) : [...b[page], x] } as Partial<B>)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 54, borderBottomWidth: 1, borderBottomColor: 'rgba(42,31,45,.06)' }}>
                  <T s={15.5} w={600}>{page === 'year' ? fa(x) : x}</T>
                  <T s={12.5} c="#A598A6" style={{ flex: 1 }}>({fa(n)})</T>
                  <Toggle on={on} />
                </Press>
              );
            })}
          </ScrollView>
          <View style={{ paddingTop: 12, paddingHorizontal: 20, paddingBottom: 38, borderTopWidth: 1, borderTopColor: 'rgba(42,31,45,.06)' }}>
            <PrimaryBtn label={tr('تأیید · ') + fa(total) + tr(' سؤال')} size={15.5} onPress={() => setPage(null)} />
          </View>
        </View>
      ) : null}
    </View>
  );
}
