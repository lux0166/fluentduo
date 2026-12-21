import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  componentRound,
  writingReview,
  componentPrompt,
} from '../../apps/api/src/modules/first-conversation/placement-qa-components';
const initial = {
  vocabulary: [true, true],
  grammar: [false, false],
  conditions: [true, false],
  updates: [false, true],
} as const;
const voting = { conditions: 'second', updates: 'first' };
const prediction = {
  vocabulary: 'pass',
  grammar: 'fail',
  conditions: 'pass',
  updates: 'insufficient',
};
test('probe only conflicting components and use the same locked outcomes for both forecasts', async () => {
  const probes: string[] = [];
  const views: string[] = [];
  const r = await componentRound(
    initial,
    async (k, q) => {
      probes.push(k + q);
      return k === 'conditions';
    },
    async (_, input) => {
      if (input.phase === 'choose') {
        assert.deepEqual(input.targets, ['conditions', 'updates']);
        return voting;
      }
      views.push(JSON.stringify(input));
      return prediction;
    },
  );
  assert.deepEqual(probes, ['conditionssecond', 'updatesfirst']);
  assert.deepEqual(views[0], views[1]);
  assert.deepEqual(r.conditions.evidence, [true, false, true]);
  assert.equal(r.conditions.rule, 'pass');
  assert.equal(r.conditions.joint, 'pass');
  assert.equal(r.updates.rule, 'fail');
  assert.equal(r.updates.joint, null);
  assert.equal(r.grammar.rule, 'fail');
  assert.equal(r.vocabulary.choice, null);
});
test('selection disagreement falls back to observed error, absent evidence defers and triggers a review', async () => {
  const r = await componentRound(
    initial,
    async () => null,
    async (slot, i) =>
      i.phase === 'choose'
        ? slot === 'A'
          ? voting
          : { conditions: 'first', updates: 'second' }
        : prediction,
  );
  assert.equal(r.conditions.choice, 'second');
  assert.equal(r.updates.choice, 'first');
  assert(r.conditions.fallback);
  assert.equal(r.conditions.rule, null);
  assert.equal(r.conditions.joint, null);
  assert(r.conditions.review);
});
test('no probe is spent on consistent skills, invalid forecasts cannot yield a shared pass', async () => {
  let calls = 0;
  const r = await componentRound(
    { ...initial, conditions: [true, true], updates: [false, false] },
    async () => {
      throw Error('probe');
    },
    async (slot, i) => {
      calls++;
      assert.equal(i.phase, 'forecast');
      return slot === 'A' ? prediction : { ...prediction, updates: 'unexpected' };
    },
  );
  assert.equal(calls, 2);
  assert.equal(r.vocabulary.joint, null);
  assert.equal(r.vocabulary.b, null);
});
test('models receive only component observations, never extra fields carried by a fixture', async () => {
  const x = { ...initial, profile: 'H', future: [true], quiz: 30 };
  const r = await componentRound(
    x,
    async () => true,
    async (_, i) => {
      const p = componentPrompt(i);
      assert.doesNotMatch(p.user, /profile|future|quiz/);
      return i.phase === 'choose' ? voting : prediction;
    },
  );
  assert.equal(r.conditions.rule, 'pass');
});
test('an identical writing request with large drift, missing evidence or poor agreement requires a second look', () => {
  assert.deepEqual(writingReview([75, 79], 0, [60, 78]), ['drift']);
  assert.deepEqual(writingReview([60, 45], 2, null), ['evidence', 'gap']);
  assert.deepEqual(writingReview([60, null], null, null), ['incomplete']);
  assert.deepEqual(writingReview([60, 59], 0, null), []);
});
