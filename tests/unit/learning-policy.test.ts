import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  assertSubmissionEditable,
  compareMeasurements,
  planStatusForStudent,
  validateScores,
} from '../../apps/api/src/modules/learning/domain/learning-policy';
import type { SkillScore } from '../../apps/api/src/modules/learning/domain/learning-policy';
import { AppError } from '../../apps/api/src/shared/errors/app-error';

const deadline = new Date('2026-11-01T00:00:00Z');
const before = new Date('2026-10-31T23:59:59Z');
const errorCode = (code: string) => (error: unknown) =>
  error instanceof AppError && error.code === code;
test('submission version0 creates only an absent row; stale review cannot match edited content', () => {
  assert.doesNotThrow(() => assertSubmissionEditable(null, 0, null, deadline, before));
  assert.throws(
    () => assertSubmissionEditable(1, 0, null, deadline, before),
    errorCode('VERSION_CONFLICT'),
  );
  assert.throws(
    () => assertSubmissionEditable(2, 1, null, deadline, before),
    errorCode('VERSION_CONFLICT'),
  );
});
test('reviewed content stays immutable and deadline boundary is exclusive', () => {
  assert.throws(
    () => assertSubmissionEditable(2, 2, before, deadline, before),
    errorCode('SUBMISSION_ALREADY_REVIEWED'),
  );
  assert.throws(
    () => assertSubmissionEditable(null, 0, null, deadline, deadline),
    errorCode('DEADLINE_PASSED'),
  );
});
test('student plan filter never exposes drafts', () => {
  assert.equal(planStatusForStudent(undefined), 'published');
  assert.equal(planStatusForStudent('retired'), 'retired');
  assert.throws(() => planStatusForStudent('draft'), errorCode('INVALID_PLAN_STATUS_FILTER'));
});
test('assessment publication requires four distinct skills', () => {
  const scores: SkillScore[] = [{ skill: 'speaking', score: 60, rationale: '' }];
  assert.throws(() => validateScores(scores, true), errorCode('INCOMPLETE_RUBRIC'));
  assert.throws(() => validateScores([...scores, ...scores]), errorCode('DUPLICATE_SKILL'));
});
test('progress does not turn missing measurements into zero or compare one observation', () => {
  assert.equal(compareMeasurements([]).skills[0]?.baseline, null);
  const first = {
    id: 'first',
    assessed_at: before,
    scores: [{ skill: 'speaking', score: 0, rationale: '' }] as SkillScore[],
  };
  const single = compareMeasurements([first]);
  assert.equal(single.comparison_available, false);
  assert.equal(single.skills.find((s) => s.skill === 'speaking')?.delta, null);
  const latest = {
    id: 'latest',
    assessed_at: deadline,
    scores: [{ skill: 'speaking', score: 12.5, rationale: '' }] as SkillScore[],
  };
  const result = compareMeasurements([first, latest]);
  assert.equal(result.skills.find((s) => s.skill === 'speaking')?.delta, 12.5);
  assert.equal(result.skills.find((s) => s.skill === 'writing')?.delta, null);
});
