import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { CurriculumPlannerService } from '../../apps/api/src/modules/pce/application/curriculum-planner.service';
import { STAGE1_PREVIEW_DISCLAIMER } from '../../apps/api/src/modules/pce/application/pce-content-generator.service';
import { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';
import { objectBody, testApp } from '../helpers/test-app';

test('PCE Release 1 end-to-end: 3-mode onboarding -> Stage 1 preview -> Stage 2 HITL hiding -> Teacher 403/409/approve & learning_plans sync -> R2 206/416 streaming', async (t) => {
  const tempR2Dir = await mkdtemp(join(tmpdir(), 'fluentduo-pce-hitl-r2-'));
  t.after(() => rm(tempR2Dir, { recursive: true, force: true }));

  const ctx = await testApp(process.env, {
    FIRST_CONVERSATION_ENABLED: 'true',
    FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
    AI_ENABLED: 'false',
    AI_EXECUTION_MODE: 'disabled',
    R2_STORAGE_MODE: 'local',
    R2_LOCAL_DIR: tempR2Dir,
    R2_KEY_PREFIX: 'pce-hitl',
  });
  t.after(() => ctx.close());

  const student = await ctx.actor('student');
  const assignedTeacher = await ctx.actor('teacher');
  const unassignedTeacher = await ctx.actor('teacher');

  const studentClient = await ctx.client(student);
  const teacherClient = await ctx.client(assignedTeacher);
  const otherTeacherClient = await ctx.client(unassignedTeacher);

  // 1. Non-admission student gets available: true on GET /student/first-conversation
  const fcInit = await studentClient.request('GET', '/api/v1/student/first-conversation');
  assert.equal(fcInit.status, 200);
  const fc0 = objectBody(fcInit.body);
  assert.equal(fc0.available, true);
  assert.equal(fc0.assessment_mode, 'full');
  assert.equal(fc0.assessment_satisfied, false);

  // Advance interview to portrait step
  const step1 = await studentClient.request(
    'PATCH',
    '/api/v1/student/first-conversation',
    { action: 'answer', version: 1, answer: { step: 'goal', goal: 'work' } },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(step1.status, 204);

  const step2 = await studentClient.request(
    'PATCH',
    '/api/v1/student/first-conversation',
    {
      action: 'answer',
      version: 2,
      answer: {
        step: 'scenario',
        scenario: 'Họp dự án tiếng Anh hằng tuần',
        scenario_choice: 'work_meeting',
      },
    },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(step2.status, 204);

  const step3 = await studentClient.request(
    'PATCH',
    '/api/v1/student/first-conversation',
    {
      action: 'answer',
      version: 3,
      answer: { step: 'time', capacity: { mode: 'known', days: 3, minutes: 45 } },
    },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(step3.status, 204);

  // Policy skip mode has been removed -> returns 422
  const badSkip = await studentClient.request(
    'PATCH',
    '/api/v1/student/first-conversation',
    { action: 'select_assessment_mode', version: 4, mode: 'policy_skip', skip_reason: 'short' },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(badSkip.status, 422);

  const removedSkip = await studentClient.request(
    'PATCH',
    '/api/v1/student/first-conversation',
    {
      action: 'select_assessment_mode',
      version: 4,
      mode: 'policy_skip',
      skip_reason: 'Đã nộp chứng chỉ TOEIC 790 được trung tâm xác nhận',
      declared_certificate: 'TOEIC 790',
    },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(removedSkip.status, 422);

  // Select quick mode, complete entry listening check, and complete onboarding directly -> Stage 1 synthesized
  const quickModeRes = await studentClient.request(
    'PATCH',
    '/api/v1/student/first-conversation',
    { action: 'select_assessment_mode', version: 4, mode: 'quick' },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(quickModeRes.status, 204);

  const startAssessRes = await studentClient.request(
    'PATCH',
    '/api/v1/student/first-conversation/assessment',
    { action: 'start', mode: 'quick' },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(startAssessRes.status, 204);

  const submitListeningRes = await studentClient.request(
    'PATCH',
    '/api/v1/student/first-conversation/assessment',
    {
      action: 'submit_listening',
      version: 1,
      answers: { purpose: 'a', category: 'b', time: 'b', preparation: 'b' },
    },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(submitListeningRes.status, 204);

  const completeRes = await studentClient.request(
    'PATCH',
    '/api/v1/student/first-conversation',
    { action: 'complete', version: 5 },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(completeRes.status, 204);

  const fcAfterAssess = objectBody(
    (await studentClient.request('GET', '/api/v1/student/first-conversation')).body,
  );
  assert.equal(fcAfterAssess.step, 'completed');
  assert.equal(fcAfterAssess.assessment_mode, 'quick');
  assert.equal(fcAfterAssess.assessment_satisfied, true);
  assert.ok(typeof fcAfterAssess.stage1_framework_id === 'string');

  // 2. GET /student/pce/roadmap returns Stage 1 preview + Vietnamese disclaimer, 0 approved modules
  const roadmapPreRes = await studentClient.request('GET', '/api/v1/student/pce/roadmap');
  assert.equal(roadmapPreRes.status, 200);
  const roadmapPre = objectBody(roadmapPreRes.body);
  assert.equal(roadmapPre.notice, STAGE1_PREVIEW_DISCLAIMER);
  assert.ok(roadmapPre.framework);
  assert.deepEqual(roadmapPre.modules, []);
  const prePackages = roadmapPre.packages as Array<Record<string, unknown>>;
  assert.equal(prePackages.length, 1);
  assert.equal(prePackages[0]?.stage, 'stage_1_roadmap');
  assert.equal(prePackages[0]?.review_status, 'preview_only');

  // POST /student/pce/roadmap/generate refreshes Stage 1 cleanly
  const genRes = await studentClient.request('POST', '/api/v1/student/pce/roadmap/generate');
  assert.equal(genRes.status, 201);
  const genBody = objectBody(genRes.body);
  assert.equal(genBody.status, 'draft_preview');
  assert.equal(genBody.provenance, 'deterministic_fallback');
  assert.ok(typeof genBody.framework_id === 'string');

  // 3. Seed verified R2 asset + draft asset in learning_content_index, create enrollment, trigger Stage 2
  const storage = ctx.app.get(R2StorageService);
  const audioPayload = Buffer.from('RIFF0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-PCE-AUDIO-RANGE');
  const uploaded = await storage.putObject({
    relativeKey: `learning-content/pce-hitl-${randomUUID()}.wav`,
    body: audioPayload,
    contentType: 'audio/wav',
  });

  const verifiedContentId = randomUUID();
  const draftContentId = randomUUID();
  const frameworkPreview = roadmapPre.framework as Record<string, unknown>;
  const targetCefr = String(frameworkPreview.target_cefr ?? 'B1');
  await ctx.fixtures.query(
    `INSERT INTO learning_content_index (
       id, source_kind, r2_key, mime_type, title, summary, cefr_level, skills, topics, license, review_status
     ) VALUES
       ($1, 'r2_asset', $3, 'audio/wav', 'Executive Standup Dialogue', 'Workplace listening and speaking cue', $4, ARRAY['listening','speaking']::text[], ARRAY['work_meeting','listening_gist_comprehension','listening_key_details','work_speaking_calibration']::text[], 'FluentDuo-Internal', 'verified'),
       ($2, 'r2_asset', $3, 'audio/wav', 'Draft Unverified Audio', 'Unverified draft', $4, ARRAY['listening']::text[], ARRAY['work_meeting']::text[], 'FluentDuo-Internal', 'draft')`,
    [verifiedContentId, draftContentId, uploaded.key, targetCefr],
  );

  const courseId = randomUUID();
  const enrollmentId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id, code, title, package_units, price_vnd) VALUES ($1, $2, 'Executive 1-1', 12, 2400000)`,
    [courseId, `PCE-${randomUUID().slice(0, 8)}`],
  );
  await ctx.fixtures.query(
    `INSERT INTO enrollments(id, student_id, mentor_id, course_id, course_title_snapshot, package_units_snapshot, agreed_price_vnd)
     VALUES ($1, $2, $3, $4, 'Executive 1-1', 12, 2400000)`,
    [enrollmentId, student.id, assignedTeacher.id, courseId],
  );

  const planner = ctx.app.get(CurriculumPlannerService);
  const stage2 = await planner.triggerStage2Module1(enrollmentId, student.id);
  assert.equal(stage2.status, 'pending_review');
  assert.ok(stage2.retrieved_count >= 1);

  // 4. BEFORE Teacher approval: student MUST NOT see pending_review Module 1 or Stage 2 packages!
  const roadmapPending = objectBody(
    (await studentClient.request('GET', '/api/v1/student/pce/roadmap')).body,
  );
  assert.deepEqual(roadmapPending.modules, []);
  const pendingVisiblePackages = roadmapPending.packages as Array<Record<string, unknown>>;
  assert.ok(pendingVisiblePackages.every((p) => p.review_status !== 'pending_review'));
  assert.ok(pendingVisiblePackages.every((p) => p.stage === 'stage_1_roadmap'));

  // 5. Unassigned teacher sees empty queue for this student and receives 403 on review PATCH!
  const otherQueueRes = await otherTeacherClient.request('GET', '/api/v1/teacher/pce/review-queue');
  assert.equal(otherQueueRes.status, 200);
  const otherQueueItems = objectBody(otherQueueRes.body).items as Array<Record<string, unknown>>;
  assert.equal(
    otherQueueItems.some(
      (item) => (item.module as Record<string, unknown>).id === stage2.module_id,
    ),
    false,
  );

  const forbiddenReview = await otherTeacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/modules/${stage2.module_id}/review`,
    { action: 'approve', version: 2 },
  );
  assert.equal(forbiddenReview.status, 403);

  // 6. Assigned teacher sees Module 1 in review queue with R2 citations & 4-axis validation
  const queueRes = await teacherClient.request('GET', '/api/v1/teacher/pce/review-queue');
  assert.equal(queueRes.status, 200);
  const queueBody = objectBody(queueRes.body);
  const queueItems = queueBody.items as Array<Record<string, unknown>>;
  const queued = queueItems.find(
    (item) => (item.module as Record<string, unknown>).id === stage2.module_id,
  );
  assert.ok(queued, 'Assigned teacher must see pending Module 1 in review queue');
  const queuedModule = queued.module as Record<string, unknown>;
  const queuedValidation = queued.validation_report as Record<string, unknown>;
  assert.equal(queuedValidation.passed, true);
  const citations = queued.retrieved_citations as Array<Record<string, unknown>>;
  assert.ok(citations.some((c) => c.content_index_id === verifiedContentId));

  // Regenerate action bumps version and keeps pending_review
  const regenRes = await teacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/modules/${stage2.module_id}/review`,
    {
      action: 'regenerate',
      version: Number(queuedModule.version),
      review_note: 'Bổ sung thực hành chốt action items cuối buổi họp',
    },
  );
  assert.equal(regenRes.status, 200);
  const regenModule = objectBody(regenRes.body).module as Record<string, unknown>;
  assert.equal(regenModule.status, 'pending_review');
  const latestVersion = Number(regenModule.version);
  assert.ok(latestVersion > Number(queuedModule.version));

  // 7. Concurrent approve race: exactly 1 succeeds (200) and 1 fails (409 VERSION_CONFLICT), only 1 published learning_plan!
  const approvePayload = {
    action: 'approve',
    version: latestVersion,
    title: 'Module 1 · Họp điều hành & phản xạ C1 (GV duyệt)',
    learning_objectives: [
      'Điều phối cuộc họp 15 phút và tóm tắt quyết định bằng tiếng Anh',
      'Trả lời phản biện ngắn gọn có dẫn chứng số liệu',
    ],
    topics: ['work_meeting', 'executive_briefing'],
    review_note: 'Đã hiệu chỉnh theo lịch thực tế của học viên',
  };

  const [approveA, approveB] = await Promise.all([
    teacherClient.request(
      'PATCH',
      `/api/v1/teacher/pce/modules/${stage2.module_id}/review`,
      approvePayload,
    ),
    teacherClient.request(
      'PATCH',
      `/api/v1/teacher/pce/modules/${stage2.module_id}/review`,
      approvePayload,
    ),
  ]);

  const statuses = [approveA.status, approveB.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [200, 409]);

  const winningRes = approveA.status === 200 ? approveA : approveB;
  const losingRes = approveA.status === 409 ? approveA : approveB;
  assert.equal(objectBody(losingRes.body).code, 'VERSION_CONFLICT');

  const approvedBody = objectBody(winningRes.body);
  assert.ok(typeof approvedBody.synced_plan_id === 'string');
  const approvedModule = approvedBody.module as Record<string, unknown>;
  assert.equal(approvedModule.status, 'approved');
  assert.equal(approvedModule.title, approvePayload.title);
  assert.equal(approvedModule.synced_plan_id, approvedBody.synced_plan_id);

  // Stale follow-up approve also returns 409 VERSION_CONFLICT
  const staleRes = await teacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/modules/${stage2.module_id}/review`,
    approvePayload,
  );
  assert.equal(staleRes.status, 409);

  // Verify exactly 1 published learning_plans row with 2 synced learning_plan_items
  const plansRes = await ctx.fixtures.query<{ id: string; status: string; author_id: string }>(
    `SELECT id, status, author_id FROM learning_plans WHERE enrollment_id = $1`,
    [enrollmentId],
  );
  assert.equal(plansRes.rows.length, 1);
  assert.equal(plansRes.rows[0]?.id, approvedBody.synced_plan_id);
  assert.equal(plansRes.rows[0]?.status, 'published');
  assert.equal(plansRes.rows[0]?.author_id, assignedTeacher.id);

  const planItemsRes = await ctx.fixtures.query<{ objective: string }>(
    `SELECT objective FROM learning_plan_items WHERE plan_id = $1 ORDER BY sequence_no ASC`,
    [approvedBody.synced_plan_id],
  );
  assert.deepEqual(
    planItemsRes.rows.map((r) => r.objective),
    approvePayload.learning_objectives,
  );

  // 8. AFTER approval: student immediately sees approved Module 1 + Stage 2 approved packages
  const roadmapApproved = objectBody(
    (await studentClient.request('GET', '/api/v1/student/pce/roadmap')).body,
  );
  const visibleModules = roadmapApproved.modules as Array<Record<string, unknown>>;
  assert.equal(visibleModules.length, 1);
  assert.equal(visibleModules[0]?.id, stage2.module_id);
  assert.equal(visibleModules[0]?.title, approvePayload.title);
  assert.equal(visibleModules[0]?.synced_plan_id, approvedBody.synced_plan_id);
  assert.ok(
    Array.isArray(visibleModules[0]?.lessons) &&
      (visibleModules[0]?.lessons as unknown[]).length >= 3,
  );

  const visiblePackages = roadmapApproved.packages as Array<Record<string, unknown>>;
  assert.ok(
    visiblePackages.some((p) => p.stage === 'stage_2_module' && p.review_status === 'approved'),
  );

  // 9. R2 Range streaming on /api/v1/pce/content-assets/:contentId/stream (200, 206, 416, and 403 on draft)
  // Draft content is blocked for student (403)
  const draftStreamRes = await studentClient.request(
    'GET',
    `/api/v1/pce/content-assets/${draftContentId}/stream`,
  );
  assert.equal(draftStreamRes.status, 403);

  // Test binary Range streaming via raw fetch with session cookie from login
  const streamAuth = await (async () => {
    const loginPassword = `Stream-${randomUUID()}-aA1`;
    const hash = await new PasswordHasher().hash(loginPassword);
    await ctx.fixtures.query('UPDATE users SET password_hash = $2 WHERE id = $1', [
      student.id,
      hash,
    ]);

    const cookies = new Map<string, string>();
    const absorb = (res: Response) => {
      for (const c of res.headers.getSetCookie()) {
        const pair = c.split(';')[0];
        if (!pair) continue;
        const eq = pair.indexOf('=');
        cookies.set(pair.slice(0, eq), pair.slice(eq + 1));
      }
    };
    const headerCookie = () => [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');

    const init = await fetch(`${ctx.base}/api/v1/auth/csrf`, {
      headers: { Origin: ctx.config.env.APP_ORIGIN },
    });
    absorb(init);
    const { csrf_token } = (await init.json()) as { csrf_token: string };
    const login = await fetch(`${ctx.base}/api/v1/auth/sessions`, {
      method: 'POST',
      headers: {
        Origin: ctx.config.env.APP_ORIGIN,
        Cookie: headerCookie(),
        'X-CSRF-Token': csrf_token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: student.email, password: loginPassword }),
    });
    assert.equal(login.status, 201);
    absorb(login);
    return headerCookie();
  })();

  const fullRes = await fetch(`${ctx.base}/api/v1/pce/content-assets/${verifiedContentId}/stream`, {
    headers: { Cookie: streamAuth, Origin: ctx.config.env.APP_ORIGIN },
  });
  assert.equal(fullRes.status, 200);
  assert.equal(fullRes.headers.get('accept-ranges'), 'bytes');
  assert.deepEqual(Buffer.from(await fullRes.arrayBuffer()), audioPayload);

  const partialRes = await fetch(
    `${ctx.base}/api/v1/pce/content-assets/${verifiedContentId}/stream`,
    {
      headers: { Cookie: streamAuth, Origin: ctx.config.env.APP_ORIGIN, Range: 'bytes=0-15' },
    },
  );
  assert.equal(partialRes.status, 206);
  assert.equal(partialRes.headers.get('accept-ranges'), 'bytes');
  assert.equal(partialRes.headers.get('content-range'), `bytes 0-15/${audioPayload.length}`);
  assert.deepEqual(Buffer.from(await partialRes.arrayBuffer()), audioPayload.subarray(0, 16));

  const badRangeRes = await fetch(
    `${ctx.base}/api/v1/pce/content-assets/${verifiedContentId}/stream`,
    {
      headers: {
        Cookie: streamAuth,
        Origin: ctx.config.env.APP_ORIGIN,
        Range: 'bytes=99999-100000',
      },
    },
  );
  assert.equal(badRangeRes.status, 416);
  assert.equal(badRangeRes.headers.get('content-range'), `bytes */${audioPayload.length}`);
});

test('Teacher reject keeps Module 1 recoverable in review queue without syncing learning_plans or leaking to student', async (t) => {
  const ctx = await testApp(process.env, {
    FIRST_CONVERSATION_ENABLED: 'true',
    FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
    AI_ENABLED: 'false',
    AI_EXECUTION_MODE: 'disabled',
  });
  t.after(() => ctx.close());

  const student = await ctx.actor('student');
  const teacher = await ctx.actor('teacher');
  const studentClient = await ctx.client(student);
  const teacherClient = await ctx.client(teacher);

  const courseId = randomUUID();
  const enrollmentId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id, code, title, package_units, price_vnd) VALUES ($1, $2, 'General 1-1', 8, 1600000)`,
    [courseId, `REJ-${randomUUID().slice(0, 8)}`],
  );
  await ctx.fixtures.query(
    `INSERT INTO enrollments(id, student_id, mentor_id, course_id, course_title_snapshot, package_units_snapshot, agreed_price_vnd)
     VALUES ($1, $2, $3, $4, 'General 1-1', 8, 1600000)`,
    [enrollmentId, student.id, teacher.id, courseId],
  );

  const planner = ctx.app.get(CurriculumPlannerService);
  const stage2 = await planner.triggerStage2Module1(enrollmentId, student.id);

  const queueBefore = objectBody(
    (await teacherClient.request('GET', '/api/v1/teacher/pce/review-queue')).body,
  );
  const item = (queueBefore.items as Array<Record<string, unknown>>).find(
    (entry) => (entry.module as Record<string, unknown>).id === stage2.module_id,
  );
  assert.ok(item);
  const version = Number((item.module as Record<string, unknown>).version);

  const rejectNote = 'Cần điều chỉnh mục tiêu sang giao tiếp cơ bản';
  const rejectRes = await teacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/modules/${stage2.module_id}/review`,
    { action: 'reject', version, review_note: rejectNote },
  );
  assert.equal(rejectRes.status, 200);
  const rejectedBody = objectBody(rejectRes.body);
  assert.equal(rejectedBody.synced_plan_id, null);
  assert.equal((rejectedBody.module as Record<string, unknown>).status, 'outlined');

  const queueAfter = objectBody(
    (await teacherClient.request('GET', '/api/v1/teacher/pce/review-queue')).body,
  );
  const rejectedItem = (queueAfter.items as Array<Record<string, unknown>>).find(
    (entry) => (entry.module as Record<string, unknown>).id === stage2.module_id,
  );
  assert.ok(rejectedItem, 'rejected module must stay visible in teacher review queue');
  assert.equal(rejectedItem.review_status, 'rejected');
  assert.equal(rejectedItem.review_note, rejectNote);
  assert.equal(rejectedItem.can_regenerate, true);

  const plans = await ctx.fixtures.query('SELECT id FROM learning_plans WHERE enrollment_id = $1', [
    enrollmentId,
  ]);
  assert.equal(plans.rows.length, 0);

  const studentRoadmap = objectBody(
    (await studentClient.request('GET', '/api/v1/student/pce/roadmap')).body,
  );
  assert.deepEqual(studentRoadmap.modules, []);
});
