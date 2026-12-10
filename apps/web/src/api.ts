import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import type { paths, components } from '@fluentduo/contracts';
import { errorMessage } from './copy';
import { clearAllCursorHistory } from './cursor-history';

type Route = keyof paths;
export type Output<
  P extends Route,
  M extends keyof paths[P] = 'get' & keyof paths[P],
  C extends number = 200,
> = paths[P][M] extends { responses: infer R }
  ? C extends keyof R
    ? R[C] extends { content: { 'application/json': infer T } }
      ? T
      : never
    : never
  : never;
export type Input<
  P extends Route,
  M extends keyof paths[P] = 'post' & keyof paths[P],
> = paths[P][M] extends { requestBody: { content: { 'application/json': infer T } } } ? T : never;

export type User = Output<'/api/v1/auth/me'>;
export type Role = User['roles'][number];
export type Enrollment = Output<'/api/v1/enrollments'>['items'][number];
export type Lesson = Output<'/api/v1/lessons'>['items'][number] & {
  actions?: Output<'/api/v1/lessons/{id}'>['actions'];
  dispute?: Output<'/api/v1/lessons/{id}'>['dispute'];
};
export type Slot = Output<'/api/v1/lesson-slots'>[number];
export type Plan = Output<'/api/v1/enrollments/{id}/learning-plans'>['items'][number];
export type Assignment = Output<'/api/v1/assignments/{id}'>;
export type Submission = Output<'/api/v1/assignments/{id}/submission'>;
export type Payment = Output<'/api/v1/payment-records'>['items'][number];
export type Credits = Output<'/api/v1/enrollments/{id}/credit-ledger'>['totals'];
export type DetailedCredits = NonNullable<
  Output<'/api/v1/enrollments/{id}/credit-ledger'>['detailed_totals']
>;
type Problem = components['schemas']['Problem'];
export type ValidationIssue = NonNullable<Problem['errors']>[number];

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    public readonly errors: readonly ValidationIssue[] = [],
  ) {
    super(code);
  }
}

export const REQUEST_TIMEOUT_MS = 10_000;
export const UPLOAD_TIMEOUT_MS = 30_000;
export const AI_REQUEST_TIMEOUT_MS = 90_000;

export function timeoutSignal(ms = REQUEST_TIMEOUT_MS) {
  return AbortSignal.timeout(ms);
}

let csrf: string | undefined;
let pendingToken: Promise<string> | undefined;
let logoutInProgress = false;
let logoutTransitionActive = false;
let sessionGeneration = 0;
const sessionCacheClearers = new Set<() => void>();
const preLogoutHooks = new Set<() => void | Promise<void>>();
const inFlightSessionRequests = new Set<Promise<void>>();

export function isSessionLogoutInProgress(): boolean {
  return logoutInProgress;
}

export function isSessionLogoutTransitionActive(): boolean {
  return logoutTransitionActive;
}

export function beginSessionLogout(): void {
  logoutInProgress = true;
  logoutTransitionActive = true;
  sessionGeneration += 1;
}

export function finishSessionLogoutTransition(): void {
  logoutTransitionActive = false;
}

export function endSessionLogout(): void {
  if (logoutInProgress || logoutTransitionActive) {
    sessionGeneration += 1;
  }
  logoutInProgress = false;
  logoutTransitionActive = false;
}

export function registerPreLogoutHook(hook: () => void | Promise<void>): () => void {
  preLogoutHooks.add(hook);
  return () => {
    preLogoutHooks.delete(hook);
  };
}

