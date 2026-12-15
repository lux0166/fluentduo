import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { DatabaseError } from 'pg';
import { z } from 'zod';
import type { Actor } from '../../../shared/authorization/actor';
import { isAdminWithAnyPermission, requireRole } from '../../../shared/authorization/actor';
import {
  MemoryThrottleStore,
  Throttle,
  ThrottleStore,
} from '../../../shared/authorization/throttle-store';
import { Clock } from '../../../shared/clock/clock';
import { AppConfig } from '../../../shared/config/app-config';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
import { Pagination } from '../../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { Idempotency } from '../../../shared/idempotency/idempotency';
import { requireFirstPurchasePayment } from '../../academics/first-purchase.policy';
import { appendAudit } from '../../audit/audit.public';
import type { RubricCriterion, RubricMetadata, Skill } from '../../learning/learning.public';
import { summarizeStages } from '../../learning/domain/stage-progress';
import { deliverNotification } from '../../notifications/notifications.public';
import { lessonFor } from '../../scheduling/scheduling.public';
import type { WritingTaskType } from '../ai.dto';
import type {
  CoachAskInput,
  CoachAskView,
  CreatePracticeAttemptInput,
  CreatePracticeSessionInput,
  CreateReviewCardInput,
  DictionaryBatchLookupInput,
  DictionaryBatchLookupView,
  DictionaryLookupQuery,
  DictionaryLookupView,
  LessonVocabListView,
  ListeningAudioSynthesisView,
  ListPracticeSessionsQuery,
  ListReviewCardsQuery,
  PatchReviewCardInput,
  PracticeAttemptSubmitView,
  PracticeAttemptView,
  PracticeRecommendationsView,
  PracticeSessionListView,
  PracticeSessionView,
  PracticeSkill,
  PushLessonVocabBatchInput,
  PushLessonVocabBatchView,
  ReviewCardDecisionInput,
  ReviewCardDecisionView,
  ReviewCardListView,
  ReviewCardMutationView,
  ReviewCardView,
  SentenceDrillsQuery,
  SentenceDrillsView,
  SpeakingPartKind,
  StudyActivitiesQuery,
  StudyActivitiesView,
  StudySummaryView,
  TeacherVocabCardView,
  TranslateSelectionInput,
  TranslateSelectionView,
} from '../ai-practice.dto';
import { listeningPromptStoredSchema } from '../ai-practice.dto';
import {
  buildCoachPromptMessages,
  buildFixtureCoachOutput,
  COACH_ASK_JSON_SCHEMA,
  validateCoachModelOutput,
} from '../domain/coach-policy';
import { scrubSensitiveText } from '../domain/context-sanitizer';
import {
  buildDailyStudyPlan,
  buildInProgressStudyItems,
  computeActivityHeatmap,
  computeActivityHeatmapWindow,
  computeDailyActivity14d,
  computeDailyActivity14dWindow,
  computePracticeSkillProgress,
  computeStudyStreak,
  computeWeeklyStudyWindow,
  formatStudyActivityRecord,
  resolveRoadmapFocus,
  resolveStudyActivityWindow,
  toVietnamDateKey,
} from '../domain/study-loop-policy';
import {
  buildDictionaryAiPrompt,
  buildFallbackDictionaryEntry,
  buildFallbackSelectionTranslation,
  buildSelectionTranslateAiPrompt,
  DICTIONARY_AI_JSON_SCHEMA,
  lookupCuratedDictionary,
  sanitizeDictionaryWord,
  sanitizeSelectionText,
  TRANSLATE_SELECTION_AI_JSON_SCHEMA,
  validateAiDictionaryPayload,
  validateAiSelectionTranslationPayload,
} from '../domain/dictionary-policy';
import { buildSentenceDrills } from '../domain/sentence-drill-policy';
import {
  buildObjectiveAttemptErrorsForReviewCards,
  buildRecommendationsList,
  computePracticeContextHash,
  computeWeakestSkills,
  maskPromptPayloadForLearner,
  PRACTICE_PROMPT_VERSION,
  resolveAnalyticRubricVersion,
  resolvePracticeAccess,
  sanitizeEssayText,
  scoreListeningAttempt,
  scoreReadingAttempt,
  validateAudioAttemptPayload,
} from '../domain/practice-policy';
import {
  computeFsrsIntervalPreviews,
  computeFsrsRetrievability,
  computeFsrsReviewTransition,
} from '../domain/fsrs-policy';
import type { PracticeGenerationContext } from '../domain/practice-policy';
import { AiProviderException, AiProviderRegistry } from '../infrastructure/ai-provider';
import { AiPracticeRepository } from '../infrastructure/ai-practice.repository';
import type {
  PracticeAttemptRow,
  PracticeSessionRow,
  ReviewCardRow,
  TeacherVocabCardRow,
} from '../infrastructure/ai-practice.repository';
import { AiPracticeWorkerService } from './ai-practice-worker.service';
import { AiSettingsService, appConfigToResolved } from './ai-settings.service';
import type { ResolvedAiConfig } from './ai-settings.service';
import { KnowledgeGraphService } from './knowledge-graph.service';

const VN_DATE_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function startOfVnDayIso(now: Date): string {
  const day = VN_DATE_FORMAT.format(now);
  return new Date(`${day}T00:00:00+07:00`).toISOString();
}

const SYSTEM_RETRYABLE_ATTEMPT_ERRORS = new Set([
  'AI_INVALID_OUTPUT',
  'AI_PROVIDER_ERROR',
  'AI_TIMEOUT',
]);

function findReusableFailedAttempt(
  attempts: readonly PracticeAttemptRow[],
): PracticeAttemptRow | null {
  const latest = attempts[attempts.length - 1];
  if (
    latest &&
    latest.status === 'failed' &&
    latest.error_code !== null &&
    SYSTEM_RETRYABLE_ATTEMPT_ERRORS.has(latest.error_code)
  ) {
    return latest;
  }
  return null;
}

function mapAttemptRow(row: PracticeAttemptRow): PracticeAttemptView {
  return {
    id: row.id,
    session_id: row.session_id,
    attempt_number: row.attempt_number,
    submission_payload: row.submission_payload,
    transcript_text: row.transcript_text,
    ai_feedback_payload: row.ai_feedback_payload,
    rubric_version: row.rubric_version,
    criteria_evaluated: row.criteria_evaluated,
    criteria_omitted: row.criteria_omitted,
    overall_band_estimate: row.overall_band_estimate,
    grading_mode: row.grading_mode,
    status: row.status,
    provider_name: row.provider_name,
    model_name: row.model_name,
    error_code: row.error_code,
    created_at: row.created_at,
    completed_at: row.completed_at,
  };
}

