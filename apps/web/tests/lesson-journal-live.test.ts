import { expect, test } from '@playwright/test';
import type { Page, Response } from '@playwright/test';

const env = process.env,
  baseURL = env['LIVE_BASE_URL'];
function required(name: string) {
  const value = env[`LIVE_JOURNAL_${name}`];
  if (!value) throw new Error(`Missing isolated lesson journal fixture: ${name}`);
  return value;
}
function object(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Expected API object');
  return input as Record<string, unknown>;
}
function id(input: unknown) {
  const value = object(input)['id'];
  if (typeof value !== 'string') throw new Error('Expected resource ID');
  return value;
}
function mutation(page: Page, suffix: string, method = 'POST') {
  return page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith(suffix) && response.request().method() === method,
  );
}
function journalRefresh(page: Page, lessonId: string) {
  return page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith(`/lessons/${lessonId}/journal`) &&
      response.request().method() === 'GET' &&
      response.status() === 200,
  );
}
async function status(pending: Promise<Response>, expected: number) {
  const response = await pending;
  expect(response.status(), new URL(response.url()).pathname).toBe(expected);
  expect(response.request().headers()['idempotency-key']).toBeTruthy();
  expect(response.request().headers()['x-csrf-token']).toBeTruthy();
  return response;
}
async function login(page: Page, role: 'STUDENT' | 'TEACHER' | 'SUBSTITUTE' | 'ADMIN') {
  await page.goto('/learn');
  const logout = page.getByRole('button', { name: 'Đăng xuất', exact: true });
  const email = page.getByRole('textbox', { name: 'Email', exact: true });
  // A new document briefly has neither control while the cookie session is being read.
  await expect(logout.or(email)).toBeVisible();
  if (await logout.isVisible()) {
    const signedOut = mutation(page, '/auth/sessions/current', 'DELETE');
    await logout.click();
    expect((await signedOut).status()).toBe(204);
    await expect(email).toBeVisible();
  }
  await email.fill(required(`${role}_EMAIL`));
  const password = env['LIVE_PASSWORD'];
  if (!password) throw new Error('Missing isolated fixture password');
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  const signedIn = mutation(page, '/auth/sessions');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  expect((await signedIn).status()).toBe(201);
  await expect(page.getByRole('button', { name: 'Đăng xuất', exact: true })).toBeVisible();
}
async function openJournal(page: Page, lessonId: string) {
  await page.goto(`/schedule?lesson_id=${lessonId}`);
  const read = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith(`/lessons/${lessonId}/journal`),
  );
  await page.getByRole('button', { name: 'Phiếu buổi học', exact: true }).click();
  const response = await read;
  expect(response.status()).toBe(200);
  return object(await response.json());
}

