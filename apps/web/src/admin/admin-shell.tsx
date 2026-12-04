import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  IconAward,
  IconBell,
  IconBook2,
  IconCalendarEvent,
  IconClock,
  IconCreditCard,
  IconFileText,
  IconHistory,
  IconLayoutDashboard,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconMenu2,
  IconMoon,
  IconRoute,
  IconSearch,
  IconSparkles,
  IconSun,
  IconUserCog,
  IconUserPlus,
  IconUsersGroup,
} from '@tabler/icons-react';
import { request, type Output, type User } from '../api';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';
import { Button } from '@/admin/ui/button';
import { Badge } from '@/admin/ui/badge';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/admin/ui/breadcrumb';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/admin/ui/command';
import { ScrollArea } from '@/admin/ui/scroll-area';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/admin/ui/sheet';
import { Toaster } from '@/admin/ui/sonner';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/admin/ui/tooltip';
import {
  ADMIN_MOBILE_DOCK,
  ADMIN_NAV_ITEMS,
  filterAdminNavGroups,
  filterAdminNavItems,
  isNavItemActive,
  resolveAdminBreadcrumb,
  type AdminNavGroup,
  type AdminNavItem,
} from './admin-nav';
import {
  AdminPermissionsProvider,
  firstAllowedAdminPath,
  hasAnyAdminPermission,
  useAdminUser,
} from './admin-permissions';
import { AdminShellProvider, useAdminShell } from './admin-context';
import { applyAdminThemeToDocument, useAdminTheme } from './admin-theme';

type UserSearchItem = Output<'/api/v1/users'>['items'][number];
type CourseSearchItem = Output<'/api/v1/courses'>['items'][number];
type AdmissionSearchItem = Output<'/api/v1/admissions'>['items'][number];

const NAV_ICONS: Record<string, ComponentType<{ className?: string }>> = {
  dashboard: IconLayoutDashboard,
  payments: IconCreditCard,
  enrollments: IconUsersGroup,
  admissions: IconUserPlus,
  courses: IconBook2,
  'academics-detail': IconRoute,
  'practice-bank': IconFileText,
  schedule: IconCalendarEvent,
  availability: IconClock,
  quality: IconAward,
  accounts: IconUserCog,
  'ai-jobs': IconSparkles,
  audit: IconHistory,
};

function renderNavIcon(id: string, className = 'size-4 shrink-0') {
  const Icon = NAV_ICONS[id] ?? IconLayoutDashboard;
  return <Icon className={className} />;
}

