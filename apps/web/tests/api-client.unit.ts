import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  ApiError,
  clearSessionToken,
  collectPages,
  getSubmission,
  MAX_COLLECT_PAGES,
  readStudentProfile,
  request,
  safeHttpsUrl,
  sessionGateState,
} from '../src/api';
import type { User } from '../src/api';

test('plan history follows bounded pages and preserves filters and order', async (t) => {
  const signal = new AbortController().signal;
  const urls: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, options: RequestInit) => {
    const url = new URL(input, 'https://test.example.invalid');
    urls.push(url);
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(url.searchParams.get('limit'), '20');
    assert.equal(url.searchParams.get('status'), 'retired');
    return new Response(
      JSON.stringify(
        url.searchParams.has('cursor')
          ? { items: [{ revision: 1 }], next_cursor: null }
          : { items: [{ revision: 2 }], next_cursor: 'signed.cursor' },
      ),
    );
  });
  const rows = await collectPages<{ revision: number }>(
    '/enrollments/example/learning-plans',
    { status: 'retired' },
    signal,
  );
  assert.deepEqual(rows, [{ revision: 2 }, { revision: 1 }]);
  assert.equal(urls.length, 2);
  assert.equal(urls[1]?.searchParams.get('cursor'), 'signed.cursor');
});

test('request honors both caller cancellation and its default timeout', async (t) => {
  const caller = new AbortController();
  const deadline = new AbortController();
  t.mock.method(AbortSignal, 'timeout', (milliseconds: number) => {
    assert.equal(milliseconds, 10_000);
    return deadline.signal;
  });
  t.mock.method(globalThis, 'fetch', async (_input: string, options: RequestInit) => {
    const signal = options.signal;
    assert.ok(signal);
    signal.throwIfAborted();
    return new Promise<Response>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  });

  const cancelled = request('/courses', { signal: caller.signal });
  caller.abort();
  await assert.rejects(cancelled, { name: 'AbortError' });
  const pending = request('/courses', { signal: new AbortController().signal });
  deadline.abort(new DOMException('Request timed out', 'TimeoutError'));
  await assert.rejects(pending, { name: 'TimeoutError' });
});

test('API client preserves nested validation errors while retaining the existing error code and status', async (t) => {
  const errors = [{ path: ['scores', 0, 'score'], code: 'TOO_BIG' }];
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(
        JSON.stringify({
          code: 'VALIDATION_FAILED',
          errors,
        }),
        { status: 422, headers: { 'Content-Type': 'application/problem+json' } },
      ),
  );
  await assert.rejects(request('/assessments'), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'VALIDATION_FAILED');
    assert.equal(error.status, 422);
    assert.deepEqual(Reflect.get(error, 'errors'), errors);
    return true;
  });
});

test('API client accepts existing business problems and non-JSON service failures without field errors', async (t) => {
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(JSON.stringify({ code: 'VERSION_CONFLICT' }), { status: 409 }),
  );
  await assert.rejects(request('/courses'), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'VERSION_CONFLICT');
    assert.deepEqual(Reflect.get(error, 'errors'), []);
    return true;
  });
  fetch.mock.mockImplementation(async () => new Response('Service unavailable', { status: 503 }));
  await assert.rejects(request('/courses'), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'SERVICE_UNAVAILABLE');
    assert.equal(error.status, 503);
    assert.deepEqual(Reflect.get(error, 'errors'), []);
    return true;
  });
});

