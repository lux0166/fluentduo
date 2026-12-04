import {
  hasAnyAdminPermission,
  type AdminPermission,
  type PermissionAwareUser,
} from './admin-permissions';

export type AdminNavGroupId = 'overview' | 'academics' | 'operations';

export type AdminNavItem = {
  id: string;
  to: string;
  label: string;
  shortLabel: string;
  group: AdminNavGroupId;
  exact?: boolean;
  matchPrefixes?: string[];
  keywords: string[];
  requiredPermissions?: readonly AdminPermission[];
};

export type AdminNavGroup = {
  id: AdminNavGroupId;
  label: string;
  items: AdminNavItem[];
};

export const ADMIN_NAV_GROUPS: AdminNavGroup[] = [
  {
    id: 'overview',
    label: 'Tổng quan',
    items: [
      {
        id: 'dashboard',
        to: '/admin',
        label: 'Tổng quan',
        shortLabel: 'Tổng quan',
        group: 'overview',
        exact: true,
        keywords: ['dashboard', 'tong quan', 'kpi', 'doanh thu', 'chi so'],
        requiredPermissions: ['dashboard.view'],
      },
    ],
  },
  {
    id: 'academics',
    label: 'Đào tạo & Lịch 1-1',
    items: [
      {
        id: 'enrollments',
        to: '/admin/ho-so',
        label: 'Hồ sơ học',
        shortLabel: 'Hồ sơ',
        group: 'academics',
        matchPrefixes: [
          '/admin/ho-so',
          '/admin/ho-so-moi',
          '/admin/yeu-cau-ghi-danh',
          '/admin/tien-bo',
          '/admin/lich-su',
        ],
        keywords: ['ho so', 'ghi danh', 'hoc vien', 'lo trinh', 'mentor'],
        requiredPermissions: ['academics.view', 'academics.manage'],
      },
      {
        id: 'admissions',
        to: '/admin/dang-ky',
        label: 'Hồ sơ đăng ký',
        shortLabel: 'Đăng ký',
        group: 'academics',
        matchPrefixes: ['/admin/dang-ky'],
        keywords: ['tuyen sinh', 'dang ky', 'nhap hoc', 'tu van', 'duyet'],
        requiredPermissions: ['admissions.view', 'admissions.manage'],
      },
      {
        id: 'courses',
        to: '/admin/khoa-hoc',
        label: 'Khóa học & Giáo trình',
        shortLabel: 'Khóa học',
        group: 'academics',
        matchPrefixes: ['/admin/khoa-hoc'],
        keywords: ['khoa hoc', 'giao trinh', 'hoc phi', 'goi hoc', 'catalog'],
        requiredPermissions: ['academics.view', 'academics.manage'],
      },
      {
        id: 'schedule',
        to: '/admin/lich-hoc',
        label: 'Lịch học 1-1',
        shortLabel: 'Lịch học',
        group: 'academics',
        matchPrefixes: ['/admin/lich-hoc', '/admin/buoi-hoc'],
        keywords: ['lich hoc', 'buoi hoc', 'diem danh', 'phong hoc', 'hoc bu'],
        requiredPermissions: ['scheduling.view', 'scheduling.manage'],
      },
      {
        id: 'availability',
        to: '/admin/gio-ranh',
        label: 'Giờ rảnh GV',
        shortLabel: 'Giờ rảnh',
        group: 'academics',
        matchPrefixes: ['/admin/gio-ranh'],
        keywords: ['gio ranh', 'lich trong', 'giao vien', 'slot', 'ca day'],
        requiredPermissions: ['scheduling.view', 'scheduling.manage'],
      },
    ],
  },
  {
    id: 'operations',
    label: 'Thanh toán & Tài khoản',
    items: [
      {
        id: 'payments',
        to: '/admin/thanh-toan',
        label: 'Thanh toán',
        shortLabel: 'Thanh toán',
        group: 'operations',
        matchPrefixes: ['/admin/thanh-toan'],
        keywords: ['thanh toan', 'vietqr', 'so buoi', 'bien lai', 'hoc phi'],
        requiredPermissions: ['billing.view', 'billing.manage', 'billing.refunds.approve'],
      },
      {
        id: 'accounts',
        to: '/admin/tai-khoan',
        label: 'Tài khoản',
        shortLabel: 'Tài khoản',
        group: 'operations',
        matchPrefixes: ['/admin/tai-khoan'],
        keywords: ['tai khoan', 'nguoi dung', 'mat khau', 'phan quyen'],
        requiredPermissions: ['users.view', 'users.manage', 'rbac.manage'],
      },
    ],
  },
];

export const ADMIN_NAV_ITEMS: AdminNavItem[] = ADMIN_NAV_GROUPS.flatMap((group) => group.items);

export const ADMIN_MOBILE_DOCK_IDS = [
  'dashboard',
  'enrollments',
  'courses',
  'payments',
  'admissions',
] as const;