export async function runPreLogoutHooks(timeoutMs = 1500): Promise<void> {
  const hooks = [...preLogoutHooks];
  if (hooks.length === 0) return;
  const runAll = Promise.allSettled(hooks.map((hook) => Promise.resolve().then(() => hook())));
  if (timeoutMs <= 0) {
    await runAll;
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      runAll,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function shouldTrackSessionRequest(path: string): boolean {
  return (
    path !== '/auth/sessions/current' &&
    path !== '/auth/csrf' &&
    path !== '/auth/sessions' &&
    path !== '/auth/me' &&
    !path.startsWith('/public/')
  );
}

function trackSessionRequest<T>(path: string, work: Promise<T>): Promise<T> {
  if (!shouldTrackSessionRequest(path)) return work;
  const settled = work.then(
    () => undefined,
    () => undefined,
  );
  inFlightSessionRequests.add(settled);
  void settled.finally(() => {
    inFlightSessionRequests.delete(settled);
  });
  return work;
}

export async function waitForInFlightRequests(timeoutMs = 600): Promise<void> {
  const active = [...inFlightSessionRequests];
  if (active.length === 0) return;
  const drainAll = Promise.allSettled(active);
  if (timeoutMs <= 0) {
    await drainAll;
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      drainAll,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function registerSessionCacheClearer(clearer: () => void) {
  sessionCacheClearers.add(clearer);
}

export function clearSessionToken() {
  csrf = undefined;
  pendingToken = undefined;
  clearStudentProfileCache();
  clearAllCursorHistory();
  sessionCacheClearers.forEach((clear) => clear());
}

type Options = {
  method?: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: object;
  key?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  keepalive?: boolean;
  headers?: Record<string, string>;
};

function requestSignal(signal: AbortSignal | undefined, timeoutMs: number) {
  const deadline = timeoutSignal(timeoutMs);
  return signal ? AbortSignal.any([signal, deadline]) : deadline;
}

export function request<T>(path: string, options: Options = {}): Promise<T> {
  const requestGeneration = sessionGeneration;
  const run = async (): Promise<T> => {
    const headers = new Headers({ Accept: 'application/json, application/problem+json' });
    if (options.headers) {
      for (const [headerName, headerValue] of Object.entries(options.headers)) {
        headers.set(headerName, headerValue);
      }
    }
    if (options.method) headers.set('X-CSRF-Token', await sessionToken());
    if (options.body) headers.set('Content-Type', 'application/json');
    if (options.key) headers.set('Idempotency-Key', options.key);

    const signal = requestSignal(options.signal, options.timeoutMs ?? REQUEST_TIMEOUT_MS);
    const response = await fetch('/api/v1' + path, {
      headers,
      credentials: 'same-origin',
      ...(options.method && { method: options.method }),
      ...(options.body && { body: JSON.stringify(options.body) }),
      ...(options.keepalive && { keepalive: true }),
      signal,
    });
    if (!response.ok) {
      const problem: Partial<Problem> | null = await response.json().catch(() => null);
      const code =
        problem?.code ?? (response.status >= 500 ? 'SERVICE_UNAVAILABLE' : 'REQUEST_FAILED');
      if (code === 'CSRF_FAILED' && requestGeneration === sessionGeneration) clearSessionToken();
      if (
        code === 'UNAUTHENTICATED' &&
        !logoutInProgress &&
        requestGeneration === sessionGeneration &&
        path !== '/auth/me' &&
        path !== '/auth/sessions/current' &&
        !signal.aborted
      ) {
        clearSessionToken();
        window.dispatchEvent(new Event('fluentduo:expired'));
      }
      throw new ApiError(code, response.status, problem?.errors ?? []);
    }
    if (options.method && path === '/auth/password-changes') clearSessionToken();
    return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
  };
  return trackSessionRequest(path, run());
}

export function requestFormData<T>(
  path: string,
  formData: FormData,
  options: { key?: string; signal?: AbortSignal } = {},
): Promise<T> {
  const requestGeneration = sessionGeneration;
  const run = async (): Promise<T> => {
    const headers = new Headers({ Accept: 'application/json, application/problem+json' });
    headers.set('X-CSRF-Token', await sessionToken());
    if (options.key) headers.set('Idempotency-Key', options.key);

    const signal = requestSignal(options.signal, UPLOAD_TIMEOUT_MS);
    const response = await fetch('/api/v1' + path, {
      method: 'POST',
      headers,
      credentials: 'same-origin',
      body: formData,
      signal,
    });
    if (!response.ok) {
      const problem: Partial<Problem> | null = await response.json().catch(() => null);
      const code =
        problem?.code ?? (response.status >= 500 ? 'SERVICE_UNAVAILABLE' : 'REQUEST_FAILED');
      if (code === 'CSRF_FAILED' && requestGeneration === sessionGeneration) clearSessionToken();
      if (
        code === 'UNAUTHENTICATED' &&
        !logoutInProgress &&
        requestGeneration === sessionGeneration &&
        !signal.aborted
      ) {
        clearSessionToken();
        window.dispatchEvent(new Event('fluentduo:expired'));
      }
      throw new ApiError(code, response.status, problem?.errors ?? []);
    }
    return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
  };
  return trackSessionRequest(path, run());
}

export interface SseFrame {
  event: string;
  data: string;
}

export async function requestEventStream(
  path: string,
  options: {
    method?: 'POST' | 'GET';
    body?: object;
    signal?: AbortSignal;
    timeoutMs?: number;
    onEvent: (frame: SseFrame) => void;
  },
): Promise<void> {
  const requestGeneration = sessionGeneration;
  const method = options.method ?? 'POST';
  const headers = new Headers({ Accept: 'text/event-stream, application/problem+json' });
  if (method !== 'GET') headers.set('X-CSRF-Token', await sessionToken());
  if (options.body) headers.set('Content-Type', 'application/json');

  const signal = requestSignal(options.signal, options.timeoutMs ?? AI_REQUEST_TIMEOUT_MS);
  const response = await fetch('/api/v1' + path, {
    method,
    headers,
    credentials: 'same-origin',
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    signal,
  });

  if (!response.ok) {
    const problem: Partial<Problem> | null = await response.json().catch(() => null);
    const code =
      problem?.code ?? (response.status >= 500 ? 'SERVICE_UNAVAILABLE' : 'REQUEST_FAILED');
    if (code === 'CSRF_FAILED' && requestGeneration === sessionGeneration) clearSessionToken();
    if (
      code === 'UNAUTHENTICATED' &&
      !logoutInProgress &&
      requestGeneration === sessionGeneration &&
      !signal.aborted
    ) {
      clearSessionToken();
      window.dispatchEvent(new Event('fluentduo:expired'));
    }
    throw new ApiError(code, response.status, problem?.errors ?? []);
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.includes('text/event-stream')) {
    await response.body?.cancel().catch(() => undefined);
    throw new ApiError('UNSUPPORTED_EVENT_STREAM', response.status);
  }

  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let currentEvent = 'message';
  let dataLines: string[] = [];

  const flushFrame = () => {
    if (dataLines.length > 0) {
      options.onEvent({ event: currentEvent || 'message', data: dataLines.join('\n') });
    }
    currentEvent = 'message';
    dataLines = [];
  };

  const processLine = (rawLine: string) => {
    const line = rawLine.replace(/\r$/, '');
    if (line === '') {
      flushFrame();
      return;
    }
    if (line.startsWith(':')) return;
    if (line.startsWith('event:')) {
      currentEvent = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      const val = line.slice(5);
      dataLines.push(val.startsWith(' ') ? val.slice(1) : val);
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        processLine(line);
      }
    }
    buffer += decoder.decode();
    if (buffer.length > 0) {
      for (const line of buffer.split('\n')) {
        processLine(line);
      }
    }
    flushFrame();
  } finally {
    reader.releaseLock();
  }
}

export async function downloadTextFile(
  path: string,
  accept: string,
  fallbackFilename: string,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<string> {
  const requestGeneration = sessionGeneration;
  const signal = timeoutSignal(timeoutMs);
  const response = await fetch('/api/v1' + path, {
    headers: { Accept: accept },
    credentials: 'same-origin',
    signal,
  });
  if (!response.ok) {
    const problem: Partial<Problem> | null = await response.json().catch(() => null);
    const code =
      problem?.code ?? (response.status >= 500 ? 'SERVICE_UNAVAILABLE' : 'REQUEST_FAILED');
    if (code === 'CSRF_FAILED' && requestGeneration === sessionGeneration) clearSessionToken();
    if (
      code === 'UNAUTHENTICATED' &&
      !logoutInProgress &&
      requestGeneration === sessionGeneration &&
      path !== '/auth/me' &&
      !signal.aborted
    ) {
      clearSessionToken();
      window.dispatchEvent(new Event('fluentduo:expired'));
    }
    throw new ApiError(code, response.status, problem?.errors ?? []);
  }
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = /filename="([^"]+)"/i.exec(disposition);
  const filename = match?.[1]?.trim() || fallbackFilename;
  const text = await response.text();
  const url = URL.createObjectURL(new Blob([text], { type: accept }));
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body?.append(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
  return filename;
}

function sessionToken() {
  if (csrf) return Promise.resolve(csrf);
  if (pendingToken) return pendingToken;
  const pending = request<Output<'/api/v1/auth/csrf'>>('/auth/csrf')
    .then((result) => {
      if (pendingToken === pending) csrf = result.csrf_token;
      return result.csrf_token;
    })
    .finally(() => {
      if (pendingToken === pending) pendingToken = undefined;
    });
  pendingToken = pending;
  return pending;
}

export async function login(body: Input<'/api/v1/auth/sessions'>) {
  clearSessionToken();
  const result = await request<Output<'/api/v1/auth/sessions', 'post', 201>>('/auth/sessions', {
    method: 'POST',
    body,
  });
  sessionGeneration += 1;
  csrf = result.csrf_token;
  logoutInProgress = false;
  logoutTransitionActive = false;
  return result.user;
}

export async function verifySignupEmail(token: string) {
  clearSessionToken();
  const result = await request<Output<'/api/v1/admissions/verify-email', 'post', 201>>(
    '/admissions/verify-email',
    { method: 'POST', body: { token } },
  );
  sessionGeneration += 1;
  csrf = result.csrf_token;
  logoutInProgress = false;
  logoutTransitionActive = false;
  return result;
}

export function listPath(path: string, params: Record<string, string | undefined> = {}) {
  const query = new URLSearchParams({ limit: '20' });
  for (const [key, value] of Object.entries(params)) if (value !== undefined) query.set(key, value);
  return path + '?' + query;
}

export const MAX_COLLECT_PAGES = 50;

export async function collectPages<T>(
  path: string,
  params: Record<string, string>,
  signal: AbortSignal,
  maxPages = MAX_COLLECT_PAGES,
) {
  const items: T[] = [];
  let cursor: string | undefined;
  let pages = 0;
  do {
    if (pages >= maxPages || isSessionLogoutTransitionActive()) break;
    const page: { items: T[]; next_cursor: string | null } = await request(
      listPath(path, { ...params, cursor }),
      { signal },
    );
    pages += 1;
    items.push(...page.items);
    const nextCursor = page.next_cursor ?? undefined;
    if (!nextCursor || nextCursor === cursor || pages >= maxPages) break;
    cursor = nextCursor;
  } while (cursor);
  return items;
}

export function safeHttpsUrl(
  raw: string | null | undefined,
): { href: string; host: string } | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    return { href: parsed.href, host: parsed.host };
  } catch {
    return null;
  }
}

export async function getSubmission(id: string, signal: AbortSignal) {
  try {
    return await request<Submission>('/assignments/' + encodeURIComponent(id) + '/submission', {
      signal,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export type StudentProfile = Output<'/api/v1/students/{id}'>;
const STUDENT_CACHE_TTL_MS = 60_000;
const MAX_STUDENT_CACHE = 200;
const studentCache = new Map<string, { value: StudentProfile; cachedAt: number }>();
const studentInFlight = new Map<
  string,
  {
    promise: Promise<StudentProfile>;
    controller: AbortController;
    callers: number;
    generation: number;
  }
>();
let studentCacheGeneration = 0;

export function clearStudentProfileCache() {
  studentCacheGeneration += 1;
  studentCache.clear();
  for (const entry of studentInFlight.values()) entry.controller.abort();
  studentInFlight.clear();
}

export function cacheStudentProfile(profile: StudentProfile) {
  studentCache.delete(profile.user_id);
  studentCache.set(profile.user_id, { value: profile, cachedAt: Date.now() });
  if (studentCache.size > MAX_STUDENT_CACHE) {
    const oldest = studentCache.keys().next().value;
    if (oldest) studentCache.delete(oldest);
  }
}

function abortError() {
  return new DOMException('Aborted', 'AbortError');
}

export function readStudentProfile(id: string, signal?: AbortSignal): Promise<StudentProfile> {
  if (signal?.aborted) return Promise.reject(abortError());
  const cached = studentCache.get(id);
  if (cached && Date.now() - cached.cachedAt < STUDENT_CACHE_TTL_MS) {
    studentCache.delete(id);
    studentCache.set(id, cached);
    return Promise.resolve(cached.value);
  }
  let entry = studentInFlight.get(id);
  if (!entry) {
    const generation = studentCacheGeneration;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const created = {
      controller,
      callers: 0,
      generation,
      promise: Promise.resolve(undefined as unknown as StudentProfile),
    };
    created.promise = request<StudentProfile>('/students/' + encodeURIComponent(id), {
      signal: controller.signal,
    })
      .then((profile) => {
        if (studentCacheGeneration === generation) cacheStudentProfile(profile);
        return profile;
      })
      .finally(() => {
        clearTimeout(timer);
        if (studentInFlight.get(id) === created) studentInFlight.delete(id);
      });
    entry = created;
    studentInFlight.set(id, entry);
  }
  entry.callers += 1;
  if (!signal) return entry.promise;
  return new Promise<StudentProfile>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      entry.callers = Math.max(0, entry.callers - 1);
      if (entry.callers === 0) {
        entry.controller.abort();
        if (studentInFlight.get(id) === entry) studentInFlight.delete(id);
      }
      reject(abortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    entry.promise.then(
      (profile) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(profile);
      },
      (error) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

export async function mapConcurrent<T, R>(
  items: readonly T[],
  limit: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  if (!items.length) return [];
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      results[index] = await mapper(items[index] as T);
    }
  });
  await Promise.all(workers);
  return results;
}

export type LoadResult<T> =
  { state: 'loading' } | { state: 'ready'; data: T } | { state: 'error'; message: string };

type Result<T> = LoadResult<T>;

export function sessionGateState(
  session: User | null | undefined,
  loaded: LoadResult<User | null>,
):
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; user: User | null } {
  if (session !== undefined) return { state: 'ready', user: session };
  if (loaded.state === 'error') return { state: 'error', message: loaded.message };
  if (loaded.state === 'ready') return { state: 'ready', user: loaded.data };
  return { state: 'loading' };
}

export function useLoad<T>(
  key: string,
  loader: (signal: AbortSignal) => Promise<T>,
  { retainOnReload = false } = {},
) {
  const run = useEffectEvent(loader);
  const [revision, setRevision] = useState(0);
  const [entry, setEntry] = useState<{ key: string; revision: number; result: Result<T> }>();

  useEffect(() => {
    const isSessionKey = key.startsWith('session:');
    if (!isSessionKey && isSessionLogoutTransitionActive()) return;
    const controller = new AbortController();
    void run(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted && (isSessionKey || !isSessionLogoutTransitionActive()))
          setEntry({ key, revision, result: { state: 'ready', data } });
      },
      (error: unknown) => {
        if (!controller.signal.aborted && (isSessionKey || !isSessionLogoutTransitionActive()))
          setEntry({ key, revision, result: { state: 'error', message: errorMessage(error) } });
      },
    );
    return () => controller.abort();
  }, [key, revision]);

  const refreshing = entry?.key !== key || entry.revision !== revision;
  const result: Result<T> =
    entry !== undefined &&
    entry.key === key &&
    (!refreshing || (retainOnReload && entry.result.state === 'ready'))
      ? entry.result
      : { state: 'loading' };
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  return { result, reload, refreshing };
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef(false);
  const attempts = useRef(new Map<string, string>());

  async function send<T>(path: string, options: Options, idempotent = false): Promise<T> {
    if (!idempotent) return request<T>(path, options);
    const fingerprint = JSON.stringify([path, options.body]);
    const key = attempts.current.get(fingerprint) ?? crypto.randomUUID();
    attempts.current.set(fingerprint, key);
    const result = await request<T>(path, { ...options, key });
    attempts.current.delete(fingerprint);
    return result;
  }

  async function sendFormData<T>(
    path: string,
    formData: FormData,
    fingerprint?: string,
  ): Promise<T> {
    if (!fingerprint) return requestFormData<T>(path, formData);
    const keyToken = `form:${path}:${fingerprint}`;
    const key = attempts.current.get(keyToken) ?? crypto.randomUUID();
    attempts.current.set(keyToken, key);
    const result = await requestFormData<T>(path, formData, { key });
    attempts.current.delete(keyToken);
    return result;
  }

  async function run(operation: () => Promise<void>, onError = errorMessage) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError('');
    try {
      await operation();
    } catch (caught) {
      setError(onError(caught));
    } finally {
      setBusy(false);
      active.current = false;
    }
  }

  return { busy, error, run, send, sendFormData, clearError: () => setError('') };
}
