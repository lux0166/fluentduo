import { Link } from 'react-router';
import {
  IconAlertCircle,
  IconArrowDownRight,
  IconArrowUpRight,
  IconCash,
  IconReceiptRefund,
  IconUsersGroup,
} from '@tabler/icons-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/admin/ui/card';
import { cn } from '@/lib/utils';
import { useAdminUser } from './admin-permissions';
import {
  computeDeltaPercent,
  formatVnd,
  resolveDashboardVisibility,
  type DashboardData,
  type DashboardVisibility,
} from './dashboard-utils';

/** Computes total pending queue items and domain-scoped breakdown segments. */
export function buildPendingQueueBreakdown(
  data: Pick<
    DashboardData,
    | 'bank_exceptions'
    | 'pending_payments'
    | 'pending_refunds'
    | 'low_credits'
    | 'admissions'
    | 'overdue_lessons'
  >,
  visibility: DashboardVisibility,
): { total: number; parts: string[] } {
  const admissionsCount = data.admissions.pending + data.admissions.needs_information;
  const total =
    (visibility.billing
      ? data.bank_exceptions +
        data.pending_payments.count +
        data.pending_refunds.count +
        data.low_credits.count
      : 0) +
    (visibility.admissions ? admissionsCount : 0) +
    (visibility.scheduling ? data.overdue_lessons.count : 0);

  const parts: string[] = [];
  if (visibility.billing) {
    parts.push(`${data.pending_payments.count} thu`);
    parts.push(`${data.pending_refunds.count} hoàn`);
  }
  if (visibility.admissions) {
    parts.push(`${admissionsCount} đăng ký`);
  }
  if (visibility.billing) {
    parts.push(`${data.bank_exceptions} đối soát`);
    parts.push(`${data.low_credits.count} gia hạn`);
  }
  if (visibility.scheduling) {
    parts.push(`${data.overdue_lessons.count} buổi quá hạn`);
  }

  return { total, parts };
}

function DeltaLine({
  current,
  previous,
  invertGood = false,
  fallback,
}: {
  current: number;
  previous: number | undefined;
  invertGood?: boolean;
  fallback: string;
}) {
  if (previous === undefined) {
    return <span className="text-xs text-muted-foreground">{fallback}</span>;
  }
  const delta = computeDeltaPercent(current, previous);
  if (!delta) {
    return <span className="text-xs text-muted-foreground">{fallback}</span>;
  }
  const positiveTone = invertGood ? delta.direction === 'down' : delta.direction === 'up';
  const negativeTone = invertGood ? delta.direction === 'up' : delta.direction === 'down';

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 text-xs font-medium',
        positiveTone && 'text-emerald-600 dark:text-emerald-400',
        negativeTone && 'text-rose-600 dark:text-rose-400',
        delta.direction === 'flat' && 'text-muted-foreground',
      )}
    >
      {delta.direction === 'up' && <IconArrowUpRight className="size-3.5 shrink-0" />}
      {delta.direction === 'down' && <IconArrowDownRight className="size-3.5 shrink-0" />}
      <span>{delta.label}</span>
    </span>
  );
}

/** 4-column summary KPI strip at the top of the Admin overview. */
export function DashboardKpiStrip({ data }: { data: DashboardData }) {
  const user = useAdminUser();
  const visibility = resolveDashboardVisibility(data, user);

  const { total: pendingQueueTotal, parts: queueParts } = buildPendingQueueBreakdown(
    data,
    visibility,
  );

  const lessonsTotal = data.lessons_summary
    ? data.lessons_summary.completed +
      data.lessons_summary.scheduled +
      data.lessons_summary.no_show +
      data.lessons_summary.cancelled
    : data.lessons_today.count;

  const firstRefundEnrollmentId = data.pending_refunds.items[0]?.enrollment_id;

  const showQueueCard = visibility.billing || visibility.admissions || visibility.scheduling;

  return (
    <section aria-label="Chỉ số trọng tâm" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {visibility.billing && (
        <Card className="gap-3 py-4">
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
            <h3
              data-slot="card-title"
              className="text-xs font-medium tracking-wide text-muted-foreground uppercase"
            >
              Tiền đã thu
            </h3>
            <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <IconCash className="size-4" />
            </span>
          </CardHeader>
          <CardContent className="flex flex-col gap-1.5 px-4">
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {formatVnd(data.receipts.amount_vnd)}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
              <span className="tabular-nums">{data.receipts.count} giao dịch</span>
              <DeltaLine
                current={data.receipts.amount_vnd}
                previous={data.previous_period?.receipts.amount_vnd}
                fallback="Trong kỳ đã chọn"
              />
            </div>
          </CardContent>
        </Card>
      )}

      {visibility.billing && (
        <Card role="region" aria-labelledby="admin-refunds-heading" className="gap-3 py-4">
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
            <h3
              id="admin-refunds-heading"
              data-slot="card-title"
              className="text-xs font-medium tracking-wide text-muted-foreground uppercase"
            >
              Tiền đã hoàn
            </h3>
            <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <IconReceiptRefund className="size-4" />
            </span>
          </CardHeader>
          <CardContent className="flex flex-col gap-1.5 px-4">
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {formatVnd(data.refunds.amount_vnd)}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
              <span className="tabular-nums">{data.refunds.count} hồ sơ</span>
              {firstRefundEnrollmentId ? (
                <Link
                  to={`/admin/thanh-toan?ho-so=${firstRefundEnrollmentId}`}
                  className="font-medium text-[var(--accent-brand)] hover:underline"
                >
                  Xem hồ sơ hoàn tiền
                </Link>
              ) : (
                <DeltaLine
                  current={data.refunds.amount_vnd}
                  previous={data.previous_period?.refunds.amount_vnd}
                  invertGood
                  fallback="Không có hoàn tiền chờ duyệt"
                />
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="gap-3 py-4">
        <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
          <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Học viên hoạt động
          </CardTitle>
          <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
            <IconUsersGroup className="size-4" />
          </span>
        </CardHeader>
        <CardContent className="flex flex-col gap-1.5 px-4">
          <div className="text-2xl font-semibold tracking-tight tabular-nums">
            {data.counts.active_students}
          </div>
          <div className="text-xs text-muted-foreground tabular-nums">
            {data.counts.active_enrollments} hồ sơ · {data.counts.active_teachers} GV
            {visibility.scheduling && (
              <>
                {' '}
                · {lessonsTotal} buổi {data.lessons_summary ? 'trong kỳ' : 'hôm nay'}
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {showQueueCard && (
        <Card className="gap-3 py-4">
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
            <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Hàng đợi xử lý
            </CardTitle>
            <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <IconAlertCircle className="size-4" />
            </span>
          </CardHeader>
          <CardContent className="flex flex-col gap-1.5 px-4">
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {pendingQueueTotal}
            </div>
            <div className="text-xs text-muted-foreground tabular-nums">
              {queueParts.join(' · ')}
            </div>
          </CardContent>
        </Card>
      )}
    </section>
  );
}
