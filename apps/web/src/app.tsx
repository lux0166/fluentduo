import { Component, lazy, Suspense, useEffect, useEffectEvent, useRef, useState } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import {
  ApiError,
  beginSessionLogout,
  clearSessionToken,
  endSessionLogout,
  finishSessionLogoutTransition,
  isSessionLogoutInProgress,
  request,
  runPreLogoutHooks,
  sessionGateState,
  useAction,
  useLoad,
  waitForInFlightRequests,
} from './api';
import type { Output, User } from './api';
import { roles } from './copy';
import {
  hasAdminPermission,
  hasAnyAdminPermission,
  type AdminPermission,
} from './admin/admin-permissions';
import { cn } from './lib/utils';
import { Button } from './components/ui/button';
import { Card, CardContent } from './components/ui/card';
import { notifyUnreadNotificationsChanged } from './components/shell/notification-bell-link';
import {
  beginRealtimeLogout,
  finishRealtimeLogout,
  resumeRealtimeStream,
  useRealtimeStream,
} from './realtime';
import { AccountMenu, Brand, Empty, LoadState, Notice } from './ui';
import { PublicStatus } from './public-page';
import {
  firstConversationAssessmentPath,
  firstConversationPath,
  loadFirstConversation,
  resolveStudentGateDestination,
} from './first-conversation-data';
import {
  isStudentPreEnrollmentPath,
  resolveEnrolledRedirect,
  resolvePreEnrollmentRedirect,
  useStudentEnrollmentGate,
} from './student-enrollment-gate';
import { WorkspaceArea } from './workspace-area';
import './pce/pce.css';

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
const SignupEmailVerification = lazy(() =>
  import('./signup-email-verification').then((module) => ({
    default: module.SignupEmailVerification,
  })),
);
const AuthPage = lazy(() => import('./auth-page').then((module) => ({ default: module.AuthPage })));
const ForgotPasswordPage = lazy(() =>
  import('./password-reset').then((module) => ({ default: module.ForgotPasswordPage })),
);
const ResetPasswordPage = lazy(() =>
  import('./password-reset').then((module) => ({ default: module.ResetPasswordPage })),
);
const AdmissionResubmitPage = lazy(() =>
  import('./admission-resubmit').then((module) => ({ default: module.AdmissionResubmitPage })),
);
const PublicCoursesPage = lazy(() =>
  import('./public-catalog').then((module) => ({ default: module.PublicCoursesPage })),
);
const TrialLessonPage = lazy(() =>
  import('./trial-lesson').then((module) => ({ default: module.TrialLessonPage })),
);
const PublicTeachersPage = lazy(() =>
  import('./public-catalog').then((module) => ({ default: module.PublicTeachersPage })),
);
const PublicTeacherDetailPage = lazy(() =>
  import('./public-catalog').then((module) => ({ default: module.PublicTeacherDetailPage })),
);
const PublicLegalPage = lazy(() =>
  import('./public-legal').then((module) => ({ default: module.PublicLegalPage })),
);
const PublicCertificatePage = lazy(() =>
  import('./public-certificate').then((module) => ({ default: module.PublicCertificatePage })),
);
const PublicCertificateLookupPage = lazy(() =>
  import('./public-certificate').then((module) => ({
    default: module.PublicCertificateLookupPage,
  })),
);
const FirstConversationPage = lazy(() =>
  import('./first-conversation').then((module) => ({ default: module.FirstConversationPage })),
);
const QuickCheckPage = lazy(() =>
  import('./quick-check').then((module) => ({ default: module.QuickCheckPage })),
);
const TeacherReviewQueue = lazy(() =>
  import('./pce/teacher-review-queue').then((module) => ({ default: module.TeacherReviewQueue })),
);
const Notifications = lazy(() =>
  import('./notifications').then((module) => ({ default: module.Notifications })),
);
const AdminNotificationsPage = lazy(() =>
  import('./admin/admin-notifications').then((module) => ({
    default: module.AdminNotificationsPage,
  })),
);
const TeachingQuality = lazy(() =>
  import('./teaching-quality').then((module) => ({ default: module.TeachingQuality })),
);
const AdminTeachingQuality = lazy(() =>
  import('./admin/admin-teaching-quality').then((module) => ({
    default: module.AdminTeachingQuality,
  })),
);
const LearnerSettingsPage = lazy(() =>
  import('./learner-settings').then((module) => ({ default: module.LearnerSettingsPage })),
);
const StudentPreEnrollmentPage = lazy(() =>
  import('./student-pre-enrollment').then((module) => ({
    default: module.StudentPreEnrollmentPage,
  })),
);

