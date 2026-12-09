import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { EmailOutboxService } from '../../apps/api/src/modules/notifications/email-outbox.service';
import { EmailOutboxRepository } from '../../apps/api/src/modules/notifications/infrastructure/email-outbox.repository';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import { testApp, objectBody, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

const notificationListSchema = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      lesson_id: z.uuid().nullable(),
      title: z.string(),
      body: z.string(),
      status: z.enum(['pending', 'delivered', 'read', 'cancelled']),
      delivered_at: z.string().nullable(),
    }),
  ),
  next_cursor: z.string().nullable(),
});

async function allNotifications(client: Awaited<ReturnType<typeof ctx.client>>) {
  const items: z.infer<typeof notificationListSchema>['items'] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 10; i++) {
    const path = cursor
      ? `/api/v1/notifications?limit=20&cursor=${encodeURIComponent(cursor)}`
      : '/api/v1/notifications?limit=20';
    const res = await client.request('GET', path);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const parsed = notificationListSchema.parse(res.body);
    items.push(...parsed.items);
    cursor = parsed.next_cursor;
    if (!cursor) break;
  }
  return items;
}

async function submitPublicAdmission(email: string, idempotencyKey: string) {
  const csrfRes = await fetch(`${ctx.base}/api/v1/auth/csrf`, {
    headers: { Origin: ctx.config.env.APP_ORIGIN },
  });
  assert.equal(csrfRes.status, 200);
  const csrfBody = (await csrfRes.json()) as { csrf_token: string };
  const cookie = csrfRes.headers
    .getSetCookie()
    .find((v) => v.startsWith('prelogin_csrf='))
    ?.split(';')[0];
  assert.ok(cookie);
  return fetch(`${ctx.base}/api/v1/admissions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: ctx.config.env.APP_ORIGIN,
      cookie,
      'x-csrf-token': csrfBody.csrf_token,
      'idempotency-key': idempotencyKey,
    },
    body: JSON.stringify({
      kind: 'student',
      display_name: 'Applicant Notification Check',
      email,
      motivation: 'Chuẩn bị giao tiếp tiếng Anh cho công việc.',
      availability: 'Tối thứ 3 và thứ 5.',
      consent: true,
    }),
  });
}

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

test('instant cross-role notifications fire across admission, billing, scheduling, learning, and refund workflows', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const suffix = randomUUID().slice(0, 8);
  const activeAdmin: Actor = await ctx.actor('admin');
  const blockedAdmin: Actor = await ctx.actor('admin');
  await ctx.fixtures.query("UPDATE users SET status='blocked' WHERE id=$1", [blockedAdmin.id]);
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');

  const a = await ctx.client(activeAdmin);
  let t = await ctx.client(teacher);
  let s = await ctx.client(student);

  // 1. Public admission notifies active admins only once per submission (replay does not duplicate)
  const admKey = randomUUID();
  const admEmail = `notif-adm-${suffix}@example.invalid`;
  const admRes1 = await submitPublicAdmission(admEmail, admKey);
  assert.equal(admRes1.status, 201);
  const receiptCode = ((await admRes1.json()) as { receipt_code: string }).receipt_code;
  const admReplay = await submitPublicAdmission(admEmail, admKey);
  assert.equal(admReplay.status, 201);

  const adminNotifsAfterAdmission = await allNotifications(a);
  assert.equal(
    adminNotifsAfterAdmission.filter((n) => n.title === 'Hồ sơ đăng ký học viên mới').length,
    1,
  );
  const blockedRows = await ctx.fixtures.query(
    'SELECT id FROM notifications WHERE user_id=$1 AND dedupe_key LIKE $2',
    [blockedAdmin.id, `admission:${receiptCode}:%`],
  );
  assert.equal(blockedRows.rowCount, 0);

  // 2. Course, enrollment, and confirmed payment notify student
  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: `NOTIF-${suffix}`,
    title: 'Cross-role Notifications Course',
    package_units: 6,
    price_vnd: 1_800_000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201);
  const enrollRes = await a.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: student.id,
      mentor_id: teacher.id,
      course_id: valueId(courseRes.body),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollRes.status, 201);
  const enrollmentId = valueId(enrollRes.body);

  const payRes = await a.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 1_800_000,
      credit_units: 6,
      method: 'cash',
      reference: `PAY-${suffix}`,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  const payment = objectBody(payRes.body);
  assert.equal(
    (
      await a.request(
        'POST',
        `/api/v1/payment-records/${payment.id}/confirmations`,
        { version: payment.version, reason: 'Confirmed cash payment' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  let studentNotifs = await allNotifications(s);
  assert.ok(
    studentNotifs.some((n) => n.title === 'Đã xác nhận học phí' && n.status === 'delivered'),
  );

  // 3. Availabilities + Student book + Reschedule + Cancel + Weekly series + Meeting + Complete
  const slot1 = valueId(
    (
      await t.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: teacher.id,
        starts_at: '2026-10-25T08:00:00Z',
        ends_at: '2026-10-25T10:00:00Z',
      })
    ).body,
  );
  const slot2 = valueId(
    (
      await t.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: teacher.id,
        starts_at: '2026-10-26T08:00:00Z',
        ends_at: '2026-10-26T10:00:00Z',
      })
    ).body,
  );
  const seriesW1 = valueId(
    (
      await t.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: teacher.id,
        starts_at: '2026-10-27T09:00:00Z',
        ends_at: '2026-10-27T11:00:00Z',
      })
    ).body,
  );
  const seriesW2 = valueId(
    (
      await t.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: teacher.id,
        starts_at: '2026-11-03T09:00:00Z',
        ends_at: '2026-11-03T11:00:00Z',
      })
    ).body,
  );

  // Student books lesson 1 -> teacher notified
  const book1 = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: slot1,
      starts_at: '2026-10-25T08:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(book1.status, 201);
  const lesson1Id = valueId(book1.body);

  // Student reschedules lesson 1 -> teacher notified
  const reschedRes = await s.request(
    'POST',
    `/api/v1/lessons/${lesson1Id}/reschedules`,
    {
      availability_id: slot2,
      starts_at: '2026-10-26T08:00:00Z',
      version: 1,
      reason: 'Need next day slot',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(reschedRes.status, 201);
  const lesson2Id = valueId(reschedRes.body);

  // Admin books weekly series -> BOTH student & teacher notified
  const seriesRes = await a.request(
    'POST',
    '/api/v1/lesson-series',
    {
      enrollment_id: enrollmentId,
      teacher_id: teacher.id,
      anchor_starts_at: '2026-10-27T09:00:00Z',
      weeks_requested: 2,
      items: [
        { week_index: 1, availability_id: seriesW1, starts_at: '2026-10-27T09:00:00Z' },
        { week_index: 2, availability_id: seriesW2, starts_at: '2026-11-03T09:00:00Z' },
      ],
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(seriesRes.status, 201, JSON.stringify(seriesRes.body));

  // Teacher updates meeting link and cancels later, or completes lesson2 after clock advance
  assert.equal(
    (
      await t.request('PATCH', `/api/v1/lessons/${lesson2Id}/meeting-link`, {
        version: 1,
        meeting_url: 'https://meet.google.com/abc-defg-hij',
      })
    ).status,
    200,
  );
  ctx.clock.instant = new Date('2026-10-26T10:00:00Z');
  t = await ctx.client(teacher);
  s = await ctx.client(student);
  const aAfterClock = await ctx.client(activeAdmin);
  assert.equal(
    (
      await t.request(
        'POST',
        `/api/v1/lessons/${lesson2Id}/completions`,
        { version: 2, attendance: 'attended', summary: 'Completed lesson 2' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  // Student cancels week 1 series lesson -> teacher notified
  const seriesLessons = (objectBody(seriesRes.body).lessons as Array<{ id: string }>) ?? [];
  const cancelTargetId = seriesLessons[0]?.id ?? '';
  assert.ok(cancelTargetId);
  assert.equal(
    (
      await s.request(
        'POST',
        `/api/v1/lessons/${cancelTargetId}/cancellations`,
        { version: 1, reason: 'Schedule conflict', accept_late_charge: true },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  const teacherNotifsMid = await allNotifications(t);
  for (const expectedTitle of [
    'Buổi học mới đã được đặt',
    'Buổi học đã được đổi lịch',
    'Chuỗi buổi học hàng tuần mới',
    'Buổi học đã bị hủy',
  ]) {
    assert.ok(
      teacherNotifsMid.some((n) => n.title === expectedTitle),
      `Teacher missing notification: ${expectedTitle}`,
    );
  }

  // 4. Learning notifications: Plan publish, Assessment publish, Assignment create/submit/review/revision
  const planRes = await t.request('POST', `/api/v1/enrollments/${enrollmentId}/learning-plans`, {
    goal: 'Improve business speaking fluency',
    items: [
      {
        skill: 'speaking',
        objective: 'Present project updates concisely',
        target_score: 75,
        target_date: '2026-12-01',
      },
    ],
    base_plan_id: null,
    base_version: 0,
  });
  assert.equal(planRes.status, 201);
  assert.equal(
    (
      await t.request(
        'POST',
        `/api/v1/learning-plans/${valueId(planRes.body)}/publications`,
        { version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  const assessRes = await t.request('POST', '/api/v1/assessments', {
    enrollment_id: enrollmentId,
    lesson_id: lesson2Id,
    rubric_version: 'internal-v1',
    scores: ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
      skill,
      score: 65,
      rationale: 'Solid progress',
    })),
    comment: 'Good baseline progress',
  });
  assert.equal(assessRes.status, 201);
  assert.equal(
    (
      await t.request(
        'POST',
        `/api/v1/assessments/${valueId(assessRes.body)}/publications`,
        { version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  const assignRes = await t.request('POST', '/api/v1/assignments', {
    enrollment_id: enrollmentId,
    lesson_id: lesson2Id,
    title: 'Write executive summary',
    instructions: 'Summarize our discussion in 5 sentences.',
    due_at: '2026-11-10T00:00:00Z',
  });
  assert.equal(assignRes.status, 201);
  const assignId = valueId(assignRes.body);

  const subRes = await s.request('PUT', `/api/v1/assignments/${assignId}/submission`, {
    answer_text: 'Executive summary draft one.',
    answer_url: null,
    version: 0,
  });
  assert.equal(subRes.status, 201);
  const submissionId = valueId(subRes.body);

  assert.equal(
    (
      await t.request('POST', `/api/v1/submissions/${submissionId}/reviews`, {
        score: 80,
        feedback: 'Well structured.',
        version: 1,
      })
    ).status,
    200,
  );

  assert.equal(
    (
      await t.request(
        'POST',
        `/api/v1/submissions/${submissionId}/revision-requests`,
        {
          version: 2,
          instructions: 'Add measurable outcomes.',
          due_at: '2026-11-12T00:00:00Z',
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    201,
  );

  // 5. Refunds: student request -> admin notified; approve + settle -> student notified; reject -> student notified
  const ref1Res = await s.request(
    'POST',
    '/api/v1/refund-requests',
    {
      enrollment_id: enrollmentId,
      units: 1,
      reason: 'Request first refund',
      bank_name: 'Vietcombank',
      bank_account_number: '0123456789',
      bank_account_holder: 'NOTIF STUDENT',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(ref1Res.status, 201);
  const ref1Id = valueId(ref1Res.body);
  assert.equal(
    (
      await aAfterClock.request(
        'POST',
        `/api/v1/refund-requests/${ref1Id}/approvals`,
        { version: 1, reason: 'Approved' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await aAfterClock.request(
        'POST',
        `/api/v1/refund-requests/${ref1Id}/settlements`,
        { version: 2, payout_reference: `TX-${suffix}`, reason: 'Bank transfer sent' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  const ref2Res = await s.request(
    'POST',
    '/api/v1/refund-requests',
    {
      enrollment_id: enrollmentId,
      units: 1,
      reason: 'Request second refund',
      bank_name: 'Vietcombank',
      bank_account_number: '0123456789',
      bank_account_holder: 'NOTIF STUDENT',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(ref2Res.status, 201);
  const ref2Id = valueId(ref2Res.body);
  assert.equal(
    (
      await aAfterClock.request(
        'POST',
        `/api/v1/refund-requests/${ref2Id}/rejections`,
        { version: 1, reason: 'Out of policy' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  studentNotifs = await allNotifications(s);
  const teacherNotifs = await allNotifications(t);
  const adminNotifs = await allNotifications(aAfterClock);

  assert.ok(teacherNotifs.some((n) => n.title === 'Học viên đã nộp bài tập'));
  assert.ok(adminNotifs.some((n) => n.title === 'Yêu cầu hoàn buổi mới'));
  for (const expectedTitle of [
    'Đã xác nhận học phí',
    'Chuỗi buổi học hàng tuần mới',
    'Đã cập nhật liên kết buổi học',
    'Buổi học đã hoàn thành',
    'Lộ trình học mới đã được công bố',
    'Kết quả đánh giá năng lực mới',
    'Bài tập mới được giao',
    'Bài tập đã được chấm điểm',
    'Giáo viên yêu cầu sửa bài tập',
    'Yêu cầu hoàn buổi đã được duyệt',
    'Đã hoàn tiền thành công',
    'Yêu cầu hoàn buổi bị từ chối',
  ]) {
    assert.ok(
      studentNotifs.some((n) => n.title === expectedTitle),
      `Student missing notification: ${expectedTitle}`,
    );
  }
});

test('GET /api/v1/lessons/:id returns accurate has_notes and hides has_feedback from teachers', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const suffix = randomUUID().slice(0, 8);
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  let a = await ctx.client(admin);
  let t = await ctx.client(teacher);
  let s = await ctx.client(student);

  const courseId = valueId(
    (
      await a.request('POST', '/api/v1/courses', {
        code: `FLAGS-${suffix}`,
        title: 'Lesson Flags Course',
        package_units: 2,
        price_vnd: 600_000,
        onboarding_policy: 'flexible',
      })
    ).body,
  );
  const enrollmentId = valueId(
    (
      await a.request(
        'POST',
        '/api/v1/enrollments',
        { student_id: student.id, mentor_id: teacher.id, course_id: courseId },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  const pay = objectBody(
    (
      await a.request(
        'POST',
        '/api/v1/payment-records',
        {
          enrollment_id: enrollmentId,
          amount_vnd: 600_000,
          credit_units: 2,
          method: 'cash',
          reference: `FLG-${suffix}`,
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  assert.equal(
    (
      await a.request(
        'POST',
        `/api/v1/payment-records/${pay.id}/confirmations`,
        { version: pay.version, reason: 'Confirmed' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  const availId = valueId(
    (
      await t.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: teacher.id,
        starts_at: '2026-10-25T05:00:00Z',
        ends_at: '2026-10-25T07:00:00Z',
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
          availability_id: availId,
          starts_at: '2026-10-25T05:00:00Z',
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );

  // Before notes or feedback
  const s1 = objectBody((await s.request('GET', `/api/v1/lessons/${lessonId}`)).body);
  const a1 = objectBody((await a.request('GET', `/api/v1/lessons/${lessonId}`)).body);
  const t1 = objectBody((await t.request('GET', `/api/v1/lessons/${lessonId}`)).body);
  assert.equal(s1.has_notes, false);
  assert.equal(s1.has_feedback, false);
  assert.equal(a1.has_notes, false);
  assert.equal(a1.has_feedback, false);
  assert.equal(t1.has_notes, false);
  assert.equal('has_feedback' in t1, false);

  // Teacher saves notes -> has_notes becomes true for all; has_feedback stays false/omitted
  assert.equal(
    (
      await t.request('PUT', `/api/v1/lessons/${lessonId}/notes`, {
        summary: 'Detailed initial notes',
        strengths: 'Clear pronunciation',
        improvements: 'Articles',
        version: 0,
      })
    ).status,
    200,
  );
  const s2 = objectBody((await s.request('GET', `/api/v1/lessons/${lessonId}`)).body);
  const t2 = objectBody((await t.request('GET', `/api/v1/lessons/${lessonId}`)).body);
  assert.equal(s2.has_notes, true);
  assert.equal(s2.has_feedback, false);
  assert.equal(t2.has_notes, true);
  assert.equal('has_feedback' in t2, false);

  // Complete lesson + student submits feedback -> has_feedback flips true for student/admin, still omitted for teacher
  ctx.clock.instant = new Date('2026-10-25T07:00:00Z');
  a = await ctx.client(admin);
  t = await ctx.client(teacher);
  s = await ctx.client(student);
  assert.equal(
    (
      await t.request(
        'POST',
        `/api/v1/lessons/${lessonId}/completions`,
        { version: 1, attendance: 'attended', summary: 'Completed with detailed summary' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await s.request('POST', `/api/v1/lessons/${lessonId}/feedback`, {
        satisfaction: 5,
        content_fit: 5,
        comment: 'Great session',
      })
    ).status,
    201,
  );

  const s3 = objectBody((await s.request('GET', `/api/v1/lessons/${lessonId}`)).body);
  const a3 = objectBody((await a.request('GET', `/api/v1/lessons/${lessonId}`)).body);
  const t3 = objectBody((await t.request('GET', `/api/v1/lessons/${lessonId}`)).body);
  assert.equal(s3.has_notes, true);
  assert.equal(s3.has_feedback, true);
  assert.equal(a3.has_notes, true);
  assert.equal(a3.has_feedback, true);
  assert.equal(t3.has_notes, true);
  assert.equal('has_feedback' in t3, false);
});

test('rescheduling a lesson to another teacher notifies previous teacher of cancellation and new teacher of reschedule', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const suffix = randomUUID().slice(0, 8);
  const admin = await ctx.actor('admin');
  const teacherA = await ctx.actor('teacher');
  const teacherB = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = ANY($1::uuid[])',
    [[teacherA.id, teacherB.id]],
  );
  const a = await ctx.client(admin);
  const tA = await ctx.client(teacherA);
  const tB = await ctx.client(teacherB);
  const s = await ctx.client(student);

  const courseId = valueId(
    (
      await a.request('POST', '/api/v1/courses', {
        code: `XFER-${suffix}`,
        title: 'Teacher Transfer Course',
        package_units: 1,
        price_vnd: 300_000,
        onboarding_policy: 'flexible',
      })
    ).body,
  );
  const enrollmentId = valueId(
    (
      await a.request(
        'POST',
        '/api/v1/enrollments',
        { student_id: student.id, mentor_id: teacherA.id, course_id: courseId },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  const pay = objectBody(
    (
      await a.request(
        'POST',
        '/api/v1/payment-records',
        {
          enrollment_id: enrollmentId,
          amount_vnd: 300_000,
          credit_units: 1,
          method: 'cash',
          reference: `XFER-${suffix}`,
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  assert.equal(
    (
      await a.request(
        'POST',
        `/api/v1/payment-records/${pay.id}/confirmations`,
        { version: pay.version, reason: 'Confirmed' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  const availA = valueId(
    (
      await tA.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: teacherA.id,
        starts_at: '2026-10-26T05:00:00Z',
        ends_at: '2026-10-26T06:00:00Z',
      })
    ).body,
  );
  const availB = valueId(
    (
      await tB.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: teacherB.id,
        starts_at: '2026-10-27T05:00:00Z',
        ends_at: '2026-10-27T06:00:00Z',
      })
    ).body,
  );

  const bookedRes = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: availA,
      starts_at: '2026-10-26T05:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(bookedRes.status, 201, JSON.stringify(bookedRes.body));
  const booked = objectBody(bookedRes.body);
  const oldLessonId = String(booked.id);

  const rescheduledRes = await s.request(
    'POST',
    `/api/v1/lessons/${oldLessonId}/reschedules`,
    {
      availability_id: availB,
      starts_at: '2026-10-27T05:00:00Z',
      reason: 'Đổi sang giáo viên B phù hợp lịch rảnh hơn.',
      version: booked.version,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(rescheduledRes.status, 201, JSON.stringify(rescheduledRes.body));
  const newLessonId = valueId(rescheduledRes.body);

  const tANotifs = await allNotifications(tA);
  const tBNotifs = await allNotifications(tB);
  assert.ok(
    tANotifs.some((n) => n.lesson_id === oldLessonId && n.title === 'Buổi học đã bị hủy'),
    `Expected cancellation notification for teacher A: ${JSON.stringify(tANotifs)}`,
  );
  assert.ok(
    !tANotifs.some((n) => n.lesson_id === newLessonId && n.title === 'Buổi học đã được đổi lịch'),
  );
  assert.ok(
    tBNotifs.some((n) => n.lesson_id === newLessonId && n.title === 'Buổi học đã được đổi lịch'),
    `Expected reschedule notification for teacher B: ${JSON.stringify(tBNotifs)}`,
  );
  assert.ok(!tBNotifs.some((n) => n.lesson_id === oldLessonId && n.title === 'Buổi học đã bị hủy'));
});

test('F02: transactional email outbox enqueues across workflows, read-all clears unread count, preferences use optimistic locking, and admin can filter/retry dead_letter', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const suffix = randomUUID().slice(0, 8);
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const a = await ctx.client(admin);
  const t = await ctx.client(teacher);
  const s = await ctx.client(student);

  // 1. Notification preferences GET defaults + optimistic locking PATCH
  const prefGet = await s.request('GET', '/api/v1/notifications/preferences');
  assert.equal(prefGet.status, 200, JSON.stringify(prefGet.body));
  const prefs1 = objectBody(prefGet.body);
  assert.equal(prefs1.email_booking_enabled, true);
  assert.equal(prefs1.email_billing_enabled, true);
  assert.equal(prefs1.email_learning_enabled, true);
  assert.equal(prefs1.email_marketing_enabled, false);
  assert.equal(prefs1.version, 1);

  const prefPatchOk = await s.request('PATCH', '/api/v1/notifications/preferences', {
    email_marketing_enabled: true,
    version: 1,
  });
  assert.equal(prefPatchOk.status, 200, JSON.stringify(prefPatchOk.body));
  assert.equal(objectBody(prefPatchOk.body).version, 2);
  assert.equal(objectBody(prefPatchOk.body).email_marketing_enabled, true);

  // Stale version -> 409 VERSION_CONFLICT
  const prefPatchStale = await s.request('PATCH', '/api/v1/notifications/preferences', {
    email_booking_enabled: false,
    version: 1,
  });
  assert.equal(prefPatchStale.status, 409);

  // 2. Wire transactional email outbox across payment confirm, book, reschedule, cancel, review, refunds
  const courseId = valueId(
    (
      await a.request('POST', '/api/v1/courses', {
        code: `F02-${suffix}`,
        title: 'Outbox Wiring Course',
        package_units: 6,
        price_vnd: 1_800_000,
        onboarding_policy: 'flexible',
      })
    ).body,
  );
  const enrollmentId = valueId(
    (
      await a.request(
        'POST',
        '/api/v1/enrollments',
        { student_id: student.id, mentor_id: teacher.id, course_id: courseId },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  const pay = objectBody(
    (
      await a.request(
        'POST',
        '/api/v1/payment-records',
        {
          enrollment_id: enrollmentId,
          amount_vnd: 1_800_000,
          credit_units: 6,
          method: 'cash',
          reference: `F02-PAY-${suffix}`,
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  assert.equal(
    (
      await a.request(
        'POST',
        `/api/v1/payment-records/${pay.id}/confirmations`,
        { version: pay.version, reason: 'Confirmed cash' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  const slot1 = valueId(
    (
      await t.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: teacher.id,
        starts_at: '2026-10-25T08:00:00Z',
        ends_at: '2026-10-25T10:00:00Z',
      })
    ).body,
  );
  const slot2 = valueId(
    (
      await t.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: teacher.id,
        starts_at: '2026-10-26T08:00:00Z',
        ends_at: '2026-10-26T10:00:00Z',
      })
    ).body,
  );
  const lesson1Id = valueId(
    (
      await s.request(
        'POST',
        '/api/v1/lessons',
        {
          enrollment_id: enrollmentId,
          availability_id: slot1,
          starts_at: '2026-10-25T08:00:00Z',
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  const lesson2Id = valueId(
    (
      await s.request(
        'POST',
        `/api/v1/lessons/${lesson1Id}/reschedules`,
        {
          availability_id: slot2,
          starts_at: '2026-10-26T08:00:00Z',
          version: 1,
          reason: 'Move to next day',
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  assert.equal(
    (
      await s.request(
        'POST',
        `/api/v1/lessons/${lesson2Id}/cancellations`,
        { version: 1, reason: 'Need cancel', accept_late_charge: true },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  const assignId = valueId(
    (
      await t.request('POST', '/api/v1/assignments', {
        enrollment_id: enrollmentId,
        title: 'F02 Outbox Assignment',
        instructions: 'Write a short reflection.',
        due_at: '2026-11-10T00:00:00Z',
      })
    ).body,
  );
  const subId = valueId(
    (
      await s.request('PUT', `/api/v1/assignments/${assignId}/submission`, {
        answer_text: 'My reflection.',
        answer_url: null,
        version: 0,
      })
    ).body,
  );
  assert.equal(
    (
      await t.request('POST', `/api/v1/submissions/${subId}/reviews`, {
        score: 85,
        feedback: 'Great work.',
        version: 1,
      })
    ).status,
    200,
  );

  // Refunds: approve + settle, and reject
  const r1Id = valueId(
    (
      await s.request(
        'POST',
        '/api/v1/refund-requests',
        {
          enrollment_id: enrollmentId,
          units: 1,
          reason: 'Refund 1',
          bank_name: 'Techcombank',
          bank_account_number: '190012345678',
          bank_account_holder: 'F02 OUTBOX STUDENT',
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  assert.equal(
    (
      await a.request(
        'POST',
        `/api/v1/refund-requests/${r1Id}/approvals`,
        { version: 1, reason: 'Approve' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await a.request(
        'POST',
        `/api/v1/refund-requests/${r1Id}/settlements`,
        { version: 2, payout_reference: `F02-REF-${suffix}`, reason: 'Settled' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  const r2Id = valueId(
    (
      await s.request(
        'POST',
        '/api/v1/refund-requests',
        {
          enrollment_id: enrollmentId,
          units: 1,
          reason: 'Refund 2',
          bank_name: 'Techcombank',
          bank_account_number: '190012345678',
          bank_account_holder: 'F02 OUTBOX STUDENT',
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  assert.equal(
    (
      await a.request(
        'POST',
        `/api/v1/refund-requests/${r2Id}/rejections`,
        { version: 1, reason: 'Reject' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  const outboxRows = (
    await ctx.fixtures.query<{ template_key: string; user_id: string }>(
      `SELECT template_key, user_id FROM email_outbox WHERE user_id = ANY($1::uuid[])`,
      [[student.id, teacher.id]],
    )
  ).rows;
  const templates = new Set(outboxRows.map((r) => r.template_key));
  for (const expectedTemplate of [
    'payment.confirmed',
    'lesson.booked',
    'lesson.rescheduled',
    'lesson.cancelled',
    'submission.reviewed',
    'refund.approved',
    'refund.paid',
    'refund.rejected',
  ]) {
    assert.ok(templates.has(expectedTemplate), `Missing email_outbox template ${expectedTemplate}`);
  }

  // 3. POST /api/v1/notifications/read-all resets unread_count to 0
  const beforeUnread = objectBody(
    (await s.request('GET', '/api/v1/notifications?limit=1&include_unread=true')).body,
  );
  assert.ok(Number(beforeUnread.unread_count) > 0);
  const readAllRes = await s.request('POST', '/api/v1/notifications/read-all');
  assert.equal(readAllRes.status, 200, JSON.stringify(readAllRes.body));
  assert.ok(Number(objectBody(readAllRes.body).updated_count) > 0);
  const afterUnread = objectBody(
    (await s.request('GET', '/api/v1/notifications?limit=1&include_unread=true')).body,
  );
  assert.equal(afterUnread.unread_count, 0);

  // 4. Admin email-outbox list (filter by status) & retry dead_letter + RBAC checks
  const dlId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO email_outbox(id, user_id, to_email, template_key, subject, payload_jsonb, status, attempts, max_attempts, last_error)
     VALUES ($1, $2, $3, 'payment.confirmed', 'Dead letter test', '{}'::jsonb, 'dead_letter', 5, 5, 'RESEND_HTTP_500')`,
    [dlId, student.id, student.email],
  );
  assert.equal((await s.request('GET', '/api/v1/admin/email-outbox')).status, 403);
  const listRes = await a.request('GET', '/api/v1/admin/email-outbox?status=dead_letter');
  assert.equal(listRes.status, 200, JSON.stringify(listRes.body));
  const dlItems = objectBody(listRes.body).items as Array<{ id: string; status: string }>;
  assert.ok(dlItems.some((item) => item.id === dlId && item.status === 'dead_letter'));

  const retryRes = await a.request('POST', `/api/v1/admin/email-outbox/${dlId}/retry`);
  assert.equal(retryRes.status, 200, JSON.stringify(retryRes.body));
  const retried = objectBody(retryRes.body);
  assert.equal(retried.status, 'pending');
  assert.equal(retried.attempts, 0);
  assert.equal(retried.last_error, null);

  // 5. Verify EmailOutboxService.processBatch delivers pending rows via local dir & respects preferences in DB
  const mailDir = await mkdtemp(join(tmpdir(), 'fluentduo-f02-outbox-'));
  try {
    const localConfig = new AppConfig({
      ...process.env,
      NODE_ENV: 'test',
      APP_HOST: '127.0.0.1',
      APP_ORIGIN: 'https://127.0.0.1:8443',
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      CSRF_SECRET: randomUUID() + randomUUID(),
      SIGNUP_EMAIL_TRANSPORT: 'local',
      SIGNUP_EMAIL_LOCAL_DIR: mailDir,
    });
    const outboxSvc = new EmailOutboxService(
      ctx.db,
      ctx.clock,
      new Pagination(localConfig),
      new EmailOutboxRepository(),
      localConfig,
    );
    const batch = await outboxSvc.processBatch();
    assert.ok(batch.sent >= 1, `Expected >= 1 sent email in batch, got ${JSON.stringify(batch)}`);
    const files = (await readdir(mailDir)).filter((f) => f.endsWith('.json'));
    const firstFile = files[0];
    assert.ok(firstFile);
    const parsed = JSON.parse(await readFile(join(mailDir, firstFile), 'utf8')) as {
      outbox_id: string;
      template_key: string;
    };
    assert.ok(parsed.outbox_id && parsed.template_key);
  } finally {
    await rm(mailDir, { recursive: true, force: true });
  }
});
