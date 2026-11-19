import type { Assignment } from './api';
import { shortDay } from './dates';

const labels = {
  not_submitted: 'Chưa nộp',
  submitted: 'Chờ chấm',
  reviewed: 'Đã chấm',
  revision_requested: 'Cần sửa bài',
  revision_expired: 'Quá hạn sửa',
};
export function assignmentDeadline(assignment: Assignment) {
  return (
    (['revision_requested', 'revision_expired'].includes(assignment.submission_state)
      ? 'Hạn sửa '
      : 'Hạn nộp ') + shortDay(assignment.action_due_at)
  );
}
export function AssignmentState({ assignment }: { assignment: Assignment }) {
  return (
    <span
      className={'pill ' + (assignment.submission_state === 'reviewed' ? 'positive' : 'pending')}
    >
      {labels[assignment.submission_state]}
    </span>
  );
}
