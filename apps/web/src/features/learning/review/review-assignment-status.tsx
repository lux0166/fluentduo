import { Badge } from '@/components/ui/badge';
import { reviewSubmissions } from './review-data';

const labels = {
  not_submitted: 'Chưa nộp',
  submitted: 'Đã nộp',
  reviewed: 'Đã nhận xét',
};

export function ReviewAssignmentStatus({ assignmentId }: { assignmentId: string }) {
  const submission = reviewSubmissions[assignmentId];
  if (!submission) return null;
  return (
    <Badge variant="secondary" className="assignment-status">
      {labels[submission.state]}
    </Badge>
  );
}
