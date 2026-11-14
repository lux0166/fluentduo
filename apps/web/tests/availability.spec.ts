import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { learningFixture, required, signIn, write } from './learning-fixture';
import { dateKey, fullDay, shiftDay, weekStart } from '../src/dates';
import type { Availability } from '../src/availability-data';
let fixture: Awaited<ReturnType<typeof learningFixture>>;
test.beforeEach(async ({ browser, baseURL }) => {
  fixture = await learningFixture(browser, baseURL);
});
const day = () => shiftDay(dateKey(), 1);
const starts = () => day() + 'T19:00';
const ends = () => day() + 'T21:00';

test('teacher creates, reloads, edits and deletes the same original availability', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  await page.goto('/teacher/gio-ranh');
  await expect(page.getByRole('heading', { name: 'Giờ rảnh', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Thêm giờ rảnh', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Thêm giờ rảnh', exact: true });
  await form.getByLabel('Bắt đầu', { exact: true }).fill(starts());
  await form.getByLabel('Kết thúc', { exact: true }).fill(day() + 'T19:45');
  await form.getByRole('button', { name: 'Lưu giờ rảnh', exact: true }).click();
  await expect(
    form.getByText('Khoảng giờ rảnh phải dài ít nhất 60 phút.', { exact: true }),
  ).toBeVisible();
  await form.getByLabel('Kết thúc', { exact: true }).fill(ends());
  await form.getByRole('button', { name: 'Lưu giờ rảnh', exact: true }).click();
  await expect(form).not.toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Đã thêm giờ rảnh.' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Sửa giờ rảnh', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Sửa giờ rảnh', exact: true });
  await expect(edit.getByLabel('Bắt đầu', { exact: true })).toHaveValue(starts());
  await edit.getByLabel('Kết thúc', { exact: true }).fill(day() + 'T22:00');
  await edit.getByRole('button', { name: 'Lưu giờ rảnh', exact: true }).click();
  await expect(edit).not.toBeVisible();
  await page.getByRole('button', { name: 'Xóa giờ rảnh', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Xóa giờ rảnh', exact: true })
    .getByRole('button', { name: 'Xóa giờ rảnh', exact: true })
    .click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã xóa giờ rảnh.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Thêm giờ rảnh', exact: true })).toBeFocused();
  await expect(page.getByRole('article')).toHaveCount(0);
});

async function createWindow(
  page: Page,
  teacherId = fixture.teacher.id,
  start = starts(),
  end = ends(),
) {
  const response = await write(page, '/teacher-availabilities', {
    teacher_id: teacherId,
    starts_at: new Date(start + '+07:00').toISOString(),
    ends_at: new Date(end + '+07:00').toISOString(),
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as Availability;
}
async function fund(page: Page, enrollmentId = fixture.enrollmentId) {
  const response = await write(page, '/payment-records', {
    enrollment_id: enrollmentId,
    amount_vnd: 300000,
    credit_units: 3,
    method: 'cash',
    reference: crypto.randomUUID(),
  });
  expect(response.status()).toBe(201);
  const payment = (await response.json()) as { id: string; version: number };
  expect(
    (
      await write(page, '/payment-records/' + payment.id + '/confirmations', {
        version: payment.version,
        reason: 'Đã nhận học phí.',
      })
    ).status(),
  ).toBe(200);
}
async function chooseDay(page: Page) {
  if (weekStart(day()) !== weekStart())
    await page.getByRole('button', { name: 'Tuần sau', exact: true }).click();
  await page.getByRole('button', { name: fullDay(day()), exact: true }).click();
}
const bookingPath = () => '/student/lich-hoc?ho-so=' + fixture.enrollmentId + '&dat=1';

test('two learners cannot reserve the same hour and the losing learner keeps all credits', async ({
  page,
  browser,
}) => {
  const adminContext = await browser.newContext({ baseURL: required('APP_ORIGIN') }),
    otherContext = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const admin = await adminContext.newPage(),
      other = await otherContext.newPage();
    await signIn(admin, fixture.admin);
    await fund(admin);
    await createWindow(admin, fixture.outsider.id, starts(), day() + 'T20:00');
    const enrollments = (await (
      await admin.request.get('/api/v1/enrollments?limit=100')
    ).json()) as { items: { id: string; course_id: string }[] };
    const original = enrollments.items.find((row) => row.id === fixture.enrollmentId);
    if (!original) throw new Error('Missing original enrollment');
    const response = await write(admin, '/enrollments', {
      student_id: fixture.stranger.id,
      mentor_id: fixture.teacher.id,
      course_id: original.course_id,
    });
    expect(response.status()).toBe(201);
    const second = (await response.json()) as { id: string };
    await fund(admin, second.id);
    await signIn(page, fixture.student);
    await signIn(other, fixture.stranger);
    for (const [target, id] of [
      [page, fixture.enrollmentId],
      [other, second.id],
    ] as const) {
      await target.goto(
        '/student/lich-hoc?ho-so=' + id + '&dat=1&giao-vien=' + fixture.outsider.id,
      );
      await chooseDay(target);
      await target.getByRole('button', { name: '19:00', exact: true }).click();
    }
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Xác nhận đặt buổi', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await other
      .getByRole('dialog')
      .getByRole('button', { name: 'Xác nhận đặt buổi', exact: true })
      .click();
    await expect(other.getByRole('dialog')).toHaveCount(0);
    await expect(other.getByRole('alert')).toContainText(
      'Khung giờ này không còn trống. Hãy chọn giờ khác.',
    );
    const credits = (await (
      await other.request.get('/api/v1/enrollments/' + second.id + '/credit-ledger?limit=1')
    ).json()) as { totals: { available: number; reserved: number } };
    expect(credits.totals.available).toBe(3);
    expect(credits.totals.reserved).toBe(0);
  } finally {
    await adminContext.close();
    await otherContext.close();
  }
});

test('read failures recover, wrong roles cannot open hours, and expired sessions leave the page', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.teacher);
  await page.route('**/api/v1/teacher-availabilities?*', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/problem+json',
      body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }),
    }),
  );
  await page.goto('/teacher/gio-ranh');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.unroute('**/api/v1/teacher-availabilities?*');
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(
    page.getByText('Chưa có khung giờ rảnh trong tuần này.', { exact: true }),
  ).toBeVisible();
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await context.newPage();
    await signIn(learner, fixture.student);
    await learner.goto('/teacher/gio-ranh');
    await expect(
      learner.getByRole('heading', { name: 'Không mở được trang', exact: true }),
    ).toBeVisible();
    expect(
      (
        await learner.request.get(
          '/api/v1/teacher-availabilities?from=' +
            encodeURIComponent(day() + 'T00:00:00+07:00') +
            '&to=' +
            encodeURIComponent(shiftDay(day(), 1) + 'T00:00:00+07:00'),
        )
      ).status(),
    ).toBe(403);
  } finally {
    await context.close();
  }
  await page.context().clearCookies();
  await page.reload();
  await expect(page).toHaveURL(/\/dang-nhap$/);
});

