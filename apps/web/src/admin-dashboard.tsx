import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { IconCalendar, IconRefresh } from '@tabler/icons-react';
import { Alert, AlertDescription, AlertTitle } from '@/admin/ui/alert';
import { Button } from '@/admin/ui/button';
import { Input } from '@/admin/ui/input';
import { Label } from '@/admin/ui/label';
import { Skeleton } from '@/admin/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/admin/ui/toggle-group';
import { request, useLoad } from './api';
import { calendarDate, dateKey, shiftDay } from './dates';
import { DashboardCharts } from './admin/dashboard-charts';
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
          <Skeleton key={slot} className="h-[112px] rounded-xl" />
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

  const todayKey = dateKey(new Date());
  const activePreset =
    urlTo === todayKey && urlFrom === shiftDay(todayKey, -6)
      ? '7'
      : urlTo === todayKey && urlFrom === shiftDay(todayKey, -29)
        ? '30'
        : urlTo === todayKey && urlFrom === shiftDay(todayKey, -89)
          ? '90'
          : '';

  const data = result.state === 'ready' ? result.data : undefined;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Tổng quan trung tâm</h1>
          {data && (
            <p className="text-sm text-muted-foreground tabular-nums">
              {calendarDate(data.from)} → {calendarDate(data.to)}
            </p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            type="single"
            variant="outline"
            value={activePreset}
            onValueChange={(next) => {
              if (next === '7' || next === '30' || next === '90') {
                applyPresetDays(Number(next));
              }
            }}
            aria-label="Chọn nhanh khoảng thời gian"
            className="hidden sm:inline-flex"
          >
            <ToggleGroupItem value="7" className="h-9 px-3 text-xs">
              7 ngày
            </ToggleGroupItem>
            <ToggleGroupItem value="30" className="h-9 px-3 text-xs">
              30 ngày
            </ToggleGroupItem>
            <ToggleGroupItem value="90" className="h-9 px-3 text-xs">
              90 ngày
            </ToggleGroupItem>
          </ToggleGroup>

          <div className="flex items-center gap-1.5">
            <Label
              htmlFor="admin-from-date"
              className="text-xs font-medium whitespace-nowrap text-muted-foreground"
            >
              Từ<span className="sr-only"> ngày</span>
            </Label>
            <Input
              id="admin-from-date"
              type="date"
              value={fromInput}
              onChange={(event) => {
                setFromInput(event.target.value);
                setValidationError(null);
              }}
              className="h-9 w-[138px] text-xs"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <Label
              htmlFor="admin-to-date"
              className="text-xs font-medium whitespace-nowrap text-muted-foreground"
            >
              Đến<span className="sr-only"> ngày</span>
            </Label>
            <Input
              id="admin-to-date"
              type="date"
              value={toInput}
              onChange={(event) => {
                setToInput(event.target.value);
                setValidationError(null);
              }}
              className="h-9 w-[138px] text-xs"
            />
          </div>

          <Button type="submit">
            <IconCalendar data-icon="inline-start" />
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
            <Button type="button" variant="outline" size="sm" onClick={reload}>
              <IconRefresh data-icon="inline-start" />
              <span>Thử lại</span>
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {data && !validationError && (
        <>
          <DashboardKpiStrip data={data} />
          <DashboardCharts data={data} />
          <DashboardWorkQueue data={data} />
        </>
      )}
    </div>
  );
}
