import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { parseEnv } from 'node:util';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { Client } from 'pg';
import { test } from 'node:test';
import { provisionLocal } from '../../database/provision-local';
import { sqlIdentifier } from '../../database/local-guards';
import { seedDemo } from '../../database/seeds/demo';
import { migrate } from '../../database/migration-runner';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { expectedMigrationCount } from '../helpers/schema';

test('local provision and atomic demo seed preserve existing targets and refuse reseeding', async () => {
  const adminUrl = process.env.RESTORE_ADMIN_DATABASE_URL ?? process.env.TEST_ADMIN_DATABASE_URL;
  assert.ok(adminUrl, 'Dedicated local test admin URL required');
  const suffix = randomUUID().replaceAll('-', '').slice(0, 16);
  const database = `fluentduo_handover_${suffix}_demo`;
  const envFile = `.env.handover-${suffix}.local`;
  const inputs = {
    NODE_ENV: 'development',
    ALLOW_LOCAL_PROVISION: 'true',
    LOCAL_ADMIN_DATABASE_URL: adminUrl,
    LOCAL_DATABASE_NAME: database,
    LOCAL_ENV_FILE: envFile,
  };
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  let created = false;
  let configuration: NodeJS.ProcessEnv = {};
  let manifestPath: string | undefined;
  try {
    await writeFile(envFile, 'existing-file-sentinel', { flag: 'wx' });
    await assert.rejects(provisionLocal(inputs), /EEXIST/);
    assert.equal(await readFile(envFile, 'utf8'), 'existing-file-sentinel');
    assert.equal(
      (await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [database])).rowCount,
      0,
    );
    await rm(envFile);
    assert.equal(await provisionLocal(inputs), envFile);
    created = true;
    configuration = parseEnv(await readFile(envFile, 'utf8'));
    const migratorUrl = configuration.MIGRATOR_DATABASE_URL;
    assert.ok(migratorUrl);
    assert.equal((await migrate(migratorUrl)).length, expectedMigrationCount);
    const db = new Client({ connectionString: migratorUrl });
    await db.connect();
    try {
      const hash = await new PasswordHasher().hash(randomBytes(24).toString('hex'));
      const id = randomUUID();
      await db.query('INSERT INTO users(id,email,password_hash,display_name) VALUES($1,$2,$3,$4)', [
        id,
        configuration.BOOTSTRAP_ADMIN_EMAIL,
        hash,
        'Local handover test administrator',
      ]);
      await db.query("INSERT INTO user_roles(user_id,role) VALUES($1,'admin')", [id]);
      const now = new Date();
      await mkdir('.data/demo', { recursive: true });
      manifestPath = `.data/demo/${database}.json`;
      await writeFile(manifestPath, 'existing-manifest-sentinel', { flag: 'wx' });
      await assert.rejects(seedDemo(configuration, now), /EEXIST/);
      assert.deepEqual(
        (await db.query('SELECT count(*)::int AS n FROM users')).rows,
        [{ n: 1 }],
        'Failed manifest creation must roll back all demo rows',
      );
      assert.deepEqual((await db.query('SELECT count(*)::int AS n FROM credit_entries')).rows, [
        { n: 0 },
      ]);
      assert.equal(await readFile(manifestPath, 'utf8'), 'existing-manifest-sentinel');
      await rm(manifestPath);
      const seeded = await seedDemo(configuration, now);
      manifestPath = seeded.manifestPath;
      assert.equal(seeded.manifest.enrollments.length, 2);
      assert.ok(Date.parse(seeded.manifest.future_from) >= now.getTime() + 86400000);
      const counts = await db.query<{
        users: number;
        lessons: number;
        assessments: number;
        credits: number;
      }>(
        'SELECT (SELECT count(*)::int FROM users) AS users,(SELECT count(*)::int FROM lessons) AS lessons,(SELECT count(*)::int FROM assessments) AS assessments,(SELECT count(*)::int FROM credit_entries) AS credits',
      );
      assert.deepEqual(counts.rows[0], { users: 5, lessons: 2, assessments: 6, credits: 4 });
      await assert.rejects(seedDemo(configuration), /only its bootstrap admin/);
      assert.deepEqual((await db.query('SELECT count(*)::int AS n FROM users')).rows, [{ n: 5 }]);
      await assert.rejects(provisionLocal(inputs), /Database already exists/);
      const runtimeUrl = configuration.DATABASE_URL;
      assert.ok(runtimeUrl);
      const runtime = new Client({ connectionString: runtimeUrl });
      await runtime.connect();
      try {
        assert.equal((await runtime.query('SELECT count(*)::int AS n FROM users')).rows[0].n, 5);
        await assert.rejects(
          runtime.query('CREATE TABLE must_not_be_allowed(id int)'),
          /permission denied/,
        );
        await assert.rejects(
          runtime.query('UPDATE credit_movements SET settlement_kind=NULL'),
          /permission denied/,
        );
      } finally {
        await runtime.end();
      }
    } finally {
      await db.end();
    }
  } finally {
    // Only resources created by this test can be removed, and only after all clients close.
    if (created && /^fluentduo_handover_[a-f0-9]{16}_demo$/.test(database)) {
      await admin.query(`DROP DATABASE ${sqlIdentifier(database)}`);
      for (const key of ['DATABASE_URL', 'MIGRATOR_DATABASE_URL']) {
        const value = configuration[key];
        if (value) {
          const role = new URL(value).username;
          if (!/^fd_[a-f0-9]{16}_(?:runtime|migrator)$/.test(role))
            throw new Error('Unexpected cleanup role');
          await admin.query(`DROP ROLE ${sqlIdentifier(role)}`);
        }
      }
    }
    await admin.end();
    if (manifestPath) await rm(manifestPath);
    await rm(envFile, { force: true });
  }
});
