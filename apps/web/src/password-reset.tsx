import { useEffect, useLayoutEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { IconArrowRight } from '@tabler/icons-react';
import { request, useAction } from './api';
import type { Input, Output } from './api';
import { errorMessage } from './copy';
import { PublicPage } from './public-page';
import { validEmail, validPassword } from './setup-forms';
import { Field, Notice, PasswordInput } from './ui';

function readResetTokenFromHash(): string {
  const hash = window.location.hash;
  if (!hash.startsWith('#')) return '';
  return (new URLSearchParams(hash.slice(1)).get('token') ?? '').trim();
}

export function ForgotPasswordPage() {
  const action = useAction();
  const [sent, setSent] = useState(false);
  const [emailError, setEmailError] = useState('');

  useEffect(() => {
    document.title = 'Quên mật khẩu · FluentDuo';
    window.scrollTo(0, 0);
  }, []);

  return (
    <PublicPage id="forgot-password-main" layout="auth-main">
      <section className="auth-form" aria-labelledby="forgot-password-title">
        <h1 className="public-title" id="forgot-password-title">
          Quên mật khẩu
        </h1>
        {sent ? (
          <Notice>
            Nếu email tồn tại trong hệ thống và đang hoạt động, chúng tôi đã gửi hướng dẫn đặt lại
            mật khẩu. Liên kết có hiệu lực trong 15 phút — hãy kiểm tra cả hộp thư rác.
          </Notice>
        ) : (
          <>
            <p className="muted">
              Nhập email tài khoản FluentDuo của bạn để nhận liên kết đặt lại mật khẩu.
            </p>
            <form
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                const values = new FormData(event.currentTarget);
                const email = String(values.get('email') ?? '').trim();
                setEmailError('');
                if (!email) {
                  setEmailError('Hãy nhập email.');
                  event.currentTarget.querySelector<HTMLInputElement>('#forgot-email')?.focus();
                  return;
                }
                if (!validEmail(email)) {
                  setEmailError('Nhập email đúng định dạng, ví dụ ten@example.com.');
                  event.currentTarget.querySelector<HTMLInputElement>('#forgot-email')?.focus();
                  return;
                }
                const body: Input<'/api/v1/auth/password-resets/request'> = { email };
                void action.run(async () => {
                  await request<Output<'/api/v1/auth/password-resets/request', 'post', 202>>(
                    '/auth/password-resets/request',
                    { method: 'POST', body },
                  );
                  setSent(true);
                });
              }}
            >
              <Field id="forgot-email" label="Email" error={emailError}>
                <input
                  id="forgot-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  maxLength={254}
                  required
                  disabled={action.busy}
                  onChange={() => setEmailError('')}
                />
              </Field>
              {action.error && <Notice error>{action.error}</Notice>}
              <button
                className="journey-button button-primary"
                type="submit"
                disabled={action.busy}
              >
                {action.busy ? 'Đang xử lý…' : 'Gửi hướng dẫn đặt lại'}
                <IconArrowRight size={18} aria-hidden="true" />
              </button>
            </form>
          </>
        )}
        <Link className="public-inline-link auth-back" to="/dang-nhap">
          Quay lại đăng nhập
        </Link>
        <Link className="public-inline-link auth-back" to="/">
          Về trang giới thiệu
        </Link>
      </section>
    </PublicPage>
  );
}

