import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Actor, AuthRequest } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { MemoryThrottleStore } from '../../apps/api/src/shared/authorization/throttle-store';
import { CsrfService } from '../../apps/api/src/modules/identity/application/csrf.service';
import type { SessionService } from '../../apps/api/src/modules/identity/application/session.service';
import { hashToken } from '../../apps/api/src/modules/identity/domain/session-tokens';
import { SessionGuard } from '../../apps/api/src/modules/identity/identity.public';

class FixedClock extends Clock {
  time = Date.parse('2026-12-01T00:00:00Z');
  override now(): Date {
    return new Date(this.time);
  }
}

function makeGuardFixture(actorId = '00000000-0000-4000-8000-000000000801') {
  const clock = new FixedClock();
  const config = new AppConfig({
    APP_ORIGIN: 'https://test.fluentduo.tech',
    DATABASE_URL: 'postgresql://unused',
    CSRF_SECRET: 'u'.repeat(40),
  });
  const csrf = new CsrfService(config, clock);
  const csrfToken = 'c'.repeat(64);
  const actor: Actor = {
    id: actorId,
    session_id: '00000000-0000-4000-8000-000000000802',
    display_name: 'Teacher Audit',
    email: 'teacher-audit@example.invalid',
    roles: ['teacher'],
    permissions: [],
    must_change_password: false,
    csrf_token_hash: hashToken(csrfToken),
  };
  const fakeSessions = {
    resolve: async () => actor,
  } as unknown as SessionService;

  const guard = new SessionGuard(
    { getAllAndOverride: () => false } as unknown as ConstructorParameters<typeof SessionGuard>[0],
    fakeSessions,
    csrf,
    clock,
    new MemoryThrottleStore(),
  );

  const makeCtx = (method: 'GET' | 'HEAD' | 'OPTIONS' | 'POST' | 'PATCH') => {
    const headers: Record<string, string> = {
      origin: 'https://test.fluentduo.tech',
      'x-csrf-token': csrfToken,
    };
    return {
      getHandler: () => () => undefined,
      getClass: () => class DummyController {},
      switchToHttp: () => ({
        getRequest: () =>
          ({
            ip: '203.0.113.88',
            method,
            cookies: { session: 'a'.repeat(64) },
            get: (name: string) => headers[name.toLowerCase()],
          }) as unknown as AuthRequest,
      }),
    } as unknown as Parameters<SessionGuard['canActivate']>[0];
  };

  return { guard, makeCtx };
}

test('F8.1: SessionGuard allows 360 authenticated GET requests within 60s and rejects the 361st with 429 RATE_LIMITED', async () => {
  const { guard, makeCtx } = makeGuardFixture();
  for (let i = 0; i < 360; i++) {
    assert.equal(await guard.canActivate(makeCtx('GET')), true);
  }
  await assert.rejects(
    () => guard.canActivate(makeCtx('GET')),
    (err: unknown) => err instanceof AppError && err.status === 429 && err.code === 'RATE_LIMITED',
  );
});

test('F8.1: SessionGuard caps authenticated POST mutations at 120/60s independently of exhausted GET read budget', async () => {
  const { guard, makeCtx } = makeGuardFixture();
  for (let i = 0; i < 360; i++) {
    assert.equal(await guard.canActivate(makeCtx('GET')), true);
  }
  await assert.rejects(
    () => guard.canActivate(makeCtx('GET')),
    (err: unknown) => err instanceof AppError && err.status === 429 && err.code === 'RATE_LIMITED',
  );

  for (let i = 0; i < 120; i++) {
    assert.equal(await guard.canActivate(makeCtx('POST')), true);
  }
  await assert.rejects(
    () => guard.canActivate(makeCtx('POST')),
    (err: unknown) => err instanceof AppError && err.status === 429 && err.code === 'RATE_LIMITED',
  );
});
