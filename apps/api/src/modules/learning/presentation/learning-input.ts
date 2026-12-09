import { z } from 'zod';
import { httpsPublicUrl, id, instant, pageInput, text, version } from '../../../bootstrap/input';
import { CURRENT_RUBRIC, ERROR_CATEGORIES, SKILLS } from '../domain/learning-policy';
import { goalRequirementOutput } from './rubric.contract';

const score = z.number().min(0).max(100).multipleOf(0.01);
const scores = z
  .array(
    z
      .object({ skill: z.enum(SKILLS), score, rationale: z.string().trim().max(2000).default('') })
      .strict(),
  )
  .max(4);
export const errorItemInput = z
  .object({
    category: z.enum(ERROR_CATEGORIES),
    learner_expression: text(1000),
    corrected_expression: text(1000),
    explanation: z.string().trim().max(2000).default(''),
  })
  .strict();
export const takeawayInput = z
  .object({
    phrase: text(1000),
    usage_note: z.string().trim().max(2000).default(''),
  })
  .strict();
export const agendaInput = z
  .object({
    focus_prompt: z.string().trim().max(2000).optional(),
    warmup_tasks: z.string().trim().max(2000).optional(),
    student_questions: z.string().trim().max(2000).optional(),
    version: z.number().int().min(0).max(2147483647),
  })
  .strict();
const criterionScoreInput = z
  .object({
    criterion_id: id,
    score,
    rationale: z.string().trim().max(2000).default(''),
  })
  .strict();
const criterionScores = z.array(criterionScoreInput).max(64).optional();
export const ACTIVE_RUBRICS = ['internal-v1', 'general-comm-v1', 'ielts-academic-v1'] as const;
export const noteInput = z
  .object({
    summary: text(5000),
    strengths: z.string().trim().max(5000).default(''),
    improvements: z.string().trim().max(5000).default(''),
    error_items: z.array(errorItemInput).max(20).default([]),
    takeaways: z.array(takeawayInput).max(20).default([]),
    version: z.number().int().min(0).max(2147483647),
  })
  .strict();
export const assessmentInput = z
  .object({
    enrollment_id: id,
    lesson_id: id.optional(),
    rubric_version: z.string().trim().min(1).max(64),
    scores: scores.default([]),
    criterion_scores: criterionScores,
    comment: z.string().trim().max(5000).default(''),
  })
  .strict();
export const assessmentEdit = z
  .object({
    scores: scores.default([]),
    criterion_scores: criterionScores,
    comment: z.string().trim().max(5000).default(''),
    version,
  })
  .strict();
export const correctionInput = z
  .object({
    reason: text(2000),
    scores: scores.default([]),
    criterion_scores: criterionScores,
    comment: z.string().trim().max(5000).default(''),
  })
  .strict();
export const publicationInput = z.object({ version }).strict();
const planItem = z
  .object({
    skill: z.enum(SKILLS),
    objective: text(2000),
    source_item_id: id.nullable().optional(),
    target_score: score.nullable().default(null),
    target_date: z.iso.date().nullable().default(null),
    goal_requirement: goalRequirementOutput
      .extend({
        required_attainment: z.enum(['with_support', 'independent']).default('independent'),
      })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();
export const planInput = z
  .object({
    goal: text(5000),
    items: z.array(planItem).min(1).max(100),
    base_plan_id: id.nullable(),
    base_version: z.number().int().min(0).max(2147483647),
  })
  .strict()
  .refine((value) => (value.base_plan_id === null) === (value.base_version === 0));
export const planEdit = z
  .object({ goal: text(5000), items: z.array(planItem).min(1).max(100), version })
  .strict();
export const assignmentInput = z
  .object({
    enrollment_id: id,
    lesson_id: id.optional(),
    focus_skill: z.enum(SKILLS).nullable().optional(),
    title: text(250),
    instructions: text(10000),
    due_at: instant,
  })
  .strict();
export const assignmentEditInput = z
  .object({
    title: text(250).optional(),
    instructions: text(10000).optional(),
    due_at: instant.optional(),
    focus_skill: z.enum(SKILLS).nullable().optional(),
    version,
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.instructions !== undefined ||
      value.due_at !== undefined ||
      value.focus_skill !== undefined,
  );
export const submissionInput = z
  .object({
    answer_text: z.string().trim().max(20000).default(''),
    answer_url: httpsPublicUrl.nullable().default(null),
    version: z.number().int().min(0).max(2147483647),
  })
  .strict();
export const reviewInput = z
  .object({
    score,
    feedback: text(5000),
    version,
    error_tags: z.array(text(180)).max(10).optional(),
  })
  .strict();
export const SUBMISSION_STATES = [
  'not_submitted',
  'submitted',
  'reviewed',
  'revision_requested',
  'revision_expired',
] as const;
export const enrollmentQuery = z
  .object({
    enrollment_id: id,
    limit: z.coerce.number().int().min(1).max(100).default(20),
    cursor: z.string().max(1500).optional(),
  })
  .strict();
export const assignmentQuery = z
  .object({
    enrollment_id: id.optional(),
    lesson_id: id.optional(),
    submission_state: z.enum(SUBMISSION_STATES).optional(),
    focus_skill: z.enum(SKILLS).optional(),
    role: z.enum(['admin', 'teacher', 'student']).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    cursor: z.string().max(1500).optional(),
  })
  .strict();
export const planQuery = pageInput.extend({ status: z.string().max(30).optional() }).strict();
export const progressQuery = z
  .object({ rubric_version: z.string().trim().min(1).max(64).default(CURRENT_RUBRIC) })
  .strict();
export type AgendaInput = z.infer<typeof agendaInput>;
export type ErrorItemInput = z.infer<typeof errorItemInput>;
export type TakeawayInput = z.infer<typeof takeawayInput>;
export type NoteInput = z.infer<typeof noteInput>;
export type AssessmentInput = z.infer<typeof assessmentInput>;
export type AssessmentEdit = z.infer<typeof assessmentEdit>;
export type CorrectionInput = z.infer<typeof correctionInput>;
export type PlanInput = z.infer<typeof planInput>;
export type PlanEdit = z.infer<typeof planEdit>;
export type AssignmentInput = z.infer<typeof assignmentInput>;
export type AssignmentEditInput = z.infer<typeof assignmentEditInput>;
export type AssignmentQuery = z.infer<typeof assignmentQuery>;
export type SubmissionInput = z.infer<typeof submissionInput>;
export type ReviewInput = z.infer<typeof reviewInput>;
