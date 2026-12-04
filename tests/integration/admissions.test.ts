import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Pool } from 'pg';
import { createApplication } from '../../apps/api/src/bootstrap/create-app';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { hashToken } from '../../apps/api/src/modules/identity/domain/session-tokens';

const database = process.env.TEST_DATABASE_URL;
const migrator = process.env.TEST_MIGRATOR_DATABASE_URL;
if (
  !database ||
  !migrator ||
  !new URL(database).pathname.endsWith('_test') ||
  !new URL(migrator).pathname.endsWith('_test')
)
  throw new Error('Admissions integration requires explicitly provisioned *_test databases');
const origin = 'https://localhost:8443';
const password = 'Admissions-test-password-012345';
let app: Awaited<ReturnType<typeof createApplication>>;
let sql: Pool;
let base: string;
let admin: Record<string, string>;
let mailbox: string;
const suffix = randomUUID();
const tutor = {
  kind: 'tutor',
  display_name: 'Tutor integration',
  email: `tutor-${suffix}@example.invalid`,
  motivation: 'Practical conversation',
  availability: 'Tuesday evening',
  consent: true,
  specialties: 'Conversation',
  experience_years: 2,
};

async function token() {
  const response = await fetch(base + '/auth/csrf');
  const body = (await response.json()) as { csrf_token: string };
  const cookie = response.headers
    .getSetCookie()
    .find((value) => value.startsWith('prelogin_csrf='))
    ?.split(';')[0];
  assert.ok(cookie);
  return { 'content-type': 'application/json', origin, cookie, 'x-csrf-token': body.csrf_token };
}
async function send(path: string, headers: Record<string, string>, data: unknown) {
  return fetch(base + path, { method: 'POST', headers, body: JSON.stringify(data) });
}
async function submit(data: Record<string, unknown> = tutor) {
  const response = await send(
    '/admissions',
    { ...(await token()), 'idempotency-key': randomUUID() },
    data,
  );
  assert.equal(response.status, 201);
  return ((await response.json()) as { receipt_code: string }).receipt_code;
}
test('a student activates their own account with the emailed link and their chosen password', async (t) => {
  t.after(clearTestThrottles);
  const email = `self-password-${suffix}@example.invalid`;
  const chosenPassword = 'Learner-' + randomUUID();
  const application = {
    kind: 'student',
    display_name: 'Learner chosen password',
    email,
    motivation: 'Luyện nói trong công việc.',
    availability: 'Tối thứ Ba',
    consent: true,
    password: chosenPassword,
  };
  const headers = { ...(await token()), 'idempotency-key': randomUUID() };
  const lookup = '/admissions/email-check';
  assert.equal((await send(lookup, {}, { email })).status, 403);
  assert.equal((await send(lookup, await token(), { email })).status, 204);
  const submitted = await send('/admissions', headers, application);
  assert.equal(submitted.status, 201);
  const receipt = (await submitted.json()) as { receipt_code: string; status: string };
  assert.deepEqual(Object.keys(receipt).sort(), ['receipt_code', 'status']);
  const decision = '/admissions/' + receipt.receipt_code + '/decisions';
  const saved = (
    await sql.query<{ applicant_password_hash: string; email_verification_expires_at: Date }>(
      'SELECT applicant_password_hash, email_verification_expires_at FROM admission_requests WHERE id=$1',
      [receipt.receipt_code],
    )
  ).rows[0];
  assert.ok(saved);
  assert.ok(saved.applicant_password_hash.startsWith('$argon2id$'));
  assert.equal(
    await new PasswordHasher().verify(saved.applicant_password_hash, chosenPassword),
    true,
  );
  assert.equal(
    (await send('/admissions', headers, { ...application, password: 'Changed-' + randomUUID() }))
      .status,
    409,
  );
  assert.deepEqual(await (await send('/admissions', headers, application)).json(), receipt);
  const listed = await fetch(base + '/admissions?q=' + encodeURIComponent(email), {
    headers: admin,
  });
  assert.equal(listed.status, 200);
  const listedBody = (await listed.json()) as { items: Array<Record<string, unknown>> };
  assert.deepEqual(listedBody.items, []);
  assert.equal(
    (await send('/auth/sessions', await token(), { email, password: chosenPassword })).status,
    401,
  );
  assert.equal(
    (
      await send(decision, admin, {
        status: 'accepted',
        version: 1,
        note: 'Attempted staff override',
        email_verified: true,
      })
    ).status,
    409,
  );
  const mail = JSON.parse(
    await readFile(join(mailbox, receipt.receipt_code + '.json'), 'utf8'),
  ) as { to: string; link: string; html: string; text: string };
  assert.equal(mail.to, email);
  assert.ok(!JSON.stringify(mail).includes(chosenPassword));
  assert.ok(mail.html.includes(`href="${mail.link}"`));
  assert.match(mail.html, />Xác minh email[^<]*<\/a>/);
  assert.match(mail.html, /1 giờ/);
  assert.ok(mail.text.includes(mail.link));
  const link = new URL(mail.link);
  assert.equal(link.origin, origin);
  assert.equal(link.pathname, '/xac-minh-email');
  assert.equal(link.search, '');
  const code = new URLSearchParams(link.hash.slice(1)).get('token');
  assert.ok(code);
  const verification = '/admissions/verify-email';
  const data = { token: code };
  const wrongToken = `${receipt.receipt_code}.${'0'.repeat(64)}`;
  const invalidCheck = await send(verification, await token(), { token: wrongToken });
  assert.equal(invalidCheck.status, 422);
  assert.equal(
    ((await invalidCheck.json()) as { code: string }).code,
    'SIGNUP_VERIFICATION_INVALID',
  );
  t.mock.method(
    app.get(Clock),
    'now',
    () => new Date(saved.email_verification_expires_at.getTime() + 1),
  );
  const expired = await send(verification, await token(), data);
  assert.equal(expired.status, 422);
  assert.equal(((await expired.json()) as { code: string }).code, 'SIGNUP_VERIFICATION_EXPIRED');
  const resend = '/admissions/verification-emails';
  assert.equal((await send(resend, await token(), { email, password })).status, 204);
  const mailboxFile = join(mailbox, receipt.receipt_code + '.json');
  assert.deepEqual(JSON.parse(await readFile(mailboxFile, 'utf8')), mail);
  assert.equal(
    (await send(resend, await token(), { email, password: chosenPassword })).status,
    204,
  );
  const resent = JSON.parse(await readFile(mailboxFile, 'utf8')) as { link: string };
  const refreshedToken = new URLSearchParams(new URL(resent.link).hash.slice(1)).get('token');
  assert.ok(refreshedToken);
  assert.notEqual(refreshedToken, code);
  const activation = { token: refreshedToken };
  assert.equal((await send(verification, await token(), data)).status, 422);
  const verifiers = await Promise.all([token(), token()]);
  const responses = await Promise.all(
    verifiers.map((headers) => send(verification, headers, activation)),
  );
  assert.deepEqual(responses.map((response) => response.status).sort(), [201, 422]);
  const verifiedResponse = responses.find((response) => response.status === 201);
  assert.ok(verifiedResponse);
  const verifiedBody = (await verifiedResponse.json()) as {
    email: string;
    user: { email: string; roles: string[]; must_change_password: boolean };
    csrf_token: string;
  };
  assert.equal(verifiedBody.email, email);
  assert.equal(verifiedBody.user.email, email);
  assert.deepEqual(verifiedBody.user.roles, ['student']);
  assert.equal(verifiedBody.user.must_change_password, false);
  assert.match(verifiedBody.csrf_token, /^[a-f0-9]{64}$/);
  const verifyCookie = verifiedResponse.headers
    .getSetCookie()
    .find((value) => value.startsWith('session='))
    ?.split(';')[0];
  assert.ok(verifyCookie);
  const verifiedMe = await fetch(base + '/auth/me', { headers: { cookie: verifyCookie } });
  assert.equal(verifiedMe.status, 200);
  assert.equal(
    ((await verifiedMe.json()) as { must_change_password: boolean }).must_change_password,
    false,
  );
  const rows = await sql.query(
    'SELECT applicant_password_hash FROM admission_requests WHERE id=$1',
    [receipt.receipt_code],
  );
  assert.equal(rows.rows[0]?.applicant_password_hash, null);
  const login = await send('/auth/sessions', await token(), { email, password: chosenPassword });
  assert.equal(login.status, 201);
  const cookie = login.headers
    .getSetCookie()
    .find((value) => value.startsWith('session='))
    ?.split(';')[0];
  assert.ok(cookie);
  const active = await fetch(base + '/auth/me', { headers: { cookie } });
  assert.equal(active.status, 200);
  assert.equal(
    ((await active.json()) as { must_change_password: boolean }).must_change_password,
    false,
  );
  const firstConversation = await fetch(base + '/student/first-conversation', {
    headers: { cookie },
  });
  assert.equal(firstConversation.status, 200);
  assert.equal(
    ((await firstConversation.json()) as { offer_pending?: boolean }).offer_pending,
    true,
  );
  const check = await send(lookup, await token(), { email: email.toUpperCase() });
  assert.equal(check.status, 409);
  assert.equal(check.headers.get('cache-control'), 'no-store');
  assert.equal(((await check.json()) as { code: string }).code, 'EMAIL_EXISTS');
  const duplicate = await send(
    '/admissions',
    { ...(await token()), 'idempotency-key': randomUUID() },
    { ...application, email: email.toUpperCase() },
  );
  assert.equal(duplicate.status, 409);
  assert.equal(((await duplicate.json()) as { code: string }).code, 'EMAIL_EXISTS');
  const admissions = await sql.query('SELECT id FROM admission_requests WHERE email=$1', [email]);
  assert.deepEqual(admissions.rows, [{ id: receipt.receipt_code }]);
});
async function clearTestThrottles() {
  await sql?.query(
    "DELETE FROM throttle_hits WHERE key LIKE 'admissions:%' OR key LIKE 'auth-fail:%' OR key LIKE 'csrf:%' OR key LIKE 'login:%'",
  );
}
before(async () => {
  mailbox = await mkdtemp(join(tmpdir(), 'fluentduo-admissions-'));
  sql = new Pool({ connectionString: migrator });
  await clearTestThrottles();
  const id = randomUUID();
  const email = `admin-${suffix}@example.invalid`;
  await sql.query(
    'INSERT INTO users(id,email,display_name,password_hash,must_change_password) VALUES($1,$2,$3,$4,FALSE)',
    [id, email, 'Admissions administrator', await new PasswordHasher().hash(password)],
  );
  await sql.query("INSERT INTO user_roles(user_id,role) VALUES($1,'admin')", [id]);
  app = await createApplication(
    new AppConfig({
      ...process.env,
      DATABASE_URL: database,
      APP_ORIGIN: origin,
      FIRST_CONVERSATION_ENABLED: 'true',
      SIGNUP_EMAIL_TRANSPORT: 'local',
      SIGNUP_EMAIL_LOCAL_DIR: mailbox,
    }),
  );
  await app.listen(0, '127.0.0.1');
  base = (await app.getUrl()) + '/api/v1';
  const login = await send('/auth/sessions', await token(), { email, password });
  assert.equal(login.status, 201);
  const session = (await login.json()) as { csrf_token: string };
  const cookie = login.headers
    .getSetCookie()
    .find((value) => value.startsWith('session='))
    ?.split(';')[0];
  assert.ok(cookie);
  admin = {
    'content-type': 'application/json',
    origin,
    cookie,
    'x-csrf-token': session.csrf_token,
  };
});
after(async () => {
  await app?.close();
  await clearTestThrottles();
  await sql?.end();
  if (mailbox) await rm(mailbox, { recursive: true });
});

