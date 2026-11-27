import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { learningFixture, required } from './learning-fixture';
import type { Account as LoginAccount } from './learning-fixture';
import type { Account } from '../src/accounts-data';
import type { Output } from '../src/api';
let fixture: Awaited<ReturnType<typeof learningFixture>>;
let now: number;
const tokens = new WeakMap<Page, string>();
async function clock(time: number) {
  const path = resolve(required('FLUENTDUO_QA_CLOCK'));
  if (
    dirname(path) !== resolve(import.meta.dirname, '../../../.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(path))
  )
    throw new Error('Dedicated QA clock required');
  await writeFile(path, new Date(time).toISOString());
}
async function signIn(
  page: Page,
  user: LoginAccount,
  password = required('DEMO_PASSWORD'),
  status = 201,
) {
  await page.context().clearCookies();
  await page.goto('/dang-nhap');
  await page.getByLabel('Email', { exact: true }).fill(user.email);
  await page
    .getByLabel('Mật khẩu', { exact: true })
    .fill(password)
    .catch(() => {
      throw new Error('Unable to fill secret input');
    });
  const response = page.waitForResponse(
    (res) => res.url().endsWith('/auth/sessions') && res.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  const login = await response;
  expect(login.status()).toBe(status);
  if (status !== 201) return;
  const body = (await login.json()) as {
    csrf_token: string;
    user: { must_change_password: boolean };
  };
  tokens.set(page, body.csrf_token);
  page.on('response', (response) => {
    if (response.url().endsWith('/auth/csrf') && response.status() === 200)
      void response
        .json()
        .then((body: { csrf_token: string }) => tokens.set(page, body.csrf_token))
        .catch(() => undefined);
  });
  if (body.user.must_change_password)
    await expect(page.getByRole('heading', { name: 'Đổi mật khẩu', exact: true })).toBeVisible();
  else await expect(page).toHaveURL(/\/(admin|student|teacher)(?:\?|\/|$)/);
}
async function write(page: Page, path: string, body: object, method: 'POST' | 'PATCH' = 'POST') {
  const token = tokens.get(page);
  if (!token) throw new Error('A signed-in QA session is required');
  return page.request.fetch('/api/v1' + path, {
    method,
    data: body,
    headers: { Origin: required('APP_ORIGIN'), 'X-CSRF-Token': token },
  });
}
async function read(page: Page, id: string) {
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ limit: '20', ...(cursor && { cursor }) });
    const response = await page.request.get('/api/v1/users?' + query);
    expect(response.status()).toBe(200);
    const result = (await response.json()) as Output<'/api/v1/users'>;
    const row = result.items.find((row) => row.id === id);
    if (row) return row;
    cursor = result.next_cursor;
  } while (cursor);
  throw new Error('Missing account fixture');
}
const path = (id: string) => '/admin/tai-khoan?tai-khoan=' + id;
const resetMessage =
  'Đã đặt lại mật khẩu. Các phiên cũ đã kết thúc; người dùng cần đổi mật khẩu khi đăng nhập lại.';
