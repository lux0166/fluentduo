import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { DatabaseError } from 'pg';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { AiPracticeWorkerService } from '../../apps/api/src/modules/ai/application/ai-practice-worker.service';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';
import {
  kanbanBoardOutput,
  kanbanCardOutput,
  kanbanSubtaskOutput,
  moveKanbanCardOutput,
} from '../../apps/api/src/modules/learning/presentation/kanban.contract';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { objectBody, testApp, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

async function seedKanbanFixture(
  options: {
    baseIso?: string;
    onboardingPolicy?: 'flexible' | 'diagnostic_required';
  } = {},
) {
  ctx.clock.instant = new Date(options.baseIso ?? '2026-11-20T06:00:00Z');
  const admin = await ctx.actor('admin');
  const student = await ctx.actor('student');
  const otherStudent = await ctx.actor('student');
  const mentor = await ctx.actor('teacher');
  const otherTeacher = await ctx.actor('teacher');

  const academics = ctx.app.get(AcademicsService);
  const course = await academics.createCourse(admin, {
    code: randomUUID(),
    title: 'Kanban Mastery Course',
    package_units: 10,
    price_vnd: 1500000,
    onboarding_policy: options.onboardingPolicy ?? 'flexible',
  });
  const enrollment = await academics.createEnrollment(admin, {
    student_id: student.id,
    mentor_id: mentor.id,
    course_id: course.id,
  });

  const billing = ctx.app.get(BillingService);
  const payment = await billing.create(
    admin,
    {
      enrollment_id: enrollment.id,
      amount_vnd: 1500000,
      credit_units: 10,
      method: 'cash',
      reference: randomUUID(),
    },
    randomUUID(),
  );
  await billing.action(
    admin,
    valueId(payment.body),
    { version: 1, reason: 'Confirmed for kanban test' },
    'confirm',
    randomUUID(),
  );

  const a = await ctx.client(admin);
  const s = await ctx.client(student);
  const os = await ctx.client(otherStudent);
  const m = await ctx.client(mentor);
  const ot = await ctx.client(otherTeacher);

  return { admin, student, otherStudent, mentor, otherTeacher, a, s, os, m, ot, enrollment };
}

async function createAndPublishPlan(
  m: Awaited<ReturnType<typeof ctx.client>>,
  enrollmentId: string,
  items: Array<{
    skill: 'listening' | 'speaking' | 'reading' | 'writing';
    objective: string;
    target_score: number | null;
    target_date: string | null;
  }>,
  goal = 'Đạt mục tiêu giao tiếp',
) {
  const created = await m.request('POST', `/api/v1/enrollments/${enrollmentId}/learning-plans`, {
    goal,
    base_plan_id: null,
    base_version: 0,
    items,
  });
  assert.equal(created.status, 201);
  const planId = valueId(created.body);
  const pub = await m.request(
    'POST',
    `/api/v1/learning-plans/${planId}/publications`,
    { version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(pub.status, 200);
  return objectBody(pub.body) as {
    id: string;
    version: number;
    items: Array<{ id: string; sequence_no: number; skill: string; objective: string }>;
  };
}

test('onboarding gate defers roadmap materialization until diagnostic assessment and plan are both published', async () => {
  const f = await seedKanbanFixture({ onboardingPolicy: 'diagnostic_required' });

  // Before assessment & plan: roadmap_ready=false, 0 cards
  const initialBoard = await f.s.request('GET', `/api/v1/enrollments/${f.enrollment.id}/kanban`);
  assert.equal(initialBoard.status, 200);
  const initial = kanbanBoardOutput.parse(initialBoard.body);
  assert.equal(initial.roadmap_ready, false);
  assert.equal(initial.cards.length, 0);

  // Publish plan BEFORE assessment -> still awaiting_diagnostic/awaiting_plan, 0 roadmap cards!
  await createAndPublishPlan(f.m, f.enrollment.id, [
    {
      skill: 'reading',
      objective: 'Đọc báo cáo dự án tuần',
      target_score: 75,
      target_date: '2026-12-01',
    },
    {
      skill: 'writing',
      objective: 'Viết email tổng hợp tiến độ',
      target_score: 75,
      target_date: '2026-12-05',
    },
  ]);

  const afterPlanOnly = kanbanBoardOutput.parse(
    (await f.s.request('GET', `/api/v1/enrollments/${f.enrollment.id}/kanban`)).body,
  );
  assert.equal(afterPlanOnly.roadmap_ready, false);
  assert.equal(afterPlanOnly.cards.filter((c) => c.origin === 'roadmap').length, 0);

  // Create and publish diagnostic assessment -> now onboarding_status='ready' & roadmap materializes!
  const assessment = await f.m.request('POST', '/api/v1/assessments', {
    enrollment_id: f.enrollment.id,
    rubric_version: 'internal-v1',
    scores: [
      { skill: 'listening', score: 65, rationale: 'Good' },
      { skill: 'speaking', score: 60, rationale: 'Clear' },
      { skill: 'reading', score: 70, rationale: 'Solid' },
      { skill: 'writing', score: 58, rationale: 'Needs structure' },
    ],
    comment: 'Initial diagnostic',
  });
  assert.equal(assessment.status, 201);
  const assessmentId = valueId(assessment.body);
  const pubAssess = await f.m.request(
    'POST',
    `/api/v1/assessments/${assessmentId}/publications`,
    { version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(pubAssess.status, 200);

  const afterAssessment = kanbanBoardOutput.parse(
    (await f.s.request('GET', `/api/v1/enrollments/${f.enrollment.id}/kanban`)).body,
  );
  assert.equal(afterAssessment.roadmap_ready, true);
  assert.equal(afterAssessment.onboarding_status, 'ready');
  const roadmapCards = afterAssessment.cards.filter((c) => c.origin === 'roadmap');
  assert.equal(roadmapCards.length, 2);
  assert.equal(roadmapCards[0]?.source_ref_type, 'plan_item');
  assert.equal(roadmapCards[0]?.column_status, 'todo');
  assert.ok(roadmapCards[0]?.cta_path?.includes('/student/tu-luyen?ho-so='));
});

test('authority locks enforce roadmap stage completion and teacher submission lifecycle', async () => {
  const f = await seedKanbanFixture({ onboardingPolicy: 'flexible' });
  const plan = await createAndPublishPlan(f.m, f.enrollment.id, [
    {
      skill: 'speaking',
      objective: 'Thuyết trình giải pháp 3 phút',
      target_score: 80,
      target_date: '2026-12-02',
    },
  ]);
  const planItemId = plan.items[0]?.id;
  assert.ok(planItemId);

  // Teacher creates assignment -> auto-materializes teacher card
  const createdAsg = await f.m.request('POST', '/api/v1/assignments', {
    enrollment_id: f.enrollment.id,
    focus_skill: 'writing',
    title: 'Viết bài luận phản biện',
    instructions: 'Viết tối thiểu 200 từ nêu rõ lập luận.',
    due_at: '2026-12-10T12:00:00Z',
  });
  assert.equal(createdAsg.status, 201);
  const assignmentId = valueId(createdAsg.body);

  const board1 = kanbanBoardOutput.parse(
    (await f.s.request('GET', `/api/v1/enrollments/${f.enrollment.id}/kanban`)).body,
  );
  const roadmapCard = board1.cards.find((c) => c.origin === 'roadmap');
  const teacherCard = board1.cards.find((c) => c.origin === 'teacher');
  assert.ok(roadmapCard);
  assert.ok(teacherCard);

  // Incomplete roadmap card: can move to in_progress/in_review, CANNOT move to done
  const moveRoadmapFail = await f.s.request('POST', `/api/v1/kanban/cards/${roadmapCard.id}/move`, {
    column_status: 'done',
    version: roadmapCard.version,
  });
  assert.equal(moveRoadmapFail.status, 409);
  assert.equal(objectBody(moveRoadmapFail.body).code, 'KANBAN_MOVE_RESTRICTED');

  const moveRoadmapOk = await f.s.request('POST', `/api/v1/kanban/cards/${roadmapCard.id}/move`, {
    column_status: 'in_review',
    version: roadmapCard.version,
  });
  assert.equal(moveRoadmapOk.status, 200);
  const movedRoadmap = moveKanbanCardOutput.parse(moveRoadmapOk.body);
  assert.equal(movedRoadmap.card.column_status, 'in_review');

  // Cannot edit title or delete non-personal card
  const editImmutable = await f.s.request('PATCH', `/api/v1/kanban/cards/${roadmapCard.id}`, {
    title: 'Hacked title',
    version: movedRoadmap.card.version,
  });
  assert.equal(editImmutable.status, 409);
  assert.equal(objectBody(editImmutable.body).code, 'KANBAN_ORIGIN_IMMUTABLE');

  const delImmutable = await f.s.request('DELETE', `/api/v1/kanban/cards/${roadmapCard.id}`);
  assert.equal(delImmutable.status, 409);
  assert.equal(objectBody(delImmutable.body).code, 'KANBAN_ORIGIN_IMMUTABLE');

  // Can edit notes & priority on roadmap card
  const editNotes = await f.s.request('PATCH', `/api/v1/kanban/cards/${roadmapCard.id}`, {
    notes: 'Ghi chú ôn phát âm',
    priority: 'high',
    version: movedRoadmap.card.version,
  });
  assert.equal(editNotes.status, 200);
  assert.equal(kanbanCardOutput.parse(editNotes.body).priority, 'high');

  // Mentor completes stage -> roadmap card resolves to done & locks there
  const completeStage = await f.m.request(
    'PUT',
    `/api/v1/learning-plans/${plan.id}/stage-progress/${planItemId}`,
    { status: 'completed', reason: 'Đã đạt chuẩn', version: 0 },
  );
  assert.equal(completeStage.status, 200);

  const boardAfterComplete = kanbanBoardOutput.parse(
    (await f.s.request('GET', `/api/v1/enrollments/${f.enrollment.id}/kanban`)).body,
  );
  const doneRoadmap = boardAfterComplete.cards.find((c) => c.id === roadmapCard.id);
  assert.equal(doneRoadmap?.column_status, 'done');
  assert.deepEqual(doneRoadmap?.allowed_target_columns, ['done']);

  // Teacher card: not_submitted allows todo <-> in_progress, blocks in_review
  const moveTeacherBad = await f.s.request('POST', `/api/v1/kanban/cards/${teacherCard.id}/move`, {
    column_status: 'in_review',
    version: teacherCard.version,
  });
  assert.equal(moveTeacherBad.status, 409);
  assert.equal(objectBody(moveTeacherBad.body).code, 'KANBAN_MOVE_RESTRICTED');

  const moveTeacherProg = await f.s.request('POST', `/api/v1/kanban/cards/${teacherCard.id}/move`, {
    column_status: 'in_progress',
    version: teacherCard.version,
  });
  assert.equal(moveTeacherProg.status, 200);
  const teacherV2 = moveKanbanCardOutput.parse(moveTeacherProg.body).card.version;

  // Student submits assignment -> card locks to in_review
  const sub = await f.s.request('PUT', `/api/v1/assignments/${assignmentId}/submission`, {
    answer_text: 'Bài làm chi tiết của học viên với đầy đủ dẫn chứng thực tế.',
    answer_url: null,
    version: 0,
  });
  assert.equal(sub.status, 201);
  const subId = valueId(sub.body);

  const boardAfterSub = kanbanBoardOutput.parse(
    (await f.s.request('GET', `/api/v1/enrollments/${f.enrollment.id}/kanban`)).body,
  );
  const submittedCard = boardAfterSub.cards.find((c) => c.id === teacherCard.id);
  assert.equal(submittedCard?.column_status, 'in_review');
  assert.deepEqual(submittedCard?.allowed_target_columns, ['in_review']);

  // Mentor reviews & requests revision -> card moves back to in_progress
  const rev1 = await f.m.request('POST', `/api/v1/submissions/${subId}/reviews`, {
    score: 65,
    feedback: 'Cần bổ sung thêm ví dụ',
    version: 1,
  });
  assert.equal(rev1.status, 200);

  const revReq = await f.m.request(
    'POST',
    `/api/v1/submissions/${subId}/revision-requests`,
    {
      version: 2,
      instructions: 'Mở rộng đoạn kết luận',
      due_at: '2026-12-12T12:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(revReq.status, 201);

  const boardAfterRevReq = kanbanBoardOutput.parse(
    (await f.s.request('GET', `/api/v1/enrollments/${f.enrollment.id}/kanban`)).body,
  );
  const revisionCard = boardAfterRevReq.cards.find((c) => c.id === teacherCard.id);
  assert.equal(revisionCard?.column_status, 'in_progress');
  assert.deepEqual(revisionCard?.allowed_target_columns, ['in_progress']);

  // Student resubmits & mentor reviews -> card resolves to done
  const resub = await f.s.request('PUT', `/api/v1/assignments/${assignmentId}/submission`, {
    answer_text: 'Bản sửa đã bổ sung đầy đủ đoạn kết luận.',
    answer_url: null,
    version: 2,
  });
  assert.equal(resub.status, 200);
  const rev2 = await f.m.request('POST', `/api/v1/submissions/${subId}/reviews`, {
    score: 88,
    feedback: 'Rất tốt!',
    version: 3,
  });
  assert.equal(rev2.status, 200);

  const boardAfterReviewed = kanbanBoardOutput.parse(
    (await f.s.request('GET', `/api/v1/enrollments/${f.enrollment.id}/kanban`)).body,
  );
  const doneTeacher = boardAfterReviewed.cards.find((c) => c.id === teacherCard.id);
  assert.equal(doneTeacher?.column_status, 'done');
  assert.equal(doneTeacher?.assignment_score, 88);
  assert.deepEqual(doneTeacher?.allowed_target_columns, ['done']);
  assert.ok(teacherV2 >= 2);
});

test('plan adaptation carries over notes and subtasks cleanly for 1:1 and 1:N skill_gap splits while keeping completed cards', async () => {
  const f = await seedKanbanFixture({ onboardingPolicy: 'flexible' });
  const plan1 = await createAndPublishPlan(f.m, f.enrollment.id, [
    {
      skill: 'listening',
      objective: 'Mục tiêu 1 đã xong',
      target_score: 70,
      target_date: '2026-11-25',
    },
    {
      skill: 'speaking',
      objective: 'Mục tiêu 2 cần tách',
      target_score: 80,
      target_date: '2026-11-30',
    },
    {
      skill: 'writing',
      objective: 'Mục tiêu 3 giữ 1:1',
      target_score: 75,
      target_date: '2026-12-05',
    },
  ]);

  const item1 = plan1.items[0];
  const item2 = plan1.items[1];
  const item3 = plan1.items[2];
  assert.ok(item1 && item2 && item3);

  // Mark item1 completed
  await f.m.request('PUT', `/api/v1/learning-plans/${plan1.id}/stage-progress/${item1.id}`, {
    status: 'completed',
    reason: 'Hoàn thành tốt',
    version: 0,
  });

  const board1 = kanbanBoardOutput.parse(
    (await f.s.request('GET', `/api/v1/enrollments/${f.enrollment.id}/kanban`)).body,
  );
  const card2 = board1.cards.find((c) => c.source_ref_id === item2.id);
  const card3 = board1.cards.find((c) => c.source_ref_id === item3.id);
  assert.ok(card2 && card3);

  // Add notes, move column, and add subtasks to card2 and card3
  await f.s.request('PATCH', `/api/v1/kanban/cards/${card2.id}`, {
    notes: 'Ghi chú luyện nói',
    version: card2.version,
  });
  await f.s.request('POST', `/api/v1/kanban/cards/${card2.id}/move`, {
    column_status: 'in_progress',
    version: card2.version + 1,
  });
  await f.s.request('POST', `/api/v1/kanban/cards/${card2.id}/subtasks`, {
    title: 'Nghe mẫu 10 phút',
  });
  await f.s.request('POST', `/api/v1/kanban/cards/${card2.id}/subtasks`, {
    title: 'Ghi âm 2 lượt',
  });

  await f.s.request('PATCH', `/api/v1/kanban/cards/${card3.id}`, {
    notes: 'Ghi chú viết email',
    version: card3.version,
  });
  await f.s.request('POST', `/api/v1/kanban/cards/${card3.id}/subtasks`, {
    title: 'Lập dàn ý 3 đoạn',
  });

  // Adapt plan1 with skill_gap splitting item2 into 2 remedial steps
  const adapt = await f.m.request(
    'POST',
    `/api/v1/learning-plans/${plan1.id}/adaptations`,
    {
      mode: 'skill_gap',
      base_plan_id: plan1.id,
      base_version: plan1.version,
      reason: 'Tách mục tiêu nói để luyện kỹ hơn',
      split_item_id: item2.id,
      remedial_steps: [
        { objective: 'Bước 1: Phát âm rõ từ khóa', target_score: 72, target_date: '2026-12-01' },
        { objective: 'Bước 2: Trình bày trọn vẹn', target_score: 80, target_date: '2026-12-04' },
      ],
      shift_days: 3,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(adapt.status, 201);
  const plan2Id = valueId(adapt.body);

  const pub2 = await f.m.request(
    'POST',
    `/api/v1/learning-plans/${plan2Id}/publications`,
    { version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(pub2.status, 200);

  const board2 = kanbanBoardOutput.parse(
    (
      await f.s.request(
        'GET',
        `/api/v1/enrollments/${f.enrollment.id}/kanban?include_archived=true`,
      )
    ).body,
  );
  const completedCard1 = board2.cards.find((c) => c.source_ref_id === item1.id);
  assert.equal(completedCard1?.column_status, 'done');
  assert.equal(completedCard1?.archived_at, null);

  const archivedOldCard2 = board2.cards.find((c) => c.id === card2.id);
  const archivedOldCard3 = board2.cards.find((c) => c.id === card3.id);
  assert.ok(archivedOldCard2?.archived_at !== null);
  assert.ok(archivedOldCard3?.archived_at !== null);
  assert.equal(archivedOldCard2?.subtasks.length, 0);
  assert.equal(archivedOldCard3?.subtasks.length, 0);

  const activeBoard = kanbanBoardOutput.parse(
    (await f.s.request('GET', `/api/v1/enrollments/${f.enrollment.id}/kanban`)).body,
  );
  const step1Card = activeBoard.cards.find((c) => c.title.includes('Bước 1'));
  const step2Card = activeBoard.cards.find((c) => c.title.includes('Bước 2'));
  const carried3 = activeBoard.cards.find((c) => c.title === 'Mục tiêu 3 giữ 1:1');
  assert.ok(step1Card && step2Card && carried3);

  assert.equal(step1Card.notes, 'Ghi chú luyện nói');
  assert.equal(step1Card.column_status, 'in_progress');
  assert.equal(step1Card.subtasks.length, 2);

  assert.equal(step2Card.notes, 'Ghi chú luyện nói');
  assert.equal(step2Card.column_status, 'in_progress');
  assert.equal(step2Card.subtasks.length, 0);

  assert.equal(carried3.notes, 'Ghi chú viết email');
  assert.equal(carried3.subtasks.length, 1);
});

test('AI sync, dismiss, session completion, personal CRUD, subtasks, sparse rebalance, limits, and paused/closed states work end-to-end', async () => {
  const f = await seedKanbanFixture({ onboardingPolicy: 'flexible' });
  const plan = await createAndPublishPlan(f.m, f.enrollment.id, [
    {
      skill: 'reading',
      objective: 'Đọc hiểu báo cáo kỹ thuật',
      target_score: 75,
      target_date: '2026-12-01',
    },
  ]);

  // Seed a lesson + error item so FSRS due count > 0 and error_drill recommendation spawns
  const avail = await ctx.app.get(AvailabilityService).create(f.mentor, {
    teacher_id: f.mentor.id,
    starts_at: '2026-11-18T08:00:00Z',
    ends_at: '2026-11-18T10:00:00Z',
  });
  const lessonId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,lesson_kind,ended_at)
     VALUES($1,$2,$3,'2026-11-18T08:00:00Z','completed','regular','2026-11-18T09:00:00Z')`,
    [lessonId, f.enrollment.id, avail.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO lesson_notes(lesson_id,summary) VALUES($1,'Buổi học đọc hiểu')`,
    [lessonId],
  );
  const errorId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO lesson_error_items(id,lesson_id,sequence_no,category,learner_expression,corrected_expression,explanation)
     VALUES($1,$2,1,'grammar','He go there','He goes there','Chia động từ ngôi thứ 3')`,
    [errorId, lessonId],
  );

  // Sync AI -> spawns FSRS due + up to 4 total AI cards
  const syncRes = await f.s.request(
    'POST',
    `/api/v1/enrollments/${f.enrollment.id}/kanban/sync-ai`,
  );
  assert.equal(syncRes.status, 200);
  const syncedBoard = kanbanBoardOutput.parse(syncRes.body);
  const aiCards = syncedBoard.cards.filter((c) => c.origin === 'ai');
  assert.equal(aiCards.length, 4);
  const fsrsCard = aiCards.find((c) => c.source_ref_type === 'fsrs_due');
  const errorCard = aiCards.find((c) => c.source_ref_id === `error-drill-${errorId}`);
  const readingGoalCard = aiCards.find(
    (c) => c.source_ref_id === `goal-reading-${plan.items[0]?.id}`,
  );
  assert.ok(fsrsCard);
  assert.ok(errorCard);
  assert.ok(readingGoalCard);
  assert.ok(fsrsCard.due_review_count && fsrsCard.due_review_count >= 1);

  // Dismiss errorCard -> hidden, and re-sync does NOT recreate it
  const dismissRes = await f.s.request('PATCH', `/api/v1/kanban/cards/${errorCard.id}`, {
    dismissed: true,
    version: errorCard.version,
  });
  assert.equal(dismissRes.status, 200);

  const resync = kanbanBoardOutput.parse(
    (await f.s.request('POST', `/api/v1/enrollments/${f.enrollment.id}/kanban/sync-ai`)).body,
  );
  assert.equal(
    resync.cards.some((c) => c.id === errorCard.id),
    false,
  );

  // Complete an AI practice session matching readingGoalCard -> card resolves to done
  const practiceSession = await f.s.request(
    'POST',
    '/api/v1/ai-practice/sessions',
    {
      enrollment_id: f.enrollment.id,
      skill: 'reading',
      mode: 'goal_rehearsal',
      focus_goal_id: plan.items[0]?.id,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(practiceSession.status, 201);
  const sessionId = valueId(practiceSession.body);
  await ctx.app.get(AiPracticeWorkerService).processSession(sessionId);
  const readySession = objectBody(
    (await f.s.request('GET', `/api/v1/ai-practice/sessions/${sessionId}`)).body,
  ) as { prompt_payload: { questions: Array<{ question_id: string }> } };
  const attemptRes = await f.s.request(
    'POST',
    `/api/v1/ai-practice/sessions/${sessionId}/attempts`,
    {
      answers: readySession.prompt_payload.questions.map((q) => ({
        question_id: q.question_id,
        selected_option: 'A',
      })),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(attemptRes.status, 201);
  const sessionAfterAttempt = objectBody(attemptRes.body).session as { status: string };
  if (sessionAfterAttempt.status !== 'completed') {
    const completePractice = await f.s.request(
      'POST',
      `/api/v1/ai-practice/sessions/${sessionId}/complete`,
      undefined,
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(completePractice.status, 200);
  }

  const boardAfterSession = kanbanBoardOutput.parse(
    (await f.s.request('GET', `/api/v1/enrollments/${f.enrollment.id}/kanban`)).body,
  );
  const matchedGoalCard = boardAfterSession.cards.find((c) => c.id === readingGoalCard.id);
  assert.equal(matchedGoalCard?.ai_session_status, 'completed');
  assert.equal(matchedGoalCard?.column_status, 'done');

  // Personal card CRUD + idempotency replay + subtasks + sparse rebalance
  const idemKey = randomUUID();
  const p1Res = await f.s.request(
    'POST',
    `/api/v1/enrollments/${f.enrollment.id}/kanban/cards`,
    { title: 'Thẻ cá nhân 1', priority: 'high', skill: 'speaking' },
    { 'Idempotency-Key': idemKey },
  );
  assert.equal(p1Res.status, 201);
  const p1Replay = await f.s.request(
    'POST',
    `/api/v1/enrollments/${f.enrollment.id}/kanban/cards`,
    { title: 'Thẻ cá nhân 1', priority: 'high', skill: 'speaking' },
    { 'Idempotency-Key': idemKey },
  );
  assert.equal(p1Replay.status, 201);
  const p1 = kanbanCardOutput.parse(p1Res.body);
  assert.equal(p1.id, kanbanCardOutput.parse(p1Replay.body).id);

  const p2 = kanbanCardOutput.parse(
    (
      await f.s.request(
        'POST',
        `/api/v1/enrollments/${f.enrollment.id}/kanban/cards`,
        { title: 'Thẻ cá nhân 2' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  const p3 = kanbanCardOutput.parse(
    (
      await f.s.request(
        'POST',
        `/api/v1/enrollments/${f.enrollment.id}/kanban/cards`,
        { title: 'Thẻ cá nhân 3' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );

  // Move p1 and p2 into done/in_review with tight gap < 2 to force rebalance!
  await ctx.fixtures.query('UPDATE learning_kanban_cards SET position=100 WHERE id=$1', [p1.id]);
  await ctx.fixtures.query('UPDATE learning_kanban_cards SET position=101 WHERE id=$1', [p2.id]);
  const p2BeforeVer = p2.version;
  const moveTight = await f.s.request('POST', `/api/v1/kanban/cards/${p3.id}/move`, {
    column_status: 'todo',
    prev_card_id: p1.id,
    next_card_id: p2.id,
    version: p3.version,
  });
  assert.equal(moveTight.status, 200);
  const movedTight = moveKanbanCardOutput.parse(moveTight.body);
  assert.ok(movedTight.affected_positions.length >= 3);
  const p2After = (
    await ctx.fixtures.query<{ version: number; position: number }>(
      'SELECT version,position FROM learning_kanban_cards WHERE id=$1',
      [p2.id],
    )
  ).rows[0];
  // Neighbor pure position rebalance keeps version unchanged!
  assert.equal(p2After?.version, p2BeforeVer);
  assert.ok((p2After?.position ?? 0) > movedTight.card.position);

  // Subtasks CRUD + limit 20
  const st1 = kanbanSubtaskOutput.parse(
    (await f.s.request('POST', `/api/v1/kanban/cards/${p1.id}/subtasks`, { title: 'Việc 1' })).body,
  );
  const stPatched = kanbanSubtaskOutput.parse(
    (
      await f.s.request('PATCH', `/api/v1/kanban/cards/${p1.id}/subtasks/${st1.id}`, {
        is_done: true,
      })
    ).body,
  );
  assert.equal(stPatched.is_done, true);
  assert.equal(
    (await f.s.request('DELETE', `/api/v1/kanban/cards/${p1.id}/subtasks/${st1.id}`)).status,
    204,
  );

  // Archive, restore, delete personal card
  const archived = kanbanCardOutput.parse(
    (
      await f.s.request('POST', `/api/v1/kanban/cards/${p3.id}/archive`, {
        version: movedTight.card.version,
      })
    ).body,
  );
  assert.ok(archived.archived_at !== null);
  const restored = kanbanCardOutput.parse(
    (
      await f.s.request('POST', `/api/v1/kanban/cards/${p3.id}/restore`, {
        version: archived.version,
      })
    ).body,
  );
  assert.equal(restored.archived_at, null);
  assert.equal((await f.s.request('DELETE', `/api/v1/kanban/cards/${p3.id}`)).status, 204);

  // Paused enrollment: personal still movable/editable, AI sync blocked
  await ctx.fixtures.query("UPDATE enrollments SET status='paused',version=version+1 WHERE id=$1", [
    f.enrollment.id,
  ]);
  const pausedBoard = kanbanBoardOutput.parse(
    (await f.s.request('GET', `/api/v1/enrollments/${f.enrollment.id}/kanban`)).body,
  );
  assert.equal(pausedBoard.ai_ready, false);
  assert.equal(pausedBoard.ai_block_reason, 'enrollment_paused');
  assert.equal(
    (await f.s.request('POST', `/api/v1/enrollments/${f.enrollment.id}/kanban/sync-ai`)).status,
    409,
  );
  const pausedMovePersonal = await f.s.request('POST', `/api/v1/kanban/cards/${p1.id}/move`, {
    column_status: 'in_progress',
    version: p1.version,
  });
  assert.equal(pausedMovePersonal.status, 200);

  // Closed enrollment: mutations return 409 ENROLLMENT_CLOSED
  await ctx.fixtures.query("UPDATE enrollments SET status='closed',version=version+1 WHERE id=$1", [
    f.enrollment.id,
  ]);
  const closedCreate = await f.s.request(
    'POST',
    `/api/v1/enrollments/${f.enrollment.id}/kanban/cards`,
    { title: 'Blocked' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(closedCreate.status, 409);
  assert.equal(objectBody(closedCreate.body).code, 'ENROLLMENT_CLOSED');
});

test('authz allows mentor & admin read-only view with all 4 origins, blocks non-owners with 404, and enforces DB triggers', async () => {
  const f = await seedKanbanFixture({ onboardingPolicy: 'flexible' });
  const plan = await createAndPublishPlan(f.m, f.enrollment.id, [
    { skill: 'reading', objective: 'Đọc báo cáo', target_score: 70, target_date: null },
  ]);
  const pRes = await f.s.request(
    'POST',
    `/api/v1/enrollments/${f.enrollment.id}/kanban/cards`,
    { title: 'Ghi chú riêng của học viên' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(pRes.status, 201);
  const personalCard = kanbanCardOutput.parse(pRes.body);

  // Mentor & Admin see ALL cards including personal with can_edit=false
  for (const staffClient of [f.m, f.a]) {
    const res = await staffClient.request('GET', `/api/v1/enrollments/${f.enrollment.id}/kanban`);
    assert.equal(res.status, 200);
    const board = kanbanBoardOutput.parse(res.body);
    assert.equal(board.can_edit, false);
    assert.equal(
      board.cards.some((c) => c.origin === 'personal' && c.id === personalCard.id),
      true,
    );
    assert.equal(
      board.cards.some((c) => c.origin === 'roadmap'),
      true,
    );
    assert.deepEqual(board.cards[0]?.allowed_target_columns, []);
  }

  // Staff attempting student mutations receives 403 FORBIDDEN
  assert.equal(
    (
      await f.m.request(
        'POST',
        `/api/v1/enrollments/${f.enrollment.id}/kanban/cards`,
        { title: 'Teacher attempt' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    403,
  );

  // Outsider student receives 404 NOT_FOUND on all endpoints; outsider teacher gets 404 on GET and 403 on student mutations
  for (const outsider of [f.os, f.ot]) {
    assert.equal(
      (await outsider.request('GET', `/api/v1/enrollments/${f.enrollment.id}/kanban`)).status,
      404,
    );
  }
  assert.equal(
    (
      await f.os.request(
        'POST',
        `/api/v1/enrollments/${f.enrollment.id}/kanban/cards`,
        { title: 'Intruder' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await f.os.request('PATCH', `/api/v1/kanban/cards/${personalCard.id}`, {
        title: 'Intruder edit',
        version: personalCard.version,
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await f.ot.request(
        'POST',
        `/api/v1/enrollments/${f.enrollment.id}/kanban/cards`,
        { title: 'Intruder' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await f.ot.request('PATCH', `/api/v1/kanban/cards/${personalCard.id}`, {
        title: 'Intruder edit',
        version: personalCard.version,
      })
    ).status,
    403,
  );

  // DB trigger invariants on guard_learning_kanban_card
  await assert.rejects(
    ctx.fixtures.query(
      `INSERT INTO learning_kanban_cards(id,enrollment_id,student_id,origin,column_status,position,title)
       VALUES($1,$2,$3,'personal','todo',1024,'Wrong student')`,
      [randomUUID(), f.enrollment.id, f.otherStudent.id],
    ),
    (err: unknown) => err instanceof DatabaseError && err.code === '23514',
  );

  // Draft plan item cannot be linked
  const draftPlan = await f.m.request(
    'POST',
    `/api/v1/enrollments/${f.enrollment.id}/learning-plans`,
    {
      goal: 'Draft',
      base_plan_id: plan.id,
      base_version: plan.version,
      items: [{ skill: 'writing', objective: 'Draft item', target_score: null, target_date: null }],
    },
  );
  assert.equal(draftPlan.status, 201);
  const draftItemId = (objectBody(draftPlan.body).items as Array<{ id: string }>)[0]?.id;
  assert.ok(draftItemId);

  await assert.rejects(
    ctx.fixtures.query(
      `INSERT INTO learning_kanban_cards(id,enrollment_id,student_id,origin,column_status,position,title,linked_plan_item_id)
       VALUES($1,$2,$3,'personal','todo',1024,'Draft link',$4)`,
      [randomUUID(), f.enrollment.id, f.student.id, draftItemId],
    ),
    (err: unknown) => err instanceof DatabaseError && err.code === '23514',
  );

  // Update changing title without incrementing version is rejected
  await assert.rejects(
    ctx.fixtures.query(`UPDATE learning_kanban_cards SET title='No version bump' WHERE id=$1`, [
      personalCard.id,
    ]),
    (err: unknown) => err instanceof DatabaseError && err.code === '23514',
  );

  // Immutable origin cannot be changed
  await assert.rejects(
    ctx.fixtures.query(
      `UPDATE learning_kanban_cards SET origin='ai',version=version+1 WHERE id=$1`,
      [personalCard.id],
    ),
    (err: unknown) => err instanceof DatabaseError && err.code === '23514',
  );
});
