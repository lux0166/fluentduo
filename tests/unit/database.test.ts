import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Pool, PoolClient } from 'pg';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { Database } from '../../apps/api/src/shared/database/database';

function makeConfig() {
  return new AppConfig({
    APP_ORIGIN: 'https://db-test.fluentduo.tech',
    DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:5432/unused',
    CSRF_SECRET: 'unit-fixture-secret-with-at-least-32-chars',
  });
}

test('rollback failure rethrows original error and destroys client', async () => {
  const releaseCalls: (boolean | Error | undefined)[] = [];
  const rollbackError = new Error('E2_ROLLBACK_FAILED');
  const workError = new Error('E1_WORK_FAILED');
  const fakeClient = {
    query: async (sql: string) => {
      if (sql === 'ROLLBACK') throw rollbackError;
      return { rows: [], rowCount: 0 };
    },
    release: (err?: boolean | Error) => {
      releaseCalls.push(err);
    },
  } as unknown as PoolClient;
  const fakePool = {
    on: () => fakePool,
    connect: async () => fakeClient,
    end: async () => undefined,
  } as unknown as Pool;
  const db = new Database(makeConfig(), fakePool);
  await assert.rejects(
    () =>
      db.transaction(async () => {
        throw workError;
      }),
    (err: unknown) => err === workError,
  );
  assert.deepEqual(releaseCalls, [true]);
});

test('successful rollback releases normally', async () => {
  const releaseCalls: unknown[][] = [];
  const workError = new Error('E1_WORK_FAILED');
  const fakeClient = {
    query: async () => ({ rows: [], rowCount: 0 }),
    release: (...args: unknown[]) => {
      releaseCalls.push(args);
    },
  } as unknown as PoolClient;
  const fakePool = {
    on: () => fakePool,
    connect: async () => fakeClient,
    end: async () => undefined,
  } as unknown as Pool;
  const db = new Database(makeConfig(), fakePool);
  await assert.rejects(
    () =>
      db.transaction(async () => {
        throw workError;
      }),
    (err: unknown) => err === workError,
  );
  assert.equal(releaseCalls.length, 1);
  assert.equal(releaseCalls[0]?.[0], undefined);
});

test('pool error handler logs error code', () => {
  let listener: ((err: Error & { code?: string }) => void) | undefined;
  const fakePool = {
    on: (event: string, fn: (err: Error & { code?: string }) => void) => {
      if (event === 'error') listener = fn;
      return fakePool;
    },
    end: async () => undefined,
  } as unknown as Pool;
  const errors: unknown[][] = [];
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args);
  };
  try {
    new Database(makeConfig(), fakePool);
    const errWithCode: Error & { code?: string } = new Error('conn reset');
    errWithCode.code = '57P01';
    listener?.(errWithCode);
    listener?.(new Error('no code'));
  } finally {
    console.error = origError;
  }
  assert.equal(errors.length, 2);
  assert.match(String(errors[0]?.[0]), /code=57P01/);
  assert.match(String(errors[1]?.[0]), /code=unknown/);
});
