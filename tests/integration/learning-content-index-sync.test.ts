import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { Client } from 'pg';

const execFileAsync = promisify(execFile);
import {
  buildDefaultRubricForQuestion,
  normalizeApprovedLicense,
} from '../../apps/api/src/modules/exams/content-validation.policy';
import { ExamsRepository } from '../../apps/api/src/modules/exams/exams.repository';
import {
  hasLearningContentIndexTable,
  syncAllPublishedExamPapersToLearningContentIndex,
  type LearningContentIndexSyncResult,
} from '../../apps/api/src/modules/exams/learning-content-index-sync';
import {
  persistPracticeBank,
  preparePracticeBank,
  uploadPracticeBank,
} from '../../apps/api/src/modules/exams/practice-bank-import';
import { Database } from '../../apps/api/src/shared/database/database';
import { sha256Hex } from '../../apps/api/src/shared/storage/r2-sigv4';
import { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';
import { migrate } from '../../database/migration-runner';
import { testApp } from '../helpers/test-app';

function makeMinimalValidWav(): Buffer {
  const buf = Buffer.alloc(64);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(56, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(20, 40);
  return buf;
}

function makeMinimalValidJpeg(): Buffer {
  return Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
    0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
  ]);
}

const LEARNING_CONTENT_INDEX_DDL = `
CREATE TABLE IF NOT EXISTS learning_content_index (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_kind TEXT NOT NULL
        CHECK (source_kind IN ('exam_paper', 'teaching_resource', 'r2_asset')),
    source_id UUID NULL,
    r2_key TEXT NULL,
    mime_type TEXT NOT NULL DEFAULT 'application/json'
        CHECK (char_length(btrim(mime_type)) BETWEEN 1 AND 128),
    title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 240),
    summary TEXT NOT NULL DEFAULT '' CHECK (char_length(summary) <= 1000),
    cefr_level TEXT NOT NULL
        CHECK (cefr_level IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
    skills TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    topics TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    license TEXT NOT NULL DEFAULT 'FluentDuo-Internal'
        CHECK (char_length(btrim(license)) BETWEEN 1 AND 80),
    source_metadata JSONB NULL
        CHECK (source_metadata IS NULL OR jsonb_typeof(source_metadata) = 'object'),
    validation_summary JSONB NULL
        CHECK (validation_summary IS NULL OR jsonb_typeof(validation_summary) = 'object'),
    review_status TEXT NOT NULL DEFAULT 'verified'
        CHECK (review_status IN ('verified', 'draft', 'retired')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS learning_content_index_retrieval_idx
    ON learning_content_index (cefr_level, review_status, created_at DESC);

CREATE INDEX IF NOT EXISTS learning_content_index_skills_gin_idx
    ON learning_content_index USING GIN (skills);

CREATE INDEX IF NOT EXISTS learning_content_index_topics_gin_idx
    ON learning_content_index USING GIN (topics);

CREATE UNIQUE INDEX IF NOT EXISTS learning_content_index_source_unique_idx
    ON learning_content_index (source_kind, source_id)
    WHERE source_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS learning_content_index_r2_key_idx
    ON learning_content_index (r2_key)
    WHERE r2_key IS NOT NULL;

GRANT SELECT ON learning_content_index TO app_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON learning_content_index TO app_writer;
`;

interface ContentIndexRow {
  id: string;
  source_kind: string;
  source_id: string | null;
  r2_key: string | null;
  mime_type: string;
  title: string;
  summary: string;
  cefr_level: string;
  skills: string[];
  topics: string[];
  license: string;
  source_metadata: Record<string, unknown> | null;
  validation_summary: Record<string, unknown> | null;
  review_status: string;
  updated_at: Date;
}

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? process.env.RESTORE_ADMIN_DATABASE_URL;

