import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { testApp, objectBody } from '../helpers/test-app';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { BookingService } from '../../apps/api/src/modules/scheduling/booking.service';
import { LessonSeriesService } from '../../apps/api/src/modules/scheduling/lesson-series.service';
import { RescheduleService } from '../../apps/api/src/modules/scheduling/reschedule.service';
import { PlansService } from '../../apps/api/src/modules/learning/application/plans.service';
import { GoalEvidenceService } from '../../apps/api/src/modules/learning/application/goal-evidence.service';
import { AppError } from '../../apps/api/src/shared/errors/app-error';

let ctx: Awaited<ReturnType<typeof testApp>>;
let admin: Actor, mentor: Actor, otherTeacher: Actor, student: Actor;
let availability: AvailabilityService,
  booking: BookingService,
  series: LessonSeriesService,
  reschedules: RescheduleService,
  plans: PlansService,
  goals: GoalEvidenceService;

before(async () => {
  ctx = await testApp();
  admin = await ctx.actor('admin');
  mentor = await ctx.actor('teacher');
  otherTeacher = await ctx.actor('teacher');
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = $1',
    [otherTeacher.id],
  );
  student = await ctx.actor('student');
  availability = ctx.app.get(AvailabilityService);
  booking = ctx.app.get(BookingService);
  series = ctx.app.get(LessonSeriesService);
  reschedules = ctx.app.get(RescheduleService);
  plans = ctx.app.get(PlansService);
  goals = ctx.app.get(GoalEvidenceService);
});

after(async () => {
  if (ctx) await ctx.close();
});

async function setupEnrollment(
  policy: 'flexible' | 'diagnostic_required',
  units: number,
  learner: Actor = student,
  assignedMentor: Actor = mentor,
) {
  const adminClient = await ctx.client(admin);
  const courseRes = await adminClient.request('POST', '/api/v1/courses', {
    code: 'M4-' + randomUUID().slice(0, 8),
    title: 'M4 Scheduling Course',
    package_units: units,
    price_vnd: units * 300000,
    onboarding_policy: policy,
  });
  assert.equal(courseRes.status, 201);
  const course = objectBody(courseRes.body);

  const enrollRes = await adminClient.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: learner.id,
      mentor_id: assignedMentor.id,
      course_id: course.id,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollRes.status, 201);
  const enrollment = objectBody(enrollRes.body);

  const payRes = await adminClient.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollment.id,
      amount_vnd: units * 300000,
      credit_units: units,
      method: 'cash',
      reference: 'M4-' + randomUUID().slice(0, 8),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  const pay = objectBody(payRes.body);
  const confirmRes = await adminClient.request(
    'POST',
    `/api/v1/payment-records/${pay.id}/confirmations`,
    { version: pay.version, reason: 'Confirmed' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confirmRes.status, 200);
  return String(enrollment.id);
}

