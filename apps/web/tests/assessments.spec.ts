import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { hash } from 'argon2';
import { Client } from 'pg';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Assessment } from '../src/assessment-data';

type Account = { id: string; email: string };
const sessionTokens = new WeakMap<Page, string>();
let teacher: Account, student: Account, outsider: Account, stranger: Account;
let enrollmentId = '';
const skills = ['Nghe', 'Nói', 'Đọc', 'Viết'] as const;
const scoreBody = (score = 60) =>
  ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
    skill,
    score,
    rationale: 'Nhận xét có căn cứ từ buổi đánh giá.',
  }));

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error('Missing test environment variable ' + name);
  return value;
}

async function signIn(page: Page, account: Account) {
  await page.goto('/dang-nhap');
  await page.getByLabel('Email', { exact: true }).fill(account.email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(required('DEMO_PASSWORD'));
  const response = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/auth/sessions') && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  const login = await response;
  expect(login.status()).toBe(201);
  const body = (await login.json()) as { csrf_token: string };
  if (!body.csrf_token) throw new Error('Login did not return a CSRF token');
  sessionTokens.set(page, body.csrf_token);
  page.on('response', (response) => {
    if (!response.url().endsWith('/api/v1/auth/csrf') || response.status() !== 200) return;
    void response
      .json()
      .then((body: { csrf_token?: string }) => {
        if (body.csrf_token) sessionTokens.set(page, body.csrf_token);
      })
      .catch(() => undefined);
  });
  await expect(page).toHaveURL(/\/(admin|student|teacher)(?:\?|\/|$)/);
}

async function write(page: Page, path: string, body: object, method: 'POST' | 'PATCH' = 'POST') {
  const token = sessionTokens.get(page);
  if (!token) throw new Error('Sign in before writing through the API');
  return page.request.fetch('/api/v1' + path, {
    method,
    data: body,
    headers: {
      Origin: required('APP_ORIGIN'),
      'X-CSRF-Token': token,
      'Idempotency-Key': randomUUID(),
    },
  });
}

test.beforeEach(async ({ browser, baseURL }) => {
  if (!baseURL) throw new Error('Explicit browser baseURL required.');
  const database = new URL(required('MIGRATOR_DATABASE_URL'));
  const origin = new URL(baseURL ?? '');
  if (
    process.env.ALLOW_HANDOVER_JOURNEY !== 'true' ||
    !['localhost', '127.0.0.1'].includes(database.hostname) ||
    !/^\/fluentduo_[a-z0-9_]+_demo$/.test(database.pathname) ||
    origin.protocol !== 'https:' ||
    !['localhost', '127.0.0.1'].includes(origin.hostname)
  )
    throw new Error('A fresh dedicated loopback demo is required.');
  const admin = { id: randomUUID(), email: `assessment-admin-${randomUUID()}@example.invalid` };
  teacher = { id: randomUUID(), email: `assessment-teacher-${randomUUID()}@example.invalid` };
  student = { id: randomUUID(), email: `assessment-student-${randomUUID()}@example.invalid` };
  outsider = { id: randomUUID(), email: `assessment-outsider-${randomUUID()}@example.invalid` };
  stranger = { id: randomUUID(), email: `assessment-stranger-${randomUUID()}@example.invalid` };
  const client = new Client({ connectionString: database.href });
  await client.connect();
  try {
    const password = await hash(required('DEMO_PASSWORD'));
    await client.query('BEGIN');
    for (const [account, role, name] of [
      [admin, 'admin', 'Quản trị kiểm thử'],
      [teacher, 'teacher', 'Trần Lan'],
      [student, 'student', 'Nguyễn Hà'],
      [outsider, 'teacher', 'Phạm Nam'],
      [stranger, 'student', 'Lê Hoa'],
    ] as const) {
      await client.query(
        'INSERT INTO users(id,email,password_hash,display_name,must_change_password) VALUES($1,$2,$3,$4,FALSE)',
        [account.id, account.email, password, name],
      );
      await client.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [account.id, role]);
      if (role === 'teacher')
        await client.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [account.id]);
      if (role === 'student')
        await client.query('INSERT INTO student_profiles(user_id) VALUES($1)', [account.id]);
    }
    await client.query('COMMIT');
  } finally {
    await client.end();
  }
  const context = await browser.newContext({ baseURL });
  try {
    const page = await context.newPage();
    await signIn(page, admin);
    const course = await write(page, '/courses', {
      code: 'ASSESS-' + randomUUID().slice(0, 8),
      title: 'Tiếng Anh trong công việc',
      package_units: 8,
      price_vnd: 2400000,
    });
    expect(course.status()).toBe(201);
    const saved = await write(page, '/enrollments', {
      student_id: student.id,
      mentor_id: teacher.id,
      course_id: ((await course.json()) as { id: string }).id,
    });
    expect(saved.status()).toBe(201);
    enrollmentId = ((await saved.json()) as { id: string }).id;
  } finally {
    await context.close();
  }
});

