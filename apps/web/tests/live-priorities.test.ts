import { expect, test } from '@playwright/test';
import type { Page, Response } from '@playwright/test';

const baseURL = process.env['LIVE_BASE_URL'];
const enabled = Boolean(baseURL && process.env['LIVE_PRIORITY_PLAN_ENROLLMENT_ID']);
const localHttps = Boolean(
  baseURL &&
  new URL(baseURL).protocol === 'https:' &&
  ['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname),
);
function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing fixture variable ${name}`);
  return value;
}
function object(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Expected API object');
  return input as Record<string, unknown>;
}
function id(input: unknown) {
  const value = object(input)['id'];
  if (typeof value !== 'string') throw new Error('Expected resource ID');
  return value;
}
function response(page: Page, path: string, method = 'POST') {
  return page.waitForResponse(
    (reply) => new URL(reply.url()).pathname.endsWith(path) && reply.request().method() === method,
  );
}
async function status(reply: Promise<Response>, expected: number) {
  const value = await reply;
  expect(value.status(), new URL(value.url()).pathname).toBe(expected);
  return value;
}
async function login(page: Page, email: string) {
  await page.goto('/learn');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(env('LIVE_PASSWORD'));
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Đăng xuất', exact: true })).toBeVisible();
}
const futureDate = (days = 2) =>
  new Date(Date.now() + 7 * 3600000 + days * 86400000).toISOString().slice(0, 10);

test.describe('priority learning UI through HTTPS and real PostgreSQL', () => {
  test.skip(!enabled, 'Requires isolated learning-live-fixture with LIVE_PRIORITY_* actors.');
  test.use({ baseURL, ignoreHTTPSErrors: localHttps });
  test.describe.configure({ mode: 'serial' });
  const errors = new WeakMap<Page, string[]>();
  let assignmentId = '',
    submissionId = '',
    publishedId = '';
  test.beforeEach(({ page }) => {
    const failures: string[] = [];
    errors.set(page, failures);
    page.on('response', (reply) => {
      if (
        (reply.status() >= 500 || reply.status() === 429) &&
        new URL(reply.url()).pathname.startsWith('/api/')
      )
        failures.push(`${reply.status()} ${new URL(reply.url()).pathname}`);
    });
  });
  test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));

  test('mentor creates and edits three stages, preserves writing criteria, publishes and assigns real homework', async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(90_000);
    const enrollment = env('LIVE_PRIORITY_PLAN_ENROLLMENT_ID');
    await login(page, env('LIVE_PRIORITY_PLAN_MENTOR_EMAIL'));
    await page.getByRole('link', { name: 'Mở hồ sơ Minh Anh – Lộ trình', exact: true }).click();
    await expect(
      page.getByText('Trình bày kết quả công việc bằng tiếng Anh', { exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Thông tin liên hệ', { exact: true })).toHaveCount(0);
    const card = page
      .locator('[data-slot="card"]')
      .filter({ has: page.getByRole('heading', { name: 'Lộ trình và tiêu chí', exact: true }) });
    await card
      .getByLabel('Mục tiêu', { exact: true })
      .fill('Trình bày và trao đổi về dự án công việc');
    await card.getByRole('button', { name: 'Thêm chặng', exact: true }).click();
    const third = card.getByRole('group', { name: 'Chặng 3', exact: true });
    await third
      .getByLabel('Nội dung chặng', { exact: true })
      .fill('Trả lời câu hỏi sau phần trình bày');
    await third.getByLabel('Kỹ năng', { exact: true }).selectOption('speaking');
    await third.getByLabel('Điểm mục tiêu (không bắt buộc)', { exact: true }).fill('0');
    await third.getByLabel('Mốc thời gian chặng 3', { exact: true }).fill(futureDate(7));
    const created = response(page, `/enrollments/${enrollment}/learning-plans`);
    await card.getByRole('button', { name: 'Tạo bản nháp lộ trình', exact: true }).click();
    const draft = object(await (await status(created, 201)).json()),
      draftId = id(draft);
    expect(draft['items']).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          objective: 'Trả lời câu hỏi sau phần trình bày',
          target_score: 0,
        }),
      ]),
    );
    await expect(
      card.getByRole('button', { name: 'Lưu bản nháp lộ trình', exact: true }),
    ).toBeVisible();
    await card
      .getByLabel('Nội dung chặng', { exact: true })
      .nth(2)
      .fill('Trao đổi về kết quả và bài học kinh nghiệm');
    const edited = response(page, `/learning-plans/${draftId}`, 'PATCH');
    await card.getByRole('button', { name: 'Lưu bản nháp lộ trình', exact: true }).click();
    await status(edited, 200);
    await card
      .getByLabel('Việc học viên cần làm được', { exact: true })
      .fill('Viết phần giới thiệu dự án mạch lạc');
    await card.getByLabel('Mã năng lực', { exact: true }).fill(env('LIVE_PRIORITY_PLAN_CODE'));
    await card.getByLabel('Kỹ năng', { exact: true }).last().selectOption('writing');
    const criteria = response(page, `/learning-plans/${draftId}/criteria`, 'PUT');
    await card.getByRole('button', { name: 'Lưu tiêu chí', exact: true }).click();
    expect(object(await (await status(criteria, 200)).json())['criteria']).toEqual(
      expect.arrayContaining([expect.objectContaining({ skill: 'writing' })]),
    );
    const learnerContext = await browser.newContext({
      ...(baseURL ? { baseURL } : {}),
      ignoreHTTPSErrors: localHttps,
    });
    try {
      const learner = await learnerContext.newPage();
      await login(learner, env('LIVE_PRIORITY_PLAN_STUDENT_EMAIL'));
      const before = await learner.request.get(
        `/api/v1/enrollments/${enrollment}/learning-workspace`,
      );
      expect(object(object(await before.json())['plan'])['id']).toBe(
        env('LIVE_PRIORITY_PLAN_PLAN_ID'),
      );
      const publication = response(page, `/learning-plans/${draftId}/publications`);
      await card.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
      await status(publication, 200);
      publishedId = draftId;
      const after = await learner.request.get(
        `/api/v1/enrollments/${enrollment}/learning-workspace`,
      );
      expect(object(object(await after.json())['plan'])).toMatchObject({
        id: draftId,
        status: 'published',
      });
    } finally {
      await learnerContext.close();
    }
    const stage = page.locator('[data-stage-id]').first();
    await stage.getByLabel('Trạng thái chặng', { exact: true }).selectOption('completed');
    await stage
      .getByLabel('Lý do cập nhật tiến độ', { exact: true })
      .fill('Đã hoàn thành bài giới thiệu theo kế hoạch.');
    const progress = response(
      page,
      '/stage-progress/' + (await stage.getAttribute('data-stage-id')),
      'PUT',
    );
    await stage.getByRole('button', { name: 'Lưu tiến độ', exact: true }).click();
    await status(progress, 200);
    await expect(page.getByText(/Đã hoàn thành 1\/3 chặng/)).toBeVisible();
    await page.getByRole('button', { name: 'Giao bài tập', exact: true }).click();
    const homework = page.getByRole('dialog', { name: 'Giao bài tập', exact: true });
    await homework.getByLabel('Tên bài tập', { exact: true }).fill('Trình bày dự án và kết quả');
    await homework
      .getByLabel('Yêu cầu bài tập', { exact: true })
      .fill('Viết đoạn trình bày dự án và cách đo kết quả.');
    await homework
      .getByLabel('Hạn nộp (giờ Việt Nam)', { exact: true })
      .fill(`${futureDate()}T19:00`);
    const assigned = response(page, '/assignments');
    await homework.getByRole('button', { name: 'Giao bài tập', exact: true }).click();
    assignmentId = id(await (await status(assigned, 201)).json());
    await expect(homework).toBeHidden();
    await page.screenshot({ path: info.outputPath('mentor-three-stages.png'), fullPage: true });
  });

  test('mentor edits a partial assessment, publishes, corrects it and manages owned content revisions', async ({
    page,
  }, info) => {
    test.setTimeout(90_000);
    await login(page, env('LIVE_PRIORITY_ACTIONS_MENTOR_EMAIL'));
    await page.goto(`/teach/${env('LIVE_PRIORITY_ACTIONS_ENROLLMENT_ID')}`);
    await page.getByRole('button', { name: 'Tạo đánh giá nháp', exact: true }).click();
    let dialog = page.getByRole('dialog', { name: 'Tạo đánh giá nháp', exact: true });
    await dialog.getByLabel('Điểm Nói (0–100)', { exact: true }).fill('0');
    const created = response(page, '/assessments');
    await dialog.getByRole('button', { name: 'Tạo đánh giá nháp', exact: true }).click();
    const assessmentId = id(await (await status(created, 201)).json());
    const row = page.locator(`[data-assessment-id="${assessmentId}"]`);
    await expect(row.getByRole('button', { name: 'Công bố đánh giá', exact: true })).toBeDisabled();
    await row.getByRole('button', { name: 'Sửa đánh giá nháp', exact: true }).click();
    dialog = page.getByRole('dialog', { name: 'Lưu đánh giá nháp', exact: true });
    await dialog.getByLabel('Điểm Nghe (0–100)', { exact: true }).fill('62.5');
    await dialog.getByLabel('Điểm Đọc (0–100)', { exact: true }).fill('70');
    await dialog.getByLabel('Điểm Viết (0–100)', { exact: true }).fill('65');
    const changed = response(page, `/assessments/${assessmentId}`, 'PATCH');
    await dialog.getByRole('button', { name: 'Lưu đánh giá nháp', exact: true }).click();
    await status(changed, 200);
    const published = response(page, `/assessments/${assessmentId}/publications`);
    await row.getByRole('button', { name: 'Công bố đánh giá', exact: true }).click();
    await status(published, 200);
    await row.getByRole('button', { name: 'Tạo bản đính chính', exact: true }).click();
    dialog = page.getByRole('dialog', { name: 'Tạo bản đính chính', exact: true });
    await dialog
      .getByLabel('Lý do đính chính', { exact: true })
      .fill('Đối chiếu lại phần nói đã ghi nhận.');
    await dialog.getByLabel('Điểm Nói (0–100)', { exact: true }).fill('55');
    const corrected = response(page, `/assessments/${assessmentId}/corrections`);
    await dialog.getByRole('button', { name: 'Tạo bản đính chính', exact: true }).click();
    const correctionId = id(await (await status(corrected, 201)).json());
    await expect(
      page.locator(`[data-assessment-id="${correctionId}"]`).getByText('55/100', { exact: true }),
    ).toBeVisible();
    const original = await page.request.get(`/api/v1/assessments/${assessmentId}`);
    expect(object(await original.json())['scores']).toEqual(
      expect.arrayContaining([expect.objectContaining({ skill: 'speaking', score: 0 })]),
    );
    const contentCard = page
      .locator('[data-slot="card"]')
      .filter({ has: page.getByRole('heading', { name: 'Nội dung luyện tập', exact: true }) });
    await contentCard
      .getByLabel('Năng lực', { exact: true })
      .selectOption(env('LIVE_PRIORITY_ACTIONS_CODE'));
    await contentCard
      .getByLabel('Tên bài luyện', { exact: true })
      .fill('Viết phần giới thiệu dự án');
    await contentCard
      .getByLabel('Câu hỏi', { exact: true })
      .fill('Chọn câu phù hợp để giới thiệu dự án.');
    await contentCard
      .getByLabel('Lựa chọn A', { exact: true })
      .fill('Our project helps the team track progress.');
    await contentCard
      .getByLabel('Lựa chọn B', { exact: true })
      .fill('Our project help the team track progress.');
    await contentCard
      .getByLabel('Giải thích sau khi làm bài', { exact: true })
      .fill('Chủ ngữ số ít dùng helps.');
    const contentCreated = response(page, '/learning-content');
    await contentCard.getByRole('button', { name: 'Tạo nội dung nháp', exact: true }).click();
    const contentId = id(await (await status(contentCreated, 201)).json()),
      content = page.locator(`[data-content-id="${contentId}"]`);
    await content.getByRole('button', { name: 'Sửa bài luyện nháp', exact: true }).click();
    dialog = page.getByRole('dialog', { name: 'Lưu bài luyện nháp', exact: true });
    await dialog.getByLabel('Tên bài luyện', { exact: true }).fill('Giới thiệu dự án công việc');
    const contentChanged = response(page, `/learning-content/${contentId}`, 'PATCH');
    await dialog.getByRole('button', { name: 'Lưu bài luyện nháp', exact: true }).click();
    await status(contentChanged, 200);
    const contentPublished = response(page, `/learning-content/${contentId}/publications`);
    await content.getByRole('button', { name: 'Công bố bài luyện', exact: true }).click();
    await status(contentPublished, 200);
    await content.getByRole('button', { name: 'Ngừng sử dụng bài luyện', exact: true }).click();
    dialog = page.getByRole('dialog', { name: 'Ngừng sử dụng bài luyện', exact: true });
    const retired = response(page, `/learning-content/${contentId}/retirements`);
    await dialog.getByRole('button', { name: 'Ngừng sử dụng bài luyện', exact: true }).click();
    await status(retired, 200);
    await expect(content.getByText('Đã ngừng sử dụng', { exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath('teacher-assessments.png'), fullPage: true });
  });

  test('student reads published stages and sourced scores, keeps a draft on Stay, then submits and reloads it', async ({
    page,
  }, info) => {
    await login(page, env('LIVE_PRIORITY_PLAN_STUDENT_EMAIL'));
    await page.goto(`/learn?enrollment_id=${env('LIVE_PRIORITY_PLAN_ENROLLMENT_ID')}`);
    await expect(
      page.getByText('Trình bày và trao đổi về dự án công việc', { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Lưu tiến độ', exact: true })).toHaveCount(0);
    await expect(page.getByText(/Đã hoàn thành 1\/3 chặng/)).toBeVisible();
    const progress = page.getByRole('region', { name: 'Tiến bộ bốn kỹ năng', exact: true });
    await expect(progress).toContainText('0');
    await expect(progress).toContainText('75');
    expect(
      (
        await page.request.get(
          `/api/v1/enrollments/${env('LIVE_PRIORITY_PLAN_ENROLLMENT_ID')}/learning-history?limit=20`,
        )
      ).status(),
    ).toBe(403);
    const assignment = page.locator(`[data-assignment-id="${assignmentId}"]`);
    await assignment.getByRole('button', { name: 'Mở bài nộp', exact: true }).click();
    await assignment
      .getByLabel('Nội dung bài làm', { exact: true })
      .fill('Our project helps colleagues track progress and explain results.');
    await page
      .getByRole('navigation', { name: 'Điều hướng chính' })
      .getByRole('link', { name: 'Lịch học', exact: true })
      .click();
    await page
      .getByRole('dialog', { name: 'Bạn có nội dung chưa lưu', exact: true })
      .getByRole('button', { name: 'Ở lại', exact: true })
      .click();
    await expect(assignment.getByLabel('Nội dung bài làm', { exact: true })).toHaveValue(
      'Our project helps colleagues track progress and explain results.',
    );
    const submitted = response(page, `/assignments/${assignmentId}/submission`, 'PUT');
    await assignment.getByRole('button', { name: 'Nộp bài', exact: true }).click();
    submissionId = id(await (await status(submitted, 201)).json());
    await page.reload();
    await assignment.getByRole('button', { name: 'Mở bài nộp', exact: true }).click();
    await expect(assignment.getByLabel('Nội dung bài làm', { exact: true })).toHaveValue(
      'Our project helps colleagues track progress and explain results.',
    );
    await page.screenshot({
      path: info.outputPath('student-learning-evidence.png'),
      fullPage: true,
    });
  });

  test('mentor reviews the manual submission and admin reads the educational profile without mutation controls', async ({
    page,
    browser,
  }, info) => {
    await login(page, env('LIVE_PRIORITY_PLAN_MENTOR_EMAIL'));
    await page.goto(`/teach/${env('LIVE_PRIORITY_PLAN_ENROLLMENT_ID')}`);
    const assignment = page.locator(`[data-assignment-id="${assignmentId}"]`);
    await assignment.getByRole('button', { name: 'Mở bài nộp', exact: true }).click();
    await assignment.getByLabel('Điểm bài nộp (0–100)', { exact: true }).fill('0');
    await assignment
      .getByLabel('Nhận xét bài nộp', { exact: true })
      .fill('Cần bổ sung cách đo kết quả trước lần đánh giá tiếp theo.');
    const reviewed = response(page, `/submissions/${submissionId}/reviews`);
    await assignment.getByRole('button', { name: 'Lưu đánh giá bài nộp', exact: true }).click();
    await status(reviewed, 200);
    await expect(page.getByRole('region', { name: 'Lịch sử học tập', exact: true })).toContainText(
      'Chấm bài nộp',
    );
    await page.screenshot({ path: info.outputPath('mentor-learning-history.png'), fullPage: true });
    const context = await browser.newContext({
      ...(baseURL ? { baseURL } : {}),
      ignoreHTTPSErrors: localHttps,
    });
    try {
      const admin = await context.newPage();
      await login(admin, env('LIVE_PRIORITY_ADMIN_EMAIL'));
      await admin.goto(`/teach/${env('LIVE_PRIORITY_PLAN_ENROLLMENT_ID')}`);
      await expect(admin.getByText('Thông tin liên hệ', { exact: true })).toBeVisible();
      await expect(
        admin.getByRole('region', { name: 'Lịch sử học tập', exact: true }),
      ).toContainText('Chấm bài nộp');
      await expect(admin.getByRole('button', { name: 'Giao bài tập', exact: true })).toHaveCount(0);
      await expect(admin.getByRole('button', { name: 'Lưu tiến độ', exact: true })).toHaveCount(0);
      await expect(
        admin.getByRole('button', { name: 'Tạo đánh giá nháp', exact: true }),
      ).toHaveCount(0);
      const snapshot = await admin.request.get(
        `/api/v1/enrollments/${env('LIVE_PRIORITY_PLAN_ENROLLMENT_ID')}/learning-workspace`,
      );
      expect(object(object(await snapshot.json())['plan'])['id']).toBe(publishedId);
    } finally {
      await context.close();
    }
  });
});
