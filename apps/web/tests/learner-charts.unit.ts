import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Plan } from '../src/api';
import type { Assessment } from '../src/assessment-data';
import {
  buildRadarPolygonPoints,
  buildTrendSeries,
  CEFR_LEVELS,
  cefrBandIndex,
  computeEfficacyMetrics,
  effectivePublishedAssessments,
  extractPlanTargetMap,
  findBaselineAssessment,
  normalizeScore,
} from '../src/learner-charts-utils';
import { FALLBACK_RUBRICS } from '../src/rubric-catalog';
import type { ProgressWithRubric } from '../src/rubric-catalog';
import type { StageReport } from '../src/stage-data';

function makeAssessment(overrides: Partial<Assessment> = {}): Assessment {
  return {
    id: 'assess-1',
    enrollment_id: 'enr-1',
    lesson_id: null,
    assessor_id: 'tea-1',
    status: 'published',
    assessed_at: '2026-10-02T10:00:00Z',
    created_at: '2026-10-02T10:00:00Z',
    published_at: '2026-10-02T12:00:00Z',
    supersedes_id: null,
    correction_reason: null,
    rubric_version: 'internal-v1',
    comment: 'Nhận xét',
    version: 1,
    scores: [
      { skill: 'listening', score: 66, rationale: '' },
      { skill: 'speaking', score: 62, rationale: '' },
      { skill: 'reading', score: 68, rationale: '' },
      { skill: 'writing', score: 60, rationale: '' },
    ],
    ...overrides,
  };
}

function makePlan(overrides: Partial<Plan> = {}): Plan {
  return {
    id: 'plan-1',
    enrollment_id: 'enr-1',
    author_id: 'tea-1',
    revision: 1,
    status: 'published',
    goal: 'Đạt mục tiêu',
    version: 1,
    created_at: '2026-10-05T08:00:00Z',
    published_at: '2026-10-05T08:00:00Z',
    items: [
      {
        id: 'item-1',
        sequence_no: 1,
        skill: 'speaking',
        objective: 'Nói Part 3',
        source_item_id: null,
        target_score: 75,
        target_date: '2026-11-15',
      },
      {
        id: 'item-2',
        sequence_no: 2,
        skill: 'speaking',
        objective: 'Nói phản xạ',
        source_item_id: null,
        target_score: 80,
        target_date: null,
      },
      {
        id: 'item-3',
        sequence_no: 3,
        skill: 'writing',
        objective: 'Viết không điểm',
        source_item_id: null,
        target_score: 0,
        target_date: null,
      },
    ],
    ...overrides,
  };
}

test('normalizeScore and cefrBandIndex handle boundaries, IELTS bands, and invalid scales', () => {
  const internal = FALLBACK_RUBRICS['internal-v1'];
  const ielts = FALLBACK_RUBRICS['ielts-academic-v1'];
  if (!internal || !ielts) throw new Error('Missing fallback rubrics');

  assert.equal(normalizeScore(null, internal), null);
  assert.equal(normalizeScore(undefined, internal), null);
  assert.equal(normalizeScore(Number.NaN, internal), null);
  assert.equal(normalizeScore(50, { scale_min: 100, scale_max: 100 }), null);

  assert.equal(normalizeScore(0, internal), 0);
  assert.equal(normalizeScore(75, internal), 0.75);
  assert.equal(normalizeScore(120, internal), 1);
  assert.equal(normalizeScore(-10, internal), 0);
  assert.equal(normalizeScore(6.75, ielts), 0.75);

  assert.equal(CEFR_LEVELS.length, 7);
  assert.equal(cefrBandIndex('Pre-A1'), 0);
  assert.equal(cefrBandIndex('B2'), 4);
  assert.equal(cefrBandIndex('C2'), 6);
  assert.equal(cefrBandIndex(null), -1);
});

