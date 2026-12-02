import { strict as assert } from 'node:assert';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ExamContentStore } from '../../apps/api/src/modules/exams/exam-content.store';
import type { ExamAttemptRow } from '../../apps/api/src/modules/exams/exams.repository';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { validateAttachmentUpload } from '../../apps/api/src/shared/storage/file-policy';
import { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';

const BASE_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'test',
  APP_ORIGIN: 'https://fluentduo.test',
  DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/fluentduo_test',
  CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
};

const SAMPLE_DRAFT_QUESTIONS = [
  {
    skill: 'reading' as const,
    question_type: 'mcq' as const,
    passage: 'Climate change impacts coastal aquifers.',
    prompt: 'What is at risk according to the passage?',
    options: [
      { key: 'A', text: 'Coastal aquifers' },
      { key: 'B', text: 'Mountain railways' },
    ],
    correct_answer: 'A',
    explanation: 'Câu đầu nêu rõ coastal aquifers đang chịu tác động.',
    points: 2,
  },
];

function makeBaseAttempt(overrides: Partial<ExamAttemptRow> = {}): ExamAttemptRow {
  const now = new Date('2026-12-02T10:00:00.000Z');
  return {
    id: 'att-1',
    paper_id: 'paper-1',
    paper_title: 'IELTS Reading Mini',
    source_type: 'teacher',
    exam_track: 'ielts',
    cefr_level: 'B2',
    duration_minutes: 20,
    pass_percent: 70,
    enrollment_id: 'enr-1',
    student_id: 'stu-1',
    student_name: 'Minh Anh',
    assignment_id: null,
    attempt_mode: 'exam',
    status: 'submitted',
    question_ids: ['q-1'],
    answers: {},
    grading_details: {},
    answers_r2_key: null,
    answers_sha256: null,
    grading_r2_key: null,
    grading_sha256: null,
    auto_score: 2,
    manual_score: null,
    total_score: 2,
    max_score: 2,
    percent_score: 100,
    needs_teacher_review: false,
    teacher_feedback: '',
    reviewed_by: null,
    reviewed_at: null,
    started_at: now,
    expires_at: null,
    submitted_at: now,
    version: 1,
    ...overrides,
  };
}

test('ExamContentStore keeps inline rows when R2 storage is disabled', async () => {
  const disabledStorage = new R2StorageService(new AppConfig(BASE_ENV));
  const store = new ExamContentStore(disabledStorage);
  assert.equal(store.isActive, false);

  const writtenPaper = await store.writePaperQuestions('paper-1', SAMPLE_DRAFT_QUESTIONS);
  assert.equal(writtenPaper.r2Key, null);
  assert.equal(writtenPaper.sha256, null);
  assert.equal(writtenPaper.inlineQuestions[0]?.prompt, SAMPLE_DRAFT_QUESTIONS[0]?.prompt);

  const writtenAnswers = await store.writeAttemptAnswers('paper-1', 'att-1', { 'q-1': 'A' });
  assert.equal(writtenAnswers.r2Key, null);
  assert.deepEqual(writtenAnswers.inlineAnswers, { 'q-1': 'A' });

  const writtenGrading = await store.writeAttemptGrading(
    'paper-1',
    'att-1',
    {
      'q-1': {
        awarded_points: 2,
        max_points: 2,
        is_correct: true,
        needs_manual: false,
        comment: null,
      },
    },
    'Rất tốt',
  );
  assert.equal(writtenGrading.r2Key, null);
  assert.equal(writtenGrading.inlineFeedback, 'Rất tốt');
});

test('ExamContentStore offloads paper questions, answers, and grading to R2 and hydrates accurately', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fluentduo-exams-r2-'));
  try {
    const cfg = new AppConfig({
      ...BASE_ENV,
      R2_STORAGE_MODE: 'local',
      R2_LOCAL_DIR: dir,
      R2_KEY_PREFIX: 'fluentduo-test',
    });
    const storage = new R2StorageService(cfg);
    const store = new ExamContentStore(storage);
    assert.equal(store.isActive, true);

    const writtenPaper = await store.writePaperQuestions('paper-r2', SAMPLE_DRAFT_QUESTIONS);
    assert.ok(writtenPaper.r2Key?.startsWith('fluentduo-test/exams/paper-r2/paper-'));
    assert.match(writtenPaper.sha256 ?? '', /^[0-9a-f]{64}$/);
    assert.equal(writtenPaper.inlineQuestions[0]?.prompt, '[R2]');
    assert.equal(writtenPaper.fullQuestions[0]?.correct_answer, 'A');

    const hydratedQuestions = await store.readPaperQuestionsOrFallback(
      writtenPaper.inlineQuestions,
      writtenPaper.r2Key,
    );
    assert.equal(hydratedQuestions[0]?.prompt, SAMPLE_DRAFT_QUESTIONS[0]?.prompt);
    assert.equal(hydratedQuestions[0]?.correct_answer, 'A');
    assert.equal(hydratedQuestions[0]?.explanation, SAMPLE_DRAFT_QUESTIONS[0]?.explanation);

    const firstQuestion = hydratedQuestions[0];
    assert.ok(firstQuestion);
    const qId = firstQuestion.id;
    const answers = { [qId]: 'A' };
    const grading = {
      [qId]: {
        awarded_points: 2,
        max_points: 2,
        is_correct: true,
        needs_manual: false,
        comment: 'Chuẩn xác',
      },
    };
    const storedAns = await store.writeAttemptAnswers('paper-r2', 'att-r2', answers);
    const storedGrad = await store.writeAttemptGrading('paper-r2', 'att-r2', grading, 'Tốt lắm');
    assert.deepEqual(storedAns.inlineAnswers, {});
    assert.deepEqual(storedGrad.inlineGrading, {});
    assert.equal(storedGrad.inlineFeedback, '');

    const hydratedAttempt = await store.hydrateAttempt(
      makeBaseAttempt({
        paper_id: 'paper-r2',
        id: 'att-r2',
        answers_r2_key: storedAns.r2Key,
        answers_sha256: storedAns.sha256,
        grading_r2_key: storedGrad.r2Key,
        grading_sha256: storedGrad.sha256,
      }),
    );
    assert.deepEqual(hydratedAttempt.answers, answers);
    assert.deepEqual(hydratedAttempt.grading_details, grading);
    assert.equal(hydratedAttempt.teacher_feedback, 'Tốt lắm');

    await store.deleteBestEffort(writtenPaper.r2Key);
    const fallback = await store.readPaperQuestionsOrFallback(
      writtenPaper.inlineQuestions,
      writtenPaper.r2Key,
    );
    assert.equal(fallback[0]?.prompt, '[R2]');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('exam attachment validation enforces magic bytes for PDF/PNG and rejects spoofed binaries', () => {
  const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'utf8');
  const validatedPdf = validateAttachmentUpload(
    {
      originalName: 'ielts-reading.pdf',
      reportedMimeType: 'application/pdf',
      buffer: validPdf,
    },
    1024 * 1024,
  );
  assert.equal(validatedPdf.mimeType, 'application/pdf');
  assert.equal(validatedPdf.inlineSafe, true);

  assert.throws(
    () =>
      validateAttachmentUpload(
        {
          originalName: 'fake-audio.mp3',
          reportedMimeType: 'audio/mpeg',
          buffer: Buffer.from('not-an-mp3-stream', 'utf8'),
        },
        1024 * 1024,
      ),
    /does not match its declared file format/,
  );
});
