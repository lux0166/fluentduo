import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { z } from 'zod';
import { isAdminWithAnyPermission, isAdminWithPermission } from '../../shared/authorization/actor';
import type { Actor } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import type { SqlClient } from '../../shared/database/database';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import {
  contentDispositionForAttachment,
  sanitizeR2KeySegment,
  validateAttachmentUpload,
} from '../../shared/storage/file-policy';
import { R2StorageService } from '../../shared/storage/r2-storage.service';
import { enrollmentFor } from '../academics/academics.public';
import { AiProviderException, AiProviderRegistry } from '../ai/infrastructure/ai-provider';
import { AiSettingsService, type ResolvedAiConfig } from '../ai/application/ai-settings.service';
import { KnowledgeGraphService } from '../ai/application/knowledge-graph.service';
import type { KnowledgeGraphAiSnapshot } from '../ai/knowledge-graph.dto';
import { appendAudit } from '../audit/audit.public';
import type { Skill } from '../learning/learning.public';
import type { UploadedFileInput } from '../learning/application/attachments.service';
import { deliverNotification } from '../notifications/notifications.public';
import { ExamContentStore } from './exam-content.store';
import {
  learningPackageMetaOutputSchema,
  type assignExamPaperInput,
  type createTeacherPaperInput,
  type generateAiExamInput,
  type saveAttemptAnswersInput,
  type startExamAttemptInput,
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
  buildFixtureEssayGrade,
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

function normalizeQuestionInputs(questions: z.infer<typeof createTeacherPaperInput>['questions']) {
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
    return {
      skill: q.skill,
      question_type: q.question_type,
      passage: q.passage?.trim() || null,
      prompt: q.prompt.trim(),
      options: cleanOptions,
      correct_answer: q.question_type === 'essay' ? null : rawCorrect,
      explanation: (q.explanation ?? '').trim(),
      points: q.points,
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

function toAttemptDto(row: ExamAttemptRow) {
  return {
    id: row.id,
    paper_id: row.paper_id,
    paper_title: row.paper_title,
    source_type: row.source_type,
    exam_track: row.exam_track,
    cefr_level: row.cefr_level,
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

@Injectable()
export class ExamsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(ExamsRepository) private readonly repo: ExamsRepository,
    @Inject(ExamContentStore) private readonly contentStore: ExamContentStore,
    @Optional() @Inject(R2StorageService) private readonly storage?: R2StorageService,
    @Optional() @Inject(KnowledgeGraphService) private readonly kg?: KnowledgeGraphService,
    @Optional() @Inject(AiProviderRegistry) private readonly ai?: AiProviderRegistry,
    @Optional() @Inject(AiSettingsService) private readonly aiSettings?: AiSettingsService,
  ) {}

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
    enrollmentId: string,
    aiCfg: ResolvedAiConfig,
    now: Date,
    options?: { lockQuota?: boolean; additionalInFlight?: number },
  ): Promise<void> {
    if (!aiCfg.ai_enabled || aiCfg.execution_mode === 'disabled') {
      throw new AppError(503, 'AI_DISABLED');
    }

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

    if (options?.lockQuota) {
      await sql.query("SELECT pg_advisory_xact_lock(hashtext('ai_exam_quota:' || $1))", [actor.id]);
    }

    const isLearnerActor =
      actor.roles.includes('student') && !isAdminWithPermission(actor, 'academics.manage');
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
           (SELECT COUNT(*)::int FROM audit_events WHERE actor_id = $1 AND action IN ('exam.ai_generated', 'exam.attempt_submitted') AND (action = 'exam.ai_generated' OR COALESCE((safe_metadata->>'ai_essay_graded')::boolean, FALSE) = TRUE) AND created_at >= $2::timestamptz)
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
        (paper.author_id === actor.id || paper.visibility === 'library'));
    if (!isStaffAuthor) {
      if (!actor.roles.includes('student')) throw new AppError(403, 'FORBIDDEN');
      if (paper.visibility === 'private' && paper.enrollment_id) {
        await enrollmentFor(sql, actor, paper.enrollment_id, 'read');
      } else if (paper.visibility === 'assigned') {
        const check = await sql.query<{ id: string }>(
          `SELECT ea.id FROM exam_assignments ea
           JOIN enrollments e ON e.id = ea.enrollment_id
           WHERE ea.paper_id = $1 AND e.student_id = $2
           LIMIT 1`,
          [paper.id, actor.id],
        );
        if (!check.rows[0]) throw new AppError(403, 'FORBIDDEN');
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
      recent_attempts: attempts.slice(0, 15).map(toAttemptDto),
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

      const candidatePapers = await this.repo.listPublishedBankPapersForRetrieval(
        tx,
        input.exam_track,
        input.focus_skills,
        input.cefr_level,
      );
      const paperIds = candidatePapers.map((p) => p.id);
      const [questionsByPaper, attachmentsByPaper] = await Promise.all([
        this.repo.listQuestionsForPapers(tx, paperIds),
        this.repo.listAttachmentsForPapers(tx, paperIds),
      ]);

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
            topic_hint: input.topic_hint,
            weak_topics: prep.weakTopics,
            candidates: hydratedCandidates,
            recently_answered_question_ids: prep.recentQuestionIds,
          });

    const retrievedItems = retrieval?.retrieved ?? [];
    const needsGeneration = strategy === 'generate_only' || (retrieval?.missingTotal ?? 1) > 0;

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
              topic_hint: input.topic_hint,
              weak_topics: prep.weakTopics,
              existing_prompts: existingPrompts,
            })
          : buildAiExamPrompt({
              exam_track: input.exam_track,
              cefr_level: input.cefr_level,
              focus_skills: input.focus_skills,
              duration_minutes: input.duration_minutes,
              topic_hint: input.topic_hint,
              weak_topics: prep.weakTopics,
            });
        try {
          const result = await this.ai.generateStructuredJson({
            modelTier: 'deep',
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
    const normalizedQuestions = input.questions
      ? normalizeQuestionInputs(input.questions)
      : undefined;
    const focusSkills = normalizedQuestions
      ? Array.from(new Set<Skill>(normalizedQuestions.map((q) => q.skill)))
      : undefined;
    const totalPoints = normalizedQuestions
      ? normalizedQuestions.reduce((acc, q) => acc + q.points, 0)
      : undefined;

    const existingSnapshot = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const existing = required(await this.repo.findPaper(tx, paperId));
      if (existing.source_type !== 'teacher') throw new AppError(409, 'INVALID_STATE');
      if (!isAdminWithPermission(actor, 'academics.manage') && existing.author_id !== actor.id) {
        throw new AppError(403, 'FORBIDDEN');
      }
      checkVersion(existing.version, input.version);
      return existing;
    });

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
      existingSnapshot.content_r2_key &&
      existingSnapshot.content_r2_key !== stored.r2Key
    ) {
      await this.contentStore.deleteBestEffort(existingSnapshot.content_r2_key);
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
      attempts: hydrated.map(toAttemptDto),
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

    return {
      attempt: toAttemptDto(inserted.attempt),
      paper: toPaperSummaryDto(inserted.paper, [], inserted.assignment),
      questions: selectedQuestions.map((q) => maskQuestionForStudent(q, false)),
      attachments: prep.attachments.map((a) => toAttachmentDto(a, false)),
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
      const inlineQuestions = await this.repo.listPaperQuestions(tx, paper.id);
      const attachments = await this.repo.listAttachmentsForPaper(tx, paper.id);
      return { attempt, paper, inlineQuestions, attachments };
    });

    const attempt = await this.contentStore.hydrateAttempt(raw.attempt);
    const allQuestions = await this.contentStore.readPaperQuestionsOrFallback(
      raw.inlineQuestions,
      raw.paper.content_r2_key,
    );
    const idSet = new Set(attempt.question_ids);
    const questions = idSet.size > 0 ? allQuestions.filter((q) => idSet.has(q.id)) : allQuestions;
    const masked = questions.map((q) => maskQuestionForStudent(q, attempt.submitted_at !== null));
    const canDelete = canManagePaperAttachments(actor, raw.paper);

    return {
      attempt: toAttemptDto(attempt),
      paper: toPaperSummaryDto(raw.paper),
      questions: masked,
      attachments: raw.attachments.map((a) => toAttachmentDto(a, canDelete)),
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
      if (attempt.status !== 'in_progress') throw new AppError(409, 'INVALID_STATE');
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
    const shouldTryAiEssayGrade =
      objectiveResult.needsManualReview &&
      (raw.paper.source_type === 'ai' || raw.paper.source_type === 'bank') &&
      Boolean(this.ai);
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
      let summedEssay = 0;
      let stillNeedsManual = false;
      let gradedEssaysCount = 0;
      for (const q of activeQuestions) {
        if (q.question_type !== 'essay') continue;
        const studentAnswer = (mergedAnswers[q.id] ?? '').trim();
        if (!studentAnswer) {
          finalDetails[q.id] = {
            awarded_points: 0,
            max_points: q.points,
            is_correct: false,
            needs_manual: false,
            comment: 'Học viên để trống câu tự luận.',
          };
          continue;
        }
        let aiGrade: { awarded_points: number; comment: string } | null = null;
        try {
          aiGrade = await this.gradeEssayWithAi(
            actor,
            raw.enrollment.id,
            q,
            studentAnswer,
            gradedEssaysCount,
          );
        } catch (err) {
          if (
            err instanceof AppError &&
            (err.code === 'AI_DISABLED' ||
              err.code === 'AI_CONSENT_REQUIRED' ||
              err.code === 'AI_DAILY_LIMIT')
          ) {
            stillNeedsManual = true;
            break;
          }
          throw err;
        }
        if (aiGrade) {
          gradedEssaysCount += 1;
          const clamped = Math.min(q.points, Math.max(0, roundScore(aiGrade.awarded_points)));
          summedEssay += clamped;
          finalDetails[q.id] = {
            awarded_points: clamped,
            max_points: q.points,
            is_correct: clamped >= q.points * 0.7,
            needs_manual: false,
            comment: aiGrade.comment,
          };
        } else {
          stillNeedsManual = true;
        }
      }
      remainingManual = stillNeedsManual;
      manualScore = stillNeedsManual ? null : roundScore(summedEssay);
      totalScore = roundScore(objectiveResult.autoScore + roundScore(summedEssay));
      percentScore = computePercentScore(totalScore, objectiveResult.maxScore);
      aiEssayGraded = !stillNeedsManual;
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
    try {
      saved = await this.db.transaction(async (tx) => {
        const locked = required(await this.repo.findAttempt(tx, attemptId, true));
        checkVersion(locked.version, hydratedAttempt.version);
        if (locked.status !== 'in_progress') throw new AppError(409, 'INVALID_STATE');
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
          }),
        );
        if (remainingManual && raw.paper.source_type === 'teacher') {
          const teacherRecipient = raw.paper.author_id ?? raw.enrollment.mentor_id;
          await deliverNotification(tx, {
            userId: teacherRecipient,
            dedupeKey: `exam_attempt:${locked.id}:submitted`,
            title: `Bài thi chờ chấm tự luận: ${raw.paper.title}`,
            body: `Học viên đã nộp bài kiểm tra có phần tự luận cần giảng viên chấm điểm.`,
            now: submittedAt,
          });
        }
        await appendAudit(tx, actor, 'exam.attempt_submitted', 'exam_attempt', locked.id, {
          status: finalStatus,
          percent_score: percentScore,
          ai_essay_graded: aiEssayGraded,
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
    return {
      attempt: toAttemptDto({
        ...saved,
        answers: mergedAnswers,
        grading_details: finalDetails,
        teacher_feedback: hydratedAttempt.teacher_feedback,
      }),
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
  ): Promise<{ awarded_points: number; comment: string } | null> {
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
    try {
      const result = await this.ai.generateStructuredJson({
        modelTier: 'fast',
        system:
          'You are an English writing examiner. Grade the student paragraph fairly from 0 to max_points and provide concise actionable feedback in Vietnamese.',
        user: JSON.stringify({
          prompt: question.prompt,
          skill: question.skill,
          rubric_notes: question.explanation,
          structured_rubric: question.rubric
            ? {
                scale: question.rubric.scale,
                min_words: question.rubric.min_words,
                max_words: question.rubric.max_words,
                criteria: question.rubric.criteria,
              }
            : null,
          max_points: question.points,
          student_answer: answer,
        }),
        schemaName: 'fluentduo_essay_grade',
        jsonSchema: {
          type: 'object',
          additionalProperties: false,
          required: ['awarded_points', 'comment'],
          properties: {
            awarded_points: { type: 'number', minimum: 0, maximum: question.points },
            comment: { type: 'string' },
          },
        },
        temperature: 0.2,
        fixtureOutput: () => buildFixtureEssayGrade(question.points, answer),
        validate: (raw) => {
          if (!raw || typeof raw !== 'object') {
            return { ok: false, errorCode: 'AI_INVALID_OUTPUT', reason: 'Must be object' };
          }
          const rec = raw as Record<string, unknown>;
          const pts = typeof rec.awarded_points === 'number' ? rec.awarded_points : NaN;
          const comment = typeof rec.comment === 'string' ? rec.comment.trim() : '';
          if (!Number.isFinite(pts) || pts < 0 || pts > question.points || !comment) {
            return {
              ok: false,
              errorCode: 'AI_INVALID_OUTPUT',
              reason: 'Invalid score or comment',
            };
          }
          return { ok: true, data: { awarded_points: pts, comment } };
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
    try {
      updated = await this.db.transaction(async (tx) => {
        const locked = required(await this.repo.findAttempt(tx, attemptId, true));
        checkVersion(locked.version, hydratedAttempt.version);
        if (locked.status === 'in_progress') throw new AppError(409, 'INVALID_STATE');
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
          }),
        );
        if (!computed.needsTeacherReview) {
          await deliverNotification(tx, {
            userId: locked.student_id,
            dedupeKey: `exam_attempt:${locked.id}:graded:${nextRow.version}`,
            title: `Đã có điểm bài kiểm tra: ${raw.paper.title}`,
            body: `Giảng viên đã chấm xong phần tự luận (${computed.percentScore}%). Vào Thi & Luyện đề để xem nhận xét chi tiết.`,
            now,
          });
        }
        await appendAudit(tx, actor, 'exam.attempt_graded', 'exam_attempt', locked.id, {
          total_score: computed.totalScore,
          percent_score: computed.percentScore,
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