test('effectivePublishedAssessments & findBaselineAssessment filter drafts, superseded rows, and cross-rubric items chronologically', () => {
  const baseline = makeAssessment({ id: 'a1', assessed_at: '2026-10-02T10:00:00Z' });
  const replaced = makeAssessment({ id: 'a2', assessed_at: '2026-10-10T10:00:00Z' });
  const correction = makeAssessment({
    id: 'a2-fix',
    assessed_at: '2026-10-10T10:00:00Z',
    supersedes_id: 'a2',
  });
  const draft = makeAssessment({
    id: 'a3-draft',
    status: 'draft',
    assessed_at: '2026-10-18T10:00:00Z',
  });
  const ielts = makeAssessment({
    id: 'a-ielts',
    rubric_version: 'ielts-academic-v1',
    assessed_at: '2026-10-20T10:00:00Z',
    scores: [
      { skill: 'listening', score: 7, rationale: '' },
      { skill: 'speaking', score: 6.5, rationale: '' },
      { skill: 'reading', score: 7.5, rationale: '' },
      { skill: 'writing', score: 6.5, rationale: '' },
    ],
  });

  const internalChain = effectivePublishedAssessments(
    [ielts, draft, correction, replaced, baseline],
    'internal-v1',
  );
  assert.deepEqual(
    internalChain.map((row) => row.id),
    ['a1', 'a2-fix'],
  );
  assert.equal(
    findBaselineAssessment([ielts, correction, replaced, baseline], 'internal-v1')?.id,
    'a1',
  );
  assert.equal(findBaselineAssessment([ielts, baseline], 'ielts-academic-v1')?.id, 'a-ielts');
  assert.equal(findBaselineAssessment([draft], 'internal-v1'), undefined);
});

test('buildRadarPolygonPoints computes deterministic axis coordinates in listening-speaking-reading-writing order', () => {
  const internal = FALLBACK_RUBRICS['internal-v1'];
  if (!internal) throw new Error('Missing internal rubric');

  const points = buildRadarPolygonPoints(
    new Map([
      ['listening', 100],
      ['speaking', 50],
      ['reading', 0],
      ['writing', 50],
    ]),
    internal,
    160,
    140,
    100,
  );

  assert.equal(points.length, 4);
  assert.deepEqual(points[0], { skill: 'listening', x: 160, y: 40, value: 100, ratio: 1 });
  assert.deepEqual(points[1], { skill: 'speaking', x: 210, y: 140, value: 50, ratio: 0.5 });
  assert.deepEqual(points[2], { skill: 'reading', x: 160, y: 140, value: 0, ratio: 0 });
  assert.deepEqual(points[3], { skill: 'writing', x: 110, y: 140, value: 50, ratio: 0.5 });
});

test('buildTrendSeries handles 0, 1, same-day, and IELTS half-band assessments cleanly', () => {
  const internal = FALLBACK_RUBRICS['internal-v1'];
  const ielts = FALLBACK_RUBRICS['ielts-academic-v1'];
  if (!internal || !ielts) throw new Error('Missing fallback rubrics');

  assert.deepEqual(buildTrendSeries([], internal), []);

  const single = buildTrendSeries([makeAssessment({ id: 'only' })], internal);
  assert.equal(single.length, 1);
  assert.equal(single[0]?.isBaseline, true);
  assert.equal(single[0]?.isLatest, true);
  assert.equal(single[0]?.overall, 64);

  const multiIelts = buildTrendSeries(
    [
      makeAssessment({
        id: 'i2',
        rubric_version: 'ielts-academic-v1',
        assessed_at: '2026-10-18T14:00:00Z',
        scores: [
          { skill: 'listening', score: 7.5, rationale: '' },
          { skill: 'speaking', score: 7, rationale: '' },
          { skill: 'reading', score: 7.5, rationale: '' },
          { skill: 'writing', score: 7, rationale: '' },
        ],
      }),
      makeAssessment({
        id: 'i1',
        rubric_version: 'ielts-academic-v1',
        assessed_at: '2026-10-18T09:00:00Z',
        scores: [
          { skill: 'listening', score: 6, rationale: '' },
          { skill: 'speaking', score: 6, rationale: '' },
          { skill: 'reading', score: 6.5, rationale: '' },
          { skill: 'writing', score: 6, rationale: '' },
        ],
      }),
    ],
    ielts,
  );
  assert.equal(multiIelts.length, 2);
  assert.equal(multiIelts[0]?.id, 'i1');
  assert.equal(multiIelts[0]?.overall, 6);
  assert.equal(multiIelts[1]?.id, 'i2');
  assert.equal(multiIelts[1]?.overall, 7.5);
});

