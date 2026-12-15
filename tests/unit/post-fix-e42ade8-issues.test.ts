import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { AiConversationService } from '../../apps/api/src/modules/ai/application/ai-conversation.service';
import { validateConversationDebriefOutput } from '../../apps/api/src/modules/ai/domain/conversation-policy';
import {
  buildFixtureSpeakingAttemptFeedback,
  buildFixtureWritingAttemptFeedback,
  buildPracticeSpeakingGradingMessages,
  buildPracticeWritingGradingMessages,
  validatePracticeSpeakingFeedbackOutput,
  validatePracticeWritingFeedbackOutput,
} from '../../apps/api/src/modules/ai/domain/practice-policy';
import {
  buildSpeakingFeedbackJsonSchema,
  buildWritingFeedbackJsonSchema,
} from '../../apps/api/src/modules/ai/domain/practice-schemas';
import { AiPracticeRepository } from '../../apps/api/src/modules/ai/infrastructure/ai-practice.repository';
import { AiProviderException } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { AppError } from '../../apps/api/src/shared/errors/app-error';

const IELTS_RUBRIC = {
  version: 'ielts-academic-v1',
  title: 'IELTS Academic',
  scale_min: 0,
  scale_max: 9,
  step: 0.5,
  unit_label: 'band',
  aggregation_rule: 'mean_half_band' as const,
};

const IELTS_WRITING_CRITERIA = [
  { criterion_code: 'task_response', title: 'Task Response', description: 'Addresses the prompt.' },
  {
    criterion_code: 'coherence_and_cohesion',
    title: 'Coherence and Cohesion',
    description: 'Logical flow.',
  },
  {
    criterion_code: 'lexical_resource',
    title: 'Lexical Resource',
    description: 'Vocabulary range.',
  },
  {
    criterion_code: 'grammatical_range_and_accuracy',
    title: 'Grammatical Range and Accuracy',
    description: 'Grammar accuracy.',
  },
];

const IELTS_SPEAKING_CRITERIA = [
  {
    criterion_code: 'fluency_and_coherence',
    title: 'Fluency and Coherence',
    description: 'Flow and structure.',
  },
  {
    criterion_code: 'lexical_resource',
    title: 'Lexical Resource',
    description: 'Vocabulary range.',
  },
  {
    criterion_code: 'grammatical_range_and_accuracy',
    title: 'Grammatical Range and Accuracy',
    description: 'Grammar control.',
  },
  {
    criterion_code: 'pronunciation',
    title: 'Pronunciation',
    description: 'Clarity, stress, and intonation.',
  },
];

