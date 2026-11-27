import type { ComponentType, ReactNode } from 'react';
import {
  IconBooks,
  IconBuildingBank,
  IconCalendar,
  IconCalendarTime,
  IconChartBar,
  IconChecklist,
  IconClipboardText,
  IconCpu,
  IconHome,
  IconLayoutList,
  IconReceipt,
  IconScale,
  IconShieldCheck,
  IconStar,
  IconUsers,
  IconWallet,
} from '@tabler/icons-react';
import { Link, useLocation } from 'react-router';
import { roles } from '@/copy';
import { Badge } from '@/components/ui/badge';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { AccountDropdown } from './account-dropdown';
import { NotificationBellLink } from './notification-bell-link';

type NavIcon = ComponentType<{ size?: number; stroke?: number; 'aria-hidden'?: boolean | 'true' }>;

type NavItem = {
  to: string;
  label: string;
  icon: NavIcon;
  end?: boolean;
};

type NavGroup = {
  label: string;
  items: NavItem[];
};

const staffNavigation: Record<'teacher' | 'admin', NavGroup[]> = {
  teacher: [
    {
      label: 'Giảng dạy',
      items: [
        { to: '/teacher', label: 'Lịch dạy', icon: IconCalendar, end: true },
        { to: '/teacher/gio-ranh', label: 'Giờ rảnh', icon: IconCalendarTime },
      ],
    },
    {
      label: 'Học viên & Chuyên môn',
      items: [
        { to: '/teacher/hoc-vien', label: 'Học viên', icon: IconLayoutList },
        { to: '/teacher/danh-gia', label: 'Đánh giá', icon: IconChartBar },
        { to: '/teacher/thang-danh-gia', label: 'Thang đánh giá', icon: IconScale },
        { to: '/teacher/chat-luong', label: 'Chất lượng giảng dạy', icon: IconStar },
      ],
    },
  ],
  admin: [
    {
      label: 'Điều hành',
      items: [
        { to: '/admin', label: 'Tổng quan', icon: IconHome, end: true },
        { to: '/admin/lich-hoc', label: 'Lịch học trung tâm', icon: IconCalendar },
        { to: '/admin/gio-ranh', label: 'Giờ rảnh giáo viên', icon: IconCalendarTime },
      ],
    },
    {
      label: 'Học vụ',
      items: [
        { to: '/admin/ho-so', label: 'Hồ sơ học', icon: IconLayoutList },
        { to: '/admin/khoa-hoc', label: 'Khóa học', icon: IconBooks },
        { to: '/admin/dang-ky', label: 'Hồ sơ đăng ký', icon: IconClipboardText },
      ],
    },
    {
      label: 'Tài chính',
      items: [
        { to: '/admin/thanh-toan', label: 'Thanh toán', icon: IconWallet, end: true },
        { to: '/admin/thanh-toan/cho-xu-ly', label: 'Học phí cần xử lý', icon: IconChecklist },
        {
          to: '/admin/thanh-toan/doi-soat',
          label: 'Đối soát chuyển khoản',
          icon: IconBuildingBank,
        },
      ],
    },
    {
      label: 'Hệ thống',
      items: [
        { to: '/admin/tai-khoan', label: 'Tài khoản', icon: IconUsers },
        { to: '/admin/tac-vu-ai', label: 'Giám sát AI', icon: IconCpu },
        { to: '/admin/kiem-toan', label: 'Nhật ký kiểm toán', icon: IconShieldCheck },
        { to: '/admin/chat-luong', label: 'Chất lượng giảng dạy', icon: IconReceipt },
      ],
    },
  ],
};

