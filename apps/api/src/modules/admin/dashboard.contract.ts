import { z } from 'zod';
import { id, instant } from '../../bootstrap/input';
const DAY_MS = 86_400_000;
const date = z.iso.date().refine((value) => !value.startsWith('0000') && value !== '9999-12-31');
export const dashboardQuery = z
  .object({ from: date, to: date })
  .strict()
  .refine(
    ({ from, to }) => {
      const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
      return days >= 1 && days <= 90;
    },
    { message: 'Select an inclusive period of at most 90 days' },
  );
export type DashboardQuery = z.infer<typeof dashboardQuery>;
export function dashboardWindow(input: DashboardQuery, now: Date) {
  const midnight = (day: string) => new Date(day + 'T00:00:00+07:00').toISOString();
  const next = (day: string) => new Date(Date.parse(day) + DAY_MS).toISOString().slice(0, 10);
  const today = new Date(now.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return {
    ...input,
    from_instant: midnight(input.from),
    to_exclusive: midnight(next(input.to)),
    today,
    today_start: midnight(today),
    today_end: midnight(next(today)),
  };
}
export function previousDashboardWindow(input: DashboardQuery) {
  const midnight = (day: string) => new Date(day + 'T00:00:00+07:00').toISOString();
  const days = Math.round((Date.parse(input.to) - Date.parse(input.from)) / DAY_MS) + 1;
  const from = new Date(Date.parse(input.from) - days * DAY_MS).toISOString().slice(0, 10);
  const to = new Date(Date.parse(input.from) - DAY_MS).toISOString().slice(0, 10);
  return {
    from,
    to,
    from_instant: midnight(from),
    to_exclusive: midnight(input.from),
  };
}
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const money = count;
const lesson = z
  .object({
    id,
    enrollment_id: id,
    student_name: z.string(),
    teacher_name: z.string(),
    starts_at: instant,
    ends_at: instant,
    status: z.enum(['scheduled', 'completed', 'no_show', 'teacher_no_show']),
  })
  .strict();
const preview = <T extends z.ZodType>(item: T, limit: number) =>
  z.object({ count, items: z.array(item).max(limit) }).strict();
const periodMoneySummary = z.object({ amount_vnd: money, count }).strict();
const dailySeriesPoint = z
  .object({
    date,
    receipts_vnd: money,
    refunds_vnd: money,
    lessons_completed: count,
    lessons_scheduled: count,
    lessons_no_show: count,
  })
  .strict();
export const dashboardOutput = z
  .object({
    as_of: instant,
    today: date,
    from: date,
    to: date,
    from_instant: instant,
    to_exclusive: instant,
    counts: z
      .object({
        active_students: count,
        active_teachers: count,
        active_enrollments: count,
        active_courses: count,
      })
      .strict(),
    receipts: periodMoneySummary,
    refunds: periodMoneySummary,
    previous_period: z
      .object({
        from: date,
        to: date,
        receipts: periodMoneySummary,
        refunds: periodMoneySummary,
      })
      .strict(),
    lessons_summary: z
      .object({
        completed: count,
        scheduled: count,
        no_show: count,
        cancelled: count,
      })
      .strict(),
    series: z.array(dailySeriesPoint).max(90),
    bank_exceptions: count,
    pending_refunds: preview(
      z
        .object({
          id,
          enrollment_id: id,
          student_name: z.string(),
          amount_vnd: money,
          status: z.enum(['pending', 'approved', 'reconciliation_required']),
          created_at: instant,
        })
        .strict(),
      6,
    ),
    lessons_today: preview(lesson, 12),
    pending_payments: preview(
      z
        .object({
          id,
          enrollment_id: id,
          student_name: z.string(),
          amount_vnd: money,
          created_at: instant,
        })
        .strict(),
      6,
    ),
    admissions: z.object({ pending: count, needs_information: count }).strict(),
    overdue_lessons: preview(lesson, 6),
    low_credits: preview(
      z
        .object({
          enrollment_id: id,
          student_name: z.string(),
          course_title: z.string(),
          available: count,
          reserved: count,
        })
        .strict(),
      6,
    ),
    visible_sections: z
      .object({
        billing: z.boolean(),
        scheduling: z.boolean(),
        admissions: z.boolean(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type Dashboard = z.infer<typeof dashboardOutput>;
