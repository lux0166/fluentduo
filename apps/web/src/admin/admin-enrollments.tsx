import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, useLocation, useSearchParams } from 'react-router';
import {
  IconAlertTriangle,
  IconArrowRight,
  IconAward,
  IconCalendar,
  IconCreditCard,
  IconRobot,
  IconSearch,
  IconUserEdit,
  IconUsers,
  IconWallet,
  IconX,
} from '@tabler/icons-react';
import {
  cacheStudentProfile,
  collectPages,
  listPath,
  readStudentProfile,
  request,
  timeoutSignal,
  useAction,
  useLoad,
} from '../api';
import type { Enrollment, Input, Output } from '../api';
import { useAiConsent } from '../ai-consent';
import { formatVnd } from '../billing-types';
import { copy, errorCode, errorMessage, onboardingPolicies, onboardingStatuses } from '../copy';
import { calendarDate, timeLabel } from '../dates';
import { enrollmentStatuses, readEnrollment } from '../enrollment-management';
import { RecordComparison, useRecordEdit } from '../record-edit';
import { focusField, serverFields } from '../setup-forms';
import type { StudentProfileRecord } from '../student-profile';
import { LoadState } from '../ui';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/admin/ui/dialog';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/admin/ui/empty';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/admin/ui/field';
import { Input as TextInput } from '@/admin/ui/input';
import { Separator } from '@/admin/ui/separator';
import { Skeleton } from '@/admin/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/ui/table';
import { Textarea } from '@/admin/ui/textarea';
import { AdminEnrollmentSection } from './admin-enrollment-toolbar';
import { hasAdminPermission, hasAnyAdminPermission, useAdminUser } from './admin-permissions';
import { AdminSelect } from './admin-select';

type EnrollmentPatch = Input<'/api/v1/enrollments/{id}', 'patch'>;
type StudentPatch = Input<'/api/v1/students/{id}', 'patch'>;
type Teacher = Output<'/api/v1/users'>['items'][number];
type Consent = Output<'/api/v1/enrollments/{id}/ai-consent'>;
type Operation = 'mentor' | 'status' | 'onboarding_policy';

const MANAGE_MESSAGES = {
  mentor_id: 'Chọn giáo viên đang hoạt động để phụ trách hồ sơ.',
  status: 'Chọn trạng thái hồ sơ.',
  onboarding_policy: 'Chọn chính sách đầu vào khác với chính sách hiện tại.',
  reason: 'Nhập lý do thay đổi từ 1 đến 1.000 ký tự.',
};

const PROFILE_MESSAGES = {
  contact: 'Thông tin liên hệ không được dài quá 300 ký tự.',
  target_description: 'Mục tiêu học không được dài quá 2.000 ký tự.',
  weekly_study_goal_days: 'Chọn mục tiêu từ 1 đến 7 ngày mỗi tuần.',
};

const POLICY_CONSEQUENCES: Record<Enrollment['onboarding_policy_snapshot'], string> = {
  flexible:
    'Học viên có thể đặt buổi học ngay với bất kỳ giáo viên đang nhận lịch mà không cần chờ buổi đánh giá đầu vào.',
  diagnostic_required:
    'Nếu hồ sơ chưa có cả đánh giá năng lực hiệu lực và lộ trình đã công bố, học viên chỉ được đặt 1 buổi đánh giá đầu vào với giáo viên phụ trách.',
};

const STATUS_CONSEQUENCES: Record<Enrollment['status'], string> = {
  active:
    'Học viên có thể đặt buổi mới theo số buổi còn lại. Các buổi đã đặt và lịch sử học được giữ nguyên.',
  paused:
    'Học viên không thể đặt buổi mới. Các buổi đã đặt vẫn được giữ và giáo viên có thể ghi nhận kết quả. Số buổi không thay đổi.',
  closed:
    'Chỉ có thể kết thúc hồ sơ khi không còn buổi đã đặt hoặc buổi đang giữ chỗ. Số buổi hiện có và lịch sử học được giữ nguyên; thao tác này không hoàn học phí.',
};

const STATUS_BADGE_VARIANTS: Record<Enrollment['status'], 'success' | 'warning' | 'secondary'> = {
  active: 'success',
  paused: 'warning',
  closed: 'secondary',
};

const SUBNAV_LINKS = [
  ['/admin/ho-so', 'Hồ sơ học'],
  ['/admin/danh-gia', 'Đánh giá'],
  ['/admin/lo-trinh', 'Lộ trình'],
  ['/admin/bai-tap', 'Bài tập'],
  ['/admin/tien-bo', 'Tiến bộ'],
  ['/admin/lich-su', 'Nhật ký thay đổi'],
] as const;

const CLOSE_ICON_CLASS =
  'absolute top-4 right-4 rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none';

