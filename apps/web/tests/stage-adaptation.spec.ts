import { mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Plan } from '../src/api';
import { dateKey, shiftDay } from '../src/dates';
import { learningFixture, required, signIn, write } from './learning-fixture';
let fixture: Awaited<ReturnType<typeof learningFixture>>;
let baseTime: number;
const teacherPath = () => '/teacher/hoc-vien?ho-so=' + fixture.enrollmentId;
const studentPath = () => '/student/lo-trinh?ho-so=' + fixture.enrollmentId;
async function setClock(time: number) {
  const path = resolve(required('FLUENTDUO_QA_CLOCK'));
  if (
    dirname(path) !== resolve(import.meta.dirname, '../../../.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(path))
  )
    throw new Error('Dedicated browser test clock required');
  await writeFile(path, new Date(time).toISOString());
}
// These writes run while a browser POST is paused, immediately after its CSRF refresh.
async function concurrentWrite(
  page: Page,
  token: string | undefined,
  path: string,
  body: object,
  method: 'POST' | 'PUT' = 'POST',
) {
  if (!token) throw new Error('The paused request must carry its current CSRF token.');
  return page.request.fetch('/api/v1' + path, {
    method,
    data: body,
    headers: {
      Origin: required('APP_ORIGIN'),
      'X-CSRF-Token': token,
      'Idempotency-Key': crypto.randomUUID(),
    },
  });
}
test.beforeEach(async ({ browser, baseURL }) => {
  baseTime = Date.parse(dateKey() + 'T23:59:59+07:00');
  await setClock(baseTime);
  fixture = await learningFixture(browser, baseURL);
});
async function published(page: Page) {
  const today = dateKey(new Date(baseTime));
  const response = await write(page, '/enrollments/' + fixture.enrollmentId + '/learning-plans', {
    goal: 'Trình bày ý kiến và trao đổi trong cuộc họp.',
    base_plan_id: null,
    base_version: 0,
    items: [
      {
        skill: 'speaking',
        objective: 'Nêu ý kiến và đưa dẫn chứng.',
        target_date: shiftDay(today, -1),
        target_score: 75,
      },
      {
        skill: 'listening',
        objective: 'Nghe và hỏi lại để xác nhận ý.',
        target_date: today,
        target_score: null,
      },
      {
        skill: 'writing',
        objective: 'Viết email tổng kết cuộc họp.',
        target_date: null,
        target_score: null,
      },
    ],
  });
  expect(response.status()).toBe(201);
  const row = (await response.json()) as Plan;
  const publication = await write(page, '/learning-plans/' + row.id + '/publications', {
    version: row.version,
  });
  expect(publication.status()).toBe(200);
  return (await publication.json()) as Plan;
}
test('the mentor records goal progress and the learner sees the same status, reason and server percentage', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.teacher);
  const plan = await published(page);
  await page.goto(teacherPath());
  await expect(page.getByRole('region', { name: 'Tiến độ lộ trình', exact: true })).toBeVisible();
  const first = page.getByRole('listitem', { name: 'Mục tiêu 1', exact: true });
  await first.getByRole('button', { name: 'Cập nhật trạng thái', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Cập nhật trạng thái mục tiêu', exact: true });
  await form.getByLabel('Trạng thái', { exact: true }).selectOption('completed');
  await form
    .getByLabel('Lý do cập nhật', { exact: true })
    .fill('Nêu được ý kiến và đưa hai ví dụ trong buổi học.');
  await form.getByRole('button', { name: 'Lưu trạng thái', exact: true }).click();
  await expect(form).not.toBeVisible();
  await expect(first.getByText('Đã hoàn thành', { exact: true })).toBeVisible();
  await page.reload();
  await expect(
    first.getByText('Nêu được ý kiến và đưa hai ví dụ trong buổi học.', { exact: true }),
  ).toBeVisible();
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await context.newPage();
    await signIn(learner, fixture.student);
    await learner.goto(studentPath());
    await expect(
      learner
        .getByRole('listitem', { name: 'Mục tiêu 1', exact: true })
        .getByText('Đã hoàn thành', { exact: true }),
    ).toBeVisible();
    await expect(
      learner.getByText('Nêu được ý kiến và đưa hai ví dụ trong buổi học.', { exact: true }),
    ).toBeVisible();
    await expect(
      learner.getByRole('progressbar', { name: 'Tỷ lệ hoàn thành mục tiêu', exact: true }),
    ).toHaveAttribute('value', '33.33');
    await expect(
      learner.getByRole('button', { name: 'Cập nhật trạng thái', exact: true }),
    ).toHaveCount(0);
    const read = await learner.request.get('/api/v1/learning-plans/' + plan.id + '/stage-progress');
    expect(read.status()).toBe(200);
    const body = (await read.json()) as {
      summary: { completed: number; completion_percent: number };
    };
    expect(body.summary.completed).toBe(1);
    expect(body.summary.completion_percent).toBe(33.33);
  } finally {
    await context.close();
  }
});

