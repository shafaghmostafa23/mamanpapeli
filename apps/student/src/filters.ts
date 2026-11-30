// History filters shared by «آزمون‌ها» and «عملکرد من».
import { COMBO_GRADE, daysAgo, fa, j2g, jShort, toJalali, type ExamSummary } from '@mp/shared';
import type { DateFilter } from './store';

export const DATE_RANGES: [DateFilter['date'], string][] = [
  ['all', 'همه'],
  ['0', 'امروز'],
  ['7', '۷ روز اخیر'],
  ['30', '۳۰ روز اخیر'],
  ['custom', 'بازه‌ی دلخواه'],
];

export const emptyFilter = (): DateFilter => ({
  date: 'all',
  cr: { from: toJalali(new Date(Date.now() - 30 * 864e5)), to: toJalali(new Date()) },
  grades: [],
  lessons: [],
});

const dayOf = (j: { y: number; m: number; d: number }) => daysAgo(j2g(j.y, j.m, j.d));

export function passFilter(x: ExamSummary, F: DateFilter): boolean {
  const g = x.gradeLabel.includes('، ') ? COMBO_GRADE : x.gradeLabel;
  if (F.grades.length && !F.grades.includes(g)) return false;
  if (F.lessons.length && !x.lessons.some((l) => F.lessons.includes(l))) return false;
  const d = daysAgo(x.finishedAt);
  if (F.date === 'all') return true;
  if (F.date === 'custom') return d <= dayOf(F.cr.from) && d >= dayOf(F.cr.to);
  return d <= +F.date;
}

export const customRangeError = (F: DateFilter) =>
  F.date === 'custom' && dayOf(F.cr.from) < dayOf(F.cr.to) ? 'تاریخ شروع باید قبل از تاریخ پایان باشه.' : null;

export function filterChips(F: DateFilter, setF: (f: DateFilter) => void) {
  const chips: { label: string; onRemove: () => void }[] = [];
  if (F.date !== 'all')
    chips.push({
      label: F.date === 'custom' ? jShort(F.cr.from) + ' تا ' + jShort(F.cr.to) : DATE_RANGES.find((d) => d[0] === F.date)![1],
      onRemove: () => setF({ ...F, date: 'all' }),
    });
  F.grades.forEach((g) => chips.push({ label: g, onRemove: () => setF({ ...F, grades: F.grades.filter((x) => x !== g) }) }));
  F.lessons.forEach((l) => chips.push({ label: l, onRemove: () => setF({ ...F, lessons: F.lessons.filter((x) => x !== l) }) }));
  return chips;
}
export { fa };
