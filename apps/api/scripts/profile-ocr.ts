function makePdf(pages: string[]): Buffer {
  const objs: string[] = [];
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  pages.forEach((t, i) => {
    const stream = `BT /F1 24 Tf 72 700 Td (${t}) Tj ET`;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const offs: number[] = [];
  objs.forEach((o, i) => {
    offs.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

import fs from 'node:fs'
import os from 'node:os'
import {renderPage} from '../src/ocr/poppler.ts'
import {tesseractOcr} from '../src/ocr/tesseract.ts'
const dir=fs.mkdtempSync(os.tmpdir()+'/mp-synthetic-')
try {
 const file=dir+'/sample.pdf'
 fs.writeFileSync(file,makePdf(Array.from({length:6},(_,i)=>'Physics question '+(i+1)+' speed and time')))
 const start=performance.now()
 let chars=0
 for(let i=1;i<=6;i++){
  const image=await renderPage(file,i,{dpi:300,format:'jpeg'})
  const result=await tesseractOcr(image,{langs:'fas+eng'})
  chars+=result.text.length
 }
 const group='/sys/fs/cgroup/'+fs.readFileSync('/proc/self/cgroup','utf8').trim().split('::')[1]
 console.log(JSON.stringify({chars,ms:Math.round(performance.now()-start),peakMiB:Math.round(Number(fs.readFileSync(group+'/memory.peak','utf8'))/1048576),cpu:fs.readFileSync(group+'/cpu.stat','utf8').match(/nr_throttled (\d+)/)?.[1]}))
} finally {fs.rmSync(dir,{recursive:true,force:true})}
