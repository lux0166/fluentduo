import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
const baseURL = process.env['LIVE_BASE_URL'];
const local = Boolean(baseURL && ['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname));
function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}
function mutation(page: Page, path: string, method = 'POST') {
  return page.waitForResponse(
    (r) => new URL(r.url()).pathname === `/api/v1${path}` && r.request().method() === method,
  );
}
test.describe('content catalogue through real HTTPS API and PostgreSQL', () => {
  test.skip(
    !local || !process.env['LIVE_PRIORITY_ACTIONS_ENROLLMENT_ID'],
    'Requires a dedicated local HTTPS fixture.',
  );
  test.use({ baseURL, ignoreHTTPSErrors: local });
  test('mentor opens one page, searches, creates, edits, publishes and retires without reloading the whole catalogue', async ({
    page,
  }, info) => {
    const reads: { status: number; limit: string | null; cursor: boolean }[] = [],
      failures: number[] = [],
      runtime: string[] = [];
    let totalApi = 0;
    page.on('pageerror', () => runtime.push('pageerror'));
    page.on('response', (r) => {
      const u = new URL(r.url());
      if (u.pathname.startsWith('/api/')) totalApi++;
      if (u.pathname === '/api/v1/learning-content' && r.request().method() === 'GET')
        reads.push({
          status: r.status(),
          limit: u.searchParams.get('limit'),
          cursor: u.searchParams.has('cursor'),
        });
      if (u.pathname.startsWith('/api/') && (r.status() === 429 || r.status() >= 500))
        failures.push(r.status());
    });
    await page.goto('/login');
    await page.getByLabel('Email', { exact: true }).fill(env('LIVE_PRIORITY_ACTIONS_MENTOR_EMAIL'));
    await page.getByLabel('Mật khẩu', { exact: true }).fill(env('LIVE_PASSWORD'));
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Đăng xuất', exact: true })).toBeVisible();
    await page.goto(`/teach/${env('LIVE_PRIORITY_ACTIONS_ENROLLMENT_ID')}`);
    await expect(
      page.getByRole('heading', { name: 'Nội dung luyện tập', exact: true }),
    ).toBeVisible();
    expect(reads).toEqual([]);
    for (let repeat = 0; repeat < 3; repeat++) {
      const refreshed = mutation(
        page,
        `/enrollments/${env('LIVE_PRIORITY_ACTIONS_ENROLLMENT_ID')}/learning-workspace`,
        'GET',
      );
      await page.getByRole('button', { name: 'Tải lại', exact: true }).first().click();
      expect((await refreshed).status()).toBe(200);
    }
    expect(reads).toEqual([]);
    await page.getByRole('button', { name: 'Mở kho bài luyện', exact: true }).click();
    await expect.poll(() => reads.length).toBe(1);
    const catalogue = page
      .getByRole('heading', { name: 'Nội dung luyện tập', exact: true })
      .locator('..')
      .locator('..')
      .locator('..');
    const next = catalogue.getByRole('button', { name: 'Trang sau', exact: true });
    if ((await next.isVisible()) && (await next.isEnabled())) {
      await next.click();
      await expect.poll(() => reads.length).toBe(2);
    }
    const title = `Catalogue acceptance ${Date.now()}`;
    const form = catalogue
      .locator('form')
      .filter({ has: page.getByRole('button', { name: 'Tạo nội dung nháp', exact: true }) });
    await form
      .getByLabel('Năng lực', { exact: true })
      .selectOption(env('LIVE_PRIORITY_ACTIONS_CODE'));
    await form.getByLabel('Tên bài luyện', { exact: true }).fill(title);
    await form.getByLabel('Câu hỏi', { exact: true }).fill('Describe your finished project.');
    await form.getByLabel('Lựa chọn A', { exact: true }).fill('I built a tool.');
    await form.getByLabel('Lựa chọn B', { exact: true }).fill('I builded a tool.');
    await form
      .getByLabel('Giải thích sau khi làm bài', { exact: true })
      .fill('Built is the past form.');
    const created = mutation(page, '/learning-content');
    await form.getByRole('button', { name: 'Tạo nội dung nháp', exact: true }).click();
    const response = await created;
    expect(response.status()).toBe(201);
    const body: unknown = await response.json();
    if (!body || typeof body !== 'object' || !('id' in body) || typeof body.id !== 'string')
      throw new Error('Expected content ID');
    const id = body.id;
    const row = page.locator(`[data-content-id="${id}"]`);
    await row.getByRole('button', { name: 'Sửa bài luyện nháp', exact: true }).click();
    const edit = page.getByRole('dialog', { name: 'Lưu bài luyện nháp', exact: true });
    await edit.getByLabel('Tên bài luyện', { exact: true }).fill(`${title} edited`);
    const patched = mutation(page, `/learning-content/${id}`, 'PATCH');
    await edit.getByRole('button', { name: 'Lưu bài luyện nháp', exact: true }).click();
    expect((await patched).status()).toBe(200);
    await expect(row.getByText(`${title} edited`, { exact: true })).toBeVisible();
    const published = mutation(page, `/learning-content/${id}/publications`);
    await row.getByRole('button', { name: 'Công bố bài luyện', exact: true }).click();
    expect((await published).status()).toBe(200);
    await row.getByRole('button', { name: 'Ngừng sử dụng bài luyện', exact: true }).click();
    const retire = page.getByRole('dialog', { name: 'Ngừng sử dụng bài luyện', exact: true });
    const retired = mutation(page, `/learning-content/${id}/retirements`);
    await retire.getByRole('button', { name: 'Ngừng sử dụng bài luyện', exact: true }).click();
    expect((await retired).status()).toBe(200);
    await expect(retire).toBeHidden();
    await catalogue.getByLabel('Tìm tên bài luyện', { exact: true }).fill(title);
    await catalogue.getByRole('button', { name: 'Tìm bài luyện', exact: true }).click();
    await expect(row.getByText('Đã ngừng sử dụng', { exact: true })).toBeVisible();
    expect(reads.every((r) => r.status === 200 && r.limit === '20')).toBe(true);
    expect(reads.length).toBeLessThanOrEqual(16);
    expect(failures).toEqual([]);
    expect(runtime).toEqual([]);
    await page.setViewportSize({ width: 390, height: 844 });
    await row.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await page.screenshot({ path: info.outputPath('catalogue-390.png') });
    await info.attach('catalogue-requests', {
      body: JSON.stringify({ reads, failures, runtime }),
      contentType: 'application/json',
    });
    console.info(
      JSON.stringify({
        operation: 'catalogue_live_acceptance',
        total_api: totalApi,
        content_list_reads: reads.length,
        content_list_statuses: reads.map((r) => r.status),
        automatic_content_reads_on_open_and_three_reloads: 0,
        failures,
        runtime,
      }),
    );
  });
});
