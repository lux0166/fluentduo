import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  PostgresThrottleStore,
  Throttle,
} from '../../apps/api/src/shared/authorization/throttle-store';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { Database } from '../../apps/api/src/shared/database/database';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { SessionService } from '../../apps/api/src/modules/identity/application/session.service';
import { hashToken } from '../../apps/api/src/modules/identity/domain/session-tokens';
import { SessionRepository } from '../../apps/api/src/modules/identity/infrastructure/session.repository';
import { UserRepository } from '../../apps/api/src/modules/identity/infrastructure/user.repository';

class FixedClock extends Clock {
  constructor(private readonly instant: Date) {
    super();
  }
  override now(): Date {
    return new Date(this.instant.getTime());
  }
}

const runtimeUrl = process.env.TEST_DATABASE_URL;
const migratorUrl = process.env.TEST_MIGRATOR_DATABASE_URL;
if (
  !runtimeUrl ||
  !migratorUrl ||
  !new URL(runtimeUrl).pathname.endsWith('_test') ||
  !new URL(migratorUrl).pathname.endsWith('_test')
)
  throw new Error('Throttle integration requires dedicated *_test database URLs');

function makeConfig(): AppConfig {
  return new AppConfig({
    ...process.env,
    DATABASE_URL: runtimeUrl,
    APP_ORIGIN: 'https://throttle-test.fluentduo.tech',
    NODE_ENV: 'test',
  });
}

let dbA: Database;
let dbB: Database;
let storeA: PostgresThrottleStore;
let storeB: PostgresThrottleStore;

before(() => {
  const config = makeConfig();
  dbA = new Database(config);
  dbB = new Database(config);
  storeA = new PostgresThrottleStore(dbA);
  storeB = new PostgresThrottleStore(dbB);
});

after(async () => {
  await Promise.all([dbA?.onApplicationShutdown(), dbB?.onApplicationShutdown()]);
});

test('two store instances share counts', async () => {
  const key = `shared-${randomUUID()}`;
  const now = Date.now();
  try {
    await storeA.record(key, now + 1);
    await storeA.record(key, now + 2);
    await storeA.record(key, now + 3);
    await storeB.record(key, now + 4);
    await storeB.record(key, now + 5);
    assert.equal(await storeA.count(key, 60_000, now + 10), 5);
    assert.equal(await storeB.count(key, 60_000, now + 10), 5);
    await storeA.clear(key);
    assert.equal(await storeB.count(key, 60_000, now + 10), 0);
  } finally {
    await storeA.clear(key);
  }
});

test('count respects window boundary', async () => {
  const key = `window-${randomUUID()}`;
  const t0 = Date.now() - 10_000;
  try {
    await storeA.record(key, t0);
    assert.equal(await storeA.count(key, 1000, t0 + 999), 1);
    assert.equal(await storeA.count(key, 1000, t0 + 1000), 0);
  } finally {
    await storeA.clear(key);
  }
});

test('purges expired rows', async () => {
  const oldKey = `purge-old-${randomUUID()}`;
  const keptKey = `purge-kept-${randomUUID()}`;
  const triggerKey = `purge-trigger-${randomUUID()}`;
  const now = Date.now();
  const expiredAt = new Date(now - 25 * 60 * 60 * 1000);
  const keptAt = new Date(now - 23 * 60 * 60 * 1000);
  try {
    await dbA.query(
      'INSERT INTO throttle_hits(key, hit_at) SELECT $1, $2 FROM generate_series(1, 1005)',
      [oldKey, expiredAt],
    );
    await dbA.query('INSERT INTO throttle_hits(key, hit_at) VALUES ($1, $2)', [keptKey, keptAt]);
    await storeA.record(triggerKey, now);
    const afterFirst = (
      await dbA.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM throttle_hits WHERE key = $1',
        [oldKey],
      )
    ).rows[0]?.n;
    assert.ok(afterFirst !== undefined && afterFirst >= 5 && afterFirst < 1005);
    await storeA.record(triggerKey, now + 1);
    const afterSecond = (
      await dbA.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM throttle_hits WHERE key = $1',
        [oldKey],
      )
    ).rows[0]?.n;
    assert.equal(afterSecond, 0);
    const keptCount = (
      await dbA.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM throttle_hits WHERE key = $1',
        [keptKey],
      )
    ).rows[0]?.n;
    assert.equal(keptCount, 1);
  } finally {
    await Promise.all([storeA.clear(oldKey), storeA.clear(keptKey), storeA.clear(triggerKey)]);
  }
});

test('store errors propagate', async () => {
  const tempDb = new Database(makeConfig());
  const tempStore = new PostgresThrottleStore(tempDb);
  await tempDb.onApplicationShutdown();
  await assert.rejects(() => tempStore.count(`err-${randomUUID()}`, 1000, Date.now()));
});

