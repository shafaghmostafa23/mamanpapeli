import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AccessArea, AccessLevel, Role, StudentScope } from '@mp/shared';
import type { DB } from './db.ts';
import { j } from './db.ts';

export interface Config {
  externalOcr?: boolean;
  dbFile: string;
  uploadsDir: string;
  jwtSecret: string;
  corsOrigins: string[] | true;
  /** Default PDF extraction engine when the admin hasn't picked one: `none`, `sample` (demo) or `farazin` (OCR). */
  pdfExtractor: 'none' | 'sample' | 'farazin' | 'tesseract' | 'mistral';
  /** Farazin API key from the env file; the key set in the admin panel takes precedence. */
  farazinKeyEnv: string;
  mistralKeyEnv: string;
  publicUrl: string;
}

export function loadConfig(env = process.env): Config {
  const secret = env.JWT_SECRET ?? (env.NODE_ENV === 'production' ? '' : 'dev-only-secret-change-me');
  if (!secret) throw new Error('JWT_SECRET is required in production');
  if (env.NODE_ENV === 'production' && secret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters in production');
  return {
    externalOcr: env.OCR_EXTERNAL === '1',
    dbFile: env.DB_FILE ?? 'data/mamanpapli.db',
    uploadsDir: env.UPLOADS_DIR ?? 'uploads',
    jwtSecret: secret,
    corsOrigins: env.CORS_ORIGINS ? env.CORS_ORIGINS.split(',').map((s) => s.trim()) : true,
    pdfExtractor: (['sample', 'farazin', 'tesseract', 'mistral'] as const).find((x) => x === env.PDF_EXTRACTOR) ?? 'none',
    farazinKeyEnv: (env.FARAZIN_API_KEY ?? '').trim(),
    mistralKeyEnv: (env.MISTRAL_API_KEY ?? '').trim(),
    publicUrl: (env.PUBLIC_URL ?? '').replace(/\/$/, ''),
  };
}

/** Errors carry a machine code plus a Persian message the clients show as-is. */
export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
  }
}
export const bad = (message: string, fields?: Record<string, string>) => new HttpError(400, 'bad_request', message, fields);
export const notFound = (message = 'پیدا نشد.') => new HttpError(404, 'not_found', message);
export const forbidden = (message = 'به این بخش دسترسی نداری.') => new HttpError(403, 'forbidden', message);
export const unauthorized = (message = 'دوباره وارد شو.') => new HttpError(401, 'unauthorized', message);

// ---------- auth context ----------
export interface TokenPayload {
  kind: 'student' | 'staff';
  id: number;
  v: number;
}

export interface StaffCtx {
  id: number;
  name: string;
  role: Role;
  access: Record<AccessArea, AccessLevel>;
  scope: StudentScope;
}

export const isOwnerish = (role: Role) => role === 'Owner' || role === 'Super Admin';

export function accessOf(s: StaffCtx, area: AccessArea): AccessLevel {
  return isOwnerish(s.role) ? 'full' : (s.access[area] ?? 'none');
}

export function requireArea(s: StaffCtx, area: AccessArea, level: 'view' | 'full') {
  const a = accessOf(s, area);
  if (a === 'none' || (level === 'full' && a !== 'full')) throw forbidden();
}

/** Students this staff member may see. Returns null when unrestricted. */
export function scopeFilter(s: StaffCtx): number | null {
  return isOwnerish(s.role) || s.scope === 'all' ? null : s.id;
}

export function assertStudentVisible(db: DB, s: StaffCtx, studentId: number) {
  const row = db.prepare('SELECT mentor_id FROM students WHERE id = ?').get(studentId) as { mentor_id: number | null } | undefined;
  if (!row) throw notFound('دانش‌آموز پیدا نشد.');
  const sc = scopeFilter(s);
  if (sc != null && row.mentor_id !== sc) throw forbidden('این دانش‌آموز به تو اساین نشده.');
}

declare module 'fastify' {
  interface FastifyRequest {
    studentId?: number;
    studentField?: string | null;
    staff?: StaffCtx;
  }
}

export function makeGuards(db: DB) {
  async function verify(req: FastifyRequest): Promise<TokenPayload> {
    try {
      return await req.jwtVerify<TokenPayload>();
    } catch {
      throw unauthorized();
    }
  }
  const student = async (req: FastifyRequest, _rep: FastifyReply) => {
    const p = await verify(req);
    if (p.kind !== 'student') throw unauthorized();
    const row = db.prepare('SELECT token_ver,field FROM students WHERE id = ?').get(p.id) as { token_ver: number; field:string|null } | undefined;
    if (!row || row.token_ver !== p.v) throw unauthorized();
    req.studentId = p.id;
    req.studentField = row.field;
  };
  const staff = async (req: FastifyRequest, _rep: FastifyReply) => {
    const p = await verify(req);
    if (p.kind !== 'staff') throw unauthorized();
    const row = db.prepare('SELECT * FROM staff WHERE id = ?').get(p.id) as StaffRow | undefined;
    if (!row || row.token_ver !== p.v || row.status !== 'active') throw unauthorized();
    req.staff = {
      id: row.id,
      name: row.name,
      role: row.role as Role,
      access: j(row.access, { bank: 'none', app: 'none', team: 'none' }),
      scope: row.scope as StudentScope,
    };
  };
  return { student, staff };
}

export interface StaffRow {
  id: number;
  name: string;
  phone: string;
  pass_hash: string | null;
  role: string;
  title: string;
  tg: string;
  bale: string;
  photo: string | null;
  access: string;
  scope: string;
  fields: string;
  status: string;
  token_ver: number;
  created_at: string;
}

export interface StudentRow {
  id: number;
  code: string;
  name: string;
  phone: string;
  pass_hash: string;
  birth: string | null;
  grade: string;
  field: string;
  school: string;
  mentor_id: number | null;
  avatar: string | null;
  avatar_crop: string | null;
  token_ver: number;
  created_at: string;
}

/** Normalises a phone typed with Persian digits/spaces; returns null when invalid. */
/** Persian (۰-۹) and Arabic (٠-٩) digits → ASCII, so a phone keyboard in Persian still works. */
export const latinDigits = (v: unknown): string =>
  String(v ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
/** Passwords are compared and stored with Latin digits. */
export const pw = (v: unknown): string => latinDigits(v);

export function normPhone(p: unknown): string | null {
  const s = latinDigits(p).replace(/\s|-/g, '');
  return /^09\d{9}$/.test(s) ? s : null;
}

export const PHONE_MSG = 'شماره باید ۱۱ رقم باشه و با ۰۹ شروع بشه.';
