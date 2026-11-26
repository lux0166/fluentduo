import { Link, useLocation } from 'react-router';
import { IconArrowRight, IconAward } from '@tabler/icons-react';
import { EnrollmentArea } from '../enrollments';
import { Heading } from '../ui';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { AdminEnrollmentDetail } from './admin-enrollment-detail';

/** Admin Enrollments page (/admin/ho-so and legacy /admin?ho-so=). */
export function AdminEnrollmentsPage() {
  const { state, search } = useLocation();
  const createdId =
    state && typeof state === 'object' && 'createdEnrollmentId' in state
      ? (state as { createdEnrollmentId?: string }).createdEnrollmentId
      : undefined;

  return (
    <div className="flex flex-col gap-5">
      <Heading
        title="Hồ sơ học"
        description="Xem thông tin học viên, khóa học và số buổi."
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm" className="gap-1.5">
              <Link to="/admin/chat-luong">
                <IconAward className="size-4" data-icon="inline-start" />
                <span>Chất lượng giảng dạy</span>
              </Link>
            </Button>
            <Button asChild size="sm" className="gap-1.5">
              <Link to="/admin/ho-so-moi">
                <span>Tạo hồ sơ học</span>
                <IconArrowRight className="size-4" data-icon="inline-end" />
              </Link>
            </Button>
          </div>
        }
      />

      {createdId && createdId === new URLSearchParams(search).get('ho-so') && (
        <Alert>
          <AlertDescription>
            Đã tạo hồ sơ học. Hãy ghi nhận và xác nhận thanh toán để cấp số buổi cho học viên.
          </AlertDescription>
        </Alert>
      )}

      <EnrollmentArea scope="admin:files">
        {(enrollment, updated) => (
          <AdminEnrollmentDetail enrollment={enrollment} updated={updated} />
        )}
      </EnrollmentArea>
    </div>
  );
}
