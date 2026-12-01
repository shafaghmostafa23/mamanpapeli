// Home and the «آزمون‌ها» list.
import React from 'react';
import { Image, ScrollView, View } from 'react-native';
import { C, fa, fmtDT, lessonColor, nf, pct, type AvatarCrop, type ExamSummary } from '@mp/shared';
import { useApp } from '../store';
import { fileUrl } from '../api';
import { Icon, T, Tile3D, shadow } from '../ui/base';
import { Bars, Deco, Glass, Marquee, Press } from '../ui/kit';
import type { DateFilter } from '../store';
import { passFilter } from '../filters';
import { tr } from '../i18n';

/**
 * Position of a photo inside a round frame of `size`: the crop's focal point (x, y in 0..1 of the image)
 * sits at the centre, zoom z ≥ 1 over «cover», clamped so the frame is always filled.
 */
export function cropBox(c: AvatarCrop | null | undefined, size: number) {
  if (!c) return null;
  const k = (size / Math.min(c.w, c.h)) * Math.max(1, c.z);
  const W = c.w * k;
  const H = c.h * k;
  const left = Math.min(0, Math.max(size - W, size / 2 - c.x * W));
  const top = Math.min(0, Math.max(size - H, size / 2 - c.y * H));
  return { position: 'absolute' as const, width: W, height: H, left, top };
}

/** Round photo that respects the chosen crop (falls back to «cover» centred). */
export function CroppedPhoto({ url, crop, size }: { url: string; crop: AvatarCrop | null | undefined; size: number }) {
  const box = cropBox(crop, size);
  return box ? <Image source={{ uri: url }} style={box} /> : <Image source={{ uri: url }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />;
}

export function Avatar({ size, border = 3, font = 18 }: { size: number; border?: number; font?: number }) {
  const { s } = useApp();
  const url = fileUrl(s.me?.avatarUrl);
  const inner = size - border * 2;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: border, borderColor: 'rgba(255,255,255,.95)', backgroundColor: C.lilac, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', ...shadow(6, 18, 'rgb(110,60,100)', 0.12) }}>
      {url ? <CroppedPhoto url={url} crop={s.me?.avatarCrop} size={inner} /> : <T s={font} w={800} c={C.lilacNight}>{s.me?.name.trim()[0] ?? tr('پ')}</T>}
    </View>
  );
}

