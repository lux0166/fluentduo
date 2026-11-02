import { expect, test } from '@playwright/test';
import { ids, operationsApi, pageOf } from './helpers/operations-api';

const title = 'Theo dõi việc học tiếng Anh 1 kèm 1';

test('HTTP fixture: a guest sees the public home before choosing to sign in', async ({ page }) => {
  const api = await operationsApi(page, 'student', () => undefined, false);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(page).toHaveURL('/');
  expect(api.calls).toEqual([]);
  await page.getByRole('link', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL('/login');
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Mật khẩu', { exact: true })).toHaveValue('');
  await expect(page.getByText('Tài khoản do trung tâm cấp.', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Trang chủ', exact: true }).click();
  await expect(page).toHaveURL('/');
});

test('HTTP fixture: even an existing admin session keeps the home public until sign in is chosen', async ({
  page,
}) => {
  const api = await operationsApi(page, 'admin', () => undefined);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  expect(api.calls).toEqual([]);
  await page.getByRole('link', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL('/admin/enrollments');
  await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toBeVisible();
});

for (const [role, destination] of [
  ['student', '/learn'],
  ['teacher', '/students'],
  ['admin', '/admin/enrollments'],
] as const) {
  test(`HTTP fixture: ${role} signs in to the backend role's own home`, async ({ page }) => {
    const api = await operationsApi(page, role, () => undefined, false);
    await page.goto('/login');
    await page.getByLabel('Email', { exact: true }).fill(`${role}@example.test`);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Fixture-password-123');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).toHaveURL(destination);
    await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toBeVisible();
    expect(api.unexpected).toEqual([]);
    await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    await expect(page).toHaveURL('/login');
    await expect(page.getByRole('heading', { name: 'Đăng nhập', exact: true })).toBeVisible();
  });
}

test('HTTP fixture: a temporary account cannot pass the password-change gate through a deep link', async ({
  page,
}) => {
  const api = await operationsApi(page, 'student', () => undefined);
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        id: ids.student,
        display_name: 'Học viên kiểm thử',
        email: 'student@example.test',
        roles: ['student'],
        must_change_password: true,
      },
    }),
  );
  await page.goto('/learn');
  await expect(page).toHaveURL('/login?next=%2Flearn');
  await expect(page.getByRole('heading', { name: 'Đổi mật khẩu', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toHaveCount(0);
  expect(api.calls.some((call) => call.path === '/enrollments')).toBe(false);
});

test('HTTP fixture: backend mixed roles use the admin home without changing granted permissions', async ({
  page,
}) => {
  await operationsApi(page, 'admin', () => undefined);
  await page.route('**/api/v1/auth/me', (route) =>
    route.fulfill({
      json: {
        id: ids.admin,
        display_name: 'Nhân sự kiểm thử',
        roles: ['teacher', 'admin'],
        must_change_password: false,
      },
    }),
  );
  await page.goto('/login');
  await expect(page).toHaveURL('/admin/enrollments');
  await expect(
    page
      .getByRole('navigation', { name: 'Điều hướng chính' })
      .getByRole('link', { name: 'Khung giờ rảnh', exact: true }),
  ).toBeVisible();
});

for (const width of [320, 390, 1280]) {
  test(`public home: keyboard navigation and no overflow at ${width}px`, async ({
    page,
  }, testInfo) => {
    const api = await operationsApi(page, 'student', () => undefined, false);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await page.screenshot({ path: testInfo.outputPath(`home-${width}.png`), fullPage: true });
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Đến nội dung chính', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#public-main')).toBeFocused();
    expect(api.calls).toEqual([]);
  });
}

test('HTTP fixture: guest deep links go through login and keep their safe path, query and fragment', async ({
  page,
}) => {
  await operationsApi(
    page,
    'student',
    (call) => (call.path === '/lessons' ? { body: pageOf([]) } : undefined),
    false,
  );
  const target = '/schedule?view=week#today';
  await page.goto(target);
  await expect(page).toHaveURL(`/login?next=${encodeURIComponent(target)}`);
  await page.getByLabel('Email', { exact: true }).fill('student@example.test');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('Fixture-password-123');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(target);
});

for (const next of [
  'https://outside.example.invalid',
  '//outside.example.invalid',
  '/admin/users',
  '/preview/admin',
  '/login',
]) {
  test(`HTTP fixture: student rejects an unsafe or unrelated login target ${next}`, async ({
    page,
  }) => {
    const api = await operationsApi(page, 'student', () => undefined, false);
    await page.goto(`/login?next=${encodeURIComponent(next)}`);
    await page.getByLabel('Email', { exact: true }).fill('student@example.test');
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Fixture-password-123');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).toHaveURL('/learn');
    expect(api.calls.some((call) => call.path === '/users')).toBe(false);
  });
}
