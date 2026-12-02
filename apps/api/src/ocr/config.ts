// OCR settings (admin «هوش مصنوعی و OCR») and the write-only Farazin API key.
//
// The key is stored in the settings table encrypted with AES-256-GCM under a key derived from
// JWT_SECRET, and it is never sent back to a client: the panel only learns whether a key is set.
// FARAZIN_API_KEY in the server's env file works as a fallback when no key was set in the panel.
import crypto from 'node:crypto';
import type { DB } from '../db.ts';
import { j } from '../db.ts';
import type { Config } from '../core.ts';
import { FARAZIN_DEFAULT_ENDPOINT, type ImageFormat } from './farazin.ts';

export type OcrEngine = 'none' | 'sample' | 'farazin';
export interface OcrSettings {
  /** null = follow PDF_EXTRACTOR from the env (default none) */
  engine: OcrEngine | null;
  endpoint: string;
  imageFormat: ImageFormat;
  /** extra JSON fields sent with every request (e.g. an option for word boxes) */
  extra: Record<string, unknown>;
  dpi: number;
  maxPages: number;
  concurrency: number;
  /** crop figures from gaps between a question's lines (needs word boxes) */
  figures: boolean;
}
export const OCR_DEFAULTS: OcrSettings = {
  engine: null,
  endpoint: FARAZIN_DEFAULT_ENDPOINT,
  imageFormat: 'auto',
  extra: {},
  dpi: 300,
  maxPages: 60,
  concurrency: 2,
  figures: true,
};

export function getOcrSettings(db: DB): OcrSettings {
  const r = db.prepare("SELECT value FROM settings WHERE key = 'ocr'").get() as { value: string } | undefined;
  return { ...OCR_DEFAULTS, ...(r ? j<Partial<OcrSettings>>(r.value, {}) : {}) };
}
export function setOcrSettings(db: DB, s: OcrSettings) {
  db.prepare("INSERT INTO settings(key, value) VALUES ('ocr', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(s));
}
export const engineOf = (s: OcrSettings, cfg: Config): OcrEngine => s.engine ?? cfg.pdfExtractor;

// ---------- the key ----------
interface Sealed {
  v: 1;
  iv: string;
  tag: string;
  data: string;
  at: string;
}
const kek = (cfg: Config) => crypto.createHash('sha256').update('mamanpapeli/ocr-key/' + cfg.jwtSecret).digest();

export function setFarazinKey(db: DB, cfg: Config, key: string) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', kek(cfg), iv);
  const data = Buffer.concat([c.update(key, 'utf8'), c.final()]);
  const sealed: Sealed = { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64'), at: new Date().toISOString() };
  db.prepare("INSERT INTO settings(key, value) VALUES ('ocrKey', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(sealed));
}
export function clearFarazinKey(db: DB) {
  db.prepare("DELETE FROM settings WHERE key = 'ocrKey'").run();
}

function sealedKey(db: DB): Sealed | null {
  const r = db.prepare("SELECT value FROM settings WHERE key = 'ocrKey'").get() as { value: string } | undefined;
  return r ? j<Sealed | null>(r.value, null) : null;
}
function openSealed(s: Sealed, cfg: Config): string | null {
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', kek(cfg), Buffer.from(s.iv, 'base64'));
    d.setAuthTag(Buffer.from(s.tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(s.data, 'base64')), d.final()]).toString('utf8');
  } catch {
    return null; // JWT_SECRET changed since the key was saved
  }
}

/** The key to use: the panel's, else FARAZIN_API_KEY. Server-side only. */
export function farazinKey(db: DB, cfg: Config): string {
  const s = sealedKey(db);
  const k = s ? openSealed(s, cfg) : null;
  return k || cfg.farazinKeyEnv || '';
}

/** What the panel may know about the key: never the key itself, nor any part of it. */
export function keyStatus(db: DB, cfg: Config) {
  const s = sealedKey(db);
  const ok = s ? openSealed(s, cfg) != null : false;
  return {
    set: ok || !!cfg.farazinKeyEnv,
    source: ok ? ('panel' as const) : cfg.farazinKeyEnv ? ('env' as const) : null,
    updatedAt: ok ? s!.at : null,
    unreadable: !!s && !ok,
  };
}
