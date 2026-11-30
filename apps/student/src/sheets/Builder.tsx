// «ساخت آزمون» bottom sheet: 1) name & goal  2) grades (multi) + lessons (multi) + chapter/topic
// + extra filters  3) question count. Availability comes from the bank via the API.
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import {
  C,
  COMBO_GRADE,
  DIFFICULTIES,
  GRADES,
  UNKNOWN_DIFFICULTY,
  dur,
  fa,
  lessonColor,
  standardTime,
  type AvailabilityResponse,
  type BuilderFilters,
} from '@mp/shared';
import { useApp } from '../store';
import { api, ApiError } from '../api';
import { Icon, T, Tile3D, shadow } from '../ui/base';
import { CloseBtn, Field, Input, Press, PrimaryBtn, Seg, Toggle } from '../ui/kit';

interface B {
  step: 1 | 2 | 3;
  name: string;
  goal: string;
  grades: string[];
  lessons: string[];
  chapter: string;
  topic: string;
  fx: BuilderFilters;
  count: number;
}
const FX0 = (): BuilderFilters => ({ src: [], year: [], diff: [] });

export function Builder() {
  const { s, set, toast, startLoading, pointsCfg } = useApp();
  const g0 = s.me && (GRADES as readonly string[]).includes(s.me.grade) ? s.me.grade : 'دوازدهم';
  const [b, setB] = useState<B>({ step: 1, name: '', goal: '', grades: [g0], lessons: [], chapter: '', topic: '', fx: FX0(), count: 10 });
  const [err, setErr] = useState<Record<string, string | undefined>>({});
  const [av, setAv] = useState<AvailabilityResponse | null>(null);
  const [page, setPage] = useState<null | 'src' | 'year' | 'diff'>(null);
  const [busy, setBusy] = useState(false);
  const upd = (o: Partial<B>) => setB((x) => ({ ...x, ...o }));
  const single = b.lessons.length === 1;

  const query = useMemo(
    () => ({ grades: b.grades, lessons: b.lessons, chapter: single ? b.chapter || null : null, topic: single && b.chapter ? b.topic || null : null, filters: b.fx }),
    [b.grades, b.lessons, b.chapter, b.topic, b.fx, single],
  );
  useEffect(() => {
    if (!b.lessons.length) return setAv(null);
    let live = true;
    api.availability(query).then((r) => live && setAv(r)).catch(() => {});
    return () => {
      live = false;
    };
  }, [query, b.lessons.length]);

  const total = b.lessons.length ? (av?.total ?? 0) : 0;
  const short = b.lessons.length > 0 && av != null && b.count > total;
  const lessonsAll = s.config?.lessons.map((l) => l.name) ?? ['زیست‌شناسی', 'شیمی', 'فیزیک', 'ریاضی'];
  const combo = b.grades.length === 3;
  // standard time preview: count × mean seconds of the chosen lessons
  const std = b.lessons.length ? Math.round((standardTime(pointsCfg, b.lessons) / b.lessons.length) * b.count) : 0;

  const next = async () => {
    const e: Record<string, string> = {};
    if (b.step === 1) {
      if (!b.name.trim()) e.name = 'یه اسم برای آزمونت بنویس.';
      else if (b.name.length > 40) e.name = 'نام آزمون حداکثر ۴۰ کاراکتره.';
      if (!b.goal.trim()) e.goal = 'هدفت از این آزمون چیه؟ یه جمله کافیه.';
    }
    if (b.step === 2 && !b.lessons.length) e.lesson = 'حداقل یه درس انتخاب کن.';
    if (Object.keys(e).length) return setErr(e);
    setErr({});
    if (b.step < 3) return upd({ step: (b.step + 1) as 2 | 3 });
    if (short || busy) return;
    setBusy(true);
    try {
      const ex = await api.buildExam({ name: b.name.trim(), goal: b.goal.trim(), grades: b.grades, lessons: b.lessons, chapter: query.chapter, topic: query.topic, filters: b.fx, count: b.count });
      startLoading(ex);
    } catch (x) {
      toast(x instanceof ApiError ? x.message : 'یه مشکلی پیش اومد.');
    } finally {
      setBusy(false);
    }
  };

  const fxLists = {
    src: ['منبع سؤال', s.config?.sources ?? []],
    year: ['سال طراحی سؤال', s.config?.years ?? []],
    diff: ['سطح دشواری', [...DIFFICULTIES, UNKNOWN_DIFFICULTY]],
  } as const;
  const sumOf = (k: keyof BuilderFilters) => {
    const a = b.fx[k];
    return a.length ? (a.length <= 2 ? a.map((x) => (k === 'year' ? fa(x) : x)).join('، ') : fa(a.length) + ' مورد') : 'همه';
  };
  const anyF = b.fx.src.length + b.fx.year.length + b.fx.diff.length > 0;
  const chapters = av?.chapters ?? [];
  const topics = chapters.find((c) => c.name === b.chapter)?.topics ?? [];
  const summary: [string, string][] = [
    ['نام آزمون', b.name || '—'],
    ['مقطع', combo ? COMBO_GRADE : b.grades.join('، ')],
    [b.lessons.length > 1 ? 'درس‌ها' : 'درس', b.lessons.join('، ') || '—'],
    ['فصل / موضوع', [single ? b.chapter : '', single ? b.topic : ''].filter(Boolean).join(' · ') || 'همه'],
    ['زمان استاندارد', dur(std)],
  ];
  const fparts = [
    b.fx.src.length && 'منبع: ' + (b.fx.src.length > 1 ? fa(b.fx.src.length) + ' مورد' : b.fx.src[0]),
    b.fx.year.length && 'سال: ' + (b.fx.year.length > 1 ? fa(b.fx.year.length) + ' مورد' : fa(b.fx.year[0]!)),
    b.fx.diff.length && 'دشواری: ' + b.fx.diff.join('، '),
  ].filter(Boolean) as string[];
  if (fparts.length) summary.push(['فیلترها', fparts.join(' · ')]);

  const chk = (on: boolean, round: boolean) => (
    <View style={{ width: round ? 20 : 18, height: round ? 20 : 18, borderRadius: round ? 10 : 6, backgroundColor: on ? C.pink : '#fff', borderWidth: 1.5, borderColor: on ? C.pink : 'rgba(42,31,45,.22)', alignItems: 'center', justifyContent: 'center' }}>
      {on ? <Icon name="check" size={14} color="#fff" w={700} /> : null}
    </View>
  );
  const pill = (label: string, on: boolean, onPress: () => void) => (
    <Press key={label} onPress={onPress} scale={0.96} style={{ height: 34, paddingHorizontal: 14, borderRadius: 17, justifyContent: 'center', backgroundColor: on ? 'rgba(194,49,116,.12)' : '#fff', ...(on ? { borderWidth: 1, borderColor: 'rgba(194,49,116,.25)' } : shadow(2, 8, 'rgb(110,60,100)', 0.06)) }}>
      <T s={13} w={600} c={on ? C.pinkDark : C.ink}>{label}</T>
    </Press>
  );

  return (
    <View style={{ flex: 1 }}>
      <View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: 'rgba(42,31,45,.14)', alignSelf: 'center', marginTop: 8 }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 14, paddingHorizontal: 20 }}>
        <View style={{ flex: 1 }}>
          <T s={19} w={800}>ساخت آزمون</T>
          <T s={12} c={C.text2} style={{ marginTop: 1 }}>مرحله‌ی {fa(b.step)} از ۳ · {['', 'نام و هدف', 'درس و مبحث', 'تعداد سؤال'][b.step]}</T>
        </View>
        <CloseBtn onPress={() => set({ sheet: null })} />
      </View>
      <View style={{ flexDirection: 'row', gap: 5, paddingTop: 14, paddingHorizontal: 20, paddingBottom: 2 }}>
        {[1, 2, 3].map((i) => (
          <View key={i} style={{ flex: 1, height: 4, borderRadius: 4, backgroundColor: i <= b.step ? C.pink : 'rgba(194,49,116,.12)' }} />
        ))}
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, paddingTop: 16 }} keyboardShouldPersistTaps="handled">
        {b.step === 1 ? (
          <View style={{ gap: 14 }}>
            <View style={{ gap: 6 }}>
              <T s={13} w={600} c={C.text2}>نام آزمون</T>
              <Input value={b.name} onChangeText={(v) => (upd({ name: v }), setErr({}))} placeholder="مثلاً مرور فصل تنظیم عصبی" style={{ backgroundColor: '#fff' }} error={!!err.name} />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T s={12} c={C.errText}>{err.name ?? ''}</T>
                <T s={12} c={C.muted}>{fa(b.name.length)} / ۴۰</T>
              </View>
            </View>
            <Field label={<T s={13} w={600} c={C.text2}>توضیح آزمون <T s={13} c={C.muted}>(برای خودت)</T></T>} error={err.goal}>
              <Input value={b.goal} onChangeText={(v) => (upd({ goal: v }), setErr({}))} multiline placeholder="مثلاً آمادگی برای امتحان کلاسی شنبه" size={14.5} style={{ backgroundColor: '#fff' }} error={!!err.goal} />
            </Field>
          </View>
        ) : null}

        {b.step === 2 ? (
          <View style={{ gap: 18 }}>
            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
                <T s={13} w={600} c={C.text2} style={{ flex: 1 }}>مقطع <T s={13} c={C.muted}>· می‌تونی چند مقطع انتخاب کنی</T></T>
                {combo ? <View style={{ backgroundColor: 'rgba(218,191,234,.45)', paddingVertical: 3, paddingHorizontal: 10, borderRadius: 9 }}><T s={12} w={700} c={C.lilacInk}>ترکیبی</T></View> : null}
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {GRADES.map((g) => {
                  const on = b.grades.includes(g);
                  return (
                    <Press
                      key={g}
                      onPress={() => {
                        const ng = on ? b.grades.filter((x) => x !== g) : [...b.grades, g];
                        if (!ng.length) return toast('حداقل یه مقطع لازمه');
                        upd({ grades: GRADES.filter((x) => ng.includes(x)) });
                      }}
                      style={{ flex: 1, alignItems: 'center', gap: 2, paddingTop: 12, paddingBottom: 10, paddingHorizontal: 6, borderRadius: 18, backgroundColor: '#fff', ...(on ? { borderWidth: 1.5, borderColor: C.pink, ...shadow(6, 16, C.pink, 0.12) } : shadow(4, 14, 'rgb(110,60,100)', 0.06)) }}
                    >
                      <View style={{ position: 'absolute', top: 8, right: 8 }}>{chk(on, false)}</View>
                      <T s={15} w={800} style={{ marginTop: 6 }}>{g}</T>
                      <T s={11.5} c={on ? C.pinkDark : C.muted}>{b.lessons.length && av ? fa(av.byGrade[g] ?? 0) : '—'} سؤال</T>
                    </Press>
                  );
                })}
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12, backgroundColor: 'rgba(194,49,116,.06)' }}>
                <T s={12.5} c={C.text2} style={{ flex: 1 }} numberOfLines={1}>{combo ? 'هر سه مقطع · ترکیبی' : b.grades.join(' + ')}</T>
                <T s={12.5} w={800} c={C.pinkDark}>جمع {b.lessons.length && av ? fa(total) : '—'} سؤال</T>
              </View>
            </View>
            <View style={{ gap: 6 }}>
              <T s={13} w={600} c={C.text2}>درس <T s={13} c={C.muted}>· می‌تونی چند درس انتخاب کنی</T></T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {lessonsAll.map((l) => {
                  const on = b.lessons.includes(l);
                  const lc = lessonColor(l);
                  return (
                    <Press key={l} onPress={() => (upd({ lessons: on ? b.lessons.filter((x) => x !== l) : [...b.lessons, l], chapter: '', topic: '' }), setErr({}))} style={{ width: '48.5%', flexGrow: 1, height: 56, paddingHorizontal: 12, borderRadius: 16, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', gap: 10, ...(on ? { borderWidth: 1.5, borderColor: C.pink, ...shadow(6, 16, C.pink, 0.12) } : shadow(4, 14, 'rgb(110,60,100)', 0.06)) }}>
                      <Tile3D size={34} radius={11} icon={lc.icon} iconSize={19} bg={lc.bg} fg={lc.fg} />
                      <T s={14} w={600} style={{ flex: 1 }}>{l}</T>
                      {chk(on, true)}
                    </Press>
                  );
                })}
              </View>
              {err.lesson ? <T s={12} c={C.errText}>{err.lesson}</T> : null}
            </View>
            {b.lessons.length > 1 ? (
              <View style={{ backgroundColor: 'rgba(218,191,234,.35)', borderRadius: 12, paddingVertical: 9, paddingHorizontal: 12 }}>
                <T s={12.5} c={C.lilacInk} lh={1.8}>{'آزمون ترکیبی از ' + b.lessons.join('، ') + ' · سؤال‌ها از همه‌ی فصل‌های این درس‌ها و به نسبت مساوی میان.'}</T>
              </View>
            ) : null}
            {single ? (
              <View style={{ gap: 6 }}>
                <T s={13} w={600} c={C.text2}>فصل <T s={13} c={C.muted}>(اختیاری)</T></T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {pill('همه‌ی فصل‌ها', !b.chapter, () => upd({ chapter: '', topic: '' }))}
                  {chapters.map((c) => pill(c.name, b.chapter === c.name, () => upd({ chapter: c.name, topic: '' })))}
                </View>
              </View>
            ) : null}
            {single && b.chapter && topics.length ? (
              <View style={{ gap: 6 }}>
                <T s={13} w={600} c={C.text2}>موضوع <T s={13} c={C.muted}>(اختیاری)</T></T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {pill('همه', !b.topic, () => upd({ topic: '' }))}
                  {topics.map((t) => pill(t, b.topic === t, () => upd({ topic: t })))}
                </View>
              </View>
            ) : null}
            {b.lessons.length ? (
              <View style={{ gap: 14 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
                  <T s={15} w={800} style={{ flex: 1 }}>فیلترهای بیشتر <T s={12} w={500} c={C.muted}>(اختیاری)</T></T>
                  {anyF ? <Press onPress={() => upd({ fx: FX0() })}><T s={13} w={700} c={C.pink}>پاک کردن همه</T></Press> : null}
                </View>
                <View style={{ gap: 8 }}>
                  {(['src', 'year', 'diff'] as const).map((k) => {
                    const on = b.fx[k].length > 0;
                    return (
                      <Press key={k} onPress={() => setPage(k)} scale={0.99} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54, paddingHorizontal: 16, borderRadius: 18, backgroundColor: '#fff', borderWidth: on ? 1.5 : 1, borderColor: on ? 'rgba(194,49,116,.35)' : 'rgba(42,31,45,.07)' }}>
                        <T s={15} w={600} style={{ flex: 1 }}>{fxLists[k][0]}</T>
                        <T s={12.5} w={on ? 700 : 500} c={on ? C.pink : '#A598A6'} numberOfLines={1} style={{ maxWidth: 150 }}>{sumOf(k)}</T>
                        <Icon name="chevron_left" size={22} color="#A598A6" />
                      </Press>
                    );
                  })}
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        {b.step === 3 ? (
          <View style={{ gap: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 24, paddingVertical: 8 }}>
              <Press onPress={() => upd({ count: Math.max(1, b.count - 1) })} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow(4, 14, 'rgb(110,60,100)', 0.08) }}>
                <Icon name="remove" size={24} />
              </Press>
              <View style={{ alignItems: 'center', minWidth: 90 }}>
                <T s={46} w={800} lh={1.1} c={short ? C.errText : C.ink}>{fa(b.count)}</T>
                <T s={12} c={C.text2}>سؤال</T>
              </View>
              <Press onPress={() => upd({ count: Math.min(50, b.count + 1) })} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow(4, 14, 'rgb(110,60,100)', 0.08) }}>
                <Icon name="add" size={24} />
              </Press>
            </View>
            <Seg items={[5, 10, 20, 30].map((n) => [String(n), fa(n)] as [string, string])} value={String(b.count)} onChange={(v) => upd({ count: +v })} size={13.5} />
            {short ? (
              <View style={{ borderRadius: 18, backgroundColor: 'rgba(242,160,180,.22)', padding: 14 }}>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <Icon name="error" size={18} color="#9A2E48" w={400} />
                  <T s={13.5} w={700} c="#9A2E48">سؤال کافی برای این انتخاب نیست</T>
                </View>
                <T s={12.5} c={C.body2} lh={1.8} style={{ marginTop: 4 }}>برای «{b.topic || b.chapter || b.lessons.join('، ')}» فقط {fa(total)} سؤال توی بانک هست.</T>
                <View style={{ flexDirection: 'row', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
                  {total > 0 ? (
                    <Press onPress={() => upd({ count: total })} style={{ height: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: '#fff', justifyContent: 'center' }}>
                      <T s={12.5} w={600} c="#9A2E48">کاهش به {fa(total)} سؤال</T>
                    </Press>
                  ) : null}
                  {b.topic ? (
                    <Press onPress={() => upd({ topic: '' })} style={{ height: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: '#fff', justifyContent: 'center' }}>
                      <T s={12.5} w={600} c="#9A2E48">حذف فیلتر موضوع</T>
                    </Press>
                  ) : null}
                </View>
              </View>
            ) : null}
            <View style={{ borderRadius: 18, backgroundColor: '#fff', paddingVertical: 2, paddingHorizontal: 16, ...shadow(4, 14, 'rgb(110,60,100)', 0.05) }}>
              {summary.map(([k, v]) => (
                <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(42,31,45,.05)' }}>
                  <T s={13} c={C.text2}>{k}</T>
                  <T s={13} w={600} style={{ flexShrink: 1, textAlign: 'left' }}>{v}</T>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 10, paddingTop: 10, paddingHorizontal: 20, paddingBottom: 38 }}>
        {b.step > 1 ? (
          <Press onPress={() => (upd({ step: (b.step - 1) as 1 | 2 }), setErr({}))} style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow(4, 14, 'rgb(110,60,100)', 0.08) }}>
            <Icon name="arrow_forward" size={22} />
          </Press>
        ) : null}
        <PrimaryBtn label={b.step === 3 ? 'ساخت آزمون' : 'ادامه'} size={15.5} busy={busy} bg={b.step === 3 && short ? '#DCC9D2' : C.pink} onPress={next} style={{ flex: 1 }} />
      </View>

      {page ? (
        <View style={{ position: 'absolute', inset: 0, zIndex: 3, backgroundColor: '#FFFBFD', borderTopLeftRadius: 30, borderTopRightRadius: 30 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 20, paddingHorizontal: 20, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: 'rgba(42,31,45,.08)' }}>
            <Press onPress={() => setPage(null)} style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(194,49,116,.08)', alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="arrow_forward" size={22} color={C.pink} />
            </Press>
            <T s={18} w={800} style={{ flex: 1 }}>{fxLists[page][0]}</T>
            <Press onPress={() => upd({ fx: { ...b.fx, [page]: b.fx[page].length ? [] : [...fxLists[page][1]] } })}>
              <T s={13} w={700} c={C.pink}>{b.fx[page].length ? 'برداشتن همه' : 'انتخاب همه'}</T>
            </Press>
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 6, paddingHorizontal: 20 }}>
            {fxLists[page][1].map((x) => {
              const on = b.fx[page].includes(x);
              const n = av?.facets[page][x] ?? 0;
              return (
                <Press key={x} scale={1} onPress={() => upd({ fx: { ...b.fx, [page]: on ? b.fx[page].filter((y) => y !== x) : [...b.fx[page], x] } })} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 54, borderBottomWidth: 1, borderBottomColor: 'rgba(42,31,45,.06)' }}>
                  <T s={15.5} w={600}>{page === 'year' ? fa(x) : x}</T>
                  <T s={12.5} c="#A598A6" style={{ flex: 1 }}>({fa(n)})</T>
                  <Toggle on={on} />
                </Press>
              );
            })}
          </ScrollView>
          <View style={{ paddingTop: 12, paddingHorizontal: 20, paddingBottom: 38, borderTopWidth: 1, borderTopColor: 'rgba(42,31,45,.06)' }}>
            <PrimaryBtn label={b.fx[page].length ? 'تأیید · ' + fa(total) + ' سؤال' : 'تأیید'} size={15.5} onPress={() => setPage(null)} />
          </View>
        </View>
      ) : null}
    </View>
  );
}
