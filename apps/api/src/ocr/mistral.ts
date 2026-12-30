import {combined,retry,retryAfter} from '../resilience.ts';
import {limits} from '../policy.ts';
// Foreign OCR: Mistral OCR (document → Markdown, formulas as LaTeX). The endpoint is configurable,
// so the same request also works through a gateway with the same API (e.g. AvalAI's /v1/ocr) when
// api.mistral.ai isn't reachable from the server. The key goes only in the Authorization header.
//   POST {endpoint}  { model, document: { type: 'image_url', image_url: 'data:image/jpeg;base64,…' } }
//   → { pages: [{ index, markdown, images: [...] }] }
// It returns no word boxes, so pages read this way go through the plain-text question parser.
import { OcrError, type OcrResult } from './farazin.ts';
import { latexToText } from './latex.ts';

export const MISTRAL_DEFAULT_ENDPOINT = 'https://api.mistral.ai/v1/ocr';
export const MISTRAL_DEFAULT_MODEL = 'mistral-ocr-latest';

const mask = (s: string, key: string) => (key && key.length >= 4 ? s.split(key).join('***') : s);

/** Markdown of one page → plain lines the question parser understands. */
export function markdownToText(md: string): string {
  return md
    .split('\n')
    .map((l) =>
      latexToText(
        l
          .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // image references
          .replace(/^#{1,6}\s*/, '') // headings
          .replace(/\*\*|__/g, '') // bold
          .replace(/^\s*\|(.*)\|\s*$/, (_, x: string) => x.split('|').map((c) => c.trim()).filter(Boolean).join('  ')) // table rows
          .replace(/^\s*\|?\s*:?-{3,}.*$/, ''), // table rules
      ),
    )
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
}

export async function mistralOcr(...args:Parameters<typeof once>){
  const [image,mime,opts]=args;
  return retry(ms=>once(image,mime,{...opts,timeoutMs:ms}),opts.timeoutMs??limits.remote,
    e=>e instanceof OcrError && e.retryable && e.status!==null ? e.waitMs:null);
}
async function once(
  image: Buffer,
  mime: string,
  o: { endpoint: string; model: string; apiKey: string; fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<OcrResult> {
  if (!o.apiKey) throw new OcrError('کلید API سرویس Mistral تنظیم نشده.', null, false);
  const t0 = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? limits.remote);
  let body:string;
  let res: Response;
  try {
    res = await (o.fetchImpl ?? fetch)(o.endpoint, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + o.apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ model: o.model, document: { type: 'image_url', image_url: `data:${mime};base64,${image.toString('base64')}` }, include_image_base64: false }),
      signal: combined(ctl.signal),
    });
    body=await res.text();
  } catch (e) {
    const aborted = (e as Error).name === 'AbortError';
    throw new OcrError(aborted ? 'سرویس OCR در زمان مجاز جواب نداد.' : 'اتصال به سرویس OCR برقرار نشد.', null, true);
  } finally {
    clearTimeout(timer);
  }

  let json: { pages?: { markdown?: string }[]; message?: string; detail?: unknown; error?: unknown } | null = null;
  try {
    json = JSON.parse(body);
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const msg = mask(typeof json?.message === 'string' ? json.message : JSON.stringify(json?.detail ?? json?.error ?? body).slice(0, 200), o.apiKey);
    const hint =
      res.status === 401 || res.status === 403 ? 'کلید API معتبر نیست یا از این سرور دسترسی نداره.'
      : res.status === 402 ? 'اعتبار حساب کافی نیست.'
      : res.status === 429 ? 'تعداد درخواست‌ها از سقف مجاز بیشتر شد.'
      : 'سرویس OCR خطا داد.';
    throw new OcrError(`${hint} (HTTP ${res.status})`, res.status, [429,502,503,504].includes(res.status),retryAfter(res.headers.get('retry-after')));
  }
  const md = (json?.pages ?? []).map((p) => p.markdown ?? '').join('\n');
  if (!json || !Array.isArray(json.pages)) throw new OcrError('پاسخ سرویس OCR قابل خوندن نبود.', res.status, false);
  return { text: markdownToText(md), words: [], format: 'dataUri', ms: Date.now() - t0, raw: { pages: json.pages.map((p) => ({ markdown: (p.markdown ?? '').slice(0, 20000) })) } };
}