test('hours, booking and the date form remain usable at all five widths with reduced motion', async ({
  page,
  browser,
}) => {
  const adminContext = await browser.newContext({ baseURL: required('APP_ORIGIN') }),
    learnerContext = await browser.newContext({
      baseURL: required('APP_ORIGIN'),
      reducedMotion: 'reduce',
    });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const output = resolve(import.meta.dirname, '../../../docs/design/phase4-qa');
  await mkdir(output, { recursive: true });
  try {
    const admin = await adminContext.newPage(),
      learner = await learnerContext.newPage();
    await signIn(admin, fixture.admin);
    await fund(admin);
    await createWindow(admin);
    await signIn(page, fixture.teacher);
    await signIn(learner, fixture.student);
    for (const width of [1440, 1024, 768, 390, 320]) {
      const height = width <= 390 ? 844 : 1024;
      for (const target of [page, learner]) await target.setViewportSize({ width, height });
      await page.goto('/teacher/gio-ranh?tuan=' + weekStart(day()));
      await expect(page.getByRole('article')).toHaveCount(1);
      await learner.goto(bookingPath());
      await chooseDay(learner);
      await expect(learner.getByRole('button', { name: '19:00', exact: true })).toBeVisible();
      for (const target of [page, learner]) {
        expect(
          await target.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          ),
        ).toBe(true);
        for (const link of await target
          .getByRole('navigation', { name: 'Điều hướng chính', exact: true })
          .getByRole('link')
          .all()) {
          const box = await link.boundingBox();
          if (!box) throw new Error('Missing navigation bounds');
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
          expect(box.height).toBeGreaterThanOrEqual(44);
        }
      }
      await page.screenshot({
        path: resolve(output, `teacher-hours-${width}.png`),
        fullPage: true,
      });
      await learner.screenshot({
        path: resolve(output, `student-booking-${width}.png`),
        fullPage: true,
      });
      await page.getByRole('button', { name: 'Sửa giờ rảnh', exact: true }).click();
      const form = page.getByRole('dialog', { name: 'Sửa giờ rảnh', exact: true });
      await expect(form.getByLabel('Bắt đầu', { exact: true })).toBeFocused();
      expect(await form.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      await page.screenshot({ path: resolve(output, `hours-form-${width}.png`) });
      await page.keyboard.press('Escape');
      await expect(form).not.toBeVisible();
      await expect(page.getByRole('button', { name: 'Sửa giờ rảnh', exact: true })).toBeFocused();
    }
    await learner.getByLabel('Giáo viên cho buổi học', { exact: true }).focus();
    await learner.keyboard.press('Tab');
    await expect(
      learner.getByRole('button', {
        name: weekStart(day()) === weekStart() ? 'Tuần sau' : 'Tuần trước',
        exact: true,
      }),
    ).toBeFocused();
    expect(
      await page
        .getByRole('button', { name: 'Thêm giờ rảnh', exact: true })
        .evaluate((node) => getComputedStyle(node).transitionDuration),
    ).toBe('0s');
  } finally {
    await adminContext.close();
    await learnerContext.close();
  }
});

