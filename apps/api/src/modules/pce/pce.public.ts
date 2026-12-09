import { createHash, randomUUID } from 'node:crypto';
import type { SqlClient } from '../../shared/database/database';
import { AppError } from '../../shared/errors/app-error';
import type { PracticeErrorCategory } from '../ai/ai-practice.dto';
import { scrubSensitiveText } from '../ai/domain/context-sanitizer';
import {
  batchUpsertReviewCards,
  type ReviewCardSyncInput,
} from '../ai/infrastructure/review-card-sync';
import { SKILLS, type AttainmentLevel, type Skill } from '../learning/learning.public';
import {
  computeContentFitCalibration,
  type ContentFitCalibrationState,
} from './domain/difficulty-calibration.policy';

export {
  applyContentFitToEnvelope,
  computeContentFitCalibration,
  type ContentFitCalibrationState,
  type ContentFitPaceSignal,
} from './domain/difficulty-calibration.policy';

const SKILL_SET = new Set<string>(SKILLS);

function deterministicUuid(seed: string): string {
  const hex = createHash('sha256').update(seed).digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

function inferErrorCategoryFromTag(tag: string): PracticeErrorCategory {
  const lower = tag.toLowerCase();
  if (/(pronunc|phoneme|stress|intonation|phát âm|trọng âm)/u.test(lower)) return 'pronunciation';
  if (/(vocab|word|colloc|idiom|phrase|từ vựng|cụm từ)/u.test(lower)) return 'vocabulary';
  if (/(fluen|hesitat|pace|filler|trôi chảy|ngập ngừng)/u.test(lower)) return 'fluency';
  if (/(coheren|struct|organis|organiz|logic|mạch lạc|bố cục)/u.test(lower)) return 'coherence';
  if (/(comprehen|detail|gist|listen|read|đọc hiểu|nghe hiểu)/u.test(lower)) return 'comprehension';
  return 'grammar';
}

function normalizeSkill(raw: string | null | undefined): Skill {
  return raw && SKILL_SET.has(raw) ? (raw as Skill) : 'writing';
}

async function resolveTeacherProfileId(
  client: SqlClient,
  candidates: ReadonlyArray<string | null | undefined>,
  enrollmentId: string,
): Promise<string | null> {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const exists = (
      await client.query<{ user_id: string }>(
        'SELECT user_id FROM teacher_profiles WHERE user_id = $1 LIMIT 1',
        [candidate],
      )
    ).rows[0];
    if (exists?.user_id) return exists.user_id;
  }
  const mentor = (
    await client.query<{ mentor_id: string }>(
      'SELECT mentor_id FROM enrollments WHERE id = $1 LIMIT 1',
      [enrollmentId],
    )
  ).rows[0];
  return mentor?.mentor_id ?? null;
}

export interface LessonCompletedProgressSyncInput {
  lessonId: string;
  enrollmentId: string;
  attendance: 'attended' | 'no_show' | string;
  summary?: string | null | undefined;
  completedBy?: string | null | undefined;
  now?: Date | undefined;
  recordAutoGoalEvidence?: boolean | undefined;
  triggerStage4Async?: ((lessonId: string) => Promise<unknown> | void) | undefined;
  triggerStage5Async?: ((moduleId: string) => Promise<unknown> | void) | undefined;
}

export interface LessonCompletedProgressSyncResult {
  deliveredLessonsCount: number;
  deliveredModuleId: string | null;
  goalEvidenceRecorded: number;
  stage4Triggered: boolean;
  stage5ReadyModuleId: string | null;
}

/**
 * M-P1-11 (`PRG-03`) Closed-Loop Lesson Completion Sync Hook.
 * Intended to be called right inside/after `POST /api/v1/lessons/:id/completions`:
 * 1. Marks matching PCE `curriculum_lessons.status = 'delivered'` and stamps `delivered_at`.
 * 2. Records idempotent `learning_goal_evidence` rows for goals linked to the completed lesson.
 * 3. Triggers async Stage 4 remedial draft when notes/summary are provided, and signals Stage 5 when a module finishes.
 */