function SidebarNavContent({
  groups,
  collapsed,
  pathname,
  search,
  navLabel,
  onNavigate,
}: {
  groups: readonly AdminNavGroup[];
  collapsed: boolean;
  pathname: string;
  search: string;
  navLabel: string;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label={navLabel} className="flex flex-col gap-5 py-3">
      {groups.map((group) => (
        <div
          key={group.id}
          role="group"
          aria-label={group.label}
          className="flex flex-col gap-1 px-2.5"
        >
          {!collapsed && (
            <div className="px-2.5 pb-1 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
              {group.label}
            </div>
          )}
          <div className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const active = isNavItemActive(item, pathname, search);
              const link = (
                <Link
                  key={item.id}
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  {...(onNavigate ? { onClick: onNavigate } : {})}
                  className={cn(
                    'flex min-h-11 items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-[14px] leading-[16px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    collapsed && 'justify-center px-0',
                    active
                      ? 'bg-[var(--sidebar-accent)] text-[var(--sidebar-accent-foreground)] font-medium shadow-xs border border-border/70'
                      : 'text-muted-foreground hover:bg-[var(--sidebar-accent)]/70 hover:text-foreground',
                  )}
                >
                  {renderNavIcon(
                    item.id,
                    cn('size-[18px] shrink-0', active && 'text-[var(--accent-brand)]'),
                  )}
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );

              if (!collapsed) return link;

              return (
                <Tooltip key={item.id}>
                  <TooltipTrigger asChild>{link}</TooltipTrigger>
                  <TooltipContent side="right">{item.label}</TooltipContent>
                </Tooltip>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

function AdminCommandPalette() {
  const { commandOpen, setCommandOpen } = useAdminShell();
  const user = useAdminUser();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<UserSearchItem[]>([]);
  const [courses, setCourses] = useState<CourseSearchItem[]>([]);
  const [admissions, setAdmissions] = useState<AdmissionSearchItem[]>([]);
  const [searching, setSearching] = useState(false);

  const canSearchUsers =
    user === undefined || hasAnyAdminPermission(user, ['users.view', 'users.manage']);
  const canSearchCourses =
    user === undefined || hasAnyAdminPermission(user, ['academics.view', 'academics.manage']);
  const canSearchAdmissions =
    user === undefined || hasAnyAdminPermission(user, ['admissions.view', 'admissions.manage']);

  const trimmedQuery = query.trim();

  useEffect(() => {
    if (!commandOpen) {
      setQuery('');
      setUsers([]);
      setCourses([]);
      setAdmissions([]);
      setSearching(false);
    }
  }, [commandOpen]);

  // Lazy server search runs ONLY when the command palette is open with >= 2 chars and matching permissions.
  useEffect(() => {
    if (
      !commandOpen ||
      trimmedQuery.length < 2 ||
      (!canSearchUsers && !canSearchCourses && !canSearchAdmissions)
    ) {
      setUsers([]);
      setCourses([]);
      setAdmissions([]);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearching(true);
      const q = encodeURIComponent(trimmedQuery);
      void Promise.allSettled([
        canSearchUsers
          ? request<{ items: UserSearchItem[] }>(`/users?q=${q}&limit=5`, {
              signal: controller.signal,
            })
          : Promise.resolve({ items: [] as UserSearchItem[] }),
        canSearchCourses
          ? request<{ items: CourseSearchItem[] }>(`/courses?q=${q}&limit=5`, {
              signal: controller.signal,
            })
          : Promise.resolve({ items: [] as CourseSearchItem[] }),
        canSearchAdmissions
          ? request<{ items: AdmissionSearchItem[] }>(`/admissions?q=${q}&limit=5`, {
              signal: controller.signal,
            })
          : Promise.resolve({ items: [] as AdmissionSearchItem[] }),
      ]).then(([uRes, cRes, aRes]) => {
        if (controller.signal.aborted) return;
        setUsers(uRes.status === 'fulfilled' ? uRes.value.items : []);
        setCourses(cRes.status === 'fulfilled' ? cRes.value.items : []);
        setAdmissions(aRes.status === 'fulfilled' ? aRes.value.items : []);
        setSearching(false);
      });
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [commandOpen, trimmedQuery, canSearchUsers, canSearchCourses, canSearchAdmissions]);

  const allowedNavItems = useMemo(() => filterAdminNavItems(ADMIN_NAV_ITEMS, user), [user]);

  const filteredNavItems = useMemo(() => {
    if (!trimmedQuery) return allowedNavItems;
    const needle = trimmedQuery.toLowerCase();
    return allowedNavItems.filter(
      (item: AdminNavItem) =>
        item.label.toLowerCase().includes(needle) ||
        item.keywords.some((kw) => kw.includes(needle)),
    );
  }, [allowedNavItems, trimmedQuery]);

  const goTo = (to: string) => {
    setCommandOpen(false);
    void navigate(to);
  };

  return (
    <CommandDialog
      open={commandOpen}
      onOpenChange={setCommandOpen}
      title="Tìm kiếm nhanh quản trị"
      description="Chuyển nhanh màn hình hoặc tìm người dùng, khóa học, hồ sơ đăng ký"
    >
      <CommandInput
        placeholder="Tìm màn hình, email, khóa học, ứng viên..."
        value={query}
        onValueChange={setQuery}
      />
      <CommandList>
        <CommandEmpty>
          {searching ? 'Đang tìm dữ liệu...' : 'Không tìm thấy kết quả phù hợp.'}
        </CommandEmpty>

        {filteredNavItems.length > 0 && (
          <CommandGroup heading="Điều hướng nhanh">
            {filteredNavItems.map((item) => (
              <CommandItem
                key={item.id}
                value={`${item.label} ${item.keywords.join(' ')}`}
                onSelect={() => goTo(item.to)}
              >
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-[6px] bg-muted/60">
                  {renderNavIcon(item.id, 'size-4')}
                </span>
                <span className="text-[14px] leading-[16px] font-medium">{item.label}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {users.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Tài khoản">
              {users.map((user) => (
                <CommandItem
                  key={user.id}
                  value={`user ${user.display_name} ${user.email}`}
                  onSelect={() => goTo(`/admin/tai-khoan?q=${encodeURIComponent(user.email)}`)}
                >
                  <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-[6px] bg-muted/60">
                    <IconUserCog className="size-4" />
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <span className="truncate text-[14px] leading-[16px] font-medium">
                      {user.display_name}
                    </span>
                    <span className="truncate text-[13px] leading-[16px] font-medium text-muted-foreground">
                      {user.email}
                    </span>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}

        {courses.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Khóa học">
              {courses.map((course) => (
                <CommandItem
                  key={course.id}
                  value={`course ${course.title} ${course.code}`}
                  onSelect={() => goTo(`/admin/khoa-hoc?q=${encodeURIComponent(course.code)}`)}
                >
                  <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-[6px] bg-muted/60">
                    <IconBook2 className="size-4" />
                  </span>
                  <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                    <span className="truncate text-[14px] leading-[16px] font-medium">
                      {course.title}
                    </span>
                    <Badge variant="outline" className="font-mono text-[11px]">
                      {course.code}
                    </Badge>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}

        {admissions.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Hồ sơ đăng ký">
              {admissions.map((admission) => (
                <CommandItem
                  key={admission.id}
                  value={`admission ${admission.display_name} ${admission.email}`}
                  onSelect={() =>
                    goTo(
                      `/admin/dang-ky?q=${encodeURIComponent(admission.email || admission.display_name)}`,
                    )
                  }
                >
                  <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-[6px] bg-muted/60">
                    <IconUserPlus className="size-4" />
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <span className="truncate text-[14px] leading-[16px] font-medium">
                      {admission.display_name}
                    </span>
                    <span className="truncate text-[13px] leading-[16px] font-medium text-muted-foreground">
                      {admission.email}
                    </span>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
      </CommandList>
    </CommandDialog>
  );
}

function AdminShellInner({
  unreadCount = 0,
  accountMenu,
  children,
}: {
  unreadCount?: number | undefined;
  accountMenu: ReactNode;
  children: ReactNode;
}) {
  const { pathname, search } = useLocation();
  const isMobile = useIsMobile();
  const user = useAdminUser();
  const { theme, toggleTheme } = useAdminTheme();
  const {
    sidebarCollapsed,
    toggleSidebarCollapsed,
    mobileMenuOpen,
    setMobileMenuOpen,
    setCommandOpen,
  } = useAdminShell();

  useEffect(() => {
    applyAdminThemeToDocument(theme);
    return () => {
      applyAdminThemeToDocument(null);
    };
  }, [theme]);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname, setMobileMenuOpen]);

  const navGroups = useMemo(() => filterAdminNavGroups(user), [user]);
  const mobileDockItems = useMemo(() => filterAdminNavItems(ADMIN_MOBILE_DOCK, user), [user]);
  const homeHref = useMemo(() => (user ? firstAllowedAdminPath(user) : '/admin'), [user]);
  const breadcrumb = useMemo(() => resolveAdminBreadcrumb(pathname, search), [pathname, search]);
  const brandLogoSrc =
    theme === 'dark' ? '/brand/fluentduo-logo-dark.svg' : '/brand/fluentduo-logo.svg';

  return (
    <div className="admin-workspace flex min-h-dvh w-full bg-background text-foreground">
      <a className="skip-link" href="#main">
        Chuyển tới nội dung
      </a>

      {/* Desktop Collapsible Sidebar */}
      <aside
        id="admin-sidebar"
        data-admin-sidebar=""
        data-slot="sidebar"
        data-state={sidebarCollapsed ? 'collapsed' : 'expanded'}
        aria-label="Thanh bên quản trị"
        className={cn(
          'hidden md:sticky md:top-0 md:flex md:h-dvh md:shrink-0 md:flex-col bg-sidebar text-sidebar-foreground transition-[width] duration-150',
          sidebarCollapsed ? 'w-[68px]' : 'w-[236px]',
        )}
      >
        <div
          className={cn(
            'flex h-14 items-center gap-2.5 px-3.5',
            sidebarCollapsed && 'justify-center px-0',
          )}
        >
          <Link
            to={homeHref}
            aria-label="FluentDuo Quản trị"
            className="flex items-center gap-2 text-foreground no-underline outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
          >
            {sidebarCollapsed ? (
              <img
                src="/brand/fluentduo-symbol.svg"
                alt="FluentDuo"
                width={32}
                height={32}
                className="size-8 shrink-0"
              />
            ) : (
              <span className="flex items-center gap-2">
                <img
                  src={brandLogoSrc}
                  alt="FluentDuo"
                  width={144}
                  height={33}
                  className="h-auto w-[144px] shrink-0"
                />
                <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
                  Admin
                </span>
              </span>
            )}
          </Link>
        </div>

        <ScrollArea className="flex-1">
          <SidebarNavContent
            groups={navGroups}
            collapsed={sidebarCollapsed}
            pathname={pathname}
            search={search}
            navLabel="Điều hướng chính"
          />
        </ScrollArea>
      </aside>

      {/* Mobile Navigation Drawer */}
      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="left" className="w-[272px] p-0 bg-sidebar text-sidebar-foreground">
          <SheetHeader className="border-b border-sidebar-border px-4 py-3.5 text-left">
            <SheetTitle className="flex items-center gap-2 text-base font-semibold">
              <img
                src={brandLogoSrc}
                alt="FluentDuo"
                width={144}
                height={33}
                className="h-auto w-[144px] shrink-0"
              />
              <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
                Admin
              </span>
            </SheetTitle>
          </SheetHeader>
          <ScrollArea className="h-[calc(100dvh-60px)]">
            <SidebarNavContent
              groups={navGroups}
              collapsed={false}
              pathname={pathname}
              search={search}
              navLabel="Điều hướng di động"
              onNavigate={() => setMobileMenuOpen(false)}
            />
          </ScrollArea>
        </SheetContent>
      </Sheet>

      {/* Main Content Workspace Card */}
      <div className="flex min-w-0 flex-1 flex-col md:py-2.5 md:pr-2.5">
        <div className="flex min-w-0 flex-1 flex-col bg-card text-card-foreground md:rounded-2xl md:border md:border-border md:shadow-xs overflow-x-clip">
          {/* Minimal Header Topbar */}
          <header
            data-admin-topbar=""
            className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b border-border bg-card px-2.5 sm:px-5"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Mở menu quản trị"
                className="md:hidden size-11 shrink-0"
              >
                <IconMenu2 className="size-5" />
              </Button>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    data-slot="sidebar-trigger"
                    onClick={toggleSidebarCollapsed}
                    aria-expanded={!sidebarCollapsed}
                    aria-controls="admin-sidebar"
                    aria-label={sidebarCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
                    className="hidden md:inline-flex size-8 shrink-0 text-muted-foreground hover:text-foreground"
                  >
                    {sidebarCollapsed ? (
                      <IconLayoutSidebarLeftExpand className="size-4" />
                    ) : (
                      <IconLayoutSidebarLeftCollapse className="size-4" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {sidebarCollapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
                </TooltipContent>
              </Tooltip>

              <span aria-hidden="true" className="hidden md:block h-4 w-px shrink-0 bg-border" />

              <Breadcrumb className="min-w-0 flex-1">
                <BreadcrumbList className="flex-nowrap">
                  <BreadcrumbItem className="hidden min-w-0 sm:inline-flex">
                    <BreadcrumbLink asChild>
                      <Link to={homeHref} className="max-w-[100px] truncate whitespace-nowrap">
                        Quản trị
                      </Link>
                    </BreadcrumbLink>
                  </BreadcrumbItem>
                  {breadcrumb.groupLabel !== breadcrumb.pageLabel && (
                    <>
                      <BreadcrumbSeparator className="hidden shrink-0 sm:inline-flex" />
                      <BreadcrumbItem className="hidden min-w-0 md:inline-flex">
                        <BreadcrumbLink asChild>
                          <Link
                            to={breadcrumb.groupHref}
                            className="max-w-[140px] truncate whitespace-nowrap"
                          >
                            {breadcrumb.groupLabel}
                          </Link>
                        </BreadcrumbLink>
                      </BreadcrumbItem>
                    </>
                  )}
                  <BreadcrumbSeparator className="hidden shrink-0 sm:inline-flex" />
                  <BreadcrumbItem className="min-w-0 flex-1">
                    <BreadcrumbPage className="block truncate font-medium">
                      {breadcrumb.pageLabel}
                    </BreadcrumbPage>
                  </BreadcrumbItem>
                </BreadcrumbList>
              </Breadcrumb>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCommandOpen(true)}
                aria-label="Tìm kiếm nhanh"
                className="h-9 gap-2 px-2 sm:px-2.5 text-muted-foreground hover:text-foreground"
              >
                <IconSearch data-icon="inline-start" className="size-4 shrink-0" />
                <span className="hidden lg:inline text-xs font-normal">Tìm nhanh...</span>
                <kbd className="hidden sm:inline-flex items-center rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                  ⌘K
                </kbd>
              </Button>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={toggleTheme}
                    aria-label={
                      theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'
                    }
                    className="size-9 shrink-0"
                  >
                    {theme === 'dark' ? (
                      <IconSun className="size-4" />
                    ) : (
                      <IconMoon className="size-4" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {theme === 'dark' ? 'Giao diện sáng' : 'Giao diện tối'}
                </TooltipContent>
              </Tooltip>

              <Link
                className="notification-link"
                to="/admin/thong-bao"
                aria-current={pathname === '/admin/thong-bao' ? 'page' : undefined}
                aria-label="Thông báo"
                aria-describedby={unreadCount > 0 ? 'unread-notification-count' : undefined}
              >
                <IconBell className="size-4 shrink-0" />
                <span className="hidden sm:inline">Thông báo</span>
                {unreadCount > 0 && (
                  <>
                    <Badge
                      variant="destructive"
                      aria-hidden="true"
                      className="h-5 min-w-5 px-1.5 text-[11px] font-medium tabular-nums"
                    >
                      {unreadCount}
                    </Badge>
                    <span className="sr-only" id="unread-notification-count">
                      {unreadCount} thông báo chưa đọc
                    </span>
                  </>
                )}
              </Link>

              {accountMenu}
            </div>
          </header>

          {/* Page Content */}
          <main
            id="main"
            tabIndex={-1}
            inert={mobileMenuOpen || undefined}
            className="flex-1 min-w-0 px-3.5 py-5 pb-24 sm:px-6 sm:py-6 md:pb-6 outline-none"
          >
            {children}
          </main>
        </div>
      </div>

      {/* Mobile Bottom Navigation Dock (only mounted on viewports < 768px) */}
      {isMobile && mobileDockItems.length > 0 && (
        <nav
          aria-label="Thanh điều hướng nhanh"
          className="nav-dock fixed inset-x-0 bottom-0 z-30 grid grid-flow-col auto-cols-fr gap-0.5 border-t border-border bg-card px-1 py-1 md:hidden"
        >
          {mobileDockItems.map((item) => {
            const active = isNavItemActive(item, pathname, search);
            return (
              <Link
                key={item.id}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[10px] font-medium leading-tight no-underline transition-colors',
                  active
                    ? 'bg-primary text-primary-foreground font-medium'
                    : 'bg-card text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                {renderNavIcon(item.id, 'size-[18px] shrink-0')}
                <span className="max-w-full truncate">{item.shortLabel}</span>
              </Link>
            );
          })}
        </nav>
      )}

      <AdminCommandPalette />
    </div>
  );
}

/** Redesigned responsive Admin workspace shell with collapsible sidebar, topbar, command palette, and theme switcher. */
export function AdminShell({
  user,
  unreadCount = 0,
  accountMenu,
  children,
}: {
  user?: User | undefined;
  unreadCount?: number | undefined;
  accountMenu: ReactNode;
  children: ReactNode;
}) {
  return (
    <TooltipProvider delayDuration={150}>
      <AdminPermissionsProvider user={user}>
        <AdminShellProvider>
          <AdminShellInner unreadCount={unreadCount} accountMenu={accountMenu}>
            {children}
          </AdminShellInner>
          <Toaster position="bottom-right" />
        </AdminShellProvider>
      </AdminPermissionsProvider>
    </TooltipProvider>
  );
}
