import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CAT_MAX_ITEMS,
  CAT_MIN_ITEMS,
  CAT_SE_THRESHOLD,
  difficultyForCefr,
  estimateThetaEap,
  selectNextAdaptiveItem,
  shouldStopAdaptiveTest,
  thetaToCefr,
  type AdaptivePoolItem,
  type AdaptiveResponseRecord,
} from '../../apps/api/src/modules/exams/adaptive-cat.policy';
import { ExamsService } from '../../apps/api/src/modules/exams/exams.service';
import {
  ExamsRepository,
  type ExamAttemptRow,
  type ExamPaperRow,
} from '../../apps/api/src/modules/exams/exams.repository';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { ExamContentStore } from '../../apps/api/src/modules/exams/exam-content.store';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import type { Database, SqlClient } from '../../apps/api/src/shared/database/database';
import type { Clock } from '../../apps/api/src/shared/clock/clock';

function makeItem(
  overrides: Partial<AdaptivePoolItem> & { question_id: string },
): AdaptivePoolItem {
  const cefr = overrides.cefr_level ?? 'B2';
  return {
    question_id: overrides.question_id,
    paper_id: overrides.paper_id ?? `paper-${overrides.question_id}`,
    content_r2_key: overrides.content_r2_key ?? null,
    skill: overrides.skill ?? 'reading',
    question_type: overrides.question_type ?? 'mcq',
    cefr_level: cefr,
    exam_track: overrides.exam_track ?? 'ielts',
    b: overrides.b ?? difficultyForCefr(cefr),
    points: overrides.points ?? 1,
    audio_attachment_id: overrides.audio_attachment_id ?? null,
  };
}

test('estimateThetaEap moves theta up on correct answers, down on wrong answers, and shrinks SE monotonically', () => {
  const empty = estimateThetaEap([]);
  assert.equal(empty.theta, 0);
  assert.ok(empty.se >= 0.9 && empty.se <= 1.05);

  const correctTrail: AdaptiveResponseRecord[] = [];
  let prevTheta = empty.theta;
  let prevSe = empty.se;
  for (const b of [-0.5, 0.4, 1.3, 2.1, 2.1, 2.1]) {
    correctTrail.push({ b, is_correct: true });
    const est = estimateThetaEap(correctTrail);
    assert.ok(est.theta > prevTheta, `expected theta ${est.theta} > ${prevTheta}`);
    assert.ok(est.se < prevSe, `expected SE ${est.se} < ${prevSe}`);
    prevTheta = est.theta;
    prevSe = est.se;
  }
  assert.ok(['C1', 'C2'].includes(thetaToCefr(prevTheta)));

  const wrongTrail: AdaptiveResponseRecord[] = [];
  let lowTheta = empty.theta;
  for (const b of [0.4, -0.5, -1.4, -1.4, -1.4, -1.4, -1.4, -1.4]) {
    wrongTrail.push({ b, is_correct: false });
    const est = estimateThetaEap(wrongTrail);
    assert.ok(est.theta < lowTheta, `expected theta ${est.theta} < ${lowTheta}`);
    lowTheta = est.theta;
  }
  assert.equal(
    thetaToCefr(lowTheta),
    'A1',
    'very low theta should infer A1 even without A1 bank items',
  );
});