test('stage conflicts preserve input and only replace the server status after an explicit choice', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  const plan = await published(page);
  const item = plan.items[0];
  if (!item) throw new Error('Missing goal');
  await page.goto(teacherPath());
  await page
    .getByRole('listitem', { name: 'Mục tiêu 1', exact: true })
    .getByRole('button', { name: 'Cập nhật trạng thái', exact: true })
    .click();
  const form = page.getByRole('dialog', { name: 'Cập nhật trạng thái mục tiêu', exact: true });
  await form.getByRole('button', { name: 'Lưu trạng thái', exact: true }).click();
  await expect(form.getByLabel('Lý do cập nhật', { exact: true })).toBeFocused();
  await form.getByLabel('Trạng thái', { exact: true }).selectOption('completed');
  await form
    .getByLabel('Lý do cập nhật', { exact: true })
    .fill('Đã hoàn thành phần trình bày trong buổi học.');
  expect(
    (
      await write(
        page,
        '/learning-plans/' + plan.id + '/stage-progress/' + item.id,
        { status: 'in_progress', reason: 'Cập nhật từ phiên khác.', version: 0 },
        'PUT',
      )
    ).status(),
  ).toBe(200);
  await form.getByRole('button', { name: 'Lưu trạng thái', exact: true }).click();
  await expect(form.getByText('Cập nhật từ phiên khác.', { exact: true })).toBeVisible();
  await expect(form.getByLabel('Trạng thái', { exact: true })).toHaveValue('completed');
  await expect(form.getByLabel('Lý do cập nhật', { exact: true })).toHaveValue(
    'Đã hoàn thành phần trình bày trong buổi học.',
  );
  await expect(form.getByRole('button', { name: 'Lưu trạng thái', exact: true })).toBeDisabled();
  await form.getByRole('button', { name: 'Giữ nội dung đang nhập', exact: true }).click();
  await form.getByRole('button', { name: 'Lưu trạng thái', exact: true }).click();
  await expect(form).not.toBeVisible();
  const report = (await (
    await page.request.get('/api/v1/learning-plans/' + plan.id + '/stage-progress')
  ).json()) as { items: { status: string; version: number }[] };
  expect(report.items[0]).toMatchObject({ status: 'completed', version: 2 });
  const plans = (await (
    await page.request.get('/api/v1/enrollments/' + fixture.enrollmentId + '/learning-plans')
  )
    .json()
    .then((page: { items: Plan[] }) => page.items)) as Plan[];
  expect(plans[0]?.version).toBe(plan.version);
});

