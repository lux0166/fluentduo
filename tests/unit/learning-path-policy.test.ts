import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readyObservations } from '../../apps/api/src/modules/learning/path/path-policy';
import type { Observation } from '../../apps/api/src/modules/learning/path/path.repository';
const row = (
  id: string,
  outcome: Observation['outcome'] = 'independent',
  valid = true,
): Observation => ({
  id,
  criterion_id: 'criterion',
  outcome,
  reason: 'Teacher evidence',
  source_kind: 'assessment',
  source_id: id,
  source_version: 2,
  valid,
  created_at: '2026-10-28T00:00:00Z',
});
test('readiness requires the latest two valid independent observations on different tasks, never missing data or self repetition', () => {
  assert.equal(readyObservations([]), false);
  assert.equal(readyObservations([row('a')]), false);
  assert.equal(readyObservations([row('a'), row('a')]), false);
  assert.equal(readyObservations([row('a', 'independent', false), row('b')]), false);
  assert.equal(readyObservations([row('a', 'with_support'), row('b'), row('c')]), false);
  assert.equal(readyObservations([row('a'), row('b'), row('c', 'needs_practice')]), true);
});
