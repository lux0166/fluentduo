import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFixtureRubricGrade,
  buildRubricGradingPrompt,
  computePostSubmitSummary,
  extractExamErrorReviewCards,
  mergeExamIntoPceLearnerProfile,
  validateRubricGradingOutput,
} from '../../apps/api/src/modules/exams/exam-feedback-loop.policy';
import { buildDefaultRubricForQuestion } from '../../apps/api/src/modules/exams/content-validation.policy';
import { ExamContentStore } from '../../apps/api/src/modules/exams/exam-content.store';
import type {
  ExamAttemptRow,
  ExamPaperRow,
  ExamsRepository,
} from '../../apps/api/src/modules/exams/exams.repository';
import { ExamsService } from '../../apps/api/src/modules/exams/exams.service';
import type { ExamQuestionRecord } from '../../apps/api/src/modules/exams/exams.policy';
import type { AiProviderRegistry } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { KnowledgeGraphRepository } from '../../apps/api/src/modules/ai/infrastructure/knowledge-graph.repository';
import { buildLearnerKnowledgeGraph } from '../../apps/api/src/modules/ai/domain/knowledge-graph-policy';
import { learnerGapProfileSchema } from '../../apps/api/src/modules/pce/domain/pce.types';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import {
  Database,
  runBestEffortWithSavepoint,
  type SqlClient,
  type Transaction,
} from '../../apps/api/src/shared/database/database';
import { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';

class FixedClock extends Clock {
  override now(): Date {
    return new Date('2026-12-06T03:00:00.000Z');
  }
}

function makeConfig(): AppConfig {
  return new AppConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:5432/fluentduo_test',
    APP_ORIGIN: 'https://test.example.invalid',
    CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
  });
}

const STUDENT_ID = '33333333-3333-4333-8333-333333333333';
const TEACHER_ID = '44444444-4444-4444-8444-444444444444';
const ENROLLMENT_ID = '11111111-1111-4111-8111-111111111111';
const PAPER_ID = '22222222-2222-4222-8222-222222222222';
const ATTEMPT_ID = '55555555-5555-4555-8555-555555555555';

const studentActor: Actor = {
  id: STUDENT_ID,
  roles: ['student'],
  permissions: [],
  display_name: 'Minh Anh',
  email: 'student@example.invalid',
  must_change_password: false,
  session_id: '66666666-6666-4666-8666-666666666666',
  csrf_token_hash: '0'.repeat(64),
};

const teacherActor: Actor = {
  id: TEACHER_ID,
  roles: ['teacher'],
  permissions: [],
  display_name: 'Cô Lan',
  email: 'teacher@example.invalid',
  must_change_password: false,
  session_id: '77777777-7777-4777-8777-777777777777',
  csrf_token_hash: '0'.repeat(64),
};

const writingQuestion: ExamQuestionRecord = {
  id: '88888888-8888-4888-8888-888888888801',
  order_index: 1,
  skill: 'writing',
  question_type: 'essay',
  passage: null,
  prompt: 'Write 100 words about the benefits of public transport in modern cities.',
  options: [],
  correct_answer: null,
  explanation: 'Evaluate task response, coherence, vocabulary, and grammar.',
  points: 8,
  rubric: buildDefaultRubricForQuestion('writing', 'ielts', 8),
  topics: ['Urban Transport'],
};

const speakingQuestion: ExamQuestionRecord = {
  id: '88888888-8888-4888-8888-888888888802',
  order_index: 2,
  skill: 'speaking',
  question_type: 'essay',
  passage: null,
  prompt: 'Describe a memorable journey you took by train or bus.',
  options: [],
  correct_answer: null,
  explanation: 'Speak clearly about the journey, companions, and why it stood out.',
  points: 4,
  rubric: buildDefaultRubricForQuestion('speaking', 'ielts', 4),
  topics: ['Travel Stories'],
};

const readingMcq: ExamQuestionRecord = {
  id: '88888888-8888-4888-8888-888888888803',
  order_index: 3,
  skill: 'reading',
  question_type: 'mcq',
  passage: 'Rail investment cuts commute emissions significantly.',
  prompt: 'What is the primary benefit of rail investment?',
  options: [
    { key: 'A', text: 'Lower commute emissions' },
    { key: 'B', text: 'Higher parking fees' },
  ],
  correct_answer: 'A',
  explanation: 'The passage states rail investment cuts commute emissions.',
  points: 2,
  topics: ['Environment'],
};