test('teacher records a partial draft; the student sees no unpublished result', async ({
  page,
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Explicit browser baseURL required.');
  await signIn(page, teacher);
  await page.goto('/teacher/danh-gia?ho-so=' + enrollmentId);
  await expect(page.getByRole('heading', { name: 'Đánh giá năng lực', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Thêm đánh giá', exact: true }).click();
  await page.getByLabel('Điểm Nghe', { exact: true }).fill('45.25');
  await page
    .getByLabel('Nhận xét Nghe', { exact: true })
    .fill('Nghe được ý chính khi người nói nói chậm.');
  await page.getByLabel('Nhận xét chung', { exact: true }).fill('Cần nghe lại phần số liệu.');
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu bản nháp.' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Công bố đánh giá', exact: true })).toBeDisabled();
  const drafts = (await (
    await page.request.get('/api/v1/assessments?enrollment_id=' + enrollmentId)
  ).json()) as { items: Assessment[] };
  const draft = drafts.items[0];
  if (!draft) throw new Error('Missing draft');
  expect(
    (
      await write(page, '/assessments/' + draft.id + '/publications', { version: draft.version })
    ).status(),
  ).toBe(422);
  const context = await browser.newContext({ baseURL });
  try {
    const learner = await context.newPage();
    await signIn(learner, student);
    await learner.goto('/student/nang-luc?ho-so=' + enrollmentId);
    await expect(
      learner.getByText('Bạn chưa có kết quả đánh giá được công bố.', { exact: true }),
    ).toBeVisible();
    const rows = (await (
      await learner.request.get('/api/v1/assessments?enrollment_id=' + enrollmentId)
    ).json()) as { items: { id: string }[] };
    expect(rows.items).toEqual([]);
    expect((await learner.request.get('/api/v1/assessments/' + draft.id)).status()).toBe(404);
  } finally {
    await context.close();
  }
});

async function createAssessment(page: Page, score = 60, comment = 'Nhận xét trước công bố.') {
  const response = await write(page, '/assessments', {
    enrollment_id: enrollmentId,
    rubric_version: 'internal-v1',
    scores: scoreBody(score),
    comment,
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as Assessment;
}

async function fillScores(page: Page, score: string) {
  for (const skill of skills) await page.getByLabel('Điểm ' + skill, { exact: true }).fill(score);
}

async function publishUI(page: Page) {
  await page.getByRole('button', { name: 'Công bố đánh giá', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Công bố đánh giá', exact: true });
  await dialog.getByRole('button', { name: 'Công bố đánh giá', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Đã công bố đánh giá.' })).toBeVisible();
}

test('teacher edits all four skills and retries a lost publication response with the same key', async ({
  page,
  browser,
}) => {
  await signIn(page, teacher);
  const draft = await createAssessment(page);
  await page.goto('/teacher/danh-gia?ho-so=' + enrollmentId + '&danh-gia=' + draft.id);
  await page.getByRole('button', { name: 'Sửa bản nháp', exact: true }).click();
  await fillScores(page, '72,5');
  await page
    .getByLabel('Nhận xét chung', { exact: true })
    .fill('Trình bày đủ ý; cần ngắt câu rõ hơn.');
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu bản nháp.' })).toBeVisible();
  const keys: string[] = [];
  await page.route('**/api/v1/assessments/*/publications', async (route) => {
    keys.push((await route.request().allHeaders())['idempotency-key'] ?? '');
    if (keys.length > 1) return route.continue();
    expect((await route.fetch()).status()).toBe(200);
    await route.abort('failed');
  });
  await page.getByRole('button', { name: 'Công bố đánh giá', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Công bố đánh giá', exact: true });
  await dialog.getByRole('button', { name: 'Công bố đánh giá', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('button', { name: 'Công bố đánh giá', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[0]).toBe(keys[1]);
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await context.newPage();
    await signIn(learner, student);
    await learner.goto('/student/nang-luc?ho-so=' + enrollmentId);
    await expect(
      learner.getByRole('heading', { name: 'Hồ sơ năng lực', exact: true }),
    ).toBeVisible();
    await expect(learner.locator('.assessment-point')).toHaveText([
      '72,5/100',
      '72,5/100',
      '72,5/100',
      '72,5/100',
    ]);
    await expect(
      learner.getByText('Trình bày đủ ý; cần ngắt câu rõ hơn.', { exact: true }),
    ).toBeVisible();
    await learner.reload();
    await expect(learner.locator('.assessment-point').first()).toHaveText('72,5/100');
    const rows = (await (
      await learner.request.get('/api/v1/assessments?enrollment_id=' + enrollmentId)
    ).json()) as { items: Assessment[] };
    expect(rows.items).toHaveLength(1);
    expect(rows.items[0]?.version).toBe(3);
  } finally {
    await context.close();
  }
});

test('a correction needs a reason and replaces the original only after publication', async ({
  page,
  browser,
}) => {
  await signIn(page, teacher);
  const draft = await createAssessment(page, 50, 'Kết quả ban đầu.');
  expect(
    (
      await write(page, '/assessments/' + draft.id + '/publications', { version: draft.version })
    ).status(),
  ).toBe(200);
  await page.goto('/teacher/danh-gia?ho-so=' + enrollmentId + '&danh-gia=' + draft.id);
  await expect(page.getByRole('button', { name: 'Sửa bản nháp', exact: true })).toHaveCount(0);
  expect(
    (
      await write(
        page,
        '/assessments/' + draft.id,
        { scores: scoreBody(90), comment: 'Không được ghi đè.', version: 2 },
        'PATCH',
      )
    ).status(),
  ).toBe(409);
  await page.getByRole('button', { name: 'Điều chỉnh kết quả', exact: true }).click();
  await fillScores(page, '55');
  await page
    .getByLabel('Nhận xét chung', { exact: true })
    .fill('Đã kiểm tra lại phần nghe số liệu.');
  await page.getByRole('button', { name: 'Lưu bản điều chỉnh', exact: true }).click();
  await expect(page.getByLabel('Lý do điều chỉnh', { exact: true })).toBeFocused();
  await page
    .getByLabel('Lý do điều chỉnh', { exact: true })
    .fill('Sửa điểm sau khi nghe lại bản ghi.');
  let correctionPosts = 0;
  await page.route('**/api/v1/assessments/*/corrections', async (route) => {
    correctionPosts++;
    expect((await route.fetch()).status()).toBe(201);
    await route.abort('failed');
  });
  await page.getByRole('button', { name: 'Lưu bản điều chỉnh', exact: true }).click();
  await page.getByRole('button', { name: 'Mở bản nháp tìm thấy', exact: true }).click();
  expect(correctionPosts).toBe(1);
  await expect(
    page.getByRole('status').filter({ hasText: 'Đã mở bản nháp tìm thấy trên hệ thống.' }),
  ).toBeVisible();
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await context.newPage();
    await signIn(learner, student);
    await learner.goto('/student/nang-luc?ho-so=' + enrollmentId);
    await expect(learner.locator('.assessment-point').first()).toHaveText('50/100');
    await expect(
      learner.getByText('Sửa điểm sau khi nghe lại bản ghi.', { exact: true }),
    ).toHaveCount(0);
    await publishUI(page);
    await learner.reload();
    await expect(learner.locator('.assessment-point').first()).toHaveText('55/100');
    await expect(
      learner.getByText('Sửa điểm sau khi nghe lại bản ghi.', { exact: true }),
    ).toBeVisible();
    const rows = (await (
      await learner.request.get('/api/v1/assessments?enrollment_id=' + enrollmentId)
    ).json()) as { items: Assessment[] };
    expect(rows.items).toHaveLength(2);
    const correction = rows.items.find((item) => item.supersedes_id === draft.id);
    expect(correction?.assessed_at).toBe(draft.assessed_at);
    expect(rows.items.find((item) => item.id === draft.id)?.scores[0]?.score).toBe(50);
    await learner.getByLabel('Lần đánh giá', { exact: true }).selectOption(draft.id);
    await expect(learner.locator('.assessment-point').first()).toHaveText('50/100');
    await expect(learner.getByText('Đã được điều chỉnh', { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('a version conflict preserves local input and requires an explicit choice before saving', async ({
  page,
}) => {
  await signIn(page, teacher);
  const draft = await createAssessment(page);
  await page.goto('/teacher/danh-gia?ho-so=' + enrollmentId + '&danh-gia=' + draft.id);
  await page.getByRole('button', { name: 'Sửa bản nháp', exact: true }).click();
  await page.getByLabel('Nhận xét chung', { exact: true }).fill('Nội dung đang nhập ở phiên này.');
  expect(
    (
      await write(
        page,
        '/assessments/' + draft.id,
        {
          version: draft.version,
          scores: scoreBody(65),
          comment: 'Nội dung đã lưu từ phiên khác.',
        },
        'PATCH',
      )
    ).status(),
  ).toBe(200);
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(page.getByText('Nội dung đã lưu từ phiên khác.', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Nhận xét chung', { exact: true })).toHaveValue(
    'Nội dung đang nhập ở phiên này.',
  );
  await expect(page.getByRole('button', { name: 'Lưu bản nháp', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Dùng nội dung đang nhập', exact: true }).click();
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu bản nháp.' })).toBeVisible();
  const row = (await (
    await page.request.get('/api/v1/assessments/' + draft.id)
  ).json()) as Assessment;
  expect(row.version).toBe(3);
  expect(row.comment).toBe('Nội dung đang nhập ở phiên này.');
});

test('a draft published elsewhere cannot be overwritten by the editor', async ({ page }) => {
  await signIn(page, teacher);
  const draft = await createAssessment(page);
  await page.goto('/teacher/danh-gia?ho-so=' + enrollmentId + '&danh-gia=' + draft.id);
  await page.getByRole('button', { name: 'Sửa bản nháp', exact: true }).click();
  await page.getByLabel('Nhận xét chung', { exact: true }).fill('Nội dung chưa gửi.');
  expect(
    (
      await write(page, '/assessments/' + draft.id + '/publications', { version: draft.version })
    ).status(),
  ).toBe(200);
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(
    page.getByText('Bản này đã được công bố. Về danh sách đánh giá để tạo bản điều chỉnh.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByLabel('Nhận xét chung', { exact: true })).toHaveValue(
    'Nội dung chưa gửi.',
  );
  await expect(page.getByRole('button', { name: 'Lưu bản nháp', exact: true })).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Dùng nội dung đang nhập', exact: true }),
  ).toHaveCount(0);
});

test('score validation and nested server errors stay beside the correct field without erasing input', async ({
  page,
}) => {
  await signIn(page, teacher);
  await page.goto('/teacher/danh-gia?ho-so=' + enrollmentId);
  await page.getByRole('button', { name: 'Thêm đánh giá', exact: true }).click();
  await page.getByLabel('Điểm Nghe', { exact: true }).fill('101');
  await page.getByLabel('Nhận xét chung', { exact: true }).fill('Giữ nhận xét này.');
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(page.getByLabel('Điểm Nghe', { exact: true })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await page.getByLabel('Điểm Nghe', { exact: true }).fill('0');
  await page.route('**/api/v1/assessments', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const body = route.request().postDataJSON() as { scores: { score: number }[] };
    if (!body.scores[0]) throw new Error('Missing submitted score');
    body.scores[0].score = 101;
    await route.continue({ postData: JSON.stringify(body) });
  });
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(
    page.getByText('Nhập điểm từ 0 đến 100, tối đa hai chữ số thập phân.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Nhận xét chung', { exact: true })).toHaveValue('Giữ nhận xét này.');
  await page.unroute('**/api/v1/assessments');
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu bản nháp.' })).toBeVisible();
  await expect(page.locator('.assessment-point').first()).toHaveText('0/100');
});

test('a lost draft response reconciles the saved record without a second POST', async ({
  page,
}) => {
  await signIn(page, teacher);
  await page.goto('/teacher/danh-gia?ho-so=' + enrollmentId);
  await page.getByRole('button', { name: 'Thêm đánh giá', exact: true }).click();
  await fillScores(page, '40');
  let posts = 0;
  await page.route('**/api/v1/assessments', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    posts++;
    expect((await route.fetch()).status()).toBe(201);
    await route.abort('failed');
  });
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Mở bản nháp tìm thấy', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lưu bản nháp', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Mở bản nháp tìm thấy', exact: true }).click();
  await expect(page.locator('.assessment-point').first()).toHaveText('40/100');
  expect(posts).toBe(1);
  const rows = (await (
    await page.request.get('/api/v1/assessments?enrollment_id=' + enrollmentId)
  ).json()) as { items: Assessment[] };
  expect(rows.items).toHaveLength(1);
});

test('an unsent creation keeps input and checks only with GET', async ({ page }) => {
  await signIn(page, teacher);
  await page.goto('/teacher/danh-gia?ho-so=' + enrollmentId);
  await page.getByRole('button', { name: 'Thêm đánh giá', exact: true }).click();
  await page.getByLabel('Điểm Nói', { exact: true }).fill('33.33');
  let posts = 0;
  await page.route('**/api/v1/assessments', async (route) => {
    posts++;
    await route.abort('failed');
  });
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Kiểm tra bản lưu', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Kiểm tra bản lưu', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Lưu bản nháp', exact: true })).toBeDisabled();
  await expect(page.getByLabel('Điểm Nói', { exact: true })).toHaveValue('33.33');
  expect(posts).toBe(1);
});

test('drafts and assessment writes are private to the mentor; unrelated accounts see no results', async ({
  page,
  browser,
}) => {
  await signIn(page, teacher);
  const draft = await createAssessment(page);
  for (const account of [student, outsider, stranger]) {
    const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
    try {
      const other = await context.newPage();
      await signIn(other, account);
      expect((await other.request.get('/api/v1/assessments/' + draft.id)).status()).toBe(404);
      expect(
        (
          await write(other, '/assessments', {
            enrollment_id: enrollmentId,
            rubric_version: 'internal-v1',
            scores: scoreBody(),
            comment: '',
          })
        ).status(),
      ).toBe(404);
      expect(
        (
          await write(
            other,
            '/assessments/' + draft.id,
            { version: draft.version, scores: scoreBody(), comment: '' },
            'PATCH',
          )
        ).status(),
      ).toBe(404);
      expect(
        (
          await write(other, '/assessments/' + draft.id + '/publications', {
            version: draft.version,
          })
        ).status(),
      ).toBe(404);
      await other.goto('/student/nang-luc?ho-so=' + enrollmentId);
      if (account === student)
        await expect(
          other.getByText('Bạn chưa có kết quả đánh giá được công bố.', { exact: true }),
        ).toBeVisible();
      else if (account === stranger)
        await expect(other.getByText('Bạn chưa có hồ sơ học.', { exact: false })).toBeVisible();
      else
        await expect(
          other.getByRole('heading', { name: 'Không mở được trang', exact: true }),
        ).toBeVisible();
    } finally {
      await context.close();
    }
  }
  expect(
    (
      await write(page, '/assessments/' + draft.id + '/publications', { version: draft.version })
    ).status(),
  ).toBe(200);
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const other = await context.newPage();
    await signIn(other, stranger);
    expect((await other.request.get('/api/v1/assessments/' + draft.id)).status()).toBe(404);
    expect(
      (await other.request.get('/api/v1/assessments?enrollment_id=' + enrollmentId)).status(),
    ).toBe(404);
  } finally {
    await context.close();
  }
});

test('assessment reads recover from an error and an expired session leaves the page', async ({
  page,
}) => {
  await signIn(page, teacher);
  await page.route('**/api/v1/assessments?*', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/problem+json',
      body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }),
    }),
  );
  await page.goto('/teacher/danh-gia?ho-so=' + enrollmentId);
  await expect(page.getByRole('alert')).toBeVisible();
  await page.unroute('**/api/v1/assessments?*');
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(page.getByText('Chưa có đánh giá cho hồ sơ này.', { exact: false })).toBeVisible();
  await page.context().clearCookies();
  await page.reload();
  await expect(page).toHaveURL(/\/dang-nhap$/);
});

test('correcting an earlier measurement does not change which result is shown as latest', async ({
  page,
  browser,
}) => {
  await signIn(page, teacher);
  const earlier = await createAssessment(page, 30, 'Lần đánh giá trước.');
  expect(
    (
      await write(page, '/assessments/' + earlier.id + '/publications', {
        version: earlier.version,
      })
    ).status(),
  ).toBe(200);
  const later = await createAssessment(page, 70, 'Lần đánh giá mới nhất.');
  expect(
    (
      await write(page, '/assessments/' + later.id + '/publications', { version: later.version })
    ).status(),
  ).toBe(200);
  const response = await write(page, '/assessments/' + earlier.id + '/corrections', {
    reason: 'Sửa điểm lần đầu.',
    scores: scoreBody(35),
    comment: 'Đã sửa lần đánh giá trước.',
  });
  expect(response.status()).toBe(201);
  const correction = (await response.json()) as Assessment;
  expect(
    (
      await write(page, '/assessments/' + correction.id + '/publications', {
        version: correction.version,
      })
    ).status(),
  ).toBe(200);
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await context.newPage();
    await signIn(learner, student);
    await learner.goto('/student/nang-luc?ho-so=' + enrollmentId);
    await expect(learner.getByLabel('Lần đánh giá', { exact: true })).toHaveValue(later.id);
    await expect(learner.locator('.assessment-point').first()).toHaveText('70/100');
    await learner.getByLabel('Lần đánh giá', { exact: true }).selectOption(correction.id);
    await expect(learner.locator('.assessment-point').first()).toHaveText('35/100');
    await learner.reload();
    await expect(learner.locator('.assessment-point').first()).toHaveText('35/100');
  } finally {
    await context.close();
  }
});

test('teacher editor and student results reflow at five widths with keyboard and reduced motion', async ({
  page,
  browser,
}) => {
  await signIn(page, teacher);
  const draft = await createAssessment(
    page,
    61.25,
    'Đã diễn đạt rõ mục tiêu; cần luyện thêm câu hỏi nối tiếp.',
  );
  expect(
    (
      await write(page, '/assessments/' + draft.id + '/publications', { version: draft.version })
    ).status(),
  ).toBe(200);
  const context = await browser.newContext({
    baseURL: required('APP_ORIGIN'),
    reducedMotion: 'reduce',
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const output = resolve(import.meta.dirname, '../../../docs/design/phase2-qa');
  await mkdir(output, { recursive: true });
  try {
    const learner = await context.newPage();
    await signIn(learner, student);
    for (const width of [1440, 1024, 768, 390, 320]) {
      const height = width <= 390 ? 844 : 1024;
      for (const target of [page, learner]) await target.setViewportSize({ width, height });
      await page.goto('/teacher/danh-gia?ho-so=' + enrollmentId);
      await page.getByRole('button', { name: 'Thêm đánh giá', exact: true }).click();
      await expect(page.getByLabel('Điểm Nghe', { exact: true })).toBeFocused();
      await learner.goto('/student/nang-luc?ho-so=' + enrollmentId);
      await expect(learner.locator('.assessment-point').first()).toHaveText('61,25/100');
      for (const target of [page, learner]) {
        expect(
          await target.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        ).toBe(true);
        const links = target
          .getByRole('navigation', { name: 'Điều hướng chính', exact: true })
          .getByRole('link');
        for (const link of await links.all()) {
          const bounds = await link.boundingBox();
          if (!bounds) throw new Error('Missing navigation bounds');
          expect(bounds.x).toBeGreaterThanOrEqual(0);
          expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1);
          expect(bounds.height).toBeGreaterThanOrEqual(44);
        }
        const current = target
          .getByRole('navigation', { name: 'Điều hướng chính', exact: true })
          .locator('[aria-current="page"]');
        await expect(current).toHaveText(target === learner ? 'Năng lực' : 'Đánh giá');
      }
      await page.screenshot({
        path: resolve(output, `teacher-editor-${width}.png`),
        fullPage: true,
      });
      await learner.screenshot({
        path: resolve(output, `student-profile-${width}.png`),
        fullPage: true,
      });
    }
    await page.getByLabel('Điểm Nghe', { exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Nhận xét Nghe', { exact: true })).toBeFocused();
    const button = page.getByRole('button', { name: 'Lưu bản nháp', exact: true });
    expect(await button.evaluate((element) => getComputedStyle(element).transitionDuration)).toBe(
      '0s',
    );
    for (const label of skills
      .flatMap((skill) => ['Điểm ' + skill, 'Nhận xét ' + skill])
      .concat('Nhận xét chung')) {
      const field = page.getByLabel(label, { exact: true });
      await field.focus();
      const bounds = await field.boundingBox();
      const dock = await page
        .getByRole('navigation', { name: 'Điều hướng chính', exact: true })
        .boundingBox();
      const header = await page.locator('.shell-header').boundingBox();
      if (!bounds || !dock || !header) throw new Error('Missing focus geometry');
      expect(bounds.y, label).toBeGreaterThanOrEqual(header.y + header.height);
      expect(bounds.y + bounds.height, label).toBeLessThanOrEqual(dock.y);
    }
    await learner.context().clearCookies();
    await learner.reload();
    await expect(learner).toHaveURL(/\/dang-nhap$/);
    await page.getByRole('button', { name: 'Về danh sách đánh giá', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Thêm đánh giá', exact: true })).toBeFocused();
  } finally {
    await context.close();
  }
});
