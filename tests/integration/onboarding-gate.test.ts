import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { testApp, objectBody, valueId } from '../helpers/test-app';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';
import { BookingService } from '../../apps/api/src/modules/scheduling/booking.service';
import { AssessmentsService } from '../../apps/api/src/modules/learning/application/assessments.service';
import { PlansService } from '../../apps/api/src/modules/learning/application/plans.service';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { SKILLS } from '../../apps/api/src/modules/learning/domain/learning-policy';

let ctx: Awaited<ReturnType<typeof testApp>>;
let admin: Actor, mentor: Actor, otherTeacher: Actor, student: Actor;
let availability: AvailabilityService,
  billing: BillingService,
  booking: BookingService,
  assessments: AssessmentsService,
  plans: PlansService;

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
  billing = ctx.app.get(BillingService);
  booking = ctx.app.get(BookingService);
  assessments = ctx.app.get(AssessmentsService);
  plans = ctx.app.get(PlansService);
});

after(async () => {
  if (ctx) await ctx.close();
});

async function setupEnrollment(
  coursePolicy: 'flexible' | 'diagnostic_required',
  overridePolicy?: 'flexible' | 'diagnostic_required',
  units = 6,
) {
  const adminClient = await ctx.client(admin);
  const courseRes = await adminClient.request('POST', '/api/v1/courses', {
    code: 'OG-' + randomUUID().slice(0, 8),
    title: 'Onboarding gate course',
    package_units: units,
    price_vnd: 1200000,
    onboarding_policy: coursePolicy,
  });
  assert.equal(courseRes.status, 201);
  const course = objectBody(courseRes.body);
  assert.equal(course.onboarding_policy, coursePolicy);

  const enrollRes = await adminClient.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: student.id,
      mentor_id: mentor.id,
      course_id: course.id,
      ...(overridePolicy ? { onboarding_policy: overridePolicy } : {}),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollRes.status, 201);
  const enrollment = objectBody(enrollRes.body);

  const payRes = await billing.create(
    admin,
    {
      enrollment_id: String(enrollment.id),
      amount_vnd: 1200000,
      credit_units: units,
      method: 'cash',
      reference: randomUUID(),
    },
    randomUUID(),
  );
  await billing.action(
    admin,
    valueId(payRes.body),
    { version: 1, reason: 'Confirmed for onboarding gate test' },
    'confirm',
    randomUUID(),
  );

  return { course, enrollment };
}

test('course and enrollment onboarding policies snapshot and patch with optimistic version', async () => {
  const adminClient = await ctx.client(admin);
  const { course, enrollment } = await setupEnrollment('diagnostic_required');
  assert.equal(enrollment.onboarding_policy_snapshot, 'diagnostic_required');
  assert.equal(enrollment.onboarding_status, 'awaiting_diagnostic');

  const patchedCourse = await adminClient.request('PATCH', `/api/v1/courses/${course.id}`, {
    onboarding_policy: 'flexible',
    version: 1,
    reason: 'Allow direct booking for future cohorts',
  });
  assert.equal(patchedCourse.status, 200);
  assert.equal(objectBody(patchedCourse.body).onboarding_policy, 'flexible');

  const staleCourse = await adminClient.request('PATCH', `/api/v1/courses/${course.id}`, {
    onboarding_policy: 'diagnostic_required',
    version: 1,
    reason: 'Stale write',
  });
  assert.equal(staleCourse.status, 409);

  // Existing enrollment preserves its snapshot despite course policy change.
  const listRes = await adminClient.request('GET', `/api/v1/enrollments?student_id=${student.id}`);
  assert.equal(listRes.status, 200);
  const listed = (objectBody(listRes.body).items as Record<string, unknown>[]).find(
    (item) => item.id === enrollment.id,
  );
  assert.equal(listed?.onboarding_policy_snapshot, 'diagnostic_required');
  assert.equal(listed?.onboarding_status, 'awaiting_diagnostic');

  // Override via PATCH /enrollments/:id -> flexible -> not_applicable, then back to diagnostic_required
  const toFlexible = await adminClient.request('PATCH', `/api/v1/enrollments/${enrollment.id}`, {
    onboarding_policy: 'flexible',
    version: 1,
    reason: 'Learner already assessed offline',
  });
  assert.equal(toFlexible.status, 200);
  assert.equal(objectBody(toFlexible.body).onboarding_policy_snapshot, 'flexible');
  assert.equal(objectBody(toFlexible.body).onboarding_status, 'not_applicable');

  const backToDiag = await adminClient.request('PATCH', `/api/v1/enrollments/${enrollment.id}`, {
    onboarding_policy: 'diagnostic_required',
    version: 2,
    reason: 'Require diagnostic before plan',
  });
  assert.equal(backToDiag.status, 200);
  assert.equal(objectBody(backToDiag.body).onboarding_status, 'awaiting_diagnostic');
});