test('lost and unsent stage writes keep their inputs and use reads without repeating PUT', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  await published(page);
  await page.goto(teacherPath());
  let puts = 0;
  await page.route('**/api/v1/learning-plans/*/stage-progress/*', async (route) => {
    if (route.request().method() !== 'PUT') return route.continue();
    puts++;
    if (puts === 1) expect((await route.fetch()).status()).toBe(200);
    await route.abort('failed');
  });
  const first = page.getByRole('listitem', { name: 'Mục tiêu 1', exact: true });
  await first.getByRole('button', { name: 'Cập nhật trạng thái', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Cập nhật trạng thái mục tiêu', exact: true });
  await form.getByLabel('Trạng thái', { exact: true }).selectOption('completed');
  await form.getByLabel('Lý do cập nhật', { exact: true }).fill('Đủ dẫn chứng đánh giá.');
  await form.getByRole('button', { name: 'Lưu trạng thái', exact: true }).click();
  await expect(form.getByRole('button', { name: 'Lưu trạng thái', exact: true })).toBeDisabled();
  await form.getByRole('button', { name: 'Xem trạng thái đã lưu', exact: true }).click();
  await expect(first.getByText('Đã hoàn thành', { exact: true })).toBeVisible();
  expect(puts).toBe(1);
  await page
    .getByRole('listitem', { name: 'Mục tiêu 2', exact: true })
    .getByRole('button', { name: 'Cập nhật trạng thái', exact: true })
    .click();
  await form
    .getByLabel('Lý do cập nhật', { exact: true })
    .fill('Nội dung chưa được gửi tới server.');
  await form.getByRole('button', { name: 'Lưu trạng thái', exact: true }).click();
  await form.getByRole('button', { name: 'Kiểm tra kết quả', exact: true }).click();
  await expect(form.getByLabel('Lý do cập nhật', { exact: true })).toHaveValue(
    'Nội dung chưa được gửi tới server.',
  );
  await expect(form.getByRole('button', { name: 'Lưu trạng thái', exact: true })).toBeDisabled();
  expect(puts).toBe(2);
});

test('overdue follows Vietnamese midnight from the API and goals without dates stay undated', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  await published(page);
  await page.goto(teacherPath());
  const first = page.getByRole('listitem', { name: 'Mục tiêu 1', exact: true }),
    second = page.getByRole('listitem', { name: 'Mục tiêu 2', exact: true }),
    third = page.getByRole('listitem', { name: 'Mục tiêu 3', exact: true });
  await expect(first.getByText('Quá ngày dự kiến', { exact: true })).toBeVisible();
  await expect(second.getByText('Quá ngày dự kiến', { exact: true })).toHaveCount(0);
  await expect(third.getByText('Chưa đặt ngày dự kiến', { exact: true })).toBeVisible();
  await setClock(baseTime + 1000);
  await page.getByRole('button', { name: 'Tải lại tiến độ', exact: true }).click();
  await expect(second.getByText('Quá ngày dự kiến', { exact: true })).toBeVisible();
  await expect(third.getByText('Quá ngày dự kiến', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tải lại tiến độ', exact: true })).toBeFocused();
  const region = page.getByRole('region', { name: 'Tiến độ lộ trình', exact: true });
  await expect(region.getByRole('progressbar')).toHaveAttribute('value', '0');
  const date = dateKey(new Date(baseTime + 1000));
  await expect(region).toContainText(
    date.slice(8) + '/' + date.slice(5, 7) + '/' + date.slice(0, 4),
  );
});

test('retiring a plan while a status form is open preserves its reason and blocks the stale write', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  const plan = await published(page);
  await page.goto(teacherPath());
  await page
    .getByRole('listitem', { name: 'Mục tiêu 1', exact: true })
    .getByRole('button', { name: 'Cập nhật trạng thái', exact: true })
    .click();
  const form = page.getByRole('dialog', { name: 'Cập nhật trạng thái mục tiêu', exact: true });
  await form
    .getByLabel('Lý do cập nhật', { exact: true })
    .fill('Giữ lại lý do để kiểm tra khi đổi phiên bản.');
  const draft = await write(page, '/enrollments/' + fixture.enrollmentId + '/learning-plans', {
    base_plan_id: plan.id,
    base_version: plan.version,
    goal: 'Mục tiêu mới.',
    items: [{ skill: 'speaking', objective: 'Nêu ý kiến rõ ràng.' }],
  });
  expect(draft.status()).toBe(201);
  const saved = (await draft.json()) as Plan;
  expect(
    (
      await write(page, '/learning-plans/' + saved.id + '/publications', { version: saved.version })
    ).status(),
  ).toBe(200);
  await form.getByRole('button', { name: 'Lưu trạng thái', exact: true }).click();
  await expect(form.getByText(/Lộ trình này không còn đang áp dụng/)).toBeVisible();
  await expect(form.getByLabel('Lý do cập nhật', { exact: true })).toHaveValue(
    'Giữ lại lý do để kiểm tra khi đổi phiên bản.',
  );
  await expect(form.getByRole('button', { name: 'Lưu trạng thái', exact: true })).toBeDisabled();
  await form.getByRole('button', { name: 'Về lộ trình', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mục tiêu mới.', exact: true })).toBeVisible();
});

test('stage read failures retry, expired sessions leave the page, and unrelated roles cannot update goals', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.teacher);
  const plan = await published(page);
  const item = plan.items[0];
  if (!item) throw new Error('Missing goal');
  await page.route('**/api/v1/learning-plans/*/stage-progress', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/problem+json',
      body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }),
    }),
  );
  await page.goto(teacherPath());
  await expect(page.getByRole('alert')).toBeVisible();
  await page.unroute('**/api/v1/learning-plans/*/stage-progress');
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Tiến độ lộ trình', exact: true })).toBeVisible();
  for (const account of [fixture.student, fixture.outsider, fixture.admin]) {
    const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
    try {
      const other = await context.newPage();
      await signIn(other, account);
      expect(
        (
          await write(
            other,
            '/learning-plans/' + plan.id + '/stage-progress/' + item.id,
            { status: 'completed', reason: 'Không được ghi.', version: 0 },
            'PUT',
          )
        ).status(),
      ).toBe(404);
      expect(
        (
          await write(other, '/learning-plans/' + plan.id + '/adaptations', {
            base_plan_id: plan.id,
            base_version: plan.version,
            shift_days: 7,
            reason: 'Không được gia hạn.',
          })
        ).status(),
      ).toBe(404);
      if (account === fixture.outsider)
        expect(
          (
            await other.request.get('/api/v1/learning-plans/' + plan.id + '/stage-progress')
          ).status(),
        ).toBe(404);
    } finally {
      await context.close();
    }
  }
  await page.context().clearCookies();
  await page.reload();
  await expect(page).toHaveURL(/\/dang-nhap$/);
});

