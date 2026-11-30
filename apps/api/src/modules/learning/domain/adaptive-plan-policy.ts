import { AppError } from '../../../shared/errors/app-error';
import type { PlanItem, StoredPlanItem } from '../infrastructure/plans.repository';
import type { Skill } from './learning-policy';
import { toHundredths, validateTargetScore } from './rubrics';
import type { RubricMetadata } from './rubrics';

export const ADAPTATION_MODES = ['pace_delay', 'skill_gap', 'accelerated'] as const;
export type AdaptationMode = (typeof ADAPTATION_MODES)[number];
export type TargetScoreScale = Pick<RubricMetadata, 'scale_min' | 'scale_max' | 'step'>;
const DEFAULT_TARGET_SCALE: TargetScoreScale = { scale_min: 0, scale_max: 100, step: 0.01 };

export interface RemedialStepRequest {
  objective: string;
  target_score: number | null;
  target_date: string | null;
}
export interface AdaptationRequest {
  mode: AdaptationMode;
  shift_days?: number | undefined;
  anchor_missing_dates_from?: string | null | undefined;
  split_item_id?: string | undefined;
  remedial_steps?: readonly RemedialStepRequest[] | undefined;
  advance_days?: number | undefined;
  target_score_boost?: number | undefined;
}
export interface AdaptedPlanResult {
  items: PlanItem[];
  shiftDays: number;
  focusSkill: Skill | null;
}

export function vietnamDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now);
}

export function shiftCalendarDate(date: string, days: number): string {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  if (!Number.isFinite(shifted.getTime()) || shifted.getUTCFullYear() > 9999)
    throw new AppError(422, 'TARGET_DATE_OUT_OF_RANGE');
  return shifted.toISOString().slice(0, 10);
}

export function advanceTargetDate(
  date: string | null,
  advanceDays: number,
  todayVn: string,
): string | null {
  if (date === null) return null;
  const shifted = shiftCalendarDate(date, -advanceDays);
  return shifted < todayVn ? todayVn : shifted;
}

export function boostTargetScore(
  score: number | null,
  boost: number,
  rubric: TargetScoreScale = DEFAULT_TARGET_SCALE,
): number | null {
  if (score === null) return null;
  const minH = toHundredths(rubric.scale_min);
  const maxH = toHundredths(rubric.scale_max);
  const stepH = toHundredths(rubric.step);
  const rawH = toHundredths(score + boost);
  if (minH === null || maxH === null || stepH === null || stepH <= 0 || rawH === null) {
    return Math.min(
      rubric.scale_max,
      Math.max(rubric.scale_min, Math.round((score + boost) * 100) / 100),
    );
  }
  const boundedH = Math.min(maxH, Math.max(minH, rawH));
  const maxSteps = Math.floor((maxH - minH) / stepH);
  const steps = Math.min(maxSteps, Math.max(0, Math.round((boundedH - minH) / stepH)));
  return (minH + steps * stepH) / 100;
}

export function suggestedAdaptationMode(input: {
  total: number;
  completed: number;
  overdue: number;
  hasSkillGap: boolean;
  onTimeCompleted?: number | undefined;
  lateCompleted?: number | undefined;
}): AdaptationMode | null {
  if (input.total === 0 || input.completed === input.total) return null;
  if (input.overdue > 0) return 'pace_delay';
  if (input.hasSkillGap) return 'skill_gap';
  const hasExplicitPace = input.onTimeCompleted !== undefined || input.lateCompleted !== undefined;
  const onTime = hasExplicitPace ? (input.onTimeCompleted ?? 0) : input.completed;
  const late = hasExplicitPace ? (input.lateCompleted ?? 0) : 0;
  if (input.completed > 0 && onTime > 0 && late === 0) return 'accelerated';
  return null;
}

export function buildAdaptedItems(
  existingItems: readonly StoredPlanItem[],
  completedIds: ReadonlySet<string>,
  input: AdaptationRequest,
  now: Date,
  rubric?: TargetScoreScale,
): AdaptedPlanResult {
  const remaining = existingItems.filter((item) => !completedIds.has(item.id));
  if (!remaining.length) throw new AppError(409, 'ALL_STAGES_COMPLETED');

  if (input.mode === 'pace_delay') {
    const shiftDays = input.shift_days ?? 0;
    let undatedIndex = 0;
    const items: PlanItem[] = remaining.map((item) => {
      let target_date: string | null;
      if (item.target_date !== null) {
        target_date = shiftCalendarDate(item.target_date, shiftDays);
      } else if (input.anchor_missing_dates_from) {
        target_date = shiftCalendarDate(input.anchor_missing_dates_from, undatedIndex * 7);
        undatedIndex++;
      } else {
        target_date = null;
      }
      return {
        source_item_id: item.id,
        skill: item.skill,
        objective: item.objective,
        target_score: item.target_score,
        target_date,
        goal_requirement: item.goal_requirement ?? null,
      };
    });
    return { items, shiftDays, focusSkill: null };
  }

  if (input.mode === 'skill_gap') {
    const target = existingItems.find((item) => item.id === input.split_item_id);
    if (!target) throw new AppError(422, 'INVALID_SPLIT_TARGET');
    if (completedIds.has(target.id)) throw new AppError(409, 'SPLIT_TARGET_COMPLETED');
    const shiftDays = input.shift_days ?? 0;
    const steps = input.remedial_steps ?? [];
    const items: PlanItem[] = [];
    for (const item of remaining) {
      if (item.id === target.id) {
        for (const [stepIndex, step] of steps.entries()) {
          validateTargetScore(step.target_score, rubric);
          items.push({
            source_item_id: target.id,
            skill: target.skill,
            objective: step.objective,
            target_score: step.target_score,
            target_date: step.target_date,
            goal_requirement:
              stepIndex === steps.length - 1 ? (target.goal_requirement ?? null) : null,
          });
        }
        continue;
      }
      const target_date =
        item.sequence_no > target.sequence_no && shiftDays > 0 && item.target_date !== null
          ? shiftCalendarDate(item.target_date, shiftDays)
          : item.target_date;
      items.push({
        source_item_id: item.id,
        skill: item.skill,
        objective: item.objective,
        target_score: item.target_score,
        target_date,
        goal_requirement: item.goal_requirement ?? null,
      });
    }
    if (items.length > 100) throw new AppError(422, 'PLAN_TOO_LARGE');
    return { items, shiftDays, focusSkill: target.skill };
  }

  const advanceDays = input.advance_days ?? 0;
  const boost = input.target_score_boost ?? 0;
  const todayVn = vietnamDate(now);
  const items: PlanItem[] = remaining.map((item) => ({
    source_item_id: item.id,
    skill: item.skill,
    objective: item.objective,
    target_score: boostTargetScore(item.target_score, boost, rubric),
    target_date: advanceTargetDate(item.target_date, advanceDays, todayVn),
    goal_requirement: item.goal_requirement ?? null,
  }));
  return { items, shiftDays: -advanceDays, focusSkill: null };
}
