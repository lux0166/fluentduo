import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  IconBell,
  IconBellRinging,
  IconBook,
  IconBooks,
  IconCashBanknote,
  IconChartBar,
  IconChecklist,
  IconChevronRight,
  IconClipboardCheck,
  IconDots,
  IconFilePencil,
  IconFileText,
  IconHistory,
  IconLayoutSidebar,
  IconLifebuoy,
  IconMessageCircle,
  IconMoon,
  IconRobot,
  IconSearch,
  IconSun,
  IconX,
} from '@tabler/icons-react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { isSessionLogoutInProgress, request, useLoad } from './api';
import type { Enrollment, Output } from './api';
import { Aurora } from './aurora';
import { useMotion } from './motion';
import {
  buildTeacherQuickEntries,
  isTeacherSecondaryNavPath,
  loadChatUnreadCount,
} from './progress-timeline-api';
import { useRealtimeStream } from './realtime';
import {
  applyTeacherThemeToDocument,
  toggleTeacherThemeWithRipple,
  useTeacherTheme,
} from './teacher-theme';
import { getUserInitials } from './components/shell/user-initials';
import { Separator } from './components/ui/separator';
import {
  avatarTone,
  groupCoursesFromEnrollments,
  resolveStudentName,
  teacherBreadcrumb,
} from './teacher-schedule-data';
import { AccountMenu, Modal, navigation } from './ui';
import {
  TeacherWorkspaceContext,
  useTeacherWorkspace,
  type TeacherRoster,
  type TeacherRosterItem,
  type TeacherWorkspaceContextValue,
} from './teacher-workspace-context';

export {
  useTeacherWorkspace,
  type TeacherRoster,
  type TeacherRosterItem,
  type TeacherWorkspaceContextValue,
};

const TEACHER_AURORA_STOPS = ['#f5f6f8', '#f5f6f8'] as const;
const emptyNames: ReadonlyMap<string, string> = new Map();
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export { buildTeacherQuickEntries, isTeacherSecondaryNavPath as isSecondaryNavPath };

function readIsMobileViewport(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(max-width: 800px)').matches;
}

