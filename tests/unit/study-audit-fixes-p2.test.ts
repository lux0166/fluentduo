import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import {
  buildConversationDebriefMessages,
  buildConversationOpeningMessages,
  buildConversationTurnMessages,
  buildFixtureConversationDebrief,
  buildVietnameseRescueTurn,
  resolvePersonaAndScenario,
} from '../../apps/api/src/modules/ai/domain/conversation-policy';
import {
  buildSelectionTranslateAiPrompt,
  lookupCuratedDictionary,
  validateAiDictionaryPayload,
  validateAiSelectionTranslationPayload,
} from '../../apps/api/src/modules/ai/domain/dictionary-policy';
import { AiConversationService } from '../../apps/api/src/modules/ai/application/ai-conversation.service';
import { AiPracticeService } from '../../apps/api/src/modules/ai/application/ai-practice.service';
import { AiPracticeRepository } from '../../apps/api/src/modules/ai/infrastructure/ai-practice.repository';
import { computeWeakestSkills } from '../../apps/api/src/modules/ai/domain/practice-policy';
import { buildFixtureCoachOutput } from '../../apps/api/src/modules/ai/domain/coach-policy';

test('ISSUE-07: buildConversationOpeningMessages & TurnMessages put authoritative English roleplay persona in trusted system prompt', () => {
  const opening = buildConversationOpeningMessages({
    personaName: 'Mia · Bạn đồng hành giao tiếp',
    scenarioKind: 'daily_life',
    difficulty: 'core',
    topicTitle:
      'Trò chuyện tình huống đời sống hằng ngày: Ordering coffee and adjusting a drink order at a café',
    targetPhrases: ['oat milk', 'iced latte'],
    cefrSpeed: 'B1',
    roleDescription:
      'Bạn là khách gọi đồ uống tại quán cà phê, hỏi thành phần sữa ít đường và nhờ đổi ly khi nhận nhầm món.',
  });

  assert.match(
    opening.system,
    /barista/i,
    'Opening system prompt must explicitly assign barista role',
  );
  assert.doesNotMatch(
    opening.system,
    /1-on-1 English tutor/i,
    'Roleplay system prompt must not contradict the character by saying you are a tutor',
  );

  const turn = buildConversationTurnMessages({
    personaName: 'Mia · Bạn đồng hành giao tiếp',
    scenarioKind: 'daily_life',
    difficulty: 'core',
    topicTitle: 'Ordering coffee and adjusting a drink order at a café',
    targetPhrases: ['oat milk', 'iced latte'],
    cefrSpeed: 'B1',
    roleDescription:
      'Bạn là khách gọi đồ uống tại quán cà phê, hỏi thành phần sữa ít đường và nhờ đổi ly khi nhận nhầm món.',
    history: [
      {
        speaker: 'assistant',
        content_text: 'Hi! Welcome to our cafe. What can I get started for you?',
      },
    ],
    learnerInputText: 'I want an iced latte with oat milk please.',
    hasAudioInput: false,
  });

  assert.match(turn.system, /barista/i, 'Turn system prompt must keep barista roleplay directive');
});