test('computeEfficacyMetrics avoids zero-denominator NaNs and gates deltas on comparison_available', () => {
  const internal = FALLBACK_RUBRICS['internal-v1'];
  if (!internal) throw new Error('Missing internal rubric');

  const singleProgress: ProgressWithRubric = {
    enrollment_id: 'enr-1',
    rubric_version: 'internal-v1',
    comparison_available: false,
    baseline: {
      id: 'b1',
      assessed_at: '2026-10-02T10:00:00Z',
      scores: [
        { skill: 'listening', score: 0, rationale: '' },
        { skill: 'speaking', score: 50, rationale: '' },
        { skill: 'reading', score: 60, rationale: '' },
        { skill: 'writing', score: 100, rationale: '' },
      ],
    },
    latest: {
      id: 'b1',
      assessed_at: '2026-10-02T10:00:00Z',
      scores: [
        { skill: 'listening', score: 0, rationale: '' },
        { skill: 'speaking', score: 50, rationale: '' },
        { skill: 'reading', score: 60, rationale: '' },
        { skill: 'writing', score: 100, rationale: '' },
      ],
    },
    skills: [
      { skill: 'listening', baseline: 0, latest: 0, delta: null },
      { skill: 'speaking', baseline: 50, latest: 50, delta: null },
      { skill: 'reading', baseline: 60, latest: 60, delta: null },
      { skill: 'writing', baseline: 100, latest: 100, delta: null },
    ],
    lessons: { completed: 0, no_show: 0, cancelled: 0, rescheduled: 0, scheduled: 1 },
    assignments: { assigned: 0, submitted: 0, reviewed: 0 },
  };

  const zeroMetrics = computeEfficacyMetrics(singleProgress, internal, null);
  assert.equal(zeroMetrics.overallBaseline, 52.5);
  assert.equal(zeroMetrics.overallLatest, 52.5);
  assert.equal(zeroMetrics.overallDelta, null);
  assert.equal(zeroMetrics.strongestGain, null);
  assert.equal(zeroMetrics.attendanceRate, null);
  assert.equal(zeroMetrics.assignmentRate, null);
  assert.equal(zeroMetrics.completedGoals, 0);

  const stage: StageReport = {
    plan_id: 'plan-1',
    as_of_date: '2026-10-24',
    timezone: 'Asia/Ho_Chi_Minh',
    prior_completed_count: 1,
    suggested_mode: null,
    recommendation: 'continue_plan',
    summary: {
      total: 2,
      completed: 1,
      in_progress: 1,
      not_started: 0,
      overdue: 0,
      completion_percent: 50,
    },
    items: [],
  };

  const fullProgress: ProgressWithRubric = {
    ...singleProgress,
    comparison_available: true,
    latest: {
      id: 'l1',
      assessed_at: '2026-10-18T10:00:00Z',
      scores: [
        { skill: 'listening', score: 20, rationale: '' },
        { skill: 'speaking', score: 60, rationale: '' },
        { skill: 'reading', score: 65, rationale: '' },
        { skill: 'writing', score: 100, rationale: '' },
      ],
    },
    skills: [
      { skill: 'listening', baseline: 0, latest: 20, delta: 20 },
      { skill: 'speaking', baseline: 50, latest: 60, delta: 10 },
      { skill: 'reading', baseline: 60, latest: 65, delta: 5 },
      { skill: 'writing', baseline: 100, latest: 100, delta: 0 },
    ],
    lessons: { completed: 9, no_show: 1, cancelled: 0, rescheduled: 1, scheduled: 2 },
    assignments: { assigned: 4, submitted: 3, reviewed: 2 },
  };

  const fullMetrics = computeEfficacyMetrics(fullProgress, internal, stage);
  assert.equal(fullMetrics.overallBaseline, 52.5);
  assert.equal(fullMetrics.overallLatest, 61.25);
  assert.equal(fullMetrics.overallDelta, 8.75);
  assert.deepEqual(fullMetrics.strongestGain, {
    skill: 'listening',
    delta: 20,
    baseline: 0,
    latest: 20,
  });
  assert.equal(fullMetrics.attendanceRate, 90);
  assert.equal(fullMetrics.assignmentRate, 75);
  assert.equal(fullMetrics.completedGoals, 1);
  assert.equal(fullMetrics.totalGoals, 2);
  assert.equal(fullMetrics.priorCompletedGoals, 1);
});

test('extractPlanTargetMap preserves 0 scores, picks max per skill, and isolates rubric mismatches', () => {
  const plan = makePlan();
  const matched = extractPlanTargetMap(plan, 'internal-v1', 'internal-v1');
  assert.equal(matched.get('speaking'), 80);
  assert.equal(matched.get('writing'), 0);
  assert.equal(matched.has('listening'), false);

  const mismatched = extractPlanTargetMap(plan, 'internal-v1', 'ielts-academic-v1');
  assert.equal(mismatched.size, 0);
  assert.equal(extractPlanTargetMap(undefined, 'internal-v1', 'internal-v1').size, 0);
});
