import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';
import { migrate } from '../../database/migration-runner';
import { sqlIdentifier } from '../../database/local-guards';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { BookingService } from '../../apps/api/src/modules/scheduling/booking.service';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';
import { StageProgressService } from '../../apps/api/src/modules/learning/application/stage-progress.service';
import { QualityService } from '../../apps/api/src/modules/learning/application/quality.service';
import { creditBalance } from '../../apps/api/src/modules/billing/billing.public';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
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
  await assert.rejects(
    ctx.app.get(AcademicsService).createEnrollment(admin, {
      student_id: mentor.id,
      mentor_id: mentor.id,
      course_id: row.course_id,
    }),
    (error: unknown) => error instanceof AppError && error.code === 'SELF_MENTORING_NOT_ALLOWED',
  );
  const otherMentor = await ctx.actor('teacher');
  const ownEnrollment = await ctx.app.get(AcademicsService).createEnrollment(admin, {
    student_id: mentor.id,
    mentor_id: otherMentor.id,
    course_id: row.course_id,
  });
  const mentorClient = await ctx.client(otherMentor);
  const client = await ctx.client(mentor);
  const plans = `/api/v1/enrollments/${ownEnrollment.id}/learning-plans`;
  const assessments = '/api/v1/assessments';
  const plan = await mentorClient.request('POST', plans, {
    goal: 'Private plan',
    items: [{ skill: 'speaking', objective: 'Prepare practice' }],
    base_plan_id: null,
    base_version: 0,
  });
  const assessment = await mentorClient.request('POST', assessments, {
    enrollment_id: ownEnrollment.id,
    rubric_version: 'internal-v1',
    scores: [],
  });
  assert.deepEqual([plan.status, assessment.status], [201, 201]);
  const mentoredPlans = `/api/v1/enrollments/${row.id}/learning-plans`;
  const mentoredDraft = await client.request('POST', mentoredPlans, {
    goal: 'Mentored draft plan',
    items: [{ skill: 'speaking', objective: 'Guide learner' }],
    base_plan_id: null,
    base_version: 0,
  });
  assert.equal(mentoredDraft.status, 201);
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
  assert.equal((await client.request('GET', mentoredPlans)).status, 404);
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
  assert.equal(
    (await client.request('POST', `${path}/voids`, input, { 'Idempotency-Key': randomUUID() }))
      .status,
    200,
  );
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

