// «هوش مصنوعی و OCR» settings (Owner / Super Admin only): engine, Farazin endpoint and options,
// the write-only API key, and a live test on an uploaded image or PDF page.
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import type { DB } from '../db.ts';
import { bad, forbidden, isOwnerish, makeGuards, type Config } from '../core.ts';
import { readCapped, imageSize } from '../uploads.ts';
import { clearProviderKey, engineOf, getOcrSettings, keyStatus, setOcrSettings, setProviderKey, type OcrEngine, type OcrSettings } from '../ocr/config.ts';
import { OcrError } from '../ocr/farazin.ts';
import { engineProblem, isOcrEngine, ocrImage, ocrKeys } from '../ocr/engine.ts';
import { ocrPdfPage } from '../ocr/jobs.ts';
import { tesseractInfo } from '../ocr/tesseract.ts';
import { readPageLayout, hasTextLayer } from '../ocr/textlayer.ts';
import { parseBookletPage } from '../ocr/booklet.ts';
import { lessons as allLessons } from '../repo.ts';
import { compareTexts } from '../ocr/compare.ts';
import { pageCount, pageText, popplerVersion, PopplerMissing } from '../ocr/poppler.ts';

export default async function ocrRoutes(app: FastifyInstance, opts: { db: DB; uploadsDir: string; cfg: Config }) {
  const { db, cfg } = opts;
  app.addHook('preHandler', makeGuards(db).staff);
  const owner = (req: { staff?: { role: string } }) => {
    if (!req.staff || !isOwnerish(req.staff.role as never)) throw forbidden('فقط Owner و Super Admin به تنظیمات OCR دسترسی دارن.');
  };

  const dto = async () => {
    const s = getOcrSettings(db);
    return {
      ...s,
      engine: engineOf(s, cfg),
      engineFromEnv: s.engine == null,
      key: keyStatus(db, cfg, 'farazin'),
      keys: { farazin: keyStatus(db, cfg, 'farazin'), mistral: keyStatus(db, cfg, 'mistral') },
      poppler: await popplerVersion(),
      tesseract: await tesseractInfo(),
    };
  };

  app.get('/settings/ocr', async (req) => {
    owner(req);
    return dto();
  });

  const settingsSchema = z.object({
    engine: z.enum(['none', 'sample', 'farazin', 'tesseract', 'mistral']),
    textLayer: z.boolean().default(true),
    mistralEndpoint: z.string().trim().url().refine((u) => /^https:\/\//.test(u) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(u), 'آدرس باید با https شروع بشه').default('https://api.mistral.ai/v1/ocr'),
    mistralModel: z.string().trim().min(1).max(80).regex(/^[\w.\-:/]+$/).default('mistral-ocr-latest'),
    tesseractLangs: z.string().trim().regex(/^[a-z_]+(\+[a-z_]+)*$/).default('fas+eng'),
    // https only (the key travels in a header); plain http is allowed for a local mock / proxy
    endpoint: z.string().trim().url().refine((u) => /^https:\/\//.test(u) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(u), 'آدرس باید با https شروع بشه'),
    imageFormat: z.enum(['auto', 'base64', 'dataUri']),
    extra: z.record(z.string(), z.unknown()).default({}),
    dpi: z.number().int().min(150).max(400),
    maxPages: z.number().int().min(1).max(200),
    concurrency: z.number().int().min(1).max(4),
    figures: z.boolean(),
  });
  app.put('/settings/ocr', async (req) => {
    owner(req);
    const r = settingsSchema.safeParse(req.body);
    if (!r.success) throw bad(r.error.issues[0]?.message.startsWith('آدرس') ? r.error.issues[0].message : 'تنظیمات OCR معتبر نیست.');
    if ('image' in r.data.extra || 'api_key' in r.data.extra) throw bad('فیلدهای اضافه نباید image یا کلید داشته باشن.');
    setOcrSettings(db, r.data as OcrSettings);
    return dto();
  });

  /** Write-only: the key is stored encrypted and never returned. */
  const provider = z.enum(['farazin', 'mistral']).default('farazin');
  app.put('/settings/ocr/key', async (req) => {
    owner(req);
    const b = z.object({ key: z.string(), provider }).parse(req.body);
    const key = b.key.trim();
    if (key.length < 8 || key.length > 512 || /\s/.test(key)) throw bad('کلید API معتبر به نظر نمی‌رسه.');
    setProviderKey(db, cfg, b.provider, key);
    return dto();
  });
  app.delete('/settings/ocr/key', async (req) => {
    owner(req);
    clearProviderKey(db, provider.parse((req.query as { provider?: string }).provider));
    return dto();
  });

  /**
   * Live test: an image (jpg/png/webp) is sent as-is; a PDF page (field `page`, default 1) is rendered
   * at the configured DPI first and the OCR text is compared with the PDF's own text layer.
   */
  app.post('/settings/ocr/test', async (req) => {
    owner(req);
    const s = getOcrSettings(db);
    const keys = ocrKeys(db, cfg);
    const f = await req.file();
    if (!f) throw bad('فایلی نفرستادی.');
    const buf = await readCapped(f, 20 * 1048576, 'حجم فایل بیشتر از ۲۰ مگابایته.');
    const fields = f.fields as Record<string, { value?: unknown } | undefined>;
    const pageField = fields.page?.value;
    const page = Math.max(1, Number(String(pageField ?? '1').replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))) || 1);
    // engine to test: the one picked in the form ('text' = the PDF's own text only), else the saved one
    const want = String(fields.engine?.value ?? '');
    const engine: OcrEngine | 'text' = want === 'text' || isOcrEngine(want as OcrEngine) ? (want as OcrEngine | 'text') : engineOf(s, cfg);
    if (engine !== 'text') {
      if (!isOcrEngine(engine)) throw bad('یه موتور OCR انتخاب کن (یا «فقط متن داخل PDF»).');
      const p = engineProblem(engine, keys);
      if (p) throw bad(p);
    }
    try {
      if (buf.subarray(0, 5).toString('ascii') === '%PDF-') {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-ocrtest-'));
        try {
          const file = path.join(dir, 'in.pdf');
          fs.writeFileSync(file, buf);
          const total = await pageCount(file);
          if (page > total) throw bad(`PDF فقط ${total} صفحه داره.`);
          const layer = await pageText(file, page).catch(() => '');
          if (engine === 'text') {
            const l = await readPageLayout(file, page);
            const bp = hasTextLayer(l) ? parseBookletPage(l, allLessons(db).map((x) => x.name)) : null;
            const text = l.words.length ? layer : '';
            return { kind: 'pdf', engine, page, pages: total, size: null, ms: 0, format: 'text', text, boxes: l.words.length, sampleWords: [], textLayer: null, compare: null, raw: { textLayer: hasTextLayer(l), booklet: bp ? { questions: bp.questions.length, withImage: bp.questions.filter((q) => q.hasImage).length, withFormula: bp.questions.filter((q) => q.hasFormula).length } : null } };
          }
          const { size, res } = await ocrPdfPage(file, page, s, engine, keys);
          return { kind: 'pdf', engine, page, pages: total, size, ms: res.ms, format: res.format, text: res.text, boxes: res.words.length, sampleWords: res.words.slice(0, 15), textLayer: layer.slice(0, 8000), compare: layer.trim() ? compareTexts(res.text, layer) : null, raw: res.raw };
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      }
      if (engine === 'text') throw bad('«فقط متن داخل PDF» فقط برای فایل PDF معنی داره.');
      const size = imageSize(buf);
      const mime = buf[0] === 0xff ? 'image/jpeg' : buf.readUInt32BE(0) === 0x89504e47 ? 'image/png' : buf.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : null;
      if (!mime || !size) throw bad('فقط عکس JPG / PNG / WEBP یا PDF قبول می‌شه.');
      const res = await ocrImage(engine, s, keys, buf, mime);
      return { kind: 'image', engine, size, ms: res.ms, format: res.format, text: res.text, boxes: res.words.length, sampleWords: res.words.slice(0, 15), textLayer: null, compare: null, raw: res.raw };
    } catch (e) {
      if (e instanceof OcrError) throw bad(e.message);
      if (e instanceof PopplerMissing) throw bad('ابزار تبدیل PDF (poppler-utils) روی سرور نصب نیست.');
      throw e;
    }
  });
}
