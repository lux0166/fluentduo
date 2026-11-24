import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { compareMeasurements } from '../../apps/api/src/modules/learning/domain/learning-policy';
import {
  aggregateCriterionScores,
  assertRubricScore,
  computeAssessmentOverallSummary,
  computeIeltsOverallBand,
  computeSkillDelta,
  computeWeightedIeltsWritingBand,
  evaluateGoalEvidenceReadiness,
  isValidRubricScore,
  mapGeneralScoreToCefr,
  mapIeltsBandToCefr,
  prepareAssessmentScores,
} from '../../apps/api/src/modules/learning/domain/rubrics';
import type {
  RubricCriterion,
  RubricMetadata,
} from '../../apps/api/src/modules/learning/domain/rubrics';
import { AppError } from '../../apps/api/src/shared/errors/app-error';

const internalRubric: RubricMetadata = {
  version: 'internal-v1',
  program: 'legacy_internal',
  title: 'Internal holistic rubric v1',
  scale_min: 0,
  scale_max: 100,
  step: 0.01,
  unit_label: 'điểm',
  aggregation_rule: 'direct_skill',
  review_status: 'legacy',
};

const generalRubric: RubricMetadata = {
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

const ieltsRubric: RubricMetadata = {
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

const criterion = (
  id: string,
  skill: RubricCriterion['skill'],
  task_code: string,
  order: number,
): RubricCriterion => ({
  id,
  rubric_version: 'ielts-academic-v1',
  skill,
  task_code,
  criterion_code: `${task_code}_${order}`,
  title: `Criterion ${order}`,
  description: '',
  display_order: order,
  weight: 0.25,
});

const ieltsCriteria: RubricCriterion[] = [
  criterion('l1', 'listening', 'ielts_listening_academic', 1),
  criterion('l2', 'listening', 'ielts_listening_academic', 2),
  criterion('l3', 'listening', 'ielts_listening_academic', 3),
  criterion('l4', 'listening', 'ielts_listening_academic', 4),
  criterion('s1', 'speaking', 'ielts_speaking_full', 1),
  criterion('s2', 'speaking', 'ielts_speaking_full', 2),
  criterion('s3', 'speaking', 'ielts_speaking_full', 3),
  criterion('s4', 'speaking', 'ielts_speaking_full', 4),
  criterion('r1', 'reading', 'ielts_reading_academic', 1),
  criterion('r2', 'reading', 'ielts_reading_academic', 2),
  criterion('r3', 'reading', 'ielts_reading_academic', 3),
  criterion('r4', 'reading', 'ielts_reading_academic', 4),
  criterion('w1_1', 'writing', 'ielts_writing_task1', 1),
  criterion('w1_2', 'writing', 'ielts_writing_task1', 2),
  criterion('w1_3', 'writing', 'ielts_writing_task1', 3),
  criterion('w1_4', 'writing', 'ielts_writing_task1', 4),
  criterion('w2_1', 'writing', 'ielts_writing_task2', 1),
  criterion('w2_2', 'writing', 'ielts_writing_task2', 2),
  criterion('w2_3', 'writing', 'ielts_writing_task2', 3),
  criterion('w2_4', 'writing', 'ielts_writing_task2', 4),
];

const hasCode = (code: string) => (error: unknown) =>
  error instanceof AppError && error.code === code;

test('rubric scale validation enforces min/max bounds and hundredths step multiples', () => {
  assert.equal(isValidRubricScore(0, internalRubric), true);
  assert.equal(isValidRubricScore(75.25, internalRubric), true);
  assert.equal(isValidRubricScore(100, internalRubric), true);
  assert.equal(isValidRubricScore(100.01, internalRubric), false);
  assert.equal(isValidRubricScore(12.345, internalRubric), false);

  assert.equal(isValidRubricScore(0, generalRubric), true);
  assert.equal(isValidRubricScore(84, generalRubric), true);
  assert.equal(isValidRubricScore(84.5, generalRubric), false);
  assert.equal(isValidRubricScore(-1, generalRubric), false);

  assert.equal(isValidRubricScore(0, ieltsRubric), true);
  assert.equal(isValidRubricScore(6.5, ieltsRubric), true);
  assert.equal(isValidRubricScore(9, ieltsRubric), true);
  assert.equal(isValidRubricScore(6.3, ieltsRubric), false);
  assert.equal(isValidRubricScore(9.5, ieltsRubric), false);
  assert.equal(isValidRubricScore(Number.NaN, ieltsRubric), false);

  assert.throws(() => assertRubricScore(6.25, ieltsRubric), hasCode('INVALID_RUBRIC_SCORE'));
});

test('criterion aggregation computes mean_integer and IELTS mean_half_band accurately', () => {
  assert.equal(
    aggregateCriterionScores(
      [{ score: 70 }, { score: 75 }, { score: 80 }, { score: 76 }],
      'mean_integer',
    ),
    75,
  );
  assert.equal(
    aggregateCriterionScores(
      [{ score: 70 }, { score: 75 }, { score: 80 }, { score: 77 }],
      'mean_integer',
    ),
    76,
  );
  assert.equal(
    aggregateCriterionScores(
      [{ score: 6 }, { score: 6.5 }, { score: 7 }, { score: 6.5 }],
      'mean_half_band',
    ),
    6.5,
  );
  assert.equal(
    aggregateCriterionScores(
      [{ score: 6 }, { score: 6 }, { score: 6.5 }, { score: 6.5 }],
      'mean_half_band',
    ),
    6.5,
  );
  assert.equal(
    aggregateCriterionScores(
      [{ score: 6.5 }, { score: 6.5 }, { score: 7 }, { score: 7 }],
      'mean_half_band',
    ),
    7,
  );
  assert.equal(
    aggregateCriterionScores(
      [{ score: 5 }, { score: 5 }, { score: 5 }, { score: 5.5 }],
      'mean_half_band',
    ),
    5,
  );
  assert.throws(
    () => aggregateCriterionScores([], 'mean_half_band'),
    hasCode('INCOMPLETE_CRITERIA'),
  );
});

test('prepareAssessmentScores rejects mixed writing tasks, foreign criteria, and mismatched skill scores without fabricating missing skills', () => {
  assert.throws(
    () =>
      prepareAssessmentScores(
        ieltsRubric,
        ieltsCriteria,
        [],
        [
          { criterion_id: 'w1_1', score: 6, rationale: '' },
          { criterion_id: 'w2_2', score: 6.5, rationale: '' },
        ],
        false,
      ),
    hasCode('MIXED_RUBRIC_TASKS'),
  );

  assert.throws(
    () =>
      prepareAssessmentScores(
        ieltsRubric,
        ieltsCriteria,
        [],
        [{ criterion_id: 'foreign-criterion', score: 6.5, rationale: '' }],
        false,
      ),
    hasCode('INVALID_CRITERION'),
  );

  const partial = prepareAssessmentScores(
    ieltsRubric,
    ieltsCriteria,
    [],
    [
      { criterion_id: 'w2_1', score: 6, rationale: '' },
      { criterion_id: 'w2_2', score: 6.5, rationale: '' },
      { criterion_id: 'w2_3', score: 7, rationale: '' },
      { criterion_id: 'w2_4', score: 6.5, rationale: '' },
    ],
    false,
  );
  assert.deepEqual(partial.scores, [{ skill: 'writing', score: 6.5, rationale: '' }]);

  assert.throws(
    () =>
      prepareAssessmentScores(
        ieltsRubric,
        ieltsCriteria,
        [{ skill: 'writing', score: 7.5, rationale: '' }],
        partial.criterionScores,
        false,
      ),
    hasCode('SKILL_SCORE_MISMATCH'),
  );

  assert.throws(
    () =>
      prepareAssessmentScores(
        ieltsRubric,
        ieltsCriteria,
        partial.scores,
        partial.criterionScores,
        true,
      ),
    hasCode('INCOMPLETE_RUBRIC'),
  );

  assert.throws(
    () =>
      prepareAssessmentScores(
        ieltsRubric,
        ieltsCriteria,
        [
          { skill: 'listening', score: 6.5, rationale: '' },
          { skill: 'speaking', score: 6.5, rationale: '' },
          { skill: 'reading', score: 6.5, rationale: '' },
          { skill: 'writing', score: 6.5, rationale: '' },
        ],
        partial.criterionScores,
        true,
      ),
    hasCode('INCOMPLETE_CRITERIA'),
  );

  const allCriteria = [
    ...['l1', 'l2', 'l3', 'l4'],
    ...['s1', 's2', 's3', 's4'],
    ...['r1', 'r2', 'r3', 'r4'],
    ...['w1_1', 'w1_2', 'w1_3', 'w1_4'],
  ].map((criterion_id) => ({ criterion_id, score: 6.5, rationale: '' }));
  const complete = prepareAssessmentScores(ieltsRubric, ieltsCriteria, [], allCriteria, true);
  assert.equal(complete.scores.length, 4);
  assert.ok(complete.scores.every((row) => row.score === 6.5));
});

test('progress deltas respect IELTS half-band and general integer precision', () => {
  assert.equal(computeSkillDelta(5.5, 7, 'mean_half_band'), 1.5);
  assert.equal(computeSkillDelta(70, 82, 'mean_integer'), 12);
  const compared = compareMeasurements(
    [
      {
        id: 'a',
        assessed_at: new Date('2026-10-01T00:00:00Z'),
        scores: [{ skill: 'writing', score: 5.5, rationale: '' }],
      },
      {
        id: 'b',
        assessed_at: new Date('2026-11-01T00:00:00Z'),
        scores: [{ skill: 'writing', score: 7, rationale: '' }],
      },
    ],
    'mean_half_band',
  );
  assert.equal(compared.skills.find((s) => s.skill === 'writing')?.delta, 1.5);
});

test('evidence readiness checks attainment levels across lineage', () => {
  assert.equal(evaluateGoalEvidenceReadiness(null, ['independent']), null);
  assert.deepEqual(
    evaluateGoalEvidenceReadiness({ min_evidence_count: 2, required_attainment: 'independent' }, [
      'needs_practice',
      'with_support',
      'independent',
    ]),
    {
      required_count: 2,
      required_attainment: 'independent',
      qualifying_count: 1,
      ready: false,
      missing_count: 1,
    },
  );
  assert.deepEqual(
    evaluateGoalEvidenceReadiness({ min_evidence_count: 2, required_attainment: 'with_support' }, [
      'needs_practice',
      'with_support',
      'independent',
    ]),
    {
      required_count: 2,
      required_attainment: 'with_support',
      qualifying_count: 2,
      ready: true,
      missing_count: 0,
    },
  );
});

test('IELTS Overall Band rounding, Cambridge CEFR mapping, and Writing Task 1/2 weighted band follow official rules', () => {
  const four = (l: number, s: number, r: number, w: number) => [
    { skill: 'listening' as const, score: l },
    { skill: 'speaking' as const, score: s },
    { skill: 'reading' as const, score: r },
    { skill: 'writing' as const, score: w },
  ];

  // Exact IELTS rounding rules across all 8 fractional remainders (.00, .125, .25, .375, .50, .625, .75, .875)
  assert.equal(computeIeltsOverallBand(four(6.0, 6.0, 6.0, 6.0)), 6.0); // .00 -> .0
  assert.equal(computeIeltsOverallBand(four(6.5, 6.0, 6.0, 6.0)), 6.0); // 6.125 -> 6.0
  assert.equal(computeIeltsOverallBand(four(6.5, 6.5, 6.0, 6.0)), 6.5); // 6.25 -> 6.5
  assert.equal(computeIeltsOverallBand(four(6.5, 6.5, 6.5, 6.0)), 6.5); // 6.375 -> 6.5
  assert.equal(computeIeltsOverallBand(four(6.5, 6.5, 6.5, 6.5)), 6.5); // 6.50 -> 6.5
  assert.equal(computeIeltsOverallBand(four(7.0, 6.5, 6.5, 6.5)), 6.5); // 6.625 -> 6.5
  assert.equal(computeIeltsOverallBand(four(7.0, 7.0, 6.5, 6.5)), 7.0); // 6.75 -> 7.0
  assert.equal(computeIeltsOverallBand(four(7.0, 7.0, 7.0, 6.5)), 7.0); // 6.875 -> 7.0
  assert.equal(computeIeltsOverallBand(four(9.0, 9.0, 9.0, 9.0)), 9.0);
  assert.equal(computeIeltsOverallBand(four(0.0, 0.0, 0.0, 0.0)), 0.0);

  // Incomplete skills -> null
  assert.equal(computeIeltsOverallBand([{ skill: 'listening', score: 7.0 }]), null);

  // Cambridge IELTS -> CEFR mapping boundaries
  assert.equal(mapIeltsBandToCefr(9.0), 'C2');
  assert.equal(mapIeltsBandToCefr(8.5), 'C2');
  assert.equal(mapIeltsBandToCefr(8.0), 'C1');
  assert.equal(mapIeltsBandToCefr(7.0), 'C1');
  assert.equal(mapIeltsBandToCefr(6.5), 'B2');
  assert.equal(mapIeltsBandToCefr(5.5), 'B2');
  assert.equal(mapIeltsBandToCefr(5.0), 'B1');
  assert.equal(mapIeltsBandToCefr(4.0), 'B1');
  assert.equal(mapIeltsBandToCefr(3.5), 'A2');
  assert.equal(mapIeltsBandToCefr(3.0), 'A2');
  assert.equal(mapIeltsBandToCefr(2.0), 'A1');
  assert.equal(mapIeltsBandToCefr(1.5), 'Pre-A1');

  // General 0-100 -> CEFR boundaries
  assert.equal(mapGeneralScoreToCefr(92), 'C2');
  assert.equal(mapGeneralScoreToCefr(82), 'C1');
  assert.equal(mapGeneralScoreToCefr(68), 'B2');
  assert.equal(mapGeneralScoreToCefr(52), 'B1');
  assert.equal(mapGeneralScoreToCefr(38), 'A2');
  assert.equal(mapGeneralScoreToCefr(22), 'A1');
  assert.equal(mapGeneralScoreToCefr(10), 'Pre-A1');

  // Official IELTS Writing composite: Task 1 (1/3) + Task 2 (2/3)
  assert.equal(computeWeightedIeltsWritingBand(6.0, 7.0), 6.5); // 20/3 = 6.666 -> 6.5
  assert.equal(computeWeightedIeltsWritingBand(6.5, 7.0), 7.0); // 20.5/3 = 6.833 -> 7.0
  assert.equal(computeWeightedIeltsWritingBand(7.0, 6.0), 6.5); // 19/3 = 6.333 -> 6.5
  assert.equal(computeWeightedIeltsWritingBand(5.5, 6.5), 6.0); // 18.5/3 = 6.166 -> 6.0
  assert.throws(() => computeWeightedIeltsWritingBand(6.3, 7.0), hasCode('INVALID_RUBRIC_SCORE'));

  // Overall assessment summary across rubrics
  assert.deepEqual(computeAssessmentOverallSummary(ieltsRubric, four(7.0, 6.5, 7.0, 6.5)), {
    overall_score: 7.0,
    cefr_level: 'C1',
  });
  assert.deepEqual(computeAssessmentOverallSummary(generalRubric, four(70, 75, 80, 77)), {
    overall_score: 76,
    cefr_level: 'B2',
  });
  // Non-100 general scale (0-10) normalizes to 0-100 before CEFR mapping while keeping overall_score on its rubric scale
  assert.deepEqual(
    computeAssessmentOverallSummary(
      { ...generalRubric, scale_min: 0, scale_max: 10 },
      four(8, 8, 8, 8),
    ),
    {
      overall_score: 8,
      cefr_level: 'C1',
    },
  );
  assert.equal(
    computeAssessmentOverallSummary(ieltsRubric, [{ skill: 'reading', score: 7.0 }]),
    null,
  );
});
