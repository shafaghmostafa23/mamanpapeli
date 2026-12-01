// Soft pastel blobs behind every screen. Each screen has its own positions (BG table from
// the prototype); blobs glide between them in 1.2s. CSS `filter: blur(70px)` is reproduced
// with SVG radial gradients so it also works on native.
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Stop, Circle } from 'react-native-svg';

export type BgKey =
  | 'splash' | 'onb' | 'auth' | 'home' | 'exams' | 'review' | 'loading' | 'session' | 'results'
  | 'perf' | 'comp' | 'profile' | 'edit' | 'pw' | 'mentor' | 'notifs';

// [aTop, aLeft, bTop, bLeft, cTop, cLeft, dTop, dLeft]
const BG: Record<BgKey, number[]> = {
  mentor: [-100, 200, 420, -60, 640, 160, 220, -40],
  review: [-100, 200, 420, -60, 640, 160, 220, -40],
  exams: [-120, -60, 300, 240, 600, -40, 380, 200],
  splash: [-60, -80, 520, 200, 620, -60, 120, 220],
  onb: [-80, 180, 560, -60, 380, 200, 40, -80],
  auth: [-100, -100, 500, 220, 640, 40, 200, 240],
  home: [-120, -60, 260, 240, 560, -40, 380, 200],
  loading: [100, -60, 420, 180, -40, 160, 560, 40],
  session: [-140, 220, 640, -80, 700, 200, 300, -120],
  results: [-80, -80, 300, 220, 600, 0, 120, 200],
  perf: [-100, 180, 380, -80, 620, 160, 200, -40],
  comp: [-60, -80, 340, 220, 620, 40, 180, 200],
  profile: [-120, 120, 420, -60, 620, 200, 220, -40],
  edit: [-120, 120, 420, -60, 620, 200, 220, -40],
  pw: [-120, 120, 420, -60, 620, 200, 220, -40],
  notifs: [-80, 200, 460, -60, 640, 120, 220, -40],
};
const BLOBS = [
  { size: 300, color: '#DABFEA', op: 0.32, blur: 70 },
  { size: 260, color: '#BBE7E1', op: 0.3, blur: 70 },
  { size: 240, color: '#FEECC8', op: 0.45, blur: 65 },
  { size: 220, color: '#FEC4E0', op: 0.28, blur: 70 },
];

function Blob({ size, color, op, blur, top, left }: (typeof BLOBS)[number] & { top: Animated.Value; left: Animated.Value }) {
  const S = size + blur * 2;
  return (
    <Animated.View style={{ position: 'absolute', width: S, height: S, transform: [{ translateX: Animated.add(left, -blur) }, { translateY: Animated.add(top, -blur) }] }}>
      <Svg width={S} height={S}>
        <Defs>
          <RadialGradient id={'g' + color.slice(1)} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={color} stopOpacity={op} />
            <Stop offset={String(size / 2 / (S / 2) * 0.7)} stopColor={color} stopOpacity={op * 0.85} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={S / 2} cy={S / 2} r={S / 2} fill={`url(#g${color.slice(1)})`} />
      </Svg>
    </Animated.View>
  );
}

// memoised: the app state changes every second during an exam (timer), the background only per screen
export const Background = React.memo(function Background({ screen }: { screen: BgKey }) {
  const vals = useRef(BG.splash.map((v) => new Animated.Value(v))).current;
  useEffect(() => {
    const B = BG[screen] ?? BG.home;
    Animated.parallel(
      vals.map((v, i) => Animated.timing(v, { toValue: B[i]!, duration: 1200, easing: Easing.bezier(0.4, 0, 0.2, 1), useNativeDriver: false })),
    ).start();
  }, [screen, vals]);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      {BLOBS.map((b, i) => (
        <Blob key={i} {...b} top={vals[i * 2]!} left={vals[i * 2 + 1]!} />
      ))}
    </View>
  );
});
