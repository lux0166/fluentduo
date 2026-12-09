import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { test } from 'node:test';
import { registerPushServiceWorker } from '../src/notification-preferences-card';
import { prependLiveNotification, resolveNotificationDeepLink } from '../src/notifications-utils';
import {
  applyChatReadReceipt,
  chatAttachmentUrls,
  formatUnreadBadgeCount,
} from '../src/chat-workspace';

test('M-P1-06: apps/web/public/sw.js handles push payload display, safe action_url sanitization, and notificationclick focus/open', async () => {
  const candidate = path.join(process.cwd(), 'apps', 'web', 'public', 'sw.js');
  const swPath = existsSync(candidate) ? candidate : path.join(process.cwd(), 'public', 'sw.js');
  assert.ok(existsSync(swPath), `Expected Service Worker at ${swPath}`);
  const source = readFileSync(swPath, 'utf8');

  const listeners = new Map<string, (event: unknown) => void>();
  const shown: Array<{ title: string; options: Record<string, unknown> }> = [];
  const openedUrls: string[] = [];
  let focusedClient = false;
  let navigatedUrl = '';

  const swSelf = {
    location: { origin: 'https://fluentduo.vn' },
    skipWaiting: () => Promise.resolve(),
    registration: {
      showNotification: async (title: string, options: Record<string, unknown>) => {
        shown.push({ title, options });
      },
    },
    clients: {
      claim: () => Promise.resolve(),
      matchAll: async () => [
        {
          url: 'https://fluentduo.vn/student',
          focus: async () => {
            focusedClient = true;
          },
          navigate: async (url: string) => {
            navigatedUrl = url;
          },
        },
      ],
      openWindow: async (url: string) => {
        openedUrls.push(url);
      },
    },
    addEventListener: (name: string, fn: (event: unknown) => void) => {
      listeners.set(name, fn);
    },
  };

  vm.runInNewContext(source, { self: swSelf, URL, Promise });
  assert.ok(listeners.has('push'), 'sw.js must listen for push');
  assert.ok(listeners.has('notificationclick'), 'sw.js must listen for notificationclick');

  // 1. Valid relative action_url
  let pushDone: Promise<unknown> = Promise.resolve();
  listeners.get('push')?.({
    data: {
      json: () => ({
        title: 'Phòng học sắp mở',
        body: 'Còn 15 phút nữa đến giờ học.',
        url: '/student/lop-hoc/lesson-123',
        tag: 'lesson-123',
      }),
    },
    waitUntil: (p: Promise<unknown>) => {
      pushDone = p;
    },
  });
  await pushDone;
  assert.equal(shown.length, 1);
  assert.equal(shown[0]?.title, 'Phòng học sắp mở');
  assert.equal(
    (shown[0]?.options.data as { action_url?: string })?.action_url,
    '/student/lop-hoc/lesson-123',
  );

  // 2. Malicious external URL must be sanitized back to '/'
  let unsafeDone: Promise<unknown> = Promise.resolve();
  listeners.get('push')?.({
    data: {
      json: () => ({
        title: 'Test',
        body: 'Body',
        url: 'https://evil.example/phish',
      }),
    },
    waitUntil: (p: Promise<unknown>) => {
      unsafeDone = p;
    },
  });
  await unsafeDone;
  assert.equal((shown[1]?.options.data as { action_url?: string })?.action_url, '/');

  // 3. notificationclick focuses existing same-origin client and navigates to action_url
  let closed = false;
  let clickDone: Promise<unknown> = Promise.resolve();
  listeners.get('notificationclick')?.({
    notification: {
      data: { action_url: '/student/lop-hoc/lesson-123' },
      close: () => {
        closed = true;
      },
    },
    waitUntil: (p: Promise<unknown>) => {
      clickDone = p;
    },
  });
  await clickDone;
  assert.equal(closed, true);
  assert.equal(focusedClient, true);
  assert.equal(navigatedUrl, 'https://fluentduo.vn/student/lop-hoc/lesson-123');
  assert.equal(openedUrls.length, 0);
});

