import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { improvementSetup, object, required, text } from './helpers/improvement-live-setup';

const baseURL = process.env['LIVE_BASE_URL'];
const enabled = Boolean(baseURL && process.env['LIVE_IMPROVEMENT_MENTOR_EMAIL']);
const localHttps = Boolean(
  baseURL &&
  new URL(baseURL).protocol === 'https:' &&
  ['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname),
);
async function login(page: Page, email: string) {
  await page.goto('/learn');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(required('LIVE_PASSWORD'));
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Đăng xuất', exact: true })).toBeVisible();
}
const deadline = () => new Date(Date.now() + 2 * 86400000 + 7 * 3600000).toISOString().slice(0, 16);
const response = (page: Page, path: string, method = 'POST') =>
  page.waitForResponse(
    (reply) => reply.request().method() === method && new URL(reply.url()).pathname.endsWith(path),
  );

test.describe('improvement cycle through real HTTPS API and PostgreSQL', () => {
  test.skip(!enabled, 'Requires dedicated LIVE_IMPROVEMENT_* fixture and migration0011.');
  test.use({ baseURL: baseURL ?? 'http://127.0.0.1:5174', ignoreHTTPSErrors: localHttps });
  test('mentor guides practice, releases an unseen task and concludes sourced improvement without confirming the goal', async ({
    page,
    playwright,
    browser,
  }, info) => {
    test.setTimeout(120000);
    const setupAdmin = await playwright.request.newContext({
      baseURL: required('LIVE_BASE_URL'),
      ignoreHTTPSErrors: localHttps,
    });
    const setupMentor = await playwright.request.newContext({
      baseURL: required('LIVE_BASE_URL'),
      ignoreHTTPSErrors: localHttps,
    });
    const learner = await browser.newContext({
      baseURL: required('LIVE_BASE_URL'),
      ignoreHTTPSErrors: localHttps,
    });
    const adminContext = await browser.newContext({
      baseURL: required('LIVE_BASE_URL'),
      ignoreHTTPSErrors: localHttps,
    });
    const failures: string[] = [],
      studentPaths: string[] = [];
    function capture(target: Page) {
      target.on('response', (reply) => {
        if (
          new URL(reply.url()).pathname.startsWith('/api/') &&
          (reply.status() >= 500 || reply.status() === 429)
        )
          failures.push(`${reply.status()} ${new URL(reply.url()).pathname}`);
      });
    }
    try {
      const f = await improvementSetup(setupAdmin, setupMentor);
      capture(page);
      await login(page, required('LIVE_IMPROVEMENT_MENTOR_EMAIL'));
      await page.goto(`/teach/${f.enrollmentId}`);
      await page.getByRole('button', { name: 'Đợt cải thiện', exact: true }).click();
      const panel = page.getByRole('region', { name: 'Đợt cải thiện', exact: true });
      await panel.getByRole('button', { name: 'Mở đợt cải thiện', exact: true }).click();
      const start = page.getByRole('dialog', { name: 'Mở đợt cải thiện', exact: true });
      await start.getByLabel('Bằng chứng ban đầu').selectOption(f.beforeId);
      await start.getByRole('button', { name: 'Chọn bài luyện có hướng dẫn', exact: true }).click();
      await start.getByLabel('Bài luyện có hướng dẫn').selectOption(f.guidedId);
      await start.getByLabel('Hạn bài luyện (giờ Việt Nam)').fill(deadline());
      await start
        .getByLabel('Lý do mở đợt cải thiện')
        .fill('Luyện giải thích dự án trước khi làm nhiệm vụ mới');
      const created = response(page, `/enrollments/${f.enrollmentId}/improvement-cycles`);
      await start.getByRole('button', { name: 'Mở đợt cải thiện', exact: true }).click();
      const createdResponse = await created;
      expect(createdResponse.status()).toBe(201);
      const cycle = object(await createdResponse.json()),
        cycleId = text(cycle['id']),
        tasks = cycle['tasks'];
      if (!Array.isArray(tasks) || !tasks[0]) throw new Error('Missing practice task');
      const practiceId = text(object(tasks[0])['assignment_id']);
      await expect(panel).toContainText('Đang luyện');
      await expect(panel.getByRole('button', { name: 'Chọn bài tái đánh giá' })).toHaveCount(0);
      const student = await learner.newPage();
      capture(student);
      student.on('request', (request) => studentPaths.push(new URL(request.url()).pathname));
      await login(student, required('LIVE_IMPROVEMENT_STUDENT_EMAIL'));
      async function submit(assignmentId: string, answer: string) {
        await student.goto(`/learn?enrollment_id=${f.enrollmentId}`);
        await student.getByRole('button', { name: 'Đợt cải thiện', exact: true }).click();
        await student
          .getByRole('region', { name: 'Đợt cải thiện', exact: true })
          .locator(`a[href$="#assignment-${assignmentId}"]`)
          .click();
        expect(new URL(student.url()).searchParams.get('enrollment_id')).toBe(f.enrollmentId);
        const assignment = student.locator(`[data-assignment-id="${assignmentId}"]`);
        await expect(assignment).toBeInViewport();
        await assignment.getByRole('button', { name: 'Mở bài nộp', exact: true }).click();
        await assignment.getByLabel('Nội dung bài làm').fill(answer);
        const submitted = response(student, `/assignments/${assignmentId}/submission`, 'PUT');
        await assignment.getByRole('button', { name: 'Nộp bài', exact: true }).click();
        expect((await submitted).status()).toBe(201);
      }
      async function review(assignmentId: string) {
        await page.reload();
        await page.getByRole('button', { name: 'Đợt cải thiện', exact: true }).click();
        const assignment = page.locator(`[data-assignment-id="${assignmentId}"]`);
        await assignment.getByRole('button', { name: 'Mở bài nộp', exact: true }).click();
        await assignment.getByLabel('Điểm bài nộp (0–100)').fill('75');
        await assignment
          .getByLabel('Nhận xét bài nộp')
          .fill('Đã đối chiếu cách trình bày với tiêu chí');
        const reviewed = page.waitForResponse(
          (reply) =>
            reply.request().method() === 'POST' &&
            new URL(reply.url()).pathname.endsWith('/reviews'),
        );
        await assignment.getByRole('button', { name: 'Lưu đánh giá bài nộp', exact: true }).click();
        expect((await reviewed).status()).toBe(200);
      }
      await submit(practiceId, 'I used the outline to describe my role, work and result.');
      await review(practiceId);
      await panel.getByRole('button', { name: 'Chọn bài tái đánh giá' }).click();
      await panel.getByRole('radio', { name: /Giải thích một dự án mới/ }).check();
      await panel.getByLabel('Hạn tái đánh giá (giờ Việt Nam)').fill(deadline());
      const released = response(page, `/improvement-cycles/${cycleId}/reassessments`);
      await panel.getByRole('button', { name: 'Giao bài tái đánh giá', exact: true }).click();
      const releasedResponse = await released;
      expect(releasedResponse.status()).toBe(201);
      const releasedTasks = object(await releasedResponse.json())['tasks'];
      if (!Array.isArray(releasedTasks)) throw new Error('Missing reassessment tasks');
      const reassessment = releasedTasks
        .map(object)
        .find((task) => task['phase'] === 'reassessment');
      if (!reassessment) throw new Error('Missing reassessment task');
      const reassessmentId = text(reassessment['assignment_id']);
      expect(reassessmentId).not.toBe(practiceId);
      expect(reassessment['content_id']).toBe(f.independentId);
      await submit(
        reassessmentId,
        'On another project I measured the result, explained tradeoffs and answered questions independently.',
      );
      await review(reassessmentId);
      await panel.getByLabel('Mức thực hiện sau tái đánh giá').selectOption('independent');
      await panel
        .getByLabel('Nhận xét từ bài tái đánh giá')
        .fill('Trình bày dự án mới độc lập, không dùng gợi ý');
      const observed = response(page, `/enrollments/${f.enrollmentId}/criterion-observations`);
      await panel.getByRole('button', { name: 'Ghi nhận sau tái đánh giá' }).click();
      const observedResponse = await observed;
      expect(observedResponse.status()).toBe(201);
      const afterId = text(object(await observedResponse.json())['id']);
      await panel.getByLabel('Bằng chứng sau tái đánh giá').selectOption(afterId);
      await panel.getByLabel('Kết luận của mentor').selectOption('improved');
      await panel
        .getByLabel('Lý do kết luận')
        .fill('Từ cần hỗ trợ sang thực hiện độc lập trên nhiệm vụ mới');
      const concluded = response(page, `/improvement-cycles/${cycleId}/conclusions`);
      await panel.getByRole('button', { name: 'Lưu kết luận đợt cải thiện' }).click();
      expect((await concluded).status()).toBe(201);
      await expect(panel).toContainText('Có cải thiện');
      await expect(panel).toContainText('Trước luyện tập: Làm được khi hỗ trợ');
      await expect(panel).toContainText('Sau tái đánh giá: Thực hiện độc lập');
      const evidenceResponse = await page.request.get(
        `/api/v1/enrollments/${f.enrollmentId}/goal-evidence?plan_id=${f.planId}`,
      );
      expect(evidenceResponse.status()).toBe(200);
      const finalCriteria = object(await evidenceResponse.json())['criteria'];
      if (!Array.isArray(finalCriteria)) throw new Error('Missing criterion evidence');
      expect(
        finalCriteria.map(object).find((criterion) => criterion['id'] === f.criterionId)?.[
          'achieved'
        ],
      ).toBe(false);
      await panel.screenshot({ path: info.outputPath('mentor-improvement-conclusion.png') });
      await student.reload();
      await student.getByRole('button', { name: 'Đợt cải thiện', exact: true }).click();
      const studentPanel = student.getByRole('region', { name: 'Đợt cải thiện', exact: true });
      await expect(studentPanel).toContainText('Có cải thiện');
      await expect(
        studentPanel.getByRole('button', { name: 'Lưu kết luận đợt cải thiện' }),
      ).toHaveCount(0);
      await student.setViewportSize({ width: 390, height: 844 });
      expect(
        await student.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(390);
      await studentPanel.screenshot({ path: info.outputPath('student-improvement-mobile.png') });
      const admin = await adminContext.newPage();
      capture(admin);
      await login(admin, required('LIVE_IMPROVEMENT_ADMIN_EMAIL'));
      await admin.goto(`/teach/${f.enrollmentId}`);
      await admin.getByRole('button', { name: 'Đợt cải thiện', exact: true }).click();
      const adminPanel = admin.getByRole('region', { name: 'Đợt cải thiện', exact: true });
      await expect(adminPanel).toContainText('Có cải thiện');
      await expect(adminPanel.getByRole('button')).toHaveCount(0);
      expect(
        studentPaths.some(
          (path) => path.includes('reassessment-candidates') || path.includes('learning-content'),
        ),
      ).toBe(false);
      expect(failures).toEqual([]);
    } finally {
      await setupAdmin.dispose();
      await setupMentor.dispose();
      await learner.close();
      await adminContext.close();
    }
  });
});
