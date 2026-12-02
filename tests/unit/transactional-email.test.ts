import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { deliverSignupEmail } from '../../apps/api/src/modules/admissions/signup-email';
import { deliverNotificationEmail } from '../../apps/api/src/modules/notifications/notification-email';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import {
  deliverTransactionalEmail,
  dispatchLessonCancelledEmails,
  dispatchLessonScheduledEmails,
  dispatchPaymentConfirmedEmail,
  escapeHtml,
  formatVietnamDateTimeRange,
  formatVnd,
  isDeliverableResendEmail,
  isTransactionalEmailEnabled,
  renderLessonCancelledEmail,
  renderLessonScheduledEmail,
  renderNotificationReminderEmail,
  renderPaymentConfirmedEmail,
  renderSignupVerificationEmail,
  safeHttpsHref,
} from '../../apps/api/src/shared/email/transactional-email';
import type { SqlClient } from '../../apps/api/src/shared/database/database';

function createTestEnv(overrides: Record<string, string | undefined> = {}): AppConfig['env'] {
  const baseSecret = 'a'.repeat(32);
  return new AppConfig({
    NODE_ENV: 'test',
    APP_HOST: '127.0.0.1',
    APP_ORIGIN: 'https://www.fluentduo.tech',
    DATABASE_URL: 'postgresql://localhost:5432/fluentduo_test',
    CSRF_SECRET: baseSecret,
    SIGNUP_EMAIL_TRANSPORT: 'disabled',
    SIGNUP_EMAIL_FROM: 'welcome@mail.fluentduo.tech',
    ...overrides,
  }).env;
}

test('escapeHtml and safeHttpsHref sanitize untrusted content and non-https URLs', () => {
  assert.equal(
    escapeHtml('<script>alert("x")</script> & \'test\''),
    '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;test&#39;',
  );
  assert.equal(safeHttpsHref('javascript:alert(1)'), null);
  assert.equal(safeHttpsHref('http://example.com/meet'), null);
  assert.equal(safeHttpsHref('https://user:pass@meet.google.com/abc-defg-hij'), null);
  assert.equal(
    safeHttpsHref(' https://meet.google.com/abc-defg-hij '),
    'https://meet.google.com/abc-defg-hij',
  );
});

test('isDeliverableResendEmail skips RFC 2606 .invalid demo addresses', () => {
  assert.equal(isDeliverableResendEmail('student@example.invalid'), false);
  assert.equal(isDeliverableResendEmail('STUDENT@DEMO.INVALID'), false);
  assert.equal(isDeliverableResendEmail('not-an-email'), false);
  assert.equal(isDeliverableResendEmail('delivered+tpl@resend.dev'), true);
});

test('formatVietnamDateTimeRange and formatVnd produce stable Vietnamese formatting', () => {
  const formattedRange = formatVietnamDateTimeRange(
    '2026-12-05T07:30:00.000Z',
    '2026-12-05T08:30:00.000Z',
  );
  assert.ok(formattedRange.includes('14:30'));
  assert.ok(formattedRange.includes('15:30'));
  assert.ok(formattedRange.includes('05/12/2026'));

  const money = formatVnd(1_500_000);
  assert.ok(money.includes('1.500.000'));
  assert.ok(money.includes('VNĐ'));
});

test('renderSignupVerificationEmail includes branded HTML, plain text, and escaped CTA link', () => {
  const rendered = renderSignupVerificationEmail({
    verifyUrl: 'https://www.fluentduo.tech/xac-minh-email#token=abc123',
  });
  assert.equal(rendered.subject, 'Xác minh email đăng ký FluentDuo');
  assert.ok(rendered.text.includes('https://www.fluentduo.tech/xac-minh-email#token=abc123'));
  assert.ok(rendered.html.includes('<!doctype html>'));
  assert.ok(rendered.html.includes('#FAF8F5'));
  assert.ok(rendered.html.includes('#B93822'));
  assert.ok(
    rendered.html.includes('href="https://www.fluentduo.tech/xac-minh-email#token=abc123"'),
  );
});

