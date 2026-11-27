import { z } from 'zod';
import { id, instant, text, version } from '../../../bootstrap/input';
import { ONBOARDING_POLICIES, ONBOARDING_STATUSES } from '../../academics/onboarding.policy';
import { PRACTICE_SESSION_STATUSES } from '../../ai/ai-practice.dto';
import {
  KANBAN_COLUMNS,
  KANBAN_ORIGINS,
  KANBAN_PRIORITIES,
  KANBAN_SOURCE_REF_TYPES,
} from '../domain/kanban-policy';
import { SKILLS } from '../domain/learning-policy';

const count = z.number().int().nonnegative();

export const kanbanOrigin = z.enum(KANBAN_ORIGINS);
export const kanbanSourceRefType = z.enum(KANBAN_SOURCE_REF_TYPES);
export const kanbanColumn = z.enum(KANBAN_COLUMNS);
export const kanbanPriority = z.enum(KANBAN_PRIORITIES);
export const kanbanSkill = z.enum(SKILLS);

export const kanbanBoardQuery = z
  .object({
    include_archived: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
  })
  .strict();

export const kanbanSubtaskOutput = z
  .object({
    id,
    card_id: id,
    title: z.string(),
    is_done: z.boolean(),
    position: count,
    created_at: instant,
  })
  .strict();

export const createKanbanSubtaskInput = z
  .object({
    title: text(200),
  })
  .strict();

export const updateKanbanSubtaskInput = z
  .object({
    title: text(200).optional(),
    is_done: z.boolean().optional(),
    position: z.number().int().min(0).max(2147483647).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined || value.is_done !== undefined || value.position !== undefined,
    'At least one subtask field must be provided',
  );

export const kanbanCardOutput = z
  .object({
    id,
    enrollment_id: id,
    student_id: id,
    origin: kanbanOrigin,
    source_ref_type: kanbanSourceRefType.nullable(),
    source_ref_id: z.string().nullable(),
    column_status: kanbanColumn,
    stored_column_status: kanbanColumn,
    position: count,
    title: z.string(),
    notes: z.string(),
    skill: kanbanSkill.nullable(),
    priority: kanbanPriority,
    due_date: z.iso.date().nullable(),
    linked_plan_item_id: id.nullable(),
    archived_at: instant.nullable(),
    dismissed_at: instant.nullable(),
    version,
    created_at: instant,
    updated_at: instant,
    allowed_target_columns: z.array(kanbanColumn),
    cta_path: z.string().nullable(),
    stage_status: z.enum(['not_started', 'in_progress', 'completed']).nullable(),
    evidence_count: count.nullable(),
    min_evidence_count: count.nullable(),
    submission_state: z
      .enum(['not_submitted', 'submitted', 'reviewed', 'revision_requested', 'revision_expired'])
      .nullable(),
    assignment_score: z.number().min(0).max(100).nullable(),
    ai_session_status: z.enum(PRACTICE_SESSION_STATUSES).nullable(),
    due_review_count: count.nullable(),
    subtask_done_count: count,
    subtask_total_count: count,
    subtasks: z.array(kanbanSubtaskOutput),
  })
  .strict();

export const createKanbanCardInput = z
  .object({
    title: text(200),
    notes: z.string().trim().max(2000).default(''),
    column_status: kanbanColumn.default('todo'),
    skill: kanbanSkill.nullable().default(null),
    priority: kanbanPriority.default('normal'),
    due_date: z.iso.date().nullable().default(null),
    linked_plan_item_id: id.nullable().default(null),
  })
  .strict();

export const updateKanbanCardInput = z
  .object({
    title: text(200).optional(),
    notes: z.string().trim().max(2000).optional(),
    skill: kanbanSkill.nullable().optional(),
    priority: kanbanPriority.optional(),
    due_date: z.iso.date().nullable().optional(),
    linked_plan_item_id: id.nullable().optional(),
    dismissed: z.boolean().optional(),
    version,
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.notes !== undefined ||
      value.skill !== undefined ||
      value.priority !== undefined ||
      value.due_date !== undefined ||
      value.linked_plan_item_id !== undefined ||
      value.dismissed !== undefined,
    'At least one card field must be provided',
  );

export const moveKanbanCardInput = z
  .object({
    column_status: kanbanColumn,
    prev_card_id: id.nullable().optional(),
    next_card_id: id.nullable().optional(),
    version,
  })
  .strict();

export const kanbanCardVersionOptionalInput = z
  .object({
    version: version.optional(),
  })
  .strict();

export const affectedPositionOutput = z
  .object({
    id,
    position: count,
  })
  .strict();

export const moveKanbanCardOutput = z
  .object({
    card: kanbanCardOutput,
    affected_positions: z.array(affectedPositionOutput),
  })
  .strict();

export const kanbanBoardSummaryOutput = z
  .object({
    total: count,
    todo: count,
    in_progress: count,
    in_review: count,
    done: count,
    archived: count,
  })
  .strict();

export const kanbanPlanOptionOutput = z
  .object({
    id,
    sequence_no: z.number().int().positive(),
    skill: kanbanSkill,
    objective: z.string(),
  })
  .strict();

export const kanbanBoardOutput = z
  .object({
    enrollment_id: id,
    enrollment_status: z.enum(['active', 'paused', 'closed']),
    onboarding_policy: z.enum(ONBOARDING_POLICIES),
    onboarding_status: z.enum(ONBOARDING_STATUSES),
    can_edit: z.boolean(),
    roadmap_ready: z.boolean(),
    ai_ready: z.boolean(),
    ai_block_reason: z
      .enum(['ai_disabled', 'consent_required', 'enrollment_paused', 'enrollment_closed'])
      .nullable(),
    wip_limit: z.number().int().positive(),
    published_plan: z
      .object({
        id,
        revision: version,
        goal: z.string(),
      })
      .strict()
      .nullable(),
    plan_items: z.array(kanbanPlanOptionOutput),
    cards: z.array(kanbanCardOutput),
    summary: kanbanBoardSummaryOutput,
    last_ai_synced_at: instant.nullable(),
  })
  .strict();

export type KanbanBoardQuery = z.infer<typeof kanbanBoardQuery>;
export type CreateKanbanCardInput = z.infer<typeof createKanbanCardInput>;
export type UpdateKanbanCardInput = z.infer<typeof updateKanbanCardInput>;
export type MoveKanbanCardInput = z.infer<typeof moveKanbanCardInput>;
export type KanbanCardVersionOptionalInput = z.infer<typeof kanbanCardVersionOptionalInput>;
export type CreateKanbanSubtaskInput = z.infer<typeof createKanbanSubtaskInput>;
export type UpdateKanbanSubtaskInput = z.infer<typeof updateKanbanSubtaskInput>;
export type KanbanSubtaskView = z.infer<typeof kanbanSubtaskOutput>;
export type KanbanCardView = z.infer<typeof kanbanCardOutput>;
export type KanbanBoardView = z.infer<typeof kanbanBoardOutput>;
export type MoveKanbanCardView = z.infer<typeof moveKanbanCardOutput>;
