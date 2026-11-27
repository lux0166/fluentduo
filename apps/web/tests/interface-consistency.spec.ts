import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { learningFixture, required, signIn } from './learning-fixture';

async function textContrast(target: Locator, property: 'color' | 'borderTopColor' = 'color') {
  return target.evaluate((element, colorProperty) => {
    const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number);
    const luminance = (color: number[]) =>
      color.slice(0, 3).reduce((sum, channel, index) => {
        const value = channel / 255;
        return (
          sum +
          (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4) *
            ([0.2126, 0.7152, 0.0722][index] ?? 0)
        );
      }, 0);
    let ancestor: Element | null = element;
    let background = [255, 255, 255];
    while (ancestor) {
      const color = rgb(getComputedStyle(ancestor).backgroundColor);
      if (color.length === 3 || color[3] === 1) {
        background = color;
        break;
      }
      ancestor = ancestor.parentElement;
    }
    const front = luminance(rgb(getComputedStyle(element)[colorProperty])),
      back = luminance(background);
    return (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05);
  }, property);
}

for (const width of [1440, 1280, 1024, 850, 768, 390, 360, 320])
  test(`shared forms, shell and role menus remain readable at ${width}px`, async ({
    page,
    browser,
    baseURL,
  }) => {
    const fixture = await learningFixture(browser, baseURL);
    const viewport = { width, height: width >= 768 ? 1024 : 844 };
    const folder = resolve(import.meta.dirname, '../../../.data/phase12-visual');
    await mkdir(folder, { recursive: true });
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/dang-nhap');
    await expect(page.getByRole('heading', { name: 'Đăng nhập', exact: true })).toBeVisible();
    expect(await textContrast(page.locator('.auth-form .muted'))).toBeGreaterThanOrEqual(4.5);
    expect(
      await textContrast(page.getByLabel('Email', { exact: true }), 'borderTopColor'),
    ).toBeGreaterThanOrEqual(3);
    await page.screenshot({ path: resolve(folder, 'auth-' + width + '.png') });
    await page.goto('/dang-ky');
    expect(
      await textContrast(page.getByLabel('Email liên hệ *', { exact: true }), 'borderTopColor'),
    ).toBeGreaterThanOrEqual(3);
    await page.screenshot({ path: resolve(folder, 'registration-' + width + '.png') });
    for (const [role, account, destination, title] of [
      ['student', fixture.student, '/student?ho-so=' + fixture.enrollmentId, 'Hôm nay'],
      [
        'teacher',
        fixture.teacher,
        '/teacher/hoc-vien?ho-so=' + fixture.enrollmentId,
        'Hồ sơ học viên',
      ],
      ['admin', fixture.admin, '/admin?ho-so=' + fixture.enrollmentId, 'Hồ sơ học'],
    ] as const) {
      const context = await browser.newContext({
        baseURL: required('APP_ORIGIN'),
        viewport,
        reducedMotion: 'reduce',
      });
      try {
        const actor = await context.newPage();
        await signIn(actor, account);
        await actor.goto(destination);
        await expect(actor.getByRole('heading', { name: title, exact: true })).toBeVisible();
        await expect
          .poll(() =>
            actor.evaluate(
              () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
            ),
          )
          .toBe(true);
        if (role === 'student') {
          for (const link of await actor.locator('.nav-dock a').all()) {
            const box = await link.boundingBox();
            expect(box && box.height >= 44 && box.width >= 44).toBe(true);
            await expect(link).toBeInViewport();
            expect(await textContrast(link)).toBeGreaterThanOrEqual(4.5);
          }
        } else if (width >= 768) {
          for (const link of await actor
            .locator('aside[data-slot="sidebar"] nav[aria-label="Điều hướng chính"] a')
            .all()) {
            const box = await link.boundingBox();
            expect(box && box.height >= 44 && box.width >= 44).toBe(true);
            expect(await textContrast(link)).toBeGreaterThanOrEqual(4.5);
          }
        } else {
          const trigger = actor.locator('button[data-slot="sidebar-trigger"]');
          const triggerBox = await trigger.boundingBox();
          expect(triggerBox && triggerBox.height >= 44 && triggerBox.width >= 44).toBe(true);
          await trigger.click();
          const firstLink = actor
            .getByRole('dialog')
            .locator('nav[aria-label="Điều hướng chính"] a')
            .first();
          const box = await firstLink.boundingBox();
          expect(box && box.height >= 44 && box.width >= 44).toBe(true);
          expect(await textContrast(firstLink)).toBeGreaterThanOrEqual(4.5);
          await actor.keyboard.press('Escape');
        }
        const bellBox = await actor.locator('.notification-link').boundingBox();
        const accountBox = await actor.locator('.account-trigger').boundingBox();
        expect(bellBox && accountBox).toBeTruthy();
        if (bellBox && accountBox) {
          expect(Math.abs(bellBox.y - accountBox.y)).toBeLessThan(12);
          expect(accountBox.x + accountBox.width).toBeLessThanOrEqual(width + 1);
        }
        await actor.screenshot({ path: resolve(folder, role + '-' + width + '.png') });
        await actor.locator('.account-trigger').click();
        await expect(
          actor.getByRole('button', { name: 'Đăng xuất', exact: true }),
        ).toBeInViewport();
        await actor.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
        await expect(actor).toHaveURL(/\/dang-nhap$/);
      } finally {
        await context.close();
      }
    }
  });

