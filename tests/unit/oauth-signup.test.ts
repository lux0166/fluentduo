import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deriveGoogleDisplayName,
  OAuthService,
} from '../../apps/api/src/modules/identity/application/oauth.service';
import { parse } from '../../apps/api/src/bootstrap/input';
import { oauthCallbackQuery } from '../../apps/api/src/modules/identity/presentation/identity.inputs';
import type { Clock } from '../../apps/api/src/shared/clock/clock';
import type { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database, SqlClient } from '../../apps/api/src/shared/database/database';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import type { SessionService } from '../../apps/api/src/modules/identity/application/session.service';

test('deriveGoogleDisplayName formats profile name or falls back cleanly to email local part', () => {
  assert.equal(
    deriveGoogleDisplayName('  Nguyễn Minh Anh  ', 'minhanh@example.com'),
    'Nguyễn Minh Anh',
  );
  assert.equal(deriveGoogleDisplayName(undefined, 'minh.anh_99@example.com'), 'minh anh 99');
  assert.equal(deriveGoogleDisplayName('   ', 'learner+test@example.com'), 'learner test');
  assert.equal(deriveGoogleDisplayName('A'.repeat(200), 'a@b.com').length, 120);
});

test('OAuthService creates a new student account when intent=signup and keeps 404 for intent=login', async () => {
  const executedQueries: { sql: string; params: readonly unknown[] }[] = [];
  const fakeDb = {
    transaction: async <T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> => {
      const tx = {
        query: async (sql: string, params: readonly unknown[] = []) => {
          executedQueries.push({ sql, params });
          return { rows: [], rowCount: 0 };
        },
      } as unknown as SqlClient;
      return fn(tx);
    },
  } as unknown as Database;

  const fixedNow = new Date('2026-12-03T12:00:00Z');
  const fakeClock = { now: () => fixedNow } as unknown as Clock;
  const fakeConfig = {
    env: {
      APP_ORIGIN: 'https://www.fluentduo.tech',
      CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
      NODE_ENV: 'test',
      GOOGLE_OAUTH_MODE: 'fixture',
      GOOGLE_OAUTH_CLIENT_ID: undefined,
      GOOGLE_OAUTH_CLIENT_SECRET: undefined,
      GOOGLE_OAUTH_REDIRECT_URI: undefined,
    },
  } as unknown as AppConfig;

  let issuedForUserId: string | undefined;
  const fakeSessions = {
    issueSessionForVerifiedUser: async (userId: string) => {
      issuedForUserId = userId;
      return {
        token: 'session-token',
        expires: new Date('2026-12-10T12:00:00Z'),
        user: { id: userId },
        csrf_token: 'csrf',
        mfa_required: false,
      };
    },
  } as unknown as SessionService;

  const fakePasswords = {
    hash: async () => '$argon2id$mockhash',
  } as unknown as PasswordHasher;

  const service = new OAuthService(fakeDb, fakeClock, fakeConfig, fakeSessions, fakePasswords);

  // 1. Default login intent still rejects unregistered email with 404
  const loginStart = service.startGoogle('/student/khoa-hoc', 'login');
  const loginState = new URL(loginStart.authUrl).searchParams.get('state') ?? '';
  const encodedProfile = Buffer.from(
    JSON.stringify({
      sub: 'google-new-sub-1',
      email: 'newlearner@gmail.com',
      email_verified: true,
      name: 'Lan Phương',
    }),
    'utf8',
  ).toString('base64url');

  await assert.rejects(
    () =>
      service.completeGoogleCallback({
        code: `fixture_json:${encodedProfile}`,
        state: loginState,
        stateCookie: loginStart.stateCookieValue,
        ip: '127.0.0.1',
      }),
    (error: unknown) => error instanceof AppError && error.code === 'OAUTH_ACCOUNT_NOT_FOUND',
  );

  // 2. Signup intent creates user + student role + student profile + oauth identity + audit log
  executedQueries.length = 0;
  const signupStart = service.startGoogle('/student/khoa-hoc', 'signup');
  const signupState = new URL(signupStart.authUrl).searchParams.get('state') ?? '';

  const result = await service.completeGoogleCallback({
    code: `fixture_json:${encodedProfile}`,
    state: signupState,
    stateCookie: signupStart.stateCookieValue,
    ip: '127.0.0.1',
  });

  assert.equal(result.redirect_to, '/student/khoa-hoc');
  assert.ok(issuedForUserId);
  assert.ok(
    executedQueries.some(
      (q) => q.sql.includes('INSERT INTO users') && q.params.includes('Lan Phương'),
    ),
  );
  assert.ok(
    executedQueries.some((q) =>
      q.sql.includes("INSERT INTO user_roles(user_id, role) VALUES($1, 'student')"),
    ),
  );
  assert.ok(executedQueries.some((q) => q.sql.includes('INSERT INTO student_profiles(user_id)')));
  assert.ok(executedQueries.some((q) => q.sql.includes('INSERT INTO user_oauth_identities')));
  assert.ok(executedQueries.some((q) => q.params.includes('auth.oauth_google_registered')));
  assert.ok(
    !executedQueries.some((q) => q.sql.includes('INSERT INTO first_conversation_sessions')),
  );

  // 3. Signup intent with FIRST_CONVERSATION_ENABLED creates accepted admission + invites onboarding
  executedQueries.length = 0;
  (
    fakeConfig as unknown as { env: { FIRST_CONVERSATION_ENABLED: boolean } }
  ).env.FIRST_CONVERSATION_ENABLED = true;
  const fcStart = service.startGoogle('/student/bat-dau', 'signup');
  const fcState = new URL(fcStart.authUrl).searchParams.get('state') ?? '';
  const fcResult = await service.completeGoogleCallback({
    code: `fixture_json:${encodedProfile}`,
    state: fcState,
    stateCookie: fcStart.stateCookieValue,
    ip: '127.0.0.1',
  });

  assert.equal(fcResult.redirect_to, '/student/bat-dau');
  assert.ok(
    executedQueries.some(
      (q) =>
        q.sql.includes('INSERT INTO admission_requests') &&
        q.params.includes('newlearner@gmail.com'),
    ),
  );
  assert.ok(executedQueries.some((q) => q.sql.includes('INSERT INTO first_conversation_sessions')));
});

test('oauthCallbackQuery strips extra Google OAuth query params like scope, authuser, and prompt', () => {
  const parsed = parse(oauthCallbackQuery, {
    code: '4/0Abc123',
    state: 'encoded.sig',
    scope: 'email profile openid',
    authuser: '0',
    prompt: 'consent',
    hd: 'example.com',
  });
  assert.deepEqual(parsed, {
    code: '4/0Abc123',
    state: 'encoded.sig',
  });
});
