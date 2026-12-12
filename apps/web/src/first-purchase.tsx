import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { collectPages, request, useAction, useLoad } from './api';
import type { Output, Slot } from './api';
import { loadScheduleLimits, resolveSlotQueryRangeMs } from './availability-data';
import { formatVnd } from './billing-types';
import { Button } from './components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import { NativeSelect } from './components/ui/native-select';
import type { Course } from './courses';
import { fullDay, timeRange } from './dates';
import {
  isStudentPreEnrollmentPath,
  markStudentEnrolled,
  notifyStudentEnrollmentsChanged,
} from './student-enrollment-gate';
import { Field, Heading, LoadState, Notice } from './ui';

const statePath = '/student/enrollment-request';
export const firstPurchasePath = '/student/mua-buoi-dau';
type FirstPurchase = Output<'/api/v1/student/enrollment-request'>;
type EnrollmentRequest = NonNullable<FirstPurchase['request']>;

const requestLabel: Record<EnrollmentRequest['status'], string> = {
  pending: 'Chờ duyệt ghi danh',
  needs_change: 'Cần chọn lại',
  approved: 'Sẵn sàng thanh toán',
  withdrawn: 'Đã rút yêu cầu',
};

export function loadFirstPurchase(signal: AbortSignal) {
  return request<FirstPurchase>(statePath, { signal });
}

