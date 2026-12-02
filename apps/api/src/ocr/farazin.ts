// Farazin («فرازین») Persian OCR client.
//
// Public docs (farazinapi.ir → API services → AI → OCR فارسی):
//   POST https://farazinapi.ir/api/v3/uncategorized/general/persian-ocr
//   headers: X-API-Key: <key>, Content-Type: application/json
//   body:    { "image": "<base64 or URL>" }   (JPG / PNG / WEBP, up to 10 MB)
//   output:  the text, optionally with per-word bounding boxes and confidence.
//
// The response schema is not fully published, so `normalizeOcrResponse` accepts the common shapes
// (text at the top level or under data/result, words or lines with bbox/box/polygon/x-y-w-h).
// The API key is only ever placed in the request header. It is never logged, stored in a job or
// returned to a client, and any echo of it in an error text is masked.

export const FARAZIN_DEFAULT_ENDPOINT = 'https://farazinapi.ir/api/v3/uncategorized/general/persian-ocr';
export const FARAZIN_MAX_IMAGE_BYTES = 10 * 1048576;

export type ImageFormat = 'auto' | 'base64' | 'dataUri';

export interface OcrBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface OcrWord {
  text: string;
  box: OcrBox | null;
  conf: number | null;
}
export interface OcrResult {
  text: string;
  /** Words or lines with boxes, when the service returned them. */
  words: OcrWord[];
  /** Which format the image was sent in (useful for `auto`). */
  format: 'base64' | 'dataUri';
  ms: number;
  /** Raw JSON (trimmed) for diagnostics. Never contains the key. */
  raw: unknown;
}

export class OcrError extends Error {
  constructor(
    message: string,
    public status: number | null,
    /** worth retrying later (rate limit, 5xx, network) */
    public retryable: boolean,
  ) {
    super(message);
  }
}

export interface FarazinOpts {
  endpoint: string;
  apiKey: string;
  imageFormat: ImageFormat;
  /** Extra JSON fields merged into the body, for options the docs add later. */
  extra?: Record<string, unknown>;
  timeoutMs?: number;
  retries?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const mask = (s: string, key: string) => (key && key.length >= 4 ? s.split(key).join('***') : s);
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function farazinOcr(image: Buffer, mime: string, o: FarazinOpts): Promise<OcrResult> {
  if (!o.apiKey) throw new OcrError('کلید API فرازین تنظیم نشده.', null, false);
  if (image.length > FARAZIN_MAX_IMAGE_BYTES) throw new OcrError('حجم عکس صفحه بیشتر از ۱۰ مگابایته؛ DPI رو کمتر کن.', null, false);
  const formats: ('base64' | 'dataUri')[] = o.imageFormat === 'auto' ? ['base64', 'dataUri'] : [o.imageFormat];
  let last: OcrError | null = null;
  for (const f of formats) {
    try {
      return await withRetry(() => once(image, mime, f, o), o);
    } catch (e) {
      last = e instanceof OcrError ? e : new OcrError(String((e as Error).message), null, false);
      // only a rejected request body is worth trying in the other format
      if (!(last.status === 400 || last.status === 415 || last.status === 422)) throw last;
    }
  }
  throw last!;
}

async function withRetry<T>(fn: () => Promise<T>, o: FarazinOpts): Promise<T> {
  const waits = [2000, 5000, 12000].slice(0, o.retries ?? 3);
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof OcrError) || !e.retryable || i >= waits.length) throw e;
      await (o.sleep ?? defaultSleep)(waits[i]!);
    }
  }
}