function createConversationServiceHarness(
  generateStructuredJson: (req: {
    temperature?: number | undefined;
    maxRetries?: number | undefined;
    retryOnTimeout?: boolean | undefined;
  }) => Promise<{ provider: string; model: string; data: unknown }>,
) {
  const studentId = randomUUID();
  const enrollmentId = randomUUID();
  const convId = randomUUID();
  const now = new Date('2026-12-15T18:30:00.000Z');

  const convRow = {
    id: convId,
    enrollment_id: enrollmentId,
    student_id: studentId,
    scenario_kind: 'daily_life',
    difficulty_band: 'core',
    persona_name: 'Barista',
    topic_title: 'Ordering coffee at a cafe',
    target_phrases: ['oat milk'],
    cefr_speed: 'B1',
    role_description: 'Bạn là khách gọi đồ uống tại quán cà phê.',
    status: 'active',
    turn_count: 2,
    summary_payload: null,
    shared_with_teacher_at: null,
    created_at: now.toISOString(),
    completed_at: null,
  };
  const turnRows = [
    {
      id: randomUUID(),
      conversation_id: convId,
      turn_number: 1,
      speaker: 'ai' as const,
      content_text: 'Hi! What can I get started for you today?',
      input_modality: null,
      micro_correction: null,
      vietnamese_hint: null,
      suggested_replies: [],
      created_at: now.toISOString(),
    },
    {
      id: randomUUID(),
      conversation_id: convId,
      turn_number: 2,
      speaker: 'student' as const,
      content_text: 'I want order an iced latte with oat milk please.',
      input_modality: 'typed' as const,
      micro_correction: null,
      vietnamese_hint: null,
      suggested_replies: [],
      created_at: now.toISOString(),
    },
  ];

  const fakeTx = { query: async () => ({ rows: [] }) };
  const fakeDb = { transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(fakeTx) };
  const fakeIdem = {
    lookupReplay: async () => null,
    execute: async (
      _a: unknown,
      _p: unknown,
      _k: unknown,
      _b: unknown,
      fn: (tx: unknown) => Promise<{ status: number; body: unknown }>,
    ) => fn(fakeTx),
  };
  const fakeConvRepo = {
    findById: async () => convRow,
    listTurns: async () => new Map([[convId, turnRows]]),
    finishConversation: async (_tx: unknown, data: { summary_payload: unknown }) => ({
      ...convRow,
      status: 'completed',
      summary_payload: data.summary_payload,
      completed_at: now.toISOString(),
    }),
  };
  const fakePracticeRepo = {
    findEnrollment: async () => ({
      id: enrollmentId,
      student_id: studentId,
      status: 'active',
      course_title_snapshot: 'IELTS 1-1',
      course_code: 'IELTS',
      target_description: 'Band 6.5',
    }),
    findAiConsent: async () => ({ allowed: true }),
    findLatestAssessmentContext: async () => ({ rubric_version: 'ielts-academic-v1' }),
    findPublishedPlanSummary: async () => null,
    findRubricMetadata: async () => ({ scale_max: 9, unit_label: 'band' }),
    batchUpsertReviewCards: async () => undefined,
  };
  const fakeProviders = {
    isEnabled: () => true,
    refreshConfig: async () => undefined,
    generateStructuredJson,
  };

  const svc = new AiConversationService(
    fakeDb as never,
    {
      env: {
        AI_ENABLED: true,
        AI_EXECUTION_MODE: 'live',
        AI_CONSENT_DEFAULT: 'allowed',
        AI_AUDIO_MODE: 'browser_only',
        AI_CONVERSATION_DAILY_LIMIT: 10,
        AI_MAX_INPUT_CHARS: 4000,
      },
    } as never,
    { now: () => now } as never,
    {} as never,
    fakeIdem as never,
    fakeConvRepo as never,
    fakePracticeRepo as never,
    fakeProviders as never,
  );

  const actor: Actor = {
    id: studentId,
    email: 'learner@test.invalid',
    display_name: 'Test Learner',
    must_change_password: false,
    csrf_token_hash: 'hash',
    roles: ['student'],
    permissions: [],
    session_id: randomUUID(),
  };

  return { svc, actor, convId };
}

const VALID_DEBRIEF = {
  estimated_score: 6,
  cefr_level: 'B1',
  overall_comment_vi: 'Giao tiếp tự nhiên, chỉ cần chỉnh mẫu lịch sự khi gọi món.',
  strengths: ['Nêu rõ yêu cầu đồ uống.'],
  errors: [
    {
      category: 'grammar',
      learner_expression: 'I want order an iced latte with oat milk please.',
      corrected_expression: 'I would like to order an iced latte with oat milk, please.',
      explanation: 'Dùng would like to + V nguyên mẫu để lịch sự hơn.',
    },
  ],
  takeaways: ['would like to order'],
  next_focus_vi: 'Luyện thêm mẫu câu lịch sự tại quán cà phê.',
};

test('NEW-01: finishConversation retries once on AI_INVALID_OUTPUT with lower temperature and succeeds', async () => {
  const seenCalls: Array<{
    temperature?: number | undefined;
    maxRetries?: number | undefined;
    retryOnTimeout?: boolean | undefined;
  }> = [];
  const { svc, actor, convId } = createConversationServiceHarness(async (req) => {
    seenCalls.push({
      temperature: req.temperature,
      maxRetries: req.maxRetries,
      retryOnTimeout: req.retryOnTimeout,
    });
    if (seenCalls.length === 1) {
      throw new AiProviderException('AI_INVALID_OUTPUT', 'Debrief JSON missing required field');
    }
    return { provider: 'openai_compatible', model: 'mock', data: VALID_DEBRIEF };
  });

  const res = await svc.finishConversation(actor, convId, 'idem-new01-invalid-output');
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'completed');
  assert.equal(seenCalls.length, 2);
  assert.deepEqual(seenCalls[0], { temperature: 0.4, maxRetries: 0, retryOnTimeout: false });
  assert.deepEqual(seenCalls[1], { temperature: 0.2, maxRetries: 0, retryOnTimeout: false });
});

test('NEW-01: finishConversation retries once on retryable provider 502 error and succeeds', async () => {
  let calls = 0;
  const { svc, actor, convId } = createConversationServiceHarness(async () => {
    calls += 1;
    if (calls === 1) {
      throw new AiProviderException('AI_PROVIDER_ERROR', 'OpenRouter returned HTTP 502', true);
    }
    return { provider: 'openai_compatible', model: 'mock', data: VALID_DEBRIEF };
  });

  const res = await svc.finishConversation(actor, convId, 'idem-new01-retryable-502');
  assert.equal(res.status, 200);
  assert.equal(calls, 2);
});

