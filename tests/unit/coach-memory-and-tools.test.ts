import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { DEFAULT_FAST_MAX_OUTPUT_TOKENS } from '../../apps/api/src/modules/ai/domain/token-router.policy';
import { AiPracticeController } from '../../apps/api/src/modules/ai/presentation/ai-practice.controller';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import {
  COACH_ENTITY_TYPES,
  coachToolCallSchema,
  createCoachSentinelStreamParser,
  detectLikelyToolIntent,
  formatCoachErrorMessage,
} from '../../apps/api/src/modules/ai/domain/coach-tools.policy';
import {
  AiCoachService,
  type CoachStreamEvent,
} from '../../apps/api/src/modules/ai/application/ai-coach.service';
import type {
  AiCoachRepository,
  CoachMessageRow,
  CoachThreadRow,
} from '../../apps/api/src/modules/ai/infrastructure/ai-coach.repository';
import type { AiPracticeRepository } from '../../apps/api/src/modules/ai/infrastructure/ai-practice.repository';
import type { AiPracticeService } from '../../apps/api/src/modules/ai/application/ai-practice.service';
import type {
  AiProviderRegistry,
  TextStreamEvent,
} from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import type { ExamsService } from '../../apps/api/src/modules/exams/exams.service';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import type { Database, SqlClient, Transaction } from '../../apps/api/src/shared/database/database';
import { AppError } from '../../apps/api/src/shared/errors/app-error';

class FixedClock extends Clock {
  override now(): Date {
    return new Date('2026-12-06T03:30:00.000Z');
  }
}

const STUDENT_ID = '33333333-3333-4333-8333-333333333333';
const ENROLLMENT_ID = '11111111-1111-4111-8111-111111111111';
const THREAD_ID = '22222222-2222-4222-8222-222222222222';
const ATTEMPT_ID = '44444444-4444-4444-8444-444444444444';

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

test('createCoachSentinelStreamParser handles split markers across tiny chunks and plain fallback without markers', () => {
  const full =
    '<<<THOUGHT>>>Đang phân tích lỗi ngữ pháp<<<ANSWER>>>Bạn nên dùng thì quá khứ đơn (went) thay vì go.<<<META_JSON>>>{"action_card":null}';

  // Feed 3 characters at a time so every sentinel is split across chunk boundaries
  const parser = createCoachSentinelStreamParser();
  const thoughts: string[] = [];
  const deltas: string[] = [];
  for (let i = 0; i < full.length; i += 3) {
    const events = parser.push(full.slice(i, i + 3));
    for (const ev of events) {
      if (ev.type === 'thought') thoughts.push(ev.text);
      if (ev.type === 'delta') deltas.push(ev.text);
    }
  }
  const final = parser.flush();
  for (const ev of final.events) {
    if (ev.type === 'thought') thoughts.push(ev.text);
    if (ev.type === 'delta') deltas.push(ev.text);
  }

  assert.equal(thoughts.join('').trim(), 'Đang phân tích lỗi ngữ pháp');
  assert.equal(deltas.join('').trim(), 'Bạn nên dùng thì quá khứ đơn (went) thay vì go.');
  assert.equal(final.thoughtSummary, 'Đang phân tích lỗi ngữ pháp');
  assert.equal(final.answer, 'Bạn nên dùng thì quá khứ đơn (went) thay vì go.');
  assert.deepEqual(final.metaJson, { action_card: null });

  // Fallback when lightweight model omits sentinel markers completely
  const plainParser = createCoachSentinelStreamParser();
  const plainText = 'Chào bạn, hôm nay bạn nên ôn 5 thẻ FSRS trước khi làm đề Đọc hiểu.';
  const plainDeltas: string[] = [];
  for (let i = 0; i < plainText.length; i += 7) {
    for (const ev of plainParser.push(plainText.slice(i, i + 7))) {
      if (ev.type === 'delta') plainDeltas.push(ev.text);
    }
  }
  const plainFinal = plainParser.flush();
  for (const ev of plainFinal.events) {
    if (ev.type === 'delta') plainDeltas.push(ev.text);
  }
  assert.equal(plainDeltas.join(''), plainText);
  assert.equal(plainFinal.answer, plainText);
  assert.equal(plainFinal.metaJson, null);
});

