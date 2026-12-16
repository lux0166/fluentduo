import { z } from 'zod';
import { ERROR_CATEGORIES, SKILLS } from '../modules/learning/learning.public';
import {
  LESSON_KINDS,
  ONBOARDING_POLICIES,
  ONBOARDING_STATUSES,
} from '../modules/academics/onboarding.policy';
import {
  criterionScoreOutput,
  goalRequirementOutput,
  rubricMetadataOutput,
} from '../modules/learning/presentation/rubric.contract';
import {
  SUPPORT_CATEGORIES,
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_STATUSES,
} from '../modules/messaging/messaging.dto';
import { DISPUTE_REASON_CODES, DISPUTE_STATUSES } from '../modules/scheduling/scheduling.policy';
import { id, instant, version } from './input';
import { ADMIN_PERMISSIONS } from '../shared/authorization/permissions';
import { VALIDATION_CODES } from '../shared/errors/app-error';

const score = z.number().min(0).max(100);
const count = z.number().int().nonnegative();
const money = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const role = z.enum(['admin', 'teacher', 'student']);
const adminPermission = z.enum(ADMIN_PERMISSIONS);
const skill = z.enum(SKILLS);
const onboardingPolicy = z.enum(ONBOARDING_POLICIES);
const onboardingStatus = z.enum(ONBOARDING_STATUSES);
const lessonKind = z.enum(LESSON_KINDS);
const errorCategory = z.enum(ERROR_CATEGORIES);
export const pageOf = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), next_cursor: z.string().nullable() }).strict();

export const userAdminRoleOutput = z
  .object({
    id,
    slug: z.string(),
    name: z.string(),
  })
  .strict();

export const userOutput = z
  .object({
    id,
    email: z.email(),
    display_name: z.string(),
    status: z.enum(['active', 'blocked']),
    must_change_password: z.boolean(),
    version,
    created_at: instant,
    roles: z.array(role).min(1).max(3),
    permissions: z.array(adminPermission),
    admin_roles: z.array(userAdminRoleOutput),
    mfa_enabled: z.boolean().optional(),
    mfa_verified: z.boolean().optional(),
    mfa_policy_required: z.boolean().optional(),
  })
  .strict();
