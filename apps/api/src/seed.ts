// Demo seed built from the design prototypes' sample data.
// Demo password for every seeded account: 12345678 (change before any real deployment).
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_LESSON_SETTINGS,
  GRADES,
  QUESTION_SOURCES,
  DIFFICULTIES,
  computePoints,
  messageFor,
  negScore,
  standardTime,
  type OptionValue,
} from '@mp/shared';
import { openDb, type DB } from './db.ts';
import { loadConfig, type Config } from './core.ts';
import { lessonId, pointsConfig, Q_SELECT, type QuestionRow } from './repo.ts';
import { ensureDefaultAssets } from './routes/assets.ts';
import { SAMPLE_PDF_QUESTIONS } from './pdf.ts';

export const DEMO_PASSWORD = '12345678';
const here = path.dirname(fileURLToPath(import.meta.url));

const CH: Record<string, string[]> = {
  'دهم|زیست‌شناسی': ['دنیای زنده', 'گوارش و جذب مواد', 'تبادلات گازی'],
  'یازدهم|زیست‌شناسی': ['تنظیم عصبی', 'حواس', 'دستگاه حرکتی', 'تنظیم شیمیایی'],
  'دوازدهم|زیست‌شناسی': ['مولکول‌های اطلاعاتی', 'جریان اطلاعات در یاخته', 'انتقال اطلاعات در نسل‌ها'],
  'دهم|شیمی': ['کیهان زادگاه الفبای هستی', 'ردپای گازها در زندگی', 'آب، آهنگ زندگی'],
  'یازدهم|شیمی': ['قدر هدایای زمینی را بدانیم', 'در پی غذای سالم', 'پوشاک، نیازی پایان‌ناپذیر'],
  'دوازدهم|شیمی': ['مولکول‌ها در خدمت تندرستی', 'آسایش و رفاه در سایه‌ی شیمی', 'شیمی، جلوه‌ای از هنر'],
  'دهم|فیزیک': ['فیزیک و اندازه‌گیری', 'ویژگی‌های فیزیکی مواد', 'کار، انرژی و توان'],
  'یازدهم|فیزیک': ['الکتریسیته‌ی ساکن', 'جریان الکتریکی', 'مغناطیس'],
  'دوازدهم|فیزیک': ['حرکت بر خط راست', 'دینامیک', 'نوسان و موج'],
  'دهم|ریاضی': ['مجموعه، الگو و دنباله', 'مثلثات', 'توان‌های گویا', 'قضیه‌ی تالس، تشابه'],
  'یازدهم|ریاضی': ['هندسه‌ی تحلیلی', 'تابع', 'آمار و احتمال'],
  'دوازدهم|ریاضی': ['تابع', 'مثلثات', 'حد و پیوستگی'],
};
const TP = (c: string) =>
  c === 'تنظیم عصبی' ? ['یاخته‌های بافت عصبی', 'ساختار دستگاه عصبی', 'پتانسیل عمل']
  : c === 'قضیه‌ی تالس، تشابه' ? ['قضیه‌ی تالس', 'تشابه مثلث‌ها', 'نسبت و تناسب']
  : ['مفاهیم پایه', 'کاربردها'];