async function details(page: Page, id = fixture.student.id) {
  await page.goto(path(id));
  const modal = page.getByRole('dialog', { name: 'Thông tin tài khoản', exact: true });
  await expect(modal.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true })).toBeVisible();
  return modal;
}
async function resetForm(page: Page, password: string) {
  await page.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Đặt lại mật khẩu', exact: true });
  await form
    .getByLabel('Mật khẩu tạm', { exact: true })
    .fill(password)
    .catch(() => {
      throw new Error('Unable to fill secret input');
    });
  await form
    .getByLabel('Lý do đặt lại mật khẩu', { exact: true })
    .fill('Người dùng cần cấp lại quyền đăng nhập.');
  return form;
}
async function changePassword(page: Page, before: string, after: string) {
  await page
    .getByLabel('Mật khẩu hiện tại', { exact: true })
    .fill(before)
    .catch(() => {
      throw new Error('Unable to fill secret input');
    });
  await page
    .getByLabel('Mật khẩu mới', { exact: true })
    .fill(after)
    .catch(() => {
      throw new Error('Unable to fill secret input');
    });
  const response = page.waitForResponse(
    (res) => res.url().endsWith('/auth/password-changes') && res.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Lưu mật khẩu', exact: true }).click();
  expect((await response).status()).toBe(204);
}
async function createForm(page: Page) {
  await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Tạo tài khoản', exact: true });
  const email = 'qa-' + crypto.randomUUID() + '@example.invalid';
  await form.getByLabel('Họ và tên', { exact: true }).fill('Trần An');
  await form.getByLabel('Email', { exact: true }).fill(email);
  await form.getByRole('checkbox', { name: 'Học viên', exact: true }).check();
  await form
    .getByLabel('Mật khẩu tạm', { exact: true })
    .fill(required('DEMO_PASSWORD'))
    .catch(() => {
      throw new Error('Unable to fill secret input');
    });
  return { form, email };
}
async function noSecret(page: Page, secret: string) {
  expect(
    await page.evaluate(
      (value) =>
        location.href.includes(value) ||
        document.body.innerText.includes(value) ||
        [...Object.values(localStorage), ...Object.values(sessionStorage)].some((item) =>
          item.includes(value),
        ),
      secret,
    ),
  ).toBe(false);
}
test.beforeEach(async ({ browser, baseURL }) => {
  now = Date.now();
  await clock(now);
  fixture = await learningFixture(browser, baseURL);
});

test('creation validates fields, unique email and never offers role editing for an existing user', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  await page.goto('/admin/tai-khoan');
  await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
  const form = page.getByRole('dialog');
  await expect(form.getByRole('checkbox', { checked: true })).toHaveCount(0);
  await form.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
  await expect(form.getByRole('alert')).toHaveCount(4);
  await expect(form.getByLabel('Họ và tên', { exact: true })).toBeFocused();
  await form.getByLabel('Họ và tên', { exact: true }).fill('Tên cần được giữ.');
  await form.getByLabel('Email', { exact: true }).fill(fixture.student.email);
  await form.getByRole('checkbox', { name: 'Học viên', exact: true }).check();
  await form.getByLabel('Mật khẩu tạm', { exact: true }).fill(required('DEMO_PASSWORD'));
  await form.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
  await expect(form.getByRole('alert')).toHaveText(/Email này đã có tài khoản/);
  await expect(form.getByLabel('Họ và tên', { exact: true })).toHaveValue('Tên cần được giữ.');
  await expect(form.getByLabel('Mật khẩu tạm', { exact: true })).toHaveValue('');
  await form.getByLabel('Đóng', { exact: true }).click();
  await details(page);
  await expect(page.getByRole('dialog').getByRole('checkbox')).toHaveCount(0);
  const user = await read(page, fixture.student.id);
  expect(
    (
      await write(page, '/users/' + user.id, { version: user.version, roles: ['admin'] }, 'PATCH')
    ).status(),
  ).toBe(422);
});

