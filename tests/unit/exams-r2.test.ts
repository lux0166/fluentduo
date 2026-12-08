import { strict as assert } from 'node:assert';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type RequestListener } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { ExamContentStore } from '../../apps/api/src/modules/exams/exam-content.store';
import {
  ExamsRepository,
  type ExamAttemptRow,
  type ExamPaperRow,
} from '../../apps/api/src/modules/exams/exams.repository';
import { ExamsService } from '../../apps/api/src/modules/exams/exams.service';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import type { Clock } from '../../apps/api/src/shared/clock/clock';
import type { Database, SqlClient } from '../../apps/api/src/shared/database/database';
import { validateAttachmentUpload } from '../../apps/api/src/shared/storage/file-policy';
import { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';
import {
  TEACHER_EXAM_PAPER_BODY_LIMIT,
  TEACHER_EXAM_PAPER_ROUTE_PREFIX,
} from '../../apps/api/src/bootstrap/create-app';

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

test('ExamsRepository.updatePaper performs diff-upsert preserving kept exam_questions.id and attachments', async () => {
  const repo = new ExamsRepository();
  const executedSql: Array<{ text: string; params?: readonly unknown[] }> = [];
  const now = new Date('2026-12-06T08:00:00Z');
  const existingIds = ['q-keep-1', 'q-keep-2', 'q-delete-3'];

  const fakeSql: SqlClient = {
    query: async <T = Record<string, unknown>>(text: string, params?: readonly unknown[]) => {
      executedSql.push({ text, ...(params ? { params } : {}) });
      if (text.includes('SELECT id FROM exam_questions WHERE paper_id = $1')) {
        return {
          rows: existingIds.map((id) => ({ id })) as unknown as T[],
          rowCount: existingIds.length,
        };
      }
      if (text.includes('FROM exam_papers p')) {
        return {
          rows: [
            {
              id: 'paper-diff-1',
              source_type: 'teacher',
              status: 'draft',
              visibility: 'assigned',
              title: 'Updated Paper',
              summary: 'Summary',
              exam_track: 'ielts',
              cefr_level: 'B2',
              focus_skills: ['reading'],
              duration_minutes: 20,
              pass_percent: 70,
              is_timed: true,
              author_id: 'teacher-1',
              author_name: 'Teacher',
              enrollment_id: null,
              ai_metadata: null,
              source_metadata: null,
              content_r2_key: null,
              content_sha256: null,
              attachment_count: 1,
              total_points: 3,
              question_count: 3,
              created_at: now,
              updated_at: now,
              version: 2,
            } satisfies ExamPaperRow,
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      return { rows: [] as T[], rowCount: 1 };
    },
  };

  await repo.updatePaper(fakeSql, 'paper-diff-1', {
    title: 'Updated Paper',
    questions: [
      {
        id: 'q-keep-2',
        skill: 'reading',
        question_type: 'mcq',
        passage: null,
        prompt: 'Reordered kept Q2',
        options: [
          { key: 'A', text: 'A' },
          { key: 'B', text: 'B' },
        ],
        correct_answer: 'A',
        explanation: 'ok',
        points: 1,
      },
      {
        id: 'q-keep-1',
        skill: 'reading',
        question_type: 'mcq',
        passage: null,
        prompt: 'Reordered kept Q1',
        options: [
          { key: 'A', text: 'A' },
          { key: 'B', text: 'B' },
        ],
        correct_answer: 'B',
        explanation: 'ok',
        points: 1,
      },
      {
        id: 'q-new-4',
        skill: 'reading',
        question_type: 'short_answer',
        passage: null,
        prompt: 'Newly inserted Q4',
        options: [],
        correct_answer: 'yes',
        explanation: 'ok',
        points: 1,
      },
    ],
  });

  // Must NEVER blanket-delete all questions (which cascades exam_attachments).
  const blanketDelete = executedSql.find((q) =>
    /DELETE\s+FROM\s+exam_questions\s+WHERE\s+paper_id\s*=\s*\$1\s*$/i.test(q.text.trim()),
  );
  assert.equal(
    blanketDelete,
    undefined,
    'updatePaper must not DELETE all exam_questions for paper',
  );

  // Must delete ONLY the removed question ID (q-delete-3).
  const targetedDelete = executedSql.find(
    (q) => q.text.includes('DELETE FROM exam_questions') && q.text.includes('ANY($2'),
  );
  assert.ok(targetedDelete, 'updatePaper should delete only removed question IDs');
  assert.deepEqual(targetedDelete.params?.[1], ['q-delete-3']);

  // Must shift order_index temporarily before updating kept rows in-place.
  const shiftUpdate = executedSql.find((q) => q.text.includes('order_index + 10000'));
  assert.ok(
    shiftUpdate,
    'updatePaper should temporarily shift order_index to prevent UNIQUE collisions',
  );

  const inPlaceUpdates = executedSql.filter(
    (q) => q.text.includes('UPDATE exam_questions') && q.text.includes('WHERE id = $1'),
  );
  assert.equal(inPlaceUpdates.length, 2, 'kept questions should be updated in place');

  const inserts = executedSql.filter((q) => q.text.includes('INSERT INTO exam_questions'));
  assert.equal(inserts.length, 1, 'only new questions should be inserted');
});

test('ExamsService.generateTeacherAiExam creates draft teacher paper and publishAndAssignPaper enforces mentor IDOR', async () => {
  const teacher: Actor = {
    id: 'teacher-1',
    display_name: 'Teacher One',
    email: 't1@test.local',
    roles: ['teacher'],
    permissions: [],
    must_change_password: false,
    session_id: 'sess-t1',
    csrf_token_hash: 'csrf-t1',
  };
  const otherTeacher: Actor = {
    id: 'teacher-2',
    display_name: 'Teacher Two',
    email: 't2@test.local',
    roles: ['teacher'],
    permissions: [],
    must_change_password: false,
    session_id: 'sess-t2',
    csrf_token_hash: 'csrf-t2',
  };
  const now = new Date('2026-12-06T09:00:00Z');
  let insertedStatus = '';
  let insertedSource = '';
  let publishedStatus = '';
  const assignedEnrollmentIds: string[] = [];

  const draftPaper: ExamPaperRow = {
    id: 'paper-t-1',
    source_type: 'teacher',
    status: 'draft',
    visibility: 'assigned',
    title: 'Teacher AI Draft',
    summary: 'Draft summary',
    exam_track: 'ielts',
    cefr_level: 'B2',
    focus_skills: ['reading', 'writing'],
    duration_minutes: 20,
    pass_percent: 70,
    is_timed: true,
    author_id: teacher.id,
    author_name: 'Teacher One',
    enrollment_id: null,
    ai_metadata: null,
    source_metadata: null,
    content_r2_key: null,
    content_sha256: null,
    attachment_count: 0,
    total_points: 10,
    question_count: 5,
    created_at: now,
    updated_at: now,
    version: 1,
  };

  const fakeSql: SqlClient = {
    query: async <T = Record<string, unknown>>(text: string, params?: readonly unknown[]) => {
      if (text.includes('FROM enrollments')) {
        const eid = String(params?.[0] ?? '');
        if (eid === 'enr-other-mentor') {
          return {
            rows: [
              {
                id: eid,
                student_id: 'stu-2',
                mentor_id: otherTeacher.id,
                status: 'active',
                version: 1,
              },
            ] as unknown as T[],
            rowCount: 1,
          };
        }
        return {
          rows: [
            {
              id: eid,
              student_id: 'stu-1',
              mentor_id: teacher.id,
              status: 'active',
              version: 1,
            },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const fakeDb = {
    transaction: async <T>(fn: (tx: SqlClient) => Promise<T>) => fn(fakeSql),
  } as unknown as Database;
  const fakeClock = { now: () => now } as Clock;
  const fakeRepo = {
    listPublishedBankPapersForRetrieval: async () => [],
    listQuestionsForPapers: async () => new Map(),
    listAttachmentsForPapers: async () => new Map(),
    insertPaperWithQuestions: async (_tx: SqlClient, input: Record<string, unknown>) => {
      insertedStatus = String(input.status);
      insertedSource = String(input.source_type);
      return { ...draftPaper, title: String(input.title) };
    },
    insertAttachment: async () => {
      throw new Error('unused');
    },
    findPaper: async () => draftPaper,
    updatePaper: async (_tx: SqlClient, _id: string, patch: Record<string, unknown>) => {
      publishedStatus = String(patch.status ?? draftPaper.status);
      return { ...draftPaper, status: 'published', version: 2 };
    },
    upsertAssignment: async (_tx: SqlClient, input: { enrollment_id: string }) => {
      assignedEnrollmentIds.push(input.enrollment_id);
      return {
        id: `assign-${input.enrollment_id}`,
        paper_id: draftPaper.id,
        enrollment_id: input.enrollment_id,
        assigned_by: teacher.id,
        due_at: null,
        max_attempts: 2,
        note: '',
        created_at: now,
      };
    },
  } as unknown as ExamsRepository;

  const contentStore = new ExamContentStore(new R2StorageService(new AppConfig(BASE_ENV)));
  const service = new ExamsService(fakeDb, fakeClock, fakeRepo, contentStore);

  const generated = await service.generateTeacherAiExam(teacher, {
    exam_track: 'ielts',
    cefr_level: 'B2',
    focus_skills: ['reading', 'writing'],
    duration_minutes: 20,
    generation_mode: 'generate_only',
  });
  assert.equal(insertedSource, 'teacher');
  assert.equal(insertedStatus, 'draft');
  assert.equal(generated.status, 'draft');

  // Batch publish & assign succeeds for mentor's enrollments.
  const published = await service.publishAndAssignPaper(teacher, draftPaper.id, {
    visibility: 'assigned',
    enrollment_ids: ['enr-1', 'enr-2'],
    max_attempts: 2,
    note: 'Làm trước buổi học tới',
  });
  assert.equal(publishedStatus, 'published');
  assert.equal(published.assignments.length, 2);
  assert.deepEqual(assignedEnrollmentIds, ['enr-1', 'enr-2']);

  // IDOR check: teacher cannot publish-and-assign to another mentor's enrollment.
  await assert.rejects(
    () =>
      service.publishAndAssignPaper(teacher, draftPaper.id, {
        visibility: 'assigned',
        enrollment_ids: ['enr-other-mentor'],
        max_attempts: 1,
        note: '',
      }),
    /FORBIDDEN|NOT_FOUND/,
  );
});

test('scoped 512kb JSON body parser accepts >64kb on teacher paper route while keeping 64kb limit elsewhere', async () => {
  assert.equal(TEACHER_EXAM_PAPER_ROUTE_PREFIX, '/api/v1/exams/teacher/papers');
  assert.equal(TEACHER_EXAM_PAPER_BODY_LIMIT, '512kb');

  const apiRequire = createRequire(resolve(process.cwd(), 'apps/api/package.json'));
  type ExpressFactory = {
    (): RequestListener & {
      use: (...args: unknown[]) => void;
      patch: (
        path: string,
        handler: (
          req: { body: unknown },
          res: { status: (code: number) => { json: (v: unknown) => void } },
        ) => void,
      ) => void;
      post: (
        path: string,
        handler: (
          req: { body: unknown },
          res: { status: (code: number) => { json: (v: unknown) => void } },
        ) => void,
      ) => void;
    };
    json: (opts: { limit: string }) => unknown;
  };
  const express = apiRequire('express') as ExpressFactory;
  const app = express();
  app.use(TEACHER_EXAM_PAPER_ROUTE_PREFIX, express.json({ limit: TEACHER_EXAM_PAPER_BODY_LIMIT }));
  app.use(express.json({ limit: '64kb' }));
  app.patch('/api/v1/exams/teacher/papers/:id', (req, res) => {
    res.status(200).json({ ok: true, size: JSON.stringify(req.body).length });
  });
  app.post('/api/v1/auth/sessions', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const base = `http://127.0.0.1:${addr.port}`;
    const payload120kb = JSON.stringify({ data: 'x'.repeat(120 * 1024) });

    const teacherRes = await fetch(`${base}/api/v1/exams/teacher/papers/123`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: payload120kb,
    });
    assert.equal(teacherRes.status, 200, 'teacher paper route should accept 120kb JSON body');

    const globalRes = await fetch(`${base}/api/v1/auth/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload120kb,
    });
    assert.equal(globalRes.status, 413, 'other routes must still reject >64kb JSON body with 413');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
