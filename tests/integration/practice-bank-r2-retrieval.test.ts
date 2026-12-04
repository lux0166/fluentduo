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

  // Verify masking during active exam & reveal after submit (transcript + rubric.sample_answer)
  const retrievedWritingQ = retrievedPkg.questions.find((q) => q.skill === 'writing');
  const retrievedListenQ = retrievedPkg.questions.find((q) => q.skill === 'listening');
  assert.ok(retrievedWritingQ?.rubric);
  assert.equal(retrievedWritingQ.rubric.sample_answer, undefined);
  assert.equal(retrievedListenQ?.transcript, null);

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
  //    student's retrieved personalized learning package MUST still serve exact WAV bytes!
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

  // 4. Retrieval First -> 'hybrid' (bank has reading for IELTS C1, missing speaking -> retrieves reading + generates speaking!)
  const hybridRes = await studentApi.request('POST', '/api/v1/exams/ai-generate', {
    enrollment_id: enrollmentId,
    exam_track: 'ielts',
    cefr_level: 'C1',
    focus_skills: ['reading', 'speaking'],
    duration_minutes: 15,
    topic_hint: 'renewable energy',
  });
  assert.equal(hybridRes.status, 201);
  const hybridPkg = examPaperDetailOutputSchema.parse(hybridRes.body);
  createdPaperIds.push(hybridPkg.id);
  assert.equal(hybridPkg.learning_package?.provenance, 'hybrid');
  assert.ok((hybridPkg.learning_package?.retrieved_count ?? 0) >= 2);
  assert.ok((hybridPkg.learning_package?.generated_count ?? 0) >= 1);
  assert.equal(hybridPkg.learning_package?.validation.passed, true);
  assert.ok(hybridPkg.questions.some((q) => q.skill === 'speaking' && Boolean(q.rubric)));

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
