import { z } from 'zod';
import { httpsPublicUrl, id, instant, pageInput, text, version } from '../../bootstrap/input';
import {
  creditsOutput,
  lessonDisputeSummaryOutput,
  lessonOutput,
} from '../../bootstrap/output-schemas';
import {
  DISPUTE_DESCRIPTION_MAX_LENGTH,
  DISPUTE_OUTCOMES,
  DISPUTE_REASON_CODES,
  DISPUTE_RESOLUTION_NOTE_MAX_LENGTH,
  DISPUTE_STATUSES,
  LESSON_REASON_MAX_LENGTH,
  MAX_BATCH_HORIZON_MS,
  MAX_BATCH_SLOTS,
  SERIES_MIN_WEEKS,
  SERIES_MAX_WEEKS,
} from './scheduling.policy';

export { MAX_BATCH_SLOTS, MAX_BATCH_HORIZON_MS };

export const bookingOptionsQuery = z.object({ teacher_id: id }).strict();
export const bookingOptionsOutput = z
  .object({
    earliest_slot: instant,
    latest_slot: instant,
    credits: creditsOutput,
    lesson_kind: z.enum(['regular', 'diagnostic']).nullable(),
    first_paid_lesson_mentor_only: z.boolean().optional(),
    first_payment_confirmed: z.boolean().optional(),
    single_block: z.string().nullable(),
    series_block: z.string().nullable(),
    min_weeks: z.number().int(),
    max_weeks: z.number().int(),
    default_weeks: z.number().int(),
    week_options: z.array(z.number().int()),
  })
  .strict();

export const lessonDetailOutput = lessonOutput
  .extend({
    dispute: lessonDisputeSummaryOutput.nullable().optional(),
    actions: z
      .object({
        cancellation: z.enum(['release', 'consume']).nullable(),
        can_reschedule: z.boolean(),
        reschedule_block: z.string().nullable(),
        reschedule_limit: z.number().int().nullable(),
        reschedule_notice_hours: z.number().nullable(),
        reschedule_teacher_id: id.nullable(),
        can_edit_meeting: z.boolean(),
        can_report_teacher_no_show: z.boolean().optional(),
        can_open_dispute: z.boolean().optional(),
        dispute_window_ends_at: instant.nullable().optional(),
        reason_max_length: z.number().int().positive(),
        earliest_slot: instant,
        latest_slot: instant,
      })
      .strict(),
  })
  .strict();
export const availabilityInput = z
  .object({ teacher_id: id, starts_at: instant, ends_at: instant })
  .strict();
export const availabilityPatch = z
  .object({ starts_at: instant, ends_at: instant, version })
  .strict();
export const availabilityDelete = z.object({ version }).strict();
export const batchAvailabilitySlotInput = z
  .object({ starts_at: instant, ends_at: instant })
  .strict();
export const batchAvailabilityInput = z
  .object({
    teacher_id: id.optional(),
    slots: z.array(batchAvailabilitySlotInput).min(1).max(MAX_BATCH_SLOTS),
  })
  .strict();
export const blockDayInput = z
  .object({
    teacher_id: id.optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict();
export const slotQuery = z
  .object({
    teacher_id: id,
    enrollment_id: id.optional(),
    lesson_id: id.optional(),
    from: instant,
    to: instant,
  })
  .strict()
  .refine(({ enrollment_id, lesson_id }) => !enrollment_id || !lesson_id);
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
  .object({
    reason: text(LESSON_REASON_MAX_LENGTH),
    version,
    accept_late_charge: z.boolean().default(false),
  })
  .strict();
export const completionInput = z
  .object({ attendance: z.enum(['attended', 'no_show']), summary: text(5000), version })
  .strict();
export const meetingInput = z.object({ meeting_url: z.url().max(2048), version }).strict();
export const bulkMeetingLinkInput = z
  .object({
    meeting_url: z.url().max(2048).optional(),
    only_missing: z.boolean().default(true),
  })
  .strict();
export const lessonQuery = pageInput
  .extend({
    from: instant,
    to: instant,
    teacher_id: id.optional(),
    enrollment_id: id.optional(),
    status: z
      .enum(['scheduled', 'completed', 'no_show', 'teacher_no_show', 'cancelled'])
      .optional(),
  })
  .strict();
export const teacherIcsQuery = z.object({ from: instant, to: instant }).strict();
export const rescheduleInput = z
  .object({
    availability_id: id,
    starts_at: instant,
    version,
    reason: text(LESSON_REASON_MAX_LENGTH),
  })
  .strict();
export const seriesPreviewInput = z
  .object({
    enrollment_id: id,
    teacher_id: id,
    anchor_starts_at: instant,
    weeks: z.number().int().min(SERIES_MIN_WEEKS).max(SERIES_MAX_WEEKS).default(SERIES_MAX_WEEKS),
  })
  .strict();
export const seriesItemInput = z
  .object({
    week_index: z.number().int().min(1).max(SERIES_MAX_WEEKS),
    availability_id: id,
    starts_at: instant,
  })
  .strict();
export const seriesBookInput = z
  .object({
    enrollment_id: id,
    teacher_id: id,
    anchor_starts_at: instant,
    weeks_requested: z.number().int().min(SERIES_MIN_WEEKS).max(SERIES_MAX_WEEKS),
    items: z.array(seriesItemInput).min(SERIES_MIN_WEEKS).max(SERIES_MAX_WEEKS),
  })
  .strict();

export const teacherNoShowInput = z
  .object({
    version: version.optional(),
    reason: text(LESSON_REASON_MAX_LENGTH).optional(),
  })
  .strict();

export const createDisputeInput = z
  .object({
    reason_code: z.enum(DISPUTE_REASON_CODES),
    description: text(DISPUTE_DESCRIPTION_MAX_LENGTH),
    evidence_urls: z.array(httpsPublicUrl).max(10).default([]),
  })
  .strict();

export const disputeListQuery = pageInput
  .extend({
    status: z.enum(DISPUTE_STATUSES).optional(),
    lesson_id: id.optional(),
  })
  .strict();

export const resolveDisputeInput = z
  .object({
    outcome: z.enum(DISPUTE_OUTCOMES),
    resolution_note: text(DISPUTE_RESOLUTION_NOTE_MAX_LENGTH),
    target_lesson_status: z.enum(['teacher_no_show', 'cancelled']).default('teacher_no_show'),
    version: version.optional(),
  })
  .strict();
