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
  isValidIanaTimezone,
  isValidLessonDuration,
  LESSON_REASON_MAX_LENGTH,
  MAX_BATCH_HORIZON_MS,
  MAX_BATCH_SLOTS,
  SERIES_DEFAULT_WEEKS,
  SERIES_MAX_ITEMS,
  SERIES_MIN_WEEKS,
  SERIES_MAX_WEEKS,
} from './scheduling.policy';

export { MAX_BATCH_SLOTS, MAX_BATCH_HORIZON_MS };

export const SUBSTITUTE_REQUEST_STATUSES = [
  'open',
  'accepted_by_teacher',
  'approved',
  'rejected',
  'cancelled',
] as const;

const lessonDurationInput = z.coerce
  .number()
  .int()
  .refine(isValidLessonDuration, { message: 'INVALID_LESSON_DURATION' });

const ianaTimezoneInput = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine(isValidIanaTimezone, { message: 'INVALID_TIMEZONE' });

export const bookingOptionsQuery = z.object({ teacher_id: id }).strict();
export const bookingOptionsOutput = z
  .object({
    earliest_slot: instant,
    latest_slot: instant,
    lesson_duration_minutes: z.number().int().positive(),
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
        refund_notice_hours: z.number().nullable().optional(),
        noshow_grace_minutes: z.number().int().min(0).optional(),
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
    duration_minutes: lessonDurationInput.optional(),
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
  .object({
    enrollment_id: id,
    availability_id: id,
    starts_at: instant,
    duration_minutes: lessonDurationInput.optional(),
  })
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
export const publicTeacherAvailabilityPreviewQuery = z
  .object({
    days: z.coerce.number().int().min(1).max(14).default(7),
    duration_minutes: lessonDurationInput.optional(),
  })
  .strict();
export const publicTeacherAvailabilityPreviewOutput = z
  .object({
    teacher_id: id,
    timezone: z.string(),
    duration_minutes: z.number().int().positive(),
    window_starts_at: instant,
    window_ends_at: instant,
    slots: z.array(
      z
        .object({
          starts_at: instant,
          ends_at: instant,
        })
        .strict(),
    ),
  })
  .strict();
export const studentCalendarFeedTokenOutput = z
  .object({
    token: z.string(),
    feed_url: z.string(),
    webcal_url: z.string(),
    created_at: instant,
    rotated_at: instant,
  })
  .strict();
export const rescheduleInput = z
  .object({
    availability_id: id,
    starts_at: instant,
    version,
    reason: text(LESSON_REASON_MAX_LENGTH),
  })
  .strict();
const seriesWeekdaysInput = z.array(z.number().int().min(0).max(6)).min(1).max(7).optional();

export const seriesPreviewInput = z
  .object({
    enrollment_id: id,
    teacher_id: id,
    anchor_starts_at: instant,
    weeks: z
      .number()
      .int()
      .min(SERIES_MIN_WEEKS)
      .max(SERIES_MAX_WEEKS)
      .default(SERIES_DEFAULT_WEEKS),
    weekdays: seriesWeekdaysInput,
  })
  .strict();
export const seriesItemInput = z
  .object({
    week_index: z.number().int().min(1).max(SERIES_MAX_ITEMS),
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
    weekdays: seriesWeekdaysInput,
    items: z.array(seriesItemInput).min(SERIES_MIN_WEEKS).max(SERIES_MAX_ITEMS),
  })
  .strict();

export const seriesSlotPreviewDtoOutput = z
  .object({
    week_index: z.number().int().min(1).max(SERIES_MAX_ITEMS),
    starts_at: instant,
    ends_at: instant,
    availability_id: id.nullable(),
    status: z.enum(['available', 'conflict', 'outside_availability', 'outside_window']),
    conflict_reason: z.string().nullable(),
  })
  .strict();
export const seriesPreviewDtoOutput = z
  .object({
    enrollment_id: id,
    teacher_id: id,
    anchor_starts_at: instant,
    weekday: z.number().int().min(0).max(6),
    weekdays: z.array(z.number().int().min(0).max(6)).optional(),
    local_time: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
    weeks_requested: z.number().int().min(SERIES_MIN_WEEKS).max(SERIES_MAX_WEEKS),
    credits_available: z.number().int().min(0),
    max_bookable_items: z.number().int().min(0),
    onboarding_status: z.enum(['not_required', 'pending_diagnostic', 'completed']),
    onboarding_blocked: z.boolean(),
    slots: z.array(seriesSlotPreviewDtoOutput),
  })
  .strict();
export const seriesDtoOutput = z
  .object({
    id,
    enrollment_id: id,
    teacher_id: id,
    weekday: z.number().int().min(0).max(6),
    weekdays: z.array(z.number().int().min(0).max(6)).optional(),
    local_time: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
    weeks_requested: z.number().int().min(SERIES_MIN_WEEKS).max(SERIES_MAX_WEEKS),
    created_at: instant,
    lessons: z.array(lessonOutput),
    credits: creditsOutput,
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

export const availabilityRuleQuery = z
  .object({
    teacher_id: id.optional(),
  })
  .strict();

const localClockTime = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);

export const availabilityRuleInput = z
  .object({
    teacher_id: id.optional(),
    weekday: z.number().int().min(0).max(6),
    local_start: localClockTime,
    local_end: localClockTime,
    timezone: ianaTimezoneInput.optional(),
    effective_from: z.iso.date().optional(),
    effective_until: z.iso.date().nullable().optional(),
    materialize_days: z.number().int().min(1).max(56).default(35),
  })
  .strict();

export const materializeRulesInput = z
  .object({
    teacher_id: id.optional(),
    horizon_days: z.number().int().min(1).max(56).default(35),
  })
  .strict();

export const availabilityRuleOutput = z
  .object({
    id,
    teacher_id: id,
    weekday: z.number().int().min(0).max(6),
    local_start: localClockTime,
    local_end: localClockTime,
    timezone: z.string(),
    active: z.boolean(),
    effective_from: z.iso.date(),
    effective_until: z.iso.date().nullable(),
    created_at: instant,
    updated_at: instant,
  })
  .strict();

export const availabilityRuleListOutput = z
  .object({
    items: z.array(availabilityRuleOutput),
  })
  .strict();

export const availabilityRuleCreateOutput = z
  .object({
    rule: availabilityRuleOutput,
    materialized_count: z.number().int().nonnegative(),
    skipped_count: z.number().int().nonnegative(),
  })
  .strict();

export const materializeRulesOutput = z
  .object({
    created_count: z.number().int().nonnegative(),
    skipped_count: z.number().int().nonnegative(),
  })
  .strict();

export const createSubstituteRequestInput = z
  .object({
    reason: text(LESSON_REASON_MAX_LENGTH),
  })
  .strict();

export const substituteRequestListQuery = pageInput
  .extend({
    status: z.enum(SUBSTITUTE_REQUEST_STATUSES).optional(),
    lesson_id: id.optional(),
  })
  .strict();

export const claimSubstituteRequestInput = z
  .object({
    version: version.optional(),
  })
  .strict();

export const cancelSubstituteRequestInput = z
  .object({
    version: version.optional(),
  })
  .strict();

export const approveSubstituteRequestInput = z
  .object({
    candidate_teacher_id: id.optional(),
    review_note: z
      .union([z.string().trim().max(1000), z.literal('')])
      .transform((value) => (value === '' ? undefined : value))
      .optional(),
    version: version.optional(),
  })
  .strict();

export const rejectSubstituteRequestInput = z
  .object({
    review_note: z
      .union([z.string().trim().max(1000), z.literal('')])
      .transform((value) => (value === '' ? undefined : value))
      .optional(),
    version: version.optional(),
  })
  .strict();

export const substituteRequestOutput = z
  .object({
    id,
    lesson_id: id,
    requested_by_teacher_id: id,
    requested_by_teacher_name: z.string(),
    candidate_teacher_id: id.nullable(),
    candidate_teacher_name: z.string().nullable(),
    reason: z.string(),
    status: z.enum(SUBSTITUTE_REQUEST_STATUSES),
    review_note: z.string().nullable(),
    approved_by: id.nullable(),
    reviewed_at: instant.nullable(),
    version,
    created_at: instant,
    lesson_starts_at: instant,
    lesson_ends_at: instant,
    duration_minutes: z.number().int().positive(),
    lesson_status: z.enum(['scheduled', 'completed', 'no_show', 'teacher_no_show', 'cancelled']),
    student_id: id,
    student_display_name: z.string(),
    course_title_snapshot: z.string(),
  })
  .strict();
