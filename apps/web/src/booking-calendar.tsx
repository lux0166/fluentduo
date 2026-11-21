import { fullDay, shiftDay } from './dates';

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
    <div className="day-grid" aria-label="Ngày học">
      {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((label, index) => {
        const value = shiftDay(start, index);
        const unavailable = disabled || value < today || value > limit;
        const count = !unavailable && slotCounts ? (slotCounts.get(value) ?? 0) : undefined;
        return (
          <button
            key={value}
            type="button"
            className="day-button"
            disabled={unavailable}
            aria-label={fullDay(value)}
            aria-description={count === undefined ? undefined : `${count} khung giờ trống`}
            aria-pressed={day === value}
            onClick={() => onSelect(value)}
          >
            <span>{label}</span>
            <strong>{value.slice(8)}</strong>
            {count !== undefined && <span aria-hidden="true">{count} giờ trống</span>}
          </button>
        );
      })}
    </div>
  );
}