export async function onLessonCompletedProgressSync(
  client: SqlClient,
  input: LessonCompletedProgressSyncInput,
): Promise<LessonCompletedProgressSyncResult> {
  const now = input.now ?? new Date();
  if (input.attendance !== 'attended') {
    return {
      deliveredLessonsCount: 0,
      deliveredModuleId: null,
      goalEvidenceRecorded: 0,
      stage4Triggered: false,
      stage5ReadyModuleId: null,
    };
  }

  let deliveredRows = (
    await client.query<{ id: string; module_id: string }>(
      `UPDATE curriculum_lessons
       SET status = 'delivered',
           delivered_at = COALESCE(delivered_at, $2),
           updated_at = $2
       WHERE booked_lesson_id = $1
       RETURNING id, module_id`,
      [input.lessonId, now],
    )
  ).rows;

  // If the booked lesson wasn't explicitly bound to a curriculum_lesson yet, bind and deliver the next undelivered approved lesson in the enrollment's framework.
  if (deliveredRows.length === 0) {
    deliveredRows = (
      await client.query<{ id: string; module_id: string }>(
        `WITH next_slot AS (
           SELECT cl.id
           FROM curriculum_lessons cl
           JOIN curriculum_modules cm ON cm.id = cl.module_id
           JOIN curriculum_frameworks cf ON cf.id = cm.framework_id
           WHERE cf.enrollment_id = $1
             AND cf.status <> 'superseded'
             AND cm.status IN ('approved', 'pending_review')
             AND cl.booked_lesson_id IS NULL
             AND cl.status IN ('approved', 'pending_review')
           ORDER BY cm.module_index ASC, cl.lesson_index ASC
           LIMIT 1
         )
         UPDATE curriculum_lessons cl
         SET booked_lesson_id = $2,
             status = 'delivered',
             delivered_at = COALESCE(cl.delivered_at, $3),
             updated_at = $3
         FROM next_slot
         WHERE cl.id = next_slot.id
         RETURNING cl.id, cl.module_id`,
        [input.enrollmentId, input.lessonId, now],
      )
    ).rows;
  }

  const deliveredModuleId = deliveredRows[0]?.module_id ?? null;

  // Record idempotent learning_goal_evidence for goals linked to this completed lesson when requested.
  let goalEvidenceRecorded = 0;
  const linkedGoals =
    input.recordAutoGoalEvidence === false
      ? []
      : (
          await client.query<{
            item_id: string;
            note_version: number;
            summary: string;
          }>(
            `SELECT llg.item_id,
                    n.version AS note_version,
                    n.summary
             FROM lesson_learning_goals llg
             JOIN lessons l ON l.id = llg.lesson_id
             JOIN lesson_notes n ON n.lesson_id = l.id
             WHERE llg.lesson_id = $1
               AND l.status = 'completed'`,
            [input.lessonId],
          )
        ).rows;

  if (linkedGoals.length > 0 && input.recordAutoGoalEvidence !== false) {
    const teacherId = await resolveTeacherProfileId(
      client,
      [input.completedBy],
      input.enrollmentId,
    );
    if (teacherId) {
      for (const goal of linkedGoals) {
        const excerptSource = (
          input.summary?.trim() ||
          goal.summary?.trim() ||
          'Hoàn thành buổi học 1-1'
        ).slice(0, 5000);
        const inserted = await client.query(
          `INSERT INTO learning_goal_evidence (
             id, item_id, lesson_id, submission_id, assessment_id,
             source_version, source_excerpt, source_score, attainment, comment, recorded_by, created_at
           ) VALUES ($1, $2, $3, NULL, NULL, $4, $5, NULL, 'with_support', $6, $7, $8)
           ON CONFLICT (item_id, lesson_id) WHERE lesson_id IS NOT NULL DO NOTHING`,
          [
            randomUUID(),
            goal.item_id,
            input.lessonId,
            Math.max(1, Number(goal.note_version || 1)),
            excerptSource,
            'Tự động ghi nhận bằng chứng từ buổi học 1-1 đã hoàn thành.',
            teacherId,
            now,
          ],
        );
        if ((inserted.rowCount ?? 0) > 0) {
          goalEvidenceRecorded += 1;
        }
      }
    }
  }

  // Check if all curriculum lessons in the delivered module are now delivered -> Stage 5 ready.
  let stage5ReadyModuleId: string | null = null;
  if (deliveredModuleId) {
    const remaining = (
      await client.query<{ remaining: number }>(
        `SELECT COUNT(*)::int AS remaining
         FROM curriculum_lessons
         WHERE module_id = $1 AND status <> 'delivered'`,
        [deliveredModuleId],
      )
    ).rows[0]?.remaining;
    if (remaining === 0) {
      stage5ReadyModuleId = deliveredModuleId;
      if (input.triggerStage5Async) {
        void Promise.resolve(input.triggerStage5Async(deliveredModuleId)).catch(() => undefined);
      }
    }
  }

  let stage4Triggered = false;
  if (input.summary && input.summary.trim().length > 0 && input.triggerStage4Async) {
    stage4Triggered = true;
    void Promise.resolve(input.triggerStage4Async(input.lessonId)).catch(() => undefined);
  }

  return {
    deliveredLessonsCount: deliveredRows.length,
    deliveredModuleId,
    goalEvidenceRecorded,
    stage4Triggered,
    stage5ReadyModuleId,
  };
}

