import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { Client } from 'pg';
import { dateKey, fullDay, HOUR_MS, midnight, shiftDay, timeLabel, weekStart } from '../src/dates';
import type { Lesson, Payment } from '../src/api';
import { learningFixture, required, signIn, write } from './learning-fixture';

test('student attachments and four-skill practice are visible alongside admin academic and AI review', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Dedicated demo origin required');
  const f = await learningFixture(browser, baseURL);
  const admin = await browser.newPage({ baseURL });
  const teacher = await browser.newPage({ baseURL });
  const student = await browser.newPage({ baseURL });
  try {
    await signIn(admin, f.admin);
    await signIn(teacher, f.teacher);
    await signIn(student, f.student);
    const assessmentTitle = 'Nộp bài viết thử nghiệm';
    const assignmentResponse = await write(teacher, '/assignments', {
      enrollment_id: f.enrollmentId,
      title: assessmentTitle,
      instructions: 'Viết một đoạn giải thích cách luyện tiếng Anh với đồng nghiệp.',
      focus_skill: 'writing',
      due_at: new Date(Date.now() + 3 * 24 * HOUR_MS).toISOString(),
    });
    expect(assignmentResponse.status()).toBe(201);
    const assignment = (await assignmentResponse.json()) as { id: string };
    await student.goto('/student/bai-tap/' + assignment.id);
    await student
      .getByLabel('Nội dung bài làm')
      .fill('I practise with a colleague by discussing our daily work in English.');
    const answer = 'https://example.invalid/example-answer';
    await student.getByLabel('Liên kết bài làm', { exact: false }).fill(answer);
    await student.getByRole('button', { name: 'Nộp bài', exact: true }).click();
    await expect(
      student.getByRole('link', { name: 'Mở liên kết bài làm', exact: true }),
    ).toHaveAttribute('href', answer);
    await admin.goto('/admin/bai-tap?ho-so=' + f.enrollmentId);
    await admin
      .locator('.list-row', { hasText: assessmentTitle })
      .getByRole('link', { name: 'Xem bài tập' })
      .click();
    await expect(
      admin.getByRole('link', { name: 'Mở liên kết bài làm', exact: true }),
    ).toHaveAttribute('href', answer);
    await expect(admin.getByRole('heading', { name: 'Lịch sử bài nộp' })).toBeVisible();

    const planResponse = await write(
      teacher,
      '/enrollments/' + f.enrollmentId + '/learning-plans',
      {
        goal: 'Tự tin nghe và nói tiếng Anh mỗi ngày',
        base_plan_id: null,
        base_version: 0,
        items: [
          { skill: 'listening', objective: 'Nghe ý chính của buổi họp' },
          { skill: 'speaking', objective: 'Trình bày phương án trong buổi họp' },
        ],
      },
    );
    expect(planResponse.status()).toBe(201);
    const plan = (await planResponse.json()) as { id: string; version: number };
    expect(
      (
        await write(teacher, '/learning-plans/' + plan.id + '/publications', {
          version: plan.version,
        })
      ).status(),
    ).toBe(200);
    await admin.goto('/admin/lo-trinh?ho-so=' + f.enrollmentId);
    await expect(
      admin.getByRole('heading', { name: 'Tự tin nghe và nói tiếng Anh mỗi ngày' }),
    ).toBeVisible();
    await expect(admin.getByRole('heading', { name: /Đã hoàn thành 0\/2 mục tiêu/ })).toBeVisible();
    await admin.getByRole('link', { name: 'Đánh giá', exact: true }).click();
    await expect(admin.getByRole('heading', { name: 'Mốc tái đánh giá' })).toBeVisible();

    await student.goto('/student/lo-trinh?ho-so=' + f.enrollmentId);
    const practiceLinks = student.getByRole('link', { name: /Tự luyện AI ·/ });
    await expect(practiceLinks).toHaveCount(2);
    const hrefs = await practiceLinks.evaluateAll((links) =>
      links.map((link) => link.getAttribute('href')),
    );
    expect(hrefs.some((href) => href?.includes('ky-nang=listening'))).toBe(true);
    expect(hrefs.some((href) => href?.includes('ky-nang=speaking'))).toBe(true);
    await practiceLinks.first().click();
    await expect(student.getByRole('heading', { name: 'Tự luyện AI', exact: true })).toBeVisible();
    const sessions = student.waitForResponse(
      (response) =>
        response.url().includes('/ai-practice/sessions?') &&
        new URL(response.url()).searchParams.get('skill') === 'speaking',
    );
    await student.getByLabel('Kỹ năng của phiên').selectOption('speaking');
    expect((await sessions).ok()).toBe(true);
    const cards = student.waitForResponse(
      (response) =>
        response.url().includes('/ai-practice/review-cards?') &&
        new URL(response.url()).searchParams.get('status') === 'mastered',
    );
    await student.getByLabel('Trạng thái thẻ').selectOption('mastered');
    expect((await cards).ok()).toBe(true);

    const jobResponse = await write(teacher, '/ai-jobs', {
      enrollment_id: f.enrollmentId,
      task_kind: 'assignment_suggestion',
      focus_skill: 'listening',
    });
    expect(jobResponse.status()).toBe(201);
    const job = (await jobResponse.json()) as { id: string };
    await admin.goto('/admin/tac-vu-ai');
    await admin.getByLabel('Loại tác vụ').selectOption('assignment_suggestion');
    await admin.locator('a[href="/admin/tac-vu-ai/' + job.id + '"]').click();
    await expect(admin.getByRole('region', { name: 'Chi tiết tác vụ AI' })).toContainText(job.id);
  } finally {
    await admin.close();
    await teacher.close();
    await student.close();
  }
});