test('validateRubricGradingOutput clamps scores, sets ai_partial_rubric for transcript-only speaking, and filters unsafe errors', () => {
  const prompt = buildRubricGradingPrompt(speakingQuestion, 'Yesterday I go to Da Lat by train.', {
    hasAudio: false,
    examTrack: 'ielts',
    cefrLevel: 'B1',
  });
  assert.ok(prompt.system.toLowerCase().includes('transcript'));

  const validated = validateRubricGradingOutput(
    {
      awarded_points: 99,
      comment: 'Ý tưởng rõ ràng nhưng cần chia thì quá khứ chính xác hơn.',
      criterion_scores: [
        {
          criterion_code: 'fluency_coherence',
          title: 'Fluency & Coherence',
          score: 50,
          max_score: 1,
          rationale: 'Mạch lạc ở mức cơ bản.',
        },
        {
          criterion_code: 'grammar',
          title: 'Grammatical Accuracy',
          score: -2,
          max_score: 1,
          rationale: 'Dùng sai thì hiện tại cho sự việc quá khứ.',
        },
      ],
      strengths: ['Trả lời đúng chủ đề chuyến đi.'],
      improvements: ['Chú ý dùng thì quá khứ đơn (went thay vì go).'],
      highlighted_errors: [
        {
          quote: 'Yesterday I go',
          correction: 'Yesterday I went',
          explanation: 'Dùng quá khứ đơn sau "Yesterday".',
          category: 'grammar',
        },
      ],
      suggested_band: 12,
    },
    speakingQuestion,
    { hasAudio: false, examTrack: 'ielts' },
  );

  assert.equal(validated.ok, true);
  if (!validated.ok) return;
  assert.equal(validated.data.grading_mode, 'ai_partial_rubric');
  assert.ok(validated.data.awarded_points <= speakingQuestion.points);
  assert.ok(validated.data.awarded_points >= 0);
  assert.equal(validated.data.criterion_scores[0]?.score, 1);
  assert.equal(validated.data.criterion_scores[1]?.score, 0);
  assert.equal(validated.data.suggested_band, 9);
  assert.equal(validated.data.highlighted_errors.length, 1);

  const fixtureWriting = buildFixtureRubricGrade(
    writingQuestion,
    'Public transport reduce traffic jam because many people can share one bus. In addition, it helps cities stay cleaner and save money.',
    { hasAudio: false, examTrack: 'ielts' },
  );
  assert.equal(fixtureWriting.grading_mode, 'ai_rubric');
  assert.ok(fixtureWriting.criterion_scores.length >= 2);
});

test('extractExamErrorReviewCards produces deterministic UUID exam_error cards capped at 5 and mergeExamIntoPceLearnerProfile applies EMA 0.35', () => {
  const now = new Date('2026-12-06T03:00:00.000Z');
  const wrongReading2: ExamQuestionRecord = {
    ...readingMcq,
    id: '88888888-8888-4888-8888-888888888804',
    order_index: 4,
    prompt: 'Choose the right preposition: depend ___ public funding.',
    correct_answer: 'on',
    question_type: 'short_answer',
    options: [],
  };
  const wrongReading3: ExamQuestionRecord = {
    ...readingMcq,
    id: '88888888-8888-4888-8888-888888888805',
    order_index: 5,
    prompt: 'Choose the right collocation: ___ emissions.',
    correct_answer: 'reduce',
    question_type: 'short_answer',
    options: [],
  };

  const questions = [writingQuestion, speakingQuestion, readingMcq, wrongReading2, wrongReading3];
  const answers: Record<string, string> = {
    [writingQuestion.id]: 'Public transport reduce traffic jam.',
    [speakingQuestion.id]: 'Yesterday I go to Da Lat.',
    [readingMcq.id]: 'B',
    [wrongReading2.id]: 'in',
    [wrongReading3.id]: 'make',
  };
  const gradingDetails = {
    [writingQuestion.id]: {
      awarded_points: 5,
      max_points: 8,
      is_correct: false,
      needs_manual: false,
      comment: 'Cần sửa chia động từ.',
      grading_mode: 'ai_rubric' as const,
      criterion_scores: [
        {
          criterion_code: 'grammar',
          title: 'Grammatical Range & Accuracy',
          score: 1,
          max_score: 2,
          rationale: 'Lỗi chia động từ ngôi thứ 3 số ít.',
        },
      ],
      highlighted_errors: [
        {
          quote: 'Public transport reduce',
          correction: 'Public transport reduces',
          explanation: 'Chủ ngữ không đếm được đi với động từ thêm -s.',
          category: 'grammar' as const,
        },
        {
          quote: 'traffic jam',
          correction: 'traffic congestion',
          explanation: 'Dùng từ học thuật hơn trong IELTS Writing.',
          category: 'vocabulary' as const,
        },
      ],
    },
    [speakingQuestion.id]: {
      awarded_points: 2.5,
      max_points: 4,
      is_correct: false,
      needs_manual: false,
      comment: 'Cần chia quá khứ đơn.',
      grading_mode: 'ai_partial_rubric' as const,
      highlighted_errors: [
        {
          quote: 'Yesterday I go',
          correction: 'Yesterday I went',
          explanation: 'Quá khứ đơn của go là went.',
          category: 'grammar' as const,
        },
      ],
    },
    [readingMcq.id]: {
      awarded_points: 0,
      max_points: 2,
      is_correct: false,
      needs_manual: false,
      comment: null,
    },
    [wrongReading2.id]: {
      awarded_points: 0,
      max_points: 2,
      is_correct: false,
      needs_manual: false,
      comment: null,
    },
    [wrongReading3.id]: {
      awarded_points: 0,
      max_points: 2,
      is_correct: false,
      needs_manual: false,
      comment: null,
    },
  };

  const firstRun = extractExamErrorReviewCards({
    attemptId: ATTEMPT_ID,
    enrollmentId: ENROLLMENT_ID,
    studentId: STUDENT_ID,
    questions,
    answers,
    gradingDetails,
    now,
  });
  const secondRun = extractExamErrorReviewCards({
    attemptId: ATTEMPT_ID,
    enrollmentId: ENROLLMENT_ID,
    studentId: STUDENT_ID,
    questions,
    answers,
    gradingDetails,
    now,
  });

  assert.ok(
    firstRun.length >= 3 && firstRun.length <= 5,
    `Expected 3..5 cards, got ${firstRun.length}`,
  );
  assert.deepEqual(
    firstRun.map((c) => c.source_id),
    secondRun.map((c) => c.source_id),
  );
  for (const card of firstRun) {
    assert.equal(card.source_type, 'exam_error');
  }

  const summary = computePostSubmitSummary({
    questions,
    gradingDetails,
    fsrsCardsCreated: firstRun.length,
    kgSynced: true,
    pceSynced: true,
    completedAt: now,
  });
  assert.equal(summary.skill_percents['writing'], 62.5);
  assert.equal(summary.skill_percents['speaking'], 62.5);
  assert.equal(summary.skill_percents['reading'], 0);
  assert.ok(summary.weak_criteria.some((c) => c.criterion_code === 'grammar'));

  const mergedProfile = mergeExamIntoPceLearnerProfile(
    {
      skill_scores: { writing: 80, reading: 60, listening: 70, speaking: null },
      weak_topics: ['Old Topic'],
    },
    summary,
  );
  const scores = mergedProfile['skill_scores'] as Record<string, number>;
  // EMA alpha = 0.35: 0.65 * 80 + 0.35 * 62.5 = 52 + 21.875 = 73.88
  assert.equal(scores['writing'], 73.88);
  // 0.65 * 60 + 0.35 * 0 = 39
  assert.equal(scores['reading'], 39);
  // Null initialized directly to exam percent
  assert.equal(scores['speaking'], 62.5);
  // Untested skill untouched
  assert.equal(scores['listening'], 70);
});

