import { AppError } from '../../shared/errors/app-error';
export const HOUR_MS = 60 * 60 * 1000;
export const LESSON_MS = HOUR_MS;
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
export const SERIES_MAX_WEEKS = 4;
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

export function vietnamDayBounds(date: string): { dayStartUtc: Date; dayEndUtc: Date } {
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
  const dayStartUtc = new Date(`${date}T00:00:00.000+07:00`);
  return {
    dayStartUtc,
    dayEndUtc: new Date(dayStartUtc.getTime() + 24 * HOUR_MS),
  };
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
    default_weeks: SERIES_MAX_WEEKS,
    week_options: Array.from(
      { length: SERIES_MAX_WEEKS - SERIES_MIN_WEEKS + 1 },
      (_, index) => SERIES_MIN_WEEKS + index,
    ),
  };
}
export function maxBookableSeriesItems(creditsAvailable: number, weeks: number) {
  return Math.min(creditsAvailable, weeks);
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
): void {
  if (
    start < windowStart ||
    end > windowEnd ||
    (start.getTime() - windowStart.getTime()) % LESSON_MS !== 0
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
export function vietnamDateTimeParts(date: Date): { weekday: number; localTime: string } {
  const vn = new Date(date.getTime() + VIETNAM_OFFSET_MS);
  const hour = String(vn.getUTCHours()).padStart(2, '0');
  const minute = String(vn.getUTCMinutes()).padStart(2, '0');
  return { weekday: vn.getUTCDay(), localTime: `${hour}:${minute}` };
}
export function buildWeeklySeriesDates(
  anchorStart: Date,
  weeks: number,
): { weekIndex: number; startsAt: Date; endsAt: Date }[] {
  if (!Number.isInteger(weeks) || weeks < SERIES_MIN_WEEKS || weeks > SERIES_MAX_WEEKS)
    throw new AppError(422, 'INVALID_SERIES_CADENCE');
  return Array.from({ length: weeks }, (_, index) => {
    const startsAt = new Date(anchorStart.getTime() + index * WEEK_MS);
    return { weekIndex: index + 1, startsAt, endsAt: new Date(startsAt.getTime() + LESSON_MS) };
  });
}
export function validateWeeklySeriesItems(
  anchorStart: Date,
  weeksRequested: number,
  items: readonly { week_index: number; starts_at: string }[],
  now: Date,
  policyConfig?: SchedulingPolicyConfig,
): void {
  if (
    !Number.isInteger(weeksRequested) ||
    weeksRequested < SERIES_MIN_WEEKS ||
    weeksRequested > SERIES_MAX_WEEKS ||
    items.length < SERIES_MIN_WEEKS ||
    items.length > weeksRequested
  )
    throw new AppError(422, 'INVALID_SERIES_CADENCE');
  const seen = new Set<number>();
  for (const item of items) {
    if (
      !Number.isInteger(item.week_index) ||
      item.week_index < 1 ||
      item.week_index > weeksRequested ||
      seen.has(item.week_index)
    )
      throw new AppError(422, 'INVALID_SERIES_CADENCE');
    seen.add(item.week_index);
    const start = new Date(item.starts_at);
    const expected = anchorStart.getTime() + (item.week_index - 1) * WEEK_MS;
    if (start.getTime() !== expected) throw new AppError(422, 'INVALID_SERIES_CADENCE');
    checkBookingTime(start, now, policyConfig);
  }
}