test('selectNextAdaptiveItem prefers same exam_track near theta, never repeats items, and falls back cross-track for boundary levels', () => {
  const pool: AdaptivePoolItem[] = [
    makeItem({ question_id: 'q-cefr-a2', exam_track: 'cefr', cefr_level: 'A2', skill: 'reading' }),
    makeItem({
      question_id: 'q-ielts-b1',
      exam_track: 'ielts',
      cefr_level: 'B1',
      skill: 'reading',
    }),
    makeItem({
      question_id: 'q-ielts-b2',
      exam_track: 'ielts',
      cefr_level: 'B2',
      skill: 'reading',
    }),
    makeItem({
      question_id: 'q-toeic-b2',
      exam_track: 'toeic',
      cefr_level: 'B2',
      skill: 'reading',
    }),
    makeItem({ question_id: 'q-cefr-c2', exam_track: 'cefr', cefr_level: 'C2', skill: 'reading' }),
  ];

  // Near B2 (theta = 0.35), same track (ielts B2) beats toeic B2 via +0.35 preference bonus.
  const first = selectNextAdaptiveItem({
    pool,
    askedQuestionIds: new Set(),
    theta: 0.35,
    targetTrack: 'ielts',
    focusSkills: ['reading'],
    askedSkillCounts: { reading: 0, listening: 0 },
  });
  assert.equal(first?.question_id, 'q-ielts-b2');

  // Never repeats an already-asked question.
  const second = selectNextAdaptiveItem({
    pool,
    askedQuestionIds: new Set(['q-ielts-b2']),
    theta: 0.35,
    targetTrack: 'ielts',
    focusSkills: ['reading'],
    askedSkillCounts: { reading: 1, listening: 0 },
  });
  assert.notEqual(second?.question_id, 'q-ielts-b2');

  // Cross-track fallback: learner drops to A2 (theta = -1.5), IELTS has no A2, so CEFR A2 wins.
  const lowPick = selectNextAdaptiveItem({
    pool,
    askedQuestionIds: new Set(['q-ielts-b2']),
    theta: -1.5,
    targetTrack: 'ielts',
    focusSkills: ['reading'],
    askedSkillCounts: { reading: 1, listening: 0 },
  });
  assert.equal(lowPick?.question_id, 'q-cefr-a2');

  // Cross-track fallback at top end: theta = 2.1 picks CEFR C2 when IELTS has no C1/C2.
  const highPick = selectNextAdaptiveItem({
    pool,
    askedQuestionIds: new Set(['q-ielts-b2']),
    theta: 2.1,
    targetTrack: 'ielts',
    focusSkills: ['reading'],
    askedSkillCounts: { reading: 1, listening: 0 },
  });
  assert.equal(highPick?.question_id, 'q-cefr-c2');
});

test('selectNextAdaptiveItem balances listening and reading when both skills are requested', () => {
  const pool: AdaptivePoolItem[] = [
    makeItem({ question_id: 'q-read-1', skill: 'reading', cefr_level: 'B2', exam_track: 'ielts' }),
    makeItem({ question_id: 'q-read-2', skill: 'reading', cefr_level: 'B2', exam_track: 'ielts' }),
    makeItem({
      question_id: 'q-list-1',
      skill: 'listening',
      cefr_level: 'B2',
      exam_track: 'ielts',
    }),
  ];

  const picked = selectNextAdaptiveItem({
    pool,
    askedQuestionIds: new Set(['q-read-1']),
    theta: 0.4,
    targetTrack: 'ielts',
    focusSkills: ['listening', 'reading'],
    askedSkillCounts: { reading: 1, listening: 0 },
  });
  assert.equal(picked?.question_id, 'q-list-1');
});

test('shouldStopAdaptiveTest enforces min/max items and SE threshold', () => {
  assert.equal(CAT_MIN_ITEMS, 6);
  assert.equal(CAT_MAX_ITEMS, 16);
  assert.equal(CAT_SE_THRESHOLD, 0.35);

  assert.equal(shouldStopAdaptiveTest(5, 0.25, 10), false);
  assert.equal(shouldStopAdaptiveTest(6, 0.36, 10), false);
  assert.equal(shouldStopAdaptiveTest(6, 0.35, 10), true);
  assert.equal(shouldStopAdaptiveTest(16, 0.5, 10), true);
  assert.equal(shouldStopAdaptiveTest(3, 0.8, 0), true);
});

