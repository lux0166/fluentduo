import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/ui/card';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/admin/ui/chart';
import { Badge } from '@/admin/ui/badge';
import { Progress } from '@/admin/ui/progress';
import { ToggleGroup, ToggleGroupItem } from '@/admin/ui/toggle-group';
import { useAdminUser } from './admin-permissions';
import {
  aggregateDashboardSeries,
  formatVnd,
  resolveDashboardVisibility,
  type DashboardData,
  type SeriesGranularity,
} from './dashboard-utils';

const chartConfig = {
  receipts_vnd: {
    label: 'Thực thu',
    color: 'var(--chart-1)',
  },
  refunds_vnd: {
    label: 'Hoàn tiền',
    color: 'var(--chart-2)',
  },
} satisfies ChartConfig;

function compactVndTick(value: number): string {
  if (value === 0) return '0';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}tr`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(value);
}

/** Bento Tier 2: Revenue/Refund time-series chart (left 2/3) + Operations breakdown (right 1/3). */
export function DashboardCharts({ data }: { data: DashboardData }) {
  const user = useAdminUser();
  const visibility = resolveDashboardVisibility(data, user);
  const [granularity, setGranularity] = useState<SeriesGranularity>('day');

  const chartData = useMemo(
    () => aggregateDashboardSeries(data.series ?? [], granularity),
    [data.series, granularity],
  );

  const hasFinancialActivity = chartData.some(
    (point) => point.receipts_vnd > 0 || point.refunds_vnd > 0,
  );

  const summary = data.lessons_summary;
  const lessonsTotal = summary
    ? summary.completed + summary.scheduled + summary.no_show + summary.cancelled
    : 0;
  const pct = (value: number) => (lessonsTotal > 0 ? Math.round((value / lessonsTotal) * 100) : 0);

  if (!visibility.billing && !visibility.scheduling && !visibility.admissions) {
    return null;
  }

  return (
    <section aria-label="Biểu đồ và vận hành" className="grid gap-4 lg:grid-cols-3">
      {visibility.billing && (
        <Card className="lg:col-span-2 gap-4 py-4">
          <CardHeader className="flex flex-col gap-3 px-4 pb-0 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-0.5">
              <CardTitle className="text-base font-semibold">Dòng tiền trong kỳ</CardTitle>
              <CardDescription className="text-xs">
                So sánh thực thu và hoàn tiền từ {data.from} đến {data.to}
              </CardDescription>
            </div>
            <ToggleGroup
              type="single"
              value={granularity}
              onValueChange={(next) => {
                if (next === 'day' || next === 'week' || next === 'month') {
                  setGranularity(next);
                }
              }}
              size="sm"
              variant="outline"
              aria-label="Đơn vị biểu đồ"
            >
              <ToggleGroupItem value="day" className="text-xs">
                Ngày
              </ToggleGroupItem>
              <ToggleGroupItem value="week" className="text-xs">
                Tuần
              </ToggleGroupItem>
              <ToggleGroupItem value="month" className="text-xs">
                Tháng
              </ToggleGroupItem>
            </ToggleGroup>
          </CardHeader>

          <CardContent className="px-4">
            {chartData.length === 0 ? (
              <div className="flex h-[220px] items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground">
                Chưa có dữ liệu chuỗi ngày cho kỳ này.
              </div>
            ) : !hasFinancialActivity ? (
              <div className="flex h-[220px] flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border text-center">
                <span className="text-sm font-medium text-foreground">
                  Chưa phát sinh thu chi trong kỳ
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  Thực thu {formatVnd(data.receipts.amount_vnd)} · Hoàn tiền{' '}
                  {formatVnd(data.refunds.amount_vnd)}
                </span>
              </div>
            ) : (
              <ChartContainer config={chartConfig} className="h-[230px] w-full aspect-auto">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    tickMargin={8}
                    minTickGap={16}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    width={44}
                    tickFormatter={compactVndTick}
                  />
                  <ChartTooltip
                    content={
                      <ChartTooltipContent
                        formatter={(value, name) => (
                          <div className="flex items-center justify-between gap-4">
                            <span className="text-muted-foreground">
                              {name === 'receipts_vnd' ? 'Thực thu' : 'Hoàn tiền'}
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
                    dataKey="receipts_vnd"
                    fill="var(--color-receipts_vnd)"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="refunds_vnd"
                    fill="var(--color-refunds_vnd)"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ChartContainer>
            )}
          </CardContent>
        </Card>
      )}

      <Card className={visibility.billing ? 'gap-4 py-4' : 'lg:col-span-3 gap-4 py-4'}>
        <CardHeader className="px-4 pb-0">
          <CardTitle className="text-base font-semibold">Vận hành & hàng đợi</CardTitle>
          <CardDescription className="text-xs">
            Tình trạng buổi học và các mục cần đối soát nhanh
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 px-4">
          {visibility.scheduling &&
            (summary ? (
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Hoàn thành</span>
                    <span className="font-medium tabular-nums">
                      {summary.completed} ({pct(summary.completed)}%)
                    </span>
                  </div>
                  <Progress value={pct(summary.completed)} className="h-1.5" />
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Đã lên lịch</span>
                    <span className="font-medium tabular-nums">
                      {summary.scheduled} ({pct(summary.scheduled)}%)
                    </span>
                  </div>
                  <Progress value={pct(summary.scheduled)} className="h-1.5" />
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Vắng mặt / Hủy</span>
                    <span className="font-medium tabular-nums">
                      {summary.no_show + summary.cancelled}
                    </span>
                  </div>
                  <Progress
                    value={pct(summary.no_show + summary.cancelled)}
                    className="h-1.5 [&>div]:bg-amber-500"
                  />
                </div>
              </div>
            ) : (
              <div className="text-xs text-muted-foreground">
                Hôm nay có <strong className="text-foreground">{data.lessons_today.count}</strong>{' '}
                buổi học trong lịch.
              </div>
            ))}

          {(visibility.billing || visibility.admissions) && (
            <div
              className={
                visibility.scheduling
                  ? 'flex flex-col gap-2 border-t border-border pt-3 text-sm'
                  : 'flex flex-col gap-2 text-sm'
              }
            >
              {visibility.billing && (
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-medium text-muted-foreground">
                    {data.bank_exceptions > 0
                      ? `Chuyển khoản cần rà soát · ${data.bank_exceptions}`
                      : 'Đối soát chuyển khoản'}
                  </h3>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={data.bank_exceptions > 0 ? 'danger' : 'secondary'}
                      className="tabular-nums"
                    >
                      {data.bank_exceptions}
                    </Badge>
                    <Link
                      to="/admin/thanh-toan/doi-soat"
                      className="text-xs font-normal text-foreground underline-offset-4 hover:underline"
                    >
                      Mở hộp thư đối soát
                    </Link>
                  </div>
                </div>
              )}

              {visibility.admissions && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Đăng ký chờ duyệt</span>
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={data.admissions.pending > 0 ? 'warning' : 'secondary'}
                        className="tabular-nums"
                      >
                        {data.admissions.pending}
                      </Badge>
                      <Link
                        to="/admin/dang-ky?trang-thai=pending"
                        className="text-xs font-normal text-foreground underline-offset-4 hover:underline"
                      >
                        Xem hàng đợi
                      </Link>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Thiếu thông tin</span>
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={data.admissions.needs_information > 0 ? 'warning' : 'secondary'}
                        className="tabular-nums"
                      >
                        {data.admissions.needs_information}
                      </Badge>
                      <Link
                        to="/admin/dang-ky?trang-thai=needs_information"
                        className="text-xs font-normal text-foreground underline-offset-4 hover:underline"
                      >
                        Kiểm tra
                      </Link>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
