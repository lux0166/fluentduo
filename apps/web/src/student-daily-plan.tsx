import { useState } from 'react';
import { Link } from 'react-router';
import {
  IconBulb,
  IconCheck,
  IconChevronRight,
  IconCircle,
  IconCircleCheck,
  IconFlame,
  IconHistory,
  IconRefresh,
  IconTargetArrow,
  IconX,
} from '@tabler/icons-react';
import { ApiError, request, useLoad } from './api';
import type { Enrollment, Output, Plan } from './api';
import { skillNames } from './assessment-data';
import { formatScoreWithUnit, type RubricMetadata } from './rubric-catalog';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

type StudySummary = Output<'/api/v1/ai-practice/study-summary'>;

const DAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;

const PHASE_LABELS: Record<StudySummary['roadmap']['phase'], string> = {
  awaiting_diagnostic: 'Bước 1: Đánh giá đầu vào',
  awaiting_plan: 'Bước 2: Chờ lộ trình',
  active_plan: 'Đang theo lộ trình',
  reassessment_due: 'Đến mốc tái đánh giá',
  plan_completed: 'Đã hoàn thành lộ trình',
  paused: 'Hồ sơ tạm dừng',
  closed: 'Hồ sơ đã kết thúc',
};

export interface StudentDailyPlanProps {
  enrollment: Enrollment;
  summaryLoad?: ReturnType<typeof useLoad<StudySummary | null>> | undefined;
  plan?: Plan | undefined;
  scale?: RubricMetadata | undefined;
  dailyTip?: string | null | undefined;
}

export function StudentDailyPlan({
  enrollment,
  summaryLoad,
  plan,
  scale,
  dailyTip,
}: StudentDailyPlanProps) {
  if (summaryLoad) {
    return (
      <StudentDailyPlanContent
        enrollmentId={enrollment.id}
        result={summaryLoad.result}
        reload={summaryLoad.reload}
        plan={plan}
        scale={scale}
        dailyTip={dailyTip}
      />
    );
  }
  return (
    <StudentDailyPlanFetcher
      enrollment={enrollment}
      plan={plan}
      scale={scale}
      dailyTip={dailyTip}
    />
  );
}