export function FirstPurchaseEntry({ scope, inline = false }: { scope: string; inline?: boolean }) {
  const { result } = useLoad(scope + ':first-purchase', loadFirstPurchase);
  if (result.state !== 'ready' || !result.data.course_id || result.data.paid) return null;
  const enrollmentRequest = result.data.request;
  const label = enrollmentRequest ? 'Xem yêu cầu ghi danh' : 'Chọn giáo viên cho gói học';
  if (inline) {
    return (
      <Link to={firstPurchasePath} className="journey-text-link">
        {label}
      </Link>
    );
  }
  return (
    <Card className="mb-5">
      <CardHeader>
        <CardTitle>
          {enrollmentRequest ? requestLabel[enrollmentRequest.status] : 'Gói học đầu tiên'}
        </CardTitle>
        <CardDescription>
          {enrollmentRequest
            ? enrollmentRequest.course_name + ' · ' + enrollmentRequest.mentor_name
            : 'Xem giờ rảnh và chọn giáo viên phụ trách lộ trình của bạn.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="outline">
          <Link to={firstPurchasePath}>{label}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

function TeacherSelection({
  courseId,
  userId,
  current,
  onSaved,
  onCancel,
}: {
  courseId: string;
  userId: string;
  current: EnrollmentRequest | null;
  onSaved: (saved: EnrollmentRequest) => void;
  onCancel: () => void;
}) {
  const [teacherId, chooseTeacher] = useState(current?.mentor_id ?? '');
  const action = useAction();
  const options = useLoad('first-purchase-options:' + courseId, async (signal) => {
    const [courses, teachers, limits] = await Promise.all([
      collectPages<Course>('/courses', { status: 'active' }, signal),
      collectPages<Output<'/api/v1/teachers'>['items'][number]>(
        '/teachers',
        { first_purchase: 'true' },
        signal,
      ),
      loadScheduleLimits(signal).catch(() => null),
    ]);
    return {
      course: courses.find((course) => course.id === courseId),
      teachers: teachers.filter((teacher) => teacher.id !== userId),
      maxRangeMs: resolveSlotQueryRangeMs(limits),
    };
  });
  const maxRangeMs = options.result.state === 'ready' ? options.result.data.maxRangeMs : null;
  const preview = useLoad(
    teacherId && maxRangeMs !== null
      ? `first-purchase-preview:${teacherId}:${maxRangeMs}`
      : 'first-purchase-preview:skip',
    (signal) => {
      if (!teacherId || maxRangeMs === null) return Promise.resolve<Slot[]>([]);
      const now = new Date();
      const query = new URLSearchParams({
        teacher_id: teacherId,
        from: now.toISOString(),
        to: new Date(now.getTime() + maxRangeMs).toISOString(),
      });
      return request<Slot[]>('/lesson-slots?' + query, { signal });
    },
  );
  if (options.result.state === 'loading') return <LoadState />;
  if (options.result.state === 'error')
    return <LoadState message={options.result.message} retry={options.reload} />;
  const { course, teachers } = options.result.data;
  if (!course) {
    return (
      <div className="grid justify-items-start gap-3">
        <Notice error>Gói học hiện chưa mở ghi danh.</Notice>
        {current && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Về yêu cầu ghi danh
          </Button>
        )}
      </div>
    );
  }
  const teacher = teachers.find((row) => row.id === teacherId);
  const slots = preview.result.state === 'ready' ? preview.result.data : [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{course.title}</CardTitle>
        <CardDescription>
          {course.package_units} buổi · {formatVnd(course.price_vnd)}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!teacher || !slots.length) return;
            void action.run(async () => {
              const saved = await action.send<EnrollmentRequest>(
                current ? statePath + '/' + current.id : statePath,
                {
                  method: current ? 'PATCH' : 'POST',
                  body: {
                    course_id: courseId,
                    mentor_id: teacher.id,
                    ...(current && { version: current.version }),
                  },
                },
                true,
              );
              onSaved(saved);
            });
          }}
        >
          <Field id="first-purchase-teacher" label="Giáo viên phụ trách gói học">
            <NativeSelect
              id="first-purchase-teacher"
              value={teacherId}
              disabled={action.busy}
              onChange={(event) => {
                chooseTeacher(event.target.value);
                action.clearError();
              }}
            >
              <option value="">Chọn giáo viên</option>
              {teachers.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.display_name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          {!teachers.length && (
            <Notice>
              Hiện chưa có giáo viên sẵn sàng nhận buổi học đầu. Hãy kiểm tra lại sau.
            </Notice>
          )}
          {teacher?.bio && <p className="text-sm text-muted-foreground">{teacher.bio}</p>}
          {teacher && (
            <div className="grid gap-2 rounded-md border p-4">
              <h2 className="font-semibold">Giờ rảnh sắp tới</h2>
              <p className="text-sm text-muted-foreground">
                Giờ Việt Nam. Đây là lịch tham khảo. Bạn chọn giờ cụ thể sau khi thanh toán được xác
                nhận.
              </p>
              {preview.result.state === 'loading' && <LoadState />}
              {preview.result.state === 'error' && (
                <LoadState message={preview.result.message} retry={preview.reload} />
              )}
              {preview.result.state === 'ready' &&
                (slots.length ? (
                  <ul className="grid gap-1 text-sm">
                    {slots.slice(0, 6).map((slot) => (
                      <li key={slot.availability_id + slot.starts_at}>
                        {fullDay(slot.starts_at)} · {timeRange(slot.starts_at, slot.ends_at)}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>Giáo viên này chưa có khung giờ khả dụng. Bạn có thể chọn giáo viên khác.</p>
                ))}
            </div>
          )}
          {action.error && <Notice error>{action.error}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={action.busy || !teacher || !slots.length}>
              {action.busy ? 'Đang xác nhận…' : 'Tiếp tục thanh toán'}
            </Button>
            {current && (
              <Button type="button" variant="outline" disabled={action.busy} onClick={onCancel}>
                Đóng
              </Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function FirstPurchasePage({ userId }: { userId: string }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { result, reload } = useLoad('first-purchase-page:' + userId, loadFirstPurchase);
  const [editing, setEditing] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const action = useAction();
  if (result.state === 'loading') return <LoadState />;
  if (result.state === 'error') return <LoadState message={result.message} retry={reload} />;
  const { course_id: courseId, request: current, paid } = result.data;
  const enrollmentId = current?.enrollment_id;
  return (
    <div className="grid gap-5">
      <Heading
        title="Gói học đầu tiên"
        aside={
          <Link className="underline" to="/student" state={{ skipFirstConversationOffer: true }}>
            Về Hôm nay
          </Link>
        }
      />
      {!courseId ? (
        <div className="grid justify-items-start gap-3">
          <Notice>Hiện chưa có gói học thử nghiệm để bạn ghi danh.</Notice>
          <Button asChild variant="outline">
            <Link to="/student/khoa-hoc">Khám phá danh sách khóa học</Link>
          </Button>
        </div>
      ) : !current || (editing && current.status !== 'approved') ? (
        <TeacherSelection
          key={current?.version ?? 'new'}
          courseId={courseId}
          userId={userId}
          current={current}
          onCancel={() => setEditing(false)}
          onSaved={(saved) => {
            if (saved.enrollment_id) {
              const wasOnPreEnrollment = isStudentPreEnrollmentPath(pathname);
              markStudentEnrolled(userId, { silent: true });
              navigate('/student/hoc-phi?ho-so=' + saved.enrollment_id);
              if (!wasOnPreEnrollment) {
                notifyStudentEnrollmentsChanged();
              }
              return;
            }
            setEditing(false);
            reload();
          }}
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{paid ? 'Thanh toán đã xác nhận' : requestLabel[current.status]}</CardTitle>
            <CardDescription>
              {current.course_name} · Giáo viên {current.mentor_name}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            {current.reason && <Notice>{current.reason}</Notice>}
            <p>
              {paid
                ? 'Bạn có thể đặt buổi học đầu tiên với giáo viên phụ trách.'
                : enrollmentId
                  ? 'Sau khi FluentDuo xác nhận chuyển khoản, bạn có thể chọn giờ học.'
                  : 'Xác nhận giáo viên để mở thanh toán cho gói học này.'}
            </p>
            <div className="flex flex-wrap gap-2">
              {enrollmentId ? (
                <Button asChild>
                  <Link
                    to={
                      paid
                        ? '/student/lich-hoc?ho-so=' + enrollmentId + '&dat=1'
                        : '/student/hoc-phi?ho-so=' + enrollmentId
                    }
                  >
                    {paid ? 'Đặt buổi học đầu' : 'Xem học phí và thanh toán'}
                  </Link>
                </Button>
              ) : (
                <Button type="button" onClick={() => setEditing(true)}>
                  {current.status === 'needs_change' ? 'Chọn lại giáo viên' : 'Xác nhận giáo viên'}
                </Button>
              )}
              {!paid && (
                <Button type="button" variant="outline" onClick={reload}>
                  Cập nhật trạng thái
                </Button>
              )}
              {!enrollmentId && !confirmWithdraw && (
                <Button type="button" variant="ghost" onClick={() => setConfirmWithdraw(true)}>
                  Rút yêu cầu
                </Button>
              )}
            </div>
            {confirmWithdraw && !enrollmentId && (
              <div className="grid gap-3 rounded-md border p-3">
                <p>
                  Yêu cầu này sẽ rời hàng chờ duyệt. Bạn có thể gửi yêu cầu mới khi có gói phù hợp.
                </p>
                {action.error && <Notice error>{action.error}</Notice>}
                <div className="flex gap-2">
                  <Button
                    type="button"
                    disabled={action.busy}
                    onClick={() =>
                      void action.run(async () => {
                        await action.send(
                          statePath + '/' + current.id,
                          {
                            method: 'PATCH',
                            body: { action: 'withdraw', version: current.version },
                          },
                          true,
                        );
                        setConfirmWithdraw(false);
                        reload();
                      })
                    }
                  >
                    Xác nhận rút
                  </Button>
                  <Button
                    type="button"
                    disabled={action.busy}
                    variant="outline"
                    onClick={() => {
                      setConfirmWithdraw(false);
                      action.clearError();
                    }}
                  >
                    Giữ yêu cầu
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
