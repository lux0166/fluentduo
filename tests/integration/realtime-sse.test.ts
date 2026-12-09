import { strict as assert } from 'node:assert';
import { createHmac, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { testApp, valueId } from '../helpers/test-app';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { NotificationsService } from '../../apps/api/src/modules/notifications/notifications.service';
import { RealtimeBusService } from '../../apps/api/src/shared/realtime/realtime-bus.service';
import type { Actor, Role } from '../../apps/api/src/shared/authorization/actor';
import { ADMIN_PERMISSIONS } from '../../apps/api/src/shared/authorization/permissions';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

interface SseEvent {
  id: string | null;
  event: string;
  data: Record<string, unknown>;
}

async function createActorWithPassword(role: Role): Promise<{ actor: Actor; password: string }> {
  const id = randomUUID();
  const email = `sse-${role}-${id}@example.invalid`;
  const password = `Test-${randomUUID()}-aA1`;
  const hash = await new PasswordHasher().hash(password);
  await ctx.fixtures.query(
    `INSERT INTO users(id,email,password_hash,display_name,must_change_password) VALUES($1,$2,$3,$4,FALSE)`,
    [id, email, hash, `SSE ${role}`],
  );
  await ctx.fixtures.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [id, role]);
  if (role === 'student') {
    await ctx.fixtures.query('INSERT INTO student_profiles(user_id) VALUES($1)', [id]);
  }
  if (role === 'teacher') {
    await ctx.fixtures.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [id]);
  }
  if (role === 'admin') {
    const roleRow = (
      await ctx.fixtures.query<{ id: string }>(
        `SELECT id FROM admin_roles WHERE slug = 'super_admin' LIMIT 1`,
      )
    ).rows[0];
    if (roleRow) {
      await ctx.fixtures.query(
        'INSERT INTO user_admin_roles(user_id,role_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
        [id, roleRow.id],
      );
    }
  }
  return {
    actor: {
      id,
      email,
      roles: [role],
      permissions: role === 'admin' ? [...ADMIN_PERMISSIONS] : [],
      display_name: `SSE ${role}`,
      session_id: randomUUID(),
      csrf_token_hash: 'sse-fixture',
      must_change_password: false,
    },
    password,
  };
}

async function loginCookieHeader(email: string, password: string): Promise<string> {
  const cookies = new Map<string, string>();
  const absorb = (res: Response) => {
    for (const raw of res.headers.getSetCookie()) {
      const pair = raw.split(';')[0];
      if (!pair) continue;
      const eq = pair.indexOf('=');
      cookies.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
  };

  const csrfRes = await fetch(`${ctx.base}/api/v1/auth/csrf`, {
    headers: { Origin: ctx.config.env.APP_ORIGIN },
  });
  absorb(csrfRes);
  const csrfData = (await csrfRes.json()) as { csrf_token: string };

  const loginRes = await fetch(`${ctx.base}/api/v1/auth/sessions`, {
    method: 'POST',
    headers: {
      Origin: ctx.config.env.APP_ORIGIN,
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfData.csrf_token,
      Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
    },
    body: JSON.stringify({ email, password }),
  });
  absorb(loginRes);
  assert.equal(loginRes.status, 201);
  return [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
}

async function openSseReader(cookieHeader: string) {
  const controller = new AbortController();
  const res = await fetch(`${ctx.base}/api/v1/realtime/stream`, {
    headers: {
      Accept: 'text/event-stream',
      Cookie: cookieHeader,
    },
    signal: controller.signal,
  });
  assert.equal(res.status, 200);
  const contentType = res.headers.get('content-type') ?? '';
  assert.ok(contentType.includes('text/event-stream'), `Unexpected content-type: ${contentType}`);
  assert.ok(res.body, 'SSE response body missing');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const queued: SseEvent[] = [];

  async function nextEvent(timeoutMs = 5000): Promise<SseEvent> {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      if (queued.length > 0) {
        return queued.shift() as SseEvent;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(`Timed out waiting for SSE event. Buffer=${JSON.stringify(buffer)}`);
      }
      const readResult = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('SSE read timeout')), remaining),
        ),
      ]);
      if (readResult.done) {
        throw new Error('SSE stream closed unexpectedly');
      }
      buffer += decoder.decode(readResult.value, { stream: true });
      let sepIndex = buffer.indexOf('\n\n');
      while (sepIndex !== -1) {
        const block = buffer.slice(0, sepIndex);
        buffer = buffer.slice(sepIndex + 2);
        const lines = block.split(/\r?\n/);
        let eventName = '';
        let eventId: string | null = null;
        const dataLines: string[] = [];
        for (const line of lines) {
          if (!line || line.startsWith(':')) continue;
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('id:')) eventId = line.slice(3).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        if (eventName) {
          const rawData = dataLines.join('\n');
          queued.push({
            id: eventId,
            event: eventName,
            data: rawData ? (JSON.parse(rawData) as Record<string, unknown>) : {},
          });
        }
        sepIndex = buffer.indexOf('\n\n');
      }
    }
  }

  async function nextEventWhere(
    predicate: (event: SseEvent) => boolean,
    timeoutMs = 5000,
  ): Promise<SseEvent> {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(`Timed out waiting for matching SSE event`);
      }
      const ev = await nextEvent(remaining);
      if (predicate(ev)) return ev;
    }
  }

  async function close() {
    controller.abort();
    await reader.cancel().catch(() => undefined);
  }

  return { nextEvent, nextEventWhere, close };
}

