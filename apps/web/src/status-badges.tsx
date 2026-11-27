import { IconCircleCheck, IconCircleX, IconClock } from '@tabler/icons-react';
import type { Enrollment, Payment } from './api';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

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
