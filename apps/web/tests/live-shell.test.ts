import { expect, test } from '@playwright/test';
import { ids, operationsApi, pageOf } from './helpers/operations-api';

test('HTTP fixture: mobile navigation closes, direct reload works and there is no horizontal overflow', async ({
  page,
}) => {
  const api = await operationsApi(page, 'student', (call) => {
    if (call.path === '/lessons') return { body: pageOf([]) };
    if (call.path === `/students/${ids.student}`)
      return {
        body: {
          user_id: ids.student,
          display_name: 'Minh Anh',
          contact: null,
          target_description: '',
          timezone: 'Asia/Ho_Chi_Minh',
          version: 1,
        },
      };
    return undefined;
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/schedule');
  await page.getByRole('button', { name: 'Mở điều hướng', exact: true }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Hồ sơ', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Hồ sơ', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Thông tin liên hệ', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Mở điều hướng', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Mở điều hướng', exact: true })).toBeFocused();
  expect(api.calls.some((call) => call.path === '/students/' + ids.student)).toBe(true);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: expired session removes private UI and requests login again', async ({
  page,
}) => {
  await operationsApi(page, 'teacher', (call) =>
    call.path === '/notifications' ? { status: 401, body: { code: 'UNAUTHENTICATED' } } : undefined,
  );
  await page.goto('/learn');
  await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Điều hướng chính' })
    .getByRole('link', { name: 'Thông báo', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Đăng nhập', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('Phiên đã hết hạn');
});
