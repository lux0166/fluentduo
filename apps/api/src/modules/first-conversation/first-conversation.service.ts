import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { requireRole } from '../../shared/authorization/actor';
import { admitsPlacement } from './placement-start.policy';
import { AppConfig } from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import type { SqlClient, Transaction } from '../../shared/database/database';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { PLACEHOLDER_STUDENT_MOTIVATIONS } from '../admissions/admissions.schemas';
import { enqueuePlacement, workerEnabled } from './placement-queue';
import { AiPlacementGeneratorService } from './ai-assessment.generator';
import { applyQuickEvidence, type QuickEvidence } from './assessment.policy';
import { FirstConversationAssessmentService } from './assessment.service';
import {
  buildDeterministicAiProfileSummary,
  buildFirstConversationProposal,
  findConversationScenario,
  getConversationGuidance,
} from './first-conversation.policy';
import {
  deriveStudentProfileSyncFromOnboarding,
  syncStudentProfileFromOnboarding,
} from './profile-sync.policy';
import {
  aiProfileSummarySchema,
  conversationCapacity,
  PCE_STAGE1_TRIGGER,
} from './first-conversation.schemas';
import type {
  AiProfileSummary,
  ConversationAnswers,
  ConversationProposal,
  ConversationStep,
  FirstConversationInput,
  FirstConversationOutput,
  OnboardingAssessmentMode,
  Stage1FrameworkTrigger,
} from './first-conversation.schemas';

export { PCE_STAGE1_TRIGGER, type Stage1FrameworkTrigger };

type SessionRow = {
  step: ConversationStep;
  offer_pending: boolean;
  answers: ConversationAnswers;
  proposal: ConversationProposal | null;
  version: number;
  goal_hint: string | null;
  assessment_consent: boolean;
  active_attempt_id?: string | null;
  has_placement_attempt: boolean;
  assessment_mode?: OnboardingAssessmentMode;
  policy_skip_reason?: string | null;
  ai_profile_summary?: AiProfileSummary | null;
  stage1_framework_id?: string | null;
  stage1_framework_provenance?: 'ai_live' | 'deterministic_fallback' | null;
};

const nextStep = {
  goal: 'scenario',
  scenario: 'time',
  time: 'portrait',
  deadline: 'barrier',
  barrier: 'portrait',
} as const;
const previousStep: Partial<Record<ConversationStep, ConversationStep>> = {
  scenario: 'goal',
  time: 'scenario',
  deadline: 'time',
  barrier: 'deadline',
  portrait: 'time',
};

type Answer = Extract<FirstConversationInput, { action: 'answer' }>['answer'];
type Draft = NonNullable<Extract<FirstConversationInput, { action: 'defer' }>['draft']>;

function updateAnswer(answers: ConversationAnswers, answer: Answer | Draft): ConversationAnswers {
  switch (answer.step) {
    case 'goal':
      return {
        ...answers,
        goal: answer.goal,
        target_band: answer.target_band,
        ...(answers.goal !== answer.goal && answers.scenario_choice && { scenario_choice: null }),
      };
    case 'scenario': {
      const choice = answer.scenario_choice;
      if (
        choice &&
        choice !== 'other' &&
        (!answers.goal || !findConversationScenario(answers.goal, choice))
      ) {
        throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
          { path: ['answer', 'scenario_choice'], code: 'INVALID_VALUE' },
        ]);
      }
      return {
        ...answers,
        scenario: answer.scenario,
        ...(choice !== undefined && { scenario_choice: choice }),
      };
    }
    case 'time':
      return { ...answers, capacity: answer.capacity };
    case 'deadline':
      return { ...answers, deadline: answer.deadline };
    case 'barrier':
      return { ...answers, barrier: answer.barrier };
  }
}

function mergeAnswer(row: SessionRow, answer: Answer | Draft | undefined): ConversationAnswers {
  if (!answer) return row.answers;
  if (row.step !== answer.step) throw new AppError(409, 'INVALID_STATE');
  return updateAnswer(row.answers, answer);
}

