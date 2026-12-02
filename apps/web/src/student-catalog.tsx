import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { IconBook2, IconCheck, IconSparkles } from '@tabler/icons-react';
import { collectPages, request, useAction, useLoad } from './api';
import type { Output, Slot } from './api';
import { formatVnd } from './billing-types';
import { onboardingPolicies } from './copy';
import { DAY_MS, fullDay, MAX_BOOKING_DAYS, timeRange } from './dates';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from './components/ui/card';
import { NativeSelect } from './components/ui/native-select';
import { Empty, Field, Heading, LoadState, Modal, Notice } from './ui';

type StudentCatalog = Output<'/api/v1/student/catalog'>;
type CatalogCourse = StudentCatalog['items'][number];
type EnrollmentRequest = Output<'/api/v1/student/enrollment-request', 'post', 201>;
type TeacherOption = Output<'/api/v1/teachers'>['items'][number];

function EnrollCourseModal({
  course,
  userId,
  hasExistingEnrollment,
  onClose,
  onEnrolled,
}: {
  course: CatalogCourse;
  userId: string;
  hasExistingEnrollment: boolean;
  onClose: () => void;
  onEnrolled: (saved: EnrollmentRequest, course: CatalogCourse) => void;
}) {
  const [teacherId, setTeacherId] = useState('');
  const [requestKind, setRequestKind] = useState<'trial' | 'standard' | 'upgrade'>(
    course.is_trial_eligible ? 'trial' : hasExistingEnrollment ? 'upgrade' : 'standard',
  );
  const action = useAction();

  const teachersLoad = useLoad('student-catalog:teachers', async (signal) => {
    const teachers = await collectPages<TeacherOption>(
      '/teachers',
      { first_purchase: 'true' },
      signal,
    );
    return teachers.filter((teacher) => teacher.id !== userId);
  });

  const slotsLoad = useLoad('student-catalog:slots:' + teacherId, (signal) => {
    if (!teacherId) return Promise.resolve<Slot[]>([]);
    const now = new Date();
    const query = new URLSearchParams({
      teacher_id: teacherId,
      from: now.toISOString(),
      to: new Date(now.getTime() + MAX_BOOKING_DAYS * DAY_MS).toISOString(),
    });
    return request<Slot[]>('/lesson-slots?' + query, { signal });
  });

  const teachers = teachersLoad.result.state === 'ready' ? teachersLoad.result.data : [];
  const selectedTeacher = teachers.find((t) => t.id === teacherId);
  const slots = slotsLoad.result.state === 'ready' ? slotsLoad.result.data : [];

  return (
    <Modal
      title={
        course.is_trial_eligible ? `Đăng ký học thử: ${course.title}` : `Đăng ký: ${course.title}`
      }
      busy={action.busy}
      close={onClose}
    >
      <div className="grid gap-4">
        <p className="text-sm text-muted-foreground">
          {course.package_units} buổi ·{' '}
          {course.price_vnd === 0 ? 'Miễn phí' : formatVnd(course.price_vnd)} ·{' '}
          {onboardingPolicies[course.onboarding_policy]}
        </p>

        {teachersLoad.result.state === 'loading' ? (
          <LoadState />
        ) : teachersLoad.result.state === 'error' ? (
          <LoadState message={teachersLoad.result.message} retry={teachersLoad.reload} />
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!selectedTeacher || !slots.length) return;
              void action.run(async () => {
                const saved = await action.send<EnrollmentRequest>(
                  '/student/enrollment-request',
                  {
                    method: 'POST',
                    body: {
                      course_id: course.id,
                      mentor_id: selectedTeacher.id,
                      request_kind: requestKind,
                    },
                  },
                  true,
                );
                onEnrolled(saved, course);
              });
            }}
          >
            {!course.is_trial_eligible && hasExistingEnrollment && (
              <Field id="catalog-request-kind" label="Hình thức đăng ký">
                <NativeSelect
                  id="catalog-request-kind"
                  value={requestKind}
                  disabled={action.busy}
                  onChange={(event) => setRequestKind(event.target.value as 'standard' | 'upgrade')}
                >
                  <option value="standard">Học song song khóa mới</option>
                  <option value="upgrade">Nâng cấp / Mở rộng lộ trình</option>
                </NativeSelect>
              </Field>
            )}

            <Field id="catalog-mentor-select" label="Giáo viên phụ trách">
              <NativeSelect
                id="catalog-mentor-select"
                value={teacherId}
                disabled={action.busy}
                onChange={(event) => {
                  setTeacherId(event.target.value);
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
                Hiện chưa có giáo viên sẵn sàng nhận học viên mới. Vui lòng thử lại sau.
              </Notice>
            )}

            {selectedTeacher?.bio && (
              <p className="text-sm text-muted-foreground">{selectedTeacher.bio}</p>
            )}

            {selectedTeacher && (
              <div className="grid gap-2 rounded-lg border border-border p-3.5">
                <h3 className="text-sm font-semibold text-foreground">Giờ rảnh sắp tới</h3>
                {slotsLoad.result.state === 'loading' && <LoadState />}
                {slotsLoad.result.state === 'error' && (
                  <LoadState message={slotsLoad.result.message} retry={slotsLoad.reload} />
                )}
                {slotsLoad.result.state === 'ready' &&
                  (slots.length ? (
                    <ul className="grid gap-1 text-xs text-muted-foreground">
                      {slots.slice(0, 6).map((slot) => (
                        <li key={slot.availability_id + slot.starts_at}>
                          {fullDay(slot.starts_at)} · {timeRange(slot.starts_at, slot.ends_at)}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Giáo viên này chưa có khung giờ khả dụng. Vui lòng chọn giáo viên khác.
                    </p>
                  ))}
              </div>
            )}

            {action.error && <Notice error>{action.error}</Notice>}

            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" disabled={action.busy} onClick={onClose}>
                Đóng
              </Button>
              <Button type="submit" disabled={action.busy || !selectedTeacher || !slots.length}>
                {action.busy
                  ? 'Đang xử lý…'
                  : course.price_vnd === 0 && requestKind === 'trial'
                    ? 'Xác nhận học thử miễn phí'
                    : 'Xác nhận và thanh toán'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}

export function StudentCatalogPage({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const [selectedCourse, setSelectedCourse] = useState<CatalogCourse | null>(null);
  const [notice, setNotice] = useState('');

  const { result, reload } = useLoad('student-catalog:' + userId, (signal) =>
    request<StudentCatalog>('/student/catalog', { signal }),
  );

  if (result.state === 'loading') return <LoadState />;
  if (result.state === 'error') return <LoadState message={result.message} retry={reload} />;

  const { items, trial_used: trialUsed } = result.data;
  const hasExistingEnrollment = items.some((course) => course.already_enrolled);
  const trialCourses = items.filter((course) => course.is_trial_eligible);
  const standardCourses = items.filter((course) => !course.is_trial_eligible);

  function handleEnrolled(saved: EnrollmentRequest, course: CatalogCourse) {
    setSelectedCourse(null);
    if (saved.enrollment_id) {
      if (course.price_vnd === 0 && saved.request_kind === 'trial') {
        void navigate(
          '/student/lich-hoc?ho-so=' + encodeURIComponent(saved.enrollment_id) + '&dat=1',
        );
      } else {
        void navigate('/student/hoc-phi?ho-so=' + encodeURIComponent(saved.enrollment_id));
      }
      return;
    }
    setNotice('Đã gửi yêu cầu ghi danh cho khóa ' + course.title + '.');
    reload();
  }

  function renderCourseCard(course: CatalogCourse) {
    const isTrial = course.is_trial_eligible;
    const trialBlocked = isTrial && trialUsed && !course.already_enrolled;
    return (
      <Card key={course.id} className="flex flex-col justify-between">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">{course.title}</CardTitle>
            <CardAction>
              {course.already_enrolled ? (
                <Badge
                  variant="success"
                  icon={<IconCheck size={13} stroke={2} aria-hidden="true" />}
                >
                  Đang theo học
                </Badge>
              ) : isTrial ? (
                <Badge
                  variant="info"
                  icon={<IconSparkles size={13} stroke={2} aria-hidden="true" />}
                >
                  Học thử 1-1
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  icon={<IconBook2 size={13} stroke={2} aria-hidden="true" />}
                >
                  {course.code}
                </Badge>
              )}
            </CardAction>
          </div>
          <CardDescription>
            {course.package_units} buổi ·{' '}
            {course.price_vnd === 0 ? 'Miễn phí' : formatVnd(course.price_vnd)}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">
            {onboardingPolicies[course.onboarding_policy]}
          </p>
          <div className="flex flex-wrap gap-2">
            {course.already_enrolled && course.active_enrollment_id ? (
              <>
                <Button variant="outline" size="sm" asChild>
                  <Link to={'/student?ho-so=' + encodeURIComponent(course.active_enrollment_id)}>
                    Mở hồ sơ học
                  </Link>
                </Button>
                <Button variant="ghost" size="sm" asChild>
                  <Link
                    to={'/student/hoc-phi?ho-so=' + encodeURIComponent(course.active_enrollment_id)}
                  >
                    Học phí
                  </Link>
                </Button>
              </>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={trialBlocked || course.already_enrolled}
                onClick={() => setSelectedCourse(course)}
              >
                {trialBlocked
                  ? 'Đã dùng lượt học thử'
                  : isTrial
                    ? 'Đăng ký học thử'
                    : hasExistingEnrollment
                      ? 'Đăng ký thêm khóa này'
                      : 'Đăng ký khóa học'}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-5" data-testid="student-catalog-page">
      <Heading
        title="Khóa học & Học thử 1-1"
        description="Chọn gói học thử hoặc đăng ký thêm khóa học mới song song với lộ trình hiện tại."
        aside={
          <Button variant="outline" size="sm" asChild>
            <Link to="/student">Về Hôm nay</Link>
          </Button>
        }
      />

      {notice && <Notice>{notice}</Notice>}

      {!items.length ? (
        <Empty>Hiện chưa có khóa học nào mở ghi danh.</Empty>
      ) : (
        <>
          {trialCourses.length > 0 && (
            <section className="flex flex-col gap-3" aria-label="Gói học thử 1-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-foreground">Trải nghiệm học thử 1-1</h2>
                <span className="text-xs text-muted-foreground">
                  {trialUsed
                    ? 'Bạn đã sử dụng quyền lợi học thử 1-1.'
                    : 'Mỗi học viên được đăng ký tối đa 1 gói học thử.'}
                </span>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {trialCourses.map(renderCourseCard)}
              </div>
            </section>
          )}

          {standardCourses.length > 0 && (
            <section className="flex flex-col gap-3" aria-label="Danh sách khóa học chính thức">
              <h2 className="text-base font-semibold text-foreground">Các khóa học chính thức</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {standardCourses.map(renderCourseCard)}
              </div>
            </section>
          )}
        </>
      )}

      {selectedCourse && (
        <EnrollCourseModal
          course={selectedCourse}
          userId={userId}
          hasExistingEnrollment={hasExistingEnrollment}
          onClose={() => setSelectedCourse(null)}
          onEnrolled={handleEnrolled}
        />
      )}
    </div>
  );
}