export const ADMIN_MOBILE_DOCK: AdminNavItem[] = ADMIN_MOBILE_DOCK_IDS.map((id) => {
  const found = ADMIN_NAV_ITEMS.find((item) => item.id === id);
  if (!found) {
    throw new Error(`Missing mobile dock nav item: ${id}`);
  }
  return found;
});

/** Check whether a navigation item is visible for the given admin user. */
export function isAdminNavItemAllowed(
  item: AdminNavItem,
  user: PermissionAwareUser | null | undefined,
): boolean {
  if (!item.requiredPermissions || item.requiredPermissions.length === 0) return true;
  if (user === undefined) return true;
  return hasAnyAdminPermission(user, item.requiredPermissions);
}

/** Filter sidebar navigation groups by the user's granted admin permissions, dropping empty groups. */
export function filterAdminNavGroups(
  user: PermissionAwareUser | null | undefined,
): AdminNavGroup[] {
  return ADMIN_NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => isAdminNavItemAllowed(item, user)),
  })).filter((group) => group.items.length > 0);
}

/** Filter flat admin navigation items by the user's granted admin permissions. */
export function filterAdminNavItems(
  items: readonly AdminNavItem[],
  user: PermissionAwareUser | null | undefined,
): AdminNavItem[] {
  return items.filter((item) => isAdminNavItemAllowed(item, user));
}

/** Match the active admin nav item using exact or prefix rules. */
export function isNavItemActive(item: AdminNavItem, pathname: string, search = ''): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  const legacyFile = normalized === '/admin' && new URLSearchParams(search).has('ho-so');
  if (item.id === 'dashboard') {
    return normalized === '/admin' && !legacyFile;
  }
  if (item.id === 'enrollments' && legacyFile) {
    return true;
  }
  if (
    (item.id === 'schedule' &&
      (normalized.startsWith('/admin/lich-hoc/khieu-nai') ||
        normalized.startsWith('/admin/lich-hoc/day-thay'))) ||
    (item.id === 'payments' && normalized.startsWith('/admin/thanh-toan/cong-giang-vien'))
  ) {
    return false;
  }
  if (item.exact) {
    return normalized === item.to;
  }
  if (normalized === item.to) {
    return true;
  }
  if (
    item.matchPrefixes?.some(
      (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
    )
  ) {
    return true;
  }
  return false;
}

export type AdminBreadcrumbInfo = {
  groupLabel: string;
  pageLabel: string;
  groupHref: string;
};

