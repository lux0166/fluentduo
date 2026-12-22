import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Plan } from '../src/api';
import type { Assessment } from '../src/assessment-data';
import {
  buildSkillTargetSummaries,
  daysUntilTarget,
  filterMilestones,
  findSpotlightItemId,
  formatRelativeTargetDate,
  formatVersionOptionLabel,
  milestoneProgressPercent,
  resolveMilestoneState,
  skillScoreMap,
} from '../src/learner-roadmap-utils';
import { DEFAULT_NUMERIC_SCALE_RUBRIC, type RubricMetadata } from '../src/rubric-catalog';
import type { StageItem, StageReport } from '../src/stage-data';

const IELTS_RUBRIC: RubricMetadata = {
  version: 'ielts-academic-v1',
  program: 'ielts_academic',
  title: 'IELTS Academic v1',
  scale_min: 0,
  scale_max: 9,
  step: 0.5,
  unit_label: 'band',
  aggregation_rule: 'mean_half_band',
  review_status: 'approved',
};

function makePlanItem(overrides: Partial<Plan['items'][number]> = {}): Plan['items'][number] {
  return {
    id: 'item-1',
    sequence_no: 1,
    skill: 'speaking',
    objective: 'Mở rộng ý Part 3 với lập luận hai chiều',
    source_item_id: null,
    target_score: 75,
    target_date: '2026-11-15',
    ...overrides,
  };
}

function makePlan(overrides: Partial<Plan> = {}): Plan {
  return {
    id: 'plan-2',
    enrollment_id: 'enr-1',
    author_id: 'tea-1',
    revision: 2,
    status: 'published',
    goal: 'Đạt IELTS Speaking 7.0 và Writing Task 2 mạch lạc',
    version: 2,
    created_at: '2026-10-01T08:00:00Z',
    published_at: '2026-10-05T08:00:00Z',
    items: [
      makePlanItem({
        id: 'item-1',
        sequence_no: 1,
        skill: 'speaking',
        objective: 'Mở rộng ý Part 3 với lập luận hai chiều',
        target_score: 75,
        target_date: '2026-11-15',
      }),
      makePlanItem({
        id: 'item-2',
        sequence_no: 2,
        skill: 'writing',
        objective: 'Hoàn thiện cấu trúc Opinion & Discussion',
        target_score: 75,
        target_date: '2026-11-30',
      }),
    ],
    ...overrides,
  };
}

function makeStageItem(overrides: Partial<StageItem> = {}): StageItem {
  return {
    item_id: 'item-1',
    sequence_no: 1,
    objective: 'Mục tiêu mẫu',
    target_date: '2026-11-15',
    status: 'in_progress',
    reason: '',
    updated_by: null,
    updated_at: null,
    version: 1,
    overdue: false,
    goal_requirement: null,
    qualifying_evidence_count: 0,
    ...overrides,
  };
}

function makeReport(items: StageItem[], asOfDate = '2026-10-24'): StageReport {
  const completed = items.filter((item) => item.status === 'completed').length;
  const inProgress = items.filter((item) => item.status === 'in_progress').length;
  const notStarted = items.filter((item) => item.status === 'not_started').length;
  const overdue = items.filter((item) => item.overdue).length;
  return {
    plan_id: 'plan-2',
    as_of_date: asOfDate,
    timezone: 'Asia/Ho_Chi_Minh',
    prior_completed_count: 0,
    suggested_mode: null,
    recommendation: 'continue_plan',
    summary: {
      total: items.length,
      completed,
      in_progress: inProgress,
      not_started: notStarted,
      overdue,
      completion_percent: items.length ? Math.round((completed / items.length) * 10000) / 100 : 0,
    },
    items,
  };
}

function makeAssessment(overrides: Partial<Assessment> = {}): Assessment {
  return {
    id: 'assess-1',
    enrollment_id: 'enr-1',
    lesson_id: null,
    assessor_id: 'tea-1',
    status: 'published',
    assessed_at: '2026-10-18T10:00:00Z',
    created_at: '2026-10-18T10:00:00Z',
    published_at: '2026-10-18T12:00:00Z',
    supersedes_id: null,
    correction_reason: null,
    rubric_version: 'internal-v1',
    comment: 'Nhận xét mẫu',
    version: 1,
    scores: [
      { skill: 'listening', score: 75, rationale: 'Nghe tốt.' },
      { skill: 'speaking', score: 72, rationale: 'Mở rộng ý Part 3.' },
      { skill: 'reading', score: 78, rationale: 'Đọc nhanh.' },
      { skill: 'writing', score: 71, rationale: 'Lập luận rõ.' },
    ],
    ...overrides,
  };
}

