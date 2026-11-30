// Typography, icons and the "3D tile" — the primitives every screen uses.
import React from 'react';
import { Platform, Text, View, type StyleProp, type TextStyle, type ViewStyle, type TextProps } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { C } from '@mp/shared';
import { GLYPHS } from '../iconGlyphs';

export type Weight = 300 | 400 | 500 | 600 | 700 | 800;
export const FAMILY: Record<Weight, string> = {
  300: 'Vazirmatn_300Light',
  400: 'Vazirmatn_400Regular',
  500: 'Vazirmatn_500Medium',
  600: 'Vazirmatn_600SemiBold',
  700: 'Vazirmatn_700Bold',
  800: 'Vazirmatn_800ExtraBold',
};

export interface TProps extends TextProps {
  s?: number; // font size
  w?: Weight; // weight
  c?: string; // colour
  lh?: number; // line-height multiplier (CSS style)
  center?: boolean;
  style?: StyleProp<TextStyle>;
  children?: React.ReactNode;
}

/** Text in Vazirmatn. Weights map to separate families (Android ignores fontWeight for custom fonts). */
export function T({ s = 14, w = 400, c = C.ink, lh, center, style, children, ...rest }: TProps) {
  return (
    <Text
      {...rest}
      style={[
        {
          fontFamily: FAMILY[w],
          fontSize: s,
          color: c,
          textAlign: center ? 'center' : 'right',
          writingDirection: 'rtl',
          ...(lh ? { lineHeight: Math.round(s * lh) } : null),
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

export type IconWeight = 300 | 400 | 500 | 700;
/** Material Symbols Rounded, static instances (see scripts/build-icon-font.py). */
export function Icon({ name, size = 20, color = C.ink, w = 300, fill = false, style }: { name: string; size?: number; color?: string; w?: IconWeight; fill?: boolean; style?: StyleProp<TextStyle> }) {
  const fam = fill ? (w >= 500 ? 'MSR-F500' : 'MSR-F400') : `MSR-${w}`;
  return (
    <Text
      accessible={false}
      style={[{ fontFamily: fam, fontSize: size, lineHeight: size, color, width: size, height: size, textAlign: 'center', includeFontPadding: false } as TextStyle, style]}
    >
      {GLYPHS[name] ?? ''}
    </Text>
  );
}

const hsl = (h: number, s: number, l: number) => `hsl(${h}, ${s}%, ${l}%)`;

/**
 * The 3D tile: solid colour, top-light gradient, inner highlight and soft drop shadow,
 * with a filled white-ish icon. `hue` uses the hsl recipe from the design; `bg/fg` uses the
 * generic top-light overlay.
 */
export function Tile3D({
  size,
  radius,
  icon,
  iconSize,
  bg,
  fg,
  hue,
  style,
}: {
  size: number;
  radius: number;
  icon: string;
  iconSize: number;
  bg?: string;
  fg?: string;
  hue?: [number, number];
  style?: StyleProp<ViewStyle>;
}) {
  const base = hue ? hsl(hue[0], hue[1], 82) : bg!;
  const grad: [string, string] = hue ? [hsl(hue[0], hue[1], 91), hsl(hue[0], hue[1], 77)] : ['rgba(255,255,255,.38)', 'rgba(255,255,255,0)'];
  const shadow = hue ? hsl(hue[0], hue[1], 57) : 'rgb(110,60,100)';
  return (
    <View
      style={[
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: base,
          shadowColor: shadow,
          shadowOpacity: hue ? 0.25 : 0.16,
          shadowRadius: 7,
          shadowOffset: { width: 0, height: 6 },
          elevation: 3,
        },
        style,
      ]}
    >
      <LinearGradient
        colors={grad}
        locations={hue ? [0, 1] : [0, 0.6]}
        start={{ x: 0.33, y: 0 }}
        end={{ x: 0.67, y: 1 }}
        style={{ position: 'absolute', inset: 0, borderRadius: radius }}
      />
      {/* inner top highlight + bottom inner shade */}
      <View style={{ position: 'absolute', top: 0, left: 2, right: 2, height: 1.5, borderRadius: 1, backgroundColor: 'rgba(255,255,255,.72)' }} />
      <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: '35%', borderBottomLeftRadius: radius, borderBottomRightRadius: radius, backgroundColor: 'rgba(42,31,45,.04)' }} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Icon
          name={icon}
          size={iconSize}
          color={fg}
          w={500}
          fill
          style={Platform.select({
            web: { textShadow: '0 2px 1.5px rgba(42,31,45,.22)' } as TextStyle,
            default: { textShadowColor: 'rgba(42,31,45,.22)', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 1.5 },
          })}
        />
      </View>
    </View>
  );
}

/** Shadow helper approximating CSS box-shadow `0 y blur rgba(r,g,b,a)`. */
export const shadow = (y: number, blur: number, color: string, opacity: number): ViewStyle => ({
  shadowColor: color,
  shadowOpacity: opacity,
  shadowRadius: blur / 2,
  shadowOffset: { width: 0, height: y },
  elevation: Math.max(1, Math.round(blur / 6)),
});
