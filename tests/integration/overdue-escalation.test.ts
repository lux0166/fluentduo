import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { OverdueLessonEscalationService } from '../../apps/api/src/modules/scheduling/overdue-escalation.service';
import { SYSTEM_ROLE_IDS } from '../../apps/api/src/shared/authorization/permissions';
import { testApp, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

test('OverdueLessonEscalationService reminds teacher at +2h and escalates to scheduling admins at +24h idempotently', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00.000Z');
  // Isolate from unclosed scheduled lessons left behind by earlier integration suites in the shared test DB
  await ctx.fixtures.query(
    `UPDATE lessons
     SET overdue_reminded_at = COALESCE(overdue_reminded_at, NOW()),
         overdue_escalated_at = COALESCE(overdue_escalated_at, NOW())
     WHERE status = 'scheduled' AND (overdue_reminded_at IS NULL OR overdue_escalated_at IS NULL)`,
  );
  const suffix = randomUUID().slice(0, 8);
  const schedulingAdmin = await ctx.actor('admin');
  const financeOnlyAdmin = await ctx.actor('admin');
  // Reassign financeOnlyAdmin to finance_admin role (which lacks scheduling.view / scheduling.manage)
  await ctx.fixtures.query('DELETE FROM user_admin_roles WHERE user_id=$1', [financeOnlyAdmin.id]);
  await ctx.fixtures.query('INSERT INTO user_admin_roles(user_id, role_id) VALUES($1, $2)', [
    financeOnlyAdmin.id,
    SYSTEM_ROLE_IDS.finance_admin,
  ]);

  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const a = await ctx.client(schedulingAdmin);
  const t = await ctx.client(teacher);
  const s = await ctx.client(student);

  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: `ESC-${suffix}`,
    title: 'Overdue Escalation Course',
    package_units: 4,
    price_vnd: 1_200_000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201);

  const enrollRes = await a.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: student.id,
      mentor_id: teacher.id,
      course_id: valueId(courseRes.body),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollRes.status, 201);
  const enrollmentId = valueId(enrollRes.body);

  const payRes = await a.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 1_200_000,
      credit_units: 4,
      method: 'cash',
      reference: `ESC-PAY-${suffix}`,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  const payId = valueId(payRes.body);
  assert.equal(
    (
      await a.request(
        'POST',
        `/api/v1/payment-records/${payId}/confirmations`,
        { version: 1, reason: 'Confirmed' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  const avail1 = valueId(
    (
      await t.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: teacher.id,
        starts_at: '2026-10-25T08:00:00.000Z',
        ends_at: '2026-10-25T10:00:00.000Z',
      })
    ).body,
  );
  const avail2 = valueId(
    (
      await t.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: teacher.id,
        starts_at: '2026-10-26T08:00:00.000Z',
        ends_at: '2026-10-26T10:00:00.000Z',
      })
    ).body,
  );

  // Lesson 1: 08:00 - 09:00 UTC on 2026-10-25 (stays scheduled -> overdue)
  const lesson1Id = valueId(
    (
      await s.request(
        'POST',
        '/api/v1/lessons',
        {
          enrollment_id: enrollmentId,
          availability_id: avail1,
          starts_at: '2026-10-25T08:00:00.000Z',
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );

  // Lesson 2: 08:00 - 09:00 UTC on 2026-10-26 (completed -> must NEVER escalate)
  const lesson2Id = valueId(
    (
      await s.request(
        'POST',
        '/api/v1/lessons',
        {
          enrollment_id: enrollmentId,
          availability_id: avail2,
          starts_at: '2026-10-26T08:00:00.000Z',
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  ctx.clock.instant = new Date('2026-10-26T09:05:00.000Z');
  const tAfter = await ctx.client(teacher);
  const completeRes = await tAfter.request(
    'POST',
    `/api/v1/lessons/${lesson2Id}/completions`,
    { attendance: 'attended', summary: 'Completed on time.', version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(completeRes.status, 200);

  // Create lesson 3 at 2026-10-28T08:00:00Z (ends_at = 09:00Z) after resetting clock for booking window
  ctx.clock.instant = new Date('2026-10-24T00:00:00.000Z');
  const tBook = await ctx.client(teacher);
  const sBook = await ctx.client(student);
  const avail3 = valueId(
    (
      await tBook.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: teacher.id,
        starts_at: '2026-10-28T08:00:00.000Z',
        ends_at: '2026-10-28T10:00:00.000Z',
      })
    ).body,
  );
  const lesson3Id = valueId(
    (
      await sBook.request(
        'POST',
        '/api/v1/lessons',
        {
          enrollment_id: enrollmentId,
          availability_id: avail3,
          starts_at: '2026-10-28T08:00:00.000Z',
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );

  const escalation = ctx.app.get(OverdueLessonEscalationService);

  // At 2026-10-25T10:59:00Z (< 2h after lesson1 ends_at 09:00Z): nothing happens
  ctx.clock.instant = new Date('2026-10-25T10:59:00.000Z');
  const sweepEarly = await escalation.runSweep();
  assert.equal(sweepEarly.reminded, 0);
  assert.equal(sweepEarly.escalated, 0);

  // At 2026-10-25T11:01:00Z (> 2h after lesson1 ends_at): lesson1 gets teacher reminder, lesson3 is still in future
  ctx.clock.instant = new Date('2026-10-25T11:01:00.000Z');
  const sweep2h = await escalation.runSweep();
  assert.equal(sweep2h.reminded, 1);
  assert.equal(sweep2h.escalated, 0);

  const l1After2h = (
    await ctx.fixtures.query<{
      overdue_reminded_at: Date | null;
      overdue_escalated_at: Date | null;
      version: number;
    }>('SELECT overdue_reminded_at, overdue_escalated_at, version FROM lessons WHERE id=$1', [
      lesson1Id,
    ])
  ).rows[0];
  assert.equal(l1After2h?.overdue_reminded_at?.toISOString(), '2026-10-25T11:01:00.000Z');
  assert.equal(l1After2h?.overdue_escalated_at, null);
  assert.equal(l1After2h?.version, 1);

  const teacherNotifs = (
    await ctx.fixtures.query<{ id: string }>(
      'SELECT id FROM notifications WHERE user_id=$1 AND lesson_id=$2 AND dedupe_key LIKE $3',
      [teacher.id, lesson1Id, `lesson:${lesson1Id}:overdue_reminder:%`],
    )
  ).rows;
  assert.equal(teacherNotifs.length, 1);

  const teacherOutbox = (
    await ctx.fixtures.query<{ id: string; template_key: string }>(
      `SELECT id, template_key FROM email_outbox WHERE user_id=$1 AND template_key='lesson.overdue_reminder'`,
      [teacher.id],
    )
  ).rows;
  assert.equal(teacherOutbox.length, 1);

  // Re-running at +3h must NOT duplicate reminder
  ctx.clock.instant = new Date('2026-10-25T12:00:00.000Z');
  const sweepRepeat = await escalation.runSweep();
  assert.equal(sweepRepeat.reminded, 0);
  assert.equal(sweepRepeat.escalated, 0);

  // At 2026-10-26T09:05:00Z (> 24h after lesson1 ends_at): lesson1 escalates to scheduling admin
  ctx.clock.instant = new Date('2026-10-26T09:05:00.000Z');
  const sweep24h = await escalation.runSweep();
  assert.equal(sweep24h.reminded, 0);
  assert.equal(sweep24h.escalated, 1);

  const l1After24h = (
    await ctx.fixtures.query<{ overdue_escalated_at: Date | null }>(
      'SELECT overdue_escalated_at FROM lessons WHERE id=$1',
      [lesson1Id],
    )
  ).rows[0];
  assert.equal(l1After24h?.overdue_escalated_at?.toISOString(), '2026-10-26T09:05:00.000Z');

  const schedAdminNotifs = (
    await ctx.fixtures.query<{ id: string }>(
      'SELECT id FROM notifications WHERE user_id=$1 AND lesson_id=$2',
      [schedulingAdmin.id, lesson1Id],
    )
  ).rows;
  assert.equal(schedAdminNotifs.length, 1);

  const financeOnlyNotifs = (
    await ctx.fixtures.query<{ id: string }>(
      'SELECT id FROM notifications WHERE user_id=$1 AND lesson_id=$2',
      [financeOnlyAdmin.id, lesson1Id],
    )
  ).rows;
  assert.equal(financeOnlyNotifs.length, 0);

  // At 2026-10-29T12:00:00Z (> 24h after both lesson2 (completed) and lesson3 (scheduled)):
  // lesson3 gets BOTH reminded and escalated in one sweep, lesson2 is untouched!
  ctx.clock.instant = new Date('2026-10-29T12:00:00.000Z');
  const sweepBoth = await escalation.runSweep();
  assert.equal(sweepBoth.reminded, 1);
  assert.equal(sweepBoth.escalated, 1);

  const l2Row = (
    await ctx.fixtures.query<{
      overdue_reminded_at: Date | null;
      overdue_escalated_at: Date | null;
    }>('SELECT overdue_reminded_at, overdue_escalated_at FROM lessons WHERE id=$1', [lesson2Id])
  ).rows[0];
  assert.equal(l2Row?.overdue_reminded_at, null);
  assert.equal(l2Row?.overdue_escalated_at, null);

  const l3Row = (
    await ctx.fixtures.query<{
      overdue_reminded_at: Date | null;
      overdue_escalated_at: Date | null;
    }>('SELECT overdue_reminded_at, overdue_escalated_at FROM lessons WHERE id=$1', [lesson3Id])
  ).rows[0];
  assert.equal(l3Row?.overdue_reminded_at?.toISOString(), '2026-10-29T12:00:00.000Z');
  assert.equal(l3Row?.overdue_escalated_at?.toISOString(), '2026-10-29T12:00:00.000Z');

  // Final idempotency check
  const sweepIdem = await escalation.runSweep();
  assert.equal(sweepIdem.reminded, 0);
  assert.equal(sweepIdem.escalated, 0);
});
