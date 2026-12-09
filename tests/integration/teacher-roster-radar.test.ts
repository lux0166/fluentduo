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

const FORBIDDEN_BILLING_KEYS = [
  'agreed_price_vnd',
  'paid_amount_vnd',
  'payment_status',
  'refund_held',
  'refunded',
] as const;

const rosterItemSchema = z
  .object({
    enrollment_id: z.uuid(),
    student_id: z.uuid(),
    student_name: z.string(),
    mentor_id: z.uuid(),
    course_id: z.uuid(),
    course_title: z.string(),
    package_units: z.number().int().positive(),
    onboarding_policy: z.enum(['flexible', 'diagnostic_required']),
    onboarding_status: z.enum(['not_applicable', 'awaiting_diagnostic', 'awaiting_plan', 'ready']),
    status: z.enum(['active', 'paused', 'closed']),
    version: z.number().int().positive(),
    available_lesson_units: z.number().int(),
    booked_lesson_units: z.number().int().nonnegative(),
    completed_lessons_count: z.number().int().nonnegative(),
    last_completed_lesson_at: z.iso.datetime({ offset: true }).nullable(),
    next_scheduled_lesson_at: z.iso.datetime({ offset: true }).nullable(),
    days_since_last_lesson: z.number().int().nonnegative().nullable(),
    overdue_assignments_count: z.number().int().nonnegative(),
    pending_grading_count: z.number().int().nonnegative(),
    reassessment_due: z.boolean(),
    cefr_level: z.string().nullable(),
    placement_score: z.number().nullable(),
    streak_days: z.number().int().nonnegative(),
    total_study_hours: z.number().nonnegative(),
    last_activity_at: z.iso.datetime({ offset: true }).nullable(),
    risk_flags: z.array(
      z.enum(['low_credits', 'unbooked_over_7d', 'overdue_assignments', 'reassessment_due']),
    ),
    created_at: z.iso.datetime({ offset: true }),
  })
  .strict();

const rosterOutputSchema = z
  .object({
    as_of: z.iso.datetime({ offset: true }),
    counts: z
      .object({
        total: z.number().int().nonnegative(),
        active: z.number().int().nonnegative(),
        at_risk: z.number().int().nonnegative(),
        low_credits: z.number().int().nonnegative(),
        unbooked_over_7d: z.number().int().nonnegative(),
        overdue_assignments: z.number().int().nonnegative(),
        due_reassessments: z.number().int().nonnegative(),
        awaiting_onboarding: z.number().int().nonnegative(),
        closed: z.number().int().nonnegative(),
      })
      .strict(),
    items: z.array(rosterItemSchema),
  })
  .strict();

const scoreValues = (score: number) =>
  ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
    skill,
    score,
    rationale: 'Observed evidence.',
  }));

