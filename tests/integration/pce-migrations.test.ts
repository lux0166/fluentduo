import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { Client } from 'pg';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';
import { migrate } from '../../database/migration-runner';
import { seedPceStarterContent } from '../../scripts/seed-pce-content-index';

const adminUrl = process.env.RESTORE_ADMIN_DATABASE_URL ?? process.env.TEST_ADMIN_DATABASE_URL;

test(
  'migrations 0077 & 0078 enforce PCE constraints, nullable Stage 1 enrollment/admission, GIN queries, backfill, and idempotent starter seeder',
  { skip: !adminUrl && 'TEST_ADMIN_DATABASE_URL or RESTORE_ADMIN_DATABASE_URL not configured' },
  async () => {
    assert.ok(adminUrl);
    const suffix = randomUUID().replaceAll('-', '');
    const database = `fluentduo_pce_mig_${suffix}_test`;
    const target = new URL(adminUrl);
    target.pathname = `/${database}`;
    const admin = new Client({ connectionString: adminUrl });
    await admin.connect();
    let created = false;
    const tempR2Dir = await mkdtemp(join(tmpdir(), 'fluentduo-pce-seed-int-'));

    try {
      if (!/^fluentduo_pce_mig_[a-f0-9]{32}_test$/.test(database)) {
        throw new Error('Unsafe test database name');
      }
      await admin.query(`CREATE DATABASE "${database}"`);
      created = true;

      const applied = await migrate(target.href);
      assert.ok(applied.includes('0077_pce_split_ai_and_curriculum.sql'));
      assert.ok(applied.includes('0078_learning_content_index_and_onboarding_modes.sql'));
      // Re-running migrate is a no-op
      assert.deepEqual(await migrate(target.href), []);

      const db = new Client({ connectionString: target.href });
      await db.connect();
      try {
        // 1. ai_runtime_settings split columns & timeout_ms up to 120000
        await db.query(
          `INSERT INTO ai_runtime_settings (
             id, fallback_model, reasoning_effort, audio_provider,
             audio_api_url, audio_model, audio_tts_model, audio_api_key_encrypted, timeout_ms
           ) VALUES (
             1, 'openai/gpt-4o-mini', 'medium', 'gemini_rest',
             'https://generativelanguage.googleapis.com', 'gemini-2.5-flash', 'gemini-2.5-flash-tts',
             'enc:v1:stub', 120000
           )`,
        );
        await assert.rejects(
          db.query('UPDATE ai_runtime_settings SET timeout_ms = 120001 WHERE id = 1'),
          (err: { code?: string }) => err.code === '23514',
        );
        await assert.rejects(
          db.query("UPDATE ai_runtime_settings SET reasoning_effort = 'extreme' WHERE id = 1"),
          (err: { code?: string }) => err.code === '23514',
        );
        await assert.rejects(
          db.query("UPDATE ai_runtime_settings SET audio_provider = 'openrouter' WHERE id = 1"),
          (err: { code?: string }) => err.code === '23514',
        );

        // 2. Seed users, teacher, course, enrollment, learning_plan
        const studentA = randomUUID();
        const studentB = randomUUID();
        const teacherId = randomUUID();
        const courseId = randomUUID();
        const enrollmentId = randomUUID();
        const planId = randomUUID();
        await db.query(
          `INSERT INTO users(id, email, password_hash, display_name, must_change_password) VALUES
             ($1, $4, 'h', 'Student A', FALSE),
             ($2, $5, 'h', 'Student B', FALSE),
             ($3, $6, 'h', 'Teacher T', FALSE)`,
          [
            studentA,
            studentB,
            teacherId,
            `pce-a-${suffix}@example.invalid`,
            `pce-b-${suffix}@example.invalid`,
            `pce-t-${suffix}@example.invalid`,
          ],
        );
        await db.query(`INSERT INTO student_profiles(user_id) VALUES ($1), ($2)`, [
          studentA,
          studentB,
        ]);
        await db.query(`INSERT INTO teacher_profiles(user_id) VALUES ($1)`, [teacherId]);
        await db.query(
          `INSERT INTO courses(id, code, title, package_units, price_vnd) VALUES ($1, $2, 'PCE Track', 12, 1200000)`,
          [courseId, `PCE-${suffix.slice(0, 8)}`],
        );
        await db.query(
          `INSERT INTO enrollments(id, student_id, mentor_id, course_id, course_title_snapshot, package_units_snapshot, agreed_price_vnd)
           VALUES ($1, $2, $3, $4, 'PCE Track', 12, 1200000)`,
          [enrollmentId, studentA, teacherId, courseId],
        );
        const enrRow = await db.query<{ auto_release_remedial: boolean }>(
          'SELECT auto_release_remedial FROM enrollments WHERE id = $1',
          [enrollmentId],
        );
        assert.equal(enrRow.rows[0]?.auto_release_remedial, false);
        await db.query('UPDATE enrollments SET auto_release_remedial = TRUE WHERE id = $1', [
          enrollmentId,
        ]);

        await db.query(
          `INSERT INTO learning_plans(id, enrollment_id, author_id, revision, goal, status, published_at)
           VALUES ($1, $2, $3, 1, 'Module 1 goal', 'published', CURRENT_TIMESTAMP)`,
          [planId, enrollmentId, teacherId],
        );

        // 3. first_conversation_sessions allows admission_id = NULL for multiple students + policy_skip
        await db.query(
          `INSERT INTO first_conversation_sessions(student_id, admission_id, assessment_mode, policy_skip_reason, ai_profile_summary)
           VALUES
             ($1, NULL, 'policy_skip', 'Certified IELTS 7.0', '{"summary":"Strong reading"}'::jsonb),
             ($2, NULL, 'quick', NULL, NULL)`,
          [studentA, studentB],
        );
        await assert.rejects(
          db.query(
            `UPDATE first_conversation_sessions SET assessment_mode = 'invalid_mode' WHERE student_id = $1`,
            [studentA],
          ),
          (err: { code?: string }) => err.code === '23514',
        );

        // 4. curriculum_frameworks allows enrollment_id = NULL (Stage 1) and enforces status CHECK
        const frameworkId = randomUUID();
        await db.query(
          `INSERT INTO curriculum_frameworks(
             id, student_id, enrollment_id, assessment_mode, status, entry_cefr, target_cefr,
             learner_profile_json, roadmap_json, validation_report_json, provenance
           ) VALUES (
             $1, $2, NULL, 'full', 'draft_preview', 'A2', 'B1',
             '{"gaps":["listening"]}'::jsonb, '{"modules":[]}'::jsonb, '{"passed":true}'::jsonb, 'ai_live'
           )`,
          [frameworkId, studentA],
        );
        await assert.rejects(
          db.query(`UPDATE curriculum_frameworks SET status = 'published_bad' WHERE id = $1`, [
            frameworkId,
          ]),
          (err: { code?: string }) => err.code === '23514',
        );

        // 5. curriculum_modules, curriculum_lessons, learning_packages, learning_package_items
        const moduleId = randomUUID();
        await db.query(
          `INSERT INTO curriculum_modules(id, framework_id, module_index, title, target_cefr, synced_plan_id)
           VALUES ($1, $2, 1, 'Module 1: Everyday Listening', 'B1', $3)`,
          [moduleId, frameworkId, planId],
        );
        await assert.rejects(
          db.query(
            `INSERT INTO curriculum_modules(id, framework_id, module_index, title, target_cefr)
             VALUES ($1, $2, 1, 'Duplicate index', 'B1')`,
            [randomUUID(), frameworkId],
          ),
          (err: { code?: string }) => err.code === '23505',
        );

        const lessonId = randomUUID();
        await db.query(
          `INSERT INTO curriculum_lessons(id, module_id, lesson_index, title)
           VALUES ($1, $2, 1, 'Lesson 1: Office Standup')`,
          [lessonId, moduleId],
        );

        // 6. Verify 0078 backfilled the 3 published exam_papers from 0066 into learning_content_index
        const backfilledPapers = await db.query<{ id: string; cefr_level: string }>(
          `SELECT id, cefr_level
           FROM learning_content_index
           WHERE source_kind = 'exam_paper'
             AND review_status = 'verified'
             AND skills && ARRAY['reading']::text[]`,
        );
        assert.equal(backfilledPapers.rows.length, 3);

        // Verify learning_package_items FK ON DELETE SET NULL
        const packageId = randomUUID();
        const itemId = randomUUID();
        const customContentId = randomUUID();
        await db.query(
          `INSERT INTO learning_content_index(id, source_kind, title, cefr_level, skills, topics)
           VALUES ($1, 'r2_asset', 'Temp asset', 'B1', ARRAY['reading']::text[], ARRAY['workplace']::text[])`,
          [customContentId],
        );
        await db.query(
          `INSERT INTO learning_packages(
             id, student_id, enrollment_id, framework_id, module_id, lesson_id,
             stage, package_type, title, content_json, provenance, validation_report_json, review_status
           ) VALUES (
             $1, $2, NULL, $3, $4, $5,
             'stage_1_roadmap', 'syllabus', 'Roadmap Preview', '{}'::jsonb, 'hybrid', '{"passed":true}'::jsonb, 'preview_only'
           )`,
          [packageId, studentA, frameworkId, moduleId, lessonId],
        );
        await db.query(
          `INSERT INTO learning_package_items(id, package_id, content_index_id, item_order, item_kind, source_origin, payload_json)
           VALUES ($1, $2, $3, 1, 'reading', 'retrieved', '{}'::jsonb)`,
          [itemId, packageId, customContentId],
        );
        await db.query('DELETE FROM learning_content_index WHERE id = $1', [customContentId]);
        const orphanedItem = await db.query<{ content_index_id: string | null }>(
          'SELECT content_index_id FROM learning_package_items WHERE id = $1',
          [itemId],
        );
        assert.equal(orphanedItem.rows[0]?.content_index_id, null);

        // 7. Run seedPceStarterContent twice idempotently with local R2 storage
        const storage = new R2StorageService(
          new AppConfig({
            NODE_ENV: 'test',
            APP_ORIGIN: 'https://fluentduo.test',
            DATABASE_URL: target.href,
            CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
            R2_STORAGE_MODE: 'local',
            R2_LOCAL_DIR: tempR2Dir,
            R2_KEY_PREFIX: 'pce-int',
          }),
        );
        const firstSeed = await seedPceStarterContent(db, storage);
        assert.ok(firstSeed.seededCount >= 12);
        assert.ok(firstSeed.audioUploadedCount >= 4);
        const secondSeed = await seedPceStarterContent(db, storage);
        assert.equal(secondSeed.seededCount, firstSeed.seededCount);

        const indexedR2Assets = await db.query<{ total: number }>(
          `SELECT COUNT(*)::int AS total FROM learning_content_index WHERE source_kind = 'r2_asset' AND review_status = 'verified'`,
        );
        assert.equal(indexedR2Assets.rows[0]?.total, firstSeed.seededCount);

        // GIN query by cefr_level + skills + review_status
        const b1Reading = await db.query<{ id: string }>(
          `SELECT id FROM learning_content_index
           WHERE cefr_level = 'B1' AND review_status = 'verified' AND skills && ARRAY['reading']::text[]`,
        );
        assert.ok(b1Reading.rows.length >= 2);
      } finally {
        await db.end();
      }
    } finally {
      if (created && /^fluentduo_pce_mig_[a-f0-9]{32}_test$/.test(database)) {
        await admin.query(`DROP DATABASE "${database}"`);
      }
      await admin.end();
      await rm(tempR2Dir, { recursive: true, force: true });
    }
  },
);

