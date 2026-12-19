// Self-hosted OCR: Tesseract 5 with the Persian model, run on our own server. Nothing leaves it.
// Install: apt-get install -y tesseract-ocr tesseract-ocr-fas   (deploy.sh does this when missing)
// Output is TSV: one row per word with its box, which feeds the same layout code as Farazin.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OcrError, type OcrResult, type OcrWord } from './farazin.ts';

export class TesseractMissing extends Error {}

/** Installed version and languages, or null when tesseract isn't on the server. */
export function tesseractInfo(): Promise<{ version: string; langs: string[] } | null> {
  return new Promise((resolve) => {
    execFile('tesseract', ['--list-langs'], { timeout: 10_000 }, (err, stdout) => {
      if (err && (err as NodeJS.ErrnoException).code === 'ENOENT') return resolve(null);
      const langs = String(stdout).split('\n').slice(1).map((x) => x.trim()).filter(Boolean);
      execFile('tesseract', ['--version'], { timeout: 10_000 }, (_e, out, errOut) => {
        const v = String(out || errOut).split('\n')[0]?.trim() || 'tesseract';
        resolve({ version: v, langs });
      });
    });
  });
}

/** Parses `tesseract … tsv` output into words (level 5 rows) and reading-order text. */
export function parseTesseractTsv(tsv: string): { text: string; words: OcrWord[] } {
  const words: OcrWord[] = [];
  const lines = new Map<string, string[]>();
  for (const row of tsv.split('\n').slice(1)) {
    const c = row.split('\t');
    if (c.length < 12 || c[0] !== '5') continue;
    const t = c.slice(11).join('\t').trim();
    if (!t) continue;
    const [x, y, w, h, conf] = [+c[6]!, +c[7]!, +c[8]!, +c[9]!, +c[10]!];
    words.push({ text: t, box: { x, y, w, h }, conf: conf >= 0 ? conf / 100 : null });
    const k = c.slice(1, 5).join('.');
    lines.set(k, [...(lines.get(k) ?? []), t]);
  }
  return { text: [...lines.values()].map((l) => l.join(' ')).join('\n'), words };
}

export async function tesseractOcr(image: Buffer, o: { langs?: string; timeoutMs?: number; psm?: number; whitelist?: string } = {}): Promise<OcrResult> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-tess-'));
  const t0 = Date.now();
  try {
    const file = path.join(dir, 'page.img');
    fs.writeFileSync(file, image);
    const tsv = await new Promise<string>((resolve, reject) => {
      const args = [file, 'stdout', '-l', o.langs || 'fas+eng', '--psm', String(o.psm ?? 3), '--oem', '1'];
      if (o.whitelist) args.push('-c', `tessedit_char_whitelist=${o.whitelist}`);
      args.push('tsv');
      execFile(
        'tesseract',
        args,
        { encoding: 'utf8', maxBuffer: 32 * 1048576, timeout: o.timeoutMs ?? 180_000, env: { ...process.env, OMP_THREAD_LIMIT: '1' } },
        (err, stdout, stderr) => {
          if (err) {
            if ((err as NodeJS.ErrnoException).code === 'ENOENT') return reject(new OcrError('Tesseract روی سرور نصب نیست: apt-get install -y tesseract-ocr tesseract-ocr-fas', null, false));
            return reject(new OcrError('Tesseract خطا داد: ' + String(stderr || err.message).slice(0, 200), null, false));
          }
          resolve(stdout);
        },
      );
    });
    const r = parseTesseractTsv(tsv);
    return { ...r, format: 'base64', ms: Date.now() - t0, raw: { engine: 'tesseract', words: r.words.length } };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
