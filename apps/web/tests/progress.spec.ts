import { writeFile, mkdir } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Lesson, Output, Plan } from '../src/api';
import { dateKey, shiftDay } from '../src/dates';
import { learningFixture, required, signIn, write } from './learning-fixture';
let fixture: Awaited<ReturnType<typeof learningFixture>>;
let now: number;

test('learner read retries restore focus and date errors do not send an invalid lesson query', async ({
  page,
}) => {
  await signIn(page, fixture.student);
  let progressFails = true,
    lessonsFail = true;
  await page.route('**/api/v1/enrollments/*/progress?*', (route) =>
    progressFails
      ? route.fulfill({
          status: 503,
          contentType: 'application/problem+json',
          body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }),
        })
      : route.continue(),
  );
  await page.goto(path());
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Buổi học và bài tập', exact: true })).toHaveCount(
    0,
  );
  progressFails = false;
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(
    page.getByText('Chưa có kết quả đánh giá được công bố.', { exact: true }),
  ).toBeVisible();
  await expect(page.locator('#learning-progress-title')).toBeFocused();
  await page.route('**/api/v1/lessons?*', (route) =>
    lessonsFail
      ? route.fulfill({
          status: 503,
          contentType: 'application/problem+json',
          body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }),
        })
      : route.continue(),
  );
  await page.goto('/student/lich-su-hoc?ho-so=' + fixture.enrollmentId);
  await expect(page.getByRole('alert')).toBeVisible();
  lessonsFail = false;
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Buổi học trong khoảng đã chọn', exact: true }),
  ).toBeFocused();
  let reads = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/v1/lessons') reads++;
  });
  await page.getByLabel('Từ ngày', { exact: true }).fill('2026-01-01');
  await page.getByLabel('Đến ngày', { exact: true }).fill('2026-01-31');
  await page.getByRole('button', { name: 'Xem lịch sử', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText(/không quá 30 ngày/);
  expect(reads).toBe(0);
  await expect(page.getByLabel('Từ ngày', { exact: true })).toHaveValue('2026-01-01');
});

