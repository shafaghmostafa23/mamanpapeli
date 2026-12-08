// Turning notifications on for this device.
//  - inside the Android app: the app itself checks for new notifications (window.MamanApp bridge)
//  - in a browser / home-screen web app: Web Push through /admin/sw.js
import { getToken, post } from './api';

interface Bridge { setAuth?: (base: string, path: string, token: string, kind: string) => void; enableNotifications?: () => string; notificationsOn?: () => boolean; clearAuth?: () => void }
const bridge = (): Bridge | null => (window as unknown as { MamanApp?: Bridge }).MamanApp ?? null;
const API = ((import.meta.env.VITE_API_URL as string | undefined) ?? '').replace(/\/$/, '') || location.origin;

export type PushState = 'on' | 'off' | 'denied' | 'unsupported' | 'ios-install';

/** Tells the Android app who is signed in, so it can check notifications in the background. */
export function syncAppAuth() {
  const b = bridge();
  const t = getToken();
  if (!b?.setAuth) return;
  if (t) b.setAuth(API, '/api/v1/admin/notifications', t, 'staff');
  else b.clearAuth?.();
}

async function swReg() {
  return navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js', { scope: import.meta.env.BASE_URL });
}
const b64 = (s: string) => {
  const p = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export async function pushState(): Promise<PushState> {
  const b = bridge();
  if (b?.notificationsOn) return b.notificationsOn() ? 'on' : 'off';
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone || matchMedia('(display-mode: standalone)').matches;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return ios && !standalone ? 'ios-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

export async function enablePush(): Promise<PushState> {
  const b = bridge();
  if (b?.enableNotifications) {
    syncAppAuth();
    const r = b.enableNotifications();
    return r === 'ok' ? 'on' : r === 'denied' ? 'denied' : 'off';
  }
  const st = await pushState();
  if (st === 'unsupported' || st === 'ios-install' || st === 'denied') return st;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off';
  const reg = await swReg();
  await navigator.serviceWorker.ready;
  const { publicKey } = await fetch(API + '/api/v1/push/key').then((r) => r.json() as Promise<{ publicKey: string }>);
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publicKey) }));
  await post('/push/subscribe', sub.toJSON());
  return 'on';
}

/** keeps the service worker registered (so a tap on a notification opens the panel) */
export function registerSw() {
  if ('serviceWorker' in navigator && location.protocol === 'https:') void swReg().catch(() => {});
}
