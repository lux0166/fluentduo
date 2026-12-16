import type { Enrollment, Lesson } from './api';
import { getUserInitials } from './components/shell/user-initials';
import {
  dateKey,
  dateKeyInTimezone,
  getUserTimezone,
  isValidTimezone,
  shiftDay,
  shortDay,
  VIETNAM_TIMEZONE,
  weekStart,
} from './dates';
import { getLatestSchedulingPolicy } from './platform-policy-store';

export type TimetablePeriodId = 'early' | 'morning' | 'afternoon' | 'evening';

export interface TimetablePeriod {
  id: TimetablePeriodId;
  label: string;
  range: string;
}

export const TIMETABLE_PERIODS: Record<TimetablePeriodId, TimetablePeriod> = {
  early: { id: 'early', label: 'Sớm', range: '00–06h' },
  morning: { id: 'morning', label: 'Sáng', range: '06–12h' },
  afternoon: { id: 'afternoon', label: 'Chiều', range: '12–18h' },
  evening: { id: 'evening', label: 'Tối', range: '18–24h' },
};

const CORE_PERIOD_ORDER: readonly TimetablePeriodId[] = ['morning', 'afternoon', 'evening'];

const WEEKDAYS = [
  ['T2', 'Thứ 2'],
  ['T3', 'Thứ 3'],
  ['T4', 'Thứ 4'],
  ['T5', 'Thứ 5'],
  ['T6', 'Thứ 6'],
  ['T7', 'Thứ 7'],
  ['CN', 'Chủ nhật'],
] as const;

const hourFormatters = new Map<string, Intl.DateTimeFormat>();

function getHourFormatter(tz: string): Intl.DateTimeFormat {
  const safeTz = isValidTimezone(tz) ? tz : VIETNAM_TIMEZONE;
  let fmt = hourFormatters.get(safeTz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: safeTz,
      hour: '2-digit',
      hourCycle: 'h23',
    });
    hourFormatters.set(safeTz, fmt);
  }
  return fmt;
}

export interface WeekDayColumn {
  key: string;
  offset: number;
  shortLabel: (typeof WEEKDAYS)[number][0];
  fullLabel: (typeof WEEKDAYS)[number][1];
  dayNum: string;
  shortDate: string;
  isToday: boolean;
  isPast: boolean;
  isWeekend: boolean;
}

export interface TimetableCounts {
  total: number;
  scheduled: number;
  completed: number;
  no_show: number;
  teacher_no_show: number;
  cancelled: number;
  studyMinutes: number;
}

export interface TimetableModel {
  days: readonly WeekDayColumn[];
  periods: readonly TimetablePeriod[];
  cells: Readonly<Record<TimetablePeriodId, ReadonlyMap<string, readonly Lesson[]>>>;
  byDay: ReadonlyMap<string, readonly Lesson[]>;
  counts: TimetableCounts;
}

export function vietnamHour(iso: string, tz: string = getUserTimezone()): number {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 0;
  const raw = Number(getHourFormatter(tz).format(new Date(ms)));
  if (!Number.isFinite(raw)) return 0;
  return raw === 24 ? 0 : raw;
}

export function countActiveLessons(lessons: readonly Pick<Lesson, 'status'>[]): number {
  return lessons.filter((lesson) => lesson.status !== 'cancelled').length;
}

export const STUDENT_NO_SHOW_UNLOCK_MS = 15 * 60_000;

export interface CompletionEligibility {
  canComplete: boolean;
  canMarkNoShow: boolean;
  canMarkAttended: boolean;
  defaultAttendance: 'attended' | 'no_show';
  noShowAvailableAtMs: number;
  attendedAvailableAtMs: number;
  noshowGraceMinutes: number;
}

export function resolveNoShowGraceMinutes(
  lesson?: { actions?: { noshow_grace_minutes?: number | null | undefined } | null | undefined },
  overrideMinutes?: number | null | undefined,
): number {
  const raw =
    overrideMinutes ??
    lesson?.actions?.noshow_grace_minutes ??
    getLatestSchedulingPolicy()?.noshow_grace_minutes;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.round(raw);
  }
  return Math.round(STUDENT_NO_SHOW_UNLOCK_MS / 60_000);
}

