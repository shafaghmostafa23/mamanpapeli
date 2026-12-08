// App state: one screen + one sheet at a time, exactly like the prototype's state machine,
// backed by the API instead of local fixtures.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Platform } from 'react-native';
import {
  DEFAULT_POINTS_CONFIG,
  TEXT_DEFAULTS,
  fa,
  fillText,
  type AppConfig,
  type ChatMessage,
  type ExamReview,
  type ExamSessionDTO,
  type ExamSummary,
  type JDate,
  type NotificationDTO,
  type PointsConfig,
  type ProfileRequestDTO,
  type StudentProfile,
  type SubmitResponse,
} from '@mp/shared';
import { api, ApiError, loadToken, setToken, setUnauthorizedHandler } from './api';
import { setTextOverrides } from './i18n';
import type { BgKey } from './ui/Background';
import { tr } from './i18n';

export type Screen = BgKey;
export type SheetKey =
  | null | 'builder' | 'prep' | 'filter' | 'birth' | 'forgot' | 'nav' | 'finish' | 'timeup'
  | 'exLessons' | 'exMore' | 'ptsInfo' | 'compInfo' | 'compHistory' | 'install';

export interface DateFilter { date: 'all' | '0' | '7' | '30' | 'custom'; cr: { from: JDate; to: JDate }; grades: string[]; lessons: string[] }

export interface SessionState {
  exam: ExamSessionDTO;
  /** descriptive: which model answers the student has opened */
  revealed: boolean[];
  qi: number;
  qTick: number;
  ans: (number | null)[];
  elapsed: number;
  timeUpSeen: boolean;
  timerHidden: boolean;
}

export interface State {
  booted: boolean;
  screen: Screen;
  sheet: SheetKey;
  config: AppConfig | null;
  me: StudentProfile | null;
  history: ExamSummary[] | null;
  notifs: NotificationDTO[];
  chat: ChatMessage[];
  req: ProfileRequestDTO | null;
  session: SessionState | null;
  pendingExam: ExamSessionDTO | null;
  result: SubmitResponse | null;
  celebrate: boolean;
  countdown: number;
  review: ExamReview | null;
  reviewReturn: Screen;
  notifReturn: Screen;
  exSel: number | null; // exam id for exLessons / exMore sheets
  toast: string | null;
  /** full-screen loading overlay while something slow happens (building an exam, opening a review…) */
  busy: string | null;
  onb: { i: number; mode: 'first' | 'help'; ret: Screen; tick: number };
  authMode: 'login' | 'signup';
}

const initial: State = {
  booted: false,
  screen: 'splash',
  sheet: null,
  config: null,
  me: null,
  history: null,
  notifs: [],
  chat: [],
  req: null,
  session: null,
  pendingExam: null,
  result: null,
  celebrate: false,
  countdown: 0,
  review: null,
  reviewReturn: 'exams',
  notifReturn: 'home',
  exSel: null,
  toast: null,
  busy: null,
  onb: { i: 0, mode: 'first', ret: 'home', tick: 0 },
  authMode: 'signup',
};

type Ctx = ReturnType<typeof useAppState>;
const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => {
  const c = useContext(AppCtx);
  if (!c) throw new Error('useApp outside provider');
  return c;
};

