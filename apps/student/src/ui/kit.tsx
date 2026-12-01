// Shared components that reproduce the prototype's recurring pieces.
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';

/**
 * Blur on native. On the web `backdrop-filter` makes Safari repaint every frame while lists scroll,
 * so there it's skipped: callers already lay a translucent colour on top.
 */
export function SoftBlur(props: React.ComponentProps<typeof BlurView>) {
  if (Platform.OS === 'web') return null;
  return <BlurView {...props} />;
}
import { C } from '@mp/shared';
import { FAMILY, Icon, T, shadow, type Weight } from './base';

const BRAND = require('../../assets/img/brand-sheet.png');

/** Pressable that shrinks slightly while pressed (CSS `style-active: scale(.97)`). */
export function Press({ onPress, scale = 0.97, style, children, disabled, hitSlop, accessibilityLabel }: { onPress?: () => void; scale?: number; style?: StyleProp<ViewStyle>; children?: React.ReactNode; disabled?: boolean; hitSlop?: number; accessibilityLabel?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={disabled ? undefined : onPress}
      hitSlop={hitSlop}
      style={({ pressed }) => [style, pressed && scale !== 1 ? { transform: [{ scale }] } : null]}
    >
      {children}
    </Pressable>
  );
}

/** Glass card: rgba(255,255,255,.82) + 1px white border + soft lilac shadow. */
export function Glass({ style, children, radius = 22, strong }: { style?: StyleProp<ViewStyle>; children?: React.ReactNode; radius?: number; strong?: boolean }) {
  return (
    <View
      style={[
        {
          borderRadius: radius,
          backgroundColor: C.glass,
          borderWidth: 1,
          borderColor: C.glassBorder,
          ...(strong ? shadow(10, 30, 'rgb(110,60,100)', 0.07) : shadow(6, 20, 'rgb(110,60,100)', 0.05)),
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Primary pink pill button. */
export function PrimaryBtn({ label, onPress, h = 54, icon, iconLeft, bg = C.pink, size = 16, busy, style, disabled, dim }: { label: string; onPress?: () => void; h?: number; icon?: string; iconLeft?: string; bg?: string; size?: number; busy?: boolean; style?: StyleProp<ViewStyle>; disabled?: boolean; dim?: boolean }) {
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      style={[
        { height: h, borderRadius: h / 2, backgroundColor: bg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 20 },
        bg === C.pink && !dim ? shadow(10, 24, C.pink, 0.22) : null,
        // not ready yet: same pink, faded (still tappable so it can explain why)
        dim ? { opacity: 0.45 } : null,
        style,
      ]}
    >
      {busy ? <Spinner /> : null}
      {iconLeft ? <Icon name={iconLeft} size={22} color="#fff" w={400} fill /> : null}
      <T s={size} w={700} c="#fff">{label}</T>
      {icon ? <Icon name={icon} size={20} color="#fff" w={400} /> : null}
    </Press>
  );
}

/** Secondary glass pill button. */
export function GhostBtn({ label, onPress, h = 52, style, flat }: { label: string; onPress?: () => void; h?: number; style?: StyleProp<ViewStyle>; flat?: boolean }) {
  return (
    <Press
      onPress={onPress}
      style={[
        flat
          ? { backgroundColor: 'rgba(42,31,45,.06)' }
          : { backgroundColor: 'rgba(255,255,255,.86)', borderWidth: 1, borderColor: C.glassBorder },
        { height: h, borderRadius: h / 2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
        style,
      ]}
    >
      <T s={14.5} w={600}>{label}</T>
    </Press>
  );
}

export function Spinner({ color = '#fff', size = 18 }: { color?: string; size?: number }) {
  const r = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.loop(Animated.timing(r, { toValue: 1, duration: 700, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' }));
    a.start();
    return () => a.stop();
  }, [r]);
  return (
    <Animated.View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 2,
        borderColor: 'rgba(255,255,255,.4)',
        borderTopColor: color,
        transform: [{ rotate: r.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
      }}
    />
  );
}

/** Round glass back / close button (40px). The back arrow points right in RTL. */
export function RoundBtn({ icon = 'arrow_forward', onPress, size = 40, iconSize = 21, style }: { icon?: string; onPress?: () => void; size?: number; iconSize?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <Press onPress={onPress} scale={0.94} style={[{ width: size, height: size, borderRadius: size / 2, borderWidth: 1, borderColor: C.glassBorder, backgroundColor: 'rgba(255,255,255,.86)', alignItems: 'center', justifyContent: 'center' }, style]}>
      <Icon name={icon} size={iconSize} />
    </Press>
  );
}

/** Header row: back button + title (+ optional trailing node). */
export function Header({ title, sub, onBack, right }: { title: string; sub?: string; onBack: () => void; right?: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 10 }}>
      <RoundBtn onPress={onBack} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Marquee s={17} w={700}>{title}</Marquee>
        {sub ? <T s={12} c={C.text2}>{sub}</T> : null}
      </View>
      {right}
    </View>
  );
}

/** Segmented control (pink-tinted track, white active pill). */
export function Seg<K extends string>({ items, value, onChange, h = 36, size = 13, cols, style }: { items: [K, string][]; value: K; onChange: (k: K) => void; h?: number; size?: number; cols?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: 'row', backgroundColor: 'rgba(194,49,116,.07)', borderRadius: 14, padding: 3 }, style]}>
      {items.map(([k, l]) => {
        const on = k === value;
        return (
          <Press
            key={k}
            scale={1}
            onPress={() => onChange(k)}
            style={[
              { flex: cols ? undefined : 1, width: cols ? `${100 / cols}%` : undefined, height: h, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? '#fff' : 'transparent' },
              on ? shadow(2, 10, C.pink, 0.16) : null,
            ]}
          >
            <T s={size} w={600} c={on ? C.pinkDark : C.text2} numberOfLines={1}>{l}</T>
          </Press>
        );
      })}
    </View>
  );
}

/** Form field label + input. */
export function Field({ label, hint, error, children }: { label: React.ReactNode; hint?: string; error?: string | null; children: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      {typeof label === 'string' ? <T s={13} w={600} c={C.text2}>{label}</T> : label}
      {children}
      {error ? <T s={12.5} c={C.errText}>{error}</T> : null}
      {hint && !error ? <T s={11.5} c={C.muted}>{hint}</T> : null}
    </View>
  );
}

export function Input({ error, ltr, size = 15.5, w = 400, style, multiline, ...rest }: TextInputProps & { error?: boolean; ltr?: boolean; size?: number; w?: Weight }) {
  return (
    <TextInput
      placeholderTextColor={C.placeholder}
      multiline={multiline}
      {...rest}
      style={[
        {
          height: multiline ? undefined : 52,
          minHeight: multiline ? 90 : undefined,
          borderRadius: 14,
          backgroundColor: 'rgba(255,255,255,.75)',
          borderWidth: 1,
          borderColor: error ? C.errRing : 'rgba(42,31,45,.07)',
          paddingHorizontal: 16,
          paddingVertical: multiline ? 12 : 0,
          // iOS Safari zooms the page into inputs under 16px; keep web inputs at 16px+
          fontSize: Platform.OS === 'web' ? Math.max(16, size) : size,
          fontFamily: FAMILY[w],
          color: C.ink,
          textAlign: 'right',
          writingDirection: ltr ? 'ltr' : 'rtl',
          textAlignVertical: multiline ? 'top' : 'center',
        },
        Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null,
        style,
      ]}
    />
  );
}

/** Filter / choice chip used in sheets. */
export function Chip({ label, on, onPress, h = 36, dark }: { label: string; on: boolean; onPress: () => void; h?: number; dark?: boolean }) {
  const bg = on ? (dark ? C.pink : 'rgba(194,49,116,.12)') : '#fff';
  const fg = on ? (dark ? '#fff' : C.pinkDark) : C.ink;
  return (
    <Press
      scale={0.96}
      onPress={onPress}
      style={[
        { height: h, paddingHorizontal: 14, borderRadius: h / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' },
        on && dark ? shadow(6, 14, C.pink, 0.22) : on ? { borderWidth: 1, borderColor: 'rgba(194,49,116,.25)' } : shadow(2, 8, 'rgb(110,60,100)', 0.06),
      ]}
    >
      <T s={13.5} w={600} c={fg}>{label}</T>
    </Press>
  );
}

/**
 * Brand sprite cut from assets/img/brand-sheet.png (1536×1024), reproducing the
 * prototype's background-size / background-position values.
 */
export function Sprite({ w, h, sheetW, x, y, radius = 0, style }: { w: number; h: number; sheetW: number; x: number; y: number; radius?: number; style?: StyleProp<ViewStyle> }) {
  const sheetH = (sheetW * 1024) / 1536;
  return (
    <View style={[{ width: w, height: h, borderRadius: radius, overflow: 'hidden' }, style]}>
      <Image source={BRAND} style={{ position: 'absolute', width: sheetW, height: sheetH, left: x, top: y }} />
    </View>
  );
}

/**
 * Single-line text that never breaks the layout: when it doesn't fit it shows an
 * ellipsis, then slowly scrolls horizontally to reveal the rest and returns.
 */
export function Marquee({ children, s = 14, w = 400, c = C.ink, style }: { children: React.ReactNode; s?: number; w?: Weight; c?: string; style?: StyleProp<ViewStyle> }) {
  const [box, setBox] = useState(0);
  const [full, setFull] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const over = full > box + 2 && box > 0;
  const web = Platform.OS === 'web';
  useEffect(() => {
    x.setValue(0);
    if (!over || web) return;
    const d = full - box;
    const a = Animated.loop(
      Animated.sequence([
        Animated.delay(1600),
        Animated.timing(x, { toValue: d, duration: d * 22, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' }),
        Animated.delay(1600),
        Animated.timing(x, { toValue: 0, duration: 300, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    a.start();
    return () => a.stop();
  }, [over, full, box, x]);
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    if (web) return;
    const id = x.addListener(({ value }) => setMoving(value > 0.5));
    return () => x.removeListener(id);
  }, [x, web]);
  if (web && over) {
    const d = full - box;
    const total = 3.2 + (d * 22) / 1000 + 0.3; // pause, scroll, pause, back
    const p = (t: number) => Math.round((t / total) * 1000) / 10 + '%';
    return (
      <View style={[{ overflow: 'hidden', flexShrink: 1, minWidth: 0 }, style]} onLayout={(e: LayoutChangeEvent) => setBox(e.nativeEvent.layout.width)}>
        <View
          style={
            {
              flexDirection: 'row',
              width: full,
              alignSelf: 'flex-end',
              animationKeyframes: [
                {
                  '0%': { transform: [{ translateX: 0 }] },
                  [p(1.6)]: { transform: [{ translateX: 0 }] },
                  [p(1.6 + (d * 22) / 1000)]: { transform: [{ translateX: d }] },
                  [p(3.2 + (d * 22) / 1000)]: { transform: [{ translateX: d }] },
                  '100%': { transform: [{ translateX: 0 }] },
                },
              ],
              animationDuration: total + 's',
              animationIterationCount: 'infinite',
              animationTimingFunction: 'linear',
            } as object
          }
        >
          <T s={s} w={w} c={c} numberOfLines={1} style={{ width: full }}>{children}</T>
        </View>
      </View>
    );
  }
  return (
    <View style={[{ overflow: 'hidden', flexShrink: 1, minWidth: 0 }, style]} onLayout={(e: LayoutChangeEvent) => setBox(e.nativeEvent.layout.width)}>
      {/* measuring copy */}
      <View style={{ position: 'absolute', opacity: 0, flexDirection: 'row', width: 4000 }} pointerEvents="none">
        <T s={s} w={w} onLayout={(e) => setFull(e.nativeEvent.layout.width)} style={{ alignSelf: 'flex-start' }}>{children}</T>
      </View>
      {over && moving ? (
        <Animated.View style={{ flexDirection: 'row', width: full, alignSelf: 'flex-end', transform: [{ translateX: x }] }}>
          <T s={s} w={w} c={c} numberOfLines={1} style={{ width: full }}>{children}</T>
        </Animated.View>
      ) : (
        <T s={s} w={w} c={c} numberOfLines={1} ellipsizeMode="tail">{children}</T>
      )}
    </View>
  );
}

/** Bottom sheet frame: slides up, grab handle, optional scroll. */
export function Sheet({ children, maxH, height, pad = [8, 20, 34], bg = C.sheetBg, scroll, style, handle = true }: { children: React.ReactNode; maxH?: string; height?: string; pad?: [number, number, number]; bg?: string; scroll?: boolean; style?: StyleProp<ViewStyle>; handle?: boolean }) {
  const y = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.timing(y, { toValue: 0, duration: 380, easing: Easing.bezier(0.2, 0.8, 0.2, 1), useNativeDriver: Platform.OS !== 'web' }).start();
  }, [y]);
  const body = (
    <>
      {handle ? <View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: 'rgba(42,31,45,.14)', alignSelf: 'center', marginBottom: 16 }} /> : null}
      {children}
    </>
  );
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 41,
          borderTopLeftRadius: 30,
          borderTopRightRadius: 30,
          overflow: 'hidden',
          maxHeight: maxH as `${number}%`,
          height: height as `${number}%`,
          transform: [{ translateY: y.interpolate({ inputRange: [0, 1], outputRange: [0, 900] }) }],
          ...shadow(-10, 40, C.ink, 0.1),
        },
        style,
      ]}
    >
      <SoftBlur intensity={40} tint="light" style={{ position: 'absolute', inset: 0 }} />
      {/* web has no blur behind the sheet: an opaque base keeps the screen underneath from showing through */}
      {Platform.OS === 'web' ? <View style={{ position: 'absolute', inset: 0, backgroundColor: '#FFFBFD' }} /> : null}
      <View style={{ position: 'absolute', inset: 0, backgroundColor: bg }} />
      {scroll ? (
        <ScrollView contentContainerStyle={{ paddingTop: pad[0], paddingHorizontal: pad[1], paddingBottom: pad[2] }} showsVerticalScrollIndicator={false}>{body}</ScrollView>
      ) : (
        <View style={{ paddingTop: pad[0], paddingHorizontal: pad[1], paddingBottom: pad[2], flexShrink: 1, flexGrow: height ? 1 : 0 }}>{body}</View>
      )}
    </Animated.View>
  );
}

