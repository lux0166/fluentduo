import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ADMIN_COMMAND_NAV_ITEMS,
  ADMIN_MOBILE_DOCK,
  ADMIN_NAV_GROUPS,
  ADMIN_NAV_ITEMS,
  filterAdminNavGroups,
  filterAdminNavItems,
  isNavItemActive,
  resolveAdminBreadcrumb,
} from '../src/admin/admin-nav';
import {
  ADMIN_PERMISSIONS,
  firstAllowedAdminPath,
  hasAdminPermission,
  hasAnyAdminPermission,
  isPermissionSubset,
} from '../src/admin/admin-permissions';

test('admin navigation defines focused 4 core groups without duplicate routes or sub-page clutter', () => {
  assert.equal(ADMIN_NAV_GROUPS.length, 4);
  assert.equal(ADMIN_NAV_ITEMS.length, 14);
  assert.equal(
    ADMIN_NAV_ITEMS.some((item) =>
      ['practice-bank', 'lesson-disputes', 'lesson-substitutes', 'analytics', 'payroll'].includes(
        item.id,
      ),
    ),
    false,
  );
  const paths = ADMIN_NAV_ITEMS.map((item) => item.to);
  assert.equal(new Set(paths).size, paths.length);
  const commandPaths = ADMIN_COMMAND_NAV_ITEMS.map((item) => item.to);
  assert.equal(new Set(commandPaths).size, commandPaths.length);
  assert.ok(commandPaths.includes('/admin/thanh-toan/cong-giang-vien'));
  assert.ok(commandPaths.includes('/admin/kiem-toan'));
  assert.ok(commandPaths.includes('/admin/thong-bao/gui-hang-loat'));
  assert.equal(ADMIN_MOBILE_DOCK.length, 5);
});

test('isNavItemActive uses exact matching for /admin and highlights parent sidebar items on sub-pages', () => {
  const dashboard = ADMIN_NAV_ITEMS.find((item) => item.id === 'dashboard');
  const enrollments = ADMIN_NAV_ITEMS.find((item) => item.id === 'enrollments');
  const schedule = ADMIN_NAV_ITEMS.find((item) => item.id === 'schedule');
  const payments = ADMIN_NAV_ITEMS.find((item) => item.id === 'payments');
  const courses = ADMIN_NAV_ITEMS.find((item) => item.id === 'courses');
  assert.ok(dashboard && enrollments && schedule && payments && courses);

  assert.equal(isNavItemActive(dashboard, '/admin'), true);
  assert.equal(isNavItemActive(dashboard, '/admin/'), true);
  assert.equal(isNavItemActive(dashboard, '/admin', '?ho-so=123'), false);
  assert.equal(isNavItemActive(enrollments, '/admin', '?ho-so=123'), true);
  assert.equal(isNavItemActive(dashboard, '/admin/thanh-toan'), false);

  assert.equal(isNavItemActive(schedule, '/admin/lich-hoc'), true);
  assert.equal(isNavItemActive(schedule, '/admin/lich-hoc/khieu-nai'), true);
  assert.equal(isNavItemActive(schedule, '/admin/lich-hoc/day-thay'), true);
  assert.equal(isNavItemActive(schedule, '/admin/buoi-hoc/lesson-123'), true);
  assert.equal(isNavItemActive(payments, '/admin/thanh-toan/cong-giang-vien'), true);
  assert.equal(isNavItemActive(courses, '/admin/khoa-hoc'), true);
});

test('resolveAdminBreadcrumb resolves grouped labels and sub-page breadcrumbs', () => {
  assert.deepEqual(resolveAdminBreadcrumb('/admin'), {
    groupLabel: 'Tổng quan',
    pageLabel: 'Tổng quan',
    groupHref: '/admin',
  });
  assert.deepEqual(resolveAdminBreadcrumb('/admin', '?ho-so=123'), {
    groupLabel: 'Học vụ',
    pageLabel: 'Hồ sơ học',
    groupHref: '/admin/ho-so',
  });
  assert.deepEqual(resolveAdminBreadcrumb('/admin/dang-ky'), {
    groupLabel: 'Đào tạo & Lịch 1-1',
    pageLabel: 'Hồ sơ đăng ký',
    groupHref: '/admin/dang-ky',
  });
  assert.deepEqual(resolveAdminBreadcrumb('/admin/gio-ranh'), {
    groupLabel: 'Đào tạo & Lịch 1-1',
    pageLabel: 'Giờ rảnh GV',
    groupHref: '/admin/gio-ranh',
  });
  assert.deepEqual(resolveAdminBreadcrumb('/admin/buoi-hoc/abc'), {
    groupLabel: 'Vận hành',
    pageLabel: 'Chi tiết buổi học',
    groupHref: '/admin/lich-hoc',
  });
  assert.deepEqual(resolveAdminBreadcrumb('/admin/thanh-toan'), {
    groupLabel: 'Tài chính & Vận hành',
    pageLabel: 'Thanh toán',
    groupHref: '/admin/thanh-toan',
  });
  assert.deepEqual(resolveAdminBreadcrumb('/admin/thanh-toan/cong-giang-vien'), {
    groupLabel: 'Tài chính',
    pageLabel: 'Thù lao giảng viên',
    groupHref: '/admin/thanh-toan/cong-giang-vien',
  });
  assert.deepEqual(resolveAdminBreadcrumb('/admin/thong-bao'), {
    groupLabel: 'Tài khoản',
    pageLabel: 'Thông báo',
    groupHref: '/admin',
  });
  assert.deepEqual(resolveAdminBreadcrumb('/admin/thong-tin'), {
    groupLabel: 'Tài khoản',
    pageLabel: 'Thông tin tài khoản',
    groupHref: '/admin',
  });
  assert.deepEqual(resolveAdminBreadcrumb('/admin/tac-vu-ai/cau-hinh'), {
    groupLabel: 'Hệ thống',
    pageLabel: 'Cấu hình AI',
    groupHref: '/admin/tac-vu-ai',
  });
  assert.deepEqual(resolveAdminBreadcrumb('/admin/tac-vu-ai/job-1'), {
    groupLabel: 'Hệ thống',
    pageLabel: 'Chi tiết tác vụ AI',
    groupHref: '/admin/tac-vu-ai',
  });
  assert.deepEqual(resolveAdminBreadcrumb('/admin/tai-khoan/vai-tro'), {
    groupLabel: 'Hệ thống',
    pageLabel: 'Vai trò & Phân quyền',
    groupHref: '/admin/tai-khoan',
  });
  assert.deepEqual(resolveAdminBreadcrumb('/admin/email-outbox'), {
    groupLabel: 'Hệ thống',
    pageLabel: 'Hàng đợi Email',
    groupHref: '/admin/email-outbox',
  });
  assert.deepEqual(resolveAdminBreadcrumb('/admin/ho-tro'), {
    groupLabel: 'Vận hành',
    pageLabel: 'Hỗ trợ & Ticket',
    groupHref: '/admin/ho-tro',
  });
  assert.deepEqual(resolveAdminBreadcrumb('/admin/lich-hoc/khieu-nai'), {
    groupLabel: 'Vận hành',
    pageLabel: 'Khiếu nại buổi học',
    groupHref: '/admin/lich-hoc',
  });
  assert.deepEqual(resolveAdminBreadcrumb('/admin/cai-dat'), {
    groupLabel: 'Hệ thống',
    pageLabel: 'Cấu hình vận hành',
    groupHref: '/admin/cai-dat',
  });
  assert.deepEqual(resolveAdminBreadcrumb('/admin/thong-bao/gui-hang-loat'), {
    groupLabel: 'Hệ thống',
    pageLabel: 'Thông báo hàng loạt',
    groupHref: '/admin/thong-bao/gui-hang-loat',
  });
});

