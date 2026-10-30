import { expect, test } from '@playwright/test';

test('unsaved assignment warns before navigation and keeps text when staying', async ({ page }) => {
  await page.goto('/preview/student/assignments/gioi-thieu-du-an');
  const draft = 'Our project helps the team practise English every week.';
  await page.getByLabel('Bài nộp', { exact: true }).fill(draft);
  await page.getByRole('link', { name: 'Tất cả bài tập', exact: true }).click();
  const warning = page.getByRole('dialog', { name: 'Rời bài đang viết?', exact: true });
  await expect(warning).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ở lại', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(warning).toBeHidden();
  await expect(page.getByLabel('Bài nộp', { exact: true })).toHaveValue(draft);
  await page.getByRole('link', { name: 'Tất cả bài tập', exact: true }).click();
  await page.getByRole('button', { name: 'Ở lại', exact: true }).click();
  await expect(page.getByLabel('Bài nộp', { exact: true })).toHaveValue(draft);
  await page.getByRole('link', { name: 'Tất cả bài tập', exact: true }).click();
  await page.getByRole('button', { name: 'Rời trang', exact: true }).click();
  await expect(page).toHaveURL(/\/preview\/student\/assignments$/);
});

test('invalid attachment moves focus to the URL field', async ({ page }) => {
  await page.goto('/preview/student/assignments/gioi-thieu-du-an');
  await page.getByLabel('Bài nộp', { exact: true }).fill('My project introduces our team.');
  const attachment = page.getByLabel('Liên kết đính kèm', { exact: true });
  await attachment.fill('http://example.test/work');
  await page.getByRole('button', { name: 'Nộp bài', exact: true }).click();
  await expect(attachment).toBeFocused();
  await expect(attachment).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('Dùng liên kết HTTPS.', { exact: true })).toBeVisible();
});

test('reload warns about an unsaved assignment and dismiss preserves the draft', async ({
  page,
}) => {
  await page.goto('/preview/student/assignments/gioi-thieu-du-an');
  await page
    .getByLabel('Bài nộp', { exact: true })
    .fill('Keep this draft while I review the instructions.');
  const dialogEvent = page.waitForEvent('dialog');
  const reload = page.evaluate(() => window.location.reload());
  const dialog = await dialogEvent;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.dismiss();
  await reload;
  await expect(page.getByLabel('Bài nộp', { exact: true })).toHaveValue(
    'Keep this draft while I review the instructions.',
  );
});

test('review submission states and plan activity links agree with their detail scenes', async ({
  page,
}) => {
  await page.goto('/preview/student/assignments');
  await expect(page.getByRole('link', { name: /Giới thiệu dự án.*Chưa nộp/ })).toBeVisible();
  await page.getByRole('link', { name: /Đặt câu hỏi trong cuộc họp.*Đã nộp/ }).click();
  await expect(page.getByLabel('Bài nộp', { exact: true })).toHaveValue(
    /Could you clarify the deadline/,
  );
  await page.getByRole('link', { name: 'Tất cả bài tập', exact: true }).click();
  await page.getByRole('link', { name: /Tóm tắt một buổi họp.*Đã nhận xét/ }).click();
  await expect(
    page.getByRole('heading', { name: 'Nhận xét của giáo viên', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nộp bài', exact: true })).toHaveCount(0);
  await page.goto('/preview/student/plan');
  await page.getByRole('link', { name: 'Trình bày mục tiêu dự án', exact: false }).click();
  await expect(page.getByRole('heading', { name: 'Giới thiệu dự án', exact: true })).toBeVisible();
});

test('credits open the related scheduled or completed lesson and scores use Vietnamese decimals', async ({
  page,
}) => {
  await page.goto('/preview/student/credits');
  const event = page.getByRole('button', { name: /Hoàn thành buổi học 24\/10/ });
  await event.click();
  await expect(page.getByRole('dialog').getByText('Đã hoàn thành', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog').getByText('19:00–20:00', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(event).toBeFocused();
  await page.goto('/preview/student/progress');
  const speaking = page.getByRole('row').filter({ hasText: 'Nói' });
  await expect(speaking.getByRole('cell', { name: '4,5', exact: true })).toBeVisible();
  await expect(speaking.getByRole('cell', { name: '+1,5', exact: true })).toBeVisible();
  await expect(page.getByText('Chưa đánh giá', { exact: true })).toBeVisible();
});

test('booking shows the full time range and credit consequence without a real mutation', async ({
  page,
}) => {
  const mutations: string[] = [];
  page.on('request', (request) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method()))
      mutations.push(request.url());
  });
  await page.goto('/preview/student/schedule');
  await page.getByRole('button', { name: 'Chọn lịch học', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('19:00–20:00', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog').getByText('20:00–21:00', { exact: true })).toBeVisible();
  await expect(
    page.getByText('Khi xác nhận, giữ 1 buổi từ số buổi có thể đặt.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Xác nhận lịch', exact: true })).toBeDisabled();
  expect(mutations).toEqual([]);
});

test('student and teacher layouts reflow at 320px and text resize while keeping keyboard controls reachable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  for (const route of [
    '/preview/student',
    '/preview/student/credits',
    '/preview/student/assignments',
    '/preview/teacher',
  ]) {
    await page.goto(route);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
  }
  await page.goto('/preview/student/assignments/gioi-thieu-du-an');
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await page.getByLabel('Bài nộp', { exact: true }).fill('Keyboard controls remain available.');
  await page.getByRole('link', { name: 'Tất cả bài tập', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Ở lại', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Ở lại', exact: true }).press('Enter');
  await expect(page.getByLabel('Bài nộp', { exact: true })).toHaveValue(
    'Keyboard controls remain available.',
  );
});