test(
  'practice bank import/publish safely skips content index sync on pre-0078 databases without learning_content_index',
  { skip: !adminUrl && 'TEST_ADMIN_DATABASE_URL or RESTORE_ADMIN_DATABASE_URL not configured' },
  async (t) => {
    assert.ok(adminUrl);
    assert.ok(process.env.TEST_DATABASE_URL);
    assert.ok(process.env.TEST_MIGRATOR_DATABASE_URL);

    const suffix = randomUUID().replaceAll('-', '');
    const database = `fluentduo_lci_pre_${suffix}_test`;
    const r2Dir = await mkdtemp(join(tmpdir(), 'fluentduo-lci-pre0078-'));
    const preDir = await mkdtemp(join(tmpdir(), 'fluentduo-lci-pre0078-mig-'));
    t.after(() => rm(r2Dir, { force: true, recursive: true }));
    t.after(() => rm(preDir, { force: true, recursive: true }));

    const admin = new Client({ connectionString: adminUrl });
    await admin.connect();
    let created = false;
    const adminTargetUrl = new URL(adminUrl);
    adminTargetUrl.pathname = `/${database}`;
    const runtimeUrl = new URL(process.env.TEST_DATABASE_URL);
    runtimeUrl.pathname = `/${database}`;

    try {
      if (!/^fluentduo_lci_pre_[a-f0-9]{32}_test$/.test(database)) {
        throw new Error('Unsafe ephemeral test database name');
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
      await migrate(adminTargetUrl.href, preDir);

      const grantClient = new Client({ connectionString: adminTargetUrl.href });
      await grantClient.connect();
      try {
        await grantClient.query('GRANT USAGE ON SCHEMA public TO app_reader, app_writer');
        if (/^[a-z0-9_]+$/.test(runtimeUrl.username)) {
          await grantClient.query(
            `GRANT CONNECT ON DATABASE "${database}" TO "${runtimeUrl.username}"`,
          );
        }
      } finally {
        await grantClient.end();
      }

      const ctx = await testApp(
        {
          ...process.env,
          TEST_DATABASE_URL: runtimeUrl.href,
          TEST_MIGRATOR_DATABASE_URL: adminTargetUrl.href,
        },
        {
          R2_STORAGE_MODE: 'local',
          R2_LOCAL_DIR: r2Dir,
          AI_EXECUTION_MODE: 'fixture',
        },
      );
      try {
        const db = ctx.app.get(Database);
        const repo = ctx.app.get(ExamsRepository);
        const storage = ctx.app.get(R2StorageService);

        const hasTable = await hasLearningContentIndexTable(db);
        assert.equal(hasTable, false, 'Pre-0078 DB should not have learning_content_index');

        const paperId = randomUUID();
        const qId = randomUUID();
        const manifest = {
          schema_version: 2,
          papers: [
            {
              id: paperId,
              title: 'Pre-0078 Graceful Skip Paper',
              summary:
                'Verifies persistPracticeBank does not fail when learning_content_index is absent.',
              exam_track: 'cefr',
              cefr_level: 'B1',
              duration_minutes: 15,
              pass_percent: 70,
              is_timed: false,
              topics: ['daily_routine'],
              source: {
                publisher: 'FluentDuo Academic Team',
                title: 'Graceful Skip Fixture',
                license: 'FluentDuo-Internal',
                usage: 'Integration test fixture',
                verified_on: '2026-12-04',
              },
              questions: [
                {
                  id: qId,
                  skill: 'reading',
                  question_type: 'short_answer',
                  passage: 'The library opens at eight every weekday morning.',
                  prompt: 'At what hour does the library open on weekdays?',
                  options: [],
                  correct_answer: 'eight',
                  explanation: 'The first sentence states eight.',
                  points: 1,
                },
              ],
            },
          ],
        };

        const uploaded = await uploadPracticeBank(storage, preparePracticeBank(manifest));
        let capturedSync: LearningContentIndexSyncResult | null = null;
        const changed = await db.transaction((tx) =>
          persistPracticeBank(tx, repo, uploaded, 'published', null, {
            onContentIndexSync: (res) => {
              capturedSync = res;
            },
          }),
        );
        assert.deepEqual(changed, [paperId]);
        assert.deepEqual(capturedSync, { skipped: true, synced: 0, retired: 0 });

        const fullSync = await syncAllPublishedExamPapersToLearningContentIndex(db);
        assert.deepEqual(fullSync, { skipped: true, synced: 0, retired: 0 });
      } finally {
        await ctx.close();
      }
    } finally {
      if (created && /^fluentduo_lci_pre_[a-f0-9]{32}_test$/.test(database)) {
        await admin.query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
          [database],
        );
        await admin.query(`DROP DATABASE "${database}"`);
      }
      await admin.end();
    }
  },
);