export interface HomeworkFsrsBuilderInput {
  submissionId: string;
  enrollmentId: string;
  studentId: string;
  skill: Skill;
  feedback?: string | null | undefined;
  errorTags: readonly string[];
  learningPlanItemId?: string | null | undefined;
  now: Date;
}

/**
 * Pure helper converting homework error tags into deterministic `homework_error` FSRS cards.
 */
export function buildHomeworkFsrsReviewCards(
  input: HomeworkFsrsBuilderInput,
): ReviewCardSyncInput[] {
  const seen = new Set<string>();
  const cards: ReviewCardSyncInput[] = [];
  const feedbackHint = scrubSensitiveText(input.feedback ?? '')
    .trim()
    .slice(0, 400);

  for (const rawTag of input.errorTags) {
    const cleanTag = scrubSensitiveText(rawTag).replace(/\s+/g, ' ').trim().slice(0, 180);
    if (!cleanTag) continue;
    const dedupeKey = cleanTag.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    cards.push({
      enrollment_id: input.enrollmentId,
      student_id: input.studentId,
      source_type: 'homework_error',
      source_id: deterministicUuid(`homework-error:${input.submissionId}:${dedupeKey}`),
      skill: input.skill,
      category: inferErrorCategoryFromTag(cleanTag),
      prompt_front: `Ôn tập lỗi bài tập về nhà (${input.skill}): ${cleanTag}`,
      answer_back: feedbackHint
        ? `${cleanTag} — ${feedbackHint}`
        : `Chú ý khắc phục lỗi "${cleanTag}" trong bài tập tiếp theo.`,
      example_sentence: null,
      learning_plan_item_id: input.learningPlanItemId ?? null,
      now: input.now,
    });
    if (cards.length >= 6) break;
  }

  return cards;
}

/**
 * Pure helper blending a reviewed homework percentage score & error tags into
 * PCE `curriculum_frameworks.learner_profile_json` using EMA (default alpha = 0.25).
 */