test('lesson history reads every API page and keeps separate enrollments separate', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.admin);
  const first = await bookLesson(page);
  const courseResponse = await write(page, '/courses', {
    code: 'HISTORY-' + crypto.randomUUID().slice(0, 8),
    title: 'Tiếng Anh giao tiếp',
    package_units: 4,
    price_vnd: 1200000,
  });
  expect(courseResponse.status()).toBe(201);
  const course = (await courseResponse.json()) as { id: string };
  const enrollmentResponse = await write(page, '/enrollments', {
    student_id: fixture.student.id,
    mentor_id: fixture.teacher.id,
    course_id: course.id,
  });
  expect(enrollmentResponse.status()).toBe(201);
  const other = (await enrollmentResponse.json()) as { id: string };
  const paymentResponse = await write(page, '/payment-records', {
    enrollment_id: other.id,
    amount_vnd: 300000,
    credit_units: 1,
    method: 'cash',
    reference: crypto.randomUUID(),
  });
  expect(paymentResponse.status()).toBe(201);
  const payment = (await paymentResponse.json()) as { id: string; version: number };
  expect(
    (
      await write(page, '/payment-records/' + payment.id + '/confirmations', {
        version: payment.version,
        reason: 'Đã nhận tiền học.',
      })
    ).status(),
  ).toBe(200);
  for (let i = 0; i < 20; i++) {
    if (i === 9 || i === 19) await clock(now + (i === 9 ? 65000 : 130000));
    const starts_at = new Date(now + (i + 1) * 86400000 + 3 * 3600000).toISOString();
    const availabilityResponse = await write(page, '/teacher-availabilities', {
      teacher_id: fixture.teacher.id,
      starts_at,
      ends_at: new Date(Date.parse(starts_at) + 3600000).toISOString(),
    });
    expect(availabilityResponse.status()).toBe(201);
    const availability = (await availabilityResponse.json()) as { id: string };
    const bookingResponse = await write(page, '/lessons', {
      enrollment_id: other.id,
      availability_id: availability.id,
      starts_at,
    });
    expect(bookingResponse.status()).toBe(201);
    const booked = (await bookingResponse.json()) as Lesson;
    expect(
      (
        await write(page, '/lessons/' + booked.id + '/cancellations', {
          version: booked.version,
          reason: 'Đổi kế hoạch học.',
          accept_late_charge: false,
        })
      ).status(),
    ).toBe(200);
  }
  const mentorContext = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  const studentContext = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const mentor = await mentorContext.newPage();
    await signIn(mentor, fixture.teacher);
    await clock(now + 4 * 3600000);
    expect(
      (
        await write(mentor, '/lessons/' + first.id + '/completions', {
          version: first.version,
          attendance: 'attended',
          summary: 'Buổi học của hồ sơ trong công việc.',
        })
      ).status(),
    ).toBe(200);
    const learner = await studentContext.newPage();
    await signIn(learner, fixture.student);
    const queries: URLSearchParams[] = [];
    learner.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname === '/api/v1/lessons') queries.push(url.searchParams);
    });
    const range = '&tu=' + dateKey(new Date(now)) + '&den=' + shiftDay(dateKey(new Date(now)), 29);
    await learner.goto('/student/lich-su-hoc?ho-so=' + fixture.enrollmentId + range);
    await expect(learner.getByRole('link', { name: 'Xem buổi học', exact: true })).toHaveCount(1);
    await expect(learner.getByRole('link', { name: 'Xem buổi học', exact: true })).toHaveAttribute(
      'href',
      '/student/lich-hoc/' + first.id + '?ho-so=' + fixture.enrollmentId,
    );
    expect(queries.some((query) => query.has('cursor'))).toBe(true);
    await learner.goto('/student/lich-su-hoc?ho-so=' + other.id + range);
    await expect(learner.getByRole('link', { name: 'Xem buổi học', exact: true })).toHaveCount(20);
    await expect(learner.locator('a[href*="' + first.id + '"]')).toHaveCount(0);
  } finally {
    await mentorContext.close();
    await studentContext.close();
  }
});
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
async function assessment(page: Page, scores: number[], publish = true) {
  const created = await write(page, '/assessments', {
    enrollment_id: fixture.enrollmentId,
    rubric_version: 'internal-v1',
    scores: ['listening', 'speaking', 'reading', 'writing'].map((skill, i) => ({
      skill,
      score: scores[i],
      rationale: 'Ghi nhận qua buổi đánh giá.',
    })),
    comment: 'Kết quả đánh giá kỹ năng.',
  });
  expect(created.status()).toBe(201);
  const row = (await created.json()) as Output<'/api/v1/assessments/{id}'>;
  if (publish)
    expect(
      (
        await write(page, '/assessments/' + row.id + '/publications', { version: row.version })
      ).status(),
    ).toBe(200);
  return row;
}
const path = () => '/student/tien-bo?ho-so=' + fixture.enrollmentId;

async function publishedPlan(page: Page, base: Plan | null = null) {
  const created = await write(page, '/enrollments/' + fixture.enrollmentId + '/learning-plans', {
    goal: 'Trao đổi rõ ý trong buổi họp.',
    base_plan_id: base?.id ?? null,
    base_version: base?.version ?? 0,
    items: [
      {
        skill: 'speaking',
        objective: 'Nêu ý kiến và dẫn chứng.',
        target_date: null,
        target_score: 75,
      },
    ],
  });
  expect(created.status()).toBe(201);
  const row = (await created.json()) as Plan;
  const saved = await write(page, '/learning-plans/' + row.id + '/publications', {
    version: row.version,
  });
  expect(saved.status()).toBe(200);
  return (await saved.json()) as Plan;
}

