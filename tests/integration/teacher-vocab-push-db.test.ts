import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { DatabaseError, Pool } from 'pg';

const pgCode = (code: string) => (error: unknown) =>
  error instanceof DatabaseError && error.code === code;

function createFixturePool(): Pool {
  const migratorUrl = process.env.TEST_MIGRATOR_DATABASE_URL;
  if (!migratorUrl || !new URL(migratorUrl).pathname.endsWith('_test')) {
    throw new Error('Dedicated *_test TEST_MIGRATOR_DATABASE_URL is required');
  }
  return new Pool({ connectionString: migratorUrl, max: 4 });
}

interface SeedState {
  teacherId: string;
  studentA: string;
  studentB: string;
  courseId: string;
  enrollmentA: string;
  enrollmentB: string;
  availA: string;
  availB: string;
  lessonA: string;
  lessonB: string;
  publishedPlanA: string;
  draftPlanA: string;
  retiredPlanA: string;
  publishedPlanB: string;
  goalPublishedA: string;
  goalDraftA: string;
  goalRetiredA: string;
  goalPublishedB: string;
  cardIds: string[];
}

let pool: Pool;
let seed: SeedState;

before(async () => {
  pool = createFixturePool();
  const suffix = randomUUID().slice(0, 8);
  const teacherId = randomUUID();
  const studentA = randomUUID();
  const studentB = randomUUID();
  const courseId = randomUUID();
  const enrollmentA = randomUUID();
  const enrollmentB = randomUUID();
  const availA = randomUUID();
  const availB = randomUUID();
  const lessonA = randomUUID();
  const lessonB = randomUUID();
  const publishedPlanA = randomUUID();
  const draftPlanA = randomUUID();
  const retiredPlanA = randomUUID();
  const publishedPlanB = randomUUID();
  const goalPublishedA = randomUUID();
  const goalDraftA = randomUUID();
  const goalRetiredA = randomUUID();
  const goalPublishedB = randomUUID();

  // Offset availability timestamps far into a test window to avoid overlapping other test fixtures.
  const baseMs = Date.UTC(2031, 0, 1) + (Math.floor(Math.random() * 10000) + 1) * 7200_000;
  const startA = new Date(baseMs).toISOString();
  const endA = new Date(baseMs + 3600_000).toISOString();
  const startB = new Date(baseMs + 3600_000).toISOString();
  const endB = new Date(baseMs + 7200_000).toISOString();

  await pool.query(
    `INSERT INTO users(id, email, password_hash, display_name, must_change_password) VALUES
       ($1, $4, 'h', 'Teacher Push', FALSE),
       ($2, $5, 'h', 'Student Push A', FALSE),
       ($3, $6, 'h', 'Student Push B', FALSE)`,
    [
      teacherId,
      studentA,
      studentB,
      `tvp-t-${suffix}@example.invalid`,
      `tvp-sa-${suffix}@example.invalid`,
      `tvp-sb-${suffix}@example.invalid`,
    ],
  );
  await pool.query(
    `INSERT INTO user_roles(user_id, role) VALUES ($1, 'teacher'), ($2, 'student'), ($3, 'student')`,
    [teacherId, studentA, studentB],
  );
  await pool.query(`INSERT INTO teacher_profiles(user_id) VALUES ($1)`, [teacherId]);
  await pool.query(`INSERT INTO student_profiles(user_id) VALUES ($1), ($2)`, [studentA, studentB]);
  await pool.query(
    `INSERT INTO courses(id, code, title, package_units, price_vnd)
     VALUES ($1, $2, 'Vocab Push Track', 10, 1000000)`,
    [courseId, `TVP-${suffix}`],
  );
  await pool.query(
    `INSERT INTO enrollments(id, student_id, mentor_id, course_id, course_title_snapshot, package_units_snapshot, agreed_price_vnd)
     VALUES
       ($1, $3, $5, $6, 'Vocab Push Track', 10, 1000000),
       ($2, $4, $5, $6, 'Vocab Push Track', 10, 1000000)`,
    [enrollmentA, enrollmentB, studentA, studentB, teacherId, courseId],
  );
  await pool.query(
    `INSERT INTO teacher_availabilities(id, teacher_id, starts_at, ends_at) VALUES
       ($1, $3, $4, $5),
       ($2, $3, $6, $7)`,
    [availA, availB, teacherId, startA, endA, startB, endB],
  );
  await pool.query(
    `INSERT INTO lessons(id, enrollment_id, availability_id, starts_at, status, lesson_kind, ended_at) VALUES
       ($1, $3, $5, $7, 'completed', 'regular', $8),
       ($2, $4, $6, $9, 'completed', 'regular', $10)`,
    [lessonA, lessonB, enrollmentA, enrollmentB, availA, availB, startA, endA, startB, endB],
  );
  await pool.query(
    `INSERT INTO learning_plans(id, enrollment_id, author_id, revision, goal, status, published_at) VALUES
       ($1, $5, $7, 1, 'Retired Goal', 'retired', CURRENT_TIMESTAMP - INTERVAL '5 days'),
       ($2, $5, $7, 2, 'Published Goal', 'published', CURRENT_TIMESTAMP),
       ($3, $5, $7, 3, 'Draft Goal', 'draft', NULL),
       ($4, $6, $7, 1, 'Other Enrollment Goal', 'published', CURRENT_TIMESTAMP)`,
    [retiredPlanA, publishedPlanA, draftPlanA, publishedPlanB, enrollmentA, enrollmentB, teacherId],
  );
  await pool.query(
    `INSERT INTO learning_plan_items(id, plan_id, sequence_no, skill, objective) VALUES
       ($1, $5, 1, 'speaking', 'Retired item'),
       ($2, $6, 1, 'speaking', 'Published item'),
       ($3, $7, 1, 'speaking', 'Draft item'),
       ($4, $8, 1, 'reading', 'Other enrollment item')`,
    [
      goalRetiredA,
      goalPublishedA,
      goalDraftA,
      goalPublishedB,
      retiredPlanA,
      publishedPlanA,
      draftPlanA,
      publishedPlanB,
    ],
  );

  seed = {
    teacherId,
    studentA,
    studentB,
    courseId,
    enrollmentA,
    enrollmentB,
    availA,
    availB,
    lessonA,
    lessonB,
    publishedPlanA,
    draftPlanA,
    retiredPlanA,
    publishedPlanB,
    goalPublishedA,
    goalDraftA,
    goalRetiredA,
    goalPublishedB,
    cardIds: [],
  };
});

