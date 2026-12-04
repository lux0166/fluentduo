import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { KnowledgeGraphRepository } from '../../apps/api/src/modules/ai/infrastructure/knowledge-graph.repository';
import { CurriculumPlannerService } from '../../apps/api/src/modules/pce/application/curriculum-planner.service';
import { Database } from '../../apps/api/src/shared/database/database';
import { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';
import { objectBody, testApp } from '../helpers/test-app';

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

async function setupTwoModuleFixture(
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
    code: `PCE-R3-${randomUUID().slice(0, 8)}`,
    title: 'PCE Release 3 Adaptive Track',
    package_units: 16,
    price_vnd: 3_200_000,
  });
  const enrollment = await academics.createEnrollment(admin, {
    student_id: student.id,
    mentor_id: assignedTeacher.id,
    course_id: course.id,
  });

  // Seed verified R2 assets in learning_content_index across B1-B2 so Retrieval-First retrieves them
  const storage = ctx.app.get(R2StorageService);
  const uploaded = await storage.putObject({
    relativeKey: `learning-content/pce-r3-int-${randomUUID()}.wav`,
    body: makeMinimalValidWav(),
    contentType: 'audio/wav',
  });
  const verifiedContentId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO learning_content_index (
       id, source_kind, r2_key, mime_type, title, summary, cefr_level, skills, topics, license, review_status
     ) VALUES (
       $1, 'r2_asset', $2, 'audio/wav',
       'B1-B2 Module Evaluation Audio & Dialogue Pack',
       'Verified R2 audio and communication tasks for Stage 5 module evaluation',
       'B1',
       ARRAY['listening','speaking','reading','writing']::text[],
       ARRAY['work_meeting','work_email','presentations','grammar']::text[],
       'FluentDuo-Internal',
       'verified'
     )`,
    [verifiedContentId, uploaded.key],
  );

  // Trigger Stage 2 Module 1, then constrain the framework roadmap to 2 planned modules (Module 1 + Module 2)
  const planner = ctx.app.get(CurriculumPlannerService);
  const stage2 = await planner.triggerStage2Module1(enrollment.id, student.id);
  assert.equal(stage2.status, 'pending_review');

  const twoModuleOutlines = [
    {
      module_index: 1,
      title: 'Chặng 1 · Phản xạ cuộc họp & Email tiến độ',
      target_cefr: 'B1',
      focus_skills: ['listening', 'speaking', 'reading', 'writing'],
      learning_objectives: [
        'Tóm tắt tiến độ công việc rõ ràng bằng thì quá khứ và hiện tại hoàn thành',
        'Nghe hiểu yêu cầu đổi lịch và chốt hành động tiếp theo',
      ],
      topics: ['work_meeting', 'work_email'],
      estimated_lessons: 4,
    },
    {
      module_index: 2,
      title: 'Chặng 2 · Thuyết trình & Đàm phán mốc bàn giao',
      target_cefr: 'B2',
      focus_skills: ['listening', 'speaking', 'reading', 'writing'],
      learning_objectives: [
        'Trình bày đề xuất kỹ thuật có cấu trúc và phản biện lịch sự',
        'Viết tổng kết cuộc họp và phân công đầu việc mạch lạc',
      ],
      topics: ['presentations', 'work_meeting'],
      estimated_lessons: 4,
    },
  ];

  // Keep only Module 1 & Module 2 rows and align roadmap_json.module_outlines to exactly 2 planned modules
  await ctx.fixtures.query(
    `DELETE FROM curriculum_modules WHERE framework_id = $1 AND module_index > 2`,
    [stage2.framework_id],
  );
  await ctx.fixtures.query(
    `UPDATE curriculum_frameworks
     SET entry_cefr = 'B1',
         target_cefr = 'B2',
         learner_profile_json = jsonb_set(
           learner_profile_json,
           '{skill_scores}',
           '{"listening":52,"speaking":54,"reading":58,"writing":50}'::jsonb,
           true
         ),
         roadmap_json = jsonb_set(
           roadmap_json,
           '{module_outlines}',
           $2::jsonb,
           true
         )
     WHERE id = $1`,
    [stage2.framework_id, JSON.stringify(twoModuleOutlines)],
  );

  // Assigned teacher approves Module 1
  const queueRes = await teacherClient.request('GET', '/api/v1/teacher/pce/review-queue');
  assert.equal(queueRes.status, 200);
  const queuedMod1 = (objectBody(queueRes.body).items as Array<Record<string, unknown>>).find(
    (entry) => (entry.module as Record<string, unknown>).id === stage2.module_id,
  );
  assert.ok(queuedMod1, 'Module 1 must appear in teacher review queue');
  const mod1Version = Number((queuedMod1.module as Record<string, unknown>).version);

  const firstOutline = twoModuleOutlines[0];
  assert.ok(firstOutline);
  const approveMod1Res = await teacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/modules/${stage2.module_id}/review`,
    {
      action: 'approve',
      version: mod1Version,
      title: 'Chặng 1 · Phản xạ cuộc họp & Email tiến độ',
      learning_objectives: firstOutline.learning_objectives,
      topics: firstOutline.topics,
    },
  );
  assert.equal(approveMod1Res.status, 200, JSON.stringify(approveMod1Res.body));

  return {
    student,
    assignedTeacher,
    unassignedTeacher,
    studentClient,
    teacherClient,
    otherTeacherClient,
    enrollment,
    frameworkId: stage2.framework_id,
    module1Id: stage2.module_id,
    verifiedContentId,
  };
}