test('validation, overlap and server errors stay beside the time fields', async ({ page }) => {
  await signIn(page, fixture.teacher);
  await createWindow(page);
  await page.goto('/teacher/gio-ranh');
  await page.getByRole('button', { name: 'Thêm giờ rảnh', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Thêm giờ rảnh', exact: true });
  await form.getByLabel('Bắt đầu', { exact: true }).fill(starts());
  await form.getByLabel('Kết thúc', { exact: true }).fill(day() + 'T18:00');
  await form.getByRole('button', { name: 'Lưu giờ rảnh', exact: true }).click();
  await expect(form.getByLabel('Kết thúc', { exact: true })).toBeFocused();
  await expect(form.getByText('Giờ kết thúc phải sau giờ bắt đầu.', { exact: true })).toBeVisible();
  await form.getByLabel('Kết thúc', { exact: true }).fill(ends());
  await form.getByRole('button', { name: 'Lưu giờ rảnh', exact: true }).click();
  await expect(
    form.getByText('Khoảng thời gian này trùng với giờ rảnh đã có. Hãy chọn thời gian khác.', {
      exact: true,
    }),
  ).toBeVisible();
  await page.route('**/api/v1/teacher-availabilities', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const body = route.request().postDataJSON() as { ends_at: string };
    body.ends_at = 'invalid';
    await route.continue({ postData: JSON.stringify(body) });
  });
  await form.getByRole('button', { name: 'Lưu giờ rảnh', exact: true }).click();
  await expect(form.getByText('Chọn ngày và giờ kết thúc hợp lệ.', { exact: true })).toBeVisible();
  await expect(form.getByLabel('Bắt đầu', { exact: true })).toHaveValue(starts());
  await page.unroute('**/api/v1/teacher-availabilities');
});

test('edit conflict reads by ID after another session moves the interval to another week', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  const row = await createWindow(page);
  await page.goto('/teacher/gio-ranh?tuan=' + weekStart(day()));
  await page.getByRole('button', { name: 'Sửa giờ rảnh', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Sửa giờ rảnh', exact: true });
  await form.getByLabel('Kết thúc', { exact: true }).fill(day() + 'T22:00');
  const moved = shiftDay(day(), 7);
  expect(
    (
      await write(
        page,
        '/teacher-availabilities/' + row.id,
        { starts_at: moved + 'T19:00:00+07:00', ends_at: moved + 'T21:00:00+07:00', version: 1 },
        'PATCH',
      )
    ).status(),
  ).toBe(200);
  await form.getByRole('button', { name: 'Lưu giờ rảnh', exact: true }).click();
  await expect(form.getByRole('alert').filter({ hasText: 'Khung giờ đã thay đổi.' })).toBeVisible();
  await expect(form.getByLabel('Kết thúc', { exact: true })).toHaveValue(day() + 'T22:00');
  await expect(form.getByText(fullDay(moved), { exact: false })).toBeVisible();
  await expect(form.getByRole('button', { name: 'Lưu giờ rảnh', exact: true })).toBeDisabled();
  await form.getByRole('button', { name: 'Dùng thời gian đang nhập', exact: true }).click();
  await form.getByRole('button', { name: 'Lưu giờ rảnh', exact: true }).click();
  await expect(form).not.toBeVisible();
  const saved = (await (
    await page.request.get('/api/v1/teacher-availabilities/' + row.id)
  ).json()) as Availability;
  expect(saved.version).toBe(3);
  expect(Date.parse(saved.ends_at)).toBe(Date.parse(day() + 'T22:00:00+07:00'));
  await page.reload();
  await expect(page.getByRole('article')).toHaveCount(1);
});

test('lost creation reconciles once; an unsent creation keeps input without replaying POST', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  await page.goto('/teacher/gio-ranh');
  await page.getByRole('button', { name: 'Thêm giờ rảnh', exact: true }).click();
  let posts = 0;
  await page.route('**/api/v1/teacher-availabilities', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    posts++;
    if (posts === 1) expect((await route.fetch()).status()).toBe(201);
    await route.abort('failed');
  });
  const form = page.getByRole('dialog', { name: 'Thêm giờ rảnh', exact: true });
  await form.getByLabel('Bắt đầu', { exact: true }).fill(starts());
  await form.getByLabel('Kết thúc', { exact: true }).fill(ends());
  await form.getByRole('button', { name: 'Lưu giờ rảnh', exact: true }).click();
  await form.getByRole('button', { name: 'Mở danh sách giờ rảnh', exact: true }).click();
  expect(posts).toBe(1);
  await expect(page.getByRole('article')).toHaveCount(1);
  await page.getByRole('button', { name: 'Thêm giờ rảnh', exact: true }).click();
  await form.getByLabel('Bắt đầu', { exact: true }).fill(day() + 'T22:00');
  await form.getByLabel('Kết thúc', { exact: true }).fill(day() + 'T23:00');
  await form.getByRole('button', { name: 'Lưu giờ rảnh', exact: true }).click();
  await form.getByRole('button', { name: 'Kiểm tra kết quả', exact: true }).click();
  await expect(form.getByLabel('Bắt đầu', { exact: true })).toHaveValue(day() + 'T22:00');
  await expect(form.getByRole('button', { name: 'Lưu giờ rảnh', exact: true })).toBeDisabled();
  expect(posts).toBe(2);
});