async function addCashPayment(page: Page, enrollmentId: string, confirm: boolean) {
  const reference = 'UI-GAP-' + randomUUID();
  const record = await write(page, '/payment-records', {
    enrollment_id: enrollmentId,
    amount_vnd: 1200000,
    credit_units: 4,
    method: 'cash',
    reference,
  });
  expect(record.status()).toBe(201);
  const payment = (await record.json()) as Payment;
  if (confirm) {
    expect(
      (
        await write(page, '/payment-records/' + payment.id + '/confirmations', {
          version: payment.version,
          reason: 'Xác nhận tiền mặt thử nghiệm',
        })
      ).status(),
    ).toBe(200);
  }
  return payment;
}

test('admin books and manages lessons and availability, teacher can reschedule and cancel, and unread notifications link to the admin lesson', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Dedicated demo origin required');
  const f = await learningFixture(browser, baseURL);
  const admin = await browser.newPage({ baseURL });
  const teacher = await browser.newPage({ baseURL });
  const notificationId = randomUUID();
  try {
    await signIn(admin, f.admin);
    await addCashPayment(admin, f.enrollmentId, true);
    const day = shiftDay(dateKey(), 1);
    const anchor = Date.parse(midnight(day)) + 10 * HOUR_MS;
    for (const start of [anchor + 7 * 24 * HOUR_MS, anchor + 24 * HOUR_MS]) {
      const availability = await write(admin, '/teacher-availabilities', {
        teacher_id: f.teacher.id,
        starts_at: new Date(start).toISOString(),
        ends_at: new Date(start + 3 * HOUR_MS).toISOString(),
      });
      expect(availability.status()).toBe(201);
    }
    await admin.goto('/admin/gio-ranh?giao-vien=' + f.teacher.id + '&tuan=' + day);
    await expect(admin.getByRole('combobox', { name: 'Giáo viên' })).toHaveValue(f.teacher.id);
    await admin.getByRole('button', { name: 'Thêm giờ rảnh' }).click();
    const availabilityForm = admin.getByRole('dialog', { name: 'Thêm giờ rảnh' });
    await availabilityForm.getByLabel('Bắt đầu', { exact: true }).fill(day + 'T10:00');
    await availabilityForm.getByLabel('Kết thúc', { exact: true }).fill(day + 'T13:00');
    await availabilityForm.getByRole('button', { name: 'Lưu giờ rảnh' }).click();
    await expect(admin.getByRole('status').filter({ hasText: 'Đã thêm giờ rảnh.' })).toBeVisible();
    await expect(admin.getByRole('button', { name: 'Sửa giờ rảnh' }).first()).toBeVisible();

    await admin.goto('/admin/lich-hoc/dat?ho-so=' + f.enrollmentId);
    await expect(admin.getByRole('heading', { name: 'Đặt lịch cho học viên' })).toBeVisible();
    await admin.getByRole('button', { name: /Lặp hàng tuần/ }).click();
    await admin.getByLabel('Số tuần lặp').selectOption('2');
    if (weekStart(day) !== weekStart())
      await admin.getByRole('button', { name: 'Tuần sau' }).click();
    await admin.getByRole('button', { name: fullDay(day), exact: true }).click();
    await admin
      .getByRole('button', { name: timeLabel(new Date(anchor).toISOString()), exact: true })
      .click();
    await admin.getByRole('button', { name: 'Đặt 2 buổi hàng tuần' }).click();
    await expect(
      admin.getByRole('status').filter({ hasText: 'Đã đặt chuỗi 2 buổi' }),
    ).toBeVisible();
    await admin.getByRole('button', { name: 'Đặt từng buổi' }).click();
    const singleDay = shiftDay(day, 1);
    if (weekStart(singleDay) !== weekStart(day))
      await admin.getByRole('button', { name: 'Tuần sau' }).click();
    await admin.getByRole('button', { name: fullDay(singleDay), exact: true }).click();
    await admin.getByRole('button', { name: '10:00', exact: true }).click();
    await admin
      .getByRole('dialog', { name: 'Xác nhận đặt buổi' })
      .getByRole('button', { name: 'Xác nhận đặt buổi' })
      .click();
    await expect(admin.getByRole('status').filter({ hasText: 'Đã đặt buổi học.' })).toBeVisible();

    const requested = await admin.request.get(
      '/api/v1/lessons?' +
        new URLSearchParams({
          from: midnight(day),
          to: midnight(shiftDay(day, 8)),
        }),
    );
    expect(requested.status()).toBe(200);
    const body = (await requested.json()) as { items: Lesson[] };
    const booked = body.items
      .filter((row) => row.enrollment_id === f.enrollmentId)
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    expect(booked).toHaveLength(3);
    const [first, second] = booked;
    if (!first || !second) throw new Error('Expected booked lessons');

    await admin.goto('/admin/lich-hoc?tuan=' + day);
    const filtered = admin.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === '/api/v1/lessons' && url.searchParams.get('teacher_id') === f.teacher.id
      );
    });
    await admin.getByLabel('Giáo viên', { exact: true }).selectOption(f.teacher.id);
    const teacherLessons = await filtered;
    expect(teacherLessons.ok()).toBe(true);
    const teacherRows = ((await teacherLessons.json()) as { items: Lesson[] }).items;
    expect(teacherRows.map((row) => row.id)).toContain(first.id);
    expect(teacherRows.every((row) => row.teacher_id === f.teacher.id)).toBe(true);

    const db = new Client({ connectionString: required('MIGRATOR_DATABASE_URL') });
    await db.connect();
    try {
      await db.query(
        `INSERT INTO notifications(id,user_id,lesson_id,dedupe_key,title,body,due_at,status,delivered_at)
         VALUES($1,$2,$3,$1::uuid::text,'Nhắc lịch kiểm thử','Mở buổi học để kiểm tra.',CURRENT_TIMESTAMP,'delivered',CURRENT_TIMESTAMP)`,
        [notificationId, f.admin.id, second.id],
      );
    } finally {
      await db.end();
    }
    await admin.goto('/admin/thong-bao');
    const bell = admin.getByRole('link', { name: 'Thông báo', exact: true });
    await expect(bell).toHaveAccessibleDescription('1 thông báo chưa đọc');
    const item = admin.getByRole('listitem', { name: 'Nhắc lịch kiểm thử' });
    await expect(item.getByRole('link', { name: 'Xem buổi học' })).toHaveAttribute(
      'href',
      '/admin/buoi-hoc/' + second.id,
    );
    await item.getByRole('button', { name: 'Đánh dấu đã đọc' }).click();
    await expect(bell).not.toHaveAttribute('aria-describedby', /unread-notification-count/);
    await item.getByRole('link', { name: 'Xem buổi học' }).click();
    await expect(admin.getByRole('heading', { name: 'Chi tiết buổi học' })).toBeVisible();
    await admin.getByRole('button', { name: 'Thêm liên kết học' }).click();
    await admin.getByLabel('Liên kết phòng học').fill('https://meet.google.com/abc-defg-hij');
    await admin.getByRole('button', { name: 'Lưu liên kết' }).click();
    await expect(admin.getByRole('link', { name: 'Mở liên kết buổi học' })).toHaveAttribute(
      'href',
      'https://meet.google.com/abc-defg-hij',
    );

    await signIn(teacher, f.teacher);
    await teacher.goto('/teacher/buoi-hoc/' + first.id);
    await teacher.getByRole('button', { name: 'Đổi giờ học', exact: true }).click();
    const reschedule = teacher.getByRole('dialog', { name: 'Đổi giờ học' });
    await reschedule
      .getByRole('button', {
        name: timeLabel(new Date(anchor + HOUR_MS).toISOString()),
        exact: true,
      })
      .click();
    await reschedule.getByLabel('Lý do đổi giờ').fill('Điều chỉnh lịch học thử nghiệm.');
    await reschedule.getByRole('button', { name: 'Xác nhận đổi giờ' }).click();
    await expect(
      teacher.getByRole('status').filter({ hasText: 'Đã đổi giờ học sang lịch mới' }),
    ).toBeVisible();
    await expect(teacher).not.toHaveURL(new RegExp(first.id));
    await teacher.getByRole('button', { name: 'Hủy buổi học', exact: true }).click();
    const cancel = teacher.getByRole('dialog', { name: 'Hủy buổi học' });
    await cancel.getByLabel('Lý do hủy').fill('Học viên báo nghỉ trong kịch bản thử nghiệm.');
    await cancel.getByRole('button', { name: 'Xác nhận hủy buổi học' }).click();
    await expect(
      teacher.getByRole('status').filter({ hasText: 'Đã hủy buổi học và trả lại một buổi' }),
    ).toBeVisible();
  } finally {
    await admin.close();
    await teacher.close();
  }
});

