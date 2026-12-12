import { ApiError } from './api';
import type { Input, Plan } from './api';
import type { Skill } from './assessment-data';
import {
  DEFAULT_NUMERIC_SCALE_RUBRIC,
  scoreValidationMessage,
  validateScoreText,
} from './rubric-catalog';
import type {
  GoalRequirement,
  PlanWithRequirement,
  RequiredAttainment,
  RubricMetadata,
} from './rubric-catalog';

export type TargetScoreRubric = Pick<
  RubricMetadata,
  'scale_min' | 'scale_max' | 'step' | 'unit_label'
>;
const DEFAULT_TARGET_RUBRIC: TargetScoreRubric = DEFAULT_NUMERIC_SCALE_RUBRIC;

export function targetScoreValidationMessage(rubric: TargetScoreRubric = DEFAULT_TARGET_RUBRIC) {
  if (rubric.scale_min === 0 && rubric.scale_max === 100 && rubric.step === 0.01) {
    return itemMessages.target_score;
  }
  return scoreValidationMessage(rubric).replace(/\.$/, '') + ', hoặc để trống.';
}

export type PlanItemValues = {
  key: string;
  source_item_id?: string | null;
  skill: Skill | '';
  objective: string;
  target_score: string;
  target_date: string;
  min_evidence_count?: string;
  required_attainment?: RequiredAttainment;
};
export type PlanValues = { goal: string; items: PlanItemValues[] };
export type PlanItemInput = Input<'/api/v1/enrollments/{id}/learning-plans'>['items'][number] & {
  goal_requirement?: GoalRequirement | null;
};
export type PlanContentInput = {
  goal: string;
  items: PlanItemInput[];
};
export const itemMessages = {
  skill: 'Chọn kỹ năng cho nội dung này.',
  objective: 'Nhập mục tiêu nội dung, tối đa 2.000 ký tự.',
  target_score: 'Nhập điểm từ 0 đến 100, tối đa hai chữ số thập phân, hoặc để trống.',
  target_date: 'Chọn ngày hợp lệ hoặc để trống.',
  min_evidence_count: 'Nhập số nguyên từ 1 đến 100 hoặc để trống.',
  goal_requirement: 'Nhập số bằng chứng tối thiểu từ 1 đến 100.',
};
export function newPlanItem(): PlanItemValues {
  return {
    key: crypto.randomUUID(),
    skill: '',
    objective: '',
    target_score: '',
    target_date: '',
    min_evidence_count: '',
    required_attainment: 'independent',
  };
}
export function planValues(plan?: Plan | null): PlanValues {
  const typed = plan as PlanWithRequirement | null | undefined;
  return {
    goal: typed?.goal ?? '',
    items: typed?.items.map((item) => ({
      key: crypto.randomUUID(),
      source_item_id: typed.status === 'draft' ? item.source_item_id : item.id,
      skill: item.skill,
      objective: item.objective,
      target_score: item.target_score?.toString() ?? '',
      target_date: item.target_date ?? '',
      min_evidence_count: item.goal_requirement?.min_evidence_count.toString() ?? '',
      required_attainment: item.goal_requirement?.required_attainment ?? 'independent',
    })) ?? [newPlanItem()],
  };
}
export function validatePlan(
  values: PlanValues,
  rubric: TargetScoreRubric = DEFAULT_TARGET_RUBRIC,
) {
  const errors: Record<string, string> = {};
  const data: PlanContentInput = { goal: values.goal.trim(), items: [] };
  if (!data.goal || data.goal.length > 5000)
    errors.goal = 'Nhập mục tiêu lộ trình, tối đa 5.000 ký tự.';
  if (values.items.length < 1 || values.items.length > 100)
    errors.items = 'Lộ trình cần từ 1 đến 100 nội dung.';
  for (const item of values.items) {
    const key = 'item-' + item.key + '-';
    const objective = item.objective.trim(),
      scoreText = item.target_score.trim(),
      date = item.target_date.trim(),
      evidenceText = (item.min_evidence_count ?? '').trim();
    let score: number | null = null;
    if (!item.skill) errors[key + 'skill'] = itemMessages.skill;
    if (!objective || objective.length > 2000) errors[key + 'objective'] = itemMessages.objective;
    if (scoreText) {
      const checked = validateScoreText(scoreText, rubric);
      if (checked.value === null) {
        errors[key + 'target_score'] = targetScoreValidationMessage(rubric);
      } else {
        score = checked.value;
      }
    }
    if (
      date &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date + 'T00:00:00Z')) ||
        new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date)
    )
      errors[key + 'target_date'] = itemMessages.target_date;
    let requirement: GoalRequirement | undefined;
    if (evidenceText) {
      const count = Number(evidenceText);
      if (!/^\d+$/.test(evidenceText) || !Number.isInteger(count) || count < 1 || count > 100) {
        errors[key + 'min_evidence_count'] = itemMessages.min_evidence_count;
      } else {
        requirement = {
          min_evidence_count: count,
          required_attainment: item.required_attainment ?? 'independent',
        };
      }
    }
    if (item.skill)
      data.items.push({
        ...(item.source_item_id && { source_item_id: item.source_item_id }),
        skill: item.skill,
        objective,
        target_score: score,
        target_date: date || null,
        ...(requirement ? { goal_requirement: requirement } : {}),
      });
  }
  return { data, errors };
}
export function planFieldErrors(
  error: unknown,
  values: PlanValues,
  rubric: TargetScoreRubric = DEFAULT_TARGET_RUBRIC,
) {
  const errors: Record<string, string> = {};
  if (error instanceof ApiError && error.code === 'VALIDATION_FAILED')
    for (const issue of error.errors) {
      const [name, index, property] = issue.path;
      if (name === 'goal') errors.goal = 'Nhập mục tiêu lộ trình, tối đa 5.000 ký tự.';
      else if (
        name === 'items' &&
        typeof index === 'number' &&
        typeof property === 'string' &&
        Object.hasOwn(itemMessages, property)
      ) {
        const item = values.items[index];
        if (item) {
          const targetField = property === 'goal_requirement' ? 'min_evidence_count' : property;
          errors['item-' + item.key + '-' + targetField] =
            property === 'target_score'
              ? targetScoreValidationMessage(rubric)
              : itemMessages[property as keyof typeof itemMessages];
        }
      } else if (name === 'items') errors.items = 'Lộ trình cần từ 1 đến 100 nội dung.';
    }
  return errors;
}
export function samePlanContent(plan: Plan, data: PlanContentInput) {
  const typed = plan as PlanWithRequirement;
  return (
    typed.goal === data.goal &&
    typed.items.length === data.items.length &&
    typed.items.every((item, index) => {
      const expected = data.items[index];
      const itemReq = item.goal_requirement ?? null;
      const expectedReq = expected?.goal_requirement ?? null;
      return (
        expected &&
        (item.source_item_id ?? null) === (expected.source_item_id ?? null) &&
        item.skill === expected.skill &&
        item.objective === expected.objective &&
        item.target_score === expected.target_score &&
        item.target_date === expected.target_date &&
        (itemReq?.min_evidence_count ?? null) === (expectedReq?.min_evidence_count ?? null) &&
        (itemReq?.required_attainment ?? 'independent') ===
          (expectedReq?.required_attainment ?? 'independent')
      );
    })
  );
}