async function once(image: Buffer, mime: string, format: 'base64' | 'dataUri', o: FarazinOpts): Promise<OcrResult> {
  const b64 = image.toString('base64');
  const body = { ...(o.extra ?? {}), image: format === 'dataUri' ? `data:${mime};base64,${b64}` : b64 };
  const t0 = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? 120_000);
  let res: Response;
  try {
    res = await (o.fetchImpl ?? fetch)(o.endpoint, {
      method: 'POST',
      headers: { 'X-API-Key': o.apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
  } catch (e) {
    const aborted = (e as Error).name === 'AbortError';
    throw new OcrError(aborted ? 'سرویس OCR در زمان مجاز جواب نداد.' : 'اتصال به سرویس OCR برقرار نشد: ' + mask(String((e as Error).message), o.apiKey), null, true);
  } finally {
    clearTimeout(timer);
  }
  const textBody = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(textBody);
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const msg = mask(errorMessage(json) ?? textBody.slice(0, 200), o.apiKey);
    const hint =
      res.status === 401 || res.status === 403 ? 'کلید API معتبر نیست یا به این سرویس دسترسی نداره.'
      : res.status === 402 ? 'اعتبار حساب فرازین کافی نیست.'
      : res.status === 429 ? 'تعداد درخواست‌ها از سقف مجاز بیشتر شد.'
      : 'سرویس OCR خطا داد.';
    throw new OcrError(`${hint} (HTTP ${res.status}${msg ? ': ' + msg : ''})`, res.status, res.status === 429 || res.status >= 500);
  }
  if (json == null) throw new OcrError('پاسخ سرویس OCR قابل خوندن نبود.', res.status, false);
  const failed = explicitFailure(json);
  if (failed) throw new OcrError('سرویس OCR خطا داد: ' + mask(failed, o.apiKey), res.status, false);
  const n = normalizeOcrResponse(json);
  const rawStr = JSON.stringify(json);
  return { ...n, format, ms: Date.now() - t0, raw: trimRaw(rawStr.includes(o.apiKey) ? JSON.parse(mask(rawStr, o.apiKey)) : json) };
}

// ---------- response normalisation ----------

const TEXT_KEYS = ['full_text', 'fullText', 'text', 'ocr_text', 'ocrText', 'content', 'result', 'output', 'extracted_text'];
const WORD_TEXT_KEYS = ['text', 'word', 'value', 'content', 'line', 'str'];

function errorMessage(j: unknown): string | null {
  if (!j || typeof j !== 'object') return null;
  const o = j as Record<string, unknown>;
  for (const k of ['message', 'error', 'detail', 'msg', 'error_message']) {
    const v = o[k];
    if (typeof v === 'string' && v) return v.slice(0, 200);
    if (v && typeof v === 'object') {
      const m = errorMessage(v);
      if (m) return m;
    }
  }
  return null;
}

function explicitFailure(j: unknown): string | null {
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  const o = j as Record<string, unknown>;
  const bad = o.success === false || o.ok === false || o.status === 'error' || o.status === 'failed' || (typeof o.error === 'string' && o.error && !hasText(o));
  return bad ? (errorMessage(o) ?? 'unknown error') : null;
}
const hasText = (o: Record<string, unknown>) => TEXT_KEYS.some((k) => typeof o[k] === 'string' && (o[k] as string).trim());

function num(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

/** Box from [x1,y1,x2,y2], [[x,y]×4], {x,y,w,h}, {left,top,width,height}, {x1,y1,x2,y2}, {x_min…}. */
export function toBox(v: unknown): OcrBox | null {
  if (!v) return null;
  if (Array.isArray(v)) {
    if (v.length === 4 && v.every((n) => num(n) != null)) {
      const [a, b, c, d] = v.map((n) => num(n)!) as [number, number, number, number];
      // [x1,y1,x2,y2] when c>a and d>b, else treat as [x,y,w,h]
      return c > a && d > b ? { x: a, y: b, w: c - a, h: d - b } : { x: a, y: b, w: c, h: d };
    }
    const pts = v.map((p) => (Array.isArray(p) ? [num(p[0]), num(p[1])] : p && typeof p === 'object' ? [num((p as Record<string, unknown>).x), num((p as Record<string, unknown>).y)] : [null, null]));
    if (pts.length >= 2 && pts.every(([x, y]) => x != null && y != null)) {
      const xs = pts.map((p) => p[0]!);
      const ys = pts.map((p) => p[1]!);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
    }
    return null;
  }
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const x = num(o.x ?? o.left ?? o.x0 ?? o.x1 ?? o.x_min ?? o.xmin);
    const y = num(o.y ?? o.top ?? o.y0 ?? o.y1 ?? o.y_min ?? o.ymin);
    if (x == null || y == null) return null;
    const w = num(o.w ?? o.width);
    const h = num(o.h ?? o.height);
    if (w != null && h != null) return { x, y, w, h };
    const x2 = num(o.x2 ?? o.right ?? o.x_max ?? o.xmax);
    const y2 = num(o.y2 ?? o.bottom ?? o.y_max ?? o.ymax);
    if (x2 != null && y2 != null) return { x, y, w: x2 - x, h: y2 - y };
  }
  return null;
}

function wordOf(o: Record<string, unknown>): OcrWord | null {
  const tk = WORD_TEXT_KEYS.find((k) => typeof o[k] === 'string');
  if (!tk) return null;
  const box = toBox(o.bbox ?? o.box ?? o.bounding_box ?? o.boundingBox ?? o.polygon ?? o.points ?? o.coordinates ?? o.position ?? o.rect ?? (o.x != null || o.left != null ? o : null));
  const conf = num(o.confidence ?? o.conf ?? o.score ?? o.probability);
  return { text: String(o[tk]), box, conf };
}

/** Pulls the text and any word/line boxes out of an OCR JSON response of unknown shape. */
export function normalizeOcrResponse(j: unknown): { text: string; words: OcrWord[] } {
  let text = '';
  let words: OcrWord[] = [];
  const seen = new Set<unknown>();
  const visit = (v: unknown, depth: number, inWords: boolean) => {
    if (depth > 6 || v == null || seen.has(v)) return;
    if (typeof v === 'object') seen.add(v);
    if (Array.isArray(v)) {
      const ws = v.map((x) => (x && typeof x === 'object' && !Array.isArray(x) ? wordOf(x as Record<string, unknown>) : null));
      const boxed = ws.filter((w): w is OcrWord => !!w && !!w.box);
      // prefer the finest granularity that carries boxes (words over lines)
      if (boxed.length && (boxed.length > words.length || !words.length)) words = boxed;
      // the text of one word or line is not the page's text
      const wordList = inWords || ws.filter(Boolean).length >= 2 || boxed.length > 0;
      for (const x of v) visit(x, depth + 1, wordList);
      return;
    }
    if (typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (!text && !inWords) for (const k of TEXT_KEYS) if (typeof o[k] === 'string' && (o[k] as string).trim()) { text = o[k] as string; break; }
    for (const val of Object.values(o)) visit(val, depth + 1, inWords);
  };
  if (typeof j === 'string') return { text: j, words: [] };
  visit(j, 0, false);
  if (!text && words.length) text = linesFromWords(words).join('\n');
  return { text: cleanText(text), words };
}

export function cleanText(s: string): string {
  return s.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Groups boxed words into right-to-left reading lines (single column). */
export function linesFromWords(words: OcrWord[]): string[] {
  const ws = words.filter((w) => w.box && w.text.trim());
  if (!ws.length) return words.map((w) => w.text);
  const sorted = [...ws].sort((a, b) => a.box!.y + a.box!.h / 2 - (b.box!.y + b.box!.h / 2));
  const lines: OcrWord[][] = [];
  for (const w of sorted) {
    const cy = w.box!.y + w.box!.h / 2;
    const line = lines.find((l) => {
      const r = l[0]!.box!;
      return Math.abs(r.y + r.h / 2 - cy) < Math.max(r.h, w.box!.h) * 0.5;
    });
    if (line) line.push(w);
    else lines.push([w]);
  }
  return lines.map((l) => l.sort((a, b) => b.box!.x - a.box!.x).map((w) => w.text).join(' '));
}

function trimRaw(j: unknown): unknown {
  const s = JSON.stringify(j);
  return s.length <= 20_000 ? j : { truncated: true, preview: s.slice(0, 20_000) };
}
