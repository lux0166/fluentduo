import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Output, Plan } from '../src/api';
import { learningFixture, required, signIn, write } from './learning-fixture';

let fixture: Awaited<ReturnType<typeof learningFixture>>;
test.beforeEach(async ({ browser, baseURL }) => {
  fixture = await learningFixture(browser, baseURL);
});
const planPath = () => '/enrollments/' + fixture.enrollmentId + '/learning-plans';
const teacherPath = () => '/teacher/hoc-vien?ho-so=' + fixture.enrollmentId;
const studentPath = () => '/student/lo-trinh?ho-so=' + fixture.enrollmentId;

async function firstItem(page: Page, objective = 'Trình bày ý kiến và đưa ví dụ trong cuộc họp.') {
  const item = page.getByRole('group', { name: 'Nội dung 1', exact: true });
  await item.getByLabel('Kỹ năng', { exact: true }).selectOption('speaking');
  await item.getByLabel('Mục tiêu nội dung', { exact: true }).fill(objective);
}

test('a fresh enrollment gets its first editable draft without revealing it to the learner', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.teacher);
  expect(
    await (
      await page.request.get('/api/v1' + planPath())
    )
      .json()
      .then((page: { items: Plan[] }) => page.items),
  ).toEqual([]);
  await page.goto(teacherPath());
  await page.getByRole('button', { name: 'Tạo lộ trình', exact: true }).click();
  await expect(
    page.getByText('Trình bày ý kiến trong cuộc họp bằng tiếng Anh.', { exact: true }),
  ).toBeVisible();
  await page
    .getByLabel('Mục tiêu lộ trình', { exact: true })
    .fill('Trình bày ý kiến trong cuộc họp.');
  await firstItem(page);
  await page
    .getByRole('group', { name: 'Nội dung 1', exact: true })
    .getByLabel('Điểm mục tiêu (không bắt buộc)', { exact: true })
    .fill('75,5');
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Đã lưu bản nháp lộ trình.' }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Sửa bản nháp', exact: true }).click();
  await expect(page.getByLabel('Mục tiêu lộ trình', { exact: true })).toHaveValue(
    'Trình bày ý kiến trong cuộc họp.',
  );
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await context.newPage();
    await signIn(learner, fixture.student);
    await learner.goto(studentPath());
    await expect(
      learner.getByText('Giáo viên chưa công bố lộ trình của bạn.', { exact: true }),
    ).toBeVisible();
    expect(
      await (
        await learner.request.get('/api/v1' + planPath())
      )
        .json()
        .then((page: { items: Plan[] }) => page.items),
    ).toEqual([]);
  } finally {
    await context.close();
  }
});

