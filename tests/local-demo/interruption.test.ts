import assert from 'node:assert/strict';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { Client } from 'pg';
import { runBrowserSuite } from '../../scripts/local-demo/browser';
import { DemoFailure, freePort } from '../../scripts/local-demo/config';
import { loadManifest } from '../../scripts/local-demo/manifest';

async function letBootstrapFinishAndRelock(db: Client, migratorUrl: string) {
  const { rows } = await db.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
  const dbPid = rows[0]?.pid;
  assert.ok(dbPid, 'Advisory lock session PID is required');
  const gate = new Client({ connectionString: migratorUrl });
  await gate.connect();
  let lockRequest: Promise<unknown> | undefined;
  try {
    // Pause bootstrap-admin right before COMMIT so db queues for 741902312 ahead of seedDemo.
    await gate.query('BEGIN');
    await gate.query('LOCK TABLE audit_events IN SHARE MODE');
    await db.query('SELECT pg_advisory_unlock($1)', [741902312]);

    let blockedOnAudit = false;
    for (let i = 0; i < 500 && !blockedOnAudit; i++) {
      blockedOnAudit =
        (
          await gate.query(
            `SELECT 1 FROM pg_locks WHERE NOT granted AND locktype='relation' AND relation='audit_events'::regclass`,
          )
        ).rowCount === 1;
      if (!blockedOnAudit) await delay(10);
    }
    assert.equal(blockedOnAudit, true, 'Bootstrap must block on audit_events before committing');

    lockRequest = db.query('SELECT pg_advisory_lock($1)', [741902312]);
    let dbQueued = false;
    for (let i = 0; i < 500 && !dbQueued; i++) {
      dbQueued =
        (
          await gate.query(
            `SELECT 1 FROM pg_locks WHERE pid=$1 AND NOT granted AND locktype='advisory'`,
            [dbPid],
          )
        ).rowCount === 1;
      if (!dbQueued) await delay(10);
    }
    assert.equal(
      dbQueued,
      true,
      'Test session must queue for the advisory lock before bootstrap commits',
    );

    await gate.query('COMMIT');
    await lockRequest;
  } finally {
    await gate.query('ROLLBACK').catch(() => undefined);
    await gate.end().catch(() => undefined);
    await lockRequest?.catch(() => undefined);
  }
}

test(
  'interrupting database preparation stops the suite before starting API, Caddy or a browser',
  { timeout: 90000 },
  async () => {
    const directory = resolve('.data/local-demo');
    await mkdir(directory, { recursive: true });
    const existing = new Set(await readdir(directory));
    const execution = runBrowserSuite('capstone', process.env).then(
      () => null,
      (error: unknown) => error,
    );
    let db: Client | undefined, runId: string | undefined, migratorUrl: string | undefined;
    try {
      // Hold the real seed's advisory lock while no child command is running. The
      // suite must remember SIGINT across this async database operation, rather
      // than continue to launch services when preparation finishes.
      for (let i = 0; i < 500; i++) {
        runId = (await readdir(directory)).find(
          (name) => /^qa-\d+$/.test(name) && !existing.has(name),
        );
        if (runId) {
          const run = await loadManifest(runId).catch(() => undefined);
          const text = run ? await readFile(run.envFile, 'utf8').catch(() => null) : null;
          const values = text ? parseEnv(text) : null;
          if (values?.MIGRATOR_DATABASE_URL) {
            const candidate = new Client({ connectionString: values.MIGRATOR_DATABASE_URL });
            try {
              await candidate.connect();
              await candidate.query('SELECT pg_advisory_lock($1)', [741902312]);
              db = candidate;
              migratorUrl = values.MIGRATOR_DATABASE_URL;
              break;
            } catch {
              // The exclusive env file is written before provisioning creates its role/DB.
              await candidate.end();
            }
          }
        }
        await delay(20);
      }
      assert.ok(db && runId && migratorUrl, 'A newly owned run must reach database preparation');
      let waiting = false;
      for (let i = 0; i < 500; i++) {
        waiting =
          (
            await db.query(
              `SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event='advisory' AND query LIKE '%pg_advisory_xact_lock%'`,
            )
          ).rowCount === 1;
        if (waiting) {
          // Bootstrap uses the same lock; let it finish before blocking the seed.
          const bootstrapped =
            (await db.query("SELECT 1 FROM user_roles WHERE role='admin'")).rowCount === 1;
          if (bootstrapped) break;
          await letBootstrapFinishAndRelock(db, migratorUrl);
          waiting = false;
        }
        await delay(20);
      }
      assert.equal(waiting, true, 'Cancellation must occur during the blocked real seed');
      process.emit('SIGINT');
      await db.query('SELECT pg_advisory_unlock($1)', [741902312]);
      const failure = await execution;
      assert.ok(failure instanceof DemoFailure);
      assert.equal(failure.exitCode, 130);
      assert.equal((await loadManifest(runId)).state, 'prepared');
      await freePort(3001);
      await freePort(8444);
    } finally {
      if (db) {
        await db.query('SELECT pg_advisory_unlock_all()');
        await db.end();
      }
      await execution;
    }
  },
);
