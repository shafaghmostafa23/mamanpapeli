// Admin API client (/api/v1/admin). Same-origin in dev via the Vite proxy.
const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
const KEY = 'mp_admin_token';

export class ApiError extends Error {
  constructor(public status: number, message: string, public fields?: Record<string, string>) {
    super(message);
  }
}

let token: string | null = localStorage.getItem(KEY);
export const getToken = () => token;
export const setToken = (t: string | null) => {
  token = t;
  if (t) localStorage.setItem(KEY, t);
  else localStorage.removeItem(KEY);
};
let onUnauthorized = () => {};
export const setUnauthorizedHandler = (f: () => void) => (onUnauthorized = f);
export const fileUrl = (u: string | null | undefined) => (u ? (/^https?:/.test(u) ? u : BASE + u) : null);

export async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + '/api/v1/admin' + path, {
      signal:AbortSignal.timeout(body instanceof FormData ? 190000 : 40000),
      method,
      headers: {
        ...(body instanceof FormData || body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'اتصال به سرور برقرار نشد.');
  }
  const data = await res.json().catch(() => {
    if(res.ok && res.status!==204)throw new ApiError(0,'پاسخ کامل دریافت نشد. قبل از ارسال مجدد، وضعیت را بررسی کنید.');
    return null;
  });
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized();
    throw new ApiError(res.status, (data?.message ?? 'پاسخ سرور کامل نبود.')+(data?.incidentId?' · کد پیگیری '+data.incidentId:''), data?.fields);
  }
  return data as T;
}

export const get = <T>(p: string) => req<T>('GET', p);
export const post = <T>(p: string, b?: unknown) => req<T>('POST', p, b ?? {});
export const put = <T>(p: string, b?: unknown) => req<T>('PUT', p, b ?? {});
export const patch = <T>(p: string, b?: unknown) => req<T>('PATCH', p, b ?? {});
export const del = <T>(p: string) => req<T>('DELETE', p);
export const upload = <T>(p: string, f: File, fields: Record<string, string> = {}, progress?: (percent: number) => void) => {
  const fd = new FormData();
  // fields first: the server reads them together with the file
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  fd.append('file', f);
  if (!progress) return req<T>('POST', p, fd);
  return new Promise<T>((resolve,reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', BASE + '/api/v1/admin' + p);
    if (token) xhr.setRequestHeader('authorization', 'Bearer ' + token);
    xhr.responseType = 'json';
    xhr.upload.onprogress = e => {
      if (e.lengthComputable && e.total) progress(Math.floor(100 * e.loaded / e.total));
    };
    xhr.timeout = 190000;
    xhr.ontimeout = xhr.onerror = xhr.onabort = () =>
      reject(new ApiError(0, 'وضعیت ارسال مشخص نیست. قبل از ارسال دوباره، فایل‌های اخیر را ببین.'));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300 && xhr.response) return resolve(xhr.response);
      if (xhr.status === 401 && token) onUnauthorized();
      reject(new ApiError(xhr.status, xhr.response?.message ?? 'ارسال فایل انجام نشد.', xhr.response?.fields));
    };
    xhr.send(fd);
  });
};

// Never put a bearer token in the URL or forward it to a third-party link.
export async function openDocument(e:{preventDefault():void},url:string){
  e.preventDefault();
  const doc=new URL(url,location.origin);
  if(doc.origin!==new URL(BASE||location.origin,location.origin).origin || !/^\/uploads\/pdf(?:-pages)?\//.test(doc.pathname))return;
  const tab=window.open('about:blank','_blank');
  if(tab)tab.opener=null;
  try {
    const res=await fetch(doc,{headers:{authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(180000)});
    if(!res.ok)throw Error();
    const href=URL.createObjectURL(await res.blob());
    if(tab)tab.location.replace(href);
    else { const a=document.createElement('a');a.href=href;a.download=doc.pathname.split('/').pop()!;a.click(); }
    setTimeout(()=>URL.revokeObjectURL(href),300000);
  }catch{
    tab?.close();
    window.alert('فایل باز نشد. دسترسی و اتصال خود را بررسی کنید.');
  }
}