/** Real questions from the student prototype (konkur sample PDF + nervous system set). */
type SQ = { t: string; o: OptionValue[]; a: number; g: string; l: string; ch?: string; tp?: string; list?: string[]; fig?: string; cols?: number; exp?: string; d?: string; src?: string; y?: string };
const REAL: SQ[] = [
  { g: 'یازدهم', l: 'زیست‌شناسی', ch: 'تنظیم شیمیایی', t: SAMPLE_PDF_QUESTIONS[0]!.text, o: SAMPLE_PDF_QUESTIONS[0]!.options, a: 0, exp: 'تستوسترون در افزایش توده‌ی استخوانی و تراکم آن نقش داره؛ کورتیزول طولانی‌مدت باعث تجزیه‌ی پروتئین‌های ماهیچه می‌شه، نه تولید.', d: 'سخت', src: 'کنکور داخل کشور', y: '1404' },
  { g: 'یازدهم', l: 'زیست‌شناسی', ch: 'تنظیم شیمیایی', t: SAMPLE_PDF_QUESTIONS[2]!.text, list: SAMPLE_PDF_QUESTIONS[2]!.statements, o: ['۴', '۳', '۲', '۱'], a: 2, d: 'سخت', src: 'آزمون‌های آزمایشی', y: '1404' },
  { g: 'یازدهم', l: 'زیست‌شناسی', ch: 'دستگاه حرکتی', t: SAMPLE_PDF_QUESTIONS[1]!.text, o: SAMPLE_PDF_QUESTIONS[1]!.options, a: 0, d: 'سخت', src: 'آزمون‌های آزمایشی', y: '1404' },
  { g: 'دهم', l: 'ریاضی', ch: 'قضیه‌ی تالس، تشابه', tp: 'قضیه‌ی تالس', t: SAMPLE_PDF_QUESTIONS[3]!.text, fig: 'sample/q-fig-22.png', o: ['۱۶', '۱۸', '۲۰', '۲۴'], cols: 2, a: 3, exp: 'طبق تالس، با AF = FL = LC طول پاره‌خط‌های موازی به نسبت فاصله از رأس بزرگ می‌شن؛ پس x شش برابر KL و برابر ۲۴ است.', d: 'متوسط', src: 'آزمون‌های آزمایشی', y: '1403' },
  { g: 'دهم', l: 'ریاضی', ch: 'قضیه‌ی تالس، تشابه', tp: 'تشابه مثلث‌ها', t: SAMPLE_PDF_QUESTIONS[4]!.text, fig: 'sample/q-fig-23.png', o: SAMPLE_PDF_QUESTIONS[4]!.options, a: 1, cols: 4, d: 'سخت', src: 'آزمون‌های آزمایشی', y: '1403' },
  { g: 'دهم', l: 'ریاضی', ch: 'قضیه‌ی تالس، تشابه', tp: 'قضیه‌ی تالس', t: SAMPLE_PDF_QUESTIONS[5]!.text, fig: 'sample/q-fig-24.png', o: ['۸', '۸٫۷۵', '۹', '۹٫۵'], cols: 2, a: 2, d: 'متوسط', src: 'تألیفی', y: '1403' },
  { g: 'دهم', l: 'ریاضی', ch: 'قضیه‌ی تالس، تشابه', tp: 'تشابه مثلث‌ها', t: SAMPLE_PDF_QUESTIONS[6]!.text, fig: 'sample/q-fig-25.png', o: ['۱۰', '۲۰', '۱۲', '۲۴'], cols: 2, a: 0, d: 'ساده', src: 'آزمون‌های آزمایشی', y: '1402' },
  { g: 'دهم', l: 'ریاضی', ch: 'قضیه‌ی تالس، تشابه', tp: 'نسبت و تناسب', t: SAMPLE_PDF_QUESTIONS[7]!.text, o: SAMPLE_PDF_QUESTIONS[7]!.options, cols: 4, a: 1, d: 'ساده', src: 'امتحان نهایی', y: '1402' },
  ...([
    ['کدام بخش نورون، پیام عصبی را دریافت و به سمت جسم یاخته‌ای هدایت می‌کند؟', ['آکسون', 'دندریت', 'پایانه‌ی آکسون', 'غلاف میلین'], 1, 'یاخته‌های بافت عصبی'],
    ['اختلاف پتانسیل دو سوی غشای نورون در حالت آرامش، تقریباً چند میلی‌ولت است؟', ['+۳۰', '−۳۰', '−۷۰', 'صفر'], 2, 'پتانسیل عمل'],
    ['در دستگاه عصبی محیطی، غلاف میلین توسط کدام یاخته‌ها ساخته می‌شود؟', ['یاخته‌های ماهیچه‌ای', 'یاخته‌های پشتیبان (نوروگلیا)', 'نورون‌های حسی', 'یاخته‌های پوششی'], 1, 'یاخته‌های بافت عصبی'],
    ['در شروع پتانسیل عمل، ابتدا کانال‌های دریچه‌دار کدام یون باز می‌شوند؟', ['پتاسیم', 'کلسیم', 'سدیم', 'کلر'], 2, 'پتانسیل عمل'],
    ['کدام بخش مغز نقش اصلی را در حفظ تعادل و هماهنگی حرکات بدن دارد؟', ['مخچه', 'بصل‌النخاع', 'تالاموس', 'هیپوتالاموس'], 0, 'ساختار دستگاه عصبی'],
    ['مرکز تنظیم دمای بدن، گرسنگی و تشنگی در کدام بخش مغز قرار دارد؟', ['تالاموس', 'هیپوتالاموس', 'پل مغزی', 'مخچه'], 1, 'ساختار دستگاه عصبی'],
    ['انعکاس عقب کشیدن دست هنگام برخورد با جسم داغ، توسط کدام بخش هماهنگ می‌شود؟', ['قشر مخ', 'مخچه', 'نخاع', 'هیپوتالاموس'], 2, 'ساختار دستگاه عصبی'],
    ['پمپ سدیم ـ پتاسیم در هر بار فعالیت، چند یون سدیم را از یاخته خارج می‌کند؟', ['۱', '۲', '۳', '۴'], 2, 'پتانسیل عمل'],
    ['ناقل عصبی از پایانه‌ی آکسون به کجا آزاد می‌شود؟', ['فضای سیناپسی', 'درون دندریت', 'هسته‌ی نورون', 'غلاف میلین'], 0, 'یاخته‌های بافت عصبی'],
    ['هدایت جهشی پیام عصبی در کدام نوع رشته‌های عصبی رخ می‌دهد؟', ['رشته‌های بدون میلین', 'رشته‌های میلین‌دار', 'فقط دندریت‌ها', 'فقط نورون‌های رابط'], 1, 'پتانسیل عمل'],
    ['بخش خودمختار دستگاه عصبی محیطی از کدام دو بخش تشکیل شده است؟', ['حسی و حرکتی', 'مخ و مخچه', 'سمپاتیک و پاراسمپاتیک', 'پیکری و احشایی'], 2, 'ساختار دستگاه عصبی'],
    ['پردازش اطلاعات بینایی عمدتاً در کدام لوب مخ انجام می‌شود؟', ['پیشانی', 'گیجگاهی', 'آهیانه', 'پس‌سری'], 3, 'ساختار دستگاه عصبی'],
  ] as [string, string[], number, string][]).map(([t, o, a, tp], i): SQ => ({ g: 'یازدهم', l: 'زیست‌شناسی', ch: 'تنظیم عصبی', tp, t, o, a, d: DIFFICULTIES[(i * 3) % DIFFICULTIES.length], src: QUESTION_SOURCES[i % 5], y: String(1404 - (i % 4)) })),
];

