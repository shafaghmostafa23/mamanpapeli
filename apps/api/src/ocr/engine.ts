// One entry point for "OCR this page image", whatever engine the admin picked.
import type { DB } from '../db.ts';
import type { Config } from '../core.ts';
import { engineOf, providerKey, type OcrEngine, type OcrSettings } from './config.ts';
import { farazinOcr, OcrError, type OcrResult } from './farazin.ts';
import { mistralOcr } from './mistral.ts';
import { tesseractOcr } from './tesseract.ts';

export interface OcrKeys {
  farazin: string;
  mistral: string;
}
export const ocrKeys = (db: DB, cfg: Config): OcrKeys => ({ farazin: providerKey(db, cfg, 'farazin'), mistral: providerKey(db, cfg, 'mistral') });

export const ENGINE_NAMES: Record<OcrEngine, string> = {
  none: 'خاموش',
  sample: 'نمونه (دمو)',
  farazin: 'OCR فرازین',
  tesseract: 'Tesseract (روی سرور خودمون)',
  mistral: 'Mistral OCR (سرویس خارجی)',
};

/** Engines that OCR images (as opposed to none / sample). */
export const isOcrEngine = (e: OcrEngine): e is 'farazin' | 'tesseract' | 'mistral' => e === 'farazin' || e === 'tesseract' || e === 'mistral';

/** Why this engine can't run yet, or null when it's ready. */
export function engineProblem(e: OcrEngine, keys: OcrKeys): string | null {
  if (e === 'farazin' && !keys.farazin) return 'کلید API فرازین تنظیم نشده. در «تیم و تنظیمات ← هوش مصنوعی و OCR» واردش کن.';
  if (e === 'mistral' && !keys.mistral) return 'کلید API سرویس Mistral تنظیم نشده. در «تیم و تنظیمات ← هوش مصنوعی و OCR» واردش کن.';
  if (!isOcrEngine(e)) return 'این صفحه متن داخلی نداره (اسکن‌شده‌ست) و هیچ موتور OCRی فعال نیست. در «تیم و تنظیمات ← هوش مصنوعی و OCR» یکی رو انتخاب کن.';
  return null;
}

export async function ocrImage(engine: OcrEngine, s: OcrSettings, keys: OcrKeys, image: Buffer, mime: string, fetchImpl?: typeof fetch): Promise<OcrResult> {
  const p = engineProblem(engine, keys);
  if (p) throw new OcrError(p, null, false);
  if (engine === 'tesseract') return tesseractOcr(image, { langs: s.tesseractLangs });
  if (engine === 'mistral') return mistralOcr(image, mime, { endpoint: s.mistralEndpoint, model: s.mistralModel, apiKey: keys.mistral, fetchImpl });
  return farazinOcr(image, mime, { endpoint: s.endpoint, apiKey: keys.farazin, imageFormat: s.imageFormat, extra: s.extra, fetchImpl });
}

export const resolveEngine = (s: OcrSettings, cfg: Config) => engineOf(s, cfg);