export function mergeHomeworkIntoPceLearnerProfile(
  existingProfile: Record<string, unknown> | null,
  update: {
    skill: Skill;
    scorePct: number;
    errorTags?: readonly string[] | undefined;
  },
  alpha = 0.25,
): Record<string, unknown> {
  const safeAlpha = Math.max(0.05, Math.min(0.95, alpha));
  const clampedPct = Math.max(0, Math.min(100, update.scorePct));
  const base = existingProfile && typeof existingProfile === 'object' ? { ...existingProfile } : {};
  const rawSkillScores =
    base['skill_scores'] &&
    typeof base['skill_scores'] === 'object' &&
    !Array.isArray(base['skill_scores'])
      ? { ...(base['skill_scores'] as Record<string, unknown>) }
      : {};

  const existingVal = rawSkillScores[update.skill];
  if (typeof existingVal === 'number' && Number.isFinite(existingVal)) {
    rawSkillScores[update.skill] =
      Math.round(((1 - safeAlpha) * existingVal + safeAlpha * clampedPct) * 100) / 100;
  } else {
    rawSkillScores[update.skill] = Math.round(clampedPct * 100) / 100;
  }

  const existingWeak = Array.isArray(base['weak_topics'])
    ? (base['weak_topics'] as unknown[])
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim().slice(0, 160))
    : [];
  const nextWeak = (update.errorTags ?? [])
    .map((t) => scrubSensitiveText(t).replace(/\s+/g, ' ').trim().slice(0, 160))
    .filter((t) => t.length > 0);
  const mergedWeak = Array.from(new Set([...nextWeak, ...existingWeak])).slice(0, 10);

  return {
    ...base,
    skill_scores: rawSkillScores,
    weak_topics: mergedWeak,
  };
}

export interface SubmissionReviewedProgressSyncInput {
  submissionId: string;
  assignmentId: string;
  enrollmentId: string;
  studentId: string;
  score: number;
  maxScore?: number | undefined;
  feedback?: string | null | undefined;
  errorTags?: readonly string[] | undefined;
  reviewedBy?: string | null | undefined;
  now?: Date | undefined;
  recordAutoGoalEvidence?: boolean | undefined;
}

export interface SubmissionReviewedProgressSyncResult {
  signalRecorded: boolean;
  goalEvidenceRecorded: number;
  pceProfileUpdated: boolean;
  fsrsCardsCreated: number;
  scorePct: number;
}

/**
 * M-P1-12 (`PRG-04`) Closed-Loop Homework Review Sync Hook.
 * Intended to be called inside `POST /api/v1/submissions/:id/reviews`:
 * 1. Persists `homework_progress_signals` for Knowledge Graph mastery signals.
 * 2. Records idempotent `learning_goal_evidence` rows for goals linked to the assignment.
 * 3. Blends normalized score & error tags into PCE `curriculum_frameworks.learner_profile_json` (EMA).
 * 4. Creates deterministic FSRS `homework_error` review cards from flagged `errorTags`.
 */
