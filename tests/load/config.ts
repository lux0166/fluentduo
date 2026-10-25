import { resolve } from 'node:path';
import { localPostgres } from '../../database/local-guards';

export const LOAD_USERS = 20;
export const MAX_IN_FLIGHT = 20;
export const SAMPLE_INTERVAL_MS = 2000;
export function loadConfig(env: NodeJS.ProcessEnv) {
  if (env.NODE_ENV !== 'test' || env.ALLOW_LOAD_TEST !== 'true')
    throw new Error('Explicit test-only load opt-in required');
  const runtime = localPostgres(env.TEST_DATABASE_URL ?? '');
  const migrator = localPostgres(env.TEST_MIGRATOR_DATABASE_URL ?? '');
  const monitor = localPostgres(env.LOAD_MONITOR_DATABASE_URL ?? '');
  if (
    !/^\/fluentduo_load_[a-z0-9_]+_test$/.test(runtime.pathname) ||
    [migrator, monitor].some(
      (url) =>
        url.hostname !== runtime.hostname ||
        url.port !== runtime.port ||
        url.pathname !== runtime.pathname,
    )
  )
    throw new Error('Matching loopback fluentduo_load_*_test targets required');
  const duration = Number(env.LOAD_DURATION_SECONDS ?? 600);
  const warmup = Number(env.LOAD_WARMUP_SECONDS ?? 30);
  const rps = Number(env.LOAD_RPS ?? 10);
  if (
    ![duration, warmup, rps].every(Number.isInteger) ||
    duration < 1 ||
    duration > 600 ||
    warmup < 1 ||
    warmup > 60 ||
    rps < 1 ||
    rps > 20
  )
    throw new Error('Bounded duration, warm-up and rate required');
  const output = resolve(env.LOAD_REPORT_FILE ?? 'docs/evidence/local/api-load.json');
  if (
    !output.startsWith(resolve('docs/evidence/local') + '/') &&
    !output.startsWith(resolve('docs/evidence/local') + '\\')
  )
    throw new Error('Load evidence must remain in docs/evidence/local');
  return {
    runtime,
    migrator,
    monitor,
    duration,
    warmup,
    rps,
    output,
    fullProfile: duration === 600 && rps === 10 && warmup >= 30,
  };
}