test('central billing queue and student payment and credit history use the same enrollment', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Dedicated demo origin required');
  const f = await learningFixture(browser, baseURL);
  const admin = await browser.newPage({ baseURL });
  const student = await browser.newPage({ baseURL });
  try {
    await signIn(admin, f.admin);
    await addCashPayment(admin, f.enrollmentId, true);
    const pending = await addCashPayment(admin, f.enrollmentId, false);
    await admin.goto('/admin/thanh-toan/cho-xu-ly');
    const queueRow = admin.locator('.payment-row', { hasText: pending.reference });
    await expect(queueRow).toContainText('Nguyễn Hà');
    await queueRow.getByRole('link', { name: 'Mở hồ sơ để xử lý' }).click();
    const payment = admin.locator('.payment-row', { hasText: pending.reference });
    await payment.getByRole('button', { name: 'Hủy giao dịch', exact: true }).click();
    const dialog = admin.getByRole('dialog', { name: 'Hủy giao dịch' });
    await dialog.getByLabel('Lý do hủy').fill('Hủy khoản ghi trùng trong kiểm thử.');
    await dialog.getByRole('button', { name: 'Xác nhận hủy giao dịch' }).click();
    await expect(payment).toContainText('Đã hủy');
    const orders = admin.getByRole('region', { name: 'Lệnh thanh toán VietQR' });
    await orders.getByRole('button', { name: 'Tạo mã VietQR thanh toán' }).click();
    await expect(orders.getByTestId('vietqr-card')).toContainText('Chờ chuyển khoản');
    await orders.getByRole('button', { name: 'Hủy lệnh chuyển khoản' }).click();
    const cancelOrder = admin.getByRole('dialog', { name: /Hủy lệnh FD/ });
    await cancelOrder.getByLabel('Lý do hủy').fill('Hủy lệnh thử nghiệm.');
    await cancelOrder.getByRole('button', { name: 'Xác nhận hủy lệnh' }).click();
    await expect(orders.getByTestId('vietqr-card')).toContainText('Đã hủy');

    await admin.goto('/admin/kiem-toan');
    await admin.getByLabel('Loại đối tượng').fill('payment');
    await admin.getByLabel('Mã đối tượng (UUID)').fill(pending.id);
    await admin.getByRole('button', { name: 'Áp dụng bộ lọc' }).click();
    await expect(admin.getByRole('heading', { name: 'Hủy giao dịch', exact: true })).toBeVisible();

    await signIn(student, f.student);
    await student.goto('/student/hoc-phi?ho-so=' + f.enrollmentId);
    await expect(
      student
        .getByRole('region', { name: 'Giao dịch ghi nhận' })
        .locator('.payment-row', { hasText: pending.reference }),
    ).toContainText('Đã hủy');
    await student.getByText('Lịch sử biến động số buổi học', { exact: true }).click();
    await expect(student.getByRole('heading', { name: 'Cộng buổi sau thanh toán' })).toBeVisible();
    const refund = await write(student, '/refund-requests', {
      enrollment_id: f.enrollmentId,
      units: 1,
      reason: 'Yêu cầu hoàn 1 buổi thử nghiệm.',
    });
    expect(refund.status()).toBe(201);
    await admin.goto('/admin/thanh-toan/cho-xu-ly');
    await admin.getByRole('combobox', { name: 'Hàng đợi', exact: true }).selectOption('pending');
    await expect(
      admin.locator('a[href="/admin/thanh-toan?ho-so=' + f.enrollmentId + '#hoan-tien"]'),
    ).toBeVisible();
    for (const page of [admin, student]) {
      await page.setViewportSize({ width: 390, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        390,
      );
    }
  } finally {
    await admin.close();
    await student.close();
  }
});

