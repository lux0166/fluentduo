import { z } from 'zod';
import { id, instant, pageInput, version } from '../../bootstrap/input';
import { pageOf } from '../../bootstrap/output-schemas';

export const LEARNING_HISTORY_ACTIONS = [
  'learning_plan.created',
  'learning_plan.updated',
  'learning_plan.published',
  'learning_plan.retired',
  'learning_plan.stage_progress_updated',
  'learning_plan.adapted',
  'learning_plan.criteria_updated',
  'learning_plan.observed',
  'learning_plan.recommendation_decided',
  'learning_plan.criterion_confirmed',
  'learning_plan.improvement_started',
  'learning_plan.reassessment_released',
  'learning_plan.improvement_concluded',
  'learning_plan.improvement_cancelled',
  'assessment.created',
  'assessment.updated',
  'assessment.published',
  'assessment.correction_created',
  'assignment.created',
  'submission.updated',
  'submission.reviewed',
  'lesson.booked',
  'lesson.cancelled',
  'lesson.completed',
  'lesson.meeting_updated',
  'lesson_note.updated',
  'lesson_note.completed',
  'lesson_preparation.created',
  'lesson_agenda.created',
  'lesson_follow_up.created',
  'lesson_follow_up.completed',
  'lesson_follow_up.cancelled',
] as const;
const entityType = z.enum(['lesson', 'learning_plan', 'assessment', 'assignment', 'submission']);
export const learningHistoryQuery = pageInput
  .extend({
    entity_type: entityType.optional(),
    entity_id: id.optional(),
    from: instant.optional(),
    to: instant.optional(),
  })
  .strict();
export const learningHistoryMetadata = z
  .object({
    version: version.optional(),
    previous_version: z.number().int().min(0).max(2147483647).optional(),
    revision: version.optional(),
    reason: z.string().max(2000).optional(),
    supersedes_id: id.optional(),
    previous_score: z.number().min(0).max(100).nullable().optional(),
    new_score: z.number().min(0).max(100).optional(),
    attendance: z.enum(['attended', 'no_show']).optional(),
    policy: z.enum(['refundable', 'late']).optional(),
    item_id: id.optional(),
    source_plan_id: id.optional(),
    cycle_id: id.optional(),
    action_id: id.optional(),
    preparation_version: version.nullable().optional(),
    owner_role: z.enum(['student', 'teacher']).optional(),
    follow_up_status: z.enum(['open', 'completed', 'cancelled']).optional(),
    shift_days: z.number().int().min(1).max(365).optional(),
    status: z.enum(['not_started', 'in_progress', 'completed']).optional(),
    previous_status: z.enum(['not_started', 'in_progress', 'completed']).optional(),
  })
  .strict();
export const learningHistoryEvent = z
  .object({
    id,
    actor_id: id.nullable(),
    actor_display_name: z.string().nullable(),
    action: z.enum(LEARNING_HISTORY_ACTIONS),
    entity_type: entityType,
    entity_id: id,
    safe_metadata: learningHistoryMetadata,
    created_at: instant,
  })
  .strict();
export const learningHistoryOutput = pageOf(learningHistoryEvent);
export type LearningHistoryInput = z.infer<typeof learningHistoryQuery>;
