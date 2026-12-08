// Profile, change-request, password, mentor chat and notifications.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, Linking, PanResponder, Platform, ScrollView, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { C, DEFAULT_FIELDS, GRADES, GRADUATE, ago, daysAgo, fa, fmtDT, jText, nf, type JDate } from '@mp/shared';
import { useApp } from '../store';
import { api, ApiError, setToken } from '../api';
import { Icon, T, Tile3D, shadow } from '../ui/base';
import { Deco, Field, Glass, Header, Input, PrimaryBtn, Press, Seg } from '../ui/kit';
import { Avatar, CroppedPhoto, MentorAvatar } from './Home';
import { fileUrl } from '../api';
import type { AvatarCrop } from '@mp/shared';
import { Choice } from './Entry';
import { tr } from '../i18n';
import { installKind } from '../install';
import { enablePush, pushState, type PushState } from '../push';

function Row({ hue, fg, icon, label, onPress, color = C.ink, last }: { hue: [number, number]; fg: string; icon: string; label: string; onPress: () => void; color?: string; last?: boolean }) {
  return (
    <Press onPress={onPress} scale={0.99} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: last ? 0 : 1, borderBottomColor: 'rgba(42,31,45,.05)' }}>
      <Tile3D size={32} radius={10} icon={icon} iconSize={18} hue={hue} fg={fg} />
      <T s={14} w={600} c={color} style={{ flex: 1 }}>{label}</T>
      {!last ? <Icon name="chevron_left" size={20} color={C.faint} /> : null}
    </Press>
  );
}