function mapReviewCardRow(row: ReviewCardRow, nowOrMs: Date | number): ReviewCardView {
  const now = nowOrMs instanceof Date ? nowOrMs : new Date(nowOrMs);
  return {
    id: row.id,
    enrollment_id: row.enrollment_id,
    student_id: row.student_id,
    source_type: row.source_type,
    source_id: row.source_id,
    skill: row.skill,
    category: row.category,
    prompt_front: row.prompt_front,
    answer_back: row.answer_back,
    example_sentence: row.example_sentence,
    learning_plan_item_id: row.learning_plan_item_id,
    deck_name: row.deck_name ?? null,
    leitner_box: row.leitner_box,
    due_at: row.due_at,
    last_reviewed_at: row.last_reviewed_at,
    repetitions: row.repetitions,
    lapses: row.lapses,
    status: row.status,
    is_due: row.status === 'active' && Date.parse(row.due_at) <= now.getTime(),
    fsrs_state: row.fsrs_state,
    fsrs_stability: row.fsrs_stability,
    fsrs_difficulty: row.fsrs_difficulty,
    fsrs_retrievability: computeFsrsRetrievability(row, now),
    interval_previews: computeFsrsIntervalPreviews(row, now),
    version: row.version,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapTeacherVocabCardRow(row: TeacherVocabCardRow): TeacherVocabCardView {
  return {
    id: row.id,
    enrollment_id: row.enrollment_id,
    student_id: row.student_id,
    source_type: row.source_type,
    source_lesson_id: row.source_lesson_id,
    created_by: row.created_by,
    skill: row.skill,
    category: row.category,
    prompt_front: row.prompt_front,
    answer_back: row.answer_back,
    example_sentence: row.example_sentence,
    learning_plan_item_id: row.learning_plan_item_id,
    leitner_box: row.leitner_box,
    due_at: row.due_at,
    status: row.status,
    version: row.version,
    created_at: row.created_at,
  };
}

function resolveWritingTaskCode(promptPayload: unknown): WritingTaskType | null {
  if (typeof promptPayload !== 'object' || promptPayload === null) return null;
  const raw = Reflect.get(promptPayload, 'writing_task_type');
  if (raw === 'general_writing' || raw === 'ielts_writing_task1' || raw === 'ielts_writing_task2') {
    return raw;
  }
  const ctx = Reflect.get(promptPayload, '_context');
  if (typeof ctx === 'object' && ctx !== null) {
    const ctxType = Reflect.get(ctx, 'writing_task_type');
    if (
      ctxType === 'general_writing' ||
      ctxType === 'ielts_writing_task1' ||
      ctxType === 'ielts_writing_task2'
    ) {
      return ctxType;
    }
  }
  return null;
}

const TTS_USER_LIMIT_PER_HOUR = 15;
const TTS_WINDOW_MS = 60 * 60 * 1000;
const COACH_USER_LIMIT_PER_HOUR = 20;
const DICTIONARY_USER_LIMIT_PER_HOUR = 120;
const DICTIONARY_LIVE_AI_LIMIT_PER_HOUR = 40;

const MAX_DICTIONARY_AI_CACHE_ENTRIES = 500;
const DICTIONARY_AI_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

@Injectable()
export class AiPracticeService {
  private readonly ttsThrottle: Throttle;
  private readonly coachThrottle: Throttle;
  private readonly dictionaryThrottle: Throttle;
  private readonly dictionaryLiveAiThrottle: Throttle;
  private readonly inFlightAudio = new Map<string, Promise<ListeningAudioSynthesisView>>();
  private readonly dictionaryAiCache = new Map<
    string,
    { expiresAtMs: number; entry: DictionaryLookupView }
  >();

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Pagination) private readonly pagination: Pagination,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(AiPracticeRepository) private readonly repo: AiPracticeRepository,
    @Inject(AiProviderRegistry) private readonly providers: AiProviderRegistry,
    @Inject(AiPracticeWorkerService) private readonly worker: AiPracticeWorkerService,
    @Optional()
    @Inject(ThrottleStore)
    throttleStore: ThrottleStore = new MemoryThrottleStore(),
    @Optional() @Inject(AiSettingsService) private readonly settings?: AiSettingsService,
    @Optional()
    @Inject(KnowledgeGraphService)
    private readonly knowledgeGraph?: KnowledgeGraphService,
  ) {
    this.ttsThrottle = new Throttle(throttleStore, TTS_USER_LIMIT_PER_HOUR, TTS_WINDOW_MS);
    this.coachThrottle = new Throttle(throttleStore, COACH_USER_LIMIT_PER_HOUR, TTS_WINDOW_MS);
    this.dictionaryThrottle = new Throttle(
      throttleStore,
      DICTIONARY_USER_LIMIT_PER_HOUR,
      TTS_WINDOW_MS,
    );
    this.dictionaryLiveAiThrottle = new Throttle(
      throttleStore,
      DICTIONARY_LIVE_AI_LIMIT_PER_HOUR,
      TTS_WINDOW_MS,
    );
  }

  private currentConfig(): ResolvedAiConfig {
    return this.settings ? this.settings.getEffectiveSync() : appConfigToResolved(this.config);
  }

  private async effectiveConfig(): Promise<ResolvedAiConfig> {
    return this.settings ? this.settings.getEffective() : appConfigToResolved(this.config);
  }

  private async assertEnrollmentAiConsent(
    sql: SqlClient,
    enrollmentId: string,
    lockMode: 'none' | 'share' = 'share',
  ): Promise<void> {
    const consent = await this.repo.findAiConsent(sql, enrollmentId, lockMode);
    const allowed = consent ? consent.allowed : this.currentConfig().consent_default === 'allowed';
    if (!allowed) {
      throw new AppError(409, 'AI_CONSENT_REQUIRED');
    }
  }

  private toSessionView(
    row: PracticeSessionRow,
    attempts: readonly PracticeAttemptRow[],
    rubric: RubricMetadata,
    criteria: readonly RubricCriterion[],
    asOf: Date = this.clock.now(),
  ): PracticeSessionView {
    const hasSucceededAttempt = attempts.some((a) => a.status === 'succeeded');
    const isEffectivelyExpired =
      (row.status === 'ready' || row.status === 'in_progress') &&
      row.expires_at !== null &&
      Date.parse(row.expires_at) <= asOf.getTime();
    const effectiveStatus = isEffectivelyExpired ? 'expired' : row.status;
    return {
      id: row.id,
      enrollment_id: row.enrollment_id,
      student_id: row.student_id,
      skill: row.skill,
      mode: row.mode,
      rubric_version: row.rubric_version,
      resolved_rubric: rubric,
      rubric_criteria: [...criteria],
      topic_title: row.topic_title,
      focus_goal_id: row.focus_goal_id,
      source_lesson_error_id: row.source_lesson_error_id,
      source_takeaway_id: row.source_takeaway_id,
      difficulty_band: row.difficulty_band,
      prompt_payload: maskPromptPayloadForLearner(
        row.prompt_payload,
        effectiveStatus,
        hasSucceededAttempt,
        this.currentConfig().audio_mode,
      ),
      status: effectiveStatus,
      provider_name: row.provider_name,
      model_name: row.model_name,
      prompt_version: row.prompt_version,
      source_context_hash: row.source_context_hash,
      error_code: row.error_code,
      version: row.version,
      created_at: row.created_at,
      expires_at: row.expires_at,
      attempts: attempts.map(mapAttemptRow),
    };
  }

  private async loadSessionView(
    sql: SqlClient,
    row: PracticeSessionRow,
  ): Promise<PracticeSessionView> {
    const attemptsMap = await this.repo.listAttemptsForSessions(sql, [row.id]);
    const rubric = required(await this.repo.findRubricMetadata(sql, row.rubric_version));
    const taskCode = row.skill === 'writing' ? resolveWritingTaskCode(row.prompt_payload) : null;
    const criteria = await this.repo.listRubricCriteria(
      sql,
      row.rubric_version,
      row.skill,
      taskCode,
    );
    return this.toSessionView(row, attemptsMap.get(row.id) ?? [], rubric, criteria);
  }

  private async computeRecommendationContext(
    sql: SqlClient,
    actor: Actor,
    enrollment: Awaited<ReturnType<AiPracticeRepository['findEnrollment']>> & object,
    now: Date,
  ) {
    const practiceAccess = resolvePracticeAccess(enrollment.status, enrollment.onboarding_status);
    const assessmentContext = await this.repo.findLatestAssessmentContext(sql, enrollment.id);
    const planSummary = await this.repo.findPublishedPlanSummary(sql, enrollment.id);
    const errorSignals = await this.repo.findLessonErrorSignals(sql, enrollment.id);
    const recentPracticeScores =
      practiceAccess === 'full'
        ? await this.repo.findRecentPracticeSkillScores(sql, enrollment.id, enrollment.student_id)
        : [];

    const rubricVersion = resolveAnalyticRubricVersion({
      latestAssessmentRubric: assessmentContext.rubric_version,
      courseTitle: enrollment.course_title_snapshot,
      courseCode: enrollment.course_code,
      targetDescription: enrollment.target_description,
      planGoal: planSummary?.goal ?? null,
    });
    const resolvedRubric = required(await this.repo.findRubricMetadata(sql, rubricVersion));

    const graphSnapshot =
      practiceAccess === 'full'
        ? await this.knowledgeGraph?.loadAiSnapshot(sql, enrollment.id, now)
        : null;
    const atRiskFsrsCountBySkill: Partial<Record<Skill, number>> = {};
    const weakCriteriaBySkill: Partial<Record<Skill, string[]>> = {};
    if (graphSnapshot) {
      for (const item of graphSnapshot.skill_summary) {
        if (item.at_risk_cards > 0) {
          atRiskFsrsCountBySkill[item.skill] = item.at_risk_cards;
        }
      }
      for (const wc of graphSnapshot.weak_criteria) {
        const existing = weakCriteriaBySkill[wc.skill] ?? [];
        existing.push(wc.title);
        weakCriteriaBySkill[wc.skill] = existing;
      }
    }

    const weakestSkills = computeWeakestSkills({
      enrollmentStatus: enrollment.status,
      onboardingStatus: enrollment.onboarding_status,
      latestAssessmentScores: assessmentContext.scores,
      incompletePlanSkills: planSummary?.incomplete_items ?? [],
      lessonErrorCountBySkill: errorSignals.errorCountBySkill,
      recentPracticeScores,
      atRiskFsrsCountBySkill,
      weakCriteriaBySkill,
    });

    const dueReviewCount = await this.repo.countDueReviewCards(
      sql,
      enrollment.id,
      enrollment.student_id,
      now.toISOString(),
    );
    const aiEnabled = this.providers.isEnabled();
    const consent = await this.repo.findAiConsent(sql, enrollment.id);
    const aiConsentAllowed = consent
      ? consent.allowed
      : this.currentConfig().consent_default === 'allowed';
    const aiConsentVersion = consent ? consent.version : 0;

    const recommendations = buildRecommendationsList({
      aiEnabled,
      aiConsentAllowed,
      practiceAccess,
      rubricVersion,
      weakestSkills,
      incompleteGoals: planSummary?.incomplete_items ?? [],
      latestError: errorSignals.latestError,
      latestTakeaway: errorSignals.latestTakeaway,
    });

    return {
      practiceAccess,
      assessmentContext,
      resolvedRubric,
      weakestSkills,
      dueReviewCount,
      aiEnabled,
      aiConsentAllowed,
      aiConsentVersion,
      recommendations,
    };
  }

  async getRecommendations(
    actor: Actor,
    enrollmentId: string,
  ): Promise<PracticeRecommendationsView> {
    requireRole(actor, 'student');
    const effective = await this.effectiveConfig();
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await this.repo.findEnrollment(tx, enrollmentId);
      if (!enrollment || enrollment.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }

      const now = this.clock.now();
      const ctx = await this.computeRecommendationContext(tx, actor, enrollment, now);
      const dayStart = startOfVnDayIso(now);
      const [sessionUsed, convUsed] = await Promise.all([
        this.repo.countStudentSessionsSince(tx, actor.id, dayStart),
        this.repo.countStudentConversationsSince(tx, actor.id, dayStart),
      ]);
      const dailyUsed = sessionUsed + convUsed;

      return {
        enrollment_id: enrollment.id,
        ai_enabled: ctx.aiEnabled,
        ai_consent_allowed: ctx.aiConsentAllowed,
        ai_consent_version: ctx.aiConsentVersion,
        execution_mode: ctx.aiEnabled ? effective.execution_mode : 'disabled',
        audio_mode: effective.audio_mode,
        supported_audio_mimes: this.providers.supportedAudioUploadMimes(),
        onboarding_status: enrollment.onboarding_status,
        practice_access: ctx.practiceAccess,
        resolved_rubric: ctx.resolvedRubric,
        weakest_skills: ctx.weakestSkills,
        due_review_count: ctx.dueReviewCount,
        daily_limit: effective.learner_daily_limit,
        daily_used: dailyUsed,
        recommendations: ctx.recommendations,
      };
    });
  }

  async getStudySummary(actor: Actor, enrollmentId: string): Promise<StudySummaryView> {
    const isAdmin = isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
    const isTeacher = actor.roles.includes('teacher');
    const isStudent = actor.roles.includes('student');
    if (!isAdmin && !isTeacher && !isStudent) {
      throw new AppError(403, 'FORBIDDEN');
    }
    await this.effectiveConfig();
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await this.repo.findEnrollment(tx, enrollmentId);
      if (!enrollment) {
        throw new AppError(404, 'NOT_FOUND');
      }
      const isStudentOwner = isStudent && enrollment.student_id === actor.id;
      const isMentorOwner =
        isTeacher && enrollment.mentor_id === actor.id && enrollment.student_id !== actor.id;
      let isLessonTeacher = false;
      if (
        !isAdmin &&
        !isStudentOwner &&
        !isMentorOwner &&
        isTeacher &&
        enrollment.student_id !== actor.id
      ) {
        const lessonMatch = (
          await tx.query<{ has_lesson: boolean }>(
            `SELECT EXISTS(
               SELECT 1 FROM lesson_details l
               WHERE l.enrollment_id = $1 AND l.teacher_id = $2 AND l.status <> 'cancelled'
             ) AS has_lesson`,
            [enrollmentId, actor.id],
          )
        ).rows[0];
        isLessonTeacher = Boolean(lessonMatch?.has_lesson);
      }
      if (!isAdmin && !isStudentOwner && !isMentorOwner && !isLessonTeacher) {
        if (isTeacher && !isStudent) {
          throw new AppError(403, 'FORBIDDEN');
        }
        throw new AppError(404, 'NOT_FOUND');
      }

      const targetStudentId = enrollment.student_id;
      const now = this.clock.now();
      const nowIso = now.toISOString();
      const todayKey = toVietnamDateKey(now);
      const activity14dWindow = computeDailyActivity14dWindow(now);
      const recentSinceIso = new Date(
        Math.min(Date.parse(activity14dWindow.sinceIso), now.getTime() - 14 * 86_400_000),
      ).toISOString();
      const heatmapWindow = computeActivityHeatmapWindow(now, 36);

      const weeklyGoalDays = await this.repo.findStudentWeeklyGoalDays(tx, targetStudentId);
      const activeDateKeys = await this.repo.listEnrollmentActiveDateKeys(
        tx,
        enrollmentId,
        targetStudentId,
      );
      const activityRows = await this.repo.listEnrollmentActivityInstants(
        tx,
        enrollmentId,
        targetStudentId,
        recentSinceIso,
      );
      const dailyActivityCounts = await this.repo.listEnrollmentDailyActivityCounts(
        tx,
        enrollmentId,
        targetStudentId,
        heatmapWindow.sinceIso,
        heatmapWindow.untilExclusiveIso,
      );
      const allTimeTotals =
        typeof this.repo.getAllTimeStudyTotals === 'function'
          ? await this.repo.getAllTimeStudyTotals(tx, enrollmentId)
          : { total_study_minutes: 0, total_lessons_completed: 0 };
      const inProgressRaw =
        typeof this.repo.listInProgressStudyItems === 'function'
          ? await this.repo.listInProgressStudyItems(tx, enrollmentId, targetStudentId, nowIso)
          : { examAttempts: [], practiceSessions: [] };
      const publishedPlan = await this.repo.findPublishedPlanWithStages(tx, enrollmentId);
      const openCheckpoint = await this.repo.findOpenReassessmentCheckpoint(tx, enrollmentId);
      const schedulingContext = await this.repo.findStudyPlanSchedulingContext(
        tx,
        enrollmentId,
        nowIso,
      );
      const cardSummary = await this.repo.getReviewCardSummary(
        tx,
        enrollmentId,
        targetStudentId,
        nowIso,
      );
      const learnerSavedCount = await this.repo.countLearnerSavedCards(
        tx,
        enrollmentId,
        targetStudentId,
      );
      const recCtx = await this.computeRecommendationContext(tx, actor, enrollment, now);
      const scoreHistory = await this.repo.listPracticeScoreHistory(
        tx,
        enrollmentId,
        targetStudentId,
      );

      const streak = computeStudyStreak(activeDateKeys, now);
      const weeklyGoal = computeWeeklyStudyWindow(
        activityRows.map((row) => row.occurred_at),
        weeklyGoalDays,
        now,
      );
      const activityHeatmap = computeActivityHeatmap(dailyActivityCounts, now, 36);
      const dailyActivity14d = computeDailyActivity14d(activityRows, now);
      const inProgressItems = buildInProgressStudyItems({
        enrollmentId: enrollment.id,
        examAttempts: inProgressRaw.examAttempts,
        practiceSessions: inProgressRaw.practiceSessions,
        limit: 4,
      });

      let reviewedTodayCount = 0;
      const practiceSkillsTodaySet = new Set<PracticeSkill>();
      for (const row of activityRows) {
        if (toVietnamDateKey(row.occurred_at) !== todayKey) continue;
        if (row.kind === 'review_log') reviewedTodayCount += 1;
        else if (row.kind === 'ai_practice' && row.skill) practiceSkillsTodaySet.add(row.skill);
      }
      const practiceAttemptSkillsToday = [...practiceSkillsTodaySet];

      const stageSummary = publishedPlan ? summarizeStages(publishedPlan.rows, now) : null;
      const skillByItemId = new Map(
        publishedPlan?.rows.map((row) => [row.item_id, row.skill]) ?? [],
      );
      const roadmap = resolveRoadmapFocus({
        enrollmentStatus: enrollment.status,
        onboardingStatus: enrollment.onboarding_status,
        publishedPlan:
          publishedPlan && stageSummary
            ? {
                id: publishedPlan.id,
                revision: publishedPlan.revision,
                goal: publishedPlan.goal,
                stageSummary: {
                  items: stageSummary.items.map((item) => ({
                    item_id: item.item_id,
                    sequence_no: item.sequence_no,
                    skill: skillByItemId.get(item.item_id) ?? 'speaking',
                    objective: item.objective,
                    target_date: item.target_date,
                    status: item.status,
                    overdue: item.overdue,
                  })),
                  summary: stageSummary.summary,
                },
              }
            : null,
        openReassessmentCheckpoint: openCheckpoint,
        now,
      });

      const dailyPlan = buildDailyStudyPlan({
        enrollmentId: enrollment.id,
        mentorId: enrollment.mentor_id,
        hasAvailableCredits: schedulingContext.hasAvailableCredits,
        hasScheduledDiagnosticLesson: schedulingContext.hasScheduledDiagnosticLesson,
        roadmap,
        urgentAssignment: schedulingContext.urgentAssignment,
        upcomingLesson48h: schedulingContext.upcomingLesson48h,
        dueReviewCount: recCtx.dueReviewCount,
        reviewedTodayCount,
        practiceAttemptSkillsToday,
        recommendations: recCtx.recommendations,
      });

      const skillProgress = computePracticeSkillProgress(
        scoreHistory,
        recCtx.assessmentContext.scores,
      );

      return {
        enrollment_id: enrollment.id,
        as_of_date: todayKey,
        timezone: 'Asia/Ho_Chi_Minh',
        streak,
        weekly_goal: weeklyGoal,
        roadmap,
        daily_plan: dailyPlan,
        vocab_deck: {
          due_count: recCtx.dueReviewCount,
          active_count: cardSummary.active_count,
          mastered_count: cardSummary.mastered_count,
          learner_saved_count: learnerSavedCount,
          reviewed_today_count: reviewedTodayCount,
          long_term_mastered_count: cardSummary.long_term_mastered_count ?? 0,
          learning_count: cardSummary.learning_count ?? 0,
        },
        skill_progress: skillProgress,
        activity_heatmap: activityHeatmap,
        daily_activity_14d: dailyActivity14d,
        in_progress_items: inProgressItems,
        total_study_minutes: allTimeTotals.total_study_minutes,
        total_lessons_completed: allTimeTotals.total_lessons_completed,
        all_time_active_days: activeDateKeys.length,
      };
    });
  }

  async lookupDictionary(
    actor: Actor,
    input: DictionaryLookupQuery,
  ): Promise<DictionaryLookupView> {
    const allowedRole =
      actor.roles.includes('student') ||
      actor.roles.includes('teacher') ||
      actor.roles.includes('admin');
    if (!allowedRole) {
      throw new AppError(403, 'FORBIDDEN');
    }

    const nowMs = this.clock.now().getTime();
    await this.dictionaryThrottle.hit(`ai-dictionary:user:${actor.id}`, nowMs);

    const sanitized = sanitizeDictionaryWord(input.word);
    if (!sanitized) {
      throw new AppError(422, 'VALIDATION_FAILED');
    }

    const curated = lookupCuratedDictionary(sanitized.display);
    if (curated) {
      return curated;
    }

    const cached = this.dictionaryAiCache.get(sanitized.normalized);
    if (cached && cached.expiresAtMs > nowMs) {
      return { ...cached.entry, word: sanitized.display };
    }
    if (cached) {
      this.dictionaryAiCache.delete(sanitized.normalized);
    }

    const fallback = buildFallbackDictionaryEntry(sanitized.display, sanitized.normalized);
    const effective = await this.effectiveConfig();
    if (
      !effective.ai_enabled ||
      effective.execution_mode !== 'live' ||
      typeof this.providers.generateStructuredJson !== 'function'
    ) {
      return fallback;
    }

    try {
      await this.dictionaryLiveAiThrottle.hit(`ai-dictionary-live:user:${actor.id}`, nowMs);
      const prompt = buildDictionaryAiPrompt(sanitized.display);
      const generated = await this.providers.generateStructuredJson<DictionaryLookupView>({
        modelTier: 'fast',
        routingHint: 'practice_light',
        maxRetries: 0,
        retryOnTimeout: false,
        system: prompt.system,
        user: prompt.user,
        schemaName: 'dictionary_lookup_v1',
        jsonSchema: DICTIONARY_AI_JSON_SCHEMA,
        temperature: 0.2,
        maxTokens: 700,
        fixtureOutput: () => fallback,
        validate: (raw) => {
          const checked = validateAiDictionaryPayload(raw, sanitized.display, sanitized.normalized);
          if (!checked.ok) {
            return { ok: false, errorCode: 'AI_INVALID_OUTPUT', reason: checked.reason };
          }
          return { ok: true, data: checked.data };
        },
      });
      if (
        !this.dictionaryAiCache.has(sanitized.normalized) &&
        this.dictionaryAiCache.size >= MAX_DICTIONARY_AI_CACHE_ENTRIES
      ) {
        const oldestKey = this.dictionaryAiCache.keys().next().value;
        if (oldestKey !== undefined) {
          this.dictionaryAiCache.delete(oldestKey);
        }
      }
      this.dictionaryAiCache.set(sanitized.normalized, {
        expiresAtMs: nowMs + DICTIONARY_AI_CACHE_TTL_MS,
        entry: generated.data,
      });
      return generated.data;
    } catch {
      return fallback;
    }
  }

  async lookupDictionaryBatch(
    actor: Actor,
    input: DictionaryBatchLookupInput,
  ): Promise<DictionaryBatchLookupView> {
    const allowedRole =
      actor.roles.includes('student') ||
      actor.roles.includes('teacher') ||
      actor.roles.includes('admin');
    if (!allowedRole) {
      throw new AppError(403, 'FORBIDDEN');
    }

    const nowMs = this.clock.now().getTime();
    await this.dictionaryThrottle.hit(`ai-dictionary:user:${actor.id}`, nowMs);

    const items: Record<string, DictionaryLookupView> = {};
    for (const rawWord of input.words) {
      const sanitized = sanitizeDictionaryWord(rawWord);
      if (!sanitized) continue;
      if (Object.hasOwn(items, sanitized.normalized)) continue;
      const curated = lookupCuratedDictionary(sanitized.display);
      if (curated) {
        items[sanitized.normalized] = curated;
        continue;
      }
      const cached = this.dictionaryAiCache.get(sanitized.normalized);
      if (cached && cached.expiresAtMs > nowMs) {
        items[sanitized.normalized] = { ...cached.entry, word: sanitized.display };
        continue;
      }
      items[sanitized.normalized] = buildFallbackDictionaryEntry(
        sanitized.display,
        sanitized.normalized,
      );
    }

    return { items };
  }

  private async isSelectionTranslateLiveAiConsented(
    actor: Actor,
    effective: ResolvedAiConfig,
  ): Promise<boolean> {
    if (!actor.roles.includes('student')) {
      return true;
    }
    if (typeof this.db?.query !== 'function') {
      return effective.consent_default === 'allowed';
    }
    try {
      const res = await this.db.query<{ allowed: boolean | null }>(
        `SELECT ac.allowed
         FROM enrollments e
         LEFT JOIN ai_consents ac ON ac.enrollment_id = e.id
         WHERE e.student_id = $1 AND e.status = 'active'`,
        [actor.id],
      );
      if (res.rows.length === 0) {
        return effective.consent_default === 'allowed';
      }
      return res.rows.some((row) =>
        row.allowed === null ? effective.consent_default === 'allowed' : row.allowed,
      );
    } catch {
      return effective.consent_default === 'allowed';
    }
  }

  async translateSelection(
    actor: Actor,
    input: TranslateSelectionInput,
  ): Promise<TranslateSelectionView> {
    const allowedRole =
      actor.roles.includes('student') ||
      actor.roles.includes('teacher') ||
      actor.roles.includes('admin');
    if (!allowedRole) {
      throw new AppError(403, 'FORBIDDEN');
    }

    const nowMs = this.clock.now().getTime();
    await this.dictionaryThrottle.hit(`ai-dictionary:user:${actor.id}`, nowMs);

    const cleanText = sanitizeSelectionText(input.text);
    if (!cleanText) {
      throw new AppError(422, 'VALIDATION_FAILED');
    }
    const cleanContext = input.context_sentence
      ? sanitizeSelectionText(input.context_sentence)
      : null;

    const fallback = buildFallbackSelectionTranslation(cleanText);
    const effective = await this.effectiveConfig();
    if (
      !effective.ai_enabled ||
      effective.execution_mode !== 'live' ||
      typeof this.providers.generateStructuredJson !== 'function'
    ) {
      return fallback;
    }

    const consented = await this.isSelectionTranslateLiveAiConsented(actor, effective);
    if (!consented) {
      return fallback;
    }

    try {
      await this.dictionaryLiveAiThrottle.hit(`ai-dictionary-live:user:${actor.id}`, nowMs);
      const prompt = buildSelectionTranslateAiPrompt(cleanText, cleanContext);
      const generated = await this.providers.generateStructuredJson<TranslateSelectionView>({
        modelTier: 'fast',
        routingHint: 'practice_light',
        maxRetries: 0,
        retryOnTimeout: false,
        system: prompt.system,
        user: prompt.user,
        schemaName: 'translate_selection_v1',
        jsonSchema: TRANSLATE_SELECTION_AI_JSON_SCHEMA,
        temperature: 0.2,
        maxTokens: 700,
        fixtureOutput: () => fallback,
        validate: (raw) => {
          const checked = validateAiSelectionTranslationPayload(raw, cleanText);
          if (!checked.ok) {
            return { ok: false, errorCode: 'AI_INVALID_OUTPUT', reason: checked.reason };
          }
          return { ok: true, data: checked.data };
        },
      });
      return generated.data.translated_vi.trim().length > 0 ? generated.data : fallback;
    } catch {
      return fallback;
    }
  }

  async getSentenceDrills(actor: Actor, input: SentenceDrillsQuery): Promise<SentenceDrillsView> {
    const isAdmin = isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
    const isTeacher = actor.roles.includes('teacher');
    const isStudent = actor.roles.includes('student');
    if (!isAdmin && !isTeacher && !isStudent) {
      throw new AppError(403, 'FORBIDDEN');
    }

    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await this.repo.findEnrollment(tx, input.enrollment_id);
      if (!enrollment) {
        throw new AppError(404, 'NOT_FOUND');
      }
      const isStudentOwner = isStudent && enrollment.student_id === actor.id;
      const isMentorOwner =
        isTeacher && enrollment.mentor_id === actor.id && enrollment.student_id !== actor.id;
      let isLessonTeacher = false;
      if (
        !isAdmin &&
        !isStudentOwner &&
        !isMentorOwner &&
        isTeacher &&
        enrollment.student_id !== actor.id
      ) {
        const lessonMatch = (
          await tx.query<{ has_lesson: boolean }>(
            `SELECT EXISTS(
               SELECT 1 FROM lesson_details l
               WHERE l.enrollment_id = $1 AND l.teacher_id = $2 AND l.status <> 'cancelled'
             ) AS has_lesson`,
            [input.enrollment_id, actor.id],
          )
        ).rows[0];
        isLessonTeacher = Boolean(lessonMatch?.has_lesson);
      }
      if (!isAdmin && !isStudentOwner && !isMentorOwner && !isLessonTeacher) {
        if (isTeacher && !isStudent) {
          throw new AppError(403, 'FORBIDDEN');
        }
        throw new AppError(404, 'NOT_FOUND');
      }

      const sources = await this.repo.findSentenceDrillSources(
        tx,
        enrollment.id,
        enrollment.student_id,
      );
      const items = buildSentenceDrills({
        enrollmentId: enrollment.id,
        lessonErrors: sources.lessonErrors,
        reviewCards: sources.reviewCards,
        goals: sources.goals,
        cefrLevel: sources.cefrLevel,
        limit: input.limit,
      });

      return {
        enrollment_id: enrollment.id,
        items,
      };
    });
  }

  async getStudyActivities(
    actor: Actor,
    input: StudyActivitiesQuery,
  ): Promise<StudyActivitiesView> {
    const isAdmin = isAdminWithAnyPermission(
      actor,
      'academics.view',
      'academics.manage',
      'audit.view',
    );
    const isTeacher = actor.roles.includes('teacher');
    const isStudent = actor.roles.includes('student');
    if (!isAdmin && !isTeacher && !isStudent) {
      throw new AppError(403, 'FORBIDDEN');
    }

    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await this.repo.findEnrollment(tx, input.enrollment_id);
      if (!enrollment) {
        throw new AppError(404, 'NOT_FOUND');
      }
      const isStudentOwner = isStudent && enrollment.student_id === actor.id;
      const isMentorOwner =
        isTeacher && enrollment.mentor_id === actor.id && enrollment.student_id !== actor.id;
      let isLessonTeacher = false;
      if (
        !isAdmin &&
        !isStudentOwner &&
        !isMentorOwner &&
        isTeacher &&
        enrollment.student_id !== actor.id
      ) {
        const lessonMatch = (
          await tx.query<{ has_lesson: boolean }>(
            `SELECT EXISTS(
               SELECT 1 FROM lesson_details l
               WHERE l.enrollment_id = $1 AND l.teacher_id = $2 AND l.status <> 'cancelled'
             ) AS has_lesson`,
            [input.enrollment_id, actor.id],
          )
        ).rows[0];
        isLessonTeacher = Boolean(lessonMatch?.has_lesson);
      }
      if (!isAdmin && !isStudentOwner && !isMentorOwner && !isLessonTeacher) {
        if (isTeacher && !isStudent) {
          throw new AppError(403, 'FORBIDDEN');
        }
        throw new AppError(404, 'NOT_FOUND');
      }

      const now = this.clock.now();
      const window = resolveStudyActivityWindow(
        { date: input.date, from: input.from, to: input.to },
        now,
      );

      const result = await this.repo.listEnrollmentStudyActivities(tx, {
        enrollmentId: enrollment.id,
        studentId: enrollment.student_id,
        fromIso: window.fromIso,
        toExclusiveIso: window.toExclusiveIso,
        kind: input.kind,
        includeMilestones: Boolean(input.include_milestones),
        limit: input.limit,
      });

      return {
        enrollment_id: enrollment.id,
        date: window.date,
        from: window.fromIso,
        to: window.toExclusiveIso,
        total_count: result.total_count,
        counts_by_kind: result.counts_by_kind,
        items: result.rows.map((row) => formatStudyActivityRecord(row)),
      };
    });
  }

  async askCoach(actor: Actor, input: CoachAskInput): Promise<CoachAskView> {
    requireRole(actor, 'student');
    const effective = await this.effectiveConfig();
    if (!effective.ai_enabled || effective.execution_mode === 'disabled') {
      throw new AppError(503, 'AI_DISABLED');
    }

    const { knowledgeGraphSnapshot, entryProfile, recentCompletedWork } = await this.db.transaction(
      async (tx) => {
        await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
        const enrollment = await this.repo.findEnrollment(tx, input.enrollment_id, 'none');
        if (!enrollment || enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        if (enrollment.status === 'closed') {
          throw new AppError(409, 'ENROLLMENT_CLOSED');
        }
        if (enrollment.status !== 'active') {
          throw new AppError(409, 'INVALID_STATE');
        }
        await requireFirstPurchasePayment(tx, enrollment.id);
        await this.assertEnrollmentAiConsent(tx, enrollment.id, 'none');
        const kg = this.knowledgeGraph
          ? await this.knowledgeGraph.loadAiSnapshot(tx, enrollment.id, this.clock.now())
          : null;
        const entry = await this.repo.findLearnerEntryProfileForCoach(tx, actor.id, enrollment.id);
        const recentWork = await this.repo.findRecentCompletedWorkForCoach(
          tx,
          actor.id,
          enrollment.id,
        );
        return {
          knowledgeGraphSnapshot: kg,
          entryProfile: entry,
          recentCompletedWork: recentWork,
        };
      },
    );

    await this.coachThrottle.hit(`ai-coach:user:${actor.id}`, this.clock.now().getTime());

    const cleanQuestion = scrubSensitiveText(input.question).trim();
    if (!cleanQuestion) {
      throw new AppError(422, 'VALIDATION_ERROR');
    }

    const [recs, summary] = await Promise.all([
      this.getRecommendations(actor, input.enrollment_id),
      this.getStudySummary(actor, input.enrollment_id),
    ]);

    const weakest = recs.weakest_skills[0];
    const topRec = recs.recommendations[0];
    const promptCtx = {
      enrollmentId: input.enrollment_id,
      routeContext: input.route_context,
      question: cleanQuestion,
      dailyUsed: recs.daily_used,
      dailyLimit: recs.daily_limit,
      dueReviewCount: summary.vocab_deck.due_count,
      activeCardCount: summary.vocab_deck.active_count,
      completedGoals: summary.roadmap.completed_goals,
      totalGoals: summary.roadmap.total_goals,
      ...(weakest
        ? {
            weakestSkill: {
              skill: weakest.skill,
              averageScore: weakest.latest_score,
              scaleMax: weakest.scale_max,
              unitLabel: weakest.unit_label,
            },
          }
        : {}),
      ...(topRec
        ? {
            topRecommendation: {
              skill: topRec.skill,
              topicTitle: topRec.topic_title,
              rationale: topRec.rationale,
            },
          }
        : {}),
      dailyPlanSteps: summary.daily_plan.steps.map((s) => ({
        title: s.title,
        kind: s.kind,
        status: s.status,
      })),
      entryProfile,
      recentCompletedWork,
      knowledgeGraphSnapshot,
    };

    const { system, user } = buildCoachPromptMessages(promptCtx);

    try {
      const result = await this.providers.generateStructuredJson({
        system,
        user,
        modelTier: 'fast',
        schemaName: 'coach_ask_reply',
        jsonSchema: COACH_ASK_JSON_SCHEMA,
        temperature: 0.4,
        fixtureOutput: () => buildFixtureCoachOutput(promptCtx),
        validate: (raw) => validateCoachModelOutput(raw, input.enrollment_id),
      });

      await this.db.transaction(async (tx) => {
        await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
        await this.assertEnrollmentAiConsent(tx, input.enrollment_id, 'none');
      });

      return {
        id: randomUUID(),
        question: cleanQuestion,
        thought_summary: result.data.thought_summary,
        answer: result.data.answer,
        provider_name: result.provider,
        model_name: result.model,
        action_card: result.data.action_card,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof AiProviderException) {
        const status =
          error.code === 'AI_DISABLED' ? 503 : error.code === 'AI_PROVIDER_TIMEOUT' ? 504 : 502;
        throw new AppError(status, error.code, error.message);
      }
      throw new AppError(502, 'AI_PROVIDER_ERROR');
    }
  }

  async createSession(
    actor: Actor,
    input: CreatePracticeSessionInput,
    idempotencyKey: unknown,
  ): Promise<{ status: number; body: PracticeSessionView }> {
    requireRole(actor, 'student');
    const effective = await this.effectiveConfig();
    if (!this.providers.isEnabled()) {
      throw new AppError(503, 'AI_DISABLED');
    }

    let sessionIdToEnqueue: string | null = null;

    const result = await this.idem.execute(
      actor,
      'POST /ai-practice/sessions',
      idempotencyKey,
      input,
      async (tx) => {
        const enrollment = await this.repo.findEnrollment(tx, input.enrollment_id, 'update');
        if (!enrollment || enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        if (enrollment.status === 'closed') {
          throw new AppError(409, 'ENROLLMENT_CLOSED');
        }
        if (enrollment.status !== 'active') {
          throw new AppError(409, 'INVALID_STATE');
        }
        await requireFirstPurchasePayment(tx, enrollment.id);
        await this.assertEnrollmentAiConsent(tx, enrollment.id, 'share');

        if (
          (enrollment.onboarding_status === 'awaiting_diagnostic' ||
            enrollment.onboarding_status === 'awaiting_plan') &&
          input.mode !== 'diagnostic_warmup'
        ) {
          throw new AppError(409, 'ONBOARDING_REQUIRED');
        }

        let focusGoal: {
          id: string;
          skill: 'listening' | 'speaking' | 'reading' | 'writing';
          objective: string;
        } | null = null;
        if (input.focus_goal_id) {
          const foundGoal = await this.repo.findGoalItemInEnrollment(
            tx,
            enrollment.id,
            input.focus_goal_id,
          );
          if (!foundGoal) {
            throw new AppError(404, 'NOT_FOUND');
          }
          if (foundGoal.plan_status !== 'published') {
            throw new AppError(422, 'GOAL_NOT_CURRENT');
          }
          focusGoal = {
            id: foundGoal.id,
            skill: foundGoal.skill,
            objective: foundGoal.objective,
          };
        }

        let lessonError: {
          id: string;
          category: string;
          learner_expression: string;
          corrected_expression: string;
          explanation: string;
        } | null = null;
        if (input.source_lesson_error_id) {
          lessonError = await this.repo.findLessonErrorInEnrollment(
            tx,
            enrollment.id,
            input.source_lesson_error_id,
          );
          if (!lessonError) {
            throw new AppError(404, 'NOT_FOUND');
          }
        }

        let takeaway: { id: string; phrase: string; usage_note: string } | null = null;
        if (input.source_takeaway_id) {
          takeaway = await this.repo.findTakeawayInEnrollment(
            tx,
            enrollment.id,
            input.source_takeaway_id,
          );
          if (!takeaway) {
            throw new AppError(404, 'NOT_FOUND');
          }
        }

        const assessmentContext = await this.repo.findLatestAssessmentContext(tx, enrollment.id);
        const planSummary = await this.repo.findPublishedPlanSummary(tx, enrollment.id);

        if (input.mode === 'goal_rehearsal' && !focusGoal && planSummary) {
          const matching =
            planSummary.incomplete_items.find((item) => item.skill === input.skill) ??
            planSummary.incomplete_items[0] ??
            null;
          if (matching) {
            focusGoal = {
              id: matching.id,
              skill: matching.skill,
              objective: matching.objective,
            };
          }
        }

        if (input.mode === 'error_drill' && !lessonError && !takeaway) {
          const signals = await this.repo.findLessonErrorSignals(tx, enrollment.id);
          lessonError = signals.latestError;
          takeaway = signals.latestTakeaway;
        }

        const rubricVersion = resolveAnalyticRubricVersion({
          latestAssessmentRubric: assessmentContext.rubric_version,
          courseTitle: enrollment.course_title_snapshot,
          courseCode: enrollment.course_code,
          targetDescription: enrollment.target_description,
          planGoal: planSummary?.goal ?? null,
        });
        const rubric = required(await this.repo.findRubricMetadata(tx, rubricVersion));

        const writingTaskType: WritingTaskType | null =
          input.skill === 'writing'
            ? (input.writing_task_type ??
              (rubricVersion === 'ielts-academic-v1' ? 'ielts_writing_task2' : 'general_writing'))
            : null;

        const speakingPartKind: SpeakingPartKind | null =
          input.skill === 'speaking'
            ? (input.speaking_part_kind ??
              (input.mode === 'diagnostic_warmup'
                ? 'part1_interview'
                : rubricVersion === 'ielts-academic-v1'
                  ? 'part2_cue_card'
                  : 'roleplay_scenario'))
            : null;

        if (
          input.skill === 'writing' &&
          rubricVersion === 'general-comm-v1' &&
          writingTaskType !== 'general_writing'
        ) {
          throw new AppError(422, 'INVALID_RUBRIC_TASK_COMBINATION');
        }
        if (
          input.skill === 'writing' &&
          rubricVersion === 'ielts-academic-v1' &&
          writingTaskType === 'general_writing'
        ) {
          throw new AppError(422, 'INVALID_RUBRIC_TASK_COMBINATION');
        }

        const criteria = await this.repo.listRubricCriteria(
          tx,
          rubricVersion,
          input.skill,
          writingTaskType,
        );

        await this.repo.lockStudentQuotaScope(tx, actor.id);
        const now = this.clock.now();
        const dayStart = startOfVnDayIso(now);
        const [sessionUsed, convUsed] = await Promise.all([
          this.repo.countStudentSessionsSince(tx, actor.id, dayStart),
          this.repo.countStudentConversationsSince(tx, actor.id, dayStart),
        ]);
        if (sessionUsed + convUsed >= effective.learner_daily_limit) {
          throw new AppError(429, 'AI_DAILY_LIMIT');
        }

        const difficultyBand =
          input.difficulty_band ?? (input.mode === 'diagnostic_warmup' ? 'foundation' : 'core');

        const sanitizedTopicHint = input.topic_hint
          ? scrubSensitiveText(input.topic_hint).trim().slice(0, 200)
          : null;

        const graphSnapshot =
          input.mode !== 'diagnostic_warmup'
            ? await this.knowledgeGraph?.loadAiSnapshot(tx, enrollment.id, now)
            : null;
        const knowledgeFocusNotes = graphSnapshot
          ? [
              ...graphSnapshot.weak_criteria
                .filter((wc) => wc.skill === input.skill)
                .map((wc) => `Tiêu chí yếu: ${wc.title}`),
              ...graphSnapshot.at_risk_fsrs_topics
                .filter((tp) => tp.skill === input.skill)
                .map((tp) => `Điểm cần ôn tập: ${tp.label}`),
              ...graphSnapshot.recurring_errors
                .filter((err) => err.skill === input.skill)
                .map((err) => `Lỗi lặp lại (${err.category}): ${err.pattern}`),
            ].slice(0, 4)
          : [];

        const context: PracticeGenerationContext = {
          schema_version: 1,
          enrollment_id: enrollment.id,
          skill: input.skill,
          mode: input.mode,
          difficulty_band: difficultyBand,
          rubric_version: rubric.version,
          rubric_meta: {
            title: rubric.title,
            program: rubric.program,
            scale_min: rubric.scale_min,
            scale_max: rubric.scale_max,
            step: rubric.step,
            unit_label: rubric.unit_label,
            aggregation_rule: rubric.aggregation_rule,
          },
          rubric_criteria: criteria.map((c) => ({
            criterion_code: c.criterion_code,
            title: c.title,
            description: scrubSensitiveText(c.description).slice(0, 500),
          })),
          writing_task_type: writingTaskType,
          speaking_part_kind: speakingPartKind,
          course_title: scrubSensitiveText(enrollment.course_title_snapshot).slice(0, 200),
          target_description:
            input.mode === 'diagnostic_warmup'
              ? ''
              : scrubSensitiveText(enrollment.target_description).slice(0, 500),
          topic_hint: sanitizedTopicHint,
          focus_goal:
            input.mode === 'diagnostic_warmup' || !focusGoal
              ? null
              : {
                  id: focusGoal.id,
                  skill: focusGoal.skill,
                  objective: scrubSensitiveText(focusGoal.objective).slice(0, 500),
                },
          lesson_error:
            input.mode === 'diagnostic_warmup' || !lessonError
              ? null
              : {
                  id: lessonError.id,
                  category: lessonError.category,
                  learner_expression: scrubSensitiveText(lessonError.learner_expression).slice(
                    0,
                    500,
                  ),
                  corrected_expression: scrubSensitiveText(lessonError.corrected_expression).slice(
                    0,
                    500,
                  ),
                  explanation: scrubSensitiveText(lessonError.explanation).slice(0, 500),
                },
          takeaway:
            input.mode === 'diagnostic_warmup' || !takeaway
              ? null
              : {
                  id: takeaway.id,
                  phrase: scrubSensitiveText(takeaway.phrase).slice(0, 500),
                  usage_note: scrubSensitiveText(takeaway.usage_note).slice(0, 500),
                },
          ...(knowledgeFocusNotes.length > 0 ? { knowledge_focus_notes: knowledgeFocusNotes } : {}),
        };

        const contextHash = computePracticeContextHash(context);
        const adapter = this.providers.resolveAdapter();
        const providerName = adapter?.provider ?? effective.provider;
        const modelName = adapter?.model ?? effective.model;

        const defaultSkillTitle: Record<typeof input.skill, string> = {
          reading:
            input.mode === 'diagnostic_warmup'
              ? 'Khởi động Đọc hiểu tổng quát'
              : 'Luyện Đọc hiểu AI',
          writing:
            input.mode === 'diagnostic_warmup' ? 'Khởi động Viết diễn đạt ngắn' : 'Luyện Viết AI',
          listening:
            input.mode === 'diagnostic_warmup'
              ? 'Khởi động Nghe hiểu hội thoại'
              : 'Luyện Nghe hiểu AI',
          speaking:
            input.mode === 'diagnostic_warmup'
              ? 'Khởi động Nói phản xạ theo chủ đề'
              : 'Luyện Nói AI',
        };

        const provisionalTopic =
          (sanitizedTopicHint && sanitizedTopicHint.length > 0
            ? sanitizedTopicHint
            : input.mode !== 'diagnostic_warmup' && focusGoal?.objective
              ? scrubSensitiveText(focusGoal.objective).slice(0, 200)
              : defaultSkillTitle[input.skill]) || 'Tự luyện AI';

        const sessionId = randomUUID();
        const inserted = await this.repo.insertSession(tx, {
          id: sessionId,
          enrollment_id: enrollment.id,
          student_id: actor.id,
          skill: input.skill,
          mode: input.mode,
          rubric_version: rubric.version,
          topic_title: provisionalTopic.slice(0, 200),
          focus_goal_id: focusGoal?.id ?? null,
          source_lesson_error_id: lessonError?.id ?? null,
          source_takeaway_id: takeaway?.id ?? null,
          difficulty_band: difficultyBand,
          prompt_payload: { _context: context },
          provider_name: providerName,
          model_name: modelName,
          prompt_version: PRACTICE_PROMPT_VERSION,
          source_context_hash: contextHash,
          created_at: now,
          expires_at: new Date(now.getTime() + 7 * 86_400_000),
        });

        await appendAudit(
          tx,
          actor,
          'ai_practice_session.created',
          'ai_practice_session',
          sessionId,
          {
            mode: input.mode,
            focus_skill: input.skill,
            rubric_version: rubric.version,
            difficulty_band: difficultyBand,
          },
        );

        sessionIdToEnqueue = sessionId;
        const view = this.toSessionView(inserted, [], rubric, criteria);
        return { status: 201, body: view };
      },
      async (tx) => {
        requireRole(actor, 'student');
        const enrollment = await this.repo.findEnrollment(tx, input.enrollment_id);
        if (!enrollment || enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );

    if (sessionIdToEnqueue) {
      this.worker.enqueueSession(sessionIdToEnqueue);
    }

    return {
      status: result.status,
      body: result.body as PracticeSessionView,
    };
  }

  async listSessions(
    actor: Actor,
    query: ListPracticeSessionsQuery,
  ): Promise<PracticeSessionListView> {
    requireRole(actor, 'student');
    await this.effectiveConfig();
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');

      if (query.enrollment_id) {
        const enrollment = await this.repo.findEnrollment(tx, query.enrollment_id);
        if (!enrollment || enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      }

      const scope = JSON.stringify([
        'ai-practice-sessions',
        actor.id,
        query.enrollment_id ?? null,
        query.skill ?? null,
        query.status ?? null,
      ]);
      const asOf = this.clock.now();
      const after = this.pagination.read(query.cursor, scope);
      const rows = await this.repo.listSessionsForStudent(
        tx,
        {
          student_id: actor.id,
          enrollment_id: query.enrollment_id,
          skill: query.skill,
          status: query.status,
          as_of: asOf,
        },
        query.limit + 1,
        after,
      );
      const page = this.pagination.page(rows, query.limit, scope);
      const sessionIds = page.items.map((item) => item.id);
      const attemptsMap = await this.repo.listAttemptsForSessions(tx, sessionIds);
      const rubricMap = await this.repo.findRubricsMetadataMap(
        tx,
        page.items.map((item) => item.rubric_version),
      );

      const items: PracticeSessionView[] = [];
      for (const row of page.items) {
        const rubric = required(rubricMap.get(row.rubric_version));
        const taskCode =
          row.skill === 'writing' ? resolveWritingTaskCode(row.prompt_payload) : null;
        const criteria = await this.repo.listRubricCriteria(
          tx,
          row.rubric_version,
          row.skill,
          taskCode,
        );
        items.push(this.toSessionView(row, attemptsMap.get(row.id) ?? [], rubric, criteria, asOf));
      }

      return {
        items,
        next_cursor: page.next_cursor,
      };
    });
  }

  async getSession(actor: Actor, sessionId: string): Promise<PracticeSessionView> {
    requireRole(actor, 'student');
    await this.effectiveConfig();
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const row = required(await this.repo.findSessionById(tx, sessionId));
      if (row.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      const enrollment = await this.repo.findEnrollment(tx, row.enrollment_id);
      if (!enrollment || enrollment.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      return this.loadSessionView(tx, row);
    });
  }

  async submitAttempt(
    actor: Actor,
    sessionId: string,
    input: CreatePracticeAttemptInput,
    idempotencyKey: unknown,
  ): Promise<{ status: number; body: PracticeAttemptSubmitView }> {
    requireRole(actor, 'student');
    const effective = await this.effectiveConfig();

    let attemptIdToEnqueue: string | null = null;

    const result = await this.idem.execute(
      actor,
      `POST /ai-practice/sessions/${sessionId}/attempts`,
      idempotencyKey,
      input,
      async (tx) => {
        // Lock enrollments -> ai_consents -> ai_practice_sessions in canonical parent-to-child order.
        const sessionRef = required(await this.repo.findSessionById(tx, sessionId, 'none'));
        if (sessionRef.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        const enrollment = required(
          await this.repo.findEnrollment(tx, sessionRef.enrollment_id, 'share'),
        );
        if (enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        if (enrollment.status === 'closed') {
          throw new AppError(409, 'ENROLLMENT_CLOSED');
        }
        if (enrollment.status !== 'active') {
          throw new AppError(409, 'INVALID_STATE');
        }
        if (sessionRef.skill === 'speaking' || sessionRef.skill === 'writing') {
          await this.repo.findAiConsent(tx, enrollment.id, 'share');
        }
        const session = required(await this.repo.findSessionById(tx, sessionId, 'update'));

        const now = this.clock.now();
        if (['queued', 'failed', 'expired'].includes(session.status)) {
          throw new AppError(409, 'INVALID_STATE');
        }
        if (session.expires_at && Date.parse(session.expires_at) <= now.getTime()) {
          throw new AppError(409, 'INVALID_STATE');
        }

        const existingAttempts =
          (await this.repo.listAttemptsForSessions(tx, [session.id])).get(session.id) ?? [];

        if (existingAttempts.some((a) => a.status === 'queued' || a.status === 'running')) {
          throw new AppError(409, 'REQUEST_IN_PROGRESS');
        }
        const reusableFailedAttempt =
          (session.skill === 'speaking' || session.skill === 'writing') &&
          typeof this.repo.resetFailedAttemptForResubmit === 'function'
            ? findReusableFailedAttempt(existingAttempts)
            : null;
        if (!reusableFailedAttempt && existingAttempts.length >= 3) {
          throw new AppError(409, 'MAX_ATTEMPTS_REACHED');
        }
        if (session.status === 'completed') {
          throw new AppError(409, 'INVALID_STATE');
        }

        const attemptNumber = reusableFailedAttempt
          ? reusableFailedAttempt.attempt_number
          : existingAttempts.length + 1;
        const rubric = required(await this.repo.findRubricMetadata(tx, session.rubric_version));

        if (session.skill === 'reading') {
          if (!input.answers) {
            throw new AppError(422, 'VALIDATION_FAILED');
          }
          const criteria = await this.repo.listRubricCriteria(
            tx,
            session.rubric_version,
            'reading',
            null,
          );
          const previousScore = await this.repo.findPreviousSucceededScore(
            tx,
            session.id,
            attemptNumber,
          );
          const prevSucceededReading = [...existingAttempts]
            .reverse()
            .find((a) => a.status === 'succeeded' && a.attempt_number < attemptNumber);
          const previousAttemptCounts =
            prevSucceededReading?.ai_feedback_payload?.kind === 'reading_feedback'
              ? {
                  correctCount: prevSucceededReading.ai_feedback_payload.correct_count,
                  totalQuestions: prevSucceededReading.ai_feedback_payload.total_questions,
                }
              : null;
          const isFinalAttempt = attemptNumber >= 3;
          const scored = scoreReadingAttempt({
            rawPromptPayload: session.prompt_payload,
            answers: input.answers,
            rubric,
            previousRubricScore: previousScore,
            previousAttemptCounts,
            isFinalAttempt,
          });

          const attemptId = randomUUID();
          const savedAttempt = await this.repo.insertAttempt(tx, {
            id: attemptId,
            session_id: session.id,
            attempt_number: attemptNumber,
            submission_payload: { answers: input.answers },
            transcript_text: null,
            ai_feedback_payload: scored.feedback,
            rubric_version: session.rubric_version,
            criteria_evaluated: criteria.map((c) => c.criterion_code),
            criteria_omitted: [],
            overall_band_estimate: scored.overallBandEstimate,
            grading_mode: 'deterministic',
            status: 'succeeded',
            provider_name: 'deterministic_fixture',
            model_name: 'deterministic-reading-scorer-v1',
            error_code: null,
            created_at: now,
            completed_at: now,
          });

          const nextSessionStatus =
            isFinalAttempt || scored.feedback.correct_count === scored.feedback.total_questions
              ? 'completed'
              : 'in_progress';
          await this.repo.updateSessionStatus(
            tx,
            session.id,
            ['ready', 'in_progress'],
            nextSessionStatus,
          );

          if (nextSessionStatus === 'completed') {
            const objectiveErrors = buildObjectiveAttemptErrorsForReviewCards(
              session.prompt_payload,
              scored.feedback,
            );
            if (objectiveErrors.length > 0) {
              await this.repo.upsertAttemptErrorReviewCards(tx, {
                enrollment_id: session.enrollment_id,
                student_id: session.student_id,
                skill: 'reading',
                attempt_id: attemptId,
                learning_plan_item_id: session.focus_goal_id,
                errors: objectiveErrors,
                now,
              });
            }
          }

          await appendAudit(
            tx,
            actor,
            'ai_practice_attempt.submitted',
            'ai_practice_attempt',
            attemptId,
            {
              session_id: session.id,
              attempt_number: attemptNumber,
              grading_mode: 'deterministic',
              focus_skill: 'reading',
              new_score: scored.overallBandEstimate,
            },
          );

          const updatedRow = required(await this.repo.findSessionById(tx, session.id));
          const updatedView = await this.loadSessionView(tx, updatedRow);
          return {
            status: 201,
            body: {
              session: updatedView,
              attempt: mapAttemptRow(savedAttempt),
            },
          };
        }

        if (session.skill === 'listening') {
          if (!input.answers) {
            throw new AppError(422, 'VALIDATION_FAILED');
          }
          const criteria = await this.repo.listRubricCriteria(
            tx,
            session.rubric_version,
            'listening',
            null,
          );
          const previousScore = await this.repo.findPreviousSucceededScore(
            tx,
            session.id,
            attemptNumber,
          );
          const prevSucceededListening = [...existingAttempts]
            .reverse()
            .find((a) => a.status === 'succeeded' && a.attempt_number < attemptNumber);
          const previousAttemptCounts =
            prevSucceededListening?.ai_feedback_payload?.kind === 'listening_feedback'
              ? {
                  correctCount: prevSucceededListening.ai_feedback_payload.correct_count,
                  totalQuestions: prevSucceededListening.ai_feedback_payload.total_questions,
                }
              : null;
          const isFinalAttempt = attemptNumber >= 3;
          const scored = scoreListeningAttempt({
            rawPromptPayload: session.prompt_payload,
            answers: input.answers,
            rubric,
            previousRubricScore: previousScore,
            previousAttemptCounts,
            isFinalAttempt,
          });

          const attemptId = randomUUID();
          const savedAttempt = await this.repo.insertAttempt(tx, {
            id: attemptId,
            session_id: session.id,
            attempt_number: attemptNumber,
            submission_payload: { answers: input.answers },
            transcript_text: null,
            ai_feedback_payload: scored.feedback,
            rubric_version: session.rubric_version,
            criteria_evaluated: criteria.map((c) => c.criterion_code),
            criteria_omitted: [],
            overall_band_estimate: scored.overallBandEstimate,
            grading_mode: 'deterministic',
            status: 'succeeded',
            provider_name: 'deterministic_fixture',
            model_name: 'deterministic-listening-scorer-v1',
            error_code: null,
            created_at: now,
            completed_at: now,
          });

          const nextSessionStatus =
            isFinalAttempt || scored.feedback.correct_count === scored.feedback.total_questions
              ? 'completed'
              : 'in_progress';
          await this.repo.updateSessionStatus(
            tx,
            session.id,
            ['ready', 'in_progress'],
            nextSessionStatus,
          );

          if (nextSessionStatus === 'completed') {
            const objectiveErrors = buildObjectiveAttemptErrorsForReviewCards(
              session.prompt_payload,
              scored.feedback,
            );
            if (objectiveErrors.length > 0) {
              await this.repo.upsertAttemptErrorReviewCards(tx, {
                enrollment_id: session.enrollment_id,
                student_id: session.student_id,
                skill: 'listening',
                attempt_id: attemptId,
                learning_plan_item_id: session.focus_goal_id,
                errors: objectiveErrors,
                now,
              });
            }
          }

          await appendAudit(
            tx,
            actor,
            'ai_practice_attempt.submitted',
            'ai_practice_attempt',
            attemptId,
            {
              session_id: session.id,
              attempt_number: attemptNumber,
              grading_mode: 'deterministic',
              focus_skill: 'listening',
              new_score: scored.overallBandEstimate,
            },
          );

          const updatedRow = required(await this.repo.findSessionById(tx, session.id));
          const updatedView = await this.loadSessionView(tx, updatedRow);
          return {
            status: 201,
            body: {
              session: updatedView,
              attempt: mapAttemptRow(savedAttempt),
            },
          };
        }

        if (session.skill === 'speaking') {
          if (!input.transcript_text) {
            throw new AppError(422, 'VALIDATION_FAILED');
          }
          if (!this.providers.isEnabled()) {
            throw new AppError(503, 'AI_DISABLED');
          }
          await this.assertEnrollmentAiConsent(tx, enrollment.id, 'share');

          const sanitized = sanitizeEssayText(input.transcript_text, effective.max_input_chars);
          if (!sanitized.text) {
            throw new AppError(422, 'VALIDATION_FAILED');
          }

          const inputModality = input.input_modality ?? 'typed_fallback';
          const submissionPayload = {
            transcript_text: sanitized.text,
            input_modality: inputModality,
            duration_seconds: input.duration_seconds ?? null,
            original_char_count: sanitized.originalCharCount,
            truncated: sanitized.truncated,
          };
          const attemptId = reusableFailedAttempt ? reusableFailedAttempt.id : randomUUID();
          const savedAttempt = reusableFailedAttempt
            ? required(
                await this.repo.resetFailedAttemptForResubmit(tx, reusableFailedAttempt.id, {
                  submission_payload: submissionPayload,
                  transcript_text: sanitized.text,
                  grading_mode: 'ai_partial_rubric',
                  created_at: now,
                }),
              )
            : await this.repo.insertAttempt(tx, {
                id: attemptId,
                session_id: session.id,
                attempt_number: attemptNumber,
                submission_payload: submissionPayload,
                transcript_text: sanitized.text,
                ai_feedback_payload: null,
                rubric_version: session.rubric_version,
                criteria_evaluated: null,
                criteria_omitted: null,
                overall_band_estimate: null,
                grading_mode: 'ai_partial_rubric',
                status: 'queued',
                provider_name: null,
                model_name: null,
                error_code: null,
                created_at: now,
                completed_at: null,
              });

          if (session.status === 'ready') {
            await this.repo.updateSessionStatus(tx, session.id, ['ready'], 'in_progress');
          }

          await appendAudit(
            tx,
            actor,
            'ai_practice_attempt.submitted',
            'ai_practice_attempt',
            attemptId,
            {
              session_id: session.id,
              attempt_number: attemptNumber,
              grading_mode: 'ai_partial_rubric',
              focus_skill: 'speaking',
            },
          );

          attemptIdToEnqueue = attemptId;
          const updatedRow = required(await this.repo.findSessionById(tx, session.id));
          const updatedView = await this.loadSessionView(tx, updatedRow);
          return {
            status: 201,
            body: {
              session: updatedView,
              attempt: mapAttemptRow(savedAttempt),
            },
          };
        }

        if (session.skill !== 'writing' || !input.essay_text) {
          throw new AppError(422, 'VALIDATION_FAILED');
        }
        if (!this.providers.isEnabled()) {
          throw new AppError(503, 'AI_DISABLED');
        }
        await this.assertEnrollmentAiConsent(tx, enrollment.id, 'share');

        const sanitized = sanitizeEssayText(input.essay_text, effective.max_input_chars);
        if (!sanitized.text) {
          throw new AppError(422, 'VALIDATION_FAILED');
        }

        const submissionPayload = {
          essay_text: sanitized.text,
          original_char_count: sanitized.originalCharCount,
          truncated: sanitized.truncated,
        };
        const attemptId = reusableFailedAttempt ? reusableFailedAttempt.id : randomUUID();
        const savedAttempt = reusableFailedAttempt
          ? required(
              await this.repo.resetFailedAttemptForResubmit(tx, reusableFailedAttempt.id, {
                submission_payload: submissionPayload,
                transcript_text: null,
                grading_mode: 'ai_rubric',
                created_at: now,
              }),
            )
          : await this.repo.insertAttempt(tx, {
              id: attemptId,
              session_id: session.id,
              attempt_number: attemptNumber,
              submission_payload: submissionPayload,
              transcript_text: null,
              ai_feedback_payload: null,
              rubric_version: session.rubric_version,
              criteria_evaluated: null,
              criteria_omitted: null,
              overall_band_estimate: null,
              grading_mode: 'ai_rubric',
              status: 'queued',
              provider_name: null,
              model_name: null,
              error_code: null,
              created_at: now,
              completed_at: null,
            });

        if (session.status === 'ready') {
          await this.repo.updateSessionStatus(tx, session.id, ['ready'], 'in_progress');
        }

        await appendAudit(
          tx,
          actor,
          'ai_practice_attempt.submitted',
          'ai_practice_attempt',
          attemptId,
          {
            session_id: session.id,
            attempt_number: attemptNumber,
            grading_mode: 'ai_rubric',
            focus_skill: 'writing',
          },
        );

        attemptIdToEnqueue = attemptId;
        const updatedRow = required(await this.repo.findSessionById(tx, session.id));
        const updatedView = await this.loadSessionView(tx, updatedRow);
        return {
          status: 201,
          body: {
            session: updatedView,
            attempt: mapAttemptRow(savedAttempt),
          },
        };
      },
      async (tx) => {
        requireRole(actor, 'student');
        const session = required(await this.repo.findSessionById(tx, sessionId));
        if (session.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );

    if (attemptIdToEnqueue) {
      this.worker.enqueueAttempt(attemptIdToEnqueue);
    }

    return {
      status: result.status,
      body: result.body as PracticeAttemptSubmitView,
    };
  }

  async completeSession(
    actor: Actor,
    sessionId: string,
    idempotencyKey: unknown,
  ): Promise<{ status: number; body: PracticeSessionView }> {
    requireRole(actor, 'student');
    await this.effectiveConfig();
    const result = await this.idem.execute(
      actor,
      `POST /ai-practice/sessions/${sessionId}/complete`,
      idempotencyKey,
      { session_id: sessionId },
      async (tx) => {
        // Lock enrollments -> ai_practice_sessions in canonical parent-to-child order to avoid AB-BA deadlocks.
        const sessionRef = required(await this.repo.findSessionById(tx, sessionId, 'none'));
        if (sessionRef.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        const enrollment = required(
          await this.repo.findEnrollment(tx, sessionRef.enrollment_id, 'share'),
        );
        if (enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        const session = required(await this.repo.findSessionById(tx, sessionId, 'update'));
        if (session.status === 'completed') {
          return { status: 200, body: await this.loadSessionView(tx, session) };
        }
        if (session.status !== 'in_progress') {
          throw new AppError(409, 'INVALID_STATE');
        }
        const now = this.clock.now();
        if (session.expires_at && Date.parse(session.expires_at) <= now.getTime()) {
          throw new AppError(409, 'INVALID_STATE');
        }
        const attempts =
          (await this.repo.listAttemptsForSessions(tx, [session.id])).get(session.id) ?? [];
        if (attempts.some((a) => a.status === 'queued' || a.status === 'running')) {
          throw new AppError(409, 'REQUEST_IN_PROGRESS');
        }
        if (!attempts.some((a) => a.status === 'succeeded')) {
          throw new AppError(409, 'INVALID_STATE');
        }

        await this.repo.updateSessionStatus(tx, session.id, ['in_progress'], 'completed');
        if (session.skill === 'reading' || session.skill === 'listening') {
          const latestSucceeded = [...attempts].reverse().find((a) => a.status === 'succeeded');
          const fb = latestSucceeded?.ai_feedback_payload;
          if (
            latestSucceeded &&
            fb &&
            (fb.kind === 'reading_feedback' || fb.kind === 'listening_feedback')
          ) {
            const objectiveErrors = buildObjectiveAttemptErrorsForReviewCards(
              session.prompt_payload,
              fb,
            );
            if (objectiveErrors.length > 0) {
              await this.repo.upsertAttemptErrorReviewCards(tx, {
                enrollment_id: session.enrollment_id,
                student_id: session.student_id,
                skill: session.skill,
                attempt_id: latestSucceeded.id,
                learning_plan_item_id: session.focus_goal_id,
                errors: objectiveErrors,
                now,
              });
            }
          }
        }
        await appendAudit(
          tx,
          actor,
          'ai_practice_session.completed',
          'ai_practice_session',
          session.id,
          {
            status: 'completed',
            focus_skill: session.skill,
          },
        );

        const updatedRow = required(await this.repo.findSessionById(tx, session.id));
        return { status: 200, body: await this.loadSessionView(tx, updatedRow) };
      },
      async (tx) => {
        requireRole(actor, 'student');
        const session = required(await this.repo.findSessionById(tx, sessionId));
        if (session.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );

    return {
      status: result.status,
      body: result.body as PracticeSessionView,
    };
  }

  async listReviewCards(actor: Actor, query: ListReviewCardsQuery): Promise<ReviewCardListView> {
    requireRole(actor, 'student');
    return this.db.transaction(async (tx) => {
      const enrollment = await this.repo.findEnrollment(tx, query.enrollment_id);
      if (!enrollment || enrollment.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }

      const now = this.clock.now();
      const nowIso = now.toISOString();
      const sort = query.sort ?? (query.due_only ? 'due_asc' : 'recent');

      if (enrollment.status === 'active') {
        await this.repo.syncEnrollmentReviewCards(tx, enrollment.id, actor.id, now);
      }

      const scope = JSON.stringify([
        'ai-practice-review-cards',
        actor.id,
        query.enrollment_id,
        query.status ?? null,
        query.skill ?? null,
        query.source_type ?? null,
        query.learning_plan_item_id ?? null,
        query.deck_name ?? null,
        query.q ?? null,
        Boolean(query.due_only),
        sort,
      ]);
      const after = this.pagination.read(query.cursor, scope);
      const rows = await this.repo.listReviewCards(
        tx,
        {
          enrollment_id: query.enrollment_id,
          student_id: actor.id,
          status: query.status,
          skill: query.skill,
          source_type: query.source_type,
          learning_plan_item_id: query.learning_plan_item_id,
          deck_name: query.deck_name,
          q: query.q,
          due_only: query.due_only,
          as_of_iso: nowIso,
          sort,
        },
        query.limit + 1,
        after,
      );
      const cursorPaged = this.pagination.page(
        rows.map((row) => ({
          id: row.id,
          created_at: sort === 'due_asc' ? row.due_at : row.created_at,
          row,
        })),
        query.limit,
        scope,
      );
      const summary = await this.repo.getReviewCardSummary(
        tx,
        query.enrollment_id,
        actor.id,
        nowIso,
      );

      return {
        items: cursorPaged.items.map((entry) => mapReviewCardRow(entry.row, now)),
        next_cursor: cursorPaged.next_cursor,
        summary,
      };
    });
  }

  async createReviewCard(
    actor: Actor,
    input: CreateReviewCardInput,
    idempotencyKey: unknown,
  ): Promise<{ status: number; body: ReviewCardMutationView }> {
    requireRole(actor, 'student');
    const result = await this.idem.execute(
      actor,
      'POST /ai-practice/review-cards',
      idempotencyKey,
      input,
      async (tx) => {
        const enrollment = await this.repo.findEnrollment(tx, input.enrollment_id, 'update');
        if (!enrollment || enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        if (enrollment.status === 'closed') {
          throw new AppError(409, 'ENROLLMENT_CLOSED');
        }
        if (enrollment.status !== 'active') {
          throw new AppError(409, 'INVALID_STATE');
        }

        const learnerCount = await this.repo.countLearnerSavedCards(tx, enrollment.id, actor.id);
        if (learnerCount >= 500) {
          throw new AppError(422, 'REVIEW_CARD_LIMIT_REACHED');
        }

        const learningPlanItemId = input.learning_plan_item_id ?? null;
        if (learningPlanItemId !== null) {
          const foundGoal = await this.repo.findGoalItemInEnrollment(
            tx,
            enrollment.id,
            learningPlanItemId,
          );
          if (!foundGoal) {
            throw new AppError(404, 'NOT_FOUND');
          }
          if (foundGoal.plan_status !== 'published') {
            throw new AppError(422, 'GOAL_NOT_CURRENT');
          }
        }

        const promptFront = scrubSensitiveText(input.prompt_front).trim().slice(0, 500);
        const answerBack = scrubSensitiveText(input.answer_back).trim().slice(0, 1000);
        const exampleSentence = input.example_sentence
          ? scrubSensitiveText(input.example_sentence).trim().slice(0, 500) || null
          : null;
        const deckName = input.deck_name
          ? scrubSensitiveText(input.deck_name).trim().slice(0, 80) || null
          : null;
        if (!promptFront || !answerBack) {
          throw new AppError(422, 'VALIDATION_FAILED');
        }

        const now = this.clock.now();
        const cardId = randomUUID();
        let createdRow: ReviewCardRow;
        try {
          createdRow = await this.repo.insertLearnerReviewCard(tx, {
            id: cardId,
            enrollment_id: enrollment.id,
            student_id: actor.id,
            skill: input.skill,
            category: input.category,
            prompt_front: promptFront,
            answer_back: answerBack,
            example_sentence: exampleSentence,
            learning_plan_item_id: learningPlanItemId,
            deck_name: deckName,
            now,
          });
        } catch (error) {
          if (error instanceof DatabaseError && error.code === '23505') {
            throw new AppError(409, 'REVIEW_CARD_EXISTS');
          }
          throw error;
        }

        await appendAudit(
          tx,
          actor,
          'ai_practice_review_card.created',
          'ai_practice_review_card',
          cardId,
          {
            focus_skill: input.skill,
            source_type: 'learner_saved',
          },
        );

        const summary = await this.repo.getReviewCardSummary(
          tx,
          enrollment.id,
          actor.id,
          now.toISOString(),
        );

        return {
          status: 201,
          body: {
            card: mapReviewCardRow(createdRow, now.getTime()),
            summary,
          },
        };
      },
      async (tx) => {
        requireRole(actor, 'student');
        const enrollment = await this.repo.findEnrollment(tx, input.enrollment_id);
        if (!enrollment || enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );

    return {
      status: result.status,
      body: result.body as ReviewCardMutationView,
    };
  }

  async patchReviewCard(
    actor: Actor,
    cardId: string,
    input: PatchReviewCardInput,
  ): Promise<ReviewCardMutationView> {
    requireRole(actor, 'student');
    return this.db.transaction(async (tx) => {
      // Lock enrollments -> ai_practice_review_cards in canonical parent-to-child order.
      const cardRef = required(await this.repo.findReviewCardById(tx, cardId, 'none'));
      if (cardRef.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      const enrollment = required(
        await this.repo.findEnrollment(tx, cardRef.enrollment_id, 'share'),
      );
      if (enrollment.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      const card = required(await this.repo.findReviewCardById(tx, cardId, 'update'));
      if (enrollment.status === 'closed') {
        throw new AppError(409, 'ENROLLMENT_CLOSED');
      }
      if (enrollment.status !== 'active') {
        throw new AppError(409, 'INVALID_STATE');
      }

      checkVersion(card.version, input.version);

      const mutatesContent =
        input.prompt_front !== undefined ||
        input.answer_back !== undefined ||
        input.example_sentence !== undefined ||
        input.skill !== undefined ||
        input.category !== undefined;
      if (card.source_type !== 'learner_saved' && mutatesContent) {
        throw new AppError(422, 'CARD_TEXT_IMMUTABLE');
      }

      const hasGoalId = Object.hasOwn(input, 'learning_plan_item_id');
      const nextGoalId = hasGoalId ? (input.learning_plan_item_id ?? null) : null;
      if (hasGoalId && nextGoalId !== null && nextGoalId !== card.learning_plan_item_id) {
        const foundGoal = await this.repo.findGoalItemInEnrollment(tx, enrollment.id, nextGoalId);
        if (!foundGoal) {
          throw new AppError(404, 'NOT_FOUND');
        }
        if (foundGoal.plan_status !== 'published') {
          throw new AppError(422, 'GOAL_NOT_CURRENT');
        }
      }

      const nextFront =
        input.prompt_front !== undefined
          ? scrubSensitiveText(input.prompt_front).trim().slice(0, 500)
          : undefined;
      const nextBack =
        input.answer_back !== undefined
          ? scrubSensitiveText(input.answer_back).trim().slice(0, 1000)
          : undefined;
      if ((nextFront !== undefined && !nextFront) || (nextBack !== undefined && !nextBack)) {
        throw new AppError(422, 'VALIDATION_FAILED');
      }

      const hasExample = Object.hasOwn(input, 'example_sentence');
      const nextExample =
        hasExample && input.example_sentence
          ? scrubSensitiveText(input.example_sentence).trim().slice(0, 500) || null
          : null;

      const hasDeckName = Object.hasOwn(input, 'deck_name');
      const nextDeckName =
        hasDeckName && input.deck_name
          ? scrubSensitiveText(input.deck_name).trim().slice(0, 80) || null
          : null;

      const now = this.clock.now();
      const restoringToActive = card.status === 'archived' && input.status === 'active';
      let updated: ReviewCardRow;
      try {
        updated = await this.repo.updateReviewCardContentOrStatus(tx, card.id, {
          prompt_front: nextFront,
          answer_back: nextBack,
          has_example_sentence: hasExample,
          example_sentence: nextExample,
          skill: input.skill,
          category: input.category,
          has_learning_plan_item_id: hasGoalId,
          learning_plan_item_id: nextGoalId,
          has_deck_name: hasDeckName,
          deck_name: nextDeckName,
          status: input.status,
          restore_due_at: restoringToActive ? now : null,
          now,
        });
      } catch (error) {
        if (error instanceof DatabaseError && error.code === '23505') {
          throw new AppError(409, 'REVIEW_CARD_EXISTS');
        }
        throw error;
      }

      await appendAudit(
        tx,
        actor,
        'ai_practice_review_card.updated',
        'ai_practice_review_card',
        card.id,
        {
          focus_skill: updated.skill,
          status: updated.status,
        },
      );

      const summary = await this.repo.getReviewCardSummary(
        tx,
        card.enrollment_id,
        actor.id,
        now.toISOString(),
      );

      return {
        card: mapReviewCardRow(updated, now.getTime()),
        summary,
      };
    });
  }

  async reviewCard(
    actor: Actor,
    cardId: string,
    input: ReviewCardDecisionInput,
    idempotencyKey: unknown,
  ): Promise<{ status: number; body: ReviewCardDecisionView }> {
    requireRole(actor, 'student');
    const result = await this.idem.execute(
      actor,
      `POST /ai-practice/review-cards/${cardId}/reviews`,
      idempotencyKey,
      input,
      async (tx) => {
        // Lock enrollments -> ai_practice_review_cards in canonical parent-to-child order.
        const cardRef = required(await this.repo.findReviewCardById(tx, cardId, 'none'));
        if (cardRef.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        const enrollment = required(
          await this.repo.findEnrollment(tx, cardRef.enrollment_id, 'share'),
        );
        if (enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        const card = required(await this.repo.findReviewCardById(tx, cardId, 'update'));
        if (enrollment.status === 'closed') {
          throw new AppError(409, 'ENROLLMENT_CLOSED');
        }
        if (enrollment.status !== 'active' || card.status === 'archived') {
          throw new AppError(409, 'INVALID_STATE');
        }

        const now = this.clock.now();
        const recallMode = input.recall_mode ?? 'flip';
        const transition = computeFsrsReviewTransition(card, input.rating, now);
        const updated = await this.repo.updateReviewCardAfterReview(tx, card.id, {
          leitner_box: transition.next_box,
          due_at: transition.due_at,
          last_reviewed_at: now,
          repetitions: transition.repetitions,
          lapses: transition.lapses,
          status: transition.status,
          fsrs_state: transition.fsrs_state,
          fsrs_stability: transition.fsrs_stability,
          fsrs_difficulty: transition.fsrs_difficulty,
          fsrs_elapsed_days: transition.fsrs_elapsed_days,
          fsrs_scheduled_days: transition.fsrs_scheduled_days,
          fsrs_step: transition.fsrs_step,
        });

        await this.repo.insertReviewLog(tx, {
          id: randomUUID(),
          card_id: card.id,
          enrollment_id: card.enrollment_id,
          student_id: actor.id,
          rating: input.rating,
          recall_mode: recallMode,
          previous_box: transition.previous_box,
          next_box: transition.next_box,
          interval_days: transition.interval_days,
          state_before: transition.log.state_before,
          state_after: transition.log.state_after,
          stability_before: transition.log.stability_before,
          stability_after: transition.log.stability_after,
          difficulty_before: transition.log.difficulty_before,
          difficulty_after: transition.log.difficulty_after,
          elapsed_days: transition.log.elapsed_days,
          scheduled_days: transition.log.scheduled_days,
          reviewed_at: now,
        });

        await appendAudit(
          tx,
          actor,
          'ai_practice_review_card.reviewed',
          'ai_practice_review_card',
          card.id,
          {
            focus_skill: card.skill,
            status: transition.status,
            leitner_box: transition.next_box,
            fsrs_state: transition.fsrs_state,
            rating: input.rating,
            recall_mode: recallMode,
          },
        );

        const summary = await this.repo.getReviewCardSummary(
          tx,
          card.enrollment_id,
          actor.id,
          now.toISOString(),
        );

        return {
          status: 200,
          body: {
            card: mapReviewCardRow(updated, now),
            previous_box: transition.previous_box,
            next_box: transition.next_box,
            interval_days: transition.interval_days,
            interval_minutes: transition.interval_minutes,
            fsrs_state: transition.fsrs_state,
            fsrs_stability: transition.fsrs_stability,
            fsrs_difficulty: transition.fsrs_difficulty,
            summary,
          },
        };
      },
      async (tx) => {
        requireRole(actor, 'student');
        const card = required(await this.repo.findReviewCardById(tx, cardId));
        if (card.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );

    return {
      status: result.status,
      body: result.body as ReviewCardDecisionView,
    };
  }

  private async assertActiveTeacher(sql: SqlClient, userId: string): Promise<void> {
    const active = await sql.query(
      `SELECT u.id
       FROM users u
       JOIN user_roles r ON r.user_id = u.id
       WHERE u.id = $1
         AND u.status = 'active'
         AND NOT u.must_change_password
         AND r.role = 'teacher'`,
      [userId],
    );
    if (!active.rows.length) {
      throw new AppError(403, 'FORBIDDEN');
    }
  }

  async listLessonVocabCards(actor: Actor, lessonId: string): Promise<LessonVocabListView> {
    requireRole(actor, 'admin', 'teacher', 'student');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const lesson = await lessonFor(tx, actor, lessonId, 'read', false);
      const rows = await this.repo.listLessonVocabCards(tx, lesson.id, lesson.enrollment_id);
      return {
        items: rows.map(mapTeacherVocabCardRow),
      };
    });
  }

  async pushLessonVocabCards(
    actor: Actor,
    lessonId: string,
    input: PushLessonVocabBatchInput,
    idempotencyKey: unknown,
  ): Promise<{ status: number; body: PushLessonVocabBatchView }> {
    requireRole(actor, 'teacher');

    const result = await this.idem.execute(
      actor,
      `POST /lessons/${lessonId}/vocab-cards`,
      idempotencyKey,
      input,
      async (tx) => {
        await this.assertActiveTeacher(tx, actor.id);
        const lessonRef = await lessonFor(tx, actor, lessonId, 'teach', false);

        // Lock enrollments -> lessons in canonical parent-to-child order.
        const enrollment = required(
          await this.repo.findEnrollment(tx, lessonRef.enrollment_id, 'update'),
        );
        if (enrollment.student_id === actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        if (enrollment.status !== 'active') {
          throw new AppError(409, 'INVALID_STATE');
        }

        const lesson = await lessonFor(tx, actor, lessonId, 'teach', true);
        if (lesson.status === 'cancelled') {
          throw new AppError(409, 'INVALID_STATE');
        }

        let lessonCount = await this.repo.countTeacherPushedLessonCards(tx, lesson.id);
        if (lessonCount >= 20) {
          throw new AppError(409, 'LESSON_VOCAB_LIMIT_REACHED');
        }
        let enrollmentCount = await this.repo.countTeacherPushedEnrollmentCards(tx, enrollment.id);
        if (enrollmentCount >= 200) {
          throw new AppError(409, 'TEACHER_VOCAB_LIMIT_REACHED');
        }

        const verifiedGoalIds = new Set<string>();
        const preparedCards: Array<{
          prompt_front: string;
          answer_back: string;
          example_sentence: string | null;
          skill: PushLessonVocabBatchInput['cards'][number]['skill'];
          category: PushLessonVocabBatchInput['cards'][number]['category'];
          learning_plan_item_id: string | null;
        }> = [];

        for (const card of input.cards) {
          const learningPlanItemId = card.learning_plan_item_id ?? null;
          if (learningPlanItemId !== null && !verifiedGoalIds.has(learningPlanItemId)) {
            const foundGoal = await this.repo.findGoalItemInEnrollment(
              tx,
              enrollment.id,
              learningPlanItemId,
            );
            if (!foundGoal) {
              throw new AppError(404, 'NOT_FOUND');
            }
            if (foundGoal.plan_status !== 'published') {
              throw new AppError(422, 'GOAL_NOT_CURRENT');
            }
            verifiedGoalIds.add(learningPlanItemId);
          }

          const promptFront = scrubSensitiveText(card.prompt_front).trim().slice(0, 500).trimEnd();
          const answerBack = scrubSensitiveText(card.answer_back).trim().slice(0, 1000).trimEnd();
          const exampleSentence = card.example_sentence
            ? scrubSensitiveText(card.example_sentence).trim().slice(0, 500).trimEnd() || null
            : null;
          if (!promptFront || !answerBack) {
            throw new AppError(422, 'VALIDATION_FAILED');
          }

          preparedCards.push({
            prompt_front: promptFront,
            answer_back: answerBack,
            example_sentence: exampleSentence,
            skill: card.skill,
            category: card.category,
            learning_plan_item_id: learningPlanItemId,
          });
        }

        const now = this.clock.now();
        const created: TeacherVocabCardView[] = [];
        let skippedDuplicateCount = 0;

        for (let index = 0; index < preparedCards.length; index += 1) {
          const card = preparedCards[index];
          if (!card) continue;
          const inserted = await this.repo.insertTeacherVocabCardWithSavepoint(tx, index, {
            id: randomUUID(),
            enrollment_id: enrollment.id,
            student_id: lesson.student_id,
            source_lesson_id: lesson.id,
            created_by: actor.id,
            skill: card.skill,
            category: card.category,
            prompt_front: card.prompt_front,
            answer_back: card.answer_back,
            example_sentence: card.example_sentence,
            learning_plan_item_id: card.learning_plan_item_id,
            now,
          });
          if (!inserted) {
            skippedDuplicateCount += 1;
            continue;
          }
          if (lessonCount >= 20) {
            throw new AppError(409, 'LESSON_VOCAB_LIMIT_REACHED');
          }
          if (enrollmentCount >= 200) {
            throw new AppError(409, 'TEACHER_VOCAB_LIMIT_REACHED');
          }
          lessonCount += 1;
          enrollmentCount += 1;
          created.push(mapTeacherVocabCardRow(inserted));
        }

        const firstCreated = created[0];
        if (firstCreated) {
          await deliverNotification(tx, {
            userId: lesson.student_id,
            lessonId: lesson.id,
            dedupeKey: `lesson:${lesson.id}:vocab:${String(idempotencyKey)}`,
            title: 'Từ vựng mới từ buổi học',
            body: `Giáo viên vừa gửi ${created.length} thẻ từ vựng mới vào Sổ Active Recall của bạn.`,
            actionUrl: `/student/on-tap?ho-so=${lesson.enrollment_id}`,
            entityType: 'lesson',
            entityId: lesson.id,
            now,
          });
          await appendAudit(tx, actor, 'lesson.vocab_pushed', 'lesson', lesson.id, {
            mode: 'teacher_pushed',
            focus_skill: firstCreated.skill,
          });
        }

        return {
          status: 201,
          body: {
            created_count: created.length,
            skipped_duplicate_count: skippedDuplicateCount,
            items: created,
          },
        };
      },
      async (tx) => {
        requireRole(actor, 'teacher');
        await this.assertActiveTeacher(tx, actor.id);
        await lessonFor(tx, actor, lessonId, 'teach', false);
      },
    );

    return {
      status: result.status,
      body: result.body as PushLessonVocabBatchView,
    };
  }

  async assertCanUploadAudioAttempt(
    actor: Actor,
    sessionId: string,
    idempotencyKey: unknown,
  ): Promise<void> {
    requireRole(actor, 'student');
    const parsedKey = z.uuid().safeParse(idempotencyKey);
    if (!parsedKey.success) {
      throw new AppError(422, 'IDEMPOTENCY_KEY_REQUIRED');
    }
    const effective = await this.effectiveConfig();
    if (effective.audio_mode !== 'provider_audio') {
      throw new AppError(409, 'AUDIO_MODE_DISABLED');
    }
    if (!this.providers.isEnabled()) {
      throw new AppError(503, 'AI_DISABLED');
    }
    const requestScope = `POST /ai-practice/sessions/${sessionId}/attempts/audio`;
    await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const session = required(await this.repo.findSessionById(tx, sessionId));
      if (session.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      const enrollment = required(await this.repo.findEnrollment(tx, session.enrollment_id));
      if (enrollment.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      // Allow unexpired idempotent retries to reach Idempotency.execute for replay / mismatch handling.
      const replay = await tx.query(
        `SELECT 1 FROM idempotency_records
         WHERE actor_id=$1 AND request_scope=$2 AND key=$3 AND expires_at > CURRENT_TIMESTAMP`,
        [actor.id, requestScope, parsedKey.data],
      );
      if (replay.rowCount) {
        return;
      }
      if (enrollment.status === 'closed') {
        throw new AppError(409, 'ENROLLMENT_CLOSED');
      }
      if (enrollment.status !== 'active' || session.skill !== 'speaking') {
        throw new AppError(409, 'INVALID_STATE');
      }
      await this.assertEnrollmentAiConsent(tx, enrollment.id, 'none');

      const now = this.clock.now();
      if (['queued', 'failed', 'expired', 'completed'].includes(session.status)) {
        throw new AppError(409, 'INVALID_STATE');
      }
      if (session.expires_at && Date.parse(session.expires_at) <= now.getTime()) {
        throw new AppError(409, 'INVALID_STATE');
      }
      const existingAttempts =
        (await this.repo.listAttemptsForSessions(tx, [session.id])).get(session.id) ?? [];
      if (existingAttempts.some((a) => a.status === 'queued' || a.status === 'running')) {
        throw new AppError(409, 'REQUEST_IN_PROGRESS');
      }
      const reusableFailedAttempt =
        typeof this.repo.resetFailedAttemptForResubmit === 'function'
          ? findReusableFailedAttempt(existingAttempts)
          : null;
      if (!reusableFailedAttempt && existingAttempts.length >= 3) {
        throw new AppError(409, 'MAX_ATTEMPTS_REACHED');
      }
    });
  }

  async submitAudioAttempt(
    actor: Actor,
    sessionId: string,
    payload: {
      buffer: Buffer;
      mimeType: string;
      transcriptText?: string | undefined;
    },
    idempotencyKey: unknown,
  ): Promise<{ status: number; body: PracticeAttemptSubmitView }> {
    requireRole(actor, 'student');
    const effective = await this.effectiveConfig();
    if (effective.audio_mode !== 'provider_audio') {
      throw new AppError(409, 'AUDIO_MODE_DISABLED');
    }
    if (!this.providers.isEnabled()) {
      throw new AppError(503, 'AI_DISABLED');
    }

    const validatedAudio = validateAudioAttemptPayload({
      buffer: payload.buffer,
      mimeType: payload.mimeType,
      maxAudioBytes: effective.max_audio_bytes,
    });

    const sanitizedHint =
      payload.transcriptText && payload.transcriptText.trim().length > 0
        ? sanitizeEssayText(payload.transcriptText, effective.max_input_chars)
        : null;
    const normalizedHintText = sanitizedHint && sanitizedHint.text ? sanitizedHint.text : null;

    let attemptIdToEnqueue: string | null = null;
    const idemPayload = {
      session_id: sessionId,
      audio_sha256: validatedAudio.audioSha256,
      mime_type: validatedAudio.normalizedMimeType,
      byte_length: validatedAudio.byteLength,
      duration_seconds: validatedAudio.durationSeconds,
      transcript_text: normalizedHintText,
    };

    const result = await this.idem.execute(
      actor,
      `POST /ai-practice/sessions/${sessionId}/attempts/audio`,
      idempotencyKey,
      idemPayload,
      async (tx) => {
        // Lock enrollments -> ai_consents -> ai_practice_sessions in canonical parent-to-child order.
        const sessionRef = required(await this.repo.findSessionById(tx, sessionId, 'none'));
        if (sessionRef.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        const enrollment = required(
          await this.repo.findEnrollment(tx, sessionRef.enrollment_id, 'share'),
        );
        if (enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        if (enrollment.status === 'closed') {
          throw new AppError(409, 'ENROLLMENT_CLOSED');
        }
        if (enrollment.status !== 'active' || sessionRef.skill !== 'speaking') {
          throw new AppError(409, 'INVALID_STATE');
        }
        await this.assertEnrollmentAiConsent(tx, enrollment.id, 'share');
        const session = required(await this.repo.findSessionById(tx, sessionId, 'update'));

        const now = this.clock.now();
        if (['queued', 'failed', 'expired', 'completed'].includes(session.status)) {
          throw new AppError(409, 'INVALID_STATE');
        }
        if (session.expires_at && Date.parse(session.expires_at) <= now.getTime()) {
          throw new AppError(409, 'INVALID_STATE');
        }

        const existingAttempts =
          (await this.repo.listAttemptsForSessions(tx, [session.id])).get(session.id) ?? [];
        if (existingAttempts.some((a) => a.status === 'queued' || a.status === 'running')) {
          throw new AppError(409, 'REQUEST_IN_PROGRESS');
        }
        const reusableFailedAttempt =
          typeof this.repo.resetFailedAttemptForResubmit === 'function'
            ? findReusableFailedAttempt(existingAttempts)
            : null;
        if (!reusableFailedAttempt && existingAttempts.length >= 3) {
          throw new AppError(409, 'MAX_ATTEMPTS_REACHED');
        }

        const supportedMimes = this.providers.supportedAudioUploadMimes();
        if (!supportedMimes.includes(validatedAudio.normalizedMimeType)) {
          throw new AppError(
            422,
            'INVALID_AUDIO_FORMAT',
            `Current live AI provider only accepts ${supportedMimes.join(', ')} (received ${validatedAudio.normalizedMimeType})`,
          );
        }

        const attemptNumber = reusableFailedAttempt
          ? reusableFailedAttempt.attempt_number
          : existingAttempts.length + 1;
        const attemptId = reusableFailedAttempt ? reusableFailedAttempt.id : randomUUID();
        const audioSubmissionPayload = {
          transcript_text: normalizedHintText,
          input_modality: 'audio_upload' as const,
          duration_seconds: validatedAudio.durationSeconds,
          audio_mime_type: validatedAudio.normalizedMimeType,
          audio_byte_length: validatedAudio.byteLength,
          original_char_count: sanitizedHint?.originalCharCount ?? 0,
          truncated: sanitizedHint?.truncated ?? false,
        };
        const savedAttempt = reusableFailedAttempt
          ? required(
              await this.repo.resetFailedAttemptForResubmit(tx, reusableFailedAttempt.id, {
                submission_payload: audioSubmissionPayload,
                transcript_text: normalizedHintText,
                grading_mode: 'ai_rubric',
                created_at: now,
              }),
            )
          : await this.repo.insertAttempt(tx, {
              id: attemptId,
              session_id: session.id,
              attempt_number: attemptNumber,
              submission_payload: audioSubmissionPayload,
              transcript_text: normalizedHintText,
              ai_feedback_payload: null,
              rubric_version: session.rubric_version,
              criteria_evaluated: null,
              criteria_omitted: null,
              overall_band_estimate: null,
              grading_mode: 'ai_rubric',
              status: 'queued',
              provider_name: null,
              model_name: null,
              error_code: null,
              created_at: now,
              completed_at: null,
            });

        await this.repo.insertAttemptAudio(tx, {
          attempt_id: attemptId,
          mime_type: validatedAudio.normalizedMimeType,
          audio_bytes: payload.buffer,
          duration_seconds: validatedAudio.durationSeconds,
          audio_sha256: validatedAudio.audioSha256,
        });

        if (session.status === 'ready') {
          await this.repo.updateSessionStatus(tx, session.id, ['ready'], 'in_progress');
        }

        await appendAudit(
          tx,
          actor,
          'ai_practice_attempt.submitted',
          'ai_practice_attempt',
          attemptId,
          {
            session_id: session.id,
            attempt_number: attemptNumber,
            grading_mode: 'ai_rubric',
            focus_skill: 'speaking',
          },
        );

        attemptIdToEnqueue = attemptId;
        const updatedRow = required(await this.repo.findSessionById(tx, session.id));
        const updatedView = await this.loadSessionView(tx, updatedRow);
        return {
          status: 201,
          body: {
            session: updatedView,
            attempt: mapAttemptRow(savedAttempt),
          },
        };
      },
      async (tx) => {
        requireRole(actor, 'student');
        const session = required(await this.repo.findSessionById(tx, sessionId));
        if (session.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );

    if (attemptIdToEnqueue) {
      this.worker.enqueueAttempt(attemptIdToEnqueue);
    }

    return {
      status: result.status,
      body: result.body as PracticeAttemptSubmitView,
    };
  }

  async getListeningAudio(actor: Actor, sessionId: string): Promise<ListeningAudioSynthesisView> {
    requireRole(actor, 'student');
    const effective = await this.effectiveConfig();
    if (effective.audio_mode !== 'provider_audio') {
      throw new AppError(409, 'AUDIO_MODE_DISABLED');
    }
    if (!this.providers.isEnabled()) {
      throw new AppError(503, 'AI_DISABLED');
    }

    const now = this.clock.now();
    const loaded = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const session = required(await this.repo.findSessionById(tx, sessionId));
      if (session.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      const enrollment = await this.repo.findEnrollment(tx, session.enrollment_id);
      if (!enrollment || enrollment.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      await this.assertEnrollmentAiConsent(tx, enrollment.id, 'none');
      if (
        session.skill !== 'listening' ||
        !['ready', 'in_progress', 'completed'].includes(session.status)
      ) {
        throw new AppError(409, 'INVALID_STATE');
      }
      if (
        session.status !== 'completed' &&
        session.expires_at &&
        Date.parse(session.expires_at) <= this.clock.now().getTime()
      ) {
        throw new AppError(409, 'INVALID_STATE');
      }
      const parsed = listeningPromptStoredSchema.safeParse(session.prompt_payload);
      if (!parsed.success) {
        throw new AppError(409, 'INVALID_STATE');
      }
      const cached = await this.repo.findListeningAudio(tx, session.id);
      if (!cached) {
        if (enrollment.status === 'closed') {
          throw new AppError(409, 'ENROLLMENT_CLOSED');
        }
        if (enrollment.status !== 'active') {
          throw new AppError(409, 'INVALID_STATE');
        }
        if (session.expires_at && Date.parse(session.expires_at) <= now.getTime()) {
          throw new AppError(409, 'INVALID_STATE');
        }
      }
      return {
        enrollmentId: enrollment.id,
        sessionId: session.id,
        audioScript: parsed.data.audio_script,
        segments: parsed.data.segments,
        cached,
      };
    });

    if (loaded.cached) {
      return {
        session_id: loaded.sessionId,
        mime_type: loaded.cached.mime_type,
        audio_base64: loaded.cached.audio_bytes.toString('base64'),
        byte_length: loaded.cached.audio_bytes.byteLength,
        duration_seconds: loaded.cached.duration_seconds,
        segments_count: loaded.segments.length,
        provider_name: loaded.cached.provider_name,
      };
    }

    const existingInFlight = this.inFlightAudio.get(loaded.sessionId);
    if (existingInFlight) {
      return existingInFlight;
    }

    const synthesisTask = (async (): Promise<ListeningAudioSynthesisView> => {
      const rechecked = await this.repo.findListeningAudio(this.db, loaded.sessionId);
      if (rechecked) {
        return {
          session_id: loaded.sessionId,
          mime_type: rechecked.mime_type,
          audio_base64: rechecked.audio_bytes.toString('base64'),
          byte_length: rechecked.audio_bytes.byteLength,
          duration_seconds: rechecked.duration_seconds,
          segments_count: loaded.segments.length,
          provider_name: rechecked.provider_name,
        };
      }

      await this.ttsThrottle.hit(`ai-tts:user:${actor.id}`, this.clock.now().getTime());

      let synthesized;
      try {
        synthesized = await this.providers.synthesizeListeningAudio({
          sessionId: loaded.sessionId,
          audioScript: loaded.audioScript,
          segments: loaded.segments,
        });
      } catch (error) {
        if (error instanceof AiProviderException) {
          const status =
            error.code === 'AI_DISABLED' ? 503 : error.code === 'AI_PROVIDER_TIMEOUT' ? 504 : 502;
          throw new AppError(status, error.code, error.message);
        }
        throw new AppError(502, 'AI_PROVIDER_ERROR');
      }

      await this.db.transaction(async (tx) => {
        await this.repo.findEnrollment(tx, loaded.enrollmentId, 'share');
        await this.assertEnrollmentAiConsent(tx, loaded.enrollmentId, 'share');
        await this.repo.upsertListeningAudio(tx, {
          session_id: loaded.sessionId,
          mime_type: synthesized.mimeType,
          audio_bytes: synthesized.buffer,
          duration_seconds: synthesized.durationSeconds,
          provider_name: synthesized.provider,
          model_name: synthesized.model,
        });
      });

      return {
        session_id: loaded.sessionId,
        mime_type: synthesized.mimeType,
        audio_base64: synthesized.buffer.toString('base64'),
        byte_length: synthesized.buffer.byteLength,
        duration_seconds: synthesized.durationSeconds,
        segments_count: loaded.segments.length,
        provider_name: synthesized.provider,
      };
    })();

    this.inFlightAudio.set(loaded.sessionId, synthesisTask);
    try {
      return await synthesisTask;
    } finally {
      if (this.inFlightAudio.get(loaded.sessionId) === synthesisTask) {
        this.inFlightAudio.delete(loaded.sessionId);
      }
    }
  }
}