async function bookLesson(page: Page, teacherId = fixture.teacher.id) {
  const payment = await write(page, '/payment-records', {
    enrollment_id: fixture.enrollmentId,
    amount_vnd: 300000,
    credit_units: 2,
    method: 'cash',
    reference: crypto.randomUUID(),
  });
  expect(payment.status()).toBe(201);
  const paid = (await payment.json()) as { id: string; version: number };
  expect(
    (
      await write(page, '/payment-records/' + paid.id + '/confirmations', {
        version: paid.version,
        reason: 'Đã nhận tiền học.',
      })
    ).status(),
  ).toBe(200);
  const starts_at = new Date(now + 3 * 3600000).toISOString(),
    ends_at = new Date(now + 4 * 3600000).toISOString();
  const availability = await write(page, '/teacher-availabilities', {
    teacher_id: teacherId,
    starts_at,
    ends_at,
  });
  expect(availability.status()).toBe(201);
  const slot = (await availability.json()) as { id: string };
  const lesson = await write(page, '/lessons', {
    enrollment_id: fixture.enrollmentId,
    availability_id: slot.id,
    starts_at,
  });
  expect(lesson.status()).toBe(201);
  return (await lesson.json()) as Lesson;
}

test('the learner and new mentor read actual lesson notes from history after handover', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.admin);
  const lesson = await bookLesson(page);
  const mentorContext = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  const studentContext = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  const nextContext = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const mentor = await mentorContext.newPage();
    await signIn(mentor, fixture.teacher);
    const plan = await publishedPlan(mentor);
    await clock(now + 4 * 3600000);
    expect(
      (
        await write(mentor, '/lessons/' + lesson.id + '/completions', {
          version: lesson.version,
          attendance: 'attended',
          summary: 'Nêu được ý kiến và đưa hai dẫn chứng.',
        })
      ).status(),
    ).toBe(200);
    const learner = await studentContext.newPage();
    await signIn(learner, fixture.student);
    const day = dateKey(lesson.starts_at);
    await learner.goto(
      '/student/lich-su-hoc?ho-so=' + fixture.enrollmentId + '&tu=' + day + '&den=' + day,
    );
    await expect(learner.getByRole('link', { name: 'Xem buổi học', exact: true })).toBeVisible();
    await learner.getByRole('link', { name: 'Xem buổi học', exact: true }).click();
    await expect(
      learner.getByText('Nêu được ý kiến và đưa hai dẫn chứng.', { exact: true }),
    ).toBeVisible();
    await learner.reload();
    await expect(
      learner.getByText('Nêu được ý kiến và đưa hai dẫn chứng.', { exact: true }),
    ).toBeVisible();
    await learner.goto(path());
    await expect(
      learner
        .getByRole('region', { name: 'Buổi học và bài tập', exact: true })
        .locator('div')
        .filter({ has: learner.locator('dt', { hasText: /^Buổi đã học$/ }) })
        .locator('dd'),
    ).toHaveText('1');
    await mentor.goto('/teacher/hoc-vien/lich-su?ho-so=' + fixture.enrollmentId);
    await expect(
      mentor.getByRole('listitem', { name: 'Lưu tổng kết buổi học', exact: true }),
    ).toBeVisible();
    const enrollment = (await (await page.request.get('/api/v1/enrollments?limit=100')).json()) as {
      items: { id: string; version: number }[];
    };
    const row = enrollment.items.find((item) => item.id === fixture.enrollmentId);
    if (!row) throw new Error('Missing enrollment');
    expect(
      (
        await write(
          page,
          '/enrollments/' + row.id,
          {
            mentor_id: fixture.outsider.id,
            version: row.version,
            reason: 'Bàn giao giáo viên phụ trách.',
          },
          'PATCH',
        )
      ).status(),
    ).toBe(200);
    expect(
      (await mentor.request.get('/api/v1/enrollments/' + row.id + '/learning-history')).status(),
    ).toBe(404);
    expect((await mentor.request.get('/api/v1/enrollments/' + row.id + '/progress')).status()).toBe(
      404,
    );
    await mentor.reload();
    await expect(
      mentor.getByText(
        'Bạn chưa được phân công học viên. Liên hệ quản trị để kiểm tra danh sách phụ trách.',
        { exact: true },
      ),
    ).toBeVisible();
    const next = await nextContext.newPage();
    await signIn(next, fixture.outsider);
    await next.goto('/teacher/hoc-vien/lich-su?ho-so=' + row.id);
    await expect(
      next.getByRole('listitem', { name: 'Công bố lộ trình', exact: true }),
    ).toBeVisible();
    await next
      .getByRole('listitem', { name: 'Lưu tổng kết buổi học', exact: true })
      .getByRole('button', { name: 'Xem nội dung', exact: true })
      .click();
    const modal = next.getByRole('dialog');
    await expect(modal.getByRole('alert')).toHaveCount(0);
    await expect(
      modal.getByText('Nêu được ý kiến và đưa hai dẫn chứng.', { exact: true }),
    ).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Sửa nhận xét', exact: true })).toHaveCount(0);
    await next.keyboard.press('Escape');
    await next
      .getByRole('listitem', { name: 'Công bố lộ trình', exact: true })
      .getByRole('button', { name: 'Xem nội dung', exact: true })
      .click();
    await expect(next.getByRole('dialog').getByText(plan.goal, { exact: true })).toBeVisible();
    expect(
      (await learner.request.get('/api/v1/enrollments/' + row.id + '/learning-history')).status(),
    ).toBe(403);
  } finally {
    await mentorContext.close();
    await studentContext.close();
    await nextContext.close();
  }
});