export function Profile({ openHelp }: { openHelp: () => void }) {
  const { s, set, go, toast, fail, refreshMe, logout } = useApp();
  const me = s.me!;
  const rq = s.req;
  // crop editor: a new photo (not uploaded yet) or the current one
  const [crop, setCrop] = useState<null | { uri: string; w: number; h: number; asset?: ImagePicker.ImagePickerAsset; init?: AvatarCrop | null }>(null);
  const [busyAv, setBusyAv] = useState(false);
  const pickAvatar = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: false, quality: 0.85 });
    if (r.canceled || !r.assets[0]) return;
    const a = r.assets[0];
    if (a.fileSize && a.fileSize > 5 * 1024 * 1024) return toast(tr('حجم عکس باید کمتر از ۵ مگابایت باشه'));
    if (a.mimeType && !/^image\/(png|jpeg|webp)$/.test(a.mimeType)) return toast(tr('فقط عکس JPG یا PNG'));
    const size = a.width && a.height ? { w: a.width, h: a.height } : await imgSize(a.uri);
    if (!size) return toast(tr('این عکس باز نشد؛ یه عکس دیگه انتخاب کن'));
    setCrop({ uri: a.uri, ...size, asset: a });
  };
  const adjustAvatar = async () => {
    const url = fileUrl(me.avatarUrl);
    if (!url) return pickAvatar();
    const size = me.avatarCrop ? { w: me.avatarCrop.w, h: me.avatarCrop.h } : await imgSize(url);
    if (!size) return toast(tr('عکس باز نشد'));
    setCrop({ uri: url, ...size, init: me.avatarCrop });
  };
  const saveAvatar = async (c: AvatarCrop) => {
    if (!crop || busyAv) return;
    setBusyAv(true);
    try {
      if (crop.asset) {
        const a = crop.asset;
        const fd = new FormData();
        if (Platform.OS === 'web') {
          const blob = await (await fetch(a.uri)).blob();
          fd.append('file', blob, a.fileName ?? 'avatar.jpg');
        } else {
          fd.append('file', { uri: a.uri, name: a.fileName ?? 'avatar.jpg', type: a.mimeType ?? 'image/jpeg' } as unknown as Blob);
        }
        await api.avatar(fd);
      }
      set({ me: await api.avatarCrop(c) });
      setCrop(null);
      toast(crop.asset ? tr('عکس پروفایلت عوض شد') : tr('نمایش عکس ذخیره شد'));
    } catch (e) {
      fail(e);
    } finally {
      setBusyAv(false);
    }
  };
  const openEdit = () => {
    if (rq?.status === 'pending') return toast(tr('یه درخواست در انتظار بررسی داری'));
    go('edit');
  };
  const rows: [string, string, boolean?][] = [
    ['نام', me.name],
    ['شماره موبایل', fa(me.phone), true],
    ['تاریخ تولد', me.birth],
    ['مقطع تحصیلی', me.grade],
    ['رشته تحصیلی', me.field],
    ['مدرسه', me.school || '—'],
  ];
  const rv = rq
    ? rq.status === 'pending'
      ? { bg: 'rgba(254,236,200,.8)', fg: C.warningText, icon: 'hourglass_top', label: tr('در انتظار تأیید مشاور'), note: tr('ثبت‌شده: ') + fmtDT(rq.at) }
      : rq.status === 'approved'
        ? { bg: 'rgba(187,231,225,.55)', fg: '#226A60', icon: 'verified', label: tr('درخواستت تأیید و اعمال شد'), note: tr('تأییدشده توسط مشاور') }
        : { bg: 'rgba(242,160,180,.25)', fg: '#9A2E48', icon: 'cancel', label: tr('درخواستت رد شد'), note: tr('دلیل: ') + (rq.reason ?? '') }
    : null;
  return (
    <View style={{ flex: 1 }}>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 6, paddingHorizontal: 20, paddingBottom: 40, gap: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Press onPress={() => go('home')} style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: C.glassBorder, backgroundColor: 'rgba(255,255,255,.86)', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="arrow_forward" size={21} />
        </Press>
        <T s={17} w={700}>{tr('پروفایل')}</T>
      </View>
      <View style={{ alignItems: 'center', paddingBottom: 4 }}>
        <Deco t={0} r={70} s={30} radius={9} bg="#FEECC8" rot={18} />
        <Deco t={40} l={76} s={14} radius={7} bg="#BBE7E1" />
        <View style={{ width: 92, height: 92 }}>
          <Avatar size={92} border={4} font={34} />
          <Press onPress={pickAvatar} accessibilityLabel="تغییر عکس" style={{ position: 'absolute', bottom: 0, left: 0, width: 32, height: 32, borderRadius: 16, backgroundColor: C.pink, borderWidth: 3, borderColor: C.appBg, alignItems: 'center', justifyContent: 'center', ...shadow(4, 10, C.pink, 0.3) }}>
            <Icon name="photo_camera" size={16} color="#fff" w={400} />
          </Press>
        </View>
        {me.avatarUrl ? (
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            <Press onPress={adjustAvatar} style={{ height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: 'rgba(194,49,116,.08)', flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Icon name="crop" size={16} color={C.pinkDark} />
              <T s={12.5} w={700} c={C.pinkDark}>{tr('تنظیم نمایش عکس')}</T>
            </Press>
            <Press onPress={pickAvatar} style={{ height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: 'rgba(42,31,45,.05)', flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Icon name="photo_camera" size={16} color={C.body2} />
              <T s={12.5} w={700} c={C.body2}>{tr('عکس جدید')}</T>
            </Press>
          </View>
        ) : (
          <T s={11.5} c={C.text2} style={{ marginTop: 8 }}>{tr('عکس پروفایل اضافه کن · JPG یا PNG تا ۵ مگابایت')}</T>
        )}
        <T s={21} w={800} style={{ marginTop: 12 }}>{me.name}</T>
        <T s={12.5} c={C.text2} style={{ marginTop: 2 }}>{me.grade} · {me.field} · <T s={12.5} c={C.text2} style={{ writingDirection: 'ltr' }}>{me.code}</T></T>
      </View>
      <Glass style={{ paddingVertical: 14, paddingHorizontal: 16, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
          <T s={15} w={800}>{tr('امتیازهای من')}</T>
          <T s={11.5} c={C.muted}>{tr('کل = دقت + سرعت')}</T>
        </View>
        <View style={{ gap: 6 }}>
          {[
            ['target', 'rgba(218,191,234,.38)', C.lilacDeep, C.lilacNight, me.points.acc, tr('امتیاز دقت')],
            ['speed', 'rgba(187,231,225,.45)', C.mintDeep, C.mintInk, me.points.spd, tr('امتیاز سرعت')],
            ['stars', 'rgba(254,196,224,.45)', C.pink, '#8E1F52', me.points.total, tr('امتیاز کل')],
          ].map(([icon, bg, ic, vc, v, l]) => (
            <View key={icon as string} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, backgroundColor: bg as string, paddingVertical: 10, paddingHorizontal: 12 }}>
              <Icon name={icon as string} size={21} color={ic as string} />
              <T s={13.5} w={600} c={vc as string} style={{ flex: 1 }}>{l}</T>
              <T s={17} w={800} c={vc as string}>{nf(v as number)}</T>
            </View>
          ))}
        </View>
      </Glass>
      {rv && rq ? (
        <View style={{ borderRadius: 22, backgroundColor: rv.bg, paddingVertical: 14, paddingHorizontal: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name={rv.icon} size={19} color={rv.fg} w={400} />
            <T s={14} w={700} c={rv.fg} style={{ flex: 1 }}>{rv.label}</T>
          </View>
          <T s={12} c={C.body2} lh={1.8} style={{ marginTop: 4 }}>{rv.note}</T>
          <View style={{ gap: 6, marginTop: 10 }}>
            {rq.changes.map((c) => (
              <View key={c.key} style={{ backgroundColor: 'rgba(255,255,255,.7)', borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12 }}>
                <T s={12.5} lh={1.8}>
                  <T s={12.5} c={C.text2}>{c.label}: </T>
                  <T s={12.5} c={C.muted} style={{ textDecorationLine: 'line-through' }}>{c.from}</T>
                  <T s={12.5} c={C.text2}> ← </T>
                  <T s={12.5} w={700}>{c.to}</T>
                </T>
              </View>
            ))}
          </View>
          {rq.status === 'pending' ? (
            <Press
              onPress={async () => {
                try {
                  await api.cancelProfileRequest();
                  set({ req: null });
                  toast(tr('درخواست لغو شد'));
                } catch (e) {
                  fail(e);
                }
              }}
              style={{ marginTop: 8, paddingVertical: 4, alignSelf: 'flex-start' }}
            >
              <T s={12.5} w={600} c={C.warningText}>{tr('لغو درخواست')}</T>
            </Press>
          ) : null}
        </View>
      ) : null}
      <View>
        <T s={12.5} w={600} c={C.text2} style={{ paddingHorizontal: 6, paddingBottom: 8 }}>{tr('اطلاعات شخصی')}</T>
        <Glass style={{ overflow: 'hidden' }}>
          {rows.map(([l, v, locked]) => (
            <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 13, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: 'rgba(42,31,45,.05)' }}>
              <T s={13.5} c={C.text2} style={{ flex: 1 }}>{l}</T>
              <T s={14} w={600} style={{ writingDirection: locked ? 'ltr' : 'rtl' }}>{v}</T>
              {locked ? <Icon name="lock" size={16} color={C.faint} /> : null}
            </View>
          ))}
          <Press onPress={openEdit} scale={0.99} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14, paddingHorizontal: 16, opacity: rq?.status === 'pending' ? 0.45 : 1 }}>
            <T s={14} w={600} c={C.lilacDeep} style={{ flex: 1 }}>{tr('درخواست تغییر اطلاعات')}</T>
            <Icon name="chevron_left" size={20} color={C.lilacDeep} />
          </Press>
        </Glass>
      </View>
      <View>
        <T s={12.5} w={600} c={C.text2} style={{ paddingHorizontal: 6, paddingBottom: 8 }}>{tr('حساب')}</T>
        <Glass style={{ overflow: 'hidden' }}>
          <Row hue={[172, 77]} fg={C.mintDeep} icon="key" label={tr('تغییر رمز عبور')} onPress={() => go('pw')} />
          <Row hue={[278, 80]} fg={C.lilacDeep} icon="notifications" label={tr('اعلان‌ها')} onPress={() => go('notifs', { notifReturn: 'profile' })} />
          <Row hue={[40, 92]} fg={C.vanillaInk} icon="help" label={tr('راهنمای اپ')} onPress={openHelp} />
          {installKind() ? <Row hue={[330, 90]} fg={C.pink} icon="install_mobile" label={tr('نصب اپ روی گوشی')} onPress={() => set({ sheet: 'install' })} /> : null}
          <Row hue={[345, 92]} fg="#B23A55" icon="logout" label={tr('خروج از حساب')} color="#B23A55" onPress={() => void logout()} last />
        </Glass>
      </View>
    </ScrollView>
    {crop ? <AvatarCropper src={crop} busy={busyAv} onCancel={() => setCrop(null)} onSave={saveAvatar} /> : null}
    </View>
  );
  void refreshMe;
}

const imgSize = (uri: string) =>
  new Promise<{ w: number; h: number } | null>((res) => Image.getSize(uri, (w, h) => res({ w, h }), () => res(null)));

const FRAME = 248;
/** Drag the photo and zoom to choose which part shows in the round profile picture. */
function AvatarCropper({ src, busy, onCancel, onSave }: { src: { uri: string; w: number; h: number; init?: AvatarCrop | null }; busy: boolean; onCancel: () => void; onSave: (c: AvatarCrop) => void }) {
  const [c, setC] = useState<AvatarCrop>(() => ({ x: src.init?.x ?? 0.5, y: src.init?.y ?? 0.5, z: src.init?.z ?? 1, w: src.w, h: src.h }));
  const ref = useRef(c);
  ref.current = c;
  // keeps the focal point where the frame stays covered
  const clamp = (x: AvatarCrop): AvatarCrop => {
    const k = (FRAME / Math.min(x.w, x.h)) * x.z;
    const hx = FRAME / 2 / (x.w * k);
    const hy = FRAME / 2 / (x.h * k);
    return { ...x, x: Math.min(1 - hx, Math.max(hx, x.x)), y: Math.min(1 - hy, Math.max(hy, x.y)) };
  };
  const start = useRef(c);
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          start.current = ref.current;
        },
        onPanResponderMove: (_, g) => {
          const s0 = start.current;
          const k = (FRAME / Math.min(s0.w, s0.h)) * s0.z;
          setC(clamp({ ...s0, x: s0.x - g.dx / (s0.w * k), y: s0.y - g.dy / (s0.h * k) }));
        },
      }),
    [],
  );
  const zoom = (d: number) => setC((x) => clamp({ ...x, z: Math.round(Math.min(3, Math.max(1, x.z + d)) * 100) / 100 }));
  return (
    <View style={{ position: 'absolute', inset: 0, zIndex: 50, backgroundColor: 'rgba(42,31,45,.92)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }}>
      <T s={18} w={800} c="#fff">{tr('کدوم قسمت عکس دیده بشه؟')}</T>
      <T s={13} c="rgba(255,255,255,.7)" center lh={1.8} style={{ marginTop: 4 }}>{tr('عکس رو بکش و با دکمه‌ها بزرگ و کوچیکش کن.')}</T>
      <View {...pan.panHandlers} style={{ width: FRAME, height: FRAME, borderRadius: FRAME / 2, overflow: 'hidden', marginTop: 22, backgroundColor: '#000', borderWidth: 3, borderColor: '#fff', ...(Platform.OS === 'web' ? ({ cursor: 'grab', touchAction: 'none', userSelect: 'none' } as object) : {}) }}>
        <CroppedPhoto url={src.uri} crop={c} size={FRAME - 6} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 18 }}>
        <Press accessibilityLabel="کوچیک‌تر" onPress={() => zoom(-0.25)} style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(255,255,255,.14)', alignItems: 'center', justifyContent: 'center', opacity: c.z <= 1 ? 0.4 : 1 }}>
          <Icon name="zoom_out" size={22} color="#fff" />
        </Press>
        <T s={14} w={700} c="#fff" style={{ minWidth: 54, textAlign: 'center' }}>{fa(Math.round(c.z * 100))}{tr('٪')}</T>
        <Press accessibilityLabel="بزرگ‌تر" onPress={() => zoom(0.25)} style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(255,255,255,.14)', alignItems: 'center', justifyContent: 'center', opacity: c.z >= 3 ? 0.4 : 1 }}>
          <Icon name="zoom_in" size={22} color="#fff" />
        </Press>
        <Press accessibilityLabel="وسط‌چین" onPress={() => setC((x) => ({ ...x, x: 0.5, y: 0.5, z: 1 }))} style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(255,255,255,.14)', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="restart_alt" size={22} color="#fff" />
        </Press>
      </View>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 26, alignSelf: 'stretch' }}>
        <Press onPress={onCancel} style={{ flex: 1, height: 52, borderRadius: 26, backgroundColor: 'rgba(255,255,255,.14)', alignItems: 'center', justifyContent: 'center' }}>
          <T s={15} w={700} c="#fff">{tr('انصراف')}</T>
        </Press>
        <PrimaryBtn label={tr('ذخیره')} h={52} size={15} busy={busy} onPress={() => onSave(clamp(c))} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

