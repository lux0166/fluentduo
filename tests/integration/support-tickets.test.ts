import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { SYSTEM_ROLE_IDS } from '../../apps/api/src/shared/authorization/permissions';
import { testApp, objectBody } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

const ticketMessageSchema = z.object({
  id: z.uuid(),
  ticket_id: z.uuid(),
  author_id: z.uuid(),
  author_name: z.string(),
  is_internal_note: z.boolean(),
  body: z.string(),
  created_at: z.string(),
});

const ticketSummarySchema = z.object({
  id: z.uuid(),
  ticket_code: z.string(),
  requester_id: z.uuid(),
  requester_name: z.string(),
  requester_role: z.enum(['student', 'teacher']),
  category: z.enum(['billing', 'scheduling', 'technical', 'teacher_change', 'complaint', 'other']),
  enrollment_id: z.uuid().nullable(),
  lesson_id: z.uuid().nullable(),
  subject: z.string(),
  status: z.enum(['open', 'in_progress', 'waiting_user', 'resolved', 'closed']),
  priority: z.enum(['low', 'normal', 'high', 'urgent']),
  assigned_to: z.uuid().nullable(),
  assigned_to_name: z.string().nullable(),
  sla_due_at: z.string(),
  version: z.number().int().positive(),
  created_at: z.string(),
  updated_at: z.string(),
  message_count: z.number().int().nonnegative(),
  last_message_at: z.string().nullable(),
});

const ticketDetailSchema = ticketSummarySchema.extend({
  messages: z.array(ticketMessageSchema),
});

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