test('keyboard opens a dialog immediately, navigates fields and restores its trigger', async ({
  page,
  browser,
  baseURL,
}) => {
  const fixture = await learningFixture(browser, baseURL);
  await signIn(page, fixture.admin);
  await page.goto('/admin/khoa-hoc');
  const trigger = page.getByRole('button', { name: 'Thêm khóa học', exact: true });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Thêm khóa học', exact: true });
  await expect(dialog.getByLabel('Mã khóa học', { exact: true })).toBeFocused();
  expect(
    await dialog.evaluate(
      (node) =>
        node.getAnimations().filter((animation) => animation.playState === 'running').length,
    ),
  ).toBe(0);
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByLabel('Đóng', { exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByLabel('Mã khóa học', { exact: true })).toBeFocused();
  for (const label of ['Tên khóa học', 'Số buổi', 'Học phí (VND)', 'Chính sách đầu vào']) {
    await page.keyboard.press('Tab');
    await expect(dialog.getByLabel(label, { exact: true })).toBeFocused();
  }
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Quay lại', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Tạo khóa học', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await trigger.click();
  await expect(dialog.getByLabel('Mã khóa học', { exact: true })).toBeEditable();
  expect(
    await dialog.evaluate(
      (node) =>
        node.getAnimations().filter((animation) => animation.playState === 'running').length,
    ),
  ).toBe(0);
  const folder = resolve(import.meta.dirname, '../../../.data/phase12-visual');
  await mkdir(folder, { recursive: true });
  for (const width of [1440, 1280, 1024, 850, 768, 390, 360, 320]) {
    await page.setViewportSize({ width, height: width >= 768 ? 1024 : 844 });
    const submit = dialog.getByRole('button', { name: 'Tạo khóa học', exact: true });
    await submit.focus();
    await expect(submit).toBeInViewport();
    expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await page.screenshot({ path: resolve(folder, 'dialog-' + width + '.png') });
  }
});

for (const role of ['student', 'teacher', 'admin'] as const)
  test(`a failed ${role} module can reload its direct route without exposing other roles`, async ({
    page,
    browser,
    baseURL,
  }) => {
    const fixture = await learningFixture(browser, baseURL);
    const writes: string[] = [];
    page.on('request', (req) => {
      if (
        req.method() !== 'GET' &&
        !req.url().endsWith('/auth/sessions') &&
        new URL(req.url()).pathname.startsWith('/api/')
      )
        writes.push(req.url());
    });
    await page.route('**/assets/' + role + '-*.js', (route) => route.abort('failed'));
    await signIn(page, fixture[role]);
    await expect(
      page.getByText('Chưa tải được nội dung. Hãy tải lại trang để tiếp tục.', { exact: true }),
    ).toBeVisible();
    await page.unroute('**/assets/' + role + '-*.js');
    await page.getByRole('button', { name: 'Tải lại trang', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page).toHaveURL(new RegExp('/' + role + '$'));
    expect(writes).toEqual([]);
    if (role !== 'admin') expect((await page.request.get('/api/v1/users')).status()).toBe(403);
  });
