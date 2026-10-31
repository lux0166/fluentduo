import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ids, operationsApi, pageOf } from './helpers/operations-api';

const planId = '81000000-0000-4000-8000-000000000001';
const itemIds = [
  '82000000-0000-4000-8000-000000000001',
  '82000000-0000-4000-8000-000000000002',
  '82000000-0000-4000-8000-000000000003',
];
const criterionId = '83000000-0000-4000-8000-000000000001';
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected fixture object');
  return value as Record<string, unknown>;
}
interface PlanFixture {
  id: string;
  enrollment_id: string;
  version: number;
  revision: number;
  goal: string;
  status: 'draft' | 'published' | 'retired';
  items: Record<string, unknown>[];
}
const stage = (index: number) => ({
  id: itemIds[index],
  sequence_no: index + 1,
  skill: 'writing',
  objective: `Viết đoạn ${index + 1}`,
  target_score: index === 0 ? 0 : null,
  target_date: index === 0 ? '2026-12-01' : null,
});
function initialPlan(status: PlanFixture['status'] = 'draft'): PlanFixture {
  return {
    id: planId,
    enrollment_id: ids.enrollment,
    version: 3,
    revision: 2,
    goal: 'Viết email công việc',
    status,
    items: [stage(0), stage(1), stage(2)],
  };
}
async function planApi(
  page: Page,
  role: 'teacher' | 'student' = 'teacher',
  initial: PlanFixture | null = initialPlan(),
  conflict = false,
) {
  let plan = initial;
  let criteria = initial
    ? [
        {
          id: criterionId,
          competency_code: 'work_email',
          label: 'Viết email rõ ý',
          skill: 'writing',
        },
      ]
    : [];
  let progressVersion = 4;
  let completed = false;
  const api = await operationsApi(page, role, (call) => {
    if (call.path === `/students/${ids.student}`)
      return {
        body: {
          user_id: ids.student,
          display_name: 'Minh Anh',
          contact: null,
          target_description: '',
          timezone: 'Asia/Ho_Chi_Minh',
          version: 1,
        },
      };
    if (call.path.endsWith('/learning-workspace'))
      return {
        body: {
          enrollment_id: ids.enrollment,
          plan: plan && {
            id: plan.id,
            goal: plan.goal,
            version: plan.version,
            status: plan.status,
          },
          criteria: criteria.map((criterion) => ({
            ...criterion,
            state: 'not_observed',
            observations: [],
            achieved: false,
            ready_for_review: false,
            decision_state: 'none',
          })),
          recommendations: [],
          policy_version: 'learning-v1',
          observation_history_limit: 20,
        },
      };
    if (call.path.endsWith('/today-study-plan'))
      return {
        body: {
          items: [],
          assignments: [],
          used_minutes: 0,
          deferred_count: 0,
          reason_code: 'no_due_items',
        },
      };
    if (
      call.path.endsWith('/learning-errors') ||
      call.path === '/learning-content' ||
      call.path === '/assignments' ||
      call.path === '/assessments' ||
      call.path.endsWith('/learning-history')
    )
      return { body: pageOf([]) };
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
    if (call.path.endsWith('/learning-plans')) {
      if (call.method === 'POST') {
        const body = call.body;
        if (!Array.isArray(body['items'])) throw new Error('Expected stage array');
        plan = {
          id: planId,
          enrollment_id: ids.enrollment,
          goal: String(body['goal']),
          version: 1,
          revision: 1,
          status: 'draft',
          items: body['items'].map((value, index) => ({
            ...object(value),
            id: itemIds[index],
            sequence_no: index + 1,
          })),
        };
        return { status: 201, body: plan };
      }
      return { body: call.query.get('status') === 'retired' ? [] : plan ? [plan] : [] };
    }
    if (call.path === `/learning-plans/${planId}` && call.method === 'PATCH') {
      if (conflict) return { status: 409, body: { code: 'VERSION_CONFLICT' } };
      if (!plan || !Array.isArray(call.body['items'])) throw new Error('Fixture plan missing');
      plan = {
        ...plan,
        version: plan.version + 1,
        goal: String(call.body['goal']),
        items: call.body['items'].map((value, index) => ({
          ...object(value),
          id: itemIds[index],
          sequence_no: index + 1,
        })),
      };
      return { body: plan };
    }
    if (call.path === `/learning-plans/${planId}/criteria`) {
      if (call.method === 'PUT') {
        if (!plan || !Array.isArray(call.body['criteria']))
          throw new Error('Fixture criteria missing');
        criteria = call.body['criteria'].map((value) => {
          const row = object(value);
          return {
            id: criterionId,
            competency_code: String(row['competency_code']),
            label: String(row['label']),
            skill: String(row['skill']),
          };
        });
        plan = { ...plan, version: plan.version + 1 };
      }
      return { body: { version: plan?.version ?? 1, criteria } };
    }
    if (call.path === `/learning-plans/${planId}/stage-progress`)
      return {
        body: {
          plan_id: planId,
          as_of_date: '2026-10-31',
          timezone: 'Asia/Ho_Chi_Minh',
          items: [0, 1, 2].map((index) => ({
            item_id: itemIds[index],
            sequence_no: index + 1,
            objective: `Viết đoạn ${index + 1}`,
            status:
              index === 0
                ? completed
                  ? 'completed'
                  : 'not_started'
                : index === 1
                  ? 'in_progress'
                  : 'completed',
            reason: index === 0 && completed ? 'Đã hoàn thành email mẫu.' : '',
            updated_by: null,
            updated_at: null,
            version: index === 0 ? progressVersion : 1,
            target_date: index === 0 ? '2026-10-01' : null,
            overdue: index === 0 && !completed,
          })),
          summary: {
            total: 3,
            completed: completed ? 2 : 1,
            in_progress: 1,
            not_started: completed ? 0 : 1,
            overdue: completed ? 0 : 1,
            completion_percent: completed ? 66.67 : 33.33,
          },
          recommendation: 'continue_plan',
        },
      };
    if (call.path === `/learning-plans/${planId}/stage-progress/${itemIds[0]}`) {
      completed = true;
      progressVersion++;
      return {
        body: {
          item_id: itemIds[0],
          status: 'completed',
          reason: call.body['reason'],
          updated_by: ids.teacher,
          updated_at: '2026-10-31T00:00:00Z',
          version: progressVersion,
        },
      };
    }
    return undefined;
  });
  return api;
}
function editor(page: Page) {
  return page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole('heading', { name: 'Lộ trình và tiêu chí', exact: true }) });
}

