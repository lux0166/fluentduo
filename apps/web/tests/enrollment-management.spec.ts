import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import type { Enrollment, Lesson, Output, Plan } from '../src/api';
import { learningFixture, required, signIn as login, write } from './learning-fixture';
import type { Account } from './learning-fixture';
let fixture: Awaited<ReturnType<typeof learningFixture>>;
let now: number;
async function signIn(page: Page, account: Account) {
  await page.context().clearCookies();
  await login(page, account);
}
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

const adminPath = () => '/admin?ho-so=' + fixture.enrollmentId;
const profilePath = () => '/students/' + fixture.student.id;

test('multiple edited enrollments keep their confirmed states when switching the selected record', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  const first = await enrollment(page);
  const response = await write(page, '/enrollments', {
    student_id: fixture.stranger.id,
    mentor_id: fixture.teacher.id,
    course_id: first.course_id,
  });
  expect(response.status()).toBe(201);
  const second = (await response.json()) as Enrollment;
  await page.goto('/admin/ho-so');
  const selection = page.getByLabel('Hồ sơ học', { exact: true });
  await expect(selection).toHaveValue(second.id);
  const optionLabels = await selection.locator('option').allTextContents();
  expect(
    optionLabels.some((label) => label.includes('Lê Hoa · ' + first.course_title_snapshot)),
  ).toBe(true);
  expect(
    optionLabels.some((label) => label.includes('Nguyễn Hà · ' + first.course_title_snapshot)),
  ).toBe(true);
  let form = await openStatus(page, 'paused');
  await form.getByRole('button', { name: 'Lưu trạng thái hồ sơ', exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp('ho-so=' + second.id));
  await selection.selectOption(first.id);
  form = await openStatus(page, 'paused');
  await form.getByRole('button', { name: 'Lưu trạng thái hồ sơ', exact: true }).click();
  await expect(form).toHaveCount(0);
  await selection.selectOption(second.id);
  await expect(page.locator('.record-management .pill')).toHaveText('Tạm dừng');
  await selection.selectOption(first.id);
  await expect(page.locator('.record-management .pill')).toHaveText('Tạm dừng');
});
async function enrollment(page: Page) {
  const result = await page.request.get('/api/v1/enrollments?student_id=' + fixture.student.id);
  expect(result.status()).toBe(200);
  const row = ((await result.json()) as Output<'/api/v1/enrollments'>).items.find(
    (row) => row.id === fixture.enrollmentId,
  );
  if (!row) throw new Error('Missing enrollment fixture');
  return row;
}
async function profile(page: Page) {
  const result = await page.request.get('/api/v1' + profilePath());
  expect(result.status()).toBe(200);
  return (await result.json()) as Output<'/api/v1/students/{id}'>;
}
async function book(page: Page) {
  const payment = await write(page, '/payment-records', {
    enrollment_id: fixture.enrollmentId,
    amount_vnd: 600000,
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
        reason: 'Đã nhận học phí.',
      })
    ).status(),
  ).toBe(200);
  const starts_at = new Date(now + 3 * 3600000).toISOString();
  const available = await write(page, '/teacher-availabilities', {
    teacher_id: fixture.teacher.id,
    starts_at,
    ends_at: new Date(now + 8 * 3600000).toISOString(),
  });
  expect(available.status()).toBe(201);
  const slot = (await available.json()) as { id: string };
  const lesson = await write(page, '/lessons', {
    enrollment_id: fixture.enrollmentId,
    availability_id: slot.id,
    starts_at,
  });
  expect(lesson.status()).toBe(201);
  return (await lesson.json()) as Lesson;
}
async function openStatus(page: Page, status: Enrollment['status']) {
  await page.getByRole('button', { name: 'Cập nhật trạng thái hồ sơ', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Cập nhật trạng thái hồ sơ', exact: true });
  await form.getByLabel('Trạng thái mới', { exact: true }).selectOption(status);
  await form
    .getByLabel('Lý do thay đổi', { exact: true })
    .fill('Điều chỉnh theo nhu cầu học viên.');
  return form;
}
async function openProfile(page: Page) {
  await page.getByRole('button', { name: 'Sửa thông tin học viên', exact: true }).click();
  return page.getByRole('dialog', { name: 'Sửa thông tin học viên', exact: true });
}

test('handover preserves the booked teacher, ledger and course snapshot while moving mentor access', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.admin);
  const lesson = await book(page),
    before = await enrollment(page);
  const ledger = (await (
    await page.request.get('/api/v1/enrollments/' + fixture.enrollmentId + '/credit-ledger')
  ).json()) as Output<'/api/v1/enrollments/{id}/credit-ledger'>;
  await page.goto(adminPath());
  await page.getByRole('button', { name: 'Đổi giáo viên phụ trách', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Đổi giáo viên phụ trách', exact: true });
  await form.getByLabel('Giáo viên phụ trách mới').selectOption(fixture.outsider.id);
  await form.getByLabel('Lý do thay đổi').fill('Bàn giao người phụ trách lộ trình.');
  await form.getByRole('button', { name: 'Lưu giáo viên phụ trách', exact: true }).click();
  await expect(form).toHaveCount(0);
  const after = await enrollment(page);
  expect(after).toEqual({ ...before, mentor_id: fixture.outsider.id, version: before.version + 1 });
  expect(
    ((await (await page.request.get('/api/v1/lessons/' + lesson.id)).json()) as Lesson).teacher_id,
  ).toBe(fixture.teacher.id);
  expect(
    (
      (await (
        await page.request.get('/api/v1/enrollments/' + fixture.enrollmentId + '/credit-ledger')
      ).json()) as typeof ledger
    ).totals,
  ).toEqual(ledger.totals);
  const teaching = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const teacher = await teaching.newPage();
    await signIn(teacher, fixture.teacher);
    await teacher.goto('/teacher/buoi-hoc/' + lesson.id);
    await expect(
      teacher.getByRole('heading', { name: 'Chi tiết buổi học', exact: true }),
    ).toBeVisible();
    const oldRows = (await (
      await teacher.request.get('/api/v1/enrollments')
    ).json()) as Output<'/api/v1/enrollments'>;
    expect(oldRows.items.some((row) => row.id === fixture.enrollmentId)).toBe(false);
    await clock(now + 4 * 3600000);
    expect(
      (
        await write(teacher, '/lessons/' + lesson.id + '/completions', {
          version: lesson.version,
          attendance: 'attended',
          summary: 'Đã luyện hội thoại theo mục tiêu buổi học.',
        })
      ).status(),
    ).toBe(200);
    await signIn(teacher, fixture.outsider);
    await teacher.goto('/teacher/hoc-vien?ho-so=' + fixture.enrollmentId);
    await expect(teacher.getByRole('button', { name: 'Tạo lộ trình', exact: true })).toBeVisible();
    const readLesson = await teacher.request.get('/api/v1/lessons/' + lesson.id);
    expect(readLesson.status()).toBe(200);
    expect(((await readLesson.json()) as Lesson).meeting_url).toBeNull();
    expect((await teacher.request.get('/api/v1/lessons/' + lesson.id + '/notes')).status()).toBe(
      200,
    );
  } finally {
    await teaching.close();
  }
});

test('pausing keeps a scheduled lesson, closing is rejected until settlement, and closed profiles can reopen', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.admin);
  const lesson = await book(page);
  await page.goto(adminPath());
  let form = await openStatus(page, 'closed');
  await expect(form.getByText(/Chỉ có thể kết thúc hồ sơ khi không còn buổi đã đặt/)).toBeVisible();
  await form.getByRole('button', { name: 'Lưu trạng thái hồ sơ', exact: true }).click();
  await expect(form.getByRole('alert')).toHaveText(/còn buổi đã đặt hoặc buổi đang giữ chỗ/);
  await expect(form.getByLabel('Trạng thái mới')).toBeFocused();
  await form.getByLabel('Đóng', { exact: true }).click();
  form = await openStatus(page, 'paused');
  await expect(form.getByText(/Các buổi đã đặt vẫn được giữ/)).toBeVisible();
  await form.getByRole('button', { name: 'Lưu trạng thái hồ sơ', exact: true }).click();
  await expect(form).toHaveCount(0);
  expect((await enrollment(page)).status).toBe('paused');
  const learnerContext = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await learnerContext.newPage();
    await signIn(learner, fixture.student);
    expect(
      (
        await write(learner, '/lessons', {
          enrollment_id: fixture.enrollmentId,
          availability_id: lesson.availability_id,
          starts_at: new Date(now + 5 * 3600000).toISOString(),
        })
      ).status(),
    ).toBe(409);
    await learner.goto('/student/lich-hoc?ho-so=' + fixture.enrollmentId + '&dat=1');
    await expect(
      learner.getByText(
        'Hồ sơ đang tạm dừng hoặc đã kết thúc. Liên hệ quản trị nếu bạn muốn đặt thêm buổi học.',
        { exact: true },
      ),
    ).toBeVisible();
    const booked = (await (
      await learner.request.get('/api/v1/lessons/' + lesson.id)
    ).json()) as Lesson;
    expect(booked.status).toBe('scheduled');
    expect(booked.teacher_id).toBe(fixture.teacher.id);
    await clock(now + 4 * 3600000);
    await signIn(learner, fixture.teacher);
    expect(
      (
        await write(learner, '/lessons/' + lesson.id + '/completions', {
          version: lesson.version,
          attendance: 'attended',
          summary: 'Hoàn tất buổi đã đặt trước khi tạm dừng.',
        })
      ).status(),
    ).toBe(200);
  } finally {
    await learnerContext.close();
  }
  form = await openStatus(page, 'closed');
  await form.getByRole('button', { name: 'Lưu trạng thái hồ sơ', exact: true }).click();
  await expect(form).toHaveCount(0);
  expect((await enrollment(page)).status).toBe('closed');
  await page.reload();
  await expect(page.locator('.record-management .pill')).toHaveText('Đã kết thúc');
  form = await openStatus(page, 'active');
  await form.getByRole('button', { name: 'Lưu trạng thái hồ sơ', exact: true }).click();
  await expect(form).toHaveCount(0);
  expect((await enrollment(page)).status).toBe('active');
  const ledger = (await (
    await page.request.get('/api/v1/enrollments/' + fixture.enrollmentId + '/credit-ledger')
  ).json()) as Output<'/api/v1/enrollments/{id}/credit-ledger'>;
  expect(ledger.totals).toEqual({ available: 1, reserved: 0, consumed: 1 });
});

