import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { z } from 'zod';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { generateTotpCode } from '../../apps/api/src/modules/identity/domain/totp';
import { objectBody, testApp } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

async function rawLoginClient(email: string, password: string) {
  const cookies = new Map<string, string>();
  let csrf = '';
  async function req(method: string, path: string, body?: unknown) {
    const headers: Record<string, string> = { Origin: ctx.config.env.APP_ORIGIN };
    if (cookies.size) headers.Cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    if (csrf) headers['X-CSRF-Token'] = csrf;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${ctx.base}${path}`, {
      method,
      headers,
      signal: AbortSignal.timeout(10000),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      if (!pair) continue;
      const at = pair.indexOf('=');
      cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    const text = await response.text();
    return { status: response.status, body: text ? (JSON.parse(text) as unknown) : null };
  }
  const csrfRes = await req('GET', '/api/v1/auth/csrf');
  csrf = z.object({ csrf_token: z.string() }).parse(csrfRes.body).csrf_token;
  const loginRes = await req('POST', '/api/v1/auth/sessions', { email, password });
  if (loginRes.status === 201) {
    csrf = z.object({ csrf_token: z.string() }).parse(loginRes.body).csrf_token;
  }
  return { req, loginRes };
}

test('F18 integration: Admin TOTP 2FA setup, SessionGuard enforcement, challenge, recovery code single-use, and old-cookie revocation', async () => {
  ctx.clock.instant = new Date('2026-10-24T12:00:00.000Z');
  const admin = await ctx.actor('admin');

  // Obtain actor password from a fresh login? Note testApp generates one shared password; let's set a known password on this admin in DB or use ctx.client first!
  const knownPassword = 'StrongAdminPassword-2026!';
  const hash = await new PasswordHasher().hash(knownPassword);
  await ctx.fixtures.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, admin.id]);

  // 1. Old session before enabling 2FA
  const oldSession = await rawLoginClient(admin.email, knownPassword);
  assert.equal(oldSession.loginRes.status, 201);
  const oldDash = await oldSession.req(
    'GET',
    '/api/v1/admin/dashboard?from=2026-10-24&to=2026-10-24',
  );
  assert.equal(oldDash.status, 200);

  // 2. Current session sets up TOTP 2FA
  const activeSession = await rawLoginClient(admin.email, knownPassword);
  assert.equal(activeSession.loginRes.status, 201);
  const setupRes = await activeSession.req('POST', '/api/v1/auth/mfa/setup', {});
  assert.equal(setupRes.status, 201, JSON.stringify(setupRes.body));
  const setup = objectBody(setupRes.body);
  const secret = String(setup.secret);
  const otpauthUri = String(setup.otpauth_uri);
  const recoveryCodes = z.array(z.string()).parse(setup.recovery_codes);
  assert.ok(secret.length >= 16);
  assert.ok(otpauthUri.startsWith('otpauth://totp/'));
  assert.equal(recoveryCodes.length, 8);

  // Bad verification code rejected
  const badEnable = await activeSession.req('POST', '/api/v1/auth/mfa/verify-enable', {
    code: '000000',
  });
  assert.equal(badEnable.status, 422);

  // Valid TOTP code enables 2FA and revokes older sessions
  const code1 = generateTotpCode(secret, ctx.clock.now().getTime());
  const enableRes = await activeSession.req('POST', '/api/v1/auth/mfa/verify-enable', {
    code: code1,
  });
  assert.equal(enableRes.status, 200, JSON.stringify(enableRes.body));

  // Old session cookie from before 2FA was enabled MUST be revoked (cannot bypass 2FA)
  const oldAfterEnable = await oldSession.req(
    'GET',
    '/api/v1/admin/dashboard?from=2026-10-24&to=2026-10-24',
  );
  assert.equal(oldAfterEnable.status, 401);

  // 3. New password login receives mfa_required=true and is blocked on ALL protected endpoints until challenge
  const secondLogin = await rawLoginClient(admin.email, knownPassword);
  assert.equal(secondLogin.loginRes.status, 201);
  const loginBody = objectBody(secondLogin.loginRes.body);
  assert.equal(loginBody.mfa_required, true);
  assert.equal(objectBody(loginBody.user).mfa_verified, false);

  // Allowed endpoints during MFA pending: /auth/me, /auth/csrf, /auth/sessions/current
  const mePending = await secondLogin.req('GET', '/api/v1/auth/me');
  assert.equal(mePending.status, 200);
  assert.equal(objectBody(mePending.body).mfa_verified, false);
  const csrfPending = await secondLogin.req('GET', '/api/v1/auth/csrf');
  assert.equal(csrfPending.status, 200);

  // Blocked endpoints during MFA pending: /admin/dashboard, /auth/password-changes, /auth/mfa/setup, /auth/mfa/disable
  const blockedDash = await secondLogin.req(
    'GET',
    '/api/v1/admin/dashboard?from=2026-10-24&to=2026-10-24',
  );
  assert.equal(blockedDash.status, 403);
  assert.equal(objectBody(blockedDash.body).code, 'MFA_REQUIRED');

  const blockedPwChange = await secondLogin.req('POST', '/api/v1/auth/password-changes', {
    old_password: knownPassword,
    new_password: 'AttemptBypassPassword-2026!',
  });
  assert.equal(blockedPwChange.status, 403);
  assert.equal(objectBody(blockedPwChange.body).code, 'MFA_REQUIRED');

  const blockedSetup = await secondLogin.req('POST', '/api/v1/auth/mfa/setup', {});
  assert.equal(blockedSetup.status, 403);
  assert.equal(objectBody(blockedSetup.body).code, 'MFA_REQUIRED');

  // 4. Verify MFA challenge with TOTP unlocks full session
  const code2 = generateTotpCode(secret, ctx.clock.now().getTime() + 30_000);
  ctx.clock.instant = new Date(ctx.clock.now().getTime() + 30_000);
  const challengeRes = await secondLogin.req('POST', '/api/v1/auth/mfa/challenge', {
    code: code2,
  });
  assert.equal(challengeRes.status, 200, JSON.stringify(challengeRes.body));
  assert.equal(objectBody(challengeRes.body).mfa_verified, true);

  const unlockedDash = await secondLogin.req(
    'GET',
    '/api/v1/admin/dashboard?from=2026-10-24&to=2026-10-24',
  );
  assert.equal(unlockedDash.status, 200);

  // 5. Recovery code works once, fails on reuse
  const thirdLogin = await rawLoginClient(admin.email, knownPassword);
  assert.equal(objectBody(thirdLogin.loginRes.body).mfa_required, true);
  const recoveryChallenge = await thirdLogin.req('POST', '/api/v1/auth/mfa/challenge', {
    code: recoveryCodes[0],
  });
  assert.equal(recoveryChallenge.status, 200);
  const unlockedByRecovery = await thirdLogin.req(
    'GET',
    '/api/v1/admin/dashboard?from=2026-10-24&to=2026-10-24',
  );
  assert.equal(unlockedByRecovery.status, 200);

  // Reusing same recovery code must fail
  const fourthLogin = await rawLoginClient(admin.email, knownPassword);
  const reusedRecovery = await fourthLogin.req('POST', '/api/v1/auth/mfa/challenge', {
    code: recoveryCodes[0],
  });
  assert.equal(reusedRecovery.status, 422);

  // Logout still works while MFA pending
  const logoutPending = await fourthLogin.req('DELETE', '/api/v1/auth/sessions/current');
  assert.equal(logoutPending.status, 204);

  // Disable MFA using valid TOTP
  const disableCode = generateTotpCode(secret, ctx.clock.now().getTime());
  const disableRes = await secondLogin.req('POST', '/api/v1/auth/mfa/disable', {
    code: disableCode,
  });
  assert.equal(disableRes.status, 200);
  assert.equal(objectBody(disableRes.body).enabled, false);

  // Subsequent login has mfa_required=false
  const afterDisableLogin = await rawLoginClient(admin.email, knownPassword);
  assert.equal(afterDisableLogin.loginRes.status, 201);
  assert.equal(objectBody(afterDisableLogin.loginRes.body).mfa_required, false);
});