test('lost edit response reconciles by ID without replaying PATCH or claiming a confirmed save', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  const row = await createWindow(page);
  await page.goto('/teacher/gio-ranh?tuan=' + weekStart(day()));
  let patches = 0;
  await page.route('**/api/v1/teacher-availabilities/' + row.id, async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    patches++;
    expect((await route.fetch()).status()).toBe(200);
    await route.abort('failed');
  });
  await page.getByRole('button', { name: 'Sửa giờ rảnh', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Sửa giờ rảnh', exact: true });
  await form.getByLabel('Kết thúc', { exact: true }).fill(day() + 'T22:00');
  await form.getByRole('button', { name: 'Lưu giờ rảnh', exact: true }).click();
  await expect(form.getByRole('button', { name: 'Lưu giờ rảnh', exact: true })).toBeDisabled();
  await expect(form.getByLabel('Kết thúc', { exact: true })).toHaveValue(day() + 'T22:00');
  await form.getByRole('button', { name: 'Mở danh sách giờ rảnh', exact: true }).click();
  await expect(page.getByText('Đã cập nhật giờ rảnh.', { exact: true })).toHaveCount(0);
  expect(patches).toBe(1);
  const saved = (await (
    await page.request.get('/api/v1/teacher-availabilities/' + row.id)
  ).json()) as Availability;
  expect(saved.version).toBe(2);
  expect(Date.parse(saved.ends_at)).toBe(Date.parse(day() + 'T22:00:00+07:00'));
  await page.reload();
  await expect(page.getByRole('article')).toContainText('22:00');
});

