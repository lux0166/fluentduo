import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { testApp, objectBody, valueId, valueVersion } from '../helpers/test-app';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';
import { BookingService } from '../../apps/api/src/modules/scheduling/booking.service';
import { LessonStateService } from '../../apps/api/src/modules/scheduling/lesson-state.service';
import { LessonNotesService } from '../../apps/api/src/modules/learning/learning.public';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { creditBalance } from '../../apps/api/src/modules/billing/billing.public';
import { AppError } from '../../apps/api/src/shared/errors/app-error';

let ctx: Awaited<ReturnType<typeof testApp>>;
let admin: Actor, student: Actor, teacher: Actor, other: Actor;
let billing: BillingService,
  booking: BookingService,
  state: LessonStateService,
  academics: AcademicsService,
  availability: AvailabilityService;
let enrollmentId: string, availabilityId: string;
const start = '2026-10-25T12:00:00Z';
const fail = (code: string) => (error: unknown) => error instanceof AppError && error.code === code;

async function enroll(studentActor: Actor = student, mentor: Actor = teacher, units = 12) {
  const course = await academics.createCourse(admin, {
    code: randomUUID(),
    title: 'Integration course',
    package_units: units,
    price_vnd: 1200000,
  });
  const e = await academics.createEnrollment(admin, {
    student_id: studentActor.id,
    mentor_id: mentor.id,
    course_id: course.id,
  });
  const payment = await billing.create(
    admin,
    {
      enrollment_id: e.id,
      amount_vnd: 1200000,
      credit_units: units,
      method: 'bank_transfer',
      reference: randomUUID(),
    },
    randomUUID(),
  );
  const paymentId = valueId(payment.body);
  await billing.action(
    admin,
    paymentId,
    { version: 1, reason: 'Test receipt' },
    'confirm',
    randomUUID(),
  );
  return e.id;
}
before(async () => {
  ctx = await testApp();
  admin = await ctx.actor('admin');
  student = await ctx.actor('student');
  teacher = await ctx.actor('teacher');
  other = await ctx.actor('student');
  billing = ctx.app.get(BillingService);
  booking = ctx.app.get(BookingService);
  state = ctx.app.get(LessonStateService);
  academics = ctx.app.get(AcademicsService);
  availability = ctx.app.get(AvailabilityService);
  enrollmentId = await enroll();
  const a = await availability.create(teacher, {
    teacher_id: teacher.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-28T20:00:00Z',
  });
  availabilityId = a.id;
});
after(async () => {
  if (ctx) await ctx.close();
});