test('coachToolCallSchema allows only allowlisted tools and detectLikelyToolIntent classifies Vietnamese requests', () => {
  assert.ok(COACH_ENTITY_TYPES.includes('exam_attempt'));

  const validExam = coachToolCallSchema.safeParse({
    name: 'generate_exam',
    args: {
      exam_track: 'ielts',
      cefr_level: 'B2',
      focus_skills: ['reading', 'writing'],
      question_count: 8,
    },
  });
  assert.equal(validExam.success, true);

  const validCards = coachToolCallSchema.safeParse({
    name: 'create_fsrs_cards',
    args: {
      cards: [
        {
          prompt_front: 'mitigate',
          answer_back: 'giảm nhẹ tác động tiêu cực',
          skill: 'writing',
          category: 'vocabulary',
        },
      ],
    },
  });
  assert.equal(validCards.success, true);

  const rejectedUnknown = coachToolCallSchema.safeParse({
    name: 'execute_sql',
    args: { query: 'DROP TABLE users' },
  });
  assert.equal(rejectedUnknown.success, false);

  const examIntent = detectLikelyToolIntent('Hãy tạo cho tôi 1 đề IELTS B2 kỹ năng đọc và viết');
  assert.equal(examIntent?.name, 'generate_exam');

  const cardIntent = detectLikelyToolIntent(
    'Tạo thẻ FSRS lưu vào sổ từ: "mitigate" - giảm nhẹ tác động',
  );
  assert.equal(cardIntent?.name, 'create_fsrs_cards');

  const catIntent = detectLikelyToolIntent('Cho tôi làm bài thi thích ứng CAT kỹ năng nghe đọc');
  assert.equal(catIntent?.name, 'start_adaptive_test');

  const normalQuestion = detectLikelyToolIntent('Phân biệt thì hiện tại hoàn thành và quá khứ đơn');
  assert.equal(normalQuestion, null);

  // BUG-21: Generic Vietnamese creation requests without exam keywords must NOT trigger generate_exam
  assert.equal(detectLikelyToolIntent('Tạo cho tôi một ví dụ về câu bị động'), null);
  assert.equal(detectLikelyToolIntent('Tạo giúp tôi dàn ý bài viết về du lịch'), null);
  assert.equal(detectLikelyToolIntent('Tạo cho tôi lịch ôn từ vựng trong 7 ngày'), null);
  assert.equal(
    detectLikelyToolIntent('Tạo giúp tôi 1 đề thi thử TOEIC B1 10 câu')?.name,
    'generate_exam',
  );

  // BUG-05: formatCoachErrorMessage maps raw AppError codes & English messages to clean Vietnamese
  assert.match(formatCoachErrorMessage('AI_DAILY_LIMIT', 'AI_DAILY_LIMIT'), /hôm nay/i);
  assert.match(
    formatCoachErrorMessage('AI_CONSENT_REQUIRED', 'AI consent required'),
    /đồng thuận AI/i,
  );
  assert.ok(
    !formatCoachErrorMessage('UNKNOWN_CODE', 'Unexpected English error').includes('Unexpected'),
  );
  assert.equal(
    formatCoachErrorMessage('CUSTOM_VI', 'Không tìm thấy bài phù hợp cho bạn.'),
    'Không tìm thấy bài phù hợp cho bạn.',
  );
});

