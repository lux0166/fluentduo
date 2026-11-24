import { mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Assignment, Submission } from '../src/api';
import { dateKey } from '../src/dates';
import { learningFixture, required, signIn, write } from './learning-fixture';

async function clock(value: number) {
  const file = resolve(required('FLUENTDUO_QA_CLOCK'));
  if (
    dirname(file) !== resolve(import.meta.dirname, '../../../.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(file))
  )
    throw new Error('Dedicated QA clock required');
  await writeFile(file, new Date(value).toISOString());
}
async function created<T>(page: Page, path: string, body: object) {
  const response = await write(page, path, body);
  expect(response.status()).toBe(201);
  return (await response.json()) as T;
}
const scores = (score: number) =>
  ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
    skill,
    score,
    rationale: 'Trình bày đề xuất có dẫn chứng.',
  }));
async function measurement(page: Page, enrollmentId: string, score: number) {
  const row = await created<{ id: string }>(page, '/assessments', {
    enrollment_id: enrollmentId,
    rubric_version: 'internal-v1',
    scores: scores(score),
    comment: 'Đánh giá phần trình bày đề xuất.',
  });
  expect(
    (await write(page, '/assessments/' + row.id + '/publications', { version: 1 })).status(),
  ).toBe(200);
  return row.id;
}