test('read failures, invalid date windows, foreign profiles and expired sessions have explicit recovery', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.teacher);
  await publishedPlan(page);
  let unavailable = true;
  await page.route('**/api/v1/enrollments/*/learning-history?*', (route) =>
    unavailable
      ? route.fulfill({
          status: 503,
          contentType: 'application/problem+json',
          body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }),
        })
      : route.continue(),
  );
  await page.goto('/teacher/hoc-vien/lich-su?ho-so=' + fixture.enrollmentId);
  await expect(page.getByRole('alert')).toBeVisible();
  unavailable = false;
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(page.getByRole('listitem', { name: 'Công bố lộ trình', exact: true })).toBeVisible();
  let reads = 0;
  page.on('request', (request) => {
    if (request.url().includes('/learning-history?')) reads++;
  });
  await page.getByLabel('Từ ngày', { exact: true }).fill('2026-01-01');
  await page.getByLabel('Đến ngày', { exact: true }).fill('2026-04-01');
  await page.getByRole('button', { name: 'Xem lịch sử', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText(/không quá 90 ngày/);
  expect(reads).toBe(0);
  await expect(page.getByLabel('Đến ngày', { exact: true })).toBeFocused();
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const stranger = await context.newPage();
    await signIn(stranger, fixture.stranger);
    expect(
      (
        await stranger.request.get('/api/v1/enrollments/' + fixture.enrollmentId + '/progress')
      ).status(),
    ).toBe(404);
    expect(
      (
        await stranger.request.get(
          '/api/v1/enrollments/' + fixture.enrollmentId + '/learning-plans',
        )
      ).status(),
    ).toBe(404);
    await stranger.goto(path());
    await expect(
      stranger.getByRole('heading', { name: 'Tiến bộ học tập', exact: true }),
    ).toHaveCount(0);
    await context.clearCookies();
    await stranger.goto('/student/lich-su-hoc?ho-so=' + fixture.enrollmentId);
    await expect(stranger).toHaveURL(/\/dang-nhap/);
  } finally {
    await context.close();
  }
  await page.goto('/teacher/hoc-vien/lich-su?ho-so=' + fixture.enrollmentId);
  await expect(page.getByRole('listitem', { name: 'Công bố lộ trình', exact: true })).toBeVisible();
  await page.context().clearCookies();
  await page.getByLabel('Nội dung', { exact: true }).selectOption('assessment');
  await page.getByRole('button', { name: 'Xem lịch sử', exact: true }).click();
  await expect(page).toHaveURL(/\/dang-nhap/);
});

