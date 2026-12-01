import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import {
  isAdminWithAnyPermission,
  requireAnyPermission,
  requireRole,
} from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { AppConfig } from '../../../shared/config/app-config';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
import { Pagination } from '../../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { Idempotency } from '../../../shared/idempotency/idempotency';
import { appendAudit } from '../../audit/audit.public';
import {
  AssignmentContentStore,
  CURRENT_RUBRIC,
  stripSubmissionStorageMeta,
  validateTargetScore,
} from '../../learning/learning.public';
import type {
  AiAppliedPayload,
  AiConsentInput,
  AiConsentView,
  AiJobView,
  CreateAiJobInput,
  DecideAiJobInput,
  ListAiJobsQuery,
  WritingTaskType,
} from '../ai.dto';
import {
  buildSanitizedAiContext,
  computeContextHash,
  hasVisualChartPrompt,
  requiresChartContext,
} from '../domain/context-sanitizer';
import type {
  RawAiContextInput,
  RawGoalEvidenceInput,
  RawPlanSnapshotInput,
} from '../domain/context-sanitizer';
import { AiProviderRegistry } from '../infrastructure/ai-provider';
import { AiRepository } from '../infrastructure/ai.repository';
import { AiSettingsService, appConfigToResolved } from './ai-settings.service';
import type { ResolvedAiConfig } from './ai-settings.service';
import { AiWorkerService } from './ai-worker.service';
import { KnowledgeGraphService } from './knowledge-graph.service';
import { verifySourceFreshness } from './source-freshness';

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

