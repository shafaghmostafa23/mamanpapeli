// Thin client for /api/v1. The token lives in SecureStore on device and localStorage on web.
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type {
  AppConfig,
  PhoneState,
  SignupMode,
  AvailabilityQuery,
  AvailabilityResponse,
  AuthResponse,
  BuildExamBody,
  ChatMessage,
  CompetitionResponse,
  CompHistoryResponse,
  ExamReview,
  ExamSessionDTO,
  ExamSummary,
  NotificationDTO,
  ProfileRequestDTO,
  StudentProfile,
  SubmitResponse,
  JDate,
  AvatarCrop
} from '@mp/shared';

/**
 * API origin. EXPO_PUBLIC_API_URL may be given with or without the `/api/v1` suffix
 * (`https://mamanpapeli.ir` and `https://mamanpapeli.ir/api/v1` both work).
 * Without it: a web build served from a real domain talks to its own origin; otherwise localhost:4000.
 */
const webOrigin = (): string | null => {
  const loc = (globalThis as { location?: { origin?: string; hostname?: string } }).location;
  return loc?.origin && loc.hostname && !/^(localhost|127\.0\.0\.1)$/.test(loc.hostname) ? loc.origin : null;
};
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || webOrigin() || 'http://localhost:4000').replace(/\/+$/, '').replace(/\/api\/v1$/, '');
const KEY = 'mp_token';

export class ApiError extends Error {
  constructor(public status: number, message: string, public fields?: Record<string, string>) {
    super(message);
  }
}

let token: string | null = null;
export async function loadToken() {
  try {
    token = Platform.OS === 'web' ? globalThis.localStorage?.getItem(KEY) ?? null : await SecureStore.getItemAsync(KEY);
  } catch {
    token = null;
  }
  return token;
}
export async function setToken(t: string | null) {
  token = t;
  try {
    if (Platform.OS === 'web') t ? globalThis.localStorage?.setItem(KEY, t) : globalThis.localStorage?.removeItem(KEY);
    else t ? await SecureStore.setItemAsync(KEY, t) : await SecureStore.deleteItemAsync(KEY);
  } catch {
    /* storage unavailable: keep the in-memory token */
  }
}

/** Absolute URL for an uploaded file path returned by the API. */
export const getToken = () => token;
export const fileUrl = (u: string | null | undefined) => (u ? (/^https?:/.test(u) ? u : API_URL + u) : null);

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn);

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const session=token;
  const ctl=new AbortController();
  const timer=setTimeout(()=>ctl.abort(),body instanceof FormData?180000:20000);
  let res: Response;
  let data;
  try {
    res = await fetch(API_URL + '/api/v1' + path, {
      method, signal:ctl.signal,
      headers: {
        ...(body instanceof FormData ? {} : body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
    });
    data = res.status === 204 ? null : await res.json().catch(()=>null);
    if(ctl.signal.aborted) throw Error('deadline');
    if(res.ok && data===null && res.status!==204) throw new Error('Invalid response');
  } catch {
    throw new ApiError(0,ctl.signal.aborted?'پاسخ دیر رسید. قبل از تکرار، وضعیت را بررسی کن.':'پاسخ سرور دریافت نشد. اتصال را بررسی کن.');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    if (res.status === 401 && token && token===session) onUnauthorized();
    throw new ApiError(res.status, data?.message ?? 'یه مشکلی پیش اومد.', data?.fields);
  }
  return data as T;
}

export const api = {
  config: () => req<AppConfig>('GET', '/config'),
  signup: (b: { name: string; phone: string; password: string; password2: string; birth: JDate | null; grade: string; field: string }) =>
    req<AuthResponse<StudentProfile>>('POST', '/auth/signup', b),
  login: (phone: string, password: string) => req<AuthResponse<StudentProfile>>('POST', '/auth/login', { phone, password }),
  /** approval sign-up: where a number stands (has an account / may finish sign-up / waiting / refused / unknown) */
  phone: (phone: string) => req<{ state: PhoneState; mode: SignupMode; name?: string; grade?: string | null; field?: string | null }>('POST', '/auth/phone', { phone }),
  /** approval sign-up: name + phone; an admin approves */
  request: (name: string, phone: string) => req<{ state: PhoneState }>('POST', '/auth/request', { name, phone }),
  /** an approved number finishes sign-up */
  complete: (b: { phone: string; name: string; password: string; password2: string; birth: JDate | null; grade: string; field: string }) =>
    req<AuthResponse<StudentProfile>>('POST', '/auth/complete', b),
  me: () => req<StudentProfile>('GET', '/me'),
  meConfig: () => req<AppConfig>('GET', '/me/config'),
  avatarCrop: (c: AvatarCrop) => req<StudentProfile>('PUT', '/me/avatar-crop', c),
  avatar: (fd: FormData) => req<StudentProfile>('POST', '/me/avatar', fd),
  password: (old: string, next: string, confirm: string) => req<{ token: string }>('POST', '/me/password', { old, next, confirm }),
  availability: (q: AvailabilityQuery) => req<AvailabilityResponse>('POST', '/builder/availability', q),
  buildExam: (b: BuildExamBody) => req<ExamSessionDTO>('POST', '/exams', b),
  retake: (id: number) => req<ExamSessionDTO>('POST', `/exams/${id}/retake`),
  progress: (id: number, answers: (number | null)[], elapsed: number) => req<{ ok: true }>('PUT', `/exams/${id}/progress`, { answers, elapsed }),
  submit: (id: number, answers: (number | null)[], elapsed: number) => req<SubmitResponse>('POST', `/exams/${id}/submit`, { answers, elapsed }),
  exams: () => req<ExamSummary[]>('GET', '/exams'),
  review: (id: number) => req<ExamReview>('GET', `/exams/${id}`),
  deleteExam: (id: number) => req<{ ok: true }>('DELETE', `/exams/${id}`),
  competition: () => req<CompetitionResponse>('GET', '/competition'),
  compHistory: (weeks = 12) => req<CompHistoryResponse>('GET', '/competition/history?weeks=' + weeks),
  chat: () => req<ChatMessage[]>('GET', '/chat'),
  chatRead: () => req<{ ok: true }>('POST', '/chat/read'),
  sendChat: (text: string) => req<ChatMessage>('POST', '/chat', { text }),
  notifications: () => req<NotificationDTO[]>('GET', '/notifications'),
  readNotification: (id?: number) => req<{ ok: true }>('POST', '/notifications/read', id ? { id } : {}),
  profileRequest: () => req<ProfileRequestDTO | null>('GET', '/profile-request'),
  sendProfileRequest: (b: { name: string; birth: JDate | null; grade: string; field: string; school: string; note: string }) =>
    req<ProfileRequestDTO>('POST', '/profile-request', b),
  cancelProfileRequest: () => req<{ ok: true }>('DELETE', '/profile-request'),
};
