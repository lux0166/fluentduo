import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { objectBody, testApp, valueId } from '../helpers/test-app';

const write = () => ({ 'idempotency-key': randomUUID() });

test('enrollment change requests handle mentor change (with chat sync), pause (blocking booking), resume, and rejection', async (t) => {
  const ctx = await testApp();
  t.after(() => ctx.close());

  const adminActor = await ctx.actor('admin');
  const studentActor = await ctx.actor('student');
  const otherStudentActor = await ctx.actor('student');
  const mentorA = await ctx.actor('teacher');
  const mentorB = await ctx.actor('teacher');

  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = ANY($1::uuid[])',
    [[mentorA.id, mentorB.id]],
  );

  const admin = await ctx.client(adminActor);
  const student = await ctx.client(studentActor);
  const otherStudent = await ctx.client(otherStudentActor);
  const mentorAClient = await ctx.client(mentorA);
  const mentorBClient = await ctx.client(mentorB);

  const courseId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id,code,title,package_units,price_vnd,onboarding_policy)
     VALUES($1,$2,'IELTS 1-1',6,1800000,'flexible')`,
    [courseId, 'ECR-' + randomUUID().slice(0, 6)],
  );

  const enrollRes = await admin.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: studentActor.id, mentor_id: mentorA.id, course_id: courseId },
    write(),
  );
  assert.equal(enrollRes.status, 201);
  const enrollmentId = valueId(enrollRes.body);

  // Confirm 6 credits
  const payRes = await admin.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 1800000,
      credit_units: 6,
      method: 'bank_transfer',
      reference: 'REF-' + randomUUID().slice(0, 8),
    },
    write(),
  );
  assert.equal(payRes.status, 201);
  const confirmRes = await admin.request(
    'POST',
    `/api/v1/payment-records/${valueId(payRes.body)}/confirmations`,
    { version: 1, reason: 'Confirmed' },
    write(),
  );
  assert.equal(confirmRes.status, 200);

  // Student opens chat thread with mentorA and sends a message
  const threadsRes = await student.request('GET', '/api/v1/chat/threads');
  assert.equal(threadsRes.status, 200);
  const thread = (objectBody(threadsRes.body).items as Array<Record<string, unknown>>).find(
    (item) => item.enrollment_id === enrollmentId,
  );
  assert.ok(thread, 'Expected chat thread for enrollment');
  const threadId = String(thread.id);

  const msgRes = await student.request(
    'POST',
    `/api/v1/chat/threads/${threadId}/messages`,
    { body: 'Chào thầy A trước khi đổi GV' },
    write(),
  );
  assert.equal(msgRes.status, 201);

  // Non-owner / non-student access controls -> 404 on student endpoints, 403 on admin endpoints
  const changePath = `/api/v1/enrollments/${enrollmentId}/change-requests`;
  const adminListPath = '/api/v1/admin/enrollment-change-requests';

  assert.equal(
    (
      await otherStudent.request(
        'POST',
        changePath,
        {
          kind: 'change_mentor',
          requested_mentor_id: mentorB.id,
          reason: 'Not my enrollment',
        },
        write(),
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await mentorAClient.request(
        'POST',
        changePath,
        {
          kind: 'pause',
          reason: 'Teacher cannot create',
        },
        write(),
      )
    ).status,
    404,
  );
  assert.equal((await otherStudent.request('GET', changePath)).status, 404);
  assert.equal((await mentorAClient.request('GET', changePath)).status, 404);
  assert.equal((await student.request('GET', adminListPath)).status, 403);

  // 1. Student creates change_mentor request (idempotent)
  const mentorKey = write();
  const mentorReqPayload = {
    kind: 'change_mentor',
    requested_mentor_id: mentorB.id,
    reason: 'Lịch của giáo viên B phù hợp hơn vào buổi tối.',
  };
  const createdMentorReq = await student.request('POST', changePath, mentorReqPayload, mentorKey);
  assert.equal(createdMentorReq.status, 201, JSON.stringify(createdMentorReq.body));
  const mentorReq = objectBody(createdMentorReq.body);
  assert.equal(mentorReq.status, 'pending');
  assert.equal(mentorReq.kind, 'change_mentor');
  assert.equal(mentorReq.requested_mentor_id, mentorB.id);

  // Idempotent replay
  assert.deepEqual(
    (await student.request('POST', changePath, mentorReqPayload, mentorKey)).body,
    createdMentorReq.body,
  );

  // Duplicate pending change_mentor -> 409
  const dupMentorReq = await student.request('POST', changePath, mentorReqPayload, write());
  assert.equal(dupMentorReq.status, 409);

  // Student & Admin can list requests
  const studentList = await student.request('GET', changePath);
  assert.equal(studentList.status, 200);
  assert.equal((objectBody(studentList.body).items as unknown[]).length, 1);

  const adminList = await admin.request('GET', `${adminListPath}?status=pending`);
  assert.equal(adminList.status, 200);
  assert.ok(
    (objectBody(adminList.body).items as Array<Record<string, unknown>>).some(
      (item) => item.id === mentorReq.id,
    ),
  );

  // Student cannot review
  assert.equal(
    (
      await student.request(
        'POST',
        `${adminListPath}/${mentorReq.id}/review`,
        { action: 'approve', version: 1 },
        write(),
      )
    ).status,
    403,
  );

  // 2. Admin approves change_mentor -> updates enrollments.mentor_id & chat_threads.teacher_id
  const approveMentor = await admin.request(
    'POST',
    `${adminListPath}/${mentorReq.id}/review`,
    { action: 'approve', version: 1, admin_note: 'Đã duyệt đổi giáo viên' },
    write(),
  );
  assert.equal(approveMentor.status, 200, JSON.stringify(approveMentor.body));
  assert.equal(objectBody(approveMentor.body).status, 'approved');
  assert.equal(objectBody(approveMentor.body).version, 2);

  // Stale version fails 409
  assert.equal(
    (
      await admin.request(
        'POST',
        `${adminListPath}/${mentorReq.id}/review`,
        { action: 'reject', version: 1, admin_note: 'Late' },
        write(),
      )
    ).status,
    409,
  );

  const updatedEnrollment = objectBody(
    (await student.request('GET', `/api/v1/enrollments/${enrollmentId}`)).body,
  );
  assert.equal(updatedEnrollment.mentor_id, mentorB.id);

  // Chat thread moved to mentorB and preserves message history
  const mentorBThreads = await mentorBClient.request('GET', '/api/v1/chat/threads');
  assert.equal(mentorBThreads.status, 200);
  const movedThread = (
    objectBody(mentorBThreads.body).items as Array<Record<string, unknown>>
  ).find((item) => item.enrollment_id === enrollmentId);
  assert.ok(movedThread, 'Expected mentorB to see the migrated chat thread');
  assert.equal(movedThread.id, threadId);
  assert.equal(movedThread.teacher_id, mentorB.id);

  const mentorAThreads = await mentorAClient.request('GET', '/api/v1/chat/threads');
  assert.equal(
    (objectBody(mentorAThreads.body).items as Array<Record<string, unknown>>).some(
      (item) => item.id === threadId,
    ),
    false,
  );

  // Verify student received notification & email outbox entry
  const notifRes = await student.request('GET', '/api/v1/notifications');
  assert.equal(notifRes.status, 200);
  const notifs = objectBody(notifRes.body).items as Array<Record<string, unknown>>;
  assert.ok(notifs.some((n) => String(n.title).includes('đổi giáo viên')));
  const outboxRows = (
    await ctx.fixtures.query(
      `SELECT template_key FROM email_outbox WHERE user_id=$1 ORDER BY created_at DESC`,
      [studentActor.id],
    )
  ).rows;
  assert.ok(outboxRows.some((r) => r.template_key === 'enrollment_change.approved'));

  // Create availability for mentorB so we can test booking before/during/after pause
  const start1 = new Date(ctx.clock.now().getTime() + 24 * 60 * 60 * 1000);
  const start2 = new Date(ctx.clock.now().getTime() + 48 * 60 * 60 * 1000);
  const availId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)`,
    [availId, mentorB.id, start1, new Date(start2.getTime() + 60 * 60 * 1000)],
  );

  // 3. Reject flow check
  const rejectedPauseCreate = await student.request(
    'POST',
    changePath,
    { kind: 'pause', reason: 'Xin bảo lưu thử nghiệm để bị từ chối' },
    write(),
  );
  assert.equal(rejectedPauseCreate.status, 201);
  const rejectedPause = await admin.request(
    'POST',
    `${adminListPath}/${valueId(rejectedPauseCreate.body)}/review`,
    { action: 'reject', version: 1, admin_note: 'Vui lòng hoàn thành tuần này' },
    write(),
  );
  assert.equal(rejectedPause.status, 200);
  assert.equal(objectBody(rejectedPause.body).status, 'rejected');

  // 4. Approve pause -> enrollment becomes paused and blocks booking
  const pauseCreate = await student.request(
    'POST',
    changePath,
    { kind: 'pause', pause_until: '2026-11-15', reason: 'Bận công tác 2 tuần cần bảo lưu' },
    write(),
  );
  assert.equal(pauseCreate.status, 201);
  const pauseApprove = await admin.request(
    'POST',
    `${adminListPath}/${valueId(pauseCreate.body)}/review`,
    { action: 'approve', version: 1, admin_note: 'Chấp thuận bảo lưu' },
    write(),
  );
  assert.equal(pauseApprove.status, 200);
  assert.equal(objectBody(pauseApprove.body).status, 'approved');

  const pausedEnrollment = objectBody(
    (await student.request('GET', `/api/v1/enrollments/${enrollmentId}`)).body,
  );
  assert.equal(pausedEnrollment.status, 'paused');

  const blockedBooking = await student.request(
    'POST',
    '/api/v1/lessons',
    { enrollment_id: enrollmentId, availability_id: availId, starts_at: start1.toISOString() },
    write(),
  );
  assert.equal(blockedBooking.status, 409);
  assert.equal(objectBody(blockedBooking.body).code, 'INVALID_STATE');

  // 5. Approve resume -> enrollment becomes active and re-enables booking
  const resumeCreate = await student.request(
    'POST',
    changePath,
    { kind: 'resume', reason: 'Đã sắp xếp xong thời gian học lại' },
    write(),
  );
  assert.equal(resumeCreate.status, 201);
  const resumeApprove = await admin.request(
    'POST',
    `${adminListPath}/${valueId(resumeCreate.body)}/review`,
    { action: 'approve', version: 1, admin_note: 'Chào mừng quay lại' },
    write(),
  );
  assert.equal(resumeApprove.status, 200);

  const resumedEnrollment = objectBody(
    (await student.request('GET', `/api/v1/enrollments/${enrollmentId}`)).body,
  );
  assert.equal(resumedEnrollment.status, 'active');

  const allowedBooking = await student.request(
    'POST',
    '/api/v1/lessons',
    { enrollment_id: enrollmentId, availability_id: availId, starts_at: start2.toISOString() },
    write(),
  );
  assert.equal(allowedBooking.status, 201, JSON.stringify(allowedBooking.body));
});
