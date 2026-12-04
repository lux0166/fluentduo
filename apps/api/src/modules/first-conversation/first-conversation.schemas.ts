import { z } from 'zod';
import { version } from '../../bootstrap/input';
import { assessmentMode } from './assessment.schemas';

export const conversationGoal = z.enum([
  'work',
  'communication',
  'study',
  'ielts',
  'travel',
  'explore',
]);
const targetBand = z.number().min(1).max(9).multipleOf(0.5);
const scenarioChoice = z.enum([
  'work_interview',
  'work_meeting',
  'work_presentation',
  'work_email',
  'work_customer',
  'communication_introduction',
  'communication_small_talk',
  'study_classroom',
  'study_materials',
  'ielts_speaking',
  'ielts_listening',
  'ielts_reading',
  'ielts_writing',
  'travel_directions',
  'travel_check_in',
  'other',
]);
const deadline = z.enum(['week', 'month', 'later', 'no_deadline']);
const barrier = z.enum(['finding_words', 'confidence', 'listening', 'organizing', 'unsure']);
const scenario = z.string().trim().max(2000);
const days = z.number().int().min(0).max(7);
const minutes = z.number().int().min(0).max(120);

export const conversationCapacity = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('unknown') }),
  z.strictObject({ mode: z.literal('known'), days, minutes }),
]);

const draftCapacity = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('unknown') }),
  z.strictObject({ mode: z.literal('known'), days: days.nullable(), minutes: minutes.nullable() }),
]);

export const onboardingAssessmentMode = z.enum(['full', 'quick', 'policy_skip']);

export const aiProfileSummarySchema = z.strictObject({
  headline: z.string().trim().min(1).max(300),
  goals: z.array(z.string().trim().min(1).max(200)).max(6),
  barriers: z.array(z.string().trim().min(1).max(200)).max(6),
  recommended_focus: z.string().trim().min(1).max(400),
  provenance: z.enum(['ai_live', 'deterministic_fallback']),
});

export const conversationAnswers = z.strictObject({
  goal: conversationGoal.optional(),
  target_band: targetBand.optional(),
  scenario: scenario.optional(),
  scenario_choice: scenarioChoice.nullable().optional(),
  capacity: draftCapacity.optional(),
  deadline: deadline.nullable().optional(),
  barrier: barrier.nullable().optional(),
  declared_certificate: z.string().trim().max(240).nullable().optional(),
});

const scenarioAnswer = z.strictObject({
  step: z.literal('scenario'),
  scenario,
  scenario_choice: scenarioChoice.nullable().optional(),
});

const deadlineAnswer = z.strictObject({
  step: z.literal('deadline'),
  deadline: deadline.nullable(),
});
const barrierAnswer = z.strictObject({ step: z.literal('barrier'), barrier: barrier.nullable() });
const goalAnswer = z
  .strictObject({
    step: z.literal('goal'),
    goal: conversationGoal,
    target_band: targetBand.optional(),
  })
  .refine((value) => value.goal === 'ielts' || value.target_band === undefined);

const answer = z.discriminatedUnion('step', [
  goalAnswer,
  scenarioAnswer,
  z.strictObject({ step: z.literal('time'), capacity: conversationCapacity }),
  deadlineAnswer,
  barrierAnswer,
]);

const draft = z.discriminatedUnion('step', [
  goalAnswer,
  scenarioAnswer,
  z.strictObject({ step: z.literal('time'), capacity: draftCapacity }),
  deadlineAnswer,
  barrierAnswer,
]);

const selectAssessmentModeInput = z
  .strictObject({
    action: z.literal('select_assessment_mode'),
    version,
    mode: onboardingAssessmentMode,
    skip_reason: z.string().trim().max(500).optional(),
    declared_certificate: z.string().trim().max(240).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.mode === 'policy_skip') {
      const reason = value.skip_reason?.trim() ?? '';
      if (reason.length < 8) {
        ctx.addIssue({
          code: 'too_small',
          minimum: 8,
          origin: 'string',
          inclusive: true,
          path: ['skip_reason'],
          message: 'Policy skip requires a reason of at least 8 characters',
        });
      }
    }
  });

