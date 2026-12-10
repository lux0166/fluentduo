import { useMemo, useState } from 'react';
import {
  IconDownload,
  IconRefresh,
  IconScale,
  IconTrendingUp,
  IconUsers,
} from '@tabler/icons-react';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { Alert, AlertDescription, AlertTitle } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/ui/card';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/admin/ui/chart';
import { Input } from '@/admin/ui/input';
import { Label } from '@/admin/ui/label';
import { Progress } from '@/admin/ui/progress';
import { Skeleton } from '@/admin/ui/skeleton';
import { downloadTextFile, request, useLoad, type Output } from '../api';
import { dateKey, shiftDay } from '../dates';
import { hasAdminPermission, useAdminUser } from './admin-permissions';
import { AdminFinanceSubnav } from './admin-subnav';
import { formatVnd } from './dashboard-utils';

type FinancialSummary = Output<'/api/v1/admin/analytics/financial-summary'>;
type OperationsAnalytics = Output<'/api/v1/admin/analytics/operations'>;

const biChartConfig = {
  cash_collected_vnd: {
    label: 'Thu tiền thực tế',
    color: 'var(--chart-1)',
  },
  recognized_vnd: {
    label: 'Doanh thu ghi nhận',
    color: 'var(--chart-2)',
  },
  teacher_payroll_vnd: {
    label: 'Chi thù lao GV',
    color: 'var(--chart-3)',
  },
} satisfies ChartConfig;

