import { expect, test } from '@playwright/test';
import { ids, lesson, operationsApi, pageOf } from './helpers/operations-api';

function profile(version = 1, contact = '0900000000') {
  return {
    user_id: ids.student,
    display_name: 'Minh Anh',
    contact,
    target_description: 'Giao tiếp công việc',
    timezone: 'Asia/Ho_Chi_Minh',
    version,
  };
}
test('HTTP fixture: route, native reload and logout protect a profile draft; saving clears the warning', async ({
  page,
}) => {
  let version = 1,
    contact = '0900000000';
  const api = await operationsApi(page, 'student', (call) => {
    if (call.path === `/students/${ids.student}`) {
      if (call.method === 'PATCH') {
        version++;
        contact = String(call.body['contact']);
      }
      return { body: profile(version, contact) };
    }
    if (call.path === '/lessons') return { body: pageOf([]) };
    return undefined;
  });
  await page.goto('/profile');
  const input = page.getByLabel('Thông tin liên hệ', { exact: true });
  await input.fill('0912345678');
  const nav = page.getByRole('navigation', { name: 'Điều hướng chính' });
  await nav.getByRole('link', { name: 'Lịch học', exact: true }).click();
  const warning = page.getByRole('dialog', { name: 'Bạn có nội dung chưa lưu', exact: true });
  await expect(warning).toBeVisible();
  await warning.getByRole('button', { name: 'Ở lại', exact: true }).click();
  await expect(input).toHaveValue('0912345678');
  const native = page.waitForEvent('dialog');
  // A dismissed beforeunload has no navigation commit; Chromium may time out this navigation wait.
  const reload = page.reload({ waitUntil: 'commit', timeout: 2000 }).catch((error: unknown) => {
    expect(
      error instanceof Error && /Timeout|ERR_ABORTED|aborted|interrupted/i.test(error.message),
    ).toBe(true);
  });
  const prompt = await native;
  expect(prompt.type()).toBe('beforeunload');
  await prompt.dismiss();
  await reload;
  await expect(input).toHaveValue('0912345678');
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await warning.getByRole('button', { name: 'Ở lại', exact: true }).click();
  expect(api.calls.filter((call) => call.method === 'DELETE')).toHaveLength(0);
  await page.getByRole('button', { name: 'Lưu hồ sơ', exact: true }).click();
  await expect.poll(() => version).toBe(2);
  await nav.getByRole('link', { name: 'Lịch học', exact: true }).click();
  await expect(page).toHaveURL(/\/schedule$/);
  await expect(warning).toHaveCount(0);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: discarding notes closes the query-linked lesson once and Escape can keep the draft', async ({
  page,
}) => {
  const api = await operationsApi(page, 'teacher', (call) => {
    if (call.path === '/lessons') return { body: pageOf([lesson]) };
    if (call.path === `/lessons/${ids.lesson}`) return { body: lesson };
    if (call.path.endsWith('/notes'))
      return { body: { summary: 'Đã lưu', strengths: '', improvements: '', version: 1 } };
    return undefined;
  });
  await page.goto(`/schedule?lesson_id=${ids.lesson}`);
  const detail = page.getByRole('dialog', { name: 'Buổi học 1–1', exact: true });
  await detail.getByLabel('Điểm làm tốt', { exact: true }).fill('Nội dung chưa lưu');
  await page.keyboard.press('Escape');
  const warning = page.getByRole('dialog', { name: 'Bạn có nội dung chưa lưu', exact: true });
  await warning.getByRole('button', { name: 'Ở lại', exact: true }).click();
  await expect(detail.getByLabel('Điểm làm tốt', { exact: true })).toHaveValue('Nội dung chưa lưu');
  await page.keyboard.press('Escape');
  await warning.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
  await expect(page).toHaveURL(/\/schedule$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(api.calls.filter((call) => call.method !== 'GET')).toHaveLength(0);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: pending booking locks controls until response and a session-expired write leaves no ghost draft', async ({
  page,
}) => {
  const api = await operationsApi(page, 'student', (call) => {
    if (call.path === '/lessons') return { body: pageOf([]) };
    if (call.path === '/lesson-slots')
      return {
        body: [
          {
            availability_id: ids.availability,
            teacher_id: ids.teacher,
            starts_at: lesson.starts_at,
            ends_at: lesson.ends_at,
          },
        ],
      };
    if (call.path === `/students/${ids.student}`) return { body: profile() };
    return undefined;
  });
  let release: (() => void) | undefined;
  await page.route('**/api/v1/lessons', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.fallback();
      return;
    }
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    await route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'UNAUTHENTICATED' }),
    });
  });
  await page.goto('/schedule');
  await page.getByRole('button', { name: 'Chọn lịch học', exact: true }).click();
  const booking = page.getByRole('dialog', { name: 'Chọn lịch học', exact: true });
  await booking
    .getByRole('combobox', { name: 'Khóa học', exact: true })
    .selectOption(ids.enrollment);
  await booking.getByRole('radio', { name: '19:00–20:00', exact: true }).check();
  await booking.getByRole('button', { name: 'Xác nhận lịch', exact: true }).click();
  await expect(booking.getByLabel('Ngày học', { exact: true })).toBeDisabled();
  await expect(booking.getByRole('combobox', { name: 'Khóa học', exact: true })).toBeDisabled();
  await expect.poll(() => Boolean(release)).toBe(true);
  release?.();
  await expect(page.getByRole('heading', { name: 'Đăng nhập', exact: true })).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill('student@example.test');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('Temporary-Test123');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Điều hướng chính' })
    .getByRole('link', { name: 'Hồ sơ', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Hồ sơ', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: explicit refresh asks before replacing a changed note version', async ({
  page,
}) => {
  let changed = false;
  const api = await operationsApi(page, 'teacher', (call) => {
    if (call.path === '/lessons') return { body: pageOf([lesson]) };
    if (call.path === `/lessons/${ids.lesson}`) return { body: lesson };
    if (call.path.endsWith('/notes'))
      return {
        body: {
          summary: 'Nhận xét',
          strengths: changed ? 'Nội dung từ phiên khác' : 'Nội dung gốc',
          improvements: '',
          version: changed ? 2 : 1,
        },
      };
    return undefined;
  });
  await page.goto(`/schedule?lesson_id=${ids.lesson}`);
  const detail = page.getByRole('dialog', { name: 'Buổi học 1–1', exact: true });
  await detail.getByLabel('Điểm làm tốt', { exact: true }).fill('Bản nháp đang viết');
  changed = true;
  await detail.getByRole('button', { name: 'Tải lại buổi học', exact: true }).click();
  const warning = page.getByRole('dialog', { name: 'Bạn có nội dung chưa lưu', exact: true });
  await warning.getByRole('button', { name: 'Ở lại', exact: true }).click();
  await expect(detail.getByLabel('Điểm làm tốt', { exact: true })).toHaveValue(
    'Bản nháp đang viết',
  );
  await detail.getByRole('button', { name: 'Tải lại buổi học', exact: true }).click();
  await warning.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
  await expect(detail.getByLabel('Điểm làm tốt', { exact: true })).toHaveValue(
    'Nội dung từ phiên khác',
  );
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: a temporary read error keeps the draft visible and guarded', async ({
  page,
}) => {
  let unavailable = false;
  const api = await operationsApi(page, 'teacher', (call) => {
    if (call.path === '/lessons') return { body: pageOf([lesson]) };
    if (call.path === `/lessons/${ids.lesson}`) return { body: lesson };
    if (call.path.endsWith('/notes'))
      return unavailable
        ? { status: 503, body: { code: 'TEMPORARILY_UNAVAILABLE' } }
        : { body: { summary: 'Nhận xét', strengths: '', improvements: '', version: 1 } };
    return undefined;
  });
  await page.goto(`/schedule?lesson_id=${ids.lesson}`);
  const detail = page.getByRole('dialog', { name: 'Buổi học 1–1', exact: true });
  await detail.getByLabel('Điểm làm tốt', { exact: true }).fill('Bản nháp còn nguyên');
  unavailable = true;
  await detail.getByRole('button', { name: 'Tải lại buổi học', exact: true }).click();
  const warning = page.getByRole('dialog', { name: 'Bạn có nội dung chưa lưu', exact: true });
  await warning.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
  await expect(detail.getByRole('alert')).toBeVisible();
  await expect(detail.getByLabel('Điểm làm tốt', { exact: true })).toHaveValue(
    'Bản nháp còn nguyên',
  );
  await detail.getByRole('button', { name: 'Đóng', exact: true }).click();
  await expect(warning).toBeVisible();
  await warning.getByRole('button', { name: 'Ở lại', exact: true }).click();
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: in-page navigation keeps Router Back protection for an unsaved draft', async ({
  page,
}) => {
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (
      /blocker on a POP navigation|not created by.*router|Invalid blocker state transition/i.test(
        message.text(),
      )
    )
      warnings.push(message.text());
  });
  page.on('pageerror', (error) => warnings.push(error.message));
  await operationsApi(page, 'student', (call) => {
    if (call.path === '/lessons') return { body: pageOf([]) };
    if (call.path === `/students/${ids.student}`) return { body: profile() };
    return undefined;
  });
  await page.goto('/schedule');
  const nav = page.getByRole('navigation', { name: 'Điều hướng chính' });
  await nav.getByRole('link', { name: 'Hồ sơ', exact: true }).click();
  const input = page.getByLabel('Thông tin liên hệ', { exact: true });
  await input.fill('Nháp sau khi mở liên kết trong trang');
  await page.getByRole('link', { name: 'Đến nội dung chính', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/profile#live-main$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(input).toHaveValue('Nháp sau khi mở liên kết trong trang');
  await page.goBack();
  const warning = page.getByRole('dialog', { name: 'Bạn có nội dung chưa lưu', exact: true });
  await warning.getByRole('button', { name: 'Ở lại', exact: true }).click();
  await expect(input).toHaveValue('Nháp sau khi mở liên kết trong trang');
  await nav.getByRole('link', { name: 'Lịch học', exact: true }).click();
  await warning.getByRole('button', { name: 'Rời trang', exact: true }).click();
  await expect(page).toHaveURL(/\/schedule$/);
  expect(warnings).toEqual([]);
});
