import { writeFile, mkdir } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { Client } from 'pg';
import { spawnSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Output } from '../src/api';
import { learningFixture, required, signIn, write } from './learning-fixture';
import type { Lesson } from '../src/api';
let fixture: Awaited<ReturnType<typeof learningFixture>>;
let now: number;
async function clock(time: number) {
  const path = resolve(required('FLUENTDUO_QA_CLOCK'));
  if (
    dirname(path) !== resolve(import.meta.dirname, '../../../.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(path))
  )
    throw new Error('Dedicated QA clock required');
  await writeFile(path, new Date(time).toISOString());
}
test.beforeEach(async ({ browser, baseURL }) => {
  now = Date.now();
  await clock(now);
  fixture = await learningFixture(browser, baseURL);
});
type Notification = Output<'/api/v1/notifications'>['items'][number];
async function notificationDb() {
  const database = new URL(required('MIGRATOR_DATABASE_URL'));
  if (
    !['127.0.0.1', 'localhost'].includes(database.hostname) ||
    !/^\/fluentduo_phase5web_\d+_demo$/.test(database.pathname) ||
    process.env.ALLOW_HANDOVER_JOURNEY !== 'true'
  )
    throw new Error('Isolated notification demo required');
  const client = new Client({ connectionString: database.href });
  await client.connect();
  return client;
}
async function seedMessages(userId: string, count: number, readFirst = 0) {
  const client = await notificationDb();
  const ids: string[] = [];
  try {
    for (let i = 0; i < count; i++) {
      const id = crypto.randomUUID();
      ids.push(id);
      await client.query(
        'INSERT INTO notifications(id,user_id,lesson_id,dedupe_key,title,body,due_at,status,delivered_at,created_at,read_at) VALUES($1,$2,NULL,$3,$4,$5,$6,$8,$6,$7,$9)',
        [
          id,
          userId,
          'qa-notification:' + id,
          'Thông tin hồ sơ học ' + (i + 1),
          'Bạn có thể xem lộ trình và kết quả đã công bố trong hồ sơ học.',
          new Date(now),
          new Date(now - i * 1000),
          i < readFirst ? 'read' : 'delivered',
          i < readFirst ? new Date(now) : null,
        ],
      );
    }
  } finally {
    await client.end();
  }
  return ids;
}
test('each role opens its own notification page and the learner marks a real message read after server confirmation', async ({
  page,
  browser,
}) => {
  const ids = await seedMessages(fixture.student.id, 1);
  await signIn(page, fixture.student);
  await expect(page.getByRole('link', { name: 'Thông báo', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Thông báo', exact: true }).click();
  await expect(page).toHaveURL(/\/student\/thong-bao$/);
  await expect(page.getByRole('heading', { name: 'Thông báo', exact: true })).toBeVisible();
  await expect(page.getByText('Chưa đọc', { exact: true })).toBeVisible();
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/notifications/*/reads', async (route) => {
    await gate;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).click();
  try {
    await expect(page.getByRole('button', { name: 'Đang lưu…', exact: true })).toBeDisabled();
    await expect(page.getByText('Chưa đọc', { exact: true })).toBeVisible();
    await expect(page.getByText('Đã đọc', { exact: true })).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.getByText('Đã đọc', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Đã đọc', { exact: true })).toBeVisible();
  const readFolder = resolve(import.meta.dirname, '../../../docs/design/phase8-qa');
  await mkdir(readFolder, { recursive: true });
  await page.screenshot({ path: resolve(readFolder, 'student-read-1440.png'), fullPage: true });
  const saved = (await (await page.request.get('/api/v1/notifications')).json()) as {
    items: Notification[];
  };
  expect(saved.items.find((row) => row.id === ids[0])).toBeDefined();
  expect(saved.items.find((row) => row.id === ids[0])?.read_at).not.toBeNull();
  for (const [role, account] of [
    ['teacher', fixture.teacher],
    ['admin', fixture.admin],
  ] as const) {
    const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
    try {
      const actor = await context.newPage();
      await signIn(actor, account);
      await actor.goto('/' + role + '/thong-bao');
      await expect(actor.getByText('Bạn chưa có thông báo.', { exact: true })).toBeVisible();
    } finally {
      await context.close();
    }
  }
});

test('the unread total spans pages and foreign notifications and cursors stay private', async ({
  page,
  browser,
}) => {
  const ids = await seedMessages(fixture.student.id, 25, 20);
  const teacherIds = await seedMessages(fixture.teacher.id, 1);
  await signIn(page, fixture.student);
  await page.goto('/student/thong-bao');
  await expect(page.getByRole('listitem')).toHaveCount(20);
  await expect(page.getByText('Đã đọc', { exact: true })).toHaveCount(20);
  await expect(page.getByRole('button', { name: 'Đánh dấu đã đọc', exact: true })).toHaveCount(0);
  const bell = page.getByRole('link', { name: 'Thông báo', exact: true });
  await expect(bell).toHaveAccessibleDescription('5 thông báo chưa đọc');
  await page.getByRole('button', { name: 'Trang sau', exact: true }).click();
  await expect(page.getByRole('listitem')).toHaveCount(5);
  await expect(page.getByText('Chưa đọc', { exact: true })).toHaveCount(5);
  await expect(bell).toHaveAccessibleDescription('5 thông báo chưa đọc');
  await expect(page.locator('#notifications-title')).toBeFocused();
  const cursor = new URL(page.url()).searchParams.get('sau');
  expect(cursor).toBeTruthy();
  await page.reload();
  await expect(page.getByRole('listitem')).toHaveCount(5);
  await page.getByRole('button', { name: 'Về trang đầu', exact: true }).click();
  await expect(page.getByRole('listitem')).toHaveCount(20);
  expect((await write(page, '/notifications/' + teacherIds[0] + '/reads', {})).status()).toBe(404);
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const actor = await context.newPage();
    await signIn(actor, fixture.teacher);
    const own = (await (await actor.request.get('/api/v1/notifications')).json()) as {
      items: Notification[];
    };
    expect(own.items.map((row) => row.id)).toEqual(teacherIds);
    expect((await write(actor, '/notifications/' + ids[0] + '/reads', {})).status()).toBe(404);
    await actor.goto('/teacher/thong-bao?sau=' + encodeURIComponent(cursor ?? ''));
    await expect(actor.getByRole('alert')).toBeVisible();
    await actor.getByRole('button', { name: 'Về trang đầu', exact: true }).click();
    await expect(actor.getByRole('listitem')).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test('lost and unsent read responses stay unconfirmed until reloaded, and an explicit retry preserves read_at', async ({
  page,
}) => {
  const ids = await seedMessages(fixture.student.id, 3);
  await signIn(page, fixture.student);
  await page.goto('/student/thong-bao');
  const bell = page.getByRole('link', { name: 'Thông báo', exact: true });
  await expect(bell).toHaveAccessibleDescription('3 thông báo chưa đọc');
  let attempts = 0;
  await page.route('**/api/v1/notifications/*/reads', async (route) => {
    attempts++;
    if (attempts === 1 || attempts === 3) {
      expect((await route.fetch()).status()).toBe(204);
      return route.abort('failed');
    }
    if (attempts === 4) return route.abort('failed');
    return route.continue();
  });
  const first = page.getByRole('listitem', { name: 'Thông tin hồ sơ học 1', exact: true });
  await first.getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'Chưa xác nhận được trạng thái đã đọc. Tải lại thông báo để kiểm tra trước khi thử lại.',
  );
  await expect(first.getByRole('alert')).toBeVisible();
  await expect(first.getByText('Chưa đọc', { exact: true })).toBeVisible();
  const saved = (await (await page.request.get('/api/v1/notifications')).json()) as {
    items: Notification[];
  };
  const stamp = saved.items.find((row) => row.id === ids[0])?.read_at;
  expect(stamp).toBeTruthy();
  await clock(now + 60000);
  await first.getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).click();
  await expect(first.getByText('Đã đọc', { exact: true })).toBeVisible();
  await expect(first.getByRole('heading')).toBeFocused();
  const retried = (await (await page.request.get('/api/v1/notifications')).json()) as {
    items: Notification[];
  };
  expect(retried.items.find((row) => row.id === ids[0])?.read_at).toBe(stamp);
  await expect(bell).toHaveAccessibleDescription('2 thông báo chưa đọc');
  const second = page.getByRole('listitem', { name: 'Thông tin hồ sơ học 2', exact: true });
  await second.getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).click();
  await expect(second.getByRole('alert')).toBeVisible();
  await expect(second.getByText('Chưa đọc', { exact: true })).toBeVisible();
  await second.getByRole('button', { name: 'Kiểm tra trạng thái', exact: true }).click();
  await expect(second.getByText('Đã đọc', { exact: true })).toBeVisible();
  await expect(second.getByRole('heading')).toBeFocused();
  await expect(bell).toHaveAccessibleDescription('1 thông báo chưa đọc');

  const third = page.getByRole('listitem', { name: 'Thông tin hồ sơ học 3', exact: true });
  await third.getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).click();
  await expect(third.getByRole('alert')).toBeVisible();
  await expect(third.getByText('Chưa đọc', { exact: true })).toBeVisible();
  await third.getByRole('button', { name: 'Kiểm tra trạng thái', exact: true }).click();
  await expect(third.getByText('Chưa đọc', { exact: true })).toBeVisible();
  await expect(third.getByRole('heading')).toBeFocused();
  await expect(bell).toHaveAccessibleDescription('1 thông báo chưa đọc');
  await third.getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).click();
  await expect(third.getByText('Đã đọc', { exact: true })).toBeVisible();
  await expect(bell).not.toHaveAttribute('aria-describedby', /unread-notification-count/);
  expect(attempts).toBe(5);
});

test('read errors retry with focus and an expired session leaves the notification page', async ({
  page,
}) => {
  await signIn(page, fixture.student);
  let fails = true;
  await page.route('**/api/v1/notifications?*', (route) =>
    fails
      ? route.fulfill({
          status: 503,
          contentType: 'application/problem+json',
          body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE' }),
        })
      : route.continue(),
  );
  await page.goto('/student/thong-bao');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.setViewportSize({ width: 320, height: 844 });
  const stateFolder = resolve(import.meta.dirname, '../../../docs/design/phase8-qa');
  await mkdir(stateFolder, { recursive: true });
  await page.screenshot({ path: resolve(stateFolder, 'student-error-320.png'), fullPage: true });
  fails = false;
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(page.getByText('Bạn chưa có thông báo.', { exact: true })).toBeVisible();
  await expect(page.locator('#notifications-title')).toBeFocused();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.screenshot({ path: resolve(stateFolder, 'student-empty-320.png'), fullPage: true });
  await page.context().clearCookies();
  await page.getByRole('button', { name: 'Tải lại thông báo', exact: true }).click();
  await expect(page).toHaveURL(/\/dang-nhap/);
  await expect(page.getByRole('alert')).toHaveText(/Phiên đăng nhập đã hết hạn/);
});

async function runWorker() {
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'tests/browser/reminder-worker.ts'],
    {
      cwd: resolve(import.meta.dirname, '../../..'),
      env: process.env,
      windowsHide: true,
      encoding: 'utf8',
    },
  );
  expect(result.status, result.stderr).toBe(0);
}
async function book(page: Page, offset: number) {
  const starts_at = new Date(now + offset * 3600000).toISOString();
  const available = await write(page, '/teacher-availabilities', {
    teacher_id: fixture.outsider.id,
    starts_at,
    ends_at: new Date(Date.parse(starts_at) + 3600000).toISOString(),
  });
  expect(available.status()).toBe(201);
  const availability = (await available.json()) as { id: string };
  const response = await write(page, '/lessons', {
    enrollment_id: fixture.enrollmentId,
    availability_id: availability.id,
    starts_at,
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as Lesson;
}
async function reminders(lessonId: string) {
  const client = await notificationDb();
  try {
    return (
      await client.query<{
        id: string;
        user_id: string;
        due_at: Date;
        status: string;
        delivered_at: Date | null;
      }>(
        "SELECT id,user_id,due_at,status,delivered_at FROM notifications WHERE lesson_id=$1 AND dedupe_key LIKE 'lesson:%:reminder:%' ORDER BY user_id",
        [lessonId],
      )
    ).rows;
  } finally {
    await client.end();
  }
}
test('real lesson reminders honor due time, actual teacher, cancellation and completion without redelivery', async ({
  page,
  browser,
}) => {
  await signIn(page, fixture.admin);
  const payment = await write(page, '/payment-records', {
    enrollment_id: fixture.enrollmentId,
    amount_vnd: 900000,
    credit_units: 3,
    method: 'cash',
    reference: crypto.randomUUID(),
  });
  expect(payment.status()).toBe(201);
  const paid = (await payment.json()) as { id: string; version: number };
  expect(
    (
      await write(page, '/payment-records/' + paid.id + '/confirmations', {
        version: paid.version,
        reason: 'Đã nhận học phí.',
      })
    ).status(),
  ).toBe(200);
  const first = await book(page, 3),
    cancelled = await book(page, 6),
    completed = await book(page, 9);
  const scheduled = await reminders(first.id);
  expect(scheduled.map((row) => row.user_id).sort()).toEqual(
    [fixture.student.id, fixture.outsider.id].sort(),
  );
  expect(
    scheduled.every(
      (row) =>
        row.status === 'pending' &&
        row.due_at.toISOString() === new Date(now + 2 * 3600000).toISOString(),
    ),
  ).toBe(true);
  expect(
    (
      await write(page, '/lessons/' + cancelled.id + '/cancellations', {
        version: cancelled.version,
        reason: 'Đổi lịch học.',
        accept_late_charge: true,
      })
    ).status(),
  ).toBe(200);
  await clock(now + 2 * 3600000 - 1);
  await runWorker();
  expect((await reminders(first.id)).every((row) => row.status === 'pending')).toBe(true);
  await clock(now + 2 * 3600000);
  await runWorker();
  const delivered = await reminders(first.id);
  expect(delivered.every((row) => row.status === 'delivered')).toBe(true);
  expect((await reminders(cancelled.id)).every((row) => row.status === 'cancelled')).toBe(true);
  const learnerContext = await browser.newContext({ baseURL: required('APP_ORIGIN') }),
    teacherContext = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await learnerContext.newPage(),
      teacher = await teacherContext.newPage();
    await signIn(learner, fixture.student);
    await signIn(teacher, fixture.outsider);
    await learner.goto('/student/thong-bao');
    await teacher.goto('/teacher/thong-bao');
    const learnerReminder = learner
      .getByRole('listitem')
      .filter({ has: learner.getByRole('heading', { name: 'Nhắc lịch học', exact: true }) });
    const teacherReminder = teacher
      .getByRole('listitem')
      .filter({ has: teacher.getByRole('heading', { name: 'Nhắc lịch học', exact: true }) });
    await expect(
      learner.getByRole('heading', { name: 'Nhắc lịch học', exact: true }),
    ).toBeVisible();
    await expect(
      learner.getByRole('heading', { name: 'Đã xác nhận học phí', exact: true }),
    ).toBeVisible();
    await expect(
      learner.getByRole('heading', { name: 'Buổi học mới đã được đặt', exact: true }).first(),
    ).toBeVisible();
    await expect(
      learner.getByRole('link', { name: 'Thông báo', exact: true }),
    ).toHaveAccessibleDescription(/^[1-9]\d* thông báo chưa đọc$/);
    await expect(
      teacher.getByRole('heading', { name: 'Nhắc lịch học', exact: true }),
    ).toBeVisible();
    await expect(
      teacher.getByRole('heading', { name: 'Buổi học mới đã được đặt', exact: true }).first(),
    ).toBeVisible();
    await expect(
      teacher.getByRole('heading', { name: 'Buổi học đã bị hủy', exact: true }).first(),
    ).toBeVisible();
    await learnerReminder.getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).click();
    await expect(learnerReminder.getByText('Đã đọc', { exact: true })).toBeVisible();
    await teacher.reload();
    await expect(teacherReminder.getByText('Chưa đọc', { exact: true })).toBeVisible();
    expect(
      (
        await write(page, '/lessons/' + first.id + '/cancellations', {
          version: first.version,
          reason: 'Không thể tham gia buổi này.',
          accept_late_charge: true,
        })
      ).status(),
    ).toBe(200);
    await learnerReminder.getByRole('link', { name: 'Xem buổi học', exact: true }).click();
    await expect(learner.getByText('Đã hủy', { exact: true })).toBeVisible();
    await expect(
      learner.getByRole('link', { name: 'Mở liên kết buổi học', exact: true }),
    ).toHaveCount(0);
    await clock(now + 10 * 3600000);
    expect(
      (
        await write(teacher, '/lessons/' + completed.id + '/completions', {
          version: completed.version,
          attendance: 'attended',
          summary: 'Đã luyện trao đổi ý kiến.',
        })
      ).status(),
    ).toBe(200);
    expect((await reminders(completed.id)).every((row) => row.status === 'cancelled')).toBe(true);
    await runWorker();
    await runWorker();
    expect((await reminders(completed.id)).every((row) => row.status === 'cancelled')).toBe(true);
    const after = await reminders(first.id);
    expect(after.map((row) => row.delivered_at?.toISOString())).toEqual(
      delivered.map((row) => row.delivered_at?.toISOString()),
    );
    await learner.goto('/student/thong-bao');
    await expect(learnerReminder).toHaveCount(1);
    await expect(learnerReminder.getByText('Đã đọc', { exact: true })).toBeVisible();
    await expect(
      learner.getByRole('heading', { name: 'Buổi học đã bị hủy', exact: true }),
    ).toHaveCount(2);
    await expect(
      learner.getByRole('heading', { name: 'Buổi học đã hoàn thành', exact: true }),
    ).toBeVisible();
  } finally {
    await learnerContext.close();
    await teacherContext.close();
  }
});

test('the shared header and notification states fit five widths with keyboard focus and reduced motion', async ({
  browser,
}) => {
  await seedMessages(fixture.student.id, 2);
  await seedMessages(fixture.teacher.id, 1);
  await seedMessages(fixture.admin.id, 1);
  const client = await notificationDb();
  try {
    await client.query('UPDATE notifications SET title=$2,body=$3 WHERE user_id=$1', [
      fixture.student.id,
      'Nhắc lịch trao đổi về mục tiêu học tập và nội dung cần luyện thêm sau buổi học',
      'Giáo viên đã lưu thông tin trong hồ sơ học. Bạn có thể mở hồ sơ để xem lại mục tiêu và nội dung của từng buổi.\n'
        .repeat(4)
        .trim(),
    ]);
  } finally {
    await client.end();
  }
  const folder = resolve(import.meta.dirname, '../../../docs/design/phase8-qa');
  await mkdir(folder, { recursive: true });
  for (const [role, account] of [
    ['student', fixture.student],
    ['teacher', fixture.teacher],
    ['admin', fixture.admin],
  ] as const) {
    const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
    try {
      const actor = await context.newPage();
      await signIn(actor, account);
      await actor.emulateMedia({ reducedMotion: 'reduce' });
      for (const width of [1440, 1024, 768, 390, 320]) {
        await actor.setViewportSize({ width, height: width <= 390 ? 844 : 1024 });
        await actor.goto('/' + role + '/thong-bao');
        expect(
          await actor
            .locator('.notification-unread')
            .first()
            .evaluate(
              (element) =>
                getComputedStyle(element).color ===
                getComputedStyle(document.querySelector('.page-heading h1') as HTMLElement).color,
            ),
        ).toBe(true);
        await expect(actor.getByRole('listitem')).toHaveCount(role === 'student' ? 2 : 1);
        expect(
          await actor.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          ),
        ).toBe(true);
        const bell = actor.getByRole('link', { name: 'Thông báo', exact: true });
        await expect(bell).toHaveAttribute('aria-current', 'page');
        expect(
          await bell.evaluate(
            (element) =>
              element.getBoundingClientRect().width >= 44 &&
              element.getBoundingClientRect().height >= 44,
          ),
        ).toBe(true);
        expect(
          await actor.locator('.shell-actions').evaluate((element) => {
            const bounds = element.getBoundingClientRect();
            return bounds.right <= innerWidth && bounds.left >= 0;
          }),
        ).toBe(true);
        await bell.focus();
        await actor.keyboard.press('Tab');
        await expect(
          actor.getByLabel(
            'Tài khoản ' +
              (role === 'student'
                ? 'Nguyễn Hà'
                : role === 'teacher'
                  ? 'Trần Lan'
                  : 'Quản trị kiểm thử'),
            { exact: true },
          ),
        ).toBeFocused();
        await actor.keyboard.press('Enter');
        await expect(actor.getByRole('button', { name: 'Đăng xuất', exact: true })).toBeVisible();
        await actor.keyboard.press('Escape');
        await expect(actor.getByRole('button', { name: 'Đăng xuất', exact: true })).toHaveCount(0);
        const mark = actor.getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).last();
        await mark.focus();
        expect(
          await mark.evaluate((element) => {
            const bounds = element.getBoundingClientRect();
            const dock = document.querySelector('.nav-dock')?.getBoundingClientRect();
            return (
              bounds.top >= 0 &&
              bounds.bottom <=
                Math.min(innerHeight, dock && dock.top > innerHeight / 2 ? dock.top : innerHeight)
            );
          }),
        ).toBe(true);
        expect(
          await mark.evaluate((element) => getComputedStyle(element).transitionDuration),
        ).toMatch(/^0(?:s|ms)(?:, 0(?:s|ms))*$/);
        await actor.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
        await actor.screenshot({
          path: resolve(folder, role + '-notifications-' + width + '.png'),
          fullPage: true,
        });
      }
    } finally {
      await context.close();
    }
  }
});