async function createPlan(
  page: Page,
  goal = 'Trình bày ý kiến trong cuộc họp.',
  base: Plan | null = null,
) {
  const response = await write(page, planPath(), {
    goal,
    base_plan_id: base?.id ?? null,
    base_version: base?.version ?? 0,
    items: [
      {
        skill: 'speaking',
        objective: 'Đưa lý do và ví dụ cho ý kiến.',
        target_score: 0,
        target_date: null,
      },
    ],
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as Plan;
}
async function plans(page: Page) {
  return (await (
    await page.request.get('/api/v1' + planPath())
  )
    .json()
    .then((page: { items: Plan[] }) => page.items)) as Plan[];
}
async function publishUI(page: Page) {
  await page.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Công bố lộ trình', exact: true });
  await dialog.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Đã công bố lộ trình.' })).toBeVisible();
}

test('items keep their values when reordered and nested API errors point to the right item', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  await page.goto(teacherPath());
  await page.getByRole('button', { name: 'Tạo lộ trình', exact: true }).click();
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(page.getByLabel('Mục tiêu lộ trình', { exact: true })).toBeFocused();
  await page.getByLabel('Mục tiêu lộ trình', { exact: true }).fill('Trao đổi trong cuộc họp.');
  await firstItem(page, 'Nêu ý kiến có lý do.');
  await page.getByRole('button', { name: 'Thêm nội dung', exact: true }).click();
  const second = page.getByRole('group', { name: 'Nội dung 2', exact: true });
  await expect(second.getByLabel('Kỹ năng', { exact: true })).toBeFocused();
  await second.getByLabel('Kỹ năng', { exact: true }).selectOption('listening');
  await second
    .getByLabel('Mục tiêu nội dung', { exact: true })
    .fill('Nghe số liệu và ghi lại ý chính.');
  await second.getByLabel('Điểm mục tiêu (không bắt buộc)', { exact: true }).fill('80,25');
  await second.getByLabel('Ngày dự kiến (không bắt buộc)', { exact: true }).fill('2027-04-30');
  await page.getByRole('button', { name: 'Đưa nội dung 2 lên', exact: true }).click();
  const moved = page.getByRole('group', { name: 'Nội dung 1', exact: true });
  await expect(moved.getByLabel('Kỹ năng', { exact: true })).toHaveValue('listening');
  await expect(moved.getByLabel('Kỹ năng', { exact: true })).toBeFocused();
  await page.route('**/api/v1/enrollments/*/learning-plans*', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const body = route.request().postDataJSON() as { items: { target_score: number | null }[] };
    if (!body.items[0]) throw new Error('Missing first item');
    body.items[0].target_score = 101;
    await route.continue({ postData: JSON.stringify(body) });
  });
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(moved.getByLabel('Điểm mục tiêu (không bắt buộc)', { exact: true })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await expect(moved.getByLabel('Mục tiêu nội dung', { exact: true })).toHaveValue(
    'Nghe số liệu và ghi lại ý chính.',
  );
  await page.unroute('**/api/v1/enrollments/*/learning-plans*');
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Đã lưu bản nháp lộ trình.' }),
  ).toBeVisible();
  const row = (await plans(page))[0];
  expect(
    row?.items.map((item) => [item.sequence_no, item.skill, item.target_score, item.target_date]),
  ).toEqual([
    [1, 'listening', 80.25, '2027-04-30'],
    [2, 'speaking', null, null],
  ]);
  await page.getByRole('button', { name: 'Sửa bản nháp', exact: true }).click();
  await page.getByRole('button', { name: 'Xóa nội dung 1', exact: true }).click();
  await expect(
    page
      .getByRole('group', { name: 'Nội dung 1', exact: true })
      .getByLabel('Kỹ năng', { exact: true }),
  ).toBeFocused();
  await expect(page.getByRole('button', { name: 'Xóa nội dung 1', exact: true })).toBeDisabled();
});