test('HTTP fixture: in-page links preserve the selected enrollment and an unsaved plan', async ({
  page,
}) => {
  const api = await planApi(page);
  const path = `/teach/${ids.enrollment}?enrollment_id=${ids.enrollment}`;
  await page.goto(path);
  const goal = editor(page).getByLabel('Mục tiêu', { exact: true });
  await goal.fill('Bản nháp trước khi xem tiến bộ');
  await page.getByRole('link', { name: 'Tiến bộ', exact: true }).click();
  await expect(page).toHaveURL(`${path}#skill-progress`);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(goal).toHaveValue('Bản nháp trước khi xem tiến bộ');
  await page.goBack();
  await expect(page).toHaveURL(path);
  await page
    .getByRole('navigation', { name: 'Điều hướng chính' })
    .getByRole('link', { name: 'Lịch dạy', exact: true })
    .click();
  await page
    .getByRole('dialog', { name: 'Bạn có nội dung chưa lưu', exact: true })
    .getByRole('button', { name: 'Ở lại', exact: true })
    .click();
  await expect(goal).toHaveValue('Bản nháp trước khi xem tiến bộ');
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: successful plan save waits for the fresh version before accepting criterion edits', async ({
  page,
}) => {
  const api = await planApi(page);
  let pause = false;
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/**', async (route) => {
    if (
      pause &&
      route.request().method() === 'GET' &&
      new URL(route.request().url()).pathname.endsWith('/learning-workspace')
    )
      await gate;
    await route.fallback();
  });
  await page.goto(`/teach/${ids.enrollment}`);
  const form = editor(page);
  await form.getByLabel('Mục tiêu', { exact: true }).fill('Viết báo cáo tiến độ rõ ý');
  pause = true;
  const saved = page.waitForResponse(
    (reply) =>
      reply.request().method() === 'PATCH' &&
      new URL(reply.url()).pathname.endsWith(`/learning-plans/${planId}`),
  );
  await form.getByRole('button', { name: 'Lưu bản nháp lộ trình', exact: true }).click();
  expect((await saved).status()).toBe(200);
  try {
    await expect(form.getByLabel('Việc học viên cần làm được', { exact: true })).toHaveCount(0);
  } finally {
    release();
  }
  const criterion = form.getByLabel('Việc học viên cần làm được', { exact: true });
  await criterion.fill('Viết báo cáo có kết quả cụ thể');
  await expect(criterion).toHaveValue('Viết báo cáo có kết quả cụ thể');
  await form.getByRole('button', { name: 'Lưu tiêu chí', exact: true }).click();
  await expect(form.getByRole('button', { name: 'Công bố lộ trình', exact: true })).toBeEnabled();
  expect(
    api.calls.find((call) => call.method === 'PUT' && call.path.endsWith('/criteria'))?.body[
      'criteria'
    ],
  ).toEqual([
    { competency_code: 'work_email', label: 'Viết báo cáo có kết quả cụ thể', skill: 'writing' },
  ]);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: mentor creates multiple ordered stages and preserves optional zero/null targets', async ({
  page,
}) => {
  const api = await planApi(page, 'teacher', null);
  await page.goto(`/teach/${ids.enrollment}`);
  const form = editor(page);
  await form.getByLabel('Mục tiêu', { exact: true }).fill('Viết email theo tình huống công việc');
  const first = form.getByRole('group', { name: 'Chặng 1', exact: true });
  await first.getByLabel('Nội dung chặng', { exact: true }).fill('Viết email giới thiệu');
  await first.getByLabel('Kỹ năng', { exact: true }).selectOption('writing');
  await first.getByLabel('Điểm mục tiêu (không bắt buộc)', { exact: true }).fill('0');
  await first.getByLabel('Mốc thời gian chặng 1', { exact: true }).fill('2026-12-01');
  await form.getByRole('button', { name: 'Thêm chặng', exact: true }).click();
  const second = form.getByRole('group', { name: 'Chặng 2', exact: true });
  await second.getByLabel('Nội dung chặng', { exact: true }).fill('Đọc phản hồi email');
  await second.getByLabel('Kỹ năng', { exact: true }).selectOption('reading');
  await form.getByRole('button', { name: 'Thêm chặng', exact: true }).click();
  const third = form.getByRole('group', { name: 'Chặng 3', exact: true });
  await third.getByLabel('Nội dung chặng', { exact: true }).fill('Trình bày hướng xử lý');
  await third.getByLabel('Kỹ năng', { exact: true }).selectOption('speaking');
  await third.getByRole('button', { name: 'Đưa chặng 3 lên', exact: true }).click();
  await form.getByRole('button', { name: 'Tạo bản nháp lộ trình', exact: true }).click();
  await expect(
    form.getByRole('button', { name: 'Lưu bản nháp lộ trình', exact: true }),
  ).toBeVisible();
  const write = api.calls.find(
    (call) => call.path.endsWith('/learning-plans') && call.method === 'POST',
  );
  expect(write?.body).toEqual({
    goal: 'Viết email theo tình huống công việc',
    base_plan_id: null,
    base_version: 0,
    items: [
      {
        skill: 'writing',
        objective: 'Viết email giới thiệu',
        target_score: 0,
        target_date: '2026-12-01',
      },
      {
        skill: 'speaking',
        objective: 'Trình bày hướng xử lý',
        target_score: null,
        target_date: null,
      },
      { skill: 'reading', objective: 'Đọc phản hồi email', target_score: null, target_date: null },
    ],
  });
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: version conflict retains edited multi-stage draft without publishing', async ({
  page,
}) => {
  const api = await planApi(page, 'teacher', initialPlan(), true);
  await page.goto(`/teach/${ids.enrollment}`);
  const form = editor(page);
  await expect(form.getByRole('group', { name: 'Chặng 3', exact: true })).toBeVisible();
  const first = form.getByRole('group', { name: 'Chặng 1', exact: true });
  await first.getByLabel('Nội dung chặng', { exact: true }).fill('Email cập nhật tiến độ dự án');
  await expect(first.getByLabel('Nội dung chặng', { exact: true })).toHaveValue(
    'Email cập nhật tiến độ dự án',
  );
  await form.getByRole('button', { name: 'Xóa chặng 2', exact: true }).click();
  await expect(form.locator('[data-plan-stage]')).toHaveCount(2);
  await expect(first.getByLabel('Nội dung chặng', { exact: true })).toHaveValue(
    'Email cập nhật tiến độ dự án',
  );
  await expect(form.getByRole('button', { name: 'Công bố lộ trình', exact: true })).toBeDisabled();
  await form.getByRole('button', { name: 'Lưu bản nháp lộ trình', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText('Dữ liệu đã thay đổi');
  await expect(first.getByLabel('Nội dung chặng', { exact: true })).toHaveValue(
    'Email cập nhật tiến độ dự án',
  );
  await expect(form.locator('[data-plan-stage]')).toHaveCount(2);
  const write = api.calls.find(
    (call) => call.path === `/learning-plans/${planId}` && call.method === 'PATCH',
  );
  expect(write?.body['version']).toBe(3);
  expect(api.calls.some((call) => call.path.endsWith('/publications'))).toBe(false);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: criterion edit preserves its actual skill and uses the current plan version', async ({
  page,
}) => {
  const api = await planApi(page);
  await page.goto(`/teach/${ids.enrollment}`);
  const form = editor(page);
  const criterion = form.getByRole('group', { name: 'Tiêu chí 1', exact: true });
  await expect(criterion.getByLabel('Kỹ năng', { exact: true })).toHaveValue('writing');
  await criterion
    .getByLabel('Việc học viên cần làm được', { exact: true })
    .fill('Viết email với lời đề nghị rõ ràng');
  await form.getByRole('button', { name: 'Lưu tiêu chí', exact: true }).click();
  await expect(form.getByRole('button', { name: 'Công bố lộ trình', exact: true })).toBeEnabled();
  const write = api.calls.find((call) => call.path.endsWith('/criteria') && call.method === 'PUT');
  expect(write?.body).toEqual({
    version: 3,
    criteria: [
      {
        competency_code: 'work_email',
        skill: 'writing',
        label: 'Viết email với lời đề nghị rõ ràng',
      },
    ],
  });
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: mentor updates published stage progress with its independent row version', async ({
  page,
}) => {
  const api = await planApi(page, 'teacher', initialPlan('published'));
  await page.goto(`/teach/${ids.enrollment}`);
  const row = page.locator(`[data-stage-id="${itemIds[0]}"]`);
  await expect(row.getByText('Quá hạn', { exact: true })).toBeVisible();
  await row.getByLabel('Trạng thái chặng', { exact: true }).selectOption('completed');
  await row.getByLabel('Lý do cập nhật tiến độ', { exact: true }).fill('Đã hoàn thành email mẫu.');
  await row.getByRole('button', { name: 'Lưu tiến độ', exact: true }).click();
  await expect(page.getByText('Đã hoàn thành 2/3 chặng · 66,7%', { exact: true })).toBeVisible();
  await expect(row.getByText('Quá hạn', { exact: true })).toHaveCount(0);
  const write = api.calls.find((call) => call.path.endsWith(`/stage-progress/${itemIds[0]}`));
  expect(write?.body).toEqual({
    status: 'completed',
    reason: 'Đã hoàn thành email mẫu.',
    version: 4,
  });
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: student reads published stages without teacher mutation controls', async ({
  page,
}) => {
  const api = await planApi(page, 'student', initialPlan('published'));
  await page.goto(`/learn?enrollment_id=${ids.enrollment}`);
  await expect(page.getByRole('heading', { name: 'Các chặng học tập', exact: true })).toBeVisible();
  await expect(page.getByText('Đã hoàn thành 1/3 chặng · 33,3%', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Trạng thái chặng', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Lưu tiến độ', exact: true })).toHaveCount(0);
  expect(api.calls.some((call) => call.method !== 'GET')).toBe(false);
  expect(api.unexpected).toEqual([]);
});
