import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Pool } from 'pg';
import { createApplication } from '../../apps/api/src/bootstrap/create-app';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';

const database = process.env.TEST_DATABASE_URL;
const migrator = process.env.TEST_MIGRATOR_DATABASE_URL;
if (
  !database ||
  !migrator ||
  !new URL(database).pathname.endsWith('_test') ||
  !new URL(migrator).pathname.endsWith('_test')
)
  throw new Error('Admissions integration requires explicitly provisioned *_test databases');
const origin = 'https://admissions.example.invalid';
const password = 'Admissions-test-password-012345';
let app: Awaited<ReturnType<typeof createApplication>>;
let sql: Pool;
let base: string;
let admin: Record<string, string>;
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
async function submit(data = tutor) {
  const response = await send(
    '/admissions',
    { ...(await token()), 'idempotency-key': randomUUID() },
    data,
  );
  assert.equal(response.status, 201);
  return ((await response.json()) as { receipt_code: string }).receipt_code;
}
before(async () => {
  sql = new Pool({ connectionString: migrator });
  const id = randomUUID();
  const email = `admin-${suffix}@example.invalid`;
  await sql.query(
    'INSERT INTO users(id,email,display_name,password_hash,must_change_password) VALUES($1,$2,$3,$4,FALSE)',
    [id, email, 'Admissions administrator', await new PasswordHasher().hash(password)],
  );
  await sql.query("INSERT INTO user_roles(user_id,role) VALUES($1,'admin')", [id]);
  app = await createApplication(
    new AppConfig({ ...process.env, DATABASE_URL: database, APP_ORIGIN: origin }),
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
  await sql?.end();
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
