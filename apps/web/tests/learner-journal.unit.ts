import test from 'node:test';
import assert from 'node:assert/strict';
import type { Lesson } from '../src/api';
import {
  buildJournalPresetRange,
  detectJournalPreset,
  filterJournalLessons,
  groupJournalLessonsByMonth,
  lessonDurationMinutes,
  summarizeJournalLessons,
} from '../src/learner-journal-utils';

function makeLesson(overrides: Partial<Lesson> & { id: string }): Lesson {
  return {
    enrollment_id: 'enr-1',
    student_id: 'stu-1',
    teacher_id: 'tch-1',
    availability_id: 'avail-1',
    starts_at: '2026-10-20T12:00:00.000Z',
    ends_at: '2026-10-20T13:00:00.000Z',
    duration_minutes: 60,
    status: 'completed',
    lesson_kind: 'regular',
    meeting_url: null,
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: '2026-10-20T13:00:00.000Z',
    version: 1,
    created_at: '2026-10-15T00:00:00.000Z',
    rescheduled_from_id: null,
    reschedule_count: 0,
    series_id: null,
    ...overrides,
  };
}

test('buildJournalPresetRange and detectJournalPreset compute exact inclusive day spans', () => {
  assert.deepEqual(buildJournalPresetRange(7, '2026-10-24'), {
    from: '2026-10-18',
    to: '2026-10-24',
  });
  assert.deepEqual(buildJournalPresetRange(14, '2026-10-24'), {
    from: '2026-10-11',
    to: '2026-10-24',
  });
  assert.deepEqual(buildJournalPresetRange(30, '2026-10-24'), {
    from: '2026-09-25',
    to: '2026-10-24',
  });

  assert.equal(detectJournalPreset('2026-10-18', '2026-10-24', '2026-10-24'), 7);
  assert.equal(detectJournalPreset('2026-10-11', '2026-10-24', '2026-10-24'), 14);
  assert.equal(detectJournalPreset('2026-09-25', '2026-10-24', '2026-10-24'), 30);
  assert.equal(detectJournalPreset('2026-10-01', '2026-10-24', '2026-10-24'), null);
  assert.equal(detectJournalPreset('2026-10-18', '2026-10-23', '2026-10-24'), null);
});

test('lessonDurationMinutes handles normal, invalid, and reversed timestamps safely', () => {
  assert.equal(
    lessonDurationMinutes({
      starts_at: '2026-10-20T12:00:00.000Z',
      ends_at: '2026-10-20T13:30:00.000Z',
    }),
    90,
  );
  assert.equal(
    lessonDurationMinutes({
      starts_at: '2026-10-20T13:00:00.000Z',
      ends_at: '2026-10-20T12:00:00.000Z',
    }),
    0,
  );
  assert.equal(lessonDurationMinutes({ starts_at: 'bad', ends_at: '2026-10-20T12:00:00Z' }), 0);
});

test('summarizeJournalLessons counts statuses, study minutes, notes, and attendance rate safely', () => {
  const empty = summarizeJournalLessons([]);
  assert.deepEqual(empty, {
    total: 0,
    completed: 0,
    cancelled: 0,
    noShow: 0,
    withNotes: 0,
    withFeedback: 0,
    studyMinutes: 0,
    attendanceRate: null,
  });

  const cancelledOnly = summarizeJournalLessons([makeLesson({ id: 'l-c1', status: 'cancelled' })]);
  assert.equal(cancelledOnly.attendanceRate, null);
  assert.equal(cancelledOnly.studyMinutes, 0);

  const mixed = summarizeJournalLessons([
    makeLesson({
      id: 'l-1',
      status: 'completed',
      starts_at: '2026-10-20T12:00:00.000Z',
      ends_at: '2026-10-20T13:00:00.000Z',
      has_notes: true,
      has_feedback: true,
    }),
    makeLesson({
      id: 'l-2',
      status: 'completed',
      starts_at: '2026-10-18T12:00:00.000Z',
      ends_at: '2026-10-18T12:45:00.000Z',
      has_notes: false,
      has_feedback: true,
    }),
    makeLesson({ id: 'l-3', status: 'no_show' }),
    makeLesson({ id: 'l-4', status: 'cancelled' }),
  ]);
  assert.deepEqual(mixed, {
    total: 4,
    completed: 2,
    cancelled: 1,
    noShow: 1,
    withNotes: 1,
    withFeedback: 2,
    studyMinutes: 105,
    attendanceRate: 67,
  });
});

test('filterJournalLessons and groupJournalLessonsByMonth respect status and Vietnam calendar boundaries', () => {
  const oct31LateUtc = makeLesson({
    id: 'l-nov',
    // 2026-10-31T18:00:00Z is 2026-11-01 01:00 in Asia/Ho_Chi_Minh (+07:00)
    starts_at: '2026-10-31T18:00:00.000Z',
    ends_at: '2026-10-31T19:00:00.000Z',
    status: 'completed',
  });
  const octLesson = makeLesson({
    id: 'l-oct',
    starts_at: '2026-10-20T12:00:00.000Z',
    ends_at: '2026-10-20T13:00:00.000Z',
    status: 'cancelled',
  });

  assert.deepEqual(
    filterJournalLessons([oct31LateUtc, octLesson], 'all').map((l) => l.id),
    ['l-nov', 'l-oct'],
  );
  assert.deepEqual(
    filterJournalLessons([oct31LateUtc, octLesson], 'cancelled').map((l) => l.id),
    ['l-oct'],
  );

  const groups = groupJournalLessonsByMonth([oct31LateUtc, octLesson]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0]?.key, '2026-11');
  assert.equal(groups[0]?.label, 'Tháng 11/2026');
  assert.equal(groups[1]?.key, '2026-10');
  assert.equal(groups[1]?.label, 'Tháng 10/2026');
});
