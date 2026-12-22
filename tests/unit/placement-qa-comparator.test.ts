import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compareQaReading,
  qaRule,
  scoreRevision,
  scoreExtra,
} from '../../apps/api/src/modules/first-conversation/placement-qa-comparator';
test('two independent changes are both required for the progressive rule', () => {
  const good = scoreRevision({ day: 'Tuesday', time: '15:30' });
  assert.equal(qaRule(true, good), 'pass');
  assert.equal(qaRule(false, good), 'fail');
  assert.equal(qaRule(true, scoreRevision({ day: 'Tuesday', time: '13:30' })), 'fail');
  assert.equal(qaRule(null, good), null);
  assert.equal(scoreExtra({ day: 'Wednesday', time: '11:45' }).completed, true);
});
test('compare the same pairs, separate coverage, abstention and loss', () => {
  const report = compareQaReading([
    { ai: 'pass', rule: 'fail', actual: false },
    { ai: null, rule: 'fail', actual: false },
    { ai: 'fail', rule: 'pass', actual: false },
    { ai: 'pass', rule: 'pass', actual: null },
  ]);
  assert.equal(report.paired.n, 2);
  assert.equal(report.paired.aiOnly, 1);
  assert.equal(report.paired.ruleOnly, 1);
  assert.equal(report.ai.n, 2);
  assert.equal(report.rule.n, 3);
  assert.equal(report.ai.abstained, 1);
  assert.deepEqual(report.ai.loss, [0.5, 1, 0.5]);
  assert.equal(compareQaReading([{ ai: null, rule: 'pass', actual: true }]).paired.delta, null);
});
