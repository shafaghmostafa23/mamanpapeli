import React, { useEffect, useState } from 'react';
import { I18nManager, Platform, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import {
  Vazirmatn_300Light,
  Vazirmatn_400Regular,
  Vazirmatn_500Medium,
  Vazirmatn_600SemiBold,
  Vazirmatn_700Bold,
  Vazirmatn_800ExtraBold,
} from '@expo-google-fonts/vazirmatn';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, type JDate } from '@mp/shared';
import { AppProvider, useApp, type DateFilter } from './src/store';
import { Background } from './src/ui/Background';
import { Auth, Onboarding, Splash } from './src/screens/Entry';
import { Exams, Home } from './src/screens/Home';
import { Loading, Results, Review, Session } from './src/screens/Exam';
import { Comp, Perf } from './src/screens/Stats';
import { EditRequest, Mentor, Notifs, Password, Profile } from './src/screens/Account';
import { Builder } from './src/sheets/Builder';
import {
  Backdrop,
  BirthSheet,
  BusyOverlay,
  Celebration,
  CompHistorySheet,
  CompInfoSheet,
  Countdown,
  ExLessonsSheet,
  ExMoreSheet,
  FilterSheet,
  FinishSheet,
  ForgotSheet,
  InstallSheet,
  NavSheet,
  Prep,
  PtsInfoSheet,
  TabBar,
  TimeUpSheet,
  Toast,
} from './src/sheets/Sheets';
import { emptyFilter, filterChips } from './src/filters';
import { Sheet } from './src/ui/kit';
import { markOffered, shouldAutoOffer } from './src/install';
import { syncAppAuth } from './src/push';
import { UpdateBanner } from './src/update';

// RTL everywhere. Left/right style props stay physical (matching the CSS of the design);
// flex rows and text follow the RTL direction.
if (Platform.OS !== 'web') {
  I18nManager.allowRTL(true);
  I18nManager.forceRTL(true);
  I18nManager.swapLeftAndRightInRTL(false);
}

const TABBED = ['home', 'exams', 'perf', 'comp'];