test('lost deletion offers reads without claiming success or replaying DELETE', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  const row = await createWindow(page);
  await page.goto('/teacher/gio-ranh?tuan=' + weekStart(day()));
  let deletes = 0;
  await page.route('**/api/v1/teacher-availabilities/*', async (route) => {
    if (route.request().method() !== 'DELETE') return route.continue();
    deletes++;
    expect((await route.fetch()).status()).toBe(204);
    await route.abort('failed');
  });
  await page.getByRole('button', { name: 'Xóa giờ rảnh', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Xóa giờ rảnh', exact: true });
  await dialog.getByRole('button', { name: 'Xóa giờ rảnh', exact: true }).click();
  await expect(dialog.getByText('Chưa xác nhận được kết quả xóa.', { exact: false })).toBeVisible();
  await dialog.getByRole('button', { name: 'Tải lại danh sách', exact: true }).click();
  await expect(page.getByRole('article')).toHaveCount(0);
  expect(deletes).toBe(1);
  expect((await page.request.get('/api/v1/teacher-availabilities/' + row.id)).status()).toBe(404);
  await expect(page.getByText('Đã xóa giờ rảnh.', { exact: true })).toHaveCount(0);
});

test('a learner books a non-mentor once and the booked interval remains protected', async ({
  page,
  browser,
}) => {
  const adminContext = await browser.newContext({ baseURL: required('APP_ORIGIN') }),
    learnerContext = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const admin = await adminContext.newPage(),
      learner = await learnerContext.newPage();
    await signIn(admin, fixture.admin);
    await fund(admin);
    await signIn(page, fixture.outsider);
    await page.goto('/teacher/gio-ranh');
    await page.getByRole('button', { name: 'Thêm giờ rảnh', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Thêm giờ rảnh', exact: true });
    await form.getByLabel('Bắt đầu', { exact: true }).fill(starts());
    await form.getByLabel('Kết thúc', { exact: true }).fill(ends());
    await form.getByRole('button', { name: 'Lưu giờ rảnh', exact: true }).click();
    await expect(form).not.toBeVisible();
    await signIn(learner, fixture.student);
    await learner.goto(bookingPath());
    await learner
      .getByLabel('Giáo viên cho buổi học', { exact: true })
      .selectOption(fixture.outsider.id);
    await chooseDay(learner);
    await learner.getByRole('button', { name: '19:00', exact: true }).click();
    const booking = learner.getByRole('dialog', { name: 'Xác nhận đặt buổi', exact: true });
    await expect(booking.getByText('Giáo viên: Phạm Nam', { exact: true })).toBeVisible();
    const keys: string[] = [];
    await learner.route('**/api/v1/lessons', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      keys.push((await route.request().allHeaders())['idempotency-key'] ?? '');
      if (keys.length > 1) return route.continue();
      expect((await route.fetch()).status()).toBe(201);
      await route.abort('failed');
    });
    await booking.getByRole('button', { name: 'Xác nhận đặt buổi', exact: true }).click();
    await expect(booking.getByRole('alert')).toBeVisible();
    await booking.getByRole('button', { name: 'Xác nhận đặt buổi', exact: true }).click();
    await expect(booking).not.toBeVisible();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).toBe(keys[1]);
    const query =
      '?from=' +
      encodeURIComponent(day() + 'T00:00:00+07:00') +
      '&to=' +
      encodeURIComponent(shiftDay(day(), 1) + 'T00:00:00+07:00');
    const lessons = (await (await admin.request.get('/api/v1/lessons' + query)).json()) as {
      items: { teacher_id: string; enrollment_id: string }[];
    };
    const booked = lessons.items.filter((row) => row.enrollment_id === fixture.enrollmentId);
    expect(booked).toHaveLength(1);
    expect(booked[0]?.teacher_id).toBe(fixture.outsider.id);
    await learner.reload();
    await expect(learner.getByLabel('Giáo viên cho buổi học', { exact: true })).toHaveValue(
      fixture.outsider.id,
    );
    await page.reload();
    await expect(page.getByRole('article')).toHaveCount(1);
    await page.getByRole('button', { name: 'Xóa giờ rảnh', exact: true }).click();
    const deletion = page.getByRole('dialog', { name: 'Xóa giờ rảnh', exact: true });
    await deletion.getByRole('button', { name: 'Xóa giờ rảnh', exact: true }).click();
    await expect(deletion.getByRole('alert')).toContainText('đã có buổi học');
    await deletion.getByRole('button', { name: 'Giữ khung giờ', exact: true }).click();
    await page.getByRole('button', { name: 'Sửa giờ rảnh', exact: true }).click();
    const edit = page.getByRole('dialog', { name: 'Sửa giờ rảnh', exact: true });
    await expect(
      page.getByText('Khung giờ này đã có buổi học nên không thể xóa. Hãy kiểm tra lịch dạy.', {
        exact: true,
      }),
    ).toHaveCount(0);
    await edit.getByLabel('Bắt đầu', { exact: true }).fill(day() + 'T20:00');
    await edit.getByRole('button', { name: 'Lưu giờ rảnh', exact: true }).click();
    await expect(
      edit.getByText('Thời gian mới phải bao trọn các buổi học đã có trong khung giờ này.', {
        exact: true,
      }),
    ).toBeVisible();
    await edit.getByRole('button', { name: 'Về giờ rảnh', exact: true }).click();
    await page.goto('/teacher');
    if (weekStart(day()) !== weekStart())
      await page.getByRole('button', { name: 'Tuần sau', exact: true }).click();
    await expect(page.getByText('Nguyễn Hà', { exact: true })).toBeVisible();
  } finally {
    await adminContext.close();
    await learnerContext.close();
  }
});

