import { strict as assert } from 'node:assert';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile, unlink } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { request } from 'node:https';
import type { IncomingHttpHeaders } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from '@playwright/test';
import { z } from 'zod';

const suffix = randomBytes(6).toString('hex');
const project = `fd-smoke-${suffix}`;
const directory = resolve('.data', `container-smoke-${suffix}`);
const configuration = join(directory, 'configuration');
const origin = 'https://www.fluentduo.localhost:8443';
const database = 'fluentduo_container_test';
const restoreDatabase = 'fluentduo_container_restore_check';
const email = 'container-admin@example.invalid';
const composeArgs = [
  'compose',
  '--project-name',
  project,
  '--env-file',
  join(configuration, 'production.env'),
  '-f',
  resolve('infra/compose/production.yml'),
];
let touched = false;
let phase = 'setup';

function checkpoint(value: string) {
  phase = value;
  console.log(`Container acceptance: ${value}`);
}

function command(binary: string, args: string[], allowedFailure = false): string {
  const result = spawnSync(binary, args, {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.status !== 0 && !allowedFailure) {
    // These commands receive no password, cookie or DB URL arguments. Test-only stdout is retained.
    if (result.stdout) console.error(result.stdout);
    if (result.stderr) console.error(result.stderr);
    throw new Error(`Container verification command failed: ${args[0] ?? binary}`);
  }
  if (allowedFailure && result.status === 0)
    throw new Error('Unsafe operation unexpectedly succeeded');
  return (result.stdout ?? '') + (allowedFailure ? (result.stderr ?? '') : '');
}
function compose(args: string[], allowedFailure = false) {
  return command('docker', [...composeArgs, ...args], allowedFailure);
}
function operation(args: string[], allowedFailure = false) {
  if (!allowedFailure) console.log(`Running isolated operation: ${args.join(' ')}`);
  return compose(['run', '--rm', '--pull', 'never', ...args], allowedFailure);
}
function jsonOutput<T>(value: string, schema: z.ZodType<T>): T {
  const line = value.split(/\r?\n/u).findLast((candidate) => candidate.startsWith('{'));
  if (!line) throw new Error('Operation did not report a result');
  const input: unknown = JSON.parse(line);
  return schema.parse(input);
}

interface HttpResult {
  status: number;
  headers: IncomingHttpHeaders;
  text: string;
  body: unknown;
}
class BrowserSession {
  private readonly cookies = new Map<string, string>();
  private csrf = '';
  constructor(private readonly ca: Buffer) {}
  async call(
    method: string,
    path: string,
    body?: unknown,
    options: { host?: string; csrf?: boolean; foreignOrigin?: boolean; key?: string } = {},
  ): Promise<HttpResult> {
    const host = options.host ?? 'www.fluentduo.localhost';
    const payload = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((accept, reject) => {
      const req = request(
        {
          hostname: '127.0.0.1',
          port: 8443,
          servername: host,
          ca: this.ca,
          method,
          path,
          timeout: 10_000,
          headers: {
            Host: `${host}:8443`,
            Origin: options.foreignOrigin ? 'https://foreign.example.invalid' : origin,
            Cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '),
            ...(options.csrf === false || !this.csrf ? {} : { 'X-CSRF-Token': this.csrf }),
            ...(options.key ? { 'Idempotency-Key': options.key } : {}),
            ...(payload === undefined
              ? {}
              : {
                  'Content-Type': 'application/json',
                  'Content-Length': Buffer.byteLength(payload),
                }),
          },
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('error', reject);
          response.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            for (const cookie of response.headers['set-cookie'] ?? []) {
              const pair = cookie.split(';')[0] ?? '';
              const at = pair.indexOf('=');
              if (at > 0) this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
            }
            try {
              const parsed: unknown =
                response.headers['content-type']?.includes('json') && text
                  ? JSON.parse(text)
                  : null;
              accept({
                status: response.statusCode ?? 0,
                headers: response.headers,
                text,
                body: parsed,
              });
            } catch {
              reject(new Error('Invalid HTTP JSON response'));
            }
          });
        },
      );
      req.on('timeout', () => req.destroy(new Error('HTTPS request timed out')));
      req.on('error', reject);
      req.end(payload);
    });
  }
  async refreshCsrf() {
    const response = await this.call('GET', '/api/v1/auth/csrf');
    assert.equal(response.status, 200);
    this.csrf = z.object({ csrf_token: z.string().min(1) }).parse(response.body).csrf_token;
  }
  async login(email: string, password: string) {
    await this.refreshCsrf();
    const response = await this.call('POST', '/api/v1/auth/sessions', { email, password });
    assert.equal(response.status, 201, 'Real Argon2/session login must succeed');
    this.csrf = z.object({ csrf_token: z.string().min(1) }).parse(response.body).csrf_token;
    const session = response.headers['set-cookie']?.find((value) => value.startsWith('session='));
    assert.ok(session && /; Secure/iu.test(session) && /; HttpOnly/iu.test(session));
  }
  async changePassword(oldPassword: string, newPassword: string) {
    assert.equal(
      (
        await this.call('POST', '/api/v1/auth/password-changes', {
          old_password: oldPassword,
          new_password: newPassword,
        })
      ).status,
      204,
    );
    await this.refreshCsrf();
  }
}

