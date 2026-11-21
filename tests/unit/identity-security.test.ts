import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AuthRequest } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { CsrfService } from '../../apps/api/src/modules/identity/application/csrf.service';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import type { SessionService } from '../../apps/api/src/modules/identity/application/session.service';
import { LoginThrottle } from '../../apps/api/src/modules/identity/domain/login-throttle';
import { SessionGuard } from '../../apps/api/src/modules/identity/identity.public';
import { AuthController } from '../../apps/api/src/modules/identity/presentation/auth.controller';
import { AdmissionsController } from '../../apps/api/src/modules/admissions/admissions.controller';
import type { AdmissionsService } from '../../apps/api/src/modules/admissions/admissions.service';
import {
  MemoryThrottleStore,
  Throttle,
} from '../../apps/api/src/shared/authorization/throttle-store';
import {
  hashToken,
  newToken,
  PRELOGIN_COOKIE,
  sameToken,
  SESSION_COOKIE,
  sessionCsrfToken,
} from '../../apps/api/src/modules/identity/domain/session-tokens';
import {
  createUserInput,
  patchUserInput,
} from '../../apps/api/src/modules/identity/presentation/identity.inputs';

class TestClock extends Clock {
  time = Date.parse('2026-10-24T00:00:00Z');
  override now(): Date {
    return new Date(this.time);
  }
}
function request(origin: string, csrf: string, cookie?: string): AuthRequest {
  const headers: Record<string, string> = { origin, 'x-csrf-token': csrf };
  return {
    cookies: cookie ? { [PRELOGIN_COOKIE]: cookie } : {},
    get: (name: string) => headers[name.toLowerCase()],
  } as unknown as AuthRequest;
}
function fixture() {
  const clock = new TestClock();
  const config = new AppConfig({
    APP_ORIGIN: 'https://test.fluentduo.tech',
    DATABASE_URL: 'postgresql://unused',
    CSRF_SECRET: 'unit-fixture-secret-with-at-least-32-chars',
  });
  return { clock, csrf: new CsrfService(config, clock) };
}
const csrfError = (error: unknown) =>
  error instanceof AppError && error.status === 403 && error.code === 'CSRF_FAILED';

test('prelogin CSRF requires signed matching cookie, origin and unexpired token', () => {
  const { csrf, clock } = fixture();
  const issued = csrf.issuePrelogin();
  csrf.verifyPrelogin(request('https://test.fluentduo.tech', issued.token, issued.cookie));
  assert.throws(
    () => csrf.verifyPrelogin(request('https://foreign.example', issued.token, issued.cookie)),
    csrfError,
  );
  assert.throws(
    () => csrf.verifyPrelogin(request('https://test.fluentduo.tech', newToken(), issued.cookie)),
    csrfError,
  );
  assert.throws(
    () =>
      csrf.verifyPrelogin(
        request('https://test.fluentduo.tech', issued.token, `${issued.cookie}0`),
      ),
    csrfError,
  );
  assert.throws(
    () => csrf.verifyPrelogin(request('https://test.fluentduo.tech', issued.token)),
    csrfError,
  );
  clock.time += 10 * 60 * 1000;
  assert.throws(
    () => csrf.verifyPrelogin(request('https://test.fluentduo.tech', issued.token, issued.cookie)),
    csrfError,
  );
});

test('session CSRF is bound to the current session hash and rejects raw hash replay', () => {
  const { csrf } = fixture();
  const token = newToken();
  const digest = hashToken(token);
  csrf.verifySession(request('https://test.fluentduo.tech', token), digest);
  assert.throws(
    () => csrf.verifySession(request('https://test.fluentduo.tech', newToken()), digest),
    csrfError,
  );
  assert.throws(
    () => csrf.verifySession(request('https://test.fluentduo.tech', digest), digest),
    csrfError,
  );
  assert.throws(() => csrf.verifySession(request('null', token), digest), csrfError);
  assert.equal(newToken().length, 64);
  assert.equal(sameToken('a', 'longer'), false);
});