function useAppState() {
  const [s, setS] = useState<State>(initial);
  const ref = useRef(s);
  ref.current = s;
  const lastTexts = useRef<Record<string, string> | undefined>(undefined);
  const set = useCallback((p: Partial<State> | ((st: State) => Partial<State>)) => setS((st) => ({ ...st, ...(typeof p === 'function' ? p(st) : p) })), []);

  const toastT = useRef<ReturnType<typeof setTimeout>>(undefined);
  const toast = useCallback(
    (m: string) => {
      clearTimeout(toastT.current);
      set({ toast: m });
      toastT.current = setTimeout(() => set({ toast: null }), 2400);
    },
    [set],
  );
  const fail = useCallback((e: unknown) => toast(e instanceof ApiError ? e.message : tr('یه مشکلی پیش اومد.')), [toast]);

  const go = useCallback((screen: Screen, extra?: Partial<State>) => set({ screen, sheet: null, ...(extra ?? {}) }), [set]);

  const pointsCfg: PointsConfig = useMemo(() => {
    const c = s.config;
    if (!c) return DEFAULT_POINTS_CONFIG;
    return { lessons: Object.fromEntries(c.lessons.map((l) => [l.name, l])), difficultyWeights: c.difficultyWeights };
  }, [s.config]);

  // ---------- data loading ----------
  const loadAll = useCallback(async () => {
    const [me, history, notifs, chat, req, config] = await Promise.all([
      api.me(),
      api.exams(),
      api.notifications(),
      api.chat(),
      api.profileRequest(),
      api.meConfig().catch(() => null),
    ]);
    // the signed-in config only lists the lessons of the student's field
    set((st) => ({ me, history, notifs, chat, req, config: config ?? st.config }));
  }, [set]);

  /** Admin-editable text (App Experience → Texts) with `{var}` placeholders; digits shown in Persian. */
  const tx = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      const t = ref.current.config?.texts?.[key] ?? TEXT_DEFAULTS[key] ?? key;
      return fillText(t, vars ? Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, typeof v === 'number' ? fa(v) : v])) : undefined);
    },
    [],
  );
  const refreshMe = useCallback(async () => set({ me: await api.me() }), [set]);
  const refreshHistory = useCallback(async () => set({ history: await api.exams() }), [set]);

  const logout = useCallback(async () => {
    await setToken(null);
    set({ ...initial, booted: true, config: ref.current.config, screen: 'splash' });
  }, [set]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      void logout();
    });
    (async () => {
      const cfg = await api.config().catch(() => null);
      const t = await loadToken();
      if (t) {
        try {
          set({ config: cfg });
          await loadAll();
          // a tapped notification opens its screen (/?open=notifs, /?open=mentor)
          const open = Platform.OS === 'web' ? new URLSearchParams(window.location.search).get('open') : null;
          if (open && Platform.OS === 'web') window.history.replaceState(null, '', window.location.pathname);
          set({ booted: true, screen: open === 'notifs' ? 'notifs' : open === 'mentor' ? 'mentor' : 'home', ...(open === 'notifs' ? { notifReturn: 'home' } : {}) });
          return;
        } catch {
          await setToken(null);
        }
      }
      set((st) => ({ config: st.config ?? cfg, booted: true }));
    })();
  }, [loadAll, logout, set]);

  // admin-edited texts: literal texts (tr) and keyed texts (tx) both come from config.texts
  // set during render (not in an effect) so this very render already shows the new wording
  if (lastTexts.current !== s.config?.texts) {
    lastTexts.current = s.config?.texts;
    setTextOverrides(s.config?.texts);
  }

  // Admin preview (?preview=1 inside the admin's texts editor): texts arrive live via postMessage
  const previewOrig = useRef<{ history: ExamSummary[] | null; mentor: unknown } | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !/[?&]preview=1/.test(window.location.search)) return;
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || !e.data || typeof e.data !== 'object') return;
      const d = e.data as { type?: string; texts?: Record<string, string>; screen?: Screen };
      if (d.type === 'mp-texts' && d.texts) set((st) => (st.config ? { config: { ...st.config, texts: { ...st.config.texts, ...d.texts } } } : {}));
      // user states the admin wants to see: no exams yet / has exams, with / without a mentor
      if (d.type === 'mp-state') {
        const want = (d as { state?: { exams?: 'has' | 'none'; mentor?: 'has' | 'none' } }).state ?? {};
        const st = ref.current;
        if (!st.me) return;
        const o = previewOrig.current ?? (previewOrig.current = { history: st.history, mentor: st.me.mentor ?? null });
        set({
          history: want.exams === 'none' ? [] : o.history,
          me: { ...st.me, mentor: want.mentor === 'none' ? null : o.mentor } as typeof st.me,
        });
      }
      if (d.type === 'mp-go' && d.screen) {
        const st = ref.current;
        const needsMe = !['splash', 'onb', 'auth'].includes(d.screen);
        if (needsMe && !st.me) return;
        set({ screen: d.screen, sheet: d.screen === 'home' && (d as { sheet?: string }).sheet === 'builder' ? 'builder' : null, ...(d.screen === 'onb' ? { onb: { ...st.onb, i: 0, mode: 'help', ret: 'splash', tick: st.onb.tick + 1 } } : {}) });
      }
    };
    window.addEventListener('message', onMsg);
    const ready = () => window.parent?.postMessage({ type: 'mp-preview', signedIn: !!ref.current.me, screen: ref.current.screen }, window.location.origin);
    const id = setInterval(ready, 1500);
    ready();
    return () => (window.removeEventListener('message', onMsg), clearInterval(id));
  }, [set]);

  // periodic refresh of mentor chat + notifications while signed in
  useEffect(() => {
    if (!s.me) return;
    const id = setInterval(async () => {
      try {
        const [chat, notifs] = await Promise.all([api.chat(), api.notifications()]);
        set({ chat, notifs });
      } catch {
        /* offline: keep last state */
      }
    }, 20000);
    return () => clearInterval(id);
  }, [s.me, set]);

  // ---------- session timer ----------
  useEffect(() => {
    const id = setInterval(() => {
      const st = ref.current;
      if (st.screen !== 'session' || !st.session || st.sheet === 'timeup') return;
      const el = st.session.elapsed + 1;
      // practice exams have no timer: time is still recorded, but never «time's up»
      const up = st.session.exam.mode !== 'practice' && !st.session.timeUpSeen && el >= st.session.exam.std;
      set({ session: { ...st.session, elapsed: el, timeUpSeen: st.session.timeUpSeen || up }, ...(up ? { sheet: 'timeup' } : {}) });
      if (el % 15 === 0) void api.progress(st.session.exam.id, st.session.ans, el).catch(() => {});
    }, 1000);
    return () => clearInterval(id);
  }, [set]);

  // ---------- android back ----------
  useEffect(() => {
    const onBack = () => {
      const st = ref.current;
      if (st.sheet && st.sheet !== 'timeup') {
        set({ sheet: null });
        return true;
      }
      if (st.screen === 'session') {
        set({ sheet: 'finish' });
        return true;
      }
      if (['profile', 'edit', 'pw', 'mentor', 'notifs', 'review', 'exams', 'perf', 'comp'].includes(st.screen)) {
        go(st.screen === 'edit' || st.screen === 'pw' ? 'profile' : 'home');
        return true;
      }
      return false;
    };
    if (Platform.OS === 'web') {
      // the Android app (WebView) asks the page first; false = nothing to close, leave the app
      const w = window as unknown as { __mpBack?: () => boolean };
      w.__mpBack = onBack;
      return () => void delete w.__mpBack;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', onBack);
    return () => sub.remove();
  }, [go, set]);

  // ---------- auth ----------
  const signedIn = useCallback(
    async (tokenStr: string, me: StudentProfile, isNew: boolean) => {
      await setToken(tokenStr);
      set({ me, history: isNew ? [] : null });
      await loadAll().catch(() => {});
      go('home');
    },
    [go, loadAll, set],
  );

  // ---------- exams ----------
  const startLoading = useCallback(
    (exam: ExamSessionDTO) => {
      set({ pendingExam: exam, screen: 'loading', sheet: null });
    },
    [set],
  );
  const startSession = useCallback(
    (exam: ExamSessionDTO) => {
      const ans = exam.answers.length === exam.n ? [...exam.answers] : Array(exam.n).fill(null);
      set({
        session: { exam, revealed: ans.map((a) => a != null), qi: 0, qTick: 0, ans, elapsed: exam.elapsed || 0, timeUpSeen: false, timerHidden: false },
        screen: 'session',
        sheet: null,
        countdown: 0,
      });
      // marks the exam as started without wiping answers of a resumed exam
      void api.progress(exam.id, ans, exam.elapsed || 0).catch(() => {});
    },
    [set],
  );
  const finish = useCallback(async () => {
    const ss = ref.current.session;
    if (!ss || ref.current.busy) return; // a second tap while submitting is ignored
    set({ busy: 'داریم کارنامه‌ات رو آماده می‌کنیم…' });
    try {
      const res = await api.submit(ss.exam.id, ss.ans, Math.max(ss.elapsed, 1));
      set({ result: res, screen: 'results', sheet: null, celebrate: res.tier >= 60, session: null });
      void refreshHistory();
      void refreshMe();
    } catch (e) {
      fail(e);
    } finally {
      set({ busy: null });
    }
  }, [fail, refreshHistory, refreshMe, set]);

  /** Runs `fn` behind the loading overlay; returns undefined (after a toast) when it fails. */
  const withBusy = useCallback(
    async <R,>(msg: string, fn: () => Promise<R>): Promise<R | undefined> => {
      if (ref.current.busy) return undefined; // ignore double taps
      set({ busy: msg });
      try {
        return await fn();
      } catch (e) {
        fail(e);
        return undefined;
      } finally {
        set({ busy: null });
      }
    },
    [fail, set],
  );

  const openReview = useCallback(
    async (id: number) => {
      const rv = await withBusy(tr('داریم آزمونت رو باز می‌کنیم…'), () => api.review(id));
      if (!rv) return;
      const st = ref.current;
      set({ review: rv, screen: 'review', sheet: null, reviewReturn: st.screen === 'review' ? st.reviewReturn : st.screen });
    },
    [set, withBusy],
  );

  return { s, set, go, tx, toast, fail, withBusy, pointsCfg, loadAll, refreshMe, refreshHistory, logout, signedIn, startLoading, startSession, finish, openReview };
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const v = useAppState();
  return <AppCtx.Provider value={v}>{children}</AppCtx.Provider>;
}
