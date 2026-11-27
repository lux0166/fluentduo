import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  aggregateDashboardSeries,
  computeDeltaPercent,
  formatVnd,
  validateDashboardPeriod,
} from '../src/admin/dashboard-utils';

test('formatVnd formats VND amounts cleanly in Vietnamese locale', () => {
  assert.equal(formatVnd(0), '0 đ');
  assert.equal(formatVnd(1500000), '1.500.000 đ');
});

test('validateDashboardPeriod validates ISO dates, order, and 90-day inclusive limit', () => {
  assert.equal(validateDashboardPeriod('2026-10-01', '2026-10-30'), null);
  assert.equal(validateDashboardPeriod('2026-08-01', '2026-10-29'), null); // exactly 90 days
  assert.ok(validateDashboardPeriod('2026-10-31', '2026-10-01'));
  assert.equal(
    validateDashboardPeriod('2026-07-01', '2026-10-30'),
    'Chọn khoảng không quá 90 ngày, tính cả ngày bắt đầu và kết thúc.',
  );
  assert.ok(validateDashboardPeriod('2026-02-30', '2026-03-01'));
});

test('computeDeltaPercent compares current vs previous period accurately', () => {
  assert.deepEqual(computeDeltaPercent(0, 0), {
    direction: 'flat',
    percent: 0,
    label: '0% so với kỳ trước',
  });
  assert.deepEqual(computeDeltaPercent(500000, 0), {
    direction: 'up',
    percent: null,
    label: 'Mới phát sinh so với kỳ trước',
  });
  assert.deepEqual(computeDeltaPercent(125, 100), {
    direction: 'up',
    percent: 25,
    label: '+25% so với kỳ trước',
  });
  assert.deepEqual(computeDeltaPercent(80, 100), {
    direction: 'down',
    percent: -20,
    label: '-20% so với kỳ trước',
  });
});

test('aggregateDashboardSeries aggregates daily points into day, week, and month buckets', () => {
  const sample = [
    {
      date: '2026-10-05', // Monday
      receipts_vnd: 1_000_000,
      refunds_vnd: 0,
      lessons_completed: 2,
      lessons_scheduled: 1,
      lessons_no_show: 0,
    },
    {
      date: '2026-10-06', // Tuesday (same week)
      receipts_vnd: 500_000,
      refunds_vnd: 200_000,
      lessons_completed: 1,
      lessons_scheduled: 0,
      lessons_no_show: 1,
    },
    {
      date: '2026-11-02', // Next month
      receipts_vnd: 2_000_000,
      refunds_vnd: 100_000,
      lessons_completed: 3,
      lessons_scheduled: 1,
      lessons_no_show: 0,
    },
  ];

  const byDay = aggregateDashboardSeries(sample, 'day');
  assert.equal(byDay.length, 3);
  assert.equal(byDay[0]?.label, '05/10');

  const byWeek = aggregateDashboardSeries(sample, 'week');
  assert.equal(byWeek.length, 2);
  assert.equal(byWeek[0]?.receipts_vnd, 1_500_000);
  assert.equal(byWeek[0]?.refunds_vnd, 200_000);
  assert.equal(byWeek[0]?.lessons_total, 5);

  const byMonth = aggregateDashboardSeries(sample, 'month');
  assert.equal(byMonth.length, 2);
  assert.equal(byMonth[0]?.label, '10/2026');
  assert.equal(byMonth[1]?.label, '11/2026');
  assert.equal(byMonth[1]?.receipts_vnd, 2_000_000);
});
