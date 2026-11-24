import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { buildSanitizedAiContext } from '../../apps/api/src/modules/ai/domain/context-sanitizer';
import {
  buildFixtureWritingAttemptFeedback,
  buildRecommendationsList,
} from '../../apps/api/src/modules/ai/domain/practice-policy';
import { DeterministicFixtureAdapter } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';

const GENERAL_RUBRIC = {
  version: 'general-comm-v1',
  program: 'general_communication' as const,
  title: 'Giao tiếp thực tế',
  scale_min: 0,
  scale_max: 100,
  step: 1,
  unit_label: 'điểm',
  aggregation_rule: 'mean_integer' as const,
};

const WRITING_CRITERIA = [
  { criterion_code: 'task_response', title: 'Hoàn thành yêu cầu', description: 'Trả lời đủ ý' },
  { criterion_code: 'coherence', title: 'Mạch lạc', description: 'Liên kết rõ ràng' },
  { criterion_code: 'lexical', title: 'Từ vựng', description: 'Dùng từ tự nhiên' },
  { criterion_code: 'grammar', title: 'Ngữ pháp', description: 'Đúng cấu trúc câu' },
];

test('writing feedback skips email salutations/sign-offs, avoids "In addition," on opening sentences, and never cuts leadQuote mid-word', () => {
  const emailEssay =
    'Dear Manager. Today we should schedule weekly standup meetings to coordinate extraordinary international collaboration across departments effectively. Best regards. Minh.';
  const result = buildFixtureWritingAttemptFeedback({
    essayText: emailEssay,
    writingTaskType: 'general_writing',
    rubric: GENERAL_RUBRIC,
    criteria: WRITING_CRITERIA,
    previousScore: null,
    usage: { input_tokens: 50, output_tokens: 80, latency_ms: 1 },
  });

  // 1. Neither salutation nor short sign-off should trigger a short-sentence coherence error
  assert.ok(
    !result.errors.some((err) => /^(Dear Manager|Best regards|Minh)\b/i.test(err.quote)),
    `Unexpected salutation error: ${JSON.stringify(result.errors)}`,
  );

  // 2. Fallback "In addition," should never prepend onto the opening sentence
  assert.ok(
    !result.errors.some(
      (err) => err.correction.startsWith('In addition,') && err.quote.startsWith('Dear Manager'),
    ),
    `Unexpected "In addition," on greeting: ${JSON.stringify(result.errors)}`,
  );

  // 3. Lead quote in strengths should skip greeting and truncate cleanly at word boundary (after "across")
  const strength = result.strengths[0] ?? '';
  assert.ok(
    !strength.includes('"Dear Manager."'),
    `Expected substantive leadQuote, got: ${strength}`,
  );
  assert.ok(
    strength.includes('collaboration across…'),
    `Expected clean word-boundary truncation, got: ${strength}`,
  );
});

test('error-drill recommendations translate error category into Vietnamese', () => {
  const recs = buildRecommendationsList({
    aiEnabled: true,
    practiceAccess: 'full',
    rubricVersion: 'general-comm-v1',
    weakestSkills: [],
    incompleteGoals: [],
    latestError: {
      id: randomUUID(),
      category: 'vocabulary',
      learner_expression: 'make a homework',
    },
    latestTakeaway: null,
  });

  const errorDrill = recs.find((item) => item.mode === 'error_drill');
  assert.ok(errorDrill);
  assert.ok(errorDrill.topic_title.startsWith('Sửa lỗi từ vựng:'));
  assert.ok(!errorDrill.topic_title.includes('vocabulary'));
});

