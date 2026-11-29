import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { required } from './learning-fixture';
import { changePassword, login, secret } from './personalized-flow';

async function register(page: Page, name: string, email: string, motivation: string) {
  await page.goto('/dang-ky');
  await page.getByLabel('Họ và tên *', { exact: true }).fill(name);
  await page.getByLabel('Email liên hệ *', { exact: true }).fill(email);
  await page.getByLabel('Bạn muốn cải thiện điều gì? *', { exact: true }).fill(motivation);
  await page
    .getByLabel('Thời gian có thể học *', { exact: true })
    .fill('Ngày thường, sau giờ làm.');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Gửi đăng ký', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Đã nhận đăng ký của bạn' })).toBeVisible();
}

async function approve(page: Page, name: string, password: string) {
  await page.goto('/admin/dang-ky');
  const application = page.getByRole('article', { name: 'Hồ sơ ' + name, exact: true });
  await application.getByRole('button', { name: 'Xem xét hồ sơ' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Kết quả xét duyệt').selectOption('accepted');
  await dialog.getByLabel('Ghi chú xét duyệt').fill('Đã xác minh trong môi trường kiểm thử.');
  await secret(page, 'Mật khẩu tạm', password);
  await dialog.getByRole('button', { name: 'Xác nhận và cấp tài khoản' }).click();
  await expect(dialog).not.toBeVisible();
}

async function chooseCapacity(page: Page) {
  await page.getByRole('radio', { name: 'Mình biết thời gian rảnh' }).check();
  await page.getByLabel('Số ngày mỗi tuần').selectOption('2');
  await page.getByLabel('Số phút mỗi ngày').selectOption('5');
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Khi nào bạn cần dùng tiếng Anh cho việc này?' }),
  ).toBeVisible();
}

async function expectNoOverflow(page: Page) {
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 760 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
  }
  await page.setViewportSize({ width: 320, height: 760 });
}

