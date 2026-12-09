import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { PceAsyncTriggerService } from '../../apps/api/src/modules/pce/application/pce-async-trigger.service';
import { objectBody, testApp, valueId, valueVersion } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp(process.env, {
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'fixture',
  });
});

after(async () => {
  if (ctx) await ctx.close();
});

test('Wave 1 Integration E2E: HTTP POST /lessons/:id/completions, /submissions/:id/reviews, and /lessons/:id/feedback fire all 3 closed-loop progress hooks', async () => {
  ctx.clock.instant = new Date('2026-12-09T06:00:00.000Z');

  const admin = await ctx.actor('admin');
  const mentor = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  await ctx.fixtures.query(
    `UPDATE teacher_profiles
     SET is_listed_publicly = TRUE, profile_review_status = 'approved'
     WHERE user_id = $1`,
    [mentor.id],
  );

  const a = await ctx.client(admin);
  const m = await ctx.client(mentor);
  const s = await ctx.client(student);

  const suffix = randomUUID().slice(0, 8);
  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: `W1LOOP-${suffix}`,
    title: 'Wave 1 Closed-Loop Integration Course',
    package_units: 6,
    price_vnd: 1_800_000,
    cefr_from: 'A2',
    cefr_to: 'B2',
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201, JSON.stringify(courseRes.body));
  const courseId = valueId(courseRes.body);

  const enrRes = await a.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: student.id, mentor_id: mentor.id, course_id: courseId },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrRes.status, 201, JSON.stringify(enrRes.body));
  const enrollmentId = valueId(enrRes.body);

  const payRes = await a.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 1_800_000,
      credit_units: 6,
      method: 'cash',
      reference: `W1LOOP-PAY-${suffix}`,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  const confirmRes = await a.request(
    'POST',
    `/api/v1/payment-records/${valueId(payRes.body)}/confirmations`,
    { version: 1, reason: 'Wave 1 integration' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confirmRes.status, 200);
  await ctx.app.get(PceAsyncTriggerService).drain();

  // Seed published learning plan with goal item + active PCE framework/module/curriculum lesson
  const planId = randomUUID();
  const goalItemId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO learning_plans(id, enrollment_id, author_id, revision, goal, status, published_at)
     VALUES ($1, $2, $3, 1, 'Closed-loop B2 writing & speaking', 'published', '2026-12-01T00:00:00Z')`,
    [planId, enrollmentId, mentor.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO learning_plan_items(id, plan_id, sequence_no, skill, objective, target_score)
     VALUES ($1, $2, 1, 'writing', 'Write clear client updates', 85)`,
    [goalItemId, planId],
  );

  const fwId = randomUUID();
  const modId = randomUUID();
  const curLessonId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO curriculum_frameworks (
       id, student_id, enrollment_id, assessment_mode, status, entry_cefr, target_cefr,
       learner_profile_json, roadmap_json, validation_report_json, provenance
     ) VALUES (
       $1, $2, $3, 'quick', 'active', 'A2', 'B1',
       '{"skill_scores":{"writing":60,"speaking":62},"weak_topics":["articles"]}'::jsonb,
       '{"modules":[{"module_index":1,"title":"Module 1"}]}'::jsonb,
       '{"passed":true}'::jsonb,
       'deterministic_fallback'
     )`,
    [fwId, student.id, enrollmentId],
  );
  await ctx.fixtures.query(
    `INSERT INTO curriculum_modules (id, framework_id, module_index, title, target_cefr, status)
     VALUES ($1, $2, 1, 'Module 1 Integration', 'B1', 'approved')`,
    [modId, fwId],
  );
  await ctx.fixtures.query(
    `INSERT INTO curriculum_lessons (id, module_id, lesson_index, title, status)
     VALUES ($1, $2, 1, 'Lesson 1 Integration', 'approved')`,
    [curLessonId, modId],
  );

  // Create availability and book a 1-on-1 lesson via HTTP
  const availRes = await m.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: mentor.id,
    starts_at: '2026-12-09T08:00:00.000Z',
    ends_at: '2026-12-09T10:00:00.000Z',
  });
  assert.equal(availRes.status, 201, JSON.stringify(availRes.body));
  const availId = valueId(availRes.body);

  const bookRes = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: availId,
      starts_at: '2026-12-09T08:00:00.000Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(bookRes.status, 201, JSON.stringify(bookRes.body));
  const lessonId = valueId(bookRes.body);
  await ctx.app.get(PceAsyncTriggerService).drain();

  // Link lesson to goal item and curriculum lesson
  await ctx.fixtures.query(`INSERT INTO lesson_learning_goals(lesson_id, item_id) VALUES($1, $2)`, [
    lessonId,
    goalItemId,
  ]);
  await ctx.fixtures.query(`UPDATE curriculum_lessons SET booked_lesson_id = $2 WHERE id = $1`, [
    curLessonId,
    lessonId,
  ]);

  // HOOK 1: POST /api/v1/lessons/:id/completions -> curriculum_lessons.status = 'delivered' + learning_goal_evidence + async Stage 4
  ctx.clock.instant = new Date('2026-12-09T09:15:00.000Z');
  const compRes = await m.request(
    'POST',
    `/api/v1/lessons/${lessonId}/completions`,
    {
      attendance: 'attended',
      summary: 'Delivered business update drill and reviewed modal verbs.',
      version: 1,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(compRes.status, 200, JSON.stringify(compRes.body));
  await ctx.app.get(PceAsyncTriggerService).drain();

  const curLessonAfter = (
    await ctx.fixtures.query<{ status: string; delivered_at: Date | null }>(
      'SELECT status, delivered_at FROM curriculum_lessons WHERE id = $1',
      [curLessonId],
    )
  ).rows[0];
  assert.equal(curLessonAfter?.status, 'delivered');
  assert.ok(curLessonAfter?.delivered_at !== null);

  // Teacher can still explicitly record nuanced pedagogical goal evidence without 409 lockout
  const manualLessonEvidence = await m.request(
    'POST',
    `/api/v1/learning-plan-items/${goalItemId}/evidence`,
    {
      source_kind: 'lesson',
      source_id: lessonId,
      source_version: 1,
      attainment: 'with_support',
      comment: 'Teacher confirmed modal verbs with light scaffolding.',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(manualLessonEvidence.status, 201, JSON.stringify(manualLessonEvidence.body));

  const stage4JobRow = (
    await ctx.fixtures.query<{ status: string }>(
      `SELECT status FROM pce_generation_jobs WHERE lesson_id = $1 AND stage = 'stage_4_remedial'`,
      [lessonId],
    )
  ).rows[0];
  assert.equal(stage4JobRow?.status, 'ready');

  // HOOK 2: POST /api/v1/submissions/:id/reviews -> homework_progress_signals + goal_evidence + PCE EMA + FSRS cards
  const assignRes = await m.request('POST', '/api/v1/assignments', {
    enrollment_id: enrollmentId,
    lesson_id: lessonId,
    focus_skill: 'writing',
    title: 'Client status summary',
    instructions: 'Write a concise 150-word client update email.',
    due_at: '2026-12-15T10:00:00.000Z',
  });
  assert.equal(assignRes.status, 201, JSON.stringify(assignRes.body));
  const assignmentId = valueId(assignRes.body);
  await ctx.fixtures.query(
    `INSERT INTO assignment_learning_goals(assignment_id, item_id) VALUES($1, $2)`,
    [assignmentId, goalItemId],
  );

  const subRes = await s.request('PUT', `/api/v1/assignments/${assignmentId}/submission`, {
    answer_text: 'Dear team, here is our weekly update covering project milestones and risks.',
    version: 0,
  });
  assert.equal(subRes.status, 201, JSON.stringify(subRes.body));
  const submissionId = valueId(subRes.body);

  const reviewRes = await m.request('POST', `/api/v1/submissions/${submissionId}/reviews`, {
    score: 88,
    feedback: 'Clear executive tone; tighten transition phrases and article accuracy.',
    version: valueVersion(subRes.body),
    error_tags: ['definite article omission', 'transition phrase clarity'],
  });
  assert.equal(reviewRes.status, 200, JSON.stringify(reviewRes.body));

  const hwSignalRow = (
    await ctx.fixtures.query<{ skill: string; score_pct: number }>(
      'SELECT skill, score_pct::float8 AS score_pct FROM homework_progress_signals WHERE submission_id = $1',
      [submissionId],
    )
  ).rows[0];
  assert.equal(hwSignalRow?.skill, 'writing');
  assert.equal(hwSignalRow?.score_pct, 88);

  // Teacher can still explicitly record submission goal evidence without 409 lockout
  const manualHwEvidence = await m.request(
    'POST',
    `/api/v1/learning-plan-items/${goalItemId}/evidence`,
    {
      source_kind: 'submission',
      source_id: submissionId,
      source_version: valueVersion(reviewRes.body),
      attainment: 'independent',
      comment: 'Strong executive tone across full update.',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(manualHwEvidence.status, 201, JSON.stringify(manualHwEvidence.body));

  const hwFsrsCount = (
    await ctx.fixtures.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM ai_practice_review_cards WHERE enrollment_id = $1 AND source_type = 'homework_error'`,
      [enrollmentId],
    )
  ).rows[0]?.n;
  assert.equal(hwFsrsCount, 2);

  const fwProfileAfter = (
    await ctx.fixtures.query<{ learner_profile_json: { skill_scores?: { writing?: number } } }>(
      'SELECT learner_profile_json FROM curriculum_frameworks WHERE id = $1',
      [fwId],
    )
  ).rows[0]?.learner_profile_json;
  // EMA(alpha=0.25): 0.75*60 + 0.25*88 = 67
  assert.equal(fwProfileAfter?.skill_scores?.writing, 67);

  // Knowledge Graph endpoint reflects the reviewed homework cleanly
  const kgRes = await m.request('GET', `/api/v1/enrollments/${enrollmentId}/knowledge-graph`);
  assert.equal(kgRes.status, 200, JSON.stringify(kgRes.body));

  // HOOK 3: POST /api/v1/lessons/:id/feedback -> applyContentFitCalibration + teacher rating sync
  const fbRes = await s.request('POST', `/api/v1/lessons/${lessonId}/feedback`, {
    satisfaction: 5,
    content_fit: 2,
    comment: 'Thầy giảng rất nhiệt tình nhưng nội dung hôm nay hơi khó một chút.',
    is_public: true,
  });
  assert.equal(fbRes.status, 201, JSON.stringify(fbRes.body));

  const calRow = (
    await ctx.fixtures.query<{
      difficulty_calibration_json: Record<string, unknown>;
    }>('SELECT difficulty_calibration_json FROM curriculum_frameworks WHERE id = $1', [fwId])
  ).rows[0]?.difficulty_calibration_json;
  assert.equal(calRow?.['cefr_adjustment'], -1);
  assert.equal(calRow?.['scaffolding_bias'], 'high');
  assert.equal(calRow?.['pace_signal'], 'ease_off');

  const teacherRating = (
    await ctx.fixtures.query<{ avg_rating: number | null; review_count: number }>(
      'SELECT avg_rating::float8 AS avg_rating, review_count FROM teacher_profiles WHERE user_id = $1',
      [mentor.id],
    )
  ).rows[0];
  assert.equal(teacherRating?.avg_rating, 5);
  assert.equal(teacherRating?.review_count, 1);

  const pubReviews = await fetch(`${ctx.base}/api/v1/public/teachers/${mentor.id}/reviews`);
  assert.equal(pubReviews.status, 200);
  const pubReviewsBody = objectBody(await pubReviews.json());
  assert.equal(pubReviewsBody.review_count, 1);
});
