import { expect, test } from '@playwright/test';
import { ids, operationsApi, pageOf } from './helpers/operations-api';
test('HTTP fixture: profile persists server version and notifications can be read without session leakage', async ({
  page,
}) => {
  let version = 1,
    contact = '0900000000',
    target = 'Giao tiếp công việc',
    read = false;
  const api = await operationsApi(page, 'student', (call) => {
    if (call.path === `/students/${ids.student}`) {
      if (call.method === 'PATCH') {
        expect(call.body['version']).toBe(version);
        expect(call.csrf).toHaveLength(64);
        contact = String(call.body['contact']);
        target = String(call.body['target_description']);
        version++;
      }
      return {
        body: {
          user_id: ids.student,
          display_name: 'Minh Anh',
          contact,
          target_description: target,
          timezone: 'Asia/Ho_Chi_Minh',
          version,
        },
      };
    }
    if (call.path === '/notifications')
      return {
        body: pageOf([
          {
            id: ids.notification,
            lesson_id: null,
            title: 'Lộ trình đã công bố',
            body: 'Xem lộ trình mới.',
            status: read ? 'read' : 'delivered',
            created_at: '2026-10-30T00:00:00Z',
          },
        ]),
      };
    if (call.path === `/notifications/${ids.notification}/reads`) {
      read = true;
      return { status: 204 };
    }
    return undefined;
  });
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'Hồ sơ', exact: true })).toBeVisible();
  await page.getByLabel('Thông tin liên hệ', { exact: true }).fill('0912345678');
  await page.getByLabel('Mục tiêu tự khai', { exact: true }).fill('Thuyết trình dự án');
  await page.getByRole('button', { name: 'Lưu hồ sơ', exact: true }).click();
  await expect.poll(() => version).toBe(2);
  await page.reload();
  await expect(page.getByLabel('Thông tin liên hệ', { exact: true })).toHaveValue('0912345678');
  await page
    .getByRole('navigation', { name: 'Điều hướng chính' })
    .getByRole('link', { name: 'Thông báo', exact: true })
    .click();
  await page.getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).click();
  await expect(page.getByText('Chưa đọc', { exact: true })).toHaveCount(0);
  expect(read).toBe(true);
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Đăng nhập', exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  expect(api.unexpected).toEqual([]);
});
test('HTTP fixture: unauthorized admin route never loads admin catalogues', async ({ page }) => {
  const api = await operationsApi(page, 'student', () => undefined);
  await page.goto('/admin/users');
  await expect(page.getByRole('alert')).toContainText('không có quyền');
  expect(api.calls.some((c) => c.path === '/users')).toBe(false);
  expect(api.unexpected).toEqual([]);
});
