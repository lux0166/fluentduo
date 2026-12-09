import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { testApp, objectBody, valueId, valueVersion } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

const availabilitySchema = z
  .object({
    id: z.uuid(),
    teacher_id: z.uuid(),
    starts_at: z.string(),
    ends_at: z.string(),
    version: z.number().int().positive(),
  })
  .strict();

const slotRangeSchema = z
  .object({
    starts_at: z.string(),
    ends_at: z.string(),
  })
  .strict();

const batchOutputSchema = z
  .object({
    created_count: z.number().int().nonnegative(),
    skipped_overlap_count: z.number().int().nonnegative(),
    skipped_past_count: z.number().int().nonnegative(),
    created: z.array(availabilitySchema),
    skipped_overlap: z.array(slotRangeSchema),
    skipped_past: z.array(slotRangeSchema),
  })
  .strict();

const blockDayOutputSchema = z
  .object({
    date: z.string(),
    deleted_ids: z.array(z.uuid()),
    skipped_with_lessons: z.array(availabilitySchema),
    skipped_spanning_midnight: z.array(availabilitySchema),
    booked_lessons: z.array(
      z
        .object({
          id: z.uuid(),
          student_name: z.string(),
          starts_at: z.string(),
          ends_at: z.string(),
          status: z.enum(['scheduled', 'completed', 'no_show']),
        })
        .strict(),
    ),
  })
  .strict();

test('POST /teacher-availabilities/batch/preview classifies created, skipped_overlap, and skipped_past without persisting', async () => {
  ctx.clock.instant = new Date('2026-10-24T08:00:00Z');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const t = await ctx.client(teacher);
  const s = await ctx.client(student);

  // Seed one existing DB availability window: 2026-10-25 10:00Z..12:00Z
  const existingRes = await t.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-25T10:00:00Z',
    ends_at: '2026-10-25T12:00:00Z',
  });
  assert.equal(existingRes.status, 201, JSON.stringify(existingRes.body));
  const existingId = valueId(existingRes.body);

  // Student is forbidden
  const studentPreview = await s.request('POST', '/api/v1/teacher-availabilities/batch/preview', {
    slots: [{ starts_at: '2026-10-26T08:00:00Z', ends_at: '2026-10-26T09:00:00Z' }],
  });
  assert.equal(studentPreview.status, 403);

  const previewRes = await t.request('POST', '/api/v1/teacher-availabilities/batch/preview', {
    slots: [
      // Past slot (starts_at < now)
      { starts_at: '2026-10-24T06:00:00Z', ends_at: '2026-10-24T07:00:00Z' },
      // Overlaps existing DB window (10:00..12:00Z)
      { starts_at: '2026-10-25T11:00:00Z', ends_at: '2026-10-25T13:00:00Z' },
      // Valid future slot #2 (out of order input to verify sorting)
      { starts_at: '2026-10-27T09:00:00Z', ends_at: '2026-10-27T11:00:00Z' },
      // Valid future slot #1
      { starts_at: '2026-10-26T08:00:00Z', ends_at: '2026-10-26T10:00:00Z' },
      // Intra-batch overlap against slot #1 (08:00..10:00Z)
      { starts_at: '2026-10-26T09:00:00Z', ends_at: '2026-10-26T11:00:00Z' },
    ],
  });
  assert.equal(previewRes.status, 200, JSON.stringify(previewRes.body));
  const preview = batchOutputSchema.parse(previewRes.body);

  assert.equal(preview.created_count, 2);
  assert.equal(preview.skipped_overlap_count, 2);
  assert.equal(preview.skipped_past_count, 1);
  assert.equal(preview.created[0]?.starts_at, '2026-10-26T08:00:00.000Z');
  assert.equal(preview.created[1]?.starts_at, '2026-10-27T09:00:00.000Z');
  assert.equal(preview.created[0]?.teacher_id, teacher.id);
  assert.equal(preview.created[0]?.version, 1);
  assert.deepEqual(preview.skipped_past, [
    { starts_at: '2026-10-24T06:00:00.000Z', ends_at: '2026-10-24T07:00:00.000Z' },
  ]);
  assert.equal(preview.skipped_overlap.length, 2);

  // Preview must persist 0 new rows in teacher_availabilities
  const dbRows = await ctx.fixtures.query<{ id: string }>(
    'SELECT id FROM teacher_availabilities WHERE teacher_id=$1',
    [teacher.id],
  );
  assert.deepEqual(
    dbRows.rows.map((r) => r.id),
    [existingId],
  );
});

