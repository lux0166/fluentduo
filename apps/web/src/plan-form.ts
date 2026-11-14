import { ApiError } from './api';
import type { Input, Plan } from './api';
import type { Skill } from './assessment-data';

export type PlanItemValues = {
  key: string;
  source_item_id?: string | null;
  skill: Skill | '';
  objective: string;
  target_score: string;
  target_date: string;
};
export type PlanValues = { goal: string; items: PlanItemValues[] };
export type PlanContentInput = Pick<
  Input<'/api/v1/enrollments/{id}/learning-plans'>,
  'goal' | 'items'
>;
export const itemMessages = {
  skill: 'Chọn kỹ năng cho nội dung này.',
  objective: 'Nhập mục tiêu nội dung, tối đa 2.000 ký tự.',
  target_score: 'Nhập điểm từ 0 đến 100, tối đa hai chữ số thập phân, hoặc để trống.',
  target_date: 'Chọn ngày hợp lệ hoặc để trống.',
};
export function newPlanItem(): PlanItemValues {
  return { key: crypto.randomUUID(), skill: '', objective: '', target_score: '', target_date: '' };
}
export function planValues(plan?: Plan | null): PlanValues {
  return {
    goal: plan?.goal ?? '',
    items: plan?.items.map((item) => ({
      key: crypto.randomUUID(),
      source_item_id: plan?.status === 'draft' ? item.source_item_id : item.id,
      skill: item.skill,
      objective: item.objective,
      target_score: item.target_score?.toString() ?? '',
      target_date: item.target_date ?? '',
    })) ?? [newPlanItem()],
  };
}
export function validatePlan(values: PlanValues) {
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
      date = item.target_date.trim();
    const score = scoreText ? Number(scoreText.replace(',', '.')) : null;
    if (!item.skill) errors[key + 'skill'] = itemMessages.skill;
    if (!objective || objective.length > 2000) errors[key + 'objective'] = itemMessages.objective;
    if (
      score !== null &&
      (!/^\d+(?:[.,]\d{1,2})?$/.test(scoreText) ||
        !Number.isFinite(score) ||
        score < 0 ||
        score > 100)
    )
      errors[key + 'target_score'] = itemMessages.target_score;
    if (
      date &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date + 'T00:00:00Z')) ||
        new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date)
    )
      errors[key + 'target_date'] = itemMessages.target_date;
    if (item.skill)
      data.items.push({
        ...(item.source_item_id && { source_item_id: item.source_item_id }),
        skill: item.skill,
        objective,
        target_score: score,
        target_date: date || null,
      });
  }
  return { data, errors };
}
export function planFieldErrors(error: unknown, values: PlanValues) {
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
        if (item)
          errors['item-' + item.key + '-' + property] =
            itemMessages[property as keyof typeof itemMessages];
      } else if (name === 'items') errors.items = 'Lộ trình cần từ 1 đến 100 nội dung.';
    }
  return errors;
}
export function samePlanContent(plan: Plan, data: PlanContentInput) {
  return (
    plan.goal === data.goal &&
    plan.items.length === data.items.length &&
    plan.items.every((item, index) => {
      const expected = data.items[index];
      return (
        expected &&
        (item.source_item_id ?? null) === (expected.source_item_id ?? null) &&
        item.skill === expected.skill &&
        item.objective === expected.objective &&
        item.target_score === expected.target_score &&
        item.target_date === expected.target_date
      );
    })
  );
}
