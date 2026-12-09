import { useState } from 'react';
import { Link } from 'react-router';
import {
  IconAlertCircle,
  IconArrowRight,
  IconBook,
  IconClock,
  IconTargetArrow,
  IconTrendingUp,
} from '@tabler/icons-react';
import type { Role } from './api';
import { assessmentSkills, skillNames, type Skill } from './assessment-data';
import { fullDay } from './dates';
import {
  buildTimelineSeriesData,
  formatTimelineSourceLabel,
  type ProgressTimelineOutput,
} from './progress-timeline-api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

type SeriesKey = 'overall' | Skill;

const SERIES_META: Readonly<
  Record<
    SeriesKey,
    {
      label: string;
      stroke: string;
      dash?: string | undefined;
    }
  >
> = {
  overall: { label: 'Tổng điểm', stroke: 'var(--primary)' },
  listening: { label: skillNames.listening, stroke: 'var(--learner-skill-listening-fg)' },
  speaking: { label: skillNames.speaking, stroke: 'var(--learner-skill-speaking-fg)' },
  reading: { label: skillNames.reading, stroke: 'var(--learner-skill-reading-fg)' },
  writing: { label: skillNames.writing, stroke: 'var(--learner-skill-writing-fg)' },
};

const ALL_SERIES: readonly SeriesKey[] = ['overall', ...assessmentSkills];