async function waitForZeroListeners(bus: RealtimeBusService, userId: string) {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    if (bus.listenerCount(userId) === 0 && bus.activeStreamCount() === 0) return;
    await new Promise((r) => setTimeout(r, 25));
  }
}

test('unauthenticated GET /api/v1/realtime/stream returns 401', async () => {
  const res = await fetch(`${ctx.base}/api/v1/realtime/stream`, {
    headers: { Accept: 'text/event-stream' },
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(res.status, 401);
});

test('SSE pushes chat.message, payment_order.updated, ticket.updated, notification.created after commit and cleans up listeners on close', async () => {
  const bus = ctx.app.get(RealtimeBusService);
  const notificationsService = ctx.app.get(NotificationsService);

  const adminSetup = await createActorWithPassword('admin');
  const studentSetup = await createActorWithPassword('student');
  const teacherSetup = await createActorWithPassword('teacher');
  const outsiderSetup = await createActorWithPassword('student');

  const adminCookie = await loginCookieHeader(adminSetup.actor.email, adminSetup.password);
  const studentCookie = await loginCookieHeader(studentSetup.actor.email, studentSetup.password);
  const teacherCookie = await loginCookieHeader(teacherSetup.actor.email, teacherSetup.password);
  const outsiderCookie = await loginCookieHeader(outsiderSetup.actor.email, outsiderSetup.password);

  // Use testApp's client helper for authenticated API writes
  const adminClient = await (async () => {
    const c = await ctx.actor('admin');
    return ctx.client(c);
  })();
  void adminCookie;

  // Sign in via fetch helper using test endpoints for student & teacher writes
  const postAuthed = async (
    cookie: string,
    method: string,
    path: string,
    body?: unknown,
    idemKey?: string,
  ) => {
    const csrfRes = await fetch(`${ctx.base}/api/v1/auth/csrf`, {
      headers: { Origin: ctx.config.env.APP_ORIGIN, Cookie: cookie },
    });
    const csrfToken = ((await csrfRes.json()) as { csrf_token: string }).csrf_token;
    const res = await fetch(`${ctx.base}${path}`, {
      method,
      headers: {
        Origin: ctx.config.env.APP_ORIGIN,
        Cookie: cookie,
        'X-CSRF-Token': csrfToken,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(idemKey ? { 'Idempotency-Key': idemKey } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    return { status: res.status, body: text ? (JSON.parse(text) as unknown) : null };
  };

  // Create course & enrollment
  const courseRes = await adminClient.request('POST', '/api/v1/courses', {
    code: `SSE-${randomUUID().slice(0, 8)}`,
    title: 'Realtime SSE Course',
    package_units: 8,
    price_vnd: 2_400_000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201);
  const courseId = valueId(courseRes.body);

  const enrRes = await adminClient.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: studentSetup.actor.id,
      mentor_id: teacherSetup.actor.id,
      course_id: courseId,
    },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(enrRes.status, 201);
  const enrollmentId = valueId(enrRes.body);

  // Open SSE streams for student, teacher, and outsider
  const studentStream = await openSseReader(studentCookie);
  const teacherStream = await openSseReader(teacherCookie);
  const outsiderStream = await openSseReader(outsiderCookie);

  assert.equal(bus.listenerCount(studentSetup.actor.id), 1);
  assert.equal(bus.listenerCount(teacherSetup.actor.id), 1);
  assert.equal(bus.listenerCount(outsiderSetup.actor.id), 1);

  try {
    // 1) Chat message -> teacher receives chat.message
    const threadsRes = await postAuthed(studentCookie, 'GET', '/api/v1/chat/threads');
    assert.equal(threadsRes.status, 200);
    const threadId = (threadsRes.body as { items: Array<{ id: string }> }).items[0]?.id;
    assert.ok(threadId);

    const chatMsgRes = await postAuthed(
      studentCookie,
      'POST',
      `/api/v1/chat/threads/${threadId}/messages`,
      { body: 'Xin chào thầy qua SSE!' },
      randomUUID(),
    );
    assert.equal(chatMsgRes.status, 201);

    const chatEvent = await teacherStream.nextEventWhere((ev) => ev.event === 'chat.message');
    assert.equal(chatEvent.event, 'chat.message');
    assert.equal(chatEvent.data.thread_id, threadId);

    // 2) Payment order webhook -> student receives payment_order.updated
    const orderRes = await postAuthed(
      studentCookie,
      'POST',
      '/api/v1/payment-orders',
      { enrollment_id: enrollmentId, credit_units: 4 },
      randomUUID(),
    );
    assert.equal(orderRes.status, 201);
    const order = orderRes.body as {
      id: string;
      order_code: string;
      amount_vnd: number;
      account_number: string;
    };

    const webhookPayload = {
      provider_tx_id: `SSE-TX-${randomUUID().slice(0, 8)}`,
      account_number: order.account_number,
      transfer_direction: 'in',
      currency: 'VND',
      amount_vnd: order.amount_vnd,
      transfer_content: `THANH TOAN ${order.order_code}`,
      occurred_at: ctx.clock.now().toISOString(),
    };
    const rawWebhook = JSON.stringify(webhookPayload);
    const secret = ctx.config.env.BILLING_WEBHOOK_SECRET ?? 'fluentduo-sandbox-webhook-secret';
    const sig = `sha256=${createHmac('sha256', secret).update(rawWebhook).digest('hex')}`;
    const webhookRes = await fetch(
      `${ctx.base}/api/v1/billing/webhooks/${ctx.config.env.BILLING_WEBHOOK_PROVIDER}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-webhook-signature': sig,
        },
        body: rawWebhook,
      },
    );
    assert.equal(webhookRes.status, 200);

    const payEvent = await studentStream.nextEventWhere(
      (ev) => ev.event === 'payment_order.updated',
    );
    assert.equal(payEvent.event, 'payment_order.updated');
    assert.equal(payEvent.data.order_id, order.id);
    assert.equal(payEvent.data.status, 'paid');

    // 3) Ticket update -> student creates ticket, admin replies -> student receives ticket.updated
    const ticketRes = await postAuthed(
      studentCookie,
      'POST',
      '/api/v1/support-tickets',
      {
        category: 'billing',
        priority: 'normal',
        enrollment_id: enrollmentId,
        subject: 'Kiểm tra SSE ticket',
        body: 'Nhờ hỗ trợ kiểm tra real-time.',
      },
      randomUUID(),
    );
    assert.equal(ticketRes.status, 201);
    const ticket = ticketRes.body as { id: string; version: number };

    // Internal note must NOT trigger ticket.updated for student
    const noteRes = await adminClient.request(
      'POST',
      `/api/v1/support-tickets/${ticket.id}/messages`,
      { body: 'Internal admin note', is_internal_note: true },
    );
    assert.equal(noteRes.status, 201);

    const replyRes = await adminClient.request(
      'POST',
      `/api/v1/support-tickets/${ticket.id}/messages`,
      { body: 'Admin đã kiểm tra xong.', is_internal_note: false },
    );
    assert.equal(replyRes.status, 201);

    const ticketEvent = await studentStream.nextEventWhere((ev) => ev.event === 'ticket.updated');
    assert.equal(ticketEvent.event, 'ticket.updated');
    assert.equal(ticketEvent.data.ticket_id, ticket.id);

    // 4) Notification delivery -> student receives notification.created
    const notifId = randomUUID();
    await ctx.fixtures.query(
      `INSERT INTO notifications(id, user_id, lesson_id, dedupe_key, title, body, due_at, status)
       VALUES($1, $2, NULL, $3, 'Thông báo SSE', 'Kiểm tra realtime delivery', $4, 'pending')`,
      [notifId, studentSetup.actor.id, `sse:notif:${notifId}`, ctx.clock.now()],
    );
    const summary = await notificationsService.deliverDue();
    assert.ok(summary.delivered >= 1);

    const notifEvent = await studentStream.nextEventWhere(
      (ev) => ev.event === 'notification.created' && ev.data.notification_id === notifId,
    );
    assert.equal(notifEvent.event, 'notification.created');
    assert.equal(notifEvent.data.notification_id, notifId);

    // Outsider received nothing
    await assert.rejects(
      outsiderStream.nextEvent(250),
      /SSE read timeout|Timed out waiting for SSE event/,
    );

    // Clean up test ticket so support-tickets.test.ts sees a clean open queue
    await ctx.fixtures.query('DELETE FROM support_ticket_messages WHERE ticket_id = $1', [
      ticket.id,
    ]);
    await ctx.fixtures.query('DELETE FROM support_tickets WHERE id = $1', [ticket.id]);
  } finally {
    await ctx.fixtures.query(`UPDATE users SET status = 'blocked' WHERE id = $1`, [
      adminSetup.actor.id,
    ]);
    await studentStream.close();
    await teacherStream.close();
    await outsiderStream.close();
  }

  await waitForZeroListeners(bus, studentSetup.actor.id);
  await waitForZeroListeners(bus, teacherSetup.actor.id);
  await waitForZeroListeners(bus, outsiderSetup.actor.id);
  assert.equal(bus.listenerCount(studentSetup.actor.id), 0);
  assert.equal(bus.listenerCount(teacherSetup.actor.id), 0);
  assert.equal(bus.activeStreamCount(), 0);
});

test('web push subscription endpoints enforce auth, ownership, upsert, and delete', async () => {
  const studentA = await ctx.actor('student');
  const studentB = await ctx.actor('student');
  const cA = await ctx.client(studentA);
  const cB = await ctx.client(studentB);

  const unauth = await fetch(`${ctx.base}/api/v1/notifications/push-subscriptions`);
  assert.equal(unauth.status, 401);

  const endpoint = `https://push.example.invalid/sub/${randomUUID()}`;
  const createRes = await cA.request('POST', '/api/v1/notifications/push-subscriptions', {
    endpoint,
    p256dh: 'BOr7_test_p256dh_key_value_1234567890',
    auth: 'auth_secret_123456',
  });
  assert.equal(createRes.status, 201, JSON.stringify(createRes.body));
  const subId = valueId(createRes.body);

  // Upsert same endpoint updates cleanly without duplicate error
  const upsertRes = await cA.request('POST', '/api/v1/notifications/push-subscriptions', {
    endpoint,
    p256dh: 'BOr7_updated_p256dh_key_value_1234567890',
    auth: 'auth_secret_updated',
  });
  assert.equal(upsertRes.status, 201);
  assert.equal(valueId(upsertRes.body), subId);

  const listA = await cA.request('GET', '/api/v1/notifications/push-subscriptions');
  assert.equal(listA.status, 200);
  assert.equal((listA.body as { items: Array<{ id: string }> }).items.length, 1);

  // Student B cannot delete Student A's subscription
  const foreignDelete = await cB.request(
    'DELETE',
    `/api/v1/notifications/push-subscriptions/${subId}`,
  );
  assert.equal(foreignDelete.status, 404);

  // Student A can delete own subscription
  const ownDelete = await cA.request('DELETE', `/api/v1/notifications/push-subscriptions/${subId}`);
  assert.equal(ownDelete.status, 204);

  const listAfter = await cA.request('GET', '/api/v1/notifications/push-subscriptions');
  assert.equal(listAfter.status, 200);
  assert.equal((listAfter.body as { items: Array<{ id: string }> }).items.length, 0);
});