test('API pagination and role/status filters keep every account distinct and reject invalid cursors', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  const known: string[] = [];
  for (let index = 0; index < 21; index++) {
    const response = await write(page, '/users', {
      email: 'page-' + crypto.randomUUID() + '@example.invalid',
      display_name: 'Học viên ' + index,
      roles: ['student'],
      temporary_password: required('DEMO_PASSWORD'),
    });
    expect(response.status()).toBe(201);
    known.push(((await response.json()) as Account).id);
  }
  await page.goto('/admin/tai-khoan');
  await page.getByLabel('Vai trò', { exact: true }).selectOption('student');
  await page.getByRole('button', { name: 'Lọc tài khoản', exact: true }).click();
  const seen: string[] = [];
  let pages = 0;
  for (;;) {
    await expect(page.locator('.account-item').first()).toBeVisible();
    const ids = await page
      .locator('.account-item .text-link')
      .evaluateAll((nodes) => nodes.map((node) => node.id.replace('account-row-', '')));
    seen.push(...ids);
    pages++;
    const next = page.getByRole('button', { name: 'Trang sau', exact: true });
    if (!(await next.count())) break;
    await next.click();
    await expect(
      page.getByRole('heading', { name: 'Danh sách tài khoản', exact: true }),
    ).toBeFocused();
    if (pages > 20) throw new Error('Unexpected pagination loop');
  }
  expect(pages).toBeGreaterThan(1);
  expect(new Set(seen).size).toBe(seen.length);
  for (const id of known) expect(seen).toContain(id);
  await page.getByLabel('Trạng thái tài khoản').selectOption('blocked');
  await page.getByRole('button', { name: 'Lọc tài khoản', exact: true }).click();
  await expect(page).not.toHaveURL(/sau=/);
  await page.goto('/admin/tai-khoan?vai-tro=student&sau=not-a-cursor');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Về trang đầu', exact: true }).click();
  await expect(page.locator('.account-item').first()).toBeVisible();
  let reads = 0;
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === '/api/v1/users') reads++;
  });
  await page.goto('/admin/tai-khoan?vai-tro=invalid');
  await expect(
    page.getByText('Bộ lọc trong đường dẫn không hợp lệ. Chọn lại vai trò và trạng thái.', {
      exact: true,
    }),
  ).toBeVisible();
  expect(reads).toBe(0);
});

test('renaming keeps email and roles, while self-rename updates the shell without revoking the session', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  const before = await read(page, fixture.admin.id);
  await details(page, fixture.admin.id);
  await page.getByRole('button', { name: 'Sửa tên hiển thị', exact: true }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Họ và tên').fill('Quản trị An');
  const sent = page.waitForRequest(
    (req) => req.url().endsWith('/users/' + fixture.admin.id) && req.method() === 'PATCH',
  );
  await form.getByRole('button', { name: 'Lưu tên hiển thị', exact: true }).click();
  expect(Object.keys((await sent).postDataJSON()).sort()).toEqual(['display_name', 'version']);
  await expect(page.locator('.account-meta strong')).toHaveText('Quản trị An');
  const after = await read(page, fixture.admin.id);
  expect(after.email).toBe(before.email);
  expect(after.roles).toEqual(before.roles);
  expect((await page.request.get('/api/v1/auth/me')).status()).toBe(200);
  await page.reload();
  await expect(page.locator('.account-meta strong')).toHaveText('Quản trị An');
});