test('blocking users releases future lessons/credits, blocks student bookings, and closed enrollments reject writes', async () => {
  const savedNow = ctx.clock.instant;
  try {
    ctx.clock.instant = new Date('2026-10-25T06:00:00Z');
    const { admin, mentor, student, row } = await enrollment();
    const otherTeacher = await ctx.actor('teacher');
    const adminClient = await ctx.client(admin);
    const mentorClient = await ctx.client(mentor);
    const studentClient = await ctx.client(student);

    const payment = await ctx.app.get(BillingService).create(
      admin,
      {
        enrollment_id: row.id,
        amount_vnd: 200000,
        credit_units: 2,
        method: 'cash',
        reference: randomUUID(),
      },
      randomUUID(),
    );
    await ctx.app
      .get(BillingService)
      .action(
        admin,
        valueId(payment.body),
        { version: 1, reason: 'Confirm' },
        'confirm',
        randomUUID(),
      );

    const slotPast = await ctx.app.get(AvailabilityService).create(mentor, {
      teacher_id: mentor.id,
      starts_at: '2026-10-25T10:00:00Z',
      ends_at: '2026-10-25T11:00:00Z',
    });
    const slotFuture = await ctx.app.get(AvailabilityService).create(mentor, {
      teacher_id: mentor.id,
      starts_at: '2026-10-26T10:00:00Z',
      ends_at: '2026-10-26T11:00:00Z',
    });
    const lessonPast = await studentClient.request(
      'POST',
      '/api/v1/lessons',
      { enrollment_id: row.id, availability_id: slotPast.id, starts_at: '2026-10-25T10:00:00Z' },
      { 'Idempotency-Key': randomUUID() },
    );
    const lessonFuture = await studentClient.request(
      'POST',
      '/api/v1/lessons',
      { enrollment_id: row.id, availability_id: slotFuture.id, starts_at: '2026-10-26T10:00:00Z' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(lessonPast.status, 201);
    assert.equal(lessonFuture.status, 201);
    assert.deepEqual(await creditBalance(ctx.db, row.id), {
      available: 0,
      reserved: 2,
      consumed: 0,
    });

    ctx.clock.instant = new Date('2026-10-25T12:00:00Z');
    const blockMentor = await adminClient.request('PATCH', `/api/v1/users/${mentor.id}`, {
      status: 'blocked',
      version: 1,
    });
    assert.equal(blockMentor.status, 200);
    assert.equal((await mentorClient.request('GET', '/api/v1/auth/me')).status, 401);
    assert.deepEqual(await creditBalance(ctx.db, row.id), {
      available: 1,
      reserved: 1,
      consumed: 0,
    });
    assert.equal(
      objectBody(
        (await adminClient.request('GET', `/api/v1/lessons/${valueId(lessonPast.body)}`)).body,
      ).status,
      'scheduled',
    );
    assert.equal(
      objectBody(
        (await adminClient.request('GET', `/api/v1/lessons/${valueId(lessonFuture.body)}`)).body,
      ).status,
      'cancelled',
    );

    const backupSlot = await ctx.app.get(AvailabilityService).create(otherTeacher, {
      teacher_id: otherTeacher.id,
      starts_at: '2026-10-27T10:00:00Z',
      ends_at: '2026-10-27T11:00:00Z',
    });
    const blockStudent = await adminClient.request('PATCH', `/api/v1/users/${student.id}`, {
      status: 'blocked',
      version: 1,
    });
    assert.equal(blockStudent.status, 200);
    const blockedBooking = await adminClient.request(
      'POST',
      '/api/v1/lessons',
      { enrollment_id: row.id, availability_id: backupSlot.id, starts_at: '2026-10-27T10:00:00Z' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(blockedBooking.status, 409);
    assert.equal(objectBody(blockedBooking.body).code, 'INVALID_STATE');

    const closable = await enrollment();
    const closableAdmin = await ctx.client(closable.admin);
    const closableMentor = await ctx.client(closable.mentor);
    const pendingPayment = await closableAdmin.request(
      'POST',
      '/api/v1/payment-records',
      {
        enrollment_id: closable.row.id,
        amount_vnd: 100000,
        credit_units: 1,
        method: 'cash',
        reference: randomUUID(),
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(pendingPayment.status, 201);
    const voided = await closableAdmin.request(
      'POST',
      `/api/v1/payment-records/${valueId(pendingPayment.body)}/voids`,
      { version: 1, reason: 'Duplicate entry' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(voided.status, 200);
    await assert.rejects(
      ctx.db.query("UPDATE payment_records SET reference='tamper-voided' WHERE id=$1", [
        valueId(pendingPayment.body),
      ]),
      { code: '23514' },
    );

    const closed = await closableAdmin.request('PATCH', `/api/v1/enrollments/${closable.row.id}`, {
      status: 'closed',
      version: 1,
      reason: 'Finished',
    });
    assert.equal(closed.status, 200);
    assert.equal(
      (
        await closableMentor.request(
          'POST',
          `/api/v1/enrollments/${closable.row.id}/learning-plans`,
          {
            goal: 'Closed write',
            items: [
              { skill: 'speaking', objective: 'Topic', target_score: null, target_date: null },
            ],
            base_plan_id: null,
            base_version: 0,
          },
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await closableMentor.request('POST', '/api/v1/assessments', {
          enrollment_id: closable.row.id,
          rubric_version: 'internal-v1',
          scores: [{ skill: 'speaking', score: 65, rationale: '' }],
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await closableMentor.request('POST', '/api/v1/assignments', {
          enrollment_id: closable.row.id,
          title: 'Closed task',
          instructions: 'Should fail',
          due_at: '2026-10-28T10:00:00Z',
        })
      ).status,
      409,
    );
  } finally {
    ctx.clock.instant = savedNow;
  }
});

test('substitute teachers receive goal-linking options and handed-over drafts attribute the new mentor', async () => {
  const savedNow = ctx.clock.instant;
  try {
    ctx.clock.instant = new Date('2026-10-25T06:00:00Z');
    const { admin, mentor, student, row } = await enrollment();
    const substitute = await ctx.actor('teacher');
    const nextMentor = await ctx.actor('teacher');
    const adminClient = await ctx.client(admin);
    const mentorClient = await ctx.client(mentor);
    const subClient = await ctx.client(substitute);
    const nextMentorClient = await ctx.client(nextMentor);

    const payment = await ctx.app.get(BillingService).create(
      admin,
      {
        enrollment_id: row.id,
        amount_vnd: 100000,
        credit_units: 1,
        method: 'cash',
        reference: randomUUID(),
      },
      randomUUID(),
    );
    await ctx.app
      .get(BillingService)
      .action(
        admin,
        valueId(payment.body),
        { version: 1, reason: 'Confirm' },
        'confirm',
        randomUUID(),
      );

    const planDraft = await mentorClient.request(
      'POST',
      `/api/v1/enrollments/${row.id}/learning-plans`,
      {
        goal: 'Initial goal',
        items: [{ skill: 'speaking', objective: 'Goal one', target_score: 70, target_date: null }],
        base_plan_id: null,
        base_version: 0,
      },
    );
    assert.equal(planDraft.status, 201);
    const planId = valueId(planDraft.body);
    const publishedPlan = await mentorClient.request(
      'POST',
      `/api/v1/learning-plans/${planId}/publications`,
      { version: 1 },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(publishedPlan.status, 200);
    const firstItem = (objectBody(publishedPlan.body).items as Array<{ id: string }>)[0];
    assert.ok(firstItem);
    const itemId = firstItem.id;

    await ctx.fixtures.query(
      'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = $1',
      [substitute.id],
    );
    const subSlot = await ctx.app.get(AvailabilityService).create(substitute, {
      teacher_id: substitute.id,
      starts_at: '2026-10-26T10:00:00Z',
      ends_at: '2026-10-26T11:00:00Z',
    });
    const booked = await ctx.app
      .get(BookingService)
      .book(
        student,
        { enrollment_id: row.id, availability_id: subSlot.id, starts_at: '2026-10-26T10:00:00Z' },
        randomUUID(),
      );
    const lessonId = valueId(booked.body);

    const subGoals = await subClient.request('GET', `/api/v1/lessons/${lessonId}/learning-goals`);
    assert.equal(subGoals.status, 200);
    assert.equal(objectBody(subGoals.body).can_edit, true);
    assert.equal((objectBody(subGoals.body).available_items as Array<{ id: string }>).length, 1);

    const linked = await subClient.request('PUT', `/api/v1/lessons/${lessonId}/learning-goals`, {
      version: 1,
      item_ids: [itemId],
    });
    assert.equal(linked.status, 200);
    assert.equal((objectBody(linked.body).items as Array<{ id: string }>).length, 1);

    const oldAssessDraft = await mentorClient.request('POST', '/api/v1/assessments', {
      enrollment_id: row.id,
      rubric_version: 'internal-v1',
      scores: [
        { skill: 'listening', score: 60, rationale: 'Started by mentor A' },
        { skill: 'speaking', score: 62, rationale: 'Started by mentor A' },
        { skill: 'reading', score: 64, rationale: 'Started by mentor A' },
        { skill: 'writing', score: 66, rationale: 'Started by mentor A' },
      ],
    });
    assert.equal(oldAssessDraft.status, 201);
    const oldPlanDraft2 = await mentorClient.request(
      'POST',
      `/api/v1/enrollments/${row.id}/learning-plans`,
      {
        goal: 'Handover plan draft',
        items: [{ skill: 'listening', objective: 'Goal two', target_score: 75, target_date: null }],
        base_plan_id: planId,
        base_version: 2,
      },
    );
    assert.equal(oldPlanDraft2.status, 201);

    const handover = await adminClient.request('PATCH', `/api/v1/enrollments/${row.id}`, {
      mentor_id: nextMentor.id,
      version: 1,
      reason: 'Teacher handover',
    });
    assert.equal(handover.status, 200);

    const pubAssess = await nextMentorClient.request(
      'POST',
      `/api/v1/assessments/${valueId(oldAssessDraft.body)}/publications`,
      { version: 1 },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(pubAssess.status, 200);
    assert.equal(objectBody(pubAssess.body).assessor_id, nextMentor.id);

    const pubPlan2 = await nextMentorClient.request(
      'POST',
      `/api/v1/learning-plans/${valueId(oldPlanDraft2.body)}/publications`,
      { version: 1 },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(pubPlan2.status, 200);
    assert.equal(objectBody(pubPlan2.body).author_id, nextMentor.id);
  } finally {
    ctx.clock.instant = savedNow;
  }
});

test('admissions replay returns current reviewed status and throttles enforce case-normalized login & password-change limits', async () => {
  const admin = await ctx.actor('admin');
  const adminClient = await ctx.client(admin);
  const cookies = new Map<string, string>();
  const csrfRes = await fetch(`${ctx.base}/api/v1/auth/csrf`, {
    headers: { Origin: ctx.config.env.APP_ORIGIN },
  });
  assert.equal(csrfRes.status, 200);
  for (const cookie of csrfRes.headers.getSetCookie()) {
    const pair = cookie.split(';')[0];
    if (!pair) continue;
    const at = pair.indexOf('=');
    cookies.set(pair.slice(0, at), pair.slice(at + 1));
  }
  const { csrf_token: token } = (await csrfRes.json()) as { csrf_token: string };
  const idemKey = randomUUID();
  const admissionBody = {
    kind: 'student',
    display_name: 'Replay Applicant',
    email: `replay-${randomUUID()}@example.test`,
    motivation: 'Business communication',
    availability: 'Evenings',
    consent: true,
  };
  const cookieHeader = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  const postAdmission = () =>
    fetch(`${ctx.base}/api/v1/admissions`, {
      method: 'POST',
      headers: {
        Origin: ctx.config.env.APP_ORIGIN,
        Cookie: cookieHeader,
        'X-CSRF-Token': token,
        'Idempotency-Key': idemKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(admissionBody),
    });

  const first = await postAdmission();
  assert.equal(first.status, 201);
  const firstJson = (await first.json()) as { receipt_code: string; status: string };
  assert.equal(firstJson.status, 'pending');

  const list = await adminClient.request('GET', '/api/v1/admissions?status=pending&limit=50');
  assert.equal(list.status, 200);
  const created = (objectBody(list.body).items as Array<{ id: string; email: string }>).find(
    (item) => item.email === admissionBody.email,
  );
  assert.ok(created);

  const decided = await adminClient.request('POST', `/api/v1/admissions/${created.id}/decisions`, {
    status: 'accepted',
    version: 1,
    note: 'Approved',
    temporary_password: 'TempPassword!12345',
  });
  assert.equal(decided.status, 201);

  const replay = await postAdmission();
  assert.equal(replay.status, 201);
  const replayJson = (await replay.json()) as { receipt_code: string; status: string };
  assert.equal(replayJson.status, 'accepted');

  // Login case-permutation throttle parity
  const targetEmail = `throttle-${randomUUID()}@example.test`;
  const variants = [
    targetEmail,
    targetEmail.toUpperCase(),
    `T${targetEmail.slice(1)}`,
    targetEmail.replace('@', '@'),
    targetEmail.toUpperCase(),
  ];
  for (const variant of variants) {
    const attempt = await fetch(`${ctx.base}/api/v1/auth/sessions`, {
      method: 'POST',
      headers: {
        Origin: ctx.config.env.APP_ORIGIN,
        Cookie: cookieHeader,
        'X-CSRF-Token': token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: variant, password: 'WrongPassword!1' }),
    });
    assert.equal(attempt.status, 401);
  }
  const locked = await fetch(`${ctx.base}/api/v1/auth/sessions`, {
    method: 'POST',
    headers: {
      Origin: ctx.config.env.APP_ORIGIN,
      Cookie: cookieHeader,
      'X-CSRF-Token': token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email: targetEmail, password: 'WrongPassword!1' }),
  });
  assert.equal(locked.status, 429);

  // Password change throttling
  const freshStudent = await ctx.actor('student');
  const freshClient = await ctx.client(freshStudent);
  for (let index = 0; index < 5; index++) {
    const res = await freshClient.request('POST', '/api/v1/auth/password-changes', {
      old_password: 'WrongOldPassword!1',
      new_password: 'NewPassword!12345',
    });
    assert.equal(res.status, 401);
  }
  const pwBlocked = await freshClient.request('POST', '/api/v1/auth/password-changes', {
    old_password: 'WrongOldPassword!1',
    new_password: 'NewPassword!12345',
  });
  assert.equal(pwBlocked.status, 429);

  // DateStyle-invariant ISO timestamps & pagination cursors
  const usersPage = await adminClient.request('GET', '/api/v1/users?limit=1');
  assert.equal(usersPage.status, 200);
  const firstUser = (objectBody(usersPage.body).items as Array<{ created_at: string }>)[0];
  assert.ok(firstUser);
  assert.match(firstUser.created_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z$/);
  const userCursor = objectBody(usersPage.body).next_cursor as string;
  assert.ok(userCursor);
  const usersNext = await adminClient.request(
    'GET',
    `/api/v1/users?limit=1&cursor=${encodeURIComponent(userCursor)}`,
  );
  assert.equal(usersNext.status, 200);
  const admPage = await adminClient.request('GET', '/api/v1/admissions?limit=1');
  assert.equal(admPage.status, 200);
  const firstAdm = (objectBody(admPage.body).items as Array<{ created_at: string }>)[0];
  assert.ok(firstAdm);
  assert.match(firstAdm.created_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z$/);
});

test('StageProgressService.get and QualityService.getFeedback run read-only without blocking on FOR UPDATE locks', async () => {
  const savedNow = ctx.clock.instant;
  try {
    ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
    const { admin, mentor, student, row } = await enrollment();
    const mentorClient = await ctx.client(mentor);

    const planDraft = await mentorClient.request(
      'POST',
      `/api/v1/enrollments/${row.id}/learning-plans`,
      {
        goal: 'Non-blocking read goal',
        items: [
          { skill: 'speaking', objective: 'Read cleanly', target_score: 70, target_date: null },
        ],
        base_plan_id: null,
        base_version: 0,
      },
    );
    assert.equal(planDraft.status, 201);
    const planId = valueId(planDraft.body);
    const publishedPlan = await mentorClient.request(
      'POST',
      `/api/v1/learning-plans/${planId}/publications`,
      { version: 1 },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(publishedPlan.status, 200);

    const payment = await ctx.app.get(BillingService).create(
      admin,
      {
        enrollment_id: row.id,
        amount_vnd: 100000,
        credit_units: 1,
        method: 'cash',
        reference: randomUUID(),
      },
      randomUUID(),
    );
    await ctx.app
      .get(BillingService)
      .action(
        admin,
        valueId(payment.body),
        { version: 1, reason: 'Confirm' },
        'confirm',
        randomUUID(),
      );
    const slot = await ctx.app.get(AvailabilityService).create(mentor, {
      teacher_id: mentor.id,
      starts_at: '2026-10-25T08:00:00Z',
      ends_at: '2026-10-25T10:00:00Z',
    });
    const booked = await ctx.app.get(BookingService).book(
      student,
      {
        enrollment_id: row.id,
        availability_id: slot.id,
        starts_at: '2026-10-25T08:00:00Z',
      },
      randomUUID(),
    );
    const lessonId = valueId(booked.body);

    ctx.clock.instant = new Date('2026-10-25T10:00:00Z');
    const mentorAfter = await ctx.client(mentor);
    const studentAfter = await ctx.client(student);
    const completed = await mentorAfter.request(
      'POST',
      `/api/v1/lessons/${lessonId}/completions`,
      { version: 1, attendance: 'attended', summary: 'Completed session' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(completed.status, 200);
    const submitted = await studentAfter.request('POST', `/api/v1/lessons/${lessonId}/feedback`, {
      satisfaction: 5,
      content_fit: 4,
      comment: 'Clear feedback',
    });
    assert.equal(submitted.status, 201);

    const guard = <T>(promise: Promise<T>) =>
      Promise.race([
        promise,
        delay(1500).then(() => {
          throw new Error('Read query blocked on FOR UPDATE lock');
        }),
      ]);

    const enrollmentBlocker = await ctx.fixtures.connect();
    await enrollmentBlocker.query('BEGIN');
    await enrollmentBlocker.query('SELECT id FROM enrollments WHERE id=$1 FOR UPDATE', [row.id]);
    try {
      const stages = await guard(ctx.app.get(StageProgressService).get(student, planId));
      assert.equal(stages.plan_id, planId);
      assert.equal(stages.summary.total, 1);
    } finally {
      await enrollmentBlocker.query('COMMIT');
      enrollmentBlocker.release();
    }

    const lessonBlocker = await ctx.fixtures.connect();
    await lessonBlocker.query('BEGIN');
    await lessonBlocker.query('SELECT id FROM lessons WHERE id=$1 FOR UPDATE', [lessonId]);
    try {
      const feedback = await guard(ctx.app.get(QualityService).getFeedback(student, lessonId));
      assert.equal(feedback.lesson_id, lessonId);
      assert.equal(feedback.satisfaction, 5);
      assert.equal(feedback.content_fit, 4);
      assert.equal(feedback.comment, 'Clear feedback');
    } finally {
      await lessonBlocker.query('COMMIT');
      lessonBlocker.release();
    }
  } finally {
    ctx.clock.instant = savedNow;
  }
});

test('BillingService.action rejects non-UUID payment ids with 422 VALIDATION_FAILED', async () => {
  const admin = await ctx.actor('admin');
  for (const kind of ['confirm', 'void'] as const) {
    await assert.rejects(
      async () =>
        ctx.app
          .get(BillingService)
          .action(
            admin,
            'not-a-uuid',
            { version: 1, reason: 'Invalid id check' },
            kind,
            randomUUID(),
          ),
      (error: unknown) =>
        error instanceof AppError && error.status === 422 && error.code === 'VALIDATION_FAILED',
    );
  }
});
