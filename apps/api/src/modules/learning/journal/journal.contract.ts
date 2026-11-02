import { z } from 'zod';
import { id, instant, pageInput, searchText, text, version } from '../../../bootstrap/input';
import { pageOf } from '../../../bootstrap/output-schemas';

export const MAX_LESSON_FOLLOW_UPS = 10;
const expectedVersion = z.number().int().min(0).max(2147483647);
export const journalSourceKind = z.enum(['criterion', 'error', 'assignment']);
const sourceReference = z.object({ kind: journalSourceKind, id, version }).strict();
export const journalSourceOutput = sourceReference
  .extend({ label: z.string(), is_current: z.boolean() })
  .strict();
export const preparationInput = z
  .object({
    needs_help_with: text(3000),
    desired_outcome: text(2000),
    version: expectedVersion,
  })
  .strict();
export const agendaInput = z
  .object({
    focus: text(4000),
    preparation_version: version.nullable(),
    sources: z.array(sourceReference).max(3),
    version: expectedVersion,
  })
  .strict()
  .refine(
    (value) => new Set(value.sources.map((source) => source.kind)).size === value.sources.length,
  );
export const followUpInput = z
  .object({
    owner_role: z.enum(['student', 'teacher']),
    task: text(2000),
    due_at: instant,
  })
  .strict();
export const followUpCompletionInput = z.object({ version, result_text: text(2000) }).strict();
export const followUpCancellationInput = z.object({ version, reason: text(1000) }).strict();
export const sourceQuery = pageInput
  .extend({
    kind: journalSourceKind,
    q: searchText.optional(),
    limit: z.coerce.number().int().min(1).max(20).default(20),
  })
  .strict();
export const journalRevisionQuery = pageInput
  .extend({
    kind: z.enum(['preparation', 'agenda']),
    limit: z.coerce.number().int().min(1).max(20).default(20),
  })
  .strict();
export const preparationOutput = z
  .object({
    id,
    lesson_id: id,
    needs_help_with: z.string(),
    desired_outcome: z.string(),
    version,
    created_at: instant,
  })
  .strict();
export const agendaOutput = z
  .object({
    id,
    lesson_id: id,
    focus: z.string(),
    preparation_version: version.nullable(),
    sources: z.array(journalSourceOutput).max(3),
    version,
    created_at: instant,
  })
  .strict();
export const followUpOutput = z
  .object({
    id,
    lesson_id: id,
    sequence_no: z.number().int().min(1).max(MAX_LESSON_FOLLOW_UPS),
    owner_role: z.enum(['student', 'teacher']),
    assignee_id: id,
    task: z.string(),
    due_at: instant,
    status: z.enum(['open', 'completed', 'cancelled']),
    result_text: z.string().nullable(),
    cancellation_reason: z.string().nullable(),
    version,
    created_at: instant,
    closed_at: instant.nullable(),
    overdue: z.boolean(),
    can_complete: z.boolean(),
    can_cancel: z.boolean(),
  })
  .strict();
export const journalOutput = z
  .object({
    lesson_id: id,
    preparation: preparationOutput.nullable(),
    agenda: agendaOutput.nullable(),
    preparation_used: preparationOutput.nullable(),
    preparation_changed: z.boolean(),
    follow_up_actions: z.array(followUpOutput).max(MAX_LESSON_FOLLOW_UPS),
    can_prepare: z.boolean(),
    can_set_agenda: z.boolean(),
    can_create_follow_up: z.boolean(),
    can_link_learning_sources: z.boolean(),
    server_time: instant,
  })
  .strict();
export const journalSourcePage = pageOf(
  journalSourceOutput.extend({ created_at: instant }).strict(),
);
export const journalRevisionsOutput = pageOf(
  z.discriminatedUnion('kind', [
    preparationOutput.extend({ kind: z.literal('preparation') }).strict(),
    agendaOutput.extend({ kind: z.literal('agenda') }).strict(),
  ]),
);
export type PreparationInput = z.infer<typeof preparationInput>;
export type AgendaInput = z.infer<typeof agendaInput>;
export type FollowUpInput = z.infer<typeof followUpInput>;
export type SourceQuery = z.infer<typeof sourceQuery>;
export type JournalRevisionQuery = z.infer<typeof journalRevisionQuery>;
export type JournalSource = z.infer<typeof journalSourceOutput>;
