import { expect, test } from '@playwright/test';

test('admin table can be scrolled with the keyboard on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/preview/admin');
  const region = page.getByRole('region', { name: 'Bảng dữ liệu', exact: true });
  await region.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => region.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('preview menu switches workspaces and closes without creating a session', async ({ page }) => {
  const mutations: string[] = [];
  page.on('request', (request) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method()))
      mutations.push(request.url());
  });
  await page.goto('/preview/student');
  await page.getByRole('button', { name: 'Chọn bản thử', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Các bản thử' })
    .getByRole('link', { name: 'Giáo viên', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Lịch dạy', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Các bản thử' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Tài khoản Ngọc Anh', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Chọn bản thử', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Các bản thử' })
    .getByRole('link', { name: 'Quản trị', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'Thêm học viên', exact: true })).toBeVisible();
  expect(mutations).toEqual([]);
});

test('teacher roster and histories stay within the review scene', async ({ page }) => {
  await page.goto('/preview/teacher/students');
  await expect(page.getByRole('link', { name: /Minh Anh/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Hà Linh/ })).toHaveCount(0);
  await page.getByRole('link', { name: /Duy Khang/ }).click();
  await page.getByRole('tab', { name: 'Lịch sử', exact: true }).click();
  await expect(page.getByText('Chưa có lịch sử học tập', { exact: true })).toBeVisible();
  await expect(page.getByText('Công bố lộ trình · Bản 2', { exact: true })).toHaveCount(0);
});

test('teacher report with insufficient feedback hides average scores', async ({ page }) => {
  await page.goto('/preview/teacher/quality');
  await expect(page.getByText('Mức hài lòng', { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Khoảng thời gian báo cáo', exact: true }).click();
  await page.getByRole('option', { name: '19/10–26/10/2026', exact: true }).click();
  await expect(
    page.getByText('Chưa đủ 3 phản hồi để hiển thị điểm', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Mức hài lòng', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Minh Anh', { exact: true })).toHaveCount(0);
});

test('teacher notes are explicitly unsaved and dialog restores focus', async ({ page }) => {
  await page.goto('/preview/teacher');
  await page.getByRole('combobox', { name: 'Trạng thái buổi dạy', exact: true }).click();
  await page.getByRole('option', { name: 'Đã hoàn thành', exact: true }).click();
  const trigger = page.getByRole('button', { name: 'Nhận xét', exact: true });
  await trigger.click();
  await page.getByLabel('Điểm làm tốt', { exact: true }).fill('Trình bày rõ ý chính.');
  await page.getByLabel('Cần luyện thêm', { exact: true }).fill('Luyện phát âm đuôi /s/.');
  await page.getByRole('button', { name: 'Lưu nhận xét', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Bản thử: thay đổi chưa được lưu.');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('availability validates end time before showing the preview response', async ({ page }) => {
  await page.goto('/preview/teacher/availability');
  await page.getByRole('button', { name: 'Thêm khung giờ', exact: true }).click();
  const end = page.getByLabel('Kết thúc', { exact: true });
  await end.fill('18:00');
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(end).toBeFocused();
  expect(await end.evaluate((element) => (element as HTMLInputElement).checkValidity())).toBe(
    false,
  );
  await expect(page.getByRole('status')).toBeEmpty();
  await end.fill('20:00');
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Bản thử: thay đổi chưa được lưu.');
});

test('payment filtering and detail cannot confirm a real payment', async ({ page }) => {
  await page.goto('/preview/admin/payments');
  await page.getByRole('combobox', { name: 'Lọc trạng thái học phí', exact: true }).click();
  await page.getByRole('option', { name: 'Chờ xác nhận', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Minh Anh', exact: true })).toHaveCount(0);
  await expect(page.getByRole('cell', { name: 'Duy Khang', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Xác nhận khoản thu', exact: true }),
  ).toBeDisabled();
  await expect(page.getByText('Bản thử: chưa ghi nhận thanh toán.', { exact: true })).toBeVisible();
});