test('resolveMilestoneState prioritizes completed over overdue, then in_progress, then not_started', () => {
  assert.equal(resolveMilestoneState(undefined), 'not_started');
  assert.equal(
    resolveMilestoneState(makeStageItem({ status: 'completed', overdue: true })),
    'completed',
  );
  assert.equal(
    resolveMilestoneState(makeStageItem({ status: 'in_progress', overdue: true })),
    'overdue',
  );
  assert.equal(
    resolveMilestoneState(makeStageItem({ status: 'not_started', overdue: true })),
    'overdue',
  );
  assert.equal(
    resolveMilestoneState(makeStageItem({ status: 'in_progress', overdue: false })),
    'in_progress',
  );
  assert.equal(
    resolveMilestoneState(makeStageItem({ status: 'not_started', overdue: false })),
    'not_started',
  );
});

test('findSpotlightItemId prioritizes overdue > in_progress > not_started and returns undefined when all completed', () => {
  const plan = makePlan({
    items: [
      makePlanItem({
        id: 'item-1',
        sequence_no: 1,
        skill: 'speaking',
        objective: '1',
        target_score: 70,
        target_date: null,
      }),
      makePlanItem({
        id: 'item-2',
        sequence_no: 2,
        skill: 'writing',
        objective: '2',
        target_score: 75,
        target_date: null,
      }),
      makePlanItem({
        id: 'item-3',
        sequence_no: 3,
        skill: 'reading',
        objective: '3',
        target_score: 80,
        target_date: null,
      }),
    ],
  });

  const withOverdue = makeReport([
    makeStageItem({ item_id: 'item-1', status: 'in_progress', overdue: false }),
    makeStageItem({ item_id: 'item-2', status: 'not_started', overdue: true }),
    makeStageItem({ item_id: 'item-3', status: 'completed', overdue: true }),
  ]);
  assert.equal(findSpotlightItemId(plan.items, withOverdue), 'item-2');

  const withInProgress = makeReport([
    makeStageItem({ item_id: 'item-1', status: 'completed' }),
    makeStageItem({ item_id: 'item-2', status: 'in_progress' }),
    makeStageItem({ item_id: 'item-3', status: 'not_started' }),
  ]);
  assert.equal(findSpotlightItemId(plan.items, withInProgress), 'item-2');

  const onlyNotStarted = makeReport([
    makeStageItem({ item_id: 'item-1', status: 'completed' }),
    makeStageItem({ item_id: 'item-2', status: 'completed' }),
    makeStageItem({ item_id: 'item-3', status: 'not_started' }),
  ]);
  assert.equal(findSpotlightItemId(plan.items, onlyNotStarted), 'item-3');

  const allDone = makeReport([
    makeStageItem({ item_id: 'item-1', status: 'completed' }),
    makeStageItem({ item_id: 'item-2', status: 'completed' }),
    makeStageItem({ item_id: 'item-3', status: 'completed' }),
  ]);
  assert.equal(findSpotlightItemId(plan.items, allDone), undefined);
  assert.equal(findSpotlightItemId([], allDone), undefined);
});

test('daysUntilTarget and formatRelativeTargetDate validate calendar dates and format urgency tones', () => {
  assert.equal(daysUntilTarget(null, '2026-10-24'), null);
  assert.equal(daysUntilTarget('2026-02-31', '2026-10-24'), null);
  assert.equal(daysUntilTarget('2026-11-15', 'invalid'), null);
  assert.equal(daysUntilTarget('2026-10-21', '2026-10-24'), -3);
  assert.equal(daysUntilTarget('2026-10-24', '2026-10-24'), 0);
  assert.equal(daysUntilTarget('2026-10-29', '2026-10-24'), 5);
  assert.equal(daysUntilTarget('2026-11-15', '2026-10-24'), 22);

  assert.equal(formatRelativeTargetDate(null), null);
  assert.deepEqual(formatRelativeTargetDate(-3), { label: 'Trễ 3 ngày', tone: 'danger' });
  assert.deepEqual(formatRelativeTargetDate(0), { label: 'Hôm nay', tone: 'warning' });
  assert.deepEqual(formatRelativeTargetDate(7), { label: 'Còn 7 ngày', tone: 'warning' });
  assert.deepEqual(formatRelativeTargetDate(8), { label: 'Còn 8 ngày', tone: 'muted' });
});