test('enrollment conflicts preserve the draft and only the chosen field is changed after explicit comparison', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  await page.goto(adminPath());
  await page.getByRole('button', { name: 'Đổi giáo viên phụ trách', exact: true }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Giáo viên phụ trách mới').selectOption(fixture.outsider.id);
  await form.getByLabel('Lý do thay đổi').fill('Giữ lý do đang nhập khi xung đột.');
  const before = await enrollment(page);
  expect(
    (
      await write(
        page,
        '/enrollments/' + fixture.enrollmentId,
        { version: before.version, status: 'paused', reason: 'Tạm dừng từ phiên khác.' },
        'PATCH',
      )
    ).status(),
  ).toBe(200);
  await form.getByRole('button', { name: 'Lưu giáo viên phụ trách', exact: true }).click();
  await expect(
    form.getByRole('region', { name: 'Đối chiếu thông tin', exact: true }),
  ).toBeVisible();
  await expect(form.getByLabel('Lý do thay đổi')).toHaveValue('Giữ lý do đang nhập khi xung đột.');
  await expect(
    form.getByRole('button', { name: 'Lưu giáo viên phụ trách', exact: true }),
  ).toBeDisabled();
  await form.getByRole('button', { name: 'Giữ nội dung đang nhập', exact: true }).click();
  await form.getByRole('button', { name: 'Lưu giáo viên phụ trách', exact: true }).click();
  await expect(form).toHaveCount(0);
  const after = await enrollment(page);
  expect(after.status).toBe('paused');
  expect(after.mentor_id).toBe(fixture.outsider.id);
  expect(after.version).toBe(before.version + 2);
});

