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
      .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/.test(name) && name < '0029_')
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

    assert.deepEqual(await migrate(target.href), [
      '0029_admission_pending_uniqueness.sql',
      '0030_learner_study_loop_and_vocab.sql',
    ]);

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

test('migration 0030 backfills lesson goal links, enforces weekly_study_goal_days bounds, review card integrity, deduplication, retired-plan safety, and append-only logs', async () => {
  const adminUrl = process.env.RESTORE_ADMIN_DATABASE_URL ?? process.env.TEST_ADMIN_DATABASE_URL;
  if (!adminUrl) throw new Error('Explicit test database administrator URL required');
  const suffix = randomUUID().replaceAll('-', '');
  const database = `fluentduo_migration_${suffix}_test`;
  const target = new URL(adminUrl);
  target.pathname = `/${database}`;
  const directory = resolve('.data', `migration-0030-test-${suffix}`);
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  let created = false;
  try {
    if (!/^fluentduo_migration_[a-f0-9]{32}_test$/.test(database))
      throw new Error('Unsafe test target');
    await admin.query(`CREATE DATABASE "${database}"`);
    created = true;
    await mkdir(directory, { recursive: true });
    const pre0030Migrations = (await readdir(resolve('database/migrations')))
      .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/.test(name) && name < '0030_')
      .sort();
    for (const name of pre0030Migrations) {
      await copyFile(resolve('database/migrations', name), resolve(directory, name));
    }
    await migrate(target.href, directory);

    const studentA = randomUUID();
    const studentB = randomUUID();
    const teacherId = randomUUID();
    const courseId = randomUUID();
    const enrollmentA = randomUUID();
    const enrollmentB = randomUUID();
    const prePlanId = randomUUID();
    const preGoalId = randomUUID();
    const preAvailId = randomUUID();
    const preLessonId = randomUUID();
    const preErrorId = randomUUID();
    const preTakeawayId = randomUUID();
    const preErrorCardId = randomUUID();
    const preTakeawayCardId = randomUUID();

    const preDb = new Client({ connectionString: target.href });
    await preDb.connect();
    try {
      await preDb.query(
        `INSERT INTO users(id,email,password_hash,display_name,must_change_password) VALUES
           ($1,$4,'h','Student A',FALSE),
           ($2,$5,'h','Student B',FALSE),
           ($3,$6,'h','Teacher',FALSE)`,
        [
          studentA,
          studentB,
          teacherId,
          `sa-${suffix}@example.invalid`,
          `sb-${suffix}@example.invalid`,
          `t-${suffix}@example.invalid`,
        ],
      );
      await preDb.query(
        `INSERT INTO user_roles(user_id,role) VALUES ($1,'student'),($2,'student'),($3,'teacher')`,
        [studentA, studentB, teacherId],
      );
      await preDb.query(`INSERT INTO student_profiles(user_id) VALUES ($1),($2)`, [
        studentA,
        studentB,
      ]);
      await preDb.query(`INSERT INTO teacher_profiles(user_id) VALUES ($1)`, [teacherId]);
      await preDb.query(
        `INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES ($1,$2,'IELTS Track',10,1000000)`,
        [courseId, `C-${suffix.slice(0, 8)}`],
      );
      await preDb.query(
        `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd)
         VALUES ($1,$3,$5,$6,'IELTS Track',10,1000000),($2,$4,$5,$6,'IELTS Track',10,1000000)`,
        [enrollmentA, enrollmentB, studentA, studentB, teacherId, courseId],
      );
      await preDb.query(
        `INSERT INTO learning_plans(id,enrollment_id,author_id,revision,goal,status,published_at)
         VALUES ($1,$2,$3,1,'Pre-0030 goal','published',CURRENT_TIMESTAMP - INTERVAL '10 days')`,
        [prePlanId, enrollmentA, teacherId],
      );
      await preDb.query(
        `INSERT INTO learning_plan_items(id,plan_id,sequence_no,skill,objective)
         VALUES ($1,$2,1,'writing','Pre-0030 objective')`,
        [preGoalId, prePlanId],
      );
      await preDb.query(
        `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at)
         VALUES ($1,$2,'2026-10-01T09:00:00Z','2026-10-01T10:00:00Z')`,
        [preAvailId, teacherId],
      );
      await preDb.query(
        `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,lesson_kind,ended_at)
         VALUES ($1,$2,$3,'2026-10-01T09:00:00Z','completed','regular','2026-10-01T10:00:00Z')`,
        [preLessonId, enrollmentA, preAvailId],
      );
      await preDb.query(`INSERT INTO lesson_learning_goals(lesson_id,item_id) VALUES ($1,$2)`, [
        preLessonId,
        preGoalId,
      ]);
      await preDb.query(
        `INSERT INTO lesson_notes(lesson_id,summary,strengths,improvements) VALUES ($1,'Sum','Good','Tense')`,
        [preLessonId],
      );
      await preDb.query(
        `INSERT INTO lesson_error_items(id,lesson_id,sequence_no,category,learner_expression,corrected_expression,explanation)
         VALUES ($1,$2,1,'grammar','pre bad','pre fixed','Use past tense')`,
        [preErrorId, preLessonId],
      );
      await preDb.query(
        `INSERT INTO lesson_takeaways(id,lesson_id,sequence_no,phrase,usage_note)
         VALUES ($1,$2,1,'pre takeaway','usage')`,
        [preTakeawayId, preLessonId],
      );
      await preDb.query(
        `INSERT INTO ai_practice_review_cards(id,enrollment_id,student_id,source_type,source_id,skill,category,prompt_front,answer_back,status)
         VALUES
           ($1,$3,$4,'lesson_error',$5,'writing','grammar','pre error','pre fixed','active'),
           ($2,$3,$4,'lesson_takeaway',$6,'speaking','vocabulary','pre takeaway','usage','active')`,
        [preErrorCardId, preTakeawayCardId, enrollmentA, studentA, preErrorId, preTakeawayId],
      );
    } finally {
      await preDb.end();
    }

    assert.deepEqual(await migrate(target.href), [
      '0030_learner_study_loop_and_vocab.sql',
      '0031_fsrs_review_cards.sql',
      '0032_ai_conversations.sql',
      '0033_learning_kanban.sql',
    ]);

    const db = new Client({ connectionString: target.href });
    await db.connect();
    try {
      const backfilled = (
        await db.query<{ id: string; learning_plan_item_id: string | null }>(
          `SELECT id,learning_plan_item_id FROM ai_practice_review_cards WHERE id = ANY($1::uuid[])`,
          [[preErrorCardId, preTakeawayCardId]],
        )
      ).rows;
      assert.equal(backfilled.length, 2);
      for (const row of backfilled) {
        assert.equal(row.learning_plan_item_id, preGoalId);
      }

      await db.query(`UPDATE learning_plans SET status='retired' WHERE id=$1`, [prePlanId]);

      // 1. weekly_study_goal_days defaults to 4 and rejects out-of-range values
      const defaultGoal = (
        await db.query<{ weekly_study_goal_days: number }>(
          'SELECT weekly_study_goal_days FROM student_profiles WHERE user_id=$1',
          [studentA],
        )
      ).rows[0]?.weekly_study_goal_days;
      assert.equal(defaultGoal, 4);

      for (const badDays of [0, 8]) {
        await assert.rejects(
          db.query('UPDATE student_profiles SET weekly_study_goal_days=$2 WHERE user_id=$1', [
            studentA,
            badDays,
          ]),
          (err: { code?: string }) => err.code === '23514',
        );
      }

      // 2. Learning plans: published plan on A, retired plan on A, published plan on B
      const publishedPlanA = randomUUID();
      const retiredPlanA = randomUUID();
      const publishedPlanB = randomUUID();
      const goalPublishedA = randomUUID();
      const goalRetiredA = randomUUID();
      const goalPublishedB = randomUUID();
      await db.query(
        `INSERT INTO learning_plans(id,enrollment_id,author_id,revision,goal,status,published_at) VALUES
           ($1,$4,$6,2,'Old goal','retired',CURRENT_TIMESTAMP - INTERVAL '5 days'),
           ($2,$4,$6,3,'Current goal','published',CURRENT_TIMESTAMP),
           ($3,$5,$6,1,'Other goal','published',CURRENT_TIMESTAMP)`,
        [retiredPlanA, publishedPlanA, publishedPlanB, enrollmentA, enrollmentB, teacherId],
      );
      await db.query(
        `INSERT INTO learning_plan_items(id,plan_id,sequence_no,skill,objective) VALUES
           ($1,$4,1,'speaking','Old retired objective'),
           ($2,$5,1,'speaking','Current speaking objective'),
           ($3,$6,1,'reading','Foreign enrollment objective')`,
        [
          goalRetiredA,
          goalPublishedA,
          goalPublishedB,
          retiredPlanA,
          publishedPlanA,
          publishedPlanB,
        ],
      );

      // 3. Reject cross-enrollment student_id or foreign goal
      await assert.rejects(
        db.query(
          `INSERT INTO ai_practice_review_cards(id,enrollment_id,student_id,source_type,source_id,skill,category,prompt_front,answer_back,status)
           VALUES ($1,$2,$3,'learner_saved',$1,'speaking','vocabulary','take off','cất cánh','active')`,
          [randomUUID(), enrollmentA, studentB],
        ),
        (err: { code?: string }) => err.code === '23514',
      );
      await assert.rejects(
        db.query(
          `INSERT INTO ai_practice_review_cards(id,enrollment_id,student_id,source_type,source_id,skill,category,prompt_front,answer_back,learning_plan_item_id,status)
           VALUES ($1,$2,$3,'learner_saved',$1,'reading','vocabulary','foreign phrase','meaning',$4,'active')`,
          [randomUUID(), enrollmentA, studentA, goalPublishedB],
        ),
        (err: { code?: string }) => err.code === '23514',
      );

      // 4. Reject inserting learner_saved attached to a retired plan goal
      await assert.rejects(
        db.query(
          `INSERT INTO ai_practice_review_cards(id,enrollment_id,student_id,source_type,source_id,skill,category,prompt_front,answer_back,learning_plan_item_id,status)
           VALUES ($1,$2,$3,'learner_saved',$1,'speaking','vocabulary','retired phrase','meaning',$4,'active')`,
          [randomUUID(), enrollmentA, studentA, goalRetiredA],
        ),
        (err: { code?: string }) => err.code === '23514',
      );

      // 5. Learner card insert + normalized duplicate rejection
      const learnerCardId = randomUUID();
      await db.query(
        `INSERT INTO ai_practice_review_cards(id,enrollment_id,student_id,source_type,source_id,skill,category,prompt_front,answer_back,learning_plan_item_id,status)
         VALUES ($1,$2,$3,'learner_saved',$1,'speaking','vocabulary','  Take   off  ','cất cánh / tháo bỏ',$4,'active')`,
        [learnerCardId, enrollmentA, studentA, goalPublishedA],
      );
      await assert.rejects(
        db.query(
          `INSERT INTO ai_practice_review_cards(id,enrollment_id,student_id,source_type,source_id,skill,category,prompt_front,answer_back,status)
           VALUES ($1,$2,$3,'learner_saved',$1,'speaking','vocabulary','take off','another meaning','active')`,
          [randomUUID(), enrollmentA, studentA],
        ),
        (err: { code?: string }) => err.code === '23505',
      );

      // 6. Retire the plan after creation -> reviewing/archiving existing card must STILL SUCCEED!
      await db.query(`UPDATE learning_plans SET status='retired' WHERE id=$1`, [publishedPlanA]);
      await db.query(
        `UPDATE ai_practice_review_cards
         SET leitner_box=2,repetitions=1,due_at=CURRENT_TIMESTAMP + INTERVAL '3 days',last_reviewed_at=CURRENT_TIMESTAMP,version=version+1
         WHERE id=$1`,
        [learnerCardId],
      );

      // Re-linking that card to another retired goal still fails
      await assert.rejects(
        db.query(
          `UPDATE ai_practice_review_cards SET learning_plan_item_id=$2,version=version+1 WHERE id=$1`,
          [learnerCardId, goalRetiredA],
        ),
        (err: { code?: string }) => err.code === '23514',
      );

      // 7. Synced card content immutability + sequential version bump check
      const syncedCardId = randomUUID();
      await db.query(
        `INSERT INTO ai_practice_review_cards(id,enrollment_id,student_id,source_type,source_id,skill,category,prompt_front,answer_back,status)
         VALUES ($1,$2,$3,'lesson_error',$4,'writing','grammar','I go yesterday','I went yesterday','active')`,
        [syncedCardId, enrollmentA, studentA, randomUUID()],
      );
      await assert.rejects(
        db.query(
          `UPDATE ai_practice_review_cards SET prompt_front='Edited',version=version+1 WHERE id=$1`,
          [syncedCardId],
        ),
        (err: { code?: string }) => err.code === '23514',
      );
      await assert.rejects(
        db.query(`UPDATE ai_practice_review_cards SET status='archived' WHERE id=$1`, [
          syncedCardId,
        ]),
        (err: { code?: string }) => err.code === '23514',
      );
      await db.query(
        `UPDATE ai_practice_review_cards SET status='archived',version=version+1 WHERE id=$1`,
        [syncedCardId],
      );

      // 8. Append-only ai_practice_review_logs integrity
      const logId = randomUUID();
      await assert.rejects(
        db.query(
          `INSERT INTO ai_practice_review_logs(id,card_id,enrollment_id,student_id,rating,recall_mode,previous_box,next_box,interval_days)
           VALUES ($1,$2,$3,$4,'good','cloze',1,2,3)`,
          [randomUUID(), learnerCardId, enrollmentB, studentA],
        ),
        (err: { code?: string }) => err.code === '23514',
      );
      await db.query(
        `INSERT INTO ai_practice_review_logs(id,card_id,enrollment_id,student_id,rating,recall_mode,previous_box,next_box,interval_days)
         VALUES ($1,$2,$3,$4,'good','cloze',1,2,3)`,
        [logId, learnerCardId, enrollmentA, studentA],
      );
      await assert.rejects(
        db.query(`UPDATE ai_practice_review_logs SET rating='easy' WHERE id=$1`, [logId]),
        (err: { code?: string }) => err.code === '23514',
      );
      await assert.rejects(
        db.query(`DELETE FROM ai_practice_review_logs WHERE id=$1`, [logId]),
        (err: { code?: string }) => err.code === '23514',
      );
    } finally {
      await db.end();
    }
  } finally {
    if (created && /^fluentduo_migration_[a-f0-9]{32}_test$/.test(database))
      await admin.query(`DROP DATABASE "${database}"`);
    await admin.end();
    await rm(directory, { recursive: true, force: true });
  }
});