test('assignment suggestion fixture localizes skill names and strips duplicate punctuation', async () => {
  const adapter = new DeterministicFixtureAdapter('fixture-v1');
  const context = buildSanitizedAiContext({
    task_kind: 'assignment_suggestion',
    enrollment_id: randomUUID(),
    mentor_id: randomUUID(),
    rubric: GENERAL_RUBRIC,
    rubric_criteria: WRITING_CRITERIA,
    student_target_description: 'Luyện trình bày mạch lạc trong cuộc họp nhóm.',
    plan_snapshot: {
      plan_id: randomUUID(),
      revision: 1,
      version: 1,
      status: 'published',
      goal: 'Nâng cao khả năng nói trước nhóm.',
      items: [
        {
          item_id: randomUUID(),
          skill: 'speaking',
          objective: 'Trình bày đề xuất trong 60 giây.',
          target_score: 75,
          target_date: null,
          stage_status: 'in_progress',
          goal_requirement: null,
        },
      ],
    },
    goal_evidence_excerpts: [],
    assignment: null,
    submission: null,
    focus_skill: 'speaking',
    teacher_guidance: 'Tập trung ngữ điệu rõ ràng.',
  });

  const payload = await adapter.generate(context);
  assert.equal(payload.task_kind, 'assignment_suggestion');
  assert.ok(payload.title.startsWith('Bài luyện tập Nói:'));
  assert.ok(!payload.instructions.includes('..'));
  assert.ok(!payload.instructions.includes('.;'));
  assert.ok(payload.instructions.includes('60–90 giây'));
});

test('writing feedback on a clean single-sentence essay does not emit an "In addition," correction', () => {
  const result = buildFixtureWritingAttemptFeedback({
    essayText:
      'Consistent deliberate practice builds lasting confidence when learners reflect carefully after every guided conversation.',
    writingTaskType: 'general_writing',
    rubric: GENERAL_RUBRIC,
    criteria: WRITING_CRITERIA,
    previousScore: null,
    usage: { input_tokens: 40, output_tokens: 60, latency_ms: 1 },
  });

  assert.ok(
    !result.errors.some((err) => err.correction.startsWith('In addition,')),
    `Expected no "In addition," correction on a single sentence: ${JSON.stringify(result.errors)}`,
  );
  assert.ok(result.errors.length >= 1);
});

test('writing feedback catches subject-verb mismatches and redundant prepositions before fallback', () => {
  const result = buildFixtureWritingAttemptFeedback({
    essayText:
      'Yesterday I go to office and meet many client. We was discuss about new project schedule.',
    writingTaskType: 'general_writing',
    rubric: GENERAL_RUBRIC,
    criteria: WRITING_CRITERIA,
    previousScore: null,
    usage: { input_tokens: 45, output_tokens: 70, latency_ms: 1 },
  });

  assert.ok(
    !result.errors.some((err) => err.correction.startsWith('In addition,')),
    `Did not expect "In addition," fallback on ungrammatical sentence: ${JSON.stringify(result.errors)}`,
  );
  assert.ok(
    result.errors.some(
      (err) =>
        err.category === 'grammar' &&
        err.quote === 'We was discuss' &&
        err.correction === 'We were discussing',
    ),
    `Expected "We was discuss" -> "We were discussing", got: ${JSON.stringify(result.errors)}`,
  );
  assert.ok(
    result.errors.some(
      (err) =>
        err.category === 'grammar' && err.quote === 'discuss about' && err.correction === 'discuss',
    ),
    `Expected "discuss about" -> "discuss", got: ${JSON.stringify(result.errors)}`,
  );
});

