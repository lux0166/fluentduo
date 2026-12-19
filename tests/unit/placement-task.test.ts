import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  combineRatings,
  comparePredictions,
  type PlacementRating,
  type PredictionRow,
} from '../../apps/api/src/modules/first-conversation/placement-prediction.policy';
import {
  scoreTask,
  type PlacementTask,
} from '../../apps/api/src/modules/first-conversation/placement-task.policy';

const meeting = {
  answers: {
    day: ['Thursday', 'Thứ Năm'],
    time: ['14:30', '2:30 PM'],
    room: ['B', 'Room B'],
    preparation: ['progress report'],
  },
  required: ['day', 'time'],
} as const satisfies PlacementTask;

const correct = { day: 'Thursday', time: '14:30', room: 'B', preparation: 'progress report' };

test('sameScoreDifferentOutcome: essential details determine completion separately from accuracy', () => {
  const wrongTime = scoreTask(meeting, { ...correct, time: '14:03' }, false);
  assert.deepEqual(wrongTime, { correct: 3, total: 4, missedRequired: ['time'], completed: false });
  const wrongDocument = scoreTask(meeting, { ...correct, preparation: 'budget' }, false);
  assert.deepEqual(wrongDocument, { correct: 3, total: 4, missedRequired: [], completed: true });
});

test('accepts explicit equivalents and normalized text without guessing dates or times', () => {
  const equivalent = {
    day: ' THỨ   NĂM '.normalize('NFD'),
    time: '2:30 pm',
    room: ' Room   B ',
    preparation: 'progress report',
    unrelated: 'ignored',
  };
  assert.equal(scoreTask(meeting, equivalent, false).correct, 4);
  assert.deepEqual(scoreTask(meeting, { day: 'Thu', time: '2:30' }, false).missedRequired, [
    'day',
    'time',
  ]);
});

test('an omitted field is a miss and the task defines which fields are mandatory', () => {
  const inPerson = { ...meeting, required: ['day', 'time', 'room'] };
  const fields = { ...correct, room: '   ' };
  assert.equal(scoreTask(meeting, fields, false).completed, true);
  assert.equal(scoreTask(inPerson, fields, false).completed, false);
  assert.deepEqual(scoreTask(meeting, {}, false), {
    correct: 0,
    total: 4,
    missedRequired: ['day', 'time'],
    completed: false,
  });
});

test('missingSignal: a technical issue has no score, even with partial answers', () => {
  assert.deepEqual(scoreTask(meeting, { day: 'Thursday' }, true), {
    correct: null,
    total: 4,
    missedRequired: [],
    completed: null,
  });
});

test('a broken answer key cannot silently pass everyone or treat a blank as correct', () => {
  for (const task of [
    { ...meeting, required: [] },
    { ...meeting, required: ['typo'] },
    { ...meeting, required: ['time', 'time'] },
    { answers: { day: [' '] }, required: ['day'] },
    { answers: { day: [] }, required: ['day'] },
  ]) {
    assert.throws(() => scoreTask(task, {}, false), RangeError);
  }
});

const a: PlacementRating = {
  slot: 'A',
  model: 'mock-a',
  skill: 'reading',
  evidenceKind: 'reading_task',
  evidenceHash: 'task-42',
  revision: 1,
  prediction: 'pass',
  priority: 'speaking',
};
const b: PlacementRating = { ...a, slot: 'B', model: 'mock-b' };

test('independentPair: shared verdict does not hide different teaching priorities', () => {
  assert.deepEqual(combineRatings(a, b), {
    status: 'agreement',
    prediction: 'pass',
    priorityMismatch: false,
  });
  assert.deepEqual(combineRatings(a, { ...b, priority: 'reading' }), {
    status: 'agreement',
    prediction: 'pass',
    priorityMismatch: true,
  });
  assert.equal(
    combineRatings({ ...a, prediction: 'fail' }, { ...b, prediction: 'fail' }).prediction,
    'fail',
  );
});

test('opposite verdicts and insufficient evidence require review, never a tie-break by slot', () => {
  const disagree = { ...b, prediction: 'fail' } as const;
  assert.deepEqual(combineRatings(a, disagree), {
    status: 'disagreement',
    prediction: null,
    priorityMismatch: false,
  });
  assert.equal(combineRatings(disagree, a).prediction, null);
  const uncertain = { ...a, prediction: 'insufficient' } as const;
  assert.equal(combineRatings(uncertain, b).status, 'insufficient');
  assert.equal(combineRatings(uncertain, { ...b, prediction: 'insufficient' }).prediction, null);
});

test('a rater can decline a verdict while still recommending a different priority', () => {
  const uncertain = { ...b, prediction: 'insufficient', priority: 'reading' } as const;
  const expected = { status: 'insufficient', prediction: null, priorityMismatch: true };
  assert.deepEqual(combineRatings(a, uncertain), expected);
  assert.deepEqual(combineRatings(uncertain, a), expected);
  assert.equal(combineRatings(a, { ...uncertain, revision: 2 }).priorityMismatch, false);
});