function StudentDailyPlanFetcher({
  enrollment,
  plan,
  scale,
  dailyTip,
}: {
  enrollment: Enrollment;
  plan?: Plan | undefined;
  scale?: RubricMetadata | undefined;
  dailyTip?: string | null | undefined;
}) {
  const { result, reload } = useLoad(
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

  return (
    <StudentDailyPlanContent
      enrollmentId={enrollment.id}
      result={result}
      reload={reload}
      plan={plan}
      scale={scale}
      dailyTip={dailyTip}
    />
  );
}

function StudentDailyPlanContent({
  enrollmentId,
  result,
  reload,
  plan,
  scale,
  dailyTip,
}: {
  enrollmentId: string;
  result: ReturnType<typeof useLoad<StudySummary | null>>['result'];
  reload: () => void;
  plan?: Plan | undefined;
  scale?: RubricMetadata | undefined;
  dailyTip?: string | null | undefined;
}) {
  const [dismissedTipKey, setDismissedTipKey] = useState<string | null>(null);

  if (result.state === 'loading') {
    return (
      <Card
        className="h-full justify-between gap-2.5 rounded-2xl bg-[color:var(--learner-surface-card)] p-3.5 shadow-none"
        aria-busy="true"
      >
        <div className="flex flex-col gap-2.5">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <Skeleton className="h-18 rounded-xl" />
            <Skeleton className="h-18 rounded-xl" />
          </div>
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-20 rounded-xl" />
        </div>
      </Card>
    );
  }

  if (result.state === 'error') {
    return (
      <Card className="flex flex-row flex-wrap items-center justify-between gap-2 rounded-2xl bg-[color:var(--learner-surface-card)] px-3.5 py-3 shadow-none">
        <span className="text-xs text-muted-foreground">
          Chưa tải được kế hoạch tự học hàng ngày.
        </span>
        <Button type="button" variant="outline" size="xs" className="rounded-full" onClick={reload}>
          <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
          <span>Tải lại kế hoạch học</span>
        </Button>
      </Card>
    );
  }

  const summary = result.data;
  if (
    !summary ||
    !summary.streak ||
    !summary.weekly_goal ||
    !summary.roadmap ||
    !summary.daily_plan ||
    !summary.vocab_deck
  ) {
    return null;
  }

  const { streak, weekly_goal: weekly, roadmap, daily_plan: daily, vocab_deck: vocab } = summary;

  // Build up to 3 visible roadmap checklist rows from real published plan items + per-goal statuses
  const checklistItems: Array<{
    id: string;
    sequenceNo: number;
    objective: string;
    completed: boolean;
    isFocus: boolean;
    rightMeta: string;
  }> = [];

  const goalStatusById = new Map((roadmap.goals ?? []).map((goal) => [goal.id, goal.status]));
  const focusId = roadmap.focus_goal?.id;
  const allCompleted = roadmap.total_goals > 0 && roadmap.completed_goals >= roadmap.total_goals;

  if (plan?.items && plan.items.length > 0) {
    const sorted = [...plan.items].sort((a, b) => (a.sequence_no ?? 0) - (b.sequence_no ?? 0));
    const picked = sorted.slice(0, 3);
    if (focusId && !picked.some((item) => item.id === focusId)) {
      const focusItem = sorted.find((item) => item.id === focusId);
      if (focusItem) {
        picked[picked.length - 1] = focusItem;
      }
    }
    for (const [idx, item] of picked.entries()) {
      const isFocus = focusId === item.id;
      const goalStatus = goalStatusById.get(item.id);
      const completed = allCompleted || goalStatus === 'completed';
      const rightMeta =
        item.target_score != null && scale
          ? formatScoreWithUnit(item.target_score, scale)
          : (skillNames[item.skill] ?? 'Mục tiêu');
      checklistItems.push({
        id: item.id,
        sequenceNo: item.sequence_no ?? idx + 1,
        objective: item.objective,
        completed,
        isFocus,
        rightMeta,
      });
    }
  } else if (roadmap.goals && roadmap.goals.length > 0) {
    const sorted = [...roadmap.goals].sort((a, b) => a.sequence_no - b.sequence_no);
    const picked = sorted.slice(0, 3);
    if (focusId && !picked.some((item) => item.id === focusId)) {
      const focusItem = sorted.find((item) => item.id === focusId);
      if (focusItem) {
        picked[picked.length - 1] = focusItem;
      }
    }
    for (const item of picked) {
      checklistItems.push({
        id: item.id,
        sequenceNo: item.sequence_no,
        objective: item.objective,
        completed: allCompleted || item.status === 'completed',
        isFocus: focusId === item.id,
        rightMeta: skillNames[item.skill] ?? 'Mục tiêu',
      });
    }
  } else if (roadmap.focus_goal) {
    checklistItems.push({
      id: roadmap.focus_goal.id,
      sequenceNo: roadmap.focus_goal.sequence_no,
      objective: roadmap.focus_goal.objective,
      completed: roadmap.focus_goal.status === 'completed',
      isFocus: true,
      rightMeta: skillNames[roadmap.focus_goal.skill] ?? 'Trọng tâm',
    });
  }

  const resolvedTip =
    dailyTip ??
    (vocab.due_count > 0
      ? `Bạn có ${vocab.due_count} thẻ từ đến hạn ôn tập FSRS — dành vài phút ôn lại để giữ chuỗi học tập.`
      : roadmap.focus_goal
        ? `Tập trung vào kỹ năng ${skillNames[roadmap.focus_goal.skill]} (${roadmap.focus_goal.objective}) để đẩy nhanh tiến độ lộ trình.`
        : null);
  const currentTipKey = resolvedTip ? `${enrollmentId}:${resolvedTip}` : null;
  const tipDismissed = currentTipKey !== null && dismissedTipKey === currentTipKey;

  return (
    <Card
      className="h-full min-w-0 gap-2.5 rounded-2xl bg-[color:var(--learner-surface-card)] p-3 shadow-none"
      data-testid="student-daily-plan"
    >
      <div className="flex min-w-0 flex-col gap-2.5">
        {/* Top 2-card metric strip: Chuỗi học tập + Mục tiêu tuần */}
        <div className="grid grid-cols-1 gap-2 min-[460px]:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
          <Card className="justify-between gap-1 rounded-xl border-border/80 bg-muted/20 px-2.5 py-2 shadow-none xl:px-3">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground xl:text-xs">
              <IconHistory size={14} stroke={1.8} className="shrink-0" aria-hidden="true" />
              <span className="truncate">Chuỗi học tập</span>
            </div>
            <div className="flex items-center gap-1">
              <IconFlame
                size={15}
                stroke={2}
                className="shrink-0 text-[color:var(--learner-dot-gold)]"
                aria-hidden="true"
              />
              <strong className="truncate text-[13px] font-bold tracking-tight text-foreground tabular-nums xl:text-sm">
                {streak.current_streak_days} ngày liên tiếp
              </strong>
            </div>
            {streak.studied_today || streak.current_streak_days > 0 ? (
              <span className="truncate text-[11px] text-muted-foreground">
                {streak.studied_today ? 'Hôm nay đã học' : 'Ôn hôm nay để giữ chuỗi'}
              </span>
            ) : null}
          </Card>

          <Card className="justify-between gap-1.5 rounded-xl border-border/80 bg-muted/20 px-2.5 py-2 shadow-none xl:px-3">
            <div className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground xl:gap-1.5 xl:text-xs">
              <IconTargetArrow size={14} stroke={1.8} className="shrink-0" aria-hidden="true" />
              <span className="truncate tabular-nums">
                Mục tiêu tuần: {weekly.active_days}/{weekly.target_days} ngày
                {weekly.goal_met ? ' (Đã đạt)' : ''}
              </span>
            </div>
            <div
              className="grid grid-cols-7 gap-0.5 xl:gap-1"
              aria-label="Tiến độ học từ Thứ Hai đến Chủ Nhật"
            >
              {weekly.days.map((day, idx) => (
                <span
                  key={day.date}
                  title={`${DAY_LABELS[idx] ?? ''} (${day.date}): ${day.activity_count} hoạt động`}
                  className={cn(
                    'inline-flex h-7 items-center justify-center rounded-lg border text-[11px] font-semibold transition-colors tabular-nums',
                    day.active && day.is_today
                      ? 'border-primary bg-learner-teal-soft text-[color:var(--learner-accent-ink)]'
                      : day.active
                        ? 'border-transparent bg-learner-teal-soft text-[color:var(--learner-accent-ink)]'
                        : day.is_today
                          ? 'border-primary bg-card text-primary'
                          : 'border-transparent bg-transparent text-muted-foreground',
                    day.is_future && 'opacity-65',
                  )}
                >
                  {DAY_LABELS[idx]}
                </span>
              ))}
            </div>
          </Card>
        </div>

        {/* Roadmap Focus Card */}
        {roadmap.total_goals > 0 && (
          <Card className="study-roadmap-focus gap-0 overflow-hidden rounded-xl border-border/80 bg-card p-0 shadow-none">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/70 bg-learner-accent-soft/80 px-3 py-2.5">
              <div className="flex min-w-[min(100%,180px)] flex-1 items-start gap-2.5">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-learner-teal-soft text-primary">
                  <IconTargetArrow size={16} stroke={1.9} aria-hidden="true" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-[11px] font-semibold text-[color:var(--learner-accent-ink)]">
                    {PHASE_LABELS[roadmap.phase]}
                  </span>
                  <p className="truncate text-[13px] font-semibold leading-snug text-foreground">
                    {roadmap.plan_goal ?? roadmap.focus_goal?.objective ?? 'Lộ trình cá nhân'}
                  </p>
                </div>
              </div>
              <span className="shrink-0 text-[11px] font-medium text-muted-foreground tabular-nums">
                Lộ trình đạt {roadmap.completed_goals}/{roadmap.total_goals} mục tiêu (
                {roadmap.completion_percent}%)
              </span>
            </div>

            {checklistItems.length > 0 && (
              <ul className="m-0 flex list-none flex-col divide-y divide-border/60 p-0">
                {checklistItems.map((goal) => (
                  <li
                    key={goal.id}
                    className="flex items-center justify-between gap-2.5 px-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      {goal.completed ? (
                        <IconCircleCheck
                          size={15}
                          stroke={2}
                          className="shrink-0 text-primary"
                          aria-hidden="true"
                        />
                      ) : (
                        <IconCircle
                          size={15}
                          stroke={1.75}
                          className={cn(
                            'shrink-0',
                            goal.isFocus ? 'text-primary' : 'text-muted-foreground/60',
                          )}
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={cn(
                          'truncate',
                          goal.isFocus ? 'font-medium text-foreground' : 'text-foreground/90',
                        )}
                      >
                        Mục tiêu {goal.sequenceNo}: {goal.objective}
                      </span>
                    </div>
                    <span className="shrink-0 text-[11px] font-medium text-muted-foreground tabular-nums">
                      {goal.rightMeta}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        {/* Kế hoạch hôm nay */}
        {daily.steps.length > 0 ? (
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
              <strong className="text-[13px] font-semibold text-foreground tabular-nums">
                Kế hoạch hôm nay ({daily.completed_steps}/{daily.total_steps} bước · khoảng{' '}
                {daily.estimated_total_minutes} phút)
              </strong>
              {vocab.due_count > 0 && (
                <Badge variant="warning" className="px-2 py-0 text-[11px]">
                  {vocab.due_count} thẻ từ đến hạn
                </Badge>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              {daily.steps.map((step) => {
                const done = step.status === 'completed';
                return (
                  <Link
                    key={step.step_id}
                    to={step.action_href}
                    className="daily-step-row group flex min-h-12 items-center justify-between gap-2.5 rounded-xl border border-border/80 bg-card px-3 py-2 text-inherit no-underline transition-colors hover:bg-muted/55 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span
                      className={cn(
                        'flex size-8 shrink-0 items-center justify-center rounded-lg',
                        done
                          ? 'bg-status-success-bg text-status-success-fg'
                          : 'bg-learner-teal-soft text-primary',
                      )}
                    >
                      {done ? (
                        <IconCircleCheck size={16} stroke={2} aria-hidden="true" />
                      ) : (
                        <IconCheck size={16} stroke={2} aria-hidden="true" />
                      )}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <strong className="truncate text-[13px] font-semibold leading-snug text-foreground">
                        {step.title}
                      </strong>
                      <span className="truncate text-xs text-muted-foreground">
                        {step.detail} ({step.estimated_minutes} phút)
                      </span>
                    </span>
                    <Badge
                      variant={done ? 'success' : 'warning'}
                      className="shrink-0 px-2.5 py-0.5 text-[11px]"
                    >
                      {done ? 'Đã xong' : 'Làm ngay'}
                    </Badge>
                    <IconChevronRight
                      size={16}
                      stroke={1.75}
                      className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                      aria-hidden="true"
                    />
                  </Link>
                );
              })}
            </div>
          </div>
        ) : (
          <Card className="rounded-xl border-border/80 bg-muted/20 px-3 py-2.5 shadow-none">
            <p className="m-0 text-xs leading-relaxed text-muted-foreground">
              {roadmap.phase === 'closed' || roadmap.phase === 'paused'
                ? PHASE_LABELS[roadmap.phase] +
                  '. Bạn vẫn có thể xem lại ghi chép và tiến độ đã lưu.'
                : vocab.due_count > 0
                  ? `Bạn có ${vocab.due_count} thẻ từ đến hạn trong Sổ từ.`
                  : 'Hôm nay chưa có nhiệm vụ tồn đọng. Bạn có thể ôn Sổ từ hoặc xem trước lộ trình.'}
            </p>
          </Card>
        )}
      </div>

      {/* Gợi ý hôm nay (dismissible contextual tip card) */}
      {resolvedTip && !tipDismissed && (
        <Alert className="relative items-start gap-2.5 rounded-xl border-[color:var(--learner-tip-border)] bg-[color:var(--learner-tip-bg)] px-3 py-2.5 pr-9 shadow-none">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-status-warning-bg text-status-warning-fg">
            <IconBulb size={16} stroke={1.85} aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <AlertTitle className="text-[13px] font-semibold text-foreground">
              Gợi ý hôm nay
            </AlertTitle>
            <AlertDescription className="text-xs leading-relaxed text-muted-foreground">
              {resolvedTip}
            </AlertDescription>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Ẩn gợi ý hôm nay"
            onClick={() => setDismissedTipKey(currentTipKey)}
            className="absolute top-1.5 right-1.5 size-7 rounded-full text-muted-foreground hover:text-foreground"
          >
            <IconX stroke={1.8} aria-hidden="true" />
          </Button>
        </Alert>
      )}
    </Card>
  );
}
