import { fullDay, shiftDay } from './dates';
import { cn } from './lib/utils';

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