test('login failure throttle reserves pending requests to stop concurrent guessing', async () => {
  const store = new MemoryThrottleStore();
  const throttle = new LoginThrottle(store);
  const keys = ['ip:loopback', 'account:digest'];
  const releases = await Promise.all(Array.from({ length: 5 }, () => throttle.begin(keys, 1000)));
  await assert.rejects(
    () => throttle.begin(keys, 1000),
    (error: unknown) => error instanceof AppError && error.status === 429,
  );
  for (const release of releases) release();
  for (let index = 0; index < 5; index++) {
    const release = await throttle.begin(keys, 1000);
    await throttle.failed(keys, 1000);
    release();
  }
  await assert.rejects(() => throttle.begin(keys, 1000));
  const release = await throttle.begin(keys, 301000);
  release();
});

test('LoginThrottle try/finally release cleans up pending counters on error', async () => {
  const throttle = new LoginThrottle(new MemoryThrottleStore(), 1);
  const keys = ['ip:leak-check'];
  await assert.rejects(async () => {
    const release = await throttle.begin(keys, 1000);
    try {
      throw new Error('simulated failure');
    } finally {
      release();
    }
  }, /simulated failure/);
  const release = await throttle.begin(keys, 1000);
  release();
});

test('API throttle uses a rolling window with an exact expiry boundary', async () => {
  const throttle = new Throttle(new MemoryThrottleStore(), 2, 1000);
  await throttle.record('actor', 100);
  await throttle.record('actor', 200);
  await assert.rejects(() => throttle.check('actor', 1099));
  await throttle.check('actor', 1100);
  await throttle.record('actor', 1100);
  await assert.rejects(() => throttle.check('actor', 1199));
  await throttle.check('actor', 1200);
});

test('user input rejects privilege mass assignment, duplicate roles and weak temporary passwords', () => {
  const value = {
    email: 'Student@example.com',
    display_name: 'Student',
    roles: ['student'],
    temporary_password: 'test-password-012345',
  };
  const accepted = createUserInput.parse(value);
  assert.equal(accepted.email, 'student@example.com');
  assert.equal(
    createUserInput.safeParse({ ...value, roles: ['student', 'student'] }).success,
    false,
  );
  assert.equal(createUserInput.safeParse({ ...value, temporary_password: 'short' }).success, false);
  assert.equal(patchUserInput.safeParse({ version: 1, roles: ['admin'] }).success, false);
  assert.equal(patchUserInput.safeParse({ version: 1 }).success, false);
});

test('password hashes use Argon2id with minimum memory policy and per-password salts', async () => {
  const passwords = new PasswordHasher();
  const first = await passwords.hash('unit-only-password-012345');
  const second = await passwords.hash('unit-only-password-012345');
  assert.match(first, /^\$argon2id\$v=19\$/);
  assert.deepEqual(first.split('$')[3]?.split(',').sort(), ['m=19456', 'p=1', 't=2']);
  assert.notEqual(first, second);
  assert.equal(await passwords.verify(first, 'unit-only-password-012345'), true);
  assert.equal(await passwords.verify(first, 'wrong-password'), false);
  assert.equal(await passwords.verify(undefined, 'unknown-account-password'), false);
});

test('sessionCsrfToken binds deterministically to secret, session id and nonce', () => {
  const secret = 'test-csrf-secret-value-at-least-thirty-two-chars';
  const a = sessionCsrfToken(secret, 'session-1', 'nonce-1');
  const b = sessionCsrfToken(secret, 'session-1', 'nonce-1');
  const c = sessionCsrfToken(secret, 'session-2', 'nonce-1');
  const d = sessionCsrfToken(secret, 'session-1', 'nonce-2');
  assert.match(a, /^[a-f0-9]{64}$/);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual(a, d);
});

test('issuePrelogin reuses a valid prelogin cookie with >=60s remaining and rotates near expiry', () => {
  const { csrf, clock } = fixture();
  const first = csrf.issuePrelogin();
  assert.equal(first.reused, undefined);
  const req = request('https://test.fluentduo.tech', first.token, first.cookie);
  const second = csrf.issuePrelogin(req);
  assert.equal(second.token, first.token);
  assert.equal(second.cookie, first.cookie);
  assert.equal(second.reused, true);
  clock.time = clock.time + 9 * 60 * 1000 + 30 * 1000;
  const rotated = csrf.issuePrelogin(req);
  assert.notEqual(rotated.token, first.token);
  assert.equal(rotated.reused, undefined);
});

