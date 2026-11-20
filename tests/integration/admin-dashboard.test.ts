import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { testApp, objectBody } from '../helpers/test-app';
import { DashboardService } from '../../apps/api/src/modules/admin/dashboard.service';
import { AppError } from '../../apps/api/src/shared/errors/app-error';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});
const path = '/api/v1/admin/dashboard?from=2026-10-24&to=2026-10-24';

test('dashboard requires admin, including mixed-role access and fresh revoked permission', async () => {
  assert.equal((await fetch(ctx.base + path)).status, 401);
  for (const role of ['student', 'teacher'] as const) {
    const user = await ctx.actor(role);
    const client = await ctx.client(user);
    assert.equal((await client.request('GET', path)).status, 403);
  }
  const admin = await ctx.actor('admin');
  await ctx.fixtures.query(
    "INSERT INTO user_roles(user_id,role) VALUES($1,'teacher'),($1,'student')",
    [admin.id],
  );
  const client = await ctx.client(admin);
  assert.equal((await client.request('GET', path)).status, 200);
  await ctx.fixtures.query("DELETE FROM user_roles WHERE user_id=$1 AND role='admin'", [admin.id]);
  assert.equal((await client.request('GET', path)).status, 403);
  const denied = (error: unknown) => error instanceof AppError && error.status === 403;
  const query = { from: '2026-10-24', to: '2026-10-24' };
  await assert.rejects(ctx.app.get(DashboardService).overview(admin, query), denied);
  const blocked = await ctx.actor('admin');
  await ctx.fixtures.query("UPDATE users SET status='blocked' WHERE id=$1", [blocked.id]);
  await assert.rejects(ctx.app.get(DashboardService).overview(blocked, query), denied);
});

test('dashboard validates real inclusive VN calendar ranges, maximum 90 days and strict parameters', async () => {
  const client = await ctx.client(await ctx.actor('admin'));
  for (const query of [
    '',
    '?from=2026-02-30&to=2026-03-01',
    '?from=2026-10-25&to=2026-10-24',
    '?from=2026-01-01&to=2026-04-01',
    '?from=2026-10-24T00:00:00Z&to=2026-10-25',
    '?from=2026-10-24&to=2026-10-24&teacher_id=all',
  ])
    assert.equal(
      (await client.request('GET', '/api/v1/admin/dashboard' + query)).status,
      422,
      query,
    );
  assert.equal(
    (await client.request('GET', '/api/v1/admin/dashboard?from=2026-01-01&to=2026-03-31')).status,
    200,
  );
});

test('dashboard reports a bounded consistent aggregate using VN boundaries, confirmation time, statuses and ledger credits', async () => {
  ctx.clock.instant = new Date('2026-10-24T16:59:59Z');
  const admin = await ctx.actor('admin');
  const client = await ctx.client(admin);
  const initial = await client.request('GET', path);
  assert.equal(initial.status, 200);
  const base = objectBody(initial.body);
  const baselineCounts = objectBody(base.counts);
  const baselineReceipts = objectBody(base.receipts);
  const student = await ctx.actor('student'),
    teacher = await ctx.actor('teacher');
  const blocked = await ctx.actor('student');
  await ctx.fixtures.query("UPDATE users SET status='blocked' WHERE id=$1", [blocked.id]);
  const course = randomUUID();
  await ctx.fixtures.query(
    'INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,$3,8,2400000)',
    [course, course, 'Dashboard integration'],
  );
  const enrollment = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd)
    VALUES($1,$2,$3,$4,'Dashboard integration',8,2400000)`,
    [enrollment, student.id, teacher.id, course],
  );
  for (const [status, instant, amount] of [
    ['confirmed', '2026-10-23T16:59:59.999Z', 100],
    ['confirmed', '2026-10-23T17:00:00Z', 200],
    ['confirmed', '2026-10-24T16:59:59.999Z', 300],
    ['confirmed', '2026-10-24T17:00:00Z', 400],
    ['pending', null, 500],
    ['voided', null, 600],
  ] as const) {
    await ctx.fixtures.query(
      `INSERT INTO payment_records(id,enrollment_id,amount_vnd,credit_units,method,reference,status,confirmed_by,confirmed_at,created_at)
      VALUES($1::uuid,$2,$3,1,'cash',$1::text,$4,$5,$6,'2026-10-01')`,
      [randomUUID(), enrollment, amount, status, instant ? admin.id : null, instant],
    );
  }
  const lessonIds: string[] = [];
  for (const [starts, status] of [
    ['2026-10-23T16:00:00Z', 'scheduled'],
    ['2026-10-23T17:00:00Z', 'scheduled'],
    ['2026-10-24T16:00:00Z', 'scheduled'],
    ['2026-10-24T17:00:00Z', 'scheduled'],
    ['2026-10-24T08:00:00Z', 'completed'],
    ['2026-10-24T10:00:00Z', 'cancelled'],
  ] as const) {
    const availability = randomUUID(),
      lesson = randomUUID();
    lessonIds.push(lesson);
    await ctx.fixtures.query(
      `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$3::timestamptz+interval '1 hour')`,
      [availability, teacher.id, starts],
    );
    await ctx.fixtures.query(
      `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,ended_at,cancelled_at,cancellation_policy,cancellation_reason)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        lesson,
        enrollment,
        availability,
        starts,
        status,
        status === 'completed' ? '2026-10-24T09:00:00Z' : null,
        status === 'cancelled' ? '2026-10-24T09:00:00Z' : null,
        status === 'cancelled' ? 'refundable' : null,
        status === 'cancelled' ? 'Fixture cancellation' : null,
      ],
    );
  }
  const response = await client.request('GET', path);
  assert.equal(response.status, 200);
  const data = objectBody(response.body),
    counts = objectBody(data.counts),
    receipts = objectBody(data.receipts);
  assert.equal(counts.active_students, Number(baselineCounts.active_students) + 1);
  assert.equal(counts.active_teachers, Number(baselineCounts.active_teachers) + 1);
  assert.equal(counts.active_enrollments, Number(baselineCounts.active_enrollments) + 1);
  assert.equal(counts.active_courses, Number(baselineCounts.active_courses) + 1);
  assert.equal(receipts.amount_vnd, Number(baselineReceipts.amount_vnd) + 500);
  assert.equal(receipts.count, Number(baselineReceipts.count) + 2);
  assert.equal(data.today, '2026-10-24');
  assert.equal(data.from_instant, '2026-10-23T17:00:00.000Z');
  assert.equal(data.to_exclusive, '2026-10-24T17:00:00.000Z');
  const today = objectBody(data.lessons_today),
    overdue = objectBody(data.overdue_lessons);
  assert.equal(today.count, Number(objectBody(base.lessons_today).count) + 3);
  assert.equal(overdue.count, Number(objectBody(base.overdue_lessons).count) + 2);
  assert.ok((today.items as unknown[]).length <= 12);
  assert.ok((overdue.items as unknown[]).length <= 6);
  const low = objectBody(data.low_credits);
  assert.equal(low.count, Number(objectBody(base.low_credits).count) + 1);
  assert.ok((low.items as unknown[]).length <= 6);
  assert.ok((low.items as Array<{ available: number }>).every((row) => row.available <= 2));
  ctx.clock.instant = new Date('2026-10-24T17:00:00Z');
  const tomorrow = objectBody((await client.request('GET', path)).body);
  assert.equal(tomorrow.today, '2026-10-25');
  const expected = await ctx.fixtures.query<{ n: number }>(
    "SELECT COUNT(*)::int AS n FROM lessons WHERE starts_at>='2026-10-24T17:00:00Z' AND starts_at<'2026-10-25T17:00:00Z' AND status<>'cancelled'",
  );
  assert.equal(objectBody(tomorrow.lessons_today).count, expected.rows[0]?.n);
});

