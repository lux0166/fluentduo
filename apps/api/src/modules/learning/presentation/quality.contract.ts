import { z } from 'zod';
import { id, instant } from '../../../bootstrap/input';
const rating = z.number().int().min(1).max(5);
export const feedbackInput = z
  .object({
    satisfaction: rating,
    content_fit: rating,
    comment: z.string().trim().max(2000).default(''),
  })
  .strict();
export const feedbackOutput = z
  .object({
    lesson_id: id,
    satisfaction: rating,
    content_fit: rating,
    comment: z.string(),
    created_at: instant,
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
    completion_rate: z.number().min(0).max(1).nullable(),
    feedback_count: z.number().int().nonnegative().nullable(),
    feedback_rate: z.number().min(0).max(1).nullable(),
    average_satisfaction: z.number().min(1).max(5).nullable(),
    average_content_fit: z.number().min(1).max(5).nullable(),
    insufficient_data: z.boolean(),
  })
  .strict();
export type FeedbackInput = z.infer<typeof feedbackInput>;
export type QualityQuery = z.infer<typeof qualityQuery>;
