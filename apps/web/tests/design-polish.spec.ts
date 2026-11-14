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
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(4000);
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
  for (const selector of ['#cau-hoi', '.lp-footer']) {
    expect(
      await page.locator(selector).evaluate((el) => el.getBoundingClientRect().height),
    ).toBeLessThan(900);
  }
});

test('prospective learners can read payment and cancellation terms before registering', async ({
  page,
}) => {
  await page.goto('/');
  const faq = page.locator('#cau-hoi');
  await faq.getByText('Khi nào tôi cần thanh toán học phí?', { exact: true }).click();
  await expect(faq.getByText(/Gửi đăng ký chưa phát sinh học phí/)).toBeVisible();
  const cancellation = faq.getByText('Hủy buổi học được tính như thế nào?', { exact: true });
  await cancellation.focus();
  await page.keyboard.press('Enter');
  await expect(faq.getByText(/Hủy trước giờ bắt đầu từ 12 giờ/)).toBeVisible();
  await page.getByRole('link', { name: 'Đăng ký đánh giá đầu vào', exact: true }).last().click();
  await expect(page.getByLabel('Họ và tên *', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Về trang giới thiệu', exact: true }).click();
  await expect(page.locator('#landing-title')).toBeVisible();
});
