import { z } from 'zod';
import { id, instant, text, version } from '../../../bootstrap/input';
import { pageOf, progressOutput } from '../../../bootstrap/output-schemas';
import { rubricMetadataOutput } from './rubric.contract';

export const revisionInput = z
  .object({ version, instructions: text(5000), due_at: instant })
  .strict();
export const cycleCancellation = z.object({ reason: text(2000) }).strict();
export const attemptReviewOutput = z
  .object({
    id,
    attempt_id: id,
    source_version: version,
    reviewer_id: id,
    reviewer_name: z.string(),
    score: z.number().min(0).max(100),
    feedback: z.string(),
    created_at: instant,
    imported: z.boolean(),
  })
  .strict();
export const revisionOutput = z
  .object({
    id,
    submission_id: id,
    attempt_id: id,
    attempt_no: version,
    review_id: id,
    request_no: version,
    requested_by: id,
    requested_by_name: z.string(),
    instructions: z.string(),
    due_at: instant,
    created_at: instant,
    status: z.enum(['open', 'expired', 'fulfilled', 'cancelled']),
    fulfilled_attempt_id: id.nullable(),
    cancellation_reason: z.string().nullable(),
  })
  .strict();
export const attemptOutput = z
  .object({
    id,
    submission_id: id,
    attempt_no: version,
    source_version: version,
    answer_text: z.string(),
    answer_url: z.url().nullable(),
    created_at: instant,
    imported: z.boolean(),
    review_count: z.number().int().nonnegative(),
    latest_review: attemptReviewOutput.nullable(),
    latest_revision: revisionOutput.nullable(),
  })
  .strict();
export const attemptsPage = pageOf(attemptOutput).extend({ can_review: z.boolean() }).strict();
export const reviewsPage = pageOf(attemptReviewOutput);
export const revisionsPage = pageOf(revisionOutput);
export const checkpointInput = z
  .object({
    baseline_assessment_id: id,
    trigger_kind: z.enum(['date', 'completed_lessons']),
    due_date: z.iso.date().nullable(),
    completed_lessons: z.number().int().min(1).max(10000).nullable(),
    reason: text(2000),
  })
  .strict()
  .refine((value) =>
    value.trigger_kind === 'date'
      ? value.due_date !== null && value.completed_lessons === null
      : value.completed_lessons !== null && value.due_date === null,
  );
export const checkpointCompletion = z.object({ assessment_id: id }).strict();
export const measurementOption = z
  .object({ id, assessed_at: instant, rubric_version: z.string() })
  .strict();
const comparisonOutput = progressOutput
  .pick({
    baseline: true,
    latest: true,
    comparison_available: true,
    skills: true,
  })
  .extend({ rubric: rubricMetadataOutput })
  .strict();
export const checkpointOutput = z
  .object({
    id,
    enrollment_id: id,
    student_name: z.string(),
    course_title: z.string(),
    baseline_assessment_id: id,
    baseline_assessed_at: instant,
    rubric_version: z.string(),
    rubric: rubricMetadataOutput,
    plan_id: id.nullable(),
    trigger_kind: z.enum(['date', 'completed_lessons']),
    due_date: z.iso.date().nullable(),
    completed_lessons: z.number().int().positive().nullable(),
    baseline_completed_count: z.number().int().nonnegative(),
    completed_since: z.number().int().nonnegative(),
    remaining_lessons: z.number().int().nonnegative().nullable(),
    reason: z.string(),
    created_at: instant,
    status: z.enum(['upcoming', 'due', 'completed', 'cancelled']),
    completed_assessment_id: id.nullable(),
    cancellation_reason: z.string().nullable(),
    plan_progress: z
      .object({
        plan_id: id,
        revision: version,
        goal: z.string(),
        total: z.number().int().nonnegative(),
        completed: z.number().int().nonnegative(),
      })
      .strict()
      .nullable(),
    comparison: comparisonOutput.nullable(),
  })
  .strict();
export const checkpointsPage = pageOf(checkpointOutput)
  .extend({ measurement_options: z.array(measurementOption).max(30), can_manage: z.boolean() })
  .strict();
export const dueCheckpointPage = pageOf(checkpointOutput);
export type RevisionInput = z.infer<typeof revisionInput>;
export type CheckpointInput = z.infer<typeof checkpointInput>;

export const dueCheckpointQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    cursor: z.string().max(1500).optional(),
    role: z.enum(['student', 'teacher', 'admin']).optional(),
    status: z.enum(['due', 'upcoming', 'all']).default('due'),
  })
  .strict();
