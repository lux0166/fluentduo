import type { Lesson } from './api';
import { dateKey, shiftDay } from './dates';

export type JournalStatusFilter = 'all' | 'completed' | 'cancelled' | 'no_show';
export type JournalRangePreset = 7 | 14 | 30;

export const JOURNAL_RANGE_PRESETS: readonly JournalRangePreset[] = [7, 14, 30];

export interface JournalSummary {
  total: number;
  completed: number;
  cancelled: number;
  noShow: number;
  withNotes: number;
  withFeedback: number;
  studyMinutes: number;
  attendanceRate: number | null;
}

export interface JournalMonthGroup {
  key: string;
  label: string;
  items: Lesson[];
}

export function buildJournalPresetRange(
  days: JournalRangePreset,
  anchorDay = dateKey(),
): { from: string; to: string } {
  return {
    from: shiftDay(anchorDay, -(days - 1)),
    to: anchorDay,
  };
}

export function detectJournalPreset(
  from: string,
  to: string,
  anchorDay = dateKey(),
): JournalRangePreset | null {
  if (to !== anchorDay) return null;
  for (const days of JOURNAL_RANGE_PRESETS) {
    if (from === shiftDay(anchorDay, -(days - 1))) {
      return days;
    }
  }
  return null;
}

export function lessonDurationMinutes(lesson: Pick<Lesson, 'starts_at' | 'ends_at'>): number {
  const startMs = Date.parse(lesson.starts_at);
  const endMs = Date.parse(lesson.ends_at);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return 0;
  }
  return Math.round((endMs - startMs) / 60_000);
}

export function summarizeJournalLessons(lessons: readonly Lesson[]): JournalSummary {
  let total = 0;
  let completed = 0;
  let cancelled = 0;
  let noShow = 0;
  let withNotes = 0;
  let withFeedback = 0;
  let studyMinutes = 0;

  for (const lesson of lessons) {
    total += 1;
    if (lesson.status === 'completed') {
      completed += 1;
      studyMinutes += lessonDurationMinutes(lesson);
      if (lesson.has_notes) withNotes += 1;
      if (lesson.has_feedback) withFeedback += 1;
    } else if (lesson.status === 'cancelled') {
      cancelled += 1;
    } else if (lesson.status === 'no_show') {
      noShow += 1;
    }
  }

  const denominator = completed + noShow;
  return {
    total,
    completed,
    cancelled,
    noShow,
    withNotes,
    withFeedback,
    studyMinutes,
    attendanceRate: denominator > 0 ? Math.round((completed / denominator) * 100) : null,
  };
}

export function filterJournalLessons(
  lessons: readonly Lesson[],
  filter: JournalStatusFilter,
): Lesson[] {
  if (filter === 'all') return [...lessons];
  return lessons.filter((lesson) => lesson.status === filter);
}

export function groupJournalLessonsByMonth(lessons: readonly Lesson[]): JournalMonthGroup[] {
  const groups: JournalMonthGroup[] = [];
  const byKey = new Map<string, JournalMonthGroup>();

  for (const lesson of lessons) {
    const startMs = Date.parse(lesson.starts_at);
    const key = Number.isFinite(startMs) ? dateKey(lesson.starts_at).slice(0, 7) : 'unknown';
    let group = byKey.get(key);
    if (!group) {
      const label = key === 'unknown' ? 'Khác' : `Tháng ${key.slice(5, 7)}/${key.slice(0, 4)}`;
      group = { key, label, items: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.items.push(lesson);
  }

  return groups;
}