test('publication retries once with the same key; three roles see the same current plan', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.teacher);
  const draft = await createPlan(page);
  await page.goto(teacherPath());
  const keys: string[] = [];
  await page.route('**/api/v1/learning-plans/*/publications', async (route) => {
    keys.push((await route.request().allHeaders())['idempotency-key'] ?? '');
    if (keys.length > 1) return route.continue();
    expect((await route.fetch()).status()).toBe(200);
    await route.abort('failed');
  });
  await page.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Công bố lộ trình', exact: true });
  await dialog.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[0]).toBe(keys[1]);
  const current = (await plans(page))[0];
  expect(current?.id).toBe(draft.id);
  expect(current?.version).toBe(2);
  const contexts = await Promise.all([
    browser.newContext({ baseURL: required('APP_ORIGIN') }),
    browser.newContext({ baseURL: required('APP_ORIGIN') }),
  ]);
  try {
    const learner = await contexts[0]?.newPage(),
      admin = await contexts[1]?.newPage();
    if (!learner || !admin) throw new Error('Missing cross-role pages');
    await signIn(learner, fixture.student);
    await signIn(admin, fixture.admin);
    await learner.goto(studentPath());
    await expect(learner.getByRole('heading', { name: draft.goal, exact: true })).toBeVisible();
    await expect(learner.getByText('Điểm mục tiêu 0/100', { exact: true })).toBeVisible();
    expect((await plans(admin)).find((row) => row.status === 'published')?.id).toBe(draft.id);
    await learner.reload();
    await expect(learner.getByText('Phiên bản 1', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sửa bản nháp', exact: true })).toHaveCount(0);
    expect(
      (
        await write(
          page,
          '/learning-plans/' + draft.id,
          {
            version: 2,
            goal: 'Ghi đè',
            items: [{ skill: 'speaking', objective: 'Không được sửa trực tiếp.' }],
          },
          'PATCH',
        )
      ).status(),
    ).toBe(409);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test('a new revision keeps the published plan visible until the next publication', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.teacher);
  const draft = await createPlan(page);
  expect(
    (
      await write(page, '/learning-plans/' + draft.id + '/publications', { version: draft.version })
    ).status(),
  ).toBe(200);
  await page.goto(teacherPath());
  await page.getByRole('button', { name: 'Tạo phiên bản mới', exact: true }).click();
  await expect(page.getByLabel('Mục tiêu lộ trình', { exact: true })).toHaveValue(draft.goal);
  await page
    .getByLabel('Mục tiêu lộ trình', { exact: true })
    .fill('Đặt câu hỏi nối tiếp trong cuộc họp.');
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Đã lưu bản nháp lộ trình.' }),
  ).toBeVisible();
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await context.newPage();
    await signIn(learner, fixture.student);
    await learner.goto(studentPath());
    await expect(learner.getByRole('heading', { name: draft.goal, exact: true })).toBeVisible();
    await expect(
      learner.getByText('Đặt câu hỏi nối tiếp trong cuộc họp.', { exact: true }),
    ).toHaveCount(0);
    await publishUI(page);
    await learner.reload();
    await expect(
      learner.getByRole('heading', { name: 'Đặt câu hỏi nối tiếp trong cuộc họp.', exact: true }),
    ).toBeVisible();
    await expect(learner.getByText('Phiên bản 2', { exact: true })).toBeVisible();
    const visible = await plans(learner);
    expect(visible).toHaveLength(1);
    expect(visible[0]?.revision).toBe(2);
    const retired = (await (
      await learner.request.get('/api/v1' + planPath() + '?status=retired')
    ).json()) as Output<'/api/v1/enrollments/{id}/learning-plans'>;
    expect(retired.next_cursor).toBeNull();
    expect(retired.items[0]?.id).toBe(draft.id);
  } finally {
    await context.close();
  }
});

test('edit conflicts keep local content and only overwrite after an explicit comparison choice', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  const draft = await createPlan(page);
  await page.goto(teacherPath());
  await page.getByRole('button', { name: 'Sửa bản nháp', exact: true }).click();
  await page
    .getByLabel('Mục tiêu lộ trình', { exact: true })
    .fill('Mục tiêu đang soạn ở phiên này.');
  expect(
    (
      await write(
        page,
        '/learning-plans/' + draft.id,
        {
          version: draft.version,
          goal: 'Mục tiêu mới từ phiên khác.',
          items: [{ skill: 'reading', objective: 'Đọc thông báo công việc.' }],
        },
        'PATCH',
      )
    ).status(),
  ).toBe(200);
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Mục tiêu mới từ phiên khác.', exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Mục tiêu lộ trình', { exact: true })).toHaveValue(
    'Mục tiêu đang soạn ở phiên này.',
  );
  await expect(page.getByRole('button', { name: 'Lưu bản nháp', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Dùng nội dung đang soạn', exact: true }).click();
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Đã lưu bản nháp lộ trình.' }),
  ).toBeVisible();
  expect((await plans(page))[0]?.version).toBe(3);
  expect((await plans(page))[0]?.goal).toBe('Mục tiêu đang soạn ở phiên này.');
  await page.getByRole('button', { name: 'Sửa bản nháp', exact: true }).click();
  await page.getByLabel('Mục tiêu lộ trình', { exact: true }).fill('Nội dung chưa gửi.');
  expect(
    (await write(page, '/learning-plans/' + draft.id + '/publications', { version: 3 })).status(),
  ).toBe(200);
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(
    page.getByText('Bản này đã được công bố. Về lộ trình để tạo phiên bản mới.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Mục tiêu lộ trình', { exact: true })).toHaveValue(
    'Nội dung chưa gửi.',
  );
  await expect(
    page.getByRole('button', { name: 'Dùng nội dung đang soạn', exact: true }),
  ).toHaveCount(0);
});

