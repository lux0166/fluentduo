import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { CertificatesService } from '../../apps/api/src/modules/learning/application/certificates.service';
import { objectBody, testApp, valueId, valueVersion } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

function must<T>(value: T | undefined | null, label = 'Expected value'): T {
  assert.ok(value !== undefined && value !== null, label);
  return value;
}

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

async function setupCompletedEnrollmentForCertificate() {
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const a = await ctx.client(admin);
  const t = await ctx.client(teacher);
  const s = await ctx.client(student);

  // Set student cefr_target = B1
  const studentProfRes = await s.request('GET', `/api/v1/students/${student.id}`);
  assert.equal(studentProfRes.status, 200);
  const patchStudent = await s.request('PATCH', `/api/v1/students/${student.id}`, {
    contact: '0909123456',
    target_description: 'Reach B1 English',
    cefr_target: 'B1',
    version: valueVersion(studentProfRes.body),
  });
  assert.equal(patchStudent.status, 200);

  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: `CERT-${randomUUID().slice(0, 8)}`,
    title: 'General Communication B1',
    package_units: 10,
    price_vnd: 3_000_000,
    cefr_from: 'A2',
    cefr_to: 'B1',
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201);
  const courseId = valueId(courseRes.body);

  const enrollRes = await a.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: student.id, mentor_id: teacher.id, course_id: courseId },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollRes.status, 201);
  const enrollmentId = valueId(enrollRes.body);

  // Record & confirm payment so ledger + payments exist for PDPD preservation test
  const payRes = await a.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 3_000_000,
      credit_units: 10,
      method: 'bank_transfer',
      reference: `CERT-PAY-${randomUUID().slice(0, 8)}`,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  const confirmPay = await a.request(
    'POST',
    `/api/v1/payment-records/${valueId(payRes.body)}/confirmations`,
    { version: valueVersion(payRes.body), reason: 'Confirmed for F16 test' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confirmPay.status, 200);

  // Create & publish baseline assessment (A2: 40/100)
  const baseDraft = await t.request('POST', '/api/v1/assessments', {
    enrollment_id: enrollmentId,
    rubric_version: 'internal-v1',
    scores: [
      { skill: 'listening', score: 40, rationale: 'Baseline listening' },
      { skill: 'speaking', score: 40, rationale: 'Baseline speaking' },
      { skill: 'reading', score: 40, rationale: 'Baseline reading' },
      { skill: 'writing', score: 40, rationale: 'Baseline writing' },
    ],
    comment: 'Initial baseline',
  });
  assert.equal(baseDraft.status, 201, JSON.stringify(baseDraft.body));
  const baselineId = valueId(baseDraft.body);
  const pubBase = await t.request(
    'POST',
    `/api/v1/assessments/${baselineId}/publications`,
    { version: valueVersion(baseDraft.body) },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(pubBase.status, 200);

  // Create & publish learning plan with 1 stage item
  const planDraft = await t.request('POST', `/api/v1/enrollments/${enrollmentId}/learning-plans`, {
    goal: 'Achieve B1 fluency',
    base_plan_id: null,
    base_version: 0,
    items: [
      {
        skill: 'speaking',
        objective: 'Master B1 conversational fluency',
        target_score: 60,
        target_date: '2026-11-30',
      },
    ],
  });
  assert.equal(planDraft.status, 201, JSON.stringify(planDraft.body));
  const planId = valueId(planDraft.body);
  const pubPlan = await t.request(
    'POST',
    `/api/v1/learning-plans/${planId}/publications`,
    { version: valueVersion(planDraft.body) },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(pubPlan.status, 200);
  const planItems = (pubPlan.body as { items: Array<{ id: string }> }).items;
  const stageItemId = must(planItems[0], 'Expected stage item').id;

  // Create reassessment checkpoint
  const cpRes = await t.request(
    'POST',
    `/api/v1/enrollments/${enrollmentId}/reassessment-checkpoints`,
    {
      baseline_assessment_id: baselineId,
      trigger_kind: 'date',
      due_date: '2026-11-20',
      completed_lessons: null,
      reason: 'End of course check',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cpRes.status, 201, JSON.stringify(cpRes.body));
  const checkpointId = valueId(cpRes.body);

  return { admin, teacher, student, a, t, s, enrollmentId, planId, stageItemId, checkpointId };
}

test('F16: course completion certificate issuance gates, public verification, and PDF binary download', async () => {
  const { student, t, s, enrollmentId, planId, stageItemId, checkpointId } =
    await setupCompletedEnrollmentForCertificate();
  const otherStudent = await ctx.actor('student');
  const other = await ctx.client(otherStudent);

  // 1. Before completing stages, self-issuance fails
  const incompleteRes = await s.request('POST', `/api/v1/enrollments/${enrollmentId}/certificates`);
  assert.equal(incompleteRes.status, 409, JSON.stringify(incompleteRes.body));
  assert.equal(objectBody(incompleteRes.body).code, 'CERTIFICATE_STAGES_INCOMPLETE');

  // Complete the stage item
  const stageBefore = await t.request('GET', `/api/v1/learning-plans/${planId}/stage-progress`);
  assert.equal(stageBefore.status, 200);
  const stageRow = must(
    (stageBefore.body as { items: Array<{ item_id: string; version: number }> }).items.find(
      (row) => row.item_id === stageItemId,
    ),
    'Expected stage row',
  );
  const stageComplete = await t.request(
    'PUT',
    `/api/v1/learning-plans/${planId}/stage-progress/${stageItemId}`,
    {
      status: 'completed',
      reason: 'Student mastered B1 speaking',
      version: stageRow.version,
    },
  );
  assert.equal(stageComplete.status, 200, JSON.stringify(stageComplete.body));

  // 2. Without reassessment completion, fails with CERTIFICATE_REASSESSMENT_REQUIRED
  const noReassessRes = await s.request('POST', `/api/v1/enrollments/${enrollmentId}/certificates`);
  assert.equal(noReassessRes.status, 409, JSON.stringify(noReassessRes.body));
  assert.equal(objectBody(noReassessRes.body).code, 'CERTIFICATE_REASSESSMENT_REQUIRED');

  // Advance clock so reassessment is strictly after baseline & checkpoint creation
  ctx.clock.instant = new Date('2026-10-24T01:00:00Z');

  // Complete reassessment with B1 score (55/100 -> B1)
  const finalDraft = await t.request('POST', '/api/v1/assessments', {
    enrollment_id: enrollmentId,
    rubric_version: 'internal-v1',
    scores: [
      { skill: 'listening', score: 55, rationale: 'Passed B1' },
      { skill: 'speaking', score: 58, rationale: 'Passed B1' },
      { skill: 'reading', score: 56, rationale: 'Passed B1' },
      { skill: 'writing', score: 55, rationale: 'Passed B1' },
    ],
    comment: 'Reached B1 target',
  });
  assert.equal(finalDraft.status, 201);
  const finalId = valueId(finalDraft.body);
  const pubFinal = await t.request(
    'POST',
    `/api/v1/assessments/${finalId}/publications`,
    { version: valueVersion(finalDraft.body) },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(pubFinal.status, 200);

  const completeCp = await t.request(
    'POST',
    `/api/v1/reassessment-checkpoints/${checkpointId}/completions`,
    { assessment_id: finalId },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(completeCp.status, 200, JSON.stringify(completeCp.body));

  // 3. Issue certificate succeeds (201)
  const issueRes = await s.request('POST', `/api/v1/enrollments/${enrollmentId}/certificates`);
  assert.equal(issueRes.status, 201, JSON.stringify(issueRes.body));
  const cert = objectBody(issueRes.body);
  assert.equal(cert.enrollment_id, enrollmentId);
  assert.equal(cert.student_id, student.id);
  assert.equal(cert.cefr_achieved, 'B1');
  assert.equal(typeof cert.certificate_code, 'string');

  // 4. Public verification endpoint works without auth
  const publicVerify = await fetch(
    `${ctx.base}/api/v1/public/certificates/${encodeURIComponent(String(cert.certificate_code))}`,
  );
  assert.equal(publicVerify.status, 200);
  const publicJson = objectBody(await publicVerify.json());
  assert.equal(publicJson.certificate_code, cert.certificate_code);
  assert.equal(publicJson.student_name_snapshot, student.display_name);
  assert.equal(publicJson.course_title_snapshot, 'General Communication B1');
  assert.equal(publicJson.valid, true);

  // 5. Other student cannot download PDF
  const otherPdf = await other.request('GET', `/api/v1/certificates/${cert.id}/download.pdf`);
  assert.equal(otherPdf.status, 404);

  // 6. Owner downloads pure PDF binary
  const pdfResult = await ctx.app.get(CertificatesService).downloadPdf(student, String(cert.id));
  assert.ok(pdfResult.filename.endsWith('.pdf'));
  assert.ok(pdfResult.pdfBuffer.subarray(0, 8).toString('latin1').startsWith('%PDF-1.4'));
  assert.ok(pdfResult.pdfBuffer.toString('latin1').includes(String(cert.certificate_code)));
});

test('F16: student self-edit display_name enforces monthly cap, PDPD export stores JSON with 7d TTL, and anonymize_delete scrubs PII while preserving financial ledgers', async () => {
  const { student, a, s, enrollmentId } = await setupCompletedEnrollmentForCertificate();
  const otherStudent = await ctx.actor('student');
  const other = await ctx.client(otherStudent);

  // 1. Student self-edit display_name: 2 edits allowed, 3rd within 30 days blocked
  const p1 = await s.request('GET', `/api/v1/students/${student.id}`);
  assert.equal(p1.status, 200);
  const edit1 = await s.request('PATCH', `/api/v1/students/${student.id}`, {
    display_name: 'Student Name One',
    version: valueVersion(p1.body),
  });
  assert.equal(edit1.status, 200, JSON.stringify(edit1.body));
  assert.equal(objectBody(edit1.body).display_name, 'Student Name One');

  const edit2 = await s.request('PATCH', `/api/v1/students/${student.id}`, {
    display_name: 'Student Name Two',
    version: valueVersion(edit1.body),
  });
  assert.equal(edit2.status, 200, JSON.stringify(edit2.body));
  assert.equal(objectBody(edit2.body).display_name, 'Student Name Two');

  const edit3 = await s.request('PATCH', `/api/v1/students/${student.id}`, {
    display_name: 'Student Name Three',
    version: valueVersion(edit2.body),
  });
  assert.equal(edit3.status, 409, JSON.stringify(edit3.body));
  assert.equal(objectBody(edit3.body).code, 'DISPLAY_NAME_CHANGE_LIMIT_REACHED');

  // 2. PDPD Data Export
  const exportRes = await s.request('POST', '/api/v1/privacy/exports', {});
  assert.equal(exportRes.status, 201, JSON.stringify(exportRes.body));
  const exportReq = objectBody(exportRes.body);
  assert.equal(exportReq.kind, 'export');
  assert.equal(exportReq.status, 'completed');
  assert.ok(exportReq.expires_at);

  const downloadRes = await s.request('GET', `/api/v1/privacy/exports/${exportReq.id}/download`);
  assert.equal(downloadRes.status, 200, JSON.stringify(downloadRes.body));
  const exported = objectBody(downloadRes.body);
  assert.equal(objectBody(exported.user).id, student.id);
  assert.equal(objectBody(exported.user).display_name, 'Student Name Two');
  assert.ok(Array.isArray(exported.enrollments));
  assert.ok(Array.isArray(exported.payment_records));
  assert.equal((exported.payment_records as unknown[]).length, 1);

  // Other user cannot download
  const otherDownload = await other.request(
    'GET',
    `/api/v1/privacy/exports/${exportReq.id}/download`,
  );
  assert.equal(otherDownload.status, 404);

  // Snapshot financial/audit counts before anonymize_delete
  const paymentsBefore = must(
    (
      await ctx.fixtures.query<{ count: number; total: string }>(
        'SELECT COUNT(*)::int AS count, COALESCE(SUM(amount_vnd), 0)::text AS total FROM payment_records WHERE enrollment_id = $1',
        [enrollmentId],
      )
    ).rows[0],
  );
  const movementsBefore = must(
    (
      await ctx.fixtures.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM credit_movements cm
         JOIN payment_records p ON p.id = cm.payment_id
         WHERE p.enrollment_id = $1`,
        [enrollmentId],
      )
    ).rows[0],
  );
  const auditBefore = must(
    (
      await ctx.fixtures.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM audit_events WHERE actor_id = $1',
        [student.id],
      )
    ).rows[0],
  );

  // 3. Anonymize-delete request
  const delRes = await s.request('POST', '/api/v1/privacy/deletion-requests', {
    reason: 'PDPD right to erasure',
  });
  assert.equal(delRes.status, 201, JSON.stringify(delRes.body));
  assert.equal(objectBody(delRes.body).kind, 'anonymize_delete');
  assert.equal(objectBody(delRes.body).status, 'completed');

  // Verify user PII scrubbed and status blocked
  const userAfter = must(
    (
      await ctx.fixtures.query<{ email: string; display_name: string; status: string }>(
        'SELECT email, display_name, status FROM users WHERE id = $1',
        [student.id],
      )
    ).rows[0],
  );
  assert.equal(userAfter.status, 'blocked');
  assert.ok(userAfter.email.startsWith(`deleted-${student.id}@`));
  assert.notEqual(userAfter.display_name, 'Student Name Two');

  const profileAfter = must(
    (
      await ctx.fixtures.query<{ contact: string | null; target_description: string }>(
        'SELECT contact, target_description FROM student_profiles WHERE user_id = $1',
        [student.id],
      )
    ).rows[0],
  );
  assert.equal(profileAfter.contact, null);
  assert.equal(profileAfter.target_description, '');

  // All sessions revoked -> subsequent authenticated request returns 401
  const activeSessions = must(
    (
      await ctx.fixtures.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM sessions WHERE user_id = $1 AND revoked_at IS NULL',
        [student.id],
      )
    ).rows[0],
  );
  assert.equal(activeSessions.count, 0);

  const afterSessionCheck = await s.request('GET', '/api/v1/auth/me');
  assert.equal(afterSessionCheck.status, 401);

  // Financial ledgers and audit events preserved intact
  const paymentsAfter = must(
    (
      await ctx.fixtures.query<{ count: number; total: string }>(
        'SELECT COUNT(*)::int AS count, COALESCE(SUM(amount_vnd), 0)::text AS total FROM payment_records WHERE enrollment_id = $1',
        [enrollmentId],
      )
    ).rows[0],
  );
  const movementsAfter = must(
    (
      await ctx.fixtures.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM credit_movements cm
         JOIN payment_records p ON p.id = cm.payment_id
         WHERE p.enrollment_id = $1`,
        [enrollmentId],
      )
    ).rows[0],
  );
  const auditAfter = must(
    (
      await ctx.fixtures.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM audit_events WHERE actor_id = $1',
        [student.id],
      )
    ).rows[0],
  );
  assert.deepEqual(paymentsAfter, paymentsBefore);
  assert.deepEqual(movementsAfter, movementsBefore);
  assert.ok(auditAfter.count >= auditBefore.count);

  // Admin can still read payment records for accounting
  const adminPayments = await a.request(
    'GET',
    `/api/v1/payment-records?enrollment_id=${enrollmentId}`,
  );
  assert.equal(adminPayments.status, 200);
});

test('V3-06: certificate target_cefr prefers enrollment-linked PCE framework over NULL-enrollment framework and course.cefr_to', async () => {
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const a = await ctx.client(admin);
  const s = await ctx.client(student);

  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: `PCE-CERT-${randomUUID().slice(0, 8)}`,
    title: 'Wide Range Trial C1',
    package_units: 10,
    price_vnd: 2_000_000,
    lesson_duration_minutes: 60,
    cefr_from: 'A1',
    cefr_to: 'C1',
  });
  assert.equal(courseRes.status, 201);
  const courseId = valueId(courseRes.body);

  const enrRes = await a.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: student.id,
      mentor_id: teacher.id,
      course_id: courseId,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrRes.status, 201);
  const enrollmentId = valueId(enrRes.body);

  // Insert an enrollment-linked framework (target_cefr = B2) created earlier AND a newer NULL-enrollment framework (target_cefr = A2).
  // PostgreSQL ORDER BY (enrollment_id = e.id) DESC without NULLS LAST / CASE would wrongly sort NULL first!
  await ctx.fixtures.query(
    `INSERT INTO curriculum_frameworks (
       student_id, enrollment_id, assessment_mode, status, entry_cefr, target_cefr,
       learner_profile_json, roadmap_json, validation_report_json, provenance, created_at
     ) VALUES
     ($1, $2, 'quick', 'draft_preview', 'B1', 'B2', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, 'deterministic_fallback', NOW() - INTERVAL '2 minutes'),
     ($1, NULL, 'quick', 'draft_preview', 'A1', 'A2', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, 'deterministic_fallback', NOW())`,
    [student.id, enrollmentId],
  );

  const certRes = await s.request('GET', `/api/v1/enrollments/${enrollmentId}/certificates`);
  assert.equal(certRes.status, 200);
  const body = objectBody(certRes.body);
  const eligibility = objectBody(body.eligibility);
  assert.equal(eligibility.target_cefr, 'B2');
});
