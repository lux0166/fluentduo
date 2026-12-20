import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  qaStatus,
  confirmQaSnapshot,
  repeatDrift,
  retryQaRead,
} from '../../scripts/placement-qa-monitor';

test('only a persisted score is labelled as saved, including an actual zero', () => {
  assert(!qaStatus(null).includes('đã lưu'));
  assert.match(qaStatus(0), /0\/100/);
  assert.match(qaStatus(54), /54\/100/);
});
test('the ready envelope is checked separately from the entire stored payload', () => {
  confirmQaSnapshot({ ready: true, score: 1 }, { score: 1 });
  assert.throws(() => confirmQaSnapshot({ ready: false, score: 1 }, { score: 1 }));
  assert.throws(() => confirmQaSnapshot({ ready: true, score: 2 }, { score: 1 }));
});
test('repeatability only compares two completed grades for one model on the same input', () => {
  const a = { hash: 'a'.repeat(64), model: 'A', score: 50 };
  assert.equal(repeatDrift(a, { ...a, score: 58 }), 8);
  assert.equal(repeatDrift(a, { ...a, model: 'B' }), null);
  assert.equal(repeatDrift(a, { ...a, score: null }), null);
  assert.equal(repeatDrift(a, { ...a, hash: 'b'.repeat(64) }), null);
});
test('resume a disconnected read once, without retrying validation errors', async () => {
  let reads = 0,
    reconnects = 0;
  const reconnect = async () => {
    reconnects++;
  };
  assert.equal(
    await retryQaRead(async () => {
      if (!reads++) throw Error('SSH closed');
      return 7;
    }, reconnect),
    7,
  );
  assert.equal(reconnects, 1);
  await assert.rejects(
    retryQaRead(async () => {
      throw Error('invalid');
    }, reconnect),
  );
  assert.equal(reconnects, 1);
  await assert.rejects(
    retryQaRead(async () => {
      throw Error('SSH closed');
    }, reconnect),
  );
  assert.equal(reconnects, 2);
});