test('blocking revokes sessions, prevents login, and unlocking retains credentials and learning records', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.admin);
  const before = await read(page, fixture.student.id);
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await context.newPage();
    await signIn(learner, fixture.student);
    await learner.goto('/student/ho-so');
    await details(page);
    await page.getByRole('button', { name: 'Khóa tài khoản', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Khóa tài khoản', exact: true });
    await expect(form.getByText(/Các phiên|Người dùng sẽ bị đăng xuất/)).toBeVisible();
    await form.getByRole('button', { name: 'Khóa tài khoản', exact: true }).click();
    await expect(
      page
        .getByRole('dialog', { name: 'Thông tin tài khoản', exact: true })
        .getByText('Đã khóa', { exact: true }),
    ).toBeVisible();
    expect((await learner.request.get('/api/v1/auth/me')).status()).toBe(401);
    await learner.reload();
    await expect(learner.getByRole('heading', { name: 'Đăng nhập', exact: true })).toBeVisible();
    await signIn(learner, fixture.student, required('DEMO_PASSWORD'), 401);
    await page.getByRole('button', { name: 'Mở khóa tài khoản', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Mở khóa tài khoản', exact: true })
      .click();
    expect((await learner.request.get('/api/v1/auth/me')).status()).toBe(401);
    await signIn(learner, fixture.student);
    const rows = (await (
      await learner.request.get('/api/v1/enrollments')
    ).json()) as Output<'/api/v1/enrollments'>;
    expect(rows.items.some((row) => row.id === fixture.enrollmentId)).toBe(true);
    const after = await read(page, fixture.student.id);
    expect(after.roles).toEqual(before.roles);
    expect(after.must_change_password).toBe(before.must_change_password);
  } finally {
    await context.close();
  }
});

test('name conflicts preserve entered text and expose the current record before a deliberate retry', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  const before = await read(page, fixture.student.id);
  await details(page);
  await page.getByRole('button', { name: 'Sửa tên hiển thị', exact: true }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Họ và tên').fill('Tên đang nhập');
  expect(
    (
      await write(
        page,
        '/users/' + before.id,
        { version: before.version, display_name: 'Tên phiên khác' },
        'PATCH',
      )
    ).status(),
  ).toBe(200);
  await form.getByRole('button', { name: 'Lưu tên hiển thị', exact: true }).click();
  await expect(
    form
      .getByRole('region', { name: 'Đối chiếu thông tin', exact: true })
      .getByText('Tên phiên khác', { exact: true }),
  ).toBeVisible();
  await expect(form.getByLabel('Họ và tên')).toHaveValue('Tên đang nhập');
  await form.getByRole('button', { name: 'Giữ nội dung đang nhập', exact: true }).click();
  await form.getByRole('button', { name: 'Lưu tên hiển thị', exact: true }).click();
  const after = await read(page, before.id);
  expect(after.display_name).toBe('Tên đang nhập');
  expect(after.version).toBe(before.version + 2);
});

for (const delivered of [true, false])
  test(`uncertain name PATCH (${delivered ? 'saved' : 'unsent'}) checks safe data and never replays automatically`, async ({
    page,
  }) => {
    await signIn(page, fixture.admin);
    const before = await read(page, fixture.student.id);
    await details(page);
    await page.getByRole('button', { name: 'Sửa tên hiển thị', exact: true }).click();
    const form = page.getByRole('dialog');
    await form.getByLabel('Họ và tên').fill('Học viên mới đổi tên');
    let patches = 0;
    await page.route('**/api/v1/users/' + before.id, async (route) => {
      patches++;
      if (delivered) expect((await route.fetch()).status()).toBe(200);
      await route.abort('failed');
    });
    await form.getByRole('button', { name: 'Lưu tên hiển thị', exact: true }).click();
    await form.getByRole('button', { name: 'Kiểm tra kết quả', exact: true }).click();
    if (!delivered) {
      await form.getByRole('button', { name: 'Giữ nội dung đang nhập', exact: true }).click();
      await page.unroute('**/api/v1/users/' + before.id);
      await form.getByRole('button', { name: 'Lưu tên hiển thị', exact: true }).click();
    }
    await expect(
      page.getByRole('dialog', { name: 'Thông tin tài khoản', exact: true }),
    ).toBeVisible();
    expect(patches).toBe(1);
    expect((await read(page, before.id)).version).toBe(before.version + 1);
  });

for (const delivered of [true, false])
  test(`uncertain creation (${delivered ? 'saved' : 'unsent'}) erases the secret and checks email without claiming a password was saved`, async ({
    page,
  }) => {
    await signIn(page, fixture.admin);
    await page.goto('/admin/tai-khoan');
    const { form, email } = await createForm(page);
    let posts = 0;
    await page.route('**/api/v1/users', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      posts++;
      if (delivered) expect((await route.fetch()).status()).toBe(201);
      await route.abort('failed');
    });
    await form.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
    await expect(form.getByLabel('Mật khẩu tạm', { exact: true })).toHaveValue('');
    await form.getByRole('button', { name: 'Kiểm tra email đã dùng', exact: true }).click();
    expect(posts).toBe(1);
    await noSecret(page, required('DEMO_PASSWORD'));
    await expect(
      page.getByText('Đã tạo tài khoản. Người dùng cần đổi mật khẩu khi đăng nhập.', {
        exact: true,
      }),
    ).toHaveCount(0);
    if (delivered) {
      await form.getByRole('button', { name: 'Xem tài khoản hiện có', exact: true }).click();
      await expect(page.getByRole('dialog').getByText(email, { exact: true })).toBeVisible();
    } else {
      await form.getByRole('button', { name: 'Tiếp tục nhập tài khoản', exact: true }).click();
      await expect(form.getByLabel('Mật khẩu tạm', { exact: true })).toBeEnabled();
      await form.getByLabel('Mật khẩu tạm', { exact: true }).fill(required('DEMO_PASSWORD'));
      await page.unroute('**/api/v1/users');
      await form.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
      await expect(
        page
          .getByRole('dialog', { name: 'Thông tin tài khoản', exact: true })
          .getByText(email, { exact: true }),
      ).toBeVisible();
    }
  });

