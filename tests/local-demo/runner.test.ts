import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { Client } from 'pg';
import { runBrowserGroup } from '../../scripts/local-demo/browser';
import { freePort, runTarget } from '../../scripts/local-demo/config';
import { loadManifest, readEnvironment, runDirectory } from '../../scripts/local-demo/manifest';
import {
  prepareRun,
  startRun,
  stopRun,
  verifyRun,
  secureGet,
} from '../../scripts/local-demo/runtime';
import { expectedMigrationCount } from '../helpers/schema';

test('a real-clock HTTPS preview preserves state on restart, refuses altered snapshots and cleans its own failed services', async () => {
  const previewEnv = { ...process.env };
  delete previewEnv.FIRST_CONVERSATION_ENABLED;
  delete previewEnv.FIRST_CONVERSATION_ASSESSMENT_ENABLED;
  const run = await prepareRun('preview', previewEnv),
    target = runTarget(run.runId),
    env = await readEnvironment(run);
  const privateHash = () =>
    readFile(run.envFile).then((value) => createHash('sha256').update(value).digest('hex'));
  const originalHash = await privateHash(),
    db = new Client({ connectionString: env.MIGRATOR_DATABASE_URL }),
    marker = randomUUID();
  await db.connect();
  let active: Awaited<ReturnType<typeof startRun>> | undefined;
  try {
    assert.equal(run.migrations.length, expectedMigrationCount);
    assert.equal(run.clockFile, null);
    assert.equal(run.state, 'prepared');
    const course = (await db.query<{ id: string }>("SELECT id FROM courses WHERE code='WORK-06'"))
      .rows[0];
    assert.ok(course);
    assert.equal(env.FIRST_PURCHASE_COURSE_ID, course.id);
    assert.equal(env.FIRST_CONVERSATION_ENABLED, 'true');
    assert.equal(env.FIRST_CONVERSATION_ASSESSMENT_ENABLED, 'true');
    active = await startRun(run, process.env);
    assert.equal(active.environment.FLUENTDUO_QA_CLOCK, undefined);
    assert.equal(
      (await secureGet(run.origin, '/health/ready', await readFile(active.caFile))).status,
      200,
    );
    await db.query(
      "INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,'Restart marker',1,100000)",
      [marker, marker],
    );
    await stopRun(run.runId);
    await active.ended;
    assert.equal((await loadManifest(run.runId)).state, 'stopped');
    await freePort(target.apiPort);
    await freePort(target.httpsPort);
    active = await startRun(await loadManifest(run.runId), process.env);
    assert.equal((await db.query('SELECT id FROM courses WHERE id=$1', [marker])).rowCount, 1);
    assert.equal(await privateHash(), originalHash, 'Restart must not rotate credentials');
    const api = active.services[0];
    assert.ok(api);
    api.child.kill();
    await active.ended;
    assert.equal((await loadManifest(run.runId)).state, 'failed');
    await freePort(target.apiPort);
    await freePort(target.httpsPort);
    const indexPath = resolve(runDirectory(run.runId), 'web/index.html'),
      original = await readFile(indexPath);
    await writeFile(indexPath, 'altered snapshot');
    await assert.rejects(verifyRun(await loadManifest(run.runId)), /snapshot mismatch/);
    await writeFile(indexPath, original);
    const gatewayPath = resolve(runDirectory(run.runId), 'Caddyfile'),
      gateway = await readFile(gatewayPath);
    await writeFile(gatewayPath, 'altered proxy target');
    await assert.rejects(verifyRun(await loadManifest(run.runId)), /Gateway/);
    await writeFile(gatewayPath, gateway);
    const changed = { ...(await loadManifest(run.runId)), migrations: [] };
    await assert.rejects(verifyRun(changed), /schema/);
  } finally {
    await active?.stop();
    await db.end();
  }
});

test('committed runner executes real revision/reassessment browser cases and records each discovered case', async () => {
  const run = await prepareRun('qa', process.env),
    active = await startRun(run, process.env);
  try {
    const report = await runBrowserGroup(active, ['learning-cycles.spec.ts']);
    assert.equal(report.listed, 2);
    assert.equal(report.passed, 2);
    assert.equal(report.failed, 0);
    assert.deepEqual(report.missing, []);
  } finally {
    await active.stop();
  }
});