test('request defaults to an AbortSignal and clears cached CSRF state after password changes', async (t) => {
  clearSessionToken();
  const seenSignals: Array<AbortSignal | null | undefined> = [];
  let csrfCalls = 0;
  t.mock.method(globalThis, 'fetch', async (input: string, options: RequestInit) => {
    seenSignals.push(options.signal);
    const url = new URL(input, 'https://test.example.invalid');
    if (url.pathname === '/api/v1/auth/csrf') {
      csrfCalls += 1;
      return new Response(JSON.stringify({ csrf_token: `csrf-${csrfCalls}` }), { status: 200 });
    }
    if (url.pathname === '/api/v1/auth/password-changes') {
      return new Response(null, { status: 204 });
    }
    return new Response(JSON.stringify({ items: [], next_cursor: null }), { status: 200 });
  });

  await request('/courses');
  assert.ok(seenSignals[0] instanceof AbortSignal);

  await request('/auth/password-changes', {
    method: 'POST',
    body: { old_password: 'old-password-123', new_password: 'new-password-123' },
  });
  await request('/enrollments', { method: 'POST', body: {} });
  assert.equal(csrfCalls, 2);
  clearSessionToken();
});

test('readStudentProfile deduplicates concurrent reads and clears cache on session reset', async (t) => {
  clearSessionToken();
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1;
    await Promise.resolve();
    return new Response(
      JSON.stringify({
        user_id: 'student-1',
        display_name: `Student ${calls}`,
        contact: null,
        target_description: 'B2',
        version: 1,
      }),
      { status: 200 },
    );
  });

  const [first, second] = await Promise.all([
    readStudentProfile('student-1'),
    readStudentProfile('student-1'),
  ]);
  assert.equal(calls, 1);
  assert.equal(first.display_name, 'Student 1');
  assert.equal(second.display_name, 'Student 1');

  const cached = await readStudentProfile('student-1');
  assert.equal(calls, 1);
  assert.equal(cached.display_name, 'Student 1');

  clearSessionToken();
  const refreshed = await readStudentProfile('student-1');
  assert.equal(calls, 2);
  assert.equal(refreshed.display_name, 'Student 2');
  clearSessionToken();
});

test('sessionGateState surfaces bootstrap errors instead of spinning while respecting explicit sessions', () => {
  const user: User = {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'learner@example.invalid',
    display_name: 'Học viên',
    status: 'active',
    roles: ['student'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };

  assert.deepEqual(sessionGateState(undefined, { state: 'error', message: 'Service down' }), {
    state: 'error',
    message: 'Service down',
  });
  assert.deepEqual(sessionGateState(undefined, { state: 'loading' }), { state: 'loading' });
  assert.deepEqual(sessionGateState(undefined, { state: 'ready', data: user }), {
    state: 'ready',
    user,
  });
  assert.deepEqual(sessionGateState(undefined, { state: 'ready', data: null }), {
    state: 'ready',
    user: null,
  });
  assert.deepEqual(sessionGateState(user, { state: 'error', message: 'Ignored' }), {
    state: 'ready',
    user,
  });
  assert.deepEqual(sessionGateState(null, { state: 'loading' }), {
    state: 'ready',
    user: null,
  });
});

test('collectPages caps pagination at maxPages even when fresh next_cursor values continue', async (t) => {
  assert.equal(MAX_COLLECT_PAGES, 50);
  const signal = new AbortController().signal;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1;
    return new Response(
      JSON.stringify({ items: [{ page: calls }], next_cursor: `cursor-${calls}` }),
      { status: 200 },
    );
  });

  const rows = await collectPages<{ page: number }>('/enrollments', {}, signal, 3);
  assert.equal(calls, 3);
  assert.deepEqual(rows, [{ page: 1 }, { page: 2 }, { page: 3 }]);
});

test('collectPages stops cleanly when the server returns a duplicate next_cursor', async (t) => {
  const signal = new AbortController().signal;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1;
    if (calls > 2) throw new Error('Duplicate cursor loop was not stopped');
    return new Response(JSON.stringify({ items: [{ page: calls }], next_cursor: 'same-cursor' }), {
      status: 200,
    });
  });

  const rows = await collectPages<{ page: number }>('/enrollments', {}, signal);
  assert.equal(calls, 2);
  assert.deepEqual(rows, [{ page: 1 }, { page: 2 }]);
});