test('ISSUE-08: Debrief and shareWithTeacher exclude Vietnamese rescue turns from scoring, errors, and synced flashcards', async () => {
  const turns = [
    {
      speaker: 'assistant' as const,
      content_text: 'Welcome! What drink would you like to order today?',
      micro_correction: null,
    },
    {
      speaker: 'student' as const,
      content_text: 'I want order an iced latte please.',
      micro_correction: {
        has_error: true,
        category: 'grammar' as const,
        natural_version: 'I would like to order an iced latte, please.',
        short_tip_vi: 'Dùng "want to order" hoặc lịch sự hơn là "would like to order".',
      },
    },
    {
      speaker: 'assistant' as const,
      content_text: 'Sure, what milk would you prefer?',
      micro_correction: null,
    },
    {
      speaker: 'student' as const,
      content_text: 'dịch giúp',
      micro_correction: null,
    },
    {
      speaker: 'assistant' as const,
      content_text: 'No problem! I asked what kind of milk you would like.',
      micro_correction: null,
    },
  ];

  const prompt = buildConversationDebriefMessages({
    topicTitle: 'Ordering coffee at a cafe',
    rubricScaleMax: 9,
    rubricUnitLabel: 'band',
    turns,
  });
  assert.doesNotMatch(
    prompt.user,
    /dịch giúp/i,
    'Rescue turn must be excluded from debrief prompt sent to LLM',
  );

  // Even if LLM mistakenly still emits a debrief error about "dịch giúp", finishConversation & shareWithTeacher strip it
  const studentId = randomUUID();
  const enrollmentId = randomUUID();
  const convId = randomUUID();
  const now = new Date('2026-12-15T14:30:00.000Z');
  let syncedCards: Array<{ prompt_front: string }> = [];

  const convRow = {
    id: convId,
    enrollment_id: enrollmentId,
    student_id: studentId,
    scenario_kind: 'daily_life',
    difficulty_band: 'core',
    persona_name: 'Mia · Bạn đồng hành giao tiếp',
    topic_title: 'Ordering coffee at a cafe',
    target_phrases: ['oat milk'],
    cefr_speed: 'B1',
    role_description: 'Bạn là khách gọi đồ uống tại quán cà phê.',
    status: 'active',
    turn_count: 5,
    summary_payload: null,
    shared_with_teacher_at: null,
    created_at: now.toISOString(),
    completed_at: null,
  };
  const turnRows = turns.map((t, idx) => ({
    id: randomUUID(),
    conversation_id: convId,
    turn_number: idx + 1,
    speaker: t.speaker,
    content_text: t.content_text,
    input_modality: t.speaker === 'student' ? 'typed' : null,
    micro_correction: t.micro_correction,
    vietnamese_hint: null,
    suggested_replies: [],
    created_at: now.toISOString(),
  }));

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
    findLatestAssessmentContext: async () => ({ rubric_version: 'ielts-v1' }),
    findPublishedPlanSummary: async () => null,
    findRubricMetadata: async () => ({ scale_max: 9, unit_label: 'band' }),
    batchUpsertReviewCards: async (_tx: unknown, cards: Array<{ prompt_front: string }>) => {
      syncedCards = cards;
    },
  };
  const fakeProviders = {
    isEnabled: () => true,
    refreshConfig: async () => undefined,
    generateStructuredJson: async () => ({
      provider: 'openai_compatible',
      model: 'mock',
      data: {
        estimated_score: 5.5,
        cefr_level: 'B1',
        overall_comment_vi: 'Tốt.',
        strengths: ['Giao tiếp rõ ý.'],
        errors: [
          {
            category: 'grammar',
            learner_expression: 'I want order an iced latte please.',
            corrected_expression: 'I would like to order an iced latte, please.',
            explanation: 'Dùng cấu trúc lịch sự.',
          },
          {
            category: 'vocabulary',
            learner_expression: 'dịch giúp',
            corrected_expression: 'Could you please translate that for me?',
            explanation: 'Câu này là tiếng Việt.',
          },
        ],
        takeaways: ['would like to order'],
        next_focus_vi: 'Luyện thêm mẫu gọi món.',
      },
    }),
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

  const res = await svc.finishConversation(actor, convId, 'idem-finish-rescue-filter');
  assert.equal(res.status, 200);
  const errors = res.body.summary_payload?.errors ?? [];
  assert.equal(errors.length, 1);
  assert.equal(
    errors.some((e) => /dịch giúp/i.test(e.learner_expression)),
    false,
    'Debrief must strip rescue keyword errors',
  );
  assert.equal(syncedCards.length, 1);
  assert.doesNotMatch(syncedCards[0]?.prompt_front ?? '', /dịch giúp/i);
});

test('ISSUE-09: target_phrases and buildVietnameseRescueTurn strip Vietnamese notes and stay on-topic for cafe roleplay', () => {
  const persona = resolvePersonaAndScenario({
    scenarioKind: 'daily_life',
    difficulty: 'core',
    topicHint: 'Ordering coffee and adjusting a drink order at a café',
    snapshot: {
      enrollment_id: randomUUID(),
      as_of: '2026-12-15T00:00:00.000Z',
      at_risk_fsrs_topics: [
        {
          skill: 'speaking',
          category: 'grammar',
          risk_bucket: 'at_risk',
          label: 'I have worked here since 2022 (Present Perfect cho hành động kéo dài từ quá khứ)',
        },
      ],
      recurring_errors: [],
      weak_criteria: [],
    } as never,
  });

  assert.equal(
    persona.targetPhrases.some((p) => /Present Perfect|hành động|worked here since/i.test(p)),
    false,
    `targetPhrases leaked long Vietnamese review note: ${JSON.stringify(persona.targetPhrases)}`,
  );

  const rescue = buildVietnameseRescueTurn({
    learnerText: 'dịch giúp',
    lastAssistantText: 'Welcome to our café! What size and milk would you like for your drink?',
    topicTitle: 'Ordering coffee and adjusting a drink order at a café',
    roleDescription:
      'Bạn là khách gọi đồ uống tại quán cà phê, hỏi thành phần sữa ít đường và nhờ đổi ly khi nhận nhầm món.',
    targetPhrases: ['I have worked here since 2022 (Present Perfect cho hành động kéo dài...)'],
    cefrSpeed: 'B1',
  });

  assert.doesNotMatch(rescue.assistant_reply, /Present Perfect|hành động|worked here/i);
  assert.doesNotMatch(rescue.vietnamese_hint, /Present Perfect|hành động|worked here/i);
  assert.ok(
    rescue.suggested_replies.some((r) => /latte|coffee|milk|sugar|order|drink/i.test(r)),
    `Cafe rescue replies should stay on cafe scenario, got: ${JSON.stringify(rescue.suggested_replies)}`,
  );
});

