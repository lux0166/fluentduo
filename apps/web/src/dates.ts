export const VIETNAM_TIMEZONE = 'Asia/Ho_Chi_Minh';
export const VIETNAM_OFFSET = '+07:00';
export const DAY_MS = 86_400_000;
export const HOUR_MS = 60 * 60 * 1000;
export const LESSON_MS = HOUR_MS;
export const MAX_BOOKING_DAYS = 30;
export const LATE_NOTICE_MS = 12 * HOUR_MS;
export const MAX_STUDENT_RESCHEDULES = 2;
export const SERIES_MIN_WEEKS = 2;
export const SERIES_MAX_WEEKS = 4;
export const SERIES_WEEK_OPTIONS = [2, 3, 4] as const;

const timezone = VIETNAM_TIMEZONE;
const dayMs = DAY_MS;
const dateKeyFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: timezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const weekdayFormat = new Intl.DateTimeFormat('vi-VN', { timeZone: timezone, weekday: 'long' });
const longFormat = new Intl.DateTimeFormat('vi-VN', {
  timeZone: timezone,
  weekday: 'long',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const timeFormat = new Intl.DateTimeFormat('vi-VN', {
  timeZone: timezone,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function dateKey(value: string | Date = new Date()) {
  return dateKeyFormat.format(new Date(value));
}

export function shiftDay(day: string, offset: number) {
  return new Date(Date.parse(day + 'T00:00:00Z') + offset * dayMs).toISOString().slice(0, 10);
}

export function midnight(day: string) {
  return new Date(day + 'T00:00:00' + VIETNAM_OFFSET).toISOString();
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
  return weekdayFormat.format(new Date(value)) + ', ' + shortDay(value);
}

export function fullDay(value: string | Date) {
  return longFormat.format(
    new Date(value instanceof Date ? value : value.length === 10 ? midnight(value) : value),
  );
}

export function timeRange(start: string, end: string) {
  return timeFormat.format(new Date(start)) + '–' + timeFormat.format(new Date(end));
}

const calendarDayFormat = new Intl.DateTimeFormat('vi-VN', {
  timeZone: timezone,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

export function calendarDate(value: string | Date) {
  return calendarDayFormat.format(
    new Date(value instanceof Date ? value : value.length === 10 ? midnight(value) : value),
  );
}

export function vietnamDateTime(localIso: string) {
  return Date.parse(localIso + VIETNAM_OFFSET);
}

export function timeLabel(value: string) {
  return timeFormat.format(new Date(value));
}
