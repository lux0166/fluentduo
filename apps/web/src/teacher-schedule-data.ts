import { safeHttpsUrl } from './api';
import type { Enrollment, Lesson } from './api';
import type { Availability } from './availability-data';
import {
  VIETNAM_TIMEZONE,
  dateKey,
  getUserTimezone,
  isValidTimezone,
  midnight,
  shiftDay,
  timeLabel,
} from './dates';

export type TimelineStatus =
  'scheduled' | 'in_progress' | 'completed' | 'needs_attention' | 'cancelled_or_missed';

export type ScheduleViewMode = 'week' | 'day';
export type ScheduleGroupBy = 'day' | 'student';
export type ScheduleStatusFilter =
  '' | 'needs_attention' | 'scheduled' | 'completed' | 'cancelled_or_missed';

export interface ScheduleUrlState {
  focusDay: string;
  viewMode: ScheduleViewMode;
  groupBy: ScheduleGroupBy;
  courseFilter: string;
  statusFilter: ScheduleStatusFilter;
}

export interface ClippedAvailability {
  id: string;
  availabilityId: string;
  startsAt: string;
  endsAt: string;
}

export const timelineStatusLabels: Record<TimelineStatus, string> = {
  scheduled: 'Đã đặt',
  in_progress: 'Đang diễn ra',
  completed: 'Hoàn thành',
  needs_attention: 'Cần xử lý',
  cancelled_or_missed: 'Vắng / Hủy',
};

const clockPartsFormatters = new Map<string, Intl.DateTimeFormat>();
const shortWeekdayFormatters = new Map<string, Intl.DateTimeFormat>();

function getClockPartsFormatter(tz: string): Intl.DateTimeFormat {
  const safeTz = isValidTimezone(tz) ? tz : VIETNAM_TIMEZONE;
  let fmt = clockPartsFormatters.get(safeTz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: safeTz,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    clockPartsFormatters.set(safeTz, fmt);
  }
  return fmt;
}

function getShortWeekdayFormatter(tz: string): Intl.DateTimeFormat {
  const safeTz = isValidTimezone(tz) ? tz : VIETNAM_TIMEZONE;
  let fmt = shortWeekdayFormatters.get(safeTz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('vi-VN', {
      timeZone: safeTz,
      weekday: 'short',
    });
    shortWeekdayFormatters.set(safeTz, fmt);
  }
  return fmt;
}

/** Validate YYYY-MM-DD as a real calendar date. */
export function isValidCalendarDay(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(parsed)) return false;
  return new Date(parsed).toISOString().slice(0, 10) === value;
}

const validStatusFilters = new Set<ScheduleStatusFilter>([
  'needs_attention',
  'scheduled',
  'completed',
  'cancelled_or_missed',
]);

/** Parse schedule view/filter state from URL query parameters with safe defaults. */
export function parseScheduleParams(
  params: URLSearchParams,
  fallbackToday: string,
): ScheduleUrlState {
  const rawDay = params.get('ngay');
  const focusDay = isValidCalendarDay(rawDay) ? rawDay : fallbackToday;
  const rawView = params.get('xem');
  const viewMode: ScheduleViewMode = rawView === 'day' ? 'day' : 'week';
  const rawGroup = params.get('nhom');
  const groupBy: ScheduleGroupBy =
    rawGroup === 'student'
      ? 'student'
      : rawGroup === 'day'
        ? 'day'
        : viewMode === 'day'
          ? 'student'
          : 'day';
  const courseFilter = params.get('khoa')?.trim() ?? '';
  const rawStatus = params.get('trang-thai')?.trim() ?? '';
  const statusFilter: ScheduleStatusFilter = validStatusFilters.has(
    rawStatus as ScheduleStatusFilter,
  )
    ? (rawStatus as ScheduleStatusFilter)
    : '';
  return { focusDay, viewMode, groupBy, courseFilter, statusFilter };
}

/** Serialize schedule state into URLSearchParams, omitting default values to keep /teacher clean. */
export function buildScheduleSearch(
  state: ScheduleUrlState,
  fallbackToday: string,
): URLSearchParams {
  const next = new URLSearchParams();
  if (state.focusDay !== fallbackToday) next.set('ngay', state.focusDay);
  if (state.viewMode !== 'week') next.set('xem', state.viewMode);
  const defaultGroup: ScheduleGroupBy = state.viewMode === 'day' ? 'student' : 'day';
  if (state.groupBy !== defaultGroup) next.set('nhom', state.groupBy);
  if (state.courseFilter) next.set('khoa', state.courseFilter);
  if (state.statusFilter) next.set('trang-thai', state.statusFilter);
  return next;
}