after(async () => {
  if (!pool) return;
  if (seed) {
    try {
      await pool.query(
        `DELETE FROM ai_practice_review_cards WHERE enrollment_id = ANY($1::uuid[])`,
        [[seed.enrollmentA, seed.enrollmentB]],
      );
      await pool.query(`DELETE FROM lessons WHERE id = ANY($1::uuid[])`, [
        [seed.lessonA, seed.lessonB],
      ]);
      await pool.query(`DELETE FROM teacher_availabilities WHERE id = ANY($1::uuid[])`, [
        [seed.availA, seed.availB],
      ]);
      await pool.query(`DELETE FROM learning_plan_items WHERE id = ANY($1::uuid[])`, [
        [seed.goalPublishedA, seed.goalDraftA, seed.goalRetiredA, seed.goalPublishedB],
      ]);
      await pool.query(`DELETE FROM learning_plans WHERE id = ANY($1::uuid[])`, [
        [seed.publishedPlanA, seed.draftPlanA, seed.retiredPlanA, seed.publishedPlanB],
      ]);
      await pool.query(`DELETE FROM enrollments WHERE id = ANY($1::uuid[])`, [
        [seed.enrollmentA, seed.enrollmentB],
      ]);
      await pool.query(`DELETE FROM courses WHERE id = $1`, [seed.courseId]);
      await pool.query(`DELETE FROM student_profiles WHERE user_id = ANY($1::uuid[])`, [
        [seed.studentA, seed.studentB],
      ]);
      await pool.query(`DELETE FROM teacher_profiles WHERE user_id = $1`, [seed.teacherId]);
      await pool.query(`DELETE FROM user_roles WHERE user_id = ANY($1::uuid[])`, [
        [seed.teacherId, seed.studentA, seed.studentB],
      ]);
      await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [
        [seed.teacherId, seed.studentA, seed.studentB],
      ]);
    } finally {
      await pool.end();
    }
  } else {
    await pool.end();
  }
});

