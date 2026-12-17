import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import {
  IconArrowLeft,
  IconBook,
  IconBook2,
  IconCalendar,
  IconCards,
  IconClipboardText,
  IconFileCheck,
  IconHeadphones,
  IconHome,
  IconLifebuoy,
  IconMap2,
  IconMessageChatbot,
  IconMessageCircle,
  IconMicrophone,
  IconMoon,
  IconPencil,
  IconPlayerPlay,
  IconSearch,
  IconSparkles,
  IconSun,
  IconWallet,
  IconX,
} from '@tabler/icons-react';
import { Link, NavLink, useLocation, useSearchParams } from 'react-router';
import { isSessionLogoutInProgress, useLoad } from '@/api';
import { formatUnreadBadgeCount, subscribeUnreadChatChanged } from '@/chat-workspace';
import { getChatUnreadCount } from '@/classroom-booking-api';
import { Aurora } from '@/components/ui/aurora';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { applyLearnerThemeToDocument, useLearnerTheme } from '@/learner-theme';
import { cn } from '@/lib/utils';
import { useMotion } from '@/motion';
import { useRealtimeStream } from '@/realtime';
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
import {
  LEARNER_DESKTOP_NAV_GROUPS,
  appendEnrollmentQuery,
  buildLearnerFolderTabs,
  buildMobilePracticeSubNav,
  isLearnerFocusPath,
  isLearnerMobileNavItemGroupedActive,
  isLearnerNavItemGroupedActive,
  resolveLearnerFocusMeta,
  type LearnerDesktopNavIconKey,
  type LearnerFocusIconKey,
} from './learner-shell-nav';
import { getUserInitials } from './user-initials';

const LEARNER_AURORA_STOPS = ['#e0f5f2', '#f2f4f0', '#fef3c7'] as const;

const LEARNER_DESKTOP_NAV_ICONS: Record<LearnerDesktopNavIconKey, typeof IconHome> = {
  home: IconHome,
  calendar: IconCalendar,
  map: IconMap2,
  clipboard: IconClipboardText,
  sparkles: IconSparkles,
  exam: IconFileCheck,
  wallet: IconWallet,
};

const LEARNER_FOCUS_ICONS: Record<LearnerFocusIconKey, typeof IconSparkles> = {
  headphones: IconHeadphones,
  microphone: IconMicrophone,
  reading: IconBook,
  writing: IconPencil,
  sentence: IconHeadphones,
  phrases: IconBook2,
  video: IconPlayerPlay,
  'speaking-ai': IconMicrophone,
  review: IconCards,
  assignment: IconClipboardText,
  exam: IconFileCheck,
  sparkles: IconSparkles,
};

const LEARNER_FOCUS_ICON_TONE: Record<LearnerFocusIconKey, string> = {
  headphones: 'bg-status-warning-bg text-learner-highlight-accent',
  microphone: 'bg-secondary text-foreground',
  reading: 'bg-learner-coral-soft text-status-danger-fg',
  writing: 'bg-learner-teal-soft text-learner-teal',
  sentence: 'bg-learner-skill-listening-bg text-learner-skill-listening-fg',
  phrases: 'bg-learner-skill-reading-bg text-learner-skill-reading-fg',
  video: 'bg-learner-skill-listening-bg text-learner-skill-listening-fg',
  'speaking-ai': 'bg-learner-skill-speaking-bg text-learner-skill-speaking-fg',
  review: 'bg-learner-skill-reading-bg text-learner-skill-reading-fg',
  assignment: 'bg-muted text-foreground',
  exam: 'bg-learner-accent-soft text-[color:var(--learner-accent-ink)]',
  sparkles: 'bg-learner-accent-soft text-[color:var(--learner-accent-ink)]',
};

const learnerMobileNavigation = [
  ['/student', 'Hôm nay', IconHome],
  ['/student/lich-hoc', 'Lịch học', IconCalendar],
  ['/student/lo-trinh', 'Lộ trình', IconMap2],
  ['/student/tu-luyen', 'Chọn ôn', IconSparkles],
  ['/student/bai-tap', 'Bài tập', IconClipboardText],
] as const;