/** Large empty-state illustration built from the app's own UI: a question card, options, score ring. */
export function EmptyExamsArt({ size = 280 }: { size?: number }) {
  const k = size / 280;
  const opt = (on: boolean, w: number) => (
    <View style={{ height: 22 * k, borderRadius: 11 * k, flexDirection: 'row', alignItems: 'center', gap: 6 * k, paddingHorizontal: 6 * k, backgroundColor: on ? 'rgba(236,224,248,.95)' : 'rgba(255,255,255,.9)', borderWidth: 1, borderColor: on ? '#B892DC' : 'rgba(42,31,45,.06)' }}>
      <View style={{ width: 12 * k, height: 12 * k, borderRadius: 6 * k, backgroundColor: on ? C.lilacDeep : 'rgba(42,31,45,.08)' }} />
      <View style={{ height: 5 * k, width: w * k, borderRadius: 3, backgroundColor: on ? 'rgba(123,82,176,.45)' : 'rgba(42,31,45,.12)' }} />
    </View>
  );
  return (
    <View style={{ width: size, height: size * 0.86, alignSelf: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Deco t={8 * k} l={4 * k} s={70 * k} radius={22 * k} bg="#DABFEA" rot={16} opacity={0.8} />
      <Deco t={150 * k} r={0} s={54 * k} radius={27 * k} bg="#BBE7E1" />
      <Deco b={6 * k} l={30 * k} s={26 * k} radius={7 * k} bg="#FEECC8" rot={45} />
      <Deco t={20 * k} r={40 * k} s={14 * k} radius={4 * k} bg="#F566AA" rot={45} opacity={0.7} />
      {/* question card */}
      <View style={{ position: 'absolute', top: 34 * k, left: 46 * k, width: 176 * k, padding: 12 * k, gap: 7 * k, borderRadius: 22 * k, backgroundColor: 'rgba(255,255,255,.95)', borderWidth: 1, borderColor: C.glassBorder, transform: [{ rotate: '-6deg' }], ...shadow(16, 34, 'rgb(110,60,100)', 0.14) }}>
        <View style={{ flexDirection: 'row', gap: 5 * k }}>
          <View style={{ height: 12 * k, width: 46 * k, borderRadius: 6 * k, backgroundColor: 'rgba(187,231,225,.8)' }} />
          <View style={{ height: 12 * k, width: 30 * k, borderRadius: 6 * k, backgroundColor: 'rgba(254,236,200,.95)' }} />
        </View>
        <View style={{ height: 7 * k, width: '92%', borderRadius: 4, backgroundColor: 'rgba(42,31,45,.16)' }} />
        <View style={{ height: 7 * k, width: '64%', borderRadius: 4, backgroundColor: 'rgba(42,31,45,.16)' }} />
        <View style={{ gap: 5 * k, marginTop: 3 * k }}>
          {opt(false, 70)}
          {opt(true, 96)}
          {opt(false, 56)}
          {opt(false, 82)}
        </View>
      </View>
      {/* score ring badge */}
      <View style={{ position: 'absolute', top: 150 * k, right: 26 * k, width: 84 * k, height: 84 * k, borderRadius: 42 * k, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 7 * k, borderColor: C.pinkSoft, transform: [{ rotate: '8deg' }], ...shadow(14, 28, C.pink, 0.22) }}>
        <T s={19 * k} w={800} lh={1.2}>{tr('۸۵٪')}</T>
        <T s={9 * k} c={C.text2}>{tr('نتیجه')}</T>
      </View>
      {/* pencil tile */}
      <View style={{ position: 'absolute', top: 6 * k, right: 56 * k, transform: [{ rotate: '12deg' }] }}>
        <Tile3D size={50 * k} radius={16 * k} icon="edit_note" iconSize={28 * k} bg={C.pink} fg="#fff" />
      </View>
      {/* timer chip */}
      <View style={{ position: 'absolute', bottom: 24 * k, left: 70 * k, height: 30 * k, paddingHorizontal: 10 * k, borderRadius: 15 * k, flexDirection: 'row', alignItems: 'center', gap: 4 * k, backgroundColor: 'rgba(255,255,255,.95)', ...shadow(8, 18, 'rgb(110,60,100)', 0.1) }}>
        <Icon name="schedule" size={15 * k} color={C.mintDeep} />
        <T s={11 * k} w={700} c={C.mintDeep}>{tr('۱۰:۰۰')}</T>
      </View>
    </View>
  );
}

/** Full empty state: illustration + title + text + big CTA. */
export function EmptyExams({ onBuild, compact }: { onBuild: () => void; compact?: boolean }) {
  const { tx } = useApp();
  return (
    <View style={{ alignItems: 'center', paddingVertical: compact ? 4 : 12, paddingHorizontal: 8 }}>
      <EmptyExamsArt size={compact ? 230 : 280} />
      <T s={compact ? 19 : 21} w={800} center style={{ marginTop: 8, letterSpacing: -0.2 }}>{tx('exams.emptyTitle')}</T>
      <T s={13.5} c={C.text2} lh={1.9} center style={{ marginTop: 6, maxWidth: 300 }}>{tx('exams.emptyBody')}</T>
      <Press onPress={onBuild} scale={0.96} style={{ marginTop: 18, height: 56, alignSelf: 'stretch', borderRadius: 28, backgroundColor: C.pink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, ...shadow(12, 26, C.pink, 0.28) }}>
        <Icon name="add" size={22} color="#fff" w={500} />
        <T s={16} w={800} c="#fff">{tr('ساخت اولین آزمون')}</T>
      </Press>
    </View>
  );
}

function GlassIconBtn({ icon, onPress, dot, label }: { icon: string; onPress: () => void; dot?: boolean; label: string }) {
  return (
    <Press onPress={onPress} accessibilityLabel={label} scale={0.94} style={{ width: 42, height: 42, borderRadius: 21, borderWidth: 1, borderColor: C.glassBorder, backgroundColor: 'rgba(255,255,255,.86)', alignItems: 'center', justifyContent: 'center', ...shadow(6, 18, 'rgb(110,60,100)', 0.07) }}>
      <Icon name={icon} size={22} />
      {dot ? <View style={{ position: 'absolute', top: 9, right: 11, width: 8, height: 8, borderRadius: 4, backgroundColor: C.pinkSoft, borderWidth: 1.5, borderColor: '#fff' }} /> : null}
    </Press>
  );
}

export function Home({ openBuilder, openHelp }: { openBuilder: () => void; openHelp: () => void }) {
  const { s, go, tx } = useApp();
  const hist = s.history ?? [];
  const has = hist.length > 0;
  const last = hist[hist.length - 1];
  const mentor = s.me?.mentor;
  const lastMsg = s.chat[s.chat.length - 1];
  const mUnread = !!lastMsg && lastMsg.fromStudent === false && !lastMsg.read;
  const unread = s.notifs.some((n) => !n.read);
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 110 }} showsVerticalScrollIndicator={false}>
      <View style={{ paddingTop: 8, paddingHorizontal: 22, paddingBottom: 26 }}>
        <Deco t={-30} l={-20} s={120} radius={30} bg="#DABFEA" rot={18} opacity={0.75} />
        <Deco t={44} l={84} s={44} radius={12} bg="#FEECC8" />
        <Deco t={120} l={40} s={14} radius={3} bg="#F566AA" rot={45} opacity={0.7} />
        <Deco t={150} l={120} s={10} radius={5} bg="#BBE7E1" />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <Press onPress={() => go('profile')} accessibilityLabel="پروفایل" scale={0.94}>
            <Avatar size={46} />
          </Press>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Press onPress={() => go('perf')} scale={0.96} style={{ height: 42, paddingHorizontal: 14, borderRadius: 21, borderWidth: 1, borderColor: C.glassBorder, backgroundColor: 'rgba(255,255,255,.86)', flexDirection: 'row', alignItems: 'center', gap: 5, ...shadow(6, 18, 'rgb(110,60,100)', 0.07) }}>
              <Icon name="stars" size={20} color={C.pink} />
              <T s={14} w={800}>{nf(s.me?.points.total ?? 0)}</T>
            </Press>
            <GlassIconBtn icon="help" onPress={openHelp} label={tr('راهنما')} />
            <GlassIconBtn icon="notifications" onPress={() => go('notifs', { notifReturn: 'home' })} dot={unread} label={tr('اعلان‌ها')} />
          </View>
        </View>
        <T s={25} w={800} lh={1.5} style={{ marginTop: 2, maxWidth: 260, letterSpacing: -0.3 }}>{has ? tr('امروز وقت یه آزمون تازه‌ست') : tx('home.emptyTitle')}</T>
        <Press onPress={openBuilder} scale={0.96} style={{ alignSelf: 'flex-start', marginTop: 16, height: 46, paddingHorizontal: 20, borderRadius: 23, backgroundColor: C.pink, flexDirection: 'row', alignItems: 'center', gap: 6, ...shadow(10, 22, C.pink, 0.22) }}>
          <T s={14.5} w={700} c="#fff">{tr('ساخت آزمون')}</T>
          <Icon name="arrow_back" size={19} color="#fff" w={400} />
        </Press>
      </View>

      <View style={{ paddingHorizontal: 20, gap: 26 }}>
        {mentor ? (
          <Press onPress={() => go('mentor')} scale={0.98}>
            <Glass strong style={{ paddingVertical: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <MentorAvatar size={48} font={19} dot={mUnread} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <T s={12} w={700} c={C.pinkDark}>{tx('mentor.title')}</T>
                <T s={15} w={700}>{mentor.name}</T>
                <Marquee s={12.5} w={mUnread ? 700 : 400} c={mUnread ? C.pinkDark : C.text2} style={{ marginTop: 2 }}>
                  {lastMsg ? (lastMsg.fromStudent ? tr('تو: ') : '') + lastMsg.text : tr('پیام بده')}
                </Marquee>
              </View>
              <Icon name="chevron_left" size={20} color={C.faint} />
            </Glass>
          </Press>
        ) : null}
        {has && last ? (
          <Press onPress={() => go('exams')} scale={0.98}>
            <Glass strong radius={24} style={{ padding: 18, gap: 14 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <T s={13} w={600} c={C.text2}>{tr('آخرین آزمون · ')}{fmtDT(last.finishedAt)}</T>
                <Icon name="chevron_left" size={20} color={C.faint} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Marquee s={17} w={700}>{last.name}</Marquee>
                  <T s={12.5} c={C.text2} style={{ marginTop: 2 }}>{last.lessons.join('، ')}</T>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <T s={28} w={800} lh={1.15}>{pct(last.neg)}</T>
                  <T s={11} c={C.text2}>{last.kind === 'desc' ? tr('درصد') : tr('با نمره منفی')}</T>
                </View>
              </View>
              <Bars parts={[{ w: (last.c / last.n) * 100, c: C.mintBar }, { w: (last.w / last.n) * 100, c: C.wrongBar }, { w: (last.b / last.n) * 100, c: C.blankBar }]} />
              <View style={{ flexDirection: 'row', gap: 14 }}>
                <T s={12} c={C.mintInk}>{tr('صحیح ')}{fa(last.c)}</T>
                <T s={12} c="#9A2E48">{tr('غلط ')}{fa(last.w)}</T>
                <T s={12} c={C.blankInk}>{tr('نزده ')}{fa(last.b)}</T>
              </View>
            </Glass>
          </Press>
        ) : (
          <Glass strong radius={28} style={{ padding: 18 }}>
            <EmptyExams onBuild={openBuilder} compact />
          </Glass>
        )}
      </View>
    </ScrollView>
  );
}

export function MentorAvatar({ size, font, dot, border = 2 }: { size: number; font: number; dot?: boolean; border?: number }) {
  const { s } = useApp();
  const m = s.me?.mentor;
  const url = fileUrl(m?.photoUrl);
  return (
    <View style={{ width: size, height: size }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: C.lilac, borderWidth: border, borderColor: '#fff', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
        {url ? <Image source={{ uri: url }} style={{ width: '100%', height: '100%' }} /> : <T s={font} w={800} c={C.lilacNight}>{m?.ini ?? tr('؟')}</T>}
      </View>
      {dot ? <View style={{ position: 'absolute', top: -1, left: -1, width: 13, height: 13, borderRadius: 7, backgroundColor: C.pinkSoft, borderWidth: 2, borderColor: '#fff' }} /> : null}
    </View>
  );
}

/** Chips for active filters with a remove ×. */
export function FilterChips({ chips }: { chips: { label: string; onRemove: () => void }[] }) {
  if (!chips.length) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginBottom: 12 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 6, paddingVertical: 2 }}>
      {chips.map((c) => (
        <Press key={c.label} onPress={c.onRemove} scale={0.96} style={{ height: 34, paddingLeft: 8, paddingRight: 12, borderRadius: 17, backgroundColor: 'rgba(194,49,116,.12)', flexDirection: 'row', alignItems: 'center', gap: 3 }}>
          <T s={13} w={600} c={C.pinkDark}>{c.label}</T>
          <Icon name="close" size={15} color={C.pinkDark} w={500} />
        </Press>
      ))}
    </ScrollView>
  );
}

export function FilterBtn({ count, onPress, label = 'فیلتر', icon = 'tune' }: { count: number; onPress: () => void; label?: string; icon?: string }) {
  const act = count > 0;
  return (
    <Press onPress={onPress} scale={0.96} style={{ height: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: act ? C.ink : '#fff', flexDirection: 'row', alignItems: 'center', gap: 5, ...(act ? {} : shadow(2, 8, 'rgb(110,60,100)', 0.06)) }}>
      <Icon name={icon} size={18} color={act ? '#fff' : C.ink} w={400} />
      <T s={13} w={600} c={act ? '#fff' : C.ink}>{label}{act ? ' · ' + fa(count) : ''}</T>
    </Press>
  );
}

export function Exams({ openBuilder, fx, chips, openFilter }: { openBuilder: () => void; fx: DateFilter; chips: { label: string; onRemove: () => void }[]; openFilter: () => void }) {
  const { s, set, openReview } = useApp();
  const hist = s.history ?? [];
  const list = hist.filter((x) => passFilter(x, fx)).reverse();
  if (s.history && !hist.length)
    return (
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingTop: 6, paddingHorizontal: 20, paddingBottom: 110 }} showsVerticalScrollIndicator={false}>
        <T s={27} w={800} style={{ letterSpacing: -0.3 }}>{tr('آزمون‌ها')}</T>
        <View style={{ flex: 1, justifyContent: 'center', paddingTop: 10 }}>
          <EmptyExams onBuild={openBuilder} />
        </View>
      </ScrollView>
    );
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 6, paddingHorizontal: 20, paddingBottom: 110, gap: 20 }} showsVerticalScrollIndicator={false}>
      <T s={27} w={800} style={{ letterSpacing: -0.3 }}>{tr('آزمون‌ها')}</T>
      <Press onPress={openBuilder} scale={0.98}>
        <Glass strong radius={26} style={{ padding: 20, flexDirection: 'row', alignItems: 'center', gap: 14, overflow: 'hidden' }}>
          <Deco t={-22} l={-18} s={90} radius={24} bg="#DABFEA" rot={18} opacity={0.7} />
          <Deco b={14} l={86} s={16} radius={4} bg="#FEECC8" rot={45} />
          <View style={{ flex: 1 }}>
            <T s={18} w={800}>{tr('آزمون جدید بساز')}</T>
            <T s={13} c={C.text2} lh={1.8} style={{ marginTop: 4 }}>{tr('درس، فصل و تعداد سؤال رو انتخاب کن')}</T>
          </View>
          <Tile3D size={52} radius={26} icon="add" iconSize={28} bg={C.pink} fg="#fff" />
        </Glass>
      </Press>
      <View>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10, gap: 8 }}>
          <T s={16} w={700} style={{ flex: 1 }}>{tr('آزمون‌های من')}</T>
          <T s={12.5} c={C.text2}>{fa(hist.length)} {tr(' آزمون')}</T>
          <FilterBtn count={chips.length} onPress={openFilter} />
        </View>
        <FilterChips chips={chips} />
        {hist.length ? (
          <View style={{ gap: 10 }}>
            {list.map((x) => (
              <ExamCard key={x.id} x={x} onMore={() => set({ sheet: 'exMore', exSel: x.id })} onLessons={() => set({ sheet: 'exLessons', exSel: x.id })} onOpen={() => openReview(x.id)} />
            ))}
            {!list.length ? <T s={13} c={C.text2} center style={{ paddingVertical: 30, paddingHorizontal: 20 }}>{tr('آزمونی با این فیلتر نیست.')}</T> : null}
          </View>
        ) : (
          <T s={13.5} c={C.text2} center lh={1.9} style={{ paddingVertical: 40, paddingHorizontal: 20 }}>{tr('هنوز آزمونی نساختی. اولین آزمونت رو از کارت بالا بساز.')}</T>
        )}
      </View>
    </ScrollView>
  );
}