test('writing feedback handles he/she/it were outside subjunctive clauses and return back', () => {
  const indicative = buildFixtureWritingAttemptFeedback({
    essayText:
      'He were late to the kickoff meeting. Please return back to the main office before noon.',
    writingTaskType: 'general_writing',
    rubric: GENERAL_RUBRIC,
    criteria: WRITING_CRITERIA,
    previousScore: null,
    usage: { input_tokens: 40, output_tokens: 60, latency_ms: 1 },
  });
  assert.ok(
    indicative.errors.some(
      (err) => err.category === 'grammar' && err.quote === 'He were' && err.correction === 'He was',
    ),
  );
  assert.ok(
    indicative.errors.some(
      (err) =>
        err.category === 'grammar' && err.quote === 'return back' && err.correction === 'return',
    ),
  );

  const subjunctive = buildFixtureWritingAttemptFeedback({
    essayText: 'If he were available next Monday, we would finalize the roadmap earlier.',
    writingTaskType: 'general_writing',
    rubric: GENERAL_RUBRIC,
    criteria: WRITING_CRITERIA,
    previousScore: null,
    usage: { input_tokens: 35, output_tokens: 55, latency_ms: 1 },
  });
  assert.ok(
    !subjunctive.errors.some((err) => err.correction === 'he was' || err.quote === 'he were'),
    `Did not expect subjunctive clause to be flagged as indicative error: ${JSON.stringify(subjunctive.errors)}`,
  );

  const mixedClause = buildFixtureWritingAttemptFeedback({
    essayText: 'If it rains tomorrow, he were planning to work from home instead of commuting.',
    writingTaskType: 'general_writing',
    rubric: GENERAL_RUBRIC,
    criteria: WRITING_CRITERIA,
    previousScore: null,
    usage: { input_tokens: 40, output_tokens: 60, latency_ms: 1 },
  });
  assert.ok(
    mixedClause.errors.some(
      (err) => err.category === 'grammar' && err.quote === 'he were' && err.correction === 'he was',
    ),
    `Expected main-clause "he were" to be flagged despite earlier "If" clause: ${JSON.stringify(mixedClause.errors)}`,
  );

  const approximateQuantity = buildFixtureWritingAttemptFeedback({
    essayText:
      'We discussed about ten proposals and reviewed about 12 budgets during the planning meeting.',
    writingTaskType: 'general_writing',
    rubric: GENERAL_RUBRIC,
    criteria: WRITING_CRITERIA,
    previousScore: null,
    usage: { input_tokens: 40, output_tokens: 60, latency_ms: 1 },
  });
  assert.ok(
    !approximateQuantity.errors.some(
      (err) => err.category === 'grammar' && /discuss(?:ed|ing|es)? about/i.test(err.quote),
    ),
    `Did not expect approximate quantity "discussed about ten" to be flagged as grammar error: ${JSON.stringify(approximateQuantity.errors)}`,
  );

  const nonQuantityAlphanumeric = buildFixtureWritingAttemptFeedback({
    essayText: 'We discussed about 3D printing during the planning meeting.',
    writingTaskType: 'general_writing',
    rubric: GENERAL_RUBRIC,
    criteria: WRITING_CRITERIA,
    previousScore: null,
    usage: { input_tokens: 35, output_tokens: 55, latency_ms: 1 },
  });
  assert.ok(
    nonQuantityAlphanumeric.errors.some(
      (err) =>
        err.category === 'grammar' &&
        err.quote === 'discussed about' &&
        err.correction === 'discussed',
    ),
    `Expected "discussed about 3D printing" to be flagged: ${JSON.stringify(nonQuantityAlphanumeric.errors)}`,
  );

  const adjectivalBackIssues = buildFixtureWritingAttemptFeedback({
    essayText: 'Please return back issues of the journal to the library after reading.',
    writingTaskType: 'general_writing',
    rubric: GENERAL_RUBRIC,
    criteria: WRITING_CRITERIA,
    previousScore: null,
    usage: { input_tokens: 40, output_tokens: 60, latency_ms: 1 },
  });
  assert.ok(
    !adjectivalBackIssues.errors.some(
      (err) => err.category === 'grammar' && /return back/i.test(err.quote),
    ),
    `Did not expect adjectival "return back issues" to be flagged: ${JSON.stringify(adjectivalBackIssues.errors)}`,
  );

  const redundantBackHome = buildFixtureWritingAttemptFeedback({
    essayText: 'We should return back home before dark.',
    writingTaskType: 'general_writing',
    rubric: GENERAL_RUBRIC,
    criteria: WRITING_CRITERIA,
    previousScore: null,
    usage: { input_tokens: 30, output_tokens: 50, latency_ms: 1 },
  });
  assert.ok(
    redundantBackHome.errors.some(
      (err) =>
        err.category === 'grammar' && err.quote === 'return back' && err.correction === 'return',
    ),
    `Expected redundant "return back home" to be flagged: ${JSON.stringify(redundantBackHome.errors)}`,
  );

  const transitiveReturnBack = buildFixtureWritingAttemptFeedback({
    essayText: 'Please return back the book to the library tomorrow.',
    writingTaskType: 'general_writing',
    rubric: GENERAL_RUBRIC,
    criteria: WRITING_CRITERIA,
    previousScore: null,
    usage: { input_tokens: 35, output_tokens: 55, latency_ms: 1 },
  });
  assert.ok(
    transitiveReturnBack.errors.some(
      (err) =>
        err.category === 'grammar' && err.quote === 'return back' && err.correction === 'return',
    ),
    `Expected transitive "return back the book" to be flagged: ${JSON.stringify(transitiveReturnBack.errors)}`,
  );
});