test('ExamsService adaptive flow performs <= 1 R2 read per step and runs FSRS post-submit sync on completion', async () => {
  const student: Actor = {
    id: 'stu-cat-1',
    display_name: 'Student CAT',
    email: 'cat@test.local',
    roles: ['student'],
    permissions: [],
    must_change_password: false,
    session_id: 'sess-cat-1',
    csrf_token_hash: 'csrf-cat',
  };
  const enrollmentId = 'enr-cat-1';
  const now = new Date('2026-12-06T08:00:00Z');
  const pool: AdaptivePoolItem[] = [
    makeItem({
      question_id: 'q-cat-1',
      paper_id: 'paper-1',
      content_r2_key: 'r2/paper-1.json',
      exam_track: 'ielts',
      cefr_level: 'B1',
      skill: 'reading',
    }),
    makeItem({
      question_id: 'q-cat-2',
      paper_id: 'paper-2',
      content_r2_key: 'r2/paper-2.json',
      exam_track: 'ielts',
      cefr_level: 'B2',
      skill: 'reading',
    }),
  ];

  let r2Reads = 0;
  let storedAttempt: ExamAttemptRow | null = null;
  const finalizedAdaptiveStates: Array<ExamAttemptRow['adaptive_state']> = [];
  let reviewCardUpserts = 0;

  const fakePaper: ExamPaperRow = {
    id: 'paper-1',
    source_type: 'bank',
    status: 'published',
    visibility: 'library',
    title: 'Bank Paper 1',
    summary: 'Summary',
    exam_track: 'ielts',
    cefr_level: 'B1',
    focus_skills: ['reading'],
    duration_minutes: 20,
    pass_percent: 70,
    is_timed: true,
    author_id: null,
    author_name: null,
    enrollment_id: null,
    ai_metadata: null,
    source_metadata: null,
    content_r2_key: 'r2/paper-1.json',
    content_sha256: null,
    attachment_count: 0,
    total_points: 2,
    question_count: 2,
    created_at: now,
    updated_at: now,
    version: 1,
  };

  const fakeSql: SqlClient = {
    query: async <T = Record<string, unknown>>(text: string) => {
      if (text.includes('FROM enrollments')) {
        return {
          rows: [
            {
              id: enrollmentId,
              student_id: student.id,
              mentor_id: 'teacher-1',
              status: 'active',
              version: 1,
            },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      if (text.includes('INSERT INTO ai_practice_review_cards')) {
        reviewCardUpserts += 1;
        return { rows: [] as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const fakeDb = {
    transaction: async <T>(fn: (tx: SqlClient) => Promise<T>) => fn(fakeSql),
  } as unknown as Database;

  const fakeClock = { now: () => now } as Clock;

  const fakeRepo = {
    listAdaptiveBankPool: async () => pool,
    findPaper: async () => fakePaper,
    listPaperQuestions: async () => [],
    listAttachmentsForPaper: async () => [],
    listAttachmentsForPapers: async () => new Map(),
    insertAttempt: async (_tx: SqlClient, input: Record<string, unknown>) => {
      storedAttempt = {
        id: 'att-cat-1',
        paper_id: String(input.paper_id),
        paper_title: fakePaper.title,
        source_type: 'bank',
        exam_track: 'ielts',
        cefr_level: 'B1',
        duration_minutes: 20,
        pass_percent: 70,
        enrollment_id: enrollmentId,
        student_id: student.id,
        student_name: 'Student',
        assignment_id: null,
        attempt_mode: 'adaptive',
        status: 'in_progress',
        question_ids: input.question_ids as string[],
        answers: {},
        grading_details: {},
        answers_r2_key: null,
        answers_sha256: null,
        grading_r2_key: null,
        grading_sha256: null,
        auto_score: 0,
        manual_score: null,
        total_score: 0,
        max_score: Number(input.max_score),
        percent_score: 0,
        needs_teacher_review: false,
        teacher_feedback: '',
        reviewed_by: null,
        reviewed_at: null,
        started_at: now,
        expires_at: null,
        submitted_at: null,
        adaptive_state: (input.adaptive_state ?? null) as NonNullable<
          ExamAttemptRow['adaptive_state']
        > | null,
        post_submit_summary: null,
        version: 1,
      };
      return storedAttempt;
    },
    findAttempt: async () => storedAttempt,
    updateAdaptiveAttemptStep: async (
      _tx: SqlClient,
      _id: string,
      payload: Record<string, unknown>,
    ) => {
      assert.ok(storedAttempt);
      storedAttempt = {
        ...storedAttempt,
        question_ids: payload.question_ids as string[],
        answers: payload.answers as Record<string, string>,
        grading_details: payload.grading_details as ExamAttemptRow['grading_details'],
        auto_score: Number(payload.auto_score),
        total_score: Number(payload.total_score),
        max_score: Number(payload.max_score),
        percent_score: Number(payload.percent_score),
        adaptive_state: (payload.adaptive_state ?? null) as NonNullable<
          ExamAttemptRow['adaptive_state']
        > | null,
        version: storedAttempt.version + 1,
      };
      return storedAttempt;
    },
    finalizeAttemptSubmission: async (
      _tx: SqlClient,
      _id: string,
      payload: Record<string, unknown>,
    ) => {
      assert.ok(storedAttempt);
      storedAttempt = {
        ...storedAttempt,
        status: 'graded',
        answers: payload.answers as Record<string, string>,
        grading_details: payload.grading_details as ExamAttemptRow['grading_details'],
        auto_score: Number(payload.auto_score),
        manual_score: 0,
        total_score: Number(payload.total_score),
        max_score: Number(payload.max_score),
        percent_score: Number(payload.percent_score),
        submitted_at: now,
        post_submit_summary: (payload.post_submit_summary ?? null) as NonNullable<
          ExamAttemptRow['post_submit_summary']
        > | null,
        adaptive_state: (payload.adaptive_state ?? null) as NonNullable<
          ExamAttemptRow['adaptive_state']
        > | null,
        version: storedAttempt.version + 1,
      };
      finalizedAdaptiveStates.push(storedAttempt.adaptive_state ?? null);
      return storedAttempt;
    },
  } as unknown as ExamsRepository;

  const fakeContentStore = {
    readPaperPayload: async (key: string) => {
      r2Reads += 1;
      const qid = key === 'r2/paper-1.json' ? 'q-cat-1' : 'q-cat-2';
      return {
        version: 2,
        questions: [
          {
            id: qid,
            order_index: 1,
            skill: 'reading',
            question_type: 'mcq',
            passage: 'Short academic reading text.',
            prompt: `Question ${qid}`,
            options: [
              { key: 'A', text: 'Right option' },
              { key: 'B', text: 'Wrong option' },
            ],
            correct_answer: 'A',
            explanation: 'A is correct.',
            points: 1,
          },
        ],
      };
    },
    hydrateAttempt: async (row: ExamAttemptRow) => row,
    writeAttemptAnswers: async (_p: string, _a: string, answers: Record<string, string>) => ({
      inlineAnswers: answers,
      r2Key: null,
      sha256: null,
    }),
    writeAttemptGrading: async (
      _p: string,
      _a: string,
      details: ExamAttemptRow['grading_details'],
      feedback: string,
    ) => ({
      inlineGrading: details,
      inlineFeedback: feedback,
      r2Key: null,
      sha256: null,
    }),
    deleteBestEffort: async () => void 0,
  } as unknown as ExamContentStore;

  const service = new ExamsService(fakeDb, fakeClock, fakeRepo, fakeContentStore);

  const started = await service.startAdaptiveAttempt(student, {
    enrollment_id: enrollmentId,
    exam_track: 'ielts',
    focus_skills: ['reading'],
  });
  assert.equal(r2Reads, 1, 'startAdaptiveAttempt should read at most 1 R2 object');
  assert.equal(started.attempt.attempt_mode, 'adaptive');
  assert.equal(started.questions.length, 1);
  const firstQId = started.attempt.adaptive_summary?.current_question_id;
  assert.ok(firstQId);

  // Answer item #1 wrong -> advances to item #2 with exactly 1 additional R2 read.
  const step2 = await service.submitAdaptiveAnswer(student, started.attempt.id, {
    question_id: firstQId,
    answer: 'B',
  });
  assert.equal(r2Reads, 2, 'each adaptive answer step should read at most 1 R2 object');
  assert.equal(step2.attempt.status, 'in_progress');
  const secondQId = step2.attempt.adaptive_summary?.current_question_id;
  assert.ok(secondQId && secondQId !== firstQId);

  // Answer item #2 right -> pool exhausted -> auto-finalizes + triggers FSRS sync for wrong item #1!
  const finished = await service.submitAdaptiveAnswer(student, started.attempt.id, {
    question_id: secondQId,
    answer: 'A',
  });
  assert.equal(r2Reads, 2, 'final step does not need an extra R2 read');
  assert.equal(finished.attempt.status, 'graded');
  assert.equal(finished.attempt.adaptive_summary?.is_complete, true);
  assert.equal(finished.attempt.percent_score, 50);
  assert.ok(finished.attempt.post_submit_summary);
  assert.ok(reviewCardUpserts >= 1, 'wrong adaptive answer should sync FSRS exam_error card');
  assert.equal(finalizedAdaptiveStates.length, 1);
  assert.deepEqual(
    finalizedAdaptiveStates[0]?.candidate_pool,
    [],
    'Auto-completed CAT attempt must prune candidate_pool to []',
  );
});

test('finishAdaptiveAttempt rejects 0-answer early finish and listAdaptiveBankPool avoids PG DESC NULLS FIRST audio inversion', async () => {
  const realRepo = new ExamsRepository();
  let capturedPoolSql = '';
  await realRepo.listAdaptiveBankPool(
    {
      query: async <T = Record<string, unknown>>(sql: string) => {
        capturedPoolSql = sql;
        return { rows: [] as T[], rowCount: 0 };
      },
    } as SqlClient,
    ['listening', 'reading'],
  );
  assert.ok(
    capturedPoolSql.includes('ea.question_id IS NOT DISTINCT FROM q.id'),
    'listAdaptiveBankPool must use IS NOT DISTINCT FROM so question-specific audio outranks NULL paper-level audio in PG DESC',
  );

  const student: Actor = {
    id: 'stu-cat-zero',
    display_name: 'Student Zero',
    email: 'zero@test.local',
    roles: ['student'],
    permissions: [],
    must_change_password: false,
    session_id: 'sess-zero',
    csrf_token_hash: 'csrf-zero',
  };
  const now = new Date('2026-12-06T08:00:00Z');
  const zeroAttempt: ExamAttemptRow = {
    id: 'att-zero',
    paper_id: 'paper-1',
    paper_title: 'Bank Paper 1',
    source_type: 'bank',
    exam_track: 'ielts',
    cefr_level: 'B1',
    duration_minutes: 20,
    pass_percent: 70,
    enrollment_id: 'enr-zero',
    student_id: student.id,
    student_name: 'Student Zero',
    assignment_id: null,
    attempt_mode: 'adaptive',
    status: 'in_progress',
    question_ids: ['q-1'],
    answers: {},
    grading_details: {},
    answers_r2_key: null,
    answers_sha256: null,
    grading_r2_key: null,
    grading_sha256: null,
    auto_score: 0,
    manual_score: null,
    total_score: 0,
    max_score: 1,
    percent_score: 0,
    needs_teacher_review: false,
    teacher_feedback: '',
    reviewed_by: null,
    reviewed_at: null,
    started_at: now,
    expires_at: null,
    submitted_at: null,
    adaptive_state: {
      target_track: 'ielts',
      focus_skills: ['reading'],
      theta: 0,
      se: 1,
      estimated_cefr: 'B2',
      min_items: 6,
      max_items: 16,
      se_threshold: 0.35,
      is_complete: false,
      current_question_id: 'q-1',
      history: [],
      candidate_pool: [],
      served_questions: {},
    },
    post_submit_summary: null,
    version: 1,
  };
  const fakeSql: SqlClient = {
    query: async <T = Record<string, unknown>>(text: string) => {
      if (text.includes('FROM enrollments')) {
        return {
          rows: [
            { id: 'enr-zero', student_id: student.id, mentor_id: 't1', status: 'active' },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };
  const service = new ExamsService(
    {
      transaction: async <T>(fn: (tx: SqlClient) => Promise<T>) => fn(fakeSql),
    } as unknown as Database,
    { now: () => now } as Clock,
    {
      findAttempt: async () => zeroAttempt,
    } as unknown as ExamsRepository,
    {} as unknown as ExamContentStore,
  );

  await assert.rejects(
    () => service.finishAdaptiveAttempt(student, 'att-zero'),
    (err: unknown) => err instanceof AppError && err.code === 'ADAPTIVE_MIN_ANSWERS_REQUIRED',
  );
});

test('finishAdaptiveAttempt prunes adaptive_state.candidate_pool to [] upon finalization while preserving history and served_questions', async () => {
  const student: Actor = {
    id: '11111111-1111-4111-8111-111111111111',
    display_name: 'Student CAT',
    email: 'cat@test.local',
    roles: ['student'],
    permissions: [],
    must_change_password: false,
    session_id: 'sess-cat-prune',
    csrf_token_hash: 'csrf-cat-prune',
  };
  const now = new Date('2026-12-06T08:00:00Z');
  const q1Id = '22222222-2222-4222-8222-222222222201';
  const q2Id = '22222222-2222-4222-8222-222222222202';
  const paperId = '33333333-3333-4333-8333-333333333301';
  const enrollmentId = '44444444-4444-4444-8444-444444444401';
  const attemptId = '55555555-5555-4555-8555-555555555501';

  const q1Record = {
    id: q1Id,
    order_index: 1,
    skill: 'reading' as const,
    question_type: 'mcq' as const,
    passage: 'Short reading passage',
    prompt: 'What is the main idea?',
    options: [
      { key: 'A', text: 'Option A' },
      { key: 'B', text: 'Option B' },
    ],
    correct_answer: 'A',
    explanation: 'Option A matches.',
    points: 1,
  };

  const paper: ExamPaperRow = {
    id: paperId,
    author_id: null,
    author_name: null,
    enrollment_id: null,
    source_type: 'bank',
    exam_track: 'ielts',
    cefr_level: 'B2',
    focus_skills: ['reading'],
    title: 'Adaptive Bank Seed Paper',
    summary: '',
    duration_minutes: 20,
    pass_percent: 70,
    is_timed: true,
    visibility: 'library',
    status: 'published',
    ai_metadata: null,
    source_metadata: null,
    content_r2_key: null,
    content_sha256: null,
    attachment_count: 0,
    total_points: 1,
    question_count: 1,
    version: 1,
    created_at: now,
    updated_at: now,
  };

  const inProgressAttempt: ExamAttemptRow = {
    id: attemptId,
    paper_id: paperId,
    paper_title: paper.title,
    source_type: 'bank',
    exam_track: 'ielts',
    cefr_level: 'B2',
    duration_minutes: 20,
    pass_percent: 70,
    enrollment_id: enrollmentId,
    student_id: student.id,
    student_name: 'Student CAT',
    assignment_id: null,
    attempt_mode: 'adaptive',
    status: 'in_progress',
    question_ids: [q1Id, q2Id],
    answers: { [q1Id]: 'A' },
    grading_details: {
      [q1Id]: {
        awarded_points: 1,
        max_points: 1,
        is_correct: true,
        needs_manual: false,
        comment: null,
      },
    },
    answers_r2_key: null,
    answers_sha256: null,
    grading_r2_key: null,
    grading_sha256: null,
    auto_score: 1,
    manual_score: null,
    total_score: 1,
    max_score: 2,
    percent_score: 50,
    needs_teacher_review: false,
    teacher_feedback: '',
    reviewed_by: null,
    reviewed_at: null,
    started_at: now,
    expires_at: null,
    submitted_at: null,
    adaptive_state: {
      target_track: 'ielts',
      focus_skills: ['reading'],
      theta: 0.45,
      se: 0.62,
      estimated_cefr: 'B2',
      min_items: 6,
      max_items: 16,
      se_threshold: 0.35,
      is_complete: false,
      current_question_id: q2Id,
      history: [
        {
          question_id: q1Id,
          paper_id: paperId,
          skill: 'reading',
          cefr_level: 'B2',
          exam_track: 'ielts',
          b: 0.5,
          is_correct: true,
          theta_after: 0.45,
          se_after: 0.62,
        },
      ],
      candidate_pool: [
        makeItem({ question_id: q1Id, paper_id: paperId }),
        makeItem({ question_id: q2Id, paper_id: paperId }),
        makeItem({ question_id: '22222222-2222-4222-8222-222222222203', paper_id: paperId }),
        makeItem({ question_id: '22222222-2222-4222-8222-222222222204', paper_id: paperId }),
      ],
      served_questions: {
        [q1Id]: q1Record,
      },
    },
    post_submit_summary: null,
    version: 2,
  };

  const capturedStates: Array<ExamAttemptRow['adaptive_state']> = [];
  const fakeSql: SqlClient = {
    query: async <T = Record<string, unknown>>(text: string) => {
      if (text.includes('FROM enrollments')) {
        return {
          rows: [
            { id: enrollmentId, student_id: student.id, mentor_id: 't1', status: 'active' },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };
  const service = new ExamsService(
    {
      transaction: async <T>(fn: (tx: SqlClient) => Promise<T>) => fn(fakeSql),
    } as unknown as Database,
    { now: () => now } as Clock,
    {
      findAttempt: async () => inProgressAttempt,
      findPaper: async () => paper,
      listAttachmentsForPapers: async () => new Map(),
      finalizeAttemptSubmission: async (
        _tx: SqlClient,
        _id: string,
        payload: {
          adaptive_state?: ExamAttemptRow['adaptive_state'];
          status: ExamAttemptRow['status'];
        },
      ) => {
        capturedStates.push(payload.adaptive_state ?? null);
        return {
          ...inProgressAttempt,
          status: payload.status,
          adaptive_state: payload.adaptive_state ?? null,
          submitted_at: now,
          version: inProgressAttempt.version + 1,
        };
      },
    } as unknown as ExamsRepository,
    {
      hydrateAttempt: async (row: ExamAttemptRow) => row,
      writeAttemptAnswers: async () => ({
        inlineAnswers: { [q1Id]: 'A' },
        r2Key: null,
        sha256: null,
      }),
      writeAttemptGrading: async () => ({
        inlineGrading: inProgressAttempt.grading_details,
        r2Key: null,
        sha256: null,
      }),
      deleteBestEffort: async () => undefined,
    } as unknown as ExamContentStore,
  );

  // Non-adaptive submitAttempt must reject in-progress adaptive attempts so they cannot bypass
  // finalizeAdaptiveAttemptInternal and leave candidate_pool unpruned.
  await assert.rejects(
    () => service.submitAttempt(student, attemptId, { answers: { [q1Id]: 'A' } }),
    (err: unknown) => err instanceof AppError && err.status === 409 && err.code === 'INVALID_STATE',
  );

  const finalized = await service.finishAdaptiveAttempt(student, attemptId);
  assert.equal(finalized.attempt.status, 'graded');
  const persistedAdaptiveState = capturedStates[0];
  assert.ok(persistedAdaptiveState, 'Expected adaptive_state to be persisted on completion');
  assert.equal(persistedAdaptiveState.is_complete, true);
  assert.equal(persistedAdaptiveState.current_question_id, null);
  assert.deepEqual(
    persistedAdaptiveState.candidate_pool,
    [],
    'Completed CAT attempt must clear candidate_pool to keep DB row compact',
  );
  assert.equal(persistedAdaptiveState.history.length, 1);
  assert.ok(persistedAdaptiveState.served_questions[q1Id]);
});