test('a newly blocked mentor cannot be assigned and a status-only update does not resend an existing blocked mentor', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  await page.goto(adminPath());
  await page.getByRole('button', { name: 'Đổi giáo viên phụ trách', exact: true }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Giáo viên phụ trách mới').selectOption(fixture.outsider.id);
  await form.getByLabel('Lý do thay đổi').fill('Chờ kiểm tra giáo viên.');
  const users = (await (
    await page.request.get('/api/v1/users?role=teacher&limit=100')
  ).json()) as Output<'/api/v1/users'>;
  for (const id of [fixture.outsider.id, fixture.teacher.id]) {
    const user = users.items.find((row) => row.id === id);
    if (!user) throw new Error('Missing teacher');
    expect(
      (
        await write(page, '/users/' + id, { version: user.version, status: 'blocked' }, 'PATCH')
      ).status(),
    ).toBe(200);
  }
  await form.getByRole('button', { name: 'Lưu giáo viên phụ trách', exact: true }).click();
  await expect(form.getByRole('alert')).toHaveText(/không còn nhận phân công/);
  await expect(form.getByLabel('Lý do thay đổi')).toHaveValue('Chờ kiểm tra giáo viên.');
  await form.getByLabel('Đóng', { exact: true }).click();
  const status = await openStatus(page, 'paused');
  const response = page.waitForRequest(
    (req) => req.url().includes('/api/v1/enrollments/') && req.method() === 'PATCH',
  );
  await status.getByRole('button', { name: 'Lưu trạng thái hồ sơ', exact: true }).click();
  expect((await response).postDataJSON()).not.toHaveProperty('mentor_id');
  await expect(status).toHaveCount(0);
  expect((await enrollment(page)).status).toBe('paused');
});

