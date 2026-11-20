import { Component, lazy, Suspense, useEffect, useEffectEvent, useState } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { ApiError, clearSessionToken, request, sessionGateState, useAction, useLoad } from './api';
import type { Output, User } from './api';
import { roles } from './copy';
import { Brand, Empty, Heading, LoadState, Notice, Shell } from './ui';
import { WorkspaceArea } from './workspace-area';

let LoadedLanding: ComponentType | undefined;
const LazyLanding = lazy(() =>
  import('./landing').then((module) => {
    LoadedLanding = module.Landing;
    return { default: module.Landing };
  }),
);
export function preloadLanding() {
  return LoadedLanding
    ? Promise.resolve()
    : import('./landing').then((module) => {
        LoadedLanding = module.Landing;
      });
}
const Registration = lazy(() =>
  import('./registration').then((module) => ({ default: module.Registration })),
);
const AuthPage = lazy(() => import('./auth-page').then((module) => ({ default: module.AuthPage })));
const Notifications = lazy(() =>
  import('./notifications').then((module) => ({ default: module.Notifications })),
);
const TeachingQuality = lazy(() =>
  import('./teaching-quality').then((module) => ({ default: module.TeachingQuality })),
);
const StudentProfile = lazy(() =>
  import('./student-profile').then((module) => ({ default: module.StudentProfile })),
);
const StaffProfile = lazy(() =>
  import('./staff-profile').then((module) => ({ default: module.StaffProfile })),
);

class ChunkErrorBoundary extends Component<
  { children: ReactNode; standalone?: boolean },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    const content = (
      <Empty
        action={
          <button className="button secondary" onClick={() => location.reload()}>
            Tải lại trang
          </button>
        }
      >
        Chưa tải được nội dung. Hãy tải lại trang để tiếp tục.
      </Empty>
    );
    return this.props.standalone ? (
      <main className="standalone">
        <Brand />
        {content}
      </main>
    ) : (
      content
    );
  }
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
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  const action = useAction();
  const notifications = useLoad(
    'unread-notifications:' + user.id,
    (signal) =>
      request<Output<'/api/v1/notifications'>>('/notifications?limit=1&include_unread=true', {
        signal,
      }),
    { retainOnReload: true },
  );
  const refreshUnread = useEffectEvent(() => notifications.reload());
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) refreshUnread();
    };
    document.addEventListener('visibilitychange', refresh);
    const interval = window.setInterval(refresh, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.clearInterval(interval);
    };
  }, []);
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
      unreadCount={
        notifications.result.state === 'ready' ? notifications.result.data.unread_count : undefined
      }
      account={
        <>
          <p className="account-title">{user.display_name}</p>
          <Link className="button secondary" to="/doi-mat-khau" state={{ role }}>
            Đổi mật khẩu
          </Link>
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
            <Link className="button secondary" to={'/' + role + '/thong-tin'}>
              Thông tin cá nhân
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
      <ChunkErrorBoundary>
        {state?.passwordChanged === true && <Notice>Đã đổi mật khẩu.</Notice>}
        <Suspense fallback={<LoadState />}>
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
                path={'/' + role + '/thong-tin'}
                element={<StaffProfile user={user} role={role} />}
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
              element={
                <Notifications
                  key={role}
                  user={user}
                  role={role}
                  onChanged={notifications.reload}
                />
              }
            />
            <Route
              path={'/' + role + '/*'}
              element={
                <div key={role}>
                  <WorkspaceArea
                    role={role}
                    user={user}
                    ownUpdated={ownUpdated}
                    revoked={revoked}
                  />
                </div>
              }
            />
          </Routes>
        </Suspense>
      </ChunkErrorBoundary>
    </Shell>
  );
}

export function App() {
  const [session, setSession] = useState<User | null>();
  const [expired, setExpired] = useState(false);
  const [authNotice, setAuthNotice] = useState('');
  const navigate = useNavigate();
  const { pathname, state } = useLocation();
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

  const routeFallback = (
    <main className="standalone">
      <Brand />
      <LoadState />
    </main>
  );

  if (isLanding)
    return LoadedLanding ? (
      <LoadedLanding />
    ) : (
      <ChunkErrorBoundary standalone>
        <Suspense fallback={routeFallback}>
          <LazyLanding />
        </Suspense>
      </ChunkErrorBoundary>
    );
  if (registration)
    return (
      <ChunkErrorBoundary standalone>
        <Suspense fallback={routeFallback}>
          <Registration key={pathname} kind={pathname === '/dang-ky' ? 'student' : 'tutor'} />
        </Suspense>
      </ChunkErrorBoundary>
    );
  const gate = sessionGateState(session, loaded.result);
  if (gate.state === 'loading') return routeFallback;
  if (gate.state === 'error')
    return (
      <main className="standalone">
        <Brand />
        <LoadState message={gate.message} retry={loaded.reload} />
      </main>
    );
  const user = gate.user;

  async function logout() {
    await request<void>('/auth/sessions/current', { method: 'DELETE' });
    clearSessionToken();
    setSession(null);
    setAuthNotice('');
    navigate('/dang-nhap', { replace: true });
  }

  if (!user && pathname !== '/dang-nhap') return <Navigate to="/dang-nhap" replace />;
  if (!user || user.must_change_password || pathname === '/doi-mat-khau') {
    const preferredRole = user?.roles.find((role) => role === state?.role);
    const backTo =
      user && !user.must_change_password
        ? '/' + (preferredRole ?? user.roles[0] ?? 'student')
        : undefined;
    return (
      <ChunkErrorBoundary standalone>
        <Suspense fallback={routeFallback}>
          <AuthPage
            key={user?.id ?? 'login'}
            user={user}
            expired={expired}
            notice={authNotice}
            logout={logout}
            backTo={backTo}
            finished={(next) => {
              setSession(next);
              setExpired(false);
              setAuthNotice('');
              navigate(
                next.must_change_password
                  ? '/doi-mat-khau'
                  : (backTo ?? '/' + (next.roles[0] ?? 'student')),
                {
                  replace: true,
                  state: user && !next.must_change_password ? { passwordChanged: true } : null,
                },
              );
            }}
          />
        </Suspense>
      </ChunkErrorBoundary>
    );
  }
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
