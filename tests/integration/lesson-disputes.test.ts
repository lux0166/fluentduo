import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { SYSTEM_ROLE_IDS } from '../../apps/api/src/shared/authorization/permissions';
import { testApp, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

const ledgerSchema = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      lesson_id: z.uuid().nullable(),
      kind: z.string(),
      available_delta: z.number().int(),
      reserved_delta: z.number().int(),
      consumed_delta: z.number().int(),
    }),
  ),
  totals: z.object({
    available: z.number().int(),
    reserved: z.number().int(),
    consumed: z.number().int(),
  }),
});

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

async function setupCourseAndEnrollment(
  adminClient: Awaited<ReturnType<typeof ctx.client>>,
  studentId: string,
  teacherId: string,
  units = 4,
) {
  const suffix = randomUUID().slice(0, 8);
  const courseRes = await adminClient.request('POST', '/api/v1/courses', {
    code: `DISP-${suffix}`,
    title: 'Dispute Test Course',
    package_units: units,
    price_vnd: 1_200_000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201);
  const courseId = valueId(courseRes.body);

  const enrollRes = await adminClient.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: studentId,
      mentor_id: teacherId,
      course_id: courseId,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollRes.status, 201);
  const enrollmentId = valueId(enrollRes.body);

  const payRes = await adminClient.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 1_200_000,
      credit_units: units,
      method: 'cash',
      reference: `DISP-PAY-${suffix}`,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  const payId = valueId(payRes.body);
  assert.equal(
    (
      await adminClient.request(
        'POST',
        `/api/v1/payment-records/${payId}/confirmations`,
        { version: 1, reason: 'Confirmed for test' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  return enrollmentId;
}

async function bookLesson(
  studentClient: Awaited<ReturnType<typeof ctx.client>>,
  teacherClient: Awaited<ReturnType<typeof ctx.client>>,
  teacherId: string,
  enrollmentId: string,
  startsAtIso: string,
  availEndIso: string,
) {
  const availRes = await teacherClient.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacherId,
    starts_at: startsAtIso,
    ends_at: availEndIso,
  });
  assert.equal(availRes.status, 201);
  const availabilityId = valueId(availRes.body);

  const lessonRes = await studentClient.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: availabilityId,
      starts_at: startsAtIso,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(lessonRes.status, 201);
  return valueId(lessonRes.body);
}

test('F04: student dispute window (7d), duplicate 409, RBAC gate, refund_credit -> teacher_no_show + +1 credit', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00.000Z');
  const superAdmin = await ctx.actor('admin');
  const opsAdmin = await ctx.actor('admin');
  await ctx.fixtures.query('DELETE FROM user_admin_roles WHERE user_id=$1', [opsAdmin.id]);
  await ctx.fixtures.query('INSERT INTO user_admin_roles(user_id, role_id) VALUES($1, $2)', [
    opsAdmin.id,
    SYSTEM_ROLE_IDS.operations_admin,
  ]);
  const viewerAdmin = await ctx.actor('admin');
  const viewerRoleId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO admin_roles(id, slug, name, description, is_system) VALUES($1, $2, 'Schedule Viewer', 'Read-only schedule', FALSE)`,
    [viewerRoleId, `sched_viewer_${viewerRoleId.slice(0, 8)}`],
  );
  await ctx.fixtures.query(
    `INSERT INTO admin_role_permissions(role_id, permission) VALUES($1, 'scheduling.view')`,
    [viewerRoleId],
  );
  await ctx.fixtures.query('DELETE FROM user_admin_roles WHERE user_id=$1', [viewerAdmin.id]);
  await ctx.fixtures.query('INSERT INTO user_admin_roles(user_id, role_id) VALUES($1, $2)', [
    viewerAdmin.id,
    viewerRoleId,
  ]);

  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const outsider = await ctx.actor('student');

  const sa = await ctx.client(superAdmin);
  const t = await ctx.client(teacher);
  const s = await ctx.client(student);

  const enrollmentId = await setupCourseAndEnrollment(sa, student.id, teacher.id, 4);

  // Lesson 1: 2026-10-25T08:00Z .. 09:00Z (completed)
  const lesson1Id = await bookLesson(
    s,
    t,
    teacher.id,
    enrollmentId,
    '2026-10-25T08:00:00.000Z',
    '2026-10-25T10:00:00.000Z',
  );
  // Lesson 2: 2026-10-26T08:00Z .. 09:00Z (no_show)
  const lesson2Id = await bookLesson(
    s,
    t,
    teacher.id,
    enrollmentId,
    '2026-10-26T08:00:00.000Z',
    '2026-10-26T10:00:00.000Z',
  );

  // Move past both lessons and complete lesson 1 (attended) + lesson 2 (no_show)
  ctx.clock.instant = new Date('2026-10-26T10:00:00.000Z');
  let tNow = await ctx.client(teacher);
  let sNow = await ctx.client(student);
  const oNow = await ctx.client(outsider);
  assert.equal(
    (
      await tNow.request(
        'POST',
        `/api/v1/lessons/${lesson1Id}/completions`,
        { attendance: 'attended', summary: 'Completed session', version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await tNow.request(
        'POST',
        `/api/v1/lessons/${lesson2Id}/completions`,
        { attendance: 'no_show', summary: 'Marked no show', version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  // Ledger before dispute: available = 2, reserved = 0, consumed = 2
  const ledgerBefore = ledgerSchema.parse(
    (await sNow.request('GET', `/api/v1/enrollments/${enrollmentId}/credit-ledger`)).body,
  );
  assert.deepEqual(ledgerBefore.totals, { available: 2, reserved: 0, consumed: 2 });

  // Outsider student gets 404; teacher gets 403
  assert.equal(
    (
      await oNow.request(
        'POST',
        `/api/v1/lessons/${lesson1Id}/disputes`,
        { reason_code: 'wrong_attendance', description: 'Not my lesson' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await tNow.request(
        'POST',
        `/api/v1/lessons/${lesson1Id}/disputes`,
        { reason_code: 'wrong_attendance', description: 'Teacher cannot raise' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    403,
  );

  // Lesson 1 ends_at = 2026-10-25T09:00Z -> 7d window closes at 2026-11-01T09:00Z.
  // At 2026-11-01T09:00:01Z -> 409 DISPUTE_WINDOW_CLOSED
  ctx.clock.instant = new Date('2026-11-01T09:00:01.000Z');
  sNow = await ctx.client(student);
  tNow = await ctx.client(teacher);
  const saNow = await ctx.client(superAdmin);
  const opsNow = await ctx.client(opsAdmin);
  const viewerNow = await ctx.client(viewerAdmin);

  const expiredDisputeRes = await sNow.request(
    'POST',
    `/api/v1/lessons/${lesson1Id}/disputes`,
    {
      reason_code: 'short_lesson',
      description: 'Lesson ended after 20 minutes only',
      evidence_urls: ['https://example.invalid/screenshot.png'],
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(expiredDisputeRes.status, 409);
  assert.equal(
    z.object({ code: z.string() }).parse(expiredDisputeRes.body).code,
    'DISPUTE_WINDOW_CLOSED',
  );

  // Lesson 2 ends_at = 2026-10-26T09:00Z -> still inside 7-day window!
  const disputeKey = randomUUID();
  const disputePayload = {
    reason_code: 'wrong_attendance',
    description: 'I was in the meeting room waiting but teacher marked student no_show',
    evidence_urls: ['https://example.invalid/waiting-room.png'],
  };
  const createdDisputeRes = await sNow.request(
    'POST',
    `/api/v1/lessons/${lesson2Id}/disputes`,
    disputePayload,
    { 'Idempotency-Key': disputeKey },
  );
  assert.equal(createdDisputeRes.status, 201);
  const disputeId = valueId(createdDisputeRes.body);

  // Idempotent replay returns same 201 dispute
  const replayDisputeRes = await sNow.request(
    'POST',
    `/api/v1/lessons/${lesson2Id}/disputes`,
    disputePayload,
    { 'Idempotency-Key': disputeKey },
  );
  assert.equal(replayDisputeRes.status, 201);
  assert.equal(valueId(replayDisputeRes.body), disputeId);

  // Duplicate dispute with different key on same lesson -> 409 DISPUTE_ALREADY_EXISTS
  const dupDisputeRes = await sNow.request(
    'POST',
    `/api/v1/lessons/${lesson2Id}/disputes`,
    { reason_code: 'other', description: 'Second dispute attempt' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(dupDisputeRes.status, 409);
  assert.equal(
    z.object({ code: z.string() }).parse(dupDisputeRes.body).code,
    'DISPUTE_ALREADY_EXISTS',
  );

  // Lesson detail exposes dispute to student & teacher
  const lesson2Detail = z
    .object({ dispute: z.object({ id: z.uuid(), status: z.string() }).nullable().optional() })
    .parse((await tNow.request('GET', `/api/v1/lessons/${lesson2Id}`)).body);
  assert.equal(lesson2Detail.dispute?.id, disputeId);
  assert.equal(lesson2Detail.dispute?.status, 'open');

  // Admin queue: student/teacher forbidden, scheduling.view allowed, filtering by status works
  assert.equal((await sNow.request('GET', '/api/v1/admin/lesson-disputes')).status, 403);
  const queueRes = await viewerNow.request('GET', '/api/v1/admin/lesson-disputes?status=open');
  assert.equal(queueRes.status, 200);
  const queueItems = z
    .object({ items: z.array(z.object({ id: z.uuid(), status: z.string() })) })
    .parse(queueRes.body).items;
  assert.ok(queueItems.some((item) => item.id === disputeId && item.status === 'open'));

  // RBAC: scheduling.view-only admin cannot resolve
  assert.equal(
    (
      await viewerNow.request(
        'POST',
        `/api/v1/admin/lesson-disputes/${disputeId}/resolve`,
        { outcome: 'upheld', resolution_note: 'No permission' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    403,
  );

  // RBAC: operations_admin (has scheduling.manage, lacks billing.manage) CANNOT resolve with refund_credit or grant_bonus_credit
  assert.equal(
    (
      await opsNow.request(
        'POST',
        `/api/v1/admin/lesson-disputes/${disputeId}/resolve`,
        { outcome: 'refund_credit', resolution_note: 'Should fail without billing.manage' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await opsNow.request(
        'POST',
        `/api/v1/admin/lesson-disputes/${disputeId}/resolve`,
        { outcome: 'grant_bonus_credit', resolution_note: 'Should fail without billing.manage' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    403,
  );

  // Lock ordering test: hold FOR UPDATE on enrollment while superAdmin resolves refund_credit
  const resolveKey = randomUUID();
  const resolveBody = {
    outcome: 'refund_credit',
    resolution_note: 'Verified teacher absent from call logs',
  };
  const blocker = await ctx.fixtures.connect();
  await blocker.query('BEGIN');
  await blocker.query('SELECT id FROM enrollments WHERE id=$1 FOR UPDATE', [enrollmentId]);
  const pendingResolve = saNow.request(
    'POST',
    `/api/v1/admin/lesson-disputes/${disputeId}/resolve`,
    resolveBody,
    { 'Idempotency-Key': resolveKey },
  );
  try {
    let waiting = 0;
    const deadline = Date.now() + 1500;
    while (waiting < 1 && Date.now() < deadline) {
      const row = (
        await blocker.query<{ n: number }>(
          `SELECT COUNT(DISTINCT pid)::int AS n FROM pg_locks WHERE NOT granted AND (relation='enrollments'::regclass OR locktype='transactionid')`,
        )
      ).rows[0];
      waiting = row?.n ?? 0;
      if (waiting < 1) await delay(15);
    }
    assert.ok(waiting >= 1, 'Resolve must lock enrollments first');
  } finally {
    await blocker.query('COMMIT');
    blocker.release();
  }

  const resolvedRes = await pendingResolve;
  assert.equal(resolvedRes.status, 200);
  const resolvedBody = z
    .object({
      dispute: z.object({ id: z.uuid(), status: z.string() }),
      lesson: z.object({ id: z.uuid(), status: z.string() }),
      credits: z.object({ available: z.number(), reserved: z.number(), consumed: z.number() }),
    })
    .parse(resolvedRes.body);
  assert.equal(resolvedBody.dispute.status, 'resolved_refund');
  assert.equal(resolvedBody.lesson.status, 'teacher_no_show');
  assert.deepEqual(resolvedBody.credits, { available: 3, reserved: 0, consumed: 1 });

  // Ledger reflects +1 available, -1 consumed, kind='dispute_refund'
  const ledgerAfter = ledgerSchema.parse(
    (await sNow.request('GET', `/api/v1/enrollments/${enrollmentId}/credit-ledger`)).body,
  );
  assert.deepEqual(ledgerAfter.totals, { available: 3, reserved: 0, consumed: 1 });
  const refundEntry = ledgerAfter.items.find((item) => item.kind === 'dispute_refund');
  assert.ok(refundEntry);
  assert.equal(refundEntry.available_delta, 1);
  assert.equal(refundEntry.reserved_delta, 0);
  assert.equal(refundEntry.consumed_delta, -1);

  // Idempotent replay succeeds without double credit; second resolve without key fails 409 DISPUTE_ALREADY_RESOLVED
  const replayResolve = await saNow.request(
    'POST',
    `/api/v1/admin/lesson-disputes/${disputeId}/resolve`,
    resolveBody,
    { 'Idempotency-Key': resolveKey },
  );
  assert.equal(replayResolve.status, 200);
  const duplicateResolve = await saNow.request(
    'POST',
    `/api/v1/admin/lesson-disputes/${disputeId}/resolve`,
    { outcome: 'upheld', resolution_note: 'Too late' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(duplicateResolve.status, 409);

  // Verify email_outbox queued notifications for student and teacher
  const outboxCount = (
    await ctx.fixtures.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM email_outbox WHERE template_key = 'lesson.dispute_resolved' AND dedupe_key LIKE $1`,
      [`email:lesson_dispute:${disputeId}:%`],
    )
  ).rows[0]?.n;
  assert.equal(outboxCount, 2);
});

