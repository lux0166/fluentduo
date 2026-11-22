import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Enrollment, Lesson } from '../src/api';
import { dateKey, fullDay } from '../src/dates';
import { identityFixture, required, signIn, write } from './learning-fixture';

async function clock(value: number) {
  const file = resolve(required('FLUENTDUO_QA_CLOCK'));
  if (
    dirname(file) !== resolve(import.meta.dirname, '../../../.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(file))
  )
    throw new Error('Dedicated QA clock required');
  await writeFile(file, new Date(value).toISOString());
}

test('onboarding gate requires diagnostic with mentor, blocks second booking until assessment and plan are published, then unlocks regular lessons', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('QA origin required');
  const now = Math.floor(Date.now() / 60000) * 60000;
  await clock(now);

  const accounts = await identityFixture(baseURL);
  const contexts = await Promise.all([
    browser.newContext({ baseURL }),
    browser.newContext({ baseURL }),
    browser.newContext({ baseURL }),
    browser.newContext({ baseURL }),
  ]);
  const [adminCtx, mentorCtx, otherCtx, studentCtx] = contexts;
  if (!adminCtx || !mentorCtx || !otherCtx || !studentCtx)
    throw new Error('Four browser sessions required');

  try {
    const admin = await adminCtx.newPage(),
      mentor = await mentorCtx.newPage(),
      other = await otherCtx.newPage(),
      student = await studentCtx.newPage();

    await signIn(admin, accounts.admin);
    await signIn(mentor, accounts.teacher);
    await signIn(other, accounts.outsider);
    await signIn(student, accounts.student);

    // 1. Admin creates a diagnostic_required course via UI
    const courseCode = 'DIAG-' + randomUUID().slice(0, 6);
    const courseTitle = 'Giao tiếp đánh giá đầu vào ' + randomUUID().slice(0, 4);
    await admin.goto('/admin/khoa-hoc');
    await admin.getByRole('button', { name: 'Thêm khóa học', exact: true }).click();
    const courseDialog = admin.getByRole('dialog', { name: 'Thêm khóa học', exact: true });
    await courseDialog.getByLabel('Mã khóa học', { exact: true }).fill(courseCode);
    await courseDialog.getByLabel('Tên khóa học', { exact: true }).fill(courseTitle);
    await courseDialog.getByLabel('Số buổi', { exact: true }).fill('6');
    await courseDialog.getByLabel('Học phí (VND)', { exact: true }).fill('1800000');
    await courseDialog
      .getByLabel('Chính sách đầu vào', { exact: true })
      .selectOption('diagnostic_required');
    await courseDialog.getByRole('button', { name: 'Tạo khóa học', exact: true }).click();
    await expect(courseDialog).not.toBeVisible();
    await expect(
      admin.getByRole('article', { name: 'Khóa học ' + courseTitle, exact: true }),
    ).toContainText('Cần buổi đánh giá đầu vào');

    // 2. Admin creates enrollment via UI, inheriting diagnostic_required
    await admin.goto('/admin/ho-so-moi?hoc-vien=' + accounts.student.id);
    await admin.getByLabel('Khóa học', { exact: true }).selectOption({
      label: courseTitle + ' · 6 buổi',
    });
    await admin
      .getByLabel('Giáo viên phụ trách', { exact: true })
      .selectOption(accounts.teacher.id);
    await expect(admin.getByLabel('Chính sách đầu vào', { exact: true })).toHaveValue(
      'diagnostic_required',
    );
    const createdEnrollmentRes = admin.waitForResponse(
      (res) => res.url().endsWith('/api/v1/enrollments') && res.request().method() === 'POST',
    );
    await admin.getByRole('button', { name: 'Tạo hồ sơ học', exact: true }).click();
    const enrollment = (await (await createdEnrollmentRes).json()) as Enrollment;
    expect(enrollment.onboarding_policy_snapshot).toBe('diagnostic_required');
    expect(enrollment.onboarding_status).toBe('awaiting_diagnostic');

    // Confirm payment for credits
    const paymentRes = await write(admin, '/payment-records', {
      enrollment_id: enrollment.id,
      amount_vnd: 1800000,
      credit_units: 6,
      method: 'cash',
      reference: randomUUID(),
    });
    expect(paymentRes.status()).toBe(201);
    const payment = (await paymentRes.json()) as { id: string; version: number };
    expect(
      (
        await write(admin, `/payment-records/${payment.id}/confirmations`, {
          version: payment.version,
          reason: 'Đã nhận học phí',
        })
      ).status(),
    ).toBe(200);

    // Prepare future availabilities for mentor and outsider teacher
    const day1 = new Date(Math.ceil((now + 4 * 3600000) / 3600000) * 3600000);
    const day2 = new Date(day1.getTime() + 24 * 3600000);
    const mentorAvailRes = await write(mentor, '/teacher-availabilities', {
      teacher_id: accounts.teacher.id,
      starts_at: day1.toISOString(),
      ends_at: new Date(day2.getTime() + 4 * 3600000).toISOString(),
    });
    expect(mentorAvailRes.status()).toBe(201);
    const mentorAvail = (await mentorAvailRes.json()) as { id: string };

    const otherAvailRes = await write(other, '/teacher-availabilities', {
      teacher_id: accounts.outsider.id,
      starts_at: day1.toISOString(),
      ends_at: new Date(day2.getTime() + 4 * 3600000).toISOString(),
    });
    expect(otherAvailRes.status()).toBe(201);
    const otherAvail = (await otherAvailRes.json()) as { id: string };

    // Direct API check: non-mentor diagnostic attempt -> 409 DIAGNOSTIC_REQUIRES_MENTOR
    const wrongTeacherApi = await write(student, '/lessons', {
      enrollment_id: enrollment.id,
      availability_id: otherAvail.id,
      starts_at: day1.toISOString(),
    });
    expect(wrongTeacherApi.status()).toBe(409);
    expect(((await wrongTeacherApi.json()) as { code: string }).code).toBe(
      'DIAGNOSTIC_REQUIRES_MENTOR',
    );

    // 3. Student sees Onboarding Gate on Today and books diagnostic lesson with mentor via UI
    await student.goto('/student?ho-so=' + enrollment.id);
    await expect(
      student.getByRole('heading', {
        name: 'Đặt buổi đánh giá đầu vào với giáo viên phụ trách',
        exact: true,
      }),
    ).toBeVisible();
    await expect(student.getByRole('link', { name: 'Đặt buổi học', exact: true })).toHaveCount(0);
    await student.getByRole('link', { name: 'Đặt buổi đánh giá đầu vào', exact: true }).click();
    await expect(student).toHaveURL(/\/student\/lich-hoc\?.*dat=1/);

    // Even a direct link with a different teacher keeps the diagnostic booking with the mentor.
    await student.goto(
      '/student/lich-hoc?ho-so=' + enrollment.id + '&dat=1&giao-vien=' + accounts.outsider.id,
    );
    const bookingTeacher = student.getByLabel('Giáo viên cho buổi học', { exact: true });
    await expect(bookingTeacher).toHaveValue(accounts.teacher.id);
    await expect(bookingTeacher).toBeDisabled();
    await expect(student.getByRole('button', { name: /Lặp hàng tuần/ })).toHaveCount(0);

    // Book diagnostic lesson with mentor
    const targetDayLabel = fullDay(day1);
    await student.getByRole('button', { name: 'Tuần sau', exact: true }).waitFor();
    const dayBtn = student.getByRole('button', { name: targetDayLabel, exact: true });
    if ((await dayBtn.count()) === 0)
      await student.getByRole('button', { name: 'Tuần sau', exact: true }).click();
    await dayBtn.click();
    await student.locator('.time-grid button').first().click();
    const confirmModal = student.getByRole('dialog', { name: 'Xác nhận đặt buổi', exact: true });
    await expect(
      confirmModal.getByText('Đây là buổi đánh giá đầu vào với giáo viên phụ trách lộ trình.', {
        exact: true,
      }),
    ).toBeVisible();
    const diagBookedRes = student.waitForResponse(
      (res) => res.url().endsWith('/api/v1/lessons') && res.request().method() === 'POST',
    );
    await confirmModal.getByRole('button', { name: 'Xác nhận đặt buổi', exact: true }).click();
    const diagLesson = (await (await diagBookedRes).json()) as Lesson;
    expect(diagLesson.lesson_kind).toBe('diagnostic');

    // Booking page immediately reflects awaiting_plan and blocks a 2nd booking
    await expect(
      student.getByText(
        'Bạn đã có buổi đánh giá đầu vào. Chờ giáo viên hoàn tất đánh giá năng lực và công bố lộ trình học trước khi đặt thêm buổi mới.',
        { exact: true },
      ),
    ).toBeVisible();

    const blockedApi = await write(student, '/lessons', {
      enrollment_id: enrollment.id,
      availability_id: mentorAvail.id,
      starts_at: day2.toISOString(),
    });
    expect(blockedApi.status()).toBe(409);
    expect(((await blockedApi.json()) as { code: string }).code).toBe('ONBOARDING_INCOMPLETE');

    // Schedule list & detail show 'Đánh giá đầu vào' badge
    await student.goto('/student/lich-hoc/' + diagLesson.id + '?ho-so=' + enrollment.id);
    await expect(student.locator('.pill').filter({ hasText: 'Đánh giá đầu vào' })).toBeVisible();

    // 4. Advance clock past diagnostic end, mentor completes diagnostic, publishes Assessment + Plan
    const afterDiag = Date.parse(diagLesson.ends_at) + 60_000;
    await clock(afterDiag);
    expect(
      (
        await write(mentor, `/lessons/${diagLesson.id}/completions`, {
          version: diagLesson.version,
          attendance: 'attended',
          summary: 'Hoàn thành đánh giá đầu vào',
        })
      ).status(),
    ).toBe(200);

    const assessRes = await write(mentor, '/assessments', {
      enrollment_id: enrollment.id,
      lesson_id: diagLesson.id,
      rubric_version: 'internal-v1',
      comment: 'Đánh giá đầu vào sau buổi thử',
      scores: ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
        skill,
        score: 55,
        rationale: 'Đánh giá năng lực ban đầu',
      })),
    });
    expect(assessRes.status()).toBe(201);
    const assessment = (await assessRes.json()) as { id: string; version: number };
    expect(
      (
        await write(mentor, `/assessments/${assessment.id}/publications`, {
          version: assessment.version,
        })
      ).status(),
    ).toBe(200);

    const planRes = await write(mentor, `/enrollments/${enrollment.id}/learning-plans`, {
      base_plan_id: null,
      base_version: 0,
      goal: 'Nâng cao phản xạ giao tiếp công việc',
      items: [
        {
          skill: 'speaking',
          objective: 'Trả lời câu hỏi cuộc họp rõ ràng',
          target_score: 75,
          target_date: dateKey(new Date(afterDiag + 14 * 86_400_000)),
        },
      ],
    });
    expect(planRes.status()).toBe(201);
    const plan = (await planRes.json()) as { id: string; version: number };
    expect(
      (
        await write(mentor, `/learning-plans/${plan.id}/publications`, {
          version: plan.version,
        })
      ).status(),
    ).toBe(200);

    // 5. Enrollment is now ready; student can book a regular lesson with outsider teacher!
    await student.goto(
      '/student/lich-hoc?ho-so=' + enrollment.id + '&dat=1&giao-vien=' + accounts.outsider.id,
    );
    await student.getByRole('button', { name: 'Tuần sau', exact: true }).waitFor();
    const day2Btn = student.getByRole('button', { name: fullDay(day2), exact: true });
    if ((await day2Btn.count()) === 0)
      await student.getByRole('button', { name: 'Tuần sau', exact: true }).click();
    await day2Btn.click();
    await student.locator('.time-grid button').first().click();
    const regularConfirm = student.getByRole('dialog', { name: 'Xác nhận đặt buổi', exact: true });
    const regularBookedRes = student.waitForResponse(
      (res) => res.url().endsWith('/api/v1/lessons') && res.request().method() === 'POST',
    );
    await regularConfirm.getByRole('button', { name: 'Xác nhận đặt buổi', exact: true }).click();
    const regularLesson = (await (await regularBookedRes).json()) as Lesson;
    expect(regularLesson.lesson_kind).toBe('regular');
    expect(regularLesson.teacher_id).toBe(accounts.outsider.id);

    // 6. Admin enrollment management reflects 'ready' and supports updating policy
    await admin.goto('/admin?ho-so=' + enrollment.id);
    await expect(admin.locator('.record-management .pill')).toHaveText('Đang học');
    await expect(admin.locator('.record-management')).toContainText('Sẵn sàng học theo lộ trình');
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
});
