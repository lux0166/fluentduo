import { writeFile, mkdir } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Lesson, Output } from '../src/api';
import { dateKey } from '../src/dates';
import { learningFixture, required, signIn as login, write } from './learning-fixture';
import type { Account } from './learning-fixture';
async function signIn(page: Page, account: Account) {
  await page.context().clearCookies();
  await login(page, account);
}
let fixture: Awaited<ReturnType<typeof learningFixture>>;
let now: number;
async function clock(time: number) {
  const path = resolve(required('FLUENTDUO_QA_CLOCK'));
  if (
    dirname(path) !== resolve(import.meta.dirname, '../../../.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(path))
  )
    throw new Error('Dedicated QA clock required');
  await writeFile(path, new Date(time).toISOString());
}
test.beforeEach(async ({ browser, baseURL }) => {
  now = Date.now();
  await clock(now);
  fixture = await learningFixture(browser, baseURL);
});
async function book(page: Page, offset = 3) {
  const paid = await write(page, '/payment-records', {
    enrollment_id: fixture.enrollmentId,
    amount_vnd: 300000,
    credit_units: 1,
    method: 'cash',
    reference: crypto.randomUUID(),
  });
  expect(paid.status()).toBe(201);
  const payment = (await paid.json()) as { id: string; version: number };
  expect(
    (
      await write(page, '/payment-records/' + payment.id + '/confirmations', {
        version: payment.version,
        reason: 'Đã nhận học phí.',
      })
    ).status(),
  ).toBe(200);
  const starts_at = new Date(now + offset * 3600000).toISOString();
  const available = await write(page, '/teacher-availabilities', {
    teacher_id: fixture.teacher.id,
    starts_at,
    ends_at: new Date(now + (offset + 1) * 3600000).toISOString(),
  });
  expect(available.status()).toBe(201);
  const availability = (await available.json()) as { id: string };
  const response = await write(page, '/lessons', {
    enrollment_id: fixture.enrollmentId,
    availability_id: availability.id,
    starts_at,
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as Lesson;
}
async function complete(page: Page, lesson: Lesson, attendance = 'attended') {
  const response = await write(page, '/lessons/' + lesson.id + '/completions', {
    version: lesson.version,
    attendance,
    summary: 'Đã luyện trình bày ý kiến và hỏi lại để xác nhận.',
  });
  expect(response.status()).toBe(200);
  return (await response.json()) as Lesson;
}
test('the learner submits feedback once, reloads it, and the teacher sees no private comment', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.admin);
  const lesson = await book(page);
  const teaching = await browser.newContext({ baseURL: required('APP_ORIGIN') }),
    learning = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const teacher = await teaching.newPage();
    await signIn(teacher, fixture.teacher);
    await clock(now + 4 * 3600000);
    await complete(teacher, lesson);
    const learner = await learning.newPage();
    await signIn(learner, fixture.student);
    await learner.goto('/student/lich-hoc/' + lesson.id);
    await expect(
      learner.getByRole('heading', { name: 'Phản hồi buổi học', exact: true }),
    ).toBeVisible();
    await learner
      .getByRole('group', { name: 'Bạn hài lòng với buổi học đến mức nào?', exact: true })
      .getByRole('radio', { name: '5 · Rất hài lòng', exact: true })
      .check();
    await learner
      .getByRole('group', {
        name: 'Nội dung phù hợp với mục tiêu của bạn đến mức nào?',
        exact: true,
      })
      .getByRole('radio', { name: '4 · Phù hợp', exact: true })
      .check();
    await learner
      .getByLabel('Nhận xét (không bắt buộc)', { exact: true })
      .fill('Cần dành thêm thời gian cho phần phát âm.');
    await learner.getByRole('button', { name: 'Gửi phản hồi', exact: true }).click();
    await expect(
      learner.getByText('Đã gửi phản hồi. Bạn có thể xem lại tại đây.', { exact: true }),
    ).toBeVisible();
    await learner.reload();
    await expect(
      learner.getByText('Cần dành thêm thời gian cho phần phát âm.', { exact: true }),
    ).toBeVisible();
    await expect(learner.getByRole('button', { name: 'Gửi phản hồi', exact: true })).toHaveCount(0);
    expect((await teacher.request.get('/api/v1/lessons/' + lesson.id + '/feedback')).status()).toBe(
      403,
    );
    const rawCalls: string[] = [];
    teacher.on('request', (request) => {
      if (request.url().endsWith('/feedback')) rawCalls.push(request.url());
    });
    await teacher.goto('/teacher/buoi-hoc/' + lesson.id);
    await expect(
      teacher.getByRole('heading', { name: 'Chi tiết buổi học', exact: true }),
    ).toBeVisible();
    await expect(
      teacher.getByText('Cần dành thêm thời gian cho phần phát âm.', { exact: true }),
    ).toHaveCount(0);
    expect(rawCalls).toEqual([]);
  } finally {
    await teaching.close();
    await learning.close();
  }
});