test('login lockout spans services', async () => {
  const config = makeConfig();
  const clock = new FixedClock(new Date('2026-11-18T12:00:00Z'));
  const passwords = new PasswordHasher();
  const serviceA = new SessionService(
    dbA,
    new UserRepository(dbA),
    new SessionRepository(dbA),
    passwords,
    clock,
    config,
    storeA,
  );
  const serviceB = new SessionService(
    dbB,
    new UserRepository(dbB),
    new SessionRepository(dbB),
    passwords,
    clock,
    config,
    storeB,
  );
  const id = randomUUID();
  const email = `throttle-${id}@example.invalid`;
  const ip = `198.51.100.${(id.charCodeAt(0) % 200) + 1}`;
  const pairKey = `login:pair:${ip}:${hashToken(email)}`;
  const ipKey = `login:ip:${ip}`;
  const invalidAuth = (error: unknown) =>
    error instanceof AppError && error.status === 401 && error.code === 'INVALID_CREDENTIALS';
  const rateLimited = (error: unknown) =>
    error instanceof AppError && error.status === 429 && error.code === 'RATE_LIMITED';
  try {
    for (let i = 0; i < 3; i++) {
      await assert.rejects(() => serviceA.login(email, 'wrong-password-1', ip), invalidAuth);
    }
    for (let i = 0; i < 2; i++) {
      await assert.rejects(() => serviceB.login(email, 'wrong-password-2', ip), invalidAuth);
    }
    await assert.rejects(() => serviceA.login(email, 'wrong-password-3', ip), rateLimited);
    await assert.rejects(() => serviceB.login(email, 'wrong-password-4', ip), rateLimited);
  } finally {
    await Promise.all([storeA.clear(pairKey), storeA.clear(ipKey)]);
  }
});

test('concurrent record calls purge expired rows without deadlocks or permission errors', async () => {
  const prefix = randomUUID();
  const oldKey = `h2-old-${prefix}`;
  const triggerKey = `h2-trigger-${prefix}`;
  const now = Date.now();
  const expiredAt = new Date(now - 48 * 60 * 60 * 1000);
  try {
    await dbA.query(
      'INSERT INTO throttle_hits(key, hit_at) SELECT $1, $2 FROM generate_series(1, 2500)',
      [oldKey, expiredAt],
    );
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        (i % 2 === 0 ? storeA : storeB).record(triggerKey, now + i),
      ),
    );
    assert.equal(results.length, 20);
    assert.equal(await storeA.count(triggerKey, 60_000, now + 100), 20);
    for (let i = 0; i < 3; i++) {
      await storeA.record(triggerKey, now + 200 + i);
    }
    const remaining = (
      await dbA.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM throttle_hits WHERE key = $1',
        [oldKey],
      )
    ).rows[0]?.n;
    assert.equal(remaining, 0);
  } finally {
    await Promise.all([storeA.clear(oldKey), storeA.clear(triggerKey)]);
  }
});

test('PostgresThrottleStore.hit enforces atomic limit under concurrent bursts across instances', async () => {
  const key = `m7-burst-${randomUUID()}`;
  const now = Date.now();
  try {
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) =>
        (i % 2 === 0 ? storeA : storeB).hit(key, 10, 60_000, now),
      ),
    );
    const passed = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    assert.equal(passed.length, 10);
    assert.equal(rejected.length, 10);
    for (const r of rejected) {
      assert.ok(
        r.reason instanceof AppError && r.reason.status === 429 && r.reason.code === 'RATE_LIMITED',
      );
    }
    assert.equal(await storeA.count(key, 60_000, now), 10);
  } finally {
    await storeA.clear(key);
  }
});

test('Throttle instances sharing PostgresThrottleStore enforce booking burst limit atomically', async () => {
  const key = `booking:user:${randomUUID()}`;
  const now = Date.now();
  const throttleA = new Throttle(storeA, 10, 60_000);
  const throttleB = new Throttle(storeB, 10, 60_000);
  try {
    const results = await Promise.allSettled(
      Array.from({ length: 14 }, (_, i) => (i % 2 === 0 ? throttleA : throttleB).hit(key, now)),
    );
    const passed = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    assert.equal(passed.length, 10);
    assert.equal(rejected.length, 4);
    for (const r of rejected) {
      assert.ok(
        r.reason instanceof AppError && r.reason.status === 429 && r.reason.code === 'RATE_LIMITED',
      );
    }
    assert.equal(await storeA.count(key, 60_000, now), 10);
  } finally {
    await storeA.clear(key);
  }
});