test('creation uses the latest base and never turns a concurrent draft into a silent overwrite', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  await page.goto(teacherPath());
  await page.getByRole('button', { name: 'Tạo lộ trình', exact: true }).click();
  await page.getByLabel('Mục tiêu lộ trình', { exact: true }).fill('Mục tiêu riêng đang soạn.');
  await firstItem(page);
  const concurrent = await createPlan(page, 'Bản nháp được lưu từ phiên khác.');
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(page.getByRole('heading', { name: concurrent.goal, exact: true })).toBeVisible();
  await expect(page.getByLabel('Mục tiêu lộ trình', { exact: true })).toHaveValue(
    'Mục tiêu riêng đang soạn.',
  );
  await page.getByRole('button', { name: 'Dùng nội dung đang soạn', exact: true }).click();
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Đã lưu bản nháp lộ trình.' }),
  ).toBeVisible();
  const rows = await plans(page);
  expect(rows).toHaveLength(2);
  expect(rows[0]?.revision).toBe(2);
  expect(rows.find((row) => row.id === concurrent.id)?.goal).toBe(concurrent.goal);
  const second = rows[0];
  if (!second) throw new Error('Missing second draft');
  expect(
    (
      await write(page, '/learning-plans/' + concurrent.id + '/publications', {
        version: concurrent.version,
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await write(page, '/learning-plans/' + second.id + '/publications', {
        version: second.version,
      })
    ).status(),
  ).toBe(200);
  await page.goto(teacherPath());
  await page.getByLabel('Phiên bản lộ trình', { exact: true }).selectOption(concurrent.id);
  await expect(page.getByLabel('Phiên bản lộ trình', { exact: true })).toHaveValue(concurrent.id);
  await page.getByRole('button', { name: 'Tạo phiên bản mới', exact: true }).click();
  await expect(page.getByLabel('Mục tiêu lộ trình', { exact: true })).toHaveValue(concurrent.goal);
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Đã lưu bản nháp lộ trình.' }),
  ).toBeVisible();
  expect((await plans(page))[0]?.revision).toBe(3);
});

test('lost create and edit responses reconcile without replaying either write', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  await page.goto(teacherPath());
  await page.getByRole('button', { name: 'Tạo lộ trình', exact: true }).click();
  await page.getByLabel('Mục tiêu lộ trình', { exact: true }).fill('Trao đổi rõ ý trong cuộc họp.');
  await firstItem(page);
  let posts = 0,
    patches = 0;
  await page.route('**/api/v1/enrollments/*/learning-plans*', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    posts++;
    expect((await route.fetch()).status()).toBe(201);
    await route.abort('failed');
  });
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Lưu bản nháp', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Mở bản nháp tìm thấy', exact: true }).click();
  expect(posts).toBe(1);
  await page.getByRole('button', { name: 'Sửa bản nháp', exact: true }).click();
  await page.getByLabel('Mục tiêu lộ trình', { exact: true }).fill('Nêu ý kiến kèm ví dụ.');
  await page.route('**/api/v1/learning-plans/*', async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    patches++;
    expect((await route.fetch()).status()).toBe(200);
    await route.abort('failed');
  });
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await page.getByRole('button', { name: 'Mở bản nháp tìm thấy', exact: true }).click();
  expect(patches).toBe(1);
  const rows = await plans(page);
  expect(rows).toHaveLength(1);
  expect(rows[0]?.version).toBe(2);
  expect(rows[0]?.goal).toBe('Nêu ý kiến kèm ví dụ.');
});

