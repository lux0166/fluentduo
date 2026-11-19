import { useEffect, useRef, useState } from 'react';
import { ApiError, collectPages, listPath, request, timeoutSignal, useLoad } from './api';
import type { Enrollment, Input, Output } from './api';
import { errorCode, errorMessage, onboardingPolicies, onboardingStatuses } from './copy';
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

export const enrollmentStatuses: Record<Enrollment['status'], string> = {
  active: 'Đang học',
  paused: 'Tạm dừng',
  closed: 'Đã kết thúc',
};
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
    <section
      className="panel section-gap record-management"
      aria-labelledby="record-management-title"
    >
      <div className="panel-heading">
        <div>
          <h2 id="record-management-title">Quản lý hồ sơ học</h2>
          <p className="muted">Đổi người phụ trách lộ trình hoặc cập nhật trạng thái học.</p>
        </div>
        <span className={'pill ' + (enrollment.status === 'active' ? 'positive' : '')}>
          {enrollmentStatuses[enrollment.status]}
        </span>
      </div>
      <dl className="detail-list">
        <div>
          <dt>Chính sách đầu vào</dt>
          <dd>{onboardingPolicies[enrollment.onboarding_policy_snapshot]}</dd>
        </div>
        <div>
          <dt>Trạng thái đầu vào</dt>
          <dd>{onboardingStatuses[enrollment.onboarding_status]}</dd>
        </div>
      </dl>
      {message && <Notice>{message}</Notice>}
      <div className="form-actions">
        <button
          className="button secondary"
          onClick={() => {
            setMessage('');
            setOperation('mentor');
          }}
        >
          Đổi giáo viên phụ trách
        </button>
        <button
          className="button secondary"
          onClick={() => {
            setMessage('');
            setOperation('status');
          }}
        >
          Cập nhật trạng thái hồ sơ
        </button>
        <button
          className="button secondary"
          onClick={() => {
            setMessage('');
            setOperation('onboarding_policy');
          }}
        >
          Cập nhật chính sách đầu vào
        </button>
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
    </section>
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
          className="record-modal-form"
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
                ? { mentor_id: values.mentor_id }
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
            <Field id="manage-mentor_id" label="Giáo viên phụ trách mới" error={errors.mentor_id}>
              <select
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
              </select>
            </Field>
          ) : operation === 'status' ? (
            <Field id="manage-status" label="Trạng thái mới" error={errors.status}>
              <select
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
              </select>
            </Field>
          ) : (
            <Field
              id="manage-onboarding_policy"
              label="Chính sách đầu vào mới"
              error={errors.onboarding_policy}
            >
              <select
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
              </select>
            </Field>
          )}
          <div className="record-consequence">
            <h3>Khi lưu thay đổi</h3>
            <p>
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
            <textarea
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
          {choice && <p role="status">{choice}</p>}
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
          <div className="form-actions">
            <button className="button secondary" type="button" disabled={edit.busy} onClick={close}>
              Đóng
            </button>
            <button className="button primary" disabled={locked}>
              {edit.busy
                ? 'Đang lưu…'
                : operation === 'mentor'
                  ? 'Lưu giáo viên phụ trách'
                  : operation === 'onboarding_policy'
                    ? 'Lưu chính sách đầu vào'
                    : 'Lưu trạng thái hồ sơ'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
