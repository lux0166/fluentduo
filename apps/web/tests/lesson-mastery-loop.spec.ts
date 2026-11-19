import { writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Lesson, Plan } from '../src/api';
import { dateKey, timeLabel } from '../src/dates';
import { learningFixture, required, signIn, write } from './learning-fixture';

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

test('3-phase lesson loop: pre-class agenda, pre-completion goal confirmation, error log, quick homework, and admin low-fit alert', async ({
  browser,
}) => {
  const adminContext = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  const mentorContext = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  const substituteContext = await browser.newContext({
    baseURL: required('APP_ORIGIN'),
    reducedMotion: 'reduce',
  });
  const studentContext = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const [admin, mentor, substitute, student] = await Promise.all([
      adminContext.newPage(),
      mentorContext.newPage(),
      substituteContext.newPage(),
      studentContext.newPage(),
    ]);
    await signIn(admin, fixture.admin);
    await signIn(mentor, fixture.teacher);
    await signIn(substitute, fixture.outsider);
    await signIn(student, fixture.student);

    // Confirm payment & book a lesson with substitute teacher (`outsider`)
    const payment = await write(admin, '/payment-records', {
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
        await write(admin, '/payment-records/' + paid.id + '/confirmations', {
          version: paid.version,
          reason: 'Đã nhận học phí.',
        })
      ).status(),
    ).toBe(200);
    const availability = await write(admin, '/teacher-availabilities', {
      teacher_id: fixture.outsider.id,
      starts_at: starts(),
      ends_at: ends(),
    });
    expect(availability.status()).toBe(201);
    const booked = await write(admin, '/lessons', {
      enrollment_id: fixture.enrollmentId,
      availability_id: ((await availability.json()) as { id: string }).id,
      starts_at: starts(),
    });
    expect(booked.status()).toBe(201);
    const lesson = (await booked.json()) as Lesson;

    // Mentor publishes a learning plan with 1 goal
    const planResp = await write(
      mentor,
      '/enrollments/' + fixture.enrollmentId + '/learning-plans',
      {
        goal: 'Tự tin thuyết trình công việc',
        base_plan_id: null,
        base_version: 0,
        items: [
          { skill: 'speaking', objective: 'Mở đầu bài trình bày mạch lạc', target_date: null },
        ],
      },
    );
    expect(planResp.status()).toBe(201);
    const plan = (await planResp.json()) as Plan;
    expect(
      (
        await write(mentor, '/learning-plans/' + plan.id + '/publications', { version: 1 })
      ).status(),
    ).toBe(200);

    // Phase 1 (Pre-class): Substitute opens lesson -> sees auto-suggested focus_prompt, saves warmup_tasks
    await substitute.goto('/teacher/buoi-hoc/' + lesson.id);
    await expect(
      substitute.getByText('Mở đầu bài trình bày mạch lạc', { exact: true }).first(),
    ).toBeVisible();
    await substitute
      .getByRole('button', { name: 'Chuẩn bị nội dung buổi học', exact: true })
      .click();
    await substitute
      .getByLabel('Bài tập khởi động', { exact: true })
      .fill('Chuẩn bị 3 câu mở đầu bằng tiếng Anh.');
    await substitute.getByRole('button', { name: 'Lưu chuẩn bị', exact: true }).click();
    await expect(
      substitute.getByRole('status').filter({ hasText: 'Đã lưu chuẩn bị trước buổi học.' }),
    ).toBeVisible();

    // Student views agenda & sends pre-class question before starts_at
    await student.goto('/student/lich-hoc/' + lesson.id + '?ho-so=' + fixture.enrollmentId);
    await expect(
      student.getByText('Chuẩn bị 3 câu mở đầu bằng tiếng Anh.', { exact: true }),
    ).toBeVisible();
    await student.getByRole('button', { name: 'Gửi câu hỏi trước buổi học', exact: true }).click();
    await student
      .getByLabel('Câu hỏi trước buổi học', { exact: true })
      .fill('Mình có nên dùng cụm In this presentation không?');
    await student.getByRole('button', { name: 'Lưu câu hỏi', exact: true }).click();
    await expect(
      student.getByText('Mình có nên dùng cụm In this presentation không?', { exact: true }),
    ).toBeVisible();

    // Advance clock past ends_at: student cannot edit questions anymore, substitute sees pre-completion goal prompt
    await setClock(Date.parse(ends()) + 1000);
    await substitute.clock.setFixedTime(new Date(Date.parse(ends()) + 1000));
    await student.clock.setFixedTime(new Date(Date.parse(ends()) + 1000));
    await student.reload();
    await expect(
      student.getByRole('button', { name: 'Gửi câu hỏi trước buổi học', exact: true }),
    ).toHaveCount(0);

    await substitute.reload();
    await expect(substitute.getByText(/Buổi học chưa gắn mục tiêu lộ trình/)).toBeVisible();

    // Phase 2: Substitute confirms goal link inside CompletionForm right before completing
    await substitute
      .getByRole('button', { name: 'Xác nhận kết thúc buổi học', exact: true })
      .click();
    const completionDialog = substitute.getByRole('dialog', {
      name: 'Xác nhận kết thúc buổi học',
      exact: true,
    });
    await completionDialog
      .getByLabel('Tổng kết buổi học', { exact: true })
      .fill('Học viên thực hành mở đầu bài trình bày tốt.');
    await completionDialog.getByLabel('Mở đầu bài trình bày mạch lạc', { exact: true }).check();
    await completionDialog.getByRole('button', { name: 'Xác nhận buổi học', exact: true }).click();
    await expect(completionDialog).not.toBeVisible();
    await expect(substitute.getByText('Đã hoàn thành', { exact: true })).toBeVisible();

    // Verify goal link persisted
    const goalRegion = substitute.getByRole('region', {
      name: 'Mục tiêu của buổi học',
      exact: true,
    });
    await expect(
      goalRegion.getByText('Mở đầu bài trình bày mạch lạc', { exact: true }),
    ).toBeVisible();

    // Phase 3: Substitute saves Error Log + Takeaways & assigns quick homework with focus_skill
    await substitute.getByRole('button', { name: 'Sửa nhận xét', exact: true }).click();
    await substitute.getByRole('button', { name: 'Thêm lỗi cần sửa', exact: true }).click();
    await substitute.getByLabel('Phân loại lỗi', { exact: true }).selectOption('grammar');
    await substitute
      .getByLabel('Cách học viên nói/viết', { exact: true })
      .fill('I am agree with this.');
    await substitute.getByLabel('Cách diễn đạt đúng', { exact: true }).fill('I agree with this.');
    await substitute.getByRole('button', { name: 'Thêm cụm từ ghi nhớ', exact: true }).click();
    await substitute
      .getByLabel('Cụm từ / mẫu câu', { exact: true })
      .fill('Let us kick off with...');
    await substitute.getByRole('button', { name: 'Lưu nhận xét', exact: true }).click();
    await expect(substitute.getByText('I agree with this.', { exact: true })).toBeVisible();
    await expect(substitute.getByText('Let us kick off with...', { exact: true })).toBeVisible();

    await substitute
      .getByRole('button', { name: 'Giao bài tập cho buổi học', exact: true })
      .click();
    const assignDialog = substitute.getByRole('dialog', { name: 'Giao bài tập', exact: true });
    await assignDialog.getByLabel('Tên bài tập', { exact: true }).fill('Luyện mở đầu thuyết trình');
    await assignDialog
      .getByLabel('Yêu cầu', { exact: true })
      .fill('Ghi âm đoạn mở đầu 1 phút với Let us kick off with...');
    await assignDialog
      .getByLabel('Kỹ năng trọng tâm (không bắt buộc)', { exact: true })
      .selectOption('speaking');
    const due = new Date(Date.parse(ends()) + 86_400_000);
    await assignDialog
      .getByLabel('Hạn nộp', { exact: true })
      .fill(dateKey(due) + 'T' + timeLabel(due.toISOString()));
    await assignDialog.getByRole('button', { name: 'Giao bài tập', exact: true }).click();
    await expect(assignDialog).not.toBeVisible();
    await expect(
      substitute.getByRole('status').filter({ hasText: 'Đã giao bài tập cho buổi học.' }),
    ).toBeVisible();

    // Check 5 viewports reflow on student lesson detail + student submits low-fit feedback -> admin alert
    await student.reload();
    await expect(student.getByText('I agree with this.', { exact: true })).toBeVisible();
    await expect(student.getByText('Let us kick off with...', { exact: true })).toBeVisible();
    await student.emulateMedia({ reducedMotion: 'reduce' });
    for (const width of [1440, 1024, 768, 390, 320]) {
      await student.setViewportSize({ width, height: width <= 390 ? 844 : 1024 });
      await substitute.setViewportSize({ width, height: width <= 390 ? 844 : 1024 });
      for (const page of [student, substitute]) {
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          ),
        ).toBe(true);
      }
    }

    // Student submits low-fit feedback (content_fit = 2)
    await student
      .getByRole('group', { name: 'Bạn hài lòng với buổi học đến mức nào?', exact: true })
      .getByLabel('3 · Bình thường', { exact: true })
      .check();
    await student
      .getByRole('group', {
        name: 'Nội dung phù hợp với mục tiêu của bạn đến mức nào?',
        exact: true,
      })
      .getByLabel('2 · Chưa phù hợp', { exact: true })
      .check();
    await student
      .getByLabel('Nhận xét (không bắt buộc)', { exact: true })
      .fill('Nội dung hơi nhanh.');
    await student.getByRole('button', { name: 'Gửi phản hồi', exact: true }).click();
    await expect(student.getByRole('status').filter({ hasText: 'Đã gửi phản hồi.' })).toBeVisible();

    // Admin sees immediate low-fit alert notification
    await admin.goto('/admin/thong-bao');
    await expect(
      admin.getByRole('heading', { name: 'Cảnh báo mức độ phù hợp nội dung thấp', exact: true }),
    ).toBeVisible();

    // Mentor sees error_items and takeaways in recent_lessons of TeachingContext on a future lesson
    const nextStart = new Date(Date.parse(ends()) + 3 * 3_600_000).toISOString();
    const nextEnd = new Date(Date.parse(ends()) + 4 * 3_600_000).toISOString();
    const nextAvail = await write(mentor, '/teacher-availabilities', {
      teacher_id: fixture.teacher.id,
      starts_at: nextStart,
      ends_at: nextEnd,
    });
    expect(nextAvail.status()).toBe(201);
    const nextLessonResp = await write(student, '/lessons', {
      enrollment_id: fixture.enrollmentId,
      availability_id: ((await nextAvail.json()) as { id: string }).id,
      starts_at: nextStart,
    });
    expect(nextLessonResp.status()).toBe(201);
    const nextLesson = (await nextLessonResp.json()) as Lesson;
    await mentor.goto('/teacher/buoi-hoc/' + nextLesson.id);
    const contextRegion = mentor.getByRole('region', {
      name: 'Lộ trình và kết quả học tập',
      exact: true,
    });
    await contextRegion.locator('summary').filter({ hasText: 'Tổng kết các buổi gần đây' }).click();
    await expect(contextRegion.getByText('I agree with this.', { exact: true })).toBeVisible();
    await expect(contextRegion.getByText('Let us kick off with...', { exact: true })).toBeVisible();
  } finally {
    await Promise.all([
      adminContext.close(),
      mentorContext.close(),
      substituteContext.close(),
      studentContext.close(),
    ]);
  }
});