for (const delivered of [true, false])
  test(`uncertain enrollment PATCH (${delivered ? 'saved' : 'unsent'}) uses reads and an explicit versioned retry`, async ({
    page,
  }) => {
    await signIn(page, fixture.admin);
    const before = await enrollment(page);
    await page.goto(adminPath());
    const form = await openStatus(page, 'paused');
    let patches = 0,
      failRead = true;
    await page.route('**/api/v1/enrollments/' + fixture.enrollmentId, async (route) => {
      patches++;
      if (delivered) expect((await route.fetch()).status()).toBe(200);
      await route.abort('failed');
    });
    await form.getByRole('button', { name: 'Lưu trạng thái hồ sơ', exact: true }).click();
    await expect(form.getByRole('button', { name: 'Kiểm tra kết quả', exact: true })).toBeEnabled();
    await expect(form.getByLabel('Trạng thái mới')).toBeDisabled();
    await page.route('**/api/v1/enrollments?*', (route) =>
      failRead ? route.abort('failed') : route.continue(),
    );
    await form.getByRole('button', { name: 'Kiểm tra kết quả', exact: true }).click();
    await expect(form.getByRole('alert')).toBeVisible();
    expect(patches).toBe(1);
    failRead = false;
    await form.getByRole('button', { name: 'Kiểm tra kết quả', exact: true }).click();
    if (!delivered) {
      await expect(
        form.getByRole('button', { name: 'Giữ nội dung đang nhập', exact: true }),
      ).toBeEnabled();
      await form.getByRole('button', { name: 'Giữ nội dung đang nhập', exact: true }).click();
      await page.unroute('**/api/v1/enrollments/' + fixture.enrollmentId);
      await form.getByRole('button', { name: 'Lưu trạng thái hồ sơ', exact: true }).click();
    }
    await expect(form).toHaveCount(0);
    const after = await enrollment(page);
    expect(after.version).toBe(before.version + 1);
    expect(after.status).toBe('paused');
    expect(patches).toBe(1);
  });

