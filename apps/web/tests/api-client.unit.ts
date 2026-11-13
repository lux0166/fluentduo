import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, collectPages, request } from '../src/api';

test('plan history follows bounded pages and preserves filters, order and cancellation signal', async (t) => {
  const signal = new AbortController().signal;
  const urls: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, options: RequestInit) => {
    const url = new URL(input, 'https://test.example.invalid');
    urls.push(url);
    assert.equal(options.signal, signal);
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
