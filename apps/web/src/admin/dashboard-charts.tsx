import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { Badge } from '@/admin/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/admin/ui/card';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/admin/ui/chart';
import { Empty, EmptyDescription } from '@/admin/ui/empty';
import { Progress } from '@/admin/ui/progress';
import { Separator } from '@/admin/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/admin/ui/toggle-group';
import { cn } from '@/lib/utils';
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

  const showOperationsCard = visibility.scheduling || visibility.admissions;

  if (!visibility.billing && !showOperationsCard) {
    return null;
  }

  return (
    <section aria-label="Biểu đồ và vận hành" className="grid items-stretch gap-4 lg:grid-cols-3">
      {visibility.billing && (
        <Card
          className={cn(
            'flex h-full flex-col gap-4 p-5',
            !showOperationsCard ? 'lg:col-span-3' : 'lg:col-span-2',
          )}
        >
          <CardHeader className="flex flex-col gap-3 p-0 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-base font-semibold">Dòng tiền trong kỳ</CardTitle>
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

          <CardContent className="flex flex-1 flex-col p-0">
            {chartData.length === 0 ? (
              <Empty className="min-h-[220px] border border-border p-6 md:p-6">
                <EmptyDescription>Chưa có dữ liệu cho kỳ này.</EmptyDescription>
              </Empty>
            ) : !hasFinancialActivity ? (
              <Empty className="min-h-[220px] border border-border p-6 md:p-6">
                <EmptyDescription>Chưa có thu chi trong kỳ.</EmptyDescription>
              </Empty>
            ) : (
              <ChartContainer config={chartConfig} className="h-[230px] w-full aspect-auto">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid
                    vertical={false}
                    stroke="var(--border)"
                    strokeOpacity={0.6}
                    strokeDasharray="3 3"
                  />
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

      {showOperationsCard && (
        <Card
          className={cn('flex h-full flex-col gap-4 p-5', !visibility.billing && 'lg:col-span-3')}
        >
          <CardHeader className="p-0">
            <CardTitle className="text-base font-semibold">
              {visibility.scheduling && visibility.admissions
                ? 'Tình hình buổi học & đăng ký'
                : visibility.scheduling
                  ? 'Tình hình buổi học'
                  : 'Tình hình đăng ký'}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-4 p-0">
            {visibility.scheduling &&
              (summary ? (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Hoàn thành</span>
                      <span className="font-medium tabular-nums">
                        {summary.completed} ({pct(summary.completed)}%)
                      </span>
                    </div>
                    <Progress value={pct(summary.completed)} className="h-1.5" />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Đã lên lịch</span>
                      <span className="font-medium tabular-nums">
                        {summary.scheduled} ({pct(summary.scheduled)}%)
                      </span>
                    </div>
                    <Progress value={pct(summary.scheduled)} className="h-1.5" />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Vắng mặt / Hủy</span>
                      <span className="font-medium tabular-nums">
                        {summary.no_show + summary.cancelled}
                      </span>
                    </div>
                    <Progress
                      value={pct(summary.no_show + summary.cancelled)}
                      className="h-1.5 [&>div]:bg-chart-4"
                    />
                  </div>
                </div>
              ) : (
                <div className="text-sm text-muted-foreground tabular-nums">
                  Hôm nay có{' '}
                  <strong className="font-medium text-foreground">
                    {data.lessons_today.count}
                  </strong>{' '}
                  buổi học.
                </div>
              ))}

            {visibility.admissions && (
              <div className="flex flex-col gap-3">
                {visibility.scheduling && <Separator />}
                <div className="flex flex-col gap-2.5 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">Đăng ký chờ duyệt</span>
                    <div className="flex items-center gap-2.5 whitespace-nowrap">
                      <Badge
                        variant={data.admissions.pending > 0 ? 'warning' : 'secondary'}
                        className="tabular-nums"
                      >
                        {data.admissions.pending}
                      </Badge>
                      <Link
                        to="/admin/dang-ky?trang-thai=pending"
                        className="min-w-[84px] text-right text-xs font-medium text-foreground underline-offset-4 hover:underline"
                      >
                        Xem danh sách
                      </Link>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">Thiếu thông tin</span>
                    <div className="flex items-center gap-2.5 whitespace-nowrap">
                      <Badge
                        variant={data.admissions.needs_information > 0 ? 'warning' : 'secondary'}
                        className="tabular-nums"
                      >
                        {data.admissions.needs_information}
                      </Badge>
                      <Link
                        to="/admin/dang-ky?trang-thai=needs_information"
                        className="min-w-[84px] text-right text-xs font-medium text-foreground underline-offset-4 hover:underline"
                      >
                        Kiểm tra
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </section>
  );
}
