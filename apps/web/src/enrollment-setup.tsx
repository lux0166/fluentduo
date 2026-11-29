import { useState, type FormEvent } from 'react';
import { IconArrowLeft, IconBook, IconUserPlus } from '@tabler/icons-react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { collectPages, timeoutSignal, useAction, useLoad } from './api';
import type { Enrollment, Input, Output } from './api';
import { AdminSelect } from './admin/admin-select';
import type { Course } from './courses';
import { invalidateTeachersCache, loadTeachers } from './enrollments';
import { errorCode, errorMessage, onboardingPolicies } from './copy';
import { focusField, serverFields, uncertainWrite, vnd } from './setup-forms';
import { Alert, AlertDescription, AlertTitle } from '@/admin/ui/alert';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/ui/card';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/admin/ui/empty';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/admin/ui/field';
import { Separator } from '@/admin/ui/separator';
import { Spinner } from '@/admin/ui/spinner';

type Student = Output<'/api/v1/users'>['items'][number];
type EnrollmentInput = Input<'/api/v1/enrollments'>;
type Pending = { body: EnrollmentInput; before: string[]; matches: Enrollment[] };

const FIELD_COPY = {
  student_id: 'Chọn học viên đang hoạt động.',
  course_id: 'Chọn khóa học đang áp dụng.',
  mentor_id: 'Chọn giáo viên đang hoạt động để phụ trách lộ trình.',
};

