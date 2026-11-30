import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildInsightSankey, buildSkillMix } from '../src/learner-dashboard-analytics-utils';

test('buildSkillMix aggregates ordered non-zero skills with clean percentages and handles empty arrays', () => {
  assert.deepEqual(buildSkillMix([]), []);
  assert.deepEqual(buildSkillMix([{ skill: null }, { skill: undefined }]), []);

  const slices = buildSkillMix([
    { skill: 'writing' },
    { skill: 'speaking' },
    { skill: 'writing' },
    { skill: 'listening' },
  ]);

  assert.equal(slices.length, 3);
  assert.deepEqual(
    slices.map((s) => s.skill),
    ['listening', 'speaking', 'writing'],
  );
  const totalPct = slices.reduce((sum, s) => sum + s.percent, 0);
  assert.equal(totalPct, 100);
  assert.equal(slices.find((s) => s.skill === 'writing')?.count, 2);
  assert.equal(slices.find((s) => s.skill === 'writing')?.percent, 50);
});

test('buildInsightSankey connects issue sources to skills with up to 3 priority cards and handles zero issues', () => {
  const empty = buildInsightSankey({
    enrollmentId: 'enr-1',
    overdueTasks: 0,
    dueReviewCount: 0,
    skills: [
      { skill: 'listening', gap: 0, taskCount: 0 },
      { skill: 'speaking', gap: 0, taskCount: 0 },
      { skill: 'reading', gap: 0, taskCount: 0 },
      { skill: 'writing', gap: 0, taskCount: 0 },
    ],
  });
  assert.equal(empty.totalIssues, 0);
  assert.deepEqual(empty.flows, []);
  assert.deepEqual(empty.cards, []);

  const result = buildInsightSankey({
    enrollmentId: 'enr-7',
    overdueTasks: 2,
    dueReviewCount: 5,
    skills: [
      { skill: 'listening', gap: 0.5, taskCount: 1 },
      { skill: 'speaking', gap: 1.5, taskCount: 2 },
      { skill: 'reading', gap: 0, taskCount: 0 },
      { skill: 'writing', gap: 2.0, taskCount: 3 },
    ],
  });

  assert.ok(result.totalIssues > 0);
  assert.ok(result.flows.length >= 3);
  assert.ok(result.cards.length >= 1 && result.cards.length <= 3);
  assert.ok(result.flows.every((flow) => flow.percent > 0 && Number.isFinite(flow.percent)));
  assert.ok(result.flows.every((flow) => flow.href.includes('ho-so=enr-7')));
  assert.equal(result.flows.find((f) => f.id === 'flow-gap-writing')?.count, 2);
  assert.ok(result.cards.every((card) => !card.detail.includes('90%')));
});
