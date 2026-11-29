import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  IconCalendar,
  IconChartBar,
  IconClipboardText,
  IconHome,
  IconMap2,
  IconMessageChatbot,
  IconMoon,
  IconSun,
} from '@tabler/icons-react';
import { Link, NavLink, useLocation } from 'react-router';
import { Aurora } from '@/components/ui/aurora';
import { applyLearnerThemeToDocument, useLearnerTheme } from '@/learner-theme';
import { cn } from '@/lib/utils';
import { useMotion } from '@/motion';
import { AccountDropdown } from './account-dropdown';
import { NotificationBellLink } from './notification-bell-link';

const LEARNER_AURORA_STOPS = ['#e0f5f2', '#f2f4f0', '#fef3c7'] as const;

const learnerNavigation = [
  ['/student', 'Hôm nay', IconHome],
  ['/student/lich-hoc', 'Lịch học', IconCalendar],
  ['/student/lo-trinh', 'Lộ trình', IconMap2],
  ['/student/bai-tap', 'Bài tập', IconClipboardText],
  ['/student/nang-luc', 'Năng lực', IconChartBar],
  ['/student/tu-luyen', 'Tự luyện AI', IconMessageChatbot],
] as const;

const DESKTOP_QUERY = '(min-width: 768px)';

function useIsDesktop() {
  const [desktop, setDesktop] = useState(() =>
    typeof window === 'undefined' ? true : window.matchMedia(DESKTOP_QUERY).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(DESKTOP_QUERY);
    const sync = () => setDesktop(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  return desktop;
}

export function LearnerShell({
  name,
  userId,
  unreadCount,
  account,
  brandFull,
  brandFullDark,
  brandCompact,
  children,
}: {
  name: string;
  userId?: string | undefined;
  unreadCount?: number | undefined;
  account: ReactNode;
  brandFull: ReactNode;
  brandFullDark?: ReactNode | undefined;
  brandCompact: ReactNode;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  const isDesktop = useIsDesktop();
  const { reduced } = useMotion();
  const { theme, toggleTheme } = useLearnerTheme();

  useEffect(() => {
    applyLearnerThemeToDocument(theme);
    return () => applyLearnerThemeToDocument(null);
  }, [theme]);

  const activeWordmark = theme === 'dark' && brandFullDark ? brandFullDark : brandFull;
  const themeLabel = theme === 'dark' ? 'Chuyển chế độ Sáng' : 'Chuyển chế độ Tối';
  const themeTip = theme === 'dark' ? 'Chế độ Sáng' : 'Chế độ Tối';
  const ThemeIcon = theme === 'dark' ? IconSun : IconMoon;

  return (
    <div
      data-workspace-shell="learner"
      data-role="student"
      data-learner-theme={theme}
      className="relative min-h-screen bg-background text-foreground"
    >
      <div
        className="learner-aurora-backdrop pointer-events-none absolute inset-x-0 top-16 z-0 h-[600px] opacity-80"
        aria-hidden="true"
      >
        <Aurora
          colorStops={LEARNER_AURORA_STOPS}
          amplitude={0.45}
          blend={0.55}
          height={0.4}
          speed={0.8}
          glow={0.55}
          brightness={1.02}
          paused={reduced}
        />
      </div>

      <a
        className="skip-link fixed top-3 left-3 z-50 -translate-y-40 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground shadow-md focus:translate-y-0"
        href="#main"
      >
        Đến nội dung chính
      </a>

      <div className="relative z-10 mx-auto max-w-[1440px] md:grid md:grid-cols-[60px_minmax(0,1fr)] md:items-start md:gap-3 md:px-3 md:py-3">
        {isDesktop && (
          <aside
            className="learner-fleet-rail sticky top-3 flex h-[calc(100dvh-24px)] flex-col items-center justify-between gap-2 py-0.5"
            aria-label="Thanh điều hướng nổi"
          >
            <div className="learner-rail-capsule">
              <Link
                to="/student"
                data-tip="Trang chủ FluentDuo"
                aria-label="FluentDuo"
                className="learner-rail-btn inline-flex size-11 min-h-11 min-w-11 items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                {brandCompact}
              </Link>
            </div>

            <nav
              className="nav-dock learner-rail-capsule"
              data-role="student"
              aria-label="Điều hướng chính"
            >
              {learnerNavigation.map(([to, title, Icon]) => {
                const grouped =
                  to === '/student/lo-trinh' &&
                  ['/student/bang-hoc', '/student/tien-bo', '/student/lich-su-hoc'].includes(
                    pathname,
                  );
                const content = (
                  <>
                    <Icon size={19} stroke={1.75} aria-hidden="true" />
                    <span className="sr-only">{title}</span>
                  </>
                );
                const baseClass =
                  'learner-rail-btn inline-flex size-11 min-h-11 min-w-11 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';
                const activeClass =
                  'bg-learner-accent-soft text-[color:var(--learner-accent-ink)] shadow-xs';
                const idleClass = 'text-muted-foreground hover:bg-muted hover:text-foreground';
                return grouped ? (
                  <Link
                    key={to}
                    to={to}
                    data-tip={title}
                    aria-current="page"
                    className={cn(baseClass, activeClass)}
                  >
                    {content}
                  </Link>
                ) : (
                  <NavLink
                    key={to}
                    to={to}
                    end={to === '/student'}
                    data-tip={title}
                    className={({ isActive }) => cn(baseClass, isActive ? activeClass : idleClass)}
                  >
                    {content}
                  </NavLink>
                );
              })}
            </nav>

            <div className="learner-rail-capsule">
              <button
                type="button"
                data-testid="learner-theme-toggle"
                data-tip={themeTip}
                aria-label={themeLabel}
                onClick={toggleTheme}
                className="learner-rail-btn inline-flex size-11 min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <ThemeIcon size={19} stroke={1.75} aria-hidden="true" />
              </button>
            </div>
          </aside>
        )}

        <div className="flex min-w-0 flex-col md:gap-3">
          <header
            className="shell-header shell-header-modern sticky top-0 z-30 border-b border-border bg-card shadow-[0_1px_2px_rgb(20_21_20_/_0.04)] md:static md:border-b-0 md:bg-transparent md:shadow-none"
            data-role="student"
          >
            <div className="mx-auto flex h-16 w-full max-w-[1400px] items-center justify-between gap-1.5 px-3 sm:px-6 md:h-14 md:max-w-none md:px-1">
              <Link
                className="brand-link inline-flex min-h-11 shrink-0 items-center rounded-lg focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                to="/student"
                aria-label="FluentDuo"
              >
                <span className="inline-flex [&_img]:max-w-[116px] sm:[&_img]:max-w-[144px]">
                  {activeWordmark}
                </span>
              </Link>

              <div className="shell-actions flex shrink-0 items-center gap-1 sm:gap-2">
                {!isDesktop && (
                  <button
                    type="button"
                    data-testid="learner-theme-toggle"
                    aria-label={themeLabel}
                    onClick={toggleTheme}
                    className="inline-flex size-11 min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <ThemeIcon size={18} stroke={1.75} aria-hidden="true" />
                  </button>
                )}
                <NotificationBellLink
                  to="/student/thong-bao"
                  userId={userId}
                  unreadCount={unreadCount}
                />
                <AccountDropdown name={name} role="student" account={account} metaBreakpoint="xl" />
              </div>
            </div>
          </header>

          <main
            className="relative z-10 mx-auto w-full min-w-0 max-w-[1400px] px-3 pt-5 pb-28 sm:px-6 md:max-w-none md:rounded-[20px] md:border md:border-border md:bg-card md:p-5 md:shadow-[var(--fd-shadow-panel)] lg:p-6 focus:outline-none"
            id="main"
            tabIndex={-1}
          >
            {children}
          </main>
        </div>
      </div>

      {!isDesktop && (
        <nav
          className="nav-dock fixed right-1.5 bottom-2 left-1.5 z-30 flex items-stretch gap-0.5 rounded-full border border-border bg-card p-1 shadow-lg"
          style={{ bottom: 'max(8px, env(safe-area-inset-bottom))' }}
          data-role="student"
          aria-label="Điều hướng chính"
        >
          {learnerNavigation.map(([to, title, Icon]) => {
            const grouped =
              to === '/student/lo-trinh' &&
              ['/student/bang-hoc', '/student/tien-bo', '/student/lich-su-hoc'].includes(pathname);
            const shortTitle = title === 'Tự luyện AI' ? 'AI' : title;
            const baseClass =
              'flex min-h-12 min-w-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-0.5 py-1 text-[0.6875rem] font-semibold leading-tight text-center transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring';
            const activeClass = 'bg-learner-accent-soft text-[color:var(--learner-accent-ink)]';
            const idleClass = 'text-muted-foreground hover:bg-accent hover:text-foreground';
            return grouped ? (
              <Link key={to} to={to} aria-current="page" className={cn(baseClass, activeClass)}>
                <Icon size={18} stroke={1.75} aria-hidden="true" />
                <span>{shortTitle}</span>
              </Link>
            ) : (
              <NavLink
                key={to}
                to={to}
                end={to === '/student'}
                className={({ isActive }) => cn(baseClass, isActive ? activeClass : idleClass)}
              >
                <Icon size={18} stroke={1.75} aria-hidden="true" />
                <span>{shortTitle}</span>
              </NavLink>
            );
          })}
        </nav>
      )}
    </div>
  );
}
