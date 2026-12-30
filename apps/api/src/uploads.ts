import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { MultipartFile } from '@fastify/multipart';
import { bad } from './core.ts';

const EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'application/json': '.json',
  'application/pdf': '.pdf',
  'text/csv': '.csv',
};

/** Reads an upload into memory with a size cap and writes it under uploadsDir/sub. Returns the relative path. */
export async function saveUpload(uploadsDir: string, sub: string, f: MultipartFile, maxBytes: number, tooBig: string): Promise<string> {
  const buf = await readCapped(f, maxBytes, tooBig);
  return writeBuffer(uploadsDir, sub, buf, extOf(f));
}

export function extOf(f: { mimetype: string; filename: string }) {
  return EXT[f.mimetype] ?? (path.extname(f.filename).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.bin');
}

export async function readCapped(f: MultipartFile, maxBytes: number, tooBig: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const c of f.file) {
    n += c.length;
    if (n > maxBytes) {
      f.file.resume();
      throw bad(tooBig);
    }
    chunks.push(c as Buffer);
  }
  if (f.file.truncated) throw bad(tooBig);
  return Buffer.concat(chunks);
}

export function writeBuffer(uploadsDir: string, sub: string, buf: Buffer, ext: string): string {
  const dir = path.join(uploadsDir, sub);
  fs.mkdirSync(dir, { recursive: true });
  const name = crypto.randomBytes(12).toString('hex') + ext;
  fs.writeFileSync(path.join(dir, name), buf);
  return sub + '/' + name;
}

export function removeUpload(uploadsDir: string, rel: string | null | undefined) {
  if (!rel) return;
  const full = path.resolve(uploadsDir, rel);
  if (!full.startsWith(path.resolve(uploadsDir) + path.sep)) return;
  fs.rmSync(full, { force: true });
}

/** Image dimensions for PNG / JPEG / WebP / GIF (no native deps). SVG returns null. */
export function imageSize(buf: Buffer): { w: number; h: number } | null {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf.length > 10 && buf.toString('ascii', 0, 3) === 'GIF') return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
  if (buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const kind = buf.toString('ascii', 12, 16);
    if (kind === 'VP8X') return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
    if (kind === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') {
      const b = buf.readUInt32LE(21);
      return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 };
    }
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length) {
      if (buf[i] !== 0xff) return null;
      const m = buf[i + 1]!;
      const len = buf.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      i += 2 + len;
    }
  }
  return null;
}

// Write to a private, exclusive inode. Only a complete valid PDF gets a public key.
export async function receivePdfStream(root:string,f:MultipartFile,ms:number){
  const dir=path.join(root,'pdf');
  await fs.promises.mkdir(dir,{recursive:true});
  const name=crypto.randomBytes(16).toString('hex');
  const tmp=path.join(dir,'.'+name+'.part'),target=path.join(dir,name+'.pdf');
  const hash=crypto.createHash('sha256');
  const prefix=Buffer.alloc(5);
  const fh=await fs.promises.open(tmp,'wx',0o600);
  let size=0;
  const timer=setTimeout(()=>f.file.destroy(bad('مهلت ارسال فایل تمام شد.')),ms);
  try{
    try{
      for await(const chunk of f.file){
        const b=Buffer.from(chunk);
        if(size<5)b.copy(prefix,size,0,Math.min(b.length,5-size));
        size+=b.length;
        if(size>20*1048576)throw bad('حجم فایل بیشتر از ۲۰ مگابایته.');
        hash.update(b);
        await fh.writeFile(b);
      }
      if(f.file.truncated || prefix.toString('ascii')!=='%PDF-')throw bad('فایل PDF معتبر نیست.');
      await fh.sync();
    }finally{clearTimeout(timer);await fh.close()}
    await fs.promises.rename(tmp,target);
    return {key:'pdf/'+name+'.pdf',hash};
  }catch(err){await fs.promises.rm(tmp,{force:true});throw err}
}
