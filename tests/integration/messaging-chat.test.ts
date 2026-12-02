import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { testApp, objectBody, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

const threadSchema = z.object({
  id: z.uuid(),
  enrollment_id: z.uuid(),
  student_id: z.uuid(),
  teacher_id: z.uuid(),
  student_name: z.string(),
  teacher_name: z.string(),
  course_title: z.string(),
  last_message_at: z.string().nullable(),
  last_message_body: z.string().nullable(),
  last_message_sender_id: z.uuid().nullable(),
  unread_count: z.number().int().nonnegative(),
  created_at: z.string(),
});

const messageSchema = z.object({
  id: z.uuid(),
  thread_id: z.uuid(),
  sender_id: z.uuid(),
  sender_name: z.string(),
  body: z.string(),
  attachment_id: z.uuid().nullable(),
  read_at: z.string().nullable(),
  created_at: z.string(),
});

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

test('1-1 chat threads enforce enrollment/lesson authorization, idempotency, cursor pagination, reads, and notifications', async () => {
  const suffix = randomUUID().slice(0, 8);
  const adminActor = await ctx.actor('admin');
  const studentA = await ctx.actor('student');
  const studentB = await ctx.actor('student');
  const teacherA = await ctx.actor('teacher');
  const teacherB = await ctx.actor('teacher');
  const substituteTeacher = await ctx.actor('teacher');

  const admin = await ctx.client(adminActor);
  const sA = await ctx.client(studentA);
  const sB = await ctx.client(studentB);
  const tA = await ctx.client(teacherA);
  const tB = await ctx.client(teacherB);
  const tSub = await ctx.client(substituteTeacher);

  // Create course & enrollment (studentA <-> teacherA)
  const courseRes = await admin.request('POST', '/api/v1/courses', {
    code: `CHAT-${suffix}`,
    title: 'IELTS 1-1 Messaging',
    package_units: 8,
    price_vnd: 3_200_000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201, JSON.stringify(courseRes.body));
  const courseId = valueId(courseRes.body);

  const enrRes = await admin.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: studentA.id,
      mentor_id: teacherA.id,
      course_id: courseId,
    },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(enrRes.status, 201, JSON.stringify(enrRes.body));
  const enrollmentId = valueId(enrRes.body);

  // Admin cannot casually read chat threads or messages
  const adminThreads = await admin.request('GET', '/api/v1/chat/threads');
  assert.equal(adminThreads.status, 403);

  // Student A & Teacher A get thread ensured automatically
  const sThreadsRes = await sA.request('GET', '/api/v1/chat/threads');
  assert.equal(sThreadsRes.status, 200, JSON.stringify(sThreadsRes.body));
  const sThreads = z
    .object({ items: z.array(threadSchema), next_cursor: z.string().nullable() })
    .parse(sThreadsRes.body);
  assert.equal(sThreads.items.length, 1);
  const thread = sThreads.items[0];
  assert.ok(thread);
  assert.equal(thread.enrollment_id, enrollmentId);
  assert.equal(thread.student_id, studentA.id);
  assert.equal(thread.teacher_id, teacherA.id);
  assert.equal(thread.unread_count, 0);

  // Unrelated Student B & Teacher B see 0 threads and get 404 on thread endpoints
  const sBThreads = await sB.request('GET', '/api/v1/chat/threads');
  assert.equal(sBThreads.status, 200);
  assert.equal(
    z
      .object({ items: z.array(threadSchema), next_cursor: z.string().nullable() })
      .parse(sBThreads.body).items.length,
    0,
  );

  assert.equal((await sB.request('GET', `/api/v1/chat/threads/${thread.id}/messages`)).status, 404);
  assert.equal(
    (
      await sB.request(
        'POST',
        `/api/v1/chat/threads/${thread.id}/messages`,
        { body: 'Intruder message' },
        { 'idempotency-key': randomUUID() },
      )
    ).status,
    404,
  );
  assert.equal((await sB.request('POST', `/api/v1/chat/threads/${thread.id}/reads`)).status, 404);
  assert.equal((await tB.request('GET', `/api/v1/chat/threads/${thread.id}/messages`)).status, 404);
  assert.equal(
    (await admin.request('GET', `/api/v1/chat/threads/${thread.id}/messages`)).status,
    403,
  );

  // Student A sends 3 messages (1st with idempotency replay + mismatch check)
  ctx.clock.instant = new Date('2026-10-24T01:00:00Z');
  const msgKey1 = randomUUID();
  const send1 = await sA.request(
    'POST',
    `/api/v1/chat/threads/${thread.id}/messages`,
    { body: 'Em chào thầy, cho em hỏi bài tập tuần này ạ.' },
    { 'idempotency-key': msgKey1 },
  );
  assert.equal(send1.status, 201, JSON.stringify(send1.body));
  const msg1 = messageSchema.parse(send1.body);

  const replay1 = await sA.request(
    'POST',
    `/api/v1/chat/threads/${thread.id}/messages`,
    { body: 'Em chào thầy, cho em hỏi bài tập tuần này ạ.' },
    { 'idempotency-key': msgKey1 },
  );
  assert.equal(replay1.status, 201);
  assert.equal(messageSchema.parse(replay1.body).id, msg1.id);

  const mismatch1 = await sA.request(
    'POST',
    `/api/v1/chat/threads/${thread.id}/messages`,
    { body: 'Changed payload' },
    { 'idempotency-key': msgKey1 },
  );
  assert.equal(mismatch1.status, 409);

  // Verify notification & email outbox created for Teacher A
  const teacherNotifs = await ctx.fixtures.query<{ title: string; body: string }>(
    `SELECT title, body FROM notifications WHERE user_id = $1 AND dedupe_key = $2`,
    [teacherA.id, `chat_message:${msg1.id}:${teacherA.id}`],
  );
  assert.equal(teacherNotifs.rowCount, 1);

  const outboxRows = await ctx.fixtures.query<{ template_key: string }>(
    `SELECT template_key FROM email_outbox WHERE user_id = $1 AND dedupe_key = $2`,
    [teacherA.id, `email:chat_message:${msg1.id}:${teacherA.id}`],
  );
  assert.equal(outboxRows.rowCount, 1);
  assert.equal(outboxRows.rows[0]?.template_key, 'chat.message_received');

  ctx.clock.instant = new Date('2026-10-24T01:01:00Z');
  const send2 = await sA.request(
    'POST',
    `/api/v1/chat/threads/${thread.id}/messages`,
    { body: 'Tin nhắn thứ 2' },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(send2.status, 201);

  ctx.clock.instant = new Date('2026-10-24T01:02:00Z');
  const send3 = await sA.request(
    'POST',
    `/api/v1/chat/threads/${thread.id}/messages`,
    { body: 'Tin nhắn thứ 3' },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(send3.status, 201);

  // Teacher A sees unread_count = 3 and latest preview
  const tThreadsRes = await tA.request('GET', '/api/v1/chat/threads');
  assert.equal(tThreadsRes.status, 200);
  const tThreads = z
    .object({ items: z.array(threadSchema), next_cursor: z.string().nullable() })
    .parse(tThreadsRes.body);
  assert.equal(tThreads.items[0]?.unread_count, 3);
  assert.equal(tThreads.items[0]?.last_message_body, 'Tin nhắn thứ 3');

  // Cursor pagination: limit=2 returns newest 2 then remaining 1
  const page1Res = await tA.request('GET', `/api/v1/chat/threads/${thread.id}/messages?limit=2`);
  assert.equal(page1Res.status, 200);
  const page1 = z
    .object({ items: z.array(messageSchema), next_cursor: z.string().nullable() })
    .parse(page1Res.body);
  assert.equal(page1.items.length, 2);
  assert.equal(page1.items[0]?.body, 'Tin nhắn thứ 3');
  assert.equal(page1.items[1]?.body, 'Tin nhắn thứ 2');
  assert.ok(page1.next_cursor);

  const page2Res = await tA.request(
    'GET',
    `/api/v1/chat/threads/${thread.id}/messages?limit=2&cursor=${encodeURIComponent(page1.next_cursor)}`,
  );
  assert.equal(page2Res.status, 200);
  const page2 = z
    .object({ items: z.array(messageSchema), next_cursor: z.string().nullable() })
    .parse(page2Res.body);
  assert.equal(page2.items.length, 1);
  assert.equal(page2.items[0]?.body, 'Em chào thầy, cho em hỏi bài tập tuần này ạ.');
  assert.equal(page2.next_cursor, null);

  // Teacher A marks reads -> unread_count becomes 0
  ctx.clock.instant = new Date('2026-10-24T01:03:00Z');
  const readsRes = await tA.request('POST', `/api/v1/chat/threads/${thread.id}/reads`);
  assert.equal(readsRes.status, 200);
  assert.equal(objectBody(readsRes.body).updated_count, 3);

  const tThreadsAfterRead = z
    .object({ items: z.array(threadSchema), next_cursor: z.string().nullable() })
    .parse((await tA.request('GET', '/api/v1/chat/threads')).body);
  assert.equal(tThreadsAfterRead.items[0]?.unread_count, 0);

  // Teacher A replies -> Student A gets unread_count = 1
  ctx.clock.instant = new Date('2026-10-24T01:04:00Z');
  const replyRes = await tA.request(
    'POST',
    `/api/v1/chat/threads/${thread.id}/messages`,
    { body: 'Chào em, thầy đã xem bài rồi nhé.' },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(replyRes.status, 201);

  const sThreadsAfterReply = z
    .object({ items: z.array(threadSchema), next_cursor: z.string().nullable() })
    .parse((await sA.request('GET', '/api/v1/chat/threads')).body);
  assert.equal(sThreadsAfterReply.items[0]?.unread_count, 1);

  // Substitute teacher with a scheduled lesson gets a thread with Student A
  const availId = randomUUID();
  const lessonId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id, teacher_id, starts_at, ends_at)
     VALUES ($1, $2, '2026-10-25T09:00:00Z', '2026-10-25T10:00:00Z')`,
    [availId, substituteTeacher.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO lessons(id, enrollment_id, availability_id, starts_at, status, lesson_kind)
     VALUES ($1, $2, $3, '2026-10-25T09:00:00Z', 'scheduled', 'regular')`,
    [lessonId, enrollmentId, availId],
  );

  const subThreads = z
    .object({ items: z.array(threadSchema), next_cursor: z.string().nullable() })
    .parse((await tSub.request('GET', '/api/v1/chat/threads')).body);
  assert.equal(subThreads.items.length, 1);
  assert.equal(subThreads.items[0]?.teacher_id, substituteTeacher.id);
  assert.notEqual(subThreads.items[0]?.id, thread.id);

  // Mentor change: if mentor changes from teacherA to teacherB (with no lessons for teacherA), teacherA loses access (404)
  const enrLocked = objectBody(enrRes.body);
  const patchEnr = await admin.request('PATCH', `/api/v1/enrollments/${enrollmentId}`, {
    mentor_id: teacherB.id,
    reason: 'Đổi giáo viên phụ trách',
    version: enrLocked.version,
  });
  assert.equal(patchEnr.status, 200, JSON.stringify(patchEnr.body));
  assert.equal((await tA.request('GET', `/api/v1/chat/threads/${thread.id}/messages`)).status, 404);
  const tBThreads = z
    .object({ items: z.array(threadSchema), next_cursor: z.string().nullable() })
    .parse((await tB.request('GET', '/api/v1/chat/threads')).body);
  assert.equal(tBThreads.items.length, 1);
  assert.equal(tBThreads.items[0]?.teacher_id, teacherB.id);
});