test('staff history pages and filters real events, opens related content, and never grants the learner audit access', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.teacher);
  const firstPlan = await publishedPlan(page);
  const first = await assessment(page, [40, 45, 50, 55]);
  const assignment = await write(page, '/assignments', {
    enrollment_id: fixture.enrollmentId,
    title: 'Trình bày ý kiến trong cuộc họp',
    instructions: 'Viết ý kiến kèm hai lý do.',
    due_at: new Date(now + 86400000).toISOString(),
  });
  expect(assignment.status()).toBe(201);
  const task = (await assignment.json()) as { id: string };
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  const adminContext = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await context.newPage();
    await signIn(learner, fixture.student);
    const submitted = await write(
      learner,
      '/assignments/' + task.id + '/submission',
      {
        answer_text: 'Tôi đề nghị thống nhất nội dung trước cuộc họp.',
        answer_url: null,
        version: 0,
      },
      'PUT',
    );
    expect(submitted.status()).toBe(201);
    const submission = (await submitted.json()) as { id: string; version: number };
    expect(
      (
        await write(page, '/submissions/' + submission.id + '/reviews', {
          version: submission.version,
          score: 78,
          feedback: 'Có ý kiến rõ; cần bổ sung dẫn chứng.',
        })
      ).status(),
    ).toBe(200);
    for (let i = 0; i < 15; i++)
      expect(
        (
          await write(
            page,
            '/learning-plans/' + firstPlan.id + '/stage-progress/' + firstPlan.items[0]?.id,
            {
              version: i,
              status: 'in_progress',
              reason: 'Luyện nêu lý do trong buổi ' + (i + 1) + '.',
            },
            'PUT',
          )
        ).status(),
      ).toBe(200);
    const url = '/teacher/hoc-vien/lich-su?ho-so=' + fixture.enrollmentId;
    await page.goto(url);
    await expect(
      page.getByRole('heading', { name: 'Nhật ký thay đổi', exact: true }),
    ).toBeVisible();
    await expect(page.locator('.history-events > li')).toHaveCount(20);
    const eventIds = await page
      .locator('.history-events button')
      .evaluateAll((buttons) => buttons.map((button) => button.id));
    const listRequest = page.waitForRequest(
      (request) =>
        request.url().includes('/learning-history?') && request.url().includes('cursor='),
    );
    await page.getByRole('button', { name: 'Trang sau', exact: true }).click();
    const nextQuery = new URL((await listRequest).url()).searchParams;
    expect(nextQuery.get('from')).toBe(
      new Date(shiftDay(dateKey(), -29) + 'T00:00:00+07:00').toISOString(),
    );
    await expect(page.locator('.history-events > li')).toHaveCount(2);
    let detailFails = true;
    await page.route('**/api/v1/assignments/*/submission', (route) =>
      detailFails
        ? route.fulfill({
            status: 503,
            contentType: 'application/problem+json',
            body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }),
          })
        : route.continue(),
    );
    await expect(
      page.getByRole('heading', { name: 'Các thay đổi trong khoảng đã chọn', exact: true }),
    ).toBeFocused();
    await page.getByRole('button', { name: 'Trang trước', exact: true }).click();
    await expect(page.locator('.history-events > li')).toHaveCount(20);
    expect(
      await page
        .locator('.history-events button')
        .evaluateAll((buttons) => buttons.map((button) => button.id)),
    ).toEqual(eventIds);
    await page.getByLabel('Nội dung', { exact: true }).selectOption('submission');
    await page.getByRole('button', { name: 'Xem lịch sử', exact: true }).click();
    await expect(page.locator('.history-events > li')).toHaveCount(2);
    await page
      .getByRole('listitem', { name: 'Chấm bài nộp', exact: true })
      .getByRole('button', { name: 'Xem nội dung', exact: true })
      .click();
    const modal = page.getByRole('dialog', { name: 'Nội dung liên quan', exact: true });
    await expect(modal.getByRole('alert')).toBeVisible();
    detailFails = false;
    await modal.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await expect(
      modal.getByText('Có ý kiến rõ; cần bổ sung dẫn chứng.', { exact: true }),
    ).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Đóng', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(
      page
        .getByRole('listitem', { name: 'Chấm bài nộp', exact: true })
        .getByRole('button', { name: 'Xem nội dung', exact: true }),
    ).toBeFocused();
    await page.reload();
    await expect(page.getByLabel('Nội dung', { exact: true })).toHaveValue('submission');
    const admin = await adminContext.newPage();
    await signIn(admin, fixture.admin);
    await admin.goto(
      '/admin/lich-su?ho-so=' + fixture.enrollmentId + '&loai=assessment&noi-dung=' + first.id,
    );
    await expect(
      admin.getByRole('dialog').getByRole('region', { name: 'Kết quả đánh giá', exact: true }),
    ).toBeVisible();
    await expect(
      admin.getByRole('dialog').getByRole('button', { name: 'Sửa bản nháp', exact: true }),
    ).toHaveCount(0);
    expect(
      (
        await learner.request.get(
          '/api/v1/enrollments/' + fixture.enrollmentId + '/learning-history',
        )
      ).status(),
    ).toBe(403);
    const requests: string[] = [];
    learner.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith('/api/v1/enrollments/') && path.endsWith('/learning-history'))
        requests.push(request.url());
    });
    await learner.goto('/student/lo-trinh?ho-so=' + fixture.enrollmentId);
    await expect(
      learner.getByRole('region', { name: 'Tiến độ lộ trình', exact: true }),
    ).toBeVisible();
    const secondPlan = await publishedPlan(page, firstPlan);
    await learner.reload();
    await expect(learner.locator('option[value="' + firstPlan.id + '"]')).toHaveCount(1);
    await learner
      .getByLabel('Phiên bản lộ trình', { exact: true })
      .selectOption(firstPlan.id, { timeout: 5000 });
    await expect(learner.locator('.pill').filter({ hasText: 'Phiên bản trước' })).toBeVisible();
    await learner.reload();
    await expect(learner.getByLabel('Phiên bản lộ trình', { exact: true })).toHaveValue(
      firstPlan.id,
    );
    await learner.getByLabel('Phiên bản lộ trình', { exact: true }).selectOption(secondPlan.id);
    await learner.goto('/student/nang-luc?ho-so=' + fixture.enrollmentId);
    await expect(
      learner.getByRole('region', { name: 'Kết quả đánh giá', exact: true }),
    ).toBeVisible();
    await learner.goto('/student/lich-su-hoc?ho-so=' + fixture.enrollmentId);
    await expect(
      learner.getByText(
        'Chưa có buổi học đã kết thúc trong khoảng này. Bạn có thể chọn khoảng ngày khác.',
        { exact: true },
      ),
    ).toBeVisible();
    expect(requests).toEqual([]);
  } finally {
    await context.close();
    await adminContext.close();
  }
});
test('progress distinguishes no assessment, one assessment and real four-skill comparisons including corrections', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.teacher);
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await context.newPage();
    await signIn(learner, fixture.student);
    await learner.goto(path());
    await expect(
      learner.getByRole('heading', { name: 'Tiến bộ học tập', exact: true }),
    ).toBeVisible();
    await expect(
      learner.getByText('Chưa có kết quả đánh giá được công bố.', { exact: true }),
    ).toBeVisible();
    await assessment(page, [90, 90, 90, 90], false);
    await learner.reload();
    await expect(
      learner.getByText('Chưa có kết quả đánh giá được công bố.', { exact: true }),
    ).toBeVisible();
    const first = await assessment(page, [0, 50, 60, 100]);
    await learner.reload();
    await expect(
      learner.getByText(
        'Mới có một lần đánh giá. Cần thêm một lần đánh giá được công bố để so sánh.',
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      learner
        .getByRole('region', { name: 'Kỹ năng Nghe', exact: true })
        .getByText('0/100', { exact: true }),
    ).toHaveCount(2);
    await expect(learner.getByText('Chưa có so sánh', { exact: true })).toHaveCount(4);
    await clock(now + 60_000);
    const second = await assessment(page, [12.5, 40, 60, 95.25]);
    await learner.reload();
    await expect(learner.getByText('Tăng 12,5 điểm', { exact: true })).toBeVisible();
    await expect(learner.getByText('Giảm 10 điểm', { exact: true })).toBeVisible();
    await expect(learner.getByText('Không đổi', { exact: true })).toBeVisible();
    await expect(learner.getByText('Giảm 4,75 điểm', { exact: true })).toBeVisible();
    const corrected = await write(page, '/assessments/' + second.id + '/corrections', {
      reason: 'Đối chiếu lại phiếu chấm nghe.',
      scores: ['listening', 'speaking', 'reading', 'writing'].map((skill, i) => ({
        skill,
        score: [15, 40, 60, 95.25][i],
      })),
      comment: 'Đã đối chiếu phiếu chấm.',
    });
    expect(corrected.status()).toBe(201);
    const correction = (await corrected.json()) as { id: string; version: number };
    await learner.reload();
    await expect(learner.getByText('Tăng 12,5 điểm', { exact: true })).toBeVisible();
    expect(
      (
        await write(page, '/assessments/' + correction.id + '/publications', {
          version: correction.version,
        })
      ).status(),
    ).toBe(200);
    await learner.reload();
    await expect(learner.getByText('Tăng 15 điểm', { exact: true })).toBeVisible();
    const data = (await (
      await learner.request.get('/api/v1/enrollments/' + fixture.enrollmentId + '/progress')
    ).json()) as Output<'/api/v1/enrollments/{id}/progress'>;
    expect(data.baseline?.id).toBe(first.id);
    expect(data.latest?.id).toBe(correction.id);
    expect(data.skills.map((row) => row.delta)).toEqual([15, -10, 0, -4.75]);
    await page.goto('/teacher/hoc-vien/tien-bo?ho-so=' + fixture.enrollmentId);
    await expect(
      page.getByText('Nguyễn Hà · Tiếng Anh trong công việc', { exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Tăng 15 điểm', { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('progress, history and related dialogs remain readable and keyboard accessible at five widths', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.admin);
  const lesson = await bookLesson(page);
  const teacherContext = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  const studentContext = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  const folder = resolve(import.meta.dirname, '../../../docs/design/phase7-qa');
  await mkdir(folder, { recursive: true });
  try {
    const mentor = await teacherContext.newPage();
    await signIn(mentor, fixture.teacher);
    await assessment(mentor, [0, 45, 62, 50]);
    await clock(now + 60000);
    await assessment(mentor, [15, 40, 62, 78.5]);
    const plan = await publishedPlan(mentor);
    expect(
      (
        await write(
          mentor,
          '/learning-plans/' + plan.id + '/stage-progress/' + plan.items[0]?.id,
          {
            version: 0,
            status: 'in_progress',
            reason: 'Nêu được ý kiến; cần chọn dẫn chứng sát với câu hỏi và trả lời rõ ý. '
              .repeat(12)
              .trim(),
          },
          'PUT',
        )
      ).status(),
    ).toBe(200);
    const current = await publishedPlan(mentor, plan);
    await clock(now + 4 * 3600000);
    expect(
      (
        await write(mentor, '/lessons/' + lesson.id + '/completions', {
          version: lesson.version,
          attendance: 'attended',
          summary: 'Đã luyện trình bày ý kiến và trả lời câu hỏi tiếp nối.',
        })
      ).status(),
    ).toBe(200);
    const learner = await studentContext.newPage();
    await signIn(learner, fixture.student);
    for (const width of [1440, 1024, 768, 390, 320]) {
      const viewport = { width, height: width <= 390 ? 844 : 1024 };
      await learner.setViewportSize(viewport);
      await mentor.setViewportSize(viewport);
      await learner.emulateMedia({ reducedMotion: 'reduce' });
      await mentor.emulateMedia({ reducedMotion: 'reduce' });
      await learner.goto(path());
      await expect(
        learner
          .getByRole('navigation', { name: 'Điều hướng chính', exact: true })
          .getByRole('link', { name: 'Lộ trình', exact: true }),
      ).toHaveAttribute('aria-current', 'page');
      await expect(learner.getByText('Tăng 15 điểm', { exact: true })).toBeVisible();
      expect(
        await learner.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
      expect(
        await learner
          .locator('.learning-links a, .learning-measurements a')
          .evaluateAll((elements) =>
            elements.every((element) => element.getBoundingClientRect().height >= 44),
          ),
      ).toBe(true);
      await learner.screenshot({
        path: resolve(folder, 'student-progress-' + width + '.png'),
        fullPage: true,
      });
      await mentor.goto('/teacher/hoc-vien/lich-su?ho-so=' + fixture.enrollmentId);
      await expect(
        mentor.getByText('Nguyễn Hà · Tiếng Anh trong công việc', { exact: true }),
      ).toBeVisible();
      await expect(
        mentor.getByRole('listitem', { name: 'Công bố lộ trình', exact: true }),
      ).toHaveCount(2);
      expect(
        await mentor.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
      await mentor.screenshot({
        path: resolve(folder, 'teacher-history-' + width + '.png'),
        fullPage: true,
      });
      const open = mentor
        .getByRole('listitem', { name: 'Cập nhật trạng thái mục tiêu', exact: true })
        .getByRole('button', { name: 'Xem nội dung', exact: true });
      await open.focus();
      await mentor.keyboard.press('Enter');
      const modal = mentor.getByRole('dialog', { name: 'Nội dung liên quan', exact: true });
      await expect(
        modal.getByRole('region', { name: 'Tiến độ lộ trình', exact: true }),
      ).toBeVisible();
      expect(await modal.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
      await expect(modal.getByRole('button', { name: 'Đóng', exact: true })).toBeFocused();
      expect(
        await modal
          .getByRole('button', { name: 'Đóng', exact: true })
          .evaluate((element) => getComputedStyle(element).transitionDuration),
      ).toMatch(/^0(?:s|ms)(?:, 0(?:s|ms))*$/);
      await mentor.screenshot({
        path: resolve(folder, 'history-detail-' + width + '.png'),
        fullPage: false,
      });
      await mentor.keyboard.press('Escape');
      await expect(open).toBeFocused();
      const day = dateKey(lesson.starts_at);
      await learner.goto(
        '/student/lich-su-hoc?ho-so=' + fixture.enrollmentId + '&tu=' + day + '&den=' + day,
      );
      await expect(learner.getByRole('link', { name: 'Xem buổi học', exact: true })).toBeVisible();
      expect(
        await learner.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
      await learner.screenshot({
        path: resolve(folder, 'student-journal-' + width + '.png'),
        fullPage: true,
      });
      const from = learner.getByLabel('Từ ngày', { exact: true });
      await from.focus();
      for (
        let step = 0;
        step < 5 &&
        !(await learner
          .getByLabel('Đến ngày', { exact: true })
          .evaluate((element) => element === document.activeElement));
        step++
      )
        await learner.keyboard.press('Tab');
      await expect(learner.getByLabel('Đến ngày', { exact: true })).toBeFocused();
      for (
        let step = 0;
        step < 5 &&
        !(await learner
          .getByRole('button', { name: 'Xem lịch sử', exact: true })
          .evaluate((element) => element === document.activeElement));
        step++
      )
        await learner.keyboard.press('Tab');
      await expect(learner.getByRole('button', { name: 'Xem lịch sử', exact: true })).toBeFocused();
      await learner.keyboard.press('Enter');
      await expect(
        learner.getByRole('heading', { name: 'Buổi học trong khoảng đã chọn', exact: true }),
      ).toBeFocused();
      await learner.goto(
        '/student/lo-trinh?ho-so=' + fixture.enrollmentId + '&lo-trinh=' + plan.id,
      );
      await expect(learner.getByLabel('Phiên bản lộ trình', { exact: true })).toHaveValue(plan.id);
      await expect(learner.locator('option[value="' + current.id + '"]')).toHaveCount(1);
      expect(
        await learner.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
      await learner.screenshot({
        path: resolve(folder, 'student-plan-history-' + width + '.png'),
        fullPage: true,
      });
    }
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 1024 });
      await page.goto('/admin/tien-bo?ho-so=' + fixture.enrollmentId);
      await expect(
        page.locator('p', { hasText: /^Nguyễn Hà · Tiếng Anh trong công việc$/ }),
      ).toBeVisible();
      await expect(page.getByText('Tăng 15 điểm', { exact: true })).toBeVisible();
      await expect(
        page
          .getByRole('navigation', { name: 'Điều hướng chính', exact: true })
          .getByRole('link', { name: 'Hồ sơ học', exact: true }),
      ).toHaveAttribute('aria-current', 'page');
      await page.screenshot({
        path: resolve(folder, 'admin-progress-' + width + '.png'),
        fullPage: true,
      });
      await page.getByRole('link', { name: 'Xem kết quả đánh giá', exact: true }).last().click();
      await expect(
        page.getByRole('dialog').getByRole('region', { name: 'Kết quả đánh giá', exact: true }),
      ).toBeVisible();
    }
  } finally {
    await teacherContext.close();
    await studentContext.close();
  }
});
