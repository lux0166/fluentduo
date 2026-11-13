import { expect, test } from '@playwright/test';

test('mobile registration reaches an input before the fold and retains process guidance', async ({
  page,
}) => {
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ['/dang-ky', '/tro-thanh-giao-vien']) {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      const field = page.getByLabel('Họ và tên *', { exact: true });
      await expect(field).toBeInViewport();
      expect(await field.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThan(700);
      await expect(page.getByRole('list', { name: 'Các bước tiếp theo' })).toBeVisible();
    }
  }
});

test('mobile roadmap keeps the selected stage and its explanation together', async ({ page }) => {
  for (const reducedMotion of ['reduce', 'no-preference'] as const) {
    await page.emulateMedia({ reducedMotion });
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/#lo-trinh');
      for (const index of [0, 2, 5, 1, 3, 4]) {
        const node = page.locator(`[data-node="${index}"]`);
        await node.click();
        await expect(node.locator('.fd-node-disc')).toBeInViewport();
        await expect(page.locator('#fd-detail-title')).toBeInViewport({ ratio: 1 });
        await expect(page.locator('.fd-method-points li').first()).toBeInViewport({ ratio: 1 });
      }
    }
  }
});

test('landing varies section pacing and keeps readable calls to action', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width >= 768 ? 1024 : 844 });
    const button = page.locator('.lp-actions .lp-primary');
    expect(
      await button.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
    ).toBeGreaterThanOrEqual(14);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(
      await page.locator('#landing-title').evaluate((el) => {
        const tops = new Set<number>(),
          walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          if (!walker.currentNode.textContent?.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(walker.currentNode);
          for (const rect of range.getClientRects()) if (rect.width) tops.add(Math.round(rect.top));
        }
        return tops.size;
      }),
    ).toBeLessThanOrEqual(3);
  }
  await page.setViewportSize({ width: 1440, height: 1024 });
  for (const selector of ['#goi-hoc', '#cau-hoi', '.lp-footer']) {
    expect(
      await page.locator(selector).evaluate((el) => el.getBoundingClientRect().height),
    ).toBeLessThan(900);
  }
});

test('credit slices work by keyboard and preserve the cancellation policy', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#goi-hoc');
  const credits = page.locator('.lp-credit-accordion');
  const held = credits.getByRole('button', { name: 'Buổi đã giữ chỗ' });
  await held.focus();
  await page.keyboard.press('Enter');
  await expect(held).toHaveAttribute('aria-expanded', 'true');
  await expect(credits.getByText(/Hủy trước giờ bắt đầu từ 12 giờ/)).toBeVisible();
  await page.keyboard.press('Tab');
  const used = credits.getByRole('button', { name: 'Buổi đã sử dụng' });
  await expect(used).toBeFocused();
  await page.keyboard.press('Space');
  await expect(credits.getByText(/Buổi đã học, vắng mặt/)).toBeVisible();
  await expect(held).toHaveAttribute('aria-expanded', 'false');
});

test('learning scene follows scrolling, pauses its marquee and fully reverts when motion is off', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const photo = page.locator('.lp-scene-image');
  await expect.poll(() => photo.evaluate((el) => Number(el.style.opacity))).toBeCloseTo(0.65, 1);
  await page.locator('.lp-scene-stage').scrollIntoViewIfNeeded();
  await expect.poll(() => photo.evaluate((el) => Number(el.style.opacity))).toBeGreaterThan(0.7);
  await page.locator('.lp-scene-card').last().scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      page
        .locator('.lp-scene-card')
        .first()
        .evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).a),
    )
    .toBeLessThan(0.99);
  const pause = page.getByRole('button', { name: 'Dừng dải kỹ năng' });
  await pause.click();
  await expect(page.locator('.lp-skills-track')).toHaveCSS('animation-play-state', 'paused');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(photo).not.toHaveAttribute('style', /transform|opacity/);
  await expect(page.locator('.lp-scene-card').first()).toHaveCSS('position', 'relative');
  await expect(page.locator('.lp-skills-track')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('.lp-skills-toggle')).toHaveCount(0);
  await expect(page.locator('.lp-skills-track > span').first()).toContainText('Viết');
  await page.getByRole('link', { name: 'Đăng nhập', exact: true }).first().click();
  await expect(page).toHaveURL(/\/dang-nhap$/);
  await page.getByRole('link', { name: 'Về trang giới thiệu' }).click();
  await expect(page.locator('.lp-scene-card')).toHaveCount(3);
  expect(errors).toEqual([]);
});