export function TeacherShell({
  userId,
  name,
  unreadCount = 0,
  account,
  children,
}: {
  userId: string;
  name: string;
  unreadCount?: number | undefined;
  account: ReactNode;
  children: ReactNode;
}) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { reduced } = useMotion();
  const { theme } = useTeacherTheme();
  useEffect(() => {
    applyTeacherThemeToDocument(theme);
    return () => applyTeacherThemeToDocument(null);
  }, [theme]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(readIsMobileViewport);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [moreOverride, setMoreOverride] = useState<boolean | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [avatarUrl, setAvatarUrlState] = useState<string | null>(null);
  const [sidebarAvatarFailed, setSidebarAvatarFailed] = useState(false);
  const avatarOverrideRef = useRef(false);
  const unreadChatTimerRef = useRef<number | null>(null);

  const setAvatarUrl = useCallback((nextUrl: string | null) => {
    avatarOverrideRef.current = true;
    setSidebarAvatarFailed(false);
    setAvatarUrlState(nextUrl);
  }, []);

  useEffect(() => {
    avatarOverrideRef.current = false;
    setSidebarAvatarFailed(false);
    setAvatarUrlState(null);
    if (!userId || isSessionLogoutInProgress()) return;
    const controller = new AbortController();
    void request<Output<'/api/v1/teachers/me/profile'>>('/teachers/me/profile', {
      signal: controller.signal,
    })
      .then((profile) => {
        if (avatarOverrideRef.current || controller.signal.aborted) return;
        if (profile?.avatar_r2_key) {
          setAvatarUrlState(
            `/api/v1/teachers/me/avatar?v=${encodeURIComponent(String(profile.version ?? 0))}`,
          );
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [userId]);

  useEffect(
    () => () => {
      if (unreadChatTimerRef.current !== null) {
        window.clearTimeout(unreadChatTimerRef.current);
      }
    },
    [],
  );

  const refreshUnreadChat = useCallback(() => {
    if (!userId || isSessionLogoutInProgress()) return;
    if (unreadChatTimerRef.current !== null) {
      window.clearTimeout(unreadChatTimerRef.current);
    }
    unreadChatTimerRef.current = window.setTimeout(() => {
      unreadChatTimerRef.current = null;
      if (!userId || isSessionLogoutInProgress()) return;
      void loadChatUnreadCount()
        .then((res) => {
          if (
            typeof res?.unread_chat_count === 'number' &&
            Number.isFinite(res.unread_chat_count)
          ) {
            setUnreadChatCount(Math.max(0, Math.trunc(res.unread_chat_count)));
          }
        })
        .catch(() => undefined);
    }, 150);
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setUnreadChatCount(0);
      return;
    }
    if (isSessionLogoutInProgress()) return;
    const controller = new AbortController();
    void loadChatUnreadCount(controller.signal)
      .then((res) => {
        if (typeof res?.unread_chat_count === 'number' && Number.isFinite(res.unread_chat_count)) {
          setUnreadChatCount(Math.max(0, Math.trunc(res.unread_chat_count)));
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [userId, pathname]);

  useRealtimeStream(
    {
      'chat.message': refreshUnreadChat,
      'chat.read': refreshUnreadChat,
    },
    { enabled: Boolean(userId), userId },
  );

  const sidebarRef = useRef<HTMLElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const skipLinkRef = useRef<HTMLAnchorElement>(null);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);
  const toggleBtnRef = useRef<HTMLButtonElement>(null);
  const restoreToggleFocusRef = useRef(false);

  const rosterLoad = useLoad(
    'teacher-shell:roster:' + userId,
    async (signal) => {
      try {
        const raw = await request<TeacherRoster>('/teacher/roster', { signal });
        const items = raw.items.filter(
          (item) => (!userId || item.mentor_id === userId) && item.student_id !== userId,
        );
        const enrollments: Enrollment[] = items.map((item) => ({
          id: item.enrollment_id,
          student_id: item.student_id,
          mentor_id: item.mentor_id,
          course_id: item.course_id,
          course_title_snapshot: item.course_title,
          package_units_snapshot: item.package_units,
          agreed_price_vnd: 0,
          onboarding_policy_snapshot: item.onboarding_policy,
          onboarding_status: item.onboarding_status,
          status: item.status,
          version: item.version,
          created_at: item.created_at,
          student_display_name: item.student_name,
        }));
        const names = new Map<string, string>();
        for (const item of items) {
          const displayName = item.student_name.trim();
          if (displayName) {
            names.set(item.student_id, displayName);
          }
        }
        return {
          roster: { ...raw, items },
          enrollments,
          names,
          failed: false,
        };
      } catch {
        return {
          roster: null as TeacherRoster | null,
          enrollments: [] as Enrollment[],
          names: new Map<string, string>(),
          failed: true,
        };
      }
    },
    { retainOnReload: true },
  );

  const reloadEnrollmentsRef = useRef(rosterLoad.reload);
  useEffect(() => {
    reloadEnrollmentsRef.current = rosterLoad.reload;
  }, [rosterLoad.reload]);
  const reloadEnrollments = useCallback(() => reloadEnrollmentsRef.current(), []);
  const prevPathnameRef = useRef(pathname);
  useEffect(() => {
    const prev = prevPathnameRef.current;
    prevPathnameRef.current = pathname;
    if (prev !== pathname && pathname.replace(/\/+$/, '') === '/teacher/hoc-vien') {
      reloadEnrollmentsRef.current();
    }
  }, [pathname]);

  const roster = useMemo<TeacherRoster | null>(
    () => (rosterLoad.result.state === 'ready' ? rosterLoad.result.data.roster : null),
    [rosterLoad.result],
  );
  const enrollments = useMemo(
    () => (rosterLoad.result.state === 'ready' ? rosterLoad.result.data.enrollments : []),
    [rosterLoad.result],
  );
  const studentNames = useMemo<ReadonlyMap<string, string>>(
    () => (rosterLoad.result.state === 'ready' ? rosterLoad.result.data.names : emptyNames),
    [rosterLoad.result],
  );
  const enrollmentsFailed = rosterLoad.result.state === 'ready' && rosterLoad.result.data.failed;
  const courses = useMemo(() => groupCoursesFromEnrollments(enrollments), [enrollments]);

  const workspaceContextValue = useMemo<TeacherWorkspaceContextValue>(
    () => ({
      inShell: true,
      loading: rosterLoad.result.state === 'loading',
      failed: enrollmentsFailed,
      roster,
      enrollments,
      studentNames,
      reloadEnrollments,
      avatarUrl,
      setAvatarUrl,
    }),
    [
      rosterLoad.result.state,
      enrollmentsFailed,
      roster,
      enrollments,
      studentNames,
      reloadEnrollments,
      avatarUrl,
      setAvatarUrl,
    ],
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 800px)');
    const sync = (matches: boolean) => {
      setIsMobileViewport(matches);
      if (!matches) setMobileDrawerOpen(false);
    };
    sync(mq.matches);
    const onChange = (event: MediaQueryListEvent) => sync(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    setMobileDrawerOpen(false);
    setMoreOverride(null);
  }, [pathname, search]);

  const drawerActive = mobileDrawerOpen && isMobileViewport;
  const inSecondaryRoute = isTeacherSecondaryNavPath(pathname);
  const moreOpen = moreOverride ?? (inSecondaryRoute || drawerActive);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        if (!searchOpen && document.querySelector('dialog[open]')) return;
        event.preventDefault();
        restoreToggleFocusRef.current = false;
        setMobileDrawerOpen(false);
        setSearchTerm('');
        setSearchOpen((prev) => !prev);
      } else if (event.key === 'Escape' && drawerActive && !searchOpen) {
        event.preventDefault();
        restoreToggleFocusRef.current = true;
        setMobileDrawerOpen(false);
      } else if (event.key === 'Tab' && drawerActive && !searchOpen && sidebarRef.current) {
        const focusables = [
          ...sidebarRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ].filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey) {
          if (
            document.activeElement === first ||
            !sidebarRef.current.contains(document.activeElement)
          ) {
            event.preventDefault();
            last?.focus();
          }
        } else if (
          document.activeElement === last ||
          !sidebarRef.current.contains(document.activeElement)
        ) {
          event.preventDefault();
          first?.focus();
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerActive, searchOpen]);

  useEffect(() => {
    const viewport = viewportRef.current;
    const skipLink = skipLinkRef.current;
    if (!drawerActive) {
      if (viewport) {
        viewport.inert = false;
        viewport.removeAttribute('aria-hidden');
      }
      if (skipLink) {
        skipLink.inert = false;
        skipLink.removeAttribute('aria-hidden');
      }
      if (restoreToggleFocusRef.current) {
        restoreToggleFocusRef.current = false;
        toggleBtnRef.current?.focus();
      }
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (viewport) {
      viewport.inert = true;
      viewport.setAttribute('aria-hidden', 'true');
    }
    if (skipLink) {
      skipLink.inert = true;
      skipLink.setAttribute('aria-hidden', 'true');
    }
    drawerCloseRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      if (viewport) {
        viewport.inert = false;
        viewport.removeAttribute('aria-hidden');
      }
      if (skipLink) {
        skipLink.inert = false;
        skipLink.removeAttribute('aria-hidden');
      }
    };
  }, [drawerActive]);

  const viewingLesson = pathname.startsWith('/teacher/buoi-hoc/');
  const breadcrumb = pathname.startsWith('/teacher/kiem-duyet-noi-dung')
    ? { section: 'Giảng dạy', page: 'Kiểm duyệt giáo trình' }
    : teacherBreadcrumb(pathname);
  const desktopCollapsed = sidebarCollapsed && !isMobileViewport;

  const activeCourseFilter = useMemo(() => {
    if (pathname !== '/teacher') return '';
    return new URLSearchParams(search).get('khoa')?.trim() ?? '';
  }, [pathname, search]);

  function courseFilterHref(courseTitle: string): string {
    const params = pathname === '/teacher' ? new URLSearchParams(search) : new URLSearchParams();
    if (activeCourseFilter === courseTitle) {
      params.delete('khoa');
    } else {
      params.set('khoa', courseTitle);
    }
    const qs = params.toString();
    return qs ? '/teacher?' + qs : '/teacher';
  }

  const quickEntries = useMemo(
    () => buildTeacherQuickEntries(enrollments, studentNames, searchTerm, resolveStudentName),
    [enrollments, studentNames, searchTerm],
  );

  function handleSidebarToggle() {
    if (isMobileViewport) {
      setMobileDrawerOpen((open) => !open);
    } else {
      setSidebarCollapsed((collapsed) => !collapsed);
    }
  }

  function closeMobileDrawer() {
    restoreToggleFocusRef.current = true;
    setMobileDrawerOpen(false);
  }

  function openQuickSearch() {
    restoreToggleFocusRef.current = false;
    setMobileDrawerOpen(false);
    setSearchTerm('');
    setSearchOpen(true);
  }

  return (
    <TeacherWorkspaceContext.Provider value={workspaceContextValue}>
      <div
        className={
          'teacher-workspace' +
          (desktopCollapsed ? ' sidebar-collapsed' : '') +
          (drawerActive ? ' drawer-open' : '')
        }
        data-workspace-shell="teacher"
        data-theme={theme}
      >
        <a ref={skipLinkRef} className="skip-link" href="#main">
          Đến nội dung chính
        </a>
        {drawerActive && (
          <div className="teacher-drawer-backdrop" aria-hidden="true" onClick={closeMobileDrawer} />
        )}
        <aside
          ref={sidebarRef}
          className="teacher-sidebar"
          role={drawerActive ? 'dialog' : undefined}
          aria-modal={drawerActive ? 'true' : undefined}
          aria-label="Thanh bên giảng viên"
          onClick={(event) => {
            if (
              drawerActive &&
              event.target instanceof Element &&
              event.target.closest('a[href]')
            ) {
              restoreToggleFocusRef.current = false;
              setMobileDrawerOpen(false);
            }
          }}
        >
          <div className="teacher-sidebar-chrome">
            <div className="teacher-sidebar-toprow">
              <Link
                className="teacher-brand-card"
                to="/teacher"
                aria-label="FluentDuo, Lịch dạy"
                title={desktopCollapsed ? 'FluentDuo, Lịch dạy' : undefined}
              >
                <span className="teacher-brand-mark" aria-hidden="true">
                  <img src="/brand/fluentduo-symbol.svg" alt="" width={20} height={20} />
                </span>
                <span className="teacher-brand-copy">
                  <strong>FluentDuo</strong>
                  <span>Giảng viên</span>
                </span>
              </Link>
              {drawerActive && (
                <button
                  ref={drawerCloseRef}
                  type="button"
                  className="icon-button teacher-drawer-close"
                  onClick={closeMobileDrawer}
                  aria-label="Đóng thanh bên"
                >
                  <IconX size={18} aria-hidden="true" />
                </button>
              )}
            </div>
            <button
              type="button"
              className="teacher-sidebar-search"
              title={desktopCollapsed ? 'Tìm nhanh… (Ctrl+K)' : undefined}
              onClick={openQuickSearch}
            >
              <IconSearch size={16} aria-hidden="true" />
              <span className="teacher-sidebar-search-label">Tìm nhanh…</span>
              <kbd className="teacher-sidebar-kbd" aria-hidden="true">
                Ctrl K
              </kbd>
            </button>
          </div>

          <nav className="nav-dock teacher-nav" data-role="teacher" aria-label="Điều hướng chính">
            {navigation.teacher.map(([to, title, Icon]) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/teacher' && !viewingLesson}
                title={desktopCollapsed ? title : undefined}
              >
                <Icon size={18} stroke={1.75} aria-hidden="true" />
                <span>{title}</span>
              </NavLink>
            ))}
          </nav>

          <div className="teacher-sidebar-extra">
            <Separator className="my-1" />
            <div className="teacher-sidebar-section">
              <span className="teacher-nav-group-label">Công cụ</span>
              <NavLink
                className="teacher-side-link"
                to="/teacher/kiem-duyet-noi-dung"
                title={desktopCollapsed ? 'Kiểm duyệt giáo trình' : undefined}
              >
                <IconClipboardCheck size={17} stroke={1.75} aria-hidden="true" />
                <span className="teacher-side-label">Kiểm duyệt giáo trình</span>
              </NavLink>
              <NavLink
                className="teacher-side-link"
                to="/teacher/tin-nhan"
                aria-label={
                  unreadChatCount > 0 ? `Tin nhắn (${unreadChatCount} chưa đọc)` : undefined
                }
                title={
                  desktopCollapsed
                    ? unreadChatCount > 0
                      ? `Tin nhắn (${unreadChatCount} chưa đọc)`
                      : 'Tin nhắn'
                    : undefined
                }
              >
                <IconMessageCircle size={17} stroke={1.75} aria-hidden="true" />
                <span className="teacher-side-label">Tin nhắn</span>
                {unreadChatCount > 0 && (
                  <span className="teacher-side-badge" data-testid="teacher-chat-unread-badge">
                    {unreadChatCount > 99 ? '99+' : unreadChatCount}
                  </span>
                )}
              </NavLink>
              <NavLink
                className="teacher-side-link"
                to="/teacher/tac-vu-ai"
                title={desktopCollapsed ? 'Trợ lý AI' : undefined}
              >
                <IconRobot size={17} stroke={1.75} aria-hidden="true" />
                <span className="teacher-side-label">Trợ lý AI</span>
              </NavLink>
            </div>

            <details className="teacher-nav-more" open={moreOpen}>
              <summary
                className="teacher-nav-more-summary"
                title={
                  desktopCollapsed
                    ? unreadCount > 0
                      ? `Khác (${unreadCount} chưa đọc)`
                      : 'Khác'
                    : undefined
                }
                onClick={(event) => {
                  event.preventDefault();
                  setMoreOverride(!moreOpen);
                }}
              >
                <IconDots size={17} stroke={1.75} aria-hidden="true" />
                <span className="teacher-side-label">Khác</span>
                {!moreOpen && unreadCount > 0 && (
                  <span className="teacher-side-badge">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
                <IconChevronRight
                  size={14}
                  className="teacher-nav-more-chevron"
                  aria-hidden="true"
                />
              </summary>
              <div className="teacher-nav-more-list">
                <NavLink
                  className="teacher-side-link"
                  to="/teacher/hom-nay"
                  title={desktopCollapsed ? 'Hôm nay' : undefined}
                >
                  <IconChecklist size={17} stroke={1.75} aria-hidden="true" />
                  <span className="teacher-side-label">Hôm nay</span>
                </NavLink>
                <NavLink
                  className="teacher-side-link"
                  to="/teacher/de-thi"
                  end
                  title={desktopCollapsed ? 'Đề thi' : undefined}
                >
                  <IconFileText size={17} stroke={1.75} aria-hidden="true" />
                  <span className="teacher-side-label">Đề thi</span>
                </NavLink>
                <NavLink
                  className="teacher-side-link"
                  to="/teacher/de-thi/tao-de"
                  title={desktopCollapsed ? 'Tạo đề thi' : undefined}
                >
                  <IconFilePencil size={17} stroke={1.75} aria-hidden="true" />
                  <span className="teacher-side-label">Tạo đề thi</span>
                </NavLink>
                <NavLink
                  className="teacher-side-link"
                  to="/teacher/lich-su-buoi-hoc"
                  title={desktopCollapsed ? 'Lịch sử buổi dạy' : undefined}
                >
                  <IconHistory size={17} stroke={1.75} aria-hidden="true" />
                  <span className="teacher-side-label">Lịch sử buổi dạy</span>
                </NavLink>
                <NavLink
                  className="teacher-side-link"
                  to="/teacher/chat-luong"
                  title={desktopCollapsed ? 'Chất lượng giảng dạy' : undefined}
                >
                  <IconChartBar size={17} stroke={1.75} aria-hidden="true" />
                  <span className="teacher-side-label">Chất lượng giảng dạy</span>
                </NavLink>
                <NavLink
                  className="teacher-side-link"
                  to="/teacher/thang-danh-gia"
                  title={desktopCollapsed ? 'Thang đánh giá' : undefined}
                >
                  <IconBooks size={17} stroke={1.75} aria-hidden="true" />
                  <span className="teacher-side-label">Thang đánh giá</span>
                </NavLink>
                <NavLink
                  className="teacher-side-link"
                  to="/teacher/hoc-lieu"
                  title={desktopCollapsed ? 'Thư viện học liệu' : undefined}
                >
                  <IconBook size={17} stroke={1.75} aria-hidden="true" />
                  <span className="teacher-side-label">Thư viện học liệu</span>
                </NavLink>
                <NavLink
                  className="teacher-side-link"
                  to="/teacher/ho-tro"
                  title={desktopCollapsed ? 'Hỗ trợ' : undefined}
                >
                  <IconLifebuoy size={17} stroke={1.75} aria-hidden="true" />
                  <span className="teacher-side-label">Hỗ trợ</span>
                </NavLink>
                <NavLink
                  className="teacher-side-link"
                  to="/teacher/thu-nhap"
                  title={desktopCollapsed ? 'Thu nhập' : undefined}
                >
                  <IconCashBanknote size={17} stroke={1.75} aria-hidden="true" />
                  <span className="teacher-side-label">Thu nhập</span>
                </NavLink>
                <NavLink
                  className="teacher-side-link"
                  to="/teacher/thong-bao"
                  title={
                    desktopCollapsed
                      ? unreadCount > 0
                        ? `Cảnh báo (${unreadCount} chưa đọc)`
                        : 'Cảnh báo'
                      : undefined
                  }
                >
                  <IconBellRinging size={17} stroke={1.75} aria-hidden="true" />
                  <span className="teacher-side-label">Cảnh báo</span>
                  {moreOpen && unreadCount > 0 && (
                    <span className="teacher-side-badge">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </NavLink>
              </div>
            </details>

            {pathname === '/teacher' && courses.length > 0 && (
              <div className="teacher-sidebar-section teacher-course-section">
                <span className="teacher-nav-group-label">Lọc lịch theo khóa</span>
                <div className="teacher-course-list">
                  {courses.slice(0, 6).map((course) => {
                    const isActive = activeCourseFilter === course.courseTitle;
                    return (
                      <Link
                        key={course.courseTitle}
                        className={'teacher-course-item' + (isActive ? ' is-active' : '')}
                        to={courseFilterHref(course.courseTitle)}
                        aria-current={isActive ? 'true' : undefined}
                        title={
                          isActive
                            ? `Đang lọc: ${course.courseTitle}, nhấn để bỏ lọc`
                            : `Lọc lịch dạy theo ${course.courseTitle}`
                        }
                      >
                        <span
                          className={
                            'teacher-course-dot course-tone-' + avatarTone(course.courseTitle)
                          }
                          aria-hidden="true"
                        />
                        <span className="teacher-course-name">{course.courseTitle}</span>
                        <span className="teacher-course-count">{course.count}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="teacher-sidebar-footer">
              <Link
                className="teacher-sidebar-profile"
                to="/teacher/thong-tin"
                aria-current={pathname === '/teacher/thong-tin' ? 'page' : undefined}
                title={desktopCollapsed ? `${name}, Giảng viên` : undefined}
              >
                <span
                  className={'teacher-avatar overflow-hidden tone-' + avatarTone(name)}
                  aria-hidden="true"
                >
                  {avatarUrl && !sidebarAvatarFailed ? (
                    <img
                      src={avatarUrl}
                      alt=""
                      className="size-full object-cover"
                      onError={() => setSidebarAvatarFailed(true)}
                    />
                  ) : (
                    getUserInitials(name, 'GV')
                  )}
                </span>
                <span className="teacher-profile-meta">
                  <strong>{name}</strong>
                  <span>Giảng viên</span>
                </span>
              </Link>
            </div>
          </div>
        </aside>

        <div ref={viewportRef} className="teacher-viewport">
          <div className="teacher-aurora-stage" aria-hidden="true">
            <Aurora
              colorStops={TEACHER_AURORA_STOPS}
              amplitude={0}
              blend={0}
              height={0}
              speed={0}
              glow={0}
              scale={1}
              brightness={0}
              layers={1}
              opacity={0}
              lightMode
              mouseInteraction={false}
              intro={false}
              paused
            />
          </div>
          <header className="shell-header teacher-topbar" data-role="teacher">
            <div className="teacher-topbar-left">
              <button
                ref={toggleBtnRef}
                type="button"
                className="icon-button teacher-sidebar-toggle"
                onClick={handleSidebarToggle}
                aria-label={
                  isMobileViewport
                    ? mobileDrawerOpen
                      ? 'Đóng thanh bên'
                      : 'Mở thanh bên'
                    : sidebarCollapsed
                      ? 'Mở rộng thanh bên'
                      : 'Thu gọn thanh bên'
                }
                aria-expanded={isMobileViewport ? mobileDrawerOpen : !sidebarCollapsed}
              >
                <IconLayoutSidebar size={18} stroke={1.75} aria-hidden="true" />
              </button>
              <nav className="teacher-breadcrumb" aria-label="Vị trí trang">
                <Link to="/teacher" className="teacher-breadcrumb-root">
                  {breadcrumb.section}
                </Link>
                <IconChevronRight size={14} className="teacher-breadcrumb-sep" aria-hidden="true" />
                <span className="teacher-breadcrumb-current">{breadcrumb.page}</span>
              </nav>
            </div>

            <div className="shell-actions">
              <button
                type="button"
                className="icon-button teacher-theme-toggle"
                aria-label={
                  theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'
                }
                aria-pressed={theme === 'dark'}
                title={
                  theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'
                }
                onClick={(event) => {
                  toggleTeacherThemeWithRipple(event.currentTarget, reduced);
                }}
              >
                {theme === 'dark' ? (
                  <IconSun size={18} stroke={1.75} aria-hidden="true" />
                ) : (
                  <IconMoon size={18} stroke={1.75} aria-hidden="true" />
                )}
              </button>
              <NavLink
                className="icon-button notification-link"
                to="/teacher/thong-bao"
                aria-label="Thông báo"
                aria-describedby={unreadCount ? 'unread-notification-count' : undefined}
              >
                <IconBell size={19} stroke={1.75} aria-hidden="true" />
                {unreadCount > 0 && (
                  <>
                    <span className="notification-count" aria-hidden="true">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                    <span className="notification-count-description" id="unread-notification-count">
                      {unreadCount} thông báo chưa đọc
                    </span>
                  </>
                )}
              </NavLink>
              <AccountMenu name={name} role="teacher" account={account} avatarUrl={avatarUrl} />
            </div>
          </header>

          <main className="shell-main teacher-main" id="main" tabIndex={-1}>
            {children}
          </main>
        </div>

        {searchOpen && (
          <Modal
            title="Tìm nhanh"
            close={() => setSearchOpen(false)}
            initialFocusId="teacher-quick-search-input"
          >
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const first = quickEntries[0];
                if (first) {
                  setSearchOpen(false);
                  void navigate(first.to);
                }
              }}
            >
              <div className="field">
                <label htmlFor="teacher-quick-search-input">
                  Tìm học viên, khóa học hoặc trang
                </label>
                <input
                  id="teacher-quick-search-input"
                  type="search"
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                />
              </div>
              <div className="teacher-search-results" role="list">
                {quickEntries.length === 0 ? (
                  <p className="muted">Không tìm thấy mục phù hợp.</p>
                ) : (
                  quickEntries.map((entry) => (
                    <button
                      key={entry.to + ':' + entry.label}
                      type="button"
                      role="listitem"
                      className="teacher-search-item"
                      onClick={() => {
                        setSearchOpen(false);
                        void navigate(entry.to);
                      }}
                    >
                      <strong>{entry.label}</strong>
                      <span>{entry.sub}</span>
                    </button>
                  ))
                )}
              </div>
            </form>
          </Modal>
        )}
      </div>
    </TeacherWorkspaceContext.Provider>
  );
}
