import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  CertificatesService,
  extractCertificatePdfActualText,
} from '../../apps/api/src/modules/learning/application/certificates.service';
import { PceAsyncTriggerService } from '../../apps/api/src/modules/pce/application/pce-async-trigger.service';
import {
  applyContentFitCalibration,
  onLessonCompletedProgressSync,
  onSubmissionReviewedProgressSync,
} from '../../apps/api/src/modules/pce/pce.public';
import { objectBody, testApp, valueId, valueVersion } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp(process.env, {
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'fixture',
    FIRST_CONVERSATION_ENABLED: 'true',
    FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
  });
});

after(async () => {
  if (ctx) await ctx.close();
});

async function seedEnrollmentFixture() {
  const admin = await ctx.actor('admin');
  const mentor = await ctx.actor('teacher');
  const subTeacher = await ctx.actor('teacher');
  const unrelatedTeacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const otherStudent = await ctx.actor('student');

  // Give student a genuine Vietnamese display name with full diacritics
  await ctx.fixtures.query('UPDATE users SET display_name = $2 WHERE id = $1', [
    student.id,
    'Nguyễn Minh Đức',
  ]);
  await ctx.fixtures.query(
    `UPDATE student_profiles
     SET contact = '0909888777',
         target_description = 'Luyện giao tiếp tiếng Anh công việc B2',
         cefr_target = 'B2',
         preferred_skills = ARRAY['speaking', 'listening']::text[]
     WHERE user_id = $1`,
    [student.id],
  );

  const a = await ctx.client(admin);
  const m = await ctx.client(mentor);
  const sub = await ctx.client(subTeacher);
  const u = await ctx.client(unrelatedTeacher);
  const s = await ctx.client(student);
  const o = await ctx.client(otherStudent);

  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: `S3-${randomUUID().slice(0, 8)}`,
    title: 'Tiếng Anh Giao Tiếp Ứng Dụng B2',
    package_units: 12,
    price_vnd: 3_600_000,
    cefr_from: 'A2',
    cefr_to: 'B2',
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201, JSON.stringify(courseRes.body));
  const courseId = valueId(courseRes.body);

  const enrollRes = await a.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: student.id, mentor_id: mentor.id, course_id: courseId },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollRes.status, 201, JSON.stringify(enrollRes.body));
  const enrollmentId = valueId(enrollRes.body);

  // Grant credits
  const payRes = await a.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 3_600_000,
      credit_units: 12,
      method: 'bank_transfer',
      reference: `S3-PAY-${randomUUID().slice(0, 8)}`,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  const confirmRes = await a.request(
    'POST',
    `/api/v1/payment-records/${valueId(payRes.body)}/confirmations`,
    { version: valueVersion(payRes.body), reason: 'Sprint 3 test' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confirmRes.status, 200);
  await ctx.app.get(PceAsyncTriggerService).drain();

  return {
    admin,
    mentor,
    subTeacher,
    unrelatedTeacher,
    student,
    otherStudent,
    a,
    m,
    sub,
    u,
    s,
    o,
    courseId,
    enrollmentId,
  };
}