test('dashboard queues retain exact counts beyond previews and exclude inactive enrollments and funded balances', async () => {
  const admin = await ctx.actor('admin'),
    student = await ctx.actor('student'),
    teacher = await ctx.actor('teacher');
  const client = await ctx.client(admin),
    baseline = objectBody((await client.request('GET', path)).body);
  const course = randomUUID();
  await ctx.fixtures.query(
    "INSERT INTO courses(id,code,title,package_units,price_vnd,active) VALUES($1,$2,'Closed catalog fixture',8,1000,FALSE)",
    [course, course],
  );
  for (let index = 0; index < 17; index++) {
    const enrollment = randomUUID(),
      status = index === 13 ? 'paused' : index === 14 ? 'closed' : 'active';
    await ctx.fixtures.query(
      `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd,status)
      VALUES($1,$2,$3,$4,'Queue enrollment',8,1000,$5)`,
      [enrollment, student.id, teacher.id, course, status],
    );
    if (index < 13)
      await ctx.fixtures.query(
        `INSERT INTO payment_records(id,enrollment_id,amount_vnd,credit_units,method,reference,created_at)
      VALUES($1::uuid,$2,1000,1,'cash',$1::text,'2026-01-01')`,
        [randomUUID(), enrollment],
      );
    if (index >= 15) {
      const payment = randomUUID();
      await ctx.fixtures.query(
        `INSERT INTO payment_records(id,enrollment_id,amount_vnd,credit_units,method,reference,status,confirmed_by,confirmed_at)
        VALUES($1::uuid,$2,1000,$3,'cash',$1::text,'confirmed',$4,'2026-10-26')`,
        [payment, enrollment, index === 15 ? 3 : 2, admin.id],
      );
      await ctx.fixtures.query(
        'INSERT INTO credit_movements(id,payment_id,actor_id) VALUES($1,$2,$3)',
        [randomUUID(), payment, admin.id],
      );
    }
  }
  for (const status of ['pending', 'pending', 'needs_information', 'rejected'] as const)
    await ctx.fixtures.query(
      `INSERT INTO admission_requests(id,kind,display_name,email,motivation,availability,status,request_key,request_hash)
    VALUES($1,'student','Queue applicant','queue@example.invalid','English for work','Evenings',$2,$3,'fixture')`,
      [randomUUID(), status, randomUUID()],
    );
  const response = await client.request('GET', path);
  assert.equal(response.status, 200);
  const data = objectBody(response.body);
  assert.equal(
    objectBody(data.counts).active_enrollments,
    Number(objectBody(baseline.counts).active_enrollments) + 15,
  );
  assert.equal(objectBody(data.counts).active_courses, objectBody(baseline.counts).active_courses);
  assert.equal(
    objectBody(data.pending_payments).count,
    Number(objectBody(baseline.pending_payments).count) + 13,
  );
  assert.equal((objectBody(data.pending_payments).items as unknown[]).length, 6);
  assert.equal(
    objectBody(data.low_credits).count,
    Number(objectBody(baseline.low_credits).count) + 14,
  );
  assert.equal((objectBody(data.low_credits).items as unknown[]).length, 6);
  assert.equal(
    objectBody(data.admissions).pending,
    Number(objectBody(baseline.admissions).pending) + 2,
  );
  assert.equal(
    objectBody(data.admissions).needs_information,
    Number(objectBody(baseline.admissions).needs_information) + 1,
  );
});
