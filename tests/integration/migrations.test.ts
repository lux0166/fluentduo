import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readdir, rm, rmdir, writeFile } from 'node:fs/promises';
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

test('migration 0029 reconciles duplicate active admission_requests before adding unique index', async () => {
  const adminUrl = process.env.RESTORE_ADMIN_DATABASE_URL ?? process.env.TEST_ADMIN_DATABASE_URL;
  if (!adminUrl) throw new Error('Explicit test database administrator URL required');
  const suffix = randomUUID().replaceAll('-', '');
  const database = `fluentduo_migration_${suffix}_test`;
  const target = new URL(adminUrl);
  target.pathname = `/${database}`;
  const directory = resolve('.data', `migration-0029-test-${suffix}`);
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  let created = false;
  try {
    if (!/^fluentduo_migration_[a-f0-9]{32}_test$/.test(database))
      throw new Error('Unsafe test target');
    await admin.query(`CREATE DATABASE "${database}"`);
    created = true;
    await mkdir(directory, { recursive: true });
    const allMigrations = (await readdir(resolve('database/migrations')))
      .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/.test(name) && !name.startsWith('0029_'))
      .sort();
    for (const name of allMigrations) {
      await copyFile(resolve('database/migrations', name), resolve(directory, name));
    }
    await migrate(target.href, directory);

    const db = new Client({ connectionString: target.href });
    await db.connect();
    const sOlderPendingId = randomUUID();
    const sNeedsInfoId = randomUUID();
    const sNewerPendingId = randomUUID();
    const tOlderPendingId = randomUUID();
    const tNewerPendingId = randomUUID();
    const sharedEmail = `dup-${suffix}@example.invalid`;
    try {
      await db.query(
        `INSERT INTO admission_requests(
           id,kind,display_name,email,motivation,availability,specialties,experience_years,status,request_key,request_hash,created_at
         ) VALUES
           ($1,'student','S Older',$6,'Learn English nicely','Evenings',NULL,NULL,'pending',$7,'h1','2026-10-01T00:00:00Z'),
           ($2,'student','S NeedsInfo',$6,'Learn English nicely','Evenings',NULL,NULL,'needs_information',$8,'h2','2026-10-02T00:00:00Z'),
           ($3,'student','S Newer',$6,'Learn English nicely','Evenings',NULL,NULL,'pending',$9,'h3','2026-10-03T00:00:00Z'),
           ($4,'tutor','T Older',$6,'Teach English clearly','Mornings','IELTS',3,'pending',$10,'h4','2026-10-01T00:00:00Z'),
           ($5,'tutor','T Newer',$6,'Teach English clearly','Mornings','IELTS',4,'pending',$11,'h5','2026-10-04T00:00:00Z')`,
        [
          sOlderPendingId,
          sNeedsInfoId,
          sNewerPendingId,
          tOlderPendingId,
          tNewerPendingId,
          sharedEmail,
          randomUUID(),
          randomUUID(),
          randomUUID(),
          randomUUID(),
          randomUUID(),
        ],
      );
    } finally {
      await db.end();
    }

    assert.deepEqual(await migrate(target.href), ['0029_admission_pending_uniqueness.sql']);

    const check = new Client({ connectionString: target.href });
    await check.connect();
    try {
      const rows = (
        await check.query<{
          id: string;
          status: string;
          version: number;
          reviewed_at: Date | null;
          review_note: string | null;
        }>(
          'SELECT id,status,version,reviewed_at,review_note FROM admission_requests WHERE email=$1',
          [sharedEmail],
        )
      ).rows;
      const byId = new Map(rows.map((r) => [r.id, r]));
      assert.equal(byId.get(sNeedsInfoId)?.status, 'needs_information');
      assert.equal(byId.get(sNeedsInfoId)?.version, 1);
      for (const closedId of [sOlderPendingId, sNewerPendingId, tOlderPendingId]) {
        const closed = byId.get(closedId);
        assert.equal(closed?.status, 'rejected');
        assert.equal(closed?.version, 2);
        assert.ok(closed?.reviewed_at instanceof Date);
        assert.ok(closed?.review_note?.includes('migration 0029'));
      }
      assert.equal(byId.get(tNewerPendingId)?.status, 'pending');
      assert.equal(byId.get(tNewerPendingId)?.version, 1);

      await assert.rejects(
        check.query(
          `INSERT INTO admission_requests(
             id,kind,display_name,email,motivation,availability,status,request_key,request_hash
           ) VALUES ($1,'student','Dup After',$2,'Learn more','Weekends','pending',$3,'h6')`,
          [randomUUID(), sharedEmail, randomUUID()],
        ),
        (err: { code?: string }) => err.code === '23505',
      );
    } finally {
      await check.end();
    }
  } finally {
    if (created && /^fluentduo_migration_[a-f0-9]{32}_test$/.test(database))
      await admin.query(`DROP DATABASE "${database}"`);
    await admin.end();
    await rm(directory, { recursive: true, force: true });
  }
});