test('public admission checks CSRF, validates input and never exposes application lists', async () => {
  assert.equal(
    (await send('/admissions', { 'content-type': 'application/json' }, tutor)).status,
    403,
  );
  assert.equal((await fetch(base + '/admissions')).status, 401);
  const headers = { ...(await token()), 'idempotency-key': randomUUID() };
  assert.equal((await send('/admissions', headers, { ...tutor, roles: ['teacher'] })).status, 422);
  assert.equal(
    (await send('/admissions', { ...headers, origin: 'https://other.example.invalid' }, tutor))
      .status,
    403,
  );
});
test('concurrent public retries produce one receipt and reject altered payloads under the same key', async () => {
  const headers = { ...(await token()), 'idempotency-key': randomUUID() };
  const responses = await Promise.all([
    send('/admissions', headers, tutor),
    send('/admissions', headers, tutor),
  ]);
  for (const response of responses) assert.equal(response.status, 201);
  const bodies = (await Promise.all(responses.map((response) => response.json()))) as Array<{
    receipt_code: string;
  }>;
  assert.equal(bodies[0]?.receipt_code, bodies[1]?.receipt_code);
  assert.deepEqual(Object.keys(bodies[0] ?? {}).sort(), ['receipt_code', 'status']);
  assert.equal(
    (await send('/admissions', headers, { ...tutor, display_name: 'Changed' })).status,
    409,
  );
  const count = await sql.query<{ n: number }>(
    'SELECT COUNT(*)::int AS n FROM admission_requests WHERE request_key=$1',
    [headers['idempotency-key']],
  );
  assert.equal(count.rows[0]?.n, 1);
});
test('tutor approval creates exactly one teacher account, profile and audit while forcing password change', async () => {
  const id = await submit({ ...tutor, email: `approved-${suffix}@example.invalid` });
  const decision = {
    status: 'accepted',
    version: 1,
    note: 'Verified qualifications',
    temporary_password: password,
  };
  const responses = await Promise.all([
    send(`/admissions/${id}/decisions`, admin, decision),
    send(`/admissions/${id}/decisions`, admin, decision),
  ]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409]);
  const record = (
    await sql.query<{ user_id: string; version: number }>(
      'SELECT user_id,version FROM admission_requests WHERE id=$1',
      [id],
    )
  ).rows[0];
  assert.ok(record?.user_id);
  assert.equal(record.version, 2);
  const user = (
    await sql.query<{ must_change_password: boolean }>(
      'SELECT must_change_password FROM users WHERE id=$1',
      [record.user_id],
    )
  ).rows[0];
  assert.equal(user?.must_change_password, true);
  assert.deepEqual(
    (
      await sql.query<{ role: string }>('SELECT role FROM user_roles WHERE user_id=$1', [
        record.user_id,
      ])
    ).rows.map((row) => row.role),
    ['teacher'],
  );
  assert.equal(
    (await sql.query('SELECT 1 FROM teacher_profiles WHERE user_id=$1', [record.user_id])).rowCount,
    1,
  );
  assert.equal(
    (
      await sql.query(
        "SELECT 1 FROM audit_events WHERE entity_id=$1 AND action='admission_reviewed'",
        [id],
      )
    ).rowCount,
    1,
  );
  // Remove the password-flow restriction in this fixture to exercise role authorization itself.
  await sql.query('UPDATE users SET must_change_password=FALSE WHERE id=$1', [record.user_id]);
  const login = await send('/auth/sessions', await token(), {
    email: `approved-${suffix}@example.invalid`,
    password,
  });
  assert.equal(login.status, 201);
  const sessionCookie = login.headers
    .getSetCookie()
    .find((value) => value.startsWith('session='))
    ?.split(';')[0];
  assert.ok(sessionCookie);
  const forbidden = await fetch(base + '/admissions', { headers: { cookie: sessionCookie } });
  assert.equal(forbidden.status, 403);
  assert.equal(((await forbidden.json()) as { code: string }).code, 'FORBIDDEN');
});
test('existing-email approval rolls back, and rejected applications cannot grant a role later', async () => {
  const id = await submit({ ...tutor, email: `approved-${suffix}@example.invalid` });
  const result = await send(`/admissions/${id}/decisions`, admin, {
    status: 'accepted',
    version: 1,
    note: 'Duplicate email',
    temporary_password: password,
  });
  assert.equal(result.status, 409);
  assert.equal(((await result.json()) as { code: string }).code, 'EMAIL_EXISTS');
  const record = (
    await sql.query<{ status: string; version: number; user_id: string | null }>(
      'SELECT status,version,user_id FROM admission_requests WHERE id=$1',
      [id],
    )
  ).rows[0];
  assert.deepEqual(record, { status: 'pending', version: 1, user_id: null });
  assert.equal(
    (
      await send(`/admissions/${id}/decisions`, admin, {
        status: 'needs_information',
        version: 1,
        note: 'Verify the existing account',
      })
    ).status,
    201,
  );
  assert.equal(
    (
      await send(`/admissions/${id}/decisions`, admin, {
        status: 'rejected',
        version: 2,
        note: 'Existing account retained',
      })
    ).status,
    201,
  );
  assert.equal(
    (
      await send(`/admissions/${id}/decisions`, admin, {
        status: 'accepted',
        version: 3,
        note: 'Closed',
        temporary_password: password,
      })
    ).status,
    409,
  );
});

