import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCircleCheck,
  IconClock,
  IconSend,
} from '@tabler/icons-react';
import type { Assignment } from './api';
import { shortDay } from './dates';
import { cn } from './lib/utils';
import { Badge } from './components/ui/badge';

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
  const state = assignment.submission_state;
  const variant =
    state === 'reviewed'
      ? 'success'
      : state === 'submitted'
        ? 'info'
        : state === 'revision_expired'
          ? 'destructive'
          : 'warning';
  const icon =
    state === 'reviewed' ? (
      <IconCircleCheck size={13} stroke={2} aria-hidden="true" />
    ) : state === 'submitted' ? (
      <IconSend size={13} stroke={2} aria-hidden="true" />
    ) : state === 'revision_expired' ? (
      <IconAlertCircle size={13} stroke={2} aria-hidden="true" />
    ) : state === 'revision_requested' ? (
      <IconAlertTriangle size={13} stroke={2} aria-hidden="true" />
    ) : (
      <IconClock size={13} stroke={2} aria-hidden="true" />
    );

  return (
    <Badge
      variant={variant}
      icon={icon}
      className={cn('pill', state === 'reviewed' ? 'positive' : 'pending')}
    >
      {labels[state]}
    </Badge>
  );
}
