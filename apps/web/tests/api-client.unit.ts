import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, request } from '../src/api';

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