export interface ScheduleCoverageStats {
  scheduledCount: number;
  readyCount: number;
  missingLinkCount: number;
  overdueCount: number;
  needsAttentionCount: number;
}

/** Summarize scheduled-lesson readiness without conflating overdue lessons with upcoming missing links. */
export function computeScheduleCoverage(
  lessons: readonly Pick<Lesson, 'status' | 'ends_at' | 'meeting_url'>[],
  nowMs: number,
): ScheduleCoverageStats {
  let scheduledCount = 0;
  let readyCount = 0;
  let missingLinkCount = 0;
  let overdueCount = 0;
  for (const lesson of lessons) {
    if (lesson.status !== 'scheduled') continue;
    scheduledCount += 1;
    const hasLink = Boolean(safeHttpsUrl(lesson.meeting_url));
    const endMs = Date.parse(lesson.ends_at);
    const isOverdue = Number.isFinite(endMs) && nowMs >= endMs;
    if (isOverdue) {
      overdueCount += 1;
    } else if (!hasLink) {
      missingLinkCount += 1;
    } else {
      readyCount += 1;
    }
  }
  return {
    scheduledCount,
    readyCount,
    missingLinkCount,
    overdueCount,
    needsAttentionCount: scheduledCount - readyCount,
  };
}

/** Classify a lesson into its visual timeline state based on status, time, and meeting link. */
export function classifyLessonStatus(
  lesson: Pick<Lesson, 'status' | 'starts_at' | 'ends_at' | 'meeting_url'>,
  nowMs: number,
): TimelineStatus {
  if (
    lesson.status === 'cancelled' ||
    lesson.status === 'no_show' ||
    lesson.status === 'teacher_no_show'
  ) {
    return 'cancelled_or_missed';
  }
  if (lesson.status === 'completed') {
    return 'completed';
  }
  const startMs = Date.parse(lesson.starts_at);
  const endMs = Date.parse(lesson.ends_at);
  if (Number.isFinite(startMs) && Number.isFinite(endMs) && startMs <= nowMs && nowMs < endMs) {
    return 'in_progress';
  }
  if ((Number.isFinite(endMs) && nowMs >= endMs) || !safeHttpsUrl(lesson.meeting_url)) {
    return 'needs_attention';
  }
  return 'scheduled';
}

/** Compute minutes since midnight (0..1439) in the given IANA timezone. */
export function minutesOfDayInTimezone(iso: string, tz: string = getUserTimezone()): number {
  const parts = getClockPartsFormatter(tz).formatToParts(new Date(iso));
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? '0');
  const rawHour = hour === 24 ? 0 : hour;
  return rawHour * 60 + minute;
}

/** Compute minutes since midnight (0..1439) in the active user timezone. */
export function vietnamMinutesOfDay(iso: string): number {
  return minutesOfDayInTimezone(iso, getUserTimezone());
}

/** Clip availabilities to a single Vietnam calendar day YYYY-MM-DD. */
export function dayAvailabilitiesForKey(
  availabilities: readonly Pick<Availability, 'id' | 'starts_at' | 'ends_at'>[],
  day: string,
): ClippedAvailability[] {
  const dayStartMs = Date.parse(midnight(day));
  const dayEndMs = Date.parse(midnight(shiftDay(day, 1)));
  const items: ClippedAvailability[] = [];
  for (const row of availabilities) {
    const s = Date.parse(row.starts_at);
    const e = Date.parse(row.ends_at);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= dayStartMs || s >= dayEndMs) continue;
    items.push({
      id: row.id + ':' + day,
      availabilityId: row.id,
      startsAt: new Date(Math.max(s, dayStartMs)).toISOString(),
      endsAt: new Date(Math.min(e, dayEndMs)).toISOString(),
    });
  }
  return items;
}

/** Clip availabilities across a set of visible calendar days so off-range days never affect the window. */
export function availabilitiesForDays(
  availabilities: readonly Pick<Availability, 'id' | 'starts_at' | 'ends_at'>[],
  days: readonly string[],
): Array<Pick<Availability, 'starts_at' | 'ends_at'>> {
  const clipped: Array<Pick<Availability, 'starts_at' | 'ends_at'>> = [];
  for (const day of days) {
    for (const band of dayAvailabilitiesForKey(availabilities, day)) {
      clipped.push({ starts_at: band.startsAt, ends_at: band.endsAt });
    }
  }
  return clipped;
}