test('NEW-01: finishConversation does not retry non-retryable provider errors and caps retries at 2 attempts', async () => {
  let nonRetryableCalls = 0;
  const nonRetryableHarness = createConversationServiceHarness(async () => {
    nonRetryableCalls += 1;
    throw new AiProviderException('AI_PROVIDER_ERROR', 'OpenRouter returned HTTP 401', false);
  });

  await assert.rejects(
    () =>
      nonRetryableHarness.svc.finishConversation(
        nonRetryableHarness.actor,
        nonRetryableHarness.convId,
        'idem-new01-non-retryable',
      ),
    (err: unknown) =>
      err instanceof AppError && err.status === 502 && err.code === 'AI_PROVIDER_ERROR',
  );
  assert.equal(nonRetryableCalls, 1);

  let alwaysInvalidCalls = 0;
  const alwaysInvalidHarness = createConversationServiceHarness(async () => {
    alwaysInvalidCalls += 1;
    throw new AiProviderException('AI_INVALID_OUTPUT', 'Malformed JSON');
  });

  await assert.rejects(
    () =>
      alwaysInvalidHarness.svc.finishConversation(
        alwaysInvalidHarness.actor,
        alwaysInvalidHarness.convId,
        'idem-new01-max-two',
      ),
    (err: unknown) =>
      err instanceof AppError && err.status === 502 && err.code === 'AI_INVALID_OUTPUT',
  );
  assert.equal(alwaysInvalidCalls, 2);
});