function StaffSidebarInner({
  role,
  name,
  userId,
  unreadCount,
  account,
  brandFull,
  brandCompact,
  children,
}: {
  role: 'teacher' | 'admin';
  name: string;
  userId?: string | undefined;
  unreadCount?: number | undefined;
  account: ReactNode;
  brandFull: ReactNode;
  brandCompact: ReactNode;
  children: ReactNode;
}) {
  const { pathname, search } = useLocation();
  const { open, isMobile, setOpenMobile } = useSidebar();
  const collapsed = !open && !isMobile;

  const legacyAdminFile =
    role === 'admin' && pathname === '/admin' && new URLSearchParams(search).has('ho-so');
  const viewingTeacherLesson = role === 'teacher' && pathname.startsWith('/teacher/buoi-hoc/');
  const viewingAdminLesson = role === 'admin' && pathname.startsWith('/admin/buoi-hoc/');

  function isItemActive(item: NavItem) {
    if (item.to === '/admin' && legacyAdminFile) return false;
    if (item.to === '/teacher' && viewingTeacherLesson) return true;
    if (item.to === '/admin/lich-hoc' && viewingAdminLesson) return true;
    if (
      item.to === '/admin/ho-so' &&
      ([
        '/admin/tien-bo',
        '/admin/lich-su',
        '/admin/ho-so-moi',
        '/admin/danh-gia',
        '/admin/lo-trinh',
        '/admin/bai-tap',
        '/admin/thang-danh-gia',
      ].includes(pathname) ||
        pathname.startsWith('/admin/bai-tap/') ||
        legacyAdminFile)
    ) {
      return true;
    }
    if (item.end) return pathname === item.to;
    return pathname === item.to || pathname.startsWith(item.to + '/');
  }

  return (
    <>
      <Sidebar mobileTitle={'Điều hướng ' + roles[role]}>
        <SidebarHeader className={cn(collapsed ? 'justify-center px-2' : 'justify-between px-4')}>
          <Link
            to={'/' + role}
            aria-label="FluentDuo"
            onClick={() => setOpenMobile(false)}
            className="brand-link inline-flex min-h-11 items-center rounded-lg focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
          >
            {collapsed ? brandCompact : brandFull}
          </Link>
        </SidebarHeader>

        <SidebarContent>
          <nav aria-label="Điều hướng chính" className="flex flex-col gap-4">
            {staffNavigation[role].map((group) => (
              <SidebarGroup key={group.label}>
                <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
                <SidebarMenu>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = isItemActive(item);
                    return (
                      <SidebarMenuItem key={item.to}>
                        <SidebarMenuButton asChild isActive={active}>
                          <Link
                            to={item.to}
                            aria-current={active ? 'page' : undefined}
                            title={collapsed ? item.label : undefined}
                            onClick={() => setOpenMobile(false)}
                          >
                            <Icon size={19} stroke={1.75} aria-hidden="true" />
                            {!collapsed && <span className="truncate">{item.label}</span>}
                            {collapsed && <span className="sr-only">{item.label}</span>}
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroup>
            ))}
          </nav>
        </SidebarContent>
      </Sidebar>

      <SidebarInset>
        <header
          className="shell-header shell-header-modern sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3 sm:px-6"
          data-role={role}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <SidebarTrigger />
            <Link
              to={'/' + role}
              aria-label="FluentDuo"
              className="inline-flex min-h-11 items-center md:hidden"
            >
              {brandCompact}
            </Link>
            <Badge variant="secondary" className="hidden sm:inline-flex">
              {roles[role]}
            </Badge>
          </div>

          <div className="shell-actions flex shrink-0 items-center gap-2">
            <NotificationBellLink
              to={'/' + role + '/thong-bao'}
              userId={userId}
              unreadCount={unreadCount}
            />
            <AccountDropdown name={name} role={role} account={account} />
          </div>
        </header>

        <main
          className="mx-auto w-full max-w-6xl flex-1 px-3 py-6 sm:px-6 lg:px-8 focus:outline-none"
          id="main"
          tabIndex={-1}
        >
          {children}
        </main>
      </SidebarInset>
    </>
  );
}

export function StaffSidebarShell(props: {
  role: 'teacher' | 'admin';
  name: string;
  userId?: string | undefined;
  unreadCount?: number | undefined;
  account: ReactNode;
  brandFull: ReactNode;
  brandCompact: ReactNode;
  children: ReactNode;
}) {
  return (
    <div data-workspace-shell={props.role} data-role={props.role}>
      <a
        className="skip-link fixed top-3 left-3 z-50 -translate-y-40 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground shadow-md focus:translate-y-0"
        href="#main"
      >
        Đến nội dung chính
      </a>
      <SidebarProvider>
        <StaffSidebarInner {...props} />
      </SidebarProvider>
    </div>
  );
}
