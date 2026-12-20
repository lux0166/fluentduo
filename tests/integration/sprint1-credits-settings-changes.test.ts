import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { EnrollmentChangesService } from '../../apps/api/src/modules/academics/enrollment-changes.service';
import { CreditExpiryWorkerService } from '../../apps/api/src/modules/billing/credit-expiry-worker.service';
import { PceAsyncTriggerService } from '../../apps/api/src/modules/pce/application/pce-async-trigger.service';
import { OverdueLessonEscalationService } from '../../apps/api/src/modules/scheduling/overdue-escalation.service';
import { testApp, objectBody, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

async function setupEnrollment(params: {
  adminClient: Awaited<ReturnType<typeof ctx.client>>;
  studentId: string;
  mentorId: string;
  units?: number;
  creditValidityDays?: number;
}) {
  const units = params.units ?? 3;
  const suffix = randomUUID().slice(0, 8);
  const courseRes = await params.adminClient.request('POST', '/api/v1/courses', {
    code: `S1B4-${suffix}`,
    title: 'Sprint 1 Batch 4 Course',
    package_units: units,
    price_vnd: units * 300_000,
    onboarding_policy: 'flexible',
    lesson_duration_minutes: 60,
    ...(params.creditValidityDays !== undefined
      ? { credit_validity_days: params.creditValidityDays }
      : {}),
  });
  assert.equal(courseRes.status, 201, JSON.stringify(courseRes.body));
  const courseId = valueId(courseRes.body);

  const enrRes = await params.adminClient.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: params.studentId, mentor_id: params.mentorId, course_id: courseId },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrRes.status, 201, JSON.stringify(enrRes.body));
  const enrollmentId = valueId(enrRes.body);

  const payRes = await params.adminClient.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: units * 300_000,
      credit_units: units,
      method: 'cash',
      reference: `S1B4-PAY-${suffix}`,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  const confirmRes = await params.adminClient.request(
    'POST',
    `/api/v1/payment-records/${valueId(payRes.body)}/confirmations`,
    { version: 1, reason: 'Confirm test payment' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confirmRes.status, 200);

  return { courseId, enrollmentId };
}