/**
 * Determine the horizontal hour ruler window covering [7, 21] and any earlier/later events.
 * Overnight or midnight-crossing availabilities are clamped rather than stretching the axis to 00:00/24:00.
 */
export function computeTimelineWindow(
  lessons: readonly Pick<Lesson, 'starts_at' | 'ends_at'>[],
  availabilities: readonly Pick<Availability, 'starts_at' | 'ends_at'>[] = [],
): { startHour: number; endHour: number; hours: number[] } {
  let startHour = 7;
  let endHour = 21;

  for (const item of lessons) {
    const startMin = vietnamMinutesOfDay(item.starts_at);
    const endMinRaw = vietnamMinutesOfDay(item.ends_at);
    const crossesMidnight = dateKey(item.ends_at) > dateKey(item.starts_at);
    const endMin = crossesMidnight || endMinRaw === 0 ? 24 * 60 : endMinRaw;

    const itemStartHour = Math.floor(startMin / 60);
    const itemEndHour = Math.ceil(endMin / 60);

    if (itemStartHour < startHour) startHour = Math.max(0, itemStartHour);
    if (itemEndHour > endHour) endHour = Math.min(24, itemEndHour);
  }

  for (const item of availabilities) {
    const startMin = vietnamMinutesOfDay(item.starts_at);
    const endMinRaw = vietnamMinutesOfDay(item.ends_at);
    const crossesMidnight = dateKey(item.ends_at) > dateKey(item.starts_at);

    if (crossesMidnight || endMinRaw === 0) {
      // Do not stretch the axis to 00:00 or 24:00 for overnight or multi-day availabilities.
      if (startMin > 0) {
        const itemStartHour = Math.floor(startMin / 60);
        if (itemStartHour < startHour) startHour = Math.max(0, itemStartHour);
      }
      continue;
    }

    if (endMinRaw <= startMin) continue;

    const itemStartHour = Math.floor(startMin / 60);
    const itemEndHour = Math.ceil(endMinRaw / 60);

    if (startMin > 0 && itemStartHour < startHour) startHour = Math.max(0, itemStartHour);
    if (itemEndHour > endHour) endHour = Math.min(23, itemEndHour);
  }

  const hours: number[] = [];
  for (let h = startHour; h <= endHour; h += 1) {
    hours.push(h);
  }
  return { startHour, endHour, hours };
}

export type TimelinePeriodJumpId = 'morning' | 'afternoon' | 'evening';

export const TIMELINE_PERIOD_JUMPS: ReadonlyArray<{
  id: TimelinePeriodJumpId;
  label: string;
  startHour: number;
  rangeLabel: string;
}> = [
  { id: 'morning', label: 'Sáng', startHour: 7, rangeLabel: '07:00–12:00' },
  { id: 'afternoon', label: 'Chiều', startHour: 12, rangeLabel: '12:00–17:00' },
  { id: 'evening', label: 'Tối', startHour: 17, rangeLabel: '17:00–22:00' },
];

/** Count non-cancelled lessons in morning (<12:00), afternoon (12:00–16:59), and evening (>=17:00). */
export function countLessonsByTimelinePeriod(
  lessons: readonly Pick<Lesson, 'status' | 'starts_at'>[],
): Record<TimelinePeriodJumpId, number> {
  const counts: Record<TimelinePeriodJumpId, number> = {
    morning: 0,
    afternoon: 0,
    evening: 0,
  };
  for (const lesson of lessons) {
    if (lesson.status === 'cancelled') continue;
    const startMin = vietnamMinutesOfDay(lesson.starts_at);
    if (startMin < 12 * 60) {
      counts.morning += 1;
    } else if (startMin < 17 * 60) {
      counts.afternoon += 1;
    } else {
      counts.evening += 1;
    }
  }
  return counts;
}

/**
 * Pick the best initial scroll hour for the horizontal timeline so evening/live lessons are never hidden off-screen.
 * Priority: live in-progress lesson -> next upcoming lesson today -> earliest active lesson in view
 * -> earliest availability -> current hour (if today is shown) -> timeline startHour.
 */
