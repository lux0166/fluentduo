import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { testApp } from '../helpers/test-app';

type TestCtx = Awaited<ReturnType<typeof testApp>>;

const vocabCardSchema = z
  .object({
    id: z.uuid(),
    enrollment_id: z.uuid(),
    student_id: z.uuid(),
    source_type: z.literal('teacher_pushed'),
    source_lesson_id: z.uuid(),
    created_by: z.uuid(),
    skill: z.enum(['listening', 'speaking', 'reading', 'writing']),
    category: z.enum([
      'pronunciation',
      'grammar',
      'vocabulary',
      'fluency',
      'comprehension',
      'coherence',
    ]),
    prompt_front: z.string(),
    answer_back: z.string(),
    example_sentence: z.string().nullable(),
    learning_plan_item_id: z.uuid().nullable(),
    leitner_box: z.number().int(),
    due_at: z.string(),
    status: z.enum(['active', 'mastered', 'archived']),
    version: z.number().int(),
    created_at: z.string(),
  })
  .strict();

const pushBatchSchema = z
  .object({
    created_count: z.number().int().nonnegative(),
    skipped_duplicate_count: z.number().int().nonnegative(),
    items: z.array(vocabCardSchema),
  })
  .strict();

const listLessonVocabSchema = z
  .object({
    items: z.array(vocabCardSchema),
  })
  .strict();

const problemSchema = z.object({
  status: z.number().int(),
  code: z.string(),
});

let ctx: TestCtx;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

async function seedCourseAndEnrollment(options: {
  mentorId: string;
  studentId: string;
  status?: 'active' | 'paused' | 'closed';
}) {
  const courseId = randomUUID();
  const enrollmentId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id, code, title, package_units, price_vnd, onboarding_policy)
     VALUES ($1, $2, 'Vocab Push API Track', 12, 4000000, 'flexible')`,
    [courseId, `VPA-${courseId.slice(0, 8)}`],
  );
  await ctx.fixtures.query(
    `INSERT INTO enrollments(
       id, student_id, mentor_id, course_id, course_title_snapshot,
       package_units_snapshot, agreed_price_vnd, onboarding_policy_snapshot, status
     ) VALUES ($1, $2, $3, $4, 'Vocab Push API Track', 12, 4000000, 'flexible', $5)`,
    [enrollmentId, options.studentId, options.mentorId, courseId, options.status ?? 'active'],
  );
  return { courseId, enrollmentId };
}

async function seedLesson(options: {
  enrollmentId: string;
  teacherId: string;
  status?: 'scheduled' | 'completed' | 'cancelled' | 'no_show';
  offsetHours: number;
}) {
  const availabilityId = randomUUID();
  const lessonId = randomUUID();
  const startMs = Date.UTC(2032, 0, 1) + options.offsetHours * 3600_000;
  const startsAt = new Date(startMs).toISOString();
  const endsAt = new Date(startMs + 3600_000).toISOString();
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id, teacher_id, starts_at, ends_at)
     VALUES ($1, $2, $3, $4)`,
    [availabilityId, options.teacherId, startsAt, endsAt],
  );
  await ctx.fixtures.query(
    `INSERT INTO lessons(
       id, enrollment_id, availability_id, starts_at, status, lesson_kind,
       cancellation_policy, cancellation_reason, cancelled_at, ended_at
     ) VALUES ($1, $2, $3, $4, $5, 'regular', $6, $7, $8, $9)`,
    [
      lessonId,
      options.enrollmentId,
      availabilityId,
      startsAt,
      options.status ?? 'completed',
      options.status === 'cancelled' ? 'refundable' : null,
      options.status === 'cancelled' ? 'test cancelled' : null,
      options.status === 'cancelled' ? startsAt : null,
      options.status === 'completed' ? endsAt : null,
    ],
  );
  return { availabilityId, lessonId };
}

