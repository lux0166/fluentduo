import { expect, test } from '@playwright/test';

test('lesson detail closes with Escape and restores keyboard focus', async ({ page }) => {
  await page.goto('/preview/student');
  const trigger = page.getByRole('button', { name: 'Xem buổi học', exact: true });
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Buổi học 1–1' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('submission validates text and HTTPS without sending a real mutation', async ({ page }) => {
  const mutations: string[] = [];
  page.on('request', (request) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method()))
      mutations.push(request.url());
  });
  await page.goto('/preview/student/assignments/gioi-thieu-du-an');
  await page.getByRole('button', { name: 'Nộp bài', exact: true }).click();
  await expect(page.getByText('Nhập nội dung bài nộp.', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Bài nộp', { exact: true })).toBeFocused();
  await page
    .getByLabel('Bài nộp', { exact: true })
    .fill('Our project helps colleagues prepare for meetings.');
  await page.getByLabel('Liên kết đính kèm', { exact: true }).fill('http://example.com/work');
  await page.getByRole('button', { name: 'Nộp bài', exact: true }).click();
  await expect(page.getByText('Dùng liên kết HTTPS.', { exact: true })).toBeVisible();
  await page.getByLabel('Liên kết đính kèm', { exact: true }).fill('https://example.com/work');
  await page.getByRole('button', { name: 'Nộp bài', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Bản thử: bài chưa được gửi.');
  expect(mutations).toEqual([]);
});

test('mobile menu navigates, closes and supports a direct detail reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/preview/student');
  await page.getByRole('button', { name: 'Mở điều hướng', exact: true }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Lộ trình', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Lộ trình', exact: true })).toBeVisible();
  await page.goto('/preview/student/assignments/gioi-thieu-du-an');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Giới thiệu dự án', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(page.getByRole('img', { name: 'FluentDuo', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(768);
});

test('schedule has an empty week and preview booking cannot confirm', async ({ page }) => {
  await page.goto('/preview/student/schedule');
  await page.getByRole('button', { name: 'Tuần sau', exact: true }).click();
  await expect(page.getByText('Chưa có lịch học trong tuần này', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Về tuần 26/10', exact: true }).click();
  await page.getByRole('button', { name: 'Chọn lịch học', exact: true }).click();
  await page.getByRole('radio', { name: '20:00–21:00', exact: true }).check();
  await expect(page.getByRole('radio', { name: '20:00–21:00', exact: true })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Xác nhận lịch', exact: true })).toBeDisabled();
});