test('GET /api/v1/teacher/roster enforces teacher auth, excludes self-enrollments, computes zero-N+1 risk radar signals without billing/refund_held leakage, and respects paused/closed status', async () => {
  ctx.clock.instant = new Date('2026-10-01T00:00:00Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const otherTeacher = await ctx.actor('teacher');

  const sLow = await ctx.actor('student');
  const sBooked = await ctx.actor('student');
  const sRefund = await ctx.actor('student');
  const sAssign = await ctx.actor('student');
  const sReassessDate = await ctx.actor('student');
  const sReassessLessons = await ctx.actor('student');
  const sPaused = await ctx.actor('student');
  const sClosed = await ctx.actor('student');
  const sUnrelated = await ctx.actor('student');

  // Give students distinctive Vietnamese-sortable display names
  for (const [user, name] of [
    [sLow, 'An Low Credits'],
    [sBooked, 'Binh Booked'],
    [sRefund, 'Chi Refund Hold'],
    [sAssign, 'Dung Assignments'],
    [sReassessDate, 'Em Reassess Date'],
    [sReassessLessons, 'Giang Reassess Lessons'],
    [sPaused, 'Hoa Paused'],
    [sClosed, 'Khanh Closed'],
    [sUnrelated, 'Lam Unrelated'],
  ] as const) {
    await ctx.fixtures.query('UPDATE users SET display_name=$2 WHERE id=$1', [user.id, name]);
  }

  // Dual role on `teacher` as a student enrolled under `otherTeacher`
  await ctx.fixtures.query(
    "INSERT INTO user_roles(user_id, role) VALUES($1, 'student') ON CONFLICT DO NOTHING",
    [teacher.id],
  );
  await ctx.fixtures.query(
    'INSERT INTO student_profiles(user_id) VALUES($1) ON CONFLICT DO NOTHING',
    [teacher.id],
  );

  let a = await ctx.client(admin);
  let t = await ctx.client(teacher);
  let cLow = await ctx.client(sLow);
  const cBooked = await ctx.client(sBooked);
  const cRefund = await ctx.client(sRefund);
  let cAssign = await ctx.client(sAssign);
  const cReassessDate = await ctx.client(sReassessDate);
  const cReassessLessons = await ctx.client(sReassessLessons);

  // Student auth guard -> 403
  assert.equal((await cLow.request('GET', '/api/v1/teacher/roster')).status, 403);

  const flexCourseRes = await a.request('POST', '/api/v1/courses', {
    code: randomUUID(),
    title: 'Flexible Course',
    package_units: 5,
    price_vnd: 500_000,
    onboarding_policy: 'flexible',
  });
  assert.equal(flexCourseRes.status, 201, JSON.stringify(flexCourseRes.body));
  const flexCourseId = valueId(flexCourseRes.body);

  const diagCourseRes = await a.request('POST', '/api/v1/courses', {
    code: randomUUID(),
    title: 'Diagnostic Course',
    package_units: 5,
    price_vnd: 500_000,
    onboarding_policy: 'diagnostic_required',
  });
  assert.equal(diagCourseRes.status, 201, JSON.stringify(diagCourseRes.body));
  const diagCourseId = valueId(diagCourseRes.body);

  async function enrollAndPay(
    studentId: string,
    mentorId: string,
    courseId: string,
    units: number,
  ) {
    const enr = await a.request(
      'POST',
      '/api/v1/enrollments',
      { student_id: studentId, mentor_id: mentorId, course_id: courseId },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(enr.status, 201, JSON.stringify(enr.body));
    const enrollmentId = valueId(enr.body);
    if (units > 0) {
      const pay = await a.request(
        'POST',
        '/api/v1/payment-records',
        {
          enrollment_id: enrollmentId,
          amount_vnd: units * 100_000,
          credit_units: units,
          method: 'bank_transfer',
          reference: randomUUID(),
        },
        { 'Idempotency-Key': randomUUID() },
      );
      assert.equal(pay.status, 201, JSON.stringify(pay.body));
      const conf = await a.request(
        'POST',
        `/api/v1/payment-records/${valueId(pay.body)}/confirmations`,
        { version: valueVersion(pay.body), reason: 'Confirmed fixture payment' },
        { 'Idempotency-Key': randomUUID() },
      );
      assert.equal(conf.status, 200, JSON.stringify(conf.body));
    }
    return { enrollmentId, version: valueVersion(enr.body) };
  }

  // Create enrollments on 2026-10-01T00:00:00Z
  const enrLow = await enrollAndPay(sLow.id, teacher.id, diagCourseId, 2); // awaiting_diagnostic + 2 credits
  const enrBooked = await enrollAndPay(sBooked.id, teacher.id, flexCourseId, 3); // 0 avail + 3 booked
  const enrRefund = await enrollAndPay(sRefund.id, teacher.id, flexCourseId, 5); // 5 -> refund hold 3 => 2 avail + 0 booked
  const enrAssign = await enrollAndPay(sAssign.id, teacher.id, flexCourseId, 5);
  const enrReassessDate = await enrollAndPay(sReassessDate.id, teacher.id, diagCourseId, 5);
  const enrReassessLessons = await enrollAndPay(sReassessLessons.id, teacher.id, diagCourseId, 5);
  const enrPaused = await enrollAndPay(sPaused.id, teacher.id, flexCourseId, 1);
  const enrClosed = await enrollAndPay(sClosed.id, teacher.id, flexCourseId, 1);
  const enrUnrelated = await enrollAndPay(sUnrelated.id, otherTeacher.id, flexCourseId, 5);
  const enrSelfStudent = await enrollAndPay(teacher.id, otherTeacher.id, flexCourseId, 5);

  await ctx.fixtures.query('UPDATE enrollments SET created_at=$2 WHERE id = ANY($1)', [
    [
      enrLow.enrollmentId,
      enrBooked.enrollmentId,
      enrRefund.enrollmentId,
      enrAssign.enrollmentId,
      enrReassessDate.enrollmentId,
      enrReassessLessons.enrollmentId,
      enrPaused.enrollmentId,
      enrClosed.enrollmentId,
    ],
    '2026-10-01T00:00:00Z',
  ]);

  // Create pending refund hold of 3 units on enrRefund -> 2 available, 0 booked, 3 refund_held
  const refundRes = await cRefund.request(
    'POST',
    '/api/v1/refund-requests',
    {
      enrollment_id: enrRefund.enrollmentId,
      units: 3,
      reason: 'Partial refund request',
      bank_name: 'MB Bank',
      bank_account_number: '9988776655',
      bank_account_holder: 'ROSTER LEARNER',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(refundRes.status, 201, JSON.stringify(refundRes.body));

  // Teacher availability spanning 2026-10-02 through 2026-10-20
  const availPastRes = await t.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-02T01:00:00Z',
    ends_at: '2026-10-02T06:00:00Z',
  });
  assert.equal(availPastRes.status, 201, JSON.stringify(availPastRes.body));
  const availPastId = valueId(availPastRes.body);

  const availFutureRes = await t.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-20T01:00:00Z',
    ends_at: '2026-10-20T10:00:00Z',
  });
  assert.equal(availFutureRes.status, 201, JSON.stringify(availFutureRes.body));
  const availFutureId = valueId(availFutureRes.body);

  async function publishDiagAndPlan(enrollmentId: string) {
    const diag = await t.request('POST', '/api/v1/assessments', {
      enrollment_id: enrollmentId,
      rubric_version: 'internal-v1',
      scores: scoreValues(50),
      comment: 'Diagnostic baseline.',
    });
    assert.equal(diag.status, 201, JSON.stringify(diag.body));
    const diagId = valueId(diag.body);
    const pubDiag = await t.request(
      'POST',
      `/api/v1/assessments/${diagId}/publications`,
      { version: 1 },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(pubDiag.status, 200, JSON.stringify(pubDiag.body));

    const plan = await t.request('POST', `/api/v1/enrollments/${enrollmentId}/learning-plans`, {
      goal: 'IELTS improvement',
      items: [
        {
          skill: 'speaking',
          objective: 'Fluency practice',
          target_score: 70,
          target_date: '2026-12-01',
        },
      ],
      base_plan_id: null,
      base_version: 0,
    });
    assert.equal(plan.status, 201, JSON.stringify(plan.body));
    const pubPlan = await t.request(
      'POST',
      `/api/v1/learning-plans/${valueId(plan.body)}/publications`,
      { version: 1 },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(pubPlan.status, 200, JSON.stringify(pubPlan.body));
    return diagId;
  }

  // Publish diagnostics & plans on enrReassessDate & enrReassessLessons (keep enrLow awaiting_diagnostic!)
  const diagDateId = await publishDiagAndPlan(enrReassessDate.enrollmentId);
  const diagLessonsId = await publishDiagAndPlan(enrReassessLessons.enrollmentId);

  // Create date checkpoint (due 2026-10-12 VN) on enrReassessDate
  const cpDateRes = await t.request(
    'POST',
    `/api/v1/enrollments/${enrReassessDate.enrollmentId}/reassessment-checkpoints`,
    {
      baseline_assessment_id: diagDateId,
      trigger_kind: 'date',
      due_date: '2026-10-12',
      completed_lessons: null,
      reason: 'Mid-course date check',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cpDateRes.status, 201, JSON.stringify(cpDateRes.body));

  // Create completed_lessons=1 checkpoint on enrReassessLessons, then complete 1 lesson
  const cpLessonsRes = await t.request(
    'POST',
    `/api/v1/enrollments/${enrReassessLessons.enrollmentId}/reassessment-checkpoints`,
    {
      baseline_assessment_id: diagLessonsId,
      trigger_kind: 'completed_lessons',
      due_date: null,
      completed_lessons: 1,
      reason: 'After 1 completed lesson',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cpLessonsRes.status, 201, JSON.stringify(cpLessonsRes.body));

  // Book 3 future lessons for enrBooked (0 available + 3 booked -> NOT low_credits, NOT unbooked_over_7d)
  for (const startsAt of ['2026-10-20T01:00:00Z', '2026-10-20T02:00:00Z', '2026-10-20T03:00:00Z']) {
    const b = await cBooked.request(
      'POST',
      '/api/v1/lessons',
      {
        enrollment_id: enrBooked.enrollmentId,
        availability_id: availFutureId,
        starts_at: startsAt,
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(b.status, 201, JSON.stringify(b.body));
  }

  // Book 1 past lesson for enrReassessLessons (at 2026-10-02T01:00Z) and complete it at 2026-10-02T03:00Z
  const lReassess = await cReassessLessons.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrReassessLessons.enrollmentId,
      availability_id: availPastId,
      starts_at: '2026-10-02T01:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(lReassess.status, 201, JSON.stringify(lReassess.body));

  // Book future lessons on enrReassessDate, enrRefund, enrAssign so only intended students trigger unbooked_over_7d
  for (const [client, enrId, startsAt] of [
    [cRefund, enrRefund.enrollmentId, '2026-10-20T04:00:00Z'],
    [cAssign, enrAssign.enrollmentId, '2026-10-20T05:00:00Z'],
    [cReassessDate, enrReassessDate.enrollmentId, '2026-10-20T06:00:00Z'],
    [cReassessLessons, enrReassessLessons.enrollmentId, '2026-10-20T07:00:00Z'],
  ] as const) {
    const res = await client.request(
      'POST',
      '/api/v1/lessons',
      { enrollment_id: enrId, availability_id: availFutureId, starts_at: startsAt },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(res.status, 201, JSON.stringify(res.body));
  }

  // Advance clock to 2026-10-02T03:00:00Z to complete lReassess
  ctx.clock.instant = new Date('2026-10-02T03:00:00Z');
  a = await ctx.client(admin);
  t = await ctx.client(teacher);
  cAssign = await ctx.client(sAssign);
  const compRes = await t.request(
    'POST',
    `/api/v1/lessons/${valueId(lReassess.body)}/completions`,
    { attendance: 'attended', summary: 'Completed lesson 1.', version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(compRes.status, 200, JSON.stringify(compRes.body));

  // Create assignments on enrAssign:
  // 1) Unsubmitted, due 2026-10-05T12:00:00Z (will be overdue on 2026-10-12)
  const aUnsubmitted = await t.request('POST', '/api/v1/assignments', {
    enrollment_id: enrAssign.enrollmentId,
    title: 'Unsubmitted Overdue',
    instructions: 'Do it.',
    focus_skill: 'writing',
    due_at: '2026-10-05T12:00:00Z',
  });
  assert.equal(aUnsubmitted.status, 201, JSON.stringify(aUnsubmitted.body));

  // 2) Submitted + reviewed + active revision request with revision_due_at = 2026-10-12T00:00:00Z (overdue revision)
  const aRevision = await t.request('POST', '/api/v1/assignments', {
    enrollment_id: enrAssign.enrollmentId,
    title: 'Expired Revision',
    instructions: 'Fix it.',
    focus_skill: 'reading',
    due_at: '2026-10-25T12:00:00Z',
  });
  assert.equal(aRevision.status, 201, JSON.stringify(aRevision.body));
  const subRev = await cAssign.request(
    'PUT',
    `/api/v1/assignments/${valueId(aRevision.body)}/submission`,
    { version: 0, answer_text: 'Draft 1', answer_url: null },
  );
  assert.equal(subRev.status, 201, JSON.stringify(subRev.body));
  const subRevId = valueId(subRev.body);
  const revGrade = await t.request('POST', `/api/v1/submissions/${subRevId}/reviews`, {
    version: 1,
    score: 55,
    feedback: 'Needs revision.',
  });
  assert.equal(revGrade.status, 200, JSON.stringify(revGrade.body));
  const revReq = await t.request(
    'POST',
    `/api/v1/submissions/${subRevId}/revision-requests`,
    { version: 2, instructions: 'Expand paragraph 2.', due_at: '2026-10-12T00:00:00Z' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(revReq.status, 201, JSON.stringify(revReq.body));

  // 3) Submitted & unreviewed -> pending_grading_count = 1
  const aPending = await t.request('POST', '/api/v1/assignments', {
    enrollment_id: enrAssign.enrollmentId,
    title: 'Pending Grading',
    instructions: 'Submit essay.',
    focus_skill: 'writing',
    due_at: '2026-10-25T12:00:00Z',
  });
  assert.equal(aPending.status, 201, JSON.stringify(aPending.body));
  const subPending = await cAssign.request(
    'PUT',
    `/api/v1/assignments/${valueId(aPending.body)}/submission`,
    { version: 0, answer_text: 'Ready to grade', answer_url: null },
  );
  assert.equal(subPending.status, 201, JSON.stringify(subPending.body));

  // 4) Submitted & reviewed (closed cycle) -> excluded from pending_grading_count
  const aClosedGrade = await t.request('POST', '/api/v1/assignments', {
    enrollment_id: enrAssign.enrollmentId,
    title: 'Already Graded',
    instructions: 'Done.',
    focus_skill: 'listening',
    due_at: '2026-10-25T12:00:00Z',
  });
  assert.equal(aClosedGrade.status, 201, JSON.stringify(aClosedGrade.body));
  const subClosed = await cAssign.request(
    'PUT',
    `/api/v1/assignments/${valueId(aClosedGrade.body)}/submission`,
    { version: 0, answer_text: 'Final answer', answer_url: null },
  );
  assert.equal(subClosed.status, 201, JSON.stringify(subClosed.body));
  const graded = await t.request('POST', `/api/v1/submissions/${valueId(subClosed.body)}/reviews`, {
    version: 1,
    score: 85,
    feedback: 'Great work.',
  });
  assert.equal(graded.status, 200, JSON.stringify(graded.body));

  // Overdue assignment on paused enrollment too (to verify paused still returns risk_flags: [])
  const aPaused = await t.request('POST', '/api/v1/assignments', {
    enrollment_id: enrPaused.enrollmentId,
    title: 'Paused Overdue',
    instructions: 'Overdue while paused.',
    focus_skill: 'writing',
    due_at: '2026-10-05T12:00:00Z',
  });
  assert.equal(aPaused.status, 201, JSON.stringify(aPaused.body));

  // Pause enrPaused and close enrClosed
  const pauseRes = await a.request('PATCH', `/api/v1/enrollments/${enrPaused.enrollmentId}`, {
    status: 'paused',
    version: enrPaused.version,
    reason: 'Student on break',
  });
  assert.equal(pauseRes.status, 200, JSON.stringify(pauseRes.body));

  const closeRes = await a.request('PATCH', `/api/v1/enrollments/${enrClosed.enrollmentId}`, {
    status: 'closed',
    version: enrClosed.version,
    reason: 'Course ended',
  });
  assert.equal(closeRes.status, 200, JSON.stringify(closeRes.body));

  // Advance clock to 2026-10-12T00:00:00Z (> 7 days after 2026-10-01 creation, and revision_due_at <= now, and VN date 2026-10-12)
  ctx.clock.instant = new Date('2026-10-12T00:00:00Z');
  t = await ctx.client(teacher);
  cLow = await ctx.client(sLow);

  const rosterRes = await t.request('GET', '/api/v1/teacher/roster');
  assert.equal(rosterRes.status, 200, JSON.stringify(rosterRes.body));
  const roster = rosterOutputSchema.parse(rosterRes.body);

  // Assert zero billing / refund_held leakage anywhere in raw JSON
  const rawBody = objectBody(rosterRes.body);
  for (const rawItem of rawBody.items as Array<Record<string, unknown>>) {
    for (const key of FORBIDDEN_BILLING_KEYS) {
      assert.equal(key in rawItem, false, `must not expose ${key}`);
    }
  }

  const byId = new Map(roster.items.map((item) => [item.enrollment_id, item]));

  // Excluded enrollments
  assert.equal(byId.has(enrUnrelated.enrollmentId), false, 'unrelated mentor excluded');
  assert.equal(byId.has(enrSelfStudent.enrollmentId), false, 'self-student enrollment excluded');

  // enrLow: 2 credits + unbooked > 7d + awaiting_diagnostic
  const itemLow = byId.get(enrLow.enrollmentId);
  assert.ok(itemLow);
  assert.equal(itemLow.student_name, 'An Low Credits');
  assert.equal(itemLow.available_lesson_units, 2);
  assert.equal(itemLow.booked_lesson_units, 0);
  assert.equal(itemLow.days_since_last_lesson, null);
  assert.equal(itemLow.onboarding_status, 'awaiting_diagnostic');
  assert.deepEqual(itemLow.risk_flags, ['low_credits', 'unbooked_over_7d']);

  // enrBooked: 0 available + 3 booked = 3 total -> NOT low_credits, NOT unbooked_over_7d
  const itemBooked = byId.get(enrBooked.enrollmentId);
  assert.ok(itemBooked);
  assert.equal(itemBooked.available_lesson_units, 0);
  assert.equal(itemBooked.booked_lesson_units, 3);
  assert.notEqual(itemBooked.next_scheduled_lesson_at, null);
  assert.deepEqual(itemBooked.risk_flags, []);

  // enrRefund: 1 available + 1 booked (paid 5, refund_held=3, 1 future lesson booked -> 2 total, refund_held excluded) -> low_credits
  const itemRefund = byId.get(enrRefund.enrollmentId);
  assert.ok(itemRefund);
  assert.equal(itemRefund.available_lesson_units, 1);
  assert.equal(itemRefund.booked_lesson_units, 1);
  assert.deepEqual(itemRefund.risk_flags, ['low_credits']);

  // enrAssign: 2 overdue assignments (1 unsubmitted + 1 expired revision), 1 pending grading (excludes graded & revision-requested)
  const itemAssign = byId.get(enrAssign.enrollmentId);
  assert.ok(itemAssign);
  assert.equal(itemAssign.overdue_assignments_count, 2);
  assert.equal(itemAssign.pending_grading_count, 1);
  assert.deepEqual(itemAssign.risk_flags, ['overdue_assignments']);

  // enrReassessDate & enrReassessLessons
  const itemReassessDate = byId.get(enrReassessDate.enrollmentId);
  assert.ok(itemReassessDate);
  assert.equal(itemReassessDate.reassessment_due, true);
  assert.deepEqual(itemReassessDate.risk_flags, ['reassessment_due']);

  const itemReassessLessons = byId.get(enrReassessLessons.enrollmentId);
  assert.ok(itemReassessLessons);
  assert.equal(itemReassessLessons.completed_lessons_count, 1);
  assert.equal(itemReassessLessons.days_since_last_lesson, 9);
  assert.equal(itemReassessLessons.reassessment_due, true);
  assert.deepEqual(itemReassessLessons.risk_flags, ['reassessment_due']);

  // Paused & closed return risk_flags: [] even with 1 credit, >7d unbooked, and overdue assignment
  const itemPaused = byId.get(enrPaused.enrollmentId);
  assert.ok(itemPaused);
  assert.equal(itemPaused.status, 'paused');
  assert.deepEqual(itemPaused.risk_flags, []);

  const itemClosed = byId.get(enrClosed.enrollmentId);
  assert.ok(itemClosed);
  assert.equal(itemClosed.status, 'closed');
  assert.deepEqual(itemClosed.risk_flags, []);

  // Counts tally
  assert.deepEqual(roster.counts, {
    total: 8,
    active: 6,
    at_risk: 5,
    low_credits: 2,
    unbooked_over_7d: 1,
    overdue_assignments: 1,
    due_reassessments: 2,
    awaiting_onboarding: 1,
    closed: 1,
  });

  // Sort check: active first, more risk_flags first (enrLow has 2 flags -> index 0), non-active at end
  assert.equal(roster.items[0]?.enrollment_id, enrLow.enrollmentId);
  assert.equal(roster.items[5]?.enrollment_id, enrBooked.enrollmentId);
  assert.ok(roster.items.slice(6).every((row) => row.status !== 'active'));

  // Booking a future lesson on enrLow clears 'unbooked_over_7d'
  const diagLowBook = await cLow.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrLow.enrollmentId,
      availability_id: availFutureId,
      starts_at: '2026-10-20T08:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(diagLowBook.status, 201, JSON.stringify(diagLowBook.body));

  const rosterAfterBook = rosterOutputSchema.parse(
    (await t.request('GET', '/api/v1/teacher/roster')).body,
  );
  const itemLowAfter = rosterAfterBook.items.find((i) => i.enrollment_id === enrLow.enrollmentId);
  assert.ok(itemLowAfter);
  assert.deepEqual(itemLowAfter.risk_flags, ['low_credits']);
  assert.equal(rosterAfterBook.counts.unbooked_over_7d, 0);
  assert.equal(rosterAfterBook.counts.awaiting_onboarding, 1);

  // Also test unbooked_over_7d after last_completed_lesson_at > 7d ago with no future lesson
  // Cancel enrReassessLessons's future lesson and verify unbooked_over_7d triggers since last_completed_lesson_at was 2026-10-02 (9+ days ago)
  const lessonsReassess = await t.request(
    'GET',
    `/api/v1/lessons?teacher_id=${teacher.id}&from=2026-10-20T00:00:00Z&to=2026-10-21T00:00:00Z`,
  );
  assert.equal(lessonsReassess.status, 200);
  const futureLessonForReassess = (
    objectBody(lessonsReassess.body).items as Array<{ id: string; enrollment_id: string }>
  ).find((l) => l.enrollment_id === enrReassessLessons.enrollmentId);
  assert.ok(futureLessonForReassess);
  const cancelRes = await t.request(
    'POST',
    `/api/v1/lessons/${futureLessonForReassess.id}/cancellations`,
    {
      reason: 'Testing unbooked_over_7d after completed lesson',
      version: 1,
      accept_late_charge: true,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cancelRes.status, 200, JSON.stringify(cancelRes.body));

  const rosterAfterCancel = rosterOutputSchema.parse(
    (await t.request('GET', '/api/v1/teacher/roster')).body,
  );
  const itemReassessAfterCancel = rosterAfterCancel.items.find(
    (i) => i.enrollment_id === enrReassessLessons.enrollmentId,
  );
  assert.ok(itemReassessAfterCancel);
  assert.deepEqual(itemReassessAfterCancel.risk_flags, ['unbooked_over_7d', 'reassessment_due']);
  assert.equal(rosterAfterCancel.counts.unbooked_over_7d, 1);
});
