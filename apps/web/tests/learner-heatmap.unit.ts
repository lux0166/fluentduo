import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assignmentProgressPercent,
  buildActivityHeatmapGrid,
  formatShortDayMonth,
  heatLevelFromCount,
} from '../src/learner-heatmap-utils';

test('heatLevelFromCount maps zero and positive counts into 5 deterministic buckets', () => {
  assert.equal(heatLevelFromCount(0), 0);
  assert.equal(heatLevelFromCount(-2), 0);
  assert.equal(heatLevelFromCount(1), 1);
  assert.equal(heatLevelFromCount(2), 2);
  assert.equal(heatLevelFromCount(3), 3);
  assert.equal(heatLevelFromCount(4), 3);
  assert.equal(heatLevelFromCount(5), 4);
  assert.equal(heatLevelFromCount(12), 4);
});

test('buildActivityHeatmapGrid builds Monday-aligned 36-week grid from apiHeatmap and ignores future dates', () => {
  const grid = buildActivityHeatmapGrid({
    todayKey: '2026-12-05', // Saturday
    weeks: 36,
    labelEveryWeeks: 3,
    apiHeatmap: [
      { date: '2026-12-05', activity_count: 5 },
      { date: '2026-12-04', activity_count: 2 },
      { date: '2026-12-06', activity_count: 3 }, // Sunday (future relative to Saturday 05/12) -> zeroed
      { date: '2026-11-30', activity_count: 1 }, // Monday of current week
    ],
  });

  assert.equal(grid.weeks.length, 36);
  assert.equal(grid.activeDays, 3);
  assert.equal(grid.totalActivities, 8);

  const lastWeek = grid.weeks[grid.weeks.length - 1];
  const prevWeek = grid.weeks[grid.weeks.length - 2];
  assert.ok(lastWeek);
  assert.ok(prevWeek);
  assert.equal(lastWeek.startDate, '2026-11-30');
  assert.equal(lastWeek.headerLabel, null);
  assert.equal(prevWeek.headerLabel, '23/11');
  assert.equal(lastWeek.days.length, 7);

  const todayCell = lastWeek.days.find((d) => d.isToday);
  assert.ok(todayCell);
  assert.equal(todayCell.date, '2026-12-05');
  assert.equal(todayCell.level, 4);
  assert.equal(todayCell.labelVi, 'Thứ 7, 05/12/2026');

  const futureCell = lastWeek.days[6];
  assert.ok(futureCell);
  assert.equal(futureCell.isFuture, true);
  assert.equal(futureCell.count, 0);
  assert.equal(futureCell.level, 0);

  const labeledWeeks = grid.weeks.filter((w) => w.headerLabel !== null);
  assert.equal(labeledWeeks.length, 12);
});

test('buildActivityHeatmapGrid falls back to weeklyDays and extraDates when apiHeatmap is absent', () => {
  const grid = buildActivityHeatmapGrid({
    todayKey: '2026-10-24',
    weeks: 12,
    labelEveryWeeks: 1,
    weeklyDays: [
      { date: '2026-10-19', activity_count: 1 },
      { date: '2026-10-21', activity_count: 2 },
      { date: '2026-10-24', activity_count: 1 },
    ],
    extraDates: ['2026-10-18T10:00:00Z', '2026-10-02T10:00:00Z', null, undefined, 'invalid'],
  });

  assert.equal(grid.weeks.length, 12);
  assert.equal(grid.activeDays, 5);
  assert.equal(grid.totalActivities, 6);
  assert.equal(formatShortDayMonth('2026-10-24'), '24/10');
});

test('assignmentProgressPercent maps real submission states deterministically', () => {
  assert.equal(assignmentProgressPercent('not_submitted'), 0);
  assert.equal(assignmentProgressPercent('revision_expired'), 50);
  assert.equal(assignmentProgressPercent('revision_requested'), 60);
  assert.equal(assignmentProgressPercent('submitted'), 80);
  assert.equal(assignmentProgressPercent('reviewed'), 100);
});
