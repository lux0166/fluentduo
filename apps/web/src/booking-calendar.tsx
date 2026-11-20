import { fullDay, shiftDay } from './dates';

export function WeekDayGrid({
  start,
  day,
  today,
  limit,
  onSelect,
}: {
  start: string;
  day: string;
  today: string;
  limit: string;
  onSelect: (nextDay: string) => void;
}) {
  return (
    <div className="day-grid" aria-label="Ngày học">
      {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((label, index) => {
        const value = shiftDay(start, index);
        return (
          <button
            key={value}
            type="button"
            className="day-button"
            disabled={value < today || value > limit}
            aria-label={fullDay(value)}
            aria-pressed={day === value}
            onClick={() => onSelect(value)}
          >
            <span>{label}</span>
            <strong>{value.slice(8)}</strong>
          </button>
        );
      })}
    </div>
  );
}
