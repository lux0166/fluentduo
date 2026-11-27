import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse } from '../../apps/api/src/bootstrap/input';
import {
  dashboardOutput,
  dashboardQuery,
  dashboardWindow,
  previousDashboardWindow,
} from '../../apps/api/src/modules/admin/dashboard.contract';

test('dashboard VN dates include both selected calendar days with an exclusive following midnight', () => {
  const window = dashboardWindow(
    parse(dashboardQuery, { from: '2026-10-24', to: '2026-10-24' }),
    new Date('2026-10-24T17:00:00Z'),
  );
  assert.deepEqual(window, {
    from: '2026-10-24',
    to: '2026-10-24',
    from_instant: '2026-10-23T17:00:00.000Z',
    to_exclusive: '2026-10-24T17:00:00.000Z',
    today: '2026-10-25',
    today_start: '2026-10-24T17:00:00.000Z',
    today_end: '2026-10-25T17:00:00.000Z',
  });
});
test('dashboard rejects impossible, reversed, non-date, oversized and unexpected periods', () => {
  for (const query of [
    { from: '2026-02-30', to: '2026-03-01' },
    { from: '2026-10-25', to: '2026-10-24' },
    { from: '2026-01-01', to: '2026-04-01' },
    { from: '2026-10-24', to: '2026-10-24', page: 2 },
  ])
    assert.throws(() => parse(dashboardQuery, query));
  assert.doesNotThrow(() => parse(dashboardQuery, { from: '2026-01-01', to: '2026-03-31' }));
});

test('previousDashboardWindow computes equal-length immediately preceding VN range', () => {
  assert.deepEqual(
    previousDashboardWindow(parse(dashboardQuery, { from: '2026-10-01', to: '2026-10-07' })),
    {
      from: '2026-09-24',
      to: '2026-09-30',
      from_instant: '2026-09-23T17:00:00.000Z',
      to_exclusive: '2026-09-30T17:00:00.000Z',
    },
  );
  assert.deepEqual(
    previousDashboardWindow(parse(dashboardQuery, { from: '2026-10-24', to: '2026-10-24' })),
    {
      from: '2026-10-23',
      to: '2026-10-23',
      from_instant: '2026-10-22T17:00:00.000Z',
      to_exclusive: '2026-10-23T17:00:00.000Z',
    },
  );
});

test('dashboardOutput validates previous_period, lessons_summary and series', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const parsed = dashboardOutput.parse({
    as_of: '2026-10-24T10:00:00.000Z',
    today: '2026-10-24',
    from: '2026-10-24',
    to: '2026-10-24',
    from_instant: '2026-10-23T17:00:00.000Z',
    to_exclusive: '2026-10-24T17:00:00.000Z',
    counts: { active_students: 1, active_teachers: 1, active_enrollments: 1, active_courses: 1 },
    receipts: { amount_vnd: 1000000, count: 1 },
    refunds: { amount_vnd: 0, count: 0 },
    previous_period: {
      from: '2026-10-23',
      to: '2026-10-23',
      receipts: { amount_vnd: 500000, count: 1 },
      refunds: { amount_vnd: 0, count: 0 },
    },
    lessons_summary: { completed: 2, scheduled: 1, no_show: 0, cancelled: 0 },
    series: [
      {
        date: '2026-10-24',
        receipts_vnd: 1000000,
        refunds_vnd: 0,
        lessons_completed: 2,
        lessons_scheduled: 1,
        lessons_no_show: 0,
      },
    ],
    bank_exceptions: 0,
    pending_refunds: { count: 0, items: [] },
    lessons_today: { count: 0, items: [] },
    pending_payments: { count: 0, items: [] },
    admissions: { pending: 0, needs_information: 0 },
    overdue_lessons: { count: 0, items: [] },
    low_credits: {
      count: 0,
      items: [
        { enrollment_id: id, student_name: 'An', course_title: 'C', available: 1, reserved: 0 },
      ],
    },
  });
  assert.equal(parsed.series.length, 1);
});