test('reset acknowledges 204, revokes old sessions and requires a password change with the new credential', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.admin);
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  const temporary = crypto.randomUUID(),
    final = crypto.randomUUID();
  try {
    const learner = await context.newPage();
    await signIn(learner, fixture.student);
    await details(page);
    const before = await read(page, fixture.student.id),
      form = await resetForm(page, temporary);
    const response = page.waitForResponse(
      (res) => res.url().endsWith('/password-resets') && res.request().method() === 'POST',
    );
    await form.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click();
    expect((await response).status()).toBe(204);
    await expect(page.getByText(resetMessage, { exact: true })).toBeVisible();
    expect((await learner.request.get('/api/v1/auth/me')).status()).toBe(401);
    await noSecret(page, temporary);
    const after = await read(page, fixture.student.id);
    expect(after.version).toBe(before.version + 1);
    expect(after.must_change_password).toBe(true);
    await signIn(learner, fixture.student, required('DEMO_PASSWORD'), 401);
    await signIn(learner, fixture.student, temporary);
    expect((await learner.request.get('/api/v1/enrollments')).status()).toBe(403);
    await changePassword(learner, temporary, final);
    await expect(learner).toHaveURL(/\/student$/);
    expect((await learner.request.get('/api/v1/enrollments')).status()).toBe(200);
  } finally {
    await context.close();
  }
});

test('resetting a blocked account does not unlock it and reset conflicts clear the password but preserve the reason', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  const before = await read(page, fixture.student.id);
  await details(page);
  const form = await resetForm(page, crypto.randomUUID());
  expect(
    (
      await write(
        page,
        '/users/' + before.id,
        { version: before.version, status: 'blocked' },
        'PATCH',
      )
    ).status(),
  ).toBe(200);
  await form.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click();
  await expect(form.getByLabel('Mật khẩu tạm', { exact: true })).toHaveValue('');
  await expect(form.getByLabel('Lý do đặt lại mật khẩu')).toHaveValue(
    'Người dùng cần cấp lại quyền đăng nhập.',
  );
  await form.getByRole('button', { name: 'Kiểm tra thông tin tài khoản', exact: true }).click();
  await expect(form.getByText('Đã khóa', { exact: true })).toBeVisible();
  await form.getByRole('button', { name: 'Tiếp tục đặt lại mật khẩu', exact: true }).click();
  await form.getByLabel('Mật khẩu tạm', { exact: true }).fill(crypto.randomUUID());
  await form.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click();
  await expect(page.getByText(resetMessage, { exact: true })).toBeVisible();
  const after = await read(page, before.id);
  expect(after.status).toBe('blocked');
  expect(after.must_change_password).toBe(true);
  expect(after.version).toBe(before.version + 2);
});

