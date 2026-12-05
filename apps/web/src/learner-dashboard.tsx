import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconArrowRight,
  IconArrowUpRight,
  IconCalendar,
  IconChartBar,
  IconCheck,
  IconChevronDown,
  IconClipboardText,
  IconClock,
  IconMap2,
  IconMessageChatbot,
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
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Empty, LoadState, Notice } from './ui';
import {
  LearnerAsidePortal,
  LearnerCoachComposer,
  LearnerCoachInlineReplies,
  LearnerTourTriggerButton,
  useLearnerAside,
  useLearnerCoachChat,
} from './components/shell/learner-fleet-aside';
import { buildContextualPrompts } from './components/shell/learner-coach-engine';
import {
  LearnerDashboardInsightsView,
  LearnerDashboardThroughputView,
} from './learner-dashboard-analytics';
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

interface DotMatrixColumn {
  key: string;
  label: string;
  shortLabel: string;
  ratio: number;
  readout: string;
  detail: string;
  highlight?: boolean | undefined;
}

const DOT_ROWS = 12;
const DOT_SUB_COLS = 3;
const SKILL_KEYS = ['listening', 'speaking', 'reading', 'writing'] as const;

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

function DotMatrixPerformanceChart({
  columns,
  selectedKey,
  onSelect,
}: {
  columns: readonly DotMatrixColumn[];
  selectedKey: string;
  onSelect: (key: string) => void;
}) {
  const colStep = 84;
  const dotSpacing = 12;
  const topOffset = 10;
  const leftStart = 24;
  const width = leftStart * 2 + (columns.length - 1) * colStep + (DOT_SUB_COLS - 1) * dotSpacing;
  const height = topOffset + DOT_ROWS * dotSpacing + 8;

  return (
    <figure className="m-0 flex flex-col gap-2">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-20 w-full select-none"
        aria-hidden="true"
      >
        {columns.map((column, colIdx) => {
          const baseX = leftStart + colIdx * colStep;
          const isSelected = column.key === selectedKey;
          const filledRows = Math.max(
            column.ratio > 0 ? 1 : 0,
            Math.round(Math.max(0, Math.min(1, column.ratio)) * DOT_ROWS),
          );
          return (
            <g key={column.key}>
              {Array.from({ length: DOT_ROWS }, (_, rowFromTop) => {
                const rowFromBottom = DOT_ROWS - 1 - rowFromTop;
                const isFilled = rowFromBottom < filledRows;
                let fill = 'var(--learner-dot-inactive)';
                if (isFilled) {
                  if (!isSelected) {
                    fill = 'var(--learner-dot-muted)';
                  } else if (rowFromBottom === 0) {
                    fill = 'var(--learner-dot-coral)';
                  } else if (rowFromBottom <= Math.max(3, Math.floor(filledRows * 0.5))) {
                    fill = 'var(--learner-dot-teal)';
                  } else {
                    fill = 'var(--learner-dot-gold)';
                  }
                }
                return Array.from({ length: DOT_SUB_COLS }, (__, subCol) => (
                  <circle
                    key={`${rowFromTop}-${subCol}`}
                    cx={baseX + subCol * dotSpacing}
                    cy={topOffset + rowFromTop * dotSpacing}
                    r={isSelected && isFilled ? 3.8 : 3.2}
                    fill={fill}
                  />
                ));
              })}
            </g>
          );
        })}
      </svg>

      <figcaption className="sr-only">
        Biểu đồ hiệu suất học tập:{' '}
        {columns.map((column) => `${column.label} (${column.readout})`).join('; ')}.
      </figcaption>

      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
        {columns.map((column) => {
          const isSelected = column.key === selectedKey;
          return (
            <button
              key={column.key}
              type="button"
              onClick={() => onSelect(column.key)}
              aria-pressed={isSelected}
              className={cn(
                'inline-flex min-h-11 items-center justify-center rounded-full px-2 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                isSelected
                  ? 'border border-foreground/20 bg-card text-foreground shadow-xs'
                  : 'border border-transparent bg-muted/80 text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <span className="truncate">{column.shortLabel}</span>
            </button>
          );
        })}
      </div>
    </figure>
  );
}

function ThresholdSparkChart({
  values,
  targetRatio,
  targetLabel,
  summaryText,
}: {
  values: readonly { label: string; ratio: number; formatted: string }[];
  targetRatio: number | null;
  targetLabel?: string | undefined;
  summaryText: string;
}) {
  if (values.length < 2) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
        Chưa đủ điểm để vẽ xu hướng{targetLabel ? ` (${targetLabel})` : ''}.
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

function ActivityRow({
  to,
  className,
  icon,
  iconTone = 'muted',
  title,
  badge,
  subtitle,
}: {
  to: string;
  className: string;
  icon: ReactNode;
  iconTone?: 'muted' | 'success';
  title: string;
  badge?: ReactNode;
  subtitle: string;
}) {
  return (
    <Link
      className={cn(
        'group flex min-h-16 items-center justify-between gap-3 rounded-[10px] p-4 transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
      to={to}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-[6px]',
            iconTone === 'success'
              ? 'bg-status-success-bg text-status-success-fg'
              : 'bg-muted text-foreground',
          )}
        >
          {icon}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="truncate text-[14px] leading-[16px] font-medium text-foreground">
              {title}
            </strong>
            {badge}
          </div>
          <p className="truncate text-[13px] leading-[16px] font-medium text-muted-foreground tabular-nums">
            {subtitle}
          </p>
        </div>
      </div>
      <span
        className="flex size-9 shrink-0 items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors group-hover:border-foreground/20 group-hover:bg-muted group-hover:text-foreground"
        aria-hidden="true"
      >
        <IconArrowUpRight size={16} stroke={1.75} />
      </span>
    </Link>
  );
}

function PendingAssignmentList({
  tasks,
  enrollment,
  expandedId,
  onToggleExpand,
  showSkill = true,
}: {
  tasks: readonly Assignment[];
  enrollment: Enrollment;
  expandedId: string | null;
  onToggleExpand: (id: string) => void;
  showSkill?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      {tasks.map((assignment) => {
        const { label, urgent } = assignmentBadgeInfo(assignment);
        const detailHref = buildWithEnrollment('/student/bai-tap/' + assignment.id, enrollment);
        const skillCode = assignment.focus_skill ?? 'speaking';
        const skillLabel = assignment.focus_skill ? skillNames[assignment.focus_skill] : 'Bài tập';
        const practiceHref =
          buildWithEnrollment('/student/tu-luyen', enrollment) +
          '&ky-nang=' +
          encodeURIComponent(skillCode);
        const isExpanded = expandedId === 'task:' + assignment.id;
        return (
          <div key={assignment.id} className="fleet-row-wrap flex flex-col gap-2.5">
            <div className="fleet-tracker-row">
              <div className="fleet-route-cell">
                <div className="fleet-route-dots" aria-hidden="true">
                  <span
                    className={cn(
                      'fleet-dot-solid',
                      (urgent || assignment.submission_state === 'revision_requested') && 'warn',
                    )}
                  />
                  <span className="fleet-dot-stem" />
                  <span className="fleet-dot-hollow" />
                </div>
                <div className="min-w-0 flex-1">
                  <Link
                    to={detailHref}
                    className="task-link group inline-flex min-h-11 max-w-full flex-col items-start justify-center gap-2 rounded-[6px] py-0.5 text-[14px] leading-[16px] font-medium focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="max-w-full truncate text-[14px] leading-[16px] font-medium text-foreground group-hover:underline">
                      {assignment.title}
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5">
                      {showSkill && assignment.focus_skill && (
                        <span className="text-[13px] leading-[16px] font-medium text-muted-foreground">
                          {skillNames[assignment.focus_skill]}
                        </span>
                      )}
                      <Badge
                        variant={urgent ? 'destructive' : 'warning'}
                        className={cn('pill', urgent ? 'danger' : 'pending')}
                        icon={
                          urgent ? (
                            <IconAlertCircle size={13} stroke={2} aria-hidden="true" />
                          ) : (
                            <IconAlertTriangle size={13} stroke={2} aria-hidden="true" />
                          )
                        }
                      >
                        {label}
                      </Badge>
                    </span>
                  </Link>
                </div>
              </div>

              <div className="flex flex-col gap-2 text-[13px] leading-[16px] font-medium">
                <div className="text-[14px] leading-[16px] font-medium text-foreground">
                  {skillLabel}
                </div>
                <div className="text-muted-foreground">{enrollment.course_title_snapshot}</div>
              </div>

              <div className="flex flex-col gap-2 text-[13px] leading-[16px] font-medium tabular-nums">
                <div className="text-[14px] leading-[16px] font-medium text-foreground">
                  {assignmentDeadline(assignment)}
                </div>
                <div className="text-muted-foreground">Nhiệm vụ</div>
              </div>

              <div className="text-[13px] leading-[16px] font-medium text-learner-teal tabular-nums">
                {assignment.submission_state === 'revision_requested' ? 'Cần sửa' : 'Cần làm'}
              </div>

              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  className="fleet-circle-btn"
                  aria-expanded={isExpanded}
                  aria-label={'Xem chi tiết ' + assignment.title}
                  onClick={() => onToggleExpand('task:' + assignment.id)}
                >
                  <IconChevronDown
                    size={16}
                    stroke={1.8}
                    className={cn('transition-transform', isExpanded && 'rotate-180')}
                    aria-hidden="true"
                  />
                </button>
                <Link
                  to={detailHref}
                  className="fleet-circle-btn"
                  aria-label={'Mở bài ' + assignment.title}
                >
                  <IconArrowUpRight size={16} stroke={1.8} aria-hidden="true" />
                </Link>
              </div>
            </div>

            {isExpanded && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-xs text-muted-foreground">
                <span className="min-w-0 flex-1">
                  {assignment.instructions || assignmentDeadline(assignment)}
                </span>
                <Button size="sm" className="learner-btn-yellow min-h-11 px-4 text-xs" asChild>
                  <Link to={practiceHref}>Mở Tự luyện {skillLabel}</Link>
                </Button>
              </div>
            )}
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
  expandedId,
  onToggleExpand,
  showBadge = false,
}: {
  lessons: readonly Lesson[];
  teacherNames?: ReadonlyMap<string, string> | undefined;
  enrollment: Enrollment;
  expandedId: string | null;
  onToggleExpand: (id: string) => void;
  showBadge?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      {lessons.map((lesson) => {
        const lessonTeacher = teacherNames?.get(lesson.teacher_id);
        const lessonTitle = `Tiếng Anh 1–1${lessonTeacher ? ` với ${lessonTeacher}` : ''}`;
        const detailHref = buildWithEnrollment('/student/lich-hoc/' + lesson.id, enrollment);
        const practiceHref = buildWithEnrollment('/student/tu-luyen', enrollment);
        const isExpanded = expandedId === 'lesson:' + lesson.id;
        return (
          <div key={lesson.id} className="fleet-row-wrap flex flex-col gap-2.5">
            <div className="fleet-tracker-row">
              <div className="fleet-route-cell">
                <div className="fleet-route-dots" aria-hidden="true">
                  <span className="fleet-dot-solid" />
                  <span className="fleet-dot-stem" />
                  <span className="fleet-dot-hollow" />
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <Link
                    to={detailHref}
                    className="lesson-tracker-link inline-flex min-h-11 max-w-full items-center text-[14px] leading-[16px] font-medium text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="truncate">{lessonTitle}</span>
                  </Link>
                  {showBadge && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="success">Đã đặt</Badge>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-2 text-[13px] leading-[16px] font-medium">
                <div className="text-[14px] leading-[16px] font-medium text-foreground">
                  Buổi học 1–1
                </div>
                <div className="text-muted-foreground">
                  {lessonTeacher || 'Giáo viên phụ trách'}
                </div>
              </div>

              <div className="flex flex-col gap-2 text-[13px] leading-[16px] font-medium tabular-nums">
                <div className="text-[14px] leading-[16px] font-medium text-foreground">
                  {dayWithWeekday(lesson.starts_at)}
                </div>
                <div className="text-muted-foreground">
                  {timeRange(lesson.starts_at, lesson.ends_at)}
                </div>
              </div>

              <div className="text-[13px] leading-[16px] font-medium text-learner-teal">
                Đã giữ chỗ
              </div>

              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  className="fleet-circle-btn"
                  aria-expanded={isExpanded}
                  aria-label={'Xem chi tiết ' + lessonTitle}
                  onClick={() => onToggleExpand('lesson:' + lesson.id)}
                >
                  <IconChevronDown
                    size={16}
                    stroke={1.8}
                    className={cn('transition-transform', isExpanded && 'rotate-180')}
                    aria-hidden="true"
                  />
                </button>
                <Link
                  to={detailHref}
                  className="fleet-circle-btn"
                  aria-label={'Mở buổi học ' + lessonTitle}
                >
                  <IconArrowUpRight size={16} stroke={1.8} aria-hidden="true" />
                </Link>
              </div>
            </div>

            {isExpanded && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-xs text-muted-foreground">
                <span>
                  Buổi học {dayWithWeekday(lesson.starts_at)} ·{' '}
                  {timeRange(lesson.starts_at, lesson.ends_at)}
                </span>
                <Button size="sm" className="learner-btn-yellow min-h-11 px-4 text-xs" asChild>
                  <Link to={practiceHref}>Mở Tự luyện AI</Link>
                </Button>
              </div>
            )}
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
  const [selectedMetricKey, setSelectedMetricKey] = useState<string>('speaking');
  const [expandedTrackerId, setExpandedTrackerId] = useState<string | null>(null);
  const [coachDraft, setCoachDraft] = useState('');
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

  // Performance Dot-Matrix 6 columns from real data
  const weakestSkillCode = recs?.weakest_skills?.[0]?.skill;
  const creditsReadout =
    totalPackageCredits > 0
      ? `Đã học ${consumedCredits}/${totalPackageCredits} buổi`
      : 'Chưa có gói buổi học';

  const performanceColumns: DotMatrixColumn[] = hasRealSkillScores
    ? [
        ...SKILL_KEYS.map((skill) => {
          const entry = progress?.skills?.find((row) => row.skill === skill);
          const latestScore = entry?.latest;
          const ratio = latestScore != null ? (latestScore - scale.scale_min) / scaleSpan : 0;
          const readout =
            latestScore != null ? formatScoreWithUnit(latestScore, scale) : 'Chưa có điểm';
          const deltaText =
            entry?.delta != null && entry.delta !== 0
              ? ` · ${formatDeltaWithUnit(entry.delta, scale)}`
              : '';
          return {
            key: skill,
            label: skillNames[skill],
            shortLabel: skillNames[skill],
            ratio,
            readout: `${skillNames[skill]}: ${readout}${deltaText}`,
            detail: skill === weakestSkillCode ? 'Ưu tiên cải thiện' : '',
            highlight: skill === weakestSkillCode,
          };
        }),
        {
          key: 'lessons',
          label: 'Buổi học',
          shortLabel: 'Buổi',
          ratio: totalPackageCredits > 0 ? consumedCredits / totalPackageCredits : 0,
          readout: creditsReadout,
          detail:
            totalPackageCredits > 0
              ? `${reservedCredits} giữ chỗ · ${availableCredits} còn lại`
              : '',
        },
        {
          key: 'assignments',
          label: 'Bài tập',
          shortLabel: 'Bài tập',
          ratio:
            todayData.assignments.length > 0
              ? (submittedAssignments.length + reviewedAssignments.length) /
                todayData.assignments.length
              : 0,
          readout: `Đã nộp ${submittedAssignments.length + reviewedAssignments.length}/${todayData.assignments.length} bài`,
          detail: todayData.tasks.length > 0 ? `${todayData.tasks.length} cần làm` : '',
        },
      ]
    : [
        {
          key: 'completed',
          label: 'Đã học',
          shortLabel: 'Đã học',
          ratio: totalPackageCredits > 0 ? consumedCredits / totalPackageCredits : 0,
          readout: `${consumedCredits} buổi xong`,
          detail:
            totalPackageCredits > 0 ? `Gói ${totalPackageCredits} buổi` : 'Chưa có gói buổi học',
        },
        {
          key: 'reserved',
          label: 'Giữ chỗ',
          shortLabel: 'Giữ chỗ',
          ratio: totalPackageCredits > 0 ? reservedCredits / totalPackageCredits : 0,
          readout: `${reservedCredits} buổi giữ chỗ`,
          detail: '',
        },
        {
          key: 'available',
          label: 'Còn lại',
          shortLabel: 'Còn lại',
          ratio: totalPackageCredits > 0 ? availableCredits / totalPackageCredits : 0,
          readout: `${availableCredits} buổi còn lại`,
          detail: '',
          highlight: true,
        },
        {
          key: 'assigned',
          label: 'Đã giao',
          shortLabel: 'Đã giao',
          ratio: todayData.assignments.length > 0 ? 1 : 0,
          readout: `${todayData.assignments.length} bài đã giao`,
          detail: '',
        },
        {
          key: 'submitted',
          label: 'Chờ chấm',
          shortLabel: 'Chờ chấm',
          ratio:
            todayData.assignments.length > 0
              ? submittedAssignments.length / todayData.assignments.length
              : 0,
          readout: `${submittedAssignments.length} bài chờ chấm`,
          detail: '',
        },
        {
          key: 'reviewed',
          label: 'Đã chấm',
          shortLabel: 'Đã chấm',
          ratio:
            todayData.assignments.length > 0
              ? reviewedAssignments.length / todayData.assignments.length
              : 0,
          readout: `${reviewedAssignments.length} bài đã chấm`,
          detail: '',
        },
      ];

  const activeColumn =
    performanceColumns.find((col) => col.key === selectedMetricKey) ??
    performanceColumns.find((col) => col.highlight) ??
    performanceColumns[0];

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

  const thresholdSummary =
    thresholdPoints.length >= 2
      ? `Biểu đồ điểm các kỹ năng${targetLabel ? ` so với ${targetLabel}` : ''}: ${thresholdPoints
          .map((pt) => `${pt.label} ${pt.formatted}`)
          .join(', ')}.`
      : targetLabel
        ? `Chưa có đủ điểm đánh giá để so sánh với ${targetLabel}.`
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
            {/* Top Row: 2x2 KPI Grid + Performance Dot-Matrix Card */}
            <div className="grid grid-cols-1 items-stretch gap-2.5 lg:grid-cols-[minmax(0,384px)_minmax(0,1fr)]">
              {/* 2x2 KPI Bento Cards */}
              <div className="grid grid-cols-1 items-stretch gap-2.5 min-[480px]:grid-cols-2">
                {/* KPI 1: Số buổi học (preserves role="region" + .balance-main dd selector + unique link "Học phí & hoàn buổi") */}
                <Card
                  aria-label="Số buổi học"
                  className="balance h-full justify-between gap-1.5 rounded-2xl bg-[color:var(--learner-surface-card)] px-3.5 py-2.5 shadow-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-learner-accent-soft text-primary">
                      <IconWallet size={18} stroke={1.75} aria-hidden="true" />
                    </span>
                    <Button variant="outline" size="icon" className="rounded-full" asChild>
                      <Link
                        to={billingHref}
                        aria-label="Học phí & hoàn buổi"
                        title="Học phí & hoàn buổi"
                      >
                        <IconArrowUpRight stroke={1.75} aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-muted-foreground">Số buổi học</span>
                    <div className="flex items-end justify-between gap-2">
                      <dl className="m-0">
                        <div className="balance-main flex flex-col-reverse gap-0.5">
                          <dt className="text-[0.6875rem] whitespace-nowrap text-muted-foreground">
                            Buổi còn lại
                          </dt>
                          <dd className="text-3xl font-bold leading-none tracking-tight text-foreground tabular-nums">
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
                  className="h-full justify-between gap-1.5 rounded-2xl border-learner-highlight-border bg-learner-highlight px-3.5 py-2.5 text-learner-highlight-foreground shadow-[0_6px_16px_-4px_rgb(180_83_9_/_0.18),0_2px_4px_-1px_rgb(28_25_23_/_0.05)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-card text-learner-highlight-accent shadow-xs">
                      <IconClipboardText size={18} stroke={1.75} aria-hidden="true" />
                    </span>
                    <Button
                      variant="outline"
                      size="icon"
                      className="rounded-full border-transparent bg-card text-learner-highlight-foreground shadow-xs hover:bg-card/90 focus-visible:ring-offset-learner-highlight"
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
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-semibold text-learner-highlight-muted">
                      Bài tập cần làm
                    </span>
                    <div className="flex items-end justify-between gap-2">
                      <div className="flex items-baseline gap-1">
                        <span className="text-3xl font-bold leading-none tracking-tight tabular-nums">
                          {todayData.tasks.length}
                        </span>
                        <span className="text-xs font-semibold text-learner-highlight-muted">
                          bài
                        </span>
                      </div>
                      <AssignmentStatusBars
                        overdue={overdueTaskCount}
                        pending={todayData.tasks.length}
                        submitted={submittedAssignments.length}
                        reviewed={reviewedAssignments.length}
                      />
                    </div>
                    <p className="truncate text-[0.6875rem] font-medium text-learner-highlight-muted">
                      {overdueTaskCount > 0
                        ? `${overdueTaskCount} quá hạn`
                        : todayData.tasks.length > 0
                          ? 'Sắp tới hạn'
                          : 'Đã xong'}
                    </p>
                  </div>
                </Card>

                {/* KPI 3: Lộ trình học */}
                <Card
                  aria-label="Lộ trình học"
                  className="h-full justify-between gap-1.5 rounded-2xl bg-[color:var(--learner-surface-card)] px-3.5 py-2.5 shadow-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-learner-teal-soft text-learner-teal">
                      <IconMap2 size={18} stroke={1.75} aria-hidden="true" />
                    </span>
                    <Button variant="outline" size="icon" className="rounded-full" asChild>
                      <Link
                        to={buildWithEnrollment('/student/lo-trinh', enrollment)}
                        aria-label="Mở lộ trình học"
                        title="Mở lộ trình học"
                      >
                        <IconArrowUpRight stroke={1.75} aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-muted-foreground">Lộ trình học</span>
                    <div className="flex items-end justify-between gap-2">
                      <div className="flex items-baseline gap-1">
                        <span className="text-3xl font-bold leading-none tracking-tight text-foreground tabular-nums">
                          {todayData.plan ? todayData.plan.items.length : 0}
                        </span>
                        <span className="text-xs font-medium whitespace-nowrap text-muted-foreground">
                          mục tiêu
                        </span>
                      </div>
                      <PlanTargetsBar plan={todayData.plan} scale={scale} />
                    </div>
                    <p className="truncate text-[0.6875rem] text-muted-foreground">
                      {todayData.plan ? todayData.plan.goal : 'Chưa có lộ trình'}
                    </p>
                  </div>
                </Card>

                {/* KPI 4: Năng lực & Tiến độ */}
                <Card
                  aria-label="Tổng quan năng lực"
                  className="h-full justify-between gap-1.5 rounded-2xl bg-[color:var(--learner-surface-card)] px-3.5 py-2.5 shadow-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-learner-coral-soft text-learner-coral">
                      <IconChartBar size={18} stroke={1.75} aria-hidden="true" />
                    </span>
                    <Button variant="outline" size="icon" className="rounded-full" asChild>
                      <Link
                        to={buildWithEnrollment('/student/nang-luc', enrollment)}
                        aria-label="Hồ sơ năng lực"
                        title="Hồ sơ năng lực"
                      >
                        <IconArrowUpRight stroke={1.75} aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {hasRealSkillScores ? 'Chỉ số năng lực' : 'Tiến độ gói học'}
                    </span>
                    <div className="flex items-end justify-between gap-2">
                      <div className="flex items-baseline gap-0.5">
                        <span className="text-3xl font-bold leading-none tracking-tight text-foreground tabular-nums">
                          {avgPercentDisplay}
                        </span>
                        <span className="text-xs font-medium text-muted-foreground">%</span>
                      </div>
                      <SegmentedMeterGraphic ratio={avgLatestRatio} />
                    </div>
                    <p className="truncate text-[0.6875rem] text-muted-foreground">
                      {dueReviewCount > 0
                        ? `${dueReviewCount} thẻ đến hạn`
                        : `${progress?.lessons?.completed ?? consumedCredits} buổi xong`}
                    </p>
                  </div>
                </Card>
              </div>

              {/* Right Large Dot-Matrix Performance & Next Lesson Card */}
              <Card
                aria-label="Hiệu suất học tập"
                className="h-full justify-between gap-2 rounded-2xl bg-[color:var(--learner-surface-card)] px-3.5 py-2.5 shadow-none"
              >
                <Tabs
                  value={perfTab}
                  onValueChange={(value) => setPerfTab(value as 'skills' | 'schedule')}
                  className="flex flex-1 flex-col justify-between gap-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold tracking-tight text-foreground">
                        Hiệu suất học tập
                      </h2>
                      {hasRealSkillScores && (
                        <span className="rounded-md bg-muted px-2 py-0.5 text-[0.6875rem] font-medium text-muted-foreground tabular-nums">
                          {scale.scale_max === 9
                            ? 'IELTS 0–9'
                            : `${scale.scale_min}–${scale.scale_max}`}
                        </span>
                      )}
                    </div>
                    <TabsList aria-label="Chế độ xem hiệu suất">
                      <TabsTrigger value="skills">Kỹ năng</TabsTrigger>
                      <TabsTrigger value="schedule">Lịch 1–1</TabsTrigger>
                    </TabsList>
                  </div>

                  <TabsContent value="skills" className="flex flex-col justify-between gap-2">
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
                          onClick={progressLoad.reload}
                        >
                          <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                          <span>Tải lại dữ liệu năng lực</span>
                        </Button>
                      </div>
                    )}
                    <DotMatrixPerformanceChart
                      columns={performanceColumns}
                      selectedKey={activeColumn?.key ?? ''}
                      onSelect={setSelectedMetricKey}
                    />
                    {activeColumn && (
                      <p className="text-xs text-muted-foreground" aria-live="polite">
                        <strong className="font-semibold text-foreground">
                          {activeColumn.readout}
                        </strong>
                        {activeColumn.detail ? ` · ${activeColumn.detail}` : null}
                      </p>
                    )}
                  </TabsContent>

                  <TabsContent value="schedule" className="flex flex-col justify-center py-2">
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
                      <div className="flex flex-col justify-between gap-4 rounded-2xl bg-muted/60 p-4 sm:flex-row sm:items-center">
                        <div className="flex min-w-0 flex-col gap-1.5">
                          <Badge
                            variant="info"
                            className="w-fit"
                            icon={<IconCalendar size={14} stroke={1.75} aria-hidden="true" />}
                          >
                            Buổi học tiếp theo
                          </Badge>
                          <h3 className="text-lg font-semibold text-foreground">
                            Tiếng Anh <span className="whitespace-nowrap">1–1</span>
                            {nextTeacher && ` với ${nextTeacher}`}
                          </h3>
                          <p className="flex items-center gap-1.5 text-sm text-muted-foreground tabular-nums">
                            <IconClock size={16} stroke={1.75} aria-hidden="true" />
                            <span>
                              {dayWithWeekday(nextLesson.starts_at)} ·{' '}
                              {timeRange(nextLesson.starts_at, nextLesson.ends_at)}
                            </span>
                          </p>
                        </div>
                        <div
                          className="flex shrink-0 flex-col items-center justify-center rounded-xl border border-border bg-card px-5 py-3 text-center"
                          aria-hidden="true"
                        >
                          <span className="text-3xl font-bold leading-none text-foreground tabular-nums">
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

                {/* Bottom status strip always visible so lesson status & retry are immediately reachable */}
                {!(perfTab === 'schedule' && upcoming.result.state === 'error') && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-2.5">
                    {upcoming.result.state === 'error' ? (
                      <div className="w-full">
                        <LoadState
                          message={'Không tải được buổi học sắp tới. ' + upcoming.result.message}
                          retry={upcoming.reload}
                        />
                      </div>
                    ) : upcoming.result.state === 'loading' ? (
                      <Skeleton className="h-5 w-56" />
                    ) : (
                      <>
                        <div className="flex min-w-[200px] flex-1 items-center gap-2 text-xs text-muted-foreground sm:text-sm">
                          <IconCalendar
                            size={16}
                            stroke={1.75}
                            className="shrink-0"
                            aria-hidden="true"
                          />
                          {nextLesson ? (
                            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                              <span className="font-medium text-foreground">
                                {dayWithWeekday(nextLesson.starts_at)}
                              </span>
                              <span>{timeRange(nextLesson.starts_at, nextLesson.ends_at)}</span>
                              {nextTeacher && <span className="truncate">{nextTeacher}</span>}
                            </span>
                          ) : (
                            <span className="truncate">Bạn chưa có buổi học sắp tới.</span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {nextLesson && bookingLabel && !onboardingGate && (
                            <Button variant="outline" size="sm" className="rounded-full" asChild>
                              <Link to={scheduleHref}>{copy.book}</Link>
                            </Button>
                          )}
                          {showBottomPrimaryAction && (
                            <Button size="sm" className="rounded-full" asChild>
                              <Link to={scheduleActionHref}>
                                <span>{scheduleActionText}</span>
                                <IconArrowRight
                                  data-icon="inline-end"
                                  stroke={1.75}
                                  aria-hidden="true"
                                />
                              </Link>
                            </Button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </Card>
            </div>

            {/* Bottom Row: Activity Tracker + Daily Study Plan side-by-side on desktop */}
            <div className="grid grid-cols-1 items-start gap-2.5 lg:grid-cols-12">
              <Card
                aria-label="Theo dõi học tập"
                className="gap-2 rounded-2xl bg-[color:var(--learner-surface-card)] px-3.5 py-3 shadow-none lg:col-span-7"
              >
                <Tabs
                  value={trackerTab}
                  onValueChange={(value) =>
                    setTrackerTab(value as 'all' | 'pending' | 'lessons' | 'submitted' | 'reviewed')
                  }
                >
                  <div className="flex flex-col gap-2 border-b border-border pb-2">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold tracking-tight text-foreground">
                          Theo dõi học tập
                        </h2>
                        {todayData.tasks.length > 0 && (
                          <Badge variant="warning">{todayData.tasks.length} cần làm</Badge>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <div
                          role="group"
                          aria-label="Kiểu hiển thị theo dõi"
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/50 p-0.5"
                        >
                          <button
                            type="button"
                            aria-pressed={trackerMode === 'list'}
                            data-testid="tracker-mode-list"
                            onClick={() => setTrackerMode('list')}
                            className={cn(
                              'min-h-11 cursor-pointer rounded-full px-3 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                              trackerMode === 'list'
                                ? 'bg-card text-foreground shadow-xs'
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
                              'min-h-11 cursor-pointer rounded-full px-3 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                              trackerMode === 'agenda'
                                ? 'bg-card text-foreground shadow-xs'
                                : 'text-muted-foreground hover:text-foreground',
                            )}
                          >
                            Lịch gọn
                          </button>
                        </div>
                        <button
                          type="button"
                          aria-expanded={trackerExpanded}
                          data-testid="tracker-expand-btn"
                          onClick={() => setTrackerExpanded((prev) => !prev)}
                          className="min-h-11 cursor-pointer rounded-full border border-border bg-card px-3.5 text-xs font-medium text-foreground transition-colors duration-150 hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {trackerExpanded ? 'Thu gọn' : 'Mở rộng'}
                        </button>
                      </div>
                    </div>
                    <div className="max-w-full overflow-x-auto">
                      <TabsList
                        className="h-auto w-full flex-wrap justify-start rounded-2xl sm:w-fit sm:flex-nowrap sm:justify-start sm:rounded-full"
                        aria-label="Lọc hoạt động học tập"
                      >
                        <TabsTrigger value="all">Tất cả</TabsTrigger>
                        <TabsTrigger value="pending">Cần làm</TabsTrigger>
                        <TabsTrigger value="lessons">Lịch học</TabsTrigger>
                        <TabsTrigger value="submitted">Chờ chấm</TabsTrigger>
                        <TabsTrigger value="reviewed">Đã chấm</TabsTrigger>
                      </TabsList>
                    </div>
                  </div>

                  {trackerMode === 'agenda' ? (
                    <div className="flex flex-col gap-2 pt-2" data-testid="tracker-agenda-view">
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
                                className="flex min-h-11 items-center justify-between gap-3 rounded-[10px] border border-border bg-card p-4 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <div className="flex min-w-0 flex-col gap-2">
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
                                to={buildWithEnrollment('/student/bai-tap/' + task.id, enrollment)}
                                className="flex min-h-11 items-center justify-between gap-3 rounded-[10px] border border-border bg-card p-4 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <div className="flex min-w-0 flex-col gap-2">
                                  <span className="block truncate text-[14px] leading-[16px] font-medium text-foreground">
                                    {task.title}
                                  </span>
                                  <span className="text-[13px] leading-[16px] font-medium text-muted-foreground">
                                    {assignmentDeadline(task)}
                                  </span>
                                </div>
                                <Badge
                                  variant={assignmentBadgeInfo(task).urgent ? 'warning' : 'outline'}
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
                  ) : (
                    <>
                      <TabsContent value="all" className="flex flex-col gap-3 pt-2">
                        {todayData.tasks.length > 0 ? (
                          <PendingAssignmentList
                            tasks={todayData.tasks}
                            enrollment={enrollment}
                            expandedId={expandedTrackerId}
                            onToggleExpand={(id) =>
                              setExpandedTrackerId((prev) => (prev === id ? null : id))
                            }
                            showSkill
                          />
                        ) : (
                          <Empty>{emptyTasksCopy(todayData)}</Empty>
                        )}

                        {upcomingLessons.length > 0 && (
                          <div className="border-t border-border pt-2">
                            <UpcomingLessonList
                              lessons={
                                trackerExpanded ? upcomingLessons : upcomingLessons.slice(0, 3)
                              }
                              teacherNames={teacherNames}
                              enrollment={enrollment}
                              expandedId={expandedTrackerId}
                              onToggleExpand={(id) =>
                                setExpandedTrackerId((prev) => (prev === id ? null : id))
                              }
                              showBadge
                            />
                          </div>
                        )}
                      </TabsContent>

                      <TabsContent value="pending" className="pt-2">
                        {todayData.tasks.length > 0 ? (
                          <PendingAssignmentList
                            tasks={todayData.tasks}
                            enrollment={enrollment}
                            expandedId={expandedTrackerId}
                            onToggleExpand={(id) =>
                              setExpandedTrackerId((prev) => (prev === id ? null : id))
                            }
                            showSkill={false}
                          />
                        ) : (
                          <Empty>{emptyTasksCopy(todayData)}</Empty>
                        )}
                      </TabsContent>

                      <TabsContent value="lessons" className="pt-2">
                        {upcoming.result.state === 'loading' ? (
                          <div className="flex flex-col gap-3">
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
                            expandedId={expandedTrackerId}
                            onToggleExpand={(id) =>
                              setExpandedTrackerId((prev) => (prev === id ? null : id))
                            }
                          />
                        ) : (
                          <Empty>Bạn chưa có buổi học sắp tới.</Empty>
                        )}
                      </TabsContent>

                      <TabsContent value="submitted" className="pt-2">
                        {submittedAssignments.length > 0 ? (
                          <div className="divide-y divide-border/70">
                            {submittedAssignments.map((assignment) => (
                              <ActivityRow
                                key={assignment.id}
                                to={buildWithEnrollment(
                                  '/student/bai-tap/' + assignment.id,
                                  enrollment,
                                )}
                                className="assignment-history-link"
                                icon={<IconClock size={18} stroke={1.75} aria-hidden="true" />}
                                title={assignment.title}
                                badge={<Badge variant="secondary">Chờ chấm</Badge>}
                                subtitle={assignmentDeadline(assignment)}
                              />
                            ))}
                          </div>
                        ) : (
                          <Empty>Không có bài tập đang chờ chấm.</Empty>
                        )}
                      </TabsContent>

                      <TabsContent value="reviewed" className="pt-2">
                        {reviewedAssignments.length > 0 ? (
                          <div className="divide-y divide-border/70">
                            {reviewedAssignments.map((assignment) => (
                              <ActivityRow
                                key={assignment.id}
                                to={buildWithEnrollment(
                                  '/student/bai-tap/' + assignment.id,
                                  enrollment,
                                )}
                                className="assignment-history-link"
                                icon={<IconCheck size={18} stroke={1.75} aria-hidden="true" />}
                                iconTone="success"
                                title={assignment.title}
                                badge={<Badge variant="success">Đã chấm</Badge>}
                                subtitle="Xem điểm và nhận xét chi tiết"
                              />
                            ))}
                          </div>
                        ) : (
                          <Empty>Chưa có bài tập nào được chấm.</Empty>
                        )}
                      </TabsContent>
                    </>
                  )}
                </Tabs>
              </Card>
              <div className="min-w-0 lg:col-span-5">
                <StudentDailyPlan enrollment={enrollment} summaryLoad={studySummaryLoad} />
              </div>
            </div>
          </>
        )}

        {dashboardView !== 'overview' && (
          <StudentDailyPlan enrollment={enrollment} summaryLoad={studySummaryLoad} />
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
                      : `${avgPercentDisplay}%`}
                  </Badge>
                </div>
                <ThresholdSparkChart
                  values={thresholdPoints}
                  targetRatio={targetRatio}
                  targetLabel={targetLabel}
                  summaryText={thresholdSummary}
                />
                <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
                  <div className="flex items-center gap-4 text-xs">
                    <div>
                      <span className="block text-muted-foreground">
                        {bestSkill ? `Tốt nhất (${skillNames[bestSkill]})` : 'Đã học'}
                      </span>
                      <strong className="font-semibold text-foreground tabular-nums">
                        {bestScore != null
                          ? formatScoreWithUnit(bestScore, scale)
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

              {/* Recommendation Card */}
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

              {/* Live Inline AI Coach Replies & Contextual Prompts */}
              <LearnerCoachInlineReplies
                replies={coachChat.replies}
                dismissedActionIds={coachChat.dismissedActionIds}
                onDismissAction={coachChat.dismissAction}
                onClearReplies={coachChat.clearReplies}
                asking={coachChat.asking}
                error={coachChat.coachError}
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