test('renderLessonScheduledEmail escapes user fields, renders Meet CTA when valid, and supports series', () => {
  const single = renderLessonScheduledEmail({
    kind: 'booked',
    recipientRole: 'student',
    recipientName: 'Lan <Admin>',
    counterpartName: 'Co "Mai"',
    courseTitle: 'IELTS Speaking & Writing',
    lessons: [
      {
        startsAt: '2026-12-05T07:30:00.000Z',
        endsAt: '2026-12-05T08:30:00.000Z',
        meetingUrl: 'https://meet.google.com/abc-defg-hij',
      },
    ],
    appOrigin: 'https://www.fluentduo.tech',
  });
  assert.ok(single.html.includes('Lan &lt;Admin&gt;'));
  assert.ok(single.html.includes('Co &quot;Mai&quot;'));
  assert.ok(single.html.includes('IELTS Speaking &amp; Writing'));
  assert.ok(single.html.includes('href="https://meet.google.com/abc-defg-hij"'));
  assert.ok(single.text.includes('https://meet.google.com/abc-defg-hij'));

  const unsafeMeet = renderLessonScheduledEmail({
    kind: 'rescheduled',
    recipientRole: 'teacher',
    recipientName: 'Co Mai',
    counterpartName: 'Minh',
    courseTitle: null,
    lessons: [
      {
        startsAt: '2026-12-06T12:00:00.000Z',
        endsAt: '2026-12-06T13:00:00.000Z',
        meetingUrl: 'javascript:alert(1)',
      },
    ],
    appOrigin: 'https://www.fluentduo.tech',
  });
  assert.ok(!unsafeMeet.html.includes('javascript:alert(1)'));
  assert.ok(unsafeMeet.html.includes('href="https://www.fluentduo.tech/"'));

  const series = renderLessonScheduledEmail({
    kind: 'series',
    recipientRole: 'student',
    recipientName: 'Minh',
    counterpartName: 'Co Mai',
    courseTitle: 'Giao tiep 1-1',
    lessons: [
      {
        startsAt: '2026-12-05T07:30:00.000Z',
        endsAt: '2026-12-05T08:30:00.000Z',
        meetingUrl: 'https://meet.google.com/aaa-bbbb-ccc',
      },
      {
        startsAt: '2026-12-12T07:30:00.000Z',
        endsAt: '2026-12-12T08:30:00.000Z',
        meetingUrl: 'https://meet.google.com/ddd-eeee-fff',
      },
    ],
    appOrigin: 'https://www.fluentduo.tech',
  });
  assert.ok(series.subject.includes('2 buổi học'));
  assert.ok(series.html.includes('https://meet.google.com/aaa-bbbb-ccc'));
  assert.ok(series.html.includes('https://meet.google.com/ddd-eeee-fff'));
});

test('renderLessonCancelledEmail and renderPaymentConfirmedEmail include escaped details and facts', () => {
  const cancelled = renderLessonCancelledEmail({
    recipientRole: 'student',
    recipientName: 'An',
    counterpartName: 'Thay Tuan',
    courseTitle: 'Business English',
    startsAt: '2026-12-07T02:00:00.000Z',
    endsAt: '2026-12-07T03:00:00.000Z',
    reason: 'Thay ban dot xuat <urgent>',
    policy: 'refundable',
    appOrigin: 'https://www.fluentduo.tech',
  });
  assert.ok(cancelled.html.includes('Thay ban dot xuat &lt;urgent&gt;'));
  assert.ok(cancelled.html.includes('Hoàn lại'));
  assert.ok(cancelled.text.includes('Thay ban dot xuat <urgent>'));

  const payment = renderPaymentConfirmedEmail({
    studentName: 'Binh',
    courseTitle: 'IELTS Intensive',
    amountVnd: 2_400_000,
    creditUnits: 8,
    reference: 'WEBHOOK:vietqr_sepay:TX123',
    confirmationSourceLabel: 'Đối soát chuyển khoản tự động',
    appOrigin: 'https://www.fluentduo.tech',
  });
  assert.equal(payment.subject, 'Xác nhận thanh toán học phí FluentDuo');
  assert.ok(payment.html.includes('2.400.000'));
  assert.ok(payment.html.includes('+8 buổi học'));
  assert.ok(payment.html.includes('WEBHOOK:vietqr_sepay:TX123'));
  assert.ok(payment.text.includes('2.400.000'));
});

