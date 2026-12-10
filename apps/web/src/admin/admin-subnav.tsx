import { Link } from 'react-router';
import { cn } from '@/lib/utils';
import { hasAnyAdminPermission, useAdminUser, type AdminPermission } from './admin-permissions';

type SubnavTab = {
  id: string;
  to: string;
  label: string;
  requiredPermissions?: readonly AdminPermission[];
};

function AdminUnderlineSubnav({
  label,
  active,
  tabs,
}: {
  label: string;
  active: string;
  tabs: readonly SubnavTab[];
}) {
  const user = useAdminUser();
  const visible = tabs.filter(
    (tab) =>
      !tab.requiredPermissions ||
      tab.requiredPermissions.length === 0 ||
      user === undefined ||
      hasAnyAdminPermission(user, tab.requiredPermissions),
  );
  if (visible.length <= 1) return null;

  return (
    <nav
      aria-label={label}
      className="flex min-w-0 flex-nowrap items-center gap-1 overflow-x-auto border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {visible.map((tab) => {
        const isActive = active === tab.id;
        return (
          <Link
            key={tab.to}
            to={tab.to}
            aria-current={isActive ? 'page' : undefined}
            className={cn(
              'relative inline-flex min-h-9 items-center px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
              isActive
                ? 'text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

const FINANCE_TABS: readonly SubnavTab[] = [
  {
    id: 'payments',
    to: '/admin/thanh-toan',
    label: 'Theo hồ sơ',
    requiredPermissions: ['billing.view', 'billing.manage', 'billing.refunds.approve'],
  },
  {
    id: 'queue',
    to: '/admin/thanh-toan/cho-xu-ly',
    label: 'Chờ xử lý',
    requiredPermissions: ['billing.view', 'billing.manage', 'billing.refunds.approve'],
  },
  {
    id: 'reconciliation',
    to: '/admin/thanh-toan/doi-soat',
    label: 'Đối soát',
    requiredPermissions: ['billing.view', 'billing.manage', 'billing.refunds.approve'],
  },
  {
    id: 'vouchers',
    to: '/admin/thanh-toan/khuyen-mai',
    label: 'Voucher & Chuyển buổi',
    requiredPermissions: ['billing.view', 'billing.manage'],
  },
  {
    id: 'payroll',
    to: '/admin/thanh-toan/cong-giang-vien',
    label: 'Thù lao GV',
    requiredPermissions: [
      'payroll.manage',
      'billing.view',
      'billing.manage',
      'academics.view',
      'academics.manage',
    ],
  },
  {
    id: 'analytics',
    to: '/admin/bao-cao-tai-chinh',
    label: 'Báo cáo BI',
    requiredPermissions: ['billing.view', 'dashboard.view'],
  },
];

export function AdminFinanceSubnav({
  active,
}: {
  active: 'payments' | 'queue' | 'reconciliation' | 'vouchers' | 'payroll' | 'analytics';
}) {
  return <AdminUnderlineSubnav label="Điều hướng tài chính" active={active} tabs={FINANCE_TABS} />;
}

const CATALOG_TABS: readonly SubnavTab[] = [
  {
    id: 'courses',
    to: '/admin/khoa-hoc',
    label: 'Khóa học',
    requiredPermissions: ['academics.view', 'academics.manage'],
  },
  {
    id: 'practice-bank',
    to: '/admin/ngan-hang-cau-hoi',
    label: 'Ngân hàng câu hỏi',
    requiredPermissions: ['academics.manage'],
  },
  {
    id: 'rubrics',
    to: '/admin/thang-danh-gia',
    label: 'Thang đánh giá',
    requiredPermissions: ['academics.view', 'academics.manage'],
  },
];

export function AdminCatalogSubnav({
  active,
}: {
  active: 'courses' | 'practice-bank' | 'rubrics';
}) {
  return <AdminUnderlineSubnav label="Điều hướng giáo trình" active={active} tabs={CATALOG_TABS} />;
}

const SCHEDULE_TABS: readonly SubnavTab[] = [
  {
    id: 'schedule',
    to: '/admin/lich-hoc',
    label: 'Lịch học 1-1',
    requiredPermissions: ['scheduling.view', 'scheduling.manage'],
  },
  {
    id: 'availability',
    to: '/admin/gio-ranh',
    label: 'Giờ rảnh GV',
    requiredPermissions: ['scheduling.view', 'scheduling.manage'],
  },
  {
    id: 'disputes',
    to: '/admin/lich-hoc/khieu-nai',
    label: 'Khiếu nại',
    requiredPermissions: ['scheduling.view', 'scheduling.manage'],
  },
  {
    id: 'substitutes',
    to: '/admin/lich-hoc/day-thay',
    label: 'Dạy thay',
    requiredPermissions: ['scheduling.view', 'scheduling.manage'],
  },
];

export function AdminScheduleSubnav({
  active,
}: {
  active: 'schedule' | 'availability' | 'disputes' | 'substitutes';
}) {
  return <AdminUnderlineSubnav label="Điều hướng lịch học" active={active} tabs={SCHEDULE_TABS} />;
}

const SYSTEM_TABS: readonly SubnavTab[] = [
  {
    id: 'audit',
    to: '/admin/kiem-toan',
    label: 'Nhật ký kiểm toán',
    requiredPermissions: ['audit.view'],
  },
  {
    id: 'email-outbox',
    to: '/admin/email-outbox',
    label: 'Hàng đợi Email',
    requiredPermissions: ['audit.view', 'users.manage'],
  },
  {
    id: 'broadcasts',
    to: '/admin/thong-bao/gui-hang-loat',
    label: 'Thông báo hàng loạt',
    requiredPermissions: ['notifications.broadcast'],
  },
  {
    id: 'settings',
    to: '/admin/cai-dat',
    label: 'Cấu hình vận hành',
    requiredPermissions: ['settings.manage'],
  },
];

export function AdminSystemSubnav({
  active,
}: {
  active: 'audit' | 'email-outbox' | 'broadcasts' | 'settings';
}) {
  return <AdminUnderlineSubnav label="Điều hướng hệ thống" active={active} tabs={SYSTEM_TABS} />;
}