export function EditRequest({ openBirth, birth, setBirth }: { openBirth: () => void; birth: JDate | null; setBirth: (j: JDate | null) => void }) {
  const { s, set, go, toast } = useApp();
  const me = s.me!;
  const [ed, setEd] = useState({ name: me.name, grade: me.grade, field: me.field, school: me.school, note: '' });
  // current values stay selectable even if the admin later removed them
  const uniq = (a: string[]) => [...new Set(a)];
  const grades = uniq([...(s.config?.signupGrades?.length ? s.config.signupGrades : [...GRADES, GRADUATE]), me.grade]);
  const fields = uniq([...(s.config?.fields?.length ? s.config.fields : DEFAULT_FIELDS), me.field]);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setBirth(me.birthJ), []); // eslint-disable-line react-hooks/exhaustive-deps
  const upd = (k: keyof typeof ed) => (v: string) => {
    setEd((x) => ({ ...x, [k]: v }));
    setErr(null);
  };
  const submit = async () => {
    try {
      const r = await api.sendProfileRequest({ ...ed, birth: birth && jText(birth) !== me.birth ? birth : null });
      set({ req: r });
      go('profile');
      toast(tr('درخواستت برای مشاور فرستاده شد'));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : tr('یه مشکلی پیش اومد.'));
    }
  };
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <Header title={tr('درخواست تغییر اطلاعات')} onBack={() => go('profile')} />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 4, paddingHorizontal: 20, paddingBottom: 20, gap: 14 }} keyboardShouldPersistTaps="handled">
        <View style={{ borderRadius: 18, backgroundColor: 'rgba(218,191,234,.35)', paddingVertical: 12, paddingHorizontal: 14, flexDirection: 'row', gap: 8 }}>
          <Icon name="info" size={18} color={C.lilacNight} />
          <T s={12.5} c={C.lilacNight} lh={1.9} style={{ flex: 1 }}>{tr('تغییرات بعد از تأیید مشاورت اعمال می‌شن. وضعیت درخواست توی پروفایل نشون داده می‌شه.')}</T>
        </View>
        <Field label={tr('شماره موبایل')} hint="شماره موبایل قابل تغییر نیست.">
          <View style={{ height: 52, borderRadius: 14, backgroundColor: 'rgba(42,31,45,.04)', paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <T s={15.5} c={C.muted} style={{ flex: 1, writingDirection: 'ltr' }}>{fa(me.phone)}</T>
            <Icon name="lock" size={17} color={C.muted} />
          </View>
        </Field>
        <Field label={tr('نام و نام خانوادگی')}><Input value={ed.name} onChangeText={upd('name')} /></Field>
        <Field label={tr('تاریخ تولد')}>
          <Press scale={0.99} onPress={openBirth} style={{ height: 52, borderRadius: 14, backgroundColor: 'rgba(255,255,255,.85)', borderWidth: 1, borderColor: 'rgba(42,31,45,.07)', paddingRight: 16, paddingLeft: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <T s={15.5}>{birth ? jText(birth) : me.birth}</T>
            <Icon name="calendar_month" size={20} color={C.pinkDark} />
          </Press>
        </Field>
        <Field label={tr('مقطع تحصیلی')}><Choice items={grades} value={ed.grade} onChange={upd('grade')} /></Field>
        <Field label={tr('رشته')}><Choice items={fields} value={ed.field} onChange={upd('field')} /></Field>
        <Field label={tr('مدرسه')}><Input value={ed.school} onChangeText={upd('school')} /></Field>
        <Field label={tr('توضیح برای مشاور (اختیاری)')}><Input value={ed.note} onChangeText={upd('note')} multiline placeholder={tr('مثلاً: رشته‌ام رو عوض کردم')} size={14.5} /></Field>
        {err ? (
          <View style={{ borderRadius: 14, backgroundColor: 'rgba(242,160,180,.25)', paddingVertical: 10, paddingHorizontal: 14, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Icon name="error" size={18} color="#9A2E48" />
            <T s={13} c="#9A2E48">{err}</T>
          </View>
        ) : null}
      </ScrollView>
      <View style={{ paddingTop: 10, paddingHorizontal: 20, paddingBottom: 40 }}>
        <PrimaryBtn label={tr('ثبت درخواست')} size={15.5} onPress={submit} />
      </View>
    </View>
  );
}

export function Password() {
  const { go, toast } = useApp();
  const [pw, setPw] = useState({ old: '', n: '', c: '' });
  const [err, setErr] = useState<Record<string, string | undefined>>({});
  const rules: [boolean, string][] = [
    [pw.n.length >= 8, 'حداقل ۸ کاراکتر'],
    [/\d|[۰-۹]/.test(pw.n), 'حداقل یک عدد'],
    [!!pw.n && pw.n !== pw.old, 'متفاوت با رمز قبلی'],
  ];
  const upd = (k: keyof typeof pw) => (v: string) => {
    setPw((x) => ({ ...x, [k]: v }));
    setErr((e) => ({ ...e, [k]: undefined }));
  };
  const submit = async () => {
    const e: Record<string, string> = {};
    if (!pw.old) e.old = tr('رمز قبلی رو وارد کن.');
    if (!rules.every((r) => r[0])) e.n = tr('شرایط رمز جدید کامل نیست.');
    if (!pw.c || pw.c !== pw.n) e.c = tr('تأیید رمز با رمز جدید یکی نیست.');
    if (Object.keys(e).length) return setErr(e);
    try {
      const r = await api.password(pw.old, pw.n, pw.c);
      await setToken(r.token);
      go('profile');
      toast(tr('رمز عبورت عوض شد'));
    } catch (x) {
      setErr(x instanceof ApiError && x.fields ? x.fields : { old: x instanceof ApiError ? x.message : 'یه مشکلی پیش اومد.' });
    }
  };
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <Header title={tr('تغییر رمز عبور')} onBack={() => go('profile')} />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 4, paddingHorizontal: 20, paddingBottom: 20, gap: 14 }}>
        <Field label={tr('رمز قبلی')} error={err.old}><Input secureTextEntry value={pw.old} onChangeText={upd('old')} error={!!err.old} /></Field>
        <Field label={tr('رمز جدید')} error={err.n}>
          <Input secureTextEntry value={pw.n} onChangeText={upd('n')} error={!!err.n} />
          <View style={{ gap: 4, marginTop: 4 }}>
            {rules.map(([ok, l]) => (
              <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Icon name={ok ? 'check_circle' : 'radio_button_unchecked'} size={15} color={ok ? C.mintDeep : C.muted} w={400} />
                <T s={12} c={ok ? C.mintDeep : C.muted}>{l}</T>
              </View>
            ))}
          </View>
        </Field>
        <Field label={tr('تأیید رمز جدید')} error={err.c}><Input secureTextEntry value={pw.c} onChangeText={upd('c')} error={!!err.c} /></Field>
      </ScrollView>
      <View style={{ paddingTop: 10, paddingHorizontal: 20, paddingBottom: 40 }}>
        <PrimaryBtn label={tr('ذخیره‌ی رمز جدید')} size={15.5} onPress={submit} />
      </View>
    </View>
  );
}

export function Mentor() {
  const { s, set, go, fail, tx } = useApp();
  const m = s.me?.mentor;
  const [draft, setDraft] = useState('');
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    void api.chatRead().catch(() => {});
    set((st) => ({ chat: st.chat.map((x) => ({ ...x, read: true })) }));
  }, [set]);
  const send = async () => {
    const t = draft.trim();
    if (!t) return;
    setDraft('');
    try {
      const msg = await api.sendChat(t);
      set((st) => ({ chat: [...st.chat, msg] }));
    } catch (e) {
      setDraft(t);
      fail(e);
    }
  };
  if (!m) return null;
  const link = (url: string) => () => void Linking.openURL(url);
  return (
    <KeyboardAvoidingView style={{ flex: 1, minHeight: 0 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Header title={tx('mentor.title')} onBack={() => go('home')} />
      <Glass strong radius={24} style={{ marginHorizontal: 20, padding: 16, gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={shadow(6, 16, 'rgb(110,60,100)', 0.12)}><MentorAvatar size={62} font={24} border={3} /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <T s={17} w={800}>{m.name}</T>
            <T s={12.5} c={C.text2} style={{ marginTop: 2 }}>{m.title}</T>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {m.tg ? (
            <Press onPress={link('https://t.me/' + m.tg)} style={{ flex: 1, height: 44, borderRadius: 14, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, ...shadow(2, 10, 'rgb(110,60,100)', 0.06) }}>
              <Icon name="send" size={18} color="#1E88C7" w={400} />
              <T s={13.5} w={700} c="#1E88C7">{tr('تلگرام')}</T>
            </Press>
          ) : null}
          {m.bale ? (
            <Press onPress={link('https://ble.ir/' + m.bale)} style={{ flex: 1, height: 44, borderRadius: 14, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, ...shadow(2, 10, 'rgb(110,60,100)', 0.06) }}>
              <Icon name="chat" size={18} color={C.mintDeep} w={400} />
              <T s={13.5} w={700} c={C.mintDeep}>{tr('بله')}</T>
            </Press>
          ) : null}
        </View>
      </Glass>
      <T s={12} c={C.muted} center style={{ marginTop: 14, marginBottom: 4 }}>{tx('mentor.note')}</T>
      <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 6, paddingHorizontal: 20, gap: 8 }} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
        {s.chat.map((x) => {
          const mine = x.fromStudent;
          return (
            <View key={x.id} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '80%', gap: 2, alignItems: mine ? 'flex-end' : 'flex-start' }}>
              <View style={{ paddingVertical: 9, paddingHorizontal: 14, borderRadius: 20, ...(mine ? { borderBottomLeftRadius: 6, backgroundColor: C.pink, ...shadow(4, 12, C.pink, 0.2) } : { borderBottomRightRadius: 6, backgroundColor: '#fff', ...shadow(2, 10, 'rgb(110,60,100)', 0.07) }) }}>
                <T s={14} lh={1.85} c={mine ? '#fff' : C.ink}>{x.text}</T>
              </View>
              <T s={10.5} c="#A598A6" style={{ paddingHorizontal: 6 }}>{fmtDT(x.at)}</T>
            </View>
          );
        })}
      </ScrollView>
      <View style={{ paddingTop: 10, paddingHorizontal: 16, paddingBottom: 30, flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: 'rgba(255,249,252,.9)', borderTopWidth: 1, borderTopColor: 'rgba(42,31,45,.05)' }}>
        <Input value={draft} onChangeText={setDraft} onSubmitEditing={send} placeholder={tr('پیام به ') + m.first + '…'} size={14.5} style={{ flex: 1, height: 44, borderRadius: 22, backgroundColor: '#fff', borderColor: 'rgba(42,31,45,.08)' }} returnKeyType="send" />
        <Press onPress={send} accessibilityLabel="ارسال" style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.pink, alignItems: 'center', justifyContent: 'center', opacity: draft.trim() ? 1 : 0.45, ...shadow(6, 14, C.pink, 0.25) }}>
          <Icon name="arrow_upward" size={22} color="#fff" w={500} />
        </Press>
      </View>
    </KeyboardAvoidingView>
  );
}