async function readyLearner(page: Page) {
  await signIn(page, fixture.admin);
  const lesson = await book(page);
  await clock(now + 4 * 3600000);
  await signIn(page, fixture.teacher);
  const finished = await complete(page, lesson);
  await signIn(page, fixture.student);
  await page.goto('/student/lich-hoc/' + lesson.id);
  await expect(page.getByRole('button', { name: 'Gửi phản hồi', exact: true })).toBeVisible();
  return finished;
}
async function fillFeedback(page: Page, comment = 'Muốn luyện thêm cách phát âm cuối câu.') {
  await page.getByRole('radio', { name: '5 · Rất hài lòng', exact: true }).check();
  await page.getByRole('radio', { name: '4 · Phù hợp', exact: true }).check();
  await page.getByLabel('Nhận xét (không bắt buộc)', { exact: true }).fill(comment);
}

test('feedback reads retry accessibly and an expired session removes the form before another POST', async ({
  page,
}) => {
  const lesson = await readyLearner(page);
  await page.route('**/api/v1/lessons/' + lesson.id, async (route) => {
    if (
      route.request().method() !== 'GET' ||
      new URL(route.request().url()).pathname !== '/api/v1/lessons/' + lesson.id
    ) {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = (await response.json()) as Record<string, unknown>;
    await route.fulfill({ response, json: { ...body, has_feedback: true } });
  });
  let fails = true;
  await page.route('**/api/v1/lessons/' + lesson.id + '/feedback', (route) =>
    fails
      ? route.fulfill({
          status: 503,
          contentType: 'application/problem+json',
          body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }),
        })
      : route.continue(),
  );
  await page.reload();
  await expect(page.getByRole('alert')).toBeVisible();
  fails = false;
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Phản hồi buổi học', exact: true })).toBeFocused();
  await fillFeedback(page);
  await page.unroute('**/api/v1/lessons/' + lesson.id + '/feedback');
  await clock(now + 17 * 3600000);
  await page.getByRole('button', { name: 'Gửi phản hồi', exact: true }).click();
  await expect(page).toHaveURL(/\/dang-nhap$/);
  await expect(page.getByRole('button', { name: 'Gửi phản hồi', exact: true })).toHaveCount(0);
  await expect(
    page.getByText('Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để tiếp tục.', { exact: true }),
  ).toBeVisible();
});
function reportPath(
  role: 'admin' | 'teacher' = 'admin',
  teacher = fixture.teacher.id,
  start = dateKey(new Date(now).toISOString()),
  end = dateKey(new Date(now + 24 * 3600000).toISOString()),
) {
  return (
    '/' + role + '/chat-luong?' + new URLSearchParams({ 'giao-vien': teacher, tu: start, den: end })
  );
}
function utcMonth(time: number) {
  const value = new Date(time);
  return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}`;
}
function nextUtcMonthStart(month: string) {
  const [year, value] = month.split('-').map(Number);
  if (year === undefined || value === undefined) throw new Error('Invalid month format');
  return Date.UTC(year, value, 1);
}
function metric(page: Page, label: string) {
  return page
    .locator('.quality-stats > div')
    .filter({ has: page.locator('dt').getByText(label, { exact: true }) })
    .locator('dd');
}

test('feedback validates both ratings without defaults, keeps optional text and supports native keyboard selection', async ({
  page,
}) => {
  await readyLearner(page);
  let posts = 0;
  page.on('request', (req) => {
    if (req.url().endsWith('/feedback') && req.method() === 'POST') posts++;
  });
  await expect(page.locator('input[type=radio]:checked')).toHaveCount(0);
  await page.getByLabel('Nhận xét (không bắt buộc)').fill('Nội dung đang nhập.');
  await page.getByRole('button', { name: 'Gửi phản hồi', exact: true }).click();
  await expect(
    page.getByRole('radio', { name: '1 · Rất không hài lòng', exact: true }),
  ).toBeFocused();
  await expect(page.getByRole('alert')).toHaveCount(2);
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: '2 · Chưa hài lòng', exact: true })).toBeChecked();
  await page.getByRole('button', { name: 'Gửi phản hồi', exact: true }).click();
  await expect(
    page.getByRole('radio', { name: '1 · Hoàn toàn chưa phù hợp', exact: true }),
  ).toBeFocused();
  await expect(page.getByLabel('Nhận xét (không bắt buộc)')).toHaveValue('Nội dung đang nhập.');
  expect(posts).toBe(0);
  await fillFeedback(page, 'Giữ nội dung khi server báo lỗi.');
  await page.route('**/api/v1/lessons/*/feedback', (route) =>
    route.fulfill({
      status: 422,
      contentType: 'application/problem+json',
      body: JSON.stringify({
        code: 'VALIDATION_FAILED',
        errors: [{ path: ['satisfaction'], code: 'invalid_type' }],
      }),
    }),
  );
  await page.getByRole('button', { name: 'Gửi phản hồi', exact: true }).click();
  await expect(
    page.getByRole('radio', { name: '1 · Rất không hài lòng', exact: true }),
  ).toBeFocused();
  await expect(page.getByLabel('Nhận xét (không bắt buộc)')).toHaveValue(
    'Giữ nội dung khi server báo lỗi.',
  );
});

for (const delivered of [true, false])
  test(`an uncertain feedback POST (${delivered ? 'saved' : 'unsent'}) requires a read before any explicit retry`, async ({
    page,
  }) => {
    const lesson = await readyLearner(page);
    await fillFeedback(page);
    let posts = 0,
      failRead = true;
    await page.route('**/api/v1/lessons/' + lesson.id + '/feedback', async (route) => {
      if (route.request().method() === 'POST') {
        posts++;
        if (delivered) expect((await route.fetch()).status()).toBe(201);
        else {
          await route.abort('failed');
          return;
        }
        await route.abort('failed');
      } else if (failRead) await route.abort('failed');
      else await route.continue();
    });
    await page.getByRole('button', { name: 'Gửi phản hồi', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Kiểm tra kết quả', exact: true })).toBeEnabled();
    await expect(page.getByLabel('Nhận xét (không bắt buộc)')).toBeDisabled();
    await page.getByRole('button', { name: 'Kiểm tra kết quả', exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    expect(posts).toBe(1);
    failRead = false;
    await page.getByRole('button', { name: 'Kiểm tra kết quả', exact: true }).click();
    if (delivered) {
      await expect(
        page.getByText('Đã gửi phản hồi. Bạn có thể xem lại tại đây.', { exact: true }),
      ).toBeVisible();
      expect(posts).toBe(1);
    } else {
      await expect(page.getByLabel('Nhận xét (không bắt buộc)')).toBeEnabled();
      await expect(page.getByLabel('Nhận xét (không bắt buộc)')).toHaveValue(
        'Muốn luyện thêm cách phát âm cuối câu.',
      );
      await page.unroute('**/api/v1/lessons/' + lesson.id + '/feedback');
      const response = page.waitForResponse(
        (res) => res.url().endsWith('/feedback') && res.request().method() === 'POST',
      );
      await page.getByRole('button', { name: 'Gửi phản hồi', exact: true }).click();
      expect((await response).status()).toBe(201);
      await expect(
        page.getByText('Đã gửi phản hồi. Bạn có thể xem lại tại đây.', { exact: true }),
      ).toBeVisible();
    }
    const stored = await page.request.get('/api/v1/lessons/' + lesson.id + '/feedback');
    expect(stored.status()).toBe(200);
    expect(((await stored.json()) as { comment: string }).comment).toBe(
      'Muốn luyện thêm cách phát âm cuối câu.',
    );
  });

test('another session wins the immutable feedback race and the local draft remains available for copying', async ({
  page,
  browser,
}) => {
  const lesson = await readyLearner(page);
  await fillFeedback(page, 'Nội dung chưa gửi ở phiên này.');
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const other = await context.newPage();
    await signIn(other, fixture.student);
    expect(
      (
        await write(other, '/lessons/' + lesson.id + '/feedback', {
          satisfaction: 2,
          content_fit: 3,
          comment: 'Phản hồi đã lưu ở phiên khác.',
        })
      ).status(),
    ).toBe(201);
    let failRead = true;
    await page.route('**/api/v1/lessons/' + lesson.id + '/feedback', (route) =>
      route.request().method() === 'GET' && failRead ? route.abort('failed') : route.continue(),
    );
    await page.getByRole('button', { name: 'Gửi phản hồi', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Kiểm tra kết quả', exact: true })).toBeEnabled();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByLabel('Nhận xét (không bắt buộc)')).toHaveValue(
      'Nội dung chưa gửi ở phiên này.',
    );
    await expect(page.getByLabel('Nhận xét (không bắt buộc)')).toBeDisabled();
    failRead = false;
    await page.getByRole('button', { name: 'Kiểm tra kết quả', exact: true }).click();
    await expect(page.getByText('Phản hồi đã lưu ở phiên khác.', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Phản hồi đã lưu', exact: true })).toBeFocused();
    await expect(
      page.getByRole('heading', { name: 'Nội dung chưa gửi của bạn', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Nội dung chưa gửi ở phiên này.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Gửi phản hồi', exact: true })).toHaveCount(0);
    await expect(
      page.getByText('Đã gửi phản hồi. Bạn có thể xem lại tại đây.', { exact: true }),
    ).toHaveCount(0);
    expect(
      (
        await write(other, '/lessons/' + lesson.id + '/feedback', {
          satisfaction: 5,
          content_fit: 5,
        })
      ).status(),
    ).toBe(409);
    await page.reload();
    await expect(page.getByText('Phản hồi đã lưu ở phiên khác.', { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('ownership, attended status and the exact thirty-day boundary are enforced by the API', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  const scheduled = await book(page),
    noShow = await book(page, 5),
    completed = await book(page, 7),
    expired = await book(page, 9);
  await signIn(page, fixture.student);
  await page.goto('/student/lich-hoc/' + scheduled.id);
  await expect(page.getByRole('button', { name: 'Gửi phản hồi', exact: true })).toHaveCount(0);
  const body = { satisfaction: 4, content_fit: 4, comment: '' };
  expect((await write(page, '/lessons/' + scheduled.id + '/feedback', body)).status()).toBe(409);
  await clock(now + 10 * 3600000);
  await signIn(page, fixture.teacher);
  await complete(page, noShow, 'no_show');
  const done = await complete(page, completed);
  await complete(page, expired);
  expect((await write(page, '/lessons/' + completed.id + '/feedback', body)).status()).toBe(403);
  await signIn(page, fixture.stranger);
  expect((await write(page, '/lessons/' + completed.id + '/feedback', body)).status()).toBe(404);
  await signIn(page, fixture.student);
  expect((await write(page, '/lessons/' + noShow.id + '/feedback', body)).status()).toBe(409);
  if (!done.ended_at) throw new Error('Completed lesson must have ended_at');
  await clock(Date.parse(done.ended_at) + 30 * 86400000);
  await signIn(page, fixture.student);
  expect((await write(page, '/lessons/' + completed.id + '/feedback', body)).status()).toBe(201);
  await clock(Date.parse(done.ended_at) + 30 * 86400000 + 1);
  await signIn(page, fixture.student);
  await page.goto('/student/lich-hoc/' + expired.id);
  await fillFeedback(page, 'Giữ lại nội dung khi hết hạn.');
  await page.getByRole('button', { name: 'Gửi phản hồi', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText(/Chỉ có thể gửi phản hồi trong 30 ngày/);
  await expect(page.getByLabel('Nhận xét (không bắt buộc)')).toHaveValue(
    'Giữ lại nội dung khi hết hạn.',
  );
  expect((await page.request.get('/api/v1/lessons/' + completed.id + '/feedback')).status()).toBe(
    200,
  );
});

test('quality totals, null rates, feedback threshold and real averages match the API across roles', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.admin);
  const lessons: Lesson[] = [];
  for (const offset of [3, 5, 7, 9, 11, 13, 20]) lessons.push(await book(page, offset));
  const cancellation = lessons[4],
    absent = lessons[3];
  if (!cancellation || !absent) throw new Error('Missing report lesson fixture');
  expect(
    (
      await write(page, '/lessons/' + cancellation.id + '/cancellations', {
        version: cancellation.version,
        reason: 'Đổi lịch học.',
        accept_late_charge: true,
      })
    ).status(),
  ).toBe(200);
  await clock(now + 14 * 3600000);
  await signIn(page, fixture.teacher);
  for (const lesson of lessons.slice(0, 3)) await complete(page, lesson);
  await complete(page, absent, 'no_show');
  const month = utcMonth(now + 10 * 3600000);
  await page.goto(
    '/teacher/chat-luong?' + new URLSearchParams({ 'giao-vien': fixture.teacher.id, thang: month }),
  );
  await expect(page.getByRole('alert')).toHaveText(/cần đợi hơn 30 ngày/);
  await signIn(page, fixture.admin);
  await page.goto(reportPath('admin'));
  await expect(metric(page, 'Buổi đã học')).toHaveText('3');
  await expect(metric(page, 'Buổi vắng')).toHaveText('1');
  await expect(metric(page, 'Buổi đã hủy')).toHaveText('1');
  await expect(metric(page, 'Chưa ghi nhận kết quả')).toHaveText('1');
  await expect(metric(page, 'Tỷ lệ buổi đã học')).toHaveText('60%');
  await expect(metric(page, 'Tỷ lệ phản hồi')).toHaveText('0%');
  await expect(page.getByText(/Chưa đủ phản hồi để hiển thị điểm trung bình/)).toBeVisible();
  await signIn(page, fixture.student);
  for (const [index, lesson] of lessons.slice(0, 3).entries()) {
    expect(
      (
        await write(page, '/lessons/' + lesson.id + '/feedback', {
          satisfaction: index === 0 ? 5 : 2,
          content_fit: index === 0 ? 4 : 1,
          comment: 'Nhận xét riêng tư.',
        })
      ).status(),
    ).toBe(201);
    if (index === 0) {
      const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
      try {
        const viewer = await context.newPage();
        await signIn(viewer, fixture.admin);
        await viewer.goto(reportPath('admin'));
        await expect(metric(viewer, 'Phản hồi đã nhận')).toHaveText('1');
        await expect(viewer.getByText(/Chưa đủ phản hồi/)).toBeVisible();
      } finally {
        await context.close();
      }
    }
  }
  await signIn(page, fixture.admin);
  await page.goto(reportPath('admin'));
  await expect(metric(page, 'Phản hồi đã nhận')).toHaveText('3');
  await expect(metric(page, 'Tỷ lệ phản hồi')).toHaveText('100%');
  await expect(metric(page, 'Mức độ hài lòng')).toHaveText('3 / 5');
  await expect(metric(page, 'Mức độ phù hợp của nội dung')).toHaveText('2 / 5');
  const directory = resolve(import.meta.dirname, '../../../.data/phase9-visual');
  await mkdir(directory, { recursive: true });
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 844 : 1024 });
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
    await page.screenshot({
      path: resolve(directory, 'quality-full-' + width + '.png'),
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 1440, height: 1024 });
  await expect(page.getByText('Nhận xét riêng tư.', { exact: true })).toHaveCount(0);
  const from = new Date(now - 3600000).toISOString(),
    to = new Date(now + 24 * 3600000).toISOString();
  const url =
    '/api/v1/reports/teaching-quality?' +
    new URLSearchParams({ teacher_id: fixture.teacher.id, from, to });
  const report = (await (
    await page.request.get(url)
  ).json()) as Output<'/api/v1/reports/teaching-quality'>;
  expect(report.lessons).toEqual({ completed: 3, no_show: 1, cancelled: 1, pending_overdue: 1 });
  expect(report.average_satisfaction).toBe(3);
  expect(report.average_content_fit).toBe(2);
  expect(report.insufficient_data).toBe(false);
  expect(report.feedback_rate).toBe(1);
  await page.goto(reportPath('admin', fixture.outsider.id));
  await expect(metric(page, 'Tỷ lệ buổi đã học')).toHaveText('Chưa có dữ liệu');
  await expect(metric(page, 'Tỷ lệ phản hồi')).toHaveText('Chưa có dữ liệu');
  const monthEnd = nextUtcMonthStart(month);
  await clock(monthEnd + 30 * 86400000 + 3600000);
  await signIn(page, fixture.teacher);
  await page.goto(
    '/teacher/chat-luong?' + new URLSearchParams({ 'giao-vien': fixture.teacher.id, thang: month }),
  );
  await expect(metric(page, 'Phản hồi đã nhận')).toHaveText('Ẩn (chưa đủ 3 học viên)');
  await expect(page.getByText(/3 học viên khác nhau gửi phản hồi trong tháng/)).toBeVisible();
  const monthUrl =
    '/api/v1/reports/teaching-quality?' +
    new URLSearchParams({
      teacher_id: fixture.teacher.id,
      from: new Date(
        Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 1),
      ).toISOString(),
      to: new Date(monthEnd).toISOString(),
    });
  const teacherReport = (await (
    await page.request.get(monthUrl)
  ).json()) as Output<'/api/v1/reports/teaching-quality'>;
  expect(teacherReport.feedback_count).toBeNull();
  expect(teacherReport.feedback_rate).toBeNull();
  expect(teacherReport.average_satisfaction).toBeNull();
  expect(teacherReport.insufficient_data).toBe(true);
  expect((await page.request.get(url)).status()).toBe(422);
  await page.goto(
    '/teacher/chat-luong?' +
      new URLSearchParams({ 'giao-vien': fixture.outsider.id, thang: month }),
  );
  await expect(page.getByRole('alert')).toBeVisible();
  await signIn(page, fixture.student);
  expect((await page.request.get(url)).status()).toBe(403);
  await page.goto('/student/chat-luong');
  await expect(
    page.getByRole('heading', { name: 'Chất lượng giảng dạy', exact: true }),
  ).toHaveCount(0);
});

test('quality filters keep dates, reject over ninety days locally, retry reads and include blocked teachers for admin', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  const users = (await (
    await page.request.get('/api/v1/users?role=teacher&limit=100')
  ).json()) as Output<'/api/v1/users'>;
  const teacher = users.items.find((row) => row.id === fixture.teacher.id);
  if (!teacher) throw new Error('Missing teacher fixture');
  expect(
    (
      await write(
        page,
        '/users/' + teacher.id,
        { version: teacher.version, status: 'blocked' },
        'PATCH',
      )
    ).status(),
  ).toBe(200);
  await page.goto('/admin/chat-luong');
  await expect(
    page.getByRole('option', { name: 'Trần Lan · Tài khoản đã khóa', exact: true }),
  ).toHaveCount(1);
  await page.getByRole('button', { name: 'Xem báo cáo', exact: true }).click();
  await expect(page.getByLabel('Giáo viên', { exact: true })).toBeFocused();
  await page.getByLabel('Giáo viên', { exact: true }).selectOption(fixture.teacher.id);
  await page.getByLabel('Từ ngày', { exact: true }).fill('2026-01-01');
  await page.getByLabel('Đến ngày', { exact: true }).fill('2026-04-01');
  let reads = 0,
    fail = true;
  await page.route('**/api/v1/reports/teaching-quality?*', (route) => {
    reads++;
    return fail
      ? route.fulfill({
          status: 503,
          contentType: 'application/problem+json',
          body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }),
        })
      : route.continue();
  });
  await page.getByRole('button', { name: 'Xem báo cáo', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText(/không quá 90 ngày/);
  expect(reads).toBe(0);
  await page.getByLabel('Đến ngày', { exact: true }).fill('2026-03-31');
  await page.getByRole('button', { name: 'Xem báo cáo', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByLabel('Từ ngày', { exact: true })).toHaveValue('2026-01-01');
  fail = false;
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Kết quả báo cáo', exact: true })).toBeFocused();
  await expect(metric(page, 'Buổi đã học')).toHaveText('0');
  await page.reload();
  await expect(page.getByLabel('Đến ngày', { exact: true })).toHaveValue('2026-03-31');
  await expect(metric(page, 'Buổi đã học')).toHaveText('0');
});

for (const width of [1440, 1024, 768, 390, 320])
  test(`feedback and quality use the approved system at ${width}px with keyboard and reduced motion`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 1024 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const lesson = await readyLearner(page);
    await fillFeedback(page);
    await page.getByLabel('Nhận xét (không bắt buộc)').focus();
    await expect(page.getByLabel('Nhận xét (không bắt buộc)')).toBeInViewport();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const input = document.getElementById('feedback-comment')?.getBoundingClientRect();
          const header = document.querySelector('.shell-header')?.getBoundingClientRect();
          const dock = document.querySelector('.nav-dock')?.getBoundingClientRect();
          if (!input || !header || !dock) return false;
          return (
            input.top >= header.bottom + 6 &&
            input.bottom <= (dock.top > innerHeight / 2 ? dock.top - 6 : innerHeight - 6)
          );
        }),
      )
      .toBe(true);
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
    const directory = resolve(import.meta.dirname, '../../../.data/phase9-visual');
    await mkdir(directory, { recursive: true });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: resolve(directory, 'feedback-' + width + '.png'),
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Gửi phản hồi', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Phản hồi buổi học', exact: true }),
    ).toBeFocused();
    await signIn(page, fixture.admin);
    await page.goto(reportPath('admin'));
    await expect(metric(page, 'Phản hồi đã nhận')).toHaveText('1');
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
    await page.screenshot({
      path: resolve(directory, 'quality-' + width + '.png'),
      fullPage: true,
    });
    await page.goto(
      '/admin/lich-su?' +
        new URLSearchParams({
          'ho-so': fixture.enrollmentId,
          loai: 'lesson',
          'noi-dung': lesson.id,
        }),
    );
    const modal = page.getByRole('dialog', { name: 'Nội dung liên quan', exact: true });
    await expect(
      modal.getByText('Muốn luyện thêm cách phát âm cuối câu.', { exact: true }),
    ).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Gửi phản hồi', exact: true })).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
    await page.screenshot({
      path: resolve(directory, 'admin-feedback-' + width + '.png'),
      fullPage: true,
    });
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
  });