test('adaptation validates days and reason then replays a lost response with one draft and the same request key', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  const plan = await published(page);
  await page.goto(teacherPath());
  await page.getByRole('button', { name: 'Gia hạn phần chưa hoàn thành', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Gia hạn phần chưa hoàn thành', exact: true }),
    days = form.getByLabel('Số ngày gia hạn', { exact: true }),
    reason = form.getByLabel('Lý do gia hạn', { exact: true });
  await days.fill('0');
  await form.getByRole('button', { name: 'Tạo bản nháp gia hạn', exact: true }).click();
  await expect(days).toBeFocused();
  await expect(form.getByText('Nhập số ngày nguyên từ 1 đến 365.', { exact: true })).toBeVisible();
  await days.fill('366');
  await form.getByRole('button', { name: 'Tạo bản nháp gia hạn', exact: true }).click();
  await expect(days).toBeFocused();
  await days.fill('7');
  await form.getByRole('button', { name: 'Tạo bản nháp gia hạn', exact: true }).click();
  await expect(reason).toBeFocused();
  await reason.fill('Thêm thời gian luyện nói theo mục tiêu đã thống nhất.');
  const keys: string[] = [],
    bodies: unknown[] = [];
  await page.route('**/api/v1/learning-plans/' + plan.id + '/adaptations', async (route) => {
    keys.push(route.request().headers()['idempotency-key'] ?? '');
    bodies.push(route.request().postDataJSON());
    if (keys.length === 1) {
      expect((await route.fetch()).status()).toBe(201);
      return route.abort('failed');
    }
    return route.continue();
  });
  await form.getByRole('button', { name: 'Tạo bản nháp gia hạn', exact: true }).click();
  await expect(days).toBeDisabled();
  await expect(reason).toBeDisabled();
  await form.getByRole('button', { name: 'Thử lại tạo bản nháp', exact: true }).click();
  await expect(form).not.toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  expect(bodies[1]).toEqual(bodies[0]);
  const plans = (await (
    await page.request.get('/api/v1/enrollments/' + fixture.enrollmentId + '/learning-plans')
  )
    .json()
    .then((page: { items: Plan[] }) => page.items)) as Plan[];
  expect(plans).toHaveLength(2);
  expect(plans.filter((row) => row.status === 'draft')).toHaveLength(1);
  expect(plans.find((row) => row.id === plan.id)?.status).toBe('published');
});

test('adaptation never writes after a failed preview read and requires another review when stage progress changes', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  const plan = await published(page);
  const item = plan.items[0];
  if (!item) throw new Error('Missing goal');
  await page.goto(teacherPath());
  await page.getByRole('button', { name: 'Gia hạn phần chưa hoàn thành', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Gia hạn phần chưa hoàn thành', exact: true });
  await form
    .getByLabel('Lý do gia hạn', { exact: true })
    .fill('Chỉ gia hạn phần còn cần luyện tập.');
  let posts = 0;
  await page.route('**/api/v1/learning-plans/' + plan.id + '/adaptations', (route) => {
    posts++;
    return route.continue();
  });
  await page.route('**/api/v1/learning-plans/' + plan.id + '/stage-progress', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/problem+json',
      body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }),
    }),
  );
  await form.getByRole('button', { name: 'Tạo bản nháp gia hạn', exact: true }).click();
  await expect(form.getByRole('alert')).toBeVisible();
  expect(posts).toBe(0);
  await expect(form.getByLabel('Lý do gia hạn', { exact: true })).toHaveValue(
    'Chỉ gia hạn phần còn cần luyện tập.',
  );
  await page.unroute('**/api/v1/learning-plans/' + plan.id + '/stage-progress');
  expect(
    (
      await write(
        page,
        '/learning-plans/' + plan.id + '/stage-progress/' + item.id,
        { version: 0, status: 'completed', reason: 'Đã hoàn thành ở phiên khác.' },
        'PUT',
      )
    ).status(),
  ).toBe(200);
  await form.getByRole('button', { name: 'Tạo bản nháp gia hạn', exact: true }).click();
  await expect(form.getByText(/Tiến độ vừa thay đổi/)).toBeVisible();
  await expect(
    form.getByRole('region', { name: 'Xem trước ngày dự kiến', exact: true }).getByRole('listitem'),
  ).toHaveCount(2);
  expect(posts).toBe(0);
  await form.getByRole('button', { name: 'Tạo bản nháp gia hạn', exact: true }).click();
  await expect(form).not.toBeVisible();
  expect(posts).toBe(1);
});

