import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { IconArrowRight } from '@tabler/icons-react';
import { clearSessionToken, login, request, useAction } from './api';
import type { User } from './api';
import { errorCode, errorMessage } from './copy';
import { MotionSettings } from './motion-settings';
import { validPassword } from './setup-forms';
import { Brand, Field, Notice, PasswordInput } from './ui';

export function AuthPage({
  user,
  finished,
  expired,
  logout,
  notice,
  backTo,
}: {
  user: User | null;
  finished: (user: User) => void;
  expired: boolean;
  logout: () => Promise<void>;
  notice: string;
  backTo?: string | undefined;
}) {
  const change = Boolean(user);
  const action = useAction();
  const [currentError, setCurrentError] = useState('');
  const [newError, setNewError] = useState('');
  const passwordName = change ? 'Mật khẩu hiện tại' : 'Mật khẩu';
  useEffect(() => {
    document.title = (change ? 'Đổi mật khẩu' : 'Đăng nhập') + ' · FluentDuo';
  }, [change]);
  return (
    <main className="auth-wrap">
      <header className="auth-topbar">
        <Link to="/" aria-label="FluentDuo, trang giới thiệu">
          <Brand />
        </Link>
        <MotionSettings compact />
      </header>
      <section className="auth-form" aria-labelledby="auth-title">
        <h1 id="auth-title">{change ? 'Đổi mật khẩu' : 'Đăng nhập'}</h1>
        <p className="muted">
          {change
            ? user?.must_change_password
              ? 'Hãy tạo mật khẩu mới để tiếp tục vào FluentDuo.'
              : 'Nhập mật khẩu hiện tại và chọn mật khẩu mới cho tài khoản của bạn.'
            : 'Dùng email và mật khẩu FluentDuo đã cung cấp.'}
        </p>
        {expired && (
          <Notice error>Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để tiếp tục.</Notice>
        )}
        {notice && <Notice>{notice}</Notice>}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            const password = String(values.get('password'));
            const newPassword = String(values.get('new_password') ?? '');
            setCurrentError('');
            setNewError('');
            if (change && !validPassword(newPassword)) {
              setNewError('Nhập mật khẩu mới từ 12 đến 128 ký tự, không chỉ gồm khoảng trắng.');
              event.currentTarget.querySelector<HTMLInputElement>('#new-password')?.focus();
              return;
            }
            void action.run(
              async () => {
                if (change) {
                  await request<void>('/auth/password-changes', {
                    method: 'POST',
                    body: { old_password: password, new_password: newPassword },
                  });
                  clearSessionToken();
                  finished(await request<User>('/auth/me'));
                } else {
                  finished(await login({ email: String(values.get('email')).trim(), password }));
                }
              },
              (caught) => {
                if (errorCode(caught) === 'INVALID_CREDENTIALS') {
                  setCurrentError(
                    change
                      ? 'Mật khẩu hiện tại chưa đúng. Hãy kiểm tra và thử lại.'
                      : errorMessage(caught),
                  );
                  return '';
                }
                if (errorCode(caught) === 'PASSWORD_UNCHANGED') {
                  setNewError(errorMessage(caught));
                  return '';
                }
                return errorMessage(caught);
              },
            );
          }}
        >
          {!change && (
            <Field id="email" label="Email">
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="username"
                maxLength={254}
                required
              />
            </Field>
          )}
          <Field id="password" label={passwordName} error={currentError}>
            <PasswordInput
              id="password"
              name="password"
              autoComplete="current-password"
              maxLength={128}
              required
              onChange={() => setCurrentError('')}
            />
          </Field>
          {change && (
            <Field
              id="new-password"
              label="Mật khẩu mới"
              help="Dùng từ 12 đến 128 ký tự."
              error={newError}
            >
              <PasswordInput
                id="new-password"
                name="new_password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
                onChange={() => setNewError('')}
              />
            </Field>
          )}
          {action.error && <Notice error>{action.error}</Notice>}
          <button className="button primary" disabled={action.busy}>
            {action.busy ? 'Đang xử lý…' : change ? 'Lưu mật khẩu' : 'Đăng nhập'}
            <IconArrowRight size={18} aria-hidden="true" />
          </button>
          {change &&
            (backTo ? (
              <Link className="button secondary" to={backTo}>
                Quay lại
              </Link>
            ) : (
              <button
                className="button secondary"
                type="button"
                onClick={() => void action.run(logout)}
              >
                Đăng xuất
              </button>
            ))}
        </form>
        {!change && (
          <p className="auth-register">
            Chưa đăng ký học?{' '}
            <Link className="text-link" to="/dang-ky">
              Đăng ký đánh giá đầu vào
            </Link>
          </p>
        )}
      </section>
      <Link className="text-link auth-back" to="/">
        Về trang giới thiệu
      </Link>
    </main>
  );
}
