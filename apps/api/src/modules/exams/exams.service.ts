import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { z } from 'zod';
import { isAdminWithAnyPermission, isAdminWithPermission } from '../../shared/authorization/actor';
import type { Actor } from '../../shared/authorization/actor';
import {
  MemoryThrottleStore,
  Throttle,
  ThrottleStore,
} from '../../shared/authorization/throttle-store';
import { Clock } from '../../shared/clock/clock';
import { Database, runBestEffortWithSavepoint } from '../../shared/database/database';
import type { SqlClient } from '../../shared/database/database';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import {
  contentDispositionForAttachment,
  sanitizeR2KeySegment,
  validateAttachmentUpload,
} from '../../shared/storage/file-policy';
import { R2StorageService } from '../../shared/storage/r2-storage.service';
import { enrollmentFor } from '../academics/academics.public';
import { requireFirstPurchasePayment } from '../academics/first-purchase.policy';
import {
  AiProviderException,
  AiProviderRegistry,
  type AiAudioInput,
} from '../ai/infrastructure/ai-provider';
import { AiSettingsService, type ResolvedAiConfig } from '../ai/application/ai-settings.service';
import { KnowledgeGraphService } from '../ai/application/knowledge-graph.service';
import type { KnowledgeGraphAiSnapshot } from '../ai/knowledge-graph.dto';
import { inspectAudioBuffer } from '../ai/domain/audio-inspector';
import { batchUpsertReviewCards } from '../ai/infrastructure/review-card-sync';
import { appendAudit } from '../audit/audit.public';
import type { Skill } from '../learning/learning.public';
import type { UploadedFileInput } from '../learning/application/attachments.service';
import { deliverNotification } from '../notifications/notifications.public';
import {
  CAT_MAX_ITEMS,
  CAT_MIN_ITEMS,
  CAT_SE_THRESHOLD,
  estimateThetaEap,
  selectNextAdaptiveItem,
  shouldStopAdaptiveTest,
  thetaToCefr,
  toAdaptiveSummary,
  type AdaptiveHistoryEntry,
  type AdaptivePoolItem,
  type AdaptiveSkill,
  type AdaptiveState,
} from './adaptive-cat.policy';
import { ExamContentStore } from './exam-content.store';
import {
  buildFixtureRubricGrade,
  buildRubricGradingPrompt,
  computePostSubmitSummary,
  extractExamErrorReviewCards,
  mergeExamIntoPceLearnerProfile,
  validateRubricGradingOutput,
  type RubricGradeOutput,
} from './exam-feedback-loop.policy';
import {
  learningPackageMetaOutputSchema,
  type CefrLevel,
  type ExamPostSubmitSummary,
  type ExamTrack,
  type assignExamPaperInput,
  type createTeacherPaperInput,
  type generateAiExamInput,
  type generateTeacherAiExamInput,
  type publishAndAssignPaperInput,
  type saveAttemptAnswersInput,
  type startAdaptiveAttemptInput,
  type startExamAttemptInput,
  type submitAdaptiveAnswerInput,
  type submitExamAttemptInput,
  type teacherAttemptsQuery,
  type teacherGradeAttemptInput,
  type updateTeacherPaperInput,
} from './exams.dto';
import {
  applyTeacherManualGrades,
  buildAiExamGapPrompt,
  buildAiExamPrompt,
  buildFixtureAiExamDraft,
  buildFixtureGapQuestions,
  computePercentScore,
  gradeAttemptObjective,
  maskQuestionForStudent,
  roundScore,
  validateAiExamDraft,
  type AiExamDraftQuestion,
  type ExamQuestionRecord,
  type QuestionGradingDetail,
} from './exams.policy';
import {
  ExamsRepository,
  type ExamAssignmentRow,
  type ExamAttachmentRow,
  type ExamAttemptRow,
  type ExamPaperRow,
} from './exams.repository';
import { syncExamPaperToLearningContentIndex } from './learning-content-index-sync';
import {
  assembleLearningPackage,
  retrieveBankQuestionsForLearner,
  type BankCandidatePaper,
} from './retrieval-first.policy';

export const MAX_EXAM_ATTACHMENTS_PER_PAPER = 10;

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

function mapAiError(error: unknown): never {
  if (error instanceof AiProviderException) {
    if (error.code === 'AI_DISABLED') throw new AppError(503, 'AI_DISABLED');
    if (error.code === 'AI_PROVIDER_TIMEOUT') throw new AppError(504, 'AI_TIMEOUT');
    throw new AppError(502, 'AI_PROVIDER_ERROR');
  }
  throw error;
}

function extractKgFocusTopics(snapshot: KnowledgeGraphAiSnapshot | null): string[] {
  if (!snapshot) return [];
  const raw = [
    ...snapshot.weak_criteria.map((c) => c.title),
    ...snapshot.recurring_errors.map((e) => e.pattern),
    ...snapshot.at_risk_fsrs_topics.map((t) => t.label),
  ]
    .map((s) => s.trim())
    .filter(Boolean);
  return Array.from(new Set(raw)).slice(0, 6);
}

function normalizeQuestionInputs(
  questions: z.infer<typeof createTeacherPaperInput>['questions'],
  allowedExistingIds?: ReadonlySet<string>,
) {
  const seenPreservedIds = new Set<string>();
  return questions.map((q) => {
    const cleanOptions = (q.options ?? []).map((opt) => ({
      key: opt.key.trim(),
      text: opt.text.trim(),
    }));
    const rawCorrect = q.correct_answer?.trim() || null;
    if (q.question_type === 'mcq' || q.question_type === 'true_false') {
      if (cleanOptions.length < 2 || !rawCorrect) {
        throw new AppError(422, 'VALIDATION_FAILED');
      }
      if (!cleanOptions.some((o) => o.key.toLowerCase() === rawCorrect.toLowerCase())) {
        throw new AppError(422, 'VALIDATION_FAILED');
      }
    } else if (q.question_type === 'short_answer' && !rawCorrect) {
      throw new AppError(422, 'VALIDATION_FAILED');
    }
    const preservedId =
      q.id && (!allowedExistingIds || allowedExistingIds.has(q.id)) && !seenPreservedIds.has(q.id)
        ? q.id
        : undefined;
    if (preservedId) {
      seenPreservedIds.add(preservedId);
    }
    return {
      ...(preservedId ? { id: preservedId } : {}),
      skill: q.skill,
      question_type: q.question_type,
      passage: q.passage?.trim() || null,
      prompt: q.prompt.trim(),
      options: cleanOptions,
      correct_answer: q.question_type === 'essay' ? null : rawCorrect,
      explanation: (q.explanation ?? '').trim(),
      points: q.points,
      ...(q.rubric !== undefined ? { rubric: q.rubric } : {}),
      ...(q.transcript !== undefined ? { transcript: q.transcript } : {}),
      ...(q.audio_attachment_id !== undefined
        ? { audio_attachment_id: q.audio_attachment_id }
        : {}),
      ...(q.provenance !== undefined ? { provenance: q.provenance } : {}),
      ...(q.source_paper_id !== undefined ? { source_paper_id: q.source_paper_id } : {}),
    };
  });
}

function summarizePaperAttempts(
  paperId: string,
  attempts: readonly ExamAttemptRow[],
): {
  attempts_count: number;
  wrong_question_count: number;
  best_percent: number | null;
  latest_attempt_id: string | null;
  latest_attempt_status: ExamAttemptRow['status'] | null;
} {
  const paperAttempts = attempts.filter((a) => a.paper_id === paperId);
  const [latest] = paperAttempts;
  if (!latest) {
    return {
      attempts_count: 0,
      wrong_question_count: 0,
      best_percent: null,
      latest_attempt_id: null,
      latest_attempt_status: null,
    };
  }
  const finished = paperAttempts.filter((a) => a.status === 'submitted' || a.status === 'graded');
  const bestPercent = finished.length
    ? Math.max(...finished.map((a) => Number(a.percent_score)))
    : null;
  const wrongIds = new Set<string>();
  const latestFinished = finished[0];
  if (latestFinished) {
    for (const [qId, detail] of Object.entries(latestFinished.grading_details ?? {})) {
      if (detail && detail.is_correct === false && detail.needs_manual === false) {
        wrongIds.add(qId);
      }
    }
  }
  return {
    attempts_count: paperAttempts.length,
    wrong_question_count: wrongIds.size,
    best_percent: bestPercent,
    latest_attempt_id: latest.id,
    latest_attempt_status: latest.status,
  };
}

