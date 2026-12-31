import {indexBatch} from './ocr/lessons.ts';
import {protectUploads} from './media-access.ts';
import {monitor} from './monitoring.ts';
import {randomUUID} from 'node:crypto';
import {jobScope} from './resilience.ts';
import {limits} from './policy.ts';
import { vapidKey } from './push.ts';
import { registerPasswords } from './passwords.ts';
import Fastify, {LogController} from 'fastify';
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
  const app = Fastify({ requestTimeout:limits.upload, genReqId:()=>randomUUID(),logController:new LogController({disableRequestLogging:true}), logger: opts.logger ?? false, bodyLimit: 2 * 1048576, trustProxy: ['127.0.0.1', '::1'] });
  // IncomingMessage closes on normal body EOF. Keep work alive until the
  // response finishes, the peer disconnects, or the operation exceeds its budget.
  app.addHook('onRequest',(req,reply,done)=>{
    const url=req.routeOptions.url;
    if(!url?.startsWith('/api/v1/'))return done();
    const upload=req.method==='POST' && url.endsWith('/pdf-imports');
    const budget=upload?limits.upload:url.startsWith('/api/v1/admin/')?limits.admin:limits.standard;
    const ctl=new AbortController();
    const timeout=setTimeout(()=>{
      if(reply.sent || reply.raw.writableEnded)return;
      ctl.abort();
      if(reply.raw.headersSent)reply.raw.destroy();
      else reply.send(new HttpError(503,'deadline','زمان درخواست تمام شد. قبل از تکرار، وضعیت را بررسی کن.'));
    },budget).unref();
    reply.raw.once('finish',()=>clearTimeout(timeout));
    reply.raw.once('close',()=>{
      clearTimeout(timeout);
      if(!reply.raw.writableFinished)ctl.abort();
    });
    jobScope.run(ctl.signal,done);
  });
  registerPasswords(app);
  let timer:NodeJS.Timeout;
  const fill=()=>{
    let more=false;
    try{more=indexBatch(db)>0}catch{app.log.warn('question index delayed')}
    timer=setTimeout(fill,more?50:30000).unref();
  };
  timer=setTimeout(fill,1000).unref();
  app.addHook('onClose',async()=>{clearTimeout(timer)});
  ensureDefaultAssets(db);
  const uploadsDir = path.resolve(cfg.uploadsDir);
  fs.mkdirSync(uploadsDir, { recursive: true });
  monitor(app,db,uploadsDir,!!cfg.externalOcr);
  if (!cfg.externalOcr) {
    const queue = startQueue({ db, cfg, uploadsDir });
    app.addHook('onClose', async () => queue.stop());
  }

  await app.register(cors, { origin: cfg.corsOrigins, methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] });
  await app.register(jwt, { secret: cfg.jwtSecret });
  await app.register(multipart, { limits: { fileSize: 25 * 1048576, files: 1 } });
  protectUploads(app,db);
  await app.register(fstatic, { cacheControl:false, root: uploadsDir, prefix: '/uploads/', decorateReply: false });

  app.setErrorHandler((err, _req, reply) => {
    const context={requestId:_req.id,service:'api',operation:_req.routeOptions.url};
    if(err instanceof HttpError && err.status===429)reply.header('retry-after',err.code==='rate_limit'?'60':'3');
    if (err instanceof HttpError) return reply.status(err.status).send({ ...context,status:err.status,retryable:err.status===429||err.status===503,error: err.code, message: err.message, fields: err.fields });
    if (err instanceof ZodError) return reply.status(400).send({ ...context,status:400,error: 'validation', message: 'اطلاعات فرستاده‌شده معتبر نیست.' });
    const e = err as { statusCode?: number; code?: string; message: string };
    if (e.code==='FST_ERR_HANDLER_TIMEOUT') return reply.status(503).send({...context,status:503,error:'deadline',retryable:_req.method==='GET',message:'زمان درخواست تمام شد. قبل از تکرار، وضعیت را بررسی کن.'});
    if (e.statusCode && e.statusCode < 500) return reply.status(e.statusCode).send({ ...context,status:e.statusCode,error:'bad_request',message:'درخواست معتبر نیست.' });
    app.log.error(context,'internal');
    return reply.status(500).send({ ...context,status:500,incidentId:_req.id,retryable:false,error: 'internal', message: 'یه مشکلی پیش اومد. دوباره امتحان کن.' });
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
