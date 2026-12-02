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
import { clearFarazinKey, engineOf, farazinKey, getOcrSettings, keyStatus, setFarazinKey, setOcrSettings, type OcrSettings } from '../ocr/config.ts';
import { farazinOcr, OcrError } from '../ocr/farazin.ts';
import { ocrPdfPage } from '../ocr/jobs.ts';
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
    return { ...s, engine: engineOf(s, cfg), engineFromEnv: s.engine == null, key: keyStatus(db, cfg), poppler: await popplerVersion() };
  };

  app.get('/settings/ocr', async (req) => {
    owner(req);
    return dto();
  });

  const settingsSchema = z.object({
    engine: z.enum(['none', 'sample', 'farazin']),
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
  app.put('/settings/ocr/key', async (req) => {
    owner(req);
    const key = z.object({ key: z.string() }).parse(req.body).key.trim();
    if (key.length < 8 || key.length > 512 || /\s/.test(key)) throw bad('کلید API معتبر به نظر نمی‌رسه.');
    setFarazinKey(db, cfg, key);
    return dto();
  });
  app.delete('/settings/ocr/key', async (req) => {
    owner(req);
    clearFarazinKey(db);
    return dto();
  });

  /**
   * Live test: an image (jpg/png/webp) is sent as-is; a PDF page (field `page`, default 1) is rendered
   * at the configured DPI first and the OCR text is compared with the PDF's own text layer.
   */
  app.post('/settings/ocr/test', async (req) => {
    owner(req);
    const key = farazinKey(db, cfg);
    if (!key) throw bad('اول کلید API فرازین رو ذخیره کن.');
    const s = getOcrSettings(db);
    const f = await req.file();
    if (!f) throw bad('فایلی نفرستادی.');
    const buf = await readCapped(f, 20 * 1048576, 'حجم فایل بیشتر از ۲۰ مگابایته.');
    const pageField = (f.fields as Record<string, { value?: unknown } | undefined>).page?.value;
    const page = Math.max(1, Number(String(pageField ?? '1').replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))) || 1);
    try {
      if (buf.subarray(0, 5).toString('ascii') === '%PDF-') {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-ocrtest-'));
        try {
          const file = path.join(dir, 'in.pdf');
          fs.writeFileSync(file, buf);
          const total = await pageCount(file);
          if (page > total) throw bad(`PDF فقط ${total} صفحه داره.`);
          const { size, res } = await ocrPdfPage(file, page, s, key);
          const layer = await pageText(file, page).catch(() => '');
          return { kind: 'pdf', page, pages: total, size, ms: res.ms, format: res.format, text: res.text, boxes: res.words.length, sampleWords: res.words.slice(0, 15), textLayer: layer.slice(0, 8000), compare: layer.trim() ? compareTexts(res.text, layer) : null, raw: res.raw };
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      }
      const size = imageSize(buf);
      const mime = buf[0] === 0xff ? 'image/jpeg' : buf.readUInt32BE(0) === 0x89504e47 ? 'image/png' : buf.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : null;
      if (!mime || !size) throw bad('فقط عکس JPG / PNG / WEBP یا PDF قبول می‌شه.');
      const res = await farazinOcr(buf, mime, { endpoint: s.endpoint, apiKey: key, imageFormat: s.imageFormat, extra: s.extra });
      return { kind: 'image', size, ms: res.ms, format: res.format, text: res.text, boxes: res.words.length, sampleWords: res.words.slice(0, 15), textLayer: null, compare: null, raw: res.raw };
    } catch (e) {
      if (e instanceof OcrError) throw bad(e.message);
      if (e instanceof PopplerMissing) throw bad('ابزار تبدیل PDF (poppler-utils) روی سرور نصب نیست.');
      throw e;
    }
  });
}
