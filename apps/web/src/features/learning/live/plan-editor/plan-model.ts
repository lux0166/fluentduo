import { boolean, list, nullableString, number, record, string } from '@/lib/http/response';

export const SKILL_OPTIONS = [
  { value: 'speaking', label: 'Nói' },
  { value: 'writing', label: 'Viết' },
  { value: 'listening', label: 'Nghe' },
  { value: 'reading', label: 'Đọc' },
] as const;
export type PlanSkill = (typeof SKILL_OPTIONS)[number]['value'];
export function planSkill(value: unknown): PlanSkill {
  for (const option of SKILL_OPTIONS) if (value === option.value) return option.value;
  throw new Error('Kỹ năng của chặng không hợp lệ.');
}
export interface PlanStage {
  id: string;
  sequence: number;
  skill: PlanSkill;
  objective: string;
  targetScore: number | null;
  targetDate: string | null;
}
export interface EditablePlan {
  id: string;
  enrollmentId: string;
  goal: string;
  status: 'draft' | 'published' | 'retired';
  version: number;
  revision: number;
  items: PlanStage[];
}
function planStatus(value: unknown): EditablePlan['status'] {
  if (value === 'draft' || value === 'published' || value === 'retired') return value;
  throw new Error('Trạng thái lộ trình không hợp lệ.');
}
export function parsePlans(input: unknown): EditablePlan[] {
  return list(input).map((value) => {
    const row = record(value);
    return {
      id: string(row['id']),
      enrollmentId: string(row['enrollment_id']),
      goal: string(row['goal']),
      status: planStatus(row['status']),
      version: number(row['version']),
      revision: number(row['revision']),
      items: list(row['items']).map((value) => {
        const item = record(value);
        return {
          id: string(item['id']),
          sequence: number(item['sequence_no']),
          skill: planSkill(item['skill']),
          objective: string(item['objective']),
          targetScore: item['target_score'] === null ? null : number(item['target_score']),
          targetDate: nullableString(item['target_date']),
        };
      }),
    };
  });
}

export const stageStatusLabels = {
  not_started: 'Chưa bắt đầu',
  in_progress: 'Đang thực hiện',
  completed: 'Đã hoàn thành',
} as const;
export type StageStatus = keyof typeof stageStatusLabels;
function stageStatus(value: unknown): StageStatus {
  if (value === 'not_started' || value === 'in_progress' || value === 'completed') return value;
  throw new Error('Trạng thái tiến độ không hợp lệ.');
}
export function parseStageProgress(input: unknown) {
  const row = record(input),
    summary = record(row['summary']);
  return {
    planId: string(row['plan_id']),
    asOfDate: string(row['as_of_date']),
    completed: number(summary['completed']),
    total: number(summary['total']),
    percent: number(summary['completion_percent']),
    items: list(row['items']).map((value) => {
      const item = record(value);
      return {
        id: string(item['item_id']),
        sequence: number(item['sequence_no']),
        objective: string(item['objective']),
        status: stageStatus(item['status']),
        reason: string(item['reason']),
        date: nullableString(item['target_date']),
        overdue: boolean(item['overdue']),
        version: number(item['version']),
        updatedAt: nullableString(item['updated_at']),
      };
    }),
  };
}
export function optionalTargetScore(form: FormData, name: string): number | null {
  const raw = form.get(name);
  if (typeof raw !== 'string') throw new Error('Điểm mục tiêu không hợp lệ.');
  const value = raw.trim();
  if (!value) return null;
  const score = Number(value);
  if (!/^\d+(?:\.\d{1,2})?$/.test(value) || !Number.isFinite(score) || score < 0 || score > 100)
    throw new Error('Điểm mục tiêu phải từ 0 đến 100, tối đa hai chữ số thập phân.');
  return score;
}
export function optionalTargetDate(form: FormData, name: string): string | null {
  const value = form.get(name);
  if (typeof value !== 'string') throw new Error('Mốc thời gian không hợp lệ.');
  if (!value) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value
  )
    throw new Error('Chọn mốc thời gian hợp lệ.');
  return value;
}
export const calendarDate = (value: string) =>
  new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'medium',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(`${value}T00:00:00+07:00`));
