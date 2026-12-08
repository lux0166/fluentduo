import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconArrowRight,
  IconArrowUpRight,
  IconBook,
  IconCalendar,
  IconChartBar,
  IconCheck,
  IconChevronRight,
  IconClipboardText,
  IconClock,
  IconHeadphones,
  IconMap2,
  IconMessageChatbot,
  IconMicrophone,
  IconPencil,
  IconRefresh,
  IconTargetArrow,
  IconWallet,
  IconX,
} from '@tabler/icons-react';
import { ApiError, request, useLoad } from './api';
import type { Assignment, Credits, DetailedCredits, Enrollment, Lesson, Output, Plan } from './api';
import { copy } from './copy';
import { dateKey, dayWithWeekday, timeRange } from './dates';
import { skillNames } from './assessment-data';
import {
  computeAssessmentOverallSummaryClient,
  formatDeltaWithUnit,
  formatScoreWithUnit,
  resolveRubricMetadata,
  type ProgressWithRubric,
  type RubricMetadata,
} from './rubric-catalog';
import { assignmentDeadline } from './assignment-state';
import { taskStatus } from './today-tasks';
import type { PceRoadmapResponse } from './pce/pce-data';
import { resolvePceDashboardFallback } from './trial-offer';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { InfoTip } from '@/components/ui/info-tip';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Empty, LoadState, Notice } from './ui';
import {
  LearnerAsidePortal,
  LearnerCoachComposer,
  LearnerCoachThreadFeed,
  LearnerTourTriggerButton,
  useLearnerAside,
  useLearnerCoachChat,
} from './components/shell/learner-fleet-aside';
import { buildContextualPrompts } from './components/shell/learner-coach-engine';
import {
  LearnerDashboardInsightsView,
  LearnerDashboardThroughputView,
} from './learner-dashboard-analytics';
import {
  assignmentProgressPercent,
  buildActivityHeatmapGrid,
  type ActivityHeatmapCell,
  type ActivityHeatmapGrid,
} from './learner-heatmap-utils';
import { StudentDailyPlan } from './student-daily-plan';

type StudySummary = Output<'/api/v1/ai-practice/study-summary'>;

export type RecommendationsResponse = Output<'/api/v1/ai-practice/recommendations'>;

export interface UpcomingLessonsData {
  next?: Lesson | undefined;
  upcomingLessons: readonly Lesson[];
  teacher?: string | undefined;
  teacherNames: ReadonlyMap<string, string>;
}

export interface LearnerTodayData {
  credits: Credits;
  detailedCredits?: DetailedCredits | undefined;
  plan?: Plan | undefined;
  assignments: readonly Assignment[];
  tasks: readonly Assignment[];
  hasAssignments: boolean;
  hasSubmittedAssignments: boolean;
  hasReviewedAssignments: boolean;
}

const SKILL_KEYS = ['listening', 'speaking', 'reading', 'writing'] as const;
const HEATMAP_WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;
const HEATMAP_LEVEL_CLASSES = [
  'bg-[color:var(--learner-heat-0)]',
  'bg-[color:var(--learner-heat-1)]',
  'bg-[color:var(--learner-heat-2)]',
  'bg-[color:var(--learner-heat-3)]',
  'bg-[color:var(--learner-heat-4)]',
] as const;

const SLEEK_TABS_LIST_CLASS =
  'relative -my-1.5 h-auto gap-0.5 rounded-full border-0 bg-transparent p-0 before:pointer-events-none before:absolute before:inset-x-0 before:top-1/2 before:h-8 before:-translate-y-1/2 before:rounded-full before:border before:border-border/70 before:bg-muted/70';

const SLEEK_TAB_TRIGGER_CLASS =
  'group relative z-10 min-h-11 border-0 bg-transparent px-0.5 py-1.5 text-xs font-medium shadow-none sm:text-xs data-[state=active]:border-0 data-[state=active]:bg-transparent data-[state=active]:shadow-none';

const SLEEK_TAB_PILL_CLASS =
  'inline-flex h-7 items-center gap-1 rounded-full px-2.5 transition-colors group-data-[state=active]:bg-card group-data-[state=active]:font-semibold group-data-[state=active]:text-foreground group-data-[state=active]:shadow-xs';

function buildWithEnrollment(path: string, enrollment: Enrollment) {
  return path + '?ho-so=' + encodeURIComponent(enrollment.id);
}

function emptyTasksCopy(data: LearnerTodayData): string {
  if (!data.hasAssignments) return copy.noAssignments;
  if (data.hasSubmittedAssignments) {
    return data.hasReviewedAssignments
      ? 'Bạn đã nộp tất cả bài tập được giao. Một số bài đã có nhận xét; các bài còn lại đang chờ chấm.'
      : 'Bạn đã nộp tất cả bài tập được giao. Các bài nộp đang chờ giáo viên chấm.';
  }
  return 'Bạn đã nộp tất cả bài tập được giao. Xem điểm và nhận xét trong Bài tập.';
}

function assignmentBadgeInfo(assignment: Assignment) {
  const label =
    assignment.submission_state === 'revision_requested'
      ? 'Cần sửa bài'
      : assignment.submission_state === 'revision_expired'
        ? 'Quá hạn sửa'
        : taskStatus(assignment.action_due_at);
  const urgent = assignment.submission_state === 'revision_expired' || label === 'Quá hạn';
  return { label, urgent };
}

function snapBenchmarkScore(scale: RubricMetadata, plan?: Plan): number | null {
  const planScores =
    plan?.items
      .map((item) => item.target_score)
      .filter(
        (score): score is number =>
          typeof score === 'number' &&
          Number.isFinite(score) &&
          score >= scale.scale_min &&
          score <= scale.scale_max,
      ) ?? [];
  if (planScores.length === 0) return null;
  const raw = planScores.reduce((sum, score) => sum + score, 0) / planScores.length;
  const step = scale.step > 0 ? scale.step : 1;
  const snapped = scale.scale_min + Math.round((raw - scale.scale_min) / step) * step;
  const bounded = Math.max(scale.scale_min, Math.min(scale.scale_max, snapped));
  return Math.round(bounded * 100) / 100;
}

function CreditDotStrip({ available, total }: { available: number; total: number }) {
  const ratio = total > 0 ? Math.min(1, Math.max(0, available / total)) : 0;
  const dotCount = 6;
  const filled = available > 0 && total > 0 ? Math.max(1, Math.round(ratio * dotCount)) : 0;
  return (
    <svg viewBox="0 0 84 14" className="h-3.5 w-20 shrink-0 text-primary" aria-hidden="true">
      {Array.from({ length: dotCount }, (_, index) => {
        const isLastActive = filled > 0 && index === filled - 1;
        const active = index < filled;
        return (
          <circle
            key={index}
            cx={7 + index * 14}
            cy={7}
            r={isLastActive ? 5 : 3.2}
            fill={active ? 'currentColor' : 'var(--learner-dot-inactive)'}
          />
        );
      })}
    </svg>
  );
}

function AssignmentStatusBars({
  overdue,
  pending,
  submitted,
  reviewed,
}: {
  overdue: number;
  pending: number;
  submitted: number;
  reviewed: number;
}) {
  const buckets = [overdue, Math.max(0, pending - overdue), submitted, reviewed];
  const maxVal = Math.max(1, ...buckets);
  return (
    <svg
      viewBox="0 0 56 32"
      className="h-8 w-14 shrink-0 text-learner-highlight-accent"
      aria-hidden="true"
    >
      {buckets.map((count, index) => {
        const height = count > 0 ? Math.max(6, Math.round((count / maxVal) * 26)) : 4;
        const emphasized = index <= 1 && count > 0;
        return (
          <rect
            key={index}
            x={index * 13 + 3}
            y={30 - height}
            width={8}
            height={height}
            rx={3}
            fill="currentColor"
            fillOpacity={emphasized ? 0.95 : count > 0 ? 0.52 : 0.2}
          />
        );
      })}
    </svg>
  );
}

function PlanTargetsBar({ plan, scale }: { plan?: Plan | undefined; scale: RubricMetadata }) {
  const items = plan?.items.slice(0, 6) ?? [];
  const span = Math.max(1, scale.scale_max - scale.scale_min);
  const slotCount = 6;
  return (
    <svg viewBox="0 0 72 28" className="h-7 w-18 shrink-0 text-learner-teal" aria-hidden="true">
      {Array.from({ length: slotCount }, (_, index) => {
        const item = items[index];
        const ratio =
          item?.target_score != null
            ? Math.max(0.25, Math.min(1, (item.target_score - scale.scale_min) / span))
            : item
              ? 0.55
              : 0;
        const height = ratio > 0 ? Math.max(6, Math.round(ratio * 22)) : 4;
        return (
          <rect
            key={index}
            x={index * 11 + 4}
            y={26 - height}
            width={6}
            height={height}
            rx={2.5}
            fill={item ? 'currentColor' : 'var(--learner-dot-inactive)'}
          />
        );
      })}
    </svg>
  );
}

function SegmentedMeterGraphic({ ratio }: { ratio: number }) {
  const bars = 12;
  const activeCount = Math.round(Math.max(0, Math.min(1, ratio)) * bars);
  return (
    <svg viewBox="0 0 72 28" className="h-7 w-18 shrink-0 text-learner-coral" aria-hidden="true">
      {Array.from({ length: bars }, (_, index) => (
        <rect
          key={index}
          x={index * 6 + 1}
          y={4}
          width={3.2}
          height={20}
          rx={1.6}
          fill={index < activeCount ? 'currentColor' : 'var(--learner-dot-inactive)'}
        />
      ))}
    </svg>
  );
}

