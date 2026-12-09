import { z } from 'zod';
import { id, instant, text, version } from '../../../bootstrap/input';
import {
  LESSON_KINDS,
  ONBOARDING_POLICIES,
  ONBOARDING_STATUSES,
} from '../../academics/onboarding.policy';
import { AI_JOB_STATUSES, AI_TASK_KINDS } from '../../ai/ai.dto';
import { CEFR_LEVELS } from '../domain/rubrics';
import { SKILLS } from '../learning.public';

const DAY_MS = 86_400_000;
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const date = z.iso.date();

export function teacherDashboardWindow(now: Date) {
  const today = new Date(now.getTime() + VIETNAM_OFFSET_MS).toISOString().slice(0, 10);
  const todayStart = new Date(today + 'T00:00:00+07:00').toISOString();
  const nextDay = new Date(Date.parse(today) + DAY_MS).toISOString().slice(0, 10);
  const todayEnd = new Date(nextDay + 'T00:00:00+07:00').toISOString();
  return { today, today_start: todayStart, today_end: todayEnd };
}

const dashboardLessonItem = z
  .object({
    id,
    enrollment_id: id,
    student_id: id,
    student_name: z.string(),
    course_title: z.string(),
    starts_at: instant,
    ends_at: instant,
    status: z.enum(['scheduled', 'completed', 'no_show', 'teacher_no_show']),
    lesson_kind: z.enum(LESSON_KINDS),
    meeting_url: z.url().nullable(),
    has_notes: z.boolean(),
  })
  .strict();

const pendingGradingItem = z
  .object({
    id,
    enrollment_id: id,
    student_id: id,
    student_name: z.string(),
    course_title: z.string(),
    title: z.string(),
    focus_skill: z.enum(SKILLS).nullable(),
    submitted_at: instant,
    due_at: instant,
    action_due_at: instant,
  })
  .strict();

const awaitingOnboardingItem = z
  .object({
    enrollment_id: id,
    student_id: id,
    student_name: z.string(),
    course_title: z.string(),
    onboarding_status: z.enum(ONBOARDING_STATUSES),
    created_at: instant,
  })
  .strict();

const dueReassessmentItem = z
  .object({
    id,
    enrollment_id: id,
    student_id: id,
    student_name: z.string(),
    course_title: z.string(),
    reason: z.string(),
    trigger_kind: z.enum(['date', 'completed_lessons']),
    due_date: date.nullable(),
    completed_lessons: z.number().int().positive().nullable(),
    created_at: instant,
  })
  .strict();

const pendingAiJobItem = z
  .object({
    id,
    enrollment_id: id,
    student_id: id,
    student_name: z.string(),
    course_title: z.string(),
    task_kind: z.enum(AI_TASK_KINDS),
    status: z.enum(AI_JOB_STATUSES),
    created_at: instant,
  })
  .strict();

const preview = <T extends z.ZodType>(item: T, limit: number) =>
  z.object({ count, items: z.array(item).max(limit) }).strict();

export const teacherDashboardOutput = z
  .object({
    as_of: instant,
    today: date,
    counts: z
      .object({
        active_students: count,
        active_enrollments: count,
        lessons_today: count,
        overdue_lessons: count,
        missing_meeting_links: count,
        pending_grading: count,
        awaiting_onboarding: count,
        due_reassessments: count,
        pending_ai_jobs: count,
      })
      .strict(),
    lessons_today: preview(dashboardLessonItem, 20),
    overdue_lessons: preview(dashboardLessonItem, 12),
    missing_meeting_link_lessons: preview(dashboardLessonItem, 12),
    pending_grading_assignments: preview(pendingGradingItem, 12),
    awaiting_onboarding_enrollments: preview(awaitingOnboardingItem, 12),
    due_reassessments: preview(dueReassessmentItem, 12),
    pending_ai_jobs: preview(pendingAiJobItem, 12),
  })
  .strict();

export function vietnamMonthWindow(month?: string, now = new Date()) {
  const resolved = month ?? new Date(now.getTime() + VIETNAM_OFFSET_MS).toISOString().slice(0, 7);
  const [yearStr, monthStr] = resolved.split('-');
  const year = Number(yearStr);
  const monthNum = Number(monthStr);
  const nextYear = monthNum === 12 ? year + 1 : year;
  const nextMonth = monthNum === 12 ? 1 : monthNum + 1;
  const nextResolved = `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}`;
  const startIso = new Date(`${resolved}-01T00:00:00.000+07:00`).toISOString();
  const endIso = new Date(`${nextResolved}-01T00:00:00.000+07:00`).toISOString();
  return { month: resolved, startIso, endIso };
}

export function computeEstimatedPayoutVnd(
  taughtHours: number,
  hourlyRateVnd: number | null,
): number | null {
  if (hourlyRateVnd === null || !Number.isFinite(hourlyRateVnd) || hourlyRateVnd < 0) return null;
  return Math.round(taughtHours * hourlyRateVnd);
}

export const teachingSummaryQuery = z
  .object({
    month: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional(),
  })
  .strict();

export const teachingSummaryOutput = z
  .object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    timezone: z.literal('Asia/Ho_Chi_Minh'),
    completed_lessons: count,
    taught_hours: z.number().nonnegative().max(Number.MAX_SAFE_INTEGER),
    upcoming_scheduled_lessons: count,
    upcoming_booked_hours: z.number().nonnegative().max(Number.MAX_SAFE_INTEGER),
    overdue_unconfirmed_lessons: count,
    no_show_lessons: count,
    cancelled_lessons: count,
    completed_missing_notes: count,
    hourly_rate_vnd: count.optional(),
    estimated_payout_vnd: count.optional(),
  })
  .strict();

