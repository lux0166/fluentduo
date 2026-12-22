import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeQaPairs, type QaReadingCase } from '../../scripts/placement-qa-comparison';

function trial(assisted: boolean): QaReadingCase {
  return {
    pair: 'P1',
    assisted,
    independent: { completed: false },
    transfer: { completed: false },
    ratings: (['A', 'B'] as const).map((slot) => ({
      slot,
      model: slot,
      skill: 'reading',
      evidenceKind: 'objective_quiz',
      evidenceHash: 'same',
      revision: 0,
      priority: null,
      prediction: slot === 'B' ? 'insufficient' : assisted ? 'pass' : 'fail',
    })),
    score: assisted ? 82 : 55,
    comparison: assisted ? { primary: { score: 82 }, secondary: { score: 65 } } : null,
  };
}
test('abstaining readers have no measurable accuracy, a missing writer never becomes zero', () => {
  const result = summarizeQaPairs([trial(true), trial(false)]);
  assert.equal(result.cases[0]?.action, 'verify_day_and_time');
  assert.equal(result.groups.assisted.B.accuracy, null);
  assert.equal(result.groups.assisted.cross.loss[0], null);
  assert.equal(result.groups.unaided.A.accuracy, 1);
  assert.equal(result.groups.assisted.A.over, 1);
  assert.deepEqual(result.groups.assisted.A.loss, [1, 2, 1]);
  assert.deepEqual(result.writing, { available: 1, missing: 1, meanGap: 17, maxGap: 17 });
});
test('pairing requires one run per condition with identical unaided task outcomes', () => {
  assert.throws(() => summarizeQaPairs([trial(true)]));
  assert.throws(() => summarizeQaPairs([trial(true), trial(true)]));
  assert.throws(() =>
    summarizeQaPairs([trial(true), { ...trial(false), transfer: { completed: true } }]),
  );
});
test('even unanimous predictions require verification, and a mismatch is not a verdict', () => {
  const x = trial(true);
  const second = x.ratings[1];
  assert.ok(second);
  second.prediction = 'pass';
  const result = summarizeQaPairs([trial(false), x]);
  assert.equal(result.groups.assisted.cross.accuracy, 0);
  assert.equal(result.cases[1]?.action, 'confirm_in_lesson');
  second.evidenceHash = 'other';
  assert.equal(summarizeQaPairs([trial(false), x]).groups.assisted.cross.accuracy, null);
});
