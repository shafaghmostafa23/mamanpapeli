// Splash → Onboarding (3 slides) → Auth (sign-in with mobile + password / sign-up).
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Platform, Pressable, ScrollView, View } from 'react-native';
import { C, DEFAULT_FIELDS, GRADES, GRADUATE, en, jText, type JDate } from '@mp/shared';
import { useApp } from '../store';
import { api, ApiError, fileUrl } from '../api';
import { Icon, T } from '../ui/base';
import { Deco, Field, Glass, Input, PrimaryBtn, Press, RoundBtn, Seg, Sprite } from '../ui/kit';
import { tr } from '../i18n';

export function Splash() {
  const { go, set, tx } = useApp();
  return (
    <View style={{ flex: 1, paddingTop: 20, paddingHorizontal: 28, paddingBottom: 44 }}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20 }}>
        <Deco t={40} r={6} s={54} radius={16} bg="#DABFEA" rot={12} opacity={0.8} />
        <Deco t={110} l={10} s={26} radius={7} bg="#FEECC8" rot={45} />
        <Deco b={70} r={30} s={20} radius={10} bg="#BBE7E1" />
        <Deco b={120} l={40} s={38} radius={12} bg="#FEC4E0" rot={-14} opacity={0.7} />
        <Logo kind="splash" />
        <T s={15} w={500} c={C.text2} center lh={1.9}>{tx('splash.tagline')}</T>
      </View>
      <View style={{ gap: 6 }}>
        <PrimaryBtn label={tx('splash.cta')} onPress={() => go('onb', { onb: { i: 0, mode: 'first', ret: 'home', tick: 1 } })} />
        <Press onPress={() => go('auth', { authMode: 'login' })} style={{ height: 50, alignItems: 'center', justifyContent: 'center' }}>
          <T s={15} w={600}>{tx('splash.login')}</T>
        </Press>
      </View>
    </View>
  );
  void set;
}

/** Logo from the admin's App Experience (falls back to the bundled brand sprite). */
export function Logo({ kind }: { kind: 'splash' | 'auth' | 'prep' | 'loading' }) {
  const { s } = useApp();
  const live = fileUrl(s.config?.assets.logo);
  const dims = { splash: [288, 173, 0], auth: [44, 44, 13], prep: [54, 54, 16], loading: [120, 120, 34] }[kind] as [number, number, number];
  if (live && kind !== 'splash') return <Image source={{ uri: live }} style={{ width: dims[0], height: dims[1], borderRadius: dims[2] }} />;
  if (live) return <Image source={{ uri: live }} style={{ width: 150, height: 150 }} resizeMode="contain" />;
  if (kind === 'splash') return <Sprite w={288} h={173} sheetW={553} x={-36} y={-14.4} style={{ mixBlendMode: 'multiply' }} />;
  if (kind === 'auth') return <Sprite w={44} h={44} sheetW={189.8} x={-132.5} y={-15.7} radius={13} />;
  if (kind === 'prep') return <Sprite w={54} h={54} sheetW={233} x={-162.6} y={-19.3} radius={16} />;
  return <Sprite w={120} h={120} sheetW={517.8} x={-361.4} y={-42.8} radius={34} />;
}

