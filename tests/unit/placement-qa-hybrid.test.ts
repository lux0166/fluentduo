import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  selectProbe,
  triage,
  blindCheck,
  applyReview,
  reviewWriting,
} from '../../apps/api/src/modules/first-conversation/placement-qa-hybrid';
const same = [true, true, true];
const no = [false, false, false];
const clear = { initial: true, retest: null, fragile: false, critical: false, a: same, b: same };
test('unstable probe selection falls back to missed focus without reading any answers', () => {
  assert.deepEqual(selectProbe([true, true], [[true, false]]), { probe: null, fragile: false });
  assert.deepEqual(
    selectProbe(
      [true, false],
      [
        [true, false],
        [true, false],
        [false, false],
        [false, false],
      ],
    ),
    { probe: 0, fragile: false },
  );
  assert.deepEqual(
    selectProbe(
      [true, false],
      [
        [true, false],
        [false, false],
        [false, false],
      ],
    ),
    { probe: 1, fragile: true },
  );
  assert.throws(() => selectProbe([false, true], []));
});
test('every learner needs a blind review including unanimous AI votes', () => {
  const t = triage(clear);
  assert.equal(t.priority, false);
  assert.equal(applyReview(t, null).combined, null);
  const r = applyReview(t, blindCheck(0, 1));
  assert.equal(r.combined, true);
  assert.equal(r.conflict, true);
  assert.equal(r.publishable, false);
  assert.equal(r.requiresTeacher, true);
});
test('a conflicting retest cannot replace the first result without verification', () => {
  const t = triage({ ...clear, retest: false });
  assert.equal(t.priority, true);
  assert.equal(t.provisional, true);
  const v = applyReview(t, blindCheck(0, 1));
  assert.equal(v.combined, false);
  assert.equal(v.noAI, false);
  assert.equal(v.conflict, true);
});
test('unstable, absent and opposing votes request verification, without counting them as failures', () => {
  for (const a of [[true, null, true], [true, false, true], no]) {
    const t = triage({ ...clear, a });
    assert.equal(t.joint, null);
    assert.equal(t.provisional, true);
    assert.equal(t.priority, true);
    assert.equal(applyReview(t, false).combined, false);
    assert.equal(applyReview(t, false).noAI, true);
  }
  const t = triage({ ...clear, a: no, b: no });
  assert.equal(t.provisional, false);
  assert.equal(t.priority, true);
  assert.equal(applyReview(t, true).combined, true);
  assert.equal(triage({ ...clear, critical: true }).priority, true);
  assert.equal(triage({ ...clear, fragile: true }).priority, true);
  assert.throws(() => blindCheck(2, 1));
  assert.equal(blindCheck(null, 1), null);
});
test('writing never publishes and withholds median when evidence, range or agreement is poor', () => {
  assert.equal(reviewWriting([25, 25, 40], [25, 25, 25], 0).suggestion, null);
  assert.equal(reviewWriting([50, 50, 50], [61, 61, 61], 0).suggestion, null);
  assert.equal(reviewWriting([25, 25, 25], [25, 25, 25], 1).suggestion, null);
  assert.equal(reviewWriting([25, null, 25], [25, 25, 25], 0).suggestion, null);
  const ok = reviewWriting([71, 72, 78], [73, 75, 76], 0);
  assert.equal(ok.suggestion, 73.5);
  assert.equal(ok.publishable, false);
});
