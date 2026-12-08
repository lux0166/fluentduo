import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { z } from 'zod';
import { createApplication } from '../../apps/api/src/bootstrap/create-app';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { Database } from '../../apps/api/src/shared/database/database';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import type { Actor, Role } from '../../apps/api/src/shared/authorization/actor';
import { ADMIN_PERMISSIONS } from '../../apps/api/src/shared/authorization/permissions';

export class TestClock extends Clock {
  instant = new Date('2026-10-24T00:00:00Z');
  override now(): Date {
    return new Date(this.instant);
  }
}
export const objectBody = (body: unknown) => z.record(z.string(), z.unknown()).parse(body);
export const valueId = (body: unknown) => z.object({ id: z.uuid() }).parse(body).id;
export const valueVersion = (body: unknown) =>
  z.object({ version: z.number() }).parse(body).version;
export async function testApp(databaseEnv = process.env, envOverrides: NodeJS.ProcessEnv = {}) {
  const runtime = databaseEnv.TEST_DATABASE_URL,
    migrator = databaseEnv.TEST_MIGRATOR_DATABASE_URL;
  if (
    !runtime ||
    !migrator ||
    !new URL(runtime).pathname.endsWith('_test') ||
    !new URL(migrator).pathname.endsWith('_test')
  )
    throw new Error('Dedicated *_test database URLs required');
  const clock = new TestClock();
  const config = new AppConfig({
    ...process.env,
    ...envOverrides,
    NODE_ENV: 'test',
    DATABASE_URL: runtime,
    APP_ORIGIN: 'https://test.example.invalid',
    CSRF_SECRET: randomUUID() + randomUUID(),
  });
  const app = await createApplication(config, clock);
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl();
  const fixtures = new Pool({ connectionString: migrator, max: 4 });
  let closing = false;
  const liveFixtureClients = new Set<object>();
  let onFixturesDrained: (() => void) | undefined;
  fixtures.on('connect', (client) => {
    liveFixtureClients.add(client);
  });
  fixtures.on('remove', (client) => {
    liveFixtureClients.delete(client);
    if (liveFixtureClients.size === 0 && onFixturesDrained) {
      const notify = onFixturesDrained;
      onFixturesDrained = undefined;
      notify();
    }
  });
  fixtures.on('error', (error: Error & { code?: string }) => {
    if (closing && error?.code === '57P01') return;
    console.error(`Test fixture pool error code=${error?.code ?? 'unknown'}`);
  });
  await fixtures.query(
    "DELETE FROM throttle_hits WHERE key LIKE 'csrf:%' OR key LIKE 'auth-fail:%' OR key LIKE 'login:%'",
  );
  const db = app.get(Database);
  const password = `Test-${randomUUID()}-aA1`;
  const hash = await new PasswordHasher().hash(password);
  async function actor(role: Role): Promise<Actor> {
    const id = randomUUID(),
      email = `core-${id}@example.invalid`;
    await fixtures.query(
      `INSERT INTO users(id,email,password_hash,display_name,must_change_password) VALUES($1,$2,$3,$4,FALSE)`,
      [id, email, hash, `Test ${role}`],
    );
    await fixtures.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [id, role]);
    if (role === 'student')
      await fixtures.query('INSERT INTO student_profiles(user_id) VALUES($1)', [id]);
    if (role === 'teacher')
      await fixtures.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [id]);
    return {
      id,
      email,
      roles: [role],
      permissions: role === 'admin' ? [...ADMIN_PERMISSIONS] : [],
      display_name: `Test ${role}`,
      session_id: randomUUID(),
      csrf_token_hash: 'service-fixture',
      must_change_password: false,
    };
  }
  async function client(user: Actor, baseUrl = base) {
    const cookies = new Map<string, string>();
    let csrf = '';
    async function request(
      method: string,
      path: string,
      body?: unknown,
      extra: Record<string, string> = {},
    ) {
      const headers: Record<string, string> = { Origin: config.env.APP_ORIGIN, ...extra };
      if (cookies.size) headers.Cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
      if (csrf) headers['X-CSRF-Token'] = csrf;
      if (body !== undefined && !(body instanceof FormData))
        headers['Content-Type'] = 'application/json';
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        signal: AbortSignal.timeout(10000),
        ...(body === undefined
          ? {}
          : { body: body instanceof FormData ? body : JSON.stringify(body) }),
      });
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(';')[0];
        if (!pair) continue;
        const at = pair.indexOf('=');
        cookies.set(pair.slice(0, at), pair.slice(at + 1));
      }
      const text = await response.text();
      const data: unknown = text ? JSON.parse(text) : null;
      return { status: response.status, headers: response.headers, body: data };
    }
    async function rawRequest(method: string, path: string, extra: Record<string, string> = {}) {
      const headers: Record<string, string> = { Origin: config.env.APP_ORIGIN, ...extra };
      if (cookies.size) headers.Cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
      if (csrf) headers['X-CSRF-Token'] = csrf;
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        signal: AbortSignal.timeout(10000),
      });
      const bytes = Buffer.from(await response.arrayBuffer());
      return { status: response.status, headers: response.headers, bytes };
    }
    const initial = await request('GET', '/api/v1/auth/csrf');
    csrf = z.object({ csrf_token: z.string() }).parse(initial.body).csrf_token;
    const login = await request('POST', '/api/v1/auth/sessions', { email: user.email, password });
    if (login.status !== 201) throw new Error(`Fixture login failed ${login.status}`);
    csrf = z.object({ csrf_token: z.string() }).parse(login.body).csrf_token;
    return { request, rawRequest };
  }
  return {
    app,
    base,
    clock,
    config,
    db,
    fixtures,
    actor,
    client,
    async close() {
      closing = true;
      await app.close();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const drained =
        liveFixtureClients.size === 0
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              timer = setTimeout(resolve, 1000);
              timer.unref();
              onFixturesDrained = () => {
                resolve();
              };
            });
      try {
        await fixtures.end();
        await drained;
      } finally {
        if (timer) clearTimeout(timer);
        onFixturesDrained = undefined;
      }
    },
  };
}
