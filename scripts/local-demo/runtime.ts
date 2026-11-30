import { randomBytes } from 'node:crypto';
import { appendFile, cp, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { delimiter, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { request } from 'node:https';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';
import { provisionLocal } from '../../database/provision-local';
import { migrate } from '../../database/migration-runner';
import { seedDemo } from '../../database/seeds/demo';
import { seedPersonalizedDemo } from '../../database/seeds/personalized-demo';
import { DemoFailure, preflight, runTarget } from './config';
import { command, launch, stopOwned } from './commands';
import type { OwnedProcess } from './commands';
import { controlServer, requestStop } from './control';
import {
  loadManifest,
  readEnvironment,
  runDirectory,
  saveManifest,
  sourceState,
  treeHash,
} from './manifest';
import type { Manifest } from './manifest';

async function databaseMigrations(env: NodeJS.ProcessEnv) {
  const db = new Client({
    connectionString: env.MIGRATOR_DATABASE_URL,
    connectionTimeoutMillis: 3000,
  });
  try {
    await db.connect();
    return (
      await db.query<{ name: string; checksum: string }>(
        'SELECT name,checksum FROM schema_migrations ORDER BY name',
      )
    ).rows;
  } finally {
    await db.end();
  }
}
function processAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return typeof error === 'object' && error !== null && Reflect.get(error, 'code') !== 'ESRCH';
  }
}
export async function acquireBuildLock(lock: string, runId: string): Promise<void> {
  const payload = JSON.stringify({ runId, pid: process.pid });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await writeFile(lock, payload, { flag: 'wx', mode: 0o600 });
      return;
    } catch (error) {
      if (typeof error !== 'object' || error === null || Reflect.get(error, 'code') !== 'EEXIST')
        throw error;
      let existingPid = 0;
      const raw = await readFile(lock, 'utf8').catch(() => '');
      if (!raw) await delay(50);
      const reread = raw || (await readFile(lock, 'utf8').catch(() => ''));
      try {
        const parsed = JSON.parse(reread) as { pid?: unknown };
        if (typeof parsed.pid === 'number') existingPid = parsed.pid;
      } catch {
        existingPid = 0;
      }
      if (processAlive(existingPid)) {
        throw new DemoFailure(`Another build is already in progress (pid ${existingPid}).`);
      }
      await unlink(lock).catch(() => undefined);
    }
  }
  await writeFile(lock, payload, { flag: 'wx', mode: 0o600 });
}

