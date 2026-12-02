import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { requireAnyPermission, requirePermission } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import { AppError } from '../../shared/errors/app-error';
import { sanitizeCsvCell } from '../billing/payroll.policy';
import {
  resolveAnalyticsWindow,
  type AnalyticsExportQuery,
  type AnalyticsPeriodQuery,
  type FinancialSummaryOutput,
  type OperationsAnalyticsOutput,
} from './financial-analytics.contract';

interface LotBucketRow {
  source_kind: 'lot' | 'transfer';
  lot_id: string;
  transfer_id: string | null;
  enrollment_id: string;
  consumable_units: number;
  expired_units: number;
  held_units: number;
  net_bucket_vnd: string | number;
  net_bucket_units: number;
  bucket_created_at: Date | string;
}

interface ConsumeEventRow {
  enrollment_id: string;
  occurred_at: Date | string;
}

interface ExpiryEventRow {
  lot_id: string;
  units: number;
  expired_at: Date | string;
}

const MAX_EXPORT_ROWS = 5000;

function toVietnamMonth(value: Date | string): string {
  const ms = new Date(value).getTime();
  return new Date(ms + 7 * 60 * 60 * 1000).toISOString().slice(0, 7);
}

function buildCsv(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>,
): string {
  const lines = [
    headers.map((header) => sanitizeCsvCell(header)).join(','),
    ...rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(',')),
  ];
  return '\uFEFF' + lines.join('\r\n');
}

