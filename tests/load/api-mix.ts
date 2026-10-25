import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { arch, cpus, platform, release, totalmem } from 'node:os';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { z } from 'zod';
import { loadConfig, LOAD_USERS, MAX_IN_FLIGHT } from './config';
import { loadFixture } from './fixture';
import { apiWorker } from './worker-client';
import { DatabaseTelemetry } from './telemetry';
import { contention, preflight, runPhase } from './workload';
import { sampleResources } from './resources';
import { summarize } from './statistics';
import { acceptance } from './acceptance';
import { AppError } from '../../apps/api/src/shared/errors/app-error';

function hostCpu() {
  const times = cpus().map((cpu) => cpu.times);
  return {
    idle: times.reduce((n, t) => n + t.idle, 0),
    total: times.reduce((n, t) => n + Object.values(t).reduce((a, b) => a + b, 0), 0),
  };
}
async function main() {
  const config = loadConfig(process.env);
  const started = new Date().toISOString();
  const source = {
    commit: execFileSync('git', ['rev-parse', 'HEAD'], {
      encoding: 'utf8',
      windowsHide: true,
    }).trim(),
    tracked_worktree_clean:
      execFileSync('git', ['status', '--porcelain'], {
        encoding: 'utf8',
        windowsHide: true,
      }).trim() === '',
  };
  const dependencyHash = createHash('sha256')
    .update(await readFile('package-lock.json'))
    .digest('hex');
  const versions: Record<string, string> = {};
  const apiRequire = createRequire(resolve('apps/api/package.json'));
  for (const name of ['tsx', 'pg', '@nestjs/core']) {
    const manifest: unknown = JSON.parse(
      await readFile(apiRequire.resolve(`${name}/package.json`), 'utf8'),
    );
    versions[name] = z.object({ version: z.string() }).parse(manifest).version;
  }
  const db = new DatabaseTelemetry(
    config.monitor.href,
    decodeURIComponent(config.runtime.username),
  );
  let worker: Awaited<ReturnType<typeof apiWorker>> | undefined;
  let sampler: ReturnType<typeof sampleResources> | undefined;
  let stage = 'fixture';
  try {
    await db.validate();
    const postgres = await db.environment();
    assert.equal(postgres?.fsync, 'on');
    assert.equal(postgres?.synchronous_commit, 'on');
    assert.equal(postgres?.full_page_writes, 'on');
    assert.equal(postgres?.track_activities, 'on');
    console.log(JSON.stringify({ phase: stage, profile: config.fullProfile ? 'BE-39' : 'SMOKE' }));
    const fixture = await loadFixture();
    const datasetFixture = await db.dataset();
    stage = 'worker';
    worker = await apiWorker({
      PATH: process.env.PATH ?? process.env.Path,
      SystemRoot: process.env.SystemRoot,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      DATABASE_URL: config.runtime.href,
      NODE_ENV: 'test',
      ALLOW_LOAD_TEST: 'true',
      APP_ORIGIN: fixture.origin,
      CSRF_SECRET: randomBytes(48).toString('hex'),
      APP_HOST: '127.0.0.1',
      DB_POOL_MAX: '10',
      TRUST_PROXY_HOPS: '0',
    });
    const users = [];
    for (const user of fixture.users)
      users.push({ ...user, client: await fixture.client(user.student, worker.base) });
    stage = 'preflight';
    await preflight(users);
    const race = await contention(users, fixture.future);
    stage = 'warmup';
    console.log(JSON.stringify({ phase: stage, seconds: config.warmup }));
    const warmup = await runPhase(users, fixture.future, config.warmup, config.rps);
    assert.equal(warmup.transportErrors, 0);
    assert.equal(summarize(warmup.samples).unexpected_http, 0);
    const datasetBefore = await db.dataset();
    const statsBefore = await db.totals();
    const hostBefore = hostCpu(),
      driverBefore = process.cpuUsage();
    const measuredAt = new Date().toISOString();
    await worker.request('reset');
    sampler = sampleResources(worker, db);
    stage = 'measurement';
    console.log(
      JSON.stringify({
        phase: stage,
        seconds: config.duration,
        rps: config.rps,
        users: LOAD_USERS,
      }),
    );
    const measured = await runPhase(users, fixture.future, config.duration, config.rps);
    const api = await worker.request('summary');
    const driver = process.cpuUsage(driverBefore),
      hostAfter = hostCpu();
    const resources = await sampler.stop();
    sampler = undefined;
    const statsAfter = await db.totals();
    const summary = summarize(measured.samples);
    const checks = acceptance(
      summary,
      measured.transportErrors,
      measured.planned,
      measured.elapsed_seconds,
      api.requests,
      config.rps,
    );
    stage = 'postflight';
    await preflight(users);
    const invariants = await db.invariants();
    const integrity = !!invariants && Object.values(invariants).every((n) => n === 0);
    const passed =
      checks.passed && integrity && resources.failures === 0 && resources.samples.length > 0;
    const report = {
      started_at: started,
      measurement_started_at: measuredAt,
      finished_at: new Date().toISOString(),
      source,
      profile: config.fullProfile ? 'BE-39' : 'SMOKE',
      verdict: config.fullProfile
        ? passed
          ? 'PASS'
          : 'FAIL'
        : passed
          ? 'SMOKE_PASS'
          : 'SMOKE_FAIL',
      environment: {
        node: process.version,
        tools: versions,
        platform: platform(),
        os_release: release(),
        architecture: arch(),
        cpu_model: cpus()[0]?.model,
        logical_cpus: cpus().length,
        host_ram_bytes: totalmem(),
        package_lock_sha256: dependencyHash,
        postgres,
      },
      workload: {
        authenticated_users: users.length,
        duration_seconds: config.duration,
        elapsed_seconds: measured.elapsed_seconds,
        target_rps: config.rps,
        planned_requests: measured.planned,
        max_in_flight: MAX_IN_FLIGHT,
        peak_in_flight: measured.peakInFlight,
        mix_target: { read: 70, secondary: 20, mutation: 10 },
        transport: 'HTTP loopback; real auth/session/CSRF/throttle; API in a separate process',
        warmup: {
          seconds: config.warmup,
          requests: warmup.samples.length,
          excluded_from_measurement: true,
        },
      },
      dataset: {
        fixture: datasetFixture,
        before_measurement: datasetBefore,
        after: await db.dataset(),
      },
      functional_checks: {
        students_checked: users.length,
        before_and_after: true,
        corrected_baseline: 45,
        latest: 70,
        delta: 25,
        private_draft_score: 97,
        plan_revision: 2,
        plan_items: 4,
        assignments: { assigned: 3, submitted: 2, reviewed: 1 },
        contention: race,
        invariants,
      },
      measurement: {
        ...summary,
        transport_errors: measured.transportErrors,
        api_server_ms: api.server_ms,
        checks,
      },
      resources: {
        sample_interval_ms: resources.interval_ms,
        sampling_errors: resources.failures,
        api_cpu_ms: api.cpu_ms,
        api_cpu_percent_one_core: (api.cpu_ms / api.elapsed_ms) * 100,
        api_cpu_percent_host_capacity: ((api.cpu_ms / api.elapsed_ms) * 100) / cpus().length,
        api_rss_peak_bytes: Math.max(
          api.rss_bytes,
          ...resources.samples.map((s) => s.api.rss_bytes),
        ),
        api_heap_peak_bytes: Math.max(
          api.heap_bytes,
          ...resources.samples.map((s) => s.api.heap_bytes),
        ),
        driver_cpu_ms: (driver.user + driver.system) / 1000,
        driver_rss_bytes: process.memoryUsage().rss,
        host_cpu_percent:
          100 * (1 - (hostAfter.idle - hostBefore.idle) / (hostAfter.total - hostBefore.total)),
        pool_max_total: Math.max(...resources.samples.map((s) => s.api.pool.total)),
        pool_max_waiting: Math.max(...resources.samples.map((s) => s.api.pool.waiting)),
        max_sampled_lock_waiters: Math.max(
          ...resources.samples.map((s) => s.database?.lock_waiters ?? 0),
        ),
        max_blocked_query_age_ms: Math.max(
          ...resources.samples.map((s) => s.database?.max_blocked_query_age_ms ?? 0),
        ),
        database_stats_before: statsBefore,
        database_stats_after: statsAfter,
        samples: resources.samples,
      },
      limits: [
        'Local shared host for API, driver and PostgreSQL; not VPS/public capacity or TLS latency.',
        '20 authenticated sessions; actual concurrency is reported, not assumed to be 20 constant requests.',
        'CPU is process user+system time; RSS/heap/pool/lock peaks are sampled every 2 seconds and can miss short spikes.',
        'Blocked query age is an upper bound proxy, not exact lock-wait duration. Zero sampled waiters does not prove zero waits.',
        'PostgreSQL cumulative stats include observer transactions and may flush asynchronously; no exact per-query cost inferred.',
        'Synthetic representative history, not a production-sized dataset; Clock injection only during fixture setup; measured API uses real time.',
      ],
    };
    await mkdir(dirname(config.output), { recursive: true });
    await writeFile(config.output, JSON.stringify(report, null, 2) + '\n');
    console.log(
      JSON.stringify({
        verdict: report.verdict,
        completed: summary.completed,
        read_p95_ms: summary.reads_ms.p95,
        unexpected_http: summary.unexpected_http,
        transport_errors: measured.transportErrors,
      }),
    );
    if (!passed) process.exitCode = 1;
  } catch (error) {
    await mkdir(dirname(config.output), { recursive: true });
    await writeFile(
      config.output,
      JSON.stringify(
        {
          profile: config.fullProfile ? 'BE-39' : 'SMOKE',
          verdict: 'HARNESS_FAILED',
          stage,
          source,
          error_type: error instanceof Error ? error.name : 'unknown',
          error_code: error instanceof AppError ? error.code : undefined,
          locations:
            error instanceof Error
              ? error.stack
                  ?.split('\n')
                  .filter((line) => line.trim().startsWith('at '))
                  .slice(0, 4)
              : undefined,
          started_at: started,
          finished_at: new Date().toISOString(),
        },
        null,
        2,
      ) + '\n',
    );
    throw error;
  } finally {
    if (sampler) await sampler.stop();
    if (worker) await worker.close();
    await db.close();
  }
}
void main().catch(() => {
  console.error('Load benchmark failed; inspect the local evidence stage (no credentials logged).');
  process.exitCode = 1;
});