test('F04: teacher-no-show endpoint window, credit release, and grant_bonus_credit / upheld outcomes', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00.000Z');
  const superAdmin = await ctx.actor('admin');
  const opsAdmin = await ctx.actor('admin');
  await ctx.fixtures.query('DELETE FROM user_admin_roles WHERE user_id=$1', [opsAdmin.id]);
  await ctx.fixtures.query('INSERT INTO user_admin_roles(user_id, role_id) VALUES($1, $2)', [
    opsAdmin.id,
    SYSTEM_ROLE_IDS.operations_admin,
  ]);

  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const sa = await ctx.client(superAdmin);
  const t = await ctx.client(teacher);
  const s = await ctx.client(student);

  const enrollmentId = await setupCourseAndEnrollment(sa, student.id, teacher.id, 4);

  // Book 3 lessons:
  // L1: 2026-10-25T08:00Z (student reports teacher-no-show)
  // L2: 2026-10-26T08:00Z (completed -> disputed -> grant_bonus_credit)
  // L3: 2026-10-27T08:00Z (completed -> disputed -> upheld by operations_admin)
  const l1Id = await bookLesson(
    s,
    t,
    teacher.id,
    enrollmentId,
    '2026-10-25T08:00:00.000Z',
    '2026-10-25T10:00:00.000Z',
  );
  const l2Id = await bookLesson(
    s,
    t,
    teacher.id,
    enrollmentId,
    '2026-10-26T08:00:00.000Z',
    '2026-10-26T10:00:00.000Z',
  );
  const l3Id = await bookLesson(
    s,
    t,
    teacher.id,
    enrollmentId,
    '2026-10-27T08:00:00.000Z',
    '2026-10-27T10:00:00.000Z',
  );

  // Before starts_at + 15m -> 409 TOO_EARLY
  ctx.clock.instant = new Date('2026-10-25T08:14:00.000Z');
  let sNow = await ctx.client(student);
  assert.equal(
    (
      await sNow.request(
        'POST',
        `/api/v1/lessons/${l1Id}/teacher-no-show`,
        { version: 1, reason: 'Too early' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    409,
  );

  // Inside [starts_at + 15m, starts_at + 15m + 24h] -> 200 creates an OPEN dispute pending admin review (no unilateral student auto-refund per M-P0-01 / BS-01)
  ctx.clock.instant = new Date('2026-10-25T08:20:00.000Z');
  const noShowKey = randomUUID();
  const noShowRes = await sNow.request(
    'POST',
    `/api/v1/lessons/${l1Id}/teacher-no-show`,
    { version: 1, reason: 'Teacher did not join after 20 minutes' },
    { 'Idempotency-Key': noShowKey },
  );
  assert.equal(noShowRes.status, 200);
  const noShowBody = z
    .object({
      status: z.string(),
      credits: z.object({ available: z.number(), reserved: z.number(), consumed: z.number() }),
      dispute: z.object({ id: z.uuid(), status: z.string(), resolved_by: z.string().nullable() }),
    })
    .parse(noShowRes.body);
  assert.equal(noShowBody.status, 'scheduled');
  assert.equal(noShowBody.dispute.status, 'open');
  assert.equal(noShowBody.dispute.resolved_by, null);
  // 4 granted - 3 booked (3 reserved) = 1 available, 3 reserved, 0 consumed (unchanged until admin resolves)
  assert.deepEqual(noShowBody.credits, { available: 1, reserved: 3, consumed: 0 });

  // Admin reviews and approves refund_credit -> transitions L1 to teacher_no_show and releases 1 credit
  const saAtNoShow = await ctx.client(superAdmin);
  const resolveL1Res = await saAtNoShow.request(
    'POST',
    `/api/v1/admin/lesson-disputes/${noShowBody.dispute.id}/resolve`,
    { outcome: 'refund_credit', resolution_note: 'Confirmed teacher absence' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(resolveL1Res.status, 200);
  const resolveL1Body = z
    .object({
      lesson: z.object({ status: z.string() }),
      credits: z.object({ available: z.number(), reserved: z.number(), consumed: z.number() }),
    })
    .parse(resolveL1Res.body);
  assert.equal(resolveL1Body.lesson.status, 'teacher_no_show');
  // 4 granted - 3 booked + 1 refunded = 2 available, 2 reserved, 0 consumed
  assert.deepEqual(resolveL1Body.credits, { available: 2, reserved: 2, consumed: 0 });

  // Complete L2 and L3
  ctx.clock.instant = new Date('2026-10-27T10:00:00.000Z');
  const tNow = await ctx.client(teacher);
  sNow = await ctx.client(student);
  const saNow = await ctx.client(superAdmin);
  const opsNow = await ctx.client(opsAdmin);
  assert.equal(
    (
      await tNow.request(
        'POST',
        `/api/v1/lessons/${l2Id}/completions`,
        { attendance: 'attended', summary: 'Audio issues', version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await tNow.request(
        'POST',
        `/api/v1/lessons/${l3Id}/completions`,
        { attendance: 'attended', summary: 'Normal class', version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  // Student disputes L2 (technical_issue) and L3 (other)
  const d2Id = valueId(
    (
      await sNow.request(
        'POST',
        `/api/v1/lessons/${l2Id}/disputes`,
        { reason_code: 'technical_issue', description: 'Severe platform lag for 30 minutes' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  const d3Id = valueId(
    (
      await sNow.request(
        'POST',
        `/api/v1/lessons/${l3Id}/disputes`,
        { reason_code: 'other', description: 'Dispute test for upheld' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );

  // SuperAdmin grants bonus credit for L2 -> L2 stays completed, +1 available (admin_compensation)
  const bonusRes = await saNow.request(
    'POST',
    `/api/v1/admin/lesson-disputes/${d2Id}/resolve`,
    { outcome: 'grant_bonus_credit', resolution_note: 'Granted 1 makeup session' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(bonusRes.status, 200);
  const bonusBody = z
    .object({
      dispute: z.object({ status: z.string() }),
      lesson: z.object({ status: z.string() }),
      credits: z.object({ available: z.number(), reserved: z.number(), consumed: z.number() }),
    })
    .parse(bonusRes.body);
  assert.equal(bonusBody.dispute.status, 'resolved_refund');
  assert.equal(bonusBody.lesson.status, 'completed');
  assert.deepEqual(bonusBody.credits, { available: 3, reserved: 0, consumed: 2 });

  // Operations admin (without billing.manage) CAN resolve upheld (no credit mutation)
  const upheldRes = await opsNow.request(
    'POST',
    `/api/v1/admin/lesson-disputes/${d3Id}/resolve`,
    { outcome: 'upheld', resolution_note: 'Lesson delivered in full' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(upheldRes.status, 200);
  const upheldBody = z
    .object({
      dispute: z.object({ status: z.string() }),
      lesson: z.object({ status: z.string() }),
      credits: z.object({ available: z.number(), reserved: z.number(), consumed: z.number() }),
    })
    .parse(upheldRes.body);
  assert.equal(upheldBody.dispute.status, 'resolved_upheld');
  assert.equal(upheldBody.lesson.status, 'completed');
  assert.deepEqual(upheldBody.credits, { available: 3, reserved: 0, consumed: 2 });
});

test('F04: student >24h teacher-no-show rejected, admin overdue teacher-no-show allowed, cancelled refund_credit, GET lesson dispute & pagination', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00.000Z');
  const superAdmin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const outsider = await ctx.actor('student');

  const sa = await ctx.client(superAdmin);
  const t = await ctx.client(teacher);
  const s = await ctx.client(student);

  const enrollmentId = await setupCourseAndEnrollment(sa, student.id, teacher.id, 4);
  const l1Id = await bookLesson(
    s,
    t,
    teacher.id,
    enrollmentId,
    '2026-10-25T08:00:00.000Z',
    '2026-10-25T10:00:00.000Z',
  );
  const l2Id = await bookLesson(
    s,
    t,
    teacher.id,
    enrollmentId,
    '2026-10-26T08:00:00.000Z',
    '2026-10-26T10:00:00.000Z',
  );

  // Move >24h past 2026-10-25T08:15Z -> student cannot report teacher-no-show, admin CAN
  ctx.clock.instant = new Date('2026-10-26T10:00:00.000Z');
  const sNow = await ctx.client(student);
  const tNow = await ctx.client(teacher);
  const saNow = await ctx.client(superAdmin);
  const oNow = await ctx.client(outsider);

  const lateStudentNoShow = await sNow.request(
    'POST',
    `/api/v1/lessons/${l1Id}/teacher-no-show`,
    { version: 1, reason: 'Too late for self report' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(lateStudentNoShow.status, 409);
  assert.equal(
    z.object({ code: z.string() }).parse(lateStudentNoShow.body).code,
    'DISPUTE_WINDOW_CLOSED',
  );

  const adminOverdueNoShow = await saNow.request(
    'POST',
    `/api/v1/lessons/${l1Id}/teacher-no-show`,
    { version: 1, reason: 'Admin confirmed overdue teacher absence' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(adminOverdueNoShow.status, 200);
  assert.equal(
    z.object({ status: z.string() }).parse(adminOverdueNoShow.body).status,
    'teacher_no_show',
  );

  // Complete L2, dispute it, resolve with target_lesson_status: 'cancelled'
  assert.equal(
    (
      await tNow.request(
        'POST',
        `/api/v1/lessons/${l2Id}/completions`,
        { attendance: 'attended', summary: 'Ended early', version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  const d2Id = valueId(
    (
      await sNow.request(
        'POST',
        `/api/v1/lessons/${l2Id}/disputes`,
        { reason_code: 'short_lesson', description: 'Only 10 minutes' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );

  assert.equal((await sNow.request('GET', `/api/v1/lessons/${l2Id}/dispute`)).status, 200);
  assert.equal((await tNow.request('GET', `/api/v1/lessons/${l2Id}/dispute`)).status, 200);
  assert.equal((await oNow.request('GET', `/api/v1/lessons/${l2Id}/dispute`)).status, 404);

  const cancelRefundRes = await saNow.request(
    'POST',
    `/api/v1/admin/lesson-disputes/${d2Id}/resolve`,
    {
      outcome: 'refund_credit',
      target_lesson_status: 'cancelled',
      resolution_note: 'Cancelled with credit refund',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cancelRefundRes.status, 200);
  const cancelRefundBody = z
    .object({
      lesson: z.object({ status: z.string(), cancellation_policy: z.string().nullable() }),
      credits: z.object({ available: z.number(), reserved: z.number(), consumed: z.number() }),
    })
    .parse(cancelRefundRes.body);
  assert.equal(cancelRefundBody.lesson.status, 'cancelled');
  assert.equal(cancelRefundBody.lesson.cancellation_policy, 'refundable');
  assert.deepEqual(cancelRefundBody.credits, { available: 4, reserved: 0, consumed: 0 });

  // Cursor pagination check on /admin/lesson-disputes
  const page1 = z
    .object({
      items: z.array(z.object({ id: z.uuid() })),
      next_cursor: z.string().nullable(),
    })
    .parse(
      (await saNow.request('GET', '/api/v1/admin/lesson-disputes?status=resolved_refund&limit=1'))
        .body,
    );
  assert.equal(page1.items.length, 1);
  assert.ok(page1.next_cursor);
  const page2 = z
    .object({
      items: z.array(z.object({ id: z.uuid() })),
      next_cursor: z.string().nullable(),
    })
    .parse(
      (
        await saNow.request(
          'GET',
          `/api/v1/admin/lesson-disputes?status=resolved_refund&limit=1&cursor=${encodeURIComponent(page1.next_cursor)}`,
        )
      ).body,
    );
  assert.equal(page2.items.length, 1);
  assert.notEqual(page1.items[0]?.id, page2.items[0]?.id);
});
