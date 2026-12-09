import { z } from 'zod';
import { id, pageInput, text, version } from '../../bootstrap/input';

export const SUPPORT_CATEGORIES = [
  'billing',
  'scheduling',
  'technical',
  'teacher_change',
  'complaint',
  'other',
] as const;

export const SUPPORT_TICKET_STATUSES = [
  'open',
  'in_progress',
  'waiting_user',
  'resolved',
  'closed',
] as const;

export const SUPPORT_TICKET_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;

export const chatThreadQuery = pageInput;

export const chatMessagesQuery = pageInput;

export const chatMessageCreateInput = z
  .object({
    body: text(4000),
    attachment_id: id.optional(),
  })
  .strict();

export const chatUnreadCountOutput = z
  .object({
    unread_chat_count: z.number().int().nonnegative(),
    unread_threads_count: z.number().int().nonnegative(),
  })
  .strict();

export const createSupportTicketInput = z
  .object({
    category: z.enum(SUPPORT_CATEGORIES),
    subject: text(200),
    body: text(4000),
    priority: z.enum(SUPPORT_TICKET_PRIORITIES).default('normal'),
    enrollment_id: id.optional(),
    lesson_id: id.optional(),
    requester_role: z.enum(['student', 'teacher']).optional(),
  })
  .strict();

export const supportTicketQuery = pageInput
  .extend({
    status: z.enum(SUPPORT_TICKET_STATUSES).optional(),
    category: z.enum(SUPPORT_CATEGORIES).optional(),
    priority: z.enum(SUPPORT_TICKET_PRIORITIES).optional(),
    assigned_to: id.optional(),
    q: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const createSupportTicketMessageInput = z
  .object({
    body: text(4000),
    is_internal_note: z.boolean().optional().default(false),
  })
  .strict();

export const patchSupportTicketInput = z
  .object({
    version,
    status: z.enum(SUPPORT_TICKET_STATUSES).optional(),
    priority: z.enum(SUPPORT_TICKET_PRIORITIES).optional(),
    assigned_to: id.nullable().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.status !== undefined || value.priority !== undefined || value.assigned_to !== undefined,
    'At least one ticket field must be provided',
  );