test('20 distinct booking requests for one slot produce exactly one lesson/reserve; retry replays', async () => {
  const keys = Array.from({ length: 20 }, () => randomUUID());
  const input = { enrollment_id: enrollmentId, availability_id: availabilityId, starts_at: start };
  const blocker = await ctx.fixtures.connect();
  await blocker.query('BEGIN');
  await blocker.query('SELECT id FROM enrollments WHERE id=$1 FOR UPDATE', [enrollmentId]);
  const pending = Promise.allSettled(keys.map((key) => booking.book(student, input, key)));
  try {
    let waiting = 0;
    const deadline = Date.now() + 1000;
    while (waiting < 2 && Date.now() < deadline) {
      const row = (
        await blocker.query<{ n: number }>(
          `SELECT COUNT(DISTINCT pid)::int AS n FROM pg_locks WHERE NOT granted AND (relation='enrollments'::regclass OR locktype='transactionid')`,
        )
      ).rows[0];
      waiting = row?.n ?? 0;
      if (waiting < 2) await delay(10);
    }
    assert.ok(
      waiting >= 2,
      'At least two independent PostgreSQL connections must reach the lock barrier',
    );
  } finally {
    await blocker.query('COMMIT');
    blocker.release();
  }
  const results = await pending;
  const winners = results.flatMap((r, i) =>
    r.status === 'fulfilled' ? [{ result: r.value, key: keys[i] }] : [],
  );
  assert.equal(winners.length, 1);
  const winner = winners[0];
  assert.ok(winner?.key);
  const id = valueId(winner.result.body);
  const replay = await booking.book(student, input, winner.key);
  assert.equal(valueId(replay.body), id);
  assert.deepEqual(await creditBalance(ctx.db, enrollmentId), {
    available: 11,
    reserved: 1,
    consumed: 0,
  });
  const count = (
    await ctx.db.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM credit_entries WHERE lesson_id=$1 AND kind='reserve'`,
      [id],
    )
  ).rows[0];
  assert.equal(count?.count, 1);
  await assert.rejects(
    booking.book(student, { ...input, starts_at: '2026-10-25T13:00:00Z' }, winner.key),
    fail('IDEMPOTENCY_MISMATCH'),
  );
  await assert.rejects(
    availability.patch(teacher, availabilityId, {
      starts_at: '2026-10-25T14:00:00Z',
      ends_at: '2026-10-28T20:00:00Z',
      version: 1,
    }),
    fail('CONTAINS_LESSONS'),
  );
});
test('different slots racing for last credit cannot make balance negative', async () => {
  const one = await enroll(student, teacher, 1);
  const results = await Promise.allSettled(
    ['2026-10-25T14:00:00Z', '2026-10-25T15:00:00Z'].map((starts_at) =>
      booking.book(
        student,
        { enrollment_id: one, availability_id: availabilityId, starts_at },
        randomUUID(),
      ),
    ),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.deepEqual(await creditBalance(ctx.db, one), { available: 0, reserved: 1, consumed: 0 });
});
test('database schedule guard protects student overlap across different teachers and enrollments', async () => {
  const t2 = await ctx.actor('teacher');
  const e2 = await enroll(student, t2);
  const a2 = await availability.create(t2, {
    teacher_id: t2.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-26T20:00:00Z',
  });
  const results = await Promise.allSettled(
    [
      { enrollment_id: enrollmentId, availability_id: availabilityId },
      { enrollment_id: e2, availability_id: a2.id },
    ].map((input) =>
      booking.book(student, { ...input, starts_at: '2026-10-25T17:00:00Z' }, randomUUID()),
    ),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
});
test('staff slot lookup filters conflicts for the authorized enrollment or lesson student', async () => {
  const assignedTeacher = await ctx.actor('teacher');
  const candidateTeacher = await ctx.actor('teacher');
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = $1',
    [candidateTeacher.id],
  );
  const learner = await ctx.actor('student');
  const staffLearner = await ctx.actor('student');
  await ctx.fixtures.query("INSERT INTO user_roles(user_id,role) VALUES($1,'admin')", [
    staffLearner.id,
  ]);
  const selectedEnrollment = await enroll(learner, assignedTeacher);
  const staffEnrollment = await enroll(staffLearner, assignedTeacher);
  const from = '2026-10-26T08:00:00Z';
  const to = '2026-10-26T11:00:00Z';
  const assigned = await availability.create(assignedTeacher, {
    teacher_id: assignedTeacher.id,
    starts_at: from,
    ends_at: to,
  });
  await availability.create(candidateTeacher, {
    teacher_id: candidateTeacher.id,
    starts_at: from,
    ends_at: to,
  });
  const current = await booking.book(
    learner,
    {
      enrollment_id: selectedEnrollment,
      availability_id: assigned.id,
      starts_at: from,
    },
    randomUUID(),
  );
  const secondSlot = '2026-10-26T09:00:00Z';
  await booking.book(
    staffLearner,
    {
      enrollment_id: staffEnrollment,
      availability_id: assigned.id,
      starts_at: secondSlot,
    },
    randomUUID(),
  );

  const thirdSlot = '2026-10-26T10:00:00Z';
  await booking.book(
    learner,
    { enrollment_id: selectedEnrollment, availability_id: assigned.id, starts_at: thirdSlot },
    randomUUID(),
  );

  const path =
    '/api/v1/lesson-slots?' +
    new URLSearchParams({
      teacher_id: candidateTeacher.id,
      from,
      to,
    });
  const scopedPath = path + '&enrollment_id=' + selectedEnrollment;
  const slots = z.array(z.object({ starts_at: z.string() }));
  for (const applicant of [admin, staffLearner, learner]) {
    const client = await ctx.client(applicant);
    const response = await client.request('GET', scopedPath);
    assert.equal(response.status, 200);
    assert.deepEqual(
      slots.parse(response.body).map((slot) => Date.parse(slot.starts_at)),
      [Date.parse(secondSlot)],
    );
  }
  const staffClient = await ctx.client(staffLearner);
  const unscoped = await staffClient.request('GET', path);
  assert.equal(unscoped.status, 200);
  assert.deepEqual(
    slots.parse(unscoped.body).map((slot) => Date.parse(slot.starts_at)),
    [Date.parse(from), Date.parse(thirdSlot)],
  );
  const reschedulePath = path + '&lesson_id=' + valueId(current.body);
  for (const actor of [admin, staffLearner, assignedTeacher, learner]) {
    const client = await ctx.client(actor);
    const response = await client.request('GET', reschedulePath);
    assert.equal(response.status, 200);
    assert.deepEqual(
      slots.parse(response.body).map((slot) => Date.parse(slot.starts_at)),
      [Date.parse(from), Date.parse(secondSlot)],
    );
  }
  assert.equal(
    (await staffClient.request('GET', scopedPath + '&lesson_id=' + valueId(current.body))).status,
    422,
  );
  const outsider = await ctx.client(other);
  assert.equal((await outsider.request('GET', scopedPath)).status, 404);
  assert.equal((await outsider.request('GET', reschedulePath)).status, 404);
});

test('payment reference uniqueness, concurrent confirmation and immutable confirmed ledger', async () => {
  const input = {
    enrollment_id: enrollmentId,
    amount_vnd: 500000,
    credit_units: 3,
    method: 'cash' as const,
    reference: randomUUID(),
  };
  const created = await billing.create(admin, input, randomUUID());
  const id = valueId(created.body);
  const key = randomUUID();
  const action = { version: 1, reason: 'Receipt checked' };
  const results = await Promise.all(
    Array.from({ length: 4 }, () => billing.action(admin, id, action, 'confirm', key)),
  );
  assert.ok(results.every((r) => valueId(r.body) === id));
  const grants = (
    await ctx.db.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM credit_entries WHERE payment_id=$1`,
      [id],
    )
  ).rows[0];
  assert.equal(grants?.n, 1);
  await assert.rejects(
    billing.action(admin, id, { version: 2, reason: 'Attempt void' }, 'void', undefined),
    fail('IDEMPOTENCY_KEY_REQUIRED'),
  );
  await assert.rejects(
    billing.action(admin, id, { version: 2, reason: 'Attempt void' }, 'void', randomUUID()),
    fail('INVALID_STATE'),
  );
  await assert.rejects(billing.create(admin, input, randomUUID()));
  await assert.rejects(
    billing.action(admin, id, action, 'confirm', randomUUID()),
    fail('VERSION_CONFLICT'),
  );
});
test('failed summary write rolls back completion, settlement, audit and idempotency; terminal race settles once', async () => {
  const booked = await booking.book(
    student,
    {
      enrollment_id: enrollmentId,
      availability_id: availabilityId,
      starts_at: '2026-10-26T10:00:00Z',
    },
    randomUUID(),
  );
  const id = valueId(booked.body);
  ctx.clock.instant = new Date('2026-10-26T11:00:00Z');
  const notes = ctx.app.get(LessonNotesService);
  const original = notes.complete.bind(notes);
  notes.complete = async () => {
    throw new Error('Injected collaborator failure');
  };
  try {
    await assert.rejects(
      state.complete(
        teacher,
        id,
        { version: 1, attendance: 'attended', summary: 'Completed lesson' },
        randomUUID(),
      ),
    );
  } finally {
    notes.complete = original;
  }
  const unchanged = (
    await ctx.db.query<{ status: string; version: number }>(
      `SELECT status,version FROM lessons WHERE id=$1`,
      [id],
    )
  ).rows[0];
  assert.equal(unchanged?.status, 'scheduled');
  assert.equal(unchanged.version, 1);
  assert.equal(
    (
      await ctx.db.query(
        `SELECT id FROM credit_entries WHERE lesson_id=$1 AND kind IN ('consume','release')`,
        [id],
      )
    ).rowCount,
    0,
  );
  const outcome = await Promise.allSettled([
    state.complete(
      teacher,
      id,
      { version: 1, attendance: 'attended', summary: 'Useful feedback' },
      randomUUID(),
    ),
    state.cancel(
      admin,
      id,
      { version: 1, reason: 'Center cancellation', accept_late_charge: false },
      randomUUID(),
    ),
  ]);
  assert.equal(outcome.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(
    (
      await ctx.db.query(
        `SELECT id FROM credit_entries WHERE lesson_id=$1 AND kind IN ('consume','release')`,
        [id],
      )
    ).rowCount,
    1,
  );
  const final = (
    await ctx.db.query<{ status: string }>('SELECT status FROM lessons WHERE id=$1', [id])
  ).rows[0];
  if (final?.status === 'completed')
    assert.equal(
      (await ctx.db.query('SELECT lesson_id FROM lesson_notes WHERE lesson_id=$1', [id])).rowCount,
      1,
    );
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
});
test('real HTTP journey enforces student ownership, version guards, DTO whitelist, meeting URL and cancellation', async () => {
  const a = await ctx.client(admin),
    s = await ctx.client(student),
    t = await ctx.client(teacher),
    o = await ctx.client(other);
  const outsider = await o.request('GET', `/api/v1/enrollments/${enrollmentId}/credit-ledger`);
  assert.equal(outsider.status, 404);
  const teacherEnrollments = await t.request('GET', `/api/v1/enrollments?student_id=${student.id}`);
  assert.equal(teacherEnrollments.status, 200);
  const teacherItems = z
    .object({ items: z.array(z.record(z.string(), z.unknown())) })
    .parse(teacherEnrollments.body).items;
  const educational = teacherItems.find((row) => row.id === enrollmentId);
  assert.ok(educational);
  assert.equal(Object.hasOwn(educational, 'agreed_price_vnd'), false);
  assert.equal(
    (await t.request('GET', `/api/v1/payment-records?enrollment_id=${enrollmentId}`)).status,
    403,
  );
  const ownEnrollments = await s.request('GET', `/api/v1/enrollments?student_id=${student.id}`);
  const ownItems = z
    .object({ items: z.array(z.record(z.string(), z.unknown())) })
    .parse(ownEnrollments.body).items;
  assert.equal(ownItems.find((row) => row.id === enrollmentId)?.agreed_price_vnd, 1200000);
  const before = await s.request('GET', `/api/v1/students/${student.id}`);
  assert.equal(before.status, 200);
  const v = valueVersion(before.body);
  const patch = await s.request('PATCH', `/api/v1/students/${student.id}`, {
    version: v,
    target_description: 'A self-declared target',
  });
  assert.equal(patch.status, 200);
  assert.equal(valueVersion(patch.body), v + 1);
  assert.equal(
    (
      await ctx.db.query<{ trace_id: string }>(
        `SELECT trace_id FROM audit_events WHERE entity_id=$1 AND action='student.profile_updated' ORDER BY created_at DESC,id DESC LIMIT 1`,
        [student.id],
      )
    ).rows[0]?.trace_id,
    patch.headers.get('X-Trace-Id'),
  );
  assert.equal(
    (await s.request('PATCH', `/api/v1/students/${student.id}`, { version: v, contact: 'stale' }))
      .status,
    409,
  );
  assert.equal(
    (
      await s.request('PATCH', `/api/v1/students/${student.id}`, {
        version: v + 1,
        roles: ['admin'],
      })
    ).status,
    422,
  );
  const booked = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: availabilityId,
      starts_at: '2026-10-27T12:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(booked.status, 201, JSON.stringify(booked.body));
  const id = valueId(booked.body);
  assert.equal((await o.request('GET', `/api/v1/lessons/${id}`)).status, 404);
  assert.equal(
    (
      await t.request('PATCH', `/api/v1/lessons/${id}/meeting-link`, {
        version: 1,
        meeting_url: 'https://meet.google.com.evil.invalid/a',
      })
    ).status,
    422,
  );
  assert.equal(
    (
      await t.request('PATCH', `/api/v1/lessons/${id}/meeting-link`, {
        version: 1,
        meeting_url: 'https://meet.google.com/abc-defg-hij',
      })
    ).status,
    200,
  );
  const cancel = await s.request(
    'POST',
    `/api/v1/lessons/${id}/cancellations`,
    { version: 2, reason: 'Schedule change', accept_late_charge: false },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cancel.status, 200);
  assert.equal(objectBody(cancel.body).cancellation_policy, 'refundable');
  assert.equal(
    (await a.request('GET', `/api/v1/payment-records?enrollment_id=${enrollmentId}`)).status,
    200,
  );
  const health = await fetch(`${ctx.base}/health/ready`);
  assert.equal(health.status, 200);
});
test('runtime privileges reject ledger/audit edits and DDL; failed transaction releases pool connection', async () => {
  for (const sql of [
    'CREATE TABLE forbidden_runtime(id int)',
    'UPDATE credit_entries SET available_delta=2',
    'DELETE FROM audit_events',
  ])
    await assert.rejects(ctx.db.query(sql));
  const before = (await ctx.db.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM courses'))
    .rows[0]?.n;
  await assert.rejects(
    ctx.db.transaction(async (tx) => {
      await tx.query(
        `INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,'Rollback test',1,1)`,
        [randomUUID(), randomUUID()],
      );
      throw new Error('Force rollback');
    }),
  );
  assert.equal(
    (await ctx.db.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM courses')).rows[0]?.n,
    before,
  );
  const ready = await ctx.db.query<{ ok: number }>('SELECT 1 AS ok');
  assert.equal(ready.rows[0]?.ok, 1);
  assert.equal(
    z
      .object({ status: z.literal('ok') })
      .parse(await (await fetch(`${ctx.base}/health/live`)).json()).status,
    'ok',
  );
});
test('HTTP parser and unknown routes return bounded problem responses instead of internal errors', async () => {
  const malformed = await fetch(`${ctx.base}/api/v1/auth/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"email":',
  });
  assert.equal(malformed.status, 400);
  assert.equal(objectBody(await malformed.json()).code, 'INVALID_JSON');
  const oversized = await fetch(`${ctx.base}/api/v1/auth/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: 'x'.repeat(70 * 1024) }),
  });
  assert.equal(oversized.status, 413);
  assert.equal(objectBody(await oversized.json()).code, 'PAYLOAD_TOO_LARGE');
  const missing = await fetch(`${ctx.base}/api/v1/does-not-exist`);
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('Content-Type')?.includes('application/problem+json'), true);
});
test('slot queries preserve adjacent hours, UTC offset equivalence and midnight boundaries', async () => {
  const client = await ctx.client(teacher);
  const overlap = await client.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-25T09:00:00Z',
    ends_at: '2026-10-25T10:00:00Z',
  });
  assert.equal(overlap.status, 409);
  assert.equal(objectBody(overlap.body).code, 'OVERLAP');
  const slots = await availability.slots(student, {
    teacher_id: teacher.id,
    from: '2026-10-25T08:00:00Z',
    to: '2026-10-25T20:00:00Z',
  });
  const instants = slots.map((slot) => new Date(slot.starts_at).toISOString());
  assert.equal(instants.includes('2026-10-25T12:00:00.000Z'), false);
  assert.equal(instants.includes('2026-10-25T13:00:00.000Z'), true);
  const midnight = await availability.slots(student, {
    teacher_id: teacher.id,
    from: '2026-10-26T05:00:00+07:00',
    to: '2026-10-26T09:00:00+07:00',
  });
  assert.equal(midnight.length, 4);
  assert.ok(
    midnight.some((slot) => new Date(slot.starts_at).toISOString() === '2026-10-26T00:00:00.000Z'),
  );
});
test('booking versus availability shrink serializes without leaving a lesson outside its window', async () => {
  const window = await availability.create(teacher, {
    teacher_id: teacher.id,
    starts_at: '2026-10-29T08:00:00Z',
    ends_at: '2026-10-30T20:00:00Z',
  });
  const blocker = await ctx.fixtures.connect();
  await blocker.query('BEGIN');
  await blocker.query('SELECT id FROM teacher_availabilities WHERE id=$1 FOR UPDATE', [window.id]);
  const pending = Promise.allSettled([
    booking.book(
      student,
      {
        enrollment_id: enrollmentId,
        availability_id: window.id,
        starts_at: '2026-10-29T08:00:00Z',
      },
      randomUUID(),
    ),
    availability.patch(teacher, window.id, {
      version: 1,
      starts_at: '2026-10-29T10:00:00Z',
      ends_at: '2026-10-30T20:00:00Z',
    }),
  ]);
  try {
    await delay(50);
  } finally {
    await blocker.query('COMMIT');
    blocker.release();
  }
  const results = await pending;
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const invalid = await ctx.db.query(
    `SELECT l.id FROM lesson_details l JOIN teacher_availabilities a ON a.id=l.availability_id WHERE a.id=$1 AND (l.starts_at<a.starts_at OR l.ends_at>a.ends_at)`,
    [window.id],
  );
  assert.equal(invalid.rowCount, 0);
});
test('late student cancellation requires confirmation and no-show consumes exactly once', async () => {
  const late = await booking.book(
    student,
    {
      enrollment_id: enrollmentId,
      availability_id: availabilityId,
      starts_at: '2026-10-27T16:00:00Z',
    },
    randomUUID(),
  );
  const lateId = valueId(late.body);
  ctx.clock.instant = new Date('2026-10-27T12:00:00Z');
  try {
    await assert.rejects(
      state.cancel(
        student,
        lateId,
        { version: 1, reason: 'Late change', accept_late_charge: false },
        randomUUID(),
      ),
      fail('POLICY_CONFIRMATION_REQUIRED'),
    );
    const cancelled = await state.cancel(
      student,
      lateId,
      { version: 1, reason: 'Confirmed late change', accept_late_charge: true },
      randomUUID(),
    );
    assert.equal(objectBody(cancelled.body).cancellation_policy, 'late');
  } finally {
    ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  }
  const absent = await booking.book(
    student,
    {
      enrollment_id: enrollmentId,
      availability_id: availabilityId,
      starts_at: '2026-10-27T18:00:00Z',
    },
    randomUUID(),
  );
  const absentId = valueId(absent.body);
  ctx.clock.instant = new Date('2026-10-27T19:00:00Z');
  try {
    const key = randomUUID();
    const body = {
      version: 1,
      attendance: 'no_show' as const,
      summary: 'The student did not attend',
    };
    const completed = await state.complete(teacher, absentId, body, key);
    assert.equal(objectBody(completed.body).status, 'no_show');
    assert.equal(valueId((await state.complete(teacher, absentId, body, key)).body), absentId);
    assert.equal(
      (
        await ctx.db.query(`SELECT id FROM credit_entries WHERE lesson_id=$1 AND kind='consume'`, [
          absentId,
        ])
      ).rowCount,
      1,
    );
  } finally {
    ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  }
});
test('enrollment closure rejects outstanding reservations and blocks future bookings after a valid close', async () => {
  await assert.rejects(
    academics.patchEnrollment(admin, enrollmentId, {
      version: 1,
      status: 'closed',
      reason: 'Attempt closure',
    }),
    fail('ACTIVE_LESSONS'),
  );
  const course = await academics.createCourse(admin, {
    code: randomUUID(),
    title: 'Closable fixture',
    package_units: 1,
    price_vnd: 100000,
  });
  const empty = await academics.createEnrollment(admin, {
    student_id: student.id,
    mentor_id: teacher.id,
    course_id: course.id,
  });
  const closed = await academics.patchEnrollment(admin, empty.id, {
    version: 1,
    status: 'closed',
    reason: 'No outstanding lessons',
  });
  assert.equal(closed.status, 'closed');
  await assert.rejects(
    booking.book(
      student,
      {
        enrollment_id: empty.id,
        availability_id: availabilityId,
        starts_at: '2026-10-28T10:00:00Z',
      },
      randomUUID(),
    ),
    fail('INVALID_STATE'),
  );
});
test('availability requires at least 25 minutes on write and bookings must align to course slots', async () => {
  await assert.rejects(
    availability.create(teacher, {
      teacher_id: teacher.id,
      starts_at: '2026-11-05T08:00:00Z',
      ends_at: '2026-11-05T08:24:59Z',
    }),
    fail('INVALID_TIME_RANGE'),
  );
  const window = await availability.create(teacher, {
    teacher_id: teacher.id,
    starts_at: '2026-11-05T08:00:00Z',
    ends_at: '2026-11-05T10:00:00Z',
  });
  await assert.rejects(
    availability.patch(teacher, window.id, {
      version: window.version,
      starts_at: '2026-11-05T08:00:00Z',
      ends_at: '2026-11-05T08:20:00Z',
    }),
    fail('INVALID_TIME_RANGE'),
  );
  await assert.rejects(
    booking.book(
      student,
      {
        enrollment_id: enrollmentId,
        availability_id: window.id,
        starts_at: '2026-11-05T08:30:00Z',
      },
      randomUUID(),
    ),
    fail('OUTSIDE_AVAILABILITY'),
  );
  const booked = await booking.book(
    student,
    {
      enrollment_id: enrollmentId,
      availability_id: window.id,
      starts_at: '2026-11-05T09:00:00Z',
    },
    randomUUID(),
  );
  assert.equal(booked.status, 201);
  assert.equal(
    new Date((booked.body as { starts_at: string }).starts_at).toISOString(),
    '2026-11-05T09:00:00.000Z',
  );
});
