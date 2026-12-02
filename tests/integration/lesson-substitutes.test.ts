import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { objectBody, testApp } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

test('F10: substitute request lifecycle (create -> claim -> conflict check -> admin approve/reject)', async () => {
  ctx.clock.instant = new Date('2026-08-01T00:00:00Z');
  const admin = await ctx.actor('admin');
  const teacherA = await ctx.actor('teacher');
  const teacherB = await ctx.actor('teacher');
  const teacherBusy = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const otherStudent = await ctx.actor('student');

  const a = await ctx.client(admin);
  const tA = await ctx.client(teacherA);
  const tB = await ctx.client(teacherB);
  const tBusy = await ctx.client(teacherBusy);
  const s = await ctx.client(student);
  const sOther = await ctx.client(otherStudent);

  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: `SUB-${randomUUID().slice(0, 6)}`,
    title: 'Substitute Test Course',
    package_units: 4,
    price_vnd: 800_000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201);
  const courseId = String(objectBody(courseRes.body).id);

  const enrRes = await a.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: student.id, mentor_id: teacherA.id, course_id: courseId },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrRes.status, 201);
  const enrId = String(objectBody(enrRes.body).id);

  const payRes = await a.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrId,
      amount_vnd: 800_000,
      credit_units: 4,
      method: 'cash',
      reference: `SUB-PAY-${randomUUID()}`,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  const confirmPay1 = await a.request(
    'POST',
    `/api/v1/payment-records/${String(objectBody(payRes.body).id)}/confirmations`,
    { version: 1, reason: 'Confirm test payment' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confirmPay1.status, 200);

  // Other enrollment so teacherBusy can have an overlapping lesson at 2026-08-05T09:00:00Z
  const enrBusyRes = await a.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: otherStudent.id, mentor_id: teacherBusy.id, course_id: courseId },
    { 'Idempotency-Key': randomUUID() },
  );
  const enrBusyId = String(objectBody(enrBusyRes.body).id);
  const payBusyRes = await a.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrBusyId,
      amount_vnd: 800_000,
      credit_units: 4,
      method: 'cash',
      reference: `SUB-PAY-BUSY-${randomUUID()}`,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payBusyRes.status, 201);
  const confirmPay2 = await a.request(
    'POST',
    `/api/v1/payment-records/${String(objectBody(payBusyRes.body).id)}/confirmations`,
    { version: 1, reason: 'Confirm test payment' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confirmPay2.status, 200);

  const availA = await tA.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacherA.id,
    starts_at: '2026-08-05T09:00:00.000Z',
    ends_at: '2026-08-05T11:00:00.000Z',
  });
  const availBusy = await tBusy.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacherBusy.id,
    starts_at: '2026-08-05T09:00:00.000Z',
    ends_at: '2026-08-05T10:00:00.000Z',
  });

  const lesson1Res = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrId,
      availability_id: objectBody(availA.body).id,
      starts_at: '2026-08-05T09:00:00.000Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(lesson1Res.status, 201);
  const lesson1Id = String(objectBody(lesson1Res.body).id);

  const lesson2Res = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrId,
      availability_id: objectBody(availA.body).id,
      starts_at: '2026-08-05T10:00:00.000Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(lesson2Res.status, 201);
  const lesson2Id = String(objectBody(lesson2Res.body).id);

  // teacherBusy has an overlapping lesson at 09:00-10:00Z
  await sOther.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrBusyId,
      availability_id: objectBody(availBusy.body).id,
      starts_at: '2026-08-05T09:00:00.000Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );

  // Student cannot create substitute request -> 403
  const studentSubRes = await s.request(
    'POST',
    `/api/v1/lessons/${lesson1Id}/substitute-requests`,
    { reason: 'Student cannot request sub' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(studentSubRes.status, 403);

  // Teacher A creates substitute request for lesson1
  const createSub1 = await tA.request(
    'POST',
    `/api/v1/lessons/${lesson1Id}/substitute-requests`,
    { reason: 'Có việc gia đình đột xuất' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(createSub1.status, 201, JSON.stringify(createSub1.body));
  const sub1 = objectBody(createSub1.body);
  assert.equal(sub1.status, 'open');

  // Duplicate active substitute request for same lesson -> 409
  const dupSub1 = await tA.request(
    'POST',
    `/api/v1/lessons/${lesson1Id}/substitute-requests`,
    { reason: 'Duplicate request' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(dupSub1.status, 409);

  // Teacher B lists open substitute requests
  const listForB = await tB.request('GET', '/api/v1/substitute-requests?status=open');
  assert.equal(listForB.status, 200);
  const openItems = z
    .object({ items: z.array(z.object({ id: z.string(), status: z.string() })) })
    .parse(listForB.body).items;
  assert.ok(openItems.some((item) => item.id === sub1.id));

  // teacherBusy tries to claim lesson1 at 09:00 -> 409 SLOT_CONFLICT
  const busyClaim = await tBusy.request(
    'POST',
    `/api/v1/substitute-requests/${sub1.id}/claim`,
    { version: sub1.version },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(busyClaim.status, 409, JSON.stringify(busyClaim.body));

  // teacherA cannot claim own request -> 422
  const selfClaim = await tA.request(
    'POST',
    `/api/v1/substitute-requests/${sub1.id}/claim`,
    { version: sub1.version },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(selfClaim.status, 422);

  // teacherB claims lesson1
  const claimB = await tB.request(
    'POST',
    `/api/v1/substitute-requests/${sub1.id}/claim`,
    { version: sub1.version },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(claimB.status, 200, JSON.stringify(claimB.body));
  const claimedSub1 = objectBody(claimB.body);
  assert.equal(claimedSub1.status, 'accepted_by_teacher');
  assert.equal(claimedSub1.candidate_teacher_id, teacherB.id);

  // Admin approves substitute request -> lesson1 transfers to teacherB
  const approveRes = await a.request(
    'POST',
    `/api/v1/admin/substitute-requests/${sub1.id}/approve`,
    { version: claimedSub1.version, review_note: 'Approved by ops' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(approveRes.status, 200, JSON.stringify(approveRes.body));
  assert.equal(objectBody(approveRes.body).status, 'approved');

  // Verify lesson1 now belongs to teacherB in GET /lessons/:id
  const lessonAfter = objectBody((await tB.request('GET', `/api/v1/lessons/${lesson1Id}`)).body);
  assert.equal(lessonAfter.teacher_id, teacherB.id);
  // Original teacherA can no longer manage/edit meeting link on lesson1 (even though mentor can read with meeting_url=null)
  const tAMeetingRes = await tA.request('PATCH', `/api/v1/lessons/${lesson1Id}/meeting-link`, {
    meeting_url: 'https://meet.google.com/abc-defg-hij',
    version: lessonAfter.version,
  });
  assert.equal(tAMeetingRes.status, 404);

  // Create substitute request for lesson2 and reject by admin
  const createSub2 = await tA.request(
    'POST',
    `/api/v1/lessons/${lesson2Id}/substitute-requests`,
    { reason: 'Xin nghỉ buổi 2' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(createSub2.status, 201);
  const sub2 = objectBody(createSub2.body);
  const rejectRes = await a.request(
    'POST',
    `/api/v1/admin/substitute-requests/${sub2.id}/reject`,
    { version: sub2.version, review_note: 'Không đủ điều kiện dạy thay' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(rejectRes.status, 200, JSON.stringify(rejectRes.body));
  assert.equal(objectBody(rejectRes.body).status, 'rejected');
});
