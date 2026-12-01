import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Pool } from 'pg';
import { createApplication, openApiDocument } from '../../apps/api/src/bootstrap/create-app';
import {
  csrfOutput,
  pageOf,
  sessionOutput,
  userOutput,
} from '../../apps/api/src/bootstrap/output-schemas';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { PostgresThrottleStore } from '../../apps/api/src/shared/authorization/throttle-store';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { Database } from '../../apps/api/src/shared/database/database';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { SessionService } from '../../apps/api/src/modules/identity/application/session.service';
import { hashToken } from '../../apps/api/src/modules/identity/domain/session-tokens';
import { SessionRepository } from '../../apps/api/src/modules/identity/infrastructure/session.repository';
import { UserRepository } from '../../apps/api/src/modules/identity/infrastructure/user.repository';

interface SignedIn {
  cookie: string;
  csrf: string;
  user: Record<string, unknown>;
}
const origin = 'https://identity-test.fluentduo.tech';
const initialPassword = 'integration-fixture-password-012345';
const runtimeUrl = process.env.TEST_DATABASE_URL;
const migratorUrl = process.env.TEST_MIGRATOR_DATABASE_URL;
if (
  !runtimeUrl ||
  !migratorUrl ||
  !new URL(runtimeUrl).pathname.endsWith('_test') ||
  !new URL(migratorUrl).pathname.endsWith('_test')
)
  throw new Error('Identity integration requires dedicated *_test database URLs');
let app: Awaited<ReturnType<typeof createApplication>>;
let fixture: Pool;
let baseUrl: string;
let admin: SignedIn;
const adminId = randomUUID();
const adminEmail = `identity-admin-${adminId}@example.invalid`;