export function computeInitialTimelineScrollHour(input: {
  timelineWindow: { startHour: number; endHour: number };
  lessons: readonly Pick<Lesson, 'status' | 'starts_at' | 'ends_at'>[];
  availabilities?: readonly Pick<Availability, 'starts_at' | 'ends_at'>[] | undefined;
  includesToday: boolean;
  todayKey: string;
  nowMs: number;
  nowMin: number;
  visibleHours?: number | undefined;
}): number {
  const { startHour, endHour } = input.timelineWindow;
  const totalHours = Math.max(1, endHour - startHour);
  const visibleHours = Math.max(1, Math.min(totalHours, input.visibleHours ?? 6));
  const maxScrollHour = Math.max(startHour, endHour - visibleHours);
  const clamp = (hour: number) => Math.max(startHour, Math.min(maxScrollHour, hour));

  const activeLessons = input.lessons.filter((lesson) => lesson.status !== 'cancelled');
  const pool = activeLessons.length > 0 ? activeLessons : input.lessons;

  let earliestLiveStartMin: number | null = null;
  let earliestUpcomingTodayStartMin: number | null = null;
  let earliestAnyStartMin: number | null = null;

  for (const lesson of pool) {
    const startMs = Date.parse(lesson.starts_at);
    const endMs = Date.parse(lesson.ends_at);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
    const startMin = vietnamMinutesOfDay(lesson.starts_at);

    if (earliestAnyStartMin === null || startMin < earliestAnyStartMin) {
      earliestAnyStartMin = startMin;
    }
    if (lesson.status === 'scheduled' && startMs <= input.nowMs && input.nowMs < endMs) {
      if (earliestLiveStartMin === null || startMin < earliestLiveStartMin) {
        earliestLiveStartMin = startMin;
      }
    }
    if (
      input.includesToday &&
      lesson.status === 'scheduled' &&
      dateKey(lesson.starts_at) === input.todayKey &&
      endMs > input.nowMs
    ) {
      if (earliestUpcomingTodayStartMin === null || startMin < earliestUpcomingTodayStartMin) {
        earliestUpcomingTodayStartMin = startMin;
      }
    }
  }

  if (earliestLiveStartMin !== null) {
    return clamp(Math.floor(earliestLiveStartMin / 60) - 1);
  }
  if (earliestUpcomingTodayStartMin !== null) {
    return clamp(Math.floor(earliestUpcomingTodayStartMin / 60) - 1);
  }
  if (earliestAnyStartMin !== null) {
    return clamp(Math.floor(earliestAnyStartMin / 60) - 1);
  }

  let earliestAvailStartMin: number | null = null;
  for (const item of input.availabilities ?? []) {
    const startMs = Date.parse(item.starts_at);
    const endMs = Date.parse(item.ends_at);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;
    const startMin = vietnamMinutesOfDay(item.starts_at);
    if (earliestAvailStartMin === null || startMin < earliestAvailStartMin) {
      earliestAvailStartMin = startMin;
    }
  }
  if (earliestAvailStartMin !== null) {
    return clamp(Math.floor(earliestAvailStartMin / 60) - 1);
  }

  if (input.includesToday) {
    return clamp(Math.floor(input.nowMin / 60) - 1);
  }

  return startHour;
}

/** Convert a target hour to clamped horizontal scrollLeft pixels for the timeline container. */
export function computeTimelineScrollLeft(
  targetHour: number,
  timelineWindow: { startHour: number; endHour: number },
  trackWidthPx: number,
  viewportWidthPx: number,
): number {
  const totalHours = Math.max(1, timelineWindow.endHour - timelineWindow.startHour);
  const clampedHour = Math.max(
    timelineWindow.startHour,
    Math.min(timelineWindow.endHour, targetHour),
  );
  const raw = ((clampedHour - timelineWindow.startHour) / totalHours) * trackWidthPx;
  const maxScroll = Math.max(0, trackWidthPx - viewportWidthPx);
  return Math.round(Math.max(0, Math.min(maxScroll, raw)));
}

/**
 * Compute horizontal scrollLeft for quick-jump period buttons (Sáng / Chiều / Tối) so each period
 * lands on a distinct, non-colliding stop across 1024px–1600px viewports.
 */
export function computePeriodJumpScrollLeft(
  periodId: TimelinePeriodJumpId,
  timelineWindow: { startHour: number; endHour: number },
  trackWidthPx: number,
  viewportWidthPx: number,
): number {
  const maxScroll = Math.max(0, trackWidthPx - viewportWidthPx);
  if (trackWidthPx <= 0 || maxScroll <= 0) return 0;
  if (periodId === 'morning') {
    return computeTimelineScrollLeft(7, timelineWindow, trackWidthPx, viewportWidthPx);
  }
  if (periodId === 'evening') {
    return computeTimelineScrollLeft(17, timelineWindow, trackWidthPx, viewportWidthPx);
  }
  const totalHours = Math.max(1, timelineWindow.endHour - timelineWindow.startHour);
  const visibleHours = (Math.max(0, viewportWidthPx) / trackWidthPx) * totalHours;
  const centeredLeftHour = 14.5 - visibleHours / 2;
  const raw = computeTimelineScrollLeft(
    centeredLeftHour,
    timelineWindow,
    trackWidthPx,
    viewportWidthPx,
  );
  if (maxScroll > 24) {
    return Math.max(12, Math.min(maxScroll - 12, raw));
  }
  return Math.round(maxScroll / 2);
}