test(
  'practice:import, admin-practice-bank publish, attachment mutations, and library teacher papers stay atomically synced with learning_content_index',
  { skip: !adminUrl && 'TEST_ADMIN_DATABASE_URL or RESTORE_ADMIN_DATABASE_URL not configured' },
  async (t) => {
    assert.ok(adminUrl);
    assert.ok(process.env.TEST_DATABASE_URL);
    assert.ok(process.env.TEST_MIGRATOR_DATABASE_URL);

    const suffix = randomUUID().replaceAll('-', '');
    const database = `fluentduo_lci_${suffix}_test`;
    const r2Dir = await mkdtemp(join(tmpdir(), 'fluentduo-lci-sync-'));
    t.after(() => rm(r2Dir, { force: true, recursive: true }));

    const admin = new Client({ connectionString: adminUrl });
    await admin.connect();
    let created = false;

    const adminTargetUrl = new URL(adminUrl);
    adminTargetUrl.pathname = `/${database}`;
    const runtimeUrl = new URL(process.env.TEST_DATABASE_URL);
    runtimeUrl.pathname = `/${database}`;

    try {
      if (!/^fluentduo_lci_[a-f0-9]{32}_test$/.test(database)) {
        throw new Error('Unsafe ephemeral test database name');
      }
      await admin.query(`CREATE DATABASE "${database}"`);
      created = true;

      await migrate(adminTargetUrl.href);

      const migClient = new Client({ connectionString: adminTargetUrl.href });
      await migClient.connect();
      try {
        await migClient.query(LEARNING_CONTENT_INDEX_DDL);
        await migClient.query('GRANT USAGE ON SCHEMA public TO app_reader, app_writer');
        if (/^[a-z0-9_]+$/.test(runtimeUrl.username)) {
          await migClient.query(
            `GRANT CONNECT ON DATABASE "${database}" TO "${runtimeUrl.username}"`,
          );
        }
        // Seed an unrelated starter r2_asset to confirm exam_paper sync never touches r2_asset rows
        await migClient.query(
          `INSERT INTO learning_content_index (
             id, source_kind, source_id, r2_key, mime_type, title, summary, cefr_level,
             skills, topics, license, source_metadata, validation_summary, review_status
           ) VALUES (
             'a1000000-0000-4000-8000-000000000099', 'r2_asset', NULL,
             'fluentduo/learning-content/starter.wav', 'audio/wav', 'Starter Audio', 'Starter',
             'B1', ARRAY['listening']::text[], ARRAY['starter']::text[],
             'FluentDuo-Internal', '{"publisher":"FluentDuo"}'::jsonb, '{"passed":true}'::jsonb, 'verified'
           )`,
        );
      } finally {
        await migClient.end();
      }

      const ctx = await testApp(
        {
          ...process.env,
          TEST_DATABASE_URL: runtimeUrl.href,
          TEST_MIGRATOR_DATABASE_URL: adminTargetUrl.href,
        },
        {
          R2_STORAGE_MODE: 'local',
          R2_LOCAL_DIR: r2Dir,
          AI_EXECUTION_MODE: 'fixture',
        },
      );

      try {
        const db = ctx.app.get(Database);
        const repo = ctx.app.get(ExamsRepository);
        const storage = ctx.app.get(R2StorageService);
        const adminClient = await ctx.client(await ctx.actor('admin'));
        const teacherClient = await ctx.client(await ctx.actor('teacher'));

        assert.equal(await hasLearningContentIndexTable(db), true);

        const wavBytes = makeMinimalValidWav();
        const jpegBytes = makeMinimalValidJpeg();

        // 1. CLI practice:import path: draft import must NOT index; publish MUST index with CC-BY-4.0, topics & R2 attachments
        const cliPaperId = randomUUID();
        const cliListenQId = randomUUID();
        const cliWriteQId = randomUUID();
        const cliAudioId = randomUUID();
        const cliImageId = randomUUID();

        const cliManifest = {
          schema_version: 2,
          papers: [
            {
              id: cliPaperId,
              title: 'IELTS B2 Climate Energy Listening & Writing Pack',
              summary: 'CC-BY-4.0 pack with verified WAV audio and chart JPEG.',
              exam_track: 'ielts',
              cefr_level: 'B2',
              duration_minutes: 30,
              pass_percent: 70,
              is_timed: true,
              topics: ['IELTS', 'climate policy', 'renewable energy', 'Climate Policy'],
              source: {
                publisher: 'GitHub · OpenIELTS',
                title: 'open-ielts-b2-pack',
                url: 'https://github.com/open-edu/ielts-pack',
                rights_url: 'https://creativecommons.org/licenses/by/4.0/',
                license: 'CC-BY-4.0',
                usage: 'Open CC-BY-4.0 listening and writing practice set.',
                verified_on: '2026-12-04',
              },
              attachments: [
                {
                  id: cliAudioId,
                  question_id: cliListenQId,
                  file_name: 'climate-briefing.wav',
                  mime_type: 'audio/wav',
                  base64_data: wavBytes.toString('base64'),
                  sha256: sha256Hex(wavBytes),
                },
                {
                  id: cliImageId,
                  question_id: cliWriteQId,
                  file_name: 'solar-chart.jpeg',
                  mime_type: 'image/jpeg',
                  base64_data: jpegBytes.toString('base64'),
                  sha256: sha256Hex(jpegBytes),
                },
              ],
              questions: [
                {
                  id: cliListenQId,
                  skill: 'listening',
                  question_type: 'mcq',
                  prompt: 'Which energy source grew fastest in the audio briefing?',
                  options: [
                    { key: 'A', text: 'Offshore wind' },
                    { key: 'B', text: 'Coal thermal' },
                  ],
                  correct_answer: 'A',
                  explanation: 'Speaker highlights offshore wind.',
                  points: 1,
                  audio_attachment_id: cliAudioId,
                  transcript: 'Offshore wind grew faster than any other grid source.',
                },
                {
                  id: cliWriteQId,
                  skill: 'writing',
                  question_type: 'essay',
                  prompt: 'Summarize the solar capacity chart and discuss grid storage priorities.',
                  options: [],
                  correct_answer: null,
                  explanation: 'Assess task achievement and coherence.',
                  points: 4,
                  rubric: buildDefaultRubricForQuestion('writing', 'ielts', 4),
                },
              ],
            },
          ],
        };

        const uploadedCli = await uploadPracticeBank(storage, preparePracticeBank(cliManifest));

        let draftSync: LearningContentIndexSyncResult | null = null;
        const insertedDraft = await db.transaction((tx) =>
          persistPracticeBank(tx, repo, uploadedCli, 'draft', null, {
            onContentIndexSync: (res) => {
              draftSync = res;
            },
          }),
        );
        assert.deepEqual(insertedDraft, [cliPaperId]);
        assert.deepEqual(draftSync, { skipped: false, synced: 0, retired: 0 });

        const draftIndexRows = await ctx.fixtures.query<ContentIndexRow>(
          "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
          [cliPaperId],
        );
        assert.equal(draftIndexRows.rowCount, 0, 'Draft papers must NOT be indexed before publish');

        // Promote draft -> published via persistPracticeBank
        let pubSync: LearningContentIndexSyncResult | null = null;
        const promoted = await db.transaction((tx) =>
          persistPracticeBank(tx, repo, uploadedCli, 'published', null, {
            onContentIndexSync: (res) => {
              pubSync = res;
            },
          }),
        );
        assert.deepEqual(promoted, [cliPaperId]);
        assert.deepEqual(pubSync, { skipped: false, synced: 1, retired: 0 });

        const cliIndexed = (
          await ctx.fixtures.query<ContentIndexRow>(
            "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
            [cliPaperId],
          )
        ).rows[0];
        assert.ok(cliIndexed);
        assert.equal(cliIndexed.review_status, 'verified');
        assert.equal(cliIndexed.cefr_level, 'B2');
        assert.equal(cliIndexed.mime_type, 'application/json');
        assert.equal(cliIndexed.license, 'CC-BY-4.0');
        assert.ok(normalizeApprovedLicense(cliIndexed.license));
        assert.ok(cliIndexed.r2_key?.includes(cliPaperId));
        assert.deepEqual(cliIndexed.skills, ['listening', 'writing']);
        // Case-insensitive deduplication preserves order: ielts (from track), bank, climate policy, renewable energy
        assert.deepEqual(cliIndexed.topics, [
          'ielts',
          'bank',
          'climate policy',
          'renewable energy',
        ]);
        assert.equal(cliIndexed.validation_summary?.['passed'], true);
        assert.equal(cliIndexed.source_metadata?.['attachment_count'], 2);
        assert.equal(cliIndexed.source_metadata?.['has_audio'], true);
        assert.equal(cliIndexed.source_metadata?.['has_image'], true);
        const cliAtts = cliIndexed.source_metadata?.['attachments'] as Array<
          Record<string, unknown>
        >;
        assert.equal(cliAtts.length, 2);
        assert.ok(cliAtts.some((a) => a['id'] === cliAudioId && a['mime_type'] === 'audio/wav'));
        assert.ok(cliAtts.some((a) => a['id'] === cliImageId && a['mime_type'] === 'image/jpeg'));

        // Re-running persistPracticeBank must be 100% idempotent (0 exam changes, 0 index updates, same UUID)
        let retrySync: LearningContentIndexSyncResult | null = null;
        const retryChanged = await db.transaction((tx) =>
          persistPracticeBank(tx, repo, uploadedCli, 'published', null, {
            onContentIndexSync: (res) => {
              retrySync = res;
            },
          }),
        );
        assert.deepEqual(retryChanged, []);
        assert.deepEqual(retrySync, { skipped: false, synced: 0, retired: 0 });

        const cliIndexedAfterRetry = (
          await ctx.fixtures.query<ContentIndexRow>(
            "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
            [cliPaperId],
          )
        ).rows[0];
        assert.equal(cliIndexedAfterRetry?.id, cliIndexed.id);

        // Soft-deleting the image attachment updates learning_content_index.source_metadata automatically
        const delImg = await adminClient.request(
          'DELETE',
          `/api/v1/exams/teacher/papers/${cliPaperId}/attachments/${cliImageId}`,
        );
        assert.equal(delImg.status, 204);
        const cliAfterDel = (
          await ctx.fixtures.query<ContentIndexRow>(
            "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
            [cliPaperId],
          )
        ).rows[0];
        assert.equal(cliAfterDel?.id, cliIndexed.id);
        assert.equal(cliAfterDel?.source_metadata?.['attachment_count'], 1);
        assert.equal(cliAfterDel?.source_metadata?.['has_audio'], true);
        assert.equal(cliAfterDel?.source_metadata?.['has_image'], false);

        // Uploading a new attachment to a published library paper re-syncs learning_content_index automatically
        const uploadForm = new FormData();
        uploadForm.set(
          'file',
          new Blob([new Uint8Array(jpegBytes)], { type: 'image/jpeg' }),
          'updated-chart.jpg',
        );
        const uploadImg = await adminClient.request(
          'POST',
          `/api/v1/exams/teacher/papers/${cliPaperId}/attachments`,
          uploadForm,
        );
        assert.equal(uploadImg.status, 201);
        const cliAfterUpload = (
          await ctx.fixtures.query<ContentIndexRow>(
            "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
            [cliPaperId],
          )
        ).rows[0];
        assert.equal(cliAfterUpload?.id, cliIndexed.id);
        assert.equal(cliAfterUpload?.source_metadata?.['attachment_count'], 2);
        assert.equal(cliAfterUpload?.source_metadata?.['has_audio'], true);
        assert.equal(cliAfterUpload?.source_metadata?.['has_image'], true);

        // 2. Admin HTTP API path: POST /admin/practice-bank/imports -> draft (not indexed) -> publish (indexed!)
        const apiPaperId = randomUUID();
        const apiQId = randomUUID();
        const apiManifest = {
          schema_version: 2,
          papers: [
            {
              id: apiPaperId,
              title: 'TOEIC B1 Workplace Email Reading',
              summary: 'MIT licensed reading practice fixture via admin upload API.',
              exam_track: 'toeic',
              cefr_level: 'B1',
              duration_minutes: 15,
              pass_percent: 70,
              is_timed: true,
              topics: ['business email', 'schedules'],
              source: {
                publisher: 'OpenTOEIC',
                title: 'open-toeic-email-set',
                url: 'https://github.com/open-edu/toeic-emails',
                rights_url: 'https://opensource.org/licenses/MIT',
                license: 'MIT',
                usage: 'MIT licensed workplace reading fixture.',
                verified_on: '2026-12-04',
              },
              questions: [
                {
                  id: apiQId,
                  skill: 'reading',
                  question_type: 'short_answer',
                  passage: 'Please send the revised quarterly budget by Friday at 4 p.m.',
                  prompt: 'On which day is the revised quarterly budget due?',
                  options: [],
                  correct_answer: 'Friday',
                  explanation: 'The memo states Friday at 4 p.m.',
                  points: 1,
                },
              ],
            },
          ],
        };

        const form = new FormData();
        form.set(
          'file',
          new Blob([JSON.stringify(apiManifest)], { type: 'application/json' }),
          'api-bank.json',
        );
        const importRes = await adminClient.request(
          'POST',
          '/api/v1/admin/practice-bank/imports',
          form,
        );
        assert.equal(importRes.status, 201);
        assert.deepEqual(importRes.body, { inserted: 1, existing: 0 });

        const apiBeforePub = await ctx.fixtures.query<ContentIndexRow>(
          "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
          [apiPaperId],
        );
        assert.equal(apiBeforePub.rowCount, 0);

        // Corrupt checksum -> publish fails 409 -> MUST NOT index
        const origSha = (
          await ctx.fixtures.query<{ content_sha256: string }>(
            'SELECT content_sha256 FROM exam_papers WHERE id = $1',
            [apiPaperId],
          )
        ).rows[0]?.content_sha256;
        assert.ok(origSha);
        await ctx.fixtures.query('UPDATE exam_papers SET content_sha256 = $2 WHERE id = $1', [
          apiPaperId,
          '0'.repeat(64),
        ]);
        const failPub = await adminClient.request(
          'POST',
          `/api/v1/admin/practice-bank/${apiPaperId}/publish`,
        );
        assert.equal(failPub.status, 409);
        const apiAfterFail = await ctx.fixtures.query<ContentIndexRow>(
          "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
          [apiPaperId],
        );
        assert.equal(apiAfterFail.rowCount, 0);

        // Restore checksum and publish -> 200 -> indexed with MIT license & topics!
        await ctx.fixtures.query('UPDATE exam_papers SET content_sha256 = $2 WHERE id = $1', [
          apiPaperId,
          origSha,
        ]);
        const okPub = await adminClient.request(
          'POST',
          `/api/v1/admin/practice-bank/${apiPaperId}/publish`,
        );
        assert.equal(okPub.status, 200);
        assert.deepEqual(okPub.body, { status: 'published' });

        const apiIndexed = (
          await ctx.fixtures.query<ContentIndexRow>(
            "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
            [apiPaperId],
          )
        ).rows[0];
        assert.ok(apiIndexed);
        assert.equal(apiIndexed.review_status, 'verified');
        assert.equal(apiIndexed.license, 'MIT');
        assert.deepEqual(apiIndexed.topics, ['toeic', 'bank', 'business email', 'schedules']);
        assert.ok(apiIndexed.r2_key?.includes(apiPaperId));

        // Self-healing re-publish on an already-published bank paper recreates missing index row
        await ctx.fixtures.query(
          "DELETE FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
          [apiPaperId],
        );
        const healPub = await adminClient.request(
          'POST',
          `/api/v1/admin/practice-bank/${apiPaperId}/publish`,
        );
        assert.equal(healPub.status, 200);
        const apiHealed = (
          await ctx.fixtures.query<ContentIndexRow>(
            "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
            [apiPaperId],
          )
        ).rows[0];
        assert.ok(apiHealed);
        assert.equal(apiHealed.review_status, 'verified');

        // 3. Teacher library paper lifecycle: create published -> archive -> re-publish preserves index ID
        const teacherPaperRes = await teacherClient.request(
          'POST',
          '/api/v1/exams/teacher/papers',
          {
            title: 'Teacher Library Reading A2',
            summary: 'Shared library reading drill.',
            exam_track: 'general',
            cefr_level: 'A2',
            duration_minutes: 15,
            pass_percent: 70,
            is_timed: true,
            visibility: 'library',
            status: 'published',
            questions: [
              {
                skill: 'reading',
                question_type: 'short_answer',
                passage: 'The café serves hot tea from seven until noon.',
                prompt: 'What drink does the café serve?',
                options: [],
                correct_answer: 'tea',
                explanation: 'Mentions hot tea.',
                points: 1,
              },
            ],
          },
        );
        assert.equal(teacherPaperRes.status, 201);
        const teacherPaper = teacherPaperRes.body as { id: string; version: number };

        const teacherIndexed = (
          await ctx.fixtures.query<ContentIndexRow>(
            "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
            [teacherPaper.id],
          )
        ).rows[0];
        assert.ok(teacherIndexed);
        assert.equal(teacherIndexed.review_status, 'verified');
        assert.equal(teacherIndexed.license, 'FluentDuo-Internal');

        const archiveRes = await teacherClient.request(
          'PATCH',
          `/api/v1/exams/teacher/papers/${teacherPaper.id}`,
          { version: teacherPaper.version, status: 'archived' },
        );
        assert.equal(archiveRes.status, 200);
        const teacherArchived = (
          await ctx.fixtures.query<ContentIndexRow>(
            "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
            [teacherPaper.id],
          )
        ).rows[0];
        assert.equal(teacherArchived?.id, teacherIndexed.id);
        assert.equal(teacherArchived?.review_status, 'retired');

        // 4. Bulk syncAllPublishedExamPapersToLearningContentIndex covers legacy papers from 0066 + edge cases + compliance guards + leaves r2_asset untouched
        const edgePaperId = randomUUID();
        const longTopic = `  \t${'sustainability '.repeat(15)}\n  `;
        await ctx.fixtures.query(
          `INSERT INTO exam_papers (
           id, source_type, status, visibility, title, summary, exam_track, cefr_level,
           focus_skills, duration_minutes, pass_percent, is_timed, content_r2_key, source_metadata
         ) VALUES (
           $1, 'bank', 'published', 'library', E'\tEdge Case License & Topics Paper\n', 'Edge fixture',
           'cefr', 'C1', ARRAY['reading', 'reading']::text[], 20, 70, TRUE, '   ', $2::jsonb
         )`,
          [
            edgePaperId,
            JSON.stringify({
              source: { license: '\t cc-by-sa-3.0 \n', publisher: 'Wiki' },
              topics: [
                '',
                '   ',
                '  \t\n  ',
                'CEFR',
                '\tclimate\n',
                'Climate',
                123,
                true,
                { nested: 'ignored' },
                longTopic,
                'academic reading',
              ],
            }),
          ],
        );

        // Unapproved explicit license MUST NOT be laundered into FluentDuo-Internal / verified
        const unknownLicPaperId = randomUUID();
        await ctx.fixtures.query(
          `INSERT INTO exam_papers (
           id, source_type, status, visibility, title, summary, exam_track, cefr_level,
           focus_skills, duration_minutes, pass_percent, is_timed, source_metadata
         ) VALUES (
           $1, 'bank', 'published', 'library', 'Unknown License Compliance Guard Paper', 'Guard fixture',
           'general', 'B2', ARRAY['writing']::text[], 20, 70, TRUE, $2::jsonb
         )`,
          [unknownLicPaperId, JSON.stringify({ license: 'Unapproved-Custom-XYZ' })],
        );

        // External URL with missing license or FluentDuo-Internal, or validation.passed=false -> held as draft
        const externalNoLicPaperId = randomUUID();
        await ctx.fixtures.query(
          `INSERT INTO exam_papers (
           id, source_type, status, visibility, title, summary, exam_track, cefr_level,
           focus_skills, duration_minutes, pass_percent, is_timed, source_metadata
         ) VALUES (
           $1, 'bank', 'published', 'library', 'External URL Missing License Paper', 'Guard fixture',
           'ielts', 'B2', ARRAY['reading']::text[], 20, 70, TRUE, $2::jsonb
         )`,
          [
            externalNoLicPaperId,
            JSON.stringify({
              source: { publisher: 'ExternalOrg', url: 'https://external.example/set' },
            }),
          ],
        );
        const failedValPaperId = randomUUID();
        await ctx.fixtures.query(
          `INSERT INTO exam_papers (
           id, source_type, status, visibility, title, summary, exam_track, cefr_level,
           focus_skills, duration_minutes, pass_percent, is_timed, source_metadata
         ) VALUES (
           $1, 'bank', 'published', 'library', 'Failed Validation Guard Paper', 'Guard fixture',
           'ielts', 'C1', ARRAY['reading']::text[], 20, 70, TRUE, $2::jsonb
         )`,
          [
            failedValPaperId,
            JSON.stringify({
              source: { license: 'MIT', publisher: 'OpenEdu' },
              validation: { passed: false, copyright_ok: true },
            }),
          ],
        );

        // Empty focus_skills on exam_papers falls back to exam_questions.skill
        const emptySkillsPaperId = randomUUID();
        await ctx.fixtures.query(
          `INSERT INTO exam_papers (
           id, source_type, status, visibility, title, summary, exam_track, cefr_level,
           focus_skills, duration_minutes, pass_percent, is_timed
         ) VALUES (
           $1, 'bank', 'published', 'library', 'Derived Skills Fallback Paper', 'Derived skills fixture',
           'cefr', 'B1', ARRAY[]::text[], 20, 70, TRUE
         )`,
          [emptySkillsPaperId],
        );
        await ctx.fixtures.query(
          `INSERT INTO exam_questions (paper_id, order_index, skill, question_type, prompt, correct_answer)
           VALUES ($1, 1, 'writing', 'essay', 'Write a short response.', NULL),
                  ($1, 2, 'reading', 'short_answer', 'Answer based on text.', 'yes')`,
          [emptySkillsPaperId],
        );

        const bulkFirst = await syncAllPublishedExamPapersToLearningContentIndex(db);
        assert.equal(bulkFirst.skipped, false);
        assert.ok(
          bulkFirst.synced >= 8,
          'Should sync the 3 seeded 0066 bank papers + 5 edge/guard papers',
        );
        assert.equal(bulkFirst.retired, 0);

        const edgeIndexed = (
          await ctx.fixtures.query<ContentIndexRow>(
            "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
            [edgePaperId],
          )
        ).rows[0];
        assert.ok(edgeIndexed);
        assert.equal(edgeIndexed.review_status, 'verified');
        assert.equal(edgeIndexed.r2_key, null, 'Whitespace-only content_r2_key normalizes to null');
        assert.equal(edgeIndexed.title, 'Edge Case License & Topics Paper');
        assert.equal(edgeIndexed.license, 'CC-BY-SA-3.0');
        assert.deepEqual(edgeIndexed.skills, ['reading']);
        assert.equal(
          edgeIndexed.topics.every(
            (topic) =>
              topic.length >= 1 &&
              topic.length <= 160 &&
              topic === topic.trim() &&
              !/[\t\r\n]/.test(topic),
          ),
          true,
        );
        assert.equal(edgeIndexed.topics[0], 'cefr');
        assert.equal(edgeIndexed.topics[1], 'bank');
        assert.equal(edgeIndexed.topics[2], 'climate');
        assert.equal(
          edgeIndexed.topics.filter((t) => t.toLowerCase() === 'climate').length,
          1,
          'Whitespace-padded duplicate topics must dedupe case-insensitively',
        );
        assert.equal(edgeIndexed.topics.includes('123'), false);
        assert.equal(edgeIndexed.topics.includes('true'), false);
        assert.ok(edgeIndexed.topics.includes('academic reading'));

        const unapprovedIndexed = (
          await ctx.fixtures.query<ContentIndexRow>(
            "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
            [unknownLicPaperId],
          )
        ).rows[0];
        assert.equal(unapprovedIndexed?.license, 'Unapproved-Custom-XYZ');
        assert.equal(
          unapprovedIndexed?.review_status,
          'draft',
          'Unapproved explicit license must stay draft, never laundered to FluentDuo-Internal/verified',
        );

        const externalNoLicIndexed = (
          await ctx.fixtures.query<ContentIndexRow>(
            "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
            [externalNoLicPaperId],
          )
        ).rows[0];
        assert.equal(externalNoLicIndexed?.license, 'Unverified-External');
        assert.equal(externalNoLicIndexed?.review_status, 'draft');

        const failedValIndexed = (
          await ctx.fixtures.query<ContentIndexRow>(
            "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
            [failedValPaperId],
          )
        ).rows[0];
        assert.equal(failedValIndexed?.license, 'MIT');
        assert.equal(failedValIndexed?.review_status, 'draft');

        const derivedSkillsIndexed = (
          await ctx.fixtures.query<ContentIndexRow>(
            "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
            [emptySkillsPaperId],
          )
        ).rows[0];
        assert.equal(derivedSkillsIndexed?.review_status, 'verified');
        assert.deepEqual(derivedSkillsIndexed?.skills, ['reading', 'writing']);

        // Re-running bulk sync MUST touch 0 rows (idempotent!)
        const bulkSecond = await syncAllPublishedExamPapersToLearningContentIndex(db);
        assert.deepEqual(bulkSecond, { skipped: false, synced: 0, retired: 0 });

        // 5. Real CLI subprocess execution against post-0078 DB with postgres:// short URI scheme
        const cliSubprocessPaperId = randomUUID();
        const cliSubprocessQId = randomUUID();
        const cliManifestPath = join(r2Dir, 'subprocess-manifest.json');
        await writeFile(
          cliManifestPath,
          JSON.stringify({
            schema_version: 2,
            papers: [
              {
                id: cliSubprocessPaperId,
                title: 'CLI Subprocess Post-0078 Publish Paper',
                summary: 'End-to-end CLI publish and sync verification.',
                exam_track: 'cefr',
                cefr_level: 'B1',
                duration_minutes: 15,
                pass_percent: 70,
                is_timed: false,
                topics: ['workplace'],
                source: {
                  publisher: 'OpenCLI',
                  title: 'cli-subprocess-fixture',
                  url: 'https://github.com/open-edu/cli-fixture',
                  rights_url: 'https://opensource.org/licenses/MIT',
                  license: 'MIT',
                  usage: 'MIT licensed CLI integration test fixture.',
                  verified_on: '2026-12-04',
                },
                questions: [
                  {
                    id: cliSubprocessQId,
                    skill: 'reading',
                    question_type: 'short_answer',
                    passage: 'The workshop begins at nine sharp on Monday morning.',
                    prompt: 'On which day does the workshop begin?',
                    options: [],
                    correct_answer: 'Monday',
                    explanation: 'The passage states Monday morning.',
                    points: 1,
                  },
                ],
              },
            ],
          }),
          'utf8',
        );
        const postgresShortUri = runtimeUrl.href.replace(/^postgresql:\/\//, 'postgres://');
        const cliScriptPath = resolve(process.cwd(), 'scripts/import-practice-bank.ts');
        const publishExec = await execFileAsync(
          process.execPath,
          ['--import', 'tsx', cliScriptPath, cliManifestPath, '--publish', '--local-r2', r2Dir],
          {
            env: {
              ...process.env,
              DATABASE_URL: postgresShortUri,
            },
          },
        );
        assert.match(publishExec.stdout, /"phase": "postgres_index"/);
        assert.match(publishExec.stdout, /"content_index_synced": 1/);
        assert.match(publishExec.stdout, /"content_index_skipped": false/);

        const cliSubIndexed = (
          await ctx.fixtures.query<ContentIndexRow>(
            "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
            [cliSubprocessPaperId],
          )
        ).rows[0];
        assert.ok(cliSubIndexed);
        assert.equal(cliSubIndexed.review_status, 'verified');
        assert.equal(cliSubIndexed.license, 'MIT');

        const syncOnlyExec = await execFileAsync(
          process.execPath,
          ['--import', 'tsx', cliScriptPath, '--sync-content-index'],
          {
            env: {
              ...process.env,
              DATABASE_URL: postgresShortUri,
            },
          },
        );
        const syncOnlyPayload = JSON.parse(syncOnlyExec.stdout) as {
          phase: string;
          skipped: boolean;
          synced: number;
          retired: number;
        };
        assert.deepEqual(syncOnlyPayload, {
          phase: 'learning_content_index_sync',
          skipped: false,
          synced: 0,
          retired: 0,
        });

        // Hard-deleting an exam_paper and running bulk sync retires its learning_content_index entry
        await ctx.fixtures.query('DELETE FROM exam_papers WHERE id = $1', [unknownLicPaperId]);
        const bulkAfterDelete = await syncAllPublishedExamPapersToLearningContentIndex(db);
        assert.deepEqual(bulkAfterDelete, { skipped: false, synced: 0, retired: 1 });
        const retiredRow = (
          await ctx.fixtures.query<ContentIndexRow>(
            "SELECT * FROM learning_content_index WHERE source_kind = 'exam_paper' AND source_id = $1",
            [unknownLicPaperId],
          )
        ).rows[0];
        assert.equal(retiredRow?.review_status, 'retired');

        const starterStillIntact = await ctx.fixtures.query<{ id: string }>(
          "SELECT id FROM learning_content_index WHERE source_kind = 'r2_asset'",
        );
        assert.deepEqual(
          starterStillIntact.rows.map((r) => r.id),
          ['a1000000-0000-4000-8000-000000000099'],
        );
      } finally {
        await ctx.close();
      }
    } finally {
      if (created && /^fluentduo_lci_[a-f0-9]{32}_test$/.test(database)) {
        await admin.query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
          [database],
        );
        await admin.query(`DROP DATABASE "${database}"`);
      }
      await admin.end();
    }
  },
);
