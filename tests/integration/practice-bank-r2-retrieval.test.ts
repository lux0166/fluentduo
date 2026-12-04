import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildDefaultRubricForQuestion } from '../../apps/api/src/modules/exams/content-validation.policy';
import {
  examAttemptRunnerOutputSchema,
  examPaperDetailOutputSchema,
} from '../../apps/api/src/modules/exams/exams.dto';
import { ExamsRepository } from '../../apps/api/src/modules/exams/exams.repository';
import { ExamsService } from '../../apps/api/src/modules/exams/exams.service';
import {
  persistPracticeBank,
  preparePracticeBank,
  uploadPracticeBank,
} from '../../apps/api/src/modules/exams/practice-bank-import';
import { Database } from '../../apps/api/src/shared/database/database';
import { sha256Hex } from '../../apps/api/src/shared/storage/r2-sigv4';
import { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';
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

test('R2 4-skill practice bank import with audio + rubric drives Retrieval First (retrieved / hybrid / generated) and protects shared R2 assets', async (t) => {
  const r2Dir = await mkdtemp(join(tmpdir(), 'fluentduo-retrieval-r2-'));
  t.after(() => rm(r2Dir, { force: true, recursive: true }));

  const ctx = await testApp(process.env, { R2_STORAGE_MODE: 'local', R2_LOCAL_DIR: r2Dir });
  t.after(() => ctx.close());

  const storage = ctx.app.get(R2StorageService);
  const db = ctx.app.get(Database);
  const repo = ctx.app.get(ExamsRepository);
  const examsService = ctx.app.get(ExamsService);
  const createdPaperIds: string[] = [];
  t.after(async () => {
    if (createdPaperIds.length > 0) {
      await ctx.fixtures
        .query('DELETE FROM exam_papers WHERE id = ANY($1::uuid[])', [createdPaperIds])
        .catch(() => undefined);
    }
  });

  const wavBytes = makeMinimalValidWav();
  const wavSha = sha256Hex(wavBytes);
  const paperId = randomUUID();
  const qListen1 = randomUUID();
  const qListen2 = randomUUID();
  const qRead1 = randomUUID();
  const qRead2 = randomUUID();
  const qWrite1 = randomUUID();
  const attAudioId = randomUUID();

  // Build schema v2 manifest covering listening (with verified WAV), reading, and writing (with 4-criterion rubric) for IELTS C1
  const manifest = {
    schema_version: 2,
    papers: [
      {
        id: paperId,
        title: 'IELTS C1 Verified R2 Multi-Skill Bank Fixture',
        summary:
          'Verified listening audio, reading passages, and writing rubric for Retrieval First.',
        exam_track: 'ielts',
        cefr_level: 'C1',
        duration_minutes: 25,
        pass_percent: 70,
        is_timed: true,
        topics: ['renewable energy', 'urban transport'],
        source: {
          publisher: 'FluentDuo Academic Team',
          title: 'Integration Retrieval Fixture',
          license: 'FluentDuo-Internal',
          usage: 'Original FluentDuo integration test fixture',
          verified_on: '2026-12-04',
        },
        attachments: [
          {
            id: attAudioId,
            question_id: null,
            file_name: 'ielts-renewable-clip.wav',
            mime_type: 'audio/wav',
            base64_data: wavBytes.toString('base64'),
            sha256: wavSha,
          },
        ],
        questions: [
          {
            id: qListen1,
            skill: 'listening',
            question_type: 'mcq',
            prompt: 'Listening Q1: Which renewable energy target did the mayor announce?',
            options: [
              { key: 'A', text: 'Forty percent by 2030' },
              { key: 'B', text: 'Ten percent by 2040' },
            ],
            correct_answer: 'A',
            explanation: 'The mayor announced a 40% solar and wind target by 2030.',
            points: 1,
            cefr_level: 'C1',
            topics: ['renewable energy'],
            transcript: 'Mayor: Our city will generate forty percent renewable power by 2030.',
            audio_attachment_id: attAudioId,
          },
          {
            id: qListen2,
            skill: 'listening',
            question_type: 'mcq',
            prompt: 'Listening Q2: Where will the new battery storage site be built?',
            options: [
              { key: 'A', text: 'Near the harbor substation' },
              { key: 'B', text: 'Inside the downtown park' },
            ],
            correct_answer: 'A',
            explanation: 'Audio places the battery site beside the harbor substation.',
            points: 1,
            cefr_level: 'C1',
            topics: ['renewable energy'],
            transcript: 'Engineer: Construction starts near the harbor substation in autumn.',
            audio_attachment_id: attAudioId,
          },
          {
            id: qRead1,
            skill: 'reading',
            question_type: 'mcq',
            passage:
              'Grid-scale renewable energy storage smooths evening electricity demand peaks across metropolitan districts while lowering fossil-fuel backup costs.',
            prompt: 'What operational benefit of grid-scale storage is stated in the passage?',
            options: [
              { key: 'A', text: 'Smoothing evening electricity demand peaks' },
              { key: 'B', text: 'Eliminating transmission lines completely' },
            ],
            correct_answer: 'A',
            explanation: 'Passage directly states it smooths evening electricity demand peaks.',
            points: 1,
            cefr_level: 'C1',
            topics: ['renewable energy'],
          },
          {
            id: qRead2,
            skill: 'reading',
            question_type: 'short_answer',
            passage:
              'Municipal planners noted that dedicated bus lanes reduced peak-hour commute variance by nearly a third.',
            prompt: 'Fill ONE word: Dedicated bus lanes reduced peak-hour commute ___ by a third.',
            options: [],
            correct_answer: 'variance',
            explanation: 'Exact noun from the passage is "variance".',
            points: 1,
            cefr_level: 'C1',
            topics: ['urban transport'],
          },
          {
            id: qWrite1,
            skill: 'writing',
            question_type: 'essay',
            prompt:
              'Should metropolitan governments subsidize electric buses before expanding suburban highways? Discuss both views.',
            options: [],
            correct_answer: null,
            explanation: 'Evaluate Task Response, Coherence, Lexis, and Grammar.',
            points: 4,
            cefr_level: 'C1',
            topics: ['urban transport', 'renewable energy'],
            rubric: buildDefaultRubricForQuestion(
              'writing',
              'ielts',
              4,
              'Model C1 essay sample answer that must stay hidden until attempt submission.',
            ),
          },
        ],
      },
    ],
  };

  // 1. Prepare, upload to local R2, and persist with uploaded_by=null (CLI system import path)
  const prepared = preparePracticeBank(manifest);
  const uploaded = await uploadPracticeBank(storage, prepared);
  const insertedIds = await db.transaction((tx) =>
    persistPracticeBank(tx, repo, uploaded, 'published', null),
  );
  assert.deepEqual(insertedIds, [paperId]);
  createdPaperIds.push(paperId);

  // Idempotent second persist must make 0 changes and not conflict!
  const retryIds = await db.transaction((tx) =>
    persistPracticeBank(tx, repo, uploaded, 'published', null),
  );
  assert.deepEqual(retryIds, []);

  // Provision student, mentor, admin, course, and enrollment
  const admin = await ctx.client(await ctx.actor('admin'));
  const student = await ctx.actor('student');
  const mentor = await ctx.actor('teacher');
  const studentApi = await ctx.client(student);

  const courseId = randomUUID();
  const enrollmentId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id, code, title, package_units, price_vnd, onboarding_policy)
     VALUES ($1, $2, 'IELTS Mastery', 12, 5000000, 'flexible')`,
    [courseId, `IELTSR2-${courseId.slice(0, 8)}`],
  );
  await ctx.fixtures.query(
    `INSERT INTO enrollments(
       id, student_id, mentor_id, course_id, course_title_snapshot,
       package_units_snapshot, agreed_price_vnd, onboarding_policy_snapshot
     ) VALUES ($1, $2, $3, $4, 'IELTS Mastery', 12, 5000000, 'flexible')`,
    [enrollmentId, student.id, mentor.id, courseId],
  );

  // Verify student can stream the CLI-imported WAV attachment (uploaded_by = null)
  const bankPaperRes = await studentApi.request('GET', `/api/v1/exams/papers/${paperId}`);
  assert.equal(bankPaperRes.status, 200);
  const bankPaper = examPaperDetailOutputSchema.parse(bankPaperRes.body);
  assert.equal(bankPaper.attachments.length, 1);
  assert.equal(bankPaper.attachments[0]?.uploaded_by, null);

  // 2. Retrieval First -> PURE 'retrieved' (duration 10m -> blueprint 2 listening + 2 reading + 1 writing = 5, 100% covered by bank!)
  const retrievedRes = await studentApi.request('POST', '/api/v1/exams/ai-generate', {
    enrollment_id: enrollmentId,
    exam_track: 'ielts',
    cefr_level: 'C1',
    focus_skills: ['listening', 'reading', 'writing'],
    duration_minutes: 10,
    topic_hint: 'renewable energy',
  });
  assert.equal(retrievedRes.status, 201);
  const retrievedPkg = examPaperDetailOutputSchema.parse(retrievedRes.body);
  createdPaperIds.push(retrievedPkg.id);
  assert.equal(retrievedPkg.learning_package?.provenance, 'retrieved');
  assert.equal(retrievedPkg.learning_package?.retrieved_count, 5);
  assert.equal(retrievedPkg.learning_package?.generated_count, 0);
  assert.equal(retrievedPkg.learning_package?.validation.passed, true);
  assert.ok(retrievedPkg.learning_package?.source_paper_ids.includes(paperId));
  assert.equal(retrievedPkg.attachments.length, 1);
  assert.equal(retrievedPkg.attachment_count, 1);

  // Verify masking during active exam & exact audio_attachment_id remapping onto freshly linked attachment
  const retrievedWritingQ = retrievedPkg.questions.find((q) => q.skill === 'writing');
  const retrievedListenQs = retrievedPkg.questions.filter((q) => q.skill === 'listening');
  assert.ok(retrievedWritingQ?.rubric);
  assert.equal(retrievedWritingQ.rubric.sample_answer, undefined);
  assert.equal(retrievedListenQs.length, 2);
  for (const lq of retrievedListenQs) {
    assert.equal(lq.transcript, null);
    assert.equal(lq.audio_attachment_id, retrievedPkg.attachments[0]?.id);
  }

  // Verify Reading-only retrieval from a mixed-skill bank paper does NOT leak the paper's audio file!
  const readingNoLeakRes = await studentApi.request('POST', '/api/v1/exams/ai-generate', {
    enrollment_id: enrollmentId,
    exam_track: 'ielts',
    cefr_level: 'C1',
    focus_skills: ['reading', 'speaking'],
    duration_minutes: 15,
    topic_hint: 'renewable energy',
  });
  assert.equal(readingNoLeakRes.status, 201);
  const readingNoLeakPkg = examPaperDetailOutputSchema.parse(readingNoLeakRes.body);
  createdPaperIds.push(readingNoLeakPkg.id);
  assert.equal(readingNoLeakPkg.attachments.length, 0);
  assert.equal(readingNoLeakPkg.learning_package?.provenance, 'hybrid');

  const startRes = await studentApi.request(
    'POST',
    `/api/v1/exams/papers/${retrievedPkg.id}/attempts`,
    { enrollment_id: enrollmentId, attempt_mode: 'exam' },
  );
  assert.equal(startRes.status, 201);
  const started = examAttemptRunnerOutputSchema.parse(startRes.body);
  const firstStartedQ = started.questions[0];
  assert.ok(firstStartedQ);
  const submitRes = await studentApi.request(
    'POST',
    `/api/v1/exams/attempts/${started.attempt.id}/submit`,
    {
      answers: {
        [firstStartedQ.id]: 'A',
      },
    },
  );
  assert.equal(submitRes.status, 201);
  const submitted = examAttemptRunnerOutputSchema.parse(submitRes.body);
  const revealedWrite = submitted.questions.find((q) => q.skill === 'writing');
  const revealedListen = submitted.questions.find((q) => q.skill === 'listening');
  assert.ok(revealedWrite?.rubric?.sample_answer?.includes('Model C1 essay sample'));
  assert.ok(revealedListen?.transcript?.includes('forty percent renewable'));

  // 3. Shared R2 asset delete safety: admin deletes attachment from source bank paper,
  //    student's retrieved personalized learning package MUST still serve exact WAV bytes,
  //    and re-running persistPracticeBank MUST remain idempotent without crashing on exam_attachments_pkey!
  const delBankAtt = await admin.request(
    'DELETE',
    `/api/v1/exams/teacher/papers/${paperId}/attachments/${attAudioId}`,
  );
  assert.equal(delBankAtt.status, 204);
  const pkgAtt = retrievedPkg.attachments[0];
  assert.ok(pkgAtt);
  const downloaded = await examsService.downloadAttachmentContent(student, pkgAtt.id, false);
  assert.equal(downloaded.mimeType, 'audio/wav');
  assert.equal(downloaded.body.equals(wavBytes), true);

  const reimportAfterSoftDelete = await db.transaction((tx) =>
    persistPracticeBank(tx, repo, uploaded, 'published', null),
  );
  assert.deepEqual(reimportAfterSoftDelete, []);

  // 4. Draft publish integrity: a draft Listening paper whose audio attachment is soft-deleted
  //    MUST fail publish with 409 PRACTICE_BANK_CONTENT_UNAVAILABLE.
  const draftListenPaperId = randomUUID();
  const draftListenQId = randomUUID();
  const draftAudioAttId = randomUUID();
  const draftListenManifest = {
    schema_version: 2,
    papers: [
      {
        id: draftListenPaperId,
        title: 'Draft Listening Integrity Check Paper',
        summary: 'Must not publish if audio is deleted.',
        exam_track: 'ielts',
        cefr_level: 'B2',
        duration_minutes: 15,
        pass_percent: 70,
        is_timed: true,
        source: {
          publisher: 'FluentDuo Academic Team',
          title: 'Draft Listening Fixture',
          license: 'FluentDuo-Internal',
          usage: 'Integration test fixture',
          verified_on: '2026-12-04',
        },
        attachments: [
          {
            id: draftAudioAttId,
            question_id: draftListenQId,
            file_name: 'draft-clip.wav',
            mime_type: 'audio/wav',
            base64_data: wavBytes.toString('base64'),
            sha256: wavSha,
          },
        ],
        questions: [
          {
            id: draftListenQId,
            skill: 'listening',
            question_type: 'mcq',
            prompt: 'What day is the workshop?',
            options: [
              { key: 'A', text: 'Monday' },
              { key: 'B', text: 'Thursday' },
            ],
            correct_answer: 'B',
            explanation: 'Speaker says Thursday.',
            points: 1,
            audio_attachment_id: draftAudioAttId,
          },
        ],
      },
    ],
  };
  const uploadedDraft = await uploadPracticeBank(storage, preparePracticeBank(draftListenManifest));
  await db.transaction((tx) => persistPracticeBank(tx, repo, uploadedDraft, 'draft', null));
  createdPaperIds.push(draftListenPaperId);
  const delDraftAtt = await admin.request(
    'DELETE',
    `/api/v1/exams/teacher/papers/${draftListenPaperId}/attachments/${draftAudioAttId}`,
  );
  assert.equal(delDraftAtt.status, 204);
  const badPublish = await admin.request(
    'POST',
    `/api/v1/admin/practice-bank/${draftListenPaperId}/publish`,
  );
  assert.equal(badPublish.status, 409);

  // 5. Explicit generation_mode='generate_only' -> pure 'generated'
  const generatedRes = await studentApi.request('POST', '/api/v1/exams/ai-generate', {
    enrollment_id: enrollmentId,
    exam_track: 'ielts',
    cefr_level: 'C1',
    focus_skills: ['reading', 'writing'],
    duration_minutes: 15,
    generation_mode: 'generate_only',
  });
  assert.equal(generatedRes.status, 201);
  const generatedPkg = examPaperDetailOutputSchema.parse(generatedRes.body);
  createdPaperIds.push(generatedPkg.id);
  assert.equal(generatedPkg.learning_package?.provenance, 'generated');
  assert.equal(generatedPkg.learning_package?.retrieved_count, 0);
  assert.ok((generatedPkg.learning_package?.generated_count ?? 0) >= 5);
  assert.equal(generatedPkg.learning_package?.validation.passed, true);
});

test('Retrieval First succeeds with pure retrieved when AI_ENABLED=false, while hybrid/generate_only return 503 AI_DISABLED, and rotates unseen questions via source_question_ids', async (t) => {
  const r2Dir = await mkdtemp(join(tmpdir(), 'fluentduo-retrieval-aidisabled-'));
  t.after(() => rm(r2Dir, { force: true, recursive: true }));

  const ctx = await testApp(process.env, {
    R2_STORAGE_MODE: 'local',
    R2_LOCAL_DIR: r2Dir,
    AI_ENABLED: 'false',
    AI_EXECUTION_MODE: 'disabled',
  });
  t.after(() => ctx.close());

  const storage = ctx.app.get(R2StorageService);
  const db = ctx.app.get(Database);
  const repo = ctx.app.get(ExamsRepository);
  const createdPaperIds: string[] = [];
  t.after(async () => {
    if (createdPaperIds.length > 0) {
      await ctx.fixtures
        .query('DELETE FROM exam_papers WHERE id = ANY($1::uuid[])', [createdPaperIds])
        .catch(() => undefined);
    }
  });

  // Seed 2 distinct CEFR C2 reading papers (5 questions each -> 10 total) so pure retrieved works
  // for a 10m reading exam (needs 5) and a second call rotates to the second unseen paper!
  const paperAId = randomUUID();
  const paperBId = randomUUID();
  const makePaper = (id: string, label: string) => ({
    id,
    title: `CEFR C2 Reading Rotation Bank ${label}`,
    summary: `Verified bank paper ${label} for AI-disabled retrieval & novelty check.`,
    exam_track: 'cefr',
    cefr_level: 'C2',
    duration_minutes: 15,
    pass_percent: 70,
    is_timed: true,
    topics: ['economics', 'policy'],
    source: {
      publisher: 'FluentDuo Academic Team',
      title: `Rotation Fixture ${label}`,
      license: 'FluentDuo-Internal',
      usage: 'Integration test fixture',
      verified_on: '2026-12-04',
    },
    questions: Array.from({ length: 5 }, (_, idx) => ({
      id: randomUUID(),
      skill: 'reading',
      question_type: 'mcq',
      passage: `Passage ${label}-${idx + 1}: Empirical monetary policy evidence shows transparent forward guidance anchors long-run expectations.`,
      prompt: `[${label} Q${idx + 1}] What effect of forward guidance is noted in passage ${label}-${idx + 1}?`,
      options: [
        { key: 'A', text: `Anchors expectations (${label}-${idx + 1})` },
        { key: 'B', text: `Raises volatility (${label}-${idx + 1})` },
      ],
      correct_answer: 'A',
      explanation: 'Directly stated in the passage.',
      points: 1,
      cefr_level: 'C2',
    })),
  });

  const uploaded = await uploadPracticeBank(
    storage,
    preparePracticeBank({
      schema_version: 2,
      papers: [makePaper(paperAId, 'Alpha'), makePaper(paperBId, 'Beta')],
    }),
  );
  await db.transaction((tx) => persistPracticeBank(tx, repo, uploaded, 'published', null));
  createdPaperIds.push(paperAId, paperBId);

  const student = await ctx.actor('student');
  const mentor = await ctx.actor('teacher');
  const studentApi = await ctx.client(student);
  const courseId = randomUUID();
  const enrollmentId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id, code, title, package_units, price_vnd, onboarding_policy)
     VALUES ($1, $2, 'CEFR C2', 12, 5000000, 'flexible')`,
    [courseId, `CEFRC2-${courseId.slice(0, 8)}`],
  );
  await ctx.fixtures.query(
    `INSERT INTO enrollments(
       id, student_id, mentor_id, course_id, course_title_snapshot,
       package_units_snapshot, agreed_price_vnd, onboarding_policy_snapshot
     ) VALUES ($1, $2, $3, $4, 'CEFR C2', 12, 5000000, 'flexible')`,
    [enrollmentId, student.id, mentor.id, courseId],
  );

  // 1. Pure retrieved SUCCEEDS (201) even with AI_ENABLED=false!
  const firstRes = await studentApi.request('POST', '/api/v1/exams/ai-generate', {
    enrollment_id: enrollmentId,
    exam_track: 'cefr',
    cefr_level: 'C2',
    focus_skills: ['reading'],
    duration_minutes: 10,
  });
  assert.equal(firstRes.status, 201);
  const firstPkg = examPaperDetailOutputSchema.parse(firstRes.body);
  createdPaperIds.push(firstPkg.id);
  assert.equal(firstPkg.learning_package?.provenance, 'retrieved');
  assert.equal(firstPkg.learning_package?.retrieved_count, 5);
  assert.equal(firstPkg.learning_package?.generated_count, 0);

  // 2. Second request rotates to the unseen paper via persisted ai_metadata.source_question_ids!
  const secondRes = await studentApi.request('POST', '/api/v1/exams/ai-generate', {
    enrollment_id: enrollmentId,
    exam_track: 'cefr',
    cefr_level: 'C2',
    focus_skills: ['reading'],
    duration_minutes: 10,
  });
  assert.equal(secondRes.status, 201);
  const secondPkg = examPaperDetailOutputSchema.parse(secondRes.body);
  createdPaperIds.push(secondPkg.id);
  assert.equal(secondPkg.learning_package?.provenance, 'retrieved');
  const firstPrompts = new Set(firstPkg.questions.map((q) => q.prompt));
  const secondPrompts = secondPkg.questions.map((q) => q.prompt);
  assert.equal(
    secondPrompts.every((p) => !firstPrompts.has(p)),
    true,
    'Second personalized package should rotate to unseen bank questions',
  );

  // 3. Hybrid request (needs speaking gap not in C2 bank) returns 503 AI_DISABLED!
  const hybridRes = await studentApi.request('POST', '/api/v1/exams/ai-generate', {
    enrollment_id: enrollmentId,
    exam_track: 'cefr',
    cefr_level: 'C2',
    focus_skills: ['reading', 'speaking'],
    duration_minutes: 10,
  });
  assert.equal(hybridRes.status, 503);

  // 4. Explicit generate_only returns 503 AI_DISABLED!
  const genOnlyRes = await studentApi.request('POST', '/api/v1/exams/ai-generate', {
    enrollment_id: enrollmentId,
    exam_track: 'cefr',
    cefr_level: 'C2',
    focus_skills: ['reading'],
    duration_minutes: 10,
    generation_mode: 'generate_only',
  });
  assert.equal(genOnlyRes.status, 503);
});