test('M-P1-06: registerPushServiceWorker registers /sw.js explicitly and times out instead of hanging', async () => {
  const registered: Array<{ url: string; scope?: string }> = [];
  const fakeReg = { pushManager: {} } as unknown as ServiceWorkerRegistration;

  const ok = await registerPushServiceWorker(
    {
      register: async (url: string, opts?: RegistrationOptions) => {
        registered.push({ url, ...(opts?.scope !== undefined ? { scope: opts.scope } : {}) });
        return fakeReg;
      },
      ready: Promise.resolve(fakeReg),
    } as unknown as ServiceWorkerContainer,
    200,
  );
  assert.equal(ok, fakeReg);
  assert.deepEqual(registered, [{ url: '/sw.js', scope: '/' }]);

  // Hanging ready promise must reject cleanly after timeout rather than hanging forever
  await assert.rejects(
    () =>
      registerPushServiceWorker(
        {
          register: async () => fakeReg,
          ready: new Promise<ServiceWorkerRegistration>(() => undefined),
        } as unknown as ServiceWorkerContainer,
        30,
      ),
    /SW_READY_TIMEOUT/,
  );
});

test('M-P1-09 & M-P2-14: resolveNotificationDeepLink maps role-scoped action_url safely and prependLiveNotification deduplicates', () => {
  assert.deepEqual(
    resolveNotificationDeepLink(
      {
        action_url: '/student/lop-hoc/l-1',
        lesson_id: 'l-1',
        entity_type: 'lesson',
      },
      'student',
    ),
    { to: '/student/lop-hoc/l-1', label: 'Vào phòng học' },
  );

  // Backend sometimes emits unprefixed /tin-nhan?thread=... -> normalize with role prefix
  assert.deepEqual(
    resolveNotificationDeepLink(
      {
        action_url: '/tin-nhan?thread=thr-1',
        lesson_id: null,
        entity_type: 'chat_thread',
      },
      'teacher',
    ),
    { to: '/teacher/tin-nhan?thread=thr-1', label: 'Xem tin nhắn' },
  );

  // Reject unsafe protocol-relative or external URLs
  assert.equal(
    resolveNotificationDeepLink(
      {
        action_url: '//evil.example/x',
        lesson_id: null,
        entity_type: null,
      },
      'student',
    ),
    null,
  );

  const initial = [
    {
      id: 'n-1',
      lesson_id: null,
      title: 'Cũ',
      body: 'Nội dung cũ',
      due_at: '2026-12-09T10:00:00Z',
      status: 'delivered' as const,
      delivered_at: '2026-12-09T10:00:00Z',
      read_at: null,
      created_at: '2026-12-09T10:00:00Z',
      action_url: null as string | null,
    },
  ];
  const prepended = prependLiveNotification(initial, {
    notification_id: 'n-2',
    title: 'Mới nhận',
    action_url: '/student/tin-nhan?thread=t-1',
    entity_type: 'chat_thread',
    entity_id: 't-1',
    emitted_at: '2026-12-09T11:00:00Z',
  });
  assert.equal(prepended.length, 2);
  assert.equal(prepended[0]?.id, 'n-2');
  assert.equal(prepended[0]?.action_url, '/student/tin-nhan?thread=t-1');
  // Duplicate notification_id is ignored
  assert.equal(
    prependLiveNotification(prepended, {
      notification_id: 'n-2',
      title: 'Mới nhận',
    }).length,
    2,
  );
});

test('M-P1-07 & M-P2-15: chat read receipt helper, attachment URLs, and unread badge formatting', () => {
  const messages = [
    { id: 'm1', thread_id: 't1', sender_id: 'me', read_at: null as string | null },
    { id: 'm2', thread_id: 't1', sender_id: 'peer', read_at: null as string | null },
  ];
  const updated = applyChatReadReceipt(messages, {
    thread_id: 't1',
    reader_id: 'peer',
    read_at: '2026-12-09T12:00:00Z',
  });
  assert.equal(updated[0]?.read_at, '2026-12-09T12:00:00Z');
  assert.equal(updated[1]?.read_at, null);

  const urls = chatAttachmentUrls('att-123');
  assert.equal(urls.contentUrl, '/api/v1/attachments/att-123/content');
  assert.equal(urls.downloadUrl, '/api/v1/attachments/att-123/content?download=1');

  assert.equal(formatUnreadBadgeCount(0), '');
  assert.equal(formatUnreadBadgeCount(5), '5');
  assert.equal(formatUnreadBadgeCount(120), '99+');
});
