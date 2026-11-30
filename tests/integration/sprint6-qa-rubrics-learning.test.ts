import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';
import { NotificationsService } from '../../apps/api/src/modules/notifications/notifications.service';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { objectBody, testApp, valueId, valueVersion } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

test('F6.1 POST /rubrics/:version/approve transitions pending_specialist_review -> approved and audits', async () => {
  const adminActor = await ctx.actor('admin');
  const teacherActor = await ctx.actor('teacher');
  const admin = await ctx.client(adminActor);
  const teacher = await ctx.client(teacherActor);

  const forbidden = await teacher.request('POST', '/api/v1/rubrics/general-comm-v1/approve');
  assert.equal(forbidden.status, 403);

  const legacyErr = await admin.request('POST', '/api/v1/rubrics/internal-v1/approve');
  assert.equal(legacyErr.status, 409);

  const ok = await admin.request('POST', '/api/v1/rubrics/general-comm-v1/approve');
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(objectBody(ok.body).review_status, 'approved');

  const auditRow = (
    await ctx.db.query<{ action: string }>(
      `SELECT action FROM audit_events WHERE action='rubric.approved' ORDER BY created_at DESC LIMIT 1`,
    )
  ).rows[0];
  assert.equal(auditRow?.action, 'rubric.approved');
});