test('POST /teacher-availabilities/batch enforces validation, ownership, idempotency, and partial overlap skipping', async () => {
  ctx.clock.instant = new Date('2026-10-24T08:00:00Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const otherTeacher = await ctx.actor('teacher');
  const a = await ctx.client(admin);
  const t = await ctx.client(teacher);

  // Existing DB slot
  const existingRes = await t.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-25T10:00:00Z',
    ends_at: '2026-10-25T12:00:00Z',
  });
  assert.equal(existingRes.status, 201);

  // Missing Idempotency-Key -> 422
  const missingKey = await t.request('POST', '/api/v1/teacher-availabilities/batch', {
    slots: [{ starts_at: '2026-10-26T08:00:00Z', ends_at: '2026-10-26T09:00:00Z' }],
  });
  assert.equal(missingKey.status, 422);
  assert.equal(objectBody(missingKey.body).code, 'IDEMPOTENCY_KEY_REQUIRED');

  // > 60 slots -> 422
  const tooManySlots = Array.from({ length: 61 }, (_, i) => {
    const start = new Date(Date.UTC(2026, 9, 25, 0, 0, 0) + i * 2 * 60 * 60 * 1000);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    return { starts_at: start.toISOString(), ends_at: end.toISOString() };
  });
  const overLimitRes = await t.request(
    'POST',
    '/api/v1/teacher-availabilities/batch',
    { slots: tooManySlots },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(overLimitRes.status, 422);

  // Beyond 56-day horizon -> 422 INVALID_TIME_RANGE
  const beyondHorizon = await t.request(
    'POST',
    '/api/v1/teacher-availabilities/batch',
    {
      slots: [{ starts_at: '2026-12-20T08:00:00Z', ends_at: '2026-12-20T09:00:00Z' }],
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(beyondHorizon.status, 422);
  assert.equal(objectBody(beyondHorizon.body).code, 'INVALID_TIME_RANGE');

  // Slot shorter than 25 min -> 422 INVALID_TIME_RANGE
  const tooShort = await t.request(
    'POST',
    '/api/v1/teacher-availabilities/batch',
    {
      slots: [{ starts_at: '2026-10-26T08:00:00Z', ends_at: '2026-10-26T08:20:00Z' }],
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(tooShort.status, 422);
  assert.equal(objectBody(tooShort.body).code, 'INVALID_TIME_RANGE');

  // Non-admin targeting another teacher -> 404
  const crossTeacher = await t.request(
    'POST',
    '/api/v1/teacher-availabilities/batch',
    {
      teacher_id: otherTeacher.id,
      slots: [{ starts_at: '2026-10-26T08:00:00Z', ends_at: '2026-10-26T09:00:00Z' }],
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(crossTeacher.status, 404);

  // Valid batch with 1 past, 1 DB overlap, 2 valid future, and 1 intra-batch duplicate
  const idemKey = randomUUID();
  const payload = {
    slots: [
      { starts_at: '2026-10-24T07:00:00Z', ends_at: '2026-10-24T08:00:00Z' },
      { starts_at: '2026-10-25T11:00:00Z', ends_at: '2026-10-25T13:00:00Z' },
      { starts_at: '2026-10-26T08:00:00Z', ends_at: '2026-10-26T10:00:00Z' },
      { starts_at: '2026-10-26T08:00:00Z', ends_at: '2026-10-26T10:00:00Z' },
      { starts_at: '2026-11-02T08:00:00Z', ends_at: '2026-11-02T10:00:00Z' },
    ],
  };

  const applyRes = await t.request('POST', '/api/v1/teacher-availabilities/batch', payload, {
    'Idempotency-Key': idemKey,
  });
  assert.equal(applyRes.status, 201, JSON.stringify(applyRes.body));
  const applied = batchOutputSchema.parse(applyRes.body);
  assert.equal(applied.created_count, 2);
  assert.equal(applied.skipped_overlap_count, 2);
  assert.equal(applied.skipped_past_count, 1);

  // DB actually has 1 (initial) + 2 (batch) = 3 windows
  const dbCount = await ctx.fixtures.query<{ c: number }>(
    'SELECT count(*)::int AS c FROM teacher_availabilities WHERE teacher_id=$1',
    [teacher.id],
  );
  assert.equal(dbCount.rows[0]?.c, 3);

  // Idempotent replay returns exact same 201 response and inserts no extra rows
  const replayRes = await t.request('POST', '/api/v1/teacher-availabilities/batch', payload, {
    'Idempotency-Key': idemKey,
  });
  assert.equal(replayRes.status, 201, JSON.stringify(replayRes.body));
  assert.deepEqual(replayRes.body, applyRes.body);

  // Same key + different body -> 409 IDEMPOTENCY_MISMATCH
  const mismatchRes = await t.request(
    'POST',
    '/api/v1/teacher-availabilities/batch',
    {
      slots: [{ starts_at: '2026-11-03T08:00:00Z', ends_at: '2026-11-03T09:00:00Z' }],
    },
    { 'Idempotency-Key': idemKey },
  );
  assert.equal(mismatchRes.status, 409);
  assert.equal(objectBody(mismatchRes.body).code, 'IDEMPOTENCY_MISMATCH');

  // Admin can batch-create for otherTeacher
  const adminBatch = await a.request(
    'POST',
    '/api/v1/teacher-availabilities/batch',
    {
      teacher_id: otherTeacher.id,
      slots: [{ starts_at: '2026-10-28T08:00:00Z', ends_at: '2026-10-28T09:00:00Z' }],
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(adminBatch.status, 201, JSON.stringify(adminBatch.body));
  assert.equal(batchOutputSchema.parse(adminBatch.body).created_count, 1);

  // Audit event availability.batch_created was recorded on teacher_profile / teacher.id
  const auditRows = await ctx.fixtures.query<{ action: string; entity_type: string }>(
    `SELECT action, entity_type FROM audit_events WHERE entity_id=$1 AND action='availability.batch_created'`,
    [teacher.id],
  );
  assert.equal(auditRows.rowCount, 1);
  assert.equal(auditRows.rows[0]?.entity_type, 'teacher_profile');
});

test('POST /teacher-availabilities/block-day deletes only empty within-day windows and preserves booked and midnight-spanning windows', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const otherTeacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const a = await ctx.client(admin);
  const t = await ctx.client(teacher);
  const s = await ctx.client(student);

  // Reject invalid calendar dates
  const badCal1 = await t.request(
    'POST',
    '/api/v1/teacher-availabilities/block-day',
    { date: '2026-02-30' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(badCal1.status, 422);

  const badCal2 = await t.request(
    'POST',
    '/api/v1/teacher-availabilities/block-day',
    { date: '2026-13-01' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(badCal2.status, 422);

  // Reject non-admin targeting another teacher
  const crossTeacher = await t.request(
    'POST',
    '/api/v1/teacher-availabilities/block-day',
    { teacher_id: otherTeacher.id, date: '2026-10-26' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(crossTeacher.status, 404);

  // Reject student
  const studentBlock = await s.request(
    'POST',
    '/api/v1/teacher-availabilities/block-day',
    { date: '2026-10-26' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(studentBlock.status, 403);

  // Setup enrollment + credits + diagnostic-not-required course for booking a lesson
  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: randomUUID(),
    title: 'Block-Day Test Course',
    package_units: 3,
    price_vnd: 300000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201, JSON.stringify(courseRes.body));
  const enrRes = await a.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: student.id, mentor_id: teacher.id, course_id: valueId(courseRes.body) },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrRes.status, 201, JSON.stringify(enrRes.body));
  const enrollmentId = valueId(enrRes.body);
  const payRes = await a.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 300000,
      credit_units: 3,
      method: 'cash',
      reference: randomUUID(),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  const confRes = await a.request(
    'POST',
    `/api/v1/payment-records/${valueId(payRes.body)}/confirmations`,
    { version: valueVersion(payRes.body), reason: 'Confirmed for block-day test' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confRes.status, 200);

  // Target VN day: 2026-10-26 (UTC: 2026-10-25T17:00:00Z .. 2026-10-26T17:00:00Z)
  // 1) Empty within-day window: 02:00Z..04:00Z (09:00..11:00 VN on 2026-10-26)
  const emptyAvRes = await t.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-26T02:00:00Z',
    ends_at: '2026-10-26T04:00:00Z',
  });
  assert.equal(emptyAvRes.status, 201);
  const emptyAvId = valueId(emptyAvRes.body);

  // 2) Within-day window with a booked lesson: 06:00Z..08:00Z (13:00..15:00 VN on 2026-10-26)
  const bookedAvRes = await t.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-26T06:00:00Z',
    ends_at: '2026-10-26T08:00:00Z',
  });
  assert.equal(bookedAvRes.status, 201);
  const bookedAvId = valueId(bookedAvRes.body);

  // 3) Overnight midnight-spanning empty window: 16:00Z..18:00Z (23:00 VN Oct 26 .. 01:00 VN Oct 27)
  const overnightAvRes = await t.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-26T16:00:00Z',
    ends_at: '2026-10-26T18:00:00Z',
  });
  assert.equal(overnightAvRes.status, 201);
  const overnightAvId = valueId(overnightAvRes.body);

  // Book a lesson inside bookedAvId
  const lessonRes = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: bookedAvId,
      starts_at: '2026-10-26T06:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(lessonRes.status, 201, JSON.stringify(lessonRes.body));
  const lessonId = valueId(lessonRes.body);

  // Also book and cancel a second lesson in bookedAvId, plus insert a self-lesson (student_id === teacher_id)
  // to verify booked_lessons excludes cancelled lessons and self-lessons.
  const cancelledLessonRes = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: bookedAvId,
      starts_at: '2026-10-26T07:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cancelledLessonRes.status, 201, JSON.stringify(cancelledLessonRes.body));
  const cancelRes = await t.request(
    'POST',
    `/api/v1/lessons/${valueId(cancelledLessonRes.body)}/cancellations`,
    { reason: 'Student cannot attend', version: 1, accept_late_charge: false },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cancelRes.status, 200);

  await ctx.fixtures.query(
    `INSERT INTO user_roles(user_id, role) VALUES($1, 'student') ON CONFLICT DO NOTHING`,
    [teacher.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO student_profiles(user_id) VALUES($1) ON CONFLICT DO NOTHING`,
    [teacher.id],
  );
  const selfEnrId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO enrollments(id, student_id, mentor_id, course_id, course_title_snapshot, package_units_snapshot, agreed_price_vnd, onboarding_policy_snapshot)
     VALUES($1, $2, $3, $4, 'Self Enrollment', 1, 0, 'flexible')`,
    [selfEnrId, teacher.id, otherTeacher.id, valueId(courseRes.body)],
  );
  await assert.rejects(
    ctx.fixtures.query(
      `INSERT INTO lessons(id, enrollment_id, availability_id, starts_at, lesson_kind)
       VALUES($1, $2, $3, $4, 'regular')`,
      [randomUUID(), selfEnrId, bookedAvId, '2026-10-26T07:00:00Z'],
    ),
    /Lesson student and teacher cannot match/,
  );

  // Execute block-day
  const blockKey = randomUUID();
  const blockRes = await t.request(
    'POST',
    '/api/v1/teacher-availabilities/block-day',
    { date: '2026-10-26' },
    { 'Idempotency-Key': blockKey },
  );
  assert.equal(blockRes.status, 200, JSON.stringify(blockRes.body));
  const blocked = blockDayOutputSchema.parse(blockRes.body);

  assert.equal(blocked.date, '2026-10-26');
  assert.deepEqual(blocked.deleted_ids, [emptyAvId]);
  assert.deepEqual(
    blocked.skipped_with_lessons.map((x) => x.id),
    [bookedAvId],
  );
  assert.deepEqual(
    blocked.skipped_spanning_midnight.map((x) => x.id),
    [overnightAvId],
  );
  assert.equal(blocked.booked_lessons.length, 1);
  assert.equal(blocked.booked_lessons[0]?.id, lessonId);
  assert.equal(blocked.booked_lessons[0]?.student_name, student.display_name);
  assert.equal(blocked.booked_lessons[0]?.status, 'scheduled');

  // Verify DB state: emptyAvId deleted, bookedAvId & overnightAvId preserved, lesson still scheduled
  const remainingAv = await ctx.fixtures.query<{ id: string }>(
    'SELECT id FROM teacher_availabilities WHERE teacher_id=$1 ORDER BY starts_at',
    [teacher.id],
  );
  assert.deepEqual(
    remainingAv.rows.map((r) => r.id),
    [bookedAvId, overnightAvId],
  );
  const lessonRow = await ctx.fixtures.query<{ status: string }>(
    'SELECT status FROM lessons WHERE id=$1',
    [lessonId],
  );
  assert.equal(lessonRow.rows[0]?.status, 'scheduled');

  // Idempotent replay returns exact same response
  const blockReplay = await t.request(
    'POST',
    '/api/v1/teacher-availabilities/block-day',
    { date: '2026-10-26' },
    { 'Idempotency-Key': blockKey },
  );
  assert.equal(blockReplay.status, 200, JSON.stringify(blockReplay.body));
  assert.deepEqual(blockReplay.body, blockRes.body);

  // Verify availability.day_blocked audit event was recorded
  const auditRows = await ctx.fixtures.query<{ action: string; entity_type: string }>(
    `SELECT action, entity_type FROM audit_events WHERE entity_id=$1 AND action='availability.day_blocked'`,
    [emptyAvId],
  );
  assert.equal(auditRows.rowCount, 1);
  assert.equal(auditRows.rows[0]?.entity_type, 'availability');
});

test('POST /teacher-availabilities/block-day skips a window booked while waiting on its availability FOR UPDATE lock', async () => {
  ctx.clock.instant = new Date('2026-10-24T08:00:00Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const a = await ctx.client(admin);
  const t = await ctx.client(teacher);

  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: randomUUID(),
    title: 'Concurrent Block Day Race Course',
    package_units: 6,
    price_vnd: 600000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201);
  const enrRes = await a.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: student.id,
      mentor_id: teacher.id,
      course_id: valueId(courseRes.body),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrRes.status, 201);
  const enrollmentId = valueId(enrRes.body);
  const payRes = await a.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 600000,
      credit_units: 6,
      method: 'cash',
      reference: randomUUID(),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  const confirmRes = await a.request(
    'POST',
    `/api/v1/payment-records/${valueId(payRes.body)}/confirmations`,
    { version: valueVersion(payRes.body), reason: 'Confirmed' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confirmRes.status, 200);

  // Target VN day: 2026-10-27
  const emptyAvRes = await t.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-27T02:00:00Z',
    ends_at: '2026-10-27T04:00:00Z',
  });
  assert.equal(emptyAvRes.status, 201);
  const emptyAvId = valueId(emptyAvRes.body);

  const racedAvRes = await t.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-27T06:00:00Z',
    ends_at: '2026-10-27T08:00:00Z',
  });
  assert.equal(racedAvRes.status, 201);
  const racedAvId = valueId(racedAvRes.body);

  const concurrentLessonId = randomUUID();
  const conn = await ctx.fixtures.connect();
  let committed = false;
  try {
    await conn.query('BEGIN');
    // Hold FOR UPDATE on racedAvId so block-day blocks on the availability lock first
    await conn.query('SELECT id FROM teacher_availabilities WHERE id=$1 FOR UPDATE', [racedAvId]);

    const blockPromise = t.request(
      'POST',
      '/api/v1/teacher-availabilities/block-day',
      { date: '2026-10-27' },
      { 'Idempotency-Key': randomUUID() },
    );

    await new Promise((resolve) => setTimeout(resolve, 120));

    await conn.query(
      `INSERT INTO lessons(id, enrollment_id, availability_id, starts_at, lesson_kind)
       VALUES($1, $2, $3, $4, 'regular')`,
      [concurrentLessonId, enrollmentId, racedAvId, '2026-10-27T06:00:00Z'],
    );
    await conn.query('COMMIT');
    committed = true;

    const blockRes = await blockPromise;
    assert.equal(blockRes.status, 200, JSON.stringify(blockRes.body));
    const blocked = blockDayOutputSchema.parse(blockRes.body);
    assert.deepEqual(blocked.deleted_ids, [emptyAvId]);
    assert.deepEqual(
      blocked.skipped_with_lessons.map((x) => x.id),
      [racedAvId],
    );
    assert.equal(blocked.booked_lessons.length, 1);
    assert.equal(blocked.booked_lessons[0]?.id, concurrentLessonId);
  } finally {
    if (!committed) {
      await conn.query('ROLLBACK').catch(() => undefined);
    }
    conn.release();
  }

  const remaining = await ctx.fixtures.query<{ id: string }>(
    'SELECT id FROM teacher_availabilities WHERE teacher_id=$1 ORDER BY starts_at',
    [teacher.id],
  );
  assert.deepEqual(
    remaining.rows.map((r) => r.id),
    [racedAvId],
  );
});