/** Admin enrollment setup page (/admin/ho-so-moi). */
export function EnrollmentSetup() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [values, setValues] = useState<EnrollmentInput>({
    student_id: params.get('hoc-vien') ?? '',
    course_id: '',
    mentor_id: '',
  });
  const [policyOverride, setPolicyOverride] = useState<EnrollmentInput['onboarding_policy']>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<Pending>();
  const [stale, setStale] = useState(false);
  const action = useAction();

  const options = useLoad('enrollment-setup', async (signal) => {
    const [students, teachers, courses] = await Promise.all([
      collectPages<Student>('/users', { role: 'student', status: 'active' }, signal),
      loadTeachers(signal, { force: true }),
      collectPages<Course>('/courses', { status: 'active' }, signal),
    ]);
    return { students, teachers, courses };
  });

  async function reconcile(attempt: Pending) {
    const rows = await collectPages<Enrollment>(
      '/enrollments',
      { student_id: attempt.body.student_id },
      timeoutSignal(),
    );
    setPending({
      ...attempt,
      matches: rows.filter(
        (row) =>
          !attempt.before.includes(row.id) &&
          row.course_id === attempt.body.course_id &&
          row.mentor_id === attempt.body.mentor_id,
      ),
    });
  }

  const student =
    options.result.state === 'ready'
      ? options.result.data.students.find((row) => row.id === values.student_id)
      : undefined;
  const course =
    options.result.state === 'ready'
      ? options.result.data.courses.find((row) => row.id === values.course_id)
      : undefined;
  const teacher =
    options.result.state === 'ready'
      ? options.result.data.teachers.find((row) => row.id === values.mentor_id)
      : undefined;
  const effectivePolicy = policyOverride ?? course?.onboarding_policy ?? 'flexible';
  const fieldErrors = { ...errors };
  const match = pending?.matches.length === 1 ? pending.matches[0] : undefined;

  if (stale && options.result.state === 'ready') {
    if (values.student_id && !student) {
      fieldErrors.student_id = 'Học viên này không còn hoạt động. Hãy chọn học viên khác.';
    }
    if (values.course_id && !course) {
      fieldErrors.course_id = 'Khóa học này không còn áp dụng. Hãy chọn khóa học khác.';
    }
    if (values.mentor_id && !teacher) {
      fieldErrors.mentor_id = 'Giáo viên này không còn hoạt động. Hãy chọn giáo viên khác.';
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const invalid: Record<string, string> = {};
    if (!student) invalid.student_id = FIELD_COPY.student_id;
    if (!course) invalid.course_id = FIELD_COPY.course_id;
    if (!teacher) invalid.mentor_id = FIELD_COPY.mentor_id;
    setErrors(invalid);
    focusField('setup-', invalid);
    if (Object.keys(invalid).length) return;

    const body: EnrollmentInput = { ...values, onboarding_policy: effectivePolicy };
    let sent = false;
    let before: string[] = [];

    void action.run(
      async () => {
        try {
          before = (
            await collectPages<Enrollment>(
              '/enrollments',
              { student_id: body.student_id },
              timeoutSignal(),
            )
          ).map((row) => row.id);
          sent = true;
          const enrollment = await action.send<Output<'/api/v1/enrollments', 'post', 201>>(
            '/enrollments',
            { method: 'POST', body },
            true,
          );
          navigate('/admin?ho-so=' + enrollment.id, {
            state: { createdEnrollmentId: enrollment.id },
          });
        } catch (error) {
          if (sent && uncertainWrite(error)) {
            const attempt = { body, before, matches: [] };
            setPending(attempt);
            await reconcile(attempt);
            return;
          }
          const fields = serverFields(error, FIELD_COPY);
          setErrors(fields);
          focusField('setup-', fields);
          if (errorCode(error) === 'NOT_FOUND') {
            setStale(true);
            invalidateTeachersCache();
            options.reload();
          }
          throw error;
        }
      },
      (error) =>
        errorCode(error) === 'NOT_FOUND'
          ? 'Không thể tạo hồ sơ với thông tin vừa chọn. Hãy kiểm tra lại học viên, giáo viên và khóa học.'
          : errorCode(error) === 'VALIDATION_FAILED' &&
              Object.keys(serverFields(error, FIELD_COPY)).length
            ? ''
            : errorMessage(error),
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="ghost" size="sm" className="-ml-2.5 text-muted-foreground">
            <Link to="/admin/ho-so">
              <IconArrowLeft data-icon="inline-start" />
              Về hồ sơ học
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/yeu-cau-ghi-danh">Duyệt yêu cầu ghi danh</Link>
          </Button>
        </div>
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Tạo hồ sơ học</h1>
          <p className="text-sm text-muted-foreground">
            Chọn học viên, khóa học và giáo viên phụ trách.
          </p>
        </div>
      </div>

      {options.result.state === 'loading' ? (
        <Card className="py-6">
          <CardContent className="flex items-center justify-center gap-2 px-5 text-sm text-muted-foreground">
            <Spinner />
            <span>Đang tải…</span>
          </CardContent>
        </Card>
      ) : options.result.state === 'error' ? (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>{options.result.message}</span>
            <Button type="button" variant="outline" size="sm" onClick={options.reload}>
              Thử lại
            </Button>
          </AlertDescription>
        </Alert>
      ) : !options.result.data.students.length ||
        !options.result.data.teachers.length ||
        !options.result.data.courses.length ? (
        <Card className="py-4">
          <CardContent className="px-5">
            <Empty className="border border-dashed">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  {!options.result.data.courses.length ? <IconBook /> : <IconUserPlus />}
                </EmptyMedia>
                <EmptyTitle className="text-base font-medium">Chưa đủ dữ liệu tạo hồ sơ</EmptyTitle>
                <EmptyDescription>
                  {!options.result.data.students.length
                    ? 'Chưa có học viên đang hoạt động. Tiếp nhận đăng ký và cấp tài khoản học viên trước khi tạo hồ sơ học.'
                    : !options.result.data.teachers.length
                      ? 'Chưa có giáo viên đang hoạt động. Tiếp nhận hồ sơ giáo viên trước khi phân công.'
                      : 'Chưa có khóa học đang áp dụng. Hãy thêm khóa học trước khi tạo hồ sơ học.'}
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button asChild variant="outline" size="sm">
                  <Link
                    to={
                      !options.result.data.students.length || !options.result.data.teachers.length
                        ? '/admin/dang-ky'
                        : '/admin/khoa-hoc'
                    }
                  >
                    {!options.result.data.students.length || !options.result.data.teachers.length
                      ? 'Mở hồ sơ đăng ký'
                      : 'Mở khóa học'}
                  </Link>
                </Button>
              </EmptyContent>
            </Empty>
          </CardContent>
        </Card>
      ) : (
        <Card aria-labelledby="enrollment-form-title" className="gap-5 py-5">
          <CardHeader className="border-b px-5 pb-4">
            <CardTitle id="enrollment-form-title" className="text-base font-semibold">
              Thông tin học tập
            </CardTitle>
            <CardDescription className="text-xs">
              Số buổi chỉ được cộng sau khi xác nhận thanh toán.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-5 px-5">
            <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-5">
              <FieldGroup className="gap-4">
                <Field data-invalid={fieldErrors.student_id ? true : undefined}>
                  <FieldLabel htmlFor="setup-student_id">Học viên</FieldLabel>
                  <AdminSelect
                    id="setup-student_id"
                    value={values.student_id}
                    onChange={(event) => setValues({ ...values, student_id: event.target.value })}
                    disabled={action.busy || Boolean(pending)}
                    aria-invalid={Boolean(fieldErrors.student_id)}
                    aria-describedby={fieldErrors.student_id ? 'setup-student_id-error' : undefined}
                  >
                    <option value="">Chọn học viên</option>
                    {values.student_id && !student && (
                      <option value={values.student_id} disabled>
                        Tài khoản đã chọn không còn hoạt động
                      </option>
                    )}
                    {options.result.data.students.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.display_name} · {row.email}
                      </option>
                    ))}
                  </AdminSelect>
                  {fieldErrors.student_id && (
                    <FieldError id="setup-student_id-error">{fieldErrors.student_id}</FieldError>
                  )}
                </Field>

                <Field data-invalid={fieldErrors.course_id ? true : undefined}>
                  <FieldLabel htmlFor="setup-course_id">Khóa học</FieldLabel>
                  <AdminSelect
                    id="setup-course_id"
                    value={values.course_id}
                    onChange={(event) => {
                      setPolicyOverride(undefined);
                      setValues({ ...values, course_id: event.target.value });
                    }}
                    disabled={action.busy || Boolean(pending)}
                    aria-invalid={Boolean(fieldErrors.course_id)}
                    aria-describedby={fieldErrors.course_id ? 'setup-course_id-error' : undefined}
                  >
                    <option value="">Chọn khóa học</option>
                    {values.course_id && !course && (
                      <option value={values.course_id} disabled>
                        Khóa học đã chọn không còn áp dụng
                      </option>
                    )}
                    {options.result.data.courses.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.title} · {row.package_units} buổi
                      </option>
                    ))}
                  </AdminSelect>
                  {fieldErrors.course_id && (
                    <FieldError id="setup-course_id-error">{fieldErrors.course_id}</FieldError>
                  )}
                </Field>

                <Field data-invalid={fieldErrors.mentor_id ? true : undefined}>
                  <FieldLabel htmlFor="setup-mentor_id">Giáo viên phụ trách</FieldLabel>
                  <AdminSelect
                    id="setup-mentor_id"
                    value={values.mentor_id}
                    onChange={(event) => setValues({ ...values, mentor_id: event.target.value })}
                    disabled={action.busy || Boolean(pending)}
                    aria-invalid={Boolean(fieldErrors.mentor_id)}
                    aria-describedby={
                      fieldErrors.mentor_id ? 'setup-mentor_id-error' : 'setup-mentor_id-help'
                    }
                  >
                    <option value="">Chọn giáo viên</option>
                    {values.mentor_id && !teacher && (
                      <option value={values.mentor_id} disabled>
                        Giáo viên đã chọn không còn hoạt động
                      </option>
                    )}
                    {options.result.data.teachers.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.display_name}
                      </option>
                    ))}
                  </AdminSelect>
                  <FieldDescription id="setup-mentor_id-help">
                    Theo dõi năng lực và xây dựng lộ trình.
                  </FieldDescription>
                  {fieldErrors.mentor_id && (
                    <FieldError id="setup-mentor_id-error">{fieldErrors.mentor_id}</FieldError>
                  )}
                </Field>

                <Field>
                  <FieldLabel htmlFor="setup-onboarding_policy">Chính sách đầu vào</FieldLabel>
                  <AdminSelect
                    id="setup-onboarding_policy"
                    value={effectivePolicy}
                    onChange={(event) =>
                      setPolicyOverride(event.target.value as Course['onboarding_policy'])
                    }
                    disabled={action.busy || Boolean(pending)}
                    aria-describedby="setup-onboarding_policy-help"
                  >
                    <option value="flexible">{onboardingPolicies.flexible}</option>
                    <option value="diagnostic_required">
                      {onboardingPolicies.diagnostic_required}
                    </option>
                  </AdminSelect>
                  <FieldDescription id="setup-onboarding_policy-help">
                    Mặc định theo khóa học; điều chỉnh riêng nếu cần.
                  </FieldDescription>
                </Field>
              </FieldGroup>

              {action.error && (
                <Alert variant="destructive">
                  <AlertDescription>{action.error}</AlertDescription>
                </Alert>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button type="submit" disabled={action.busy || Boolean(pending)}>
                  {action.busy ? 'Đang kiểm tra và tạo…' : 'Tạo hồ sơ học'}
                </Button>
              </div>
            </form>

            {pending && (
              <Alert role="status">
                <AlertTitle>
                  <h3>
                    {pending.matches.length === 1
                      ? 'Đã tìm thấy hồ sơ cùng thông tin'
                      : 'Chưa xác nhận được kết quả tạo hồ sơ'}
                  </h3>
                </AlertTitle>
                <AlertDescription className="flex flex-col gap-3">
                  <p>
                    {pending.matches.length === 1
                      ? 'Hồ sơ đã xuất hiện trong danh sách. Mở hồ sơ để kiểm tra trước khi tạo thêm.'
                      : pending.matches.length > 1
                        ? 'Có nhiều hồ sơ cùng thông tin. Hãy kiểm tra danh sách hồ sơ học trước khi tạo thêm.'
                        : 'Thông tin bạn chọn vẫn được giữ. Hãy kiểm tra lại kết quả trước khi tạo thêm hồ sơ.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {match ? (
                      <Button asChild size="sm">
                        <Link to={'/admin?ho-so=' + match.id}>Mở hồ sơ học</Link>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={action.busy}
                        onClick={() => void action.run(() => reconcile(pending))}
                      >
                        {action.busy ? 'Đang kiểm tra…' : 'Kiểm tra lại kết quả'}
                      </Button>
                    )}
                    {pending.matches.length > 1 && (
                      <Button asChild variant="link" size="sm">
                        <Link to="/admin/ho-so">Mở danh sách hồ sơ học</Link>
                      </Button>
                    )}
                  </div>
                </AlertDescription>
              </Alert>
            )}

            <Separator />

            <section aria-labelledby="setup-summary-title" className="flex flex-col gap-3">
              <h2 id="setup-summary-title" className="text-sm font-semibold">
                Tóm tắt hồ sơ
              </h2>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/30 p-3">
                  <dt className="text-xs text-muted-foreground">Học viên</dt>
                  <dd className="font-medium">{student?.display_name ?? 'Chưa chọn học viên'}</dd>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/30 p-3">
                  <dt className="text-xs text-muted-foreground">Khóa học</dt>
                  <dd className="font-medium">{course?.title ?? 'Chưa chọn khóa học'}</dd>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/30 p-3">
                  <dt className="text-xs text-muted-foreground">Số buổi theo khóa học</dt>
                  <dd className="tabular-nums">
                    {course ? `${course.package_units} buổi` : 'Chưa có thông tin'}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/30 p-3">
                  <dt className="text-xs text-muted-foreground">Học phí</dt>
                  <dd className="tabular-nums">
                    {course ? vnd.format(course.price_vnd) : 'Chưa có thông tin'}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/30 p-3">
                  <dt className="text-xs text-muted-foreground">Giáo viên phụ trách lộ trình</dt>
                  <dd>{teacher?.display_name ?? 'Chưa chọn giáo viên'}</dd>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/30 p-3">
                  <dt className="text-xs text-muted-foreground">Chính sách đầu vào</dt>
                  <dd>{course ? onboardingPolicies[effectivePolicy] : 'Chưa có thông tin'}</dd>
                </div>
              </dl>
            </section>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