export function ResetPasswordPage() {
  const action = useAction();
  const { hash } = useLocation();
  const [token, setToken] = useState(readResetTokenFromHash);
  const [done, setDone] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [confirmError, setConfirmError] = useState('');

  useLayoutEffect(() => {
    function syncAndClearHash() {
      const fromHash = readResetTokenFromHash();
      if (fromHash) setToken(fromHash);
      if (window.location.hash) {
        window.history.replaceState(
          window.history.state,
          '',
          window.location.pathname + window.location.search,
        );
      }
    }
    syncAndClearHash();
    window.addEventListener('hashchange', syncAndClearHash);
    return () => window.removeEventListener('hashchange', syncAndClearHash);
  }, [hash]);

  useEffect(() => {
    document.title = 'Đặt lại mật khẩu · FluentDuo';
    window.scrollTo(0, 0);
  }, []);

  return (
    <PublicPage id="reset-password-main" layout="auth-main">
      <section className="auth-form" aria-labelledby="reset-password-title">
        <h1 className="public-title" id="reset-password-title">
          Đặt lại mật khẩu
        </h1>
        {done ? (
          <>
            <Notice>
              Đã đặt lại mật khẩu thành công. Các phiên đăng nhập cũ đã được đăng xuất; hãy đăng
              nhập bằng mật khẩu mới.
            </Notice>
            <Link className="journey-button button-primary" to="/dang-nhap">
              Đăng nhập ngay
            </Link>
          </>
        ) : !token ? (
          <>
            <Notice error>
              Liên kết đặt lại mật khẩu không hợp lệ hoặc thiếu mã xác thực. Hãy yêu cầu gửi lại
              liên kết mới.
            </Notice>
            <Link className="journey-button button-primary" to="/quen-mat-khau">
              Yêu cầu đặt lại mật khẩu
            </Link>
          </>
        ) : (
          <>
            <p className="muted">Nhập mật khẩu mới cho tài khoản FluentDuo của bạn.</p>
            <form
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                const values = new FormData(event.currentTarget);
                const newPassword = String(values.get('new_password') ?? '');
                const confirmPassword = String(values.get('confirm_password') ?? '');
                setPasswordError('');
                setConfirmError('');
                if (!validPassword(newPassword)) {
                  setPasswordError(
                    'Nhập mật khẩu mới từ 12 đến 128 ký tự, không chỉ gồm khoảng trắng.',
                  );
                  event.currentTarget
                    .querySelector<HTMLInputElement>('#reset-new-password')
                    ?.focus();
                  return;
                }
                if (confirmPassword !== newPassword) {
                  setConfirmError('Mật khẩu xác nhận chưa khớp.');
                  event.currentTarget
                    .querySelector<HTMLInputElement>('#reset-confirm-password')
                    ?.focus();
                  return;
                }
                const body: Input<'/api/v1/auth/password-resets/confirm'> = {
                  token,
                  new_password: newPassword,
                };
                void action.run(async () => {
                  await request<void>('/auth/password-resets/confirm', {
                    method: 'POST',
                    body,
                  });
                  setDone(true);
                }, errorMessage);
              }}
            >
              <Field
                id="reset-new-password"
                label="Mật khẩu mới"
                help="Dùng từ 12 đến 128 ký tự."
                error={passwordError}
              >
                <PasswordInput
                  id="reset-new-password"
                  name="new_password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  required
                  disabled={action.busy}
                  onChange={() => setPasswordError('')}
                />
              </Field>
              <Field id="reset-confirm-password" label="Xác nhận mật khẩu mới" error={confirmError}>
                <PasswordInput
                  id="reset-confirm-password"
                  name="confirm_password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  required
                  disabled={action.busy}
                  onChange={() => setConfirmError('')}
                />
              </Field>
              {action.error && <Notice error>{action.error}</Notice>}
              <button
                className="journey-button button-primary"
                type="submit"
                disabled={action.busy}
              >
                {action.busy ? 'Đang xử lý…' : 'Lưu mật khẩu mới'}
                <IconArrowRight size={18} aria-hidden="true" />
              </button>
            </form>
            <Link className="public-inline-link auth-back" to="/quen-mat-khau">
              Yêu cầu liên kết mới
            </Link>
          </>
        )}
        <Link className="public-inline-link auth-back" to="/dang-nhap">
          Quay lại đăng nhập
        </Link>
      </section>
    </PublicPage>
  );
}
