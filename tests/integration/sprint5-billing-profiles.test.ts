import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { PaymentOrdersRepository } from '../../apps/api/src/modules/billing/payment-orders.repository';
import { BillingWorkerService } from '../../apps/api/src/modules/billing/billing-worker.service';
import { objectBody, testApp, valueId, valueVersion } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

async function setupEnrollmentFixture() {
  const admin = await ctx.client(await ctx.actor('admin'));
  const studentActor = await ctx.actor('student');
  const teacherActor = await ctx.actor('teacher');
  const s = await ctx.client(studentActor);
  const t = await ctx.client(teacherActor);

  const courseRes = await admin.request('POST', '/api/v1/courses', {
    code: 'S5-' + randomUUID().slice(0, 6),
    title: 'Sprint 5 Course ' + randomUUID().slice(0, 6),
    package_units: 6,
    price_vnd: 1800000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201);
  const courseId = valueId(courseRes.body);

  const enrollRes = await admin.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: studentActor.id,
      mentor_id: teacherActor.id,
      course_id: courseId,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollRes.status, 201);
  return { admin, studentActor, teacherActor, s, t, enrollmentId: valueId(enrollRes.body) };
}

test('F5.1 complimentary 0 VND payment adds credits cleanly and rejects non-zero complimentary or zero cash/bank_transfer', async () => {
  const { admin, enrollmentId } = await setupEnrollmentFixture();

  const badNonZero = await admin.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 50000,
      credit_units: 2,
      method: 'complimentary',
      reference: 'COMP-BAD-' + randomUUID().slice(0, 6),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(badNonZero.status, 422);

  const badZeroCash = await admin.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 0,
      credit_units: 2,
      method: 'cash',
      reference: 'CASH-ZERO-' + randomUUID().slice(0, 6),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(badZeroCash.status, 422);

  const created = await admin.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 0,
      credit_units: 3,
      method: 'complimentary',
      reference: 'COMP-OK-' + randomUUID().slice(0, 6),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(created.status, 201);
  const paymentId = valueId(created.body);
  assert.equal(objectBody(created.body).amount_vnd, 0);
  assert.equal(objectBody(created.body).method, 'complimentary');

  const confirmed = await admin.request(
    'POST',
    `/api/v1/payment-records/${paymentId}/confirmations`,
    { version: valueVersion(created.body), reason: 'Grant complimentary bonus lessons' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confirmed.status, 200);
  assert.equal(objectBody(objectBody(confirmed.body).credits).available, 3);

  const lotRow = (
    await ctx.db.query<{ amount_vnd: number; total_units: number }>(
      'SELECT amount_vnd::int, total_units FROM payment_credit_lots WHERE payment_id=$1',
      [paymentId],
    )
  ).rows[0];
  assert.deepEqual(lotRow, { amount_vnd: 0, total_units: 3 });
});

test('F5.2 expireStaleOrders marks expired pending orders in DB while leaving future pending orders untouched', async () => {
  const { studentActor, enrollmentId } = await setupEnrollmentFixture();
  const staleOrderId = randomUUID();
  const freshOrderId = randomUUID();
  const now = new Date('2026-12-01T10:00:00Z');

  await ctx.fixtures.query(
    `INSERT INTO payment_orders(
       id, enrollment_id, created_by, provider, order_code, bank_bin,
       account_number, account_name, amount_vnd, credit_units, status, expires_at, created_at
     ) VALUES
       ($1,$2,$3,'vietqr_sandbox',$4,'970436','1010101010','FLUENTDUO',300000,1,'pending',$5,$6),
       ($7,$2,$3,'vietqr_sandbox',$8,'970436','1010101010','FLUENTDUO',300000,1,'pending',$9,$6)`,
    [
      staleOrderId,
      enrollmentId,
      studentActor.id,
      'FD' + randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase(),
      new Date('2026-12-01T09:59:00Z'),
      new Date('2026-12-01T09:30:00Z'),
      freshOrderId,
      'FD' + randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase(),
      new Date('2026-12-01T10:20:00Z'),
    ],
  );

  const ordersRepo = ctx.app.get(PaymentOrdersRepository);
  const updatedCount = await ordersRepo.expireStaleOrders(ctx.db, now);
  assert.ok(updatedCount >= 1);

  const statuses = (
    await ctx.db.query<{ id: string; status: string; version: number }>(
      'SELECT id, status, version FROM payment_orders WHERE id = ANY($1::uuid[])',
      [[staleOrderId, freshOrderId]],
    )
  ).rows;
  const stale = statuses.find((r) => r.id === staleOrderId);
  const fresh = statuses.find((r) => r.id === freshOrderId);
  assert.equal(stale?.status, 'expired');
  assert.equal(stale?.version, 2);
  assert.equal(fresh?.status, 'pending');
  assert.equal(fresh?.version, 1);

  // Worker runTick should also be callable cleanly on injected instance
  const worker = ctx.app.get(BillingWorkerService);
  const tick = await worker.runTick();
  assert.equal(typeof tick.expiredOrders, 'number');
  assert.equal(typeof tick.recoveredEvents, 'number');
});

test('F5.3 tutor admission preserves structured fields, admin edits rate & payroll summary, student edits structured goals', async () => {
  const admin = await ctx.client(await ctx.actor('admin'));
  const studentActor = await ctx.actor('student');
  const s = await ctx.client(studentActor);

  // 1. Tutor admission preserves specialties, experience_years, profile_url
  const tutorEmail = `tutor-s5-${randomUUID().slice(0, 8)}@example.invalid`;
  const submitRes = await admin.request(
    'POST',
    '/api/v1/admissions',
    {
      kind: 'tutor',
      display_name: 'Thầy Minh S5',
      email: tutorEmail,
      motivation: 'Kinh nghiệm 5 năm luyện thi IELTS.',
      availability: 'Tối 19h-22h',
      consent: true,
      specialties: 'IELTS Speaking & Academic Writing',
      experience_years: 5,
      profile_url: 'https://linkedin.com/in/minh-s5',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(submitRes.status, 201, JSON.stringify(submitRes.body));
  const receiptCode = String(objectBody(submitRes.body).receipt_code);

  const listAdm = await admin.request('GET', '/api/v1/admissions?kind=tutor');
  const admRow = (objectBody(listAdm.body).items as Array<Record<string, unknown>>).find(
    (item) => item.id === receiptCode,
  );
  assert.ok(admRow);

  const acceptRes = await admin.request(
    'POST',
    `/api/v1/admissions/${receiptCode}/decisions`,
    {
      status: 'accepted',
      version: Number(admRow.version),
      note: 'Hồ sơ đạt yêu cầu.',
      temporary_password: 'TempPassword123!',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(acceptRes.status, 201, JSON.stringify(acceptRes.body));
  const acceptedUserId = String(objectBody(acceptRes.body).user_id);

  // Clear must_change_password so teacherProfile lookup treats tutor as active teacher
  await ctx.fixtures.query('UPDATE users SET must_change_password=FALSE WHERE id=$1', [
    acceptedUserId,
  ]);

  const adminGetTeacher = await admin.request(
    'GET',
    `/api/v1/admin/teachers/${acceptedUserId}/profile`,
  );
  assert.equal(adminGetTeacher.status, 200);
  const tProfile = objectBody(adminGetTeacher.body);
  assert.equal(tProfile.specialties, 'IELTS Speaking & Academic Writing');
  assert.equal(tProfile.experience_years, 5);
  assert.equal(tProfile.profile_url, 'https://linkedin.com/in/minh-s5');
  assert.equal(tProfile.hourly_rate_vnd, null);

  // Student forbidden from admin teacher profile route
  assert.equal(
    (await s.request('GET', `/api/v1/admin/teachers/${acceptedUserId}/profile`)).status,
    403,
  );

  // Admin updates hourly_rate_vnd & bio
  const patchTeacher = await admin.request(
    'PATCH',
    `/api/v1/admin/teachers/${acceptedUserId}/profile`,
    {
      version: Number(tProfile.version),
      bio: 'Chuyên gia IELTS 8.5',
      hourly_rate_vnd: 250000,
    },
  );
  assert.equal(patchTeacher.status, 200);
  assert.equal(objectBody(patchTeacher.body).hourly_rate_vnd, 250000);
  assert.equal(objectBody(patchTeacher.body).bio, 'Chuyên gia IELTS 8.5');

  // Stale version fails 409
  assert.equal(
    (
      await admin.request('PATCH', `/api/v1/admin/teachers/${acceptedUserId}/profile`, {
        version: Number(tProfile.version),
        hourly_rate_vnd: 300000,
      })
    ).status,
    409,
  );

  // 2. Payroll summary across teachers (seed 1 completed lesson for acceptedUserId)
  const courseRes = await admin.request('POST', '/api/v1/courses', {
    code: 'PAY-' + randomUUID().slice(0, 6),
    title: 'Payroll Course ' + randomUUID().slice(0, 6),
    package_units: 4,
    price_vnd: 1200000,
    onboarding_policy: 'flexible',
  });
  const courseId = valueId(courseRes.body);
  const enrollRes = await admin.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: studentActor.id, mentor_id: acceptedUserId, course_id: courseId },
    { 'Idempotency-Key': randomUUID() },
  );
  const enrollmentId = valueId(enrollRes.body);
  const lessonId = randomUUID();
  const availabilityId = randomUUID();
  const now = ctx.clock.now();
  const vnMonth = new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 7);
  const startsAt = new Date(now.getTime() - 2 * 3600_000);
  const endsAt = new Date(now.getTime() - 1 * 3600_000);
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at)
     VALUES($1,$2,$3,$4)`,
    [availabilityId, acceptedUserId, startsAt, endsAt],
  );
  await ctx.fixtures.query(
    `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,lesson_kind,ended_at)
     VALUES($1,$2,$3,$4,'completed','regular',$5)`,
    [lessonId, enrollmentId, availabilityId, startsAt, endsAt],
  );

  const payrollRes = await admin.request(
    'GET',
    `/api/v1/admin/payroll/teaching-summary?month=${vnMonth}`,
  );
  assert.equal(payrollRes.status, 200);
  const payrollItems = objectBody(payrollRes.body).items as Array<Record<string, unknown>>;
  const payrollRow = payrollItems.find((item) => item.teacher_id === acceptedUserId);
  assert.ok(payrollRow);
  assert.equal(payrollRow.completed_lessons, 1);
  assert.equal(payrollRow.taught_hours, 1);
  assert.equal(payrollRow.hourly_rate_vnd, 250000);
  assert.equal(payrollRow.estimated_payout_vnd, 250000);

  // Teacher's own teaching-summary reflects hourly_rate_vnd and estimated_payout_vnd
  const csrfRes = await fetch(`${ctx.base}/api/v1/auth/csrf`, {
    headers: { Origin: ctx.config.env.APP_ORIGIN },
  });
  const cookies = new Map<string, string>();
  const collectCookies = (res: Response) => {
    for (const c of res.headers.getSetCookie()) {
      const p = c.split(';')[0];
      if (!p) continue;
      const i = p.indexOf('=');
      cookies.set(p.slice(0, i), p.slice(i + 1));
    }
  };
  collectCookies(csrfRes);
  let tCsrf = String(objectBody(await csrfRes.json()).csrf_token);
  const loginRes = await fetch(`${ctx.base}/api/v1/auth/sessions`, {
    method: 'POST',
    headers: {
      Origin: ctx.config.env.APP_ORIGIN,
      'Content-Type': 'application/json',
      Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
      'X-CSRF-Token': tCsrf,
    },
    body: JSON.stringify({ email: tutorEmail, password: 'TempPassword123!' }),
  });
  assert.equal(loginRes.status, 201);
  collectCookies(loginRes);
  tCsrf = String(objectBody(await loginRes.json()).csrf_token);
  const teacherSummaryHttpRes = await fetch(
    `${ctx.base}/api/v1/teacher/teaching-summary?month=${vnMonth}`,
    {
      headers: {
        Origin: ctx.config.env.APP_ORIGIN,
        Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        'X-CSRF-Token': tCsrf,
      },
    },
  );
  assert.equal(teacherSummaryHttpRes.status, 200);
  const teacherSummaryBody = objectBody(await teacherSummaryHttpRes.json());
  assert.equal(teacherSummaryBody.hourly_rate_vnd, 250000);
  assert.equal(teacherSummaryBody.estimated_payout_vnd, 250000);

  // 3. Student structured goals GET / PATCH
  const sBefore = await s.request('GET', `/api/v1/students/${studentActor.id}`);
  assert.equal(sBefore.status, 200);
  const sVersion = valueVersion(sBefore.body);
  const sPatch = await s.request('PATCH', `/api/v1/students/${studentActor.id}`, {
    version: sVersion,
    cefr_target: 'B2',
    target_deadline: '2026-12-31',
    preferred_skills: ['speaking', 'listening'],
  });
  assert.equal(sPatch.status, 200);
  const sPatched = objectBody(sPatch.body);
  assert.equal(sPatched.cefr_target, 'B2');
  assert.equal(sPatched.target_deadline, '2026-12-31');
  assert.deepEqual(sPatched.preferred_skills, ['speaking', 'listening']);
});