const QUICK_DESTINATIONS = [
  {
    label: 'Tổng quan hôm nay',
    tag: 'Hôm nay',
    to: '/student',
    keywords: 'tong quan hom nay dashboard',
  },
  {
    label: 'Lịch học 1-1 & Học bù',
    tag: 'Lịch học',
    to: '/student/lich-hoc',
    keywords: 'lich hoc dat lich 1-1',
  },
  {
    label: 'Lộ trình & Giáo trình',
    tag: 'Lộ trình',
    to: '/student/lo-trinh',
    keywords: 'lo trinh giao trinh ke hoach',
  },
  {
    label: 'Bảng học (Kanban)',
    tag: 'Kanban',
    to: '/student/bang-hoc',
    keywords: 'bang hoc kanban the muc tieu',
  },
  {
    label: 'Bài tập củng cố',
    tag: 'Bài tập',
    to: '/student/bai-tap',
    keywords: 'bai tap nop bai cham diem',
  },
  {
    label: 'Chọn ôn tập (Trung tâm tự luyện)',
    tag: 'Chọn ôn',
    to: '/student/tu-luyen',
    keywords: 'chon on tap tu luyen ai 4 ky nang nghe noi doc viet',
  },
  {
    label: 'Ôn Nghe (Trang luyện riêng)',
    tag: 'Nghe',
    to: '/student/tu-luyen/nghe',
    keywords: 'on nghe luyen nghe listening audio',
  },
  {
    label: 'Ôn Nói (Trang luyện riêng)',
    tag: 'Nói',
    to: '/student/tu-luyen/noi',
    keywords: 'on noi luyen noi speaking phat am',
  },
  {
    label: 'Ôn Đọc (Trang luyện riêng)',
    tag: 'Đọc',
    to: '/student/tu-luyen/doc',
    keywords: 'on doc luyen doc reading song ngu',
  },
  {
    label: 'Ôn Viết (Trang luyện riêng)',
    tag: 'Viết',
    to: '/student/tu-luyen/viet',
    keywords: 'on viet luyen viet writing essay',
  },
  {
    label: 'Chép & dịch câu 5 phút',
    tag: 'Chép & dịch',
    to: '/student/luyen-cau',
    keywords: 'chep chinh ta dich cau xep tu sentence drill',
  },
  {
    label: 'Cụm từ thực chiến (4 bước)',
    tag: 'Cụm từ',
    to: '/student/cum-tu',
    keywords: 'cum tu thuc chien collocations phrasal verbs verb patterns sentence starters',
  },
  {
    label: 'Video & Shadowing (4 chế độ)',
    tag: 'Video',
    to: '/student/video',
    keywords: 'video shadowing nghe chep phu de luyen noi',
  },
  {
    label: 'Luyện nói với AI (Nhập vai & IELTS)',
    tag: 'Luyện nói',
    to: '/student/luyen-noi',
    keywords: 'luyen noi voi ai nhap vai roleplay ielts speaking tro chuyen',
  },
  {
    label: 'Ôn tập & Sổ tay',
    tag: 'Ôn tập',
    to: '/student/on-tap',
    keywords: 'on tap tu vung flashcard bo tu cua toi so tay the nho',
  },
  {
    label: 'Thi & Luyện đề',
    tag: 'Đề thi',
    to: '/student/de-thi',
    keywords: 'thi luyen de de thi kiem tra mock exam',
  },
  {
    label: 'Hồ sơ năng lực',
    tag: 'Năng lực',
    to: '/student/nang-luc',
    keywords: 'ho so nang luc ban do tri thuc cefr diem',
  },
  {
    label: 'Tiến bộ học tập',
    tag: 'Tiến bộ',
    to: '/student/tien-bo',
    keywords: 'tien bo bieu do diem',
  },
  {
    label: 'Lịch sử buổi học',
    tag: 'Nhật ký',
    to: '/student/lich-su-hoc',
    keywords: 'lich su buoi hoc nhat ky',
  },
  {
    label: 'Khóa học & Học thử',
    tag: 'Khóa học',
    to: '/student/khoa-hoc',
    keywords: 'khoa hoc hoc thu goi hoc',
  },
  {
    label: 'Học phí & Thanh toán',
    tag: 'Học phí',
    to: '/student/hoc-phi',
    keywords: 'hoc phi thanh toan vietqr hoan buoi',
  },
  {
    label: 'Tin nhắn 1-1 với giáo viên',
    tag: 'Tin nhắn',
    to: '/student/tin-nhan',
    keywords: 'tin nhan chat giao vien',
  },
  {
    label: 'Hỗ trợ & Yêu cầu',
    tag: 'Hỗ trợ',
    to: '/student/ho-tro',
    keywords: 'ho tro yeu cau ticket',
  },
  {
    label: 'Thông báo',
    tag: 'Thông báo',
    to: '/student/thong-bao',
    keywords: 'thong bao',
  },
  {
    label: 'Hồ sơ & Cài đặt',
    tag: 'Hồ sơ',
    to: '/student/ho-so',
    keywords: 'ho so cai dat mat khau thong tin',
  },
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

function useUnreadChatCount(userId?: string | undefined): number {
  const reloadTimerRef = useRef<number | null>(null);
  const unreadLoad = useLoad(
    userId ? `unread-chat-count:${userId}` : '',
    async (signal) => {
      if (!userId || isSessionLogoutInProgress()) return null;
      try {
        return await getChatUnreadCount(signal);
      } catch (caught) {
        if (signal.aborted) throw caught;
        return null;
      }
    },
    { retainOnReload: true },
  );

  useEffect(
    () => () => {
      if (reloadTimerRef.current !== null) window.clearTimeout(reloadTimerRef.current);
    },
    [],
  );

  const refreshUnread = useEffectEvent(() => {
    if (!userId || isSessionLogoutInProgress()) return;
    if (reloadTimerRef.current !== null) window.clearTimeout(reloadTimerRef.current);
    reloadTimerRef.current = window.setTimeout(() => {
      reloadTimerRef.current = null;
      if (userId && !isSessionLogoutInProgress()) unreadLoad.reload();
    }, 150);
  });

  const { connected: sseConnected } = useRealtimeStream(
    {
      'chat.message': refreshUnread,
      'chat.read': refreshUnread,
    },
    { enabled: Boolean(userId), userId },
  );

  useEffect(() => {
    if (!userId) return;
    const unsubscribe = subscribeUnreadChatChanged(() => refreshUnread());
    const onVisibility = () => {
      if (!document.hidden) refreshUnread();
    };
    if (sseConnected) {
      return unsubscribe;
    }
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(onVisibility, 60_000);
    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [userId, sseConnected]);

  return unreadLoad.result.state === 'ready' ? (unreadLoad.result.data?.unread_chat_count ?? 0) : 0;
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
  const { pathname, state: locationState } = useLocation();
  const [searchParams] = useSearchParams();
  const isFocusMode = isLearnerFocusPath(pathname);
  const isDesktop = useMediaMatch(DESKTOP_QUERY);
  const { reduced } = useMotion();
  const { theme, toggleTheme } = useLearnerTheme();
  const asideCtx = useLearnerAside();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [hasOpenedAi, setHasOpenedAi] = useState(isAiVisible);
  const [dismissedRailTip, setDismissedRailTip] = useState<string | null>(null);
  const [collapsedNavTarget, setCollapsedNavTarget] = useState<string | null>(null);
  const railTipClickTsRef = useRef<number>(0);
  const railRef = useRef<HTMLElement>(null);
  const navDockRef = useRef<HTMLElement>(null);
  const mobileSubNavRef = useRef<HTMLElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const aiPopupRef = useRef<HTMLDivElement>(null);
  const aiFabRef = useRef<HTMLButtonElement>(null);
  const aiHeaderToggleRef = useRef<HTMLButtonElement>(null);
  const prevAiVisibleRef = useRef(isAiVisible);
  const prevAiPathnameRef = useRef(pathname);
  const shouldRestoreAiFocusRef = useRef(false);

  useEffect(() => {
    if (isAiVisible) setHasOpenedAi(true);
  }, [isAiVisible]);

  useEffect(() => {
    const wasVisible = prevAiVisibleRef.current;
    const sameRoute = prevAiPathnameRef.current === pathname;
    prevAiVisibleRef.current = isAiVisible;
    prevAiPathnameRef.current = pathname;

    if (wasVisible && !isAiVisible && sameRoute) {
      const active = document.activeElement;
      if (
        shouldRestoreAiFocusRef.current ||
        active === document.body ||
        (active instanceof Node && aiPopupRef.current?.contains(active))
      ) {
        shouldRestoreAiFocusRef.current = false;
        (aiFabRef.current ?? aiHeaderToggleRef.current)?.focus();
      }
    } else if (isAiVisible) {
      shouldRestoreAiFocusRef.current = false;
    }
  }, [isAiVisible, pathname]);

  useEffect(() => {
    applyLearnerThemeToDocument(theme);
    return () => applyLearnerThemeToDocument(null);
  }, [theme]);

  useEffect(() => {
    setSearchOpen(false);
    mainRef.current?.scrollTo({ top: 0 });
    const active = document.activeElement;
    if (active instanceof HTMLElement && active === searchButtonRef.current) {
      active.blur();
    }
  }, [pathname]);

  useEffect(() => {
    if (isDesktop) {
      const nav = navDockRef.current;
      if (!nav || nav.scrollHeight <= nav.clientHeight) return;
      const active = nav.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!active) return;
      const navRect = nav.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      if (activeRect.top < navRect.top || activeRect.bottom > navRect.bottom) {
        const targetTop = Math.max(
          0,
          nav.scrollTop + (activeRect.top - navRect.top) - (navRect.height - activeRect.height) / 2,
        );
        nav.scrollTo({ top: targetTop, behavior: 'auto' });
      }
      return;
    }

    const mobileNav = mobileSubNavRef.current;
    if (!mobileNav) return;
    const centerActivePill = () => {
      const active = mobileNav.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!active) return;
      const navRect = mobileNav.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      const targetLeft = Math.max(
        0,
        mobileNav.scrollLeft +
          (activeRect.left - navRect.left) -
          (navRect.width - activeRect.width) / 2,
      );
      mobileNav.scrollTo({ left: targetLeft, behavior: 'auto' });
    };
    centerActivePill();
    let cancelled = false;
    const onFontsDone = () => {
      if (!cancelled) centerActivePill();
    };
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (fonts) {
      fonts.addEventListener?.('loadingdone', onFontsDone);
      void fonts.ready.then(onFontsDone);
    }
    return () => {
      cancelled = true;
      fonts?.removeEventListener?.('loadingdone', onFontsDone);
    };
  }, [pathname, isDesktop]);

  useEffect(() => {
    if (!isAiVisible) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (searchOpen || tourOpen) return;
      if (document.querySelector('[role="dialog"], [role="menu"], .account-menu')) return;
      if (
        document.activeElement instanceof Node &&
        aiPopupRef.current?.contains(document.activeElement)
      ) {
        shouldRestoreAiFocusRef.current = true;
      }
      onSetAiVisible(false);
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isAiVisible, searchOpen, tourOpen, onSetAiVisible]);

  useEffect(() => {
    if (isFocusMode) return;
    if (searchParams.get('huong-dan') === '1') {
      onOpenTour();
    }
  }, [isFocusMode, searchParams, onOpenTour]);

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
  const folderTabs = buildLearnerFolderTabs(pathname, searchParams);
  const mobilePracticeSubNav = !isDesktop
    ? buildMobilePracticeSubNav(pathname, searchParams)
    : null;
  const setAsideHost = asideCtx?.setAsideHost;
  const hasCustomAside = asideCtx?.hasCustomAside ?? false;
  const unreadChatCount = useUnreadChatCount(isFocusMode ? undefined : userId);
  const unreadChatBadge = formatUnreadBadgeCount(unreadChatCount);

  if (isFocusMode) {
    const focusMeta = resolveLearnerFocusMeta(pathname, searchParams, locationState);
    const FocusIcon = LEARNER_FOCUS_ICONS[focusMeta.iconKey];
    const focusIconTone = LEARNER_FOCUS_ICON_TONE[focusMeta.iconKey];

    return (
      <div
        data-workspace-shell="learner"
        data-learner-surface="focus"
        data-role="student"
        data-learner-theme={theme}
        className="flex min-h-dvh flex-col bg-background text-foreground"
      >
        <a
          className="skip-link fixed top-3 left-3 z-50 -translate-y-40 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground shadow-md focus:translate-y-0"
          href="#main"
        >
          Đến nội dung chính
        </a>

        <header
          data-testid="learner-focus-header"
          className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-sm"
        >
          <div className="mx-auto flex min-h-14 w-full max-w-[1200px] items-center justify-between gap-2 px-3 py-1.5 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <Button
                variant="outline"
                size="sm"
                asChild
                className="min-h-11 shrink-0 rounded-lg px-3 text-xs font-medium sm:text-sm"
              >
                <Link to={focusMeta.returnTo} data-testid="learner-focus-return">
                  <IconArrowLeft data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                  <span>{focusMeta.returnLabel}</span>
                </Link>
              </Button>
              <Separator orientation="vertical" className="hidden h-5 sm:block" />
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={cn(
                    'hidden size-7 shrink-0 items-center justify-center rounded-md sm:inline-flex',
                    focusIconTone,
                  )}
                  aria-hidden="true"
                >
                  <FocusIcon size={16} stroke={1.85} />
                </span>
                <span
                  data-testid="learner-focus-title"
                  className="truncate text-sm font-semibold tracking-tight text-foreground"
                >
                  {focusMeta.title}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                data-testid="learner-theme-toggle"
                aria-label={themeLabel}
                title={themeTip}
                onClick={toggleTheme}
                className="size-11 min-h-11 min-w-11 rounded-lg text-muted-foreground hover:text-foreground"
              >
                <ThemeIcon stroke={1.75} aria-hidden="true" />
              </Button>
            </div>
          </div>
        </header>

        <main
          ref={mainRef}
          id="main"
          tabIndex={-1}
          className="mx-auto w-full min-w-0 max-w-[1200px] flex-1 px-3 py-5 sm:px-6 sm:py-6 focus:outline-none"
        >
          {children}
        </main>

        {hasOpenedAi && isAiVisible && (
          <div
            ref={aiPopupRef}
            role="region"
            aria-label="Trợ lý học tập"
            data-testid="learner-ai-popup"
            className="learner-fleet-aside-panel fixed right-4 bottom-4 z-40 flex h-[min(540px,calc(100dvh-6rem))] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden"
          >
            <div
              ref={setAsideHost}
              className={cn('min-h-0 flex-1 flex-col', hasCustomAside ? 'flex' : 'hidden')}
            />
            {!hasCustomAside && <LearnerDefaultCoachPanel />}
          </div>
        )}

        <LearnerCommandPalette
          open={searchOpen}
          onOpenChange={setSearchOpen}
          enrollmentId={enrollmentId}
          destinations={QUICK_DESTINATIONS}
          query={searchQuery}
          onQueryChange={setSearchQuery}
          returnFocusTo={lastTriggerRef.current}
        />
      </div>
    );
  }

  return (
    <div
      data-workspace-shell="learner"
      data-learner-surface="dashboard"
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

      <div className="relative z-10 mx-auto max-w-[1440px] md:grid md:h-full md:grid-cols-[60px_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)] md:items-stretch md:gap-3 md:px-3 md:py-3">
        {isDesktop && (
          <aside
            ref={railRef}
            className="learner-fleet-rail relative z-20 flex h-full min-h-0 max-h-full flex-col items-start justify-between gap-2 py-0.5"
            aria-label="Thanh điều hướng nổi"
            onPointerLeave={() => {
              if (performance.now() - railTipClickTsRef.current >= 400) {
                setDismissedRailTip(null);
              }
              setCollapsedNavTarget(null);
            }}
          >
            <div className="learner-rail-capsule">
              <Link
                to="/student"
                data-tip="Trang chủ FluentDuo"
                data-tip-dismissed={dismissedRailTip === 'brand' ? 'true' : undefined}
                aria-label="FluentDuo"
                onClick={(event) => {
                  setDismissedRailTip('brand');
                  event.currentTarget.blur();
                }}
                onPointerLeave={() => {
                  if (dismissedRailTip === 'brand') setDismissedRailTip(null);
                }}
                className="learner-rail-btn text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <span className="learner-rail-icon">{brandCompact}</span>
                <span className="learner-rail-label learner-rail-label-brand">FluentDuo</span>
              </Link>

              <button
                ref={searchButtonRef}
                type="button"
                data-testid="learner-quick-search"
                data-tip="Tìm nhanh bài học (Ctrl+K)"
                data-tip-dismissed={dismissedRailTip === 'search' ? 'true' : undefined}
                aria-label="Tìm nhanh bài học"
                aria-haspopup="dialog"
                aria-expanded={searchOpen}
                onClick={() => {
                  setDismissedRailTip('search');
                  lastTriggerRef.current = searchButtonRef.current;
                  setSearchOpen(true);
                }}
                onPointerLeave={() => {
                  if (dismissedRailTip === 'search') setDismissedRailTip(null);
                }}
                className="learner-rail-btn cursor-pointer text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <span className="learner-rail-icon">
                  <IconSearch size={19} stroke={1.75} aria-hidden="true" />
                </span>
                <span className="learner-rail-label">Tìm nhanh</span>
              </button>
            </div>

            <nav
              ref={navDockRef}
              className="nav-dock learner-rail-capsule learner-rail-nav-capsule"
              data-role="student"
              data-collapsed-after-click={collapsedNavTarget !== null ? 'true' : undefined}
              aria-label="Điều hướng chính"
              onPointerLeave={() => setCollapsedNavTarget(null)}
              onFocus={() => setCollapsedNavTarget(null)}
            >
              {LEARNER_DESKTOP_NAV_GROUPS.map((group, groupIndex) => (
                <div
                  key={group.id}
                  className="learner-rail-group"
                  data-testid={`learner-rail-group-${group.id}`}
                  role="group"
                  aria-label={group.label}
                >
                  <div
                    className="learner-rail-group-head"
                    data-first-group={groupIndex === 0 ? 'true' : undefined}
                    data-divider={groupIndex > 0 ? 'true' : undefined}
                    aria-hidden="true"
                  >
                    <span className="learner-rail-group-label">{group.label}</span>
                  </div>
                  {group.items.map(({ to, label: title, iconKey }) => {
                    const Icon = LEARNER_DESKTOP_NAV_ICONS[iconKey];
                    const grouped = isLearnerNavItemGroupedActive(to, pathname);
                    const content = (
                      <>
                        <span className="learner-rail-icon">
                          <Icon size={19} stroke={1.75} aria-hidden="true" />
                        </span>
                        <span className="learner-rail-label">{title}</span>
                      </>
                    );
                    const baseClass =
                      'learner-rail-btn focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';
                    const activeClass = 'learner-rail-btn-active shadow-xs';
                    const idleClass = 'text-muted-foreground hover:bg-muted hover:text-foreground';
                    const handleRailNavClick = (event: MouseEvent<HTMLAnchorElement>) => {
                      railTipClickTsRef.current = performance.now();
                      setDismissedRailTip(to);
                      if (event.detail > 0) {
                        setCollapsedNavTarget(to);
                      } else {
                        setCollapsedNavTarget(null);
                      }
                      event.currentTarget.blur();
                    };
                    const handleRailNavPointerEnter = () => {
                      if (collapsedNavTarget !== null && collapsedNavTarget !== to) {
                        setCollapsedNavTarget(null);
                      }
                      if (
                        dismissedRailTip === to &&
                        performance.now() - railTipClickTsRef.current >= 400
                      ) {
                        setDismissedRailTip(null);
                      }
                    };
                    const handleRailNavPointerLeave = () => {
                      if (
                        dismissedRailTip === to &&
                        performance.now() - railTipClickTsRef.current >= 400
                      ) {
                        setDismissedRailTip(null);
                      }
                    };
                    return grouped ? (
                      <Link
                        key={to}
                        to={appendEnrollmentQuery(to, enrollmentId)}
                        data-testid={`learner-nav-link-${iconKey}`}
                        data-tip={title}
                        data-tip-dismissed={dismissedRailTip === to ? 'true' : undefined}
                        aria-label={title}
                        aria-current="page"
                        onClick={handleRailNavClick}
                        onPointerEnter={handleRailNavPointerEnter}
                        onPointerLeave={handleRailNavPointerLeave}
                        className={cn(baseClass, activeClass)}
                      >
                        {content}
                      </Link>
                    ) : (
                      <NavLink
                        key={to}
                        to={appendEnrollmentQuery(to, enrollmentId)}
                        end={to === '/student'}
                        data-testid={`learner-nav-link-${iconKey}`}
                        data-tip={title}
                        data-tip-dismissed={dismissedRailTip === to ? 'true' : undefined}
                        aria-label={title}
                        onClick={handleRailNavClick}
                        onPointerEnter={handleRailNavPointerEnter}
                        onPointerLeave={handleRailNavPointerLeave}
                        className={({ isActive }) =>
                          cn(baseClass, isActive ? activeClass : idleClass)
                        }
                      >
                        {content}
                      </NavLink>
                    );
                  })}
                </div>
              ))}
            </nav>

            <div className="learner-rail-capsule">
              <button
                type="button"
                data-testid="learner-theme-toggle"
                data-tip={themeTip}
                data-tip-dismissed={dismissedRailTip === 'theme' ? 'true' : undefined}
                aria-label={themeLabel}
                onClick={(event) => {
                  setDismissedRailTip('theme');
                  event.currentTarget.blur();
                  toggleTheme();
                }}
                onPointerLeave={() => {
                  if (dismissedRailTip === 'theme') setDismissedRailTip(null);
                }}
                className="learner-rail-btn cursor-pointer text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <span className="learner-rail-icon">
                  <ThemeIcon size={19} stroke={1.75} aria-hidden="true" />
                </span>
                <span className="learner-rail-label">{themeTip}</span>
              </button>
              <Link
                to="/student/ho-so"
                data-tip={name}
                data-tip-dismissed={dismissedRailTip === 'profile' ? 'true' : undefined}
                aria-label={'Hồ sơ ' + name}
                onClick={(event) => {
                  setDismissedRailTip('profile');
                  event.currentTarget.blur();
                }}
                onPointerLeave={() => {
                  if (dismissedRailTip === 'profile') setDismissedRailTip(null);
                }}
                className="learner-rail-btn text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <span className="learner-rail-icon">
                  <span
                    className="inline-flex size-8 items-center justify-center rounded-full border border-border bg-learner-accent-soft text-xs font-semibold text-[color:var(--learner-accent-ink)]"
                    aria-hidden="true"
                  >
                    {getUserInitials(name)}
                  </span>
                </span>
                <span className="learner-rail-label">{name}</span>
              </Link>
            </div>
          </aside>
        )}

        <div className="flex min-h-0 min-w-0 flex-col">
          {isDesktop ? (
            <div
              className="learner-tabs-row shrink-0"
              data-has-folder-tabs={folderTabs.length > 0 ? 'true' : 'false'}
            >
              {folderTabs.length > 0 && (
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
              )}

              <header
                className="shell-header shell-header-modern ml-auto flex shrink-0 items-center gap-1.5 pb-1"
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
                    data-tip={isAiVisible ? 'Ẩn Trợ lý học tập' : 'Mở Trợ lý học tập'}
                    aria-label={isAiVisible ? 'Ẩn Trợ lý học tập' : 'Mở Trợ lý học tập'}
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
                    aria-describedby={unreadChatCount > 0 ? 'unread-chat-count' : undefined}
                    className={cn(
                      'relative inline-flex size-11 min-h-11 min-w-11 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                      pathname.startsWith('/student/tin-nhan')
                        ? 'bg-learner-accent-soft text-[color:var(--learner-accent-ink)]'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <IconMessageCircle size={19} stroke={1.75} aria-hidden="true" />
                    {unreadChatBadge && (
                      <>
                        <span
                          data-testid="learner-chat-unread-badge"
                          className="absolute top-1 right-1 flex min-w-5 items-center justify-center rounded-full bg-destructive px-1 py-0.5 text-[0.6875rem] font-bold leading-none text-destructive-foreground tabular-nums"
                          aria-hidden="true"
                        >
                          {unreadChatBadge}
                        </span>
                        <span className="sr-only" id="unread-chat-count">
                          {unreadChatCount} tin nhắn chưa đọc
                        </span>
                      </>
                    )}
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
                    <ThemeIcon stroke={1.75} aria-hidden="true" />
                  </button>
                  <button
                    ref={!isDesktop ? aiHeaderToggleRef : undefined}
                    type="button"
                    data-testid="learner-ai-toggle"
                    aria-label={isAiVisible ? 'Ẩn Trợ lý học tập' : 'Mở Trợ lý học tập'}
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
              {mobilePracticeSubNav && (
                <nav
                  ref={mobileSubNavRef}
                  data-testid="mobile-practice-subnav"
                  aria-label="Phân khu luyện tập"
                  className="relative mx-auto flex w-full max-w-[1400px] flex-nowrap items-center gap-1.5 overflow-x-auto border-t border-border/70 px-2.5 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:px-6"
                >
                  {mobilePracticeSubNav.map((tab) => (
                    <Link
                      key={tab.to + tab.label}
                      to={tab.to}
                      aria-current={tab.active ? 'page' : undefined}
                      className={cn(
                        'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full px-3.5 py-1.5 text-center text-xs font-semibold leading-none whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                        tab.active
                          ? 'bg-learner-accent-soft text-[color:var(--learner-accent-ink)]'
                          : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                      )}
                    >
                      {tab.label}
                    </Link>
                  ))}
                </nav>
              )}
            </header>
          )}

          <main
            ref={mainRef}
            data-has-folder-tabs={folderTabs.length > 0 ? 'true' : 'false'}
            className="learner-fleet-main-panel relative z-10 mx-auto w-full min-w-0 max-w-[1400px] px-3 pt-5 pb-28 sm:px-6 md:min-h-0 md:flex-1 md:max-w-none md:overflow-y-auto md:overscroll-contain md:px-5 md:pt-3 md:pb-8 lg:px-6 lg:pt-3.5 lg:pb-8 focus:outline-none"
            id="main"
            tabIndex={-1}
          >
            {children}
          </main>

          {isDesktop && !pathname.startsWith('/student/lop-hoc/') && (
            <div
              className="mt-2 flex shrink-0 items-center justify-end"
              data-testid="learner-ai-dock"
            >
              {isAiVisible ? (
                <Button
                  ref={aiFabRef}
                  type="button"
                  variant="outline"
                  size="icon"
                  data-testid="learner-ai-fab"
                  aria-label="Ẩn Trợ lý học tập"
                  aria-expanded={true}
                  title="Ẩn Trợ lý học tập"
                  onClick={onToggleAi}
                  className="size-11 min-h-11 min-w-11 rounded-full bg-card shadow-md"
                >
                  <IconX aria-hidden="true" />
                </Button>
              ) : (
                <Button
                  ref={aiFabRef}
                  type="button"
                  variant="default"
                  data-testid="learner-ai-fab"
                  aria-label="Mở Trợ lý học tập"
                  aria-expanded={false}
                  title="Mở Trợ lý học tập"
                  onClick={onToggleAi}
                  className="min-h-11 rounded-full px-4 text-xs font-semibold shadow-md"
                >
                  <IconMessageChatbot data-icon="inline-start" aria-hidden="true" />
                  <span>Trợ lý học tập</span>
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      {hasOpenedAi && (
        <div
          ref={aiPopupRef}
          role="region"
          aria-label="Trợ lý học tập"
          aria-hidden={!isAiVisible || undefined}
          data-testid="learner-ai-popup"
          className={cn(
            'learner-fleet-aside-panel fixed right-4 bottom-20 z-40 h-[min(520px,calc(100dvh-10rem))] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden md:right-[max(0.75rem,calc((100vw-1440px)/2+0.75rem))] md:bottom-[4.25rem] md:h-[min(560px,calc(100dvh-10rem))]',
            isAiVisible ? 'flex' : 'hidden',
          )}
        >
          <div
            ref={setAsideHost}
            className={cn('min-h-0 flex-1 flex-col', hasCustomAside ? 'flex' : 'hidden')}
          />
          {!hasCustomAside && <LearnerDefaultCoachPanel />}
        </div>
      )}

      {!isDesktop && (
        <nav
          className="nav-dock fixed right-1.5 bottom-2 left-1.5 z-30 flex items-stretch gap-0.5 rounded-full border border-border bg-card p-1 shadow-lg"
          style={{ bottom: 'max(8px, env(safe-area-inset-bottom))' }}
          data-role="student"
          aria-label="Điều hướng chính"
        >
          {learnerMobileNavigation.map(([to, title, Icon]) => {
            const grouped = isLearnerMobileNavItemGroupedActive(to, pathname);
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
        destinations={QUICK_DESTINATIONS}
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
  const { pathname } = useLocation();
  const isFocusMode = isLearnerFocusPath(pathname);
  const [dashboardAiOpen, setDashboardAiOpen] = useState(readStoredAiOpen);
  const [focusAiOpen, setFocusAiOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);

  // Ephemeral Focus Mode AI popup always resets closed on route transitions
  // so dashboard AI state never leaks over standalone study pages or timed exams.
  useEffect(() => {
    setFocusAiOpen(false);
  }, [pathname]);

  const effectiveAiOpen = isFocusMode ? focusAiOpen : dashboardAiOpen;

  const setAiVisible = useCallback(
    (open: boolean) => {
      if (isFocusMode) {
        setFocusAiOpen(open);
        return;
      }
      setDashboardAiOpen(open);
      writeStoredAiOpen(open);
    },
    [isFocusMode],
  );

  const toggleAi = useCallback(() => {
    if (isFocusMode) {
      setFocusAiOpen((prev) => !prev);
      return;
    }
    setDashboardAiOpen((prev) => {
      const next = !prev;
      writeStoredAiOpen(next);
      return next;
    });
  }, [isFocusMode]);

  const openTour = useCallback(() => {
    setDashboardAiOpen(true);
    writeStoredAiOpen(true);
    setTourOpen(true);
  }, []);
  const closeTour = useCallback(() => setTourOpen(false), []);

  return (
    <LearnerAsideProvider
      aiOpen={effectiveAiOpen}
      setAiOpen={setAiVisible}
      toggleAiOpen={toggleAi}
      onOpenTour={openTour}
    >
      <LearnerShellInner
        {...props}
        tourOpen={tourOpen}
        onOpenTour={openTour}
        onCloseTour={closeTour}
        isAiVisible={effectiveAiOpen}
        onSetAiVisible={setAiVisible}
        onToggleAi={toggleAi}
      />
    </LearnerAsideProvider>
  );
}
