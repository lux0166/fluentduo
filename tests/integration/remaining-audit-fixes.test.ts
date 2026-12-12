import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { objectBody, testApp, valueId } from '../helpers/test-app';

const write = () => ({ 'idempotency-key': randomUUID() });

test('Fix 1 (PG): unlisted approved teacher with room & slots is rejected on self-enrollment (with or without initial_slot) and change_mentor', async (t) => {
  const ctx = await testApp();
  t.after(() => ctx.close());

  ctx.clock.instant = new Date('2026-10-20T08:00:00.000Z');
  const adminActor = await ctx.actor('admin');
  const studentActor = await ctx.actor('student');
  const listedTeacher = await ctx.actor('teacher');
  const unlistedTeacher = await ctx.actor('teacher');

  await ctx.fixtures.query(
    `UPDATE teacher_profiles
     SET profile_review_status = 'approved',
         is_listed_publicly = TRUE,
         default_meeting_url = 'https://meet.google.com/listed-ok-abc'
     WHERE user_id = $1`,
    [listedTeacher.id],
  );
  await ctx.fixtures.query(
    `UPDATE teacher_profiles
     SET profile_review_status = 'approved',
         is_listed_publicly = FALSE,
         default_meeting_url = 'https://meet.google.com/unlisted-ok-xyz'
     WHERE user_id = $1`,
    [unlistedTeacher.id],
  );

  const start = new Date('2026-10-22T09:00:00.000Z');
  const end = new Date('2026-10-22T11:00:00.000Z');
  const listedSlotId = randomUUID();
  const unlistedSlotId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id, teacher_id, starts_at, ends_at)
     VALUES ($1, $2, $5, $6), ($3, $4, $5, $6)`,
    [listedSlotId, listedTeacher.id, unlistedSlotId, unlistedTeacher.id, start, end],
  );

  const courseId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id, code, title, package_units, price_vnd, is_trial_eligible, active)
     VALUES ($1, $2, 'Trial Free 1-1', 1, 0, TRUE, TRUE)`,
    [courseId, `TR-UNL-${randomUUID().slice(0, 6)}`],
  );

  const student = await ctx.client(studentActor);
  const admin = await ctx.client(adminActor);

  // 1) Self-enrollment with unlisted approved teacher (no initial_slot) -> 409 TEACHER_UNAVAILABLE
  const blockedReq = await student.request(
    'POST',
    '/api/v1/student/enrollment-request',
    { course_id: courseId, mentor_id: unlistedTeacher.id, request_kind: 'trial' },
    write(),
  );
  assert.equal(blockedReq.status, 409, JSON.stringify(blockedReq.body));
  assert.equal(objectBody(blockedReq.body).code, 'TEACHER_UNAVAILABLE');

  // 2) Atomic trial booking with initial_slot for unlisted approved teacher -> 409 TEACHER_UNAVAILABLE
  const blockedInline = await student.request(
    'POST',
    '/api/v1/student/enrollment-request',
    {
      course_id: courseId,
      mentor_id: unlistedTeacher.id,
      request_kind: 'trial',
      initial_slot: { availability_id: unlistedSlotId, starts_at: start.toISOString() },
    },
    write(),
  );
  assert.equal(blockedInline.status, 409, JSON.stringify(blockedInline.body));
  assert.equal(objectBody(blockedInline.body).code, 'TEACHER_UNAVAILABLE');

  // 3) Same student enrolling with listed approved teacher succeeds cleanly
  const okEnroll = await student.request(
    'POST',
    '/api/v1/student/enrollment-request',
    {
      course_id: courseId,
      mentor_id: listedTeacher.id,
      request_kind: 'trial',
      initial_slot: { availability_id: listedSlotId, starts_at: start.toISOString() },
    },
    write(),
  );
  assert.equal(okEnroll.status, 201, JSON.stringify(okEnroll.body));
  const enrollmentId = String(objectBody(okEnroll.body).enrollment_id);
  assert.ok(enrollmentId);

  // 4) Requesting change_mentor to unlisted approved teacher -> 409 TEACHER_UNAVAILABLE
  const blockedChange = await student.request(
    'POST',
    `/api/v1/enrollments/${enrollmentId}/change-requests`,
    {
      kind: 'change_mentor',
      requested_mentor_id: unlistedTeacher.id,
      reason: 'Thử đổi sang giáo viên chưa công khai',
    },
    write(),
  );
  assert.equal(blockedChange.status, 409, JSON.stringify(blockedChange.body));
  assert.equal(objectBody(blockedChange.body).code, 'TEACHER_UNAVAILABLE');
  void admin;
});

