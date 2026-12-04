import { expect, test } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { User } from '../src/api';
import { ADMIN_PERMISSIONS } from '../src/admin/admin-permissions';

const id = '00000000-0000-4000-8000-000000000001';
const user: User = {
  id,
  display_name: 'Quản trị',
  email: 'dashboard@example.invalid',
  roles: ['admin'],
  permissions: [...ADMIN_PERMISSIONS],
  admin_roles: [
    { id: '00000000-0000-4000-8000-000000000099', slug: 'super_admin', name: 'Quản trị tối cao' },
  ],
  status: 'active',
  version: 1,
  must_change_password: false,
  created_at: '2026-10-24T00:00:00Z',
};
const data = {
  as_of: '2026-10-24T10:00:00Z',
  today: '2026-10-24',
  from: '2026-10-01',
  to: '2026-10-24',
  from_instant: '2026-09-30T17:00:00Z',
  to_exclusive: '2026-10-24T17:00:00Z',
  counts: { active_students: 125, active_teachers: 12, active_enrollments: 142, active_courses: 8 },
  receipts: { amount_vnd: 1800000, count: 2 },
  refunds: { amount_vnd: 600000, count: 1 },
  bank_exceptions: 2,
  pending_refunds: {
    count: 1,
    items: [
      {
        id,
        enrollment_id: id,
        student_name: 'Nguyễn Hà',
        amount_vnd: 300000,
        status: 'approved',
        created_at: '2026-10-24T09:00:00Z',
      },
    ],
  },
  lessons_today: {
    count: 1,
    items: [
      {
        id,
        enrollment_id: id,
        student_name: 'Nguyễn Hà',
        teacher_name: 'Trần Lan',
        starts_at: '2026-10-24T08:00:00Z',
        ends_at: '2026-10-24T09:00:00Z',
        status: 'scheduled',
      },
    ],
  },
  pending_payments: {
    count: 1,
    items: [
      {
        id,
        enrollment_id: id,
        student_name: 'Nguyễn Hà',
        amount_vnd: 300000,
        created_at: '2026-10-23T00:00:00Z',
      },
    ],
  },
  admissions: { pending: 2, needs_information: 1 },
  overdue_lessons: {
    count: 1,
    items: [
      {
        id,
        enrollment_id: id,
        student_name: 'Nguyễn Hà',
        teacher_name: 'Trần Lan',
        starts_at: '2026-10-24T08:00:00Z',
        ends_at: '2026-10-24T09:00:00Z',
        status: 'scheduled',
      },
    ],
  },
  low_credits: {
    count: 1,
    items: [
      {
        enrollment_id: id,
        student_name: 'Nguyễn Hà',
        course_title: 'Tiếng Anh giao tiếp',
        available: 0,
        reserved: 1,
      },
    ],
  },
};