async function expected(
  session: BrowserSession,
  method: string,
  path: string,
  status: number,
  body?: unknown,
  key?: string,
): Promise<unknown> {
  const result = await session.call(method, path, body, key ? { key } : {});
  assert.equal(result.status, status, `${method} ${path} returned an unexpected status`);
  return result.body;
}
const record = z.object({ id: z.uuid(), version: z.number().int().positive() });
async function contextSecrecy() {
  const probe = `container-context-${suffix}.pem`;
  const probePath = resolve(probe);
  await writeFile(probePath, 'synthetic fixture only, never a real key\n', { flag: 'wx' });
  const dockerfile = join(directory, 'Dockerfile.context-probe');
  await writeFile(dockerfile, `FROM scratch\nCOPY ${probe} /should-not-exist\n`);
  try {
    const result = spawnSync('docker', ['build', '--file', dockerfile, '.'], {
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
    });
    assert.notEqual(result.status, 0, 'Private-key extensions must not enter the build context');
    assert.match(result.stderr ?? '', /not found|excluded|failed to calculate checksum/iu);
    assert.ok(result.stderr?.includes(probe), 'Failure must name the excluded synthetic key');
  } finally {
    await unlink(probePath);
  }
}

async function main() {
  assert.match(project, /^fd-smoke-[a-f0-9]{12}$/u);
  assert.equal(command('docker', ['info', '--format', '{{.OSType}}']).trim(), 'linux');
  const endpoint = command('docker', [
    'context',
    'inspect',
    '--format',
    '{{json .Endpoints.docker.Host}}',
  ]).trim();
  assert.match(endpoint, /^"(?:unix:\/\/|npipe:\/\/)/u, 'Use a local disposable Docker engine');
  for (const kind of ['container', 'network', 'volume']) {
    const args = kind === 'container' ? ['ps', '--all', '--quiet'] : [kind, 'ls', '--quiet'];
    assert.equal(
      command('docker', [
        ...args,
        '--filter',
        `label=com.docker.compose.project=${project}`,
      ]).trim(),
      '',
      'The smoke project must be new',
    );
  }
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await contextSecrecy();
  const prepare = spawnSync(process.execPath, ['scripts/prepare-production.mjs', configuration], {
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      ROOT_DOMAIN: 'fluentduo.localhost:8443',
      APP_DOMAIN: 'www.fluentduo.localhost:8443',
      ALIAS_DOMAIN: 'app.fluentduo.localhost:8443',
      INITIAL_ADMIN_EMAIL: email,
      PRODUCTION_DATABASE_NAME: database,
      WEB_BIND_IP: '127.0.0.1',
      HTTP_PORT: '8080',
      HTTPS_PORT: '8443',
      CADDY_HTTPS_PORT: '8443',
    },
  });
  assert.equal(prepare.status, 0, 'A fresh private test configuration is required');
  compose(['config', '--quiet']);
  console.log('Building images sequentially within the existing 8 GiB host disk policy');
  const buildDisk = jsonOutput(
    command('bash', [
      'infra/production/build-images.sh',
      command('git', ['rev-parse', 'HEAD']).trim(),
    ]),
    z.object({
      peak_growth_bytes: z.number().nonnegative(),
      retained_growth_bytes: z.number().nonnegative(),
      peak_budget_bytes: z.number().positive(),
      builder_removed: z.literal(true),
    }),
  );
  assert.ok(buildDisk.peak_growth_bytes <= buildDisk.peak_budget_bytes);
  touched = true;
  compose(['up', '--detach', '--wait', 'db']);
  operation(['-e', 'ALLOW_PRODUCTION_PROVISION=true', 'ops', 'provision']);
  assert.match(
    operation(['-e', 'ALLOW_PRODUCTION_PROVISION=true', 'ops', 'provision'], true),
    /Production operation refused or failed/u,
  );
  operation(['migrate']);
  const migrationCount = (await readdir('database/migrations')).filter((name) =>
    /^\d{4}_[a-z0-9_]+\.sql$/u.test(name),
  ).length;
  const schema = jsonOutput(
    operation(['ops', 'verify-schema']),
    z.object({ migrations: z.number() }),
  );
  assert.equal(schema.migrations, migrationCount);
  operation(['-e', 'ALLOW_ADMIN_BOOTSTRAP=true', 'ops', 'bootstrap-admin']);
  assert.match(
    operation(['-e', 'ALLOW_ADMIN_BOOTSTRAP=true', 'ops', 'bootstrap-admin'], true),
    /Admin bootstrap refused or failed/u,
  );
  compose(['up', '--detach', '--wait', 'api', 'web']);
  checkpoint('compiled-api-artifact');
  const apiArtifact = join(directory, 'api-artifact');
  await mkdir(apiArtifact);
  compose(['cp', 'api:/app/apps/api/dist', join(apiArtifact, 'dist')]);
  const releaseSha = command('git', ['rev-parse', 'HEAD']).trim();
  const artifactTag = `${releaseSha}-artifact`;
  command('docker', [
    'build',
    '--network',
    'none',
    '--file',
    'infra/production/Dockerfile.api-artifact',
    '--build-arg',
    `API_RUNTIME_BASE=fluentduo-api:${releaseSha}`,
    '--build-arg',
    `SOURCE_SHA=${releaseSha}`,
    '--tag',
    `fluentduo-api:${artifactTag}`,
    apiArtifact,
  ]);
  process.env['API_RELEASE_TAG'] = artifactTag;
  composeArgs.push('-f', resolve('infra/compose/api-release.yml'));
  compose(['up', '--detach', '--wait', '--no-deps', '--no-build', '--force-recreate', 'api']);
  compose(['up', '--detach', '--wait', '--no-deps', '--no-build', '--force-recreate', 'web']);
  const imageSizes = compose(['images', '--format', 'json']);
  console.log(JSON.stringify({ operation: 'images_built', image_sizes: imageSizes }));
  checkpoint('https-readiness');
  for (const service of ['api', 'db']) {
    const id = compose(['ps', '--quiet', service]).trim();
    const inspected = command('docker', [
      'inspect',
      '--format',
      '{{json .HostConfig.PortBindings}}',
      id,
    ]).trim();
    assert.ok(inspected === '{}' || inspected === 'null', `${service} must not publish host ports`);
  }
  let certificateReady = false;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const result = spawnSync('docker', [
      ...composeArgs,
      'cp',
      'web:/data/caddy/pki/authorities/local/root.crt',
      join(directory, 'root.crt'),
    ]);
    if (result.status === 0) {
      certificateReady = true;
      break;
    }
    await delay(1000);
  }
  assert.ok(certificateReady, 'Caddy must create the isolated test CA within 30 seconds');
  const ca = await readFile(join(directory, 'root.crt'));
  const anonymous = new BrowserSession(ca);
  let httpsReady = false;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      httpsReady = (await anonymous.call('GET', '/health/ready')).status === 200;
      if (httpsReady) break;
    } catch {
      // Only startup readiness is retried; business mutations below are never blindly retried.
    }
    await delay(1000);
  }
  assert.ok(httpsReady, 'Caddy and the API must become ready over validated test HTTPS');
  const html = await anonymous.call('GET', '/teach/00000000-0000-4000-8000-000000000000');
  assert.equal(html.status, 200);
  assert.match(html.text, /<html/iu);
  assert.equal(html.headers['cache-control'], 'no-cache');
  assert.ok(html.headers['content-security-policy']?.includes("frame-ancestors 'none'"));
  const asset = /src="(\/assets\/[^" ]+\.js)"/u.exec(html.text)?.[1];
  assert.ok(asset, 'The production HTML must reference its built JS bundle');
  const bundled = await anonymous.call('GET', asset);
  assert.equal(bundled.status, 200);
  assert.ok(bundled.headers['cache-control']?.includes('immutable'));
  assert.equal((await anonymous.call('GET', '/assets/missing-file.js')).status, 404);
  for (const host of ['fluentduo.localhost', 'app.fluentduo.localhost']) {
    const redirect = await anonymous.call('GET', '/schedule?example=1', undefined, { host });
    assert.equal(redirect.status, 308);
    assert.equal(redirect.headers.location, `${origin}/schedule?example=1`);
  }
  const denied = await anonymous.call('GET', '/api/v1/users');
  assert.equal(denied.status, 401);
  assert.ok(denied.headers['content-type']?.includes('application/problem+json'));
  const admin = new BrowserSession(ca);
  checkpoint('api-business-workflow');
  const initialPassword = (
    await readFile(join(configuration, 'secrets/initial-admin-password'), 'utf8')
  ).trim();
  await admin.login(email, initialPassword);
  assert.equal(
    (await admin.call('GET', '/api/v1/users')).status,
    403,
    'Bootstrap must require a real password change',
  );
  const adminPassword = randomBytes(24).toString('base64url');
  await admin.changePassword(initialPassword, adminPassword);
  const courseInput = {
    code: randomUUID(),
    title: 'Container acceptance course',
    package_units: 2,
    price_vnd: 200000,
  };
  assert.equal(
    (await admin.call('POST', '/api/v1/courses', courseInput, { csrf: false })).status,
    403,
  );
  assert.equal(
    (await admin.call('POST', '/api/v1/courses', courseInput, { foreignOrigin: true })).status,
    403,
  );
  const actor = async (role: 'student' | 'teacher') => {
    const email = `${role}-${randomUUID()}@example.invalid`;
    const temporaryPassword = randomBytes(24).toString('base64url');
    const data = record.parse(
      await expected(admin, 'POST', '/api/v1/users', 201, {
        email,
        display_name: `Container ${role}`,
        roles: [role],
        temporary_password: temporaryPassword,
      }),
    );
    const session = new BrowserSession(ca);
    await session.login(email, temporaryPassword);
    const password = randomBytes(24).toString('base64url');
    await session.changePassword(temporaryPassword, password);
    return { ...data, session, email, password };
  };
  const student = await actor('student');
  const otherStudent = await actor('student');
  const teacher = await actor('teacher');
  await expected(student.session, 'GET', `/api/v1/learning-content/${randomUUID()}`, 403);
  await expected(
    admin,
    'GET',
    '/api/v1/learning-content?q=missing&status=draft&support_level=guided&limit=20',
    200,
  );
  const course = record.parse(await expected(admin, 'POST', '/api/v1/courses', 201, courseInput));
  const enrollment = record.parse(
    await expected(admin, 'POST', '/api/v1/enrollments', 201, {
      student_id: student.id,
      mentor_id: teacher.id,
      course_id: course.id,
    }),
  );
  const payment = record.parse(
    await expected(
      admin,
      'POST',
      '/api/v1/payment-records',
      201,
      {
        enrollment_id: enrollment.id,
        amount_vnd: 200000,
        credit_units: 2,
        method: 'bank_transfer',
        reference: randomUUID(),
      },
      randomUUID(),
    ),
  );
  await expected(
    admin,
    'POST',
    `/api/v1/payment-records/${payment.id}/confirmations`,
    200,
    { version: payment.version, reason: 'Isolated container acceptance' },
    randomUUID(),
  );
  const starts = new Date(Date.now() + 72 * 3600000);
  starts.setUTCMinutes(0, 0, 0);
  const availability = record.parse(
    await expected(teacher.session, 'POST', '/api/v1/teacher-availabilities', 201, {
      teacher_id: teacher.id,
      starts_at: starts.toISOString(),
      ends_at: new Date(starts.getTime() + 3600000).toISOString(),
    }),
  );
  const booking = {
    enrollment_id: enrollment.id,
    availability_id: availability.id,
    starts_at: starts.toISOString(),
  };
  const bookingKey = randomUUID();
  const lesson = record.parse(
    await expected(student.session, 'POST', '/api/v1/lessons', 201, booking, bookingKey),
  );
  const replay = record.parse(
    await expected(student.session, 'POST', '/api/v1/lessons', 201, booking, bookingKey),
  );
  assert.equal(replay.id, lesson.id);
  const balance = z.object({
    totals: z.object({ available: z.number(), reserved: z.number(), consumed: z.number() }),
  });
  const ledgerPath = `/api/v1/enrollments/${enrollment.id}/credit-ledger`;
  assert.equal(
    balance.parse(await expected(student.session, 'GET', ledgerPath, 200)).totals.reserved,
    1,
  );
  await expected(otherStudent.session, 'GET', `/api/v1/lessons/${lesson.id}`, 404);
  await expected(teacher.session, 'GET', '/api/v1/payment-records', 403);
  await expected(
    student.session,
    'POST',
    `/api/v1/lessons/${lesson.id}/cancellations`,
    200,
    {
      version: lesson.version,
      reason: 'Container acceptance cancellation',
      accept_late_charge: false,
    },
    randomUUID(),
  );
  const settled = balance.parse(await expected(student.session, 'GET', ledgerPath, 200)).totals;
  assert.deepEqual(settled, { available: 2, reserved: 0, consumed: 0 });
  checkpoint('api-restart-and-ledger');
  compose(['restart', 'api']);
  for (let attempt = 0; ; attempt += 1) {
    try {
      if ((await anonymous.call('GET', '/health/ready')).status === 200) break;
    } catch {
      /* API is restarting. */
    }
    if (attempt >= 30) throw new Error('API did not recover after restart');
    await delay(1000);
  }
  assert.deepEqual(
    balance.parse(await expected(student.session, 'GET', ledgerPath, 200)).totals,
    settled,
  );
  const browser = await chromium.launch();
  try {
    checkpoint('browser-public-home');
    // Only isolated *.localhost uses a test CA; Node HTTPS above validates that CA explicitly.
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    await page.goto(origin);
    await page
      .getByRole('heading', { name: 'Theo dõi việc học tiếng Anh 1 kèm 1', exact: true })
      .waitFor();
    assert.equal(new URL(page.url()).pathname, '/');
    await page.getByRole('link', { name: 'Đăng nhập', exact: true }).click();
    await page.waitForURL(`${origin}/login`);
    checkpoint('browser-admin-login');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(adminPassword);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await page
      .getByRole('button', { name: 'Đăng xuất', exact: true })
      .waitFor({ state: 'visible' });
    await page.goto(`${origin}/admin/courses`);
    await page.getByText(courseInput.title, { exact: true }).waitFor({ state: 'visible' });
    checkpoint('browser-admin-reload');
    await page.reload();
    await page.getByText(courseInput.title, { exact: true }).waitFor({ state: 'visible' });
    await page.screenshot({ path: join(directory, 'production-container-ui.png'), fullPage: true });
    await context.close();
    for (const actor of [student, teacher]) {
      const role = actor.id === teacher.id ? 'teacher' : 'student';
      checkpoint(`browser-${role}-login`);
      const roleContext = await browser.newContext({ ignoreHTTPSErrors: true });
      const rolePage = await roleContext.newPage();
      const responses: { path: string; status: number }[] = [];
      const failedRequests: { path: string; reason: string | undefined }[] = [];
      const runtimeErrors: { name: string; summary: string }[] = [];
      rolePage.on('pageerror', (error) => {
        if (runtimeErrors.length < 3)
          runtimeErrors.push({
            name: error.name,
            summary: error.message.split('\n')[0]?.slice(0, 160) ?? '',
          });
      });
      rolePage.on('response', (response) => {
        if (responses.length < 30)
          responses.push({ path: new URL(response.url()).pathname, status: response.status() });
      });
      rolePage.on('requestfailed', (request) => {
        if (failedRequests.length < 10)
          failedRequests.push({
            path: new URL(request.url()).pathname,
            reason: request.failure()?.errorText,
          });
      });
      try {
        await rolePage.goto(`${origin}/login`);
        checkpoint(`browser-${role}-email`);
        await rolePage.getByLabel('Email', { exact: true }).fill(actor.email);
        checkpoint(`browser-${role}-password`);
        await rolePage.getByLabel('Mật khẩu', { exact: true }).fill(actor.password);
        checkpoint(`browser-${role}-submit`);
        await rolePage.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
        await rolePage.getByRole('button', { name: 'Đăng xuất', exact: true }).waitFor();
        assert.equal(
          new URL(rolePage.url()).pathname,
          actor.id === teacher.id ? '/students' : '/learn',
        );
        await rolePage.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
        checkpoint(`browser-${role}-logout`);
        await rolePage.waitForURL(`${origin}/login`);
      } catch (error) {
        const state = await rolePage
          .evaluate(() => ({
            path: location.pathname,
            ready: document.readyState,
            loginHeading: [...document.querySelectorAll('h1')].some(
              (h) => h.textContent === 'Đăng nhập',
            ),
            fields: [...document.querySelectorAll('input')].map((input) => ({
              name: input.name,
              type: input.type,
              disabled: input.matches(':disabled'),
            })),
          }))
          .catch(() => ({ unavailable: true }));
        console.error(
          JSON.stringify({
            operation: 'browser_login_diagnostic',
            role,
            state,
            responses,
            failed_requests: failedRequests,
            runtime_errors: runtimeErrors,
          }),
        );
        throw error;
      } finally {
        await roleContext.close();
      }
    }
  } finally {
    await browser.close();
  }
  checkpoint('backup-and-restore');
  const backup = jsonOutput(
    operation(['-e', 'BACKUP_FILE=/backups/container.encrypted', 'ops', 'backup']),
    z.object({
      tables: z.number(),
      bytes: z.number().positive(),
      verification_sha256: z.string().regex(/^[a-f0-9]{64}$/u),
    }),
  );
  compose(['exec', '-T', 'db', 'createdb', '-U', 'postgres', restoreDatabase]);
  const restored = jsonOutput(
    operation([
      '-e',
      'BACKUP_FILE=/backups/container.encrypted',
      '-e',
      `RESTORE_DATABASE_NAME=${restoreDatabase}`,
      'ops',
      'restore-check',
    ]),
    z.object({
      tables: z.number(),
      migrations: z.number(),
      verification_sha256: z.string().regex(/^[a-f0-9]{64}$/u),
    }),
  );
  assert.equal(restored.tables, backup.tables);
  assert.equal(restored.migrations, migrationCount);
  assert.equal(
    restored.verification_sha256,
    backup.verification_sha256,
    'Restore must retain every table row count, migration checksum, user status count and ledger aggregate',
  );
  const dockerDiskUsage = command('docker', ['system', 'df']);
  const sourceSha = command('git', ['rev-parse', 'HEAD']).trim();
  await writeFile(
    join(directory, 'verification.json'),
    JSON.stringify(
      {
        project,
        migrations: schema.migrations,
        backup_tables: backup.tables,
        backup_bytes: backup.bytes,
        restore_migrations: restored.migrations,
        restore_verification_matches: true,
        booking_replay: true,
        credits_survive_api_restart: true,
        csrf_origin_ownership: true,
        cookie_secure_httponly: true,
        browser_login_reload: true,
        test_ca_validated: true,
        public_tls: 'not_tested',
        image_sizes: imageSizes,
        source_sha: sourceSha,
        docker_disk_usage: dockerDiskUsage,
        build_disk: buildDisk,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(
    JSON.stringify({
      operation: 'container_smoke_passed',
      evidence_directory: directory,
      migrations: schema.migrations,
      tables: backup.tables,
      backup_bytes: backup.bytes,
      restore_verification_matches: true,
      image_sizes: imageSizes,
      browser_login_reload: true,
      booking_replay: true,
      csrf_origin_ownership: true,
      credits_survive_api_restart: true,
      public_tls: 'not_tested',
      source_sha: sourceSha,
      docker_disk_usage: dockerDiskUsage,
      build_disk: buildDisk,
    }),
  );
}

void main()
  .catch((error: unknown) => {
    console.error(
      JSON.stringify({
        phase,
        error_name: error instanceof Error ? error.name : 'unknown',
        // Only the first summary line: Playwright call logs can contain filled test passwords.
        error_summary: error instanceof Error ? error.message.split('\n')[0]?.slice(0, 180) : '',
      }),
    );
    if (error instanceof assert.AssertionError)
      console.error(`Acceptance assertion failed: ${error.message}`);
    console.error('Container smoke failed; no public deployment was performed.');
    process.exitCode = 1;
  })
  .finally(() => {
    if (touched) {
      try {
        compose(['down', '--volumes', '--remove-orphans']);
      } catch {
        console.error('Disposable smoke cleanup needs attention');
        process.exitCode = 1;
      }
    }
  });
