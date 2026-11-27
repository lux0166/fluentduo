import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Enrollment, Lesson, Output, Plan, Assignment, Submission } from '../src/api';
import { dateKey, fullDay, shiftDay, timeLabel, weekStart } from '../src/dates';
import { required } from './learning-fixture';

test.use({ actionTimeout: 15_000 });

import {
  secret,
  login,
  changePassword,
  get,
  save,
  clock,
  loseFirstResponse,
  publishAssessment,
} from './personalized-flow';

test('one enrollment preserves handover, revision snapshots, evidence and reassessment across four sessions', async ({
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(300_000);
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
  ) as {
    database: string;
    accounts: {
      teacher: { id: string; email: string };
      other_teacher: { id: string; email: string };
    };
  };
  expect(manifest.database).toBe(database.pathname.slice(1));
  const now = Math.floor(Date.now() / 60000) * 60000,
    hour = 3600000,
    starts = Math.ceil(now / hour) * hour + 3 * hour,
    ends = starts + hour;
  await clock(now);
  const contexts = await Promise.all(
    Array.from({ length: 4 }, () => browser.newContext({ baseURL: origin.origin })),
  );
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const [admin, teacher, student, successor] = pages;
  if (!admin || !teacher || !student || !successor)
    throw new Error('Four browser sessions required');
  const errors: string[] = [];
  const mutations: {
    actor: string;
    method: string;
    path: string;
    status: number;
    traceId: string | null;
  }[] = [];
  pages.forEach((page, index) =>
    page.on('response', (response) => {
      const path = new URL(response.url()).pathname,
        method = response.request().method();
      if (
        path.startsWith('/api/v1/') &&
        !path.startsWith('/api/v1/auth/') &&
        !['GET', 'HEAD'].includes(method)
      ) {
        mutations.push({
          actor: ['admin', 'teacherA', 'student', 'teacherB'][index] ?? 'unknown',
          method,
          path,
          status: response.status(),
          traceId: response.headers()['x-trace-id'] ?? null,
        });
      }
    }),
  );
  pages.forEach((page) => page.on('pageerror', (error) => errors.push(error.message)));
  const suffix = crypto.randomUUID().slice(0, 8),
    email = 'personalized-' + suffix + '@example.invalid',
    name = 'Trần An ' + suffix;
  const password = required('DEMO_PASSWORD'),
    learnerPassword = password + '-capstone';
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
      '40',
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
      'Trình bày đề xuất kèm lý do và ví dụ.',
      'Viết email nêu đề xuất và lý do.',
    ] as const;
    for (let index = 0; index < 2; index++) {
      if (index) await teacher.getByRole('button', { name: 'Thêm nội dung', exact: true }).click();
      const item = teacher.getByRole('group', { name: 'Nội dung ' + (index + 1), exact: true });
      await item
        .getByLabel('Kỹ năng', { exact: true })
        .selectOption(index ? 'writing' : 'speaking');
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
    const lessonPath = '/teacher/buoi-hoc/' + lesson.id;
    const assignmentPath = (id: string) => '/teacher/hoc-vien/bai-tap/' + id;
    const contextPath = '/enrollments/' + enrollment.id + '/teaching-context';
    async function linkGoal(page: Page, region: string, objective: string) {
      await page
        .getByRole('region', { name: region, exact: true })
        .getByRole('button', { name: 'Chọn mục tiêu', exact: true })
        .click();
      const modal = page.getByRole('dialog', { name: 'Chọn mục tiêu học tập', exact: true });
      await modal.getByLabel(objective, { exact: false }).check();
      await modal.getByRole('button', { name: 'Lưu mục tiêu', exact: true }).click();
      await expect(modal).not.toBeVisible();
    }
    async function evidence(objective: string, attainment: string, comment: string) {
      if (!teacher) throw new Error('Teacher session required');
      await teacher
        .getByRole('button', { name: 'Ghi bằng chứng · ' + objective, exact: true })
        .click();
      const modal = teacher.getByRole('dialog', { name: 'Ghi bằng chứng học tập', exact: true });
      await modal.getByLabel('Mức đạt quan sát được', { exact: true }).selectOption(attainment);
      await modal.getByLabel('Nhận xét dựa trên nguồn', { exact: true }).fill(comment);
      await modal.getByRole('button', { name: 'Ghi bằng chứng', exact: true }).click();
      await expect(modal).not.toBeVisible();
    }
    await teacher.goto(lessonPath);
    await linkGoal(teacher, 'Mục tiêu của buổi học', objectives[0]);
    await teacher.goto('/teacher/hoc-vien?ho-so=' + enrollment.id);
    await teacher.getByRole('button', { name: 'Giao bài tập', exact: true }).click();
    dialog = teacher.getByRole('dialog');
    await dialog.getByLabel('Tên bài tập', { exact: true }).fill('Đề xuất đổi lịch họp');
    await dialog
      .getByLabel('Yêu cầu', { exact: true })
      .fill('Viết đề xuất, lý do và ví dụ cụ thể.');
    const deadline = new Date(now + hour);
    await dialog
      .getByLabel('Hạn nộp', { exact: true })
      .fill(dateKey(deadline) + 'T' + timeLabel(deadline.toISOString()));
    const assignment = await save<Assignment>(teacher, '/assignments', () =>
      dialog.getByRole('button', { name: 'Giao bài tập', exact: true }).click(),
    );
    await teacher.goto(assignmentPath(assignment.id));
    await linkGoal(teacher, 'Mục tiêu của bài tập', objectives[1]);
    const studentAssignment = '/student/bai-tap/' + assignment.id;
    await student.goto(studentAssignment);
    await student
      .getByLabel('Nội dung bài làm', { exact: true })
      .fill('I suggest moving the meeting.');
    await student.getByRole('button', { name: 'Nộp bài', exact: true }).click();
    await expect(student.getByRole('status').filter({ hasText: 'Đã nộp bài.' })).toBeVisible();
    await teacher.reload();
    await teacher.getByLabel('Điểm (0–100)', { exact: true }).fill('40');
    await teacher.getByLabel('Nhận xét', { exact: true }).fill('Cần bổ sung lý do và ví dụ.');
    await teacher.getByRole('button', { name: 'Gửi nhận xét', exact: true }).click();
    await expect(
      teacher.getByRole('button', { name: 'Yêu cầu sửa bài', exact: true }),
    ).toBeVisible();
    const firstObservation = 'Chưa giải thích lý do đổi lịch.';
    await evidence(objectives[1], 'needs_practice', firstObservation);
    const submission = await get<Submission>(
      student,
      '/assignments/' + assignment.id + '/submission',
    );
    expect(submission.version).toBe(2);

    await admin.goto('/admin?ho-so=' + enrollment.id);
    await admin.getByRole('button', { name: 'Đổi giáo viên phụ trách', exact: true }).click();
    dialog = admin.getByRole('dialog');
    await dialog
      .getByLabel('Giáo viên phụ trách mới', { exact: true })
      .selectOption(manifest.accounts.other_teacher.id);
    await dialog
      .getByLabel('Lý do thay đổi', { exact: true })
      .fill('Chuyển giáo viên phụ trách; giữ nguyên buổi đã đặt.');
    await dialog.getByRole('button', { name: 'Lưu giáo viên phụ trách', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    expect((await get<Lesson>(admin, '/lessons/' + lesson.id)).teacher_id).toBe(
      manifest.accounts.teacher.id,
    );
    expect((await teacher.request.get('/api/v1' + contextPath)).status()).toBe(200);
    await login(successor, manifest.accounts.other_teacher.email, password);
    await successor.goto(lessonPath);
    await expect(
      successor.getByRole('button', { name: 'Thêm liên kết học', exact: true }),
    ).toHaveCount(0);
    await expect(
      successor.getByRole('button', { name: 'Xác nhận kết thúc buổi học', exact: true }),
    ).toHaveCount(0);
    await successor.goto('/teacher/danh-gia?ho-so=' + enrollment.id);
    await successor.getByRole('button', { name: 'Đặt mốc tái đánh giá', exact: true }).click();
    dialog = successor.getByRole('dialog');
    await dialog
      .getByLabel('Thời điểm đánh giá lại', { exact: true })
      .selectOption('completed_lessons');
    await dialog.getByLabel('Số buổi học thêm', { exact: true }).fill('1');
    await dialog
      .getByLabel('Điều cần đánh giá lại', { exact: true })
      .fill('Trình bày đề xuất kèm lý do và ví dụ');
    await dialog.getByRole('button', { name: 'Đặt mốc tái đánh giá', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await teacher.getByRole('button', { name: 'Yêu cầu sửa bài', exact: true }).click();
    dialog = teacher.getByRole('dialog');
    await dialog
      .getByLabel('Nội dung cần sửa', { exact: true })
      .fill('Bổ sung lý do và một ví dụ từ công việc.');
    await dialog
      .getByLabel('Hạn nộp bản sửa', { exact: true })
      .fill(shiftDay(dateKey(new Date(now)), 1) + 'T20:00');
    await dialog.getByRole('button', { name: 'Gửi yêu cầu sửa bài', exact: true }).click();
    await expect(dialog).not.toBeVisible();

    await clock(ends + 1000);
    for (const page of pages) await page.clock.setFixedTime(new Date(ends + 1000));
    await teacher.goto(lessonPath);
    await teacher.getByRole('button', { name: 'Xác nhận kết thúc buổi học', exact: true }).click();
    dialog = teacher.getByRole('dialog');
    await dialog
      .getByLabel('Tổng kết buổi học', { exact: true })
      .fill('Nêu đề xuất; giải thích lý do sau câu hỏi gợi ý.');
    await dialog.getByRole('button', { name: 'Xác nhận buổi học', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await evidence(objectives[0], 'with_support', 'Giải thích lý do sau một câu hỏi gợi ý.');
    expect((await teacher.request.get('/api/v1' + contextPath)).status()).toBe(404);
    const ledger = await get<Output<'/api/v1/enrollments/{id}/credit-ledger'>>(
      student,
      '/enrollments/' + enrollment.id + '/credit-ledger',
    );
    expect(ledger.totals).toMatchObject({ available: 5, reserved: 0, consumed: 1 });
    await successor.goto(lessonPath);
    await expect(
      successor
        .getByRole('region', { name: 'Nhận xét buổi học', exact: true })
        .getByText('Nêu đề xuất; giải thích lý do sau câu hỏi gợi ý.', { exact: true }),
    ).toBeVisible();
    await expect(successor.getByRole('button', { name: 'Sửa nhận xét', exact: true })).toHaveCount(
      0,
    );

    // Keep A's form at version 2 while the learner submits version 3.
    await teacher.goto(assignmentPath(assignment.id));
    const finalAnswer =
      'I suggest meeting earlier because we need time to update the plan. For example, we can agree on priorities before noon.';
    await student.goto(studentAssignment);
    await student.getByLabel('Nội dung bài làm', { exact: true }).fill(finalAnswer);
    await student.getByRole('button', { name: 'Nộp bản sửa', exact: true }).click();
    await expect(student.getByRole('status').filter({ hasText: 'Đã nộp bài.' })).toBeVisible();
    expect((await teacher.request.get('/api/v1' + contextPath)).status()).toBe(200);
    const finalFeedback = 'Đã nêu lý do và ví dụ cụ thể.';
    await teacher.getByLabel('Điểm (0–100)', { exact: true }).fill('80');
    await teacher.getByLabel('Nhận xét', { exact: true }).fill(finalFeedback);
    const conflict = teacher.waitForResponse(
      (res) => res.url().endsWith('/reviews') && res.request().method() === 'POST',
    );
    await teacher.getByRole('button', { name: 'Gửi nhận xét', exact: true }).click();
    expect((await conflict).status()).toBe(409);
    await expect(teacher.getByLabel('Điểm (0–100)', { exact: true })).toHaveValue('80');
    await expect(teacher.getByLabel('Nhận xét', { exact: true })).toHaveValue(finalFeedback);
    await expect(
      teacher
        .locator('[data-slot="card"]')
        .filter({ has: teacher.getByRole('heading', { name: 'Bài nộp', exact: true }) })
        .getByText(finalAnswer, { exact: true }),
    ).toBeVisible();
    expect(
      (await get<Submission>(student, '/assignments/' + assignment.id + '/submission')).reviewed_at,
    ).toBeNull();
    await teacher.getByRole('button', { name: 'Gửi nhận xét', exact: true }).click();
    await expect(teacher.getByRole('status').filter({ hasText: 'Đã lưu điểm' })).toBeVisible();
    expect((await teacher.request.get('/api/v1' + contextPath)).status()).toBe(404);
    await evidence(objectives[1], 'independent', finalFeedback);
    const history = teacher.getByRole('region', { name: 'Lịch sử bài nộp', exact: true });
    await expect(history.getByText('40/100', { exact: true })).toBeVisible();
    await expect(history.getByText('80/100', { exact: true })).toBeVisible();
    const attempts = await get<Output<'/api/v1/assignments/{id}/submission-attempts'>>(
      teacher,
      '/assignments/' + assignment.id + '/submission-attempts',
    );
    expect(attempts.items).toHaveLength(2);
    expect(attempts.items.map((row) => row.review_count)).toEqual([1, 1]);

    const followup = await publishAssessment(
      successor,
      enrollment.id,
      '75',
      'Đã trình bày đề xuất kèm lý do và ví dụ.',
    );
    expect(followup.id).not.toBe(baseline.id);
    await successor.getByRole('button', { name: 'Gắn kết quả tái đánh giá', exact: true }).click();
    dialog = successor.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Ghi nhận kết quả', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await student.goto('/student/nang-luc?ho-so=' + enrollment.id);
    await expect(
      student
        .getByRole('region', { name: 'Kết quả tái đánh giá', exact: true })
        .getByText(/40 → 75 · \+35 điểm/),
    ).toHaveCount(4);
    const progress = await get<Output<'/api/v1/enrollments/{id}/progress'>>(
      student,
      '/enrollments/' + enrollment.id + '/progress',
    );
    expect(
      progress.skills.every((row) => row.baseline === 40 && row.latest === 75 && row.delta === 35),
    ).toBe(true);
    expect(progress.lessons.completed).toBe(1);
    await successor.goto('/teacher/hoc-vien?ho-so=' + enrollment.id);
    await successor
      .getByRole('listitem', { name: 'Mục tiêu 2', exact: true })
      .getByRole('button', { name: /^Xem bằng chứng/ })
      .click();
    dialog = successor.getByRole('dialog', { name: 'Bằng chứng học tập', exact: true });
    await expect(dialog.getByText(firstObservation, { exact: true })).toBeVisible();
    await expect(dialog.getByText(finalFeedback, { exact: true })).toBeVisible();
    await successor.keyboard.press('Escape');
    await successor.getByRole('button', { name: 'Tạo phiên bản mới', exact: true }).click();
    const revisedObjective = 'Trình bày đề xuất và trả lời câu hỏi phản biện.';
    await successor
      .getByRole('group', { name: 'Nội dung 1', exact: true })
      .getByLabel('Mục tiêu nội dung', { exact: true })
      .fill(revisedObjective);
    const next = await save<Plan>(successor, planPath, () =>
      successor.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click(),
    );
    expect(next.items.map((row) => row.source_item_id)).toEqual(plan.items.map((row) => row.id));
    expect(
      (await get<Output<'/api/v1/enrollments/{id}/learning-plans'>>(student, planPath)).items.some(
        (row) => row.id === next.id,
      ),
    ).toBe(false);
    await successor.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
    await save(
      successor,
      '/learning-plans/' + next.id + '/publications',
      () =>
        successor
          .getByRole('dialog')
          .getByRole('button', { name: 'Công bố lộ trình', exact: true })
          .click(),
      200,
    );
    await student.goto('/student/lo-trinh?ho-so=' + enrollment.id);
    await student.reload();
    await expect(student.getByText(revisedObjective, { exact: true })).toBeVisible();
    const allPlans = await get<Output<'/api/v1/enrollments/{id}/learning-plans'>>(
      successor,
      planPath,
    );
    expect(allPlans.items.find((row) => row.id === plan.id)?.items).toEqual(plan.items);
    await expect(
      student.getByRole('listitem', { name: 'Mục tiêu 1', exact: true }),
    ).not.toContainText('Đã hoàn thành');
    await student
      .getByRole('listitem', { name: 'Mục tiêu 2', exact: true })
      .getByRole('button', { name: /^Xem bằng chứng/ })
      .click();
    dialog = student.getByRole('dialog', { name: 'Bằng chứng học tập', exact: true });
    await expect(dialog.getByText(firstObservation, { exact: true })).toBeVisible();
    await expect(dialog.getByText(finalFeedback, { exact: true })).toBeVisible();
    expect((await teacher.request.get('/api/v1' + contextPath)).status()).toBe(404);
    expect(
      (
        await teacher.request.get('/api/v1/enrollments/' + enrollment.id + '/credit-ledger')
      ).status(),
    ).toBe(404);
    expect(
      (
        await student.request.get('/api/v1/enrollments/' + enrollment.id + '/learning-history')
      ).status(),
    ).toBe(403);
    expect(errors).toEqual([]);
    expect(mutations.every((row) => row.traceId !== null)).toBe(true);
    await writeFile(
      testInfo.outputPath('capstone-evidence.json'),
      JSON.stringify(
        {
          enrollmentId: enrollment.id,
          baselineAssessment: baseline.id,
          followupAssessment: followup.id,
          ledger: ledger.totals,
          ability: progress.skills,
          attempts: attempts.items.map((row) => ({
            id: row.id,
            version: row.source_version,
            reviewCount: row.review_count,
          })),
          plans: [plan.id, next.id],
          mutations,
        },
        null,
        2,
      ),
    );
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
