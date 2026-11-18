import type { StageRow } from './stage-model';
import { shiftCalendarDate, suggestedAdaptationMode, vietnamDate } from './adaptive-plan-policy';

export interface StageSummaryContext {
  priorCompletedCount?: number;
  hasSkillGap?: boolean;
}

export function summarizeStages(
  rows: readonly StageRow[],
  now: Date,
  context: StageSummaryContext = {},
) {
  const today = vietnamDate(now);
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
    prior_completed_count: context.priorCompletedCount ?? 0,
    suggested_mode: suggestedAdaptationMode({
      total: items.length,
      completed,
      overdue,
      hasSkillGap: context.hasSkillGap ?? false,
    }),
  };
}
export function shiftTargetDate(date: string | null, days: number): string | null {
  if (date === null) return null;
  return shiftCalendarDate(date, days);
}
