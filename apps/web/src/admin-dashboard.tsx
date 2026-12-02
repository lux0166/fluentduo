import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { IconCalendar, IconRefresh } from '@tabler/icons-react';
import { Alert, AlertDescription, AlertTitle } from '@/admin/ui/alert';
import { Button } from '@/admin/ui/button';
import { Input } from '@/admin/ui/input';
import { Label } from '@/admin/ui/label';
import { Skeleton } from '@/admin/ui/skeleton';
import { request, useLoad } from './api';
import { dateKey, shiftDay } from './dates';
import { DashboardCharts } from './admin/dashboard-charts';
import { AdminBiAnalytics } from './admin/admin-bi-analytics';
import { DashboardKpiStrip } from './admin/dashboard-kpi-strip';
import { validateDashboardPeriod, type DashboardData } from './admin/dashboard-utils';
import { DashboardWorkQueue } from './admin/dashboard-work-queue';

function defaultPeriod() {
  const today = dateKey(new Date());
  return { from: shiftDay(today, -29), to: today };
}

function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="Đang tải tổng quan">
      <span className="sr-only" role="status">
        Đang tải dữ liệu tổng quan…
      </span>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((slot) => (
          <Skeleton key={slot} className="h-[108px] rounded-xl" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-[300px] rounded-xl lg:col-span-2" />
        <Skeleton className="h-[300px] rounded-xl" />
      </div>
      <Skeleton className="h-[220px] rounded-xl" />
    </div>
  );
}

/** Redesigned flagship Admin overview consuming one aggregate dashboard endpoint. */
export function AdminDashboard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const fallback = defaultPeriod();
  const urlFrom = searchParams.get('tu') ?? fallback.from;
  const urlTo = searchParams.get('den') ?? fallback.to;

  const [fromInput, setFromInput] = useState(urlFrom);
  const [toInput, setToInput] = useState(urlTo);
  const [validationError, setValidationError] = useState<string | null>(() =>
    validateDashboardPeriod(urlFrom, urlTo),
  );

  useEffect(() => {
    setFromInput(urlFrom);
    setToInput(urlTo);
    setValidationError(validateDashboardPeriod(urlFrom, urlTo));
  }, [urlFrom, urlTo]);

  const urlError = validateDashboardPeriod(urlFrom, urlTo);
  const queryKey = urlError
    ? `admin:dashboard:invalid:${urlFrom}:${urlTo}`
    : `admin:dashboard:${urlFrom}:${urlTo}`;

  const { result, reload } = useLoad<DashboardData | null>(
    queryKey,
    async (signal) => {
      if (urlError) return null;
      return request<DashboardData>(
        `/admin/dashboard?from=${encodeURIComponent(urlFrom)}&to=${encodeURIComponent(urlTo)}`,
        { signal },
      );
    },
    { retainOnReload: true },
  );

  function applyPeriod(nextFrom: string, nextTo: string) {
    setFromInput(nextFrom);
    setToInput(nextTo);
    const problem = validateDashboardPeriod(nextFrom, nextTo);
    setValidationError(problem);
    if (problem) return;
    if (nextFrom === urlFrom && nextTo === urlTo) {
      reload();
    } else {
      setSearchParams({ tu: nextFrom, den: nextTo });
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    applyPeriod(fromInput, toInput);
  }

  function applyPresetDays(days: number) {
    const today = dateKey(new Date());
    applyPeriod(shiftDay(today, -(days - 1)), today);
  }

  const data = result.state === 'ready' ? result.data : undefined;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Tổng quan trung tâm</h1>
          <p className="text-sm text-muted-foreground">
            {data
              ? `Kỳ ${data.from} → ${data.to} · Cập nhật tới ${data.today}`
              : 'Theo dõi thu chi, lớp học hôm nay và hàng đợi cần duyệt.'}
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex flex-wrap items-end gap-2.5 rounded-xl border border-border bg-background/60 p-2.5"
        >
          <div className="hidden sm:flex items-center gap-1 pr-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2.5 text-xs"
              onClick={() => applyPresetDays(7)}
            >
              7 ngày
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2.5 text-xs"
              onClick={() => applyPresetDays(30)}
            >
              30 ngày
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2.5 text-xs"
              onClick={() => applyPresetDays(90)}
            >
              90 ngày
            </Button>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="admin-from-date" className="text-[11px] text-muted-foreground">
              Từ ngày
            </Label>
            <Input
              id="admin-from-date"
              type="date"
              value={fromInput}
              onChange={(event) => {
                setFromInput(event.target.value);
                setValidationError(null);
              }}
              className="h-8 w-[142px] text-xs"
            />
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="admin-to-date" className="text-[11px] text-muted-foreground">
              Đến ngày
            </Label>
            <Input
              id="admin-to-date"
              type="date"
              value={toInput}
              onChange={(event) => {
                setToInput(event.target.value);
                setValidationError(null);
              }}
              className="h-8 w-[142px] text-xs"
            />
          </div>

          <Button type="submit" size="sm" className="h-8 gap-1.5">
            <IconCalendar className="size-3.5" data-icon="inline-start" />
            <span>Xem theo kỳ</span>
          </Button>
        </form>
      </div>

      {validationError && (
        <Alert variant="destructive">
          <AlertTitle>Khoảng thời gian chưa hợp lệ</AlertTitle>
          <AlertDescription>{validationError}</AlertDescription>
        </Alert>
      )}

      {!urlError && result.state === 'loading' && <DashboardSkeleton />}

      {!urlError && result.state === 'error' && (
        <Alert variant="destructive">
          <AlertTitle>Không tải được tổng quan trung tâm</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span>{result.message}</span>
            <Button type="button" variant="outline" size="sm" onClick={reload} className="gap-1.5">
              <IconRefresh className="size-3.5" data-icon="inline-start" />
              <span>Thử lại</span>
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {data && !validationError && (
        <>
          <DashboardKpiStrip data={data} />
          <DashboardCharts data={data} />
          <AdminBiAnalytics from={data.from} to={data.to} embedded />
          <DashboardWorkQueue data={data} />
        </>
      )}
    </div>
  );
}
