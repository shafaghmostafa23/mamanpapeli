// PDF question extraction engines (picked in the admin, «هوش مصنوعی و OCR»; default PDF_EXTRACTOR):
//
//   none    — returns a clear error; admins add questions by hand or via Excel.
//   sample  — demo mode: any PDF returns the 8 sample questions from the provided konkur PDF
//             (the behaviour of the design prototype).
//   farazin — real OCR through Farazin's Persian OCR API, run in the background (src/ocr/).
import type { OptionValue } from '@mp/shared';

export interface ExtractedQuestion {
  page: number;
  grade: string;
  lesson: string;
  text: string;
  statements: string[];
  options: OptionValue[];
  cols: number | null;
  figure: string | null;
  answer: number | null;
  explanation: string;
}
export type ExtractResult = { ok: true; items: ExtractedQuestion[] } | { ok: false; error: string };

export const SAMPLE_PDF_QUESTIONS: ExtractedQuestion[] = [
  { page: 1, grade: 'یازدهم', lesson: 'زیست‌شناسی', text: 'در ارتباط با تنظیمات شیمیایی بدن یک مرد ۲۰ ساله، کدام مورد را می‌توان بیان نمود؟', statements: [], options: ['هورمون جنسی مردانه، بر افزایش ماده‌ی زمینه‌ای استخوان و تراکم آن تأثیرگذار است.', 'با ترشح طولانی‌مدت کورتیزول، تولید رشته‌های اکتین و میوزین در عضلات اسکلتی افزایش می‌یابد.', 'در پی آسیب به یاخته‌های ترشح‌کننده‌ی انسولین، غلظت گلیسرول در خون فرد کاهش محسوسی می‌یابد.', 'در انتهای روزه‌داری و هم‌زمان شدن آن با فعالیت‌های ورزشی شدید، ابتدا ترشح گلوکاگون و سپس ترشح انسولین کاهش می‌یابد.'], cols: null, figure: null, answer: null, explanation: '' },
  { page: 1, grade: 'یازدهم', lesson: 'زیست‌شناسی', text: 'در ماهیچه‌ی توأم فردی بالغ، تارهای عضلانی به دو رنگ سفید و قرمز دیده می‌شوند؛ در این باره کدام گزینه نادرست است؟', statements: [], options: ['تار عضلانی واجد میوگلوبین کمتر، واجد کانال‌های کلسیمی کمتری در غشای شبکه‌ی آندوپلاسمی خود است.', 'تار عضلانی واجد میتوکندری‌های بیشتر، ارتباطات و تبادلات بیشتری نسبت به تار دیگر با مویرگ‌های خونی دارد.', 'تار عضلانی که برای شنا کردن ویژه شده است، در صورت نبود اکسیژن، به میزان بیشتری تحت تأثیر قرار می‌گیرد.', 'تار عضلانی که در افراد کم‌تحرک بیشتر دیده می‌شود، بیشتر انرژی لازم برای انقباض خود را از گلوکز به دست می‌آورد.'], cols: null, figure: null, answer: null, explanation: '' },
  { page: 1, grade: 'یازدهم', lesson: 'زیست‌شناسی', text: 'با در نظر گرفتن محل‌های قرارگیری غدد در بدن انسان، چند مورد به درستی بیان شده است؟', statements: ['بزرگ‌ترین بخش غده‌ی هیپوفیز نسبت به سایر بخش‌های آن کمی در سطح پایین‌تر قرار دارد.', 'بخش میانی غده‌ی هیپوفیز در تشکیل ساقه‌ی متصل‌کننده‌ی آن به هیپوتالاموس شرکت نمی‌کند.', 'غده‌ی پانکراس در جلوی سرخرگ آئورت و بزرگ‌سیاهرگ زیرین در حفره‌ی شکمی قرار گرفته است.', 'غده‌ی اپی‌فیز به بخش‌های بزرگ‌تر برجستگی‌های چهارگانه نسبت به بخش‌های کوچک‌تر آن نزدیک‌تر است.'], options: ['۴', '۳', '۲', '۱'], cols: null, figure: null, answer: null, explanation: '' },
  { page: 6, grade: 'دهم', lesson: 'ریاضی', text: 'در شکل مقابل EF ∥ KL ∥ BC است. اگر AF = FL = LC و KL = ۴ باشد، مقدار x چقدر است؟', statements: [], options: ['۱۶', '۱۸', '۲۰', '۲۴'], cols: 2, figure: 'sample/q-fig-22.png', answer: null, explanation: '' },
  { page: 6, grade: 'دهم', lesson: 'ریاضی', text: 'در شکل داده‌شده، AB = ۴AM و BC = ۵/۲ NC است. مساحت مثلث BMN چند برابر مساحت مثلث ABC است؟', statements: [], options: [['۲', '۲۰'], ['۹', '۲۰'], ['۶', '۲۰'], ['۳', '۲۰']], cols: 4, figure: 'sample/q-fig-23.png', answer: null, explanation: '' },
  { page: 6, grade: 'دهم', lesson: 'ریاضی', text: 'در ذوزنقه‌ی ABCD، پاره‌خط MN موازی قاعده‌هاست و MA/MD = ۲/۳ است. اندازه‌ی MN کدام است؟', statements: [], options: ['۸', '۸٫۷۵', '۹', '۹٫۵'], cols: 2, figure: 'sample/q-fig-24.png', answer: null, explanation: '' },
  { page: 6, grade: 'دهم', lesson: 'ریاضی', text: 'در شکل زیر AD نیمساز زاویه‌ی A است. اگر DH = ۲x، DK = ۳x − ۲ و AB = ۵ باشد، مساحت مثلث ABD کدام است؟', statements: [], options: ['۱۰', '۲۰', '۱۲', '۲۴'], cols: 2, figure: 'sample/q-fig-25.png', answer: null, explanation: '' },
  { page: 6, grade: 'دهم', lesson: 'ریاضی', text: 'اگر (۴x + ۵y) / (۵y − ۴x) = ۸/۷ باشد، حاصل عبارت x/y کدام است؟', statements: [], options: [['۱', '۱۲'], ['۵', '۱۲'], '−۴', '۲'], cols: 4, figure: null, answer: null, explanation: '' },
];

export async function extractPdf(mode: 'none' | 'sample' | string, _pdf: Buffer): Promise<ExtractResult> {
  if (mode === 'sample') return { ok: true, items: SAMPLE_PDF_QUESTIONS.map((q) => ({ ...q })) };
  return {
    ok: false,
    error: 'استخراج خودکار سؤال از PDF به موتور OCR نیاز داره که هنوز فعال نشده. در «تیم و تنظیمات ← هوش مصنوعی و OCR» فعالش کن، یا فعلاً سؤال‌ها رو دستی یا از اکسل وارد کن.',
  };
}
