import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { NotificationsRepository } from '../../apps/api/src/modules/notifications/infrastructure/notifications.repository';
import { NotificationsService } from '../../apps/api/src/modules/notifications/notifications.service';
import { buildSentenceDrills } from '../../apps/api/src/modules/ai/domain/sentence-drill-policy';
import {
  buildFixtureSpeakingAttemptFeedback,
  buildFixtureWritingAttemptFeedback,
  validatePracticePromptOutput,
  validatePracticeSpeakingFeedbackOutput,
  validatePracticeWritingFeedbackOutput,
} from '../../apps/api/src/modules/ai/domain/practice-policy';
import { AiConversationService } from '../../apps/api/src/modules/ai/application/ai-conversation.service';
import { AiPracticeWorkerService } from '../../apps/api/src/modules/ai/application/ai-practice-worker.service';
import { AiPracticeService } from '../../apps/api/src/modules/ai/application/ai-practice.service';
import { AiProviderException } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';

const IELTS_RUBRIC = {
  version: 'ielts-academic-v1',
  scale_min: 0,
  scale_max: 9,
  step: 0.5,
  unit_label: 'band',
  aggregation_rule: 'mean_half_band' as const,
};

const IELTS_WRITING_CRITERIA = [
  { criterion_code: 'task_response', title: 'Task Response', description: 'Addresses the prompt.' },
  {
    criterion_code: 'coherence_cohesion',
    title: 'Coherence and Cohesion',
    description: 'Logical flow.',
  },
  {
    criterion_code: 'lexical_resource',
    title: 'Lexical Resource',
    description: 'Vocabulary range.',
  },
  {
    criterion_code: 'grammatical_range_accuracy',
    title: 'Grammatical Range and Accuracy',
    description: 'Grammar accuracy.',
  },
];

const IELTS_SPEAKING_CRITERIA = [
  {
    criterion_code: 'fluency_coherence',
    title: 'Fluency and Coherence',
    description: 'Spoken fluency.',
  },
  {
    criterion_code: 'lexical_resource',
    title: 'Lexical Resource',
    description: 'Vocabulary range.',
  },
  {
    criterion_code: 'grammatical_range_accuracy',
    title: 'Grammatical Range and Accuracy',
    description: 'Grammar accuracy.',
  },
  { criterion_code: 'pronunciation', title: 'Pronunciation', description: 'Clarity and stress.' },
];

test('ISSUE-05: listEveningStudyReminderCandidates joins assignments & enrollments instead of invalid s.student_id', async () => {
  const executedSqls: string[] = [];
  const fakeSql = {
    query: async (sql: string) => {
      executedSqls.push(sql);
      return { rows: [], rowCount: 0 };
    },
  };
  const repo = new NotificationsRepository();
  await repo.listEveningStudyReminderCandidates(
    fakeSql as never,
    '2026-12-15',
    '2026-12-14T17:00:00.000Z',
    '2026-12-15T17:00:00.000Z',
  );

  const query = executedSqls[0] ?? '';
  assert.doesNotMatch(
    query,
    /\bs\.student_id\b/i,
    'SQL must never reference non-existent submissions.student_id',
  );
  assert.match(query, /JOIN\s+assignments\s+a\s+ON\s+a\.id\s*=\s*s\.assignment_id/i);
  assert.match(query, /JOIN\s+enrollments\s+e\s+ON\s+e\.id\s*=\s*a\.enrollment_id/i);
  assert.match(query, /WHERE\s+e\.student_id\s*=\s*sp\.user_id/i);
});

