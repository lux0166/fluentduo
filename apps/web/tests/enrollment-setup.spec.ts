import { randomUUID } from 'node:crypto';
import { hash } from 'argon2';
import { Client } from 'pg';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

test.describe.configure({ mode: 'serial' });
const suffix = randomUUID().slice(0, 8);
let adminEmail = '';
const courseCode = `COURSE-${suffix}`;
const courseTitle = `Tiếng Anh trong công việc ${suffix}`;
let courseId = '';
let teacherId = '',
  otherTeacherId = '';
const studentEmail = `setup-student-${suffix}@example.invalid`;
const studentName = `Nguyễn Hà ${suffix}`;
let studentId = '',
  enrollmentId = '';

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error('Missing local test environment variable ' + name);
  return value;
}

test.beforeAll(async () => {
  const url = new URL(process.env.MIGRATOR_DATABASE_URL ?? '');
  if (
    process.env.ALLOW_HANDOVER_JOURNEY !== 'true' ||
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    !/^\/fluentduo_[a-z0-9_]+_demo$/.test(url.pathname)
  )
    throw new Error('A fresh dedicated local demo is required.');
  const password = process.env.DEMO_PASSWORD;
  if (!password) throw new Error('Demo credentials are required.');
  const manifest = JSON.parse(
    await readFile(
      resolve(import.meta.dirname, '../../../.data/demo', url.pathname.slice(1) + '.json'),
      'utf8',
    ),
  ) as { accounts: { teacher: { id: string }; other_teacher: { id: string } } };
  teacherId = manifest.accounts.teacher.id;
  otherTeacherId = manifest.accounts.other_teacher.id;
});

