import { dateKey, shiftDay } from './dates';
import type { Assignment } from './api';

export interface ActivityHeatmapCell {
  date: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
  isFuture: boolean;
  weekdayIndex: number; // 0 = T2 ... 6 = CN
  weekIndex: number;
  labelVi: string;
}

export interface ActivityHeatmapWeek {
  weekIndex: number;
  startDate: string;
  headerLabel: string | null;
  days: readonly ActivityHeatmapCell[];
}

export interface ActivityHeatmapGrid {
  weeks: readonly ActivityHeatmapWeek[];
  totalActivities: number;
  activeDays: number;
  startDate: string;
  endDate: string;
}

const WEEKDAY_LONG = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ Nhật'] as const;

export function heatLevelFromCount(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  if (count <= 4) return 3;
  return 4;
}

export function formatShortDayMonth(day: string): string {
  const parts = day.split('-');
  if (parts.length !== 3) return day;
  return `${parts[2]}/${parts[1]}`;
}

export function formatVietnameseCalendarDate(day: string, weekdayIndex: number): string {
  const weekday = WEEKDAY_LONG[weekdayIndex] ?? '';
  const parts = day.split('-');
  if (parts.length !== 3) return day;
  return `${weekday}, ${parts[2]}/${parts[1]}/${parts[0]}`;
}

function normalizeDateInput(input: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(input)) return input;
  const ms = Date.parse(input);
  if (!Number.isFinite(ms)) return null;
  return dateKey(new Date(ms));
}

export function buildActivityHeatmapGrid(input: {
  todayKey: string;
  weeks?: number;
  labelEveryWeeks?: number;
  apiHeatmap?: ReadonlyArray<{ date: string; activity_count: number }> | null | undefined;
  weeklyDays?: ReadonlyArray<{ date: string; activity_count: number }> | null | undefined;
  extraDates?: ReadonlyArray<string | null | undefined> | null | undefined;
}): ActivityHeatmapGrid {
  const totalWeeks = Math.max(4, Math.min(52, Math.trunc(input.weeks ?? 36)));
  const labelStride = Math.max(1, Math.trunc(input.labelEveryWeeks ?? 3));
  const safeToday = /^\d{4}-\d{2}-\d{2}$/.test(input.todayKey) ? input.todayKey : dateKey();

  const utcDay = new Date(`${safeToday}T00:00:00Z`).getUTCDay();
  const mondayOffset = utcDay === 0 ? -6 : 1 - utcDay;
  const currentWeekStart = shiftDay(safeToday, mondayOffset);
  const startDate = shiftDay(currentWeekStart, -(totalWeeks - 1) * 7);
  const endDate = shiftDay(currentWeekStart, 6);

  const counts = new Map<string, number>();

  if (input.apiHeatmap && input.apiHeatmap.length > 0) {
    for (const row of input.apiHeatmap) {
      const key = normalizeDateInput(row.date);
      if (!key || key < startDate || key > safeToday) continue;
      if (row.activity_count > 0) {
        counts.set(key, Math.max(counts.get(key) ?? 0, Math.trunc(row.activity_count)));
      }
    }
  } else {
    if (input.weeklyDays) {
      for (const row of input.weeklyDays) {
        const key = normalizeDateInput(row.date);
        if (!key || key < startDate || key > safeToday) continue;
        if (row.activity_count > 0) {
          counts.set(key, Math.max(counts.get(key) ?? 0, Math.trunc(row.activity_count)));
        }
      }
    }
    if (input.extraDates) {
      for (const raw of input.extraDates) {
        if (!raw) continue;
        const key = normalizeDateInput(raw);
        if (!key || key < startDate || key > safeToday) continue;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
  }

  const weeks: ActivityHeatmapWeek[] = [];
  let totalActivities = 0;
  let activeDays = 0;

  // Place headers cleanly on every `labelStride` weeks, leaving 1 column of right clearance so the last DD/MM never clips
  const anchorWeek = totalWeeks > 1 ? totalWeeks - 2 : 0;
  const labelPhase = anchorWeek % labelStride;

  for (let weekIndex = 0; weekIndex < totalWeeks; weekIndex += 1) {
    const weekStart = shiftDay(startDate, weekIndex * 7);
    const days: ActivityHeatmapCell[] = [];
    for (let weekdayIndex = 0; weekdayIndex < 7; weekdayIndex += 1) {
      const date = shiftDay(weekStart, weekdayIndex);
      const isFuture = date > safeToday;
      const count = isFuture ? 0 : (counts.get(date) ?? 0);
      if (count > 0) {
        totalActivities += count;
        activeDays += 1;
      }
      days.push({
        date,
        count,
        level: heatLevelFromCount(count),
        isToday: date === safeToday,
        isFuture,
        weekdayIndex,
        weekIndex,
        labelVi: formatVietnameseCalendarDate(date, weekdayIndex),
      });
    }
    weeks.push({
      weekIndex,
      startDate: weekStart,
      headerLabel: weekIndex % labelStride === labelPhase ? formatShortDayMonth(weekStart) : null,
      days,
    });
  }

  return {
    weeks,
    totalActivities,
    activeDays,
    startDate,
    endDate,
  };
}

export function isHeatmapTickFullyVisible(input: {
  tickLeft: number;
  tickWidth: number;
  scrollLeft: number;
  clientWidth: number;
  marginPx?: number;
}): boolean {
  const margin = input.marginPx ?? 1;
  if (input.clientWidth <= 0 || input.tickWidth <= 0) return true;
  const visibleLeft = input.scrollLeft + margin;
  const visibleRight = input.scrollLeft + input.clientWidth - margin;
  return input.tickLeft >= visibleLeft && input.tickLeft + input.tickWidth <= visibleRight;
}

export function assignmentProgressPercent(state: Assignment['submission_state']): number {
  switch (state) {
    case 'reviewed':
      return 100;
    case 'submitted':
      return 80;
    case 'revision_requested':
      return 60;
    case 'revision_expired':
      return 50;
    case 'not_submitted':
    default:
      return 0;
  }
}