/** Resolve which day period (Sáng / Chiều / Tối) best represents the currently visible timeline slice. */
export function resolveActiveTimelinePeriod(
  scrollLeft: number,
  trackWidthPx: number,
  viewportWidthPx: number,
  timelineWindow: { startHour: number; endHour: number },
): TimelinePeriodJumpId {
  if (trackWidthPx <= 0) return 'morning';
  const totalHours = Math.max(1, timelineWindow.endHour - timelineWindow.startHour);
  const clampedScroll = Math.max(0, scrollLeft);
  const leftHour = timelineWindow.startHour + (clampedScroll / trackWidthPx) * totalHours;
  const visibleHours = (Math.max(0, viewportWidthPx) / trackWidthPx) * totalHours;
  const maxScroll = Math.max(0, trackWidthPx - viewportWidthPx);
  if (maxScroll > 8) {
    if (clampedScroll <= 8 && timelineWindow.startHour < 12) {
      return 'morning';
    }
    if (clampedScroll >= maxScroll - 8 && timelineWindow.endHour >= 18) {
      return 'evening';
    }
  }
  const centerHour = leftHour + visibleHours / 2;
  if (centerHour < 12.5) return 'morning';
  if (centerHour < 16.5) return 'afternoon';
  return 'evening';
}

/** Calculate clamped percentage left and width for an availability band on [startHour, endHour], or null if outside window. */
export function availabilityGeometry(
  startsAt: string,
  endsAt: string,
  startHour: number,
  endHour: number,
): { leftPct: number; widthPct: number } | null {
  const windowStartMin = startHour * 60;
  const windowEndMin = Math.max(windowStartMin + 60, endHour * 60);
  const totalMin = windowEndMin - windowStartMin;

  const rawStartMin = vietnamMinutesOfDay(startsAt);
  const rawEndMin = vietnamMinutesOfDay(endsAt);
  const crossesMidnight = dateKey(endsAt) > dateKey(startsAt);
  const adjustedEndMin = crossesMidnight || rawEndMin <= rawStartMin ? 24 * 60 : rawEndMin;

  if (adjustedEndMin <= windowStartMin || rawStartMin >= windowEndMin) {
    return null;
  }

  const clampedStart = Math.max(windowStartMin, rawStartMin);
  const clampedEnd = Math.min(windowEndMin, adjustedEndMin);
  if (clampedEnd <= clampedStart) return null;

  const leftPct = ((clampedStart - windowStartMin) / totalMin) * 100;
  const widthPct = ((clampedEnd - clampedStart) / totalMin) * 100;

  return {
    leftPct: Number(leftPct.toFixed(3)),
    widthPct: Number(widthPct.toFixed(3)),
  };
}

/** Calculate clamped percentage left and width for a lesson block on [startHour, endHour]. */
export function blockGeometry(
  startsAt: string,
  endsAt: string,
  startHour: number,
  endHour: number,
): { leftPct: number; widthPct: number } {
  const windowStartMin = startHour * 60;
  const windowEndMin = Math.max(windowStartMin + 60, endHour * 60);
  const totalMin = windowEndMin - windowStartMin;

  const rawStartMin = vietnamMinutesOfDay(startsAt);
  const rawEndMin = vietnamMinutesOfDay(endsAt);
  const crossesMidnight = dateKey(endsAt) > dateKey(startsAt);
  const adjustedEndMin = crossesMidnight || rawEndMin <= rawStartMin ? 24 * 60 : rawEndMin;

  const clampedStart = Math.min(windowEndMin, Math.max(windowStartMin, rawStartMin));
  const clampedEnd = Math.min(windowEndMin, Math.max(clampedStart, adjustedEndMin));

  const leftPct = Math.max(0, Math.min(99, ((clampedStart - windowStartMin) / totalMin) * 100));
  const rawWidthPct = ((clampedEnd - clampedStart) / totalMin) * 100;
  const minWidthPct = Math.min(1, 100 - leftPct);
  const widthPct = Math.max(minWidthPct, Math.min(100 - leftPct, rawWidthPct));

  return {
    leftPct: Number(leftPct.toFixed(3)),
    widthPct: Number(widthPct.toFixed(3)),
  };
}

