import { isSessionLogoutTransitionActive, registerSessionCacheClearer, request } from './api';
import type { Output } from './api';
import {
  DAY_MS,
  VIETNAM_TIMEZONE,
  fullDay,
  getUserTimezone,
  isValidTimezone,
  timeLabel,
} from './dates';
import { setLatestSchedulingPolicy } from './platform-policy';
export type Availability = Output<'/api/v1/teacher-availabilities/{id}'>;
type ScheduleLimits = Output<'/api/v1/scheduling/limits'>;

const PREVIEW_SLOT_WINDOW_MS = 14 * DAY_MS;

export function resolveSlotQueryRangeMs(
  limits: Partial<ScheduleLimits> | null | undefined,
): number {
  const maxRange = limits?.max_range_ms;
  if (typeof maxRange === 'number' && Number.isFinite(maxRange) && maxRange > 0) {
    return maxRange;
  }
  return PREVIEW_SLOT_WINDOW_MS;
}

const LIMITS_CACHE_TTL_MS = 60_000;
let cachedLimits: { value: ScheduleLimits; expiresAt: number } | undefined;
let limitsInFlight:
  | {
      promise: Promise<ScheduleLimits>;
      controller: AbortController;
      callers: number;
      generation: number;
    }
  | undefined;
let limitsCacheGeneration = 0;

export function invalidateScheduleLimitsCache() {
  limitsCacheGeneration += 1;
  cachedLimits = undefined;
  setLatestSchedulingPolicy(undefined);
  if (limitsInFlight) {
    limitsInFlight.controller.abort();
    limitsInFlight = undefined;
  }
}

registerSessionCacheClearer(invalidateScheduleLimitsCache);

async function loadScheduleLimitsAttempt(
  signal: AbortSignal,
  allowRetry: boolean,
): Promise<ScheduleLimits> {
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  if (cachedLimits && cachedLimits.expiresAt > Date.now()) {
    return cachedLimits.value;
  }
  let entry = limitsInFlight;
  if (!entry) {
    const generation = limitsCacheGeneration;
    const controller = new AbortController();
    const created = {
      controller,
      callers: 0,
      generation,
      promise: Promise.resolve(undefined as unknown as ScheduleLimits),
    };
    created.promise = request<ScheduleLimits>('/scheduling/limits', { signal: controller.signal })
      .then((value) => {
        if (limitsCacheGeneration === generation) {
          cachedLimits = { value, expiresAt: Date.now() + LIMITS_CACHE_TTL_MS };
          if (
            typeof value.min_advance_booking_hours === 'number' &&
            typeof value.max_booking_days === 'number' &&
            typeof value.refund_notice_hours === 'number' &&
            typeof value.reschedule_notice_hours === 'number' &&
            typeof value.max_student_reschedules === 'number' &&
            Array.isArray(value.allowed_meeting_hosts)
          ) {
            setLatestSchedulingPolicy({
              min_advance_booking_hours: value.min_advance_booking_hours,
              max_booking_days: value.max_booking_days,
              refund_notice_hours: value.refund_notice_hours,
              reschedule_notice_hours: value.reschedule_notice_hours,
              max_student_reschedules: value.max_student_reschedules,
              ...(typeof value.noshow_grace_minutes === 'number' &&
              Number.isFinite(value.noshow_grace_minutes) &&
              value.noshow_grace_minutes >= 0
                ? { noshow_grace_minutes: value.noshow_grace_minutes }
                : {}),
              allowed_meeting_hosts: value.allowed_meeting_hosts,
            });
          }
        }
        return value;
      })
      .finally(() => {
        if (limitsInFlight === created) limitsInFlight = undefined;
      });
    entry = created;
    limitsInFlight = entry;
  }
  entry.callers += 1;
  const activeEntry = entry;
  return new Promise<ScheduleLimits>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      activeEntry.callers = Math.max(0, activeEntry.callers - 1);
      if (activeEntry.callers === 0) {
        activeEntry.controller.abort();
        if (limitsInFlight === activeEntry) limitsInFlight = undefined;
      }
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    activeEntry.promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        if (
          allowRetry &&
          !signal.aborted &&
          !isSessionLogoutTransitionActive() &&
          limitsCacheGeneration !== activeEntry.generation
        ) {
          loadScheduleLimitsAttempt(signal, false).then(resolve, reject);
          return;
        }
        reject(error);
      },
    );
  });
}

export function loadScheduleLimits(signal: AbortSignal): Promise<ScheduleLimits> {
  return loadScheduleLimitsAttempt(signal, true);
}
export const availabilityFields = {
  starts_at: 'Chọn ngày và giờ bắt đầu hợp lệ.',
  ends_at: 'Chọn ngày và giờ kết thúc hợp lệ.',
};