test('ISSUE-10: validateAiDictionaryPayload strips IPA tokens and duplicates from word_family', () => {
  const checked = validateAiDictionaryPayload(
    {
      ipa: '/ˈsəʊ.ʃəl/',
      ipa_us: '/ˈsoʊ.ʃəl/',
      ipa_uk: '/ˈsəʊ.ʃəl/',
      pos: 'adjective',
      primary_meaning_vi: 'thuộc về xã hội',
      meanings: [
        {
          pos: 'adjective',
          definition_vi: 'Liên quan đến xã hội hoặc cộng đồng.',
          example_en: 'Social connections improve mental well-being.',
          example_vi: 'Các kết nối xã hội giúp cải thiện sức khỏe tinh thần.',
        },
      ],
      collocations: [{ phrase: 'social media', meaning_vi: 'mạng xã hội' }],
      word_family: [
        "/'səʊʃəl/",
        "/'səʊʃəti/",
        'Social',
        'society',
        'socialize',
        'socially',
        'SOCIETY',
      ],
      vietnamese_pitfall: null,
    },
    'Social',
    'social',
  );

  assert.equal(checked.ok, true);
  if (checked.ok) {
    assert.deepEqual(checked.data.word_family, ['society', 'socialize', 'socially']);
  }
});

test('ISSUE-11: Selection translation prompt restricts translation strictly to Selected English excerpt and drops out-of-excerpt key_phrases', () => {
  const excerpt = 'Sustainable public transit networks directly affect';
  const context =
    'Sustainable public transit networks directly affect how resilient coastal cities remain during severe seasonal storms.';

  const prompt = buildSelectionTranslateAiPrompt(excerpt, context);
  assert.match(
    prompt.system,
    /ONLY.*Selected English excerpt|strictly.*Selected English excerpt/i,
    'System prompt must restrict translation to the selected excerpt only',
  );

  const validated = validateAiSelectionTranslationPayload(
    {
      translated_vi: 'Mạng lưới giao thông công cộng bền vững tác động trực tiếp đến',
      key_phrases: [
        { phrase: 'public transit networks', meaning_vi: 'mạng lưới giao thông công cộng' },
        { phrase: 'directly affect', meaning_vi: 'tác động trực tiếp' },
        { phrase: 'severe seasonal storms', meaning_vi: 'bão theo mùa nghiêm trọng' },
      ],
      grammar_note_vi: null,
    },
    excerpt,
  );
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(
      validated.data.key_phrases.some((k) => /storms/i.test(k.phrase)),
      false,
      'Key phrases outside selected excerpt must be filtered out',
    );
    assert.equal(validated.data.key_phrases.length, 2);
  }
});

test('ISSUE-12: Curated dictionary resolves A1/B2 words & inflections (could, communities, residents, measurable, significantly) and caches live AI lookups', async () => {
  for (const word of [
    'Could',
    'would',
    'should',
    'communities',
    'residents',
    'measurable',
    'significantly',
  ]) {
    const hit = lookupCuratedDictionary(word);
    assert.ok(hit, `Expected curated lexicon hit for "${word}"`);
    assert.equal(hit.source, 'lexicon');
  }

  // Test bounded in-memory live AI dictionary cache
  let aiCalls = 0;
  const fakeProviders = {
    isEnabled: () => true,
    refreshConfig: async () => undefined,
    generateStructuredJson: async () => {
      aiCalls += 1;
      return {
        provider: 'openai_compatible',
        model: 'fast',
        data: {
          word: 'serendipity',
          normalized: 'serendipity',
          ipa: '/ˌser.ənˈdɪp.ə.ti/',
          audio_hint: { us: '/ˌser.ənˈdɪp.ə.ti/', uk: '/ˌser.ənˈdɪp.ə.ti/' },
          pos: 'noun',
          primary_meaning_vi: 'sự tình cờ may mắn',
          meanings: [
            {
              pos: 'noun',
              definition_vi: 'Sự tìm thấy điều tốt đẹp một cách tình cờ.',
              example_en: 'Finding that bookshop was pure serendipity.',
              example_vi: 'Tìm thấy hiệu sách đó đúng là sự tình cờ may mắn.',
            },
          ],
          collocations: [],
          word_family: ['serendipitous'],
          vietnamese_pitfall: null,
          confusable_pair: null,
          source: 'ai_live',
        },
      };
    },
  };
  const svc = new AiPracticeService(
    {} as never,
    {
      env: {
        AI_ENABLED: true,
        AI_EXECUTION_MODE: 'live',
        AI_CONSENT_DEFAULT: 'allowed',
        AI_AUDIO_MODE: 'browser_only',
        AI_MAX_INPUT_CHARS: 4000,
      },
    } as never,
    { now: () => new Date('2026-12-15T14:00:00.000Z') } as never,
    {} as never,
    {} as never,
    {} as never,
    fakeProviders as never,
    {} as never,
  );
  const actor: Actor = {
    id: randomUUID(),
    email: 'learner@test.invalid',
    display_name: 'Test Learner',
    must_change_password: false,
    csrf_token_hash: 'hash',
    roles: ['student'],
    permissions: [],
    session_id: randomUUID(),
  };

  const first = await svc.lookupDictionary(actor, { word: 'serendipity' });
  const second = await svc.lookupDictionary(actor, { word: 'Serendipity' });
  assert.equal(first.source, 'ai_live');
  assert.equal(second.source, 'ai_live');
  assert.equal(aiCalls, 1, 'Second lookup of same word should hit in-memory AI dictionary cache');
});