/** Assign non-overlapping horizontal lanes to sorted lessons within a track row. */
export function assignTrackLanes<T extends Pick<Lesson, 'id' | 'starts_at' | 'ends_at'>>(
  lessons: readonly T[],
): Array<{ lesson: T; lane: number }> {
  const sorted = [...lessons].sort(
    (a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.id.localeCompare(b.id),
  );
  const laneEnds: number[] = [];
  return sorted.map((lesson) => {
    const startMs = Date.parse(lesson.starts_at);
    const endMs = Date.parse(lesson.ends_at);
    let lane = laneEnds.findIndex((end) => end <= startMs);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(endMs);
    } else {
      laneEnds[lane] = endMs;
    }
    return { lesson, lane };
  });
}

/** Format a compact Vietnamese gap label between two consecutive blocks (up to 3 hours). */
export function computeGapLabel(prevEndIso: string, nextStartIso: string): string | null {
  const diffMin = Math.round((Date.parse(nextStartIso) - Date.parse(prevEndIso)) / 60_000);
  if (!Number.isFinite(diffMin) || diffMin <= 0 || diffMin > 180) return null;
  if (diffMin < 60) return `${diffMin}p`;
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return mins === 0 ? `${hours}g` : `${hours}g${mins}`;
}

/** Check whether the visual pixel gap between two rendered blocks can fit the gap label cleanly. */
export function shouldShowGapLabel(
  prevRightPct: number,
  nextLeftPct: number,
  trackWidthPx: number,
  label: string,
): { visible: boolean; centerPct: number } {
  const visualGapPct = nextLeftPct - prevRightPct;
  if (visualGapPct <= 0 || trackWidthPx <= 0) {
    return { visible: false, centerPct: prevRightPct };
  }
  const gapPx = (visualGapPct / 100) * trackWidthPx;
  const requiredPx = Math.max(44, label.length * 7.5 + 20);
  return {
    visible: gapPx >= requiredPx,
    centerPct: Number((prevRightPct + visualGapPct / 2).toFixed(3)),
  };
}

/** Compute viewport-safe floating popover coordinates from live trigger and popover dimensions. */
export function computePopoverPosition(
  triggerRect: { top: number; bottom: number; left: number; width: number },
  popoverSize: { width: number; height: number },
  viewport: { width: number; height: number },
  margin = 12,
  gap = 8,
): { top: number; left: number; maxHeight: number } {
  const maxHeight = Math.max(160, viewport.height - margin * 2);
  const height = Math.min(popoverSize.height, maxHeight);
  const width = Math.min(popoverSize.width, Math.max(200, viewport.width - margin * 2));

  let left = triggerRect.left;
  if (left + width > viewport.width - margin) {
    left = viewport.width - width - margin;
  }
  left = Math.max(margin, left);

  const spaceBelow = viewport.height - triggerRect.bottom - gap - margin;
  const spaceAbove = triggerRect.top - gap - margin;

  let top: number;
  if (spaceBelow >= height || spaceBelow >= spaceAbove) {
    top = Math.min(triggerRect.bottom + gap, viewport.height - height - margin);
  } else {
    top = triggerRect.top - height - gap;
  }
  top = Math.max(margin, top);

  return {
    top: Math.round(top),
    left: Math.round(left),
    maxHeight: Math.round(maxHeight),
  };
}

/** Check whether a trigger button is still meaningfully visible inside its scroll container and viewport. */
export function isTriggerVisibleInViewport(
  triggerRect: { top: number; bottom: number; left: number; right: number },
  containerRect: { left: number; right: number } | null,
  viewport: { width: number; height: number },
  topInset = 0,
): boolean {
  if (triggerRect.bottom <= topInset || triggerRect.top >= viewport.height) return false;
  if (triggerRect.right <= 0 || triggerRect.left >= viewport.width) return false;
  if (containerRect) {
    if (triggerRect.right <= containerRect.left || triggerRect.left >= containerRect.right) {
      return false;
    }
  }
  return true;
}