test('a draft created in another session stops adaptation at preflight while preserving the entered reason and days', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  const plan = await published(page);
  await page.goto(teacherPath());
  await page.getByRole('button', { name: 'Gia hạn phần chưa hoàn thành', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Gia hạn phần chưa hoàn thành', exact: true });
  await form.getByLabel('Số ngày gia hạn', { exact: true }).fill('14');
  await form.getByLabel('Lý do gia hạn', { exact: true }).fill('Giữ lý do khi có bản nháp khác.');
  const response = await write(page, '/enrollments/' + fixture.enrollmentId + '/learning-plans', {
    base_plan_id: plan.id,
    base_version: plan.version,
    goal: 'Bản nháp từ phiên khác.',
    items: [{ skill: 'speaking', objective: 'Trao đổi rõ ý trong cuộc họp.' }],
  });
  expect(response.status()).toBe(201);
  const draft = (await response.json()) as Plan;
  let posts = 0;
  await page.route('**/api/v1/learning-plans/' + plan.id + '/adaptations', (route) => {
    posts++;
    return route.continue();
  });
  await form.getByRole('button', { name: 'Tạo bản nháp gia hạn', exact: true }).click();
  await expect(form.getByText(/Lộ trình đã có phiên bản mới/)).toBeVisible();
  expect(posts).toBe(0);
  await expect(form.getByLabel('Số ngày gia hạn', { exact: true })).toHaveValue('14');
  await expect(form.getByLabel('Lý do gia hạn', { exact: true })).toHaveValue(
    'Giữ lý do khi có bản nháp khác.',
  );
  await expect(
    form.getByRole('button', { name: 'Tạo bản nháp gia hạn', exact: true }),
  ).toBeDisabled();
  await form.getByRole('button', { name: 'Mở phiên bản mới nhất', exact: true }).click();
  await expect(page.getByLabel('Phiên bản lộ trình', { exact: true })).toHaveValue(draft.id);
});

test('the server rejects a concurrent new base between preview and POST without creating another draft', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  const plan = await published(page);
  await page.goto(teacherPath());
  await page.getByRole('button', { name: 'Gia hạn phần chưa hoàn thành', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Gia hạn phần chưa hoàn thành', exact: true });
  await form
    .getByLabel('Lý do gia hạn', { exact: true })
    .fill('Giữ nhập liệu khi base thay đổi đúng lúc gửi.');
  await page.route('**/api/v1/learning-plans/' + plan.id + '/adaptations', async (route) => {
    const response = await concurrentWrite(
      page,
      route.request().headers()['x-csrf-token'],
      '/enrollments/' + fixture.enrollmentId + '/learning-plans',
      {
        base_plan_id: plan.id,
        base_version: plan.version,
        goal: 'Bản nháp được tạo đồng thời.',
        items: [{ skill: 'listening', objective: 'Xác nhận ý chính sau khi nghe.' }],
      },
    );
    const problem =
      response.status() >= 400 ? ((await response.json()) as { code: string }) : undefined;
    expect(response.status(), problem?.code).toBe(201);
    await route.continue();
  });
  await form.getByRole('button', { name: 'Tạo bản nháp gia hạn', exact: true }).click();
  await expect(form.getByText(/Lộ trình đã có phiên bản mới/)).toBeVisible();
  await expect(form.getByLabel('Lý do gia hạn', { exact: true })).toHaveValue(
    'Giữ nhập liệu khi base thay đổi đúng lúc gửi.',
  );
  const plans = (await (
    await page.request.get('/api/v1/enrollments/' + fixture.enrollmentId + '/learning-plans')
  )
    .json()
    .then((page: { items: Plan[] }) => page.items)) as Plan[];
  expect(plans).toHaveLength(2);
  expect(plans[0]?.goal).toBe('Bản nháp được tạo đồng thời.');
});

test('all goals completed during the POST produce no draft and the current plan cannot be extended further', async ({
  page,
}) => {
  await signIn(page, fixture.teacher);
  const plan = await published(page);
  await page.goto(teacherPath());
  await page.getByRole('button', { name: 'Gia hạn phần chưa hoàn thành', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Gia hạn phần chưa hoàn thành', exact: true });
  await form
    .getByLabel('Lý do gia hạn', { exact: true })
    .fill('Giữ lại lý do để đối chiếu kết quả.');
  await page.route('**/api/v1/learning-plans/' + plan.id + '/adaptations', async (route) => {
    for (const item of plan.items)
      expect(
        (
          await concurrentWrite(
            page,
            route.request().headers()['x-csrf-token'],
            '/learning-plans/' + plan.id + '/stage-progress/' + item.id,
            { version: 0, status: 'completed', reason: 'Đã đủ bằng chứng hoàn thành.' },
            'PUT',
          )
        ).status(),
      ).toBe(200);
    await route.continue();
  });
  await form.getByRole('button', { name: 'Tạo bản nháp gia hạn', exact: true }).click();
  await expect(
    form.getByRole('region', { name: 'Xem trước ngày dự kiến', exact: true }),
  ).toContainText('Tất cả mục tiêu đã hoàn thành.');
  await expect(
    form.getByRole('button', { name: 'Tạo bản nháp gia hạn', exact: true }),
  ).toBeDisabled();
  await expect(form.getByLabel('Lý do gia hạn', { exact: true })).toHaveValue(
    'Giữ lại lý do để đối chiếu kết quả.',
  );
  expect(
    await (
      await page.request.get('/api/v1/enrollments/' + fixture.enrollmentId + '/learning-plans')
    )
      .json()
      .then((page: { items: Plan[] }) => page.items),
  ).toHaveLength(1);
  await form.getByRole('button', { name: 'Về lộ trình', exact: true }).click();
  await expect(
    page.getByRole('progressbar', { name: 'Tỷ lệ hoàn thành mục tiêu', exact: true }),
  ).toHaveAttribute('value', '100');
  await expect(
    page.getByRole('button', { name: 'Gia hạn phần chưa hoàn thành', exact: true }),
  ).toBeDisabled();
});

test('stage states and both dialogs reflow at all five widths with visible keyboard focus and reduced motion', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.teacher);
  const plan = await published(page);
  const first = plan.items[0];
  if (!first) throw new Error('Missing goal');
  expect(
    (
      await write(
        page,
        '/learning-plans/' + plan.id + '/stage-progress/' + first.id,
        {
          version: 0,
          status: 'in_progress',
          reason:
            'Đã nêu được ý kiến; cần luyện cách đưa dẫn chứng và trả lời câu hỏi tiếp nối. '.repeat(
              6,
            ),
        },
        'PUT',
      )
    ).status(),
  ).toBe(200);
  const context = await browser.newContext({
    baseURL: required('APP_ORIGIN'),
    reducedMotion: 'reduce',
  });
  const output = resolve(import.meta.dirname, '../../../docs/design/phase6-qa');
  await mkdir(output, { recursive: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    const learner = await context.newPage();
    await signIn(learner, fixture.student);
    for (const width of [1440, 1024, 768, 390, 320]) {
      const height = width <= 390 ? 844 : 1024;
      for (const target of [page, learner]) await target.setViewportSize({ width, height });
      await page.goto(teacherPath());
      await learner.goto(studentPath());
      for (const target of [page, learner]) {
        await expect(
          target.getByRole('region', { name: 'Tiến độ lộ trình', exact: true }),
        ).toBeVisible();
        expect(
          await target.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          ),
        ).toBe(true);
      }
      await page.screenshot({
        path: resolve(output, `teacher-stages-${width}.png`),
        fullPage: true,
      });
      await learner.screenshot({
        path: resolve(output, `student-stages-${width}.png`),
        fullPage: true,
      });
      const edit = page
        .getByRole('listitem', { name: 'Mục tiêu 1', exact: true })
        .getByRole('button', { name: 'Cập nhật trạng thái', exact: true });
      const box = await edit.boundingBox();
      if (!box) throw new Error('Missing stage action bounds');
      expect(box.height).toBeGreaterThanOrEqual(44);
      await edit.click();
      const status = page.getByRole('dialog', {
        name: 'Cập nhật trạng thái mục tiêu',
        exact: true,
      });
      await expect(status.getByLabel('Trạng thái', { exact: true })).toBeFocused();
      expect(await status.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      await page.screenshot({ path: resolve(output, `stage-form-${width}.png`) });
      await page.keyboard.press('Escape');
      await expect(status).not.toBeVisible();
      await expect(edit).toBeFocused();
      await page.getByRole('button', { name: 'Gia hạn phần chưa hoàn thành', exact: true }).click();
      const adaptation = page.getByRole('dialog', {
        name: 'Gia hạn phần chưa hoàn thành',
        exact: true,
      });
      await expect(adaptation.getByLabel('Số ngày gia hạn', { exact: true })).toBeFocused();
      expect(await adaptation.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      await page.screenshot({ path: resolve(output, `adaptation-form-${width}.png`) });
      await page.keyboard.press('Tab');
      await expect(adaptation.getByLabel('Lý do gia hạn', { exact: true })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(
        adaptation.getByRole('button', { name: 'Về lộ trình', exact: true }),
      ).toBeFocused();
      await page.keyboard.press('Tab');
      const submit = adaptation.getByRole('button', { name: 'Tạo bản nháp gia hạn', exact: true });
      await expect(submit).toBeFocused();
      const submitBounds = await submit.boundingBox(),
        dialogBounds = await adaptation.boundingBox();
      if (!submitBounds || !dialogBounds) throw new Error('Missing dialog action bounds');
      expect(submitBounds.y).toBeGreaterThanOrEqual(dialogBounds.y);
      expect(submitBounds.y + submitBounds.height).toBeLessThanOrEqual(
        dialogBounds.y + dialogBounds.height,
      );
      await page.keyboard.press('Escape');
      await expect(adaptation).not.toBeVisible();
      await expect(page.getByRole('heading', { name: 'Lộ trình', exact: true })).toBeFocused();
    }
    expect(
      await page
        .getByRole('button', { name: 'Gia hạn phần chưa hoàn thành', exact: true })
        .evaluate((node) => getComputedStyle(node).transitionDuration),
    ).toBe('0s');
  } finally {
    await context.close();
  }
});

test('adaptation previews only unfinished goals, creates a private draft and publishes through the existing editor without changing old goals', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.teacher);
  const plan = await published(page);
  const first = plan.items[0];
  if (!first) throw new Error('Missing goal');
  expect(
    (
      await write(
        page,
        '/learning-plans/' + plan.id + '/stage-progress/' + first.id,
        { version: 0, status: 'completed', reason: 'Đã đạt mục tiêu trình bày.' },
        'PUT',
      )
    ).status(),
  ).toBe(200);
  await page.goto(teacherPath());
  await page.getByRole('button', { name: 'Gia hạn phần chưa hoàn thành', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Gia hạn phần chưa hoàn thành', exact: true });
  await form.getByLabel('Số ngày gia hạn', { exact: true }).fill('7');
  await form
    .getByLabel('Lý do gia hạn', { exact: true })
    .fill('Cần thêm thời gian luyện nghe và viết email.');
  const preview = form.getByRole('region', { name: 'Xem trước ngày dự kiến', exact: true });
  await expect(preview.getByRole('listitem')).toHaveCount(2);
  await expect(preview).not.toContainText('Nêu ý kiến và đưa dẫn chứng.');
  await expect(preview).toContainText('Chưa có ngày dự kiến; giữ nguyên khi gia hạn.');
  await form.getByRole('button', { name: 'Tạo bản nháp gia hạn', exact: true }).click();
  await expect(form).not.toBeVisible();
  await expect(
    page.getByRole('status').filter({ hasText: 'Đã tạo bản nháp gia hạn.' }),
  ).toBeVisible();
  const plans = (await (
    await page.request.get('/api/v1/enrollments/' + fixture.enrollmentId + '/learning-plans')
  )
    .json()
    .then((page: { items: Plan[] }) => page.items)) as Plan[];
  const draft = plans[0];
  if (!draft) throw new Error('Missing draft');
  expect(draft.status).toBe('draft');
  expect(draft.items).toHaveLength(2);
  expect(draft.items[0]?.target_date).toBe(shiftDay(dateKey(new Date(baseTime)), 7));
  expect(draft.items[1]?.target_date).toBeNull();
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await context.newPage();
    await signIn(learner, fixture.student);
    await learner.goto(studentPath());
    await expect(learner.getByText('Nêu ý kiến và đưa dẫn chứng.', { exact: true })).toBeVisible();
    expect(
      (
        await learner.request.get('/api/v1/learning-plans/' + draft.id + '/stage-progress')
      ).status(),
    ).toBe(404);
    await page.getByRole('button', { name: 'Sửa bản nháp', exact: true }).click();
    await page
      .getByRole('group', { name: 'Nội dung 1', exact: true })
      .getByLabel('Mục tiêu nội dung', { exact: true })
      .fill('Nghe và xác nhận lại các ý chính trong cuộc họp.');
    await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
    await page.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Công bố lộ trình', exact: true })
      .getByRole('button', { name: 'Công bố lộ trình', exact: true })
      .click();
    await learner.reload();
    await expect(
      learner.getByText('Nghe và xác nhận lại các ý chính trong cuộc họp.', { exact: true }),
    ).toBeVisible();
    await expect(learner.getByText('Nêu ý kiến và đưa dẫn chứng.', { exact: true })).toHaveCount(0);
    await page.getByLabel('Phiên bản lộ trình', { exact: true }).selectOption(plan.id);
    await expect(
      page
        .getByRole('listitem', { name: 'Mục tiêu 1', exact: true })
        .getByText('Đã hoàn thành', { exact: true }),
    ).toBeVisible();
    const history = (await (
      await page.request.get('/api/v1/enrollments/' + fixture.enrollmentId + '/learning-plans')
    )
      .json()
      .then((page: { items: Plan[] }) => page.items)) as Plan[];
    expect(history.find((row) => row.id === plan.id)?.items).toEqual(plan.items);
  } finally {
    await context.close();
  }
});
