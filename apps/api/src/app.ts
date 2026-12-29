import { vapidKey } from './push.ts';
import { registerPasswords } from './passwords.ts';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import fstatic from '@fastify/static';
import path from 'node:path';
import fs from 'node:fs';
import { ZodError } from 'zod';
import type { DB } from './db.ts';
import { HttpError, type Config } from './core.ts';
import studentRoutes from './routes/student.ts';
import adminRoutes from './routes/admin.ts';
import bankRoutes from './routes/bank.ts';
import assetRoutes, { ensureDefaultAssets } from './routes/assets.ts';
import ocrRoutes from './routes/ocr.ts';
import { startQueue } from './ocr/queue.ts';

export async function buildApp(db: DB, cfg: Config, opts: { logger?: boolean } = {}) {
  // only nginx on this machine is trusted for the visitor's address (X-Forwarded-For): the API listens on localhost
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 2 * 1048576, trustProxy: ['127.0.0.1', '::1'] });
  registerPasswords(app);
  ensureDefaultAssets(db);
  const uploadsDir = path.resolve(cfg.uploadsDir);
  fs.mkdirSync(uploadsDir, { recursive: true });
  if (!cfg.externalOcr) {
    const queue = startQueue({ db, cfg, uploadsDir });
    app.addHook('onClose', async () => queue.stop());
  }

  await app.register(cors, { origin: cfg.corsOrigins, methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] });
  await app.register(jwt, { secret: cfg.jwtSecret });
  await app.register(multipart, { limits: { fileSize: 25 * 1048576, files: 1 } });
  await app.register(fstatic, { root: uploadsDir, prefix: '/uploads/', decorateReply: false });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.code, message: err.message, fields: err.fields });
    if (err instanceof ZodError) return reply.status(400).send({ error: 'validation', message: 'اطلاعات فرستاده‌شده معتبر نیست.', issues: err.issues });
    const e = err as { statusCode?: number; code?: string; message: string };
    if (e.statusCode && e.statusCode < 500) return reply.status(e.statusCode).send({ error: e.code ?? 'bad_request', message: e.message });
    app.log.error(err);
    return reply.status(500).send({ error: 'internal', message: 'یه مشکلی پیش اومد. دوباره امتحان کن.' });
  });

  app.get('/api/v1/health', async () => ({ ok: true }));
  // key the browsers need to subscribe to push
  const vapid = vapidKey(db, cfg.publicUrl || 'https://mamanpapeli.ir');
  app.get('/api/v1/push/key', async () => ({ publicKey: vapid }));
  await app.register(studentRoutes, { prefix: '/api/v1', db, uploadsDir });
  await app.register(async (a) => {
    await a.register(adminRoutes, { db, uploadsDir });
    await a.register(bankRoutes, { db, uploadsDir, cfg });
    await a.register(assetRoutes, { db, uploadsDir });
    await a.register(ocrRoutes, { db, uploadsDir, cfg });
  }, { prefix: '/api/v1/admin' });
  return app;
}