/** Generic stems per lesson used to fill the rest of the bank (from the admin prototype). */
const STEMS: Record<string, [string, string[], number][]> = {
  'زیست‌شناسی': [['کدام عبارت درباره‌ی یاخته‌های این مبحث درست است؟', ['فقط در جانوران دیده می‌شود', 'در همه‌ی جانداران مشترک است', 'فقط در گیاهان دیده می‌شود', 'به محیط زندگی بستگی ندارد'], 1], ['کدام عامل نقش اصلی را در تنظیم این فرایند دارد؟', ['آنزیم‌ها', 'لیپیدها', 'کربوهیدرات‌ها', 'نمک‌های معدنی'], 0], ['کدام گزینه ترتیب درست مراحل را نشان می‌دهد؟', ['الف ← ب ← ج', 'ب ← الف ← ج', 'ج ← ب ← الف', 'الف ← ج ← ب'], 3]],
  'شیمی': [['کدام گزینه درباره‌ی پیوندهای این مبحث درست است؟', ['پیوند یونی بین دو نافلز', 'پیوند کووالانسی با اشتراک الکترون', 'پیوند فلزی در ترکیب یونی', 'هیچ‌کدام'], 1], ['در یک واکنش شیمیایی، کدام کمیت ثابت می‌ماند؟', ['دما', 'حجم', 'جرم کل مواد', 'فشار'], 2], ['کدام ماده در دمای اتاق رسانای الکتریکی است؟', ['گوگرد', 'مس', 'یُد', 'الماس'], 1]],
  'فیزیک': [['یکای SI کمیت اصلی این مبحث کدام است؟', ['ژول', 'نیوتون', 'وات', 'پاسکال'], 0], ['اگر کمیت ورودی دو برابر شود، خروجی چگونه تغییر می‌کند؟', ['نصف می‌شود', 'دو برابر می‌شود', 'چهار برابر می‌شود', 'ثابت می‌ماند'], 1], ['کدام نمودار رابطه‌ی خطی دو کمیت را نشان می‌دهد؟', ['سهمی', 'خط راست از مبدأ', 'هذلولی', 'دایره'], 1]],
  'ریاضی': [['حاصل عبارت داده‌شده کدام است؟', ['۰', '۱', '۲', 'تعریف نشده'], 1], ['کدام گزینه دامنه‌ی تابع را درست نشان می‌دهد؟', ['همه‌ی اعداد حقیقی', 'اعداد مثبت', 'اعداد نامنفی', 'اعداد صحیح'], 2], ['جمله‌ی دهم این دنباله کدام است؟', ['۱۹', '۲۱', '۲۰', '۲۲'], 0]],
};

