import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, rm, rmdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { Client } from 'pg';
import { migrate } from '../../database/migration-runner';
import { expectedMigrationCount } from '../helpers/schema';

test('concurrent migration runners apply once; failed migration rolls back and applied checksum is immutable', async () => {
  const adminUrl = process.env.RESTORE_ADMIN_DATABASE_URL ?? process.env.TEST_ADMIN_DATABASE_URL;
  if (!adminUrl) throw new Error('Explicit test database administrator URL required');
  const suffix = randomUUID().replaceAll('-', '');
  const database = `fluentduo_migration_${suffix}_test`;
  const target = new URL(adminUrl);
  target.pathname = `/${database}`;
  const directory = resolve('.data', `migration-test-${suffix}`);
  const file = resolve(directory, '0099_atomic_probe.sql');
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  let created = false;
  try {
    if (!/^fluentduo_migration_[a-f0-9]{32}_test$/.test(database))
      throw new Error('Unsafe test target');
    await admin.query(`CREATE DATABASE "${database}"`);
    created = true;
    const applied = await Promise.all([migrate(target.href), migrate(target.href)]);
    assert.deepEqual(
      applied.map((a) => a.length).sort((a, b) => a - b),
      [0, expectedMigrationCount],
    );
    assert.deepEqual(await migrate(target.href), []);
    await mkdir(directory, { recursive: true });
    await writeFile(
      file,
      'CREATE TABLE migration_probe(id INTEGER PRIMARY KEY); INSERT INTO migration_probe(id) VALUES (1),(1);\n',
    );
    await assert.rejects(migrate(target.href, directory));
    const check = new Client({ connectionString: target.href });
    await check.connect();
    try {
      assert.equal(
        (
          await check.query<{ name: string | null }>(
            "SELECT to_regclass('public.migration_probe')::text AS name",
          )
        ).rows[0]?.name,
        null,
      );
      assert.equal(
        (await check.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM schema_migrations'))
          .rows[0]?.n,
        expectedMigrationCount,
      );
    } finally {
      await check.end();
    }
    await writeFile(file, 'CREATE TABLE migration_probe(id INTEGER PRIMARY KEY);\n');
    assert.deepEqual(await migrate(target.href, directory), ['0099_atomic_probe.sql']);
    await writeFile(
      file,
      'CREATE TABLE migration_probe(id INTEGER PRIMARY KEY); -- modified after apply\n',
    );
    await assert.rejects(migrate(target.href, directory), /Applied migration changed/);
  } finally {
    if (created && /^fluentduo_migration_[a-f0-9]{32}_test$/.test(database))
      await admin.query(`DROP DATABASE "${database}"`);
    await admin.end();
    await rm(file, { force: true });
    await rmdir(directory).catch(() => undefined);
  }
});