@Injectable()
export class AiService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Pagination) private readonly pagination: Pagination,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(AiRepository) private readonly repo: AiRepository,
    @Inject(AiProviderRegistry) private readonly providers: AiProviderRegistry,
    @Inject(AiWorkerService) private readonly worker: AiWorkerService,
    @Optional() @Inject(AiSettingsService) private readonly settings?: AiSettingsService,
    @Optional()
    @Inject(KnowledgeGraphService)
    private readonly knowledgeGraph?: KnowledgeGraphService,
    @Optional()
    @Inject(AssignmentContentStore)
    private readonly contentStore?: AssignmentContentStore,
  ) {}

  private async effectiveConfig(): Promise<ResolvedAiConfig> {
    return this.settings ? this.settings.getEffective() : appConfigToResolved(this.config);
  }

  async getConsent(actor: Actor, enrollmentId: string): Promise<AiConsentView> {
    const canAdminRead = isAdminWithAnyPermission(
      actor,
      'ai.view',
      'ai.manage',
      'academics.view',
      'academics.manage',
    );
    const canAdminUpdate = isAdminWithAnyPermission(actor, 'ai.manage', 'academics.manage');
    if (!canAdminRead && !actor.roles.includes('student') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const effective = await this.effectiveConfig();
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await this.repo.findEnrollment(tx, enrollmentId);
      if (!enrollment) throw new AppError(404, 'NOT_FOUND');

      const readable =
        canAdminRead ||
        (actor.roles.includes('student') && enrollment.student_id === actor.id) ||
        (actor.roles.includes('teacher') &&
          (enrollment.mentor_id === actor.id ||
            (await this.repo.hasOwnedAssignmentInEnrollment(tx, enrollmentId, actor.id))));
      if (!readable) throw new AppError(404, 'NOT_FOUND');

      const row = await this.repo.findAiConsent(tx, enrollmentId);
      const defaultPolicy = effective.consent_default;
      return {
        enrollment_id: enrollment.id,
        allowed: row ? row.allowed : defaultPolicy === 'allowed',
        explicitly_set: row !== null,
        can_update:
          enrollment.status !== 'closed' &&
          (canAdminUpdate ||
            (actor.roles.includes('student') && enrollment.student_id === actor.id)),
        version: row ? row.version : 0,
        default_policy: defaultPolicy,
        ai_enabled: this.providers.isEnabled(),
        updated_at: row ? row.updated_at : null,
      };
    });
  }

  async setConsent(
    actor: Actor,
    enrollmentId: string,
    input: AiConsentInput,
    idempotencyKey: unknown,
  ): Promise<{ status: number; body: AiConsentView }> {
    const canAdminUpdate = isAdminWithAnyPermission(actor, 'ai.manage', 'academics.manage');
    if (!canAdminUpdate && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const effective = await this.effectiveConfig();
    const result = await this.idem.execute(
      actor,
      `PUT /enrollments/${enrollmentId}/ai-consent`,
      idempotencyKey,
      input,
      async (tx) => {
        const enrollment = await this.repo.findEnrollment(tx, enrollmentId, 'update');
        if (
          !enrollment ||
          (!canAdminUpdate &&
            !(actor.roles.includes('student') && enrollment.student_id === actor.id))
        ) {
          throw new AppError(404, 'NOT_FOUND');
        }
        if (enrollment.status === 'closed') {
          throw new AppError(409, 'ENROLLMENT_CLOSED');
        }

        const existing = await this.repo.findAiConsent(tx, enrollmentId, 'update');
        const currentVersion = existing ? existing.version : 0;
        checkVersion(currentVersion, input.version);

        const now = this.clock.now();
        const saved = await this.repo.upsertAiConsent(tx, {
          enrollment_id: enrollment.id,
          student_id: enrollment.student_id,
          allowed: input.allowed,
          updated_by: actor.id,
          updated_at: now,
        });

        const staleJobsCount = input.allowed
          ? 0
          : await this.repo.markUndecidedJobsStaleForEnrollment(
              tx,
              enrollment.id,
              'Học viên đã tắt quyền đồng thuận sử dụng AI cho hồ sơ này.',
            );

        if (!input.allowed) {
          await this.repo.failPendingPracticeWorkForEnrollment(
            tx,
            enrollment.id,
            'AI_CONSENT_REQUIRED',
            now,
          );
        }

        await appendAudit(tx, actor, 'ai.consent.updated', 'enrollment', enrollment.id, {
          allowed: saved.allowed,
          previous_version: currentVersion,
          version: saved.version,
          stale_jobs_count: staleJobsCount,
        });

        const body: AiConsentView = {
          enrollment_id: enrollment.id,
          allowed: saved.allowed,
          explicitly_set: true,
          can_update: true,
          version: saved.version,
          default_policy: effective.consent_default,
          ai_enabled: this.providers.isEnabled(),
          updated_at: saved.updated_at,
        };
        return { status: 200, body };
      },
      async (tx) => {
        if (!canAdminUpdate && !actor.roles.includes('student')) {
          throw new AppError(403, 'FORBIDDEN');
        }
        const enrollment = await this.repo.findEnrollment(tx, enrollmentId);
        if (
          !enrollment ||
          (!canAdminUpdate &&
            !(actor.roles.includes('student') && enrollment.student_id === actor.id))
        ) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );

    return {
      status: result.status,
      body: result.body as AiConsentView,
    };
  }

  private async authorizeJobRead(
    actor: Actor,
    job: AiJobView,
    sql: SqlClient = this.db,
  ): Promise<void> {
    if (isAdminWithAnyPermission(actor, 'ai.view', 'ai.manage')) return;
    const enrollment = await this.repo.findEnrollment(sql, job.enrollment_id);
    if (!enrollment || enrollment.student_id === actor.id) throw new AppError(404, 'NOT_FOUND');
    if (enrollment.mentor_id === actor.id) return;
    if (job.task_kind === 'writing_review' && job.input_payload.assignment) {
      const assignment = await this.repo.findAssignment(sql, job.input_payload.assignment.id);
      if (assignment && assignment.teacher_id === actor.id) return;
    }
    throw new AppError(404, 'NOT_FOUND');
  }

  async createJob(
    actor: Actor,
    input: CreateAiJobInput,
    idempotencyKey: unknown,
  ): Promise<{ status: number; body: AiJobView }> {
    requireRole(actor, 'teacher');
    const effective = await this.effectiveConfig();
    if (!this.providers.isEnabled()) {
      throw new AppError(503, 'AI_DISABLED');
    }

    let createdJobIdToEnqueue: string | null = null;

    const result = await this.idem.execute(
      actor,
      'POST /ai-jobs',
      idempotencyKey,
      input,
      async (tx) => {
        let enrollmentId: string;
        let mentorId: string;
        let studentTarget = '';
        let rubricVersion: string;
        let writingTaskType: WritingTaskType | null = null;
        let planSnapshot: RawPlanSnapshotInput | null = null;
        let goalEvidence: RawGoalEvidenceInput[] = [];
        let assignmentInput: RawAiContextInput['assignment'] = null;
        let submissionInput: RawAiContextInput['submission'] = null;
        let focusSkill: RawAiContextInput['focus_skill'] = null;

        if (input.task_kind === 'writing_review') {
          const assignment = required(
            await this.repo.findAssignment(
              tx,
              input.assignment_id,
              null,
              input.chart_context ?? null,
              'share',
            ),
          );
          const enrollment = required(
            await this.repo.findEnrollment(tx, assignment.enrollment_id, 'share'),
          );
          if (
            enrollment.student_id === actor.id ||
            (enrollment.mentor_id !== actor.id && assignment.teacher_id !== actor.id)
          ) {
            throw new AppError(404, 'NOT_FOUND');
          }
          if (input.enrollment_id && input.enrollment_id !== assignment.enrollment_id) {
            throw new AppError(422, 'ASSIGNMENT_ENROLLMENT_MISMATCH');
          }
          if (enrollment.status === 'closed') {
            throw new AppError(409, 'ENROLLMENT_CLOSED');
          }
          if (assignment.focus_skill && assignment.focus_skill !== 'writing') {
            throw new AppError(
              422,
              'INVALID_RUBRIC_TASK_COMBINATION',
              'AI writing review is only available for writing or general assignments',
            );
          }

          const submission = await this.repo.findSubmissionForAssignment(
            tx,
            assignment.id,
            enrollment.mentor_id,
            'share',
          );
          if (!submission) {
            throw new AppError(409, 'SUBMISSION_REQUIRED');
          }
          if (input.submission_id && input.submission_id !== submission.id) {
            throw new AppError(422, 'SUBMISSION_ASSIGNMENT_MISMATCH');
          }
          if (submission.reviewed_at !== null) {
            throw new AppError(409, 'SUBMISSION_ALREADY_REVIEWED');
          }

          const hydratedInstructions = this.contentStore
            ? await this.contentStore.readTextOrFallback(
                assignment.instructions,
                assignment.content_r2_key,
              )
            : assignment.instructions;
          const hydratedAnswerText = this.contentStore
            ? await this.contentStore.readTextOrFallback(
                submission.answer_text,
                submission.content_r2_key,
              )
            : submission.answer_text;

          if (input.rubric_version === 'ielts-academic-v1') {
            if (input.writing_task_type === 'general_writing') {
              throw new AppError(422, 'INVALID_RUBRIC_TASK_COMBINATION');
            }
            writingTaskType =
              input.writing_task_type ??
              (hasVisualChartPrompt(assignment.title, hydratedInstructions)
                ? 'ielts_writing_task1'
                : 'ielts_writing_task2');
            rubricVersion = 'ielts-academic-v1';
          } else if (input.rubric_version === 'general-comm-v1') {
            if (input.writing_task_type && input.writing_task_type !== 'general_writing') {
              throw new AppError(422, 'INVALID_RUBRIC_TASK_COMBINATION');
            }
            writingTaskType = 'general_writing';
            rubricVersion = 'general-comm-v1';
          } else if (input.rubric_version) {
            writingTaskType = input.writing_task_type ?? 'general_writing';
            rubricVersion = input.rubric_version;
          } else {
            writingTaskType = input.writing_task_type ?? 'general_writing';
            rubricVersion = writingTaskType.startsWith('ielts_writing_')
              ? 'ielts-academic-v1'
              : 'general-comm-v1';
          }

          if (
            requiresChartContext({
              title: assignment.title,
              instructions: hydratedInstructions,
              writing_task_type: writingTaskType,
            }) &&
            (!input.chart_context || input.chart_context.trim().length === 0)
          ) {
            throw new AppError(422, 'INSUFFICIENT_TASK_CONTEXT');
          }

          enrollmentId = enrollment.id;
          mentorId = enrollment.mentor_id;
          studentTarget = enrollment.target_description;
          assignmentInput = {
            id: assignment.id,
            title: assignment.title,
            instructions: hydratedInstructions,
            writing_task_type: writingTaskType,
            chart_context: input.chart_context ?? null,
          };
          submissionInput = {
            id: submission.id,
            attempt_no: submission.attempt_no,
            version: submission.version,
            answer_text: hydratedAnswerText,
            reviewed_at: submission.reviewed_at,
            mentor_id: submission.mentor_id,
          };
          focusSkill = 'writing';

          const publishedPlan = await this.repo.findPlan(tx, enrollmentId, undefined, 'share');
          if (publishedPlan) {
            planSnapshot = await this.repo.loadPlanSnapshot(tx, publishedPlan);
            goalEvidence = await this.repo.listGoalEvidenceExcerpts(tx, publishedPlan.id);
          }
        } else if (input.task_kind === 'assignment_suggestion') {
          const enrollment = required(
            await this.repo.findEnrollment(tx, input.enrollment_id, 'share'),
          );
          if (enrollment.mentor_id !== actor.id || enrollment.student_id === actor.id) {
            throw new AppError(404, 'NOT_FOUND');
          }
          if (enrollment.status === 'closed') {
            throw new AppError(409, 'ENROLLMENT_CLOSED');
          }
          if (
            input.lesson_id &&
            !(await this.repo.verifyLessonInEnrollment(tx, enrollment.id, input.lesson_id))
          ) {
            throw new AppError(422, 'LESSON_ENROLLMENT_MISMATCH');
          }
          enrollmentId = enrollment.id;
          mentorId = enrollment.mentor_id;
          studentTarget = enrollment.target_description;
          focusSkill = input.focus_skill ?? null;
          writingTaskType = input.writing_task_type ?? null;
          rubricVersion =
            input.rubric_version ??
            (await this.repo.latestAssessmentRubricVersion(tx, enrollment.id)) ??
            'general-comm-v1';

          const publishedPlan = await this.repo.findPlan(tx, enrollmentId, undefined, 'share');
          if (publishedPlan) {
            planSnapshot = await this.repo.loadPlanSnapshot(tx, publishedPlan);
            goalEvidence = await this.repo.listGoalEvidenceExcerpts(tx, publishedPlan.id);
          }
        } else {
          const enrollment = required(
            await this.repo.findEnrollment(tx, input.enrollment_id, 'share'),
          );
          if (enrollment.mentor_id !== actor.id || enrollment.student_id === actor.id) {
            throw new AppError(404, 'NOT_FOUND');
          }
          if (enrollment.status === 'closed') {
            throw new AppError(409, 'ENROLLMENT_CLOSED');
          }
          const plan = await this.repo.findPlan(tx, enrollment.id, input.plan_id, 'share');
          if (!plan) {
            throw new AppError(409, 'PLAN_NOT_CURRENT');
          }
          if (plan.status !== 'published') {
            throw new AppError(409, 'PLAN_NOT_CURRENT');
          }
          enrollmentId = enrollment.id;
          mentorId = enrollment.mentor_id;
          studentTarget = enrollment.target_description;
          rubricVersion =
            input.rubric_version ??
            (await this.repo.latestAssessmentRubricVersion(tx, enrollment.id)) ??
            'general-comm-v1';
          planSnapshot = await this.repo.loadPlanSnapshot(tx, plan);
          goalEvidence = await this.repo.listGoalEvidenceExcerpts(tx, plan.id);
        }

        const consentRow = await this.repo.findAiConsent(tx, enrollmentId, 'share');
        const consentAllowed = consentRow
          ? consentRow.allowed
          : effective.consent_default === 'allowed';
        if (!consentAllowed) {
          throw new AppError(409, 'AI_CONSENT_REQUIRED');
        }
        const consentVersion = consentRow ? consentRow.version : 0;

        const rubric = await this.repo.findRubric(tx, rubricVersion, true);
        if (!rubric) {
          throw new AppError(422, 'UNKNOWN_RUBRIC');
        }
        const criteria =
          input.task_kind === 'writing_review'
            ? rubric.version === 'internal-v1'
              ? []
              : await this.repo.listRubricCriteria(tx, rubric.version, 'writing', writingTaskType)
            : await this.repo.listRubricCriteria(tx, rubric.version, focusSkill, null);

        const knowledgeGraphSnapshot =
          input.task_kind === 'assignment_suggestion' ||
          input.task_kind === 'plan_adaptation_suggestion'
            ? await this.knowledgeGraph?.loadAiSnapshot(tx, enrollmentId, this.clock.now())
            : null;

        const sanitizedContext = buildSanitizedAiContext(
          {
            task_kind: input.task_kind,
            enrollment_id: enrollmentId,
            mentor_id: mentorId,
            rubric,
            rubric_criteria: criteria,
            student_target_description: studentTarget,
            plan_snapshot: planSnapshot,
            goal_evidence_excerpts: goalEvidence,
            assignment: assignmentInput,
            submission: submissionInput,
            focus_skill: focusSkill,
            teacher_guidance: input.teacher_guidance ?? null,
            consent_version: consentVersion,
            knowledge_graph_snapshot: knowledgeGraphSnapshot ?? null,
          },
          effective.max_input_chars,
        );
        const contextHash = computeContextHash(input.task_kind, sanitizedContext);

        await this.repo.lockTeacherQuotaScope(tx, actor.id);

        const existingActive = await this.repo.findActiveJobByHash(
          tx,
          enrollmentId,
          input.task_kind,
          contextHash,
        );
        if (existingActive) {
          if (existingActive.requested_by !== actor.id) {
            throw new AppError(409, 'AI_JOB_ALREADY_ACTIVE');
          }
          return { status: 200, body: existingActive };
        }

        const usedToday = await this.repo.countUserJobsSince(
          tx,
          actor.id,
          startOfVnDayIso(this.clock.now()),
        );
        if (usedToday >= effective.daily_user_limit) {
          throw new AppError(429, 'AI_QUOTA_EXCEEDED');
        }

        const adapter = this.providers.resolveAdapter();
        const providerName = adapter?.provider ?? effective.provider;
        const modelName = adapter?.model ?? effective.model;

        const inserted = await this.repo.insertOrGetActiveJob(tx, {
          id: randomUUID(),
          enrollment_id: enrollmentId,
          requested_by: actor.id,
          task_kind: input.task_kind,
          context_hash: contextHash,
          provider: providerName,
          model: modelName,
          input_payload: sanitizedContext,
        });

        if (!inserted.created) {
          if (inserted.job.requested_by !== actor.id) {
            throw new AppError(409, 'AI_JOB_ALREADY_ACTIVE');
          }
          return { status: 200, body: inserted.job };
        }

        createdJobIdToEnqueue = inserted.job.id;
        return { status: 201, body: inserted.job };
      },
      async (tx) => {
        requireRole(actor, 'teacher');
        if (input.task_kind === 'writing_review') {
          const assignment = required(await this.repo.findAssignment(tx, input.assignment_id));
          const enrollment = required(await this.repo.findEnrollment(tx, assignment.enrollment_id));
          if (
            enrollment.student_id === actor.id ||
            (enrollment.mentor_id !== actor.id && assignment.teacher_id !== actor.id)
          ) {
            throw new AppError(404, 'NOT_FOUND');
          }
        } else {
          const enrollment = required(await this.repo.findEnrollment(tx, input.enrollment_id));
          if (enrollment.mentor_id !== actor.id || enrollment.student_id === actor.id) {
            throw new AppError(404, 'NOT_FOUND');
          }
        }
      },
    );

    if (createdJobIdToEnqueue) {
      this.worker.enqueue(createdJobIdToEnqueue);
    }

    return {
      status: result.status,
      body: result.body as AiJobView,
    };
  }

  async listJobs(actor: Actor, query: ListAiJobsQuery) {
    if (query.role) {
      requireRole(actor, query.role);
      if (query.role === 'admin') {
        requireAnyPermission(actor, 'ai.view', 'ai.manage');
      }
      actor = { ...actor, roles: [query.role] };
    }
    const admin = isAdminWithAnyPermission(actor, 'ai.view', 'ai.manage');
    if (!admin && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    await this.effectiveConfig();
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');

      if (query.enrollment_id) {
        const enrollment = await this.repo.findEnrollment(tx, query.enrollment_id);
        if (!enrollment) throw new AppError(404, 'NOT_FOUND');
        const allowed =
          admin ||
          (enrollment.student_id !== actor.id &&
            (enrollment.mentor_id === actor.id ||
              (await this.repo.hasOwnedAssignmentInEnrollment(tx, query.enrollment_id, actor.id))));
        if (!allowed) throw new AppError(404, 'NOT_FOUND');
      }

      if (query.assignment_id) {
        const assignment = await this.repo.findAssignment(tx, query.assignment_id);
        if (!assignment) throw new AppError(404, 'NOT_FOUND');
        if (query.enrollment_id && assignment.enrollment_id !== query.enrollment_id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        if (!admin) {
          const enrollment = await this.repo.findEnrollment(tx, assignment.enrollment_id);
          if (
            !enrollment ||
            enrollment.student_id === actor.id ||
            (enrollment.mentor_id !== actor.id && assignment.teacher_id !== actor.id)
          ) {
            throw new AppError(404, 'NOT_FOUND');
          }
        }
      }

      const scope = JSON.stringify([
        'ai-jobs',
        actor.id,
        admin,
        query.enrollment_id ?? null,
        query.assignment_id ?? null,
        query.task_kind ?? null,
        query.status ?? null,
      ]);
      const after = this.pagination.read(query.cursor, scope);
      const rows = await this.repo.listJobs(
        tx,
        {
          actor_id: actor.id,
          admin,
          enrollment_id: query.enrollment_id,
          assignment_id: query.assignment_id,
          task_kind: query.task_kind,
          status: query.status,
        },
        query.limit + 1,
        after,
      );
      const page = this.pagination.page(rows, query.limit, scope);
      const usedToday = await this.repo.countUserJobsSince(
        tx,
        actor.id,
        startOfVnDayIso(this.clock.now()),
      );
      return {
        ...page,
        ...this.providers.modeSummary(),
        used_today: usedToday,
      };
    });
  }

  async getJob(actor: Actor, jobId: string): Promise<AiJobView> {
    if (
      !isAdminWithAnyPermission(actor, 'ai.view', 'ai.manage') &&
      !actor.roles.includes('teacher')
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const job = required(await this.repo.findJob(tx, jobId));
      await this.authorizeJobRead(actor, job, tx);
      return job;
    });
  }

  async decideJob(actor: Actor, jobId: string, input: DecideAiJobInput, idempotencyKey: unknown) {
    requireRole(actor, 'teacher');

    try {
      return await this.idem.execute(
        actor,
        `POST /ai-jobs/${jobId}/decisions`,
        idempotencyKey,
        input,
        async (tx) => {
          // Lock enrollments -> ai_consents -> ai_jobs in canonical parent-to-child order
          // so concurrent consent revocation cannot AB-BA deadlock with proposal decisions.
          const jobRef = required(await this.repo.findJob(tx, jobId, false));
          const enrollment = required(
            await this.repo.findEnrollment(tx, jobRef.enrollment_id, 'update'),
          );
          await this.repo.findAiConsent(tx, enrollment.id, 'update');
          const job = required(await this.repo.findJob(tx, jobId, true));

          const isMentor = enrollment.mentor_id === actor.id && enrollment.student_id !== actor.id;
          if (job.task_kind === 'writing_review') {
            const assignmentId = job.input_payload.assignment?.id;
            const assignment = assignmentId
              ? await this.repo.findAssignment(tx, assignmentId, null, null, 'update')
              : null;
            if (
              !assignment ||
              enrollment.student_id === actor.id ||
              (!isMentor && assignment.teacher_id !== actor.id)
            ) {
              throw new AppError(404, 'NOT_FOUND');
            }
          } else if (!isMentor) {
            throw new AppError(404, 'NOT_FOUND');
          }

          if (await this.repo.findDecisionByJobId(tx, job.id)) {
            throw new AppError(409, 'AI_DECISION_ALREADY_RECORDED');
          }
          if (job.status === 'stale') {
            throw new AppError(
              409,
              job.error_code === 'AI_CONSENT_REQUIRED' ? 'AI_CONSENT_REQUIRED' : 'STALE_AI_SOURCE',
            );
          }
          if (job.status !== 'succeeded' || !job.output_payload) {
            throw new AppError(409, 'AI_JOB_NOT_READY');
          }

          const consentDefault = this.settings
            ? await this.settings.resolveConsentDefault(tx)
            : this.config.env.AI_CONSENT_DEFAULT;
          const freshness = await verifySourceFreshness(
            tx,
            this.repo,
            job.input_payload,
            'update',
            consentDefault,
          );
          if (!freshness.fresh) {
            throw new AppError(409, freshness.code ?? 'STALE_AI_SOURCE');
          }

          const now = this.clock.now();

          if (input.decision === 'rejected') {
            const reason = input.reason.trim();
            const decision = await this.repo.insertDecision(tx, {
              job_id: job.id,
              decided_by: actor.id,
              decision: 'rejected',
              target_entity_type: null,
              target_entity_id: null,
              applied_payload: null,
              reason,
              created_at: now,
            });
            await appendAudit(tx, actor, 'ai_proposal.decided', 'ai_job', job.id, {
              status: 'rejected',
              reason,
            });
            const updatedJob = required(await this.repo.findJob(tx, job.id));
            return {
              status: 200,
              body: {
                job: updatedJob,
                decision,
                target_entity_type: null,
                target_entity_id: null,
                created_assignment: null,
                created_plan: null,
                reviewed_submission: null,
              },
            };
          }

          const output = job.output_payload;
          if (output.task_kind === 'assignment_suggestion') {
            if (input.plan_edits || input.writing_review_edits) {
              throw new AppError(422, 'VALIDATION_FAILED');
            }
            if (input.decision === 'accepted_with_edits' && !input.assignment_edits) {
              throw new AppError(422, 'VALIDATION_FAILED');
            }

            const title = input.assignment_edits?.title ?? output.title;
            const instructions = input.assignment_edits?.instructions ?? output.instructions;
            const dueAt = input.assignment_edits?.due_at
              ? new Date(input.assignment_edits.due_at)
              : input.due_at
                ? new Date(input.due_at)
                : new Date(now.getTime() + output.suggested_due_days * 86_400_000);
            if (!Number.isFinite(dueAt.getTime()) || dueAt.getTime() <= now.getTime()) {
              throw new AppError(422, 'INVALID_DEADLINE');
            }
            const lessonId = input.assignment_edits?.lesson_id ?? null;
            if (
              lessonId &&
              !(await this.repo.verifyLessonInEnrollment(tx, job.enrollment_id, lessonId))
            ) {
              throw new AppError(422, 'LESSON_ENROLLMENT_MISMATCH');
            }
            const requestedGoalIds =
              input.assignment_edits?.linked_goal_item_ids ?? output.linked_goal_item_ids;
            const uniqueGoalIds = [...new Set(requestedGoalIds)];
            if (uniqueGoalIds.length > 0) {
              const validGoalIds = await this.repo.filterPublishedGoalItemIds(
                tx,
                job.enrollment_id,
                uniqueGoalIds,
              );
              if (validGoalIds.length !== uniqueGoalIds.length) {
                throw new AppError(422, 'GOAL_NOT_CURRENT');
              }
            }

            const assignmentId = randomUUID();
            const prepared = this.contentStore
              ? await this.contentStore.prepareAssignmentInstructions(assignmentId, instructions)
              : { inlineText: instructions, r2Key: null, sha256: null };

            try {
              const rawCreated = await this.repo.createAssignmentFromProposal(tx, {
                id: assignmentId,
                enrollment_id: job.enrollment_id,
                teacher_id: actor.id,
                focus_skill: output.skill,
                title,
                instructions: prepared.inlineText,
                content_r2_key: prepared.r2Key,
                content_sha256: prepared.sha256,
                due_at: dueAt,
                lesson_id: lessonId,
                linked_goal_item_ids: uniqueGoalIds,
                now,
              });
              const createdAssignment = { ...rawCreated, instructions };
              await appendAudit(
                tx,
                actor,
                'assignment.created',
                'assignment',
                createdAssignment.id,
                {
                  version: 1,
                },
              );

              const appliedPayload: AiAppliedPayload = {
                title: createdAssignment.title,
                instructions: createdAssignment.instructions,
                due_at: createdAssignment.due_at,
                lesson_id: createdAssignment.lesson_id,
                linked_goal_item_ids: uniqueGoalIds,
              };
              const reason = input.reason.trim();
              const decision = await this.repo.insertDecision(tx, {
                job_id: job.id,
                decided_by: actor.id,
                decision: input.decision,
                target_entity_type: 'assignment',
                target_entity_id: createdAssignment.id,
                applied_payload: appliedPayload,
                reason,
                created_at: now,
              });
              await appendAudit(tx, actor, 'ai_proposal.decided', 'ai_job', job.id, {
                status: input.decision,
                ...(reason ? { reason } : {}),
              });
              const updatedJob = required(await this.repo.findJob(tx, job.id));
              return {
                status: 200,
                body: {
                  job: updatedJob,
                  decision,
                  target_entity_type: 'assignment',
                  target_entity_id: createdAssignment.id,
                  created_assignment: createdAssignment,
                  created_plan: null,
                  reviewed_submission: null,
                },
              };
            } catch (error) {
              await this.contentStore?.cleanupKeys([prepared.r2Key]);
              throw error;
            }
          }

          if (output.task_kind === 'plan_adaptation_suggestion') {
            if (input.assignment_edits || input.writing_review_edits) {
              throw new AppError(422, 'VALIDATION_FAILED');
            }
            if (input.decision === 'accepted_with_edits' && !input.plan_edits) {
              throw new AppError(422, 'VALIDATION_FAILED');
            }

            const goal = input.plan_edits?.goal ?? output.goal;
            const items = (input.plan_edits?.items ?? output.items).map((item) => ({
              source_item_id: item.source_item_id,
              skill: item.skill,
              objective: item.objective,
              target_score: item.target_score,
              target_date: item.target_date,
              goal_requirement: item.goal_requirement ?? null,
            }));

            const activeScaleVersion =
              (await this.repo.latestAssessmentRubricVersion(tx, job.enrollment_id)) ??
              CURRENT_RUBRIC;
            const activeRubric = await this.repo.findRubric(tx, activeScaleVersion, true);
            const targetScoreScale = activeRubric ?? { scale_min: 0, scale_max: 100, step: 0.01 };
            for (const item of items) {
              validateTargetScore(item.target_score, targetScoreScale);
            }

            const createdPlan = await this.repo.createDraftPlanFromProposal(tx, {
              enrollment_id: job.enrollment_id,
              author_id: actor.id,
              goal,
              items,
            });
            if (!createdPlan) {
              throw new AppError(422, 'INVALID_GOAL_SOURCE');
            }
            await appendAudit(tx, actor, 'learning_plan.adapted', 'learning_plan', createdPlan.id, {
              source_plan_id: output.base_plan_id,
              reason: (input.reason.trim() || output.summary_rationale).slice(0, 2000),
              version: 1,
              revision: createdPlan.revision,
            });

            const appliedPayload: AiAppliedPayload = {
              goal: createdPlan.goal,
              revision: createdPlan.revision,
              items: items.map((item) => ({
                source_item_id: item.source_item_id,
                skill: item.skill,
                objective: item.objective,
                target_score: item.target_score,
                target_date: item.target_date,
                goal_requirement: item.goal_requirement,
              })),
            };
            const reason = input.reason.trim();
            const decision = await this.repo.insertDecision(tx, {
              job_id: job.id,
              decided_by: actor.id,
              decision: input.decision,
              target_entity_type: 'learning_plan',
              target_entity_id: createdPlan.id,
              applied_payload: appliedPayload,
              reason,
              created_at: now,
            });
            await appendAudit(tx, actor, 'ai_proposal.decided', 'ai_job', job.id, {
              status: input.decision,
              ...(reason ? { reason } : {}),
            });
            const updatedJob = required(await this.repo.findJob(tx, job.id));
            return {
              status: 200,
              body: {
                job: updatedJob,
                decision,
                target_entity_type: 'learning_plan',
                target_entity_id: createdPlan.id,
                created_assignment: null,
                created_plan: createdPlan,
                reviewed_submission: null,
              },
            };
          }

          if (input.assignment_edits || input.plan_edits) {
            throw new AppError(422, 'VALIDATION_FAILED');
          }
          if (input.decision === 'accepted_with_edits' && !input.writing_review_edits) {
            throw new AppError(422, 'VALIDATION_FAILED');
          }

          const submissionId = job.input_payload.source_snapshot.submission_id;
          if (!submissionId) {
            throw new AppError(409, 'STALE_AI_SOURCE');
          }
          const priorSubmission = required(
            await this.repo.findSubmissionById(tx, submissionId, enrollment.mentor_id),
          );
          const finalScore = input.writing_review_edits?.score ?? output.suggested_score;
          const finalFeedback = input.writing_review_edits?.feedback ?? output.suggested_feedback;
          const prepared = this.contentStore
            ? await this.contentStore.prepareSubmissionFeedback(
                priorSubmission.assignment_id,
                submissionId,
                finalFeedback,
              )
            : { inlineText: finalFeedback, r2Key: null, sha256: null };

          try {
            const rawReviewed = await this.repo.reviewSubmissionFromProposal(tx, {
              submission_id: submissionId,
              reviewer_id: actor.id,
              score: finalScore,
              feedback: prepared.inlineText,
              feedback_r2_key: prepared.r2Key,
              now,
            });
            const reviewedSubmission = this.contentStore
              ? await this.contentStore.hydrateSubmission({
                  ...rawReviewed,
                  feedback: finalFeedback,
                  feedback_r2_key: null,
                })
              : { ...stripSubmissionStorageMeta(rawReviewed), feedback: finalFeedback };
            await appendAudit(
              tx,
              actor,
              'submission.reviewed',
              'submission',
              reviewedSubmission.id,
              {
                previous_version: priorSubmission.version,
                version: reviewedSubmission.version,
                previous_score: priorSubmission.score,
                new_score: finalScore,
              },
            );

            const appliedPayload: AiAppliedPayload = {
              score: finalScore,
              feedback: finalFeedback,
              band_score: output.band_score,
              rubric_version: output.rubric_version,
            };
            const reason = input.reason.trim();
            const decision = await this.repo.insertDecision(tx, {
              job_id: job.id,
              decided_by: actor.id,
              decision: input.decision,
              target_entity_type: 'submission',
              target_entity_id: reviewedSubmission.id,
              applied_payload: appliedPayload,
              reason,
              created_at: now,
            });
            await appendAudit(tx, actor, 'ai_proposal.decided', 'ai_job', job.id, {
              status: input.decision,
              ...(reason ? { reason } : {}),
            });
            const updatedJob = required(await this.repo.findJob(tx, job.id));
            return {
              status: 200,
              body: {
                job: updatedJob,
                decision,
                target_entity_type: 'submission',
                target_entity_id: reviewedSubmission.id,
                created_assignment: null,
                created_plan: null,
                reviewed_submission: reviewedSubmission,
              },
            };
          } catch (error) {
            await this.contentStore?.cleanupKeys([prepared.r2Key]);
            throw error;
          }
        },
        async (tx) => {
          requireRole(actor, 'teacher');
          const job = required(await this.repo.findJob(tx, jobId));
          const enrollment = required(await this.repo.findEnrollment(tx, job.enrollment_id));
          const isMentor = enrollment.mentor_id === actor.id && enrollment.student_id !== actor.id;
          if (job.task_kind === 'writing_review') {
            const assignmentId = job.input_payload.assignment?.id;
            const assignment = assignmentId
              ? await this.repo.findAssignment(tx, assignmentId)
              : null;
            if (
              !assignment ||
              enrollment.student_id === actor.id ||
              (!isMentor && assignment.teacher_id !== actor.id)
            ) {
              throw new AppError(404, 'NOT_FOUND');
            }
          } else if (!isMentor) {
            throw new AppError(404, 'NOT_FOUND');
          }
        },
      );
    } catch (error) {
      if (
        error instanceof AppError &&
        (error.code === 'STALE_AI_SOURCE' || error.code === 'AI_CONSENT_REQUIRED')
      ) {
        await this.db.transaction(async (tx) => {
          await this.repo.markStale(
            tx,
            jobId,
            ['succeeded'],
            error.code === 'AI_CONSENT_REQUIRED'
              ? 'Học viên chưa cấp hoặc đã tắt quyền đồng thuận sử dụng AI cho hồ sơ này.'
              : undefined,
            undefined,
            error.code,
          );
        });
      }
      throw error;
    }
  }
}