function StudyActivityHeatmap({
  grid,
  selectedDate,
  onSelectDate,
}: {
  grid: ActivityHeatmapGrid;
  selectedDate: string | null;
  onSelectDate: (date: string) => void;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const cellButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const wasScrollableRef = useRef(false);
  const pinnedToEndRef = useRef(true);
  const lastSnappedScrollLeftRef = useRef(0);

  const allCells: ActivityHeatmapCell[] = [];
  for (const week of grid.weeks) {
    for (const day of week.days) {
      allCells.push(day);
    }
  }
  const defaultFocusDate =
    allCells.find((cell) => cell.isToday)?.date ?? allCells[allCells.length - 1]?.date ?? '';
  const [focusedDate, setFocusedDate] = useState<string>(defaultFocusDate);

  const activeFocusDate =
    selectedDate && allCells.some((cell) => cell.date === selectedDate)
      ? selectedDate
      : allCells.some((cell) => cell.date === focusedDate)
        ? focusedDate
        : defaultFocusDate;

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    pinnedToEndRef.current = true;
    const snapToLatest = (force: boolean) => {
      const scrollable = el.scrollWidth > el.clientWidth + 1;
      if (
        !force &&
        scrollable &&
        wasScrollableRef.current &&
        el.scrollLeft < lastSnappedScrollLeftRef.current - 4
      ) {
        pinnedToEndRef.current = false;
      }
      if (scrollable && (force || !wasScrollableRef.current || pinnedToEndRef.current)) {
        el.scrollLeft = el.scrollWidth;
        lastSnappedScrollLeftRef.current = el.scrollLeft;
        pinnedToEndRef.current = true;
      } else if (!scrollable) {
        lastSnappedScrollLeftRef.current = 0;
        pinnedToEndRef.current = true;
      }
      wasScrollableRef.current = scrollable;
    };
    const handleScroll = () => {
      if (el.scrollWidth <= el.clientWidth + 1) {
        pinnedToEndRef.current = true;
        lastSnappedScrollLeftRef.current = 0;
        return;
      }
      const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
      if (atEnd) {
        pinnedToEndRef.current = true;
        lastSnappedScrollLeftRef.current = el.scrollLeft;
      } else if (el.scrollLeft < lastSnappedScrollLeftRef.current - 4) {
        pinnedToEndRef.current = false;
      }
    };
    snapToLatest(true);
    el.addEventListener('scroll', handleScroll, { passive: true });
    if (typeof ResizeObserver === 'undefined') {
      return () => el.removeEventListener('scroll', handleScroll);
    }
    const observer = new ResizeObserver(() => snapToLatest(false));
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', handleScroll);
      observer.disconnect();
    };
  }, [grid.endDate]);

  const moveFocusTo = (weekIndex: number, weekdayIndex: number) => {
    const clampedWeek = Math.max(0, Math.min(grid.weeks.length - 1, weekIndex));
    const clampedDay = Math.max(0, Math.min(6, weekdayIndex));
    const target = grid.weeks[clampedWeek]?.days[clampedDay];
    if (!target) return;
    setFocusedDate(target.date);
    const btn = cellButtonRefs.current.get(target.date);
    if (btn) {
      btn.focus();
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  return (
    <figure className="m-0 flex min-w-0 flex-col gap-1.5" data-testid="learner-activity-heatmap">
      <div className="flex min-w-0 items-start gap-2 lg:gap-1.5 xl:gap-2">
        {/* Weekday labels (T2 - CN) pinned on the left outside horizontal scroll, aligned 1:1 with the 7 cell rows */}
        <div
          className="flex shrink-0 flex-col gap-[3px] pt-5 text-[10px] leading-none font-medium text-muted-foreground select-none"
          aria-hidden="true"
        >
          {HEATMAP_WEEKDAYS.map((dayLabel) => (
            <span key={dayLabel} className="flex h-[12px] items-center lg:h-[10px] xl:h-[14px]">
              {dayLabel}
            </span>
          ))}
        </div>

        {/* Horizontally scrollable 36-week calendar matrix (fits 100% without clipping on lg+ desktops) */}
        <div
          ref={scrollerRef}
          data-testid="learner-activity-heatmap-scroller"
          className="min-w-0 flex-1 overflow-x-auto pb-1.5"
        >
          <div className="flex min-w-[554px] flex-col gap-1 pl-1 pr-2.5 lg:min-w-0 lg:pl-1 lg:pr-3 xl:pl-1 xl:pr-2.5">
            {/* Top date labels (every 3 weeks) */}
            <div
              className="grid h-4 items-end gap-[3px] lg:gap-[2px] xl:gap-[3px]"
              style={{
                gridTemplateColumns: `repeat(${grid.weeks.length}, minmax(0, 1fr))`,
              }}
              aria-hidden="true"
            >
              {grid.weeks.map((week) => (
                <span
                  key={week.startDate}
                  data-heatmap-tick={week.headerLabel ?? undefined}
                  className="overflow-visible text-[10px] leading-none font-medium whitespace-nowrap text-muted-foreground tabular-nums lg:text-[9.5px] xl:text-[10px]"
                >
                  {week.headerLabel ?? ''}
                </span>
              ))}
            </div>

            {/* 7 rows x 36 columns with roving tabIndex (single Tab stop + arrow-key navigation) */}
            <div
              role="group"
              aria-label="Bản đồ nhiệt hoạt động học tập 36 tuần gần nhất"
              className="grid gap-[3px] lg:gap-[2px] xl:gap-[3px]"
              style={{
                gridTemplateColumns: `repeat(${grid.weeks.length}, minmax(0, 1fr))`,
              }}
            >
              {grid.weeks.map((week) => (
                <div key={week.startDate} className="flex flex-col gap-[3px]">
                  {week.days.map((cell) => {
                    const isSelected = selectedDate === cell.date;
                    const isTabbable = cell.date === activeFocusDate;
                    const ariaText = cell.isFuture
                      ? `${cell.labelVi}: Ngày sắp tới`
                      : cell.count > 0
                        ? `${cell.labelVi}: ${cell.count} hoạt động`
                        : `${cell.labelVi}: Chưa có hoạt động`;
                    return (
                      <button
                        key={cell.date}
                        ref={(node) => {
                          if (node) cellButtonRefs.current.set(cell.date, node);
                          else cellButtonRefs.current.delete(cell.date);
                        }}
                        type="button"
                        tabIndex={isTabbable ? 0 : -1}
                        data-heatmap-date={cell.date}
                        data-heatmap-level={cell.level}
                        aria-label={ariaText}
                        aria-pressed={isSelected}
                        title={ariaText}
                        onFocus={() => setFocusedDate(cell.date)}
                        onClick={() => {
                          setFocusedDate(cell.date);
                          onSelectDate(cell.date);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'ArrowRight') {
                            event.preventDefault();
                            moveFocusTo(cell.weekIndex + 1, cell.weekdayIndex);
                          } else if (event.key === 'ArrowLeft') {
                            event.preventDefault();
                            moveFocusTo(cell.weekIndex - 1, cell.weekdayIndex);
                          } else if (event.key === 'ArrowDown') {
                            event.preventDefault();
                            if (cell.weekdayIndex < 6) {
                              moveFocusTo(cell.weekIndex, cell.weekdayIndex + 1);
                            } else if (cell.weekIndex < grid.weeks.length - 1) {
                              moveFocusTo(cell.weekIndex + 1, 0);
                            }
                          } else if (event.key === 'ArrowUp') {
                            event.preventDefault();
                            if (cell.weekdayIndex > 0) {
                              moveFocusTo(cell.weekIndex, cell.weekdayIndex - 1);
                            } else if (cell.weekIndex > 0) {
                              moveFocusTo(cell.weekIndex - 1, 6);
                            }
                          } else if (event.key === 'Home') {
                            event.preventDefault();
                            moveFocusTo(0, cell.weekdayIndex);
                          } else if (event.key === 'End') {
                            event.preventDefault();
                            moveFocusTo(grid.weeks.length - 1, cell.weekdayIndex);
                          }
                        }}
                        className={cn(
                          'mx-auto size-[12px] max-w-full cursor-pointer rounded-[3px] border-0 p-0 transition-transform focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1 lg:h-[10px] lg:w-full lg:max-w-[10px] lg:rounded-[2px] xl:size-[14px] xl:max-w-[14px] xl:rounded-[3px]',
                          HEATMAP_LEVEL_CLASSES[cell.level],
                          cell.isFuture && 'opacity-45',
                          isSelected
                            ? 'scale-110 ring-2 ring-foreground ring-offset-1 ring-offset-card'
                            : cell.isToday
                              ? 'ring-1 ring-primary/80 ring-offset-1 ring-offset-card'
                              : 'hover:scale-110',
                        )}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <figcaption className="sr-only">
        Bản đồ hoạt động học tập {grid.weeks.length} tuần gần nhất: {grid.activeDays} ngày có hoạt
        động với tổng {grid.totalActivities} lượt học.
      </figcaption>
    </figure>
  );
}

function ThresholdSparkChart({
  values,
  targetRatio,
  targetLabel,
  summaryText,
  emptyText,
}: {
  values: readonly { label: string; ratio: number; formatted: string }[];
  targetRatio: number | null;
  targetLabel?: string | undefined;
  summaryText: string;
  emptyText?: string | undefined;
}) {
  if (values.length < 2) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
        {emptyText ?? `Chưa đủ điểm để vẽ xu hướng${targetLabel ? ` (${targetLabel})` : ''}.`}
      </div>
    );
  }

  const width = 280;
  const height = 96;
  const padX = 12;
  const padTop = 14;
  const padBottom = 14;
  const plotHeight = height - padTop - padBottom;
  const clamp = (value: number) => Math.max(0.04, Math.min(0.98, value));
  const yFor = (ratio: number) => padTop + (1 - clamp(ratio)) * plotHeight;
  const targetY = targetRatio !== null ? yFor(targetRatio) : null;

  const stepX = (width - padX * 2) / Math.max(1, values.length - 1);
  const points = values.map((item, index) => ({
    x: padX + index * stepX,
    y: yFor(item.ratio),
  }));
  const linePath = points
    .map((pt, index) => `${index === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const lastPoint = points[points.length - 1];

  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-16 w-full" aria-hidden="true">
        {targetY !== null && targetLabel && (
          <>
            <rect
              x={0}
              y={targetY}
              width={width}
              height={Math.max(8, height - targetY)}
              rx={6}
              fill="var(--learner-coral-soft)"
            />
            <line
              x1={0}
              x2={width}
              y1={targetY}
              y2={targetY}
              stroke="var(--learner-dot-coral)"
              strokeWidth="1.2"
              strokeDasharray="4 4"
            />
            <text
              x={padX}
              y={Math.max(11, targetY - 5)}
              fill="var(--learner-coral)"
              fontSize="10"
              fontWeight="600"
            >
              {targetLabel}
            </text>
          </>
        )}
        <path
          d={linePath}
          fill="none"
          stroke="var(--primary)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {lastPoint && (
          <>
            <circle
              cx={lastPoint.x}
              cy={lastPoint.y}
              r="5.5"
              fill="var(--card)"
              stroke="var(--learner-dot-coral)"
              strokeWidth="2"
            />
            <circle cx={lastPoint.x} cy={lastPoint.y} r="2.6" fill="var(--learner-dot-coral)" />
          </>
        )}
      </svg>
      <figcaption className="sr-only">{summaryText}</figcaption>
    </figure>
  );
}

function SkillIconTile({
  skill,
  kind = 'assignment',
}: {
  skill?: string | null | undefined;
  kind?: 'assignment' | 'lesson';
}) {
  if (kind === 'lesson') {
    return (
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[6px] bg-learner-skill-speaking-bg text-learner-skill-speaking-fg">
        <IconCalendar size={17} stroke={1.85} aria-hidden="true" />
      </span>
    );
  }
  if (skill === 'speaking') {
    return (
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[6px] bg-learner-skill-speaking-bg text-learner-skill-speaking-fg">
        <IconMicrophone size={17} stroke={1.85} aria-hidden="true" />
      </span>
    );
  }
  if (skill === 'reading' || skill === 'vocabulary') {
    return (
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[6px] bg-learner-skill-reading-bg text-learner-skill-reading-fg">
        <IconBook size={17} stroke={1.85} aria-hidden="true" />
      </span>
    );
  }
  if (skill === 'writing') {
    return (
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[6px] bg-learner-skill-writing-bg text-learner-skill-writing-fg">
        <IconPencil size={17} stroke={1.85} aria-hidden="true" />
      </span>
    );
  }
  if (skill === 'listening') {
    return (
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[6px] bg-learner-skill-listening-bg text-learner-skill-listening-fg">
        <IconHeadphones size={17} stroke={1.85} aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-[6px] bg-muted text-foreground">
      <IconClipboardText size={17} stroke={1.85} aria-hidden="true" />
    </span>
  );
}

function TrackerAssignmentList({
  assignments,
  enrollment,
  linkKind,
  showSkill = true,
}: {
  assignments: readonly Assignment[];
  enrollment: Enrollment;
  linkKind: 'pending' | 'history';
  showSkill?: boolean;
}) {
  return (
    <div className="@container flex flex-col gap-1.5">
      {assignments.map((assignment) => {
        const detailHref = buildWithEnrollment('/student/bai-tap/' + assignment.id, enrollment);
        const isReviewed = assignment.submission_state === 'reviewed';
        const isSubmitted = assignment.submission_state === 'submitted';
        const progressPct = assignmentProgressPercent(assignment.submission_state);
        const skillLabel = assignment.focus_skill ? skillNames[assignment.focus_skill] : null;
        const deadlineText = assignmentDeadline(assignment);
        const subtitle = isReviewed
          ? skillLabel
            ? `Kỹ năng: ${skillLabel} · Xem điểm và nhận xét`
            : 'Xem điểm và nhận xét chi tiết'
          : showSkill && skillLabel
            ? `Kỹ năng: ${skillLabel} · ${deadlineText}`
            : deadlineText;

        const pendingMeta = assignmentBadgeInfo(assignment);
        const badgeElement = isReviewed ? (
          <Badge
            variant="success"
            className="min-w-[4.75rem] justify-center px-2.5 py-0.5 text-[0.6875rem]"
            icon={<IconCheck size={12} stroke={2.2} aria-hidden="true" />}
          >
            Đã xong
          </Badge>
        ) : isSubmitted ? (
          <Badge
            variant="warning"
            className="min-w-[4.75rem] justify-center px-2.5 py-0.5 text-[0.6875rem]"
          >
            Chờ chấm
          </Badge>
        ) : (
          <Badge
            variant={pendingMeta.urgent ? 'destructive' : 'warning'}
            className={cn(
              'pill min-w-[4.75rem] justify-center px-2.5 py-0.5 text-[0.6875rem]',
              pendingMeta.urgent ? 'danger' : 'pending',
            )}
            icon={
              pendingMeta.urgent ? (
                <IconAlertCircle size={12} stroke={2} aria-hidden="true" />
              ) : (
                <IconAlertTriangle size={12} stroke={2} aria-hidden="true" />
              )
            }
          >
            {pendingMeta.label}
          </Badge>
        );

        return (
          <div
            key={assignment.id}
            className="fleet-row-wrap rounded-[10px] border border-border bg-card px-2.5 py-1.5 transition-colors hover:bg-muted/45 @[34rem]:px-3"
          >
            <Link
              to={detailHref}
              className={cn(
                linkKind === 'pending' ? 'task-link' : 'assignment-history-link',
                'group flex min-h-11 min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 rounded-[6px] focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring @[20rem]:flex-nowrap @[34rem]:gap-x-3',
              )}
            >
              <div className="flex min-w-[min(100%,11rem)] flex-1 items-center gap-2.5 @[20rem]:min-w-0 @[34rem]:gap-3">
                <SkillIconTile skill={assignment.focus_skill} />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="truncate text-[14px] leading-[16px] font-medium text-foreground group-hover:underline">
                    {assignment.title}
                  </span>
                  <span className="truncate text-[13px] leading-[16px] font-medium text-muted-foreground">
                    {subtitle}
                  </span>
                </div>
              </div>

              <div className="ml-auto flex shrink-0 items-center gap-2 @[20rem]:ml-0 @[34rem]:gap-3">
                <div className="hidden w-[4.75rem] items-center gap-1.5 @[28rem]:flex @[34rem]:w-32 @[34rem]:gap-2">
                  <Progress
                    value={progressPct}
                    className="h-1.5 flex-1 bg-muted"
                    aria-label={`Tiến độ ${progressPct}%`}
                  />
                  <span className="w-9 shrink-0 text-right text-xs font-medium whitespace-nowrap text-muted-foreground tabular-nums">
                    {progressPct}%
                  </span>
                </div>
                <div className="flex shrink-0 items-center justify-end @[28rem]:min-w-[6.875rem] @[34rem]:min-w-[7rem]">
                  {badgeElement}
                </div>
                <IconChevronRight
                  size={16}
                  stroke={1.75}
                  className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                  aria-hidden="true"
                />
              </div>
            </Link>
          </div>
        );
      })}
    </div>
  );
}

function UpcomingLessonList({
  lessons,
  teacherNames,
  enrollment,
  showBadge = false,
}: {
  lessons: readonly Lesson[];
  teacherNames?: ReadonlyMap<string, string> | undefined;
  enrollment: Enrollment;
  showBadge?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      {lessons.map((lesson) => {
        const lessonTeacher = teacherNames?.get(lesson.teacher_id);
        const lessonTitle = `Tiếng Anh 1–1${lessonTeacher ? ` với ${lessonTeacher}` : ''}`;
        const detailHref = buildWithEnrollment('/student/lich-hoc/' + lesson.id, enrollment);
        return (
          <div
            key={lesson.id}
            className="fleet-row-wrap rounded-[10px] border border-border bg-card px-3 py-1.5 transition-colors hover:bg-muted/45"
          >
            <Link
              to={detailHref}
              className="lesson-tracker-link group flex min-h-11 min-w-0 items-center justify-between gap-3 rounded-[6px] focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <SkillIconTile kind="lesson" />
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <span className="truncate text-[14px] leading-[16px] font-medium text-foreground group-hover:underline">
                    {lessonTitle}
                  </span>
                  <span className="truncate text-[13px] leading-[16px] font-medium text-muted-foreground tabular-nums">
                    {dayWithWeekday(lesson.starts_at)} ·{' '}
                    {timeRange(lesson.starts_at, lesson.ends_at)}
                  </span>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2.5">
                <Badge
                  variant={showBadge ? 'success' : 'info'}
                  className="min-w-[76px] justify-center px-2.5 py-0.5 text-[11px]"
                >
                  {showBadge ? 'Đã đặt' : 'Đã giữ chỗ'}
                </Badge>
                <IconChevronRight
                  size={16}
                  stroke={1.75}
                  className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                  aria-hidden="true"
                />
              </div>
            </Link>
          </div>
        );
      })}
    </div>
  );
}

export function LearnerDashboard({
  enrollment,
  upcoming,
  todayData,
  progressLoad,
  recsLoad,
  onboardingGate,
  noCredits,
  bookingLabel,
  scheduleHref,
  billingHref,
  dashboardView: controlledDashboardView,
  pceRoadmap,
}: {
  enrollment: Enrollment;
  upcoming: ReturnType<typeof useLoad<UpcomingLessonsData>>;
  todayData: LearnerTodayData;
  progressLoad: ReturnType<typeof useLoad<ProgressWithRubric>>;
  recsLoad: ReturnType<typeof useLoad<RecommendationsResponse>>;
  onboardingGate: boolean;
  noCredits: boolean;
  bookingLabel?: string | undefined;
  scheduleHref: string;
  billingHref: string;
  dashboardView?: 'overview' | 'throughput' | 'insights' | undefined;
  pceRoadmap?: PceRoadmapResponse | null | undefined;
}) {
  const asideCtx = useLearnerAside();
  const [perfTab, setPerfTab] = useState<'skills' | 'schedule'>('skills');
  const [internalDashboardView, setInternalDashboardView] = useState<
    'overview' | 'throughput' | 'insights'
  >('overview');
  const dashboardView = controlledDashboardView ?? internalDashboardView;
  const [trackerTab, setTrackerTab] = useState<
    'all' | 'pending' | 'lessons' | 'submitted' | 'reviewed'
  >('all');
  const [trackerMode, setTrackerMode] = useState<'list' | 'agenda'>('list');
  const [trackerExpanded, setTrackerExpanded] = useState(false);
  const [coachTab, setCoachTab] = useState<'coach' | 'goals'>('coach');
  const [selectedHeatmapDate, setSelectedHeatmapDate] = useState<string | null>(null);
  const [coachDraft, setCoachDraft] = useState('');

  useEffect(() => {
    setSelectedHeatmapDate(null);
  }, [enrollment.id]);
  const studySummaryLoad = useLoad<StudySummary | null>(
    `daily-plan:${enrollment.id}:${enrollment.status}:${enrollment.onboarding_status}`,
    async (signal) => {
      try {
        return await request<StudySummary>(
          `/ai-practice/study-summary?enrollment_id=${encodeURIComponent(enrollment.id)}`,
          { signal },
        );
      } catch (error) {
        if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
          return null;
        }
        throw error;
      }
    },
  );
  const studySummary =
    studySummaryLoad.result.state === 'ready' ? studySummaryLoad.result.data : null;
  const coachChat = useLearnerCoachChat(enrollment.id, '/student');

  const convoBaseHref = buildWithEnrollment('/student/tu-luyen', enrollment) + '&che-do=tro-chuyen';

  const progress = progressLoad.result.state === 'ready' ? progressLoad.result.data : null;
  const recs = recsLoad.result.state === 'ready' ? recsLoad.result.data : null;

  const availableCredits = todayData.detailedCredits
    ? todayData.detailedCredits.available
    : todayData.credits.available;
  const reservedCredits = todayData.detailedCredits
    ? todayData.detailedCredits.lesson_reserved
    : todayData.credits.reserved;
  const consumedCredits = todayData.detailedCredits
    ? todayData.detailedCredits.consumed
    : todayData.credits.consumed;
  const totalPackageCredits = availableCredits + reservedCredits + consumedCredits;

  const hasRealSkillScores =
    Boolean(progress?.baseline) && Boolean(progress?.skills?.some((row) => row.latest !== null));

  const resolvedScaleVersion = hasRealSkillScores
    ? (progress?.rubric_version ?? 'internal-v1')
    : (recs?.resolved_rubric?.version ?? progress?.rubric_version ?? 'internal-v1');
  const scale: RubricMetadata = resolveRubricMetadata(
    resolvedScaleVersion,
    undefined,
    hasRealSkillScores ? progress?.rubric : undefined,
  );
  const scaleSpan = Math.max(1, scale.scale_max - scale.scale_min);

  const overdueTaskCount = todayData.tasks.filter(
    (item) => assignmentBadgeInfo(item).urgent,
  ).length;
  const submittedAssignments = todayData.assignments.filter(
    (item) => item.submission_state === 'submitted',
  );
  const reviewedAssignments = todayData.assignments.filter(
    (item) => item.submission_state === 'reviewed',
  );

  const upcomingData = upcoming.result.state === 'ready' ? upcoming.result.data : undefined;
  const nextLesson = upcomingData?.next;
  const nextTeacher = upcomingData?.teacher;
  const upcomingLessons = upcomingData?.upcomingLessons ?? [];
  const teacherNames = upcomingData?.teacherNames;

  // Competency average KPI (KPI 4): subtract scale.scale_min properly
  const latestSkillScores =
    progress?.skills
      ?.map((item) => item.latest)
      .filter((score): score is number => typeof score === 'number') ?? [];
  const avgLatestRatio =
    latestSkillScores.length > 0
      ? latestSkillScores.reduce((sum, score) => sum + (score - scale.scale_min) / scaleSpan, 0) /
        latestSkillScores.length
      : totalPackageCredits > 0
        ? consumedCredits / totalPackageCredits
        : 0;
  const avgPercentDisplay = Math.round(Math.max(0, Math.min(1, avgLatestRatio)) * 100);
  const dueReviewCount = recs?.due_review_count ?? 0;

  // Overall assessment summary using official rubric aggregation rules
  const latestAssessmentScores = progress?.latest?.scores?.length
    ? progress.latest.scores
    : progress?.baseline?.scores?.length
      ? progress.baseline.scores
      : (progress?.skills
          ?.filter((row): row is typeof row & { latest: number } => typeof row.latest === 'number')
          .map((row) => ({ skill: row.skill, score: row.latest })) ?? []);
  const overallSummary =
    hasRealSkillScores && latestAssessmentScores.length > 0
      ? computeAssessmentOverallSummaryClient(scale, latestAssessmentScores)
      : null;

  // Activity Heatmap (36 weeks = 12 evenly spaced date ticks) from real API activity data
  const weakestSkillCode = recs?.weakest_skills?.[0]?.skill;
  const creditsReadout =
    totalPackageCredits > 0
      ? `Đã học ${consumedCredits}/${totalPackageCredits} buổi`
      : 'Chưa có gói buổi học';

  const fallbackActivityDates: Array<string | null | undefined> = [];
  if (studySummary?.skill_progress) {
    for (const item of studySummary.skill_progress) {
      for (const pt of item.points) {
        fallbackActivityDates.push(pt.date);
      }
    }
  }
  if (progress?.baseline?.assessed_at) fallbackActivityDates.push(progress.baseline.assessed_at);
  if (progress?.latest?.assessed_at) fallbackActivityDates.push(progress.latest.assessed_at);
  for (const row of todayData.assignments) {
    if (row.submission_state === 'submitted' || row.submission_state === 'reviewed') {
      fallbackActivityDates.push(row.created_at);
    }
  }

  const heatmapGrid = buildActivityHeatmapGrid({
    todayKey: studySummary?.as_of_date ?? dateKey(),
    weeks: 36,
    labelEveryWeeks: 3,
    apiHeatmap: studySummary?.activity_heatmap,
    weeklyDays: studySummary?.weekly_goal?.days,
    extraDates: fallbackActivityDates,
  });

  let selectedHeatmapCell: ActivityHeatmapCell | null = null;
  if (selectedHeatmapDate) {
    for (const week of heatmapGrid.weeks) {
      const hit = week.days.find((day) => day.date === selectedHeatmapDate);
      if (hit) {
        selectedHeatmapCell = hit;
        break;
      }
    }
  }

  const prioritySkillKey =
    weakestSkillCode ??
    (hasRealSkillScores
      ? [...SKILL_KEYS].sort((a, b) => {
          const sa = progress?.skills?.find((row) => row.skill === a)?.latest ?? Infinity;
          const sb = progress?.skills?.find((row) => row.skill === b)?.latest ?? Infinity;
          return sa - sb;
        })[0]
      : undefined);
  const prioritySkillEntry = prioritySkillKey
    ? progress?.skills?.find((row) => row.skill === prioritySkillKey)
    : undefined;
  const priorityReadout =
    hasRealSkillScores && prioritySkillKey && prioritySkillEntry?.latest != null
      ? {
          headline: `${skillNames[prioritySkillKey]}: ${formatScoreWithUnit(prioritySkillEntry.latest, scale)}${
            prioritySkillEntry.delta != null && prioritySkillEntry.delta !== 0
              ? ` · ${formatDeltaWithUnit(prioritySkillEntry.delta, scale)}`
              : ''
          }`,
          detail: 'Ưu tiên cải thiện',
        }
      : {
          headline: creditsReadout,
          detail:
            heatmapGrid.activeDays > 0
              ? `${heatmapGrid.activeDays} ngày hoạt động`
              : totalPackageCredits > 0
                ? `${reservedCredits} giữ chỗ · ${availableCredits} còn lại`
                : '',
        };

  // Right-panel AI insight & chart data (real data only)
  const topRec = recs?.recommendations?.[0];
  const weakestEntry = recs?.weakest_skills?.[0];
  const dailyUsedCount = recs?.daily_used ?? 0;
  const dailyLimitValue =
    typeof recs?.daily_limit === 'number' && recs.daily_limit > 0 ? recs.daily_limit : null;
  const completedStagesCount = studySummary?.roadmap?.completed_goals ?? 0;
  const totalStagesCount = studySummary?.roadmap?.total_goals ?? todayData.plan?.items.length ?? 0;
  const targetBenchmarkScore = snapBenchmarkScore(scale, todayData.plan);
  const targetRatio =
    targetBenchmarkScore !== null ? (targetBenchmarkScore - scale.scale_min) / scaleSpan : null;
  const targetLabel =
    targetBenchmarkScore !== null
      ? `Mốc ${formatScoreWithUnit(targetBenchmarkScore, scale)}`
      : undefined;

  const thresholdPoints = hasRealSkillScores
    ? SKILL_KEYS.flatMap((skill) => {
        const score = progress?.skills?.find((item) => item.skill === skill)?.latest;
        if (score == null) return [];
        return [
          {
            label: skillNames[skill],
            ratio: (score - scale.scale_min) / scaleSpan,
            formatted: formatScoreWithUnit(score, scale),
          },
        ];
      })
    : [];

  const pceFallback = resolvePceDashboardFallback(pceRoadmap);

  const thresholdSummary =
    thresholdPoints.length >= 2
      ? `Biểu đồ điểm các kỹ năng${targetLabel ? ` so với ${targetLabel}` : ''}: ${thresholdPoints
          .map((pt) => `${pt.label} ${pt.formatted}`)
          .join(', ')}.`
      : targetLabel
        ? `Chưa có đủ điểm đánh giá để so sánh với ${targetLabel}.`
        : pceFallback
          ? pceFallback.coachSummary
          : 'Chưa có đủ điểm đánh giá hoặc mốc điểm mục tiêu trên lộ trình.';

  const bestSkill = hasRealSkillScores
    ? [...SKILL_KEYS].sort((a, b) => {
        const sa = progress?.skills?.find((item) => item.skill === a)?.latest ?? -Infinity;
        const sb = progress?.skills?.find((item) => item.skill === b)?.latest ?? -Infinity;
        return sb - sa;
      })[0]
    : undefined;
  const bestScore = bestSkill
    ? progress?.skills?.find((item) => item.skill === bestSkill)?.latest
    : undefined;

  const scheduleActionHref = nextLesson
    ? buildWithEnrollment('/student/lich-hoc/' + nextLesson.id, enrollment)
    : noCredits
      ? billingHref
      : scheduleHref;
  const scheduleActionText = nextLesson
    ? 'Xem buổi học'
    : noCredits
      ? 'Xem học phí'
      : (bookingLabel ?? 'Xem lịch học');
  // Avoid duplicating the onboarding diagnostic CTA already rendered in the Onboarding Gate card.
  const showBottomPrimaryAction =
    Boolean(nextLesson) ||
    (!onboardingGate && (Boolean(bookingLabel) || (noCredits && enrollment.status === 'active')));

  const nonPendingAssignments = [...submittedAssignments, ...reviewedAssignments];
  const allTabExtraHistory = trackerExpanded
    ? nonPendingAssignments
    : nonPendingAssignments.slice(
        0,
        todayData.tasks.length === 0 ? 3 : Math.max(0, 4 - todayData.tasks.length),
      );

  const upcomingStripItems: Array<{
    key: string;
    kind: 'lesson' | 'deadline';
    headline: string;
    detail: string;
    to: string;
  }> = [
    ...upcomingLessons.slice(0, 2).map((lesson) => {
      const teacherName = teacherNames?.get(lesson.teacher_id);
      return {
        key: `strip-lesson-${lesson.id}`,
        kind: 'lesson' as const,
        headline: `${dayWithWeekday(lesson.starts_at)}, ${timeRange(lesson.starts_at, lesson.ends_at)}`,
        detail: `Lớp 1–1${teacherName ? ` · ${teacherName}` : ''}`,
        to: buildWithEnrollment('/student/lich-hoc/' + lesson.id, enrollment),
      };
    }),
    ...todayData.tasks.slice(0, upcomingLessons.length >= 2 ? 1 : 2).map((task) => ({
      key: `strip-task-${task.id}`,
      kind: 'deadline' as const,
      headline: assignmentDeadline(task),
      detail: `Nộp bài: ${task.title}`,
      to: buildWithEnrollment('/student/bai-tap/' + task.id, enrollment),
    })),
  ].slice(0, 3);

  const dailyTipText = topRec
    ? topRec.rationale
    : todayData.tasks[0] && nextLesson
      ? `Bạn có thể hoàn thành bài "${todayData.tasks[0].title}" trước buổi học ${dayWithWeekday(nextLesson.starts_at)} để nhận góp ý chi tiết từ giáo viên.`
      : dueReviewCount > 0
        ? `Bạn có ${dueReviewCount} thẻ từ đến hạn ôn tập FSRS — dành vài phút ôn lại để giữ nhịp học.`
        : weakestEntry
          ? `Kỹ năng ${skillNames[weakestEntry.skill]} đang là trọng tâm ưu tiên — bạn có thể luyện nhanh 1 bài Tự luyện AI hôm nay.`
          : null;

  const scheduleListHref = buildWithEnrollment('/student/lich-hoc', enrollment);
  const completedAssignmentsCount = submittedAssignments.length + reviewedAssignments.length;

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {/* Left Bento Workspace Surface */}
      <div className="flex min-w-0 flex-col gap-2.5">
        {controlledDashboardView === undefined && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Góc nhìn tổng quan học tập"
              className="inline-flex flex-wrap items-center gap-1 rounded-full border border-border bg-card p-1"
            >
              {(
                [
                  ['overview', 'Tổng quan'],
                  ['throughput', 'Nhịp độ'],
                  ['insights', 'Phân tích'],
                ] as const
              ).map(([viewKey, viewLabel]) => {
                const active = dashboardView === viewKey;
                return (
                  <button
                    key={viewKey}
                    type="button"
                    aria-pressed={active}
                    data-testid={`dashboard-view-${viewKey}`}
                    onClick={() => setInternalDashboardView(viewKey)}
                    className={cn(
                      'min-h-11 cursor-pointer rounded-full px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                      active
                        ? 'bg-learner-accent-soft text-[color:var(--learner-accent-ink)]'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    {viewLabel}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {dashboardView === 'throughput' ? (
          <LearnerDashboardThroughputView
            enrollment={enrollment}
            assignments={todayData.assignments}
            upcomingLessons={upcomingLessons}
            dailyUsed={dailyUsedCount}
            dailyLimit={dailyLimitValue}
            dueReviewCount={dueReviewCount}
            consumedCredits={consumedCredits}
            totalCredits={totalPackageCredits}
          />
        ) : dashboardView === 'insights' ? (
          <LearnerDashboardInsightsView
            enrollmentId={enrollment.id}
            overdueTasks={overdueTaskCount}
            dueReviewCount={dueReviewCount}
            skills={SKILL_KEYS.map((skill) => {
              const entry = progress?.skills?.find((s) => s.skill === skill);
              const skillTargets =
                todayData.plan?.items
                  .filter(
                    (it) =>
                      it.skill === skill &&
                      typeof it.target_score === 'number' &&
                      Number.isFinite(it.target_score),
                  )
                  .map((it) => it.target_score as number) ?? [];
              const avgSkillTarget =
                skillTargets.length > 0
                  ? skillTargets.reduce((sum, score) => sum + score, 0) / skillTargets.length
                  : null;
              const gap =
                entry?.latest != null && avgSkillTarget !== null
                  ? Math.max(0, Number((avgSkillTarget - entry.latest).toFixed(1)))
                  : 0;
              const taskCount = todayData.tasks.filter((t) => t.focus_skill === skill).length;
              return { skill, gap, taskCount };
            })}
          />
        ) : (
          <>
            {/* Top Row: 2x2 KPI Grid + Activity Heatmap Card */}
            <div className="grid grid-cols-1 items-stretch gap-3 lg:grid-cols-[minmax(0,348px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,372px)_minmax(0,1fr)]">
              {/* 2x2 KPI Bento Cards */}
              <div className="grid grid-cols-1 items-stretch gap-2.5 min-[480px]:grid-cols-2">
                {/* KPI 1: Số buổi học (preserves role="region" + .balance-main dd selector + unique link "Học phí & hoàn buổi") */}
                <Card
                  aria-label="Số buổi học"
                  className="balance h-full justify-between gap-1 rounded-2xl bg-[color:var(--learner-surface-card)] px-3.5 py-2 shadow-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-learner-teal-soft text-primary">
                      <IconWallet size={16} stroke={1.75} aria-hidden="true" />
                    </span>
                    <Button variant="outline" size="icon-sm" className="rounded-full" asChild>
                      <Link
                        to={billingHref}
                        aria-label="Học phí & hoàn buổi"
                        title="Học phí & hoàn buổi"
                      >
                        <IconArrowUpRight stroke={1.75} aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-muted-foreground">Số buổi học</span>
                    <div className="flex items-end justify-between gap-2">
                      <dl className="m-0">
                        <div className="balance-main flex flex-col-reverse gap-0.5">
                          <dt className="text-[0.6875rem] whitespace-nowrap text-muted-foreground">
                            Buổi còn lại
                          </dt>
                          <dd className="text-2xl font-bold leading-none tracking-tight text-foreground tabular-nums sm:text-[1.75rem]">
                            {availableCredits}
                          </dd>
                        </div>
                      </dl>
                      <CreditDotStrip available={availableCredits} total={totalPackageCredits} />
                    </div>
                    <dl className="balance-pair m-0 flex flex-wrap items-center gap-x-2 border-t-0 pt-0 text-[0.6875rem] text-muted-foreground tabular-nums">
                      <div className="inline-flex flex-row items-baseline gap-1 border-l-0 pl-0">
                        <dd className="m-0 text-[0.6875rem] font-medium text-foreground">
                          {reservedCredits}
                        </dd>
                        <dt>giữ chỗ</dt>
                      </div>
                      <div className="inline-flex flex-row items-baseline gap-1 border-l-0 pl-0 before:mr-1 before:text-muted-foreground before:content-['·']">
                        <dd className="m-0 text-[0.6875rem] font-medium text-foreground">
                          {consumedCredits}
                        </dd>
                        <dt>đã học</dt>
                      </div>
                    </dl>
                  </div>
                </Card>

                {/* KPI 2: Warm Gold Signature Highlight Card */}
                <Card
                  aria-label="Bài tập cần làm"
                  className="h-full justify-between gap-1 rounded-2xl border-learner-highlight-border bg-learner-highlight px-3.5 py-2 text-learner-highlight-foreground shadow-[0_6px_16px_-4px_rgb(180_83_9_/_0.18),0_2px_4px_-1px_rgb(28_25_23_/_0.05)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[color:var(--brand-paper)] text-learner-highlight-accent shadow-xs">
                      <IconClipboardText size={16} stroke={1.75} aria-hidden="true" />
                    </span>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      className="rounded-full border-transparent bg-[color:var(--brand-paper)] text-learner-highlight-foreground shadow-xs hover:bg-[color:var(--brand-paper)]/90 focus-visible:ring-offset-learner-highlight"
                      asChild
                    >
                      <Link
                        to={buildWithEnrollment('/student/bai-tap', enrollment)}
                        aria-label="Xem bài tập"
                        title="Xem bài tập"
                      >
                        <IconArrowUpRight stroke={1.75} aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-learner-highlight-muted">
                      Bài tập cần làm
                    </span>
                    <div className="flex items-end justify-between gap-2">
                      <div className="flex items-baseline gap-1">
                        <span className="text-2xl font-bold leading-none tracking-tight tabular-nums sm:text-[1.75rem]">
                          {todayData.tasks.length}
                        </span>
                        <span className="text-xs font-semibold text-learner-highlight-muted">
                          bài
                        </span>
                      </div>
                      {todayData.tasks.length === 0 && todayData.assignments.length > 0 ? (
                        <span
                          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-learner-highlight-foreground/10 text-learner-highlight-foreground"
                          aria-hidden="true"
                        >
                          <IconCheck size={16} stroke={2.4} />
                        </span>
                      ) : (
                        <AssignmentStatusBars
                          overdue={overdueTaskCount}
                          pending={todayData.tasks.length}
                          submitted={submittedAssignments.length}
                          reviewed={reviewedAssignments.length}
                        />
                      )}
                    </div>
                    <p className="truncate text-[0.6875rem] font-medium text-learner-highlight-muted tabular-nums">
                      {overdueTaskCount > 0
                        ? `${overdueTaskCount} quá hạn`
                        : todayData.tasks.length > 0
                          ? 'Sắp tới hạn'
                          : todayData.assignments.length > 0
                            ? `Đã xong ${completedAssignmentsCount}/${todayData.assignments.length}`
                            : 'Đã xong'}
                    </p>
                  </div>
                </Card>

                {/* KPI 3: Lộ trình học */}
                <Card
                  aria-label="Lộ trình học"
                  className="h-full justify-between gap-1 rounded-2xl bg-[color:var(--learner-surface-card)] px-3.5 py-2 shadow-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-learner-teal-soft text-learner-teal">
                      <IconMap2 size={16} stroke={1.75} aria-hidden="true" />
                    </span>
                    <Button variant="outline" size="icon-sm" className="rounded-full" asChild>
                      <Link
                        to={buildWithEnrollment('/student/lo-trinh', enrollment)}
                        aria-label="Mở lộ trình học"
                        title="Mở lộ trình học"
                      >
                        <IconArrowUpRight stroke={1.75} aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-muted-foreground">Lộ trình học</span>
                    <div className="flex items-end justify-between gap-2">
                      <div className="flex items-baseline gap-1">
                        <span className="text-2xl font-bold leading-none tracking-tight text-foreground tabular-nums sm:text-[1.75rem]">
                          {todayData.plan
                            ? todayData.plan.items.length
                            : (pceFallback?.outlineCount ?? 0)}
                        </span>
                        <span className="text-xs font-medium whitespace-nowrap text-muted-foreground">
                          {todayData.plan || !pceFallback ? 'mục tiêu' : 'chặng'}
                        </span>
                      </div>
                      <PlanTargetsBar plan={todayData.plan} scale={scale} />
                    </div>
                    <p className="truncate text-[0.6875rem] text-muted-foreground">
                      {todayData.plan
                        ? todayData.plan.goal
                        : (pceFallback?.kpiSubtitle ?? 'Chưa có lộ trình')}
                    </p>
                  </div>
                </Card>

                {/* KPI 4: Năng lực & Tiến độ */}
                <Card
                  aria-label="Tổng quan năng lực"
                  className="h-full justify-between gap-1 rounded-2xl bg-[color:var(--learner-surface-card)] px-3.5 py-2 shadow-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-learner-coral-soft text-learner-coral">
                      <IconChartBar size={16} stroke={1.75} aria-hidden="true" />
                    </span>
                    <Button variant="outline" size="icon-sm" className="rounded-full" asChild>
                      <Link
                        to={buildWithEnrollment('/student/nang-luc', enrollment)}
                        aria-label="Hồ sơ năng lực"
                        title="Hồ sơ năng lực"
                      >
                        <IconArrowUpRight stroke={1.75} aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-muted-foreground">
                      {hasRealSkillScores ? 'Chỉ số năng lực' : 'Tiến độ gói học'}
                    </span>
                    <div className="flex items-end justify-between gap-2">
                      <div className="flex items-baseline gap-0.5">
                        <span className="text-2xl font-bold leading-none tracking-tight text-foreground tabular-nums sm:text-[1.75rem]">
                          {avgPercentDisplay}
                        </span>
                        <span className="text-xs font-medium text-muted-foreground">%</span>
                      </div>
                      <SegmentedMeterGraphic ratio={avgLatestRatio} />
                    </div>
                    <p className="truncate text-[0.6875rem] text-muted-foreground tabular-nums">
                      {dueReviewCount > 0
                        ? `${dueReviewCount} thẻ đến hạn`
                        : `${progress?.lessons?.completed ?? consumedCredits} buổi xong`}
                    </p>
                  </div>
                </Card>
              </div>

              {/* Right Large Activity Heatmap & Next Lesson Card */}
              <Card
                aria-label="Hiệu suất học tập"
                className="h-full justify-between gap-2 rounded-2xl bg-[color:var(--learner-surface-card)] px-4 py-3 shadow-none"
              >
                <Tabs
                  value={perfTab}
                  onValueChange={(value) => setPerfTab(value as 'skills' | 'schedule')}
                  className="flex flex-1 flex-col justify-between gap-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:flex-nowrap">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <h2 className="whitespace-nowrap text-base font-semibold tracking-tight text-foreground">
                        Hiệu suất học tập
                      </h2>
                      <InfoTip label="Giải thích bản đồ hoạt động" className="-mx-2">
                        Hiển thị tần suất học tập hàng ngày trong 36 tuần gần nhất (buổi học 1–1 đã
                        hoàn thành, bài tập đã nộp, lượt tự luyện AI và ôn thẻ FSRS). Chọn một ô
                        ngày để xem chi tiết.
                      </InfoTip>
                      <span className="whitespace-nowrap text-xs text-muted-foreground">
                        36 tuần gần nhất
                      </span>
                      {hasRealSkillScores && (
                        <span className="hidden rounded-md bg-muted px-1.5 py-0.5 text-[0.6875rem] font-medium whitespace-nowrap text-muted-foreground tabular-nums xl:inline-flex">
                          {scale.scale_max === 9
                            ? 'IELTS 0–9'
                            : `${scale.scale_min}–${scale.scale_max}`}
                        </span>
                      )}
                    </div>
                    <TabsList
                      aria-label="Chế độ xem hiệu suất"
                      className={cn(SLEEK_TABS_LIST_CLASS, 'shrink-0')}
                    >
                      <TabsTrigger value="skills" className={SLEEK_TAB_TRIGGER_CLASS}>
                        <span className={SLEEK_TAB_PILL_CLASS}>Kỹ năng</span>
                      </TabsTrigger>
                      <TabsTrigger value="schedule" className={SLEEK_TAB_TRIGGER_CLASS}>
                        <span className={SLEEK_TAB_PILL_CLASS}>Lịch 1–1</span>
                      </TabsTrigger>
                    </TabsList>
                  </div>

                  <TabsContent value="skills" className="flex flex-1 flex-col justify-center gap-2">
                    {progressLoad.result.state === 'error' && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <Notice error>
                            Không tải được dữ liệu năng lực. {progressLoad.result.message}
                          </Notice>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          className="rounded-full"
                          onClick={progressLoad.reload}
                        >
                          <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                          <span>Tải lại dữ liệu năng lực</span>
                        </Button>
                      </div>
                    )}
                    <StudyActivityHeatmap
                      grid={heatmapGrid}
                      selectedDate={selectedHeatmapDate}
                      onSelectDate={(day) =>
                        setSelectedHeatmapDate((prev) => (prev === day ? null : day))
                      }
                    />
                  </TabsContent>

                  <TabsContent
                    value="schedule"
                    className="flex flex-1 flex-col justify-center py-1"
                  >
                    {upcoming.result.state === 'loading' ? (
                      <div className="flex flex-col gap-3">
                        <Skeleton className="h-6 w-48" />
                        <Skeleton className="h-4 w-64" />
                      </div>
                    ) : upcoming.result.state === 'error' ? (
                      <LoadState
                        message={'Không tải được buổi học sắp tới. ' + upcoming.result.message}
                        retry={upcoming.reload}
                      />
                    ) : nextLesson ? (
                      <div className="flex flex-col justify-between gap-3 rounded-2xl bg-muted/60 p-3.5 sm:flex-row sm:items-center">
                        <div className="flex min-w-0 flex-col gap-1">
                          <Badge
                            variant="info"
                            className="w-fit"
                            icon={<IconCalendar size={13} stroke={1.75} aria-hidden="true" />}
                          >
                            Buổi học tiếp theo
                          </Badge>
                          <h3 className="text-base font-semibold text-foreground">
                            Tiếng Anh <span className="whitespace-nowrap">1–1</span>
                            {nextTeacher && ` với ${nextTeacher}`}
                          </h3>
                          <p className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums sm:text-sm">
                            <IconClock size={15} stroke={1.75} aria-hidden="true" />
                            <span>
                              {dayWithWeekday(nextLesson.starts_at)} ·{' '}
                              {timeRange(nextLesson.starts_at, nextLesson.ends_at)}
                            </span>
                          </p>
                        </div>
                        <div
                          className="flex shrink-0 flex-col items-center justify-center rounded-xl border border-border bg-card px-4 py-2.5 text-center"
                          aria-hidden="true"
                        >
                          <span className="text-2xl font-bold leading-none text-foreground tabular-nums">
                            {dateKey(nextLesson.starts_at).slice(8)}
                          </span>
                          <span className="mt-1 text-[0.6875rem] font-semibold text-muted-foreground">
                            THÁNG {Number(dateKey(nextLesson.starts_at).slice(5, 7))}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <Empty>
                        {enrollment.status !== 'active'
                          ? 'Hồ sơ hiện không thể đặt lịch.'
                          : noCredits
                            ? 'Đã hết số buổi có thể đặt.'
                            : 'Chọn giáo viên và khung giờ trống để đặt lịch học 1–1.'}
                      </Empty>
                    )}
                  </TabsContent>
                </Tabs>

                {/* Bottom Heatmap Footer: Priority Readout + Heat Legend + Action CTA */}
                {!(perfTab === 'schedule' && upcoming.result.state === 'error') && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border/70 pt-2">
                    <p
                      className="min-w-[min(100%,180px)] flex-1 truncate text-xs text-muted-foreground tabular-nums"
                      aria-live="polite"
                    >
                      {selectedHeatmapCell ? (
                        <>
                          <strong className="font-semibold text-foreground">
                            {selectedHeatmapCell.labelVi}
                          </strong>
                          {' · '}
                          {selectedHeatmapCell.isFuture
                            ? 'Ngày sắp tới'
                            : selectedHeatmapCell.count > 0
                              ? `${selectedHeatmapCell.count} hoạt động`
                              : 'Chưa có hoạt động'}
                        </>
                      ) : (
                        <>
                          <strong className="font-semibold text-foreground">
                            {priorityReadout.headline}
                          </strong>
                          {priorityReadout.detail ? ` · ${priorityReadout.detail}` : null}
                        </>
                      )}
                    </p>

                    <div className="flex flex-wrap items-center gap-3">
                      {perfTab === 'skills' && (
                        <div
                          className="hidden items-center gap-1.5 text-[11px] text-muted-foreground sm:flex"
                          aria-hidden="true"
                        >
                          <span>Ít hoạt động</span>
                          <div className="flex items-center gap-1">
                            {HEATMAP_LEVEL_CLASSES.map((cls, idx) => (
                              <span key={idx} className={cn('size-2.5 rounded-[2px]', cls)} />
                            ))}
                          </div>
                          <span>Hoạt động cao</span>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5">
                        {nextLesson && bookingLabel && !onboardingGate && (
                          <Button
                            variant="outline"
                            size="xs"
                            className="rounded-full px-3 font-medium"
                            asChild
                          >
                            <Link to={scheduleHref}>{copy.book}</Link>
                          </Button>
                        )}
                        {showBottomPrimaryAction && (
                          <Button size="xs" className="rounded-full px-3.5 font-semibold" asChild>
                            <Link to={scheduleActionHref}>
                              <span>{scheduleActionText}</span>
                              <IconArrowRight
                                data-icon="inline-end"
                                stroke={1.85}
                                aria-hidden="true"
                              />
                            </Link>
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </Card>
            </div>

            {/* Bottom Row: Activity Tracker + Daily Study Plan side-by-side on desktop */}
            <div className="grid grid-cols-1 items-stretch gap-3 lg:grid-cols-12">
              <Card
                aria-label="Theo dõi học tập"
                className="justify-between gap-2 rounded-2xl bg-[color:var(--learner-surface-card)] px-4 py-2.5 shadow-none lg:col-span-7"
              >
                <Tabs
                  value={trackerTab}
                  onValueChange={(value) => {
                    setTrackerTab(
                      value as 'all' | 'pending' | 'lessons' | 'submitted' | 'reviewed',
                    );
                    if (trackerMode === 'agenda') setTrackerMode('list');
                  }}
                  className="gap-2"
                >
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-base font-semibold tracking-tight text-foreground">
                        Theo dõi học tập
                      </h2>

                      <div
                        role="group"
                        aria-label="Kiểu hiển thị theo dõi"
                        className="inline-flex items-center gap-0.5 rounded-full border border-border bg-muted/60 p-0.5"
                      >
                        <button
                          type="button"
                          aria-pressed={trackerMode === 'list'}
                          data-testid="tracker-mode-list"
                          onClick={() => setTrackerMode('list')}
                          className={cn(
                            'h-7 cursor-pointer rounded-full px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                            trackerMode === 'list'
                              ? 'bg-card font-semibold text-foreground shadow-xs'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          Danh sách
                        </button>
                        <button
                          type="button"
                          aria-pressed={trackerMode === 'agenda'}
                          data-testid="tracker-mode-agenda"
                          onClick={() => setTrackerMode('agenda')}
                          className={cn(
                            'h-7 cursor-pointer rounded-full px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                            trackerMode === 'agenda'
                              ? 'bg-card font-semibold text-foreground shadow-xs'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          Lịch gọn
                        </button>
                        <button
                          type="button"
                          aria-expanded={trackerExpanded}
                          data-testid="tracker-expand-btn"
                          onClick={() => setTrackerExpanded((prev) => !prev)}
                          className={cn(
                            'h-7 cursor-pointer rounded-full px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                            trackerExpanded
                              ? 'bg-card font-semibold text-foreground shadow-xs'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {trackerExpanded ? 'Thu gọn' : 'Mở rộng'}
                        </button>
                      </div>
                    </div>

                    <div className="-my-1 max-w-full overflow-x-auto py-2">
                      <TabsList
                        className={cn(SLEEK_TABS_LIST_CLASS, 'w-fit flex-nowrap')}
                        aria-label="Lọc hoạt động học tập"
                      >
                        <TabsTrigger
                          value="all"
                          className={SLEEK_TAB_TRIGGER_CLASS}
                          onClick={() => {
                            if (trackerMode === 'agenda') setTrackerMode('list');
                          }}
                        >
                          <span className={SLEEK_TAB_PILL_CLASS}>Tất cả</span>
                        </TabsTrigger>
                        <TabsTrigger
                          value="pending"
                          className={SLEEK_TAB_TRIGGER_CLASS}
                          onClick={() => {
                            if (trackerMode === 'agenda') setTrackerMode('list');
                          }}
                        >
                          <span className={SLEEK_TAB_PILL_CLASS}>
                            <span>Cần làm</span>
                            {todayData.tasks.length > 0 && (
                              <span
                                aria-hidden="true"
                                className="text-[11px] font-semibold text-learner-coral tabular-nums"
                              >
                                ({todayData.tasks.length})
                              </span>
                            )}
                          </span>
                        </TabsTrigger>
                        <TabsTrigger
                          value="lessons"
                          className={SLEEK_TAB_TRIGGER_CLASS}
                          onClick={() => {
                            if (trackerMode === 'agenda') setTrackerMode('list');
                          }}
                        >
                          <span className={SLEEK_TAB_PILL_CLASS}>
                            <span>Lịch học</span>
                            {upcomingLessons.length > 0 && (
                              <span
                                aria-hidden="true"
                                className="text-[11px] text-muted-foreground tabular-nums"
                              >
                                ({upcomingLessons.length})
                              </span>
                            )}
                          </span>
                        </TabsTrigger>
                        <TabsTrigger
                          value="submitted"
                          className={SLEEK_TAB_TRIGGER_CLASS}
                          onClick={() => {
                            if (trackerMode === 'agenda') setTrackerMode('list');
                          }}
                        >
                          <span className={SLEEK_TAB_PILL_CLASS}>
                            <span>Chờ chấm</span>
                            {submittedAssignments.length > 0 && (
                              <span
                                aria-hidden="true"
                                className="text-[11px] text-muted-foreground tabular-nums"
                              >
                                ({submittedAssignments.length})
                              </span>
                            )}
                          </span>
                        </TabsTrigger>
                        <TabsTrigger
                          value="reviewed"
                          className={SLEEK_TAB_TRIGGER_CLASS}
                          onClick={() => {
                            if (trackerMode === 'agenda') setTrackerMode('list');
                          }}
                        >
                          <span className={SLEEK_TAB_PILL_CLASS}>
                            <span>Đã chấm</span>
                            {reviewedAssignments.length > 0 && (
                              <span
                                aria-hidden="true"
                                className="text-[11px] text-muted-foreground tabular-nums"
                              >
                                ({reviewedAssignments.length})
                              </span>
                            )}
                          </span>
                        </TabsTrigger>
                      </TabsList>
                    </div>
                  </div>

                  {trackerMode === 'agenda' ? (
                    <>
                      <TabsContent value={trackerTab} className="sr-only" />
                      <div className="flex flex-col gap-2 pt-1" data-testid="tracker-agenda-view">
                        {upcomingLessons.length === 0 && todayData.tasks.length === 0 ? (
                          <Empty>Chưa có buổi học hay bài tập cần theo dõi.</Empty>
                        ) : (
                          <>
                            {(trackerExpanded ? upcomingLessons : upcomingLessons.slice(0, 3)).map(
                              (lesson) => (
                                <Link
                                  key={`agenda-lesson-${lesson.id}`}
                                  to={buildWithEnrollment(
                                    '/student/lich-hoc/' + lesson.id,
                                    enrollment,
                                  )}
                                  className="flex min-h-11 items-center justify-between gap-3 rounded-[10px] border border-border bg-card px-3.5 py-2.5 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <div className="flex min-w-0 flex-col gap-1">
                                    <span className="block truncate text-[14px] leading-[16px] font-medium text-foreground">
                                      {dayWithWeekday(lesson.starts_at)} ·{' '}
                                      {timeRange(lesson.starts_at, lesson.ends_at)}
                                    </span>
                                    <span className="text-[13px] leading-[16px] font-medium text-muted-foreground">
                                      Buổi học 1-1
                                      {teacherNames?.get(lesson.teacher_id)
                                        ? ` · ${teacherNames.get(lesson.teacher_id)}`
                                        : ''}
                                    </span>
                                  </div>
                                  <Badge variant="info" className="shrink-0">
                                    Lịch học
                                  </Badge>
                                </Link>
                              ),
                            )}
                            {(trackerExpanded ? todayData.tasks : todayData.tasks.slice(0, 4)).map(
                              (task) => (
                                <Link
                                  key={`agenda-task-${task.id}`}
                                  to={buildWithEnrollment(
                                    '/student/bai-tap/' + task.id,
                                    enrollment,
                                  )}
                                  className="flex min-h-11 items-center justify-between gap-3 rounded-[10px] border border-border bg-card px-3.5 py-2.5 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <div className="flex min-w-0 flex-col gap-1">
                                    <span className="block truncate text-[14px] leading-[16px] font-medium text-foreground">
                                      {task.title}
                                    </span>
                                    <span className="text-[13px] leading-[16px] font-medium text-muted-foreground">
                                      {assignmentDeadline(task)}
                                    </span>
                                  </div>
                                  <Badge
                                    variant={
                                      assignmentBadgeInfo(task).urgent ? 'warning' : 'outline'
                                    }
                                    className="shrink-0"
                                  >
                                    {assignmentBadgeInfo(task).label}
                                  </Badge>
                                </Link>
                              ),
                            )}
                          </>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <TabsContent value="all" className="flex flex-col gap-1.5 pt-1">
                        {todayData.tasks.length > 0 ? (
                          <TrackerAssignmentList
                            assignments={todayData.tasks}
                            enrollment={enrollment}
                            linkKind="pending"
                            showSkill
                          />
                        ) : (
                          <Empty>{emptyTasksCopy(todayData)}</Empty>
                        )}

                        {allTabExtraHistory.length > 0 && (
                          <TrackerAssignmentList
                            assignments={allTabExtraHistory}
                            enrollment={enrollment}
                            linkKind="history"
                            showSkill
                          />
                        )}
                      </TabsContent>

                      <TabsContent value="pending" className="pt-1">
                        {todayData.tasks.length > 0 ? (
                          <TrackerAssignmentList
                            assignments={todayData.tasks}
                            enrollment={enrollment}
                            linkKind="pending"
                            showSkill={false}
                          />
                        ) : (
                          <Empty>{emptyTasksCopy(todayData)}</Empty>
                        )}
                      </TabsContent>

                      <TabsContent value="lessons" className="pt-1">
                        {upcoming.result.state === 'loading' ? (
                          <div className="flex flex-col gap-2">
                            <Skeleton className="h-14 w-full" />
                            <Skeleton className="h-14 w-3/4" />
                          </div>
                        ) : upcoming.result.state === 'error' ? (
                          <LoadState
                            message={'Không tải được buổi học sắp tới. ' + upcoming.result.message}
                            retry={upcoming.reload}
                          />
                        ) : upcomingLessons.length > 0 ? (
                          <UpcomingLessonList
                            lessons={upcomingLessons}
                            teacherNames={teacherNames}
                            enrollment={enrollment}
                          />
                        ) : (
                          <Empty>Bạn chưa có buổi học sắp tới.</Empty>
                        )}
                      </TabsContent>

                      <TabsContent value="submitted" className="pt-1">
                        {submittedAssignments.length > 0 ? (
                          <TrackerAssignmentList
                            assignments={submittedAssignments}
                            enrollment={enrollment}
                            linkKind="history"
                            showSkill
                          />
                        ) : (
                          <Empty>Không có bài tập đang chờ chấm.</Empty>
                        )}
                      </TabsContent>

                      <TabsContent value="reviewed" className="pt-1">
                        {reviewedAssignments.length > 0 ? (
                          <TrackerAssignmentList
                            assignments={reviewedAssignments}
                            enrollment={enrollment}
                            linkKind="history"
                            showSkill
                          />
                        ) : (
                          <Empty>Chưa có bài tập nào được chấm.</Empty>
                        )}
                      </TabsContent>
                    </>
                  )}
                </Tabs>

                {/* Bottom Sắp tới strip */}
                <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-muted/35 px-3.5 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      <IconCalendar
                        size={14}
                        stroke={1.85}
                        className="text-primary"
                        aria-hidden="true"
                      />
                      <span>Sắp tới</span>
                    </span>
                    <Link
                      to={scheduleListHref}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-primary transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span>Xem lịch học</span>
                      <IconArrowRight size={13} stroke={2} aria-hidden="true" />
                    </Link>
                  </div>

                  {upcoming.result.state === 'loading' ? (
                    <Skeleton className="h-6 w-56" />
                  ) : upcoming.result.state === 'error' ? (
                    perfTab !== 'schedule' ? (
                      <LoadState
                        message={'Không tải được buổi học sắp tới. ' + upcoming.result.message}
                        retry={upcoming.reload}
                      />
                    ) : null
                  ) : upcomingLessons.length === 0 ? (
                    <p className="m-0 text-xs text-muted-foreground">
                      Bạn chưa có buổi học sắp tới.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-border/70">
                      {upcomingStripItems.map((item, idx) => (
                        <div
                          key={item.key}
                          className={cn(
                            'min-w-0',
                            idx > 0 && 'sm:pl-3',
                            idx < upcomingStripItems.length - 1 && 'sm:pr-3',
                          )}
                        >
                          <Link
                            to={item.to}
                            className="group flex min-w-0 flex-col gap-0.5 rounded-md transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground tabular-nums">
                              <span
                                className={cn(
                                  'size-1.5 shrink-0 rounded-full',
                                  item.kind === 'lesson' ? 'bg-primary' : 'bg-muted-foreground/60',
                                )}
                                aria-hidden="true"
                              />
                              <span className="truncate group-hover:underline">
                                {item.headline}
                              </span>
                            </span>
                            <span className="truncate pl-3 text-[11px] text-muted-foreground">
                              {item.detail}
                            </span>
                          </Link>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Card>

              <div className="flex min-w-0 flex-col lg:col-span-5">
                <StudentDailyPlan
                  enrollment={enrollment}
                  summaryLoad={studySummaryLoad}
                  plan={todayData.plan}
                  scale={scale}
                  dailyTip={dailyTipText}
                />
              </div>
            </div>
          </>
        )}

        {dashboardView !== 'overview' && (
          <StudentDailyPlan
            enrollment={enrollment}
            summaryLoad={studySummaryLoad}
            plan={todayData.plan}
            scale={scale}
            dailyTip={dailyTipText}
          />
        )}
      </div>

      {/* Floating AI Coach Popup Content (preserves aria-label="Tự luyện AI giữa buổi học" & link "Tự luyện AI") */}
      <LearnerAsidePortal>
        <div
          role="region"
          aria-label="Tự luyện AI giữa buổi học"
          className="flex h-full min-h-0 flex-1 flex-col justify-between gap-2 p-3"
        >
          <Tabs
            value={coachTab}
            onValueChange={(value) => setCoachTab(value as 'coach' | 'goals')}
            className="flex min-h-0 flex-1 flex-col gap-2"
          >
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-learner-accent-soft text-primary">
                  <IconMessageChatbot size={18} stroke={1.8} aria-hidden="true" />
                </span>
                <h2 className="text-base font-semibold tracking-tight text-foreground">
                  Alex · Gia sư AI
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                <TabsList aria-label="Bảng gợi ý học tập">
                  <TabsTrigger value="coach">Gợi ý</TabsTrigger>
                  <TabsTrigger value="goals">Mục tiêu</TabsTrigger>
                </TabsList>
                {asideCtx && (
                  <button
                    type="button"
                    data-testid="learner-ai-close"
                    aria-label="Ẩn Alex · Gia sư AI"
                    title="Ẩn Alex · Gia sư AI"
                    onClick={() => asideCtx.setAiOpen(false)}
                    className="inline-flex size-9 min-h-9 min-w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <IconX size={16} stroke={1.9} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            <TabsContent
              value="coach"
              className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto"
            >
              {/* Skill & Target Threshold Card */}
              <div className="flex shrink-0 flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3 shadow-none">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-foreground">Mục tiêu năng lực</span>
                    {weakestEntry && (
                      <span className="rounded-md bg-muted px-1.5 py-0.5 text-[0.6875rem] font-medium text-muted-foreground">
                        Ưu tiên: {skillNames[weakestEntry.skill]}
                      </span>
                    )}
                  </div>
                  <Badge variant="info">
                    {overallSummary
                      ? formatScoreWithUnit(overallSummary.overall_score, scale)
                      : !hasRealSkillScores && pceFallback
                        ? pceFallback.cefrBadge
                        : `${avgPercentDisplay}%`}
                  </Badge>
                </div>
                <ThresholdSparkChart
                  values={thresholdPoints}
                  targetRatio={targetRatio}
                  targetLabel={targetLabel}
                  summaryText={thresholdSummary}
                  emptyText={!targetLabel && pceFallback ? pceFallback.coachSummary : undefined}
                />
                <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
                  <div className="flex items-center gap-4 text-xs">
                    <div>
                      <span className="block text-muted-foreground">
                        {bestSkill
                          ? `Tốt nhất (${skillNames[bestSkill]})`
                          : consumedCredits === 0 && reservedCredits > 0
                            ? 'Đã giữ chỗ'
                            : 'Đã học'}
                      </span>
                      <strong className="font-semibold text-foreground tabular-nums">
                        {bestScore != null
                          ? formatScoreWithUnit(bestScore, scale)
                          : consumedCredits === 0 && reservedCredits > 0
                            ? `${reservedCredits} buổi`
                            : `${consumedCredits} buổi`}
                      </strong>
                    </div>
                    <div>
                      <span className="block text-muted-foreground">Thẻ đến hạn</span>
                      <strong className="font-semibold text-foreground tabular-nums">
                        {dueReviewCount} thẻ
                      </strong>
                    </div>
                  </div>
                  <Button variant="outline" size="sm" className="rounded-full" asChild>
                    <Link to={buildWithEnrollment('/student/nang-luc', enrollment)}>Chi tiết</Link>
                  </Button>
                </div>
              </div>

              {/* Recommendation Card (collapses to compact bar while Alex chat is active) */}
              {recsLoad.result.state !== 'error' &&
              (coachChat.replies.length > 0 ||
                Boolean(coachChat.streaming) ||
                coachChat.asking ||
                Boolean(coachChat.activeEntity)) ? (
                <div
                  data-testid="learner-dashboard-coach-rec-compact"
                  className="flex shrink-0 items-center justify-between gap-2 rounded-xl border border-border bg-[color:var(--learner-surface-card)] px-2.5 py-1.5"
                >
                  <span className="min-w-0 truncate text-xs text-muted-foreground">
                    Gợi ý:{' '}
                    <span className="font-semibold text-foreground">
                      {topRec ? topRec.topic_title : 'Luyện nhanh 4 kỹ năng'}
                    </span>
                  </span>
                  <Link
                    to={buildWithEnrollment('/student/tu-luyen', enrollment)}
                    className="shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold text-primary transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Tự luyện
                  </Link>
                </div>
              ) : (
                <div className="flex shrink-0 flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3 shadow-none">
                  {recsLoad.result.state === 'error' && (
                    <div className="flex flex-col items-start gap-2">
                      <Notice error>
                        Không tải được gợi ý tự luyện AI. {recsLoad.result.message}
                      </Notice>
                      <Button type="button" variant="outline" size="sm" onClick={recsLoad.reload}>
                        <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                        <span>Tải lại gợi ý AI</span>
                      </Button>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                      <IconTargetArrow size={15} stroke={1.75} aria-hidden="true" />
                      <span>Gợi ý tiếp theo</span>
                    </span>
                    {recs && dailyLimitValue !== null && (
                      <span className="tabular-nums">
                        {dailyUsedCount}/{dailyLimitValue} lượt
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-foreground">
                      {topRec ? topRec.topic_title : 'Luyện nhanh 4 kỹ năng'}
                    </h3>
                    <Badge variant="outline" className="bg-card">
                      {dueReviewCount > 0 ? `${dueReviewCount} thẻ` : '4 kỹ năng'}
                    </Badge>
                  </div>
                  {topRec && (
                    <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                      {topRec.rationale}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" className="rounded-full" asChild>
                      <Link to={buildWithEnrollment('/student/tu-luyen', enrollment)}>
                        Tự luyện AI
                      </Link>
                    </Button>
                    <Button variant="outline" size="sm" className="rounded-full bg-card" asChild>
                      <Link to={buildWithEnrollment('/student/lo-trinh', enrollment)}>
                        Xem lộ trình
                      </Link>
                    </Button>
                  </div>
                </div>
              )}

              {/* Live Inline AI Coach Thread Feed (Alex 2.0) & Contextual Prompts */}
              <LearnerCoachThreadFeed
                coachChat={coachChat}
                profileHref={buildWithEnrollment('/student/ho-so', enrollment)}
              />

              <div className="flex shrink-0 flex-col border-t border-border pt-2">
                {buildContextualPrompts({
                  pathname: '/student',
                  enrollmentId: enrollment.id,
                  dueReviewCount,
                  dailyUsed: dailyUsedCount,
                  dailyLimit: dailyLimitValue,
                  completedStages: completedStagesCount,
                  totalStages: totalStagesCount,
                  topRec: topRec
                    ? {
                        skill: topRec.skill,
                        topicTitle: topRec.topic_title,
                        rationale: topRec.rationale,
                      }
                    : undefined,
                  weakestSkill: weakestEntry
                    ? {
                        skill: weakestEntry.skill,
                        latestScore:
                          progress?.skills?.find((s) => s.skill === weakestEntry.skill)?.latest ??
                          null,
                        scaleMax: scale.scale_max,
                      }
                    : undefined,
                }).map((prompt) => (
                  <button
                    key={prompt.label}
                    type="button"
                    disabled={coachChat.asking}
                    onClick={() =>
                      void coachChat.submitQuestion(prompt.query, () => setCoachTab('coach'))
                    }
                    className="inline-flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                  >
                    <IconArrowRight
                      size={14}
                      stroke={1.75}
                      className="shrink-0"
                      aria-hidden="true"
                    />
                    <span className="truncate">{prompt.label}</span>
                  </button>
                ))}
              </div>
              {asideCtx?.openTour && (
                <div className="flex shrink-0 justify-start pt-0.5">
                  <LearnerTourTriggerButton onOpenTour={asideCtx.openTour} />
                </div>
              )}
            </TabsContent>

            <TabsContent
              value="goals"
              className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto"
            >
              {todayData.plan ? (
                <>
                  <div className="shrink-0 rounded-2xl bg-muted/60 p-3">
                    <span className="text-xs font-medium text-muted-foreground">
                      Mục tiêu chính
                    </span>
                    <p className="mt-1 text-sm font-semibold text-foreground">
                      {todayData.plan.goal}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col gap-2">
                    {todayData.plan.items.slice(0, 4).map((item) => (
                      <div
                        key={item.id}
                        className="flex items-start justify-between gap-2 rounded-xl border border-border p-3"
                      >
                        <div className="min-w-0 flex-1">
                          <Badge variant="outline" className="mb-1">
                            {skillNames[item.skill]}
                          </Badge>
                          <p className="text-xs font-medium text-foreground">{item.objective}</p>
                        </div>
                        {item.target_score != null && (
                          <span className="shrink-0 text-xs font-semibold text-muted-foreground tabular-nums">
                            {formatScoreWithUnit(item.target_score, scale)}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                  <Button variant="outline" className="w-full shrink-0 rounded-full" asChild>
                    <Link to={buildWithEnrollment('/student/lo-trinh', enrollment)}>
                      Mở lộ trình đầy đủ
                    </Link>
                  </Button>
                </>
              ) : (
                <Empty>Chưa có lộ trình.</Empty>
              )}
            </TabsContent>
          </Tabs>

          <LearnerCoachComposer
            inputId="dashboard-fleet-coach-input"
            value={coachDraft}
            onChange={setCoachDraft}
            convoBaseHref={convoBaseHref}
            busy={coachChat.asking}
            onSubmitQuery={(query) => coachChat.submitQuestion(query, () => setCoachTab('coach'))}
          />
        </div>
      </LearnerAsidePortal>
    </div>
  );
}