test('admin overview consumes one aggregate and its period and drilldowns preserve detail routes', async ({
  page,
}) => {
  const calls: URL[] = [];
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    calls.push(url);
    if (url.pathname.endsWith('/auth/me')) return route.fulfill({ json: user });
    if (url.pathname.endsWith('/admin/dashboard')) return route.fulfill({ json: data });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });
  await page.goto('/admin');
  await expect(
    page.getByRole('heading', { name: 'Tổng quan trung tâm', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('125', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tiền đã thu', exact: true })).toBeVisible();
  const refunds = page.getByRole('region', { name: 'Tiền đã hoàn', exact: true });
  await expect(refunds.getByText(/600\.000/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Xem hồ sơ hoàn tiền' })).toHaveAttribute(
    'href',
    '/admin/thanh-toan?ho-so=' + id,
  );
  await expect(page.getByText('Doanh thu chưa thực hiện')).toHaveCount(0);
  await expect(page.getByText('Đối soát chuyển khoản')).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Xem thanh toán của Nguyễn Hà', exact: true }),
  ).toHaveAttribute('href', '/admin/thanh-toan?ho-so=' + id);
  await expect(
    page.getByRole('link', { name: 'Xem hồ sơ của Nguyễn Hà', exact: true }),
  ).toHaveAttribute('href', '/admin/ho-so?ho-so=' + id);
  expect(
    calls.filter(({ pathname }) =>
      [
        '/api/v1/enrollments',
        '/api/v1/users',
        '/api/v1/payment-records',
        '/api/v1/lessons',
      ].includes(pathname),
    ),
  ).toEqual([]);
  await page.getByLabel('Từ ngày', { exact: true }).fill('2026-10-01');
  await page.getByLabel('Đến ngày', { exact: true }).fill('2026-10-07');
  const changedPeriod = page.waitForResponse((response) =>
    response.url().includes('/admin/dashboard?from=2026-10-01&to=2026-10-07'),
  );
  await page.getByRole('button', { name: 'Xem theo kỳ', exact: true }).click();
  expect((await changedPeriod).ok()).toBe(true);
  await expect(page).toHaveURL(/tu=2026-10-01&den=2026-10-07/);
  const refreshed = page.waitForResponse((response) =>
    response.url().includes('/admin/dashboard?from=2026-10-01&to=2026-10-07'),
  );
  await page.getByRole('button', { name: 'Xem theo kỳ', exact: true }).click();
  expect((await refreshed).ok()).toBe(true);
  await page.goto('/admin/thanh-toan/doi-soat');
  await expect(page.getByRole('heading', { name: 'Hộp thư đối soát chuyển khoản' })).toBeVisible();
  await expect(page.getByText('Không có sự kiện chuyển khoản nào trong mục này.')).toBeVisible();
  expect(calls.some(({ pathname }) => pathname === '/api/v1/billing/webhook-events')).toBe(true);
  expect(
    calls
      .filter(({ pathname }) => pathname === '/api/v1/payment-orders')
      .map(({ searchParams }) => searchParams.get('status'))
      .sort(),
  ).toEqual(['expired', 'pending']);
  await page.getByRole('link', { name: 'Về tổng quan' }).click();
  await expect(page.getByRole('heading', { name: 'Tổng quan trung tâm' })).toBeVisible();
});

test('admin overview distinguishes loading, recoverable error, true zero data and invalid periods', async ({
  page,
}) => {
  let state: 'error' | 'empty' = 'error';
  await page.route('**/api/v1/**', async (route) => {
    if (route.request().url().endsWith('/auth/me')) return route.fulfill({ json: user });
    if (route.request().url().includes('/admin/dashboard')) {
      if (state === 'error')
        return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
      return route.fulfill({
        json: {
          ...data,
          counts: {
            active_students: 0,
            active_teachers: 0,
            active_enrollments: 0,
            active_courses: 0,
          },
          receipts: { amount_vnd: 0, count: 0 },
          refunds: { amount_vnd: 0, count: 0 },
          bank_exceptions: 0,
          pending_refunds: { count: 0, items: [] },
          lessons_today: { count: 0, items: [] },
          pending_payments: { count: 0, items: [] },
          admissions: { pending: 0, needs_information: 0 },
          overdue_lessons: { count: 0, items: [] },
          low_credits: { count: 0, items: [] },
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });
  await page.goto('/admin');
  await expect(page.getByRole('button', { name: 'Thử lại', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tiền đã thu', exact: true })).toHaveCount(0);
  state = 'empty';
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(page.getByText('Hôm nay chưa có buổi học.', { exact: true })).toBeVisible();
  await expect(page.getByText('Không có thanh toán chờ xác nhận.', { exact: true })).toBeVisible();
  await expect(page.getByText('Không có yêu cầu hoàn tiền đang chờ xử lý.')).toBeVisible();
  await page.goto('/admin?tu=2026-01-01&den=2026-04-01');
  await expect(
    page.getByText('Chọn khoảng không quá 90 ngày, tính cả ngày bắt đầu và kết thúc.', {
      exact: true,
    }),
  ).toBeVisible();
});
for (const width of [1440, 1281, 1250, 1200, 1151, 1024, 1001, 801, 768, 390, 320])
  test(`admin dashboard and navigation fit ${width}px`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(data.as_of));
    await page.setViewportSize({ width, height: 960 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/v1/**', async (route) =>
      route.fulfill({
        json: route.request().url().endsWith('/auth/me')
          ? { ...user, display_name: 'Nguyễn Thị Minh Anh - Quản trị viên trung tâm' }
          : data,
      }),
    );
    await page.goto('/admin');
    await expect(
      page.getByRole('heading', { name: 'Tổng quan trung tâm', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Tiền đã hoàn', exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    if (width >= 768) {
      const sidebar = page.locator('[data-admin-sidebar]');
      const topbar = page.locator('[data-admin-topbar]');
      const main = page.locator('#main');
      const sidebarBox = await sidebar.boundingBox();
      const topbarBox = await topbar.boundingBox();
      const mainBox = await main.boundingBox();
      if (!sidebarBox || !topbarBox || !mainBox)
        throw new Error('Admin sidebar and topbar must be visible');
      expect(sidebarBox.x + sidebarBox.width).toBeLessThanOrEqual(mainBox.x + 1);
      for (const control of await topbar
        .locator('.notification-link, .account summary, .account-avatar, .account-meta:visible')
        .all()) {
        const box = await control.boundingBox();
        if (!box) throw new Error('Admin topbar control must be visible');
        expect(box.x + box.width).toBeLessThanOrEqual(topbarBox.x + topbarBox.width + 1);
      }
    } else {
      for (const link of await page.locator('.nav-dock a').all()) {
        await expect(link).toBeInViewport();
        const box = await link.boundingBox();
        expect(box && box.width >= 44 && box.height >= 44).toBe(true);
      }
    }
    const folder = resolve(import.meta.dirname, '../../../.data/admin-dashboard-visual');
    await mkdir(folder, { recursive: true });
    await page.screenshot({ path: resolve(folder, width + '.png'), fullPage: true });
  });
test('student and teacher cannot see the admin overview', async ({ page }) => {
  await page.route('**/api/v1/**', async (route) =>
    route.fulfill({ json: { ...user, roles: ['student', 'teacher'] } }),
  );
  await page.goto('/admin');
  await expect(
    page.getByText('Tài khoản này không có quyền mở trang hoặc địa chỉ không còn hợp lệ.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tổng quan trung tâm', exact: true })).toHaveCount(
    0,
  );
});

test('legacy enrollment links keep the file view and admission links select the requested queue', async ({
  page,
}) => {
  const admissionCalls: string[] = [];
  let dashboards = 0;
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/auth/me')) return route.fulfill({ json: user });
    if (url.pathname.endsWith('/admin/dashboard')) {
      dashboards++;
      return route.fulfill({ json: data });
    }
    if (url.pathname === '/api/v1/enrollments/' + id) {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (url.pathname.endsWith('/admissions'))
      admissionCalls.push(url.searchParams.get('status') ?? '');
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });
  await page.goto('/admin?ho-so=' + id);
  await expect(page.getByRole('heading', { name: 'Hồ sơ học', exact: true })).toBeVisible();
  await expect(
    page.getByText('Hồ sơ này không có trong danh sách của bạn.', { exact: false }),
  ).toBeVisible();
  expect(dashboards).toBe(0);
  await expect(
    page
      .getByRole('navigation', { name: 'Điều hướng chính' })
      .getByRole('link', { name: 'Hồ sơ học', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  await page.goto('/admin/dang-ky?trang-thai=needs_information');
  await expect(page.getByLabel('Trạng thái', { exact: true })).toHaveValue('needs_information');
  await expect.poll(() => admissionCalls).toContain('needs_information');
  const status = page.getByLabel('Trạng thái', { exact: true });
  await page
    .getByRole('navigation', { name: 'Điều hướng chính' })
    .getByRole('link', { name: 'Hồ sơ đăng ký', exact: true })
    .click();
  await expect(status).toHaveValue('pending');
  await expect.poll(() => admissionCalls.at(-1)).toBe('pending');
  await page.goBack();
  await expect(status).toHaveValue('needs_information');
  await status.selectOption('');
  await expect(page).toHaveURL(/trang-thai=$/);
  await expect.poll(() => admissionCalls.at(-1)).toBe('');
  await page.goBack();
  await expect(status).toHaveValue('needs_information');
  await page.goForward();
  await expect(status).toHaveValue('');
});

test('center schedule remains usable with slow names and a concurrent lesson change', async ({
  page,
}) => {
  const lesson = {
    ...data.lessons_today.items[0],
    student_id: '00000000-0000-4000-8000-000000000002',
    teacher_id: id,
    version: 1,
  };
  const filters: (string | null)[] = [];
  let lessonChanged = false;
  let finishLookup = () => {};
  const nameLookup = new Promise<void>((resolve) => {
    finishLookup = resolve;
  });
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/v1/auth/me') return route.fulfill({ json: user });
    if (url.pathname === '/api/v1/lessons') {
      const status = url.searchParams.get('status');
      filters.push(status);
      return route.fulfill({ json: { items: status ? [] : [lesson], next_cursor: null } });
    }
    if (url.pathname === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'test' } });
    if (url.pathname === '/api/v1/lessons/' + id) {
      return route.fulfill({
        json: lessonChanged
          ? { ...lesson, version: 2, status: 'cancelled' }
          : {
              ...lesson,
              actions: { cancellation: 'release', can_reschedule: true, reason_max_length: 100 },
            },
      });
    }
    if (url.pathname === '/api/v1/lessons/' + id + '/cancellations') {
      lessonChanged = true;
      return route.fulfill({ status: 409, json: { code: 'VERSION_CONFLICT' } });
    }
    if (url.pathname.startsWith('/api/v1/students/')) {
      await nameLookup;
      return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });
  await page.goto('/admin/lich-hoc?tuan=2026-10-19');
  await expect(page.getByRole('link', { name: 'Xem buổi học' })).toBeVisible();
  await page.getByLabel('Trạng thái').selectOption('completed');
  await expect.poll(() => filters.at(-1)).toBe('completed');
  await expect(page.getByRole('link', { name: 'Xem buổi học' })).toHaveCount(0);
  await page.getByLabel('Trạng thái').selectOption('');
  await page.getByRole('link', { name: 'Xem buổi học' }).click();
  await expect(page.getByRole('heading', { name: 'Chi tiết buổi học' })).toBeVisible();
  await expect(page.getByText(/^Học viên · /)).toBeVisible();
  finishLookup();
  await page.getByRole('button', { name: 'Hủy buổi học' }).click();
  const dialog = page.getByRole('dialog', { name: 'Hủy buổi học' });
  await dialog.getByLabel('Lý do hủy').fill('Học viên cần đổi lịch');
  await dialog.getByRole('button', { name: 'Xác nhận hủy buổi học' }).click();
  await expect(
    page.getByText('Buổi học đã thay đổi. Kiểm tra lại lịch trước khi thao tác tiếp.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hủy buổi học' })).toHaveCount(0);
});