test('Fix 2, 3 & 4 (PG): substitute cancels preclass_15m; reschedule relinks PCE lesson/package & cancel unbinds; ticket status notification is Vietnamese', async (t) => {
  const ctx = await testApp();
  t.after(() => ctx.close());

  ctx.clock.instant = new Date('2026-10-20T08:00:00.000Z');
  const adminActor = await ctx.actor('admin');
  const studentActor = await ctx.actor('student');
  const teacherA = await ctx.actor('teacher');
  const teacherB = await ctx.actor('teacher');

  await ctx.fixtures.query(
    `UPDATE teacher_profiles
     SET profile_review_status = 'approved',
         is_listed_publicly = TRUE,
         default_meeting_url = 'https://meet.google.com/fix234-test-room'
     WHERE user_id = ANY($1::uuid[])`,
    [[teacherA.id, teacherB.id]],
  );

  const admin = await ctx.client(adminActor);
  const student = await ctx.client(studentActor);
  const tA = await ctx.client(teacherA);
  const tB = await ctx.client(teacherB);

  const courseRes = await admin.request('POST', '/api/v1/courses', {
    code: `FIX-${randomUUID().slice(0, 6)}`,
    title: 'Giao tiếp tổng hợp',
    package_units: 4,
    price_vnd: 1_200_000,
    onboarding_policy: 'flexible',
    lesson_duration_minutes: 60,
  });
  assert.equal(courseRes.status, 201);
  const courseId = valueId(courseRes.body);

  const enrRes = await admin.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: studentActor.id, mentor_id: teacherA.id, course_id: courseId },
    write(),
  );
  assert.equal(enrRes.status, 201);
  const enrollmentId = valueId(enrRes.body);

  const payRes = await admin.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 1_200_000,
      credit_units: 4,
      method: 'cash',
      reference: `FIX-PAY-${randomUUID().slice(0, 8)}`,
    },
    write(),
  );
  assert.equal(payRes.status, 201);
  assert.equal(
    (
      await admin.request(
        'POST',
        `/api/v1/payment-records/${valueId(payRes.body)}/confirmations`,
        { version: 1, reason: 'Confirmed' },
        write(),
      )
    ).status,
    200,
  );

  const avRes = await tA.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacherA.id,
    starts_at: '2026-10-25T08:00:00.000Z',
    ends_at: '2026-10-25T12:00:00.000Z',
  });
  assert.equal(avRes.status, 201);
  const avId = valueId(avRes.body);

  // Book lesson 1
  const bookRes = await student.request(
    'POST',
    '/api/v1/lessons',
    { enrollment_id: enrollmentId, availability_id: avId, starts_at: '2026-10-25T08:00:00.000Z' },
    write(),
  );
  assert.equal(bookRes.status, 201);
  const lesson1Id = valueId(bookRes.body);

  // Seed PCE curriculum_lesson & stage_3_pre_lesson learning_package bound to lesson1Id
  const frameworkId = randomUUID();
  const moduleId = randomUUID();
  const currLessonId = randomUUID();
  const stage3PkgId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO curriculum_frameworks(
       id, student_id, enrollment_id, assessment_mode, status,
       entry_cefr, target_cefr, learner_profile_json, roadmap_json,
       validation_report_json, provenance
     ) VALUES ($1, $2, $3, 'quick', 'approved', 'A2', 'B1', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, 'deterministic_fallback')`,
    [frameworkId, studentActor.id, enrollmentId],
  );
  await ctx.fixtures.query(
    `INSERT INTO curriculum_modules(id, framework_id, module_index, title, target_cefr, status)
     VALUES ($1, $2, 1, 'Chặng 1', 'B1', 'approved')`,
    [moduleId, frameworkId],
  );
  await ctx.fixtures.query(
    `INSERT INTO curriculum_lessons(id, module_id, lesson_index, booked_lesson_id, title, status)
     VALUES ($1, $2, 1, $3, 'Bài 1', 'approved')`,
    [currLessonId, moduleId, lesson1Id],
  );
  await ctx.fixtures.query(
    `INSERT INTO learning_packages(
       id, student_id, enrollment_id, framework_id, module_id, lesson_id, booked_lesson_id,
       stage, package_type, title, content_json, provenance, validation_report_json, review_status, version
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'stage_3_pre_lesson', 'lesson_plan', 'Tài liệu trước buổi 1', '{}'::jsonb, 'deterministic_fallback', '{}'::jsonb, 'approved', 1)`,
    [stage3PkgId, studentActor.id, enrollmentId, frameworkId, moduleId, currLessonId, lesson1Id],
  );

  // Reschedule lesson1 -> lesson2: BOTH curriculum_lessons & stage_3_pre_lesson MUST follow to lesson2
  const reschRes = await student.request(
    'POST',
    `/api/v1/lessons/${lesson1Id}/reschedules`,
    {
      availability_id: avId,
      starts_at: '2026-10-25T10:00:00.000Z',
      reason: 'Đổi giờ sang 10h UTC',
      version: 1,
    },
    write(),
  );
  assert.equal(reschRes.status, 201, JSON.stringify(reschRes.body));
  const lesson2Id = valueId(reschRes.body);

  const clAfterResch = (
    await ctx.fixtures.query<{ booked_lesson_id: string | null }>(
      'SELECT booked_lesson_id FROM curriculum_lessons WHERE id = $1',
      [currLessonId],
    )
  ).rows[0];
  assert.equal(clAfterResch?.booked_lesson_id, lesson2Id);

  const pkgAfterResch = (
    await ctx.fixtures.query<{ booked_lesson_id: string | null }>(
      'SELECT booked_lesson_id FROM learning_packages WHERE id = $1',
      [stage3PkgId],
    )
  ).rows[0];
  assert.equal(pkgAfterResch?.booked_lesson_id, lesson2Id);

  // Substitute request on lesson2 -> approve -> old teacher's preclass_15m MUST be cancelled!
  const subCreate = await tA.request(
    'POST',
    `/api/v1/lessons/${lesson2Id}/substitute-requests`,
    { reason: 'Bận lịch đột xuất' },
    write(),
  );
  assert.equal(subCreate.status, 201, JSON.stringify(subCreate.body));
  const subId = valueId(subCreate.body);

  const subClaim = await tB.request(
    'POST',
    `/api/v1/substitute-requests/${subId}/claim`,
    { version: 1 },
    write(),
  );
  assert.equal(subClaim.status, 200, JSON.stringify(subClaim.body));

  const subApprove = await admin.request(
    'POST',
    `/api/v1/admin/substitute-requests/${subId}/approve`,
    { version: 2, review_note: 'OK' },
    write(),
  );
  assert.equal(subApprove.status, 200, JSON.stringify(subApprove.body));

  const oldTeacherPendingReminders = await ctx.fixtures.query<{
    dedupe_key: string;
    status: string;
  }>(
    `SELECT dedupe_key, status FROM notifications
     WHERE lesson_id = $1 AND user_id = $2
       AND (dedupe_key LIKE $3 OR dedupe_key LIKE $4)`,
    [
      lesson2Id,
      teacherA.id,
      `lesson:${lesson2Id}:reminder:%`,
      `lesson:${lesson2Id}:preclass_15m:%`,
    ],
  );
  assert.ok(oldTeacherPendingReminders.rows.length >= 2);
  for (const row of oldTeacherPendingReminders.rows) {
    assert.equal(
      row.status,
      'cancelled',
      `Old teacher notification ${row.dedupe_key} must be cancelled after substitute approval`,
    );
  }

  // Insert a pending_review Stage 3 package on lesson2Id to verify cancel marks it rejected and removes it from review queue
  const pendingStage3PkgId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO learning_packages(
       id, student_id, enrollment_id, framework_id, module_id, lesson_id, booked_lesson_id,
       stage, package_type, title, content_json, provenance, validation_report_json, review_status, version
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'stage_3_pre_lesson', 'lesson_plan', 'Bản nháp trước buổi 2', '{}'::jsonb, 'deterministic_fallback', '{}'::jsonb, 'pending_review', 1)`,
    [
      pendingStage3PkgId,
      studentActor.id,
      enrollmentId,
      frameworkId,
      moduleId,
      currLessonId,
      lesson2Id,
    ],
  );

  // Cancel lesson2 -> curriculum_lessons.booked_lesson_id MUST unbind to NULL & pending Stage 3 MUST become rejected
  const cancelRes = await student.request(
    'POST',
    `/api/v1/lessons/${lesson2Id}/cancellations`,
    { reason: 'Hủy để kiểm tra unbind', version: 2, accept_late_charge: false },
    write(),
  );
  assert.equal(cancelRes.status, 200, JSON.stringify(cancelRes.body));

  const clAfterCancel = (
    await ctx.fixtures.query<{ booked_lesson_id: string | null }>(
      'SELECT booked_lesson_id FROM curriculum_lessons WHERE id = $1',
      [currLessonId],
    )
  ).rows[0];
  assert.equal(clAfterCancel?.booked_lesson_id, null);

  // Stage 3 package bound to cancelled lesson2 MUST be marked rejected and excluded from Teacher Review Queue
  const pkgAfterCancel = (
    await ctx.fixtures.query<{ review_status: string }>(
      'SELECT review_status FROM learning_packages WHERE id = $1',
      [pendingStage3PkgId],
    )
  ).rows[0];
  assert.equal(pkgAfterCancel?.review_status, 'rejected');

  const reviewQueueRes = await tB.request('GET', '/api/v1/teacher/pce/review-queue');
  assert.equal(reviewQueueRes.status, 200);
  const queuePackages = (objectBody(reviewQueueRes.body).packages ?? []) as Array<{
    package: { id: string };
  }>;
  assert.equal(
    queuePackages.some((entry) => entry.package.id === pendingStage3PkgId),
    false,
    'Cancelled lesson Stage 3 package must not remain in teacher review queue',
  );

  // Ticket status change -> notification body uses Vietnamese status & role-prefixed action_url
  const ticketRes = await student.request(
    'POST',
    '/api/v1/support-tickets',
    {
      category: 'scheduling',
      priority: 'normal',
      subject: 'Cần hỗ trợ xếp giờ học',
      body: 'Em muốn đổi khung giờ buổi học tuần sau.',
    },
    write(),
  );
  assert.equal(ticketRes.status, 201);
  const ticketId = valueId(ticketRes.body);

  const patchTicket = await admin.request('PATCH', `/api/v1/support-tickets/${ticketId}`, {
    status: 'waiting_user',
    version: 1,
  });
  assert.equal(patchTicket.status, 200);

  const ticketNotif = (
    await ctx.fixtures.query<{
      body: string;
      action_url: string | null;
      entity_type: string | null;
    }>(
      `SELECT body, action_url, entity_type FROM notifications
       WHERE user_id = $1 AND dedupe_key LIKE $2
       ORDER BY created_at DESC LIMIT 1`,
      [studentActor.id, `support_ticket:${ticketId}:status:%`],
    )
  ).rows[0];
  assert.ok(ticketNotif, 'Expected ticket status notification');
  assert.match(ticketNotif.body, /Chờ phản hồi/);
  assert.equal(ticketNotif.body.includes('waiting_user'), false);
  assert.equal(ticketNotif.action_url, '/student/ho-tro');
  assert.equal(ticketNotif.entity_type, 'ticket');
});

