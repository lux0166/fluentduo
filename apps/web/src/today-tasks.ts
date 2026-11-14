import type { Assignment } from './api';

type Task = Pick<Assignment, 'id' | 'action_due_at' | 'submission_state'>;
export function pendingAssignments<T extends Task>(assignments: T[]) {
  return assignments
    .filter((row) =>
      ['not_submitted', 'revision_requested', 'revision_expired'].includes(row.submission_state),
    )
    .sort(
      (a, b) =>
        Date.parse(a.action_due_at) - Date.parse(b.action_due_at) || a.id.localeCompare(b.id),
    )
    .slice(0, 3);
}

export function taskStatus(dueAt: string, now = Date.now()) {
  return Date.parse(dueAt) <= now ? 'Quá hạn' : 'Chưa nộp';
}