test('an unsent creation preserves the form and the retry button performs only reads', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  await page.goto(teacherPath());
  await page.getByRole('button', { name: 'Tạo lộ trình', exact: true }).click();
  await page
    .getByLabel('Mục tiêu lộ trình', { exact: true })
    .fill('Giữ mục tiêu này khi mất mạng.');
  await firstItem(page);
  let posts = 0;
  await page.route('**/api/v1/enrollments/*/learning-plans*', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    posts++;
    await route.abort('failed');
  });
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await page.getByRole('button', { name: 'Kiểm tra bản lưu', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Lưu bản nháp', exact: true })).toBeDisabled();
  await expect(page.getByLabel('Mục tiêu lộ trình', { exact: true })).toHaveValue(
    'Giữ mục tiêu này khi mất mạng.',
  );
  expect(posts).toBe(1);
  expect(await plans(page)).toEqual([]);
});

test('only the mentor can write; other roles cannot fetch draft or unrelated plan data', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.teacher);
  const draft = await createPlan(page);
  for (const account of [fixture.student, fixture.outsider, fixture.stranger, fixture.admin]) {
    const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
    try {
      const other = await context.newPage();
      await signIn(other, account);
      expect(
        (
          await write(other, planPath(), {
            goal: 'Không có quyền',
            items: [{ skill: 'speaking', objective: 'Không có quyền' }],
            base_plan_id: draft.id,
            base_version: draft.version,
          })
        ).status(),
      ).toBe(404);
      expect(
        (
          await write(
            other,
            '/learning-plans/' + draft.id,
            {
              goal: 'Không có quyền',
              items: [{ skill: 'speaking', objective: 'Không có quyền' }],
              version: draft.version,
            },
            'PATCH',
          )
        ).status(),
      ).toBe(404);
      expect(
        (
          await write(other, '/learning-plans/' + draft.id + '/publications', {
            version: draft.version,
          })
        ).status(),
      ).toBe(404);
      const response = await other.request.get('/api/v1' + planPath());
      if (account === fixture.admin) {
        expect(response.status()).toBe(200);
        const page = (await response.json()) as Output<'/api/v1/enrollments/{id}/learning-plans'>;
        expect(page.next_cursor).toBeNull();
        expect(page.items[0]?.id).toBe(draft.id);
      } else if (account === fixture.student) {
        expect(response.status()).toBe(200);
        expect(await response.json()).toEqual({ items: [], next_cursor: null });
        expect((await other.request.get('/api/v1' + planPath() + '?status=draft')).status()).toBe(
          422,
        );
      } else expect(response.status()).toBe(404);
    } finally {
      await context.close();
    }
  }
});

test('existing goals and assessments are available while drafting; failed reads and expired sessions recover', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  const response = await write(page, '/assessments', {
    enrollment_id: fixture.enrollmentId,
    rubric_version: 'internal-v1',
    scores: ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
      skill,
      score: 60,
      rationale: '',
    })),
    comment: 'Phát âm rõ; cần luyện nghe số liệu.',
  });
  expect(response.status()).toBe(201);
  const assessment = (await response.json()) as { id: string; version: number };
  expect(
    (
      await write(page, '/assessments/' + assessment.id + '/publications', {
        version: assessment.version,
      })
    ).status(),
  ).toBe(200);
  await page.route('**/api/v1/enrollments/*/learning-plans*', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/problem+json',
      body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }),
    }),
  );
  await page.goto(teacherPath());
  await expect(page.getByRole('alert')).toBeVisible();
  await page.unroute('**/api/v1/enrollments/*/learning-plans*');
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await page.getByRole('button', { name: 'Tạo lộ trình', exact: true }).click();
  await page.getByText('Xem kết quả đánh giá đã công bố', { exact: true }).click();
  await expect(
    page.getByText('Phát âm rõ; cần luyện nghe số liệu.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Mục tiêu lộ trình', { exact: true })).toHaveValue('');
  await page.context().clearCookies();
  await page.reload();
  await expect(page).toHaveURL(/\/dang-nhap$/);
});