const rateLimited = (e: unknown) => e instanceof AppError && e.status === 429;

test('memory throttle store keeps locked-out keys at capacity', async () => {
  const store = new MemoryThrottleStore(2);
  const t = new Throttle(store, 2, 1000);
  await t.record('a', 0);
  await t.record('a', 1); // a locked
  await t.record('b', 2); // b under limit
  await assert.rejects(() => t.record('c', 3), rateLimited); // no eviction
  await assert.rejects(() => t.check('a', 4), rateLimited);
});

test('memory throttle store rejects new keys when capacity is exhausted', async () => {
  const t = new Throttle(new MemoryThrottleStore(2), 1, 1000);
  await t.record('a', 0);
  await t.record('b', 0);
  await assert.rejects(() => t.record('c', 1), rateLimited);
});

test('LoginThrottle enforces configurable limits and clears specific keys after success', async () => {
  const ipThrottle = new LoginThrottle(new MemoryThrottleStore(), 2);
  await ipThrottle.failed(['ip:1'], 1000);
  await ipThrottle.failed(['ip:1'], 1000);
  await assert.rejects(() => ipThrottle.begin(['ip:1'], 1000));
  await ipThrottle.clear(['ip:1']);
  const release = await ipThrottle.begin(['ip:1'], 1000);
  release();
});

test('production without TRUST_PROXY_HOPS throws', () => {
  assert.throws(
    () =>
      new AppConfig({
        NODE_ENV: 'production',
        APP_ORIGIN: 'https://prod.fluentduo.tech',
        DATABASE_URL: 'postgresql://unused',
        CSRF_SECRET: 'unit-fixture-secret-with-at-least-32-chars',
        BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
        BILLING_WEBHOOK_SECRET: 'unit-fixture-webhook-secret-with-at-least-32-chars',
      }),
    /TRUST_PROXY_HOPS must be set explicitly in production/,
  );
});

test('production with TRUST_PROXY_HOPS=0 starts', () => {
  const config = new AppConfig({
    NODE_ENV: 'production',
    APP_ORIGIN: 'https://prod.fluentduo.tech',
    DATABASE_URL: 'postgresql://unused',
    CSRF_SECRET: 'unit-fixture-secret-with-at-least-32-chars',
    BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
    BILLING_WEBHOOK_SECRET: 'unit-fixture-webhook-secret-with-at-least-32-chars',
    TRUST_PROXY_HOPS: '0',
  });
  assert.equal(config.env.TRUST_PROXY_HOPS, 0);
});

test('development defaults TRUST_PROXY_HOPS to 0', () => {
  const config = new AppConfig({
    NODE_ENV: 'development',
    APP_ORIGIN: 'https://dev.fluentduo.tech',
    DATABASE_URL: 'postgresql://unused',
    CSRF_SECRET: 'unit-fixture-secret-with-at-least-32-chars',
  });
  assert.equal(config.env.TRUST_PROXY_HOPS, 0);
});

test('guard rejects with 429 before DB lookup after 60 bad cookies from one IP', async () => {
  const clock = new TestClock();
  let resolveCalls = 0;
  const fakeSessions = {
    resolve: async () => {
      resolveCalls += 1;
      return undefined;
    },
  } as unknown as SessionService;
  const { csrf } = fixture();
  const guard = new SessionGuard(
    { getAllAndOverride: () => false } as unknown as ConstructorParameters<typeof SessionGuard>[0],
    fakeSessions,
    csrf,
    clock,
    new MemoryThrottleStore(),
  );
  const ctx = {
    getHandler: () => () => undefined,
    getClass: () => class DummyController {},
    switchToHttp: () => ({
      getRequest: () =>
        ({
          ip: '203.0.113.55',
          method: 'GET',
          cookies: { session: '0'.repeat(64) },
          get: () => undefined,
        }) as unknown as AuthRequest,
    }),
  } as unknown as Parameters<SessionGuard['canActivate']>[0];
  for (let i = 0; i < 60; i++) {
    await assert.rejects(
      () => guard.canActivate(ctx),
      (err: unknown) =>
        err instanceof AppError && err.status === 401 && err.code === 'UNAUTHENTICATED',
    );
  }
  assert.equal(resolveCalls, 60);
  await assert.rejects(
    () => guard.canActivate(ctx),
    (err: unknown) => err instanceof AppError && err.status === 429 && err.code === 'RATE_LIMITED',
  );
  assert.equal(resolveCalls, 60);
});

