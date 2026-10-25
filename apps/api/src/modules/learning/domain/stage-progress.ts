import type { StageRow } from './stage-model';
import { AppError } from '../../../shared/errors/app-error';

export function summarizeStages(rows: readonly StageRow[], now: Date) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now);
  const items = rows.map((row) => ({
    ...row,
    overdue: row.status !== 'completed' && row.target_date !== null && row.target_date < today,
  }));
  const completed = items.filter((row) => row.status === 'completed').length;
  const inProgress = items.filter((row) => row.status === 'in_progress').length;
  const overdue = items.filter((row) => row.overdue).length;
  return {
    as_of_date: today,
    timezone: 'Asia/Ho_Chi_Minh' as const,
    items,
    summary: {
      total: items.length,
      completed,
      in_progress: inProgress,
      not_started: items.length - completed - inProgress,
      overdue,
      completion_percent: items.length ? Math.round((completed / items.length) * 10000) / 100 : 0,
    },
    recommendation:
      completed === items.length && items.length > 0
        ? ('review_goals' as const)
        : overdue
          ? ('review_pace' as const)
          : ('continue_plan' as const),
  };
}
export function shiftTargetDate(date: string | null, days: number): string | null {
  if (date === null) return null;
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  if (shifted.getUTCFullYear() > 9999) throw new AppError(422, 'TARGET_DATE_OUT_OF_RANGE');
  return shifted.toISOString().slice(0, 10);
}
