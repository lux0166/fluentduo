import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconArrowRight,
  IconArrowUpRight,
  IconBook,
  IconCalendar,
  IconCheck,
  IconChevronRight,
  IconClipboardText,
  IconClock,
  IconHeadphones,
  IconMicrophone,
  IconPencil,
  IconRefresh,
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
import {
  resolvePrioritySkillStatusLabel,
  selectPriorityMeasuredSkill,
} from './learner-charts-utils';
import { resolveDashboardLiveLesson } from './classroom-window';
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
import { Empty, isLessonInProgress, LoadState, Notice } from './ui';
import {
  useLearnerAside,
  type LearnerDashboardAsideContext,
} from './components/shell/learner-fleet-aside';
import {
  DashboardActivity14dCard,
  DashboardInProgressCard,
  LearnerDashboardInsightsView,
  LearnerDashboardThroughputView,
} from './learner-dashboard-analytics';
import type {
  DailyActivity14dEntry,
  InProgressStudyItem,
  VocabDeckKpiSource,
} from './learner-dashboard-analytics-utils';
import {
  assignmentProgressPercent,
  buildActivityHeatmapGrid,
  isHeatmapTickFullyVisible,
  type ActivityHeatmapCell,
  type ActivityHeatmapGrid,
} from './learner-heatmap-utils';
import { HeatmapDayDrilldown } from './heatmap-day-drilldown';
import { StudentDailyPlan } from './student-daily-plan';

