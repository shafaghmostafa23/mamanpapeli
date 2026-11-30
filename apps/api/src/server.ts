import { openDb } from './db.ts';
import { loadConfig } from './core.ts';
import { buildApp } from './app.ts';
import { seedIfEmpty } from './seed.ts';

const cfg = loadConfig();
const db = openDb(cfg.dbFile);
if (process.env.SEED !== '0') await seedIfEmpty(db, cfg);
const app = await buildApp(db, cfg, { logger: true });
const port = Number(process.env.PORT ?? 4000);
await app.listen({ port, host: process.env.HOST ?? '0.0.0.0' });
