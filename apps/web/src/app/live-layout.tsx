import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, Navigate, useLocation } from 'react-router';
import { Bell, Menu } from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertTitle } from '@/components/ui/alert';
import { ApiError, clearSessionState, errorText, getApi, mutateApi } from '@/lib/http/client';
import { parseUser } from '@/lib/auth/session-user';
import type { SessionUser } from '@/lib/auth/session-user';
import { SessionContext } from '@/lib/auth/session-context';
import { liveNavigation } from './live-navigation';
import { loginDestination, sessionHome } from './session-navigation';
import { LoginForm, PasswordChange } from './auth-forms';
import { UnsavedChangesProvider } from './unsaved-changes-provider';
import { useConfirmDiscard } from '@/lib/forms/unsaved-context';

export function LiveLayout() {
  return (
    <UnsavedChangesProvider>
      <SessionLayout />
    </UnsavedChangesProvider>
  );
}
function SessionLayout() {
  const confirmDiscard = useConfirmDiscard();
  const [user, setUser] = useState<SessionUser | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [menuOpen, setMenuOpen] = useState(false),
    [loggingOut, setLoggingOut] = useState(false),
    [loggedOut, setLoggedOut] = useState(false);
  const location = useLocation(),
    main = useRef<HTMLElement>(null),
    previousPath = useRef(location.pathname);
  async function refresh() {
    setUser(parseUser(await getApi('/auth/me')));
  }
  useEffect(() => {
    let active = true;
    void getApi('/auth/me')
      .then((input) => {
        if (active) setUser(parseUser(input));
      })
      .catch((reason) => {
        if (active && !(reason instanceof ApiError && reason.status === 401))
          setError(errorText(reason));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    const expired = () => {
      setLoggedOut(false);
      setUser(null);
      setError('Phiên đã hết hạn. Hãy đăng nhập lại.');
    };
    window.addEventListener('fluentduo:session-expired', expired);
    return () => window.removeEventListener('fluentduo:session-expired', expired);
  }, []);
  const nav = user ? liveNavigation(user) : [];
  const title =
    nav.find((item) => item.to === location.pathname)?.label ??
    (location.pathname.startsWith('/teach/') ? 'Học tập' : 'Việc học');
  useEffect(() => {
    document.title = `${user?.mustChangePassword ? 'Đổi mật khẩu' : location.pathname === '/login' || !user ? 'Đăng nhập' : title} · FluentDuo`;
    if (previousPath.current !== location.pathname) {
      (main.current?.querySelector<HTMLElement>('h1') ?? main.current)?.focus();
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    previousPath.current = location.pathname;
  }, [location.pathname, title, user]);
  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await mutateApi('DELETE', '/auth/sessions/current');
      clearSessionState();
      setLoggedOut(true);
      setUser(null);
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) {
        clearSessionState();
        setLoggedOut(true);
        setUser(null);
      } else setError(errorText(reason));
    } finally {
      setLoggingOut(false);
    }
  }
  const navigation = (
    <nav aria-label="Điều hướng chính" className="review-navigation">
      {nav.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end
          onClick={() => setMenuOpen(false)}
          className={({ isActive }) =>
            `review-nav-link ${isActive || (to === '/students' && location.pathname.startsWith('/teach/')) ? 'is-active' : ''}`
          }
        >
          <Icon aria-hidden="true" />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
  const home = user ? sessionHome(user) : '/learn';
  const isLogin = location.pathname === '/login';
  if (!loading && (!user || user.mustChangePassword) && !isLogin)
    return (
      <Navigate
        to={
          loggedOut
            ? '/login'
            : `/login?next=${encodeURIComponent(location.pathname + location.search + location.hash)}`
        }
        replace
      />
    );
  if (!loading && user && !user.mustChangePassword && isLogin)
    return (
      <Navigate
        to={loginDestination(user, new URLSearchParams(location.search).get('next'))}
        replace
      />
    );
  if (!user || user.mustChangePassword)
    return (
      <div className="min-h-screen bg-background">
        <header className="flex items-center justify-between gap-4 border-b bg-card px-6 py-5">
          <Link to="/">
            <img src="/brand/fluentduo-logo.svg" alt="FluentDuo" width="168" height="38" />
          </Link>
          <Link to="/" className="text-sm underline underline-offset-4">
            Trang chủ
          </Link>
        </header>
        <main ref={main} tabIndex={-1} className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-10">
          {error && (
            <Alert variant="destructive">
              <AlertTitle>{error}</AlertTitle>
              <Button variant="outline" onClick={() => window.location.reload()}>
                Tải lại
              </Button>
            </Alert>
          )}
          {loading ? (
            <div role="status" aria-label="Đang kiểm tra phiên đăng nhập">
              <Skeleton className="mx-auto h-64 w-full max-w-md" />
            </div>
          ) : user ? (
            <PasswordChange onChanged={setUser} />
          ) : (
            <LoginForm
              onLogin={(value) => {
                setError('');
                setLoggedOut(false);
                setUser(value);
              }}
            />
          )}
        </main>
      </div>
    );
  return (
    <SessionContext value={{ user, logout, refresh }}>
      <div className="review-app live-app" key={user.id}>
        <Link
          className="skip-link"
          to={{ pathname: location.pathname, search: location.search, hash: '#live-main' }}
          onClick={() => main.current?.focus()}
        >
          Đến nội dung chính
        </Link>
        <aside className="review-sidebar">
          <Link to={home} className="review-brand">
            <img src="/brand/fluentduo-logo.svg" alt="FluentDuo" width="168" height="38" />
          </Link>
          {navigation}
          <div className="sidebar-footer">
            <p className="text-sm font-medium">{user.name}</p>
            <Button
              variant="outline"
              onClick={() => {
                confirmDiscard(() => {
                  void logout();
                });
              }}
              disabled={loggingOut}
            >
              Đăng xuất
            </Button>
          </div>
        </aside>
        <div className="review-workspace">
          <header className="review-topbar">
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="mobile-menu-button"
                  aria-label="Mở điều hướng"
                >
                  <Menu />
                </Button>
              </SheetTrigger>
              <SheetContent side="left">
                <SheetHeader>
                  <SheetTitle>
                    <img src="/brand/fluentduo-logo.svg" alt="FluentDuo" width="152" height="35" />
                  </SheetTitle>
                  <SheetDescription className="sr-only">
                    Điều hướng tài khoản {user.name}
                  </SheetDescription>
                </SheetHeader>
                {navigation}
                <Button
                  variant="outline"
                  className="mx-4"
                  disabled={loggingOut}
                  onClick={() => {
                    confirmDiscard(() => {
                      void logout();
                    });
                  }}
                >
                  Đăng xuất
                </Button>
              </SheetContent>
            </Sheet>
            <Link to={home} className="mobile-brand">
              <img src="/brand/fluentduo-symbol.svg" alt="FluentDuo" width="30" height="30" />
            </Link>
            <span className="course-context">{title}</span>
            <div className="flex items-center gap-3">
              <Button asChild variant="ghost" size="icon">
                <Link to="/notifications" aria-label="Mở thông báo">
                  <Bell />
                </Link>
              </Button>
              <Button asChild variant="ghost" size="icon">
                <Link to="/profile" aria-label={`Hồ sơ ${user.name}`}>
                  <Avatar>
                    <AvatarFallback>
                      {user.name
                        .split(' ')
                        .map((part) => part[0])
                        .slice(-2)
                        .join('')}
                    </AvatarFallback>
                  </Avatar>
                </Link>
              </Button>
            </div>
          </header>
          <main id="live-main" tabIndex={-1} className="review-main" ref={main}>
            {error && (
              <Alert variant="destructive" className="mb-5">
                <AlertTitle>{error}</AlertTitle>
                <Button variant="outline" onClick={() => setError('')}>
                  Đóng
                </Button>
              </Alert>
            )}
            {location.pathname === '/learn' &&
            user.roles.includes('admin') &&
            !user.roles.some((role) => role === 'student' || role === 'teacher') ? (
              <Navigate to={home} replace />
            ) : location.pathname === '/learn' &&
              user.roles.includes('teacher') &&
              !location.search ? (
              <Navigate to="/students" replace />
            ) : (
              <Outlet />
            )}
          </main>
        </div>
      </div>
    </SessionContext>
  );
}
