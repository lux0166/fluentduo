import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fitItems,
  observeSkill,
  repeatDecision,
  writingStability,
  readingRequest,
} from '../../apps/api/src/modules/first-conversation/placement-qa-calibration';
const rows = [
  { id: '1', correct: [true, false, true, false] },
  { id: '2', correct: [true, true, false, false] },
];
test('fit one independent record per profile and separate calibration from evaluation', () => {
  const items = fitItems(rows, ['3']);
  assert.deepEqual(
    items.map((x) => x.facility),
    [0.75, 0.5, 0.5, 0.25],
  );
  assert.deepEqual(
    items.map((x) => x.correct),
    [2, 1, 1, 0],
  );
  for (const bad of [
    [],
    [...rows, { id: '1', correct: [true, true, true, true] }],
    [...rows, { id: '4', correct: [true] }],
  ])
    assert.throws(() => fitItems(bad, ['3']));
  assert.throws(() => fitItems(rows, ['2']));
});
test('pick the most balanced probe once for a split, with deterministic error tie break', () => {
  const items = fitItems(rows, ['3']);
  const obs = observeSkill([true, false, false, true], items);
  assert.equal(obs.probe, 0);
  assert.deepEqual(
    obs.signals.map((x) => x.focus),
    [0, 1, 0],
  );
  assert.equal(obs.majority, false);
  assert.deepEqual(obs.focusRule, [false, false]);
  assert.deepEqual(observeSkill([false, true, true, false], items).focusRule, [true, true]);
  assert.equal(observeSkill([true, false, true, true], items, 'missed').probe, 1);
  assert.equal(observeSkill([true, false, true, true], items, 'second').probe, 1);
  assert.equal(
    observeSkill(
      [true, false, true, true],
      items.map((i) => ({ ...i, facility: 0.5 })),
    ).probe,
    1,
  );
  assert.equal(observeSkill([true, true, false, false], items).probe, null);
  assert.throws(() => observeSkill([true, false, true, true], items.slice(1)));
});
test('only reveal observed results and source focus to each model', () => {
  const a = observeSkill([true, false, true, false], fitItems(rows, ['3']));
  const b = observeSkill([true, false, true, true], fitItems(rows, ['3']));
  const request = (v: typeof a) =>
    readingRequest({ vocabulary: v, grammar: v, conditions: v, updates: v });
  assert.deepEqual(request(a), request(b));
  assert.doesNotMatch(request(a).user, /correctKey|majority|focusRule|actual|hidden|profile/);
  assert.equal(Object.keys(request(a).jsonSchema.properties).length, 8);
});
test('only a complete stable consensus can pass the repeat gate', () => {
  assert.equal(repeatDecision([true, true, true], [true, true, true]).stable, true);
  assert.equal(repeatDecision([false, false, false], [false, false, false]).stable, false);
  assert.equal(repeatDecision([true, true, false], [true, true, true]).stable, null);
  assert.equal(repeatDecision([true, true, null], [true, true, true]).stable, null);
  assert.equal(repeatDecision([true, true, true], [false, false, false]).stable, null);
  assert.throws(() => repeatDecision([], []));
});
test('review writing range, cross-model gap and absent citations separately', () => {
  assert.deepEqual(writingStability([50, 55, 60], [55, 50, 55], 0).flags, ['drift']);
  assert.deepEqual(writingStability([0, 1, 1], [10, 9, 10], 1).flags, ['gap', 'evidence']);
  assert.deepEqual(writingStability([75, null, 75], [75, 75, 75], 0).flags, ['incomplete']);
  assert.equal(writingStability([75, 75, 75], [75, 75, 75], 0).requiresTeacher, true);
});
