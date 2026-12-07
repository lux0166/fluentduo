import { z } from 'zod';
import { id } from '../../../bootstrap/input';

export const generatePreLessonBriefInput = z
  .object({
    force: z.boolean().optional(),
  })
  .strict();
export type GeneratePreLessonBriefInput = z.infer<typeof generatePreLessonBriefInput>;

export const preLessonExamSnapshotSchema = z
  .object({
    attempt_id: id,
    paper_title: z.string(),
    percent_score: z.number().min(0).max(100),
    cefr_level: z.string(),
    submitted_at: z.string(),
    weak_topics: z.array(z.string()),
  })
  .strict();

export const preLessonMetricsOutputSchema = z
  .object({
    latest_exam: preLessonExamSnapshotSchema.nullable(),
    fsrs_due_count: z.number().int().min(0),
    fsrs_at_risk_count: z.number().int().min(0),
    fsrs_top_lapses: z.array(z.string()),
    assignments_completed_count: z.number().int().min(0),
    assignments_pending_count: z.number().int().min(0),
    assignments_overdue_count: z.number().int().min(0),
    previous_lesson_date: z.string().nullable(),
    previous_lesson_next_steps: z.string(),
    recent_error_categories: z.array(z.string()),
  })
  .strict();

export const preLessonGapItemOutputSchema = z
  .object({
    area: z.string(),
    evidence: z.string(),
    action: z.string(),
  })
  .strict();

export const preLessonBriefContentOutputSchema = z
  .object({
    progress_highlights: z.array(z.string()),
    top_gaps: z.array(preLessonGapItemOutputSchema),
    warmup_script_5min: z.string(),
    suggested_agenda_focus: z.string(),
  })
  .strict();

export const preLessonBriefOutputSchema = z
  .object({
    lesson_id: id,
    enrollment_id: id,
    source_fingerprint: z.string(),
    is_stale: z.boolean(),
    metrics: preLessonMetricsOutputSchema,
    brief: preLessonBriefContentOutputSchema.nullable(),
    provider_name: z.string().nullable(),
    model_name: z.string().nullable(),
    generated_at: z.string().nullable(),
  })
  .strict();

export type PreLessonBriefOutput = z.infer<typeof preLessonBriefOutputSchema>;