function buildAnswersFromStage5Package(
  pkgContent: Record<string, unknown>,
  preferCorrect: boolean,
): Record<string, string | number> {
  const questions = Array.isArray(pkgContent.questions)
    ? (pkgContent.questions as Array<Record<string, unknown>>)
    : [];
  const answers: Record<string, string | number> = {};
  for (const q of questions) {
    const qId = String(q.id);
    if (q.question_kind === 'mcq') {
      const correctIdx = typeof q.correct_option_index === 'number' ? q.correct_option_index : 0;
      const optionsCount = Array.isArray(q.options) ? q.options.length : 3;
      answers[qId] = preferCorrect ? correctIdx : (correctIdx + 1) % Math.max(2, optionsCount);
    } else {
      answers[qId] = preferCorrect
        ? 'We completed the sprint milestone on Tuesday, fixed the API latency issue, and aligned on Friday demo delivery.'
        : 'I finish task yesterday and will update later.';
    }
  }
  return answers;
}

test('PCE Release 3 full closed feedback loop: Stage 5 Module 1 -> KG update + adapted Module 2 -> final Module 2 -> Stage 6 report -> idempotent continuation roadmap', async (t) => {
  const tempR2Dir = await mkdtemp(join(tmpdir(), 'fluentduo-pce-r3-loop-'));
  t.after(() => rm(tempR2Dir, { recursive: true, force: true }));

  const ctx = await testApp(process.env, {
    AI_ENABLED: 'false',
    AI_EXECUTION_MODE: 'disabled',
    R2_STORAGE_MODE: 'local',
    R2_LOCAL_DIR: tempR2Dir,
    R2_KEY_PREFIX: 'pce-r3-loop',
  });
  t.after(() => ctx.close());

  const f = await setupTwoModuleFixture(ctx, '2026-11-10T01:00:00Z');

  // ==================== PART 1: STAGE 5 MODULE 1 -> ADAPTED MODULE 2 + KG FEEDBACK ====================

  // 1. Unassigned teacher cannot generate Stage 5 or Stage 6 -> 403
  assert.equal(
    (
      await f.otherTeacherClient.request(
        'POST',
        `/api/v1/teacher/pce/modules/${f.module1Id}/stage5/generate`,
        {},
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await f.otherTeacherClient.request(
        'POST',
        `/api/v1/teacher/pce/enrollments/${f.enrollment.id}/stage6/generate`,
        {},
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await f.otherTeacherClient.request(
        'GET',
        `/api/v1/teacher/pce/enrollments/${f.enrollment.id}/evaluations`,
      )
    ).status,
    403,
  );

  // 2. Assigned teacher generates Stage 5 evaluation for Module 1 -> 201, pending_review package + draft evaluation
  const stage5Gen1Res = await f.teacherClient.request(
    'POST',
    `/api/v1/teacher/pce/modules/${f.module1Id}/stage5/generate`,
    { teacher_guidance: 'Kiểm tra kỹ năng báo cáo tiến độ và đọc email công việc B1' },
  );
  assert.equal(stage5Gen1Res.status, 201, JSON.stringify(stage5Gen1Res.body));
  const stage5Gen1 = objectBody(stage5Gen1Res.body);
  assert.equal(stage5Gen1.module_id, f.module1Id);

  const eval1 = stage5Gen1.evaluation as Record<string, unknown>;
  const eval1Id = String(eval1.id);
  const stage5Pkg1 = stage5Gen1.package as Record<string, unknown>;
  const stage5Pkg1Id = String(stage5Pkg1.id);
  assert.equal(eval1.status, 'draft');
  assert.equal(eval1.package_id, stage5Pkg1Id);
  assert.equal(stage5Pkg1.stage, 'stage_5_module_eval');
  assert.equal(stage5Pkg1.review_status, 'pending_review');
  assert.equal((stage5Pkg1.validation_report as Record<string, unknown>).passed, true);

  // 3. Student MUST NOT see draft evaluation or pending_review Stage 5 package on GET /student/pce/competency-report
  const studentReportDraftRes = await f.studentClient.request(
    'GET',
    `/api/v1/student/pce/competency-report?enrollment_id=${f.enrollment.id}`,
  );
  assert.equal(studentReportDraftRes.status, 200);
  const studentReportDraft = objectBody(studentReportDraftRes.body);
  assert.deepEqual(studentReportDraft.evaluations, []);
  assert.equal(studentReportDraft.active_evaluation, null);
  assert.equal(studentReportDraft.competency_report, null);

  // Student attempting to submit draft evaluation before approval gets 409
  const earlySubmitRes = await f.studentClient.request(
    'POST',
    `/api/v1/student/pce/evaluations/${eval1Id}/submit`,
    { answers: { q1: 0 } },
  );
  assert.equal(earlySubmitRes.status, 409);

  // Teacher review queue includes pending Stage 5 package; unassigned teacher gets 403 on review/grade
  const queueWithStage5 = objectBody(
    (await f.teacherClient.request('GET', '/api/v1/teacher/pce/review-queue')).body,
  ).packages as Array<Record<string, unknown>>;
  assert.ok(
    queueWithStage5.some((entry) => (entry.package as Record<string, unknown>).id === stage5Pkg1Id),
    'Assigned teacher must see pending Stage 5 package in review queue',
  );
  assert.equal(
    (
      await f.otherTeacherClient.request(
        'PATCH',
        `/api/v1/teacher/pce/packages/${stage5Pkg1Id}/review`,
        { action: 'approve', expected_version: 1 },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await f.otherTeacherClient.request(
        'POST',
        `/api/v1/teacher/pce/evaluations/${eval1Id}/grade`,
        {
          skill_scores: { listening: 70, speaking: 70, reading: 70, writing: 70 },
        },
      )
    ).status,
    403,
  );

  // 4. Assigned teacher approves Stage 5 package -> evaluation transitions draft -> assigned and becomes visible to student
  const approveStage5Res = await f.teacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/packages/${stage5Pkg1Id}/review`,
    { action: 'approve', expected_version: 1, review_note: 'Giao bài kiểm tra cuối Chặng 1' },
  );
  assert.equal(approveStage5Res.status, 200, JSON.stringify(approveStage5Res.body));
  assert.equal(
    (objectBody(approveStage5Res.body).package as Record<string, unknown>).review_status,
    'approved',
  );

  const studentReportAssigned = objectBody(
    (
      await f.studentClient.request(
        'GET',
        `/api/v1/student/pce/competency-report?enrollment_id=${f.enrollment.id}`,
      )
    ).body,
  );
  const assignedActiveEval = studentReportAssigned.active_evaluation as Record<string, unknown>;
  assert.ok(assignedActiveEval, 'Student must now see assigned Stage 5 evaluation');
  assert.equal(assignedActiveEval.id, eval1Id);
  assert.equal(assignedActiveEval.status, 'assigned');

  // 5. Student submits answers -> 200, status === 'submitted', objective MCQ scoring recorded
  const mod1Answers = buildAnswersFromStage5Package(
    stage5Pkg1.content as Record<string, unknown>,
    true,
  );
  const submit1Res = await f.studentClient.request(
    'POST',
    `/api/v1/student/pce/evaluations/${eval1Id}/submit`,
    { answers: mod1Answers },
  );
  assert.equal(submit1Res.status, 200, JSON.stringify(submit1Res.body));
  const submit1Body = objectBody(submit1Res.body);
  assert.equal((submit1Body.evaluation as Record<string, unknown>).status, 'submitted');
  const objectiveScoring1 = submit1Body.objective_scoring as Record<string, unknown>;
  assert.ok(Number(objectiveScoring1.answered_count) >= 1);
  assert.ok(Number(objectiveScoring1.total_objective_count) >= 1);
  assert.equal(Number(objectiveScoring1.objective_score_pct), 100);

  // Teacher lists enrollment evaluations -> sees submitted eval1
  const teacherEvalsRes = await f.teacherClient.request(
    'GET',
    `/api/v1/teacher/pce/enrollments/${f.enrollment.id}/evaluations`,
  );
  assert.equal(teacherEvalsRes.status, 200);
  const teacherEvals = objectBody(teacherEvalsRes.body).evaluations as Array<
    Record<string, unknown>
  >;
  assert.ok(teacherEvals.some((e) => e.id === eval1Id && e.status === 'submitted'));

  // 6. Teacher grades Module 1 (strong score >= 85 -> accelerate) -> Module 1 completed + adapted Module 2 auto-drafted!
  const grade1Res = await f.teacherClient.request(
    'POST',
    `/api/v1/teacher/pce/evaluations/${eval1Id}/grade`,
    {
      skill_scores: { listening: 84, speaking: 88, reading: 90, writing: 86 },
      teacher_feedback: 'Làm chủ rất tốt cấu trúc họp Chặng 1, đủ điều kiện tăng tốc sang B2.',
    },
  );
  assert.equal(grade1Res.status, 200, JSON.stringify(grade1Res.body));
  const grade1Body = objectBody(grade1Res.body);
  const gradedEval1 = grade1Body.evaluation as Record<string, unknown>;
  const adaptation1 = grade1Body.adaptation as Record<string, unknown>;
  const nextModule = grade1Body.next_module as Record<string, unknown>;

  assert.equal(gradedEval1.status, 'graded');
  assert.equal(gradedEval1.mastery_decision, 'accelerate');
  assert.equal(adaptation1.mastery_decision, 'accelerate');
  assert.equal(grade1Body.final_report_package, null);
  assert.ok(nextModule, 'Grading non-final Module 1 must auto-draft adapted Module 2');

  const module2Id = String(nextModule.id);
  assert.equal(Number(nextModule.module_index), 2);
  assert.equal(nextModule.status, 'pending_review');
  assert.equal(nextModule.adapted_from_evaluation_id, eval1Id);
  assert.ok(
    typeof nextModule.adaptation_notes === 'string' &&
      nextModule.adaptation_notes.trim().length > 0,
    'Adapted Module 2 must carry non-empty adaptation_notes',
  );
  assert.equal(gradedEval1.next_module_id, module2Id);

  // Verify DB state: Module 1 is completed, pce_module_evaluations.next_module_id === module2Id
  const mod1Db = await ctx.fixtures.query<{ status: string }>(
    'SELECT status FROM curriculum_modules WHERE id = $1',
    [f.module1Id],
  );
  assert.equal(mod1Db.rows[0]?.status, 'completed');

  const eval1Db = await ctx.fixtures.query<{ next_module_id: string | null; status: string }>(
    'SELECT next_module_id, status FROM pce_module_evaluations WHERE id = $1',
    [eval1Id],
  );
  assert.equal(eval1Db.rows[0]?.status, 'graded');
  assert.equal(eval1Db.rows[0]?.next_module_id, module2Id);

  // Verify adapted Module 2 appears in Teacher Review Queue with adapted_from_evaluation_id & adaptation_notes
  const queueAfterGrade1 = objectBody(
    (await f.teacherClient.request('GET', '/api/v1/teacher/pce/review-queue')).body,
  ).items as Array<Record<string, unknown>>;
  const queuedMod2 = queueAfterGrade1.find(
    (entry) => (entry.module as Record<string, unknown>).id === module2Id,
  );
  assert.ok(queuedMod2, 'Adapted Module 2 must appear in teacher review queue');
  const queuedMod2Obj = queuedMod2.module as Record<string, unknown>;
  assert.equal(queuedMod2Obj.adapted_from_evaluation_id, eval1Id);
  assert.ok(
    typeof queuedMod2Obj.adaptation_notes === 'string' &&
      queuedMod2Obj.adaptation_notes.trim().length > 0,
  );

  // 7. Verify Knowledge Graph feedback loop (HTTP endpoint + KnowledgeGraphRepository.loadSignals) reflects graded Module 1 scores!
  const kgHttpRes = await f.studentClient.request(
    'GET',
    `/api/v1/enrollments/${f.enrollment.id}/knowledge-graph`,
  );
  assert.equal(kgHttpRes.status, 200, JSON.stringify(kgHttpRes.body));
  const kgBody = objectBody(kgHttpRes.body);
  assert.ok(Array.isArray(kgBody.nodes) && kgBody.nodes.length > 0);

  const kgRepo = ctx.app.get(KnowledgeGraphRepository);
  const db = ctx.app.get(Database);
  const authEnrollment = await kgRepo.findEnrollmentForAi(db, f.enrollment.id);
  assert.ok(authEnrollment);
  const kgSignals = await kgRepo.loadSignals(db, authEnrollment);
  assert.ok(
    kgSignals.skill_scores.some((s) => s.skill === 'speaking' && s.score > 0),
    'Knowledge Graph signals must include graded evaluation skill scores',
  );
  assert.ok(
    kgSignals.criterion_scores.some((c) => c.task_code === 'pce_module_eval'),
    'Knowledge Graph signals must ingest pce_module_eval mastery/weakness topics',
  );

  // ==================== PART 2: FINAL MODULE 2 -> AUTO STAGE 6 REPORT -> APPROVE -> CONTINUATION ====================

  // 8. Teacher approves adapted Module 2
  const approveMod2Res = await f.teacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/modules/${module2Id}/review`,
    {
      action: 'approve',
      version: Number(queuedMod2Obj.version),
      review_note: 'Duyệt Chặng 2 thích ứng sau đánh giá Chặng 1',
    },
  );
  assert.equal(approveMod2Res.status, 200, JSON.stringify(approveMod2Res.body));

  // 9. Teacher generates Stage 5 eval for final Module 2 -> approves -> student submits -> teacher grades
  const stage5Gen2Res = await f.teacherClient.request(
    'POST',
    `/api/v1/teacher/pce/modules/${module2Id}/stage5/generate`,
    {},
  );
  assert.equal(stage5Gen2Res.status, 201, JSON.stringify(stage5Gen2Res.body));
  const stage5Gen2 = objectBody(stage5Gen2Res.body);
  const eval2Id = String((stage5Gen2.evaluation as Record<string, unknown>).id);
  const stage5Pkg2 = stage5Gen2.package as Record<string, unknown>;
  const stage5Pkg2Id = String(stage5Pkg2.id);

  assert.equal(
    (
      await f.teacherClient.request(
        'PATCH',
        `/api/v1/teacher/pce/packages/${stage5Pkg2Id}/review`,
        {
          action: 'approve',
          expected_version: Number(stage5Pkg2.version),
        },
      )
    ).status,
    200,
  );

  const submit2Res = await f.studentClient.request(
    'POST',
    `/api/v1/student/pce/evaluations/${eval2Id}/submit`,
    { answers: buildAnswersFromStage5Package(stage5Pkg2.content as Record<string, unknown>, true) },
  );
  assert.equal(submit2Res.status, 200);

  // Grading final Module 2 automatically drafts Stage 6 competency report (`pending_review`)!
  const grade2Res = await f.teacherClient.request(
    'POST',
    `/api/v1/teacher/pce/evaluations/${eval2Id}/grade`,
    {
      skill_scores: { listening: 78, speaking: 82, reading: 84, writing: 80 },
      teacher_feedback: 'Hoàn thành xuất sắc toàn bộ chương trình, đạt chuẩn B2 vững vàng.',
    },
  );
  assert.equal(grade2Res.status, 200, JSON.stringify(grade2Res.body));
  const grade2Body = objectBody(grade2Res.body);
  assert.equal(grade2Body.next_module, null);
  const stage6ReportPkg = grade2Body.final_report_package as Record<string, unknown>;
  assert.ok(stage6ReportPkg, 'Grading final Module 2 must auto-draft Stage 6 competency report');
  const stage6PkgId = String(stage6ReportPkg.id);
  assert.equal(stage6ReportPkg.stage, 'stage_6_final_report');
  assert.equal(stage6ReportPkg.review_status, 'pending_review');
  assert.equal((stage6ReportPkg.validation_report as Record<string, unknown>).passed, true);

  // 10. Student MUST NOT see pending_review Stage 6 report yet!
  const studentBeforeReportApprove = objectBody(
    (
      await f.studentClient.request(
        'GET',
        `/api/v1/student/pce/competency-report?enrollment_id=${f.enrollment.id}`,
      )
    ).body,
  );
  assert.equal(studentBeforeReportApprove.competency_report, null);
  assert.equal((studentBeforeReportApprove.evaluations as unknown[]).length, 2);

  // Unassigned teacher cannot approve Stage 6 report -> 403
  assert.equal(
    (
      await f.otherTeacherClient.request(
        'PATCH',
        `/api/v1/teacher/pce/packages/${stage6PkgId}/review`,
        { action: 'approve', expected_version: 1 },
      )
    ).status,
    403,
  );

  // 11. Assigned teacher approves Stage 6 competency report -> final_report_package_id persisted in curriculum_frameworks!
  const approveStage6Res = await f.teacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/packages/${stage6PkgId}/review`,
    {
      action: 'approve',
      expected_version: Number(stage6ReportPkg.version),
      review_note: 'Xác nhận báo cáo năng lực đầu vào - đầu ra và lộ trình tiếp nối',
    },
  );
  assert.equal(approveStage6Res.status, 200, JSON.stringify(approveStage6Res.body));
  assert.equal(
    (objectBody(approveStage6Res.body).package as Record<string, unknown>).review_status,
    'approved',
  );

  const fwAfterStage6 = await ctx.fixtures.query<{ final_report_package_id: string | null }>(
    'SELECT final_report_package_id FROM curriculum_frameworks WHERE id = $1',
    [f.frameworkId],
  );
  assert.equal(fwAfterStage6.rows[0]?.final_report_package_id, stage6PkgId);

  // 12. Student now sees approved Stage 6 competency report with real entry/exit/delta scores & continuation roadmap
  const studentAfterReportApprove = objectBody(
    (
      await f.studentClient.request(
        'GET',
        `/api/v1/student/pce/competency-report?enrollment_id=${f.enrollment.id}`,
      )
    ).body,
  );
  const visibleReport = studentAfterReportApprove.competency_report as Record<string, unknown>;
  assert.ok(visibleReport, 'Student must see approved Stage 6 competency report');
  assert.equal(visibleReport.id, stage6PkgId);
  assert.equal(visibleReport.review_status, 'approved');

  const reportContent = visibleReport.content as Record<string, unknown>;
  const entryScores = reportContent.entry_skill_scores as Record<string, number>;
  const exitScores = reportContent.exit_skill_scores as Record<string, number>;
  const skillDeltas = reportContent.skill_deltas as Record<
    string,
    { entry: number; exit: number; delta: number }
  >;
  for (const skill of ['listening', 'speaking', 'reading', 'writing'] as const) {
    const entryVal = entryScores[skill];
    const exitVal = exitScores[skill];
    assert.equal(typeof entryVal, 'number');
    assert.equal(typeof exitVal, 'number');
    assert.equal(
      skillDeltas[skill]?.delta,
      Math.round(((exitVal ?? 0) - (entryVal ?? 0)) * 100) / 100,
    );
  }
  const continuationRoadmap = reportContent.continuation_roadmap as Record<string, unknown>;
  assert.ok(Array.isArray(continuationRoadmap.next_milestones));
  assert.ok((continuationRoadmap.next_milestones as unknown[]).length >= 1);

  // 13. Student starts continuation roadmap -> 201, creates new draft_preview framework, persists continuation_framework_id, and is idempotent!
  const startCont1Res = await f.studentClient.request(
    'POST',
    '/api/v1/student/pce/competency-report/start-continuation',
    { report_package_id: stage6PkgId },
  );
  assert.equal(startCont1Res.status, 201, JSON.stringify(startCont1Res.body));
  const cont1 = objectBody(startCont1Res.body);
  const contFwId = String(cont1.continuation_framework_id);
  const contFramework = cont1.framework as Record<string, unknown>;
  assert.notEqual(contFwId, f.frameworkId);
  assert.equal(contFramework.id, contFwId);
  assert.equal(contFramework.status, 'draft_preview');
  assert.equal(contFramework.enrollment_id, null);
  assert.equal(contFramework.entry_cefr, reportContent.exit_cefr);
  assert.equal(contFramework.target_cefr, continuationRoadmap.next_target_cefr);

  const fwContDb = await ctx.fixtures.query<{ continuation_framework_id: string | null }>(
    'SELECT continuation_framework_id FROM curriculum_frameworks WHERE id = $1',
    [f.frameworkId],
  );
  assert.equal(fwContDb.rows[0]?.continuation_framework_id, contFwId);

  // Second call is strictly idempotent: returns the exact same continuation_framework_id
  const startCont2Res = await f.studentClient.request(
    'POST',
    '/api/v1/student/pce/competency-report/start-continuation',
    { report_package_id: stage6PkgId },
  );
  assert.equal(startCont2Res.status, 201, JSON.stringify(startCont2Res.body));
  assert.equal(objectBody(startCont2Res.body).continuation_framework_id, contFwId);

  const studentReportWithCont = objectBody(
    (
      await f.studentClient.request(
        'GET',
        `/api/v1/student/pce/competency-report?enrollment_id=${f.enrollment.id}`,
      )
    ).body,
  );
  assert.equal(studentReportWithCont.continuation_framework_id, contFwId);
});

test('Stage 5 reinforce mastery decision (< pass_threshold) holds CEFR with high scaffolding on adapted Module 2', async (t) => {
  const tempR2Dir = await mkdtemp(join(tmpdir(), 'fluentduo-pce-r3-reinforce-'));
  t.after(() => rm(tempR2Dir, { recursive: true, force: true }));

  const ctx = await testApp(process.env, {
    AI_ENABLED: 'false',
    AI_EXECUTION_MODE: 'disabled',
    R2_STORAGE_MODE: 'local',
    R2_LOCAL_DIR: tempR2Dir,
    R2_KEY_PREFIX: 'pce-r3-reinforce',
  });
  t.after(() => ctx.close());

  const f = await setupTwoModuleFixture(ctx, '2026-11-12T01:00:00Z');

  const genRes = await f.teacherClient.request(
    'POST',
    `/api/v1/teacher/pce/modules/${f.module1Id}/stage5/generate`,
    {},
  );
  assert.equal(genRes.status, 201);
  const gen = objectBody(genRes.body);
  const evalId = String((gen.evaluation as Record<string, unknown>).id);
  const pkg = gen.package as Record<string, unknown>;
  const pkgId = String(pkg.id);

  assert.equal(
    (
      await f.teacherClient.request('PATCH', `/api/v1/teacher/pce/packages/${pkgId}/review`, {
        action: 'approve',
        expected_version: Number(pkg.version),
      })
    ).status,
    200,
  );

  // Student submits low-scoring answers
  const submitRes = await f.studentClient.request(
    'POST',
    `/api/v1/student/pce/evaluations/${evalId}/submit`,
    { answers: buildAnswersFromStage5Package(pkg.content as Record<string, unknown>, false) },
  );
  assert.equal(submitRes.status, 200);

  // Re-submitting an already-submitted evaluation is rejected cleanly with 409
  assert.equal(
    (
      await f.studentClient.request('POST', `/api/v1/student/pce/evaluations/${evalId}/submit`, {
        answers: {},
      })
    ).status,
    409,
  );

  // Teacher grades below pass threshold -> reinforce decision holds CEFR at B1 with high scaffolding
  const gradeRes = await f.teacherClient.request(
    'POST',
    `/api/v1/teacher/pce/evaluations/${evalId}/grade`,
    {
      skill_scores: { listening: 46, speaking: 50, reading: 54, writing: 48 },
      teacher_feedback: 'Cần củng cố thêm nền tảng nghe hiểu và phản xạ trước khi nâng lên B2.',
    },
  );
  assert.equal(gradeRes.status, 200, JSON.stringify(gradeRes.body));
  const gradeBody = objectBody(gradeRes.body);
  const adaptation = gradeBody.adaptation as Record<string, unknown>;
  const nextModule = gradeBody.next_module as Record<string, unknown>;

  assert.equal(adaptation.mastery_decision, 'reinforce');
  assert.equal(adaptation.recommended_next_cefr, 'B1');
  assert.equal(adaptation.recommended_scaffolding, 'high');
  assert.ok(nextModule);
  assert.equal(nextModule.target_cefr, 'B1');
  assert.equal(nextModule.adapted_from_evaluation_id, evalId);
  assert.equal(nextModule.status, 'pending_review');
});