for (const delivered of [true, false])
  test(`uncertain password reset (${delivered ? 'saved' : 'unsent'}) never infers success from metadata or reuses the entered secret`, async ({
    page,
  }) => {
    await signIn(page, fixture.admin);
    const before = await read(page, fixture.student.id);
    await details(page);
    const secret = crypto.randomUUID(),
      form = await resetForm(page, secret);
    let posts = 0,
      failRead = true;
    await page.route('**/api/v1/users/' + before.id + '/password-resets', async (route) => {
      posts++;
      if (delivered) expect((await route.fetch()).status()).toBe(204);
      await route.abort('failed');
    });
    await form.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click();
    await expect(form.getByLabel('Mật khẩu tạm', { exact: true })).toHaveValue('');
    await expect(
      form.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }),
    ).toBeDisabled();
    await page.route('**/api/v1/users?*', (route) =>
      failRead ? route.abort('failed') : route.continue(),
    );
    await form.getByRole('button', { name: 'Kiểm tra thông tin tài khoản', exact: true }).click();
    await expect(form.getByRole('alert')).toBeVisible();
    failRead = false;
    await form.getByRole('button', { name: 'Kiểm tra thông tin tài khoản', exact: true }).click();
    await expect(
      form.getByRole('button', { name: 'Tiếp tục đặt lại mật khẩu', exact: true }),
    ).toBeEnabled();
    await expect(page.getByText(resetMessage, { exact: true })).toHaveCount(0);
    expect(posts).toBe(1);
    await noSecret(page, secret);
    await form.getByRole('button', { name: 'Tiếp tục đặt lại mật khẩu', exact: true }).click();
    await form.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click();
    await expect(form.getByRole('alert')).toHaveText(/Nhập mật khẩu tạm/);
    expect(posts).toBe(1);
    await form.getByLabel('Mật khẩu tạm', { exact: true }).fill(crypto.randomUUID());
    await page.unroute('**/api/v1/users/' + before.id + '/password-resets');
    await form.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click();
    await expect(page.getByText(resetMessage, { exact: true })).toBeVisible();
    expect((await read(page, before.id)).version).toBe(before.version + (delivered ? 2 : 1));
  });

test('account errors retry accessibly, role boundaries hold and expiry removes credential forms', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  let fail = true;
  await page.route('**/api/v1/users?*', (route) =>
    fail
      ? route.fulfill({
          status: 503,
          contentType: 'application/problem+json',
          body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }),
        })
      : route.continue(),
  );
  await page.goto('/admin/tai-khoan');
  await expect(page.getByRole('alert')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Danh sách tài khoản', exact: true }),
  ).toBeFocused();
  await details(page);
  const form = await resetForm(page, crypto.randomUUID());
  await clock(now + 13 * 3600000);
  await form.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click();
  await expect(page).toHaveURL(/\/dang-nhap$/);
  await expect(page.getByLabel('Mật khẩu tạm', { exact: true })).toHaveCount(0);
  await clock(now);
  await signIn(page, fixture.teacher);
  expect((await page.request.get('/api/v1/users')).status()).toBe(403);
  expect(
    (
      await write(page, '/users/' + fixture.student.id + '/password-resets', {
        version: 1,
        temporary_password: required('DEMO_PASSWORD'),
        reason: 'Không được phép.',
      })
    ).status(),
  ).toBe(403);
  await page.goto('/admin/tai-khoan');
  await expect(page.getByRole('heading', { name: 'Tài khoản', exact: true })).toHaveCount(0);
});

test('self-block explicitly explains revocation and clears the current workspace after confirmation', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  await details(page, fixture.admin.id);
  await page.getByRole('button', { name: 'Khóa tài khoản', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Khóa tài khoản', exact: true });
  await expect(form.getByText(/cần một quản trị khác để mở lại/)).toBeVisible();
  await form.getByRole('button', { name: 'Khóa tài khoản', exact: true }).click();
  await expect(page).toHaveURL(/\/dang-nhap$/);
  await expect(
    page.getByText(
      'Đã khóa tài khoản đang dùng. Cần một quản trị khác mở lại tài khoản để đăng nhập.',
      { exact: true },
    ),
  ).toBeVisible();
  expect((await page.request.get('/api/v1/auth/me')).status()).toBe(401);
});

test('self-reset returns to sign-in and the temporary credential requires changing before administration resumes', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  await details(page, fixture.admin.id);
  const password = crypto.randomUUID(),
    next = crypto.randomUUID(),
    form = await resetForm(page, password);
  await expect(
    form.getByText(/Sau khi lưu, bạn sẽ cần đăng nhập lại và đổi mật khẩu/),
  ).toBeVisible();
  await form.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click();
  await expect(page).toHaveURL(/\/dang-nhap$/);
  await expect(
    page.getByText('Đã đặt lại mật khẩu. Hãy đăng nhập bằng mật khẩu tạm vừa nhập.', {
      exact: true,
    }),
  ).toBeVisible();
  await noSecret(page, password);
  await signIn(page, fixture.admin, password);
  await changePassword(page, password, next);
  await expect(page).toHaveURL(/\/admin$/);
});