export const adminPayrollSummaryItem = z
  .object({
    teacher_id: id,
    display_name: z.string(),
    completed_lessons: count,
    taught_hours: z.number().nonnegative().max(Number.MAX_SAFE_INTEGER),
    hourly_rate_vnd: count.nullable(),
    estimated_payout_vnd: count.nullable(),
  })
  .strict();

export const adminPayrollSummaryOutput = z
  .object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    timezone: z.literal('Asia/Ho_Chi_Minh'),
    items: z.array(adminPayrollSummaryItem),
  })
  .strict();

export const ROSTER_RISK_FLAGS = [
  'low_credits',
  'unbooked_over_7d',
  'overdue_assignments',
  'reassessment_due',
] as const;

export const rosterRiskFlag = z.enum(ROSTER_RISK_FLAGS);

export const teacherRosterItem = z
  .object({
    enrollment_id: id,
    student_id: id,
    student_name: z.string(),
    mentor_id: id,
    course_id: id,
    course_title: z.string(),
    package_units: z.number().int().positive(),
    onboarding_policy: z.enum(ONBOARDING_POLICIES),
    onboarding_status: z.enum(ONBOARDING_STATUSES),
    status: z.enum(['active', 'paused', 'closed']),
    version: z.number().int().positive(),
    available_lesson_units: z.number().int(),
    booked_lesson_units: count,
    completed_lessons_count: count,
    last_completed_lesson_at: instant.nullable(),
    next_scheduled_lesson_at: instant.nullable(),
    days_since_last_lesson: count.nullable(),
    overdue_assignments_count: count,
    pending_grading_count: count,
    reassessment_due: z.boolean(),
    risk_flags: z.array(rosterRiskFlag),
    cefr_level: z.enum(CEFR_LEVELS).nullable().optional(),
    placement_score: z.number().min(0).max(100).nullable().optional(),
    streak_days: count.optional(),
    total_study_hours: z.number().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
    last_activity_at: instant.nullable().optional(),
    created_at: instant,
  })
  .strict();

export const teacherRosterOutput = z
  .object({
    as_of: instant,
    counts: z
      .object({
        total: count,
        active: count,
        at_risk: count,
        low_credits: count,
        unbooked_over_7d: count,
        overdue_assignments: count,
        due_reassessments: count,
        awaiting_onboarding: count,
        closed: count,
      })
      .strict(),
    items: z.array(teacherRosterItem),
  })
  .strict();

export const feedbackSnippetOutput = z
  .object({
    id,
    teacher_id: id,
    title: z.string(),
    body: z.string(),
    skill: z.enum(SKILLS).nullable(),
    category: z.string().nullable(),
    version: z.number().int().positive(),
    created_at: instant,
    updated_at: instant,
  })
  .strict();

export const feedbackSnippetListOutput = z
  .object({
    items: z.array(feedbackSnippetOutput),
  })
  .strict();

const snippetCategory = z
  .string()
  .trim()
  .max(60)
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional();

export const feedbackSnippetCreateInput = z
  .object({
    title: text(120),
    body: text(1500),
    skill: z.enum(SKILLS).nullable().optional(),
    category: snippetCategory,
  })
  .strict();

export const feedbackSnippetPatchInput = z
  .object({
    title: text(120).optional(),
    body: text(1500).optional(),
    skill: z.enum(SKILLS).nullable().optional(),
    category: snippetCategory,
    version,
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.body !== undefined ||
      value.skill !== undefined ||
      value.category !== undefined,
  );

export const feedbackSnippetDeleteInput = z.object({ version }).strict();

export const gradingQueueQuery = z
  .object({
    focus_skill: z.enum(SKILLS).optional(),
    enrollment_id: id.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(50),
  })
  .strict();

export const gradingQueueItem = z
  .object({
    assignment_id: id,
    submission_id: id,
    submission_version: z.number().int().positive(),
    attempt_no: z.number().int().positive(),
    enrollment_id: id,
    student_id: id,
    student_name: z.string(),
    course_title: z.string(),
    title: z.string(),
    instructions: z.string(),
    focus_skill: z.enum(SKILLS).nullable(),
    submitted_at: instant,
    due_at: instant,
    action_due_at: instant,
    answer_text: z.string(),
    answer_url: z.string().nullable(),
    can_review: z.boolean(),
  })
  .strict();

export const gradingQueueOutput = z
  .object({
    total_pending: count,
    items: z.array(gradingQueueItem),
  })
  .strict();

export type TeacherDashboard = z.infer<typeof teacherDashboardOutput>;
export type TeachingSummary = z.infer<typeof teachingSummaryOutput>;
export type AdminPayrollSummaryItem = z.infer<typeof adminPayrollSummaryItem>;
export type AdminPayrollSummary = z.infer<typeof adminPayrollSummaryOutput>;
export type RosterRiskFlag = z.infer<typeof rosterRiskFlag>;
export type TeacherRosterItem = z.infer<typeof teacherRosterItem>;
export type TeacherRoster = z.infer<typeof teacherRosterOutput>;
export type FeedbackSnippet = z.infer<typeof feedbackSnippetOutput>;
export type FeedbackSnippetList = z.infer<typeof feedbackSnippetListOutput>;
export type FeedbackSnippetCreateInput = z.infer<typeof feedbackSnippetCreateInput>;
export type FeedbackSnippetPatchInput = z.infer<typeof feedbackSnippetPatchInput>;
export type GradingQueueQuery = z.infer<typeof gradingQueueQuery>;
export type GradingQueueItem = z.infer<typeof gradingQueueItem>;
export type GradingQueueOutput = z.infer<typeof gradingQueueOutput>;
