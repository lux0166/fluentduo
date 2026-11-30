import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { dateKey } from '../src/dates';
import { identityFixture, required, signIn, write } from './learning-fixture';

async function clock(value: number) {
  const file = resolve(required('FLUENTDUO_QA_CLOCK'));
  if (
    dirname(file) !== resolve(import.meta.dirname, '../../../.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(file))
  ) {
    throw new Error('Dedicated QA clock required');
  }
  await writeFile(file, new Date(value).toISOString());
}

test('student enters Tự luyện AI via 6th nav tab and /student/lo-trinh CTA, completes Reading warmup and 2-attempt Writing revision', async ({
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
  ]);
  const [adminCtx, teacherCtx, studentCtx] = contexts;
  if (!adminCtx || !teacherCtx || !studentCtx) {
    throw new Error('Three browser contexts required');
  }

  try {
    const admin = await adminCtx.newPage();
    const teacher = await teacherCtx.newPage();
    const student = await studentCtx.newPage();

    await signIn(admin, accounts.admin);
    await signIn(teacher, accounts.teacher);
    await signIn(student, accounts.student);

    // 1. Admin creates a diagnostic_required IELTS course & active enrollment -> onboarding_status = awaiting_diagnostic
    const courseRes = await write(admin, '/courses', {
      code: 'IELTS-PRAC-' + randomUUID().slice(0, 6),
      title: 'IELTS Academic Self-Practice',
      package_units: 8,
      price_vnd: 3200000,
      onboarding_policy: 'diagnostic_required',
    });
    expect(courseRes.status()).toBe(201);
    const course = (await courseRes.json()) as { id: string };

    const enrollmentRes = await write(admin, '/enrollments', {
      student_id: accounts.student.id,
      mentor_id: accounts.teacher.id,
      course_id: course.id,
    });
    expect(enrollmentRes.status()).toBe(201);
    const enrollment = (await enrollmentRes.json()) as { id: string };

    // 2. Student lands on /student, sees Today CTA & 6th nav tab "Tự luyện AI"
    await student.goto(`/student?ho-so=${enrollment.id}`);
    const todayCtaRegion = student.getByRole('region', {
      name: 'Tự luyện AI giữa buổi học',
      exact: true,
    });
    await expect(todayCtaRegion).toBeVisible();
    await expect(
      todayCtaRegion.getByRole('link', { name: 'Tự luyện AI', exact: true }),
    ).toBeVisible();

    const navPracticeLink = student
      .locator('nav.nav-dock')
      .getByRole('link', { name: 'Tự luyện AI', exact: true });
    await expect(navPracticeLink).toBeVisible();
    await navPracticeLink.click();
    await expect(student).toHaveURL(/\/student\/tu-luyen/);

    // 3. Diagnostic warmup gate banner & permanent formative disclaimer are visible; weakest_skills hidden
    await expect(
      student.getByRole('note', { name: 'Lưu ý phạm vi tự luyện AI', exact: true }),
    ).toContainText('Không thay thế điểm chính thức');
    await expect(student.getByTestId('practice-warmup-banner')).toContainText(
      'Khởi động chẩn đoán (không cá nhân hóa trước khi hoàn tất đánh giá đầu vào)',
    );
    await expect(
      student.getByRole('region', { name: 'Kỹ năng nên ưu tiên', exact: true }),
    ).toHaveCount(0);

    // 4. Start Reading warmup session -> verify answer keys hidden pre-completion -> submit attempt 1 -> complete & reveal
    const recRegion = student.getByRole('region', { name: 'Gợi ý bài tự luyện', exact: true });
    const readingRecCard = recRegion
      .locator('article')
      .filter({ hasText: 'Khởi động Đọc hiểu tổng quát' });
    await readingRecCard.getByRole('button', { name: 'Bắt đầu bài này', exact: true }).click();

    const readingWs = student.getByTestId('practice-reading-workspace');
    await expect(readingWs).toBeVisible();
    await expect(readingWs.locator('fieldset')).toHaveCount(4);
    await expect(readingWs).not.toContainText('Đáp án:');

    const fieldsets = readingWs.locator('fieldset');
    const qCount = await fieldsets.count();
    for (let i = 0; i < qCount; i += 1) {
      await fieldsets.nth(i).locator('label.practice-option-label').first().click();
    }
    await readingWs.getByRole('button', { name: /Nộp bài Đọc \(lượt 1\/3/ }).click();

    const readingSummary = readingWs.getByRole('region', {
      name: 'Kết quả lượt làm bài Đọc',
      exact: true,
    });
    await expect(readingSummary).toBeVisible();
    await expect(readingSummary).toContainText('câu đúng');

    const completeReadingBtn = readingWs.getByRole('button', {
      name: 'Hoàn thành & xem đáp án',
      exact: true,
    });
    await expect(completeReadingBtn).toBeVisible();
    await completeReadingBtn.click();
    await expect(readingWs).toContainText('Đã hoàn thành');
    await expect(readingWs.locator('.pill', { hasText: /^Đáp án: [A-D]$/ })).toHaveCount(4);

    // 5. Teacher publishes baseline assessment (using internal-v1 -> verifies fallback to ielts-academic-v1) & learning plan
    const assessCreateRes = await write(teacher, '/assessments', {
      enrollment_id: enrollment.id,
      rubric_version: 'internal-v1',
      scores: [
        { skill: 'listening', score: 65, rationale: 'Baseline nghe tốt' },
        { skill: 'speaking', score: 62, rationale: 'Phát âm rõ ràng' },
        { skill: 'reading', score: 70, rationale: 'Đọc hiểu ý chính tốt' },
        { skill: 'writing', score: 48, rationale: 'Cần củng cố mạch lạc đoạn văn' },
      ],
      comment: 'Baseline diagnostic evaluation',
    });
    expect(assessCreateRes.status()).toBe(201);
    const assessment = (await assessCreateRes.json()) as { id: string; version: number };
    expect(
      (
        await write(teacher, `/assessments/${assessment.id}/publications`, {
          version: assessment.version,
        })
      ).status(),
    ).toBe(200);

    const planCreateRes = await write(teacher, `/enrollments/${enrollment.id}/learning-plans`, {
      goal: 'Đạt IELTS Writing 7.0',
      items: [
        {
          skill: 'writing',
          objective: 'Viết đoạn văn Task 2 có luận điểm và ví dụ rõ ràng',
          target_score: 7.0,
          target_date: dateKey(new Date(now + 14 * 86_400_000)),
          goal_requirement: null,
        },
      ],
      base_plan_id: null,
      base_version: 0,
    });
    expect(planCreateRes.status()).toBe(201);
    const plan = (await planCreateRes.json()) as { id: string; version: number };
    expect(
      (
        await write(teacher, `/learning-plans/${plan.id}/publications`, { version: plan.version })
      ).status(),
    ).toBe(200);

    // 6. Student opens /student/lo-trinh, sees per-goal CTA and navigates to Writing goal_rehearsal
    await student.goto(`/student/lo-trinh?ho-so=${enrollment.id}`);
    const goalPracticeLink = student.getByRole('link', { name: /^Tự luyện AI · / });
    await expect(goalPracticeLink).toBeVisible();
    await goalPracticeLink.click();
    await expect(student).toHaveURL(/\/student\/tu-luyen.*muc-tieu=.*ky-nang=writing/);

    // Personalized mode unlocked: warmup banner gone, weakest_skills shown, goal notice & IELTS rubric displayed
    await expect(student.getByTestId('practice-warmup-banner')).toHaveCount(0);
    await expect(
      student.getByRole('region', { name: 'Kỹ năng nên ưu tiên', exact: true }),
    ).toBeVisible();
    await expect(student.locator('body')).toContainText('IELTS Academic');
    await expect(student.locator('body')).toContainText(
      'Đang gắn với mục tiêu từ lộ trình học của bạn',
    );

    // Verify /student/bai-tap also has contextual "Tự luyện AI" CTA link
    await student.goto(`/student/bai-tap?ho-so=${enrollment.id}`);
    await expect(
      student.locator('.page-heading').getByRole('link', { name: 'Tự luyện AI', exact: true }),
    ).toBeVisible();

    // Return to /student/tu-luyen linked to goal and create Writing session -> 2-attempt revision flow
    await student.goto(`/student/lo-trinh?ho-so=${enrollment.id}`);
    await student.getByRole('link', { name: /^Tự luyện AI · / }).click();

    await student
      .getByRole('region', { name: 'Tự chọn cấu hình phiên luyện tập', exact: true })
      .getByRole('button', { name: 'Tạo phiên luyện tập mới', exact: true })
      .click();

    const writingWs = student.getByTestId('practice-writing-workspace');
    await expect(writingWs).toBeVisible();

    const essayAttempt1 = 'i think public transport is good. Cities need more buses.';
    const essayInput = writingWs.getByLabel('Bài viết của bạn', { exact: true });
    await essayInput.fill(essayAttempt1);
    await expect(writingWs).toContainText('Số từ hiện tại: 10 từ');
    await writingWs.getByRole('button', { name: 'Nộp bài Viết (lượt 1/3)', exact: true }).click();

    const feedbackRegion = writingWs.getByRole('region', {
      name: 'Nhận xét bài viết theo rubric',
      exact: true,
    });
    await expect(feedbackRegion).toBeVisible();
    const criteriaList = feedbackRegion.getByRole('list', {
      name: 'Điểm theo từng tiêu chí rubric',
      exact: true,
    });
    await expect(criteriaList).toBeVisible();
    await expect(criteriaList).toContainText('Trích dẫn trong bài viết');
    await expect(feedbackRegion).toContainText('Lỗi cần chỉnh sửa');

    // Revise into stronger Attempt 2 essay and observe delta_from_previous badge
    const essayAttempt2 =
      'Investing in electric public buses reduces traffic congestion significantly across busy urban corridors. ' +
      'For example, dedicated bus lanes help commuters save thirty minutes every morning and cut fine particle emissions. ' +
      'Furthermore, affordable transit connects students from outer neighborhoods to universities and workplaces reliably. ' +
      'Therefore, municipal councils should prioritize clean mass transit before widening inner-city highways.';
    await essayInput.fill(essayAttempt2);
    await writingWs.getByRole('button', { name: 'Nộp bài Viết (lượt 2/3)', exact: true }).click();

    const deltaBadge = feedbackRegion.locator('.practice-delta-badge');
    await expect(deltaBadge).toBeVisible();
    await expect(deltaBadge).toContainText('so với lượt trước');

    await writingWs.getByRole('button', { name: 'Hoàn thành phiên', exact: true }).click();
    await expect(writingWs).toContainText('Đã hoàn thành');

    // 7. Responsive check across all required viewports (320..1440) on /student/tu-luyen
    for (const width of [1440, 1024, 768, 390, 360, 320]) {
      await student.setViewportSize({ width, height: width < 768 ? 844 : 960 });
      const overflowCheck = await student.evaluate(() => ({
        noOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        navCount: document.querySelectorAll('nav.nav-dock a').length,
      }));
      expect(overflowCheck.noOverflow, `Horizontal overflow detected at ${width}px`).toBe(true);
      expect(overflowCheck.navCount).toBe(width >= 768 ? 7 : 6);
    }
  } finally {
    for (const context of contexts) {
      await context.close();
    }
  }
});
