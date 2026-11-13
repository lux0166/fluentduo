import { useEffect, useRef, useState } from 'react';
import { request, useAction } from './api';
import type { Input, Role } from './api';
import { accountByEmail } from './accounts-data';
import type { Account } from './accounts-data';
import { errorCode, errorMessage, roles } from './copy';
import { focusField, serverFields, uncertainWrite } from './setup-forms';
import { Field, Modal, Notice, useFormFocusVisibility } from './ui';
import './record-edit.css';

const messages = {
  display_name: 'Nhập họ và tên từ 1 đến 120 ký tự.',
  email: 'Nhập email hợp lệ, tối đa 254 ký tự.',
  roles: 'Chọn ít nhất một vai trò.',
  temporary_password: 'Nhập mật khẩu tạm từ 12 đến 128 ký tự.',
};
export function AccountCreate({
  close,
  saved,
  view,
}: {
  close: () => void;
  saved: (row: Account) => void;
  view: (row: Account) => void;
}) {
  const [values, setValues] = useState({ display_name: '', email: '', roles: [] as Role[] });
  const [password, setPassword] = useState(''),
    [show, setShow] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false),
    [checked, setChecked] = useState(false),
    [found, setFound] = useState<Account>();
  const action = useAction(),
    visibility = useFormFocusVisibility();
  const mounted = useRef(true),
    form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (action.busy) return;
    if (Object.keys(errors).length) focusField('account-create-', errors);
    else if (pending) form.current?.querySelector<HTMLButtonElement>('[data-check]')?.focus();
  }, [action.busy, errors, pending]);
  const locked = action.busy || pending;
  return (
    <Modal
      title="Tạo tài khoản"
      busy={action.busy}
      close={close}
      initialFocusId="account-create-display_name"
    >
      <form
        className="account-form"
        ref={form}
        noValidate
        {...visibility}
        onSubmit={(event) => {
          event.preventDefault();
          if (locked) return;
          const invalid: Record<string, string> = {};
          const email = values.email.trim().toLowerCase(),
            name = values.display_name.trim();
          if (!name || name.length > 120) invalid.display_name = messages.display_name;
          if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
            invalid.email = messages.email;
          if (!values.roles.length) invalid.roles = messages.roles;
          if (password.length < 12 || password.length > 128)
            invalid.temporary_password = messages.temporary_password;
          setErrors(invalid);
          focusField('account-create-', invalid);
          if (Object.keys(invalid).length) return;
          const body: Input<'/api/v1/users'> = {
            email,
            display_name: name,
            roles: values.roles,
            temporary_password: password,
          };
          setPassword('');
          setShow(false);
          setValues({ ...values, email, display_name: name });
          void action.run(
            async () => {
              try {
                const row = await request<Account>('/users', { method: 'POST', body });
                if (mounted.current) saved(row);
              } catch (error) {
                if (!mounted.current) return;
                if (uncertainWrite(error)) {
                  setPending(true);
                  setChecked(false);
                  return;
                }
                throw error;
              }
            },
            (error) => {
              const invalid = serverFields(error, messages);
              if (errorCode(error) === 'EMAIL_EXISTS')
                invalid.email =
                  'Email này đã có tài khoản. Kiểm tra tài khoản hiện có hoặc dùng email khác.';
              setErrors(invalid);
              return Object.keys(invalid).length ? '' : errorMessage(error);
            },
          );
        }}
      >
        <Field id="account-create-display_name" label="Họ và tên" error={errors.display_name}>
          <input
            id="account-create-display_name"
            maxLength={120}
            autoComplete="name"
            value={values.display_name}
            disabled={locked}
            onChange={(event) => setValues({ ...values, display_name: event.target.value })}
            aria-invalid={Boolean(errors.display_name)}
            aria-describedby={errors.display_name ? 'account-create-display_name-error' : undefined}
          />
        </Field>
        <Field id="account-create-email" label="Email" error={errors.email}>
          <input
            id="account-create-email"
            type="email"
            maxLength={254}
            autoComplete="off"
            value={values.email}
            disabled={locked}
            onChange={(event) => setValues({ ...values, email: event.target.value })}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? 'account-create-email-error' : undefined}
          />
        </Field>
        <fieldset
          className="account-role-options"
          disabled={locked}
          aria-describedby={'account-roles-help' + (errors.roles ? ' account-roles-error' : '')}
        >
          <legend>Vai trò</legend>
          <div>
            {(['student', 'teacher', 'admin'] as const).map((role, index) => (
              <label key={role}>
                <input
                  id={index === 0 ? 'account-create-roles' : undefined}
                  type="checkbox"
                  checked={values.roles.includes(role)}
                  onChange={(event) =>
                    setValues({
                      ...values,
                      roles: event.target.checked
                        ? [...values.roles, role]
                        : values.roles.filter((value) => value !== role),
                    })
                  }
                />
                <span>{roles[role]}</span>
              </label>
            ))}
          </div>
          <small id="account-roles-help">
            Có thể chọn nhiều vai trò. Vai trò được gán khi tạo tài khoản.
          </small>
          {errors.roles && (
            <small id="account-roles-error" className="field-error" role="alert">
              {errors.roles}
            </small>
          )}
        </fieldset>
        <Field
          id="account-create-temporary_password"
          label="Mật khẩu tạm"
          help="Từ 12 đến 128 ký tự. Người dùng phải đổi mật khẩu khi đăng nhập."
          error={errors.temporary_password}
        >
          <input
            id="account-create-temporary_password"
            type={show ? 'text' : 'password'}
            autoComplete="new-password"
            maxLength={128}
            disabled={locked}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={Boolean(errors.temporary_password)}
            aria-describedby={
              'account-create-temporary_password-help' +
              (errors.temporary_password ? ' account-create-temporary_password-error' : '')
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
        <p className="muted">
          Gửi email đăng nhập và mật khẩu tạm cho người dùng qua kênh riêng. FluentDuo không tự gửi
          thông tin này.
        </p>
        {action.error && <Notice error>{action.error}</Notice>}
        {pending && (
          <section className="record-comparison" aria-label="Kiểm tra tài khoản vừa tạo">
            <p role="status">
              Chưa xác nhận được tài khoản đã tạo hay chưa. Mật khẩu tạm đã được xóa khỏi form. Kiểm
              tra email trước khi gửi lại.
            </p>
            {found ? (
              <>
                <p>
                  Email này đã có tài khoản trên hệ thống: {found.display_name} · {found.email}.
                </p>
                <p>Thông tin tài khoản không xác nhận được mật khẩu tạm vừa nhập.</p>
                <button type="button" className="button secondary" onClick={() => view(found)}>
                  Xem tài khoản hiện có
                </button>
              </>
            ) : (
              checked && (
                <>
                  <p>
                    Chưa tìm thấy tài khoản dùng email này. Nếu muốn tạo lại, hãy nhập lại mật khẩu
                    tạm.
                  </p>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => {
                      setPending(false);
                      setChecked(false);
                      action.clearError();
                      requestAnimationFrame(() =>
                        document.getElementById('account-create-temporary_password')?.focus(),
                      );
                    }}
                  >
                    Tiếp tục nhập tài khoản
                  </button>
                </>
              )
            )}
            <button
              data-check
              type="button"
              className="button secondary"
              disabled={action.busy}
              onClick={() =>
                void action.run(async () => {
                  const row = await accountByEmail(values.email);
                  if (mounted.current) {
                    setFound(row);
                    setChecked(true);
                  }
                })
              }
            >
              {action.busy ? 'Đang kiểm tra…' : 'Kiểm tra email đã dùng'}
            </button>
          </section>
        )}
        <div className="form-actions">
          <button type="button" className="button secondary" disabled={action.busy} onClick={close}>
            Đóng
          </button>
          <button className="button primary" disabled={locked}>
            {action.busy ? 'Đang tạo…' : 'Tạo tài khoản'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
