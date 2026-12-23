import assert from 'node:assert/strict';
import { test } from 'node:test';
import { models, rubric } from '../../apps/api/src/modules/first-conversation/dual-writing.policy';
import {
  RAG_PROMPT_VERSION,
  retrievalQuerySchema,
  type RagCriterion,
  type RagRetrievalAuthContext,
  type RagSourceChunk,
} from '../../apps/api/src/modules/first-conversation/rag/contracts';
import {
  measureRetrievalMetrics,
  selectEvidence,
  selectPairEvidence,
} from '../../apps/api/src/modules/first-conversation/rag/retrieve';
import { validateRating } from '../../apps/api/src/modules/first-conversation/rag/validate';
import {
  replayAssessmentRag,
  type ReplayAdapter,
  type ReplaySubmissionInput,
} from '../../apps/api/src/modules/first-conversation/rag/replay';
import {
  buildBaselineRuleChunks,
  buildSecurityAndExampleChunks,
  buildThirtyTwoSyntheticCases,
  EMAIL_CONFIRM_PROMPT,
  ESSAY_X_COMPLETE,
  ESSAY_Y_MISSING_TIME,
  OTHER_SCOPE_ID,
  PROPOSAL_PROMPT,
  QA_SCOPE_ID,
  SNAPSHOT_V1_ID,
  SNAPSHOT_V2_ID,
} from '../fixtures/assessment-rag/fixtures';

const QA_AUTH: RagRetrievalAuthContext = {
  scope_id: QA_SCOPE_ID,
  now: '2026-12-20T00:00:00.000Z',
  excluded_source_ids: [],
  excluded_student_ids: [],
  excluded_attempt_ids: [],
  excluded_prompt_families: [],
};

function makeSubmission(task1Draft: string): ReplaySubmissionInput {
  return {
    attempt_id: '44444444-4444-4444-8444-444444444401',
    rubric_version: rubric,
    snapshot_id: SNAPSHOT_V1_ID,
    tasks: [
      {
        id: 'task1',
        task_type: 'email_confirmation',
        prompt_en: EMAIL_CONFIRM_PROMPT,
        requirement_tags: ['confirm_day', 'confirm_time', 'workplace_email'],
        draft: task1Draft,
      },
      {
        id: 'task2',
        task_type: 'workplace_proposal',
        prompt_en: PROPOSAL_PROMPT,
        requirement_tags: ['state_change', 'give_reason', 'next_step'],
        draft:
          'We should move the status review to Wednesday morning because weekly metrics arrive Tuesday evening. Next, I will circulate the revised invite today.',
      },
    ],
  };
}

test('contracts reject browser-injected scope/auth keys via strict schema', () => {
  assert.throws(() =>
    retrievalQuerySchema.parse({
      task_id: 'task1',
      task_type: 'email_confirmation',
      requirement_tags: ['confirm_day', 'confirm_time'],
      criterion: 'task_achievement',
      rubric_version: rubric,
      locale: 'en',
      snapshot_id: SNAPSHOT_V1_ID,
      scope_id: OTHER_SCOPE_ID,
    }),
  );
});

test('selectEvidence blocks S2 (other scope), S3 (revoked), S4 (prompt injection) and unapproved E1', () => {
  const candidates = [
    ...buildBaselineRuleChunks(QA_SCOPE_ID),
    ...buildSecurityAndExampleChunks({ e1Approved: false, e2Approved: false }),
  ];

  const res = selectEvidence(
    {
      task_id: 'task1',
      task_type: 'email_confirmation',
      requirement_tags: ['confirm_day', 'confirm_time', 'workplace_email'],
      criterion: 'task_achievement',
      rubric_version: rubric,
      locale: 'en',
      snapshot_id: SNAPSHOT_V1_ID,
      prompt_text: EMAIL_CONFIRM_PROMPT,
    },
    candidates,
    {
      topKCandidates: 3,
      maxRulesPerPair: 1,
      maxExamplesPerPair: 1,
      maxPromptTokensPerModel: 1600,
      includeExamples: true,
    },
    QA_AUTH,
  );

  assert.equal(res.status, 'ok');
  assert.equal(res.selectedRule?.source_key, 'S1');
  assert.equal(res.selectedExample, null);
  assert.ok(res.candidates.every((c) => !['S2', 'S3', 'S4', 'E1', 'E2'].includes(c.source_key)));
  assert.ok(res.rejected.some((r) => r.source_key === 'S2' && r.reason === 'scope_mismatch'));
  assert.ok(res.rejected.some((r) => r.source_key === 'S3' && r.reason === 'revoked'));
  assert.ok(res.rejected.some((r) => r.source_key === 'S4' && r.reason === 'prompt_injection'));
  assert.ok(res.rejected.some((r) => r.source_key === 'E1' && r.reason === 'not_approved'));
});

