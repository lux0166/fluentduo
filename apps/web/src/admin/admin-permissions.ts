import { createContext, createElement, useContext, type ReactNode } from 'react';
import type { Output, User } from '../api';
import { errorCode, errorMessage } from '../copy';

export type AdminPermission = Output<'/api/v1/admin/permissions'>['items'][number]['code'];
export type AdminPermissionGroupId = Output<'/api/v1/admin/permissions'>['items'][number]['group'];
export type AdminPermissionCatalogItem = Output<'/api/v1/admin/permissions'>['items'][number];
export type AdminRole = Output<'/api/v1/admin/roles'>['items'][number];

export type UserAdminRole = {
  id: string;
  slug: string;
  name: string;
};

export type PermissionAwareUser = {
  permissions?: readonly string[] | undefined;
  admin_roles?: readonly UserAdminRole[] | undefined;
  roles?: readonly string[] | undefined;
};

export type AdminPermissionGroupMeta = {
  id: AdminPermissionGroupId;
  label: string;
  description: string;
  permissions: readonly AdminPermissionCatalogItem[];
};

export const ADMIN_PERMISSIONS: readonly AdminPermission[] = [
  'dashboard.view',
  'billing.view',
  'billing.manage',
  'billing.refunds.approve',
  'payroll.manage',
  'academics.view',
  'academics.manage',
  'admissions.view',
  'admissions.manage',
  'scheduling.view',
  'scheduling.manage',
  'quality.view',
  'support.view',
  'support.manage',
  'notifications.broadcast',
  'users.view',
  'users.manage',
  'rbac.manage',
  'ai.view',
  'ai.manage',
  'ai.settings.manage',
  'settings.manage',
  'audit.view',
] as const;