const PUSH_TEXT: Record<PushState, string> = {
  on: 'اعلان روی این گوشی روشنه؛ اعلان‌های جدید روی گوشیت هم میاد.',
  off: 'اعلان روی گوشیت خاموشه. روشنش کن تا پیام منتور و اعلان‌های جدید رو فوری ببینی.',
  denied: 'اجازه‌ی اعلان بسته شده. از تنظیمات گوشی، اعلان مامان پاپلی رو روشن کن.',
  unsupported: 'این مرورگر اعلان نمی‌گیره. اپ اندروید رو نصب کن یا از Chrome استفاده کن.',
  'ios-install': 'روی آیفون، اول مامان پاپلی رو به صفحه‌ی اصلی اضافه کن و از اون‌جا بازش کن تا بشه اعلان رو روشن کرد.',
};
/** Turning push on for this phone (web / Android app). */
function PushCard() {
  const [st, setSt] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => void pushState().then(setSt).catch(() => setSt('unsupported')), []);
  if (Platform.OS !== 'web' || !st) return null;
  const on = st === 'on';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 18, backgroundColor: on ? 'rgba(187,231,225,.45)' : 'rgba(254,236,200,.7)', marginBottom: 4 }}>
      <Icon name="notifications" size={22} color={on ? C.mintDeep : C.vanillaInk} />
      <T s={12.5} lh={1.8} style={{ flex: 1 }}>{tr(PUSH_TEXT[st])}</T>
      {st === 'off' ? (
        <Press disabled={busy} onPress={async () => { setBusy(true); try { setSt(await enablePush()); } catch { setSt('unsupported'); } finally { setBusy(false); } }} style={{ height: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: C.pink, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.5 : 1 }}>
          <T s={13} w={700} c="#fff">{tr('روشن کردن')}</T>
        </Press>
      ) : null}
    </View>
  );
}