@Injectable()
export class FinancialAnalyticsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async financialSummary(
    actor: Actor,
    query: AnalyticsPeriodQuery,
  ): Promise<FinancialSummaryOutput> {
    requirePermission(actor, 'billing.view');
    const now = this.clock.now();
    let window: ReturnType<typeof resolveAnalyticsWindow>;
    try {
      window = resolveAnalyticsWindow(query, now);
    } catch {
      throw new AppError(422, 'INVALID_REPORT_WINDOW');
    }

    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');

      // 1. Exact lifetime accounting reconciliation from SQL views + confirmed payments + paid refunds
      const reconciliationRow = (
        await tx.query<{
          total_confirmed_payments_vnd: string;
          recognized_vnd: string;
          refunded_vnd: string;
          deferred_liability_vnd: string;
        }>(
          `SELECT
             COALESCE((SELECT SUM(amount_vnd)::bigint FROM payment_records WHERE status = 'confirmed'), 0)::text AS total_confirmed_payments_vnd,
             COALESCE((SELECT SUM(recognized_vnd)::bigint FROM recognized_revenue), 0)::text AS recognized_vnd,
             COALESCE((
               SELECT SUM(rra.amount_vnd)::bigint
               FROM refund_request_allocations rra
               JOIN refund_requests rr ON rr.id = rra.refund_id
               WHERE rr.status = 'paid'
             ), 0)::text AS refunded_vnd,
             COALESCE((SELECT SUM(deferred_vnd)::bigint FROM deferred_revenue_liability), 0)::text AS deferred_liability_vnd`,
        )
      ).rows[0] ?? {
        total_confirmed_payments_vnd: '0',
        recognized_vnd: '0',
        refunded_vnd: '0',
        deferred_liability_vnd: '0',
      };

      const totalConfirmed = Number(reconciliationRow.total_confirmed_payments_vnd);
      const totalRecognized = Number(reconciliationRow.recognized_vnd);
      const totalRefunded = Number(reconciliationRow.refunded_vnd);
      const totalDeferred = Number(reconciliationRow.deferred_liability_vnd);
      const discrepancy = totalConfirmed - (totalRecognized + totalRefunded + totalDeferred);

      // 2. Period cash collected & refunds paid (grouped by Vietnam month)
      const cashMonthly = (
        await tx.query<{ period_month: string; amount_vnd: string }>(
          `SELECT
             to_char(COALESCE(confirmed_at, created_at) AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM') AS period_month,
             COALESCE(SUM(amount_vnd), 0)::bigint::text AS amount_vnd
           FROM payment_records
           WHERE status = 'confirmed'
             AND COALESCE(confirmed_at, created_at) >= $1
             AND COALESCE(confirmed_at, created_at) < $2
           GROUP BY 1`,
          [window.fromInstant, window.toExclusive],
        )
      ).rows;

      const refundMonthly = (
        await tx.query<{ period_month: string; amount_vnd: string }>(
          `SELECT
             to_char(paid_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM') AS period_month,
             COALESCE(SUM(amount_vnd), 0)::bigint::text AS amount_vnd
           FROM refund_requests
           WHERE status = 'paid'
             AND paid_at >= $1
             AND paid_at < $2
           GROUP BY 1`,
          [window.fromInstant, window.toExclusive],
        )
      ).rows;

      // 3. Teacher payroll cost per month (official payroll_runs if present, otherwise estimated completed lesson cost)
      const officialPayrollRows = (
        await tx.query<{ period_month: string; total_payout_vnd: string }>(
          `SELECT period_month, total_payout_vnd::bigint::text AS total_payout_vnd
           FROM payroll_runs
           WHERE period_month = ANY($1::text[])`,
          [window.months],
        )
      ).rows;
      const officialPayrollByMonth = new Map(
        officialPayrollRows.map((row) => [row.period_month, Number(row.total_payout_vnd)]),
      );

      const estimatedPayrollRows = (
        await tx.query<{ period_month: string; amount_vnd: string }>(
          `SELECT
             to_char(ld.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM') AS period_month,
             COALESCE(SUM(ROUND((ld.duration_minutes / 60.0) * COALESCE(tp.hourly_rate_vnd, 0))), 0)::bigint::text AS amount_vnd
           FROM lesson_details ld
           LEFT JOIN teacher_profiles tp ON tp.user_id = ld.teacher_id
           WHERE ld.status = 'completed'
             AND ld.starts_at >= $1
             AND ld.starts_at < $2
           GROUP BY 1`,
          [window.fromInstant, window.toExclusive],
        )
      ).rows;
      const estimatedPayrollByMonth = new Map(
        estimatedPayrollRows.map((row) => [row.period_month, Number(row.amount_vnd)]),
      );

      // 4. Event-dated recognized revenue within [fromInstant, toExclusive)
      const buckets = (
        await tx.query<LotBucketRow>(
          `WITH raw_buckets AS (
             SELECT
               'lot'::text AS source_kind,
               l.id AS lot_id,
               NULL::uuid AS transfer_id,
               l.enrollment_id,
               l.remaining_units AS consumable_units,
               l.expired_units,
               l.held_units,
               (
                 l.amount_vnd
                 - COALESCE((SELECT SUM(rra.amount_vnd)::bigint FROM refund_request_allocations rra JOIN refund_requests rr ON rr.id = rra.refund_id WHERE rra.lot_id = l.id AND rr.status = 'paid'), 0::bigint)
                 - COALESCE((SELECT SUM(cta.amount_vnd)::bigint FROM credit_transfer_allocations cta WHERE cta.lot_id = l.id), 0::bigint)
               )::bigint::text AS net_bucket_vnd,
               (l.remaining_units + l.held_units + l.expired_units)::int AS net_bucket_units,
               l.created_at AS bucket_created_at,
               l.created_at AS source_lot_created_at
             FROM payment_credit_lots l
             UNION ALL
             SELECT
               'lot'::text AS source_kind,
               p.id AS lot_id,
               NULL::uuid AS transfer_id,
               p.enrollment_id,
               p.credit_units AS consumable_units,
               0::int AS expired_units,
               0::int AS held_units,
               p.amount_vnd::bigint::text AS net_bucket_vnd,
               p.credit_units::int AS net_bucket_units,
               COALESCE(p.confirmed_at, p.created_at) AS bucket_created_at,
               COALESCE(p.confirmed_at, p.created_at) AS source_lot_created_at
             FROM payment_records p
             LEFT JOIN payment_credit_lots l ON l.payment_id = p.id
             WHERE p.status = 'confirmed' AND l.id IS NULL
             UNION ALL
             SELECT
               'transfer'::text AS source_kind,
               cta.lot_id,
               cta.transfer_id,
               ct.to_enrollment_id AS enrollment_id,
               cta.units AS consumable_units,
               0::int AS expired_units,
               0::int AS held_units,
               cta.amount_vnd::bigint::text AS net_bucket_vnd,
               cta.units::int AS net_bucket_units,
               ct.created_at AS bucket_created_at,
               pcl.created_at AS source_lot_created_at
             FROM credit_transfer_allocations cta
             JOIN credit_transfers ct ON ct.id = cta.transfer_id
             JOIN payment_credit_lots pcl ON pcl.id = cta.lot_id
           )
           SELECT * FROM raw_buckets
           ORDER BY enrollment_id ASC, bucket_created_at ASC, source_lot_created_at ASC, lot_id ASC`,
        )
      ).rows;

      const consumeEvents = (
        await tx.query<ConsumeEventRow>(
          `SELECT l.enrollment_id, cm.created_at AS occurred_at
           FROM credit_movements cm
           JOIN lessons l ON l.id = cm.lesson_id
           WHERE cm.settlement_kind = 'consume'
             AND NOT EXISTS (
               SELECT 1
               FROM credit_movements dm
               JOIN lesson_disputes d ON d.id = dm.dispute_id
               WHERE d.lesson_id = cm.lesson_id
                 AND dm.dispute_action = 'dispute_refund'
             )
           ORDER BY l.enrollment_id ASC, cm.created_at ASC, cm.id ASC`,
        )
      ).rows;

      const expiryEvents = (
        await tx.query<ExpiryEventRow>(
          `SELECT lot_id, units, expired_at
           FROM credit_lot_expiries
           ORDER BY lot_id ASC, expired_at ASC, id ASC`,
        )
      ).rows;

      const consumesByEnrollment = new Map<string, Date[]>();
      for (const ev of consumeEvents) {
        const list = consumesByEnrollment.get(ev.enrollment_id);
        const dt = new Date(ev.occurred_at);
        if (list) list.push(dt);
        else consumesByEnrollment.set(ev.enrollment_id, [dt]);
      }

      const expiriesByLot = new Map<string, Array<{ units: number; expiredAt: Date }>>();
      for (const ev of expiryEvents) {
        const item = { units: Number(ev.units), expiredAt: new Date(ev.expired_at) };
        const list = expiriesByLot.get(ev.lot_id);
        if (list) list.push(item);
        else expiriesByLot.set(ev.lot_id, [item]);
      }

      const fromMs = Date.parse(window.fromInstant);
      const toMs = Date.parse(window.toExclusive);
      const recognizedByMonth = new Map<string, number>();
      let periodRecognizedVnd = 0;

      const addRecognizedAt = (dt: Date, amount: number) => {
        if (amount <= 0) return;
        const ms = dt.getTime();
        if (ms >= fromMs && ms < toMs) {
          periodRecognizedVnd += amount;
          const m = toVietnamMonth(dt);
          recognizedByMonth.set(m, (recognizedByMonth.get(m) ?? 0) + amount);
        }
      };

      // Walk buckets per enrollment in chronological FIFO order
      const bucketsByEnrollment = new Map<string, LotBucketRow[]>();
      for (const b of buckets) {
        const list = bucketsByEnrollment.get(b.enrollment_id);
        if (list) list.push(b);
        else bucketsByEnrollment.set(b.enrollment_id, [b]);
      }

      for (const [enrollmentId, enrBuckets] of bucketsByEnrollment.entries()) {
        const events = consumesByEnrollment.get(enrollmentId) ?? [];
        let eventIdx = 0;

        for (const bucket of enrBuckets) {
          const netVnd = BigInt(bucket.net_bucket_vnd);
          const netUnits = BigInt(bucket.net_bucket_units);
          const consumable = Math.min(
            Number(bucket.consumable_units),
            Math.max(0, events.length - eventIdx),
          );
          const expired = bucket.source_kind === 'lot' ? Number(bucket.expired_units) : 0;
          const totalRecognizedUnits = BigInt(consumable + expired);
          const deferredUnits =
            bucket.source_kind === 'lot'
              ? Number(bucket.consumable_units) - consumable + Number(bucket.held_units)
              : Number(bucket.consumable_units) - consumable;

          const bucketRecognizedTotal =
            deferredUnits <= 0
              ? netVnd
              : netUnits <= 0n
                ? 0n
                : (netVnd * totalRecognizedUnits) / netUnits;

          let allocatedSoFar = 0n;
          const totalSteps = consumable + expired;

          for (let step = 1; step <= consumable; step++) {
            const evDate = events[eventIdx++];
            if (!evDate) continue;
            const nextCum =
              step === totalSteps && deferredUnits <= 0
                ? bucketRecognizedTotal
                : netUnits <= 0n
                  ? 0n
                  : (netVnd * BigInt(step)) / netUnits;
            const delta = Number(nextCum - allocatedSoFar);
            allocatedSoFar = nextCum;
            addRecognizedAt(evDate, delta);
          }

          if (expired > 0) {
            const lotExpiries = expiriesByLot.get(bucket.lot_id) ?? [];
            let remainingExpToAllocate = expired;
            let currentStep = consumable;
            for (const exp of lotExpiries) {
              if (remainingExpToAllocate <= 0) break;
              const takeExp = Math.min(remainingExpToAllocate, exp.units);
              currentStep += takeExp;
              remainingExpToAllocate -= takeExp;
              const nextCum =
                currentStep === totalSteps && deferredUnits <= 0
                  ? bucketRecognizedTotal
                  : netUnits <= 0n
                    ? 0n
                    : (netVnd * BigInt(currentStep)) / netUnits;
              const delta = Number(nextCum - allocatedSoFar);
              allocatedSoFar = nextCum;
              addRecognizedAt(exp.expiredAt, delta);
            }
            if (remainingExpToAllocate > 0) {
              const remainder = Number(bucketRecognizedTotal - allocatedSoFar);
              addRecognizedAt(new Date(bucket.bucket_created_at), remainder);
            }
          }
        }
      }

      const cashByMonth = new Map(cashMonthly.map((r) => [r.period_month, Number(r.amount_vnd)]));
      const refundByMonth = new Map(
        refundMonthly.map((r) => [r.period_month, Number(r.amount_vnd)]),
      );

      let periodCashVnd = 0;
      let periodRefundedVnd = 0;
      let periodPayrollVnd = 0;

      const series = window.months.map((month) => {
        const cash = cashByMonth.get(month) ?? 0;
        const recognized = recognizedByMonth.get(month) ?? 0;
        const refunded = refundByMonth.get(month) ?? 0;
        const payroll =
          officialPayrollByMonth.get(month) ?? estimatedPayrollByMonth.get(month) ?? 0;
        const margin = recognized - payroll;
        periodCashVnd += cash;
        periodRefundedVnd += refunded;
        periodPayrollVnd += payroll;
        return {
          period_month: month,
          cash_collected_vnd: cash,
          recognized_vnd: recognized,
          refunded_vnd: refunded,
          teacher_payroll_vnd: payroll,
          gross_margin_vnd: margin,
        };
      });

      const periodMargin = periodRecognizedVnd - periodPayrollVnd;
      const periodMarginRate =
        periodRecognizedVnd > 0
          ? Math.round((periodMargin / periodRecognizedVnd) * 10000) / 10000
          : null;

      return {
        as_of: now.toISOString(),
        from: window.from,
        to: window.to,
        reconciliation: {
          total_confirmed_payments_vnd: totalConfirmed,
          recognized_vnd: totalRecognized,
          refunded_vnd: totalRefunded,
          deferred_liability_vnd: totalDeferred,
          discrepancy_vnd: discrepancy,
        },
        period: {
          cash_collected_vnd: periodCashVnd,
          recognized_vnd: periodRecognizedVnd,
          refunded_vnd: periodRefundedVnd,
          teacher_payroll_vnd: periodPayrollVnd,
          gross_margin_vnd: periodMargin,
          gross_margin_rate: periodMarginRate,
        },
        series,
      };
    });
  }

  async operations(actor: Actor, query: AnalyticsPeriodQuery): Promise<OperationsAnalyticsOutput> {
    requirePermission(actor, 'dashboard.view');
    const now = this.clock.now();
    let window: ReturnType<typeof resolveAnalyticsWindow>;
    try {
      window = resolveAnalyticsWindow(query, now);
    } catch {
      throw new AppError(422, 'INVALID_REPORT_WINDOW');
    }

    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');

      const utilizationRows = (
        await tx.query<{
          teacher_id: string;
          teacher_name: string;
          period_month: string;
          available_hours: number;
          booked_hours: number;
          completed_hours: number;
          utilized_hours: number;
          utilization_rate: number;
        }>(
          `SELECT
             teacher_id,
             teacher_name,
             period_month,
             available_hours,
             booked_hours,
             completed_hours,
             utilized_hours,
             utilization_rate
           FROM teacher_utilization
           WHERE period_month = ANY($1::text[])
           ORDER BY period_month DESC, utilization_rate DESC, teacher_name ASC`,
          [window.months],
        )
      ).rows;

      const cohortRows = (
        await tx.query<{
          cohort_month: string;
          cohort_size: number;
          renewed_students: number;
          multi_enrollment_students: number;
          retention_rate: number;
          total_cohort_revenue_vnd: string;
        }>(
          `SELECT
             cohort_month,
             cohort_size,
             renewed_students,
             multi_enrollment_students,
             retention_rate,
             total_cohort_revenue_vnd::bigint::text AS total_cohort_revenue_vnd
           FROM learner_retention_cohorts
           ORDER BY cohort_month DESC
           LIMIT 24`,
        )
      ).rows;

      let totalAvailable = 0;
      let totalUtilized = 0;
      for (const row of utilizationRows) {
        totalAvailable += Number(row.available_hours);
        totalUtilized += Number(row.utilized_hours);
      }

      let totalCohortStudents = 0;
      let totalRenewedStudents = 0;
      const retentionCohorts = cohortRows.map((row) => {
        totalCohortStudents += Number(row.cohort_size);
        totalRenewedStudents += Number(row.renewed_students);
        return {
          cohort_month: row.cohort_month,
          cohort_size: Number(row.cohort_size),
          renewed_students: Number(row.renewed_students),
          multi_enrollment_students: Number(row.multi_enrollment_students),
          retention_rate: Number(row.retention_rate),
          total_cohort_revenue_vnd: Number(row.total_cohort_revenue_vnd),
        };
      });

      return {
        as_of: now.toISOString(),
        from: window.from,
        to: window.to,
        summary: {
          avg_teacher_utilization:
            totalAvailable > 0
              ? Math.min(1, Math.round((totalUtilized / totalAvailable) * 10000) / 10000)
              : null,
          total_available_hours: Math.round(totalAvailable * 100) / 100,
          total_utilized_hours: Math.round(totalUtilized * 100) / 100,
          overall_retention_rate:
            totalCohortStudents > 0
              ? Math.round((totalRenewedStudents / totalCohortStudents) * 10000) / 10000
              : null,
          total_cohort_students: totalCohortStudents,
          total_renewed_students: totalRenewedStudents,
        },
        teacher_utilization: utilizationRows.map((r) => ({
          teacher_id: r.teacher_id,
          teacher_name: r.teacher_name,
          period_month: r.period_month,
          available_hours: Number(r.available_hours),
          booked_hours: Number(r.booked_hours),
          completed_hours: Number(r.completed_hours),
          utilized_hours: Number(r.utilized_hours),
          utilization_rate: Number(r.utilization_rate),
        })),
        retention_cohorts: retentionCohorts,
      };
    });
  }

  async exportCsv(
    actor: Actor,
    query: AnalyticsExportQuery,
  ): Promise<{ filename: string; body: string }> {
    if (query.report === 'audit') {
      requirePermission(actor, 'audit.view');
    } else if (query.report === 'payroll') {
      requireAnyPermission(actor, 'billing.view', 'payroll.manage', 'audit.view');
    } else {
      requireAnyPermission(actor, 'billing.view', 'audit.view');
    }

    const now = this.clock.now();
    let window: ReturnType<typeof resolveAnalyticsWindow>;
    try {
      window = resolveAnalyticsWindow(query, now);
    } catch {
      throw new AppError(422, 'INVALID_REPORT_WINDOW');
    }

    const iso = (col: string, alias: string) =>
      `CASE WHEN ${col} IS NULL THEN NULL ELSE to_char(${col} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') END AS ${alias}`;

    if (query.report === 'payments') {
      const rows = (
        await this.db.query<{
          id: string;
          enrollment_id: string;
          student_name: string;
          course_title: string;
          method: string;
          reference: string;
          amount_vnd: string;
          credit_units: number;
          status: string;
          confirmed_at: string | null;
          created_at: string;
        }>(
          `SELECT
             p.id,
             p.enrollment_id,
             s.display_name AS student_name,
             e.course_title_snapshot AS course_title,
             p.method,
             p.reference,
             p.amount_vnd::bigint::text AS amount_vnd,
             p.credit_units,
             p.status,
             ${iso('p.confirmed_at', 'confirmed_at')},
             ${iso('p.created_at', 'created_at')}
           FROM payment_records p
           JOIN enrollments e ON e.id = p.enrollment_id
           JOIN users s ON s.id = e.student_id
           WHERE p.created_at >= $1 AND p.created_at < $2
           ORDER BY p.created_at DESC, p.id DESC
           LIMIT $3`,
          [window.fromInstant, window.toExclusive, MAX_EXPORT_ROWS],
        )
      ).rows;

      return {
        filename: `payments-${window.from}-to-${window.to}.csv`,
        body: buildCsv(
          [
            'payment_id',
            'enrollment_id',
            'student_name',
            'course_title',
            'method',
            'reference',
            'amount_vnd',
            'credit_units',
            'status',
            'confirmed_at',
            'created_at',
          ],
          rows.map((r) => [
            r.id,
            r.enrollment_id,
            r.student_name,
            r.course_title,
            r.method,
            r.reference,
            r.amount_vnd,
            r.credit_units,
            r.status,
            r.confirmed_at,
            r.created_at,
          ]),
        ),
      };
    }

    if (query.report === 'credit_liability') {
      const rows = (
        await this.db.query<{
          source_kind: string;
          lot_id: string;
          transfer_id: string | null;
          payment_id: string;
          enrollment_id: string;
          student_name: string;
          course_title: string;
          remaining_unconsumed_units: number;
          held_units: number;
          deferred_units: number;
          deferred_vnd: string;
          expires_at: string | null;
          created_at: string;
        }>(
          `SELECT
             d.source_kind,
             d.lot_id,
             d.transfer_id,
             d.payment_id,
             d.enrollment_id,
             s.display_name AS student_name,
             e.course_title_snapshot AS course_title,
             d.remaining_unconsumed_units,
             d.held_units,
             d.deferred_units,
             d.deferred_vnd::bigint::text AS deferred_vnd,
             ${iso('d.expires_at', 'expires_at')},
             ${iso('d.created_at', 'created_at')}
           FROM deferred_revenue_liability d
           JOIN enrollments e ON e.id = d.enrollment_id
           JOIN users s ON s.id = d.student_id
           WHERE d.deferred_vnd > 0 OR d.deferred_units > 0
           ORDER BY d.created_at DESC, d.lot_id DESC
           LIMIT $1`,
          [MAX_EXPORT_ROWS],
        )
      ).rows;

      return {
        filename: `credit-liability-${window.to}.csv`,
        body: buildCsv(
          [
            'source_kind',
            'lot_id',
            'transfer_id',
            'payment_id',
            'enrollment_id',
            'student_name',
            'course_title',
            'remaining_unconsumed_units',
            'held_units',
            'deferred_units',
            'deferred_vnd',
            'expires_at',
            'created_at',
          ],
          rows.map((r) => [
            r.source_kind,
            r.lot_id,
            r.transfer_id,
            r.payment_id,
            r.enrollment_id,
            r.student_name,
            r.course_title,
            r.remaining_unconsumed_units,
            r.held_units,
            r.deferred_units,
            r.deferred_vnd,
            r.expires_at,
            r.created_at,
          ]),
        ),
      };
    }

    if (query.report === 'payroll') {
      const rows = (
        await this.db.query<{
          period_month: string;
          run_status: string;
          teacher_id: string;
          teacher_name: string;
          completed_lessons: number;
          student_noshow_lessons: number;
          late_cancel_lessons: number;
          taught_hours: string;
          hourly_rate_snapshot_vnd: string;
          final_payout_vnd: string;
          payout_status: string;
          payout_reference: string | null;
          paid_at: string | null;
        }>(
          `SELECT
             r.period_month,
             r.status AS run_status,
             i.teacher_id,
             u.display_name AS teacher_name,
             i.completed_lessons,
             i.student_noshow_lessons,
             i.late_cancel_lessons,
             i.taught_hours::text AS taught_hours,
             i.hourly_rate_snapshot_vnd::bigint::text AS hourly_rate_snapshot_vnd,
             i.final_payout_vnd::bigint::text AS final_payout_vnd,
             i.payout_status,
             i.payout_reference,
             ${iso('i.paid_at', 'paid_at')}
           FROM payroll_items i
           JOIN payroll_runs r ON r.id = i.run_id
           JOIN users u ON u.id = i.teacher_id
           WHERE r.period_month = ANY($1::text[])
           ORDER BY r.period_month DESC, u.display_name ASC
           LIMIT $2`,
          [window.months, MAX_EXPORT_ROWS],
        )
      ).rows;

      return {
        filename: `payroll-${window.from}-to-${window.to}.csv`,
        body: buildCsv(
          [
            'period_month',
            'run_status',
            'teacher_id',
            'teacher_name',
            'completed_lessons',
            'student_noshow_lessons',
            'late_cancel_lessons',
            'taught_hours',
            'hourly_rate_snapshot_vnd',
            'final_payout_vnd',
            'payout_status',
            'payout_reference',
            'paid_at',
          ],
          rows.map((r) => [
            r.period_month,
            r.run_status,
            r.teacher_id,
            r.teacher_name,
            r.completed_lessons,
            r.student_noshow_lessons,
            r.late_cancel_lessons,
            r.taught_hours,
            r.hourly_rate_snapshot_vnd,
            r.final_payout_vnd,
            r.payout_status,
            r.payout_reference,
            r.paid_at,
          ]),
        ),
      };
    }

    const auditRows = (
      await this.db.query<{
        id: string;
        actor_id: string | null;
        actor_email: string | null;
        action: string;
        entity_type: string;
        entity_id: string | null;
        trace_id: string;
        created_at: string;
      }>(
        `SELECT
           a.id,
           a.actor_id,
           u.email AS actor_email,
           a.action,
           a.entity_type,
           a.entity_id,
           a.trace_id,
           ${iso('a.created_at', 'created_at')}
         FROM audit_events a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE a.created_at >= $1 AND a.created_at < $2
         ORDER BY a.created_at DESC, a.id DESC
         LIMIT $3`,
        [window.fromInstant, window.toExclusive, MAX_EXPORT_ROWS],
      )
    ).rows;

    return {
      filename: `audit-${window.from}-to-${window.to}.csv`,
      body: buildCsv(
        [
          'id',
          'actor_id',
          'actor_email',
          'action',
          'entity_type',
          'entity_id',
          'trace_id',
          'created_at',
        ],
        auditRows.map((r) => [
          r.id,
          r.actor_id,
          r.actor_email,
          r.action,
          r.entity_type,
          r.entity_id,
          r.trace_id,
          r.created_at,
        ]),
      ),
    };
  }
}
