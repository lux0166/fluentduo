export const VIETNAM_TIMEZONE = 'Asia/Ho_Chi_Minh';
export const VIETNAM_OFFSET = '+07:00';
export const DAY_MS = 86_400_000;
export const HOUR_MS = 60 * 60 * 1000;
export const LESSON_MS = HOUR_MS;
export const MAX_BOOKING_DAYS = 30;
export const LATE_NOTICE_MS = 12 * HOUR_MS;
export const MAX_STUDENT_RESCHEDULES = 2;
export const SERIES_MIN_WEEKS = 2;
export const SERIES_MAX_WEEKS = 12;
export const SERIES_WEEK_OPTIONS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export const COMMON_TIMEZONES = [
  'Asia/Ho_Chi_Minh',
  'Asia/Bangkok',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Australia/Sydney',
  'Europe/London',
  'Europe/Paris',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'UTC',
] as const;

const TIMEZONE_STORAGE_KEY = 'fluentduo:timezone';
const SUPPORTED_TZ_SET = new Set(
  typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [],
);

export function isValidTimezone(tz: string): boolean {
  if (!tz || tz.trim() !== tz) return false;
  if (SUPPORTED_TZ_SET.has(tz) || tz === 'Asia/Ho_Chi_Minh' || tz === 'UTC' || tz === 'Etc/UTC') {
    return true;
  }
  if (!tz.includes('/')) return false;
  try {
    const resolved = new Intl.DateTimeFormat('en-US', { timeZone: tz }).resolvedOptions().timeZone;
    return SUPPORTED_TZ_SET.has(resolved) || resolved === 'UTC';
  } catch {
    return false;
  }
}

export function listSupportedTimezones(): string[] {
  const merged = new Set<string>(COMMON_TIMEZONES);
  for (const tz of SUPPORTED_TZ_SET) {
    merged.add(tz);
  }
  return [...merged];
}

export function getUserTimezone(): string {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      const stored = globalThis.localStorage.getItem(TIMEZONE_STORAGE_KEY);
      if (stored && isValidTimezone(stored)) return stored;
    }
  } catch {
    // Ignore storage read restrictions.
  }
  return VIETNAM_TIMEZONE;
}

export function setUserTimezone(tz: string): void {
  if (!isValidTimezone(tz)) return;
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.setItem(TIMEZONE_STORAGE_KEY, tz);
    }
  } catch {
    // Ignore storage write restrictions.
  }
}

const dateKeyFormatters = new Map<string, Intl.DateTimeFormat>();
const weekdayFormatters = new Map<string, Intl.DateTimeFormat>();
const longFormatters = new Map<string, Intl.DateTimeFormat>();
const timeFormatters = new Map<string, Intl.DateTimeFormat>();
const calendarDayFormatters = new Map<string, Intl.DateTimeFormat>();
const tzOffsetFormatters = new Map<string, Intl.DateTimeFormat>();
const zonedPartsFormatters = new Map<string, Intl.DateTimeFormat>();

function getFormatter(
  cache: Map<string, Intl.DateTimeFormat>,
  tz: string,
  locale: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const safeTz = isValidTimezone(tz) ? tz : VIETNAM_TIMEZONE;
  let fmt = cache.get(safeTz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, { ...options, timeZone: safeTz });
    cache.set(safeTz, fmt);
  }
  return fmt;
}

