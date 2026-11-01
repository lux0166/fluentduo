import { expect, test } from '@playwright/test';
import type { Page, Response } from '@playwright/test';

const env = process.env,
  baseURL = env['LIVE_BASE_URL'];
function required(name: string) {
  const value = env[`LIVE_ADMIN_SEARCH_${name}`];
  if (!value) throw new Error(`Missing isolated admin search fixture: ${name}`);
  return value;
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected API object');
  return value as Record<string, unknown>;
}
function resourceId(value: unknown) {
  const id = object(value)['id'];
  if (typeof id !== 'string') throw new Error('Expected resource ID');
  return id;
}
function mutation(page: Page, suffix: string, method = 'POST') {
  return page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith(suffix) && response.request().method() === method,
  );
}
async function status(response: Promise<Response>, expected: number) {
  const result = await response;
  expect(result.status(), `Mutation ${new URL(result.url()).pathname}`).toBe(expected);
  return result;
}
async function search(page: Page, label: string, value: string) {
  const input = page.getByRole('searchbox', { name: label, exact: true });
  await input.fill(value);
  await input.press('Enter');
}

test.describe('admin bounded search through real HTTPS API and PostgreSQL', () => {
  test.skip(
    !baseURL || !env['LIVE_ADMIN_SEARCH_ADMIN_EMAIL'],
    'Requires isolated admin search actors from learning-live-fixture.ts.',
  );
  test.use({
    baseURL,
    ignoreHTTPSErrors: Boolean(baseURL && new URL(baseURL).hostname === 'localhost'),
  });
  test('one admin finds old records, creates enrollment and payments, confirms and voids, then blocks and resets an old account without 429', async ({
    page,
  }, info) => {
    test.setTimeout(90_000);
    const calls: { method: string; path: string; query: URLSearchParams; status: number }[] = [];
    const pages: {
      path: string;
      role: string | null;
      q: string | null;
      ids: string[];
      next: boolean;
    }[] = [];
    const reads: Promise<void>[] = [];
    page.on('response', (response) => {
      const url = new URL(response.url());
      if (!url.pathname.startsWith('/api/v1/')) return;
      const path = url.pathname.slice('/api/v1'.length),
        method = response.request().method();
      calls.push({ method, path, query: url.searchParams, status: response.status() });
      if (
        method === 'GET' &&
        ['/users', '/courses', '/enrollments', '/payment-records'].includes(path) &&
        response.ok()
      ) {
        reads.push(
          (async () => {
            const data = object(await response.json());
            if (!Array.isArray(data['items'])) throw new Error('Expected list items');
            expect(data['items'].length).toBeLessThanOrEqual(20);
            pages.push({
              path,
              role: url.searchParams.get('role'),
              q: url.searchParams.get('q'),
              ids: data['items'].map(resourceId),
              next: Boolean(data['next_cursor']),
            });
          })(),
        );
      }
    });
    await page.goto('/learn');
    await page.getByRole('textbox', { name: 'Email', exact: true }).fill(required('ADMIN_EMAIL'));
    const password = env['LIVE_PASSWORD'];
    if (!password) throw new Error('Missing isolated fixture password');
    await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/enrollments$/);
    await expect(page.getByRole('button', { name: 'Tạo đăng ký học', exact: true })).toBeVisible();
    expect(calls.filter((call) => ['/users', '/courses'].includes(call.path))).toHaveLength(0);
    await page.getByRole('button', { name: 'Tạo đăng ký học', exact: true }).click();
    const create = page.getByRole('dialog', { name: 'Tạo đăng ký học', exact: true });
    // Old-dated actors lie beyond page one on the accumulated DB. On a clean DB the same search is still required.
    await expect(create.getByLabel('Học viên', { exact: true })).toHaveAttribute(
      'aria-busy',
      'false',
    );
    await expect(create.getByLabel('Giáo viên', { exact: true })).toHaveAttribute(
      'aria-busy',
      'false',
    );
    await expect(create.getByLabel('Khóa học', { exact: true })).toHaveAttribute(
      'aria-busy',
      'false',
    );
    await Promise.all(reads);
    let offFirstPage = 0;
    for (const target of [
      { path: '/users', role: 'student', id: required('STUDENT_ID') },
      { path: '/users', role: 'teacher', id: required('MENTOR_ID') },
      { path: '/courses', role: null, id: required('COURSE_ID') },
    ]) {
      const first = pages.find(
        (item) => item.path === target.path && item.role === target.role && !item.q,
      );
      expect(first).toBeDefined();
      if (first?.next) {
        expect(first.ids).not.toContain(target.id);
        offFirstPage++;
      }
    }
    await search(page, 'Tìm học viên', required('STUDENT_EMAIL'));
    await create.getByLabel('Học viên', { exact: true }).selectOption(required('STUDENT_ID'));
    await search(page, 'Tìm giáo viên', required('MENTOR_EMAIL'));
    await create.getByLabel('Giáo viên', { exact: true }).selectOption(required('MENTOR_ID'));
    await search(page, 'Tìm khóa học', required('COURSE_CODE'));
    await create.getByLabel('Khóa học', { exact: true }).selectOption(required('COURSE_ID'));
    await page.screenshot({ path: info.outputPath('old-records-selected.png'), fullPage: true });
    const created = mutation(page, '/enrollments');
    await create.getByRole('button', { name: 'Tạo đăng ký học', exact: true }).click();
    const enrollmentId = resourceId(await (await status(created, 201)).json());
    await expect(create).toBeHidden();
    await search(page, 'Tìm học viên, giáo viên hoặc khóa học', enrollmentId);
    await expect(page.getByRole('table')).toContainText(required('STUDENT_NAME'));
    await expect(page.getByRole('table')).toContainText(required('MENTOR_NAME'));
    for (const confirm of [true, false]) {
      await page.goto('/admin/payments');
      await page.getByRole('button', { name: 'Tạo khoản thu', exact: true }).click();
      const payment = page.getByRole('dialog', { name: 'Tạo khoản thu', exact: true });
      await search(page, 'Tìm đăng ký học', enrollmentId);
      await payment.getByLabel('Đăng ký học', { exact: true }).selectOption(enrollmentId);
      await payment.getByLabel('Số tiền (VND)', { exact: true }).fill('200000');
      await payment.getByLabel('Số buổi cấp', { exact: true }).fill('2');
      const reference = `SEARCH-${crypto.randomUUID()}`;
      await payment.getByLabel('Mã tham chiếu', { exact: true }).fill(reference);
      const stored = mutation(page, '/payment-records');
      await payment.getByRole('button', { name: 'Tạo khoản thu', exact: true }).click();
      const paymentId = resourceId(await (await status(stored, 201)).json());
      await expect(payment).toBeHidden();
      await search(page, 'Tìm khoản thu, học viên hoặc khóa học', reference);
      await page
        .getByRole('button', { name: `${confirm ? 'Xác nhận' : 'Hủy'} ${reference}`, exact: true })
        .click();
      const decision = page.getByRole('dialog');
      await decision
        .getByLabel(confirm ? 'Nội dung xác nhận' : 'Lý do hủy', { exact: true })
        .fill(confirm ? 'Đã đối chiếu khoản thu.' : 'Nhập trùng khoản thu.');
      const decided = mutation(
        page,
        `/payment-records/${paymentId}/${confirm ? 'confirmations' : 'voids'}`,
      );
      await decision
        .getByRole('button', {
          name: confirm ? 'Xác nhận khoản thu' : 'Hủy khoản thu',
          exact: true,
        })
        .click();
      await status(decided, 200);
      await expect(decision).toBeHidden();
      await page
        .getByRole('combobox', { name: 'Trạng thái khoản thu', exact: true })
        .selectOption(confirm ? 'confirmed' : 'voided');
      await expect(page.getByRole('table')).toContainText(confirm ? 'Đã xác nhận' : 'Đã hủy');
    }
    const ledger = await page.request.get(
      `/api/v1/enrollments/${enrollmentId}/credit-ledger?limit=20`,
    );
    calls.push({
      method: 'GET',
      path: `/enrollments/${enrollmentId}/credit-ledger`,
      query: new URLSearchParams({ limit: '20' }),
      status: ledger.status(),
    });
    expect(ledger.status()).toBe(200);
    expect(object(await ledger.json())['totals']).toMatchObject({
      available: 2,
      reserved: 0,
      consumed: 0,
    });
    await page.goto('/admin/courses');
    await search(page, 'Tìm mã hoặc tên khóa học', required('COURSE_CODE'));
    await expect(page.getByRole('table')).toContainText(required('COURSE_TITLE'));
    await page.goto('/admin/users');
    await search(page, 'Tìm họ tên hoặc email', required('STUDENT_EMAIL'));
    const row = page.getByRole('row').filter({ hasText: required('STUDENT_EMAIL') });
    for (const state of ['blocked', 'active']) {
      await row
        .getByRole('button', { name: `Sửa ${required('STUDENT_NAME')}`, exact: true })
        .click();
      const edit = page.getByRole('dialog', { name: 'Lưu tài khoản', exact: true });
      await edit.getByLabel('Trạng thái', { exact: true }).selectOption(state);
      const patched = mutation(page, `/users/${required('STUDENT_ID')}`, 'PATCH');
      await edit.getByRole('button', { name: 'Lưu tài khoản', exact: true }).click();
      await status(patched, 200);
      await expect(edit).toBeHidden();
      await expect(row).toContainText(state === 'blocked' ? 'Đã khóa' : 'Đang hoạt động');
    }
    await row
      .getByRole('button', { name: `Đặt lại mật khẩu ${required('STUDENT_NAME')}`, exact: true })
      .click();
    const reset = page.getByRole('dialog', { name: 'Đặt lại mật khẩu', exact: true });
    await reset
      .getByLabel('Mật khẩu tạm (ít nhất 12 ký tự)', { exact: true })
      .fill(`Search-${crypto.randomUUID()}-Aa1`);
    await reset.getByLabel('Lý do', { exact: true }).fill('Người học yêu cầu khôi phục tài khoản.');
    const resetDone = mutation(page, `/users/${required('STUDENT_ID')}/password-resets`);
    await reset.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click();
    await status(resetDone, 204);
    await expect(reset).toBeHidden();
    await page.screenshot({ path: info.outputPath('old-account-updated.png'), fullPage: true });
    await Promise.all(reads);
    expect(calls.filter((call) => call.status === 429 || call.status >= 500)).toEqual([]);
    const listReads = calls.filter(
      (call) =>
        call.method === 'GET' &&
        ['/users', '/courses', '/enrollments', '/payment-records'].includes(call.path),
    );
    expect(listReads.length).toBeLessThanOrEqual(40);
    expect(
      listReads.every((call) => call.query.get('limit') === '20' && !call.query.has('cursor')),
    ).toBe(true);
    expect(calls.length).toBeLessThan(70);
    await info.attach('admin-request-counts', {
      body: JSON.stringify(
        {
          total: calls.length,
          listReads: listReads.length,
          offFirstPage,
          statuses: calls.reduce<Record<string, number>>((counts, call) => {
            counts[call.status] = (counts[call.status] ?? 0) + 1;
            return counts;
          }, {}),
        },
        null,
        2,
      ),
      contentType: 'application/json',
    });
  });
});