export const firstConversationInput = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('answer'),
    version,
    answer,
    include_context: z.literal(true).optional(),
  }),
  z.strictObject({ action: z.literal('back'), version, draft: draft.optional() }),
  z.strictObject({ action: z.literal('defer'), version, draft: draft.optional() }),
  z.strictObject({
    action: z.literal('confirm'),
    version,
    use_assessment: z.literal(true).optional(),
  }),
  z.strictObject({ action: z.literal('refresh_proposal'), version }),
  z.strictObject({
    action: z.literal('skip_context'),
    version,
    draft: z.discriminatedUnion('step', [deadlineAnswer, barrierAnswer]).optional(),
  }),
  z.strictObject({ action: z.literal('edit'), version, target: z.literal('portrait').optional() }),
  z.strictObject({ action: z.literal('update_portrait'), version, answer }),
  selectAssessmentModeInput,
  z.strictObject({ action: z.literal('complete'), version }),
]);

export const conversationProposal = z.strictObject({
  goal: conversationGoal,
  kind: z.enum(['scheduled', 'optional']),
  reason: z.string(),
  activities: z.array(
    z.strictObject({ title: z.string(), instruction: z.string(), minutes: minutes.nullable() }),
  ),
  basis: z
    .strictObject({
      mode: assessmentMode,
      context_version: version,
      assessment_revision: z.number().int().nonnegative(),
    })
    .optional(),
});

export const conversationStep = z.enum([
  'goal',
  'scenario',
  'time',
  'deadline',
  'barrier',
  'portrait',
  'proposal',
  'completed',
]);

const sample = z.strictObject({ english: z.string(), vietnamese: z.string() });
const guidance = z.strictObject({
  sample,
  scenarios: z.array(z.strictObject({ id: scenarioChoice, label: z.string(), sample })),
  suggested: scenarioChoice.nullable(),
});

export const firstConversationOutput = z.discriminatedUnion('available', [
  z.strictObject({ available: z.literal(false) }),
  z.strictObject({
    available: z.literal(true),
    step: conversationStep,
    offer_pending: z.boolean(),
    version,
    answers: conversationAnswers,
    goal_hint: z.string().nullable(),
    guidance: guidance.nullable(),
    assessment_enabled: z.boolean(),
    assessment_consent: z.boolean(),
    assessment_revision: z.number().int().nonnegative(),
    assessment_pending: z.boolean(),
    assessment_mode: onboardingAssessmentMode,
    policy_skip_reason: z.string().nullable(),
    ai_profile_summary: aiProfileSummarySchema.nullable(),
    stage1_framework_id: z.string().nullable(),
    assessment_satisfied: z.boolean(),
    proposal: conversationProposal.nullable(),
  }),
]);

export const PCE_STAGE1_TRIGGER = Symbol('PCE_STAGE1_TRIGGER');

export interface Stage1FrameworkTrigger {
  generateStage1Framework(
    studentId: string,
    options?: { trigger?: string; forceRefresh?: boolean },
  ): Promise<{
    framework_id: string;
    status: string;
    provenance: 'ai_live' | 'deterministic_fallback';
  }>;
}

export type OnboardingAssessmentMode = z.infer<typeof onboardingAssessmentMode>;
export type AiProfileSummary = z.infer<typeof aiProfileSummarySchema>;
export type ConversationGoal = z.infer<typeof conversationGoal>;
export type ScenarioChoice = z.infer<typeof scenarioChoice>;
export type ConversationGuidance = z.infer<typeof guidance>;
export type ConversationCapacity = z.infer<typeof conversationCapacity>;
export type ConversationAnswers = z.infer<typeof conversationAnswers>;
export type ConversationProposal = z.infer<typeof conversationProposal>;
export type ConversationStep = z.infer<typeof conversationStep>;
export type FirstConversationInput = z.infer<typeof firstConversationInput>;
export type FirstConversationOutput = z.infer<typeof firstConversationOutput>;