test('clearSessionToken removes all cursor-stack sessionStorage keys while preserving unrelated keys', () => {
  const backing = new Map<string, string>([
    ['fluentduo:cursor-stack:a', '{"c1":[]}'],
    ['fluentduo:cursor-stack:b', '{"c2":["c1"]}'],
    ['other:key', 'keep-me'],
  ]);
  const sessionStorageMock: Storage = {
    get length() {
      return backing.size;
    },
    clear() {
      backing.clear();
    },
    getItem(key: string) {
      return backing.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(backing.keys())[index] ?? null;
    },
    removeItem(key: string) {
      backing.delete(key);
    },
    setItem(key: string, value: string) {
      backing.set(key, value);
    },
  };
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: { sessionStorage: sessionStorageMock },
  });
  try {
    clearSessionToken();
    assert.equal(backing.has('fluentduo:cursor-stack:a'), false);
    assert.equal(backing.has('fluentduo:cursor-stack:b'), false);
    assert.equal(backing.get('other:key'), 'keep-me');
    assert.equal(backing.size, 1);
  } finally {
    if (originalWindow) {
      Object.defineProperty(globalThis, 'window', originalWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
  }
});

test('every target="_blank" anchor across apps/web/src/**/*.tsx includes rel="noopener noreferrer"', () => {
  const candidate = path.join(process.cwd(), 'apps', 'web', 'src');
  const srcDir = existsSync(candidate) ? candidate : path.join(process.cwd(), 'src');
  function collectTsxFiles(dir: string): string[] {
    const found: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) found.push(...collectTsxFiles(fullPath));
      else if (entry.name.endsWith('.tsx')) found.push(fullPath);
    }
    return found;
  }
  const tsxFiles = collectTsxFiles(srcDir);
  assert.ok(tsxFiles.length > 0, 'Expected .tsx files in web src directory');

  const anchorTagPattern = /<a(?=\s)(?:[^>"'{}]|"[^"]*"|'[^']*'|{(?:[^{}]|{[^{}]*})*})*>/g;
  let blankTargetCount = 0;

  for (const file of tsxFiles) {
    const content = readFileSync(file, 'utf8');
    for (const match of content.matchAll(anchorTagPattern)) {
      const tag = match[0];
      if (!/\btarget\s*=\s*["']_blank["']/.test(tag)) continue;
      blankTargetCount += 1;
      assert.match(
        tag,
        /\brel\s*=\s*["']noopener noreferrer["']/,
        `${path.relative(srcDir, file)} has target="_blank" without rel="noopener noreferrer": ${tag}`,
      );
    }
  }

  assert.ok(
    blankTargetCount >= 5,
    `Expected at least 5 target="_blank" anchors, saw ${blankTargetCount}`,
  );
});

test('SEC-012 & SEC-013: safeHttpsUrl restricts scheme/credentials and API path builders encode dynamic segments', async (t) => {
  assert.deepEqual(safeHttpsUrl('https://meet.google.com/abc-defg-hij'), {
    href: 'https://meet.google.com/abc-defg-hij',
    host: 'meet.google.com',
  });
  for (const bad of [
    '',
    null,
    undefined,
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'http://insecure.example.com/meet',
    'https://user:pass@evil.example.com/phish',
    'not a url',
  ]) {
    assert.equal(safeHttpsUrl(bad), null, `Expected safeHttpsUrl to reject ${String(bad)}`);
  }

  clearSessionToken();
  const requestedPaths: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    requestedPaths.push(input);
    return new Response(
      JSON.stringify({
        user_id: 'u1',
        display_name: 'Student',
        contact: null,
        target_description: 'B2',
        version: 1,
      }),
      { status: 200 },
    );
  });

  await getSubmission('../admin/secret?x=1', new AbortController().signal);
  await readStudentProfile('../other/user#frag');
  assert.equal(requestedPaths[0], '/api/v1/assignments/..%2Fadmin%2Fsecret%3Fx%3D1/submission');
  assert.equal(requestedPaths[1], '/api/v1/students/..%2Fother%2Fuser%23frag');
  clearSessionToken();
});