test('ISSUE-05: NotificationsService.tick logs real error message instead of swallowing failure silently', async () => {
  const loggedErrors: string[] = [];
  const fakeDb = {
    transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn({}),
  };
  const fakeClock = {
    now: () => new Date('2026-12-15T12:30:00.000Z'), // 19:30 VN
  };
  const fakeRepo = {
    candidates: async () => [],
    enqueueDueReassessmentReminders: async () => 0,
    listEveningStudyReminderCandidates: async () => {
      throw new Error('column s.student_id does not exist');
    },
  };
  const service = new NotificationsService(
    fakeDb as never,
    fakeClock as never,
    {} as never,
    fakeRepo as never,
  );
  (service as unknown as { logger: { error: (msg: string) => void } }).logger = {
    error: (msg: string) => {
      loggedErrors.push(msg);
    },
  };

  await (service as unknown as { tick: () => Promise<void> }).tick();
  assert.equal(loggedErrors.length, 1);
  assert.match(loggedErrors[0] ?? '', /column s\.student_id does not exist/i);
});

test('ISSUE-01: AiConversationService.submitTextTurn preserves verbatim learnerText even when LLM rewrites learner_transcript', async () => {
  const studentId = randomUUID();
  const enrollmentId = randomUUID();
  const convId = randomUUID();
  const now = new Date('2026-12-15T14:00:00.000Z');
  const insertedTurns: Array<{ speaker: string; content_text: string }> = [];

  const convRow = {
    id: convId,
    enrollment_id: enrollmentId,
    student_id: studentId,
    scenario_kind: 'daily_life',
    difficulty_band: 'core',
    persona_name: 'Mia · Bạn đồng hành giao tiếp',
    topic_title: 'Ordering coffee at a cafe',
    target_phrases: ['oat milk', 'iced latte'],
    cefr_speed: 'B1',
    role_description: 'Bạn là khách gọi đồ uống tại quán cà phê.',
    status: 'active',
    turn_count: 1,
    summary_payload: null,
    shared_with_teacher_at: null,
    created_at: now.toISOString(),
    completed_at: null,
  };

  const fakeDb = {
    transaction: async <T>(fn: (tx: { query: () => Promise<{ rows: unknown[] }> }) => Promise<T>) =>
      fn({ query: async () => ({ rows: [] }) }),
  };
  const fakeClock = { now: () => now };
  const fakeConfig = {
    env: {
      AI_ENABLED: true,
      AI_EXECUTION_MODE: 'live',
      AI_CONSENT_DEFAULT: 'allowed',
      AI_AUDIO_MODE: 'browser_only',
      AI_CONVERSATION_DAILY_LIMIT: 10,
      AI_MAX_INPUT_CHARS: 4000,
    },
  };
  const fakeIdem = {
    lookupReplay: async () => null,
    execute: async (
      _actor: Actor,
      _path: string,
      _key: unknown,
      _payload: unknown,
      work: (tx: unknown) => Promise<{ status: number; body: unknown }>,
    ) => work({ query: async () => ({ rows: [] }) }),
  };
  const fakeRepo = {
    findById: async () => convRow,
    listTurns: async () =>
      new Map([
        [
          convId,
          [
            {
              id: randomUUID(),
              conversation_id: convId,
              turn_number: 1,
              speaker: 'assistant',
              content_text: 'Welcome to the cafe! What can I get for you today?',
              input_modality: null,
              micro_correction: null,
              vietnamese_hint: 'Chào khách',
              suggested_replies: ['An iced latte please.'],
              created_at: now.toISOString(),
            },
            ...insertedTurns.map((t, idx) => ({
              id: randomUUID(),
              conversation_id: convId,
              turn_number: idx + 2,
              speaker: t.speaker,
              content_text: t.content_text,
              input_modality: t.speaker === 'student' ? 'typed' : null,
              micro_correction: null,
              vietnamese_hint: null,
              suggested_replies: [],
              created_at: now.toISOString(),
            })),
          ],
        ],
      ]),
    insertTurn: async (_tx: unknown, turn: { speaker: string; content_text: string }) => {
      insertedTurns.push({ speaker: turn.speaker, content_text: turn.content_text });
    },
    updateTurnCount: async (_tx: unknown, _id: string, count: number) => ({
      ...convRow,
      turn_count: count,
    }),
  };
  const fakePracticeRepo = {
    findEnrollment: async () => ({ id: enrollmentId, student_id: studentId, status: 'active' }),
    findAiConsent: async () => ({ allowed: true }),
  };
  const fakeProviders = {
    isEnabled: () => true,
    refreshConfig: async () => undefined,
    generateStructuredJson: async () => ({
      provider: 'openai_compatible',
      model: 'mock-live-llm',
      data: {
        // LLM wrongly auto-corrected the learner's grammar errors!
        learner_transcript:
          'Yesterday I went to a cafe and I wanted to order an iced latte with oat milk please.',
        assistant_reply: 'Sure thing! What size would you like for your iced latte?',
        vietnamese_hint: 'Nhân viên hỏi cỡ ly.',
        suggested_replies: ['A medium one, please.', 'Large with less ice, please.'],
        micro_correction: {
          has_error: true,
          category: 'grammar',
          natural_version:
            'Yesterday I went to a cafe and I wanted to order an iced latte with oat milk, please.',
          short_tip_vi: 'Dùng quá khứ "went" và "wanted to order".',
        },
      },
    }),
  };

  const service = new AiConversationService(
    fakeDb as never,
    fakeConfig as never,
    fakeClock as never,
    {} as never,
    fakeIdem as never,
    fakeRepo as never,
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

  const rawTyped = 'Yesterday  I go to a cafe and I want order an iced latte with oat milk please.';
  await service.sendTurn(
    actor,
    convId,
    { content_text: rawTyped, input_modality: 'typed' },
    'idem-issue-01',
  );

  const savedStudentTurn = insertedTurns.find((t) => t.speaker === 'student');
  assert.ok(savedStudentTurn, 'student turn should be saved');
  assert.equal(
    savedStudentTurn.content_text,
    'Yesterday I go to a cafe and I want order an iced latte with oat milk please.',
    'typed learner utterance must stay verbatim instead of using LLM-rewritten learner_transcript',
  );
});

test('ISSUE-02: buildSentenceDrills never leaks target English sentence inside vietnamese prompt', () => {
  const drills = buildSentenceDrills({
    enrollmentId: randomUUID(),
    lessonErrors: [
      {
        id: 'err-1',
        lesson_date: '2026-12-14',
        category: 'grammar',
        learner_expression: 'I work here since 2022',
        corrected_expression: 'I have worked here since 2022.',
        explanation:
          'I have worked here since 2022 (Present Perfect cho hành động kéo dài từ quá khứ đến hiện tại)',
      },
    ],
    reviewCards: [
      {
        id: 'card-1',
        source_type: 'lesson_error',
        skill: 'speaking',
        category: 'grammar',
        prompt_front: 'Sửa câu: "I work here since 2022"',
        answer_back:
          'I have worked here since 2022 (Present Perfect cho hành động kéo dài từ quá khứ đến hiện tại)',
        example_sentence: 'I have worked here since 2022.',
      },
      {
        id: 'card-2',
        source_type: 'ai_practice_error',
        skill: 'speaking',
        category: 'grammar',
        prompt_front: 'Chỉnh lại câu nói: "She go to work early"',
        answer_back:
          'She goes to work every morning — Chia động từ thêm -es với chủ ngữ ngôi thứ ba số ít.',
        example_sentence: 'She goes to work every morning.',
      },
      {
        id: 'card-3',
        source_type: 'lesson_error',
        skill: 'speaking',
        category: 'vocabulary',
        prompt_front: 'Sửa câu: "He did a mistake"',
        answer_back: 'He made a serious mistake yesterday.',
        example_sentence: 'He made a serious mistake yesterday.',
      },
    ],
    goals: [],
    cefrLevel: 'B1',
    limit: 6,
  });

  const errItem = drills.find((d) => d.id === 'lesson-error-err-1');
  assert.ok(errItem);
  assert.equal(
    errItem.vietnamese.toLowerCase().includes('i have worked here since 2022'),
    false,
    `lesson error vietnamese leaked English answer: ${errItem.vietnamese}`,
  );
  assert.match(errItem.vietnamese, /Present Perfect/i);

  const card2 = drills.find((d) => d.id === 'review-card-card-2');
  assert.ok(card2);
  assert.equal(
    card2.vietnamese.toLowerCase().includes('she goes to work every morning'),
    false,
    `review card vietnamese leaked English answer: ${card2.vietnamese}`,
  );
  assert.match(card2.vietnamese, /ngôi thứ ba số ít/i);

  const card3 = drills.find((d) => d.id === 'review-card-card-3');
  assert.ok(card3);
  assert.equal(
    card3.vietnamese.toLowerCase().includes('he made a serious mistake yesterday'),
    false,
    `review card with identical English answer_back leaked answer: ${card3.vietnamese}`,
  );
});

test('ISSUE-03: validatePracticeSpeakingFeedbackOutput strips unrequested pronunciation criterion when evaluatePronunciation=false', () => {
  const transcript =
    'I prefer traveling by public train because it is comfortable, punctual, and lets me read during the commute.';
  const tier2Raw = buildFixtureSpeakingAttemptFeedback({
    transcriptText: transcript,
    partKind: 'part2_cue_card',
    inputModality: 'audio_upload',
    evaluatePronunciation: true,
    rubric: IELTS_RUBRIC,
    allSpeakingCriteria: IELTS_SPEAKING_CRITERIA,
    previousScore: null,
    usage: { input_tokens: 50, output_tokens: 100, latency_ms: 10 },
  });

  // Model erroneously included all 4 criteria including pronunciation during text-only grading
  const validated = validatePracticeSpeakingFeedbackOutput({
    transcriptText: transcript,
    partKind: 'part2_cue_card',
    inputModality: 'typed_fallback',
    evaluatePronunciation: false,
    rubric: IELTS_RUBRIC,
    allSpeakingCriteria: IELTS_SPEAKING_CRITERIA,
    previousScore: null,
    raw: tier2Raw,
  });

  assert.equal(validated.ok, true, validated.ok ? '' : validated.reason);
  if (validated.ok) {
    assert.equal(validated.data.pronunciation_evaluated, false);
    assert.equal(validated.data.criterion_scores.length, 3);
    assert.deepEqual(validated.data.criteria_omitted, ['pronunciation']);
    assert.equal(
      validated.data.criterion_scores.some((c) => c.criterion_code === 'pronunciation'),
      false,
    );
  }
});

test('ISSUE-03: validatePracticeWritingFeedbackOutput tolerates quote punctuation/casing drift and drops unverified error quotes while still rejecting fabricated evidence_quote', () => {
  const essay =
    'Public libraries remain vital spaces in digital cities because they provide quiet study rooms and equal access to books. ' +
    'For example, students without high-speed internet at home can complete research projects there after school.';

  const fixture = buildFixtureWritingAttemptFeedback({
    essayText: essay,
    writingTaskType: 'ielts_writing_task2',
    rubric: IELTS_RUBRIC,
    criteria: IELTS_WRITING_CRITERIA,
    previousScore: null,
    usage: { input_tokens: 80, output_tokens: 120, latency_ms: 5 },
  });

  const softQuoted = {
    ...fixture,
    criterion_scores: fixture.criterion_scores.map((c, idx) =>
      idx === 0
        ? {
            ...c,
            // Curly quotes + trailing ellipsis + lowercase start
            evidence_quote: '“public libraries remain vital spaces in digital cities...”',
          }
        : c,
    ),
    errors: [
      {
        category: 'grammar',
        quote: 'students without high-speed internet at home',
        correction: 'students who lack high-speed internet at home',
        explanation: 'Dùng mệnh đề quan hệ trang trọng hơn.',
      },
      {
        category: 'vocabulary',
        // Slightly paraphrased by LLM -> should be dropped instead of failing entire attempt
        quote: 'pupils who do not have fast broadband',
        correction: 'students without high-speed internet',
        explanation: 'Trích dẫn không khớp nguyên văn.',
      },
    ],
  };

  const accepted = validatePracticeWritingFeedbackOutput({
    essayText: essay,
    writingTaskType: 'ielts_writing_task2',
    rubric: IELTS_RUBRIC,
    criteria: IELTS_WRITING_CRITERIA,
    previousScore: null,
    raw: softQuoted,
  });
  assert.equal(accepted.ok, true, accepted.ok ? '' : accepted.reason);
  if (accepted.ok) {
    assert.equal(accepted.data.errors.length, 1);
    assert.equal(
      accepted.data.criterion_scores[0]?.evidence_quote,
      'Public libraries remain vital spaces in digital cities',
    );
  }

  // Fabricated evidence_quote must STILL be rejected!
  const fabricated = {
    ...fixture,
    criterion_scores: fixture.criterion_scores.map((c, idx) =>
      idx === 0 ? { ...c, evidence_quote: 'This sentence never appeared in the essay.' } : c,
    ),
  };
  const rejected = validatePracticeWritingFeedbackOutput({
    essayText: essay,
    writingTaskType: 'ielts_writing_task2',
    rubric: IELTS_RUBRIC,
    criteria: IELTS_WRITING_CRITERIA,
    previousScore: null,
    raw: fabricated,
  });
  assert.equal(rejected.ok, false);
});

test('ISSUE-03: validatePracticePromptOutput tolerates benign writing prompt schema drift (missing chart_notes on Task 2, extra keys, >6 hints)', () => {
  const llmRaw = {
    skill: 'writing',
    topic_title: 'Urban Public Transport',
    difficulty_band: 'CORE',
    writing_task_type: 'ielts_writing_task2',
    prompt_title: 'Investing in Public Transit',
    prompt_text:
      'Some people believe governments should invest more in public transport than in building new roads. To what extent do you agree or disagree?',
    // chart_notes omitted on Task 2!
    checklist_hints: ['Hint 1', 'Hint 2', 'Hint 3', 'Hint 4', 'Hint 5', 'Hint 6', 'Hint 7'],
    target_word_range: { min: 250, max: 320 },
    extra_model_note: 'Should be stripped gracefully',
  };

  const res = validatePracticePromptOutput('writing', 'core', 'ielts_writing_task2', llmRaw, null);
  assert.equal(res.ok, true, res.ok ? '' : res.reason);
  if (res.ok && res.data.skill === 'writing') {
    assert.equal(res.data.chart_notes, null);
    assert.equal(res.data.checklist_hints.length, 6);
    assert.equal(res.data.difficulty_band, 'core');
  }
});

test('ISSUE-03: AiPracticeWorkerService retries session generation once on AI_INVALID_OUTPUT and logs reason', async () => {
  const sessionId = randomUUID();
  const enrollmentId = randomUUID();
  let calls = 0;
  let markedReady = false;
  const warned: string[] = [];

  const fakeDb = {
    transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn({}),
  };
  const fakeClock = { now: () => new Date('2026-12-15T14:00:00.000Z') };
  const fakeRepo = {
    claimQueuedSession: async () => ({
      leaseToken: randomUUID(),
      session: {
        id: sessionId,
        enrollment_id: enrollmentId,
        status: 'queued',
        prompt_payload: {
          _context: {
            schema_version: 1,
            enrollment_id: enrollmentId,
            skill: 'writing',
            mode: 'targeted_weakness',
            difficulty_band: 'core',
            rubric_version: 'ielts-v1',
            rubric_meta: IELTS_RUBRIC,
            rubric_criteria: IELTS_WRITING_CRITERIA,
            writing_task_type: 'ielts_writing_task2',
            course_title: 'IELTS 1-1',
            target_description: 'Band 6.5',
            topic_hint: null,
            focus_goal: null,
            lesson_error: null,
            takeaway: null,
          },
        },
      },
    }),
    findAiConsent: async () => ({ allowed: true }),
    findEnrollment: async () => ({ id: enrollmentId, status: 'active' }),
    findSessionById: async () => ({ id: sessionId, status: 'queued' }),
    markSessionReady: async () => {
      markedReady = true;
    },
    markSessionFailed: async () => {
      throw new Error('Should not mark session failed when retry succeeds');
    },
  };
  const fakeProviders = {
    refreshConfig: async () => undefined,
    workerLeaseSeconds: () => 60,
    consentDefault: () => 'allowed',
    generateStructuredJson: async () => {
      calls += 1;
      if (calls === 1) {
        throw new AiProviderException('AI_INVALID_OUTPUT', 'Writing prompt schema mismatch');
      }
      return {
        provider: 'openai_compatible',
        model: 'mock-live',
        data: {
          skill: 'writing',
          topic_title: 'Urban Transport',
          difficulty_band: 'core',
          writing_task_type: 'ielts_writing_task2',
          prompt_title: 'Public Transit Investment',
          prompt_text:
            'Some cities prioritize trains over highways. Discuss both views and give your opinion.',
          chart_notes: null,
          checklist_hints: ['State clear thesis', 'Give concrete examples'],
          target_word_range: { min: 250, max: 320 },
        },
      };
    },
  };

  const worker = new AiPracticeWorkerService(
    fakeDb as never,
    fakeClock as never,
    fakeRepo as never,
    fakeProviders as never,
  );
  (worker as unknown as { logger: { warn: (msg: string) => void } }).logger = {
    warn: (msg: string) => {
      warned.push(msg);
    },
  };

  await worker.processSession(sessionId);
  assert.equal(calls, 2, 'worker should retry prompt generation once after AI_INVALID_OUTPUT');
  assert.equal(markedReady, true);
  assert.ok(
    warned.some((w) => /AI_INVALID_OUTPUT/.test(w) && /Writing prompt schema mismatch/.test(w)),
    'worker should log structured rejection reason',
  );
});

test('ISSUE-03: AiPracticeService.submitAttempt reuses failed AI_INVALID_OUTPUT slot without burning learner attempt quota', async () => {
  const studentId = randomUUID();
  const enrollmentId = randomUUID();
  const sessionId = randomUUID();
  const failedAttemptId = randomUUID();
  const now = new Date('2026-12-15T14:00:00.000Z');
  let resetCalledWith: { attemptId: string } | null = null;
  let enqueuedId: string | null = null;

  const existingAttempts = [
    {
      id: randomUUID(),
      session_id: sessionId,
      attempt_number: 1,
      status: 'succeeded',
      error_code: null,
      submission_payload: { transcript_text: 'attempt 1', input_modality: 'typed_fallback' },
      transcript_text: 'attempt 1',
      ai_feedback_payload: null,
      rubric_version: 'ielts-v1',
      criteria_evaluated: [],
      criteria_omitted: [],
      overall_band_estimate: 5.5,
      grading_mode: 'ai_partial_rubric',
      provider_name: 'openai_compatible',
      model_name: 'm',
      created_at: now.toISOString(),
      completed_at: now.toISOString(),
    },
    {
      id: randomUUID(),
      session_id: sessionId,
      attempt_number: 2,
      status: 'succeeded',
      error_code: null,
      submission_payload: { transcript_text: 'attempt 2', input_modality: 'typed_fallback' },
      transcript_text: 'attempt 2',
      ai_feedback_payload: null,
      rubric_version: 'ielts-v1',
      criteria_evaluated: [],
      criteria_omitted: [],
      overall_band_estimate: 6.0,
      grading_mode: 'ai_partial_rubric',
      provider_name: 'openai_compatible',
      model_name: 'm',
      created_at: now.toISOString(),
      completed_at: now.toISOString(),
    },
    {
      id: failedAttemptId,
      session_id: sessionId,
      attempt_number: 3,
      status: 'failed',
      error_code: 'AI_INVALID_OUTPUT',
      submission_payload: { transcript_text: 'attempt 3 failed', input_modality: 'typed_fallback' },
      transcript_text: 'attempt 3 failed',
      ai_feedback_payload: null,
      rubric_version: 'ielts-v1',
      criteria_evaluated: null,
      criteria_omitted: null,
      overall_band_estimate: null,
      grading_mode: 'failed',
      provider_name: null,
      model_name: null,
      created_at: now.toISOString(),
      completed_at: now.toISOString(),
    },
  ];

  const sessionRow = {
    id: sessionId,
    enrollment_id: enrollmentId,
    student_id: studentId,
    skill: 'speaking',
    mode: 'targeted_weakness',
    difficulty_band: 'core',
    rubric_version: 'ielts-v1',
    focus_goal_id: null,
    topic_title: 'Daily routine',
    prompt_payload: {
      skill: 'speaking',
      topic_title: 'Daily routine',
      difficulty_band: 'core',
      part_kind: 'ielts_part2',
      prompt_title: 'Describe your morning',
      prompt_text: 'Describe a healthy habit you practice every morning.',
      cue_points: ['What it is', 'Why it helps'],
      follow_up_questions: ['Is it common?', 'How did you start?'],
      prep_seconds: 60,
      speaking_seconds: 120,
      model_outline: ['Intro', 'Body'],
    },
    status: 'in_progress',
    provider_name: 'openai_compatible',
    model_name: 'm',
    error_code: null,
    created_at: now.toISOString(),
    expires_at: new Date(now.getTime() + 3600_000).toISOString(),
    completed_at: null,
  };

  const fakeTx = { query: async () => ({ rows: [] }) };
  const fakeDb = { transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(fakeTx) };
  const fakeClock = { now: () => now };
  const fakeConfig = {
    env: {
      AI_ENABLED: true,
      AI_EXECUTION_MODE: 'live',
      AI_CONSENT_DEFAULT: 'allowed',
      AI_AUDIO_MODE: 'browser_only',
      AI_MAX_INPUT_CHARS: 4000,
    },
  };
  const fakeIdem = {
    execute: async (
      _actor: Actor,
      _path: string,
      _key: unknown,
      _payload: unknown,
      work: (tx: unknown) => Promise<{ status: number; body: unknown }>,
    ) => work(fakeTx),
  };
  const fakeRepo = {
    findSessionById: async () => sessionRow,
    findEnrollment: async () => ({ id: enrollmentId, student_id: studentId, status: 'active' }),
    findAiConsent: async () => ({ allowed: true }),
    listAttemptsForSessions: async () => new Map([[sessionId, existingAttempts]]),
    findRubricMetadata: async () => IELTS_RUBRIC,
    listRubricCriteria: async () => IELTS_SPEAKING_CRITERIA,
    insertAttempt: async () => {
      throw new Error('Should reuse failed AI_INVALID_OUTPUT attempt slot instead of inserting #4');
    },
    resetFailedAttemptForResubmit: async (
      _tx: unknown,
      attemptId: string,
      data: { submission_payload: unknown; transcript_text: string | null; grading_mode: string },
    ) => {
      resetCalledWith = { attemptId };
      const prev = existingAttempts[2];
      assert.ok(prev);
      return {
        ...prev,
        submission_payload: data.submission_payload,
        transcript_text: data.transcript_text,
        grading_mode: data.grading_mode,
        status: 'queued',
        error_code: null,
        completed_at: null,
      };
    },
  };
  const fakeProviders = {
    refreshConfig: async () => undefined,
    isEnabled: () => true,
    consentDefault: () => 'allowed',
  };
  const fakeWorker = {
    enqueueAttempt: (id: string) => {
      enqueuedId = id;
    },
  };

  const service = new AiPracticeService(
    fakeDb as never,
    fakeConfig as never,
    fakeClock as never,
    {} as never,
    fakeIdem as never,
    fakeRepo as never,
    fakeProviders as never,
    fakeWorker as never,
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

  const res = await service.submitAttempt(
    actor,
    sessionId,
    {
      transcript_text: 'I wake up early every day to jog in the park because it boosts my energy.',
      input_modality: 'typed_fallback',
    },
    'idem-reuse-slot',
  );

  assert.equal(res.status, 201);
  assert.deepEqual(resetCalledWith, { attemptId: failedAttemptId });
  assert.equal(enqueuedId, failedAttemptId);
  assert.equal(res.body.attempt.attempt_number, 3);
});
