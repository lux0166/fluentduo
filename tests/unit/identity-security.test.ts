import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AuthRequest } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { CsrfService } from '../../apps/api/src/modules/identity/application/csrf.service';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { LoginThrottle } from '../../apps/api/src/modules/identity/domain/login-throttle';
import { RequestThrottle } from '../../apps/api/src/modules/identity/domain/request-throttle';
import {
  hashToken,
  newToken,
  PRELOGIN_COOKIE,
  sameToken,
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

test('login failure throttle reserves pending requests to stop concurrent guessing', () => {
  const throttle = new LoginThrottle();
  const keys = ['ip:loopback', 'account:digest'];
  const releases = Array.from({ length: 5 }, () => throttle.begin(keys, 1000));
  assert.throws(
    () => throttle.begin(keys, 1000),
    (error: unknown) => error instanceof AppError && error.status === 429,
  );
  for (const release of releases) release();
  for (let index = 0; index < 5; index++) {
    const release = throttle.begin(keys, 1000);
    throttle.failed(keys, 1000);
    release();
  }
  assert.throws(() => throttle.begin(keys, 1000));
  const release = throttle.begin(keys, 301000);
  release();
});

test('API throttle uses a rolling window with an exact expiry boundary', () => {
  const throttle = new RequestThrottle(2, 1000);
  throttle.record('actor', 100);
  throttle.record('actor', 200);
  assert.throws(() => throttle.check('actor', 1099));
  throttle.check('actor', 1100);
  throttle.record('actor', 1100);
  assert.throws(() => throttle.check('actor', 1199));
  throttle.check('actor', 1200);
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
