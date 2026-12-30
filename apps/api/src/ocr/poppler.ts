import {jobScope} from '../resilience.ts';
import {limits} from '../policy.ts';
// PDF pages → images and text layer, through poppler-utils (pdfinfo, pdftoppm, pdftotext).
// Poppler runs as a separate process, so no native addon is needed. Install it on the server with
// `apt-get install -y poppler-utils`. Each call uses execFile (no shell) and a timeout.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const run = (cmd: string, args: string[], timeoutMs = limits.render) =>
  new Promise<Buffer>((resolve, reject) => {
    execFile(cmd, args, { encoding: 'buffer', maxBuffer: 64 * 1048576, signal:jobScope.getStore(), timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) {
        const e = err as NodeJS.ErrnoException;
        if (e.code === 'ENOENT') return reject(new PopplerMissing(cmd));
        return reject(new Error(`${cmd} failed: ${String(stderr || e.message).slice(0, 300)}`));
      }
      resolve(stdout);
    });
  });

export class PopplerMissing extends Error {
  constructor(cmd: string) {
    super(`${cmd} not found. Install poppler-utils (apt-get install -y poppler-utils).`);
  }
}

/** Is poppler installed? Returns its version line, or null. */
export async function popplerVersion(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('pdftoppm', ['-v'], { signal:jobScope.getStore(), timeout: 10_000 }, (err, stdout, stderr) => {
      if (err && (err as NodeJS.ErrnoException).code === 'ENOENT') return resolve(null);
      const line = String(stderr || stdout).split('\n').find((l) => /version/i.test(l));
      resolve(line?.trim() ?? 'poppler');
    });
  });
}

export async function pageCount(pdfFile: string): Promise<number> {
  const out = (await run('pdfinfo', [pdfFile], limits.metadata)).toString('utf8');
  const m = /^Pages:\s+(\d+)/m.exec(out);
  if (!m) throw new Error('pdfinfo: page count not found');
  return Number(m[1]);
}

export interface RenderOpts {
  dpi: number;
  /** Crop box in pixels at this dpi (pdftoppm -x -y -W -H). */
  crop?: { x: number; y: number; w: number; h: number };
  format?: 'jpeg' | 'png';
  gray?: boolean;
}

/** Renders one page (1-based) to an image buffer. */
export async function renderPage(pdfFile: string, page: number, o: RenderOpts): Promise<Buffer> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-render-'));
  try {
    const fmt = o.format ?? 'jpeg';
    const args = ['-f', String(page), '-l', String(page), '-r', String(o.dpi), '-singlefile'];
    if (fmt === 'jpeg') args.push('-jpeg', '-jpegopt', 'quality=90');
    else args.push('-png');
    if (o.gray) args.push('-gray');
    if (o.crop) args.push('-x', String(Math.round(o.crop.x)), '-y', String(Math.round(o.crop.y)), '-W', String(Math.round(o.crop.w)), '-H', String(Math.round(o.crop.h)));
    const prefix = path.join(dir, 'p');
    await run('pdftoppm', [...args, pdfFile, prefix]);
    return fs.readFileSync(prefix + (fmt === 'jpeg' ? '.jpg' : '.png'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** One page's size in PDF points. */
export async function pageSize(pdfFile: string, page: number): Promise<{ w: number; h: number }> {
  const out = (await run('pdfinfo', ['-f', String(page), '-l', String(page), pdfFile], limits.metadata)).toString('utf8');
  const m = new RegExp('^Page\\s+' + page + '\\s+size:\\s+([\\d.]+)\\s+x\\s+([\\d.]+)', 'm').exec(out) ?? /^Page size:\s+([\d.]+)\s+x\s+([\d.]+)/m.exec(out);
  if (!m) throw new Error('pdfinfo: page size not found');
  return { w: Number(m[1]), h: Number(m[2]) };
}

/** The PDF's own text layer for one page (empty for scanned pages). */
export async function pageText(pdfFile: string, page: number): Promise<string> {
  return (await run('pdftotext', ['-layout', '-enc', 'UTF-8', '-f', String(page), '-l', String(page), pdfFile, '-'], 60_000)).toString('utf8');
}
