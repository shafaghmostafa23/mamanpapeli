// «Add to home screen» on the web: what this phone can do, Chrome's install prompt, and when to offer it.
//  - inside the Android app (WebView, user agent «MamanPapeliApp») or already installed: never
//  - iPhone / iPad: steps for Safari's «Add to Home Screen» (or «open in Safari» from other browsers)
//  - Android: download the app (APK), or Chrome's own one-tap install when it offers it
import { Platform } from 'react-native';

export const APK_URL = '/mamanpapeli.apk';

interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();

const web = Platform.OS === 'web' && typeof window !== 'undefined';
if (web) {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    listeners.forEach((f) => f());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    try { localStorage.setItem('mp.installed', '1'); } catch { /* private mode */ }
    listeners.forEach((f) => f());
  });
  // offline page + installability; never caches the API
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
}

export type InstallKind = 'ios-safari' | 'ios-other' | 'android' | null;

export function installKind(): InstallKind {
  if (!web) return null;
  const ua = navigator.userAgent;
  if (/MamanPapeliApp/.test(ua)) return null;
  const nav = navigator as Navigator & { standalone?: boolean };
  if (nav.standalone || window.matchMedia?.('(display-mode: standalone)').matches || window.matchMedia?.('(display-mode: fullscreen)').matches) return null;
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) return /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA|Instagram|FBAN|FBAV|Telegram|Line\//.test(ua) ? 'ios-safari' : 'ios-other';
  if (/Android/i.test(ua)) return 'android';
  return null;
}

/** Chrome's one-tap install (Android), when it is offered */
export const canPrompt = () => !!deferred;
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  const d = deferred;
  deferred = null;
  await d.prompt();
  const { outcome } = await d.userChoice;
  listeners.forEach((f) => f());
  return outcome === 'accepted';
}
export function onInstallChange(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}

const KEY = 'mp.install.shown';
const AGAIN_DAYS = 5;
/** offered by itself at most every few days (always reachable from the profile) */
export function shouldAutoOffer(): boolean {
  if (!installKind()) return false;
  try {
    if (localStorage.getItem('mp.installed')) return false;
    const t = Number(localStorage.getItem(KEY) ?? 0);
    return Date.now() - t > AGAIN_DAYS * 864e5;
  } catch {
    return false;
  }
}
export function markOffered() {
  try { localStorage.setItem(KEY, String(Date.now())); } catch { /* private mode */ }
}
