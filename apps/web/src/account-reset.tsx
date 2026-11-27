import { useEffect, useRef, useState } from 'react';
import { request, timeoutSignal, useAction } from './api';
import type { Input } from './api';
import { readAccount } from './accounts-data';
import type { Account } from './accounts-data';
import { AccountSummary } from './account-summary';
import { errorCode, errorMessage } from './copy';
import { focusField, serverFields, uncertainWrite, validPassword } from './setup-forms';
import { Field, Modal, Notice, PasswordInput, useFormFocusVisibility } from './ui';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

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
      <p className="text-sm text-muted-foreground">
        {row.display_name} · {row.email}
      </p>
      <form
        className="flex flex-col gap-4 account-form record-modal-form mt-4"
        ref={form}
        noValidate
        {...visibility}
        onSubmit={(event) => {
          event.preventDefault();
          if (locked) return;
          const invalid: Record<string, string> = {};
          if (!validPassword(password)) invalid.temporary_password = messages.temporary_password;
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
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3.5 text-sm text-muted-foreground">
          <p>
            Các phiên đăng nhập hiện có sẽ kết thúc. Người dùng cần đăng nhập bằng mật khẩu tạm và
            đổi mật khẩu để tiếp tục. Đặt lại mật khẩu không mở khóa tài khoản.
          </p>
          {self && (
            <p className="font-medium text-destructive">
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
          <PasswordInput
            id="account-reset-temporary_password"
            show={show}
            onToggle={setShow}
            autoComplete="new-password"
            maxLength={128}
            disabled={locked}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
        <Field
          id="account-reset-reason"
          label="Lý do đặt lại mật khẩu"
          help="Bắt buộc. Tối đa 500 ký tự."
          error={errors.reason}
        >
          <Textarea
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
          <section
            className="flex flex-col gap-3 record-comparison rounded-lg border border-border bg-muted/50 p-4 text-sm"
            aria-label="Kiểm tra yêu cầu đặt lại mật khẩu"
          >
            <p role="status" className="font-medium text-foreground">
              {mode === 'conflict'
                ? 'Thông tin tài khoản vừa thay đổi. Yêu cầu vừa gửi chưa đặt lại mật khẩu. Kiểm tra tài khoản trước khi thử lại.'
                : 'Chưa xác nhận được mật khẩu đã đặt lại hay chưa. Kiểm tra tài khoản trước khi thực hiện lại.'}
            </p>
            <p className="text-xs text-muted-foreground">
              Mật khẩu tạm đã được xóa khỏi form. Thông tin tài khoản không xác nhận được mật khẩu
              vừa nhập.
            </p>
            {latest && (
              <div className="flex flex-col gap-3">
                <AccountSummary row={latest} />
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  className="self-start"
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
                </Button>
                <p className="text-xs text-muted-foreground">
                  Lần đặt lại tiếp theo sẽ thay mật khẩu và kết thúc các phiên đăng nhập hiện có.
                  Nhập lại mật khẩu tạm trước khi xác nhận.
                </p>
              </div>
            )}
            <Button
              data-check=""
              variant="outline"
              size="sm"
              type="button"
              className="self-start"
              disabled={action.busy}
              onClick={() =>
                void action.run(async () => {
                  const current = await readAccount(row.id, timeoutSignal());
                  if (mounted.current) setLatest(current);
                })
              }
            >
              {action.busy ? 'Đang kiểm tra…' : 'Kiểm tra thông tin tài khoản'}
            </Button>
          </section>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="outline" type="button" disabled={action.busy} onClick={close}>
            Quay lại thông tin
          </Button>
          <Button type="submit" disabled={locked}>
            {action.busy ? 'Đang đặt lại…' : 'Đặt lại mật khẩu'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