function ExamCard({ x, onMore, onLessons, onOpen }: { x: ExamSummary; onMore: () => void; onLessons: () => void; onOpen: () => void }) {
  const single = x.lessons.length < 2;
  const lc = lessonColor(x.lessons[0]);
  return (
    <Glass style={{ paddingVertical: 14, paddingHorizontal: 16, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Marquee s={15} w={800}>{x.name}</Marquee>
          {x.goal ? <Marquee s={12.5} c={C.text2} style={{ marginTop: 2 }}>{x.goal}</Marquee> : null}
        </View>
        <Press onPress={onMore} accessibilityLabel="بیشتر" style={{ width: 32, height: 32, marginTop: -4, marginLeft: -6, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="more_horiz" size={22} color={C.text2} w={400} />
        </Press>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        {single ? (
          <View style={{ height: 28, paddingHorizontal: 10, borderRadius: 14, backgroundColor: lc.bg, justifyContent: 'center' }}>
            <T s={12.5} w={700} c={lc.fg}>{x.lessons[0]}</T>
          </View>
        ) : (
          <Press onPress={onLessons} scale={0.96} style={{ height: 28, paddingLeft: 8, paddingRight: 10, borderRadius: 14, backgroundColor: 'rgba(194,49,116,.1)', flexDirection: 'row', alignItems: 'center', gap: 3 }}>
            <T s={12.5} w={700} c={C.pinkDark}>{fa(x.lessons.length)} {tr(' درس')}</T>
            <Icon name="chevron_left" size={17} color={C.pinkDark} w={400} />
          </Press>
        )}
        <View style={{ height: 28, paddingHorizontal: 10, borderRadius: 14, backgroundColor: 'rgba(42,31,45,.05)', justifyContent: 'center' }}>
          <T s={12.5} w={600} c={C.body2}>{fa(x.n)} {tr(' سؤال')}</T>
        </View>
        <View style={{ height: 28, paddingHorizontal: 10, borderRadius: 14, backgroundColor: x.kind === 'desc' ? 'rgba(187,231,225,.55)' : 'rgba(218,191,234,.4)', justifyContent: 'center' }}>
          <T s={12} w={700} c={x.kind === 'desc' ? C.mintInk : C.lilacInk}>{x.kind === 'desc' ? tr('تشریحی') : x.mode === 'practice' ? tr('تستی · آموزشی') : tr('تستی')}</T>
        </View>
        <T s={12.5} w={800}>{pct(x.neg)}</T>
        <T s={11.5} c={C.muted}>{fmtDT(x.finishedAt)}</T>
      </View>
      <Press onPress={onOpen} scale={0.98} style={{ height: 42, borderRadius: 21, backgroundColor: 'rgba(194,49,116,.08)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
        <T s={14} w={700} c={C.pinkDark}>{tr('مشاهده آزمون')}</T>
        <Icon name="chevron_left" size={18} color={C.pinkDark} w={400} />
      </Press>
    </Glass>
  );
}
