import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import { migrate } from '../../database/migration-runner';
import { sqlIdentifier } from '../../database/local-guards';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { BookingService } from '../../apps/api/src/modules/scheduling/booking.service';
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

test('publishing an older draft cannot retire a newer published learning plan', async () => {
  const { mentor, student, row } = await enrollment();
  const teacherClient = await ctx.client(mentor);
  const learnerClient = await ctx.client(student);
  const route = `/api/v1/enrollments/${row.id}/learning-plans`;
  const items = [{ skill: 'speaking', objective: 'Describe a familiar topic' }];
  const old = await teacherClient.request('POST', route, {
    goal: 'Old draft',
    items,
    base_plan_id: null,
    base_version: 0,
  });
  assert.equal(old.status, 201);
  const latest = await teacherClient.request('POST', route, {
    goal: 'Newer draft',
    items,
    base_plan_id: valueId(old.body),
    base_version: 1,
  });
  assert.equal(latest.status, 201);
  const publish = (planId: string) =>
    teacherClient.request(
      'POST',
      `/api/v1/learning-plans/${planId}/publications`,
      { version: 1 },
      {
        'Idempotency-Key': randomUUID(),
      },
    );
  assert.equal((await publish(valueId(latest.body))).status, 200);
  const stale = await publish(valueId(old.body));
  assert.equal(stale.status, 409);
  assert.equal(objectBody(stale.body).code, 'VERSION_CONFLICT');
  const learner = await learnerClient.request('GET', route);
  assert.deepEqual((objectBody(learner.body).items as unknown[]).map(valueId), [
    valueId(latest.body),
  ]);
});

test('a student whose teacher role was revoked cannot see drafts even if still listed as mentor', async () => {
  const { admin, mentor, row } = await enrollment();
  await ctx.fixtures.query("INSERT INTO user_roles(user_id,role) VALUES($1,'student')", [
    mentor.id,
  ]);
  await ctx.fixtures.query('INSERT INTO student_profiles(user_id) VALUES($1)', [mentor.id]);
  const ownEnrollment = await ctx.app.get(AcademicsService).createEnrollment(admin, {
    student_id: mentor.id,
    mentor_id: mentor.id,
    course_id: row.course_id,
  });
  const client = await ctx.client(mentor);
  const plans = `/api/v1/enrollments/${ownEnrollment.id}/learning-plans`;
  const assessments = '/api/v1/assessments';
  const plan = await client.request('POST', plans, {
    goal: 'Private plan',
    items: [{ skill: 'speaking', objective: 'Prepare practice' }],
    base_plan_id: null,
    base_version: 0,
  });
  const assessment = await client.request('POST', assessments, {
    enrollment_id: ownEnrollment.id,
    rubric_version: 'internal-v1',
    scores: [],
  });
  assert.deepEqual([plan.status, assessment.status], [201, 201]);
  await ctx.fixtures.query("DELETE FROM user_roles WHERE user_id=$1 AND role='teacher'", [
    mentor.id,
  ]);
  const listedPlans = await client.request('GET', plans);
  const listedAssessments = await client.request(
    'GET',
    `${assessments}?enrollment_id=${ownEnrollment.id}`,
  );
  const detail = await client.request('GET', `${assessments}/${valueId(assessment.body)}`);
  const stages = await client.request(
    'GET',
    `/api/v1/learning-plans/${valueId(plan.body)}/stage-progress`,
  );
  assert.deepEqual(
    [listedPlans.status, listedAssessments.status, detail.status, stages.status],
    [200, 200, 404, 404],
  );
  assert.deepEqual(objectBody(listedPlans.body).items, []);
  assert.deepEqual(objectBody(listedAssessments.body).items, []);
});

