import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';
import { CurriculumPlannerService } from '../../apps/api/src/modules/pce/application/curriculum-planner.service';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';
import { objectBody, testApp, valueId } from '../helpers/test-app';

function makeMinimalValidWav(): Buffer {
  const buf = Buffer.alloc(64);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(56, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(20, 40);
  return buf;
}

async function setupLessonLoopFixture(
  ctx: Awaited<ReturnType<typeof testApp>>,
  baseInstant: string,
) {
  ctx.clock.instant = new Date(baseInstant);

  const admin = await ctx.actor('admin');
  const student = await ctx.actor('student');
  const assignedTeacher = await ctx.actor('teacher');
  const unassignedTeacher = await ctx.actor('teacher');

  const studentClient = await ctx.client(student);
  const teacherClient = await ctx.client(assignedTeacher);
  const otherTeacherClient = await ctx.client(unassignedTeacher);

  const academics = ctx.app.get(AcademicsService);
  const course = await academics.createCourse(admin, {
    code: `PCE-R2-${randomUUID().slice(0, 8)}`,
    title: 'PCE Release 2 1-1 Coaching',
    package_units: 12,
    price_vnd: 2_400_000,
  });
  const enrollment = await academics.createEnrollment(admin, {
    student_id: student.id,
    mentor_id: assignedTeacher.id,
    course_id: course.id,
  });

  const billing = ctx.app.get(BillingService);
  const payment = await billing.create(
    admin,
    {
      enrollment_id: enrollment.id,
      amount_vnd: 2_400_000,
      credit_units: 12,
      method: 'cash',
      reference: `PAY-${randomUUID().slice(0, 10)}`,
    },
    randomUUID(),
  );
  await billing.action(
    admin,
    valueId(payment.body),
    { version: 1, reason: 'Confirmed for PCE Release 2 integration test' },
    'confirm',
    randomUUID(),
  );

  // Seed a verified R2 audio asset in learning_content_index across core skills so Retrieval-First picks it up
  const storage = ctx.app.get(R2StorageService);
  const uploaded = await storage.putObject({
    relativeKey: `learning-content/pce-r2-int-${randomUUID()}.wav`,
    body: makeMinimalValidWav(),
    contentType: 'audio/wav',
  });
  const verifiedContentId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO learning_content_index (
       id, source_kind, r2_key, mime_type, title, summary, cefr_level, skills, topics, license, review_status
     ) VALUES (
       $1, 'r2_asset', $2, 'audio/wav',
       'B1 Workplace Listening & Speaking Cue Pack',
       'Verified R2 dialogue audio for 1-1 lesson prep and post-lesson reinforcement',
       'B1',
       ARRAY['listening','speaking','reading','writing']::text[],
       ARRAY['work_meeting','grammar','pronunciation','everyday_communication']::text[],
       'FluentDuo-Internal',
       'verified'
     )`,
    [verifiedContentId, uploaded.key],
  );

  // Generate Stage 2 Module 1 and have the assigned teacher approve it so Module 1 is active
  const planner = ctx.app.get(CurriculumPlannerService);
  const stage2 = await planner.triggerStage2Module1(enrollment.id, student.id);
  assert.equal(stage2.status, 'pending_review');

  const queueRes = await teacherClient.request('GET', '/api/v1/teacher/pce/review-queue');
  assert.equal(queueRes.status, 200);
  const queuedItem = (objectBody(queueRes.body).items as Array<Record<string, unknown>>).find(
    (entry) => (entry.module as Record<string, unknown>).id === stage2.module_id,
  );
  assert.ok(queuedItem, 'Stage 2 Module 1 must appear in teacher review queue');
  const modVersion = Number((queuedItem.module as Record<string, unknown>).version);

  const approveModRes = await teacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/modules/${stage2.module_id}/review`,
    {
      action: 'approve',
      version: modVersion,
      title: 'Module 1 · Giao tiếp & Phản xạ B1',
      learning_objectives: [
        'Tóm tắt tiến độ công việc bằng thì quá khứ và hiện tại hoàn thành',
        'Phản hồi yêu cầu lịch sự trong cuộc họp 1-1',
      ],
      topics: ['work_meeting', 'grammar', 'everyday_communication'],
    },
  );
  assert.equal(approveModRes.status, 200);

  async function bookLessonAt(startIso: string): Promise<string> {
    const endIso = new Date(Date.parse(startIso) + 3_600_000).toISOString();
    const availability = await ctx.app.get(AvailabilityService).create(assignedTeacher, {
      teacher_id: assignedTeacher.id,
      starts_at: startIso,
      ends_at: endIso,
    });
    const booked = await studentClient.request(
      'POST',
      '/api/v1/lessons',
      {
        enrollment_id: enrollment.id,
        availability_id: availability.id,
        starts_at: startIso,
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(booked.status, 201, JSON.stringify(booked.body));
    return valueId(booked.body);
  }

  return {
    student,
    assignedTeacher,
    unassignedTeacher,
    studentClient,
    teacherClient,
    otherTeacherClient,
    enrollment,
    verifiedContentId,
    bookLessonAt,
  };
}

test('PCE Release 2 end-to-end lesson loop: Stage 3 HITL gate -> Stage 4 manual approval + assignment sync -> auto_release_remedial toggle + immediate student visibility', async (t) => {
  const tempR2Dir = await mkdtemp(join(tmpdir(), 'fluentduo-pce-r2-loop-'));
  t.after(() => rm(tempR2Dir, { recursive: true, force: true }));

  const ctx = await testApp(process.env, {
    AI_ENABLED: 'false',
    AI_EXECUTION_MODE: 'disabled',
    R2_STORAGE_MODE: 'local',
    R2_LOCAL_DIR: tempR2Dir,
    R2_KEY_PREFIX: 'pce-r2-loop',
  });
  t.after(() => ctx.close());

  const f = await setupLessonLoopFixture(ctx, '2026-11-01T00:00:00Z');

  // Book two 1-1 lessons under this enrollment
  const lesson1Id = await f.bookLessonAt('2026-11-01T02:00:00Z');
  const lesson2Id = await f.bookLessonAt('2026-11-01T04:00:00Z');

  // ==================== PART 1: STAGE 3 PRE-LESSON HITL GATE ====================

  // Teacher explicitly generates Stage 3 for Lesson 1 -> 201, pending_review
  const stage3GenRes = await f.teacherClient.request(
    'POST',
    `/api/v1/teacher/pce/lessons/${lesson1Id}/stage3/generate`,
    { teacher_guidance: 'Ưu tiên phản xạ hỏi đáp ngắn và ngữ âm nối âm' },
  );
  assert.equal(stage3GenRes.status, 201, JSON.stringify(stage3GenRes.body));
  const stage3GenBody = objectBody(stage3GenRes.body);
  assert.equal(stage3GenBody.lesson_id, lesson1Id);
  assert.ok(Number(stage3GenBody.retrieved_count) >= 1, 'Stage 3 must retrieve verified R2 assets');

  const stage3Pkg = stage3GenBody.package as Record<string, unknown>;
  const stage3PkgId = String(stage3Pkg.id);
  assert.equal(stage3Pkg.stage, 'stage_3_pre_lesson');
  assert.equal(stage3Pkg.review_status, 'pending_review');
  assert.equal(stage3Pkg.booked_lesson_id, lesson1Id);
  assert.equal(Number(stage3Pkg.version), 1);
  assert.equal((stage3Pkg.validation_report as Record<string, unknown>).passed, true);

  // Student MUST NOT see pending_review Stage 3 on GET /api/v1/lessons/:lessonId/pce-packages
  const studentBeforeApproveRes = await f.studentClient.request(
    'GET',
    `/api/v1/lessons/${lesson1Id}/pce-packages`,
  );
  assert.equal(studentBeforeApproveRes.status, 200);
  const studentBeforeApprove = objectBody(studentBeforeApproveRes.body);
  assert.equal(studentBeforeApprove.lesson_id, lesson1Id);
  assert.equal(studentBeforeApprove.enrollment_id, f.enrollment.id);
  assert.equal(studentBeforeApprove.auto_release_remedial, false);
  assert.equal(studentBeforeApprove.stage3_package, null);
  assert.equal(studentBeforeApprove.stage4_package, null);
  assert.deepEqual(studentBeforeApprove.packages, []);

  // Teacher sees pending Stage 3 in GET /api/v1/teacher/pce/review-queue (`packages`) AND GET /lessons/:id/pce-packages
  const teacherQueueRes = await f.teacherClient.request('GET', '/api/v1/teacher/pce/review-queue');
  assert.equal(teacherQueueRes.status, 200);
  const teacherQueuePackages = objectBody(teacherQueueRes.body).packages as Array<
    Record<string, unknown>
  >;
  const queuedStage3 = teacherQueuePackages.find(
    (entry) => (entry.package as Record<string, unknown>).id === stage3PkgId,
  );
  assert.ok(queuedStage3, 'Assigned teacher must see pending Stage 3 in review-queue packages');
  assert.equal(queuedStage3.booked_lesson_id, lesson1Id);
  assert.equal(queuedStage3.enrollment_id, f.enrollment.id);
  assert.equal(queuedStage3.auto_release_remedial, false);
  assert.equal((queuedStage3.validation_report as Record<string, unknown>).passed, true);
  assert.ok(
    (queuedStage3.retrieved_citations as Array<Record<string, unknown>>).some(
      (c) => c.content_index_id === f.verifiedContentId,
    ),
    'Stage 3 review queue citations must include verified R2 asset',
  );

  const teacherLessonPkgsRes = await f.teacherClient.request(
    'GET',
    `/api/v1/lessons/${lesson1Id}/pce-packages`,
  );
  assert.equal(teacherLessonPkgsRes.status, 200);
  const teacherLessonPkgs = objectBody(teacherLessonPkgsRes.body);
  assert.equal((teacherLessonPkgs.stage3_package as Record<string, unknown>).id, stage3PkgId);
  assert.equal(
    (teacherLessonPkgs.stage3_package as Record<string, unknown>).review_status,
    'pending_review',
  );

  // Unassigned teacher gets 403 on lesson packages, stage3 generate, and package review
  assert.equal(
    (await f.otherTeacherClient.request('GET', `/api/v1/lessons/${lesson1Id}/pce-packages`)).status,
    403,
  );
  assert.equal(
    (
      await f.otherTeacherClient.request(
        'POST',
        `/api/v1/teacher/pce/lessons/${lesson1Id}/stage3/generate`,
        {},
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await f.otherTeacherClient.request(
        'PATCH',
        `/api/v1/teacher/pce/packages/${stage3PkgId}/review`,
        { action: 'approve', expected_version: 1 },
      )
    ).status,
    403,
  );

  // Stale expected_version returns 409 VERSION_CONFLICT
  const staleStage3Res = await f.teacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/packages/${stage3PkgId}/review`,
    { action: 'approve', expected_version: 99 },
  );
  assert.equal(staleStage3Res.status, 409);
  assert.equal(objectBody(staleStage3Res.body).code, 'VERSION_CONFLICT');

  // Assigned teacher approves Stage 3 -> 200, version bumps to 2
  const approveStage3Res = await f.teacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/packages/${stage3PkgId}/review`,
    {
      action: 'approve',
      expected_version: 1,
      title: 'Giáo án buổi 1 · Phản xạ cuộc họp B1 (GV duyệt)',
      review_note: 'Đã duyệt giáo án và tài liệu nghe trước buổi học',
    },
  );
  assert.equal(approveStage3Res.status, 200, JSON.stringify(approveStage3Res.body));
  const approvedStage3Body = objectBody(approveStage3Res.body);
  const approvedStage3Pkg = approvedStage3Body.package as Record<string, unknown>;
  assert.equal(approvedStage3Pkg.review_status, 'approved');
  assert.equal(Number(approvedStage3Pkg.version), 2);
  assert.equal(approvedStage3Pkg.title, 'Giáo án buổi 1 · Phản xạ cuộc họp B1 (GV duyệt)');

  // Student now sees approved Stage 3 package + verified R2 item on GET /lessons/:lesson1Id/pce-packages
  const studentAfterStage3Res = await f.studentClient.request(
    'GET',
    `/api/v1/lessons/${lesson1Id}/pce-packages`,
  );
  assert.equal(studentAfterStage3Res.status, 200);
  const studentAfterStage3 = objectBody(studentAfterStage3Res.body);
  const visibleStage3 = studentAfterStage3.stage3_package as Record<string, unknown>;
  assert.ok(visibleStage3, 'Student must see approved Stage 3 package');
  assert.equal(visibleStage3.id, stage3PkgId);
  assert.equal(visibleStage3.review_status, 'approved');
  const stage3Items = visibleStage3.items as Array<Record<string, unknown>>;
  assert.ok(
    stage3Items.some(
      (item) =>
        item.content_index_id === f.verifiedContentId &&
        item.source_origin === 'retrieved' &&
        typeof item.stream_url === 'string' &&
        item.stream_url.includes(f.verifiedContentId),
    ),
    'Student Stage 3 items must expose retrieved R2 asset with stream_url',
  );

  // ==================== PART 2: STAGE 4 MANUAL APPROVAL + SYNCED ASSIGNMENT ====================

  // Advance past Lesson 1 end, mark completed, and save lesson notes + structured error_items
  ctx.clock.instant = new Date('2026-11-01T03:30:00Z');
  const complete1Res = await f.teacherClient.request(
    'POST',
    `/api/v1/lessons/${lesson1Id}/completions`,
    { attendance: 'attended', summary: 'Hoàn thành buổi 1 tốt, cần luyện thì quá khứ', version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(complete1Res.status, 200, JSON.stringify(complete1Res.body));

  const saveNotes1Res = await f.teacherClient.request('PUT', `/api/v1/lessons/${lesson1Id}/notes`, {
    summary: 'Học viên phản xạ ổn nhưng hay nhầm thì quá khứ đơn và thiếu âm cuối',
    strengths: 'Tự tin mở đầu cuộc họp',
    improvements: 'Cần củng cố động từ bất quy tắc và trọng âm cuối câu',
    version: 1,
    error_items: [
      {
        category: 'grammar',
        learner_expression: 'Yesterday we send the report to client',
        corrected_expression: 'Yesterday we sent the report to the client',
        explanation: 'Dùng quá khứ đơn (sent) với trạng từ yesterday và mạo từ the.',
      },
      {
        category: 'pronunciation',
        learner_expression: 'schedule /ske-du/',
        corrected_expression: 'schedule /ˈskedʒ.uːl/',
        explanation: 'Phát âm rõ âm cuối /l/ khi chốt lịch họp.',
      },
    ],
  });
  assert.equal(saveNotes1Res.status, 200, JSON.stringify(saveNotes1Res.body));

  // Generate Stage 4 while auto_release_remedial = false -> pending_review, hidden from student
  const stage4Gen1Res = await f.teacherClient.request(
    'POST',
    `/api/v1/teacher/pce/lessons/${lesson1Id}/stage4/generate`,
    { teacher_guidance: 'Bám sát lỗi quá khứ đơn vừa ghi nhận trong buổi 1' },
  );
  assert.equal(stage4Gen1Res.status, 201, JSON.stringify(stage4Gen1Res.body));
  const stage4Gen1Body = objectBody(stage4Gen1Res.body);
  assert.equal(stage4Gen1Body.lesson_id, lesson1Id);
  assert.equal(stage4Gen1Body.auto_released, false);
  assert.equal(stage4Gen1Body.synced_assignment_id, null);

  const stage4Pkg1 = stage4Gen1Body.package as Record<string, unknown>;
  const stage4Pkg1Id = String(stage4Pkg1.id);
  assert.equal(stage4Pkg1.stage, 'stage_4_remedial');
  assert.equal(stage4Pkg1.review_status, 'pending_review');
  assert.equal(stage4Pkg1.booked_lesson_id, lesson1Id);
  assert.equal(Number(stage4Pkg1.version), 1);

  // Student MUST NOT see pending_review Stage 4 (only previously approved Stage 3 is visible)
  const studentWhileStage4Pending = objectBody(
    (await f.studentClient.request('GET', `/api/v1/lessons/${lesson1Id}/pce-packages`)).body,
  );
  assert.equal(studentWhileStage4Pending.stage4_package, null);
  assert.equal(
    (studentWhileStage4Pending.stage3_package as Record<string, unknown>).id,
    stage3PkgId,
  );

  // Teacher approves Stage 4 -> review_status === 'approved', synced_assignment_id populated & exists in assignments table
  const approveStage4Res = await f.teacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/packages/${stage4Pkg1Id}/review`,
    {
      action: 'approve',
      expected_version: 1,
      review_note: 'Phát hành bài tập củng cố buổi 1',
    },
  );
  assert.equal(approveStage4Res.status, 200, JSON.stringify(approveStage4Res.body));
  const approvedStage4Body = objectBody(approveStage4Res.body);
  const approvedStage4Pkg = approvedStage4Body.package as Record<string, unknown>;
  const syncedAssignmentId1 = approvedStage4Body.synced_assignment_id;
  assert.equal(approvedStage4Pkg.review_status, 'approved');
  assert.ok(typeof syncedAssignmentId1 === 'string' && syncedAssignmentId1.length > 0);
  assert.equal(approvedStage4Pkg.synced_assignment_id, syncedAssignmentId1);

  // Verify synced assignment row exists in PostgreSQL `assignments` + `assignment_lessons`
  const assignRow1 = await ctx.fixtures.query<{
    id: string;
    enrollment_id: string;
    teacher_id: string;
    title: string;
  }>('SELECT id, enrollment_id, teacher_id, title FROM assignments WHERE id = $1', [
    syncedAssignmentId1,
  ]);
  assert.equal(assignRow1.rows.length, 1);
  assert.equal(assignRow1.rows[0]?.enrollment_id, f.enrollment.id);
  assert.equal(assignRow1.rows[0]?.teacher_id, f.assignedTeacher.id);

  const assignLesson1 = await ctx.fixtures.query<{ assignment_id: string; lesson_id: string }>(
    'SELECT assignment_id, lesson_id FROM assignment_lessons WHERE assignment_id = $1 AND lesson_id = $2',
    [syncedAssignmentId1, lesson1Id],
  );
  assert.equal(assignLesson1.rows.length, 1);

  // Student now sees approved Stage 4 on GET /api/v1/lessons/:lesson1Id/pce-packages
  const studentAfterStage4Approve = objectBody(
    (await f.studentClient.request('GET', `/api/v1/lessons/${lesson1Id}/pce-packages`)).body,
  );
  const visibleStage4 = studentAfterStage4Approve.stage4_package as Record<string, unknown>;
  assert.ok(visibleStage4, 'Student must see approved Stage 4 remedial package');
  assert.equal(visibleStage4.id, stage4Pkg1Id);
  assert.equal(visibleStage4.review_status, 'approved');
  assert.equal(visibleStage4.synced_assignment_id, syncedAssignmentId1);

  // ==================== PART 3: TOGGLE auto_release_remedial = TRUE -> IMMEDIATE AUTO-RELEASE ====================

  // Unassigned teacher cannot toggle enrollment remedial policy -> 403
  const forbiddenPolicyRes = await f.otherTeacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/enrollments/${f.enrollment.id}/remedial-policy`,
    { auto_release_remedial: true },
  );
  assert.equal(forbiddenPolicyRes.status, 403);

  // Assigned teacher enables auto_release_remedial -> 200 & persisted in enrollments
  const enablePolicyRes = await f.teacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/enrollments/${f.enrollment.id}/remedial-policy`,
    { auto_release_remedial: true },
  );
  assert.equal(enablePolicyRes.status, 200, JSON.stringify(enablePolicyRes.body));
  const enablePolicyBody = objectBody(enablePolicyRes.body);
  assert.equal(enablePolicyBody.enrollment_id, f.enrollment.id);
  assert.equal(enablePolicyBody.auto_release_remedial, true);

  const dbPolicy = await ctx.fixtures.query<{ auto_release_remedial: boolean }>(
    'SELECT auto_release_remedial FROM enrollments WHERE id = $1',
    [f.enrollment.id],
  );
  assert.equal(dbPolicy.rows[0]?.auto_release_remedial, true);

  // Complete Lesson 2, save error items, and generate Stage 4 -> IMMEDIATELY auto_released + synced assignment + visible to student!
  ctx.clock.instant = new Date('2026-11-01T05:30:00Z');
  const complete2Res = await f.teacherClient.request(
    'POST',
    `/api/v1/lessons/${lesson2Id}/completions`,
    { attendance: 'attended', summary: 'Buổi 2 cải thiện rõ, còn lỗi giới từ công sở', version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(complete2Res.status, 200, JSON.stringify(complete2Res.body));

  const saveNotes2Res = await f.teacherClient.request('PUT', `/api/v1/lessons/${lesson2Id}/notes`, {
    summary: 'Luyện phản biện ngắn gọn, cần chú ý giới từ depend on / discuss',
    strengths: 'Trả lời nhanh và giữ ngữ điệu tự nhiên',
    improvements: 'Tránh thêm giới từ thừa sau discuss',
    version: 1,
    error_items: [
      {
        category: 'grammar',
        learner_expression: 'We discussed about the Q4 budget',
        corrected_expression: 'We discussed the Q4 budget',
        explanation: 'Động từ discuss đi trực tiếp với tân ngữ, không dùng about.',
      },
    ],
  });
  assert.equal(saveNotes2Res.status, 200, JSON.stringify(saveNotes2Res.body));

  const stage4Gen2Res = await f.teacherClient.request(
    'POST',
    `/api/v1/teacher/pce/lessons/${lesson2Id}/stage4/generate`,
    {},
  );
  assert.equal(stage4Gen2Res.status, 201, JSON.stringify(stage4Gen2Res.body));
  const stage4Gen2Body = objectBody(stage4Gen2Res.body);
  assert.equal(stage4Gen2Body.auto_released, true);
  const syncedAssignmentId2 = stage4Gen2Body.synced_assignment_id;
  assert.ok(typeof syncedAssignmentId2 === 'string' && syncedAssignmentId2.length > 0);

  const stage4Pkg2 = stage4Gen2Body.package as Record<string, unknown>;
  const stage4Pkg2Id = String(stage4Pkg2.id);
  assert.equal(stage4Pkg2.stage, 'stage_4_remedial');
  assert.equal(stage4Pkg2.review_status, 'auto_released');
  assert.equal(stage4Pkg2.synced_assignment_id, syncedAssignmentId2);

  // Synced assignment for auto-released Stage 4 exists in PostgreSQL `assignments`
  const assignRow2 = await ctx.fixtures.query<{ id: string; enrollment_id: string }>(
    'SELECT id, enrollment_id FROM assignments WHERE id = $1',
    [syncedAssignmentId2],
  );
  assert.equal(assignRow2.rows.length, 1);
  assert.equal(assignRow2.rows[0]?.enrollment_id, f.enrollment.id);

  // Student IMMEDIATELY sees auto_released Stage 4 on Lesson 2 without teacher manual approval
  const studentLesson2Res = await f.studentClient.request(
    'GET',
    `/api/v1/lessons/${lesson2Id}/pce-packages`,
  );
  assert.equal(studentLesson2Res.status, 200);
  const studentLesson2 = objectBody(studentLesson2Res.body);
  assert.equal(studentLesson2.auto_release_remedial, true);
  const visibleAutoStage4 = studentLesson2.stage4_package as Record<string, unknown>;
  assert.ok(visibleAutoStage4, 'Student must immediately see auto_released Stage 4 package');
  assert.equal(visibleAutoStage4.id, stage4Pkg2Id);
  assert.equal(visibleAutoStage4.review_status, 'auto_released');
  assert.equal(visibleAutoStage4.synced_assignment_id, syncedAssignmentId2);

  // Auto-released Stage 4 must NOT sit in pending review queue
  const finalQueuePackages = objectBody(
    (await f.teacherClient.request('GET', '/api/v1/teacher/pce/review-queue')).body,
  ).packages as Array<Record<string, unknown>>;
  assert.equal(
    finalQueuePackages.some(
      (entry) => (entry.package as Record<string, unknown>).id === stage4Pkg2Id,
    ),
    false,
  );
});

test('Teacher rejecting a pending Stage 3 package removes it from review queue and keeps it hidden from student', async (t) => {
  const tempR2Dir = await mkdtemp(join(tmpdir(), 'fluentduo-pce-r2-reject-'));
  t.after(() => rm(tempR2Dir, { recursive: true, force: true }));

  const ctx = await testApp(process.env, {
    AI_ENABLED: 'false',
    AI_EXECUTION_MODE: 'disabled',
    R2_STORAGE_MODE: 'local',
    R2_LOCAL_DIR: tempR2Dir,
    R2_KEY_PREFIX: 'pce-r2-reject',
  });
  t.after(() => ctx.close());

  const f = await setupLessonLoopFixture(ctx, '2026-11-05T02:00:00Z');
  const lessonId = await f.bookLessonAt('2026-11-05T08:00:00Z');

  const genRes = await f.teacherClient.request(
    'POST',
    `/api/v1/teacher/pce/lessons/${lessonId}/stage3/generate`,
    {},
  );
  assert.equal(genRes.status, 201);
  const pkg = objectBody(genRes.body).package as Record<string, unknown>;
  const pkgId = String(pkg.id);

  const rejectRes = await f.teacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/packages/${pkgId}/review`,
    {
      action: 'reject',
      expected_version: Number(pkg.version),
      review_note: 'Cần đổi sang chủ đề thuyết trình sản phẩm',
    },
  );
  assert.equal(rejectRes.status, 200);
  const rejectedBody = objectBody(rejectRes.body);
  assert.equal(rejectedBody.synced_assignment_id, null);
  assert.equal((rejectedBody.package as Record<string, unknown>).review_status, 'rejected');

  // Removed from teacher review queue
  const queuePackages = objectBody(
    (await f.teacherClient.request('GET', '/api/v1/teacher/pce/review-queue')).body,
  ).packages as Array<Record<string, unknown>>;
  assert.equal(
    queuePackages.some((entry) => (entry.package as Record<string, unknown>).id === pkgId),
    false,
  );

  // Still hidden from student
  const studentView = objectBody(
    (await f.studentClient.request('GET', `/api/v1/lessons/${lessonId}/pce-packages`)).body,
  );
  assert.equal(studentView.stage3_package, null);
  assert.deepEqual(studentView.packages, []);
});