test('revision and reassessment complete across three sessions, preserve retries and fit five viewport widths', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('QA origin required');
  const now = Math.floor(Date.now() / 60000) * 60000;
  await clock(now);
  const f = await learningFixture(browser, baseURL),
    contexts = await Promise.all([
      browser.newContext({ baseURL }),
      browser.newContext({ baseURL }),
      browser.newContext({ baseURL }),
    ]);
  const [teacherContext, studentContext, adminContext] = contexts;
  if (!teacherContext || !studentContext || !adminContext)
    throw new Error('Three sessions required');
  try {
    const teacher = await teacherContext.newPage(),
      student = await studentContext.newPage(),
      admin = await adminContext.newPage();
    await signIn(teacher, f.teacher);
    await signIn(student, f.student);
    await signIn(admin, f.admin);
    const assignment = await created<Assignment>(teacher, '/assignments', {
      enrollment_id: f.enrollmentId,
      title: 'Đề xuất thay đổi lịch họp',
      instructions: 'Nêu một đề xuất, lý do và ví dụ.',
      due_at: new Date(now + 1800000).toISOString(),
    });
    await student.goto('/student/bai-tap/' + assignment.id);
    await student.getByLabel('Nội dung bài làm', { exact: true }).fill('Tôi đề xuất đổi lịch họp.');
    await student.getByRole('button', { name: 'Nộp bài', exact: true }).click();
    await expect(student.getByRole('status').filter({ hasText: 'Đã nộp bài.' })).toBeVisible();
    await teacher.goto('/teacher/hoc-vien/bai-tap/' + assignment.id);
    await teacher.getByLabel('Điểm (0–100)', { exact: true }).fill('40');
    await teacher
      .getByLabel('Nhận xét', { exact: true })
      .fill('Cần nêu lý do đổi lịch và một ví dụ.');
    await teacher.getByRole('button', { name: 'Gửi nhận xét', exact: true }).click();
    await expect(
      teacher.getByRole('button', { name: 'Yêu cầu sửa bài', exact: true }),
    ).toBeVisible();
    await clock(now + 3600000);
    await teacher.clock.setFixedTime(now + 3600000);
    await student.clock.setFixedTime(now + 3600000);
    await teacher.getByRole('button', { name: 'Yêu cầu sửa bài', exact: true }).click();
    let dialog = teacher.getByRole('dialog', { name: 'Yêu cầu sửa bài', exact: true });
    await dialog
      .getByLabel('Nội dung cần sửa', { exact: true })
      .fill('Bổ sung lý do đổi lịch và một ví dụ cụ thể.');
    await dialog
      .getByLabel('Hạn nộp bản sửa', { exact: true })
      .fill(dateKey(new Date(now + 86400000)) + 'T18:00');
    const keys: string[] = [];
    await teacher.route('**/api/v1/submissions/*/revision-requests', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      keys.push(route.request().headers()['idempotency-key'] ?? '');
      if (keys.length === 1) {
        expect((await route.fetch()).status()).toBe(201);
        await route.abort('failed');
      } else await route.continue();
    });
    await dialog.getByRole('button', { name: 'Gửi yêu cầu sửa bài', exact: true }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog.getByLabel('Nội dung cần sửa', { exact: true })).toHaveValue(
      'Bổ sung lý do đổi lịch và một ví dụ cụ thể.',
    );
    await dialog.getByRole('button', { name: 'Gửi yêu cầu sửa bài', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).toBe(keys[1]);
    await student.goto('/student');
    await expect(student.locator('.task-link').filter({ hasText: assignment.title })).toContainText(
      'Cần sửa bài',
    );
    await student.locator('.task-link').filter({ hasText: assignment.title }).click();
    await expect(
      student.getByRole('heading', { name: 'Điểm và nhận xét trước khi sửa', exact: true }),
    ).toBeVisible();
    await student
      .getByLabel('Nội dung bài làm', { exact: true })
      .fill(
        'Tôi đề xuất họp sớm để kịp xử lý việc trong ngày. Ví dụ, nhóm có thể chốt kế hoạch trước trưa.',
      );
    await student.getByRole('button', { name: 'Nộp bản sửa', exact: true }).click();
    await expect(student.getByRole('status').filter({ hasText: 'Đã nộp bài.' })).toBeVisible();
    await expect(student.getByText('Bài tập đã quá hạn nộp.', { exact: true })).toHaveCount(0);
    await teacher.reload();
    await teacher.getByLabel('Điểm (0–100)', { exact: true }).fill('80');
    await teacher.getByLabel('Nhận xét', { exact: true }).fill('Đã nêu lý do và ví dụ rõ ràng.');
    await teacher.getByRole('button', { name: 'Gửi nhận xét', exact: true }).click();
    const history = teacher.getByRole('region', { name: 'Lịch sử bài nộp', exact: true });
    await expect(history.getByRole('heading', { name: 'Bản nộp 2', exact: true })).toBeVisible();
    await expect(history.getByText('40/100', { exact: true })).toBeVisible();
    await expect(history.getByText('80/100', { exact: true })).toBeVisible();
    const submission = (await (
      await student.request.get('/api/v1/assignments/' + assignment.id + '/submission')
    ).json()) as Submission;
    const requests = (await (
      await teacher.request.get('/api/v1/submissions/' + submission.id + '/revision-requests')
    ).json()) as { items: { status: string }[] };
    expect(requests.items).toHaveLength(1);
    expect(requests.items[0]?.status).toBe('fulfilled');
    await admin.goto('/teacher/hoc-vien/bai-tap/' + assignment.id);
    await expect(admin.getByLabel('Điểm (0–100)', { exact: true })).toHaveCount(0);
    const baseline = await measurement(teacher, f.enrollmentId, 40);
    await teacher.goto('/teacher/danh-gia?ho-so=' + f.enrollmentId);
    await teacher.getByRole('button', { name: 'Đặt mốc tái đánh giá', exact: true }).click();
    dialog = teacher.getByRole('dialog', { name: 'Đặt mốc tái đánh giá', exact: true });
    await dialog.getByLabel('Thời điểm đánh giá lại', { exact: true }).selectOption('date');
    await dialog
      .getByLabel('Ngày đánh giá lại', { exact: true })
      .fill(dateKey(new Date(now + 3600000)));
    await dialog
      .getByLabel('Điều cần đánh giá lại', { exact: true })
      .fill('Nêu đề xuất kèm lý do và ví dụ');
    await dialog.getByRole('button', { name: 'Đặt mốc tái đánh giá', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await student.goto('/student');
    await expect(
      student.getByRole('region', { name: 'Mốc tái đánh giá đến hạn', exact: true }),
    ).toContainText('Nêu đề xuất kèm lý do và ví dụ');
    await clock(now + 7200000);
    await teacher.clock.setFixedTime(now + 7200000);
    await student.clock.setFixedTime(now + 7200000);
    const latest = await measurement(teacher, f.enrollmentId, 75);
    expect(latest).not.toBe(baseline);
    await teacher.goto('/teacher/danh-gia?ho-so=' + f.enrollmentId);
    await teacher.getByRole('button', { name: 'Gắn kết quả tái đánh giá', exact: true }).click();
    dialog = teacher.getByRole('dialog', { name: 'Gắn kết quả tái đánh giá', exact: true });
    await dialog.getByRole('button', { name: 'Ghi nhận kết quả', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await student.goto('/student/nang-luc?ho-so=' + f.enrollmentId);
    const comparison = student.getByRole('region', { name: 'Kết quả tái đánh giá', exact: true });
    await expect(comparison.getByText(/40 → 75 · \+35 điểm/)).toHaveCount(4);
    const folder = resolve(import.meta.dirname, '../../../.data/phase15-qa');
    await mkdir(folder, { recursive: true });
    for (const width of [1440, 1024, 768, 390, 320]) {
      await student.setViewportSize({ width, height: width < 768 ? 844 : 1024 });
      await comparison.scrollIntoViewIfNeeded();
      expect(
        await student.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
      await student.screenshot({ path: resolve(folder, 'comparison-' + width + '.png') });
      await teacher.setViewportSize({ width, height: width < 768 ? 844 : 1024 });
      await teacher.getByRole('button', { name: 'Đặt mốc tái đánh giá', exact: true }).click();
      const modal = teacher.getByRole('dialog', { name: 'Đặt mốc tái đánh giá', exact: true });
      await expect(modal).toBeVisible();
      expect(
        await teacher.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
      await modal.getByRole('button', { name: 'Quay lại', exact: true }).click();
      await expect(
        teacher.getByRole('button', { name: 'Đặt mốc tái đánh giá', exact: true }),
      ).toBeFocused();
    }
    await teacher.emulateMedia({ reducedMotion: 'reduce' });
    await teacher.getByRole('button', { name: 'Đặt mốc tái đánh giá', exact: true }).focus();
    await teacher.keyboard.press('Enter');
    await expect(
      teacher.getByRole('dialog', { name: 'Đặt mốc tái đánh giá', exact: true }),
    ).toBeVisible();
    await teacher.keyboard.press('Escape');
    await expect(
      teacher.getByRole('button', { name: 'Đặt mốc tái đánh giá', exact: true }),
    ).toBeFocused();
  } finally {
    for (const context of contexts) await context.close();
  }
});

test('revision conflicts preserve instructions; a lost resubmission is reconciled without a third attempt', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('QA origin required');
  const now = Math.floor(Date.now() / 60000) * 60000;
  await clock(now);
  const f = await learningFixture(browser, baseURL),
    contexts = await Promise.all([
      browser.newContext({ baseURL }),
      browser.newContext({ baseURL }),
    ]);
  const tc = contexts[0],
    sc = contexts[1];
  if (!tc || !sc) throw new Error('Two sessions required');
  try {
    const teacher = await tc.newPage(),
      student = await sc.newPage();
    await signIn(teacher, f.teacher);
    await signIn(student, f.student);
    const assignment = await created<Assignment>(teacher, '/assignments', {
      enrollment_id: f.enrollmentId,
      title: 'Giải thích đề xuất',
      instructions: 'Nêu lý do của đề xuất.',
      due_at: new Date(now + 1800000).toISOString(),
    });
    const submitted = await write(
      student,
      '/assignments/' + assignment.id + '/submission',
      { version: 0, answer_text: 'Tôi đề xuất bắt đầu sớm.', answer_url: null },
      'PUT',
    );
    expect(submitted.status()).toBe(201);
    const submission = (await submitted.json()) as Submission;
    expect(
      (
        await write(teacher, '/submissions/' + submission.id + '/reviews', {
          version: 1,
          score: 40,
          feedback: 'Bổ sung lý do.',
        })
      ).status(),
    ).toBe(200);
    await teacher.goto('/teacher/hoc-vien/bai-tap/' + assignment.id);
    await teacher.getByRole('button', { name: 'Yêu cầu sửa bài', exact: true }).click();
    const dialog = teacher.getByRole('dialog', { name: 'Yêu cầu sửa bài', exact: true });
    await dialog
      .getByLabel('Nội dung cần sửa', { exact: true })
      .fill('Giải thích lợi ích khi bắt đầu sớm.');
    await dialog
      .getByLabel('Hạn nộp bản sửa', { exact: true })
      .fill(dateKey(new Date(now + 86400000)) + 'T18:00');
    expect(
      (
        await write(teacher, '/submissions/' + submission.id + '/reviews', {
          version: 2,
          score: 45,
          feedback: 'Lý do cần cụ thể hơn.',
        })
      ).status(),
    ).toBe(200);
    await dialog.getByRole('button', { name: 'Gửi yêu cầu sửa bài', exact: true }).click();
    await expect(
      dialog.getByRole('button', { name: 'Giữ hướng dẫn và dùng bản mới', exact: true }),
    ).toBeVisible();
    await expect(dialog.getByLabel('Nội dung cần sửa', { exact: true })).toHaveValue(
      'Giải thích lợi ích khi bắt đầu sớm.',
    );
    await dialog
      .getByRole('button', { name: 'Giữ hướng dẫn và dùng bản mới', exact: true })
      .click();
    await dialog.getByRole('button', { name: 'Gửi yêu cầu sửa bài', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(teacher.getByLabel('Điểm (0–100)', { exact: true })).toHaveValue('45');
    await clock(now + 3600000);
    await student.clock.setFixedTime(now + 3600000);
    await student.goto('/student/bai-tap/' + assignment.id);
    await student
      .getByLabel('Nội dung bài làm', { exact: true })
      .fill('Bắt đầu sớm giúp nhóm có thêm thời gian xử lý công việc phát sinh.');
    let writes = 0;
    await student.route('**/api/v1/assignments/' + assignment.id + '/submission', async (route) => {
      if (route.request().method() !== 'PUT') return route.continue();
      writes++;
      if (writes === 1) {
        expect((await route.fetch()).status()).toBe(200);
        await route.abort('failed');
      } else await route.continue();
    });
    await student.getByRole('button', { name: 'Nộp bản sửa', exact: true }).click();
    await expect(student.getByRole('alert')).toBeVisible();
    await expect(student.getByLabel('Nội dung bài làm', { exact: true })).toHaveValue(
      'Bắt đầu sớm giúp nhóm có thêm thời gian xử lý công việc phát sinh.',
    );
    await student.getByRole('button', { name: 'Nộp bản sửa', exact: true }).click();
    await expect(student.getByLabel('Nội dung bài làm', { exact: true })).toHaveCount(0);
    const history = student.getByRole('region', { name: 'Lịch sử bài nộp', exact: true });
    await expect(history.getByRole('heading', { name: 'Bản nộp 2', exact: true })).toBeVisible();
    const saved = (await (
      await student.request.get('/api/v1/assignments/' + assignment.id + '/submission-attempts')
    ).json()) as { items: unknown[] };
    expect(saved.items).toHaveLength(2);
    expect(writes).toBe(2);
  } finally {
    for (const context of contexts) await context.close();
  }
});