function compactVndTick(value: number): string {
  if (value === 0) return '0';
  if (Math.abs(value) >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}tr`;
  }
  if (Math.abs(value) >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(value);
}

function isValidFinancialSummary(value: unknown): value is FinancialSummary {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<FinancialSummary>;
  return Boolean(
    v.reconciliation &&
    typeof v.reconciliation.total_confirmed_payments_vnd === 'number' &&
    typeof v.reconciliation.recognized_vnd === 'number' &&
    typeof v.reconciliation.deferred_liability_vnd === 'number' &&
    v.period &&
    typeof v.period.gross_margin_vnd === 'number' &&
    Array.isArray(v.series),
  );
}

function isValidOperationsAnalytics(value: unknown): value is OperationsAnalytics {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<OperationsAnalytics>;
  return Boolean(
    v.summary && Array.isArray(v.teacher_utilization) && Array.isArray(v.retention_cohorts),
  );
}

export function AdminBiAnalytics({
  from: propFrom,
  to: propTo,
  embedded = false,
}: {
  from?: string;
  to?: string;
  embedded?: boolean;
}) {
  const user = useAdminUser();
  const canViewBilling = hasAdminPermission(user, 'billing.view');
  const canViewDashboard = hasAdminPermission(user, 'dashboard.view');
  const canViewAudit = hasAdminPermission(user, 'audit.view');
  const canManagePayroll = hasAdminPermission(user, 'payroll.manage');

  const today = dateKey(new Date());
  const defaultFrom = propFrom ?? shiftDay(today, -89);
  const defaultTo = propTo ?? today;

  const [fromInput, setFromInput] = useState(defaultFrom);
  const [toInput, setToInput] = useState(defaultTo);
  const [appliedFrom, setAppliedFrom] = useState(defaultFrom);
  const [appliedTo, setAppliedTo] = useState(defaultTo);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportBusy, setExportBusy] = useState<string | null>(null);

  const activeFrom = propFrom ?? appliedFrom;
  const activeTo = propTo ?? appliedTo;

  const finQuery = useLoad(
    `admin:bi:financial:${canViewBilling}:${activeFrom}:${activeTo}`,
    async (signal) => {
      if (!canViewBilling) return null;
      return request<FinancialSummary>(
        `/admin/analytics/financial-summary?from=${encodeURIComponent(activeFrom)}&to=${encodeURIComponent(activeTo)}`,
        { signal },
      );
    },
    { retainOnReload: true },
  );

  const opsQuery = useLoad(
    `admin:bi:operations:${canViewDashboard}:${activeFrom}:${activeTo}`,
    async (signal) => {
      if (!canViewDashboard) return null;
      return request<OperationsAnalytics>(
        `/admin/analytics/operations?from=${encodeURIComponent(activeFrom)}&to=${encodeURIComponent(activeTo)}`,
        { signal },
      );
    },
    { retainOnReload: true },
  );

  const fin =
    finQuery.result.state === 'ready' && isValidFinancialSummary(finQuery.result.data)
      ? finQuery.result.data
      : null;
  const ops =
    opsQuery.result.state === 'ready' && isValidOperationsAnalytics(opsQuery.result.data)
      ? opsQuery.result.data
      : null;

  const chartSeries = useMemo(() => fin?.series ?? [], [fin]);
  const hasChartActivity = chartSeries.some(
    (p) => p.cash_collected_vnd > 0 || p.recognized_vnd > 0 || p.teacher_payroll_vnd > 0,
  );

  if (!canViewBilling && !canViewDashboard) {
    return null;
  }

  async function handleExport(report: 'payments' | 'credit_liability' | 'payroll' | 'audit') {
    setExportError(null);
    setExportStatus(null);
    setExportBusy(report);
    try {
      const filename = await downloadTextFile(
        `/admin/analytics/export.csv?report=${encodeURIComponent(report)}&from=${encodeURIComponent(activeFrom)}&to=${encodeURIComponent(activeTo)}`,
        'text/csv; charset=utf-8',
        `${report}-${activeTo}.csv`,
      );
      setExportStatus(`Đã tải xuống ${filename}`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Không xuất được tệp CSV');
    } finally {
      setExportBusy(null);
    }
  }

  return (
    <section
      aria-label="Báo cáo tài chính và tăng trưởng BI"
      className="flex min-w-0 flex-col gap-4"
    >
      {!embedded && <AdminFinanceSubnav active="analytics" />}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          {embedded ? (
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              Báo cáo Tài chính &amp; Tăng trưởng (Deferred vs Recognized)
            </h2>
          ) : (
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Báo cáo Tài chính &amp; Tăng trưởng BI
            </h1>
          )}
          <p className="text-xs text-muted-foreground">
            Đối soát doanh thu ghi nhận theo giá thực thu, công nợ buổi chưa học, biên lợi nhuận gộp
            và giữ chân học viên.
          </p>
        </div>

        {!embedded && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setAppliedFrom(fromInput);
              setAppliedTo(toInput);
            }}
            className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-background/60 p-2.5"
          >
            <div className="flex flex-col gap-1">
              <Label htmlFor="bi-from" className="text-[11px] text-muted-foreground">
                Từ ngày
              </Label>
              <Input
                id="bi-from"
                type="date"
                value={fromInput}
                onChange={(e) => setFromInput(e.target.value)}
                className="h-8 w-[140px] text-xs"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="bi-to" className="text-[11px] text-muted-foreground">
                Đến ngày
              </Label>
              <Input
                id="bi-to"
                type="date"
                value={toInput}
                onChange={(e) => setToInput(e.target.value)}
                className="h-8 w-[140px] text-xs"
              />
            </div>
            <Button type="submit" size="sm" className="h-8">
              Áp dụng
            </Button>
          </form>
        )}
      </div>

      {canViewBilling && finQuery.result.state === 'loading' && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((slot) => (
            <Skeleton key={slot} className="h-[100px] rounded-xl" />
          ))}
        </div>
      )}

      {canViewBilling && finQuery.result.state === 'error' && (
        <Alert variant="destructive">
          <AlertTitle>Không tải được báo cáo tài chính BI</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>{finQuery.result.message}</span>
            <Button type="button" size="sm" variant="outline" onClick={finQuery.reload}>
              <IconRefresh data-icon="inline-start" className="size-3.5" aria-hidden="true" />
              Thử lại
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {fin && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="min-w-0 gap-2 py-4">
              <CardHeader className="px-4 pb-0">
                <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Tổng đã thu xác nhận
                </CardTitle>
              </CardHeader>
              <CardContent className="px-4">
                <div className="text-xl font-semibold tabular-nums">
                  {formatVnd(fin.reconciliation.total_confirmed_payments_vnd)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Trong kỳ: {formatVnd(fin.period.cash_collected_vnd)}
                </p>
              </CardContent>
            </Card>

            <Card className="min-w-0 gap-2 py-4">
              <CardHeader className="px-4 pb-0">
                <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Doanh thu đã ghi nhận
                </CardTitle>
              </CardHeader>
              <CardContent className="px-4">
                <div className="text-xl font-semibold tabular-nums">
                  {formatVnd(fin.reconciliation.recognized_vnd)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Trong kỳ: {formatVnd(fin.period.recognized_vnd)}
                </p>
              </CardContent>
            </Card>

            <Card className="min-w-0 gap-2 py-4">
              <CardHeader className="px-4 pb-0">
                <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Học phí ứng trước (chưa học)
                </CardTitle>
              </CardHeader>
              <CardContent className="px-4">
                <div className="text-xl font-semibold tabular-nums">
                  {formatVnd(fin.reconciliation.deferred_liability_vnd)}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Tiền đã đóng cho các buổi chưa diễn ra · Đã hoàn:{' '}
                  {formatVnd(fin.reconciliation.refunded_vnd)}
                </p>
              </CardContent>
            </Card>

            <Card className="min-w-0 gap-2 py-4">
              <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
                <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Biên lợi nhuận gộp kỳ
                </CardTitle>
                <IconScale className="size-4 text-muted-foreground" aria-hidden="true" />
              </CardHeader>
              <CardContent className="px-4">
                <div className="text-xl font-semibold tabular-nums">
                  {formatVnd(fin.period.gross_margin_vnd)}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>
                    {fin.period.gross_margin_rate !== null
                      ? `${(fin.period.gross_margin_rate * 100).toFixed(1)}%`
                      : '—'}{' '}
                    · Lương GV {formatVnd(fin.period.teacher_payroll_vnd)}
                  </span>
                  <Badge
                    variant={fin.reconciliation.discrepancy_vnd === 0 ? 'secondary' : 'destructive'}
                    className="text-[10px]"
                  >
                    Lệch sổ cái: {formatVnd(fin.reconciliation.discrepancy_vnd)}
                  </Badge>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="min-w-0 gap-4 py-4">
            <CardHeader className="flex flex-col gap-3 px-4 pb-0 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 flex-col gap-0.5">
                <CardTitle className="text-base font-semibold">
                  Thu thực tế vs Ghi nhận vs Chi lương GV
                </CardTitle>
                <CardDescription className="text-xs">
                  Theo dõi chênh lệch dòng tiền thu trước và doanh thu thực học theo tháng
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={exportBusy !== null}
                  onClick={() => void handleExport('payments')}
                  className="h-8 gap-1.5 text-xs"
                >
                  <IconDownload data-icon="inline-start" className="size-3.5" aria-hidden="true" />
                  <span>CSV Thanh toán</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={exportBusy !== null}
                  onClick={() => void handleExport('credit_liability')}
                  className="h-8 gap-1.5 text-xs"
                >
                  <IconDownload data-icon="inline-start" className="size-3.5" aria-hidden="true" />
                  <span>CSV Công nợ buổi</span>
                </Button>
                {(canManagePayroll || canViewBilling) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={exportBusy !== null}
                    onClick={() => void handleExport('payroll')}
                    className="h-8 gap-1.5 text-xs"
                  >
                    <IconDownload
                      data-icon="inline-start"
                      className="size-3.5"
                      aria-hidden="true"
                    />
                    <span>CSV Thù lao GV</span>
                  </Button>
                )}
                {canViewAudit && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={exportBusy !== null}
                    onClick={() => void handleExport('audit')}
                    className="h-8 gap-1.5 text-xs"
                  >
                    <IconDownload
                      data-icon="inline-start"
                      className="size-3.5"
                      aria-hidden="true"
                    />
                    <span>CSV Kiểm toán</span>
                  </Button>
                )}
              </div>
            </CardHeader>

            <CardContent className="flex flex-col gap-3 px-4">
              {exportStatus && (
                <p className="text-xs text-emerald-700 dark:text-emerald-400">{exportStatus}</p>
              )}
              {exportError && <p className="text-xs text-destructive">{exportError}</p>}

              {!hasChartActivity ? (
                <div className="flex h-[220px] items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground">
                  Chưa có dữ liệu tài chính phát sinh trong khoảng thời gian này.
                </div>
              ) : (
                <ChartContainer config={biChartConfig} className="h-[240px] w-full aspect-auto">
                  <BarChart data={chartSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" />
                    <XAxis
                      dataKey="period_month"
                      tickLine={false}
                      axisLine={false}
                      tickMargin={8}
                    />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      width={48}
                      tickFormatter={compactVndTick}
                    />
                    <ChartTooltip
                      content={
                        <ChartTooltipContent
                          formatter={(value, name) => (
                            <div className="flex items-center justify-between gap-4">
                              <span className="text-muted-foreground">
                                {name === 'cash_collected_vnd'
                                  ? 'Thu thực tế'
                                  : name === 'recognized_vnd'
                                    ? 'Ghi nhận'
                                    : 'Chi lương GV'}
                              </span>
                              <span className="font-mono font-medium tabular-nums">
                                {formatVnd(Number(value))}
                              </span>
                            </div>
                          )}
                        />
                      }
                    />
                    <Bar
                      dataKey="cash_collected_vnd"
                      fill="var(--color-cash_collected_vnd)"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="recognized_vnd"
                      fill="var(--color-recognized_vnd)"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="teacher_payroll_vnd"
                      fill="var(--color-teacher_payroll_vnd)"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ChartContainer>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {ops && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="min-w-0 gap-3 py-4">
            <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
              <div className="flex flex-col gap-0.5">
                <CardTitle className="text-base font-semibold">Tỷ lệ lấp đầy giờ rảnh GV</CardTitle>
                <CardDescription className="text-xs">
                  Trung bình:{' '}
                  {ops.summary.avg_teacher_utilization !== null
                    ? `${(ops.summary.avg_teacher_utilization * 100).toFixed(1)}%`
                    : 'Chưa có dữ liệu'}{' '}
                  ({ops.summary.total_utilized_hours}g / {ops.summary.total_available_hours}g)
                </CardDescription>
              </div>
              <IconUsers className="size-4 text-muted-foreground" aria-hidden="true" />
            </CardHeader>
            <CardContent className="flex flex-col gap-2.5 px-4">
              {ops.teacher_utilization.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Chưa có lịch rảnh hoặc buổi học trong kỳ đã chọn.
                </p>
              ) : (
                ops.teacher_utilization.slice(0, 6).map((row) => {
                  const pct = Math.round(row.utilization_rate * 100);
                  return (
                    <div
                      key={`${row.teacher_id}:${row.period_month}`}
                      className="flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium">
                          {row.teacher_name} · {row.period_month}
                        </span>
                        <span className="shrink-0 tabular-nums text-muted-foreground">
                          {row.utilized_hours}g / {row.available_hours}g ({pct}%)
                        </span>
                      </div>
                      <Progress value={pct} className="h-1.5" />
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0 gap-3 py-4">
            <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
              <div className="flex flex-col gap-0.5">
                <CardTitle className="text-base font-semibold">
                  Cohort giữ chân &amp; gia hạn học viên
                </CardTitle>
                <CardDescription className="text-xs">
                  Tỷ lệ gia hạn tổng thể:{' '}
                  {ops.summary.overall_retention_rate !== null
                    ? `${(ops.summary.overall_retention_rate * 100).toFixed(1)}%`
                    : 'Chưa có dữ liệu'}{' '}
                  ({ops.summary.total_renewed_students}/{ops.summary.total_cohort_students} học
                  viên)
                </CardDescription>
              </div>
              <IconTrendingUp className="size-4 text-muted-foreground" aria-hidden="true" />
            </CardHeader>
            <CardContent className="flex flex-col gap-2 px-4">
              {ops.retention_cohorts.length === 0 ? (
                <p className="text-xs text-muted-foreground">Chưa có cohort thanh toán nào.</p>
              ) : (
                ops.retention_cohorts.slice(0, 6).map((cohort) => (
                  <div
                    key={cohort.cohort_month}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-xs"
                  >
                    <div className="flex flex-col">
                      <span className="font-semibold tabular-nums">{cohort.cohort_month}</span>
                      <span className="text-muted-foreground tabular-nums">
                        {cohort.renewed_students}/{cohort.cohort_size} HV gia hạn
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary" className="tabular-nums">
                        {(cohort.retention_rate * 100).toFixed(1)}%
                      </Badge>
                      <span className="font-mono tabular-nums text-muted-foreground">
                        {formatVnd(cohort.total_cohort_revenue_vnd)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </section>
  );
}