/** Compute a 30-minute snapped availability prefill range when clicking empty timeline track space. */
export function computeSlotPrefillFromRatio(
  day: string,
  ratio: number,
  startHour: number,
  endHour: number,
  durationMinutes = 60,
): { starts_at: string; ends_at: string } {
  const clampedRatio = Math.max(0, Math.min(0.9999, Number.isFinite(ratio) ? ratio : 0));
  const windowStartMin = startHour * 60;
  const windowEndMin = Math.max(windowStartMin + durationMinutes, endHour * 60);
  const rawMin = windowStartMin + clampedRatio * (windowEndMin - windowStartMin);
  const snappedStart = Math.floor(rawMin / 30) * 30;
  const maxStart = Math.max(windowStartMin, windowEndMin - durationMinutes);
  const finalStartMin = Math.max(windowStartMin, Math.min(maxStart, snappedStart));
  const finalEndMin = Math.min(24 * 60, finalStartMin + durationMinutes);

  const dayMidnightMs = Date.parse(midnight(day));
  return {
    starts_at: new Date(dayMidnightMs + finalStartMin * 60_000).toISOString(),
    ends_at: new Date(dayMidnightMs + finalEndMin * 60_000).toISOString(),
  };
}

/** Resolve the best display name for a student from profile map or enrollment snapshot. */
export function resolveStudentName(
  studentId: string,
  names: ReadonlyMap<string, string>,
  fallbackName?: string | null,
): string {
  const fromMap = names.get(studentId)?.trim();
  if (fromMap) return fromMap;
  const fromFallback = fallbackName?.trim();
  if (fromFallback) return fromFallback;
  return 'Học viên';
}

/** Sum scheduled/completed lesson durations into a compact Vietnamese hours label. */
export function formatHoursTotal(
  lessons: readonly Pick<Lesson, 'starts_at' | 'ends_at' | 'status'>[],
): string {
  let totalMinutes = 0;
  for (const lesson of lessons) {
    if (lesson.status === 'cancelled') continue;
    const ms = Date.parse(lesson.ends_at) - Date.parse(lesson.starts_at);
    if (Number.isFinite(ms) && ms > 0) totalMinutes += ms / 60_000;
  }
  const roundedHours = Math.round((totalMinutes / 60) * 10) / 10;
  if (Number.isInteger(roundedHours)) return `${roundedHours} g`;
  return `${String(roundedHours).replace('.', ',')} g`;
}

/** Format timeline card time with spaced hyphen to match compact schedule blocks. */
export function formatBlockTime(startsAt: string, endsAt: string): string {
  return `${timeLabel(startsAt)} - ${timeLabel(endsAt)}`;
}

/** Format detail popover time with natural Vietnamese separator. */
export function formatPopoverTime(startsAt: string, endsAt: string): string {
  return `${timeLabel(startsAt)} đến ${timeLabel(endsAt)}`;
}

/** Format hour mark label (e.g. 07:00). */
export function formatHourTick(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

/** Format live clock badge string in the active user timezone for the teacher top bar. */
export function formatLiveVietnamClock(nowMs: number): string {
  const date = new Date(nowMs);
  const tz = getUserTimezone();
  const day = dateKey(date);
  const weekday = getShortWeekdayFormatter(tz).format(date).toUpperCase();
  const ddmm = `${day.slice(8)}/${day.slice(5, 7)}`;
  return `${weekday}, ${ddmm} · ${timeLabel(date.toISOString())}`;
}

/** Extract 1-2 uppercase initials from a Vietnamese full name. */
export function studentInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'HV';
  if (parts.length === 1) return (parts[0]?.slice(0, 2) ?? 'HV').toUpperCase();
  const first = parts[0]?.charAt(0) ?? '';
  const last = parts[parts.length - 1]?.charAt(0) ?? '';
  return (first + last).toUpperCase();
}

/** Deterministic avatar tone index (0..5) for neutral-friendly subtle badges. */
export function avatarTone(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return hash % 6;
}

