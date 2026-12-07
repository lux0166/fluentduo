import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  IconBook2,
  IconCalendar,
  IconClipboardText,
  IconHome,
  IconLifebuoy,
  IconMap2,
  IconMessageChatbot,
  IconMessageCircle,
  IconMoon,
  IconSearch,
  IconSun,
  IconWallet,
  IconX,
} from '@tabler/icons-react';
import { Link, NavLink, useLocation, useSearchParams } from 'react-router';
import { request, useLoad, type Output } from '@/api';
import { Aurora } from '@/components/ui/aurora';
import { Button } from '@/components/ui/button';
import { applyLearnerThemeToDocument, useLearnerTheme } from '@/learner-theme';
import { cn } from '@/lib/utils';
import { useMotion } from '@/motion';
import { AccountDropdown } from './account-dropdown';
import { LearnerCommandPalette } from './learner-command-palette';
import { shouldIgnoreGlobalShortcut } from './learner-command-utils';
import { LearnerGuidedTour } from './learner-guided-tour';
import {
  LearnerAsideProvider,
  LearnerDefaultCoachPanel,
  useLearnerAside,
} from './learner-fleet-aside';
import { NotificationBellLink } from './notification-bell-link';

const LEARNER_AURORA_STOPS = ['#e0f5f2', '#f2f4f0', '#fef3c7'] as const;

const learnerDesktopNavigation = [
  ['/student', 'Hôm nay', IconHome],
  ['/student/lich-hoc', 'Lịch học 1-1', IconCalendar],
  ['/student/lo-trinh', 'Lộ trình', IconMap2],
  ['/student/bai-tap', 'Bài tập', IconClipboardText],
  ['/student/khoa-hoc', 'Khóa học & Học thử', IconBook2],
  ['/student/hoc-phi', 'Học phí', IconWallet],
] as const;

const learnerMobileNavigation = [
  ['/student', 'Hôm nay', IconHome],
  ['/student/lich-hoc', 'Lịch học', IconCalendar],
  ['/student/lo-trinh', 'Lộ trình', IconMap2],
  ['/student/khoa-hoc', 'Khóa học', IconBook2],
  ['/student/hoc-phi', 'Học phí', IconWallet],
] as const;

const learnerPreEnrollmentDesktopNavigation = [
  ['/student', 'Bắt đầu', IconHome],
  ['/student/lo-trinh', 'Lộ trình đề xuất', IconMap2],
  ['/student/khoa-hoc', 'Khóa học & Học thử', IconBook2],
] as const;

const learnerPreEnrollmentMobileNavigation = [
  ['/student', 'Bắt đầu', IconHome],
  ['/student/lo-trinh', 'Lộ trình đề xuất', IconMap2],
  ['/student/khoa-hoc', 'Khóa học & Học thử', IconBook2],
] as const;

const PRE_ENROLLMENT_QUICK_DESTINATIONS = [
  { label: 'Bắt đầu & Học thử 1-1 miễn phí', tag: 'Bắt đầu', to: '/student' },
  { label: 'Lộ trình đề xuất theo chặng', tag: 'Lộ trình', to: '/student/lo-trinh' },
  { label: 'Khóa học & Học thử 0 ₫', tag: 'Khóa học', to: '/student/khoa-hoc' },
  { label: 'Hỗ trợ & Yêu cầu', tag: 'Hỗ trợ', to: '/student/ho-tro' },
  { label: 'Thông tin học viên', tag: 'Hồ sơ', to: '/student/ho-so' },
] as const;

