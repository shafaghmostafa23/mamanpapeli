import path from 'node:path';
import { loadConfig } from '../core.ts';
import { openDb } from '../db.ts';
import { startQueue } from './queue.ts';

const cfg = loadConfig();
if (!cfg.externalOcr || cfg.dbFile === ':memory:') throw new Error('Expected OCR_EXTERNAL=1 and a persistent DB');
const db = openDb(cfg.dbFile,true);
startQueue({db,cfg,uploadsDir:path.resolve(cfg.uploadsDir)});