export async function onSubmissionReviewedProgressSync(
  client: SqlClient,
  input: SubmissionReviewedProgressSyncInput,
): Promise<SubmissionReviewedProgressSyncResult> {
  const now = input.now ?? new Date();
  const safeMax =
    typeof input.maxScore === 'number' && Number.isFinite(input.maxScore) && input.maxScore > 0
      ? input.maxScore
      : 100;
  const safeScore = Math.max(0, Number.isFinite(input.score) ? input.score : 0);
  const scorePct = Math.round(Math.max(0, Math.min(100, (safeScore / safeMax) * 100)) * 100) / 100;

  const assignmentRow = (
    await client.query<{
      focus_skill: string | null;
      teacher_id: string | null;
      title: string | null;
    }>('SELECT focus_skill, teacher_id, title FROM assignments WHERE id = $1 LIMIT 1', [
      input.assignmentId,
    ])
  ).rows[0];

  const skill = normalizeSkill(assignmentRow?.focus_skill);
  const cleanTags = (input.errorTags ?? [])
    .map((t) => scrubSensitiveText(t).replace(/\s+/g, ' ').trim().slice(0, 160))
    .filter((t) => t.length > 0)
    .slice(0, 10);
  const cleanFeedback = scrubSensitiveText(input.feedback ?? '')
    .trim()
    .slice(0, 2000);

  // 1. Upsert structured homework mastery signal for Knowledge Graph.
  await client.query(
    `INSERT INTO homework_progress_signals (
       id, submission_id, assignment_id, enrollment_id, student_id,
       skill, score, max_score, score_pct, feedback_summary, error_tags_json, synced_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $12)
     ON CONFLICT (submission_id) DO UPDATE SET
       skill = EXCLUDED.skill,
       score = EXCLUDED.score,
       max_score = EXCLUDED.max_score,
       score_pct = EXCLUDED.score_pct,
       feedback_summary = EXCLUDED.feedback_summary,
       error_tags_json = EXCLUDED.error_tags_json,
       updated_at = EXCLUDED.updated_at`,
    [
      randomUUID(),
      input.submissionId,
      input.assignmentId,
      input.enrollmentId,
      input.studentId,
      skill,
      safeScore,
      safeMax,
      scorePct,
      cleanFeedback,
      JSON.stringify(cleanTags),
      now,
    ],
  );

  // 2. Record idempotent learning_goal_evidence for goals linked to this assignment.
  let goalEvidenceRecorded = 0;
  const linkedGoals = (
    await client.query<{ item_id: string }>(
      'SELECT item_id FROM assignment_learning_goals WHERE assignment_id = $1',
      [input.assignmentId],
    )
  ).rows;
  const firstGoalItemId = linkedGoals[0]?.item_id ?? null;

  if (linkedGoals.length > 0 && input.recordAutoGoalEvidence !== false) {
    const subRow = (
      await client.query<{ version: number }>('SELECT version FROM submissions WHERE id = $1', [
        input.submissionId,
      ])
    ).rows[0];
    const sourceVersion = Math.max(1, Number(subRow?.version ?? 1));
    const recorderId = await resolveTeacherProfileId(
      client,
      [input.reviewedBy, assignmentRow?.teacher_id],
      input.enrollmentId,
    );
    if (recorderId) {
      const attainment: AttainmentLevel =
        scorePct >= 80 ? 'independent' : scorePct >= 60 ? 'with_support' : 'needs_practice';
      const excerpt = (
        cleanFeedback || `Bài tập "${assignmentRow?.title ?? 'BTVN'}": ${scorePct}%`
      ).slice(0, 5000);
      const comment = `Tự động ghi nhận từ bài tập đã chấm (${Math.round(scorePct)}/100).`;
      for (const goal of linkedGoals) {
        const res = await client.query(
          `INSERT INTO learning_goal_evidence (
             id, item_id, lesson_id, submission_id, assessment_id,
             source_version, source_excerpt, source_score, attainment, comment, recorded_by, created_at
           ) VALUES ($1, $2, NULL, $3, NULL, $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (item_id, submission_id, source_version) WHERE submission_id IS NOT NULL DO NOTHING`,
          [
            randomUUID(),
            goal.item_id,
            input.submissionId,
            sourceVersion,
            excerpt,
            scorePct,
            attainment,
            comment,
            recorderId,
            now,
          ],
        );
        if ((res.rowCount ?? 0) > 0) {
          goalEvidenceRecorded += 1;
        }
      }
    }
  }

  // 3. EMA update on PCE curriculum_frameworks.learner_profile_json.
  let pceProfileUpdated = false;
  const fwRow = (
    await client.query<{ id: string; learner_profile_json: Record<string, unknown> | null }>(
      `SELECT id, learner_profile_json
       FROM curriculum_frameworks
       WHERE (enrollment_id = $1 OR student_id = $2)
         AND status <> 'superseded'
       ORDER BY CASE WHEN enrollment_id = $1 THEN 0 ELSE 1 END, created_at DESC, id DESC
       LIMIT 1`,
      [input.enrollmentId, input.studentId],
    )
  ).rows[0];

  if (fwRow) {
    const mergedProfile = mergeHomeworkIntoPceLearnerProfile(fwRow.learner_profile_json, {
      skill,
      scorePct,
      errorTags: cleanTags,
    });
    await client.query(
      `UPDATE curriculum_frameworks
       SET learner_profile_json = $2::jsonb,
           updated_at = $3
       WHERE id = $1`,
      [fwRow.id, JSON.stringify(mergedProfile), now],
    );
    pceProfileUpdated = true;
  }

  // 4. Generate deterministic FSRS review cards from flagged homework error items.
  const reviewCards = buildHomeworkFsrsReviewCards({
    submissionId: input.submissionId,
    enrollmentId: input.enrollmentId,
    studentId: input.studentId,
    skill,
    feedback: cleanFeedback,
    errorTags: cleanTags,
    learningPlanItemId: firstGoalItemId,
    now,
  });
  if (reviewCards.length > 0) {
    await batchUpsertReviewCards(client, reviewCards);
  }

  return {
    signalRecorded: true,
    goalEvidenceRecorded,
    pceProfileUpdated,
    fsrsCardsCreated: reviewCards.length,
    scorePct,
  };
}

