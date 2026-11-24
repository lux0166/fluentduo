import { z } from 'zod';
import { id, instant, pageInput, version } from '../../bootstrap/input';
import { pageOf } from '../../bootstrap/output-schemas';

export const LEARNING_HISTORY_ACTIONS = [
  'learning_goal.links_updated',
  'learning_goal.evidence_recorded',
  'learning_plan.created',
  'learning_plan.updated',
  'learning_plan.published',
  'learning_plan.retired',
  'learning_plan.stage_progress_updated',
  'learning_plan.adapted',
  'assessment.created',
  'assessment.updated',
  'assessment.published',
  'assessment.correction_created',
  'assignment.created',
  'submission.updated',
  'submission.reviewed',
  'submission.revision_requested',
  'submission.revision_cancelled',
  'reassessment.created',
  'reassessment.completed',
  'reassessment.cancelled',
  'lesson.booked',
  'lesson.cancelled',
  'lesson.rescheduled',
  'lesson.completed',
  'lesson.meeting_updated',
  'lesson_agenda.updated',
  'lesson_note.updated',
  'lesson_note.completed',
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
    mode: z.enum(['pace_delay', 'skill_gap', 'accelerated']).optional(),
    shift_days: z.number().int().min(-180).max(365).optional(),
    focus_skill: z.enum(['listening', 'speaking', 'reading', 'writing']).optional(),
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