test('AiCoachService supports 8-turn memory, blocks IDOR entity access, executes create_fsrs_cards via insertLearnerReviewCard, and skips saving assistant message on abort', async () => {
  const persistedMessages: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  const insertedLearnerCards: Array<{ id: string; prompt_front: string; answer_back: string }> = [];
  let generatedExamCalls = 0;
  let lastStreamMessagesCount = 0;

  const thread: CoachThreadRow = {
    id: THREAD_ID,
    enrollment_id: ENROLLMENT_ID,
    student_id: STUDENT_ID,
    title: 'Hội thoại với Alex',
    route_context: 'practice',
    entity_type: null,
    entity_id: null,
    message_count: 16,
    last_message_at: new Date('2026-12-06T03:00:00.000Z'),
    created_at: new Date('2026-12-06T02:00:00.000Z'),
    updated_at: new Date('2026-12-06T03:00:00.000Z'),
  };

  const priorHistory: CoachMessageRow[] = Array.from({ length: 16 }, (_, idx) => ({
    id: `99999999-9999-4999-8999-${String(idx + 1).padStart(12, '0')}`,
    thread_id: THREAD_ID,
    role: idx % 2 === 0 ? 'user' : 'assistant',
    content: `Lượt trước ${idx + 1}`,
    thought_summary: null,
    action_card: null,
    tool_calls: null,
    tool_results: null,
    provider_name: idx % 2 === 1 ? 'deterministic_fixture' : null,
    model_name: idx % 2 === 1 ? 'fluentduo-fixture-v1' : null,
    created_at: new Date(Date.UTC(2026, 11, 6, 2, idx, 0)),
  }));

  const sqlClient: SqlClient = {
    query: async <T extends object = Record<string, unknown>>(sql: string) => {
      if (sql.includes('FROM enrollments')) {
        return {
          rows: [{ id: ENROLLMENT_ID, student_id: STUDENT_ID, status: 'active' } as unknown as T],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM payment_orders')) {
        return { rows: [{ paid: true } as unknown as T], rowCount: 1 };
      }
      if (sql.includes('FROM ai_consents')) {
        return { rows: [{ allowed: true } as unknown as T], rowCount: 1 };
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

  const coachRepo = {
    listThreads: async () => [thread],
    findThreadOwned: async (_sql: SqlClient, tid: string, sid: string) =>
      tid === THREAD_ID && sid === STUDENT_ID ? thread : null,
    createThread: async () => thread,
    deleteThreadOwned: async () => true,
    listMessages: async () => priorHistory,
    listRecentHistory: async () => priorHistory,
    insertMessage: async (
      _sql: SqlClient,
      data: { role: 'user' | 'assistant'; content: string },
    ) => {
      persistedMessages.push({ role: data.role, content: data.content });
      return {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        thread_id: THREAD_ID,
        role: data.role,
        content: data.content,
        thought_summary: null,
        action_card: null,
        tool_calls: null,
        tool_results: null,
        provider_name: null,
        model_name: null,
        created_at: new Date('2026-12-06T03:30:00.000Z'),
      };
    },
  } as unknown as AiCoachRepository;

  const practiceRepo = {
    findEnrollment: async () => ({
      id: ENROLLMENT_ID,
      student_id: STUDENT_ID,
      mentor_id: '55555555-5555-4555-8555-555555555555',
      status: 'active',
      onboarding_status: 'ready',
    }),
    findLearnerEntryProfileForCoach: async () => null,
    findRecentCompletedWorkForCoach: async () => null,
    insertLearnerReviewCard: async (
      _sql: SqlClient,
      data: { id: string; prompt_front: string; answer_back: string },
    ) => {
      insertedLearnerCards.push({
        id: data.id,
        prompt_front: data.prompt_front,
        answer_back: data.answer_back,
      });
      return data;
    },
  } as unknown as AiPracticeRepository;

  const practiceService = {
    getRecommendations: async () => ({
      daily_used: 1,
      daily_limit: 25,
      weakest_skills: [],
      recommendations: [],
    }),
    getStudySummary: async () => ({
      vocab_deck: { due_count: 3, active_count: 10 },
      roadmap: { completed_goals: 1, total_goals: 4 },
      daily_plan: { steps: [] },
    }),
    assertCoachEligible: async () => undefined,
  } as unknown as AiPracticeService;

  let streamBehavior: 'normal' | 'abort_midway' = 'normal';

  const providers = {
    refreshConfig: async () => ({
      ai_enabled: true,
      execution_mode: 'fixture',
      consent_default: 'allowed',
      provider: 'deterministic_fixture',
      model: 'fluentduo-fixture-v1',
    }),
    async *streamText(req: {
      messages?: ReadonlyArray<{ role: string; content: string }>;
      signal?: AbortSignal;
      fixtureText: () => string;
    }): AsyncGenerator<TextStreamEvent> {
      lastStreamMessagesCount = req.messages?.length ?? 0;
      if (streamBehavior === 'abort_midway') {
        yield { type: 'delta', text: '<<<ANSWER>>>Đoạn đang trả lời dở' };
        const err = new Error('Client closed stream');
        err.name = 'AbortError';
        throw err;
      }
      const text = req.fixtureText();
      yield { type: 'delta', text };
      yield {
        type: 'done',
        fullText: text,
        provider: 'deterministic_fixture',
        model: 'fluentduo-fixture-v1',
        usage: { input_tokens: 40, output_tokens: 30, latency_ms: 5 },
        routeDecision: {
          channel: 'fixture',
          reason: 'fixture',
          estimatedInputTokens: 40,
          estimatedOutputTokens: 30,
          schemaComplexity: 0,
        },
      };
    },
  } as unknown as AiProviderRegistry;

  const examsService = {
    getAttemptContextForCoach: async (_actor: Actor, attemptId: string) => {
      if (attemptId !== ATTEMPT_ID) {
        throw new AppError(404, 'NOT_FOUND');
      }
      return {
        attemptId: ATTEMPT_ID,
        paperTitle: 'Đề IELTS B2 Mock',
        percentScore: 68,
        summaryText: 'Điểm 68%. Lỗi ngữ pháp câu tự luận.',
      };
    },
    generateAiExam: async () => {
      generatedExamCalls += 1;
      return {
        id: '77777777-7777-4777-8777-777777777777',
        title: 'Đề IELTS B2 mới tạo bởi Alex',
        question_count: 6,
      };
    },
  } as unknown as ExamsService;

  const service = new AiCoachService(
    db,
    new FixedClock(),
    coachRepo,
    practiceRepo,
    practiceService,
    providers,
    undefined,
    undefined,
    undefined,
    examsService,
  );

  // 1. IDOR check: entity_id not owned by student throws 404
  await assert.rejects(
    async () => {
      await service.askCoach(studentActor, {
        enrollment_id: ENROLLMENT_ID,
        question: 'Chữa giúp mình đề này',
        route_context: 'practice',
        entity_type: 'exam_attempt',
        entity_id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      });
    },
    (err: unknown) => err instanceof AppError && (err.status === 404 || err.status === 403),
  );

  // 2. 8-turn memory + generate_exam tool execution
  const examReply = await service.askCoach(studentActor, {
    enrollment_id: ENROLLMENT_ID,
    thread_id: THREAD_ID,
    question: 'Tạo cho tôi 1 đề IELTS B2 kỹ năng đọc và viết',
    route_context: 'practice',
    entity_type: 'exam_attempt',
    entity_id: ATTEMPT_ID,
  });
  assert.equal(generatedExamCalls, 1);
  assert.equal(examReply.thread_id, THREAD_ID);
  assert.ok((examReply.tool_results?.length ?? 0) === 1);
  assert.equal(examReply.tool_results?.[0]?.tool_name, 'generate_exam');
  // 1 system + 16 prior history + 1 current user = 18 messages passed to LLM
  assert.equal(lastStreamMessagesCount, 18);

  // 3. create_fsrs_cards calls insertLearnerReviewCard (respecting guard_review_card_integrity)
  const cardReply = await service.askCoach(studentActor, {
    enrollment_id: ENROLLMENT_ID,
    thread_id: THREAD_ID,
    question: 'Tạo thẻ FSRS lưu vào sổ từ: "sustainable" - bền vững',
    route_context: 'review',
  });
  assert.equal(insertedLearnerCards.length, 1);
  assert.equal(cardReply.tool_results?.[0]?.tool_name, 'create_fsrs_cards');

  // 4. Aborting mid-SSE stream must NOT persist truncated assistant message
  persistedMessages.length = 0;
  streamBehavior = 'abort_midway';
  const abortController = new AbortController();
  const seenEvents: CoachStreamEvent[] = [];
  await assert.rejects(async () => {
    for await (const ev of service.streamCoachAsk(
      studentActor,
      {
        enrollment_id: ENROLLMENT_ID,
        thread_id: THREAD_ID,
        question: 'Giải thích ngữ pháp',
        route_context: 'other',
      },
      abortController.signal,
    )) {
      seenEvents.push(ev);
      if (ev.type === 'delta') {
        abortController.abort();
      }
    }
  });
  assert.equal(
    persistedMessages.filter((m) => m.role === 'assistant').length,
    0,
    'Truncated assistant reply must never be saved when stream aborts',
  );
  assert.equal(
    persistedMessages.filter((m) => m.role === 'user').length,
    0,
    'BUG-26: Aborted stream must not leave orphaned role=user message in DB',
  );
});

test('AiCoachService avoids orphaned threads on IDOR, queries assignments.focus_skill, handles duplicate FSRS 23505, and keeps lightweight chat within fast output token budget', async () => {
  let createdThreads = 0;
  let capturedAssignmentSql = '';
  const capturedMaxTokens: number[] = [];

  const thread: CoachThreadRow = {
    id: THREAD_ID,
    enrollment_id: ENROLLMENT_ID,
    student_id: STUDENT_ID,
    title: 'Hội thoại với Alex',
    route_context: 'assignments',
    entity_type: null,
    entity_id: null,
    message_count: 0,
    last_message_at: new Date('2026-12-06T03:00:00.000Z'),
    created_at: new Date('2026-12-06T02:00:00.000Z'),
    updated_at: new Date('2026-12-06T03:00:00.000Z'),
  };

  const sqlClient: SqlClient = {
    query: async <T extends object = Record<string, unknown>>(
      sql: string,
      params?: readonly unknown[],
    ) => {
      if (sql.includes('FROM payment_orders')) {
        return { rows: [{ paid: true } as unknown as T], rowCount: 1 };
      }
      if (sql.includes('FROM ai_consents')) {
        return { rows: [{ allowed: true } as unknown as T], rowCount: 1 };
      }
      if (sql.includes('FROM assignments')) {
        capturedAssignmentSql = sql;
        const asgId = params?.[0];
        if (asgId === 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') {
          return {
            rows: [
              {
                title: 'Essay Task 2',
                instructions: 'Write 250 words about renewable energy.',
                focus_skill: 'writing',
              } as unknown as T,
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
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

  const coachRepo = {
    listThreads: async () => [],
    findThreadOwned: async () => thread,
    createThread: async () => {
      createdThreads += 1;
      return thread;
    },
    deleteThreadOwned: async () => true,
    listMessages: async () => [],
    listRecentHistory: async () => [],
    insertMessage: async (
      _sql: SqlClient,
      data: { role: 'user' | 'assistant'; content: string },
    ) => ({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      thread_id: THREAD_ID,
      role: data.role,
      content: data.content,
      thought_summary: null,
      action_card: null,
      tool_calls: null,
      tool_results: null,
      provider_name: null,
      model_name: null,
      created_at: new Date('2026-12-06T03:30:00.000Z'),
    }),
  } as unknown as AiCoachRepository;

  const practiceRepo = {
    findEnrollment: async () => ({
      id: ENROLLMENT_ID,
      student_id: STUDENT_ID,
      mentor_id: '55555555-5555-4555-8555-555555555555',
      status: 'active',
      onboarding_status: 'ready',
    }),
    findLearnerEntryProfileForCoach: async () => null,
    findRecentCompletedWorkForCoach: async () => null,
    insertLearnerReviewCard: async () => {
      const dupErr = new Error('duplicate key value violates unique constraint') as Error & {
        code?: string;
      };
      dupErr.code = '23505';
      throw dupErr;
    },
  } as unknown as AiPracticeRepository;

  const practiceService = {
    getRecommendations: async () => ({
      daily_used: 0,
      daily_limit: 25,
      weakest_skills: [],
      recommendations: [],
    }),
    getStudySummary: async () => ({
      vocab_deck: { due_count: 0, active_count: 2 },
      roadmap: { completed_goals: 0, total_goals: 2 },
      daily_plan: { steps: [] },
    }),
  } as unknown as AiPracticeService;

  const providers = {
    refreshConfig: async () => ({
      ai_enabled: true,
      execution_mode: 'fixture',
      consent_default: 'allowed',
      provider: 'deterministic_fixture',
      model: 'fluentduo-fixture-v1',
    }),
    async *streamText(req: {
      maxTokens?: number;
      fixtureText: () => string;
    }): AsyncGenerator<TextStreamEvent> {
      if (req.maxTokens !== undefined) capturedMaxTokens.push(req.maxTokens);
      const text = req.fixtureText();
      yield { type: 'delta', text };
      yield {
        type: 'done',
        fullText: text,
        provider: 'deterministic_fixture',
        model: 'fluentduo-fixture-v1',
        usage: { input_tokens: 20, output_tokens: 20, latency_ms: 1 },
        routeDecision: {
          channel: 'fixture',
          reason: 'fixture',
          estimatedInputTokens: 20,
          estimatedOutputTokens: 20,
          schemaComplexity: 0,
        },
      };
    },
  } as unknown as AiProviderRegistry;

  const service = new AiCoachService(
    db,
    new FixedClock(),
    coachRepo,
    practiceRepo,
    practiceService,
    providers,
  );

  // 1. Unauthorized entity_id on createThread & new-thread askCoach must NOT create any orphan thread
  await assert.rejects(
    () =>
      service.createThread(studentActor, {
        enrollment_id: ENROLLMENT_ID,
        route_context: 'assignments',
        entity_type: 'assignment',
        entity_id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      }),
    (err: unknown) => err instanceof AppError && err.status === 404,
  );
  await assert.rejects(
    () =>
      service.askCoach(studentActor, {
        enrollment_id: ENROLLMENT_ID,
        question: 'Giúp mình bài này',
        route_context: 'assignments',
        entity_type: 'assignment',
        entity_id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      }),
    (err: unknown) => err instanceof AppError && err.status === 404,
  );
  assert.equal(createdThreads, 0, 'IDOR failure must not leave orphaned ai_coach_threads rows');

  // 2. Valid assignment context queries focus_skill (not non-existent assignments.skill)
  await service.askCoach(studentActor, {
    enrollment_id: ENROLLMENT_ID,
    question: 'Gợi ý mở bài cho bài tập này',
    route_context: 'assignments',
    entity_type: 'assignment',
    entity_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  });
  assert.ok(capturedAssignmentSql.includes('focus_skill'));
  assert.ok(!/\bSELECT\s+[^]*\bskill\b/.test(capturedAssignmentSql));

  // 3. Lightweight chat without entity/tools stays within DEFAULT_FAST_MAX_OUTPUT_TOKENS (450)
  capturedMaxTokens.length = 0;
  await service.askCoach(studentActor, {
    enrollment_id: ENROLLMENT_ID,
    thread_id: THREAD_ID,
    question: 'Chào Alex',
    route_context: 'other',
  });
  assert.ok(
    (capturedMaxTokens[0] ?? 999) <= DEFAULT_FAST_MAX_OUTPUT_TOKENS,
    `Lightweight coach chat maxTokens (${capturedMaxTokens[0]}) must fit fast output token limit (${DEFAULT_FAST_MAX_OUTPUT_TOKENS})`,
  );

  // 4. Duplicate FSRS card (PG 23505) must not crash the coach response
  const dupReply = await service.askCoach(studentActor, {
    enrollment_id: ENROLLMENT_ID,
    thread_id: THREAD_ID,
    question: 'Tạo thẻ FSRS lưu vào sổ từ: "sustainable" - bền vững',
    route_context: 'review',
  });
  assert.equal(dupReply.tool_results?.[0]?.status, 'ok');
  assert.equal(dupReply.tool_results?.[0]?.metadata?.['skipped_duplicates'], 1);
});

test('AiPracticeController.streamCoachAsk completes healthy POST SSE streams without premature req.close abort and aborts on real disconnect', async () => {
  let healthyAborted = false;
  let disconnectAborted = false;
  let mode: 'healthy' | 'hang' = 'healthy';

  const fakeCoach = {
    async *streamCoachAsk(
      _actor: Actor,
      _input: unknown,
      signal?: AbortSignal,
    ): AsyncGenerator<CoachStreamEvent> {
      yield { type: 'meta', thread_id: THREAD_ID, entity_label: null };
      if (mode === 'healthy') {
        await new Promise((r) => setTimeout(r, 30));
        if (signal?.aborted) {
          healthyAborted = true;
          const err = new Error('Aborted');
          err.name = 'AbortError';
          throw err;
        }
        yield { type: 'delta', text: 'Xin chào từ Alex SSE!' };
        yield {
          type: 'done',
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          thread_id: THREAD_ID,
          question: 'Chào Alex',
          thought_summary: 'Chào hỏi',
          answer: 'Xin chào từ Alex SSE!',
          provider_name: 'deterministic_fixture',
          model_name: 'fluentduo-fixture-v1',
          action_card: null,
          tool_results: [],
        };
      } else {
        await new Promise<void>((resolve) => {
          const onAbort = () => {
            disconnectAborted = true;
            resolve();
          };
          if (signal?.aborted) onAbort();
          else signal?.addEventListener('abort', onAbort, { once: true });
        });
      }
    },
  } as unknown as AiCoachService;

  const controller = new AiPracticeController(
    {} as AiPracticeService,
    fakeCoach,
    new AppConfig({
      NODE_ENV: 'test',
      APP_ORIGIN: 'https://test.example.invalid',
      DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:5432/fluentduo_test',
      CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
    }),
  );

  const apiRequire = createRequire(resolve(process.cwd(), 'apps/api/package.json'));
  const express = apiRequire('express') as {
    (): RequestListener & {
      use: (...args: unknown[]) => void;
      post: (path: string, handler: (req: unknown, res: unknown) => Promise<void>) => void;
    };
    json: () => unknown;
  };
  const app = express();
  app.use(express.json());
  app.post('/api/v1/ai-practice/coach-ask/stream', async (req, res) => {
    (req as { actor?: Actor }).actor = studentActor;
    await controller.streamCoachAsk(req as never, (req as { body: unknown }).body, res as never);
  });

  const server = createServer(app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const url = `http://127.0.0.1:${addr.port}/api/v1/ai-practice/coach-ask/stream`;

    // 1. Healthy POST request MUST complete with delta & done events (not aborted by req.close)
    mode = 'healthy';
    const healthyRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enrollment_id: ENROLLMENT_ID,
        question: 'Chào Alex',
        route_context: 'other',
      }),
    });
    assert.equal(healthyRes.status, 200);
    const bodyText = await healthyRes.text();
    assert.equal(healthyAborted, false, 'Healthy POST SSE stream must NOT self-abort');
    assert.ok(bodyText.includes('event: meta'));
    assert.ok(bodyText.includes('event: delta'));
    assert.ok(bodyText.includes('Xin chào từ Alex SSE!'));
    assert.ok(bodyText.includes('event: done'));

    // 2. Client abort mid-stream MUST fire abortController via res.on('close')
    mode = 'hang';
    const clientAbort = new AbortController();
    const abortRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enrollment_id: ENROLLMENT_ID,
        question: 'Streaming dài',
        route_context: 'other',
      }),
      signal: clientAbort.signal,
    });
    assert.ok(abortRes.body);
    const reader = abortRes.body.getReader();
    await reader.read();
    clientAbort.abort();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(disconnectAborted, true, 'Mid-stream client disconnect must abort upstream LLM');
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});