/** Map a teacher workspace path to its topbar breadcrumb section & page label. */
export function teacherBreadcrumb(pathname: string): { section: string; page: string } {
  if (pathname.startsWith('/teacher/hom-nay')) {
    return { section: 'Giảng dạy', page: 'Hôm nay' };
  }
  if (pathname.startsWith('/teacher/buoi-hoc/')) {
    return { section: 'Giảng dạy', page: 'Chi tiết buổi học' };
  }
  if (pathname.startsWith('/teacher/lop-hoc/')) {
    return { section: 'Giảng dạy', page: 'Phòng học 1-1' };
  }
  if (pathname.startsWith('/teacher/gio-ranh')) {
    return { section: 'Giảng dạy', page: 'Giờ rảnh' };
  }
  if (pathname.startsWith('/teacher/de-thi/tao-de')) {
    return { section: 'Giảng dạy', page: 'Studio Tạo đề' };
  }
  if (pathname.startsWith('/teacher/de-thi')) {
    return { section: 'Giảng dạy', page: 'Đề kiểm tra' };
  }
  if (pathname.startsWith('/teacher/bai-tap/cham-lien-tiep')) {
    return { section: 'Giảng dạy', page: 'Chấm liên tiếp' };
  }
  if (pathname.startsWith('/teacher/bai-tap')) {
    return { section: 'Giảng dạy', page: 'Bài tập' };
  }
  if (pathname.startsWith('/teacher/hoc-vien/bai-tap/')) {
    return { section: 'Học viên', page: 'Chi tiết bài tập' };
  }
  if (pathname.startsWith('/teacher/hoc-vien/tien-bo')) {
    return { section: 'Học viên', page: 'Tiến bộ học tập' };
  }
  if (pathname.startsWith('/teacher/hoc-vien/lich-su')) {
    return { section: 'Học viên', page: 'Nhật ký thay đổi' };
  }
  if (pathname.startsWith('/teacher/hoc-vien')) {
    return { section: 'Học viên', page: 'Hồ sơ học viên' };
  }
  if (pathname.startsWith('/teacher/danh-gia')) {
    return { section: 'Học viên', page: 'Đánh giá năng lực' };
  }
  if (pathname.startsWith('/teacher/tac-vu-ai')) {
    return { section: 'Giảng dạy', page: 'Trợ lý AI' };
  }
  if (pathname.startsWith('/teacher/lich-su-buoi-hoc')) {
    return { section: 'Giảng dạy', page: 'Lịch sử buổi dạy' };
  }
  if (pathname.startsWith('/teacher/thang-danh-gia')) {
    return { section: 'Học liệu', page: 'Thang đánh giá' };
  }
  if (pathname.startsWith('/teacher/hoc-lieu')) {
    return { section: 'Học liệu', page: 'Thư viện học liệu' };
  }
  if (pathname.startsWith('/teacher/tin-nhan')) {
    return { section: 'Trao đổi', page: 'Tin nhắn' };
  }
  if (pathname.startsWith('/teacher/ho-tro')) {
    return { section: 'Trao đổi', page: 'Hỗ trợ' };
  }
  if (pathname.startsWith('/teacher/thu-nhap')) {
    return { section: 'Tài khoản', page: 'Thu nhập & Phiếu lương' };
  }
  if (pathname.startsWith('/teacher/chat-luong')) {
    return { section: 'Giảng dạy', page: 'Chất lượng giảng dạy' };
  }
  if (pathname.startsWith('/teacher/thong-bao')) {
    return { section: 'Trao đổi', page: 'Thông báo' };
  }
  if (pathname.startsWith('/teacher/thong-tin')) {
    return { section: 'Tài khoản', page: 'Thông tin cá nhân' };
  }
  return { section: 'Giảng dạy', page: 'Lịch dạy' };
}

/** Group non-closed enrollments by course title for sidebar filtering and quick links. */
export function groupCoursesFromEnrollments(
  enrollments: readonly Pick<Enrollment, 'id' | 'course_title_snapshot' | 'status'>[],
): Array<{ courseTitle: string; count: number; firstEnrollmentId: string }> {
  const map = new Map<string, { count: number; firstEnrollmentId: string }>();
  for (const enrollment of enrollments) {
    if (enrollment.status === 'closed') continue;
    const title = enrollment.course_title_snapshot.trim();
    if (!title) continue;
    const existing = map.get(title);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(title, { count: 1, firstEnrollmentId: enrollment.id });
    }
  }
  return [...map.entries()]
    .map(([courseTitle, info]) => ({
      courseTitle,
      count: info.count,
      firstEnrollmentId: info.firstEnrollmentId,
    }))
    .sort((a, b) => b.count - a.count || a.courseTitle.localeCompare(b.courseTitle, 'vi'));
}

/** Build the 7 YYYY-MM-DD day keys for a week starting on Monday `start`. */
export function weekDays(start: string): string[] {
  return Array.from({ length: 7 }, (_, index) => shiftDay(start, index));
}

/** Format remaining lesson credits consistently with student billing (splitting available vs reserved). */
export function formatRosterRemainingUnits(availableUnits: number, bookedUnits: number): string {
  const available = Math.max(0, Math.trunc(availableUnits));
  const booked = Math.max(0, Math.trunc(bookedUnits));
  return booked > 0 ? `Còn ${available} buổi (${booked} giữ lịch)` : `Còn ${available} buổi`;
}