for (const width of [1440, 1024, 768, 390, 320])
  test(`accounts and six admin destinations fit ${width}px with keyboard and reduced motion`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 1024 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await signIn(page, fixture.admin);
    await page.goto('/admin/tai-khoan');
    if (width >= 768) {
      const navLinks = page.locator('nav[aria-label="Điều hướng chính"] a');
      await expect(navLinks).toHaveCount(13);
      for (const link of await navLinks.all()) {
        const size = await link.boundingBox();
        expect(size && size.width >= 44 && size.height >= 44).toBe(true);
      }
    } else {
      const trigger = page.locator('button[data-slot="sidebar-trigger"]');
      await expect(trigger).toBeVisible();
      const size = await trigger.boundingBox();
      expect(size && size.width >= 44 && size.height >= 44).toBe(true);
    }
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
    const directory = resolve(import.meta.dirname, '../../../.data/phase11-visual');
    await mkdir(directory, { recursive: true });
    await page.screenshot({ path: resolve(directory, 'list-' + width + '.png') });
    const { form } = await createForm(page);
    await form.getByRole('button', { name: 'Hiện mật khẩu', exact: true }).click();
    await form.getByRole('button', { name: 'Ẩn mật khẩu', exact: true }).click();
    await form.getByLabel('Mật khẩu tạm', { exact: true }).fill('');
    await form.getByRole('button', { name: 'Tạo tài khoản', exact: true }).focus();
    await expect(form.getByRole('button', { name: 'Tạo tài khoản', exact: true })).toBeInViewport();
    await page.screenshot({ path: resolve(directory, 'create-' + width + '.png') });
    await page.keyboard.press('Escape');
    await details(page);
    await page.screenshot({ path: resolve(directory, 'detail-' + width + '.png') });
    const reset = await resetForm(page, crypto.randomUUID());
    await reset.getByLabel('Mật khẩu tạm', { exact: true }).fill('');
    await reset.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).focus();
    await expect(
      reset.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }),
    ).toBeInViewport();
    await page.screenshot({ path: resolve(directory, 'reset-' + width + '.png') });
    await page.keyboard.press('Escape');
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
  });