const StaffProfile = lazy(() =>
  import('./staff-profile').then((module) => ({ default: module.StaffProfile })),
);
const AdminShell = lazy(() =>
  import('./admin/admin-shell').then((module) => ({ default: module.AdminShell })),
);
const AdminProfilePage = lazy(() =>
  import('./admin/admin-profile').then((module) => ({
    default: module.AdminProfilePage,
  })),
);
const AdminForbiddenPage = lazy(() =>
  import('./admin/admin-forbidden').then((module) => ({
    default: module.AdminForbiddenPage,
  })),
);

function RequireAdminPermission({
  user,
  anyOf,
  children,
}: {
  user: User;
  anyOf: readonly AdminPermission[];
  children: ReactNode;
}) {
  return hasAnyAdminPermission(user, anyOf) ? <>{children}</> : <AdminForbiddenPage user={user} />;
}
const ClassroomRoomPage = lazy(() =>
  import('./classroom-room').then((module) => ({ default: module.ClassroomRoomPage })),
);
const WorkspaceShell = lazy(() => import('./workspace-shell'));

class ChunkErrorBoundary extends Component<
  { children: ReactNode; standalone?: 'workspace' | 'public' },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.standalone === 'public')
      return (
        <PublicStatus
          title="Chưa tải được nội dung"
          actions={
            <button
              type="button"
              className="journey-button button-primary"
              onClick={() => location.reload()}
            >
              Tải lại trang
            </button>
          }
        >
          <p>Hãy tải lại trang để tiếp tục.</p>
        </PublicStatus>
      );

    const content = (
      <Empty
        action={
          <Button type="button" variant="outline" onClick={() => location.reload()}>
            Tải lại trang
          </Button>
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
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const action = useAction();
  const role = user.roles.find((value) => pathname.split('/')[1] === value);
  const defaultRole = user.roles[0] ?? 'student';
  const isAdminWorkspace = role === 'admin';
  const isStudentWorkspace = role === 'student';
  const studentGate = useLoad(
    isStudentWorkspace
      ? 'student-onboarding-gate:' + user.id
      : 'student-onboarding-gate:skip:' + user.id,
    async (signal) => {
      if (!isStudentWorkspace || isSessionLogoutInProgress()) return { available: false } as const;
      try {
        return await loadFirstConversation(signal);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          return { available: false } as const;
        }
        throw error;
      }
    },
    { retainOnReload: true },
  );
  const enrollmentGate = useStudentEnrollmentGate(user.id, isStudentWorkspace);
  const notifications = useLoad(
    isAdminWorkspace ? 'unread-notifications:' + user.id : 'unread-notifications:skip:' + user.id,
    async (signal) =>
      isAdminWorkspace && !isSessionLogoutInProgress()
        ? request<Output<'/api/v1/notifications'>>('/notifications?limit=1&include_unread=true', {
            signal,
          })
        : { items: [], next_cursor: null, unread_count: 0 },
    { retainOnReload: true },
  );
  const refreshUnread = useEffectEvent(() => {
    if (isAdminWorkspace && !isSessionLogoutInProgress()) notifications.reload();
  });
  const handleRealtimeSignal = useEffectEvent(() => {
    if (isSessionLogoutInProgress()) return;
    notifyUnreadNotificationsChanged();
    if (isAdminWorkspace) notifications.reload();
  });
  const { connected: sseConnected } = useRealtimeStream(
    {
      'notification.created': handleRealtimeSignal,
      'chat.message': handleRealtimeSignal,
      'ticket.updated': handleRealtimeSignal,
      'payment_order.updated': handleRealtimeSignal,
    },
    {
      enabled: Boolean(role) && (!isStudentWorkspace || enrollmentGate.hasEnrollment === true),
      userId: user.id,
    },
  );
  useEffect(() => {
    if (!isAdminWorkspace || sseConnected) return;
    const refresh = () => {
      if (!document.hidden) refreshUnread();
    };
    document.addEventListener('visibilitychange', refresh);
    const interval = window.setInterval(refresh, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.clearInterval(interval);
    };
  }, [isAdminWorkspace, sseConnected]);
  useEffect(() => {
    document.title = role ? roles[role] + ' · FluentDuo' : 'FluentDuo';
  }, [role]);
  if (!role)
    return (
      <main
        data-workspace-shell=""
        className="mx-auto flex min-h-screen max-w-lg items-center px-4 py-12"
      >
        <Card className="w-full">
          <CardContent className="flex flex-col gap-4 p-6">
            <Brand />
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Không mở được trang
            </h1>
            <Empty>Tài khoản này không có quyền mở trang hoặc địa chỉ không còn hợp lệ.</Empty>
            <Button asChild className="self-start">
              <Link to={'/' + defaultRole}>Về trang chính</Link>
            </Button>
          </CardContent>
        </Card>
      </main>
    );

  if (role === 'admin') {
    const closeAdminMenu = (event: { currentTarget: HTMLElement }) => {
      event.currentTarget.closest('details')?.removeAttribute('open');
    };
    return (
      <ChunkErrorBoundary standalone="workspace">
        <Suspense fallback={<LoadState />}>
          <AdminShell
            user={user}
            unreadCount={
              notifications.result.state === 'ready'
                ? notifications.result.data.unread_count
                : undefined
            }
            accountMenu={
              <AccountMenu
                name={user.display_name}
                role="admin"
                account={
                  <>
                    <p className="account-title">{user.display_name}</p>
                    <Link
                      className="button secondary"
                      to="/doi-mat-khau"
                      state={{ returnTo: pathname + search + hash }}
                      onClick={closeAdminMenu}
                    >
                      Đổi mật khẩu
                    </Link>
                    <Link
                      className="button secondary"
                      to="/admin/thong-tin"
                      onClick={closeAdminMenu}
                    >
                      Thông tin cá nhân
                    </Link>
                    {hasAdminPermission(user, 'quality.view') && (
                      <Link
                        className="button secondary"
                        to="/admin/chat-luong"
                        onClick={closeAdminMenu}
                      >
                        Chất lượng giảng dạy
                      </Link>
                    )}
                    <Link className="button secondary" to="/">
                      Giới thiệu FluentDuo
                    </Link>
                    {user.roles.length > 1 &&
                      user.roles
                        .filter((value) => value !== 'admin')
                        .map((value) => (
                          <button
                            key={value}
                            type="button"
                            className="button secondary"
                            onClick={(event) => {
                              closeAdminMenu(event);
                              navigate('/' + value);
                            }}
                          >
                            Chuyển sang {roles[value].toLowerCase()}
                          </button>
                        ))}
                    {action.error && <Notice error>{action.error}</Notice>}
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => void action.run(logout)}
                      disabled={action.busy}
                    >
                      Đăng xuất
                    </button>
                  </>
                }
              />
            }
          >
            <ChunkErrorBoundary>
              {state?.passwordChanged === true && <Notice>Đã đổi mật khẩu.</Notice>}
              <Suspense fallback={<LoadState />}>
                <Routes>
                  <Route
                    path="/admin/thong-tin"
                    element={<AdminProfilePage user={user} role="admin" />}
                  />
                  <Route
                    path="/admin/chat-luong"
                    element={
                      <RequireAdminPermission user={user} anyOf={['quality.view']}>
                        <AdminTeachingQuality user={user} />
                      </RequireAdminPermission>
                    }
                  />
                  <Route
                    path="/admin/thong-bao"
                    element={
                      <AdminNotificationsPage
                        key="admin"
                        user={user}
                        role="admin"
                        onChanged={notifications.reload}
                      />
                    }
                  />
                  <Route
                    path="/admin/*"
                    element={
                      <div key="admin">
                        <WorkspaceArea
                          role="admin"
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
          </AdminShell>
        </Suspense>
      </ChunkErrorBoundary>
    );
  }

  if (isStudentWorkspace) {
    if (studentGate.result.state === 'loading') {
      return <PublicStatus title="Đang kiểm tra trạng thái đánh giá đầu vào…" loading />;
    }
    if (studentGate.result.state === 'error') {
      return (
        <PublicStatus
          title="Chưa kiểm tra được trạng thái đánh giá đầu vào"
          actions={
            <button
              type="button"
              className="journey-button button-primary"
              onClick={studentGate.reload}
            >
              Thử lại
            </button>
          }
        >
          <p>{studentGate.result.message}</p>
        </PublicStatus>
      );
    }
    if (studentGate.result.data.available === true) {
      const destination = resolveStudentGateDestination(studentGate.result.data);
      if (destination) return <Navigate to={destination} replace />;
    }

    if (enrollmentGate.state === 'loading') {
      return <PublicStatus title="Đang kiểm tra trạng thái hồ sơ học…" loading />;
    }
    if (enrollmentGate.hasEnrollment === false) {
      const preEnrollmentTarget = resolvePreEnrollmentRedirect(pathname, search);
      if (preEnrollmentTarget) return <Navigate to={preEnrollmentTarget} replace />;
      return (
        <ChunkErrorBoundary standalone="workspace">
          <Suspense fallback={<PublicStatus title="Đang tải đề xuất lộ trình…" loading />}>
            <StudentPreEnrollmentPage user={user} logout={logout} />
          </Suspense>
        </ChunkErrorBoundary>
      );
    }
    if (enrollmentGate.hasEnrollment === true) {
      const enrolledTarget = resolveEnrolledRedirect(pathname, search);
      if (enrolledTarget) return <Navigate to={enrolledTarget} replace />;
    } else if (isStudentPreEnrollmentPath(pathname)) {
      const preEnrollmentTarget = resolvePreEnrollmentRedirect(pathname, search);
      if (preEnrollmentTarget) return <Navigate to={preEnrollmentTarget} replace />;
      return (
        <ChunkErrorBoundary standalone="workspace">
          <Suspense fallback={<PublicStatus title="Đang tải đề xuất lộ trình…" loading />}>
            <StudentPreEnrollmentPage user={user} logout={logout} />
          </Suspense>
        </ChunkErrorBoundary>
      );
    }
  }

  const accountItemClass =
    role === 'teacher'
      ? 'button secondary'
      : 'flex min-h-11 items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring';

  const closeTeacherAccountMenu =
    role === 'teacher'
      ? (event: { currentTarget: HTMLElement }) => {
          event.currentTarget.closest('details')?.removeAttribute('open');
        }
      : undefined;

  return (
    <ChunkErrorBoundary standalone="workspace">
      <Suspense fallback={<LoadState />}>
        <WorkspaceShell
          role={role}
          name={user.display_name}
          userId={user.id}
          account={
            <>
              {role === 'teacher' && <p className="account-title">{user.display_name}</p>}
              <Link
                className={accountItemClass}
                to="/doi-mat-khau"
                state={{ returnTo: pathname + search + hash }}
                onClick={closeTeacherAccountMenu}
              >
                Đổi mật khẩu
              </Link>
              {role === 'student' && (
                <>
                  <Link className={accountItemClass} to="/student/ho-so">
                    Thông tin học viên
                  </Link>
                  <Link className={accountItemClass} to="/student/khoa-hoc">
                    Khóa học &amp; Học thử
                  </Link>
                  <Link className={accountItemClass} to="/student/hoc-phi">
                    Học phí &amp; hoàn buổi
                  </Link>
                  <Link className={accountItemClass} to="/student/tin-nhan">
                    Tin nhắn 1-1
                  </Link>
                  <Link className={accountItemClass} to="/student/ho-tro">
                    Hỗ trợ &amp; Yêu cầu
                  </Link>
                </>
              )}
              {role !== 'student' && (
                <Link
                  className={accountItemClass}
                  to={'/' + role + '/thong-tin'}
                  onClick={closeTeacherAccountMenu}
                >
                  Thông tin cá nhân
                </Link>
              )}
              {role !== 'student' && (
                <Link
                  className={accountItemClass}
                  to={'/' + role + '/chat-luong'}
                  onClick={closeTeacherAccountMenu}
                >
                  Chất lượng giảng dạy
                </Link>
              )}
              <Link className={accountItemClass} to="/" onClick={closeTeacherAccountMenu}>
                Giới thiệu FluentDuo
              </Link>
              {user.roles.length > 1 &&
                user.roles
                  .filter((value) => value !== role)
                  .map((value) => (
                    <button
                      key={value}
                      type="button"
                      data-close-menu="true"
                      className={cn(accountItemClass, role !== 'teacher' && 'w-full text-left')}
                      onClick={(event) => {
                        closeTeacherAccountMenu?.(event);
                        navigate('/' + value);
                      }}
                    >
                      Chuyển sang {roles[value].toLowerCase()}
                    </button>
                  ))}
              {action.error && <Notice error>{action.error}</Notice>}
              <button
                type="button"
                className={
                  role === 'teacher'
                    ? accountItemClass
                    : 'flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-status-danger-fg transition-colors hover:bg-status-danger-bg focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'
                }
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
                    element={<LearnerSettingsPage key={user.id} user={user} />}
                  />
                )}
                {role === 'student' && (
                  <Route
                    path="/student/thong-tin"
                    element={<Navigate to="/student/ho-so" replace />}
                  />
                )}
                {role === 'teacher' && (
                  <Route
                    path="/teacher/kiem-duyet-noi-dung"
                    element={<TeacherReviewQueue key={user.id} user={user} />}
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
                    element={<TeachingQuality key={role} user={user} role={role} />}
                  />
                )}
                <Route
                  path={'/' + role + '/thong-bao'}
                  element={
                    <Notifications
                      key={role}
                      user={user}
                      role={role}
                      onChanged={notifyUnreadNotificationsChanged}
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
        </WorkspaceShell>
      </Suspense>
    </ChunkErrorBoundary>
  );
}

