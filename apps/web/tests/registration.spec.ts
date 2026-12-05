import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { identityFixture } from './learning-fixture';
import { confirmSignup, openSignupEmail, secret } from './personalized-flow';

test.describe.configure({ mode: 'serial' });
const suffix = randomUUID().slice(0, 8);
const studentEmail = `intake-${suffix}@example.invalid`;
const studentPassword = randomUUID();
const tutorEmail = `tutor-${suffix}@example.invalid`;
let receiptCode = '';
let adminEmail = '';
test.beforeAll(async ({ baseURL }) => {
  adminEmail = (await identityFixture(baseURL)).admin.email;
});

async function fillCommon(page: Page, name: string, email: string) {
  await page.getByLabel('Họ và tên *', { exact: true }).fill(name);
  await page.getByLabel('Email liên hệ *', { exact: true }).fill(email);
}
async function signIn(page: Page, email: string, password: string) {
  await page.goto('/dang-nhap');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/(?:admin|student|teacher|doi-mat-khau)(?:\/|$)/);
}

test('student registration survives a lost response and tutor submission waits for review', async ({
  page,
}) => {
  await page.goto('/dang-ky');
  await page.getByRole('button', { name: 'Gửi đăng ký', exact: true }).click();
  await expect(page.getByText('Hãy nhập họ và tên.', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Họ và tên *', { exact: true })).toBeFocused();
  await fillCommon(page, 'Học viên đăng ký ' + suffix, studentEmail);
  await expect(page.getByRole('combobox', { name: 'Bạn muốn cải thiện điều gì? *' })).toHaveCount(
    0,
  );
  await expect(page.getByRole('combobox', { name: 'Thời gian có thể học *' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Quên mật khẩu', exact: true })).toHaveAttribute(
    'href',
    '/quen-mat-khau',
  );
  await page.getByRole('checkbox').check();
  const passwordInput = page.getByLabel('Mật khẩu *', { exact: true });
  const confirmPasswordInput = page.getByLabel('Xác nhận mật khẩu *', { exact: true });
  await expect(passwordInput).toHaveAttribute('type', 'password');
  await expect(confirmPasswordInput).toHaveAttribute('type', 'password');
  await passwordInput.fill('short');
  await confirmPasswordInput.fill('short');
  await page.getByRole('button', { name: 'Gửi đăng ký', exact: true }).click();
  await expect(passwordInput).toBeFocused();
  await expect(page.getByText('Nhập mật khẩu từ 12 đến 128 ký tự.')).toBeVisible();
  await passwordInput.fill(studentPassword);
  await confirmPasswordInput.fill('mismatch-' + studentPassword);
  await page.getByRole('button', { name: 'Gửi đăng ký', exact: true }).click();
  await expect(confirmPasswordInput).toBeFocused();
  await expect(confirmPasswordInput).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('Mật khẩu xác nhận chưa khớp.')).toBeVisible();
  await confirmPasswordInput.fill(studentPassword);
  const keys: string[] = [];
  let dropped = false;
  await page.route('**/api/v1/admissions', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const payload = route.request().postDataJSON() as Record<string, unknown>;
    expect(payload).toMatchObject({
      kind: 'student',
      display_name: 'Học viên đăng ký ' + suffix,
      email: studentEmail,
      consent: true,
    });
    expect('motivation' in payload).toBe(false);
    expect('availability' in payload).toBe(false);
    expect('confirm_password' in payload).toBe(false);
    keys.push(route.request().headers()['idempotency-key'] ?? '');
    if (!dropped) {
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      receiptCode = ((await response.json()) as { receipt_code: string }).receipt_code;
      dropped = true;
      return route.abort('failed');
    }
    return route.continue();
  });
  await page.getByRole('button', { name: 'Gửi đăng ký', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Thông tin bạn nhập vẫn được giữ');
  await expect(page.getByLabel('Email liên hệ *', { exact: true })).toHaveValue(studentEmail);
  await page.getByRole('button', { name: 'Gửi đăng ký', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Đã nhận đăng ký của bạn' })).toBeFocused();
  await expect(page.locator('code')).toHaveText(receiptCode);
  await expect(page.getByRole('link', { name: 'Đến trang đăng nhập' })).toHaveAttribute(
    'href',
    '/dang-nhap',
  );
  expect(keys.length).toBe(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[0]).toBe(keys[1]);
  await page.unroute('**/api/v1/admissions');
  await page.goto('/tro-thanh-giao-vien');
  await fillCommon(page, 'Giáo viên ứng tuyển ' + suffix, tutorEmail);
  await page.getByLabel('Chuyên môn giảng dạy *', { exact: true }).fill('Giao tiếp công sở');
  await page.getByLabel('Số năm kinh nghiệm *', { exact: true }).fill('3');
  await page
    .getByLabel('Cách bạn dạy và theo dõi học viên *', { exact: true })
    .fill('Thực hành tình huống, nhận xét và theo dõi từng mục tiêu.');
  await page
    .getByLabel('Thời gian có thể dạy *', { exact: true })
    .fill('Tối các ngày trong tuần, 18:00–21:00.');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Gửi hồ sơ ứng tuyển', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Đã nhận hồ sơ của bạn' })).toBeVisible();
  await expect(
    page
      .locator('.registration-success')
      .getByText('Bạn nhận tài khoản giáo viên sau khi hồ sơ được duyệt.', { exact: false }),
  ).toBeVisible();
  expect((await page.request.get('/api/v1/admissions')).status()).toBe(401);
  expect(
    (await page.request.post('/api/v1/admissions', { data: { kind: 'student' } })).status(),
  ).toBe(403);
});

test('shows an existing email on the form before submitting', async ({ page }) => {
  await page.goto('/dang-ky');
  const email = page.getByLabel('Email liên hệ *', { exact: true });
  await email.fill(adminEmail.toUpperCase());
  await email.press('Tab');
  await expect(page.getByRole('alert')).toHaveText(
    'Email này đã có tài khoản. Hãy đăng nhập hoặc dùng email khác.',
  );
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await email.fill(`new-${suffix}@example.invalid`);
  await email.press('Tab');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('learners verify their own email while admin reviews teacher applications', async ({
  page,
  browser,
  baseURL,
}) => {
  const password = process.env.DEMO_PASSWORD;
  if (!password) throw new Error('A seeded local demo is required.');
  await signIn(page, adminEmail, password);
  await page.goto('/admin/dang-ky');
  await expect(page.getByRole('heading', { name: 'Hồ sơ đăng ký', exact: true })).toBeVisible();
  const student = page.getByRole('article', {
    name: 'Hồ sơ Học viên đăng ký ' + suffix,
    exact: true,
  });
  const tutor = page.getByRole('article', {
    name: 'Hồ sơ Giáo viên ứng tuyển ' + suffix,
    exact: true,
  });
  await expect(tutor).toBeVisible();
  await expect(student).toHaveCount(0);
  const context = await browser.newContext({ baseURL: baseURL ?? 'https://localhost:8443' });
  try {
    const applicant = await context.newPage();
    await applicant.goto('/xac-minh-email');
    await applicant.getByLabel('Email', { exact: true }).fill(studentEmail);
    await secret(applicant, 'Mật khẩu', studentPassword);
    await applicant.getByRole('button', { name: 'Gửi lại email', exact: true }).click();
    await expect(applicant.getByText(/Nếu thông tin khớp/)).toBeVisible();
    await openSignupEmail(applicant, receiptCode);
    await expect(applicant.getByLabel('Mật khẩu', { exact: true })).toHaveCount(0);
    await confirmSignup(applicant);
    await expect(applicant).toHaveURL(/\/student\/bat-dau$/);
    const account = await applicant.request.get('/api/v1/auth/me');
    expect(account.status()).toBe(200);
    expect(await account.json()).toMatchObject({ roles: ['student'], must_change_password: false });
    expect((await applicant.request.get('/api/v1/admissions')).status()).toBe(403);

    await tutor.getByRole('button', { name: 'Xem xét hồ sơ' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Kết quả xét duyệt').selectOption('accepted');
    await dialog.getByLabel('Ghi chú xét duyệt').fill('Đã xác minh thông tin giáo viên.');
    await dialog.getByLabel('Mật khẩu tạm', { exact: true }).fill(password);
    await dialog.getByRole('button', { name: 'Xác nhận và cấp tài khoản' }).click();
    await expect(dialog).not.toBeVisible();
    await expect(
      page.getByRole('status').filter({ hasText: 'Đã tiếp nhận hồ sơ và cấp tài khoản' }),
    ).toBeVisible();
    await context.clearCookies();
    await signIn(applicant, tutorEmail, password);
    await expect(
      applicant.getByRole('heading', { name: 'Đổi mật khẩu', exact: true }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
  await page.getByLabel('Trạng thái', { exact: true }).selectOption('accepted');
  await expect(student).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Xem xét hồ sơ' })).toHaveCount(0);
  const token = (await (await page.request.get('/api/v1/auth/csrf')).json()) as {
    csrf_token: string;
  };
  const replay = await page.request.post(`/api/v1/admissions/${receiptCode}/decisions`, {
    headers: { origin: baseURL ?? '', 'x-csrf-token': token.csrf_token },
    data: { status: 'accepted', version: 1, note: 'Stale retry', temporary_password: password },
  });
  expect(replay.status()).toBe(409);
  await expect(student).toHaveCount(1);
});

test('supplied brand, forms and login reflow at every required width', async ({ page }) => {
  for (const route of ['/', '/dang-ky', '/tro-thanh-giao-vien', '/dang-nhap', '/xac-minh-email']) {
    await page.goto(route);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
      await page.evaluate(() => scrollTo(0, 0));
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
      const logo = page.getByRole('img', { name: 'FluentDuo', exact: true }).first();
      await expect(logo).toHaveAttribute('src', '/brand/fluentduo-logo.svg');
      await expect(logo).toBeVisible();
      if (route === '/dang-ky' || route === '/tro-thanh-giao-vien') {
        const stepSize = await page
          .locator('.registration-steps h2')
          .first()
          .evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
        expect(stepSize).toBeLessThanOrEqual(16);
        if (route === '/tro-thanh-giao-vien' && width <= 390) {
          const specialties = await page
            .getByLabel('Chuyên môn giảng dạy *', { exact: true })
            .boundingBox();
          const years = await page
            .getByLabel('Số năm kinh nghiệm *', { exact: true })
            .boundingBox();
          expect(specialties && years && years.y > specialties.y + specialties.height).toBeTruthy();
        }
      }
      if (route === '/dang-nhap' && width <= 390) {
        await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeInViewport();
      }
      if (!['/dang-nhap', '/xac-minh-email'].includes(route) && width <= 390) {
        const menuButton = page.locator('.mobile-menu summary');
        await menuButton.click();
        const menu = page.getByRole('navigation', { name: 'Điều hướng trên điện thoại' });
        await expect(menu).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(menu).not.toBeVisible();
        await expect(menuButton).toBeFocused();
      }
      const directory = process.env.FLUENTDUO_WEB_SHOTS;
      if (directory && (width === 1440 || width === 390))
        await page.screenshot({
          path: resolve(directory, 'brand-' + (route.slice(1) || 'landing') + '-' + width + '.png'),
          fullPage: route !== '/',
        });
    }
  }
});