test('ISSUE-13: AiPracticeRepository activity queries include ai_phrase_practice_progress and ai_video_shadowing_progress', async () => {
  const executedSqls: string[] = [];
  const fakeSql = {
    query: async (sql: string) => {
      executedSqls.push(sql);
      return { rows: [], rowCount: 0 };
    },
  };
  const repo = new AiPracticeRepository();
  const enrollmentId = randomUUID();
  const studentId = randomUUID();

  await repo.listEnrollmentActiveDateKeys(fakeSql as never, enrollmentId, studentId);
  await repo.listEnrollmentActivityInstants(
    fakeSql as never,
    enrollmentId,
    studentId,
    '2026-12-01T00:00:00.000Z',
  );
  await repo.listEnrollmentDailyActivityCounts(
    fakeSql as never,
    enrollmentId,
    studentId,
    '2026-04-01T00:00:00.000Z',
    '2026-12-16T00:00:00.000Z',
  );
  await repo.listEnrollmentStudyActivities(fakeSql as never, {
    enrollmentId,
    studentId,
    fromIso: '2026-12-15T00:00:00.000Z',
    toExclusiveIso: '2026-12-16T00:00:00.000Z',
    includeMilestones: false,
    limit: 20,
  });

  for (let i = 0; i < 4; i += 1) {
    const sql = executedSqls[i] ?? '';
    assert.match(
      sql,
      /ai_phrase_practice_progress/i,
      `Query #${i} must include ai_phrase_practice_progress`,
    );
    assert.match(
      sql,
      /ai_video_shadowing_progress/i,
      `Query #${i} must include ai_video_shadowing_progress`,
    );
  }
});

test('ISSUE-06 (Backend): Learner-facing API rationale, coach answers, and debrief never expose raw FSRS jargon', () => {
  const weakest = computeWeakestSkills({
    enrollmentStatus: 'active',
    onboardingStatus: 'ready',
    latestAssessmentScores: [],
    incompletePlanSkills: [],
    lessonErrorCountBySkill: {},
    atRiskFsrsCountBySkill: { writing: 3 },
  });
  for (const item of weakest) {
    assert.doesNotMatch(
      item.rationale,
      /\bFSRS\b/i,
      `Weakest skill rationale leaked FSRS: ${item.rationale}`,
    );
  }

  const coachAnswer = buildFixtureCoachOutput({
    enrollmentId: randomUUID(),
    routeContext: 'review',
    question: 'Hôm nay ôn thẻ gì?',
    dailyUsed: 1,
    dailyLimit: 5,
    dueReviewCount: 5,
    activeCardCount: 12,
    completedGoals: 1,
    totalGoals: 4,
    weakestSkill: { skill: 'writing', averageScore: 4, scaleMax: 9, unitLabel: 'band' },
    topRecommendation: {
      skill: 'writing',
      topicTitle: 'Ôn thẻ đến hạn',
      rationale: 'Có 5 thẻ đến hạn.',
    },
    dailyPlanSteps: [],
  });
  const coachJson = JSON.stringify(coachAnswer);
  assert.doesNotMatch(coachJson, /\bFSRS\b/i, `Coach fallback leaked FSRS: ${coachJson}`);

  const debrief = buildFixtureConversationDebrief({
    rubricScaleMax: 9,
    rubricUnitLabel: 'band',
    targetPhrases: ['in my opinion'],
    turns: [
      {
        speaker: 'student',
        content_text: 'I am agree.',
        micro_correction: {
          has_error: true,
          category: 'grammar',
          natural_version: 'I agree.',
          short_tip_vi: 'Bỏ am.',
        },
      },
    ],
  });
  assert.doesNotMatch(
    debrief.next_focus_vi,
    /\bFSRS\b/i,
    `Debrief leaked FSRS: ${debrief.next_focus_vi}`,
  );
});
