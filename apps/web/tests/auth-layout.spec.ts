import { expect, test } from '@playwright/test';
import type { User } from '../src/api';

test.describe('reserved vertical scrollbar', () => {
  test('the 320px login fits the usable viewport when the page needs vertical scrolling', async ({
    page,
  }) => {
    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } }),
    );
    await page.setViewportSize({ width: 320, height: 400 });
    await page.goto('/dang-nhap');
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
    const viewport = await page.evaluate(() => ({
      usable: document.documentElement.clientWidth,
      needsScroll: document.documentElement.scrollHeight > document.documentElement.clientHeight,
    }));
    expect(viewport.needsScroll).toBe(true);
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
    for (const control of [
      page.getByLabel('Email', { exact: true }),
      page.getByLabel('Mật khẩu', { exact: true }),
      page.getByRole('button', { name: 'Đăng nhập', exact: true }),
    ]) {
      const box = await control.boundingBox();
      if (!box) throw new Error('Login control must have visible bounds');
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.usable);
    }
  });
});

test('the responsive login keeps fields, actions and settings usable at all five widths', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } }),
  );
  await page.goto('/dang-nhap');
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width >= 768 ? 1024 : 844 });
    await expect(page.getByRole('heading', { level: 1, name: 'Đăng nhập' })).toBeVisible();
    await expect(page.getByLabel('Email', { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toHaveAttribute(
      'type',
      'submit',
    );
    await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeInViewport({
      ratio: 1,
    });
    const layout = await page.locator('.auth-form').evaluate((el) => {
      const box = el.getBoundingClientRect();
      return {
        width: box.width,
        center: box.left + box.width / 2,
        viewport: document.documentElement.clientWidth,
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    });
    expect(layout.width).toBeLessThanOrEqual(460);
    if (width >= 1024) {
      expect(layout.center).toBeGreaterThan(layout.viewport / 2);
      await expect(page.locator('.auth-photo')).toBeVisible();
    } else {
      expect(Math.abs(layout.center - layout.viewport / 2)).toBeLessThan(1);
      await expect(page.locator('.auth-photo')).toBeHidden();
    }
    expect(layout.overflow).toBe(false);
    await expect(page.getByLabel('Chuyển động giao diện')).not.toBeVisible();
    await page.getByLabel('Cài đặt chuyển động', { exact: true }).click();
    await expect(page.getByLabel('Chuyển động giao diện')).toBeInViewport({ ratio: 1 });
    await page.getByLabel('Chuyển động giao diện').selectOption('off');
    await page.getByLabel('Chuyển động giao diện').focus();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Email', { exact: true })).toBeFocused();
    await expect(page.getByLabel('Chuyển động giao diện')).not.toBeVisible();
  }
  await page.getByRole('link', { name: 'Đăng ký đánh giá đầu vào', exact: true }).click();
  await expect(page).toHaveURL(/\/dang-ky$/);
});

test('login retains input through a pending request and announces credential errors beside the field', async ({
  page,
}) => {
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/auth/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/csrf')) await route.fulfill({ json: { csrf_token: 'fixture-csrf' } });
    else if (path.endsWith('/sessions')) {
      await pending;
      await route.fulfill({ status: 401, json: { code: 'INVALID_CREDENTIALS' } });
    } else await route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } });
  });
  await page.goto('/dang-nhap');
  const email = page.getByLabel('Email', { exact: true }),
    password = page.getByLabel('Mật khẩu', { exact: true });
  await email.fill('learner@example.invalid');
  await password.fill('not-an-account-password');
  await page.getByRole('button', { name: 'Hiện mật khẩu' }).click();
  await expect(password).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Ẩn mật khẩu' }).click();
  await expect(password).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Đang xử lý…' })).toBeDisabled();
  release();
  await expect(
    page.getByText('Email hoặc mật khẩu chưa đúng. Hãy kiểm tra và thử lại.', { exact: true }),
  ).toBeVisible();
  await expect(password).toHaveAttribute('aria-invalid', 'true');
  await expect(password).toHaveAttribute('aria-describedby', 'password-error');
  await expect(email).toHaveValue('learner@example.invalid');
  await expect(password).toHaveValue('not-an-account-password');
});