test('login revokes active previous session by token hash and tolerates fake session cookies on bad/locked logins', async () => {
  const userId = randomUUID();
  const userEmail = `session-rev-${suffix}@example.invalid`;
  await sql.query(
    'INSERT INTO users(id,email,display_name,password_hash,must_change_password) VALUES($1,$2,$3,$4,FALSE)',
    [userId, userEmail, 'Session test user', await new PasswordHasher().hash(password)],
  );
  await sql.query("INSERT INTO user_roles(user_id,role) VALUES($1,'student')", [userId]);
  try {
    const firstHeaders = await token();
    const firstLogin = await send('/auth/sessions', firstHeaders, { email: userEmail, password });
    assert.equal(firstLogin.status, 201);
    const firstCookie = firstLogin.headers
      .getSetCookie()
      .find((value) => value.startsWith('session='))
      ?.split(';')[0];
    assert.ok(firstCookie);
    const firstToken = firstCookie.slice('session='.length);
    assert.equal(
      (await fetch(base + '/auth/me', { headers: { cookie: firstCookie } })).status,
      200,
    );

    const secondHeaders = await token();
    const secondLogin = await send(
      '/auth/sessions',
      { ...secondHeaders, cookie: `${secondHeaders.cookie}; ${firstCookie}` },
      { email: userEmail, password },
    );
    assert.equal(secondLogin.status, 201);
    const secondCookie = secondLogin.headers
      .getSetCookie()
      .find((value) => value.startsWith('session='))
      ?.split(';')[0];
    assert.ok(secondCookie);
    assert.equal(
      (await fetch(base + '/auth/me', { headers: { cookie: firstCookie } })).status,
      401,
    );
    assert.equal(
      (await fetch(base + '/auth/me', { headers: { cookie: secondCookie } })).status,
      200,
    );
    const revokedRow = (
      await sql.query<{ revoked_at: Date | null }>(
        'SELECT revoked_at FROM sessions WHERE token_hash=$1',
        [hashToken(firstToken)],
      )
    ).rows[0];
    assert.ok(revokedRow?.revoked_at !== null && revokedRow?.revoked_at !== undefined);

    const fakeCookie = `session=${'f'.repeat(64)}`;
    for (let i = 0; i < 5; i++) {
      const badHeaders = await token();
      const badRes = await send(
        '/auth/sessions',
        { ...badHeaders, cookie: `${badHeaders.cookie}; ${fakeCookie}` },
        { email: userEmail, password: 'wrong-password-012345' },
      );
      assert.equal(badRes.status, 401);
    }
    const lockedHeaders = await token();
    const lockedRes = await send(
      '/auth/sessions',
      { ...lockedHeaders, cookie: `${lockedHeaders.cookie}; ${fakeCookie}` },
      { email: userEmail, password: 'wrong-password-012345' },
    );
    assert.equal(lockedRes.status, 429);
  } finally {
    await sql.query("DELETE FROM throttle_hits WHERE key LIKE 'login:%'");
    await sql.query('DELETE FROM sessions WHERE user_id=$1', [userId]);
    await sql.query('DELETE FROM user_roles WHERE user_id=$1', [userId]);
    await sql.query('DELETE FROM users WHERE id=$1', [userId]);
  }
});

