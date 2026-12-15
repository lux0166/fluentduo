import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DatabaseError } from 'pg';
import type { SqlClient } from '../../../shared/database/database';
import type { OnboardingPolicy, OnboardingStatus } from '../../academics/onboarding.policy';
import { ENROLLMENT_COLUMNS, ONBOARDING_STATUS_SQL } from '../../academics/academics.public';
import type { RubricCriterion, RubricMetadata, Skill } from '../../learning/learning.public';
import type { StageRow } from '../../learning/domain/stage-model';
import type { AiProviderName } from '../ai.dto';
import type {
  DifficultyBand,
  PracticeAttemptStatus,
  PracticeErrorCategory,
  PracticeFeedbackPayload,
  PracticeGradingMode,
  PracticeMode,
  PracticeSessionStatus,
  PracticeSkill,
  PracticeSubmissionPayload,
  ReviewCardRating,
  ReviewCardRecallMode,
  ReviewCardSort,
  ReviewCardSourceType,
  ReviewCardStatus,
  ReviewCardSummaryView,
  StudyActivityCountsByKind,
  StudyActivityKind,
} from '../ai-practice.dto';
import {
  emptyStudyActivityCounts,
  type RawInProgressExamAttempt,
  type RawInProgressPracticeSession,
  type RawStudyActivityRecord,
} from '../domain/study-loop-policy';
import type {
  SentenceDrillGoalSource,
  SentenceDrillLessonErrorSource,
  SentenceDrillReviewCardSource,
} from '../domain/sentence-drill-policy';
import type { FsrsState } from '../domain/fsrs-policy';
import {
  buildObjectiveAttemptErrorsForReviewCards,
  deterministicAttemptErrorSourceId,
} from '../domain/practice-policy';
import {
  batchUpsertReviewCards as upsertReviewCardsBatch,
  collectUnsyncedLessonNoteReviewCards,
} from './review-card-sync';

export interface EnrollmentPracticeRow {
  id: string;
  student_id: string;
  mentor_id: string;
  course_id: string;
  course_title_snapshot: string;
  course_code: string;
  status: 'active' | 'paused' | 'closed';
  onboarding_policy_snapshot: OnboardingPolicy;
  onboarding_status: OnboardingStatus;
  target_description: string;
}

export interface PracticeSessionRow {
  id: string;
  enrollment_id: string;
  student_id: string;
  skill: Skill;
  mode: PracticeMode;
  rubric_version: string;
  topic_title: string;
  focus_goal_id: string | null;
  source_lesson_error_id: string | null;
  source_takeaway_id: string | null;
  difficulty_band: DifficultyBand;
  prompt_payload: unknown;
  status: PracticeSessionStatus;
  provider_name: AiProviderName;
  model_name: string;
  prompt_version: string;
  source_context_hash: string;
  error_code: string | null;
  version: number;
  created_at: string;
  expires_at: string | null;
}

export interface PracticeAttemptRow {
  id: string;
  session_id: string;
  attempt_number: number;
  submission_payload: PracticeSubmissionPayload;
  transcript_text: string | null;
  ai_feedback_payload: PracticeFeedbackPayload | null;
  rubric_version: string | null;
  criteria_evaluated: string[] | null;
  criteria_omitted: string[] | null;
  overall_band_estimate: number | null;
  grading_mode: PracticeGradingMode;
  status: PracticeAttemptStatus;
  provider_name: string | null;
  model_name: string | null;
  error_code: string | null;
  retry_count: number;
  created_at: string;
  completed_at: string | null;
}

export interface PracticeAttemptAudioRow {
  attempt_id: string;
  mime_type: string;
  audio_bytes: Buffer;
  duration_seconds: number;
  audio_sha256: string;
  created_at: string;
}

export interface PracticeListeningAudioRow {
  session_id: string;
  mime_type: 'audio/wav';
  audio_bytes: Buffer;
  duration_seconds: number;
  provider_name: AiProviderName;
  model_name: string;
  created_at: string;
}

