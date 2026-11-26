import { useEffect, useRef, useState } from 'react';
import { request, useAction } from './api';
import type { Input, Output, Role, User } from './api';
import { accountByEmail } from './accounts-data';
import type { Account } from './accounts-data';
import {
  hasAdminPermission,
  isPermissionSubset,
  rbacErrorMessage,
  type AdminRole,
} from './admin/admin-permissions';
import { errorCode, roles } from './copy';
import { focusField, serverFields, uncertainWrite, validEmail, validPassword } from './setup-forms';
import { Field, Modal, Notice, PasswordInput, useFormFocusVisibility } from './ui';
import './record-edit.css';

const messages = {
  display_name: 'Nhập họ và tên từ 1 đến 120 ký tự.',
  email: 'Nhập email hợp lệ, tối đa 254 ký tự.',
  roles: 'Chọn ít nhất một vai trò.',
  admin_role_ids: 'Chọn ít nhất một vai trò quản trị RBAC.',
  temporary_password: 'Nhập mật khẩu tạm từ 12 đến 128 ký tự.',
};
export function AccountCreate({
  actor,
  close,
  saved,
  view,
}: {
  actor?: User | undefined;
  close: () => void;
  saved: (row: Account) => void;
  view: (row: Account) => void;
}) {
  const canAssignAdminRole = hasAdminPermission(actor, 'rbac.manage');
  const actorPermissions = Array.isArray(actor?.permissions) ? actor.permissions : null;
  const availableWorkspaceRoles: readonly Role[] = canAssignAdminRole
    ? ['student', 'teacher', 'admin']
    : ['student', 'teacher'];

  const [values, setValues] = useState({ display_name: '', email: '', roles: [] as Role[] });
  const [adminRoleIds, setAdminRoleIds] = useState<string[]>([]);
  const [adminRoles, setAdminRoles] = useState<AdminRole[]>([]);
  const [adminRolesLoading, setAdminRolesLoading] = useState(false);
  const [adminRolesError, setAdminRolesError] = useState('');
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
  const hasAdminSelected = canAssignAdminRole && values.roles.includes('admin');
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!hasAdminSelected) return;
    const controller = new AbortController();
    setAdminRolesLoading(true);
    setAdminRolesError('');
    void request<Output<'/api/v1/admin/roles'>>('/admin/roles', { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setAdminRoles(res.items);
          setAdminRolesLoading(false);
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setAdminRolesError(rbacErrorMessage(error));
          setAdminRolesLoading(false);
        }
      });
    return () => controller.abort();
  }, [hasAdminSelected]);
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
          if (!validEmail(email)) invalid.email = messages.email;
          if (!values.roles.length) invalid.roles = messages.roles;
          if (hasAdminSelected && adminRoleIds.length === 0) {
            invalid.admin_role_ids = messages.admin_role_ids;
          }
          if (!validPassword(password)) invalid.temporary_password = messages.temporary_password;
          setErrors(invalid);
          focusField('account-create-', invalid);
          if (Object.keys(invalid).length) return;
          const body: Input<'/api/v1/users'> = {
            email,
            display_name: name,
            roles: values.roles,
            ...(hasAdminSelected ? { admin_role_ids: adminRoleIds } : {}),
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
              if (errorCode(error) === 'PRIVILEGE_ESCALATION')
                invalid.admin_role_ids = rbacErrorMessage(error);
              setErrors(invalid);
              return Object.keys(invalid).length ? '' : rbacErrorMessage(error);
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
            {availableWorkspaceRoles.map((role, index) => (
              <label key={role}>
                <input
                  id={index === 0 ? 'account-create-roles' : undefined}
                  type="checkbox"
                  checked={values.roles.includes(role)}
                  onChange={(event) => {
                    const checkedRole = event.target.checked;
                    setValues({
                      ...values,
                      roles: checkedRole
                        ? [...values.roles, role]
                        : values.roles.filter((value) => value !== role),
                    });
                    if (role === 'admin' && !checkedRole) {
                      setAdminRoleIds([]);
                      setErrors((prev) => {
                        const next = { ...prev };
                        delete next.admin_role_ids;
                        return next;
                      });
                    }
                  }}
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
        {hasAdminSelected && (
          <fieldset
            className="account-role-options"
            disabled={locked || adminRolesLoading}
            aria-describedby={
              'account-admin-roles-help' +
              (errors.admin_role_ids ? ' account-admin-roles-error' : '')
            }
          >
            <legend>Vai trò quản trị RBAC</legend>
            {adminRolesLoading ? (
              <p className="muted">Đang tải danh sách vai trò quản trị…</p>
            ) : adminRolesError ? (
              <Notice error>{adminRolesError}</Notice>
            ) : (
              <div>
                {adminRoles.map((role, index) => {
                  const exceedsActor =
                    actorPermissions !== null &&
                    !isPermissionSubset(role.permissions, actorPermissions);
                  return (
                    <label key={role.id}>
                      <input
                        id={index === 0 ? 'account-create-admin_role_ids' : undefined}
                        type="checkbox"
                        checked={adminRoleIds.includes(role.id)}
                        disabled={locked || exceedsActor}
                        onChange={(event) =>
                          setAdminRoleIds((prev) =>
                            event.target.checked
                              ? prev.includes(role.id)
                                ? prev
                                : [...prev, role.id]
                              : prev.filter((id) => id !== role.id),
                          )
                        }
                      />
                      <span>
                        {role.name} ({role.permissions.length} quyền)
                        {exceedsActor ? ' · Vượt phạm vi quyền của bạn' : ''}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
            <small id="account-admin-roles-help">
              Chỉ được chọn vai trò nằm trong phạm vi quyền hiện tại của bạn.
            </small>
            {errors.admin_role_ids && (
              <small id="account-admin-roles-error" className="field-error" role="alert">
                {errors.admin_role_ids}
              </small>
            )}
          </fieldset>
        )}
        <Field
          id="account-create-temporary_password"
          label="Mật khẩu tạm"
          help="Từ 12 đến 128 ký tự. Người dùng phải đổi mật khẩu khi đăng nhập."
          error={errors.temporary_password}
        >
          <PasswordInput
            id="account-create-temporary_password"
            show={show}
            onToggle={setShow}
            autoComplete="new-password"
            maxLength={128}
            disabled={locked}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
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