test('NEW-05: writing feedback schema & prompt exclude pronunciation and validator normalizes pronunciation to coherence for writing while preserving it for audio speaking', () => {
  const writingSchema = buildWritingFeedbackJsonSchema();
  const writingErrorsProp = (
    (writingSchema['properties'] as Record<string, unknown>)['errors'] as Record<string, unknown>
  )['items'] as Record<string, unknown>;
  const writingCategoryEnum = (
    (writingErrorsProp['properties'] as Record<string, unknown>)['category'] as Record<
      string,
      unknown
    >
  )['enum'] as string[];
  assert.equal(
    writingCategoryEnum.includes('pronunciation'),
    false,
    'Writing feedback JSON schema must not offer pronunciation category',
  );
  assert.ok(writingCategoryEnum.includes('coherence'));
  assert.ok(writingCategoryEnum.includes('grammar'));

  const speakingTextSchema = buildSpeakingFeedbackJsonSchema(false);
  const speakingTextCategoryEnum = (
    (
      (
        (speakingTextSchema['properties'] as Record<string, unknown>)['errors'] as Record<
          string,
          unknown
        >
      )['items'] as Record<string, unknown>
    )['properties'] as Record<string, unknown>
  )['category'] as { enum: string[] };
  assert.equal(speakingTextCategoryEnum.enum.includes('pronunciation'), false);

  const speakingAudioSchema = buildSpeakingFeedbackJsonSchema(true);
  const speakingAudioCategoryEnum = (
    (
      (
        (speakingAudioSchema['properties'] as Record<string, unknown>)['errors'] as Record<
          string,
          unknown
        >
      )['items'] as Record<string, unknown>
    )['properties'] as Record<string, unknown>
  )['category'] as { enum: string[] };
  assert.equal(speakingAudioCategoryEnum.enum.includes('pronunciation'), true);

  const writingPromptMessages = buildPracticeWritingGradingMessages({
    promptPayload: {
      skill: 'writing',
      topic_title: 'Remote Work and Productivity',
      difficulty_band: 'core',
      writing_task_type: 'ielts_writing_task2',
      prompt_title: 'Remote Work and Productivity',
      prompt_text: 'Discuss both views on whether remote work improves productivity.',
      chart_notes: null,
      checklist_hints: ['Discuss both views'],
      target_word_range: { min: 250, max: 300 },
    },
    essayText: 'Modern cities face increasing pressure to balance economic growth with transit.',
    rubric: IELTS_RUBRIC,
    criteria: IELTS_WRITING_CRITERIA,
  });
  assert.match(
    writingPromptMessages.system,
    /never label a written essay error as "pronunciation"/i,
  );

  const essay =
    'Modern cities face increasing pressure to balance economic growth with environmental protection. ' +
    'In conclusion, prioritizing sustainable public transit delivers measurable long-term benefits.';
  const fixtureWriting = buildFixtureWritingAttemptFeedback({
    essayText: essay,
    writingTaskType: 'ielts_writing_task2',
    rubric: IELTS_RUBRIC,
    criteria: IELTS_WRITING_CRITERIA,
    previousScore: null,
    usage: { input_tokens: 100, output_tokens: 150, latency_ms: 20 },
  });

  const writingWithPronunciationError = {
    ...fixtureWriting,
    errors: [
      {
        category: 'pronunciation',
        quote:
          'Modern cities face increasing pressure to balance economic growth with environmental protection.',
        correction:
          'Remote work can either boost focus or weaken team collaboration depending on management.',
        explanation: 'Bài viết hoàn toàn sai chủ đề: đề yêu cầu thảo luận về làm việc từ xa.',
      },
      {
        category: 'Pronunciation',
        quote:
          'In conclusion, prioritizing sustainable public transit delivers measurable long-term benefits.',
        correction:
          'In conclusion, balanced hybrid policies support sustainable employee productivity.',
        explanation: 'Kết bài lạc đề so với yêu cầu đề bài.',
      },
      {
        category: 'grammar',
        quote: 'Modern cities face increasing pressure',
        correction: 'Modern cities are facing increasing pressure',
        explanation: 'Giữ nguyên các lỗi ngữ pháp hợp lệ.',
      },
    ],
  };

  const validatedWriting = validatePracticeWritingFeedbackOutput({
    essayText: essay,
    writingTaskType: 'ielts_writing_task2',
    rubric: IELTS_RUBRIC,
    criteria: IELTS_WRITING_CRITERIA,
    previousScore: null,
    raw: writingWithPronunciationError,
  });
  assert.equal(validatedWriting.ok, true, validatedWriting.ok ? '' : validatedWriting.reason);
  if (validatedWriting.ok) {
    assert.equal(validatedWriting.data.errors.length, 3);
    assert.equal(validatedWriting.data.errors[0]?.category, 'coherence');
    assert.equal(validatedWriting.data.errors[1]?.category, 'coherence');
    assert.equal(validatedWriting.data.errors[2]?.category, 'grammar');
  }

  // Speaking with audio (evaluatePronunciation = true) MUST preserve pronunciation error category
  const transcript =
    'I would like to describe a memorable project I worked on with my engineering team last year.';
  const fixtureSpeakingAudio = buildFixtureSpeakingAttemptFeedback({
    transcriptText: transcript,
    partKind: 'part2_cue_card',
    inputModality: 'audio_upload',
    evaluatePronunciation: true,
    rubric: IELTS_RUBRIC,
    allSpeakingCriteria: IELTS_SPEAKING_CRITERIA,
    previousScore: null,
    usage: { input_tokens: 80, output_tokens: 120, latency_ms: 15 },
  });
  const speakingAudioRaw = {
    ...fixtureSpeakingAudio,
    errors: [
      {
        category: 'pronunciation',
        quote: 'memorable project',
        correction: 'memorable project (/ˈmem.ər.ə.bəl/)',
        explanation: 'Nhấn trọng âm vào âm tiết đầu của từ memorable.',
      },
    ],
  };

  const validatedSpeakingAudio = validatePracticeSpeakingFeedbackOutput({
    transcriptText: transcript,
    partKind: 'part2_cue_card',
    inputModality: 'audio_upload',
    evaluatePronunciation: true,
    rubric: IELTS_RUBRIC,
    allSpeakingCriteria: IELTS_SPEAKING_CRITERIA,
    previousScore: null,
    raw: speakingAudioRaw,
  });
  assert.equal(
    validatedSpeakingAudio.ok,
    true,
    validatedSpeakingAudio.ok ? '' : validatedSpeakingAudio.reason,
  );
  if (validatedSpeakingAudio.ok) {
    assert.equal(validatedSpeakingAudio.data.errors[0]?.category, 'pronunciation');
  }

  // Speaking text-only (evaluatePronunciation = false) normalizes stray pronunciation error to coherence
  const validatedSpeakingTextOnly = validatePracticeSpeakingFeedbackOutput({
    transcriptText: transcript,
    partKind: 'part2_cue_card',
    inputModality: 'typed_fallback',
    evaluatePronunciation: false,
    rubric: IELTS_RUBRIC,
    allSpeakingCriteria: IELTS_SPEAKING_CRITERIA,
    previousScore: null,
    raw: speakingAudioRaw,
  });
  assert.equal(
    validatedSpeakingTextOnly.ok,
    true,
    validatedSpeakingTextOnly.ok ? '' : validatedSpeakingTextOnly.reason,
  );
  if (validatedSpeakingTextOnly.ok) {
    assert.equal(validatedSpeakingTextOnly.data.errors[0]?.category, 'coherence');
  }

  // Speaking text-only prompt MUST also explicitly forbid pronunciation category in errors[]
  const speakingTextPrompt = buildPracticeSpeakingGradingMessages({
    promptPayload: {
      skill: 'speaking',
      topic_title: 'Memorable Engineering Project',
      difficulty_band: 'core',
      part_kind: 'part2_cue_card',
      prompt_title: 'Describe a memorable project',
      prompt_text: 'Describe a memorable project you worked on with your team.',
      cue_points: ['What the project was', 'Your role', 'What you learned'],
      follow_up_questions: ['How did teamwork help?'],
      prep_seconds: 60,
      speaking_seconds: 120,
      model_outline: ['Introduction', 'Main details', 'Reflection'],
    },
    transcriptText: transcript,
    evaluatePronunciation: false,
    rubric: IELTS_RUBRIC,
    evaluatedCriteria: IELTS_SPEAKING_CRITERIA.filter((c) => c.criterion_code !== 'pronunciation'),
  });
  assert.match(
    speakingTextPrompt.system,
    /never label a text-only transcript error as "pronunciation"/i,
  );
});