test('deliverTransactionalEmail skips .invalid addresses and catches Resend errors best-effort', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  let capturedBody: Record<string, unknown> | null = null;
  globalThis.fetch = (async (_url, init) => {
    fetchCalls++;
    capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    return new Response(JSON.stringify({ id: 'email_123' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const resendEnv = createTestEnv({
      SIGNUP_EMAIL_TRANSPORT: 'resend',
      SIGNUP_EMAIL_API_KEY: 'b'.repeat(24),
    });

    const skipped = await deliverTransactionalEmail(resendEnv, {
      idempotencyKey: 'fluentduo/test/skip',
      dedupeKey: 'test:skip',
      to: 'demo@example.invalid',
      subject: 'Skip me',
      text: 'plain',
      html: '<p>html</p>',
    });
    assert.equal(skipped, 'skipped');
    assert.equal(fetchCalls, 0);

    const sent = await deliverTransactionalEmail(resendEnv, {
      idempotencyKey: 'fluentduo/test/send',
      dedupeKey: 'test:send',
      to: 'delivered+unit@resend.dev',
      subject: 'Hello',
      text: 'plain body',
      html: '<p>html body</p>',
    });
    assert.equal(sent, 'sent');
    assert.equal(fetchCalls, 1);
    assert.equal(capturedBody?.['html'], '<p>html body</p>');
    assert.equal(capturedBody?.['text'], 'plain body');

    globalThis.fetch = (async () => new Response('fail', { status: 500 })) as typeof fetch;
    const failed = await deliverTransactionalEmail(resendEnv, {
      idempotencyKey: 'fluentduo/test/fail',
      dedupeKey: 'test:fail',
      to: 'delivered+unit@resend.dev',
      subject: 'Fail best-effort',
      text: 'plain',
      html: '<p>html</p>',
    });
    assert.equal(failed, 'failed');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('deliverSignupEmail and deliverNotificationEmail support local JSON and Resend HTML+text', async () => {
  const localDir = await mkdtemp(join(tmpdir(), 'fluentduo-tx-mail-'));
  const originalFetch = globalThis.fetch;
  try {
    const localEnv = createTestEnv({
      APP_ORIGIN: 'https://127.0.0.1:8443',
      SIGNUP_EMAIL_TRANSPORT: 'local',
      SIGNUP_EMAIL_LOCAL_DIR: localDir,
    });

    await deliverSignupEmail(localEnv, {
      admissionId: 'adm-1',
      to: 'student@example.com',
      token: 'tok-123',
      deliveryKey: 'del-1',
    });

    await deliverNotificationEmail(localEnv, {
      notificationId: 'notif-1',
      dedupeKey: 'lesson:1:reminder:24h:u1',
      to: 'student@example.com',
      subject: 'Nhắc lịch học',
      text: 'Buổi học bắt đầu lúc 15:00 ngày 15/11/2026.',
    });

    const files = (await readdir(localDir)).sort();
    assert.deepEqual(files, ['adm-1.json', 'notification-notif-1.json']);

    const signupJson = JSON.parse(await readFile(join(localDir, 'adm-1.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    assert.equal(signupJson.to, 'student@example.com');
    assert.ok(String(signupJson.link).includes('#token=tok-123'));
    assert.ok(String(signupJson.html).includes('#B93822'));

    const notifJson = JSON.parse(
      await readFile(join(localDir, 'notification-notif-1.json'), 'utf8'),
    ) as Record<string, unknown>;
    assert.equal(notifJson.dedupe_key, 'lesson:1:reminder:24h:u1');
    assert.ok(String(notifJson.text).includes('15:00'));
    assert.ok(String(notifJson.html).includes('Nhắc lịch học'));

    const renderedNotif = renderNotificationReminderEmail({
      title: 'Nhắc lịch học',
      body: 'Buổi học bắt đầu lúc 15:00 ngày 15/11/2026.',
      appOrigin: 'https://www.fluentduo.tech',
    });
    assert.ok(renderedNotif.html.includes('15:00'));

    const resendEnv = createTestEnv({
      SIGNUP_EMAIL_TRANSPORT: 'resend',
      SIGNUP_EMAIL_API_KEY: 'b'.repeat(24),
    });
    globalThis.fetch = (async () => new Response('down', { status: 503 })) as typeof fetch;
    await assert.rejects(
      () =>
        deliverSignupEmail(resendEnv, {
          admissionId: 'adm-2',
          to: 'delivered+signup@resend.dev',
          token: 'tok-456',
          deliveryKey: 'del-2',
        }),
      (err: unknown) => (err as { code?: string }).code === 'SIGNUP_EMAIL_UNAVAILABLE',
    );
  } finally {
    globalThis.fetch = originalFetch;
    await rm(localDir, { recursive: true, force: true });
  }
});

test('post-commit dispatch helpers fan out student/teacher emails, skip disabled/missing, and handle Resend .invalid', async () => {
  assert.equal(isTransactionalEmailEnabled(undefined), false);
  assert.equal(
    isTransactionalEmailEnabled(
      new AppConfig({
        NODE_ENV: 'test',
        APP_HOST: '127.0.0.1',
        APP_ORIGIN: 'https://www.fluentduo.tech',
        DATABASE_URL: 'postgresql://localhost:5432/fluentduo_test',
        CSRF_SECRET: 'a'.repeat(32),
        SIGNUP_EMAIL_TRANSPORT: 'disabled',
      }),
    ),
    false,
  );

  const localDir = await mkdtemp(join(tmpdir(), 'fluentduo-dispatch-mail-'));
  const originalFetch = globalThis.fetch;
  try {
    const localEnv = createTestEnv({
      APP_ORIGIN: 'https://127.0.0.1:8443',
      SIGNUP_EMAIL_TRANSPORT: 'local',
      SIGNUP_EMAIL_LOCAL_DIR: localDir,
    });

    await dispatchLessonScheduledEmails(localEnv, {
      kind: 'booked',
      targetId: 'lesson-42',
      participants: {
        teacherName: 'Co Mai',
        teacherEmail: 'teacher@example.com',
        studentName: 'Hoc vien An',
        studentEmail: 'student@example.com',
        courseTitle: 'Speaking 1-1',
      },
      lessons: [
        {
          startsAt: '2026-12-10T07:00:00.000Z',
          endsAt: '2026-12-10T08:00:00.000Z',
          meetingUrl: 'https://meet.google.com/xyz-abcd-efg',
        },
      ],
    });

    await dispatchLessonCancelledEmails(localEnv, {
      lessonId: 'lesson-42',
      participants: {
        teacherName: 'Co Mai',
        teacherEmail: 'teacher@example.com',
        studentName: 'Hoc vien An',
        studentEmail: 'student@example.com',
        courseTitle: 'Speaking 1-1',
      },
      startsAt: '2026-12-10T07:00:00.000Z',
      endsAt: '2026-12-10T08:00:00.000Z',
      reason: 'Thay doi lich ca nhan',
      policy: 'refundable',
    });

    const mockDb = {
      async query() {
        return {
          rows: [
            {
              studentId: 'stu-1',
              studentName: 'Hoc vien An',
              studentEmail: 'student@example.com',
              courseTitle: 'Speaking 1-1',
            },
          ],
        };
      },
    } as unknown as SqlClient;

    await dispatchPaymentConfirmedEmail(mockDb, localEnv, {
      paymentId: 'pay-42',
      enrollmentId: 'enr-42',
      amountVnd: 1_200_000,
      creditUnits: 4,
      reference: 'WEBHOOK:vietqr_sepay:TX42',
      confirmationSourceLabel: 'Đối soát chuyển khoản tự động',
    });

    // Missing recipient must not throw
    const emptyDb = {
      async query() {
        return { rows: [] };
      },
    } as unknown as SqlClient;
    await dispatchPaymentConfirmedEmail(emptyDb, localEnv, {
      paymentId: 'pay-missing',
      enrollmentId: 'enr-missing',
      amountVnd: 500_000,
      creditUnits: 2,
      confirmationSourceLabel: 'Thanh toán thẻ Sandbox',
    });

    const files = (await readdir(localDir)).filter((name) => name.endsWith('.json'));
    assert.equal(files.length, 5);
    const parsed = await Promise.all(
      files.map(
        async (file) =>
          JSON.parse(await readFile(join(localDir, file), 'utf8')) as {
            dedupe_key: string;
            to: string;
            html: string;
          },
      ),
    );
    assert.ok(
      parsed.some(
        (m) =>
          m.dedupe_key === 'lesson:lesson-42:booked:email:student' &&
          m.html.includes('meet.google.com/xyz-abcd-efg'),
      ),
    );
    assert.ok(
      parsed.some(
        (m) =>
          m.dedupe_key === 'lesson:lesson-42:booked:email:teacher' &&
          m.to === 'teacher@example.com',
      ),
    );
    assert.ok(
      parsed.some(
        (m) =>
          m.dedupe_key === 'lesson:lesson-42:cancelled:email:student' &&
          m.html.includes('Thay doi lich ca nhan'),
      ),
    );
    assert.ok(
      parsed.some(
        (m) => m.dedupe_key === 'payment:pay-42:confirmed:email' && m.html.includes('1.200.000'),
      ),
    );

    // Resend mode: skips .invalid teacher email, sends only valid student email
    const sentRecipients: string[] = [];
    globalThis.fetch = (async (_url, init) => {
      const payload = JSON.parse(String(init?.body ?? '{}')) as { to: string };
      sentRecipients.push(payload.to);
      return new Response(JSON.stringify({ id: 'em_1' }), { status: 200 });
    }) as typeof fetch;

    const resendEnv = createTestEnv({
      SIGNUP_EMAIL_TRANSPORT: 'resend',
      SIGNUP_EMAIL_API_KEY: 'b'.repeat(24),
    });
    await dispatchLessonScheduledEmails(resendEnv, {
      kind: 'rescheduled',
      targetId: 'lesson-99',
      participants: {
        teacherName: 'Demo Teacher',
        teacherEmail: 'demo.teacher@example.invalid',
        studentName: 'Real Student',
        studentEmail: 'delivered+resched@resend.dev',
        courseTitle: null,
      },
      lessons: [
        {
          startsAt: '2026-12-11T09:00:00.000Z',
          endsAt: '2026-12-11T10:00:00.000Z',
          meetingUrl: null,
        },
      ],
    });
    assert.deepEqual(sentRecipients, ['delivered+resched@resend.dev']);
  } finally {
    globalThis.fetch = originalFetch;
    await rm(localDir, { recursive: true, force: true });
  }
});
