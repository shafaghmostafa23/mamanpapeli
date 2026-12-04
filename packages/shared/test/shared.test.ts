import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fa, en, nf, pct, mmss, timerText, dur,
  g2j, j2g, jText,
  stemParts, parseOption, optionColumns, fitFontSize,
  computePoints, speedFactor, rebalanceWeights, apportion, tally, tierOf,
  DEFAULT_POINTS_CONFIG, DIFFICULTIES, normDifficulty, normDifficultyWeights,
  imgToken, imgTokens, textBlocks, plainText, mergeSnippets } from '../src/index.ts';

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
  // chemical symbols with Unicode indices are isolated one by one; the Persian comma stays between
  const c = stemParts('گونه‌های ₁₉K⁺، ₁₇Cl⁻ و ₁₆S²⁻ مشابه آرگون است.').filter((x) => x.ltr).map((x) => x.t);
  assert.deepEqual(c, ['₁₉K⁺', '₁₇Cl⁻', '₁₆S²⁻']);
});

test('option font fits three lines without going below the floor', () => {
  const long = 'در آرایش الکترونی کاتیون سازندهٔ ترکیب CaCl₂، تعداد الکترون‌های با n = ۲ با تعداد الکترون‌های با n = ۳ برابر است.';
  assert.equal(fitFontSize('کوتاه', 280, 15.5, 13), 15.5);
  const f = fitFontSize(long, 280, 15.5, 13);
  assert.ok(f <= 15.5 && f >= 13);
  assert.equal(fitFontSize(long.repeat(4), 280, 15.5, 13), 13);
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
  const items = Array.from({ length: 10 }, (_, i) => ({ lesson: 'زیست‌شناسی', difficulty: i < 2 ? 'سخت' : 'متوسط', correct: i < 6 }));
  const r = computePoints(items, 450, DEFAULT_POINTS_CONFIG);
  assert.equal(r.std, 600);
  // acc: 2×20×1.3 + 4×20×1 = 132
  assert.equal(r.acc, 132);
  // spd: 6 × 10 × .5 = 30
  assert.equal(r.spd, 30);
  assert.equal(r.total, 162);
  // descriptive items carry their own solve time
  const d = computePoints([{ lesson: 'زیست‌شناسی', correct: true, seconds: 300 }, { lesson: 'زیست‌شناسی', correct: false, seconds: 100 }], 200, DEFAULT_POINTS_CONFIG);
  assert.equal(d.std, 400);
  assert.equal(d.spd, 10);
});

test('difficulty levels', () => {
  assert.deepEqual([...DIFFICULTIES], ['ساده', 'متوسط', 'سخت']);
  assert.equal(normDifficulty('نسبتاً دشوار'), 'سخت');
  assert.equal(normDifficulty('نسبتاً ساده'), 'ساده');
  assert.equal(normDifficulty('عجیب'), null);
  assert.deepEqual(normDifficultyWeights({ 'ساده': 0.7, 'دشوار': 1.6 }), { 'ساده': 0.7, 'متوسط': 1, 'سخت': 1.6 });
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

test('difficulty spellings map to the three levels', () => {
  for (const [a, b] of [['نسبتا دشوار', 'سخت'], ['نسبتاً دشوار', 'سخت'], ['نسبتاً‌سخت', 'سخت'], ['نسبتا ساده', 'ساده'], ['نسبتاً ساده', 'ساده'], ['آسان', 'ساده'], [' متوسط ', 'متوسط'], ['سخت', 'سخت']] as const)
    assert.equal(normDifficulty(a), b, a);
  assert.equal(normDifficulty('عالی'), null);
});

test('formula tokens keep their LaTeX and still read as pictures', () => {
  const tex = '\\frac{a]]}{b|c} \\ce{H2O}';
  const tok = imgToken('formulas/x.svg', 40.4, 20, tex);
  assert.ok(!/\]\].*\]\]/.test(tok));
  const s = 'قبل ' + tok + ' بعد [[img:figures/y.png|10|12]]';
  const ts = imgTokens(s);
  assert.equal(ts.length, 2);
  assert.equal(ts[0]!.tex, tex);
  assert.equal(ts[0]!.w, 40);
  assert.equal(ts[1]!.tex, undefined);
  assert.deepEqual(textBlocks(s).map((b) => b.k), ['text', 'img', 'text', 'img']);
  assert.equal(plainText(s, '□'), 'قبل □ بعد □');
  assert.ok(mergeSnippets({ custom: [{ tex: 'x' }] }).custom.length === 1 && mergeSnippets(null).chemistry.length > 5);
});