test('a delayed reconciliation cannot navigate back to an enrollment after the admin leaves the screen', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  await page.getByRole('link', { name: 'Khóa học', exact: true }).click();
  await page.getByRole('link', { name: 'Hồ sơ học', exact: true }).click();
  const form = await openStatus(page, 'paused');
  await page.route('**/api/v1/enrollments/' + fixture.enrollmentId, async (route) => {
    expect((await route.fetch()).status()).toBe(200);
    await route.abort('failed');
  });
  await form.getByRole('button', { name: 'Lưu trạng thái hồ sơ', exact: true }).click();
  await expect(form.getByRole('button', { name: 'Kiểm tra kết quả', exact: true })).toBeEnabled();
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/enrollments?*', async (route) => {
    if (new URL(route.request().url()).searchParams.has('student_id')) await gate;
    await route.continue();
  });
  const sent = page.waitForRequest(
    (req) =>
      new URL(req.url()).pathname === '/api/v1/enrollments' &&
      new URL(req.url()).searchParams.has('student_id'),
  );
  await form.getByRole('button', { name: 'Kiểm tra kết quả', exact: true }).click();
  await sent;
  try {
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/khoa-hoc$/);
    const read = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === '/api/v1/enrollments' &&
        new URL(res.url()).searchParams.has('student_id'),
    );
    release();
    await (await read).finished();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await expect(page).toHaveURL(/\/admin\/khoa-hoc$/);
    await page.getByRole('link', { name: 'Hồ sơ học', exact: true }).click();
    await page.getByLabel('Hồ sơ học', { exact: true }).selectOption(fixture.enrollmentId);
    await expect(page.locator('.record-management .pill')).toHaveText('Tạm dừng');
  } finally {
    release();
  }
});

