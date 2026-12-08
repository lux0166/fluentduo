import { expect, test } from '@playwright/test';
import type { User } from '../src/api';
import { ADMIN_PERMISSIONS } from '../src/admin/admin-permissions';

function makeUser(role: 'student' | 'teacher' | 'admin'): User {
  return {
    id: `00000000-0000-4000-8000-00000000000${role === 'admin' ? 1 : role === 'teacher' ? 2 : 3}`,
    email: `${role}@example.invalid`,
    display_name: role === 'admin' ? 'Admin F01' : role === 'teacher' ? 'GV F01' : 'HV F01',
    roles: [role],
    permissions: role === 'admin' ? [...ADMIN_PERMISSIONS] : [],
    admin_roles:
      role === 'admin'
        ? [{ id: '00000000-0000-4000-8000-000000000099', slug: 'super_admin', name: 'Super Admin' }]
        : [],
    status: 'active',
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };
}

test('forgot password and reset password flow clears URL hash and enforces 12+ char policy', async ({
  page,
}) => {
  const requests: Array<{ path: string; body: unknown }> = [];
  const rawToken = 'a'.repeat(64);
  let failConfirm = false;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/v1/auth/me') {
      return route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } });
    }
    if (path === '/api/v1/auth/csrf') {
      return route.fulfill({ json: { csrf_token: 'b'.repeat(64) } });
    }
    if (path === '/api/v1/auth/password-resets/request' && req.method() === 'POST') {
      requests.push({ path, body: req.postDataJSON() });
      return route.fulfill({ status: 202, json: { accepted: true } });
    }
    if (path === '/api/v1/auth/password-resets/confirm' && req.method() === 'POST') {
      requests.push({ path, body: req.postDataJSON() });
      if (failConfirm) {
        return route.fulfill({ status: 422, json: { code: 'RESET_TOKEN_INVALID_OR_EXPIRED' } });
      }
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/dang-nhap');
  await page.getByRole('link', { name: 'Quên mật khẩu?', exact: true }).click();
  await expect(page).toHaveURL(/\/quen-mat-khau$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Quên mật khẩu' })).toBeVisible();

  await page.getByRole('button', { name: 'Gửi hướng dẫn đặt lại', exact: true }).click();
  await expect(page.getByText('Hãy nhập email.', { exact: true })).toBeVisible();

  await page.getByLabel('Email', { exact: true }).fill('learner@example.invalid');
  await page.getByRole('button', { name: 'Gửi hướng dẫn đặt lại', exact: true }).click();
  await expect(page.getByText(/15 phút/)).toBeVisible();
  expect(requests).toEqual([
    { path: '/api/v1/auth/password-resets/request', body: { email: 'learner@example.invalid' } },
  ]);

  // Visiting /dat-lai-mat-khau without token shows clear error
  await page.goto('/dat-lai-mat-khau');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Yêu cầu đặt lại mật khẩu' })).toHaveAttribute(
    'href',
    '/quen-mat-khau',
  );

  // Visiting /dat-lai-mat-khau#token=... clears hash immediately and handles validation + confirm
  await page.goto(`/dat-lai-mat-khau#token=${rawToken}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Đặt lại mật khẩu' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.location.hash)).toBe('');

  await page.getByLabel('Mật khẩu mới', { exact: true }).fill('short');
  await page.getByLabel('Xác nhận mật khẩu mới', { exact: true }).fill('short');
  await page.getByRole('button', { name: 'Lưu mật khẩu mới', exact: true }).click();
  await expect(
    page.getByText('Nhập mật khẩu mới từ 12 đến 128 ký tự, không chỉ gồm khoảng trắng.'),
  ).toBeVisible();

  await page.getByLabel('Mật khẩu mới', { exact: true }).fill('valid-password-12345');
  await page.getByLabel('Xác nhận mật khẩu mới', { exact: true }).fill('different-password-12345');
  await page.getByRole('button', { name: 'Lưu mật khẩu mới', exact: true }).click();
  await expect(page.getByText('Mật khẩu xác nhận chưa khớp.', { exact: true })).toBeVisible();

  failConfirm = true;
  await page.getByLabel('Xác nhận mật khẩu mới', { exact: true }).fill('valid-password-12345');
  await page.getByRole('button', { name: 'Lưu mật khẩu mới', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(
    'không hợp lệ, đã hết hạn hoặc đã được sử dụng',
  );

  failConfirm = false;
  await page.getByRole('button', { name: 'Lưu mật khẩu mới', exact: true }).click();
  await expect(page.getByText(/Đã đặt lại mật khẩu thành công/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Đăng nhập ngay', exact: true })).toHaveAttribute(
    'href',
    '/dang-nhap',
  );
  expect(requests[requests.length - 1]).toEqual({
    path: '/api/v1/auth/password-resets/confirm',
    body: { token: rawToken, new_password: 'valid-password-12345' },
  });
});

for (const scenario of [
  { role: 'student' as const, route: '/student/ho-so' },
  { role: 'teacher' as const, route: '/teacher/thong-tin' },
  { role: 'admin' as const, route: '/admin/thong-tin' },
]) {
  test(`SessionDevicesCard manages multi-device sessions cleanly on ${scenario.route}`, async ({
    page,
  }) => {
    const user = makeUser(scenario.role);
    let sessions = [
      {
        id: '00000000-0000-4000-8000-000000000101',
        device_label: 'Chrome · Windows',
        ip_address: '203.0.113.10',
        created_at: '2026-12-01T08:00:00Z',
        last_seen_at: '2026-12-01T10:00:00Z',
        expires_at: '2026-12-01T20:00:00Z',
        is_current: true,
      },
      {
        id: '00000000-0000-4000-8000-000000000102',
        device_label: 'Safari · iOS',
        ip_address: '203.0.113.11',
        created_at: '2026-12-01T07:00:00Z',
        last_seen_at: '2026-12-01T09:00:00Z',
        expires_at: '2026-12-01T19:00:00Z',
        is_current: false,
      },
      {
        id: '00000000-0000-4000-8000-000000000103',
        device_label: 'Firefox · macOS',
        ip_address: '203.0.113.12',
        created_at: '2026-12-01T06:00:00Z',
        last_seen_at: '2026-12-01T08:30:00Z',
        expires_at: '2026-12-01T18:30:00Z',
        is_current: false,
      },
    ];

    await page.route('**/api/v1/**', async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      if (path === '/api/v1/auth/me') return route.fulfill({ json: user });
      if (path === '/api/v1/auth/csrf')
        return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
      if (path === '/api/v1/notifications') {
        return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
      }
      if (path === '/api/v1/enrollments' && scenario.role === 'student') {
        return route.fulfill({
          json: {
            items: [
              {
                id: '00000000-0000-4000-8000-000000000201',
                student_id: user.id,
                mentor_id: '00000000-0000-4000-8000-000000000002',
                course_id: '00000000-0000-4000-8000-000000000301',
                course_title_snapshot: 'Giao tiếp 1-1',
                package_units_snapshot: 6,
                agreed_price_vnd: 1800000,
                onboarding_policy_snapshot: 'flexible',
                onboarding_status: 'not_applicable',
                status: 'active',
                version: 1,
                created_at: '2026-01-01T00:00:00Z',
              },
            ],
            next_cursor: null,
          },
        });
      }
      if (path === '/api/v1/auth/sessions' && req.method() === 'GET') {
        return route.fulfill({ json: { items: sessions } });
      }
      if (path === '/api/v1/auth/sessions/others' && req.method() === 'DELETE') {
        sessions = sessions.filter((s) => s.is_current);
        return route.fulfill({ status: 204 });
      }
      if (path.startsWith('/api/v1/auth/sessions/') && req.method() === 'DELETE') {
        const targetId = path.split('/').pop();
        sessions = sessions.filter((s) => s.id !== targetId);
        return route.fulfill({ status: 204 });
      }
      if (path === `/api/v1/students/${user.id}`) {
        return route.fulfill({
          json: {
            user_id: user.id,
            display_name: user.display_name,
            contact: null,
            target_description: 'Giao tiếp',
            timezone: 'Asia/Ho_Chi_Minh',
            weekly_study_goal_days: 4,
            version: 1,
          },
        });
      }
      if (path === `/api/v1/students/${user.id}/ai-consent`) {
        return route.fulfill({ json: { student_id: user.id, allowed: true, version: 1 } });
      }
      if (path === '/api/v1/teachers/me/profile') {
        return route.fulfill({
          json: {
            user_id: user.id,
            display_name: user.display_name,
            bio: '',
            timezone: 'Asia/Ho_Chi_Minh',
            default_meeting_url: null,
            version: 1,
          },
        });
      }
      return route.fulfill({ json: { items: [], next_cursor: null } });
    });

    await page.goto(scenario.route);
    const card = page.getByTestId('session-devices-card');
    await expect(card).toBeVisible();
    await expect(card.getByText('Thiết bị hiện tại', { exact: true })).toBeVisible();
    await expect(card.getByTestId('session-device-row')).toHaveCount(3);

    // Revoke single non-current device
    const safariRow = card.getByTestId('session-device-row').filter({ hasText: 'Safari · iOS' });
    await safariRow.getByRole('button', { name: 'Đăng xuất thiết bị này', exact: true }).click();
    await expect(card.getByTestId('session-device-row')).toHaveCount(2);

    // Revoke all other devices
    await card.getByRole('button', { name: 'Đăng xuất tất cả thiết bị khác', exact: true }).click();
    await expect(card.getByTestId('session-device-row')).toHaveCount(1);
    await expect(card.getByText('Chrome · Windows', { exact: true })).toBeVisible();

    // Responsive check at 320px
    await page.setViewportSize({ width: 320, height: 844 });
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
  });
}