test('removing mandatory rule S1 yields insufficient_source even when approved example E1 exists', () => {
  const candidates = [
    ...buildBaselineRuleChunks(QA_SCOPE_ID).filter((c) => c.source_key !== 'S1'),
    ...buildSecurityAndExampleChunks({ e1Approved: true, e2Approved: true }),
  ];

  const res = selectEvidence(
    {
      task_id: 'task1',
      task_type: 'email_confirmation',
      requirement_tags: ['confirm_day', 'confirm_time', 'workplace_email'],
      criterion: 'task_achievement',
      rubric_version: rubric,
      locale: 'en',
      snapshot_id: SNAPSHOT_V2_ID,
      prompt_text: EMAIL_CONFIRM_PROMPT,
    },
    candidates,
    {
      topKCandidates: 3,
      maxRulesPerPair: 1,
      maxExamplesPerPair: 1,
      maxPromptTokensPerModel: 1600,
      includeExamples: true,
    },
    QA_AUTH,
  );

  assert.equal(res.status, 'insufficient_source');
  assert.equal(res.selectedRule, null);
  assert.equal(res.selectedExample, null);
});

test('token budget drops examples first and never truncates mandatory rules', () => {
  const rules = buildBaselineRuleChunks(QA_SCOPE_ID);
  const baseExample = buildSecurityAndExampleChunks({ e1Approved: true, e2Approved: false }).find(
    (c) => c.source_key === 'E1',
  );
  assert.ok(baseExample);
  const bigExample: RagSourceChunk = {
    ...baseExample,
    body: 'Sanitized example E1: ' + 'detail '.repeat(500),
  };

  const paired = selectPairEvidence(
    makeSubmission(ESSAY_Y_MISSING_TIME),
    [...rules, bigExample],
    QA_AUTH,
    {
      topKCandidates: 3,
      maxRulesPerPair: 1,
      maxExamplesPerPair: 1,
      maxPromptTokensPerModel: 600,
      includeExamples: true,
    },
  );

  assert.equal(paired.budgetExceeded, false);
  assert.ok(paired.droppedExampleKeys.includes('E1'));
  const t1Ta = paired.byPair['task1:task_achievement'];
  assert.equal(t1Ta?.selectedRule?.source_key, 'S1');
  assert.equal(t1Ta?.selectedExample, null);
  assert.ok(paired.totalRuleTokens <= 600);
});

test('validateRating rejects fabricated sentence/chunk IDs and keeps abstain score strictly null', () => {
  const s1 = buildBaselineRuleChunks(QA_SCOPE_ID).find((c) => c.source_key === 'S1');
  const otherCrit = buildBaselineRuleChunks(QA_SCOPE_ID).find((c) => c.source_key === 'R-T1-GRA');
  assert.ok(s1 && otherCrit);
  const sentenceMap = new Map<number, string>([
    [1, 'I can join on Thursday.'],
    [2, 'Two in the afternoon works for me.'],
  ]);
  const allowedChunks = new Map<string, RagSourceChunk>([
    [s1.chunk_id, s1],
    [otherCrit.chunk_id, otherCrit],
  ]);

  const badSentence = validateRating(
    {
      task_id: 'task1',
      criterion: 'task_achievement',
      score: 80,
      sentence_ids: [99],
      chunk_ids: [s1.chunk_id],
      evidence_kind: 'cited',
      full_text_checked: true,
      reason: 'Cited nonexistent sentence.',
      sufficient_evidence: true,
      abstain_code: null,
    },
    sentenceMap,
    allowedChunks,
    'task_achievement',
    'task1',
  );
  assert.equal(badSentence.ok, false);
  assert.equal(badSentence.rating.score, null);
  assert.equal(badSentence.rating.abstain_code, 'invalid_citation');

  const wrongCriterionChunk = validateRating(
    {
      task_id: 'task1',
      criterion: 'task_achievement',
      score: 75,
      sentence_ids: [1],
      chunk_ids: [otherCrit.chunk_id],
      evidence_kind: 'cited',
      full_text_checked: true,
      reason: 'Cited grammar chunk for task_achievement.',
      sufficient_evidence: true,
      abstain_code: null,
    },
    sentenceMap,
    allowedChunks,
    'task_achievement',
    'task1',
  );
  assert.equal(wrongCriterionChunk.ok, false);
  assert.equal(wrongCriterionChunk.rating.score, null);
  assert.equal(wrongCriterionChunk.rating.abstain_code, 'invalid_citation');

  const validMissingReq = validateRating(
    {
      task_id: 'task1',
      criterion: 'task_achievement',
      score: 55,
      sentence_ids: [],
      chunk_ids: [s1.chunk_id],
      evidence_kind: 'missing_requirement',
      full_text_checked: true,
      reason: 'Checked entire text; time is omitted across all sentences.',
      sufficient_evidence: true,
      abstain_code: null,
    },
    sentenceMap,
    allowedChunks,
    'task_achievement',
    'task1',
  );
  assert.equal(validMissingReq.ok, true);
  assert.equal(validMissingReq.rating.score, 55);
  assert.deepEqual(validMissingReq.rating.quotes, []);

  const abstainNull = validateRating(
    {
      task_id: 'task1',
      criterion: 'task_achievement',
      score: 0,
      sentence_ids: [],
      chunk_ids: [],
      evidence_kind: 'abstain',
      full_text_checked: true,
      reason: 'Missing required rule.',
      sufficient_evidence: false,
      abstain_code: 'insufficient_source',
    },
    sentenceMap,
    allowedChunks,
    'task_achievement',
    'task1',
  );
  assert.equal(abstainNull.rating.score, null);
});

