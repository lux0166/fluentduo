import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { dateKey, weekStart } from '../src/dates';

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error('Missing test environment variable ' + name);
  return value;
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto('/dang-nhap');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
}

test('a fresh local demo connects admin, teacher and student', async ({ browser, baseURL }) => {
  const origin = new URL(baseURL ?? '');
  const database = new URL(required('DATABASE_URL'));
  if (
    process.env.ALLOW_HANDOVER_JOURNEY !== 'true' ||
    origin.protocol !== 'https:' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) ||
    !/^\/fluentduo_[a-z0-9_]+_demo$/.test(database.pathname)
  )
    throw new Error(
      'Run the browser journey against a fresh, explicitly enabled loopback demo only.',
    );
  const name = database.pathname.slice(1);
  const manifest = JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../../../.data/demo', name + '.json'), 'utf8'),
  ) as {
    database: string;
    accounts: Record<'teacher' | 'student', { id: string; email: string }>;
    enrollments: Array<{ id: string }>;
    future_from: string;
  };
  expect(manifest.database).toBe(name);
  const enrollment = manifest.enrollments[0];
  if (!enrollment) throw new Error('Demo has no primary enrollment.');
  const password = required('DEMO_PASSWORD');
  const sessions = await Promise.all(
    Array.from({ length: 3 }, () => browser.newContext({ baseURL: origin.origin })),
  );
  const [admin, teacher, student] = await Promise.all(sessions.map((session) => session.newPage()));
  if (!admin || !teacher || !student)
    throw new Error('Could not create all three browser sessions.');
  const pageErrors: string[] = [];
  for (const page of [admin, teacher, student])
    page.on('pageerror', (error) => pageErrors.push(error.message));

  try {
    await signIn(admin, required('BOOTSTRAP_ADMIN_EMAIL'), required('BOOTSTRAP_ADMIN_PASSWORD'));
    await expect(admin.getByRole('heading', { name: 'Đổi mật khẩu' })).toBeVisible();
    await admin.getByLabel('Mật khẩu hiện tại').fill(required('BOOTSTRAP_ADMIN_PASSWORD'));
    await admin.getByLabel('Mật khẩu mới').fill(password);
    await admin.getByRole('button', { name: 'Lưu mật khẩu' }).click();
    await expect(
      admin.getByRole('heading', { name: 'Tổng quan trung tâm', exact: true }),
    ).toBeVisible();
    await admin.goto('/admin/thanh-toan?ho-so=' + enrollment.id);

    await signIn(student, manifest.accounts.student.email, password);
    await expect(student.getByRole('heading', { name: 'Hôm nay' })).toBeVisible();
    const credits = student.getByRole('region', { name: 'Số buổi học' });
    await expect(credits.locator('.balance-main dd')).toHaveText('11');

    const reference = 'UI-' + crypto.randomUUID();
    await admin.getByRole('button', { name: 'Ghi nhận thanh toán' }).click();
    const record = admin.getByRole('dialog', { name: 'Ghi nhận thanh toán' });
    await record.getByLabel('Số tiền (VND)').fill('300000');
    await record.getByLabel('Số buổi').fill('3');
    await record.getByLabel('Mã tham chiếu').fill(reference);
    const keys: string[] = [];
    await admin.route('**/api/v1/payment-records', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      keys.push((await route.request().allHeaders())['idempotency-key'] ?? '');
      if (keys.length > 1) return route.continue();
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      await route.abort('failed');
    });
    await record.getByRole('button', { name: 'Ghi nhận thanh toán' }).click();
    await expect(record.getByRole('alert')).toContainText('Hãy thử lại');
    await record.getByRole('button', { name: 'Ghi nhận thanh toán' }).click();
    await expect(admin.getByText(reference, { exact: true })).toHaveCount(1);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).toBe(keys[1]);
    await admin.getByRole('button', { name: 'Xác nhận thanh toán' }).click();
    const confirm = admin.getByRole('dialog', { name: 'Xác nhận thanh toán' });
    await confirm.getByLabel('Lý do xác nhận').fill('Đã kiểm tra giao dịch demo.');
    await confirm.getByRole('button', { name: 'Xác nhận thanh toán' }).click();
    await expect(
      admin.getByRole('status').filter({ hasText: 'Đã xác nhận thanh toán.' }),
    ).toBeVisible();
    await student.reload();
    await expect(credits.locator('.balance-main dd')).toHaveText('14');

    const dayLabel = new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
    const nextDay = dayLabel.format(new Date(manifest.future_from));
    const openBooking = async (page: Page, date = nextDay) => {
      await page.goto('/student/lich-hoc?dat=1');
      await page.getByRole('button', { name: 'Tuần sau' }).waitFor();
      const day = page.getByRole('button', { name: date, exact: true });
      if ((await day.count()) === 0) await page.getByRole('button', { name: 'Tuần sau' }).click();
      await day.click();
    };
    const stale = await student.context().newPage();
    await Promise.all([openBooking(student), openBooking(stale)]);
    const firstTime = student.locator('.time-grid button').first();
    const slotName = await firstTime.innerText();
    await firstTime.click();
    const booking = student.getByRole('dialog');
    const bookingKeys: string[] = [];
    await student.route('**/api/v1/lessons', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      bookingKeys.push((await route.request().allHeaders())['idempotency-key'] ?? '');
      if (bookingKeys.length > 1) return route.continue();
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      await route.abort('failed');
    });
    await booking.getByRole('button', { name: 'Xác nhận đặt buổi' }).click();
    await expect(booking.getByRole('alert')).toContainText('Hãy thử lại');
    await booking.getByRole('button', { name: 'Xác nhận đặt buổi' }).click();
    await expect(student.getByRole('status').filter({ hasText: 'Đã đặt buổi học.' })).toBeVisible();
    expect(bookingKeys).toHaveLength(2);
    expect(bookingKeys[0]).toBeTruthy();
    expect(bookingKeys[0]).toBe(bookingKeys[1]);
    await student.unroute('**/api/v1/lessons');
    await stale.getByRole('button', { name: slotName, exact: true }).click();
    await stale.getByRole('dialog').getByRole('button', { name: 'Xác nhận đặt buổi' }).click();
    await expect(stale.getByRole('alert')).toContainText('Khung giờ này không còn trống');

    await signIn(teacher, manifest.accounts.teacher.email, password);
    await expect(teacher.getByRole('heading', { name: 'Lịch dạy' })).toBeVisible();
    if (weekStart(dateKey(manifest.future_from)) !== weekStart(dateKey()))
      await teacher.getByRole('button', { name: 'Tuần sau', exact: true }).click();
    await expect(teacher.getByText(new RegExp(slotName + '–'))).toBeVisible();
    await teacher.goto('/teacher/hoc-vien?ho-so=' + enrollment.id);
    await teacher.getByRole('button', { name: 'Công bố lộ trình' }).click();
    await teacher.getByRole('dialog').getByRole('button', { name: 'Công bố lộ trình' }).click();
    await expect(
      teacher.getByRole('status').filter({ hasText: 'Đã công bố lộ trình.' }),
    ).toBeVisible();
    await teacher.getByRole('button', { name: 'Giao bài tập' }).click();
    const assignment = teacher.getByRole('dialog', { name: 'Giao bài tập' });
    const title = 'Viết đoạn giới thiệu bản thân';
    const due = new Date(Date.now() + 8 * 86_400_000 + 7 * 3_600_000).toISOString().slice(0, 16);
    await assignment.getByLabel('Tên bài tập').fill(title);
    await assignment
      .getByLabel('Yêu cầu')
      .fill('Viết 5 câu về sở thích và mục tiêu học tiếng Anh của bạn.');
    await assignment.getByLabel('Hạn nộp').fill(due);
    await assignment.getByRole('button', { name: 'Giao bài tập' }).click();
    await expect(teacher.getByRole('status').filter({ hasText: 'Đã giao bài tập.' })).toBeVisible();

    await student.goto('/student');
    await expect(student.getByRole('link', { name: 'Xem buổi học' })).toBeVisible();
    await expect(student.getByRole('link', { name: new RegExp(title) })).toBeVisible();
    await student.keyboard.press('Tab');
    await expect(student.getByRole('link', { name: 'Đến nội dung chính' })).toBeFocused();
    await student.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    const shots = process.env.FLUENTDUO_WEB_SHOTS;
    for (const width of [1440, 1024, 768, 390, 320]) {
      await student.setViewportSize({ width, height: width >= 768 ? 1024 : 844 });
      const overflow = await student.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, 'Horizontal overflow at ' + width).toBe(false);
      const targetSizes = await student
        .getByRole('navigation', { name: 'Điều hướng chính' })
        .getByRole('link')
        .evaluateAll((links) => links.map((link) => link.getBoundingClientRect().height));
      expect(targetSizes.every((height) => height >= 44)).toBe(true);
      if (shots)
        await student.screenshot({
          path: resolve(shots, 'student-' + width + '.png'),
        });
    }
    if (shots) {
      await admin.screenshot({ path: resolve(shots, 'admin-1440.png') });
      await teacher.screenshot({ path: resolve(shots, 'teacher-1440.png') });
    }
    await student.setViewportSize({ width: 1440, height: 1024 });
    await student.goto('/student/bai-tap');
    await student.getByRole('link', { name: new RegExp(title) }).click();
    await student
      .getByLabel('Nội dung bài làm')
      .fill('I like reading. I am learning to speak confidently.');
    await student.getByRole('button', { name: 'Nộp bài', exact: true }).click();
    await expect(student.getByRole('status').filter({ hasText: 'Đã nộp bài.' })).toContainText(
      'Đã nộp bài.',
    );
    await teacher.getByRole('link', { name: new RegExp(title) }).click();
    await teacher.getByLabel('Điểm (0–100)').fill('84');
    await teacher
      .getByLabel('Nhận xét', { exact: true })
      .fill('Bài viết rõ ý. Hãy bổ sung một ví dụ cụ thể.');
    await teacher.getByRole('button', { name: 'Gửi nhận xét' }).click();
    await expect(teacher.getByRole('status').filter({ hasText: 'Đã lưu điểm' })).toContainText(
      'Đã lưu điểm',
    );
    await student.reload();
    await expect(student.locator('.review-box').getByText('84/100')).toBeVisible();
    await expect(
      student.locator('.review-box').getByText('Bài viết rõ ý. Hãy bổ sung một ví dụ cụ thể.'),
    ).toBeVisible();
    await student.goto('/student/lo-trinh');
    await expect(
      student
        .getByRole('region', { name: 'Nội dung lộ trình', exact: true })
        .getByText('Phiên bản 2', { exact: true }),
    ).toBeVisible();

    await student.goto('/admin');
    await expect(student.getByRole('heading', { name: 'Không mở được trang' })).toBeVisible();
    await student.getByRole('link', { name: 'Về trang chính' }).click();
    await expect(student.getByRole('link', { name: 'Xem buổi học' })).toBeVisible();

    const hour = 3_600_000;
    const lateStart = new Date(Math.ceil(Date.now() / hour) * hour + 3 * hour);
    const availabilityStatus = await teacher.evaluate(
      async (availability) => {
        const token = await fetch('/api/v1/auth/csrf').then((response) => response.json());
        return (
          await fetch('/api/v1/teacher-availabilities', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token.csrf_token },
            body: JSON.stringify(availability),
          })
        ).status;
      },
      {
        teacher_id: manifest.accounts.teacher.id,
        starts_at: lateStart.toISOString(),
        ends_at: new Date(lateStart.getTime() + hour).toISOString(),
      },
    );
    expect(availabilityStatus).toBe(201);
    const lateTime = new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(lateStart);
    await openBooking(student, dayLabel.format(lateStart));
    await student.getByRole('button', { name: lateTime, exact: true }).click();
    await student.getByRole('dialog').getByRole('button', { name: 'Xác nhận đặt buổi' }).click();
    await expect(student.getByRole('status').filter({ hasText: 'Đã đặt buổi học.' })).toBeVisible();
    await student.goto('/student');
    await student.getByRole('link', { name: 'Xem buổi học' }).click();
    await student.getByRole('button', { name: 'Hủy buổi học' }).click();
    const cancel = student.getByRole('dialog', { name: 'Hủy buổi học' });
    await expect(
      cancel.getByText('Nếu hủy lúc này, buổi học sẽ được tính là đã sử dụng.'),
    ).toBeVisible();
    await cancel.getByLabel('Lý do hủy').fill('Cần đổi lịch cá nhân.');
    await cancel.getByRole('button', { name: 'Hủy buổi học' }).click();
    await expect(student.getByRole('status').filter({ hasText: 'Đã hủy buổi học.' })).toBeVisible();
    await student.getByRole('link', { name: 'Hôm nay', exact: true }).click();
    await expect(credits.locator('.balance-main dd')).toHaveText('12');
    await expect(credits.locator('.balance-pair dd').last()).toHaveText('1');

    await student.emulateMedia({ reducedMotion: 'reduce' });
    await student.setViewportSize({ width: 390, height: 844 });
    await expect(student.getByRole('navigation', { name: 'Điều hướng chính' })).toBeVisible();
    const scheduleLink = student.getByRole('link', { name: 'Lịch học', exact: true });
    await scheduleLink.focus();
    await expect(scheduleLink).toBeFocused();
    await student.context().clearCookies();
    await student.keyboard.press('Enter');
    await expect(student.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible();
    await expect(student.getByRole('alert')).toContainText('Phiên đăng nhập đã hết hạn');
    expect(pageErrors).toEqual([]);
  } finally {
    await Promise.all(sessions.map((session) => session.close()));
  }
});
