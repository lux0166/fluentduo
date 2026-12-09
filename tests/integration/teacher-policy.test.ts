import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { testApp, objectBody, valueId } from '../helpers/test-app';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

async function fixture(useMentorForLesson = false) {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const admin = await ctx.actor('admin'),
    student = await ctx.actor('student');
  const mentor = await ctx.actor('teacher');
  const teacher = useMentorForLesson ? mentor : await ctx.actor('teacher');
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = $1',
    [teacher.id],
  );
  const academics = ctx.app.get(AcademicsService);
  const course = await academics.createCourse(admin, {
    code: randomUUID(),
    title: 'Teacher policy fixture',
    package_units: 3,
    price_vnd: 300000,
  });
  const enrollment = await academics.createEnrollment(admin, {
    student_id: student.id,
    mentor_id: mentor.id,
    course_id: course.id,
  });
  const billing = ctx.app.get(BillingService);
  const payment = await billing.create(
    admin,
    {
      enrollment_id: enrollment.id,
      amount_vnd: 300000,
      credit_units: 3,
      method: 'bank_transfer',
      reference: randomUUID(),
    },
    randomUUID(),
  );
  await billing.action(
    admin,
    valueId(payment.body),
    { version: 1, reason: 'Received payment' },
    'confirm',
    randomUUID(),
  );
  const availability = await ctx.app.get(AvailabilityService).create(teacher, {
    teacher_id: teacher.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-25T12:00:00Z',
  });
  return { admin, student, mentor, teacher, enrollment, availability };
}

test('enrollment detail shares list permissions and hides billing fields from teachers', async () => {
  const f = await fixture();
  const path = '/api/v1/enrollments/' + f.enrollment.id;
  const admin = await ctx.client(f.admin);
  const student = await ctx.client(f.student);
  const mentor = await ctx.client(f.mentor);
  const otherTeacher = await ctx.client(f.teacher);

  const adminDetail = await admin.request('GET', path);
  assert.equal(adminDetail.status, 200);
  const record = objectBody(adminDetail.body);
  assert.equal(record.id, f.enrollment.id);
  assert.equal(record.agreed_price_vnd, 300000);
  assert.equal(typeof record.student_display_name, 'string');
  const search = await admin.request('GET', '/api/v1/enrollments?q=' + f.enrollment.id);
  assert.equal(search.status, 200);
  const matches = objectBody(search.body).items;
  assert.ok(Array.isArray(matches));
  assert.deepEqual(
    matches.map((row) => objectBody(row).id),
    [f.enrollment.id],
  );
  const studentDetail = await student.request('GET', path);
  assert.equal(studentDetail.status, 200);
  assert.equal(objectBody(studentDetail.body).agreed_price_vnd, 300000);
  const mentorDetail = await mentor.request('GET', path);
  assert.equal(mentorDetail.status, 200);
  assert.equal(objectBody(mentorDetail.body).agreed_price_vnd, undefined);
  assert.equal(objectBody(mentorDetail.body).student_display_name, undefined);
  assert.equal((await mentor.request('GET', '/api/v1/enrollments?q=fixture')).status, 403);
  assert.equal((await otherTeacher.request('GET', path)).status, 404);
  assert.equal((await admin.request('GET', '/api/v1/enrollments/' + randomUUID())).status, 404);
});

