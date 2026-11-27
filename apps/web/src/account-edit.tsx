import { useEffect, useRef, useState } from 'react';
import { clearStudentProfileCache, request, timeoutSignal } from './api';
import type { Input } from './api';
import { accountStates, readAccount } from './accounts-data';
import type { Account } from './accounts-data';
import { AccountSummary } from './account-summary';
import { errorMessage } from './copy';
import { invalidateTeachersCache } from './enrollments';
import { focusField, serverFields } from './setup-forms';
import { RecordComparison, useRecordEdit } from './record-edit';
import { Field, Modal, Notice, useFormFocusVisibility } from './ui';
import { Button } from '@/components/ui/button';
import { Input as TextInput } from '@/components/ui/input';

type Body = Input<'/api/v1/users/{id}', 'patch'>;
const messages = {
  display_name: 'Nhập họ và tên từ 1 đến 120 ký tự.',
  status: 'Kiểm tra lại trạng thái tài khoản.',
};
export function AccountEdit({
  row,
  operation,
  self,
  close,
  current,
  saved,
}: {
  row: Account;
  operation: 'name' | 'status';
  self: boolean;
  close: () => void;
  current: (row: Account) => void;
  saved: (row: Account) => void;
}) {
  const [baseline, setBaseline] = useState(row),
    [name, setName] = useState(row.display_name),
    [status, setStatus] = useState<Account['status']>(
      row.status === 'active' ? 'blocked' : 'active',
    );
  const [errors, setErrors] = useState<Record<string, string>>({}),
    [choice, setChoice] = useState('');
  const form = useRef<HTMLFormElement>(null),
    visibility = useFormFocusVisibility();
  const edit = useRecordEdit<Account, Body>({
    read: () => readAccount(row.id, timeoutSignal()),
    write: async (body) => {
      const updated = await request<Account>('/users/' + encodeURIComponent(row.id), {
        method: 'PATCH',
        body,
      });
      clearStudentProfileCache();
      invalidateTeachersCache();
      return updated;
    },
    matches: (latest, body) =>
      (body.display_name === undefined || latest.display_name === body.display_name) &&
      (body.status === undefined || latest.status === body.status),
    current,
    saved,
  });
  useEffect(() => {
    if (edit.busy) return;
    if (Object.keys(errors).length) focusField('account-edit-', errors);
    else if (edit.mode !== 'ready')
      form.current
        ?.querySelector<HTMLButtonElement>('.record-comparison button:not(:disabled)')
        ?.focus();
  }, [edit.busy, edit.mode, errors]);
  function choose(load: boolean) {
    if (!edit.latest || !edit.canChoose) return;
    setBaseline(edit.latest);
    if (load) {
      setName(edit.latest.display_name);
      setStatus(edit.latest.status);
    }
    setErrors({});
    edit.resolve();
    setChoice(
      load ? 'Đang dùng thông tin đã lưu.' : 'Đã giữ thay đổi đang nhập. Chọn nút lưu để gửi lại.',
    );
    requestAnimationFrame(() =>
      document
        .getElementById(operation === 'name' ? 'account-edit-display_name' : 'account-edit-status')
        ?.focus(),
    );
  }
  const locked = edit.busy || edit.mode !== 'ready';
  return (
    <Modal
      title={
        operation === 'name'
          ? 'Sửa tên hiển thị'
          : status === 'blocked'
            ? 'Khóa tài khoản'
            : 'Mở khóa tài khoản'
      }
      close={close}
      busy={edit.busy}
      {...(operation === 'name' && { initialFocusId: 'account-edit-display_name' })}
    >
      <p className="text-sm text-muted-foreground">{row.email}</p>
      <form
        className="flex flex-col gap-4 account-form record-modal-form mt-4"
        ref={form}
        noValidate
        {...visibility}
        onSubmit={(event) => {
          event.preventDefault();
          if (locked) return;
          const invalid: Record<string, string> = {};
          if (operation === 'name' && (!name.trim() || name.trim().length > 120))
            invalid.display_name = messages.display_name;
          if (operation === 'name' && name.trim() === baseline.display_name)
            invalid.display_name = 'Tên hiển thị chưa thay đổi. Nhập tên mới hoặc quay lại.';
          if (operation === 'status' && status === baseline.status)
            invalid.status = 'Tài khoản đã ở trạng thái này. Quay lại xem thông tin hiện tại.';
          setErrors(invalid);
          focusField('account-edit-', invalid);
          if (Object.keys(invalid).length) return;
          setChoice('');
          const body: Body = {
            version: baseline.version,
            ...(operation === 'name' ? { display_name: name.trim() } : { status }),
          };
          void edit.submit(body, (error) => {
            const invalid = serverFields(error, messages);
            setErrors(invalid);
            return Object.keys(invalid).length ? '' : errorMessage(error);
          });
        }}
      >
        {operation === 'name' ? (
          <Field
            id="account-edit-display_name"
            label="Họ và tên"
            help="Từ 1 đến 120 ký tự. Email và vai trò giữ nguyên."
            error={errors.display_name}
          >
            <TextInput
              id="account-edit-display_name"
              autoComplete="name"
              maxLength={120}
              disabled={locked}
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={Boolean(errors.display_name)}
              aria-describedby={
                'account-edit-display_name-help' +
                (errors.display_name ? ' account-edit-display_name-error' : '')
              }
            />
          </Field>
        ) : (
          <div className="flex flex-col gap-3">
            <p id="account-edit-status" tabIndex={-1} className="text-sm text-foreground">
              Trạng thái sẽ áp dụng: <strong>{accountStates[status]}</strong>
            </p>
            {errors.status && <Notice error>{errors.status}</Notice>}
            <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3.5 text-sm text-muted-foreground">
              <p>
                {status === 'blocked'
                  ? 'Người dùng sẽ bị đăng xuất khỏi các phiên hiện có và không thể đăng nhập lại. Hồ sơ học, lịch học và dữ liệu đã lưu vẫn được giữ.'
                  : 'Người dùng có thể đăng nhập lại nếu dùng đúng mật khẩu. Các phiên cũ vẫn đã kết thúc. Mở khóa không thay đổi mật khẩu hoặc vai trò.'}
              </p>
              {self && status === 'blocked' && (
                <p className="font-medium text-destructive">
                  Đây là tài khoản bạn đang dùng. Khóa sẽ đăng xuất tài khoản này; cần một quản trị
                  khác để mở lại.
                </p>
              )}
            </div>
          </div>
        )}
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
          {edit.latest && <AccountSummary row={edit.latest} />}
        </RecordComparison>
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="outline" type="button" disabled={edit.busy} onClick={close}>
            Quay lại thông tin
          </Button>
          <Button
            type="submit"
            variant={operation === 'status' && status === 'blocked' ? 'destructive' : 'default'}
            disabled={locked}
          >
            {edit.busy
              ? 'Đang lưu…'
              : operation === 'name'
                ? 'Lưu tên hiển thị'
                : status === 'blocked'
                  ? 'Khóa tài khoản'
                  : 'Mở khóa tài khoản'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
