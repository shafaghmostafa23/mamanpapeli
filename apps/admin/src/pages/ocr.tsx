// «هوش مصنوعی و OCR» (Team page, Owner / Super Admin): engine, Farazin endpoint and options,
// the write-only API key, and a live test on an image or a PDF page.
import React, { useCallback, useEffect, useState } from 'react';
import { fa } from '@mp/shared';
import { useAdmin } from '../app';
import { ApiError, del, get, put, upload } from '../api';
import { Icon, Labeled, SegFull, btnGhost, btnPrimary, card, input, linkBtn } from '../ui';

type Engine = 'none' | 'sample' | 'farazin' | 'tesseract' | 'mistral';
type Provider = 'farazin' | 'mistral';
interface KeyStatus { set: boolean; source: 'panel' | 'env' | null; updatedAt: string | null; unreadable: boolean }
interface OcrDTO {
  engine: Engine;
  engineFromEnv: boolean;
  textLayer: boolean;
  mistralEndpoint: string;
  mistralModel: string;
  tesseractLangs: string;
  keys: Record<Provider, KeyStatus>;
  tesseract: { version: string; langs: string[] } | null;
  endpoint: string;
  imageFormat: 'auto' | 'base64' | 'dataUri';
  extra: Record<string, unknown>;
  dpi: number;
  maxPages: number;
  concurrency: number;
  figures: boolean;
  key: { set: boolean; source: 'panel' | 'env' | null; updatedAt: string | null; unreadable: boolean };
  poppler: string | null;
}
interface Cmp { cer: number; wordRecall: number; wordPrecision: number; numbers: { ref: number; found: number; missing: string[]; extra: string[] }; latin: { ref: number; found: number; missing: string[]; extra: string[] }; missingWords: string[] }
interface TestRes { kind: 'pdf' | 'image'; engine?: string; page?: number; pages?: number; size: { w: number; h: number } | null; ms: number; format: string; text: string; boxes: number; textLayer: string | null; compare: Cmp | null; raw: unknown }

const sel: React.CSSProperties = { ...input, appearance: 'auto' };
const pct = (x: number) => fa(Math.round(x * 100)) + '٪';
const box: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 10, padding: '14px 16px', borderRadius: 14, background: '#FAF6F9' };