test('a publication conflict refreshes the saved draft instead of reporting success', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  const draft = await createPlan(page);
  await page.goto(teacherPath());
  await page.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
  expect(
    (
      await write(
        page,
        '/learning-plans/' + draft.id,
        {
          version: draft.version,
          goal: 'Mục tiêu vừa sửa ở phiên khác.',
          items: [{ skill: 'speaking', objective: 'Trình bày lại ý chính.' }],
        },
        'PATCH',
      )
    ).status(),
  ).toBe(200);
  await page
    .getByRole('dialog', { name: 'Công bố lộ trình', exact: true })
    .getByRole('button', { name: 'Công bố lộ trình', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Mục tiêu vừa sửa ở phiên khác.', exact: true }),
  ).toBeVisible();
  expect((await plans(page))[0]?.status).toBe('draft');
});

test('plan forms and published content reflow at every required width and keep focus visible', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.teacher);
  const draft = await createPlan(page);
  expect(
    (
      await write(page, '/learning-plans/' + draft.id + '/publications', { version: draft.version })
    ).status(),
  ).toBe(200);
  const context = await browser.newContext({
    baseURL: required('APP_ORIGIN'),
    reducedMotion: 'reduce',
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const directory = resolve(import.meta.dirname, '../../../docs/design/phase3-qa');
  await mkdir(directory, { recursive: true });
  try {
    const learner = await context.newPage();
    await signIn(learner, fixture.student);
    for (const width of [1440, 1024, 768, 390, 320]) {
      const height = width <= 390 ? 844 : 1024;
      for (const target of [page, learner]) await target.setViewportSize({ width, height });
      await page.goto(teacherPath());
      await page.getByRole('button', { name: 'Tạo phiên bản mới', exact: true }).click();
      await expect(page.getByLabel('Mục tiêu lộ trình', { exact: true })).toBeFocused();
      await learner.goto(studentPath());
      await expect(learner.getByRole('heading', { name: draft.goal, exact: true })).toBeVisible();
      for (const target of [page, learner])
        expect(
          await target.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          ),
        ).toBe(true);
      await page.screenshot({
        path: resolve(directory, `teacher-plan-${width}.png`),
        fullPage: true,
      });
      await learner.screenshot({
        path: resolve(directory, `student-plan-${width}.png`),
        fullPage: true,
      });
    }
    await page.getByRole('button', { name: 'Thêm nội dung', exact: true }).click();
    for (const label of [
      'Kỹ năng',
      'Mục tiêu nội dung',
      'Điểm mục tiêu (không bắt buộc)',
      'Ngày dự kiến (không bắt buộc)',
    ]) {
      const field = page
        .getByRole('group', { name: 'Nội dung 2', exact: true })
        .getByLabel(label, { exact: true });
      await field.focus();
      const box = await field.boundingBox(),
        dock = await page
          .getByRole('navigation', { name: 'Điều hướng chính', exact: true })
          .boundingBox(),
        header = await page.locator('.shell-header').boundingBox();
      if (!box || !dock || !header) throw new Error('Missing focus geometry');
      expect(box.y, label).toBeGreaterThanOrEqual(header.y + header.height);
      expect(box.y + box.height, label).toBeLessThanOrEqual(dock.y);
    }
    expect(
      await page
        .getByRole('button', { name: 'Lưu bản nháp', exact: true })
        .evaluate((node) => getComputedStyle(node).transitionDuration),
    ).toBe('0s');
    await page.getByRole('button', { name: 'Về lộ trình', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Lộ trình', exact: true })).toBeFocused();
    await learner.context().clearCookies();
    await learner.reload();
    await expect(learner).toHaveURL(/\/dang-nhap$/);
  } finally {
    await context.close();
  }
});
