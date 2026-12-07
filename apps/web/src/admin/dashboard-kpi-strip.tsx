import { Link } from 'react-router';
import { IconArrowDownRight, IconArrowUpRight } from '@tabler/icons-react';
import { Card, CardContent, CardHeader } from '@/admin/ui/card';
import { cn } from '@/lib/utils';
import { useAdminUser } from './admin-permissions';
import {
  computeDeltaPercent,
  formatVnd,
  resolveDashboardVisibility,
  type DashboardData,
} from './dashboard-utils';

function DeltaLine({
  current,
  previous,
  invertGood = false,
}: {
  current: number;
  previous: number | undefined;
  invertGood?: boolean;
}) {
  if (previous === undefined) return null;
  const delta = computeDeltaPercent(current, previous);
  if (!delta) return null;

  const positiveTone = invertGood ? delta.direction === 'down' : delta.direction === 'up';
  const negativeTone = invertGood ? delta.direction === 'up' : delta.direction === 'down';

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap',
        positiveTone && 'text-status-success-fg',
        negativeTone && 'text-status-danger-fg',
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

  const pendingQueueTotal =
    (visibility.billing
      ? data.pending_payments.count + data.pending_refunds.count + data.low_credits.count
      : 0) +
    (visibility.admissions ? data.admissions.pending + data.admissions.needs_information : 0) +
    (visibility.scheduling ? data.overdue_lessons.count : 0);

  const lessonsTotal = data.lessons_summary
    ? data.lessons_summary.completed +
      data.lessons_summary.scheduled +
      data.lessons_summary.no_show +
      data.lessons_summary.cancelled
    : data.lessons_today.count;

  const firstRefundEnrollmentId = data.pending_refunds.items[0]?.enrollment_id;

  const activeQueueItems: Array<{ label: string; count: number }> = [];
  if (visibility.billing && data.pending_payments.count > 0) {
    activeQueueItems.push({ label: 'chờ thu', count: data.pending_payments.count });
  }
  if (visibility.billing && data.pending_refunds.count > 0) {
    activeQueueItems.push({ label: 'hoàn tiền', count: data.pending_refunds.count });
  }
  if (visibility.admissions) {
    const admissionsCount = data.admissions.pending + data.admissions.needs_information;
    if (admissionsCount > 0) {
      activeQueueItems.push({ label: 'đăng ký', count: admissionsCount });
    }
  }
  if (visibility.billing && data.low_credits.count > 0) {
    activeQueueItems.push({ label: 'sắp hết buổi', count: data.low_credits.count });
  }
  if (visibility.scheduling && data.overdue_lessons.count > 0) {
    activeQueueItems.push({ label: 'quá hạn', count: data.overdue_lessons.count });
  }

  const showQueueCard = visibility.billing || visibility.admissions || visibility.scheduling;
  const primaryQueueItems = activeQueueItems.slice(0, 2);
  const extraQueueCount = activeQueueItems.slice(2).reduce((sum, item) => sum + item.count, 0);

  return (
    <section
      aria-label="Chỉ số trọng tâm"
      className="grid items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {visibility.billing && (
        <Card className="h-full gap-2.5 p-5">
          <CardHeader className="p-0">
            <h3
              data-slot="card-title"
              className="text-sm font-medium leading-none text-muted-foreground"
            >
              Tiền đã thu
            </h3>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-2 p-0">
            <div className="text-2xl font-semibold leading-none tracking-tight tabular-nums">
              {formatVnd(data.receipts.amount_vnd)}
            </div>
            <div className="mt-auto flex min-h-4 flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span className="tabular-nums">{data.receipts.count} giao dịch</span>
              <DeltaLine
                current={data.receipts.amount_vnd}
                previous={data.previous_period?.receipts.amount_vnd}
              />
            </div>
          </CardContent>
        </Card>
      )}

      {visibility.billing && (
        <Card role="region" aria-labelledby="admin-refunds-heading" className="h-full gap-2.5 p-5">
          <CardHeader className="p-0">
            <h3
              id="admin-refunds-heading"
              data-slot="card-title"
              className="text-sm font-medium leading-none text-muted-foreground"
            >
              Tiền đã hoàn
            </h3>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-2 p-0">
            <div className="text-2xl font-semibold leading-none tracking-tight tabular-nums">
              {formatVnd(data.refunds.amount_vnd)}
            </div>
            <div className="mt-auto flex min-h-4 flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span className="tabular-nums">{data.refunds.count} hồ sơ</span>
              {firstRefundEnrollmentId ? (
                <Link
                  to={`/admin/thanh-toan?ho-so=${firstRefundEnrollmentId}`}
                  className="font-medium whitespace-nowrap text-accent-brand hover:underline"
                >
                  Xem hồ sơ hoàn tiền
                </Link>
              ) : (
                <DeltaLine
                  current={data.refunds.amount_vnd}
                  previous={data.previous_period?.refunds.amount_vnd}
                  invertGood
                />
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="h-full gap-2.5 p-5">
        <CardHeader className="p-0">
          <h3
            data-slot="card-title"
            className="text-sm font-medium leading-none text-muted-foreground"
          >
            Học viên hoạt động
          </h3>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col gap-2 p-0">
          <div className="text-2xl font-semibold leading-none tracking-tight tabular-nums">
            {data.counts.active_students}
          </div>
          <div className="mt-auto flex min-h-4 flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground tabular-nums">
            <span>
              {data.counts.active_enrollments} hồ sơ, {data.counts.active_teachers} GV
            </span>
            {visibility.scheduling && (
              <span>
                {lessonsTotal} buổi {data.lessons_summary ? 'trong kỳ' : 'hôm nay'}
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {showQueueCard && (
        <Card className="h-full gap-2.5 p-5">
          <CardHeader className="p-0">
            <h3
              data-slot="card-title"
              className="text-sm font-medium leading-none text-muted-foreground"
            >
              Việc cần xử lý
            </h3>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-2 p-0">
            <div className="text-2xl font-semibold leading-none tracking-tight tabular-nums">
              {pendingQueueTotal}
            </div>
            <div className="mt-auto flex min-h-4 flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground tabular-nums">
              {activeQueueItems.length === 0 ? (
                <span>Không có mục chờ</span>
              ) : (
                <>
                  <span>
                    {primaryQueueItems.map((item) => `${item.count} ${item.label}`).join(', ')}
                  </span>
                  {extraQueueCount > 0 && <span>+{extraQueueCount} mục khác</span>}
                </>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </section>
  );
}