export interface ReviewCardUpsertInput {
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

export interface ReviewCardRow {
  id: string;
  enrollment_id: string;
  student_id: string;
  source_type: ReviewCardSourceType;
  source_id: string;
  skill: Skill;
  category: PracticeErrorCategory;
  prompt_front: string;
  answer_back: string;
  example_sentence: string | null;
  learning_plan_item_id: string | null;
  deck_name?: string | null;
  leitner_box: number;
  due_at: string;
  last_reviewed_at: string | null;
  repetitions: number;
  lapses: number;
  status: ReviewCardStatus;
  fsrs_state: FsrsState;
  fsrs_stability: number;
  fsrs_difficulty: number;
  fsrs_elapsed_days: number;
  fsrs_scheduled_days: number;
  fsrs_step: number;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface TeacherVocabCardRow {
  id: string;
  enrollment_id: string;
  student_id: string;
  source_type: 'teacher_pushed';
  source_lesson_id: string;
  created_by: string;
  skill: Skill;
  category: PracticeErrorCategory;
  prompt_front: string;
  answer_back: string;
  example_sentence: string | null;
  learning_plan_item_id: string | null;
  leitner_box: number;
  due_at: string;
  status: ReviewCardStatus;
  version: number;
  created_at: string;
}

const TS = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${alias}`;

const SESSION_COLUMNS = `s.id,s.enrollment_id,s.student_id,s.skill,s.mode,s.rubric_version,s.topic_title,s.focus_goal_id,s.source_lesson_error_id,s.source_takeaway_id,s.difficulty_band,s.prompt_payload,s.status,s.provider_name,s.model_name,s.prompt_version,s.source_context_hash,s.error_code,s.version,${TS('s.created_at', 'created_at')},${TS('s.expires_at', 'expires_at')}`;

const ATTEMPT_COLUMNS = `a.id,a.session_id,a.attempt_number,a.submission_payload,a.transcript_text,a.ai_feedback_payload,a.rubric_version,a.criteria_evaluated,a.criteria_omitted,a.overall_band_estimate::float8 AS overall_band_estimate,a.grading_mode,a.status,a.provider_name,a.model_name,a.error_code,a.retry_count,${TS('a.created_at', 'created_at')},${TS('a.completed_at', 'completed_at')}`;

const REVIEW_CARD_COLUMNS = `c.id,c.enrollment_id,c.student_id,c.source_type,c.source_id,c.skill,c.category,c.prompt_front,c.answer_back,c.example_sentence,c.learning_plan_item_id,c.deck_name,c.leitner_box,${TS('c.due_at', 'due_at')},${TS('c.last_reviewed_at', 'last_reviewed_at')},c.repetitions,c.lapses,c.status,c.fsrs_state,c.fsrs_stability::float8 AS fsrs_stability,c.fsrs_difficulty::float8 AS fsrs_difficulty,c.fsrs_elapsed_days,c.fsrs_scheduled_days,c.fsrs_step,c.version,${TS('c.created_at', 'created_at')},${TS('c.updated_at', 'updated_at')}`;

const TEACHER_VOCAB_CARD_COLUMNS = `c.id,c.enrollment_id,c.student_id,c.source_type,c.source_lesson_id,c.created_by,c.skill,c.category,c.prompt_front,c.answer_back,c.example_sentence,c.learning_plan_item_id,c.leitner_box,${TS('c.due_at', 'due_at')},c.status,c.version,${TS('c.created_at', 'created_at')}`;

@Injectable()
export class AiPracticeRepository {
  async findEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    lockMode: 'none' | 'share' | 'update' = 'none',
  ): Promise<EnrollmentPracticeRow | null> {
    if (lockMode === 'update') {
      const locked = await sql.query<{ id: string }>(
        'SELECT id FROM enrollments WHERE id=$1 FOR UPDATE',
        [enrollmentId],
      );
      if (!locked.rowCount) return null;
    } else if (lockMode === 'share') {
      const locked = await sql.query<{ id: string }>(
        'SELECT id FROM enrollments WHERE id=$1 FOR SHARE',
        [enrollmentId],
      );
      if (!locked.rowCount) return null;
    }

    const row = (
      await sql.query<EnrollmentPracticeRow>(
        `SELECT ${ENROLLMENT_COLUMNS},
                c.code AS course_code,
                (${ONBOARDING_STATUS_SQL}) AS onboarding_status,
                COALESCE(sp.target_description,'') AS target_description
         FROM enrollments e
         JOIN courses c ON c.id=e.course_id
         LEFT JOIN student_profiles sp ON sp.user_id=e.student_id
         WHERE e.id=$1`,
        [enrollmentId],
      )
    ).rows[0];
    return row ?? null;
  }

  async findAiConsent(
    sql: SqlClient,
    enrollmentId: string,
    lockMode: 'none' | 'share' | 'update' = 'none',
  ): Promise<{ allowed: boolean; version: number } | null> {
    const lock = lockMode === 'update' ? ' FOR UPDATE' : lockMode === 'share' ? ' FOR SHARE' : '';
    return (
      (
        await sql.query<{ allowed: boolean; version: number }>(
          `SELECT allowed,version FROM ai_consents WHERE enrollment_id=$1${lock}`,
          [enrollmentId],
        )
      ).rows[0] ?? null
    );
  }

  async lockStudentQuotaScope(sql: SqlClient, studentId: string): Promise<void> {
    await sql.query('SELECT user_id FROM student_profiles WHERE user_id=$1 FOR UPDATE', [
      studentId,
    ]);
  }

  async countStudentSessionsSince(
    sql: SqlClient,
    studentId: string,
    sinceIso: string,
  ): Promise<number> {
    const row = (
      await sql.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM ai_practice_sessions WHERE student_id=$1 AND created_at>=$2::timestamptz',
        [studentId, sinceIso],
      )
    ).rows[0];
    return row?.count ?? 0;
  }

  async countStudentConversationsSince(
    sql: SqlClient,
    studentId: string,
    sinceIso: string,
  ): Promise<number> {
    const row = (
      await sql.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM ai_practice_conversations WHERE student_id=$1 AND created_at>=$2::timestamptz',
        [studentId, sinceIso],
      )
    ).rows[0];
    return row?.count ?? 0;
  }

  async countDueReviewCards(
    sql: SqlClient,
    enrollmentId: string,
    studentId: string,
    asOfIso: string,
  ): Promise<number> {
    const existingRow = (
      await sql.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM ai_practice_review_cards
         WHERE enrollment_id=$1 AND student_id=$2 AND status='active' AND due_at<=$3::timestamptz`,
        [enrollmentId, studentId, asOfIso],
      )
    ).rows[0];

    const unsyncedLessonErrorsRow = (
      await sql.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM lesson_error_items ei
         JOIN lesson_notes ln ON ln.lesson_id=ei.lesson_id
         JOIN lessons l ON l.id=ln.lesson_id
         WHERE l.enrollment_id=$1
           AND NOT EXISTS (
             SELECT 1 FROM ai_practice_review_cards c
             WHERE c.enrollment_id=$1 AND c.source_type='lesson_error' AND c.source_id=ei.id
           )`,
        [enrollmentId],
      )
    ).rows[0];

    const unsyncedTakeawaysRow = (
      await sql.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM lesson_takeaways lt
         JOIN lesson_notes ln ON ln.lesson_id=lt.lesson_id
         JOIN lessons l ON l.id=ln.lesson_id
         WHERE l.enrollment_id=$1
           AND NOT EXISTS (
             SELECT 1 FROM ai_practice_review_cards c
             WHERE c.enrollment_id=$1 AND c.source_type='lesson_takeaway' AND c.source_id=lt.id
           )`,
        [enrollmentId],
      )
    ).rows[0];

    return (
      (existingRow?.count ?? 0) +
      (unsyncedLessonErrorsRow?.count ?? 0) +
      (unsyncedTakeawaysRow?.count ?? 0)
    );
  }

  async upsertReviewCard(sql: SqlClient, data: ReviewCardUpsertInput): Promise<void> {
    await this.batchUpsertReviewCards(sql, [data]);
  }

  async batchUpsertReviewCards(
    sql: SqlClient,
    items: readonly ReviewCardUpsertInput[],
  ): Promise<void> {
    await upsertReviewCardsBatch(sql, items);
  }

  async upsertAttemptErrorReviewCards(
    sql: SqlClient,
    data: {
      enrollment_id: string;
      student_id: string;
      skill: Skill;
      attempt_id: string;
      learning_plan_item_id?: string | null | undefined;
      errors: ReadonlyArray<{
        category: PracticeErrorCategory;
        quote: string;
        correction: string;
        explanation: string;
      }>;
      now: Date;
    },
  ): Promise<void> {
    const batch: ReviewCardUpsertInput[] = [];
    for (let i = 0; i < data.errors.length; i++) {
      const err = data.errors[i];
      if (!err) continue;
      batch.push({
        enrollment_id: data.enrollment_id,
        student_id: data.student_id,
        source_type: 'ai_practice_error',
        source_id: deterministicAttemptErrorSourceId(data.attempt_id, i),
        skill: data.skill,
        category: err.category,
        prompt_front: `Khắc phục lỗi tự luyện: "${err.quote}"`,
        answer_back: `${err.correction} — ${err.explanation}`,
        example_sentence: err.correction,
        learning_plan_item_id: data.learning_plan_item_id ?? null,
        now: data.now,
      });
    }
    await this.batchUpsertReviewCards(sql, batch);
  }

  async syncEnrollmentReviewCards(
    sql: SqlClient,
    enrollmentId: string,
    studentId: string,
    now: Date,
  ): Promise<void> {
    const batch: ReviewCardUpsertInput[] = await collectUnsyncedLessonNoteReviewCards(
      sql,
      enrollmentId,
      studentId,
      now,
    );

    const attemptRows = (
      await sql.query<{
        attempt_id: string;
        skill: Skill;
        focus_goal_id: string | null;
        session_status: PracticeSessionStatus;
        session_attempt_rank: number;
        prompt_payload: unknown;
        ai_feedback_payload: PracticeFeedbackPayload | null;
      }>(
        `SELECT a.id AS attempt_id,
                s.skill,
                s.focus_goal_id,
                s.status AS session_status,
                ROW_NUMBER() OVER (
                  PARTITION BY a.session_id
                  ORDER BY a.attempt_number DESC, a.id DESC
                )::int AS session_attempt_rank,
                s.prompt_payload,
                a.ai_feedback_payload
         FROM ai_practice_attempts a
         JOIN ai_practice_sessions s ON s.id=a.session_id
         WHERE s.enrollment_id=$1 AND s.student_id=$2 AND a.status='succeeded' AND a.ai_feedback_payload IS NOT NULL
         ORDER BY a.created_at DESC,a.id DESC
         LIMIT 50`,
        [enrollmentId, studentId],
      )
    ).rows;

    for (const att of attemptRows) {
      const fb = att.ai_feedback_payload;
      if (!fb) continue;
      if (fb.kind === 'writing_feedback' || fb.kind === 'speaking_feedback') {
        for (let i = 0; i < fb.errors.length; i++) {
          const err = fb.errors[i];
          if (!err) continue;
          batch.push({
            enrollment_id: enrollmentId,
            student_id: studentId,
            source_type: 'ai_practice_error',
            source_id: deterministicAttemptErrorSourceId(att.attempt_id, i),
            skill: att.skill,
            category: err.category,
            prompt_front: `Khắc phục lỗi tự luyện: "${err.quote}"`,
            answer_back: `${err.correction} — ${err.explanation}`,
            example_sentence: err.correction,
            learning_plan_item_id: att.focus_goal_id,
            now,
          });
        }
      } else if (
        (fb.kind === 'reading_feedback' || fb.kind === 'listening_feedback') &&
        att.session_status === 'completed' &&
        att.session_attempt_rank === 1
      ) {
        const objectiveErrors = buildObjectiveAttemptErrorsForReviewCards(att.prompt_payload, fb);
        for (let i = 0; i < objectiveErrors.length; i++) {
          const err = objectiveErrors[i];
          if (!err) continue;
          batch.push({
            enrollment_id: enrollmentId,
            student_id: studentId,
            source_type: 'ai_practice_error',
            source_id: deterministicAttemptErrorSourceId(att.attempt_id, i),
            skill: att.skill,
            category: err.category,
            prompt_front: `Khắc phục lỗi tự luyện: "${err.quote}"`,
            answer_back: `${err.correction} — ${err.explanation}`,
            example_sentence: err.correction,
            learning_plan_item_id: att.focus_goal_id,
            now,
          });
        }
      }
    }

    await this.batchUpsertReviewCards(sql, batch);
  }

  async listReviewCards(
    sql: SqlClient,
    filter: {
      enrollment_id: string;
      student_id: string;
      status?: ReviewCardStatus | undefined;
      skill?: Skill | undefined;
      source_type?: ReviewCardSourceType | undefined;
      learning_plan_item_id?: string | undefined;
      deck_name?: string | undefined;
      q?: string | undefined;
      due_only?: boolean | undefined;
      as_of_iso: string;
      sort: ReviewCardSort;
    },
    limit: number,
    afterCursor: { id: string; created_at: string } | null,
  ): Promise<ReviewCardRow[]> {
    const cursorClause =
      filter.sort === 'due_asc'
        ? 'AND ($10::timestamptz IS NULL OR (c.due_at,c.id)>($10::timestamptz,$11::uuid))'
        : 'AND ($10::timestamptz IS NULL OR (c.created_at,c.id)<($10::timestamptz,$11::uuid))';
    const orderClause =
      filter.sort === 'due_asc'
        ? 'ORDER BY c.due_at ASC,c.id ASC'
        : 'ORDER BY c.created_at DESC,c.id DESC';
    const searchPattern = filter.q
      ? `%${filter.q.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
      : null;
    return (
      await sql.query<ReviewCardRow>(
        `SELECT ${REVIEW_CARD_COLUMNS}
         FROM ai_practice_review_cards c
         WHERE c.enrollment_id=$1 AND c.student_id=$2
           AND ($3::text IS NULL OR c.status=$3)
           AND ($4::text IS NULL OR c.skill=$4)
           AND (NOT $5::boolean OR (c.status='active' AND c.due_at<=$6::timestamptz))
           AND ($7::text IS NULL OR c.source_type=$7)
           AND ($8::uuid IS NULL OR c.learning_plan_item_id=$8)
           AND (
             $9::text IS NULL
             OR c.prompt_front ILIKE $9 ESCAPE '\\'
             OR c.answer_back ILIKE $9 ESCAPE '\\'
             OR COALESCE(c.example_sentence,'') ILIKE $9 ESCAPE '\\'
           )
           AND ($13::text IS NULL OR LOWER(c.deck_name)=LOWER($13))
           ${cursorClause}
         ${orderClause}
         LIMIT $12`,
        [
          filter.enrollment_id,
          filter.student_id,
          filter.status ?? null,
          filter.skill ?? null,
          Boolean(filter.due_only),
          filter.as_of_iso,
          filter.source_type ?? null,
          filter.learning_plan_item_id ?? null,
          searchPattern,
          afterCursor?.created_at ?? null,
          afterCursor?.id ?? null,
          limit,
          filter.deck_name ?? null,
        ],
      )
    ).rows;
  }

  async getReviewCardSummary(
    sql: SqlClient,
    enrollmentId: string,
    studentId: string,
    asOfIso: string,
  ): Promise<ReviewCardSummaryView> {
    const row = (
      await sql.query<{
        due_count: number;
        active_count: number;
        mastered_count: number;
        archived_count: number;
        long_term_mastered_count: number;
        active_learning_count: number;
        box_1: number;
        box_2: number;
        box_3: number;
        box_4: number;
        box_5: number;
        new_count: number;
        learning_count: number;
        review_count: number;
        relearning_count: number;
      }>(
        `SELECT
           COUNT(*) FILTER (WHERE status='active' AND due_at<=$3::timestamptz)::int AS due_count,
           COUNT(*) FILTER (WHERE status='active')::int AS active_count,
           COUNT(*) FILTER (WHERE status='mastered')::int AS mastered_count,
           COUNT(*) FILTER (WHERE status='archived')::int AS archived_count,
           COUNT(*) FILTER (WHERE status<>'archived' AND fsrs_stability>=21)::int AS long_term_mastered_count,
           COUNT(*) FILTER (WHERE status='active' AND fsrs_stability<21)::int AS active_learning_count,
           COUNT(*) FILTER (WHERE status='active' AND leitner_box=1)::int AS box_1,
           COUNT(*) FILTER (WHERE status='active' AND leitner_box=2)::int AS box_2,
           COUNT(*) FILTER (WHERE status='active' AND leitner_box=3)::int AS box_3,
           COUNT(*) FILTER (WHERE status='active' AND leitner_box=4)::int AS box_4,
           COUNT(*) FILTER (WHERE status IN ('active','mastered') AND leitner_box=5)::int AS box_5,
           COUNT(*) FILTER (WHERE status!='archived' AND fsrs_state='new')::int AS new_count,
           COUNT(*) FILTER (WHERE status!='archived' AND fsrs_state='learning')::int AS learning_count,
           COUNT(*) FILTER (WHERE status!='archived' AND fsrs_state='review')::int AS review_count,
           COUNT(*) FILTER (WHERE status!='archived' AND fsrs_state='relearning')::int AS relearning_count
         FROM ai_practice_review_cards
         WHERE enrollment_id=$1 AND student_id=$2`,
        [enrollmentId, studentId, asOfIso],
      )
    ).rows[0];

    return {
      due_count: row?.due_count ?? 0,
      active_count: row?.active_count ?? 0,
      mastered_count: row?.mastered_count ?? 0,
      archived_count: row?.archived_count ?? 0,
      long_term_mastered_count: row?.long_term_mastered_count ?? 0,
      learning_count: row?.active_learning_count ?? 0,
      box_counts: {
        box_1: row?.box_1 ?? 0,
        box_2: row?.box_2 ?? 0,
        box_3: row?.box_3 ?? 0,
        box_4: row?.box_4 ?? 0,
        box_5: row?.box_5 ?? 0,
      },
      fsrs_counts: {
        new_count: row?.new_count ?? 0,
        learning_count: row?.learning_count ?? 0,
        review_count: row?.review_count ?? 0,
        relearning_count: row?.relearning_count ?? 0,
      },
    };
  }

  async findReviewCardById(
    sql: SqlClient,
    cardId: string,
    lockMode: 'none' | 'update' = 'none',
  ): Promise<ReviewCardRow | null> {
    const lockClause = lockMode === 'update' ? ' FOR UPDATE' : '';
    return (
      (
        await sql.query<ReviewCardRow>(
          `SELECT ${REVIEW_CARD_COLUMNS} FROM ai_practice_review_cards c WHERE c.id=$1${lockClause}`,
          [cardId],
        )
      ).rows[0] ?? null
    );
  }

  async updateReviewCardAfterReview(
    sql: SqlClient,
    cardId: string,
    data: {
      leitner_box: number;
      due_at: Date;
      last_reviewed_at: Date;
      repetitions: number;
      lapses: number;
      status: ReviewCardStatus;
      fsrs_state: FsrsState;
      fsrs_stability: number;
      fsrs_difficulty: number;
      fsrs_elapsed_days: number;
      fsrs_scheduled_days: number;
      fsrs_step: number;
    },
  ): Promise<ReviewCardRow> {
    await sql.query(
      `UPDATE ai_practice_review_cards
       SET leitner_box=$2,due_at=$3,last_reviewed_at=$4,repetitions=$5,lapses=$6,status=$7,
           fsrs_state=$8,fsrs_stability=$9,fsrs_difficulty=$10,fsrs_elapsed_days=$11,
           fsrs_scheduled_days=$12,fsrs_step=$13,version=version+1,updated_at=$4
       WHERE id=$1`,
      [
        cardId,
        data.leitner_box,
        data.due_at,
        data.last_reviewed_at,
        data.repetitions,
        data.lapses,
        data.status,
        data.fsrs_state,
        data.fsrs_stability,
        data.fsrs_difficulty,
        data.fsrs_elapsed_days,
        data.fsrs_scheduled_days,
        data.fsrs_step,
      ],
    );

    const updated = await this.findReviewCardById(sql, cardId);
    if (!updated) throw new Error('Updated ai_practice_review_card missing');
    return updated;
  }

  async countLearnerSavedCards(
    sql: SqlClient,
    enrollmentId: string,
    studentId: string,
  ): Promise<number> {
    const row = (
      await sql.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM ai_practice_review_cards
         WHERE enrollment_id=$1 AND student_id=$2 AND source_type='learner_saved'`,
        [enrollmentId, studentId],
      )
    ).rows[0];
    return row?.count ?? 0;
  }

  async insertLearnerReviewCard(
    sql: SqlClient,
    data: {
      id: string;
      enrollment_id: string;
      student_id: string;
      skill: Skill;
      category: PracticeErrorCategory;
      prompt_front: string;
      answer_back: string;
      example_sentence: string | null;
      learning_plan_item_id: string | null;
      deck_name?: string | null | undefined;
      now: Date;
    },
  ): Promise<ReviewCardRow> {
    await sql.query(
      `INSERT INTO ai_practice_review_cards (
         id,enrollment_id,student_id,source_type,source_id,skill,category,
         prompt_front,answer_back,example_sentence,learning_plan_item_id,deck_name,
         leitner_box,due_at,repetitions,lapses,status,version,created_at,updated_at
       ) VALUES ($1,$2,$3,'learner_saved',$1,$4,$5,$6,$7,$8,$9,$11,1,$10,0,0,'active',1,$10,$10)`,
      [
        data.id,
        data.enrollment_id,
        data.student_id,
        data.skill,
        data.category,
        data.prompt_front,
        data.answer_back,
        data.example_sentence,
        data.learning_plan_item_id,
        data.now,
        data.deck_name ?? null,
      ],
    );
    const created = await this.findReviewCardById(sql, data.id);
    if (!created) throw new Error('Inserted learner review card missing');
    return created;
  }

  async updateReviewCardContentOrStatus(
    sql: SqlClient,
    cardId: string,
    data: {
      prompt_front?: string | undefined;
      answer_back?: string | undefined;
      has_example_sentence: boolean;
      example_sentence: string | null;
      skill?: Skill | undefined;
      category?: PracticeErrorCategory | undefined;
      has_learning_plan_item_id: boolean;
      learning_plan_item_id: string | null;
      has_deck_name: boolean;
      deck_name: string | null;
      status?: 'active' | 'archived' | undefined;
      restore_due_at: Date | null;
      now: Date;
    },
  ): Promise<ReviewCardRow> {
    await sql.query(
      `UPDATE ai_practice_review_cards
       SET prompt_front=COALESCE($2,prompt_front),
           answer_back=COALESCE($3,answer_back),
           example_sentence=CASE WHEN $4 THEN $5 ELSE example_sentence END,
           skill=COALESCE($6,skill),
           category=COALESCE($7,category),
           learning_plan_item_id=CASE WHEN $8 THEN $9 ELSE learning_plan_item_id END,
           deck_name=CASE WHEN $13 THEN $14 ELSE deck_name END,
           status=COALESCE($10,status),
           due_at=COALESCE($11,due_at),
           version=version+1,
           updated_at=$12
       WHERE id=$1`,
      [
        cardId,
        data.prompt_front ?? null,
        data.answer_back ?? null,
        data.has_example_sentence,
        data.example_sentence,
        data.skill ?? null,
        data.category ?? null,
        data.has_learning_plan_item_id,
        data.learning_plan_item_id,
        data.status ?? null,
        data.restore_due_at,
        data.now,
        data.has_deck_name,
        data.deck_name,
      ],
    );
    const updated = await this.findReviewCardById(sql, cardId);
    if (!updated) throw new Error('Updated learner review card missing');
    return updated;
  }

  async insertReviewLog(
    sql: SqlClient,
    data: {
      id: string;
      card_id: string;
      enrollment_id: string;
      student_id: string;
      rating: ReviewCardRating;
      recall_mode: ReviewCardRecallMode;
      previous_box: number;
      next_box: number;
      interval_days: number;
      state_before: FsrsState;
      state_after: FsrsState;
      stability_before: number;
      stability_after: number;
      difficulty_before: number;
      difficulty_after: number;
      elapsed_days: number;
      scheduled_days: number;
      reviewed_at: Date;
    },
  ): Promise<void> {
    await sql.query(
      `INSERT INTO ai_practice_review_logs (
         id,card_id,enrollment_id,student_id,rating,recall_mode,
         previous_box,next_box,interval_days,
         state_before,state_after,stability_before,stability_after,
         difficulty_before,difficulty_after,elapsed_days,scheduled_days,reviewed_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [
        data.id,
        data.card_id,
        data.enrollment_id,
        data.student_id,
        data.rating,
        data.recall_mode,
        data.previous_box,
        data.next_box,
        data.interval_days,
        data.state_before,
        data.state_after,
        data.stability_before,
        data.stability_after,
        data.difficulty_before,
        data.difficulty_after,
        data.elapsed_days,
        data.scheduled_days,
        data.reviewed_at,
      ],
    );
  }

  async findLatestAssessmentContext(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<{
    rubric_version: string | null;
    scores: Array<{
      skill: Skill;
      score: number;
      scale_min: number;
      scale_max: number;
      unit_label: string;
    }>;
  }> {
    const latest = (
      await sql.query<{
        id: string;
        rubric_version: string;
        scale_min: number;
        scale_max: number;
        unit_label: string;
      }>(
        `SELECT a.id,a.rubric_version,d.scale_min::float8 AS scale_min,d.scale_max::float8 AS scale_max,d.unit_label
         FROM assessment_details a
         JOIN rubric_definitions d ON d.version=a.rubric_version
         WHERE a.enrollment_id=$1 AND a.status='published'
           AND NOT EXISTS (SELECT 1 FROM assessment_details r WHERE r.supersedes_id=a.id AND r.status='published')
         ORDER BY a.assessed_at DESC,a.id DESC LIMIT 1`,
        [enrollmentId],
      )
    ).rows[0];

    if (!latest) {
      return { rubric_version: null, scores: [] };
    }

    const scoreRows = (
      await sql.query<{ skill: Skill; score: number }>(
        'SELECT skill,score::float8 AS score FROM assessment_scores WHERE assessment_id=$1 ORDER BY skill',
        [latest.id],
      )
    ).rows;

    return {
      rubric_version: latest.rubric_version,
      scores: scoreRows.map((row) => ({
        skill: row.skill,
        score: row.score,
        scale_min: latest.scale_min,
        scale_max: latest.scale_max,
        unit_label: latest.unit_label,
      })),
    };
  }

  async findLearnerEntryProfileForCoach(
    sql: SqlClient,
    studentId: string,
    enrollmentId: string,
  ): Promise<{
    entryCefr: string | null;
    targetCefr: string | null;
    goalSummary: string | null;
    barriers: string[];
    recommendedFocus: string | null;
    preferredSkills: string[];
    diagnosticSummary: string | null;
  } | null> {
    const profileRes = await sql.query<{
      cefr_target: string | null;
      target_description: string;
      preferred_skills: string[] | null;
    }>(
      `SELECT cefr_target, target_description, preferred_skills
       FROM student_profiles
       WHERE user_id=$1
       LIMIT 1`,
      [studentId],
    );
    const fwRes = await sql.query<{
      entry_cefr: string;
      target_cefr: string;
    }>(
      `SELECT entry_cefr, target_cefr
       FROM curriculum_frameworks
       WHERE student_id=$1 AND status <> 'superseded'
       ORDER BY (enrollment_id = $2) DESC, created_at DESC, id DESC
       LIMIT 1`,
      [studentId, enrollmentId],
    );
    const sessionRes = await sql.query<{
      answers: Record<string, unknown> | null;
      ai_profile_summary: Record<string, unknown> | null;
    }>(
      `SELECT answers, ai_profile_summary
       FROM first_conversation_sessions
       WHERE student_id=$1
       LIMIT 1`,
      [studentId],
    );
    const entryAssessRes = await sql.query<{
      blueprint: string;
      listening_result: Record<string, unknown> | null;
      speaking_result: Record<string, unknown> | null;
      writing_result: Record<string, unknown> | null;
      diagnostic_result: Record<string, unknown> | null;
    }>(
      `SELECT blueprint, listening_result, speaking_result, writing_result, diagnostic_result
       FROM first_conversation_assessments
       WHERE student_id=$1
       LIMIT 1`,
      [studentId],
    );

    const profile = profileRes.rows[0] ?? null;
    const fw = fwRes.rows[0] ?? null;
    const session = sessionRes.rows[0] ?? null;
    const assess = entryAssessRes.rows[0] ?? null;

    const aiSummary =
      session?.ai_profile_summary && typeof session.ai_profile_summary === 'object'
        ? session.ai_profile_summary
        : null;
    const answers =
      session?.answers && typeof session.answers === 'object' ? session.answers : null;
    const diag =
      assess?.diagnostic_result && typeof assess.diagnostic_result === 'object'
        ? assess.diagnostic_result
        : null;

    const strOrNull = (val: unknown): string | null =>
      typeof val === 'string' && val.trim().length > 0 ? val.trim() : null;

    const entryCefr = fw?.entry_cefr ?? strOrNull(diag?.['indicative_band']) ?? null;
    const targetCefr = fw?.target_cefr ?? profile?.cefr_target ?? null;

    const goalSummary =
      strOrNull(aiSummary?.['headline']) ??
      strOrNull(profile?.target_description) ??
      strOrNull(answers?.['goal']);

    const barriers: string[] = [];
    if (Array.isArray(aiSummary?.['barriers'])) {
      for (const b of aiSummary['barriers']) {
        const s = strOrNull(b);
        if (s) barriers.push(s);
      }
    } else {
      const b = strOrNull(answers?.['barrier']);
      if (b) barriers.push(b);
    }

    const recommendedFocus = strOrNull(aiSummary?.['recommended_focus']);
    const preferredSkills = Array.isArray(profile?.preferred_skills)
      ? profile.preferred_skills.filter((s): s is string => typeof s === 'string' && s.length > 0)
      : [];

    const diagParts: string[] = [];
    if (diag) {
      const tc = Number(diag['total_correct']);
      const tq = Number(diag['total_questions']);
      const tp = Number(diag['total_percent']);
      const lc = Number(diag['listening_correct']);
      const lt = Number(diag['listening_total']);
      const rc = Number(diag['reading_correct']);
      const rt = Number(diag['reading_total']);
      const band = strOrNull(diag['indicative_band']);
      if (Number.isFinite(tc) && Number.isFinite(tq) && tq > 0) {
        diagParts.push(
          `Deep Test: ${tc}/${tq} (${Number.isFinite(tp) ? `${tp}%` : ''}${band ? `, band ${band}` : ''}, Nghe ${lc}/${lt}, Đọc ${rc}/${rt})`,
        );
      }
      if (Array.isArray(diag['priority_gaps']) && diag['priority_gaps'].length > 0) {
        const parts = diag['priority_gaps']
          .slice(0, 3)
          .map((p) => `Part ${String(p)}`)
          .join(', ');
        diagParts.push(`Lỗ hổng ưu tiên: ${parts}`);
      }
    } else if (assess) {
      const lr = assess.listening_result;
      const sr = assess.speaking_result;
      const wr = assess.writing_result;
      if (lr && typeof lr['correct'] === 'number' && typeof lr['total'] === 'number') {
        diagParts.push(`Quick Check Nghe: ${lr['correct']}/${lr['total']}`);
      }
      if (sr && typeof sr['band'] === 'string') {
        diagParts.push(`Quick Check Nói: ${sr['band']}`);
      }
      if (wr && typeof wr['band'] === 'string') {
        diagParts.push(`Viết đầu vào: ${wr['band']}`);
      }
    }

    const diagnosticSummary = diagParts.length > 0 ? diagParts.join('; ') : null;

    if (
      !entryCefr &&
      !targetCefr &&
      !goalSummary &&
      barriers.length === 0 &&
      !recommendedFocus &&
      preferredSkills.length === 0 &&
      !diagnosticSummary
    ) {
      return null;
    }

    return {
      entryCefr,
      targetCefr,
      goalSummary,
      barriers: barriers.slice(0, 3),
      recommendedFocus,
      preferredSkills: preferredSkills.slice(0, 4),
      diagnosticSummary,
    };
  }

  async findRecentCompletedWorkForCoach(
    sql: SqlClient,
    studentId: string,
    enrollmentId: string,
  ): Promise<{
    assignments: Array<{
      title: string;
      status: 'reviewed' | 'submitted' | 'revision_requested';
      score: number | null;
      feedback: string | null;
    }>;
    exams: Array<{
      title: string;
      track: string;
      cefrLevel: string;
      percentScore: number;
      sourceLabel: string | null;
      needsTeacherReview: boolean;
    }>;
    practiceSessions: Array<{
      skill: Skill;
      topicTitle: string;
      score: number | null;
    }>;
  } | null> {
    const asgRows = (
      await sql.query<{
        title: string;
        score: number | null;
        feedback: string | null;
        reviewed_at: Date | string | null;
        revision_request_id: string | null;
      }>(
        `SELECT a.title,
                s.score::float8 AS score,
                s.feedback,
                s.reviewed_at,
                s.revision_request_id
         FROM submission_details s
         JOIN assignment_details a ON a.id = s.assignment_id
         WHERE a.enrollment_id = $1
           AND s.student_id = $2
           AND s.submitted_at IS NOT NULL
         ORDER BY COALESCE(s.reviewed_at, s.submitted_at) DESC, s.id DESC
         LIMIT 3`,
        [enrollmentId, studentId],
      )
    ).rows;

    const examRows = (
      await sql.query<{
        title: string;
        exam_track: string;
        cefr_level: string;
        percent_score: number;
        source_type: string;
        ai_metadata: Record<string, unknown> | null;
        needs_teacher_review: boolean;
      }>(
        `SELECT ep.title,
                ep.exam_track,
                ep.cefr_level,
                ea.percent_score::float8 AS percent_score,
                ep.source_type,
                ep.ai_metadata,
                ea.needs_teacher_review
         FROM exam_attempts ea
         JOIN exam_papers ep ON ep.id = ea.paper_id
         WHERE ea.enrollment_id = $1
           AND ea.student_id = $2
           AND ea.status IN ('submitted', 'graded', 'expired')
         ORDER BY COALESCE(ea.submitted_at, ea.started_at) DESC, ea.id DESC
         LIMIT 3`,
        [enrollmentId, studentId],
      )
    ).rows;

    const practiceRows = (
      await sql.query<{
        skill: Skill;
        topic_title: string;
        score: number | null;
      }>(
        `SELECT ps.skill,
                ps.topic_title,
                pa.overall_band_estimate::float8 AS score
         FROM ai_practice_attempts pa
         JOIN ai_practice_sessions ps ON ps.id = pa.session_id
         WHERE ps.enrollment_id = $1
           AND ps.student_id = $2
           AND pa.status = 'succeeded'
         ORDER BY COALESCE(pa.completed_at, pa.created_at) DESC, pa.id DESC
         LIMIT 3`,
        [enrollmentId, studentId],
      )
    ).rows;

    const assignments = asgRows.map((row) => ({
      title: row.title,
      status: (row.revision_request_id
        ? 'revision_requested'
        : row.reviewed_at
          ? 'reviewed'
          : 'submitted') as 'reviewed' | 'submitted' | 'revision_requested',
      score: row.score != null && Number.isFinite(row.score) ? row.score : null,
      feedback:
        typeof row.feedback === 'string' && row.feedback.trim() ? row.feedback.trim() : null,
    }));

    const exams = examRows.map((row) => {
      const lp =
        row.ai_metadata && typeof row.ai_metadata['learning_package'] === 'object'
          ? (row.ai_metadata['learning_package'] as Record<string, unknown>)
          : null;
      const prov = typeof lp?.['provenance'] === 'string' ? lp['provenance'] : null;
      const sourceLabel =
        prov === 'retrieved' || row.source_type === 'bank'
          ? 'kho R2'
          : prov === 'hybrid'
            ? 'R2+AI'
            : prov === 'generated' || row.source_type === 'ai'
              ? 'AI'
              : 'GV';
      return {
        title: row.title,
        track: row.exam_track,
        cefrLevel: row.cefr_level,
        percentScore: Math.round(row.percent_score),
        sourceLabel,
        needsTeacherReview: Boolean(row.needs_teacher_review),
      };
    });

    const practiceSessions = practiceRows.map((row) => ({
      skill: row.skill,
      topicTitle: row.topic_title,
      score: row.score != null && Number.isFinite(row.score) ? row.score : null,
    }));

    if (assignments.length === 0 && exams.length === 0 && practiceSessions.length === 0) {
      return null;
    }

    return { assignments, exams, practiceSessions };
  }

  async findPublishedPlanSummary(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<{
    plan_id: string;
    goal: string;
    incomplete_items: Array<{ id: string; skill: Skill; objective: string }>;
  } | null> {
    const plan = (
      await sql.query<{ id: string; goal: string }>(
        `SELECT id,goal FROM learning_plans WHERE enrollment_id=$1 AND status='published' LIMIT 1`,
        [enrollmentId],
      )
    ).rows[0];
    if (!plan) return null;

    const items = (
      await sql.query<{ id: string; skill: Skill; objective: string }>(
        `SELECT i.id,i.skill,i.objective
         FROM learning_plan_items i
         LEFT JOIN learning_stage_progress sp ON sp.item_id=i.id
         WHERE i.plan_id=$1 AND COALESCE(sp.status,'not_started') <> 'completed'
         ORDER BY i.sequence_no ASC`,
        [plan.id],
      )
    ).rows;

    return {
      plan_id: plan.id,
      goal: plan.goal,
      incomplete_items: items,
    };
  }

  async findLessonErrorSignals(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<{
    errorCountBySkill: Partial<Record<Skill, number>>;
    latestError: {
      id: string;
      category: string;
      learner_expression: string;
      corrected_expression: string;
      explanation: string;
    } | null;
    latestTakeaway: {
      id: string;
      phrase: string;
      usage_note: string;
    } | null;
  }> {
    const errorRows = (
      await sql.query<{
        id: string;
        category: string;
        learner_expression: string;
        corrected_expression: string;
        explanation: string;
      }>(
        `SELECT ei.id,ei.category,ei.learner_expression,ei.corrected_expression,ei.explanation
         FROM lesson_error_items ei
         JOIN lesson_notes ln ON ln.lesson_id=ei.lesson_id
         JOIN lessons l ON l.id=ln.lesson_id
         WHERE l.enrollment_id=$1
         ORDER BY ln.updated_at DESC,ei.sequence_no ASC
         LIMIT 50`,
        [enrollmentId],
      )
    ).rows;

    const counts: Partial<Record<Skill, number>> = {};
    for (const err of errorRows) {
      const mappedSkill: Skill =
        err.category === 'pronunciation' || err.category === 'fluency' ? 'speaking' : 'writing';
      counts[mappedSkill] = (counts[mappedSkill] ?? 0) + 1;
    }

    const takeawayRow = (
      await sql.query<{ id: string; phrase: string; usage_note: string }>(
        `SELECT lt.id,lt.phrase,lt.usage_note
         FROM lesson_takeaways lt
         JOIN lesson_notes ln ON ln.lesson_id=lt.lesson_id
         JOIN lessons l ON l.id=ln.lesson_id
         WHERE l.enrollment_id=$1
         ORDER BY ln.updated_at DESC,lt.sequence_no ASC
         LIMIT 1`,
        [enrollmentId],
      )
    ).rows[0];

    return {
      errorCountBySkill: counts,
      latestError: errorRows[0] ?? null,
      latestTakeaway: takeawayRow ?? null,
    };
  }

  async findRecentPracticeSkillScores(
    sql: SqlClient,
    enrollmentId: string,
    studentId: string,
  ): Promise<
    Array<{
      skill: Skill;
      score: number;
      scale_min: number;
      scale_max: number;
      unit_label: string;
    }>
  > {
    return (
      await sql.query<{
        skill: Skill;
        score: number;
        scale_min: number;
        scale_max: number;
        unit_label: string;
      }>(
        `SELECT DISTINCT ON (s.skill)
           s.skill,
           a.overall_band_estimate::float8 AS score,
           d.scale_min::float8 AS scale_min,
           d.scale_max::float8 AS scale_max,
           d.unit_label
         FROM ai_practice_attempts a
         JOIN ai_practice_sessions s ON s.id=a.session_id
         JOIN rubric_definitions d ON d.version=COALESCE(a.rubric_version, s.rubric_version)
         WHERE s.enrollment_id=$1
           AND s.student_id=$2
           AND a.status='succeeded'
           AND a.overall_band_estimate IS NOT NULL
         ORDER BY s.skill, a.completed_at DESC NULLS LAST, a.created_at DESC, a.attempt_number DESC, a.id DESC`,
        [enrollmentId, studentId],
      )
    ).rows;
  }

  async expireStaleSessions(sql: SqlClient, now: Date): Promise<number> {
    const expired = await sql.query<{ id: string }>(
      `UPDATE ai_practice_sessions
       SET status='expired',version=version+1
       WHERE status IN ('ready','in_progress')
         AND expires_at IS NOT NULL
         AND expires_at <= $1
       RETURNING id`,
      [now],
    );
    await sql.query(
      `DELETE FROM ai_practice_listening_audio la
       USING ai_practice_sessions s
       WHERE la.session_id=s.id
         AND (
           s.status='expired'
           OR (s.expires_at IS NOT NULL AND s.expires_at <= $1 AND s.status <> 'completed')
         )`,
      [now],
    );
    return expired.rowCount ?? 0;
  }

  async findRubricMetadata(sql: SqlClient, version: string): Promise<RubricMetadata | null> {
    return (
      (
        await sql.query<RubricMetadata>(
          `SELECT version,program,title,scale_min::float8 AS scale_min,scale_max::float8 AS scale_max,step::float8 AS step,unit_label,aggregation_rule,review_status
           FROM rubric_definitions
           WHERE version=$1`,
          [version],
        )
      ).rows[0] ?? null
    );
  }

  async findRubricsMetadataMap(
    sql: SqlClient,
    versions: readonly string[],
  ): Promise<Map<string, RubricMetadata>> {
    const map = new Map<string, RubricMetadata>();
    const unique = [...new Set(versions)];
    if (!unique.length) return map;
    const rows = (
      await sql.query<RubricMetadata>(
        `SELECT version,program,title,scale_min::float8 AS scale_min,scale_max::float8 AS scale_max,step::float8 AS step,unit_label,aggregation_rule,review_status
         FROM rubric_definitions
         WHERE version=ANY($1::text[])`,
        [unique],
      )
    ).rows;
    for (const row of rows) {
      map.set(row.version, row);
    }
    return map;
  }

  async listRubricCriteria(
    sql: SqlClient,
    rubricVersion: string,
    skill: Skill,
    taskCode: string | null = null,
  ): Promise<RubricCriterion[]> {
    return (
      await sql.query<RubricCriterion>(
        `SELECT id,rubric_version,skill,task_code,criterion_code,title,description,display_order,weight::float8 AS weight
         FROM rubric_criteria
         WHERE rubric_version=$1 AND skill=$2 AND ($3::text IS NULL OR task_code=$3)
         ORDER BY task_code ASC,display_order ASC`,
        [rubricVersion, skill, taskCode],
      )
    ).rows;
  }

  async findGoalItemInEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    goalItemId: string,
  ): Promise<{ id: string; skill: Skill; objective: string; plan_status: string } | null> {
    return (
      (
        await sql.query<{ id: string; skill: Skill; objective: string; plan_status: string }>(
          `SELECT i.id,i.skill,i.objective,p.status AS plan_status
           FROM learning_plan_items i
           JOIN learning_plans p ON p.id=i.plan_id
           WHERE i.id=$1 AND p.enrollment_id=$2`,
          [goalItemId, enrollmentId],
        )
      ).rows[0] ?? null
    );
  }

  async findLessonErrorInEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    errorId: string,
  ): Promise<{
    id: string;
    category: string;
    learner_expression: string;
    corrected_expression: string;
    explanation: string;
  } | null> {
    return (
      (
        await sql.query<{
          id: string;
          category: string;
          learner_expression: string;
          corrected_expression: string;
          explanation: string;
        }>(
          `SELECT ei.id,ei.category,ei.learner_expression,ei.corrected_expression,ei.explanation
           FROM lesson_error_items ei
           JOIN lesson_notes ln ON ln.lesson_id=ei.lesson_id
           JOIN lessons l ON l.id=ln.lesson_id
           WHERE ei.id=$1 AND l.enrollment_id=$2`,
          [errorId, enrollmentId],
        )
      ).rows[0] ?? null
    );
  }

  async findTakeawayInEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    takeawayId: string,
  ): Promise<{ id: string; phrase: string; usage_note: string } | null> {
    return (
      (
        await sql.query<{ id: string; phrase: string; usage_note: string }>(
          `SELECT lt.id,lt.phrase,lt.usage_note
           FROM lesson_takeaways lt
           JOIN lesson_notes ln ON ln.lesson_id=lt.lesson_id
           JOIN lessons l ON l.id=ln.lesson_id
           WHERE lt.id=$1 AND l.enrollment_id=$2`,
          [takeawayId, enrollmentId],
        )
      ).rows[0] ?? null
    );
  }

  async insertSession(
    sql: SqlClient,
    data: {
      id: string;
      enrollment_id: string;
      student_id: string;
      skill: Skill;
      mode: PracticeMode;
      rubric_version: string;
      topic_title: string;
      focus_goal_id: string | null;
      source_lesson_error_id: string | null;
      source_takeaway_id: string | null;
      difficulty_band: DifficultyBand;
      prompt_payload: unknown;
      provider_name: AiProviderName;
      model_name: string;
      prompt_version: string;
      source_context_hash: string;
      created_at: Date;
      expires_at: Date;
    },
  ): Promise<PracticeSessionRow> {
    await sql.query(
      `INSERT INTO ai_practice_sessions (
         id,enrollment_id,student_id,skill,mode,rubric_version,topic_title,
         focus_goal_id,source_lesson_error_id,source_takeaway_id,difficulty_band,
         prompt_payload,status,provider_name,model_name,prompt_version,source_context_hash,
         created_at,expires_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,'queued',$13,$14,$15,$16,$17,$18)`,
      [
        data.id,
        data.enrollment_id,
        data.student_id,
        data.skill,
        data.mode,
        data.rubric_version,
        data.topic_title,
        data.focus_goal_id,
        data.source_lesson_error_id,
        data.source_takeaway_id,
        data.difficulty_band,
        JSON.stringify(data.prompt_payload),
        data.provider_name,
        data.model_name,
        data.prompt_version,
        data.source_context_hash,
        data.created_at,
        data.expires_at,
      ],
    );
    const created = await this.findSessionById(sql, data.id);
    if (!created) throw new Error('Inserted ai_practice_session missing');
    return created;
  }

  async findSessionById(
    sql: SqlClient,
    sessionId: string,
    lockMode: 'none' | 'update' = 'none',
  ): Promise<PracticeSessionRow | null> {
    const lockClause = lockMode === 'update' ? ' FOR UPDATE' : '';
    return (
      (
        await sql.query<PracticeSessionRow>(
          `SELECT ${SESSION_COLUMNS} FROM ai_practice_sessions s WHERE s.id=$1${lockClause}`,
          [sessionId],
        )
      ).rows[0] ?? null
    );
  }

  async listAttemptsForSessions(
    sql: SqlClient,
    sessionIds: readonly string[],
  ): Promise<Map<string, PracticeAttemptRow[]>> {
    const grouped = new Map<string, PracticeAttemptRow[]>();
    if (!sessionIds.length) return grouped;
    const rows = (
      await sql.query<PracticeAttemptRow>(
        `SELECT ${ATTEMPT_COLUMNS}
         FROM ai_practice_attempts a
         WHERE a.session_id=ANY($1::uuid[])
         ORDER BY a.session_id,a.attempt_number ASC`,
        [sessionIds],
      )
    ).rows;
    for (const row of rows) {
      const list = grouped.get(row.session_id) ?? [];
      list.push(row);
      grouped.set(row.session_id, list);
    }
    return grouped;
  }

  async listSessionsForStudent(
    sql: SqlClient,
    filter: {
      student_id: string;
      enrollment_id?: string | undefined;
      skill?: Skill | undefined;
      status?: PracticeSessionStatus | undefined;
      as_of?: Date | undefined;
    },
    limit: number,
    before: { id: string; created_at: string } | null,
  ): Promise<PracticeSessionRow[]> {
    const asOfIso = (filter.as_of ?? new Date()).toISOString();
    return (
      await sql.query<PracticeSessionRow>(
        `SELECT ${SESSION_COLUMNS}
         FROM ai_practice_sessions s
         WHERE s.student_id=$1
           AND ($2::uuid IS NULL OR s.enrollment_id=$2)
           AND ($3::text IS NULL OR s.skill=$3)
           AND (
             $4::text IS NULL OR (
               CASE
                 WHEN s.status IN ('ready','in_progress')
                   AND s.expires_at IS NOT NULL
                   AND s.expires_at <= $8::timestamptz
                 THEN 'expired'
                 ELSE s.status
               END
             ) = $4
           )
           AND ($5::timestamptz IS NULL OR (s.created_at,s.id)<($5::timestamptz,$6::uuid))
         ORDER BY s.created_at DESC,s.id DESC
         LIMIT $7`,
        [
          filter.student_id,
          filter.enrollment_id ?? null,
          filter.skill ?? null,
          filter.status ?? null,
          before?.created_at ?? null,
          before?.id ?? null,
          limit,
          asOfIso,
        ],
      )
    ).rows;
  }

  async claimQueuedSession(
    sql: SqlClient,
    sessionId: string,
    leaseSeconds = 60,
  ): Promise<{ session: PracticeSessionRow; leaseToken: string } | null> {
    const leaseToken = randomUUID();
    const claimed = (
      await sql.query<{ id: string }>(
        `UPDATE ai_practice_sessions
         SET lease_token=$2,
             lease_until=CURRENT_TIMESTAMP + ($3 || ' seconds')::interval,
             retry_count=retry_count+1,
             version=version+1
         WHERE id=$1
           AND status='queued'
           AND retry_count < 2
           AND (lease_until IS NULL OR lease_until <= CURRENT_TIMESTAMP)
         RETURNING id`,
        [sessionId, leaseToken, String(leaseSeconds)],
      )
    ).rows[0];
    if (!claimed) return null;
    const session = await this.findSessionById(sql, claimed.id);
    if (!session) return null;
    return { session, leaseToken };
  }

  async markSessionReady(
    sql: SqlClient,
    sessionId: string,
    data: {
      topic_title: string;
      prompt_payload: unknown;
      provider_name: AiProviderName;
      model_name: string;
      lease_token?: string;
    },
  ): Promise<boolean> {
    return (
      (
        await sql.query(
          `UPDATE ai_practice_sessions
           SET status='ready',topic_title=$2,prompt_payload=$3::jsonb,provider_name=$4,model_name=$5,
               error_code=NULL,lease_token=NULL,lease_until=NULL,version=version+1
           WHERE id=$1 AND status='queued' AND ($6::uuid IS NULL OR lease_token=$6)`,
          [
            sessionId,
            data.topic_title.slice(0, 200),
            JSON.stringify(data.prompt_payload),
            data.provider_name,
            data.model_name,
            data.lease_token ?? null,
          ],
        )
      ).rowCount === 1
    );
  }

  async markSessionFailed(
    sql: SqlClient,
    sessionId: string,
    errorCode: string,
    leaseToken?: string,
  ): Promise<boolean> {
    return (
      (
        await sql.query(
          `UPDATE ai_practice_sessions
           SET status='failed',error_code=$2,lease_token=NULL,lease_until=NULL,version=version+1
           WHERE id=$1 AND status='queued' AND ($3::uuid IS NULL OR lease_token=$3)`,
          [sessionId, errorCode, leaseToken ?? null],
        )
      ).rowCount === 1
    );
  }

  async updateSessionStatus(
    sql: SqlClient,
    sessionId: string,
    fromStatuses: readonly PracticeSessionStatus[],
    nextStatus: PracticeSessionStatus,
  ): Promise<boolean> {
    return (
      (
        await sql.query(
          `UPDATE ai_practice_sessions
           SET status=$3,version=version+1
           WHERE id=$1 AND status=ANY($2::text[])`,
          [sessionId, fromStatuses, nextStatus],
        )
      ).rowCount === 1
    );
  }

  async insertAttempt(
    sql: SqlClient,
    data: {
      id?: string;
      session_id: string;
      attempt_number: number;
      submission_payload: PracticeSubmissionPayload;
      transcript_text: string | null;
      ai_feedback_payload: PracticeFeedbackPayload | null;
      rubric_version: string;
      criteria_evaluated: string[] | null;
      criteria_omitted: string[] | null;
      overall_band_estimate: number | null;
      grading_mode: PracticeGradingMode;
      status: PracticeAttemptStatus;
      provider_name: string | null;
      model_name: string | null;
      error_code: string | null;
      created_at: Date;
      completed_at: Date | null;
    },
  ): Promise<PracticeAttemptRow> {
    const attemptId = data.id ?? randomUUID();
    await sql.query(
      `INSERT INTO ai_practice_attempts (
         id,session_id,attempt_number,submission_payload,transcript_text,ai_feedback_payload,
         rubric_version,criteria_evaluated,criteria_omitted,overall_band_estimate,
         grading_mode,status,provider_name,model_name,error_code,created_at,completed_at
       ) VALUES ($1,$2,$3,$4::jsonb,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [
        attemptId,
        data.session_id,
        data.attempt_number,
        JSON.stringify(data.submission_payload),
        data.transcript_text,
        data.ai_feedback_payload ? JSON.stringify(data.ai_feedback_payload) : null,
        data.rubric_version,
        data.criteria_evaluated,
        data.criteria_omitted,
        data.overall_band_estimate,
        data.grading_mode,
        data.status,
        data.provider_name,
        data.model_name,
        data.error_code,
        data.created_at,
        data.completed_at,
      ],
    );
    const saved = await this.findAttemptById(sql, attemptId);
    if (!saved) throw new Error('Inserted ai_practice_attempt missing');
    return saved;
  }

  async findAttemptById(sql: SqlClient, attemptId: string): Promise<PracticeAttemptRow | null> {
    return (
      (
        await sql.query<PracticeAttemptRow>(
          `SELECT ${ATTEMPT_COLUMNS} FROM ai_practice_attempts a WHERE a.id=$1`,
          [attemptId],
        )
      ).rows[0] ?? null
    );
  }

  async claimQueuedAttempt(
    sql: SqlClient,
    attemptId: string,
    leaseSeconds = 60,
  ): Promise<{ attempt: PracticeAttemptRow; leaseToken: string } | null> {
    const leaseToken = randomUUID();
    const claimed = (
      await sql.query<{ id: string }>(
        `UPDATE ai_practice_attempts
         SET status='running',retry_count=retry_count+1,
             lease_token=$2,lease_until=CURRENT_TIMESTAMP + ($3 || ' seconds')::interval
         WHERE id=$1
           AND retry_count < 2
           AND (status='queued' OR (status='running' AND lease_until IS NOT NULL AND lease_until <= CURRENT_TIMESTAMP))
         RETURNING id`,
        [attemptId, leaseToken, String(leaseSeconds)],
      )
    ).rows[0];
    if (!claimed) return null;
    const attempt = await this.findAttemptById(sql, claimed.id);
    if (!attempt) return null;
    return { attempt, leaseToken };
  }

  async requeueAttemptForRetry(
    sql: SqlClient,
    attemptId: string,
    leaseToken: string,
    errorCode: string,
  ): Promise<boolean> {
    return (
      (
        await sql.query(
          `UPDATE ai_practice_attempts
           SET status='queued',error_code=$3,lease_token=NULL,lease_until=NULL
           WHERE id=$1 AND status='running' AND lease_token=$2 AND retry_count < 2`,
          [attemptId, leaseToken, errorCode],
        )
      ).rowCount === 1
    );
  }

  async markAttemptSucceeded(
    sql: SqlClient,
    attemptId: string,
    data: {
      ai_feedback_payload: PracticeFeedbackPayload;
      criteria_evaluated: string[];
      criteria_omitted: string[];
      overall_band_estimate: number;
      grading_mode: PracticeGradingMode;
      provider_name: string;
      model_name: string;
      completed_at: Date;
      transcript_text?: string | null;
      lease_token?: string;
    },
  ): Promise<boolean> {
    return (
      (
        await sql.query(
          `UPDATE ai_practice_attempts
           SET status='succeeded',ai_feedback_payload=$2::jsonb,criteria_evaluated=$3,criteria_omitted=$4,
               overall_band_estimate=$5,grading_mode=$6,provider_name=$7,model_name=$8,
               error_code=NULL,lease_token=NULL,lease_until=NULL,
               completed_at=$9,transcript_text=COALESCE($10, transcript_text)
           WHERE id=$1 AND status='running' AND ($11::uuid IS NULL OR lease_token=$11)`,
          [
            attemptId,
            JSON.stringify(data.ai_feedback_payload),
            data.criteria_evaluated,
            data.criteria_omitted,
            data.overall_band_estimate,
            data.grading_mode,
            data.provider_name,
            data.model_name,
            data.completed_at,
            data.transcript_text ?? null,
            data.lease_token ?? null,
          ],
        )
      ).rowCount === 1
    );
  }

  async resetFailedAttemptForResubmit(
    sql: SqlClient,
    attemptId: string,
    data: {
      submission_payload: PracticeSubmissionPayload;
      transcript_text: string | null;
      grading_mode: PracticeGradingMode;
      created_at: Date;
    },
  ): Promise<PracticeAttemptRow | null> {
    const res = await sql.query<{ id: string }>(
      `UPDATE ai_practice_attempts
       SET submission_payload=$2::jsonb,
           transcript_text=$3,
           ai_feedback_payload=NULL,
           criteria_evaluated=NULL,
           criteria_omitted=NULL,
           overall_band_estimate=NULL,
           grading_mode=$4,
           status='queued',
           provider_name=NULL,
           model_name=NULL,
           error_code=NULL,
           retry_count=0,
           lease_token=NULL,
           lease_until=NULL,
           created_at=$5,
           completed_at=NULL
       WHERE id=$1 AND status='failed'
       RETURNING id`,
      [
        attemptId,
        JSON.stringify(data.submission_payload),
        data.transcript_text,
        data.grading_mode,
        data.created_at,
      ],
    );
    if (res.rowCount !== 1) return null;
    return this.findAttemptById(sql, attemptId);
  }

  async insertAttemptAudio(
    sql: SqlClient,
    data: {
      attempt_id: string;
      mime_type: string;
      audio_bytes: Buffer;
      duration_seconds: number;
      audio_sha256: string;
    },
  ): Promise<void> {
    await sql.query(
      `INSERT INTO ai_practice_attempt_audio(attempt_id,mime_type,audio_bytes,duration_seconds,audio_sha256)
       VALUES($1,$2,$3,$4,$5)
       ON CONFLICT (attempt_id) DO UPDATE
       SET mime_type=EXCLUDED.mime_type,
           audio_bytes=EXCLUDED.audio_bytes,
           duration_seconds=EXCLUDED.duration_seconds,
           audio_sha256=EXCLUDED.audio_sha256`,
      [data.attempt_id, data.mime_type, data.audio_bytes, data.duration_seconds, data.audio_sha256],
    );
  }

  async findAttemptAudio(
    sql: SqlClient,
    attemptId: string,
  ): Promise<PracticeAttemptAudioRow | null> {
    return (
      (
        await sql.query<PracticeAttemptAudioRow>(
          `SELECT attempt_id,mime_type,audio_bytes,duration_seconds,audio_sha256,created_at::text
           FROM ai_practice_attempt_audio
           WHERE attempt_id=$1`,
          [attemptId],
        )
      ).rows[0] ?? null
    );
  }

  async deleteAttemptAudio(sql: SqlClient, attemptId: string): Promise<void> {
    await sql.query(`DELETE FROM ai_practice_attempt_audio WHERE attempt_id=$1`, [attemptId]);
  }

  async findListeningAudio(
    sql: SqlClient,
    sessionId: string,
  ): Promise<PracticeListeningAudioRow | null> {
    return (
      (
        await sql.query<PracticeListeningAudioRow>(
          `SELECT session_id,mime_type,audio_bytes,duration_seconds,provider_name,model_name,created_at::text
           FROM ai_practice_listening_audio
           WHERE session_id=$1`,
          [sessionId],
        )
      ).rows[0] ?? null
    );
  }

  async upsertListeningAudio(
    sql: SqlClient,
    data: {
      session_id: string;
      mime_type: 'audio/wav';
      audio_bytes: Buffer;
      duration_seconds: number;
      provider_name: AiProviderName;
      model_name: string;
    },
  ): Promise<void> {
    await sql.query(
      `INSERT INTO ai_practice_listening_audio(session_id,mime_type,audio_bytes,duration_seconds,provider_name,model_name)
       VALUES($1,$2,$3,$4,$5,$6)
       ON CONFLICT (session_id) DO NOTHING`,
      [
        data.session_id,
        data.mime_type,
        data.audio_bytes,
        data.duration_seconds,
        data.provider_name,
        data.model_name,
      ],
    );
  }

  async markAttemptFailed(
    sql: SqlClient,
    attemptId: string,
    errorCode: string,
    completedAt: Date,
    leaseToken?: string,
  ): Promise<boolean> {
    return (
      (
        await sql.query(
          `UPDATE ai_practice_attempts
           SET status='failed',grading_mode='failed',error_code=$2,
               lease_token=NULL,lease_until=NULL,completed_at=$3
           WHERE id=$1 AND status IN ('queued','running') AND ($4::uuid IS NULL OR lease_token=$4)`,
          [attemptId, errorCode, completedAt, leaseToken ?? null],
        )
      ).rowCount === 1
    );
  }

  async findPreviousSucceededScore(
    sql: SqlClient,
    sessionId: string,
    beforeAttemptNumber: number,
  ): Promise<number | null> {
    const row = (
      await sql.query<{ overall_band_estimate: number | null }>(
        `SELECT overall_band_estimate::float8 AS overall_band_estimate
         FROM ai_practice_attempts
         WHERE session_id=$1 AND attempt_number<$2 AND status='succeeded' AND overall_band_estimate IS NOT NULL
         ORDER BY attempt_number DESC LIMIT 1`,
        [sessionId, beforeAttemptNumber],
      )
    ).rows[0];
    return row?.overall_band_estimate ?? null;
  }

  async recoverInterruptedWork(sql: SqlClient): Promise<{
    sessionIds: string[];
    attemptIds: string[];
  }> {
    await sql.query(
      `UPDATE ai_practice_sessions
       SET status='failed',error_code='AI_PROVIDER_ERROR',lease_token=NULL,lease_until=NULL,version=version+1
       WHERE status='queued' AND retry_count>=2 AND lease_until IS NOT NULL AND lease_until<=CURRENT_TIMESTAMP`,
    );
    await sql.query(
      `UPDATE ai_practice_sessions
       SET lease_token=NULL,lease_until=NULL
       WHERE status='queued' AND retry_count<2 AND lease_until IS NOT NULL AND lease_until<=CURRENT_TIMESTAMP`,
    );
    await sql.query(
      `WITH failed_attempts AS (
         UPDATE ai_practice_attempts
         SET status='failed',grading_mode='failed',error_code='AI_PROVIDER_ERROR',
             lease_token=NULL,lease_until=NULL,completed_at=CURRENT_TIMESTAMP
         WHERE status='running' AND retry_count>=2 AND (lease_until IS NULL OR lease_until<=CURRENT_TIMESTAMP)
         RETURNING id
       )
       DELETE FROM ai_practice_attempt_audio
       WHERE attempt_id IN (SELECT id FROM failed_attempts)`,
    );
    await sql.query(
      `UPDATE ai_practice_attempts
       SET status='queued',lease_token=NULL,lease_until=NULL
       WHERE status='running' AND retry_count<2 AND (lease_until IS NULL OR lease_until<=CURRENT_TIMESTAMP)`,
    );
    const sessionRows = (
      await sql.query<{ id: string }>(
        `SELECT id FROM ai_practice_sessions
         WHERE status='queued' AND retry_count<2 AND (lease_until IS NULL OR lease_until<=CURRENT_TIMESTAMP)
         ORDER BY created_at ASC,id ASC LIMIT 50`,
      )
    ).rows;
    const rows = (
      await sql.query<{ id: string }>(
        `SELECT id FROM ai_practice_attempts WHERE status='queued' ORDER BY created_at ASC,id ASC LIMIT 50`,
      )
    ).rows;
    return {
      sessionIds: sessionRows.map((r) => r.id),
      attemptIds: rows.map((r) => r.id),
    };
  }

  async findStudentWeeklyGoalDays(sql: SqlClient, studentId: string): Promise<number> {
    const row = (
      await sql.query<{ weekly_study_goal_days: number }>(
        `SELECT weekly_study_goal_days FROM student_profiles WHERE user_id=$1`,
        [studentId],
      )
    ).rows[0];
    return row?.weekly_study_goal_days ?? 4;
  }

  async listEnrollmentActiveDateKeys(
    sql: SqlClient,
    enrollmentId: string,
    studentId: string,
  ): Promise<string[]> {
    const rows = (
      await sql.query<{ date_key: string }>(
        `SELECT DISTINCT to_char(t.ts AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS date_key
         FROM (
           SELECT l.ended_at AS ts
           FROM lessons l
           WHERE l.enrollment_id=$1
             AND l.status='completed'
             AND l.ended_at IS NOT NULL
           UNION ALL
           SELECT sa.created_at AS ts
           FROM submission_attempts sa
           JOIN submissions s ON s.id=sa.submission_id
           JOIN assignments a ON a.id=s.assignment_id
           WHERE a.enrollment_id=$1
           UNION ALL
           SELECT COALESCE(pa.completed_at, pa.created_at) AS ts
           FROM ai_practice_attempts pa
           JOIN ai_practice_sessions ps ON ps.id=pa.session_id
           WHERE ps.enrollment_id=$1
             AND ps.student_id=$2
             AND pa.status='succeeded'
           UNION ALL
           SELECT rl.reviewed_at AS ts
           FROM ai_practice_review_logs rl
           WHERE rl.enrollment_id=$1
             AND rl.student_id=$2
           UNION ALL
           SELECT COALESCE(ea.submitted_at, ea.started_at) AS ts
           FROM exam_attempts ea
           WHERE ea.enrollment_id=$1
             AND ea.student_id=$2
             AND ea.status IN ('submitted', 'graded')
             AND COALESCE(ea.submitted_at, ea.started_at) IS NOT NULL
           UNION ALL
           SELECT COALESCE(ac.completed_at, ac.created_at) AS ts
           FROM ai_practice_conversations ac
           WHERE ac.enrollment_id=$1
             AND ac.student_id=$2
             AND (ac.status='completed' OR ac.turn_count >= 2)
           UNION ALL
           SELECT COALESCE(pe.submitted_at, pe.graded_at, pe.updated_at) AS ts
           FROM pce_module_evaluations pe
           WHERE pe.enrollment_id=$1
             AND pe.student_id=$2
             AND pe.status IN ('submitted', 'graded')
             AND COALESCE(pe.submitted_at, pe.graded_at, pe.updated_at) IS NOT NULL
           UNION ALL
           SELECT COALESCE(pp.completed_at, pp.updated_at) AS ts
           FROM ai_phrase_practice_progress pp
           WHERE pp.enrollment_id=$1
             AND pp.student_id=$2
             AND CARDINALITY(pp.completed_steps) > 0
           UNION ALL
           SELECT COALESCE(vp.completed_at, vp.updated_at) AS ts
           FROM ai_video_shadowing_progress vp
           WHERE vp.enrollment_id=$1
             AND vp.student_id=$2
             AND vp.completed_segments > 0
         ) t
         ORDER BY date_key ASC`,
        [enrollmentId, studentId],
      )
    ).rows;
    return rows.map((r) => r.date_key);
  }

  async listEnrollmentActivityInstants(
    sql: SqlClient,
    enrollmentId: string,
    studentId: string,
    sinceIso: string,
  ): Promise<
    Array<{
      occurred_at: string;
      kind:
        | 'lesson'
        | 'assignment'
        | 'ai_practice'
        | 'review_log'
        | 'exam'
        | 'ai_conversation'
        | 'pce_evaluation';
      skill: PracticeSkill | null;
    }>
  > {
    return (
      await sql.query<{
        occurred_at: string;
        kind:
          | 'lesson'
          | 'assignment'
          | 'ai_practice'
          | 'review_log'
          | 'exam'
          | 'ai_conversation'
          | 'pce_evaluation';
        skill: PracticeSkill | null;
      }>(
        `SELECT to_char(t.ts AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS occurred_at,
                t.kind,
                t.skill
         FROM (
           SELECT l.ended_at AS ts, 'lesson'::text AS kind, NULL::text AS skill
           FROM lessons l
           WHERE l.enrollment_id=$1
             AND l.status='completed'
             AND l.ended_at IS NOT NULL
             AND l.ended_at>=$3::timestamptz
           UNION ALL
           SELECT sa.created_at AS ts, 'assignment'::text AS kind, NULL::text AS skill
           FROM submission_attempts sa
           JOIN submissions s ON s.id=sa.submission_id
           JOIN assignments a ON a.id=s.assignment_id
           WHERE a.enrollment_id=$1
             AND sa.created_at>=$3::timestamptz
           UNION ALL
           SELECT COALESCE(pa.completed_at, pa.created_at) AS ts, 'ai_practice'::text AS kind, ps.skill
           FROM ai_practice_attempts pa
           JOIN ai_practice_sessions ps ON ps.id=pa.session_id
           WHERE ps.enrollment_id=$1
             AND ps.student_id=$2
             AND pa.status='succeeded'
             AND COALESCE(pa.completed_at, pa.created_at)>=$3::timestamptz
           UNION ALL
           SELECT rl.reviewed_at AS ts, 'review_log'::text AS kind, NULL::text AS skill
           FROM ai_practice_review_logs rl
           WHERE rl.enrollment_id=$1
             AND rl.student_id=$2
             AND rl.reviewed_at>=$3::timestamptz
           UNION ALL
           SELECT COALESCE(ea.submitted_at, ea.started_at) AS ts, 'exam'::text AS kind, NULL::text AS skill
           FROM exam_attempts ea
           WHERE ea.enrollment_id=$1
             AND ea.student_id=$2
             AND ea.status IN ('submitted', 'graded')
             AND COALESCE(ea.submitted_at, ea.started_at)>=$3::timestamptz
           UNION ALL
           SELECT COALESCE(ac.completed_at, ac.created_at) AS ts, 'ai_conversation'::text AS kind, 'speaking'::text AS skill
           FROM ai_practice_conversations ac
           WHERE ac.enrollment_id=$1
             AND ac.student_id=$2
             AND (ac.status='completed' OR ac.turn_count >= 2)
             AND COALESCE(ac.completed_at, ac.created_at)>=$3::timestamptz
           UNION ALL
           SELECT COALESCE(pe.submitted_at, pe.graded_at, pe.updated_at) AS ts, 'pce_evaluation'::text AS kind, NULL::text AS skill
           FROM pce_module_evaluations pe
           WHERE pe.enrollment_id=$1
             AND pe.student_id=$2
             AND pe.status IN ('submitted', 'graded')
             AND COALESCE(pe.submitted_at, pe.graded_at, pe.updated_at)>=$3::timestamptz
           UNION ALL
           SELECT COALESCE(pp.completed_at, pp.updated_at) AS ts, 'ai_practice'::text AS kind, NULL::text AS skill
           FROM ai_phrase_practice_progress pp
           WHERE pp.enrollment_id=$1
             AND pp.student_id=$2
             AND CARDINALITY(pp.completed_steps) > 0
             AND COALESCE(pp.completed_at, pp.updated_at)>=$3::timestamptz
           UNION ALL
           SELECT COALESCE(vp.completed_at, vp.updated_at) AS ts, 'ai_practice'::text AS kind, NULL::text AS skill
           FROM ai_video_shadowing_progress vp
           WHERE vp.enrollment_id=$1
             AND vp.student_id=$2
             AND vp.completed_segments > 0
             AND COALESCE(vp.completed_at, vp.updated_at)>=$3::timestamptz
         ) t
         ORDER BY t.ts DESC`,
        [enrollmentId, studentId, sinceIso],
      )
    ).rows;
  }

  async listEnrollmentDailyActivityCounts(
    sql: SqlClient,
    enrollmentId: string,
    studentId: string,
    sinceIso: string,
    untilExclusiveIso: string,
  ): Promise<Array<{ date_key: string; activity_count: number }>> {
    return (
      await sql.query<{ date_key: string; activity_count: number }>(
        `SELECT to_char(t.ts AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS date_key,
                COUNT(*)::int AS activity_count
         FROM (
           SELECT l.ended_at AS ts
           FROM lessons l
           WHERE l.enrollment_id=$1
             AND l.status='completed'
             AND l.ended_at IS NOT NULL
             AND l.ended_at>=$3::timestamptz
             AND l.ended_at<$4::timestamptz
           UNION ALL
           SELECT sa.created_at AS ts
           FROM submission_attempts sa
           JOIN submissions s ON s.id=sa.submission_id
           JOIN assignments a ON a.id=s.assignment_id
           WHERE a.enrollment_id=$1
             AND sa.created_at>=$3::timestamptz
             AND sa.created_at<$4::timestamptz
           UNION ALL
           SELECT COALESCE(pa.completed_at, pa.created_at) AS ts
           FROM ai_practice_attempts pa
           JOIN ai_practice_sessions ps ON ps.id=pa.session_id
           WHERE ps.enrollment_id=$1
             AND ps.student_id=$2
             AND pa.status='succeeded'
             AND COALESCE(pa.completed_at, pa.created_at)>=$3::timestamptz
             AND COALESCE(pa.completed_at, pa.created_at)<$4::timestamptz
           UNION ALL
           SELECT rl.reviewed_at AS ts
           FROM ai_practice_review_logs rl
           WHERE rl.enrollment_id=$1
             AND rl.student_id=$2
             AND rl.reviewed_at>=$3::timestamptz
             AND rl.reviewed_at<$4::timestamptz
           UNION ALL
           SELECT COALESCE(ea.submitted_at, ea.started_at) AS ts
           FROM exam_attempts ea
           WHERE ea.enrollment_id=$1
             AND ea.student_id=$2
             AND ea.status IN ('submitted', 'graded')
             AND COALESCE(ea.submitted_at, ea.started_at)>=$3::timestamptz
             AND COALESCE(ea.submitted_at, ea.started_at)<$4::timestamptz
           UNION ALL
           SELECT COALESCE(ac.completed_at, ac.created_at) AS ts
           FROM ai_practice_conversations ac
           WHERE ac.enrollment_id=$1
             AND ac.student_id=$2
             AND (ac.status='completed' OR ac.turn_count >= 2)
             AND COALESCE(ac.completed_at, ac.created_at)>=$3::timestamptz
             AND COALESCE(ac.completed_at, ac.created_at)<$4::timestamptz
           UNION ALL
           SELECT COALESCE(pe.submitted_at, pe.graded_at, pe.updated_at) AS ts
           FROM pce_module_evaluations pe
           WHERE pe.enrollment_id=$1
             AND pe.student_id=$2
             AND pe.status IN ('submitted', 'graded')
             AND COALESCE(pe.submitted_at, pe.graded_at, pe.updated_at)>=$3::timestamptz
             AND COALESCE(pe.submitted_at, pe.graded_at, pe.updated_at)<$4::timestamptz
           UNION ALL
           SELECT COALESCE(pp.completed_at, pp.updated_at) AS ts
           FROM ai_phrase_practice_progress pp
           WHERE pp.enrollment_id=$1
             AND pp.student_id=$2
             AND CARDINALITY(pp.completed_steps) > 0
             AND COALESCE(pp.completed_at, pp.updated_at)>=$3::timestamptz
             AND COALESCE(pp.completed_at, pp.updated_at)<$4::timestamptz
           UNION ALL
           SELECT COALESCE(vp.completed_at, vp.updated_at) AS ts
           FROM ai_video_shadowing_progress vp
           WHERE vp.enrollment_id=$1
             AND vp.student_id=$2
             AND vp.completed_segments > 0
             AND COALESCE(vp.completed_at, vp.updated_at)>=$3::timestamptz
             AND COALESCE(vp.completed_at, vp.updated_at)<$4::timestamptz
         ) t
         GROUP BY 1
         ORDER BY 1 ASC`,
        [enrollmentId, studentId, sinceIso, untilExclusiveIso],
      )
    ).rows;
  }

  async getAllTimeStudyTotals(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<{ total_study_minutes: number; total_lessons_completed: number }> {
    const row = (
      await sql.query<{ total_study_minutes: number; total_lessons_completed: number }>(
        `SELECT
           COALESCE(
             ROUND(SUM(EXTRACT(EPOCH FROM (l.ends_at - l.starts_at)) / 60.0) FILTER (WHERE l.status='completed')),
             0
           )::int AS total_study_minutes,
           COUNT(*) FILTER (WHERE l.status='completed')::int AS total_lessons_completed
         FROM lesson_details l
         WHERE l.enrollment_id=$1`,
        [enrollmentId],
      )
    ).rows[0];
    return {
      total_study_minutes: row?.total_study_minutes ?? 0,
      total_lessons_completed: row?.total_lessons_completed ?? 0,
    };
  }

  async findPublishedPlanWithStages(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<{
    id: string;
    revision: number;
    goal: string;
    rows: Array<StageRow & { skill: Skill }>;
  } | null> {
    const plan = (
      await sql.query<{ id: string; revision: number; goal: string }>(
        `SELECT id,revision,goal FROM learning_plans WHERE enrollment_id=$1 AND status='published' LIMIT 1`,
        [enrollmentId],
      )
    ).rows[0];
    if (!plan) return null;

    const rows = (
      await sql.query<StageRow & { skill: Skill }>(
        `SELECT i.id AS item_id,
                i.sequence_no,
                i.skill,
                i.objective,
                to_char(i.target_date, 'YYYY-MM-DD') AS target_date,
                COALESCE(sp.status, 'not_started') AS status,
                COALESCE(sp.reason, '') AS reason,
                sp.updated_by,
                sp.updated_at,
                COALESCE(sp.version, 0) AS version
         FROM learning_plan_items i
         LEFT JOIN learning_stage_progress sp ON sp.item_id=i.id
         WHERE i.plan_id=$1
         ORDER BY i.sequence_no ASC`,
        [plan.id],
      )
    ).rows;

    return {
      id: plan.id,
      revision: plan.revision,
      goal: plan.goal,
      rows,
    };
  }

  async findOpenReassessmentCheckpoint(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<{
    id: string;
    trigger_kind: 'date' | 'completed_lessons';
    due_date: string | null;
    completed_lessons: number | null;
    baseline_completed_count: number;
    completed_lessons_now: number;
  } | null> {
    const cp = (
      await sql.query<{
        id: string;
        trigger_kind: 'date' | 'completed_lessons';
        due_date: string | null;
        completed_lessons: number | null;
        baseline_completed_count: number;
      }>(
        `SELECT rc.id,
                rc.trigger_kind,
                to_char(rc.due_date, 'YYYY-MM-DD') AS due_date,
                rc.completed_lessons,
                rc.baseline_completed_count
         FROM reassessment_checkpoints rc
         WHERE rc.enrollment_id=$1
           AND NOT EXISTS (SELECT 1 FROM reassessment_checkpoint_outcomes o WHERE o.checkpoint_id=rc.id)
           AND NOT EXISTS (SELECT 1 FROM reassessment_checkpoint_cancellations c WHERE c.checkpoint_id=rc.id)
         ORDER BY rc.created_at DESC, rc.id DESC
         LIMIT 1`,
        [enrollmentId],
      )
    ).rows[0];
    if (!cp) return null;

    const completedNowRow = (
      await sql.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM lessons WHERE enrollment_id=$1 AND status='completed'`,
        [enrollmentId],
      )
    ).rows[0];

    return {
      ...cp,
      completed_lessons_now: completedNowRow?.count ?? 0,
    };
  }

  async findStudyPlanSchedulingContext(
    sql: SqlClient,
    enrollmentId: string,
    asOfIso: string,
  ): Promise<{
    hasAvailableCredits: boolean;
    hasScheduledDiagnosticLesson: boolean;
    upcomingLesson48h: { id: string; has_student_prep: boolean } | null;
    urgentAssignment: { id: string; title: string; submission_state: string } | null;
  }> {
    const creditRow = (
      await sql.query<{ available: number }>(
        `SELECT COALESCE(SUM(available_delta), 0)::int AS available
         FROM credit_entries
         WHERE enrollment_id=$1`,
        [enrollmentId],
      )
    ).rows[0];

    const diagRow = (
      await sql.query<{ scheduled: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM lessons
           WHERE enrollment_id=$1 AND status='scheduled' AND lesson_kind='diagnostic'
         ) AS scheduled`,
        [enrollmentId],
      )
    ).rows[0];

    const upcomingRow = (
      await sql.query<{ id: string; has_student_prep: boolean }>(
        `SELECT l.id,
                (length(btrim(COALESCE(la.student_questions, ''))) > 0) AS has_student_prep
         FROM lesson_details l
         LEFT JOIN lesson_agendas la ON la.lesson_id=l.id
         WHERE l.enrollment_id=$1
           AND l.status='scheduled'
           AND l.ends_at>$2::timestamptz
           AND l.starts_at<=($2::timestamptz + INTERVAL '48 hours')
           AND length(btrim(COALESCE(la.student_questions, ''))) = 0
         ORDER BY l.starts_at ASC, l.id ASC
         LIMIT 1`,
        [enrollmentId, asOfIso],
      )
    ).rows[0];

    const urgentRow = (
      await sql.query<{ id: string; title: string; submission_state: string }>(
        `SELECT a.id,
                a.title,
                CASE
                  WHEN s.id IS NULL THEN 'not_submitted'
                  ELSE 'revision_requested'
                END AS submission_state
         FROM assignment_details a
         LEFT JOIN submission_details s ON s.assignment_id=a.id
         WHERE a.enrollment_id=$1
           AND (
             (s.id IS NULL AND a.due_at>$2::timestamptz)
             OR (s.revision_request_id IS NOT NULL AND s.revision_due_at>$2::timestamptz)
           )
         ORDER BY COALESCE(s.revision_due_at, a.due_at) ASC, a.id ASC
         LIMIT 1`,
        [enrollmentId, asOfIso],
      )
    ).rows[0];

    return {
      hasAvailableCredits: (creditRow?.available ?? 0) > 0,
      hasScheduledDiagnosticLesson: Boolean(diagRow?.scheduled),
      upcomingLesson48h: upcomingRow ?? null,
      urgentAssignment: urgentRow ?? null,
    };
  }

  async listLessonVocabCards(
    sql: SqlClient,
    lessonId: string,
    enrollmentId: string,
  ): Promise<TeacherVocabCardRow[]> {
    return (
      await sql.query<TeacherVocabCardRow>(
        `SELECT ${TEACHER_VOCAB_CARD_COLUMNS}
         FROM ai_practice_review_cards c
         WHERE c.source_type='teacher_pushed' AND c.source_lesson_id=$1 AND c.enrollment_id=$2
         ORDER BY c.created_at ASC, c.id ASC`,
        [lessonId, enrollmentId],
      )
    ).rows;
  }

  async countTeacherPushedLessonCards(sql: SqlClient, lessonId: string): Promise<number> {
    const row = (
      await sql.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM ai_practice_review_cards
         WHERE source_type='teacher_pushed' AND source_lesson_id=$1`,
        [lessonId],
      )
    ).rows[0];
    return row?.count ?? 0;
  }

  async countTeacherPushedEnrollmentCards(sql: SqlClient, enrollmentId: string): Promise<number> {
    const row = (
      await sql.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM ai_practice_review_cards
         WHERE enrollment_id=$1 AND source_type='teacher_pushed'`,
        [enrollmentId],
      )
    ).rows[0];
    return row?.count ?? 0;
  }

  async insertTeacherVocabCardWithSavepoint(
    sql: SqlClient,
    savepointIndex: number,
    data: {
      id: string;
      enrollment_id: string;
      student_id: string;
      source_lesson_id: string;
      created_by: string;
      skill: Skill;
      category: PracticeErrorCategory;
      prompt_front: string;
      answer_back: string;
      example_sentence: string | null;
      learning_plan_item_id: string | null;
      now: Date;
    },
  ): Promise<TeacherVocabCardRow | null> {
    if (!Number.isInteger(savepointIndex) || savepointIndex < 0) {
      throw new Error(`Invalid savepoint index: ${savepointIndex}`);
    }
    const savepoint = `teacher_vocab_${savepointIndex}`;
    await sql.query(`SAVEPOINT ${savepoint}`);
    try {
      const inserted = (
        await sql.query<TeacherVocabCardRow>(
          `INSERT INTO ai_practice_review_cards (
             id,enrollment_id,student_id,source_type,source_id,source_lesson_id,created_by,
             skill,category,prompt_front,answer_back,example_sentence,learning_plan_item_id,
             leitner_box,due_at,repetitions,lapses,status,version,created_at,updated_at
           ) VALUES ($1,$2,$3,'teacher_pushed',$1,$4,$5,$6,$7,$8,$9,$10,$11,1,$12,0,0,'active',1,$12,$12)
           RETURNING id,enrollment_id,student_id,source_type,source_lesson_id,created_by,
                     skill,category,prompt_front,answer_back,example_sentence,learning_plan_item_id,
                     leitner_box,${TS('due_at', 'due_at')},status,version,${TS('created_at', 'created_at')}`,
          [
            data.id,
            data.enrollment_id,
            data.student_id,
            data.source_lesson_id,
            data.created_by,
            data.skill,
            data.category,
            data.prompt_front,
            data.answer_back,
            data.example_sentence,
            data.learning_plan_item_id,
            data.now,
          ],
        )
      ).rows[0];
      await sql.query(`RELEASE SAVEPOINT ${savepoint}`);
      if (!inserted) throw new Error('Inserted teacher vocab card missing');
      return inserted;
    } catch (error) {
      await sql.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      await sql.query(`RELEASE SAVEPOINT ${savepoint}`);
      if (error instanceof DatabaseError && error.code === '23505') {
        return null;
      }
      throw error;
    }
  }

  async listPracticeScoreHistory(
    sql: SqlClient,
    enrollmentId: string,
    studentId: string,
  ): Promise<
    Array<{
      skill: PracticeSkill;
      score: number;
      scale_min: number;
      scale_max: number;
      unit_label: string;
      rubric_version: string;
      completed_at: string;
    }>
  > {
    return (
      await sql.query<{
        skill: PracticeSkill;
        score: number;
        scale_min: number;
        scale_max: number;
        unit_label: string;
        rubric_version: string;
        completed_at: string;
      }>(
        `SELECT ps.skill,
                pa.overall_band_estimate::float8 AS score,
                d.scale_min::float8 AS scale_min,
                d.scale_max::float8 AS scale_max,
                d.unit_label,
                COALESCE(pa.rubric_version, ps.rubric_version) AS rubric_version,
                to_char(COALESCE(pa.completed_at, pa.created_at) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS completed_at
         FROM ai_practice_attempts pa
         JOIN ai_practice_sessions ps ON ps.id=pa.session_id
         JOIN rubric_definitions d ON d.version=COALESCE(pa.rubric_version, ps.rubric_version)
         WHERE ps.enrollment_id=$1
           AND ps.student_id=$2
           AND pa.status='succeeded'
           AND pa.overall_band_estimate IS NOT NULL
         ORDER BY COALESCE(pa.completed_at, pa.created_at) ASC, pa.attempt_number ASC, pa.id ASC`,
        [enrollmentId, studentId],
      )
    ).rows;
  }

  async listEnrollmentStudyActivities(
    sql: SqlClient,
    params: {
      enrollmentId: string;
      studentId: string;
      fromIso: string;
      toExclusiveIso: string;
      kind?: StudyActivityKind | undefined;
      includeMilestones: boolean;
      limit: number;
    },
  ): Promise<{
    rows: RawStudyActivityRecord[];
    counts_by_kind: StudyActivityCountsByKind;
    total_count: number;
  }> {
    const unifiedCte = `
      WITH unified_activities AS (
        SELECT l.id,
               'lesson'::text AS kind,
               l.id AS entity_id,
               l.ended_at AS ts,
               CASE
                 WHEN l.lesson_kind = 'diagnostic' THEN 'Buổi đánh giá đầu vào' || COALESCE(' với ' || t.display_name, '')
                 ELSE 'Buổi học 1–1' || COALESCE(' với ' || t.display_name, '')
               END AS title,
               NULL::text AS skill,
               NULL::float8 AS score,
               NULL::float8 AS score_max,
               NULL::text AS unit_label,
               l.status::text AS status,
               l.duration_minutes::int AS duration_minutes,
               (ln.lesson_id IS NOT NULL) AS has_notes,
               NULL::int AS attempt_no,
               NULL::float8 AS extra_score,
               NULL::float8 AS extra_max,
               NULL::int AS turn_count,
               NULL::text AS achieved_cefr,
               NULL::text AS mastery_decision,
               NULL::jsonb AS summary_payload
        FROM lesson_details l
        LEFT JOIN users t ON t.id = l.teacher_id
        LEFT JOIN lesson_notes ln ON ln.lesson_id = l.id
        WHERE l.enrollment_id = $1
          AND l.status = 'completed'
          AND l.ended_at IS NOT NULL
          AND l.ended_at >= $3::timestamptz
          AND l.ended_at < $4::timestamptz

        UNION ALL

        SELECT sa.id,
               'assignment'::text AS kind,
               a.id AS entity_id,
               sa.created_at AS ts,
               a.title::text AS title,
               a.focus_skill::text AS skill,
               sar.score::float8 AS score,
               CASE WHEN sar.score IS NOT NULL THEN 100::float8 ELSE NULL::float8 END AS score_max,
               CASE WHEN sar.score IS NOT NULL THEN 'điểm'::text ELSE NULL::text END AS unit_label,
               CASE WHEN sar.reviewed_at IS NOT NULL THEN 'reviewed'::text ELSE 'submitted'::text END AS status,
               NULL::int AS duration_minutes,
               NULL::boolean AS has_notes,
               sa.attempt_no::int AS attempt_no,
               NULL::float8 AS extra_score,
               NULL::float8 AS extra_max,
               NULL::int AS turn_count,
               NULL::text AS achieved_cefr,
               NULL::text AS mastery_decision,
               NULL::jsonb AS summary_payload
        FROM submission_attempts sa
        JOIN submissions s ON s.id = sa.submission_id
        JOIN assignments a ON a.id = s.assignment_id
        LEFT JOIN LATERAL (
          SELECT r.score, r.created_at AS reviewed_at
          FROM submission_attempt_reviews r
          WHERE r.attempt_id = sa.id
          ORDER BY r.source_version DESC, r.created_at DESC, r.id DESC
          LIMIT 1
        ) sar ON TRUE
        WHERE a.enrollment_id = $1
          AND sa.created_at >= $3::timestamptz
          AND sa.created_at < $4::timestamptz

        UNION ALL

        SELECT pa.id,
               'ai_practice'::text AS kind,
               ps.id AS entity_id,
               COALESCE(pa.completed_at, pa.created_at) AS ts,
               ps.topic_title::text AS title,
               ps.skill::text AS skill,
               pa.overall_band_estimate::float8 AS score,
               rd.scale_max::float8 AS score_max,
               rd.unit_label::text AS unit_label,
               pa.status::text AS status,
               NULL::int AS duration_minutes,
               NULL::boolean AS has_notes,
               pa.attempt_number::int AS attempt_no,
               NULL::float8 AS extra_score,
               NULL::float8 AS extra_max,
               NULL::int AS turn_count,
               NULL::text AS achieved_cefr,
               NULL::text AS mastery_decision,
               NULL::jsonb AS summary_payload
        FROM ai_practice_attempts pa
        JOIN ai_practice_sessions ps ON ps.id = pa.session_id
        LEFT JOIN rubric_definitions rd ON rd.version = COALESCE(pa.rubric_version, ps.rubric_version)
        WHERE ps.enrollment_id = $1
          AND ps.student_id = $2
          AND pa.status = 'succeeded'
          AND COALESCE(pa.completed_at, pa.created_at) >= $3::timestamptz
          AND COALESCE(pa.completed_at, pa.created_at) < $4::timestamptz

        UNION ALL

        SELECT rl.id,
               'review_log'::text AS kind,
               rl.card_id AS entity_id,
               rl.reviewed_at AS ts,
               rc.prompt_front::text AS title,
               rc.skill::text AS skill,
               NULL::float8 AS score,
               NULL::float8 AS score_max,
               NULL::text AS unit_label,
               rl.rating::text AS status,
               NULL::int AS duration_minutes,
               NULL::boolean AS has_notes,
               NULL::int AS attempt_no,
               NULL::float8 AS extra_score,
               NULL::float8 AS extra_max,
               NULL::int AS turn_count,
               NULL::text AS achieved_cefr,
               NULL::text AS mastery_decision,
               NULL::jsonb AS summary_payload
        FROM ai_practice_review_logs rl
        JOIN ai_practice_review_cards rc ON rc.id = rl.card_id
        WHERE rl.enrollment_id = $1
          AND rl.student_id = $2
          AND rl.reviewed_at >= $3::timestamptz
          AND rl.reviewed_at < $4::timestamptz

        UNION ALL

        SELECT ea.id,
               'exam'::text AS kind,
               ea.id AS entity_id,
               COALESCE(ea.submitted_at, ea.started_at) AS ts,
               ep.title::text AS title,
               NULL::text AS skill,
               CASE WHEN ea.status = 'graded' AND NOT ea.needs_teacher_review THEN ea.percent_score::float8 ELSE NULL::float8 END AS score,
               CASE WHEN ea.status = 'graded' AND NOT ea.needs_teacher_review THEN 100::float8 ELSE NULL::float8 END AS score_max,
               CASE WHEN ea.status = 'graded' AND NOT ea.needs_teacher_review THEN '%'::text ELSE NULL::text END AS unit_label,
               ea.status::text AS status,
               NULL::int AS duration_minutes,
               NULL::boolean AS has_notes,
               NULL::int AS attempt_no,
               CASE WHEN ea.status = 'graded' AND NOT ea.needs_teacher_review THEN ea.total_score::float8 ELSE NULL::float8 END AS extra_score,
               CASE WHEN ea.status = 'graded' AND NOT ea.needs_teacher_review THEN ea.max_score::float8 ELSE NULL::float8 END AS extra_max,
               NULL::int AS turn_count,
               NULL::text AS achieved_cefr,
               NULL::text AS mastery_decision,
               NULL::jsonb AS summary_payload
        FROM exam_attempts ea
        JOIN exam_papers ep ON ep.id = ea.paper_id
        WHERE ea.enrollment_id = $1
          AND ea.student_id = $2
          AND ea.status IN ('submitted', 'graded')
          AND COALESCE(ea.submitted_at, ea.started_at) IS NOT NULL
          AND COALESCE(ea.submitted_at, ea.started_at) >= $3::timestamptz
          AND COALESCE(ea.submitted_at, ea.started_at) < $4::timestamptz

        UNION ALL

        SELECT ac.id,
               'ai_conversation'::text AS kind,
               ac.id AS entity_id,
               COALESCE(ac.completed_at, ac.created_at) AS ts,
               ac.topic_title::text AS title,
               'speaking'::text AS skill,
               NULL::float8 AS score,
               NULL::float8 AS score_max,
               NULL::text AS unit_label,
               ac.status::text AS status,
               NULL::int AS duration_minutes,
               NULL::boolean AS has_notes,
               NULL::int AS attempt_no,
               NULL::float8 AS extra_score,
               NULL::float8 AS extra_max,
               ac.turn_count::int AS turn_count,
               NULL::text AS achieved_cefr,
               NULL::text AS mastery_decision,
               ac.summary_payload AS summary_payload
        FROM ai_practice_conversations ac
        WHERE ac.enrollment_id = $1
          AND ac.student_id = $2
          AND (ac.status = 'completed' OR ac.turn_count >= 2)
          AND COALESCE(ac.completed_at, ac.created_at) >= $3::timestamptz
          AND COALESCE(ac.completed_at, ac.created_at) < $4::timestamptz

        UNION ALL

        SELECT pe.id,
               'pce_evaluation'::text AS kind,
               pe.id AS entity_id,
               COALESCE(pe.submitted_at, pe.graded_at, pe.updated_at) AS ts,
               CASE
                 WHEN cm.module_index IS NOT NULL THEN 'Chặng ' || cm.module_index || ': ' || cm.title
                 ELSE 'Đánh giá cuối chặng'
               END AS title,
               NULL::text AS skill,
               pe.overall_score::float8 AS score,
               CASE WHEN pe.overall_score IS NOT NULL THEN 100::float8 ELSE NULL::float8 END AS score_max,
               CASE WHEN pe.overall_score IS NOT NULL THEN 'điểm'::text ELSE NULL::text END AS unit_label,
               pe.status::text AS status,
               NULL::int AS duration_minutes,
               NULL::boolean AS has_notes,
               NULL::int AS attempt_no,
               NULL::float8 AS extra_score,
               NULL::float8 AS extra_max,
               NULL::int AS turn_count,
               pe.achieved_cefr::text AS achieved_cefr,
               pe.mastery_decision::text AS mastery_decision,
               NULL::jsonb AS summary_payload
        FROM pce_module_evaluations pe
        LEFT JOIN curriculum_modules cm ON cm.id = pe.module_id
        WHERE pe.enrollment_id = $1
          AND pe.student_id = $2
          AND pe.status IN ('submitted', 'graded')
          AND COALESCE(pe.submitted_at, pe.graded_at, pe.updated_at) IS NOT NULL
          AND COALESCE(pe.submitted_at, pe.graded_at, pe.updated_at) >= $3::timestamptz
          AND COALESCE(pe.submitted_at, pe.graded_at, pe.updated_at) < $4::timestamptz

        UNION ALL

        SELECT pp.id,
               'ai_practice'::text AS kind,
               pp.id AS entity_id,
               COALESCE(pp.completed_at, pp.updated_at) AS ts,
               'Cụm từ thực chiến: ' || pp.module_key AS title,
               'speaking'::text AS skill,
               pp.practice_score_pct::float8 AS score,
               CASE WHEN pp.practice_score_pct IS NOT NULL THEN 100::float8 ELSE NULL::float8 END AS score_max,
               CASE WHEN pp.practice_score_pct IS NOT NULL THEN '%'::text ELSE NULL::text END AS unit_label,
               CASE WHEN pp.completed_at IS NOT NULL THEN 'completed'::text ELSE 'in_progress'::text END AS status,
               NULL::int AS duration_minutes,
               NULL::boolean AS has_notes,
               CARDINALITY(pp.completed_steps)::int AS attempt_no,
               NULL::float8 AS extra_score,
               NULL::float8 AS extra_max,
               NULL::int AS turn_count,
               NULL::text AS achieved_cefr,
               NULL::text AS mastery_decision,
               NULL::jsonb AS summary_payload
        FROM ai_phrase_practice_progress pp
        WHERE pp.enrollment_id = $1
          AND pp.student_id = $2
          AND CARDINALITY(pp.completed_steps) > 0
          AND COALESCE(pp.completed_at, pp.updated_at) >= $3::timestamptz
          AND COALESCE(pp.completed_at, pp.updated_at) < $4::timestamptz

        UNION ALL

        SELECT vp.id,
               'ai_practice'::text AS kind,
               vp.id AS entity_id,
               COALESCE(vp.completed_at, vp.updated_at) AS ts,
               'Video & Shadowing: ' || vp.video_key AS title,
               'listening'::text AS skill,
               vp.best_score_pct::float8 AS score,
               CASE WHEN vp.best_score_pct IS NOT NULL THEN 100::float8 ELSE NULL::float8 END AS score_max,
               CASE WHEN vp.best_score_pct IS NOT NULL THEN '%'::text ELSE NULL::text END AS unit_label,
               CASE WHEN vp.completed_at IS NOT NULL THEN 'completed'::text ELSE 'in_progress'::text END AS status,
               NULL::int AS duration_minutes,
               NULL::boolean AS has_notes,
               vp.attempts_count::int AS attempt_no,
               NULL::float8 AS extra_score,
               NULL::float8 AS extra_max,
               NULL::int AS turn_count,
               NULL::text AS achieved_cefr,
               NULL::text AS mastery_decision,
               NULL::jsonb AS summary_payload
        FROM ai_video_shadowing_progress vp
        WHERE vp.enrollment_id = $1
          AND vp.student_id = $2
          AND vp.completed_segments > 0
          AND COALESCE(vp.completed_at, vp.updated_at) >= $3::timestamptz
          AND COALESCE(vp.completed_at, vp.updated_at) < $4::timestamptz

        UNION ALL

        SELECT a.id,
               'assessment'::text AS kind,
               a.id AS entity_id,
               a.published_at AS ts,
               COALESCE(rd.title, 'Đánh giá năng lực')::text AS title,
               NULL::text AS skill,
               (SELECT AVG(sc.score)::float8 FROM assessment_scores sc WHERE sc.assessment_id = a.id) AS score,
               rd.scale_max::float8 AS score_max,
               rd.unit_label::text AS unit_label,
               a.status::text AS status,
               NULL::int AS duration_minutes,
               NULL::boolean AS has_notes,
               NULL::int AS attempt_no,
               NULL::float8 AS extra_score,
               NULL::float8 AS extra_max,
               NULL::int AS turn_count,
               NULL::text AS achieved_cefr,
               NULL::text AS mastery_decision,
               NULL::jsonb AS summary_payload
        FROM assessments a
        LEFT JOIN rubric_definitions rd ON rd.version = a.rubric_version
        WHERE $5::boolean
          AND a.enrollment_id = $1
          AND a.status = 'published'
          AND a.published_at IS NOT NULL
          AND a.published_at >= $3::timestamptz
          AND a.published_at < $4::timestamptz

        UNION ALL

        SELECT p.id,
               'learning_plan'::text AS kind,
               p.id AS entity_id,
               p.published_at AS ts,
               p.goal::text AS title,
               NULL::text AS skill,
               NULL::float8 AS score,
               NULL::float8 AS score_max,
               NULL::text AS unit_label,
               p.status::text AS status,
               NULL::int AS duration_minutes,
               NULL::boolean AS has_notes,
               p.revision::int AS attempt_no,
               NULL::float8 AS extra_score,
               NULL::float8 AS extra_max,
               NULL::int AS turn_count,
               NULL::text AS achieved_cefr,
               NULL::text AS mastery_decision,
               NULL::jsonb AS summary_payload
        FROM learning_plans p
        WHERE $5::boolean
          AND p.enrollment_id = $1
          AND p.status IN ('published', 'retired')
          AND p.published_at IS NOT NULL
          AND p.published_at >= $3::timestamptz
          AND p.published_at < $4::timestamptz

        UNION ALL

        SELECT e.id,
               'goal_evidence'::text AS kind,
               i.id AS entity_id,
               e.created_at AS ts,
               i.objective::text AS title,
               i.skill::text AS skill,
               e.source_score::float8 AS score,
               CASE WHEN e.source_score IS NOT NULL THEN 100::float8 ELSE NULL::float8 END AS score_max,
               CASE WHEN e.source_score IS NOT NULL THEN 'điểm'::text ELSE NULL::text END AS unit_label,
               e.attainment::text AS status,
               NULL::int AS duration_minutes,
               NULL::boolean AS has_notes,
               NULL::int AS attempt_no,
               NULL::float8 AS extra_score,
               NULL::float8 AS extra_max,
               NULL::int AS turn_count,
               NULL::text AS achieved_cefr,
               NULL::text AS mastery_decision,
               NULL::jsonb AS summary_payload
        FROM learning_goal_evidence e
        JOIN learning_plan_items i ON i.id = e.item_id
        JOIN learning_plans p ON p.id = i.plan_id
        WHERE $5::boolean
          AND p.enrollment_id = $1
          AND p.published_at IS NOT NULL
          AND e.created_at >= $3::timestamptz
          AND e.created_at < $4::timestamptz
      )
    `;

    const countRows = (
      await sql.query<{ kind: StudyActivityKind; cnt: number }>(
        `${unifiedCte}
         SELECT kind, COUNT(*)::int AS cnt
         FROM unified_activities
         GROUP BY kind`,
        [
          params.enrollmentId,
          params.studentId,
          params.fromIso,
          params.toExclusiveIso,
          params.includeMilestones,
        ],
      )
    ).rows;

    const counts = emptyStudyActivityCounts();
    let allCount = 0;
    for (const row of countRows) {
      if (Object.hasOwn(counts, row.kind)) {
        counts[row.kind] = row.cnt;
        allCount += row.cnt;
      }
    }

    const rows = (
      await sql.query<RawStudyActivityRecord>(
        `${unifiedCte}
         SELECT id,
                kind,
                entity_id,
                to_char(ts AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS occurred_at,
                title,
                skill,
                score,
                score_max,
                unit_label,
                status,
                duration_minutes,
                has_notes,
                attempt_no,
                extra_score,
                extra_max,
                turn_count,
                achieved_cefr,
                mastery_decision,
                summary_payload
         FROM unified_activities
         WHERE ($6::text IS NULL OR kind = $6)
         ORDER BY ts DESC, id DESC
         LIMIT $7`,
        [
          params.enrollmentId,
          params.studentId,
          params.fromIso,
          params.toExclusiveIso,
          params.includeMilestones,
          params.kind ?? null,
          params.limit,
        ],
      )
    ).rows;

    const totalCount = params.kind ? counts[params.kind] : allCount;
    return { rows, counts_by_kind: counts, total_count: totalCount };
  }

  async listInProgressStudyItems(
    sql: SqlClient,
    enrollmentId: string,
    studentId: string,
    asOfIso: string,
  ): Promise<{
    examAttempts: RawInProgressExamAttempt[];
    practiceSessions: RawInProgressPracticeSession[];
  }> {
    const examAttempts = (
      await sql.query<RawInProgressExamAttempt>(
        `SELECT ea.id,
                ep.title AS paper_title,
                ea.attempt_mode,
                CASE
                  WHEN jsonb_typeof(ea.answers) = 'object'
                  THEN (SELECT COUNT(*)::int FROM jsonb_object_keys(ea.answers))
                  ELSE 0
                END AS answered_count,
                COALESCE(array_length(ea.question_ids, 1), 0)::int AS total_questions,
                ${TS('ea.started_at', 'started_at')}
         FROM exam_attempts ea
         JOIN exam_papers ep ON ep.id = ea.paper_id
         WHERE ea.enrollment_id = $1
           AND ea.student_id = $2
           AND ea.status = 'in_progress'
           AND (ea.expires_at IS NULL OR ea.expires_at > $3::timestamptz)
         ORDER BY ea.started_at DESC, ea.id DESC
         LIMIT 4`,
        [enrollmentId, studentId, asOfIso],
      )
    ).rows;

    const practiceSessions = (
      await sql.query<RawInProgressPracticeSession>(
        `SELECT s.id,
                s.enrollment_id,
                s.skill,
                s.topic_title,
                s.status,
                ${TS('s.created_at', 'created_at')}
         FROM ai_practice_sessions s
         WHERE s.enrollment_id = $1
           AND s.student_id = $2
           AND s.status IN ('ready', 'in_progress')
           AND (s.expires_at IS NULL OR s.expires_at > $3::timestamptz)
         ORDER BY s.created_at DESC, s.id DESC
         LIMIT 4`,
        [enrollmentId, studentId, asOfIso],
      )
    ).rows;

    return { examAttempts, practiceSessions };
  }

  async findSentenceDrillSources(
    sql: SqlClient,
    enrollmentId: string,
    studentId: string,
  ): Promise<{
    lessonErrors: SentenceDrillLessonErrorSource[];
    reviewCards: SentenceDrillReviewCardSource[];
    goals: SentenceDrillGoalSource[];
    cefrLevel: string | null;
  }> {
    const lessonErrors = (
      await sql.query<SentenceDrillLessonErrorSource>(
        `SELECT ei.id,
                ei.category,
                ei.learner_expression,
                ei.corrected_expression,
                ei.explanation,
                to_char(COALESCE(l.ended_at, l.starts_at) AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS lesson_date
         FROM lesson_error_items ei
         JOIN lesson_notes ln ON ln.lesson_id = ei.lesson_id
         JOIN lessons l ON l.id = ln.lesson_id
         WHERE l.enrollment_id = $1
         ORDER BY ln.updated_at DESC, ei.sequence_no ASC
         LIMIT 15`,
        [enrollmentId],
      )
    ).rows;

    const reviewCards = (
      await sql.query<SentenceDrillReviewCardSource>(
        `SELECT id,
                source_type,
                skill,
                category,
                prompt_front,
                answer_back,
                example_sentence
         FROM ai_practice_review_cards
         WHERE enrollment_id = $1
           AND student_id = $2
           AND status <> 'archived'
           AND example_sentence IS NOT NULL
           AND length(btrim(example_sentence)) >= 14
         ORDER BY (status = 'active') DESC, due_at ASC, created_at DESC, id DESC
         LIMIT 20`,
        [enrollmentId, studentId],
      )
    ).rows;

    const goals = (
      await sql.query<SentenceDrillGoalSource>(
        `SELECT i.id,
                i.skill,
                i.objective,
                i.sequence_no
         FROM learning_plan_items i
         JOIN learning_plans p ON p.id = i.plan_id
         LEFT JOIN learning_stage_progress sp ON sp.item_id = i.id
         WHERE p.enrollment_id = $1
           AND p.status = 'published'
           AND COALESCE(sp.status, 'not_started') <> 'completed'
         ORDER BY i.sequence_no ASC
         LIMIT 8`,
        [enrollmentId],
      )
    ).rows;

    const profileRow = (
      await sql.query<{ cefr_target: string | null }>(
        `SELECT cefr_target FROM student_profiles WHERE user_id = $1`,
        [studentId],
      )
    ).rows[0];

    return {
      lessonErrors,
      reviewCards,
      goals,
      cefrLevel: profileRow?.cefr_target ?? null,
    };
  }
}