test('Review Fixes (PG): delisted mentor approval fails closed, teacher_no_show unbinds PCE lesson & rejects pending Stage 3, and auditor broadcast returns /admin/thong-bao', async (t) => {
  const ctx = await testApp();
  t.after(() => ctx.close());

  ctx.clock.instant = new Date('2026-10-20T08:00:00.000Z');
  const superAdminActor = await ctx.actor('admin');
  const auditorActor = await ctx.actor('admin');
  await ctx.fixtures.query('DELETE FROM user_admin_roles WHERE user_id = $1', [auditorActor.id]);
  await ctx.fixtures.query(
    `INSERT INTO user_admin_roles(user_id, role_id)
     VALUES ($1, '00000000-0000-4000-a000-000000000005')`,
    [auditorActor.id],
  );
  const studentActor = await ctx.actor('student');
  const mentorA = await ctx.actor('teacher');
  const mentorB = await ctx.actor('teacher');

  await ctx.fixtures.query(
    `UPDATE teacher_profiles
     SET profile_review_status = 'approved',
         is_listed_publicly = TRUE,
         default_meeting_url = 'https://meet.google.com/pg-rev-check'
     WHERE user_id = ANY($1::uuid[])`,
    [[mentorA.id, mentorB.id]],
  );

  const courseId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id, code, title, package_units, price_vnd, is_trial_eligible, active)
     VALUES ($1, $2, 'Review Fix Course', 4, 1600000, FALSE, TRUE)`,
    [courseId, `REV-${randomUUID().slice(0, 6)}`],
  );

  const superAdmin = await ctx.client(superAdminActor);
  const student = await ctx.client(studentActor);

  const enrollRes = await superAdmin.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: studentActor.id, course_id: courseId, mentor_id: mentorA.id },
    write(),
  );
  assert.equal(enrollRes.status, 201);
  const enrollmentId = valueId(enrollRes.body);
  const payRes = await superAdmin.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 1600000,
      credit_units: 4,
      method: 'bank_transfer',
      reference: `REV-PAY-${randomUUID().slice(0, 6)}`,
    },
    write(),
  );
  assert.equal(payRes.status, 201);
  const confirmPayRes = await superAdmin.request(
    'POST',
    `/api/v1/payment-records/${valueId(payRes.body)}/confirmations`,
    { version: 1, reason: 'Confirmed for review fix test' },
    write(),
  );
  assert.equal(confirmPayRes.status, 200);

  // 1) Student submits change_mentor while mentorB is listed, then mentorB is delisted -> approval MUST fail with 409 TEACHER_UNAVAILABLE
  const changeRes = await student.request(
    'POST',
    `/api/v1/enrollments/${enrollmentId}/change-requests`,
    { kind: 'change_mentor', requested_mentor_id: mentorB.id, reason: 'Muốn đổi sang giáo viên B' },
    write(),
  );
  assert.equal(changeRes.status, 201);
  const changeReqId = valueId(changeRes.body);

  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = FALSE WHERE user_id = $1',
    [mentorB.id],
  );

  const approveDelisted = await superAdmin.request(
    'POST',
    `/api/v1/admin/enrollment-change-requests/${changeReqId}/review`,
    { action: 'approve', version: 1 },
    write(),
  );
  assert.equal(approveDelisted.status, 409);
  assert.equal(objectBody(approveDelisted.body).code, 'TEACHER_UNAVAILABLE');

  // 2) Book a lesson, bind PCE curriculum_lesson + pending Stage 3 package, then admin reports teacher_no_show -> unbinds & rejects Stage 3
  const availId = randomUUID();
  const lessonStart = new Date('2026-10-22T09:00:00.000Z');
  const lessonEnd = new Date('2026-10-22T10:00:00.000Z');
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id, teacher_id, starts_at, ends_at) VALUES ($1, $2, $3, $4)`,
    [availId, mentorA.id, lessonStart, lessonEnd],
  );
  const bookRes = await student.request(
    'POST',
    '/api/v1/lessons',
    { enrollment_id: enrollmentId, availability_id: availId, starts_at: lessonStart.toISOString() },
    write(),
  );
  assert.equal(bookRes.status, 201);
  const lessonId = valueId(bookRes.body);

  const fwId = randomUUID();
  const modId = randomUUID();
  const currLessonId = randomUUID();
  const pkgId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO curriculum_frameworks(id, student_id, enrollment_id, assessment_mode, status, entry_cefr, target_cefr, learner_profile_json, roadmap_json, validation_report_json, provenance)
     VALUES ($1, $2, $3, 'quick', 'active', 'A2', 'B1', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, 'deterministic_fallback')`,
    [fwId, studentActor.id, enrollmentId],
  );
  await ctx.fixtures.query(
    `INSERT INTO curriculum_modules(id, framework_id, module_index, title, target_cefr, status)
     VALUES ($1, $2, 1, 'Module 1', 'B1', 'approved')`,
    [modId, fwId],
  );
  await ctx.fixtures.query(
    `INSERT INTO curriculum_lessons(id, module_id, lesson_index, booked_lesson_id, title, plan_json, status)
     VALUES ($1, $2, 1, $3, 'Lesson 1', '{}'::jsonb, 'approved')`,
    [currLessonId, modId, lessonId],
  );
  await ctx.fixtures.query(
    `INSERT INTO learning_packages(id, student_id, enrollment_id, framework_id, module_id, lesson_id, booked_lesson_id, stage, package_type, title, content_json, provenance, validation_report_json, review_status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'stage_3_pre_lesson', 'lesson_plan', 'Pre-lesson', '{}'::jsonb, 'deterministic_fallback', '{}'::jsonb, 'pending_review')`,
    [pkgId, studentActor.id, enrollmentId, fwId, modId, currLessonId, lessonId],
  );

  // Move clock past starts_at + grace and mark teacher_no_show as admin (re-login after 2-day clock jump)
  ctx.clock.instant = new Date('2026-10-22T09:30:00.000Z');
  const superAdminLater = await ctx.client(superAdminActor);
  const auditorLater = await ctx.client(auditorActor);
  const noShowRes = await superAdminLater.request(
    'POST',
    `/api/v1/lessons/${lessonId}/teacher-no-show`,
    { reason: 'Giáo viên không vào lớp', version: 1 },
    write(),
  );
  assert.equal(noShowRes.status, 200, JSON.stringify(noShowRes.body));

  const clAfterNoShow = (
    await ctx.fixtures.query<{ booked_lesson_id: string | null }>(
      'SELECT booked_lesson_id FROM curriculum_lessons WHERE id = $1',
      [currLessonId],
    )
  ).rows[0];
  assert.equal(clAfterNoShow?.booked_lesson_id, null);

  const pkgAfterNoShow = (
    await ctx.fixtures.query<{ review_status: string }>(
      'SELECT review_status FROM learning_packages WHERE id = $1',
      [pkgId],
    )
  ).rows[0];
  assert.equal(pkgAfterNoShow?.review_status, 'rejected');

  // 3) Broadcast to 'all' -> auditor's GET /api/v1/notifications resolves action_url to '/admin/thong-bao' (NOT 403 '/admin/thong-bao/gui-hang-loat')
  const broadcastRes = await superAdminLater.request(
    'POST',
    '/api/v1/admin/broadcasts',
    {
      target_audience: 'all',
      title: 'Thông báo bảo trì',
      body: 'Hệ thống cập nhật cuối tuần.',
      send_email: false,
    },
    write(),
  );
  assert.equal(broadcastRes.status, 201);

  const auditorNotifs = await auditorLater.request('GET', '/api/v1/notifications?limit=20');
  assert.equal(auditorNotifs.status, 200);
  const items = (objectBody(auditorNotifs.body).items ?? []) as Array<{
    title: string;
    action_url: string | null;
  }>;
  const broadcastItem = items.find((i) => i.title === 'Thông báo bảo trì');
  assert.ok(broadcastItem, 'Auditor must receive broadcast notification');
  assert.equal(broadcastItem.action_url, '/admin/thong-bao');
});
