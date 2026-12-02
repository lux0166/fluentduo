import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  examAttemptRunnerOutputSchema,
  studentExamHubOutputSchema,
} from '../../apps/api/src/modules/exams/exams.dto';
import { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';
import { testApp } from '../helpers/test-app';

test('admin uploads and publishes a timed paper from R2 for practice and exams', async (t) => {
  const path = await mkdtemp(join(tmpdir(), 'fluentduo-practice-import-'));
  t.after(() => rm(path, { force: true, recursive: true }));
  const ctx = await testApp(process.env, { R2_STORAGE_MODE: 'local', R2_LOCAL_DIR: path });
  t.after(() => ctx.close());
  const storage = ctx.app.get(R2StorageService);
  const paperId = randomUUID();
  const questionId = randomUUID();
  const question = {
    id: questionId,
    skill: 'reading',
    question_type: 'short_answer',
    prompt: 'How many seats are available? Write the number.',
    passage: 'There are four seats available.',
    correct_answer: '4',
    explanation: 'The notice says there are four seats.',
  };
  const paper = {
    id: paperId,
    title: 'Object storage practice fixture',
    is_timed: true,
    duration_minutes: 15,
    source: {
      publisher: 'Integration test',
      title: 'Original fixture',
      usage: 'Original text for testing',
      verified_on: '2026-12-02',
    },
    questions: [question],
  };
  const admin = await ctx.client(await ctx.actor('admin'));
  const student = await ctx.actor('student');
  const api = await ctx.client(student);
  const bankPath = '/api/v1/admin/practice-bank';
  const manifest = { schema_version: 1, papers: [paper] };
  function upload(input: unknown) {
    const form = new FormData();
    form.set('file', new Blob([JSON.stringify(input)], { type: 'application/json' }), 'exams.json');
    return form;
  }
  assert.equal((await api.request('POST', bankPath + '/imports', upload(manifest))).status, 403);
  const invalid = await admin.request(
    'POST',
    bankPath + '/preview',
    upload({
      schema_version: 1,
      papers: [{ ...paper, questions: [{ ...question, correct_answer: '' }] }],
    }),
  );
  assert.equal(invalid.status, 200);
  assert.match(JSON.stringify(invalid.body), /missing_answer/);
  const preview = await admin.request('POST', bankPath + '/preview', upload(manifest));
  assert.equal(preview.status, 200);
  assert.match(JSON.stringify(preview.body), /Object storage practice fixture/);
  const before = await ctx.fixtures.query('SELECT id FROM exam_papers WHERE id = $1', [paperId]);
  assert.equal(before.rowCount, 0);
  const imported = await admin.request('POST', bankPath + '/imports', upload(manifest));
  assert.equal(imported.status, 201);
  assert.deepEqual(imported.body, { inserted: 1, existing: 0 });
  const retry = await admin.request('POST', bankPath + '/imports', upload(manifest));
  assert.equal(retry.status, 201);
  assert.deepEqual(retry.body, { inserted: 0, existing: 1 });
  const bank = await admin.request('GET', bankPath);
  assert.equal(bank.status, 200);
  assert.match(JSON.stringify(bank.body), new RegExp(paperId));
  const indexed = await ctx.fixtures.query<{ content_r2_key: string; content_sha256: string }>(
    'SELECT content_r2_key, content_sha256 FROM exam_papers WHERE id = $1',
    [paperId],
  );
  assert.ok(indexed.rows[0]?.content_r2_key);
  const object = await storage.getObject(indexed.rows[0].content_r2_key);
  assert.match(object.body.toString('utf8'), /There are four seats available/);

  const inline = await ctx.fixtures.query(
    'SELECT prompt, passage, correct_answer FROM exam_questions WHERE id = $1',
    [questionId],
  );
  assert.deepEqual(inline.rows, [{ prompt: '[R2]', passage: null, correct_answer: null }]);

  const mentor = await ctx.actor('teacher');
  const courseId = randomUUID();
  const enrollmentId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id, code, title, package_units, price_vnd, onboarding_policy)
     VALUES ($1, $2, 'Practice', 12, 4800000, 'flexible')`,
    [courseId, `R2Practice-${courseId.slice(0, 8)}`],
  );
  await ctx.fixtures.query(
    `INSERT INTO enrollments(
        id, student_id, mentor_id, course_id, course_title_snapshot,
        package_units_snapshot, agreed_price_vnd, onboarding_policy_snapshot
     ) VALUES ($1, $2, $3, $4, 'Practice', 12, 4800000, 'flexible')`,
    [enrollmentId, student.id, mentor.id, courseId],
  );
  const hub = await api.request('GET', `/api/v1/exams/student-hub?enrollment_id=${enrollmentId}`);
  assert.equal(hub.status, 200);
  assert.ok(
    !studentExamHubOutputSchema.parse(hub.body).practice_bank.some((entry) => entry.id === paperId),
  );
  const publishPath = bankPath + '/' + paperId + '/publish';
  await ctx.fixtures.query('UPDATE exam_papers SET content_sha256 = $2 WHERE id = $1', [
    paperId,
    '0'.repeat(64),
  ]);
  assert.equal((await admin.request('POST', publishPath)).status, 409);
  await ctx.fixtures.query('UPDATE exam_papers SET content_sha256 = $2 WHERE id = $1', [
    paperId,
    indexed.rows[0].content_sha256,
  ]);
  const publish = await admin.request('POST', publishPath);
  assert.equal(publish.status, 200);
  const publishedHub = await api.request(
    'GET',
    `/api/v1/exams/student-hub?enrollment_id=${enrollmentId}`,
  );
  assert.equal(publishedHub.status, 200);
  const papers = studentExamHubOutputSchema.parse(publishedHub.body).practice_bank;
  assert.equal(papers.find((entry) => entry.id === paperId)?.stored_in_r2, true);

  const start = await api.request('POST', `/api/v1/exams/papers/${paperId}/attempts`, {
    enrollment_id: enrollmentId,
    attempt_mode: 'practice',
  });
  assert.equal(start.status, 201);
  const { attempt, questions } = examAttemptRunnerOutputSchema.parse(start.body);
  assert.equal(questions[0]?.prompt, question.prompt);
  assert.equal(questions[0]?.passage, question.passage);
  assert.equal(questions[0]?.correct_answer, null);
  assert.equal(questions[0]?.explanation, null);
  const check = await api.request('POST', `/api/v1/exams/attempts/${attempt.id}/check-question`, {
    question_id: questionId,
    answer: '4',
  });
  assert.equal(check.status, 409);
  await ctx.fixtures.query('UPDATE exam_attempts SET grading_details = $2 WHERE id = $1', [
    attempt.id,
    { [questionId]: { is_correct: true } },
  ]);
  const openAttempt = await api.request('GET', `/api/v1/exams/attempts/${attempt.id}`);
  assert.equal(openAttempt.status, 200);
  const open = examAttemptRunnerOutputSchema.parse(openAttempt.body);
  assert.equal(open.questions[0]?.correct_answer, null);
  assert.deepEqual(open.attempt.grading_details, {});

  const submit = await api.request('POST', `/api/v1/exams/attempts/${attempt.id}/submit`, {
    answers: { [questionId]: '4' },
  });
  assert.equal(submit.status, 201);
  const result = examAttemptRunnerOutputSchema.parse(submit.body);
  assert.equal(result.attempt.percent_score, 100);
  assert.equal(result.questions[0]?.explanation, question.explanation);

  const exam = await api.request('POST', `/api/v1/exams/papers/${paperId}/attempts`, {
    enrollment_id: enrollmentId,
    attempt_mode: 'exam',
  });
  assert.equal(exam.status, 201);
  const timed = examAttemptRunnerOutputSchema.parse(exam.body);
  assert.equal(timed.attempt.expires_at, '2026-10-24T00:15:00.000Z');
  assert.equal(timed.questions[0]?.correct_answer, null);
  const examSubmit = await api.request(
    'POST',
    `/api/v1/exams/attempts/${timed.attempt.id}/submit`,
    {
      answers: { [questionId]: '4' },
    },
  );
  assert.equal(examSubmit.status, 201);
  assert.equal(examAttemptRunnerOutputSchema.parse(examSubmit.body).attempt.percent_score, 100);
});
