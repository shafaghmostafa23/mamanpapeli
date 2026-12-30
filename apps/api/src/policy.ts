export function bounded(name:string, fallback:number, max=3600000) {
  const n=Number(process.env[name] ?? fallback);
  if(!Number.isSafeInteger(n)||n<1||n>max) throw Error('Invalid setting '+name);
  return n;
}
export const limits={
  standard:bounded('API_MS',15000), admin:bounded('ADMIN_MS',30000),
  upload:bounded('UPLOAD_MS',180000), metadata:bounded('PDF_INFO_MS',30000),
  render:bounded('RENDER_MS',120000), remote:bounded('OCR_REMOTE_MS',120000),
  tess:bounded('TESSERACT_MS',180000), lock:bounded('SQLITE_LOCK_MS',5000,5000),
  uploads:bounded('PDF_UPLOADS',2,4), jobs:bounded('PDF_QUEUE_MAX',100,100),
  perAdmin:bounded('PDF_QUEUE_ADMIN',5,5)
};