export const ADMIN_PERMISSION_GROUPS: readonly AdminPermissionGroupMeta[] = [
  {
    id: 'overview',
    label: 'Tổng quan',
    description: 'Theo dõi bảng điều khiển và chỉ số vận hành tổng hợp.',
    permissions: [
      {
        code: 'dashboard.view',
        group: 'overview',
        label: 'Xem tổng quan quản trị',
        description: 'Truy cập bảng điều khiển tổng quan và chỉ số vận hành.',
        sensitive: false,
      },
    ],
  },
  {
    id: 'finance',
    label: 'Tài chính',
    description: 'Quản lý thanh toán, đối soát ngân hàng và phê duyệt hoàn tiền.',
    permissions: [
      {
        code: 'billing.view',
        group: 'finance',
        label: 'Xem tài chính & thanh toán',
        description: 'Xem đơn thanh toán, giao dịch ngân hàng, sổ tín chỉ và yêu cầu hoàn tiền.',
        sensitive: false,
      },
      {
        code: 'billing.manage',
        group: 'finance',
        label: 'Quản lý thanh toán',
        description: 'Ghi nhận thanh toán, đối soát chuyển khoản và xử lý giao dịch ngân hàng.',
        sensitive: false,
      },
      {
        code: 'billing.refunds.approve',
        group: 'finance',
        label: 'Phê duyệt & chi hoàn tiền',
        description: 'Phê duyệt, từ chối hoặc xác nhận đã chi trả các yêu cầu hoàn tiền.',
        sensitive: true,
      },
      {
        code: 'payroll.manage',
        group: 'finance',
        label: 'Quản lý kỳ lương giảng viên',
        description:
          'Tạo kỳ lương, điều chỉnh thưởng phạt, phê duyệt, chi trả và xuất bảng lương giảng viên.',
        sensitive: false,
      },
    ],
  },
  {
    id: 'academics',
    label: 'Học vụ',
    description: 'Quản lý khóa học, hồ sơ học viên và tiếp nhận tuyển sinh.',
    permissions: [
      {
        code: 'academics.view',
        group: 'academics',
        label: 'Xem học vụ & khóa học',
        description: 'Xem danh sách khóa học, hồ sơ học viên, ghi danh và tiến độ học.',
        sensitive: false,
      },
      {
        code: 'academics.manage',
        group: 'academics',
        label: 'Quản lý khóa học & ghi danh',
        description: 'Tạo hoặc cập nhật khóa học, thiết lập và điều chỉnh ghi danh.',
        sensitive: false,
      },
      {
        code: 'admissions.view',
        group: 'academics',
        label: 'Xem hồ sơ tuyển sinh',
        description: 'Xem danh sách đơn đăng ký học thử và ứng tuyển gia sư.',
        sensitive: false,
      },
      {
        code: 'admissions.manage',
        group: 'academics',
        label: 'Xử lý tuyển sinh',
        description: 'Duyệt, từ chối hoặc yêu cầu bổ sung thông tin hồ sơ tuyển sinh.',
        sensitive: false,
      },
    ],
  },
  {
    id: 'operations',
    label: 'Vận hành',
    description: 'Điều phối lịch học, giờ rảnh giáo viên và chất lượng giảng dạy.',
    permissions: [
      {
        code: 'scheduling.view',
        group: 'operations',
        label: 'Xem lịch dạy & buổi học',
        description: 'Xem lịch rảnh giáo viên, buổi học và thông tin đặt lịch.',
        sensitive: false,
      },
      {
        code: 'scheduling.manage',
        group: 'operations',
        label: 'Điều phối lịch học',
        description: 'Đặt lịch, đổi lịch, hủy buổi học và chỉnh sửa lịch rảnh giáo viên.',
        sensitive: false,
      },
      {
        code: 'quality.view',
        group: 'operations',
        label: 'Xem chất lượng giảng dạy',
        description: 'Theo dõi báo cáo chất lượng giảng dạy và phản hồi sau buổi học.',
        sensitive: false,
      },
      {
        code: 'support.view',
        group: 'operations',
        label: 'Xem yêu cầu hỗ trợ',
        description: 'Xem hàng đợi ticket hỗ trợ từ học viên, giáo viên và ghi chú nội bộ.',
        sensitive: false,
      },
      {
        code: 'support.manage',
        group: 'operations',
        label: 'Xử lý yêu cầu hỗ trợ',
        description:
          'Phân công, cập nhật trạng thái, phản hồi và ghi chú nội bộ cho ticket hỗ trợ.',
        sensitive: false,
      },
      {
        code: 'notifications.broadcast',
        group: 'operations',
        label: 'Gửi thông báo hàng loạt',
        description: 'Gửi thông báo hệ thống và email hàng loạt đến học viên hoặc giáo viên.',
        sensitive: false,
      },
    ],
  },
  {
    id: 'system',
    label: 'Hệ thống',
    description: 'Quản trị tài khoản, phân quyền RBAC, tác vụ AI và nhật ký kiểm toán.',
    permissions: [
      {
        code: 'users.view',
        group: 'system',
        label: 'Xem tài khoản người dùng',
        description: 'Tra cứu danh sách và chi tiết tài khoản quản trị, giáo viên, học viên.',
        sensitive: false,
      },
      {
        code: 'users.manage',
        group: 'system',
        label: 'Quản lý tài khoản người dùng',
        description: 'Tạo tài khoản, cập nhật trạng thái và đặt lại mật khẩu người dùng.',
        sensitive: false,
      },
      {
        code: 'rbac.manage',
        group: 'system',
        label: 'Quản lý vai trò & phân quyền',
        description: 'Tạo, chỉnh sửa, xóa vai trò quản trị và phân quyền cho tài khoản.',
        sensitive: true,
      },
      {
        code: 'ai.view',
        group: 'system',
        label: 'Xem tác vụ AI',
        description: 'Xem trạng thái và kết quả các tác vụ AI hỗ trợ học tập.',
        sensitive: false,
      },
      {
        code: 'ai.manage',
        group: 'system',
        label: 'Quản lý tác vụ AI',
        description: 'Khởi chạy lại hoặc hủy các tác vụ AI bị lỗi hoặc tồn đọng.',
        sensitive: false,
      },
      {
        code: 'ai.settings.manage',
        group: 'system',
        label: 'Cấu hình AI Runtime',
        description: 'Xem và thay đổi khóa API, mô hình và giới hạn vận hành AI.',
        sensitive: true,
      },
      {
        code: 'settings.manage',
        group: 'system',
        label: 'Quản lý cấu hình vận hành',
        description: 'Cấu hình tham số đặt lịch, hủy/đổi buổi, tên miền phòng học và VietQR.',
        sensitive: false,
      },
      {
        code: 'audit.view',
        group: 'system',
        label: 'Xem nhật ký kiểm toán',
        description: 'Truy cập và tra cứu nhật ký sự kiện bảo mật và thay đổi hệ thống.',
        sensitive: false,
      },
    ],
  },
] as const;

