import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { objectBody, testApp, valueId, valueVersion } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

const idem = () => ({ 'Idempotency-Key': randomUUID() });

async function createScopedAdmin(
  superAdminClient: Awaited<ReturnType<typeof ctx.client>>,
  slug: string,
  name: string,
  permissions: string[],
) {
  const roleRes = await superAdminClient.request('POST', '/api/v1/admin/roles', {
    slug,
    name,
    permissions,
  });
  assert.equal(roleRes.status, 201, JSON.stringify(roleRes.body));
  const roleId = valueId(roleRes.body);

  const actor = await ctx.actor('admin');
  const detail = await superAdminClient.request('GET', `/api/v1/users/${actor.id}`);
  assert.equal(detail.status, 200);
  const updateRes = await superAdminClient.request('PUT', `/api/v1/users/${actor.id}/roles`, {
    version: valueVersion(detail.body),
    roles: ['admin'],
    admin_role_ids: [roleId],
    reason: `Scope test admin to ${slug}`,
  });
  assert.equal(updateRes.status, 200, JSON.stringify(updateRes.body));
  return ctx.client(actor);
}

test('F1.1 integration: /api/v1/admin/dashboard redacts unauthorized billing, scheduling, and admissions metrics', async () => {
  ctx.clock.instant = new Date('2026-10-24T10:00:00.000Z');
  const superAdmin = await ctx.actor('admin');
  const superClient = await ctx.client(superAdmin);

  const student = await ctx.actor('student');
  const teacher = await ctx.actor('teacher');
  const courseId = randomUUID();
  const enrollmentId = randomUUID();

  await ctx.fixtures.query(
    "INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,'S1 Dashboard Course',4,1600000)",
    [courseId, `S1-DASH-${courseId.slice(0, 8)}`],
  );
  await ctx.fixtures.query(
    "INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd) VALUES($1,$2,$3,$4,'S1 Dashboard Course',4,1600000)",
    [enrollmentId, student.id, teacher.id, courseId],
  );

  // Confirmed + pending payment + bank exception
  await ctx.fixtures.query(
    `INSERT INTO payment_records(id,enrollment_id,amount_vnd,credit_units,method,reference,status,confirmed_by,confirmed_at,created_at)
     VALUES($1::uuid,$2,1600000,4,'cash',$1::text,'confirmed',$3,'2026-10-24T01:00:00Z','2026-10-24T00:30:00Z')`,
    [randomUUID(), enrollmentId, superAdmin.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO payment_records(id,enrollment_id,amount_vnd,credit_units,method,reference,status,created_at)
     VALUES($1::uuid,$2,800000,2,'bank_transfer',$1::text,'pending','2026-10-24T02:00:00Z')`,
    [randomUUID(), enrollmentId],
  );
  const webhookId = randomUUID();
  await ctx.fixtures.query(
    "INSERT INTO payment_webhook_events(id,provider,account_number,provider_tx_id,amount_vnd,occurred_at) VALUES($1,'vietqr_sandbox','0000123456789',$2,500000,$3)",
    [webhookId, `TX-${webhookId}`, ctx.clock.instant],
  );
  await ctx.fixtures.query(
    "UPDATE payment_webhook_events SET status='needs_review',version=2,exception_code='ORDER_NOT_FOUND' WHERE id=$1",
    [webhookId],
  );

  // Lesson today + overdue
  const avId = randomUUID();
  await ctx.fixtures.query(
    "INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,'2026-10-24T02:00:00Z','2026-10-24T03:00:00Z')",
    [avId, teacher.id],
  );
  await ctx.fixtures.query(
    "INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status) VALUES($1,$2,$3,'2026-10-24T02:00:00Z','scheduled')",
    [randomUUID(), enrollmentId, avId],
  );

  // Admission request
  const admissionId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO admission_requests(id,kind,display_name,email,motivation,availability,status,request_key,request_hash)
     VALUES($1,'student','S1 Applicant',$2,'IELTS','Evenings','pending',$3,'s1-hash')`,
    [admissionId, `s1-adm-${admissionId}@example.invalid`, randomUUID()],
  );

  const dashPath = '/api/v1/admin/dashboard?from=2026-10-24&to=2026-10-24';

  // 1. Academic ops admin (no billing.view)
  const academicClient = await createScopedAdmin(
    superClient,
    `s1_acad_${randomUUID().slice(0, 8)}`,
    'S1 Academic Ops',
    ['dashboard.view', 'scheduling.view', 'admissions.view'],
  );
  const academicRes = await academicClient.request('GET', dashPath);
  assert.equal(academicRes.status, 200);
  const academicData = objectBody(academicRes.body);
  assert.deepEqual(academicData.receipts, { amount_vnd: 0, count: 0 });
  assert.deepEqual(academicData.refunds, { amount_vnd: 0, count: 0 });
  assert.equal(academicData.bank_exceptions, 0);
  assert.deepEqual(academicData.pending_payments, { count: 0, items: [] });
  assert.deepEqual(academicData.pending_refunds, { count: 0, items: [] });
  assert.deepEqual(academicData.low_credits, { count: 0, items: [] });
  const academicSeries = academicData.series as Array<Record<string, number>>;
  assert.ok(academicSeries.every((p) => p.receipts_vnd === 0 && p.refunds_vnd === 0));
  assert.ok(Number(objectBody(academicData.lessons_today).count) >= 1);
  assert.ok(Number(objectBody(academicData.overdue_lessons).count) >= 1);
  assert.ok(Number(objectBody(academicData.admissions).pending) >= 1);
  assert.deepEqual(academicData.visible_sections, {
    billing: false,
    scheduling: true,
    admissions: true,
  });

  // 2. Finance admin (billing.view only; no scheduling.view or admissions.view)
  const financeClient = await createScopedAdmin(
    superClient,
    `s1_fin_${randomUUID().slice(0, 8)}`,
    'S1 Finance Ops',
    ['dashboard.view', 'billing.view'],
  );
  const financeRes = await financeClient.request('GET', dashPath);
  assert.equal(financeRes.status, 200);
  const financeData = objectBody(financeRes.body);
  assert.ok(Number(objectBody(financeData.receipts).amount_vnd) >= 1_600_000);
  assert.ok(Number(financeData.bank_exceptions) >= 1);
  assert.ok(Number(objectBody(financeData.pending_payments).count) >= 1);
  assert.deepEqual(financeData.lessons_today, { count: 0, items: [] });
  assert.deepEqual(financeData.overdue_lessons, { count: 0, items: [] });
  assert.deepEqual(financeData.lessons_summary, {
    completed: 0,
    scheduled: 0,
    no_show: 0,
    cancelled: 0,
  });
  assert.deepEqual(financeData.admissions, { pending: 0, needs_information: 0 });
  const financeSeries = financeData.series as Array<Record<string, number>>;
  assert.ok(
    financeSeries.every(
      (p) => p.lessons_completed === 0 && p.lessons_scheduled === 0 && p.lessons_no_show === 0,
    ),
  );
  assert.deepEqual(financeData.visible_sections, {
    billing: true,
    scheduling: false,
    admissions: false,
  });

  // 3. Super admin sees everything
  const superRes = await superClient.request('GET', dashPath);
  assert.equal(superRes.status, 200);
  const superData = objectBody(superRes.body);
  assert.ok(Number(objectBody(superData.receipts).amount_vnd) >= 1_600_000);
  assert.ok(Number(objectBody(superData.lessons_today).count) >= 1);
  assert.ok(Number(objectBody(superData.admissions).pending) >= 1);
  assert.deepEqual(superData.visible_sections, {
    billing: true,
    scheduling: true,
    admissions: true,
  });
});

test('F1.2 integration: DB ai_runtime_settings governs AiConversationService and KanbanService at runtime', async () => {
  ctx.clock.instant = new Date('2026-10-25T08:00:00.000Z');
  const admin = await ctx.actor('admin');
  const student = await ctx.actor('student');
  const teacher = await ctx.actor('teacher');
  const adminClient = await ctx.client(admin);
  const studentClient = await ctx.client(student);

  const courseId = randomUUID();
  const enrollmentId = randomUUID();
  await ctx.fixtures.query(
    "INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,'S1 AI Course',4,1200000)",
    [courseId, `S1-AI-${courseId.slice(0, 8)}`],
  );
  await ctx.fixtures.query(
    "INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd) VALUES($1,$2,$3,$4,'S1 AI Course',4,1200000)",
    [enrollmentId, student.id, teacher.id, courseId],
  );

  const getSettings = async () => {
    const res = await adminClient.request('GET', '/api/v1/admin/ai-settings');
    assert.equal(res.status, 200);
    return objectBody(res.body);
  };

  try {
    const initial = await getSettings();

    // 1. Disable AI in DB settings -> both conversation and kanban block with AI_DISABLED
    const disableRes = await adminClient.request(
      'PUT',
      '/api/v1/admin/ai-settings',
      {
        version: Number(initial.version),
        ai_enabled: false,
        execution_mode: 'fixture',
        provider: 'deterministic_fixture',
        api_url: null,
        model: 'fluentduo-fixture-v1',
        daily_user_limit: 30,
        learner_daily_limit: 25,
        max_input_chars: 12000,
        max_audio_bytes: 5242880,
        audio_mode: 'browser_only',
        consent_default: 'allowed',
        tts_model: null,
        tts_voice: null,
        tts_api_url: null,
        timeout_ms: 8000,
      },
      idem(),
    );
    assert.equal(disableRes.status, 200, JSON.stringify(disableRes.body));

    const convDisabled = await studentClient.request(
      'POST',
      '/api/v1/ai-practice/conversations',
      { enrollment_id: enrollmentId, scenario_kind: 'free_talk', difficulty_band: 'core' },
      idem(),
    );
    assert.equal(convDisabled.status, 503);
    assert.equal(objectBody(convDisabled.body).code, 'AI_DISABLED');

    const boardDisabled = await studentClient.request(
      'GET',
      `/api/v1/enrollments/${enrollmentId}/kanban`,
    );
    assert.equal(boardDisabled.status, 200);
    assert.equal(objectBody(boardDisabled.body).ai_ready, false);
    assert.equal(objectBody(boardDisabled.body).ai_block_reason, 'ai_disabled');

    const syncDisabled = await studentClient.request(
      'POST',
      `/api/v1/enrollments/${enrollmentId}/kanban/sync-ai`,
      {},
    );
    assert.equal(syncDisabled.status, 503);
    assert.equal(objectBody(syncDisabled.body).code, 'AI_DISABLED');

    // 2. Enable AI in DB with consent_default='required' and learner_daily_limit=1
    const strictRes = await adminClient.request(
      'PUT',
      '/api/v1/admin/ai-settings',
      {
        version: valueVersion(disableRes.body),
        ai_enabled: true,
        execution_mode: 'fixture',
        provider: 'deterministic_fixture',
        api_url: null,
        model: 'fluentduo-fixture-v1',
        daily_user_limit: 30,
        learner_daily_limit: 1,
        max_input_chars: 12000,
        max_audio_bytes: 5242880,
        audio_mode: 'browser_only',
        consent_default: 'required',
        tts_model: null,
        tts_voice: null,
        tts_api_url: null,
        timeout_ms: 8000,
      },
      idem(),
    );
    assert.equal(strictRes.status, 200, JSON.stringify(strictRes.body));

    const convNoConsent = await studentClient.request(
      'POST',
      '/api/v1/ai-practice/conversations',
      { enrollment_id: enrollmentId, scenario_kind: 'free_talk', difficulty_band: 'core' },
      idem(),
    );
    assert.equal(convNoConsent.status, 409);
    assert.equal(objectBody(convNoConsent.body).code, 'AI_CONSENT_REQUIRED');

    const boardNoConsent = await studentClient.request(
      'GET',
      `/api/v1/enrollments/${enrollmentId}/kanban`,
    );
    assert.equal(boardNoConsent.status, 200);
    assert.equal(objectBody(boardNoConsent.body).ai_ready, false);
    assert.equal(objectBody(boardNoConsent.body).ai_block_reason, 'consent_required');

    const syncNoConsent = await studentClient.request(
      'POST',
      `/api/v1/enrollments/${enrollmentId}/kanban/sync-ai`,
      {},
    );
    assert.equal(syncNoConsent.status, 409);
    assert.equal(objectBody(syncNoConsent.body).code, 'AI_CONSENT_REQUIRED');

    // 3. Grant explicit consent -> 1st conversation succeeds, 2nd hits DB learner_daily_limit=1
    const grantConsent = await studentClient.request(
      'PUT',
      `/api/v1/enrollments/${enrollmentId}/ai-consent`,
      { allowed: true, version: 0 },
      idem(),
    );
    assert.equal(grantConsent.status, 200, JSON.stringify(grantConsent.body));

    const conv1 = await studentClient.request(
      'POST',
      '/api/v1/ai-practice/conversations',
      { enrollment_id: enrollmentId, scenario_kind: 'free_talk', difficulty_band: 'core' },
      idem(),
    );
    assert.equal(conv1.status, 201, JSON.stringify(conv1.body));

    const conv2 = await studentClient.request(
      'POST',
      '/api/v1/ai-practice/conversations',
      { enrollment_id: enrollmentId, scenario_kind: 'free_talk', difficulty_band: 'core' },
      idem(),
    );
    assert.equal(conv2.status, 429);
    assert.equal(objectBody(conv2.body).code, 'AI_DAILY_LIMIT');
  } finally {
    const latest = await getSettings();
    await adminClient.request(
      'POST',
      '/api/v1/admin/ai-settings/reset',
      { version: Number(latest.version) },
      idem(),
    );
  }
});

test('F1.3 integration: inactive course visibility is scoped to academics admins and role removal cleans up future lessons & unbooked availabilities', async () => {
  ctx.clock.instant = new Date('2026-10-26T08:00:00.000Z');
  const superAdmin = await ctx.actor('admin');
  const superClient = await ctx.client(superAdmin);
  const student = await ctx.actor('student');
  const teacher = await ctx.actor('teacher');
  const studentClient = await ctx.client(student);
  const teacherClient = await ctx.client(teacher);

  // Create active & inactive courses
  const activeRes = await superClient.request('POST', '/api/v1/courses', {
    code: `S1-ACT-${randomUUID().slice(0, 8)}`,
    title: 'S1 Active Course',
    package_units: 4,
    price_vnd: 1200000,
  });
  assert.equal(activeRes.status, 201);
  const activeCourseId = valueId(activeRes.body);

  const inactiveRes = await superClient.request('POST', '/api/v1/courses', {
    code: `S1-INACT-${randomUUID().slice(0, 8)}`,
    title: 'S1 Hidden Course',
    package_units: 4,
    price_vnd: 1200000,
  });
  assert.equal(inactiveRes.status, 201);
  const inactiveCourseId = valueId(inactiveRes.body);
  const deactivateRes = await superClient.request('PATCH', `/api/v1/courses/${inactiveCourseId}`, {
    active: false,
    version: valueVersion(inactiveRes.body),
    reason: 'Hide from non-academics catalog',
  });
  assert.equal(deactivateRes.status, 200);

  // Student & teacher cannot query status=inactive and omit-status only returns active courses
  for (const client of [studentClient, teacherClient]) {
    const denied = await client.request('GET', '/api/v1/courses?status=inactive');
    assert.equal(denied.status, 403);
    assert.equal(objectBody(denied.body).code, 'FORBIDDEN');

    const defaultList = await client.request('GET', '/api/v1/courses?limit=50');
    assert.equal(defaultList.status, 200);
    const items = objectBody(defaultList.body).items as Array<{ id: string; active: boolean }>;
    assert.ok(items.some((c) => c.id === activeCourseId));
    assert.equal(
      items.some((c) => c.id === inactiveCourseId),
      false,
      'Inactive course must not leak to students or teachers',
    );
  }

  // Billing-only admin cannot query status=inactive either
  const billingOnlyClient = await createScopedAdmin(
    superClient,
    `s1_bill_course_${randomUUID().slice(0, 8)}`,
    'S1 Billing Only',
    ['billing.view'],
  );
  const billingDenied = await billingOnlyClient.request('GET', '/api/v1/courses?status=inactive');
  assert.equal(billingDenied.status, 403);

  // Super admin (with academics.view) CAN query status=inactive
  const adminInactive = await superClient.request(
    'GET',
    '/api/v1/courses?status=inactive&limit=50',
  );
  assert.equal(adminInactive.status, 200);
  assert.ok(
    (objectBody(adminInactive.body).items as Array<{ id: string }>).some(
      (c) => c.id === inactiveCourseId,
    ),
  );

  // --- Role-removal cleanup: removing 'teacher' role ---
  const enrollmentRes = await superClient.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: student.id,
      mentor_id: teacher.id,
      course_id: activeCourseId,
    },
    idem(),
  );
  assert.equal(enrollmentRes.status, 201, JSON.stringify(enrollmentRes.body));
  const enrollmentId = valueId(enrollmentRes.body);

  // Fund enrollment with 4 credits via confirmed payment
  const payRes = await superClient.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 1200000,
      credit_units: 4,
      method: 'cash',
      reference: `S1-PAY-${randomUUID()}`,
    },
    idem(),
  );
  assert.equal(payRes.status, 201);
  const confirmRes = await superClient.request(
    'POST',
    `/api/v1/payment-records/${valueId(payRes.body)}/confirmations`,
    { version: valueVersion(payRes.body), reason: 'Fund S1 role-removal test' },
    idem(),
  );
  assert.equal(confirmRes.status, 200);

  // Teacher creates 2 future availabilities: one booked, one unbooked
  const bookedAvRes = await teacherClient.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-28T02:00:00.000Z',
    ends_at: '2026-10-28T03:00:00.000Z',
  });
  assert.equal(bookedAvRes.status, 201, JSON.stringify(bookedAvRes.body));
  const bookedAvId = valueId(bookedAvRes.body);

  const unbookedAvRes = await teacherClient.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-29T02:00:00.000Z',
    ends_at: '2026-10-29T03:00:00.000Z',
  });
  assert.equal(unbookedAvRes.status, 201, JSON.stringify(unbookedAvRes.body));
  const unbookedAvId = valueId(unbookedAvRes.body);

  // Student books the future lesson on bookedAvId (reserves 1 credit)
  const bookRes = await studentClient.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: bookedAvId,
      starts_at: '2026-10-28T02:00:00.000Z',
    },
    idem(),
  );
  assert.equal(bookRes.status, 201, JSON.stringify(bookRes.body));
  const teacherLessonId = valueId(bookRes.body);

  // Verify credit reserved before role removal
  const beforeCredit = await ctx.fixtures.query<{ available: number; reserved: number }>(
    'SELECT SUM(available_delta)::int AS available, SUM(reserved_delta)::int AS reserved FROM credit_entries WHERE enrollment_id=$1',
    [enrollmentId],
  );
  assert.deepEqual(beforeCredit.rows[0], { available: 3, reserved: 1 });

  // Remove 'teacher' role from teacher (assign only 'student')
  const teacherDetail = await superClient.request('GET', `/api/v1/users/${teacher.id}`);
  assert.equal(teacherDetail.status, 200);
  const removeTeacherRole = await superClient.request('PUT', `/api/v1/users/${teacher.id}/roles`, {
    version: valueVersion(teacherDetail.body),
    roles: ['student'],
    reason: 'Teacher offboarded from teaching role',
  });
  assert.equal(removeTeacherRole.status, 200, JSON.stringify(removeTeacherRole.body));

  // Verify lesson cancelled, credit released, reminders cancelled, unbooked availability deleted
  const lessonAfter = await ctx.fixtures.query<{
    status: string;
    cancellation_policy: string;
    cancellation_reason: string;
  }>('SELECT status,cancellation_policy,cancellation_reason FROM lessons WHERE id=$1', [
    teacherLessonId,
  ]);
  assert.deepEqual(lessonAfter.rows[0], {
    status: 'cancelled',
    cancellation_policy: 'refundable',
    cancellation_reason: 'Role removed',
  });

  const afterCredit = await ctx.fixtures.query<{ available: number; reserved: number }>(
    'SELECT SUM(available_delta)::int AS available, SUM(reserved_delta)::int AS reserved FROM credit_entries WHERE enrollment_id=$1',
    [enrollmentId],
  );
  assert.deepEqual(afterCredit.rows[0], { available: 4, reserved: 0 });

  const avsAfter = await ctx.fixtures.query<{ id: string }>(
    'SELECT id FROM teacher_availabilities WHERE id=ANY($1::uuid[])',
    [[bookedAvId, unbookedAvId]],
  );
  assert.deepEqual(
    avsAfter.rows.map((r) => r.id),
    [bookedAvId],
    'Unbooked future availability must be deleted while booked availability remains for FK integrity',
  );

  // --- Role-removal cleanup: removing 'student' role ---
  const teacher2 = await ctx.actor('teacher');
  const teacher2Client = await ctx.client(teacher2);
  const av2Res = await teacher2Client.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher2.id,
    starts_at: '2026-10-30T02:00:00.000Z',
    ends_at: '2026-10-30T03:00:00.000Z',
  });
  assert.equal(av2Res.status, 201);
  const av2Id = valueId(av2Res.body);

  // Update enrollment mentor to teacher2? Or create second enrollment for student with teacher2
  const enrollment2Res = await superClient.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: student.id,
      mentor_id: teacher2.id,
      course_id: activeCourseId,
    },
    idem(),
  );
  assert.equal(enrollment2Res.status, 201);
  const enrollment2Id = valueId(enrollment2Res.body);
  const pay2Res = await superClient.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollment2Id,
      amount_vnd: 1200000,
      credit_units: 4,
      method: 'cash',
      reference: `S1-PAY2-${randomUUID()}`,
    },
    idem(),
  );
  assert.equal(pay2Res.status, 201);
  const confirm2Res = await superClient.request(
    'POST',
    `/api/v1/payment-records/${valueId(pay2Res.body)}/confirmations`,
    { version: valueVersion(pay2Res.body), reason: 'Fund S1 student role-removal test' },
    idem(),
  );
  assert.equal(confirm2Res.status, 200);

  const book2Res = await studentClient.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollment2Id,
      availability_id: av2Id,
      starts_at: '2026-10-30T02:00:00.000Z',
    },
    idem(),
  );
  assert.equal(book2Res.status, 201);
  const studentLessonId = valueId(book2Res.body);

  const studentDetail = await superClient.request('GET', `/api/v1/users/${student.id}`);
  assert.equal(studentDetail.status, 200);
  const removeStudentRole = await superClient.request('PUT', `/api/v1/users/${student.id}/roles`, {
    version: valueVersion(studentDetail.body),
    roles: ['teacher'],
    reason: 'Learner switched out of student role',
  });
  assert.equal(removeStudentRole.status, 200, JSON.stringify(removeStudentRole.body));

  const studentLessonAfter = await ctx.fixtures.query<{ status: string }>(
    'SELECT status FROM lessons WHERE id=$1',
    [studentLessonId],
  );
  assert.equal(studentLessonAfter.rows[0]?.status, 'cancelled');

  const studentCreditAfter = await ctx.fixtures.query<{ available: number; reserved: number }>(
    'SELECT SUM(available_delta)::int AS available, SUM(reserved_delta)::int AS reserved FROM credit_entries WHERE enrollment_id=$1',
    [enrollment2Id],
  );
  assert.deepEqual(studentCreditAfter.rows[0], { available: 4, reserved: 0 });
});
