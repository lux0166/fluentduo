import { z } from 'zod';
import { version } from '../../bootstrap/input';

const option = z.enum(['a', 'b', 'c']);
const allAnswers = z.strictObject({
  purpose: option,
  category: option,
  time: option,
  preparation: option,
});
export const listeningAnswers = allAnswers.partial();
const listeningIds = allAnswers.keyof();

export const assessmentInput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('start') }),
  z.strictObject({ action: z.literal('save_listening'), version, answers: listeningAnswers }),
  z.strictObject({ action: z.literal('submit_listening'), version, answers: allAnswers }),
  z.strictObject({
    action: z.literal('set_consent'),
    version,
    allowed: z.literal(true),
    mode: z.enum(['live', 'fixture']),
  }),
  z.strictObject({ action: z.literal('revoke_consent') }),
]);

export const assessmentAudioQuery = z.strictObject({
  version: z.coerce.number().int().min(1).max(2147483647),
});

export const listeningResult = z.strictObject({
  gist: z.number().int().min(0).max(2),
  details: z.number().int().min(0).max(2),
});

export const speakingCriterion = z.enum(['task', 'organization', 'intelligibility']);
const signal = z.enum(['observed', 'needs_practice', 'insufficient']);
export const speakingResult = z.strictObject({
  source: z.enum(['ai', 'fixture']),
  rubric_version: z.literal('quick-speaking-v1'),
  criteria: z.strictObject({ task: signal, organization: signal, intelligibility: signal }),
});
export const assessmentMode = z.enum(['context', 'listening', 'listening_speaking']);
export const speakingStatus = z.enum([
  'not_started',
  'queued',
  'grading',
  'scored',
  'insufficient',
  'failed',
]);

const assessmentSession = z.strictObject({
  version,
  evidence_revision: z.number().int().nonnegative(),
  listening_answers: listeningAnswers,
  listening_result: listeningResult.nullable(),
  consent: z.boolean(),
  consent_matches_mode: z.boolean(),
  speaking_status: speakingStatus,
  speaking_result: speakingResult.nullable(),
  can_upload: z.boolean(),
});

export const assessmentOutput = z.strictObject({
  onboarding_step: z.enum(['portrait', 'proposal', 'completed']),
  onboarding_version: version,
  blueprint: z.literal('quick-check-v1'),
  speaking_mode: z.enum(['live', 'fixture', 'unavailable']),
  listening: z.strictObject({
    audio_path: z.string(),
    questions: z.array(
      z.strictObject({
        id: listeningIds,
        title: z.string(),
        options: z.strictObject({ a: z.string(), b: z.string(), c: z.string() }),
      }),
    ),
  }),
  speaking_prompt: z.string(),
  session: assessmentSession.nullable(),
});

export type AssessmentInput = z.infer<typeof assessmentInput>;
export type AssessmentOutput = z.infer<typeof assessmentOutput>;
export type ListeningAnswers = z.infer<typeof listeningAnswers>;
export type ListeningResult = z.infer<typeof listeningResult>;
export type SpeakingResult = z.infer<typeof speakingResult>;
export type SpeakingStatus = z.infer<typeof speakingStatus>;
export type AssessmentMode = z.infer<typeof assessmentMode>;
