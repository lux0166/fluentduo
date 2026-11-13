import { useEffect, useRef, useState } from 'react';
import { request, useAction } from './api';
import type { Input } from './api';
import { readAccount } from './accounts-data';
import type { Account } from './accounts-data';
import { AccountSummary } from './account-summary';
import { errorCode, errorMessage } from './copy';
import { focusField, serverFields, uncertainWrite } from './setup-forms';
import { Field, Modal, Notice, useFormFocusVisibility } from './ui';
const messages = {
  temporary_password: 'Nhập mật khẩu tạm từ 12 đến 128 ký tự.',
  reason: 'Nhập lý do từ 1 đến 500 ký tự.',
};
export function AccountReset({
  row,
  self,
  close,
  saved,
}: {
  row: Account;
  self: boolean;
  close: () => void;
  saved: () => void;
}) {
  const [baseline, setBaseline] = useState(row),
    [password, setPassword] = useState(''),
    [reason, setReason] = useState(''),
    [show, setShow] = useState(false);
  const [mode, setMode] = useState<'ready' | 'conflict' | 'uncertain'>('ready'),
    [latest, setLatest] = useState<Account>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const action = useAction(),
    visibility = useFormFocusVisibility(),
    mounted = useRef(true),
    form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (action.busy) return;
    if (Object.keys(errors).length) focusField('account-reset-', errors);
    else if (mode !== 'ready')
      form.current?.querySelector<HTMLButtonElement>('[data-check]')?.focus();
  }, [action.busy, mode, errors]);
  const locked = action.busy || mode !== 'ready';
  return (
    <Modal
      title="Đặt lại mật khẩu"
      close={close}
      busy={action.busy}
      initialFocusId="account-reset-temporary_password"
    >
      <p className="muted">
        {row.display_name} · {row.email}
      </p>
      <form
        className="account-form record-modal-form"
        ref={form}
        noValidate
        {...visibility}
        onSubmit={(event) => {
          event.preventDefault();
          if (locked) return;
          const invalid: Record<string, string> = {};
          if (password.length < 12 || password.length > 128)
            invalid.temporary_password = messages.temporary_password;
          if (!reason.trim() || reason.trim().length > 500) invalid.reason = messages.reason;
          setErrors(invalid);
          focusField('account-reset-', invalid);
          if (Object.keys(invalid).length) return;
          const body: Input<'/api/v1/users/{id}/password-resets'> = {
            version: baseline.version,
            temporary_password: password,
            reason: reason.trim(),
          };
          setPassword('');
          setShow(false);
          void action.run(
            async () => {
              try {
                await request<void>('/users/' + row.id + '/password-resets', {
                  method: 'POST',
                  body,
                });
                if (mounted.current) saved();
              } catch (error) {
                if (!mounted.current) return;
                if (uncertainWrite(error) || errorCode(error) === 'VERSION_CONFLICT') {
                  setMode(errorCode(error) === 'VERSION_CONFLICT' ? 'conflict' : 'uncertain');
                  setLatest(undefined);
                  return;
                }
                throw error;
              }
            },
            (error) => {
              const invalid = serverFields(error, messages);
              setErrors(invalid);
              return Object.keys(invalid).length ? '' : errorMessage(error);
            },
          );
        }}
      >
        <div className="record-consequence">
          <p>
            Các phiên đăng nhập hiện có sẽ kết thúc. Người dùng cần đăng nhập bằng mật khẩu tạm và
            đổi mật khẩu để tiếp tục. Đặt lại mật khẩu không mở khóa tài khoản.
          </p>
          {self && (
            <p>
              Đây là tài khoản bạn đang dùng. Sau khi lưu, bạn sẽ cần đăng nhập lại và đổi mật khẩu.
            </p>
          )}
        </div>
        <Field
          id="account-reset-temporary_password"
          label="Mật khẩu tạm"
          help="Từ 12 đến 128 ký tự. FluentDuo không tự gửi mật khẩu tạm."
          error={errors.temporary_password}
        >
          <input
            id="account-reset-temporary_password"
            type={show ? 'text' : 'password'}
            autoComplete="new-password"
            maxLength={128}
            disabled={locked}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={Boolean(errors.temporary_password)}
            aria-describedby={
              'account-reset-temporary_password-help' +
              (errors.temporary_password ? ' account-reset-temporary_password-error' : '')
            }
          />
        </Field>
        <button
          type="button"
          className="text-link"
          disabled={locked}
          onClick={() => setShow(!show)}
        >
          {show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
        </button>
        <Field
          id="account-reset-reason"
          label="Lý do đặt lại mật khẩu"
          help="Bắt buộc. Tối đa 500 ký tự."
          error={errors.reason}
        >
          <textarea
            id="account-reset-reason"
            rows={3}
            maxLength={500}
            disabled={locked}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            aria-invalid={Boolean(errors.reason)}
            aria-describedby={
              'account-reset-reason-help' + (errors.reason ? ' account-reset-reason-error' : '')
            }
          />
        </Field>
        {action.error && <Notice error>{action.error}</Notice>}
        {mode !== 'ready' && (
          <section className="record-comparison" aria-label="Kiểm tra yêu cầu đặt lại mật khẩu">
            <p role="status">
              {mode === 'conflict'
                ? 'Thông tin tài khoản vừa thay đổi. Yêu cầu vừa gửi chưa đặt lại mật khẩu. Kiểm tra tài khoản trước khi thử lại.'
                : 'Chưa xác nhận được mật khẩu đã đặt lại hay chưa. Kiểm tra tài khoản trước khi thực hiện lại.'}
            </p>
            <p>
              Mật khẩu tạm đã được xóa khỏi form. Thông tin tài khoản không xác nhận được mật khẩu
              vừa nhập.
            </p>
            {latest && (
              <>
                <AccountSummary row={latest} />
                <button
                  className="button secondary"
                  type="button"
                  disabled={action.busy || latest.version < baseline.version}
                  onClick={() => {
                    setBaseline(latest);
                    setMode('ready');
                    setErrors({});
                    setLatest(undefined);
                    action.clearError();
                    requestAnimationFrame(() =>
                      document.getElementById('account-reset-temporary_password')?.focus(),
                    );
                  }}
                >
                  Tiếp tục đặt lại mật khẩu
                </button>
                <p>
                  Lần đặt lại tiếp theo sẽ thay mật khẩu và kết thúc các phiên đăng nhập hiện có.
                  Nhập lại mật khẩu tạm trước khi xác nhận.
                </p>
              </>
            )}
            <button
              data-check
              className="button secondary"
              type="button"
              disabled={action.busy}
              onClick={() =>
                void action.run(async () => {
                  const current = await readAccount(row.id, AbortSignal.timeout(10_000));
                  if (mounted.current) setLatest(current);
                })
              }
            >
              {action.busy ? 'Đang kiểm tra…' : 'Kiểm tra thông tin tài khoản'}
            </button>
          </section>
        )}
        <div className="form-actions">
          <button className="button secondary" type="button" disabled={action.busy} onClick={close}>
            Quay lại thông tin
          </button>
          <button className="button primary" disabled={locked}>
            {action.busy ? 'Đang đặt lại…' : 'Đặt lại mật khẩu'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
