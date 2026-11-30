import { resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('the footer brand returns to the top from the home page', async ({ page }) => {
  await page.goto('/');
  const brand = page.getByRole('link', { name: 'FluentDuo, về đầu trang' });
  await brand.scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await brand.click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

test('the introduction explains teacher-led assessment without showing invented learner records', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByText('Buổi học sắp tới', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Điểm bài nộp', { exact: true })).toHaveCount(0);
  await expect(page.getByText('My name is Minh.', { exact: false })).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Hiểu bạn, trước khi dạy bạn.', exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByText('Giáo viên ghi nhận kết quả nghe, nói, đọc và viết.', { exact: true }),
  ).toBeVisible();
});

test('the public landing works without requesting protected data', async ({ page }) => {
  const errors: string[] = [];
  const apiRequests: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) apiRequests.push(request.url());
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Mỗi người một hành trình.');
  await page.evaluate(() => document.fonts.ready);
  const pictures = await page.locator('img').evaluateAll(async (images) => {
    const photos = images.filter(
      (image): image is HTMLImageElement => image instanceof HTMLImageElement,
    );
    for (const photo of photos) photo.loading = 'eager';
    await Promise.all(photos.map((image) => image.decode()));
    return photos.every((image) => image.naturalWidth > 0);
  });
  expect(pictures).toBe(true);
  await expect(page.getByRole('link', { name: 'Đăng ký đánh giá đầu vào' })).toHaveCount(3);
  expect(apiRequests).toEqual([]);
  await page.goto('/index.html');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Mỗi người một hành trình.');
  await page.getByRole('link', { name: 'Đăng ký đánh giá đầu vào' }).first().click();
  await expect(page).toHaveURL(/\/dang-ky$/);
  await expect(
    page.getByRole('heading', { name: 'Đăng ký đánh giá đầu vào', exact: true }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Về trang giới thiệu' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test('landing controls remain usable at all requested widths', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  await page.locator('img').evaluateAll(async (images) => {
    const photos = images.filter(
      (image): image is HTMLImageElement => image instanceof HTMLImageElement,
    );
    for (const photo of photos) photo.loading = 'eager';
    await Promise.all(photos.map((photo) => photo.decode()));
  });
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('group', { name: 'So sánh lộ trình minh họa' })).toHaveCount(1);
    await page.locator('.hero').evaluate(async (hero) => {
      await Promise.all(
        hero.getAnimations({ subtree: true }).map((animation) => animation.finished),
      );
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    const shotDirectory = resolve(import.meta.dirname, '../../../.data/phase12-visual');
    await mkdir(shotDirectory, { recursive: true });
    if (shotDirectory) {
      await page.screenshot({ path: resolve(shotDirectory, 'landing-' + width + '.png') });
      await page.screenshot({
        path: resolve(shotDirectory, 'landing-full-' + width + '.png'),
        fullPage: true,
      });
    }
    if (width <= 816) {
      const menuButton = page.locator('.mobile-menu summary');
      await menuButton.click();
      const menu = page.getByRole('navigation', { name: 'Điều hướng trên điện thoại' });
      await expect(menu).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menu).not.toBeVisible();
      await expect(menuButton).toBeFocused();
      await menuButton.click();
      await menu.getByRole('link', { name: 'Cách học', exact: true }).click();
    } else {
      await page
        .getByRole('navigation', { name: 'Điều hướng trang giới thiệu' })
        .getByRole('link', { name: 'Cách học', exact: true })
        .click();
    }
    await expect(page).toHaveURL(/#cach-hoc$/);
    const sectionTop = await page
      .locator('#cach-hoc')
      .evaluate((element) => element.getBoundingClientRect().top);
    expect(sectionTop).toBeGreaterThanOrEqual(60);
    await page.locator('#cau-hoi').scrollIntoViewIfNeeded();
    const question = page.getByText('Hủy buổi học được tính như thế nào?', { exact: true });
    await question.click();
    await expect(
      page.locator('#cau-hoi').getByText(/Hủy trước giờ bắt đầu từ 12 giờ/),
    ).toBeVisible();
    await question.click();
    await page.goto('/');
    await page.locator('img').evaluateAll(async (images) => {
      const photos = images.filter(
        (image): image is HTMLImageElement => image instanceof HTMLImageElement,
      );
      for (const photo of photos) photo.loading = 'eager';
      await Promise.all(photos.map((photo) => photo.decode()));
    });
  }
});

test('keyboard and reduced motion preserve content and feedback', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', contrast: 'more' });
  await page.goto('/');
  await expect(page.locator('#landing-main')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Đến nội dung chính' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#landing-main')).toBeFocused();
  await expect(page.getByRole('group', { name: 'So sánh lộ trình minh họa' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
  await expect(page.locator('.interlude-statement')).toHaveCSS('color', 'rgb(13, 28, 77)');
  await page.setViewportSize({ width: 390, height: 844 });
  const question = page.getByText('Mỗi buổi học kéo dài bao lâu?', { exact: true });
  await question.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByText('Mỗi buổi học kéo dài 60 phút, theo hình thức trực tuyến 1–1.', {
      exact: false,
    }),
  ).toBeVisible();
});

test('journey preview changes every practice and restores its selection after reload', async ({
  page,
}) => {
  await page.goto('/#lo-trinh');
  const practices = new Set<string>();
  for (const goal of ['Giao tiếp', 'Nghề nghiệp', 'Luyện thi', 'Tôi chưa chắc']) {
    await page.getByRole('radio', { name: goal, exact: true }).check();
    await expect(page.locator('#active-route-label')).toContainText(goal);
    for (const minutes of [10, 20, 45]) {
      await page.getByRole('radio', { name: `${minutes} phút`, exact: true }).check();
      await expect(
        page.getByRole('heading', { name: `Bài luyện trong ${minutes} phút` }),
      ).toBeVisible();
      practices.add(await page.getByTestId('journey-practice').innerText());
    }
  }
  expect(practices.size).toBe(12);
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Tôi chưa chắc' })).toBeChecked();
  await expect(page.getByRole('radio', { name: '45 phút' })).toBeChecked();
  await page.getByRole('button', { name: 'Đặt lại' }).click();
  await expect(page.getByRole('radio', { name: 'Nghề nghiệp' })).toBeChecked();
  await expect(page.getByRole('radio', { name: '20 phút' })).toBeChecked();

  const afterTab = page.getByRole('tab', { name: 'Sau buổi' });
  await page.getByRole('tab', { name: 'Trong buổi' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(afterTab).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: 'Sau buổi' })).toContainText(
    'Sửa một câu và nói lại.',
  );
});

test(
  'signed-in learners can visit the landing and return to their workspace',
  { tag: '@demo' },
  async ({ page }) => {
    test.skip(!process.env.DEMO_PASSWORD, 'Requires an existing isolated local demo.');
    await page.goto('/dang-nhap');
    await page.getByLabel('Email').fill('minh@example.invalid');
    await page.getByLabel('Mật khẩu', { exact: true }).fill(process.env.DEMO_PASSWORD ?? '');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Hôm nay', exact: true })).toBeVisible();
    await page.locator('.account-trigger').click();
    await page.getByRole('link', { name: 'Giới thiệu FluentDuo' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Mỗi người một hành trình.',
    );
    await page.getByRole('link', { name: 'Đăng nhập', exact: true }).first().click();
    await expect(page).toHaveURL(/\/student$/);
    await expect(page.getByRole('heading', { name: 'Hôm nay', exact: true })).toBeVisible();
  },
);
