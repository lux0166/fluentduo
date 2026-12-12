import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  aggregateCriterionScoresClient,
  computeAssessmentOverallSummaryClient,
  computeIeltsOverallBandClient,
  computeWeightedIeltsWritingBandClient,
  DEFAULT_NUMERIC_SCALE_RUBRIC,
  formatCheckpointDelta,
  formatCheckpointScore,
  formatDeltaWithUnit,
  formatScaleSubtitle,
  formatScoreWithUnit,
  hasCompleteCriteriaForAssessment,
  mapGeneralScoreToCefrClient,
  mapIeltsBandToCefrClient,
  validateScoreText,
} from '../src/rubric-catalog';
import type { AssessmentWithRubric, RubricDefinition, RubricMetadata } from '../src/rubric-catalog';

const internal: RubricMetadata = DEFAULT_NUMERIC_SCALE_RUBRIC;
const general: RubricMetadata = {
  version: 'general-comm-v1',
  program: 'general_communication',
  title: 'General Communication v1',
  scale_min: 0,
  scale_max: 100,
  step: 1,
  unit_label: 'điểm',
  aggregation_rule: 'mean_integer',
  review_status: 'pending_specialist_review',
};
const ielts: RubricMetadata = {
  version: 'ielts-academic-v1',
  program: 'ielts_academic',
  title: 'IELTS Academic v1',
  scale_min: 0,
  scale_max: 9,
  step: 0.5,
  unit_label: 'band',
  aggregation_rule: 'mean_half_band',
  review_status: 'pending_specialist_review',
};

test('rubric input validation accepts Vietnamese decimals and rejects out-of-step scores', () => {
  assert.equal(validateScoreText('72,5', internal).value, 72.5);
  assert.equal(
    validateScoreText('101', internal).error,
    'Nhập điểm từ 0 đến 100, tối đa hai chữ số thập phân.',
  );

  assert.equal(validateScoreText('78', general).value, 78);
  assert.ok(validateScoreText('78,5', general).error);

  assert.equal(validateScoreText('6,5', ielts).value, 6.5);
  assert.equal(validateScoreText('9.0', ielts).value, 9);
  assert.ok(validateScoreText('6.3', ielts).error);
  assert.ok(validateScoreText('9.5', ielts).error);
});

test('criterion score aggregation matches rubric aggregation rules', () => {
  assert.equal(aggregateCriterionScoresClient([70, 75, 80, 76], 'mean_integer'), 75);
  assert.equal(aggregateCriterionScoresClient([6, 6.5, 7, 6.5], 'mean_half_band'), 6.5);
  assert.equal(aggregateCriterionScoresClient([6, 6, 6.5, 6.5], 'mean_half_band'), 6.5);
  assert.equal(aggregateCriterionScoresClient([], 'mean_half_band'), null);
});

test('rubric display helpers preserve internal-v1 format and never print /100 for IELTS bands', () => {
  assert.equal(formatScaleSubtitle(internal), 'Thang điểm nội bộ · 0–100');
  assert.equal(formatScoreWithUnit(72.5, internal), '72,5/100');
  assert.equal(formatDeltaWithUnit(12.5, internal), 'Tăng 12,5 điểm');
  assert.equal(formatCheckpointScore(40, internal), '40');
  assert.equal(formatCheckpointDelta(35, internal), '+35 điểm');

  assert.equal(formatScaleSubtitle(ielts), 'IELTS Academic v1 · 0–9 band');
  assert.equal(formatScoreWithUnit(6.5, ielts), 'Band 6,5/9');
  assert.equal(formatDeltaWithUnit(1.5, ielts), 'Tăng 1,5 band');
  assert.equal(formatDeltaWithUnit(-0.5, ielts), 'Giảm 0,5 band');
  assert.equal(formatDeltaWithUnit(0, ielts), 'Không đổi');
  assert.equal(formatCheckpointScore(6.5, ielts), '6,5 band');
  assert.equal(formatCheckpointDelta(1.5, ielts), '+1,5 band');
  assert.equal(formatScoreWithUnit(6.5, ielts).includes('/100'), false);
});