function fakeResponse(): Parameters<AdmissionsController['submit']>[2] {
  return {
    setHeader: () => undefined,
    cookie: () => undefined,
    clearCookie: () => undefined,
  } as unknown as Parameters<AdmissionsController['submit']>[2];
}

function sessionCookieRequest(
  origin: string,
  csrfToken: string | undefined,
  cookies: Record<string, string>,
  ip = '203.0.113.77',
): AuthRequest {
  const headers: Record<string, string | undefined> = {
    origin,
    'x-csrf-token': csrfToken,
  };
  return {
    ip,
    cookies,
    get: (name: string) => headers[name.toLowerCase()],
  } as unknown as AuthRequest;
}

test('AdmissionsController.submit rejects wrong origin or malformed CSRF token before resolving sessions', async () => {
  const { clock, csrf } = fixture();
  let resolveCalls = 0;
  const fakeSessions = {
    sessionTokenHash: (req: AuthRequest) => {
      const token = req.cookies?.[SESSION_COOKIE];
      return typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)
        ? hashToken(token)
        : undefined;
    },
    resolve: async () => {
      resolveCalls += 1;
      return undefined;
    },
  } as unknown as SessionService;
  const fakeAdmissions = {
    submit: async () => ({ receipt_code: 'unused', status: 'pending' }),
  } as unknown as AdmissionsService;
  const controller = new AdmissionsController(
    fakeAdmissions,
    csrf,
    fakeSessions,
    clock,
    new MemoryThrottleStore(),
  );
  const res = fakeResponse();
  await assert.rejects(
    () =>
      controller.submit(
        sessionCookieRequest('https://foreign.example', newToken(), {
          [SESSION_COOKIE]: newToken(),
        }),
        {},
        res,
      ),
    csrfError,
  );
  await assert.rejects(
    () =>
      controller.submit(
        sessionCookieRequest('https://test.fluentduo.tech', 'not-64-hex', {
          [SESSION_COOKIE]: newToken(),
        }),
        {},
        res,
      ),
    csrfError,
  );
  await assert.rejects(
    () =>
      controller.submit(
        sessionCookieRequest('https://test.fluentduo.tech', undefined, {
          [SESSION_COOKIE]: newToken(),
        }),
        {},
        res,
      ),
    csrfError,
  );
  await assert.rejects(
    () =>
      controller.submit(
        sessionCookieRequest('https://test.fluentduo.tech', newToken(), {}),
        {},
        res,
      ),
    csrfError,
  );
  assert.equal(resolveCalls, 0);
});

test('AdmissionsController.submit throttles after 60 bad session cookies from one IP', async () => {
  const { clock, csrf } = fixture();
  let resolveCalls = 0;
  const fakeSessions = {
    sessionTokenHash: (req: AuthRequest) => {
      const token = req.cookies?.[SESSION_COOKIE];
      return typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)
        ? hashToken(token)
        : undefined;
    },
    resolve: async () => {
      resolveCalls += 1;
      return undefined;
    },
  } as unknown as SessionService;
  const fakeAdmissions = {
    submit: async () => ({ receipt_code: 'unused', status: 'pending' }),
  } as unknown as AdmissionsService;
  const controller = new AdmissionsController(
    fakeAdmissions,
    csrf,
    fakeSessions,
    clock,
    new MemoryThrottleStore(),
  );
  const req = sessionCookieRequest(
    'https://test.fluentduo.tech',
    newToken(),
    { [SESSION_COOKIE]: newToken() },
    '203.0.113.88',
  );
  const res = fakeResponse();
  for (let i = 0; i < 60; i++) {
    await assert.rejects(() => controller.submit(req, {}, res), csrfError);
  }
  assert.equal(resolveCalls, 60);
  await assert.rejects(
    () => controller.submit(req, {}, res),
    (err: unknown) => err instanceof AppError && err.status === 429 && err.code === 'RATE_LIMITED',
  );
  assert.equal(resolveCalls, 60);
});