function normalizeAiProfileSummary(raw: unknown): AiProfileSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = aiProfileSummarySchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function transition(row: SessionRow, input: FirstConversationInput, evidence?: QuickEvidence) {
  const assessmentMode: OnboardingAssessmentMode = row.assessment_mode ?? 'full';
  const policySkipReason = row.policy_skip_reason ?? null;
  const aiProfileSummary = normalizeAiProfileSummary(row.ai_profile_summary);
  const baseRow = {
    ...row,
    assessment_mode: assessmentMode,
    policy_skip_reason: policySkipReason,
    ai_profile_summary: aiProfileSummary,
  };

  if (row.step === 'completed' && input.action !== 'refresh_proposal')
    throw new AppError(409, 'INVALID_STATE');
  switch (input.action) {
    case 'answer':
      return {
        ...baseRow,
        step:
          input.answer.step === 'time' && input.include_context
            ? ('deadline' as const)
            : nextStep[input.answer.step],
        answers: mergeAnswer(row, input.answer),
      };
    case 'back': {
      const step = previousStep[row.step];
      if (!step) throw new AppError(409, 'INVALID_STATE');
      return { ...baseRow, step, answers: mergeAnswer(row, input.draft) };
    }
    case 'defer':
      return { ...baseRow, answers: mergeAnswer(row, input.draft) };
    case 'skip_context':
      if (row.step !== 'deadline' && row.step !== 'barrier')
        throw new AppError(409, 'INVALID_STATE');
      return { ...baseRow, step: 'portrait' as const, answers: mergeAnswer(row, input.draft) };
    case 'select_assessment_mode':
      return {
        ...baseRow,
        assessment_mode: input.mode,
        policy_skip_reason: null,
      };
    case 'confirm':
    case 'refresh_proposal': {
      const capacity = conversationCapacity.safeParse(row.answers.capacity);
      const validStep =
        input.action === 'confirm'
          ? row.step === 'portrait'
          : (row.step === 'proposal' || row.step === 'completed') && evidence !== undefined;
      if (!validStep || !row.answers.goal || !capacity.success) {
        throw new AppError(409, 'INVALID_STATE');
      }
      const proposal = buildFirstConversationProposal(
        row.answers.goal,
        capacity.data,
        row.answers.scenario_choice,
        row.answers,
      );
      const nextSummary =
        aiProfileSummary && aiProfileSummary.provenance === 'ai_live'
          ? aiProfileSummary
          : buildDeterministicAiProfileSummary(row.answers, {
              assessmentMode,
              policySkipReason,
              declaredCertificate: row.answers.declared_certificate ?? null,
            });
      return {
        ...baseRow,
        step: row.step === 'completed' ? ('completed' as const) : ('proposal' as const),
        proposal: evidence ? applyQuickEvidence(proposal, row.version, evidence) : proposal,
        ai_profile_summary: nextSummary,
      };
    }
    case 'edit':
      if (row.step !== 'portrait' && row.step !== 'proposal') {
        throw new AppError(409, 'INVALID_STATE');
      }
      return { ...baseRow, step: input.target ?? ('goal' as const), proposal: null };
    case 'update_portrait':
      if (row.step !== 'portrait') throw new AppError(409, 'INVALID_STATE');
      return { ...baseRow, answers: updateAnswer(row.answers, input.answer) };
    case 'complete': {
      if (row.step === 'proposal') {
        return { ...baseRow, step: 'completed' as const };
      }
      if (row.step === 'portrait' && evidence && evidence.revision > 0) {
        const capacity = conversationCapacity.safeParse(row.answers.capacity);
        const effectiveGoal = row.answers.goal ?? 'explore';
        const effectiveCapacity = capacity.success ? capacity.data : ({ mode: 'unknown' } as const);
        const baseProposal = buildFirstConversationProposal(
          effectiveGoal,
          effectiveCapacity,
          row.answers.scenario_choice,
          row.answers,
        );
        const nextSummary =
          aiProfileSummary && aiProfileSummary.provenance === 'ai_live'
            ? aiProfileSummary
            : buildDeterministicAiProfileSummary(row.answers, {
                assessmentMode,
                policySkipReason,
                declaredCertificate: row.answers.declared_certificate ?? null,
              });
        return {
          ...baseRow,
          step: 'completed' as const,
          proposal: applyQuickEvidence(baseProposal, row.version, evidence),
          ai_profile_summary: nextSummary,
        };
      }
      throw new AppError(409, 'INVALID_STATE');
    }
  }
}

export async function inviteFirstConversation(
  tx: Transaction,
  studentId: string,
  admissionId: string,
) {
  await tx.query('INSERT INTO first_conversation_sessions(student_id,admission_id) VALUES($1,$2)', [
    studentId,
    admissionId,
  ]);
}

