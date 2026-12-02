export const ADMIN_PERMISSIONS = [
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

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export type PermissionGroup = 'overview' | 'finance' | 'academics' | 'operations' | 'system';

export interface AdminPermissionCatalogItem {
  code: AdminPermission;
  group: PermissionGroup;
  label: string;
  description: string;
  sensitive: boolean;
}

export const SUPER_ADMIN_ROLE_ID = '00000000-0000-4000-a000-000000000001';

export const SYSTEM_ROLE_IDS = {
  super_admin: SUPER_ADMIN_ROLE_ID,
  finance_admin: '00000000-0000-4000-a000-000000000002',
  academic_admin: '00000000-0000-4000-a000-000000000003',
  operations_admin: '00000000-0000-4000-a000-000000000004',
  auditor: '00000000-0000-4000-a000-000000000005',
} as const;

export const ADMIN_PERMISSION_CATALOG: readonly AdminPermissionCatalogItem[] = [
  {
    code: 'dashboard.view',
    group: 'overview',
    label: 'Xem tổng quan quản trị',
    description: 'Truy cập bảng điều khiển tổng quan và chỉ số vận hành.',
    sensitive: false,
  },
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
    description: 'Phân công, cập nhật trạng thái, phản hồi và ghi chú nội bộ cho ticket hỗ trợ.',
    sensitive: false,
  },
  {
    code: 'notifications.broadcast',
    group: 'operations',
    label: 'Gửi thông báo hàng loạt',
    description: 'Gửi thông báo hệ thống và email hàng loạt đến học viên hoặc giáo viên.',
    sensitive: false,
  },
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
] as const;
