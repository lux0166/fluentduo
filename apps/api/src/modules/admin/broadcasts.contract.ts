import { z } from 'zod';
import { id, pageInput, text } from '../../bootstrap/input';
import { pageOf } from '../../bootstrap/output-schemas';

export const BROADCAST_AUDIENCES = ['all', 'students', 'teachers'] as const;
export type BroadcastAudience = (typeof BROADCAST_AUDIENCES)[number];

export const createBroadcastInput = z
  .object({
    target_audience: z.enum(BROADCAST_AUDIENCES),
    title: text(200),
    body: text(4000),
    send_email: z.boolean().default(false),
  })
  .strict();

export const broadcastOutput = z
  .object({
    id,
    target_audience: z.enum(BROADCAST_AUDIENCES),
    title: z.string(),
    body: z.string(),
    send_email: z.boolean(),
    recipient_count: z.number().int().min(0),
    created_by: id,
    created_by_name: z.string().nullable(),
    sent_at: z.string(),
  })
  .strict();

export const broadcastListQuery = pageInput;
export const broadcastListOutput = pageOf(broadcastOutput);

export type CreateBroadcastInput = z.infer<typeof createBroadcastInput>;
export type BroadcastOutput = z.infer<typeof broadcastOutput>;
export type BroadcastListQuery = z.infer<typeof broadcastListQuery>;