test('skillScoreMap guards rubric version mismatch and buildSkillTargetSummaries aggregates skills cleanly', () => {
  const internalRubric = DEFAULT_NUMERIC_SCALE_RUBRIC;
  const ieltsRubric = IELTS_RUBRIC;
  const assessment = makeAssessment({ rubric_version: 'internal-v1' });

  const matchedScores = skillScoreMap(assessment, internalRubric);
  assert.equal(matchedScores.get('speaking'), 72);
  assert.equal(matchedScores.get('writing'), 71);

  assert.equal(skillScoreMap(assessment, ieltsRubric).size, 0);

  const plan = makePlan({
    items: [
      makePlanItem({
        id: 'item-1',
        sequence_no: 1,
        skill: 'speaking',
        objective: 'S1',
        target_score: 70,
        target_date: null,
      }),
      makePlanItem({
        id: 'item-2',
        sequence_no: 2,
        skill: 'speaking',
        objective: 'S2',
        target_score: 80,
        target_date: null,
      }),
      makePlanItem({
        id: 'item-3',
        sequence_no: 3,
        skill: 'writing',
        objective: 'W1',
        target_score: null,
        target_date: null,
      }),
    ],
  });
  const report = makeReport([
    makeStageItem({ item_id: 'item-1', status: 'completed' }),
    makeStageItem({ item_id: 'item-2', status: 'in_progress' }),
    makeStageItem({ item_id: 'item-3', status: 'completed' }),
  ]);

  const summaries = buildSkillTargetSummaries(plan, report, assessment, internalRubric);
  assert.equal(summaries.length, 2);
  assert.deepEqual(summaries[0], {
    skill: 'speaking',
    currentScore: 72,
    targetScore: 80,
    itemCount: 2,
    completedCount: 1,
    progressRatio: 0.9,
  });
  assert.deepEqual(summaries[1], {
    skill: 'writing',
    currentScore: 71,
    targetScore: null,
    itemCount: 1,
    completedCount: 1,
    progressRatio: 1,
  });

  const mismatchedSummaries = buildSkillTargetSummaries(plan, report, assessment, ieltsRubric);
  assert.equal(mismatchedSummaries[0]?.currentScore, null);
  assert.equal(mismatchedSummaries[0]?.progressRatio, 0.5);
});

test('filterMilestones and formatVersionOptionLabel return exact subsets and option copy', () => {
  const plan = makePlan({
    items: [
      makePlanItem({
        id: 'item-1',
        sequence_no: 1,
        skill: 'speaking',
        objective: '1',
        target_score: 75,
        target_date: null,
      }),
      makePlanItem({
        id: 'item-2',
        sequence_no: 2,
        skill: 'writing',
        objective: '2',
        target_score: 75,
        target_date: null,
      }),
      makePlanItem({
        id: 'item-3',
        sequence_no: 3,
        skill: 'reading',
        objective: '3',
        target_score: 75,
        target_date: null,
      }),
      makePlanItem({
        id: 'item-4',
        sequence_no: 4,
        skill: 'listening',
        objective: '4',
        target_score: 75,
        target_date: null,
      }),
    ],
  });
  const report = makeReport([
    makeStageItem({ item_id: 'item-1', status: 'completed' }),
    makeStageItem({ item_id: 'item-2', status: 'in_progress', overdue: true }),
    makeStageItem({ item_id: 'item-3', status: 'in_progress', overdue: false }),
    makeStageItem({ item_id: 'item-4', status: 'not_started', overdue: false }),
  ]);

  assert.deepEqual(
    filterMilestones(plan.items, report, 'all').map((r) => r.id),
    ['item-1', 'item-2', 'item-3', 'item-4'],
  );
  assert.deepEqual(
    filterMilestones(plan.items, report, 'in_progress').map((r) => r.id),
    ['item-2', 'item-3'],
  );
  assert.deepEqual(
    filterMilestones(plan.items, report, 'completed').map((r) => r.id),
    ['item-1'],
  );
  assert.deepEqual(
    filterMilestones(plan.items, report, 'overdue').map((r) => r.id),
    ['item-2'],
  );
  assert.deepEqual(
    filterMilestones(plan.items, report, 'not_started').map((r) => r.id),
    ['item-4'],
  );

  assert.equal(formatVersionOptionLabel(plan), 'Phiên bản 2 · Đang áp dụng · 05/10/2026');
  assert.equal(
    formatVersionOptionLabel(makePlan({ revision: 1, status: 'retired', published_at: null })),
    'Phiên bản 1 · Phiên bản trước',
  );
});

test('milestone percentages require a measured ratio or a completed milestone', () => {
  for (const state of ['in_progress', 'not_started', 'overdue'] as const) {
    assert.equal(milestoneProgressPercent(state, undefined, undefined, null, null), null);
    assert.equal(milestoneProgressPercent(state, undefined, 2, 40, 80), null);
    assert.equal(milestoneProgressPercent(state, 0, 2, null, null), 0);
    assert.equal(milestoneProgressPercent(state, 1, 3, null, null), 33);
    assert.equal(milestoneProgressPercent(state, undefined, undefined, 40, 80), 50);
    assert.equal(milestoneProgressPercent(state, undefined, undefined, 90, 80), 100);
  }
  assert.equal(milestoneProgressPercent('completed', undefined, undefined, null, null), 100);
});
