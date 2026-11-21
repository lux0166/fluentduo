import { mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { learningFixture, required, signIn, write } from './learning-fixture';
import type { Lesson } from '../src/api';
import { dateKey, weekStart } from '../src/dates';

let fixture: Awaited<ReturnType<typeof learningFixture>>;
let baseTime: number;
const starts = () => new Date(baseTime + 3 * 3_600_000).toISOString();
const ends = () => new Date(baseTime + 4 * 3_600_000).toISOString();
async function setClock(value: number) {
  const path = resolve(required('FLUENTDUO_QA_CLOCK'));
  if (
    dirname(path) !== resolve(import.meta.dirname, '../../../.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(path))
  )
    throw new Error('Dedicated QA clock required');
  await writeFile(path, new Date(value).toISOString());
}
test.beforeEach(async ({ browser, baseURL }) => {
  baseTime = Math.floor(Date.now() / 60_000) * 60_000;
  await setClock(baseTime);
  fixture = await learningFixture(browser, baseURL);
});
async function booked(browser: Browser, teacherId = fixture.outsider.id) {
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const admin = await context.newPage();
    await signIn(admin, fixture.admin);
    const payment = await write(admin, '/payment-records', {
      enrollment_id: fixture.enrollmentId,
      amount_vnd: 300000,
      credit_units: 3,
      method: 'cash',
      reference: crypto.randomUUID(),
    });
    expect(payment.status()).toBe(201);
    const saved = (await payment.json()) as { id: string; version: number };
    expect(
      (
        await write(admin, '/payment-records/' + saved.id + '/confirmations', {
          version: saved.version,
          reason: 'Đã nhận học phí.',
        })
      ).status(),
    ).toBe(200);
    const available = await write(admin, '/teacher-availabilities', {
      teacher_id: teacherId,
      starts_at: starts(),
      ends_at: ends(),
    });
    expect(available.status()).toBe(201);
    const availability = (await available.json()) as { id: string };
    const response = await write(admin, '/lessons', {
      enrollment_id: fixture.enrollmentId,
      availability_id: availability.id,
      starts_at: starts(),
    });
    expect(response.status()).toBe(201);
    return (await response.json()) as Lesson;
  } finally {
    await context.close();
  }
}
const teacherPath = (id: string) => '/teacher/buoi-hoc/' + id;
const studentPath = (id: string) => '/student/lich-hoc/' + id + '?ho-so=' + fixture.enrollmentId;

test('the actual teacher opens the lesson from the schedule and saves a meeting link visible to its learner', async ({
  page,
  browser,
}) => {
  const lesson = await booked(browser);
  await signIn(page, fixture.outsider);
  await page.goto(teacherPath(lesson.id));
  await expect(page.getByRole('heading', { name: 'Chi tiết buổi học', exact: true })).toBeVisible();
  await page.goto('/teacher');
  if (weekStart(dateKey(starts())) !== weekStart())
    await page.getByRole('button', { name: 'Tuần sau', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Xem buổi học', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Xem hồ sơ', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Xem buổi học', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('/teacher/buoi-hoc/' + lesson.id));
  await page.getByRole('button', { name: 'Thêm liên kết học', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Thêm liên kết học', exact: true });
  await form
    .getByLabel('Liên kết phòng học', { exact: true })
    .fill('https://meet.google.com/abc-defg-hij');
  await form.getByRole('button', { name: 'Lưu liên kết', exact: true }).click();
  await expect(form).not.toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu liên kết học.' })).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('link', { name: 'Mở liên kết buổi học', exact: true }),
  ).toHaveAttribute('href', 'https://meet.google.com/abc-defg-hij');
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await context.newPage();
    await signIn(learner, fixture.student);
    await learner.goto(studentPath(lesson.id));
    await expect(
      learner.getByRole('link', { name: 'Mở liên kết buổi học', exact: true }),
    ).toHaveAttribute('href', 'https://meet.google.com/abc-defg-hij');
  } finally {
    await context.close();
  }
});

test('completion retries with the same key, settles once, preserves strengths, and its learner reads the updated notes and credits', async ({
  page,
  browser,
}) => {
  const lesson = await booked(browser);
  await signIn(page, fixture.outsider);
  await page.goto(teacherPath(lesson.id));
  await page.getByRole('button', { name: 'Viết nhận xét', exact: true }).click();
  await page
    .getByLabel('Tổng kết buổi học', { exact: true })
    .fill('Đã luyện cách nêu ý kiến trong cuộc họp.');
  await page.getByLabel('Điểm làm tốt', { exact: true }).fill('Đưa được ví dụ cụ thể.');
  await page
    .getByLabel('Phần cần luyện thêm', { exact: true })
    .fill('Luyện cách hỏi lại khi chưa hiểu.');
  await page.getByRole('button', { name: 'Lưu nhận xét', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sửa nhận xét', exact: true })).toBeVisible();
  await setClock(Date.parse(ends()) + 1000);
  await page.clock.setFixedTime(new Date(Date.parse(ends()) + 1000));
  await page.reload();
  const keys: string[] = [],
    bodies: unknown[] = [];
  await page.route('**/api/v1/lessons/' + lesson.id + '/completions', async (route) => {
    keys.push(route.request().headers()['idempotency-key'] ?? '');
    bodies.push(route.request().postDataJSON());
    if (keys.length === 1) {
      expect((await route.fetch()).status()).toBe(200);
      return route.abort('failed');
    }
    return route.continue();
  });
  await page.getByRole('button', { name: 'Xác nhận kết thúc buổi học', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Xác nhận kết thúc buổi học', exact: true });
  await expect(dialog.getByLabel('Tổng kết buổi học', { exact: true })).toHaveValue(
    'Đã luyện cách nêu ý kiến trong cuộc họp.',
  );
  await dialog
    .getByLabel('Tổng kết buổi học', { exact: true })
    .fill('Trình bày được ý kiến và trả lời câu hỏi tiếp nối.');
  await dialog.getByRole('button', { name: 'Xác nhận buổi học', exact: true }).click();
  await expect(dialog.getByLabel('Tổng kết buổi học', { exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Thử lại xác nhận', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  expect(bodies[1]).toEqual(bodies[0]);
  await expect(page.getByText('Đã hoàn thành', { exact: true })).toBeVisible();
  await expect(page.getByText('Đưa được ví dụ cụ thể.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Sửa nhận xét', exact: true }).click();
  await page
    .getByLabel('Phần cần luyện thêm', { exact: true })
    .fill('Luyện nối ý bằng because và however.');
  await page.getByRole('button', { name: 'Lưu nhận xét', exact: true }).click();
  await page.reload();
  await expect(
    page.getByText('Luyện nối ý bằng because và however.', { exact: true }),
  ).toBeVisible();
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await context.newPage();
    await signIn(learner, fixture.student);
    await learner.goto(studentPath(lesson.id));
    await expect(
      learner.getByText('Trình bày được ý kiến và trả lời câu hỏi tiếp nối.', { exact: true }),
    ).toBeVisible();
    await expect(
      learner.getByText('Luyện nối ý bằng because và however.', { exact: true }),
    ).toBeVisible();
    await expect(learner.getByRole('button', { name: 'Sửa nhận xét', exact: true })).toHaveCount(0);
    const credits = await ledger(learner, lesson.enrollment_id);
    expect(credits.totals).toEqual({ available: 2, reserved: 0, consumed: 1 });
    expect(
      credits.items.filter((row) => row.kind === 'consume' && row.lesson_id === lesson.id),
    ).toHaveLength(1);
    await expect(
      learner.getByRole('region', { name: 'Số buổi học' }).locator('.balance-main dd'),
    ).toHaveText('2');
  } finally {
    await context.close();
  }
});
async function ledger(page: Page, enrollmentId: string) {
  const response = await page.request.get(
    '/api/v1/enrollments/' + enrollmentId + '/credit-ledger?limit=100',
  );
  expect(response.status()).toBe(200);
  return (await response.json()) as {
    totals: { available: number; reserved: number; consumed: number };
    items: { kind: string; lesson_id: string | null }[];
  };
}

test('meeting URL errors stay by the input and a stale version requires comparison before saving', async ({
  page,
  browser,
}) => {
  const lesson = await booked(browser);
  await signIn(page, fixture.outsider);
  await page.goto(teacherPath(lesson.id));
  await page.getByRole('button', { name: 'Thêm liên kết học', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Thêm liên kết học', exact: true }),
    input = form.getByLabel('Liên kết phòng học', { exact: true });
  await input.fill('http://meet.google.com/abc-defg-hij');
  await form.getByRole('button', { name: 'Lưu liên kết', exact: true }).click();
  await expect(input).toBeFocused();
  await expect(form.getByRole('alert')).toContainText('https://');
  await input.fill('https://meet.google.com.evil.invalid/abc');
  await form.getByRole('button', { name: 'Lưu liên kết', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('Liên kết chưa được chấp nhận');
  await input.fill('https://zoom.us/j/123456789');
  expect(
    (
      await write(
        page,
        '/lessons/' + lesson.id + '/meeting-link',
        { version: 1, meeting_url: 'https://meet.google.com/xyz-abcd-efg' },
        'PATCH',
      )
    ).status(),
  ).toBe(200);
  await form.getByRole('button', { name: 'Lưu liên kết', exact: true }).click();
  await expect(
    form.getByText('https://meet.google.com/xyz-abcd-efg', { exact: true }),
  ).toBeVisible();
  await expect(input).toHaveValue('https://zoom.us/j/123456789');
  await expect(form.getByRole('button', { name: 'Lưu liên kết', exact: true })).toBeDisabled();
  await form.getByRole('button', { name: 'Giữ liên kết đang nhập', exact: true }).click();
  await form.getByRole('button', { name: 'Lưu liên kết', exact: true }).click();
  await expect(form).not.toBeVisible();
  const saved = (await (await page.request.get('/api/v1/lessons/' + lesson.id)).json()) as Lesson;
  expect(saved.version).toBe(3);
  expect(saved.meeting_url).toBe('https://zoom.us/j/123456789');
});

test('a lost meeting update reconciles through reads and never replays PATCH', async ({
  page,
  browser,
}) => {
  const lesson = await booked(browser);
  await signIn(page, fixture.outsider);
  await page.goto(teacherPath(lesson.id));
  let patches = 0;
  await page.route('**/api/v1/lessons/' + lesson.id + '/meeting-link', async (route) => {
    patches++;
    expect((await route.fetch()).status()).toBe(200);
    await route.abort('failed');
  });
  await page.getByRole('button', { name: 'Thêm liên kết học', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Thêm liên kết học', exact: true });
  await form
    .getByLabel('Liên kết phòng học', { exact: true })
    .fill('https://meet.google.com/abc-defg-hij');
  await form.getByRole('button', { name: 'Lưu liên kết', exact: true }).click();
  await expect(form.getByRole('button', { name: 'Lưu liên kết', exact: true })).toBeDisabled();
  await form.getByRole('button', { name: 'Xem buổi học đã cập nhật', exact: true }).click();
  await expect(page.getByText('Đã lưu liên kết học.', { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Mở liên kết buổi học', exact: true }),
  ).toHaveAttribute('href', 'https://meet.google.com/abc-defg-hij');
  expect(patches).toBe(1);
});

test('notes keep local content across conflicts, use the latest version explicitly, and reconcile a lost PUT without replay', async ({
  page,
  browser,
}) => {
  const lesson = await booked(browser);
  await signIn(page, fixture.outsider);
  await page.goto(teacherPath(lesson.id));
  await page.getByRole('button', { name: 'Viết nhận xét', exact: true }).click();
  await page.getByRole('button', { name: 'Lưu nhận xét', exact: true }).click();
  const summary = page.getByLabel('Tổng kết buổi học', { exact: true });
  await expect(summary).toBeFocused();
  await summary.fill('Nội dung đang nhập cần được giữ.');
  await page.getByRole('button', { name: 'Thêm liên kết học', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(summary).toHaveValue('Nội dung đang nhập cần được giữ.');
  expect(
    (
      await write(
        page,
        '/lessons/' + lesson.id + '/notes',
        {
          version: 0,
          summary: 'Nhận xét từ phiên khác.',
          strengths: 'Dẫn chứng rõ.',
          improvements: '',
        },
        'PUT',
      )
    ).status(),
  ).toBe(200);
  await page.getByRole('button', { name: 'Lưu nhận xét', exact: true }).click();
  await expect(page.getByText('Nhận xét từ phiên khác.', { exact: true })).toBeVisible();
  await expect(summary).toHaveValue('Nội dung đang nhập cần được giữ.');
  await expect(page.getByRole('button', { name: 'Lưu nhận xét', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Giữ nội dung đang nhập', exact: true }).click();
  await page.getByRole('button', { name: 'Lưu nhận xét', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sửa nhận xét', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Sửa nhận xét', exact: true }).click();
  await summary.fill('Nhận xét lưu xong nhưng mất phản hồi.');
  let puts = 0;
  await page.route('**/api/v1/lessons/' + lesson.id + '/notes', async (route) => {
    if (route.request().method() !== 'PUT') return route.continue();
    puts++;
    expect((await route.fetch()).status()).toBe(200);
    await route.abort('failed');
  });
  await page.getByRole('button', { name: 'Lưu nhận xét', exact: true }).click();
  await expect(summary).toBeDisabled();
  await page.getByRole('button', { name: 'Xem nhận xét đã lưu', exact: true }).click();
  await expect(
    page.getByText('Nhận xét lưu xong nhưng mất phản hồi.', { exact: true }),
  ).toBeVisible();
  expect(puts).toBe(1);
  const note = (await (
    await page.request.get('/api/v1/lessons/' + lesson.id + '/notes')
  ).json()) as { version: number };
  expect(note.version).toBe(3);
  await page.reload();
  await expect(
    page.getByText('Nhận xét lưu xong nhưng mất phản hồi.', { exact: true }),
  ).toBeVisible();
});

test('completion conflict preserves its summary and only continues after reviewing the new lesson version', async ({
  page,
  browser,
}) => {
  const lesson = await booked(browser);
  await setClock(Date.parse(ends()) + 1000);
  await page.clock.setFixedTime(new Date(Date.parse(ends()) + 1000));
  await signIn(page, fixture.outsider);
  await page.goto(teacherPath(lesson.id));
  await page.getByRole('button', { name: 'Xác nhận kết thúc buổi học', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Xác nhận kết thúc buổi học', exact: true });
  await form
    .getByLabel('Tổng kết buổi học', { exact: true })
    .fill('Học viên đã hoàn thành phần thực hành.');
  expect(
    (
      await write(
        page,
        '/lessons/' + lesson.id + '/meeting-link',
        { version: 1, meeting_url: 'https://meet.google.com/abc-defg-hij' },
        'PATCH',
      )
    ).status(),
  ).toBe(200);
  await form.getByRole('button', { name: 'Xác nhận buổi học', exact: true }).click();
  await expect(form.getByRole('button', { name: 'Xác nhận buổi học', exact: true })).toBeDisabled();
  await expect(form.getByLabel('Tổng kết buổi học', { exact: true })).toHaveValue(
    'Học viên đã hoàn thành phần thực hành.',
  );
  await form.getByRole('button', { name: 'Dùng thông tin buổi học mới', exact: true }).click();
  await form.getByRole('button', { name: 'Xác nhận buổi học', exact: true }).click();
  await expect(form).not.toBeVisible();
  expect(
    ((await (await page.request.get('/api/v1/lessons/' + lesson.id)).json()) as Lesson).version,
  ).toBe(3);
});

test('lesson read failures can retry and an expired teacher session returns to login', async ({
  page,
  browser,
}) => {
  const lesson = await booked(browser);
  await signIn(page, fixture.outsider);
  await page.route('**/api/v1/lessons/' + lesson.id, (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/problem+json',
      body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }),
    }),
  );
  await page.goto(teacherPath(lesson.id));
  await expect(page.getByRole('alert')).toBeVisible();
  await page.unroute('**/api/v1/lessons/' + lesson.id);
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Chi tiết buổi học', exact: true })).toBeVisible();
  await page.context().clearCookies();
  await page.reload();
  await expect(page).toHaveURL(/\/dang-nhap$/);
});

test('lesson details, notes, meeting and completion forms reflow and keep keyboard focus at all five widths', async ({
  page,
  browser,
}) => {
  const lesson = await booked(browser);
  await signIn(page, fixture.outsider);
  const context = await browser.newContext({
    baseURL: required('APP_ORIGIN'),
    reducedMotion: 'reduce',
  });
  const output = resolve(import.meta.dirname, '../../../docs/design/phase5-qa');
  await mkdir(output, { recursive: true });
  try {
    const learner = await context.newPage();
    await signIn(learner, fixture.student);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const width of [1440, 1024, 768, 390, 320]) {
      const height = width <= 390 ? 844 : 1024;
      for (const target of [page, learner]) await target.setViewportSize({ width, height });
      await page.goto('/teacher');
      if (weekStart(dateKey(starts())) !== weekStart())
        await page.getByRole('button', { name: 'Tuần sau', exact: true }).click();
      const lessonLink = page.getByRole('link', { name: 'Xem buổi học', exact: true });
      await expect(lessonLink).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
      const lessonLinkBox = await lessonLink.boundingBox();
      if (!lessonLinkBox) throw new Error('Missing lesson navigation bounds');
      expect(lessonLinkBox.height).toBeGreaterThanOrEqual(44);
      if (width === 320)
        await page.screenshot({
          path: resolve(output, 'teaching-schedule-320.png'),
          fullPage: true,
        });
      await lessonLink.click();
      await learner.goto(studentPath(lesson.id));
      await expect(
        page
          .getByRole('navigation', { name: 'Điều hướng chính', exact: true })
          .getByRole('link', { name: 'Lịch dạy', exact: true }),
      ).toHaveAttribute('aria-current', 'page');
      for (const target of [page, learner]) {
        await expect(
          target.getByRole('heading', { name: 'Chi tiết buổi học', exact: true }),
        ).toBeVisible();
        expect(
          await target.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          ),
        ).toBe(true);
      }
      await page.screenshot({
        path: resolve(output, `teacher-lesson-${width}.png`),
        fullPage: true,
      });
      await learner.screenshot({
        path: resolve(output, `student-lesson-${width}.png`),
        fullPage: true,
      });
      await page.getByRole('button', { name: 'Thêm liên kết học', exact: true }).click();
      const meeting = page.getByRole('dialog', { name: 'Thêm liên kết học', exact: true });
      await expect(meeting.getByLabel('Liên kết phòng học', { exact: true })).toBeFocused();
      expect(await meeting.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      await page.screenshot({ path: resolve(output, `meeting-form-${width}.png`) });
      await page.keyboard.press('Escape');
      await expect(meeting).not.toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Thêm liên kết học', exact: true }),
      ).toBeFocused();
      await page.getByRole('button', { name: 'Viết nhận xét', exact: true }).click();
      const summary = page.getByLabel('Tổng kết buổi học', { exact: true });
      await expect(summary).toBeFocused();
      const box = await summary.boundingBox();
      if (!box) throw new Error('Missing summary bounds');
      expect(box.width).toBeLessThan(width);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      const header = await page.locator('.shell-header').boundingBox(),
        dock = await page.locator('.nav-dock').boundingBox();
      if (!header || !dock) throw new Error('Missing navigation bounds');
      expect(box.y).toBeGreaterThanOrEqual(header.y + header.height);
      expect(box.y + box.height).toBeLessThanOrEqual(dock.y > height / 2 ? dock.y : height);
      if (width === 320) await page.screenshot({ path: resolve(output, 'note-editor-320.png') });
      await page.getByRole('button', { name: 'Hủy chỉnh sửa', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Viết nhận xét', exact: true })).toBeFocused();
    }
    await setClock(Date.parse(ends()) + 1000);
    await page.clock.setFixedTime(new Date(Date.parse(ends()) + 1000));
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: width <= 390 ? 844 : 1024 });
      await page.reload();
      await page.getByRole('button', { name: 'Xác nhận kết thúc buổi học', exact: true }).click();
      const form = page.getByRole('dialog', { name: 'Xác nhận kết thúc buổi học', exact: true });
      await expect(form.getByLabel('Tình trạng tham gia', { exact: true })).toBeFocused();
      expect(await form.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      if (width === 390)
        await page.screenshot({ path: resolve(output, 'completion-form-390.png') });
      await page.keyboard.press('Escape');
      await expect(form).not.toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Xác nhận kết thúc buổi học', exact: true }),
      ).toBeFocused();
    }
    expect(
      await page
        .getByRole('button', { name: 'Xác nhận kết thúc buổi học', exact: true })
        .evaluate((node) => getComputedStyle(node).transitionDuration),
    ).toBe('0s');
  } finally {
    await context.close();
  }
});

test('no-show consumes one held lesson and remains no-show after reload', async ({
  page,
  browser,
}) => {
  const lesson = await booked(browser);
  await setClock(Date.parse(ends()) + 1000);
  await page.clock.setFixedTime(new Date(Date.parse(ends()) + 1000));
  await signIn(page, fixture.outsider);
  await page.goto(teacherPath(lesson.id));
  await page.getByRole('button', { name: 'Xác nhận kết thúc buổi học', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Xác nhận kết thúc buổi học', exact: true });
  await form.getByLabel('Tình trạng tham gia', { exact: true }).selectOption('no_show');
  await form
    .getByLabel('Tổng kết buổi học', { exact: true })
    .fill('Học viên không tham gia buổi học.');
  await expect(
    form.getByText('Cả hai lựa chọn đều tính 1 buổi đã sử dụng.', { exact: true }),
  ).toBeVisible();
  await form.getByRole('button', { name: 'Xác nhận buổi học', exact: true }).click();
  await expect(form).not.toBeVisible();
  await page.reload();
  await expect(page.getByText('Vắng mặt', { exact: true })).toBeVisible();
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const student = await context.newPage();
    await signIn(student, fixture.student);
    expect((await ledger(student, lesson.enrollment_id)).totals).toEqual({
      available: 2,
      reserved: 0,
      consumed: 1,
    });
  } finally {
    await context.close();
  }
});

test('the browser and server both prevent early completion, and summary validation focuses the field', async ({
  page,
  browser,
}) => {
  const lesson = await booked(browser);
  await signIn(page, fixture.outsider);
  await page.goto(teacherPath(lesson.id));
  await expect(
    page.getByRole('button', { name: 'Xác nhận kết thúc buổi học', exact: true }),
  ).toBeDisabled();
  await page.clock.setFixedTime(new Date(Date.parse(ends()) + 1000));
  await page.reload();
  await page.getByRole('button', { name: 'Xác nhận kết thúc buổi học', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Xác nhận kết thúc buổi học', exact: true });
  await form.getByRole('button', { name: 'Xác nhận buổi học', exact: true }).click();
  await expect(form.getByLabel('Tổng kết buổi học', { exact: true })).toBeFocused();
  await form.getByLabel('Tổng kết buổi học', { exact: true }).fill('Đang chờ buổi học kết thúc.');
  await form.getByRole('button', { name: 'Xác nhận buổi học', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('Chưa đến giờ kết thúc buổi học.');
  expect(
    ((await (await page.request.get('/api/v1/lessons/' + lesson.id)).json()) as Lesson).status,
  ).toBe('scheduled');
  await expect(form.getByLabel('Tổng kết buổi học', { exact: true })).toHaveValue(
    'Đang chờ buổi học kết thúc.',
  );
});

test('a mentor reads the lesson without teaching controls, and students cannot complete or edit notes', async ({
  page,
  browser,
}) => {
  const lesson = await booked(browser);
  await signIn(page, fixture.teacher);
  await page.goto(teacherPath(lesson.id));
  await expect(page.getByRole('heading', { name: 'Chi tiết buổi học', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Thêm liên kết học', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Viết nhận xét', exact: true })).toHaveCount(0);
  expect((await page.request.get('/api/v1/lessons/' + lesson.id)).status()).toBe(200);
  expect(
    (
      await write(
        page,
        '/lessons/' + lesson.id + '/meeting-link',
        { version: 1, meeting_url: 'https://meet.google.com/abc-defg-hij' },
        'PATCH',
      )
    ).status(),
  ).toBe(404);
  expect(
    (
      await write(
        page,
        '/lessons/' + lesson.id + '/notes',
        { version: 0, summary: 'Không được ghi.' },
        'PUT',
      )
    ).status(),
  ).toBe(404);
  expect(
    (
      await write(page, '/lessons/' + lesson.id + '/completions', {
        version: 1,
        summary: 'Không được kết thúc.',
        attendance: 'attended',
      })
    ).status(),
  ).toBe(404);
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await context.newPage();
    await signIn(learner, fixture.student);
    await learner.goto(studentPath(lesson.id));
    await expect(
      learner.getByText('Giáo viên chưa thêm liên kết cho buổi học này.', { exact: true }),
    ).toBeVisible();
    await expect(
      learner.getByRole('link', { name: 'Mở liên kết buổi học', exact: true }),
    ).toHaveCount(0);
    expect(
      (
        await write(learner, '/lessons/' + lesson.id + '/completions', {
          version: 1,
          summary: 'Không được kết thúc.',
          attendance: 'attended',
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await write(
          learner,
          '/lessons/' + lesson.id + '/notes',
          { version: 0, summary: 'Không được ghi.' },
          'PUT',
        )
      ).status(),
    ).toBe(404);
    await context.clearCookies();
    await signIn(learner, fixture.stranger);
    expect((await learner.request.get('/api/v1/lessons/' + lesson.id + '/notes')).status()).toBe(
      404,
    );
  } finally {
    await context.close();
  }
});
