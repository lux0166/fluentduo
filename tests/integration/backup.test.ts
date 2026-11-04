import { strict as assert } from 'node:assert';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rm, rmdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { Client } from 'pg';
import { createBackup, restoreBackup } from '../../infra/backup/backup';
import { drillRuntimeRestore } from '../../infra/production/runtime-restore';

test('encrypted PostgreSQL backup authenticates before restore and restores counts, migrations and ledger', async () => {
  const source = process.env.TEST_MIGRATOR_DATABASE_URL;
  const adminUrl = process.env.RESTORE_ADMIN_DATABASE_URL ?? process.env.TEST_ADMIN_DATABASE_URL;
  const pgBin = process.env.PG_BIN;
  if (!source || !adminUrl || !pgBin || !new URL(source).pathname.endsWith('_test'))
    throw new Error('Dedicated test database, restore admin URL and PG_BIN required');
  const suffix = randomUUID().replaceAll('-', '');
  const database = `fluentduo_${suffix}_restore_test`;
  const target = new URL(adminUrl);
  target.pathname = `/${database}`;
  const directory = resolve('.data', `backup-test-${suffix}`);
  await mkdir(directory, { recursive: true });
  const file = resolve(directory, 'snapshot.encrypted');
  const tampered = resolve(directory, 'tampered.encrypted');
  const key = randomBytes(32);
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  let created = false;
  try {
    const backup = await createBackup({ connectionString: source, destination: file, key, pgBin });
    assert.ok(backup.bytes > 36);
    assert.equal(Object.keys(backup.verification.tables).length, 45);
    assert.ok('learning_stage_progress' in backup.verification.tables);
    assert.ok('lesson_feedback' in backup.verification.tables);
    assert.ok('learning_improvement_cycles' in backup.verification.tables);
    assert.ok('learning_improvement_tasks' in backup.verification.tables);
    assert.ok('learning_improvement_closures' in backup.verification.tables);
    assert.ok('lesson_preparations' in backup.verification.tables);
    assert.ok('lesson_agendas' in backup.verification.tables);
    assert.ok('lesson_follow_up_actions' in backup.verification.tables);
    assert.equal(backup.verification.migrations.length, 12);
    const encrypted = await readFile(file);
    assert.notEqual(encrypted.subarray(0, 5).toString(), 'PGDMP');
    const invalid = new URL(target);
    invalid.port = '1';
    await assert.rejects(
      restoreBackup({ connectionString: invalid.href, source: file, key: randomBytes(32), pgBin }),
      /authentication failed/,
    );
    const byte = encrypted[30];
    assert.notEqual(byte, undefined);
    encrypted[30] = (byte ?? 0) ^ 1;
    await writeFile(tampered, encrypted);
    await assert.rejects(
      restoreBackup({ connectionString: invalid.href, source: tampered, key, pgBin }),
      /authentication failed/,
    );
    await assert.rejects(
      restoreBackup({ connectionString: source, source: file, key, pgBin }),
      /fresh dedicated/,
    );
    if (!/^fluentduo_[a-f0-9]{32}_restore_test$/.test(database))
      throw new Error('Unsafe test database name');
    await admin.query(`CREATE DATABASE "${database}"`);
    created = true;
    const restored = await restoreBackup({
      connectionString: target.href,
      source: file,
      key,
      pgBin,
    });
    assert.deepEqual(restored, backup.verification);
    await assert.rejects(
      restoreBackup({ connectionString: target.href, source: file, key, pgBin }),
      /not empty/,
    );
  } finally {
    // Only the fresh database created successfully by this test can reach this cleanup branch.
    if (created && /^fluentduo_[a-f0-9]{32}_restore_test$/.test(database))
      await admin.query(`DROP DATABASE "${database}"`);
    await admin.end();
    key.fill(0);
    await rm(file, { force: true });
    await rm(tampered, { force: true });
    await rmdir(directory);
  }
});

test('scheduled archive restores owner and runtime access on a dedicated database', async () => {
  const migratorUrl = process.env.TEST_MIGRATOR_DATABASE_URL;
  const runtimeUrl = process.env.TEST_DATABASE_URL;
  const adminUrl = process.env.RESTORE_ADMIN_DATABASE_URL ?? process.env.TEST_ADMIN_DATABASE_URL;
  const pgBin = process.env.PG_BIN;
  if (!migratorUrl || !runtimeUrl || !adminUrl || !pgBin)
    throw new Error('Dedicated runtime, migrator and maintenance test connections required');
  const maintenance = new URL(adminUrl);
  maintenance.pathname = '/postgres';
  const source = new URL(migratorUrl);
  if (
    !['localhost', '127.0.0.1', 'db'].includes(source.hostname) ||
    !source.pathname.endsWith('_test')
  )
    throw new Error('Dedicated PostgreSQL test database required');
  const suffix = randomUUID().replaceAll('-', '');
  const directory = resolve('.data', `backup-acl-${suffix}`);
  const database = `fluentduo_${suffix}_restore_test`;
  const file = resolve(directory, 'snapshot.encrypted');
  const key = randomBytes(32);
  await mkdir(directory);
  try {
    await assert.rejects(
      createBackup({ connectionString: migratorUrl, destination: file, key, pgBin, maxBytes: 64 }),
      /backup failed/,
    );
    await assert.rejects(readFile(file), { code: 'ENOENT' });
    const backup = await createBackup({
      connectionString: migratorUrl,
      destination: file,
      key,
      pgBin,
      maxBytes: 64 * 1024 * 1024,
    });
    const result = await drillRuntimeRestore({
      adminUrl: maintenance.href,
      migratorUrl,
      runtimeUrl,
      database,
      source: file,
      key,
      pgBin,
    });
    assert.deepEqual(result.verification, backup.verification);
    assert.ok(result.relations > Object.keys(result.verification.tables).length);
    const admin = new Client({ connectionString: maintenance.href });
    await admin.connect();
    try {
      const remaining = await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [database]);
      assert.equal(remaining.rowCount, 0);
    } finally {
      await admin.end();
    }
  } finally {
    key.fill(0);
    await rm(file, { force: true });
    await rmdir(directory);
  }
});