test('filterAdminNavGroups and firstAllowedAdminPath enforce RBAC permissions fail-closed', () => {
  const superAdmin = { permissions: [...ADMIN_PERMISSIONS] };
  assert.deepEqual(
    filterAdminNavGroups(superAdmin).flatMap((group) => group.items),
    ADMIN_NAV_ITEMS,
  );
  const admissionsOnly = ADMIN_NAV_ITEMS.filter((item) => item.id === 'admissions');
  assert.equal(
    filterAdminNavItems(admissionsOnly, { permissions: ['admissions.manage'] }).length,
    1,
  );
  assert.equal(filterAdminNavItems(admissionsOnly, { permissions: ['academics.view'] }).length, 0);
  assert.equal(firstAllowedAdminPath(superAdmin), '/admin');

  const financeAdmin = {
    permissions: ['billing.view', 'billing.manage', 'billing.refunds.approve', 'payroll.manage'],
  };
  const financeGroups = filterAdminNavGroups(financeAdmin);
  assert.deepEqual(
    financeGroups.map((g) => g.id),
    ['operations'],
  );
  assert.deepEqual(
    financeGroups.flatMap((g) => g.items.map((i) => i.id)),
    ['payments'],
  );
  assert.deepEqual(
    filterAdminNavItems(ADMIN_MOBILE_DOCK, financeAdmin).map((i) => i.id),
    ['payments'],
  );
  assert.equal(firstAllowedAdminPath(financeAdmin), '/admin/thanh-toan');

  const payrollOnlyAdmin = {
    permissions: ['payroll.manage'],
  };
  assert.equal(firstAllowedAdminPath(payrollOnlyAdmin), '/admin/thanh-toan/cong-giang-vien');
  assert.deepEqual(
    filterAdminNavGroups(payrollOnlyAdmin).flatMap((g) => g.items.map((i) => i.to)),
    ['/admin/thanh-toan/cong-giang-vien'],
  );

  const zeroPermsUser = { permissions: [] };
  assert.equal(filterAdminNavGroups(zeroPermsUser).length, 0);
  assert.equal(firstAllowedAdminPath(zeroPermsUser), '/admin/thong-tin');
  assert.equal(hasAdminPermission(zeroPermsUser, 'dashboard.view'), false);

  const legacyMockUser = { roles: ['admin'] };
  assert.equal(hasAnyAdminPermission(legacyMockUser, ['dashboard.view']), true);
  assert.deepEqual(
    filterAdminNavGroups(legacyMockUser).flatMap((group) => group.items),
    ADMIN_NAV_ITEMS,
  );

  const settingsOnlyAdmin = { permissions: ['settings.manage'] };
  assert.equal(firstAllowedAdminPath(settingsOnlyAdmin), '/admin/cai-dat');
  const broadcastOnlyAdmin = { permissions: ['notifications.broadcast'] };
  assert.equal(firstAllowedAdminPath(broadcastOnlyAdmin), '/admin/thong-bao/gui-hang-loat');
  assert.deepEqual(
    filterAdminNavGroups(broadcastOnlyAdmin).flatMap((g) => g.items.map((i) => i.to)),
    ['/admin/thong-bao/gui-hang-loat'],
  );
  const usersManageOnlyAdmin = { permissions: ['users.manage'] };
  assert.deepEqual(
    filterAdminNavGroups(usersManageOnlyAdmin).flatMap((g) => g.items.map((i) => i.to)),
    ['/admin/tai-khoan', '/admin/email-outbox'],
  );

  assert.equal(isPermissionSubset(['billing.view'], ['billing.view', 'billing.manage']), true);
  assert.equal(isPermissionSubset(['rbac.manage'], ['billing.view', 'billing.manage']), false);
});