test('M-P2-08 (BS-10): real-time credit expiry blocks booking before worker runs and prevents cancel-and-rebook expiry rollover', async () => {
  ctx.clock.instant = new Date('2026-10-01T00:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = $1',
    [teacher.id],
  );
  const a = await ctx.client(admin);
  const t = await ctx.client(teacher);
  const s = await ctx.client(student);

  const { enrollmentId } = await setupEnrollment({
    adminClient: a,
    studentId: student.id,
    mentorId: teacher.id,
    units: 2,
    creditValidityDays: 30,
  });

  // Explicitly set lot expires_at to 2026-10-10T00:00:00Z
  await ctx.fixtures.query(
    `UPDATE payment_credit_lots SET expires_at = '2026-10-10T00:00:00.000Z' WHERE enrollment_id = $1`,
    [enrollmentId],
  );

  // Open availability on Oct 15 (before expiry we book 1 lesson for Oct 15)
  const avId = valueId(
    (
      await t.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: teacher.id,
        starts_at: '2026-10-15T08:00:00.000Z',
        ends_at: '2026-10-15T12:00:00.000Z',
      })
    ).body,
  );

  const l1Res = await s.request(
    'POST',
    '/api/v1/lessons',
    { enrollment_id: enrollmentId, availability_id: avId, starts_at: '2026-10-15T08:00:00.000Z' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(l1Res.status, 201, JSON.stringify(l1Res.body));
  const l1Id = valueId(l1Res.body);

  // Advance clock past lot expires_at (Oct 11) WITHOUT running CreditExpiryWorkerService!
  ctx.clock.instant = new Date('2026-10-11T00:00:00.000Z');
  const sAfter = await ctx.client(student);

  // 1) Trying to book 2nd lesson with expired remaining credit -> MUST fail 409 INSUFFICIENT_CREDITS immediately!
  const bookExpired = await sAfter.request(
    'POST',
    '/api/v1/lessons',
    { enrollment_id: enrollmentId, availability_id: avId, starts_at: '2026-10-15T09:00:00.000Z' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(bookExpired.status, 409, JSON.stringify(bookExpired.body));
  assert.equal(objectBody(bookExpired.body).code, 'INSUFFICIENT_CREDITS');

  // 2) Student cancels L1 (refundable since Oct 15 is 4 days away) -> released credit from expired lot MUST expire immediately!
  const cancelRes = await sAfter.request(
    'POST',
    `/api/v1/lessons/${l1Id}/cancellations`,
    { reason: 'Try to roll over expired credit', version: 1, accept_late_charge: false },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cancelRes.status, 200, JSON.stringify(cancelRes.body));
  const creditsAfterCancel = objectBody(cancelRes.body).credits as {
    available: number;
    reserved: number;
    consumed: number;
  };
  assert.equal(
    creditsAfterCancel.available,
    0,
    `Released credit from expired lot must expire immediately, got ${JSON.stringify(creditsAfterCancel)}`,
  );

  // And trying to rebook MUST fail 409 INSUFFICIENT_CREDITS!
  const rebookRes = await sAfter.request(
    'POST',
    '/api/v1/lessons',
    { enrollment_id: enrollmentId, availability_id: avId, starts_at: '2026-10-15T10:00:00.000Z' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(rebookRes.status, 409);
  assert.equal(objectBody(rebookRes.body).code, 'INSUFFICIENT_CREDITS');
});

test('M-P2-12 (BS-15): dynamic platform_settings govern /scheduling/limits, /lessons range, and overdue notification hours', async () => {
  ctx.clock.instant = new Date('2026-10-01T00:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = $1',
    [teacher.id],
  );
  const a = await ctx.client(admin);
  const t = await ctx.client(teacher);
  const s = await ctx.client(student);

  // Read current platform settings to update dynamically via PUT /api/v1/admin/platform-settings
  const currentRes = await a.request('GET', '/api/v1/admin/platform-settings');
  assert.equal(currentRes.status, 200, JSON.stringify(currentRes.body));
  const origItems = objectBody(currentRes.body).items as Array<{
    key: string;
    value_json: unknown;
    version: number;
  }>;
  const byKey = new Map(origItems.map((i) => [i.key, i]));
  const maxBookingSetting = byKey.get('max_booking_days');
  const reminderSetting = byKey.get('overdue_reminder_hours');
  const escalationSetting = byKey.get('overdue_escalation_hours');
  assert.ok(maxBookingSetting && reminderSetting && escalationSetting);

  try {
    const putRes = await a.request('PUT', '/api/v1/admin/platform-settings', {
      items: [
        { key: 'max_booking_days', value_json: 45, version: maxBookingSetting.version },
        {
          key: 'overdue_reminder_hours',
          value_json: 4,
          version: reminderSetting.version,
        },
        {
          key: 'overdue_escalation_hours',
          value_json: 36,
          version: escalationSetting.version,
        },
      ],
    });
    assert.equal(putRes.status, 200, JSON.stringify(putRes.body));

    // 1) GET /api/v1/scheduling/limits reflects 25m min_availability_ms and 45d max_range_ms
    const limitsRes = await s.request('GET', '/api/v1/scheduling/limits');
    assert.equal(limitsRes.status, 200);
    assert.equal(objectBody(limitsRes.body).min_availability_ms, 25 * 60 * 1000);
    assert.equal(objectBody(limitsRes.body).max_range_ms, 45 * 24 * 60 * 60 * 1000);

    // 2) GET /api/v1/lessons accepts a 40-day range (40 <= 45)
    const listRes = await s.request(
      'GET',
      '/api/v1/lessons?from=2026-10-01T00:00:00.000Z&to=2026-11-10T00:00:00.000Z&limit=10',
    );
    assert.equal(listRes.status, 200, JSON.stringify(listRes.body));

    // 3) OverdueLessonEscalationService interpolates 4 giờ and 36 giờ!
    await ctx.fixtures.query(
      `UPDATE lessons
       SET overdue_reminded_at = COALESCE(overdue_reminded_at, NOW()),
           overdue_escalated_at = COALESCE(overdue_escalated_at, NOW())
       WHERE status = 'scheduled'`,
    );
    const { enrollmentId } = await setupEnrollment({
      adminClient: a,
      studentId: student.id,
      mentorId: teacher.id,
      units: 2,
    });
    const avId = valueId(
      (
        await t.request('POST', '/api/v1/teacher-availabilities', {
          teacher_id: teacher.id,
          starts_at: '2026-10-02T08:00:00.000Z',
          ends_at: '2026-10-02T10:00:00.000Z',
        })
      ).body,
    );
    const lessonId = valueId(
      (
        await s.request(
          'POST',
          '/api/v1/lessons',
          {
            enrollment_id: enrollmentId,
            availability_id: avId,
            starts_at: '2026-10-02T08:00:00.000Z',
          },
          { 'Idempotency-Key': randomUUID() },
        )
      ).body,
    );

    // Booking returns before Stage 3 releases its FOR SHARE lock. A one-shot
    // overdue sweep uses SKIP LOCKED, so settle this lesson before advancing time.
    await ctx.app.get(PceAsyncTriggerService).waitForTarget('stage_3_pre_lesson', lessonId);
    const escalation = ctx.app.get(OverdueLessonEscalationService);
    ctx.clock.instant = new Date('2026-10-02T13:05:00.000Z'); // +4h5m after 09:00Z end
    const reminder = await escalation.runSweep();
    assert.equal(reminder.reminded, 1);
    assert.equal(reminder.escalated, 0);
    const teacherRem = (
      await ctx.fixtures.query<{ body: string }>(
        `SELECT body FROM notifications WHERE lesson_id = $1 AND user_id = $2 AND dedupe_key LIKE '%overdue_reminder%'`,
        [lessonId, teacher.id],
      )
    ).rows[0];
    assert.ok(teacherRem, 'Expected overdue reminder notification');
    assert.match(teacherRem.body, /4 giờ/, `Expected '4 giờ' in body, got: ${teacherRem.body}`);

    ctx.clock.instant = new Date('2026-10-03T21:05:00.000Z'); // +36h5m after 09:00Z end
    const overdue = await escalation.runSweep();
    assert.equal(overdue.reminded, 0);
    assert.equal(overdue.escalated, 1);
    const adminEsc = (
      await ctx.fixtures.query<{ body: string }>(
        `SELECT body FROM notifications WHERE lesson_id = $1 AND user_id = $2 AND dedupe_key = $3`,
        [lessonId, admin.id, `lesson:${lessonId}:overdue_escalated:${admin.id}`],
      )
    ).rows[0];
    assert.ok(adminEsc, 'Expected overdue escalation notification');
    assert.match(adminEsc.body, /36 giờ/, `Expected '36 giờ' in body, got: ${adminEsc.body}`);
  } finally {
    // Re-auth admin after clock advance and restore default platform_settings cleanly via API
    const aRestore = await ctx.client(admin);
    const latestRes = await aRestore.request('GET', '/api/v1/admin/platform-settings');
    if (latestRes.status === 200) {
      const latestItems = objectBody(latestRes.body).items as Array<{
        key: string;
        version: number;
      }>;
      const latestByKey = new Map(latestItems.map((i) => [i.key, i]));
      const latestMax = latestByKey.get('max_booking_days');
      const latestRem = latestByKey.get('overdue_reminder_hours');
      const latestEsc = latestByKey.get('overdue_escalation_hours');
      if (latestMax && latestRem && latestEsc) {
        await aRestore.request('PUT', '/api/v1/admin/platform-settings', {
          items: [
            {
              key: 'max_booking_days',
              value_json: maxBookingSetting.value_json,
              version: latestMax.version,
            },
            {
              key: 'overdue_reminder_hours',
              value_json: reminderSetting.value_json,
              version: latestRem.version,
            },
            {
              key: 'overdue_escalation_hours',
              value_json: escalationSetting.value_json,
              version: latestEsc.version,
            },
          ],
        });
      }
    }
  }
});

test('M-P2-13 (BS-17): upgrade requires prior enrollment; change_mentor notifies both mentors & validates first-purchase slots; pause cancels scheduled lessons, freezes expiry & auto-resumes extending expires_at', async () => {
  ctx.clock.instant = new Date('2026-10-01T00:00:00.000Z');
  const admin = await ctx.actor('admin');
  const mentorA = await ctx.actor('teacher');
  const mentorB = await ctx.actor('teacher');
  const studentFresh = await ctx.actor('student');
  const student = await ctx.actor('student');
  await ctx.fixtures.query(
    `UPDATE teacher_profiles
     SET is_listed_publicly = TRUE, default_meeting_url = 'https://meet.google.com/b4-test-abc'
     WHERE user_id = ANY($1::uuid[])`,
    [[mentorA.id, mentorB.id]],
  );
  const a = await ctx.client(admin);
  const tA = await ctx.client(mentorA);
  const tB = await ctx.client(mentorB);
  const sFresh = await ctx.client(studentFresh);
  const s = await ctx.client(student);

  // 1) Brand-new student submitting request_kind='upgrade' without any prior enrollment -> 409 INVALID_STATE
  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: `UPG-${randomUUID().slice(0, 6)}`,
    title: 'Paid Upgrade Target',
    package_units: 6,
    price_vnd: 1_800_000,
    onboarding_policy: 'flexible',
    lesson_duration_minutes: 60,
  });
  assert.equal(courseRes.status, 201);
  const upgradeCourseId = valueId(courseRes.body);
  await tA.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: mentorA.id,
    starts_at: '2026-10-05T08:00:00.000Z',
    ends_at: '2026-10-05T10:00:00.000Z',
  });
  const badUpgrade = await sFresh.request(
    'POST',
    '/api/v1/student/enrollment-request',
    { course_id: upgradeCourseId, mentor_id: mentorA.id, request_kind: 'upgrade' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(badUpgrade.status, 409, JSON.stringify(badUpgrade.body));
  assert.equal(objectBody(badUpgrade.body).code, 'INVALID_STATE');

  // 2) First-purchase change_mentor: mentorB initially has NO slots -> approval rejected ENROLLMENT_NO_TEACHER_SLOTS;
  //    once mentorB opens slot -> approval succeeds, records previous_mentor_id, notifies BOTH mentorA and mentorB!
  const fpReq = await s.request(
    'POST',
    '/api/v1/student/enrollment-request',
    { course_id: upgradeCourseId, mentor_id: mentorA.id, request_kind: 'standard' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(fpReq.status, 201, JSON.stringify(fpReq.body));
  const enrId = String(objectBody(fpReq.body).enrollment_id);

  // Confirm payment with 30-day expiry (expires_at = 2026-10-15T00:00:00Z)
  const payRes = await a.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrId,
      amount_vnd: 1_800_000,
      credit_units: 6,
      method: 'cash',
      reference: `B4-FP-${randomUUID().slice(0, 8)}`,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  await a.request(
    'POST',
    `/api/v1/payment-records/${valueId(payRes.body)}/confirmations`,
    { version: 1, reason: 'Confirm' },
    { 'Idempotency-Key': randomUUID() },
  );
  await ctx.fixtures.query(
    `UPDATE payment_credit_lots SET expires_at = '2026-10-15T00:00:00.000Z' WHERE enrollment_id = $1`,
    [enrId],
  );

  const changeReqRes = await s.request(
    'POST',
    `/api/v1/enrollments/${enrId}/change-requests`,
    { kind: 'change_mentor', requested_mentor_id: mentorB.id, reason: 'Want mentor B' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(changeReqRes.status, 201);
  const changeReqId = valueId(changeReqRes.body);

  // MentorB has no slots yet -> approve MUST fail 409 ENROLLMENT_NO_TEACHER_SLOTS
  const approveNoSlots = await a.request(
    'POST',
    `/api/v1/admin/enrollment-change-requests/${changeReqId}/review`,
    { action: 'approve', version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(approveNoSlots.status, 409, JSON.stringify(approveNoSlots.body));
  assert.equal(objectBody(approveNoSlots.body).code, 'ENROLLMENT_NO_TEACHER_SLOTS');

  // MentorB opens a slot -> approve succeeds!
  const avB = valueId(
    (
      await tB.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: mentorB.id,
        starts_at: '2026-10-08T08:00:00.000Z',
        ends_at: '2026-10-08T10:00:00.000Z',
      })
    ).body,
  );
  const approveMentorOk = await a.request(
    'POST',
    `/api/v1/admin/enrollment-change-requests/${changeReqId}/review`,
    { action: 'approve', version: 1, admin_note: 'Approved B' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(approveMentorOk.status, 200, JSON.stringify(approveMentorOk.body));

  // Verify previous_mentor_id recorded AND both old & new mentors notified
  const prevRow = (
    await ctx.fixtures.query<{ previous_mentor_id: string | null }>(
      'SELECT previous_mentor_id FROM enrollment_change_requests WHERE id = $1',
      [changeReqId],
    )
  ).rows[0];
  assert.equal(prevRow?.previous_mentor_id, mentorA.id);

  const mentorNotifs = (
    await ctx.fixtures.query<{ user_id: string }>(
      `SELECT user_id FROM notifications WHERE dedupe_key LIKE $1`,
      [`enrollment_change:${changeReqId}:approved:%`],
    )
  ).rows.map((r) => r.user_id);
  assert.equal(mentorNotifs.includes(mentorA.id), true, 'Old mentor must be notified');
  assert.equal(mentorNotifs.includes(mentorB.id), true, 'New mentor must be notified');

  // 3) Book a future lesson with mentorB, then request pause until 2026-10-21 (20-day pause starting Oct 1!)
  const booked = await s.request(
    'POST',
    '/api/v1/lessons',
    { enrollment_id: enrId, availability_id: avB, starts_at: '2026-10-08T08:00:00.000Z' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(booked.status, 201);
  const bookedLessonId = valueId(booked.body);

  const pauseReqRes = await s.request(
    'POST',
    `/api/v1/enrollments/${enrId}/change-requests`,
    { kind: 'pause', pause_until: '2026-10-21', reason: 'Business travel' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(pauseReqRes.status, 201);
  const pauseApprove = await a.request(
    'POST',
    `/api/v1/admin/enrollment-change-requests/${valueId(pauseReqRes.body)}/review`,
    { action: 'approve', version: 1, admin_note: 'Enjoy trip' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(pauseApprove.status, 200, JSON.stringify(pauseApprove.body));

  // Future scheduled lesson MUST be cancelled & credit released!
  const lessonAfterPause = (
    await ctx.fixtures.query<{ status: string }>('SELECT status FROM lessons WHERE id = $1', [
      bookedLessonId,
    ])
  ).rows[0];
  assert.equal(lessonAfterPause?.status, 'cancelled', 'Pause must cancel future scheduled lessons');

  // Advance clock to Oct 16 (past original Oct 15 expiry, while still paused!) -> CreditExpiryWorker MUST skip paused enrollment!
  ctx.clock.instant = new Date('2026-10-16T00:00:00.000Z');
  const expiryWorker = ctx.app.get(CreditExpiryWorkerService);
  await expiryWorker.runTick();
  const lotWhilePaused = (
    await ctx.fixtures.query<{ remaining_units: number; expired_units: number }>(
      'SELECT remaining_units, expired_units FROM payment_credit_lots WHERE enrollment_id = $1',
      [enrId],
    )
  ).rows[0];
  assert.equal(lotWhilePaused?.remaining_units, 6, 'Paused enrollment credits must NOT expire');
  assert.equal(lotWhilePaused?.expired_units, 0);

  // Advance clock to 2026-10-21T00:00:00Z (20 days after Oct 1 pause -> Vietnam date is 2026-10-21)
  // Run autoResumePausedEnrollments() -> status becomes active AND expires_at extended by 20 days (Oct 15 + 20d = Nov 4)!
  ctx.clock.instant = new Date('2026-10-21T00:00:00.000Z');
  const changesService = ctx.app.get(EnrollmentChangesService);
  const resumedCount = await changesService.autoResumePausedEnrollments();
  assert.ok(resumedCount >= 1);

  const enrResumed = (
    await ctx.fixtures.query<{
      status: string;
      paused_at: Date | null;
      pause_until: string | null;
    }>('SELECT status, paused_at, pause_until FROM enrollments WHERE id = $1', [enrId])
  ).rows[0];
  assert.equal(enrResumed?.status, 'active');
  assert.equal(enrResumed?.paused_at, null);
  assert.equal(enrResumed?.pause_until, null);

  const lotAfterResume = (
    await ctx.fixtures.query<{ expires_at: Date }>(
      'SELECT expires_at FROM payment_credit_lots WHERE enrollment_id = $1',
      [enrId],
    )
  ).rows[0];
  assert.ok(lotAfterResume);
  assert.equal(
    new Date(lotAfterResume.expires_at).toISOString(),
    '2026-11-04T00:00:00.000Z',
    'expires_at must be extended by the 20-day paused duration',
  );
});