test('support tickets enforce RBAC, SQL-level internal note isolation, optimistic locking, and notifications', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const adminActor = await ctx.actor('admin');
  const billingAdminActor = await ctx.actor('admin');
  await ctx.fixtures.query('DELETE FROM user_admin_roles WHERE user_id = $1', [
    billingAdminActor.id,
  ]);
  await ctx.fixtures.query('INSERT INTO user_admin_roles(user_id, role_id) VALUES ($1, $2)', [
    billingAdminActor.id,
    SYSTEM_ROLE_IDS.finance_admin,
  ]);

  const studentA = await ctx.actor('student');
  const studentB = await ctx.actor('student');
  const teacher = await ctx.actor('teacher');

  const admin = await ctx.client(adminActor);
  const financeAdmin = await ctx.client(billingAdminActor);
  const sA = await ctx.client(studentA);
  const sB = await ctx.client(studentB);
  const t = await ctx.client(teacher);

  // 1. Student A creates ticket (@Idempotent)
  const tktKey = randomUUID();
  const createRes = await sA.request(
    'POST',
    '/api/v1/support-tickets',
    {
      category: 'billing',
      subject: 'Chưa nhận được xác nhận thanh toán VietQR',
      body: 'Em đã chuyển khoản cách đây 20 phút nhưng chưa thấy cộng buổi học.',
      priority: 'high',
    },
    { 'idempotency-key': tktKey },
  );
  assert.equal(createRes.status, 201, JSON.stringify(createRes.body));
  const ticketA = ticketDetailSchema.parse(createRes.body);
  assert.equal(ticketA.status, 'open');
  assert.equal(ticketA.priority, 'high');
  assert.equal(ticketA.requester_role, 'student');
  assert.equal(ticketA.messages.length, 1);
  assert.equal(ticketA.messages[0]?.is_internal_note, false);

  // Idempotency replay returns same ticket without duplicate
  const replayRes = await sA.request(
    'POST',
    '/api/v1/support-tickets',
    {
      category: 'billing',
      subject: 'Chưa nhận được xác nhận thanh toán VietQR',
      body: 'Em đã chuyển khoản cách đây 20 phút nhưng chưa thấy cộng buổi học.',
      priority: 'high',
    },
    { 'idempotency-key': tktKey },
  );
  assert.equal(replayRes.status, 201);
  assert.equal(ticketDetailSchema.parse(replayRes.body).id, ticketA.id);

  // Support admin got notification; finance_admin (lacks support.view) did NOT
  const adminNotif = await ctx.fixtures.query(
    `SELECT id FROM notifications WHERE user_id = $1 AND dedupe_key = $2`,
    [adminActor.id, `support_ticket:${ticketA.id}:created:${adminActor.id}`],
  );
  assert.equal(adminNotif.rowCount, 1);
  const financeNotif = await ctx.fixtures.query(
    `SELECT id FROM notifications WHERE user_id = $1 AND dedupe_key = $2`,
    [billingAdminActor.id, `support_ticket:${ticketA.id}:created:${billingAdminActor.id}`],
  );
  assert.equal(financeNotif.rowCount, 0);

  // Teacher creates another ticket
  ctx.clock.instant = new Date('2026-10-24T00:05:00Z');
  const teacherCreate = await t.request(
    'POST',
    '/api/v1/support-tickets',
    {
      category: 'technical',
      subject: 'Không mở được link phòng học',
      body: 'Phòng học báo lỗi kết nối.',
    },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(teacherCreate.status, 201);
  const ticketT = ticketDetailSchema.parse(teacherCreate.body);
  assert.equal(ticketT.requester_role, 'teacher');

  // Student A sees only own ticket; Student B sees 0 and gets 404 on Student A's ticket
  const sAList = z
    .object({ items: z.array(ticketSummarySchema), next_cursor: z.string().nullable() })
    .parse((await sA.request('GET', '/api/v1/support-tickets')).body);
  assert.equal(sAList.items.length, 1);
  assert.equal(sAList.items[0]?.id, ticketA.id);

  assert.equal((await sB.request('GET', `/api/v1/support-tickets/${ticketA.id}`)).status, 404);
  assert.equal(
    (
      await sB.request('POST', `/api/v1/support-tickets/${ticketA.id}/messages`, {
        body: 'Not my ticket',
      })
    ).status,
    404,
  );

  // Finance admin without support.view/support.manage gets 403
  assert.equal((await financeAdmin.request('GET', '/api/v1/support-tickets')).status, 403);
  assert.equal(
    (await financeAdmin.request('GET', `/api/v1/support-tickets/${ticketA.id}`)).status,
    403,
  );

  // Student cannot PATCH ticket or post internal note
  assert.equal(
    (
      await sA.request('PATCH', `/api/v1/support-tickets/${ticketA.id}`, {
        status: 'resolved',
        version: ticketA.version,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await sA.request('POST', `/api/v1/support-tickets/${ticketA.id}/messages`, {
        body: 'Sneaky internal note',
        is_internal_note: true,
      })
    ).status,
    403,
  );

  // Support Admin filters queue by category & status
  const adminQueue = z
    .object({ items: z.array(ticketSummarySchema), next_cursor: z.string().nullable() })
    .parse(
      (await admin.request('GET', '/api/v1/support-tickets?category=billing&status=open')).body,
    );
  assert.equal(adminQueue.items.length, 1);
  assert.equal(adminQueue.items[0]?.id, ticketA.id);

  // Admin PATCHes ticket (assigns self + in_progress) and checks optimistic version conflict
  ctx.clock.instant = new Date('2026-10-24T00:10:00Z');
  const patchOk = await admin.request('PATCH', `/api/v1/support-tickets/${ticketA.id}`, {
    assigned_to: adminActor.id,
    status: 'in_progress',
    priority: 'urgent',
    version: ticketA.version,
  });
  assert.equal(patchOk.status, 200, JSON.stringify(patchOk.body));
  const patchedTicket = ticketDetailSchema.parse(patchOk.body);
  assert.equal(patchedTicket.version, 2);
  assert.equal(patchedTicket.status, 'in_progress');
  assert.equal(patchedTicket.assigned_to, adminActor.id);

  const patchStale = await admin.request('PATCH', `/api/v1/support-tickets/${ticketA.id}`, {
    status: 'resolved',
    version: 1,
  });
  assert.equal(patchStale.status, 409);
  assert.equal(objectBody(patchStale.body).code, 'VERSION_CONFLICT');

  // Admin posts INTERNAL NOTE + PUBLIC REPLY
  ctx.clock.instant = new Date('2026-10-24T00:15:00Z');
  const secretInternalBody = 'INTERNAL-ONLY: Đã kiểm tra sao kê ngân hàng, chờ SePay đối soát.';
  const internalRes = await admin.request(
    'POST',
    `/api/v1/support-tickets/${ticketA.id}/messages`,
    {
      body: secretInternalBody,
      is_internal_note: true,
    },
  );
  assert.equal(internalRes.status, 201, JSON.stringify(internalRes.body));
  assert.equal(ticketMessageSchema.parse(internalRes.body).is_internal_note, true);

  ctx.clock.instant = new Date('2026-10-24T00:20:00Z');
  const publicReplyBody =
    'Chào bạn, bộ phận tài chính đang kiểm tra giao dịch và sẽ cập nhật trong 15 phút.';
  const publicRes = await admin.request('POST', `/api/v1/support-tickets/${ticketA.id}/messages`, {
    body: publicReplyBody,
    is_internal_note: false,
  });
  assert.equal(publicRes.status, 201);
  assert.equal(ticketMessageSchema.parse(publicRes.body).is_internal_note, false);

  // Admin sees all 3 messages (including internal note)
  const adminDetail = ticketDetailSchema.parse(
    (await admin.request('GET', `/api/v1/support-tickets/${ticketA.id}`)).body,
  );
  assert.equal(adminDetail.messages.length, 3);
  assert.equal(adminDetail.messages.filter((m) => m.is_internal_note).length, 1);

  // CRITICAL: Student NEVER sees is_internal_note=true in detail OR in message_count
  const studentDetailRes = await sA.request('GET', `/api/v1/support-tickets/${ticketA.id}`);
  assert.equal(studentDetailRes.status, 200);
  assert.equal(JSON.stringify(studentDetailRes.body).includes(secretInternalBody), false);
  const studentDetail = ticketDetailSchema.parse(studentDetailRes.body);
  assert.equal(studentDetail.messages.length, 2);
  assert.equal(
    studentDetail.messages.every((m) => m.is_internal_note === false),
    true,
  );
  assert.equal(studentDetail.message_count, 2);

  // Admin resolves and then closes ticket; requester cannot reply once closed
  const resolveRes = await admin.request('PATCH', `/api/v1/support-tickets/${ticketA.id}`, {
    status: 'closed',
    version: patchedTicket.version,
  });
  assert.equal(resolveRes.status, 200);
  assert.equal(ticketDetailSchema.parse(resolveRes.body).status, 'closed');

  const replyAfterClosed = await sA.request(
    'POST',
    `/api/v1/support-tickets/${ticketA.id}/messages`,
    { body: 'Cảm ơn admin' },
  );
  assert.equal(replyAfterClosed.status, 409);
});
