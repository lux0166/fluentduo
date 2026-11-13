import { useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { IconArrowRight, IconEye, IconEyeOff } from '@tabler/icons-react';
import { ApiError, clearSessionToken, login, request, useAction, useLoad } from './api';
import type { User } from './api';
import { errorCode, errorMessage, roles } from './copy';
import { validPassword } from './setup-forms';
import { Brand, Empty, Field, Heading, LoadState, Notice, Shell } from './ui';
import { WorkspaceArea } from './workspace-area';
import { Landing } from './landing';
import { Registration } from './registration';
import { Notifications } from './notifications';
import { TeachingQuality } from './teaching-quality';
import { StudentProfile } from './student-profile';
import { MotionSettings } from './motion-settings';

function AuthPage({
  user,
  finished,
  expired,
  logout,
  notice,
}: {
  user: User | null;
  finished: (user: User) => void;
  expired: boolean;
  logout: () => Promise<void>;
  notice: string;
}) {
  const change = Boolean(user?.must_change_password);
  const action = useAction();
  const [show, setShow] = useState(false);
  const [currentError, setCurrentError] = useState('');
  const [newError, setNewError] = useState('');
  const passwordName = change ? 'Mật khẩu hiện tại' : 'Mật khẩu';
  const errorId = currentError ? 'password-error' : undefined;
  return (
    <main className="auth-wrap">
      <section className="auth-hero">
        <Brand dark />
        <div>
          <p className="eyebrow">Tài khoản FluentDuo</p>
          <h1>
            Lịch học, bài tập
            <br />
            và hồ sơ học
          </h1>
          <p>Đăng nhập bằng tài khoản học viên, giáo viên hoặc quản trị.</p>
        </div>
      </section>
      <section className="auth-form" aria-labelledby="auth-title">
        <Link className="text-link" to="/">
          Về trang giới thiệu
        </Link>
        <h2 id="auth-title">{change ? 'Đổi mật khẩu' : 'Đăng nhập'}</h2>
        <p className="muted">
          {change
            ? 'Hãy tạo mật khẩu mới để tiếp tục vào FluentDuo.'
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
            <div className="input-with-icon">
              <input
                id="password"
                name="password"
                type={show ? 'text' : 'password'}
                autoComplete="current-password"
                maxLength={128}
                required
                aria-invalid={Boolean(currentError)}
                aria-describedby={errorId}
                onChange={() => setCurrentError('')}
              />
              <button
                type="button"
                className="icon-button"
                onClick={() => setShow((value) => !value)}
                aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              >
                {show ? <IconEyeOff size={20} /> : <IconEye size={20} />}
              </button>
            </div>
          </Field>
          {change && (
            <Field
              id="new-password"
              label="Mật khẩu mới"
              help="Dùng từ 12 đến 128 ký tự."
              error={newError}
            >
              <input
                id="new-password"
                name="new_password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
                aria-invalid={Boolean(newError)}
                aria-describedby={newError ? 'new-password-error' : 'new-password-help'}
                onChange={() => setNewError('')}
              />
            </Field>
          )}
          {action.error && <Notice error>{action.error}</Notice>}
          <button className="button primary" disabled={action.busy}>
            {action.busy ? 'Đang xử lý…' : change ? 'Lưu mật khẩu' : 'Đăng nhập'}
            <IconArrowRight size={18} aria-hidden="true" />
          </button>
          {change && (
            <button
              className="button secondary"
              type="button"
              onClick={() => void action.run(logout)}
            >
              Đăng xuất
            </button>
          )}
        </form>
        {!change && (
          <p className="auth-register">
            Chưa có tài khoản?{' '}
            <Link className="text-link" to="/dang-ky">
              Đăng ký đánh giá đầu vào
            </Link>
          </p>
        )}
        <MotionSettings />
      </section>
    </main>
  );
}

function Workspace({
  user,
  logout,
  ownUpdated,
  revoked,
}: {
  user: User;
  logout: () => Promise<void>;
  ownUpdated: (row: User) => void;
  revoked: (reason: 'blocked' | 'password') => void;
}) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const action = useAction();
  const role = user.roles.find((value) => pathname.split('/')[1] === value);
  const defaultRole = user.roles[0] ?? 'student';
  useEffect(() => {
    document.title = role ? roles[role] + ' · FluentDuo' : 'FluentDuo';
  }, [role]);
  if (pathname === '/' || pathname === '/dang-nhap' || pathname === '/doi-mat-khau')
    return <Navigate to={'/' + defaultRole} replace />;
  if (!role)
    return (
      <main className="standalone panel">
        <Brand />
        <h1>Không mở được trang</h1>
        <Empty>Tài khoản này không có quyền mở trang hoặc địa chỉ không còn hợp lệ.</Empty>
        <Link className="button primary" to={'/' + defaultRole}>
          Về trang chính
        </Link>
      </main>
    );

  return (
    <Shell
      role={role}
      name={user.display_name}
      account={
        <>
          <p className="account-title">{user.display_name}</p>
          {role === 'student' && (
            <Link
              className="button secondary"
              to="/student/ho-so"
              onClick={(event) => event.currentTarget.closest('details')?.removeAttribute('open')}
            >
              Thông tin học viên
            </Link>
          )}
          {role !== 'student' && (
            <Link
              className="button secondary"
              to={'/' + role + '/chat-luong'}
              onClick={(event) => event.currentTarget.closest('details')?.removeAttribute('open')}
            >
              Chất lượng giảng dạy
            </Link>
          )}
          <Link className="button secondary" to="/">
            Giới thiệu FluentDuo
          </Link>
          {user.roles.length > 1 &&
            user.roles
              .filter((value) => value !== role)
              .map((value) => (
                <button
                  key={value}
                  className="button secondary"
                  onClick={(event) => {
                    event.currentTarget.closest('details')?.removeAttribute('open');
                    navigate('/' + value);
                  }}
                >
                  Chuyển sang {roles[value].toLowerCase()}
                </button>
              ))}
          {action.error && <Notice error>{action.error}</Notice>}
          <button
            className="button secondary"
            onClick={() => void action.run(logout)}
            disabled={action.busy}
          >
            Đăng xuất
          </button>
        </>
      }
    >
      <Routes>
        {role === 'student' && (
          <Route
            path="/student/ho-so"
            element={
              <>
                <Heading
                  title="Thông tin cá nhân"
                  description="Cập nhật cách liên hệ và mục tiêu học của bạn."
                />
                <StudentProfile key={user.id} studentId={user.id} />
              </>
            }
          />
        )}
        {role !== 'student' && (
          <Route
            path={'/' + role + '/chat-luong'}
            element={<TeachingQuality key={role} user={user} />}
          />
        )}
        <Route
          path={'/' + role + '/thong-bao'}
          element={<Notifications key={role} user={user} role={role} />}
        />
        <Route
          path={'/' + role + '/*'}
          element={
            <div key={role}>
              <WorkspaceArea role={role} user={user} ownUpdated={ownUpdated} revoked={revoked} />
            </div>
          }
        />
      </Routes>
    </Shell>
  );
}

export function App() {
  const [session, setSession] = useState<User | null>();
  const [expired, setExpired] = useState(false);
  const [authNotice, setAuthNotice] = useState('');
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isLanding = pathname === '/' || pathname === '/index.html';
  const registration = pathname === '/dang-ky' || pathname === '/tro-thanh-giao-vien';
  const isPublic = isLanding || registration;
  const loaded = useLoad(isPublic ? 'session:public' : 'session:private', async (signal) => {
    if (isPublic) return null;
    try {
      return await request<User>('/auth/me', { signal });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  });
  useEffect(() => {
    function expire() {
      clearSessionToken();
      setSession(null);
      setExpired(true);
      setAuthNotice('');
      navigate('/dang-nhap', { replace: true });
    }
    window.addEventListener('fluentduo:expired', expire);
    return () => window.removeEventListener('fluentduo:expired', expire);
  }, [navigate]);

  if (isLanding) return <Landing />;
  if (registration)
    return <Registration key={pathname} kind={pathname === '/dang-ky' ? 'student' : 'tutor'} />;
  if (session === undefined && loaded.result.state !== 'ready')
    return (
      <main className="standalone">
        <Brand />
        <LoadState
          {...(loaded.result.state === 'error' && {
            message: loaded.result.message,
            retry: loaded.reload,
          })}
        />
      </main>
    );
  const user =
    session === undefined && loaded.result.state === 'ready'
      ? loaded.result.data
      : (session ?? null);

  async function logout() {
    await request<void>('/auth/sessions/current', { method: 'DELETE' });
    clearSessionToken();
    setSession(null);
    setAuthNotice('');
    navigate('/dang-nhap', { replace: true });
  }

  if (!user && pathname !== '/dang-nhap') return <Navigate to="/dang-nhap" replace />;
  if (!user || user.must_change_password)
    return (
      <AuthPage
        key={user?.id ?? 'login'}
        user={user}
        expired={expired}
        notice={authNotice}
        logout={logout}
        finished={(next) => {
          setSession(next);
          setExpired(false);
          setAuthNotice('');
          navigate(
            next.must_change_password ? '/doi-mat-khau' : '/' + (next.roles[0] ?? 'student'),
            { replace: true },
          );
        }}
      />
    );
  return (
    <Workspace
      key={user.id}
      user={user}
      logout={logout}
      ownUpdated={(row) => {
        if (row.id === user.id) setSession(row);
      }}
      revoked={(reason) => {
        clearSessionToken();
        setSession(null);
        setExpired(false);
        setAuthNotice(
          reason === 'blocked'
            ? 'Đã khóa tài khoản đang dùng. Cần một quản trị khác mở lại tài khoản để đăng nhập.'
            : 'Đã đặt lại mật khẩu. Hãy đăng nhập bằng mật khẩu tạm vừa nhập.',
        );
        navigate('/dang-nhap', { replace: true });
      }}
    />
  );
}
