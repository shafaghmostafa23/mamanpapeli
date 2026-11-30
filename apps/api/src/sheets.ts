// CSV / XLSX reading for the Excel imports.
import ExcelJS from 'exceljs';

/** RFC-4180-ish CSV parser (quotes, escaped quotes, CRLF, BOM). Also accepts tab-separated text. */
export function parseCSV(text: string): string[][] {
  const t = text.replace(/^﻿/, '');
  const delim = !t.split(/\r?\n/)[0]!.includes(',') && t.includes('\t') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]!;
    if (q) {
      if (ch === '"') {
        if (t[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

export async function parseXLSX(buf: Buffer): Promise<string[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const rows: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (r) => {
    const vals: string[] = [];
    for (let c = 1; c <= r.cellCount; c++) {
      const v = r.getCell(c).value as unknown;
      const s =
        v == null
          ? ''
          : typeof v === 'object' && v !== null && 'richText' in v
            ? (v as { richText: { text: string }[] }).richText.map((x) => x.text).join('')
            : typeof v === 'object' && v !== null && 'result' in v
              ? String((v as { result: unknown }).result ?? '')
              : String(v);
      vals.push(s.trim());
    }
    if (vals.some((x) => x)) rows.push(vals);
  });
  return rows;
}

export async function readSheet(filename: string, buf: Buffer): Promise<string[][]> {
  return /\.xlsx$/i.test(filename) ? parseXLSX(buf) : parseCSV(buf.toString('utf8'));
}
