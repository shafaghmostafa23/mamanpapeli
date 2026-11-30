import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fa, en, nf, pct, mmss, timerText, dur,
  g2j, j2g, jText,
  stemParts, parseOption, optionColumns,
  computePoints, speedFactor, rebalanceWeights, apportion, tally, tierOf,
  DEFAULT_POINTS_CONFIG,
} from '../src/index.ts';

test('persian digits and signs after the number', () => {
  assert.equal(fa(1405), '۱۴۰۵');
  assert.equal(fa('8.75'), '۸٫۷۵');
  assert.equal(en('۰۹۱۲'), '0912');
  assert.equal(nf(1840), '۱٬۸۴۰');
  assert.equal(pct(-12), '۱۲−٪');
  assert.equal(pct(55.55), '۵۵٫۶٪');
  assert.equal(mmss(80), '۰۱:۲۰');
  assert.deepEqual(timerText(-80), { text: '۰۱:۲۰+', over: true });
  assert.equal(dur(1380), '۲۳ دقیقه');
  assert.equal(dur(65), '۱ دقیقه و ۵ ثانیه');
});

test('jalali round trip', () => {
  assert.deepEqual(g2j(2026, 11, 30), { y: 1405, m: 9, d: 9 });
  const g = j2g(1387, 7, 14);
  assert.deepEqual(g2j(g.getFullYear(), g.getMonth() + 1, g.getDate()), { y: 1387, m: 7, d: 14 });
  assert.equal(jText({ y: 1387, m: 7, d: 14 }), '۱۴ مهر ۱۳۸۷');
});

test('stem formatting underlines negative words and isolates math', () => {
  const p = stemParts('کدام گزینه نادرست است؟');
  assert.ok(p.some((x) => x.em && x.t === 'نادرست'));
  const m = stemParts('در شکل مقابل EF ∥ KL ∥ BC است.');
  assert.ok(m.some((x) => x.ltr && x.t.includes('EF')));
});

test('option layout and fractions', () => {
  assert.equal(optionColumns(['۱۶', '۱۸', '۲۰', '۲۴']), 4);
  assert.equal(optionColumns(['آکسون', 'دندریت', 'پایانه‌ی آکسون', 'غلاف میلین']), 2);
  assert.equal(optionColumns(['x'.repeat(30), 'a', 'b', 'c']), 1);
  assert.equal(optionColumns(['a', 'b', 'c', 'd'], 2), 2);
  assert.deepEqual(parseOption('۲/۲۰'), { frac: true, num: '۲', den: '۲۰' });
  assert.deepEqual(parseOption(['۹', '۲۰']), { frac: true, num: '۹', den: '۲۰' });
});

test('points engine', () => {
  assert.equal(speedFactor(30, 60), 1);
  assert.equal(speedFactor(60, 60), 0);
  assert.equal(speedFactor(45, 60), 0.5);
  // 10 biology questions, std = 600s, finished in 450s → sf .5
  const items = Array.from({ length: 10 }, (_, i) => ({ lesson: 'زیست‌شناسی', difficulty: i < 2 ? 'دشوار' : 'متوسط', correct: i < 6 }));
  const r = computePoints(items, 450, DEFAULT_POINTS_CONFIG);
  assert.equal(r.std, 600);
  // acc: 2×20×1.5 + 4×20×1 = 140
  assert.equal(r.acc, 140);
  // spd: 6 × 10 × .5 = 30
  assert.equal(r.spd, 30);
  assert.equal(r.total, 170);
});

test('tally and tiers', () => {
  const t = tally([0, 1, null, 3], [0, 2, 1, 3]);
  assert.deepEqual([t.c, t.w, t.b], [2, 1, 1]);
  assert.equal(tierOf(65), 60);
  assert.equal(tierOf(39), 0);
});

test('grade weights always sum to 100', () => {
  const w = rebalanceWeights({ 'دهم': 33.33, 'یازدهم': 33.33, 'دوازدهم': 33.34 }, 'دهم', 50);
  const s = Object.values(w).reduce((a, b) => a + b, 0);
  assert.equal(Math.round(s * 100) / 100, 100);
  assert.equal(w['دهم'], 50);
  assert.deepEqual(apportion(20, [33.33, 33.33, 33.34]), [7, 6, 7]);
  assert.equal(apportion(20, [1, 1, 1]).reduce((a, b) => a + b, 0), 20);
});