export function resolveCompletionEligibility(
  lesson: Pick<Lesson, 'status' | 'starts_at' | 'ends_at'> & {
    actions?: { noshow_grace_minutes?: number | null | undefined } | null | undefined;
  },
  nowMs: number = Date.now(),
  noshowGraceMinutesOverride?: number | null | undefined,
): CompletionEligibility {
  const noshowGraceMinutes = resolveNoShowGraceMinutes(lesson, noshowGraceMinutesOverride);
  const startsMs = Date.parse(lesson.starts_at);
  const endsMs = Date.parse(lesson.ends_at);
  const noShowAvailableAtMs = Number.isFinite(startsMs)
    ? startsMs + noshowGraceMinutes * 60_000
    : Number.POSITIVE_INFINITY;
  const attendedAvailableAtMs = Number.isFinite(endsMs) ? endsMs : Number.POSITIVE_INFINITY;
  if (lesson.status !== 'scheduled') {
    return {
      canComplete: false,
      canMarkNoShow: false,
      canMarkAttended: false,
      defaultAttendance: 'attended',
      noShowAvailableAtMs,
      attendedAvailableAtMs,
      noshowGraceMinutes,
    };
  }
  const canMarkAttended = nowMs >= attendedAvailableAtMs;
  const canMarkNoShow = nowMs >= noShowAvailableAtMs;
  return {
    canComplete: canMarkNoShow || canMarkAttended,
    canMarkNoShow,
    canMarkAttended,
    defaultAttendance: canMarkAttended ? 'attended' : 'no_show',
    noShowAvailableAtMs,
    attendedAvailableAtMs,
    noshowGraceMinutes,
  };
}

export function parseScheduleWeek(raw: string | null | undefined, todayIso = dateKey()): string {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return weekStart(todayIso);
  const year = Number(raw.slice(0, 4));
  const month = Number(raw.slice(5, 7));
  const day = Number(raw.slice(8, 10));
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return weekStart(todayIso);
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return weekStart(todayIso);
  }
  return weekStart(raw);
}

export function lessonPeriod(startsAt: string, tz: string = getUserTimezone()): TimetablePeriodId {
  const hour = vietnamHour(startsAt, tz);
  if (hour < 6) return 'early';
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

export function buildWeekDays(weekStartIso: string, todayIso = dateKey()): WeekDayColumn[] {
  return WEEKDAYS.map(([shortLabel, fullLabel], offset) => {
    const key = shiftDay(weekStartIso, offset);
    return {
      key,
      offset,
      shortLabel,
      fullLabel,
      dayNum: key.slice(8, 10),
      shortDate: shortDay(key),
      isToday: key === todayIso,
      isPast: key < todayIso,
      isWeekend: offset >= 5,
    };
  });
}

export function formatWeekHeading(weekStartIso: string): string {
  const weekEndIso = shiftDay(weekStartIso, 6);
  const startYear = weekStartIso.slice(0, 4);
  const endYear = weekEndIso.slice(0, 4);
  if (startYear !== endYear) {
    return `${shortDay(weekStartIso)}/${startYear} – ${shortDay(weekEndIso)}/${endYear}`;
  }
  return `${shortDay(weekStartIso)} – ${shortDay(weekEndIso)}/${endYear}`;
}

export function formatStudyDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe === 0) return '0 phút';
  const hours = Math.floor(safe / 60);
  const remainder = safe % 60;
  if (hours === 0) return `${remainder} phút`;
  if (remainder === 0) return `${hours} giờ`;
  return `${hours}g ${remainder}p`;
}

export function teacherInitials(name?: string): string {
  return getUserInitials(name ?? '', 'GV');
}

export function meetingLinkLabel(host: string): string {
  const normalized = host.trim().toLowerCase();
  if (normalized === 'meet.google.com') return 'Google Meet';
  if (normalized === 'zoom.us' || normalized.endsWith('.zoom.us')) return 'Zoom';
  return 'Phòng học';
}

function statusSortRank(status: Lesson['status']): number {
  if (status === 'scheduled') return 0;
  if (status === 'completed') return 1;
  if (status === 'no_show' || status === 'teacher_no_show') return 2;
  return 3;
}

export function compareLessons(a: Lesson, b: Lesson): number {
  const aMs = Date.parse(a.starts_at);
  const bMs = Date.parse(b.starts_at);
  const timeDelta = (Number.isFinite(aMs) ? aMs : 0) - (Number.isFinite(bMs) ? bMs : 0);
  if (timeDelta !== 0) return timeDelta;
  const rankDelta = statusSortRank(a.status) - statusSortRank(b.status);
  if (rankDelta !== 0) return rankDelta;
  return a.id.localeCompare(b.id);
}

