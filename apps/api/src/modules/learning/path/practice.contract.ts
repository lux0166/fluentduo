import { z } from 'zod';
import { id, instant, pageInput, text, version } from '../../../bootstrap/input';
import { competencyCode } from './content.contract';
export const errorInput = z
  .object({
    source_kind: z.enum(['submission', 'lesson']),
    source_id: id,
    source_version: version,
    competency_code: competencyCode,
    excerpt: text(2000),
    correction: text(2000),
    content_id: id,
  })
  .strict();
export const errorEdit = z.object({ version, status: z.literal('archived') }).strict();
export const errorCreated = z.object({ id, item_id: id }).strict();
export const errorOutput = z
  .object({
    id,
    source_kind: z.enum(['submission', 'lesson']),
    source_id: id,
    source_version: version,
    competency_code: competencyCode,
    excerpt: z.string(),
    correction: z.string(),
    status: z.enum(['active', 'archived']),
    version,
    created_at: instant,
    source_valid: z.boolean(),
    item_id: id,
    content_id: id,
  })
  .strict();
export const errorPage = z
  .object({ items: z.array(errorOutput), next_cursor: z.string().nullable() })
  .strict();
export const errorQuery = pageInput;
export const attemptInput = z.object({ answer_index: z.number().int().min(0).max(5) }).strict();
export const attemptOutput = z
  .object({
    id,
    correct: z.boolean(),
    explanation: z.string(),
    next_due_at: instant,
    stage: z.number().int().min(0).max(3),
  })
  .strict();
export const practiceItemOutput = z
  .object({
    id,
    prompt: z.string(),
    options: z.array(z.string()),
    title: z.string(),
    estimated_minutes: z.number().int(),
    source_valid: z.boolean(),
    latest_attempt: z.object({ id, correct: z.boolean(), created_at: instant }).strict().nullable(),
    next_due_at: instant,
  })
  .strict();
export const todayQuery = z
  .object({ budget_minutes: z.coerce.number().int().min(5).max(60).default(15) })
  .strict();
export const todayOutput = z
  .object({
    assignments: z.array(
      z
        .object({
          assignment_id: id,
          title: z.string(),
          estimated_minutes: z.number().int(),
          due_at: instant,
          reason_code: z.literal('assigned_goal_task'),
        })
        .strict(),
    ),
    items: z.array(
      z
        .object({
          item_id: id,
          title: z.string(),
          estimated_minutes: z.number().int(),
          next_due_at: instant,
          reason_code: z.literal('review_due'),
        })
        .strict(),
    ),
    budget_minutes: z.number().int(),
    used_minutes: z.number().int(),
    deferred_count: z.number().int(),
    reason_code: z.enum(['no_due_items', 'budget_too_small']).nullable(),
  })
  .strict();
export type ErrorInput = z.infer<typeof errorInput>;
