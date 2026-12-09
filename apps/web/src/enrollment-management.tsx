import { useEffect, useRef, useState } from 'react';
import { ApiError, collectPages, listPath, request, timeoutSignal, useLoad } from './api';
import type { Enrollment, Input, Output } from './api';
import { errorCode, errorMessage, onboardingPolicies, onboardingStatuses } from './copy';
import { EnrollmentHandoffNotesCard } from './enrollment-handoff-notes';
import { focusField, serverFields } from './setup-forms';
import { RecordComparison, useRecordEdit } from './record-edit';
import {
  Field,
  keepFocusedControlVisible,
  LoadState,
  Modal,
  Notice,
  useFormFocusVisibility,
} from './ui';
import { EnrollmentStatusBadge, enrollmentStatusLabels } from './status-badges';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { InfoTip } from '@/components/ui/info-tip';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';

export const enrollmentStatuses = enrollmentStatusLabels;
type Body = Input<'/api/v1/enrollments/{id}', 'patch'>;
type Teacher = Output<'/api/v1/users'>['items'][number];
type Operation = 'mentor' | 'status' | 'onboarding_policy';
const messages = {
  mentor_id: 'Chọn giáo viên đang hoạt động để phụ trách hồ sơ.',
  status: 'Chọn trạng thái hồ sơ.',
  onboarding_policy: 'Chọn chính sách đầu vào khác với chính sách hiện tại.',
  reason: 'Nhập lý do thay đổi từ 1 đến 1.000 ký tự.',
};
const policyConsequences: Record<Enrollment['onboarding_policy_snapshot'], string> = {
  flexible:
    'Học viên có thể đặt buổi học ngay với bất kỳ giáo viên đang nhận lịch mà không cần chờ buổi đánh giá đầu vào.',
  diagnostic_required:
    'Nếu hồ sơ chưa có cả đánh giá năng lực hiệu lực và lộ trình đã công bố, học viên chỉ được đặt 1 buổi đánh giá đầu vào với giáo viên phụ trách.',
};
const consequences = {
  active:
    'Học viên có thể đặt buổi mới theo số buổi còn lại. Các buổi đã đặt và lịch sử học được giữ nguyên.',
  paused:
    'Học viên không thể đặt buổi mới. Các buổi đã đặt vẫn được giữ và giáo viên có thể ghi nhận kết quả. Số buổi không thay đổi.',
  closed:
    'Chỉ có thể kết thúc hồ sơ khi không còn buổi đã đặt hoặc buổi đang giữ chỗ. Số buổi hiện có và lịch sử học được giữ nguyên; thao tác này không hoàn học phí.',
};
export async function readEnrollment(enrollment: Enrollment, signal: AbortSignal) {
  let cursor: string | undefined;
  do {
    const page: Output<'/api/v1/enrollments'> = await request(
      listPath('/enrollments', {
        student_id: enrollment.student_id,
        limit: '50',
        ...(cursor && { cursor }),
      }),
      { signal },
    );
    const row = page.items.find((row) => row.id === enrollment.id);
    if (row) return row;
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  throw new ApiError('NOT_FOUND', 404);
}
export function EnrollmentManagement({
  enrollment,
  updated,
}: {
  enrollment: Enrollment;
  updated: (row: Enrollment) => void;
}) {
  const [operation, setOperation] = useState<Operation>();
  const [message, setMessage] = useState('');
  return (
    <>
      <Card className="record-management" aria-labelledby="record-management-title">
        <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <h2
                id="record-management-title"
                className="text-base font-semibold tracking-tight text-foreground"
              >
                Quản lý hồ sơ học
              </h2>
              <InfoTip label="Thông tin quản lý hồ sơ học">
                Đổi người phụ trách lộ trình hoặc cập nhật trạng thái và chính sách đầu vào.
              </InfoTip>
            </div>
            <EnrollmentStatusBadge status={enrollment.status} />
          </div>
          <dl className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs font-medium text-muted-foreground">Chính sách đầu vào</dt>
              <dd className="text-sm font-medium text-foreground">
                {onboardingPolicies[enrollment.onboarding_policy_snapshot]}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-xs font-medium text-muted-foreground">Trạng thái đầu vào</dt>
              <dd className="text-sm font-medium text-foreground">
                {onboardingStatuses[enrollment.onboarding_status]}
              </dd>
            </div>
          </dl>
          {message && <Notice>{message}</Notice>}
          <div className="flex flex-wrap gap-2 border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setMessage('');
                setOperation('mentor');
              }}
            >
              Đổi giáo viên phụ trách
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setMessage('');
                setOperation('status');
              }}
            >
              Cập nhật trạng thái hồ sơ
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setMessage('');
                setOperation('onboarding_policy');
              }}
            >
              Cập nhật chính sách đầu vào
            </Button>
          </div>
          {operation && (
            <EnrollmentEdit
              enrollment={enrollment}
              operation={operation}
              current={updated}
              close={() => setOperation(undefined)}
              saved={(row) => {
                updated(row);
                setOperation(undefined);
                setMessage(
                  operation === 'mentor'
                    ? 'Đã đổi giáo viên phụ trách. Các buổi đã đặt giữ nguyên giáo viên.'
                    : operation === 'onboarding_policy'
                      ? 'Đã cập nhật chính sách đầu vào: ' +
                        onboardingPolicies[row.onboarding_policy_snapshot].toLowerCase() +
                        '.'
                      : 'Đã cập nhật trạng thái hồ sơ: ' +
                        enrollmentStatuses[row.status].toLowerCase() +
                        '.',
                );
              }}
            />
          )}
        </CardContent>
      </Card>
      <EnrollmentHandoffNotesCard
        enrollmentId={enrollment.id}
        canCreate
        defaultKind="mentor_change"
        fromTeacherId={enrollment.mentor_id}
      />
    </>
  );
}
function EnrollmentEdit({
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
  const visibility = useFormFocusVisibility();
  const options = useLoad(enrollment.id + ':manage:' + operation, (signal) =>
    operation === 'mentor'
      ? collectPages<Teacher>('/users', { role: 'teacher' }, signal)
      : Promise.resolve([] as Teacher[]),
  );
  const teachers = options.result.state === 'ready' ? options.result.data : [];
  const edit = useRecordEdit<Enrollment, Body>({
    read: async () => {
      const row = await readEnrollment(enrollment, timeoutSignal());
      return row;
    },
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
    if (!edit.busy && Object.keys(errors).length) focusField('manage-', errors);
    else if (edit.mode !== 'ready' && !edit.busy) {
      const button = form.current?.querySelector<HTMLButtonElement>(
        '.record-comparison button:not(:disabled)',
      );
      button?.focus();
    } else if (options.result.state === 'ready' && !focused.current) {
      document.getElementById('manage-' + field)?.focus();
      focused.current = true;
    }
  }, [edit.busy, edit.mode, errors, options.result.state, field]);
  function choose(load: boolean) {
    if (!edit.latest || !edit.canChoose) return;
    setBaseline(edit.latest);
    if (load)
      setValues({
        ...values,
        mentor_id: edit.latest.mentor_id,
        status: edit.latest.status,
        onboarding_policy: edit.latest.onboarding_policy_snapshot,
      });
    setChoice(
      load
        ? 'Đang dùng thông tin đã lưu. Lý do đang nhập vẫn được giữ.'
        : 'Đã giữ nội dung đang nhập. Kiểm tra hệ quả và chọn lưu để gửi lại.',
    );
    setErrors({});
    edit.resolve();
    requestAnimationFrame(() => {
      const target = document.getElementById('manage-' + field);
      target?.focus();
      if (target) keepFocusedControlVisible(target);
    });
  }
  return (
    <Modal
      title={
        operation === 'mentor'
          ? 'Đổi giáo viên phụ trách'
          : operation === 'status'
            ? 'Cập nhật trạng thái hồ sơ'
            : 'Cập nhật chính sách đầu vào'
      }
      busy={edit.busy}
      close={close}
    >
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
          className="flex flex-col gap-4 record-modal-form"
          noValidate
          {...visibility}
          onSubmit={(event) => {
            event.preventDefault();
            if (locked) return;
            const invalid: Record<string, string> = {};
            if (values[field] === baselineValue)
              invalid[field] =
                operation === 'mentor'
                  ? 'Chọn giáo viên khác với người đang phụ trách.'
                  : operation === 'status'
                    ? 'Chọn trạng thái khác với trạng thái hiện tại.'
                    : 'Chọn chính sách đầu vào khác với chính sách hiện tại.';
            if (
              operation === 'mentor' &&
              !teachers.some((row) => row.id === values.mentor_id && row.status === 'active')
            )
              invalid.mentor_id = messages.mentor_id;
            if (!values.reason.trim() || values.reason.trim().length > 1000)
              invalid.reason = messages.reason;
            setErrors(invalid);
            focusField('manage-', invalid);
            if (Object.keys(invalid).length) return;
            setChoice('');
            const body: Body = {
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
              const invalid = serverFields(error, messages);
              if (errorCode(error) === 'ACTIVE_LESSONS')
                invalid.status =
                  'Chưa thể kết thúc hồ sơ vì còn buổi đã đặt hoặc buổi đang giữ chỗ. Hãy kiểm tra và xử lý các buổi đó trước khi thử lại.';
              if (errorCode(error) === 'NOT_FOUND' && operation === 'mentor') {
                invalid.mentor_id =
                  'Giáo viên này không còn nhận phân công. Hãy chọn giáo viên khác trong danh sách đã cập nhật.';
                options.reload();
              }
              setErrors(invalid);
              return Object.keys(invalid).length ? '' : errorMessage(error);
            });
          }}
        >
          {operation === 'mentor' ? (
            <>
              <Field id="manage-mentor_id" label="Giáo viên phụ trách mới" error={errors.mentor_id}>
                <NativeSelect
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
                </NativeSelect>
              </Field>
              {values.mentor_id !== baseline.mentor_id && (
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
            </>
          ) : operation === 'status' ? (
            <Field id="manage-status" label="Trạng thái mới" error={errors.status}>
              <NativeSelect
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
              </NativeSelect>
            </Field>
          ) : (
            <Field
              id="manage-onboarding_policy"
              label="Chính sách đầu vào mới"
              error={errors.onboarding_policy}
            >
              <NativeSelect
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
              </NativeSelect>
            </Field>
          )}
          <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 p-3.5 text-sm">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground">
              Khi lưu thay đổi
            </h3>
            <p className="text-muted-foreground">
              {operation === 'mentor'
                ? 'Giáo viên mới sẽ phụ trách hồ sơ và lộ trình. Các buổi đã đặt vẫn do giáo viên của từng buổi giảng dạy; lịch và số buổi không thay đổi.'
                : operation === 'status'
                  ? consequences[values.status]
                  : policyConsequences[values.onboarding_policy]}
            </p>
          </div>
          <Field
            id="manage-reason"
            label="Lý do thay đổi"
            help="Bắt buộc. Tối đa 1.000 ký tự."
            error={errors.reason}
          >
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
          </Field>
          {choice && (
            <p className="text-xs font-medium text-muted-foreground" role="status">
              {choice}
            </p>
          )}
          {edit.error && <Notice error>{edit.error}</Notice>}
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
              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium text-muted-foreground">Trạng thái</dt>
                  <dd className="font-medium text-foreground">
                    {enrollmentStatuses[edit.latest.status]}
                  </dd>
                </div>
                {operation === 'onboarding_policy' && (
                  <div>
                    <dt className="text-xs font-medium text-muted-foreground">
                      Chính sách đầu vào
                    </dt>
                    <dd className="font-medium text-foreground">
                      {onboardingPolicies[edit.latest.onboarding_policy_snapshot]}
                    </dd>
                  </div>
                )}
                {operation === 'mentor' && (
                  <div>
                    <dt className="text-xs font-medium text-muted-foreground">
                      Giáo viên phụ trách
                    </dt>
                    <dd className="font-medium text-foreground">
                      {teachers.find((row) => row.id === edit.latest?.mentor_id)?.display_name ??
                        'Chưa tải được tên giáo viên.'}
                    </dd>
                  </div>
                )}
              </dl>
            )}
          </RecordComparison>
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button variant="outline" type="button" disabled={edit.busy} onClick={close}>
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
          </div>
        </form>
      )}
    </Modal>
  );
}
