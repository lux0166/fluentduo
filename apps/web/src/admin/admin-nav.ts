import {
  hasAnyAdminPermission,
  type AdminPermission,
  type PermissionAwareUser,
} from './admin-permissions';

export type AdminNavGroupId = 'overview' | 'finance' | 'academics' | 'operations' | 'system';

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
    id: 'finance',
    label: 'Tài chính',
    items: [
      {
        id: 'payments',
        to: '/admin/thanh-toan',
        label: 'Thanh toán',
        shortLabel: 'Thanh toán',
        group: 'finance',
        matchPrefixes: ['/admin/thanh-toan'],
        keywords: ['thanh toan', 'vietqr', 'hoan tien', 'doi soat', 'so buoi', 'bien lai'],
        requiredPermissions: ['billing.view', 'billing.manage', 'billing.refunds.approve'],
      },
      {
        id: 'payroll',
        to: '/admin/thanh-toan/cong-giang-vien',
        label: 'Thù lao giảng viên',
        shortLabel: 'Thù lao GV',
        group: 'finance',
        matchPrefixes: ['/admin/thanh-toan/cong-giang-vien'],
        keywords: ['thu lao', 'luong', 'payroll', 'giang vien', 'chi tra', 'cong day'],
        requiredPermissions: ['payroll.manage', 'billing.view', 'billing.manage'],
      },
      {
        id: 'analytics',
        to: '/admin/bao-cao-tai-chinh',
        label: 'Báo cáo tài chính & BI',
        shortLabel: 'Tài chính BI',
        group: 'finance',
        matchPrefixes: ['/admin/bao-cao-tai-chinh'],
        keywords: [
          'bao cao',
          'tai chinh',
          'deferred',
          'recognized',
          'gross margin',
          'bien loi nhuan',
          'utilization',
          'retention',
          'cohort',
          'csv',
          'bi',
        ],
        requiredPermissions: ['billing.view', 'dashboard.view'],
      },
    ],
  },
  {
    id: 'academics',
    label: 'Học vụ',
    items: [
      {
        id: 'enrollments',
        to: '/admin/ho-so',
        label: 'Hồ sơ học',
        shortLabel: 'Hồ sơ',
        group: 'academics',
        matchPrefixes: ['/admin/ho-so', '/admin/ho-so-moi', '/admin/yeu-cau-ghi-danh'],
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
        label: 'Khóa học',
        shortLabel: 'Khóa học',
        group: 'academics',
        matchPrefixes: ['/admin/khoa-hoc'],
        keywords: ['khoa hoc', 'hoc phi', 'goi hoc', 'catalog'],
        requiredPermissions: ['academics.view', 'academics.manage'],
      },
      {
        id: 'academics-detail',
        to: '/admin/lo-trinh',
        label: 'Lộ trình & bài tập',
        shortLabel: 'Học vụ',
        group: 'academics',
        matchPrefixes: [
          '/admin/lo-trinh',
          '/admin/danh-gia',
          '/admin/bai-tap',
          '/admin/tien-bo',
          '/admin/lich-su',
          '/admin/thang-danh-gia',
        ],
        keywords: ['lo trinh', 'bai tap', 'thang danh gia', 'rubric', 'hoc vu'],
        requiredPermissions: ['academics.view', 'academics.manage'],
      },
      {
        id: 'practice-bank',
        to: '/admin/ngan-hang-cau-hoi',
        label: 'Ngân hàng câu hỏi',
        shortLabel: 'Ngân hàng đề',
        group: 'academics',
        keywords: ['ngan hang cau hoi', 'nhap de', 'de thi', 'kho luyen de', 'json'],
        requiredPermissions: ['academics.manage'],
      },
    ],
  },
  {
    id: 'operations',
    label: 'Vận hành',
    items: [
      {
        id: 'schedule',
        to: '/admin/lich-hoc',
        label: 'Lịch học',
        shortLabel: 'Lịch học',
        group: 'operations',
        matchPrefixes: ['/admin/lich-hoc', '/admin/buoi-hoc'],
        keywords: ['lich hoc', 'buoi hoc', 'diem danh', 'phong hoc'],
        requiredPermissions: ['scheduling.view', 'scheduling.manage'],
      },
      {
        id: 'lesson-disputes',
        to: '/admin/lich-hoc/khieu-nai',
        label: 'Khiếu nại buổi học',
        shortLabel: 'Khiếu nại',
        group: 'operations',
        matchPrefixes: ['/admin/lich-hoc/khieu-nai'],
        keywords: ['khieu nai', 'tranh chap', 'giao vien vang', 'hoan buoi', 'dispute'],
        requiredPermissions: ['scheduling.view', 'scheduling.manage'],
      },
      {
        id: 'lesson-substitutes',
        to: '/admin/lich-hoc/day-thay',
        label: 'Dạy thay buổi học',
        shortLabel: 'Dạy thay',
        group: 'operations',
        matchPrefixes: ['/admin/lich-hoc/day-thay'],
        keywords: ['day thay', 'substitute', 'nho day'],
        requiredPermissions: ['scheduling.view', 'scheduling.manage'],
      },
      {
        id: 'availability',
        to: '/admin/gio-ranh',
        label: 'Giờ rảnh GV',
        shortLabel: 'Giờ rảnh',
        group: 'operations',
        matchPrefixes: ['/admin/gio-ranh'],
        keywords: ['gio ranh', 'lich trong', 'giao vien', 'slot', 'ca day'],
        requiredPermissions: ['scheduling.view', 'scheduling.manage'],
      },
      {
        id: 'quality',
        to: '/admin/chat-luong',
        label: 'Chất lượng dạy',
        shortLabel: 'Chất lượng',
        group: 'operations',
        matchPrefixes: ['/admin/chat-luong', '/admin/hoc-vu/giao-vien'],
        keywords: ['chat luong', 'nhan xet', 'giao vien', 'ky danh gia'],
        requiredPermissions: ['quality.view'],
      },
      {
        id: 'support',
        to: '/admin/ho-tro',
        label: 'Hỗ trợ & Ticket',
        shortLabel: 'Hỗ trợ',
        group: 'operations',
        matchPrefixes: ['/admin/ho-tro'],
        keywords: ['ho tro', 'support', 'ticket', 'cskh', 'khieu nai'],
        requiredPermissions: ['support.view', 'support.manage'],
      },
    ],
  },
  {
    id: 'system',
    label: 'Hệ thống',
    items: [
      {
        id: 'accounts',
        to: '/admin/tai-khoan',
        label: 'Tài khoản',
        shortLabel: 'Tài khoản',
        group: 'system',
        matchPrefixes: ['/admin/tai-khoan'],
        keywords: ['tai khoan', 'nguoi dung', 'mat khau', 'phan quyen'],
        requiredPermissions: ['users.view', 'users.manage', 'rbac.manage'],
      },
      {
        id: 'ai-jobs',
        to: '/admin/tac-vu-ai',
        label: 'Tác vụ AI',
        shortLabel: 'Tác vụ AI',
        group: 'system',
        matchPrefixes: ['/admin/tac-vu-ai'],
        keywords: [
          'ai',
          'tac vu ai',
          'hang doi',
          'cham diem',
          'cau hinh ai',
          'api key',
          'gemini',
          'openai',
        ],
        requiredPermissions: ['ai.view', 'ai.manage', 'ai.settings.manage'],
      },
      {
        id: 'audit',
        to: '/admin/kiem-toan',
        label: 'Nhật ký kiểm toán',
        shortLabel: 'Kiểm toán',
        group: 'system',
        matchPrefixes: ['/admin/kiem-toan'],
        keywords: ['kiem toan', 'audit', 'nhat ky', 'log', 'lich su'],
        requiredPermissions: ['audit.view'],
      },
      {
        id: 'email-outbox',
        to: '/admin/email-outbox',
        label: 'Hàng đợi Email',
        shortLabel: 'Email Outbox',
        group: 'system',
        matchPrefixes: ['/admin/email-outbox'],
        keywords: ['email', 'outbox', 'thu dien tu', 'dead letter', 'retry', 'gui lai'],
        requiredPermissions: ['audit.view', 'users.manage'],
      },
      {
        id: 'broadcasts',
        to: '/admin/thong-bao/gui-hang-loat',
        label: 'Thông báo hàng loạt',
        shortLabel: 'Broadcast',
        group: 'system',
        matchPrefixes: ['/admin/thong-bao/gui-hang-loat'],
        keywords: ['thong bao', 'broadcast', 'gui hang loat', 'email', 'hoc vien', 'giao vien'],
        requiredPermissions: ['notifications.broadcast'],
      },
      {
        id: 'platform-settings',
        to: '/admin/cai-dat',
        label: 'Cấu hình vận hành',
        shortLabel: 'Cấu hình',
        group: 'system',
        matchPrefixes: ['/admin/cai-dat'],
        keywords: ['cai dat', 'cau hinh', 'chinh sach', 'lich hoc', 'vietqr', 'meeting'],
        requiredPermissions: ['settings.manage'],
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

/** Return the active admin sidebar navigation item id for a route. */
export function resolveActiveAdminNavId(pathname: string, search = ''): string | undefined {
  return ADMIN_NAV_ITEMS.find((item) => isNavItemActive(item, pathname, search))?.id;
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