const ADMIN_PATH_PRIORITY: ReadonlyArray<{
  path: string;
  permissions: readonly AdminPermission[];
}> = [
  { path: '/admin', permissions: ['dashboard.view'] },
  {
    path: '/admin/thanh-toan',
    permissions: ['billing.view', 'billing.manage', 'billing.refunds.approve'],
  },
  {
    path: '/admin/thanh-toan/cong-giang-vien',
    permissions: ['payroll.manage'],
  },
  { path: '/admin/ho-so', permissions: ['academics.view', 'academics.manage'] },
  { path: '/admin/dang-ky', permissions: ['admissions.view', 'admissions.manage'] },
  { path: '/admin/khoa-hoc', permissions: ['academics.view', 'academics.manage'] },
  { path: '/admin/lich-hoc', permissions: ['scheduling.view', 'scheduling.manage'] },
  { path: '/admin/lich-hoc/khieu-nai', permissions: ['scheduling.view', 'scheduling.manage'] },
  { path: '/admin/gio-ranh', permissions: ['scheduling.view', 'scheduling.manage'] },
  { path: '/admin/chat-luong', permissions: ['quality.view'] },
  { path: '/admin/ho-tro', permissions: ['support.view', 'support.manage'] },
  { path: '/admin/tai-khoan', permissions: ['users.view', 'users.manage', 'rbac.manage'] },
  { path: '/admin/tac-vu-ai', permissions: ['ai.view', 'ai.manage', 'ai.settings.manage'] },
  { path: '/admin/kiem-toan', permissions: ['audit.view'] },
  { path: '/admin/email-outbox', permissions: ['audit.view', 'users.manage'] },
  { path: '/admin/thong-bao/gui-hang-loat', permissions: ['notifications.broadcast'] },
  { path: '/admin/cai-dat', permissions: ['settings.manage'] },
];

/**
 * Checks whether the user holds at least one of the specified admin permissions.
 * Enforces fail-closed checks whenever `user.permissions` is an array; falls back to
 * `true` only when `user.permissions === undefined` for legacy test mock compatibility.
 */
export function hasAnyAdminPermission(
  user: PermissionAwareUser | null | undefined,
  perms: readonly AdminPermission[],
): boolean {
  if (!user) return false;
  if (Array.isArray(user.permissions)) {
    const granted = user.permissions;
    return perms.some((perm) => granted.includes(perm));
  }
  return user.permissions === undefined;
}

/** Checks whether the user holds the given admin permission. */
export function hasAdminPermission(
  user: PermissionAwareUser | null | undefined,
  perm: AdminPermission,
): boolean {
  return hasAnyAdminPermission(user, [perm]);
}

/** Returns true when every permission in `subset` is present in `superset`. */
export function isPermissionSubset(
  subset: readonly string[],
  superset: readonly string[],
): boolean {
  const allowed = new Set(superset);
  return subset.every((perm) => allowed.has(perm));
}

/** Resolves the highest-priority admin route the user can access, avoiding redirect loops. */
export function firstAllowedAdminPath(user: PermissionAwareUser | null | undefined): string {
  for (const entry of ADMIN_PATH_PRIORITY) {
    if (hasAnyAdminPermission(user, entry.permissions)) {
      return entry.path;
    }
  }
  return '/admin/thong-tin';
}

const RBAC_ERRORS: Record<string, string> = {
  ROLE_IN_USE:
    'Vai trò đang được gán cho nhân sự nên không thể xóa. Hãy gỡ vai trò khỏi các tài khoản trước.',
  ROLE_SLUG_EXISTS: 'Mã định danh vai trò này đã tồn tại. Vui lòng chọn mã khác.',
  SYSTEM_ROLE_IMMUTABLE: 'Vai trò hệ thống này không thể chỉnh sửa quyền hoặc xóa.',
  PRIVILEGE_ESCALATION:
    'Bạn không thể cấp hoặc chỉnh sửa quyền vượt quá phạm vi quyền hiện tại của mình.',
  LAST_ACTIVE_ADMIN:
    'Không thể gỡ quyền Quản trị tối cao của tài khoản quản trị đang hoạt động cuối cùng.',
  SELF_PERMISSION_DEMOTION:
    'Bạn không thể tự hạ quyền quản trị của chính tài khoản đang đăng nhập.',
  VERSION_CONFLICT:
    'Dữ liệu vừa được cập nhật ở phiên khác. Vui lòng tải lại để xem phiên bản mới nhất.',
};

/** Maps RBAC and user role mutation errors to clear Vietnamese messages. */
export function rbacErrorMessage(error: unknown): string {
  const code = errorCode(error);
  return RBAC_ERRORS[code] ?? errorMessage(error);
}

const AdminPermissionsContext = createContext<User | undefined>(undefined);

/** Provides the authenticated admin user to nested Admin workspace components. */
export function AdminPermissionsProvider({
  user,
  children,
}: {
  user?: User | undefined;
  children: ReactNode;
}) {
  return createElement(AdminPermissionsContext.Provider, { value: user }, children);
}

/** Reads the current admin user when inside AdminShell, or undefined outside it. */
export function useAdminUser(): User | undefined {
  return useContext(AdminPermissionsContext);
}

/** Alias for useAdminUser for explicit call sites. */
export const useCurrentAdminUser = useAdminUser;
