// Texts of the app's popups, bottom sheets and intro screens that the admin can edit
// (App Experience → Texts). The app always has these defaults; the admin stores only overrides.
// `{n}`-style placeholders are filled by the app (see `fillText`).

export interface TextSlot {
  key: string;
  group: string; // section title in the admin
  label: string;
  def: string;
  multiline?: boolean;
  /** placeholders the app fills, shown as a hint in the admin */
  vars?: string[];
  max?: number;
}

export const TEXT_GROUPS = [
  'صفحه‌ی شروع',
  'معرفی (اسلایدها)',
  'لودینگ آزمون',
  'شیت «آزمونت آماده‌ست»',
  'شمارش معکوس',
  'شیت پایان آزمون',
  'شیت تموم شدن زمان',
  'شیت بازیابی رمز',
  'شیت «امتیاز چطور حساب می‌شه»',
  'شیت گروه رقابتی',
  'جشن نتیجه',
  'خانه و آزمون‌ها',
  'ساخت آزمون',
  'ارتباط با منتور',
] as const;

export const TEXT_SLOTS: TextSlot[] = [
  { key: 'splash.tagline', group: 'صفحه‌ی شروع', label: 'شعار زیر لوگو', def: 'آزمون بساز، آروم جواب بده،\nپیشرفتت رو ببین.', multiline: true, max: 90 },
  { key: 'splash.cta', group: 'صفحه‌ی شروع', label: 'دکمه‌ی اصلی', def: 'شروع کنیم', max: 24 },
  { key: 'splash.login', group: 'صفحه‌ی شروع', label: 'لینک ورود', def: 'حساب دارم، وارد می‌شم', max: 32 },

  { key: 'onb1.t', group: 'معرفی (اسلایدها)', label: 'اسلاید ۱ · عنوان', def: 'آزمون‌سازی در چند ثانیه', max: 40 },
  { key: 'onb1.b', group: 'معرفی (اسلایدها)', label: 'اسلاید ۱ · متن', def: 'درس، فصل و تعداد سؤال رو انتخاب کن؛ مامان پاپلی آزمونت رو از بانک سؤال آماده می‌کنه.', multiline: true, max: 160 },
  { key: 'onb2.t', group: 'معرفی (اسلایدها)', label: 'اسلاید ۲ · عنوان', def: 'آروم و بی‌استرس جواب بده', max: 40 },
  { key: 'onb2.b', group: 'معرفی (اسلایدها)', label: 'اسلاید ۲ · متن', def: 'تایمر کم‌رنگه، هر وقت خواستی بین سؤال‌ها جابه‌جا می‌شی و جوابت رو عوض می‌کنی.', multiline: true, max: 160 },
  { key: 'onb3.t', group: 'معرفی (اسلایدها)', label: 'اسلاید ۳ · عنوان', def: 'پیشرفتت رو ببین', max: 40 },
  { key: 'onb3.b', group: 'معرفی (اسلایدها)', label: 'اسلاید ۳ · متن', def: 'دقت، سرعت و روند هر درس رو جدا دنبال کن و توی گروه رقابتی کنار هم‌کلاسی‌هات بدرخش.', multiline: true, max: 160 },

  { key: 'load.1', group: 'لودینگ آزمون', label: 'پیام ۱', def: 'داریم سؤال‌ها رو از بانک انتخاب می‌کنیم…', max: 60 },
  { key: 'load.2', group: 'لودینگ آزمون', label: 'پیام ۲', def: 'زمان استاندارد رو حساب می‌کنیم…', max: 60 },
  { key: 'load.3', group: 'لودینگ آزمون', label: 'پیام ۳', def: 'آزمونت تقریباً آماده‌ست!', max: 60 },

  { key: 'prep.kicker', group: 'شیت «آزمونت آماده‌ست»', label: 'عنوان کوچک', def: 'آزمونت آماده‌ست!', max: 30 },
  { key: 'prep.note', group: 'شیت «آزمونت آماده‌ست»', label: 'توضیح زمان', def: 'یعنی حدود {sec} ثانیه برای هر سؤال. وقتی این زمان تموم بشه، خودت انتخاب می‌کنی ادامه بدی یا آزمون رو ببندی.', multiline: true, vars: ['{sec}'], max: 200 },
  { key: 'prep.noteDesc', group: 'شیت «آزمونت آماده‌ست»', label: 'توضیح آزمون تشریحی', def: 'هر سؤال رو روی کاغذ حل کن، بعد پاسخ رو ببین و خودت بزن که درست حل کردی یا نه.', multiline: true, max: 200 },
  { key: 'prep.notePractice', group: 'شیت «آزمونت آماده‌ست»', label: 'توضیح آزمون آموزشی', def: 'این آزمون تایمر نداره. بعد از جواب دادن هر سؤال «مشاهده‌ی پاسخ» رو بزن، توضیح رو بخون و برو سؤال بعد.', multiline: true, max: 200 },
  { key: 'prep.cta', group: 'شیت «آزمونت آماده‌ست»', label: 'دکمه', def: 'شروع آزمون', max: 24 },

  { key: 'countdown.text', group: 'شمارش معکوس', label: 'متن زیر عدد', def: 'آماده باش، آزمون شروع می‌شه', max: 50 },

  { key: 'finish.title', group: 'شیت پایان آزمون', label: 'عنوان', def: 'آزمون رو تموم کنیم؟', max: 40 },
  { key: 'finish.blanks', group: 'شیت پایان آزمون', label: 'متن وقتی سؤال نزده هست', def: '{n} سؤال رو هنوز جواب ندادی. سؤال‌های نزده نمره‌ی منفی ندارن.', multiline: true, vars: ['{n}'], max: 160 },
  { key: 'finish.done', group: 'شیت پایان آزمون', label: 'متن وقتی همه جواب داده شده', def: 'به همه‌ی سؤال‌ها جواب دادی. آماده‌ی دیدن نتیجه‌ای؟', multiline: true, max: 160 },
  { key: 'finish.cta', group: 'شیت پایان آزمون', label: 'دکمه‌ی پایان', def: 'پایان آزمون', max: 24 },
  { key: 'finish.back', group: 'شیت پایان آزمون', label: 'دکمه‌ی ادامه', def: 'ادامه آزمون', max: 24 },

  { key: 'timeup.body', group: 'شیت تموم شدن زمان', label: 'متن', def: 'زمان استاندارد آزمونت تموم شده. می‌خوای آزمون رو پایان بدی یا ادامه بدی؟', multiline: true, max: 160 },

  { key: 'forgot.title', group: 'شیت بازیابی رمز', label: 'عنوان', def: 'بازیابی رمز عبور', max: 40 },
  { key: 'forgot.body', group: 'شیت بازیابی رمز', label: 'متن', def: 'به پشتیبانی مامان پاپلی پیام بده و شماره موبایلی که باهاش ثبت‌نام کردی رو بفرست. همکارامون رمزت رو بازیابی می‌کنن.', multiline: true, max: 220 },

  { key: 'pts.title', group: 'شیت «امتیاز چطور حساب می‌شه»', label: 'عنوان', def: 'امتیاز چطور حساب می‌شه؟', max: 40 },
  { key: 'pts.acc', group: 'شیت «امتیاز چطور حساب می‌شه»', label: 'توضیح امتیاز دقت', def: 'هر پاسخ درست، امتیاز درس خودش رو داره. پاسخ غلط و نزده امتیاز دقت نداره.', multiline: true, max: 200 },
  { key: 'pts.spd', group: 'شیت «امتیاز چطور حساب می‌شه»', label: 'توضیح امتیاز سرعت', def: 'اگه آزمون رو در نصف زمان استاندارد یا کمتر تموم کنی، امتیاز سرعت کامل می‌گیری؛ هرچی به زمان استاندارد نزدیک‌تر بشی کمتر می‌شه و بعد از اون صفره. فقط پاسخ‌های درست حساب می‌شن.', multiline: true, max: 300 },

  { key: 'comp.title', group: 'شیت گروه رقابتی', label: 'عنوان', def: 'گروه رقابتی چطور کار می‌کنه؟', max: 40 },
  { key: 'comp.intro', group: 'شیت گروه رقابتی', label: 'متن اول', def: 'مشاورت تو رو با چند دانش‌آموز هم‌مقطع توی یه گروه قرار می‌ده. هر آزمونی که توی اپ می‌دی، توی جدول گروه حساب می‌شه.', multiline: true, max: 220 },

  { key: 'cel.cta', group: 'جشن نتیجه', label: 'دکمه', def: 'دیدن کارنامه', max: 24 },

  { key: 'home.emptyTitle', group: 'خانه و آزمون‌ها', label: 'خانه · عنوان وقتی آزمونی نیست', def: 'اولین آزمونت رو بساز', max: 40 },
  { key: 'exams.emptyTitle', group: 'خانه و آزمون‌ها', label: 'آزمون‌ها · عنوان حالت خالی', def: 'هنوز هیچ آزمونی نساختی', max: 40 },
  { key: 'exams.emptyBody', group: 'خانه و آزمون‌ها', label: 'آزمون‌ها · متن حالت خالی', def: 'درس و فصلت رو انتخاب کن، تستی یا تشریحی؛ چند ثانیه بعد آزمونت آماده‌ست.', multiline: true, max: 160 },

  { key: 'builder.kindTitle', group: 'ساخت آزمون', label: 'سؤال مرحله‌ی اول', def: 'چه نوع آزمونی می‌خوای؟', max: 40 },
  { key: 'builder.mcq', group: 'ساخت آزمون', label: 'توضیح آزمون تستی', def: 'چهارگزینه‌ای با نمره‌ی منفی، مثل کنکور.', max: 80 },
  { key: 'builder.desc', group: 'ساخت آزمون', label: 'توضیح آزمون تشریحی', def: 'حل روی کاغذ، بعد پاسخ رو ببین و خودت تصحیح کن.', max: 80 },
  { key: 'builder.modeTitle', group: 'ساخت آزمون', label: 'سؤال مدل آزمون تستی', def: 'کدوم مدل تستی رو می‌خوای؟', max: 40 },
  { key: 'builder.timed', group: 'ساخت آزمون', label: 'توضیح تستی زمان‌دار', def: 'مثل جلسه‌ی کنکور: تایمر داره، پاسخ‌ها آخر آزمون معلوم می‌شن و امتیاز سرعت هم می‌گیری.', max: 120 },
  { key: 'builder.practice', group: 'ساخت آزمون', label: 'توضیح تستی بدون زمان (آموزشی)', def: 'بدون تایمر و استرس: بعد از هر سؤال پاسخ درست و توضیحش رو می‌بینی، بعد میری سؤال بعد.', max: 120 },

  { key: 'mentor.title', group: 'ارتباط با منتور', label: 'عنوان صفحه و کارت خانه', def: 'ارتباط با منتور', max: 30 },
  { key: 'mentor.note', group: 'ارتباط با منتور', label: 'متن بالای گفتگو', def: 'پیام‌ها فقط بین تو و منتورت دیده می‌شه', max: 80 },
];

export const TEXT_DEFAULTS: Record<string, string> = Object.fromEntries(TEXT_SLOTS.map((t) => [t.key, t.def]));

/** Replaces `{name}` placeholders. Unknown placeholders are left as they are. */
export function fillText(t: string, vars?: Record<string, string | number>): string {
  if (!vars) return t;
  return t.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