function workspaceDestination(user: User, returnTo: unknown) {
  if (
    typeof returnTo === 'string' &&
    returnTo.startsWith('/') &&
    !returnTo.startsWith('//') &&
    !returnTo.includes('\\')
  ) {
    const origin = window.location.origin;
    const target = new URL(returnTo, origin);
    if (
      target.origin === origin &&
      user.roles.some((role) => target.pathname.split('/')[1] === role)
    )
      return target.pathname + target.search + target.hash;
  }
  return '/' + (user.roles[0] ?? 'student');
}

export function App() {
  const [session, setSession] = useState<User | null>();
  const [expired, setExpired] = useState(false);
  const [authNotice, setAuthNotice] = useState('');
  const skipReturnToRef = useRef(false);
  const logoutInFlightRef = useRef<Promise<void> | null>(null);
  const navigate = useNavigate();
  const { pathname, search, hash, state } = useLocation();
  useEffect(() => {
    if (pathname === '/dang-nhap' || session) skipReturnToRef.current = false;
  }, [pathname, session]);
  const authRoute = pathname === '/dang-nhap' || pathname === '/doi-mat-khau';
  const returnTo: unknown = authRoute ? state?.returnTo : pathname + search + hash;
  const isLanding = pathname === '/' || pathname === '/index.html';
  const registration = pathname === '/dang-ky' || pathname === '/tro-thanh-giao-vien';
  const signupVerification = pathname === '/xac-minh-email';
  const forgotPassword = pathname === '/quen-mat-khau';
  const resetPassword = pathname === '/dat-lai-mat-khau';
  const admissionResubmit = pathname === '/bo-sung-ho-so';
  const publicCourses = pathname === '/khoa-hoc';
  const trialLesson = pathname === '/hoc-thu' || pathname === '/hoc-thu/';
  const publicTeachers = pathname === '/giao-vien';
  const publicTeacherDetail = /^\/giao-vien\/[^/]+$/.test(pathname);
  const publicCertificateLookup =
    pathname === '/tra-cuu-chung-chi' ||
    pathname === '/tra-cuu-chung-chi/' ||
    pathname === '/chung-chi' ||
    pathname === '/chung-chi/';
  const publicCertificate = /^\/chung-chi\/[^/]+$/.test(pathname);
  const legalKind =
    pathname === '/dieu-khoan'
      ? 'terms'
      : pathname === '/chinh-sach-bao-mat'
        ? 'privacy'
        : pathname === '/chinh-sach-hoan-huy'
          ? 'refund'
          : null;
  const isPublic =
    isLanding ||
    registration ||
    signupVerification ||
    forgotPassword ||
    resetPassword ||
    admissionResubmit ||
    publicCourses ||
    trialLesson ||
    publicTeachers ||
    publicTeacherDetail ||
    publicCertificateLookup ||
    publicCertificate ||
    legalKind !== null;
  useEffect(() => {
    if (!session && (pathname === '/dang-nhap' || isPublic)) {
      finishSessionLogoutTransition();
    }
  }, [pathname, session, isPublic]);
  const loaded = useLoad(isPublic ? 'session:public' : 'session:private', async (signal) => {
    if (isPublic) return null;
    try {
      const me = await request<User | undefined>('/auth/me', {
        signal,
        headers: { 'X-Session-Probe': '1' },
      });
      if (!me) return null;
      endSessionLogout();
      return me;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  });
  const expire = useEffectEvent(() => {
    if (isSessionLogoutInProgress()) return;
    const suppressReturnTo = skipReturnToRef.current;
    beginSessionLogout();
    beginRealtimeLogout();
    void finishRealtimeLogout(0);
    clearSessionToken();
    setSession(null);
    setExpired(!suppressReturnTo);
    setAuthNotice('');
    navigate('/dang-nhap', { replace: true, state: suppressReturnTo ? null : { returnTo } });
  });
  useEffect(() => {
    function onExpired() {
      expire();
    }
    window.addEventListener('fluentduo:expired', onExpired);
    return () => window.removeEventListener('fluentduo:expired', onExpired);
  }, []);

  const routeFallback = <PublicStatus title="Đang tải…" loading />;

  if (isLanding)
    return LoadedLanding ? (
      <LoadedLanding />
    ) : (
      <ChunkErrorBoundary standalone="public">
        <Suspense fallback={routeFallback}>
          <LazyLanding />
        </Suspense>
      </ChunkErrorBoundary>
    );
  if (registration)
    return (
      <ChunkErrorBoundary standalone="public">
        <Suspense fallback={routeFallback}>
          <Registration key={pathname} kind={pathname === '/dang-ky' ? 'student' : 'tutor'} />
        </Suspense>
      </ChunkErrorBoundary>
    );
  if (signupVerification)
    return (
      <ChunkErrorBoundary standalone="public">
        <Suspense fallback={routeFallback}>
          <SignupEmailVerification
            key={hash}
            token={new URLSearchParams(hash.slice(1)).get('token') ?? ''}
            finished={(next) => {
              endSessionLogout();
              resumeRealtimeStream();
              setSession(next);
              setExpired(false);
              setAuthNotice('');
              navigate(firstConversationPath, { replace: true });
            }}
          />
        </Suspense>
      </ChunkErrorBoundary>
    );
  if (forgotPassword)
    return (
      <ChunkErrorBoundary standalone="public">
        <Suspense fallback={routeFallback}>
          <ForgotPasswordPage />
        </Suspense>
      </ChunkErrorBoundary>
    );
  if (resetPassword)
    return (
      <ChunkErrorBoundary standalone="public">
        <Suspense fallback={routeFallback}>
          <ResetPasswordPage />
        </Suspense>
      </ChunkErrorBoundary>
    );
  if (admissionResubmit)
    return (
      <ChunkErrorBoundary standalone="public">
        <Suspense fallback={routeFallback}>
          <AdmissionResubmitPage />
        </Suspense>
      </ChunkErrorBoundary>
    );
  if (publicCourses)
    return (
      <ChunkErrorBoundary standalone="public">
        <Suspense fallback={routeFallback}>
          <PublicCoursesPage />
        </Suspense>
      </ChunkErrorBoundary>
    );
  if (trialLesson)
    return (
      <ChunkErrorBoundary standalone="public">
        <Suspense fallback={routeFallback}>
          <TrialLessonPage />
        </Suspense>
      </ChunkErrorBoundary>
    );
  if (publicTeachers)
    return (
      <ChunkErrorBoundary standalone="public">
        <Suspense fallback={routeFallback}>
          <PublicTeachersPage />
        </Suspense>
      </ChunkErrorBoundary>
    );
  if (publicTeacherDetail)
    return (
      <ChunkErrorBoundary standalone="public">
        <Suspense fallback={routeFallback}>
          <Routes>
            <Route path="/giao-vien/:id" element={<PublicTeacherDetailPage />} />
          </Routes>
        </Suspense>
      </ChunkErrorBoundary>
    );
  if (publicCertificateLookup)
    return (
      <ChunkErrorBoundary standalone="public">
        <Suspense fallback={routeFallback}>
          <PublicCertificateLookupPage />
        </Suspense>
      </ChunkErrorBoundary>
    );
  if (publicCertificate)
    return (
      <ChunkErrorBoundary standalone="public">
        <Suspense fallback={routeFallback}>
          <Routes>
            <Route path="/chung-chi/:code" element={<PublicCertificatePage />} />
          </Routes>
        </Suspense>
      </ChunkErrorBoundary>
    );
  if (legalKind)
    return (
      <ChunkErrorBoundary standalone="public">
        <Suspense fallback={routeFallback}>
          <PublicLegalPage kind={legalKind} />
        </Suspense>
      </ChunkErrorBoundary>
    );
  const gate = sessionGateState(session, loaded.result);
  if (gate.state === 'loading') return routeFallback;
  if (gate.state === 'error')
    return (
      <PublicStatus
        title="Chưa kết nối được với FluentDuo"
        actions={
          <button type="button" className="journey-button button-primary" onClick={loaded.reload}>
            Thử lại
          </button>
        }
      >
        <Notice error>{gate.message}</Notice>
      </PublicStatus>
    );
  const user = gate.user;

  async function logout() {
    if (logoutInFlightRef.current) return logoutInFlightRef.current;
    const run = (async () => {
      skipReturnToRef.current = true;
      beginSessionLogout();
      beginRealtimeLogout();
      await runPreLogoutHooks(1500);
      await waitForInFlightRequests(600);
      try {
        await request<void>('/auth/sessions/current', { method: 'DELETE' });
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 401)) {
          skipReturnToRef.current = false;
          endSessionLogout();
          resumeRealtimeStream();
          throw error;
        }
      }
      await finishRealtimeLogout();
      clearSessionToken();
      setSession(null);
      setExpired(false);
      setAuthNotice('');
      navigate('/dang-nhap', { replace: true, state: null });
    })();
    logoutInFlightRef.current = run;
    try {
      await run;
    } finally {
      if (logoutInFlightRef.current === run) {
        logoutInFlightRef.current = null;
      }
    }
  }

  const isProtectedPath = /^\/(student|teacher|admin|doi-mat-khau)(?:\/|$)/.test(pathname);
  if (!user && pathname !== '/dang-nhap' && !isProtectedPath)
    return (
      <PublicStatus
        title="Không tìm thấy trang"
        actions={
          <>
            <Link to="/" className="journey-button button-primary">
              Về trang giới thiệu
            </Link>
            <Link to="/dang-nhap" className="journey-button button-outline">
              Đăng nhập
            </Link>
          </>
        }
      >
        <p>Đường dẫn bạn truy cập không tồn tại hoặc đã thay đổi.</p>
      </PublicStatus>
    );
  if (!user && pathname !== '/dang-nhap')
    return (
      <Navigate to="/dang-nhap" replace state={skipReturnToRef.current ? null : { returnTo }} />
    );
  const mfaPending = Boolean(user && user.mfa_verified === false);
  const voluntaryPasswordChange = Boolean(
    user && !mfaPending && !user.must_change_password && pathname === '/doi-mat-khau',
  );
  if (user && !mfaPending && !user.must_change_password && authRoute && !voluntaryPasswordChange)
    return <Navigate to={workspaceDestination(user, returnTo)} replace />;
  if (!user || mfaPending || user.must_change_password || voluntaryPasswordChange)
    return (
      <ChunkErrorBoundary standalone="public">
        <Suspense fallback={routeFallback}>
          <AuthPage
            key={user?.id ?? 'login'}
            user={user}
            expired={expired}
            notice={authNotice}
            logout={logout}
            backTo={
              user && voluntaryPasswordChange ? workspaceDestination(user, returnTo) : undefined
            }
            finished={(next) => {
              endSessionLogout();
              resumeRealtimeStream();
              setSession(next);
              setExpired(false);
              setAuthNotice('');
              if (next.must_change_password) {
                navigate('/doi-mat-khau', { replace: true, state: { returnTo } });
              } else {
                navigate(workspaceDestination(next, returnTo), {
                  replace: true,
                  state: voluntaryPasswordChange ? { passwordChanged: true } : undefined,
                });
              }
            }}
          />
        </Suspense>
      </ChunkErrorBoundary>
    );
  const assessmentPage =
    pathname === firstConversationAssessmentPath ||
    pathname === firstConversationAssessmentPath + '/';
  const onboardingAssessmentPage =
    pathname === '/student/khoi-dong' || pathname === '/student/khoi-dong/';
  if (user.roles.includes('student') && onboardingAssessmentPage) {
    return <Navigate to={firstConversationPath} replace />;
  }
  if (
    user.roles.includes('student') &&
    (assessmentPage ||
      pathname === firstConversationPath ||
      pathname === firstConversationPath + '/')
  ) {
    return (
      <ChunkErrorBoundary standalone="public">
        <Suspense fallback={routeFallback}>
          {assessmentPage ? (
            <QuickCheckPage
              key={user.id}
              userId={user.id}
              userDisplayName={user.display_name}
              userEmail={user.email}
              onLogout={logout}
            />
          ) : (
            <FirstConversationPage
              key={user.id}
              userId={user.id}
              userDisplayName={user.display_name}
              userEmail={user.email}
              onLogout={logout}
            />
          )}
        </Suspense>
      </ChunkErrorBoundary>
    );
  }
  const isStudentClassroom =
    user.roles.includes('student') && /^\/student\/lop-hoc\/[^/]+\/?$/.test(pathname);
  const isTeacherClassroom =
    user.roles.includes('teacher') && /^\/teacher\/lop-hoc\/[^/]+\/?$/.test(pathname);
  if (isStudentClassroom || isTeacherClassroom) {
    return (
      <ChunkErrorBoundary standalone="workspace">
        <Suspense fallback={routeFallback}>
          <Routes>
            <Route
              path="/student/lop-hoc/:id"
              element={
                <ClassroomRoomPage key={user.id} user={user} role="student" onLogout={logout} />
              }
            />
            <Route
              path="/teacher/lop-hoc/:id"
              element={
                <ClassroomRoomPage key={user.id} user={user} role="teacher" onLogout={logout} />
              }
            />
          </Routes>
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
        beginSessionLogout();
        beginRealtimeLogout();
        void finishRealtimeLogout(0);
        clearSessionToken();
        skipReturnToRef.current = true;
        setSession(null);
        setExpired(false);
        setAuthNotice(
          reason === 'blocked'
            ? 'Đã khóa tài khoản đang dùng. Cần một quản trị khác mở lại tài khoản để đăng nhập.'
            : 'Đã đặt lại mật khẩu. Hãy đăng nhập bằng mật khẩu tạm vừa nhập.',
        );
        navigate('/dang-nhap', { replace: true, state: null });
      }}
    />
  );
}
