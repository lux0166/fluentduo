import {
  dateKeyInTimezone,
  fullDay,
  getUserTimezone,
  HOUR_MS,
  midnightInTimezone,
  shiftDay,
} from './dates';
import { cn } from './lib/utils';

const MIDNIGHT_CROSSING_PAD_MS = 2 * HOUR_MS;

/**
 * Query a 7-day slot window with a +2h safety pad past Sunday 24:00 so lessons
 * starting late Sunday night (e.g. 23:30–00:30) are never clipped by backend ends_at <= to.
 */
export function buildWeekSlotQueryWindow(
  weekStartIso: string,
  tz: string = getUserTimezone(),
): { from: string; to: string } {
  const from = midnightInTimezone(weekStartIso, tz);
  const nextWeekStartMs = Date.parse(midnightInTimezone(shiftDay(weekStartIso, 7), tz));
  const to = new Date(nextWeekStartMs + MIDNIGHT_CROSSING_PAD_MS).toISOString();
  return { from, to };
}

/** Count slots per calendar day strictly within [weekStartIso..weekStartIso+6] and [today..limit]. */
export function countWeekSlotsByDay<T extends { starts_at: string }>(
  slots: readonly T[],
  weekStartIso: string,
  today: string,
  limit: string,
  tz: string = getUserTimezone(),
): Map<string, number> {
  const counts = new Map<string, number>();
  const weekEndIso = shiftDay(weekStartIso, 6);
  for (const item of slots) {
    const day = dateKeyInTimezone(item.starts_at, tz);
    if (day < weekStartIso || day > weekEndIso) continue;
    if (day < today || day > limit) continue;
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  return counts;
}

export function WeekDayGrid({
  start,
  day,
  today,
  limit,
  onSelect,
  slotCounts,
  disabled = false,
}: {
  start: string;
  day: string;
  today: string;
  limit: string;
  onSelect: (nextDay: string) => void;
  disabled?: boolean;
  slotCounts?: ReadonlyMap<string, number> | undefined;
}) {
  return (
    <div className="day-grid my-3 grid grid-cols-4 gap-1.5 sm:grid-cols-7" aria-label="Ngày học">
      {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((label, index) => {
        const value = shiftDay(start, index);
        const unavailable = disabled || value < today || value > limit;
        const count = !unavailable && slotCounts ? (slotCounts.get(value) ?? 0) : undefined;
        const selected = day === value;
        return (
          <button
            key={value}
            type="button"
            disabled={unavailable}
            aria-label={fullDay(value)}
            aria-description={count === undefined ? undefined : `${count} khung giờ trống`}
            aria-pressed={selected}
            onClick={() => onSelect(value)}
            className={cn(
              'day-button flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg border px-1.5 py-2 text-center transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-45',
              selected
                ? 'border-transparent bg-primary text-primary-foreground shadow-xs'
                : 'border-input bg-card text-foreground hover:bg-accent',
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                'text-[0.6875rem] font-medium',
                selected ? 'text-primary-foreground/85' : 'text-muted-foreground',
              )}
            >
              {label}
            </span>
            <strong className="text-sm font-bold leading-none tabular-nums">
              {value.slice(8)}
            </strong>
            {count !== undefined && (
              <span
                aria-hidden="true"
                className={cn(
                  'text-[0.6875rem] font-medium tabular-nums',
                  selected ? 'text-primary-foreground/85' : 'text-muted-foreground',
                )}
              >
                {count} giờ trống
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