test.describe('lesson journal through real HTTPS API and PostgreSQL', () => {
  test.skip(
    !baseURL || !env['LIVE_JOURNAL_PREP_LESSON_ID'],
    'Requires isolated LIVE_JOURNAL_* fixtures.',
  );
  test.use({
    baseURL,
    ignoreHTTPSErrors: Boolean(baseURL && new URL(baseURL).hostname === 'localhost'),
  });
  test('student and teacher revise a future lesson sheet; notes and assigned follow-ups persist on a separate completed lesson; admin reads both', async ({
    page,
  }, info) => {
    test.setTimeout(150_000);
    const calls: { method: string; path: string; query: URLSearchParams; status: number }[] = [];
    page.on('response', (response) => {
      const url = new URL(response.url());
      if (url.pathname.startsWith('/api/v1/'))
        calls.push({
          method: response.request().method(),
          path: url.pathname,
          query: url.searchParams,
          status: response.status(),
        });
    });
    const future = required('PREP_LESSON_ID'),
      completed = required('COMPLETED_LESSON_ID');
    // Two real lesson fixtures avoid changing the runtime clock or faking a class completion before its end.
    await login(page, 'STUDENT');
    await page.goto(`/schedule?lesson_id=${future}`);
    await expect(page.getByRole('button', { name: 'Phiếu buổi học', exact: true })).toBeVisible();
    expect(calls.some((call) => call.path.endsWith('/journal'))).toBe(false);
    await page.getByRole('button', { name: 'Phiếu buổi học', exact: true }).click();
    await page
      .getByLabel('Điều cần hỗ trợ', { exact: true })
      .fill('Tôi chưa dùng thì quá khứ rõ khi kể dự án.');
    await page
      .getByLabel('Mong muốn sau buổi học', { exact: true })
      .fill('Kể lại vai trò của mình theo ba mốc.');
    let stored = mutation(page, `/lessons/${future}/preparation`, 'PUT');
    let refreshed = journalRefresh(page, future);
    await page.getByRole('button', { name: 'Lưu chuẩn bị', exact: true }).click();
    expect(object(await (await status(stored, 200)).json())['version']).toBe(1);
    expect(object(object(await (await refreshed).json())['preparation'])['version']).toBe(1);

    await login(page, 'TEACHER');
    await openJournal(page, future);
    await expect(
      page.getByText('Tôi chưa dùng thì quá khứ rõ khi kể dự án.', { exact: true }),
    ).toBeVisible();
    await page
      .getByLabel('Nội dung cần tập trung', { exact: true })
      .fill('Luyện kể dự án theo trình tự và động từ quá khứ.');
    await page.getByRole('button', { name: 'Chọn bài tập', exact: true }).click();
    const assignments = page.getByRole('group', { name: 'Bài tập', exact: true });
    await assignments.getByLabel('Tìm bài tập', { exact: true }).fill(required('SOURCE_LABEL'));
    await assignments.getByLabel('Tìm bài tập', { exact: true }).press('Enter');
    await assignments
      .getByLabel('Nguồn bài tập', { exact: true })
      .selectOption(`${required('ASSIGNMENT_ID')}:${required('ASSIGNMENT_VERSION')}`);
    stored = mutation(page, `/lessons/${future}/agenda`, 'PUT');
    refreshed = journalRefresh(page, future);
    await page.getByRole('button', { name: 'Lưu nội dung buổi học', exact: true }).click();
    const agendaResponse = await status(stored, 200);
    expect(object(agendaResponse.request().postDataJSON())['preparation_version']).toBe(1);
    expect(object(await agendaResponse.json())['sources']).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: required('ASSIGNMENT_ID'), label: required('SOURCE_LABEL') }),
      ]),
    );
    expect(object(object(await (await refreshed).json())['agenda'])['version']).toBe(1);

    await login(page, 'STUDENT');
    await openJournal(page, future);
    await page.getByLabel('Điều cần hỗ trợ', { exact: true }).fill('Tôi còn lẫn built và builded.');
    stored = mutation(page, `/lessons/${future}/preparation`, 'PUT');
    refreshed = journalRefresh(page, future);
    await page.getByRole('button', { name: 'Lưu chuẩn bị', exact: true }).click();
    expect(object(await (await status(stored, 200)).json())['version']).toBe(2);
    expect(object(object(await (await refreshed).json())['preparation'])['version']).toBe(2);

    await login(page, 'TEACHER');
    await openJournal(page, future);
    await expect(page.getByText('Chuẩn bị đã dùng · Bản 1', { exact: true })).toBeVisible();
    await expect(
      page.getByText('Tôi chưa dùng thì quá khứ rõ khi kể dự án.', { exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Tôi còn lẫn built và builded.', { exact: true })).toBeVisible();
    await page
      .getByLabel('Nội dung cần tập trung', { exact: true })
      .fill('Đối chiếu built và cách dùng thì quá khứ trong dự án.');
    stored = mutation(page, `/lessons/${future}/agenda`, 'PUT');
    refreshed = journalRefresh(page, future);
    await page.getByRole('button', { name: 'Lưu nội dung buổi học', exact: true }).click();
    const revised = await status(stored, 200);
    expect(object(revised.request().postDataJSON())['preparation_version']).toBe(2);
    expect(object(await revised.json())['version']).toBe(2);
    expect(object(object(await (await refreshed).json())['agenda'])['version']).toBe(2);
    await expect(page.getByText('Chuẩn bị đã dùng · Bản 1', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Lịch sử phiếu', exact: true }).click();
    await expect(page.getByText(/Bản 2 ·/)).toBeVisible();
    await page.screenshot({
      path: info.outputPath('teacher-agenda-and-preparation-history.png'),
      fullPage: true,
    });

    await login(page, 'SUBSTITUTE');
    await openJournal(page, required('SUBSTITUTE_LESSON_ID'));
    await expect(page.getByRole('button', { name: 'Chọn bài tập', exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Chọn tiêu chí mục tiêu|Chọn lỗi cần luyện/ }),
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'Chọn bài tập', exact: true }).click();
    await expect(page.getByLabel('Nguồn bài tập', { exact: true })).not.toContainText(
      required('SOURCE_LABEL'),
    );

    await login(page, 'TEACHER');
    const completedJournal = await openJournal(page, completed);
    await page
      .getByLabel('Tóm tắt', { exact: true })
      .fill('Đã luyện kể dự án; cần tiếp tục dùng động từ quá khứ.');
    const note = mutation(page, `/lessons/${completed}/notes`, 'PUT');
    const noteReload = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith(`/lessons/${completed}/notes`) &&
        response.request().method() === 'GET' &&
        response.status() === 200,
    );
    await page.getByRole('button', { name: 'Lưu nhận xét', exact: true }).click();
    const noteResponse = await note;
    expect(noteResponse.status()).toBe(200); // Existing notes endpoint retains its versioned contract.
    expect(object(await (await noteReload).json())['summary']).toBe(
      'Đã luyện kể dự án; cần tiếp tục dùng động từ quá khứ.',
    );
    const serverTime = completedJournal['server_time'];
    if (typeof serverTime !== 'string') throw new Error('Missing journal server time');
    const dueLocal = new Date(Date.parse(serverTime) + (48 + 7) * 3600000)
      .toISOString()
      .slice(0, 16);
    const actionIds: string[] = [];
    for (const owner of ['student', 'teacher']) {
      await page.getByRole('button', { name: 'Thêm việc tiếp theo', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Thêm việc tiếp theo', exact: true });
      await dialog.getByLabel('Người phụ trách', { exact: true }).selectOption(owner);
      await dialog
        .getByLabel('Việc cần làm', { exact: true })
        .fill(
          owner === 'student'
            ? 'Ghi âm lại phần kể dự án.'
            : 'Chuẩn bị phản hồi về cách dùng động từ.',
        );
      await dialog.getByLabel('Hạn thực hiện (giờ Việt Nam)', { exact: true }).fill(dueLocal);
      const created = mutation(page, `/lessons/${completed}/follow-up-actions`);
      await dialog.getByRole('button', { name: 'Thêm việc tiếp theo', exact: true }).click();
      actionIds.push(id(await (await status(created, 201)).json()));
      await expect(dialog).toBeHidden();
    }
    await page.getByRole('button', { name: 'Hoàn thành việc 2', exact: true }).click();
    let close = page.getByRole('dialog', { name: 'Hoàn thành việc', exact: true });
    await close
      .getByLabel('Kết quả thực hiện', { exact: true })
      .fill('Đã chuẩn bị phản hồi kèm ví dụ.');
    let closed = mutation(
      page,
      `/lessons/${completed}/follow-up-actions/${actionIds[1]}/completions`,
    );
    await close.getByRole('button', { name: 'Hoàn thành việc', exact: true }).click();
    await status(closed, 200);
    await expect(close).toBeHidden();

    await login(page, 'STUDENT');
    await openJournal(page, completed);
    await expect(
      page.getByText('Đã luyện kể dự án; cần tiếp tục dùng động từ quá khứ.', { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Thêm việc tiếp theo|Hủy việc/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Hoàn thành việc 1', exact: true }).click();
    close = page.getByRole('dialog', { name: 'Hoàn thành việc', exact: true });
    await close
      .getByLabel('Kết quả thực hiện', { exact: true })
      .fill('Đã ghi âm và nghe lại đoạn kể.');
    closed = mutation(page, `/lessons/${completed}/follow-up-actions/${actionIds[0]}/completions`);
    await close.getByRole('button', { name: 'Hoàn thành việc', exact: true }).click();
    await status(closed, 200);
    await expect(close).toBeHidden();
    await expect(
      page.getByText('Kết quả: Đã ghi âm và nghe lại đoạn kể.', { exact: true }),
    ).toBeVisible();

    await login(page, 'ADMIN');
    const final = await openJournal(page, completed);
    expect(final['follow_up_actions']).toEqual(
      expect.arrayContaining(
        actionIds.map((actionId) => expect.objectContaining({ id: actionId, status: 'completed' })),
      ),
    );
    await expect(
      page.getByRole('button', {
        name: /Lưu chuẩn bị|Lưu nội dung buổi học|Thêm việc tiếp theo|Hoàn thành việc [12]|Hủy việc [12]/,
      }),
    ).toHaveCount(0);
    await page.screenshot({
      path: info.outputPath('admin-read-only-recap-and-follow-ups.png'),
      fullPage: true,
    });
    const futureRead = await openJournal(page, future);
    expect(object(futureRead['preparation'])['version']).toBe(2);
    expect(object(futureRead['agenda'])['version']).toBe(2);
    await expect(page.getByLabel('Điều cần hỗ trợ', { exact: true })).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Lưu nội dung buổi học', exact: true }),
    ).toHaveCount(0);
    expect(calls.filter((call) => call.status === 429 || call.status >= 500)).toEqual([]);
    expect(calls.some((call) => call.path === '/api/v1/learning-content')).toBe(false);
    expect(
      calls.filter(
        (call) =>
          call.method !== 'GET' && /goal-confirm|criterion-confirm|\/assignments$/.test(call.path),
      ),
    ).toEqual([]);
    const bounded = calls.filter((call) => /agenda-sources|journal-revisions/.test(call.path));
    expect(
      bounded.every((call) => call.query.get('limit') === '20' && !call.query.has('cursor')),
    ).toBe(true);
    await info.attach('journal-request-counts', {
      body: JSON.stringify(
        {
          total: calls.length,
          journalReads: calls.filter((call) => call.path.endsWith('/journal')).length,
          sourceReads: calls.filter((call) => call.path.endsWith('/agenda-sources')).length,
          historyReads: calls.filter((call) => call.path.endsWith('/journal-revisions')).length,
          mutations: calls.filter((call) => call.method !== 'GET').length,
          workflowPhases: 2,
          lessonsOpened: 3,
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
