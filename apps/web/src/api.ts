import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { paths, components } from '@fluentduo/contracts';
import { errorMessage } from './copy';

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
export type Lesson = Output<'/api/v1/lessons/{id}'>;
export type Slot = Output<'/api/v1/lesson-slots'>[number];
export type Plan = Output<'/api/v1/enrollments/{id}/learning-plans'>['items'][number];
export type Assignment = Output<'/api/v1/assignments/{id}'>;
export type Submission = Output<'/api/v1/assignments/{id}/submission'>;
export type Payment = Output<'/api/v1/payment-records'>['items'][number];
export type Credits = Output<'/api/v1/enrollments/{id}/credit-ledger'>['totals'];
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

export function timeoutSignal() {
  return AbortSignal.timeout(REQUEST_TIMEOUT_MS);
}

let csrf: string | undefined;
let pendingToken: Promise<string> | undefined;

export function clearSessionToken() {
  csrf = undefined;
  pendingToken = undefined;
}

type Options = {
  method?: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: object;
  key?: string;
  signal?: AbortSignal;
};

export async function request<T>(path: string, options: Options = {}): Promise<T> {
  const headers = new Headers({ Accept: 'application/json, application/problem+json' });
  if (options.method) headers.set('X-CSRF-Token', await sessionToken());
  if (options.body) headers.set('Content-Type', 'application/json');
  if (options.key) headers.set('Idempotency-Key', options.key);

  const response = await fetch('/api/v1' + path, {
    headers,
    credentials: 'same-origin',
    ...(options.method && { method: options.method }),
    ...(options.body && { body: JSON.stringify(options.body) }),
    ...(options.signal && { signal: options.signal }),
  });
  if (!response.ok) {
    const problem: Partial<Problem> | null = await response.json().catch(() => null);
    const code =
      problem?.code ?? (response.status >= 500 ? 'SERVICE_UNAVAILABLE' : 'REQUEST_FAILED');
    if (code === 'CSRF_FAILED') clearSessionToken();
    if (code === 'UNAUTHENTICATED' && path !== '/auth/me' && !options.signal?.aborted) {
      clearSessionToken();
      window.dispatchEvent(new Event('fluentduo:expired'));
    }
    throw new ApiError(code, response.status, problem?.errors ?? []);
  }
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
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
  csrf = result.csrf_token;
  return result.user;
}

export function listPath(path: string, params: Record<string, string | undefined> = {}) {
  const query = new URLSearchParams({ limit: '20' });
  for (const [key, value] of Object.entries(params)) if (value !== undefined) query.set(key, value);
  return path + '?' + query;
}

export async function collectPages<T>(
  path: string,
  params: Record<string, string>,
  signal: AbortSignal,
) {
  const items: T[] = [];
  let cursor: string | undefined;
  do {
    const page: { items: T[]; next_cursor: string | null } = await request(
      listPath(path, { ...params, cursor }),
      { signal },
    );
    items.push(...page.items);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return items;
}

export async function getSubmission(id: string, signal: AbortSignal) {
  try {
    return await request<Submission>('/assignments/' + id + '/submission', { signal });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

type Result<T> =
  { state: 'loading' } | { state: 'ready'; data: T } | { state: 'error'; message: string };

export function useLoad<T>(key: string, loader: (signal: AbortSignal) => Promise<T>) {
  const run = useEffectEvent(loader);
  const [revision, setRevision] = useState(0);
  const [entry, setEntry] = useState<{ key: string; revision: number; result: Result<T> }>();

  useEffect(() => {
    const controller = new AbortController();
    void run(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted)
          setEntry({ key, revision, result: { state: 'ready', data } });
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setEntry({ key, revision, result: { state: 'error', message: errorMessage(error) } });
      },
    );
    return () => controller.abort();
  }, [key, revision]);

  const result: Result<T> =
    entry?.key === key && entry.revision === revision ? entry.result : { state: 'loading' };
  return { result, reload: () => setRevision((value) => value + 1) };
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

  return { busy, error, run, send, clearError: () => setError('') };
}
