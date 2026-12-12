import {
  hasAnyAdminPermission,
  type AdminPermission,
  type PermissionAwareUser,
} from './admin-permissions';

export type AdminNavGroupId = 'overview' | 'academics' | 'operations' | 'system';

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
        matchPrefixes: ['/admin/khoa-hoc', '/admin/ngan-hang-cau-hoi', '/admin/thang-danh-gia'],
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
    label: 'Tài chính & Vận hành',
    items: [
      {
        id: 'payments',
        to: '/admin/thanh-toan',
        label: 'Thanh toán',
        shortLabel: 'Thanh toán',
        group: 'operations',
        matchPrefixes: ['/admin/thanh-toan', '/admin/bao-cao-tai-chinh'],
        keywords: ['thanh toan', 'vietqr', 'so buoi', 'bien lai', 'hoc phi', 'hoan tien'],
        requiredPermissions: [
          'billing.view',
          'billing.manage',
          'billing.refunds.approve',
          'payroll.manage',
        ],
      },
      {
        id: 'support',
        to: '/admin/ho-tro',
        label: 'Hỗ trợ',
        shortLabel: 'Hỗ trợ',
        group: 'operations',
        matchPrefixes: ['/admin/ho-tro'],
        keywords: ['ho tro', 'ticket', 'yeu cau', 'sla', 'cskh'],
        requiredPermissions: ['support.view', 'support.manage'],
      },
      {
        id: 'quality',
        to: '/admin/chat-luong',
        label: 'Chất lượng dạy',
        shortLabel: 'Chất lượng',
        group: 'operations',
        matchPrefixes: ['/admin/chat-luong', '/admin/hoc-vu/giao-vien'],
        keywords: ['chat luong', 'danh gia', 'giao vien', 'hieu suat', 'rating'],
        requiredPermissions: ['quality.view'],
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
        keywords: ['tai khoan', 'nguoi dung', 'mat khau', 'phan quyen', 'vai tro'],
        requiredPermissions: ['users.view', 'users.manage', 'rbac.manage'],
      },
      {
        id: 'ai-jobs',
        to: '/admin/tac-vu-ai',
        label: 'Tác vụ AI',
        shortLabel: 'AI',
        group: 'system',
        matchPrefixes: ['/admin/tac-vu-ai'],
        keywords: ['ai', 'tac vu', 'gemini', 'cham bai', 'cau hinh ai'],
        requiredPermissions: ['ai.view', 'ai.manage', 'ai.settings.manage'],
      },
      {
        id: 'audit',
        to: '/admin/kiem-toan',
        label: 'Nhật ký kiểm toán',
        shortLabel: 'Kiểm toán',
        group: 'system',
        matchPrefixes: ['/admin/kiem-toan', '/admin/email-outbox'],
        keywords: ['kiem toan', 'audit', 'nhat ky', 'lich su', 'outbox', 'email'],
        requiredPermissions: ['audit.view', 'users.manage'],
      },
      {
        id: 'broadcasts',
        to: '/admin/thong-bao/gui-hang-loat',
        label: 'Thông báo hàng loạt',
        shortLabel: 'Thông báo',
        group: 'system',
        matchPrefixes: ['/admin/thong-bao/gui-hang-loat'],
        keywords: ['thong bao', 'broadcast', 'gui hang loat'],
        requiredPermissions: ['notifications.broadcast'],
      },
      {
        id: 'settings',
        to: '/admin/cai-dat',
        label: 'Cấu hình',
        shortLabel: 'Cấu hình',
        group: 'system',
        matchPrefixes: ['/admin/cai-dat'],
        keywords: ['cai dat', 'cau hinh', 'chinh sach', 'vietqr', 'he thong'],
        requiredPermissions: ['settings.manage'],
      },
    ],
  },
];

export const ADMIN_NAV_ITEMS: AdminNavItem[] = ADMIN_NAV_GROUPS.flatMap((group) => group.items);

