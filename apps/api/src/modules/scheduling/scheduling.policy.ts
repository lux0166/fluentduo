import { AppError } from '../../shared/errors/app-error';
export const HOUR_MS = 60 * 60 * 1000;
export const LESSON_MS = HOUR_MS;
export const VALID_LESSON_DURATIONS = [25, 30, 45, 50, 60, 90] as const;
export const MIN_AVAILABILITY_MINUTES = 25;
export const MIN_AVAILABILITY_MS = MIN_AVAILABILITY_MINUTES * 60 * 1000;
export type LessonDurationMinutes = (typeof VALID_LESSON_DURATIONS)[number];

export function gcdInt(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

export function isValidLessonDuration(minutes: number): minutes is LessonDurationMinutes {
  return (VALID_LESSON_DURATIONS as readonly number[]).includes(minutes);
}

const SUPPORTED_IANA_TIMEZONES = new Set(Intl.supportedValuesOf('timeZone'));
const TZ_PARTS_FORMATTERS = new Map<string, Intl.DateTimeFormat>();
const TZ_DISPLAY_FORMATTERS = new Map<string, Intl.DateTimeFormat>();

export function isValidIanaTimezone(timezone: string): boolean {
  if (!timezone || timezone.trim() !== timezone) return false;
  if (SUPPORTED_IANA_TIMEZONES.has(timezone) || timezone === 'UTC' || timezone === 'Etc/UTC') {
    return true;
  }
  if (!timezone.includes('/')) return false;
  try {
    const resolved = new Intl.DateTimeFormat('en-US', { timeZone: timezone }).resolvedOptions()
      .timeZone;
    return SUPPORTED_IANA_TIMEZONES.has(resolved) || resolved === 'UTC';
  } catch {
    return false;
  }
}

function getTzPartsFormatter(timezone: string): Intl.DateTimeFormat {
  let formatter = TZ_PARTS_FORMATTERS.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    TZ_PARTS_FORMATTERS.set(timezone, formatter);
  }
  return formatter;
}

function getTzDisplayFormatter(timezone: string): Intl.DateTimeFormat {
  let formatter = TZ_DISPLAY_FORMATTERS.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'shortOffset',
    });
    TZ_DISPLAY_FORMATTERS.set(timezone, formatter);
  }
  return formatter;
}

function parseCalendarDate(date: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new AppError(422, 'INVALID_TIME_RANGE');
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new AppError(422, 'INVALID_TIME_RANGE');
  }
  return { year, month, day };
}

export function shiftCalendarDate(date: string, deltaDays: number): string {
  const { year, month, day } = parseCalendarDate(date);
  return new Date(Date.UTC(year, month - 1, day + deltaDays)).toISOString().slice(0, 10);
}

