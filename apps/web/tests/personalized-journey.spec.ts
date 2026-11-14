import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Enrollment, Lesson, Output, Plan } from '../src/api';
import type { Assessment } from '../src/assessment-data';
import { dateKey, fullDay, midnight, shiftDay, timeLabel, weekStart } from '../src/dates';
import { required } from './learning-fixture';

test.use({ actionTimeout: 15_000 });

async function secret(page: Page, label: string, value: string) {
  await page
    .getByLabel(label, { exact: true })
    .fill(value)
    .catch(() => {
      throw new Error('Unable to fill credential input');
    });
}
async function login(page: Page, email: string, password: string) {
  await page.goto('/dang-nhap');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await secret(page, 'Mật khẩu', password);
  const pending = page.waitForResponse(
    (res) => res.url().endsWith('/auth/sessions') && res.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  expect((await pending).status()).toBe(201);
}
async function changePassword(page: Page, before: string, after: string) {
  await expect(page.getByRole('heading', { name: 'Đổi mật khẩu', exact: true })).toBeVisible();
  await secret(page, 'Mật khẩu hiện tại', before);
  await secret(page, 'Mật khẩu mới', after);
  const response = page.waitForResponse((res) => res.url().endsWith('/auth/password-changes'));
  await page.getByRole('button', { name: 'Lưu mật khẩu', exact: true }).click();
  expect((await response).status()).toBe(204);
}
async function get<T>(page: Page, path: string): Promise<T> {
  const response = await page.request.get('/api/v1' + path);
  expect(response.status()).toBe(200);
  return (await response.json()) as T;
}
async function save<T>(
  page: Page,
  path: string,
  action: () => Promise<unknown>,
  status = 201,
): Promise<T> {
  const response = page.waitForResponse(
    (res) =>
      res.url().endsWith('/api/v1' + path) && !['GET', 'HEAD'].includes(res.request().method()),
  );
  await action();
  const result = await response;
  expect(result.status()).toBe(status);
  return (await result.json()) as T;
}
async function clock(time: number) {
  const path = resolve(required('FLUENTDUO_QA_CLOCK'));
  if (
    dirname(path) !== resolve(import.meta.dirname, '../../../.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(path))
  )
    throw new Error('Dedicated browser QA clock required');
  await writeFile(path, new Date(time).toISOString());
}
async function loseFirstResponse(page: Page, path: string, status: number) {
  const keys: string[] = [],
    bodies: unknown[] = [];
  const pattern = '**/api/v1' + path;
  await page.route(pattern, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    keys.push(route.request().headers()['idempotency-key'] ?? '');
    bodies.push(route.request().postDataJSON());
    if (keys.length === 1) {
      expect((await route.fetch()).status()).toBe(status);
      return route.abort('failed');
    }
    return route.continue();
  });
  return async () => {
    expect(keys.length).toBe(2);
    expect(Boolean(keys[0])).toBe(true);
    expect(keys[1]).toBe(keys[0]);
    expect(bodies[1]).toEqual(bodies[0]);
    await page.unroute(pattern);
  };
}
async function publishAssessment(page: Page, enrollmentId: string, score: string, comment: string) {
  await page.goto('/teacher/danh-gia?ho-so=' + enrollmentId);
  await page.getByRole('button', { name: 'Thêm đánh giá', exact: true }).click();
  for (const skill of ['Nghe', 'Nói', 'Đọc', 'Viết']) {
    await page.getByLabel('Điểm ' + skill, { exact: true }).fill(score);
    await page
      .getByLabel('Nhận xét ' + skill, { exact: true })
      .fill('Đã đánh giá qua trao đổi và bài làm.');
  }
  await page.getByLabel('Nhận xét chung', { exact: true }).fill(comment);
  const row = await save<Assessment>(page, '/assessments', () =>
    page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click(),
  );
  await page.getByRole('button', { name: 'Công bố đánh giá', exact: true }).click();
  await save(
    page,
    '/assessments/' + row.id + '/publications',
    () =>
      page
        .getByRole('dialog')
        .getByRole('button', { name: 'Công bố đánh giá', exact: true })
        .click(),
    200,
  );
  await expect(page.getByRole('status').filter({ hasText: 'Đã công bố đánh giá.' })).toBeVisible();
  return row;
}

test('one newly registered learner completes the personalized learning workflow across three independent sessions', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(240_000);
  const database = new URL(required('DATABASE_URL')),
    origin = new URL(baseURL ?? '');
  if (
    process.env.ALLOW_HANDOVER_JOURNEY !== 'true' ||
    !/^\/fluentduo_[a-z0-9_]+_demo$/.test(database.pathname) ||
    !['localhost', '127.0.0.1'].includes(database.hostname) ||
    origin.protocol !== 'https:' ||
    !['localhost', '127.0.0.1'].includes(origin.hostname)
  )
    throw new Error('A fresh explicitly enabled loopback demo is required');
  const manifest = JSON.parse(
    await readFile(
      resolve(import.meta.dirname, '../../../.data/demo', database.pathname.slice(1) + '.json'),
      'utf8',
    ),
  ) as { database: string; accounts: { teacher: { id: string; email: string } } };
  expect(manifest.database).toBe(database.pathname.slice(1));
  const now = Date.now(),
    hour = 3600000,
    starts = Math.ceil(now / hour) * hour + 3 * hour,
    ends = starts + hour;
  await clock(now);
  const contexts = await Promise.all(
    Array.from({ length: 3 }, () => browser.newContext({ baseURL: origin.origin })),
  );
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const [admin, teacher, student] = pages;
  if (!admin || !teacher || !student) throw new Error('Three browser sessions required');
  const errors: string[] = [];
  pages.forEach((page) => page.on('pageerror', (error) => errors.push(error.message)));
  const suffix = crypto.randomUUID().slice(0, 8),
    email = 'personalized-' + suffix + '@example.invalid',
    name = 'Trần An ' + suffix;
  const password = required('DEMO_PASSWORD'),
    learnerPassword = crypto.randomUUID();
  try {
    await student.goto('/dang-ky');
    await student.getByLabel('Họ và tên *', { exact: true }).fill(name);
    await student.getByLabel('Email liên hệ *', { exact: true }).fill(email);
    await student
      .getByLabel('Bạn muốn cải thiện điều gì? *', { exact: true })
      .fill('Trình bày ý kiến và giải thích công việc bằng tiếng Anh.');
    await student
      .getByLabel('Thời gian có thể học *', { exact: true })
      .fill('Buổi tối, theo giờ Việt Nam.');
    await student.getByRole('checkbox').check();
    await save(student, '/admissions', () =>
      student.getByRole('button', { name: 'Gửi đăng ký', exact: true }).click(),
    );
    await expect(
      student.getByRole('heading', { name: 'Đã nhận đăng ký của bạn', exact: true }),
    ).toBeVisible();

    await login(admin, required('BOOTSTRAP_ADMIN_EMAIL'), required('BOOTSTRAP_ADMIN_PASSWORD'));
    await changePassword(admin, required('BOOTSTRAP_ADMIN_PASSWORD'), password);
    await admin.goto('/admin/dang-ky');
    await admin
      .getByRole('article', { name: 'Hồ sơ ' + name, exact: true })
      .getByRole('button', { name: 'Xem xét hồ sơ', exact: true })
      .click();
    let dialog = admin.getByRole('dialog');
    await dialog.getByLabel('Kết quả xét duyệt', { exact: true }).selectOption('accepted');
    await dialog
      .getByLabel('Ghi chú xét duyệt', { exact: true })
      .fill('Đã trao đổi mục tiêu và thời gian học.');
    await secret(admin, 'Mật khẩu tạm', password);
    await dialog.getByRole('button', { name: 'Xác nhận và cấp tài khoản', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await login(student, email, password);
    await changePassword(student, password, learnerPassword);
    await expect(
      student.getByText(
        'Bạn chưa có hồ sơ học. Liên hệ quản trị để xác nhận gói học và giáo viên phụ trách.',
        { exact: true },
      ),
    ).toBeVisible();

    const courseTitle = 'Tiếng Anh công việc ' + suffix;
    await admin.goto('/admin/khoa-hoc');
    await admin.getByRole('button', { name: 'Thêm khóa học', exact: true }).click();
    dialog = admin.getByRole('dialog');
    await dialog.getByLabel('Mã khóa học', { exact: true }).fill('JOURNEY-' + suffix);
    await dialog.getByLabel('Tên khóa học', { exact: true }).fill(courseTitle);
    await dialog.getByLabel('Số buổi', { exact: true }).fill('6');
    await dialog.getByLabel('Học phí (VND)', { exact: true }).fill('1800000');
    const course = await save<Output<'/api/v1/courses', 'post', 201>>(admin, '/courses', () =>
      dialog.getByRole('button', { name: 'Tạo khóa học', exact: true }).click(),
    );
    await admin.goto('/admin/ho-so-moi');
    const studentChoice = admin.getByLabel('Học viên', { exact: true });
    await expect(studentChoice).toContainText(email);
    const userRows = await get<Output<'/api/v1/users'>>(admin, '/users?role=student&limit=100');
    const person = userRows.items.find((row) => row.email === email);
    if (!person) throw new Error('Newly approved student missing');
    await studentChoice.selectOption(person.id);
    await admin.getByLabel('Khóa học', { exact: true }).selectOption(course.id);
    await admin
      .getByLabel('Giáo viên phụ trách', { exact: true })
      .selectOption(manifest.accounts.teacher.id);
    const enrollment = await save<Enrollment>(admin, '/enrollments', () =>
      admin.getByRole('button', { name: 'Tạo hồ sơ học', exact: true }).click(),
    );
    await student.goto('/student?ho-so=' + enrollment.id);
    await expect(
      student.getByRole('region', { name: 'Số buổi học' }).locator('.balance-main dd'),
    ).toHaveText('0');
    expect(
      await get<Output<'/api/v1/enrollments/{id}/learning-plans'>>(
        student,
        '/enrollments/' + enrollment.id + '/learning-plans',
      ),
    ).toEqual({ items: [], next_cursor: null });

    await admin.goto('/admin/thanh-toan?ho-so=' + enrollment.id);
    await admin.getByRole('button', { name: 'Ghi nhận thanh toán', exact: true }).click();
    dialog = admin.getByRole('dialog');
    await dialog.getByLabel('Số tiền (VND)', { exact: true }).fill('1800000');
    await dialog.getByLabel('Số buổi', { exact: true }).fill('6');
    const reference = 'PERSONAL-' + suffix;
    await dialog.getByLabel('Mã tham chiếu', { exact: true }).fill(reference);
    const paymentReplay = await loseFirstResponse(admin, '/payment-records', 201);
    await dialog.getByRole('button', { name: 'Ghi nhận thanh toán', exact: true }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    const payment = await save<Output<'/api/v1/payment-records', 'post', 201>>(
      admin,
      '/payment-records',
      () => dialog.getByRole('button', { name: 'Ghi nhận thanh toán', exact: true }).click(),
    );
    await paymentReplay();
    await admin.getByRole('button', { name: 'Xác nhận thanh toán', exact: true }).click();
    dialog = admin.getByRole('dialog');
    await dialog
      .getByLabel('Lý do xác nhận', { exact: true })
      .fill('Đã kiểm tra giao dịch chuyển khoản.');
    await save(
      admin,
      '/payment-records/' + payment.id + '/confirmations',
      () => dialog.getByRole('button', { name: 'Xác nhận thanh toán', exact: true }).click(),
      200,
    );
    await student.reload();
    await expect(
      student.getByRole('region', { name: 'Số buổi học' }).locator('.balance-main dd'),
    ).toHaveText('6');
    const payments = await get<Output<'/api/v1/payment-records'>>(
      admin,
      '/payment-records?enrollment_id=' + enrollment.id,
    );
    expect(payments.items.filter((row) => row.reference === reference)).toHaveLength(1);

    await login(teacher, manifest.accounts.teacher.email, password);
    const baseline = await publishAssessment(
      teacher,
      enrollment.id,
      '60',
      'Cần luyện cách mở đầu và nối ý.',
    );
    await student.goto('/student/nang-luc?ho-so=' + enrollment.id);
    await expect(
      student.getByText('Cần luyện cách mở đầu và nối ý.', { exact: true }),
    ).toBeVisible();
    await teacher.goto('/teacher/hoc-vien?ho-so=' + enrollment.id);
    await teacher.getByRole('button', { name: 'Tạo lộ trình', exact: true }).click();
    await teacher
      .getByLabel('Mục tiêu lộ trình', { exact: true })
      .fill('Trình bày ý kiến và trả lời câu hỏi trong cuộc họp.');
    const objectives = [
      'Nêu ý kiến và đưa dẫn chứng.',
      'Hỏi lại để xác nhận các ý chính.',
    ] as const;
    for (let index = 0; index < 2; index++) {
      if (index) await teacher.getByRole('button', { name: 'Thêm nội dung', exact: true }).click();
      const item = teacher.getByRole('group', { name: 'Nội dung ' + (index + 1), exact: true });
      await item
        .getByLabel('Kỹ năng', { exact: true })
        .selectOption(index ? 'listening' : 'speaking');
      await item.getByLabel('Mục tiêu nội dung', { exact: true }).fill(objectives[index] ?? '');
      await item
        .getByLabel('Ngày dự kiến (không bắt buộc)', { exact: true })
        .fill(shiftDay(dateKey(new Date(now)), 7 + index));
    }
    const planPath = '/enrollments/' + enrollment.id + '/learning-plans';
    const plan = await save<Plan>(teacher, planPath, () =>
      teacher.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click(),
    );
    expect(await get<Output<'/api/v1/enrollments/{id}/learning-plans'>>(student, planPath)).toEqual(
      { items: [], next_cursor: null },
    );
    await teacher.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
    await save(
      teacher,
      '/learning-plans/' + plan.id + '/publications',
      () =>
        teacher
          .getByRole('dialog')
          .getByRole('button', { name: 'Công bố lộ trình', exact: true })
          .click(),
      200,
    );
    await student.goto('/student/lo-trinh?ho-so=' + enrollment.id);
    await expect(student.getByText(objectives[0], { exact: true })).toBeVisible();

    const day = dateKey(new Date(starts));
    await teacher.goto('/teacher/gio-ranh');
    if (weekStart(day) !== weekStart(dateKey(new Date(now))))
      await teacher.getByRole('button', { name: 'Tuần sau', exact: true }).click();
    await teacher.getByRole('button', { name: 'Thêm giờ rảnh', exact: true }).click();
    dialog = teacher.getByRole('dialog');
    await dialog
      .getByLabel('Bắt đầu', { exact: true })
      .fill(day + 'T' + timeLabel(new Date(starts).toISOString()));
    await dialog
      .getByLabel('Kết thúc', { exact: true })
      .fill(dateKey(new Date(ends)) + 'T' + timeLabel(new Date(ends).toISOString()));
    await save(teacher, '/teacher-availabilities', () =>
      dialog.getByRole('button', { name: 'Lưu giờ rảnh', exact: true }).click(),
    );
    await student.goto('/student/lich-hoc?dat=1&ho-so=' + enrollment.id);
    await student
      .getByLabel('Giáo viên cho buổi học', { exact: true })
      .selectOption(manifest.accounts.teacher.id);
    if (weekStart(day) !== weekStart(dateKey(new Date(now))))
      await student.getByRole('button', { name: 'Tuần sau', exact: true }).click();
    await student.getByRole('button', { name: fullDay(day), exact: true }).click();
    await student
      .getByRole('button', { name: timeLabel(new Date(starts).toISOString()), exact: true })
      .click();
    dialog = student.getByRole('dialog');
    const bookingReplay = await loseFirstResponse(student, '/lessons', 201);
    await dialog.getByRole('button', { name: 'Xác nhận đặt buổi', exact: true }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    const lesson = await save<Lesson>(student, '/lessons', () =>
      dialog.getByRole('button', { name: 'Xác nhận đặt buổi', exact: true }).click(),
    );
    await bookingReplay();
    expect(lesson.teacher_id).toBe(manifest.accounts.teacher.id);
    await teacher.goto('/teacher/buoi-hoc/' + lesson.id);
    await teacher.getByRole('button', { name: 'Thêm liên kết học', exact: true }).click();
    dialog = teacher.getByRole('dialog');
    await dialog
      .getByLabel('Liên kết phòng học', { exact: true })
      .fill('https://meet.google.com/abc-defg-hij');
    await save(
      teacher,
      '/lessons/' + lesson.id + '/meeting-link',
      () => dialog.getByRole('button', { name: 'Lưu liên kết', exact: true }).click(),
      200,
    );
    await student.goto('/student/lich-hoc/' + lesson.id);
    await expect(
      student.getByRole('link', { name: 'Mở liên kết buổi học', exact: true }),
    ).toHaveAttribute('href', 'https://meet.google.com/abc-defg-hij');

    await clock(ends + 1000);
    for (const page of pages) await page.clock.setFixedTime(new Date(ends + 1000));
    await teacher.reload();
    await teacher.getByRole('button', { name: 'Xác nhận kết thúc buổi học', exact: true }).click();
    dialog = teacher.getByRole('dialog');
    await dialog
      .getByLabel('Tổng kết buổi học', { exact: true })
      .fill('Đã trình bày ý kiến và đưa dẫn chứng rõ ràng.');
    const completionReplay = await loseFirstResponse(
      teacher,
      '/lessons/' + lesson.id + '/completions',
      200,
    );
    await dialog.getByRole('button', { name: 'Xác nhận buổi học', exact: true }).click();
    await expect(
      dialog.getByRole('button', { name: 'Thử lại xác nhận', exact: true }),
    ).toBeVisible();
    await save(
      teacher,
      '/lessons/' + lesson.id + '/completions',
      () => dialog.getByRole('button', { name: 'Thử lại xác nhận', exact: true }).click(),
      200,
    );
    await completionReplay();
    await teacher.getByRole('button', { name: 'Sửa nhận xét', exact: true }).click();
    await teacher
      .getByLabel('Điểm làm tốt', { exact: true })
      .fill('Đưa được dẫn chứng từ công việc.');
    await teacher
      .getByLabel('Phần cần luyện thêm', { exact: true })
      .fill('Luyện hỏi lại để xác nhận thông tin.');
    await teacher.getByRole('button', { name: 'Lưu nhận xét', exact: true }).click();
    await student.reload();
    await expect(
      student.getByText('Đưa được dẫn chứng từ công việc.', { exact: true }),
    ).toBeVisible();

    await teacher.goto('/teacher/hoc-vien?ho-so=' + enrollment.id);
    await teacher.getByRole('button', { name: 'Giao bài tập', exact: true }).click();
    dialog = teacher.getByRole('dialog');
    const assignmentTitle = 'Tóm tắt cuộc họp ' + suffix;
    await dialog.getByLabel('Tên bài tập', { exact: true }).fill(assignmentTitle);
    await dialog
      .getByLabel('Yêu cầu', { exact: true })
      .fill('Viết ba câu nêu ý kiến và một câu hỏi để xác nhận.');
    await dialog
      .getByLabel('Hạn nộp', { exact: true })
      .fill(dateKey(new Date(ends + 86400000)) + 'T20:00');
    const assignment = await save<Output<'/api/v1/assignments', 'post', 201>>(
      teacher,
      '/assignments',
      () => dialog.getByRole('button', { name: 'Giao bài tập', exact: true }).click(),
    );
    await student.goto('/student/bai-tap/' + assignment.id + '?ho-so=' + enrollment.id);
    await student
      .getByLabel('Nội dung bài làm', { exact: true })
      .fill('I suggest starting with customer feedback. Could you confirm the next step?');
    await student.getByRole('button', { name: 'Nộp bài', exact: true }).click();
    await expect(student.getByRole('status').filter({ hasText: 'Đã nộp bài.' })).toContainText(
      'Đã nộp bài.',
    );
    await teacher.goto('/teacher/hoc-vien/bai-tap/' + assignment.id + '?ho-so=' + enrollment.id);
    await teacher.getByLabel('Điểm (0–100)', { exact: true }).fill('78');
    await teacher
      .getByLabel('Nhận xét', { exact: true })
      .fill('Ý kiến rõ. Câu hỏi xác nhận phù hợp với nội dung.');
    await teacher.getByRole('button', { name: 'Gửi nhận xét', exact: true }).click();
    await expect(teacher.getByRole('status').filter({ hasText: 'Đã lưu điểm' })).toBeVisible();
    await student.reload();
    await expect(student.locator('.review-box').getByText('78/100', { exact: true })).toBeVisible();
    await student.goto('/student/lich-hoc/' + lesson.id);
    await student.getByRole('radio', { name: '5 · Rất hài lòng', exact: true }).check();
    await student.getByRole('radio', { name: '4 · Phù hợp', exact: true }).check();
    await student
      .getByLabel('Nhận xét (không bắt buộc)', { exact: true })
      .fill('Muốn luyện hỏi lại nhiều hơn ở buổi sau.');
    await student.getByRole('button', { name: 'Gửi phản hồi', exact: true }).click();
    await expect(
      student.getByText('Đã gửi phản hồi. Bạn có thể xem lại tại đây.', { exact: true }),
    ).toBeVisible();
    expect((await teacher.request.get('/api/v1/lessons/' + lesson.id + '/feedback')).status()).toBe(
      403,
    );
    expect(
      (
        await get<Output<'/api/v1/lessons/{id}/feedback'>>(
          admin,
          '/lessons/' + lesson.id + '/feedback',
        )
      ).satisfaction,
    ).toBe(5);

    const followup = await publishAssessment(
      teacher,
      enrollment.id,
      '75',
      'Đã nêu ý kiến rõ hơn; tiếp tục luyện nghe và hỏi lại.',
    );
    expect(followup.id).not.toBe(baseline.id);
    await teacher.goto('/teacher/hoc-vien?ho-so=' + enrollment.id);
    await teacher
      .getByRole('listitem', { name: 'Mục tiêu 1', exact: true })
      .getByRole('button', { name: 'Cập nhật trạng thái', exact: true })
      .click();
    dialog = teacher.getByRole('dialog');
    await dialog.getByLabel('Trạng thái', { exact: true }).selectOption('completed');
    await dialog
      .getByLabel('Lý do cập nhật', { exact: true })
      .fill('Đã thể hiện qua buổi học và bài tập.');
    await dialog.getByRole('button', { name: 'Lưu trạng thái', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await teacher
      .getByRole('button', { name: 'Gia hạn phần chưa hoàn thành', exact: true })
      .click();
    dialog = teacher.getByRole('dialog');
    await dialog.getByLabel('Số ngày gia hạn', { exact: true }).fill('7');
    await dialog
      .getByLabel('Lý do gia hạn', { exact: true })
      .fill('Thêm thời gian luyện nghe và hỏi lại.');
    const preview = dialog.getByRole('region', { name: 'Xem trước ngày dự kiến', exact: true });
    await expect(preview.getByRole('listitem')).toHaveCount(1);
    await expect(preview).not.toContainText(objectives[0]);
    const adaptationReplay = await loseFirstResponse(
      teacher,
      '/learning-plans/' + plan.id + '/adaptations',
      201,
    );
    await dialog.getByRole('button', { name: 'Tạo bản nháp gia hạn', exact: true }).click();
    await expect(
      dialog.getByRole('button', { name: 'Thử lại tạo bản nháp', exact: true }),
    ).toBeVisible();
    const adapted = await save<Plan>(teacher, '/learning-plans/' + plan.id + '/adaptations', () =>
      dialog.getByRole('button', { name: 'Thử lại tạo bản nháp', exact: true }).click(),
    );
    await adaptationReplay();
    const beforePublish = await get<Output<'/api/v1/enrollments/{id}/learning-plans'>>(
      student,
      planPath,
    );
    expect(beforePublish.items.some((row) => row.id === adapted.id)).toBe(false);
    await teacher.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
    await save(
      teacher,
      '/learning-plans/' + adapted.id + '/publications',
      () =>
        teacher
          .getByRole('dialog')
          .getByRole('button', { name: 'Công bố lộ trình', exact: true })
          .click(),
      200,
    );
    await student.goto('/student/lo-trinh?ho-so=' + enrollment.id);
    await expect(student.getByText(objectives[1], { exact: true })).toBeVisible();
    await expect(student.getByText(objectives[0], { exact: true })).toHaveCount(0);
    const history = await get<Output<'/api/v1/enrollments/{id}/learning-plans'>>(teacher, planPath);
    expect(history.next_cursor).toBeNull();
    expect(history.items).toHaveLength(2);
    expect(history.items.find((row) => row.id === plan.id)?.items).toEqual(plan.items);

    const progressPath = '/enrollments/' + enrollment.id + '/progress';
    const progress = await get<Output<'/api/v1/enrollments/{id}/progress'>>(student, progressPath);
    expect(progress.comparison_available).toBe(true);
    expect(
      progress.skills.every((row) => row.baseline === 60 && row.latest === 75 && row.delta === 15),
    ).toBe(true);
    expect(progress.lessons.completed).toBe(1);
    expect(progress.assignments).toEqual({ assigned: 1, submitted: 1, reviewed: 1 });
    for (const actor of [admin, teacher]) expect(await get(actor, progressPath)).toEqual(progress);
    await student.goto('/student/tien-bo?ho-so=' + enrollment.id);
    await expect(student.getByText('Tăng 15 điểm', { exact: true })).toHaveCount(4);
    const ledger = await get<Output<'/api/v1/enrollments/{id}/credit-ledger'>>(
      admin,
      '/enrollments/' + enrollment.id + '/credit-ledger?limit=100',
    );
    expect(ledger.totals).toEqual({ available: 5, reserved: 0, consumed: 1 });
    for (const kind of ['grant', 'reserve', 'consume'])
      expect(ledger.items.filter((row) => row.kind === kind)).toHaveLength(1);
    const lessons = await get<Output<'/api/v1/lessons'>>(
      student,
      '/lessons?from=' +
        encodeURIComponent(new Date(now).toISOString()) +
        '&to=' +
        encodeURIComponent(new Date(ends + 86400000).toISOString()),
    );
    expect(lessons.items.filter((row) => row.enrollment_id === enrollment.id)).toHaveLength(1);
    const report = await get<Output<'/api/v1/reports/teaching-quality'>>(
      admin,
      '/reports/teaching-quality?teacher_id=' +
        manifest.accounts.teacher.id +
        '&from=' +
        encodeURIComponent(midnight(day)) +
        '&to=' +
        encodeURIComponent(midnight(shiftDay(day, 1))),
    );
    expect(report.feedback_count).toBe(1);
    expect(report.insufficient_data).toBe(true);
    expect(report.average_satisfaction).toBeNull();
    expect(
      (
        await teacher.request.get(
          '/api/v1/reports/teaching-quality?teacher_id=' +
            manifest.accounts.teacher.id +
            '&from=' +
            encodeURIComponent(midnight(day)) +
            '&to=' +
            encodeURIComponent(midnight(shiftDay(day, 1))),
        )
      ).status(),
    ).toBe(422);
    expect(
      (
        await student.request.get('/api/v1/enrollments/' + enrollment.id + '/learning-history')
      ).status(),
    ).toBe(403);
    expect(
      (
        await admin.request.get('/api/v1/enrollments/' + enrollment.id + '/learning-history')
      ).status(),
    ).toBe(200);
    expect(errors).toEqual([]);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
