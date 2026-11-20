import { strict as assert } from 'node:assert';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rm, rmdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { Client } from 'pg';
import { createBackup, restoreBackup } from '../../infra/backup/backup';
import { expectedMigrationCount, expectedPublicTables } from '../helpers/schema';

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
  const sourceDb = new Client({ connectionString: source });
  await sourceDb.connect();
  const admissionId = randomUUID();
  let created = false;
  try {
    const admission = (
      await sourceDb.query(
        `INSERT INTO admission_requests(id,kind,display_name,email,motivation,availability,request_key,request_hash)
       VALUES($1,'student','Backup learner',$2,'English for work','Weekday evenings',$3,$4)
       RETURNING id,kind,display_name,email,motivation,availability,status,request_key,request_hash`,
        [
          admissionId,
          `backup-${admissionId}@example.invalid`,
          randomUUID(),
          randomBytes(32).toString('hex'),
        ],
      )
    ).rows[0];
    const backup = await createBackup({ connectionString: source, destination: file, key, pgBin });
    assert.ok(backup.bytes > 36);
    assert.deepEqual(Object.keys(backup.verification.tables).sort(), expectedPublicTables);
    assert.equal(backup.verification.migrations.length, expectedMigrationCount);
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
    const restoredDb = new Client({ connectionString: target.href });
    await restoredDb.connect();
    try {
      assert.deepEqual(
        (
          await restoredDb.query(
            'SELECT id,kind,display_name,email,motivation,availability,status,request_key,request_hash FROM admission_requests WHERE id=$1',
            [admissionId],
          )
        ).rows[0],
        admission,
        'Admission content and retry identity must survive restore',
      );
    } finally {
      await restoredDb.end();
    }
    await assert.rejects(
      restoreBackup({ connectionString: target.href, source: file, key, pgBin }),
      /not empty/,
    );
  } finally {
    await sourceDb.query('DELETE FROM admission_requests WHERE id=$1', [admissionId]);
    await sourceDb.end();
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