const ONB = [
  { t: tr('آزمون‌سازی در چند ثانیه'), b: tr('درس، فصل و تعداد سؤال رو انتخاب کن؛ مامان پاپلی آزمونت رو از بانک سؤال آماده می‌کنه.'), icon: 'edit_note', ic: '#7B52B0', slot: 'onb1',
    sh: [[30, 26, 110, 30, 14, '#DABFEA'], [210, 40, 56, 16, 0, '#FEECC8'], [60, 230, 34, 17, 0, '#BBE7E1'], [270, 250, 22, 6, 45, '#F566AA'], [150, 270, 70, 20, -12, '#FEC4E0']] },
  { t: tr('آروم و بی‌استرس جواب بده'), b: tr('تایمر کم‌رنگه، هر وقت خواستی بین سؤال‌ها جابه‌جا می‌شی و جوابت رو عوض می‌کنی.'), icon: 'self_improvement', ic: '#2E8478', slot: 'onb2',
    sh: [[40, 220, 100, 50, 0, '#BBE7E1'], [230, 30, 80, 24, 20, '#FEECC8'], [50, 40, 40, 12, -10, '#DABFEA'], [290, 240, 26, 7, 45, '#FEC4E0'], [170, 280, 18, 9, 0, '#F566AA']] },
  { t: tr('پیشرفتت رو ببین'), b: tr('دقت، سرعت و روند هر درس رو جدا دنبال کن و توی گروه رقابتی کنار هم‌کلاسی‌هات بدرخش.'), icon: 'insights', ic: '#A8741A', slot: 'onb3',
    sh: [[200, 210, 120, 34, -16, '#FEECC8'], [40, 50, 70, 35, 0, '#FEC4E0'], [40, 250, 44, 12, 24, '#DABFEA'], [280, 40, 30, 8, 45, '#BBE7E1'], [160, 30, 16, 4, 45, '#F566AA']] },
] as const;