@Injectable()
export class FirstConversationService {
  private readonly logger = new Logger(FirstConversationService.name);

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(Idempotency) private readonly idempotency: Idempotency,
    @Inject(FirstConversationAssessmentService)
    private readonly assessments: FirstConversationAssessmentService,
    @Optional()
    @Inject(PCE_STAGE1_TRIGGER)
    private readonly stage1Trigger?: Stage1FrameworkTrigger,
    @Optional()
    @Inject(AiPlacementGeneratorService)
    private readonly aiGenerator?: AiPlacementGeneratorService,
  ) {}

  private async findSession(sql: SqlClient, studentId: string, lock = false) {
    const result = await sql.query<SessionRow>(
      `SELECT s.step,s.offer_pending,s.answers,s.proposal,s.version,
         s.assessment_mode,s.policy_skip_reason,s.ai_profile_summary,
         q.consent_at IS NOT NULL AS assessment_consent,
         q.active_attempt_id IS NOT NULL AS has_placement_attempt,
         CASE WHEN q.submitted_at IS NOT NULL THEN q.active_attempt_id END AS active_attempt_id,
         CASE
           WHEN s.answers ? 'scenario'
             OR a.motivation IS NULL
             OR a.motivation = ANY($2::text[])
           THEN NULL
           ELSE a.motivation
         END AS goal_hint,
         (
           SELECT cf.id
           FROM curriculum_frameworks cf
           WHERE cf.student_id = s.student_id
             AND cf.status <> 'superseded'
           ORDER BY (cf.enrollment_id IS NOT NULL) DESC, cf.created_at DESC, cf.id DESC
           LIMIT 1
         ) AS stage1_framework_id,
         (
           SELECT cf.provenance
           FROM curriculum_frameworks cf
           WHERE cf.student_id = s.student_id
             AND cf.status <> 'superseded'
           ORDER BY (cf.enrollment_id IS NOT NULL) DESC, cf.created_at DESC, cf.id DESC
           LIMIT 1
         ) AS stage1_framework_provenance
       FROM first_conversation_sessions s
       LEFT JOIN admission_requests a ON a.id=s.admission_id AND a.user_id=s.student_id
       LEFT JOIN first_conversation_assessments q ON q.student_id=s.student_id
       WHERE s.student_id=$1${lock ? ' FOR UPDATE OF s' : ''}`,
      [studentId, PLACEHOLDER_STUDENT_MOTIVATIONS],
    );
    return result.rows[0];
  }

  private async ensureSessionForEligibleStudent(
    studentId: string,
  ): Promise<SessionRow | undefined> {
    const existing = await this.findSession(this.db, studentId);
    if (existing) return existing;
    const eligible = await this.db.query<{ id: string }>(
      `SELECT u.id
       FROM users u
       JOIN user_roles r ON r.user_id = u.id AND r.role = 'student'
       WHERE u.id = $1
         AND u.status = 'active'
         AND (
           NOT EXISTS (SELECT 1 FROM enrollments e WHERE e.student_id = u.id)
           OR ($2::boolean
               AND (SELECT count(*) FROM enrollments e WHERE e.student_id = u.id AND e.status='active') = 1
               AND NOT EXISTS (SELECT 1 FROM placement_attempts p WHERE p.student_id = u.id)
               AND NOT EXISTS (SELECT 1 FROM first_conversation_assessments a WHERE a.student_id = u.id))
         )
       LIMIT 1`,
      [studentId, this.assessments.enabled() && admitsPlacement(this.config.env, studentId)],
    );
    if (!eligible.rows[0]) return undefined;
    const defaultMode: OnboardingAssessmentMode =
      this.aiGenerator && (await this.aiGenerator.canStartPlacement(studentId, true))
        ? 'ai_unique'
        : 'full';
    await this.db.query(
      `INSERT INTO first_conversation_sessions(student_id, admission_id, assessment_mode)
       VALUES ($1, NULL, $2)
       ON CONFLICT (student_id) DO NOTHING`,
      [studentId, defaultMode],
    );
    return this.findSession(this.db, studentId);
  }

  async get(actor: Actor): Promise<FirstConversationOutput> {
    requireRole(actor, 'student');
    if (!this.config.env.FIRST_CONVERSATION_ENABLED) return { available: false };
    const session = await this.ensureSessionForEligibleStudent(actor.id);
    if (!session) return { available: false };
    const { goal } = session.answers;
    const guidance =
      goal && (session.step === 'scenario' || session.step === 'portrait')
        ? getConversationGuidance(goal, session.answers.scenario ?? session.goal_hint ?? undefined)
        : null;
    const assessmentEnabled = this.assessments.enabled();
    const inAssessmentStage =
      session.step === 'portrait' || session.step === 'proposal' || session.step === 'completed';
    const aiPlacementAvailable =
      assessmentEnabled && inAssessmentStage && this.aiGenerator
        ? session.has_placement_attempt || (await this.aiGenerator.canStartPlacement(actor.id))
        : false;
    const assessment =
      assessmentEnabled && inAssessmentStage
        ? await this.assessments.evidence(this.db, actor.id)
        : null;
    const assessmentRevision = assessment?.revision ?? 0;
    const assessmentMode: OnboardingAssessmentMode = session.assessment_mode ?? 'full';
    const aiProfileSummary = normalizeAiProfileSummary(session.ai_profile_summary);
    return {
      available: true,
      step: session.step,
      offer_pending: session.offer_pending,
      answers: session.answers,
      proposal: session.proposal,
      version: session.version,
      goal_hint: session.goal_hint,
      assessment_consent: session.assessment_consent,
      guidance,
      assessment_enabled: assessmentEnabled,
      ai_assessment_available: aiPlacementAvailable,
      assessment_revision: assessmentRevision,
      assessment_pending: assessment?.pending ?? false,
      assessment_mode: assessmentMode,
      policy_skip_reason: session.policy_skip_reason ?? null,
      ai_profile_summary: aiProfileSummary,
      stage1_framework_id: session.stage1_framework_id ?? null,
      assessment_satisfied: assessmentRevision > 0 || assessmentMode === 'policy_skip',
    };
  }

  async update(actor: Actor, input: FirstConversationInput, key: unknown): Promise<void> {
    requireRole(actor, 'student');
    if (!this.config.env.FIRST_CONVERSATION_ENABLED) throw new AppError(404, 'NOT_FOUND');
    let stage1TriggerOptions: { trigger: string; upgradeFallbackOnly?: boolean } | null = null;
    const liveAiDefault =
      this.aiGenerator &&
      (input.action === 'answer' || input.action === 'skip_context') &&
      (await this.aiGenerator.canStartPlacement(actor.id, true));
    await this.idempotency.execute(
      actor,
      'student:first-conversation',
      key,
      input,
      async (tx) => {
        const current = required(await this.findSession(tx, actor.id, true));
        checkVersion(current.version, input.version);
        const useEvidence =
          input.action === 'refresh_proposal' ||
          (input.action === 'confirm' && input.use_assessment) ||
          (input.action === 'complete' && current.step === 'portrait');
        if (useEvidence && input.action !== 'complete' && !this.assessments.enabled())
          throw new AppError(404, 'NOT_FOUND');
        const evidence =
          useEvidence && this.assessments.enabled()
            ? await this.assessments.evidence(tx, actor.id)
            : undefined;
        const rawNext = transition(current, input, evidence);
        const enteredPortraitWithDefault =
          liveAiDefault &&
          current.step !== 'portrait' &&
          rawNext.step === 'portrait' &&
          (current.assessment_mode ?? 'full') === 'full';
        const next = enteredPortraitWithDefault
          ? { ...rawNext, assessment_mode: 'ai_unique' as const }
          : rawNext;
        await tx.query(
          `UPDATE first_conversation_sessions
           SET step=$2,offer_pending=FALSE,answers=$3,proposal=$4,version=version+1,
               assessment_mode=$6,policy_skip_reason=$7,ai_profile_summary=$8,
               started_at=COALESCE(started_at,CASE WHEN $5='answer' THEN CURRENT_TIMESTAMP END),
               first_proposed_at=COALESCE(first_proposed_at,CASE WHEN $2='proposal' THEN CURRENT_TIMESTAMP END),
               completed_at=CASE WHEN $2='completed' THEN COALESCE(completed_at,CURRENT_TIMESTAMP) END
           WHERE student_id=$1`,
          [
            actor.id,
            next.step,
            JSON.stringify(next.answers),
            next.proposal ? JSON.stringify(next.proposal) : null,
            input.action,
            next.assessment_mode,
            next.policy_skip_reason,
            next.ai_profile_summary ? JSON.stringify(next.ai_profile_summary) : null,
          ],
        );
        const profileSync = deriveStudentProfileSyncFromOnboarding({
          answers: next.answers,
        });
        await syncStudentProfileFromOnboarding(tx, actor.id, profileSync, {
          mode: 'onboarding_interview',
        });
        if (
          input.action === 'confirm' ||
          input.action === 'refresh_proposal' ||
          (input.action === 'complete' &&
            current.step === 'portrait' &&
            !current.stage1_framework_id)
        ) {
          stage1TriggerOptions = { trigger: `first_conversation:${input.action}` };
        } else if (
          input.action === 'complete' &&
          current.step === 'portrait' &&
          current.stage1_framework_id &&
          current.stage1_framework_provenance === 'deterministic_fallback'
        ) {
          stage1TriggerOptions = {
            trigger: 'first_conversation:complete_retry',
            upgradeFallbackOnly: true,
          };
        }
        if (stage1TriggerOptions && current.active_attempt_id && workerEnabled(this.config)) {
          await enqueuePlacement(tx, current.active_attempt_id);
          stage1TriggerOptions = null;
        }
        return { status: 204, body: null };
      },
      async (tx) => {
        required(await this.findSession(tx, actor.id));
      },
    );

    if (stage1TriggerOptions && this.stage1Trigger) {
      try {
        await this.stage1Trigger.generateStage1Framework(actor.id, stage1TriggerOptions);
      } catch (error) {
        this.logger.warn(
          `Stage 1 framework synthesis deferred after ${input.action}: ${error instanceof Error ? error.message : 'unknown'}`,
        );
      }
    }
  }
}
