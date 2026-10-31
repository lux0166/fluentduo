import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ids, lesson, operationsApi, pageOf } from './helpers/operations-api';

async function lessonFixture(page: Page, failCompletion = false) {
  let completed = false;
  const api = await operationsApi(page, 'teacher', (call) => {
    if (call.path === '/lessons') return { body: pageOf([lesson]) };
    if (call.path === `/lessons/${ids.lesson}`)
      return {
        body: {
          ...lesson,
          status: completed ? 'completed' : 'scheduled',
          version: completed ? 2 : 1,
        },
      };
    if (call.path.endsWith('/notes'))
      return {
        body: {
          summary: completed ? 'Nội dung buổi đã hoàn thành' : 'Nhận xét đã lưu',
          strengths: '',
          improvements: '',
          version: completed ? 2 : 1,
        },
      };
    if (call.path.endsWith('/completions')) {
      if (failCompletion) return { status: 409, body: { code: 'VERSION_CONFLICT' } };
      completed = true;
      return { body: { ...lesson, status: 'completed', version: 2 } };
    }
    return undefined;
  });
  await page.goto(`/schedule?lesson_id=${ids.lesson}`);
  const detail = page.getByRole('dialog', { name: 'Buổi học 1–1', exact: true });
  await expect(detail.getByLabel('Tóm tắt', { exact: true })).toHaveValue('Nhận xét đã lưu');
  await detail.getByLabel('Điểm làm tốt', { exact: true }).fill('Bản nháp điểm làm tốt chưa lưu');
  return {
    api,
    detail,
    completionWrites: () =>
      api.calls.filter((call) => call.path.endsWith('/completions') && call.method === 'POST'),
  };
}
async function prepareCompletion(page: Page) {
  await page
    .getByRole('dialog', { name: 'Buổi học 1–1', exact: true })
    .getByRole('button', { name: 'Hoàn thành buổi học', exact: true })
    .click();
  const completion = page.getByRole('dialog', { name: 'Hoàn thành buổi học', exact: true });
  await completion
    .getByLabel('Tóm tắt buổi học', { exact: true })
    .fill('Nội dung buổi đã hoàn thành');
  await completion.getByRole('button', { name: 'Hoàn thành buổi học', exact: true }).click();
  return completion;
}

test('HTTP fixture: completing a lesson asks before replacing an unfinished note and Stay sends no request', async ({
  page,
}) => {
  const fixture = await lessonFixture(page);
  const completion = await prepareCompletion(page);
  const warning = page.getByRole('dialog', { name: 'Bạn có nội dung chưa lưu', exact: true });
  await expect(warning).toBeVisible();
  expect(fixture.completionWrites()).toHaveLength(0);
  await warning.getByRole('button', { name: 'Ở lại', exact: true }).click();
  await expect(warning).toBeHidden();
  await expect(page.locator('input[name="strengths"]')).toHaveValue(
    'Bản nháp điểm làm tốt chưa lưu',
  );
  expect(fixture.completionWrites()).toHaveLength(0);
  await completion.getByRole('button', { name: 'Hoàn thành buổi học', exact: true }).click();
  await expect(warning).toBeVisible();
  await warning.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
  await expect(completion).toBeHidden();
  await expect(fixture.detail.getByLabel('Tóm tắt', { exact: true })).toHaveValue(
    'Nội dung buổi đã hoàn thành',
  );
  expect(fixture.completionWrites()).toHaveLength(1);
  expect(fixture.api.unexpected).toEqual([]);
});

test('HTTP fixture: failed sibling mutation retains the note draft and its close warning', async ({
  page,
}) => {
  const fixture = await lessonFixture(page, true);
  const completion = await prepareCompletion(page);
  let warning = page.getByRole('dialog', { name: 'Bạn có nội dung chưa lưu', exact: true });
  await warning.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
  await expect(completion.getByRole('alert')).toContainText('Dữ liệu đã thay đổi');
  await expect(page.locator('input[name="strengths"]')).toHaveValue(
    'Bản nháp điểm làm tốt chưa lưu',
  );
  expect(fixture.completionWrites()).toHaveLength(1);
  await completion.getByRole('button', { name: 'Đóng', exact: true }).click();
  warning = page.getByRole('dialog', { name: 'Bạn có nội dung chưa lưu', exact: true });
  await warning.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
  await expect(completion).toBeHidden();
  await fixture.detail.getByRole('button', { name: 'Đóng', exact: true }).click();
  await expect(warning).toBeVisible();
  await warning.getByRole('button', { name: 'Ở lại', exact: true }).click();
  await expect(fixture.detail.getByLabel('Điểm làm tốt', { exact: true })).toHaveValue(
    'Bản nháp điểm làm tốt chưa lưu',
  );
  expect(fixture.api.unexpected).toEqual([]);
});