const QUICK_DESTINATIONS = [
  { label: 'Tổng quan hôm nay', tag: 'Hôm nay', to: '/student' },
  { label: 'Lịch học 1-1 & Học bù', tag: 'Lịch học', to: '/student/lich-hoc' },
  { label: 'Lộ trình & Giáo trình', tag: 'Lộ trình', to: '/student/lo-trinh' },
  { label: 'Bài tập củng cố', tag: 'Bài tập', to: '/student/bai-tap' },
  { label: 'Lịch sử buổi học', tag: 'Nhật ký', to: '/student/lich-su-hoc' },
  { label: 'Khóa học & Học thử', tag: 'Khóa học', to: '/student/khoa-hoc' },
  { label: 'Học phí & Thanh toán', tag: 'Học phí', to: '/student/hoc-phi' },
  { label: 'Tin nhắn 1-1 với giáo viên', tag: 'Tin nhắn', to: '/student/tin-nhan' },
] as const;

const DESKTOP_QUERY = '(min-width: 768px)';
const AI_OPEN_STORAGE_KEY = 'fluentduo:learner-ai-open';

function readStoredAiOpen(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(AI_OPEN_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeStoredAiOpen(open: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AI_OPEN_STORAGE_KEY, open ? '1' : '0');
    }
  } catch {
    // Ignore storage failures in private browsing or restricted contexts.
  }
}