export function OcrSettings() {
  const { toast } = useAdmin();
  const [d, setD] = useState<OcrDTO | null>(null);
  const [draft, setDraft] = useState<(Omit<OcrDTO, 'extra'> & { extra: string }) | null>(null);
  const [key, setKey] = useState('');
  const [mkey, setMkey] = useState('');
  const [testEngine, setTestEngine] = useState<string>('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<TestRes | null>(null);
  const [testPage, setTestPage] = useState('1');
  const [showRaw, setShowRaw] = useState(false);

  const apply = useCallback((x: OcrDTO) => {
    setD(x);
    setDraft({ ...x, extra: Object.keys(x.extra).length ? JSON.stringify(x.extra) : '' });
  }, []);
  useEffect(() => void get<OcrDTO>('/settings/ocr').then(apply).catch((e) => setErr(e instanceof ApiError ? e.message : 'تنظیمات OCR خونده نشد.')), [apply]);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : 'یه مشکلی پیش اومد.');
    } finally {
      setBusy(false);
    }
  };
  if (!d || !draft) return err ? <div style={{ ...card, padding: 20, fontSize: 13, color: '#9A2E48' }}>{err}</div> : null;

  const save = () =>
    run(async () => {
      let extra: Record<string, unknown> = {};
      if (draft.extra.trim()) {
        try {
          extra = JSON.parse(draft.extra);
        } catch {
          throw new ApiError(400, 'فیلدهای اضافه باید JSON معتبر باشن، مثل {"detail": true}');
        }
      }
      apply(
        await put<OcrDTO>('/settings/ocr', {
          engine: draft.engine, textLayer: draft.textLayer, endpoint: draft.endpoint.trim(), imageFormat: draft.imageFormat, extra, dpi: draft.dpi, maxPages: draft.maxPages, concurrency: draft.concurrency, figures: draft.figures,
          mistralEndpoint: draft.mistralEndpoint.trim(), mistralModel: draft.mistralModel.trim(), tesseractLangs: draft.tesseractLangs.trim(),
        }),
      );
      toast('تنظیمات OCR ذخیره شد');
    });
  const saveKey = (provider: Provider = 'farazin') =>
    run(async () => {
      const k = (provider === 'mistral' ? mkey : key).trim();
      setKey(''); // never keep the key in the page longer than needed
      setMkey('');
      apply(await put<OcrDTO>('/settings/ocr/key', { key: k, provider }));
      toast('کلید API ذخیره شد');
    });
  const onTest = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setTest(null);
    await run(async () => setTest(await upload<TestRes>('/settings/ocr/test', f, { page: testPage, engine: testEngine })));
  };
  const n = (v: string) => Number(v.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))) || 0;
  const k = d.key;

  return (
    <div style={{ ...card, padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Icon name="document_scanner" size={24} color="#C23174" />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 16, fontWeight: 700 }}>هوش مصنوعی و OCR</div>
          <div style={{ fontSize: 12.5, color: '#6E5F6F' }}>خوندن سؤال از PDF در «بانک سؤال ← ورود از PDF». فقط Owner و Super Admin این بخش رو می‌بینن.</div>
        </div>
      </div>

      {!d.poppler ? (
        <div style={{ display: 'flex', gap: 8, padding: '10px 14px', borderRadius: 12, background: 'rgba(254,236,200,.7)', color: '#7A520D', fontSize: 13, lineHeight: 1.8 }}>
          <Icon name="warning" size={18} />
          <span>ابزار تبدیل PDF به عکس روی سرور نصب نیست. روی سرور اجرا کن: <code style={{ direction: 'ltr', display: 'inline-block' }}>apt-get install -y poppler-utils</code></span>
        </div>
      ) : null}

      <div style={box}>
        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
          <input type="checkbox" checked={draft.textLayer} onChange={(e) => setDraft({ ...draft, textLayer: e.target.checked })} style={{ marginTop: 4 }} />
          <span>
            <span style={{ fontSize: 13.5, fontWeight: 700 }}>اول متن داخل خود PDF خونده بشه (پیشنهادی)</span>
            <span style={{ display: 'block', fontSize: 12, color: '#6E5F6F', lineHeight: 1.8 }}>PDFهایی که از ادیتور خروجی گرفته شدن متن واقعی دارن: متن، گزینه‌ها، شکل‌ها و فرمول‌ها دقیق و بدون هزینه خونده می‌شن و چیزی از سرور بیرون نمی‌ره. OCR فقط برای صفحه‌های اسکن‌شده استفاده می‌شه.</span>
          </span>
        </label>
      </div>

      <Labeled text="موتور OCR (برای صفحه‌های اسکن‌شده)">
        <SegFull
          items={[['none', 'خاموش'], ['tesseract', 'سلف‌هاستد'], ['farazin', 'فرازین'], ['mistral', 'خارجی (Mistral)'], ['sample', 'دمو']]}
          value={draft.engine}
          onChange={(v) => setDraft({ ...draft, engine: v })}
        />
      </Labeled>
      <div style={{ fontSize: 12, color: '#6E5F6F', lineHeight: 1.9, marginTop: -8 }}>
        {draft.engine === 'tesseract' ? 'Tesseract روی همین سرور اجرا می‌شه: رایگان و بدون ارسال فایل به بیرون؛ دقتش روی چاپ تمیز خوبه ولی فرمول رو کامل نمی‌خونه.'
          : draft.engine === 'farazin' ? 'سرویس ایرانی فرازین؛ هر صفحه یک درخواست پولیه.'
          : draft.engine === 'mistral' ? 'Mistral OCR (خارج از ایران): فرمول‌ها رو هم می‌خونه؛ صفحه‌ها به سرور خارجی فرستاده می‌شن. اگه سرور به api.mistral.ai دسترسی نداره، آدرس یه درگاه با همین API رو بذار.'
          : draft.engine === 'sample' ? 'هر PDF ۸ سؤال نمونه برمی‌گردونه؛ فقط برای دمو.'
          : 'بدون OCR فقط PDFهای متنی خونده می‌شن.'}
      </div>

      {draft.engine === 'tesseract' ? (
        <div style={box}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <Icon name={d.tesseract?.langs.includes('fas') ? 'check_circle' : 'warning'} size={18} color={d.tesseract?.langs.includes('fas') ? '#2E8478' : '#9A2E48'} />
            {d.tesseract ? <span>{d.tesseract.version} · زبان‌ها: <span style={{ direction: 'ltr', display: 'inline-block' }}>{d.tesseract.langs.join(', ')}</span></span> : <span style={{ color: '#9A2E48' }}>روی سرور نصب نیست</span>}
          </div>
          {!d.tesseract?.langs.includes('fas') ? <div style={{ fontSize: 12.5, lineHeight: 1.8 }}>روی سرور اجرا کن: <code style={{ direction: 'ltr', display: 'inline-block' }}>apt-get install -y tesseract-ocr tesseract-ocr-fas</code> (deploy.sh هم خودش نصبش می‌کنه)</div> : null}
          <Labeled text="زبان‌ها"><input value={draft.tesseractLangs} onChange={(e) => setDraft({ ...draft, tesseractLangs: e.target.value })} style={{ ...input, direction: 'ltr', textAlign: 'left' }} /></Labeled>
        </div>
      ) : null}

      {draft.engine === 'mistral' ? (
        <div style={box}>
          <div style={{ fontSize: 13.5, fontWeight: 700 }}>کلید API سرویس Mistral</div>
          <KeyRow k={d.keys.mistral} value={mkey} onChange={setMkey} onSave={() => saveKey('mistral')} onDelete={() => run(async () => (apply(await del<OcrDTO>('/settings/ocr/key?provider=mistral')), toast('کلید حذف شد')))} busy={busy} env="MISTRAL_API_KEY" />
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
            <Labeled text="آدرس سرویس (endpoint)"><input value={draft.mistralEndpoint} onChange={(e) => setDraft({ ...draft, mistralEndpoint: e.target.value })} style={{ ...input, direction: 'ltr', textAlign: 'left' }} /></Labeled>
            <Labeled text="مدل"><input value={draft.mistralModel} onChange={(e) => setDraft({ ...draft, mistralModel: e.target.value })} style={{ ...input, direction: 'ltr', textAlign: 'left' }} /></Labeled>
          </div>
          <div style={{ fontSize: 12, color: '#857685', lineHeight: 1.8 }}>کلید فقط در هدر Authorization فرستاده می‌شه و هیچ‌وقت دوباره نمایش داده نمی‌شه.</div>
        </div>
      ) : null}

      {draft.engine === 'farazin' ? (<>
      <div style={box}>
        <div style={{ fontSize: 13.5, fontWeight: 700 }}>کلید API فرازین</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
          <Icon name={k.set ? 'check_circle' : 'key_off'} size={18} color={k.set ? '#2E8478' : '#9A2E48'} />
          {k.set
            ? k.source === 'panel' ? <span>کلید ذخیره شده{k.updatedAt ? ' · ' + fa(new Date(k.updatedAt).toLocaleDateString('fa-IR')) : ''}</span> : <span>از فایل env سرور (FARAZIN_API_KEY) خونده می‌شه</span>
            : <span style={{ color: '#9A2E48' }}>کلیدی تنظیم نشده</span>}
          {k.unreadable ? <span style={{ color: '#8A5A10' }}>· کلید قبلی با JWT_SECRET فعلی باز نمی‌شه؛ دوباره واردش کن</span> : null}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder={k.set ? 'کلید جدید (جایگزین قبلی می‌شه)' : 'کلید API رو اینجا وارد کن'} style={{ ...input, direction: 'ltr', textAlign: 'left' }} />
          <button disabled={busy || key.trim().length < 8} onClick={() => saveKey("farazin")} style={{ ...btnPrimary, opacity: busy || key.trim().length < 8 ? 0.45 : 1 }}>ذخیره‌ی کلید</button>
          {k.source === 'panel' ? <button disabled={busy} onClick={() => run(async () => (apply(await del<OcrDTO>('/settings/ocr/key')), toast('کلید حذف شد')))} style={{ ...linkBtn, color: '#9A2E48' }}>حذف</button> : null}
        </div>
        <div style={{ fontSize: 12, color: '#857685', lineHeight: 1.8 }}>کلید رمزگذاری‌شده روی سرور نگه داشته می‌شه و هیچ‌وقت دوباره نمایش داده نمی‌شه؛ فقط در هدر X-API-Key به فرازین فرستاده می‌شه.</div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
        <Labeled text="آدرس سرویس (endpoint)"><input value={draft.endpoint} onChange={(e) => setDraft({ ...draft, endpoint: e.target.value })} style={{ ...input, direction: 'ltr', textAlign: 'left' }} /></Labeled>
        <Labeled text="فرمت عکس در درخواست">
          <select value={draft.imageFormat} onChange={(e) => setDraft({ ...draft, imageFormat: e.target.value as OcrDTO['imageFormat'] })} style={sel}>
            <option value="auto">خودکار (base64، اگه رد شد data URI)</option>
            <option value="base64">base64 خالی</option>
            <option value="dataUri">data:image/jpeg;base64,…</option>
          </select>
        </Labeled>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,minmax(0,1fr))', gap: 12 }}>
        <Labeled text="کیفیت (DPI)"><input value={fa(draft.dpi)} onChange={(e) => setDraft({ ...draft, dpi: n(e.target.value) })} inputMode="numeric" style={input} /></Labeled>
        <Labeled text="حداکثر صفحه در هر بار"><input value={fa(draft.maxPages)} onChange={(e) => setDraft({ ...draft, maxPages: n(e.target.value) })} inputMode="numeric" style={input} /></Labeled>
        <Labeled text="درخواست هم‌زمان"><select value={draft.concurrency} onChange={(e) => setDraft({ ...draft, concurrency: Number(e.target.value) })} style={sel}>{[1, 2, 3, 4].map((x) => <option key={x} value={x}>{fa(x)}</option>)}</select></Labeled>
        <Labeled text="بریدن خودکار شکل"><select value={draft.figures ? '1' : '0'} onChange={(e) => setDraft({ ...draft, figures: e.target.value === '1' })} style={sel}><option value="1">روشن (اگه مختصات برگرده)</option><option value="0">خاموش</option></select></Labeled>
      </div>
      <Labeled text="فیلدهای اضافه‌ی درخواست (JSON، اختیاری)"><input value={draft.extra} onChange={(e) => setDraft({ ...draft, extra: e.target.value })} placeholder='{"detail": true}' style={{ ...input, direction: 'ltr', textAlign: 'left' }} /></Labeled>
      </>) : null}
      <div style={{ fontSize: 12, color: '#857685', lineHeight: 1.8 }}>DPI پیشنهادی ۳۰۰ است. هر صفحه یک درخواست جداست و از اعتبار حساب کم می‌کنه. حجم هر عکس حداکثر ۱۰ مگابایته.</div>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button disabled={busy} onClick={save} style={btnPrimary}>ذخیره‌ی تنظیمات</button>
      </div>

      <div style={box}>
        <div style={{ fontSize: 13.5, fontWeight: 700 }}>تست زنده</div>
        <div style={{ fontSize: 12.5, color: '#6E5F6F', lineHeight: 1.8 }}>یه عکس یا PDF بده. برای PDF، صفحه‌ی انتخابی با DPI تنظیم‌شده به عکس تبدیل و خونده می‌شه و با متن داخل خود PDF مقایسه می‌شه. هر تست یک درخواست مصرف می‌کنه.</div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <select value={testEngine} onChange={(e) => setTestEngine(e.target.value)} style={{ ...sel, width: 'auto' }}>
            <option value="">موتور ذخیره‌شده</option>
            <option value="text">فقط متن داخل PDF</option>
            <option value="tesseract">سلف‌هاستد (Tesseract)</option>
            <option value="farazin">فرازین</option>
            <option value="mistral">خارجی (Mistral)</option>
          </select>
          <span style={{ fontSize: 13 }}>صفحه‌ی PDF</span>
          <input value={testPage} onChange={(e) => setTestPage(e.target.value)} style={{ ...input, width: 80 }} />
          <label style={{ ...btnGhost, opacity: busy ? 0.45 : 1, pointerEvents: busy ? 'none' : 'auto' }}>
            <Icon name="upload_file" size={18} />{busy ? 'در حال خوندن…' : 'انتخاب عکس یا PDF'}
            <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf,.pdf" onChange={onTest} style={{ display: 'none' }} />
          </label>

        </div>
        {test ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12.5, color: '#4E4250' }}>
              {test.engine ? <span>موتور: {test.engine === 'text' ? 'متن داخل PDF' : test.engine}</span> : null}
              {test.kind === 'pdf' ? <span>صفحه‌ی {fa(test.page!)} از {fa(test.pages!)}</span> : null}
              {test.size ? <span style={{ direction: 'ltr' }}>{test.size.w}×{test.size.h}px</span> : null}
              <span>{fa((test.ms / 1000).toFixed(1))} ثانیه</span>
              <span>{fa(test.text.length)} نویسه</span>
              <span>{test.boxes ? fa(test.boxes) + ' کادر مختصات' : 'بدون مختصات'}</span>
              <span style={{ direction: 'ltr' }}>format: {test.format}</span>
            </div>
            {test.compare ? (
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 13, fontWeight: 600 }}>
                <span>خطای نویسه (CER): {pct(test.compare.cer)}</span>
                <span>کلمه‌های پیدا‌شده: {pct(test.compare.wordRecall)}</span>
                <span>عددها: {fa(test.compare.numbers.found)}/{fa(test.compare.numbers.ref)}</span>
                <span>لاتین/فرمول: {fa(test.compare.latin.found)}/{fa(test.compare.latin.ref)}</span>
              </div>
            ) : test.kind === 'pdf' && test.engine !== 'text' ? <div style={{ fontSize: 12.5, color: '#857685' }}>این صفحه متن داخلی نداره (اسکن‌شده)، پس مقایسه انجام نشد.</div> : null}
            {test.compare && (test.compare.numbers.missing.length || test.compare.latin.missing.length) ? (
              <div style={{ fontSize: 12.5, lineHeight: 1.9 }}>
                {test.compare.numbers.missing.length ? <div>عددهای جاافتاده: <span style={{ direction: 'ltr', display: 'inline-block' }}>{test.compare.numbers.missing.join(' ')}</span></div> : null}
                {test.compare.latin.missing.length ? <div>لاتین/فرمول جاافتاده: <span style={{ direction: 'ltr', display: 'inline-block' }}>{test.compare.latin.missing.join(' ')}</span></div> : null}
              </div>
            ) : null}
            <div style={{ display: 'grid', gridTemplateColumns: test.textLayer ? '1fr 1fr' : '1fr', gap: 10 }}>
              <Labeled text="خروجی OCR"><textarea readOnly value={test.text} style={{ ...input, height: 260, padding: 10, lineHeight: 1.9, resize: 'vertical' }} /></Labeled>
              {test.textLayer ? <Labeled text="متن داخل PDF"><textarea readOnly value={test.textLayer} style={{ ...input, height: 260, padding: 10, lineHeight: 1.9, resize: 'vertical' }} /></Labeled> : null}
            </div>
            <button onClick={() => setShowRaw(!showRaw)} style={{ ...linkBtn, alignSelf: 'flex-start' }}>{showRaw ? 'بستن پاسخ خام' : 'پاسخ خام سرویس (JSON)'}</button>
            {showRaw ? <pre style={{ direction: 'ltr', textAlign: 'left', fontSize: 11.5, maxHeight: 300, overflow: 'auto', background: '#fff', padding: 10, borderRadius: 10, margin: 0 }}>{JSON.stringify(test.raw, null, 2)}</pre> : null}
          </div>
        ) : null}
      </div>
      {err ? <div style={{ fontSize: 13, color: '#9A2E48' }}>{err}</div> : null}
    </div>
  );
}

