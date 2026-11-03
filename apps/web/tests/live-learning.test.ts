import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const liveBase = process.env['LIVE_BASE_URL'];
const studentEmail = process.env['LIVE_STUDENT_EMAIL'];
const mentorEmail = process.env['LIVE_MENTOR_EMAIL'];
const password = process.env['LIVE_PASSWORD'];
const enrollmentId = process.env['LIVE_ENROLLMENT_ID'];
const itemId = process.env['LIVE_ITEM_ID'];
const answerIndex = process.env['LIVE_ANSWER_INDEX'];
const configured = Boolean(
  liveBase && studentEmail && mentorEmail && password && enrollmentId && itemId && answerIndex,
);
const localHttps = Boolean(
  liveBase &&
  new URL(liveBase).protocol === 'https:' &&
  ['localhost', '127.0.0.1'].includes(new URL(liveBase).hostname),
);
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected an API object');
  return value as Record<string, unknown>;
}
function id(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9-]{36}$/.test(value))
    throw new Error('Expected a resource ID');
  return value;
}
async function login(page: Page, email: string, secret: string) {
  await page.goto('/learn');
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(secret);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Đăng xuất', exact: true })).toBeVisible();
}
async function selectEnrollment(page: Page, mentor: boolean) {
  await page
    .locator(
      `a[href="${mentor ? `/teach/${enrollmentId}` : `/learn?enrollment_id=${enrollmentId}`}"]`,
    )
    .click();
  await expect(
    page.getByRole('heading', {
      name: mentor ? 'Theo dõi mục tiêu học tập' : 'Việc học của tôi',
      exact: true,
    }),
  ).toBeVisible();
}
function mutation(page: Page, path: string, method = 'POST') {
  return page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/v1${path}`) && response.request().method() === method,
  );
}
interface ApiFailure {
  time: string;
  method: string;
  path: string;
  status: number;
  trace_id: string | null;
}
const apiFailures = new WeakMap<Page, ApiFailure[]>();
function recordServerFailures(page: Page, failures: ApiFailure[] = []) {
  apiFailures.set(page, failures);
  page.on('response', (response) => {
    if (
      (response.status() >= 500 || response.status() === 429) &&
      new URL(response.url()).pathname.startsWith('/api/')
    ) {
      const failure = {
        time: new Date().toISOString(),
        method: response.request().method(),
        path: new URL(response.url()).pathname,
        status: response.status(),
        trace_id: response.headers()['x-trace-id'] ?? null,
      };
      failures.push(failure);
      console.error(JSON.stringify({ event: 'live_api_failure', ...failure }));
    }
  });
}
test.describe('live learning integration with real API and PostgreSQL fixture', () => {
  test.skip(!configured, 'Requires an isolated HTTPS API fixture configured by LIVE_* variables.');
  test.use({ baseURL: liveBase ?? 'http://127.0.0.1:5174', ignoreHTTPSErrors: localHttps });
  test.describe.configure({ mode: 'serial' });
  test.beforeEach(({ page }) => recordServerFailures(page));
  test.afterEach(({ page }) => expect(apiFailures.get(page) ?? []).toEqual([]));
  test('student submits practice, retains grade after reload and clears the session on logout', async ({
    page,
    context,
  }, testInfo) => {
    if (!studentEmail || !password || !enrollmentId || !itemId || answerIndex === undefined)
      throw new Error('LIVE_* fixture missing');
    await login(page, studentEmail, password);
    await selectEnrollment(page, false);
    const item = page.locator(`[data-practice-item-id="${itemId}"]`).first();
    await expect(page.locator(`[data-practice-item-id="${itemId}"]`)).toHaveCount(1);
    await expect(page.locator(`a[href$="#practice-${itemId}"]`)).toBeVisible();
    await item.getByRole('button', { name: 'Mở bài luyện', exact: true }).click();
    const before = await page.request.get(`/api/v1/practice-items/${itemId}`);
    expect(before.status()).toBe(200);
    const payload: unknown = await before.json();
    expect(payload).not.toHaveProperty('correct_index');
    expect(payload).not.toHaveProperty('explanation');
    await item.getByRole('radio').nth(Number(answerIndex)).check();
    const stored = mutation(page, `/practice-items/${itemId}/attempts`);
    await item.getByRole('button', { name: 'Nộp câu trả lời', exact: true }).click();
    expect((await stored).status()).toBe(201);
    await expect(item.getByRole('status').filter({ hasText: 'Trả lời đúng' })).toBeVisible();
    await expect(item.getByText('Ôn tiếp:', { exact: false })).toBeVisible();
    await item.getByRole('button', { name: 'Đã xem, cập nhật lịch ôn', exact: true }).click();
    await page.reload();
    const persisted = page.locator(`[data-practice-item-id="${itemId}"]`).first();
    await persisted.getByRole('button', { name: 'Mở bài luyện', exact: true }).click();
    await expect(persisted.getByText('Lần gần nhất: Trả lời đúng', { exact: false })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('student-practice.png'), fullPage: true });
    const session = (await context.cookies()).find((cookie) => cookie.name.includes('session'));
    expect(session?.httpOnly).toBe(true);
    expect(session?.secure).toBe(true);
    expect(
      await page.evaluate(() =>
        Object.keys(localStorage).filter((key) => /token|session|csrf/i.test(key)),
      ),
    ).toEqual([]);
    await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Đăng nhập', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sổ lỗi cá nhân', exact: true })).toHaveCount(0);
    expect((await page.request.get('/api/v1/auth/me')).status()).toBe(401);
  });
  test('mentor approves a task, student submits it, mentor reviews it and approves a plan draft', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    if (
      !mentorEmail ||
      !studentEmail ||
      !password ||
      !enrollmentId ||
      !itemId ||
      answerIndex === undefined
    )
      throw new Error('LIVE_* fixture missing');
    await login(page, mentorEmail, password);
    await selectEnrollment(page, true);
    const initialWorkspace = object(
      await (
        await page.request.get(`/api/v1/enrollments/${enrollmentId}/learning-workspace`)
      ).json(),
    );
    const publishedPlanId = id(object(initialWorkspace['plan'])['id']);
    const generated = mutation(page, `/enrollments/${enrollmentId}/task-recommendations`);
    await page
      .getByRole('button', { name: 'Đề xuất bài luyện theo bằng chứng', exact: true })
      .click();
    const generatedResponse = await generated;
    expect(generatedResponse.status()).toBe(200);
    const candidates = object(await generatedResponse.json())['items'];
    if (!Array.isArray(candidates) || !candidates.length) throw new Error('No task recommendation');
    const recommendationId = id(object(candidates[0])['id']);
    const criterionId = id(object(candidates[0])['criterion_id']);
    const task = page.locator(`[data-recommendation-id="${recommendationId}"]`);
    await expect(task.getByText('Chờ mentor duyệt', { exact: false })).toBeVisible();
    await expect(
      task.getByRole('heading', { name: 'Bài tập dự kiến giao', exact: true }),
    ).toBeVisible();
    await task.getByRole('button', { name: 'Xem bài dự kiến', exact: true }).click();
    await expect(task.getByText('Choose the correct past tense', { exact: true })).toBeVisible();
    await expect(task.getByRole('listitem').filter({ hasText: 'I built it' })).toBeVisible();
    await task.getByText(/^Bằng chứng của đề xuất/).click();
    await expect(task.getByText('Quan sát năng lực', { exact: false }).first()).toBeVisible();
    await task
      .getByLabel('Lý do duyệt đề xuất', { exact: true })
      .fill('Verify independent past-project explanation');
    const tomorrow = new Date(Date.now() + 86_400_000);
    const localDeadline = new Date(tomorrow.getTime() + 7 * 60 * 60_000).toISOString().slice(0, 16);
    await task.getByLabel('Hạn nộp bài (giờ Việt Nam)', { exact: true }).fill(localDeadline);
    const approved = mutation(page, `/learning-recommendations/${recommendationId}/decisions`);
    await task.getByRole('button', { name: 'Duyệt và giao bài', exact: true }).click();
    const approval = await approved;
    expect(approval.status()).toBe(200);
    const assignmentId = id(object(await approval.json())['assignment_id']);
    const observationReason = `Independently explains the past project with a correct past-tense example (${assignmentId}).`;
    const learnerContext = await browser.newContext({
      ...(liveBase ? { baseURL: liveBase } : {}),
      ignoreHTTPSErrors: localHttps,
    });
    try {
      const learner = await learnerContext.newPage();
      recordServerFailures(learner, apiFailures.get(page));
      await login(learner, studentEmail, password);
      await selectEnrollment(learner, false);
      await learner.locator(`a[href$="#assignment-${assignmentId}"]`).click();
      expect(new URL(learner.url()).searchParams.get('enrollment_id')).toBe(enrollmentId);
      const assignment = learner.locator(`[data-assignment-id="${assignmentId}"]`);
      await expect(assignment).toBeInViewport();
      await assignment.getByRole('button', { name: 'Mở bài nộp', exact: true }).click();
      await assignment
        .getByLabel('Nội dung bài làm', { exact: true })
        .fill('I built a project and explained how the team tested it.');
      const extraPractice = learner.locator(`[data-practice-item-id="${itemId}"]`).first();
      await extraPractice.getByRole('button', { name: 'Mở bài luyện', exact: true }).click();
      await extraPractice.getByRole('radio').nth(Number(answerIndex)).check();
      const practiceStored = mutation(learner, `/practice-items/${itemId}/attempts`);
      await extraPractice.getByRole('button', { name: 'Nộp câu trả lời', exact: true }).click();
      expect((await practiceStored).status()).toBe(201);
      await extraPractice
        .getByRole('button', { name: 'Đã xem, cập nhật lịch ôn', exact: true })
        .click();
      await expect(assignment.getByLabel('Nội dung bài làm', { exact: true })).toHaveValue(
        'I built a project and explained how the team tested it.',
      );
      const notSubmitted = await learner.request.get(
        `/api/v1/assignments/${assignmentId}/submission`,
      );
      expect(notSubmitted.status()).toBe(404);
      const submitted = mutation(learner, `/assignments/${assignmentId}/submission`, 'PUT');
      await assignment.getByRole('button', { name: 'Nộp bài', exact: true }).click();
      const submissionResponse = await submitted;
      expect(submissionResponse.status()).toBe(201);
      const submissionId = id(object(await submissionResponse.json())['id']);
      await learner.reload();
      const learnerAssignment = learner.locator(`[data-assignment-id="${assignmentId}"]`);
      await learnerAssignment.getByRole('button', { name: 'Mở bài nộp', exact: true }).click();
      await expect(learnerAssignment.getByLabel('Nội dung bài làm', { exact: true })).toHaveValue(
        'I built a project and explained how the team tested it.',
      );
      await expect(learner.locator(`a[href$="#assignment-${assignmentId}"]`)).toHaveCount(0);
      await page.reload();
      const teacherAssignment = page.locator(`[data-assignment-id="${assignmentId}"]`);
      await teacherAssignment.getByRole('button', { name: 'Mở bài nộp', exact: true }).click();
      await teacherAssignment.getByLabel('Điểm bài nộp (0–100)', { exact: true }).fill('85');
      await teacherAssignment
        .getByLabel('Nhận xét bài nộp', { exact: true })
        .fill('Clear past-tense explanation; verify with another task.');
      const reviewed = mutation(page, `/submissions/${submissionId}/reviews`);
      await teacherAssignment
        .getByRole('button', { name: 'Lưu đánh giá bài nộp', exact: true })
        .click();
      expect((await reviewed).status()).toBe(200);
      const reviewedTeacherAssignment = page.locator(`[data-assignment-id="${assignmentId}"]`);
      await reviewedTeacherAssignment
        .getByLabel('Tiêu chí của bài nộp', { exact: true })
        .selectOption(criterionId);
      await reviewedTeacherAssignment
        .getByLabel('Mức thực hiện trong bài nộp', { exact: true })
        .selectOption('independent');
      await reviewedTeacherAssignment
        .getByLabel('Bằng chứng năng lực trong bài nộp', { exact: true })
        .fill(observationReason);
      const observed = mutation(page, `/enrollments/${enrollmentId}/criterion-observations`);
      await reviewedTeacherAssignment
        .getByRole('button', { name: 'Ghi nhận năng lực từ bài nộp', exact: true })
        .click();
      expect((await observed).status()).toBe(201);
      await learner.reload();
      await expect(learner.getByText(observationReason, { exact: true })).toBeVisible();
      await expect(learner.getByText('Mentor đã xác nhận đạt', { exact: true })).toHaveCount(0);
      const reviewedAssignment = learner.locator(`[data-assignment-id="${assignmentId}"]`);
      await reviewedAssignment.getByRole('button', { name: 'Mở bài nộp', exact: true }).click();
      await expect(reviewedAssignment.getByRole('status')).toContainText('Điểm: 85');
      await expect(
        reviewedAssignment.getByRole('button', { name: 'Lưu bài nộp', exact: true }),
      ).toBeDisabled();
      const proposalCreated = mutation(page, `/enrollments/${enrollmentId}/plan-recommendations`);
      await page.getByRole('button', { name: 'Đề xuất điều chỉnh lộ trình', exact: true }).click();
      const proposalResponse = await proposalCreated;
      expect(proposalResponse.status()).toBe(201);
      const proposalData = object(await proposalResponse.json());
      const proposalId = id(proposalData['id']);
      const proposal = page.locator(`[data-recommendation-id="${proposalId}"]`);
      await expect(
        proposal.getByRole('heading', { name: 'Nội dung đề xuất', exact: true }),
      ).toBeVisible();
      await expect(proposal.getByText('Kiểm tra độc lập:', { exact: false })).toBeVisible();
      await proposal.getByText(/^Bằng chứng của đề xuất/).click();
      await expect(proposal.getByText('Kết quả luyện tập', { exact: false })).toBeVisible();
      await proposal
        .getByLabel('Lý do duyệt đề xuất', { exact: true })
        .fill('Use demonstrated practice to plan independent verification.');
      await proposal.screenshot({ path: testInfo.outputPath('mentor-proposal.png') });
      const draftCreated = mutation(page, `/learning-recommendations/${proposalId}/decisions`);
      await proposal.getByRole('button', { name: 'Duyệt thành bản nháp', exact: true }).click();
      const draftResponse = await draftCreated;
      expect(draftResponse.status()).toBe(200);
      const draftId = id(object(await draftResponse.json())['draft_plan_id']);
      await expect(
        page.getByRole('button', { name: 'Công bố lộ trình', exact: true }),
      ).toBeVisible();
      await page.reload();
      const mentorWorkspace = object(
        await (
          await page.request.get(`/api/v1/enrollments/${enrollmentId}/learning-workspace`)
        ).json(),
      );
      expect(object(mentorWorkspace['plan'])).toMatchObject({ id: draftId, status: 'draft' });
      await learner.reload();
      const learnerWorkspace = object(
        await (
          await learner.request.get(`/api/v1/enrollments/${enrollmentId}/learning-workspace`)
        ).json(),
      );
      expect(object(learnerWorkspace['plan'])).toMatchObject({
        id: publishedPlanId,
        status: 'published',
      });
      await expect(
        learner.getByRole('button', { name: 'Công bố lộ trình', exact: true }),
      ).toHaveCount(0);
      const finalAssignment = learner.locator(`[data-assignment-id="${assignmentId}"]`);
      await finalAssignment.getByRole('button', { name: 'Mở bài nộp', exact: true }).click();
      await expect(finalAssignment.getByRole('status')).toContainText('Điểm: 85');
      await learner.screenshot({
        path: testInfo.outputPath('student-reviewed-assignment.png'),
        fullPage: true,
      });
    } finally {
      await learnerContext.close();
    }
  });
});