test('AdmissionsService.decide skips password hashing for missing, stale-version and closed admissions', async () => {
  const hasher = app.get(PasswordHasher);
  const origHash = hasher.hash.bind(hasher);
  let hashCalls = 0;
  hasher.hash = async (value: string) => {
    hashCalls += 1;
    return origHash(value);
  };
  try {
    const missing = await send(`/admissions/${randomUUID()}/decisions`, admin, {
      status: 'accepted',
      version: 1,
      note: 'Missing request',
      temporary_password: password,
    });
    assert.equal(missing.status, 404);
    assert.equal(hashCalls, 0);

    const pendingId = await submit({ ...tutor, email: `l5-stale-${suffix}@example.invalid` });
    const stale = await send(`/admissions/${pendingId}/decisions`, admin, {
      status: 'accepted',
      version: 2,
      note: 'Stale version',
      temporary_password: password,
    });
    assert.equal(stale.status, 409);
    assert.equal(hashCalls, 0);

    const rejectRes = await send(`/admissions/${pendingId}/decisions`, admin, {
      status: 'rejected',
      version: 1,
      note: 'Rejected first',
    });
    assert.equal(rejectRes.status, 201);
    assert.equal(hashCalls, 0);

    const closed = await send(`/admissions/${pendingId}/decisions`, admin, {
      status: 'accepted',
      version: 2,
      note: 'Already closed',
      temporary_password: password,
    });
    assert.equal(closed.status, 409);
    assert.equal(((await closed.json()) as { code: string }).code, 'ADMISSION_CLOSED');
    assert.equal(hashCalls, 0);

    const acceptId = await submit({ ...tutor, email: `l5-accept-${suffix}@example.invalid` });
    const accepted = await send(`/admissions/${acceptId}/decisions`, admin, {
      status: 'accepted',
      version: 1,
      note: 'Approve valid',
      temporary_password: password,
    });
    assert.equal(accepted.status, 201);
    assert.equal(hashCalls, 1);
  } finally {
    hasher.hash = origHash;
  }
});

