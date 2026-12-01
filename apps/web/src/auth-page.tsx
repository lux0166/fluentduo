import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { IconArrowRight } from '@tabler/icons-react';
import { clearSessionToken, login, request, useAction } from './api';
import type { User } from './api';
import { errorCode, errorMessage } from './copy';
import { PublicPage } from './public-page';
import { validPassword } from './setup-forms';
import { Field, Notice, PasswordInput } from './ui';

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
  const [emailError, setEmailError] = useState('');
  const [currentError, setCurrentError] = useState('');
  const [newError, setNewError] = useState('');
  const passwordName = change ? 'Mật khẩu hiện tại' : 'Mật khẩu';
  useEffect(() => {
    document.title = (change ? 'Đổi mật khẩu' : 'Đăng nhập') + ' · FluentDuo';
  }, [change]);
  return (
    <PublicPage id="auth-main" layout={change ? 'auth-main' : 'auth-main auth-login'}>
      {!change && (
        <figure className="auth-photo" aria-hidden="true">
          <img
            src="/images/landing-journey/learner-notes.webp"
            alt=""
            width={1040}
            height={1120}
            loading="lazy"
            decoding="async"
          />
        </figure>
      )}
      <section className="auth-form" aria-labelledby="auth-title">
        <h1 className="public-title" id="auth-title">
          {change ? 'Đổi mật khẩu' : 'Đăng nhập'}
        </h1>
        <p className="muted">
          {change
            ? user?.must_change_password
              ? 'Hãy tạo mật khẩu mới để tiếp tục vào FluentDuo.'
              : 'Nhập mật khẩu hiện tại và chọn mật khẩu mới cho tài khoản của bạn.'
            : 'Dùng email và mật khẩu tài khoản FluentDuo của bạn.'}
        </p>
        {expired && (
          <Notice error>Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để tiếp tục.</Notice>
        )}
        {notice && <Notice>{notice}</Notice>}
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            const email = String(values.get('email') ?? '').trim();
            const password = String(values.get('password') ?? '');
            const newPassword = String(values.get('new_password') ?? '');
            setEmailError('');
            setCurrentError('');
            setNewError('');
            if (!change) {
              let firstInvalid: string | undefined;
              if (!email) {
                setEmailError('Hãy nhập email.');
                firstInvalid ??= '#email';
              } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                setEmailError('Nhập email đúng định dạng, ví dụ ten@example.com.');
                firstInvalid ??= '#email';
              }
              if (!password) {
                setCurrentError('Hãy nhập mật khẩu.');
                firstInvalid ??= '#password';
              }
              if (firstInvalid) {
                event.currentTarget.querySelector<HTMLInputElement>(firstInvalid)?.focus();
                return;
              }
            } else {
              if (!password) {
                setCurrentError('Hãy nhập mật khẩu hiện tại.');
                event.currentTarget.querySelector<HTMLInputElement>('#password')?.focus();
                return;
              }
              if (!validPassword(newPassword)) {
                setNewError('Nhập mật khẩu mới từ 12 đến 128 ký tự, không chỉ gồm khoảng trắng.');
                event.currentTarget.querySelector<HTMLInputElement>('#new-password')?.focus();
                return;
              }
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
                  finished(await login({ email, password }));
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
            <Field id="email" label="Email" error={emailError}>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="username"
                maxLength={254}
                required
                onChange={() => setEmailError('')}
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
          <button className="journey-button button-primary" type="submit" disabled={action.busy}>
            {action.busy ? 'Đang xử lý…' : change ? 'Lưu mật khẩu' : 'Đăng nhập'}
            <IconArrowRight size={18} aria-hidden="true" />
          </button>
          {change &&
            (backTo ? (
              <Link className="journey-button button-outline" to={backTo}>
                Quay lại
              </Link>
            ) : (
              <button
                className="journey-button button-outline"
                type="button"
                onClick={() => void action.run(logout)}
              >
                Đăng xuất
              </button>
            ))}
        </form>
        {!change && (
          <>
            <p className="auth-help">
              <Link className="public-inline-link" to="/quen-mat-khau">
                Quên mật khẩu?
              </Link>
            </p>
            <p className="auth-register">
              Chưa đăng ký học?{' '}
              <Link className="public-inline-link" to="/dang-ky">
                Đăng ký đánh giá đầu vào
              </Link>
            </p>
            <Link className="public-inline-link auth-back" to="/xac-minh-email">
              Gửi lại email xác minh
            </Link>
          </>
        )}
        <Link className="public-inline-link auth-back" to="/">
          Về trang giới thiệu
        </Link>
      </section>
    </PublicPage>
  );
}