test('admin creates a multi-role account and reloads its safe details', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.admin);
  await page.goto('/admin/tai-khoan');
  await expect(page.getByRole('heading', { name: 'Tài khoản', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Tạo tài khoản', exact: true });
  const email = 'account-' + crypto.randomUUID() + '@example.invalid';
  await form.getByLabel('Họ và tên', { exact: true }).fill('Nguyễn An');
  await form.getByLabel('Email', { exact: true }).fill(email);
  await form.getByRole('checkbox', { name: 'Học viên', exact: true }).check();
  await form.getByRole('checkbox', { name: 'Giáo viên', exact: true }).check();
  await form.getByLabel('Mật khẩu tạm', { exact: true }).fill(required('DEMO_PASSWORD'));
  await form.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(
    page
      .getByRole('dialog', { name: 'Thông tin tài khoản', exact: true })
      .getByText(email, { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByRole('dialog').getByText(email, { exact: true })).toBeVisible();
  await expect(
    page.getByRole('dialog').getByText('Cần đổi mật khẩu khi đăng nhập', { exact: true }),
  ).toBeVisible();
  const response = await page.request.get('/api/v1/users?role=teacher&limit=100');
  expect(response.status()).toBe(200);
  const row = ((await response.json()) as Output<'/api/v1/users'>).items.find(
    (row) => row.email === email,
  );
  expect(row?.roles.slice().sort()).toEqual(['student', 'teacher']);
  if (!row) throw new Error('Created account missing from teacher list');
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const user = await context.newPage();
    await signIn(user, { id: row.id, email });
    expect((await user.request.get('/api/v1/enrollments')).status()).toBe(403);
    await changePassword(user, required('DEMO_PASSWORD'), crypto.randomUUID());
    await expect(user).toHaveURL(/\/student$/);
    await user.locator('.account-trigger').click();
    await user.getByRole('button', { name: 'Chuyển sang giáo viên', exact: true }).click();
    await expect(user).toHaveURL(/\/teacher$/);
    expect((await user.request.get('/api/v1/auth/me')).status()).toBe(200);
  } finally {
    await context.close();
  }
});

test('reset validates reason and credential bounds before sending, preserves public input and hides a secret on reopen', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  await details(page);
  const form = await resetForm(page, 'short');
  await form.getByLabel('Lý do đặt lại mật khẩu', { exact: true }).fill('   ');
  let posts = 0;
  page.on('request', (req) => {
    if (req.url().endsWith('/password-resets') && req.method() === 'POST') posts++;
  });
  await form.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click();
  await expect(form.getByRole('alert')).toHaveCount(2);
  await expect(form.getByLabel('Mật khẩu tạm', { exact: true })).toBeFocused();
  expect(posts).toBe(0);
  await form.getByLabel('Mật khẩu tạm', { exact: true }).fill('x'.repeat(140));
  expect(
    await form
      .getByLabel('Mật khẩu tạm', { exact: true })
      .evaluate((node) => (node as HTMLInputElement).value.length),
  ).toBe(128);
  await form.getByLabel('Lý do đặt lại mật khẩu', { exact: true }).fill('a'.repeat(550));
  expect(
    (await form.getByLabel('Lý do đặt lại mật khẩu', { exact: true }).inputValue()).length,
  ).toBe(500);
  await form.getByRole('button', { name: 'Hiện mật khẩu', exact: true }).click();
  await expect(form.getByLabel('Mật khẩu tạm', { exact: true })).toHaveAttribute('type', 'text');
  await form.getByRole('button', { name: 'Ẩn mật khẩu', exact: true }).click();
  await form.getByRole('button', { name: 'Quay lại thông tin', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click();
  await expect(form.getByLabel('Mật khẩu tạm', { exact: true })).toHaveValue('');
  await expect(form.getByLabel('Mật khẩu tạm', { exact: true })).toHaveAttribute(
    'type',
    'password',
  );
  expect(posts).toBe(0);
});

test('account module load failure offers a real page reload and direct URLs reopen safe details', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  await page.route('**/assets/accounts-*.js', (route) => route.abort('failed'));
  await page.goto(path(fixture.student.id));
  await expect(
    page.getByText('Chưa tải được trang tài khoản. Hãy tải lại trang để thử lại.', { exact: true }),
  ).toBeVisible();
  await page.unroute('**/assets/accounts-*.js');
  await page.getByRole('button', { name: 'Tải lại trang', exact: true }).click();
  await expect(
    page
      .getByRole('dialog', { name: 'Thông tin tài khoản', exact: true })
      .getByText(fixture.student.email, { exact: true }),
  ).toBeVisible();
});

test('clicking Xem tài khoản on the first newly created row opens account details at 1280px and 850px', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  await page.goto('/admin/tai-khoan');
  const { form, email } = await createForm(page);
  await form.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Đóng', { exact: true }).click();

  for (const width of [1280, 850]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/admin/tai-khoan');
    const row = page.getByRole('article', { name: 'Tài khoản ' + email, exact: true });
    await expect(row).toBeVisible();
    const trigger = row.getByRole('button', { name: 'Xem tài khoản', exact: true });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: 'Thông tin tài khoản', exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(email, { exact: true })).toBeVisible();
    await dialog.getByLabel('Đóng', { exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }
});