test('staff profile allows a voluntary password change and rubric lookup', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Dedicated demo origin required');
  const f = await learningFixture(browser, baseURL);
  const teacher = await browser.newPage({ baseURL });
  try {
    await signIn(teacher, f.teacher);
    await teacher.goto('/teacher/thong-tin');
    await expect(teacher.getByRole('heading', { name: 'Thông tin cá nhân' })).toBeVisible();
    await expect(teacher.getByText(f.teacher.email, { exact: true })).toBeVisible();
    await expect(teacher.getByText('Múi giờ hồ sơ giáo viên', { exact: true })).toBeVisible();
    await teacher.getByRole('link', { name: 'Đổi mật khẩu' }).click();
    await teacher.getByLabel('Mật khẩu hiện tại', { exact: true }).fill(required('DEMO_PASSWORD'));
    await teacher
      .getByLabel('Mật khẩu mới', { exact: true })
      .fill('FluentDuo-Disposable-' + randomUUID());
    await teacher.getByRole('button', { name: 'Lưu mật khẩu' }).click();
    await expect(teacher.getByRole('status').filter({ hasText: 'Đã đổi mật khẩu.' })).toBeVisible();

    await teacher.goto('/teacher/danh-gia?ho-so=' + f.enrollmentId);
    await teacher.getByRole('link', { name: 'Thang đánh giá', exact: true }).click();
    await teacher.getByLabel('Thang đánh giá', { exact: true }).selectOption('general-comm-v1');
    await expect(teacher.getByRole('heading', { name: 'Nghe', exact: true })).toBeVisible();
  } finally {
    await teacher.close();
  }
});