test('completeness check requires full criteria per skill for analytic rubrics', () => {
  const def: RubricDefinition = {
    ...ielts,
    source_reference: 'test',
    active: true,
    criteria: [
      {
        id: 'c1',
        rubric_version: 'ielts-academic-v1',
        skill: 'listening',
        task_code: 'ielts_listening_academic',
        criterion_code: 'c1',
        title: 'L1',
        description: '',
        display_order: 1,
        weight: 1,
      },
      {
        id: 'c2',
        rubric_version: 'ielts-academic-v1',
        skill: 'speaking',
        task_code: 'ielts_speaking_full',
        criterion_code: 'c2',
        title: 'S1',
        description: '',
        display_order: 1,
        weight: 1,
      },
      {
        id: 'c3',
        rubric_version: 'ielts-academic-v1',
        skill: 'reading',
        task_code: 'ielts_reading_academic',
        criterion_code: 'c3',
        title: 'R1',
        description: '',
        display_order: 1,
        weight: 1,
      },
      {
        id: 'c4',
        rubric_version: 'ielts-academic-v1',
        skill: 'writing',
        task_code: 'ielts_writing_task2',
        criterion_code: 'c4',
        title: 'W1',
        description: '',
        display_order: 1,
        weight: 1,
      },
    ],
  };

  const base: AssessmentWithRubric = {
    id: 'a1',
    enrollment_id: 'e1',
    lesson_id: null,
    assessor_id: 't1',
    rubric_version: 'ielts-academic-v1',
    status: 'draft',
    assessed_at: '2026-11-01T00:00:00Z',
    published_at: null,
    supersedes_id: null,
    correction_reason: null,
    comment: '',
    version: 1,
    created_at: '2026-11-01T00:00:00Z',
    scores: [
      { skill: 'listening', score: 6.5, rationale: '' },
      { skill: 'speaking', score: 6.5, rationale: '' },
      { skill: 'reading', score: 6.5, rationale: '' },
      { skill: 'writing', score: 6.5, rationale: '' },
    ],
    criterion_scores: [
      {
        criterion_id: 'c1',
        skill: 'listening',
        task_code: 'ielts_listening_academic',
        criterion_code: 'c1',
        title: 'L1',
        score: 6.5,
        rationale: '',
      },
    ],
  };

  assert.equal(hasCompleteCriteriaForAssessment(base, def), false);
  assert.equal(
    hasCompleteCriteriaForAssessment(
      {
        ...base,
        criterion_scores: [
          {
            criterion_id: 'c1',
            skill: 'listening',
            task_code: 'ielts_listening_academic',
            criterion_code: 'c1',
            title: 'L1',
            score: 6.5,
            rationale: '',
          },
          {
            criterion_id: 'c2',
            skill: 'speaking',
            task_code: 'ielts_speaking_full',
            criterion_code: 'c2',
            title: 'S1',
            score: 6.5,
            rationale: '',
          },
          {
            criterion_id: 'c3',
            skill: 'reading',
            task_code: 'ielts_reading_academic',
            criterion_code: 'c3',
            title: 'R1',
            score: 6.5,
            rationale: '',
          },
          {
            criterion_id: 'c4',
            skill: 'writing',
            task_code: 'ielts_writing_task2',
            criterion_code: 'c4',
            title: 'W1',
            score: 6.5,
            rationale: '',
          },
        ],
      },
      def,
    ),
    true,
  );
});

test('client IELTS Overall Band, CEFR, and Writing Task 1+2 weighted band helpers mirror official rules', () => {
  const four = (l: number, s: number, r: number, w: number) => [
    { skill: 'listening' as const, score: l },
    { skill: 'speaking' as const, score: s },
    { skill: 'reading' as const, score: r },
    { skill: 'writing' as const, score: w },
  ];

  assert.equal(computeIeltsOverallBandClient(four(6.5, 6.0, 6.0, 6.0)), 6.0); // 6.125 -> 6.0
  assert.equal(computeIeltsOverallBandClient(four(6.5, 6.5, 6.0, 6.0)), 6.5); // 6.25 -> 6.5
  assert.equal(computeIeltsOverallBandClient(four(7.0, 6.5, 6.5, 6.5)), 6.5); // 6.625 -> 6.5
  assert.equal(computeIeltsOverallBandClient(four(7.0, 7.0, 6.5, 6.5)), 7.0); // 6.75 -> 7.0
  assert.equal(computeIeltsOverallBandClient([{ skill: 'listening', score: 7 }]), null);

  assert.equal(mapIeltsBandToCefrClient(8.5), 'C2');
  assert.equal(mapIeltsBandToCefrClient(7.0), 'C1');
  assert.equal(mapIeltsBandToCefrClient(6.0), 'B2');
  assert.equal(mapIeltsBandToCefrClient(4.5), 'B1');
  assert.equal(mapIeltsBandToCefrClient(3.0), 'A2');
  assert.equal(mapIeltsBandToCefrClient(2.0), 'A1');
  assert.equal(mapIeltsBandToCefrClient(1.0), 'Pre-A1');
  assert.equal(mapGeneralScoreToCefrClient(82), 'C1');

  assert.equal(computeWeightedIeltsWritingBandClient(6.0, 7.0), 6.5);
  assert.equal(computeWeightedIeltsWritingBandClient(6.5, 7.0), 7.0);
  assert.equal(computeWeightedIeltsWritingBandClient(6.3, 7.0), null);

  assert.deepEqual(computeAssessmentOverallSummaryClient(ielts, four(7.0, 6.5, 7.0, 6.5)), {
    overall_score: 7.0,
    cefr_level: 'C1',
  });
  assert.deepEqual(computeAssessmentOverallSummaryClient(general, four(70, 75, 80, 77)), {
    overall_score: 76,
    cefr_level: 'B2',
  });
  assert.deepEqual(
    computeAssessmentOverallSummaryClient(
      { ...general, scale_min: 0, scale_max: 10 },
      four(8, 8, 8, 8),
    ),
    {
      overall_score: 8,
      cefr_level: 'C1',
    },
  );
});
