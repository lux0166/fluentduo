import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { testApp, objectBody, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

test('teacher payslips enforce strict ownership and hide draft runs; payout-account enforces optimistic version', async () => {
  const admin = await ctx.actor('admin');
  const student = await ctx.actor('student');
  const teacherA = await ctx.actor('teacher');
  const teacherB = await ctx.actor('teacher');

  const adminClient = await ctx.client(admin);
  const studentClient = await ctx.client(student);
  const clientA = await ctx.client(teacherA);
  const clientB = await ctx.client(teacherB);

  // 1. Payout account GET + PATCH + optimistic locking
  const initialAcc = await clientA.request('GET', '/api/v1/teachers/me/payout-account');
  assert.equal(initialAcc.status, 200, JSON.stringify(initialAcc.body));
  const initialVersion = Number(objectBody(initialAcc.body).version);
  assert.equal(objectBody(initialAcc.body).bank_account_number, null);

  const updatedAcc = await clientA.request('PATCH', '/api/v1/teachers/me/payout-account', {
    bank_bin: '970436',
    bank_name: 'Vietcombank',
    bank_account_number: '1122334455',
    bank_account_holder: 'NGUYEN GIAO VIEN A',
    version: initialVersion,
  });
  assert.equal(updatedAcc.status, 200, JSON.stringify(updatedAcc.body));
  assert.equal(objectBody(updatedAcc.body).bank_name, 'Vietcombank');
  assert.equal(objectBody(updatedAcc.body).bank_account_number, '1122334455');
  assert.equal(objectBody(updatedAcc.body).version, initialVersion + 1);

  // Stale version -> 409 VERSION_CONFLICT
  const staleAcc = await clientA.request('PATCH', '/api/v1/teachers/me/payout-account', {
    bank_bin: '970436',
    bank_name: 'Vietcombank',
    bank_account_number: '9999999999',
    bank_account_holder: 'STALE',
    version: initialVersion,
  });
  assert.equal(staleAcc.status, 409);
  assert.equal(objectBody(staleAcc.body).code, 'VERSION_CONFLICT');

  // Student forbidden
  const studentAcc = await studentClient.request('PATCH', '/api/v1/teachers/me/payout-account', {
    bank_name: 'Vietcombank',
    bank_account_number: '1122334455',
    bank_account_holder: 'STUDENT',
    version: 1,
  });
  assert.equal(studentAcc.status, 403);

  // 2. Seed rate & lessons for Teacher A in 2024-08
  await ctx.fixtures.query(`DELETE FROM payroll_runs WHERE period_month = '2024-08'`);
  await ctx.fixtures.query(
    `DELETE FROM lessons WHERE starts_at >= '2024-08-01T00:00:00+07:00'::timestamptz AND starts_at < '2024-09-01T00:00:00+07:00'::timestamptz`,
  );
  await ctx.fixtures.query(
    `UPDATE teacher_profiles SET hourly_rate_vnd = 250000 WHERE user_id = $1`,
    [teacherA.id],
  );
  const courseId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id, code, title, package_units, price_vnd) VALUES($1,$2,'Payslip Course',8,2400000)`,
    [courseId, 'PS-' + randomUUID().slice(0, 6)],
  );
  const enrollmentId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO enrollments(id, student_id, mentor_id, course_id, course_title_snapshot, package_units_snapshot, agreed_price_vnd)
     VALUES($1,$2,$3,$4,'Payslip Course',8,2400000)`,
    [enrollmentId, student.id, teacherA.id, courseId],
  );
  const avail1 = randomUUID();
  const avail2 = randomUUID();
  const lesson1 = randomUUID();
  const lesson2 = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id, teacher_id, starts_at, ends_at)
     VALUES($1,$3,'2024-08-10T02:00:00Z','2024-08-10T03:00:00Z'),
           ($2,$3,'2024-08-11T02:00:00Z','2024-08-11T03:00:00Z')`,
    [avail1, avail2, teacherA.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO lessons(id, enrollment_id, availability_id, starts_at, status, lesson_kind, ended_at)
     VALUES($1,$3,$4,'2024-08-10T02:00:00Z','completed','regular','2024-08-10T03:00:00Z'),
           ($2,$3,$5,'2024-08-11T02:00:00Z','no_show','regular','2024-08-11T03:00:00Z')`,
    [lesson1, lesson2, enrollmentId, avail1, avail2],
  );

  // Create draft run for 2024-08
  const createRun = await adminClient.request(
    'POST',
    '/api/v1/admin/payroll/runs',
    { period_month: '2024-08', no_show_pay_ratio: 0.5, late_cancel_pay_ratio: 0.5 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(createRun.status, 201);
  const runId = valueId(createRun.body);

  // Draft run must NOT be visible to Teacher A
  const draftListA = await clientA.request('GET', '/api/v1/teacher/payslips');
  assert.equal(draftListA.status, 200);
  assert.equal(
    (objectBody(draftListA.body).items as Array<Record<string, unknown>>).some(
      (p) => p.run_id === runId,
    ),
    false,
  );
  const draftDetailA = await clientA.request('GET', `/api/v1/teacher/payslips/${runId}`);
  assert.equal(draftDetailA.status, 404);

  // Approve run -> now Teacher A sees it with lesson breakdown; Teacher B still gets 404
  const approveRes = await adminClient.request(
    'POST',
    `/api/v1/admin/payroll/runs/${runId}/approve`,
    {},
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(approveRes.status, 200);

  const listA = await clientA.request('GET', '/api/v1/teacher/payslips');
  assert.equal(listA.status, 200);
  const payslipSummaryA = (objectBody(listA.body).items as Array<Record<string, unknown>>).find(
    (p) => p.run_id === runId,
  );
  assert.ok(payslipSummaryA);
  assert.equal(payslipSummaryA.final_payout_vnd, 375_000); // 250k + 125k

  const detailA = await clientA.request('GET', `/api/v1/teacher/payslips/${runId}`);
  assert.equal(detailA.status, 200, JSON.stringify(detailA.body));
  const detailBodyA = objectBody(detailA.body);
  assert.equal(detailBodyA.period_month, '2024-08');
  assert.equal(detailBodyA.final_payout_vnd, 375_000);
  assert.equal((detailBodyA.lessons as Array<unknown>).length, 2);

  // Teacher B cannot access Teacher A's payslip
  const listB = await clientB.request('GET', '/api/v1/teacher/payslips');
  assert.equal(listB.status, 200);
  assert.equal(
    (objectBody(listB.body).items as Array<Record<string, unknown>>).some(
      (p) => p.run_id === runId,
    ),
    false,
  );
  const detailB = await clientB.request('GET', `/api/v1/teacher/payslips/${runId}`);
  assert.equal(detailB.status, 404);

  // Student forbidden from teacher payslips
  const studentList = await studentClient.request('GET', '/api/v1/teacher/payslips');
  assert.equal(studentList.status, 403);
});
