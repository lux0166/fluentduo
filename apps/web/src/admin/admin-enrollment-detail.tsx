import { Link } from 'react-router';
import { IconCreditCard } from '@tabler/icons-react';
import { collectPages, readStudentProfile, request, useLoad } from '../api';
import type { Enrollment, Output } from '../api';
import { AdminAiConsent } from '../ai-consent';
import { formatVnd } from '../billing-types';
import { EnrollmentManagement, enrollmentStatuses } from '../enrollment-management';
import { LearningLinks } from '../learning-links';
import { StudentProfile } from '../student-profile';
import { Balance, LoadState } from '../ui';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/ui/card';

/** Detailed enrollment summary, credits, AI consent, status controls, and student profile for Admin. */
export function AdminEnrollmentDetail({
  enrollment,
  updated,
}: {
  enrollment: Enrollment;
  updated: (row: Enrollment) => void;
}) {
  const { result, reload } = useLoad(
    `admin-file:${enrollment.id}:${enrollment.version}`,
    async (signal) => {
      const [student, credits, mentorName] = await Promise.all([
        readStudentProfile(enrollment.student_id, signal),
        request<Output<'/api/v1/enrollments/{id}/credit-ledger'>>(
          `/enrollments/${enrollment.id}/credit-ledger?limit=1`,
          { signal },
        ),
        enrollment.mentor_display_name
          ? Promise.resolve(enrollment.mentor_display_name)
          : collectPages<Output<'/api/v1/users'>['items'][number]>(
              '/users',
              { role: 'teacher' },
              signal,
            ).then(
              (teachers) => teachers.find(({ id }) => id === enrollment.mentor_id)?.display_name,
            ),
      ]);
      return {
        student,
        teacherName: mentorName,
        credits: credits.totals,
        detailedCredits: credits.detailed_totals,
      };
    },
  );

  return (
    <div className="flex flex-col gap-5">
      <LearningLinks role="admin" enrollment={enrollment} />

      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <div className="grid gap-4 xl:grid-cols-3">
          <Card className="xl:col-span-2 gap-4 py-4">
            <CardHeader className="flex flex-row items-start justify-between gap-3 px-4 pb-0">
              <div className="flex flex-col gap-1">
                <CardDescription className="text-[11px] font-medium tracking-wider uppercase">
                  Hồ sơ học
                </CardDescription>
                <CardTitle className="text-xl font-semibold tracking-tight">
                  {result.data.student.display_name}
                </CardTitle>
              </div>
              <Badge
                variant={
                  enrollment.status === 'active'
                    ? 'success'
                    : enrollment.status === 'paused'
                      ? 'warning'
                      : 'secondary'
                }
              >
                {enrollmentStatuses[enrollment.status]}
              </Badge>
            </CardHeader>

            <CardContent className="flex flex-col gap-4 px-4">
              <dl className="grid gap-3 text-sm sm:grid-cols-3">
                <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-background/50 p-3">
                  <dt className="text-xs text-muted-foreground">Khóa học</dt>
                  <dd className="font-medium">{enrollment.course_title_snapshot}</dd>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-background/50 p-3">
                  <dt className="text-xs text-muted-foreground">Giáo viên phụ trách</dt>
                  <dd className="font-medium">{result.data.teacherName ?? 'Chưa có thông tin'}</dd>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-background/50 p-3">
                  <dt className="text-xs text-muted-foreground">
                    {enrollment.agreed_price_vnd !== undefined
                      ? 'Học phí thỏa thuận'
                      : 'Số buổi còn lại'}
                  </dt>
                  <dd className="font-medium tabular-nums">
                    {enrollment.agreed_price_vnd !== undefined
                      ? formatVnd(enrollment.agreed_price_vnd)
                      : `${enrollment.credits_available ?? result.data.credits.available} buổi`}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-wrap items-center gap-2">
                <Button asChild variant="outline" size="sm" className="gap-1.5">
                  <Link to={`/admin/thanh-toan?ho-so=${enrollment.id}`}>
                    <IconCreditCard className="size-4" data-icon="inline-start" />
                    <span>Xem thanh toán</span>
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>

          <Balance credits={result.data.credits} detailed={result.data.detailedCredits} />
        </div>
      )}

      <AdminAiConsent key={enrollment.id} enrollment={enrollment} />
      <EnrollmentManagement enrollment={enrollment} updated={updated} />
      <StudentProfile
        key={enrollment.student_id}
        studentId={enrollment.student_id}
        hidePasswordAction
      />
    </div>
  );
}
