import { AppError } from '../../shared/errors/app-error';
export const HOUR_MS = 60 * 60 * 1000;
export const LESSON_MS = HOUR_MS;
export const MIN_ADVANCE_MS = 2 * HOUR_MS;
export const MAX_ADVANCE_MS = 30 * 24 * HOUR_MS;
export const REFUND_NOTICE_MS = 12 * HOUR_MS;
export function checkBookingTime(start: Date, now: Date): void {
  const delta = start.getTime() - now.getTime();
  if (delta < MIN_ADVANCE_MS || delta > MAX_ADVANCE_MS)
    throw new AppError(422, 'INVALID_BOOKING_TIME');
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
): 'release' | 'consume' {
  if (!studentAction) return 'release';
  const delta = start.getTime() - now.getTime();
  if (delta <= 0) throw new AppError(409, 'INVALID_STATE');
  if (delta >= REFUND_NOTICE_MS) return 'release';
  if (!acceptLate) throw new AppError(409, 'POLICY_CONFIRMATION_REQUIRED');
  return 'consume';
}
