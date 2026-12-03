// Design tokens from the Claude Design handoff (student v3 / admin v4).

export const C = {
  ink: '#2A1F2D',
  text2: '#6E5F6F',
  muted: '#857685',
  faint: '#B3A6B3',
  placeholder: '#B3A6B3',
  body2: '#4E4250',
  pink: '#C23174',
  pinkDark: '#A52862',
  pinkDeeper: '#9A2259',
  pinkSoft: '#F566AA',
  lilac: '#DABFEA',
  lilacDeep: '#7B52B0',
  lilacInk: '#5B3D8A',
  lilacNight: '#3E2A5E',
  mint: '#BBE7E1',
  mintDeep: '#2E8478',
  mintInk: '#1F6157',
  mintBar: '#7CCFC2',
  vanilla: '#FEECC8',
  vanillaInk: '#A8741A',
  blush: '#FEC4E0',
  wrongBar: '#F2A0B4',
  /** unanswered («نزده») in charts: yellow */
  blankBar: '#F5C451',
  blankBg: 'rgba(254,236,200,.85)',
  blankInk: '#7A520D',
  errText: '#C2415A',
  errRing: '#E8899C',
  appBg: '#FFF9FC',
  pageBg: '#F7F2F6',
  sheetBg: 'rgba(255,251,253,.97)',
  glass: 'rgba(255,255,255,.82)',
  glassBorder: 'rgba(255,255,255,.9)',
  adminBg: '#F5F5F7',
  success: '#34C759',
  successText: '#1E7B3A',
  error: '#FF3B30',
  errorText: '#B3261E',
  warning: '#FF9F0A',
  warningText: '#8A5A10',
} as const;

export const FONT = {
  family: 'Vazirmatn',
  icons: 'Material Symbols Rounded',
} as const;

export const TYPE_SCALE = [11, 12.5, 13.5, 15.5, 18.5, 21, 28, 32, 44] as const;

export interface LessonColor {
  bg: string;
  fg: string;
  bar: string;
  col: string;
  icon: string;
}
export const LESSON_COLORS: Record<string, LessonColor> = {
  'زیست‌شناسی': { bg: '#A6E6DA', fg: '#17756A', bar: '#7CCFC2', col: '#BBE7E1', icon: 'genetics' },
  'شیمی': { bg: '#D4B8F2', fg: '#6436B0', bar: '#B892DC', col: '#DABFEA', icon: 'science' },
  'فیزیک': { bg: '#FFD98C', fg: '#965F08', bar: '#F0C77A', col: '#FEECC8', icon: 'bolt' },
  'ریاضی': { bg: '#FFB5D7', fg: '#B5226A', bar: '#F59BC4', col: '#FEC4E0', icon: 'function' },
};
export const lessonColor = (l: string | null | undefined): LessonColor => {
  // «ریاضی دوازدهم» / «ریاضی@دوازدهم» use the lesson's own colour
  const base = String(l ?? '').replace(/@.*$/, '').replace(/\s+(دهم|یازدهم|دوازدهم)$/, '');
  return LESSON_COLORS[base] ?? LESSON_COLORS['ریاضی']!;
};

/** Difficulty chip colours: [background, foreground]. */
export const DIFFICULTY_COLORS: Record<string, [string, string]> = {
  'ساده': ['rgba(187,231,225,.55)', '#1F6157'],
  'متوسط': ['rgba(254,236,200,.8)', '#7A520D'],
  'سخت': ['rgba(242,160,180,.32)', '#9A2E48'],
};

/** Bottom tab hues [h, s, l] — each tab has its own hue. */
export const TAB_HUES: Record<'home' | 'exams' | 'perf' | 'comp', [number, number, number]> = {
  home: [330, 78, 60],
  exams: [268, 62, 62],
  perf: [170, 55, 42],
  comp: [38, 92, 52],
};

export const hsl = (h: number, s: number, l: number, a?: number) =>
  a == null ? `hsl(${h} ${s}% ${l}%)` : `hsl(${h} ${s}% ${l}% / ${a})`;

/** Segmented-control item colours. */
export const seg = (on: boolean) => ({
  bg: on ? '#fff' : 'transparent',
  fg: on ? '#A52862' : '#6E5F6F',
  shadow: on,
});

/** Filter chip (dark pink when on). */
export const chipOn = (on: boolean) => ({
  bg: on ? '#C23174' : '#fff',
  fg: on ? '#fff' : '#2A1F2D',
});

/** Medal colours for the podium. */
export const MEDALS = ['#E6B34A', '#B8B2C2', '#D49A6A'] as const;
export const PODIUM_COLS = ['rgba(254,236,200,.75)', 'rgba(218,191,234,.45)', 'rgba(187,231,225,.5)'] as const;
export const AVATAR_BGS = ['#FEE1EF', '#EBDDF5', '#FEECC8', '#D6F0EC'] as const;
