import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { identityFixture, signIn, write } from './learning-fixture';

test('Student AI consent toggle disables AI generation across Learner & Teacher while keeping Leitner deck available', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('QA origin required');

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

    const courseRes = await write(admin, '/courses', {
      code: 'CONSENT-' + randomUUID().slice(0, 6),
      title: 'IELTS Consent Guard Track',
      package_units: 6,
      price_vnd: 2400000,
      onboarding_policy: 'flexible',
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

    // Student opens AI Self-Practice workspace -> open Settings popover to manage AI Consent
    await student.goto(`/student/tu-luyen?ho-so=${enrollment.id}`);
    await student.getByTestId('ai-practice-settings-btn').click();
    const consentCard = student.getByTestId('ai-consent-card');
    await expect(consentCard).toBeVisible();
    await expect(consentCard).toContainText('Quyền đồng thuận AI: Đang bật');

    const createBtn = student
      .getByRole('region', { name: 'Tự chọn cấu hình phiên luyện tập', exact: true })
      .getByRole('button', { name: 'Tạo phiên luyện tập mới', exact: true });
    await expect(createBtn).toBeEnabled();

    // Toggle AI consent OFF
    const toggleBtn = student.getByTestId('ai-consent-toggle-btn');
    await toggleBtn.click();
    await expect(consentCard).toContainText('Quyền đồng thuận AI: Đang tắt');
    await expect(student.getByTestId('ai-consent-off-banner')).toBeVisible();
    await expect(createBtn).toBeDisabled();

    // Verify Teacher AI job creation is rejected with 409 AI_CONSENT_REQUIRED
    const blockedTeacherJob = await write(teacher, '/ai-jobs', {
      task_kind: 'assignment_suggestion',
      enrollment_id: enrollment.id,
      focus_skill: 'writing',
    });
    expect(blockedTeacherJob.status()).toBe(409);
    const blockedBody = (await blockedTeacherJob.json()) as { code: string };
    expect(blockedBody.code).toBe('AI_CONSENT_REQUIRED');

    // Verify review deck lives under dedicated Ôn tập & Sổ tay sidebar route and renders without errors while AI consent is off
    const railNav = student.locator('.learner-fleet-rail nav.nav-dock');
    await railNav.getByRole('link', { name: 'Ôn tập & Sổ tay', exact: true }).click();
    await expect(
      student.getByRole('region', { name: 'Bộ thẻ ôn tập FSRS', exact: true }),
    ).toBeVisible();

    // Return to Luyện 4 kỹ năng, toggle AI consent back ON -> session creation re-enables and Teacher AI succeeds
    await railNav.getByRole('link', { name: 'Luyện 4 kỹ năng', exact: true }).click();
    await student.getByTestId('ai-practice-settings-btn').click();
    await student.getByTestId('ai-consent-toggle-btn').click();
    await expect(student.getByTestId('ai-consent-card')).toContainText(
      'Quyền đồng thuận AI: Đang bật',
    );
    await student.keyboard.press('Escape');
    await expect(createBtn).toBeEnabled();

    const allowedTeacherJob = await write(teacher, '/ai-jobs', {
      task_kind: 'assignment_suggestion',
      enrollment_id: enrollment.id,
      focus_skill: 'writing',
    });
    expect(allowedTeacherJob.status()).toBe(201);
  } finally {
    await Promise.all(contexts.map((ctx) => ctx.close()));
  }
});
