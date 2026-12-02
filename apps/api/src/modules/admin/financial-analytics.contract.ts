import { z } from 'zod';
import { id, instant } from '../../bootstrap/input';

const DAY_MS = 86_400_000;
const date = z.iso.date().refine((value) => !value.startsWith('0000') && value !== '9999-12-31');

export const analyticsPeriodQuery = z
  .object({
    from: date.optional(),
    to: date.optional(),
  })
  .strict()
  .refine(
    ({ from, to }) => {
      if (!from || !to) return true;
      const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
      return days >= 1 && days <= 366;
    },
    { message: 'Select an inclusive period between 1 and 366 days' },
  );

export const ANALYTICS_EXPORT_REPORTS = [
  'payments',
  'credit_liability',
  'payroll',
  'audit',
] as const;

export type AnalyticsExportReport = (typeof ANALYTICS_EXPORT_REPORTS)[number];

export const analyticsExportQuery = z
  .object({
    report: z.enum(ANALYTICS_EXPORT_REPORTS).default('payments'),
    from: date.optional(),
    to: date.optional(),
  })
  .strict()
  .refine(
    ({ from, to }) => {
      if (!from || !to) return true;
      const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
      return days >= 1 && days <= 366;
    },
    { message: 'Select an inclusive period between 1 and 366 days' },
  );

export type AnalyticsPeriodQuery = z.infer<typeof analyticsPeriodQuery>;
export type AnalyticsExportQuery = z.infer<typeof analyticsExportQuery>;

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const money = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const signedMoney = z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER);

export const financialSeriesPoint = z
  .object({
    period_month: z.string(),
    cash_collected_vnd: money,
    recognized_vnd: money,
    refunded_vnd: money,
    teacher_payroll_vnd: money,
    gross_margin_vnd: signedMoney,
  })
  .strict();

export const financialSummaryOutput = z
  .object({
    as_of: instant,
    from: date,
    to: date,
    reconciliation: z
      .object({
        total_confirmed_payments_vnd: money,
        recognized_vnd: money,
        refunded_vnd: money,
        deferred_liability_vnd: money,
        discrepancy_vnd: z.number().int(),
      })
      .strict(),
    period: z
      .object({
        cash_collected_vnd: money,
        recognized_vnd: money,
        refunded_vnd: money,
        teacher_payroll_vnd: money,
        gross_margin_vnd: signedMoney,
        gross_margin_rate: z.number().nullable(),
      })
      .strict(),
    series: z.array(financialSeriesPoint),
  })
  .strict();

export const teacherUtilizationRowOutput = z
  .object({
    teacher_id: id,
    teacher_name: z.string(),
    period_month: z.string(),
    available_hours: z.number().nonnegative(),
    booked_hours: z.number().nonnegative(),
    completed_hours: z.number().nonnegative(),
    utilized_hours: z.number().nonnegative(),
    utilization_rate: z.number().min(0).max(1),
  })
  .strict();

export const retentionCohortRowOutput = z
  .object({
    cohort_month: z.string(),
    cohort_size: count,
    renewed_students: count,
    multi_enrollment_students: count,
    retention_rate: z.number().min(0).max(1),
    total_cohort_revenue_vnd: money,
  })
  .strict();

export const operationsAnalyticsOutput = z
  .object({
    as_of: instant,
    from: date,
    to: date,
    summary: z
      .object({
        avg_teacher_utilization: z.number().min(0).max(1).nullable(),
        total_available_hours: z.number().nonnegative(),
        total_utilized_hours: z.number().nonnegative(),
        overall_retention_rate: z.number().min(0).max(1).nullable(),
        total_cohort_students: count,
        total_renewed_students: count,
      })
      .strict(),
    teacher_utilization: z.array(teacherUtilizationRowOutput),
    retention_cohorts: z.array(retentionCohortRowOutput),
  })
  .strict();

export type FinancialSummaryOutput = z.infer<typeof financialSummaryOutput>;
export type OperationsAnalyticsOutput = z.infer<typeof operationsAnalyticsOutput>;

export function resolveAnalyticsWindow(
  input: { from?: string | undefined; to?: string | undefined },
  now: Date,
): { from: string; to: string; fromInstant: string; toExclusive: string; months: string[] } {
  const vnToday = new Date(now.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const to = input.to ?? vnToday;
  const from = input.from ?? new Date(Date.parse(to) - 89 * DAY_MS).toISOString().slice(0, 10);
  if (Date.parse(from) > Date.parse(to)) {
    throw new Error('INVALID_ANALYTICS_WINDOW');
  }
  const nextDay = new Date(Date.parse(to) + DAY_MS).toISOString().slice(0, 10);
  const fromInstant = new Date(`${from}T00:00:00+07:00`).toISOString();
  const toExclusive = new Date(`${nextDay}T00:00:00+07:00`).toISOString();

  const months: string[] = [];
  const startMonth = from.slice(0, 7);
  const endMonth = to.slice(0, 7);
  let cursor = startMonth;
  while (cursor <= endMonth && months.length < 13) {
    months.push(cursor);
    const [yStr, mStr] = cursor.split('-');
    let year = Number(yStr);
    let month = Number(mStr) + 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
    cursor = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
  }

  return { from, to, fromInstant, toExclusive, months };
}
