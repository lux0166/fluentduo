import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { test } from 'node:test';
import { parseEnv, promisify } from 'node:util';
import { Client } from 'pg';
import { z } from 'zod';
import { provisionLocal } from '../../database/provision-local';
import { migrate } from '../../database/migration-runner';
import { sqlIdentifier } from '../../database/local-guards';

test(
  'isolated load smoke exercises populated learning, real API worker, contention and telemetry without claiming full acceptance',
  { timeout: 120000 },
  async () => {
    const adminUrl = process.env.RESTORE_ADMIN_DATABASE_URL ?? process.env.TEST_ADMIN_DATABASE_URL;
    assert.ok(adminUrl);
    const suffix = randomUUID().replaceAll('-', '').slice(0, 16);
    const database = `fluentduo_load_${suffix}_test`;
    const envFile = `.env.load-${suffix}.local`;
    const output = `docs/evidence/local/load-smoke-${suffix}.json`;
    const admin = new Client({ connectionString: adminUrl });
    await admin.connect();
    let created = false;
    let configuration: NodeJS.ProcessEnv = {};
    try {
      await provisionLocal({
        NODE_ENV: 'test',
        ALLOW_LOCAL_PROVISION: 'true',
        LOCAL_ADMIN_DATABASE_URL: adminUrl,
        LOCAL_DATABASE_NAME: database,
        LOCAL_ENV_FILE: envFile,
      });
      created = true;
      configuration = parseEnv(await readFile(envFile, 'utf8'));
      assert.ok(configuration.MIGRATOR_DATABASE_URL);
      await migrate(configuration.MIGRATOR_DATABASE_URL);
      const monitor = new URL(adminUrl);
      monitor.pathname = `/${database}`;
      const runEnv = {
        ...process.env,
        NODE_ENV: 'test',
        ALLOW_LOAD_TEST: 'true',
        TEST_DATABASE_URL: configuration.DATABASE_URL,
        TEST_MIGRATOR_DATABASE_URL: configuration.MIGRATOR_DATABASE_URL,
        LOAD_MONITOR_DATABASE_URL: monitor.href,
        LOAD_DURATION_SECONDS: '2',
        LOAD_WARMUP_SECONDS: '1',
        LOAD_RPS: '10',
        LOAD_REPORT_FILE: output,
      };
      const run = () =>
        promisify(execFile)(process.execPath, ['--import', 'tsx', 'tests/load/api-mix.ts'], {
          env: runEnv,
          timeout: 90000,
          windowsHide: true,
          maxBuffer: 1024 * 1024,
        });
      try {
        await run();
      } catch {
        const details = await readFile(output, 'utf8').catch(
          () => 'Harness startup failed before writing evidence',
        );
        assert.fail(`Load smoke failed: ${details}`);
      }
      const evidence = z
        .object({
          verdict: z.literal('SMOKE_PASS'),
          profile: z.literal('SMOKE'),
          measurement: z.object({
            completed: z.literal(20),
            unexpected_http: z.literal(0),
            transport_errors: z.literal(0),
            api_server_ms: z.object({ count: z.literal(20) }),
          }),
          dataset: z.object({
            fixture: z.object({
              users: z.literal(41),
              lessons: z.literal(120),
              learning_plans: z.literal(60),
              assessments: z.literal(100),
              assessment_scores: z.literal(400),
              assessment_corrections: z.literal(20),
              assignments: z.literal(60),
              submissions: z.literal(40),
            }),
          }),
          resources: z.object({
            sampling_errors: z.literal(0),
            samples: z.array(z.unknown()).min(1),
          }),
          functional_checks: z.object({
            students_checked: z.literal(20),
            contention: z.object({ expected_slot_conflicts: z.literal(19) }),
          }),
        })
        .parse(JSON.parse(await readFile(output, 'utf8')));
      assert.equal(evidence.measurement.api_server_ms.count, 20);
      await assert.rejects(run(), 'A populated load database must never be silently reseeded');
      const db = new Client({ connectionString: monitor.href });
      await db.connect();
      try {
        assert.equal(
          (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM users')).rows[0]?.n,
          41,
        );
      } finally {
        await db.end();
      }
    } finally {
      if (created && /^fluentduo_load_[a-f0-9]{16}_test$/.test(database)) {
        await admin.query(`DROP DATABASE ${sqlIdentifier(database)}`);
        for (const key of ['DATABASE_URL', 'MIGRATOR_DATABASE_URL']) {
          const value = configuration[key];
          if (value) {
            const role = new URL(value).username;
            assert.match(role, /^fd_[a-f0-9]{16}_(?:runtime|migrator)$/);
            await admin.query(`DROP ROLE ${sqlIdentifier(role)}`);
          }
        }
      }
      await admin.end();
      await rm(envFile, { force: true });
      await rm(output, { force: true });
    }
  },
);
