import { expect, test } from '@playwright/test';
import type { User } from '../src/api';
import { ADMIN_PERMISSIONS } from '../src/admin/admin-permissions';

type Recording = { target: Element; animation: Animation };
declare global {
  interface Window {
    motionRecords: Recording[];
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const recorded = window;
    recorded.motionRecords = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      const animation = animate.call(this, frames, options);
      recorded.motionRecords.push({ target: this, animation });
      return animation;
    };
  });
});

test('an explicit motion choice overrides the device, survives navigation and can be reversed', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
  await page.getByLabel('Cài đặt chuyển động', { exact: true }).click();
  const panel = page.locator('.motion-settings[open]');
  const choice = panel.getByLabel('Chuyển động giao diện');
  await choice.selectOption('on');
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'full');
  expect(
    await page.locator('.lp-hero-copy').evaluate((el) => getComputedStyle(el).animationName),
  ).toBe('lp-enter');
  expect(
    await page
      .locator('.lp-button')
      .first()
      .evaluate((el) => getComputedStyle(el).transitionDuration),
  ).not.toContain('0s');
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Cài đặt chuyển động', { exact: true })).toBeFocused();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'full');
  await page.getByRole('link', { name: 'Đăng nhập', exact: true }).first().click();
  await expect(page).toHaveURL(/\/dang-nhap$/);
  await expect(page.getByRole('heading', { name: 'Đăng nhập', exact: true })).toBeVisible();
  await page.getByLabel('Cài đặt chuyển động', { exact: true }).click();
  await expect(page.getByLabel('Chuyển động giao diện')).toHaveValue('on');
  await page.getByLabel('Chuyển động giao diện').selectOption('off');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
  await page.getByLabel('Chuyển động giao diện').selectOption('system');
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'full');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
});

test('roadmap animation obeys the explicit choice and keyboard selection stays immediate', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByLabel('Cài đặt chuyển động', { exact: true }).click();
  await page
    .locator('.motion-settings[open]')
    .getByLabel('Chuyển động giao diện')
    .selectOption('on');
  await page.keyboard.press('Escape');
  const progress = () =>
    page.locator('.fd-travel').evaluate((el) => {
      const path = el as SVGPathElement;
      return 1 - parseFloat(path.style.strokeDashoffset) / parseFloat(path.style.strokeDasharray);
    });
  await page.locator('[data-node="5"]').click();
  await expect.poll(progress).toBeCloseTo(1, 3);
  const keyboardValue = await page.locator('[data-node="0"]').evaluate((element) => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    const path = document.querySelector('.fd-travel') as SVGPathElement;
    return 1 - parseFloat(path.style.strokeDashoffset) / parseFloat(path.style.strokeDasharray);
  });
  expect(keyboardValue).toBeCloseTo(0, 3);
  await expect.poll(progress).toBeCloseTo(0, 3);
  const startingValue = await page.locator('[data-node="5"]').evaluate((element) => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    const path = document.querySelector('.fd-travel') as SVGPathElement;
    return 1 - parseFloat(path.style.strokeDashoffset) / parseFloat(path.style.strokeDasharray);
  });
  expect(startingValue).toBeLessThan(1);
  await page.getByLabel('Cài đặt chuyển động', { exact: true }).click();
  await page
    .locator('.motion-settings[open]')
    .getByLabel('Chuyển động giao diện')
    .selectOption('off');
  await expect.poll(progress).toBeCloseTo(1, 3);
  const reducedValue = await page.locator('[data-node="0"]').evaluate((element) => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    const path = document.querySelector('.fd-travel') as SVGPathElement;
    return 1 - parseFloat(path.style.strokeDashoffset) / parseFloat(path.style.strokeDasharray);
  });
  expect(reducedValue).toBeCloseTo(0, 3);
});

test('section entrances play once, stop across tabs, and clean up on navigation', async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByLabel('Cài đặt chuyển động', { exact: true }).click();
  await page
    .locator('.motion-settings[open]')
    .getByLabel('Chuyển động giao diện')
    .selectOption('on');
  await page.keyboard.press('Escape');
  await page.locator('#faq-title').scrollIntoViewIfNeeded();
  const entrances = () =>
    page.evaluate(
      () => window.motionRecords.filter((record) => record.target.id === 'faq-title').length,
    );
  await expect.poll(entrances).toBe(1);
  await page.evaluate(() => scrollTo(0, 0));
  await page.locator('#faq-title').scrollIntoViewIfNeeded();
  expect(await entrances()).toBe(1);
  const other = await context.newPage();
  try {
    await other.goto('/dang-nhap');
    await other.getByLabel('Cài đặt chuyển động', { exact: true }).click();
    await other.getByLabel('Chuyển động giao diện').selectOption('off');
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
    expect(
      await page.evaluate(
        () =>
          document.getAnimations().filter((animation) => animation.playState === 'running').length,
      ),
    ).toBe(0);
    await other.getByLabel('Chuyển động giao diện').selectOption('on');
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'full');
  } finally {
    await other.close();
  }
  // Leave while an observer/animation may still be queued, then remount the landing.
  await page.getByRole('link', { name: 'Đăng nhập', exact: true }).first().click();
  expect(
    await page.evaluate(
      () =>
        window.motionRecords.filter(
          (record) => !record.target.isConnected && record.animation.playState === 'running',
        ).length,
    ),
  ).toBe(0);
  await page.getByRole('link', { name: 'Về trang giới thiệu' }).click();
  await page.locator('#faq-title').scrollIntoViewIfNeeded();
  await expect.poll(entrances).toBe(2);
  expect(errors).toEqual([]);
});