test('Sprint 3 E2E: Placement auto-seeds baseline, unified progress timeline + RBAC, PCE certificate eligibility & Vietnamese UTF-8 PDF', async () => {
  ctx.clock.instant = new Date('2026-12-09T03:00:00Z');
  const f = await seedEnrollmentFixture();

  // Seed completed placement assessment in first_conversation_sessions & first_conversation_assessments
  await ctx.fixtures.query(
    `INSERT INTO first_conversation_sessions (student_id, step, offer_pending, assessment_mode, answers, proposal, version, completed_at)
     VALUES ($1, 'completed', FALSE, 'ai_unique', '{"goal":"work"}'::jsonb, '{"summary":"B1 -> B2"}'::jsonb, 2, '2026-11-01T08:30:00Z')
     ON CONFLICT (student_id) DO UPDATE SET step = 'completed', offer_pending = FALSE, assessment_mode = 'ai_unique', proposal = EXCLUDED.proposal, completed_at = '2026-11-01T08:30:00Z'`,
    [f.student.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO first_conversation_assessments (
       student_id, blueprint, version, evidence_revision, started_at, submitted_at, ai_exam_snapshot, ai_evaluation
     ) VALUES (
       $1, 'ai-placement-v2', 2, 1, '2026-11-01T08:00:00Z', '2026-11-01T08:25:00Z',
       '{"theme_key":"workplace"}'::jsonb,
       '{"provenance":"ai_live","overall_cefr":"B1","overall_score":62,"listening_score":64,"speaking_score":58,"reading_score":66,"writing_score":60}'::jsonb
     )
     ON CONFLICT (student_id) DO UPDATE SET evidence_revision = 1, ai_exam_snapshot = EXCLUDED.ai_exam_snapshot, ai_evaluation = EXCLUDED.ai_evaluation`,
    [f.student.id],
  );

  // 1. GET /enrollments/:id/progress auto-seeds placement baseline -> NEVER baseline: null!
  const progRes = await f.s.request(
    'GET',
    `/api/v1/enrollments/${f.enrollmentId}/progress?rubric_version=internal-v1`,
  );
  assert.equal(progRes.status, 200, JSON.stringify(progRes.body));
  const progBody = objectBody(progRes.body);
  assert.ok(progBody.baseline !== null, 'Baseline must NOT be null after placement');
  const baselineObj = objectBody(progBody.baseline);
  const baselineScores = baselineObj.scores as Array<{ skill: string; score: number }>;
  assert.equal(baselineScores.find((x) => x.skill === 'listening')?.score, 64);
  assert.equal(baselineScores.find((x) => x.skill === 'speaking')?.score, 58);

  // Verify idempotent assessments row was written with source_kind = 'placement_auto'
  const seededRows = await ctx.fixtures.query<{ id: string; source_kind: string; status: string }>(
    `SELECT id, source_kind, status FROM assessments WHERE enrollment_id = $1 AND rubric_version = 'internal-v1'`,
    [f.enrollmentId],
  );
  assert.equal(seededRows.rows.length, 1);
  assert.equal(seededRows.rows[0]?.source_kind, 'placement_auto');
  assert.equal(seededRows.rows[0]?.status, 'published');

  // Seed 8 completed 1-on-1 lessons + 1 PCE framework/module/evaluation + Stage 6 final report
  const availId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id, teacher_id, starts_at, ends_at)
     VALUES ($1, $2, '2026-11-05T00:00:00Z', '2026-12-08T23:00:00Z')`,
    [availId, f.mentor.id],
  );
  for (let i = 1; i <= 8; i++) {
    const start = new Date(Date.UTC(2026, 10, 5 + i, 8, 0, 0));
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    await ctx.fixtures.query(
      `INSERT INTO lessons(id, enrollment_id, availability_id, starts_at, status, lesson_kind, ended_at)
       VALUES ($1, $2, $3, $4, 'completed', 'regular', $5)`,
      [randomUUID(), f.enrollmentId, availId, start, end],
    );
  }

  // Also schedule 1 active lesson for subTeacher so subTeacher has active substitute access
  const subAvailId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id, teacher_id, starts_at, ends_at)
     VALUES ($1, $2, '2026-12-12T08:00:00Z', '2026-12-12T10:00:00Z')`,
    [subAvailId, f.subTeacher.id],
  );
  const subLessonId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO lessons(id, enrollment_id, availability_id, starts_at, status, lesson_kind)
     VALUES ($1, $2, $3, '2026-12-12T08:00:00Z', 'scheduled', 'regular')`,
    [subLessonId, f.enrollmentId, subAvailId],
  );

  // Seed completed PCE framework + completed module + graded Stage 5 eval (B2) + approved Stage 6 final report
  const fwId = randomUUID();
  const modId = randomUUID();
  const stage6PkgId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO curriculum_frameworks (
       id, student_id, enrollment_id, assessment_mode, status, entry_cefr, target_cefr,
       learner_profile_json, roadmap_json, validation_report_json, provenance
     ) VALUES (
       $1, $2, $3, 'ai_unique', 'active', 'B1', 'B2',
       '{"skill_scores":{"listening":64,"speaking":58,"reading":66,"writing":60},"weak_topics":["past tense"]}'::jsonb,
       '{}'::jsonb, '{}'::jsonb, 'deterministic_fallback'
     )`,
    [fwId, f.student.id, f.enrollmentId],
  );
  await ctx.fixtures.query(
    `INSERT INTO curriculum_modules (id, framework_id, module_index, title, target_cefr, status)
     VALUES ($1, $2, 1, 'Chặng 1: Giao tiếp công việc B2', 'B2', 'completed')`,
    [modId, fwId],
  );
  await ctx.fixtures.query(
    `INSERT INTO pce_module_evaluations (
       id, framework_id, module_id, enrollment_id, student_id, status,
       skill_scores_json, overall_score, achieved_cefr, mastery_decision, graded_at
     ) VALUES (
       $1, $2, $3, $4, $5, 'graded',
       '{"listening":78,"speaking":82,"reading":76,"writing":75}'::jsonb,
       77.8, 'B2', 'advance', '2026-12-08T10:00:00Z'
     )`,
    [randomUUID(), fwId, modId, f.enrollmentId, f.student.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO learning_packages (
       id, student_id, enrollment_id, framework_id, stage, package_type, title,
       content_json, provenance, validation_report_json, review_status
     ) VALUES (
       $1, $2, $3, $4, 'stage_6_final_report', 'competency_report', 'Báo cáo năng lực đầu ra B2',
       '{"exit_cefr":"B2"}'::jsonb, 'deterministic_fallback', '{}'::jsonb, 'approved'
     )`,
    [stage6PkgId, f.student.id, f.enrollmentId, fwId],
  );
  await ctx.fixtures.query(
    `UPDATE curriculum_frameworks SET final_report_package_id = $2 WHERE id = $1`,
    [fwId, stage6PkgId],
  );

  // 2. Unified Progress Timeline + RBAC check
  const timelineStudent = await f.s.request(
    'GET',
    `/api/v1/enrollments/${f.enrollmentId}/progress/timeline`,
  );
  assert.equal(timelineStudent.status, 200, JSON.stringify(timelineStudent.body));
  const tl = objectBody(timelineStudent.body);
  assert.equal(tl.total_completed_lessons, 8);
  assert.equal(tl.total_study_hours, 8);
  assert.equal(tl.current_cefr, 'B2');
  assert.equal(tl.target_cefr, 'B2');
  assert.equal(tl.recommended_cadence_lessons, 8);
  const tlPoints = tl.points as Array<{ source: string }>;
  assert.ok(tlPoints.some((p) => p.source === 'placement'));
  assert.ok(tlPoints.some((p) => p.source === 'pce_stage5'));
  assert.ok(tlPoints.some((p) => p.source === 'lesson_milestone'));

  // Mentor, lesson teacher, and admin allowed; unrelated teacher 403; other student 404
  assert.equal(
    (await f.m.request('GET', `/api/v1/enrollments/${f.enrollmentId}/progress/timeline`)).status,
    200,
  );
  assert.equal(
    (await f.sub.request('GET', `/api/v1/enrollments/${f.enrollmentId}/progress/timeline`)).status,
    200,
  );
  assert.equal(
    (await f.a.request('GET', `/api/v1/enrollments/${f.enrollmentId}/progress/timeline`)).status,
    200,
  );
  assert.equal(
    (await f.u.request('GET', `/api/v1/enrollments/${f.enrollmentId}/progress/timeline`)).status,
    403,
  );
  assert.equal(
    (await f.o.request('GET', `/api/v1/enrollments/${f.enrollmentId}/progress/timeline`)).status,
    404,
  );

  // 3. Certificate eligibility recognizes PCE Stage 5/6 completion with 0 legacy learning_plans!
  const certCheck = await f.s.request('GET', `/api/v1/enrollments/${f.enrollmentId}/certificates`);
  assert.equal(certCheck.status, 200, JSON.stringify(certCheck.body));
  const elig = objectBody(objectBody(certCheck.body).eligibility);
  assert.equal(elig.eligible, true, JSON.stringify(elig));
  assert.equal(elig.achieved_cefr, 'B2');

  const issueRes = await f.s.request('POST', `/api/v1/enrollments/${f.enrollmentId}/certificates`);
  assert.equal(issueRes.status, 201, JSON.stringify(issueRes.body));
  const cert = objectBody(issueRes.body);
  const pdf = await ctx.app.get(CertificatesService).downloadPdf(f.student, String(cert.id));
  const actualTexts = extractCertificatePdfActualText(pdf.pdfBuffer).join('\n');
  assert.ok(
    actualTexts.includes('Nguyễn Minh Đức'),
    'PDF must preserve full Vietnamese student name',
  );
  assert.ok(
    actualTexts.includes('Tiếng Anh Giao Tiếp Ứng Dụng B2'),
    'PDF must preserve full Vietnamese course title',
  );
  assert.ok(actualTexts.includes('8 giờ'), 'PDF must display 1-on-1 study hours');
  assert.ok(actualTexts.includes('B2'), 'PDF must display achieved CEFR');
});

