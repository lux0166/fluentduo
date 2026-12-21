import assert from 'node:assert/strict';
import test from 'node:test';
import {
  adaptiveRound,
  gradeChallenge,
  numberedDraft,
  safeSource,
} from '../../apps/api/src/modules/first-conversation/placement-qa-adaptive';
test('duplicate or ungrounded sources cannot become four independent claims', () => {
  const text = 'This is our proposal. We will check weekly. This is our proposal.';
  const lines = numberedDraft(text);
  assert.equal(safeSource(lines, [1, 2, 3, 0], 0), null);
  assert.equal(safeSource(lines, [1, 2, 3, 0], 1), 'We will check weekly.');
  assert.equal(safeSource(lines, [1, 2, 3, 0], 3), null);
  assert.throws(() => safeSource(lines, [9], 0));
});
test('agreeing evidence skips the probe, and model disagreement never counts as agreement', async () => {
  let calls = 0;
  const result = await adaptiveRound(
    [true, true],
    async () => {
      throw Error('extra probe');
    },
    async (slot, input) => {
      calls++;
      assert.equal(input.phase, 'forecast');
      return slot === 'A' ? 'pass' : 'fail';
    },
  );
  assert.equal(calls, 2);
  assert.equal(result.rule, 'pass');
  assert.equal(result.joint, null);
});
test('a shared selected probe is locked before the common forecast, without held-out data', async () => {
  const seen: string[] = [];
  let n = 0;
  const r = await adaptiveRound(
    [true, false],
    async (k) => {
      n++;
      assert.equal(k, 'exception');
      return true;
    },
    async (_, input) => {
      if (input.phase === 'choose') return 'exception';
      seen.push(JSON.stringify(input));
      return 'pass';
    },
  );
  assert.equal(n, 1);
  assert.equal(r.rule, 'pass');
  assert.equal(r.joint, 'pass');
  assert.equal(seen[0], seen[1]);
  assert.deepEqual(JSON.parse(seen[0] ?? ''), {
    phase: 'forecast',
    first: true,
    second: false,
    probe: 'exception',
    completed: true,
  });
});
test('split selection uses a predetermined probe, missing evidence defers both methods', async () => {
  const r = await adaptiveRound(
    [false, true],
    async (k) => {
      assert.equal(k, 'deadline');
      return null;
    },
    async (slot, input) => {
      assert.equal(input.phase, 'choose');
      return slot === 'A' ? 'deadline' : 'exception';
    },
  );
  assert.equal(r.rule, null);
  assert.equal(r.joint, null);
  assert.equal(r.fallback, true);
});
test('out-of-domain AI answers never force a decision', async () => {
  const r = await adaptiveRound(
    [true, false],
    async () => false,
    async () => 'not valid',
  );
  assert.equal(r.joint, null);
  assert.equal(r.rule, 'fail');
  assert.equal(r.fallback, true);
});
test('challenge answer key requires the correct day and time', () => {
  assert.equal(gradeChallenge('deadline', { day: 'Friday', time: '12:15' }), true);
  assert.equal(gradeChallenge('exception', { day: 'Tuesday', time: '09:10' }), true);
  assert.equal(gradeChallenge('exception', { day: 'Monday', time: '09:10' }), false);
});