function useMediaMatch(query: string) {
  const [matches, setMatches] = useState(() =>
    typeof window === 'undefined' ? true : window.matchMedia(query).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(query);
    const sync = () => setMatches(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, [query]);
  return matches;
}

interface FolderTabItem {
  label: string;
  to: string;
  active: boolean;
}

function appendEnrollmentQuery(target: string, enrollmentId: string | null): string {
  if (!enrollmentId) return target;
  return target + (target.includes('?') ? '&' : '?') + 'ho-so=' + encodeURIComponent(enrollmentId);
}

function buildPreEnrollmentFolderTabs(pathname: string): FolderTabItem[] {
  return [
    { label: 'Tổng quan', to: '/student', active: pathname === '/student' },
    {
      label: 'Lộ trình đề xuất',
      to: '/student/lo-trinh',
      active: pathname.startsWith('/student/lo-trinh'),
    },
    {
      label: 'Khóa học & Học thử',
      to: '/student/khoa-hoc',
      active: pathname.startsWith('/student/khoa-hoc'),
    },
  ];
}

function buildFolderTabs(pathname: string, searchParams: URLSearchParams): FolderTabItem[] {
  const enrollmentId = searchParams.get('ho-so');
  const link = (path: string) => appendEnrollmentQuery(path, enrollmentId);

  if (pathname.startsWith('/student/de-thi')) {
    const activeExamTab = searchParams.get('tab') ?? 'assigned';
    return [
      {
        label: 'Tạo đề thi',
        to: link('/student/de-thi/tao-de'),
        active: pathname === '/student/de-thi/tao-de',
      },
      {
        label: 'Giảng viên giao',
        to: link('/student/de-thi?tab=assigned'),
        active: pathname === '/student/de-thi' && activeExamTab === 'assigned',
      },
      {
        label: 'AI ra đề',
        to: link('/student/de-thi?tab=ai'),
        active: pathname === '/student/de-thi' && activeExamTab === 'ai',
      },
      {
        label: 'Kho luyện đề',
        to: link('/student/de-thi?tab=bank'),
        active: pathname === '/student/de-thi' && activeExamTab === 'bank',
      },
      {
        label: 'Lịch sử điểm',
        to: link('/student/de-thi?tab=history'),
        active: pathname === '/student/de-thi' && activeExamTab === 'history',
      },
    ];
  }

  if (pathname.startsWith('/student/tu-luyen')) {
    const rawSkill = searchParams.get('ky-nang');
    const skill =
      rawSkill === 'writing' || rawSkill === 'listening' || rawSkill === 'speaking'
        ? rawSkill
        : 'reading';
    const base = '/student/tu-luyen';
    return [
      { label: 'Nghe', to: link(`${base}?ky-nang=listening`), active: skill === 'listening' },
      { label: 'Nói', to: link(`${base}?ky-nang=speaking`), active: skill === 'speaking' },
      { label: 'Đọc', to: link(`${base}?ky-nang=reading`), active: skill === 'reading' },
      { label: 'Viết', to: link(`${base}?ky-nang=writing`), active: skill === 'writing' },
    ];
  }

  if (pathname.startsWith('/student/on-tap')) {
    return [
      { label: 'Ôn tập FSRS', to: link('/student/on-tap'), active: pathname === '/student/on-tap' },
      {
        label: 'Bảng học',
        to: link('/student/bang-hoc'),
        active: pathname === '/student/bang-hoc',
      },
      { label: 'Tiến bộ', to: link('/student/tien-bo'), active: pathname === '/student/tien-bo' },
      {
        label: 'Lịch sử',
        to: link('/student/lich-su-hoc'),
        active: pathname === '/student/lich-su-hoc',
      },
    ];
  }

  if (
    pathname.startsWith('/student/nang-luc') ||
    pathname.startsWith('/student/tien-bo') ||
    pathname.startsWith('/student/lich-su-hoc')
  ) {
    return [
      {
        label: 'Năng lực',
        to: link('/student/nang-luc'),
        active: pathname === '/student/nang-luc',
      },
      { label: 'Tiến bộ', to: link('/student/tien-bo'), active: pathname === '/student/tien-bo' },
      {
        label: 'Lịch sử',
        to: link('/student/lich-su-hoc'),
        active: pathname === '/student/lich-su-hoc',
      },
      {
        label: 'Bảng học',
        to: link('/student/bang-hoc'),
        active: pathname === '/student/bang-hoc',
      },
    ];
  }

  if (
    pathname.startsWith('/student/lich-hoc') ||
    pathname.startsWith('/student/hoc-phi') ||
    pathname.startsWith('/student/khoa-hoc')
  ) {
    return [
      {
        label: 'Lịch học',
        to: link('/student/lich-hoc'),
        active: pathname.startsWith('/student/lich-hoc'),
      },
      {
        label: 'Học phí',
        to: link('/student/hoc-phi'),
        active: pathname.startsWith('/student/hoc-phi'),
      },
      {
        label: 'Khóa học',
        to: '/student/khoa-hoc',
        active: pathname.startsWith('/student/khoa-hoc'),
      },
      {
        label: 'Bảng học',
        to: link('/student/bang-hoc'),
        active: pathname === '/student/bang-hoc',
      },
    ];
  }

  if (
    pathname.startsWith('/student/ho-so') ||
    pathname.startsWith('/student/thong-bao') ||
    pathname.startsWith('/student/tin-nhan') ||
    pathname.startsWith('/student/ho-tro')
  ) {
    return [
      { label: 'Tổng quan', to: link('/student'), active: pathname === '/student' },
      {
        label: 'Tin nhắn',
        to: '/student/tin-nhan',
        active: pathname.startsWith('/student/tin-nhan'),
      },
      {
        label: 'Hỗ trợ',
        to: '/student/ho-tro',
        active: pathname.startsWith('/student/ho-tro'),
      },
      {
        label: 'Thông báo',
        to: '/student/thong-bao',
        active: pathname.startsWith('/student/thong-bao'),
      },
      { label: 'Hồ sơ', to: '/student/ho-so', active: pathname.startsWith('/student/ho-so') },
    ];
  }

  return [
    { label: 'Tổng quan', to: link('/student'), active: pathname === '/student' },
    { label: 'Lộ trình', to: link('/student/lo-trinh'), active: pathname === '/student/lo-trinh' },
    { label: 'Bảng học', to: link('/student/bang-hoc'), active: pathname === '/student/bang-hoc' },
    {
      label: 'Bài tập',
      to: link('/student/bai-tap'),
      active: pathname.startsWith('/student/bai-tap'),
    },
  ];
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'HV';
  if (parts.length === 1) return (parts[0]?.slice(0, 2) ?? 'HV').toUpperCase();
  const a = parts[parts.length - 2]?.charAt(0) ?? '';
  const b = parts[parts.length - 1]?.charAt(0) ?? '';
  return (a + b).toUpperCase() || 'HV';
}

function LearnerShellInner({
  name,
  userId,
  unreadCount,
  account,
  brandFull,
  brandFullDark,
  brandCompact,
  tourOpen,
  onOpenTour,
  onCloseTour,
  isAiVisible,
  onSetAiVisible,
  onToggleAi,
  children,
}: {
  name: string;
  userId?: string | undefined;
  unreadCount?: number | undefined;
  account: ReactNode;
  brandFull: ReactNode;
  brandFullDark?: ReactNode | undefined;
  brandCompact: ReactNode;
  tourOpen: boolean;
  onOpenTour: () => void;
  onCloseTour: () => void;
  isAiVisible: boolean;
  onSetAiVisible: (open: boolean) => void;
  onToggleAi: () => void;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const isDesktop = useMediaMatch(DESKTOP_QUERY);
  const { reduced } = useMotion();
  const { theme, toggleTheme } = useLearnerTheme();
  const asideCtx = useLearnerAside();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [enrollmentRefreshTick, setEnrollmentRefreshTick] = useState(0);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const onEnrollmentsChanged = () => setEnrollmentRefreshTick((tick) => tick + 1);
    window.addEventListener('fluentduo:enrollments-changed', onEnrollmentsChanged);
    return () => window.removeEventListener('fluentduo:enrollments-changed', onEnrollmentsChanged);
  }, []);

  const enrollmentsLoad = useLoad(
    'learner-shell-enrollments:' + (userId ?? 'anon') + ':' + enrollmentRefreshTick,
    async (signal) => {
      try {
        const res = await request<Output<'/api/v1/enrollments'>>('/enrollments?limit=1', {
          signal,
        });
        return Array.isArray(res?.items) ? res.items.length : null;
      } catch {
        return null;
      }
    },
    { retainOnReload: true },
  );

  useEffect(() => {
    applyLearnerThemeToDocument(theme);
    return () => applyLearnerThemeToDocument(null);
  }, [theme]);

  useEffect(() => {
    setSearchOpen(false);
    mainRef.current?.scrollTo({ top: 0 });
  }, [pathname]);

  useEffect(() => {
    if (!isAiVisible) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (searchOpen || tourOpen) return;
      if (document.querySelector('[role="dialog"], [role="menu"], .account-menu')) return;
      onSetAiVisible(false);
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isAiVisible, searchOpen, tourOpen, onSetAiVisible]);

  useEffect(() => {
    if (searchParams.get('huong-dan') === '1') {
      onOpenTour();
    }
  }, [searchParams, onOpenTour]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.key.toLowerCase() !== 'k') return;
      if (shouldIgnoreGlobalShortcut(event.target)) return;
      event.preventDefault();
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      lastTriggerRef.current = searchButtonRef.current ?? active;
      setSearchOpen((prev) => !prev);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const activeWordmark = theme === 'dark' && brandFullDark ? brandFullDark : brandFull;
  const themeLabel = theme === 'dark' ? 'Chuyển chế độ Sáng' : 'Chuyển chế độ Tối';
  const themeTip = theme === 'dark' ? 'Chế độ Sáng' : 'Chế độ Tối';
  const ThemeIcon = theme === 'dark' ? IconSun : IconMoon;
  const enrollmentId = searchParams.get('ho-so');
  const enrollmentCount =
    enrollmentsLoad.result.state === 'ready' ? enrollmentsLoad.result.data : null;
  const isPreEnrollment = enrollmentCount === 0 && !enrollmentId;
  const activeDesktopNavigation = isPreEnrollment
    ? learnerPreEnrollmentDesktopNavigation
    : learnerDesktopNavigation;
  const activeMobileNavigation = isPreEnrollment
    ? learnerPreEnrollmentMobileNavigation
    : learnerMobileNavigation;
  const activeQuickDestinations = isPreEnrollment
    ? PRE_ENROLLMENT_QUICK_DESTINATIONS
    : QUICK_DESTINATIONS;
  const folderTabs = isPreEnrollment
    ? buildPreEnrollmentFolderTabs(pathname)
    : buildFolderTabs(pathname, searchParams);
  const setAsideHost = asideCtx?.setAsideHost;
  const hasCustomAside = asideCtx?.hasCustomAside ?? false;

  return (
    <div
      data-workspace-shell="learner"
      data-role="student"
      data-learner-theme={theme}
      className="relative min-h-screen bg-background text-foreground md:h-dvh md:overflow-hidden"
    >
      <div
        className="learner-aurora-backdrop pointer-events-none absolute inset-x-0 top-16 z-0 h-[480px] opacity-30"
        aria-hidden="true"
      >
        <Aurora
          colorStops={LEARNER_AURORA_STOPS}
          amplitude={0.25}
          blend={0.45}
          height={0.35}
          speed={0.45}
          glow={0.2}
          brightness={1.0}
          paused={reduced}
        />
      </div>

      <a
        className="skip-link fixed top-3 left-3 z-50 -translate-y-40 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground shadow-md focus:translate-y-0"
        href="#main"
      >
        Đến nội dung chính
      </a>

      <div className="relative z-10 mx-auto max-w-[1440px] md:grid md:h-full md:grid-cols-[60px_minmax(0,1fr)] md:items-stretch md:gap-3 md:px-3 md:py-3">
        {isDesktop && (
          <aside
            className="learner-fleet-rail relative z-20 flex h-full flex-col items-center justify-between gap-2 py-0.5"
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

              <button
                ref={searchButtonRef}
                type="button"
                data-testid="learner-quick-search"
                data-tip="Tìm nhanh bài học (Ctrl+K)"
                aria-label="Tìm nhanh bài học"
                aria-haspopup="dialog"
                aria-expanded={searchOpen}
                onClick={() => {
                  lastTriggerRef.current = searchButtonRef.current;
                  setSearchOpen(true);
                }}
                className="learner-rail-btn inline-flex size-11 min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <IconSearch size={19} stroke={1.75} aria-hidden="true" />
              </button>
            </div>

            <nav
              className="nav-dock learner-rail-capsule"
              data-role="student"
              aria-label="Điều hướng chính"
            >
              {activeDesktopNavigation.map(([to, title, Icon]) => {
                const grouped =
                  to === '/student/lo-trinh' &&
                  (pathname.startsWith('/student/tu-luyen') ||
                    pathname.startsWith('/student/on-tap') ||
                    pathname.startsWith('/student/nang-luc') ||
                    pathname.startsWith('/student/de-thi') ||
                    ['/student/bang-hoc', '/student/tien-bo', '/student/lich-su-hoc'].includes(
                      pathname,
                    ));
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
                    to={appendEnrollmentQuery(to, enrollmentId)}
                    data-tip={title}
                    aria-label={title}
                    aria-current="page"
                    className={cn(baseClass, activeClass)}
                  >
                    {content}
                  </Link>
                ) : (
                  <NavLink
                    key={to}
                    to={appendEnrollmentQuery(to, enrollmentId)}
                    end={to === '/student'}
                    data-tip={title}
                    aria-label={title}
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
              <Link
                to="/student/ho-so"
                data-tip={name}
                aria-label={'Hồ sơ ' + name}
                className="learner-rail-btn inline-flex size-11 min-h-11 min-w-11 items-center justify-center rounded-full border border-learner-highlight-border bg-learner-highlight text-xs font-semibold text-learner-highlight-foreground shadow-xs transition-colors duration-150 hover:opacity-90 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                {getInitials(name)}
              </Link>
            </div>
          </aside>
        )}

        <div className="flex min-h-0 min-w-0 flex-col">
          {isDesktop ? (
            <div className="learner-tabs-row shrink-0">
              <nav className="learner-folder-tabs" aria-label="Thẻ phân khu">
                {folderTabs.map((tab) => (
                  <Link
                    key={tab.to + tab.label}
                    to={tab.to}
                    aria-current={tab.active ? 'page' : undefined}
                    className="learner-folder-tab"
                  >
                    {tab.label}
                  </Link>
                ))}
              </nav>

              <header
                className="shell-header shell-header-modern flex shrink-0 items-center gap-1.5 pb-1"
                data-role="student"
              >
                <Link
                  className="brand-link inline-flex min-h-11 shrink-0 items-center rounded-lg px-1 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  to="/student"
                  aria-label="FluentDuo"
                >
                  <span className="inline-flex [&_img]:max-w-[104px] lg:[&_img]:max-w-[132px]">
                    {activeWordmark}
                  </span>
                </Link>
                <div className="shell-actions flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    data-testid="learner-ai-toggle"
                    data-tip={isAiVisible ? 'Ẩn Alex · Gia sư AI' : 'Mở Alex · Gia sư AI'}
                    aria-label={isAiVisible ? 'Ẩn Alex · Gia sư AI' : 'Mở Alex · Gia sư AI'}
                    aria-pressed={isAiVisible}
                    aria-expanded={isAiVisible}
                    onClick={onToggleAi}
                    className={cn(
                      'inline-flex size-11 min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                      isAiVisible
                        ? 'bg-learner-accent-soft text-[color:var(--learner-accent-ink)]'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <IconMessageChatbot size={19} stroke={1.75} aria-hidden="true" />
                  </button>
                  <Link
                    to="/student/tin-nhan"
                    data-tip="Tin nhắn 1-1"
                    aria-label="Tin nhắn 1-1"
                    className={cn(
                      'inline-flex size-11 min-h-11 min-w-11 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                      pathname.startsWith('/student/tin-nhan')
                        ? 'bg-learner-accent-soft text-[color:var(--learner-accent-ink)]'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <IconMessageCircle size={19} stroke={1.75} aria-hidden="true" />
                  </Link>
                  <Link
                    to="/student/ho-tro"
                    data-tip="Hỗ trợ & Yêu cầu"
                    aria-label="Hỗ trợ & Yêu cầu"
                    className={cn(
                      'inline-flex size-11 min-h-11 min-w-11 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                      pathname.startsWith('/student/ho-tro')
                        ? 'bg-learner-accent-soft text-[color:var(--learner-accent-ink)]'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <IconLifebuoy size={19} stroke={1.75} aria-hidden="true" />
                  </Link>
                  <NotificationBellLink
                    to="/student/thong-bao"
                    userId={userId}
                    unreadCount={unreadCount}
                  />
                  <AccountDropdown
                    compact
                    name={name}
                    role="student"
                    account={account}
                    metaBreakpoint="xl"
                  />
                </div>
              </header>
            </div>
          ) : (
            <header
              className="shell-header shell-header-modern sticky top-0 z-30 border-b border-border bg-card shadow-[0_1px_2px_rgb(20_21_20_/_0.04)]"
              data-role="student"
            >
              <div className="mx-auto flex h-16 w-full max-w-[1400px] items-center justify-between gap-1 px-2.5 sm:gap-1.5 sm:px-6">
                <Link
                  className="brand-link inline-flex min-h-11 min-w-0 shrink items-center rounded-lg focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  to="/student"
                  aria-label="FluentDuo"
                >
                  <span className="inline-flex [&_img]:max-w-[84px] min-[380px]:[&_img]:max-w-[116px] sm:[&_img]:max-w-[144px]">
                    {activeWordmark}
                  </span>
                </Link>

                <div className="shell-actions flex shrink-0 items-center gap-0.5 sm:gap-2">
                  <button
                    ref={!isDesktop ? searchButtonRef : undefined}
                    type="button"
                    data-testid="learner-quick-search"
                    aria-label="Tìm nhanh bài học"
                    aria-haspopup="dialog"
                    aria-expanded={searchOpen}
                    onClick={() => {
                      lastTriggerRef.current = searchButtonRef.current;
                      setSearchOpen(true);
                    }}
                    className="inline-flex size-11 min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <IconSearch size={18} stroke={1.75} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-testid="learner-theme-toggle"
                    aria-label={themeLabel}
                    onClick={toggleTheme}
                    className="inline-flex size-11 min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <ThemeIcon size={18} stroke={1.75} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-testid="learner-ai-toggle"
                    aria-label={isAiVisible ? 'Ẩn Alex · Gia sư AI' : 'Mở Alex · Gia sư AI'}
                    aria-pressed={isAiVisible}
                    aria-expanded={isAiVisible}
                    onClick={onToggleAi}
                    className={cn(
                      'inline-flex size-11 min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                      isAiVisible
                        ? 'bg-learner-accent-soft text-[color:var(--learner-accent-ink)]'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <IconMessageChatbot size={18} stroke={1.75} aria-hidden="true" />
                  </button>
                  <NotificationBellLink
                    to="/student/thong-bao"
                    userId={userId}
                    unreadCount={unreadCount}
                  />
                  <AccountDropdown
                    name={name}
                    role="student"
                    account={account}
                    metaBreakpoint="xl"
                  />
                </div>
              </div>
            </header>
          )}

          <main
            ref={mainRef}
            className="learner-fleet-main-panel relative z-10 mx-auto w-full min-w-0 max-w-[1400px] px-3 pt-5 pb-28 sm:px-6 md:min-h-0 md:flex-1 md:max-w-none md:overflow-y-auto md:overscroll-contain md:scroll-pb-20 md:px-5 md:pt-3 md:pb-20 lg:px-6 lg:pt-3.5 lg:pb-20 focus:outline-none"
            id="main"
            tabIndex={-1}
          >
            {children}
          </main>
        </div>
      </div>

      {isAiVisible && (
        <div
          role="region"
          aria-label="Alex · Gia sư AI"
          data-testid="learner-ai-popup"
          className="learner-fleet-aside-panel fixed right-4 bottom-36 z-40 flex h-[min(520px,calc(100dvh-13rem))] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden md:right-5 md:bottom-20 md:h-[min(560px,calc(100dvh-10rem))]"
        >
          <div
            ref={setAsideHost}
            className={cn('min-h-0 flex-1 flex-col', hasCustomAside ? 'flex' : 'hidden')}
          />
          {!hasCustomAside && <LearnerDefaultCoachPanel />}
        </div>
      )}

      {isAiVisible ? (
        <Button
          type="button"
          variant="outline"
          size="icon"
          data-testid="learner-ai-fab"
          aria-label="Ẩn Alex · Gia sư AI"
          aria-expanded={true}
          title="Ẩn Alex · Gia sư AI"
          onClick={onToggleAi}
          className="fixed right-4 bottom-20 z-40 size-11 min-h-11 min-w-11 rounded-full bg-card shadow-md md:right-5 md:bottom-5"
        >
          <IconX aria-hidden="true" />
        </Button>
      ) : (
        <Button
          type="button"
          variant="default"
          data-testid="learner-ai-fab"
          aria-label="Mở Alex · Gia sư AI"
          aria-expanded={false}
          title="Mở Alex · Gia sư AI"
          onClick={onToggleAi}
          className="fixed right-4 bottom-20 z-40 min-h-11 rounded-full px-4 text-xs font-semibold shadow-md md:right-5 md:bottom-5"
        >
          <IconMessageChatbot data-icon="inline-start" aria-hidden="true" />
          <span>Alex · Gia sư AI</span>
        </Button>
      )}

      {!isDesktop && (
        <nav
          className="nav-dock fixed right-1.5 bottom-2 left-1.5 z-30 flex items-stretch gap-0.5 rounded-full border border-border bg-card p-1 shadow-lg"
          style={{ bottom: 'max(8px, env(safe-area-inset-bottom))' }}
          data-role="student"
          aria-label="Điều hướng chính"
        >
          {activeMobileNavigation.map(([to, title, Icon]) => {
            const grouped =
              to === '/student/lo-trinh' &&
              (pathname.startsWith('/student/bai-tap') ||
                pathname.startsWith('/student/tu-luyen') ||
                pathname.startsWith('/student/on-tap') ||
                pathname.startsWith('/student/nang-luc') ||
                pathname.startsWith('/student/de-thi') ||
                ['/student/bang-hoc', '/student/tien-bo', '/student/lich-su-hoc'].includes(
                  pathname,
                ));
            const baseClass =
              'flex min-h-12 min-w-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-0.5 py-1 text-[0.6875rem] font-semibold leading-tight text-center transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring';
            const activeClass = 'bg-learner-accent-soft text-[color:var(--learner-accent-ink)]';
            const idleClass = 'text-muted-foreground hover:bg-accent hover:text-foreground';
            return grouped ? (
              <Link
                key={to}
                to={appendEnrollmentQuery(to, enrollmentId)}
                aria-current="page"
                className={cn(baseClass, activeClass)}
              >
                <Icon size={18} stroke={1.75} aria-hidden="true" />
                <span>{title}</span>
              </Link>
            ) : (
              <NavLink
                key={to}
                to={appendEnrollmentQuery(to, enrollmentId)}
                end={to === '/student'}
                className={({ isActive }) => cn(baseClass, isActive ? activeClass : idleClass)}
              >
                <Icon size={18} stroke={1.75} aria-hidden="true" />
                <span>{title}</span>
              </NavLink>
            );
          })}
        </nav>
      )}

      <LearnerCommandPalette
        open={searchOpen}
        onOpenChange={setSearchOpen}
        enrollmentId={enrollmentId}
        destinations={activeQuickDestinations}
        query={searchQuery}
        onQueryChange={setSearchQuery}
        returnFocusTo={lastTriggerRef.current}
      />

      <LearnerGuidedTour open={tourOpen} onClose={onCloseTour} />
    </div>
  );
}

export function LearnerShell(props: {
  name: string;
  userId?: string | undefined;
  unreadCount?: number | undefined;
  account: ReactNode;
  brandFull: ReactNode;
  brandFullDark?: ReactNode | undefined;
  brandCompact: ReactNode;
  children: ReactNode;
}) {
  const [aiOpen, setAiOpen] = useState(readStoredAiOpen);
  const [tourOpen, setTourOpen] = useState(false);

  const setAiVisible = useCallback((open: boolean) => {
    setAiOpen(open);
    writeStoredAiOpen(open);
  }, []);

  const toggleAi = useCallback(() => {
    setAiOpen((prev) => {
      const next = !prev;
      writeStoredAiOpen(next);
      return next;
    });
  }, []);

  const openTour = useCallback(() => {
    setAiOpen(true);
    writeStoredAiOpen(true);
    setTourOpen(true);
  }, []);
  const closeTour = useCallback(() => setTourOpen(false), []);

  return (
    <LearnerAsideProvider
      aiOpen={aiOpen}
      setAiOpen={setAiVisible}
      toggleAiOpen={toggleAi}
      onOpenTour={openTour}
    >
      <LearnerShellInner
        {...props}
        tourOpen={tourOpen}
        onOpenTour={openTour}
        onCloseTour={closeTour}
        isAiVisible={aiOpen}
        onSetAiVisible={setAiVisible}
        onToggleAi={toggleAi}
      />
    </LearnerAsideProvider>
  );
}
