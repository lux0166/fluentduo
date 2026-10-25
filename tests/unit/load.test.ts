import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../load/config';
import { distribution, summarize } from '../load/statistics';
import type { Sample } from '../load/statistics';
import { acceptance } from '../load/acceptance';

const url = 'postgresql://fixture:unused@127.0.0.1/fluentduo_load_unit_test';
const env = {
  NODE_ENV: 'test',
  ALLOW_LOAD_TEST: 'true',
  TEST_DATABASE_URL: url,
  TEST_MIGRATOR_DATABASE_URL: url,
  LOAD_MONITOR_DATABASE_URL: url,
};
test('load guard refuses production, shared/remote/mismatched targets and unbounded profiles before connecting', () => {
  assert.equal(loadConfig(env).fullProfile, true);
  assert.equal(loadConfig({ ...env, LOAD_DURATION_SECONDS: '2' }).fullProfile, false);
  for (const patch of [
    { NODE_ENV: 'production' },
    { ALLOW_LOAD_TEST: 'false' },
    { TEST_DATABASE_URL: url.replace('fluentduo_load_unit_test', 'fluentduo_dev') },
    { LOAD_MONITOR_DATABASE_URL: url.replace('127.0.0.1', 'remote.example.invalid') },
    { TEST_MIGRATOR_DATABASE_URL: url.replace('unit_test', 'other_test') },
    { LOAD_MONITOR_DATABASE_URL: url + '?host=remote' },
    { LOAD_DURATION_SECONDS: '601' },
    { LOAD_WARMUP_SECONDS: '0' },
    { LOAD_RPS: 'NaN' },
    { LOAD_REPORT_FILE: '../api-load.json' },
  ])
    assert.throws(() => loadConfig({ ...env, ...patch }));
});
test('load metrics use nearest-rank percentiles and distinguish expected contention from unexpected 409/5xx', () => {
  assert.deepEqual(distribution([]), { count: 0, p50: null, p95: null, p99: null, max: null });
  const values = Array.from({ length: 100 }, (_, i) => 100 - i);
  assert.deepEqual(distribution(values), { count: 100, p50: 50, p95: 95, p99: 99, max: 100 });
  assert.equal(values[0], 100);
  const base: Sample = {
    kind: 'read',
    endpoint: 'progress',
    status: 200,
    expected: 200,
    ms: 100,
    arrival_ms: 110,
    dispatch_delay_ms: 10,
  };
  const result = summarize([
    base,
    { ...base, status: 409 },
    { ...base, status: 409, expected: 409 },
    { ...base, status: 500 },
  ]);
  assert.equal(result.expected_conflicts, 1);
  assert.equal(result.unexpected_http, 2);
  assert.equal(result.server_errors, 1);
  assert.equal(result.scheduled_arrival_ms.p95, 110);
});
test('load acceptance rejects slow reads, transport errors, missing arrivals and insufficient achieved throughput', () => {
  const base: Sample = {
    kind: 'read',
    endpoint: 'progress',
    status: 200,
    expected: 200,
    ms: 499,
    arrival_ms: 499,
    dispatch_delay_ms: 0,
  };
  const good = summarize(Array.from({ length: 100 }, () => base));
  assert.equal(acceptance(good, 0, 100, 10, 100, 10).passed, true);
  assert.equal(acceptance(summarize([{ ...base, ms: 500 }]), 0, 1, 0.1, 1, 10).passed, false);
  assert.equal(acceptance(good, 1, 101, 10, 101, 10).passed, true);
  assert.equal(acceptance(good, 2, 102, 10, 102, 10).passed, false);
  assert.equal(acceptance(good, 0, 101, 10, 100, 10).passed, false);
  assert.equal(acceptance(good, 0, 100, 11, 100, 10).passed, false);
});
