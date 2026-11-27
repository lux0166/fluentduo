import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  IconCalendar,
  IconChartBar,
  IconClipboardText,
  IconHome,
  IconMap2,
  IconMessageChatbot,
} from '@tabler/icons-react';
import { Link, NavLink, useLocation } from 'react-router';
import { Aurora } from '@/components/ui/aurora';
import { cn } from '@/lib/utils';
import { useMotion } from '@/motion';
import { AccountDropdown } from './account-dropdown';
import { NotificationBellLink } from './notification-bell-link';

const LEARNER_AURORA_STOPS = ['#ffedd5', '#fafaf9', '#fef3c7'] as const;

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
  brandCompact,
  children,
}: {
  name: string;
  userId?: string | undefined;
  unreadCount?: number | undefined;
  account: ReactNode;
  brandFull: ReactNode;
  brandCompact: ReactNode;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  const isDesktop = useIsDesktop();
  const { reduced } = useMotion();

  return (
    <div
      data-workspace-shell="learner"
      data-role="student"
      className="relative min-h-screen bg-background text-foreground"
    >
      <div
        className="learner-aurora-backdrop pointer-events-none absolute inset-x-0 top-16 z-0 h-[600px] opacity-85"
        aria-hidden="true"
      >
        <Aurora
          colorStops={LEARNER_AURORA_STOPS}
          amplitude={0.45}
          blend={0.55}
          height={0.4}
          speed={0.8}
          glow={0.65}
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

      <header
        className="shell-header shell-header-modern sticky top-0 z-30 border-b border-border/80 bg-card shadow-[0_1px_2px_rgb(28_25_23_/_0.03)]"
        data-role="student"
      >
        <div className="mx-auto flex h-16 w-full max-w-[1400px] items-center justify-between gap-2 px-3 sm:px-6">
          <Link
            className="brand-link inline-flex min-h-11 shrink-0 items-center rounded-lg focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            to="/student"
            aria-label="FluentDuo"
          >
            <span className="inline-flex md:hidden xl:inline-flex [&_img]:max-w-[144px]">
              {brandFull}
            </span>
            <span className="hidden md:inline-flex xl:hidden">{brandCompact}</span>
          </Link>

          {isDesktop && (
            <nav
              className="nav-dock flex items-center gap-0.5 rounded-full border border-border bg-muted p-1"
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
                    <Icon size={17} stroke={1.75} aria-hidden="true" />
                    <span>{title}</span>
                  </>
                );
                const baseClass =
                  'inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-2.5 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 xl:px-3.5 xl:text-sm';
                return grouped ? (
                  <Link
                    key={to}
                    to={to}
                    aria-current="page"
                    className={cn(
                      baseClass,
                      'bg-card text-primary shadow-xs ring-1 ring-border/70',
                    )}
                  >
                    {content}
                  </Link>
                ) : (
                  <NavLink
                    key={to}
                    to={to}
                    end={to === '/student'}
                    className={({ isActive }) =>
                      cn(
                        baseClass,
                        isActive
                          ? 'bg-card text-primary shadow-xs ring-1 ring-border/70'
                          : 'text-muted-foreground hover:bg-card/80 hover:text-foreground',
                      )
                    }
                  >
                    {content}
                  </NavLink>
                );
              })}
            </nav>
          )}

          <div className="shell-actions flex shrink-0 items-center gap-2">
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
        className="relative z-10 mx-auto w-full max-w-[1400px] px-3 pt-6 pb-28 sm:px-6 md:pt-8 md:pb-14 focus:outline-none"
        id="main"
        tabIndex={-1}
      >
        {children}
      </main>

      {!isDesktop && (
        <nav
          className="nav-dock fixed right-1.5 bottom-2 left-1.5 z-30 flex items-stretch gap-0.5 rounded-2xl border border-border bg-card p-1 shadow-lg"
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
              'flex min-h-12 min-w-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-1 text-[0.6875rem] font-semibold leading-tight text-center transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring';
            return grouped ? (
              <Link
                key={to}
                to={to}
                aria-current="page"
                className={cn(baseClass, 'bg-learner-accent-soft text-primary')}
              >
                <Icon size={18} stroke={1.75} aria-hidden="true" />
                <span>{shortTitle}</span>
              </Link>
            ) : (
              <NavLink
                key={to}
                to={to}
                end={to === '/student'}
                className={({ isActive }) =>
                  cn(
                    baseClass,
                    isActive
                      ? 'bg-learner-accent-soft text-primary'
                      : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                  )
                }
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