test('a closed enrollment cannot gain credits by confirming a previously pending payment', async () => {
  const { admin, row } = await enrollment();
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
  const client = await ctx.client(admin);
  const closed = await client.request('PATCH', `/api/v1/enrollments/${row.id}`, {
    version: row.version,
    status: 'closed',
    reason: 'Close before confirmation',
  });
  assert.equal(closed.status, 200);
  const path = `/api/v1/payment-records/${valueId(payment.body)}`;
  const input = { version: 1, reason: 'Review pending payment' };
  const confirmation = await client.request('POST', `${path}/confirmations`, input, {
    'Idempotency-Key': randomUUID(),
  });
  assert.equal(confirmation.status, 409);
  assert.equal(objectBody(confirmation.body).code, 'INVALID_STATE');
  assert.deepEqual(await creditBalance(ctx.db, row.id), { available: 0, reserved: 0, consumed: 0 });
  assert.equal((await client.request('POST', `${path}/voids`, input)).status, 200);
});

test('runtime SQL cannot settle a reservation while its lesson is still scheduled', async () => {
  const { admin, mentor, student, row } = await enrollment();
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
    { version: 1, reason: 'Fixture receipt' },
    'confirm',
    randomUUID(),
  );
  const slot = await ctx.app.get(AvailabilityService).create(mentor, {
    teacher_id: mentor.id,
    starts_at: '2026-10-26T08:00:00Z',
    ends_at: '2026-10-26T12:00:00Z',
  });
  const lesson = await ctx.app.get(BookingService).book(
    student,
    {
      enrollment_id: row.id,
      availability_id: slot.id,
      starts_at: '2026-10-26T09:00:00Z',
    },
    randomUUID(),
  );
  for (const kind of ['release', 'consume']) {
    await assert.rejects(
      ctx.db.query(
        'INSERT INTO credit_movements(id,lesson_id,settlement_kind,actor_id) VALUES($1,$2,$3,$4)',
        [randomUUID(), valueId(lesson.body), kind, admin.id],
      ),
      { code: '23514' },
    );
  }
  assert.deepEqual(await creditBalance(ctx.db, row.id), { available: 2, reserved: 1, consumed: 0 });
});

test('concurrent admin blocks cannot leave the installation without an active administrator', async () => {
  const adminUrl = process.env.RESTORE_ADMIN_DATABASE_URL ?? process.env.TEST_ADMIN_DATABASE_URL;
  const runtimeUrl = process.env.TEST_DATABASE_URL;
  const migratorUrl = process.env.TEST_MIGRATOR_DATABASE_URL;
  assert.ok(adminUrl && runtimeUrl && migratorUrl);
  assert.ok(new URL(runtimeUrl).pathname.endsWith('_test'));
  assert.ok(new URL(migratorUrl).pathname.endsWith('_test'));
  const database = sqlIdentifier(`fluentduo_admin_${randomUUID().replaceAll('-', '')}_test`);
  const runtime = new URL(runtimeUrl);
  const migrator = new URL(migratorUrl);
  const name = database.slice(1, -1);
  runtime.pathname = migrator.pathname = `/${name}`;
  const dbAdmin = new Client({ connectionString: adminUrl });
  await dbAdmin.connect();
  let created = false;
  try {
    const owner = sqlIdentifier(decodeURIComponent(migrator.username));
    await dbAdmin.query(`CREATE DATABASE ${database} OWNER ${owner}`);
    created = true;
    await migrate(migrator.href);
    const isolated = await testApp({
      TEST_DATABASE_URL: runtime.href,
      TEST_MIGRATOR_DATABASE_URL: migrator.href,
    });
    try {
      const left = await isolated.actor('admin');
      const right = await isolated.actor('admin');
      const leftClient = await isolated.client(left);
      const rightClient = await isolated.client(right);
      const input = { status: 'blocked', version: 1 };
      const results = await Promise.all([
        leftClient.request('PATCH', `/api/v1/users/${left.id}`, input),
        rightClient.request('PATCH', `/api/v1/users/${right.id}`, input),
      ]);
      assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
      assert.equal(
        objectBody(results.find((result) => result.status === 409)?.body).code,
        'LAST_ACTIVE_ADMIN',
      );
      const surviving = results[0]?.status === 409 ? leftClient : rightClient;
      assert.equal((await surviving.request('GET', '/api/v1/auth/me')).status, 200);
    } finally {
      await isolated.close();
    }
  } finally {
    try {
      if (created) await dbAdmin.query(`DROP DATABASE ${database}`);
    } finally {
      await dbAdmin.end();
    }
  }
});
