// «نسخه‌ی جدید اپ»: inside an older Android app (user agent MamanPapeliApp/1.0.<code>), a banner with the download.
import React, { useEffect, useState } from 'react';
import { Icon } from './ui';

export function appCode(): number | null {
  const m = /MamanPapeliApp\/\d+\.\d+\.(\d+)/.exec(navigator.userAgent);
  return m ? Number(m[1]) : null;
}

export function UpdateBanner({ apk }: { apk: string }) {
  const [need, setNeed] = useState(false);
  useEffect(() => {
    const mine = appCode();
    if (mine == null) return;
    fetch('/app-version.json', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((v: { code?: number } | null) => setNeed(!!v?.code && mine < v.code))
      .catch(() => {});
  }, []);
  if (!need) return null;
  return (
    <a href={apk} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', margin: '0 0 12px', borderRadius: 14, background: '#2E8478', color: '#fff', textDecoration: 'none' }}>
      <Icon name="system_update" size={22} color="#fff" />
      <span style={{ flex: 1, fontSize: 13.5, lineHeight: 1.7 }}><b>نسخه‌ی جدید اپ آماده‌ست.</b> برای گرفتن نوتیفیکیشن‌ها و تغییرات جدید، دانلود و نصبش کن (اطلاعاتت می‌مونه).</span>
      <span style={{ flex: 'none', fontSize: 13, fontWeight: 700, background: '#fff', color: '#1F6157', borderRadius: 10, padding: '6px 10px' }}>دانلود</span>
    </a>
  );
}
