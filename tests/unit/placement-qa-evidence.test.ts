import assert from 'node:assert/strict';
import test from 'node:test';
import {
  qaExcerpt,
  resolveMixed,
  scoreNewCards,
} from '../../apps/api/src/modules/first-conversation/placement-qa-evidence';

test('only a literal multiword excerpt of the same original and scrubbed task is visible', () => {
  const draft = 'I think board good for people in team.';
  assert.match(qaExcerpt('board good for people', draft, draft), /board good for people/);
  for (const quote of [
    'measure success',
    'board',
    'I think board.',
    'board good for people but',
    'think board good for people → measure success',
  ]) {
    assert.doesNotMatch(qaExcerpt(quote, draft, draft), /“|measure success/);
  }
  assert.doesNotMatch(qaExcerpt('board good for people', draft, 'redacted'), /board/);
  assert.doesNotMatch(qaExcerpt('board good for people', 'other task', draft), /board/);
});
test('a mixed pair requires a fresh conditional probe before deciding', () => {
  assert.equal(resolveMixed(true, false, null), null);
  assert.equal(resolveMixed(false, true, true), 'pass');
  assert.equal(resolveMixed(true, false, false), 'fail');
  assert.equal(resolveMixed(true, true, null), 'pass');
  assert.equal(resolveMixed(false, false, null), 'fail');
  assert.equal(resolveMixed(null, false, true), null);
});
test('four unseen cards use the correct branch and require both fields', () => {
  const answers = [
    { day: 'Monday', time: '08:45' },
    { day: 'Thursday', time: '15:15' },
    { day: 'Friday', time: '11:30' },
    { day: 'Tuesday', time: '16:45' },
  ];
  assert.deepEqual(scoreNewCards(answers), [true, true, true, true]);
  assert.deepEqual(scoreNewCards(answers.map((x) => ({ ...x, time: '10:00' }))), [
    false,
    false,
    false,
    false,
  ]);
  assert.deepEqual(scoreNewCards(answers.map((x) => ({ ...x, day: 'Wednesday' }))), [
    false,
    false,
    false,
    false,
  ]);
  assert.throws(() => scoreNewCards(answers.slice(1)));
});

test('quotes around an exact excerpt are safe, invented text and overly long excerpts are not', () => {
  const draft = 'We will use the board. We can count the requests.';
  for (const q of ['“We will use the board”', '"We will use the board"'])
    assert.match(qaExcerpt(q, draft, draft), /“We will use the board”/);
  const long = 'this text is repeated '.repeat(6);
  for (const q of ['“We will use the board” with extra text', long, '“We will try it”'])
    assert.doesNotMatch(qaExcerpt(q, draft + long, draft + long), /“/);
});