test('owner and admin update profile while teachers see only educational data and the published plan stays immutable', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.teacher);
  const created = await write(page, '/enrollments/' + fixture.enrollmentId + '/learning-plans', {
    goal: 'Mục tiêu lộ trình đã công bố.',
    base_plan_id: null,
    base_version: 0,
    items: [
      {
        skill: 'speaking',
        objective: 'Trình bày ý kiến rõ ràng.',
        target_score: null,
        target_date: null,
      },
    ],
  });
  expect(created.status()).toBe(201);
  const draft = (await created.json()) as Plan;
  const publication = await write(page, '/learning-plans/' + draft.id + '/publications', {
    version: draft.version,
  });
  expect(publication.status()).toBe(200);
  const published = (await publication.json()) as Plan;
  await signIn(page, fixture.admin);
  await page.goto(adminPath());
  let form = await openProfile(page);
  await form
    .getByLabel('Thông tin liên hệ', { exact: true })
    .fill('Liên hệ riêng của học viên: 0901234567.');
  await form
    .getByLabel('Mục tiêu học', { exact: true })
    .fill('Luyện trả lời phỏng vấn bằng tiếng Anh.');
  await form.getByRole('button', { name: 'Lưu thông tin học viên', exact: true }).click();
  await expect(form).toHaveCount(0);
  const learnerContext = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await learnerContext.newPage();
    await signIn(learner, fixture.student);
    await learner.goto('/student/ho-so');
    await expect(
      learner.getByText('Liên hệ riêng của học viên: 0901234567.', { exact: true }),
    ).toBeVisible();
    form = await openProfile(learner);
    await form
      .getByLabel('Mục tiêu học', { exact: true })
      .fill('Luyện giới thiệu kinh nghiệm trong phỏng vấn.');
    await form.getByRole('button', { name: 'Lưu thông tin học viên', exact: true }).click();
    await expect(form).toHaveCount(0);
    await learner.reload();
    await expect(
      learner.getByText('Luyện giới thiệu kinh nghiệm trong phỏng vấn.', { exact: true }),
    ).toBeVisible();
    const plans = (await (
      await learner.request.get('/api/v1/enrollments/' + fixture.enrollmentId + '/learning-plans')
    ).json()) as Output<'/api/v1/enrollments/{id}/learning-plans'>;
    expect(plans).toEqual({ items: [published], next_cursor: null });
    await signIn(learner, fixture.stranger);
    expect(
      (
        await write(learner, profilePath(), { version: 1, contact: 'Không được ghi.' }, 'PATCH')
      ).status(),
    ).toBe(404);
    expect(
      (
        await write(
          learner,
          '/enrollments/' + fixture.enrollmentId,
          { version: 1, status: 'paused', reason: 'Không có quyền.' },
          'PATCH',
        )
      ).status(),
    ).toBe(403);
  } finally {
    await learnerContext.close();
  }
  await signIn(page, fixture.teacher);
  await page.goto('/teacher/hoc-vien?ho-so=' + fixture.enrollmentId);
  const read = await profile(page);
  expect(read.contact).toBeNull();
  expect(read.target_description).toBe('Luyện giới thiệu kinh nghiệm trong phỏng vấn.');
  await expect(
    page
      .getByRole('region', { name: 'Thông tin học viên', exact: true })
      .getByText(read.target_description, { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('Liên hệ riêng của học viên: 0901234567.', { exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText('Thông tin liên hệ', { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Sửa thông tin học viên', exact: true }),
  ).toHaveCount(0);
  expect(
    (
      await write(
        page,
        profilePath(),
        { version: read.version, contact: 'Không được ghi.' },
        'PATCH',
      )
    ).status(),
  ).toBe(404);
});

test('profile conflicts retain local text, can load the current version and accept explicit clearing of optional fields', async ({
  page,
}) => {
  await signIn(page, fixture.student);
  await page.goto('/student/ho-so');
  const form = await openProfile(page),
    before = await profile(page);
  await form.getByLabel('Mục tiêu học', { exact: true }).fill('Mục tiêu đang nhập phải được giữ.');
  expect(
    (
      await write(
        page,
        profilePath(),
        {
          version: before.version,
          contact: 'Cách liên hệ mới từ phiên khác.',
          target_description: 'Mục tiêu từ phiên khác.',
        },
        'PATCH',
      )
    ).status(),
  ).toBe(200);
  await form.getByRole('button', { name: 'Lưu thông tin học viên', exact: true }).click();
  await expect(
    form
      .getByRole('region', { name: 'Đối chiếu thông tin', exact: true })
      .getByText('Cách liên hệ mới từ phiên khác.', { exact: true }),
  ).toBeVisible();
  await expect(form.getByLabel('Mục tiêu học', { exact: true })).toHaveValue(
    'Mục tiêu đang nhập phải được giữ.',
  );
  await form.getByRole('button', { name: 'Dùng thông tin đã lưu', exact: true }).click();
  await expect(form.getByLabel('Mục tiêu học', { exact: true })).toHaveValue(
    'Mục tiêu từ phiên khác.',
  );
  await form.getByLabel('Thông tin liên hệ', { exact: true }).fill('');
  await form.getByLabel('Mục tiêu học', { exact: true }).fill('');
  await form.getByRole('button', { name: 'Lưu thông tin học viên', exact: true }).click();
  await expect(form).toHaveCount(0);
  const after = await profile(page);
  expect(after.contact).toBeNull();
  expect(after.target_description).toBe('');
  expect(after.version).toBe(before.version + 2);
});

for (const delivered of [true, false])
  test(`uncertain profile PATCH (${delivered ? 'saved' : 'unsent'}) never replays and preserves the entered goal`, async ({
    page,
  }) => {
    await signIn(page, fixture.student);
    await page.goto('/student/ho-so');
    const before = await profile(page),
      form = await openProfile(page);
    await form
      .getByLabel('Mục tiêu học', { exact: true })
      .fill('Luyện phát âm và trình bày ý kiến.');
    let patches = 0;
    await page.route('**/api/v1' + profilePath(), async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue();
      patches++;
      if (delivered) expect((await route.fetch()).status()).toBe(200);
      await route.abort('failed');
    });
    await form.getByRole('button', { name: 'Lưu thông tin học viên', exact: true }).click();
    await expect(form.getByLabel('Mục tiêu học', { exact: true })).toBeDisabled();
    await form.getByRole('button', { name: 'Kiểm tra kết quả', exact: true }).click();
    if (!delivered) {
      await expect(form.getByLabel('Mục tiêu học', { exact: true })).toHaveValue(
        'Luyện phát âm và trình bày ý kiến.',
      );
      await form.getByRole('button', { name: 'Giữ nội dung đang nhập', exact: true }).click();
      await page.unroute('**/api/v1' + profilePath());
      await form.getByRole('button', { name: 'Lưu thông tin học viên', exact: true }).click();
    }
    await expect(form).toHaveCount(0);
    expect(patches).toBe(1);
    const after = await profile(page);
    expect(after.version).toBe(before.version + 1);
    expect(after.target_description).toBe('Luyện phát âm và trình bày ý kiến.');
  });

test('field validation preserves content, read retries recover, and expiry clears editable private data', async ({
  page,
}) => {
  await signIn(page, fixture.student);
  let fail = true;
  await page.route('**/api/v1' + profilePath(), (route) =>
    fail
      ? route.fulfill({
          status: 503,
          contentType: 'application/problem+json',
          body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }),
        })
      : route.continue(),
  );
  await page.goto('/student/ho-so');
  await expect(page.getByRole('alert')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Thông tin học viên', exact: true }),
  ).toBeFocused();
  const form = await openProfile(page);
  await form.getByRole('button', { name: 'Lưu thông tin học viên', exact: true }).click();
  await expect(form.getByRole('alert')).toHaveText(/Thông tin chưa thay đổi/);
  await form.getByLabel('Mục tiêu học', { exact: true }).fill('Nội dung khi server từ chối.');
  await page.route('**/api/v1' + profilePath(), (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({
          status: 422,
          contentType: 'application/problem+json',
          body: JSON.stringify({
            code: 'VALIDATION_FAILED',
            errors: [{ path: ['target_description'], code: 'too_big' }],
          }),
        })
      : route.continue(),
  );
  await form.getByRole('button', { name: 'Lưu thông tin học viên', exact: true }).click();
  await expect(form.getByLabel('Mục tiêu học', { exact: true })).toBeFocused();
  await expect(form.getByLabel('Mục tiêu học', { exact: true })).toHaveValue(
    'Nội dung khi server từ chối.',
  );
  await page.unroute('**/api/v1' + profilePath());
  const record = await profile(page);
  expect(
    (
      await write(
        page,
        profilePath(),
        { version: record.version, contact: 'x'.repeat(301) },
        'PATCH',
      )
    ).status(),
  ).toBe(422);
  expect(
    (
      await write(
        page,
        profilePath(),
        { version: record.version, target_description: 'x'.repeat(2001) },
        'PATCH',
      )
    ).status(),
  ).toBe(422);
  await clock(now + 13 * 3600000);
  await form.getByRole('button', { name: 'Lưu thông tin học viên', exact: true }).click();
  await expect(page).toHaveURL(/\/dang-nhap$/);
  await expect(page.getByLabel('Thông tin liên hệ', { exact: true })).toHaveCount(0);
});

test('a lost profile response followed by a different saved goal requires comparison before replacing anything', async ({
  page,
}) => {
  await signIn(page, fixture.student);
  await page.goto('/student/ho-so');
  const form = await openProfile(page);
  const before = await profile(page);
  await form.getByLabel('Mục tiêu học', { exact: true }).fill('Mục tiêu chưa được đối chiếu.');
  await page.route('**/api/v1' + profilePath(), async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    const sent = await route.fetch();
    expect(sent.status()).toBe(200);
    const saved = (await sent.json()) as Output<'/api/v1/students/{id}'>;
    expect(
      (
        await write(
          page,
          profilePath(),
          { version: saved.version, target_description: 'Mục tiêu mới hơn từ phiên khác.' },
          'PATCH',
        )
      ).status(),
    ).toBe(200);
    await route.abort('failed');
  });
  await form.getByRole('button', { name: 'Lưu thông tin học viên', exact: true }).click();
  await form.getByRole('button', { name: 'Kiểm tra kết quả', exact: true }).click();
  const comparison = form.getByRole('region', { name: 'Đối chiếu thông tin', exact: true });
  await expect(
    comparison.getByText('Mục tiêu mới hơn từ phiên khác.', { exact: true }),
  ).toBeVisible();
  await expect(form.getByLabel('Mục tiêu học', { exact: true })).toHaveValue(
    'Mục tiêu chưa được đối chiếu.',
  );
  await expect(
    form.getByRole('button', { name: 'Lưu thông tin học viên', exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByText('Đã cập nhật thông tin học viên. Lộ trình đã công bố giữ nguyên.', {
      exact: true,
    }),
  ).toHaveCount(0);
  expect((await profile(page)).version).toBe(before.version + 2);
  await form.getByRole('button', { name: 'Giữ nội dung đang nhập', exact: true }).click();
  await page.unroute('**/api/v1' + profilePath());
  await form.getByRole('button', { name: 'Lưu thông tin học viên', exact: true }).click();
  await expect(form).toHaveCount(0);
  const after = await profile(page);
  expect(after.target_description).toBe('Mục tiêu chưa được đối chiếu.');
  expect(after.version).toBe(before.version + 3);
});

for (const width of [1440, 1024, 768, 390, 320])
  test(`management forms follow the design system at ${width}px with keyboard focus and reduced motion`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 1024 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await signIn(page, fixture.admin);
    await page.goto(adminPath());
    const directory = resolve(import.meta.dirname, '../../../.data/phase10-visual');
    await mkdir(directory, { recursive: true });
    const status = await openStatus(page, 'closed');
    await status.getByLabel('Lý do thay đổi').focus();
    await expect(status.getByLabel('Lý do thay đổi')).toBeInViewport();
    await page.screenshot({ path: resolve(directory, 'status-' + width + '.png') });
    const record = await enrollment(page);
    expect(
      (
        await write(
          page,
          '/enrollments/' + fixture.enrollmentId,
          { version: record.version, status: 'paused', reason: 'Cập nhật từ phiên kiểm thử khác.' },
          'PATCH',
        )
      ).status(),
    ).toBe(200);
    await status.getByRole('button', { name: 'Lưu trạng thái hồ sơ', exact: true }).click();
    const keep = status.getByRole('button', { name: 'Giữ nội dung đang nhập', exact: true });
    await expect(keep).toBeEnabled();
    await keep.focus();
    await expect(keep).toBeInViewport();
    await expect
      .poll(() =>
        keep.evaluate((button) => {
          const box = button.getBoundingClientRect();
          return box.top >= 6 && box.bottom <= innerHeight - 6;
        }),
      )
      .toBe(true);
    await page.screenshot({ path: resolve(directory, 'comparison-' + width + '.png') });
    await page.keyboard.press('Escape');
    await expect(status).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Cập nhật trạng thái hồ sơ', exact: true }),
    ).toBeFocused();
    await page.getByRole('button', { name: 'Đổi giáo viên phụ trách', exact: true }).click();
    const mentor = page.getByRole('dialog');
    await mentor.getByLabel('Giáo viên phụ trách mới').selectOption(fixture.outsider.id);
    await mentor.getByLabel('Lý do thay đổi').fill('Bàn giao giáo viên theo lịch mới.');
    await page.screenshot({ path: resolve(directory, 'mentor-' + width + '.png') });
    await page.keyboard.press('Escape');
    await signIn(page, fixture.student);
    await page.goto('/student/ho-so');
    const form = await openProfile(page);
    await form
      .getByLabel('Thông tin liên hệ', { exact: true })
      .fill('Cách liên hệ riêng do học viên cung cấp.');
    await form
      .getByLabel('Mục tiêu học', { exact: true })
      .fill('Luyện trình bày ý kiến và trả lời câu hỏi trong công việc.');
    await form.getByRole('button', { name: 'Lưu thông tin học viên', exact: true }).focus();
    await expect(
      form.getByRole('button', { name: 'Lưu thông tin học viên', exact: true }),
    ).toBeInViewport();
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      )
      .toBe(true);
    await page.screenshot({ path: resolve(directory, 'profile-' + width + '.png') });
    await form.getByRole('button', { name: 'Lưu thông tin học viên', exact: true }).click();
    await expect(form).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: resolve(directory, 'profile-saved-' + width + '.png'),
      fullPage: true,
    });
  });
test('admin changes the responsible teacher with an explicit consequence and sees the saved record after reload', async ({
  page,
}) => {
  await signIn(page, fixture.admin);
  await page.goto('/admin?ho-so=' + fixture.enrollmentId);
  await page.getByRole('button', { name: 'Đổi giáo viên phụ trách', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Đổi giáo viên phụ trách', exact: true });
  await form
    .getByLabel('Giáo viên phụ trách mới', { exact: true })
    .selectOption(fixture.outsider.id);
  await expect(
    form.getByText(/Các buổi đã đặt vẫn do giáo viên của từng buổi giảng dạy/),
  ).toBeVisible();
  await form
    .getByLabel('Lý do thay đổi', { exact: true })
    .fill('Bàn giao theo lịch học mới của học viên.');
  await form.getByRole('button', { name: 'Lưu giáo viên phụ trách', exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(
    page.getByText('Đã đổi giáo viên phụ trách. Các buổi đã đặt giữ nguyên giáo viên.', {
      exact: true,
    }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator('.detail-list').getByText('Phạm Nam', { exact: true })).toBeVisible();
});
