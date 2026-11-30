// Persian number & duration formatting. Every number shown in the UI goes through `fa`.
// Rules (from the handoff): Persian digits, decimal `٫`, thousands `٬`, and signs are
// placed AFTER the number so they render on the left in RTL (e.g. `۲۰+`, `۱۲−٪`).

const FA = '۰۱۲۳۴۵۶۷۸۹';

/** Western digits → Persian digits, `.` → `٫`. */
export const fa = (v: string | number): string =>
  String(v).replace(/\d/g, (d) => FA[+d]!).replace(/\./g, '٫');

/** Persian/Arabic digits → Western digits, `٫` → `.`. */
export const en = (s: string | number | null | undefined): string =>
  String(s ?? '')
    .replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/٫/g, '.');

/** Integer with Persian thousands separator: 1234 → ۱٬۲۳۴ */
export const nf = (v: number): string =>
  fa(Math.round(v).toLocaleString('en-US')).replace(/,/g, '٬');

/** Percent with one decimal; negative sign after the number: -12 → ۱۲−٪ */
export const pct = (v: number): string =>
  fa(String(Math.round(Math.abs(v) * 10) / 10)) + (v < 0 ? '−' : '') + '٪';

/** Signed points: 20 → ۲۰+ */
export const plus = (v: number): string => nf(v) + '+';

/** mm:ss in Persian digits. */
export const mmss = (s: number): string => {
  const x = Math.max(0, Math.floor(s));
  return fa(String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0'));
};

/** Timer text: remaining time, or overtime as `mm:ss+`. */
export const timerText = (remaining: number): { text: string; over: boolean } =>
  remaining < 0 ? { text: mmss(-remaining) + '+', over: true } : { text: mmss(remaining), over: false };

/** "۵ دقیقه و ۱۰ ثانیه" */
export const dur = (sec: number): string => {
  const s = Math.round(sec);
  const m = Math.floor(s / 60);
  const x = s % 60;
  if (!m) return fa(x) + ' ثانیه';
  return fa(m) + ' دقیقه' + (x ? ' و ' + fa(x) + ' ثانیه' : '');
};

/** "۱ ساعت و ۵ دقیقه" / "۲۰ دقیقه" */
export const durShort = (sec: number): string => {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return h ? fa(h) + ' ساعت و ' + fa(m) + ' دقیقه' : fa(m) + ' دقیقه';
};

/** Relative day label used by the admin: امروز / دیروز / ۳ روز پیش … */
export const ago = (days: number): string =>
  days <= 0
    ? 'امروز'
    : days === 1
      ? 'دیروز'
      : days < 7
        ? fa(days) + ' روز پیش'
        : days < 30
          ? fa(Math.floor(days / 7)) + ' هفته پیش'
          : fa(Math.floor(days / 30)) + ' ماه پیش';

/** Negative-marked score: every 3 wrong answers cancel one correct. */
export const negScore = (c: number, w: number, n: number): number => (n ? ((c - w / 3) / n) * 100 : 0);
export const rawScore = (c: number, n: number): number => (n ? (c / n) * 100 : 0);