test('ExamsService.submitAttempt finalizes AI exam (rubric + FSRS + PCE) and keeps Teacher exam in Hybrid HITL ai_suggestion mode until teacher grades', async () => {
  const makeHarness = (sourceType: 'ai' | 'teacher') => {
    const fsrsInserts: unknown[][] = [];
    let updatedPceProfile: Record<string, unknown> | null = null;
    let savedAttempt: ExamAttemptRow = {
      id: ATTEMPT_ID,
      paper_id: PAPER_ID,
      paper_title: sourceType === 'ai' ? 'Đề AI IELTS' : 'Đề Giáo viên',
      source_type: sourceType,
      exam_track: 'ielts',
      cefr_level: 'B2',
      duration_minutes: 20,
      pass_percent: 70,
      enrollment_id: ENROLLMENT_ID,
      student_id: STUDENT_ID,
      student_name: 'Minh Anh',
      assignment_id: null,
      attempt_mode: 'exam',
      status: 'in_progress',
      question_ids: [readingMcq.id, writingQuestion.id],
      answers: {},
      grading_details: {},
      answers_r2_key: null,
      answers_sha256: null,
      grading_r2_key: null,
      grading_sha256: null,
      auto_score: 0,
      manual_score: null,
      total_score: 0,
      max_score: 10,
      percent_score: 0,
      needs_teacher_review: false,
      teacher_feedback: '',
      reviewed_by: null,
      reviewed_at: null,
      started_at: new Date('2026-12-06T02:45:00.000Z'),
      expires_at: null,
      submitted_at: null,
      post_submit_summary: null,
      speaking_audio_r2_keys: {},
      version: 1,
    };
    const paper: ExamPaperRow = {
      id: PAPER_ID,
      source_type: sourceType,
      status: 'published',
      visibility: sourceType === 'ai' ? 'private' : 'assigned',
      title: savedAttempt.paper_title,
      summary: 'Test paper',
      exam_track: 'ielts',
      cefr_level: 'B2',
      focus_skills: ['reading', 'writing'],
      duration_minutes: 20,
      pass_percent: 70,
      is_timed: true,
      author_id: sourceType === 'teacher' ? TEACHER_ID : null,
      author_name: sourceType === 'teacher' ? 'Cô Lan' : null,
      enrollment_id: sourceType === 'ai' ? ENROLLMENT_ID : null,
      ai_metadata: null,
      source_metadata: null,
      content_r2_key: null,
      content_sha256: null,
      attachment_count: 0,
      total_points: 10,
      question_count: 2,
      created_at: new Date('2026-12-06T02:00:00.000Z'),
      updated_at: new Date('2026-12-06T02:00:00.000Z'),
      version: 1,
    };

    const routingSeen: Array<{ modelTier?: string | undefined; routingHint?: string | undefined }> =
      [];

    const sqlClient: SqlClient = {
      query: async <T extends object = Record<string, unknown>>(
        sql: string,
        values: readonly unknown[] = [],
      ) => {
        if (sql.includes('FROM enrollments')) {
          return {
            rows: [
              {
                id: ENROLLMENT_ID,
                student_id: STUDENT_ID,
                mentor_id: TEACHER_ID,
                status: 'active',
                course_id: '99999999-9999-4999-8999-999999999999',
                course_title_snapshot: 'IELTS 6.5',
              } as unknown as T,
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('FROM ai_consents')) {
          return { rows: [{ allowed: true } as unknown as T], rowCount: 1 };
        }
        if (sql.includes('AS count')) {
          return { rows: [{ count: 0 } as unknown as T], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO ai_practice_review_cards')) {
          fsrsInserts.push([...values]);
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('FROM curriculum_frameworks')) {
          return {
            rows: [
              {
                id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                learner_profile_json: {
                  skill_scores: { reading: 50, writing: 50, listening: 60, speaking: 60 },
                },
              } as unknown as T,
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('UPDATE curriculum_frameworks')) {
          updatedPceProfile = JSON.parse(String(values[0])) as Record<string, unknown>;
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
    };
    const db = {
      query: sqlClient.query.bind(sqlClient),
      async transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
        return work({ query: sqlClient.query.bind(sqlClient) } as unknown as Transaction);
      },
    } as unknown as Database;

    const repo = {
      findAttempt: async () => savedAttempt,
      findPaper: async () => paper,
      listPaperQuestions: async () => [readingMcq, writingQuestion],
      listAttachmentsForPaper: async () => [],
      finalizeAttemptSubmission: async (
        _sql: SqlClient,
        _id: string,
        payload: Record<string, unknown>,
      ) => {
        savedAttempt = {
          ...savedAttempt,
          status: payload.status as ExamAttemptRow['status'],
          answers: payload.answers as Record<string, string>,
          grading_details: payload.grading_details as ExamAttemptRow['grading_details'],
          auto_score: payload.auto_score as number,
          manual_score: payload.manual_score as number | null,
          total_score: payload.total_score as number,
          max_score: payload.max_score as number,
          percent_score: payload.percent_score as number,
          needs_teacher_review: payload.needs_teacher_review as boolean,
          submitted_at: payload.submitted_at as Date,
          post_submit_summary:
            (payload.post_submit_summary as ExamAttemptRow['post_submit_summary']) ?? null,
          version: savedAttempt.version + 1,
        };
        return savedAttempt;
      },
      applyTeacherReview: async (
        _sql: SqlClient,
        _id: string,
        payload: Record<string, unknown>,
      ) => {
        savedAttempt = {
          ...savedAttempt,
          status: payload.needs_teacher_review ? savedAttempt.status : 'graded',
          grading_details: payload.grading_details as ExamAttemptRow['grading_details'],
          manual_score: payload.manual_score as number,
          total_score: payload.total_score as number,
          max_score: payload.max_score as number,
          percent_score: payload.percent_score as number,
          needs_teacher_review: payload.needs_teacher_review as boolean,
          teacher_feedback: payload.teacher_feedback as string,
          reviewed_by: payload.reviewed_by as string,
          reviewed_at: payload.reviewed_at as Date,
          post_submit_summary:
            (payload.post_submit_summary as ExamAttemptRow['post_submit_summary']) ??
            savedAttempt.post_submit_summary ??
            null,
          version: savedAttempt.version + 1,
        };
        return savedAttempt;
      },
    } as unknown as ExamsRepository;

    const ai = {
      refreshConfig: async () => ({
        ai_enabled: true,
        execution_mode: 'fixture',
        consent_default: 'allowed',
        daily_user_limit: 30,
        learner_daily_limit: 25,
      }),
      speakingMode: () => 'unavailable',
      generateStructuredJson: async (req: {
        modelTier?: string;
        routingHint?: string;
        fixtureOutput: () => unknown;
      }) => {
        routingSeen.push({ modelTier: req.modelTier, routingHint: req.routingHint });
        return {
          provider: 'deterministic_fixture',
          model: 'fluentduo-fixture-v1',
          data: req.fixtureOutput(),
          usage: { input_tokens: 50, output_tokens: 80, latency_ms: 1 },
        };
      },
    } as unknown as AiProviderRegistry;

    const service = new ExamsService(
      db,
      new FixedClock(),
      repo,
      new ExamContentStore(new R2StorageService(makeConfig())),
      undefined,
      undefined,
      ai,
    );

    return {
      service,
      getFsrsInserts: () => fsrsInserts,
      getUpdatedPceProfile: () => updatedPceProfile,
      getRoutingSeen: () => routingSeen,
    };
  };

  // 1. AI exam auto-finalizes, grades with deep/rubric_grading, syncs FSRS + PCE + inline post_submit_summary
  const aiHarness = makeHarness('ai');
  const aiSubmitted = await aiHarness.service.submitAttempt(studentActor, ATTEMPT_ID, {
    answers: {
      [readingMcq.id]: 'B',
      [writingQuestion.id]:
        'Public transport reduce traffic jam because many people share buses and trains every morning in large cities.',
    },
  });
  assert.equal(aiSubmitted.attempt.status, 'graded');
  assert.equal(aiSubmitted.attempt.needs_teacher_review, false);
  assert.equal(aiHarness.getRoutingSeen()[0]?.modelTier, 'deep');
  assert.equal(aiHarness.getRoutingSeen()[0]?.routingHint, 'rubric_grading');
  assert.ok(aiSubmitted.attempt.post_submit_summary);
  assert.equal(aiSubmitted.attempt.post_submit_summary?.pce_synced, true);
  assert.ok((aiSubmitted.attempt.post_submit_summary?.fsrs_cards_created ?? 0) >= 1);
  assert.equal(aiHarness.getFsrsInserts().length, 1);
  assert.ok(aiHarness.getUpdatedPceProfile() !== null);

  // 2. Teacher exam uses Hybrid HITL: stores AI rubric draft in ai_suggestion, keeps needs_teacher_review=true, defers FSRS/PCE until teacher review
  const teacherHarness = makeHarness('teacher');
  const teacherSubmitted = await teacherHarness.service.submitAttempt(studentActor, ATTEMPT_ID, {
    answers: {
      [readingMcq.id]: 'B',
      [writingQuestion.id]:
        'Public transport reduce traffic jam because many people share buses and trains every morning.',
    },
  });
  assert.equal(teacherSubmitted.attempt.status, 'submitted');
  assert.equal(teacherSubmitted.attempt.needs_teacher_review, true);
  const writingDetail = teacherSubmitted.attempt.grading_details[writingQuestion.id];
  assert.ok(writingDetail?.ai_suggestion, 'Expected AI rubric draft stored in ai_suggestion');
  assert.equal(teacherHarness.getFsrsInserts().length, 0);
  assert.equal(teacherHarness.getUpdatedPceProfile(), null);

  // 3. Teacher finalizes manual grade -> triggers FSRS + PCE + post_submit_summary
  const teacherGraded = await teacherHarness.service.gradeAttemptByTeacher(
    teacherActor,
    ATTEMPT_ID,
    {
      grades: [
        {
          question_id: writingQuestion.id,
          awarded_points: 6,
          comment: 'Ý tốt, cần sửa lỗi chia động từ.',
        },
      ],
      teacher_feedback: 'Tiếp tục luyện viết câu phức.',
    },
  );
  assert.equal(teacherGraded.status, 'graded');
  assert.equal(teacherGraded.needs_teacher_review, false);
  assert.ok(teacherGraded.post_submit_summary);
  assert.equal(teacherHarness.getFsrsInserts().length, 1);
  assert.ok(teacherHarness.getUpdatedPceProfile() !== null);
});

test('KnowledgeGraphRepository merges inline post_submit_summary from recent exam_attempts without reading R2', async () => {
  const repo = new KnowledgeGraphRepository();
  const mockSql: SqlClient = {
    query: async <T extends object = Record<string, unknown>>(sql: string) => {
      if (sql.includes('FROM exam_attempts')) {
        return {
          rows: [
            {
              id: ATTEMPT_ID,
              post_submit_summary: {
                skill_percents: { writing: 52, reading: 85 },
                weak_topics: ['Academic Cohesion'],
                weak_criteria: [
                  {
                    skill: 'writing',
                    criterion_code: 'coherence_cohesion',
                    title: 'Coherence & Cohesion',
                    percent: 48,
                  },
                ],
                fsrs_cards_created: 3,
                kg_synced: true,
                pce_synced: true,
                completed_at: '2026-12-06T03:00:00.000Z',
              },
              submitted_at: new Date('2026-12-06T03:00:00.000Z'),
            } as unknown as T,
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const signals = await repo.loadSignals(mockSql, {
    id: ENROLLMENT_ID,
    student_id: STUDENT_ID,
    mentor_id: TEACHER_ID,
    course_title_snapshot: 'IELTS 6.5',
    course_code: 'IELTS-65',
    target_description: 'Reach 6.5',
    learner_label: 'Minh Anh',
  });

  assert.ok(
    signals.criterion_scores.some((c) => c.criterion_code === 'coherence_cohesion'),
    'Expected weak rubric criterion from exam post_submit_summary in KG signals',
  );
  assert.ok(
    signals.skill_scores.some((s) => s.skill === 'writing'),
    'Expected writing skill score populated from exam post_submit_summary',
  );

  const graph = buildLearnerKnowledgeGraph(signals, new Date('2026-12-06T04:00:00.000Z'));
  const writingHub = graph.nodes.find((n) => n.kind === 'skill' && n.skill === 'writing');
  assert.ok(writingHub);
  assert.equal(writingHub.mastery_state, 'weak');
});

test('mergeExamIntoPceLearnerProfile stays 100% compatible with strict PCE learnerGapProfileSchema', () => {
  const validStrictProfile = {
    assessment_mode: 'full' as const,
    entry_cefr: 'B1' as const,
    target_cefr: 'B2' as const,
    confidence: 'high' as const,
    skill_scores: { listening: 70, speaking: null, reading: 60, writing: 80 },
    skill_cefr: {
      listening: 'B1' as const,
      speaking: null,
      reading: 'B1' as const,
      writing: 'B2' as const,
    },
    strengths: ['Good reading speed'],
    priority_gaps: [],
    weak_topics: ['Conditionals'],
    kg_seed_nodes: [],
    goal_synthesis: {
      primary_goal: 'IELTS 6.5',
      focus_skills: ['reading' as const, 'writing' as const],
      weekly_minutes: 180,
      weekly_days: 3,
      session_minutes: 60,
      barrier: null,
      deadline: null,
      scenario_summary: null,
    },
    evidence_summary: 'Baseline profile from entry assessment.',
  };
  assert.equal(learnerGapProfileSchema.safeParse(validStrictProfile).success, true);

  const summary = {
    skill_percents: { writing: 62.5, reading: 40, speaking: 55 },
    weak_topics: ['Grammatical Range & Accuracy'],
    weak_criteria: [],
    fsrs_cards_created: 2,
    kg_synced: true,
    pce_synced: true,
    completed_at: '2026-12-06T03:00:00.000Z',
  };
  const merged = mergeExamIntoPceLearnerProfile(validStrictProfile, summary);
  const parsed = learnerGapProfileSchema.safeParse(merged);
  assert.equal(
    parsed.success,
    true,
    `Merged PCE profile must pass strict learnerGapProfileSchema: ${!parsed.success ? parsed.error.message : ''}`,
  );
  assert.equal('last_exam_sync_at' in merged, false);
});

test('KnowledgeGraphRepository deduplicates repeated exam weak_criteria across multiple recent attempts', async () => {
  const repo = new KnowledgeGraphRepository();
  const mockSql: SqlClient = {
    query: async <T extends object = Record<string, unknown>>(sql: string) => {
      if (sql.includes('FROM exam_attempts')) {
        return {
          rows: [1, 2, 3, 4, 5].map((n) => ({
            id: `55555555-5555-4555-8555-55555555550${n}`,
            post_submit_summary: {
              skill_percents: { writing: 50 },
              weak_criteria: [
                {
                  skill: 'writing',
                  criterion_code: 'grammar',
                  title: 'Grammatical Range & Accuracy',
                  percent: 45 + n,
                },
              ],
            },
            submitted_at: new Date(`2026-12-0${6 - n}T03:00:00.000Z`),
          })) as unknown as T[],
          rowCount: 5,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const signals = await repo.loadSignals(mockSql, {
    id: ENROLLMENT_ID,
    student_id: STUDENT_ID,
    mentor_id: TEACHER_ID,
    course_title_snapshot: 'IELTS 6.5',
    course_code: 'IELTS-65',
    target_description: 'Reach 6.5',
    learner_label: 'Minh Anh',
  });

  const grammarCriteria = signals.criterion_scores.filter(
    (c) => c.skill === 'writing' && c.criterion_code === 'grammar',
  );
  assert.equal(
    grammarCriteria.length,
    1,
    'Repeated weak grammar criteria across 5 exams must deduplicate into 1 KG cluster node',
  );
});

test('SAVEPOINT protects KnowledgeGraphRepository.loadSignals and ExamsService.runPostSubmitSyncLoop from PG 25P02 transaction aborts', async () => {
  // Simulates strict PostgreSQL transaction abort semantics: any failed query sets txAborted=true
  // and poisons every subsequent query with PG 25P02 unless ROLLBACK TO SAVEPOINT recovers it.
  function createStrictPgTxMock(
    handler: (
      sql: string,
      values: readonly unknown[],
    ) => Promise<{ rows: unknown[]; rowCount: number | null }>,
  ) {
    let txAborted = false;
    const activeSavepoints: string[] = [];
    const executedSavepointOps: string[] = [];

    const client: SqlClient = {
      query: async <T extends object = Record<string, unknown>>(
        sql: string,
        values: readonly unknown[] = [],
      ) => {
        const trimmed = sql.trim();
        const savepointName = /^SAVEPOINT\s+([a-z_][a-z0-9_]*)$/i.exec(trimmed)?.[1];
        if (savepointName) {
          if (txAborted) {
            const err = new Error('current transaction is aborted') as Error & { code: string };
            err.code = '25P02';
            throw err;
          }
          activeSavepoints.push(savepointName);
          executedSavepointOps.push(trimmed);
          return { rows: [] as T[], rowCount: 0 };
        }
        const rollbackName = /^ROLLBACK TO SAVEPOINT\s+([a-z_][a-z0-9_]*)$/i.exec(trimmed)?.[1];
        if (rollbackName) {
          const idx = activeSavepoints.lastIndexOf(rollbackName);
          if (idx === -1) throw new Error(`Unknown savepoint ${rollbackName}`);
          activeSavepoints.length = idx + 1;
          txAborted = false;
          executedSavepointOps.push(trimmed);
          return { rows: [] as T[], rowCount: 0 };
        }
        const releaseName = /^RELEASE SAVEPOINT\s+([a-z_][a-z0-9_]*)$/i.exec(trimmed)?.[1];
        if (releaseName) {
          if (txAborted) {
            const err = new Error('current transaction is aborted') as Error & { code: string };
            err.code = '25P02';
            throw err;
          }
          const idx = activeSavepoints.lastIndexOf(releaseName);
          if (idx === -1) throw new Error(`Unknown savepoint ${releaseName}`);
          activeSavepoints.length = idx;
          executedSavepointOps.push(trimmed);
          return { rows: [] as T[], rowCount: 0 };
        }

        if (txAborted) {
          const err = new Error(
            'current transaction is aborted, commands ignored until end of transaction block',
          ) as Error & { code: string };
          err.code = '25P02';
          throw err;
        }
        try {
          const res = await handler(sql, values);
          return res as { rows: T[]; rowCount: number | null };
        } catch (error) {
          txAborted = true;
          throw error;
        }
      },
    };
    return {
      client,
      executedSavepointOps,
      isAborted: () => txAborted,
      remainingSavepoints: () => activeSavepoints.length,
    };
  }

  // 1. KnowledgeGraphRepository.loadSignals recovers from a failing exam_attempts query without 25P02
  const kgTx = createStrictPgTxMock(async (sql) => {
    if (sql.includes('FROM exam_attempts')) {
      const err = new Error('column "post_submit_summary" does not exist') as Error & {
        code: string;
      };
      err.code = '42703';
      throw err;
    }
    if (sql.includes('FROM ai_practice_review_cards')) {
      return { rows: [], rowCount: 0 };
    }
    return { rows: [], rowCount: 0 };
  });

  const kgRepo = new KnowledgeGraphRepository();
  const signals = await kgRepo.loadSignals(kgTx.client, {
    id: ENROLLMENT_ID,
    student_id: STUDENT_ID,
    mentor_id: TEACHER_ID,
    course_title_snapshot: 'IELTS 6.5',
    course_code: 'IELTS-65',
    target_description: 'Reach 6.5',
    learner_label: 'Minh Anh',
  });
  assert.equal(signals.enrollment_id, ENROLLMENT_ID);
  assert.equal(kgTx.isAborted(), false);
  assert.equal(kgTx.remainingSavepoints(), 0);
  assert.deepEqual(kgTx.executedSavepointOps, [
    'SAVEPOINT kg_exam_summary',
    'ROLLBACK TO SAVEPOINT kg_exam_summary',
    'RELEASE SAVEPOINT kg_exam_summary',
    'SAVEPOINT kg_homework_signals',
    'RELEASE SAVEPOINT kg_homework_signals',
  ]);

  // 2. ExamsService.submitAttempt (runPostSubmitSyncLoop) recovers from curriculum_frameworks failure
  //    so finalizeAttemptSubmission and audit insert succeed cleanly without PG 25P02
  let auditInserted = false;
  const examTx = createStrictPgTxMock(async (sql) => {
    if (sql.includes('FROM enrollments')) {
      return {
        rows: [
          {
            id: ENROLLMENT_ID,
            student_id: STUDENT_ID,
            mentor_id: TEACHER_ID,
            status: 'active',
            course_id: '99999999-9999-4999-8999-999999999999',
            course_title_snapshot: 'IELTS 6.5',
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('FROM curriculum_frameworks')) {
      const err = new Error('canceling statement due to lock timeout') as Error & { code: string };
      err.code = '55P03';
      throw err;
    }
    if (sql.includes('INSERT INTO audit_events')) {
      auditInserted = true;
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  });

  const readingQ: ExamQuestionRecord = {
    id: '11111111-1111-4111-8111-111111111191',
    order_index: 1,
    skill: 'reading',
    question_type: 'mcq',
    passage: 'Sample passage',
    prompt: 'Pick A',
    options: [
      { key: 'A', text: 'Right' },
      { key: 'B', text: 'Wrong' },
    ],
    correct_answer: 'A',
    explanation: 'A is right.',
    points: 1,
  };
  const paper: ExamPaperRow = {
    id: PAPER_ID,
    author_id: null,
    author_name: null,
    enrollment_id: ENROLLMENT_ID,
    source_type: 'ai',
    exam_track: 'ielts',
    cefr_level: 'B2',
    focus_skills: ['reading'],
    title: 'Savepoint Test Exam',
    summary: '',
    duration_minutes: 15,
    pass_percent: 70,
    is_timed: true,
    visibility: 'assigned',
    status: 'published',
    ai_metadata: null,
    source_metadata: null,
    content_r2_key: null,
    content_sha256: null,
    attachment_count: 0,
    total_points: 1,
    question_count: 1,
    version: 1,
    created_at: new Date('2026-12-06T00:00:00.000Z'),
    updated_at: new Date('2026-12-06T00:00:00.000Z'),
  };
  let attemptRow: ExamAttemptRow = {
    id: ATTEMPT_ID,
    paper_id: PAPER_ID,
    paper_title: paper.title,
    source_type: 'ai',
    exam_track: 'ielts',
    cefr_level: 'B2',
    duration_minutes: 15,
    pass_percent: 70,
    enrollment_id: ENROLLMENT_ID,
    student_id: STUDENT_ID,
    student_name: 'Minh Anh',
    assignment_id: null,
    attempt_mode: 'exam',
    status: 'in_progress',
    question_ids: [readingQ.id],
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
    started_at: new Date('2026-12-06T02:45:00.000Z'),
    expires_at: new Date('2026-12-06T03:15:00.000Z'),
    submitted_at: null,
    post_submit_summary: null,
    version: 1,
  };
  const db = {
    query: examTx.client.query.bind(examTx.client),
    async transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
      return work(examTx.client as unknown as Transaction);
    },
  } as unknown as Database;
  const repo = {
    findAttempt: async () => attemptRow,
    findPaper: async () => paper,
    listPaperQuestions: async () => [readingQ],
    listAttachmentsForPaper: async () => [],
    finalizeAttemptSubmission: async (
      tx: SqlClient,
      _id: string,
      payload: Record<string, unknown>,
    ) => {
      // Execute a real query through tx to ensure enclosing transaction is NOT in 25P02 aborted state!
      await tx.query('SELECT 1');
      attemptRow = {
        ...attemptRow,
        status: payload.status as ExamAttemptRow['status'],
        post_submit_summary:
          (payload.post_submit_summary as ExamAttemptRow['post_submit_summary']) ?? null,
        version: attemptRow.version + 1,
      };
      return attemptRow;
    },
  } as unknown as ExamsRepository;

  const service = new ExamsService(
    db,
    new FixedClock(),
    repo,
    new ExamContentStore(new R2StorageService(makeConfig())),
  );
  const studentActor: Actor = {
    id: STUDENT_ID,
    email: 'student@fluentduo.test',
    display_name: 'Minh Anh',
    roles: ['student'],
    permissions: [],
    must_change_password: false,
    session_id: 'sess-sp-test',
    csrf_token_hash: 'csrf-sp-test',
  };
  const submitted = await service.submitAttempt(studentActor, ATTEMPT_ID, {
    answers: { [readingQ.id]: 'B' },
  });
  assert.equal(submitted.attempt.status, 'graded');
  assert.equal(submitted.attempt.post_submit_summary?.pce_synced, false);
  assert.equal(auditInserted, true);
  assert.equal(examTx.isAborted(), false);
  assert.equal(examTx.remainingSavepoints(), 0);
  assert.deepEqual(examTx.executedSavepointOps, [
    'SAVEPOINT exam_pce_sync',
    'ROLLBACK TO SAVEPOINT exam_pce_sync',
    'RELEASE SAVEPOINT exam_pce_sync',
  ]);

  // 3. runBestEffortWithSavepoint skips SAVEPOINT on Database pool and tolerates 25P01 on non-tx clients
  const poolQueries: string[] = [];
  const fakePool = {
    query: async (sql: string) => {
      poolQueries.push(sql);
      return { rows: [{ ok: true }], rowCount: 1 };
    },
    on: () => undefined,
    end: async () => undefined,
  };
  const dbInstance = new Database(makeConfig(), fakePool as never);
  const poolRes = await runBestEffortWithSavepoint(dbInstance, 'sp_pool_test', async () => {
    const r = await dbInstance.query<{ ok: boolean }>('SELECT TRUE AS ok');
    return r.rows[0]?.ok === true;
  });
  assert.deepEqual(poolRes, { ok: true, value: true });
  assert.equal(
    poolQueries.some((q) => q.includes('SAVEPOINT')),
    false,
    'Database pool outside a transaction must not issue SAVEPOINT (avoids PG 25P01)',
  );

  const nonTxQueries: string[] = [];
  const nonTxClient: SqlClient = {
    query: async <T extends object = Record<string, unknown>>(sql: string) => {
      nonTxQueries.push(sql);
      if (sql.startsWith('SAVEPOINT ')) {
        const err = new Error('SAVEPOINT can only be used in transaction blocks') as Error & {
          code: string;
        };
        err.code = '25P01';
        throw err;
      }
      return { rows: [{ ok: true } as unknown as T], rowCount: 1 };
    },
  };
  const nonTxRes = await runBestEffortWithSavepoint(nonTxClient, 'sp_nontx_test', async () => {
    const r = await nonTxClient.query<{ ok: boolean }>('SELECT TRUE AS ok');
    return r.rows[0]?.ok === true;
  });
  assert.deepEqual(nonTxRes, { ok: true, value: true });
  assert.equal(nonTxQueries.includes('RELEASE SAVEPOINT sp_nontx_test'), false);

  // 4. Invalid savepoint name is rejected before touching SQL, and pre-aborted tx (25P02 on SAVEPOINT)
  //    returns { ok: false } without running work()
  await assert.rejects(
    () => runBestEffortWithSavepoint(nonTxClient, 'bad; DROP TABLE users', async () => true),
    /Invalid savepoint name/,
  );

  let abortedWorkCalled = false;
  const abortedClient: SqlClient = {
    query: async () => {
      const err = new Error('current transaction is aborted') as Error & { code: string };
      err.code = '25P02';
      throw err;
    },
  };
  const abortedRes = await runBestEffortWithSavepoint(abortedClient, 'sp_aborted', async () => {
    abortedWorkCalled = true;
    return true;
  });
  assert.deepEqual(abortedRes, { ok: false });
  assert.equal(abortedWorkCalled, false);
});
