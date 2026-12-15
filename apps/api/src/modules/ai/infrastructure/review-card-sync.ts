import { createHash } from 'node:crypto';
import type { SqlClient } from '../../../shared/database/database';
import type { Skill } from '../../learning/learning.public';
import type { PracticeErrorCategory, ReviewCardSourceType } from '../ai-practice.dto';
import { scrubSensitiveText } from '../domain/context-sanitizer';

export interface ReviewCardSyncInput {
  enrollment_id: string;
  student_id: string;
  source_type: ReviewCardSourceType;
  source_id: string;
  skill: Skill;
  category: PracticeErrorCategory;
  prompt_front: string;
  answer_back: string;
  example_sentence: string | null;
  learning_plan_item_id?: string | null | undefined;
  deck_name?: string | null | undefined;
  now: Date;
}

function deterministicReviewCardId(
  enrollmentId: string,
  sourceType: ReviewCardSourceType,
  sourceId: string,
): string {
  const hex = createHash('sha256')
    .update(`review-card:${enrollmentId}:${sourceType}:${sourceId}`)
    .digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

export async function batchUpsertReviewCards(
  sql: SqlClient,
  items: readonly ReviewCardSyncInput[],
): Promise<void> {
  if (items.length === 0) return;
  const ids: string[] = [];
  const enrollmentIds: string[] = [];
  const studentIds: string[] = [];
  const sourceTypes: string[] = [];
  const sourceIds: string[] = [];
  const skills: string[] = [];
  const categories: string[] = [];
  const fronts: string[] = [];
  const backs: string[] = [];
  const examples: (string | null)[] = [];
  const goalIds: (string | null)[] = [];
  const deckNames: (string | null)[] = [];
  const timestamps: Date[] = [];

  for (const data of items) {
    const front = scrubSensitiveText(data.prompt_front).trim().slice(0, 500);
    const back = scrubSensitiveText(data.answer_back).trim().slice(0, 1000);
    if (!front || !back) continue;
    const example = data.example_sentence
      ? scrubSensitiveText(data.example_sentence).trim().slice(0, 500) || null
      : null;
    const deckName = data.deck_name
      ? scrubSensitiveText(data.deck_name).trim().slice(0, 80) || null
      : null;
    ids.push(deterministicReviewCardId(data.enrollment_id, data.source_type, data.source_id));
    enrollmentIds.push(data.enrollment_id);
    studentIds.push(data.student_id);
    sourceTypes.push(data.source_type);
    sourceIds.push(data.source_id);
    skills.push(data.skill);
    categories.push(data.category);
    fronts.push(front);
    backs.push(back);
    examples.push(example);
    goalIds.push(data.learning_plan_item_id ?? null);
    deckNames.push(deckName);
    timestamps.push(data.now);
  }

  if (ids.length === 0) return;

  await sql.query(
    `INSERT INTO ai_practice_review_cards (
       id,enrollment_id,student_id,source_type,source_id,skill,category,
       prompt_front,answer_back,example_sentence,learning_plan_item_id,deck_name,leitner_box,due_at,
       repetitions,lapses,status,version,created_at,updated_at
     )
     SELECT
       t.id,t.enrollment_id,t.student_id,t.source_type,t.source_id,t.skill,t.category,
       t.prompt_front,t.answer_back,t.example_sentence,t.learning_plan_item_id,t.deck_name,1,t.now,
       0,0,'active',1,t.now,t.now
     FROM UNNEST(
       $1::uuid[],$2::uuid[],$3::uuid[],$4::text[],$5::uuid[],$6::text[],$7::text[],
       $8::text[],$9::text[],$10::text[],$11::uuid[],$12::text[],$13::timestamptz[]
     ) AS t(
       id,enrollment_id,student_id,source_type,source_id,skill,category,
       prompt_front,answer_back,example_sentence,learning_plan_item_id,deck_name,now
     )
     ON CONFLICT (enrollment_id,source_type,source_id) DO UPDATE
     SET deck_name = COALESCE(ai_practice_review_cards.deck_name, EXCLUDED.deck_name)
     WHERE ai_practice_review_cards.deck_name IS NULL AND EXCLUDED.deck_name IS NOT NULL`,
    [
      ids,
      enrollmentIds,
      studentIds,
      sourceTypes,
      sourceIds,
      skills,
      categories,
      fronts,
      backs,
      examples,
      goalIds,
      deckNames,
      timestamps,
    ],
  );
}

export async function collectUnsyncedLessonNoteReviewCards(
  sql: SqlClient,
  enrollmentId: string,
  studentId: string,
  now: Date,
): Promise<ReviewCardSyncInput[]> {
  const batch: ReviewCardSyncInput[] = [];

  const errorRows = (
    await sql.query<{
      id: string;
      category: 'pronunciation' | 'grammar' | 'vocabulary' | 'fluency';
      learner_expression: string;
      corrected_expression: string;
      explanation: string;
      learning_plan_item_id: string | null;
    }>(
      `SELECT ei.id,ei.category,ei.learner_expression,ei.corrected_expression,ei.explanation,
              lg.item_id AS learning_plan_item_id
       FROM lesson_error_items ei
       JOIN lesson_notes ln ON ln.lesson_id=ei.lesson_id
       JOIN lessons l ON l.id=ln.lesson_id
       LEFT JOIN LATERAL (
         SELECT llg.item_id
         FROM lesson_learning_goals llg
         JOIN learning_plan_items lpi ON lpi.id=llg.item_id
         JOIN learning_plans lp ON lp.id=lpi.plan_id
         WHERE llg.lesson_id=l.id
           AND lp.enrollment_id=$1
         ORDER BY (lp.status = 'published') DESC, lp.revision DESC, lpi.sequence_no ASC
         LIMIT 1
       ) lg ON TRUE
       WHERE l.enrollment_id=$1
         AND NOT EXISTS (
           SELECT 1
           FROM ai_practice_review_cards c
           WHERE c.enrollment_id=$1
             AND c.source_type='lesson_error'
             AND c.source_id=ei.id
         )
       ORDER BY ln.updated_at DESC,ei.sequence_no ASC
       LIMIT 100`,
      [enrollmentId],
    )
  ).rows;

  for (const err of errorRows) {
    const mappedSkill: Skill =
      err.category === 'pronunciation' || err.category === 'fluency' ? 'speaking' : 'writing';
    batch.push({
      enrollment_id: enrollmentId,
      student_id: studentId,
      source_type: 'lesson_error',
      source_id: err.id,
      skill: mappedSkill,
      category: err.category,
      prompt_front: `Sửa lỗi buổi học (${err.category}): "${err.learner_expression}"`,
      answer_back: `${err.corrected_expression}${err.explanation ? ` — ${err.explanation}` : ''}`,
      example_sentence: err.corrected_expression,
      learning_plan_item_id: err.learning_plan_item_id,
      now,
    });
  }

  const takeawayRows = (
    await sql.query<{
      id: string;
      phrase: string;
      usage_note: string;
      learning_plan_item_id: string | null;
    }>(
      `SELECT lt.id,lt.phrase,lt.usage_note,lg.item_id AS learning_plan_item_id
       FROM lesson_takeaways lt
       JOIN lesson_notes ln ON ln.lesson_id=lt.lesson_id
       JOIN lessons l ON l.id=ln.lesson_id
       LEFT JOIN LATERAL (
         SELECT llg.item_id
         FROM lesson_learning_goals llg
         JOIN learning_plan_items lpi ON lpi.id=llg.item_id
         JOIN learning_plans lp ON lp.id=lpi.plan_id
         WHERE llg.lesson_id=l.id
           AND lp.enrollment_id=$1
         ORDER BY (lp.status = 'published') DESC, lp.revision DESC, lpi.sequence_no ASC
         LIMIT 1
       ) lg ON TRUE
       WHERE l.enrollment_id=$1
         AND NOT EXISTS (
           SELECT 1
           FROM ai_practice_review_cards c
           WHERE c.enrollment_id=$1
             AND c.source_type='lesson_takeaway'
             AND c.source_id=lt.id
         )
       ORDER BY ln.updated_at DESC,lt.sequence_no ASC
       LIMIT 100`,
      [enrollmentId],
    )
  ).rows;

  for (const item of takeawayRows) {
    batch.push({
      enrollment_id: enrollmentId,
      student_id: studentId,
      source_type: 'lesson_takeaway',
      source_id: item.id,
      skill: 'speaking',
      category: 'vocabulary',
      prompt_front: `Ghi nhớ & đặt câu với cụm từ: "${item.phrase}"`,
      answer_back: item.usage_note || item.phrase,
      example_sentence: item.phrase,
      learning_plan_item_id: item.learning_plan_item_id,
      now,
    });
  }

  return batch;
}

export async function syncLessonNoteReviewCards(
  sql: SqlClient,
  enrollmentId: string,
  studentId: string,
  now: Date,
): Promise<void> {
  const batch = await collectUnsyncedLessonNoteReviewCards(sql, enrollmentId, studentId, now);
  await batchUpsertReviewCards(sql, batch);
}