export interface ContentFitCalibrationInput {
  enrollmentId: string;
  lessonId: string;
  contentFit: number;
  now?: Date | undefined;
}

export interface ContentFitCalibrationResult extends ContentFitCalibrationState {
  frameworkId: string | null;
  frameworkUpdated: boolean;
}

/**
 * M-P3-08 (`PRG-10`) Content-Fit PCE Difficulty Calibration Hook.
 * Intended to be called inside/after `POST /api/v1/lessons/:id/feedback` with `content_fit` (1..5).
 */
export async function applyContentFitCalibration(
  client: SqlClient,
  input: ContentFitCalibrationInput,
): Promise<ContentFitCalibrationResult> {
  if (
    typeof input.contentFit !== 'number' ||
    !Number.isInteger(input.contentFit) ||
    input.contentFit < 1 ||
    input.contentFit > 5
  ) {
    throw new AppError(422, 'INVALID_CONTENT_FIT');
  }
  const now = input.now ?? new Date();

  const fwRow = (
    await client.query<{ id: string }>(
      `SELECT id
       FROM curriculum_frameworks
       WHERE enrollment_id = $1 AND status <> 'superseded'
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [input.enrollmentId],
    )
  ).rows[0];
  const frameworkId = fwRow?.id ?? null;

  const initialCal = computeContentFitCalibration([input.contentFit]);
  await client.query(
    `INSERT INTO pce_content_fit_signals (
       id, enrollment_id, lesson_id, framework_id, content_fit,
       cefr_adjustment, scaffolding_bias, pace_signal, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
     ON CONFLICT (enrollment_id, lesson_id) DO UPDATE SET
       framework_id = COALESCE(EXCLUDED.framework_id, pce_content_fit_signals.framework_id),
       content_fit = EXCLUDED.content_fit,
       updated_at = EXCLUDED.updated_at`,
    [
      randomUUID(),
      input.enrollmentId,
      input.lessonId,
      frameworkId,
      input.contentFit,
      initialCal.cefr_adjustment,
      initialCal.scaffolding_bias,
      initialCal.pace_signal,
      now,
    ],
  );

  const recentRows = (
    await client.query<{ content_fit: number }>(
      `SELECT content_fit FROM pce_content_fit_signals
       WHERE enrollment_id = $1
       ORDER BY updated_at DESC, created_at DESC
       LIMIT 5`,
      [input.enrollmentId],
    )
  ).rows;
  const ratings =
    recentRows.length > 0 ? recentRows.map((r) => Number(r.content_fit)) : [input.contentFit];
  const calibration = computeContentFitCalibration(ratings);

  await client.query(
    `UPDATE pce_content_fit_signals
     SET cefr_adjustment = $3,
         scaffolding_bias = $4,
         pace_signal = $5,
         updated_at = $6
     WHERE enrollment_id = $1 AND lesson_id = $2`,
    [
      input.enrollmentId,
      input.lessonId,
      calibration.cefr_adjustment,
      calibration.scaffolding_bias,
      calibration.pace_signal,
      now,
    ],
  );

  let frameworkUpdated = false;
  if (frameworkId) {
    const payload = {
      ...calibration,
      last_lesson_id: input.lessonId,
      updated_at: now.toISOString(),
    };
    await client.query(
      `UPDATE curriculum_frameworks
       SET difficulty_calibration_json = $2::jsonb,
           updated_at = $3
       WHERE id = $1`,
      [frameworkId, JSON.stringify(payload), now],
    );
    frameworkUpdated = true;
  }

  return {
    ...calibration,
    frameworkId,
    frameworkUpdated,
  };
}
