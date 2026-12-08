// Notifications on this phone (web only):
//  - inside the Android app: the app checks the notification list in the background (window.MamanApp)
//  - in a browser / home-screen web app: Web Push through /sw.js
import { Platform } from 'react-native';
import { API_URL, getToken } from './api';

interface Bridge { setAuth?: (base: string, path: string, token: string, kind: string) => void; enableNotifications?: () => string; notificationsOn?: () => boolean; clearAuth?: () => void }
const web = Platform.OS === 'web' && typeof window !== 'undefined';
const bridge = (): Bridge | null => (web ? (window as unknown as { MamanApp?: Bridge }).MamanApp ?? null : null);

export type PushState = 'on' | 'off' | 'denied' | 'unsupported' | 'ios-install';

/** Tells the Android app who is signed in, so it can check notifications in the background. */
export function syncAppAuth() {
  const b = bridge();
  if (!b?.setAuth) return;
  const t = getToken();
  if (t) b.setAuth(API_URL, '/api/v1/notifications', t, 'student');
  else b.clearAuth?.();
}

const b64 = (s: string) => {
  const p = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export async function pushState(): Promise<PushState> {
  if (!web) return 'unsupported';
  const b = bridge();
  if (b?.notificationsOn) return b.notificationsOn() ? 'on' : 'off';
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone || window.matchMedia?.('(display-mode: standalone)').matches;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return ios && !standalone ? 'ios-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration('/');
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
  if (st !== 'off') return st;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off';
  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const { publicKey } = (await fetch(API_URL + '/api/v1/push/key').then((r) => r.json())) as { publicKey: string };
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publicKey) }));
  const res = await fetch(API_URL + '/api/v1/push/subscribe', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + getToken() }, body: JSON.stringify(sub.toJSON()) });
  return res.ok ? 'on' : 'off';
}