function scoreOf(
  point: ProgressTimelineOutput['points'][number],
  series: SeriesKey,
): number | null {
  if (series === 'overall') {
    return typeof point.overall_score === 'number' && Number.isFinite(point.overall_score)
      ? point.overall_score
      : null;
  }
  const value = point.skills[series];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function shortDateVi(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  const date = new Date(parsed);
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

export function ProgressTimelineChart({
  timeline,
  enrollmentId,
  role = 'student',
  compact = false,
}: {
  timeline: ProgressTimelineOutput;
  enrollmentId: string;
  role?: Role | undefined;
  compact?: boolean | undefined;
}) {
  const [visibleSeries, setVisibleSeries] = useState<readonly SeriesKey[]>(ALL_SERIES);
  const series = buildTimelineSeriesData(timeline);

  function toggleSeries(key: SeriesKey) {
    setVisibleSeries((prev) => {
      if (prev.includes(key)) {
        return prev.length > 1 ? prev.filter((item) => item !== key) : prev;
      }
      return [...prev, key];
    });
  }

  const reassessmentHref =
    role === 'teacher'
      ? `/teacher/danh-gia?ho-so=${encodeURIComponent(enrollmentId)}`
      : role === 'admin'
        ? `/admin/danh-gia?ho-so=${encodeURIComponent(enrollmentId)}`
        : `/student/nang-luc?ho-so=${encodeURIComponent(enrollmentId)}`;

  const width = compact ? 320 : 680;
  const height = compact ? 156 : 240;
  const padLeft = compact ? 28 : 38;
  const padRight = compact ? 14 : 20;
  const padTop = 16;
  const padBottom = compact ? 26 : 34;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;

  const yForScore = (score: number) => {
    const clamped = Math.max(0, Math.min(100, score));
    return padTop + (1 - clamped / 100) * plotHeight;
  };
  const xForIndex = (index: number, total: number) => {
    if (total <= 1) return padLeft + plotWidth / 2;
    return padLeft + (index / (total - 1)) * plotWidth;
  };

  const gridLevels = compact ? [0, 50, 100] : [0, 25, 50, 75, 100];

  const chartBody = (
    <div className="flex min-w-0 flex-col gap-4" data-testid="progress-timeline-chart">
      {series.reassessmentBanner.show && (
        <div
          data-testid="milestone-reassessment-banner"
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-warning-border bg-status-warning-bg px-4 py-3 text-sm text-status-warning-fg"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <IconAlertCircle
              size={18}
              stroke={1.8}
              className="mt-0.5 shrink-0"
              aria-hidden="true"
            />
            <div className="flex min-w-0 flex-col gap-0.5">
              <strong className="font-semibold text-foreground">
                Đến mốc tái đánh giá định kỳ
              </strong>
              <span className="text-xs leading-relaxed">
                {series.reassessmentBanner.label} ({series.reassessmentBanner.lessonsSince}/
                {series.reassessmentBanner.cadence} buổi kể từ lần đánh giá gần nhất).
              </span>
            </div>
          </div>
          <Button variant="outline" size="sm" asChild>
            <Link to={reassessmentHref}>
              <span>{role === 'teacher' ? 'Tạo đánh giá định kỳ' : 'Xem đánh giá năng lực'}</span>
              <IconArrowRight data-icon="inline-end" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      )}

      <div
        className={cn('grid gap-2.5', compact ? 'grid-cols-2' : 'grid-cols-2 lg:grid-cols-4')}
        aria-label="Tổng hợp tích lũy toàn khóa"
      >
        <div className="flex flex-col gap-1 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <IconClock size={14} stroke={1.8} aria-hidden="true" />
            <span>Giờ học tích lũy</span>
          </div>
          <strong className="text-base font-bold text-foreground tabular-nums">
            {series.totalStudyHoursLabel}
          </strong>
        </div>

        <div className="flex flex-col gap-1 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <IconBook size={14} stroke={1.8} aria-hidden="true" />
            <span>Buổi đã hoàn thành</span>
          </div>
          <strong className="text-base font-bold text-foreground tabular-nums">
            {timeline.total_completed_lessons} buổi
          </strong>
        </div>

        <div className="flex flex-col gap-1 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <IconTargetArrow size={14} stroke={1.8} aria-hidden="true" />
            <span>Mục tiêu CEFR</span>
          </div>
          <strong className="text-base font-bold text-foreground tabular-nums">
            {timeline.current_cefr ?? '—'} → {timeline.target_cefr ?? '—'}
          </strong>
        </div>

        <div className="flex flex-col gap-1 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <IconTrendingUp size={14} stroke={1.8} aria-hidden="true" />
            <span>Chu kỳ kiểm tra</span>
          </div>
          <strong className="text-base font-bold text-foreground tabular-nums">
            {timeline.lessons_since_last_assessment}/{timeline.recommended_cadence_lessons} buổi
          </strong>
        </div>
      </div>

      {!compact && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Chọn đường kỹ năng"
        >
          {ALL_SERIES.map((key) => {
            const active = visibleSeries.includes(key);
            const meta = SERIES_META[key];
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => toggleSeries(key)}
                className={cn(
                  'inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                  active
                    ? 'border-foreground/25 bg-card text-foreground shadow-2xs'
                    : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground',
                )}
              >
                <span
                  aria-hidden="true"
                  className="inline-block size-2.5 rounded-full"
                  style={{ backgroundColor: meta.stroke }}
                />
                <span>{meta.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {series.points.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/30 px-4 py-4 text-xs text-muted-foreground">
          Chưa có mốc điểm nào theo thời gian. Biểu đồ sẽ tự cập nhật sau đánh giá đầu vào, đánh giá
          định kỳ của giáo viên, bài kiểm tra hoặc đánh giá chặng PCE.
        </div>
      ) : (
        <figure className="m-0 flex flex-col gap-3">
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className={cn('w-full', compact ? 'h-40' : 'h-60 min-w-[460px]')}
              role="img"
              aria-label={`Biểu đồ tiến bộ 4 kỹ năng qua ${series.points.length} mốc đánh giá`}
            >
              {gridLevels.map((lvl) => {
                const y = yForScore(lvl);
                return (
                  <g key={lvl}>
                    <line
                      x1={padLeft}
                      x2={width - padRight}
                      y1={y}
                      y2={y}
                      stroke="var(--border)"
                      strokeDasharray={lvl === 0 ? undefined : '3 3'}
                      strokeWidth="1"
                    />
                    <text
                      x={padLeft - 6}
                      y={y + 3.5}
                      textAnchor="end"
                      fill="var(--muted-foreground)"
                      fontSize="10"
                    >
                      {lvl}
                    </text>
                  </g>
                );
              })}

              {series.points.map((pt, index) => {
                const x = xForIndex(index, series.points.length);
                return (
                  <text
                    key={`x-${pt.id}`}
                    x={x}
                    y={height - 8}
                    textAnchor="middle"
                    fill="var(--muted-foreground)"
                    fontSize="10"
                  >
                    {shortDateVi(pt.recorded_at)}
                  </text>
                );
              })}

              {ALL_SERIES.filter((key) =>
                compact ? key === 'overall' : visibleSeries.includes(key),
              ).map((key) => {
                const meta = SERIES_META[key];
                const coords = series.points
                  .map((pt, index) => {
                    const val = scoreOf(pt, key);
                    if (val === null) return null;
                    return {
                      id: pt.id,
                      x: xForIndex(index, series.points.length),
                      y: yForScore(val),
                      value: val,
                      label: pt.label,
                    };
                  })
                  .filter((c): c is NonNullable<typeof c> => c !== null);

                if (coords.length === 0) return null;

                const pathData = coords
                  .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
                  .join(' ');

                return (
                  <g key={key}>
                    {coords.length >= 2 && (
                      <path
                        d={pathData}
                        fill="none"
                        stroke={meta.stroke}
                        strokeWidth={key === 'overall' ? 2.5 : 1.8}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity={key === 'overall' ? 1 : 0.85}
                      />
                    )}
                    {coords.map((c) => (
                      <circle
                        key={`${key}-${c.id}`}
                        cx={c.x}
                        cy={c.y}
                        r={key === 'overall' ? 4 : 3}
                        fill="var(--card)"
                        stroke={meta.stroke}
                        strokeWidth="2"
                      >
                        <title>{`${c.label} · ${meta.label}: ${Math.round(c.value)}/100`}</title>
                      </circle>
                    ))}
                  </g>
                );
              })}
            </svg>
          </div>

          {!compact && (
            <ol
              className="m-0 grid list-none gap-2 border-t border-border/70 p-0 pt-3 sm:grid-cols-2 lg:grid-cols-3"
              aria-label="Các mốc ghi nhận theo thời gian"
            >
              {series.points.map((pt) => (
                <li
                  key={pt.id}
                  className="flex flex-col gap-1.5 rounded-xl border border-border/80 bg-muted/20 px-3 py-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <Badge variant="outline">{formatTimelineSourceLabel(pt.source)}</Badge>
                    <span className="text-muted-foreground tabular-nums">
                      {fullDay(pt.recorded_at)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-foreground">{pt.label}</span>
                    {pt.overall_score !== null && (
                      <strong className="shrink-0 font-semibold text-foreground tabular-nums">
                        {Math.round(pt.overall_score)}/100
                        {pt.cefr_level ? ` · ${pt.cefr_level}` : ''}
                      </strong>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
          <figcaption className="sr-only">
            Tiến độ theo thời gian gồm {series.points.length} mốc đánh giá, tổng{' '}
            {series.totalStudyHoursLabel} và {timeline.total_completed_lessons} buổi học đã hoàn
            thành.
          </figcaption>
        </figure>
      )}
    </div>
  );

  if (compact) {
    return (
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">Tiến độ tích lũy toàn khóa</span>
          {series.overallDelta !== null && (
            <Badge variant={series.overallDelta >= 0 ? 'success' : 'secondary'}>
              {series.overallDelta >= 0 ? `+${series.overallDelta}` : series.overallDelta} điểm
            </Badge>
          )}
        </div>
        {chartBody}
      </div>
    );
  }

  return (
    <Card
      aria-label="Tiến bộ tổng hợp theo thời gian"
      className="rounded-3xl border-border/80 bg-card shadow-xs"
    >
      <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Tiến bộ tổng hợp theo thời gian
            </h2>
            <p className="text-xs text-muted-foreground">
              Kết nối đánh giá đầu vào, đánh giá định kỳ của giáo viên, đánh giá chặng PCE và bài
              kiểm tra cùng tổng giờ học tích lũy toàn khóa.
            </p>
          </div>
          {series.overallDelta !== null && (
            <Badge variant={series.overallDelta >= 0 ? 'success' : 'secondary'}>
              {series.overallDelta >= 0 ? `+${series.overallDelta}` : series.overallDelta} điểm tổng
            </Badge>
          )}
        </div>
        {chartBody}
      </CardContent>
    </Card>
  );
}
