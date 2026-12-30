import {publish} from '../storage.ts';
// App experience assets. Each slot always keeps its default file. Uploading adds a file;
// the app keeps showing the live file until «ذخیره روی سرور» (PUT live). Deleting removes
// the file from the server; if it was live the slot falls back to the default.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { APP_TEXT_SET, ASSET_SLOTS, TEXT_DEFAULTS, TEXT_SLOTS, fa, type AssetSlotDTO } from '@mp/shared';
import type { DB } from '../db.ts';
import { bad, makeGuards, notFound, requireArea } from '../core.ts';
import { getSetting, setSetting, uploadUrl } from '../repo.ts';
import { extOf, imageSize, readCapped, removeUpload, writeBuffer } from '../uploads.ts';

interface AssetRow { id: number; slot: string; name: string; path: string | null; mime: string; size: number; is_default: number; created_at: string }

export function ensureDefaultAssets(db: DB) {
  for (const s of ASSET_SLOTS) {
    let d = db.prepare('SELECT id FROM assets WHERE slot = ? AND is_default = 1').get(s.id) as { id: number } | undefined;
    if (!d) d = { id: Number(db.prepare('INSERT INTO assets(slot, name, is_default) VALUES (?,?,1)').run(s.id, s.def).lastInsertRowid) };
    db.prepare('INSERT OR IGNORE INTO asset_live(slot, asset_id) VALUES (?,?)').run(s.id, d.id);
  }
}

/** slot → live url, or null when the bundled default is live. */
export function liveAssets(db: DB): Record<string, string | null> {
  const rows = db.prepare('SELECT l.slot, a.path FROM asset_live l JOIN assets a ON a.id = l.asset_id').all() as { slot: string; path: string | null }[];
  return Object.fromEntries(ASSET_SLOTS.map((s) => [s.id, uploadUrl(rows.find((r) => r.slot === s.id)?.path)]));
}

function slotDTO(db: DB, slot: string): AssetSlotDTO {
  const items = db.prepare('SELECT * FROM assets WHERE slot = ? ORDER BY is_default DESC, id').all(slot) as AssetRow[];
  const live = db.prepare('SELECT asset_id FROM asset_live WHERE slot = ?').get(slot) as { asset_id: number } | undefined;
  return {
    slot,
    liveId: live?.asset_id ?? null,
    items: items.map((a) => ({ id: a.id, name: a.name, url: uploadUrl(a.path) ?? '', isDefault: !!a.is_default, mime: a.mime, size: a.size, createdAt: a.created_at })),
  };
}

