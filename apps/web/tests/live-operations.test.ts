import { expect, test } from '@playwright/test';
import type { Page, Response } from '@playwright/test';

const env = process.env;
const baseURL = env['LIVE_BASE_URL'];
const configured = Boolean(
  baseURL && env['LIVE_OPERATIONS_ENROLLMENT_ID'] && env['LIVE_OPERATIONS_ADMIN_EMAIL'],
);
function required(name: string) {
  const value = env[name];
  if (!value) throw new Error(`Missing isolated fixture variable: ${name}`);
  return value;
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected API object');
  return value as Record<string, unknown>;
}
function resourceId(value: unknown) {
  const id = object(value)['id'];
  if (typeof id !== 'string') throw new Error('Expected resource ID');
  return id;
}
async function login(page: Page, role: 'STUDENT' | 'MENTOR' | 'ADMIN') {
  await page.goto('/learn');
  await page
    .getByRole('textbox', { name: 'Email', exact: true })
    .fill(required(`LIVE_OPERATIONS_${role}_EMAIL`));
  await page.getByLabel('Mật khẩu', { exact: true }).fill(required('LIVE_PASSWORD'));
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Đăng xuất', exact: true })).toBeVisible();
}
function mutation(page: Page, suffix: string, method = 'POST') {
  return page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith(suffix) && response.request().method() === method,
  );
}
async function expectStatus(response: Promise<Response>, status: number) {
  const result = await response;
  expect(result.status(), `Mutation ${new URL(result.url()).pathname}`).toBe(status);
  return result;
}