test('a missing rater cannot turn one opinion into consensus', () => {
  for (const result of [
    combineRatings(null, b),
    combineRatings(a, null),
    combineRatings(null, null),
  ]) {
    assert.deepEqual(result, { status: 'unavailable', prediction: null, priorityMismatch: false });
  }
});

test('duplicate raters, stale revisions and different evidence cannot be combined', () => {
  for (const invalid of [
    { ...b, slot: a.slot },
    { ...b, model: a.model },
    { ...b, revision: 2 },
    { ...b, evidenceHash: 'another-task' },
    { ...b, evidenceKind: 'objective_quiz' as const },
    { ...b, skill: 'speaking' as const },
  ]) {
    assert.equal(combineRatings(a, invalid).prediction, null);
  }
  assert.equal(
    combineRatings({ ...a, evidenceHash: '' }, { ...b, evidenceHash: '' }).prediction,
    null,
  );
});

test('noDirectSpeech: even unanimous predictions on a perfect written quiz cannot certify speech', () => {
  const written = {
    evidenceKind: 'objective_quiz',
    skill: 'speaking',
    evidenceHash: 'quiz-30-of-30',
  } as const;
  assert.equal(combineRatings({ ...a, ...written }, { ...b, ...written }).status, 'insufficient');
  const spoken = { evidenceKind: 'spoken_transfer', skill: 'speaking' } as const;
  assert.equal(combineRatings({ ...a, ...spoken }, { ...b, ...spoken }).prediction, 'pass');
});

const balanced = { over: 1, under: 1 };
const over: PredictionRow = { actual: false, prediction: 'pass', otherPrediction: 'fail' };
const under: PredictionRow = { actual: true, prediction: 'fail', otherPrediction: 'pass' };
const hit: PredictionRow = { actual: true, prediction: 'pass', otherPrediction: 'pass' };

test('lossReversal: eight paired trials with equal accuracy can reverse rank under different weights', () => {
  const rows: PredictionRow[] = [
    { ...over, otherPrediction: 'pass' },
    over,
    { ...under, otherPrediction: 'fail' },
    { ...hit, otherPrediction: 'fail' },
    hit,
    hit,
    hit,
    hit,
  ];
  const reversed = rows.map(({ actual, prediction, otherPrediction }) => ({
    actual,
    prediction: otherPrediction,
    otherPrediction: prediction,
  }));
  assert.deepEqual(comparePredictions(rows, balanced), {
    n: 8,
    over: 2,
    under: 1,
    abstained: 0,
    loss: 3 / 8,
  });
  assert.deepEqual(comparePredictions(reversed, balanced), {
    n: 8,
    over: 1,
    under: 2,
    abstained: 0,
    loss: 3 / 8,
  });
  for (const [weights, first, second] of [
    [balanced, 3, 3],
    [{ over: 2, under: 1 }, 5, 4],
    [{ over: 1, under: 2 }, 4, 5],
  ] as const) {
    assert.equal(comparePredictions(rows, weights).loss, first / 8);
    assert.equal(comparePredictions(reversed, weights).loss, second / 8);
  }
});

test('abstentions are counted per method before restricting to shared valid trials', () => {
  const rows: PredictionRow[] = [
    hit,
    { ...over, otherPrediction: null },
    { ...under, prediction: 'insufficient' },
    { ...hit, prediction: null },
    { ...over, actual: null },
    { ...hit, otherPrediction: 'insufficient' },
  ];
  assert.deepEqual(comparePredictions(rows, balanced), {
    n: 1,
    over: 0,
    under: 0,
    abstained: 2,
    loss: 0,
  });
  assert.equal(comparePredictions([], balanced).loss, null);
  assert.deepEqual(comparePredictions([{ ...hit, prediction: null }], balanced), {
    n: 0,
    over: 0,
    under: 0,
    abstained: 1,
    loss: null,
  });
});

test('reject invalid costs instead of reporting misleading loss', () => {
  for (const cost of [-1, NaN, Infinity]) {
    assert.throws(() => comparePredictions([hit], { over: cost, under: 1 }), RangeError);
    assert.throws(() => comparePredictions([hit], { over: 1, under: cost }), RangeError);
  }
});

test('from independent evidence to loss: agreement can be correct or jointly wrong', () => {
  const verdict = combineRatings(a, b).prediction;
  const rows = [correct, { ...correct, day: 'Tuesday' }].map((fields) => ({
    actual: scoreTask(meeting, fields, false).completed,
    prediction: verdict,
    otherPrediction: a.prediction,
  }));
  assert.deepEqual(comparePredictions(rows, { over: 2, under: 1 }), {
    n: 2,
    over: 1,
    under: 0,
    abstained: 0,
    loss: 1,
  });
});
