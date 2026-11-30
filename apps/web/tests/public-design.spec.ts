import { expect, test } from '@playwright/test';
import type { User } from '../src/api';

const learner: User = {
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

const routes = [
  { path: '/dang-nhap', title: 'Đăng nhập', control: 'Email' },
  { path: '/dang-ky', title: 'Bạn cần tiếng Anh cho việc gì?', control: 'Họ và tên *' },
  {
    path: '/tro-thanh-giao-vien',
    title: 'Đăng ký dạy tiếng Anh tại FluentDuo',
    control: 'Họ và tên *',
  },
  { path: '/doi-mat-khau', title: 'Đổi mật khẩu', control: 'Mật khẩu hiện tại' },
  { path: '/trang-khong-ton-tai', title: 'Không tìm thấy trang' },
  { path: '/photo-credits.html', title: /nguồn ảnh/i },
];

for (const { path, title, control } of routes) {
  test(`${path} uses the public design at desktop and mobile widths`, async ({ page }) => {
    await page.route('**/api/v1/auth/me', (route) =>
      path === '/doi-mat-khau'
        ? route.fulfill({ json: learner })
        : route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } }),
    );
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(path);
    const titleHeading = page.getByRole('heading', { name: title, level: 1 });
    const masthead = page.getByRole('banner').getByRole('link', { name: /fluentduo/i });
    const emailOrName = control ? page.getByLabel(control, { exact: true }) : undefined;
    const pageSurface = page.locator(path === '/photo-credits.html' ? 'html' : '.fd-public');
    await expect(pageSurface).toHaveCSS('background-color', 'rgb(250, 248, 245)');
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(titleHeading).toBeInViewport();
      await expect(titleHeading).toHaveCSS('font-family', /Manrope/i, { timeout: 4000 });
      await expect(masthead).toHaveAttribute('href', '/');
      await expect(masthead.locator('img')).toHaveAttribute('src', /^\/brand\//);
      if (emailOrName) await expect(emailOrName).toBeInViewport({ ratio: 1 });
      if (path === '/dang-ky' || path === '/tro-thanh-giao-vien')
        await expect(page.getByRole('list', { name: 'Các bước tiếp theo' })).toBeVisible();
      expect(
        await page.evaluate(() => {
          const root = document.documentElement;
          return root.scrollWidth <= root.clientWidth;
        }),
      ).toBe(true);
    }
  });
}

test('mobile admission navigation returns to the requested landing section', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tro-thanh-giao-vien');
  const menu = page.locator('.mobile-menu summary');
  await menu.click();
  const nav = page.getByRole('navigation', { name: 'Điều hướng trên điện thoại' });
  await nav.getByRole('link', { name: 'Lộ trình', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(nav).toBeHidden();
  await expect(menu).toBeFocused();
  await menu.click();
  await nav.getByRole('link', { name: 'Lộ trình', exact: true }).click();
  await expect(page).toHaveURL(/\/#lo-trinh$/);
  await expect(page.locator('#lo-trinh').getByRole('heading', { level: 2 })).toBeInViewport();
});