export function validateMaxLessonsPerDay(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) {
    return 'Nhập số nguyên từ 1 đến 20, hoặc để trống nếu không giới hạn.';
  }
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 20) {
    return 'Số buổi tối đa mỗi ngày phải nằm trong khoảng từ 1 đến 20.';
  }
  return null;
}
const availabilityPartsFormatters = new Map<string, Intl.DateTimeFormat>();

function getZonedDateTimeParts(date: Date, tz: string) {
  const safeTz = isValidTimezone(tz) ? tz : VIETNAM_TIMEZONE;
  let fmt = availabilityPartsFormatters.get(safeTz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: safeTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    availabilityPartsFormatters.set(safeTz, fmt);
  }
  const map = new Map(fmt.formatToParts(date).map((part) => [part.type, part.value]));
  const rawHour = Number(map.get('hour') ?? '0');
  return {
    year: Number(map.get('year') ?? '1970'),
    month: Number(map.get('month') ?? '1'),
    day: Number(map.get('day') ?? '1'),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(map.get('minute') ?? '0'),
    second: Number(map.get('second') ?? '0'),
  };
}

export function localDateTimeToIsoInTimezone(
  localDateTime: string,
  tz: string = getUserTimezone(),
): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(
    localDateTime.trim(),
  );
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;
  const ms = match[7] ? Number(match[7].padEnd(3, '0')) : 0;
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  const safeTz = isValidTimezone(tz) ? tz : VIETNAM_TIMEZONE;
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  let candidateMs = targetAsUtc;
  for (let pass = 0; pass < 3; pass += 1) {
    const obs = getZonedDateTimeParts(new Date(candidateMs), safeTz);
    const observedAsUtc = Date.UTC(
      obs.year,
      obs.month - 1,
      obs.day,
      obs.hour,
      obs.minute,
      obs.second,
      ms,
    );
    const diff = observedAsUtc - targetAsUtc;
    if (diff === 0) break;
    candidateMs -= diff;
  }
  return new Date(candidateMs).toISOString();
}

export function localAvailabilityTime(value: string, tz: string = getUserTimezone()) {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return '';
  const parts = getZonedDateTimeParts(new Date(ms), tz);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const msRem = ((ms % 1000) + 1000) % 1000;
  const base = `${String(parts.year).padStart(4, '0')}-${pad2(parts.month)}-${pad2(parts.day)}T${pad2(parts.hour)}:${pad2(parts.minute)}`;
  if (msRem > 0) {
    return `${base}:${pad2(parts.second)}.${String(msRem).padStart(3, '0')}`;
  }
  if (parts.second > 0) {
    return `${base}:${pad2(parts.second)}`;
  }
  return base;
}
export function availabilityTimeLabel(value: string) {
  return fullDay(value) + ' · ' + timeLabel(value);
}
export function availabilityInput(
  values: { starts_at: string; ends_at: string },
  limits: Pick<ScheduleLimits, 'min_availability_ms' | 'max_range_ms'>,
  initial?: Availability | undefined,
  tz: string = getUserTimezone(),
) {
  const errors: Record<string, string> = {};
  const startIso = localDateTimeToIsoInTimezone(values.starts_at, tz);
  const endIso = localDateTimeToIsoInTimezone(values.ends_at, tz);
  const start = startIso ? Date.parse(startIso) : Number.NaN;
  const end = endIso ? Date.parse(endIso) : Number.NaN;
  if (!Number.isFinite(start)) errors.starts_at = availabilityFields.starts_at;
  if (!Number.isFinite(end)) errors.ends_at = availabilityFields.ends_at;
  else if (Number.isFinite(start) && end <= start)
    errors.ends_at = 'Giờ kết thúc phải sau giờ bắt đầu.';
  else if (Number.isFinite(start) && end - start < limits.min_availability_ms)
    errors.ends_at =
      'Khoảng giờ rảnh phải dài ít nhất ' + limits.min_availability_ms / 60_000 + ' phút.';
  else if (end - start > limits.max_range_ms)
    errors.ends_at =
      'Khoảng giờ rảnh không được dài quá ' + limits.max_range_ms / DAY_MS + ' ngày.';
  const body = Object.keys(errors).length
    ? undefined
    : {
        starts_at:
          initial && values.starts_at === localAvailabilityTime(initial.starts_at, tz)
            ? initial.starts_at
            : (startIso ?? new Date(start).toISOString()),
        ends_at:
          initial && values.ends_at === localAvailabilityTime(initial.ends_at, tz)
            ? initial.ends_at
            : (endIso ?? new Date(end).toISOString()),
      };
  return { errors, body };
}