test('Sprint 3 E2E: All 5 Teacher Blind Spots closed with strict RBAC + zero IDOR, substitute profile fix, roster enrichment, and expanded streak/heatmap', async () => {
  ctx.clock.instant = new Date('2026-12-09T04:00:00Z');
  const f = await seedEnrollmentFixture();

  // Seed placement + PCE framework + active substitute lesson + exam attempt + AI conversation
  await ctx.fixtures.query(
    `INSERT INTO first_conversation_sessions (student_id, step, offer_pending, assessment_mode, answers, proposal, version, completed_at)
     VALUES ($1, 'completed', FALSE, 'quick', '{"goal":"work"}'::jsonb, '{"summary":"Quick check"}'::jsonb, 2, '2026-12-01T02:15:00Z')
     ON CONFLICT (student_id) DO UPDATE SET step = 'completed', offer_pending = FALSE, proposal = EXCLUDED.proposal, completed_at = '2026-12-01T02:15:00Z'`,
    [f.student.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO first_conversation_assessments (
       student_id, blueprint, version, evidence_revision, listening_result, started_at, submitted_at
     ) VALUES ($1, 'quick-check-v1', 2, 1, '{"gist":2,"details":1}'::jsonb, '2026-12-01T02:00:00Z', '2026-12-01T02:10:00Z')
     ON CONFLICT (student_id) DO UPDATE SET evidence_revision = 1`,
    [f.student.id],
  );

  const subAvailId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id, teacher_id, starts_at, ends_at)
     VALUES ($1, $2, '2026-12-11T08:00:00Z', '2026-12-11T10:00:00Z')`,
    [subAvailId, f.subTeacher.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO lessons(id, enrollment_id, availability_id, starts_at, status, lesson_kind)
     VALUES ($1, $2, $3, '2026-12-11T08:00:00Z', 'scheduled', 'regular')`,
    [randomUUID(), f.enrollmentId, subAvailId],
  );

  // Seed AI conversation on today (2026-12-09) so streak = 1 via ai_practice_conversations!
  const convId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO ai_practice_conversations (
       id, enrollment_id, student_id, scenario_kind, topic_title, persona_name,
       difficulty_band, target_phrases, status, turn_count, provider_name, model_name, created_at, completed_at
     ) VALUES (
       $1, $2, $3, 'workplace', 'Sprint Retrospective', 'Alex',
       'core', '{}', 'completed', 4, 'deterministic_fixture', 'fixture',
       '2026-12-09T02:00:00Z', '2026-12-09T02:15:00Z'
     )`,
    [convId, f.enrollmentId, f.student.id],
  );

  // Blind Spot 1: Placement assessment (both query param AND /enrollments/:id/placement-assessment)
  assert.equal(
    (
      await f.m.request(
        'GET',
        `/api/v1/student/first-conversation/assessment?enrollment_id=${f.enrollmentId}`,
      )
    ).status,
    200,
  );
  assert.equal(
    (await f.m.request('GET', `/api/v1/enrollments/${f.enrollmentId}/placement-assessment`)).status,
    200,
  );
  assert.equal(
    (await f.sub.request('GET', `/api/v1/enrollments/${f.enrollmentId}/placement-assessment`))
      .status,
    200,
  );
  assert.equal(
    (await f.u.request('GET', `/api/v1/enrollments/${f.enrollmentId}/placement-assessment`)).status,
    403,
  );

  // Blind Spot 2: PCE Roadmap
  assert.equal(
    (await f.m.request('GET', `/api/v1/student/pce/roadmap?enrollment_id=${f.enrollmentId}`))
      .status,
    200,
  );
  assert.equal(
    (await f.sub.request('GET', `/api/v1/student/pce/roadmap?enrollment_id=${f.enrollmentId}`))
      .status,
    200,
  );
  assert.equal(
    (await f.u.request('GET', `/api/v1/student/pce/roadmap?enrollment_id=${f.enrollmentId}`))
      .status,
    403,
  );

  // Blind Spot 3: PCE Stage 6 Competency Report
  assert.equal(
    (
      await f.m.request(
        'GET',
        `/api/v1/student/pce/competency-report?enrollment_id=${f.enrollmentId}`,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await f.u.request(
        'GET',
        `/api/v1/student/pce/competency-report?enrollment_id=${f.enrollmentId}`,
      )
    ).status,
    403,
  );

  // Blind Spot 4 + M-P2-21/22: Study Summary (includes ai_practice_conversations in streak + all-time totals)
  const summaryRes = await f.m.request(
    'GET',
    `/api/v1/ai-practice/study-summary?enrollment_id=${f.enrollmentId}`,
  );
  assert.equal(summaryRes.status, 200, JSON.stringify(summaryRes.body));
  const summaryBody = objectBody(summaryRes.body);
  assert.equal(objectBody(summaryBody.streak).current_streak_days, 1);
  assert.equal(summaryBody.all_time_active_days, 1);
  assert.equal(typeof summaryBody.total_study_minutes, 'number');
  assert.equal(typeof summaryBody.total_lessons_completed, 'number');
  assert.equal(
    (
      await f.sub.request(
        'GET',
        `/api/v1/ai-practice/study-summary?enrollment_id=${f.enrollmentId}`,
      )
    ).status,
    200,
  );
  assert.equal(
    (await f.u.request('GET', `/api/v1/ai-practice/study-summary?enrollment_id=${f.enrollmentId}`))
      .status,
    403,
  );

  // Blind Spot 5: AI Conversations & Debriefs
  const convListRes = await f.m.request(
    'GET',
    `/api/v1/ai-practice/conversations?enrollment_id=${f.enrollmentId}`,
  );
  assert.equal(convListRes.status, 200, JSON.stringify(convListRes.body));
  assert.equal((objectBody(convListRes.body).items as unknown[]).length, 1);
  assert.equal(
    (await f.m.request('GET', `/api/v1/ai-practice/conversations/${convId}`)).status,
    200,
  );
  assert.equal(
    (await f.u.request('GET', `/api/v1/ai-practice/conversations?enrollment_id=${f.enrollmentId}`))
      .status,
    403,
  );
  assert.equal(
    (await f.u.request('GET', `/api/v1/ai-practice/conversations/${convId}`)).status,
    403,
  );

  // Substitute teacher GET /students/:id retains learning targets while stripping contact PII
  const subProfileRes = await f.sub.request('GET', `/api/v1/students/${f.student.id}`);
  assert.equal(subProfileRes.status, 200);
  const subProfile = objectBody(subProfileRes.body);
  assert.equal(subProfile.contact, null);
  assert.equal(subProfile.target_description, 'Luyện giao tiếp tiếng Anh công việc B2');
  assert.equal(subProfile.cefr_target, 'B2');
  assert.deepEqual(subProfile.preferred_skills, ['speaking', 'listening']);

  // Enriched GET /api/v1/teacher/roster
  const rosterRes = await f.m.request('GET', '/api/v1/teacher/roster');
  assert.equal(rosterRes.status, 200, JSON.stringify(rosterRes.body));
  const rosterItems = objectBody(rosterRes.body).items as Array<Record<string, unknown>>;
  const item = rosterItems.find((r) => r.enrollment_id === f.enrollmentId);
  assert.ok(item, 'Expected student enrollment in mentor roster');
  assert.equal(item.placement_score, 75);
  assert.equal(item.streak_days, 1);
  assert.equal(item.total_study_hours, 0);
  assert.ok(typeof item.last_activity_at === 'string');
});

test('Sprint 3 E2E: Direct DB execution of exported closed-loop telemetry hooks (M-P1-11, M-P1-12, M-P3-08)', async () => {
  ctx.clock.instant = new Date('2026-12-09T06:00:00Z');
  const f = await seedEnrollmentFixture();

  // Seed published learning plan + goal item
  const planId = randomUUID();
  const itemId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO learning_plans(id, enrollment_id, author_id, revision, goal, status, published_at)
     VALUES ($1, $2, $3, 1, 'Improve fluency', 'published', '2026-11-01T00:00:00Z')`,
    [planId, f.enrollmentId, f.mentor.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO learning_plan_items(id, plan_id, sequence_no, skill, objective, target_score)
     VALUES ($1, $2, 1, 'writing', 'Master business emails', 80)`,
    [itemId, planId],
  );

  // Seed PCE framework + module + curriculum_lesson
  const fwId = randomUUID();
  const modId = randomUUID();
  const curLessonId = randomUUID();
  const availId = randomUUID();
  const lessonId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id, teacher_id, starts_at, ends_at)
     VALUES ($1, $2, '2026-12-08T08:00:00Z', '2026-12-08T10:00:00Z')`,
    [availId, f.mentor.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO lessons(id, enrollment_id, availability_id, starts_at, status, lesson_kind, ended_at)
     VALUES ($1, $2, $3, '2026-12-08T08:00:00Z', 'completed', 'regular', '2026-12-08T09:00:00Z')`,
    [lessonId, f.enrollmentId, availId],
  );
  await ctx.fixtures.query(
    `INSERT INTO lesson_notes(lesson_id, summary, strengths, improvements, version)
     VALUES ($1, 'Practiced email opening and closing phrases', 'Polite tone', 'Article usage', 1)`,
    [lessonId],
  );
  await ctx.fixtures.query(
    `INSERT INTO lesson_learning_goals(lesson_id, item_id) VALUES ($1, $2)`,
    [lessonId, itemId],
  );
  await ctx.fixtures.query(
    `INSERT INTO curriculum_frameworks (
       id, student_id, enrollment_id, assessment_mode, status, entry_cefr, target_cefr,
       learner_profile_json, roadmap_json, validation_report_json, provenance
     ) VALUES (
       $1, $2, $3, 'quick', 'active', 'A2', 'B1',
       '{"skill_scores":{"writing":60},"weak_topics":[]}'::jsonb,
       '{}'::jsonb, '{}'::jsonb, 'deterministic_fallback'
     )`,
    [fwId, f.student.id, f.enrollmentId],
  );
  await ctx.fixtures.query(
    `INSERT INTO curriculum_modules (id, framework_id, module_index, title, target_cefr, status)
     VALUES ($1, $2, 1, 'Module 1', 'B1', 'approved')`,
    [modId, fwId],
  );
  await ctx.fixtures.query(
    `INSERT INTO curriculum_lessons (id, module_id, lesson_index, booked_lesson_id, title, status)
     VALUES ($1, $2, 1, $3, 'Lesson 1', 'approved')`,
    [curLessonId, modId, lessonId],
  );

  // 1. Run onLessonCompletedProgressSync directly against real PostgreSQL
  const lessonSync = await onLessonCompletedProgressSync(ctx.db, {
    lessonId,
    enrollmentId: f.enrollmentId,
    attendance: 'attended',
    summary: 'Completed business email drill cleanly',
    completedBy: f.mentor.id,
  });
  assert.equal(lessonSync.deliveredLessonsCount, 1);
  assert.equal(lessonSync.goalEvidenceRecorded, 1);
  assert.equal(lessonSync.stage5ReadyModuleId, modId);

  const deliveredRow = (
    await ctx.fixtures.query<{ status: string; delivered_at: Date | null }>(
      'SELECT status, delivered_at FROM curriculum_lessons WHERE id = $1',
      [curLessonId],
    )
  ).rows[0];
  assert.equal(deliveredRow?.status, 'delivered');
  assert.ok(deliveredRow?.delivered_at !== null);

  // 2. Submit & review homework via real HTTP endpoints + run onSubmissionReviewedProgressSync
  const assignmentId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO assignments(id, enrollment_id, teacher_id, title, instructions, due_at, focus_skill)
     VALUES ($1, $2, $3, 'Write a client email', 'Write 120 words', CURRENT_TIMESTAMP + INTERVAL '7 days', 'writing')`,
    [assignmentId, f.enrollmentId, f.mentor.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO assignment_learning_goals(assignment_id, item_id) VALUES ($1, $2)`,
    [assignmentId, itemId],
  );
  const subPut = await f.s.request('PUT', `/api/v1/assignments/${assignmentId}/submission`, {
    answer_text: 'Dear client, thank you for meeting with us yesterday.',
    version: 0,
  });
  assert.equal(subPut.status, 201, JSON.stringify(subPut.body));
  const submissionId = valueId(subPut.body);
  const reviewRes = await f.m.request('POST', `/api/v1/submissions/${submissionId}/reviews`, {
    score: 84,
    feedback: 'Good tone, watch articles.',
    version: valueVersion(subPut.body),
  });
  assert.equal(reviewRes.status, 200, JSON.stringify(reviewRes.body));

  const hwSync = await onSubmissionReviewedProgressSync(ctx.db, {
    submissionId,
    assignmentId,
    enrollmentId: f.enrollmentId,
    studentId: f.student.id,
    score: 84,
    maxScore: 100,
    feedback: 'Good tone, watch articles.',
    errorTags: ['definite article usage', 'formal closing'],
    reviewedBy: f.mentor.id,
  });
  assert.equal(hwSync.signalRecorded, true);
  assert.equal(hwSync.goalEvidenceRecorded, 1);
  assert.equal(hwSync.pceProfileUpdated, true);
  assert.equal(hwSync.fsrsCardsCreated, 2);

  // Verify FSRS homework_error cards + Knowledge Graph signal persisted
  const cardRows = await ctx.fixtures.query<{ source_type: string }>(
    `SELECT source_type FROM ai_practice_review_cards WHERE enrollment_id = $1 AND source_type = 'homework_error'`,
    [f.enrollmentId],
  );
  assert.equal(cardRows.rows.length, 2);

  const kgRes = await f.m.request('GET', `/api/v1/enrollments/${f.enrollmentId}/knowledge-graph`);
  assert.equal(kgRes.status, 200);

  // 3. Run applyContentFitCalibration directly against real PostgreSQL
  const cal = await applyContentFitCalibration(ctx.db, {
    enrollmentId: f.enrollmentId,
    lessonId,
    contentFit: 2,
  });
  assert.equal(cal.cefr_adjustment, -1);
  assert.equal(cal.scaffolding_bias, 'high');
  assert.equal(cal.frameworkUpdated, true);

  const fwCal = (
    await ctx.fixtures.query<{ difficulty_calibration_json: Record<string, unknown> }>(
      'SELECT difficulty_calibration_json FROM curriculum_frameworks WHERE id = $1',
      [fwId],
    )
  ).rows[0]?.difficulty_calibration_json;
  assert.equal(fwCal?.['pace_signal'], 'ease_off');
  assert.equal(fwCal?.['cefr_adjustment'], -1);
});