test('HTTP fixture: discarding a lesson draft closes its query detail without a second route warning', async ({
  page,
}) => {
  const fixture = await lessonFixture(page);
  await fixture.detail.getByRole('button', { name: 'Đóng', exact: true }).click();
  const warning = page.getByRole('dialog', { name: 'Bạn có nội dung chưa lưu', exact: true });
  await warning.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
  await expect(page).toHaveURL(/\/schedule$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(fixture.completionWrites()).toHaveLength(0);
});

const planId = '85000000-0000-4000-8000-000000000001';
const stageId = '85000000-0000-4000-8000-000000000002';
const criterionId = '85000000-0000-4000-8000-000000000003';
function object(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Expected fixture object');
  return input as Record<string, unknown>;
}
test('HTTP fixture: saving criteria asks before replacing a sibling goal and stage draft', async ({
  page,
}) => {
  let version = 3,
    criterionLabel = 'Trình bày dự án';
  const plan = () => ({
    id: planId,
    enrollment_id: ids.enrollment,
    goal: 'Mục tiêu đã lưu',
    status: 'draft',
    version,
    revision: 1,
    items: [
      {
        id: stageId,
        sequence_no: 1,
        skill: 'speaking',
        objective: 'Nội dung chặng đã lưu',
        target_score: null,
        target_date: null,
      },
    ],
  });
  const criteria = () => [
    {
      id: criterionId,
      competency_code: 'project_talk',
      label: criterionLabel,
      skill: 'speaking',
      state: 'not_observed',
      observations: [],
      achieved: false,
      ready_for_review: false,
      decision_state: 'none',
    },
  ];
  const api = await operationsApi(page, 'teacher', (call) => {
    if (call.path.endsWith('/learning-workspace'))
      return {
        body: {
          enrollment_id: ids.enrollment,
          plan: plan(),
          criteria: criteria(),
          recommendations: [],
          observation_history_limit: 20,
        },
      };
    if (call.path.endsWith('/learning-plans'))
      return { body: call.query.get('status') === 'retired' ? [] : [plan()] };
    if (call.path === `/learning-plans/${planId}/criteria` && call.method === 'PUT') {
      expect(call.body['version']).toBe(version);
      const input = call.body['criteria'];
      if (!Array.isArray(input)) throw new Error('Expected fixture criteria');
      const label = object(input[0])['label'];
      if (typeof label !== 'string') throw new Error('Expected criterion label');
      criterionLabel = label;
      version++;
      return { body: { version, criteria: criteria() } };
    }
    if (
      call.path.endsWith('/learning-history') ||
      call.path.endsWith('/learning-errors') ||
      ['/learning-content', '/assignments', '/assessments'].includes(call.path)
    )
      return { body: pageOf([]) };
    if (call.path.endsWith('/today-study-plan'))
      return {
        body: {
          items: [],
          assignments: [],
          used_minutes: 0,
          deferred_count: 0,
          reason_code: 'not_configured',
        },
      };
    if (call.path.endsWith('/progress'))
      return {
        body: {
          enrollment_id: ids.enrollment,
          rubric_version: 'internal-v1',
          baseline: null,
          latest: null,
          comparison_available: false,
          skills: ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
            skill,
            baseline: null,
            latest: null,
            delta: null,
          })),
          lessons: { completed: 0 },
          assignments: { assigned: 0, submitted: 0, reviewed: 0 },
        },
      };
    if (call.path.endsWith('/stage-progress'))
      return {
        body: {
          plan_id: planId,
          as_of_date: '2026-10-31',
          timezone: 'Asia/Ho_Chi_Minh',
          items: [],
          summary: {
            total: 0,
            completed: 0,
            in_progress: 0,
            not_started: 0,
            overdue: 0,
            completion_percent: 0,
          },
          recommendation: 'continue_plan',
        },
      };
    if (call.path === `/students/${ids.student}`)
      return {
        body: {
          user_id: ids.student,
          display_name: 'Minh Anh',
          contact: null,
          target_description: 'Thuyết trình dự án',
          timezone: 'Asia/Ho_Chi_Minh',
          version: 1,
        },
      };
    return undefined;
  });
  await page.goto(`/teach/${ids.enrollment}`);
  const editor = page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole('heading', { name: 'Lộ trình và tiêu chí', exact: true }) });
  await editor.getByLabel('Mục tiêu', { exact: true }).fill('Mục tiêu đang viết chưa lưu');
  await editor.getByLabel('Nội dung chặng', { exact: true }).fill('Chặng đang sửa chưa lưu');
  await editor
    .getByLabel('Việc học viên cần làm được', { exact: true })
    .fill('Trình bày rõ ví dụ của dự án');
  await editor.getByRole('button', { name: 'Lưu tiêu chí', exact: true }).click();
  const warning = page.getByRole('dialog', { name: 'Bạn có nội dung chưa lưu', exact: true });
  await expect(warning).toBeVisible();
  const writes = () =>
    api.calls.filter((call) => call.path.endsWith('/criteria') && call.method === 'PUT');
  expect(writes()).toHaveLength(0);
  await warning.getByRole('button', { name: 'Ở lại', exact: true }).click();
  await expect(editor.getByLabel('Mục tiêu', { exact: true })).toHaveValue(
    'Mục tiêu đang viết chưa lưu',
  );
  await expect(editor.getByLabel('Nội dung chặng', { exact: true })).toHaveValue(
    'Chặng đang sửa chưa lưu',
  );
  await editor.getByRole('button', { name: 'Lưu tiêu chí', exact: true }).click();
  await warning.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
  await expect(editor.getByLabel('Mục tiêu', { exact: true })).toHaveValue('Mục tiêu đã lưu');
  await expect(editor.getByLabel('Việc học viên cần làm được', { exact: true })).toHaveValue(
    'Trình bày rõ ví dụ của dự án',
  );
  expect(writes()).toHaveLength(1);
  expect(api.unexpected).toEqual([]);
});