export function buildTimetableModel(
  lessons: readonly Lesson[],
  weekStartIso: string,
  todayIso = dateKey(),
  tz: string = getUserTimezone(),
): TimetableModel {
  const days = buildWeekDays(weekStartIso, todayIso);
  const validDayKeys = new Set(days.map((day) => day.key));

  const cellBuckets: Record<TimetablePeriodId, Map<string, Lesson[]>> = {
    early: new Map(),
    morning: new Map(),
    afternoon: new Map(),
    evening: new Map(),
  };
  const dayBuckets = new Map<string, Lesson[]>();
  for (const day of days) {
    dayBuckets.set(day.key, []);
    cellBuckets.early.set(day.key, []);
    cellBuckets.morning.set(day.key, []);
    cellBuckets.afternoon.set(day.key, []);
    cellBuckets.evening.set(day.key, []);
  }

  const counts: TimetableCounts = {
    total: 0,
    scheduled: 0,
    completed: 0,
    no_show: 0,
    teacher_no_show: 0,
    cancelled: 0,
    studyMinutes: 0,
  };

  let hasEarlyLessons = false;
  const sorted = [...lessons].sort(compareLessons);

  for (const lesson of sorted) {
    const startMs = Date.parse(lesson.starts_at);
    if (!Number.isFinite(startMs)) continue;
    const day = dateKeyInTimezone(lesson.starts_at, tz);
    if (!validDayKeys.has(day)) continue;
    const period = lessonPeriod(lesson.starts_at, tz);
    if (period === 'early') hasEarlyLessons = true;

    cellBuckets[period].get(day)?.push(lesson);
    dayBuckets.get(day)?.push(lesson);

    counts.total += 1;
    counts[lesson.status] += 1;
    if (lesson.status === 'scheduled' || lesson.status === 'completed') {
      const durationMs = Date.parse(lesson.ends_at) - startMs;
      if (Number.isFinite(durationMs) && durationMs > 0) {
        counts.studyMinutes += Math.round(durationMs / 60_000);
      }
    }
  }

  const periodIds: TimetablePeriodId[] = hasEarlyLessons
    ? ['early', ...CORE_PERIOD_ORDER]
    : [...CORE_PERIOD_ORDER];

  return {
    days,
    periods: periodIds.map((id) => TIMETABLE_PERIODS[id]),
    cells: cellBuckets,
    byDay: dayBuckets,
    counts,
  };
}

export type StudentBookingBlockReason =
  'INVALID_STATE' | 'ONBOARDING_INCOMPLETE' | 'ALL_CREDITS_RESERVED' | 'INSUFFICIENT_CREDITS';

export function resolveStudentBookingBlock(params: {
  role: 'student' | 'admin';
  enrollmentStatus: Enrollment['status'];
  onboardingStatus?: Enrollment['onboarding_status'] | undefined;
  options?:
    | {
        single_block?: string | null | undefined;
        first_payment_confirmed?: boolean | undefined;
        credits: { available: number; reserved: number; consumed: number };
      }
    | null
    | undefined;
}): StudentBookingBlockReason | undefined {
  if (params.role !== 'student') return undefined;
  const { enrollmentStatus, onboardingStatus, options } = params;
  if (enrollmentStatus !== 'active' || options?.single_block === 'INVALID_STATE') {
    return 'INVALID_STATE';
  }
  if (onboardingStatus === 'awaiting_plan' || options?.single_block === 'ONBOARDING_INCOMPLETE') {
    return 'ONBOARDING_INCOMPLETE';
  }
  if (options && (options.credits.available < 1 || options.first_payment_confirmed === false)) {
    if (options.first_payment_confirmed !== false && options.credits.reserved > 0) {
      return 'ALL_CREDITS_RESERVED';
    }
    return 'INSUFFICIENT_CREDITS';
  }
  return undefined;
}

export function formatScheduleCreditBadge(
  availableCredits: number,
  reservedCredits: number,
): { label: string; isWarning: boolean } {
  const available = Math.max(0, Math.trunc(availableCredits));
  const reserved = Math.max(0, Math.trunc(reservedCredits));
  if (available === 0 && reserved > 0) {
    return { label: `${reserved} buổi đang giữ chỗ`, isWarning: false };
  }
  if (available === 0) {
    return { label: 'Còn 0 buổi', isWarning: true };
  }
  return { label: `Còn ${available} buổi`, isWarning: false };
}