export async function prepareRun(
  mode: 'qa' | 'preview',
  env: NodeJS.ProcessEnv,
  buildSource?: Manifest,
): Promise<Manifest> {
  const target = runTarget(mode + '-' + Date.now()),
    tools = await preflight(target, env, mode === 'qa');
  const { httpsPort, ...metadata } = target;
  void httpsPort;
  const run: Manifest = {
    version: 1,
    ...metadata,
    state: 'preparing',
    source: await sourceState(),
    caddy: tools.caddy,
    ...(tools.browser && { browser: tools.browser }),
    apiHash: null,
    webHash: null,
    migrations: [],
    createdAt: new Date().toISOString(),
    startedAt: null,
    controlPort: null,
  };
  await saveManifest(run, true);
  const directory = runDirectory(run.runId);
  try {
    await provisionLocal({
      ...env,
      ALLOW_LOCAL_PROVISION: 'true',
      LOCAL_DATABASE_NAME: run.database,
      LOCAL_ENV_FILE: run.envFile,
      APP_ORIGIN: run.origin,
      PORT: String(run.apiPort),
    });
    await appendFile(
      run.envFile,
      'LOCAL_DEMO_CONTROL_KEY=' +
        randomBytes(32).toString('hex') +
        '\n' +
        'SIGNUP_EMAIL_TRANSPORT=local\n' +
        'SIGNUP_EMAIL_LOCAL_DIR=' +
        resolve(directory, 'signup-mail') +
        '\n',
    );
    const configuration = parseEnv(await readFile(run.envFile, 'utf8'));
    const childEnv = { ...env, ...configuration };
    if (run.clockFile) {
      await writeFile(run.clockFile, new Date().toISOString(), { flag: 'wx', mode: 0o600 });
      childEnv.FLUENTDUO_QA_CLOCK = resolve(run.clockFile);
    }
    await migrate(configuration.MIGRATOR_DATABASE_URL ?? '');
    run.migrations = await databaseMigrations(configuration);
    await command(
      process.execPath,
      ['--import', 'tsx', 'database/bootstrap-admin.ts'],
      childEnv,
      resolve(directory, 'bootstrap.log'),
    );
    if (mode === 'preview') {
      const { courseId } = await seedPersonalizedDemo(childEnv);
      await appendFile(
        run.envFile,
        `FIRST_PURCHASE_COURSE_ID=${courseId}\n` +
          `FIRST_CONVERSATION_ENABLED=${env.FIRST_CONVERSATION_ENABLED ?? 'true'}\n` +
          `FIRST_CONVERSATION_ASSESSMENT_ENABLED=${env.FIRST_CONVERSATION_ASSESSMENT_ENABLED ?? 'true'}\n`,
      );
    } else {
      await seedDemo(childEnv);
    }
    if (buildSource) {
      if (
        buildSource.source.fingerprint !== run.source.fingerprint ||
        buildSource.source.commit !== run.source.commit
      )
        throw new DemoFailure('Cannot reuse a build from a different source version.');
      for (const [kind, expected] of [
        ['api', buildSource.apiHash],
        ['web', buildSource.webHash],
      ] as const) {
        const original = resolve(runDirectory(buildSource.runId), kind);
        if (!expected || (await treeHash(original)) !== expected)
          throw new DemoFailure('Cannot reuse a modified build snapshot.');
        await cp(original, resolve(directory, kind), {
          recursive: true,
          errorOnExist: true,
          force: false,
        });
      }
    } else {
      // A single build owner avoids concurrent writes to workspace dist directories.
      const lock = resolve('.data/local-demo/build.lock');
      await acquireBuildLock(lock, run.runId);
      try {
        await command(
          process.execPath,
          [resolve('node_modules/typescript/bin/tsc'), '-p', 'apps/api/tsconfig.build.json'],
          childEnv,
          resolve(directory, 'build-api.log'),
        );
        await command(
          process.execPath,
          [resolve('node_modules/typescript/bin/tsc'), '--noEmit', '-p', 'apps/web/tsconfig.json'],
          childEnv,
          resolve(directory, 'typecheck-web.log'),
        );
        await command(
          process.execPath,
          [resolve('node_modules/vite/bin/vite.js'), 'build'],
          { ...childEnv, NODE_ENV: 'production' },
          resolve(directory, 'build-web.log'),
          resolve('apps/web'),
        );
        await cp('apps/api/dist', resolve(directory, 'api'), {
          recursive: true,
          errorOnExist: true,
          force: false,
        });
        await cp('apps/web/dist', resolve(directory, 'web'), {
          recursive: true,
          errorOnExist: true,
          force: false,
        });
      } finally {
        const current = await readFile(lock, 'utf8').catch(() => '');
        let owner = current;
        try {
          const parsed = JSON.parse(current) as { runId?: unknown };
          if (typeof parsed.runId === 'string') owner = parsed.runId;
        } catch {
          // Ignore legacy plain-text lock format.
        }
        if (owner === run.runId) await unlink(lock).catch(() => undefined);
      }
    }
    run.apiHash = await treeHash(resolve(directory, 'api'));
    run.webHash = await treeHash(resolve(directory, 'web'));
    if ((await sourceState()).fingerprint !== run.source.fingerprint)
      throw new DemoFailure(
        'Source changed during preparation. Create a fresh run from a stable working tree.',
      );
    await mkdir(resolve(directory, 'caddy'), { recursive: true });
    await writeFile(
      resolve(directory, 'Caddyfile'),
      (await readFile('infra/caddy/Caddyfile.local', 'utf8')).replace(
        'https://localhost:8443',
        run.origin,
      ),
    );
    await writeFile(
      resolve(directory, 'access.txt'),
      `Run: ${run.runId}\nOrigin: ${run.origin}\nBootstrap admin: ${configuration.BOOTSTRAP_ADMIN_EMAIL}\nInitial admin password: ${configuration.BOOTSTRAP_ADMIN_PASSWORD}\nLearner: minh@example.invalid\nTeacher A: lan@example.invalid\nTeacher B: nam@example.invalid\nAccount password: ${configuration.DEMO_PASSWORD}\nThe admin changes its initial password on first use. Changes are kept on restart.\nLocal HTTPS CA: ${resolve(directory, 'caddy/pki/authorities/local/root.crt')}\nBrowser tip: Trust the local HTTPS CA above temporarily (or launch Chromium with Playwright SPKI pin) if opening ${run.origin} manually.\n`,
      { mode: 0o600, flag: 'wx' },
    );
    run.state = 'prepared';
    await saveManifest(run);
    return run;
  } catch (error) {
    run.state = 'failed';
    await saveManifest(run);
    throw error;
  }
}
export async function verifyRun(run: Manifest) {
  const source = await sourceState();
  if (source.commit !== run.source.commit || source.fingerprint !== run.source.fingerprint)
    throw new DemoFailure(
      'This run belongs to a different source version. Preserve it and prepare a fresh run.',
    );
  const directory = runDirectory(run.runId);
  const gateway = (await readFile('infra/caddy/Caddyfile.local', 'utf8')).replace(
    'https://localhost:8443',
    run.origin,
  );
  if ((await readFile(resolve(directory, 'Caddyfile'), 'utf8')) !== gateway)
    throw new DemoFailure(
      'Gateway configuration does not match this run. No services were started.',
    );
  if (
    !run.apiHash ||
    !run.webHash ||
    (await treeHash(resolve(directory, 'api'))) !== run.apiHash ||
    (await treeHash(resolve(directory, 'web'))) !== run.webHash
  )
    throw new DemoFailure('Build snapshot mismatch. Do not restart an altered run.');
  const env = await readEnvironment(run);
  if (JSON.stringify(await databaseMigrations(env)) !== JSON.stringify(run.migrations))
    throw new DemoFailure(
      'Database schema does not match the recorded snapshot. No migrations were run.',
    );
  return env;
}
export const READINESS_TIMEOUT_MS = 60_000;
const READINESS_PROBE_TIMEOUT_MS = 3_000;
const READINESS_RETRY_DELAY_MS = 200;

