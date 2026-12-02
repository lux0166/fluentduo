import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { testApp, objectBody, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

async function seedLesson(input: {
  enrollmentId: string;
  teacherId: string;
  startsAt: Date;
  status: 'scheduled' | 'completed' | 'no_show' | 'cancelled';
  cancellationPolicy?: 'refundable' | 'late' | null;
}) {
  const availabilityId = randomUUID();
  const lessonId = randomUUID();
  const endsAt = new Date(input.startsAt.getTime() + 60 * 60 * 1000);
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id, teacher_id, starts_at, ends_at) VALUES($1,$2,$3,$4)`,
    [availabilityId, input.teacherId, input.startsAt, endsAt],
  );
  await ctx.fixtures.query(
    `INSERT INTO lessons(
       id, enrollment_id, availability_id, starts_at, status, lesson_kind,
       cancellation_policy, cancellation_reason, cancelled_at, ended_at
     ) VALUES($1,$2,$3,$4,$5,'regular',$6,$7,$8,$9)`,
    [
      lessonId,
      input.enrollmentId,
      availabilityId,
      input.startsAt,
      input.status,
      input.cancellationPolicy ?? null,
      input.status === 'cancelled' ? 'Test cancel' : null,
      input.status === 'cancelled' ? input.startsAt : null,
      input.status === 'completed' || input.status === 'no_show' ? endsAt : null,
    ],
  );
  return lessonId;
}

test('adminPayrollSummary and payroll_runs include blocked teachers with lessons, apply ratios, freeze snapshots, settle with notification/email, and escape CSV formulas', async () => {
  const superAdmin = await ctx.actor('admin');
  const adminClient = await ctx.client(superAdmin);

  // Create viewer-only admin (billing.view only, no payroll.manage)
  const viewerOnly = await ctx.actor('admin');
  await ctx.fixtures.query(`DELETE FROM user_admin_roles WHERE user_id = $1`, [viewerOnly.id]);
  await ctx.fixtures.query(
    `INSERT INTO user_admin_roles(user_id, role_id) VALUES($1, '00000000-0000-4000-a000-000000000005')`,
    [viewerOnly.id],
  );
  const viewerClient = await ctx.client(viewerOnly);

  const student = await ctx.actor('student');
  const blockedTeacher = await ctx.actor('teacher');
  await ctx.fixtures.query(`UPDATE users SET display_name = '=CMD("blocked")' WHERE id = $1`, [
    blockedTeacher.id,
  ]);
  const activeTeacher = await ctx.actor('teacher');
  await ctx.fixtures.query(`UPDATE users SET display_name = 'GV Active F05' WHERE id = $1`, [
    activeTeacher.id,
  ]);
  const idleBlockedTeacher = await ctx.actor('teacher');
  await ctx.fixtures.query(
    `UPDATE users SET display_name = 'GV Blocked Zero Lessons' WHERE id = $1`,
    [idleBlockedTeacher.id],
  );

  // Configure rates and bank accounts
  await ctx.fixtures.query(
    `UPDATE teacher_profiles
     SET hourly_rate_vnd = 300000,
         bank_bin = '970436',
         bank_name = 'Vietcombank',
         bank_account_number = '0123456789',
         bank_account_holder = 'NGUYEN BLOCKED'
     WHERE user_id = $1`,
    [blockedTeacher.id],
  );
  await ctx.fixtures.query(
    `UPDATE teacher_profiles
     SET hourly_rate_vnd = 200000,
         bank_bin = '970415',
         bank_name = 'VietinBank',
         bank_account_number = '9876543210',
         bank_account_holder = 'TRAN ACTIVE'
     WHERE user_id = $1`,
    [activeTeacher.id],
  );

  // Create course and enrollments
  const courseId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id, code, title, package_units, price_vnd) VALUES($1,$2,'F05 Payroll Course',10,3000000)`,
    [courseId, 'F05-' + randomUUID().slice(0, 6)],
  );
  const enrollBlocked = randomUUID();
  const enrollActive = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO enrollments(id, student_id, mentor_id, course_id, course_title_snapshot, package_units_snapshot, agreed_price_vnd)
     VALUES($1,$2,$3,$4,'F05 Payroll Course',10,3000000),
           ($5,$2,$6,$4,'F05 Payroll Course',10,3000000)`,
    [enrollBlocked, student.id, blockedTeacher.id, courseId, enrollActive, activeTeacher.id],
  );

  // Use a dedicated isolated past month: 2024-07 (VN time)
  const periodMonth = '2024-07';
  await ctx.fixtures.query(`DELETE FROM payroll_runs WHERE period_month = $1`, [periodMonth]);
  await ctx.fixtures.query(
    `DELETE FROM lessons WHERE starts_at >= '2024-07-01T00:00:00+07:00'::timestamptz AND starts_at < '2024-08-01T00:00:00+07:00'::timestamptz`,
  );
  // Blocked teacher: 2 completed, 1 student no_show, 1 late cancel, 1 refundable cancel (ignored), 1 scheduled (ignored)
  await seedLesson({
    enrollmentId: enrollBlocked,
    teacherId: blockedTeacher.id,
    startsAt: new Date('2024-07-05T02:00:00Z'), // 09:00 VN
    status: 'completed',
  });
  await seedLesson({
    enrollmentId: enrollBlocked,
    teacherId: blockedTeacher.id,
    startsAt: new Date('2024-07-06T02:00:00Z'),
    status: 'completed',
  });
  await seedLesson({
    enrollmentId: enrollBlocked,
    teacherId: blockedTeacher.id,
    startsAt: new Date('2024-07-07T02:00:00Z'),
    status: 'no_show',
  });
  await seedLesson({
    enrollmentId: enrollBlocked,
    teacherId: blockedTeacher.id,
    startsAt: new Date('2024-07-08T02:00:00Z'),
    status: 'cancelled',
    cancellationPolicy: 'late',
  });
  await seedLesson({
    enrollmentId: enrollBlocked,
    teacherId: blockedTeacher.id,
    startsAt: new Date('2024-07-09T02:00:00Z'),
    status: 'cancelled',
    cancellationPolicy: 'refundable',
  });
  await seedLesson({
    enrollmentId: enrollBlocked,
    teacherId: blockedTeacher.id,
    startsAt: new Date('2024-07-10T02:00:00Z'),
    status: 'scheduled',
  });

  // Active teacher: 1 completed
  await seedLesson({
    enrollmentId: enrollActive,
    teacherId: activeTeacher.id,
    startsAt: new Date('2024-07-11T02:00:00Z'),
    status: 'completed',
  });

  // Block blockedTeacher and idleBlockedTeacher
  await ctx.fixtures.query(`UPDATE users SET status = 'blocked' WHERE id IN ($1, $2)`, [
    blockedTeacher.id,
    idleBlockedTeacher.id,
  ]);

  // 1. adminPayrollSummary bugfix: blockedTeacher MUST appear, idleBlockedTeacher MUST NOT appear
  const summaryRes = await adminClient.request(
    'GET',
    `/api/v1/admin/payroll/teaching-summary?month=${periodMonth}`,
  );
  assert.equal(summaryRes.status, 200);
  const summaryItems = objectBody(summaryRes.body).items as Array<Record<string, unknown>>;
  const blockedSummary = summaryItems.find((row) => row.teacher_id === blockedTeacher.id);
  assert.ok(blockedSummary, 'Blocked teacher with lessons must appear in adminPayrollSummary');
  assert.equal(blockedSummary.completed_lessons, 2);
  assert.equal(blockedSummary.taught_hours, 2);
  assert.equal(blockedSummary.hourly_rate_vnd, 300000);
  assert.equal(blockedSummary.estimated_payout_vnd, 600000);
  assert.equal(
    summaryItems.some((row) => row.teacher_id === idleBlockedTeacher.id),
    false,
    'Blocked teacher with zero lessons in month should not clutter adminPayrollSummary',
  );

  // 2. Permission enforcement: auditor/viewer cannot create draft run (403)
  const forbiddenCreate = await viewerClient.request(
    'POST',
    '/api/v1/admin/payroll/runs',
    { period_month: periodMonth },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(forbiddenCreate.status, 403);

  // Missing Idempotency-Key -> 422
  const missingKey = await adminClient.request('POST', '/api/v1/admin/payroll/runs', {
    period_month: periodMonth,
  });
  assert.equal(missingKey.status, 422);

  // 3. Create draft run
  const createKey = randomUUID();
  const createRes = await adminClient.request(
    'POST',
    '/api/v1/admin/payroll/runs',
    {
      period_month: periodMonth,
      no_show_pay_ratio: 0.5,
      late_cancel_pay_ratio: 0.25,
    },
    { 'Idempotency-Key': createKey },
  );
  assert.equal(createRes.status, 201, JSON.stringify(createRes.body));
  const runBody = objectBody(createRes.body);
  const runId = valueId(runBody);
  assert.equal(runBody.period_month, periodMonth);
  assert.equal(runBody.status, 'draft');
  // Blocked teacher: base = 2 * 300,000 = 600,000; noshow = 1*300,000*0.5 + 1*300,000*0.25 = 225,000 => 825,000
  // Active teacher: base = 1 * 200,000 = 200,000
  // Total = 1,025,000
  assert.equal(runBody.total_payout_vnd, 1_025_000);
  const runItems = runBody.items as Array<Record<string, unknown>>;
  const blockedItem = runItems.find((item) => item.teacher_id === blockedTeacher.id);
  const activeItem = runItems.find((item) => item.teacher_id === activeTeacher.id);
  assert.ok(blockedItem && activeItem);
  assert.equal(blockedItem.completed_lessons, 2);
  assert.equal(blockedItem.student_noshow_lessons, 1);
  assert.equal(blockedItem.late_cancel_lessons, 1);
  assert.equal(blockedItem.base_payout_vnd, 600_000);
  assert.equal(blockedItem.noshow_payout_vnd, 225_000);
  assert.equal(blockedItem.final_payout_vnd, 825_000);
  assert.equal(blockedItem.bank_account_number, '0123456789');

  // Replay with same Idempotency-Key returns same status & body
  const replayCreate = await adminClient.request(
    'POST',
    '/api/v1/admin/payroll/runs',
    {
      period_month: periodMonth,
      no_show_pay_ratio: 0.5,
      late_cancel_pay_ratio: 0.25,
    },
    { 'Idempotency-Key': createKey },
  );
  assert.equal(replayCreate.status, 201);
  assert.equal(valueId(replayCreate.body), runId);

  // 4. Viewer with billing.view can list and inspect run
  const listRes = await viewerClient.request('GET', '/api/v1/admin/payroll/runs');
  assert.equal(listRes.status, 200);
  assert.ok(
    (objectBody(listRes.body).items as Array<Record<string, unknown>>).some((r) => r.id === runId),
  );

  const detailRes = await viewerClient.request('GET', `/api/v1/admin/payroll/runs/${runId}`);
  assert.equal(detailRes.status, 200);

  // 5. Adjust bonus/deduction while draft
  const patchRes = await adminClient.request(
    'PATCH',
    `/api/v1/admin/payroll/items/${blockedItem.id}`,
    {
      bonus_vnd: 100_000,
      deduction_vnd: 25_000,
      adjustment_note: '+Thưởng chuyên cần',
      version: blockedItem.version,
    },
  );
  assert.equal(patchRes.status, 200, JSON.stringify(patchRes.body));
  const patchedItem = objectBody(patchRes.body);
  assert.equal(patchedItem.final_payout_vnd, 900_000);

  // Recalculate draft preserves bonus/deduction/note and updates total
  const recalcRes = await adminClient.request(
    'POST',
    '/api/v1/admin/payroll/runs',
    {
      period_month: periodMonth,
      no_show_pay_ratio: 0.5,
      late_cancel_pay_ratio: 0.5,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(recalcRes.status, 200, JSON.stringify(recalcRes.body));
  const recalcBody = objectBody(recalcRes.body);
  const recalcBlocked = (recalcBody.items as Array<Record<string, unknown>>).find(
    (item) => item.teacher_id === blockedTeacher.id,
  );
  assert.ok(recalcBlocked);
  assert.equal(recalcBlocked.noshow_payout_vnd, 300_000); // 1*150k + 1*150k
  assert.equal(recalcBlocked.bonus_vnd, 100_000);
  assert.equal(recalcBlocked.deduction_vnd, 25_000);
  assert.equal(recalcBlocked.adjustment_note, '+Thưởng chuyên cần');
  assert.equal(recalcBlocked.final_payout_vnd, 975_000); // 600k + 300k + 100k - 25k
  assert.equal(recalcBody.total_payout_vnd, 1_175_000); // 975k + 200k

  // Cannot settle while run is still draft
  const settleDraftRes = await adminClient.request(
    'POST',
    `/api/v1/admin/payroll/items/${recalcBlocked.id}/settle`,
    { payout_reference: 'REF-EARLY' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(settleDraftRes.status, 409);

  // 6. Approve run -> freezes snapshot
  const approveRes = await adminClient.request(
    'POST',
    `/api/v1/admin/payroll/runs/${runId}/approve`,
    { version: recalcBody.version },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(approveRes.status, 200, JSON.stringify(approveRes.body));
  assert.equal(objectBody(approveRes.body).status, 'approved');

  // Changing teacher hourly_rate_vnd after approval does NOT change approved payroll_items
  const profBefore = await adminClient.request(
    'GET',
    `/api/v1/admin/teachers/${blockedTeacher.id}/profile`,
  );
  const profPatch = await adminClient.request(
    'PATCH',
    `/api/v1/admin/teachers/${blockedTeacher.id}/profile`,
    {
      hourly_rate_vnd: 999_000,
      version: objectBody(profBefore.body).version,
    },
  );
  assert.equal(profPatch.status, 200);

  const afterRateChange = await adminClient.request('GET', `/api/v1/admin/payroll/runs/${runId}`);
  const frozenBlocked = (
    objectBody(afterRateChange.body).items as Array<Record<string, unknown>>
  ).find((item) => item.teacher_id === blockedTeacher.id);
  assert.ok(frozenBlocked);
  assert.equal(frozenBlocked.hourly_rate_snapshot_vnd, 300_000);
  assert.equal(frozenBlocked.final_payout_vnd, 975_000);

  // Cannot recalculate or adjust after approval
  const recalcAfterApprove = await adminClient.request(
    'POST',
    '/api/v1/admin/payroll/runs',
    { period_month: periodMonth },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(recalcAfterApprove.status, 409);

  const patchAfterApprove = await adminClient.request(
    'PATCH',
    `/api/v1/admin/payroll/items/${frozenBlocked.id}`,
    { bonus_vnd: 500_000 },
  );
  assert.equal(patchAfterApprove.status, 409);

  // 7. Settle both items -> notifies teachers + enqueues email + marks run 'paid' once all settled
  const settle1 = await adminClient.request(
    'POST',
    `/api/v1/admin/payroll/items/${frozenBlocked.id}/settle`,
    { payout_reference: 'VCB-202508-001', version: frozenBlocked.version },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(settle1.status, 200, JSON.stringify(settle1.body));
  assert.equal(objectBody(settle1.body).payout_status, 'paid');
  assert.equal(objectBody(settle1.body).payout_reference, 'VCB-202508-001');

  const notifRows = await ctx.fixtures.query<{ dedupe_key: string }>(
    `SELECT dedupe_key FROM notifications WHERE user_id = $1 AND dedupe_key LIKE 'payroll_item:%'`,
    [blockedTeacher.id],
  );
  assert.equal(notifRows.rowCount, 1);

  const outboxRows = await ctx.fixtures.query<{ template_key: string }>(
    `SELECT template_key FROM email_outbox WHERE user_id = $1 AND template_key = 'payroll.paid'`,
    [blockedTeacher.id],
  );
  assert.equal(outboxRows.rowCount, 1);

  // Double settle -> 409
  const doubleSettle = await adminClient.request(
    'POST',
    `/api/v1/admin/payroll/items/${frozenBlocked.id}/settle`,
    { payout_reference: 'VCB-DUP' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(doubleSettle.status, 409);

  const activeFrozen = (
    objectBody(afterRateChange.body).items as Array<Record<string, unknown>>
  ).find((item) => item.teacher_id === activeTeacher.id);
  assert.ok(activeFrozen);
  const settle2 = await adminClient.request(
    'POST',
    `/api/v1/admin/payroll/items/${activeFrozen.id}/settle`,
    { payout_reference: 'VTB-202508-002', version: activeFrozen.version },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(settle2.status, 200);

  const paidRunRes = await adminClient.request('GET', `/api/v1/admin/payroll/runs/${runId}`);
  assert.equal(objectBody(paidRunRes.body).status, 'paid');
  assert.ok(objectBody(paidRunRes.body).paid_at);

  // 8. Export CSV escapes formula prefixes (use fetch since testApp().client parses JSON)
  const viewerEmail = viewerOnly.email;
  const csvPassword = 'CsvViewerPassword123!';
  const csvHash = await new PasswordHasher().hash(csvPassword);
  await ctx.fixtures.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [
    csvHash,
    viewerOnly.id,
  ]);
  const cookies = new Map<string, string>();
  const collectCookies = (res: Response) => {
    for (const c of res.headers.getSetCookie()) {
      const p = c.split(';')[0];
      if (!p) continue;
      const i = p.indexOf('=');
      cookies.set(p.slice(0, i), p.slice(i + 1));
    }
  };
  const csrfRes = await fetch(`${ctx.base}/api/v1/auth/csrf`, {
    headers: { Origin: ctx.config.env.APP_ORIGIN },
  });
  collectCookies(csrfRes);
  const csrfToken = String(objectBody(await csrfRes.json()).csrf_token);
  const loginRes = await fetch(`${ctx.base}/api/v1/auth/sessions`, {
    method: 'POST',
    headers: {
      Origin: ctx.config.env.APP_ORIGIN,
      'Content-Type': 'application/json',
      Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ email: viewerEmail, password: csvPassword }),
  });
  assert.equal(loginRes.status, 201);
  collectCookies(loginRes);
  const csvRes = await fetch(`${ctx.base}/api/v1/admin/payroll/runs/${runId}/export.csv`, {
    headers: {
      Origin: ctx.config.env.APP_ORIGIN,
      Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
    },
  });
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers.get('content-type') ?? '', /text\/csv/);
  assert.match(csvRes.headers.get('content-disposition') ?? '', /payroll-2024-07\.csv/);
  const csvText = await csvRes.text();
  assert.ok(csvText.includes('"\'=CMD(""blocked"")"'), csvText);
  assert.ok(csvText.includes('"\'+Thưởng chuyên cần"'), csvText);
});