test('duplicate pending or needs_information admissions for the same kind and email return 409 ADMISSION_ALREADY_PENDING until closed', async () => {
  await clearTestThrottles();
  const email = `dedupe-${suffix}@example.invalid`;
  const studentPayload = {
    kind: 'student' as const,
    display_name: 'Student Duplicate Check',
    email,
    motivation: 'Luyện giao tiếp công việc hàng tuần.',
    availability: 'Buổi tối thứ 2, 4, 6.',
    consent: true as const,
  };
  const key1 = randomUUID();
  const h1 = await token();
  const res1 = await send('/admissions', { ...h1, 'idempotency-key': key1 }, studentPayload);
  assert.equal(res1.status, 201);
  const receipt1 = ((await res1.json()) as { receipt_code: string }).receipt_code;

  // Replay with the same idempotency key succeeds idempotently
  const hReplay = await token();
  const replay = await send('/admissions', { ...hReplay, 'idempotency-key': key1 }, studentPayload);
  assert.equal(replay.status, 201);
  assert.equal(((await replay.json()) as { receipt_code: string }).receipt_code, receipt1);

  // Different key + same kind + same email (uppercased/spaced) fails with 409 ADMISSION_ALREADY_PENDING
  const hDup = await token();
  const dup = await send(
    '/admissions',
    { ...hDup, 'idempotency-key': randomUUID() },
    { ...studentPayload, email: `  ${email.toUpperCase()}  ` },
  );
  assert.equal(dup.status, 409);
  assert.equal(((await dup.json()) as { code: string }).code, 'ADMISSION_ALREADY_PENDING');

  // Same email for a different kind ('tutor') succeeds
  const hTutor = await token();
  const resTutor = await send(
    '/admissions',
    { ...hTutor, 'idempotency-key': randomUUID() },
    { ...tutor, email },
  );
  assert.equal(resTutor.status, 201);

  // Moving to needs_information preserves the active uniqueness guard
  const needsInfo = await send(`/admissions/${receipt1}/decisions`, admin, {
    status: 'needs_information',
    version: 1,
    note: 'Vui lòng bổ sung mục tiêu cụ thể.',
  });
  assert.equal(needsInfo.status, 201);
  const hDup2 = await token();
  const dup2 = await send(
    '/admissions',
    { ...hDup2, 'idempotency-key': randomUUID() },
    studentPayload,
  );
  assert.equal(dup2.status, 409);
  assert.equal(((await dup2.json()) as { code: string }).code, 'ADMISSION_ALREADY_PENDING');

  // Rejecting frees the (kind, email) so a fresh submission succeeds
  const rejected = await send(`/admissions/${receipt1}/decisions`, admin, {
    status: 'rejected',
    version: 2,
    note: 'Học viên yêu cầu tạo lại hồ sơ mới.',
  });
  assert.equal(rejected.status, 201);
  const hFresh = await token();
  const resFresh = await send(
    '/admissions',
    { ...hFresh, 'idempotency-key': randomUUID() },
    studentPayload,
  );
  assert.equal(resFresh.status, 201);
});