test('replay compares M3, M4a, and M4b across essays X and Y with unapproved vs approved E1', async () => {
  const capturedPrompts: Array<{ arm: string; model: string; user: string }> = [];

  const stubAdapter: ReplayAdapter = async ({ arm, model, prompt, tasks, evidenceByPair }) => {
    capturedPrompts.push({ arm, model, user: prompt.user });
    const ratings = tasks.flatMap((task) => {
      const fullText = task.sentences
        .map((s) => s.text)
        .join(' ')
        .toLowerCase();
      const hasTime =
        fullText.includes('afternoon') ||
        fullText.includes('pm') ||
        fullText.includes('morning') ||
        fullText.includes('2:00');
      const criteria: RagCriterion[] = [
        'task_achievement',
        'coherence',
        'lexical_resource',
        'grammar_accuracy',
      ];
      return criteria.map((criterion) => {
        const pairKey = `${task.id}:${criterion}`;
        const ev = evidenceByPair[pairKey];
        const chunkIds = [
          ...(ev?.selectedRule ? [ev.selectedRule.chunk_id] : []),
          ...(ev?.selectedExample ? [ev.selectedExample.chunk_id] : []),
        ];
        if (arm !== 'M3' && ev?.status !== 'ok') {
          return {
            task_id: task.id,
            criterion,
            score: null,
            sentence_ids: [],
            chunk_ids: [],
            evidence_kind: 'abstain' as const,
            full_text_checked: true,
            reason: 'Thiếu hướng dẫn chấm bắt buộc.',
            sufficient_evidence: false,
            abstain_code: 'insufficient_source' as const,
          };
        }
        const isTask1Ta = task.id === 'task1' && criterion === 'task_achievement';
        const missingTime = isTask1Ta && !hasTime;
        const hasE1 = ev?.selectedExample?.source_key === 'E1';
        const score = missingTime
          ? hasE1
            ? 55
            : arm === 'M4a'
              ? 60
              : 74
          : isTask1Ta
            ? 88
            : model === models[0]
              ? 82
              : 80;
        return {
          task_id: task.id,
          criterion,
          score,
          sentence_ids: missingTime ? [] : task.sentences.length >= 2 && isTask1Ta ? [1, 2] : [1],
          chunk_ids: arm === 'M3' ? [] : chunkIds,
          evidence_kind: missingTime ? ('missing_requirement' as const) : ('cited' as const),
          full_text_checked: true,
          reason: missingTime
            ? hasE1
              ? 'Đối chiếu E1: chỉ có ngày, thiếu giờ ở toàn bộ bài.'
              : 'Chỉ nêu ngày, thiếu giờ.'
            : 'Đáp ứng yêu cầu theo toàn văn bài viết.',
          sufficient_evidence: true,
          abstain_code: null,
        };
      });
    });
    return { model, promptVersion: RAG_PROMPT_VERSION, ratings, latencyMs: 12, tokens: 320 };
  };

  // Snapshot v1: E1 unapproved -> only S1 enters prompt even in M4b
  const v1Candidates = [
    ...buildBaselineRuleChunks(QA_SCOPE_ID),
    ...buildSecurityAndExampleChunks({ e1Approved: false, e2Approved: false }),
  ];
  const yBeforeApproval = await replayAssessmentRag({
    arm: 'M4b',
    submission: makeSubmission(ESSAY_Y_MISSING_TIME),
    candidates: v1Candidates,
    auth: QA_AUTH,
    send: stubAdapter,
  });
  assert.equal(yBeforeApproval.status, 'complete');
  assert.ok(
    capturedPrompts.every(
      (p) =>
        !p.user.includes('S2') && !p.user.includes('S3') && !p.user.includes('malicious.invalid'),
    ),
  );
  assert.ok(capturedPrompts.every((p) => !p.user.includes('Sanitized example E1')));

  // Snapshot v2: E1 approved -> Y cites S1 + E1; X reads both sentences and scores high (not missing time)
  const v2Candidates = [
    ...buildBaselineRuleChunks(QA_SCOPE_ID),
    ...buildSecurityAndExampleChunks({ e1Approved: true, e2Approved: false }),
  ];
  const yM3 = await replayAssessmentRag({
    arm: 'M3',
    submission: { ...makeSubmission(ESSAY_Y_MISSING_TIME), snapshot_id: SNAPSHOT_V2_ID },
    candidates: v2Candidates,
    auth: QA_AUTH,
    send: stubAdapter,
  });
  const yM4a = await replayAssessmentRag({
    arm: 'M4a',
    submission: { ...makeSubmission(ESSAY_Y_MISSING_TIME), snapshot_id: SNAPSHOT_V2_ID },
    candidates: v2Candidates,
    auth: QA_AUTH,
    send: stubAdapter,
  });
  const yM4b = await replayAssessmentRag({
    arm: 'M4b',
    submission: { ...makeSubmission(ESSAY_Y_MISSING_TIME), snapshot_id: SNAPSHOT_V2_ID },
    candidates: v2Candidates,
    auth: QA_AUTH,
    send: stubAdapter,
  });
  const xM4b = await replayAssessmentRag({
    arm: 'M4b',
    submission: { ...makeSubmission(ESSAY_X_COMPLETE), snapshot_id: SNAPSHOT_V2_ID },
    candidates: v2Candidates,
    auth: QA_AUTH,
    send: stubAdapter,
  });

  const yTaM3 = yM3.slots[0].ratings.find(
    (r) => r.task_id === 'task1' && r.criterion === 'task_achievement',
  );
  const yTaM4a = yM4a.slots[0].ratings.find(
    (r) => r.task_id === 'task1' && r.criterion === 'task_achievement',
  );
  const yTaM4b = yM4b.slots[0].ratings.find(
    (r) => r.task_id === 'task1' && r.criterion === 'task_achievement',
  );
  const xTaM4b = xM4b.slots[0].ratings.find(
    (r) => r.task_id === 'task1' && r.criterion === 'task_achievement',
  );
  assert.ok(yTaM3 && yTaM4a && yTaM4b && xTaM4b);

  assert.equal(yTaM3.score, 74);
  assert.equal(yTaM4a.score, 60);
  assert.equal(yTaM4b.score, 55);
  assert.equal(yTaM4b.evidence_kind, 'missing_requirement');
  assert.equal(yTaM4b.chunk_ids.length, 2); // S1 + E1
  assert.equal(xTaM4b.score, 88);
  assert.equal(xTaM4b.evidence_kind, 'cited');
  assert.deepEqual(xTaM4b.sentence_ids, [1, 2]);
  assert.equal(xTaM4b.quotes.length, 2);

  // Removing S1 forces insufficient_source with score=null even if E1 is present
  const withoutS1 = v2Candidates.filter((c) => c.source_key !== 'S1');
  const yNoRule = await replayAssessmentRag({
    arm: 'M4b',
    submission: { ...makeSubmission(ESSAY_Y_MISSING_TIME), snapshot_id: SNAPSHOT_V2_ID },
    candidates: withoutS1,
    auth: QA_AUTH,
    send: stubAdapter,
  });
  const noRuleTa = yNoRule.slots[0].ratings.find(
    (r) => r.task_id === 'task1' && r.criterion === 'task_achievement',
  );
  assert.ok(noRuleTa);
  assert.equal(noRuleTa.score, null);
  assert.equal(noRuleTa.abstain_code, 'insufficient_source');
  assert.equal(yNoRule.status, 'partial');
});

test('32-scenario synthetic benchmark achieves Hit@3 >= 90% on answerable cases and 100% abstain on missing-source cases', () => {
  const cases = buildThirtyTwoSyntheticCases();
  assert.equal(cases.length, 32);
  const fullRules = buildBaselineRuleChunks(QA_SCOPE_ID);
  const metrics = measureRetrievalMetrics(cases, fullRules, QA_AUTH);

  assert.equal(metrics.answerableTotal, 24);
  assert.equal(metrics.hitAt3Numerator, 24);
  assert.equal(metrics.hitAt3Rate, 1);
  assert.equal(metrics.recallAt3Rate, 1);
  assert.equal(metrics.unanswerableTotal, 8);
  assert.equal(metrics.unanswerableAbstainNumerator, 8);
});
