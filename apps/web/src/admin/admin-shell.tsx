import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  IconAward,
  IconBell,
  IconBook2,
  IconCalendarEvent,
  IconClock,
  IconCreditCard,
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
import { request } from '../api';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Toaster } from '@/components/ui/sonner';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
  ADMIN_MOBILE_DOCK,
  ADMIN_NAV_GROUPS,
  ADMIN_NAV_ITEMS,
  isNavItemActive,
  resolveAdminBreadcrumb,
  type AdminNavItem,
} from './admin-nav';
import { AdminShellProvider, useAdminShell } from './admin-context';
import { applyAdminThemeToDocument, useAdminTheme } from './admin-theme';

type UserSearchItem = {
  id: string;
  email: string;
  full_name: string;
  role: string;
};

type CourseSearchItem = {
  id: string;
  code: string;
  title: string;
};

type AdmissionSearchItem = {
  id: string;
  full_name: string;
  phone_number?: string;
  status: string;
};

const NAV_ICONS: Record<string, ComponentType<{ className?: string }>> = {
  dashboard: IconLayoutDashboard,
  payments: IconCreditCard,
  enrollments: IconUsersGroup,
  admissions: IconUserPlus,
  courses: IconBook2,
  'academics-detail': IconRoute,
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
  collapsed,
  pathname,
  search,
  navLabel,
  onNavigate,
}: {
  collapsed: boolean;
  pathname: string;
  search: string;
  navLabel: string;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label={navLabel} className="flex flex-col gap-5 py-3">
      {ADMIN_NAV_GROUPS.map((group) => (
        <div
          key={group.id}
          role="group"
          aria-label={group.label}
          className="flex flex-col gap-1 px-2.5"
        >
          {!collapsed && (
            <div className="px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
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
                    'flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    collapsed && 'justify-center px-0',
                    active
                      ? 'bg-[var(--sidebar-accent)] text-[var(--sidebar-accent-foreground)] font-semibold shadow-xs border border-border/70'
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
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<UserSearchItem[]>([]);
  const [courses, setCourses] = useState<CourseSearchItem[]>([]);
  const [admissions, setAdmissions] = useState<AdmissionSearchItem[]>([]);
  const [searching, setSearching] = useState(false);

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

  // Lazy server search runs ONLY when the command palette is open with >= 2 chars.
  useEffect(() => {
    if (!commandOpen || trimmedQuery.length < 2) {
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
        request<{ items: UserSearchItem[] }>(`/users?q=${q}&limit=5`, {
          signal: controller.signal,
        }),
        request<{ items: CourseSearchItem[] }>(`/courses?q=${q}&limit=5`, {
          signal: controller.signal,
        }),
        request<{ items: AdmissionSearchItem[] }>(`/admissions?q=${q}&limit=5`, {
          signal: controller.signal,
        }),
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
  }, [commandOpen, trimmedQuery]);

  const filteredNavItems = useMemo(() => {
    if (!trimmedQuery) return ADMIN_NAV_ITEMS;
    const needle = trimmedQuery.toLowerCase();
    return ADMIN_NAV_ITEMS.filter(
      (item: AdminNavItem) =>
        item.label.toLowerCase().includes(needle) ||
        item.keywords.some((kw) => kw.includes(needle)),
    );
  }, [trimmedQuery]);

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
                {renderNavIcon(item.id, 'size-4')}
                <span>{item.label}</span>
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
                  value={`user ${user.full_name} ${user.email}`}
                  onSelect={() => goTo(`/admin/tai-khoan?q=${encodeURIComponent(user.email)}`)}
                >
                  <IconUserCog className="size-4" />
                  <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                    <span className="truncate font-medium">{user.full_name}</span>
                    <span className="truncate text-xs text-muted-foreground">{user.email}</span>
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
                  <IconBook2 className="size-4" />
                  <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                    <span className="truncate font-medium">{course.title}</span>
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
                  value={`admission ${admission.full_name} ${admission.phone_number ?? ''}`}
                  onSelect={() =>
                    goTo(`/admin/dang-ky?q=${encodeURIComponent(admission.full_name)}`)
                  }
                >
                  <IconUserPlus className="size-4" />
                  <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                    <span className="truncate font-medium">{admission.full_name}</span>
                    {admission.phone_number && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {admission.phone_number}
                      </span>
                    )}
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
        data-admin-sidebar=""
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
            to="/admin"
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
                <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                  Admin
                </span>
              </span>
            )}
          </Link>
        </div>

        <ScrollArea className="flex-1">
          <SidebarNavContent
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
            <SheetTitle className="flex items-center gap-2 text-base font-bold">
              <img
                src={brandLogoSrc}
                alt="FluentDuo"
                width={144}
                height={33}
                className="h-auto w-[144px] shrink-0"
              />
              <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                Admin
              </span>
            </SheetTitle>
          </SheetHeader>
          <ScrollArea className="h-[calc(100dvh-60px)]">
            <SidebarNavContent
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
            <div className="flex min-w-0 items-center gap-2">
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
                    onClick={toggleSidebarCollapsed}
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

              <span aria-hidden="true" className="hidden md:block h-4 w-px bg-border" />

              <Breadcrumb className="min-w-0">
                <BreadcrumbList className="flex-nowrap truncate">
                  <BreadcrumbItem className="hidden sm:inline-flex">
                    <BreadcrumbLink asChild>
                      <Link to="/admin">Quản trị</Link>
                    </BreadcrumbLink>
                  </BreadcrumbItem>
                  {breadcrumb.groupLabel !== breadcrumb.pageLabel && (
                    <>
                      <BreadcrumbSeparator className="hidden sm:inline-flex" />
                      <BreadcrumbItem className="hidden md:inline-flex">
                        <BreadcrumbLink asChild>
                          <Link to={breadcrumb.groupHref}>{breadcrumb.groupLabel}</Link>
                        </BreadcrumbLink>
                      </BreadcrumbItem>
                    </>
                  )}
                  <BreadcrumbSeparator className="hidden sm:inline-flex" />
                  <BreadcrumbItem className="min-w-0">
                    <BreadcrumbPage className="truncate font-semibold">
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
                <IconSearch className="size-4 shrink-0" />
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
                      className="h-5 min-w-5 px-1.5 text-[11px] font-bold tabular-nums"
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

      {/* Mobile 5-Tab Bottom Navigation Dock (only mounted on viewports < 768px) */}
      {isMobile && (
        <nav
          aria-label="Thanh điều hướng nhanh"
          className="nav-dock fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 gap-0.5 border-t border-border bg-card px-1 py-1 md:hidden"
        >
          {ADMIN_MOBILE_DOCK.map((item) => {
            const active = isNavItemActive(item, pathname, search);
            return (
              <Link
                key={item.id}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[10px] font-medium leading-tight no-underline transition-colors',
                  active
                    ? 'bg-primary text-primary-foreground font-semibold'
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
  unreadCount = 0,
  accountMenu,
  children,
}: {
  unreadCount?: number | undefined;
  accountMenu: ReactNode;
  children: ReactNode;
}) {
  return (
    <TooltipProvider delayDuration={150}>
      <AdminShellProvider>
        <AdminShellInner unreadCount={unreadCount} accountMenu={accountMenu}>
          {children}
        </AdminShellInner>
        <Toaster position="bottom-right" />
      </AdminShellProvider>
    </TooltipProvider>
  );
}
