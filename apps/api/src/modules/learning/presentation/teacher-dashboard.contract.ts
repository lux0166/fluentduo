import { z } from 'zod';
import { id, instant } from '../../../bootstrap/input';
import { LESSON_KINDS, ONBOARDING_STATUSES } from '../../academics/onboarding.policy';
import { AI_JOB_STATUSES, AI_TASK_KINDS } from '../../ai/ai.dto';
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
    status: z.enum(['scheduled', 'completed', 'no_show']),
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

export type TeacherDashboard = z.infer<typeof teacherDashboardOutput>;