test('AuthController.login passes sessionTokenHash without calling sessions.resolve', async () => {
  const { clock, csrf } = fixture();
  const prelogin = csrf.issuePrelogin();
  const prevToken = newToken();
  let resolveCalls = 0;
  let tokenHashCalls = 0;
  let passedHash: string | undefined;
  const fakeSessions = {
    sessionTokenHash: (req: AuthRequest) => {
      tokenHashCalls += 1;
      const token = req.cookies?.[SESSION_COOKIE];
      return typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)
        ? hashToken(token)
        : undefined;
    },
    resolve: async () => {
      resolveCalls += 1;
      return undefined;
    },
    login: async (_email: string, _password: string, _ip: string, previousTokenHash?: string) => {
      passedHash = previousTokenHash;
      return {
        user: {
          id: 'u1',
          email: 'user@example.com',
          display_name: 'User',
          roles: ['student'],
          must_change_password: false,
          status: 'active',
          version: 1,
          created_at: new Date().toISOString(),
        },
        token: newToken(),
        csrf_token: newToken(),
        expires: new Date(clock.now().getTime() + 3600_000),
      };
    },
  } as unknown as SessionService;
  const controller = new AuthController(fakeSessions, csrf, clock, new MemoryThrottleStore());
  const req = sessionCookieRequest('https://test.fluentduo.tech', prelogin.token, {
    [PRELOGIN_COOKIE]: prelogin.cookie,
    [SESSION_COOKIE]: prevToken,
  });
  await controller.login(req, fakeResponse(), {
    email: 'user@example.com',
    password: 'unit-only-password-012345',
  });
  assert.equal(resolveCalls, 0);
  assert.equal(tokenHashCalls, 1);
  assert.equal(passedHash, hashToken(prevToken));
});

test('MemoryThrottleStore enforces atomic hit limit under concurrent bursts', async () => {
  const store = new MemoryThrottleStore();
  const throttle = new Throttle(store, 10, 60_000);
  const results = await Promise.allSettled(
    Array.from({ length: 20 }, () => throttle.hit('burst:mem', 10_000)),
  );
  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 10);
  assert.equal(rejected.length, 10);
  for (const r of rejected) assert.ok(rateLimited(r.reason));
  assert.equal(await store.count('burst:mem', 60_000, 10_000), 10);
});

test('MemoryThrottleStore handles mixed expired/fresh and non-monotonic timestamps during eviction', async () => {
  const dayMs = 24 * 60 * 60 * 1000;
  const store = new MemoryThrottleStore(2);
  const t0 = 10_000;
  // Mixed [expired, fresh] for 'a', and non-monotonic [fresh, expired] for 'b'.
  await store.record('a', t0);
  await store.record('a', t0 + 5_000);
  await store.record('b', t0 + 5_000);
  await store.record('b', t0);
  const checkAt = t0 + dayMs + 1_000;
  await assert.rejects(() => store.record('c', checkAt), rateLimited);
  assert.equal(await store.count('a', dayMs, checkAt), 1);
  assert.equal(await store.count('b', dayMs, checkAt), 1);

  // When 'a' expires completely while 'b' remains fresh, 'c' evicts only 'a'.
  await store.record('b', t0 + 10_000);
  const later = t0 + dayMs + 6_000;
  await store.record('c', later);
  assert.equal(await store.count('a', dayMs, later), 0);
  assert.equal(await store.count('b', dayMs, later), 1);
  assert.equal(await store.count('c', dayMs, later), 1);
});