function EnrollmentSubnav({ enrollmentId }: { enrollmentId: string }) {
  return (
    <nav
      aria-label="Nội dung hồ sơ học"
      className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-card p-1.5"
    >
      {SUBNAV_LINKS.map(([path, label]) => (
        <NavLink
          key={path}
          to={`${path}?ho-so=${enrollmentId}`}
          end
          className={({ isActive }) =>
            cn(
              'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
              isActive
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-accent hover:text-foreground',
            )
          }
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

function EnrollmentEditDialog({
  enrollment,
  operation,
  current,
  close,
  saved,
}: {
  enrollment: Enrollment;
  operation: Operation | undefined;
  current: (row: Enrollment) => void;
  close: () => void;
  saved: (row: Enrollment, op: Operation) => void;
}) {
  if (!operation) return null;

  return (
    <EnrollmentEditBody
      key={`${enrollment.id}:${operation}`}
      enrollment={enrollment}
      operation={operation}
      current={current}
      close={close}
      saved={(row) => saved(row, operation)}
    />
  );
}

function EnrollmentEditBody({
  enrollment,
  operation,
  current,
  close,
  saved,
}: {
  enrollment: Enrollment;
  operation: Operation;
  current: (row: Enrollment) => void;
  close: () => void;
  saved: (row: Enrollment) => void;
}) {
  const [baseline, setBaseline] = useState(enrollment);
  const [learnerConsentFor, setLearnerConsentFor] = useState<string>();
  const [values, setValues] = useState({
    mentor_id: enrollment.mentor_id,
    status: enrollment.status,
    onboarding_policy: enrollment.onboarding_policy_snapshot,
    reason: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [choice, setChoice] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const focused = useRef(false);

  const options = useLoad(enrollment.id + ':manage:' + operation, (signal) =>
    operation === 'mentor'
      ? collectPages<Teacher>('/users', { role: 'teacher' }, signal)
      : Promise.resolve([] as Teacher[]),
  );
  const teachers = options.result.state === 'ready' ? options.result.data : [];

  const edit = useRecordEdit<Enrollment, EnrollmentPatch>({
    read: () => readEnrollment(enrollment, timeoutSignal()),
    write: (body) =>
      request<Enrollment>('/enrollments/' + enrollment.id, { method: 'PATCH', body }),
    matches: (row, body) =>
      (body.mentor_id === undefined || row.mentor_id === body.mentor_id) &&
      (body.status === undefined || row.status === body.status) &&
      (body.onboarding_policy === undefined ||
        row.onboarding_policy_snapshot === body.onboarding_policy),
    saved,
    current,
  });

  const field =
    operation === 'mentor' ? 'mentor_id' : operation === 'status' ? 'status' : 'onboarding_policy';
  const baselineValue =
    operation === 'mentor'
      ? baseline.mentor_id
      : operation === 'status'
        ? baseline.status
        : baseline.onboarding_policy_snapshot;
  const locked = edit.busy || edit.mode !== 'ready';

  useEffect(() => {
    if (!edit.busy && Object.keys(errors).length) {
      focusField('manage-', errors);
    } else if (edit.mode !== 'ready' && !edit.busy) {
      form.current
        ?.querySelector<HTMLButtonElement>('.record-comparison button:not(:disabled)')
        ?.focus();
    } else if (options.result.state === 'ready' && !focused.current) {
      document.getElementById('manage-' + field)?.focus();
      focused.current = true;
    }
  }, [edit.busy, edit.mode, errors, options.result.state, field]);

  function choose(load: boolean) {
    if (!edit.latest || !edit.canChoose) return;
    setBaseline(edit.latest);
    if (load) {
      setValues({
        ...values,
        mentor_id: edit.latest.mentor_id,
        status: edit.latest.status,
        onboarding_policy: edit.latest.onboarding_policy_snapshot,
      });
    }
    setChoice(
      load
        ? 'Đang dùng thông tin đã lưu. Lý do đang nhập vẫn được giữ.'
        : 'Đã giữ nội dung đang nhập. Kiểm tra hệ quả và chọn lưu để gửi lại.',
    );
    setErrors({});
    edit.resolve();
    requestAnimationFrame(() => {
      document.getElementById('manage-' + field)?.focus();
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    const invalid: Record<string, string> = {};
    if (values[field] === baselineValue) {
      invalid[field] =
        operation === 'mentor'
          ? 'Chọn giáo viên khác với người đang phụ trách.'
          : operation === 'status'
            ? 'Chọn trạng thái khác với trạng thái hiện tại.'
            : 'Chọn chính sách đầu vào khác với chính sách hiện tại.';
    }
    if (
      operation === 'mentor' &&
      !teachers.some((row) => row.id === values.mentor_id && row.status === 'active')
    ) {
      invalid.mentor_id = MANAGE_MESSAGES.mentor_id;
    }
    if (!values.reason.trim() || values.reason.trim().length > 1000) {
      invalid.reason = MANAGE_MESSAGES.reason;
    }
    setErrors(invalid);
    focusField('manage-', invalid);
    if (Object.keys(invalid).length) return;
    setChoice('');
    const body: EnrollmentPatch = {
      version: baseline.version,
      reason: values.reason.trim(),
      ...(operation === 'mentor'
        ? {
            mentor_id: values.mentor_id,
            ...(learnerConsentFor === values.mentor_id && {
              learner_consented_to_mentor_change: true,
            }),
          }
        : operation === 'status'
          ? { status: values.status }
          : { onboarding_policy: values.onboarding_policy }),
    };
    void edit.submit(body, (error) => {
      const nextErrors = serverFields(error, MANAGE_MESSAGES);
      if (errorCode(error) === 'ACTIVE_LESSONS') {
        nextErrors.status =
          'Chưa thể kết thúc hồ sơ vì còn buổi đã đặt hoặc buổi đang giữ chỗ. Hãy kiểm tra và xử lý các buổi đó trước khi thử lại.';
      }
      if (errorCode(error) === 'NOT_FOUND' && operation === 'mentor') {
        nextErrors.mentor_id =
          'Giáo viên này không còn nhận phân công. Hãy chọn giáo viên khác trong danh sách đã cập nhật.';
        options.reload();
      }
      setErrors(nextErrors);
      return Object.keys(nextErrors).length ? '' : errorMessage(error);
    });
  }

  const dialogTitle =
    operation === 'mentor'
      ? 'Đổi giáo viên phụ trách'
      : operation === 'status'
        ? 'Cập nhật trạng thái hồ sơ'
        : 'Cập nhật chính sách đầu vào';

  return (
    <Dialog open onOpenChange={(next) => !next && !edit.busy && close()}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto overflow-x-hidden sm:max-w-lg"
        onEscapeKeyDown={(event) => {
          if (edit.busy) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{dialogTitle}</DialogTitle>
          <DialogDescription>
            {enrollment.student_display_name ?? 'Học viên'} · {enrollment.course_title_snapshot}
          </DialogDescription>
        </DialogHeader>

        {options.result.state !== 'ready' ? (
          <LoadState
            {...(options.result.state === 'error' && {
              message: options.result.message,
              retry: options.reload,
            })}
          />
        ) : (
          <form
            ref={form}
            noValidate
            onSubmit={handleSubmit}
            className="flex min-w-0 flex-col gap-4"
          >
            <FieldGroup className="gap-4">
              {operation === 'mentor' ? (
                <Field data-invalid={errors.mentor_id ? true : undefined}>
                  <FieldLabel htmlFor="manage-mentor_id">Giáo viên phụ trách mới</FieldLabel>
                  <AdminSelect
                    id="manage-mentor_id"
                    disabled={locked}
                    value={values.mentor_id}
                    aria-invalid={Boolean(errors.mentor_id)}
                    aria-describedby={errors.mentor_id ? 'manage-mentor_id-error' : undefined}
                    onChange={(event) => setValues({ ...values, mentor_id: event.target.value })}
                  >
                    {!teachers.some(
                      (row) => row.id === values.mentor_id && row.status === 'active',
                    ) && (
                      <option value={values.mentor_id} disabled>
                        Giáo viên hiện không nhận phân công
                      </option>
                    )}
                    {teachers
                      .filter((row) => row.status === 'active')
                      .map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.display_name}
                        </option>
                      ))}
                  </AdminSelect>
                  {errors.mentor_id && (
                    <FieldError id="manage-mentor_id-error">{errors.mentor_id}</FieldError>
                  )}
                </Field>
              ) : operation === 'status' ? (
                <Field data-invalid={errors.status ? true : undefined}>
                  <FieldLabel htmlFor="manage-status">Trạng thái mới</FieldLabel>
                  <AdminSelect
                    id="manage-status"
                    disabled={locked}
                    value={values.status}
                    aria-invalid={Boolean(errors.status)}
                    aria-describedby={errors.status ? 'manage-status-error' : undefined}
                    onChange={(event) =>
                      setValues({ ...values, status: event.target.value as Enrollment['status'] })
                    }
                  >
                    {Object.entries(enrollmentStatuses).map(([value, name]) => (
                      <option key={value} value={value}>
                        {name}
                      </option>
                    ))}
                  </AdminSelect>
                  {errors.status && (
                    <FieldError id="manage-status-error">{errors.status}</FieldError>
                  )}
                </Field>
              ) : (
                <Field data-invalid={errors.onboarding_policy ? true : undefined}>
                  <FieldLabel htmlFor="manage-onboarding_policy">Chính sách đầu vào mới</FieldLabel>
                  <AdminSelect
                    id="manage-onboarding_policy"
                    disabled={locked}
                    value={values.onboarding_policy}
                    aria-invalid={Boolean(errors.onboarding_policy)}
                    aria-describedby={
                      errors.onboarding_policy ? 'manage-onboarding_policy-error' : undefined
                    }
                    onChange={(event) =>
                      setValues({
                        ...values,
                        onboarding_policy: event.target
                          .value as Enrollment['onboarding_policy_snapshot'],
                      })
                    }
                  >
                    {Object.entries(onboardingPolicies).map(([value, name]) => (
                      <option key={value} value={value}>
                        {name}
                      </option>
                    ))}
                  </AdminSelect>
                  {errors.onboarding_policy && (
                    <FieldError id="manage-onboarding_policy-error">
                      {errors.onboarding_policy}
                    </FieldError>
                  )}
                </Field>
              )}
              {operation === 'mentor' && values.mentor_id !== baseline.mentor_id && (
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    disabled={locked}
                    checked={learnerConsentFor === values.mentor_id}
                    onChange={(event) =>
                      setLearnerConsentFor(event.target.checked ? values.mentor_id : undefined)
                    }
                  />
                  Học viên đã đồng ý đổi giáo viên. Cần xác nhận với gói đầu đã thanh toán.
                </label>
              )}

              <div className="rounded-lg border bg-muted/40 p-3 text-sm">
                <p className="font-medium text-foreground">Khi lưu thay đổi</p>
                <p className="mt-1 text-muted-foreground">
                  {operation === 'mentor'
                    ? 'Giáo viên mới sẽ phụ trách hồ sơ và lộ trình. Các buổi đã đặt vẫn do giáo viên của từng buổi giảng dạy; lịch và số buổi không thay đổi.'
                    : operation === 'status'
                      ? STATUS_CONSEQUENCES[values.status]
                      : POLICY_CONSEQUENCES[values.onboarding_policy]}
                </p>
              </div>

              <Field data-invalid={errors.reason ? true : undefined}>
                <FieldLabel htmlFor="manage-reason">Lý do thay đổi</FieldLabel>
                <Textarea
                  id="manage-reason"
                  rows={3}
                  maxLength={1000}
                  disabled={locked}
                  value={values.reason}
                  onChange={(event) => setValues({ ...values, reason: event.target.value })}
                  aria-invalid={Boolean(errors.reason)}
                  aria-describedby={
                    'manage-reason-help' + (errors.reason ? ' manage-reason-error' : '')
                  }
                />
                <FieldDescription id="manage-reason-help">
                  Bắt buộc. Tối đa 1.000 ký tự.
                </FieldDescription>
                {errors.reason && <FieldError id="manage-reason-error">{errors.reason}</FieldError>}
              </Field>
            </FieldGroup>

            {choice && (
              <Alert role="status">
                <AlertDescription>{choice}</AlertDescription>
              </Alert>
            )}

            {edit.error && (
              <Alert variant="destructive">
                <AlertDescription>{edit.error}</AlertDescription>
              </Alert>
            )}

            <RecordComparison
              mode={edit.mode}
              latest={Boolean(edit.latest)}
              canChoose={edit.canChoose}
              busy={edit.busy}
              check={() => void edit.check()}
              keep={() => choose(false)}
              load={() => choose(true)}
            >
              {edit.latest && (
                <dl className="detail-list">
                  <div>
                    <dt>Trạng thái</dt>
                    <dd>{enrollmentStatuses[edit.latest.status]}</dd>
                  </div>
                  {operation === 'onboarding_policy' && (
                    <div>
                      <dt>Chính sách đầu vào</dt>
                      <dd>{onboardingPolicies[edit.latest.onboarding_policy_snapshot]}</dd>
                    </div>
                  )}
                  {operation === 'mentor' && (
                    <div>
                      <dt>Giáo viên phụ trách</dt>
                      <dd>
                        {teachers.find((row) => row.id === edit.latest?.mentor_id)?.display_name ??
                          'Chưa tải được tên giáo viên.'}
                      </dd>
                    </div>
                  )}
                </dl>
              )}
            </RecordComparison>

            <DialogFooter>
              <Button type="button" variant="outline" disabled={edit.busy} onClick={close}>
                Đóng
              </Button>
              <Button type="submit" disabled={locked}>
                {edit.busy
                  ? 'Đang lưu…'
                  : operation === 'mentor'
                    ? 'Lưu giáo viên phụ trách'
                    : operation === 'onboarding_policy'
                      ? 'Lưu chính sách đầu vào'
                      : 'Lưu trạng thái hồ sơ'}
              </Button>
            </DialogFooter>
          </form>
        )}

        <DialogClose
          type="button"
          aria-label="Đóng"
          disabled={edit.busy}
          className={CLOSE_ICON_CLASS}
        >
          <IconX className="size-4" />
          <span className="sr-only">Đóng</span>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

function StudentProfileEditDialog({
  profile,
  open,
  current,
  close,
  saved,
}: {
  profile: StudentProfileRecord;
  open: boolean;
  current: (row: StudentProfileRecord) => void;
  close: () => void;
  saved: (row: StudentProfileRecord) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto overflow-x-hidden sm:max-w-lg"
      >
        {open && (
          <StudentProfileEditBody profile={profile} current={current} close={close} saved={saved} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function StudentProfileEditBody({
  profile,
  current,
  close,
  saved,
}: {
  profile: StudentProfileRecord;
  current: (row: StudentProfileRecord) => void;
  close: () => void;
  saved: (row: StudentProfileRecord) => void;
}) {
  const [baseline, setBaseline] = useState(profile);
  const [values, setValues] = useState({
    contact: profile.contact ?? '',
    target_description: profile.target_description,
    weekly_study_goal_days: profile.weekly_study_goal_days ?? 4,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [choice, setChoice] = useState('');
  const form = useRef<HTMLFormElement>(null);

  const edit = useRecordEdit<StudentProfileRecord, StudentPatch>({
    read: async () => {
      const row = await request<StudentProfileRecord>('/students/' + profile.user_id, {
        signal: timeoutSignal(),
      });
      cacheStudentProfile(row);
      return row;
    },
    write: async (body) => {
      const row = await request<StudentProfileRecord>('/students/' + profile.user_id, {
        method: 'PATCH',
        body,
      });
      cacheStudentProfile(row);
      return row;
    },
    matches: (row, body) =>
      (!Object.hasOwn(body, 'contact') || row.contact === body.contact) &&
      (body.target_description === undefined ||
        row.target_description === body.target_description) &&
      (body.weekly_study_goal_days === undefined ||
        (row.weekly_study_goal_days ?? 4) === body.weekly_study_goal_days),
    saved,
    current,
  });

  const locked = edit.busy || edit.mode !== 'ready';

  useEffect(() => {
    if (edit.busy) return;
    if (Object.keys(errors).length) {
      focusField('profile-', errors);
    } else if (edit.mode !== 'ready') {
      form.current
        ?.querySelector<HTMLButtonElement>('.record-comparison button:not(:disabled)')
        ?.focus();
    }
  }, [edit.busy, edit.mode, errors]);

  function choose(load: boolean) {
    if (!edit.latest || !edit.canChoose) return;
    const latest = edit.latest;
    setBaseline(latest);
    if (load) {
      setValues({
        contact: latest.contact ?? '',
        target_description: latest.target_description,
        weekly_study_goal_days: latest.weekly_study_goal_days ?? 4,
      });
    } else {
      const baseContact = baseline.contact ?? '';
      const baseGoalDays = baseline.weekly_study_goal_days ?? 4;
      setValues((prev) => ({
        contact: prev.contact === baseContact ? (latest.contact ?? '') : prev.contact,
        target_description:
          prev.target_description === baseline.target_description
            ? latest.target_description
            : prev.target_description,
        weekly_study_goal_days:
          prev.weekly_study_goal_days === baseGoalDays
            ? (latest.weekly_study_goal_days ?? 4)
            : prev.weekly_study_goal_days,
      }));
    }
    setErrors({});
    edit.resolve();
    setChoice(
      load
        ? 'Đang dùng thông tin đã lưu.'
        : 'Đã giữ nội dung đang nhập. Chọn Lưu thông tin học viên để gửi lại.',
    );
    requestAnimationFrame(() => {
      document.getElementById('profile-contact')?.focus();
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    const contact = values.contact.trim() || null;
    const target = values.target_description.trim();
    const baseGoalDays = baseline.weekly_study_goal_days ?? 4;
    const invalid: Record<string, string> = {};
    if (values.contact.trim().length > 300) invalid.contact = PROFILE_MESSAGES.contact;
    if (target.length > 2000) invalid.target_description = PROFILE_MESSAGES.target_description;
    if (
      !Number.isInteger(values.weekly_study_goal_days) ||
      values.weekly_study_goal_days < 1 ||
      values.weekly_study_goal_days > 7
    ) {
      invalid.weekly_study_goal_days = PROFILE_MESSAGES.weekly_study_goal_days;
    }
    if (
      contact === baseline.contact &&
      target === baseline.target_description &&
      values.weekly_study_goal_days === baseGoalDays
    ) {
      invalid.target_description =
        'Thông tin chưa thay đổi. Sửa nội dung cần cập nhật hoặc đóng form.';
    }
    setErrors(invalid);
    focusField('profile-', invalid);
    if (Object.keys(invalid).length) return;
    const body: StudentPatch = {
      version: baseline.version,
      ...(contact !== baseline.contact && { contact }),
      ...(target !== baseline.target_description && { target_description: target }),
      ...(values.weekly_study_goal_days !== baseGoalDays && {
        weekly_study_goal_days: values.weekly_study_goal_days,
      }),
    };
    setChoice('');
    void edit.submit(body, (error) => {
      const nextErrors = serverFields(error, PROFILE_MESSAGES);
      setErrors(nextErrors);
      return Object.keys(nextErrors).length ? '' : errorMessage(error);
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Sửa thông tin học viên</DialogTitle>
        <DialogDescription>{profile.display_name}</DialogDescription>
      </DialogHeader>

      <form ref={form} noValidate onSubmit={handleSubmit} className="flex min-w-0 flex-col gap-4">
        <FieldGroup className="gap-4">
          <Field data-invalid={errors.contact ? true : undefined}>
            <FieldLabel htmlFor="profile-contact">Thông tin liên hệ</FieldLabel>
            <Textarea
              id="profile-contact"
              autoFocus
              rows={3}
              maxLength={300}
              disabled={locked}
              value={values.contact}
              onChange={(event) => setValues({ ...values, contact: event.target.value })}
              aria-invalid={Boolean(errors.contact)}
              aria-describedby={
                'profile-contact-help' + (errors.contact ? ' profile-contact-error' : '')
              }
            />
            <FieldDescription id="profile-contact-help">
              Không bắt buộc. Tối đa 300 ký tự.
            </FieldDescription>
            {errors.contact && <FieldError id="profile-contact-error">{errors.contact}</FieldError>}
          </Field>

          <Field data-invalid={errors.target_description ? true : undefined}>
            <FieldLabel htmlFor="profile-target_description">Mục tiêu học</FieldLabel>
            <Textarea
              id="profile-target_description"
              rows={4}
              maxLength={2000}
              disabled={locked}
              value={values.target_description}
              onChange={(event) => setValues({ ...values, target_description: event.target.value })}
              aria-invalid={Boolean(errors.target_description)}
              aria-describedby={
                'profile-target_description-help' +
                (errors.target_description ? ' profile-target_description-error' : '')
              }
            />
            <FieldDescription id="profile-target_description-help">
              Không bắt buộc. Tối đa 2.000 ký tự.
            </FieldDescription>
            {errors.target_description && (
              <FieldError id="profile-target_description-error">
                {errors.target_description}
              </FieldError>
            )}
          </Field>

          <Field data-invalid={errors.weekly_study_goal_days ? true : undefined}>
            <FieldLabel htmlFor="profile-weekly_study_goal_days">
              Mục tiêu tự học mỗi tuần
            </FieldLabel>
            <AdminSelect
              id="profile-weekly_study_goal_days"
              disabled={locked}
              value={String(values.weekly_study_goal_days)}
              onChange={(event) =>
                setValues({ ...values, weekly_study_goal_days: Number(event.target.value) })
              }
            >
              {[1, 2, 3, 4, 5, 6, 7].map((days) => (
                <option key={days} value={days}>
                  {days} ngày/tuần
                </option>
              ))}
            </AdminSelect>
            {errors.weekly_study_goal_days && (
              <FieldError id="profile-weekly_study_goal_days-error">
                {errors.weekly_study_goal_days}
              </FieldError>
            )}
          </Field>
        </FieldGroup>

        {choice && (
          <Alert role="status">
            <AlertDescription>{choice}</AlertDescription>
          </Alert>
        )}

        {edit.error && (
          <Alert variant="destructive">
            <AlertDescription>{edit.error}</AlertDescription>
          </Alert>
        )}

        <RecordComparison
          mode={edit.mode}
          latest={Boolean(edit.latest)}
          canChoose={edit.canChoose}
          busy={edit.busy}
          check={() => void edit.check()}
          keep={() => choose(false)}
          load={() => choose(true)}
        >
          {edit.latest && (
            <dl className="detail-list">
              <div>
                <dt>Thông tin liên hệ</dt>
                <dd>{edit.latest.contact || 'Chưa có thông tin liên hệ.'}</dd>
              </div>
              <div>
                <dt>Mục tiêu học</dt>
                <dd>{edit.latest.target_description || 'Chưa ghi mục tiêu học.'}</dd>
              </div>
              <div>
                <dt>Mục tiêu tự học mỗi tuần</dt>
                <dd>{edit.latest.weekly_study_goal_days ?? 4} ngày/tuần</dd>
              </div>
            </dl>
          )}
        </RecordComparison>

        <DialogFooter>
          <Button type="button" variant="outline" disabled={edit.busy} onClick={close}>
            Đóng
          </Button>
          <Button type="submit" disabled={locked}>
            {edit.busy ? 'Đang lưu…' : 'Lưu thông tin học viên'}
          </Button>
        </DialogFooter>
      </form>

      <DialogClose
        type="button"
        aria-label="Đóng"
        disabled={edit.busy}
        className={CLOSE_ICON_CLASS}
      >
        <IconX className="size-4" />
        <span className="sr-only">Đóng</span>
      </DialogClose>
    </>
  );
}

function AdminAiConsentCard({ enrollment }: { enrollment: Enrollment }) {
  const adminUser = useAdminUser();
  const canManageAiConsent =
    adminUser === undefined || hasAnyAdminPermission(adminUser, ['ai.manage', 'academics.manage']);
  const { result, reload } = useAiConsent(enrollment.id);
  const action = useAction();
  const [target, setTarget] = useState<Consent>();
  const [notice, setNotice] = useState('');
  const [conflict, setConflict] = useState(false);

  const data = result.state === 'ready' ? result.data : undefined;
  const nextAllowed = target ? !target.allowed : false;
  const actionTitle = nextAllowed ? 'Bật đồng thuận AI' : 'Tắt đồng thuận AI';
  const consentPath = '/enrollments/' + encodeURIComponent(enrollment.id) + '/ai-consent';

  return (
    <Card aria-labelledby="admin-ai-consent" className="gap-4 py-5">
      <CardHeader className="flex flex-row items-start justify-between gap-3 px-5 pb-0">
        <div className="flex items-start gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
            <IconRobot className="size-4" />
          </span>
          <div className="flex flex-col gap-0.5">
            <CardTitle id="admin-ai-consent" className="text-base font-semibold">
              Quyền đồng thuận AI
            </CardTitle>
            <CardDescription className="text-xs">Tự luyện và gợi ý AI cho hồ sơ.</CardDescription>
          </div>
        </div>
        {data && (
          <Badge variant={data.allowed ? 'success' : 'secondary'}>
            {data.allowed ? 'Đang bật' : 'Đang tắt'}
          </Badge>
        )}
      </CardHeader>

      <CardContent className="flex flex-col gap-3 px-5 text-sm">
        {conflict && (
          <Alert variant="destructive">
            <AlertDescription>
              Quyền đồng thuận đã thay đổi. Kiểm tra trạng thái mới bên dưới.
            </AlertDescription>
          </Alert>
        )}
        {notice && (
          <Alert role="status">
            <AlertDescription>{notice}</AlertDescription>
          </Alert>
        )}

        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : (
          <>
            <p className="text-muted-foreground">
              {result.data.explicitly_set
                ? 'Đã thiết lập riêng cho hồ sơ.'
                : 'Đang áp dụng chính sách mặc định.'}
              {result.data.updated_at &&
                ` Cập nhật ${calendarDate(result.data.updated_at)} lúc ${timeLabel(result.data.updated_at)}.`}
            </p>
            {!result.data.ai_enabled && (
              <p className="text-xs text-muted-foreground">
                Dịch vụ AI hiện đang tắt trên hệ thống.
              </p>
            )}
            {result.data.can_update && canManageAiConsent && (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    action.clearError();
                    setNotice('');
                    setConflict(false);
                    setTarget(result.data);
                  }}
                >
                  {result.data.allowed ? 'Tắt đồng thuận AI' : 'Bật đồng thuận AI'}
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>

      <Dialog
        open={Boolean(target)}
        onOpenChange={(next) => !next && !action.busy && setTarget(undefined)}
      >
        <DialogContent
          showCloseButton={false}
          className="sm:max-w-md"
          onEscapeKeyDown={(event) => {
            if (action.busy) event.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>{actionTitle}</DialogTitle>
            <DialogDescription>
              {nextAllowed
                ? 'Chỉ bật khi học viên đã đồng ý dùng AI cho hồ sơ này.'
                : 'Việc tắt đồng thuận sẽ chặn yêu cầu AI mới và dừng các lượt xử lý AI đang chờ.'}
            </DialogDescription>
          </DialogHeader>

          {action.error && (
            <Alert variant="destructive">
              <AlertDescription>{action.error}</AlertDescription>
            </Alert>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setTarget(undefined)}
              disabled={action.busy}
            >
              Quay lại
            </Button>
            <Button
              type="button"
              variant={nextAllowed ? 'default' : 'destructive'}
              disabled={action.busy || !target}
              onClick={() => {
                if (!target) return;
                void action.run(
                  async () => {
                    const body: Input<'/api/v1/enrollments/{id}/ai-consent', 'put'> = {
                      allowed: nextAllowed,
                      version: target.version,
                    };
                    await action.send(consentPath, { method: 'PUT', body }, true);
                    setTarget(undefined);
                    setNotice(nextAllowed ? 'Đã bật đồng thuận AI.' : 'Đã tắt đồng thuận AI.');
                    reload();
                  },
                  (error) => {
                    if (errorCode(error) !== 'VERSION_CONFLICT') return errorMessage(error);
                    setTarget(undefined);
                    setConflict(true);
                    reload();
                    return '';
                  },
                );
              }}
            >
              {action.busy ? 'Đang lưu…' : actionTitle}
            </Button>
          </DialogFooter>

          <DialogClose
            type="button"
            aria-label="Đóng"
            disabled={action.busy}
            className={CLOSE_ICON_CLASS}
          >
            <IconX className="size-4" />
            <span className="sr-only">Đóng</span>
          </DialogClose>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function AdminEnrollmentWorkspace({
  enrollment,
  updated,
}: {
  enrollment: Enrollment;
  updated: (row: Enrollment) => void;
}) {
  const adminUser = useAdminUser();
  const canManageAcademics =
    adminUser === undefined || hasAdminPermission(adminUser, 'academics.manage');
  const canViewBilling =
    adminUser === undefined ||
    hasAnyAdminPermission(adminUser, ['billing.view', 'billing.manage', 'billing.refunds.approve']);
  const canViewAiConsent =
    adminUser === undefined ||
    hasAnyAdminPermission(adminUser, [
      'ai.view',
      'ai.manage',
      'academics.view',
      'academics.manage',
    ]);
  const [operation, setOperation] = useState<Operation>();
  const [manageMessage, setManageMessage] = useState('');
  const [savedProfile, setSavedProfile] = useState<StudentProfileRecord>();
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState('');
  const profileHeadingRef = useRef<HTMLHeadingElement>(null);

  const mentorLoad = useLoad(
    `admin-file-mentor:${enrollment.id}:${enrollment.mentor_id}:${enrollment.mentor_display_name ?? ''}`,
    async (signal) => {
      if (enrollment.mentor_display_name) return enrollment.mentor_display_name;
      try {
        const teachers = await collectPages<Output<'/api/v1/users'>['items'][number]>(
          '/users',
          { role: 'teacher' },
          signal,
        );
        return teachers.find(({ id }) => id === enrollment.mentor_id)?.display_name ?? null;
      } catch {
        return null;
      }
    },
  );

  const studentLoad = useLoad(
    `admin-file-student:${enrollment.id}:${enrollment.student_id}`,
    (signal) => readStudentProfile(enrollment.student_id, signal),
  );

  const creditsLoad = useLoad(
    canViewBilling ? `admin-file-credits:${enrollment.id}:${enrollment.version}` : '',
    (signal) =>
      canViewBilling
        ? request<Output<'/api/v1/enrollments/{id}/credit-ledger'>>(
            `/enrollments/${enrollment.id}/credit-ledger?limit=1`,
            { signal },
          )
        : Promise.resolve(null),
  );

  const studentRecord = studentLoad.result.state === 'ready' ? studentLoad.result.data : undefined;
  const profile = savedProfile?.user_id === enrollment.student_id ? savedProfile : studentRecord;
  const teacherName =
    enrollment.mentor_display_name ??
    (mentorLoad.result.state === 'ready' ? mentorLoad.result.data : undefined);

  return (
    <div className="flex flex-col gap-5">
      <EnrollmentSubnav enrollmentId={enrollment.id} />

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-5 lg:col-span-7">
          <Card aria-labelledby="record-management-title" className="record-management gap-4 py-5">
            <CardHeader className="flex flex-row items-start justify-between gap-3 px-5 pb-0">
              <div className="flex min-w-0 flex-col gap-1">
                <CardDescription className="text-xs font-medium tracking-wide uppercase">
                  Hồ sơ & Trạng thái
                </CardDescription>
                <h2
                  id="record-management-title"
                  data-slot="card-title"
                  className="text-xl font-semibold tracking-tight"
                >
                  {profile?.display_name ?? enrollment.student_display_name ?? 'Học viên'}
                </h2>
              </div>
              <Badge variant={STATUS_BADGE_VARIANTS[enrollment.status]} className="pill shrink-0">
                {enrollmentStatuses[enrollment.status]}
              </Badge>
            </CardHeader>

            <CardContent className="flex flex-col gap-4 px-5">
              <dl className="detail-list grid gap-3 text-sm sm:grid-cols-2">
                <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/30 p-3">
                  <dt className="text-xs text-muted-foreground">Khóa học</dt>
                  <dd className="font-medium text-foreground">
                    {enrollment.course_title_snapshot}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/30 p-3">
                  <dt className="text-xs text-muted-foreground">Giáo viên phụ trách</dt>
                  <dd className="font-medium text-foreground">
                    {teacherName ?? 'Chưa có thông tin'}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/30 p-3">
                  <dt className="text-xs text-muted-foreground">Chính sách đầu vào</dt>
                  <dd>{onboardingPolicies[enrollment.onboarding_policy_snapshot]}</dd>
                </div>
                <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/30 p-3">
                  <dt className="text-xs text-muted-foreground">Trạng thái đầu vào</dt>
                  <dd>{onboardingStatuses[enrollment.onboarding_status]}</dd>
                </div>
              </dl>

              {manageMessage && (
                <Alert role="status">
                  <AlertDescription>{manageMessage}</AlertDescription>
                </Alert>
              )}

              {canManageAcademics && (
                <>
                  <Separator />

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setManageMessage('');
                        setOperation('mentor');
                      }}
                    >
                      Đổi giáo viên phụ trách
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setManageMessage('');
                        setOperation('status');
                      }}
                    >
                      Cập nhật trạng thái hồ sơ
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setManageMessage('');
                        setOperation('onboarding_policy');
                      }}
                    >
                      Cập nhật chính sách đầu vào
                    </Button>
                  </div>
                </>
              )}
            </CardContent>

            <EnrollmentEditDialog
              enrollment={enrollment}
              operation={operation}
              current={updated}
              close={() => setOperation(undefined)}
              saved={(row, op) => {
                updated(row);
                setOperation(undefined);
                setManageMessage(
                  op === 'mentor'
                    ? 'Đã đổi giáo viên phụ trách. Các buổi đã đặt giữ nguyên giáo viên.'
                    : op === 'onboarding_policy'
                      ? `Đã cập nhật chính sách đầu vào: ${onboardingPolicies[row.onboarding_policy_snapshot].toLowerCase()}.`
                      : `Đã cập nhật trạng thái hồ sơ: ${enrollmentStatuses[row.status].toLowerCase()}.`,
                );
              }}
            />
          </Card>

          <Card aria-labelledby="student-profile-title" className="student-profile gap-4 py-5">
            <CardHeader className="flex flex-row items-start justify-between gap-3 px-5 pb-0">
              <div className="flex flex-col gap-0.5">
                <h2
                  id="student-profile-title"
                  ref={profileHeadingRef}
                  tabIndex={-1}
                  data-slot="card-title"
                  className="text-base font-semibold"
                >
                  Thông tin học viên
                </h2>
                <CardDescription className="text-xs">
                  {profile?.display_name ?? enrollment.student_display_name ?? 'Học viên'}
                </CardDescription>
              </div>
              {profile && canManageAcademics && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setProfileMessage('');
                    setEditingProfile(true);
                  }}
                >
                  <IconUserEdit data-icon="inline-start" />
                  Sửa thông tin học viên
                </Button>
              )}
            </CardHeader>

            <CardContent className="flex flex-col gap-3 px-5 text-sm">
              {profileMessage && (
                <Alert role="status">
                  <AlertDescription>{profileMessage}</AlertDescription>
                </Alert>
              )}

              {studentLoad.result.state !== 'ready' && !profile ? (
                <LoadState
                  {...(studentLoad.result.state === 'error' && {
                    message: studentLoad.result.message,
                    retry: studentLoad.reload,
                  })}
                />
              ) : (
                profile && (
                  <dl className="detail-list flex flex-col gap-3">
                    <div>
                      <dt className="text-xs text-muted-foreground">Thông tin liên hệ</dt>
                      <dd className="mt-0.5 break-words">
                        {profile.contact || 'Chưa có thông tin liên hệ.'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Mục tiêu học</dt>
                      <dd className="mt-0.5 break-words">
                        {profile.target_description || 'Chưa ghi mục tiêu học.'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Mục tiêu tự học mỗi tuần</dt>
                      <dd className="mt-0.5 tabular-nums">
                        {profile.weekly_study_goal_days ?? 4} ngày/tuần
                      </dd>
                    </div>
                  </dl>
                )
              )}
            </CardContent>

            {profile && (
              <StudentProfileEditDialog
                profile={profile}
                open={editingProfile}
                current={setSavedProfile}
                close={() => setEditingProfile(false)}
                saved={(row) => {
                  setSavedProfile(row);
                  setEditingProfile(false);
                  setProfileMessage(
                    'Đã cập nhật thông tin học viên. Lộ trình đã công bố giữ nguyên.',
                  );
                }}
              />
            )}
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-5 lg:col-span-5">
          <Card role="region" aria-label="Số buổi học" className="gap-4 py-5">
            <CardHeader className="flex flex-row items-start justify-between gap-3 px-5 pb-0">
              <div className="flex items-start gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                  <IconWallet className="size-4" />
                </span>
                <div className="flex flex-col gap-0.5">
                  <CardTitle className="text-base font-semibold">Thanh toán & Buổi học</CardTitle>
                  <CardDescription className="text-xs">
                    Số dư buổi và công nợ hồ sơ.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>

            <CardContent className="flex flex-col gap-4 px-5">
              {!canViewBilling ? (
                <div className="flex flex-col gap-3">
                  <div className="balance-main flex items-baseline justify-between gap-3 rounded-lg border bg-muted/40 px-4 py-3">
                    <span className="text-sm font-medium text-muted-foreground">
                      {copy.available}
                    </span>
                    <span className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
                      {enrollment.credits_available ?? '—'}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Chi tiết sổ cái, lịch sử giao dịch và hoàn tiền chỉ hiển thị với tài khoản có
                    quyền Tài chính.
                  </p>
                </div>
              ) : creditsLoad.result.state !== 'ready' ? (
                <LoadState
                  {...(creditsLoad.result.state === 'error' && {
                    message: creditsLoad.result.message,
                    retry: creditsLoad.reload,
                  })}
                />
              ) : (
                creditsLoad.result.data && (
                  <dl className="flex flex-col gap-3">
                    <div className="balance-main flex items-baseline justify-between gap-3 rounded-lg border bg-muted/40 px-4 py-3">
                      <dt className="text-sm font-medium text-muted-foreground">
                        {copy.available}
                      </dt>
                      <dd className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
                        {creditsLoad.result.data.detailed_totals
                          ? creditsLoad.result.data.detailed_totals.available
                          : creditsLoad.result.data.totals.available}
                      </dd>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div className="flex flex-col gap-0.5 rounded-lg border p-3">
                        <dt className="text-xs text-muted-foreground">{copy.reserved}</dt>
                        <dd className="text-base font-semibold tabular-nums">
                          {creditsLoad.result.data.detailed_totals
                            ? creditsLoad.result.data.detailed_totals.lesson_reserved
                            : creditsLoad.result.data.totals.reserved}
                        </dd>
                      </div>
                      <div className="flex flex-col gap-0.5 rounded-lg border p-3">
                        <dt className="text-xs text-muted-foreground">{copy.consumed}</dt>
                        <dd className="text-base font-semibold tabular-nums">
                          {creditsLoad.result.data.detailed_totals
                            ? creditsLoad.result.data.detailed_totals.consumed
                            : creditsLoad.result.data.totals.consumed}
                        </dd>
                      </div>
                      {creditsLoad.result.data.detailed_totals &&
                        creditsLoad.result.data.detailed_totals.refund_held > 0 && (
                          <div className="flex flex-col gap-0.5 rounded-lg border p-3">
                            <dt className="text-xs text-muted-foreground">Chờ hoàn tiền</dt>
                            <dd className="text-base font-semibold tabular-nums">
                              {creditsLoad.result.data.detailed_totals.refund_held}
                            </dd>
                          </div>
                        )}
                      {creditsLoad.result.data.detailed_totals &&
                        creditsLoad.result.data.detailed_totals.refunded > 0 && (
                          <div className="flex flex-col gap-0.5 rounded-lg border p-3">
                            <dt className="text-xs text-muted-foreground">Đã hoàn tiền</dt>
                            <dd className="text-base font-semibold tabular-nums">
                              {creditsLoad.result.data.detailed_totals.refunded}
                            </dd>
                          </div>
                        )}
                    </div>

                    {enrollment.agreed_price_vnd !== undefined && (
                      <div className="flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-sm">
                        <dt className="text-muted-foreground">Học phí thỏa thuận</dt>
                        <dd className="font-semibold tabular-nums">
                          {formatVnd(enrollment.agreed_price_vnd)}
                        </dd>
                      </div>
                    )}
                  </dl>
                )
              )}

              <div className="flex flex-wrap gap-2">
                {canViewBilling && (
                  <Button asChild size="sm">
                    <Link to={`/admin/thanh-toan?ho-so=${enrollment.id}`}>
                      <IconCreditCard data-icon="inline-start" />
                      Xem thanh toán
                    </Link>
                  </Button>
                )}
                <Button asChild variant="outline" size="sm">
                  <Link to={`/admin/lich-hoc?ho-so=${enrollment.id}`}>
                    <IconCalendar data-icon="inline-start" />
                    Lịch học
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>

          {canViewAiConsent && <AdminAiConsentCard key={enrollment.id} enrollment={enrollment} />}
        </div>
      </div>
    </div>
  );
}

const DIRECTORY_STATUS_OPTIONS: ReadonlyArray<{
  value: '' | Enrollment['status'];
  label: string;
}> = [
  { value: '', label: 'Tất cả' },
  { value: 'active', label: 'Đang học' },
  { value: 'paused', label: 'Tạm dừng' },
  { value: 'closed', label: 'Đã đóng' },
];

const DIRECTORY_SKELETON_ROWS = [0, 1, 2, 3, 4] as const;

function AdminEnrollmentDirectorySkeleton() {
  return (
    <Table aria-label="Đang tải danh sách hồ sơ học">
      <TableHeader>
        <TableRow className="bg-muted/40 hover:bg-muted/40">
          <TableHead className="px-4">Học viên</TableHead>
          <TableHead className="px-4">Khóa học</TableHead>
          <TableHead className="px-4">Giáo viên</TableHead>
          <TableHead className="px-4">Buổi còn lại</TableHead>
          <TableHead className="px-4">Trạng thái</TableHead>
          <TableHead className="px-4">Ngày tạo</TableHead>
          <TableHead className="px-4 text-right">Thao tác</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {DIRECTORY_SKELETON_ROWS.map((row) => (
          <TableRow key={row}>
            <TableCell className="px-4">
              <div className="flex flex-col gap-1.5">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-20" />
              </div>
            </TableCell>
            <TableCell className="px-4">
              <Skeleton className="h-4 w-36" />
            </TableCell>
            <TableCell className="px-4">
              <Skeleton className="h-4 w-28" />
            </TableCell>
            <TableCell className="px-4">
              <Skeleton className="h-5 w-16 rounded-full" />
            </TableCell>
            <TableCell className="px-4">
              <Skeleton className="h-5 w-20 rounded-full" />
            </TableCell>
            <TableCell className="px-4">
              <Skeleton className="h-4 w-20" />
            </TableCell>
            <TableCell className="px-4 text-right">
              <Skeleton className="ml-auto h-8 w-24 rounded-md" />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Directory table view for browsing and filtering admin enrollments (?xem=danh-sach). */
function AdminEnrollmentDirectory() {
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'' | Enrollment['status']>('');
  const [lowCreditsOnly, setLowCreditsOnly] = useState(false);
  const [cursor, setCursor] = useState<string | undefined>();

  const path = listPath('/enrollments', {
    q: query || undefined,
    status: status || undefined,
    low_credits: lowCreditsOnly ? 'true' : undefined,
    limit: '20',
    cursor,
  });

  const { result, reload } = useLoad(path, (signal) =>
    request<Output<'/api/v1/enrollments'>>(path, { signal }),
  );

  const page = result.state === 'ready' ? result.data : undefined;
  const items = page?.items ?? [];
  const visibleItems = items;
  const nextCursor = page?.next_cursor ?? null;
  const hasFilters = Boolean(query || status || lowCreditsOnly);

  function resetFilters() {
    setSearchInput('');
    setQuery('');
    setStatus('');
    setLowCreditsOnly(false);
    setCursor(undefined);
  }

  return (
    <Card aria-label="Danh sách hồ sơ học" className="gap-0 overflow-hidden py-0">
      <CardHeader className="flex flex-col gap-3 border-b px-4 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <IconUsers className="size-4" />
            </span>
            <CardTitle className="text-base font-semibold">Danh sách hồ sơ</CardTitle>
          </div>
          {page && (
            <span className="text-xs text-muted-foreground tabular-nums">
              {visibleItems.length} hồ sơ trên trang
            </span>
          )}
        </div>

        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setQuery(searchInput.trim());
              setCursor(undefined);
            }}
            className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:flex-nowrap"
          >
            <label htmlFor="enrollment-directory-search" className="sr-only">
              Tìm theo học viên, mã hồ sơ hoặc khóa học
            </label>
            <TextInput
              id="enrollment-directory-search"
              type="search"
              maxLength={120}
              value={searchInput}
              onChange={(event) => {
                const next = event.target.value;
                setSearchInput(next);
                if (!next.trim() && query) {
                  setQuery('');
                  setCursor(undefined);
                }
              }}
              placeholder="Tìm học viên, mã hồ sơ hoặc khóa học..."
              aria-label="Tìm theo học viên, mã hồ sơ hoặc khóa học"
              className="min-w-0 flex-1"
            />
            <Button type="submit" variant="outline" size="sm" className="shrink-0">
              <IconSearch data-icon="inline-start" />
              Tìm
            </Button>
          </form>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <label htmlFor="enrollment-directory-status" className="sr-only">
              Trạng thái hồ sơ
            </label>
            <AdminSelect
              id="enrollment-directory-status"
              aria-label="Trạng thái hồ sơ"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as '' | Enrollment['status']);
                setCursor(undefined);
              }}
              className="w-full sm:w-40"
            >
              {DIRECTORY_STATUS_OPTIONS.map((option) => (
                <option key={option.value || 'all'} value={option.value}>
                  {option.label}
                </option>
              ))}
            </AdminSelect>

            <Button
              type="button"
              variant={lowCreditsOnly ? 'default' : 'outline'}
              size="sm"
              aria-pressed={lowCreditsOnly}
              onClick={() => {
                setLowCreditsOnly((prev) => !prev);
                setCursor(undefined);
              }}
            >
              <IconAlertTriangle data-icon="inline-start" />
              Sắp hết buổi
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        {result.state === 'loading' ? (
          <AdminEnrollmentDirectorySkeleton />
        ) : result.state === 'error' ? (
          <div className="p-6">
            <LoadState message={result.message} retry={reload} />
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="p-6">
            <Empty className="py-10 md:py-10">
              <EmptyHeader>
                <EmptyMedia variant="icon" className="bg-muted text-muted-foreground">
                  <IconUsers className="size-5" />
                </EmptyMedia>
                <EmptyTitle className="text-base font-medium">
                  {hasFilters ? 'Không có hồ sơ phù hợp' : 'Chưa có hồ sơ học'}
                </EmptyTitle>
                <EmptyDescription>
                  {hasFilters ? 'Thử đổi từ khóa hoặc bộ lọc.' : 'Tạo hồ sơ mới để bắt đầu.'}
                </EmptyDescription>
              </EmptyHeader>
              {hasFilters && (
                <EmptyContent>
                  <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
                    Xóa bộ lọc
                  </Button>
                </EmptyContent>
              )}
            </Empty>
          </div>
        ) : (
          <Table aria-label="Bảng danh sách hồ sơ học">
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="px-4">Học viên</TableHead>
                <TableHead className="px-4">Khóa học</TableHead>
                <TableHead className="px-4">Giáo viên</TableHead>
                <TableHead className="px-4">Buổi còn lại</TableHead>
                <TableHead className="px-4">Trạng thái</TableHead>
                <TableHead className="px-4">Ngày tạo</TableHead>
                <TableHead className="px-4 text-right">Thao tác</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleItems.map((item) => {
                const isLowCredits = item.credits_available != null && item.credits_available <= 2;
                return (
                  <TableRow key={item.id}>
                    <TableCell className="px-4">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-medium text-foreground">
                          {item.student_display_name ?? 'Học viên'}
                        </span>
                        <span className="font-mono text-xs text-muted-foreground">
                          #{item.id.slice(0, 8)}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[220px] px-4 whitespace-normal text-foreground">
                      {item.course_title_snapshot}
                    </TableCell>
                    <TableCell className="px-4 text-foreground">
                      {item.mentor_display_name ?? 'Chưa phân công'}
                    </TableCell>
                    <TableCell className="px-4 tabular-nums">
                      {item.credits_available == null ? (
                        <span className="text-muted-foreground">—</span>
                      ) : isLowCredits ? (
                        <Badge variant="warning" className="tabular-nums">
                          {item.credits_available} buổi
                        </Badge>
                      ) : (
                        <span className="text-foreground">{item.credits_available} buổi</span>
                      )}
                    </TableCell>
                    <TableCell className="px-4">
                      <Badge variant={STATUS_BADGE_VARIANTS[item.status]}>
                        {enrollmentStatuses[item.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-4 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                      {calendarDate(item.created_at)}
                    </TableCell>
                    <TableCell className="px-4 text-right">
                      <Button asChild variant="outline" size="sm">
                        <Link to={`/admin/ho-so?ho-so=${encodeURIComponent(item.id)}`}>
                          Mở hồ sơ
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}

        {(cursor || nextCursor) && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3">
            {cursor && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCursor(undefined)}
              >
                Về đầu
              </Button>
            )}
            {nextCursor && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCursor(nextCursor)}
              >
                Trang sau
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Admin Enrollments page (/admin/ho-so and legacy /admin?ho-so=). */
export function AdminEnrollmentsPage() {
  const adminUser = useAdminUser();
  const canManageAcademics =
    adminUser === undefined || hasAdminPermission(adminUser, 'academics.manage');
  const canViewQuality = adminUser === undefined || hasAdminPermission(adminUser, 'quality.view');
  const { state, search } = useLocation();
  const [params] = useSearchParams();
  const isListView = params.get('xem') === 'danh-sach';
  const selectedId = params.get('ho-so');
  const detailHref = selectedId
    ? `/admin/ho-so?ho-so=${encodeURIComponent(selectedId)}`
    : '/admin/ho-so';
  const createdId =
    state && typeof state === 'object' && 'createdEnrollmentId' in state
      ? (state as { createdEnrollmentId?: string }).createdEnrollmentId
      : undefined;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Hồ sơ học</h1>
          <p className="text-sm text-muted-foreground">Quản lý hồ sơ, giáo viên và buổi học.</p>
        </div>
        {(canViewQuality || canManageAcademics) && (
          <div className="flex flex-wrap items-center gap-2">
            {canViewQuality && (
              <Button asChild variant="outline" size="sm">
                <Link to="/admin/chat-luong">
                  <IconAward data-icon="inline-start" />
                  Chất lượng giảng dạy
                </Link>
              </Button>
            )}
            {canManageAcademics && (
              <Button asChild variant="outline" size="sm">
                <Link to="/admin/yeu-cau-ghi-danh">Duyệt yêu cầu ghi danh</Link>
              </Button>
            )}
            {canManageAcademics && (
              <Button asChild size="sm">
                <Link to="/admin/ho-so-moi">
                  Tạo hồ sơ học
                  <IconArrowRight data-icon="inline-end" />
                </Link>
              </Button>
            )}
          </div>
        )}
      </div>

      <nav
        aria-label="Chế độ xem hồ sơ học"
        className="flex min-w-0 flex-wrap items-center gap-1 border-b border-border"
      >
        <Link
          to={detailHref}
          aria-current={!isListView ? 'page' : undefined}
          className={cn(
            'relative inline-flex min-h-9 items-center px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
            !isListView
              ? 'text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          Chi tiết hồ sơ
        </Link>
        <Link
          to="/admin/ho-so?xem=danh-sach"
          aria-current={isListView ? 'page' : undefined}
          className={cn(
            'relative inline-flex min-h-9 items-center px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
            isListView
              ? 'text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          Danh sách hồ sơ
        </Link>
      </nav>

      {isListView ? (
        <AdminEnrollmentDirectory />
      ) : (
        <>
          {createdId && createdId === new URLSearchParams(search).get('ho-so') && (
            <Alert role="status">
              <AlertDescription>
                Đã tạo hồ sơ học. Hãy ghi nhận và xác nhận thanh toán để cấp số buổi cho học viên.
              </AlertDescription>
            </Alert>
          )}

          <AdminEnrollmentSection scope="admin:enrollments">
            {(enrollment, updated) => (
              <AdminEnrollmentWorkspace enrollment={enrollment} updated={updated} />
            )}
          </AdminEnrollmentSection>
        </>
      )}
    </div>
  );
}