export function SheetTitle({ title, onClose, sub }: { title: string; onClose?: () => void; sub?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 14 }}>
      <View style={{ flex: 1 }}>
        <T s={18} w={800}>{title}</T>
        {sub ? <T s={12} c={C.text2} style={{ marginTop: 1 }}>{sub}</T> : null}
      </View>
      {onClose ? <CloseBtn onPress={onClose} /> : null}
    </View>
  );
}

export function CloseBtn({ onPress }: { onPress: () => void }) {
  return (
    <Press onPress={onPress} accessibilityLabel="بستن" scale={0.94} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(42,31,45,.06)', alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="close" size={19} color={C.text2} w={400} />
    </Press>
  );
}

/** Thin stacked progress bar segments. */
export function Bars({ parts, h = 6, gap = 2, track = 'rgba(42,31,45,.05)', radius = 4 }: { parts: { w: number; c: string }[]; h?: number; gap?: number; track?: string; radius?: number }) {
  return (
    <View style={{ flexDirection: 'row', height: h, borderRadius: radius, overflow: 'hidden', gap, backgroundColor: track }}>
      {parts.map((p, i) => (p.w > 0 ? <View key={i} style={{ width: `${Math.min(100, p.w)}%`, backgroundColor: p.c }} /> : null))}
    </View>
  );
}

/** Rotated decorative square/circle used across screens. */
export function Deco({ t, l, r, b, s, radius, bg, rot = 0, opacity = 1 }: { t?: number; l?: number; r?: number; b?: number; s: number; radius: number; bg: string; rot?: number; opacity?: number }) {
  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', top: t, left: l, right: r, bottom: b, width: s, height: s, borderRadius: radius, backgroundColor: bg, opacity, transform: [{ rotate: rot + 'deg' }] }}
    />
  );
}

export function Toggle({ on }: { on: boolean }) {
  return (
    <View style={{ width: 44, height: 26, borderRadius: 13, backgroundColor: on ? C.pink : 'rgba(42,31,45,.16)' }}>
      <View style={{ position: 'absolute', top: 3, right: on ? 21 : 3, width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff', ...shadow(2, 5, C.ink, 0.25) }} />
    </View>
  );
}