test('password-change validation, logout and the expired-session notice survive the new layout', async ({
  page,
}) => {
  const user: User = {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'learner@example.invalid',
    display_name: 'Học viên',
    status: 'active',
    roles: ['student'],
    permissions: [],
    admin_roles: [],
    must_change_password: true,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };
  let actor: User | null = user;
  const writes: string[] = [];
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (path.endsWith('/auth/me') && actor) await route.fulfill({ json: actor });
    else if (path.endsWith('/auth/csrf'))
      await route.fulfill({ json: { csrf_token: 'fixture-csrf' } });
    else if (path.endsWith('/auth/sessions/current') && req.method() === 'DELETE') {
      actor = null;
      await route.fulfill({ status: 204 });
    } else {
      if (req.method() !== 'GET') writes.push(path);
      await route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } });
    }
  });
  await page.goto('/doi-mat-khau');
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1024 : 844 });
    await expect(page.getByRole('heading', { level: 1, name: 'Đổi mật khẩu' })).toBeVisible();
    await expect(page.getByLabel('Mật khẩu mới', { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Lưu mật khẩu' })).toHaveAttribute(
      'type',
      'submit',
    );
    await expect(page.getByRole('button', { name: 'Lưu mật khẩu' })).toBeInViewport({ ratio: 1 });
  }
  await page.getByLabel('Mật khẩu hiện tại', { exact: true }).fill('not-an-account-password');
  await page.getByLabel('Mật khẩu mới', { exact: true }).fill('            ');
  await page.getByRole('button', { name: 'Lưu mật khẩu' }).click();
  await expect(
    page.getByText('Nhập mật khẩu mới từ 12 đến 128 ký tự, không chỉ gồm khoảng trắng.'),
  ).toBeVisible();
  await expect(page.getByLabel('Mật khẩu mới', { exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await expect(page).toHaveURL(/\/dang-nhap$/);
  actor = { ...user, must_change_password: false };
  await page.goto('/student');
  await expect(
    page.getByText('Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để tiếp tục.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  expect(writes).toEqual([]);
});

test('session bootstrap failure renders an error notice with retry and recovers on retry', async ({
  page,
}) => {
  let calls = 0;
  await page.route('**/api/v1/auth/me', async (route) => {
    calls += 1;
    if (calls === 1) {
      await route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
      return;
    }
    await route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } });
  });
  await page.goto('/student');
  await expect(page.getByRole('alert')).toHaveText('Chưa thể hoàn tất yêu cầu. Hãy thử lại.');
  await expect(page.getByText('Đang tải…')).not.toBeVisible();
  const retry = page.getByRole('button', { name: 'Thử lại', exact: true });
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(page).toHaveURL(/\/dang-nhap$/);
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  expect(calls).toBe(2);
});

test('unknown public routes render a not-found page and empty login shows inline Vietnamese errors', async ({
  page,
}) => {
  let loginPosts = 0;
  await page.route('**/api/v1/auth/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith('/sessions') && req.method() === 'POST') loginPosts += 1;
    await route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } });
  });
  await page.goto('/khong-ton-tai-404');
  await expect(page.getByRole('heading', { level: 1, name: 'Không tìm thấy trang' })).toBeVisible();
  await expect(page).toHaveURL(/\/khong-ton-tai-404$/);

  await page.goto('/dang-nhap');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(2);
  await expect(page.getByText('Hãy nhập email.', { exact: true })).toBeVisible();
  await expect(page.getByText('Hãy nhập mật khẩu.', { exact: true })).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill('khong-hop-le');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(
    page.getByText('Nhập email đúng định dạng, ví dụ ten@example.com.', { exact: true }),
  ).toBeVisible();
  expect(loginPosts).toBe(0);
});