test.describe('operations through real HTTPS API and PostgreSQL', () => {
  test.skip(!configured, 'Requires scripts/learning-live-fixture.ts on a dedicated local test DB.');
  test.use({
    baseURL,
    ignoreHTTPSErrors: Boolean(baseURL && new URL(baseURL).hostname === 'localhost'),
  });
  test.describe.configure({ mode: 'serial' });
  const failures = new WeakMap<Page, string[]>();
  test.beforeEach(({ page }) => {
    const errors: string[] = [];
    failures.set(page, errors);
    page.on('response', (r) => {
      if (
        (r.status() >= 500 || r.status() === 429) &&
        new URL(r.url()).pathname.startsWith('/api/')
      )
        errors.push(`${r.status()} ${new URL(r.url()).pathname}`);
    });
  });
  test.afterEach(({ page }) => expect(failures.get(page)).toEqual([]));

  test('student books an actual slot, reloads reserved credit and cancels with a refund', async ({
    page,
  }, info) => {
    await login(page, 'STUDENT');
    await page.goto('/schedule');
    await page.getByRole('button', { name: 'Chọn lịch học', exact: true }).click();
    const booking = page.getByRole('dialog', { name: 'Chọn lịch học', exact: true });
    await booking
      .getByRole('combobox', { name: 'Khóa học', exact: true })
      .selectOption(required('LIVE_OPERATIONS_ENROLLMENT_ID'));
    await booking.getByLabel('Ngày học', { exact: true }).fill(required('LIVE_OPERATIONS_DATE'));
    await booking.getByRole('radio', { name: '19:00–20:00', exact: true }).check();
    const booked = mutation(page, '/lessons');
    await booking.getByRole('button', { name: 'Xác nhận lịch', exact: true }).click();
    const bookedResponse = await expectStatus(booked, 201);
    const lessonId = resourceId(await bookedResponse.json());
    await expect(booking).toBeHidden();
    await page.goto('/credits');
    await page
      .getByRole('combobox', { name: 'Đăng ký học', exact: true })
      .selectOption(required('LIVE_OPERATIONS_ENROLLMENT_ID'));
    await expect(page.locator('dl').getByText('2', { exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath('student-credits.png'), fullPage: true });
    await page.goto(`/schedule?lesson_id=${lessonId}`);
    await page.getByRole('button', { name: 'Hủy buổi học', exact: true }).click();
    const cancel = page.getByRole('dialog', { name: 'Hủy buổi học', exact: true });
    await cancel.getByLabel('Lý do hủy', { exact: true }).fill('Đổi lịch công việc');
    const cancelled = mutation(page, `/lessons/${lessonId}/cancellations`);
    await cancel.getByRole('button', { name: 'Hủy buổi học', exact: true }).click();
    await expectStatus(cancelled, 200);
    await expect(
      page
        .getByRole('dialog', { name: 'Buổi học 1–1', exact: true })
        .getByText('Đã hủy', { exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(page.getByText('Lý do hủy: Đổi lịch công việc', { exact: true })).toBeVisible();
  });

  test('teacher manages availability, meeting link, completion and versioned notes', async ({
    page,
  }, info) => {
    await login(page, 'MENTOR');
    await page.goto('/availability');
    await expect(page.getByRole('button', { name: /Sửa khung giờ/ })).toHaveCount(1);
    await page.getByRole('button', { name: /Sửa khung giờ/ }).click();
    const edit = page.getByRole('dialog', { name: 'Lưu khung giờ', exact: true });
    await edit
      .getByLabel('Kết thúc (giờ Việt Nam)', { exact: true })
      .fill(`${required('LIVE_OPERATIONS_DATE')}T22:00`);
    const changed = mutation(
      page,
      `/teacher-availabilities/${required('LIVE_AVAILABILITY_ID')}`,
      'PATCH',
    );
    await edit.getByRole('button', { name: 'Lưu khung giờ', exact: true }).click();
    await expectStatus(changed, 200);
    await expect(edit).toBeHidden();
    await page.goto(`/schedule?lesson_id=${required('LIVE_OPERATIONS_LESSON_ID')}`);
    const detail = page.getByRole('dialog', { name: 'Buổi học 1–1', exact: true });
    await detail
      .getByLabel('Liên kết phòng học (HTTPS)', { exact: true })
      .fill('https://meet.google.com/abc-defg-hij');
    const meeting = mutation(page, '/meeting-link', 'PATCH');
    await detail.getByRole('button', { name: 'Lưu liên kết phòng học', exact: true }).click();
    await expectStatus(meeting, 200);
    await expect(detail.getByRole('link', { name: 'Mở phòng học', exact: true })).toBeVisible();
    await detail.getByRole('button', { name: 'Hoàn thành buổi học', exact: true }).click();
    const complete = page.getByRole('dialog', { name: 'Hoàn thành buổi học', exact: true });
    await complete
      .getByLabel('Tóm tắt buổi học', { exact: true })
      .fill('Luyện nói về dự án đã hoàn thành.');
    const completed = mutation(page, '/completions');
    await complete.getByRole('button', { name: 'Hoàn thành buổi học', exact: true }).click();
    await expectStatus(completed, 200);
    await expect(complete).toBeHidden();
    await detail
      .getByLabel('Tóm tắt', { exact: true })
      .fill('Sử dụng thì quá khứ khi kể lại dự án.');
    await detail.getByLabel('Điểm làm tốt', { exact: true }).fill('Trình bày mạch lạc.');
    const notes = mutation(page, '/notes', 'PUT');
    await detail.getByRole('button', { name: 'Lưu nhận xét', exact: true }).click();
    await expectStatus(notes, 200);
    await page.reload();
    await expect(detail.getByLabel('Điểm làm tốt', { exact: true })).toHaveValue(
      'Trình bày mạch lạc.',
    );
    await page.screenshot({ path: info.outputPath('teacher-lesson.png'), fullPage: true });
  });

  test('student feedback, private profile, notification read and password rotation persist', async ({
    page,
  }, info) => {
    await login(page, 'STUDENT');
    await page.goto(`/schedule?lesson_id=${required('LIVE_OPERATIONS_LESSON_ID')}`);
    const detail = page.getByRole('dialog', { name: 'Buổi học 1–1', exact: true });
    await expect(
      detail.getByText('Điểm làm tốt: Trình bày mạch lạc.', { exact: true }),
    ).toBeVisible();
    await detail.getByLabel('Mức hài lòng', { exact: true }).selectOption('5');
    await detail.getByLabel('Nội dung phù hợp', { exact: true }).selectOption('4');
    await detail
      .getByLabel('Góp ý', { exact: true })
      .fill('Cần thêm tình huống trao đổi với đồng nghiệp.');
    const feedback = mutation(page, '/feedback');
    await detail.getByRole('button', { name: 'Gửi đánh giá', exact: true }).click();
    await expectStatus(feedback, 201);
    await page.reload();
    await expect(detail.getByText('Mức hài lòng: 5/5', { exact: true })).toBeVisible();
    await page.goto('/profile');
    await page.getByLabel('Thông tin liên hệ', { exact: true }).fill('0912345678');
    await page
      .getByLabel('Mục tiêu tự khai', { exact: true })
      .fill('Thuyết trình dự án bằng tiếng Anh.');
    const saved = mutation(page, `/students/${required('LIVE_OPERATIONS_STUDENT_ID')}`, 'PATCH');
    await page.getByRole('button', { name: 'Lưu hồ sơ', exact: true }).click();
    await expectStatus(saved, 200);
    await page.reload();
    await expect(page.getByLabel('Thông tin liên hệ', { exact: true })).toHaveValue('0912345678');
    await page.goto('/notifications');
    const notification = page.getByRole('article').filter({ hasText: 'Lộ trình học đã sẵn sàng' });
    const read = mutation(page, `/notifications/${required('LIVE_NOTIFICATION_ID')}/reads`);
    await notification.getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).click();
    await expectStatus(read, 204);
    await page.reload();
    await expect(notification.getByText('Chưa đọc', { exact: true })).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('student-notifications.png'), fullPage: true });
    await page.goto('/profile');
    await page.getByLabel('Mật khẩu hiện tại', { exact: true }).fill(required('LIVE_PASSWORD'));
    const replacement = `Rotated-${crypto.randomUUID()}-Aa1`;
    await page.getByLabel('Mật khẩu mới', { exact: true }).fill(replacement);
    const rotated = mutation(page, '/auth/password-changes');
    await page.getByRole('button', { name: 'Đổi mật khẩu', exact: true }).click();
    await expectStatus(rotated, 204);
    await expect(page.getByText('Đã ghi nhận.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Email', exact: true })
      .fill(required('LIVE_OPERATIONS_STUDENT_EMAIL'));
    await page.getByLabel('Mật khẩu', { exact: true }).fill(replacement);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Đăng xuất', exact: true })).toBeVisible();
    expect(await page.evaluate(() => localStorage.length)).toBe(0);
  });

  test('admin creates course and enrollment, confirms and voids payments, reads aggregate and audit', async ({
    page,
  }, info) => {
    test.setTimeout(60_000);
    await login(page, 'ADMIN');
    await expect(page).toHaveURL(/\/admin\/enrollments$/);
    await page.goto('/admin/courses');
    await page.getByRole('button', { name: 'Tạo khóa học', exact: true }).click();
    const course = page.getByRole('dialog', { name: 'Tạo khóa học', exact: true });
    await course.getByLabel('Mã khóa học', { exact: true }).fill(`UI-${Date.now()}`);
    const courseTitle = `Thuyết trình công việc ${crypto.randomUUID().slice(0, 8)}`;
    await course.getByLabel('Tên khóa học', { exact: true }).fill(courseTitle);
    await course.getByLabel('Số buổi', { exact: true }).fill('8');
    await course.getByLabel('Giá gói (VND)', { exact: true }).fill('800000');
    const courseCreated = mutation(page, '/courses');
    await course.getByRole('button', { name: 'Tạo khóa học', exact: true }).click();
    const courseId = resourceId(await (await expectStatus(courseCreated, 201)).json());
    await page.goto('/admin/enrollments');
    await page.getByRole('button', { name: 'Tạo đăng ký học', exact: true }).click();
    const enrollment = page.getByRole('dialog', { name: 'Tạo đăng ký học', exact: true });
    await enrollment
      .getByLabel('Tìm học viên', { exact: true })
      .fill(required('LIVE_OPERATIONS_STUDENT_EMAIL'));
    await enrollment.getByLabel('Tìm học viên', { exact: true }).press('Enter');
    await enrollment
      .getByLabel('Học viên', { exact: true })
      .selectOption(required('LIVE_OPERATIONS_STUDENT_ID'));
    await enrollment
      .getByLabel('Tìm giáo viên', { exact: true })
      .fill(required('LIVE_OPERATIONS_MENTOR_EMAIL'));
    await enrollment.getByLabel('Tìm giáo viên', { exact: true }).press('Enter');
    await enrollment
      .getByLabel('Giáo viên', { exact: true })
      .selectOption(required('LIVE_OPERATIONS_MENTOR_ID'));
    await enrollment.getByLabel('Tìm khóa học', { exact: true }).fill(courseTitle);
    await enrollment.getByLabel('Tìm khóa học', { exact: true }).press('Enter');
    await enrollment.getByLabel('Khóa học', { exact: true }).selectOption(courseId);
    const created = mutation(page, '/enrollments');
    await enrollment.getByRole('button', { name: 'Tạo đăng ký học', exact: true }).click();
    const enrollmentId = resourceId(await (await expectStatus(created, 201)).json());
    await expect(enrollment).toBeHidden();
    const row = page.getByRole('row').filter({ hasText: courseTitle });
    await row.getByRole('button', { name: /Sửa đăng ký của/ }).click();
    const updatedEnrollment = page.getByRole('dialog', { name: 'Lưu đăng ký học', exact: true });
    await updatedEnrollment.getByLabel('Trạng thái', { exact: true }).selectOption('paused');
    await updatedEnrollment
      .getByLabel('Lý do thay đổi', { exact: true })
      .fill('Tạm dừng theo yêu cầu học viên.');
    const patched = mutation(page, `/enrollments/${enrollmentId}`, 'PATCH');
    await updatedEnrollment.getByRole('button', { name: 'Lưu đăng ký học', exact: true }).click();
    await expectStatus(patched, 200);
    await expect(updatedEnrollment).toBeHidden();
    await expect(row).toContainText('Tạm dừng');
    for (const confirm of [true, false]) {
      await page.goto('/admin/payments');
      await page.getByRole('button', { name: 'Tạo khoản thu', exact: true }).click();
      const payment = page.getByRole('dialog', { name: 'Tạo khoản thu', exact: true });
      await payment.getByLabel('Tìm đăng ký học', { exact: true }).fill(enrollmentId);
      await payment.getByLabel('Tìm đăng ký học', { exact: true }).press('Enter');
      await payment.getByLabel('Đăng ký học', { exact: true }).selectOption(enrollmentId);
      await payment.getByLabel('Số tiền (VND)', { exact: true }).fill('800000');
      await payment.getByLabel('Số buổi cấp', { exact: true }).fill('8');
      const reference = `UI-${crypto.randomUUID()}`;
      await payment.getByLabel('Mã tham chiếu', { exact: true }).fill(reference);
      const stored = mutation(page, '/payment-records');
      await payment.getByRole('button', { name: 'Tạo khoản thu', exact: true }).click();
      const paymentId = resourceId(await (await expectStatus(stored, 201)).json());
      await expect(payment).toBeHidden();
      await page
        .getByRole('button', { name: `${confirm ? 'Xác nhận' : 'Hủy'} ${reference}`, exact: true })
        .click();
      const decision = page.getByRole('dialog');
      await decision
        .getByLabel(confirm ? 'Nội dung xác nhận' : 'Lý do hủy', { exact: true })
        .fill(confirm ? 'Đối chiếu ngân hàng thành công.' : 'Nhập trùng khoản thu.');
      const decided = mutation(
        page,
        `/payment-records/${paymentId}/${confirm ? 'confirmations' : 'voids'}`,
      );
      await decision
        .getByRole('button', {
          name: confirm ? 'Xác nhận khoản thu' : 'Hủy khoản thu',
          exact: true,
        })
        .click();
      await expectStatus(decided, 200);
      await expect(decision).toBeHidden();
    }
    await page.reload();
    const ledger = await page.request.get(
      `/api/v1/enrollments/${enrollmentId}/credit-ledger?limit=20`,
    );
    expect(ledger.status()).toBe(200);
    expect(object(await ledger.json())['totals']).toMatchObject({
      available: 8,
      reserved: 0,
      consumed: 0,
    });
    await page.screenshot({ path: info.outputPath('admin-payments.png'), fullPage: true });
    await page.goto('/quality');
    await page
      .getByRole('combobox', { name: 'Giáo viên', exact: true })
      .selectOption(required('LIVE_OPERATIONS_MENTOR_ID'));
    await page.getByRole('button', { name: 'Xem báo cáo', exact: true }).click();
    await expect(
      page.getByText('Cần ít nhất 3 phản hồi để hiển thị điểm trung bình.', { exact: true }),
    ).toBeVisible();
    await page.goto('/admin/audit');
    await expect(page.getByRole('table', { name: 'Nhật ký hệ thống' })).toContainText(
      'payment.confirmed',
    );
  });

  test('admin creates, blocks and resets an account, then first login requires a new password', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await login(page, 'ADMIN');
    await page.goto('/admin/users');
    await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
    const create = page.getByRole('dialog', { name: 'Tạo tài khoản', exact: true });
    const email = `ui-${crypto.randomUUID()}@example.invalid`;
    const temporary = `  Temporary-${crypto.randomUUID()}-Aa1  `;
    await create.getByLabel('Họ tên', { exact: true }).fill('Học viên kiểm thử');
    await create.getByLabel('Email', { exact: true }).fill(email);
    await create.getByLabel('Mật khẩu tạm (ít nhất 12 ký tự)', { exact: true }).fill(temporary);
    const created = mutation(page, '/users');
    await create.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
    const userId = resourceId(await (await expectStatus(created, 201)).json());
    await expect(create).toBeHidden();
    await page.getByRole('searchbox', { name: 'Tìm họ tên hoặc email', exact: true }).fill(email);
    await page
      .getByRole('searchbox', { name: 'Tìm họ tên hoặc email', exact: true })
      .press('Enter');
    const row = page.getByRole('row').filter({ hasText: email });
    for (const status of ['blocked', 'active']) {
      await row.getByRole('button', { name: 'Sửa Học viên kiểm thử', exact: true }).click();
      const edit = page.getByRole('dialog', { name: 'Lưu tài khoản', exact: true });
      await edit.getByLabel('Trạng thái', { exact: true }).selectOption(status);
      const patched = mutation(page, `/users/${userId}`, 'PATCH');
      await edit.getByRole('button', { name: 'Lưu tài khoản', exact: true }).click();
      await expectStatus(patched, 200);
      await expect(edit).toBeHidden();
      await expect(row).toContainText(status === 'blocked' ? 'Đã khóa' : 'Đang hoạt động');
    }
    await row
      .getByRole('button', { name: 'Đặt lại mật khẩu Học viên kiểm thử', exact: true })
      .click();
    const reset = page.getByRole('dialog', { name: 'Đặt lại mật khẩu', exact: true });
    await reset.getByLabel('Mật khẩu tạm (ít nhất 12 ký tự)', { exact: true }).fill(temporary);
    await reset.getByLabel('Lý do', { exact: true }).fill('Người học yêu cầu khôi phục.');
    const resetDone = mutation(page, `/users/${userId}/password-resets`);
    await reset.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click();
    await expectStatus(resetDone, 204);
    await expect(reset).toBeHidden();
    await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(temporary);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Đổi mật khẩu', exact: true })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Điều hướng chính' })).toHaveCount(0);
    await page.getByLabel('Mật khẩu hiện tại', { exact: true }).fill(temporary);
    await page
      .getByLabel('Mật khẩu mới', { exact: true })
      .fill(`  Permanent-${crypto.randomUUID()}-Aa1  `);
    const changed = mutation(page, '/auth/password-changes');
    await page.getByRole('button', { name: 'Đổi mật khẩu', exact: true }).click();
    await expectStatus(changed, 204);
    await expect(page.getByRole('button', { name: 'Đăng xuất', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Học phí', exact: true })).toHaveCount(0);
  });
});