test('student may book an active teacher other than the mentor, but not a blocked teacher or another student enrollment', async () => {
  const f = await fixture();
  const student = await ctx.client(f.student),
    admin = await ctx.client(f.admin);
  const input = {
    enrollment_id: f.enrollment.id,
    availability_id: f.availability.id,
    starts_at: '2026-10-25T08:00:00Z',
  };
  const slots = await student.request(
    'GET',
    `/api/v1/lesson-slots?teacher_id=${f.teacher.id}&from=2026-10-25T08:00:00Z&to=2026-10-25T12:00:00Z`,
  );
  assert.equal(slots.status, 200);
  assert.ok(
    Array.isArray(slots.body) &&
      slots.body.some((slot) => objectBody(slot).availability_id === f.availability.id),
  );
  const booked = await student.request('POST', '/api/v1/lessons', input, {
    'Idempotency-Key': randomUUID(),
  });
  assert.equal(booked.status, 201);
  assert.equal(objectBody(booked.body).teacher_id, f.teacher.id);
  assert.notEqual(f.teacher.id, f.mentor.id);
  const outsider = await ctx.client(await ctx.actor('student'));
  assert.equal(
    (
      await outsider.request(
        'POST',
        '/api/v1/lessons',
        { ...input, starts_at: '2026-10-25T09:00:00Z' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    404,
  );
  const blocked = await admin.request('PATCH', `/api/v1/users/${f.teacher.id}`, {
    version: 1,
    status: 'blocked',
  });
  assert.equal(blocked.status, 200);
  const refused = await student.request(
    'POST',
    '/api/v1/lessons',
    { ...input, starts_at: '2026-10-25T09:00:00Z' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(refused.status, 409);
  assert.equal(objectBody(refused.body).code, 'TEACHER_UNAVAILABLE');
});

test('dual-role accounts cannot book themselves, including bookings made by an administrator', async () => {
  const f = await fixture();
  await ctx.fixtures.query("INSERT INTO user_roles(user_id,role) VALUES($1,'teacher')", [
    f.student.id,
  ]);
  await ctx.fixtures.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [f.student.id]);
  const availability = await ctx.app.get(AvailabilityService).create(f.admin, {
    teacher_id: f.student.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-25T12:00:00Z',
  });
  const student = await ctx.client(f.student);
  const admin = await ctx.client(f.admin);
  for (const client of [student, admin]) {
    const response = await client.request(
      'POST',
      '/api/v1/lessons',
      {
        enrollment_id: f.enrollment.id,
        availability_id: availability.id,
        starts_at: '2026-10-25T08:00:00Z',
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(response.status, 422);
    assert.equal(objectBody(response.body).code, 'SELF_BOOKING_NOT_ALLOWED');
  }
  const slots = await student.request(
    'GET',
    `/api/v1/lesson-slots?teacher_id=${f.student.id}&from=2026-10-25T08:00:00Z&to=2026-10-25T12:00:00Z`,
  );
  assert.deepEqual(slots.body, []);
  const ledger = await student.request(
    'GET',
    `/api/v1/enrollments/${f.enrollment.id}/credit-ledger`,
  );
  assert.deepEqual(objectBody(ledger.body).totals, { available: 3, reserved: 0, consumed: 0 });
});

test('historical self-taught lessons cannot receive feedback or influence quality reports', async () => {
  const f = await fixture();
  await ctx.fixtures.query("INSERT INTO user_roles(user_id,role) VALUES($1,'teacher')", [
    f.student.id,
  ]);
  await ctx.fixtures.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [f.student.id]);
  const availability = await ctx.app.get(AvailabilityService).create(f.admin, {
    teacher_id: f.student.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-25T12:00:00Z',
  });
  const lessonId = randomUUID();
  const seedConn = await ctx.fixtures.connect();
  try {
    await seedConn.query('BEGIN');
    await seedConn.query('ALTER TABLE lessons DISABLE TRIGGER lesson_schedule_guard');
    await seedConn.query(
      `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,ended_at)
       VALUES($1,$2,$3,'2026-10-25T08:00:00Z','completed','2026-10-25T09:00:00Z')`,
      [lessonId, f.enrollment.id, availability.id],
    );
    await seedConn.query('ALTER TABLE lessons ENABLE TRIGGER lesson_schedule_guard');
    await seedConn.query('COMMIT');
  } catch (err) {
    await seedConn.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    seedConn.release();
  }
  ctx.clock.instant = new Date('2026-10-25T10:00:00Z');
  const student = await ctx.client(f.student);
  const response = await student.request('POST', `/api/v1/lessons/${lessonId}/feedback`, {
    satisfaction: 5,
    content_fit: 5,
    comment: 'Self-rating must be rejected',
  });
  assert.equal(response.status, 409);
  assert.equal(objectBody(response.body).code, 'SELF_FEEDBACK_NOT_ALLOWED');
  await ctx.fixtures.query(
    `INSERT INTO lesson_feedback(lesson_id,satisfaction,content_fit,comment,created_at)
     VALUES($1,5,5,'Legacy self-rating','2026-10-25T09:30:00Z')`,
    [lessonId],
  );
  const admin = await ctx.client(f.admin);
  const report = await admin.request(
    'GET',
    `/api/v1/reports/teaching-quality?teacher_id=${f.student.id}&from=2026-10-25T00:00:00Z&to=2026-10-26T00:00:00Z`,
  );
  assert.equal(report.status, 200);
  assert.equal(objectBody(report.body).feedback_count, 0);
  assert.deepEqual(objectBody(report.body).lessons, {
    completed: 0,
    no_show: 0,
    cancelled: 0,
    pending_overdue: 0,
  });
});

test('mentor handover preserves booked teacher and credits; only the actual teacher completes the old lesson', async () => {
  const f = await fixture(true);
  const admin = await ctx.client(f.admin),
    student = await ctx.client(f.student);
  const oldMentor = await ctx.client(f.mentor),
    actualTeacher = await ctx.client(f.teacher);
  const next = await ctx.actor('teacher'),
    newMentor = await ctx.client(next);
  const booked = await student.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: f.enrollment.id,
      availability_id: f.availability.id,
      starts_at: '2026-10-25T08:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(booked.status, 201);
  const lessonId = valueId(booked.body);
  const ledgerBefore = await student.request(
    'GET',
    `/api/v1/enrollments/${f.enrollment.id}/credit-ledger`,
  );
  const changed = await admin.request('PATCH', `/api/v1/enrollments/${f.enrollment.id}`, {
    mentor_id: next.id,
    version: 1,
    reason: 'Mentor handover; keep existing bookings',
  });
  assert.equal(changed.status, 200);
  const oldLesson = await student.request('GET', `/api/v1/lessons/${lessonId}`);
  assert.equal(objectBody(oldLesson.body).teacher_id, f.teacher.id);
  assert.equal(objectBody(oldLesson.body).status, 'scheduled');
  const ledgerAfter = await student.request(
    'GET',
    `/api/v1/enrollments/${f.enrollment.id}/credit-ledger`,
  );
  assert.deepEqual(ledgerAfter.body, ledgerBefore.body);
  assert.equal(
    (
      await admin.request('PATCH', `/api/v1/enrollments/${f.enrollment.id}`, {
        mentor_id: f.mentor.id,
        version: 1,
        reason: 'Stale handover',
      })
    ).status,
    409,
  );
  const plans = `/api/v1/enrollments/${f.enrollment.id}/learning-plans`;
  assert.equal((await oldMentor.request('GET', plans)).status, 404);
  assert.equal((await newMentor.request('GET', plans)).status, 200);
  const history = `/api/v1/enrollments/${f.enrollment.id}/learning-history`;
  assert.equal((await oldMentor.request('GET', history)).status, 404);
  assert.equal((await newMentor.request('GET', history)).status, 200);
  assert.equal((await student.request('GET', history)).status, 403);
  assert.equal((await actualTeacher.request('GET', `/api/v1/lessons/${lessonId}`)).status, 200);
  ctx.clock.instant = new Date('2026-10-25T10:00:00Z');
  const newMentorAfter = await ctx.client(next),
    actualTeacherAfter = await ctx.client(f.teacher);
  const completion = {
    version: 1,
    attendance: 'attended',
    summary: 'Practised explaining a work task.',
  };
  assert.equal(
    (
      await newMentorAfter.request('POST', `/api/v1/lessons/${lessonId}/completions`, completion, {
        'Idempotency-Key': randomUUID(),
      })
    ).status,
    404,
  );
  const completed = await actualTeacherAfter.request(
    'POST',
    `/api/v1/lessons/${lessonId}/completions`,
    completion,
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(completed.status, 200);
  assert.equal(objectBody(completed.body).status, 'completed');
});

test('revoking teacher role excludes user from directory, enrollments, handover, availabilities, slots, and bookings', async () => {
  const savedNow = ctx.clock.instant;
  try {
    const f = await fixture();
    const extraTeacher = await ctx.actor('teacher');
    await ctx.fixtures.query(
      'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = $1',
      [extraTeacher.id],
    );
    const adminClient = await ctx.client(f.admin);
    const studentClient = await ctx.client(f.student);
    const course = await ctx.app.get(AcademicsService).createCourse(f.admin, {
      code: randomUUID(),
      title: 'Role integrity course',
      package_units: 2,
      price_vnd: 200000,
    });
    const extraAvailability = await ctx.app.get(AvailabilityService).create(extraTeacher, {
      teacher_id: extraTeacher.id,
      starts_at: '2026-10-25T08:00:00Z',
      ends_at: '2026-10-25T10:00:00Z',
    });

    async function listAllTeacherIds(): Promise<string[]> {
      const ids: string[] = [];
      let cursor: string | null = null;
      for (let pageIndex = 0; pageIndex < 20; pageIndex++) {
        const query = cursor ? `?limit=100&cursor=${encodeURIComponent(cursor)}` : '?limit=100';
        const res = await adminClient.request('GET', `/api/v1/teachers${query}`);
        assert.equal(res.status, 200);
        const body = objectBody(res.body);
        for (const item of body.items as Array<{ id: string }>) ids.push(item.id);
        cursor = typeof body.next_cursor === 'string' ? body.next_cursor : null;
        if (!cursor) break;
      }
      return ids;
    }

    assert.equal((await listAllTeacherIds()).includes(extraTeacher.id), true);
    const slotsBefore = await studentClient.request(
      'GET',
      `/api/v1/lesson-slots?teacher_id=${extraTeacher.id}&from=2026-10-25T08:00:00Z&to=2026-10-25T10:00:00Z`,
    );
    assert.equal(slotsBefore.status, 200);
    assert.ok(Array.isArray(slotsBefore.body) && slotsBefore.body.length > 0);

    await ctx.fixtures.query("DELETE FROM user_roles WHERE user_id=$1 AND role='teacher'", [
      extraTeacher.id,
    ]);

    assert.equal((await listAllTeacherIds()).includes(extraTeacher.id), false);

    const newEnrollment = await adminClient.request(
      'POST',
      '/api/v1/enrollments',
      { student_id: f.student.id, mentor_id: extraTeacher.id, course_id: course.id },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(newEnrollment.status, 404);

    const handover = await adminClient.request('PATCH', `/api/v1/enrollments/${f.enrollment.id}`, {
      mentor_id: extraTeacher.id,
      version: 1,
      reason: 'Handover to revoked teacher',
    });
    assert.equal(handover.status, 404);

    const createAvailability = await adminClient.request('POST', '/api/v1/teacher-availabilities', {
      teacher_id: extraTeacher.id,
      starts_at: '2026-10-26T08:00:00Z',
      ends_at: '2026-10-26T10:00:00Z',
    });
    assert.equal(createAvailability.status, 404);

    const slotsAfter = await studentClient.request(
      'GET',
      `/api/v1/lesson-slots?teacher_id=${extraTeacher.id}&from=2026-10-25T08:00:00Z&to=2026-10-25T10:00:00Z`,
    );
    assert.equal(slotsAfter.status, 200);
    assert.deepEqual(slotsAfter.body, []);

    const bookRevoked = await studentClient.request(
      'POST',
      '/api/v1/lessons',
      {
        enrollment_id: f.enrollment.id,
        availability_id: extraAvailability.id,
        starts_at: '2026-10-25T08:00:00Z',
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(bookRevoked.status, 409);
    assert.equal(objectBody(bookRevoked.body).code, 'TEACHER_UNAVAILABLE');
  } finally {
    ctx.clock.instant = savedNow;
  }
});

test('revoking student role rejects new enrollments with 404 and admin bookings on existing enrollments with INVALID_STATE', async () => {
  const savedNow = ctx.clock.instant;
  try {
    const f = await fixture();
    const revokedStudent = await ctx.actor('student');
    const adminClient = await ctx.client(f.admin);
    const course = await ctx.app.get(AcademicsService).createCourse(f.admin, {
      code: randomUUID(),
      title: 'Student role integrity course',
      package_units: 2,
      price_vnd: 200000,
    });

    await ctx.fixtures.query("DELETE FROM user_roles WHERE user_id=$1 AND role='student'", [
      revokedStudent.id,
    ]);
    const rejectedEnrollment = await adminClient.request(
      'POST',
      '/api/v1/enrollments',
      { student_id: revokedStudent.id, mentor_id: f.mentor.id, course_id: course.id },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(rejectedEnrollment.status, 404);

    await ctx.fixtures.query("DELETE FROM user_roles WHERE user_id=$1 AND role='student'", [
      f.student.id,
    ]);
    const rejectedBooking = await adminClient.request(
      'POST',
      '/api/v1/lessons',
      {
        enrollment_id: f.enrollment.id,
        availability_id: f.availability.id,
        starts_at: '2026-10-25T08:00:00Z',
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(rejectedBooking.status, 409);
    assert.equal(objectBody(rejectedBooking.body).code, 'INVALID_STATE');
  } finally {
    ctx.clock.instant = savedNow;
  }
});

test('historical self-taught lesson cancelled within 12 hours enforces late student cancellation policy', async () => {
  const savedNow = ctx.clock.instant;
  try {
    const f = await fixture();
    await ctx.fixtures.query("INSERT INTO user_roles(user_id,role) VALUES($1,'teacher')", [
      f.student.id,
    ]);
    await ctx.fixtures.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [f.student.id]);
    const availability = await ctx.app.get(AvailabilityService).create(f.admin, {
      teacher_id: f.student.id,
      starts_at: '2026-10-25T08:00:00Z',
      ends_at: '2026-10-25T12:00:00Z',
    });
    const lessonId = randomUUID();
    const seedConn = await ctx.fixtures.connect();
    try {
      await seedConn.query('BEGIN');
      await seedConn.query('ALTER TABLE lessons DISABLE TRIGGER lesson_schedule_guard');
      await seedConn.query(
        `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at) VALUES($1,$2,$3,'2026-10-25T08:00:00Z')`,
        [lessonId, f.enrollment.id, availability.id],
      );
      await seedConn.query('ALTER TABLE lessons ENABLE TRIGGER lesson_schedule_guard');
      await seedConn.query('COMMIT');
    } catch (err) {
      await seedConn.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      seedConn.release();
    }
    await ctx.fixtures.query(
      'INSERT INTO credit_movements(id,lesson_id,actor_id) VALUES($1,$2,$3)',
      [randomUUID(), lessonId, f.student.id],
    );

    ctx.clock.instant = new Date('2026-10-25T00:00:00Z');
    const studentClient = await ctx.client(f.student);

    const unconfirmed = await studentClient.request(
      'POST',
      `/api/v1/lessons/${lessonId}/cancellations`,
      { version: 1, reason: 'Late self-taught cancel', accept_late_charge: false },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(unconfirmed.status, 409);
    assert.equal(objectBody(unconfirmed.body).code, 'POLICY_CONFIRMATION_REQUIRED');

    const confirmed = await studentClient.request(
      'POST',
      `/api/v1/lessons/${lessonId}/cancellations`,
      { version: 1, reason: 'Confirmed late self-taught cancel', accept_late_charge: true },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(confirmed.status, 200);
    assert.equal(objectBody(confirmed.body).cancellation_policy, 'late');
  } finally {
    ctx.clock.instant = savedNow;
  }
});

test('revoked teacher and unauthorized callers fail immediately without waiting on enrollment FOR UPDATE lock', async () => {
  const savedNow = ctx.clock.instant;
  try {
    const f = await fixture();
    const studentClient = await ctx.client(f.student);
    const booked = await studentClient.request(
      'POST',
      '/api/v1/lessons',
      {
        enrollment_id: f.enrollment.id,
        availability_id: f.availability.id,
        starts_at: '2026-10-25T08:00:00Z',
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(booked.status, 201);
    const lessonId = valueId(booked.body);

    // Keep student role on f.teacher so cancel reaches reference() instead of stopping at requireRole(),
    // and add teacher role to f.student so complete/meeting reach reference().
    await ctx.fixtures.query("INSERT INTO user_roles(user_id,role) VALUES($1,'student')", [
      f.teacher.id,
    ]);
    await ctx.fixtures.query('INSERT INTO student_profiles(user_id) VALUES($1)', [f.teacher.id]);
    await ctx.fixtures.query("INSERT INTO user_roles(user_id,role) VALUES($1,'teacher')", [
      f.student.id,
    ]);
    await ctx.fixtures.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [f.student.id]);

    ctx.clock.instant = new Date('2026-10-25T10:00:00Z');
    const teacherClient = await ctx.client(f.teacher);
    const mentorClient = await ctx.client(f.mentor);
    const dualStudentClient = await ctx.client(f.student);

    await ctx.fixtures.query("DELETE FROM user_roles WHERE user_id=$1 AND role='teacher'", [
      f.teacher.id,
    ]);

    const guard = <T>(promise: Promise<T>) =>
      Promise.race([
        promise,
        delay(1500).then(() => {
          throw new Error('Request blocked waiting on enrollment FOR UPDATE lock');
        }),
      ]);

    const blocker = await ctx.fixtures.connect();
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM enrollments WHERE id=$1 FOR UPDATE', [f.enrollment.id]);
    try {
      const revokedCancel = await guard(
        teacherClient.request(
          'POST',
          `/api/v1/lessons/${lessonId}/cancellations`,
          { version: 1, reason: 'Revoked cancel', accept_late_charge: false },
          { 'Idempotency-Key': randomUUID() },
        ),
      );
      assert.equal(revokedCancel.status, 404);

      const revokedComplete = await guard(
        teacherClient.request(
          'POST',
          `/api/v1/lessons/${lessonId}/completions`,
          { version: 1, attendance: 'attended', summary: 'Revoked complete' },
          { 'Idempotency-Key': randomUUID() },
        ),
      );
      assert.equal(revokedComplete.status, 403);

      const revokedMeeting = await guard(
        teacherClient.request('PATCH', `/api/v1/lessons/${lessonId}/meeting-link`, {
          version: 1,
          meeting_url: 'https://meet.google.com/abc-defg-hij',
        }),
      );
      assert.equal(revokedMeeting.status, 403);

      const nonTeachingCancel = await guard(
        mentorClient.request(
          'POST',
          `/api/v1/lessons/${lessonId}/cancellations`,
          { version: 1, reason: 'Non-teaching mentor cancel', accept_late_charge: false },
          { 'Idempotency-Key': randomUUID() },
        ),
      );
      assert.equal(nonTeachingCancel.status, 404);

      const nonTeachingComplete = await guard(
        mentorClient.request(
          'POST',
          `/api/v1/lessons/${lessonId}/completions`,
          { version: 1, attendance: 'attended', summary: 'Non-teaching mentor complete' },
          { 'Idempotency-Key': randomUUID() },
        ),
      );
      assert.equal(nonTeachingComplete.status, 404);

      const nonTeachingMeeting = await guard(
        mentorClient.request('PATCH', `/api/v1/lessons/${lessonId}/meeting-link`, {
          version: 1,
          meeting_url: 'https://meet.google.com/abc-defg-hij',
        }),
      );
      assert.equal(nonTeachingMeeting.status, 404);

      const studentComplete = await guard(
        dualStudentClient.request(
          'POST',
          `/api/v1/lessons/${lessonId}/completions`,
          { version: 1, attendance: 'attended', summary: 'Student complete' },
          { 'Idempotency-Key': randomUUID() },
        ),
      );
      assert.equal(studentComplete.status, 404);

      const studentMeeting = await guard(
        dualStudentClient.request('PATCH', `/api/v1/lessons/${lessonId}/meeting-link`, {
          version: 1,
          meeting_url: 'https://meet.google.com/abc-defg-hij',
        }),
      );
      assert.equal(studentMeeting.status, 404);
    } finally {
      await blocker.query('COMMIT');
      blocker.release();
    }
  } finally {
    ctx.clock.instant = savedNow;
  }
});