test(
  'migration 0078 backfills shared teaching_resources with normalized CEFR levels and skips private resources',
  { skip: !adminUrl && 'TEST_ADMIN_DATABASE_URL or RESTORE_ADMIN_DATABASE_URL not configured' },
  async () => {
    assert.ok(adminUrl);
    const suffix = randomUUID().replaceAll('-', '');
    const database = `fluentduo_pce_mig_${suffix}_test`;
    const target = new URL(adminUrl);
    target.pathname = `/${database}`;
    const admin = new Client({ connectionString: adminUrl });
    await admin.connect();
    let created = false;
    const preDir = await mkdtemp(join(tmpdir(), 'fluentduo-pre0078-'));

    try {
      if (!/^fluentduo_pce_mig_[a-f0-9]{32}_test$/.test(database)) {
        throw new Error('Unsafe test database name');
      }
      await admin.query(`CREATE DATABASE "${database}"`);
      created = true;
      await mkdir(preDir, { recursive: true });
      const pre0078 = (await readdir(resolve('database/migrations')))
        .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/.test(name) && name < '0078_')
        .sort();
      for (const name of pre0078) {
        await copyFile(resolve('database/migrations', name), join(preDir, name));
      }
      await migrate(target.href, preDir);

      const ownerId = randomUUID();
      const sharedNullCefrId = randomUUID();
      const sharedRangeCefrId = randomUUID();
      const privateResId = randomUUID();

      const preDb = new Client({ connectionString: target.href });
      await preDb.connect();
      try {
        await preDb.query(
          `INSERT INTO users(id, email, password_hash, display_name, must_change_password)
           VALUES ($1, $2, 'h', 'Teacher Lib', FALSE)`,
          [ownerId, `lib-${suffix}@example.invalid`],
        );
        await preDb.query(
          `INSERT INTO teaching_resources(id, owner_id, visibility, kind, title, skill, cefr_level, content_json)
           VALUES
             ($1, $4, 'shared_center', 'worksheet', 'Shared Null CEFR Worksheet', 'reading', NULL, '{"summary":"General reading drills"}'::jsonb),
             ($2, $4, 'shared_center', 'lesson_material', 'Shared B1-B2 Bridge Material', 'speaking', 'b1-b2', '{"description":"Roleplay cards"}'::jsonb),
             ($3, $4, 'private', 'worksheet', 'Private Teacher Draft', 'writing', 'B2', '{}'::jsonb)`,
          [sharedNullCefrId, sharedRangeCefrId, privateResId, ownerId],
        );
      } finally {
        await preDb.end();
      }

      const newlyApplied = await migrate(target.href);
      assert.deepEqual(newlyApplied, ['0078_learning_content_index_and_onboarding_modes.sql']);

      const db = new Client({ connectionString: target.href });
      await db.connect();
      try {
        const indexed = await db.query<{
          source_id: string;
          cefr_level: string;
          skills: string[];
          topics: string[];
        }>(
          `SELECT source_id, cefr_level, skills, topics
           FROM learning_content_index
           WHERE source_kind = 'teaching_resource'`,
        );
        const bySource = new Map(indexed.rows.map((r) => [r.source_id, r]));
        assert.equal(bySource.size, 2);
        assert.equal(bySource.get(sharedNullCefrId)?.cefr_level, 'B1');
        assert.deepEqual(bySource.get(sharedNullCefrId)?.skills, ['reading']);
        assert.equal(bySource.get(sharedRangeCefrId)?.cefr_level, 'B1');
        assert.deepEqual(bySource.get(sharedRangeCefrId)?.topics, ['lesson_material']);
        assert.equal(bySource.has(privateResId), false);
      } finally {
        await db.end();
      }
    } finally {
      if (created && /^fluentduo_pce_mig_[a-f0-9]{32}_test$/.test(database)) {
        await admin.query(`DROP DATABASE "${database}"`);
      }
      await admin.end();
      await rm(preDir, { recursive: true, force: true });
    }
  },
);
