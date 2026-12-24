import { comparisonSchema } from './writing-comparison';
import { recommendationSchema } from '../pce/domain/placement-evidence.policy';
import { z } from 'zod';
import { id, text } from '../../bootstrap/input';

export const skills = ['reading', 'speaking'] as const;
const skill = z.enum([...skills, 'listening']);
const phase = z.enum(['independent', 'assisted', 'transfer']);
const revision = z.int().min(0).max(2147483647);
const taskVersion = z.enum([
  'listening-v1',
  'listening-transfer-v1',
  'reading-v1',
  'reading-transfer-v1',
  'speaking-v1',
  'speaking-transfer-v1',
  'reading-transfer-v2',
  'speaking-transfer-v2',
]);
const fields = z.strictObject({
  day: text(60).optional(),
  time: text(60).optional(),
  room: text(60).optional(),
  preparation: text(120).optional(),
});
const support = z.array(text(160)).max(5);
const taskIdentity = { skill, phase, task_version: taskVersion };
export const observationInput = z
  .strictObject({
    attempt_id: id.nullable(),
    expected_revision: revision,
    ...taskIdentity,
    fields,
    support,
    technical_issue: z.boolean().optional(),
    replaces_id: id.optional(),
  })
  .refine(
    (v) =>
      (v.phase === 'assisted') === v.support.length > 0 &&
      (v.technical_issue ? !Object.keys(v.fields).length : Object.keys(v.fields).length > 0),
  );
export const decisionInput = z.strictObject({
  attempt_id: id,
  evidence_version: revision,
  action: z.enum(['confirm', 'request_more']),
  rationale: text(800),
  writing_review: z
    .strictObject({
      key: comparisonSchema.shape.key,
      action: z.enum(['accept', 'recheck', 'defer']),
    })
    .optional(),
});

const score = z.strictObject({
  correct: z.int().nullable(),
  total: z.int(),
  completed: z.boolean().nullable(),
  missedRequired: z.array(z.string()),
});
const skillScores = z.strictObject({
  independent: score.optional(),
  assisted: score.optional(),
  transfer: score.optional(),
});
export const profileSchema = z.strictObject({
  reading: skillScores.optional(),
  speaking: skillScores.optional(),
  listening: skillScores.optional(),
});
const status = z.enum(['provisional', 'review_required', 'confirmed']);
export const observationOutput = z.strictObject({ id, attempt_id: id, revision, result: score });
export const decisionOutput = z.strictObject({
  attempt_id: id,
  evidence_version: revision,
  status,
  skill_profile: profileSchema,
});
export const verificationOutput = z.union([
  z.strictObject({ status, skill_profile: profileSchema.optional() }),
  z.strictObject({
    context: z.enum(['trial', 'first_paid']),
    attempt_id: id.nullable(),
    revision,
    status,
    source: z.enum(['ai', 'bank', 'direct']),
    skill_profile: profileSchema,
    recommendation: recommendationSchema.optional(),
    comparison: comparisonSchema.optional(),
    writing_action: z.enum(['accept', 'recheck', 'defer']).optional(),
    rag_preview_enabled: z.boolean().optional(),
    reviews: z
      .array(
        z.strictObject({
          skill,
          status: z.enum(['agreement', 'disagreement', 'insufficient', 'unavailable']),
          ratings: z.array(
            z.strictObject({
              slot: z.enum(['A', 'B']),
              model: z.string(),
              prediction: z.enum(['pass', 'fail', 'insufficient']),
              reason_vi: z.string(),
            }),
          ),
        }),
      )
      .optional(),
    required: z.array(z.strictObject({ skill, phase })),
    tasks: z.array(
      z.strictObject({
        ...taskIdentity,
        prompt: z.string(),
        instruction: z.string(),
        fields: z.array(z.string()),
      }),
    ),
    observations: z.array(
      observationOutput.extend({ ...taskIdentity, fields, support, replaces_id: id.nullable() }),
    ),
    online: z
      .strictObject({
        simulation: z.boolean(),
        correct: z.int(),
        total: z.int(),
        reading_ratings: z.array(
          z.strictObject({
            rater_slot: z.enum(['A', 'B']),
            model_version: z.string(),
            reason_vi: z.string(),
            prediction: z.enum(['pass', 'fail', 'insufficient']),
          }),
        ),
      })
      .optional(),
  }),
]);
export type ObservationInput = z.infer<typeof observationInput>;
export type DecisionInput = z.infer<typeof decisionInput>;
export type ObservationView = z.infer<typeof observationOutput>;
export type DecisionView = z.infer<typeof decisionOutput>;
export type Profile = z.infer<typeof profileSchema>;
