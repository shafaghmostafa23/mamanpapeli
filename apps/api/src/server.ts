import { openDb } from './db.ts';
import { loadConfig } from './core.ts';
import { buildApp } from './app.ts';
import { seedIfEmpty } from './seed.ts';

const cfg = loadConfig();
const db = openDb(cfg.dbFile);
// Development seeds an empty DB automatically. Production only with an explicit SEED=1 (demo data has default passwords).
const seedOn = process.env.NODE_ENV === 'production' ? process.env.SEED === '1' : process.env.SEED !== '0';
if (seedOn) await seedIfEmpty(db, cfg);
const app = await buildApp(db, cfg, { logger: true });
const port = Number(process.env.PORT ?? 4000);
await app.listen({ port, host: process.env.HOST ?? '0.0.0.0' });

// systemd stops with SIGTERM: finish in-flight requests, then close the DB cleanly.
for (const sig of ['SIGTERM', 'SIGINT'] as const)
  process.once(sig, async () => {
    await app.close();
    db.close();
    process.exit(0);
  });