function getZonedParts(date: Date, tz: string) {
  const fmt = getFormatter(zonedPartsFormatters, tz, 'en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = new Map(fmt.formatToParts(date).map((part) => [part.type, part.value]));
  const rawHour = Number(parts.get('hour') ?? '0');
  return {
    year: Number(parts.get('year') ?? '1970'),
    month: Number(parts.get('month') ?? '1'),
    day: Number(parts.get('day') ?? '1'),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(parts.get('minute') ?? '0'),
    second: Number(parts.get('second') ?? '0'),
  };
}

export function dateKeyInTimezone(value: string | Date = new Date(), tz = VIETNAM_TIMEZONE) {
  return getFormatter(dateKeyFormatters, tz, 'en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
}

export function midnightInTimezone(day: string, tz = VIETNAM_TIMEZONE): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return new Date(day + 'T00:00:00' + VIETNAM_OFFSET).toISOString();
  const year = Number(match[1]);
  const month = Number(match[2]);
  const d = Number(match[3]);
  const targetAsUtc = Date.UTC(year, month - 1, d, 0, 0, 0);
  let candidateMs = targetAsUtc;
  for (let pass = 0; pass < 3; pass += 1) {
    const obs = getZonedParts(new Date(candidateMs), tz);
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
  return new Date(candidateMs).toISOString();
}

export function fullDayInTimezone(value: string | Date, tz = VIETNAM_TIMEZONE) {
  return getFormatter(longFormatters, tz, 'vi-VN', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(
    new Date(
      value instanceof Date ? value : value.length === 10 ? midnightInTimezone(value, tz) : value,
    ),
  );
}

export function timeRangeInTimezone(start: string, end: string, tz = VIETNAM_TIMEZONE) {
  const fmt = getFormatter(timeFormatters, tz, 'vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return fmt.format(new Date(start)) + '–' + fmt.format(new Date(end));
}

export function timeLabelInTimezone(value: string, tz = VIETNAM_TIMEZONE) {
  return getFormatter(timeFormatters, tz, 'vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(value));
}

export function timezoneDisplayLabel(tz: string, at: Date = new Date()): string {
  const safeTz = isValidTimezone(tz) ? tz : VIETNAM_TIMEZONE;
  const fmt = getFormatter(tzOffsetFormatters, safeTz, 'en-GB', {
    timeZoneName: 'shortOffset',
  });
  const offset = fmt.formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT+7';
  if (safeTz === VIETNAM_TIMEZONE || safeTz === 'Asia/Saigon') {
    return `Giờ Việt Nam (${offset})`;
  }
  return `${safeTz} (${offset})`;
}

export function dateKey(value: string | Date = new Date()) {
  return dateKeyInTimezone(value, getUserTimezone());
}

export function shiftDay(day: string, offset: number) {
  return new Date(Date.parse(day + 'T00:00:00Z') + offset * DAY_MS).toISOString().slice(0, 10);
}

export function midnight(day: string) {
  return midnightInTimezone(day, getUserTimezone());
}

export function weekStart(day = dateKey()) {
  const weekday = new Date(day + 'T00:00:00Z').getUTCDay();
  return shiftDay(day, -((weekday + 6) % 7));
}

export function shortDay(value: string) {
  const day = value.length === 10 ? value : dateKey(value);
  return day.slice(8) + '/' + day.slice(5, 7);
}

export function dayWithWeekday(value: string) {
  const fmt = getFormatter(weekdayFormatters, getUserTimezone(), 'vi-VN', {
    weekday: 'long',
  });
  return fmt.format(new Date(value)) + ', ' + shortDay(value);
}

export function fullDay(value: string | Date) {
  return fullDayInTimezone(value, getUserTimezone());
}

export function timeRange(start: string, end: string) {
  return timeRangeInTimezone(start, end, getUserTimezone());
}

export function calendarDate(value: string | Date) {
  const tz = getUserTimezone();
  return getFormatter(calendarDayFormatters, tz, 'vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(
    new Date(
      value instanceof Date ? value : value.length === 10 ? midnightInTimezone(value, tz) : value,
    ),
  );
}

export function vietnamDateTime(localIso: string) {
  return Date.parse(localIso + VIETNAM_OFFSET);
}

export function localDateTimeInTimezone(localIso: string, tz: string = getUserTimezone()): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(localIso.trim());
  if (!match) return Number.NaN;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? '0');
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return Number.NaN;
  }
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const verifyCalendar = new Date(targetAsUtc);
  if (
    verifyCalendar.getUTCFullYear() !== year ||
    verifyCalendar.getUTCMonth() !== month - 1 ||
    verifyCalendar.getUTCDate() !== day
  ) {
    return Number.NaN;
  }
  const safeTz = isValidTimezone(tz) ? tz : VIETNAM_TIMEZONE;
  let candidateMs = targetAsUtc;
  for (let pass = 0; pass < 3; pass += 1) {
    const obs = getZonedParts(new Date(candidateMs), safeTz);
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
  return candidateMs;
}

export function defaultFutureDueLocal(
  daysAhead = 3,
  hour = 21,
  tz: string = getUserTimezone(),
  nowMs = Date.now(),
): string {
  const safeTz = isValidTimezone(tz) ? tz : VIETNAM_TIMEZONE;
  const safeDays = Number.isFinite(daysAhead) ? Math.max(1, Math.trunc(daysAhead)) : 3;
  const safeHour = Number.isFinite(hour) ? Math.max(0, Math.min(23, Math.trunc(hour))) : 21;
  const targetDay = shiftDay(dateKeyInTimezone(new Date(nowMs), safeTz), safeDays);
  const hh = String(safeHour).padStart(2, '0');
  return `${targetDay}T${hh}:00`;
}

export function timeLabel(value: string) {
  return timeLabelInTimezone(value, getUserTimezone());
}
