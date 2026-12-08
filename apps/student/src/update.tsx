// «نسخه‌ی جدید اپ»: inside an older Android app (user agent MamanPapeliApp/1.0.<code>), a banner with the download.
import React, { useEffect, useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { C } from '@mp/shared';
import { Icon, T } from './ui/base';
import { Press } from './ui/kit';
import { tr } from './i18n';
import { APK_URL } from './install';

export function UpdateBanner() {
  const [need, setNeed] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const m = /MamanPapeliApp\/\d+\.\d+\.(\d+)/.exec(navigator.userAgent);
    if (!m) return;
    fetch('/app-version.json', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((v: { code?: number } | null) => setNeed(!!v?.code && Number(m[1]) < v.code))
      .catch(() => {});
  }, []);
  if (!need) return null;
  return (
    <Press onPress={() => void Linking.openURL(APK_URL)} scale={0.99} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 14, marginTop: 6, padding: 12, borderRadius: 16, backgroundColor: C.mintDeep }}>
      <Icon name="download" size={22} color="#fff" />
      <View style={{ flex: 1 }}>
        <T s={13.5} w={700} c="#fff">{tr('نسخه‌ی جدید اپ آماده‌ست')}</T>
        <T s={12} c="#fff" lh={1.7}>{tr('برای گرفتن اعلان‌ها و تغییرات جدید، دانلود و نصبش کن. اطلاعاتت می‌مونه.')}</T>
      </View>
      <View style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: '#fff' }}>
        <T s={13} w={700} c={C.mintDeep}>{tr('دانلود')}</T>
      </View>
    </Press>
  );
}
