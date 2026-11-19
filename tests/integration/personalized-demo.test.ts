import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { parseEnv } from 'node:util';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { Client } from 'pg';
import { test } from 'node:test';
import { provisionLocal } from '../../database/provision-local';
import { sqlIdentifier } from '../../database/local-guards';
import { seedPersonalizedDemo } from '../../database/seeds/personalized-demo';
import { migrate } from '../../database/migration-runner';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { expectedMigrationCount } from '../helpers/schema';

test('personalized preview seeds faithful snapshots and credit balances atomically without reseeding', async () => {
  const adminUrl = process.env.RESTORE_ADMIN_DATABASE_URL ?? process.env.TEST_ADMIN_DATABASE_URL;
  assert.ok(adminUrl, 'Dedicated local test admin URL required');
  const suffix = randomUUID().replaceAll('-', '').slice(0, 16);
  const database = `fluentduo_p16seed_${suffix}_demo`;
  const envFile = `.env.p16seed-${suffix}.local`;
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
      await assert.rejects(seedPersonalizedDemo(configuration, now), /EEXIST/);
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
      const seeded = await seedPersonalizedDemo(configuration, now);
      manifestPath = seeded.manifestPath;
      assert.ok(Date.parse(seeded.manifest.future_from) >= now.getTime() + 86400000);
      const m = seeded.manifest;
      assert.deepEqual(
        (
          await db.query(
            'SELECT (SELECT count(*)::int FROM users) AS users,(SELECT count(*)::int FROM enrollments) AS enrollments,(SELECT count(*)::int FROM submission_attempts) AS attempts,(SELECT count(*)::int FROM submission_attempt_reviews) AS reviews',
          )
        ).rows[0],
        { users: 4, enrollments: 1, attempts: 1, reviews: 1 },
      );
      assert.deepEqual(
        (
          await db.query(
            'SELECT sum(available_delta)::int AS available,sum(reserved_delta)::int AS reserved,sum(consumed_delta)::int AS consumed FROM credit_entries WHERE enrollment_id=$1',
            [m.enrollment_id],
          )
        ).rows[0],
        { available: 5, reserved: 1, consumed: 0 },
      );
      const submission = (
        await db.query(
          'SELECT s.version,s.score::int,s.reviewer_id,a.answer_text,r.feedback,a.imported AS attempt_imported,r.imported AS review_imported,r.source_version FROM submissions s JOIN submission_attempts a ON a.submission_id=s.id JOIN submission_attempt_reviews r ON r.attempt_id=a.id WHERE s.id=$1',
          [m.submission_id],
        )
      ).rows[0];
      assert.deepEqual(submission, {
        version: 2,
        score: 40,
        reviewer_id: m.accounts.teacher.id,
        answer_text: 'I suggest moving the meeting.',
        feedback: 'Cần bổ sung lý do và ví dụ cho đề xuất.',
        attempt_imported: false,
        review_imported: false,
        source_version: 2,
      });
      assert.deepEqual(
        (
          await db.query(
            'SELECT source_version,source_score::int,source_excerpt FROM learning_goal_evidence WHERE submission_id=$1',
            [m.submission_id],
          )
        ).rows[0],
        {
          source_version: 2,
          source_score: 40,
          source_excerpt: submission.answer_text + '\n' + submission.feedback,
        },
      );
      assert.equal(
        (
          await db.query(
            'SELECT count(*)::int AS n FROM assessment_scores WHERE assessment_id=$1 AND score=40',
            [m.baseline_assessment_id],
          )
        ).rows[0].n,
        4,
      );
      assert.equal(
        (
          await db.query(
            "SELECT count(*)::int AS n FROM lessons WHERE id=$1 AND status='scheduled' AND starts_at+interval '1 hour'<$2",
            [m.lesson_id, now],
          )
        ).rows[0].n,
        1,
      );
      assert.equal(
        (
          await db.query('SELECT count(*)::int AS n FROM assignments WHERE id=$1 AND due_at<$2', [
            m.assignment_id,
            now,
          ])
        ).rows[0].n,
        1,
      );
      assert.equal(
        (await db.query('SELECT count(*)::int AS n FROM submission_revision_requests')).rows[0].n,
        0,
      );
      assert.equal(
        (await db.query("SELECT count(*)::int AS n FROM users WHERE display_name ILIKE '%demo%'"))
          .rows[0].n,
        0,
      );
      await assert.rejects(seedPersonalizedDemo(configuration), /only its bootstrap admin/);
      assert.deepEqual((await db.query('SELECT count(*)::int AS n FROM users')).rows, [{ n: 4 }]);
      await assert.rejects(provisionLocal(inputs), /Database already exists/);
      const runtimeUrl = configuration.DATABASE_URL;
      assert.ok(runtimeUrl);
      const runtime = new Client({ connectionString: runtimeUrl });
      await runtime.connect();
      try {
        assert.equal((await runtime.query('SELECT count(*)::int AS n FROM users')).rows[0].n, 4);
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
    if (created && /^fluentduo_p16seed_[a-f0-9]{16}_demo$/.test(database)) {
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
