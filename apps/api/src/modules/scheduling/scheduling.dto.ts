import { z } from 'zod';
import { id, instant, pageInput, text, version } from '../../bootstrap/input';
export const availabilityInput = z
  .object({ teacher_id: id, starts_at: instant, ends_at: instant })
  .strict();
export const availabilityPatch = z
  .object({ starts_at: instant, ends_at: instant, version })
  .strict();
export const availabilityDelete = z.object({ version }).strict();
export const slotQuery = z.object({ teacher_id: id, from: instant, to: instant }).strict();
export const availabilityQuery = pageInput
  .extend({
    teacher_id: id.optional(),
    from: instant,
    to: instant,
  })
  .strict();
export const bookingInput = z
  .object({ enrollment_id: id, availability_id: id, starts_at: instant })
  .strict();
export const cancellationInput = z
  .object({ reason: text(1000), version, accept_late_charge: z.boolean().default(false) })
  .strict();
export const completionInput = z
  .object({ attendance: z.enum(['attended', 'no_show']), summary: text(5000), version })
  .strict();
export const meetingInput = z.object({ meeting_url: z.url().max(2048), version }).strict();
export const lessonQuery = pageInput
  .extend({
    from: instant,
    to: instant,
    status: z.enum(['scheduled', 'completed', 'no_show', 'cancelled']).optional(),
  })
  .strict();
export const rescheduleInput = z
  .object({ availability_id: id, starts_at: instant, version, reason: text(1000) })
  .strict();
export const seriesPreviewInput = z
  .object({
    enrollment_id: id,
    teacher_id: id,
    anchor_starts_at: instant,
    weeks: z.number().int().min(2).max(4).default(4),
  })
  .strict();
export const seriesItemInput = z
  .object({ week_index: z.number().int().min(1).max(4), availability_id: id, starts_at: instant })
  .strict();
export const seriesBookInput = z
  .object({
    enrollment_id: id,
    teacher_id: id,
    anchor_starts_at: instant,
    weeks_requested: z.number().int().min(2).max(4),
    items: z.array(seriesItemInput).min(2).max(4),
  })
  .strict();