test('NEW-01 (hardening): validateConversationDebriefOutput normalizes verbose LLM arrays/strings/categories and reports exact field on real failure', () => {
  const verboseDebrief = {
    estimated_score: 6.5,
    cefr_level: '  B1+  ',
    overall_comment_vi: `Bạn giữ nhịp hội thoại tốt. ${'Lập luận mạch lạc và tự nhiên trong ngữ cảnh quán cà phê. '.repeat(25)}`,
    strengths: [
      'Nêu rõ đồ uống muốn gọi.',
      'Thêm từ lịch sự please.',
      'Giữ thái độ thân thiện.',
      'Phản xạ nhanh theo câu hỏi của nhân viên.',
      'Điểm mạnh thứ năm nên được cắt gọn thay vì gây lỗi 502.',
    ],
    errors: [
      {
        category: 'Grammar',
        learner_expression: 'I want order iced latte.',
        corrected_expression: 'I would like to order an iced latte.',
        explanation: 'Dùng would like to + V nguyên mẫu.',
        extra_field_from_llm: 'ignored',
      },
      {
        category: 'comprehension',
        learner_expression: 'Yes, big cold one.',
        corrected_expression: 'Yes, a large iced one, please.',
        explanation: 'Diễn đạt rõ kích thước cốc.',
      },
    ],
    takeaways: [
      'would like to order',
      'oat milk',
      'less sugar',
      'medium or large',
      'for here or to go',
      'sixth phrase clipped safely',
    ],
    next_focus_vi: `Luyện phản xạ gọi món và xử lý yêu cầu đổi size tự nhiên hơn. ${'Đọc to từng mẫu câu lịch sự trước khi vào tình huống mới. '.repeat(10)}`,
  };

  const normalized = validateConversationDebriefOutput(verboseDebrief, 9);
  assert.equal(normalized.ok, true, normalized.ok ? '' : normalized.reason);
  if (normalized.ok) {
    assert.equal(normalized.data.strengths.length, 4);
    assert.equal(normalized.data.takeaways.length, 5);
    assert.ok(normalized.data.overall_comment_vi.length <= 1000);
    assert.ok(normalized.data.next_focus_vi.length <= 400);
    assert.equal(normalized.data.errors[0]?.category, 'grammar');
    assert.equal(normalized.data.errors[1]?.category, 'coherence');
  }

  // Real schema error must include exact failing field in reason for logger.warn diagnostics
  const invalid = validateConversationDebriefOutput({ estimated_score: 'bad' }, 9);
  assert.equal(invalid.ok, false);
  if (!invalid.ok) {
    assert.match(invalid.reason, /estimated_score/i);
  }
});

test('NEW-04 (backend SQL): AiPracticeRepository.listReviewCards filters deck_name case-insensitively', async () => {
  const executedSqls: string[] = [];
  const fakeSql = {
    query: async (sql: string) => {
      executedSqls.push(sql);
      return { rows: [] };
    },
  };
  const repo = new AiPracticeRepository();
  await repo.listReviewCards(
    fakeSql as never,
    {
      enrollment_id: randomUUID(),
      student_id: randomUUID(),
      deck_name: 'ielts reading',
      as_of_iso: '2026-12-15T00:00:00.000Z',
      sort: 'due_asc',
    },
    21,
    null,
  );
  assert.equal(executedSqls.length, 1);
  assert.match(executedSqls[0] ?? '', /LOWER\(c\.deck_name\)\s*=\s*LOWER\(\$13\)/i);
});
