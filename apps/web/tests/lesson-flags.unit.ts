import assert from 'node:assert/strict';
import { test } from 'node:test';
import { preserveLessonFlags } from '../src/lesson-flags';

test('preserveLessonFlags retains read-only flags omitted by lesson mutations', () => {
  const previous = {
    id: 'lesson-1',
    status: 'scheduled',
    version: 1,
    has_notes: false,
    has_feedback: false,
  };
  const next = {
    id: 'lesson-1',
    status: 'cancelled',
    version: 2,
  };

  assert.deepEqual(preserveLessonFlags(previous, next), {
    id: 'lesson-1',
    status: 'cancelled',
    version: 2,
    has_notes: false,
    has_feedback: false,
  });
});

test('preserveLessonFlags prefers explicit overrides or newer true values', () => {
  const previous = {
    id: 'lesson-2',
    status: 'scheduled',
    version: 1,
    has_notes: false,
    has_feedback: false,
  };
  const completed = {
    id: 'lesson-2',
    status: 'completed',
    version: 2,
  };

  assert.deepEqual(preserveLessonFlags(previous, completed, { has_notes: true }), {
    id: 'lesson-2',
    status: 'completed',
    version: 2,
    has_notes: true,
    has_feedback: false,
  });

  const withBothTrue = preserveLessonFlags(previous, {
    ...completed,
    has_notes: true,
    has_feedback: true,
  });
  assert.equal(withBothTrue.has_notes, true);
  assert.equal(withBothTrue.has_feedback, true);
});

test('preserveLessonFlags omits undefined flags instead of setting undefined properties', () => {
  const merged = preserveLessonFlags(
    { id: 'lesson-3', version: 1 },
    { id: 'lesson-3', version: 2 },
  );

  assert.equal('has_notes' in merged, false);
  assert.equal('has_feedback' in merged, false);
});
