import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Output } from '../src/api';
import { dateKey, fullDay, weekStart } from '../src/dates';
import { identityFixture, required, signIn, write } from './learning-fixture';

type SeriesResult = Output<'/api/v1/lesson-series', 'post', 201>;
type RescheduledResult = Output<'/api/v1/lessons/{id}/reschedules', 'post', 201>;

async function clock(value: number) {
  const file = resolve(required('FLUENTDUO_QA_CLOCK'));
  if (
    dirname(file) !== resolve(import.meta.dirname, '../../../.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(file))
  )
    throw new Error('Dedicated QA clock required');
  await writeFile(file, new Date(value).toISOString());
}

async function createAndConfirmPayment(
  admin: Parameters<typeof write>[0],
  enrollmentId: string,
  units: number,
) {
  const payRes = await write(admin, '/payment-records', {
    enrollment_id: enrollmentId,
    amount_vnd: units * 300000,
    credit_units: units,
    method: 'cash',
    reference: 'RC-' + randomUUID().slice(0, 8),
  });
  expect(payRes.status()).toBe(201);
  const pay = (await payRes.json()) as { id: string; version: number };
  expect(
    (
      await write(admin, `/payment-records/${pay.id}/confirmations`, {
        version: pay.version,
        reason: 'Đã nhận học phí',
      })
    ).status(),
  ).toBe(200);
}

test('student previews weekly series with conflict detection, books remaining weeks, and reschedules up to limit=2', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('QA origin required');
  const now = Math.floor(Date.now() / 60000) * 60000;
  await clock(now);

  const accounts = await identityFixture(baseURL);
  const [adminCtx, teacherCtx, studentCtx, strangerCtx] = await Promise.all([
    browser.newContext({ baseURL }),
    browser.newContext({ baseURL }),
    browser.newContext({ baseURL }),
    browser.newContext({ baseURL }),
  ]);
  if (!adminCtx || !teacherCtx || !studentCtx || !strangerCtx)
    throw new Error('Four browser sessions required');

  try {
    const admin = await adminCtx.newPage(),
      teacher = await teacherCtx.newPage(),
      student = await studentCtx.newPage(),
      stranger = await strangerCtx.newPage();

    await signIn(admin, accounts.admin);
    await signIn(teacher, accounts.teacher);
    await signIn(student, accounts.student);
    await signIn(stranger, accounts.stranger);

    // Create flexible course and enrollments for student (6 credits) and stranger (1 credit)
    const courseRes = await write(admin, '/courses', {
      code: 'RC-' + randomUUID().slice(0, 6),
      title: 'Lịch hàng tuần & đổi giờ',
      package_units: 6,
      price_vnd: 1800000,
      onboarding_policy: 'flexible',
    });
    expect(courseRes.status()).toBe(201);
    const course = (await courseRes.json()) as { id: string };

    const enrollStudentRes = await write(admin, '/enrollments', {
      student_id: accounts.student.id,
      mentor_id: accounts.teacher.id,
      course_id: course.id,
    });
    expect(enrollStudentRes.status()).toBe(201);
    const enrollment = (await enrollStudentRes.json()) as { id: string };
    await createAndConfirmPayment(admin, enrollment.id, 6);

    const enrollStrangerRes = await write(admin, '/enrollments', {
      student_id: accounts.stranger.id,
      mentor_id: accounts.teacher.id,
      course_id: course.id,
    });
    expect(enrollStrangerRes.status()).toBe(201);
    const strangerEnrollment = (await enrollStrangerRes.json()) as { id: string };
    await createAndConfirmPayment(admin, strangerEnrollment.id, 1);

    // Prepare 4 weekly availabilities (+1d, +8d, +15d, +22d), each 4 hours long
    const anchor = new Date(Math.ceil((now + 24 * 3600000) / 3600000) * 3600000);
    const weekStarts = [0, 7, 14, 21].map((days) => new Date(anchor.getTime() + days * 86_400_000));
    const availIds: string[] = [];
    for (const start of weekStarts) {
      const res = await write(teacher, '/teacher-availabilities', {
        teacher_id: accounts.teacher.id,
        starts_at: start.toISOString(),
        ends_at: new Date(start.getTime() + 4 * 3600000).toISOString(),
      });
      expect(res.status()).toBe(201);
      availIds.push(((await res.json()) as { id: string }).id);
    }

    // Book week 3 anchor hour with stranger so week 3 conflicts
    const week3Start = weekStarts[2];
    if (!week3Start) throw new Error('Expected week 3 start');
    const conflictBook = await write(stranger, '/lessons', {
      enrollment_id: strangerEnrollment.id,
      availability_id: availIds[2],
      starts_at: week3Start.toISOString(),
    });
    expect(conflictBook.status()).toBe(201);

    // 1. Student switches to weekly mode and previews 4 weeks
    await student.goto('/student/lich-hoc?ho-so=' + enrollment.id + '&dat=1');
    await student.getByRole('button', { name: 'Lặp hàng tuần (2–4 tuần)', exact: true }).click();
    await expect(student.getByLabel('Số tuần lặp', { exact: true })).toHaveValue('4');

    await student.getByRole('button', { name: 'Tuần sau', exact: true }).waitFor();
    const anchorDayBtn = student.getByRole('button', { name: fullDay(anchor), exact: true });
    if ((await anchorDayBtn.count()) === 0)
      await student.getByRole('button', { name: 'Tuần sau', exact: true }).click();
    await anchorDayBtn.click();

    const seriesDialog = student.getByRole('dialog', {
      name: 'Xác nhận lịch lặp hàng tuần',
      exact: true,
    });
    let releasePreview = () => {};
    const previewHeld = new Promise<void>((resolve) => {
      releasePreview = resolve;
    });
    const previewStarted = student.waitForRequest('**/api/v1/lesson-series/preview');
    const previewAborted = student.waitForEvent('requestfailed', (request) =>
      request.url().endsWith('/api/v1/lesson-series/preview'),
    );
    await student.route(
      '**/api/v1/lesson-series/preview',
      async (route) => {
        const response = await route.fetch();
        await previewHeld;
        await route.fulfill({ response }).catch(() => undefined);
      },
      { times: 1 },
    );
    await student.locator('.time-grid button').first().click();
    await previewStarted;
    await student.getByRole('button', { name: 'Đặt từng buổi', exact: true }).click();
    releasePreview();
    await previewAborted;
    await expect(seriesDialog).toHaveCount(0);
    await student.getByRole('button', { name: 'Lặp hàng tuần (2–4 tuần)', exact: true }).click();
    await student.locator('.time-grid button').first().click();
    await expect(seriesDialog).toBeVisible();
    await expect(seriesDialog.locator('.series-preview-item')).toHaveCount(4);
    await expect(
      seriesDialog.locator('.series-preview-item').nth(2).getByText('Trùng lịch', { exact: true }),
    ).toBeVisible();
    await expect(seriesDialog.getByText('Buổi còn lại: 6 · Đã chọn: 3 buổi')).toBeVisible();

    const seriesBookedRes = student.waitForResponse(
      (res) => res.url().endsWith('/api/v1/lesson-series') && res.request().method() === 'POST',
    );
    await seriesDialog.getByRole('button', { name: 'Đặt 3 buổi hàng tuần', exact: true }).click();
    const series = (await (await seriesBookedRes).json()) as SeriesResult;
    expect(series.lessons).toHaveLength(3);
    expect(series.credits).toEqual({ available: 3, reserved: 3, consumed: 0 });
    await expect(seriesDialog).not.toBeVisible();

    // 2. Navigate to schedule list, verify series badge, and open lesson 1
    await student.goto('/student/lich-hoc?ho-so=' + enrollment.id);
    await student.getByRole('button', { name: 'Tuần sau', exact: true }).waitFor();
    if (weekStart(dateKey(anchor)) !== weekStart())
      await student.getByRole('button', { name: 'Tuần sau', exact: true }).click();
    await expect(
      student.locator('.pill').filter({ hasText: 'Lịch hàng tuần' }).first(),
    ).toBeVisible();

    const lesson1 = series.lessons[0];
    if (!lesson1) throw new Error('Expected first booked series lesson');
    await student.goto('/student/lich-hoc/' + lesson1.id + '?ho-so=' + enrollment.id);
    await expect(student.locator('.pill').filter({ hasText: 'Lịch hàng tuần' })).toBeVisible();

    // Verify mobile layout reflow on lesson detail & reschedule modal
    await student.setViewportSize({ width: 390, height: 844 });
    expect(
      await student.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);

    // 3. Student reschedules lesson 1 -> rescheduled lesson (1/2)
    await student.getByRole('button', { name: 'Đổi giờ học', exact: true }).click();
    const reschedDialog1 = student.getByRole('dialog', { name: 'Đổi giờ học', exact: true });
    await expect(reschedDialog1).toBeVisible();
    await student.setViewportSize({ width: 320, height: 700 });
    expect(
      await student.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await student.setViewportSize({ width: 1440, height: 1024 });

    await reschedDialog1.locator('.time-grid button').first().click();
    await reschedDialog1
      .getByLabel('Lý do đổi giờ', { exact: true })
      .fill('Đổi giờ sang ca tiếp theo');
    const r1Res = student.waitForResponse(
      (res) =>
        res.url().endsWith(`/api/v1/lessons/${lesson1.id}/reschedules`) &&
        res.request().method() === 'POST',
    );
    await reschedDialog1.getByRole('button', { name: 'Xác nhận đổi giờ', exact: true }).click();
    const moved1 = (await (await r1Res).json()) as RescheduledResult;
    expect(moved1.reschedule_count).toBe(1);
    expect(moved1.credits).toEqual({ available: 3, reserved: 3, consumed: 0 });
    await expect(student).toHaveURL(new RegExp(`/student/lich-hoc/${moved1.id}`));
    await expect(student.locator('.pill').filter({ hasText: 'Đã đổi lịch (1/2)' })).toBeVisible();
    await expect(student.getByRole('link', { name: 'Xem buổi trước', exact: true })).toBeVisible();

    // 4. Student reschedules a 2nd time -> reaches limit=2 -> Đổi giờ học hidden & limit message shown
    await student.getByRole('button', { name: 'Đổi giờ học', exact: true }).click();
    const reschedDialog2 = student.getByRole('dialog', { name: 'Đổi giờ học', exact: true });
    await reschedDialog2.locator('.time-grid button').first().click();
    await reschedDialog2.getByLabel('Lý do đổi giờ', { exact: true }).fill('Đổi lần 2');
    const r2Res = student.waitForResponse(
      (res) =>
        res.url().endsWith(`/api/v1/lessons/${moved1.id}/reschedules`) &&
        res.request().method() === 'POST',
    );
    await reschedDialog2.getByRole('button', { name: 'Xác nhận đổi giờ', exact: true }).click();
    const moved2 = (await (await r2Res).json()) as RescheduledResult;
    expect(moved2.reschedule_count).toBe(2);
    await expect(student).toHaveURL(new RegExp(`/student/lich-hoc/${moved2.id}`));
    await expect(student.locator('.pill').filter({ hasText: 'Đã đổi lịch (2/2)' })).toBeVisible();
    await expect(
      student.getByText('Đã đạt giới hạn đổi giờ tối đa (2 lần) cho chuỗi buổi học này.', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(student.getByRole('button', { name: 'Đổi giờ học', exact: true })).toHaveCount(0);
  } finally {
    await Promise.all([
      adminCtx.close(),
      teacherCtx.close(),
      studentCtx.close(),
      strangerCtx.close(),
    ]);
  }
});