function formatZonedParts(date: Date, timezone: string) {
  const parts = new Map(
    getTzPartsFormatter(timezone)
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  const year = Number(parts.get('year') ?? '1970');
  const month = Number(parts.get('month') ?? '1');
  const day = Number(parts.get('day') ?? '1');
  const rawHour = Number(parts.get('hour') ?? '0');
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(parts.get('minute') ?? '0');
  const second = Number(parts.get('second') ?? '0');
  return { year, month, day, hour, minute, second };
}

/** Convert a wall-clock date + time (HH:MM or HH:MM:SS) in an IANA timezone to a UTC Date, handling DST transitions. */
export function localDateTimeToUtc(date: string, localTime: string, ianaTz: string): Date {
  if (!isValidIanaTimezone(ianaTz)) throw new AppError(422, 'INVALID_TIME_RANGE');
  const { year, month, day } = parseCalendarDate(date);
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(localTime);
  if (!timeMatch) throw new AppError(422, 'INVALID_TIME_RANGE');
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = Number(timeMatch[3] ?? '0');

  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  let candidateMs = targetAsUtc;
  for (let pass = 0; pass < 3; pass += 1) {
    const obs = formatZonedParts(new Date(candidateMs), ianaTz);
    const observedAsUtc = Date.UTC(
      obs.year,
      obs.month - 1,
      obs.day,
      obs.hour,
      obs.minute,
      obs.second,
    );
    const diff = observedAsUtc - targetAsUtc;
    if (diff === 0) break;
    candidateMs -= diff;
  }
  return new Date(candidateMs);
}
export const NO_SHOW_GRACE_MS = 15 * 60 * 1000;
export const TEACHER_NOSHOW_REPORT_WINDOW_MS = 24 * HOUR_MS;
export const DISPUTE_WINDOW_MS = 7 * 24 * HOUR_MS;
export const DISPUTE_REASON_CODES = [
  'teacher_absent',
  'technical_issue',
  'wrong_attendance',
  'short_lesson',
  'other',
] as const;
export const DISPUTE_STATUSES = [
  'open',
  'under_review',
  'resolved_refund',
  'resolved_upheld',
  'dismissed',
] as const;
export const DISPUTE_OUTCOMES = [
  'upheld',
  'dismissed',
  'refund_credit',
  'grant_bonus_credit',
] as const;
export const DISPUTE_DESCRIPTION_MAX_LENGTH = 4000;
export const DISPUTE_RESOLUTION_NOTE_MAX_LENGTH = 2000;
export const MIN_ADVANCE_MS = 2 * HOUR_MS;
export const MAX_ADVANCE_MS = 30 * 24 * HOUR_MS;
export const REFUND_NOTICE_MS = 12 * HOUR_MS;
export const RESCHEDULE_NOTICE_MS = REFUND_NOTICE_MS;
export const MAX_STUDENT_RESCHEDULES = 2;
export const SERIES_MIN_WEEKS = 2;
export const SERIES_DEFAULT_WEEKS = 4;
export const SERIES_MAX_WEEKS = 12;
export const SERIES_MAX_ITEMS = SERIES_MAX_WEEKS * 7;
export const LESSON_REASON_MAX_LENGTH = 1000;
export const WEEK_MS = 7 * 24 * HOUR_MS;
export const MAX_BATCH_SLOTS = 60;
export const MAX_BATCH_HORIZON_MS = 56 * 24 * HOUR_MS;
export const VIETNAM_OFFSET_MS = 7 * HOUR_MS;
export const MINUTE_MS = 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

export interface SchedulingPolicyConfig {
  minAdvanceBookingHours?: number | undefined;
  maxBookingDays?: number | undefined;
  refundNoticeHours?: number | undefined;
  rescheduleNoticeHours?: number | undefined;
  maxStudentReschedules?: number | undefined;
  noshowGraceMinutes?: number | undefined;
}

export function resolveSchedulingPolicyMs(policyConfig?: SchedulingPolicyConfig) {
  return {
    minAdvanceMs:
      policyConfig?.minAdvanceBookingHours !== undefined
        ? policyConfig.minAdvanceBookingHours * HOUR_MS
        : MIN_ADVANCE_MS,
    maxAdvanceMs:
      policyConfig?.maxBookingDays !== undefined
        ? policyConfig.maxBookingDays * DAY_MS
        : MAX_ADVANCE_MS,
    refundNoticeMs:
      policyConfig?.refundNoticeHours !== undefined
        ? policyConfig.refundNoticeHours * HOUR_MS
        : REFUND_NOTICE_MS,
    rescheduleNoticeMs:
      policyConfig?.rescheduleNoticeHours !== undefined
        ? policyConfig.rescheduleNoticeHours * HOUR_MS
        : RESCHEDULE_NOTICE_MS,
    maxStudentReschedules: policyConfig?.maxStudentReschedules ?? MAX_STUDENT_RESCHEDULES,
    noshowGraceMs:
      policyConfig?.noshowGraceMinutes !== undefined
        ? policyConfig.noshowGraceMinutes * MINUTE_MS
        : NO_SHOW_GRACE_MS,
  };
}

export function dayBoundsInTimezone(
  date: string,
  ianaTz: string,
): { dayStartUtc: Date; dayEndUtc: Date } {
  parseCalendarDate(date);
  if (!isValidIanaTimezone(ianaTz)) throw new AppError(422, 'INVALID_TIME_RANGE');
  const dayStartUtc = localDateTimeToUtc(date, '00:00:00', ianaTz);
  const nextDate = shiftCalendarDate(date, 1);
  const dayEndUtc = localDateTimeToUtc(nextDate, '00:00:00', ianaTz);
  return { dayStartUtc, dayEndUtc };
}

export function vietnamDayBounds(date: string): { dayStartUtc: Date; dayEndUtc: Date } {
  return dayBoundsInTimezone(date, 'Asia/Ho_Chi_Minh');
}
export function bookingWindow(now: Date, policyConfig?: SchedulingPolicyConfig) {
  const { minAdvanceMs, maxAdvanceMs } = resolveSchedulingPolicyMs(policyConfig);
  return {
    earliest: new Date(now.getTime() + minAdvanceMs),
    latest: new Date(now.getTime() + maxAdvanceMs),
  };
}

export function weeklyBookingOptions() {
  return {
    min_weeks: SERIES_MIN_WEEKS,
    max_weeks: SERIES_MAX_WEEKS,
    default_weeks: SERIES_DEFAULT_WEEKS,
    week_options: Array.from(
      { length: SERIES_MAX_WEEKS - SERIES_MIN_WEEKS + 1 },
      (_, index) => SERIES_MIN_WEEKS + index,
    ),
  };
}
export function maxBookableSeriesItems(creditsAvailable: number, totalSlots: number) {
  return Math.min(creditsAvailable, totalSlots);
}
export function seriesEffectiveMaxAdvanceMs(
  weeks: number,
  policyConfig?: SchedulingPolicyConfig,
): number {
  const { maxAdvanceMs } = resolveSchedulingPolicyMs(policyConfig);
  if (weeks > SERIES_DEFAULT_WEEKS) {
    return Math.max(maxAdvanceMs, weeks * WEEK_MS + DAY_MS);
  }
  return maxAdvanceMs;
}
export function checkBookingTime(
  start: Date,
  now: Date,
  policyConfig?: SchedulingPolicyConfig,
): void {
  const { minAdvanceMs, maxAdvanceMs } = resolveSchedulingPolicyMs(policyConfig);
  const delta = start.getTime() - now.getTime();
  if (delta < minAdvanceMs || delta > maxAdvanceMs) throw new AppError(422, 'INVALID_BOOKING_TIME');
}
export function checkAvailabilitySlot(
  start: Date,
  end: Date,
  windowStart: Date,
  windowEnd: Date,
  durationMinutes = 60,
  bufferMinutes = 0,
): void {
  const durationMs = durationMinutes * MINUTE_MS;
  const alignmentStepMs =
    bufferMinutes > 0 ? gcdInt(durationMinutes, bufferMinutes) * MINUTE_MS : durationMs;
  if (
    end.getTime() - start.getTime() !== durationMs ||
    start < windowStart ||
    end > windowEnd ||
    (start.getTime() - windowStart.getTime()) % alignmentStepMs !== 0
  )
    throw new AppError(422, 'OUTSIDE_AVAILABILITY');
}
export function cancellationKind(
  studentAction: boolean,
  start: Date,
  now: Date,
  acceptLate: boolean,
  policyConfig?: SchedulingPolicyConfig,
): 'release' | 'consume' {
  if (!studentAction) return 'release';
  const { refundNoticeMs } = resolveSchedulingPolicyMs(policyConfig);
  const delta = start.getTime() - now.getTime();
  if (delta <= 0) throw new AppError(409, 'INVALID_STATE');
  if (delta >= refundNoticeMs) return 'release';
  if (!acceptLate) throw new AppError(409, 'POLICY_CONFIRMATION_REQUIRED');
  return 'consume';
}
export function checkCompletionTime(
  attendance: 'attended' | 'no_show',
  startsAt: Date,
  endsAt: Date,
  now: Date,
  policyConfig?: SchedulingPolicyConfig,
): void {
  const { noshowGraceMs } = resolveSchedulingPolicyMs(policyConfig);
  const earliest = attendance === 'no_show' ? new Date(startsAt.getTime() + noshowGraceMs) : endsAt;
  if (now < earliest) throw new AppError(409, 'TOO_EARLY');
}
export function checkTeacherNoShowReportWindow(
  isAdmin: boolean,
  startsAt: Date,
  now: Date,
  policyConfig?: SchedulingPolicyConfig,
): void {
  if (isAdmin) return;
  const { noshowGraceMs } = resolveSchedulingPolicyMs(policyConfig);
  const earliest = startsAt.getTime() + noshowGraceMs;
  if (now.getTime() < earliest) throw new AppError(409, 'TOO_EARLY');
  if (now.getTime() > earliest + TEACHER_NOSHOW_REPORT_WINDOW_MS) {
    throw new AppError(409, 'DISPUTE_WINDOW_CLOSED');
  }
}
export function checkDisputeWindow(endsAt: Date, now: Date): void {
  if (now.getTime() > endsAt.getTime() + DISPUTE_WINDOW_MS) {
    throw new AppError(409, 'DISPUTE_WINDOW_CLOSED');
  }
}
export function checkRescheduleAllowed(
  input: {
    isStaff: boolean;
    oldStartsAt: Date;
    now: Date;
    rescheduleCount: number;
  },
  policyConfig?: SchedulingPolicyConfig,
): void {
  if (input.isStaff) return;
  const { maxStudentReschedules, rescheduleNoticeMs } = resolveSchedulingPolicyMs(policyConfig);
  if (input.rescheduleCount >= maxStudentReschedules)
    throw new AppError(409, 'RESCHEDULE_LIMIT_REACHED');
  if (input.oldStartsAt.getTime() - input.now.getTime() < rescheduleNoticeMs)
    throw new AppError(409, 'RESCHEDULE_WINDOW_CLOSED');
}
export function dateTimePartsInTimezone(
  date: Date,
  ianaTz: string,
): { dateKey: string; weekday: number; localTime: string } {
  if (!isValidIanaTimezone(ianaTz)) throw new AppError(422, 'INVALID_TIME_RANGE');
  const obs = formatZonedParts(date, ianaTz);
  const yearStr = String(obs.year).padStart(4, '0');
  const monthStr = String(obs.month).padStart(2, '0');
  const dayStr = String(obs.day).padStart(2, '0');
  const hourStr = String(obs.hour).padStart(2, '0');
  const minStr = String(obs.minute).padStart(2, '0');
  const weekday = new Date(Date.UTC(obs.year, obs.month - 1, obs.day)).getUTCDay();
  return {
    dateKey: `${yearStr}-${monthStr}-${dayStr}`,
    weekday,
    localTime: `${hourStr}:${minStr}`,
  };
}

export function formatLessonTimeInTimezone(startsAt: Date | string, ianaTz: string): string {
  const tz = isValidIanaTimezone(ianaTz) ? ianaTz : 'Asia/Ho_Chi_Minh';
  const date = startsAt instanceof Date ? startsAt : new Date(startsAt);
  const parts = new Map(
    getTzDisplayFormatter(tz)
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  const rawHour = parts.get('hour') ?? '00';
  const hour = rawHour === '24' ? '00' : rawHour;
  const minute = parts.get('minute') ?? '00';
  const day = parts.get('day') ?? '01';
  const month = parts.get('month') ?? '01';
  const year = parts.get('year') ?? '1970';
  const offset = parts.get('timeZoneName') ?? 'GMT+7';
  return `${hour}:${minute} ${day}/${month}/${year} (${offset})`;
}

export function vietnamDateTimeParts(date: Date): { weekday: number; localTime: string } {
  const { weekday, localTime } = dateTimePartsInTimezone(date, 'Asia/Ho_Chi_Minh');
  return { weekday, localTime };
}

export function normalizeSeriesWeekdays(
  anchorStart: Date,
  ianaTz = 'Asia/Ho_Chi_Minh',
  weekdays?: readonly number[],
): number[] {
  const tz = isValidIanaTimezone(ianaTz) ? ianaTz : 'Asia/Ho_Chi_Minh';
  const { weekday: anchorWeekday } = dateTimePartsInTimezone(anchorStart, tz);
  if (!weekdays || weekdays.length === 0) return [anchorWeekday];
  const unique = [...new Set(weekdays)];
  for (const wd of unique) {
    if (!Number.isInteger(wd) || wd < 0 || wd > 6) {
      throw new AppError(422, 'INVALID_SERIES_CADENCE');
    }
  }
  if (!unique.includes(anchorWeekday)) {
    throw new AppError(422, 'INVALID_SERIES_CADENCE');
  }
  return unique.sort((a, b) => ((a - anchorWeekday + 7) % 7) - ((b - anchorWeekday + 7) % 7));
}

export function buildWeeklySeriesDates(
  anchorStart: Date,
  weeks: number,
  durationMinutes = 60,
  ianaTz = 'Asia/Ho_Chi_Minh',
  weekdays?: readonly number[],
): { weekIndex: number; startsAt: Date; endsAt: Date }[] {
  if (!Number.isInteger(weeks) || weeks < SERIES_MIN_WEEKS || weeks > SERIES_MAX_WEEKS)
    throw new AppError(422, 'INVALID_SERIES_CADENCE');
  const tz = isValidIanaTimezone(ianaTz) ? ianaTz : 'Asia/Ho_Chi_Minh';
  const obs = formatZonedParts(anchorStart, tz);
  const anchorDateKey = `${String(obs.year).padStart(4, '0')}-${String(obs.month).padStart(2, '0')}-${String(obs.day).padStart(2, '0')}`;
  const anchorLocalTime = `${String(obs.hour).padStart(2, '0')}:${String(obs.minute).padStart(2, '0')}:${String(obs.second).padStart(2, '0')}`;
  const anchorWeekday = new Date(Date.UTC(obs.year, obs.month - 1, obs.day)).getUTCDay();
  const normalizedWeekdays = normalizeSeriesWeekdays(anchorStart, tz, weekdays);
  const durationMs = durationMinutes * MINUTE_MS;
  const subSecMs = anchorStart.getUTCMilliseconds();

  const dates: { weekIndex: number; startsAt: Date; endsAt: Date }[] = [];
  let seq = 1;
  for (let weekOffset = 0; weekOffset < weeks; weekOffset += 1) {
    for (const wd of normalizedWeekdays) {
      const dayDelta = weekOffset * 7 + ((wd - anchorWeekday + 7) % 7);
      const targetDate = shiftCalendarDate(anchorDateKey, dayDelta);
      const baseUtc = localDateTimeToUtc(targetDate, anchorLocalTime, tz);
      const startsAt = subSecMs ? new Date(baseUtc.getTime() + subSecMs) : baseUtc;
      dates.push({
        weekIndex: seq,
        startsAt,
        endsAt: new Date(startsAt.getTime() + durationMs),
      });
      seq += 1;
    }
  }
  return dates;
}

export function validateWeeklySeriesItems(
  anchorStart: Date,
  weeksRequested: number,
  items: readonly { week_index: number; starts_at: string }[],
  now: Date,
  policyConfig?: SchedulingPolicyConfig,
  ianaTz = 'Asia/Ho_Chi_Minh',
  weekdays?: readonly number[],
): void {
  const expectedSlots = buildWeeklySeriesDates(anchorStart, weeksRequested, 60, ianaTz, weekdays);
  if (items.length < SERIES_MIN_WEEKS || items.length > expectedSlots.length)
    throw new AppError(422, 'INVALID_SERIES_CADENCE');
  const expectedByIndex = new Map(
    expectedSlots.map((slot) => [slot.weekIndex, slot.startsAt.getTime()]),
  );
  const { minAdvanceMs } = resolveSchedulingPolicyMs(policyConfig);
  const maxAdvanceMs = seriesEffectiveMaxAdvanceMs(weeksRequested, policyConfig);
  const seen = new Set<number>();
  for (const item of items) {
    if (
      !Number.isInteger(item.week_index) ||
      !expectedByIndex.has(item.week_index) ||
      seen.has(item.week_index)
    )
      throw new AppError(422, 'INVALID_SERIES_CADENCE');
    seen.add(item.week_index);
    const start = new Date(item.starts_at);
    const expected = expectedByIndex.get(item.week_index);
    if (start.getTime() !== expected) throw new AppError(422, 'INVALID_SERIES_CADENCE');
    const delta = start.getTime() - now.getTime();
    if (delta < minAdvanceMs || delta > maxAdvanceMs) {
      throw new AppError(422, 'INVALID_BOOKING_TIME');
    }
  }
}
