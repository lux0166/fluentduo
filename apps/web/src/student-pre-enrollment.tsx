import { lazy, Suspense, useEffect } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { IconMoon, IconSun } from '@tabler/icons-react';
import { useAction, type User } from './api';
import { AccountDropdown } from './components/shell/account-dropdown';
import { Button } from './components/ui/button';
import { roles } from './copy';
import { applyLearnerThemeToDocument, useLearnerTheme } from './learner-theme';
import { cn } from './lib/utils';
import {
  studentPreEnrollmentCatalogPath,
  studentPreEnrollmentPath,
  studentPreEnrollmentRoadmapPath,
} from './student-enrollment-gate';
import { StudentStartPanel } from './trial-offer-cta';
import { Brand, Heading, LoadState, Notice } from './ui';

const StudentCatalogPage = lazy(() =>
  import('./student-catalog').then((module) => ({ default: module.StudentCatalogPage })),
);

const preEnrollmentNavItems = [
  [studentPreEnrollmentPath, 'Đề xuất'],
  [studentPreEnrollmentRoadmapPath, 'Lộ trình'],
  [studentPreEnrollmentCatalogPath, 'Khóa học & Học thử'],
] as const;

const accountItemClass =
  'flex min-h-11 items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring';

export function StudentPreEnrollmentPage({
  user,
  logout,
}: {
  user: User;
  logout: () => Promise<void>;
}) {
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const action = useAction();
  const { theme, toggleTheme } = useLearnerTheme();

  useEffect(() => {
    applyLearnerThemeToDocument(theme);
    return () => applyLearnerThemeToDocument(null);
  }, [theme]);

  useEffect(() => {
    document.title = 'Đề xuất lộ trình · FluentDuo';
    return () => {
      document.title = roles.student + ' · FluentDuo';
    };
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname]);

  const themeLabel = theme === 'dark' ? 'Chuyển chế độ Sáng' : 'Chuyển chế độ Tối';
  const themeTip = theme === 'dark' ? 'Chế độ Sáng' : 'Chế độ Tối';
  const ThemeIcon = theme === 'dark' ? IconSun : IconMoon;
  const passwordChanged =
    typeof state === 'object' &&
    state !== null &&
    'passwordChanged' in state &&
    (state as { passwordChanged?: unknown }).passwordChanged === true;

  const minimalAccount = (
    <>
      <Link
        className={accountItemClass}
        to="/doi-mat-khau"
        state={{ returnTo: pathname + search + hash }}
      >
        Đổi mật khẩu
      </Link>
      <Link className={accountItemClass} to="/">
        Giới thiệu FluentDuo
      </Link>
      {user.roles.length > 1 &&
        user.roles
          .filter((value) => value !== 'student')
          .map((value) => (
            <button
              key={value}
              type="button"
              data-close-menu="true"
              className={cn(accountItemClass, 'w-full text-left')}
              onClick={() => navigate('/' + value)}
            >
              Chuyển sang {roles[value].toLowerCase()}
            </button>
          ))}
      {action.error && <Notice error>{action.error}</Notice>}
      <button
        type="button"
        className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-status-danger-fg transition-colors hover:bg-status-danger-bg focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        onClick={() => void action.run(logout)}
        disabled={action.busy}
      >
        Đăng xuất
      </button>
    </>
  );

  return (
    <div
      data-workspace-shell="pre-enrollment"
      data-role="student"
      data-learner-theme={theme}
      data-testid="student-pre-enrollment-shell"
      className="min-h-screen bg-background text-foreground"
    >
      <a
        className="skip-link fixed top-3 left-3 z-50 -translate-y-40 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground shadow-md focus:translate-y-0"
        href="#main"
      >
        Đến nội dung chính
      </a>

      <header
        data-testid="pre-enrollment-header"
        className="sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur-sm"
      >
        <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2 sm:px-6 md:flex-nowrap">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              to={studentPreEnrollmentPath}
              aria-label="FluentDuo"
              className="brand-link inline-flex min-h-11 shrink-0 items-center rounded-lg px-1 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <span className="inline-flex [&_img]:max-w-[104px] sm:[&_img]:max-w-[132px]">
                <Brand dark={theme === 'dark'} />
              </span>
            </Link>
            <span className="hidden h-5 w-px bg-border md:inline-block" aria-hidden="true" />
          </div>

          <nav
            aria-label="Mục đề xuất trước khi học"
            data-testid="pre-enrollment-nav"
            className="order-3 flex w-full flex-wrap items-center gap-1 border-t border-border/70 pt-1.5 md:order-2 md:w-auto md:flex-1 md:border-t-0 md:pt-0"
          >
            {preEnrollmentNavItems.map(([to, label]) => (
              <NavLink
                key={to}
                to={to}
                end={to === studentPreEnrollmentPath}
                className={({ isActive }) =>
                  cn(
                    'inline-flex min-h-11 items-center rounded-full px-3 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring sm:px-3.5 sm:text-[0.8125rem]',
                    isActive
                      ? 'bg-learner-accent-soft font-semibold text-[color:var(--learner-accent-ink)]'
                      : 'font-medium text-muted-foreground hover:bg-muted hover:text-foreground',
                  )
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>

          <div className="order-2 flex shrink-0 items-center gap-1 md:order-3">
            <button
              type="button"
              data-testid="learner-theme-toggle"
              aria-label={themeLabel}
              title={themeTip}
              onClick={toggleTheme}
              className="inline-flex size-11 min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <ThemeIcon size={19} stroke={1.75} aria-hidden="true" />
            </button>
            <AccountDropdown
              compact
              name={user.display_name}
              role="student"
              workspaceShell="pre-enrollment"
              account={minimalAccount}
            />
          </div>
        </div>
      </header>

      <main
        id="main"
        tabIndex={-1}
        className="mx-auto w-full min-w-0 max-w-[1280px] px-3 py-5 sm:px-6 sm:py-6 focus:outline-none"
      >
        {passwordChanged && <Notice>Đã đổi mật khẩu.</Notice>}
        <Suspense fallback={<LoadState />}>
          <Routes>
            <Route
              path={studentPreEnrollmentPath}
              element={
                <StudentStartPanel
                  mode="bento"
                  userId={user.id}
                  catalogPath={studentPreEnrollmentCatalogPath}
                  roadmapPath={studentPreEnrollmentRoadmapPath}
                />
              }
            />
            <Route
              path={studentPreEnrollmentRoadmapPath}
              element={
                <div className="flex flex-col gap-4">
                  <Heading
                    title="Lộ trình đề xuất"
                    description="Xem chi tiết các chặng học đề xuất theo kết quả đánh giá đầu vào."
                    aside={
                      <Button variant="outline" size="xs" className="font-medium" asChild>
                        <Link to={studentPreEnrollmentPath}>Về trang đề xuất</Link>
                      </Button>
                    }
                  />
                  <StudentStartPanel
                    mode="roadmap"
                    userId={user.id}
                    catalogPath={studentPreEnrollmentCatalogPath}
                    roadmapPath={studentPreEnrollmentRoadmapPath}
                  />
                </div>
              }
            />
            <Route
              path={studentPreEnrollmentCatalogPath}
              element={
                <StudentCatalogPage
                  userId={user.id}
                  backTo={studentPreEnrollmentPath}
                  backLabel="Về đề xuất lộ trình"
                />
              }
            />
            <Route path="*" element={<Navigate to={studentPreEnrollmentPath} replace />} />
          </Routes>
        </Suspense>
      </main>
    </div>
  );
}