test('diagnostic_required gate enforces mentor, single active diagnostic, rebooking on cancel/no_show, and unlocks after published assessment + plan', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const { enrollment } = await setupEnrollment('diagnostic_required');
  const enrollmentId = String(enrollment.id);
  const studentClient = await ctx.client(student);

  const mentorAvail = await availability.create(mentor, {
    teacher_id: mentor.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-28T20:00:00Z',
  });
  const otherAvail = await availability.create(otherTeacher, {
    teacher_id: otherTeacher.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-28T20:00:00Z',
  });

  // 1. Booking with non-mentor while awaiting_diagnostic -> 409 DIAGNOSTIC_REQUIRES_MENTOR
  const wrongTeacher = await studentClient.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: otherAvail.id,
      starts_at: '2026-10-25T09:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(wrongTeacher.status, 409);
  assert.equal(objectBody(wrongTeacher.body).code, 'DIAGNOSTIC_REQUIRES_MENTOR');

  // 2. Booking with mentor succeeds -> lesson_kind = 'diagnostic', status becomes awaiting_plan
  const diag1Res = await studentClient.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: mentorAvail.id,
      starts_at: '2026-10-25T10:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(diag1Res.status, 201);
  const diag1 = objectBody(diag1Res.body);
  assert.equal(diag1.lesson_kind, 'diagnostic');

  // 3. Second booking (mentor or other) while scheduled diagnostic exists -> 409 ONBOARDING_INCOMPLETE
  for (const [availId, at] of [
    [mentorAvail.id, '2026-10-25T12:00:00Z'],
    [otherAvail.id, '2026-10-25T13:00:00Z'],
  ] as const) {
    const blocked = await studentClient.request(
      'POST',
      '/api/v1/lessons',
      {
        enrollment_id: enrollmentId,
        availability_id: availId,
        starts_at: at,
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(blocked.status, 409);
    assert.equal(objectBody(blocked.body).code, 'ONBOARDING_INCOMPLETE');
  }

  // 4. Cancel diagnostic -> onboarding_status returns to awaiting_diagnostic -> rebook allowed with mentor
  const cancelRes = await studentClient.request(
    'POST',
    `/api/v1/lessons/${diag1.id}/cancellations`,
    { version: 1, reason: 'Need another time', accept_late_charge: false },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cancelRes.status, 200);

  const diag2Res = await studentClient.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: mentorAvail.id,
      starts_at: '2026-10-26T09:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(diag2Res.status, 201);
  const diag2 = objectBody(diag2Res.body);
  assert.equal(diag2.lesson_kind, 'diagnostic');

  // 5. Mark diag2 no_show -> allows rebooking diag3 with mentor
  ctx.clock.instant = new Date('2026-10-26T10:05:00Z');
  const mentorAtDay2 = await ctx.client(mentor);
  const studentAtDay2 = await ctx.client(student);
  const noShowRes = await mentorAtDay2.request(
    'POST',
    `/api/v1/lessons/${diag2.id}/completions`,
    { version: 1, attendance: 'no_show', summary: 'Student did not join diagnostic' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(noShowRes.status, 200);

  const diag3Res = await studentAtDay2.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: mentorAvail.id,
      starts_at: '2026-10-27T09:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(diag3Res.status, 201);
  const diag3 = objectBody(diag3Res.body);
  assert.equal(diag3.lesson_kind, 'diagnostic');

  // 6. Complete diag3 as attended -> still awaiting_plan until BOTH assessment AND plan are published
  ctx.clock.instant = new Date('2026-10-27T10:05:00Z');
  const mentorAtDay3 = await ctx.client(mentor);
  const studentAtDay3 = await ctx.client(student);
  const attendedRes = await mentorAtDay3.request(
    'POST',
    `/api/v1/lessons/${diag3.id}/completions`,
    { version: 1, attendance: 'attended', summary: 'Assessed baseline level' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(attendedRes.status, 200);

  const blockedAfterDiagnostic = await studentAtDay3.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: mentorAvail.id,
      starts_at: '2026-10-28T09:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(blockedAfterDiagnostic.status, 409);
  assert.equal(objectBody(blockedAfterDiagnostic.body).code, 'ONBOARDING_INCOMPLETE');

  // Draft assessment + draft plan are NOT enough
  const draftAssessment = await assessments.create(mentor, {
    enrollment_id: enrollmentId,
    lesson_id: String(diag3.id),
    rubric_version: 'internal-v1',
    comment: 'Initial baseline',
    scores: SKILLS.map((skill) => ({ skill, score: 50, rationale: 'Diagnostic observation' })),
  });
  const draftPlan = await plans.create(mentor, enrollmentId, {
    base_plan_id: null,
    base_version: 0,
    goal: 'Speak clearly in meetings',
    items: [
      {
        skill: 'speaking',
        objective: 'Practice openings',
        target_score: 70,
        target_date: null,
      },
    ],
  });
  const stillDraftBlocked = await studentAtDay3.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: mentorAvail.id,
      starts_at: '2026-10-28T09:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(stillDraftBlocked.status, 409);
  assert.equal(objectBody(stillDraftBlocked.body).code, 'ONBOARDING_INCOMPLETE');

  // Publish assessment ONLY -> still awaiting_plan
  await assessments.publish(mentor, draftAssessment.id, { version: 1 }, randomUUID());
  const onlyAssessmentBlocked = await studentAtDay3.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: mentorAvail.id,
      starts_at: '2026-10-28T09:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(onlyAssessmentBlocked.status, 409);
  assert.equal(objectBody(onlyAssessmentBlocked.body).code, 'ONBOARDING_INCOMPLETE');

  // Publish plan -> now onboarding_status = 'ready' -> regular booking with otherTeacher succeeds!
  await plans.publish(mentor, draftPlan.id, { version: 1 }, randomUUID());
  const enrollmentsList = await studentAtDay3.request(
    'GET',
    `/api/v1/enrollments?student_id=${student.id}`,
  );
  const readyEnrollment = (
    objectBody(enrollmentsList.body).items as Record<string, unknown>[]
  ).find((item) => item.id === enrollmentId);
  assert.equal(readyEnrollment?.onboarding_status, 'ready');

  const regularRes = await studentAtDay3.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: otherAvail.id,
      starts_at: '2026-10-28T10:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(regularRes.status, 201);
  assert.equal(objectBody(regularRes.body).lesson_kind, 'regular');

  // Adding a draft correction assessment must NOT revert onboarding_status from ready
  await assessments.correct(mentor, draftAssessment.id, {
    reason: 'Adjust score rationale',
    comment: 'Draft correction after publish',
    scores: SKILLS.map((skill) => ({ skill, score: 52, rationale: 'Updated observation' })),
  });
  const afterDraftCorrection = await studentAtDay3.request(
    'GET',
    `/api/v1/enrollments?student_id=${student.id}`,
  );
  const stillReady = (
    objectBody(afterDraftCorrection.body).items as Record<string, unknown>[]
  ).find((item) => item.id === enrollmentId);
  assert.equal(stillReady?.onboarding_status, 'ready');
});

test('concurrent diagnostic booking requests under enrollments FOR UPDATE allow at most one diagnostic lesson', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const { enrollment } = await setupEnrollment('diagnostic_required');
  const enrollmentId = String(enrollment.id);
  const avail = await availability.create(mentor, {
    teacher_id: mentor.id,
    starts_at: '2026-10-29T08:00:00Z',
    ends_at: '2026-10-29T14:00:00Z',
  });

  const results = await Promise.allSettled([
    booking.book(
      student,
      { enrollment_id: enrollmentId, availability_id: avail.id, starts_at: '2026-10-29T08:00:00Z' },
      randomUUID(),
    ),
    booking.book(
      student,
      { enrollment_id: enrollmentId, availability_id: avail.id, starts_at: '2026-10-29T10:00:00Z' },
      randomUUID(),
    ),
  ]);

  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.ok(rejected[0]?.reason instanceof AppError);
  assert.equal(rejected[0]?.reason.code, 'ONBOARDING_INCOMPLETE');
});