test('Sprint 3 E2E: Non-blocking async PCE Stage 3 & Stage 4 triggers (M-P2-03) record pce_generation_jobs and complete after drain', async () => {
  ctx.clock.instant = new Date('2026-12-09T00:00:00Z');
  const f = await seedEnrollmentFixture();

  // Seed active PCE framework + approved module + approved curriculum lesson slot
  const fwId = randomUUID();
  const modId = randomUUID();
  const curLessonId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO curriculum_frameworks (
       id, student_id, enrollment_id, assessment_mode, status, entry_cefr, target_cefr,
       learner_profile_json, roadmap_json, validation_report_json, provenance
     ) VALUES (
       $1, $2, $3, 'quick', 'active', 'A2', 'B1',
       '{"skill_scores":{"speaking":65,"listening":68},"weak_topics":["work_meeting"]}'::jsonb,
       '{"modules":[{"module_index":1,"title":"Module 1"}]}'::jsonb,
       '{"passed":true}'::jsonb,
       'deterministic_fallback'
     )`,
    [fwId, f.student.id, f.enrollmentId],
  );
  await ctx.fixtures.query(
    `INSERT INTO curriculum_modules (id, framework_id, module_index, title, target_cefr, status)
     VALUES ($1, $2, 1, 'Module 1 Async', 'B1', 'approved')`,
    [modId, fwId],
  );
  await ctx.fixtures.query(
    `INSERT INTO curriculum_lessons (id, module_id, lesson_index, title, status)
     VALUES ($1, $2, 1, 'Lesson 1 Async', 'approved')`,
    [curLessonId, modId],
  );

  // Create teacher availability and book lesson via POST /api/v1/lessons -> triggers async Stage 3
  const availId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id, teacher_id, starts_at, ends_at)
     VALUES ($1, $2, '2026-12-09T02:00:00Z', '2026-12-09T04:00:00Z')`,
    [availId, f.mentor.id],
  );

  const bookStart = performance.now();
  const bookRes = await f.s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: f.enrollmentId,
      availability_id: availId,
      starts_at: '2026-12-09T02:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  const bookElapsedMs = performance.now() - bookStart;
  assert.equal(bookRes.status, 201, JSON.stringify(bookRes.body));
  assert.ok(bookElapsedMs < 2000, `POST /lessons took too long: ${bookElapsedMs}ms`);
  const lessonId = valueId(bookRes.body);

  const asyncTrigger = ctx.app.get(PceAsyncTriggerService);
  await asyncTrigger.drain();

  const stage3Jobs = await ctx.fixtures.query<{ stage: string; status: string }>(
    `SELECT stage, status FROM pce_generation_jobs
     WHERE lesson_id = $1 AND stage = 'stage_3_pre_lesson'`,
    [lessonId],
  );
  assert.equal(stage3Jobs.rows.length, 1);
  assert.equal(stage3Jobs.rows[0]?.status, 'ready');

  // Complete lesson & save notes via PUT /api/v1/lessons/:id/notes -> triggers async Stage 4
  ctx.clock.instant = new Date('2026-12-09T03:30:00Z');
  const compRes = await f.m.request(
    'POST',
    `/api/v1/lessons/${lessonId}/completions`,
    { attendance: 'attended', summary: 'Practiced past simple in standup', version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(compRes.status, 200, JSON.stringify(compRes.body));

  // Completion with a summary also queues Stage 4. Exercise both writes separately.
  await asyncTrigger.drain();
  const completionJobs = await ctx.fixtures.query<{ id: string; status: string }>(
    "SELECT id,status FROM pce_generation_jobs WHERE lesson_id=$1 AND stage='stage_4_remedial'",
    [lessonId],
  );
  assert.equal(completionJobs.rows.length, 1);
  const completionJob = completionJobs.rows[0];
  assert.ok(completionJob);
  assert.equal(completionJob.status, 'ready');
  const notesStart = performance.now();
  const notesRes = await f.m.request('PUT', `/api/v1/lessons/${lessonId}/notes`, {
    summary: 'Student handled meeting agenda well, needs past tense verb review',
    strengths: 'Clear structure',
    improvements: 'Irregular past tense verbs',
    version: 1,
    error_items: [
      {
        category: 'grammar',
        learner_expression: 'Yesterday I go to meeting',
        corrected_expression: 'Yesterday I went to the meeting',
        explanation: 'Use past simple went with yesterday.',
      },
    ],
  });
  const notesElapsedMs = performance.now() - notesStart;
  assert.equal(notesRes.status, 200, JSON.stringify(notesRes.body));
  assert.ok(notesElapsedMs < 2000, `PUT /notes took too long: ${notesElapsedMs}ms`);

  await asyncTrigger.drain();

  const stage4Jobs = await ctx.fixtures.query<{ stage: string; status: string }>(
    `SELECT stage, status FROM pce_generation_jobs
     WHERE lesson_id = $1 AND stage = 'stage_4_remedial' AND id <> $2`,
    [lessonId, completionJob.id],
  );
  assert.equal(stage4Jobs.rows.length, 1);
  assert.equal(stage4Jobs.rows[0]?.status, 'ready');
});