async function object(response: Response): Promise<Record<string, unknown>> {
  const data: unknown = await response.json();
  assert.ok(data && typeof data === 'object' && !Array.isArray(data));
  return data as Record<string, unknown>;
}
function string(value: unknown): string {
  assert.equal(typeof value, 'string');
  return value as string;
}
function cookie(response: Response, name: string): string {
  const value = response.headers.getSetCookie().find((header) => header.startsWith(`${name}=`));
  assert.ok(value, `Expected ${name} cookie`);
  return string(value.split(';')[0]);
}
async function prelogin() {
  const response = await fetch(`${baseUrl}/auth/csrf`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = csrfOutput.parse(await object(response));
  return {
    cookie: cookie(response, 'prelogin_csrf'),
    csrf: body.csrf_token,
  };
}
async function login(
  email: string,
  password = initialPassword,
  previousSessionCookie?: string,
): Promise<SignedIn> {
  const pre = await prelogin();
  const response = await fetch(`${baseUrl}/auth/sessions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: previousSessionCookie ? `${pre.cookie}; ${previousSessionCookie}` : pre.cookie,
      'x-csrf-token': pre.csrf,
    },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(response.status, 201);
  const body = await object(response);
  sessionOutput.parse(body);
  assert.ok(body.user && typeof body.user === 'object' && !Array.isArray(body.user));
  assert.ok(
    response.headers
      .getSetCookie()
      .some(
        (header) =>
          header.startsWith('session=') &&
          header.includes('HttpOnly') &&
          header.includes('Secure') &&
          header.includes('SameSite=Lax'),
      ),
  );
  assert.ok(response.headers.getSetCookie().some((header) => header.startsWith('prelogin_csrf=;')));
  assert.equal(JSON.stringify(body).includes('password_hash'), false);
  assert.equal(JSON.stringify(body).includes('token_hash'), false);
  return {
    cookie: cookie(response, 'session'),
    csrf: string(body.csrf_token),
    user: body.user as Record<string, unknown>,
  };
}
async function call(
  session: SignedIn,
  path: string,
  method = 'GET',
  body?: Record<string, unknown>,
  headers: Record<string, string> = {},
) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      cookie: session.cookie,
      origin,
      'x-csrf-token': session.csrf,
      'content-type': 'application/json',
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
async function refresh(session: SignedIn): Promise<void> {
  const response = await call(session, '/auth/csrf');
  assert.equal(response.status, 200);
  session.csrf = string((await object(response)).csrf_token);
}
async function userVersion(id: string): Promise<number> {
  const result = await fixture.query<{ version: number }>('SELECT version FROM users WHERE id=$1', [
    id,
  ]);
  const row = result.rows[0];
  assert.ok(row);
  return row.version;
}
before(async () => {
  fixture = new Pool({ connectionString: migratorUrl, max: 2 });
  const config = new AppConfig({
    ...process.env,
    DATABASE_URL: runtimeUrl,
    APP_ORIGIN: origin,
    NODE_ENV: 'test',
  });
  app = await createApplication(config);
  await app.listen(0, '127.0.0.1');
  baseUrl = `${await app.getUrl()}/api/v1`;
  const hash = await new PasswordHasher().hash(initialPassword);
  await fixture.query(
    'INSERT INTO users(id,email,password_hash,display_name,must_change_password) VALUES($1,$2,$3,$4,false)',
    [adminId, adminEmail, hash, 'Identity integration admin'],
  );
  await fixture.query("INSERT INTO user_roles(user_id,role) VALUES($1,'admin')", [adminId]);
  admin = await login(adminEmail);
});
after(async () => {
  if (app) await app.close();
  if (fixture) await fixture.end();
});

test('actual HTTP sessions enforce CSRF, versioning, password lifecycle and fresh roles on PostgreSQL', async (t) => {
  let student: SignedIn;
  let studentId: string;
  const email = `identity-student-${randomUUID()}@example.invalid`;
  await t.test(
    'generated OpenAPI has public auth security and typed identity/learning responses',
    async () => {
      const specification = openApiDocument(app);
      assert.deepEqual(specification.paths['/api/v1/auth/csrf']?.get?.security, []);
      assert.deepEqual(specification.paths['/api/v1/auth/sessions']?.post?.security, []);
      const me = specification.paths['/api/v1/auth/me']?.get;
      assert.ok(me?.security?.length);
      assert.ok(me.responses['200'] && 'content' in me.responses['200']);
      const submission = specification.paths['/api/v1/assignments/{id}/submission']?.put;
      assert.ok(submission?.responses['200'] && submission.responses['201']);
      assert.equal(JSON.stringify(specification).includes('password_hash'), false);
      assert.equal(JSON.stringify(specification).includes('token_hash'), false);
      const response = await call(admin, '/users?limit=1');
      assert.equal(response.status, 200);
      pageOf(userOutput).parse(await object(response));
    },
  );
  await t.test('login requires signed prelogin CSRF and rejects an untrusted origin', async () => {
    const noToken = await fetch(`${baseUrl}/auth/sessions`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ email: adminEmail, password: initialPassword }),
    });
    assert.equal(noToken.status, 403);
    assert.equal((await object(noToken)).code, 'CSRF_FAILED');
    const pre = await prelogin();
    const foreign = await fetch(`${baseUrl}/auth/sessions`, {
      method: 'POST',
      headers: {
        origin: 'https://foreign.example',
        cookie: pre.cookie,
        'x-csrf-token': pre.csrf,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ email: adminEmail, password: initialPassword }),
    });
    assert.equal(foreign.status, 403);
    const missingOrigin = await fetch(`${baseUrl}/users`, {
      method: 'POST',
      headers: {
        cookie: admin.cookie,
        'x-csrf-token': admin.csrf,
        'content-type': 'application/json',
      },
      body: '{}',
    });
    assert.equal(missingOrigin.status, 403);
    assert.equal((await object(missingOrigin)).code, 'CSRF_FAILED');
  });
  await t.test('session cookie is opaque and only its digest is persisted', async () => {
    const token = admin.cookie.slice('session='.length);
    assert.match(token, /^[a-f0-9]{64}$/);
    const result = await fixture.query<{ token_hash: string; csrf_token_hash: string }>(
      'SELECT token_hash,csrf_token_hash FROM sessions WHERE token_hash=$1',
      [hashToken(token)],
    );
    assert.equal(result.rows.length, 1);
    assert.notEqual(result.rows[0]?.token_hash, token);
    assert.equal(result.rows[0]?.csrf_token_hash, hashToken(admin.csrf));
  });
  await t.test(
    'login rotates the presented old session and expired sessions cannot authenticate',
    async () => {
      const previous = admin;
      admin = await login(adminEmail, initialPassword, previous.cookie);
      assert.notEqual(previous.cookie, admin.cookie);
      assert.equal((await call(previous, '/auth/me')).status, 401);
      const expiring = await login(adminEmail);
      await fixture.query(
        "UPDATE sessions SET expires_at=created_at+interval '1 microsecond' WHERE token_hash=$1",
        [hashToken(expiring.cookie.slice('session='.length))],
      );
      assert.equal((await call(expiring, '/auth/me')).status, 401);
    },
  );
  await t.test(
    'scoped cursor pagination retains PostgreSQL microseconds without duplicating users',
    async () => {
      const expected: string[] = [];
      const passwordHash = await new PasswordHasher().hash(initialPassword);
      const futureTimestamp = new Date(Date.now() + 100 * 365 * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, -1);
      for (let index = 1; index <= 3; index++) {
        const id = randomUUID();
        expected.unshift(id);
        await fixture.query(
          'INSERT INTO users(id,email,password_hash,display_name,must_change_password,created_at) VALUES($1,$2,$3,$4,false,$5)',
          [
            id,
            `cursor-${id}@example.invalid`,
            passwordHash,
            'Cursor integration fixture',
            `${futureTimestamp}00${index}Z`,
          ],
        );
        await fixture.query("INSERT INTO user_roles(user_id,role) VALUES($1,'student')", [id]);
        await fixture.query('INSERT INTO student_profiles(user_id) VALUES($1)', [id]);
      }
      let next: string | undefined;
      const seen: string[] = [];
      for (let index = 0; index < 3; index++) {
        const response = await call(
          admin,
          `/users?role=student&limit=1${next ? `&cursor=${encodeURIComponent(next)}` : ''}`,
        );
        assert.equal(response.status, 200);
        const page = await object(response);
        assert.ok(Array.isArray(page.items));
        assert.equal(page.items.length, 1);
        const row: unknown = page.items[0];
        assert.ok(row && typeof row === 'object');
        seen.push(string(Reflect.get(row, 'id')));
        if (index < 2) next = string(page.next_cursor);
      }
      assert.deepEqual(seen, expected);
      assert.equal(new Set(seen).size, 3);
      const tampered = await call(
        admin,
        `/users?role=teacher&limit=1&cursor=${encodeURIComponent(string(next))}`,
      );
      assert.equal(tampered.status, 422);
      assert.equal((await object(tampered)).code, 'INVALID_CURSOR');
    },
  );
  await t.test(
    'admin creation atomically writes roles and profiles without exposing credentials',
    async () => {
      const response = await call(admin, '/users', 'POST', {
        email,
        display_name: 'Integration learner',
        roles: ['student', 'teacher'],
        temporary_password: initialPassword,
      });
      assert.equal(response.status, 201);
      const body = await object(response);
      studentId = string(body.id);
      userOutput.parse(body);
      assert.equal(body.must_change_password, true);
      assert.equal(body.password_hash, undefined);
      const profiles = await fixture.query<{ students: number; teachers: number; roles: number }>(
        `SELECT (SELECT count(*)::int FROM student_profiles WHERE user_id=$1) AS students,(SELECT count(*)::int FROM teacher_profiles WHERE user_id=$1) AS teachers,(SELECT count(*)::int FROM user_roles WHERE user_id=$1) AS roles`,
        [studentId],
      );
      assert.deepEqual(profiles.rows[0], { students: 1, teachers: 1, roles: 2 });
      const duplicate = await call(admin, '/users', 'POST', {
        email,
        display_name: 'Duplicate fixture',
        roles: ['student'],
        temporary_password: initialPassword,
      });
      assert.equal(duplicate.status, 409);
      assert.equal((await object(duplicate)).code, 'EMAIL_EXISTS');
      const unsafe = await call(admin, `/users/${studentId}`, 'PATCH', {
        version: 1,
        roles: ['admin'],
      });
      assert.equal(unsafe.status, 422);
      student = await login(email);
      assert.equal((await call(student, '/auth/me')).status, 200);
      const restricted = await call(student, '/users');
      assert.equal(restricted.status, 403);
      assert.equal((await object(restricted)).code, 'PASSWORD_CHANGE_REQUIRED');
    },
  );
  await t.test(
    'password change rotates current session, revokes other sessions and rotates CSRF',
    async () => {
      const other = await login(email);
      const tabTwoCsrf = await call(student, '/auth/csrf');
      assert.equal(tabTwoCsrf.status, 200);
      assert.equal(csrfOutput.parse(await object(tabTwoCsrf)).csrf_token, student.csrf);
      const wrong = await call(student, '/auth/password-changes', 'POST', {
        old_password: 'wrong-fixture-password',
        new_password: 'changed-fixture-password-012345',
      });
      assert.equal(wrong.status, 401);
      const staleSession = { ...student };
      const changed = await call(student, '/auth/password-changes', 'POST', {
        old_password: initialPassword,
        new_password: 'changed-fixture-password-012345',
      });
      assert.equal(changed.status, 204);
      assert.equal((await call(other, '/auth/me')).status, 401);
      assert.equal((await call(staleSession, '/auth/me')).status, 401);
      student.cookie = cookie(changed, 'session');
      assert.equal((await call(student, '/auth/me')).status, 200);
      const staleCsrf = await call(student, '/auth/password-changes', 'POST', {
        old_password: 'changed-fixture-password-012345',
        new_password: 'another-fixture-password-012345',
      });
      assert.equal(staleCsrf.status, 403);
      await refresh(student);
      assert.equal((await call(student, '/users')).status, 403);
      await fixture.query("INSERT INTO user_roles(user_id,role) VALUES($1,'admin')", [studentId]);
      assert.equal((await call(student, '/users')).status, 200);
      await fixture.query("DELETE FROM user_roles WHERE user_id=$1 AND role='admin'", [studentId]);
      assert.equal((await call(student, '/users')).status, 403);
    },
  );
  await t.test('optimistic user edits permit exactly one concurrent update', async () => {
    const version = await userVersion(studentId);
    const responses = await Promise.all(
      ['A', 'B'].map((suffix) =>
        call(admin, `/users/${studentId}`, 'PATCH', { version, display_name: `Learner ${suffix}` }),
      ),
    );
    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409]);
    assert.equal(await userVersion(studentId), version + 1);
  });
  await t.test(
    'admin reset revokes all sessions and requires another password change',
    async () => {
      const response = await call(admin, `/users/${studentId}/password-resets`, 'POST', {
        version: await userVersion(studentId),
        temporary_password: 'reset-fixture-password-012345',
        reason: 'Integration fixture admin reset',
      });
      assert.equal(response.status, 204);
      assert.equal((await call(student, '/auth/me')).status, 401);
      student = await login(email, 'reset-fixture-password-012345');
      const restricted = await call(student, '/users');
      assert.equal((await object(restricted)).code, 'PASSWORD_CHANGE_REQUIRED');
      const audits = await fixture.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM audit_events WHERE action='password_reset' AND entity_id=$1",
        [studentId],
      );
      assert.equal(audits.rows[0]?.count, 1);
    },
  );
  await t.test(
    'blocking revokes active sessions and prevents login with a correct password',
    async () => {
      const response = await call(admin, `/users/${studentId}`, 'PATCH', {
        version: await userVersion(studentId),
        status: 'blocked',
      });
      assert.equal(response.status, 200);
      assert.equal((await call(student, '/auth/me')).status, 401);
      const pre = await prelogin();
      const blocked = await fetch(`${baseUrl}/auth/sessions`, {
        method: 'POST',
        headers: {
          origin,
          cookie: pre.cookie,
          'x-csrf-token': pre.csrf,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ email, password: 'reset-fixture-password-012345' }),
      });
      assert.equal(blocked.status, 401);
      assert.equal((await object(blocked)).code, 'INVALID_CREDENTIALS');
    },
  );
  await t.test('logout revokes the actual session and clears its secure cookie', async () => {
    const response = await call(admin, '/auth/sessions/current', 'DELETE');
    assert.equal(response.status, 204);
    assert.ok(
      response.headers
        .getSetCookie()
        .some(
          (header) =>
            header.startsWith('session=;') &&
            header.includes('Secure') &&
            header.includes('HttpOnly'),
        ),
    );
    assert.equal((await call(admin, '/auth/me')).status, 401);
  });
});

test('changePassword for disabled user rejects without hashing', async () => {
  const config = new AppConfig({
    ...process.env,
    DATABASE_URL: runtimeUrl,
    APP_ORIGIN: origin,
    NODE_ENV: 'test',
  });
  const db = new Database(config);
  const passwords = new PasswordHasher();
  let verifyCalls = 0;
  const origVerify = passwords.verify.bind(passwords);
  passwords.verify = async (hash: string | undefined, password: string) => {
    verifyCalls += 1;
    return origVerify(hash, password);
  };
  const disabledId = randomUUID();
  const disabledEmail = `disabled-pw-${disabledId}@example.invalid`;
  const service = new SessionService(
    db,
    new UserRepository(db),
    new SessionRepository(db),
    passwords,
    new Clock(),
    config,
    new PostgresThrottleStore(db),
  );
  try {
    const hash = await passwords.hash(initialPassword);
    await fixture.query(
      "INSERT INTO users(id,email,password_hash,display_name,status,must_change_password) VALUES($1,$2,$3,'Disabled User','blocked',false)",
      [disabledId, disabledEmail, hash],
    );
    await fixture.query("INSERT INTO user_roles(user_id,role) VALUES($1,'student')", [disabledId]);
    const disabledActor: Actor = {
      id: disabledId,
      email: disabledEmail,
      display_name: 'Disabled User',
      must_change_password: false,
      session_id: randomUUID(),
      csrf_token_hash: '0'.repeat(64),
      csrf_nonce: null,
      roles: ['student'],
      permissions: [],
    };
    await assert.rejects(
      () => service.changePassword(disabledActor, initialPassword, 'next-fixture-password-012345'),
      (error: unknown) =>
        error instanceof AppError && error.status === 401 && error.code === 'UNAUTHENTICATED',
    );
    assert.equal(verifyCalls, 0);
  } finally {
    await fixture.query('DELETE FROM user_roles WHERE user_id=$1', [disabledId]);
    await fixture.query('DELETE FROM users WHERE id=$1', [disabledId]);
    await db.onApplicationShutdown();
  }
});

test('F01 self-service password reset and multi-device session management on PostgreSQL', async () => {
  const localOrigin = 'https://localhost:8443';
  const mailbox = await mkdtemp(join(tmpdir(), 'fluentduo-f01-mail-'));
  class MutableClock extends Clock {
    current = Date.now();
    override now(): Date {
      return new Date(this.current);
    }
  }
  const testClock = new MutableClock();
  const config = new AppConfig({
    ...process.env,
    DATABASE_URL: runtimeUrl,
    APP_ORIGIN: localOrigin,
    APP_HOST: '127.0.0.1',
    NODE_ENV: 'test',
    SIGNUP_EMAIL_TRANSPORT: 'local',
    SIGNUP_EMAIL_LOCAL_DIR: mailbox,
  });
  const f01App = await createApplication(config, testClock);
  await f01App.listen(0, '127.0.0.1');
  const f01Base = `${await f01App.getUrl()}/api/v1`;

  const userId = randomUUID();
  const otherUserId = randomUUID();
  const mustChangeId = randomUUID();
  const userEmail = `f01-user-${userId}@example.invalid`;
  const otherEmail = `f01-other-${otherUserId}@example.invalid`;
  const mustChangeEmail = `f01-mustchange-${mustChangeId}@example.invalid`;
  const blockedId = randomUUID();
  const blockedEmail = `f01-blocked-${blockedId}@example.invalid`;
  const pwHash = await new PasswordHasher().hash(initialPassword);

  async function localPrelogin() {
    const res = await fetch(`${f01Base}/auth/csrf`);
    assert.equal(res.status, 200);
    const body = csrfOutput.parse(await object(res));
    return { cookie: cookie(res, 'prelogin_csrf'), csrf: body.csrf_token };
  }

  async function localLogin(email: string, password: string, userAgent: string): Promise<SignedIn> {
    const pre = await localPrelogin();
    const res = await fetch(`${f01Base}/auth/sessions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: localOrigin,
        cookie: pre.cookie,
        'x-csrf-token': pre.csrf,
        'user-agent': userAgent,
      },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(res.status, 201);
    const body = await object(res);
    return {
      cookie: cookie(res, 'session'),
      csrf: string(body.csrf_token),
      user: body.user as Record<string, unknown>,
    };
  }

  async function localCall(
    session: SignedIn,
    path: string,
    method = 'GET',
    body?: Record<string, unknown>,
  ) {
    return fetch(`${f01Base}${path}`, {
      method,
      headers: {
        cookie: session.cookie,
        origin: localOrigin,
        'x-csrf-token': session.csrf,
        'content-type': 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }

  try {
    await fixture.query(
      "DELETE FROM throttle_hits WHERE key LIKE 'pwreset:%' OR key LIKE 'csrf:%' OR key LIKE 'auth-fail:%' OR key LIKE 'login:%'",
    );
    await fixture.query(
      `INSERT INTO users(id,email,password_hash,display_name,status,must_change_password) VALUES
       ($1,$2,$3,'F01 Active User','active',false),
       ($4,$5,$3,'F01 Other User','active',false),
       ($6,$7,$3,'F01 Blocked User','blocked',false),
       ($8,$9,$3,'F01 MustChange User','active',true)`,
      [
        userId,
        userEmail,
        pwHash,
        otherUserId,
        otherEmail,
        blockedId,
        blockedEmail,
        mustChangeId,
        mustChangeEmail,
      ],
    );
    await fixture.query(
      `INSERT INTO user_roles(user_id,role) VALUES ($1,'student'),($2,'student'),($3,'student'),($4,'student')`,
      [userId, otherUserId, blockedId, mustChangeId],
    );

    // 1. Multi-device session listing and revocation
    const dev1 = await localLogin(
      userEmail,
      initialPassword,
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    );
    const dev2 = await localLogin(
      userEmail,
      initialPassword,
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1',
    );
    const dev3 = await localLogin(
      userEmail,
      initialPassword,
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) Gecko/20100101 Firefox/133.0',
    );
    const otherUserSession = await localLogin(
      otherEmail,
      initialPassword,
      'Mozilla/5.0 (X11; Linux x86_64) Gecko/20100101 Firefox/133.0',
    );

    const listRes = await localCall(dev1, '/auth/sessions');
    assert.equal(listRes.status, 200);
    const listBody = (await object(listRes)) as {
      items: Array<{
        id: string;
        device_label: string | null;
        ip_address: string | null;
        is_current: boolean;
      }>;
    };
    assert.equal(listBody.items.length, 3);
    const currentItem = listBody.items.find((item) => item.is_current);
    assert.ok(currentItem);
    assert.equal(currentItem.device_label, 'Chrome · Windows');
    const otherItems = listBody.items.filter((item) => !item.is_current);
    assert.equal(otherItems.length, 2);
    assert.deepEqual(otherItems.map((i) => i.device_label).sort(), [
      'Firefox · macOS',
      'Safari · iOS',
    ]);

    // Cannot delete another user's session -> 404
    const otherListRes = await localCall(otherUserSession, '/auth/sessions');
    const otherSessionId = ((await object(otherListRes)) as { items: Array<{ id: string }> })
      .items[0]?.id;
    assert.ok(otherSessionId);
    assert.equal((await localCall(dev1, `/auth/sessions/${otherSessionId}`, 'DELETE')).status, 404);

    // Cannot delete current session via :id -> 409
    assert.equal((await localCall(dev1, `/auth/sessions/${currentItem.id}`, 'DELETE')).status, 409);

    // Delete specific other session (Safari · iOS = dev2) -> 204
    const safariItem = otherItems.find((i) => i.device_label === 'Safari · iOS');
    assert.ok(safariItem);
    assert.equal((await localCall(dev1, `/auth/sessions/${safariItem.id}`, 'DELETE')).status, 204);
    assert.equal((await localCall(dev2, '/auth/me')).status, 401);
    assert.equal((await localCall(dev3, '/auth/me')).status, 200);

    // Delete all other sessions -> revokes dev3, keeps dev1
    assert.equal((await localCall(dev1, '/auth/sessions/others', 'DELETE')).status, 204);
    assert.equal((await localCall(dev3, '/auth/me')).status, 401);
    assert.equal((await localCall(dev1, '/auth/me')).status, 200);

    // 2. Blocked user request -> 202 without creating token or email
    const preBlocked = await localPrelogin();
    const blockedReq = await fetch(`${f01Base}/auth/password-resets/request`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: localOrigin,
        cookie: preBlocked.cookie,
        'x-csrf-token': preBlocked.csrf,
      },
      body: JSON.stringify({ email: blockedEmail }),
    });
    assert.equal(blockedReq.status, 202);
    assert.deepEqual(await object(blockedReq), { accepted: true });
    assert.equal((await readdir(mailbox)).length, 0);

    // 3. Active user request -> email with #token=... -> confirm -> revokes dev1, clears must_change_password, new login works
    const preReset = await localPrelogin();
    const reqRes = await fetch(`${f01Base}/auth/password-resets/request`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: localOrigin,
        cookie: preReset.cookie,
        'x-csrf-token': preReset.csrf,
      },
      body: JSON.stringify({ email: userEmail }),
    });
    assert.equal(reqRes.status, 202);
    assert.deepEqual(await object(reqRes), { accepted: true });

    const mailFiles = (await readdir(mailbox)).filter((f) => f.endsWith('.json'));
    assert.equal(mailFiles.length, 1);
    const firstMailFile = mailFiles[0];
    assert.ok(firstMailFile);
    const mailJson = JSON.parse(await readFile(join(mailbox, firstMailFile), 'utf8')) as {
      to: string;
      text: string;
    };
    assert.equal(mailJson.to, userEmail);
    const match = /https:\/\/localhost:8443\/dat-lai-mat-khau#token=([a-f0-9]{64})/.exec(
      mailJson.text,
    );
    assert.ok(match?.[1], 'Reset email must include /dat-lai-mat-khau#token=<64-hex>');
    const resetToken = match[1];

    const newPassword = 'f01-reset-new-password-012345';
    const preConfirm = await localPrelogin();
    const confirmRes = await fetch(`${f01Base}/auth/password-resets/confirm`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: localOrigin,
        cookie: preConfirm.cookie,
        'x-csrf-token': preConfirm.csrf,
      },
      body: JSON.stringify({ token: resetToken, new_password: newPassword }),
    });
    assert.equal(confirmRes.status, 204);

    // Old session revoked, reuse returns 422, new password login works & clears must_change_password
    assert.equal((await localCall(dev1, '/auth/me')).status, 401);
    const reuseRes = await fetch(`${f01Base}/auth/password-resets/confirm`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: localOrigin,
        cookie: preConfirm.cookie,
        'x-csrf-token': preConfirm.csrf,
      },
      body: JSON.stringify({ token: resetToken, new_password: 'another-password-012345' }),
    });
    assert.equal(reuseRes.status, 422);
    assert.equal((await object(reuseRes)).code, 'RESET_TOKEN_INVALID_OR_EXPIRED');

    const freshSession = await localLogin(userEmail, newPassword, 'Chrome/131.0 Windows');
    assert.equal(freshSession.user.must_change_password, false);

    // 4. Expired token -> 422
    const preExp = await localPrelogin();
    assert.equal(
      (
        await fetch(`${f01Base}/auth/password-resets/request`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: localOrigin,
            cookie: preExp.cookie,
            'x-csrf-token': preExp.csrf,
          },
          body: JSON.stringify({ email: userEmail }),
        })
      ).status,
      202,
    );
    const allMailContents = await Promise.all(
      (await readdir(mailbox))
        .filter((f) => f.endsWith('.json'))
        .map(async (f) => ({
          name: f,
          data: JSON.parse(await readFile(join(mailbox, f), 'utf8')) as {
            to: string;
            text: string;
          },
        })),
    );
    const secondUserMail = allMailContents.find(
      (m) => m.data.to === userEmail && !m.data.text.includes(resetToken),
    );
    assert.ok(secondUserMail, 'Expected second reset email for active user');
    const expMatch = /#token=([a-f0-9]{64})/.exec(secondUserMail.data.text);
    assert.ok(expMatch?.[1]);
    testClock.current += 16 * 60 * 1000;
    const preExpConfirm = await localPrelogin();
    const expConfirm = await fetch(`${f01Base}/auth/password-resets/confirm`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: localOrigin,
        cookie: preExpConfirm.cookie,
        'x-csrf-token': preExpConfirm.csrf,
      },
      body: JSON.stringify({ token: expMatch[1], new_password: 'expired-attempt-password-0123' }),
    });
    assert.equal(expConfirm.status, 422);
    assert.equal((await object(expConfirm)).code, 'RESET_TOKEN_INVALID_OR_EXPIRED');

    // 5. Confirm reset clears must_change_password=true
    const preMc = await localPrelogin();
    assert.equal(
      (
        await fetch(`${f01Base}/auth/password-resets/request`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: localOrigin,
            cookie: preMc.cookie,
            'x-csrf-token': preMc.csrf,
          },
          body: JSON.stringify({ email: mustChangeEmail }),
        })
      ).status,
      202,
    );
    const mcAllMails = await Promise.all(
      (await readdir(mailbox))
        .filter((f) => f.endsWith('.json'))
        .map(
          async (f) =>
            JSON.parse(await readFile(join(mailbox, f), 'utf8')) as { to: string; text: string },
        ),
    );
    const mcMail = mcAllMails.find((m) => m.to === mustChangeEmail);
    assert.ok(mcMail, 'Expected reset email for mustChange user');
    const mcToken = /#token=([a-f0-9]{64})/.exec(mcMail.text)?.[1];
    assert.ok(mcToken);
    assert.equal(
      (
        await fetch(`${f01Base}/auth/password-resets/confirm`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: localOrigin,
            cookie: preMc.cookie,
            'x-csrf-token': preMc.csrf,
          },
          body: JSON.stringify({
            token: mcToken,
            new_password: 'mustchange-cleared-password-0123',
          }),
        })
      ).status,
      204,
    );
    const mcLogin = await localLogin(
      mustChangeEmail,
      'mustchange-cleared-password-0123',
      'Chrome/131.0 Windows',
    );
    assert.equal(mcLogin.user.must_change_password, false);
  } finally {
    await f01App.close();
    await fixture.query('DELETE FROM password_reset_tokens WHERE user_id=ANY($1::uuid[])', [
      [userId, otherUserId, blockedId, mustChangeId],
    ]);
    await fixture.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])', [
      [userId, otherUserId, blockedId, mustChangeId],
    ]);
    await fixture.query('DELETE FROM audit_events WHERE actor_id=ANY($1::uuid[])', [
      [userId, otherUserId, blockedId, mustChangeId],
    ]);
    await fixture.query('DELETE FROM user_roles WHERE user_id=ANY($1::uuid[])', [
      [userId, otherUserId, blockedId, mustChangeId],
    ]);
    await fixture.query('DELETE FROM email_outbox WHERE to_email=ANY($1::text[])', [
      [userEmail, otherEmail, blockedEmail, mustChangeEmail],
    ]);
    await fixture.query(
      "DELETE FROM throttle_hits WHERE key LIKE 'pwreset:%' OR key LIKE 'csrf:%' OR key LIKE 'auth-fail:%' OR key LIKE 'login:%'",
    );
    await fixture.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [
      [userId, otherUserId, blockedId, mustChangeId],
    ]);
    await rm(mailbox, { recursive: true, force: true });
  }
});
