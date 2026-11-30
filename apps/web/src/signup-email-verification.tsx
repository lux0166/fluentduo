import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { login, request, useAction } from './api';
import type { Output, User } from './api';
import { PublicPage } from './public-page';
import { validPassword } from './setup-forms';
import { Field, Notice, PasswordInput } from './ui';

export function SignupEmailVerification({
  token,
  finished,
}: {
  token: string;
  finished: (user: User) => void;
}) {
  const action = useAction();
  const [sent, setSent] = useState(false);
  const [activated, setActivated] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const title = token ? 'Xác minh email' : 'Gửi lại email xác minh';

  useEffect(() => {
    document.title = title + ' · FluentDuo';
    window.scrollTo(0, 0);
  }, [title]);

  return (
    <PublicPage id="signup-verification" layout="auth-main" preserveHashOnSkip={Boolean(token)}>
      <section className="auth-form" aria-labelledby="signup-verification-title">
        <h1 id="signup-verification-title" className="public-title">
          {activated ? 'Đã xác minh email' : title}
        </h1>
        {activated ? (
          <p>Tài khoản đã được kích hoạt. Bạn có thể đăng nhập bằng mật khẩu đã đặt.</p>
        ) : sent ? (
          <Notice>
            Nếu thông tin khớp với đăng ký đang chờ, bạn sẽ nhận được email xác minh. Hãy kiểm tra
            cả thư rác.
          </Notice>
        ) : (
          <>
            <p>
              {token
                ? 'Nhập mật khẩu bạn đã đặt để kích hoạt tài khoản và bắt đầu onboarding.'
                : 'Nhập email và mật khẩu bạn đã dùng khi đăng ký.'}
            </p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const data = new FormData(form);
                const password = String(data.get('password') ?? '');
                if (!validPassword(password)) {
                  setPasswordError('Nhập mật khẩu từ 12 đến 128 ký tự.');
                  form.querySelector<HTMLInputElement>('#verification-password')?.focus();
                  return;
                }
                void action.run(async () => {
                  if (token) {
                    const { email } = await request<
                      Output<'/api/v1/admissions/verify-email', 'post', 201>
                    >('/admissions/verify-email', { method: 'POST', body: { token, password } });
                    setActivated(true);
                    finished(await login({ email, password }));
                  } else {
                    const email = String(data.get('email') ?? '').trim();
                    await request<void>('/admissions/verification-emails', {
                      method: 'POST',
                      body: { email, password },
                    });
                    setSent(true);
                  }
                });
              }}
            >
              {!token && (
                <Field id="verification-email" label="Email">
                  <input
                    id="verification-email"
                    name="email"
                    type="email"
                    autoComplete="username"
                    maxLength={254}
                    required
                    disabled={action.busy}
                  />
                </Field>
              )}
              <Field id="verification-password" label="Mật khẩu" error={passwordError}>
                <PasswordInput
                  id="verification-password"
                  name="password"
                  autoComplete="current-password"
                  maxLength={128}
                  required
                  disabled={action.busy}
                  onChange={() => setPasswordError('')}
                />
              </Field>
              <button
                type="submit"
                className="journey-button button-primary"
                disabled={action.busy}
              >
                {action.busy ? 'Đang xử lý…' : token ? 'Xác minh và bắt đầu' : 'Gửi lại email'}
              </button>
            </form>
          </>
        )}
        {action.error && !activated && <Notice error>{action.error}</Notice>}
        {token && !activated && (
          <Link className="public-inline-link auth-back" to="/xac-minh-email">
            Gửi lại email xác minh
          </Link>
        )}
        <Link className="public-inline-link auth-back" to="/dang-nhap">
          Đến trang đăng nhập
        </Link>
      </section>
    </PublicPage>
  );
}
