import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  practiceRequest,
  practiceReview,
  practiceVotes,
  practiceRule,
} from '../../apps/api/src/modules/first-conversation/placement-qa-practical';
const item = {
  facts: ['Notice 1', 'Notice 2', 'Notice 3'],
  question: 'When?',
  actions: ['Today', 'Tomorrow', 'Friday'],
  key: 1,
  source: 2,
};
const sample = { item, answer: 1, citation: 2, reason: 'Notice 3 gives the new date.' };
const exam = [sample, sample, sample, sample];
test('the blind and explanation arms differ only by learner rationale in submitted records', () => {
  const fixture = exam.map((p) => ({
    ...p,
    hidden: 'future',
    case: 'copy',
    item: { ...item, unseen: 'future' },
    label: 'sound',
  }));
  const a = practiceRequest(fixture, false),
    b = practiceRequest(fixture, true);
  for (const request of [a, b]) assert.doesNotMatch(request.user, /hidden|copy|future|label/);
  assert.doesNotMatch(a.user, /gives the new date/);
  assert.match(b.user, /gives the new date/);
  const stripped = JSON.parse(b.user);
  for (const t of stripped.tasks) t.reason = null;
  assert.deepEqual(stripped, JSON.parse(a.user));
  assert.equal(a.system, b.system);
  assert.equal(a.temperature, 0);
});
test('action and source are graded independently and only a valid pair passes', () => {
  assert.deepEqual(practiceRule(sample), { action: true, citation: true, both: true });
  assert.deepEqual(practiceRule({ ...sample, citation: 1 }), {
    action: true,
    citation: false,
    both: false,
  });
  assert.equal(practiceRule({ ...sample, answer: 0 }).both, false);
  assert.throws(() => practiceRule({ ...sample, answer: 3 }));
  assert.throws(() => practiceRule({ ...sample, citation: -1 }));
  assert.throws(() => practiceRequest([sample], false));
});
test('reject extra fields, malformed outputs and invented evaluations with hidden or empty reasons', () => {
  const blind = { t1: 'pass:masked', t2: 'fail:masked', t3: 'defer:masked', t4: 'pass:masked' };
  assert.deepEqual(practiceVotes(blind, exam, false)?.votes, [true, false, null, true]);
  assert.equal(practiceVotes({ ...blind, t5: 'fail:masked' }, exam, false), null);
  assert.equal(practiceVotes({ ...blind, t1: 'pass:sound' }, exam, false), null);
  assert.equal(practiceVotes({ ...blind, t3: 'maybe:masked' }, exam, false), null);
  const explanation = { t1: 'pass:sound', t2: 'fail:flawed', t3: 'defer:absent', t4: 'pass:sound' };
  assert.equal(practiceVotes(explanation, exam, true), null);
  assert.deepEqual(
    practiceVotes(
      explanation,
      exam.map((p, i) => (i === 2 ? { ...p, reason: '' } : p)),
      true,
    )?.votes,
    [true, false, null, true],
  );
});
test('a single conflicting observation or an unstable prediction can never replace the learner record', () => {
  const yes = [true, true],
    no = [false, false];
  assert.equal(practiceReview(sample, yes, yes, ['sound', 'sound', 'sound', 'sound']).stable, true);
  for (const vals of [[true, null], [false, true], no]) {
    const review = practiceReview(sample, yes, vals, ['sound', 'sound', 'sound', 'sound']);
    assert.equal(review.stable, null);
    assert.equal(review.priority, true);
    assert.equal(review.fallback, true);
  }
  const r = practiceReview(sample, no, no, ['flawed', 'flawed', 'flawed', 'flawed']);
  assert.equal(r.stable, false);
  assert.equal(r.priority, true);
  assert.equal(r.requiresTeacher, true);
  assert.equal(r.publishable, false);
  assert.throws(() => practiceReview(sample, [true], [true], []));
});
test('inconsistent evidence and missing explanations require confirmation even on stable predictions', () => {
  const yes = [true, true];
  for (const ex of [
    { ...sample, reason: '' },
    { ...sample, citation: 1 },
  ]) {
    assert.equal(practiceReview(ex, yes, yes, ['sound', 'sound', 'sound', 'sound']).priority, true);
  }
  assert.equal(
    practiceReview(sample, yes, yes, ['sound', 'flawed', 'sound', 'sound']).priority,
    true,
  );
});