export function Notifs() {
  const { s, set, go } = useApp();
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const unread = s.notifs.filter((n) => !n.read).length;
  const list = s.notifs.filter((n) => tab === 'all' || !n.read);
  const read = (id?: number) => {
    void api.readNotification(id).catch(() => {});
    set((st) => ({ notifs: st.notifs.map((n) => (id == null || n.id === id ? { ...n, read: true } : n)) }));
  };
  const style: Record<string, [string, string]> = {
    reminder: ['rgba(254,196,224,.5)', C.pink],
    rank: ['rgba(254,236,200,.85)', C.vanillaInk],
    request: ['rgba(187,231,225,.55)', C.mintDeep],
    welcome: ['rgba(218,191,234,.5)', C.lilacDeep],
  };
  const when = (at: string) => {
    const mins = Math.round((Date.now() - new Date(at).getTime()) / 60000);
    if (mins < 1) return 'همین الان';
    if (mins < 60) return fa(mins) + ' دقیقه پیش';
    if (mins < 24 * 60 && daysAgo(at) === 0) return fa(Math.round(mins / 60)) + ' ساعت پیش';
    return ago(daysAgo(at));
  };
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <Header
        title={tr('اعلان‌ها')}
        onBack={() => go(s.notifReturn)}
        right={
          <Press onPress={() => read()} style={{ opacity: unread ? 1 : 0.4 }}>
            <T s={13} w={600} c={C.lilacDeep}>{tr('خواندن همه')}</T>
          </Press>
        }
      />
      <View style={{ paddingHorizontal: 20, paddingBottom: 10 }}>
        <Seg items={[['all', tr('همه')], ['unread', tr('خوانده‌نشده') + (unread ? ' (' + fa(unread) + ')' : '')]]} value={tab} onChange={setTab} h={34} />
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 4, paddingHorizontal: 20, paddingBottom: 30, gap: 8 }}>
        <PushCard />
        {list.map((n) => {
          const [ibg, ifg] = style[n.kind] ?? (n.icon === 'cancel' ? ['rgba(242,160,180,.25)', '#9A2E48'] : ['rgba(218,191,234,.5)', C.lilacDeep]);
          return (
            <Press key={n.id} onPress={() => read(n.id)} scale={0.99} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start', padding: 14, borderRadius: 20, borderWidth: 1, borderColor: C.glassBorder, backgroundColor: n.read ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.85)', ...shadow(6, 20, 'rgb(110,60,100)', 0.05) }}>
              <Tile3D size={40} radius={13} icon={n.icon} iconSize={20} bg={n.kind === 'request' && n.icon === 'cancel' ? 'rgba(242,160,180,.25)' : ibg} fg={n.icon === 'cancel' ? '#9A2E48' : ifg} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <T s={14} w={n.read ? 500 : 700} style={{ flex: 1 }}>{n.title}</T>
                  {!n.read ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.pinkSoft }} /> : null}
                </View>
                <T s={12.5} c="#6E5E70" lh={1.8} style={{ marginTop: 2 }}>{n.body}</T>
                <T s={11} c={C.muted} style={{ marginTop: 4 }}>{when(n.at)}</T>
              </View>
            </Press>
          );
        })}
        {!list.length ? (
          <View style={{ alignItems: 'center', paddingVertical: 60, paddingHorizontal: 20 }}>
            <Icon name="done_all" size={40} color={C.mint} />
            <T s={13.5} c={C.text2} center lh={1.9} style={{ marginTop: 6 }}>{tr('همه‌ی اعلان‌ها رو خوندی.')}</T>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}
