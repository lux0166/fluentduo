import {
  IconAlertTriangle,
  IconBan,
  IconCalendarEvent,
  IconCircleCheck,
  IconCircleX,
  IconClock,
  IconUserOff,
} from '@tabler/icons-react';
import type { Enrollment, Lesson, Output, Payment } from './api';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export type LessonDispute = NonNullable<Output<'/api/v1/lessons/{id}'>['dispute']>;
export type DisputeReasonCode = LessonDispute['reason_code'];
export type DisputeStatus = LessonDispute['status'];

export const enrollmentStatusLabels: Record<Enrollment['status'], string> = {
  active: 'Đang học',
  paused: 'Tạm dừng',
  closed: 'Đã kết thúc',
};

export const paymentStatusLabels: Record<Payment['status'], string> = {
  pending: 'Chờ xác nhận',
  confirmed: 'Đã xác nhận',
  voided: 'Đã hủy',
};

export const lessonStatus: Record<Lesson['status'], string> = {
  scheduled: 'Đã đặt',
  completed: 'Đã hoàn thành',
  no_show: 'Vắng mặt',
  teacher_no_show: 'Giáo viên vắng',
  cancelled: 'Đã hủy',
};

export const disputeStatusLabels: Record<DisputeStatus, string> = {
  open: 'Chờ xử lý',
  under_review: 'Đang xem xét',
  resolved_refund: 'Đã hoàn / bù buổi',
  resolved_upheld: 'Giữ nguyên kết quả',
  dismissed: 'Đã đóng',
};

export const disputeReasonLabels: Record<DisputeReasonCode, string> = {
  teacher_absent: 'Giáo viên vắng mặt',
  technical_issue: 'Sự cố kỹ thuật',
  wrong_attendance: 'Chấm sai điểm danh',
  short_lesson: 'Buổi học bị rút ngắn',
  other: 'Lý do khác',
};

export function isLessonInProgress(
  lesson: Pick<Lesson, 'status' | 'starts_at' | 'ends_at'>,
  nowMs = Date.now(),
): boolean {
  if (lesson.status !== 'scheduled') return false;
  const startMs = Date.parse(lesson.starts_at);
  const endMs = Date.parse(lesson.ends_at);
  return Number.isFinite(startMs) && Number.isFinite(endMs) && startMs <= nowMs && nowMs < endMs;
}

export function LessonStatusBadge({
  status,
  inProgress = false,
}: {
  status: Lesson['status'];
  inProgress?: boolean;
}) {
  if (status === 'scheduled' && inProgress) {
    return (
      <Badge
        variant="info"
        className="pill positive"
        icon={<IconClock size={13} stroke={2} aria-hidden="true" />}
      >
        Đang diễn ra
      </Badge>
    );
  }
  if (status === 'scheduled') {
    return (
      <Badge
        variant="info"
        className="pill positive"
        icon={<IconCalendarEvent size={13} stroke={2} aria-hidden="true" />}
      >
        {lessonStatus[status]}
      </Badge>
    );
  }
  if (status === 'completed') {
    return (
      <Badge
        variant="success"
        className="pill positive"
        icon={<IconCircleCheck size={13} stroke={2} aria-hidden="true" />}
      >
        {lessonStatus[status]}
      </Badge>
    );
  }
  if (status === 'no_show') {
    return (
      <Badge
        variant="warning"
        className="pill pending"
        icon={<IconUserOff size={13} stroke={2} aria-hidden="true" />}
      >
        {lessonStatus[status]}
      </Badge>
    );
  }
  if (status === 'teacher_no_show') {
    return (
      <Badge
        variant="destructive"
        className="pill"
        icon={<IconAlertTriangle size={13} stroke={2} aria-hidden="true" />}
      >
        {lessonStatus[status]}
      </Badge>
    );
  }
  return (
    <Badge
      variant="secondary"
      className="pill"
      icon={<IconBan size={13} stroke={2} aria-hidden="true" />}
    >
      {lessonStatus[status]}
    </Badge>
  );
}

export function DisputeStatusBadge({ status }: { status: DisputeStatus }) {
  const variant =
    status === 'resolved_refund'
      ? 'success'
      : status === 'open' || status === 'under_review'
        ? 'warning'
        : 'secondary';
  const Icon =
    status === 'resolved_refund'
      ? IconCircleCheck
      : status === 'open' || status === 'under_review'
        ? IconClock
        : IconCircleX;
  return (
    <Badge variant={variant} className="pill">
      <Icon size={13} stroke={2} aria-hidden="true" />
      <span>{disputeStatusLabels[status]}</span>
    </Badge>
  );
}

export function EnrollmentStatusBadge({ status }: { status: Enrollment['status'] }) {
  const Icon =
    status === 'active' ? IconCircleCheck : status === 'paused' ? IconClock : IconCircleX;
  return (
    <Badge
      variant={status === 'active' ? 'success' : status === 'paused' ? 'warning' : 'secondary'}
      className={cn('pill', status === 'active' && 'positive')}
    >
      <Icon size={14} aria-hidden="true" />
      <span>{enrollmentStatusLabels[status]}</span>
    </Badge>
  );
}

export function PaymentStatusBadge({ status }: { status: Payment['status'] }) {
  const Icon =
    status === 'confirmed' ? IconCircleCheck : status === 'pending' ? IconClock : IconCircleX;
  return (
    <Badge
      variant={status === 'confirmed' ? 'success' : status === 'pending' ? 'warning' : 'secondary'}
      className={cn(
        'pill',
        status === 'confirmed' && 'positive',
        status === 'pending' && 'pending',
      )}
    >
      <Icon size={14} aria-hidden="true" />
      <span>{paymentStatusLabels[status]}</span>
    </Badge>
  );
}
