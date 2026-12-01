import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveAdminQualityTab } from '../src/admin/admin-quality-tab';

test('F8.2: resolveAdminQualityTab normalizes feedback alias to inbox and falls back unknown values to teacher', () => {
  assert.equal(resolveAdminQualityTab('feedback'), 'inbox');
  assert.equal(resolveAdminQualityTab('inbox'), 'inbox');
  assert.equal(resolveAdminQualityTab('overview'), 'overview');
  assert.equal(resolveAdminQualityTab('teacher'), 'teacher');
  assert.equal(resolveAdminQualityTab(null), 'teacher');
  assert.equal(resolveAdminQualityTab(''), 'teacher');
  assert.equal(resolveAdminQualityTab('unknown-tab'), 'teacher');
});
