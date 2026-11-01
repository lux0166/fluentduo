import { boolean, list, nullableString, number, record, string } from '@/lib/http/response';

function member<T extends string>(input: unknown, values: readonly T[]): T {
  for (const value of values) if (input === value) return value;
  throw new Error('Dữ liệu đợt cải thiện không hợp lệ.');
}
function version(input: unknown) {
  const value = number(input);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error('Phiên bản không hợp lệ.');
  return value;
}
export const outcomeLabels = {
  needs_practice: 'Cần luyện thêm',
  with_support: 'Làm được khi hỗ trợ',
  independent: 'Thực hiện độc lập',
} as const;
export const cycleLabels = {
  practicing: 'Đang luyện',
  reassessing: 'Đang tái đánh giá',
  concluded: 'Đã kết luận',
  cancelled: 'Đã hủy',
} as const;
export const staleLabels = {
  baseline_changed: 'Bằng chứng ban đầu đã thay đổi.',
  plan_not_current: 'Lộ trình này không còn là bản đang học.',
  practice_changed: 'Bài luyện đã thay đổi sau khi giao bài tái đánh giá.',
  reassessment_changed: 'Bằng chứng tái đánh giá đã thay đổi.',
} as const;
export function parseCycleObservation(input: unknown) {
  const row = record(input);
  return {
    id: string(row['id']),
    outcome: member(row['outcome'], ['needs_practice', 'with_support', 'independent'] as const),
    reason: string(row['reason']),
    sourceKind: member(row['source_kind'], ['submission', 'assessment'] as const),
    sourceId: string(row['source_id']),
    sourceVersion: version(row['source_version']),
    valid: boolean(row['valid']),
    createdAt: string(row['created_at']),
  };
}
export type CycleObservation = ReturnType<typeof parseCycleObservation>;
export function parseCycle(input: unknown) {
  const row = record(input),
    closure = row['closure'] === null ? null : record(row['closure']);
  if (row['policy_version'] !== 'improvement-v1')
    throw new Error('Chính sách đợt cải thiện chưa được hỗ trợ.');
  return {
    id: string(row['id']),
    enrollmentId: string(row['enrollment_id']),
    planId: string(row['plan_id']),
    criterionId: string(row['criterion_id']),
    criterionLabel: string(row['criterion_label']),
    code: string(row['competency_code']),
    reason: string(row['reason']),
    createdAt: string(row['created_at']),
    version: version(row['version']),
    status: member(row['status'], ['practicing', 'reassessing', 'concluded', 'cancelled'] as const),
    baseline: parseCycleObservation(row['baseline']),
    tasks: list(row['tasks']).map((input) => {
      const task = record(input);
      return {
        phase: member(task['phase'], ['practice', 'reassessment'] as const),
        assignmentId: string(task['assignment_id']),
        contentId: string(task['content_id']),
        title: string(task['title']),
        dueAt: string(task['due_at']),
        submissionId: nullableString(task['submission_id']),
        submissionVersion:
          task['submission_version'] === null ? null : version(task['submission_version']),
        reviewed: boolean(task['reviewed']),
      };
    }),
    closure: closure
      ? {
          result: member(closure['result'], ['improved', 'not_improved', 'cancelled'] as const),
          reason: string(closure['reason']),
          createdAt: string(closure['created_at']),
          after: closure['after'] === null ? null : parseCycleObservation(closure['after']),
        }
      : null,
    staleReasons: list(row['stale_reasons']).map((value) =>
      member(value, [
        'baseline_changed',
        'plan_not_current',
        'practice_changed',
        'reassessment_changed',
      ] as const),
    ),
  };
}
export type ImprovementCycle = ReturnType<typeof parseCycle>;
export function parseCycles(input: unknown) {
  const row = record(input);
  return {
    items: list(row['items']).map(parseCycle),
    nextCursor: nullableString(row['next_cursor']),
  };
}
export function parseCandidates(input: unknown) {
  const row = record(input);
  return {
    items: list(row['items']).map((input) => {
      const content = record(input);
      return {
        id: string(content['id']),
        title: string(content['title']),
        prompt: string(content['prompt']),
        options: list(content['options']).map(string),
        minutes: number(content['estimated_minutes']),
      };
    }),
    nextCursor: nullableString(row['next_cursor']),
  };
}
export function parsePublishedIds(input: unknown) {
  return list(input)
    .filter((value) => record(value)['status'] === 'published')
    .map((value) => string(record(value)['id']));
}
