import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';

const base = process.env['LIVE_BASE_URL'];
const student = process.env['LIVE_STUDENT_EMAIL'];
const mentor = process.env['LIVE_MENTOR_EMAIL'];
const password = process.env['LIVE_PASSWORD'];
const enrollmentId = process.env['LIVE_ENROLLMENT_ID'];
const planId = process.env['LIVE_PLAN_ID'];
const configured = Boolean(base && student && mentor && password && enrollmentId && planId);
const localHttps = Boolean(
  base &&
  new URL(base).protocol === 'https:' &&
  ['localhost', '127.0.0.1'].includes(new URL(base).hostname),
);
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected API object');
  return value as Record<string, unknown>;
}
function text(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Expected string');
  return value;
}
async function apiLogin(api: APIRequestContext, email: string, secret: string) {
  const initial = await api.get('/api/v1/auth/csrf');
  expect(initial.status()).toBe(200);
  const response = await api.post('/api/v1/auth/sessions', {
    headers: {
      Origin: base ?? '',
      'X-CSRF-Token': text(object(await initial.json())['csrf_token']),
    },
    data: { email, password: secret },
  });
  expect(response.status()).toBe(201);
  return text(object(await response.json())['csrf_token']);
}
async function login(page: Page, email: string, secret: string) {
  await page.goto(`/learn?enrollment_id=${enrollmentId}`);
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(secret);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Đăng xuất', exact: true })).toBeVisible();
}
test.describe('learning review using real HTTPS API and PostgreSQL', () => {
  test.skip(!configured, 'Requires dedicated local HTTPS learning fixture LIVE_*');
  test.use({ baseURL: base ?? 'http://127.0.0.1:5174', ignoreHTTPSErrors: localHttps });
  test('student and mentor see actionable facts while stage completion remains separate from goal achievement', async ({
    page,
    playwright,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    if (!base || !student || !mentor || !password || !enrollmentId || !planId)
      throw new Error('LIVE_* missing');
    const setup = await playwright.request.newContext({
      baseURL: base,
      ignoreHTTPSErrors: localHttps,
    });
    const failures: { status: number; path: string }[] = [];
    const capture = (target: Page) =>
      target.on('response', (response) => {
        if (
          new URL(response.url()).pathname.startsWith('/api/') &&
          (response.status() === 429 || response.status() >= 500)
        )
          failures.push({ status: response.status(), path: new URL(response.url()).pathname });
      });
    capture(page);
    try {
      const csrf = await apiLogin(setup, mentor, password);
      const headers = { Origin: base, 'X-CSRF-Token': csrf };
      const assessment = await setup.post('/api/v1/assessments', {
        headers,
        data: {
          enrollment_id: enrollmentId,
          rubric_version: 'internal-v1',
          scores: ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
            skill,
            score: 75,
            rationale: 'Local review-sheet fixture',
          })),
          comment: 'Follow-up for real review-sheet journey',
        },
      });
      expect(assessment.status()).toBe(201);
      const assessmentId = text(object(await assessment.json())['id']);
      const publication = await setup.post(`/api/v1/assessments/${assessmentId}/publications`, {
        headers: { ...headers, 'Idempotency-Key': randomUUID() },
        data: { version: 1 },
      });
      expect(publication.status()).toBe(200);
      const stagesResponse = await setup.get(`/api/v1/learning-plans/${planId}/stage-progress`);
      expect(stagesResponse.status()).toBe(200);
      const stages = object(await stagesResponse.json())['items'];
      if (!Array.isArray(stages) || !stages[0]) throw new Error('Fixture needs a published stage');
      const stage = object(stages[0]);
      const stageUpdate = await setup.put(
        `/api/v1/learning-plans/${planId}/stage-progress/${text(stage['item_id'])}`,
        {
          headers,
          data: {
            version: stage['version'],
            status: 'completed',
            reason: 'Completed activity; not a claim of goal mastery',
          },
        },
      );
      expect(stageUpdate.status()).toBe(200);
      const assignment = await setup.post('/api/v1/assignments', {
        headers,
        data: {
          enrollment_id: enrollmentId,
          title: 'Follow-up task needing attention',
          instructions: 'Explain what you still need help with.',
          due_at: new Date(Date.now() + 4000).toISOString(),
        },
      });
      expect(assignment.status()).toBe(201);
      const assignmentId = text(object(await assignment.json())['id']);
      await expect
        .poll(
          async () => {
            const response = await setup.get(`/api/v1/enrollments/${enrollmentId}/learning-review`);
            expect(response.status()).toBe(200);
            return object(object(await response.json())['workload'])['overdue_assignments'];
          },
          { timeout: 12000, intervals: [1000] },
        )
        .toBeGreaterThan(0);

      const historyRequests: string[] = [];
      page.on('request', (request) => {
        if (new URL(request.url()).pathname.endsWith('/learning-history'))
          historyRequests.push(request.url());
      });
      await login(page, student, password);
      let reviewRequests = 0;
      page.on('request', (request) => {
        if (new URL(request.url()).pathname.endsWith('/learning-review')) reviewRequests++;
      });
      await page.getByRole('button', { name: 'Rà soát việc học', exact: true }).click();
      const sheet = page.getByRole('region', { name: 'Rà soát việc học', exact: true });
      await expect(sheet).toBeVisible();
      await expect(sheet.locator(`a[href$="#assignment-${assignmentId}"]`)).toBeVisible();
      await sheet.locator(`a[href$="#assignment-${assignmentId}"]`).click();
      await expect(page).toHaveURL(new RegExp(`#assignment-${assignmentId}$`));
      expect(new URL(page.url()).pathname).toBe('/learn');
      expect(new URL(page.url()).searchParams.get('enrollment_id')).toBe(enrollmentId);
      await expect(page.locator(`[data-assignment-id="${assignmentId}"]`)).toBeInViewport();
      expect(reviewRequests).toBeGreaterThan(0);
      expect(historyRequests).toEqual([]);
      const read = await page.request.get(`/api/v1/enrollments/${enrollmentId}/learning-review`);
      expect(read.status()).toBe(200);
      const body = object(await read.json());
      expect(object(body['criteria_summary'])['confirmed']).toBe(0);
      expect(object(object(body['stages'])['summary'])['completed']).toBeGreaterThan(0);
      const skills = object(body['progress'])['skills'];
      if (!Array.isArray(skills)) throw new Error('Skills missing');
      expect(skills.map(object).find((row) => row['skill'] === 'speaking')).toMatchObject({
        baseline: 50,
        latest: 75,
        delta: 25,
      });
      expect(
        (await page.request.get(`/api/v1/enrollments/${enrollmentId}/learning-history`)).status(),
      ).toBe(403);
      await page.reload();
      await page.getByRole('button', { name: 'Rà soát việc học', exact: true }).click();
      await expect(
        page
          .getByRole('region', { name: 'Rà soát việc học', exact: true })
          .locator(`a[href$="#assignment-${assignmentId}"]`),
      ).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('student-review.png'), fullPage: true });

      const mentorContext = await browser.newContext({
        baseURL: base,
        ignoreHTTPSErrors: localHttps,
      });
      try {
        const teacherPage = await mentorContext.newPage();
        capture(teacherPage);
        await login(teacherPage, mentor, password);
        await teacherPage.goto(`/teach/${enrollmentId}`);
        await teacherPage.getByRole('button', { name: 'Rà soát việc học', exact: true }).click();
        await expect(
          teacherPage
            .getByRole('region', { name: 'Rà soát việc học', exact: true })
            .locator(`a[href$="#assignment-${assignmentId}"]`),
        ).toBeVisible();
        await teacherPage.screenshot({
          path: testInfo.outputPath('mentor-review.png'),
          fullPage: true,
        });
      } finally {
        await mentorContext.close();
      }
      expect(failures).toEqual([]);
    } finally {
      await setup.dispose();
    }
  });
});