export const csrfOutput = z.object({ csrf_token: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const sessionOutput = z
  .object({
    user: userOutput,
    csrf_token: csrfOutput.shape.csrf_token,
    mfa_required: z.boolean().optional(),
  })
  .strict();
export const mfaStatusOutput = z
  .object({
    enabled: z.boolean(),
    enabled_at: instant.nullable(),
    recovery_codes_remaining: count,
    mfa_policy_required: z.boolean(),
  })
  .strict();
export const mfaSetupOutput = z
  .object({
    secret: z.string(),
    otpauth_uri: z.string(),
    recovery_codes: z.array(z.string()),
  })
  .strict();
export const mfaVerifyOutput = z
  .object({
    enabled: z.boolean(),
    enabled_at: instant.nullable(),
  })
  .strict();
export const mfaChallengeOutput = z
  .object({
    mfa_verified: z.boolean(),
    user: userOutput,
  })
  .strict();
export const oauthCallbackOutput = z
  .object({
    user: userOutput,
    csrf_token: csrfOutput.shape.csrf_token,
    mfa_required: z.boolean(),
    redirect_to: z.string(),
  })
  .strict();
export const passwordResetRequestOutput = z.object({ accepted: z.boolean() }).strict();
export const sessionDeviceOutput = z
  .object({
    id,
    device_label: z.string().nullable(),
    ip_address: z.string().nullable(),
    created_at: instant,
    last_seen_at: instant,
    expires_at: instant,
    is_current: z.boolean(),
  })
  .strict();
export const sessionDeviceListOutput = z
  .object({
    items: z.array(sessionDeviceOutput),
  })
  .strict();
export const dailyStudyMinutesOutput = z.union([
  z.literal(15),
  z.literal(30),
  z.literal(45),
  z.literal(60),
  z.literal(90),
  z.literal(120),
]);

export const studentOutput = z
  .object({
    user_id: id,
    display_name: z.string(),
    contact: z.string().nullable(),
    target_description: z.string(),
    timezone: z.string(),
    weekly_study_goal_days: z.number().int().min(1).max(7),
    daily_study_minutes: dailyStudyMinutesOutput.optional(),
    study_purposes: z.array(z.string()).optional(),
    evening_reminder_enabled: z.boolean().optional(),
    cefr_target: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']).nullable().optional(),
    target_deadline: z.iso.date().nullable().optional(),
    preferred_skills: z
      .array(z.enum(['speaking', 'listening', 'reading', 'writing', 'vocabulary']))
      .optional(),
    version,
  })
  .strict();
export const certificationItemOutput = z
  .object({
    title: z.string(),
    issuer: z.string().nullable().optional(),
    year: z.number().int().nullable().optional(),
  })
  .strict();

export const pendingTeacherProfileOutput = z
  .object({
    bio: z.string().optional(),
    headline: z.string().nullable().optional(),
    specialties: z.string().optional(),
    experience_years: count.optional(),
    languages: z.array(z.string()).optional(),
    intro_video_url: z.string().nullable().optional(),
    certifications: z.array(certificationItemOutput).optional(),
    is_listed_publicly: z.boolean().optional(),
  })
  .strict();

export const syllabusItemOutput = z
  .object({
    title: z.string(),
    description: z.string().nullable().optional(),
    lessons_count: z.number().int().positive().nullable().optional(),
  })
  .strict();

export const teacherOutput = z
  .object({
    id,
    display_name: z.string(),
    headline: z.string().nullable(),
    bio: z.string(),
    specialties: z.string(),
    timezone: z.string(),
    created_at: instant,
    avatar_url: z.string().nullable().optional(),
    experience_years: count.optional(),
    languages: z.array(z.string()).optional(),
    certifications: z.array(certificationItemOutput).optional(),
    intro_video_url: z.string().nullable().optional(),
    avg_rating: z.number().min(0).max(5).nullable().optional(),
    review_count: count.optional(),
    upcoming_slots_count: count.optional(),
    next_slot_at: instant.nullable().optional(),
  })
  .strict();
export const teacherProfileOutput = z
  .object({
    user_id: id,
    display_name: z.string(),
    bio: z.string(),
    headline: z.string().nullable(),
    specialties: z.string(),
    experience_years: count,
    languages: z.array(z.string()),
    intro_video_url: z.string().nullable(),
    certifications: z.array(certificationItemOutput),
    avatar_r2_key: z.string().nullable(),
    avatar_url: z.string().nullable(),
    is_listed_publicly: z.boolean(),
    pending_profile_json: pendingTeacherProfileOutput.nullable(),
    profile_review_status: z.enum(['approved', 'pending_review', 'rejected']),
    profile_review_note: z.string().nullable(),
    avg_rating: z.number().min(0).max(5).nullable(),
    review_count: count,
    timezone: z.string(),
    buffer_minutes: z.number().int().min(0).max(30),
    max_lessons_per_day: z.number().int().min(1).max(20).nullable(),
    default_meeting_url: z.string().nullable(),
    version,
  })
  .strict();
export const teacherPayoutAccountOutput = z
  .object({
    user_id: id,
    bank_bin: z.string().nullable(),
    bank_name: z.string().nullable(),
    bank_account_number: z.string().nullable(),
    bank_account_holder: z.string().nullable(),
    version,
  })
  .strict();
export const adminTeacherProfileOutput = z
  .object({
    user_id: id,
    display_name: z.string(),
    bio: z.string(),
    headline: z.string().nullable(),
    specialties: z.string(),
    experience_years: count,
    profile_url: z.string().nullable(),
    hourly_rate_vnd: money.nullable(),
    languages: z.array(z.string()),
    intro_video_url: z.string().nullable(),
    certifications: z.array(certificationItemOutput),
    avatar_r2_key: z.string().nullable(),
    avatar_url: z.string().nullable(),
    is_listed_publicly: z.boolean(),
    pending_profile_json: pendingTeacherProfileOutput.nullable(),
    profile_review_status: z.enum(['approved', 'pending_review', 'rejected']),
    profile_review_note: z.string().nullable(),
    avg_rating: z.number().min(0).max(5).nullable(),
    review_count: count,
    timezone: z.string(),
    buffer_minutes: z.number().int().min(0).max(30),
    max_lessons_per_day: z.number().int().min(1).max(20).nullable(),
    default_meeting_url: z.string().nullable(),
    version,
  })
  .strict();
export const publicTeacherOutput = z
  .object({
    id,
    display_name: z.string(),
    headline: z.string().nullable(),
    bio: z.string(),
    specialties: z.string(),
    experience_years: count,
    languages: z.array(z.string()),
    certifications: z.array(certificationItemOutput),
    intro_video_url: z.string().nullable(),
    avatar_url: z.string().nullable(),
    timezone: z.string(),
    avg_rating: z.number().min(0).max(5).nullable(),
    review_count: count,
    created_at: instant,
  })
  .strict();
export const courseOutput = z
  .object({
    id,
    code: z.string(),
    title: z.string(),
    description: z.string().nullable(),
    syllabus_json: z.array(syllabusItemOutput),
    cefr_from: z.enum(['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']).nullable(),
    cefr_to: z.enum(['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']).nullable(),
    package_units: count,
    lesson_duration_minutes: z.number().int().positive(),
    credit_validity_days: z.number().int().positive().nullable(),
    price_vnd: money,
    onboarding_policy: onboardingPolicy,
    is_trial_eligible: z.boolean(),
    is_public: z.boolean(),
    cover_image_url: z.string().nullable(),
    active: z.boolean(),
    version,
    created_at: instant,
  })
  .strict();
export const publicCourseOutput = z
  .object({
    id,
    code: z.string(),
    title: z.string(),
    description: z.string().nullable(),
    syllabus_json: z.array(syllabusItemOutput),
    cefr_from: z.enum(['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']).nullable(),
    cefr_to: z.enum(['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']).nullable(),
    package_units: count,
    lesson_duration_minutes: z.number().int().positive(),
    credit_validity_days: z.number().int().positive().nullable(),
    price_vnd: money,
    onboarding_policy: onboardingPolicy,
    is_trial_eligible: z.boolean(),
    cover_image_url: z.string().nullable(),
    created_at: instant,
  })
  .strict();
export const enrollmentOutput = z
  .object({
    id,
    student_id: id,
    mentor_id: id,
    course_id: id,
    course_title_snapshot: z.string(),
    package_units_snapshot: count,
    agreed_price_vnd: money,
    onboarding_policy_snapshot: onboardingPolicy,
    onboarding_status: onboardingStatus,
    status: z.enum(['active', 'paused', 'closed']),
    version,
    created_at: instant,
  })
  .strict();
export const enrollmentReadOutput = enrollmentOutput
  .extend({
    agreed_price_vnd: money.optional(),
    student_display_name: z.string().optional(),
    mentor_display_name: z.string().optional(),
    credits_available: count.optional(),
    can_record_payment: z.boolean().optional(),
  })
  .strict();
export const availabilityOutput = z
  .object({ id, teacher_id: id, starts_at: instant, ends_at: instant, version })
  .strict();
export const batchAvailabilitySlotOutput = z
  .object({ starts_at: instant, ends_at: instant })
  .strict();
export const batchAvailabilityOutput = z
  .object({
    created_count: count,
    skipped_overlap_count: count,
    skipped_past_count: count,
    created: z.array(availabilityOutput),
    skipped_overlap: z.array(batchAvailabilitySlotOutput),
    skipped_past: z.array(batchAvailabilitySlotOutput),
  })
  .strict();
export const blockDayBookedLessonOutput = z
  .object({
    id,
    student_name: z.string(),
    starts_at: instant,
    ends_at: instant,
    status: z.enum(['scheduled', 'completed', 'no_show', 'teacher_no_show']),
  })
  .strict();
export const blockDayOutput = z
  .object({
    date: z.string(),
    deleted_ids: z.array(id),
    skipped_with_lessons: z.array(availabilityOutput),
    skipped_spanning_midnight: z.array(availabilityOutput),
    booked_lessons: z.array(blockDayBookedLessonOutput),
  })
  .strict();
export const slotOutput = z
  .object({ availability_id: id, teacher_id: id, starts_at: instant, ends_at: instant })
  .strict();
export const creditsOutput = z
  .object({ available: count, reserved: count, consumed: count })
  .strict();
export const detailedCreditsOutput = z
  .object({
    available: count,
    lesson_reserved: count,
    refund_held: count,
    consumed: count,
    refunded: count,
  })
  .strict();
export const lessonOutput = z
  .object({
    id,
    enrollment_id: id,
    student_id: id,
    teacher_id: id,
    availability_id: id,
    starts_at: instant,
    ends_at: instant,
    duration_minutes: z.number().int().positive(),
    status: z.enum(['scheduled', 'completed', 'no_show', 'teacher_no_show', 'cancelled']),
    lesson_kind: lessonKind,
    meeting_url: z.url().nullable(),
    cancellation_policy: z.enum(['refundable', 'late']).nullable(),
    cancellation_reason: z.string().nullable(),
    cancelled_at: instant.nullable(),
    ended_at: instant.nullable(),
    version,
    created_at: instant,
    rescheduled_from_id: id.nullable(),
    reschedule_count: count,
    series_id: id.nullable(),
    has_notes: z.boolean().optional(),
    has_feedback: z.boolean().optional(),
    course_title_snapshot: z.string().optional(),
    student_display_name: z.string().optional(),
    teacher_display_name: z.string().optional(),
  })
  .strict();
export const lessonWithCreditsOutput = lessonOutput.extend({ credits: creditsOutput }).strict();
export const lessonDisputeSummaryOutput = z
  .object({
    id,
    lesson_id: id,
    raised_by: id,
    reason_code: z.enum(DISPUTE_REASON_CODES),
    description: z.string(),
    evidence_urls: z.array(z.string()),
    status: z.enum(DISPUTE_STATUSES),
    resolution_note: z.string().nullable(),
    resolved_by: id.nullable(),
    resolved_at: instant.nullable(),
    credit_action: z.enum(['dispute_refund', 'admin_compensation']).nullable(),
    version,
    created_at: instant,
  })
  .strict();
export const lessonDisputeOutput = lessonDisputeSummaryOutput
  .extend({
    enrollment_id: id,
    lesson_starts_at: instant,
    lesson_ends_at: instant,
    lesson_status: z.enum(['scheduled', 'completed', 'no_show', 'teacher_no_show', 'cancelled']),
    student_id: id,
    student_display_name: z.string(),
    teacher_id: id,
    teacher_display_name: z.string(),
    course_title_snapshot: z.string(),
    raised_by_name: z.string(),
    resolved_by_name: z.string().nullable(),
  })
  .strict();
export const lessonDisputeResolveOutput = z
  .object({
    dispute: lessonDisputeOutput,
    lesson: lessonOutput,
    credits: creditsOutput,
  })
  .strict();
export const lessonWithDisputeAndCreditsOutput = lessonWithCreditsOutput
  .extend({ dispute: lessonDisputeSummaryOutput.optional() })
  .strict();
export const bulkMeetingLinkOutput = z
  .object({
    updated_count: count,
    skipped_count: count,
    lesson_ids: z.array(id),
  })
  .strict();
export const seriesSlotPreviewOutput = z
  .object({
    week_index: z.number().int().min(1).max(4),
    starts_at: instant,
    ends_at: instant,
    availability_id: id.nullable(),
    status: z.enum(['available', 'conflict', 'outside_availability', 'outside_window']),
    conflict_reason: z.string().nullable(),
  })
  .strict();
export const seriesPreviewOutput = z
  .object({
    enrollment_id: id,
    teacher_id: id,
    anchor_starts_at: instant,
    weekday: z.number().int().min(0).max(6),
    local_time: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
    weeks_requested: z.number().int().min(2).max(4),
    credits_available: count,
    max_bookable_items: count,
    onboarding_status: onboardingStatus,
    onboarding_blocked: z.boolean(),
    slots: z.array(seriesSlotPreviewOutput),
  })
  .strict();
export const seriesOutput = z
  .object({
    id,
    enrollment_id: id,
    teacher_id: id,
    weekday: z.number().int().min(0).max(6),
    local_time: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
    weeks_requested: z.number().int().min(2).max(4),
    created_at: instant,
    lessons: z.array(lessonOutput),
    credits: creditsOutput,
  })
  .strict();
export const paymentOutput = z
  .object({
    id,
    enrollment_id: id,
    amount_vnd: money,
    credit_units: count,
    method: z.enum(['cash', 'bank_transfer', 'complimentary']),
    reference: z.string(),
    status: z.enum(['pending', 'confirmed', 'voided']),
    confirmed_by: id.nullable(),
    confirmed_at: instant.nullable(),
    version,
    created_at: instant,
  })
  .strict();
export const paymentWithCreditsOutput = paymentOutput.extend({ credits: creditsOutput }).strict();
export const ledgerEntryOutput = z
  .object({
    id,
    lesson_id: id.nullable(),
    payment_id: id.nullable(),
    kind: z.enum([
      'grant',
      'reserve',
      'release',
      'consume',
      'refund_hold',
      'refund_release',
      'refund_paid',
      'dispute_refund',
      'admin_compensation',
      'expiry',
      'transfer_out',
      'transfer_in',
    ]),
    available_delta: z.number().int(),
    reserved_delta: z.number().int(),
    consumed_delta: z.number().int(),
    created_at: instant,
  })
  .strict();
export const ledgerOutput = pageOf(ledgerEntryOutput)
  .extend({ totals: creditsOutput, detailed_totals: detailedCreditsOutput.optional() })
  .strict();

export const skillScoreOutput = z.object({ skill, score, rationale: z.string() }).strict();
export const cefrLevelOutput = z.enum(['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
export const assessmentOutput = z
  .object({
    id,
    enrollment_id: id,
    lesson_id: id.nullable(),
    assessor_id: id,
    rubric_version: z.string(),
    status: z.enum(['draft', 'published']),
    assessed_at: instant,
    published_at: instant.nullable(),
    supersedes_id: id.nullable(),
    correction_reason: z.string().nullable(),
    comment: z.string(),
    version,
    created_at: instant,
    scores: z.array(skillScoreOutput),
    criterion_scores: z.array(criterionScoreOutput).optional(),
    rubric: rubricMetadataOutput.optional(),
    overall_score: score.nullable().optional(),
    cefr_level: cefrLevelOutput.nullable().optional(),
  })
  .strict();
export const planItemOutput = z
  .object({
    id,
    sequence_no: z.number().int().positive(),
    skill,
    objective: z.string(),
    source_item_id: id.nullable(),
    target_score: score.nullable(),
    target_date: z.iso.date().nullable(),
    goal_requirement: goalRequirementOutput.nullable().optional(),
  })
  .strict();
export const planOutput = z
  .object({
    id,
    enrollment_id: id,
    author_id: id,
    revision: z.number().int().positive(),
    goal: z.string(),
    status: z.enum(['draft', 'published', 'retired']),
    version,
    published_at: instant.nullable(),
    created_at: instant,
    items: z.array(planItemOutput),
  })
  .strict();
export const assignmentOutput = z
  .object({
    submission_state: z.enum([
      'not_submitted',
      'submitted',
      'reviewed',
      'revision_requested',
      'revision_expired',
    ]),
    action_due_at: instant,
    id,
    enrollment_id: id,
    lesson_id: id.nullable(),
    teacher_id: id,
    focus_skill: skill.nullable(),
    title: z.string(),
    instructions: z.string(),
    due_at: instant,
    version,
    created_at: instant,
    template_id: id.nullable().optional(),
  })
  .strict();
export const submissionOutput = z
  .object({
    id,
    assignment_id: id,
    student_id: id,
    answer_text: z.string(),
    answer_url: z.url().nullable(),
    submitted_at: instant,
    attempt_no: version,
    revision_request_id: id.nullable(),
    revision_instructions: z.string().nullable(),
    revision_due_at: instant.nullable(),
    reviewer_id: id.nullable(),
    reviewed_at: instant.nullable(),
    score: score.nullable(),
    feedback: z.string().nullable(),
    version,
  })
  .strict();
export const agendaOutput = z
  .object({
    lesson_id: id,
    focus_prompt: z.string(),
    warmup_tasks: z.string(),
    student_questions: z.string(),
    can_edit_focus: z.boolean(),
    can_edit_questions: z.boolean(),
    version: z.number().int().min(0),
    updated_at: instant.nullable(),
  })
  .strict();
export const errorItemOutput = z
  .object({
    id,
    sequence_no: z.number().int().positive(),
    category: errorCategory,
    learner_expression: z.string(),
    corrected_expression: z.string(),
    explanation: z.string(),
  })
  .strict();
export const takeawayOutput = z
  .object({
    id,
    sequence_no: z.number().int().positive(),
    phrase: z.string(),
    usage_note: z.string(),
  })
  .strict();
export const noteOutput = z
  .object({
    lesson_id: id,
    teacher_id: id,
    summary: z.string(),
    strengths: z.string(),
    improvements: z.string(),
    error_items: z.array(errorItemOutput).max(20),
    takeaways: z.array(takeawayOutput).max(20),
    version,
    updated_at: instant,
  })
  .strict();
const measurementOutput = z
  .object({ id, assessed_at: instant, scores: z.array(skillScoreOutput) })
  .strict();
export const progressOutput = z
  .object({
    enrollment_id: id,
    rubric_version: z.string(),
    rubric: rubricMetadataOutput.optional(),
    baseline: measurementOutput.nullable(),
    latest: measurementOutput.nullable(),
    comparison_available: z.boolean(),
    skills: z.array(
      z
        .object({
          skill,
          baseline: score.nullable(),
          latest: score.nullable(),
          delta: z.number().min(-100).max(100).nullable(),
        })
        .strict(),
    ),
    lessons: z
      .object({
        completed: count,
        no_show: count,
        cancelled: count,
        rescheduled: count.optional(),
        scheduled: count,
      })
      .strict(),
    assignments: z.object({ assigned: count, submitted: count, reviewed: count }).strict(),
  })
  .strict();
export const NOTIFICATION_CATEGORIES = [
  'lesson_reminder',
  'spaced_review',
  'alert',
  'general',
] as const;

export const notificationOutput = z
  .object({
    id,
    lesson_id: id.nullable(),
    title: z.string(),
    body: z.string(),
    due_at: instant,
    status: z.enum(['delivered', 'read']),
    delivered_at: instant.nullable(),
    read_at: instant.nullable(),
    created_at: instant,
    category: z.enum(NOTIFICATION_CATEGORIES).optional(),
    action_url: z.string().nullable().optional(),
    entity_type: z
      .enum([
        'lesson',
        'chat_thread',
        'assignment',
        'exam_attempt',
        'dispute',
        'ticket',
        'enrollment',
        'broadcast',
      ])
      .nullable()
      .optional(),
    entity_id: id.nullable().optional(),
  })
  .strict();
export const readAllNotificationsOutput = z
  .object({
    updated_count: count,
  })
  .strict();
export const notificationPreferencesOutput = z
  .object({
    user_id: id,
    email_booking_enabled: z.boolean(),
    email_billing_enabled: z.boolean(),
    email_learning_enabled: z.boolean(),
    email_marketing_enabled: z.boolean(),
    version,
    updated_at: instant.nullable(),
  })
  .strict();
export const pushSubscriptionOutput = z
  .object({
    id,
    endpoint: z.string(),
    created_at: instant,
  })
  .strict();
export const pushSubscriptionListOutput = z
  .object({
    vapid_public_key: z.string().nullable(),
    items: z.array(pushSubscriptionOutput),
  })
  .strict();
export const emailOutboxOutput = z
  .object({
    id,
    user_id: id.nullable(),
    to_email: z.string(),
    template_key: z.string(),
    subject: z.string(),
    status: z.enum(['pending', 'sending', 'sent', 'failed', 'dead_letter']),
    attempts: count,
    max_attempts: z.number().int().positive(),
    next_attempt_at: instant,
    last_error: z.string().nullable(),
    dedupe_key: z.string().nullable(),
    provider_message_id: z.string().nullable(),
    sent_at: instant.nullable(),
    created_at: instant,
    updated_at: instant,
  })
  .strict();

export const chatThreadOutput = z
  .object({
    id,
    enrollment_id: id,
    student_id: id,
    teacher_id: id,
    student_name: z.string(),
    teacher_name: z.string(),
    course_title: z.string(),
    last_message_at: instant.nullable(),
    last_message_body: z.string().nullable(),
    last_message_sender_id: id.nullable(),
    unread_count: count,
    created_at: instant,
  })
  .strict();

export const chatMessageOutput = z
  .object({
    id,
    thread_id: id,
    sender_id: id,
    sender_name: z.string(),
    body: z.string(),
    attachment_id: id.nullable(),
    read_at: instant.nullable(),
    created_at: instant,
  })
  .strict();

export const supportTicketMessageOutput = z
  .object({
    id,
    ticket_id: id,
    author_id: id,
    author_name: z.string(),
    is_internal_note: z.boolean(),
    body: z.string(),
    created_at: instant,
  })
  .strict();

export const supportTicketSummaryOutput = z
  .object({
    id,
    ticket_code: z.string(),
    requester_id: id,
    requester_name: z.string(),
    requester_role: z.enum(['student', 'teacher']),
    category: z.enum(SUPPORT_CATEGORIES),
    enrollment_id: id.nullable(),
    lesson_id: id.nullable(),
    subject: z.string(),
    status: z.enum(SUPPORT_TICKET_STATUSES),
    priority: z.enum(SUPPORT_TICKET_PRIORITIES),
    assigned_to: id.nullable(),
    assigned_to_name: z.string().nullable(),
    sla_due_at: instant,
    version,
    created_at: instant,
    updated_at: instant,
    message_count: count,
    last_message_at: instant.nullable(),
  })
  .strict();

export const supportTicketDetailOutput = supportTicketSummaryOutput
  .extend({
    messages: z.array(supportTicketMessageOutput),
  })
  .strict();

export const auditOutput = z
  .object({
    id,
    actor_id: id.nullable(),
    actor_display_name: z.string().nullable().optional(),
    action: z.string(),
    entity_type: z.string(),
    entity_id: id.nullable(),
    trace_id: id,
    safe_metadata: z
      .object({
        reason: z.string().optional(),
        status: z.string().optional(),
        roles: z.string().optional(),
        version: z.number().optional(),
        previous_version: z.number().int().nonnegative().optional(),
        previous_status: z.string().optional(),
        policy: z.string().optional(),
        revision: version.optional(),
        source_plan_id: id.optional(),
        shift_days: z.number().int().optional(),
        item_id: id.optional(),
        source_id: id.optional(),
        source_kind: z.string().optional(),
        supersedes_id: id.optional(),
        previous_score: score.nullable().optional(),
        new_score: score.optional(),
        attendance: z.string().optional(),
        mode: z.string().optional(),
        focus_skill: skill.optional(),
        rubric_version: z.string().optional(),
        difficulty_band: z.string().optional(),
        session_id: id.optional(),
        attempt_number: z.number().int().optional(),
        grading_mode: z.string().optional(),
        leitner_box: z.number().int().optional(),
        rating: z.string().optional(),
        has_url: z.boolean().optional(),
      })
      .strict(),
    created_at: instant,
  })
  .strict();
export const problemOutput = z
  .object({
    type: z.string(),
    title: z.string(),
    status: z.number().int(),
    code: z.string(),
    instance: z.string(),
    trace_id: id,
    errors: z
      .array(
        z
          .object({
            path: z.array(z.union([z.string(), z.number().int().nonnegative()])),
            code: z.enum(VALIDATION_CODES),
          })
          .strict(),
      )
      .max(100)
      .optional(),
  })
  .strict();