test('switching teachers discards the previous slot and preserves the chosen teacher on reload', async ({
  page,
  browser,
}) => {
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const admin = await context.newPage();
    await signIn(admin, fixture.admin);
    await fund(admin);
    const mentorWindow = await createWindow(admin);
    const otherWindow = await createWindow(admin, fixture.outsider.id);
    await signIn(page, fixture.student);
    await page.goto(bookingPath());
    await chooseDay(page);
    await page.getByRole('button', { name: '19:00', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Chọn giờ khác', exact: true })
      .click();
    await page
      .getByLabel('Giáo viên cho buổi học', { exact: true })
      .selectOption(fixture.outsider.id);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.reload();
    await expect(page.getByLabel('Giáo viên cho buổi học', { exact: true })).toHaveValue(
      fixture.outsider.id,
    );
    await chooseDay(page);
    await page.getByRole('button', { name: '19:00', exact: true }).click();
    await expect(
      page.getByRole('dialog').getByText('Giáo viên: Phạm Nam', { exact: true }),
    ).toBeVisible();
    const response = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/v1/lessons') && response.request().method() === 'POST',
    );
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Xác nhận đặt buổi', exact: true })
      .click();
    const saved = await response;
    expect(saved.status()).toBe(201);
    const row = (await saved.json()) as { teacher_id: string; availability_id: string };
    expect(row.teacher_id).toBe(fixture.outsider.id);
    expect(row.availability_id).toBe(otherWindow.id);
    expect(row.availability_id).not.toBe(mentorWindow.id);
  } finally {
    await context.close();
  }
});

test('a teacher blocked after confirmation opens cannot be booked and the teacher list refreshes', async ({
  page,
  browser,
}) => {
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const admin = await context.newPage();
    await signIn(admin, fixture.admin);
    await fund(admin);
    await createWindow(admin, fixture.outsider.id);
    await signIn(page, fixture.student);
    await page.goto(bookingPath());
    await page
      .getByLabel('Giáo viên cho buổi học', { exact: true })
      .selectOption(fixture.outsider.id);
    await chooseDay(page);
    await page.getByRole('button', { name: '19:00', exact: true }).click();
    expect(
      (
        await write(
          admin,
          '/users/' + fixture.outsider.id,
          { version: 1, status: 'blocked' },
          'PATCH',
        )
      ).status(),
    ).toBe(200);
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Xác nhận đặt buổi', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('Giáo viên này hiện không nhận đặt lịch.');
    await expect(
      page
        .getByLabel('Giáo viên cho buổi học', { exact: true })
        .locator('option[value="' + fixture.outsider.id + '"]:not(:disabled)'),
    ).toHaveCount(0);
    await expect(page.getByRole('button', { name: '19:00', exact: true })).toHaveCount(0);
    const balance = (await (
      await page.request.get(
        '/api/v1/enrollments/' + fixture.enrollmentId + '/credit-ledger?limit=1',
      )
    ).json()) as { totals: { available: number; reserved: number } };
    expect(balance.totals.available).toBe(3);
    expect(balance.totals.reserved).toBe(0);
  } finally {
    await context.close();
  }
});