export function Onboarding() {
  const { s, set, go, tx } = useApp();
  const { i, mode, ret, tick } = s.onb;
  const o = ONB[i]!;
  const last = i === ONB.length - 1;
  const help = mode === 'help';
  const done = () => (help ? go(ret) : go('auth', { authMode: 'signup' }));
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    a.setValue(0);
    Animated.timing(a, { toValue: 1, duration: 450, easing: Easing.out(Easing.ease), useNativeDriver: Platform.OS !== 'web' }).start();
  }, [tick, a]);
  const anim = { opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] };
  const img = fileUrl(s.config?.assets[o.slot]);
  const setI = (n: number) => set({ onb: { ...s.onb, i: n, tick: tick + 1 } });
  return (
    <View style={{ flex: 1, paddingTop: 6, paddingHorizontal: 24, paddingBottom: 40 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', height: 44 }}>
        <View style={{ flexDirection: 'row', gap: 5 }}>
          {ONB.map((_, k) => (
            <View key={k} style={{ height: 6, width: k === i ? 22 : 6, borderRadius: 6, backgroundColor: k === i ? C.pink : 'rgba(194,49,116,.18)' }} />
          ))}
        </View>
        <Press onPress={done} style={{ paddingVertical: 8, paddingHorizontal: 4 }}>
          <T s={14} w={600} c={C.text2}>{help ? tr('بستن') : tr('رد شدن')}</T>
        </Press>
      </View>
      <Animated.View style={[{ height: 380, marginTop: 10, borderRadius: 32, backgroundColor: 'rgba(255,255,255,.5)', borderWidth: 1, borderColor: C.glassBorder, overflow: 'hidden' }, anim]}>
        {img ? (
          <Image source={{ uri: img }} style={{ position: 'absolute', inset: 0 }} resizeMode="cover" />
        ) : (
          <>
            {o.sh.map(([t, l, sz, r, rot, bg], k) => (
              <Deco key={k} t={t} l={l} s={sz} radius={r} rot={rot} bg={bg} />
            ))}
            <View style={{ position: 'absolute', top: '50%', left: '50%', marginTop: -66, marginLeft: -66, width: 132, height: 132, borderRadius: 38, backgroundColor: 'rgba(255,255,255,.86)', borderWidth: 1, borderColor: 'rgba(255,255,255,.95)', alignItems: 'center', justifyContent: 'center', shadowColor: 'rgb(110,60,100)', shadowOpacity: 0.12, shadowRadius: 22, shadowOffset: { width: 0, height: 20 } }}>
              <Icon name={o.icon} size={62} color={o.ic} w={300} />
            </View>
          </>
        )}
      </Animated.View>
      <Animated.View style={anim}>
        <T s={26} w={800} lh={1.45} style={{ marginTop: 30, letterSpacing: -0.3 }}>{tx(o.slot + '.t')}</T>
        <T s={15} c={C.text2} lh={1.95} style={{ marginTop: 8 }}>{tx(o.slot + '.b')}</T>
      </Animated.View>
      <View style={{ flex: 1 }} />
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
        <Press onPress={() => i > 0 && setI(i - 1)} style={{ width: 54, height: 54, borderRadius: 27, borderWidth: 1, borderColor: C.glassBorder, backgroundColor: 'rgba(255,255,255,.7)', alignItems: 'center', justifyContent: 'center', opacity: i === 0 ? 0.35 : 1 }}>
          <Icon name="arrow_forward" size={22} />
        </Press>
        <View style={{ flex: 1 }} />
        <PrimaryBtn label={last ? (help ? tr('متوجه شدم') : tr('شروع کنیم')) : tr('بعدی')} icon="arrow_back" size={15} onPress={() => (last ? done() : setI(i + 1))} style={{ paddingHorizontal: 26 }} />
      </View>
    </View>
  );
}

export function Auth({ openBirth, birth }: { openBirth: () => void; birth: JDate | null }) {
  const { s, set, go, signedIn } = useApp();
  const isS = s.authMode === 'signup';
  // «approval»: sign-up = name + phone (an admin approves); sign-in starts with the phone number
  const approval = s.config?.signupMode === 'approval';
  // grades and fields come from the admin (Bank → Structure)
  const grades = s.config?.signupGrades?.length ? s.config.signupGrades : [...GRADES, GRADUATE];
  const fields = s.config?.fields?.length ? s.config.fields : DEFAULT_FIELDS;
  const [f, setF] = useState({ name: '', phone: '', pass: '', pass2: '', grade: '', field: '' });
  const grade = grades.includes(f.grade) ? f.grade : (grades.includes('یازدهم') ? 'یازدهم' : grades[0]!);
  const field = fields.includes(f.field) ? f.field : fields[0]!;
  const [err, setErr] = useState<Record<string, string | undefined>>({});
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  // approval mode: phone → password (has an account) / complete (approved number) ; note = a status card
  const [step, setStep] = useState<'phone' | 'pass' | 'complete'>('phone');
  const [note, setNote] = useState<null | 'sent' | 'pending' | 'rejected' | 'none' | 'exists'>(null);
  const upd = (k: keyof typeof f) => (v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setErr((e) => ({ ...e, [k]: undefined }));
    if (k === 'phone') (setNote(null), approval && !isS && step !== 'complete' && setStep('phone'));
  };
  useEffect(() => setErr((e) => ({ ...e, birth: undefined })), [birth]);
  const phoneErr = (ph: string) => (!ph ? tr('شماره موبایل رو وارد کن.') : !/^09\d{9}$/.test(ph) ? tr('شماره باید ۱۱ رقم باشه و با ۰۹ شروع بشه.') : null);
  const profileErr = (e: Record<string, string>) => {
    if (f.pass.length < 8) e.pass = tr('رمز عبور باید حداقل ۸ کاراکتر باشه.');
    if (f.pass2 !== f.pass) e.pass2 = tr('تکرار رمز با رمز عبور یکی نیست.');
    if (!birth) e.birth = tr('تاریخ تولدت رو انتخاب کن.');
  };
  const fail = (x: unknown) => {
    if (x instanceof ApiError && x.fields) setErr(x.fields);
    else setErr({ [approval && step === 'phone' ? 'phone' : 'pass']: x instanceof ApiError ? x.message : tr('یه مشکلی پیش اومد.') });
  };
  // an approved number: finish sign-up with what the admin already filled in
  const toComplete = (r: { name?: string; grade?: string | null; field?: string | null }) => {
    setF((x) => ({ ...x, name: x.name || r.name || '', grade: r.grade || x.grade, field: r.field || x.field }));
    set({ authMode: 'login' });
    setStep('complete');
    setNote(null);
  };
  const submitApproval = async (ph: string) => {
    if (isS) {
      const e: Record<string, string> = {};
      if (f.name.trim().length < 3) e.name = tr('نام و نام خانوادگیت رو کامل بنویس.');
      const pe = phoneErr(ph);
      if (pe) e.phone = pe;
      if (Object.keys(e).length) return setErr(e);
      const r = await api.request(f.name.trim(), ph);
      if (r.state === 'approved') return toComplete(await api.phone(ph));
      setNote(r.state === 'active' ? 'exists' : r.state === 'rejected' ? 'rejected' : 'sent');
      return;
    }
    if (step === 'phone') {
      const pe = phoneErr(ph);
      if (pe) return setErr({ phone: pe });
      const r = await api.phone(ph);
      if (r.state === 'active') return setStep('pass');
      if (r.state === 'approved') return toComplete(r);
      setNote(r.state === 'none' ? 'none' : r.state === 'rejected' ? 'rejected' : 'pending');
      return;
    }
    if (step === 'pass') {
      if (!f.pass) return setErr({ pass: tr('رمز عبور رو وارد کن.') });
      const r = await api.login(ph, f.pass);
      return signedIn(r.token, r.user, false);
    }
    const e: Record<string, string> = {};
    if (f.name.trim().length < 3) e.name = tr('نام و نام خانوادگیت رو کامل بنویس.');
    profileErr(e);
    if (Object.keys(e).length) return setErr(e);
    const r = await api.complete({ phone: ph, name: f.name.trim(), password: f.pass, password2: f.pass2, birth, grade, field });
    await signedIn(r.token, r.user, true);
  };
  const submit = async () => {
    const ph = en(f.phone).replace(/\s/g, '');
    if (approval) {
      setBusy(true);
      try {
        await submitApproval(ph);
      } catch (x) {
        fail(x);
      } finally {
        setBusy(false);
      }
      return;
    }
    const e: Record<string, string> = {};
    if (isS && f.name.trim().length < 3) e.name = tr('نام و نام خانوادگیت رو کامل بنویس.');
    const pe = phoneErr(ph);
    if (pe) e.phone = pe;
    if (!f.pass) e.pass = tr('رمز عبور رو وارد کن.');
    else if (isS) profileErr(e);
    if (Object.keys(e).length) return setErr(e);
    setBusy(true);
    try {
      const r = isS
        ? await api.signup({ name: f.name.trim(), phone: ph, password: f.pass, password2: f.pass2, birth, grade, field })
        : await api.login(ph, f.pass);
      await signedIn(r.token, r.user, isS);
    } catch (x) {
      fail(x);
    } finally {
      setBusy(false);
    }
  };
  const tab = (mode: 'login' | 'signup') => {
    set({ authMode: mode });
    setErr({});
    setNote(null);
    setStep('phone');
  };
  const completing = approval && step === 'complete';
  // which fields this screen shows
  const showName = isS || completing;
  const showPass = approval ? !isS && step !== 'phone' : true;
  const showProfile = approval ? completing : isS;
  const title = completing ? tr('ثبت‌نامت رو کامل کن') : isS ? (approval ? tr('درخواست عضویت') : tr('حساب جدید بساز')) : tr('خوش برگشتی');
  const sub = completing
    ? tr('شماره‌ات تأیید شده؛ رمز و چند تا اطلاعات ساده و تمومه.')
    : isS
      ? (approval ? tr('اسم و شماره‌ات رو بفرست؛ وقتی تیم مامان پاپلی تأیید کرد، با همین شماره وارد می‌شی.') : tr('چند تا اطلاعات ساده و آماده‌ای.'))
      : approval && step === 'phone' ? tr('شماره موبایلت رو بزن.') : tr('با شماره موبایل و رمز عبورت وارد شو.');
  const cta = busy ? tr('کمی صبر کن…') : completing ? tr('ساخت حساب') : isS ? (approval ? tr('ارسال درخواست') : tr('ثبت‌نام')) : approval && step === 'phone' ? tr('ادامه') : tr('ورود');
  const sup = s.config?.support;
  const cards = {
    sent: ['hourglass_top', C.lilacDeep, 'rgba(218,191,234,.35)', tr('درخواستت ثبت شد'), tr('وقتی تیم مامان پاپلی تأییدت کرد، از «ورود» با همین شماره وارد شو و رمزت رو بساز.'), null],
    pending: ['hourglass_top', C.lilacDeep, 'rgba(218,191,234,.35)', tr('هنوز منتظر تأییدی'), tr('درخواستت ثبت شده و هنوز تأیید نشده. وقتی تأیید شد، همین‌جا با شماره‌ات وارد شو و رمزت رو بساز.'), null],
    rejected: ['block', '#9A2E48', 'rgba(242,160,180,.22)', tr('درخواستت تأیید نشد'), tr('اگه فکر می‌کنی اشتباه شده، به پشتیبانی پیام بده') + (sup?.tg ? tr(' (تلگرام: @') + sup.tg + ')' : '') + '.', null],
    none: ['person_search', '#8A5A10', 'rgba(254,236,200,.6)', tr('این شماره هنوز ثبت نشده'), tr('اول با همین شماره درخواست عضویت بفرست.'), [tr('درخواست عضویت با همین شماره'), () => tab('signup')]],
    exists: ['verified', C.mintDeep, 'rgba(187,231,225,.45)', tr('با این شماره قبلاً ثبت‌نام کردی'), tr('از «ورود» با شماره و رمزت وارد شو.'), [tr('رفتن به ورود'), () => (tab('login'), setStep('pass'))]],
  } as const;
  const card = note ? cards[note] : null;
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 6, paddingHorizontal: 20 }}>
        <RoundBtn onPress={() => (completing ? (setStep('phone'), setNote(null)) : go('splash'))} />
        <Logo kind="auth" />
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 18, paddingHorizontal: 24, paddingBottom: 20 }} keyboardShouldPersistTaps="handled">
        <T s={27} w={800} style={{ letterSpacing: -0.3 }}>{title}</T>
        <T s={14.5} c={C.text2} lh={1.8} style={{ marginTop: 4 }}>{sub}</T>
        {completing ? null : <Seg items={[['login', tr('ورود')], ['signup', approval ? tr('درخواست عضویت') : tr('ثبت‌نام')]]} value={s.authMode} onChange={tab} h={38} size={14} style={{ marginTop: 22 }} />}
        <View style={{ gap: 14, marginTop: 20 }}>
          {showName ? (
            <Field label={tr('نام و نام خانوادگی')} error={err.name}>
              <Input value={f.name} onChangeText={upd('name')} placeholder={tr('مثلاً نازنین رحیمی')} error={!!err.name} />
            </Field>
          ) : null}
          <Field label={tr('شماره موبایل')} error={err.phone}>
            {completing ? (
              <View style={{ height: 52, borderRadius: 14, backgroundColor: 'rgba(42,31,45,.04)', paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <T s={16} w={600} style={{ writingDirection: 'ltr' }}>{f.phone}</T>
                <Icon name="verified" size={20} color={C.mintDeep} />
              </View>
            ) : (
              <Input value={f.phone} onChangeText={upd('phone')} inputMode="numeric" maxLength={11} placeholder={tr('۰۹۱۲۳۴۵۶۷۸۹')} ltr size={16} w={500} error={!!err.phone} style={{ letterSpacing: 0.5 }} />
            )}
          </Field>
          {card ? (
            <View style={{ flexDirection: 'row', gap: 10, padding: 14, borderRadius: 18, backgroundColor: card[2] }}>
              <Icon name={card[0]} size={22} color={card[1]} />
              <View style={{ flex: 1, gap: 4 }}>
                <T s={15} w={800} c={card[1]}>{card[3]}</T>
                <T s={13.5} c={C.body2} lh={1.85}>{card[4]}</T>
                {card[5] ? (
                  <Press onPress={card[5][1]} style={{ alignSelf: 'flex-start', marginTop: 6, height: 38, paddingHorizontal: 14, borderRadius: 19, backgroundColor: '#fff', justifyContent: 'center' }}>
                    <T s={13.5} w={700} c={C.pinkDark}>{card[5][0]}</T>
                  </Press>
                ) : null}
              </View>
            </View>
          ) : null}
          {showPass ? (
            <Field label={completing ? tr('یه رمز عبور برای خودت بساز') : tr('رمز عبور')} error={err.pass}>
              <View style={{ flexDirection: 'row', alignItems: 'center', height: 52, borderRadius: 14, backgroundColor: 'rgba(255,255,255,.75)', borderWidth: 1, borderColor: err.pass ? C.errRing : 'rgba(42,31,45,.07)', paddingRight: 16, paddingLeft: 6 }}>
                <Input value={f.pass} onChangeText={upd('pass')} secureTextEntry={!show} placeholder={tr('حداقل ۸ کاراکتر')} style={{ flex: 1, borderWidth: 0, backgroundColor: 'transparent', paddingHorizontal: 0, height: 50 }} />
                <Pressable onPress={() => setShow(!show)} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name={show ? 'visibility_off' : 'visibility'} size={20} color={C.muted} />
                </Pressable>
              </View>
            </Field>
          ) : null}
          {showProfile ? (
            <>
              <Field label={tr('تکرار رمز عبور')} error={err.pass2}>
                <Input value={f.pass2} onChangeText={upd('pass2')} secureTextEntry={!show} placeholder={tr('رمز رو دوباره بنویس')} error={!!err.pass2} />
              </Field>
              <Field label={tr('تاریخ تولد')} error={err.birth}>
                <Press scale={0.99} onPress={openBirth} style={{ height: 52, borderRadius: 14, backgroundColor: 'rgba(255,255,255,.85)', borderWidth: 1, borderColor: err.birth ? C.errRing : 'rgba(42,31,45,.07)', paddingRight: 16, paddingLeft: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <T s={15.5} c={birth ? C.ink : C.muted}>{birth ? jText(birth) : tr('انتخاب روز، ماه و سال')}</T>
                  <Icon name="calendar_month" size={20} color={C.pinkDark} />
                </Press>
              </Field>
              <Field label={tr('مقطع تحصیلی')} error={err.grade}>
                <Choice items={grades} value={grade} onChange={upd('grade')} />
              </Field>
              <Field label={tr('رشته')} error={err.field}>
                {fields.length > 1 ? (
                  <Choice items={fields} value={field} onChange={upd('field')} />
                ) : (
                  <View style={{ height: 46, borderRadius: 13, backgroundColor: 'rgba(42,31,45,.04)', paddingHorizontal: 16, justifyContent: 'center' }}>
                    <T s={15} w={600}>{field}</T>
                  </View>
                )}
              </Field>
            </>
          ) : !isS && showPass ? (
            <Press onPress={() => set({ sheet: 'forgot' })} style={{ alignSelf: 'flex-start', paddingVertical: 2 }}>
              <T s={13.5} w={600} c={C.lilacDeep}>{tr('رمز عبورت رو فراموش کردی؟')}</T>
            </Press>
          ) : null}
        </View>
      </ScrollView>
      <View style={{ paddingTop: 10, paddingHorizontal: 24, paddingBottom: 40 }}>
        <PrimaryBtn label={cta} busy={busy} onPress={submit} disabled={busy || (isS && note != null && note !== 'none')} />
      </View>
    </View>
  );
}
/** Segmented choice for up to 4 short items; longer lists wrap as chips so nothing gets squeezed. */
export function Choice({ items, value, onChange }: { items: string[]; value: string; onChange: (v: string) => void }) {
  if (items.length <= 4) return <Seg items={items.map((g) => [g, g] as [string, string])} value={value} onChange={onChange} size={items.length > 3 ? 12.5 : 13.5} style={{ borderRadius: 13 }} />;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {items.map((g) => {
        const on = g === value;
        return (
          <Press key={g} onPress={() => onChange(g)} scale={0.96} style={{ height: 38, paddingHorizontal: 14, borderRadius: 19, justifyContent: 'center', backgroundColor: on ? C.pink : 'rgba(255,255,255,.85)', borderWidth: 1, borderColor: on ? C.pink : 'rgba(42,31,45,.08)' }}>
            <T s={13.5} w={600} c={on ? '#fff' : C.ink}>{g}</T>
          </Press>
        );
      })}
    </View>
  );
}
export { Glass };