test('admissions decide enqueues outbox emails for all outcomes and supports 7-day single-use resubmission portal', async (t) => {
  await clearTestThrottles();

  // 1. Accepted & rejected admissions enqueue email_outbox rows with bypassPrefs semantics
  const acceptEmail = `f06-accept-${suffix}@example.invalid`;
  const acceptId = await submit({ ...tutor, email: acceptEmail });
  const tempPassword = 'Temp-Password-' + randomUUID();
  const acceptRes = await send(`/admissions/${acceptId}/decisions`, admin, {
    status: 'accepted',
    version: 1,
    note: 'Hồ sơ đạt chuẩn giảng dạy.',
    temporary_password: tempPassword,
  });
  assert.equal(acceptRes.status, 201);
  const acceptOutbox = (
    await sql.query<{
      to_email: string;
      template_key: string;
      payload_jsonb: Record<string, unknown>;
    }>(
      `SELECT to_email, template_key, payload_jsonb
       FROM email_outbox
       WHERE to_email=$1 AND template_key='admission.accepted'`,
      [acceptEmail],
    )
  ).rows;
  assert.equal(acceptOutbox.length, 1);
  assert.ok(!JSON.stringify(acceptOutbox[0]?.payload_jsonb).includes(tempPassword));

  const rejectEmail = `f06-reject-${suffix}@example.invalid`;
  const rejectId = await submit({ ...tutor, email: rejectEmail });
  const rejectReason = 'Chưa đủ chứng chỉ giảng dạy tiếng Anh.';
  const rejectRes = await send(`/admissions/${rejectId}/decisions`, admin, {
    status: 'rejected',
    version: 1,
    note: rejectReason,
  });
  assert.equal(rejectRes.status, 201);
  const rejectOutbox = (
    await sql.query<{
      to_email: string;
      template_key: string;
      payload_jsonb: Record<string, unknown>;
    }>(
      `SELECT to_email, template_key, payload_jsonb
       FROM email_outbox
       WHERE to_email=$1 AND template_key='admission.rejected'`,
      [rejectEmail],
    )
  ).rows;
  assert.equal(rejectOutbox.length, 1);
  assert.ok(JSON.stringify(rejectOutbox[0]?.payload_jsonb).includes(rejectReason));

  // 2. needs_information generates 7-day token hash, enqueues /bo-sung-ho-so#token=... email, and allows GET + POST resubmit
  const resubmitEmail = `f06-resubmit-${suffix}@example.invalid`;
  const resubmitId = await submit({
    ...tutor,
    email: resubmitEmail,
    profile_url: 'https://portfolio.example.invalid/initial',
  });
  const missingNote = 'Vui lòng bổ sung chứng chỉ IELTS và khung giờ tối.';
  const clock = app.get(Clock);
  const baseTime = new Date('2026-11-01T10:00:00.000Z');
  const mockNow = t.mock.method(clock, 'now', () => new Date(baseTime));

  const needsInfoRes = await send(`/admissions/${resubmitId}/decisions`, admin, {
    status: 'needs_information',
    version: 1,
    note: missingNote,
  });
  assert.equal(needsInfoRes.status, 201);

  const dbRow = (
    await sql.query<{
      resubmit_token_hash: string | null;
      resubmit_expires_at: Date | null;
      version: number;
    }>(
      'SELECT resubmit_token_hash, resubmit_expires_at, version FROM admission_requests WHERE id=$1',
      [resubmitId],
    )
  ).rows[0];
  assert.ok(dbRow?.resubmit_token_hash);
  assert.ok(dbRow?.resubmit_expires_at);
  const resubmitExpiresAt = dbRow.resubmit_expires_at;
  assert.equal(resubmitExpiresAt.getTime() - baseTime.getTime(), 7 * 24 * 60 * 60 * 1000);

  const infoOutbox = (
    await sql.query<{
      template_key: string;
      payload_jsonb: { action_url?: string; body?: string };
    }>(
      `SELECT template_key, payload_jsonb
       FROM email_outbox
       WHERE to_email=$1 AND template_key='admission.needs_information'`,
      [resubmitEmail],
    )
  ).rows;
  assert.equal(infoOutbox.length, 1);
  const actionUrl = infoOutbox[0]?.payload_jsonb.action_url;
  assert.ok(actionUrl, 'Expected action_url in needs_information outbox email');
  const parsedUrl = new URL(actionUrl);
  assert.equal(parsedUrl.origin, origin);
  assert.equal(parsedUrl.pathname, '/bo-sung-ho-so');
  assert.equal(parsedUrl.search, '');
  const rawToken = new URLSearchParams(parsedUrl.hash.slice(1)).get('token');
  assert.ok(rawToken && /^[a-f0-9]{64}$/.test(rawToken));
  assert.equal(hashToken(rawToken), dbRow.resubmit_token_hash);

  // GET /api/v1/admissions/resubmit returns context without exposing email
  const getInfo = await fetch(`${base}/admissions/resubmit?token=${rawToken}`);
  assert.equal(getInfo.status, 200);
  const infoBody = (await getInfo.json()) as Record<string, unknown>;
  assert.equal(infoBody.id, resubmitId);
  assert.equal(infoBody.kind, 'tutor');
  assert.equal(infoBody.review_note, missingNote);
  assert.equal('email' in infoBody, false);

  // Header-based token lookup also works cleanly
  const getViaHeader = await fetch(`${base}/admissions/resubmit`, {
    headers: { 'x-resubmit-token': rawToken },
  });
  assert.equal(getViaHeader.status, 200);

  // Expired token (>7 days) is rejected with 422
  mockNow.mock.mockImplementation(() => new Date(resubmitExpiresAt.getTime() + 1000));
  const expiredGet = await fetch(`${base}/admissions/resubmit?token=${rawToken}`);
  assert.equal(expiredGet.status, 422);
  assert.equal(
    ((await expiredGet.json()) as { code: string }).code,
    'RESUBMIT_TOKEN_INVALID_OR_EXPIRED',
  );

  const expiredPost = await send('/admissions/resubmit', await token(), {
    token: rawToken,
    motivation: 'Updated motivation',
    availability: 'Updated availability',
    specialties: 'IELTS Speaking',
    experience_years: 4,
  });
  assert.equal(expiredPost.status, 422);

  // Within window, POST /api/v1/admissions/resubmit updates fields, resets status='pending', bumps version, clears token, notifies admin
  mockNow.mock.mockImplementation(() => new Date(baseTime.getTime() + 60_000));
  const submitRes = await send('/admissions/resubmit', await token(), {
    token: rawToken,
    motivation: 'Updated motivation with IELTS 8.0 details',
    availability: 'Mon-Fri evenings 19:00-21:00',
    specialties: 'IELTS Speaking & Writing',
    experience_years: 5,
    profile_url: 'https://portfolio.example.invalid/updated',
  });
  assert.equal(submitRes.status, 200);
  const submitBody = (await submitRes.json()) as { receipt_code: string; status: string };
  assert.deepEqual(submitBody, { receipt_code: resubmitId, status: 'pending' });

  const afterRow = (
    await sql.query<{
      status: string;
      version: number;
      motivation: string;
      availability: string;
      specialties: string | null;
      experience_years: number | null;
      profile_url: string | null;
      resubmit_token_hash: string | null;
      resubmit_expires_at: Date | null;
    }>(
      `SELECT status, version, motivation, availability, specialties, experience_years, profile_url, resubmit_token_hash, resubmit_expires_at
       FROM admission_requests WHERE id=$1`,
      [resubmitId],
    )
  ).rows[0];
  assert.equal(afterRow?.status, 'pending');
  assert.equal(afterRow?.version, 3);
  assert.equal(afterRow?.motivation, 'Updated motivation with IELTS 8.0 details');
  assert.equal(afterRow?.availability, 'Mon-Fri evenings 19:00-21:00');
  assert.equal(afterRow?.specialties, 'IELTS Speaking & Writing');
  assert.equal(afterRow?.experience_years, 5);
  assert.equal(afterRow?.profile_url, 'https://portfolio.example.invalid/updated');
  assert.equal(afterRow?.resubmit_token_hash, null);
  assert.equal(afterRow?.resubmit_expires_at, null);

  // Admin notification delivered for resubmission
  const notifCount = (
    await sql.query<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM notifications WHERE dedupe_key LIKE $1',
      [`admission:${resubmitId}:resubmitted:%`],
    )
  ).rows[0]?.n;
  assert.ok((notifCount ?? 0) >= 1);

  // Token cannot be reused after resubmission
  const reuseGet = await fetch(`${base}/admissions/resubmit?token=${rawToken}`);
  assert.equal(reuseGet.status, 422);
  const reusePost = await send('/admissions/resubmit', await token(), {
    token: rawToken,
    motivation: 'Replay attempt',
    availability: 'Anytime',
    specialties: 'IELTS',
    experience_years: 1,
  });
  assert.equal(reusePost.status, 422);
});
