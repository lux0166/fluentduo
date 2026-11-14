import { mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Lesson, Plan } from '../src/api';
import { learningFixture, required, signIn, write } from './learning-fixture';

const objective = 'Nêu đề xuất và đưa dẫn chứng';
let now: number;
async function clock(value: number) {
  const file = resolve(required('FLUENTDUO_QA_CLOCK'));
  if (
    dirname(file) !== resolve(import.meta.dirname, '../../../.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(file))
  )
    throw new Error('Dedicated QA clock required');
  await writeFile(file, new Date(value).toISOString());
}
test.beforeEach(async () => {
  now = Math.floor(Date.now() / 60000) * 60000;
  await clock(now);
});
async function created<T>(page: Page, path: string, body: object) {
  const response = await write(page, path, body);
  expect(response.status()).toBe(201);
  return (await response.json()) as T;
}

test('teachers link goals, preserve uncertain writes, record once, and carry evidence into the next revision', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('QA origin required');
  const f = await learningFixture(browser, baseURL);
  const mentorContext = await browser.newContext({ baseURL }),
    studentContext = await browser.newContext({ baseURL }),
    adminContext = await browser.newContext({ baseURL });
  try {
    const teacher = await mentorContext.newPage(),
      student = await studentContext.newPage(),
      admin = await adminContext.newPage();
    await signIn(admin, f.admin);
    await signIn(teacher, f.teacher);
    await signIn(student, f.student);
    const payment = await created<{ id: string }>(admin, '/payment-records', {
      enrollment_id: f.enrollmentId,
      amount_vnd: 300000,
      credit_units: 3,
      method: 'cash',
      reference: crypto.randomUUID(),
    });
    expect(
      (
        await write(admin, '/payment-records/' + payment.id + '/confirmations', {
          version: 1,
          reason: 'Đã nhận học phí.',
        })
      ).status(),
    ).toBe(200);
    const available = await created<{ id: string }>(admin, '/teacher-availabilities', {
      teacher_id: f.teacher.id,
      starts_at: new Date(now + 3 * 3600000).toISOString(),
      ends_at: new Date(now + 4 * 3600000).toISOString(),
    });
    const lesson = await created<Lesson>(student, '/lessons', {
      enrollment_id: f.enrollmentId,
      availability_id: available.id,
      starts_at: new Date(now + 3 * 3600000).toISOString(),
    });
    const draft = await created<Plan>(
      teacher,
      '/enrollments/' + f.enrollmentId + '/learning-plans',
      {
        goal: 'Trình bày đề xuất trong cuộc họp',
        base_plan_id: null,
        base_version: 0,
        items: [
          { skill: 'speaking', objective },
          { skill: 'writing', objective: 'Viết phần tóm tắt đề xuất' },
        ],
      },
    );
    expect(
      (
        await write(teacher, '/learning-plans/' + draft.id + '/publications', { version: 1 })
      ).status(),
    ).toBe(200);
    const rootItem = draft.items[0];
    expect(rootItem).toBeTruthy();
    await teacher.goto('/teacher/buoi-hoc/' + lesson.id);
    const goals = teacher.getByRole('region', { name: 'Mục tiêu của buổi học', exact: true });
    await goals.getByRole('button', { name: 'Chọn mục tiêu', exact: true }).click();
    let dialog = teacher.getByRole('dialog', { name: 'Chọn mục tiêu học tập', exact: true });
    await dialog.getByLabel(objective, { exact: false }).check();
    await dialog.getByLabel('Viết phần tóm tắt đề xuất', { exact: false }).check();
    let puts = 0;
    await teacher.route('**/api/v1/lessons/' + lesson.id + '/learning-goals', async (route) => {
      if (route.request().method() !== 'PUT') return route.continue();
      puts++;
      expect((await route.fetch()).status()).toBe(200);
      await route.abort('failed');
    });
    await dialog.getByRole('button', { name: 'Lưu mục tiêu', exact: true }).click();
    await dialog.getByRole('button', { name: 'Dùng kết quả hiện tại', exact: true }).click();
    expect(puts).toBe(1);
    await teacher.unroute('**/api/v1/lessons/' + lesson.id + '/learning-goals');
    await expect(goals.getByRole('heading', { name: objective, exact: true })).toBeVisible();
    await expect(goals.getByRole('button', { name: 'Chọn mục tiêu', exact: true })).toBeFocused();
    await student.goto('/student/lich-hoc/' + lesson.id + '?ho-so=' + f.enrollmentId);
    await expect(
      student
        .getByRole('region', { name: 'Mục tiêu của buổi học' })
        .getByRole('heading', { name: objective, exact: true }),
    ).toBeVisible();
    await expect(student.getByRole('button', { name: 'Chọn mục tiêu', exact: true })).toHaveCount(
      0,
    );
    await clock(now + 4 * 3600000 + 1000);
    await teacher.clock.setFixedTime(new Date(now + 4 * 3600000 + 1000));
    await teacher.reload();
    await teacher.getByRole('button', { name: 'Xác nhận kết thúc buổi học', exact: true }).click();
    dialog = teacher.getByRole('dialog', { name: 'Xác nhận kết thúc buổi học', exact: true });
    await dialog
      .getByLabel('Tổng kết buổi học', { exact: true })
      .fill('Nêu đề xuất và giải thích bằng hai dẫn chứng.');
    await dialog.getByRole('button', { name: 'Xác nhận buổi học', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await goals.getByRole('button', { name: 'Ghi bằng chứng · ' + objective, exact: true }).click();
    dialog = teacher.getByRole('dialog', { name: 'Ghi bằng chứng học tập', exact: true });
    await dialog.getByLabel('Mức đạt quan sát được', { exact: true }).selectOption('with_support');
    await dialog
      .getByLabel('Nhận xét dựa trên nguồn', { exact: true })
      .fill('Đưa dẫn chứng sau một câu hỏi gợi ý.');
    const keys: string[] = [];
    await teacher.route('**/api/v1/learning-plan-items/*/evidence', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      keys.push(route.request().headers()['idempotency-key'] ?? '');
      if (keys.length === 1) {
        expect((await route.fetch()).status()).toBe(201);
        return route.abort('failed');
      }
      await route.continue();
    });
    await dialog.getByRole('button', { name: 'Ghi bằng chứng', exact: true }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await dialog.getByRole('button', { name: 'Ghi bằng chứng', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).toBe(keys[1]);
    await expect(
      goals.getByText('Đưa dẫn chứng sau một câu hỏi gợi ý.', { exact: true }),
    ).toBeVisible();
    await teacher.goto('/teacher/hoc-vien?ho-so=' + f.enrollmentId);
    const first = teacher.getByRole('listitem', { name: 'Mục tiêu 1', exact: true });
    await first.getByRole('button', { name: 'Cập nhật trạng thái', exact: true }).click();
    dialog = teacher.getByRole('dialog', { name: 'Cập nhật trạng thái mục tiêu', exact: true });
    await expect(
      dialog.getByText('Đưa dẫn chứng sau một câu hỏi gợi ý.', { exact: true }),
    ).toBeVisible();
    await teacher.keyboard.press('Escape');
    await teacher.getByRole('button', { name: 'Tạo phiên bản mới', exact: true }).click();
    await teacher
      .getByRole('group', { name: 'Nội dung 1', exact: true })
      .getByLabel('Mục tiêu nội dung', { exact: true })
      .fill('Giải thích đề xuất với dẫn chứng rõ ràng');
    const createdPlan = teacher.waitForResponse(
      (response) =>
        response.url().endsWith('/learning-plans') && response.request().method() === 'POST',
    );
    await teacher.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
    const next = (await (await createdPlan).json()) as Plan;
    expect(next.items[0]?.source_item_id).toBe(rootItem?.id);
    await teacher.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
    await teacher
      .getByRole('dialog')
      .getByRole('button', { name: 'Công bố lộ trình', exact: true })
      .click();
    await expect(teacher.getByRole('dialog')).toHaveCount(0);
    await student.goto('/student/lo-trinh?ho-so=' + f.enrollmentId);
    await student
      .getByRole('button', { name: /^Xem bằng chứng/ })
      .first()
      .click();
    const evidence = student.getByRole('dialog', { name: 'Bằng chứng học tập', exact: true });
    await expect(
      evidence.getByText('Đưa dẫn chứng sau một câu hỏi gợi ý.', { exact: true }),
    ).toBeVisible();
    await expect(evidence.getByRole('button', { name: 'Ghi bằng chứng', exact: true })).toHaveCount(
      0,
    );
    await evidence.locator('summary').filter({ hasText: 'Các phiên bản của mục tiêu' }).click();
    await expect(evidence.getByText('Phiên bản 1 · ' + objective, { exact: true })).toBeVisible();
    await evidence.locator('summary').filter({ hasText: 'Buổi học đã hoàn thành' }).click();
    await expect(
      evidence.getByText('Nêu đề xuất và giải thích bằng hai dẫn chứng.', { exact: true }),
    ).toBeVisible();
    const output = resolve(import.meta.dirname, '../../../.data/phase14-ui');
    await mkdir(output, { recursive: true });
    await student.emulateMedia({ reducedMotion: 'reduce' });
    for (const width of [1440, 1024, 768, 390, 320]) {
      await student.setViewportSize({ width, height: 844 });
      expect(
        await student.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
      await student.screenshot({ path: resolve(output, 'evidence-' + width + '.png') });
    }
  } finally {
    await mentorContext.close();
    await studentContext.close();
    await adminContext.close();
  }
});

test('assignment evidence uses the reviewed answer and prevents removing its goal link', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('QA origin required');
  const f = await learningFixture(browser, baseURL);
  const mentorContext = await browser.newContext({ baseURL }),
    studentContext = await browser.newContext({ baseURL });
  try {
    const teacher = await mentorContext.newPage(),
      student = await studentContext.newPage();
    await signIn(teacher, f.teacher);
    await signIn(student, f.student);
    const plan = await created<Plan>(
      teacher,
      '/enrollments/' + f.enrollmentId + '/learning-plans',
      {
        goal: 'Giới thiệu đề xuất',
        base_plan_id: null,
        base_version: 0,
        items: [{ skill: 'writing', objective: 'Viết phần mở đầu đề xuất' }],
      },
    );
    expect(
      (
        await write(teacher, '/learning-plans/' + plan.id + '/publications', { version: 1 })
      ).status(),
    ).toBe(200);
    const assignment = await created<{ id: string }>(teacher, '/assignments', {
      enrollment_id: f.enrollmentId,
      title: 'Viết lời mở đầu',
      instructions: 'Nêu đề xuất và lý do.',
      due_at: new Date(now + 86400000).toISOString(),
    });
    await teacher.goto('/teacher/hoc-vien/bai-tap/' + assignment.id);
    const goals = teacher.getByRole('region', { name: 'Mục tiêu của bài tập', exact: true });
    await goals.getByRole('button', { name: 'Chọn mục tiêu', exact: true }).click();
    let dialog = teacher.getByRole('dialog', { name: 'Chọn mục tiêu học tập', exact: true });
    await dialog.getByLabel('Viết phần mở đầu đề xuất', { exact: false }).check();
    await dialog.getByRole('button', { name: 'Lưu mục tiêu', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    expect(
      (
        await write(
          student,
          '/assignments/' + assignment.id + '/submission',
          { version: 0, answer_text: 'Our proposal reduces waiting times.', answer_url: null },
          'PUT',
        )
      ).status(),
    ).toBe(201);
    await teacher.reload();
    await teacher.getByLabel('Điểm (0–100)', { exact: true }).fill('83');
    await teacher
      .getByLabel('Nhận xét', { exact: true })
      .fill('Nêu mục đích rõ và có lý do phù hợp.');
    await teacher.getByRole('button', { name: 'Gửi nhận xét', exact: true }).click();
    await goals.getByRole('button', { name: /^Ghi bằng chứng/ }).click();
    dialog = teacher.getByRole('dialog', { name: 'Ghi bằng chứng học tập', exact: true });
    await dialog.getByLabel('Mức đạt quan sát được', { exact: true }).selectOption('independent');
    await dialog
      .getByLabel('Nhận xét dựa trên nguồn', { exact: true })
      .fill('Tự viết được lời mở đầu có mục đích.');
    const formOutput = resolve(import.meta.dirname, '../../../.data/phase14-ui');
    await mkdir(formOutput, { recursive: true });
    await teacher.emulateMedia({ reducedMotion: 'reduce' });
    for (const width of [1440, 1024, 768, 390, 320]) {
      await teacher.setViewportSize({ width, height: 844 });
      const observation = dialog.getByLabel('Nhận xét dựa trên nguồn', { exact: true });
      await observation.focus();
      await expect(observation).toBeFocused();
      const bounds = await observation.boundingBox();
      expect(bounds && bounds.y >= 0 && bounds.y + bounds.height <= 844).toBe(true);
      expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
      await teacher.screenshot({ path: resolve(formOutput, 'evidence-form-' + width + '.png') });
    }
    const current = (await (
      await teacher.request.get('/api/v1/assignments/' + assignment.id + '/submission')
    ).json()) as { id: string; version: number };
    expect(
      (
        await write(teacher, '/submissions/' + current.id + '/reviews', {
          version: current.version,
          score: 84,
          feedback: 'Đã bổ sung dẫn chứng phù hợp.',
        })
      ).status(),
    ).toBe(200);
    await dialog.getByRole('button', { name: 'Ghi bằng chứng', exact: true }).click();
    await expect(
      dialog.getByRole('button', { name: 'Ghi bằng chứng', exact: true }),
    ).toBeDisabled();
    await expect(dialog.getByLabel('Nhận xét dựa trên nguồn', { exact: true })).toHaveValue(
      'Tự viết được lời mở đầu có mục đích.',
    );
    await dialog.getByRole('button', { name: 'Tải lại nguồn', exact: true }).click();
    await expect(dialog.getByText('84/100', { exact: true })).toBeVisible();
    await expect(dialog.getByText(/Đã bổ sung dẫn chứng phù hợp/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Ghi bằng chứng', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(goals.getByText('84/100', { exact: true })).toBeVisible();
    await goals.getByRole('button', { name: 'Chọn mục tiêu', exact: true }).click();
    dialog = teacher.getByRole('dialog', { name: 'Chọn mục tiêu học tập', exact: true });
    const output = resolve(import.meta.dirname, '../../../.data/phase14-ui');
    await mkdir(output, { recursive: true });
    await teacher.emulateMedia({ reducedMotion: 'reduce' });
    for (const width of [1440, 1024, 768, 390, 320]) {
      await teacher.setViewportSize({ width, height: 844 });
      const checkbox = dialog.getByLabel('Viết phần mở đầu đề xuất', { exact: false });
      await checkbox.focus();
      await expect(checkbox).toBeFocused();
      expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
      await teacher.screenshot({ path: resolve(output, 'goal-picker-' + width + '.png') });
    }
    await dialog.getByLabel('Viết phần mở đầu đề xuất', { exact: false }).uncheck();
    await dialog.getByRole('button', { name: 'Lưu mục tiêu', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('Giữ liên kết');
    await teacher.keyboard.press('Escape');
    await student.goto('/student/bai-tap/' + assignment.id);
    await expect(
      student
        .getByRole('region', { name: 'Mục tiêu của bài tập' })
        .getByText('Tự viết được lời mở đầu có mục đích.', { exact: true }),
    ).toBeVisible();
  } finally {
    await mentorContext.close();
    await studentContext.close();
  }
});

test('published assessment evidence refreshes a superseded source without losing the observation', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('QA origin required');
  const f = await learningFixture(browser, baseURL);
  const context = await browser.newContext({ baseURL });
  try {
    const teacher = await context.newPage();
    await signIn(teacher, f.teacher);
    const plan = await created<Plan>(
      teacher,
      '/enrollments/' + f.enrollmentId + '/learning-plans',
      {
        goal: 'Trình bày đề xuất',
        base_plan_id: null,
        base_version: 0,
        items: [{ skill: 'speaking', objective }],
      },
    );
    expect(
      (
        await write(teacher, '/learning-plans/' + plan.id + '/publications', { version: 1 })
      ).status(),
    ).toBe(200);
    const scores = (score: number) =>
      ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
        skill,
        score,
        rationale: 'Trình bày có dẫn chứng cụ thể.',
      }));
    const assessment = await created<{ id: string }>(teacher, '/assessments', {
      enrollment_id: f.enrollmentId,
      rubric_version: 'internal-v1',
      scores: scores(70),
      comment: 'Đánh giá phần trình bày',
    });
    expect(
      (
        await write(teacher, '/assessments/' + assessment.id + '/publications', { version: 1 })
      ).status(),
    ).toBe(200);
    await teacher.goto('/teacher/hoc-vien?ho-so=' + f.enrollmentId);
    await teacher
      .getByRole('button', { name: /^Xem bằng chứng/ })
      .first()
      .click();
    const dialog = teacher.getByRole('dialog', { name: 'Bằng chứng học tập', exact: true });
    await dialog.getByRole('button', { name: 'Ghi bằng chứng', exact: true }).click();
    await expect(dialog.getByText('70/100', { exact: true })).toBeVisible();
    await dialog.getByLabel('Mức đạt quan sát được', { exact: true }).selectOption('independent');
    await dialog
      .getByLabel('Nhận xét dựa trên nguồn', { exact: true })
      .fill('Tự trình bày đề xuất và đưa dẫn chứng.');
    const correction = await created<{ id: string }>(
      teacher,
      '/assessments/' + assessment.id + '/corrections',
      {
        reason: 'Bổ sung kết quả đã đối chiếu.',
        scores: scores(85),
        comment: 'Kết quả đã đối chiếu lại',
      },
    );
    expect(
      (
        await write(teacher, '/assessments/' + correction.id + '/publications', { version: 1 })
      ).status(),
    ).toBe(200);
    await dialog.getByRole('button', { name: 'Ghi bằng chứng', exact: true }).click();
    await expect(
      dialog.getByRole('button', { name: 'Ghi bằng chứng', exact: true }),
    ).toBeDisabled();
    await dialog.getByRole('button', { name: 'Tải lại nguồn', exact: true }).click();
    await dialog
      .getByLabel('Nguồn bằng chứng', { exact: true })
      .selectOption('assessment:' + correction.id);
    await expect(dialog.getByText('85/100', { exact: true })).toBeVisible();
    await expect(dialog.getByLabel('Nhận xét dựa trên nguồn', { exact: true })).toHaveValue(
      'Tự trình bày đề xuất và đưa dẫn chứng.',
    );
    await dialog.getByRole('button', { name: 'Ghi bằng chứng', exact: true }).click();
    await expect(
      dialog.getByText('Tự trình bày đề xuất và đưa dẫn chứng.', { exact: true }),
    ).toBeVisible();
    await expect(dialog.getByText('85/100', { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});
