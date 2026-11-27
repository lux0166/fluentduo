import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { IconArrowRight } from '@tabler/icons-react';
import { collectPages, timeoutSignal, useAction, useLoad } from './api';
import type { Enrollment, Input, Output } from './api';
import type { Course } from './courses';
import { invalidateTeachersCache, loadTeachers } from './enrollments';
import { errorCode, errorMessage, onboardingPolicies } from './copy';
import { focusField, serverFields, uncertainWrite, vnd } from './setup-forms';
import { Empty, Field, Heading, LoadState, Notice, TextLink } from './ui';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/native-select';

type Student = Output<'/api/v1/users'>['items'][number];
type EnrollmentInput = Input<'/api/v1/enrollments'>;
type Pending = { body: EnrollmentInput; before: string[]; matches: Enrollment[] };
const fieldCopy = {
  student_id: 'Chọn học viên đang hoạt động.',
  course_id: 'Chọn khóa học đang áp dụng.',
  mentor_id: 'Chọn giáo viên đang hoạt động để phụ trách lộ trình.',
};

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
    if (values.student_id && !student)
      fieldErrors.student_id = 'Học viên này không còn hoạt động. Hãy chọn học viên khác.';
    if (values.course_id && !course)
      fieldErrors.course_id = 'Khóa học này không còn áp dụng. Hãy chọn khóa học khác.';
    if (values.mentor_id && !teacher)
      fieldErrors.mentor_id = 'Giáo viên này không còn hoạt động. Hãy chọn giáo viên khác.';
  }
  return (
    <div className="flex flex-col gap-5">
      <div>
        <TextLink to="/admin/ho-so" direction="back">
          Về hồ sơ học
        </TextLink>
      </div>
      <Heading
        title="Tạo hồ sơ học"
        hint="Chọn học viên, khóa học và giáo viên phụ trách lộ trình."
      />
      {options.result.state !== 'ready' ? (
        <LoadState
          {...(options.result.state === 'error' && {
            message: options.result.message,
            retry: options.reload,
          })}
        />
      ) : !options.result.data.students.length ||
        !options.result.data.teachers.length ||
        !options.result.data.courses.length ? (
        <Empty
          action={
            <Button asChild variant="outline">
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
          }
        >
          {!options.result.data.students.length
            ? 'Chưa có học viên đang hoạt động. Tiếp nhận đăng ký và cấp tài khoản học viên trước khi tạo hồ sơ học.'
            : !options.result.data.teachers.length
              ? 'Chưa có giáo viên đang hoạt động. Tiếp nhận hồ sơ giáo viên trước khi phân công.'
              : 'Chưa có khóa học đang áp dụng. Hãy thêm khóa học trước khi tạo hồ sơ học.'}
        </Empty>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
          <Card aria-labelledby="enrollment-form-title">
            <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
              <h2
                id="enrollment-form-title"
                className="text-base font-semibold tracking-tight text-foreground"
              >
                Thông tin học tập
              </h2>
              <form
                className="flex flex-col gap-4"
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  if (pending) return;
                  const invalid: Record<string, string> = {};
                  if (!student) invalid.student_id = fieldCopy.student_id;
                  if (!course) invalid.course_id = fieldCopy.course_id;
                  if (!teacher) invalid.mentor_id = fieldCopy.mentor_id;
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
                        const enrollment = await action.send<
                          Output<'/api/v1/enrollments', 'post', 201>
                        >('/enrollments', { method: 'POST', body }, true);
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
                        const fields = serverFields(error, fieldCopy);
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
                            Object.keys(serverFields(error, fieldCopy)).length
                          ? ''
                          : errorMessage(error),
                  );
                }}
              >
                <Field id="setup-student_id" label="Học viên" error={fieldErrors.student_id}>
                  <NativeSelect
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
                  </NativeSelect>
                </Field>
                <Field id="setup-course_id" label="Khóa học" error={fieldErrors.course_id}>
                  <NativeSelect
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
                  </NativeSelect>
                </Field>
                <Field
                  id="setup-mentor_id"
                  label="Giáo viên phụ trách"
                  help="Theo dõi năng lực và xây dựng lộ trình."
                  error={fieldErrors.mentor_id}
                >
                  <NativeSelect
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
                  </NativeSelect>
                </Field>
                <Field
                  id="setup-onboarding_policy"
                  label="Chính sách đầu vào"
                  help="Mặc định lấy theo khóa học."
                >
                  <NativeSelect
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
                  </NativeSelect>
                </Field>
                {action.error && <Notice error>{action.error}</Notice>}
                <div className="pt-1">
                  <Button type="submit" disabled={action.busy || Boolean(pending)}>
                    <span>{action.busy ? 'Đang kiểm tra và tạo…' : 'Tạo hồ sơ học'}</span>
                    <IconArrowRight data-icon="inline-end" aria-hidden="true" />
                  </Button>
                </div>
              </form>
              {pending && (
                <div
                  className="flex flex-col gap-3 rounded-lg border border-border bg-muted/50 p-4 text-sm"
                  role="status"
                >
                  <h3 className="font-semibold text-foreground">
                    {pending.matches.length === 1
                      ? 'Đã tìm thấy hồ sơ cùng thông tin'
                      : 'Chưa xác nhận được kết quả tạo hồ sơ'}
                  </h3>
                  <p className="text-muted-foreground">
                    {pending.matches.length === 1
                      ? 'Hồ sơ đã xuất hiện trong danh sách. Mở hồ sơ để kiểm tra trước khi tạo thêm.'
                      : pending.matches.length > 1
                        ? 'Có nhiều hồ sơ cùng thông tin. Hãy kiểm tra danh sách hồ sơ học trước khi tạo thêm.'
                        : 'Thông tin bạn chọn vẫn được giữ. Hãy kiểm tra lại kết quả trước khi tạo thêm hồ sơ.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {match ? (
                      <Button asChild>
                        <Link to={'/admin?ho-so=' + match.id}>Mở hồ sơ học</Link>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={action.busy}
                        onClick={() => void action.run(() => reconcile(pending))}
                      >
                        {action.busy ? 'Đang kiểm tra…' : 'Kiểm tra lại kết quả'}
                      </Button>
                    )}
                    {pending.matches.length > 1 && (
                      <TextLink to="/admin/ho-so">Mở danh sách hồ sơ học</TextLink>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
          <aside className="lg:sticky lg:top-6" aria-labelledby="setup-summary-title">
            <Card>
              <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
                <h2
                  id="setup-summary-title"
                  className="text-base font-semibold tracking-tight text-foreground"
                >
                  Thông tin hồ sơ
                </h2>
                <dl className="divide-y divide-border text-sm">
                  <div className="flex flex-col gap-0.5 py-2.5 first:pt-0">
                    <dt className="text-xs font-medium text-muted-foreground">Học viên</dt>
                    <dd className="font-medium text-foreground">
                      {student?.display_name ?? 'Chưa chọn học viên'}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5 py-2.5">
                    <dt className="text-xs font-medium text-muted-foreground">Khóa học</dt>
                    <dd className="font-medium text-foreground">
                      {course?.title ?? 'Chưa chọn khóa học'}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5 py-2.5">
                    <dt className="text-xs font-medium text-muted-foreground">
                      Số buổi theo khóa học
                    </dt>
                    <dd className="font-medium tabular-nums text-foreground">
                      {course ? course.package_units + ' buổi' : 'Chưa có thông tin'}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5 py-2.5">
                    <dt className="text-xs font-medium text-muted-foreground">Học phí</dt>
                    <dd className="font-semibold tabular-nums text-foreground">
                      {course ? vnd.format(course.price_vnd) : 'Chưa có thông tin'}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5 py-2.5">
                    <dt className="text-xs font-medium text-muted-foreground">
                      Giáo viên phụ trách lộ trình
                    </dt>
                    <dd className="font-medium text-foreground">
                      {teacher?.display_name ?? 'Chưa chọn giáo viên'}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5 py-2.5 last:pb-0">
                    <dt className="text-xs font-medium text-muted-foreground">
                      Chính sách đầu vào
                    </dt>
                    <dd className="font-medium text-foreground">
                      {course ? onboardingPolicies[effectivePolicy] : 'Chưa có thông tin'}
                    </dd>
                  </div>
                </dl>
                <p className="rounded-lg border border-border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
                  Tạo hồ sơ chưa cộng buổi học. Số buổi chỉ được cập nhật khi thanh toán được xác
                  nhận.
                </p>
              </CardContent>
            </Card>
          </aside>
        </div>
      )}
    </div>
  );
}