test('teacher_pushed review cards enforce source_id, created_by, lesson scope, goal status, deduplication, immutability, and ON DELETE RESTRICT', async () => {
  // 1. Valid teacher_pushed insert with source_id = id, same-enrollment source_lesson_id, created_by, and published goal
  const cardA1 = randomUUID();
  await pool.query(
    `INSERT INTO ai_practice_review_cards(
       id, enrollment_id, student_id, source_type, source_id, source_lesson_id, created_by,
       learning_plan_item_id, skill, category, prompt_front, answer_back, example_sentence, status
     ) VALUES ($1, $2, $3, 'teacher_pushed', $1, $4, $5, $6, 'speaking', 'vocabulary', '  Take   off ', 'cất cánh / cởi ra', 'The plane will take off soon.', 'active')`,
    [cardA1, seed.enrollmentA, seed.studentA, seed.lessonA, seed.teacherId, seed.goalPublishedA],
  );
  seed.cardIds.push(cardA1);

  // Valid teacher_pushed insert with source_lesson_id IS NULL
  const cardNoLesson = randomUUID();
  await pool.query(
    `INSERT INTO ai_practice_review_cards(
       id, enrollment_id, student_id, source_type, source_id, source_lesson_id, created_by,
       skill, category, prompt_front, answer_back, status
     ) VALUES ($1, $2, $3, 'teacher_pushed', $1, NULL, $4, 'writing', 'vocabulary', 'articulate', 'express clearly', 'active')`,
    [cardNoLesson, seed.enrollmentA, seed.studentA, seed.teacherId],
  );
  seed.cardIds.push(cardNoLesson);

  // 2. source_id <> id throws PG 23514
  await assert.rejects(
    pool.query(
      `INSERT INTO ai_practice_review_cards(
         id, enrollment_id, student_id, source_type, source_id, source_lesson_id, created_by,
         skill, category, prompt_front, answer_back, status
       ) VALUES ($1, $2, $3, 'teacher_pushed', $4, $5, $6, 'speaking', 'vocabulary', 'bad source id', 'meaning', 'active')`,
      [randomUUID(), seed.enrollmentA, seed.studentA, randomUUID(), seed.lessonA, seed.teacherId],
    ),
    pgCode('23514'),
  );

  // 3. created_by IS NULL throws PG 23514
  await assert.rejects(
    pool.query(
      `INSERT INTO ai_practice_review_cards(
         id, enrollment_id, student_id, source_type, source_id, source_lesson_id, created_by,
         skill, category, prompt_front, answer_back, status
       ) VALUES ($1, $2, $3, 'teacher_pushed', $1, $4, NULL, 'speaking', 'vocabulary', 'missing author', 'meaning', 'active')`,
      [randomUUID(), seed.enrollmentA, seed.studentA, seed.lessonA],
    ),
    pgCode('23514'),
  );

  // 4. source_lesson_id from a DIFFERENT enrollment throws PG 23514
  await assert.rejects(
    pool.query(
      `INSERT INTO ai_practice_review_cards(
         id, enrollment_id, student_id, source_type, source_id, source_lesson_id, created_by,
         skill, category, prompt_front, answer_back, status
       ) VALUES ($1, $2, $3, 'teacher_pushed', $1, $4, $5, 'speaking', 'vocabulary', 'cross enrollment lesson', 'meaning', 'active')`,
      [randomUUID(), seed.enrollmentA, seed.studentA, seed.lessonB, seed.teacherId],
    ),
    pgCode('23514'),
  );

  // Non-teacher_pushed card cannot set source_lesson_id or created_by
  await assert.rejects(
    pool.query(
      `INSERT INTO ai_practice_review_cards(
         id, enrollment_id, student_id, source_type, source_id, source_lesson_id, created_by,
         skill, category, prompt_front, answer_back, status
       ) VALUES ($1, $2, $3, 'learner_saved', $1, $4, $5, 'speaking', 'vocabulary', 'wrong fields', 'meaning', 'active')`,
      [randomUUID(), seed.enrollmentA, seed.studentA, seed.lessonA, seed.teacherId],
    ),
    pgCode('23514'),
  );

  // 5. Linking learning_plan_item_id from a draft or retired plan (or foreign enrollment) throws PG 23514
  for (const badGoalId of [seed.goalDraftA, seed.goalRetiredA, seed.goalPublishedB]) {
    await assert.rejects(
      pool.query(
        `INSERT INTO ai_practice_review_cards(
           id, enrollment_id, student_id, source_type, source_id, source_lesson_id, created_by,
           learning_plan_item_id, skill, category, prompt_front, answer_back, status
         ) VALUES ($1, $2, $3, 'teacher_pushed', $1, $4, $5, $6, 'speaking', 'vocabulary', $7, 'meaning', 'active')`,
        [
          randomUUID(),
          seed.enrollmentA,
          seed.studentA,
          seed.lessonA,
          seed.teacherId,
          badGoalId,
          `bad-goal-${badGoalId}`,
        ],
      ),
      pgCode('23514'),
    );
  }

  // 6. Case/whitespace duplicate ("  Take   off " vs "take off") in same enrollment throws PG 23505
  await assert.rejects(
    pool.query(
      `INSERT INTO ai_practice_review_cards(
         id, enrollment_id, student_id, source_type, source_id, source_lesson_id, created_by,
         skill, category, prompt_front, answer_back, status
       ) VALUES ($1, $2, $3, 'teacher_pushed', $1, $4, $5, 'speaking', 'vocabulary', 'take off', 'duplicate meaning', 'active')`,
      [randomUUID(), seed.enrollmentA, seed.studentA, seed.lessonA, seed.teacherId],
    ),
    pgCode('23505'),
  );

  // Same phrase in a DIFFERENT enrollment succeeds
  const cardB1 = randomUUID();
  await pool.query(
    `INSERT INTO ai_practice_review_cards(
       id, enrollment_id, student_id, source_type, source_id, source_lesson_id, created_by,
       skill, category, prompt_front, answer_back, status
     ) VALUES ($1, $2, $3, 'teacher_pushed', $1, $4, $5, 'speaking', 'vocabulary', 'take off', 'different enrollment', 'active')`,
    [cardB1, seed.enrollmentB, seed.studentB, seed.lessonB, seed.teacherId],
  );
  seed.cardIds.push(cardB1);

  // Same phrase as learner_saved in same enrollment succeeds
  const cardLearner = randomUUID();
  await pool.query(
    `INSERT INTO ai_practice_review_cards(
       id, enrollment_id, student_id, source_type, source_id,
       skill, category, prompt_front, answer_back, status
     ) VALUES ($1, $2, $3, 'learner_saved', $1, 'speaking', 'vocabulary', 'take off', 'learner meaning', 'active')`,
    [cardLearner, seed.enrollmentA, seed.studentA],
  );
  seed.cardIds.push(cardLearner);

  // 7. Updating prompt_front, created_by, or source_lesson_id throws PG 23514
  await assert.rejects(
    pool.query(
      `UPDATE ai_practice_review_cards SET prompt_front = 'Edited phrase', version = version + 1 WHERE id = $1`,
      [cardA1],
    ),
    pgCode('23514'),
  );
  await assert.rejects(
    pool.query(
      `UPDATE ai_practice_review_cards SET created_by = $2, version = version + 1 WHERE id = $1`,
      [cardA1, seed.studentA],
    ),
    pgCode('23514'),
  );
  await assert.rejects(
    pool.query(
      `UPDATE ai_practice_review_cards SET source_lesson_id = NULL, version = version + 1 WHERE id = $1`,
      [cardA1],
    ),
    pgCode('23514'),
  );

  // Updating SRS fields with version = version + 1 succeeds
  await pool.query(
    `UPDATE ai_practice_review_cards
     SET leitner_box = 2,
         due_at = CURRENT_TIMESTAMP + INTERVAL '3 days',
         repetitions = 1,
         status = 'mastered',
         version = version + 1
     WHERE id = $1`,
    [cardA1],
  );

  // 8. source_lesson_id uses RESTRICT/NO ACTION (NOT SET NULL) and guard_review_card_integrity() is revoked from PUBLIC
  await assert.rejects(
    pool.query(`DELETE FROM lessons WHERE id = $1`, [seed.lessonA]),
    pgCode('23503'),
  );

  const privResult = await pool.query<{ can_exec: boolean }>(
    `SELECT has_function_privilege('public', 'guard_review_card_integrity()', 'EXECUTE') AS can_exec`,
  );
  assert.equal(privResult.rows[0]?.can_exec, false);
});