test('reschedule works at available=0 reserved=1, copies published goals, cancels/reschedules reminders, and enforces limit=2 for student only', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const enrollmentId = await setupEnrollment('flexible', 1);
  const draftPlan = await plans.create(mentor, enrollmentId, {
    base_plan_id: null,
    base_version: 0,
    goal: 'Improve meeting fluency',
    items: [
      {
        skill: 'speaking',
        objective: 'Present updates concisely',
        target_score: 75,
        target_date: null,
      },
    ],
  });
  const firstPlanItem = draftPlan.items[0];
  assert.ok(firstPlanItem);
  const planItemId = firstPlanItem.id;
  await plans.publish(mentor, draftPlan.id, { version: 1 }, randomUUID());

  const mentorAvail = await availability.create(mentor, {
    teacher_id: mentor.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-27T18:00:00Z',
  });
  const otherAvail = await availability.create(otherTeacher, {
    teacher_id: otherTeacher.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-27T18:00:00Z',
  });

  const studentClient = await ctx.client(student);
  const bookRes = await studentClient.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: mentorAvail.id,
      starts_at: '2026-10-25T10:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(bookRes.status, 201);
  const l1 = objectBody(bookRes.body);
  assert.deepEqual(l1.credits, { available: 0, reserved: 1, consumed: 0 });
  assert.equal(l1.reschedule_count, 0);
  assert.equal(l1.rescheduled_from_id, null);

  const detail = await studentClient.request('GET', `/api/v1/lessons/${l1.id}`);
  assert.equal(detail.status, 200);
  const studentActions = objectBody(objectBody(detail.body).actions);
  assert.equal(studentActions.cancellation, 'release');
  assert.equal(studentActions.can_reschedule, true);
  assert.equal(studentActions.can_edit_meeting, false);

  const teacherClient = await ctx.client(mentor);
  const teacherDetail = await teacherClient.request('GET', `/api/v1/lessons/${l1.id}`);
  assert.equal(teacherDetail.status, 200);
  const teacherActions = objectBody(objectBody(teacherDetail.body).actions);
  assert.equal(teacherActions.can_reschedule, true);
  assert.equal(teacherActions.can_edit_meeting, true);

  const linked = await goals.putLinks(mentor, 'lesson', String(l1.id), {
    version: Number(l1.version),
    item_ids: [planItemId],
  });

  const agendaSaved = await studentClient.request('PUT', `/api/v1/lessons/${l1.id}/agenda`, {
    student_questions: 'How to structure a 60-second status update?',
    version: 0,
  });
  assert.equal(agendaSaved.status, 200);

  const l1Reminders = await ctx.fixtures.query<{ status: string }>(
    'SELECT status FROM notifications WHERE lesson_id=$1',
    [l1.id],
  );
  assert.ok(l1Reminders.rows.length >= 1);

  // Student reschedules L1 -> L2 to otherTeacher while available=0, reserved=1
  const resched1Key = randomUUID();
  const resched1Body = {
    availability_id: otherAvail.id,
    starts_at: '2026-10-26T10:00:00Z',
    version: linked.version,
    reason: 'Conflict with work shift',
  };
  const r1Res = await studentClient.request(
    'POST',
    `/api/v1/lessons/${l1.id}/reschedules`,
    resched1Body,
    { 'Idempotency-Key': resched1Key },
  );
  assert.equal(r1Res.status, 201);
  const l2 = objectBody(r1Res.body);
  assert.equal(l2.teacher_id, otherTeacher.id);
  assert.equal(l2.rescheduled_from_id, l1.id);
  assert.equal(l2.reschedule_count, 1);
  assert.deepEqual(l2.credits, { available: 0, reserved: 1, consumed: 0 });

  // Idempotent replay + key reuse check
  const replay = await studentClient.request(
    'POST',
    `/api/v1/lessons/${l1.id}/reschedules`,
    resched1Body,
    { 'Idempotency-Key': resched1Key },
  );
  assert.equal(replay.status, 201);
  assert.equal(objectBody(replay.body).id, l2.id);

  const alteredReplay = await studentClient.request(
    'POST',
    `/api/v1/lessons/${l1.id}/reschedules`,
    { ...resched1Body, starts_at: '2026-10-26T12:00:00Z' },
    { 'Idempotency-Key': resched1Key },
  );
  assert.equal(alteredReplay.status, 409);
  assert.equal(objectBody(alteredReplay.body).code, 'IDEMPOTENCY_MISMATCH');

  // Verify old lesson cancelled refundable, old reminders cancelled, new reminders pending, goals copied
  const oldRow = await ctx.fixtures.query<{ status: string; cancellation_policy: string }>(
    'SELECT status, cancellation_policy FROM lessons WHERE id=$1',
    [l1.id],
  );
  assert.deepEqual(oldRow.rows[0], { status: 'cancelled', cancellation_policy: 'refundable' });

  const oldNotifs = await ctx.fixtures.query<{ status: string }>(
    "SELECT status FROM notifications WHERE lesson_id=$1 AND status='pending'",
    [l1.id],
  );
  assert.equal(oldNotifs.rows.length, 0);

  const newNotifs = await ctx.fixtures.query<{ status: string }>(
    "SELECT status FROM notifications WHERE lesson_id=$1 AND status='pending'",
    [l2.id],
  );
  assert.ok(newNotifs.rows.length >= 1);

  const copiedGoals = await ctx.fixtures.query<{ item_id: string }>(
    'SELECT item_id FROM lesson_learning_goals WHERE lesson_id=$1',
    [l2.id],
  );
  assert.deepEqual(
    copiedGoals.rows.map((r) => r.item_id),
    [planItemId],
  );

  const copiedAgenda = objectBody(
    (await studentClient.request('GET', `/api/v1/lessons/${l2.id}/agenda`)).body,
  );
  assert.equal(copiedAgenda.focus_prompt, 'Present updates concisely');
  assert.equal(copiedAgenda.student_questions, 'How to structure a 60-second status update?');
  assert.equal(copiedAgenda.version, 1);

  // Student reschedules L2 -> L3 (count = 2)
  const r2Res = await studentClient.request(
    'POST',
    `/api/v1/lessons/${l2.id}/reschedules`,
    {
      availability_id: mentorAvail.id,
      starts_at: '2026-10-27T09:00:00Z',
      version: l2.version,
      reason: 'Second reschedule',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(r2Res.status, 201);
  const l3 = objectBody(r2Res.body);
  assert.equal(l3.reschedule_count, 2);

  // 3rd student reschedule L3 -> blocked with 409 RESCHEDULE_LIMIT_REACHED
  const r3Blocked = await studentClient.request(
    'POST',
    `/api/v1/lessons/${l3.id}/reschedules`,
    {
      availability_id: otherAvail.id,
      starts_at: '2026-10-27T11:00:00Z',
      version: l3.version,
      reason: 'Third attempt',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(r3Blocked.status, 409);
  assert.equal(objectBody(r3Blocked.body).code, 'RESCHEDULE_LIMIT_REACHED');

  // Admin is exempt from limit=2
  const adminClient = await ctx.client(admin);
  const r3Admin = await adminClient.request(
    'POST',
    `/api/v1/lessons/${l3.id}/reschedules`,
    {
      availability_id: otherAvail.id,
      starts_at: '2026-10-27T11:00:00Z',
      version: l3.version,
      reason: 'Admin override reschedule',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(r3Admin.status, 201);
  assert.equal(objectBody(r3Admin.body).reschedule_count, 3);
});

test('reschedule enforces 12h boundary for students (exempts teacher), diagnostic mentor rule, and concurrency', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const diagMentor = await ctx.actor('teacher');
  const diagOther = await ctx.actor('teacher');
  const diagStudent = await ctx.actor('student');
  const diagEnrollmentId = await setupEnrollment('diagnostic_required', 2, diagStudent, diagMentor);
  const mentorAvail = await availability.create(diagMentor, {
    teacher_id: diagMentor.id,
    starts_at: '2026-10-24T10:00:00Z',
    ends_at: '2026-10-27T18:00:00Z',
  });
  const otherAvail = await availability.create(diagOther, {
    teacher_id: diagOther.id,
    starts_at: '2026-10-24T10:00:00Z',
    ends_at: '2026-10-27T18:00:00Z',
  });

  const studentClient = await ctx.client(diagStudent);
  const diagBook = await studentClient.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: diagEnrollmentId,
      availability_id: mentorAvail.id,
      starts_at: '2026-10-25T00:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(diagBook.status, 201);
  const diag = objectBody(diagBook.body);
  assert.equal(diag.lesson_kind, 'diagnostic');

  // Rescheduling diagnostic to non-mentor fails with 409 DIAGNOSTIC_REQUIRES_MENTOR
  const diagWrongTeacher = await studentClient.request(
    'POST',
    `/api/v1/lessons/${diag.id}/reschedules`,
    {
      availability_id: otherAvail.id,
      starts_at: '2026-10-26T08:00:00Z',
      version: diag.version,
      reason: 'Try other teacher',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(diagWrongTeacher.status, 409);
  assert.equal(objectBody(diagWrongTeacher.body).code, 'DIAGNOSTIC_REQUIRES_MENTOR');

  // Move clock to 11h59m before diagnostic start -> student gets 409 RESCHEDULE_WINDOW_CLOSED
  ctx.clock.instant = new Date('2026-10-24T12:01:00Z');
  const studentAt12 = await ctx.client(diagStudent);
  const lateResched = await studentAt12.request(
    'POST',
    `/api/v1/lessons/${diag.id}/reschedules`,
    {
      availability_id: mentorAvail.id,
      starts_at: '2026-10-26T08:00:00Z',
      version: diag.version,
      reason: 'Too late for student',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(lateResched.status, 409);
  assert.equal(objectBody(lateResched.body).code, 'RESCHEDULE_WINDOW_CLOSED');

  // Assigned teacher CAN reschedule inside 12h while preserving lesson_kind = 'diagnostic'
  const teacherClient = await ctx.client(diagMentor);
  const teacherResched = await teacherClient.request(
    'POST',
    `/api/v1/lessons/${diag.id}/reschedules`,
    {
      availability_id: mentorAvail.id,
      starts_at: '2026-10-26T08:00:00Z',
      version: diag.version,
      reason: 'Teacher adjusts diagnostic slot',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(teacherResched.status, 201);
  const movedDiag = objectBody(teacherResched.body);
  assert.equal(movedDiag.lesson_kind, 'diagnostic');
  assert.equal(movedDiag.rescheduled_from_id, diag.id);

  // Concurrent reschedules of movedDiag serialize and only one wins
  ctx.clock.instant = new Date('2026-10-24T12:02:00Z');
  const race = await Promise.allSettled([
    reschedules.reschedule(
      diagStudent,
      String(movedDiag.id),
      {
        availability_id: mentorAvail.id,
        starts_at: '2026-10-27T09:00:00Z',
        version: Number(movedDiag.version),
        reason: 'Race 1',
      },
      randomUUID(),
    ),
    reschedules.reschedule(
      diagStudent,
      String(movedDiag.id),
      {
        availability_id: mentorAvail.id,
        starts_at: '2026-10-27T11:00:00Z',
        version: Number(movedDiag.version),
        reason: 'Race 2',
      },
      randomUUID(),
    ),
  ]);
  assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
  const rejected = race.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  assert.equal(rejected.length, 1);
  assert.ok(rejected[0]?.reason instanceof AppError);
  assert.equal(rejected[0]?.reason.code, 'VERSION_CONFLICT');
});

test('weekly series enforces onboarding gate, previews conflicts, and atomically rolls back on failure', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const seriesMentor = await ctx.actor('teacher');
  const seriesTeacher = await ctx.actor('teacher');
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = $1',
    [seriesTeacher.id],
  );
  const seriesStudent = await ctx.actor('student');
  const gatedStudent = await ctx.actor('student');
  const gatedId = await setupEnrollment('diagnostic_required', 4, gatedStudent, seriesMentor);
  const otherStudent = await ctx.actor('student');
  const otherEnrollmentId = await setupEnrollment('flexible', 1, otherStudent, seriesMentor);
  const flexId = await setupEnrollment('flexible', 4, seriesStudent, seriesMentor);

  // Create 4 weekly availabilities for seriesTeacher at 12:00Z (+0d, +7d, +14d, +21d)
  const wStarts = [
    '2026-10-25T12:00:00Z',
    '2026-11-01T12:00:00Z',
    '2026-11-08T12:00:00Z',
    '2026-11-15T12:00:00Z',
  ] as const;
  const availIds: string[] = [];
  for (const s of wStarts) {
    const row = await availability.create(seriesTeacher, {
      teacher_id: seriesTeacher.id,
      starts_at: s,
      ends_at: new Date(Date.parse(s) + 3 * 3600000).toISOString(),
    });
    availIds.push(row.id);
  }

  // Diagnostic-required enrollment blocked in preview & POST /lesson-series
  const gatedClient = await ctx.client(gatedStudent);
  const gatedPreview = await gatedClient.request('POST', '/api/v1/lesson-series/preview', {
    enrollment_id: gatedId,
    teacher_id: seriesTeacher.id,
    anchor_starts_at: wStarts[0],
    weeks: 4,
  });
  assert.equal(gatedPreview.status, 200);
  assert.equal(objectBody(gatedPreview.body).onboarding_blocked, true);

  const gatedSeries = await gatedClient.request(
    'POST',
    '/api/v1/lesson-series',
    {
      enrollment_id: gatedId,
      teacher_id: seriesTeacher.id,
      anchor_starts_at: wStarts[0],
      weeks_requested: 2,
      items: [
        { week_index: 1, availability_id: availIds[0], starts_at: wStarts[0] },
        { week_index: 2, availability_id: availIds[1], starts_at: wStarts[1] },
      ],
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(gatedSeries.status, 409);
  assert.equal(objectBody(gatedSeries.body).code, 'ONBOARDING_INCOMPLETE');

  // Book week 3 slot with otherStudent so week 3 conflicts
  const week3AvailId = availIds[2];
  assert.ok(week3AvailId);
  await booking.book(
    otherStudent,
    { enrollment_id: otherEnrollmentId, availability_id: week3AvailId, starts_at: wStarts[2] },
    randomUUID(),
  );

  // Preview 4 weeks on flexible enrollment -> weeks 1,2,4 available, week 3 conflict
  const studentClient = await ctx.client(seriesStudent);
  const previewRes = await studentClient.request('POST', '/api/v1/lesson-series/preview', {
    enrollment_id: flexId,
    teacher_id: seriesTeacher.id,
    anchor_starts_at: wStarts[0],
    weeks: 4,
  });
  assert.equal(previewRes.status, 200);
  const preview = objectBody(previewRes.body);
  assert.equal(preview.onboarding_blocked, false);
  assert.equal(preview.credits_available, 4);
  assert.equal(preview.max_bookable_items, 4);
  const bookingOptions = await studentClient.request(
    'GET',
    `/api/v1/enrollments/${flexId}/booking-options?teacher_id=${seriesTeacher.id}`,
  );
  assert.equal(bookingOptions.status, 200);
  const options = objectBody(bookingOptions.body);
  assert.equal(options.single_block, null);
  assert.equal(options.series_block, null);
  assert.deepEqual(options.week_options, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  const otherClient = await ctx.client(otherStudent);
  assert.equal(
    (
      await otherClient.request(
        'GET',
        `/api/v1/enrollments/${flexId}/booking-options?teacher_id=${seriesTeacher.id}`,
      )
    ).status,
    404,
  );
  const previewSlots = preview.slots as { week_index: number; status: string }[];
  assert.deepEqual(
    previewSlots.map((s) => s.status),
    ['available', 'available', 'conflict', 'available'],
  );

  // Attempting to book all 4 weeks including conflicting week 3 -> 409 SLOT_CONFLICT and FULL ROLLBACK
  const conflictSeries = await studentClient.request(
    'POST',
    '/api/v1/lesson-series',
    {
      enrollment_id: flexId,
      teacher_id: seriesTeacher.id,
      anchor_starts_at: wStarts[0],
      weeks_requested: 4,
      items: wStarts.map((starts_at, idx) => ({
        week_index: idx + 1,
        availability_id: availIds[idx],
        starts_at,
      })),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(conflictSeries.status, 409);
  assert.equal(objectBody(conflictSeries.body).code, 'SLOT_CONFLICT');

  const countAfterFail = await ctx.fixtures.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM lessons WHERE enrollment_id=$1',
    [flexId],
  );
  assert.equal(countAfterFail.rows[0]?.n, 0);

  // Selecting only available weeks [1, 2, 4] succeeds atomically
  const seriesKey = randomUUID();
  const seriesBody = {
    enrollment_id: flexId,
    teacher_id: seriesTeacher.id,
    anchor_starts_at: wStarts[0],
    weeks_requested: 4,
    items: [0, 1, 3].map((idx) => ({
      week_index: idx + 1,
      availability_id: availIds[idx],
      starts_at: wStarts[idx],
    })),
  };
  const okRes = await studentClient.request('POST', '/api/v1/lesson-series', seriesBody, {
    'Idempotency-Key': seriesKey,
  });
  assert.equal(okRes.status, 201);
  const created = objectBody(okRes.body);
  const lessons = created.lessons as { id: string; series_id: string; starts_at: string }[];
  assert.equal(lessons.length, 3);
  assert.ok(lessons.every((item) => item.series_id === created.id));
  assert.deepEqual(created.credits, { available: 1, reserved: 3, consumed: 0 });

  // Replay succeeds idempotently without consuming the last credit
  const replayRes = await studentClient.request('POST', '/api/v1/lesson-series', seriesBody, {
    'Idempotency-Key': seriesKey,
  });
  assert.equal(replayRes.status, 201);
  assert.equal(objectBody(replayRes.body).id, created.id);

  // Insufficient credits check with 1 credit remaining trying 2 more slots -> 409 INSUFFICIENT_CREDITS
  const extraW1 = await availability.create(seriesMentor, {
    teacher_id: seriesMentor.id,
    starts_at: '2026-10-26T15:00:00Z',
    ends_at: '2026-10-26T17:00:00Z',
  });
  const extraW2 = await availability.create(seriesMentor, {
    teacher_id: seriesMentor.id,
    starts_at: '2026-11-02T15:00:00Z',
    ends_at: '2026-11-02T17:00:00Z',
  });
  const lowCredits = await studentClient.request(
    'POST',
    '/api/v1/lesson-series',
    {
      enrollment_id: flexId,
      teacher_id: seriesMentor.id,
      anchor_starts_at: '2026-10-26T15:00:00Z',
      weeks_requested: 2,
      items: [
        { week_index: 1, availability_id: extraW1.id, starts_at: '2026-10-26T15:00:00Z' },
        { week_index: 2, availability_id: extraW2.id, starts_at: '2026-11-02T15:00:00Z' },
      ],
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(lowCredits.status, 409);
  assert.equal(objectBody(lowCredits.body).code, 'INSUFFICIENT_CREDITS');
});

test('concurrent reschedule vs weekly series across overlapping slots and reversed availability order serializes without deadlock and denies revoked-role replay', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const raceTeacher = await ctx.actor('teacher');
  const studentA = await ctx.actor('student');
  const studentB = await ctx.actor('student');
  const enrollmentA = await setupEnrollment('flexible', 3, studentA, raceTeacher);
  const enrollmentB = await setupEnrollment('flexible', 3, studentB, raceTeacher);

  const availW1 = await availability.create(raceTeacher, {
    teacher_id: raceTeacher.id,
    starts_at: '2026-10-25T14:00:00Z',
    ends_at: '2026-10-25T18:00:00Z',
  });
  const availW2 = await availability.create(raceTeacher, {
    teacher_id: raceTeacher.id,
    starts_at: '2026-11-01T14:00:00Z',
    ends_at: '2026-11-01T18:00:00Z',
  });

  // Student A books a lesson on week 2 (15:00Z), then races rescheduling it into week 1 (14:00Z)
  // while Student B concurrently books a 2-week series at 14:00Z on week 1 + week 2.
  const initialLesson = await booking.book(
    studentA,
    {
      enrollment_id: enrollmentA,
      availability_id: availW2.id,
      starts_at: '2026-11-01T15:00:00Z',
    },
    randomUUID(),
  );
  const initialLessonId = String(objectBody(initialLesson.body).id);

  const outcomes = await Promise.allSettled([
    reschedules.reschedule(
      studentA,
      initialLessonId,
      {
        availability_id: availW1.id,
        starts_at: '2026-10-25T14:00:00Z',
        version: 1,
        reason: 'Move to week 1 slot',
      },
      randomUUID(),
    ),
    series.book(
      studentB,
      {
        enrollment_id: enrollmentB,
        teacher_id: raceTeacher.id,
        anchor_starts_at: '2026-10-25T14:00:00Z',
        weeks_requested: 2,
        items: [
          { week_index: 1, availability_id: availW1.id, starts_at: '2026-10-25T14:00:00Z' },
          { week_index: 2, availability_id: availW2.id, starts_at: '2026-11-01T14:00:00Z' },
        ],
      },
      randomUUID(),
    ),
  ]);

  assert.equal(outcomes.filter((r) => r.status === 'fulfilled').length, 1);
  const failed = outcomes.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  assert.equal(failed.length, 1);

  // Verify a teacher who also has student role and reschedules a lesson cannot replay after teacher role is revoked
  const tempTeacher = await ctx.actor('teacher');
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = $1',
    [tempTeacher.id],
  );
  await ctx.fixtures.query("INSERT INTO user_roles(user_id,role) VALUES($1,'student')", [
    tempTeacher.id,
  ]);
  await ctx.fixtures.query('INSERT INTO student_profiles(user_id) VALUES($1)', [tempTeacher.id]);
  const tempAvail = await availability.create(tempTeacher, {
    teacher_id: tempTeacher.id,
    starts_at: '2026-10-28T08:00:00Z',
    ends_at: '2026-10-28T14:00:00Z',
  });
  const bookedWithTemp = await booking.book(
    studentA,
    {
      enrollment_id: enrollmentA,
      availability_id: tempAvail.id,
      starts_at: '2026-10-28T08:00:00Z',
    },
    randomUUID(),
  );
  const tempLessonId = String(objectBody(bookedWithTemp.body).id);
  const tempClient = await ctx.client(tempTeacher);
  const replayKey = randomUUID();
  const reschedPayload = {
    availability_id: tempAvail.id,
    starts_at: '2026-10-28T10:00:00Z',
    version: 1,
    reason: 'Teacher reschedule before role revocation',
  };
  const okResched = await tempClient.request(
    'POST',
    `/api/v1/lessons/${tempLessonId}/reschedules`,
    reschedPayload,
    { 'Idempotency-Key': replayKey },
  );
  assert.equal(okResched.status, 201);

  await ctx.fixtures.query("DELETE FROM user_roles WHERE user_id=$1 AND role='teacher'", [
    tempTeacher.id,
  ]);
  const deniedReplay = await tempClient.request(
    'POST',
    `/api/v1/lessons/${tempLessonId}/reschedules`,
    reschedPayload,
    { 'Idempotency-Key': replayKey },
  );
  assert.equal(deniedReplay.status, 404);
  assert.equal(objectBody(deniedReplay.body).code, 'NOT_FOUND');
});

test('rescheduled lessons are excluded from cancelled totals and surface lesson.rescheduled in learning history', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const learner = await ctx.actor('student');
  const teacher = await ctx.actor('teacher');
  const enrollmentId = await setupEnrollment('flexible', 2, learner, teacher);

  const slot1 = await availability.create(teacher, {
    teacher_id: teacher.id,
    starts_at: '2026-10-26T08:00:00Z',
    ends_at: '2026-10-26T10:00:00Z',
  });
  const slot2 = await availability.create(teacher, {
    teacher_id: teacher.id,
    starts_at: '2026-10-27T08:00:00Z',
    ends_at: '2026-10-27T10:00:00Z',
  });

  const booked = await booking.book(
    learner,
    { enrollment_id: enrollmentId, availability_id: slot1.id, starts_at: '2026-10-26T08:00:00Z' },
    randomUUID(),
  );
  const oldLessonId = String(objectBody(booked.body).id);

  const studentClient = await ctx.client(learner);
  const resched = await studentClient.request(
    'POST',
    `/api/v1/lessons/${oldLessonId}/reschedules`,
    {
      availability_id: slot2.id,
      starts_at: '2026-10-27T08:00:00Z',
      version: 1,
      reason: 'Student moved slot',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(resched.status, 201);
  const newLessonId = String(objectBody(resched.body).id);

  const progressRes = await studentClient.request(
    'GET',
    `/api/v1/enrollments/${enrollmentId}/progress`,
  );
  assert.equal(progressRes.status, 200);
  const lessons = objectBody(progressRes.body).lessons as {
    completed: number;
    no_show: number;
    cancelled: number;
    rescheduled?: number;
    scheduled: number;
  };
  assert.equal(lessons.cancelled, 0);
  assert.equal(lessons.rescheduled, 1);
  assert.equal(lessons.scheduled, 1);

  const adminClient = await ctx.client(admin);
  const historyRes = await adminClient.request(
    'GET',
    `/api/v1/enrollments/${enrollmentId}/learning-history?from=${new Date(Date.now() - 86400000).toISOString()}&to=${new Date(Date.now() + 86400000).toISOString()}`,
  );
  assert.equal(historyRes.status, 200);
  const historyItems = objectBody(historyRes.body).items as Array<{
    action: string;
    entity_id: string;
  }>;
  assert.ok(
    historyItems.some(
      (item) => item.action === 'lesson.rescheduled' && item.entity_id === newLessonId,
    ),
  );
  assert.equal(
    historyItems.some(
      (item) => item.action === 'lesson.cancelled' && item.entity_id === oldLessonId,
    ),
    false,
  );
});