test('settings work without persistent storage or IntersectionObserver', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Storage.prototype, 'getItem', {
      value() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
    Object.defineProperty(Storage.prototype, 'setItem', {
      value() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
    Reflect.deleteProperty(window, 'IntersectionObserver');
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByLabel('Cài đặt chuyển động', { exact: true }).click();
  await page
    .locator('.motion-settings[open]')
    .getByLabel('Chuyển động giao diện')
    .selectOption('on');
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'full');
  await page.keyboard.press('Escape');
  await page.locator('#faq-title').scrollIntoViewIfNeeded();
  await expect(page.locator('#faq-title')).toBeVisible();
  await page.getByRole('link', { name: 'Đăng nhập', exact: true }).first().click();
  await expect(page).toHaveURL(/\/dang-nhap$/);
  await expect(page.getByRole('heading', { name: 'Đăng nhập', exact: true })).toBeVisible();
  await page.getByLabel('Cài đặt chuyển động', { exact: true }).click();
  await expect(page.getByLabel('Chuyển động giao diện')).toHaveValue('on');
});

test('motion settings fit desktop and the existing mobile menu', async ({ page }) => {
  await page.goto('/');
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    if (width <= 900) {
      await page.getByRole('button', { name: 'Mở menu', exact: true }).click();
      const menu = page.getByRole('dialog', { name: 'Menu điều hướng' });
      const choice = menu.getByLabel('Chuyển động giao diện');
      await choice.selectOption('on');
      await expect(choice).toBeInViewport();
      const bounds = await choice.boundingBox();
      expect(bounds && bounds.height >= 44 && bounds.width >= 44).toBe(true);
      await choice.selectOption('off');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: 'Mở menu', exact: true })).toBeFocused();
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
  }
});

test('shared dialogs obey forced motion while keyboard opening stays immediate', async ({
  page,
}) => {
  // Render the real workspace and Modal with read-only API fixtures; never write to the demo DB.
  const user: User = {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'motion@example.invalid',
    display_name: 'Quản trị',
    status: 'active',
    must_change_password: false,
    version: 1,
    created_at: '2026-11-13T00:00:00Z',
    roles: ['admin'],
    permissions: [...ADMIN_PERMISSIONS],
    admin_roles: [
      { id: '00000000-0000-4000-8000-000000000099', slug: 'super_admin', name: 'Quản trị tối cao' },
    ],
  };
  const writes: string[] = [];
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    if (request.method() !== 'GET') {
      writes.push(request.url());
      await route.abort();
      return;
    }
    const path = new URL(request.url()).pathname;
    if (path === '/api/v1/auth/me') await route.fulfill({ json: user });
    else if (path === '/api/v1/courses')
      await route.fulfill({ json: { items: [], next_cursor: null } });
    else await route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/admin/khoa-hoc');
  await page.locator('.account summary').click();
  await page.getByLabel('Chuyển động giao diện').selectOption('on');
  await page.locator('.account summary').click();
  const trigger = page.getByRole('button', { name: 'Thêm khóa học', exact: true });
  const modal = page.getByRole('dialog', { name: 'Thêm khóa học', exact: true });
  const modalRecords = () =>
    page.evaluate(
      () => window.motionRecords.filter((record) => record.target.matches('dialog.modal')).length,
    );
  await trigger.click();
  await expect(modal).toBeVisible();
  expect(await modalRecords()).toBe(1);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(modal).toBeVisible();
  expect(await modalRecords()).toBe(1);
  await page.keyboard.press('Escape');
  await page.locator('.account summary').click();
  await page.getByLabel('Chuyển động giao diện').selectOption('off');
  await page.locator('.account summary').click();
  await trigger.click();
  await expect(modal).toBeVisible();
  expect(await modalRecords()).toBe(1);
  expect(writes).toEqual([]);
});
