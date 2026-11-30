import type { StageRow } from './stage-model';
import { shiftCalendarDate, suggestedAdaptationMode, vietnamDate } from './adaptive-plan-policy';

export type LearningPaceStatus = 'fast' | 'on_track' | 'slow' | 'insufficient_data';

export interface LearningPace {
  on_time_completed: number;
  late_completed: number;
  status: LearningPaceStatus;
}

export interface StageSummaryContext {
  priorCompletedCount?: number;
  hasSkillGap?: boolean;
}

function computeLearningPace(rows: readonly StageRow[], overdue: number): LearningPace {
  let onTimeCompleted = 0;
  let earlyCompleted = 0;
  let lateCompleted = 0;
  for (const row of rows) {
    if (row.status !== 'completed' || row.target_date === null || row.updated_at === null) continue;
    const completedAt = row.updated_at instanceof Date ? row.updated_at : new Date(row.updated_at);
    if (!Number.isFinite(completedAt.getTime())) continue;
    const completedDateVn = vietnamDate(completedAt);
    if (completedDateVn <= row.target_date) {
      onTimeCompleted++;
      if (completedDateVn < row.target_date) earlyCompleted++;
    } else {
      lateCompleted++;
    }
  }
  let status: LearningPaceStatus;
  if (onTimeCompleted + lateCompleted === 0) {
    status = overdue > 0 ? 'slow' : 'insufficient_data';
  } else if (overdue > 0 || lateCompleted > onTimeCompleted) {
    status = 'slow';
  } else if (lateCompleted === 0 && earlyCompleted > 0) {
    status = 'fast';
  } else {
    status = 'on_track';
  }
  return {
    on_time_completed: onTimeCompleted,
    late_completed: lateCompleted,
    status,
  };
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
  const learningPace = computeLearningPace(rows, overdue);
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
      onTimeCompleted: learningPace.on_time_completed,
      lateCompleted: learningPace.late_completed,
    }),
    learning_pace: learningPace,
  };
}
export function shiftTargetDate(date: string | null, days: number): string | null {
  if (date === null) return null;
  return shiftCalendarDate(date, days);
}