function KeyRow({ k, value, onChange, onSave, onDelete, busy, env }: { k: KeyStatus; value: string; onChange: (v: string) => void; onSave: () => void; onDelete: () => void; busy: boolean; env: string }) {
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
        <Icon name={k.set ? 'check_circle' : 'key_off'} size={18} color={k.set ? '#2E8478' : '#9A2E48'} />
        {k.set ? (k.source === 'panel' ? <span>کلید ذخیره شده{k.updatedAt ? ' · ' + fa(new Date(k.updatedAt).toLocaleDateString('fa-IR')) : ''}</span> : <span>از فایل env سرور ({env}) خونده می‌شه</span>) : <span style={{ color: '#9A2E48' }}>کلیدی تنظیم نشده</span>}
        {k.unreadable ? <span style={{ color: '#8A5A10' }}>· کلید قبلی با JWT_SECRET فعلی باز نمی‌شه؛ دوباره واردش کن</span> : null}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <input type="password" autoComplete="off" spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} placeholder={k.set ? 'کلید جدید (جایگزین قبلی می‌شه)' : 'کلید API رو اینجا وارد کن'} style={{ ...input, direction: 'ltr', textAlign: 'left' }} />
        <button disabled={busy || value.trim().length < 8} onClick={onSave} style={{ ...btnPrimary, opacity: busy || value.trim().length < 8 ? 0.45 : 1 }}>ذخیره‌ی کلید</button>
        {k.source === 'panel' ? <button disabled={busy} onClick={onDelete} style={{ ...linkBtn, color: '#9A2E48' }}>حذف</button> : null}
      </div>
    </>
  );
}
