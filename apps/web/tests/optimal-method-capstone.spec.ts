import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Enrollment, Lesson, Output, Plan } from '../src/api';
import { dateKey, fullDay, shiftDay, timeLabel } from '../src/dates';
import { identityFixture, required, signIn, write } from './learning-fixture';

type SeriesResult = Output<'/api/v1/lesson-series', 'post', 201>;
type RescheduledResult = Output<'/api/v1/lessons/{id}/reschedules', 'post', 201>;

async function setClock(value: number) {
  const file = resolve(required('FLUENTDUO_QA_CLOCK'));
  if (
    dirname(file) !== resolve(import.meta.dirname, '../../../.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(file))
  )
    throw new Error('Dedicated QA clock required');
  await writeFile(file, new Date(value).toISOString());
}

test('optimal learning method capstone: onboarding gate, weekly cadence, atomic reschedule with agenda preservation, 3-phase error log loop, low-fit alert, and adaptive skill_gap plan across 3 contexts and 5 viewports', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(180_000);
  if (!baseURL) throw new Error('QA origin required');
  const now = Math.floor(Date.now() / 60_000) * 60_000;
  await setClock(now);

  const accounts = await identityFixture(baseURL);
  const [adminCtx, teacherCtx, studentCtx] = await Promise.all([
    browser.newContext({ baseURL, reducedMotion: 'reduce' }),
    browser.newContext({ baseURL, reducedMotion: 'reduce' }),
    browser.newContext({ baseURL, reducedMotion: 'reduce' }),
  ]);
  if (!adminCtx || !teacherCtx || !studentCtx) throw new Error('Three browser contexts required');

  try {
    const [admin, teacher, student] = await Promise.all([
      adminCtx.newPage(),
      teacherCtx.newPage(),
      studentCtx.newPage(),
    ]);
    const pageErrors: string[] = [];
    for (const page of [admin, teacher, student]) {
      page.on('pageerror', (err) => pageErrors.push(err.message));
      await page.emulateMedia({ reducedMotion: 'reduce' });
    }

    await signIn(admin, accounts.admin);
    await signIn(teacher, accounts.teacher);
    await signIn(student, accounts.student);

    // 1. M1 Onboarding Gate: create diagnostic_required course + enrollment + 6 credits
    const courseRes = await write(admin, '/courses', {
      code: 'OLM-' + randomUUID().slice(0, 6),
      title: 'Phương pháp học tối ưu ' + randomUUID().slice(0, 4),
      package_units: 6,
      price_vnd: 1800000,
      onboarding_policy: 'diagnostic_required',
    });
    expect(courseRes.status()).toBe(201);
    const course = (await courseRes.json()) as { id: string };

    const enrollRes = await write(admin, '/enrollments', {
      student_id: accounts.student.id,
      mentor_id: accounts.teacher.id,
      course_id: course.id,
    });
    expect(enrollRes.status()).toBe(201);
    const enrollment = (await enrollRes.json()) as Enrollment;
    expect(enrollment.onboarding_policy_snapshot).toBe('diagnostic_required');
    expect(enrollment.onboarding_status).toBe('awaiting_diagnostic');

    const payRes = await write(admin, '/payment-records', {
      enrollment_id: enrollment.id,
      amount_vnd: 1800000,
      credit_units: 6,
      method: 'cash',
      reference: 'OLM-PAY-' + randomUUID().slice(0, 8),
    });
    expect(payRes.status()).toBe(201);
    const payment = (await payRes.json()) as { id: string; version: number };
    expect(
      (
        await write(admin, `/payment-records/${payment.id}/confirmations`, {
          version: payment.version,
          reason: 'Đã nhận học phí khóa tối ưu',
        })
      ).status(),
    ).toBe(200);

    // Prepare diagnostic availability (+3h) and weekly series availabilities (+17h, +7d17h)
    const diagStart = new Date(Math.ceil((now + 2.5 * 3_600_000) / 3_600_000) * 3_600_000);
    const diagAvailRes = await write(teacher, '/teacher-availabilities', {
      teacher_id: accounts.teacher.id,
      starts_at: diagStart.toISOString(),
      ends_at: new Date(diagStart.getTime() + 2 * 3_600_000).toISOString(),
    });
    expect(diagAvailRes.status()).toBe(201);
    const diagAvail = (await diagAvailRes.json()) as { id: string };

    // Student sees Onboarding Gate on Today and books diagnostic lesson
    await student.goto('/student?ho-so=' + enrollment.id);
    await expect(
      student.getByRole('heading', {
        name: 'Đặt buổi đánh giá đầu vào với giáo viên phụ trách',
        exact: true,
      }),
    ).toBeVisible();

    const diagLessonRes = await write(student, '/lessons', {
      enrollment_id: enrollment.id,
      availability_id: diagAvail.id,
      starts_at: diagStart.toISOString(),
    });
    expect(diagLessonRes.status()).toBe(201);
    const diagLesson = (await diagLessonRes.json()) as Lesson;
    expect(diagLesson.lesson_kind).toBe('diagnostic');

    // Second booking while awaiting_plan is blocked with 409 ONBOARDING_INCOMPLETE
    const blockedRes = await write(student, '/lessons', {
      enrollment_id: enrollment.id,
      availability_id: diagAvail.id,
      starts_at: new Date(diagStart.getTime() + 3_600_000).toISOString(),
    });
    expect(blockedRes.status()).toBe(409);
    expect(((await blockedRes.json()) as { code: string }).code).toBe('ONBOARDING_INCOMPLETE');

    // Advance clock past diagnostic end; mentor completes diagnostic, publishes Assessment & Plan
    const afterDiag = Date.parse(diagLesson.ends_at) + 60_000;
    await setClock(afterDiag);
    for (const page of [admin, teacher, student]) {
      await page.clock.setFixedTime(new Date(afterDiag));
    }

    expect(
      (
        await write(teacher, `/lessons/${diagLesson.id}/completions`, {
          version: diagLesson.version,
          attendance: 'attended',
          summary: 'Hoàn thành đánh giá đầu vào.',
        })
      ).status(),
    ).toBe(200);

    const assessRes = await write(teacher, '/assessments', {
      enrollment_id: enrollment.id,
      lesson_id: diagLesson.id,
      rubric_version: 'internal-v1',
      comment: 'Đánh giá đầu vào tổng hợp.',
      scores: ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
        skill,
        score: 55,
        rationale: 'Nền tảng giao tiếp cơ bản.',
      })),
    });
    expect(assessRes.status()).toBe(201);
    const assessment = (await assessRes.json()) as { id: string; version: number };
    expect(
      (
        await write(teacher, `/assessments/${assessment.id}/publications`, {
          version: assessment.version,
        })
      ).status(),
    ).toBe(200);

    const today = dateKey(new Date(afterDiag));
    const planRes = await write(teacher, `/enrollments/${enrollment.id}/learning-plans`, {
      base_plan_id: null,
      base_version: 0,
      goal: 'Trình bày giải pháp công việc rõ ràng',
      items: [
        {
          skill: 'speaking',
          objective: 'Mở đầu đề xuất bằng lập luận súc tích',
          target_score: 75,
          target_date: shiftDay(today, 7),
        },
        {
          skill: 'writing',
          objective: 'Viết email tóm tắt hành động tiếp theo',
          target_score: 80,
          target_date: shiftDay(today, 14),
        },
      ],
    });
    expect(planRes.status()).toBe(201);
    const plan1 = (await planRes.json()) as Plan;
    expect(
      (
        await write(teacher, `/learning-plans/${plan1.id}/publications`, {
          version: plan1.version,
        })
      ).status(),
    ).toBe(200);

    // 2. M4 Weekly Cadence & Atomic Reschedule + M2 Pre-class Agenda preservation
    const seriesAnchor = new Date(diagStart.getTime() + 14 * 3_600_000);
    for (const days of [0, 7]) {
      const wStart = new Date(seriesAnchor.getTime() + days * 86_400_000);
      const availRes = await write(teacher, '/teacher-availabilities', {
        teacher_id: accounts.teacher.id,
        starts_at: wStart.toISOString(),
        ends_at: new Date(wStart.getTime() + 3 * 3_600_000).toISOString(),
      });
      expect(availRes.status()).toBe(201);
    }

    await student.goto('/student/lich-hoc?ho-so=' + enrollment.id + '&dat=1');
    const weeklyBtn = student.getByRole('button', {
      name: 'Lặp hàng tuần (2–4 tuần)',
      exact: true,
    });
    expect(await weeklyBtn.evaluate((n) => getComputedStyle(n).transitionDuration)).toBe('0s');
    await weeklyBtn.click();
    await student.getByLabel('Số tuần lặp', { exact: true }).selectOption('2');

    await student.getByRole('button', { name: 'Tuần sau', exact: true }).waitFor();
    const anchorBtn = student.getByRole('button', { name: fullDay(seriesAnchor), exact: true });
    if ((await anchorBtn.count()) === 0)
      await student.getByRole('button', { name: 'Tuần sau', exact: true }).click();
    await anchorBtn.click();
    await student.locator('.time-grid button').first().click();

    const seriesDialog = student.getByRole('dialog', {
      name: 'Xác nhận lịch lặp hàng tuần',
      exact: true,
    });
    await expect(seriesDialog).toBeVisible();
    const seriesBookWait = student.waitForResponse(
      (res) => res.url().endsWith('/api/v1/lesson-series') && res.request().method() === 'POST',
    );
    await seriesDialog.getByRole('button', { name: 'Đặt 2 buổi hàng tuần', exact: true }).click();
    const bookedSeries = (await (await seriesBookWait).json()) as SeriesResult;
    expect(bookedSeries.lessons).toHaveLength(2);
    const seriesLesson1 = bookedSeries.lessons[0];
    if (!seriesLesson1) throw new Error('Expected first series lesson');

    // Phase 1 Pre-class Agenda on seriesLesson1 before rescheduling
    await teacher.goto('/teacher/buoi-hoc/' + seriesLesson1.id);
    await expect(
      teacher.getByText('Mở đầu đề xuất bằng lập luận súc tích', { exact: true }).first(),
    ).toBeVisible();
    await teacher.getByRole('button', { name: 'Chuẩn bị nội dung buổi học', exact: true }).click();
    await teacher
      .getByLabel('Bài tập khởi động', { exact: true })
      .fill('Chuẩn bị 2 câu nêu vấn đề chính.');
    await teacher.getByRole('button', { name: 'Lưu chuẩn bị', exact: true }).click();
    await expect(
      teacher.getByRole('status').filter({ hasText: 'Đã lưu chuẩn bị trước buổi học.' }),
    ).toBeVisible();

    await student.goto('/student/lich-hoc/' + seriesLesson1.id + '?ho-so=' + enrollment.id);
    await expect(
      student.getByText('Chuẩn bị 2 câu nêu vấn đề chính.', { exact: true }),
    ).toBeVisible();
    await student.getByRole('button', { name: 'Gửi câu hỏi trước buổi học', exact: true }).click();
    await student
      .getByLabel('Câu hỏi trước buổi học', { exact: true })
      .fill('Khi nào dùng I propose thay vì I suggest?');
    await student.getByRole('button', { name: 'Lưu câu hỏi', exact: true }).click();
    await expect(
      student.getByText('Khi nào dùng I propose thay vì I suggest?', { exact: true }),
    ).toBeVisible();

    // Student reschedules seriesLesson1 (>= 12h before starts_at) and verifies agenda is copied
    await student.getByRole('button', { name: 'Đổi giờ học', exact: true }).click();
    const reschedDialog = student.getByRole('dialog', { name: 'Đổi giờ học', exact: true });
    await expect(reschedDialog).toBeVisible();
    await reschedDialog.locator('.time-grid button').first().click();
    const reasonField = reschedDialog.getByLabel('Lý do đổi giờ', { exact: true });
    await reasonField.focus();
    await expect(reasonField).toBeFocused();
    await reasonField.fill('Dời sang giờ kế tiếp do bận họp.');
    const reschedWait = student.waitForResponse(
      (res) =>
        res.url().endsWith(`/api/v1/lessons/${seriesLesson1.id}/reschedules`) &&
        res.request().method() === 'POST',
    );
    await reschedDialog.getByRole('button', { name: 'Xác nhận đổi giờ', exact: true }).click();
    const movedLesson = (await (await reschedWait).json()) as RescheduledResult;
    expect(movedLesson.reschedule_count).toBe(1);
    await expect(student).toHaveURL(new RegExp(`/student/lich-hoc/${movedLesson.id}`));
    await expect(student.locator('.pill').filter({ hasText: 'Đã đổi lịch (1/2)' })).toBeVisible();
    await expect(
      student.getByText('Chuẩn bị 2 câu nêu vấn đề chính.', { exact: true }),
    ).toBeVisible();
    await expect(
      student.getByText('Khi nào dùng I propose thay vì I suggest?', { exact: true }),
    ).toBeVisible();

    // 3. M2 Phase 2 & 3: Complete movedLesson with goal confirmation, save Error Log + Takeaways, assign homework, submit low-fit feedback
    const afterMoved = Date.parse(movedLesson.ends_at) + 60_000;
    await setClock(afterMoved);
    for (const page of [admin, teacher, student]) {
      await page.clock.setFixedTime(new Date(afterMoved));
    }
    // Sessions expire after SESSION_HOURS (12h); re-authenticate at afterMoved (+19h).
    await signIn(admin, accounts.admin);
    await signIn(teacher, accounts.teacher);
    await signIn(student, accounts.student);

    await teacher.goto('/teacher/buoi-hoc/' + movedLesson.id);
    await teacher.getByRole('button', { name: 'Xác nhận kết thúc buổi học', exact: true }).click();
    const completeDialog = teacher.getByRole('dialog', {
      name: 'Xác nhận kết thúc buổi học',
      exact: true,
    });
    await completeDialog
      .getByLabel('Tổng kết buổi học', { exact: true })
      .fill('Học viên thực hành nêu đề xuất nhưng cần tách nhỏ bước lập luận.');
    await completeDialog
      .getByLabel('Mở đầu đề xuất bằng lập luận súc tích', { exact: true })
      .check();
    await completeDialog.getByRole('button', { name: 'Xác nhận buổi học', exact: true }).click();
    await expect(completeDialog).not.toBeVisible();

    await teacher.getByRole('button', { name: 'Sửa nhận xét', exact: true }).click();
    await teacher.getByRole('button', { name: 'Thêm lỗi cần sửa', exact: true }).click();
    await teacher.getByLabel('Phân loại lỗi', { exact: true }).selectOption('grammar');
    await teacher
      .getByLabel('Cách học viên nói/viết', { exact: true })
      .fill('I propose to changing the plan.');
    await teacher
      .getByLabel('Cách diễn đạt đúng', { exact: true })
      .fill('I propose changing the plan.');
    await teacher.getByRole('button', { name: 'Thêm cụm từ ghi nhớ', exact: true }).click();
    await teacher.getByLabel('Cụm từ / mẫu câu', { exact: true }).fill('Our key priority is...');
    await teacher.getByRole('button', { name: 'Lưu nhận xét', exact: true }).click();
    await expect(teacher.getByText('I propose changing the plan.', { exact: true })).toBeVisible();

    // Record needs_practice evidence on stage 1 to trigger skill_gap suggestion
    const speakingGoal = plan1.items[0];
    if (!speakingGoal) throw new Error('Expected speaking goal');
    expect(
      (
        await write(teacher, `/learning-plan-items/${speakingGoal.id}/evidence`, {
          source_kind: 'lesson',
          source_id: movedLesson.id,
          source_version: 2,
          attainment: 'needs_practice',
          comment: 'Cần chia nhỏ cấu trúc đề xuất thành 2 bước.',
        })
      ).status(),
    ).toBe(201);

    // Quick homework assignment with focus_skill
    await teacher.getByRole('button', { name: 'Giao bài tập cho buổi học', exact: true }).click();
    const assignDialog = teacher.getByRole('dialog', { name: 'Giao bài tập', exact: true });
    await assignDialog
      .getByLabel('Tên bài tập', { exact: true })
      .fill('Thực hành nêu đề xuất 2 bước');
    await assignDialog
      .getByLabel('Yêu cầu', { exact: true })
      .fill('Viết 3 câu với Our key priority is...');
    await assignDialog
      .getByLabel('Kỹ năng trọng tâm (không bắt buộc)', { exact: true })
      .selectOption('speaking');
    const due = new Date(afterMoved + 86_400_000);
    await assignDialog
      .getByLabel('Hạn nộp', { exact: true })
      .fill(dateKey(due) + 'T' + timeLabel(due.toISOString()));
    await assignDialog.getByRole('button', { name: 'Giao bài tập', exact: true }).click();
    await expect(assignDialog).not.toBeVisible();

    // Student views Error Log + Takeaways and submits low-fit feedback (content_fit = 2) -> Admin alert
    await student.goto('/student/lich-hoc/' + movedLesson.id + '?ho-so=' + enrollment.id);
    await expect(student.getByText('I propose changing the plan.', { exact: true })).toBeVisible();
    await expect(student.getByText('Our key priority is...', { exact: true })).toBeVisible();
    await student
      .getByRole('group', { name: 'Bạn hài lòng với buổi học đến mức nào?', exact: true })
      .getByLabel('4 · Hài lòng', { exact: true })
      .check();
    await student
      .getByRole('group', {
        name: 'Nội dung phù hợp với mục tiêu của bạn đến mức nào?',
        exact: true,
      })
      .getByLabel('2 · Chưa phù hợp', { exact: true })
      .check();
    await student.getByRole('button', { name: 'Gửi phản hồi', exact: true }).click();
    await expect(student.getByRole('status').filter({ hasText: 'Đã gửi phản hồi.' })).toBeVisible();

    await admin.goto('/admin/thong-bao');
    await expect(
      admin.getByRole('heading', { name: 'Cảnh báo mức độ phù hợp nội dung thấp', exact: true }),
    ).toBeVisible();

    // 4. M3 Multi-Mode Adaptive Mastery Plan (skill_gap) & 5-Viewport Responsive Verification
    await teacher.goto('/teacher/hoc-vien?ho-so=' + enrollment.id);
    const progressRegion = teacher.getByRole('region', { name: 'Tiến độ lộ trình', exact: true });
    await expect(progressRegion).toContainText('Gợi ý điều chỉnh: Bù lỗ hổng kỹ năng');

    await teacher.getByRole('button', { name: 'Điều chỉnh đa chế độ', exact: true }).click();
    const adaptDialog = teacher.getByRole('dialog', {
      name: 'Điều chỉnh lộ trình đa chế độ',
      exact: true,
    });
    const modeSelect = adaptDialog.getByLabel('Chế độ điều chỉnh', { exact: true });
    await expect(modeSelect).toBeFocused();
    await expect(modeSelect).toHaveValue('skill_gap');
    await adaptDialog
      .getByLabel('Mục tiêu cần tách nhỏ', { exact: true })
      .selectOption(speakingGoal.id);
    await adaptDialog
      .getByLabel('Nội dung bước bù 1', { exact: true })
      .fill('Nêu bối cảnh và ưu tiên chính');
    await adaptDialog
      .getByLabel('Nội dung bước bù 2', { exact: true })
      .fill('Đề xuất giải pháp kèm lợi ích');
    await adaptDialog
      .getByLabel('Lý do điều chỉnh', { exact: true })
      .fill('Chia nhỏ mục tiêu nói theo kết quả thực hành.');
    await adaptDialog.getByRole('button', { name: 'Tạo bản nháp điều chỉnh', exact: true }).click();
    await expect(adaptDialog).not.toBeVisible();

    await teacher.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
    await teacher
      .getByRole('dialog', { name: 'Công bố lộ trình', exact: true })
      .getByRole('button', { name: 'Công bố lộ trình', exact: true })
      .click();

    await student.goto('/student/lo-trinh?ho-so=' + enrollment.id);
    await expect(student.getByText('Nêu bối cảnh và ưu tiên chính', { exact: true })).toBeVisible();
    await expect(student.getByText('Đề xuất giải pháp kèm lợi ích', { exact: true })).toBeVisible();

    for (const width of [1440, 1024, 768, 390, 320]) {
      const height = width <= 390 ? 844 : 1024;
      await student.setViewportSize({ width, height });
      await teacher.setViewportSize({ width, height });
      await admin.setViewportSize({ width, height });
      for (const page of [student, teacher, admin]) {
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          ),
        ).toBe(true);
      }
    }

    expect(pageErrors).toEqual([]);
  } finally {
    await Promise.all([adminCtx.close(), teacherCtx.close(), studentCtx.close()]);
  }
});