test.beforeEach(async () => {
  adminEmail = `setup-admin-${randomUUID()}@example.invalid`;
  const password = required('DEMO_PASSWORD');
  const client = new Client({ connectionString: required('MIGRATOR_DATABASE_URL') });
  await client.connect();
  try {
    const id = randomUUID();
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO users(id,email,password_hash,display_name,must_change_password) VALUES($1,$2,$3,'Quản trị kiểm thử',FALSE)`,
      [id, adminEmail, await hash(password)],
    );
    await client.query("INSERT INTO user_roles(user_id,role) VALUES($1,'admin')", [id]);
    await client.query('COMMIT');
  } finally {
    await client.end();
  }
});

async function writeApi(page: Page, path: string, data: object, method: 'POST' | 'PATCH' = 'POST') {
  const token = (await (await page.request.get('/api/v1/auth/csrf')).json()) as {
    csrf_token: string;
  };
  return page.request.fetch('/api/v1' + path, {
    method,
    data,
    headers: {
      Origin: process.env.APP_ORIGIN ?? '',
      'X-CSRF-Token': token.csrf_token,
      'Idempotency-Key': randomUUID(),
    },
  });
}

async function signIn(page: Page, email = adminEmail, password = process.env.DEMO_PASSWORD ?? '') {
  await page.goto('/dang-nhap');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/(admin|student|teacher|doi-mat-khau)(?:\?|\/|$)/);
}

test('admin creates a course through the UI and sees it after reload', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Khóa học', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Khóa học', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Thêm khóa học', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Thêm khóa học', exact: true });
  await form.getByLabel('Mã khóa học', { exact: true }).fill(courseCode);
  await form.getByLabel('Tên khóa học', { exact: true }).fill(courseTitle);
  await form.getByLabel('Số buổi', { exact: true }).fill('6');
  await form.getByLabel('Học phí (VND)', { exact: true }).fill('1800000');
  const response = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/courses') && response.request().method() === 'POST',
  );
  await form.getByRole('button', { name: 'Tạo khóa học', exact: true }).click();
  const saved = await response;
  expect(saved.status()).toBe(201);
  courseId = ((await saved.json()) as { id: string }).id;
  await expect(form).not.toBeVisible();
  await page.reload();
  const course = page.getByRole('article', { name: 'Khóa học ' + courseTitle, exact: true });
  await expect(course).toContainText(courseCode);
  await expect(course).toContainText('6 buổi');
  expect(courseId).toBeTruthy();
});

test('course validation preserves input and handles duplicate codes and server field errors', async ({
  page,
}) => {
  await signIn(page);
  await page.goto('/admin/khoa-hoc');
  await page.getByRole('button', { name: 'Thêm khóa học', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Thêm khóa học', exact: true });
  await form.getByRole('button', { name: 'Tạo khóa học', exact: true }).click();
  await expect(form.getByLabel('Mã khóa học', { exact: true })).toBeFocused();
  await expect(
    form.getByText('Nhập mã khóa học từ 1 đến 40 ký tự.', { exact: true }),
  ).toBeVisible();
  await form.getByLabel('Mã khóa học', { exact: true }).fill(courseCode);
  await form.getByLabel('Tên khóa học', { exact: true }).fill('Khóa học giữ lại khi gặp lỗi');
  await form.getByLabel('Số buổi', { exact: true }).fill('6');
  await form.getByLabel('Học phí (VND)', { exact: true }).fill('1800000');
  await form.getByRole('button', { name: 'Tạo khóa học', exact: true }).click();
  await expect(form.getByText('Mã khóa học này đã được dùng.', { exact: false })).toBeVisible();
  await expect(form.getByLabel('Tên khóa học', { exact: true })).toHaveValue(
    'Khóa học giữ lại khi gặp lỗi',
  );
  await form.getByLabel('Mã khóa học', { exact: true }).fill('SERVER-' + suffix);
  await page.route('**/api/v1/courses', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await route.continue({
      postData: JSON.stringify({ ...route.request().postDataJSON(), price_vnd: -1 }),
    });
  });
  await form.getByRole('button', { name: 'Tạo khóa học', exact: true }).click();
  await expect(form.getByLabel('Học phí (VND)', { exact: true })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await expect(
    form.getByText('Nhập học phí từ 0 đồng, không nhập phần thập phân.', { exact: true }),
  ).toBeVisible();
  await expect(form.getByLabel('Học phí (VND)', { exact: true })).toHaveValue('1800000');
});

test('approved student gets one enrollment despite a lost response, then teacher and student see payment updates', async ({
  page,
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Local browser baseURL is required.');
  const context = await browser.newContext({ baseURL });
  const student = await context.newPage();
  const teacherContext = await browser.newContext({ baseURL });
  const teacher = await teacherContext.newPage();
  try {
    await student.goto('/dang-ky');
    await student.getByLabel('Họ và tên *', { exact: true }).fill(studentName);
    await student.getByLabel('Email liên hệ *', { exact: true }).fill(studentEmail);
    await student
      .getByLabel('Bạn muốn cải thiện điều gì? *', { exact: true })
      .fill('Trình bày công việc bằng tiếng Anh.');
    await student
      .getByLabel('Thời gian có thể học *', { exact: true })
      .fill('Tối thứ Hai và thứ Năm.');
    await student.getByRole('checkbox').check();
    await student.getByRole('button', { name: 'Gửi đăng ký', exact: true }).click();
    await expect(
      student.getByRole('heading', { name: 'Đã nhận đăng ký của bạn', exact: true }),
    ).toBeVisible();
    await signIn(page);
    await page.goto('/admin/dang-ky');
    const card = page.getByRole('article', { name: 'Hồ sơ ' + studentName, exact: true });
    await card.getByRole('button', { name: 'Xem xét hồ sơ' }).click();
    const review = page.getByRole('dialog');
    await review.getByLabel('Kết quả xét duyệt').selectOption('accepted');
    await review.getByLabel('Ghi chú xét duyệt').fill('Đã trao đổi mục tiêu và giờ học.');
    await review.getByLabel('Mật khẩu tạm', { exact: true }).fill(required('DEMO_PASSWORD'));
    await review.getByRole('button', { name: 'Xác nhận và cấp tài khoản' }).click();
    await expect(review).not.toBeVisible();
    await page.getByRole('link', { name: 'Tạo hồ sơ học', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Tạo hồ sơ học', exact: true })).toBeVisible();
    await expect(page.getByLabel('Học viên', { exact: true })).toContainText(studentEmail);
    studentId = await page.getByLabel('Học viên', { exact: true }).inputValue();
    expect(studentId).toBeTruthy();
    await page.getByLabel('Khóa học', { exact: true }).selectOption(courseId);
    await page.getByLabel('Giáo viên phụ trách', { exact: true }).selectOption(teacherId);
    let posts = 0;
    await page.route('**/api/v1/enrollments', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      posts++;
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      enrollmentId = ((await response.json()) as { id: string }).id;
      await route.abort('failed');
    });
    await page.getByRole('button', { name: 'Tạo hồ sơ học', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Đã tìm thấy hồ sơ cùng thông tin', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tạo hồ sơ học', exact: true })).toBeDisabled();
    expect(posts).toBe(1);
    await page.getByRole('link', { name: 'Mở hồ sơ học', exact: true }).click();
    await expect(page).toHaveURL(new RegExp('ho-so=' + enrollmentId));
    await page.reload();
    await expect(page.getByRole('heading', { name: studentName, exact: true })).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Số buổi học' }).locator('.balance-main dd'),
    ).toHaveText('0');
    const list = (await (
      await page.request.get('/api/v1/enrollments?student_id=' + studentId)
    ).json()) as {
      items: {
        id: string;
        course_title_snapshot: string;
        package_units_snapshot: number;
        agreed_price_vnd: number;
      }[];
    };
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({
      id: enrollmentId,
      course_title_snapshot: courseTitle,
      package_units_snapshot: 6,
      agreed_price_vnd: 1800000,
    });
    await signIn(student, studentEmail);
    await expect(student.getByRole('heading', { name: 'Đổi mật khẩu', exact: true })).toBeVisible();
    await student.getByLabel('Mật khẩu hiện tại', { exact: true }).fill(required('DEMO_PASSWORD'));
    await student
      .getByLabel('Mật khẩu mới', { exact: true })
      .fill(required('DEMO_PASSWORD') + 'A1');
    await student.getByRole('button', { name: 'Lưu mật khẩu', exact: true }).click();
    await expect(student.getByRole('heading', { name: 'Hôm nay', exact: true })).toBeVisible();
    await expect(
      student.getByRole('region', { name: 'Số buổi học' }).locator('.balance-main dd'),
    ).toHaveText('0');
    await signIn(teacher, 'lan@example.invalid');
    await teacher.goto('/teacher/hoc-vien?ho-so=' + enrollmentId);
    await expect(
      teacher.getByText(studentName + ' · ' + courseTitle, { exact: true }),
    ).toBeVisible();
    const teacherRows = (await (await teacher.request.get('/api/v1/enrollments')).json()) as {
      items: Record<string, unknown>[];
    };
    const assigned = teacherRows.items.find((row) => row.id === enrollmentId);
    expect(assigned).toBeTruthy();
    expect(assigned).not.toHaveProperty('agreed_price_vnd');
    await page.goto('/admin/thanh-toan?ho-so=' + enrollmentId);
    await page.getByRole('button', { name: 'Ghi nhận thanh toán', exact: true }).click();
    const payment = page.getByRole('dialog', { name: 'Ghi nhận thanh toán', exact: true });
    await payment.getByLabel('Số tiền (VND)', { exact: true }).fill('1800000');
    await payment.getByLabel('Số buổi', { exact: true }).fill('6');
    await payment.getByLabel('Mã tham chiếu', { exact: true }).fill('SETUP-' + suffix);
    await payment.getByRole('button', { name: 'Ghi nhận thanh toán', exact: true }).click();
    await expect(payment).not.toBeVisible();
    await page.getByRole('button', { name: 'Xác nhận thanh toán', exact: true }).click();
    const confirmation = page.getByRole('dialog', { name: 'Xác nhận thanh toán', exact: true });
    await confirmation
      .getByLabel('Lý do xác nhận', { exact: true })
      .fill('Đã kiểm tra giao dịch chuyển khoản.');
    await confirmation.getByRole('button', { name: 'Xác nhận thanh toán', exact: true }).click();
    await expect(confirmation).not.toBeVisible();
    await student.reload();
    await expect(
      student.getByRole('region', { name: 'Số buổi học' }).locator('.balance-main dd'),
    ).toHaveText('6');
    await student.reload();
    await expect(
      student.getByRole('region', { name: 'Số buổi học' }).locator('.balance-main dd'),
    ).toHaveText('6');
  } finally {
    await context.close();
    await teacherContext.close();
  }
});

test('unknown enrollment result never resubmits and preserves selections while checking again', async ({
  page,
}) => {
  await signIn(page);
  await page.goto('/admin/ho-so-moi?hoc-vien=' + studentId);
  const back = page.getByRole('link', { name: 'Về hồ sơ học', exact: true });
  await expect(back).toHaveAttribute('href', '/admin/ho-so');
  await back.click();
  await expect(page.getByRole('heading', { name: 'Hồ sơ học', exact: true })).toBeVisible();
  await page.goto('/admin/ho-so-moi?hoc-vien=' + studentId);
  await page.getByLabel('Khóa học', { exact: true }).selectOption(courseId);
  await page.getByLabel('Giáo viên phụ trách', { exact: true }).selectOption(teacherId);
  let posts = 0;
  await page.route('**/api/v1/enrollments', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    posts++;
    await route.abort('failed');
  });
  await page.getByRole('button', { name: 'Tạo hồ sơ học', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Chưa xác nhận được kết quả tạo hồ sơ', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tạo hồ sơ học', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Kiểm tra lại kết quả', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Kiểm tra lại kết quả', exact: true }),
  ).toBeEnabled();
  await expect(page.getByLabel('Học viên', { exact: true })).toHaveValue(studentId);
  await expect(page.getByLabel('Khóa học', { exact: true })).toHaveValue(courseId);
  expect(posts).toBe(1);
  // A second session may create more than one matching file while the result is unknown.
  await page.route('**/api/v1/enrollments?*', (route) =>
    route.fulfill({
      json: {
        items: [randomUUID(), randomUUID()].map((id) => ({
          id,
          course_id: courseId,
          mentor_id: teacherId,
        })),
        next_cursor: null,
      },
    }),
  );
  await page.getByRole('button', { name: 'Kiểm tra lại kết quả', exact: true }).click();
  const list = page.getByRole('link', { name: 'Mở danh sách hồ sơ học', exact: true });
  await expect(list).toHaveAttribute('href', '/admin/ho-so');
  await page.unroute('**/api/v1/enrollments?*');
  await list.click();
  await expect(page.getByRole('heading', { name: 'Hồ sơ học', exact: true })).toBeVisible();
  expect(posts).toBe(1);
});

test('acknowledged creation opens the saved enrollment and keeps credits at zero', async ({
  page,
}) => {
  await signIn(page);
  const created = await writeApi(page, '/courses', {
    code: 'NORMAL-' + suffix,
    title: 'Luyện nói trong cuộc họp',
    package_units: 4,
    price_vnd: 1200000,
  });
  expect(created.status()).toBe(201);
  const course = (await created.json()) as { id: string };
  await page.goto('/admin/ho-so-moi?hoc-vien=' + studentId);
  await page.getByRole('button', { name: 'Tạo hồ sơ học', exact: true }).click();
  await expect(page.getByLabel('Khóa học', { exact: true })).toBeFocused();
  await page.getByLabel('Khóa học', { exact: true }).selectOption(course.id);
  await page.getByLabel('Giáo viên phụ trách', { exact: true }).selectOption(teacherId);
  await page.getByRole('button', { name: 'Tạo hồ sơ học', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\?ho-so=/);
  await expect(page.getByRole('status').filter({ hasText: 'Đã tạo hồ sơ học.' })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Số buổi học' }).locator('.balance-main dd'),
  ).toHaveText('0');
  await page.reload();
  await expect(
    page.getByRole('definition').filter({ hasText: 'Luyện nói trong cuộc họp' }),
  ).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Số buổi học' }).locator('.balance-main dd'),
  ).toHaveText('0');
});

test('course paging uses server cursors and filters without inventing a total', async ({
  page,
}) => {
  await signIn(page);
  for (let index = 0; index < 21; index++)
    expect(
      (
        await writeApi(page, '/courses', {
          code: `PAGE-${suffix}-${index}`,
          title: `Khóa học phân trang ${index}`,
          package_units: 4,
          price_vnd: 1200000,
        })
      ).status(),
    ).toBe(201);
  await page.goto('/admin/khoa-hoc');
  await expect(page.getByRole('article')).toHaveCount(20);
  await page.getByRole('button', { name: 'Trang sau', exact: true }).click();
  await expect(page.getByText('Trang 2', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Trang trước', exact: true })).toBeEnabled();
  await page.getByLabel('Trạng thái khóa học', { exact: true }).selectOption('inactive');
  await expect(page.getByText('Chưa có khóa học ngừng áp dụng.', { exact: true })).toBeVisible();
  await expect(page.getByText('Trang 1', { exact: true })).toBeVisible();
});

test('teacher becoming inactive refreshes choices, marks the field and preserves valid selections', async ({
  page,
}) => {
  await signIn(page);
  await page.goto('/admin/ho-so-moi?hoc-vien=' + studentId);
  await page.getByLabel('Khóa học', { exact: true }).selectOption(courseId);
  await page.getByLabel('Giáo viên phụ trách', { exact: true }).selectOption(otherTeacherId);
  const blocked = await writeApi(
    page,
    '/users/' + otherTeacherId,
    { version: 1, status: 'blocked' },
    'PATCH',
  );
  expect(blocked.status()).toBe(200);
  const version = ((await blocked.json()) as { version: number }).version;
  try {
    await page.getByRole('button', { name: 'Tạo hồ sơ học', exact: true }).click();
    await expect(
      page.getByText('Giáo viên đã chọn không còn hoạt động', { exact: true }),
    ).toHaveCount(1);
    await expect(page.getByLabel('Giáo viên phụ trách', { exact: true })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(page.getByLabel('Học viên', { exact: true })).toHaveValue(studentId);
    await expect(page.getByLabel('Khóa học', { exact: true })).toHaveValue(courseId);
  } finally {
    expect(
      (
        await writeApi(page, '/users/' + otherTeacherId, { version, status: 'active' }, 'PATCH')
      ).status(),
    ).toBe(200);
  }
});

test('course read errors expose retry and recover against the API', async ({ page }) => {
  await signIn(page);
  await page.route('**/api/v1/courses?*', async (route) => {
    await route.fulfill({
      status: 503,
      contentType: 'application/problem+json',
      body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }),
    });
  });
  await page.goto('/admin/khoa-hoc');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.unroute('**/api/v1/courses?*');
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(page.getByRole('article').first()).toBeVisible();
});

test('new setup screens reflow, keep focus and respect reduced motion', async ({ page }) => {
  await signIn(page);
  await mkdir(resolve(import.meta.dirname, '../../../docs/design/phase1-qa'), { recursive: true });
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width <= 390 ? 844 : 1024 });
    for (const route of ['/admin/khoa-hoc', '/admin/ho-so-moi']) {
      await page.goto(route);
      await expect(
        page.getByRole('heading', {
          name: route.includes('khoa-hoc') ? 'Khóa học' : 'Tạo hồ sơ học',
          exact: true,
        }),
      ).toBeVisible();
      if (route.includes('khoa-hoc')) await expect(page.getByRole('article').first()).toBeVisible();
      else await expect(page.getByLabel('Học viên', { exact: true })).toBeVisible();
      await expect(
        page.getByRole('navigation', { name: 'Điều hướng chính' }).getByRole('link', {
          name: route.includes('khoa-hoc') ? 'Khóa học' : 'Hồ sơ học',
          exact: true,
        }),
      ).toHaveAttribute('aria-current', 'page');
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
      const links = await page
        .getByRole('navigation', { name: 'Điều hướng chính' })
        .getByRole('link')
        .all();
      for (const link of links) {
        const box = await link.boundingBox();
        if (!box) throw new Error('Navigation link has no rendered bounds.');
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
      await page.screenshot({
        path: resolve(
          import.meta.dirname,
          '../../../docs/design/phase1-qa',
          `${route.includes('khoa-hoc') ? 'courses' : 'enrollment'}-${width}.png`,
        ),
        fullPage: !route.includes('khoa-hoc'),
      });
    }
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/admin/khoa-hoc');
  await page.getByRole('button', { name: 'Thêm khóa học', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Mã khóa học', { exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Thêm khóa học', exact: true })).toBeFocused();
});

test('non-admins cannot create courses or enrollments and expired sessions leave setup', async ({
  page,
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Local browser baseURL is required.');
  const context = await browser.newContext({ baseURL });
  const outsider = await context.newPage();
  try {
    await signIn(outsider, 'hoa@example.invalid');
    await outsider.goto('/admin/ho-so-moi');
    await expect(
      outsider.getByRole('heading', { name: 'Không mở được trang', exact: true }),
    ).toBeVisible();
    expect(
      (
        await writeApi(outsider, '/courses', {
          code: 'DENY-' + suffix,
          title: 'Không được tạo',
          package_units: 1,
          price_vnd: 1,
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await writeApi(outsider, '/enrollments', {
          student_id: studentId,
          mentor_id: teacherId,
          course_id: courseId,
        })
      ).status(),
    ).toBe(403);
    const rows = (await (
      await outsider.request.get('/api/v1/enrollments?student_id=' + studentId)
    ).json()) as { items: unknown[] };
    expect(rows.items).toEqual([]);
    await signIn(page);
    await page.goto('/admin/ho-so-moi');
    await expect(page.getByLabel('Học viên', { exact: true })).toBeVisible();
    await page.context().clearCookies();
    await page.getByRole('link', { name: 'Khóa học', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Đăng nhập', exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});