test('an approved learner can defer, resume, and complete their first conversation without an enrollment', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const origin = new URL(baseURL ?? '');
  if (
    process.env.FIRST_CONVERSATION_ENABLED !== 'true' ||
    !['localhost', '127.0.0.1'].includes(origin.hostname)
  ) {
    throw new Error('An enabled, isolated first conversation demo is required');
  }
  const applicantContext = await browser.newContext({
    baseURL: origin.origin,
    viewport: { width: 320, height: 760 },
    reducedMotion: 'reduce',
  });
  const otherContext = await browser.newContext({ baseURL: origin.origin });
  const adminContext = await browser.newContext({ baseURL: origin.origin });
  try {
    const applicant = await applicantContext.newPage();
    const admin = await adminContext.newPage();
    const suffix = randomUUID().slice(0, 8);
    const email = `first-conversation-${suffix}@example.invalid`;
    const name = 'Học viên ' + suffix;
    const temporary = required('DEMO_PASSWORD');
    const password = temporary + '-onboarding';
    const motivation = 'Mình muốn trình bày kết quả của một dự án trong cuộc họp.';

    await register(applicant, name, email, motivation);

    const bootstrap = required('BOOTSTRAP_ADMIN_PASSWORD');
    await login(admin, required('BOOTSTRAP_ADMIN_EMAIL'), bootstrap);
    await changePassword(admin, bootstrap, temporary);
    await approve(admin, name, temporary);

    await login(applicant, email, temporary);
    expect((await applicant.request.get('/api/v1/student/first-conversation')).status()).toBe(403);
    await changePassword(applicant, temporary, password);
    await expect(applicant).toHaveURL(/\/student\/bat-dau$/);
    await expect(
      applicant.getByRole('heading', { name: 'Bạn muốn làm được điều gì bằng tiếng Anh?' }),
    ).toBeFocused();
    await expectNoOverflow(applicant);
    const work = applicant.getByRole('radio', { name: 'Công việc' });
    await work.focus();
    await applicant.keyboard.press('Space');
    await expect(work).toBeChecked();
    await applicant.getByRole('button', { name: 'Tiếp tục', exact: true }).click();

    const presentationTip = 'Let me walk you through what we found.';
    await expect(applicant.getByText(presentationTip, { exact: true })).toBeVisible();
    await expect(applicant.getByRole('radio', { name: 'Thuyết trình' })).not.toBeChecked();
    await applicant.getByRole('button', { name: 'Chọn thuyết trình' }).click();
    await expect(applicant.getByRole('radio', { name: 'Thuyết trình' })).toBeChecked();
    await expect(applicant.getByRole('radio', { name: 'Thuyết trình' })).toBeFocused();
    await expect(applicant.getByRole('radio', { name: 'Viết email, tin nhắn' })).toBeVisible();
    await expect(applicant.getByRole('radio', { name: 'Tình huống khác' })).toBeVisible();
    await expectNoOverflow(applicant);
    const scenario = applicant.getByRole('textbox', {
      name: 'Ghi chú tình huống (không bắt buộc)',
    });
    await expect(scenario).toHaveValue(motivation);
    const revision = 'Mình muốn trình bày một dự án bằng tiếng Anh.';
    await scenario.fill(revision);
    await applicant.getByRole('button', { name: 'Lưu và làm sau' }).click();
    await expect(applicant).toHaveURL(/\/student$/);
    await expect(applicant.getByRole('link', { name: 'Tiếp tục trò chuyện' })).toBeVisible();
    await applicantContext.clearCookies();
    await login(applicant, email, password);
    await expect(applicant).toHaveURL(/\/student$/);
    await applicant.getByRole('link', { name: 'Tiếp tục trò chuyện' }).click();
    await expect(scenario).toHaveValue(revision);
    await expect(applicant.getByRole('radio', { name: 'Thuyết trình' })).toBeChecked();

    const pattern = '**/api/v1/student/first-conversation';
    const keys: string[] = [];
    await applicant.route(pattern, async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue();
      keys.push(route.request().headers()['idempotency-key'] ?? '');
      if (keys.length !== 1) return route.continue();
      expect((await route.fetch()).status()).toBe(204);
      return route.abort('failed');
    });
    await applicant.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
    await expect(applicant.getByRole('alert')).toBeVisible();
    await expect(scenario).toHaveValue(revision);
    await applicant.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
    await expect(
      applicant.getByRole('heading', { name: 'Bạn có thể dành bao nhiêu thời gian?' }),
    ).toBeFocused();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    await applicant.unroute(pattern);

    await expectNoOverflow(applicant);
    await chooseCapacity(applicant);
    await applicant.getByRole('radio', { name: 'Trong 7 ngày tới' }).check();
    await applicant.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
    await applicant.getByRole('radio', { name: 'Biết ý nhưng khó tìm từ' }).check();
    await applicant.getByRole('button', { name: 'Xem tóm tắt' }).click();
    await expect(applicant.getByText(revision, { exact: true })).toBeVisible();
    await applicant.getByRole('button', { name: 'Sửa tình huống muốn luyện' }).click();
    await expect(applicant.getByRole('radio', { name: 'Thuyết trình' })).toBeFocused();
    const updatedNote = revision + ' Mở đầu bằng một phát hiện.';
    await scenario.fill(updatedNote);
    await applicant.getByRole('button', { name: 'Lưu thay đổi' }).click();
    await expect(applicant.getByText(updatedNote, { exact: true })).toBeVisible();
    await expect(applicant.getByText('2 ngày mỗi tuần, 5 phút mỗi ngày')).toBeVisible();
    await expectNoOverflow(applicant);
    await applicant.getByRole('button', { name: 'Xem đề xuất của mình' }).click();
    await expect(applicant.getByRole('heading', { name: 'Tuần đầu của bạn' })).toBeFocused();
    await expect(applicant.getByText('Năng lực chưa đánh giá', { exact: false })).toBeVisible();
    await expect(applicant.getByText('5 phút', { exact: true })).toHaveCount(2);
    const activities = applicant.getByRole('list', { name: 'Hoạt động được đề xuất' });
    await expect(activities.getByRole('heading').first()).toHaveText(
      'Mở phần kết quả khi thuyết trình',
    );
    await expect(activities.getByText(/ghi ba từ/)).toBeVisible();
    await expect(activities.getByRole('heading').nth(1)).toHaveText(
      'Tập lại tình huống bạn sắp gặp',
    );
    await expectNoOverflow(applicant);
    await applicant.getByRole('button', { name: 'Vào không gian học' }).click();
    await expect(applicant).toHaveURL(/\/student$/);
    await applicant.getByRole('link', { name: 'Xem đề xuất' }).click();
    await expect(applicant.getByRole('heading', { name: 'Tuần đầu của bạn' })).toBeVisible();

    const other = await otherContext.newPage();
    const otherEmail = `first-conversation-interview-${suffix}@example.invalid`;
    const otherName = 'Ứng viên ' + suffix;
    await register(other, otherName, otherEmail, 'Mình muốn tự tin hơn khi phỏng vấn.');
    await approve(admin, otherName, temporary);
    await login(other, otherEmail, temporary);
    await changePassword(other, temporary, password);
    await other.getByRole('radio', { name: 'Công việc' }).check();
    await other.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
    await other.getByRole('radio', { name: 'Phỏng vấn' }).check();
    await expect(other.getByText('One project I’m proud of is…', { exact: true })).toBeVisible();
    await other.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
    await chooseCapacity(other);
    await other.getByRole('button', { name: 'Đến tóm tắt' }).click();
    await other.getByRole('button', { name: 'Xem đề xuất của mình' }).click();
    await expect(other.getByText('5 phút', { exact: true })).toHaveCount(2);
    await expect(
      other.getByRole('list', { name: 'Hoạt động được đề xuất' }).getByRole('heading').first(),
    ).toHaveText('Kể về một dự án khi phỏng vấn');
  } finally {
    await Promise.all([applicantContext.close(), otherContext.close(), adminContext.close()]);
  }
});