async function seedLearningGoal(options: {
  enrollmentId: string;
  authorId: string;
  status: 'published' | 'draft';
  revision: number;
}) {
  const planId = randomUUID();
  const itemId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO learning_plans(id, enrollment_id, author_id, revision, goal, status, published_at)
     VALUES ($1, $2, $3, $4, 'Plan goal', $5, $6)`,
    [
      planId,
      options.enrollmentId,
      options.authorId,
      options.revision,
      options.status,
      options.status === 'published' ? new Date().toISOString() : null,
    ],
  );
  await ctx.fixtures.query(
    `INSERT INTO learning_plan_items(id, plan_id, sequence_no, skill, objective)
     VALUES ($1, $2, 1, 'speaking', 'Use natural phrasal verbs')`,
    [itemId, planId],
  );
  return { planId, itemId };
}

test('mentor and substitute teacher can push vocab cards without AI consent, syncing into student Active Recall deck and Daily Study Plan', async () => {
  const mentor = await ctx.actor('teacher');
  const substitute = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const admin = await ctx.actor('admin');

  const mentorClient = await ctx.client(mentor);
  const subClient = await ctx.client(substitute);
  const studentClient = await ctx.client(student);
  const adminClient = await ctx.client(admin);

  const { enrollmentId } = await seedCourseAndEnrollment({
    mentorId: mentor.id,
    studentId: student.id,
  });

  // Explicitly ensure no ai_consents row exists (AI consent is NOT required)
  const consentRows = await ctx.fixtures.query(
    `SELECT 1 FROM ai_consents WHERE enrollment_id = $1`,
    [enrollmentId],
  );
  assert.equal(consentRows.rowCount, 0);

  const goal = await seedLearningGoal({
    enrollmentId,
    authorId: mentor.id,
    status: 'published',
    revision: 1,
  });
  const mentorLesson = await seedLesson({
    enrollmentId,
    teacherId: mentor.id,
    status: 'completed',
    offsetHours: 1,
  });
  const subLesson = await seedLesson({
    enrollmentId,
    teacherId: substitute.id,
    status: 'scheduled',
    offsetHours: 3,
  });

  // Baseline study summary due_count, roadmap.goals, and 252-day activity_heatmap before push
  const summaryBefore = await studentClient.request(
    'GET',
    `/api/v1/ai-practice/study-summary?enrollment_id=${enrollmentId}`,
  );
  assert.equal(summaryBefore.status, 200);
  const parsedSummaryBefore = z
    .object({
      as_of_date: z.string(),
      vocab_deck: z.object({ due_count: z.number().int() }),
      roadmap: z.object({
        goals: z.array(z.object({ id: z.string().uuid() })).min(1),
      }),
      activity_heatmap: z.array(
        z.object({ date: z.string(), activity_count: z.number().int().nonnegative() }),
      ),
    })
    .parse(summaryBefore.body);
  assert.equal(parsedSummaryBefore.vocab_deck.due_count, 0);
  assert.ok(parsedSummaryBefore.roadmap.goals.some((item) => item.id === goal.itemId));
  assert.equal(parsedSummaryBefore.activity_heatmap.length, 252);
  // Future-dated lesson fixture (2032) must not count toward historical heatmap days
  assert.equal(
    parsedSummaryBefore.activity_heatmap.reduce((sum, day) => sum + day.activity_count, 0),
    0,
  );

  // 1. Mentor pushes 3 vocab cards (with PII scrubbing check)
  const pushKey1 = randomUUID();
  const mentorPushRes = await mentorClient.request(
    'POST',
    `/api/v1/lessons/${mentorLesson.lessonId}/vocab-cards`,
    {
      cards: [
        {
          prompt_front: '  Take   off ',
          answer_back: 'cất cánh / cởi ra',
          example_sentence: 'The plane will take off at 8am.',
          skill: 'speaking',
          category: 'vocabulary',
          learning_plan_item_id: goal.itemId,
        },
        {
          prompt_front: 'articulate',
          answer_back: 'diễn đạt rõ ràng (liên hệ teacher@example.com)',
          example_sentence: null,
          skill: 'speaking',
          category: 'vocabulary',
        },
        {
          prompt_front: 'turn down',
          answer_back: 'từ chối',
          skill: 'listening',
          category: 'vocabulary',
        },
      ],
    },
    { 'Idempotency-Key': pushKey1 },
  );
  assert.equal(mentorPushRes.status, 201);
  const mentorPush = pushBatchSchema.parse(mentorPushRes.body);
  assert.equal(mentorPush.created_count, 3);
  assert.equal(mentorPush.skipped_duplicate_count, 0);
  assert.equal(mentorPush.items.length, 3);
  const firstMentorCard = mentorPush.items[0];
  const secondMentorCard = mentorPush.items[1];
  assert.ok(firstMentorCard);
  assert.ok(secondMentorCard);
  assert.equal(firstMentorCard.source_type, 'teacher_pushed');
  assert.equal(firstMentorCard.source_lesson_id, mentorLesson.lessonId);
  assert.equal(firstMentorCard.created_by, mentor.id);
  assert.equal(firstMentorCard.leitner_box, 1);
  assert.equal(firstMentorCard.status, 'active');
  assert.equal(firstMentorCard.learning_plan_item_id, goal.itemId);
  assert.ok(secondMentorCard.answer_back.includes('[REDACTED_EMAIL]'));

  // 2. Idempotency-Key replay returns cached response and delivers ONLY 1 notification
  const replayRes = await mentorClient.request(
    'POST',
    `/api/v1/lessons/${mentorLesson.lessonId}/vocab-cards`,
    {
      cards: [
        {
          prompt_front: '  Take   off ',
          answer_back: 'cất cánh / cởi ra',
          example_sentence: 'The plane will take off at 8am.',
          skill: 'speaking',
          category: 'vocabulary',
          learning_plan_item_id: goal.itemId,
        },
        {
          prompt_front: 'articulate',
          answer_back: 'diễn đạt rõ ràng (liên hệ teacher@example.com)',
          example_sentence: null,
          skill: 'speaking',
          category: 'vocabulary',
        },
        {
          prompt_front: 'turn down',
          answer_back: 'từ chối',
          skill: 'listening',
          category: 'vocabulary',
        },
      ],
    },
    { 'Idempotency-Key': pushKey1 },
  );
  assert.equal(replayRes.status, 201);
  assert.deepEqual(replayRes.body, mentorPushRes.body);

  const notifCount1 = await ctx.fixtures.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND lesson_id = $2`,
    [student.id, mentorLesson.lessonId],
  );
  assert.equal(notifCount1.rows[0]?.count, 1);

  // 3. Substitute teacher (NOT enrollment mentor) pushes 2 vocab cards on their lesson
  const subPushRes = await subClient.request(
    'POST',
    `/api/v1/lessons/${subLesson.lessonId}/vocab-cards`,
    {
      cards: [
        {
          prompt_front: 'break the ice',
          answer_back: 'phá vỡ bầu không khí ngượng ngùng',
          skill: 'speaking',
          category: 'vocabulary',
        },
        {
          prompt_front: 'call it a day',
          answer_back: 'kết thúc công việc trong ngày',
          skill: 'speaking',
          category: 'vocabulary',
        },
      ],
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(subPushRes.status, 201);
  const subPush = pushBatchSchema.parse(subPushRes.body);
  assert.equal(subPush.created_count, 2);
  const firstSubCard = subPush.items[0];
  assert.ok(firstSubCard);
  assert.equal(firstSubCard.created_by, substitute.id);
  assert.equal(firstSubCard.source_lesson_id, subLesson.lessonId);

  // 4. GET /api/v1/lessons/:id/vocab-cards works for mentor, substitute teacher, student, and admin
  for (const client of [mentorClient, subClient, studentClient, adminClient]) {
    const getSubRes = await client.request(
      'GET',
      `/api/v1/lessons/${subLesson.lessonId}/vocab-cards`,
    );
    assert.equal(getSubRes.status, 200);
    const parsed = listLessonVocabSchema.parse(getSubRes.body);
    assert.equal(parsed.items.length, 2);
  }

  // 5. Cards immediately appear in student's review-cards & increment Daily Study Plan due_count
  const deckRes = await studentClient.request(
    'GET',
    `/api/v1/ai-practice/review-cards?enrollment_id=${enrollmentId}&source_type=teacher_pushed`,
  );
  assert.equal(deckRes.status, 200);
  const deckBody = z
    .object({
      items: z.array(
        z.object({
          id: z.uuid(),
          source_type: z.string(),
          leitner_box: z.number().int(),
          status: z.string(),
          version: z.number().int(),
        }),
      ),
      summary: z.object({ due_count: z.number().int(), active_count: z.number().int() }),
    })
    .parse(deckRes.body);
  assert.equal(deckBody.items.length, 5);
  assert.ok(
    deckBody.items.every(
      (c) => c.source_type === 'teacher_pushed' && c.leitner_box === 1 && c.status === 'active',
    ),
  );
  assert.equal(deckBody.summary.due_count, 5);

  const summaryAfter = await studentClient.request(
    'GET',
    `/api/v1/ai-practice/study-summary?enrollment_id=${enrollmentId}`,
  );
  assert.equal(summaryAfter.status, 200);
  const dueAfter = z
    .object({ vocab_deck: z.object({ due_count: z.number().int() }) })
    .parse(summaryAfter.body).vocab_deck.due_count;
  assert.equal(dueAfter, 5);

  // 6. Student can review & archive teacher_pushed cards, CANNOT edit text (422 CARD_TEXT_IMMUTABLE)
  const targetCard = firstMentorCard;
  const reviewRes = await studentClient.request(
    'POST',
    `/api/v1/ai-practice/review-cards/${targetCard.id}/reviews`,
    { rating: 'good', recall_mode: 'flip' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(reviewRes.status, 200);
  const reviewedCard = z
    .object({ card: z.object({ leitner_box: z.number().int(), version: z.number().int() }) })
    .parse(reviewRes.body).card;
  assert.equal(reviewedCard.leitner_box, 2);

  // Real review activity is immediately aggregated into today's activity_heatmap bucket via SQL GROUP BY
  const summaryAfterReview = await studentClient.request(
    'GET',
    `/api/v1/ai-practice/study-summary?enrollment_id=${enrollmentId}`,
  );
  assert.equal(summaryAfterReview.status, 200);
  const parsedAfterReview = z
    .object({
      as_of_date: z.string(),
      roadmap: z.object({
        goals: z.array(z.object({ id: z.string().uuid() })).min(1),
      }),
      activity_heatmap: z.array(
        z.object({ date: z.string(), activity_count: z.number().int().nonnegative() }),
      ),
    })
    .parse(summaryAfterReview.body);
  assert.equal(parsedAfterReview.activity_heatmap.length, 252);
  assert.ok(parsedAfterReview.roadmap.goals.some((item) => item.id === goal.itemId));
  const todayHeatmapDay = parsedAfterReview.activity_heatmap.find(
    (day) => day.date === parsedAfterReview.as_of_date,
  );
  assert.equal(todayHeatmapDay?.activity_count, 1);

  const editTextRes = await studentClient.request(
    'PATCH',
    `/api/v1/ai-practice/review-cards/${targetCard.id}`,
    { prompt_front: 'hacked', version: reviewedCard.version },
  );
  assert.equal(editTextRes.status, 422);
  assert.equal(problemSchema.parse(editTextRes.body).code, 'CARD_TEXT_IMMUTABLE');

  const archiveRes = await studentClient.request(
    'PATCH',
    `/api/v1/ai-practice/review-cards/${targetCard.id}`,
    { status: 'archived', version: reviewedCard.version },
  );
  assert.equal(archiveRes.status, 200);
  assert.equal(
    z.object({ card: z.object({ status: z.string() }) }).parse(archiveRes.body).card.status,
    'archived',
  );
});

test('deduplication handles intra-batch and subsequent whitespace/case duplicates without 500 error', async () => {
  const mentor = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const mentorClient = await ctx.client(mentor);

  const { enrollmentId } = await seedCourseAndEnrollment({
    mentorId: mentor.id,
    studentId: student.id,
  });
  const lesson = await seedLesson({
    enrollmentId,
    teacherId: mentor.id,
    status: 'completed',
    offsetHours: 10,
  });

  // Intra-batch duplicate ("  Take   off " and "take off")
  const firstRes = await mentorClient.request(
    'POST',
    `/api/v1/lessons/${lesson.lessonId}/vocab-cards`,
    {
      cards: [
        {
          prompt_front: '  Take   off ',
          answer_back: 'cất cánh',
          skill: 'speaking',
          category: 'vocabulary',
        },
        {
          prompt_front: 'take off',
          answer_back: 'duplicate in same batch',
          skill: 'speaking',
          category: 'vocabulary',
        },
      ],
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(firstRes.status, 201);
  const firstBody = pushBatchSchema.parse(firstRes.body);
  assert.equal(firstBody.created_count, 1);
  assert.equal(firstBody.skipped_duplicate_count, 1);
  assert.equal(firstBody.items.length, 1);

  // Subsequent push with duplicate + new card
  const secondRes = await mentorClient.request(
    'POST',
    `/api/v1/lessons/${lesson.lessonId}/vocab-cards`,
    {
      cards: [
        {
          prompt_front: 'TAKE OFF',
          answer_back: 'duplicate from prior push',
          skill: 'speaking',
          category: 'vocabulary',
        },
        {
          prompt_front: 'put off',
          answer_back: 'trì hoãn',
          skill: 'speaking',
          category: 'vocabulary',
        },
      ],
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(secondRes.status, 201);
  const secondBody = pushBatchSchema.parse(secondRes.body);
  assert.equal(secondBody.created_count, 1);
  assert.equal(secondBody.skipped_duplicate_count, 1);
  assert.equal(secondBody.items.length, 1);
  assert.equal(secondBody.items[0]?.prompt_front, 'put off');

  // All-duplicate push creates 0 cards and sends 0 additional notifications
  const allDupRes = await mentorClient.request(
    'POST',
    `/api/v1/lessons/${lesson.lessonId}/vocab-cards`,
    {
      cards: [
        {
          prompt_front: '  put   off ',
          answer_back: 'trì hoãn',
          skill: 'speaking',
          category: 'vocabulary',
        },
      ],
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(allDupRes.status, 201);
  const allDupBody = pushBatchSchema.parse(allDupRes.body);
  assert.equal(allDupBody.created_count, 0);
  assert.equal(allDupBody.skipped_duplicate_count, 1);
  assert.equal(allDupBody.items.length, 0);

  const notifCount = await ctx.fixtures.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND lesson_id = $2`,
    [student.id, lesson.lessonId],
  );
  assert.equal(notifCount.rows[0]?.count, 2);
});

test('enforces role/ownership auth, enrollment/lesson state guards, goal validation, and per-lesson 20-card limit', async () => {
  const mentor = await ctx.actor('teacher');
  const unrelatedTeacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');

  const mentorClient = await ctx.client(mentor);
  const unrelatedClient = await ctx.client(unrelatedTeacher);
  const studentClient = await ctx.client(student);

  const active = await seedCourseAndEnrollment({
    mentorId: mentor.id,
    studentId: student.id,
    status: 'active',
  });
  const activeLesson = await seedLesson({
    enrollmentId: active.enrollmentId,
    teacherId: mentor.id,
    status: 'completed',
    offsetHours: 20,
  });
  const cancelledLesson = await seedLesson({
    enrollmentId: active.enrollmentId,
    teacherId: mentor.id,
    status: 'cancelled',
    offsetHours: 22,
  });
  const draftGoal = await seedLearningGoal({
    enrollmentId: active.enrollmentId,
    authorId: mentor.id,
    status: 'draft',
    revision: 1,
  });

  const paused = await seedCourseAndEnrollment({
    mentorId: mentor.id,
    studentId: student.id,
    status: 'paused',
  });
  const pausedLesson = await seedLesson({
    enrollmentId: paused.enrollmentId,
    teacherId: mentor.id,
    status: 'completed',
    offsetHours: 24,
  });

  const closed = await seedCourseAndEnrollment({
    mentorId: mentor.id,
    studentId: student.id,
    status: 'closed',
  });
  const closedLesson = await seedLesson({
    enrollmentId: closed.enrollmentId,
    teacherId: mentor.id,
    status: 'completed',
    offsetHours: 26,
  });

  const sampleCard = {
    prompt_front: 'resilient',
    answer_back: 'kiên cường, hồi phục nhanh',
    skill: 'reading',
    category: 'vocabulary',
  } as const;

  // Unrelated teacher -> 404 on GET & POST
  const unrelatedGet = await unrelatedClient.request(
    'GET',
    `/api/v1/lessons/${activeLesson.lessonId}/vocab-cards`,
  );
  assert.equal(unrelatedGet.status, 404);

  const unrelatedPost = await unrelatedClient.request(
    'POST',
    `/api/v1/lessons/${activeLesson.lessonId}/vocab-cards`,
    { cards: [sampleCard] },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(unrelatedPost.status, 404);

  // Student -> 403 FORBIDDEN on POST
  const studentPost = await studentClient.request(
    'POST',
    `/api/v1/lessons/${activeLesson.lessonId}/vocab-cards`,
    { cards: [sampleCard] },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(studentPost.status, 403);
  assert.equal(problemSchema.parse(studentPost.body).code, 'FORBIDDEN');

  // Paused enrollment -> 409 INVALID_STATE
  const pausedPost = await mentorClient.request(
    'POST',
    `/api/v1/lessons/${pausedLesson.lessonId}/vocab-cards`,
    { cards: [sampleCard] },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(pausedPost.status, 409);
  assert.equal(problemSchema.parse(pausedPost.body).code, 'INVALID_STATE');

  // Closed enrollment -> 409 INVALID_STATE
  const closedPost = await mentorClient.request(
    'POST',
    `/api/v1/lessons/${closedLesson.lessonId}/vocab-cards`,
    { cards: [sampleCard] },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(closedPost.status, 409);
  assert.equal(problemSchema.parse(closedPost.body).code, 'INVALID_STATE');

  // Cancelled lesson -> 409 INVALID_STATE
  const cancelledPost = await mentorClient.request(
    'POST',
    `/api/v1/lessons/${cancelledLesson.lessonId}/vocab-cards`,
    { cards: [sampleCard] },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cancelledPost.status, 409);
  assert.equal(problemSchema.parse(cancelledPost.body).code, 'INVALID_STATE');

  // Draft goal -> 422 GOAL_NOT_CURRENT
  const draftGoalPost = await mentorClient.request(
    'POST',
    `/api/v1/lessons/${activeLesson.lessonId}/vocab-cards`,
    { cards: [{ ...sampleCard, learning_plan_item_id: draftGoal.itemId }] },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(draftGoalPost.status, 422);
  assert.equal(problemSchema.parse(draftGoalPost.body).code, 'GOAL_NOT_CURRENT');

  // Missing Idempotency-Key -> 422 IDEMPOTENCY_KEY_REQUIRED
  const missingKeyPost = await mentorClient.request(
    'POST',
    `/api/v1/lessons/${activeLesson.lessonId}/vocab-cards`,
    { cards: [sampleCard] },
  );
  assert.equal(missingKeyPost.status, 422);
  assert.equal(problemSchema.parse(missingKeyPost.body).code, 'IDEMPOTENCY_KEY_REQUIRED');

  // Per-lesson 20-card limit: push 10 + 10 = 20, then 21st gets 409 LESSON_VOCAB_LIMIT_REACHED
  for (const offset of [0, 10]) {
    const batch = Array.from({ length: 10 }, (_, idx) => ({
      prompt_front: `vocab-item-${offset + idx + 1}`,
      answer_back: `nghĩa ${offset + idx + 1}`,
      skill: 'writing' as const,
      category: 'vocabulary' as const,
    }));
    const res = await mentorClient.request(
      'POST',
      `/api/v1/lessons/${activeLesson.lessonId}/vocab-cards`,
      { cards: batch },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(res.status, 201);
    assert.equal(pushBatchSchema.parse(res.body).created_count, 10);
  }

  const overLimitRes = await mentorClient.request(
    'POST',
    `/api/v1/lessons/${activeLesson.lessonId}/vocab-cards`,
    { cards: [sampleCard] },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(overLimitRes.status, 409);
  assert.equal(problemSchema.parse(overLimitRes.body).code, 'LESSON_VOCAB_LIMIT_REACHED');
});

test('enforces per-enrollment 200-card teacher_pushed limit with 409 TEACHER_VOCAB_LIMIT_REACHED', async () => {
  const mentor = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const mentorClient = await ctx.client(mentor);

  const { enrollmentId } = await seedCourseAndEnrollment({
    mentorId: mentor.id,
    studentId: student.id,
    status: 'active',
  });
  const seedTargetLesson = await seedLesson({
    enrollmentId,
    teacherId: mentor.id,
    status: 'completed',
    offsetHours: 40,
  });
  const freshLesson = await seedLesson({
    enrollmentId,
    teacherId: mentor.id,
    status: 'completed',
    offsetHours: 42,
  });

  // Seed 199 teacher_pushed cards onto seedTargetLesson in SQL so freshLesson still has 0 lesson cards.
  await ctx.fixtures.query(
    `WITH ids AS (
       SELECT gen_random_uuid() AS id, gs AS n
       FROM generate_series(1, 199) AS gs
     )
     INSERT INTO ai_practice_review_cards (
       id, enrollment_id, student_id, source_type, source_id, source_lesson_id, created_by,
       skill, category, prompt_front, answer_back, example_sentence, learning_plan_item_id,
       leitner_box, due_at, repetitions, lapses, status, version, created_at, updated_at
     )
     SELECT
       id, $1, $2, 'teacher_pushed', id, $3, $4,
       'speaking', 'vocabulary', 'enrollment-seed-' || n, 'nghĩa ' || n, NULL, NULL,
       1, NOW(), 0, 0, 'active', 1, NOW(), NOW()
     FROM ids`,
    [enrollmentId, student.id, seedTargetLesson.lessonId, mentor.id],
  );

  // Pushing 2 cards pushes past 200 mid-batch -> 409 TEACHER_VOCAB_LIMIT_REACHED (transaction rolls back).
  const midBatchOverRes = await mentorClient.request(
    'POST',
    `/api/v1/lessons/${freshLesson.lessonId}/vocab-cards`,
    {
      cards: [
        {
          prompt_front: 'cap-200-first',
          answer_back: 'thẻ thứ 200',
          skill: 'speaking',
          category: 'vocabulary',
        },
        {
          prompt_front: 'cap-201-overflow',
          answer_back: 'thẻ vượt giới hạn 200',
          skill: 'speaking',
          category: 'vocabulary',
        },
      ],
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(midBatchOverRes.status, 409);
  assert.equal(problemSchema.parse(midBatchOverRes.body).code, 'TEACHER_VOCAB_LIMIT_REACHED');

  // Pushing exactly 1 card reaches 200 and succeeds.
  const exact200Res = await mentorClient.request(
    'POST',
    `/api/v1/lessons/${freshLesson.lessonId}/vocab-cards`,
    {
      cards: [
        {
          prompt_front: 'cap-200-exact',
          answer_back: 'thẻ thứ 200 hợp lệ',
          skill: 'speaking',
          category: 'vocabulary',
        },
      ],
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(exact200Res.status, 201);
  assert.equal(pushBatchSchema.parse(exact200Res.body).created_count, 1);

  // Pushing onto an enrollment already at 200 teacher_pushed cards fails pre-check with 409 TEACHER_VOCAB_LIMIT_REACHED.
  const preCheckOverRes = await mentorClient.request(
    'POST',
    `/api/v1/lessons/${freshLesson.lessonId}/vocab-cards`,
    {
      cards: [
        {
          prompt_front: 'cap-201-precheck',
          answer_back: 'vượt giới hạn 200',
          skill: 'speaking',
          category: 'vocabulary',
        },
      ],
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(preCheckOverRes.status, 409);
  assert.equal(problemSchema.parse(preCheckOverRes.body).code, 'TEACHER_VOCAB_LIMIT_REACHED');
});