const ADMIN_SUBPAGE_NAV_ITEMS: AdminNavItem[] = [
  {
    id: 'practice-bank',
    to: '/admin/ngan-hang-cau-hoi',
    label: 'Ngân hàng câu hỏi',
    shortLabel: 'Ngân hàng đề',
    group: 'academics',
    keywords: ['ngan hang', 'cau hoi', 'de thi', 'ielts', 'toeic', 'practice'],
    requiredPermissions: ['academics.manage'],
  },
  {
    id: 'rubrics',
    to: '/admin/thang-danh-gia',
    label: 'Thang đánh giá',
    shortLabel: 'Thang điểm',
    group: 'academics',
    keywords: ['rubric', 'thang danh gia', 'tieu chi', 'cham diem'],
    requiredPermissions: ['academics.view', 'academics.manage'],
  },
  {
    id: 'enrollment-requests',
    to: '/admin/yeu-cau-ghi-danh',
    label: 'Yêu cầu ghi danh',
    shortLabel: 'Yêu cầu',
    group: 'academics',
    keywords: ['bao luu', 'doi giao vien', 'hoc lai', 'yeu cau ghi danh'],
    requiredPermissions: ['academics.manage'],
  },
  {
    id: 'disputes',
    to: '/admin/lich-hoc/khieu-nai',
    label: 'Khiếu nại buổi học',
    shortLabel: 'Khiếu nại',
    group: 'academics',
    keywords: ['khieu nai', 'dispute', 'giao vien vang', 'hoan buoi'],
    requiredPermissions: ['scheduling.view', 'scheduling.manage'],
  },
  {
    id: 'substitutes',
    to: '/admin/lich-hoc/day-thay',
    label: 'Dạy thay buổi học',
    shortLabel: 'Dạy thay',
    group: 'academics',
    keywords: ['day thay', 'substitute', 'thay giao vien'],
    requiredPermissions: ['scheduling.view', 'scheduling.manage'],
  },
  {
    id: 'billing-queue',
    to: '/admin/thanh-toan/cho-xu-ly',
    label: 'Học phí cần xử lý',
    shortLabel: 'Chờ xử lý',
    group: 'operations',
    keywords: ['hang doi', 'cho xu ly', 'hoan tien', 'giao dich cho'],
    requiredPermissions: ['billing.view', 'billing.manage', 'billing.refunds.approve'],
  },
  {
    id: 'reconciliation',
    to: '/admin/thanh-toan/doi-soat',
    label: 'Đối soát chuyển khoản',
    shortLabel: 'Đối soát',
    group: 'operations',
    keywords: ['doi soat', 'webhook', 'chuyen khoan', 'ngan hang'],
    requiredPermissions: ['billing.view', 'billing.manage', 'billing.refunds.approve'],
  },
  {
    id: 'vouchers',
    to: '/admin/thanh-toan/khuyen-mai',
    label: 'Voucher & Chuyển buổi',
    shortLabel: 'Khuyến mãi',
    group: 'operations',
    keywords: ['voucher', 'khuyen mai', 'ma giam gia', 'chuyen buoi'],
    requiredPermissions: ['billing.view', 'billing.manage'],
  },
  {
    id: 'payroll',
    to: '/admin/thanh-toan/cong-giang-vien',
    label: 'Thù lao giảng viên',
    shortLabel: 'Thù lao',
    group: 'operations',
    keywords: ['thu lao', 'luong', 'payroll', 'bang luong', 'cong giang vien'],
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
    label: 'Báo cáo tài chính & BI',
    shortLabel: 'Báo cáo BI',
    group: 'operations',
    keywords: ['bao cao', 'tai chinh', 'bi', 'doanh thu', 'csv', 'thong ke'],
    requiredPermissions: ['billing.view', 'dashboard.view'],
  },
  {
    id: 'roles',
    to: '/admin/tai-khoan/vai-tro',
    label: 'Vai trò & Phân quyền',
    shortLabel: 'Phân quyền',
    group: 'system',
    keywords: ['vai tro', 'rbac', 'phan quyen', 'quyen han'],
    requiredPermissions: ['rbac.manage'],
  },
  {
    id: 'ai-settings',
    to: '/admin/tac-vu-ai/cau-hinh',
    label: 'Cấu hình AI',
    shortLabel: 'Cấu hình AI',
    group: 'system',
    keywords: ['cau hinh ai', 'model', 'gemini', 'openai'],
    requiredPermissions: ['ai.settings.manage'],
  },
  {
    id: 'email-outbox',
    to: '/admin/email-outbox',
    label: 'Hàng đợi Email',
    shortLabel: 'Email Outbox',
    group: 'system',
    keywords: ['email', 'outbox', 'gui lai', 'dead letter'],
    requiredPermissions: ['audit.view', 'users.manage'],
  },
];

export const ADMIN_COMMAND_NAV_ITEMS: AdminNavItem[] = [
  ...ADMIN_NAV_ITEMS,
  ...ADMIN_SUBPAGE_NAV_ITEMS,
];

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

/** Resolve role-appropriate destination for multi-permission sidebar items so narrow roles never hit 403. */
function resolveAdminNavItemForUser(
  item: AdminNavItem,
  user: PermissionAwareUser | null | undefined,
): AdminNavItem {
  if (!user || !Array.isArray(user.permissions)) return item;
  if (
    item.id === 'payments' &&
    !hasAnyAdminPermission(user, ['billing.view', 'billing.manage', 'billing.refunds.approve']) &&
    hasAnyAdminPermission(user, ['payroll.manage'])
  ) {
    return {
      ...item,
      to: '/admin/thanh-toan/cong-giang-vien',
      label: 'Thù lao GV',
      shortLabel: 'Thù lao',
    };
  }
  if (
    item.id === 'audit' &&
    !hasAnyAdminPermission(user, ['audit.view']) &&
    hasAnyAdminPermission(user, ['users.manage'])
  ) {
    return {
      ...item,
      to: '/admin/email-outbox',
      label: 'Hàng đợi Email',
      shortLabel: 'Email',
    };
  }
  return item;
}

/** Filter sidebar navigation groups by the user's granted admin permissions, dropping empty groups. */
export function filterAdminNavGroups(
  user: PermissionAwareUser | null | undefined,
): AdminNavGroup[] {
  return ADMIN_NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items
      .filter((item) => isAdminNavItemAllowed(item, user))
      .map((item) => resolveAdminNavItemForUser(item, user)),
  })).filter((group) => group.items.length > 0);
}

/** Filter flat admin navigation items by the user's granted admin permissions. */
export function filterAdminNavItems(
  items: readonly AdminNavItem[],
  user: PermissionAwareUser | null | undefined,
): AdminNavItem[] {
  return items
    .filter((item) => isAdminNavItemAllowed(item, user))
    .map((item) => resolveAdminNavItemForUser(item, user));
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
    return { groupLabel: 'Học vụ', pageLabel: 'Thang đánh giá', groupHref: '/admin/khoa-hoc' };
  }
  if (normalized === '/admin/yeu-cau-ghi-danh') {
    return { groupLabel: 'Học vụ', pageLabel: 'Ghi danh & Thay đổi', groupHref: '/admin/ho-so' };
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
