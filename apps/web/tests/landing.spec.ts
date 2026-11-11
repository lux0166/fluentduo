import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

test('the public landing works without requesting protected data', async ({ page }) => {
  const errors: string[] = [];
  const apiRequests: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) apiRequests.push(request.url());
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Diễn đạt rõ ý');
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
  await expect(page.getByRole('link', { name: 'Đăng ký đánh giá đầu vào' })).toHaveCount(2);
  expect(apiRequests).toEqual([]);
  await page.goto('/index.html');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Diễn đạt rõ ý');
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
    const experience = page.locator('[data-moment="pinned-chapters"]');
    if (width >= 1024) {
      await expect(experience).toHaveClass(/is-live/);
      await expect(experience).toHaveAttribute('data-moment-mounted', '1');
      await expect(experience.locator('.mo-pc__step.is-on')).toContainText('Xem buổi học sắp tới');
    } else {
      await expect(experience).not.toHaveClass(/is-live/);
    }
    await page.locator('.lp-hero').evaluate(async (hero) => {
      await Promise.all(
        hero.getAnimations({ subtree: true }).map((animation) => animation.finished),
      );
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    const shotDirectory = process.env.FLUENTDUO_WEB_SHOTS;
    if (shotDirectory) {
      await page.screenshot({ path: resolve(shotDirectory, 'landing-' + width + '.png') });
      await page.screenshot({
        path: resolve(shotDirectory, 'landing-full-' + width + '.png'),
        fullPage: true,
      });
    }
    if (width === 1440) {
      const sectionTop = await experience.evaluate(
        (section) => section.getBoundingClientRect().top + scrollY,
      );
      await page.evaluate((top) => scrollTo(0, top + innerHeight * 0.45), sectionTop);
      await expect(experience.locator('.mo-pc__step.is-on')).toContainText('Làm bài được giao');
      await expect(experience.locator('.mo-pc__visual.is-on')).toHaveCSS('opacity', '1');
      if (shotDirectory)
        await page.screenshot({
          path: resolve(shotDirectory, 'landing-experience-assignments.png'),
        });
      await page.evaluate((top) => scrollTo(0, top + innerHeight * 0.95), sectionTop);
      await expect(experience.locator('.mo-pc__step.is-on')).toContainText('Xem điểm và nhận xét');
      await expect(experience.locator('.mo-pc__visual.is-on')).toHaveCSS('opacity', '1');
      if (shotDirectory)
        await page.screenshot({ path: resolve(shotDirectory, 'landing-experience-feedback.png') });
    }
    if (width <= 900) {
      const menuButton = page.getByRole('button', { name: 'Mở menu' });
      await menuButton.click();
      const menu = page.getByRole('dialog', { name: 'Menu điều hướng' });
      await expect(menu).toBeVisible();
      await expect(menuButton).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect(menu).not.toBeVisible();
      await expect(menuButton).toBeFocused();
      await expect(menuButton).toHaveAttribute('aria-expanded', 'false');
      await menuButton.click();
      await menu.getByRole('link', { name: 'Lộ trình', exact: true }).click();
    } else {
      await page
        .getByRole('navigation', { name: 'Điều hướng trang giới thiệu' })
        .getByRole('link', { name: 'Lộ trình', exact: true })
        .click();
    }
    await expect(page).toHaveURL(/#lo-trinh$/);
    const sectionTop = await page
      .locator('#lo-trinh')
      .evaluate((element) => element.getBoundingClientRect().top);
    expect(sectionTop).toBeGreaterThanOrEqual(90);
    await page.locator('#cau-hoi').scrollIntoViewIfNeeded();
    const question = page.getByText('Hủy buổi học được tính như thế nào?', { exact: true });
    await question.click();
    await expect(page.getByText(/Hủy trước giờ bắt đầu từ 12 giờ/)).toBeVisible();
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
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Đến nội dung chính' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#landing-main')).toBeFocused();
  const moment = page.locator('[data-moment="pinned-chapters"]');
  await expect(moment).not.toHaveClass(/is-live/);
  const motion = await page
    .locator('.lp-hero-copy')
    .evaluate((element) => getComputedStyle(element).animationName);
  expect(motion).toBe('none');
  await page.setViewportSize({ width: 390, height: 844 });
  const question = page.getByText('Mỗi buổi học kéo dài bao lâu?', { exact: true });
  await question.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByText('Mỗi buổi học trên FluentDuo kéo dài 60 phút.', { exact: false }),
  ).toBeVisible();
});

test('signed-in learners can visit the landing and return to their workspace', async ({ page }) => {
  test.skip(!process.env.DEMO_PASSWORD, 'Requires an existing isolated local demo.');
  await page.goto('/dang-nhap');
  await page.getByLabel('Email').fill('minh@example.invalid');
  await page.getByLabel('Mật khẩu', { exact: true }).fill(process.env.DEMO_PASSWORD ?? '');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Hôm nay', exact: true })).toBeVisible();
  await page.locator('.account summary').click();
  await page.getByRole('link', { name: 'Giới thiệu FluentDuo' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Diễn đạt rõ ý');
  await page.getByRole('link', { name: 'Đăng nhập', exact: true }).first().click();
  await expect(page).toHaveURL(/\/student$/);
  await expect(page.getByRole('heading', { name: 'Hôm nay', exact: true })).toBeVisible();
});