export default async function assetRoutes(app: FastifyInstance, { db, uploadsDir }: { db: DB; uploadsDir: string }) {
  const { staff } = makeGuards(db);
  app.addHook('preHandler', staff);

  app.get('/assets', async (req) => {
    requireArea(req.staff!, 'app', 'view');
    return { slots: ASSET_SLOTS.map((s) => slotDTO(db, s.id)), support: getSetting(db, 'support') };
  });

  app.post('/assets/:slot', async (req) => {
    requireArea(req.staff!, 'app', 'full');
    const sl = ASSET_SLOTS.find((s) => s.id === (req.params as { slot: string }).slot);
    if (!sl) throw notFound();
    const f = await req.file();
    if (!f) throw bad('فایلی نفرستادی.');
    const isJson = /\.json$/i.test(f.filename) && sl.types.includes('application/json');
    if (!sl.types.includes(f.mimetype) && !isJson) throw bad('فرمت «' + (f.filename.split('.').pop() ?? '') + '» مجاز نیست');
    const buf = await readCapped(f, sl.maxMB * 1048576, 'حجم فایل بیشتر از ' + fa(sl.maxMB) + ' مگابایته');
    if (sl.minPx && f.mimetype !== 'image/svg+xml') {
      const d = imageSize(buf);
      if (!d) throw bad('ابعاد تصویر خونده نشد.');
      if (sl.square && d.w !== d.h) throw bad('لوگو باید مربع باشه (الان ' + fa(d.w) + '×' + fa(d.h) + ')');
      if (d.w < sl.minPx) throw bad('حداقل ابعاد ' + fa(sl.minPx) + '×' + fa(sl.minPx) + ' پیکسله');
    }
    if (isJson) {
      try {
        JSON.parse(buf.toString('utf8'));
      } catch {
        throw bad('فایل JSON معتبر نیست.');
      }
    }
    const p = writeBuffer(uploadsDir, 'assets', buf, isJson ? '.json' : extOf(f));
    await publish(db,uploadsDir,p);
    db.prepare('INSERT INTO assets(slot, name, path, mime, size) VALUES (?,?,?,?,?)').run(sl.id, f.filename, p, isJson ? 'application/json' : f.mimetype, buf.length);
    return slotDTO(db, sl.id);
  });

  /** «ذخیره روی سرور» — make an item live in the app. */
  app.put('/assets/:slot/live', async (req) => {
    requireArea(req.staff!, 'app', 'full');
    const slot = (req.params as { slot: string }).slot;
    const { id } = z.object({ id: z.number().int() }).parse(req.body);
    const a = db.prepare('SELECT * FROM assets WHERE id = ? AND slot = ?').get(id, slot) as AssetRow | undefined;
    if (!a) throw notFound();
    db.prepare('INSERT INTO asset_live(slot, asset_id) VALUES (?,?) ON CONFLICT(slot) DO UPDATE SET asset_id = excluded.asset_id').run(slot, id);
    return slotDTO(db, slot);
  });

  app.delete('/assets/:slot/:id', async (req) => {
    requireArea(req.staff!, 'app', 'full');
    const { slot, id } = req.params as { slot: string; id: string };
    const a = db.prepare('SELECT * FROM assets WHERE id = ? AND slot = ?').get(Number(id), slot) as AssetRow | undefined;
    if (!a) throw notFound();
    if (a.is_default) throw bad('فایل پیش‌فرض حذف نمی‌شه.');
    db.transaction(() => {
      const live = db.prepare('SELECT asset_id FROM asset_live WHERE slot = ?').get(slot) as { asset_id: number };
      if (live.asset_id === a.id) {
        const d = db.prepare('SELECT id FROM assets WHERE slot = ? AND is_default = 1').get(slot) as { id: number };
        db.prepare('UPDATE asset_live SET asset_id = ? WHERE slot = ?').run(d.id, slot);
      }
      db.prepare('DELETE FROM assets WHERE id = ?').run(a.id);
    })();
    // Published assets are retained until a separate reference audit.
    return slotDTO(db, slot);
  });

  app.put('/support', async (req) => {
    requireArea(req.staff!, 'app', 'full');
    const b = z.object({ tg: z.string(), bale: z.string() }).parse(req.body);
    const clean = (s: string) => s.replace(/^@/, '').replace(/[^A-Za-z0-9_]/g, '');
    const v = { tg: clean(b.tg), bale: clean(b.bale) };
    if (v.tg.length < 4 || v.bale.length < 4) throw bad('آیدی‌ها باید حداقل ۴ کاراکتر باشن');
    setSetting(db, 'support', v);
    return v;
  });

  /** Popup / sheet / intro texts: overrides over the defaults in @mp/shared (TEXT_SLOTS). */
  app.get('/texts', async (req) => {
    requireArea(req.staff!, 'app', 'view');
    return { overrides: getSetting(db, 'texts'), defaults: TEXT_DEFAULTS };
  });
  app.put('/texts', async (req) => {
    requireArea(req.staff!, 'app', 'full');
    const b = z.record(z.string(), z.string()).parse(req.body);
    const out: Record<string, string> = {};
    for (const slot of TEXT_SLOTS) {
      const v = b[slot.key];
      if (v == null) continue;
      const t = v.replace(/\r/g, '').trim();
      if (!t || t === slot.def) continue; // empty = back to default
      if (slot.max && t.length > slot.max) throw bad('«' + slot.label + '» حداکثر ' + fa(slot.max) + ' کاراکتره.');
      for (const ph of slot.vars ?? []) if (!t.includes(ph)) throw bad('«' + slot.label + '» باید ' + ph + ' رو داشته باشه.');
      out[slot.key] = t;
    }
    // literal app texts (the original text is the key)
    for (const [k, v] of Object.entries(b)) {
      if (!APP_TEXT_SET.has(k)) continue;
      const t = v.replace(/\r/g, '').trim();
      if (!t || t === k) continue;
      if (t.length > 300) throw bad('متن «' + k.slice(0, 30) + '» حداکثر ۳۰۰ کاراکتره.');
      out[k] = t;
    }
    setSetting(db, 'texts', out);
    return { overrides: out, defaults: TEXT_DEFAULTS };
  });
}