export async function waitUntilReady(
  probe: (timeoutMs: number) => Promise<boolean>,
  shouldAbort: () => boolean,
  options: {
    timeoutMs?: number;
    probeTimeoutMs?: number;
    retryDelayMs?: number;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<boolean> {
  const timeoutMs = Math.max(1, options.timeoutMs ?? READINESS_TIMEOUT_MS);
  const probeTimeoutMs = Math.max(1, options.probeTimeoutMs ?? READINESS_PROBE_TIMEOUT_MS);
  const retryDelayMs = Math.max(1, options.retryDelayMs ?? READINESS_RETRY_DELAY_MS);
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => delay(ms));
  const deadline = now() + timeoutMs;

  for (let remaining = deadline - now(); remaining > 0; remaining = deadline - now()) {
    if (shouldAbort()) {
      throw new DemoFailure('A run service stopped before readiness. Inspect api.log/caddy.log.');
    }

    const ready = await probe(Math.min(probeTimeoutMs, remaining)).catch(() => false);
    if (ready) return true;

    if (shouldAbort()) {
      throw new DemoFailure('A run service stopped before readiness. Inspect api.log/caddy.log.');
    }
    const remainingAfterProbe = deadline - now();
    if (remainingAfterProbe <= 0) return false;

    await sleep(Math.min(retryDelayMs, remainingAfterProbe));
  }
  return false;
}

export async function secureGet(
  origin: string,
  path: string,
  ca: Buffer,
  timeoutMs = READINESS_PROBE_TIMEOUT_MS,
) {
  const effectiveTimeout = Math.max(1, Math.trunc(timeoutMs));
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = request(
      new URL(path, origin),
      { ca, timeout: effectiveTimeout, signal: AbortSignal.timeout(effectiveTimeout) },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += String(chunk);
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.once('timeout', () => req.destroy(new Error('timeout')));
    req.once('error', reject);
    req.end();
  });
}
export async function startRun(run: Manifest, extraEnv: NodeJS.ProcessEnv = {}) {
  const configuration = await verifyRun(run),
    directory = runDirectory(run.runId),
    target = runTarget(run.runId);
  const environment = {
    ...process.env,
    ...extraEnv,
    ...configuration,
    LOCAL_DEMO_RUN_ID: run.runId,
    NODE_PATH: [resolve('apps/api/node_modules'), resolve('node_modules')].join(delimiter),
    ...(run.clockFile && { FLUENTDUO_QA_CLOCK: resolve(run.clockFile) }),
    WEB_ROOT: resolve(directory, 'web'),
    API_UPSTREAM: '127.0.0.1:' + run.apiPort,
    CADDY_DATA_DIR: resolve(directory, 'caddy'),
  };
  if (run.state === 'running')
    throw new DemoFailure('The run is already marked running. Use demo:stop before resuming.');
  await preflight(
    target,
    {
      ...environment,
      CADDY_BIN: run.caddy,
      ...(run.browser && { FLUENTDUO_CHROMIUM: run.browser }),
    },
    run.mode === 'qa',
    true,
  );
  const children: OwnedProcess[] = [];
  let closing: Promise<void> | undefined,
    control: Awaited<ReturnType<typeof controlServer>> | undefined;
  const cancelled = new AbortController();
  let finish: () => void = () => undefined;
  const ended = new Promise<void>((resolve) => {
    finish = resolve;
  });
  async function stop(failed = false, cancelRequested = false) {
    if (cancelRequested) cancelled.abort();
    closing ??= (async () => {
      try {
        await Promise.allSettled(children.map(stopOwned));
        await control?.close();
        run.state = failed ? 'failed' : 'stopped';
        run.controlPort = null;
        await saveManifest(run);
      } finally {
        process.off('SIGINT', interrupt);
        process.off('SIGTERM', interrupt);
        finish();
      }
    })();
    return closing;
  }
  const interrupt = () => {
    void stop(false, true);
  };
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  try {
    children.push(
      await launch(
        process.execPath,
        ['--import', 'tsx', 'scripts/local-demo/server.ts', run.runId],
        environment,
        resolve(directory, 'api.log'),
      ),
    );
    children.push(
      await launch(
        run.caddy,
        ['run', '--config', resolve(directory, 'Caddyfile'), '--adapter', 'caddyfile'],
        environment,
        resolve(directory, 'caddy.log'),
      ),
    );
    const caFile = resolve(directory, 'caddy/pki/authorities/local/root.crt');
    const ready = await waitUntilReady(
      (timeoutMs) =>
        readFile(caFile)
          .then((ca) => secureGet(run.origin, '/health/ready', ca, timeoutMs))
          .then((result) => result.status === 200),
      () =>
        Boolean(closing) ||
        children.some((item) => item.child.exitCode !== null || item.child.signalCode !== null),
    );
    if (!ready)
      throw new DemoFailure('Local HTTPS readiness timed out. The owned services were stopped.');
    const ca = await readFile(caFile),
      index = await readFile(resolve(directory, 'web/index.html'), 'utf8');
    for (const path of ['/', '/student/bai-tap', '/teacher/hoc-vien']) {
      const response = await secureGet(run.origin, path, ca);
      if (response.status !== 200 || response.body !== index)
        throw new DemoFailure('SPA routes do not match the run build.');
    }
    if (
      (await secureGet(run.origin, '/assets/__missing__.js', ca)).status !== 404 ||
      (await secureGet(run.origin, '/api/v1/users', ca)).status !== 401
    )
      throw new DemoFailure('Asset or protected route readiness failed.');
    run.startedAt = new Date().toISOString();
    control = await controlServer(run, configuration.LOCAL_DEMO_CONTROL_KEY ?? '', () => {
      void stop(false, true);
    });
    run.controlPort = control.port;
    run.state = 'running';
    await saveManifest(run);
    for (const child of children)
      void child.done.then(() => {
        if (!closing) void stop(true, true);
      });
    return {
      run,
      environment,
      caFile,
      certificate: resolve(directory, 'caddy/certificates/local/localhost/localhost.crt'),
      stop,
      ended,
      signal: cancelled.signal,
      services: children,
    };
  } catch (error) {
    await stop(true, true);
    throw error;
  }
}
export async function stopRun(id: string) {
  const run = await loadManifest(id),
    env = await readEnvironment(run);
  await requestStop(run, env.LOCAL_DEMO_CONTROL_KEY ?? '');
  for (let i = 0; i < 75; i++) {
    const updated = await loadManifest(id);
    if (updated.state === 'stopped' || updated.state === 'failed') return;
    await delay(200);
  }
  throw new DemoFailure(
    'The supervisor accepted stop but has not completed cleanup. Inspect its run logs.',
  );
}