/** Resolve breadcrumb labels for any admin or shared utility route. */
export function resolveAdminBreadcrumb(pathname: string, search = ''): AdminBreadcrumbInfo {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (normalized === '/admin' && new URLSearchParams(search).has('ho-so')) {
    return { groupLabel: 'Học vụ', pageLabel: 'Hồ sơ học', groupHref: '/admin/ho-so' };
  }
  if (normalized === '/admin/thong-bao' || normalized === '/thong-bao') {
    return { groupLabel: 'Tài khoản', pageLabel: 'Thông báo', groupHref: '/admin' };
  }
  if (normalized === '/admin/thong-tin') {
    return { groupLabel: 'Tài khoản', pageLabel: 'Thông tin tài khoản', groupHref: '/admin' };
  }
  if (normalized === '/ho-so-nhan-vien') {
    return { groupLabel: 'Tài khoản', pageLabel: 'Hồ sơ nhân sự', groupHref: '/admin' };
  }
  if (normalized === '/admin/thanh-toan/doi-soat') {
    return {
      groupLabel: 'Tài chính',
      pageLabel: 'Đối soát chuyển khoản',
      groupHref: '/admin/thanh-toan',
    };
  }
  if (normalized === '/admin/thanh-toan/cho-xu-ly') {
    return {
      groupLabel: 'Tài chính',
      pageLabel: 'Hàng đợi thanh toán',
      groupHref: '/admin/thanh-toan',
    };
  }
  if (normalized === '/admin/thanh-toan/cong-giang-vien') {
    return {
      groupLabel: 'Tài chính',
      pageLabel: 'Thù lao giảng viên',
      groupHref: '/admin/thanh-toan/cong-giang-vien',
    };
  }
  if (normalized === '/admin/thanh-toan/khuyen-mai') {
    return {
      groupLabel: 'Tài chính',
      pageLabel: 'Voucher & Chuyển buổi',
      groupHref: '/admin/thanh-toan',
    };
  }
  if (normalized === '/admin/bao-cao-tai-chinh') {
    return {
      groupLabel: 'Tài chính',
      pageLabel: 'Báo cáo tài chính & BI',
      groupHref: '/admin/bao-cao-tai-chinh',
    };
  }
  if (normalized === '/admin/ho-so-moi') {
    return { groupLabel: 'Học vụ', pageLabel: 'Tạo hồ sơ học', groupHref: '/admin/ho-so' };
  }
  if (normalized === '/admin/tien-bo') {
    return { groupLabel: 'Học vụ', pageLabel: 'Tiến bộ học tập', groupHref: '/admin/ho-so' };
  }
  if (normalized === '/admin/lich-su') {
    return { groupLabel: 'Học vụ', pageLabel: 'Nhật ký thay đổi', groupHref: '/admin/ho-so' };
  }
  if (normalized === '/admin/danh-gia') {
    return { groupLabel: 'Học vụ', pageLabel: 'Đánh giá', groupHref: '/admin/lo-trinh' };
  }
  if (normalized === '/admin/bai-tap' || normalized.startsWith('/admin/bai-tap/')) {
    return { groupLabel: 'Học vụ', pageLabel: 'Bài tập', groupHref: '/admin/lo-trinh' };
  }
  if (normalized === '/admin/thang-danh-gia') {
    return { groupLabel: 'Học vụ', pageLabel: 'Thang đánh giá', groupHref: '/admin/lo-trinh' };
  }
  if (normalized.startsWith('/admin/buoi-hoc/')) {
    return { groupLabel: 'Vận hành', pageLabel: 'Chi tiết buổi học', groupHref: '/admin/lich-hoc' };
  }
  if (normalized === '/admin/lich-hoc/dat') {
    return { groupLabel: 'Vận hành', pageLabel: 'Đặt lịch học', groupHref: '/admin/lich-hoc' };
  }
  if (normalized === '/admin/lich-hoc/khieu-nai') {
    return {
      groupLabel: 'Vận hành',
      pageLabel: 'Khiếu nại buổi học',
      groupHref: '/admin/lich-hoc',
    };
  }
  if (normalized === '/admin/lich-hoc/day-thay') {
    return {
      groupLabel: 'Vận hành',
      pageLabel: 'Dạy thay buổi học',
      groupHref: '/admin/lich-hoc',
    };
  }
  if (normalized.startsWith('/admin/hoc-vu/giao-vien/')) {
    return {
      groupLabel: 'Vận hành',
      pageLabel: 'Hiệu suất giáo viên',
      groupHref: '/admin/chat-luong',
    };
  }
  if (normalized === '/admin/tac-vu-ai/cau-hinh') {
    return {
      groupLabel: 'Hệ thống',
      pageLabel: 'Cấu hình AI',
      groupHref: '/admin/tac-vu-ai',
    };
  }
  if (normalized === '/admin/tai-khoan/vai-tro') {
    return {
      groupLabel: 'Hệ thống',
      pageLabel: 'Vai trò & Phân quyền',
      groupHref: '/admin/tai-khoan',
    };
  }
  if (normalized === '/admin/email-outbox') {
    return {
      groupLabel: 'Hệ thống',
      pageLabel: 'Hàng đợi Email',
      groupHref: '/admin/email-outbox',
    };
  }
  if (normalized === '/admin/thong-bao/gui-hang-loat') {
    return {
      groupLabel: 'Hệ thống',
      pageLabel: 'Thông báo hàng loạt',
      groupHref: '/admin/thong-bao/gui-hang-loat',
    };
  }
  if (normalized === '/admin/cai-dat') {
    return {
      groupLabel: 'Hệ thống',
      pageLabel: 'Cấu hình vận hành',
      groupHref: '/admin/cai-dat',
    };
  }
  if (normalized === '/admin/ho-tro' || normalized.startsWith('/admin/ho-tro/')) {
    return {
      groupLabel: 'Vận hành',
      pageLabel: 'Hỗ trợ & Ticket',
      groupHref: '/admin/ho-tro',
    };
  }
  if (normalized === '/admin/ngan-hang-cau-hoi') {
    return {
      groupLabel: 'Học vụ',
      pageLabel: 'Ngân hàng câu hỏi',
      groupHref: '/admin/ngan-hang-cau-hoi',
    };
  }
  if (normalized === '/admin/chat-luong') {
    return {
      groupLabel: 'Vận hành',
      pageLabel: 'Chất lượng dạy',
      groupHref: '/admin/chat-luong',
    };
  }
  if (normalized === '/admin/kiem-toan') {
    return {
      groupLabel: 'Hệ thống',
      pageLabel: 'Nhật ký kiểm toán',
      groupHref: '/admin/kiem-toan',
    };
  }
  if (normalized.startsWith('/admin/tac-vu-ai/')) {
    return {
      groupLabel: 'Hệ thống',
      pageLabel: 'Chi tiết tác vụ AI',
      groupHref: '/admin/tac-vu-ai',
    };
  }

  for (const group of ADMIN_NAV_GROUPS) {
    for (const item of group.items) {
      if (isNavItemActive(item, normalized, search)) {
        return {
          groupLabel: group.label,
          pageLabel: item.label,
          groupHref: item.to,
        };
      }
    }
  }

  return { groupLabel: 'Tổng quan', pageLabel: 'Quản trị', groupHref: '/admin' };
}