function Root() {
  const { s, set, go } = useApp();
  const insets = useSafeAreaInsets();
  const [fx, setFx] = useState<DateFilter>(emptyFilter);
  const [px, setPx] = useState<DateFilter>(emptyFilter);
  const [fTarget, setFTarget] = useState<'fx' | 'px'>('fx');
  const [bpTarget, setBpTarget] = useState<'su' | 'ed'>('su');
  const [birthSu, setBirthSu] = useState<JDate | null>(null);
  const [birthEd, setBirthEd] = useState<JDate | null>(null);

  // web: offer «add to home screen» / the Android app a little after reaching home (every few days)
  // the Android app checks notifications in the background with this sign-in
  const signedId = s.me?.id ?? null;
  useEffect(() => syncAppAuth(), [signedId]);
  const atHome = s.booted && !!s.me && s.screen === 'home' && !s.sheet;
  useEffect(() => {
    if (!atHome || !shouldAutoOffer()) return;
    const t = setTimeout(() => {
      markOffered();
      set({ sheet: 'install' });
    }, 2500);
    return () => clearTimeout(t);
  }, [atHome, set]);

  if (!s.booted) return <BusyOverlay msg="کمی صبر کن…" />;

  const openBuilder = () => set({ sheet: 'builder' });
  const openHelp = () => go('onb', { onb: { i: 0, mode: 'help', ret: s.screen, tick: s.onb.tick + 1 } });
  const openFilter = (t: 'fx' | 'px') => () => {
    setFTarget(t);
    set({ sheet: 'filter' });
  };
  const sc = s.screen;
  const screens: Record<string, React.ReactNode> = {
    splash: <Splash />,
    onb: <Onboarding />,
    auth: <Auth birth={birthSu} openBirth={() => (setBpTarget('su'), set({ sheet: 'birth' }))} />,
    home: <Home openBuilder={openBuilder} openHelp={openHelp} />,
    exams: <Exams openBuilder={openBuilder} fx={fx} chips={filterChips(fx, setFx)} openFilter={openFilter('fx')} />,
    review: s.review ? <Review /> : null,
    loading: <Loading />,
    session: s.session ? <Session /> : null,
    results: s.result ? <Results /> : null,
    perf: <Perf px={px} chips={filterChips(px, setPx)} openFilter={openFilter('px')} openBuilder={openBuilder} />,
    comp: <Comp />,
    profile: s.me ? <Profile openHelp={openHelp} /> : null,
    edit: s.me ? <EditRequest birth={birthEd} setBirth={setBirthEd} openBirth={() => (setBpTarget('ed'), set({ sheet: 'birth' }))} /> : null,
    pw: <Password />,
    mentor: <Mentor />,
    notifs: <Notifs />,
  };

  const sh = s.sheet;
  return (
    <View style={{ flex: 1, backgroundColor: C.appBg, overflow: 'hidden' }}>
      <Background screen={sc} />
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: TABBED.includes(sc) ? 0 : Math.max(0, insets.bottom - 20) }}>
        {s.me ? <UpdateBanner /> : null}
        {screens[sc]}
      </View>
      {TABBED.includes(sc) ? <TabBar /> : null}
      {sh ? <Backdrop onPress={() => sh !== 'timeup' && set({ sheet: null })} /> : null}
      {sh === 'builder' ? (
        <Sheet height="86%" pad={[0, 0, 0]} bg="rgba(255,251,253,.94)" handle={false}>
          <Builder />
        </Sheet>
      ) : null}
      {sh === 'prep' && s.pendingExam ? <Prep /> : null}
      {sh === 'filter' ? <FilterSheet value={fTarget === 'fx' ? fx : px} onApply={(f) => ((fTarget === 'fx' ? setFx : setPx)(f), set({ sheet: null }))} /> : null}
      {sh === 'birth' ? (
        <BirthSheet
          value={bpTarget === 'su' ? birthSu : (birthEd ?? s.me?.birthJ ?? null)}
          onConfirm={(j) => {
            (bpTarget === 'su' ? setBirthSu : setBirthEd)(j);
            set({ sheet: null });
          }}
        />
      ) : null}
      {sh === 'forgot' ? <ForgotSheet /> : null}
      {sh === 'install' ? <InstallSheet /> : null}
      {sh === 'nav' && s.session ? <NavSheet /> : null}
      {sh === 'finish' && s.session ? <FinishSheet /> : null}
      {sh === 'timeup' && s.session ? <TimeUpSheet /> : null}
      {sh === 'exLessons' ? <ExLessonsSheet /> : null}
      {sh === 'exMore' ? <ExMoreSheet /> : null}
      {sh === 'ptsInfo' && s.result ? <PtsInfoSheet /> : null}
      {sh === 'compInfo' ? <CompInfoSheet /> : null}
      {sh === 'compHistory' ? <CompHistorySheet /> : null}
      {s.countdown > 0 ? <Countdown n={s.countdown} /> : null}
      {s.celebrate && s.result && sc === 'results' ? <Celebration /> : null}
      {s.busy ? <BusyOverlay msg={s.busy} /> : null}
      {s.toast ? <Toast msg={s.toast} /> : null}
    </View>
  );
}

export default function App() {
  const [loaded] = useFonts({
    Vazirmatn_300Light,
    Vazirmatn_400Regular,
    Vazirmatn_500Medium,
    Vazirmatn_600SemiBold,
    Vazirmatn_700Bold,
    Vazirmatn_800ExtraBold,
    'MSR-300': require('./assets/fonts/MSR-300.ttf'),
    'MSR-400': require('./assets/fonts/MSR-400.ttf'),
    'MSR-500': require('./assets/fonts/MSR-500.ttf'),
    'MSR-700': require('./assets/fonts/MSR-700.ttf'),
    'MSR-F400': require('./assets/fonts/MSR-F400.ttf'),
    'MSR-F500': require('./assets/fonts/MSR-F500.ttf'),
  });
  if (!loaded) return <View style={{ flex: 1, backgroundColor: C.appBg }} />;
  const body = (
    <SafeAreaProvider>
      <AppProvider>
        <StatusBar style="dark" />
        <Root />
      </AppProvider>
    </SafeAreaProvider>
  );
  if (Platform.OS !== 'web') return body;
  // Web preview: phone-width column, RTL document direction.
  const WebView = View as unknown as React.ComponentType<React.ComponentProps<typeof View> & { dir?: string }>;
  return (
    <WebView dir="rtl" style={{ flex: 1, backgroundColor: C.pageBg, alignItems: 'center' }}>
      <View style={{ flex: 1, width: '100%', maxWidth: 430, overflow: 'hidden' }}>{body}</View>
    </WebView>
  );
}
