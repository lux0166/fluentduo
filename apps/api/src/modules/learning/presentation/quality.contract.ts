import { z } from 'zod';
import { id, instant, pageInput } from '../../../bootstrap/input';
const rating = z.number().int().min(1).max(5);
export const feedbackInput = z
  .object({
    satisfaction: rating,
    content_fit: rating,
    comment: z.string().trim().max(2000).default(''),
    is_public: z.boolean().optional(),
  })
  .strict();
export const feedbackOutput = z
  .object({
    lesson_id: id,
    satisfaction: rating,
    content_fit: rating,
    comment: z.string(),
    is_public: z.boolean().optional(),
    created_at: instant,
  })
  .strict();

export const publicTeacherReviewsQuery = pageInput;

export const publicTeacherReviewItem = z
  .object({
    id,
    reviewer_name: z.string(),
    satisfaction: rating,
    content_fit: rating,
    comment: z.string(),
    created_at: instant,
  })
  .strict();

export const publicTeacherReviewsOutput = z
  .object({
    teacher_id: id,
    avg_rating: z.number().min(0).max(5).nullable(),
    review_count: z.number().int().nonnegative(),
    items: z.array(publicTeacherReviewItem),
    next_cursor: z.string().nullable(),
  })
  .strict();
export const qualityQuery = z
  .object({
    teacher_id: id,
    from: instant,
    to: instant,
    role: z.enum(['admin', 'teacher', 'student']).optional(),
  })
  .strict();
export const qualityOverviewQuery = z
  .object({
    from: instant,
    to: instant,
  })
  .strict();
export const qualityFeedbackInboxQuery = pageInput
  .extend({
    teacher_id: id.optional(),
    max_rating: z.coerce.number().int().min(1).max(5).optional(),
    from: instant.optional(),
    to: instant.optional(),
  })
  .strict();
export const qualityOutput = z
  .object({
    teacher_id: id,
    from: instant,
    to: instant,
    as_of: instant,
    minimum_feedback_count: z.literal(3),
    lessons: z
      .object({
        completed: z.number().int().nonnegative(),
        no_show: z.number().int().nonnegative(),
        cancelled: z.number().int().nonnegative(),
        pending_overdue: z.number().int().nonnegative(),
      })
      .strict(),
    student_cancelled: z.number().int().nonnegative().optional(),
    completion_rate: z.number().min(0).max(1).nullable(),
    teacher_completion_rate: z.number().min(0).max(1).nullable().optional(),
    feedback_count: z.number().int().nonnegative().nullable(),
    feedback_rate: z.number().min(0).max(1).nullable(),
    average_satisfaction: z.number().min(1).max(5).nullable(),
    average_content_fit: z.number().min(1).max(5).nullable(),
    insufficient_data: z.boolean(),
  })
  .strict();
export const qualityOverviewItem = z
  .object({
    teacher_id: id,
    display_name: z.string(),
    completed: z.number().int().nonnegative(),
    no_show: z.number().int().nonnegative(),
    cancelled: z.number().int().nonnegative(),
    student_cancelled: z.number().int().nonnegative(),
    pending_overdue: z.number().int().nonnegative(),
    completion_rate: z.number().min(0).max(1).nullable(),
    teacher_completion_rate: z.number().min(0).max(1).nullable(),
    feedback_count: z.number().int().nonnegative().nullable(),
    feedback_rate: z.number().min(0).max(1).nullable(),
    average_satisfaction: z.number().min(1).max(5).nullable(),
    average_content_fit: z.number().min(1).max(5).nullable(),
    insufficient_data: z.boolean(),
  })
  .strict();
export const qualityOverviewOutput = z
  .object({
    from: instant,
    to: instant,
    as_of: instant,
    minimum_feedback_count: z.literal(3),
    items: z.array(qualityOverviewItem),
  })
  .strict();
export const qualityFeedbackInboxItem = z
  .object({
    lesson_id: id,
    teacher_id: id,
    teacher_name: z.string(),
    student_id: id,
    student_name: z.string(),
    satisfaction: rating,
    content_fit: rating,
    comment: z.string(),
    created_at: instant,
  })
  .strict();
export const qualityPulseOutput = z
  .object({
    teacher_id: id,
    window_days: z.literal(30),
    from: instant,
    to: instant,
    as_of: instant,
    minimum_feedback_count: z.literal(5),
    minimum_distinct_students: z.literal(3),
    lessons: z
      .object({
        completed: z.number().int().nonnegative(),
        no_show: z.number().int().nonnegative(),
        cancelled: z.number().int().nonnegative(),
        pending_overdue: z.number().int().nonnegative(),
      })
      .strict(),
    completion_rate: z.number().min(0).max(1).nullable(),
    teacher_completion_rate: z.number().min(0).max(1).nullable(),
    feedback_count: z.number().int().nonnegative().nullable(),
    feedback_rate: z.number().min(0).max(1).nullable(),
    average_satisfaction: z.number().min(1).max(5).nullable(),
    average_content_fit: z.number().min(1).max(5).nullable(),
    insufficient_data: z.boolean(),
  })
  .strict();
export type FeedbackInput = z.infer<typeof feedbackInput>;
export type QualityQuery = z.infer<typeof qualityQuery>;
export type QualityOverviewQuery = z.infer<typeof qualityOverviewQuery>;
export type QualityFeedbackInboxQuery = z.infer<typeof qualityFeedbackInboxQuery>;
export type PublicTeacherReviewsQuery = z.infer<typeof publicTeacherReviewsQuery>;