type StudySummary = Output<'/api/v1/ai-practice/study-summary'> & {
  vocab_deck: Output<'/api/v1/ai-practice/study-summary'>['vocab_deck'] & VocabDeckKpiSource;
  daily_activity_14d?: DailyActivity14dEntry[];
  in_progress_items?: InProgressStudyItem[];
};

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
  const cellRefs = useRef(new Map<string, HTMLDivElement>());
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
    const syncTickVisibility = () => {
      const containerRect = el.getBoundingClientRect();
      const ticks = el.querySelectorAll<HTMLElement>('[data-heatmap-tick]');
      for (const tickEl of ticks) {
        const tickRect = tickEl.getBoundingClientRect();
        const tickLeft = el.scrollLeft + (tickRect.left - containerRect.left);
        const tickWidth = Math.max(tickEl.scrollWidth, tickRect.width);
        const visible = isHeatmapTickFullyVisible({
          tickLeft,
          tickWidth,
          scrollLeft: el.scrollLeft,
          clientWidth: el.clientWidth,
        });
        tickEl.style.visibility = visible ? 'visible' : 'hidden';
      }
    };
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
      syncTickVisibility();
    };
    const handleScroll = () => {
      if (el.scrollWidth <= el.clientWidth + 1) {
        pinnedToEndRef.current = true;
        lastSnappedScrollLeftRef.current = 0;
        syncTickVisibility();
        return;
      }
      const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
      if (atEnd) {
        pinnedToEndRef.current = true;
        lastSnappedScrollLeftRef.current = el.scrollLeft;
      } else if (el.scrollLeft < lastSnappedScrollLeftRef.current - 4) {
        pinnedToEndRef.current = false;
      }
      syncTickVisibility();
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
    const cellEl = cellRefs.current.get(target.date);
    if (cellEl) {
      cellEl.focus();
      cellEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  return (
    <figure className="m-0 flex min-w-0 flex-col gap-1.5" data-testid="learner-activity-heatmap">
      <div className="flex min-w-0 items-start gap-2 lg:gap-1.5 xl:gap-2">
        {/* Weekday labels (T2 - CN) pinned on the left outside horizontal scroll, aligned 1:1 with the 7 cell rows */}
        <div
          className="flex shrink-0 flex-col gap-1 pt-5 text-[10px] leading-none font-medium text-muted-foreground select-none lg:gap-0.5 xl:gap-1"
          aria-hidden="true"
        >
          {HEATMAP_WEEKDAYS.map((dayLabel) => (
            <span key={dayLabel} className="flex h-3 items-center lg:h-2.5 xl:h-3.5">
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
          <div className="flex min-w-[586px] flex-col gap-1 pl-1 pr-3 lg:min-w-0 lg:pl-1 lg:pr-3 xl:pl-1 xl:pr-3">
            {/* Top date labels (every 3 weeks) */}
            <div
              className="grid h-4 items-end gap-1 lg:gap-0.5 xl:gap-1"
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

            {/* 7 rows x 36 columns with WAI-ARIA grid + roving tabIndex (single Tab stop + arrow-key navigation) */}
            <div
              role="grid"
              aria-label="Bản đồ nhiệt hoạt động học tập 36 tuần gần nhất"
              className="grid gap-1 lg:gap-0.5 xl:gap-1"
              style={{
                gridTemplateColumns: `repeat(${grid.weeks.length}, minmax(0, 1fr))`,
              }}
            >
              {grid.weeks.map((week) => (
                <div
                  key={week.startDate}
                  role="row"
                  className="flex flex-col gap-1 lg:gap-0.5 xl:gap-1"
                >
                  {week.days.map((cell) => {
                    const isSelected = selectedDate === cell.date;
                    const isTabbable = cell.date === activeFocusDate;
                    const ariaText = cell.isFuture
                      ? `${cell.labelVi}: Ngày sắp tới`
                      : cell.count > 0
                        ? `${cell.labelVi}: ${cell.count} hoạt động`
                        : `${cell.labelVi}: Chưa có hoạt động`;
                    return (
                      <div
                        key={cell.date}
                        ref={(node) => {
                          if (node) cellRefs.current.set(cell.date, node);
                          else cellRefs.current.delete(cell.date);
                        }}
                        role="gridcell"
                        tabIndex={isTabbable ? 0 : -1}
                        data-heatmap-date={cell.date}
                        data-heatmap-level={cell.level}
                        aria-label={ariaText}
                        aria-selected={isSelected}
                        title={ariaText}
                        onFocus={() => setFocusedDate(cell.date)}
                        onClick={() => {
                          setFocusedDate(cell.date);
                          onSelectDate(cell.date);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            setFocusedDate(cell.date);
                            onSelectDate(cell.date);
                          } else if (event.key === 'ArrowRight') {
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
                          'mx-auto size-3 max-w-full cursor-pointer rounded-[3px] border-0 p-0 transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1 lg:size-2.5 lg:rounded-[2px] xl:size-3.5 xl:rounded-[3px]',
                          HEATMAP_LEVEL_CLASSES[cell.level],
                          cell.isFuture && 'opacity-45',
                          isSelected
                            ? 'ring-2 ring-foreground ring-offset-1 ring-offset-card'
                            : cell.isToday
                              ? 'ring-1 ring-primary/80 ring-offset-1 ring-offset-card'
                              : 'hover:ring-1 hover:ring-foreground/50',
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
    <div className="@container flex flex-col">
      {assignments.map((assignment) => {
        const detailHref = buildWithEnrollment('/student/bai-tap/' + assignment.id, enrollment);
        const isReviewed = assignment.submission_state === 'reviewed';
        const isSubmitted = assignment.submission_state === 'submitted';
        const progressPct = assignmentProgressPercent(assignment.submission_state);
        const skillLabel = assignment.focus_skill ? skillNames[assignment.focus_skill] : null;
        const deadlineText = assignmentDeadline(assignment);
        const shortDeadline = deadlineText.replace(/^Hạn nộp /, 'Hạn ');
        const subtitle = isReviewed
          ? skillLabel
            ? `${skillLabel} · Xem điểm và nhận xét`
            : 'Xem điểm và nhận xét'
          : showSkill && skillLabel
            ? `${skillLabel} · ${shortDeadline}`
            : shortDeadline;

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
          <div key={assignment.id} className="border-t border-border/60 py-0.5 first:border-t-0">
            <div className="fleet-row-wrap rounded-[10px] border-0 bg-transparent px-2 py-1 transition-colors hover:bg-muted/45 @[34rem]:px-2.5">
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
                    <span className="line-clamp-2 text-[14px] leading-[16px] font-medium text-foreground group-hover:underline">
                      {assignment.title}
                    </span>
                    <span className="truncate text-[13px] leading-[16px] font-medium text-muted-foreground">
                      {subtitle}
                    </span>
                  </div>
                </div>

                <div className="ml-auto flex shrink-0 items-center gap-2 @[20rem]:ml-0 @[34rem]:gap-3">
                  <div className="hidden w-[4.75rem] items-center gap-1.5 @[28rem]:flex @[34rem]:w-[8rem] @[34rem]:gap-2">
                    <Progress
                      value={progressPct}
                      className="h-1.5 flex-1 bg-muted"
                      aria-label={`Tiến độ ${progressPct}%`}
                    />
                    <span className="w-[2.25rem] shrink-0 text-right text-xs font-medium whitespace-nowrap text-muted-foreground tabular-nums">
                      {progressPct}%
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center justify-end @[28rem]:min-w-[6.875rem] @[34rem]:min-w-[7rem]">
                    {badgeElement}
                  </div>
                  <IconChevronRight
                    size={16}
                    stroke={1.75}
                    className="shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
                    aria-hidden="true"
                  />
                </div>
              </Link>
            </div>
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
  const [nowMs, setNowMs] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="flex flex-col">
      {lessons.map((lesson) => {
        const inProgress = isLessonInProgress(lesson, nowMs);
        const lessonTeacher = teacherNames?.get(lesson.teacher_id);
        const lessonTitle = `Tiếng Anh 1–1${lessonTeacher ? ` với ${lessonTeacher}` : ''}`;
        const detailHref = buildWithEnrollment('/student/lich-hoc/' + lesson.id, enrollment);
        return (
          <div key={lesson.id} className="border-t border-border/60 py-0.5 first:border-t-0">
            <div className="fleet-row-wrap rounded-[10px] border-0 bg-transparent px-2 py-1 transition-colors hover:bg-muted/45">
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
                    variant={inProgress || showBadge ? 'success' : 'info'}
                    className="min-w-[76px] justify-center px-2.5 py-0.5 text-[11px]"
                  >
                    {inProgress ? 'Đang diễn ra' : showBadge ? 'Đã đặt' : 'Đã giữ chỗ'}
                  </Badge>
                  <IconChevronRight
                    size={16}
                    stroke={1.75}
                    className="shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
                    aria-hidden="true"
                  />
                </div>
              </Link>
            </div>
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
  const classroomNewTabHintId = useId();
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
  const [selectedHeatmapDate, setSelectedHeatmapDate] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(Date.now);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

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

  const progress = progressLoad.result.state === 'ready' ? progressLoad.result.data : null;
  const recs = recsLoad.result.state === 'ready' ? recsLoad.result.data : null;
  const recsError = recsLoad.result.state === 'error' ? recsLoad.result.message : undefined;
  const reloadRecsRef = useRef(recsLoad.reload);
  reloadRecsRef.current = recsLoad.reload;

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
  const attachedRubric = hasRealSkillScores
    ? (progress?.rubric ?? recs?.resolved_rubric)
    : (recs?.resolved_rubric ?? progress?.rubric);
  const scale: RubricMetadata = useMemo(
    () => resolveRubricMetadata(resolvedScaleVersion, undefined, attachedRubric),
    [resolvedScaleVersion, attachedRubric],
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
  const liveLessonState = useMemo(
    () =>
      resolveDashboardLiveLesson(
        upcomingLessons.length > 0 ? upcomingLessons : nextLesson ? [nextLesson] : [],
        nowMs,
      ),
    [upcomingLessons, nextLesson, nowMs],
  );
  const scheduleTabLesson = liveLessonState?.lesson ?? nextLesson;
  const scheduleTabTeacher = scheduleTabLesson
    ? (teacherNames?.get(scheduleTabLesson.teacher_id) ?? nextTeacher)
    : undefined;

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

  const prioritySkillKey = hasRealSkillScores
    ? selectPriorityMeasuredSkill(progress?.skills, weakestSkillCode)
    : undefined;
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
          detail: resolvePrioritySkillStatusLabel(prioritySkillEntry.latest, scale),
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

  const thresholdPoints = useMemo(
    () =>
      hasRealSkillScores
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
        : [],
    [hasRealSkillScores, progress?.skills, scale, scaleSpan],
  );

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

  const scheduleActionHref = liveLessonState
    ? buildWithEnrollment('/student/lop-hoc/' + liveLessonState.lesson.id, enrollment)
    : nextLesson
      ? buildWithEnrollment('/student/lich-hoc/' + nextLesson.id, enrollment)
      : noCredits
        ? billingHref
        : scheduleHref;
  const scheduleActionText = liveLessonState
    ? liveLessonState.phase === 'live'
      ? 'Vào lớp đang diễn ra'
      : 'Vào phòng học ngay'
    : nextLesson
      ? 'Xem buổi học'
      : noCredits
        ? 'Xem học phí'
        : (bookingLabel ?? 'Xem lịch học');
  // Avoid duplicating the onboarding diagnostic CTA already rendered in the Onboarding Gate card.
  const showBottomPrimaryAction =
    Boolean(liveLessonState) ||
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
        ? `Bạn có ${dueReviewCount} thẻ từ đến hạn ôn tập. Dành vài phút ôn lại để giữ nhịp học.`
        : weakestEntry
          ? `Kỹ năng ${skillNames[weakestEntry.skill]} đang là trọng tâm ưu tiên. Bạn có thể luyện nhanh 1 bài Tự luyện AI hôm nay.`
          : null;

  const setDashboardContext = asideCtx?.setDashboardContext;
  const overallBadgeText = overallSummary
    ? formatScoreWithUnit(overallSummary.overall_score, scale)
    : !hasRealSkillScores && pceFallback
      ? pceFallback.cefrBadge
      : `${avgPercentDisplay}%`;
  const bestStatLabel = bestSkill
    ? `Tốt nhất (${skillNames[bestSkill]})`
    : consumedCredits === 0 && reservedCredits > 0
      ? 'Đã giữ chỗ'
      : 'Đã học';
  const bestStatValue =
    bestScore != null
      ? formatScoreWithUnit(bestScore, scale)
      : consumedCredits === 0 && reservedCredits > 0
        ? `${reservedCredits} buổi`
        : `${consumedCredits} buổi`;
  const weakestSkillLatestScore = weakestEntry
    ? (progress?.skills?.find((s) => s.skill === weakestEntry.skill)?.latest ?? null)
    : null;
  const thresholdEmptyText = !targetLabel && pceFallback ? pceFallback.coachSummary : undefined;

  const dashboardAsideCtx = useMemo<LearnerDashboardAsideContext>(
    () => ({
      enrollment,
      plan: todayData.plan,
      scale,
      recs,
      recsError,
      onReloadRecs: () => reloadRecsRef.current(),
      studySummary,
      overallBadgeText,
      weakestSkillLabel: weakestEntry ? skillNames[weakestEntry.skill] : undefined,
      bestStatLabel,
      bestStatValue,
      dueReviewCount,
      dailyUsed: dailyUsedCount,
      dailyLimit: dailyLimitValue,
      completedStages: completedStagesCount,
      totalStages: totalStagesCount,
      thresholdPoints,
      targetRatio,
      targetLabel,
      thresholdSummary,
      thresholdEmptyText,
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
            latestScore: weakestSkillLatestScore,
            scaleMax: scale.scale_max,
          }
        : undefined,
    }),
    [
      enrollment,
      todayData.plan,
      scale,
      recs,
      recsError,
      studySummary,
      overallBadgeText,
      weakestEntry,
      bestStatLabel,
      bestStatValue,
      dueReviewCount,
      dailyUsedCount,
      dailyLimitValue,
      completedStagesCount,
      totalStagesCount,
      thresholdPoints,
      targetRatio,
      targetLabel,
      thresholdSummary,
      thresholdEmptyText,
      topRec,
      weakestSkillLatestScore,
    ],
  );

  useLayoutEffect(() => {
    setDashboardContext?.(dashboardAsideCtx);
  }, [setDashboardContext, dashboardAsideCtx]);

  useLayoutEffect(() => {
    return () => {
      setDashboardContext?.(null);
    };
  }, [setDashboardContext]);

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
                  className="balance h-full justify-between gap-2 rounded-2xl border-border bg-[color:var(--learner-surface-card)] px-3.5 py-2.5 shadow-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">Số buổi học</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="-mt-1 -mr-1.5 rounded-full text-muted-foreground hover:text-foreground"
                      asChild
                    >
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

                {/* KPI 2: Bài tập cần làm (calm hairline surface + semantic status badge) */}
                <Card
                  aria-label="Bài tập cần làm"
                  className="h-full justify-between gap-2 rounded-2xl border-border bg-[color:var(--learner-surface-card)] px-3.5 py-2.5 text-foreground shadow-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      Bài tập cần làm
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="-mt-1 -mr-1.5 rounded-full text-muted-foreground hover:text-foreground"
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
                    <div className="flex items-end justify-between gap-2">
                      <div className="flex items-baseline gap-1">
                        <span className="text-2xl font-bold leading-none tracking-tight text-foreground tabular-nums sm:text-[1.75rem]">
                          {todayData.tasks.length}
                        </span>
                        <span className="text-xs font-medium text-muted-foreground">bài</span>
                      </div>
                      {overdueTaskCount > 0 ? (
                        <Badge variant="destructive" className="px-2 py-0 text-[11px] tabular-nums">
                          {overdueTaskCount} quá hạn
                        </Badge>
                      ) : todayData.tasks.length > 0 ? (
                        <Badge variant="warning" className="px-2 py-0 text-[11px]">
                          Cần làm
                        </Badge>
                      ) : (
                        <Badge
                          variant="success"
                          className="px-2 py-0 text-[11px]"
                          icon={<IconCheck size={12} stroke={2.2} aria-hidden="true" />}
                        >
                          Đã xong
                        </Badge>
                      )}
                    </div>
                    <p className="truncate text-[0.6875rem] text-muted-foreground tabular-nums">
                      {overdueTaskCount > 0
                        ? 'Cần ưu tiên nộp sớm'
                        : todayData.tasks.length > 0
                          ? 'Sắp tới hạn'
                          : todayData.assignments.length > 0
                            ? `Đã xong ${completedAssignmentsCount}/${todayData.assignments.length}`
                            : 'Chưa có bài tập tồn đọng'}
                    </p>
                  </div>
                </Card>

                {/* KPI 3: Lộ trình học */}
                <Card
                  aria-label="Lộ trình học"
                  className="h-full justify-between gap-2 rounded-2xl border-border bg-[color:var(--learner-surface-card)] px-3.5 py-2.5 shadow-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">Lộ trình học</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="-mt-1 -mr-1.5 rounded-full text-muted-foreground hover:text-foreground"
                      asChild
                    >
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
                    <p className="line-clamp-2 text-[0.6875rem] leading-snug text-muted-foreground">
                      {todayData.plan
                        ? todayData.plan.goal
                        : (pceFallback?.kpiSubtitle ?? 'Chưa có lộ trình')}
                    </p>
                  </div>
                </Card>

                {/* KPI 4: Năng lực & Tiến độ */}
                <Card
                  aria-label="Tổng quan năng lực"
                  className="h-full justify-between gap-2 rounded-2xl border-border bg-[color:var(--learner-surface-card)] px-3.5 py-2.5 shadow-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {hasRealSkillScores ? 'Chỉ số năng lực' : 'Tiến độ gói học'}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="-mt-1 -mr-1.5 rounded-full text-muted-foreground hover:text-foreground"
                      asChild
                    >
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
                    <div className="flex items-baseline gap-0.5">
                      <span className="text-2xl font-bold leading-none tracking-tight text-foreground tabular-nums sm:text-[1.75rem]">
                        {avgPercentDisplay}
                      </span>
                      <span className="text-xs font-medium text-muted-foreground">%</span>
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
                        hoàn thành, bài tập đã nộp, lượt tự luyện AI và ôn thẻ từ). Chọn một ô ngày
                        để xem chi tiết.
                      </InfoTip>
                      <span className="whitespace-nowrap text-xs text-muted-foreground">
                        36 tuần gần nhất
                      </span>
                      {liveLessonState && (
                        <Badge
                          variant="success"
                          data-testid="dashboard-live-lesson-badge"
                          className="gap-1.5 px-2 py-0.5 text-[11px] font-semibold"
                        >
                          <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                          <span>
                            {liveLessonState.phase === 'live' ? 'Đang diễn ra' : 'Phòng học đã mở'}
                          </span>
                        </Badge>
                      )}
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
                          size="sm"
                          className="min-h-11 rounded-full"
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
                    ) : scheduleTabLesson ? (
                      <div className="flex flex-col justify-between gap-3 py-1 sm:flex-row sm:items-center">
                        <div className="flex min-w-0 flex-col gap-1">
                          {liveLessonState && liveLessonState.lesson.id === scheduleTabLesson.id ? (
                            <Badge variant="success" className="w-fit gap-1.5 font-semibold">
                              <span
                                className="size-1.5 rounded-full bg-current"
                                aria-hidden="true"
                              />
                              <span>
                                {liveLessonState.phase === 'live'
                                  ? 'Đang diễn ra'
                                  : 'Phòng học đã mở'}
                              </span>
                            </Badge>
                          ) : (
                            <Badge
                              variant="info"
                              className="w-fit"
                              icon={<IconCalendar size={13} stroke={1.75} aria-hidden="true" />}
                            >
                              Buổi học tiếp theo
                            </Badge>
                          )}
                          <h3 className="text-base font-semibold text-foreground">
                            Tiếng Anh <span className="whitespace-nowrap">1–1</span>
                            {scheduleTabTeacher && ` với ${scheduleTabTeacher}`}
                          </h3>
                          <p className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums sm:text-sm">
                            <IconClock size={15} stroke={1.75} aria-hidden="true" />
                            <span>
                              {dayWithWeekday(scheduleTabLesson.starts_at)} ·{' '}
                              {timeRange(scheduleTabLesson.starts_at, scheduleTabLesson.ends_at)}
                            </span>
                          </p>
                        </div>
                        <div
                          className="flex shrink-0 flex-col items-start justify-center border-t border-border/70 pt-2 sm:items-center sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4 sm:text-center"
                          aria-hidden="true"
                        >
                          <span className="text-2xl font-bold leading-none text-foreground tabular-nums">
                            {dateKey(scheduleTabLesson.starts_at).slice(8)}
                          </span>
                          <span className="mt-1 text-[0.6875rem] font-semibold text-muted-foreground">
                            Tháng {Number(dateKey(scheduleTabLesson.starts_at).slice(5, 7))}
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
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2">
                    <p
                      className="min-w-[min(100%,180px)] flex-1 text-xs leading-snug text-muted-foreground tabular-nums"
                      title={
                        selectedHeatmapCell
                          ? undefined
                          : `${priorityReadout.headline}${priorityReadout.detail ? ` · ${priorityReadout.detail}` : ''}`
                      }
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

                    <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                      {perfTab === 'skills' && (
                        <div
                          className="hidden items-center gap-1.5 text-[11px] text-muted-foreground sm:flex"
                          aria-hidden="true"
                        >
                          <span>Ít</span>
                          <div className="flex items-center gap-1">
                            {HEATMAP_LEVEL_CLASSES.map((cls, idx) => (
                              <span key={idx} className={cn('size-2.5 rounded-[2px]', cls)} />
                            ))}
                          </div>
                          <span>Nhiều</span>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5">
                        {nextLesson && bookingLabel && !onboardingGate && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="min-h-11 rounded-full px-3.5 font-medium"
                            asChild
                          >
                            <Link to={scheduleHref}>{copy.book}</Link>
                          </Button>
                        )}
                        {showBottomPrimaryAction && (
                          <>
                            <Button
                              size="sm"
                              className="min-h-11 rounded-full px-4 font-semibold"
                              asChild
                            >
                              <Link
                                to={scheduleActionHref}
                                {...(liveLessonState
                                  ? {
                                      target: '_blank',
                                      rel: 'noopener noreferrer',
                                      'aria-describedby': classroomNewTabHintId,
                                    }
                                  : {})}
                              >
                                <span>{scheduleActionText}</span>
                                <IconArrowRight
                                  data-icon="inline-end"
                                  stroke={1.85}
                                  aria-hidden="true"
                                />
                              </Link>
                            </Button>
                            {liveLessonState && (
                              <span id={classroomNewTabHintId} className="sr-only">
                                Mở trong tab mới
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </Card>
            </div>

            {perfTab === 'skills' &&
              selectedHeatmapCell &&
              !selectedHeatmapCell.isFuture &&
              selectedHeatmapCell.count > 0 && (
                <HeatmapDayDrilldown
                  enrollmentId={enrollment.id}
                  date={selectedHeatmapCell.date}
                  labelVi={selectedHeatmapCell.labelVi}
                  expectedCount={selectedHeatmapCell.count}
                  role="student"
                  variant="panel"
                  onClose={() => setSelectedHeatmapDate(null)}
                />
              )}

            <DashboardInProgressCard items={studySummary?.in_progress_items} />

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
                        className={cn(SLEEK_TABS_LIST_CLASS, 'inline-flex items-center')}
                      >
                        <button
                          type="button"
                          aria-pressed={trackerMode === 'list'}
                          data-testid="tracker-mode-list"
                          onClick={() => setTrackerMode('list')}
                          className="group relative z-10 inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full bg-transparent px-0.5 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span
                            className={cn(
                              'inline-flex h-7 items-center rounded-full px-2.5 text-xs font-medium transition-colors',
                              trackerMode === 'list'
                                ? 'bg-card font-semibold text-foreground shadow-xs'
                                : 'text-muted-foreground group-hover:text-foreground',
                            )}
                          >
                            Danh sách
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-pressed={trackerMode === 'agenda'}
                          data-testid="tracker-mode-agenda"
                          onClick={() => setTrackerMode('agenda')}
                          className="group relative z-10 inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full bg-transparent px-0.5 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span
                            className={cn(
                              'inline-flex h-7 items-center rounded-full px-2.5 text-xs font-medium transition-colors',
                              trackerMode === 'agenda'
                                ? 'bg-card font-semibold text-foreground shadow-xs'
                                : 'text-muted-foreground group-hover:text-foreground',
                            )}
                          >
                            Lịch gọn
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-expanded={trackerExpanded}
                          data-testid="tracker-expand-btn"
                          onClick={() => setTrackerExpanded((prev) => !prev)}
                          className="group relative z-10 inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full bg-transparent px-0.5 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span
                            className={cn(
                              'inline-flex h-7 items-center rounded-full px-2.5 text-xs font-medium transition-colors',
                              trackerExpanded
                                ? 'bg-card font-semibold text-foreground shadow-xs'
                                : 'text-muted-foreground group-hover:text-foreground',
                            )}
                          >
                            {trackerExpanded ? 'Thu gọn' : 'Mở rộng'}
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="-my-1 max-w-full overflow-x-auto py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      <TabsList
                        className={cn(SLEEK_TABS_LIST_CLASS, 'w-fit flex-nowrap justify-start')}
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
                      <div
                        className="flex flex-col divide-y divide-border/60 pt-1"
                        data-testid="tracker-agenda-view"
                      >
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
                                  className="flex min-h-11 items-center justify-between gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/45 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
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
                                  className="flex min-h-11 items-center justify-between gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/45 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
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
                        {todayData.tasks.length === 0 && allTabExtraHistory.length === 0 ? (
                          <Empty>{emptyTasksCopy(todayData)}</Empty>
                        ) : (
                          <>
                            {todayData.tasks.length > 0 && (
                              <TrackerAssignmentList
                                assignments={todayData.tasks}
                                enrollment={enrollment}
                                linkKind="pending"
                                showSkill
                              />
                            )}
                            {allTabExtraHistory.length > 0 && (
                              <TrackerAssignmentList
                                assignments={allTabExtraHistory}
                                enrollment={enrollment}
                                linkKind="history"
                                showSkill
                              />
                            )}
                          </>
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

                {/* Bottom Sắp tới hairline footer */}
                <div className="flex flex-col gap-1.5 border-t border-border/70 pt-2">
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
                      className="inline-flex min-h-11 items-center gap-1 rounded-md px-1.5 text-xs font-semibold text-primary transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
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
                    <div className="grid grid-cols-1 gap-1 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-border/70">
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
                            className="group flex min-h-11 min-w-0 flex-col justify-center gap-0.5 rounded-md transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <span className="truncate text-xs font-semibold text-foreground tabular-nums group-hover:underline">
                              {item.headline}
                            </span>
                            <span className="truncate text-[11px] text-muted-foreground">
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

            <DashboardActivity14dCard
              entries={studySummary?.daily_activity_14d}
              asOfDate={studySummary?.as_of_date ?? dateKey()}
            />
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
    </div>
  );
}
