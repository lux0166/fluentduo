import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { requireRole } from '../../shared/authorization/actor';
import { AppConfig } from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import type { SqlClient, Transaction } from '../../shared/database/database';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { applyQuickEvidence, type QuickEvidence } from './assessment.policy';
import { FirstConversationAssessmentService } from './assessment.service';
import {
  buildFirstConversationProposal,
  findConversationScenario,
  getConversationGuidance,
} from './first-conversation.policy';
import { conversationCapacity } from './first-conversation.schemas';
import type {
  ConversationAnswers,
  ConversationProposal,
  ConversationStep,
  FirstConversationInput,
  FirstConversationOutput,
} from './first-conversation.schemas';

type SessionRow = {
  step: ConversationStep;
  offer_pending: boolean;
  answers: ConversationAnswers;
  proposal: ConversationProposal | null;
  version: number;
  goal_hint: string | null;
  assessment_consent: boolean;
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

function transition(row: SessionRow, input: FirstConversationInput, evidence?: QuickEvidence) {
  if (row.step === 'completed' && input.action !== 'refresh_proposal')
    throw new AppError(409, 'INVALID_STATE');
  switch (input.action) {
    case 'answer':
      return {
        ...row,
        step:
          input.answer.step === 'time' && input.include_context
            ? ('deadline' as const)
            : nextStep[input.answer.step],
        answers: mergeAnswer(row, input.answer),
      };
    case 'back': {
      const step = previousStep[row.step];
      if (!step) throw new AppError(409, 'INVALID_STATE');
      return { ...row, step, answers: mergeAnswer(row, input.draft) };
    }
    case 'defer':
      return { ...row, answers: mergeAnswer(row, input.draft) };
    case 'skip_context':
      if (row.step !== 'deadline' && row.step !== 'barrier')
        throw new AppError(409, 'INVALID_STATE');
      return { ...row, step: 'portrait' as const, answers: mergeAnswer(row, input.draft) };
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
      return {
        ...row,
        step: row.step === 'completed' ? ('completed' as const) : ('proposal' as const),
        proposal: evidence ? applyQuickEvidence(proposal, row.version, evidence) : proposal,
      };
    }
    case 'edit':
      if (row.step !== 'portrait' && row.step !== 'proposal') {
        throw new AppError(409, 'INVALID_STATE');
      }
      return { ...row, step: input.target ?? ('goal' as const), proposal: null };
    case 'update_portrait':
      if (row.step !== 'portrait') throw new AppError(409, 'INVALID_STATE');
      return { ...row, answers: updateAnswer(row.answers, input.answer) };
    case 'complete':
      if (row.step !== 'proposal') throw new AppError(409, 'INVALID_STATE');
      return { ...row, step: 'completed' as const };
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
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(Idempotency) private readonly idempotency: Idempotency,
    @Inject(FirstConversationAssessmentService)
    private readonly assessments: FirstConversationAssessmentService,
  ) {}

  private async findSession(sql: SqlClient, studentId: string, lock = false) {
    const result = await sql.query<SessionRow>(
      `SELECT s.step,s.offer_pending,s.answers,s.proposal,s.version,
         q.consent_at IS NOT NULL AS assessment_consent,
         CASE WHEN s.answers ? 'scenario' THEN NULL ELSE a.motivation END AS goal_hint
       FROM first_conversation_sessions s
       JOIN admission_requests a ON a.id=s.admission_id AND a.user_id=s.student_id
       LEFT JOIN first_conversation_assessments q ON q.student_id=s.student_id
       WHERE s.student_id=$1${lock ? ' FOR UPDATE OF s' : ''}`,
      [studentId],
    );
    return result.rows[0];
  }

  async get(actor: Actor): Promise<FirstConversationOutput> {
    requireRole(actor, 'student');
    if (!this.config.env.FIRST_CONVERSATION_ENABLED) return { available: false };
    const session = await this.findSession(this.db, actor.id);
    if (!session) return { available: false };
    const { goal } = session.answers;
    const guidance =
      goal && (session.step === 'scenario' || session.step === 'portrait')
        ? getConversationGuidance(goal, session.answers.scenario ?? session.goal_hint ?? undefined)
        : null;
    const assessmentEnabled = this.assessments.enabled();
    const assessment =
      assessmentEnabled && (session.step === 'proposal' || session.step === 'completed')
        ? await this.assessments.evidence(this.db, actor.id)
        : null;
    return {
      available: true,
      ...session,
      guidance,
      assessment_enabled: assessmentEnabled,
      assessment_revision: assessment?.revision ?? 0,
      assessment_pending: assessment?.pending ?? false,
    };
  }

  async update(actor: Actor, input: FirstConversationInput, key: unknown): Promise<void> {
    requireRole(actor, 'student');
    if (!this.config.env.FIRST_CONVERSATION_ENABLED) throw new AppError(404, 'NOT_FOUND');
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
          (input.action === 'confirm' && input.use_assessment);
        if (useEvidence && !this.assessments.enabled()) throw new AppError(404, 'NOT_FOUND');
        const evidence = useEvidence ? await this.assessments.evidence(tx, actor.id) : undefined;
        const next = transition(current, input, evidence);
        await tx.query(
          `UPDATE first_conversation_sessions
           SET step=$2,offer_pending=FALSE,answers=$3,proposal=$4,version=version+1,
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
          ],
        );
        return { status: 204, body: null };
      },
      async (tx) => {
        required(await this.findSession(tx, actor.id));
      },
    );
  }
}