function extractLearningPackageMeta(aiMetadata: Record<string, unknown> | null) {
  if (!aiMetadata || typeof aiMetadata !== 'object') return null;
  const candidate = aiMetadata.learning_package;
  if (!candidate || typeof candidate !== 'object') return null;
  const parsed = learningPackageMetaOutputSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

function extractSourceAttribution(paper: ExamPaperRow): string {
  const meta = paper.source_metadata;
  if (meta && typeof meta === 'object') {
    const src = meta.source as Record<string, unknown> | undefined;
    if (src && typeof src === 'object') {
      const publisher = typeof src.publisher === 'string' ? src.publisher.trim() : '';
      const license = typeof src.license === 'string' ? src.license.trim() : '';
      if (publisher && license) return `${publisher} (${license})`;
      if (publisher) return publisher;
    }
  }
  return 'FluentDuo Practice Bank';
}

function extractPaperTopics(paper: ExamPaperRow): string[] {
  const meta = paper.source_metadata;
  if (meta && typeof meta === 'object' && Array.isArray(meta.topics)) {
    return meta.topics.filter((t): t is string => typeof t === 'string' && t.trim().length > 0);
  }
  return [];
}

function toPaperSummaryDto(
  row: ExamPaperRow,
  attempts: readonly ExamAttemptRow[] = [],
  assignment: ExamAssignmentRow | null = null,
) {
  const stats = summarizePaperAttempts(row.id, attempts);
  return {
    id: row.id,
    source_type: row.source_type,
    status: row.status,
    visibility: row.visibility,
    title: row.title,
    summary: row.summary,
    exam_track: row.exam_track,
    cefr_level: row.cefr_level,
    focus_skills: row.focus_skills,
    duration_minutes: row.duration_minutes,
    pass_percent: row.pass_percent,
    is_timed: row.is_timed,
    author_id: row.author_id,
    author_name: row.author_name,
    enrollment_id: row.enrollment_id,
    total_points: row.total_points,
    question_count: row.question_count,
    attachment_count: Number(row.attachment_count ?? 0),
    stored_in_r2: Boolean(row.content_r2_key),
    attempts_count: stats.attempts_count,
    wrong_question_count: stats.wrong_question_count,
    best_percent: stats.best_percent,
    latest_attempt_id: stats.latest_attempt_id,
    latest_attempt_status: stats.latest_attempt_status,
    assignment: assignment
      ? {
          id: assignment.id,
          due_at: assignment.due_at ? assignment.due_at.toISOString() : null,
          max_attempts: assignment.max_attempts,
          note: assignment.note,
        }
      : null,
    learning_package: extractLearningPackageMeta(row.ai_metadata),
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
    version: row.version,
  };
}

function toAttachmentDto(row: ExamAttachmentRow, canDelete: boolean) {
  return {
    id: row.id,
    paper_id: row.paper_id,
    question_id: row.question_id,
    file_name: row.file_name,
    mime_type: row.mime_type,
    size_bytes: row.size_bytes,
    sha256: row.sha256,
    uploaded_by: row.uploaded_by,
    created_at: row.created_at.toISOString(),
    content_url: `/api/v1/exams/attachments/${row.id}/content`,
    download_url: `/api/v1/exams/attachments/${row.id}/content?download=1`,
    can_delete: canDelete,
  };
}

function toAttemptDto(row: ExamAttemptRow, speakingAudioEnabled?: boolean) {
  const audioKeys =
    row.speaking_audio_r2_keys && typeof row.speaking_audio_r2_keys === 'object'
      ? Object.keys(row.speaking_audio_r2_keys)
      : [];
  const adaptiveSummary = toAdaptiveSummary(row.adaptive_state);
  const effectivePaperTitle =
    row.attempt_mode === 'adaptive' && adaptiveSummary
      ? `Kiểm tra thích ứng CAT · ${adaptiveSummary.target_track.toUpperCase()}`
      : row.paper_title;
  return {
    id: row.id,
    paper_id: row.paper_id,
    paper_title: effectivePaperTitle,
    source_type: row.source_type,
    exam_track: adaptiveSummary ? adaptiveSummary.target_track : row.exam_track,
    cefr_level: adaptiveSummary ? adaptiveSummary.estimated_cefr : row.cefr_level,
    duration_minutes: row.duration_minutes,
    pass_percent: row.pass_percent,
    enrollment_id: row.enrollment_id,
    student_id: row.student_id,
    student_name: row.student_name,
    assignment_id: row.assignment_id,
    attempt_mode: row.attempt_mode,
    status: row.status,
    question_ids: row.question_ids,
    answers: row.answers ?? {},
    grading_details: row.submitted_at ? (row.grading_details ?? {}) : {},
    auto_score: Number(row.auto_score),
    manual_score: row.manual_score === null ? null : Number(row.manual_score),
    total_score: Number(row.total_score),
    max_score: Number(row.max_score),
    percent_score: Number(row.percent_score),
    passed: Number(row.percent_score) >= row.pass_percent,
    needs_teacher_review: row.needs_teacher_review,
    teacher_feedback: row.teacher_feedback ?? '',
    reviewed_by: row.reviewed_by,
    reviewed_at: row.reviewed_at ? row.reviewed_at.toISOString() : null,
    started_at: row.started_at.toISOString(),
    expires_at: row.expires_at ? row.expires_at.toISOString() : null,
    submitted_at: row.submitted_at ? row.submitted_at.toISOString() : null,
    ...(row.post_submit_summary !== undefined
      ? { post_submit_summary: row.post_submit_summary ?? null }
      : {}),
    ...(row.adaptive_state !== undefined ? { adaptive_summary: adaptiveSummary } : {}),
    ...(audioKeys.length > 0 ? { speaking_audio_question_ids: audioKeys } : {}),
    ...(speakingAudioEnabled !== undefined ? { speaking_audio_enabled: speakingAudioEnabled } : {}),
    version: row.version,
  };
}

function canReadTeacherPapers(actor: Actor): boolean {
  return (
    isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage') ||
    actor.roles.includes('teacher')
  );
}

function canManagePaperAttachments(actor: Actor, paper: ExamPaperRow): boolean {
  if (isAdminWithPermission(actor, 'academics.manage')) {
    return paper.source_type === 'teacher' || paper.source_type === 'bank';
  }
  return (
    actor.roles.includes('teacher') &&
    paper.source_type === 'teacher' &&
    paper.author_id === actor.id
  );
}

const TEACHER_AI_EXAM_LIMIT_PER_HOUR = 20;
const TEACHER_AI_EXAM_WINDOW_MS = 60 * 60 * 1000;

@Injectable()
export class ExamsService {
  private readonly teacherAiExamThrottle: Throttle;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(ExamsRepository) private readonly repo: ExamsRepository,
    @Inject(ExamContentStore) private readonly contentStore: ExamContentStore,
    @Optional() @Inject(R2StorageService) private readonly storage?: R2StorageService,
    @Optional() @Inject(KnowledgeGraphService) private readonly kg?: KnowledgeGraphService,
    @Optional() @Inject(AiProviderRegistry) private readonly ai?: AiProviderRegistry,
    @Optional() @Inject(AiSettingsService) private readonly aiSettings?: AiSettingsService,
    @Optional()
    @Inject(ThrottleStore)
    throttleStore: ThrottleStore = new MemoryThrottleStore(),
  ) {
    this.teacherAiExamThrottle = new Throttle(
      throttleStore,
      TEACHER_AI_EXAM_LIMIT_PER_HOUR,
      TEACHER_AI_EXAM_WINDOW_MS,
    );
  }

  private async resolveLiveAiConfig(): Promise<ResolvedAiConfig | null> {
    if (this.aiSettings) {
      const cfg = await this.aiSettings.refreshConfig();
      if (this.ai) {
        await this.ai.refreshConfig();
      }
      return cfg;
    }
    if (this.ai) {
      return this.ai.refreshConfig();
    }
    return null;
  }

  private async assertAiConsentAndDailyQuota(
    sql: SqlClient,
    actor: Actor,
    enrollmentId: string | null,
    aiCfg: ResolvedAiConfig,
    now: Date,
    options?: { lockQuota?: boolean; additionalInFlight?: number },
  ): Promise<void> {
    if (!aiCfg.ai_enabled || aiCfg.execution_mode === 'disabled') {
      throw new AppError(503, 'AI_DISABLED');
    }

    if (enrollmentId) {
      const consentRow = (
        await sql.query<{ allowed: boolean }>(
          `SELECT allowed FROM ai_consents WHERE enrollment_id = $1${options?.lockQuota ? ' FOR SHARE' : ''}`,
          [enrollmentId],
        )
      ).rows[0];
      const consentDefault = this.aiSettings
        ? await this.aiSettings.resolveConsentDefault(sql)
        : aiCfg.consent_default;
      const consentAllowed = consentRow ? consentRow.allowed : consentDefault === 'allowed';
      if (!consentAllowed) {
        throw new AppError(409, 'AI_CONSENT_REQUIRED');
      }
    }

    if (options?.lockQuota) {
      await sql.query("SELECT pg_advisory_xact_lock(hashtext('ai_exam_quota:' || $1))", [actor.id]);
    }

    const isLearnerActor =
      actor.roles.includes('student') &&
      !actor.roles.includes('teacher') &&
      !isAdminWithPermission(actor, 'academics.manage');
    const dailyLimit = isLearnerActor ? aiCfg.learner_daily_limit : aiCfg.daily_user_limit;
    const dayStart = startOfVnDayIso(now);
    const usageSql = isLearnerActor
      ? `SELECT (
           (SELECT COUNT(*)::int FROM ai_practice_sessions WHERE student_id = $1 AND created_at >= $2::timestamptz) +
           (SELECT COUNT(*)::int FROM ai_practice_conversations WHERE student_id = $1 AND created_at >= $2::timestamptz) +
           (SELECT COUNT(*)::int FROM exam_papers p JOIN enrollments e ON e.id = p.enrollment_id WHERE p.source_type = 'ai' AND e.student_id = $1 AND p.created_at >= $2::timestamptz) +
           (SELECT COUNT(*)::int FROM audit_events WHERE actor_id = $1 AND action = 'exam.attempt_submitted' AND COALESCE((safe_metadata->>'ai_essay_graded')::boolean, FALSE) = TRUE AND created_at >= $2::timestamptz)
         )::int AS count`
      : `SELECT (
           (SELECT COUNT(*)::int FROM ai_jobs WHERE requested_by = $1 AND created_at >= $2::timestamptz) +
           (SELECT COUNT(*)::int FROM audit_events WHERE actor_id = $1 AND action IN ('exam.ai_generated', 'exam.teacher_ai_generated', 'exam.attempt_submitted') AND (action = 'exam.ai_generated' OR (action = 'exam.teacher_ai_generated' AND COALESCE((safe_metadata->>'generated_count')::int, 1) > 0) OR COALESCE((safe_metadata->>'ai_essay_graded')::boolean, FALSE) = TRUE) AND created_at >= $2::timestamptz)
         )::int AS count`;
    const usedRow = (await sql.query<{ count: number }>(usageSql, [actor.id, dayStart])).rows[0];
    const usedToday = Number(usedRow?.count ?? 0) + (options?.additionalInFlight ?? 0);
    if (usedToday >= dailyLimit) {
      throw new AppError(429, 'AI_DAILY_LIMIT');
    }
  }

  private async authorizePaperRead(sql: SqlClient, actor: Actor, paper: ExamPaperRow) {
    const isStaffAuthor =
      isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage') ||
      (actor.roles.includes('teacher') &&
        (paper.author_id === actor.id ||
          (paper.visibility === 'library' && paper.status === 'published')));
    if (!isStaffAuthor) {
      if (!actor.roles.includes('student')) throw new AppError(403, 'FORBIDDEN');
      if (paper.status !== 'published') throw new AppError(403, 'FORBIDDEN');
      if (paper.visibility === 'private') {
        if (!paper.enrollment_id) throw new AppError(403, 'FORBIDDEN');
        const enrollment = await enrollmentFor(sql, actor, paper.enrollment_id, 'read');
        if (enrollment.student_id !== actor.id) throw new AppError(403, 'FORBIDDEN');
      } else if (paper.visibility === 'assigned') {
        const check = await sql.query<{ id: string }>(
          `SELECT ea.id FROM exam_assignments ea
           JOIN enrollments e ON e.id = ea.enrollment_id
           WHERE ea.paper_id = $1 AND e.student_id = $2
           LIMIT 1`,
          [paper.id, actor.id],
        );
        if (!check.rows[0]) throw new AppError(403, 'FORBIDDEN');
      } else if (paper.visibility === 'library') {
        // Published library papers are accessible to authenticated students.
      } else {
        throw new AppError(403, 'FORBIDDEN');
      }
    }
    return { isStaffAuthor };
  }

  async listStudentHub(actor: Actor, enrollmentId: string) {
    if (
      !isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage') &&
      !actor.roles.includes('student')
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const now = this.clock.now();
    const raw = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await enrollmentFor(tx, actor, enrollmentId, 'read');
      const assignedRows = await this.repo.listAssignedPapersForEnrollment(tx, enrollment.id);
      const aiPapers = await this.repo.listAiPapersForEnrollment(tx, enrollment.id);
      const bankPapers = await this.repo.listPracticeBankPapers(tx);
      const attempts = await this.repo.listAttemptsForEnrollment(tx, enrollment.id);
      const kgSnapshot = this.kg ? await this.kg.loadAiSnapshot(tx, enrollment.id, now) : null;
      return { assignedRows, aiPapers, bankPapers, attempts, kgSnapshot };
    });

    const attempts = await this.contentStore.hydrateAttempts(raw.attempts);
    const assignedIds = new Set(raw.assignedRows.map((r) => r.paper.id));
    const assigned_exams = raw.assignedRows.map((item) =>
      toPaperSummaryDto(item.paper, attempts, item.assignment),
    );
    const ai_exams = raw.aiPapers.map((p) => toPaperSummaryDto(p, attempts));
    const practice_bank = raw.bankPapers
      .filter((p) => !assignedIds.has(p.id) || p.visibility === 'library')
      .map((p) => toPaperSummaryDto(p, attempts));

    const gradedAttempts = attempts.filter(
      (a) => a.status === 'graded' || a.status === 'submitted',
    );
    const pendingAssigned = assigned_exams.filter((e) => e.attempts_count === 0).length;
    const avgPercent = gradedAttempts.length
      ? roundScore(
          gradedAttempts.reduce((acc, a) => acc + Number(a.percent_score), 0) /
            gradedAttempts.length,
        )
      : null;

    const wrongTotal = new Map<string, number>();
    for (const summary of [...assigned_exams, ...ai_exams, ...practice_bank]) {
      wrongTotal.set(summary.id, summary.wrong_question_count);
    }
    const wrong_questions_total = Array.from(wrongTotal.values()).reduce((a, b) => a + b, 0);

    return {
      assigned_exams,
      ai_exams,
      practice_bank,
      recent_attempts: attempts.slice(0, 15).map((a) => toAttemptDto(a)),
      summary: {
        pending_assigned: pendingAssigned,
        avg_percent: avgPercent,
        completed_count: gradedAttempts.length,
        wrong_questions_total,
      },
      kg_focus_topics: extractKgFocusTopics(raw.kgSnapshot),
    };
  }

  async generateAiExam(actor: Actor, input: z.infer<typeof generateAiExamInput>) {
    if (!isAdminWithPermission(actor, 'academics.manage') && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const now = this.clock.now();
    const strategy = input.generation_mode ?? 'retrieval_first';
    const aiCfg = await this.resolveLiveAiConfig();
    if (
      strategy === 'generate_only' &&
      (this.ai || this.aiSettings) &&
      (!aiCfg || !aiCfg.ai_enabled || aiCfg.execution_mode === 'disabled')
    ) {
      throw new AppError(503, 'AI_DISABLED');
    }

    // Phase 1: Read learner context, Knowledge Graph weak topics, and published R2 bank candidates.
    const prep = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'read');
      if (enrollment.status === 'closed') throw new AppError(409, 'ENROLLMENT_CLOSED');
      if (aiCfg && strategy === 'generate_only') {
        await this.assertAiConsentAndDailyQuota(tx, actor, enrollment.id, aiCfg, now);
      }
      const snapshot = this.kg ? await this.kg.loadAiSnapshot(tx, enrollment.id, now) : null;
      const attempts = await this.repo.listAttemptsForEnrollment(tx, enrollment.id);
      const recentAiPapers = await this.repo.listAiPapersForEnrollment(tx, enrollment.id);
      const recentQuestionIds = new Set<string>();
      for (const att of attempts.slice(0, 10)) {
        for (const qId of att.question_ids) recentQuestionIds.add(qId);
      }
      for (const aiPaper of recentAiPapers.slice(0, 10)) {
        const srcIds = aiPaper.ai_metadata?.source_question_ids;
        if (Array.isArray(srcIds)) {
          for (const qId of srcIds) {
            if (typeof qId === 'string') recentQuestionIds.add(qId);
          }
        }
      }

      if (strategy === 'generate_only') {
        return {
          enrollmentId: enrollment.id,
          weakTopics: extractKgFocusTopics(snapshot),
          recentQuestionIds,
          candidatePapers: [] as ExamPaperRow[],
          questionsByPaper: new Map<string, ExamQuestionRecord[]>(),
          attachmentsByPaper: new Map<string, ExamAttachmentRow[]>(),
        };
      }

      const retrievalLimit = (input.question_count ?? 10) > 12 ? 120 : 80;
      const candidatePapers = await this.repo.listPublishedBankPapersForRetrieval(
        tx,
        input.exam_track,
        input.focus_skills,
        input.cefr_level,
        retrievalLimit,
      );
      const paperIds = candidatePapers.map((p) => p.id);
      const questionsByPaper = await this.repo.listQuestionsForPapers(tx, paperIds);
      const attachmentsByPaper = await this.repo.listAttachmentsForPapers(tx, paperIds);

      return {
        enrollmentId: enrollment.id,
        weakTopics: extractKgFocusTopics(snapshot),
        recentQuestionIds,
        candidatePapers,
        questionsByPaper,
        attachmentsByPaper,
      };
    });

    // Phase 2: Hydrate R2 practice bank candidates outside DB transaction in bounded batches.
    const hydratedCandidates: BankCandidatePaper[] = [];
    for (let i = 0; i < prep.candidatePapers.length; i += 8) {
      const batch = await Promise.all(
        prep.candidatePapers.slice(i, i + 8).map(async (paper) => {
          const inlineQs = prep.questionsByPaper.get(paper.id) ?? [];
          const fullQs = await this.contentStore.readPaperQuestionsOrFallback(
            inlineQs,
            paper.content_r2_key,
          );
          const atts = (prep.attachmentsByPaper.get(paper.id) ?? []).map((a) => ({
            id: a.id,
            paper_id: a.paper_id,
            question_id: a.question_id,
            file_name: a.file_name,
            mime_type: a.mime_type,
            size_bytes: a.size_bytes,
            sha256: a.sha256,
            r2_key: a.r2_key,
          }));
          return {
            id: paper.id,
            title: paper.title,
            summary: paper.summary,
            exam_track: paper.exam_track,
            cefr_level: paper.cefr_level,
            focus_skills: paper.focus_skills,
            content_r2_key: paper.content_r2_key,
            topics: extractPaperTopics(paper),
            source_attribution: extractSourceAttribution(paper),
            questions: fullQs,
            attachments: atts,
          };
        }),
      );
      hydratedCandidates.push(...batch);
    }

    const retrieval =
      strategy === 'generate_only'
        ? null
        : retrieveBankQuestionsForLearner({
            exam_track: input.exam_track,
            cefr_level: input.cefr_level,
            focus_skills: input.focus_skills,
            duration_minutes: input.duration_minutes,
            question_count: input.question_count,
            topic_hint: input.topic_hint,
            weak_topics: prep.weakTopics,
            candidates: hydratedCandidates,
            recently_answered_question_ids: prep.recentQuestionIds,
          });

    const retrievedItems = retrieval?.retrieved ?? [];
    if (strategy === 'retrieval_only' && retrievedItems.length === 0) {
      throw new AppError(
        422,
        'NO_R2_EXAM_MATCH',
        'Kho đề R2 hiện chưa có câu hỏi khớp bộ lọc này. Hãy chọn chế độ Kết hợp R2 + AI hoặc AI tạo mới.',
      );
    }
    const needsGeneration =
      strategy === 'generate_only' ||
      (strategy === 'retrieval_first' && (retrieval?.missingTotal ?? 1) > 0);

    // Phase 3: Generation Second — only invoke AI Generator when verified R2 bank has gaps.
    let generatedQuestions: AiExamDraftQuestion[] = [];
    let generatedTitle: string | undefined;
    let generatedSummary: string | undefined;
    let providerLabel = 'r2_practice_bank';
    let modelLabel = 'retrieval-first-v1';

    if (needsGeneration) {
      const isHybridGap = retrievedItems.length > 0 && retrieval && retrieval.missingTotal > 0;
      const existingPrompts = retrievedItems.map((r) => r.question.prompt);
      const fallbackDraft = isHybridGap
        ? buildFixtureGapQuestions({
            exam_track: input.exam_track,
            cefr_level: input.cefr_level,
            missing_by_skill: retrieval.missingBySkill,
            topic_hint: input.topic_hint,
            weak_topics: prep.weakTopics,
            existing_prompts: existingPrompts,
          })
        : buildFixtureAiExamDraft({
            exam_track: input.exam_track,
            cefr_level: input.cefr_level,
            focus_skills: input.focus_skills,
            duration_minutes: input.duration_minutes,
            topic_hint: input.topic_hint,
            weak_topics: prep.weakTopics,
          });

      providerLabel = 'deterministic_fixture';
      modelLabel = 'fluentduo-fixture-v1';
      let aiDraft = fallbackDraft;

      if (this.ai || this.aiSettings) {
        if (!aiCfg || !aiCfg.ai_enabled || aiCfg.execution_mode === 'disabled') {
          throw new AppError(503, 'AI_DISABLED');
        }
        if (strategy !== 'generate_only') {
          await this.db.transaction(async (tx) => {
            await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
            await this.assertAiConsentAndDailyQuota(tx, actor, prep.enrollmentId, aiCfg, now);
          });
        }
      }

      if (this.ai) {
        const prompt = isHybridGap
          ? buildAiExamGapPrompt({
              exam_track: input.exam_track,
              cefr_level: input.cefr_level,
              missing_by_skill: retrieval.missingBySkill,
              duration_minutes: input.duration_minutes,
              objective: input.objective,
              topic_hint: input.topic_hint,
              weak_topics: prep.weakTopics,
              existing_prompts: existingPrompts,
            })
          : buildAiExamPrompt({
              exam_track: input.exam_track,
              cefr_level: input.cefr_level,
              focus_skills: input.focus_skills,
              duration_minutes: input.duration_minutes,
              question_count: input.question_count,
              objective: input.objective,
              topic_hint: input.topic_hint,
              weak_topics: prep.weakTopics,
            });
        try {
          const result = await this.ai.generateStructuredJson({
            modelTier: 'deep',
            routingHint: 'exam_generation',
            system: prompt.system,
            user: prompt.user,
            schemaName: isHybridGap ? 'fluentduo_ai_exam_gap' : 'fluentduo_ai_exam',
            jsonSchema: prompt.jsonSchema,
            temperature: 0.35,
            fixtureOutput: () => fallbackDraft,
            validate: (raw) => {
              const checked = validateAiExamDraft(raw);
              if (!checked.ok) {
                return { ok: false, errorCode: 'AI_INVALID_OUTPUT', reason: checked.reason };
              }
              return { ok: true, data: checked.data };
            },
          });
          aiDraft = result.data;
          providerLabel = result.provider;
          modelLabel = result.model;
        } catch (error) {
          mapAiError(error);
        }
      }

      // Filter out any LLM-hallucinated audio-less listening questions before assembly.
      generatedQuestions = aiDraft.questions.filter((q) => q.skill !== 'listening');
      if (generatedQuestions.length === 0) {
        generatedQuestions = fallbackDraft.questions.filter((q) => q.skill !== 'listening');
        providerLabel = 'deterministic_fixture';
        modelLabel = 'fluentduo-fixture-v1';
      }
      if (!isHybridGap) {
        generatedTitle = aiDraft.title;
        generatedSummary = aiDraft.summary;
      }
    }

    // Phase 4: Assemble Personalized Learning Package and run 4-axis Content Validation.
    let assembled = assembleLearningPackage({
      strategy,
      exam_track: input.exam_track,
      cefr_level: input.cefr_level,
      duration_minutes: input.duration_minutes,
      topic_hint: input.topic_hint,
      weak_topics: prep.weakTopics,
      retrieved: retrievedItems,
      generatedQuestions,
      generatedTitle,
      generatedSummary,
      nowIso: now.toISOString(),
    });

    // If any AI-generated item caused a validation issue, fall back to deterministic validated gap items.
    if (!assembled.validation.passed && generatedQuestions.length > 0) {
      const safeFallback =
        retrievedItems.length > 0 && retrieval
          ? buildFixtureGapQuestions({
              exam_track: input.exam_track,
              cefr_level: input.cefr_level,
              missing_by_skill: retrieval.missingBySkill,
              topic_hint: input.topic_hint,
              weak_topics: prep.weakTopics,
              existing_prompts: retrievedItems.map((r) => r.question.prompt),
            })
          : buildFixtureAiExamDraft({
              exam_track: input.exam_track,
              cefr_level: input.cefr_level,
              focus_skills: input.focus_skills,
              duration_minutes: input.duration_minutes,
              topic_hint: input.topic_hint,
              weak_topics: prep.weakTopics,
            });
      providerLabel = 'deterministic_fixture';
      modelLabel = 'fluentduo-fixture-v1';
      assembled = assembleLearningPackage({
        strategy,
        exam_track: input.exam_track,
        cefr_level: input.cefr_level,
        duration_minutes: input.duration_minutes,
        topic_hint: input.topic_hint,
        weak_topics: prep.weakTopics,
        retrieved: retrievedItems,
        generatedQuestions: safeFallback.questions.filter((q) => q.skill !== 'listening'),
        nowIso: now.toISOString(),
      });
    }

    if (!assembled.validation.passed || assembled.questions.length === 0) {
      throw new AppError(
        422,
        'CONTENT_VALIDATION_FAILED',
        assembled.validation.issues[0]?.message ?? 'Generated exam failed content validation',
      );
    }

    // Phase 5: Persist Personalized Learning Package to R2 + PostgreSQL + link verified bank attachments.
    const paperId = randomUUID();
    const totalPoints = assembled.questions.reduce((acc, q) => acc + q.points, 0);
    const stored = await this.contentStore.writePaperQuestions(paperId, assembled.questions, {
      paper: { learning_package: assembled.learningPackage },
      validation: assembled.validation,
    });
    try {
      return await this.db.transaction(async (tx) => {
        const enrollment = await enrollmentFor(tx, actor, prep.enrollmentId, 'read', true);
        if (enrollment.status === 'closed') throw new AppError(409, 'ENROLLMENT_CLOSED');
        if (needsGeneration && aiCfg) {
          await this.assertAiConsentAndDailyQuota(tx, actor, enrollment.id, aiCfg, now, {
            lockQuota: true,
          });
        }
        const focusSkills = Array.from(new Set<Skill>(assembled.questions.map((q) => q.skill)));
        const paper = await this.repo.insertPaperWithQuestions(tx, {
          id: paperId,
          source_type: 'ai',
          status: 'published',
          visibility: 'private',
          title: assembled.title,
          summary: assembled.summary,
          exam_track: input.exam_track,
          cefr_level: input.cefr_level,
          focus_skills: focusSkills,
          duration_minutes: input.duration_minutes,
          pass_percent: 70,
          is_timed: true,
          author_id: null,
          enrollment_id: enrollment.id,
          ai_metadata: {
            provider: providerLabel,
            model: modelLabel,
            weak_topics: prep.weakTopics,
            source_question_ids: retrievedItems.map((r) => r.originalQuestionId),
            learning_package: assembled.learningPackage,
          },
          content_r2_key: stored.r2Key,
          content_sha256: stored.sha256,
          total_points: totalPoints,
          questions: stored.inlineQuestions,
        });

        const linkedAttachments: ExamAttachmentRow[] = [];
        for (const link of assembled.attachmentsToLink) {
          const insertedAtt = await this.repo.insertAttachment(tx, {
            id: link.attachmentId,
            paper_id: paper.id,
            question_id: link.targetQuestionId,
            uploaded_by: null,
            file_name: link.sourceAttachment.file_name,
            mime_type: link.sourceAttachment.mime_type,
            size_bytes: link.sourceAttachment.size_bytes,
            sha256: link.sourceAttachment.sha256,
            r2_key: link.sourceAttachment.r2_key,
          });
          linkedAttachments.push(insertedAtt);
        }

        await appendAudit(tx, actor, 'exam.ai_generated', 'exam_paper', paper.id, {
          enrollment_id: enrollment.id,
          exam_track: input.exam_track,
          provenance: assembled.provenance,
          retrieved_count: assembled.retrievedCount,
          generated_count: assembled.generatedCount,
          source_paper_count: assembled.sourcePaperIds.length,
          question_count: paper.question_count,
          attachment_count: linkedAttachments.length,
          stored_in_r2: Boolean(stored.r2Key),
          content_validation_passed: assembled.validation.passed,
        });
        const masked = stored.fullQuestions.map((q) => maskQuestionForStudent(q, false));
        return {
          ...toPaperSummaryDto({ ...paper, attachment_count: linkedAttachments.length }),
          questions: masked,
          attachments: linkedAttachments.map((a) => toAttachmentDto(a, false)),
        };
      });
    } catch (error) {
      await this.contentStore.deleteBestEffort(stored.r2Key);
      throw error;
    }
  }

  async listTeacherPapers(actor: Actor) {
    if (!canReadTeacherPapers(actor)) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const papers = await this.repo.listTeacherPapers(tx, actor.id);
      const pending = await this.repo.countTeacherPendingReview(tx, actor.id);
      return {
        papers: papers.map((p) => toPaperSummaryDto(p)),
        pending_review_count: pending,
      };
    });
  }

  async createTeacherPaper(actor: Actor, input: z.infer<typeof createTeacherPaperInput>) {
    if (!isAdminWithPermission(actor, 'academics.manage') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const questions = normalizeQuestionInputs(input.questions);
    const focusSkills = Array.from(new Set<Skill>(questions.map((q) => q.skill)));
    const totalPoints = questions.reduce((acc, q) => acc + q.points, 0);
    const paperId = randomUUID();
    const stored = await this.contentStore.writePaperQuestions(paperId, questions);

    try {
      return await this.db.transaction(async (tx) => {
        const paper = await this.repo.insertPaperWithQuestions(tx, {
          id: paperId,
          source_type: 'teacher',
          status: input.status,
          visibility: input.visibility,
          title: input.title,
          summary: input.summary,
          exam_track: input.exam_track,
          cefr_level: input.cefr_level,
          focus_skills: focusSkills,
          duration_minutes: input.duration_minutes,
          pass_percent: input.pass_percent,
          is_timed: input.is_timed,
          author_id: actor.id,
          enrollment_id: null,
          ai_metadata: null,
          content_r2_key: stored.r2Key,
          content_sha256: stored.sha256,
          total_points: totalPoints,
          questions: stored.inlineQuestions,
        });
        if (paper.status === 'published' && paper.visibility === 'library') {
          await syncExamPaperToLearningContentIndex(tx, paper.id);
        }
        await appendAudit(tx, actor, 'exam.created', 'exam_paper', paper.id, {
          question_count: paper.question_count,
          visibility: paper.visibility,
          stored_in_r2: Boolean(stored.r2Key),
        });
        return {
          ...toPaperSummaryDto(paper),
          questions: stored.fullQuestions.map((q) => maskQuestionForStudent(q, true)),
          attachments: [],
        };
      });
    } catch (error) {
      await this.contentStore.deleteBestEffort(stored.r2Key);
      throw error;
    }
  }

  async updateTeacherPaper(
    actor: Actor,
    paperId: string,
    input: z.infer<typeof updateTeacherPaperInput>,
  ) {
    if (!isAdminWithPermission(actor, 'academics.manage') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }

    const existingSnapshot = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const existing = required(await this.repo.findPaper(tx, paperId));
      if (existing.source_type !== 'teacher') throw new AppError(409, 'INVALID_STATE');
      if (!isAdminWithPermission(actor, 'academics.manage') && existing.author_id !== actor.id) {
        throw new AppError(403, 'FORBIDDEN');
      }
      checkVersion(existing.version, input.version);
      const currentQuestions = input.questions
        ? await this.repo.listPaperQuestions(tx, paperId)
        : [];
      return { existing, existingQuestionIds: new Set(currentQuestions.map((q) => q.id)) };
    });

    const normalizedQuestions = input.questions
      ? normalizeQuestionInputs(input.questions, existingSnapshot.existingQuestionIds)
      : undefined;
    const focusSkills = normalizedQuestions
      ? Array.from(new Set<Skill>(normalizedQuestions.map((q) => q.skill)))
      : undefined;
    const totalPoints = normalizedQuestions
      ? normalizedQuestions.reduce((acc, q) => acc + q.points, 0)
      : undefined;

    const stored = normalizedQuestions
      ? await this.contentStore.writePaperQuestions(paperId, normalizedQuestions)
      : null;

    let result: {
      updated: ExamPaperRow;
      inlineQuestions: ExamQuestionRecord[];
      attachmentRows: ExamAttachmentRow[];
    };
    try {
      result = await this.db.transaction(async (tx) => {
        const existing = required(await this.repo.findPaper(tx, paperId, true));
        if (existing.source_type !== 'teacher') throw new AppError(409, 'INVALID_STATE');
        if (!isAdminWithPermission(actor, 'academics.manage') && existing.author_id !== actor.id) {
          throw new AppError(403, 'FORBIDDEN');
        }
        checkVersion(existing.version, input.version);
        const updated = required(
          await this.repo.updatePaper(tx, paperId, {
            title: input.title,
            summary: input.summary,
            exam_track: input.exam_track,
            cefr_level: input.cefr_level,
            focus_skills: focusSkills,
            duration_minutes: input.duration_minutes,
            pass_percent: input.pass_percent,
            is_timed: input.is_timed,
            visibility: input.visibility,
            status: input.status,
            total_points: totalPoints,
            ...(stored
              ? {
                  content_r2_key: stored.r2Key,
                  content_sha256: stored.sha256,
                  questions: stored.inlineQuestions,
                }
              : {}),
          }),
        );
        if (existing.visibility === 'library' || updated.visibility === 'library') {
          await syncExamPaperToLearningContentIndex(tx, paperId);
        }
        await appendAudit(tx, actor, 'exam.updated', 'exam_paper', paperId, {
          version: updated.version,
        });
        const inlineQuestions = await this.repo.listPaperQuestions(tx, paperId);
        const attachmentRows = await this.repo.listAttachmentsForPaper(tx, paperId);
        return { updated, inlineQuestions, attachmentRows };
      });
    } catch (error) {
      if (stored?.r2Key) await this.contentStore.deleteBestEffort(stored.r2Key);
      throw error;
    }

    if (
      stored &&
      existingSnapshot.existing.content_r2_key &&
      existingSnapshot.existing.content_r2_key !== stored.r2Key
    ) {
      await this.contentStore.deleteBestEffort(existingSnapshot.existing.content_r2_key);
    }

    const fullQuestions = stored
      ? stored.fullQuestions
      : await this.contentStore.readPaperQuestionsOrFallback(
          result.inlineQuestions,
          result.updated.content_r2_key,
        );
    const canDelete = canManagePaperAttachments(actor, result.updated);
    return {
      ...toPaperSummaryDto(result.updated),
      questions: fullQuestions.map((q) => maskQuestionForStudent(q, true)),
      attachments: result.attachmentRows.map((a) => toAttachmentDto(a, canDelete)),
    };
  }

  async assignPaper(actor: Actor, paperId: string, input: z.infer<typeof assignExamPaperInput>) {
    if (!isAdminWithPermission(actor, 'academics.manage') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const now = this.clock.now();
    return this.db.transaction(async (tx) => {
      const paper = required(await this.repo.findPaper(tx, paperId, true));
      if (paper.status !== 'published') throw new AppError(409, 'INVALID_STATE');
      if (paper.visibility === 'private' || paper.source_type === 'ai') {
        throw new AppError(403, 'FORBIDDEN');
      }
      if (
        paper.source_type === 'teacher' &&
        !isAdminWithPermission(actor, 'academics.manage') &&
        paper.author_id !== actor.id
      ) {
        throw new AppError(403, 'FORBIDDEN');
      }
      const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'mentor', true);
      if (enrollment.status === 'closed') throw new AppError(409, 'ENROLLMENT_CLOSED');
      const assignment = await this.repo.upsertAssignment(tx, {
        paper_id: paper.id,
        enrollment_id: enrollment.id,
        assigned_by: actor.id,
        due_at: input.due_at ? new Date(input.due_at) : null,
        max_attempts: input.max_attempts,
        note: input.note,
      });
      await deliverNotification(tx, {
        userId: enrollment.student_id,
        dedupeKey: `exam:${paper.id}:assigned:${enrollment.id}:${assignment.created_at.toISOString()}`,
        title: `Đề kiểm tra mới: ${paper.title}`,
        body: `Giảng viên đã giao đề kiểm tra (${paper.question_count} câu · ${paper.duration_minutes} phút). Hãy vào mục Thi & Luyện đề để làm bài.`,
        actionUrl: '/student/de-thi',
        entityType: 'exam_attempt',
        entityId: paper.id,
        now,
      });
      await appendAudit(tx, actor, 'exam.assigned', 'exam_assignment', assignment.id, {
        paper_id: paper.id,
        enrollment_id: enrollment.id,
      });
      return {
        id: assignment.id,
        paper_id: assignment.paper_id,
        enrollment_id: assignment.enrollment_id,
        assigned_by: assignment.assigned_by,
        due_at: assignment.due_at ? assignment.due_at.toISOString() : null,
        max_attempts: assignment.max_attempts,
        note: assignment.note,
        created_at: assignment.created_at.toISOString(),
      };
    });
  }

  async generateTeacherAiExam(actor: Actor, input: z.infer<typeof generateTeacherAiExamInput>) {
    if (!isAdminWithPermission(actor, 'academics.manage') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const now = this.clock.now();
    const strategy = input.generation_mode ?? 'retrieval_first';
    const aiCfg = await this.resolveLiveAiConfig();
    if (
      strategy === 'generate_only' &&
      (this.ai || this.aiSettings) &&
      (!aiCfg || !aiCfg.ai_enabled || aiCfg.execution_mode === 'disabled')
    ) {
      throw new AppError(503, 'AI_DISABLED');
    }

    const prep = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      let weakTopics: string[] = [];
      let targetEnrollmentId: string | null = null;
      if (input.target_enrollment_id) {
        const enrollment = await enrollmentFor(tx, actor, input.target_enrollment_id, 'mentor');
        if (enrollment.status === 'closed') throw new AppError(409, 'ENROLLMENT_CLOSED');
        targetEnrollmentId = enrollment.id;
        const snapshot = this.kg ? await this.kg.loadAiSnapshot(tx, enrollment.id, now) : null;
        weakTopics = extractKgFocusTopics(snapshot);
      }

      if (aiCfg && strategy === 'generate_only') {
        await this.assertAiConsentAndDailyQuota(tx, actor, targetEnrollmentId, aiCfg, now);
      }

      if (strategy === 'generate_only') {
        return {
          targetEnrollmentId,
          weakTopics,
          candidatePapers: [] as ExamPaperRow[],
          questionsByPaper: new Map<string, ExamQuestionRecord[]>(),
          attachmentsByPaper: new Map<string, ExamAttachmentRow[]>(),
        };
      }

      const retrievalLimit = (input.question_count ?? 10) > 12 ? 120 : 80;
      const candidatePapers = await this.repo.listPublishedBankPapersForRetrieval(
        tx,
        input.exam_track,
        input.focus_skills,
        input.cefr_level,
        retrievalLimit,
      );
      const paperIds = candidatePapers.map((p) => p.id);
      const questionsByPaper = await this.repo.listQuestionsForPapers(tx, paperIds);
      const attachmentsByPaper = await this.repo.listAttachmentsForPapers(tx, paperIds);

      return {
        targetEnrollmentId,
        weakTopics,
        candidatePapers,
        questionsByPaper,
        attachmentsByPaper,
      };
    });

    const hydratedCandidates: BankCandidatePaper[] = [];
    for (let i = 0; i < prep.candidatePapers.length; i += 8) {
      const batch = await Promise.all(
        prep.candidatePapers.slice(i, i + 8).map(async (paper) => {
          const inlineQs = prep.questionsByPaper.get(paper.id) ?? [];
          const fullQs = await this.contentStore.readPaperQuestionsOrFallback(
            inlineQs,
            paper.content_r2_key,
          );
          const atts = (prep.attachmentsByPaper.get(paper.id) ?? []).map((a) => ({
            id: a.id,
            paper_id: a.paper_id,
            question_id: a.question_id,
            file_name: a.file_name,
            mime_type: a.mime_type,
            size_bytes: a.size_bytes,
            sha256: a.sha256,
            r2_key: a.r2_key,
          }));
          return {
            id: paper.id,
            title: paper.title,
            summary: paper.summary,
            exam_track: paper.exam_track,
            cefr_level: paper.cefr_level,
            focus_skills: paper.focus_skills,
            content_r2_key: paper.content_r2_key,
            topics: extractPaperTopics(paper),
            source_attribution: extractSourceAttribution(paper),
            questions: fullQs,
            attachments: atts,
          };
        }),
      );
      hydratedCandidates.push(...batch);
    }

    const retrieval =
      strategy === 'generate_only'
        ? null
        : retrieveBankQuestionsForLearner({
            exam_track: input.exam_track,
            cefr_level: input.cefr_level,
            focus_skills: input.focus_skills,
            duration_minutes: input.duration_minutes,
            question_count: input.question_count,
            topic_hint: input.topic_hint,
            weak_topics: prep.weakTopics,
            candidates: hydratedCandidates,
            recently_answered_question_ids: new Set(),
          });

    const retrievedItems = retrieval?.retrieved ?? [];
    if (strategy === 'retrieval_only' && retrievedItems.length === 0) {
      throw new AppError(
        422,
        'NO_R2_EXAM_MATCH',
        'Kho đề R2 hiện chưa có câu hỏi khớp bộ lọc này. Hãy chọn chế độ Kết hợp R2 + AI hoặc AI tạo mới.',
      );
    }
    const needsGeneration =
      strategy === 'generate_only' ||
      (strategy === 'retrieval_first' && (retrieval?.missingTotal ?? 1) > 0);

    let generatedQuestions: AiExamDraftQuestion[] = [];
    let generatedTitle: string | undefined;
    let generatedSummary: string | undefined;
    let providerLabel = 'r2_practice_bank';
    let modelLabel = 'retrieval-first-v1';

    if (needsGeneration) {
      const isHybridGap = retrievedItems.length > 0 && retrieval && retrieval.missingTotal > 0;
      const existingPrompts = retrievedItems.map((r) => r.question.prompt);
      const fallbackDraft = isHybridGap
        ? buildFixtureGapQuestions({
            exam_track: input.exam_track,
            cefr_level: input.cefr_level,
            missing_by_skill: retrieval.missingBySkill,
            topic_hint: input.topic_hint,
            weak_topics: prep.weakTopics,
            existing_prompts: existingPrompts,
          })
        : buildFixtureAiExamDraft({
            exam_track: input.exam_track,
            cefr_level: input.cefr_level,
            focus_skills: input.focus_skills,
            duration_minutes: input.duration_minutes,
            topic_hint: input.topic_hint,
            weak_topics: prep.weakTopics,
          });

      providerLabel = 'deterministic_fixture';
      modelLabel = 'fluentduo-fixture-v1';
      let aiDraft = fallbackDraft;

      if (this.ai || this.aiSettings) {
        if (!aiCfg || !aiCfg.ai_enabled || aiCfg.execution_mode === 'disabled') {
          throw new AppError(503, 'AI_DISABLED');
        }
        if (strategy !== 'generate_only') {
          await this.db.transaction(async (tx) => {
            await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
            await this.assertAiConsentAndDailyQuota(tx, actor, prep.targetEnrollmentId, aiCfg, now);
          });
        }
      }
      await this.teacherAiExamThrottle.hit(`teacher-ai-exam:user:${actor.id}`, now.getTime());

      if (this.ai) {
        const prompt = isHybridGap
          ? buildAiExamGapPrompt({
              exam_track: input.exam_track,
              cefr_level: input.cefr_level,
              missing_by_skill: retrieval.missingBySkill,
              duration_minutes: input.duration_minutes,
              objective: input.objective,
              topic_hint: input.topic_hint,
              weak_topics: prep.weakTopics,
              existing_prompts: existingPrompts,
            })
          : buildAiExamPrompt({
              exam_track: input.exam_track,
              cefr_level: input.cefr_level,
              focus_skills: input.focus_skills,
              duration_minutes: input.duration_minutes,
              question_count: input.question_count,
              objective: input.objective,
              topic_hint: input.topic_hint,
              weak_topics: prep.weakTopics,
            });
        try {
          const result = await this.ai.generateStructuredJson({
            modelTier: 'deep',
            routingHint: 'exam_generation',
            system: prompt.system,
            user: prompt.user,
            schemaName: isHybridGap ? 'fluentduo_teacher_exam_gap' : 'fluentduo_teacher_exam',
            jsonSchema: prompt.jsonSchema,
            temperature: 0.35,
            fixtureOutput: () => fallbackDraft,
            validate: (raw) => {
              const checked = validateAiExamDraft(raw);
              if (!checked.ok) {
                return { ok: false, errorCode: 'AI_INVALID_OUTPUT', reason: checked.reason };
              }
              return { ok: true, data: checked.data };
            },
          });
          aiDraft = result.data;
          providerLabel = result.provider;
          modelLabel = result.model;
        } catch (error) {
          mapAiError(error);
        }
      }

      generatedQuestions = aiDraft.questions.filter((q) => q.skill !== 'listening');
      if (generatedQuestions.length === 0) {
        generatedQuestions = fallbackDraft.questions.filter((q) => q.skill !== 'listening');
        providerLabel = 'deterministic_fixture';
        modelLabel = 'fluentduo-fixture-v1';
      }
      if (!isHybridGap) {
        generatedTitle = aiDraft.title;
        generatedSummary = aiDraft.summary;
      }
    }

    let assembled = assembleLearningPackage({
      strategy,
      exam_track: input.exam_track,
      cefr_level: input.cefr_level,
      duration_minutes: input.duration_minutes,
      topic_hint: input.topic_hint,
      weak_topics: prep.weakTopics,
      retrieved: retrievedItems,
      generatedQuestions,
      generatedTitle,
      generatedSummary,
      nowIso: now.toISOString(),
    });

    if (!assembled.validation.passed && generatedQuestions.length > 0) {
      const safeFallback =
        retrievedItems.length > 0 && retrieval
          ? buildFixtureGapQuestions({
              exam_track: input.exam_track,
              cefr_level: input.cefr_level,
              missing_by_skill: retrieval.missingBySkill,
              topic_hint: input.topic_hint,
              weak_topics: prep.weakTopics,
              existing_prompts: retrievedItems.map((r) => r.question.prompt),
            })
          : buildFixtureAiExamDraft({
              exam_track: input.exam_track,
              cefr_level: input.cefr_level,
              focus_skills: input.focus_skills,
              duration_minutes: input.duration_minutes,
              topic_hint: input.topic_hint,
              weak_topics: prep.weakTopics,
            });
      providerLabel = 'deterministic_fixture';
      modelLabel = 'fluentduo-fixture-v1';
      assembled = assembleLearningPackage({
        strategy,
        exam_track: input.exam_track,
        cefr_level: input.cefr_level,
        duration_minutes: input.duration_minutes,
        topic_hint: input.topic_hint,
        weak_topics: prep.weakTopics,
        retrieved: retrievedItems,
        generatedQuestions: safeFallback.questions.filter((q) => q.skill !== 'listening'),
        nowIso: now.toISOString(),
      });
    }

    if (!assembled.validation.passed || assembled.questions.length === 0) {
      throw new AppError(
        422,
        'CONTENT_VALIDATION_FAILED',
        assembled.validation.issues[0]?.message ?? 'Generated teacher exam draft failed validation',
      );
    }

    const paperId = randomUUID();
    const totalPoints = assembled.questions.reduce((acc, q) => acc + q.points, 0);
    const stored = await this.contentStore.writePaperQuestions(paperId, assembled.questions, {
      paper: { learning_package: assembled.learningPackage },
      validation: assembled.validation,
    });

    try {
      return await this.db.transaction(async (tx) => {
        if (needsGeneration && aiCfg) {
          await this.assertAiConsentAndDailyQuota(tx, actor, prep.targetEnrollmentId, aiCfg, now, {
            lockQuota: true,
          });
        }
        const focusSkills = Array.from(new Set<Skill>(assembled.questions.map((q) => q.skill)));
        const paper = await this.repo.insertPaperWithQuestions(tx, {
          id: paperId,
          source_type: 'teacher',
          status: 'draft',
          visibility: 'assigned',
          title: assembled.title,
          summary: assembled.summary,
          exam_track: input.exam_track,
          cefr_level: input.cefr_level,
          focus_skills: focusSkills,
          duration_minutes: input.duration_minutes,
          pass_percent: 70,
          is_timed: true,
          author_id: actor.id,
          enrollment_id: null,
          ai_metadata: {
            provider: providerLabel,
            model: modelLabel,
            target_enrollment_id: prep.targetEnrollmentId,
            weak_topics: prep.weakTopics,
            source_question_ids: retrievedItems.map((r) => r.originalQuestionId),
            learning_package: assembled.learningPackage,
          },
          content_r2_key: stored.r2Key,
          content_sha256: stored.sha256,
          total_points: totalPoints,
          questions: stored.inlineQuestions,
        });

        const linkedAttachments: ExamAttachmentRow[] = [];
        for (const link of assembled.attachmentsToLink) {
          const insertedAtt = await this.repo.insertAttachment(tx, {
            id: link.attachmentId,
            paper_id: paper.id,
            question_id: link.targetQuestionId,
            uploaded_by: actor.id,
            file_name: link.sourceAttachment.file_name,
            mime_type: link.sourceAttachment.mime_type,
            size_bytes: link.sourceAttachment.size_bytes,
            sha256: link.sourceAttachment.sha256,
            r2_key: link.sourceAttachment.r2_key,
          });
          linkedAttachments.push(insertedAtt);
        }

        await appendAudit(tx, actor, 'exam.teacher_ai_generated', 'exam_paper', paper.id, {
          target_enrollment_id: prep.targetEnrollmentId,
          exam_track: input.exam_track,
          provenance: assembled.provenance,
          retrieved_count: assembled.retrievedCount,
          generated_count: assembled.generatedCount,
          question_count: paper.question_count,
        });

        return {
          ...toPaperSummaryDto({ ...paper, attachment_count: linkedAttachments.length }),
          questions: stored.fullQuestions.map((q) => maskQuestionForStudent(q, true)),
          attachments: linkedAttachments.map((a) => toAttachmentDto(a, true)),
        };
      });
    } catch (error) {
      await this.contentStore.deleteBestEffort(stored.r2Key);
      throw error;
    }
  }

  async publishAndAssignPaper(
    actor: Actor,
    paperId: string,
    input: z.infer<typeof publishAndAssignPaperInput>,
  ) {
    if (!isAdminWithPermission(actor, 'academics.manage') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const now = this.clock.now();
    const uniqueEnrollmentIds = Array.from(new Set(input.enrollment_ids));

    return this.db.transaction(async (tx) => {
      const paper = required(await this.repo.findPaper(tx, paperId, true));
      if (paper.source_type === 'ai' || paper.visibility === 'private') {
        throw new AppError(403, 'FORBIDDEN');
      }
      if (
        !isAdminWithPermission(actor, 'academics.manage') &&
        (paper.source_type !== 'teacher' || paper.author_id !== actor.id)
      ) {
        throw new AppError(403, 'FORBIDDEN');
      }
      if (paper.status === 'archived') {
        throw new AppError(409, 'INVALID_STATE');
      }
      if (paper.question_count <= 0) {
        throw new AppError(409, 'EMPTY_EXAM_PAPER');
      }

      const published = required(
        await this.repo.updatePaper(tx, paper.id, {
          status: 'published',
          visibility: input.visibility,
        }),
      );
      if (published.visibility === 'library') {
        await syncExamPaperToLearningContentIndex(tx, published.id);
      }

      const assignments: Array<{
        id: string;
        paper_id: string;
        enrollment_id: string;
        assigned_by: string;
        due_at: string | null;
        max_attempts: number;
        note: string;
        created_at: string;
      }> = [];

      for (const enrollmentId of uniqueEnrollmentIds) {
        const enrollment = await enrollmentFor(tx, actor, enrollmentId, 'mentor', true);
        if (enrollment.status === 'closed') throw new AppError(409, 'ENROLLMENT_CLOSED');
        const row = await this.repo.upsertAssignment(tx, {
          paper_id: published.id,
          enrollment_id: enrollment.id,
          assigned_by: actor.id,
          due_at: input.due_at ? new Date(input.due_at) : null,
          max_attempts: input.max_attempts,
          note: input.note,
        });
        await deliverNotification(tx, {
          userId: enrollment.student_id,
          dedupeKey: `exam:${published.id}:assigned:${enrollment.id}:${row.created_at.toISOString()}`,
          title: `Đề kiểm tra mới: ${published.title}`,
          body: `Giảng viên đã giao đề kiểm tra (${published.question_count} câu · ${published.duration_minutes} phút). Hãy vào mục Thi & Luyện đề để làm bài.`,
          actionUrl: '/student/de-thi',
          entityType: 'exam_attempt',
          entityId: published.id,
          now,
        });
        assignments.push({
          id: row.id,
          paper_id: row.paper_id,
          enrollment_id: row.enrollment_id,
          assigned_by: row.assigned_by,
          due_at: row.due_at ? row.due_at.toISOString() : null,
          max_attempts: row.max_attempts,
          note: row.note,
          created_at: row.created_at.toISOString(),
        });
      }

      await appendAudit(tx, actor, 'exam.published_and_assigned', 'exam_paper', published.id, {
        visibility: published.visibility,
        enrollment_count: assignments.length,
      });

      return {
        paper: toPaperSummaryDto(published),
        assignments,
      };
    });
  }

  async listTeacherPendingAttempts(actor: Actor, query: z.infer<typeof teacherAttemptsQuery>) {
    if (!canReadTeacherPapers(actor)) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const needsReview =
      query.needs_review === 'true' ? true : query.needs_review === 'false' ? false : undefined;
    const rawAttempts = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      return this.repo.listTeacherAttempts(tx, actor.id, needsReview);
    });
    const hydrated = await this.contentStore.hydrateAttempts(rawAttempts);
    return {
      attempts: hydrated.map((a) => toAttemptDto(a)),
    };
  }

  async getPaper(actor: Actor, paperId: string) {
    const raw = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const paper = required(await this.repo.findPaper(tx, paperId));
      const { isStaffAuthor } = await this.authorizePaperRead(tx, actor, paper);
      const inlineQuestions = await this.repo.listPaperQuestions(tx, paper.id);
      const attachments = await this.repo.listAttachmentsForPaper(tx, paper.id);
      return { paper, isStaffAuthor, inlineQuestions, attachments };
    });

    const questions = await this.contentStore.readPaperQuestionsOrFallback(
      raw.inlineQuestions,
      raw.paper.content_r2_key,
    );
    const canDelete = canManagePaperAttachments(actor, raw.paper);
    return {
      ...toPaperSummaryDto(raw.paper),
      questions: questions.map((q) => maskQuestionForStudent(q, raw.isStaffAuthor)),
      attachments: raw.attachments.map((a) => toAttachmentDto(a, canDelete)),
    };
  }

  async startAttempt(actor: Actor, paperId: string, input: z.infer<typeof startExamAttemptInput>) {
    if (!isAdminWithPermission(actor, 'academics.manage') && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const now = this.clock.now();
    const prep = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'read');
      if (enrollment.status === 'closed') throw new AppError(409, 'ENROLLMENT_CLOSED');
      const paper = required(await this.repo.findPaper(tx, paperId));
      if (paper.status !== 'published') throw new AppError(409, 'INVALID_STATE');
      if (paper.visibility === 'private' && paper.enrollment_id !== enrollment.id) {
        throw new AppError(403, 'FORBIDDEN');
      }
      const assignment = await this.repo.findAssignment(tx, paper.id, enrollment.id);
      if (paper.visibility === 'assigned' && !assignment) {
        throw new AppError(403, 'FORBIDDEN');
      }
      const inlineQuestions = await this.repo.listPaperQuestions(tx, paper.id);
      const allAttempts = await this.repo.listAttemptsForEnrollment(tx, enrollment.id);
      const attachments = await this.repo.listAttachmentsForPaper(tx, paper.id);
      return { enrollment, paper, assignment, inlineQuestions, allAttempts, attachments };
    });

    const allQuestions = await this.contentStore.readPaperQuestionsOrFallback(
      prep.inlineQuestions,
      prep.paper.content_r2_key,
    );
    if (allQuestions.length === 0) throw new AppError(409, 'EMPTY_EXAM_PAPER');

    let selectedQuestions = allQuestions;
    if (input.attempt_mode === 'retry_wrong') {
      const latestFinishedRaw = prep.allAttempts.find(
        (a) => a.paper_id === prep.paper.id && (a.status === 'graded' || a.status === 'submitted'),
      );
      const latestFinished = latestFinishedRaw
        ? await this.contentStore.hydrateAttempt(latestFinishedRaw)
        : null;
      const wrongSet = new Set<string>();
      if (latestFinished) {
        for (const [qId, detail] of Object.entries(latestFinished.grading_details ?? {})) {
          if (detail && detail.is_correct === false && detail.needs_manual === false) {
            wrongSet.add(qId);
          }
        }
      }
      selectedQuestions = allQuestions.filter((q) => wrongSet.has(q.id));
      if (selectedQuestions.length === 0) {
        throw new AppError(409, 'NO_WRONG_QUESTIONS');
      }
    }

    const maxScore = selectedQuestions.reduce((acc, q) => acc + q.points, 0);
    const expiresAt =
      input.attempt_mode === 'exam' && prep.paper.is_timed
        ? new Date(now.getTime() + prep.paper.duration_minutes * 60_000)
        : null;

    const inserted = await this.db.transaction(async (tx) => {
      const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'read', true);
      if (enrollment.status === 'closed') throw new AppError(409, 'ENROLLMENT_CLOSED');
      const paper = required(await this.repo.findPaper(tx, paperId, true));
      if (paper.status !== 'published') throw new AppError(409, 'INVALID_STATE');
      if (paper.visibility === 'private' && paper.enrollment_id !== enrollment.id) {
        throw new AppError(403, 'FORBIDDEN');
      }
      const assignment = await this.repo.findAssignment(tx, paper.id, enrollment.id);
      if (paper.visibility === 'assigned' && !assignment) {
        throw new AppError(403, 'FORBIDDEN');
      }
      if (input.attempt_mode === 'exam' && paper.visibility === 'assigned' && assignment) {
        const allAttempts = await this.repo.listAttemptsForEnrollment(tx, enrollment.id);
        const usedAttempts = allAttempts.filter(
          (a) => a.paper_id === paper.id && a.attempt_mode === 'exam',
        ).length;
        if (usedAttempts >= assignment.max_attempts) {
          throw new AppError(409, 'MAX_ATTEMPTS_REACHED');
        }
      }
      const attempt = await this.repo.insertAttempt(tx, {
        paper_id: paper.id,
        enrollment_id: enrollment.id,
        student_id: enrollment.student_id,
        assignment_id: assignment?.id ?? null,
        attempt_mode: input.attempt_mode,
        question_ids: selectedQuestions.map((q) => q.id),
        max_score: maxScore,
        started_at: now,
        expires_at: expiresAt,
      });
      await appendAudit(tx, actor, 'exam.attempt_started', 'exam_attempt', attempt.id, {
        paper_id: paper.id,
        attempt_mode: attempt.attempt_mode,
      });
      return { attempt, paper, assignment };
    });

    const speakingAudioEnabled =
      this.ai?.speakingMode() === 'live' && Boolean(this.storage?.isEnabled());
    return {
      attempt: toAttemptDto(inserted.attempt, speakingAudioEnabled),
      paper: toPaperSummaryDto(inserted.paper, [], inserted.assignment),
      questions: selectedQuestions.map((q) => maskQuestionForStudent(q, false)),
      attachments: prep.attachments.map((a) => toAttachmentDto(a, false)),
    };
  }

  async getAttemptContextForCoach(
    actor: Actor,
    attemptId: string,
  ): Promise<{
    attemptId: string;
    paperTitle: string;
    percentScore: number;
    summaryText: string;
  }> {
    const raw = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const attempt = required(await this.repo.findAttempt(tx, attemptId));
      const enrollment = await enrollmentFor(tx, actor, attempt.enrollment_id, 'read');
      if (attempt.student_id !== actor.id || enrollment.student_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      const paper = required(await this.repo.findPaper(tx, attempt.paper_id));
      const inlineQuestions = await this.repo.listPaperQuestions(tx, paper.id);
      return { attempt, paper, inlineQuestions };
    });

    const attempt = await this.contentStore.hydrateAttempt(raw.attempt);
    const adaptiveServed =
      attempt.attempt_mode === 'adaptive' && attempt.adaptive_state?.served_questions
        ? attempt.question_ids
            .map((qid) => attempt.adaptive_state?.served_questions?.[qid])
            .filter((q): q is ExamQuestionRecord => Boolean(q))
        : null;
    const questions =
      adaptiveServed && adaptiveServed.length > 0
        ? adaptiveServed
        : await this.contentStore.readPaperQuestionsOrFallback(
            raw.inlineQuestions,
            raw.paper.content_r2_key,
          );
    const idSet = new Set(attempt.question_ids);
    const activeQs =
      adaptiveServed && adaptiveServed.length > 0
        ? adaptiveServed
        : idSet.size > 0
          ? questions.filter((q) => idSet.has(q.id))
          : questions;
    const details = attempt.grading_details ?? {};
    const answers = attempt.answers ?? {};

    const lines: string[] = [
      `Đề thi: ${raw.paper.title} (${raw.paper.exam_track.toUpperCase()} ${raw.paper.cefr_level})`,
      `Trạng thái: ${attempt.status} · Điểm: ${attempt.total_score}/${attempt.max_score} (${attempt.percent_score}%)`,
    ];

    if (attempt.post_submit_summary) {
      const s = attempt.post_submit_summary;
      const skillText = Object.entries(s.skill_percents)
        .map(([k, v]) => `${k}: ${v}%`)
        .join(', ');
      if (skillText) lines.push(`Điểm theo kỹ năng: ${skillText}`);
      if (s.weak_topics.length > 0) lines.push(`Chủ đề yếu: ${s.weak_topics.join(', ')}`);
      if (s.weak_criteria.length > 0) {
        lines.push(
          `Tiêu chí Rubric yếu: ${s.weak_criteria.map((c) => `${c.title} (${c.percent}%)`).join('; ')}`,
        );
      }
    }

    const wrongHighlights: string[] = [];
    for (const q of activeQs) {
      if (wrongHighlights.length >= 4) break;
      const d = details[q.id];
      if (!d) continue;
      if (q.question_type === 'essay' && (d.comment || d.ai_suggestion?.comment)) {
        const errs = (d.highlighted_errors ?? d.ai_suggestion?.highlighted_errors ?? [])
          .slice(0, 2)
          .map((e) => `"${e.quote}" -> "${e.correction}"`)
          .join('; ');
        const commentText = (d.comment ?? d.ai_suggestion?.comment ?? '').slice(0, 140);
        wrongHighlights.push(
          `- Tự luận (${q.skill}, ${d.awarded_points}/${d.max_points}đ): ${commentText}${errs ? ` | Lỗi nổi bật: ${errs}` : ''}`,
        );
      } else if (d.is_correct === false && !d.needs_manual) {
        const stuAns = (answers[q.id] ?? '(bỏ trống)').slice(0, 60);
        wrongHighlights.push(
          `- Câu sai (${q.skill}): "${q.prompt.slice(0, 90)}" | Học viên chọn: ${stuAns} | Đáp án đúng: ${q.correct_answer ?? '?'}`,
        );
      }
    }
    if (wrongHighlights.length > 0) {
      lines.push('Chi tiết câu sai / cần chữa:\n' + wrongHighlights.join('\n'));
    }

    return {
      attemptId: attempt.id,
      paperTitle: raw.paper.title,
      percentScore: Number(attempt.percent_score),
      summaryText: lines.join('\n').slice(0, 1600),
    };
  }

  async getAttempt(actor: Actor, attemptId: string) {
    const raw = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const attempt = required(await this.repo.findAttempt(tx, attemptId));
      const paper = required(await this.repo.findPaper(tx, attempt.paper_id));
      const enrollment = await enrollmentFor(tx, actor, attempt.enrollment_id, 'read');
      const isTeacherOrAdmin =
        isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage') ||
        (actor.roles.includes('teacher') &&
          (enrollment.mentor_id === actor.id || paper.author_id === actor.id));
      if (!isTeacherOrAdmin && attempt.student_id !== actor.id) {
        throw new AppError(403, 'FORBIDDEN');
      }
      const inlineQuestions =
        attempt.attempt_mode === 'adaptive' && attempt.adaptive_state?.served_questions
          ? []
          : await this.repo.listPaperQuestions(tx, paper.id);
      let attachments: ExamAttachmentRow[];
      if (attempt.attempt_mode === 'adaptive' && attempt.adaptive_state) {
        const servedPaperIds = Array.from(
          new Set<string>([
            paper.id,
            ...attempt.adaptive_state.history.map((h) => h.paper_id),
            ...attempt.adaptive_state.candidate_pool
              .filter((p) => attempt.question_ids.includes(p.question_id))
              .map((p) => p.paper_id),
          ]),
        );
        const byPaper = await this.repo.listAttachmentsForPapers(tx, servedPaperIds);
        attachments = Array.from(byPaper.values()).flat();
      } else {
        attachments = await this.repo.listAttachmentsForPaper(tx, paper.id);
      }
      return { attempt, paper, inlineQuestions, attachments };
    });

    const attempt = await this.contentStore.hydrateAttempt(raw.attempt);
    const adaptiveServed =
      attempt.attempt_mode === 'adaptive' && attempt.adaptive_state?.served_questions
        ? attempt.question_ids
            .map((qid, idx) => {
              const q = attempt.adaptive_state?.served_questions?.[qid];
              return q ? { ...q, order_index: idx + 1 } : null;
            })
            .filter((q): q is ExamQuestionRecord => Boolean(q))
        : null;
    const resolvedQuestions =
      attempt.attempt_mode === 'adaptive'
        ? (adaptiveServed ?? [])
        : await (async () => {
            const allQuestions = await this.contentStore.readPaperQuestionsOrFallback(
              raw.inlineQuestions,
              raw.paper.content_r2_key,
            );
            const idSet = new Set(attempt.question_ids);
            return idSet.size > 0 ? allQuestions.filter((q) => idSet.has(q.id)) : allQuestions;
          })();
    const masked = resolvedQuestions.map((q) =>
      maskQuestionForStudent(q, attempt.submitted_at !== null),
    );
    const canDelete = canManagePaperAttachments(actor, raw.paper);
    const speakingAudioEnabled =
      this.ai?.speakingMode() === 'live' && Boolean(this.storage?.isEnabled());

    return {
      attempt: toAttemptDto(attempt, speakingAudioEnabled),
      paper: toPaperSummaryDto(raw.paper),
      questions: masked,
      attachments: raw.attachments.map((a) => toAttachmentDto(a, canDelete)),
    };
  }

  private async hydrateSingleAdaptiveQuestion(
    poolItem: AdaptivePoolItem,
    inlineFallback: readonly ExamQuestionRecord[],
    orderIndex: number,
  ): Promise<ExamQuestionRecord> {
    let found: ExamQuestionRecord | undefined;
    if (poolItem.content_r2_key) {
      const payload = await this.contentStore.readPaperPayload(poolItem.content_r2_key);
      if (payload && Array.isArray(payload.questions)) {
        const hit = payload.questions.find((q) => q.id === poolItem.question_id);
        if (hit) {
          found = {
            id: hit.id,
            order_index: orderIndex,
            skill: hit.skill,
            question_type: hit.question_type,
            passage: hit.passage ?? null,
            prompt: hit.prompt,
            options: Array.isArray(hit.options) ? hit.options : [],
            correct_answer: hit.correct_answer ?? null,
            ...(Array.isArray(hit.accepted_answers) && hit.accepted_answers.length > 0
              ? { accepted_answers: hit.accepted_answers }
              : {}),
            explanation: typeof hit.explanation === 'string' ? hit.explanation : '',
            points: hit.points,
            cefr_level: hit.cefr_level ?? poolItem.cefr_level,
            ...(hit.transcript !== undefined ? { transcript: hit.transcript } : {}),
            audio_attachment_id: hit.audio_attachment_id ?? poolItem.audio_attachment_id,
            provenance: hit.provenance ?? 'bank',
            source_paper_id: hit.source_paper_id ?? poolItem.paper_id,
          };
        }
      }
    }
    if (!found) {
      const inlineHit = inlineFallback.find((q) => q.id === poolItem.question_id);
      if (inlineHit) {
        found = {
          ...inlineHit,
          order_index: orderIndex,
          cefr_level: inlineHit.cefr_level ?? poolItem.cefr_level,
          audio_attachment_id: inlineHit.audio_attachment_id ?? poolItem.audio_attachment_id,
          provenance: inlineHit.provenance ?? 'bank',
          source_paper_id: inlineHit.source_paper_id ?? poolItem.paper_id,
        };
      }
    }
    if (!found) {
      throw new AppError(409, 'ADAPTIVE_ITEM_UNAVAILABLE', 'Không thể tải câu hỏi từ kho đề R2.');
    }
    return found;
  }

  private async finalizeAdaptiveAttemptInternal(
    actor: Actor,
    params: {
      rawAttempt: ExamAttemptRow;
      paper: ExamPaperRow;
      state: AdaptiveState;
      questionIds: string[];
      answers: Record<string, string>;
      gradingDetails: Record<string, QuestionGradingDetail>;
      attachments: ExamAttachmentRow[];
    },
  ) {
    const activeQuestions = params.questionIds
      .map((qid, idx) => {
        const q = params.state.served_questions[qid];
        return q ? { ...q, order_index: idx + 1 } : null;
      })
      .filter((q): q is ExamQuestionRecord => Boolean(q));

    const autoScore = roundScore(
      Object.values(params.gradingDetails).reduce((acc, d) => acc + Number(d.awarded_points), 0),
    );
    const maxScore = roundScore(activeQuestions.reduce((acc, q) => acc + q.points, 0));
    const percentScore = computePercentScore(autoScore, maxScore);

    const finalState: AdaptiveState = {
      ...params.state,
      is_complete: true,
      current_question_id: null,
      candidate_pool: [],
    };

    const storedAnswers = await this.contentStore.writeAttemptAnswers(
      params.paper.id,
      params.rawAttempt.id,
      params.answers,
    );
    let storedGrading;
    try {
      storedGrading = await this.contentStore.writeAttemptGrading(
        params.paper.id,
        params.rawAttempt.id,
        params.gradingDetails,
        '',
      );
    } catch (error) {
      await this.contentStore.deleteBestEffort(storedAnswers.r2Key);
      throw error;
    }

    const submittedAt = this.clock.now();
    let postSubmitSummary: ExamPostSubmitSummary | null = null;
    let saved: ExamAttemptRow;
    try {
      saved = await this.db.transaction(async (tx) => {
        const locked = required(await this.repo.findAttempt(tx, params.rawAttempt.id, true));
        checkVersion(locked.version, params.rawAttempt.version);
        if (locked.status !== 'in_progress') throw new AppError(409, 'INVALID_STATE');
        if (activeQuestions.length > 0) {
          postSubmitSummary = await this.runPostSubmitSyncLoop(tx, {
            attemptId: locked.id,
            enrollmentId: locked.enrollment_id,
            studentId: locked.student_id,
            questions: activeQuestions,
            answers: params.answers,
            gradingDetails: params.gradingDetails,
            now: submittedAt,
          });
        }
        const finalized = required(
          await this.repo.finalizeAttemptSubmission(tx, locked.id, {
            status: 'graded',
            answers: storedAnswers.inlineAnswers,
            grading_details: storedGrading.inlineGrading,
            auto_score: autoScore,
            manual_score: 0,
            total_score: autoScore,
            max_score: maxScore,
            percent_score: percentScore,
            needs_teacher_review: false,
            submitted_at: submittedAt,
            answers_r2_key: storedAnswers.r2Key,
            answers_sha256: storedAnswers.sha256,
            grading_r2_key: storedGrading.r2Key,
            grading_sha256: storedGrading.sha256,
            post_submit_summary: postSubmitSummary,
            question_ids: params.questionIds,
            adaptive_state: finalState,
          }),
        );
        await appendAudit(tx, actor, 'exam.adaptive_completed', 'exam_attempt', locked.id, {
          target_track: finalState.target_track,
          estimated_cefr: finalState.estimated_cefr,
          theta: finalState.theta,
          se: finalState.se,
          answered_count: finalState.history.length,
          percent_score: percentScore,
          fsrs_cards_created: postSubmitSummary?.fsrs_cards_created ?? 0,
          pce_synced: postSubmitSummary?.pce_synced ?? false,
        });
        return finalized;
      });
    } catch (error) {
      await this.contentStore.deleteBestEffort(storedAnswers.r2Key);
      await this.contentStore.deleteBestEffort(storedGrading.r2Key);
      throw error;
    }

    return {
      attempt: toAttemptDto({
        ...saved,
        answers: params.answers,
        grading_details: params.gradingDetails,
        adaptive_state: finalState,
        post_submit_summary: postSubmitSummary ?? saved.post_submit_summary ?? null,
      }),
      paper: toPaperSummaryDto(params.paper),
      questions: activeQuestions.map((q) => maskQuestionForStudent(q, true)),
      attachments: params.attachments.map((a) => toAttachmentDto(a, false)),
    };
  }

  async startAdaptiveAttempt(actor: Actor, input: z.infer<typeof startAdaptiveAttemptInput>) {
    if (!isAdminWithPermission(actor, 'academics.manage') && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const now = this.clock.now();
    const focusSkills = Array.from(new Set<AdaptiveSkill>(input.focus_skills));

    const prep = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'read');
      if (enrollment.status === 'closed') throw new AppError(409, 'ENROLLMENT_CLOSED');
      if (enrollment.status !== 'active') throw new AppError(409, 'INVALID_STATE');
      await requireFirstPurchasePayment(tx, enrollment.id);
      const pool = await this.repo.listAdaptiveBankPool(tx, focusSkills);
      if (pool.length === 0) {
        throw new AppError(
          422,
          'NO_R2_EXAM_MATCH',
          'Kho đề R2 chưa có câu hỏi khách quan phù hợp để khởi tạo phiên kiểm tra thích ứng CAT.',
        );
      }
      const firstItem = selectNextAdaptiveItem({
        pool,
        askedQuestionIds: new Set(),
        theta: 0,
        targetTrack: input.exam_track,
        focusSkills,
        askedSkillCounts: { listening: 0, reading: 0 },
      });
      if (!firstItem) {
        throw new AppError(422, 'NO_R2_EXAM_MATCH');
      }
      const firstPaper = required(await this.repo.findPaper(tx, firstItem.paper_id));
      const inlineQs =
        firstItem.content_r2_key && this.storage?.isEnabled()
          ? []
          : await this.repo.listPaperQuestions(tx, firstItem.paper_id);
      const attachments = await this.repo.listAttachmentsForPaper(tx, firstItem.paper_id);
      return { enrollment, pool, firstItem, firstPaper, inlineQs, attachments };
    });

    // Hydrate ONLY item #1 (at most 1 R2 object read).
    const firstQuestion = await this.hydrateSingleAdaptiveQuestion(
      prep.firstItem,
      prep.inlineQs,
      1,
    );

    const adaptiveState: AdaptiveState = {
      target_track: input.exam_track,
      focus_skills: focusSkills,
      theta: 0,
      se: 1.0,
      estimated_cefr: thetaToCefr(0),
      min_items: CAT_MIN_ITEMS,
      max_items: CAT_MAX_ITEMS,
      se_threshold: CAT_SE_THRESHOLD,
      is_complete: false,
      current_question_id: firstQuestion.id,
      history: [],
      candidate_pool: prep.pool,
      served_questions: { [firstQuestion.id]: firstQuestion },
    };

    const inserted = await this.db.transaction(async (tx) => {
      const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'read', true);
      if (enrollment.status === 'closed') throw new AppError(409, 'ENROLLMENT_CLOSED');
      if (enrollment.status !== 'active') throw new AppError(409, 'INVALID_STATE');
      await requireFirstPurchasePayment(tx, enrollment.id);
      const attempt = await this.repo.insertAttempt(tx, {
        paper_id: prep.firstPaper.id,
        enrollment_id: enrollment.id,
        student_id: enrollment.student_id,
        assignment_id: null,
        attempt_mode: 'adaptive',
        question_ids: [firstQuestion.id],
        max_score: firstQuestion.points,
        started_at: now,
        expires_at: null,
        adaptive_state: adaptiveState,
      });
      await appendAudit(tx, actor, 'exam.adaptive_started', 'exam_attempt', attempt.id, {
        target_track: input.exam_track,
        focus_skills: focusSkills.join(','),
        pool_size: prep.pool.length,
      });
      return attempt;
    });

    return {
      attempt: toAttemptDto({ ...inserted, adaptive_state: adaptiveState }),
      paper: toPaperSummaryDto(prep.firstPaper),
      questions: [maskQuestionForStudent(firstQuestion, false)],
      attachments: prep.attachments.map((a) => toAttachmentDto(a, false)),
    };
  }

  async submitAdaptiveAnswer(
    actor: Actor,
    attemptId: string,
    input: z.infer<typeof submitAdaptiveAnswerInput>,
  ) {
    if (!isAdminWithPermission(actor, 'academics.manage') && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }

    const raw = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const attempt = required(await this.repo.findAttempt(tx, attemptId));
      await enrollmentFor(tx, actor, attempt.enrollment_id, 'read');
      if (attempt.student_id !== actor.id && !isAdminWithPermission(actor, 'academics.manage')) {
        throw new AppError(403, 'FORBIDDEN');
      }
      if (attempt.attempt_mode !== 'adaptive' || attempt.status !== 'in_progress') {
        throw new AppError(409, 'INVALID_STATE');
      }
      const state = attempt.adaptive_state;
      if (!state || state.is_complete || state.current_question_id !== input.question_id) {
        throw new AppError(409, 'INVALID_STATE');
      }
      const paper = required(await this.repo.findPaper(tx, attempt.paper_id));
      return { attempt, paper, state };
    });

    const hydratedAttempt = await this.contentStore.hydrateAttempt(raw.attempt);
    const state = raw.state;
    const currentQuestion = state.served_questions[input.question_id];
    const currentPoolItem = state.candidate_pool.find((p) => p.question_id === input.question_id);
    if (!currentQuestion || !currentPoolItem) {
      throw new AppError(409, 'INVALID_STATE');
    }

    const singleGrade = gradeAttemptObjective([currentQuestion], {
      [currentQuestion.id]: input.answer,
    });
    const detail = singleGrade.details[currentQuestion.id];
    const isCorrect = Boolean(detail?.is_correct);

    const mergedAnswers: Record<string, string> = {
      ...(hydratedAttempt.answers ?? {}),
      [currentQuestion.id]: input.answer,
    };
    const mergedGrading: Record<string, QuestionGradingDetail> = {
      ...(hydratedAttempt.grading_details ?? {}),
      ...(detail ? { [currentQuestion.id]: detail } : {}),
    };

    const nextResponses = [
      ...state.history.map((h) => ({ b: h.b, is_correct: h.is_correct })),
      { b: currentPoolItem.b, is_correct: isCorrect },
    ];
    const est = estimateThetaEap(nextResponses);

    const historyEntry: AdaptiveHistoryEntry = {
      question_id: currentQuestion.id,
      paper_id: currentPoolItem.paper_id,
      skill: currentPoolItem.skill,
      cefr_level: currentPoolItem.cefr_level,
      exam_track: currentPoolItem.exam_track,
      b: currentPoolItem.b,
      is_correct: isCorrect,
      theta_after: est.theta,
      se_after: est.se,
    };
    const nextHistory = [...state.history, historyEntry];

    const askedSet = new Set<string>(hydratedAttempt.question_ids);
    askedSet.add(currentQuestion.id);
    const askedSkillCounts: Record<AdaptiveSkill, number> = { listening: 0, reading: 0 };
    for (const h of nextHistory) {
      askedSkillCounts[h.skill] = (askedSkillCounts[h.skill] ?? 0) + 1;
    }

    const remainingEligible = state.candidate_pool.filter(
      (item) => !askedSet.has(item.question_id) && state.focus_skills.includes(item.skill),
    );
    const shouldStop = shouldStopAdaptiveTest(nextHistory.length, est.se, remainingEligible.length);

    const nextItem = shouldStop
      ? null
      : selectNextAdaptiveItem({
          pool: state.candidate_pool,
          askedQuestionIds: askedSet,
          theta: est.theta,
          targetTrack: state.target_track,
          focusSkills: state.focus_skills,
          askedSkillCounts,
        });

    if (shouldStop || !nextItem) {
      const servedPaperIds = Array.from(
        new Set<string>([raw.paper.id, ...nextHistory.map((h) => h.paper_id)]),
      );
      const attachments = await this.db.transaction(async (tx) => {
        await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
        const map = await this.repo.listAttachmentsForPapers(tx, servedPaperIds);
        return Array.from(map.values()).flat();
      });
      const updatedState: AdaptiveState = {
        ...state,
        theta: est.theta,
        se: est.se,
        estimated_cefr: est.estimated_cefr,
        history: nextHistory,
      };
      return this.finalizeAdaptiveAttemptInternal(actor, {
        rawAttempt: hydratedAttempt,
        paper: raw.paper,
        state: updatedState,
        questionIds: hydratedAttempt.question_ids,
        answers: mergedAnswers,
        gradingDetails: mergedGrading,
        attachments,
      });
    }

    // Hydrate ONLY the single next item (<= 1 R2 read).
    const nextInlineQs =
      nextItem.content_r2_key && this.storage?.isEnabled()
        ? []
        : await this.db.transaction(async (tx) => {
            await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
            return this.repo.listPaperQuestions(tx, nextItem.paper_id);
          });
    const nextQuestionIds = [...hydratedAttempt.question_ids, nextItem.question_id];
    const nextQuestion = await this.hydrateSingleAdaptiveQuestion(
      nextItem,
      nextInlineQs,
      nextQuestionIds.length,
    );

    const nextServed = {
      ...state.served_questions,
      [nextQuestion.id]: nextQuestion,
    };
    const nextState: AdaptiveState = {
      ...state,
      theta: est.theta,
      se: est.se,
      estimated_cefr: est.estimated_cefr,
      is_complete: false,
      current_question_id: nextQuestion.id,
      history: nextHistory,
      served_questions: nextServed,
    };

    const autoScore = roundScore(
      Object.values(mergedGrading).reduce((acc, d) => acc + Number(d.awarded_points), 0),
    );
    const maxScore = roundScore(
      nextQuestionIds.reduce((acc, qid) => acc + (nextServed[qid]?.points ?? 1), 0),
    );
    const percentScore = computePercentScore(autoScore, maxScore);

    const servedPaperIds = Array.from(
      new Set<string>([raw.paper.id, ...nextHistory.map((h) => h.paper_id), nextItem.paper_id]),
    );

    const saved = await this.db.transaction(async (tx) => {
      const locked = required(await this.repo.findAttempt(tx, attemptId, true));
      checkVersion(locked.version, hydratedAttempt.version);
      if (locked.status !== 'in_progress') throw new AppError(409, 'INVALID_STATE');
      const updated = required(
        await this.repo.updateAdaptiveAttemptStep(tx, locked.id, {
          question_ids: nextQuestionIds,
          answers: mergedAnswers,
          grading_details: mergedGrading,
          auto_score: autoScore,
          total_score: autoScore,
          max_score: maxScore,
          percent_score: percentScore,
          adaptive_state: nextState,
        }),
      );
      const attMap = await this.repo.listAttachmentsForPapers(tx, servedPaperIds);
      return { updated, attachments: Array.from(attMap.values()).flat() };
    });

    const orderedQuestions = nextQuestionIds
      .map((qid, idx) => {
        const q = nextServed[qid];
        return q ? { ...q, order_index: idx + 1 } : null;
      })
      .filter((q): q is ExamQuestionRecord => Boolean(q));

    return {
      attempt: toAttemptDto({
        ...saved.updated,
        answers: mergedAnswers,
        grading_details: mergedGrading,
        adaptive_state: nextState,
      }),
      paper: toPaperSummaryDto(raw.paper),
      questions: orderedQuestions.map((q) => maskQuestionForStudent(q, false)),
      attachments: saved.attachments.map((a) => toAttachmentDto(a, false)),
    };
  }

  async finishAdaptiveAttempt(actor: Actor, attemptId: string) {
    if (!isAdminWithPermission(actor, 'academics.manage') && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const raw = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const attempt = required(await this.repo.findAttempt(tx, attemptId));
      await enrollmentFor(tx, actor, attempt.enrollment_id, 'read');
      if (attempt.student_id !== actor.id && !isAdminWithPermission(actor, 'academics.manage')) {
        throw new AppError(403, 'FORBIDDEN');
      }
      if (attempt.attempt_mode !== 'adaptive' || attempt.status !== 'in_progress') {
        throw new AppError(409, 'INVALID_STATE');
      }
      const state = attempt.adaptive_state;
      if (!state) throw new AppError(409, 'INVALID_STATE');
      if (state.history.length === 0) {
        throw new AppError(
          409,
          'ADAPTIVE_MIN_ANSWERS_REQUIRED',
          'Cần trả lời ít nhất 1 câu trước khi chốt kết quả kiểm tra thích ứng.',
        );
      }
      const paper = required(await this.repo.findPaper(tx, attempt.paper_id));
      const servedPaperIds = Array.from(
        new Set<string>([paper.id, ...state.history.map((h) => h.paper_id)]),
      );
      const attMap = await this.repo.listAttachmentsForPapers(tx, servedPaperIds);
      return { attempt, paper, state, attachments: Array.from(attMap.values()).flat() };
    });

    const hydratedAttempt = await this.contentStore.hydrateAttempt(raw.attempt);
    const answeredIds = new Set(raw.state.history.map((h) => h.question_id));
    const finalizedQuestionIds = hydratedAttempt.question_ids.filter((qid) => answeredIds.has(qid));

    return this.finalizeAdaptiveAttemptInternal(actor, {
      rawAttempt: hydratedAttempt,
      paper: raw.paper,
      state: raw.state,
      questionIds: finalizedQuestionIds,
      answers: hydratedAttempt.answers ?? {},
      gradingDetails: hydratedAttempt.grading_details ?? {},
      attachments: raw.attachments,
    });
  }

  async assertCanUploadAttemptSpeakingAudio(
    actor: Actor,
    attemptId: string,
    questionId: string,
  ): Promise<void> {
    if (!this.ai || this.ai.speakingMode() === 'unavailable') {
      throw new AppError(
        503,
        'AI_AUDIO_UNAVAILABLE',
        'Speaking audio grading is not enabled on this server',
      );
    }
    if (!this.storage || !this.storage.isEnabled()) {
      throw new AppError(
        503,
        'R2_STORAGE_DISABLED',
        'Object storage is currently disabled in server configuration',
      );
    }
    await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const attempt = required(await this.repo.findAttempt(tx, attemptId));
      await enrollmentFor(tx, actor, attempt.enrollment_id, 'read');
      if (attempt.student_id !== actor.id && !isAdminWithPermission(actor, 'academics.manage')) {
        throw new AppError(403, 'FORBIDDEN');
      }
      if (attempt.status !== 'in_progress') {
        throw new AppError(409, 'INVALID_STATE');
      }
      if (attempt.question_ids.length > 0 && !attempt.question_ids.includes(questionId)) {
        throw new AppError(404, 'NOT_FOUND');
      }
    });
  }

  async uploadAttemptSpeakingAudio(
    actor: Actor,
    attemptId: string,
    questionId: string,
    file: UploadedFileInput,
  ) {
    await this.assertCanUploadAttemptSpeakingAudio(actor, attemptId, questionId);
    const storage = this.storage;
    if (!storage || !storage.isEnabled()) {
      throw new AppError(503, 'R2_STORAGE_DISABLED');
    }
    const inspected = inspectAudioBuffer(file.buffer, file.reportedMimeType ?? 'audio/wav', {
      maxBytes: Math.min(storage.maxUploadBytes, 10 * 1024 * 1024),
      maxDurationSeconds: 240,
      minDurationSeconds: 0.5,
    });

    const attempt = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      return required(await this.repo.findAttempt(tx, attemptId));
    });

    const ext =
      inspected.normalizedMimeType === 'audio/mpeg'
        ? 'mp3'
        : inspected.normalizedMimeType === 'audio/webm'
          ? 'webm'
          : 'wav';
    const stored = await storage.putObject({
      relativeKey: `exams/${attempt.paper_id}/attempts/${attempt.id}/speaking-${questionId}-${randomUUID()}.${ext}`,
      body: file.buffer,
      contentType: inspected.normalizedMimeType,
    });

    try {
      await this.db.transaction(async (tx) => {
        const locked = required(await this.repo.findAttempt(tx, attemptId, true));
        if (locked.student_id !== actor.id && !isAdminWithPermission(actor, 'academics.manage')) {
          throw new AppError(403, 'FORBIDDEN');
        }
        if (locked.status !== 'in_progress') {
          throw new AppError(409, 'INVALID_STATE');
        }
        await this.repo.setAttemptSpeakingAudioKey(tx, locked.id, questionId, stored.key);
      });
    } catch (error) {
      await this.contentStore.deleteBestEffort(stored.key);
      throw error;
    }

    return {
      attempt_id: attempt.id,
      question_id: questionId,
      r2_key: stored.key,
      mime_type: inspected.normalizedMimeType,
      size_bytes: file.buffer.byteLength,
      duration_seconds: roundScore(inspected.durationSeconds),
    };
  }

  private async runPostSubmitSyncLoop(
    tx: SqlClient,
    params: {
      attemptId: string;
      enrollmentId: string;
      studentId: string;
      questions: readonly ExamQuestionRecord[];
      answers: Readonly<Record<string, string>>;
      gradingDetails: Readonly<Record<string, QuestionGradingDetail>>;
      now: Date;
    },
  ): Promise<ExamPostSubmitSummary> {
    const cards = extractExamErrorReviewCards({
      attemptId: params.attemptId,
      enrollmentId: params.enrollmentId,
      studentId: params.studentId,
      questions: params.questions,
      answers: params.answers,
      gradingDetails: params.gradingDetails,
      now: params.now,
    });
    if (cards.length > 0) {
      await batchUpsertReviewCards(tx, cards);
    }

    const preliminary = computePostSubmitSummary({
      questions: params.questions,
      gradingDetails: params.gradingDetails,
      fsrsCardsCreated: cards.length,
      kgSynced: true,
      pceSynced: false,
      completedAt: params.now,
    });

    const pceSyncResult = await runBestEffortWithSavepoint(tx, 'exam_pce_sync', async () => {
      const fwRow = (
        await tx.query<{ id: string; learner_profile_json: Record<string, unknown> | null }>(
          `SELECT id, learner_profile_json
           FROM curriculum_frameworks
           WHERE student_id = $1 AND status <> 'superseded'
           ORDER BY COALESCE(enrollment_id = $2, FALSE) DESC, created_at DESC, id DESC
           LIMIT 1
           FOR UPDATE`,
          [params.studentId, params.enrollmentId],
        )
      ).rows[0];
      if (!fwRow) return false;
      const mergedProfile = mergeExamIntoPceLearnerProfile(fwRow.learner_profile_json, preliminary);
      await tx.query(
        `UPDATE curriculum_frameworks
         SET learner_profile_json = $1::jsonb,
             updated_at = CURRENT_TIMESTAMP,
             version = version + 1
         WHERE id = $2`,
        [JSON.stringify(mergedProfile), fwRow.id],
      );
      return true;
    });
    const pceSynced = pceSyncResult.ok && pceSyncResult.value;

    return {
      ...preliminary,
      pce_synced: pceSynced,
    };
  }

  async saveAttemptAnswers(
    actor: Actor,
    attemptId: string,
    input: z.infer<typeof saveAttemptAnswersInput>,
  ) {
    const rawAttempt = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const attempt = required(await this.repo.findAttempt(tx, attemptId));
      await enrollmentFor(tx, actor, attempt.enrollment_id, 'read');
      if (attempt.student_id !== actor.id && !isAdminWithPermission(actor, 'academics.manage')) {
        throw new AppError(403, 'FORBIDDEN');
      }
      if (attempt.status !== 'in_progress') {
        throw new AppError(409, 'INVALID_STATE');
      }
      return attempt;
    });

    const hydrated = await this.contentStore.hydrateAttempt(rawAttempt);
    const merged = { ...(hydrated.answers ?? {}), ...input.answers };
    const storedAnswers = await this.contentStore.writeAttemptAnswers(
      hydrated.paper_id,
      hydrated.id,
      merged,
    );

    let updated: ExamAttemptRow;
    try {
      updated = await this.db.transaction(async (tx) => {
        const locked = required(await this.repo.findAttempt(tx, attemptId, true));
        checkVersion(locked.version, hydrated.version);
        if (locked.status !== 'in_progress') throw new AppError(409, 'INVALID_STATE');
        return required(
          await this.repo.updateAttemptDraftAnswers(
            tx,
            locked.id,
            storedAnswers.inlineAnswers,
            undefined,
            {
              answers_r2_key: storedAnswers.r2Key,
              answers_sha256: storedAnswers.sha256,
            },
          ),
        );
      });
    } catch (error) {
      await this.contentStore.deleteBestEffort(storedAnswers.r2Key);
      throw error;
    }

    if (rawAttempt.answers_r2_key && rawAttempt.answers_r2_key !== storedAnswers.r2Key) {
      await this.contentStore.deleteBestEffort(rawAttempt.answers_r2_key);
    }

    return toAttemptDto({
      ...updated,
      answers: merged,
      grading_details: hydrated.grading_details,
      teacher_feedback: hydrated.teacher_feedback,
    });
  }

  async checkPracticeQuestion(actor: Actor, attemptId: string): Promise<never> {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const attempt = required(await this.repo.findAttempt(tx, attemptId));
      await enrollmentFor(tx, actor, attempt.enrollment_id, 'read');
      if (attempt.student_id !== actor.id && !isAdminWithPermission(actor, 'academics.manage')) {
        throw new AppError(403, 'FORBIDDEN');
      }
      if (attempt.status !== 'in_progress') throw new AppError(409, 'INVALID_STATE');
      throw new AppError(409, 'EXAM_MODE_HIDES_SOLUTIONS');
    });
  }

  async submitAttempt(
    actor: Actor,
    attemptId: string,
    input: z.infer<typeof submitExamAttemptInput>,
  ) {
    const raw = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const attempt = required(await this.repo.findAttempt(tx, attemptId));
      const enrollment = await enrollmentFor(tx, actor, attempt.enrollment_id, 'read');
      if (attempt.student_id !== actor.id && !isAdminWithPermission(actor, 'academics.manage')) {
        throw new AppError(403, 'FORBIDDEN');
      }
      if (attempt.status !== 'in_progress' || attempt.attempt_mode === 'adaptive') {
        throw new AppError(409, 'INVALID_STATE');
      }
      const paper = required(await this.repo.findPaper(tx, attempt.paper_id));
      const inlineQuestions = await this.repo.listPaperQuestions(tx, paper.id);
      const attachments = await this.repo.listAttachmentsForPaper(tx, paper.id);
      return { attempt, enrollment, paper, inlineQuestions, attachments };
    });

    const hydratedAttempt = await this.contentStore.hydrateAttempt(raw.attempt);
    const allQuestions = await this.contentStore.readPaperQuestionsOrFallback(
      raw.inlineQuestions,
      raw.paper.content_r2_key,
    );
    const idSet = new Set(hydratedAttempt.question_ids);
    const activeQuestions =
      idSet.size > 0 ? allQuestions.filter((q) => idSet.has(q.id)) : allQuestions;

    const mergedAnswers: Record<string, string> = {
      ...(hydratedAttempt.answers ?? {}),
      ...(input.answers ?? {}),
    };
    const objectiveResult = gradeAttemptObjective(activeQuestions, mergedAnswers);
    const isTeacherPaper = raw.paper.source_type === 'teacher';
    const shouldTryAiEssayGrade = objectiveResult.needsManualReview && Boolean(this.ai);
    const liveAiCfg = shouldTryAiEssayGrade ? await this.resolveLiveAiConfig() : null;
    const needsAiEssayGrade = Boolean(
      shouldTryAiEssayGrade &&
      liveAiCfg &&
      liveAiCfg.ai_enabled &&
      liveAiCfg.execution_mode !== 'disabled',
    );

    const finalDetails: Record<string, QuestionGradingDetail> = { ...objectiveResult.details };
    let manualScore: number | null = objectiveResult.needsManualReview ? null : 0;
    let totalScore = objectiveResult.autoScore;
    let percentScore = objectiveResult.percentScore;
    let remainingManual = objectiveResult.needsManualReview;
    let aiEssayGraded = false;

    if (needsAiEssayGrade) {
      const essayQuestions = activeQuestions.filter((q) => q.question_type === 'essay');
      const aiResults = new Map<string, RubricGradeOutput | null>();
      let quotaStopped = false;
      let nextIdx = 0;
      const concurrency = Math.min(2, essayQuestions.length);

      const runWorker = async (): Promise<void> => {
        while (!quotaStopped && nextIdx < essayQuestions.length) {
          const idx = nextIdx;
          nextIdx += 1;
          const q = essayQuestions[idx];
          if (!q) continue;
          const studentAnswer = (mergedAnswers[q.id] ?? '').trim();
          const audioR2Key = hydratedAttempt.speaking_audio_r2_keys?.[q.id] ?? null;
          if (!studentAnswer && !audioR2Key) continue;

          let audioInput: AiAudioInput | undefined;
          if (
            q.skill === 'speaking' &&
            audioR2Key &&
            this.storage?.isEnabled() &&
            this.ai?.speakingMode() === 'live'
          ) {
            try {
              const obj = await this.storage.getObject(audioR2Key);
              const inspected = inspectAudioBuffer(obj.body, obj.contentType || 'audio/wav', {
                maxBytes: 10 * 1024 * 1024,
                maxDurationSeconds: 240,
                minDurationSeconds: 0.5,
              });
              audioInput = {
                mimeType: inspected.normalizedMimeType,
                dataBase64: obj.body.toString('base64'),
                durationSeconds: inspected.durationSeconds,
              };
            } catch {
              audioInput = undefined;
            }
          }

          try {
            const graded = await this.gradeEssayWithAi(
              actor,
              raw.enrollment.id,
              q,
              studentAnswer || '(Audio response submitted without transcript)',
              idx,
              {
                examTrack: raw.paper.exam_track,
                cefrLevel: raw.paper.cefr_level,
                ...(audioInput ? { audioInput } : {}),
              },
            );
            aiResults.set(q.id, graded);
          } catch (err) {
            if (
              err instanceof AppError &&
              (err.code === 'AI_DISABLED' ||
                err.code === 'AI_CONSENT_REQUIRED' ||
                err.code === 'AI_DAILY_LIMIT')
            ) {
              quotaStopped = true;
              break;
            }
            if (!isTeacherPaper) {
              throw err;
            }
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => runWorker()));

      if (isTeacherPaper) {
        // Hybrid HITL: store AI rubric grade as draft suggestion; keep needs_teacher_review = true.
        for (const q of essayQuestions) {
          const aiGrade = aiResults.get(q.id) ?? null;
          if (aiGrade) {
            finalDetails[q.id] = {
              awarded_points: 0,
              max_points: q.points,
              is_correct: null,
              needs_manual: true,
              comment: null,
              ai_suggestion: aiGrade,
            };
            aiEssayGraded = true;
          }
        }
        remainingManual = true;
        manualScore = null;
        totalScore = objectiveResult.autoScore;
        percentScore = objectiveResult.percentScore;
      } else {
        let summedEssay = 0;
        let stillNeedsManual = false;
        for (const q of essayQuestions) {
          const studentAnswer = (mergedAnswers[q.id] ?? '').trim();
          const audioR2Key = hydratedAttempt.speaking_audio_r2_keys?.[q.id] ?? null;
          if (!studentAnswer && !audioR2Key) {
            finalDetails[q.id] = {
              awarded_points: 0,
              max_points: q.points,
              is_correct: false,
              needs_manual: false,
              grading_mode: 'deterministic',
              comment: 'Học viên để trống câu tự luận.',
            };
            continue;
          }
          const aiGrade = aiResults.get(q.id) ?? null;
          if (aiGrade) {
            const clamped = Math.min(q.points, Math.max(0, roundScore(aiGrade.awarded_points)));
            summedEssay += clamped;
            finalDetails[q.id] = {
              awarded_points: clamped,
              max_points: q.points,
              is_correct: clamped >= q.points * 0.7,
              needs_manual: false,
              comment: aiGrade.comment,
              grading_mode: aiGrade.grading_mode,
              criterion_scores: aiGrade.criterion_scores,
              strengths: aiGrade.strengths,
              improvements: aiGrade.improvements,
              highlighted_errors: aiGrade.highlighted_errors,
              suggested_band: aiGrade.suggested_band ?? null,
            };
          } else {
            stillNeedsManual = true;
          }
        }
        remainingManual = stillNeedsManual;
        manualScore = stillNeedsManual ? null : roundScore(summedEssay);
        totalScore = roundScore(objectiveResult.autoScore + roundScore(summedEssay));
        percentScore = computePercentScore(totalScore, objectiveResult.maxScore);
        aiEssayGraded = aiResults.size > 0;
      }
    }

    const storedAnswers = await this.contentStore.writeAttemptAnswers(
      raw.paper.id,
      hydratedAttempt.id,
      mergedAnswers,
    );
    let storedGrading;
    try {
      storedGrading = await this.contentStore.writeAttemptGrading(
        raw.paper.id,
        hydratedAttempt.id,
        finalDetails,
        hydratedAttempt.teacher_feedback ?? '',
      );
    } catch (error) {
      await this.contentStore.deleteBestEffort(storedAnswers.r2Key);
      throw error;
    }

    const finalStatus = remainingManual ? 'submitted' : 'graded';
    const submittedAt = this.clock.now();
    let saved: ExamAttemptRow;
    let postSubmitSummary: ExamPostSubmitSummary | null = null;
    try {
      saved = await this.db.transaction(async (tx) => {
        const locked = required(await this.repo.findAttempt(tx, attemptId, true));
        checkVersion(locked.version, hydratedAttempt.version);
        if (locked.status !== 'in_progress' || locked.attempt_mode === 'adaptive') {
          throw new AppError(409, 'INVALID_STATE');
        }
        if (!remainingManual) {
          postSubmitSummary = await this.runPostSubmitSyncLoop(tx, {
            attemptId: locked.id,
            enrollmentId: locked.enrollment_id,
            studentId: locked.student_id,
            questions: activeQuestions,
            answers: mergedAnswers,
            gradingDetails: finalDetails,
            now: submittedAt,
          });
        }
        const finalized = required(
          await this.repo.finalizeAttemptSubmission(tx, locked.id, {
            status: finalStatus,
            answers: storedAnswers.inlineAnswers,
            grading_details: storedGrading.inlineGrading,
            auto_score: objectiveResult.autoScore,
            manual_score: manualScore,
            total_score: totalScore,
            max_score: objectiveResult.maxScore,
            percent_score: percentScore,
            needs_teacher_review: remainingManual,
            submitted_at: submittedAt,
            answers_r2_key: storedAnswers.r2Key,
            answers_sha256: storedAnswers.sha256,
            grading_r2_key: storedGrading.r2Key,
            grading_sha256: storedGrading.sha256,
            post_submit_summary: postSubmitSummary,
          }),
        );
        if (remainingManual && raw.paper.source_type === 'teacher') {
          const teacherRecipient = raw.paper.author_id ?? raw.enrollment.mentor_id;
          await deliverNotification(tx, {
            userId: teacherRecipient,
            dedupeKey: `exam_attempt:${locked.id}:submitted`,
            title: `Bài thi chờ chấm tự luận: ${raw.paper.title}`,
            body: `Học viên đã nộp bài kiểm tra có phần tự luận cần giảng viên chấm điểm.`,
            actionUrl: '/teacher/de-thi',
            entityType: 'exam_attempt',
            entityId: locked.id,
            now: submittedAt,
          });
        }
        await appendAudit(tx, actor, 'exam.attempt_submitted', 'exam_attempt', locked.id, {
          status: finalStatus,
          percent_score: percentScore,
          ai_essay_graded: aiEssayGraded,
          fsrs_cards_created: postSubmitSummary?.fsrs_cards_created ?? 0,
          pce_synced: postSubmitSummary?.pce_synced ?? false,
          stored_in_r2: Boolean(storedAnswers.r2Key && storedGrading.r2Key),
        });
        return finalized;
      });
    } catch (error) {
      await this.contentStore.deleteBestEffort(storedAnswers.r2Key);
      await this.contentStore.deleteBestEffort(storedGrading.r2Key);
      throw error;
    }

    if (raw.attempt.answers_r2_key && raw.attempt.answers_r2_key !== storedAnswers.r2Key) {
      await this.contentStore.deleteBestEffort(raw.attempt.answers_r2_key);
    }
    if (raw.attempt.grading_r2_key && raw.attempt.grading_r2_key !== storedGrading.r2Key) {
      await this.contentStore.deleteBestEffort(raw.attempt.grading_r2_key);
    }

    const canDelete = canManagePaperAttachments(actor, raw.paper);
    const speakingAudioEnabled =
      this.ai?.speakingMode() === 'live' && Boolean(this.storage?.isEnabled());
    return {
      attempt: toAttemptDto(
        {
          ...saved,
          answers: mergedAnswers,
          grading_details: finalDetails,
          teacher_feedback: hydratedAttempt.teacher_feedback,
          post_submit_summary: postSubmitSummary ?? saved.post_submit_summary ?? null,
        },
        speakingAudioEnabled,
      ),
      paper: toPaperSummaryDto(raw.paper),
      questions: activeQuestions.map((q) => maskQuestionForStudent(q, true)),
      attachments: raw.attachments.map((a) => toAttachmentDto(a, canDelete)),
    };
  }

  async gradeEssayWithAi(
    actor: Actor,
    enrollmentId: string,
    question: ExamQuestionRecord,
    answer: string,
    additionalUsageInFlight = 0,
    options?: {
      examTrack?: ExamTrack | undefined;
      cefrLevel?: CefrLevel | undefined;
      audioInput?: AiAudioInput | undefined;
    },
  ): Promise<RubricGradeOutput | null> {
    const aiCfg = await this.resolveLiveAiConfig();
    if (!this.ai || !aiCfg || !aiCfg.ai_enabled || aiCfg.execution_mode === 'disabled') {
      throw new AppError(503, 'AI_DISABLED');
    }
    const now = this.clock.now();
    await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await this.assertAiConsentAndDailyQuota(tx, actor, enrollmentId, aiCfg, now, {
        additionalInFlight: additionalUsageInFlight,
      });
    });

    const examTrack: ExamTrack = options?.examTrack ?? 'ielts';
    const cefrLevel: CefrLevel = options?.cefrLevel ?? question.cefr_level ?? 'B1';
    const hasAudio = Boolean(options?.audioInput);
    const prompt = buildRubricGradingPrompt(question, answer, {
      hasAudio,
      examTrack,
      cefrLevel,
    });

    try {
      const result = await this.ai.generateStructuredJson({
        modelTier: 'deep',
        routingHint: 'rubric_grading',
        system: prompt.system,
        user: prompt.user,
        schemaName: 'fluentduo_exam_rubric_grade',
        jsonSchema: prompt.jsonSchema,
        temperature: 0.2,
        ...(options?.audioInput ? { audioInput: options.audioInput } : {}),
        fixtureOutput: () => buildFixtureRubricGrade(question, answer, { hasAudio, examTrack }),
        validate: (raw) => {
          const checked = validateRubricGradingOutput(raw, question, { hasAudio, examTrack });
          if (!checked.ok) {
            return { ok: false, errorCode: 'AI_INVALID_OUTPUT', reason: checked.reason };
          }
          return { ok: true, data: checked.data };
        },
      });
      return result.data;
    } catch {
      return null;
    }
  }

  async gradeAttemptByTeacher(
    actor: Actor,
    attemptId: string,
    input: z.infer<typeof teacherGradeAttemptInput>,
  ) {
    if (!isAdminWithPermission(actor, 'academics.manage') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const raw = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const attempt = required(await this.repo.findAttempt(tx, attemptId));
      const paper = required(await this.repo.findPaper(tx, attempt.paper_id));
      const enrollment = await enrollmentFor(tx, actor, attempt.enrollment_id, 'mentor');
      if (
        !isAdminWithPermission(actor, 'academics.manage') &&
        paper.author_id !== actor.id &&
        enrollment.mentor_id !== actor.id
      ) {
        throw new AppError(403, 'FORBIDDEN');
      }
      if (attempt.status === 'in_progress') {
        throw new AppError(409, 'INVALID_STATE');
      }
      const inlineQuestions = await this.repo.listPaperQuestions(tx, paper.id);
      return { attempt, paper, enrollment, inlineQuestions };
    });

    const hydratedAttempt = await this.contentStore.hydrateAttempt(raw.attempt);
    const allQuestions = await this.contentStore.readPaperQuestionsOrFallback(
      raw.inlineQuestions,
      raw.paper.content_r2_key,
    );
    const idSet = new Set(hydratedAttempt.question_ids);
    const activeQuestions =
      idSet.size > 0 ? allQuestions.filter((q) => idSet.has(q.id)) : allQuestions;

    let computed;
    try {
      computed = applyTeacherManualGrades(
        activeQuestions,
        hydratedAttempt.grading_details ?? {},
        Number(hydratedAttempt.auto_score),
        input.grades,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (
        msg.startsWith('EXCEEDS_MAX_POINTS:') ||
        msg.startsWith('NEGATIVE_POINTS:') ||
        msg.startsWith('UNKNOWN_QUESTION:')
      ) {
        throw new AppError(422, 'VALIDATION_FAILED');
      }
      throw err;
    }

    const storedGrading = await this.contentStore.writeAttemptGrading(
      raw.paper.id,
      hydratedAttempt.id,
      computed.details,
      input.teacher_feedback,
    );

    const now = this.clock.now();
    let updated: ExamAttemptRow;
    let postSubmitSummary: ExamPostSubmitSummary | null = null;
    try {
      updated = await this.db.transaction(async (tx) => {
        const locked = required(await this.repo.findAttempt(tx, attemptId, true));
        checkVersion(locked.version, hydratedAttempt.version);
        if (locked.status === 'in_progress') throw new AppError(409, 'INVALID_STATE');
        if (!computed.needsTeacherReview) {
          postSubmitSummary = await this.runPostSubmitSyncLoop(tx, {
            attemptId: locked.id,
            enrollmentId: locked.enrollment_id,
            studentId: locked.student_id,
            questions: activeQuestions,
            answers: hydratedAttempt.answers ?? {},
            gradingDetails: computed.details,
            now,
          });
        }
        const nextRow = required(
          await this.repo.applyTeacherReview(tx, locked.id, {
            grading_details: storedGrading.inlineGrading,
            manual_score: computed.manualScore,
            total_score: computed.totalScore,
            max_score: computed.maxScore,
            percent_score: computed.percentScore,
            needs_teacher_review: computed.needsTeacherReview,
            teacher_feedback: storedGrading.inlineFeedback,
            reviewed_by: actor.id,
            reviewed_at: now,
            grading_r2_key: storedGrading.r2Key,
            grading_sha256: storedGrading.sha256,
            post_submit_summary: postSubmitSummary,
          }),
        );
        if (!computed.needsTeacherReview) {
          await deliverNotification(tx, {
            userId: locked.student_id,
            dedupeKey: `exam_attempt:${locked.id}:graded:${nextRow.version}`,
            title: `Đã có điểm bài kiểm tra: ${raw.paper.title}`,
            body: `Giảng viên đã chấm xong phần tự luận (${computed.percentScore}%). Vào Thi & Luyện đề để xem nhận xét chi tiết.`,
            actionUrl: '/student/de-thi',
            entityType: 'exam_attempt',
            entityId: locked.id,
            now,
          });
        }
        await appendAudit(tx, actor, 'exam.attempt_graded', 'exam_attempt', locked.id, {
          total_score: computed.totalScore,
          percent_score: computed.percentScore,
          fsrs_cards_created: postSubmitSummary?.fsrs_cards_created ?? 0,
          pce_synced: postSubmitSummary?.pce_synced ?? false,
        });
        return nextRow;
      });
    } catch (error) {
      await this.contentStore.deleteBestEffort(storedGrading.r2Key);
      throw error;
    }

    if (raw.attempt.grading_r2_key && raw.attempt.grading_r2_key !== storedGrading.r2Key) {
      await this.contentStore.deleteBestEffort(raw.attempt.grading_r2_key);
    }

    return toAttemptDto({
      ...updated,
      answers: hydratedAttempt.answers,
      grading_details: computed.details,
      teacher_feedback: input.teacher_feedback,
      post_submit_summary: postSubmitSummary ?? updated.post_submit_summary ?? null,
    });
  }

  async listPaperAttachments(actor: Actor, paperId: string) {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const paper = required(await this.repo.findPaper(tx, paperId));
      await this.authorizePaperRead(tx, actor, paper);
      const rows = await this.repo.listAttachmentsForPaper(tx, paper.id);
      const canDelete = canManagePaperAttachments(actor, paper);
      return {
        items: rows.map((row) => toAttachmentDto(row, canDelete)),
      };
    });
  }

  async assertCanManagePaperAttachments(actor: Actor, paperId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const paper = required(await this.repo.findPaper(tx, paperId));
      if (!canManagePaperAttachments(actor, paper)) {
        throw new AppError(403, 'FORBIDDEN');
      }
      const existingCount = await this.repo.countActiveAttachmentsForPaper(tx, paper.id);
      if (existingCount >= MAX_EXAM_ATTACHMENTS_PER_PAPER) {
        throw new AppError(409, 'ATTACHMENT_LIMIT_REACHED');
      }
    });
  }

  async uploadPaperAttachment(
    actor: Actor,
    paperId: string,
    file: UploadedFileInput,
    questionId?: string,
  ) {
    if (!this.storage || !this.storage.isEnabled()) {
      throw new AppError(
        503,
        'R2_STORAGE_DISABLED',
        'Object storage is currently disabled in server configuration',
      );
    }
    const validated = validateAttachmentUpload(file, this.storage.maxUploadBytes);

    await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const paper = required(await this.repo.findPaper(tx, paperId));
      if (!canManagePaperAttachments(actor, paper)) {
        throw new AppError(403, 'FORBIDDEN');
      }
      const count = await this.repo.countActiveAttachmentsForPaper(tx, paper.id);
      if (count >= MAX_EXAM_ATTACHMENTS_PER_PAPER) {
        throw new AppError(409, 'ATTACHMENT_LIMIT_REACHED');
      }
      if (questionId) {
        const exists = await this.repo.questionExistsInPaper(tx, paper.id, questionId);
        if (!exists) throw new AppError(404, 'NOT_FOUND');
      }
    });

    const attachmentId = randomUUID();
    const safeSegment = sanitizeR2KeySegment(validated.fileName);
    const stored = await this.storage.putObject({
      relativeKey: `exams/${paperId}/attachments/${attachmentId}-${safeSegment}`,
      body: file.buffer,
      contentType: validated.mimeType,
    });

    try {
      const inserted = await this.db.transaction(async (tx) => {
        const paper = required(await this.repo.findPaper(tx, paperId, true));
        if (!canManagePaperAttachments(actor, paper)) {
          throw new AppError(403, 'FORBIDDEN');
        }
        const count = await this.repo.countActiveAttachmentsForPaper(tx, paper.id);
        if (count >= MAX_EXAM_ATTACHMENTS_PER_PAPER) {
          throw new AppError(409, 'ATTACHMENT_LIMIT_REACHED');
        }
        const row = await this.repo.insertAttachment(tx, {
          id: attachmentId,
          paper_id: paper.id,
          question_id: questionId ?? null,
          uploaded_by: actor.id,
          file_name: validated.fileName,
          mime_type: validated.mimeType,
          size_bytes: validated.sizeBytes,
          sha256: stored.sha256,
          r2_key: stored.key,
        });
        if (paper.status === 'published' && paper.visibility === 'library') {
          await syncExamPaperToLearningContentIndex(tx, paper.id);
        }
        await appendAudit(tx, actor, 'exam.attachment.uploaded', 'exam_attachment', row.id, {
          paper_id: paper.id,
          file_name: row.file_name,
          mime_type: row.mime_type,
          size_bytes: row.size_bytes,
        });
        return row;
      });
      return toAttachmentDto(inserted, true);
    } catch (error) {
      await this.contentStore.deleteBestEffort(stored.key);
      throw error;
    }
  }

  async downloadAttachmentContent(actor: Actor, attachmentId: string, forceDownload: boolean) {
    if (!this.storage || !this.storage.isEnabled()) {
      throw new AppError(
        503,
        'R2_STORAGE_DISABLED',
        'Object storage is currently disabled in server configuration',
      );
    }
    const row = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const att = required(await this.repo.findAttachmentById(tx, attachmentId));
      const paper = required(await this.repo.findPaper(tx, att.paper_id));
      await this.authorizePaperRead(tx, actor, paper);
      return att;
    });

    const object = await this.storage.getObject(row.r2_key);
    const safeFileName = sanitizeR2KeySegment(row.file_name);
    validateAttachmentUpload(
      {
        originalName: safeFileName,
        reportedMimeType: row.mime_type,
        buffer: object.body,
      },
      this.storage.maxUploadBytes,
    );
    return {
      body: object.body,
      mimeType: row.mime_type,
      sizeBytes: object.sizeBytes,
      contentDisposition: contentDispositionForAttachment(
        row.file_name,
        row.mime_type,
        forceDownload,
      ),
    };
  }

  async deletePaperAttachment(actor: Actor, paperId: string, attachmentId: string): Promise<void> {
    const r2Key = await this.db.transaction(async (tx) => {
      const paper = required(await this.repo.findPaper(tx, paperId, true));
      if (!canManagePaperAttachments(actor, paper)) {
        throw new AppError(403, 'FORBIDDEN');
      }
      const att = required(await this.repo.findAttachmentById(tx, attachmentId));
      if (att.paper_id !== paper.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      await this.repo.softDeleteAttachment(tx, att.id, actor.id);
      if (paper.status === 'published' && paper.visibility === 'library') {
        await syncExamPaperToLearningContentIndex(tx, paper.id);
      }
      await appendAudit(tx, actor, 'exam.attachment.deleted', 'exam_attachment', att.id, {
        paper_id: paper.id,
        file_name: att.file_name,
      });
      const remainingRefs = await this.repo.countActiveAttachmentsByR2Key(tx, att.r2_key);
      return remainingRefs === 0 ? att.r2_key : null;
    });
    await this.contentStore.deleteBestEffort(r2Key);
  }
}