function makeMinimalValidMp3(): Buffer {
  // Valid ID3v2 header (10 bytes) followed by an MPEG1 Layer III frame sync
  const buf = Buffer.alloc(64);
  buf.write('ID3', 0, 'ascii');
  buf[3] = 4;
  buf[4] = 0;
  buf[10] = 0xff;
  buf[11] = 0xfb;
  buf[12] = 0x90;
  buf[13] = 0x64;
  return buf;
}

function makeMinimalValidJpeg(): Buffer {
  return Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
    0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
  ]);
}

test('R2 v2 import and Retrieval First preserve MP3 listening audio and question-bound JPEG chart attachments end-to-end', async (t) => {
  const r2Dir = await mkdtemp(join(tmpdir(), 'fluentduo-mp3-jpeg-r2-'));
  t.after(() => rm(r2Dir, { force: true, recursive: true }));

  const ctx = await testApp(process.env, { R2_STORAGE_MODE: 'local', R2_LOCAL_DIR: r2Dir });
  t.after(() => ctx.close());

  const storage = ctx.app.get(R2StorageService);
  const db = ctx.app.get(Database);
  const repo = ctx.app.get(ExamsRepository);
  const examsService = ctx.app.get(ExamsService);
  const createdPaperIds: string[] = [];
  t.after(async () => {
    if (createdPaperIds.length > 0) {
      await ctx.fixtures
        .query('DELETE FROM exam_papers WHERE id = ANY($1::uuid[])', [createdPaperIds])
        .catch(() => undefined);
    }
  });

  const mp3Bytes = makeMinimalValidMp3();
  const jpegBytes = makeMinimalValidJpeg();
  const listenPaperId = randomUUID();
  const writePaperId = randomUUID();
  const attMp3Id = randomUUID();
  const attJpegId = randomUUID();
  const qListenIds = [randomUUID(), randomUUID(), randomUUID(), randomUUID()] as const;
  const qWriteTask1Id = randomUUID();
  const qWriteTask2Id = randomUUID();

  const manifest = {
    schema_version: 2,
    papers: [
      {
        id: listenPaperId,
        title: 'IELTS C2 Listening MP3 Geothermal Desalination Bank',
        summary: 'Verified MP3 listening section with short_answer and mcq items.',
        exam_track: 'ielts',
        cefr_level: 'C2',
        duration_minutes: 20,
        pass_percent: 70,
        is_timed: true,
        topics: ['geothermal desalination', 'coastal engineering'],
        source: {
          publisher: 'GitHub · LuchoBazz',
          title: 'ielts-ai-dataset',
          url: 'https://github.com/LuchoBazz/ielts-ai-dataset',
          rights_url: 'https://github.com/LuchoBazz/ielts-ai-dataset/blob/main/LICENSE',
          license: 'CC-BY-4.0',
          usage: 'Integration test fixture modeling CC-BY-4.0 MP3 listening audio',
          verified_on: '2026-12-04',
        },
        attachments: [
          {
            id: attMp3Id,
            question_id: null,
            file_name: 'geothermal-section-1.mp3',
            mime_type: 'audio/mpeg',
            base64_data: mp3Bytes.toString('base64'),
            sha256: sha256Hex(mp3Bytes),
          },
        ],
        questions: [
          {
            id: qListenIds[0],
            skill: 'listening',
            question_type: 'short_answer',
            prompt: 'Geothermal desalination plant intake depth: ________ meters.',
            options: [],
            correct_answer: '420',
            accepted_answers: ['420 m', '420 meters'],
            explanation: 'Transcript states 420 meters.',
            points: 1,
            cefr_level: 'C2',
            topics: ['geothermal desalination'],
            transcript:
              'Engineer: Our geothermal desalination intake draws seawater at 420 meters.',
            audio_attachment_id: attMp3Id,
          },
          {
            id: qListenIds[1],
            skill: 'listening',
            question_type: 'mcq',
            prompt: 'Which turbine material resists brine corrosion in geothermal desalination?',
            options: [
              { key: 'A', text: 'Titanium alloy' },
              { key: 'B', text: 'Untreated carbon steel' },
            ],
            correct_answer: 'A',
            explanation: 'Speaker confirms titanium alloy.',
            points: 1,
            cefr_level: 'C2',
            topics: ['geothermal desalination'],
            transcript: 'Engineer: Titanium alloy resists brine corrosion best.',
            audio_attachment_id: attMp3Id,
          },
          {
            id: qListenIds[2],
            skill: 'listening',
            question_type: 'short_answer',
            prompt: 'Annual freshwater output target: ________ megaliters.',
            options: [],
            correct_answer: '85',
            explanation: 'Transcript states 85 megaliters.',
            points: 1,
            cefr_level: 'C2',
            topics: ['geothermal desalination'],
            transcript: 'Engineer: Output reaches 85 megaliters per year.',
            audio_attachment_id: attMp3Id,
          },
          {
            id: qListenIds[3],
            skill: 'listening',
            question_type: 'mcq',
            prompt:
              'What byproduct is recycled for district heating near the desalination station?',
            options: [
              { key: 'A', text: 'Residual geothermal steam' },
              { key: 'B', text: 'Diesel exhaust' },
            ],
            correct_answer: 'A',
            explanation: 'Speaker highlights residual geothermal steam.',
            points: 1,
            cefr_level: 'C2',
            topics: ['geothermal desalination'],
            transcript: 'Engineer: Residual geothermal steam supplies nearby district heating.',
            audio_attachment_id: attMp3Id,
          },
        ],
      },
      {
        id: writePaperId,
        title: 'IELTS C2 Writing Task 1 Chart JPEG Geothermal Desalination',
        summary: 'Task 1 chart JPEG bound via question_id + Task 2 essay.',
        exam_track: 'ielts',
        cefr_level: 'C2',
        duration_minutes: 60,
        pass_percent: 70,
        is_timed: true,
        topics: ['geothermal desalination', 'writing task 1 chart'],
        source: {
          publisher: 'GitHub · LuchoBazz',
          title: 'ielts-ai-dataset',
          url: 'https://github.com/LuchoBazz/ielts-ai-dataset',
          rights_url: 'https://github.com/LuchoBazz/ielts-ai-dataset/blob/main/LICENSE',
          license: 'CC-BY-4.0',
          usage: 'Integration test fixture modeling CC-BY-4.0 Writing Task 1 chart JPEG',
          verified_on: '2026-12-04',
        },
        attachments: [
          {
            id: attJpegId,
            question_id: qWriteTask1Id,
            file_name: 'geothermal-desalination-chart.jpeg',
            mime_type: 'image/jpeg',
            base64_data: jpegBytes.toString('base64'),
            sha256: sha256Hex(jpegBytes),
            alt_text: 'Geothermal desalination output chart 2010-2025',
          },
        ],
        questions: [
          {
            id: qWriteTask1Id,
            skill: 'writing',
            question_type: 'essay',
            prompt:
              '[Writing Task 1] The chart below compares geothermal desalination output across four coastal regions from 2010 to 2025. Summarise the main features.',
            options: [],
            correct_answer: null,
            explanation: 'Assess overview, accurate data selection, coherence, lexis, and grammar.',
            points: 9,
            cefr_level: 'C2',
            topics: ['geothermal desalination', 'writing task 1'],
            rubric: buildDefaultRubricForQuestion('writing', 'ielts', 9),
          },
          {
            id: qWriteTask2Id,
            skill: 'writing',
            question_type: 'essay',
            prompt:
              '[Writing Task 2] Should arid nations prioritize water recycling over coastal desalination plants? Discuss both views.',
            options: [],
            correct_answer: null,
            explanation: 'Evaluate Task Response, Coherence, Lexis, and Grammar.',
            points: 9,
            cefr_level: 'C2',
            topics: ['water policy'],
            rubric: buildDefaultRubricForQuestion('writing', 'ielts', 9),
          },
        ],
      },
    ],
  };

  const uploaded = await uploadPracticeBank(storage, preparePracticeBank(manifest));
  const inserted = await db.transaction((tx) =>
    persistPracticeBank(tx, repo, uploaded, 'published', null),
  );
  assert.deepEqual(inserted, [listenPaperId, writePaperId]);
  createdPaperIds.push(listenPaperId, writePaperId);

  const student = await ctx.actor('student');
  const mentor = await ctx.actor('teacher');
  const studentApi = await ctx.client(student);
  const courseId = randomUUID();
  const enrollmentId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id, code, title, package_units, price_vnd, onboarding_policy)
     VALUES ($1, $2, 'IELTS C2 Media', 12, 5000000, 'flexible')`,
    [courseId, `IELTSMEDIA-${courseId.slice(0, 8)}`],
  );
  await ctx.fixtures.query(
    `INSERT INTO enrollments(
       id, student_id, mentor_id, course_id, course_title_snapshot,
       package_units_snapshot, agreed_price_vnd, onboarding_policy_snapshot
     ) VALUES ($1, $2, $3, $4, 'IELTS C2 Media', 12, 5000000, 'flexible')`,
    [enrollmentId, student.id, mentor.id, courseId],
  );

  // Duration 10m with listening + writing -> blueprint 4 listening + 1 writing = 5 questions, 100% retrieved!
  const res = await studentApi.request('POST', '/api/v1/exams/ai-generate', {
    enrollment_id: enrollmentId,
    exam_track: 'ielts',
    cefr_level: 'C2',
    focus_skills: ['listening', 'writing'],
    duration_minutes: 10,
    topic_hint: 'geothermal desalination',
  });
  assert.equal(res.status, 201);
  const pkg = examPaperDetailOutputSchema.parse(res.body);
  createdPaperIds.push(pkg.id);

  assert.equal(pkg.learning_package?.provenance, 'retrieved');
  assert.equal(pkg.learning_package?.retrieved_count, 5);
  assert.equal(pkg.learning_package?.generated_count, 0);

  const mp3Att = pkg.attachments.find((a) => a.mime_type === 'audio/mpeg');
  const jpegAtt = pkg.attachments.find((a) => a.mime_type === 'image/jpeg');
  assert.ok(mp3Att, 'Expected retrieved package to link audio/mpeg MP3 attachment');
  assert.ok(jpegAtt, 'Expected retrieved package to link image/jpeg chart attachment');

  const writeQ = pkg.questions.find((q) => q.skill === 'writing');
  const listenQs = pkg.questions.filter((q) => q.skill === 'listening');
  assert.ok(writeQ);
  assert.equal(listenQs.length, 4);
  // JPEG chart stays strictly bound to the retrieved Writing Task 1 question
  assert.equal(jpegAtt.question_id, writeQ.id);
  // All 4 listening questions point to the remapped MP3 attachment and mask transcript before submit
  for (const lq of listenQs) {
    assert.equal(lq.audio_attachment_id, mp3Att.id);
    assert.equal(lq.transcript, null);
  }

  // Verify exact byte-for-byte streaming of both MP3 and JPEG from R2 storage
  const downloadedMp3 = await examsService.downloadAttachmentContent(student, mp3Att.id, false);
  assert.equal(downloadedMp3.mimeType, 'audio/mpeg');
  assert.equal(downloadedMp3.body.equals(mp3Bytes), true);

  const downloadedJpeg = await examsService.downloadAttachmentContent(student, jpegAtt.id, false);
  assert.equal(downloadedJpeg.mimeType, 'image/jpeg');
  assert.equal(downloadedJpeg.body.equals(jpegBytes), true);

  // Verify HTTP Range requests (206 Partial Content + Accept-Ranges + 416) for <audio> MP3 seeking
  const fullHttpMp3 = await studentApi.rawRequest('GET', mp3Att.content_url);
  assert.equal(fullHttpMp3.status, 200);
  assert.equal(fullHttpMp3.headers.get('accept-ranges'), 'bytes');
  assert.equal(fullHttpMp3.bytes.equals(mp3Bytes), true);

  const partialMp3 = await studentApi.rawRequest('GET', mp3Att.content_url, {
    Range: 'bytes=0-15',
  });
  assert.equal(partialMp3.status, 206);
  assert.equal(partialMp3.headers.get('accept-ranges'), 'bytes');
  assert.equal(partialMp3.headers.get('content-range'), `bytes 0-15/${mp3Bytes.length}`);
  assert.equal(partialMp3.bytes.equals(mp3Bytes.subarray(0, 16)), true);

  const invalidRangeMp3 = await studentApi.rawRequest('GET', mp3Att.content_url, {
    Range: 'bytes=999-1200',
  });
  assert.equal(invalidRangeMp3.status, 416);
  assert.equal(invalidRangeMp3.headers.get('content-range'), `bytes */${mp3Bytes.length}`);

  // Verify Retrieval First preserves accepted_answers so short_answer variants grade as correct!
  const startMediaRes = await studentApi.request(
    'POST',
    `/api/v1/exams/papers/${pkg.id}/attempts`,
    { enrollment_id: enrollmentId, attempt_mode: 'exam' },
  );
  assert.equal(startMediaRes.status, 201);
  const startedMedia = examAttemptRunnerOutputSchema.parse(startMediaRes.body);
  const depthQ = startedMedia.questions.find((q) => q.prompt.includes('intake depth'));
  assert.ok(depthQ);
  const submitMediaRes = await studentApi.request(
    'POST',
    `/api/v1/exams/attempts/${startedMedia.attempt.id}/submit`,
    {
      answers: {
        [depthQ.id]: '420 meters',
      },
    },
  );
  assert.equal(submitMediaRes.status, 201);
  const submittedMedia = examAttemptRunnerOutputSchema.parse(submitMediaRes.body);
  assert.equal(submittedMedia.attempt.grading_details[depthQ.id]?.is_correct, true);
  assert.equal(submittedMedia.attempt.grading_details[depthQ.id]?.awarded_points, 1);
});
