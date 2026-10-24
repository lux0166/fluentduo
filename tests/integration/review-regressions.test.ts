import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';
import { creditBalance } from '../../apps/api/src/modules/billing/billing.public';
import { testApp, objectBody, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

async function enrollment() {
  const admin = await ctx.actor('admin');
  const mentor = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const academics = ctx.app.get(AcademicsService);
  const course = await academics.createCourse(admin, {
    code: randomUUID(),
    title: 'Review regression fixture',
    package_units: 3,
    price_vnd: 300000,
  });
  const row = await academics.createEnrollment(admin, {
    student_id: student.id,
    mentor_id: mentor.id,
    course_id: course.id,
  });
  return { admin, mentor, student, row };
}

test('HTTP booking and cancellation replays deny a former admin while authorized replays never repeat movements', async () => {
  const { admin, mentor, student, row } = await enrollment();
  await ctx.fixtures.query("INSERT INTO user_roles(user_id,role) VALUES($1,'student')", [admin.id]);
  await ctx.fixtures.query('INSERT INTO student_profiles(user_id) VALUES($1)', [admin.id]);
  const billing = ctx.app.get(BillingService);
  const payment = await billing.create(
    admin,
    {
      enrollment_id: row.id,
      amount_vnd: 300000,
      credit_units: 3,
      method: 'cash',
      reference: randomUUID(),
    },
    randomUUID(),
  );
  await billing.action(
    admin,
    valueId(payment.body),
    { version: 1, reason: 'Verified fixture' },
    'confirm',
    randomUUID(),
  );
  const availability = await ctx.app.get(AvailabilityService).create(mentor, {
    teacher_id: mentor.id,
    starts_at: '2026-10-26T08:00:00Z',
    ends_at: '2026-10-26T12:00:00Z',
  });
  const client = await ctx.client(admin);
  const input = {
    enrollment_id: row.id,
    availability_id: availability.id,
    starts_at: '2026-10-26T09:00:00Z',
  };
  const bookingKey = randomUUID();
  const booked = await client.request('POST', '/api/v1/lessons', input, {
    'Idempotency-Key': bookingKey,
  });
  assert.equal(booked.status, 201);
  const lessonId = valueId(booked.body);
  const cancelPath = `/api/v1/lessons/${lessonId}/cancellations`;
  const cancellation = { version: 1, reason: 'Center cancellation fixture' };
  const cancellationKey = randomUUID();
  const cancelled = await client.request('POST', cancelPath, cancellation, {
    'Idempotency-Key': cancellationKey,
  });
  assert.equal(cancelled.status, 200);
  assert.deepEqual(
    (await client.request('POST', '/api/v1/lessons', input, { 'Idempotency-Key': bookingKey }))
      .body,
    booked.body,
  );
  assert.deepEqual(
    (await client.request('POST', cancelPath, cancellation, { 'Idempotency-Key': cancellationKey }))
      .body,
    cancelled.body,
  );
  assert.deepEqual(await creditBalance(ctx.db, row.id), { available: 3, reserved: 0, consumed: 0 });
  const before = (
    await ctx.db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM credit_entries WHERE lesson_id=$1',
      [lessonId],
    )
  ).rows[0]?.n;
  assert.equal(before, 2);

  // Operational role changes are represented by fixture SQL; sessions resolve roles anew.
  await ctx.fixtures.query("DELETE FROM user_roles WHERE user_id=$1 AND role='admin'", [admin.id]);
  assert.equal((await client.request('GET', `/api/v1/lessons/${lessonId}`)).status, 404);
  assert.equal(
    (await client.request('POST', '/api/v1/lessons', input, { 'Idempotency-Key': randomUUID() }))
      .status,
    404,
  );
  const denied = await Promise.all([
    client.request('POST', '/api/v1/lessons', input, { 'Idempotency-Key': bookingKey }),
    client.request('POST', cancelPath, cancellation, { 'Idempotency-Key': cancellationKey }),
  ]);
  assert.deepEqual(
    denied.map((response) => response.status),
    [404, 404],
  );
  for (const response of denied) {
    assert.equal(objectBody(response.body).code, 'NOT_FOUND');
    assert.equal(objectBody(response.body).student_id, undefined);
  }
  const after = (
    await ctx.db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM credit_entries WHERE lesson_id=$1',
      [lessonId],
    )
  ).rows[0]?.n;
  assert.equal(after, before);
  const owner = await ctx.client(student);
  assert.equal((await owner.request('GET', `/api/v1/lessons/${lessonId}`)).status, 200);
});

test('HTTP draft creation rejects a stale base even when different plan revisions both have row version one', async () => {
  const { mentor, row } = await enrollment();
  const client = await ctx.client(mentor);
  const route = `/api/v1/enrollments/${row.id}/learning-plans`;
  const items = [
    {
      skill: 'speaking',
      objective: 'Describe a familiar topic',
      target_score: 60,
      target_date: null,
    },
  ];
  const initial = await client.request('POST', route, {
    goal: 'Initial draft',
    items,
    base_plan_id: null,
    base_version: 0,
  });
  assert.equal(initial.status, 201);
  const outcomes = await Promise.all(
    ['Left', 'Right'].map((label) =>
      client.request('POST', route, {
        goal: `Draft ${label}`,
        items,
        base_plan_id: valueId(initial.body),
        base_version: 1,
      }),
    ),
  );
  assert.deepEqual(outcomes.map((response) => response.status).sort(), [201, 409]);
  const loser = outcomes.find((response) => response.status === 409);
  assert.equal(objectBody(loser?.body).code, 'VERSION_CONFLICT');
  const winner = outcomes.find((response) => response.status === 201);
  const latestId = valueId(winner?.body);
  assert.equal(objectBody(winner?.body).version, 1, 'New rows may still start at version one');
  const stale = await client.request('POST', route, {
    goal: 'Stale original base',
    items,
    base_plan_id: valueId(initial.body),
    base_version: 1,
  });
  assert.equal(stale.status, 409);
  const edited = await client.request('PATCH', `/api/v1/learning-plans/${latestId}`, {
    goal: 'Edited latest draft',
    items,
    version: 1,
  });
  assert.equal(edited.status, 200);
  const staleVersion = await client.request('POST', route, {
    goal: 'Right ID but stale row version',
    items,
    base_plan_id: latestId,
    base_version: 1,
  });
  assert.equal(staleVersion.status, 409);
  const next = await client.request('POST', route, {
    goal: 'Current ID and version',
    items,
    base_plan_id: latestId,
    base_version: 2,
  });
  assert.equal(next.status, 201);
  for (const invalid of [
    { base_version: 0 },
    { base_plan_id: latestId, base_version: 0 },
    { base_plan_id: null, base_version: 1 },
  ]) {
    assert.equal(
      (await client.request('POST', route, { goal: 'Invalid base', items, ...invalid })).status,
      422,
    );
  }
});