const NAMES = ['نازنین رحیمی', 'ستاره کریمی', 'مهسا نوری', 'یاسمن احمدی', 'هستی مرادی', 'آوا صدری', 'ترانه موسوی', 'نیکا جعفری', 'الینا شریفی', 'رها توکلی', 'پریا کاظمی', 'دنیا رستمی', 'سارینا قاسمی', 'ملیکا حسینی', 'آیلین فرجی', 'کیانا بهرامی'];
const TT = ['مرور فصل قبل از امتحان', 'تمرین شب امتحان', 'جمع‌بندی هفته', 'رفع اشکال غلط‌های قبلی', 'آزمون سرعتی', 'تمرین برای کلاس فردا'];
const DS = ['می‌خوام ببینم چقدر از فصل یادم مونده.', 'یه دور سریع قبل از کلاس', 'روی سؤال‌های ترکیبی تمرکز کنم.', 'هدفم بالای ۶۰ درصده.', 'آمادگی برای امتحان کلاسی شنبه', 'قبل از آزمون مدرسه.'];

const rng = (seed: number) => {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const ago = (days: number, h = 12, m = 0) => {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return new Date(d.getTime() - days * 864e5).toISOString();
};

export async function seed(db: DB, cfg: Config) {
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const r = rng(7);
  db.transaction(() => {
    // lessons + structure
    Object.entries(DEFAULT_LESSON_SETTINGS).forEach(([name, s], i) =>
      db.prepare('INSERT INTO lessons(name, seconds, acc_pts, spd_pts, sort) VALUES (?,?,?,?,?)').run(name, s.seconds, s.accPts, s.spdPts, i),
    );
    for (const [k, chs] of Object.entries(CH)) {
      const [g, l] = k.split('|') as [string, string];
      chs.forEach((c, ci) => {
        const cid = db.prepare('INSERT INTO chapters(grade, lesson_id, name, sort) VALUES (?,?,?,?)').run(g, lessonId(db, l), c, ci).lastInsertRowid;
        TP(c).forEach((t, ti) => db.prepare('INSERT INTO topics(chapter_id, name, sort) VALUES (?,?,?)').run(cid, t, ti));
      });
    }
    const chId = (g: string, l: string, c?: string) => (c ? ((db.prepare('SELECT c.id FROM chapters c JOIN lessons l ON l.id=c.lesson_id WHERE c.grade=? AND l.name=? AND c.name=?').get(g, l, c) as { id: number } | undefined)?.id ?? null) : null);
    const tpId = (cid: number | null, t?: string) => (cid && t ? ((db.prepare('SELECT id FROM topics WHERE chapter_id=? AND name=?').get(cid, t) as { id: number } | undefined)?.id ?? null) : null);
    const insQ = db.prepare(`INSERT INTO questions(grade, lesson_id, chapter_id, topic_id, text, statements, options, cols, answer, explanation, figure, source, year, difficulty, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    let n = 0;
    for (const q of REAL) {
      const cid = chId(q.g, q.l, q.ch);
      insQ.run(q.g, lessonId(db, q.l), cid, tpId(cid, q.tp), q.t, JSON.stringify(q.list ?? []), JSON.stringify(q.o), q.cols ?? null, q.a, q.exp ?? null, q.fig ?? null, q.src ?? null, q.y ?? null, q.d ?? null, ago(30 - (n++ % 30)));
    }
    let id = 0;
    for (const g of GRADES)
      for (const l of Object.keys(STEMS))
        for (const ch of CH[g + '|' + l] ?? [])
          for (const [t, o, a] of STEMS[l]!) {
            id++;
            const cid = id % 7 === 0 ? null : chId(g, l, ch);
            const tps = TP(ch);
            insQ.run(g, lessonId(db, l), cid, id % 3 === 0 ? null : tpId(cid, tps[id % tps.length]), t, '[]', JSON.stringify(o), null, a, null, null,
              QUESTION_SOURCES[(id * 5) % 6], String(1405 - ((id * 3) % 14)), id % 11 === 0 ? null : DIFFICULTIES[(id * 7) % DIFFICULTIES.length], ago((id * 13) % 95));
          }

    // years as a list (some sample questions were set in two years)
    db.exec("UPDATE questions SET years = CASE WHEN id % 4 = 0 THEN json_array(year, CAST(CAST(year AS INTEGER) - 3 AS TEXT)) ELSE json_array(year) END WHERE year IS NOT NULL AND years = '[]'");

    // descriptive (تشریحی) samples: model answer + own solve time
    const insD = db.prepare(`INSERT INTO questions(grade, lesson_id, chapter_id, text, options, answer, answer_text, seconds, kind, source, difficulty, created_at) VALUES (?,?,?,?,'[]',1,?,?,'desc',?,?,?)`);
    const DESC: [string, string, string, string, string, number, string][] = [
      ['یازدهم', 'زیست‌شناسی', 'تنظیم عصبی', 'نقش غلاف میلین در هدایت پیام عصبی را توضیح دهید.', 'غلاف میلین عایق است و پیام عصبی از یک گره رانویه به گره بعدی می‌جهد (هدایت جهشی)؛ پس سرعت هدایت بیشتر می‌شود و انرژی کمتری مصرف می‌شود.', 240, 'متوسط'],
      ['یازدهم', 'زیست‌شناسی', 'تنظیم عصبی', 'تفاوت پتانسیل آرامش و پتانسیل عمل را بنویسید.', 'در پتانسیل آرامش درون یاخته نسبت به بیرون منفی است (حدود ۷۰− میلی‌ولت). در پتانسیل عمل با باز شدن کانال‌های سدیمی، درون یاخته به‌طور موقت مثبت می‌شود و سپس با خروج پتاسیم به حالت آرامش برمی‌گردد.', 300, 'سخت'],
      ['دهم', 'شیمی', 'کیهان زادگاه الفبای هستی', 'ایزوتوپ چیست؟ یک مثال بزنید.', 'اتم‌های یک عنصر با عدد اتمی یکسان و عدد جرمی متفاوت (تعداد نوترون متفاوت). مثال: ¹H، ²H و ³H.', 180, 'ساده'],
      ['دوازدهم', 'فیزیک', 'حرکت بر خط راست', 'متحرکی با شتاب ثابت ۲ متر بر مجذور ثانیه از حال سکون شروع به حرکت می‌کند. جابه‌جایی آن در ۵ ثانیه‌ی اول چقدر است؟', 'Δx = ½·a·t² = ½ × 2 × 25 = 25 متر', 240, 'متوسط'],
      ['یازدهم', 'ریاضی', 'تابع', 'دامنه‌ی تابع f(x) = √(4 − x²) را به دست آورید.', '4 − x² ≥ 0 ⟹ −2 ≤ x ≤ 2؛ پس دامنه [−2, 2] است.', 200, 'متوسط'],
      ['دوازدهم', 'زیست‌شناسی', '', 'چرا رونویسی در یوکاریوت‌ها پیچیده‌تر از پروکاریوت‌هاست؟ دو دلیل بنویسید.', '۱) وجود هسته و جدایی مکانی رونویسی و ترجمه ۲) نیاز به عوامل رونویسی و پیرایش RNA (حذف اینترون‌ها).', 300, 'سخت'],
    ];
    DESC.forEach(([g, l, ch, t, ans, sec, d], i) => insD.run(g, lessonId(db, l), chId(g, l, ch || undefined), t, ans, sec, 'تألیفی', d, ago(10 + i)));

    // staff
    const insS = db.prepare(`INSERT INTO staff(name, phone, pass_hash, role, title, tg, bale, access, scope, fields, status) VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    const FULL = JSON.stringify({ bank: 'full', app: 'full', team: 'full' });
    insS.run('مریم صالحی', '09121234567', hash, 'Owner', 'مدیر آموزشی', 'maryam_salehi', 'maryam_s', FULL, 'all', '[]', 'active');
    insS.run('نیما رضایی', '09125556677', hash, 'Super Admin', 'مشاور تحصیلی', 'nima_rezaei', '', FULL, 'all', '["تجربی","ریاضی"]', 'active');
    insS.run('سارا کیانی', '09122223344', hash, 'Admin', 'مشاور تحصیلی', 'sara_kiani', '', JSON.stringify({ bank: 'full', app: 'full', team: 'view' }), 'all', '["تجربی"]', 'active');
    insS.run('لیلا امیری', '09353334455', hash, 'Member', 'مشاور تحصیلی پایه‌ی یازدهم', 'leila_amiri', 'leila_amiri', JSON.stringify({ bank: 'none', app: 'none', team: 'none' }), 'assigned', '[]', 'active');
    insS.run('', '09194445566', null, 'Member', '', '', '', JSON.stringify({ bank: 'view', app: 'none', team: 'none' }), 'assigned', '[]', 'invited');

    // students
    const MENT = [4, 4, 3, 4, 1, 3, 4, 3, 1, 4, 3, 4, 1, 4, 3, 4];
    const JOIN = [120, 95, 80, 60, 45, 40, 33, 28, 21, 14, 10, 6, 4, 2, 1, 0];
    NAMES.forEach((name, i) => {
      const grade = i === 0 ? 'یازدهم' : GRADES[i % 3]!;
      const field = i % 4 === 2 ? 'ریاضی' : 'تجربی';
      const phone = DEMO_STUDENT_PHONES[i]!;
      db.prepare(`INSERT INTO students(code, name, phone, pass_hash, birth, grade, field, school, mentor_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
        'PP-' + (48213 + i * 17), name, phone, hash, '1387/07/14', grade, field, i === 0 ? 'دبیرستان فرزانگان ۲' : 'دبیرستان فرزانگان', MENT[i], ago(JOIN[i]!),
      );
    });

    // competition group: یازدهم تجربی · ۸ عضو
    const gid = db.prepare("INSERT INTO comp_groups(name, grade, field) VALUES ('یازدهم تجربی','یازدهم','تجربی')").run().lastInsertRowid;
    const members = db.prepare("SELECT id FROM students WHERE (grade='یازدهم' AND field='تجربی') OR id IN (1,2,3,4,5,6,7,8) ORDER BY id LIMIT 8").all() as { id: number }[];
    members.forEach((m) => db.prepare('INSERT INTO comp_members(group_id, student_id) VALUES (?,?)').run(gid, m.id));
  })();

  // exams (finished), scored with the real engine
  const cfgP = pointsConfig(db);
  const all = db.prepare(`${Q_SELECT}`).all() as QuestionRow[];
  const students = db.prepare('SELECT id, grade, created_at FROM students').all() as { id: number; grade: string; created_at: string }[];
  const mkExam = (sid: number, name: string, goal: string, grades: string[], lessons: string[], chapter: string | null, qs: QuestionRow[], skill: number, daysAgo: number, hh: number, mm: number) => {
    const ans = qs.map((q) => (r() < skill ? q.answer : r() < 0.65 ? (q.answer + 1 + Math.floor(r() * 3)) % 4 : null));
    const std = standardTime(cfgP, qs.map((q) => q.lesson));
    const time = Math.round(std * (0.45 + r() * 0.6));
    let c = 0;
    let w = 0;
    const items = qs.map((q, i) => {
      const ok = ans[i] != null && ans[i] === q.answer;
      if (ans[i] != null) ok ? c++ : w++;
      return { lesson: q.lesson, difficulty: q.difficulty, correct: ok };
    });
    const p = computePoints(items, time, cfgP);
    const at = ago(daysAgo, hh, mm);
    const eid = db
      .prepare(`INSERT INTO exams(student_id, name, goal, grade_label, grades, lessons, chapter, n, std, status, elapsed, c, w, b, acc_pts, spd_pts, avg_weight, msg, created_at, started_at, finished_at)
        VALUES (?,?,?,?,?,?,?,?,?,'finished',?,?,?,?,?,?,?,?,?,?,?)`)
      .run(sid, name, goal, grades.length === 3 ? 'ترکیبی' : grades.join('، '), JSON.stringify(grades), JSON.stringify(lessons), chapter, qs.length, std, time, c, w, qs.length - c - w, p.acc, p.spd, p.avgWeight, JSON.stringify(messageFor(negScore(c, w, qs.length), sid * 31 + daysAgo)), at, at, at).lastInsertRowid;
    qs.forEach((q, i) => db.prepare('INSERT INTO exam_items(exam_id, idx, question_id, answer) VALUES (?,?,?,?)').run(eid, i, q.id, ans[i]));
  };
  const shuf = <T,>(a: T[]) => a.map((x) => [r(), x] as const).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  db.transaction(() => {
    // the demo student's history mirrors the student prototype
    const pool = (g: string[], l: string[], ch?: string) => shuf(all.filter((q) => g.includes(q.grade) && l.includes(q.lesson) && (!ch || q.chapter === ch)));
    const take = (p: QuestionRow[], n: number) => (p.length >= n ? p.slice(0, n) : [...p, ...shuf(all).slice(0, n - p.length)]);
    mkExam(1, 'مرور تنظیم عصبی', 'آمادگی برای امتحان کلاسی شنبه', ['یازدهم'], ['زیست‌شناسی'], 'تنظیم عصبی', take(pool(['یازدهم'], ['زیست‌شناسی'], 'تنظیم عصبی'), 12), 0.6, 6, 20, 15);
    mkExam(1, 'شیمی هفته‌ی اول', '', ['یازدهم'], ['شیمی'], null, take(pool(['یازدهم'], ['شیمی']), 9), 0.55, 4, 18, 40);
    mkExam(1, 'الکتریسیته ساکن', 'یه دور سریع قبل از کلاس', ['دهم'], ['فیزیک'], null, take(pool(['دهم'], ['فیزیک']), 9), 0.6, 2, 17, 5);
    mkExam(1, 'ترکیبی هفتگی', 'می‌خوام ببینم چقدر از فصل یادم مونده', ['یازدهم'], ['زیست‌شناسی', 'شیمی', 'فیزیک'], null, take(pool(['یازدهم'], ['زیست‌شناسی', 'شیمی', 'فیزیک']), 18), 0.7, 1, 21, 50);
    mkExam(1, 'جمع‌بندی شیمی', 'هدفم بالای ۶۰ درصده', ['دهم', 'یازدهم', 'دوازدهم'], ['شیمی'], null, take(pool([...GRADES], ['شیمی']), 20), 0.78, 0, 10, 30);
    for (const s of students.slice(1)) {
      const k = 2 + ((s.id * 7) % 5);
      const joined = Math.round((Date.now() - new Date(s.created_at).getTime()) / 864e5);
      for (let e = 0; e < k; e++) {
        const combo = e % 4 === 3;
        const ls = combo ? ['زیست‌شناسی', 'شیمی', 'فیزیک', 'ریاضی'].slice(0, 2 + (e % 3)) : [['زیست‌شناسی', 'شیمی', 'فیزیک', 'ریاضی'][(s.id + e) % 4]!];
        mkExam(s.id, TT[(s.id + e) % 6]!, DS[(s.id * 5 + e) % 6]!, [s.grade], ls, null, take(pool([s.grade], ls), 10), 0.45 + ((s.id * 37) % 40) / 100, Math.floor(r() * Math.min(joined + 1, 10)), 8 + Math.floor(r() * 13), Math.floor(r() * 60));
      }
    }

    // chats
    const msg = db.prepare('INSERT INTO messages(student_id, staff_id, from_student, text, read_at, created_at) VALUES (?,?,?,?,?,?)');
    msg.run(1, null, 1, 'سلام خانم امیری، برای فصل حواس چند تا آزمون بدم؟', ago(1), ago(1, 21, 10));
    msg.run(1, 4, 0, 'سلام نازنین جان، روزی یه آزمون ۲۰ سؤالی کافیه. غلط‌ها رو هم حتماً مرور کن.', ago(1), ago(1, 21, 30));
    msg.run(1, null, 1, 'چشم، ممنون', ago(1), ago(1, 21, 32));
    msg.run(1, 4, 0, 'آزمون امروزت رو دیدم، عالی بود! سؤال‌های شیمی رو یه بار دیگه مرور کن.', null, ago(0, 9, 5));
    msg.run(2, null, 1, 'آزمون شیمی امروز خیلی سخت بود. می‌شه یه نگاه بندازید؟', null, ago(0, 10, 15));
    msg.run(4, null, 1, 'می‌شه برنامه‌ی هفته‌ی بعد رو بفرستید؟', null, ago(0, 8, 40));
    msg.run(5, 1, 0, 'هستی جان، این هفته روی فیزیک بیشتر وقت بذار.', null, ago(2, 18, 20));

    // profile change requests
    const rq = db.prepare('INSERT INTO profile_requests(student_id, status, note, changes, reason, reviewer_id, created_at, reviewed_at) VALUES (?,?,?,?,?,?,?,?)');
    rq.run(3, 'pending', 'رشته‌م رو عوض کردم.', JSON.stringify([{ key: 'field', label: 'رشته', from: 'ریاضی', to: 'تجربی' }]), null, null, ago(0, 11, 5), null);
    rq.run(4, 'pending', '', JSON.stringify([{ key: 'birth', label: 'تاریخ تولد', from: '۱۴ مهر ۱۳۸۷', to: '۸ آذر ۱۳۸۶', iso: '1386/09/08' }]), null, null, ago(1, 16, 20), null);
    rq.run(7, 'pending', 'اسمم اشتباه ثبت شده.', JSON.stringify([{ key: 'name', label: 'نام', from: 'ترانه موسوی', to: 'ترانه سادات موسوی' }]), null, null, ago(3, 9, 45), null);
    rq.run(5, 'approved', '', JSON.stringify([{ key: 'school', label: 'مدرسه', from: 'دبیرستان سلام', to: 'دبیرستان البرز' }]), null, 3, ago(9), ago(8));
    rq.run(11, 'rejected', '', JSON.stringify([{ key: 'grade', label: 'مقطع', from: 'دهم', to: 'یازدهم' }]), 'تغییر مقطع فقط اول سال تحصیلی ممکنه.', 1, ago(20), ago(19));

    // notifications for the demo student
    const nt = db.prepare('INSERT INTO notifications(student_id, kind, title, body, icon, read, created_at) VALUES (?,?,?,?,?,?,?)');
    nt.run(1, 'welcome', 'به مامان پاپلی خوش اومدی', 'از بخش راهنما هر وقت خواستی آموزش اپ رو دوباره ببین.', 'favorite', 1, ago(3));
    nt.run(1, 'request', 'درخواست قبلی‌ت تأیید شد', 'مشاورت تغییر نام مدرسه رو تأیید کرد.', 'verified', 1, ago(1));
    nt.run(1, 'rank', 'رتبه‌ت توی گروه رقابتی بهتر شد', 'این هفته دو پله بالا رفتی.', 'emoji_events', 0, new Date(Date.now() - 2 * 3600e3).toISOString());
    nt.run(1, 'reminder', 'آزمون امروزت رو فراموش نکنی!', 'یه آزمون ۱۰ سؤالی از فصل حواس فقط ۱۲ دقیقه وقت می‌گیره.', 'quiz', 0, new Date(Date.now() - 10 * 60e3).toISOString());
  })();

  // sample figures
  const dst = path.join(path.resolve(cfg.uploadsDir), 'sample');
  fs.mkdirSync(dst, { recursive: true });
  for (const f of fs.readdirSync(path.join(here, '..', 'seed-assets'))) fs.copyFileSync(path.join(here, '..', 'seed-assets', f), path.join(dst, f));
  ensureDefaultAssets(db);

  await ensureTestAccounts(db);
}

/** Phones of the demo students created by seed(). */
export const DEMO_STUDENT_PHONES = NAMES.map((_, i) => (i === 0 ? '09123456789' : '0912' + String(3400000 + i * 7351).slice(0, 7)));

export const TEST_PASSWORD = 'test1234';
export const TEST_STUDENT_PHONE = '09100000001';
export const TEST_ADMIN_PHONE = '09100000002';

export async function seedIfEmpty(db: DB, cfg: Config) {
  const n = (db.prepare('SELECT COUNT(*) n FROM lessons').get() as { n: number }).n;
  if (!n) await seed(db, cfg);
  else await ensureTestAccounts(db);
}

/** Clean test accounts (no history). Created if missing and their password reset to TEST_PASSWORD on every start. */
export async function ensureTestAccounts(db: DB) {
  if (process.env.NODE_ENV === 'production') return;
  const h = await bcrypt.hash(TEST_PASSWORD, 10);
  const staff = db.prepare('SELECT id FROM staff WHERE phone = ?').get(TEST_ADMIN_PHONE) as { id: number } | undefined;
  if (staff) db.prepare("UPDATE staff SET pass_hash = ?, status = 'active' WHERE id = ?").run(h, staff.id);
  else
    db.prepare(`INSERT INTO staff(name, phone, pass_hash, role, title, tg, bale, access, scope, fields, status) VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
      'ادمین تست', TEST_ADMIN_PHONE, h, 'Owner', 'حساب تست', '', '', JSON.stringify({ bank: 'full', app: 'full', team: 'full' }), 'all', '[]', 'active',
    );
  const st = db.prepare('SELECT id FROM students WHERE phone = ?').get(TEST_STUDENT_PHONE) as { id: number } | undefined;
  if (st) db.prepare('UPDATE students SET pass_hash = ? WHERE id = ?').run(h, st.id);
  else {
    const mentor = (db.prepare("SELECT id FROM staff WHERE role = 'Owner' ORDER BY id LIMIT 1").get() as { id: number } | undefined)?.id ?? null;
    db.prepare(`INSERT INTO students(code, name, phone, pass_hash, birth, grade, field, school, mentor_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
      'PP-TEST1', 'دانش‌آموز تست', TEST_STUDENT_PHONE, h, '1388/01/01', 'یازدهم', 'تجربی', 'دبیرستان تست', mentor, new Date().toISOString(),
    );
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const cfg = loadConfig();
  if (fs.existsSync(cfg.dbFile)) fs.rmSync(cfg.dbFile);
  const db = openDb(cfg.dbFile);
  await seed(db, cfg);
  console.log('seeded', cfg.dbFile);
}
