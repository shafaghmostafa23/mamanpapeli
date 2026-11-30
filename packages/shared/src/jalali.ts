// Jalali (Persian) calendar helpers. Implemented in pure JS so the result is identical
// on Hermes (which may ship without the persian Intl calendar), browsers and Node.
import { fa } from './fa.ts';

export const MONTHS = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
] as const;

export interface JDate { y: number; m: number; d: number }

const div = (a: number, b: number) => Math.floor(a / b);

/** Gregorian → Jalali */
export function g2j(gy: number, gm: number, gd: number): JDate {
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days =
    355666 + 365 * gy + div(gy2 + 3, 4) - div(gy2 + 99, 100) + div(gy2 + 399, 400) + gd + g_d_m[gm - 1]!;
  let jy = -1595 + 33 * div(days, 12053);
  days %= 12053;
  jy += 4 * div(days, 1461);
  days %= 1461;
  if (days > 365) {
    jy += div(days - 1, 365);
    days = (days - 1) % 365;
  }
  const jm = days < 186 ? 1 + div(days, 31) : 7 + div(days - 186, 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
  return { y: jy, m: jm, d: jd };
}

/** Jalali → Gregorian (local Date at 00:00) */
export function j2g(jy: number, jm: number, jd: number): Date {
  jy += 1595;
  let days =
    -355668 + 365 * jy + div(jy, 33) * 8 + div((jy % 33) + 3, 4) + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * div(days, 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * div(--days, 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * div(days, 1461);
  days %= 1461;
  if (days > 365) {
    gy += div(days - 1, 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const leap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
  const sal = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  for (gm = 0; gm < 13 && gd > sal[gm]!; gm++) gd -= sal[gm]!;
  return new Date(gy, gm - 1, gd);
}

export const toJalali = (dt: Date): JDate => g2j(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());

/** Days in a Jalali month (Esfand treated as 29/30 by leap rule). */
export const jMonthDays = (y: number, m: number): number => {
  if (m <= 6) return 31;
  if (m <= 11) return 30;
  const next = j2g(y + 1, 1, 1).getTime();
  const esf1 = j2g(y, 12, 1).getTime();
  return Math.round((next - esf1) / 864e5);
};

/** "۱۴ مهر ۱۳۸۷" */
export const jText = (j: JDate | null | undefined): string =>
  j ? fa(j.d) + ' ' + MONTHS[j.m - 1] + ' ' + fa(j.y) : '';

/** "۱۴ مهر" */
export const jShort = (j: JDate): string => fa(j.d) + ' ' + MONTHS[j.m - 1];

/** "۸ آذر ۱۴۰۵" */
export const fmtDate = (dt: Date | string | number): string => jText(toJalali(new Date(dt)));

/** "۲۰:۱۵" */
export const fmtTime = (dt: Date | string | number): string => {
  const d = new Date(dt);
  return fa(String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'));
};

/** "۸ آذر ۱۴۰۵ · ۲۰:۱۵" — the format used on exam cards and chat bubbles. */
export const fmtDT = (dt: Date | string | number): string => fmtDate(dt) + ' · ' + fmtTime(dt);

/** Whole days between `dt` and today (0 = today). */
export const daysAgo = (dt: Date | string | number, now = new Date()): number => {
  const a = new Date(dt);
  const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const t1 = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime();
  return Math.round((t0 - t1) / 864e5);
};

/** Parse "1387/07/14" or "۱۳۸۷/۰۷/۱۴" into a JDate. */
export const parseJ = (s: string): JDate | null => {
  const m = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(
    String(s).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).trim(),
  );
  return m ? { y: +m[1]!, m: +m[2]!, d: +m[3]! } : null;
};
export const jIso = (j: JDate): string =>
  `${j.y}/${String(j.m).padStart(2, '0')}/${String(j.d).padStart(2, '0')}`;