test('F6.2 student cancellations track cancelled_by, overview/feedback endpoints work across teachers', async () => {
  ctx.clock.instant = new Date('2026-10-01T00:00:00Z');
  const adminActor = await ctx.actor('admin');
  const teacherActor = await ctx.actor('teacher');
  const studentActor = await ctx.actor('student');
  const teacher = await ctx.client(teacherActor);
  const student = await ctx.client(studentActor);

  const course = await ctx.app.get(AcademicsService).createCourse(adminActor, {
    code: 'QA6-' + randomUUID().slice(0, 6),
    title: 'QA Sprint 6',
    package_units: 10,
    price_vnd: 1000000,
    onboarding_policy: 'flexible',
  });
  const enrollment = await ctx.app.get(AcademicsService).createEnrollment(adminActor, {
    student_id: studentActor.id,
    mentor_id: teacherActor.id,
    course_id: course.id,
  });
  const pay = await ctx.app.get(BillingService).create(
    adminActor,
    {
      enrollment_id: enrollment.id,
      amount_vnd: 1000000,
      credit_units: 10,
      method: 'cash',
      reference: 'S6-' + randomUUID().slice(0, 8),
    },
    randomUUID(),
  );
  await ctx.app
    .get(BillingService)
    .action(adminActor, valueId(pay.body), { version: 1, reason: 'ok' }, 'confirm', randomUUID());

  const avail = ctx.app.get(AvailabilityService);
  const slot1 = await avail.create(teacherActor, {
    teacher_id: teacherActor.id,
    starts_at: '2026-10-10T02:00:00Z',
    ends_at: '2026-10-10T03:00:00Z',
  });
  const slot2 = await avail.create(teacherActor, {
    teacher_id: teacherActor.id,
    starts_at: '2026-10-11T02:00:00Z',
    ends_at: '2026-10-11T03:00:00Z',
  });
  const slot3 = await avail.create(teacherActor, {
    teacher_id: teacherActor.id,
    starts_at: '2026-10-12T02:00:00Z',
    ends_at: '2026-10-12T03:00:00Z',
  });

  const book = async (availabilityId: string, startsAt: string) => {
    const res = await student.request(
      'POST',
      '/api/v1/lessons',
      { enrollment_id: enrollment.id, availability_id: availabilityId, starts_at: startsAt },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(res.status, 201);
    return valueId(res.body);
  };
  const lCompleted = await book(slot1.id, '2026-10-10T02:00:00Z');
  const lStudentCancel = await book(slot2.id, '2026-10-11T02:00:00Z');
  const lTeacherCancel = await book(slot3.id, '2026-10-12T02:00:00Z');

  // Student cancels slot2
  assert.equal(
    (
      await student.request(
        'POST',
        `/api/v1/lessons/${lStudentCancel}/cancellations`,
        { version: 1, reason: 'Personal emergency', accept_late_charge: false },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  // Teacher cancels slot3
  assert.equal(
    (
      await teacher.request(
        'POST',
        `/api/v1/lessons/${lTeacherCancel}/cancellations`,
        { version: 1, reason: 'Teacher conflict', accept_late_charge: true },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  ctx.clock.instant = new Date('2026-10-15T00:00:00Z');
  const teacherAfter = await ctx.client(teacherActor);
  const studentAfter = await ctx.client(studentActor);
  const adminAfter = await ctx.client(adminActor);
  assert.equal(
    (
      await teacherAfter.request(
        'POST',
        `/api/v1/lessons/${lCompleted}/completions`,
        { attendance: 'attended', summary: 'Great session', version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await studentAfter.request('POST', `/api/v1/lessons/${lCompleted}/feedback`, {
        satisfaction: 5,
        content_fit: 4,
        comment: 'Clear explanation',
      })
    ).status,
    201,
  );

  const report = await adminAfter.request(
    'GET',
    `/api/v1/reports/teaching-quality?teacher_id=${teacherActor.id}&from=2026-10-01T00:00:00Z&to=2026-10-20T00:00:00Z`,
  );
  assert.equal(report.status, 200);
  const body = objectBody(report.body);
  assert.deepEqual(body.lessons, {
    completed: 1,
    no_show: 0,
    cancelled: 2,
    pending_overdue: 0,
  });
  assert.equal(body.student_cancelled, 1);
  assert.equal(body.completion_rate, 1 / 3);
  assert.equal(body.teacher_completion_rate, 0.5);

  const overview = await adminAfter.request(
    'GET',
    '/api/v1/reports/teaching-quality/overview?from=2026-10-01T00:00:00Z&to=2026-10-20T00:00:00Z',
  );
  assert.equal(overview.status, 200);
  const overviewItems = objectBody(overview.body).items as Array<Record<string, unknown>>;
  const row = overviewItems.find((item) => item.teacher_id === teacherActor.id);
  assert.ok(row);
  assert.equal(row.student_cancelled, 1);
  assert.equal(row.teacher_completion_rate, 0.5);

  // Feedback inbox admin-only
  assert.equal(
    (await teacherAfter.request('GET', '/api/v1/reports/teaching-quality/feedback')).status,
    403,
  );
  const inbox = await adminAfter.request('GET', '/api/v1/reports/teaching-quality/feedback');
  assert.equal(inbox.status, 200);
  const fbItems = objectBody(inbox.body).items as Array<Record<string, unknown>>;
  assert.ok(
    fbItems.some((item) => item.lesson_id === lCompleted && item.comment === 'Clear explanation'),
  );
});

test('F6.3 starter-draft creates editable draft plan from published assessment and delivers reassessment due reminder', async () => {
  ctx.clock.instant = new Date('2026-11-01T00:00:00Z');
  const adminActor = await ctx.actor('admin');
  const mentorActor = await ctx.actor('teacher');
  const studentActor = await ctx.actor('student');
  const mentor = await ctx.client(mentorActor);

  const course = await ctx.app.get(AcademicsService).createCourse(adminActor, {
    code: 'S6P-' + randomUUID().slice(0, 6),
    title: 'Starter Plan Course',
    package_units: 6,
    price_vnd: 1200000,
    onboarding_policy: 'diagnostic_required',
  });
  const enrollment = await ctx.app.get(AcademicsService).createEnrollment(adminActor, {
    student_id: studentActor.id,
    mentor_id: mentorActor.id,
    course_id: course.id,
  });

  // Before published assessment -> 409 ASSESSMENT_REQUIRED
  const beforeDraft = await mentor.request(
    'POST',
    `/api/v1/enrollments/${enrollment.id}/plans/starter-draft`,
  );
  assert.equal(beforeDraft.status, 409);

  // Create + publish baseline diagnostic assessment
  const aRes = await mentor.request('POST', '/api/v1/assessments', {
    enrollment_id: enrollment.id,
    rubric_version: 'internal-v1',
    scores: [
      { skill: 'listening', score: 70, rationale: 'Fair comprehension' },
      { skill: 'speaking', score: 45, rationale: 'Needs fluency practice' },
      { skill: 'reading', score: 75, rationale: 'Strong reading comprehension' },
      { skill: 'writing', score: 55, rationale: 'Cohesion needs work' },
    ],
    comment: 'Strong effort overall',
  });
  assert.equal(aRes.status, 201);
  const assessmentId = valueId(aRes.body);
  assert.equal(
    (
      await mentor.request(
        'POST',
        `/api/v1/assessments/${assessmentId}/publications`,
        { version: valueVersion(aRes.body) },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  const draftRes = await mentor.request(
    'POST',
    `/api/v1/enrollments/${enrollment.id}/plans/starter-draft`,
  );
  assert.equal(draftRes.status, 201, JSON.stringify(draftRes.body));
  const draftPlan = objectBody(draftRes.body);
  assert.equal(draftPlan.status, 'draft');
  assert.ok(Array.isArray(draftPlan.items) && draftPlan.items.length === 4);

  // Reassessment due checkpoint reminder queued & delivered by NotificationsService.deliverDue()
  const cpRes = await mentor.request(
    'POST',
    `/api/v1/enrollments/${enrollment.id}/reassessment-checkpoints`,
    {
      baseline_assessment_id: assessmentId,
      trigger_kind: 'date',
      due_date: '2026-11-05',
      completed_lessons: null,
      reason: 'Mid-course check',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cpRes.status, 201);

  ctx.clock.instant = new Date('2026-11-06T01:00:00Z');
  const notifications = ctx.app.get(NotificationsService);
  const delivery = await notifications.deliverDue();
  assert.ok(delivery.delivered >= 1);

  const mentorAfter = await ctx.client(mentorActor);
  const mentorNotifs = await mentorAfter.request('GET', '/api/v1/notifications?limit=20');
  assert.equal(mentorNotifs.status, 200);
  const notifItems = objectBody(mentorNotifs.body).items as Array<Record<string, unknown>>;
  assert.ok(notifItems.some((item) => String(item.title).includes('Đến hạn đánh giá lại')));
});
