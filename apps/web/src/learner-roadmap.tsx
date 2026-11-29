import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  IconAlertTriangle,
  IconArrowRight,
  IconCalendar,
  IconChartBar,
  IconCheck,
  IconCircleCheck,
  IconClock,
  IconFileCheck,
  IconFlag,
  IconHistory,
  IconMap2,
  IconMessageChatbot,
  IconRefresh,
  IconStethoscope,
  IconTargetArrow,
} from '@tabler/icons-react';
import type { Enrollment, Plan } from './api';
import { useLoad } from './api';
import { skillNames } from './assessment-data';
import type { Assessment } from './assessment-data';
import { calendarDate, fullDay, timeLabel } from './dates';
import { GoalEvidence } from './goal-evidence';
import { getLearnerSkillMeta, renderSkillIcon } from './learner-skill-meta';
import { normalizeScore } from './learner-charts-utils';
import {
  buildSkillTargetSummaries,
  daysUntilTarget,
  filterMilestones,
  findSpotlightItemId,
  formatRelativeTargetDate,
  formatVersionOptionLabel,
  resolveMilestoneState,
  skillScoreMap,
  type MilestoneFilter,
  type MilestoneVisualState,
} from './learner-roadmap-utils';
import { useMotion } from './motion';
import {
  attainmentRequirementLabel,
  computeAssessmentOverallSummaryClient,
  FALLBACK_RUBRICS,
  formatNumberVi,
  formatScoreWithUnit,
} from './rubric-catalog';
import type {
  CheckpointWithRubric,
  PlanWithRequirement,
  RubricMetadata,
  StageItemWithRequirement,
} from './rubric-catalog';
import { adaptationModeNames, stageDate, stageNames } from './stage-data';
import type { StageReport } from './stage-data';
import { loadStageReport } from './stage-progress';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { InfoTip } from '@/components/ui/info-tip';
import { NativeSelect } from '@/components/ui/native-select';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Empty, LoadState, Modal, keepFocusedControlVisible } from './ui';

const DEFAULT_PLAN_RUBRIC = FALLBACK_RUBRICS['internal-v1'] as RubricMetadata;

function formatSkillLabel(skill: string): string {
  return (
    skillNames[skill as keyof typeof skillNames] ??
    (skill === 'vocabulary' ? 'Từ vựng' : skill === 'grammar' ? 'Ngữ pháp' : skill)
  );
}

function buildWithEnrollment(path: string, enrollment: Enrollment, extra?: string) {
  return path + '?ho-so=' + encodeURIComponent(enrollment.id) + (extra ? '&' + extra : '');
}

function buildPracticeHref(enrollment: Enrollment, item: Plan['items'][number]): string {
  return buildWithEnrollment(
    '/student/tu-luyen',
    enrollment,
    'muc-tieu=' + encodeURIComponent(item.id) + '&ky-nang=' + encodeURIComponent(item.skill),
  );
}

function buildVocabHref(enrollment: Enrollment, item: Plan['items'][number]): string {
  return buildWithEnrollment(
    '/student/tu-luyen',
    enrollment,
    'muc=so-tu&muc-tieu=' + encodeURIComponent(item.id),
  );
}

function milestoneSurfaceClasses(state: MilestoneVisualState, isSelected = false): string {
  if (isSelected) {
    return 'border-[color:var(--learner-teal)] bg-[color:var(--learner-panel-bg)]';
  }
  if (state === 'completed') {
    return 'border-status-success-border/80 bg-status-success-bg/25';
  }
  if (state === 'overdue') {
    return 'border-status-danger-border bg-status-danger-bg/25';
  }
  if (state === 'in_progress') {
    return 'border-border bg-[color:var(--learner-panel-bg)]';
  }
  return 'border-border bg-[color:var(--learner-panel-bg)]';
}

function TimelineStepNode({
  sequenceNo,
  state,
}: {
  sequenceNo: number;
  state: MilestoneVisualState;
}) {
  if (state === 'completed') {
    return (
      <span
        aria-hidden="true"
        className="z-10 flex size-9 shrink-0 items-center justify-center rounded-full bg-learner-teal text-white shadow-xs"
      >
        <IconCheck size={16} stroke={2.25} />
      </span>
    );
  }
  if (state === 'overdue') {
    return (
      <span
        aria-hidden="true"
        className="z-10 flex size-9 shrink-0 items-center justify-center rounded-full bg-destructive text-destructive-foreground ring-4 ring-status-danger-bg"
      >
        <IconAlertTriangle size={15} stroke={2} />
      </span>
    );
  }
  if (state === 'in_progress') {
    return (
      <span
        aria-hidden="true"
        className="z-10 flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground shadow-xs ring-4 ring-learner-accent-soft tabular-nums"
      >
        {sequenceNo}
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="z-10 flex size-9 shrink-0 items-center justify-center rounded-full border-2 border-border bg-card text-xs font-bold text-muted-foreground tabular-nums"
    >
      {sequenceNo}
    </span>
  );
}

function VersionSelector({
  plans,
  selectedId,
  onSelectPlan,
  compact = false,
}: {
  plans: readonly Plan[];
  selectedId: string;
  onSelectPlan: (planId: string) => void;
  compact?: boolean;
}) {
  return (
    <div className={cn('min-w-0', compact && 'w-full sm:w-auto sm:min-w-[315px]')}>
      <label htmlFor="student-plan-choice" className="sr-only">
        Phiên bản lộ trình
      </label>
      <NativeSelect
        id="student-plan-choice"
        value={selectedId}
        className={cn(compact && 'rounded-xl border-border/80 bg-card text-xs sm:text-sm')}
        onChange={(event) => onSelectPlan(event.target.value)}
      >
        {!selectedId && (
          <option value="" disabled>
            Chọn phiên bản lộ trình
          </option>
        )}
        {plans.map((row) => (
          <option key={row.id} value={row.id}>
            {formatVersionOptionLabel(row)}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

function OnboardingBlueprint({
  enrollment,
  baselineAssessment,
  availableCredits,
}: {
  enrollment: Enrollment;
  baselineAssessment?: Assessment | undefined;
  availableCredits?: number | undefined;
}) {
  const onboardingStatus = enrollment.onboarding_status;
  const diagnosticDone =
    onboardingStatus === 'awaiting_plan' ||
    onboardingStatus === 'ready' ||
    Boolean(baselineAssessment);
  const diagnosticActive = onboardingStatus === 'awaiting_diagnostic';
  const planActive = onboardingStatus === 'awaiting_plan';
  const noCredits = availableCredits !== undefined && availableCredits < 1;

  const stages = [
    {
      step: 1,
      title: 'Phỏng vấn & Đầu vào',
      caption: diagnosticDone ? 'Đã hoàn tất' : diagnosticActive ? 'Bước hiện tại' : 'Đánh giá nền',
      status: diagnosticDone ? 'done' : diagnosticActive ? 'active' : 'upcoming',
      icon: <IconStethoscope size={18} stroke={1.85} aria-hidden="true" />,
    },
    {
      step: 2,
      title: 'Chốt lộ trình',
      caption: planActive ? 'Chờ giáo viên công bố' : 'Cá nhân hóa',
      status: planActive ? 'active' : 'upcoming',
      icon: <IconMap2 size={18} stroke={1.85} aria-hidden="true" />,
    },
    {
      step: 3,
      title: 'Học & Bằng chứng',
      caption: 'Theo từng chặng',
      status: 'upcoming',
      icon: <IconFileCheck size={18} stroke={1.85} aria-hidden="true" />,
    },
    {
      step: 4,
      title: 'Tái đánh giá',
      caption: 'Đo tăng trưởng thực',
      status: 'upcoming',
      icon: <IconChartBar size={18} stroke={1.85} aria-hidden="true" />,
    },
  ] as const;

  const bookingHref = buildWithEnrollment(
    '/student/lich-hoc',
    enrollment,
    'dat=1&giao-vien=' + encodeURIComponent(enrollment.mentor_id),
  );
  const billingHref = buildWithEnrollment('/student/hoc-phi', enrollment);

  return (
    <Card
      aria-label="Nội dung lộ trình"
      className="overflow-hidden rounded-3xl border-border bg-[color:var(--learner-surface-card)] shadow-none"
    >
      <div className="flex flex-col gap-5 p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3.5">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-learner-accent-soft text-primary">
              <IconMap2 size={22} stroke={1.75} aria-hidden="true" />
            </span>
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-1">
                <h2 className="text-lg font-semibold tracking-tight text-foreground">
                  Khung lộ trình cá nhân hóa
                </h2>
                <InfoTip label="Quy trình xây dựng lộ trình">
                  Lộ trình chỉ được chốt sau buổi đánh giá đầu vào với giáo viên phụ trách để mọi
                  mục tiêu bám đúng trình độ thật của bạn.
                </InfoTip>
              </div>
              <p className="text-sm text-muted-foreground">
                Giáo viên chưa công bố lộ trình của bạn.
              </p>
            </div>
          </div>

          <Badge
            variant={diagnosticActive || planActive ? 'warning' : 'secondary'}
            className="pill"
            icon={
              diagnosticActive ? (
                <IconStethoscope size={13} stroke={2} aria-hidden="true" />
              ) : (
                <IconClock size={13} stroke={2} aria-hidden="true" />
              )
            }
          >
            {diagnosticActive
              ? 'Bước 1: Đánh giá đầu vào'
              : planActive
                ? 'Bước 2: Chờ lộ trình'
                : 'Chuẩn bị lộ trình'}
          </Badge>
        </div>

        <ol
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          aria-label="Sơ đồ 4 chặng lộ trình từ onboarding"
        >
          {stages.map((stage) => {
            const isDone = stage.status === 'done';
            const isActive = stage.status === 'active';
            return (
              <li
                key={stage.step}
                aria-current={isActive ? 'step' : undefined}
                className={cn(
                  'relative flex items-center gap-3 rounded-2xl border p-3.5',
                  isDone
                    ? 'border-status-success-border bg-status-success-bg/35'
                    : isActive
                      ? 'border-foreground/20 bg-card shadow-xs'
                      : 'border-dashed border-border bg-muted/25',
                )}
              >
                <span
                  className={cn(
                    'flex size-10 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums',
                    isDone
                      ? 'bg-learner-teal text-white'
                      : isActive
                        ? 'bg-primary text-primary-foreground ring-4 ring-learner-accent-soft'
                        : 'border border-border bg-card text-muted-foreground',
                  )}
                >
                  {isDone ? <IconCheck size={16} stroke={2.25} aria-hidden="true" /> : stage.icon}
                </span>
                <div className="min-w-0">
                  <strong className="block truncate text-sm font-semibold text-foreground">
                    {stage.step}. {stage.title}
                  </strong>
                  <span
                    className={cn(
                      'block text-xs font-medium',
                      isDone
                        ? 'text-learner-teal'
                        : isActive
                          ? 'text-primary'
                          : 'text-muted-foreground',
                    )}
                  >
                    {stage.caption}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>

        <div className="flex flex-wrap items-center gap-2.5 border-t border-border/70 pt-4">
          {diagnosticActive && enrollment.status === 'active' && (
            <>
              {noCredits && <Badge variant="destructive">Hết buổi đặt lịch</Badge>}
              <Button size="sm" className="rounded-xl" asChild>
                <Link to={noCredits ? billingHref : bookingHref}>
                  <span>{noCredits ? 'Xem học phí' : 'Đặt buổi đánh giá đầu vào'}</span>
                  <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
                </Link>
              </Button>
            </>
          )}
          <Button
            variant={diagnosticActive ? 'outline' : 'default'}
            size="sm"
            className="rounded-xl"
            asChild
          >
            <Link to={buildWithEnrollment('/student/tu-luyen', enrollment)}>
              <IconMessageChatbot data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              <span>Tự luyện AI</span>
            </Link>
          </Button>
        </div>
      </div>
    </Card>
  );
}

function JourneyRingNode({
  sequenceNo,
  state,
  evidenceRatio,
}: {
  sequenceNo: number;
  state: MilestoneVisualState;
  evidenceRatio: number | null;
}) {
  const r = 16;
  const circ = 2 * Math.PI * r;
  const progressFill =
    state === 'completed'
      ? 1
      : evidenceRatio !== null
        ? Math.min(1, Math.max(0, evidenceRatio))
        : state === 'in_progress'
          ? 0.35
          : 0;
  const dashOffset = circ * (1 - progressFill);
  const strokeColor =
    state === 'completed'
      ? 'var(--learner-teal)'
      : state === 'overdue'
        ? 'var(--destructive)'
        : state === 'in_progress'
          ? 'var(--primary)'
          : 'var(--border)';

  return (
    <span className="relative flex size-10 shrink-0 items-center justify-center" aria-hidden="true">
      <svg viewBox="0 0 40 40" className="size-10 -rotate-90">
        <circle
          cx={20}
          cy={20}
          r={r}
          fill={state === 'completed' ? 'var(--learner-teal)' : 'var(--card)'}
          stroke="var(--border)"
          strokeWidth={2.5}
        />
        {progressFill > 0 && (
          <circle
            cx={20}
            cy={20}
            r={r}
            fill="none"
            stroke={strokeColor}
            strokeWidth={2.75}
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={dashOffset}
          />
        )}
      </svg>
      <span
        className={cn(
          'absolute inset-0 flex items-center justify-center text-xs font-bold tabular-nums',
          state === 'completed'
            ? 'text-white'
            : state === 'overdue'
              ? 'text-destructive'
              : state === 'in_progress'
                ? 'text-primary'
                : 'text-muted-foreground',
        )}
      >
        {state === 'completed' ? (
          <IconCheck size={15} stroke={2.4} />
        ) : state === 'overdue' ? (
          <IconAlertTriangle size={14} stroke={2.1} />
        ) : (
          sequenceNo
        )}
      </span>
    </span>
  );
}

function JourneyPathMap({
  enrollment,
  plan,
  progress,
  rubric,
  baselineAssessment,
  currentSkillScores,
  checkpoints,
  selectedNodeId,
  onSelectNode,
}: {
  enrollment: Enrollment;
  plan: PlanWithRequirement;
  progress: StageReport | undefined;
  rubric: RubricMetadata;
  baselineAssessment: Assessment | undefined;
  currentSkillScores: ReadonlyMap<Plan['items'][number]['skill'], number>;
  checkpoints: readonly CheckpointWithRubric[];
  selectedNodeId: string | undefined;
  onSelectNode: (itemId: string) => void;
}) {
  const baselineMatches =
    baselineAssessment && (baselineAssessment.rubric_version ?? 'internal-v1') === rubric.version;
  const baselineOverall = baselineMatches
    ? (baselineAssessment.overall_score ??
      computeAssessmentOverallSummaryClient(rubric, baselineAssessment.scores)?.overall_score ??
      null)
    : null;

  const latestCheckpoint = checkpoints[0];
  const checkpointCaption = latestCheckpoint
    ? latestCheckpoint.status === 'completed'
      ? 'Đã tái đánh giá'
      : latestCheckpoint.status === 'due'
        ? 'Đến mốc đánh giá'
        : latestCheckpoint.trigger_kind === 'date' && latestCheckpoint.due_date
          ? calendarDate(latestCheckpoint.due_date)
          : `Sau ${latestCheckpoint.completed_lessons} buổi`
    : 'Đo Δ điểm thực';

  return (
    <section
      aria-label="Bản đồ hành trình lộ trình"
      className="border-b border-border/70 bg-muted/15 px-5 py-4 sm:px-6"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Bản đồ hành trình
          </h3>
          <InfoTip label="Cách đọc bản đồ hành trình">
            Mỗi nút biểu thị một chặng mục tiêu kèm vòng tròn tiến độ bằng chứng. Bấm vào một chặng
            để đi thẳng tới chi tiết bên dưới.
          </InfoTip>
        </div>
        {selectedNodeId && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="rounded-xl text-xs"
            onClick={() => onSelectNode(selectedNodeId)}
          >
            Bỏ chọn chặng
          </Button>
        )}
      </div>

      <div className="w-full overflow-x-auto pb-1">
        <div className="flex w-max min-w-full items-center gap-1.5 sm:gap-2">
          {baselineMatches && baselineAssessment && (
            <>
              <Link
                to={buildWithEnrollment(
                  '/student/nang-luc',
                  enrollment,
                  'danh-gia=' + encodeURIComponent(baselineAssessment.id),
                )}
                className="flex min-h-11 shrink-0 items-center gap-2.5 rounded-2xl border border-status-success-border bg-status-success-bg/50 px-3 py-2 text-left transition-colors hover:bg-status-success-bg focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-learner-teal text-white">
                  <IconStethoscope size={16} stroke={2} aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <strong className="block text-xs font-semibold text-foreground">Đầu vào</strong>
                  <span className="block text-[11px] font-medium text-learner-teal tabular-nums">
                    {baselineOverall !== null
                      ? formatScoreWithUnit(baselineOverall, rubric)
                      : calendarDate(baselineAssessment.assessed_at)}
                  </span>
                </span>
              </Link>
              <span
                aria-hidden="true"
                className="h-0.5 min-w-5 flex-1 rounded-full bg-learner-teal/70"
              />
            </>
          )}

          {plan.items.map((item, idx) => {
            const stage = progress?.items.find((row) => row.item_id === item.id) as
              StageItemWithRequirement | undefined;
            const visualState = resolveMilestoneState(stage);
            const requirement = stage?.goal_requirement ?? item.goal_requirement ?? null;
            const qualifying = stage?.qualifying_evidence_count ?? 0;
            const evidenceRatio =
              requirement && requirement.min_evidence_count > 0
                ? qualifying / requirement.min_evidence_count
                : null;
            const currentSkillScore = currentSkillScores.get(item.skill) ?? null;
            const isSelected = selectedNodeId === item.id;
            const theme = getLearnerSkillMeta(item.skill);

            const scoreCue =
              currentSkillScore !== null && item.target_score !== null
                ? `${formatNumberVi(currentSkillScore)}→${formatNumberVi(item.target_score)}`
                : item.target_score !== null
                  ? `Đích ${formatNumberVi(item.target_score)}`
                  : stage
                    ? stageNames[stage.status]
                    : `Chặng ${item.sequence_no}`;

            return (
              <div
                key={item.id}
                className={cn(
                  'flex items-center gap-1.5 sm:gap-2',
                  idx < plan.items.length - 1 ? 'min-w-0 flex-1 shrink-0' : 'shrink-0',
                )}
              >
                <button
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`Chặng ${item.sequence_no} · ${formatSkillLabel(item.skill)} · ${item.objective}`}
                  onClick={() => onSelectNode(item.id)}
                  className={cn(
                    'flex min-h-11 shrink-0 items-center gap-2.5 rounded-2xl border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                    isSelected
                      ? 'border-foreground/25 bg-card shadow-sm'
                      : visualState === 'completed'
                        ? 'border-status-success-border bg-card hover:bg-status-success-bg/35'
                        : visualState === 'overdue'
                          ? 'border-status-danger-border bg-card hover:bg-status-danger-bg/35'
                          : visualState === 'in_progress'
                            ? 'border-border bg-card hover:bg-muted/50'
                            : 'border-border/80 bg-card/85 hover:bg-muted/50',
                  )}
                >
                  <JourneyRingNode
                    sequenceNo={item.sequence_no}
                    state={visualState}
                    evidenceRatio={evidenceRatio}
                  />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1 text-xs font-semibold text-foreground">
                      <span className={theme.textClass}>{renderSkillIcon(item.skill, 13)}</span>
                      <span>{formatSkillLabel(item.skill)}</span>
                    </span>
                    <span className="block text-[11px] font-medium text-muted-foreground tabular-nums">
                      {scoreCue}
                    </span>
                  </span>
                </button>

                {idx < plan.items.length - 1 && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'min-w-5 flex-1',
                      visualState === 'completed'
                        ? 'h-0.5 rounded-full bg-learner-teal/70'
                        : visualState === 'in_progress'
                          ? 'h-0.5 rounded-full bg-primary/50'
                          : 'border-t-2 border-dashed border-border',
                    )}
                  />
                )}
              </div>
            );
          })}

          <span
            aria-hidden="true"
            className="min-w-5 flex-1 border-t-2 border-dashed border-border"
          />

          <Link
            to={buildWithEnrollment('/student/tien-bo', enrollment)}
            className={cn(
              'flex min-h-11 shrink-0 items-center gap-2.5 rounded-2xl border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
              latestCheckpoint?.status === 'completed'
                ? 'border-status-success-border bg-status-success-bg/50 hover:bg-status-success-bg'
                : latestCheckpoint?.status === 'due'
                  ? 'border-status-warning-border bg-status-warning-bg/70 hover:bg-status-warning-bg'
                  : 'border-border/80 bg-card/90 hover:bg-muted/50',
            )}
          >
            <span
              className={cn(
                'flex size-9 shrink-0 items-center justify-center rounded-full',
                latestCheckpoint?.status === 'completed'
                  ? 'bg-learner-teal text-white'
                  : latestCheckpoint?.status === 'due'
                    ? 'bg-learner-highlight text-learner-highlight-foreground'
                    : 'bg-secondary text-foreground',
              )}
            >
              <IconFlag size={16} stroke={2} aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <strong className="block text-xs font-semibold text-foreground">Tái đánh giá</strong>
              <span className="block text-[11px] font-medium text-muted-foreground tabular-nums">
                {checkpointCaption}
              </span>
            </span>
          </Link>
        </div>
      </div>
    </section>
  );
}

export function LearnerRoadmap({
  enrollment,
  plans,
  current,
  rubric,
  latestAssessment,
  baselineAssessment,
  checkpoints = [],
  availableCredits,
  onSelectPlan,
}: {
  enrollment: Enrollment;
  plans: readonly Plan[];
  current?: Plan | undefined;
  rubric?: RubricMetadata | undefined;
  latestAssessment?: Assessment | undefined;
  baselineAssessment?: Assessment | undefined;
  checkpoints?: readonly CheckpointWithRubric[] | undefined;
  availableCredits?: number | undefined;
  onSelectPlan: (planId: string) => void;
}) {
  const { reduced } = useMotion();
  const activeRubric = rubric ?? DEFAULT_PLAN_RUBRIC;
  const typedPlan = current as PlanWithRequirement | undefined;

  const { result, reload } = useLoad<StageReport | null>(
    current ? `student-roadmap:${current.id}:${current.version}` : 'student-roadmap:none',
    (signal) => (current ? loadStageReport(current.id, signal) : Promise.resolve(null)),
  );

  const [filter, setFilter] = useState<MilestoneFilter>('all');
  const [selectedNodeId, setSelectedNodeId] = useState<string | undefined>(undefined);
  const [evidenceItem, setEvidenceItem] = useState<string>();
  const [evidenceBusy, setEvidenceBusy] = useState(false);
  const returnFocus = useRef<string | undefined>(undefined);

  useEffect(() => {
    setFilter('all');
    setSelectedNodeId(undefined);
  }, [current?.id]);

  useEffect(() => {
    if (result.state === 'ready' && returnFocus.current) {
      const target = document.getElementById(returnFocus.current);
      target?.focus();
      if (target) keepFocusedControlVisible(target);
      returnFocus.current = undefined;
    }
  }, [result.state]);

  if (plans.length === 0) {
    return (
      <OnboardingBlueprint
        enrollment={enrollment}
        baselineAssessment={baselineAssessment}
        availableCredits={availableCredits}
      />
    );
  }

  if (!typedPlan) {
    return (
      <Card
        aria-label="Nội dung lộ trình"
        className="rounded-3xl border-border bg-[color:var(--learner-surface-card)] p-5 shadow-none sm:p-6"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-medium text-foreground">Chọn phiên bản lộ trình</p>
          <VersionSelector plans={plans} selectedId="" onSelectPlan={onSelectPlan} compact />
        </div>
        <Empty>
          Phiên bản này không có trong các lộ trình bạn được xem. Chọn một phiên bản ở phía trên.
        </Empty>
      </Card>
    );
  }

  const progress = result.state === 'ready' && result.data ? result.data : undefined;
  const completionPercent = progress
    ? (progress.summary.completion_percent ??
      (progress.summary.total > 0
        ? Math.round((progress.summary.completed / progress.summary.total) * 100)
        : 0))
    : 0;
  const publishedPlan = plans.find((row) => row.status === 'published');
  const isPublished = typedPlan.status === 'published';
  const statusLabel =
    typedPlan.status === 'published'
      ? 'Đã công bố'
      : typedPlan.status === 'draft'
        ? 'Bản nháp'
        : 'Phiên bản trước';

  const currentSkillScores = skillScoreMap(latestAssessment, activeRubric);
  const skillSummaries = buildSkillTargetSummaries(
    typedPlan,
    progress,
    latestAssessment,
    activeRubric,
  );
  const spotlightId = isPublished ? findSpotlightItemId(typedPlan.items, progress) : undefined;
  const showFilters = typedPlan.items.length > 3 && Boolean(progress);
  const visibleItems = filterMilestones(typedPlan.items, progress, showFilters ? filter : 'all');

  function handleSelectPathNode(itemId: string) {
    if (selectedNodeId === itemId) {
      setSelectedNodeId(undefined);
      return;
    }
    setSelectedNodeId(itemId);
    if (filter !== 'all') setFilter('all');
    requestAnimationFrame(() => {
      const target = document.getElementById('roadmap-item-' + itemId);
      target?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest' });
    });
  }

  return (
    <>
      <Card
        aria-label="Nội dung lộ trình"
        className="overflow-hidden rounded-3xl border-border bg-[color:var(--learner-surface-card)] shadow-none"
      >
        <section
          aria-label="Tiến độ lộ trình"
          className="border-b border-border/70 bg-gradient-to-br from-card via-card to-status-info-bg/35 p-5 sm:p-6"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={isPublished ? 'success' : 'warning'}
                className={cn('pill', isPublished ? 'positive' : 'pending')}
                icon={
                  isPublished ? (
                    <IconCircleCheck size={13} stroke={2} aria-hidden="true" />
                  ) : (
                    <IconHistory size={13} stroke={2} aria-hidden="true" />
                  )
                }
              >
                {statusLabel}
              </Badge>
              <span className="inline-flex items-center rounded-full border border-border/80 bg-background/80 px-2.5 py-0.5 text-xs font-medium text-foreground">
                Phiên bản {typedPlan.revision}
              </span>
              {typedPlan.published_at && (
                <span className="text-xs text-muted-foreground tabular-nums">
                  {calendarDate(typedPlan.published_at)}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <VersionSelector
                plans={plans}
                selectedId={typedPlan.id}
                onSelectPlan={onSelectPlan}
                compact
              />
              {result.state === 'ready' && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  id={'stage-reload-' + typedPlan.id}
                  className="rounded-xl"
                  onClick={() => {
                    returnFocus.current = 'stage-reload-' + typedPlan.id;
                    reload();
                  }}
                >
                  <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                  <span>Tải lại tiến độ</span>
                </Button>
              )}
            </div>
          </div>

          {typedPlan.status === 'retired' && publishedPlan && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-status-warning-border bg-status-warning-bg/70 px-3.5 py-2.5 text-xs text-status-warning-fg">
              <span className="font-medium">Đang xem phiên bản lưu trữ.</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-xl border-status-warning-border bg-card text-foreground hover:bg-status-warning-bg"
                onClick={() => onSelectPlan(publishedPlan.id)}
              >
                <span>Xem bản đang áp dụng</span>
                <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
              </Button>
            </div>
          )}

          <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.85fr)] lg:items-stretch">
            <div className="flex min-w-0 flex-col justify-between gap-4">
              <h2 className="text-xl font-bold leading-snug tracking-tight text-foreground sm:text-2xl">
                {typedPlan.goal}
              </h2>

              {result.state === 'loading' && (
                <div className="flex flex-col gap-3" role="status" aria-label="Đang tải tiến độ">
                  <Skeleton className="h-5 w-48" />
                  <Skeleton className="h-2.5 w-full rounded-full" />
                  <div className="flex flex-wrap gap-2">
                    <Skeleton className="h-7 w-24 rounded-full" />
                    <Skeleton className="h-7 w-28 rounded-full" />
                    <Skeleton className="h-7 w-24 rounded-full" />
                  </div>
                </div>
              )}

              {result.state === 'error' && <LoadState message={result.message} retry={reload} />}

              {progress && (
                <div className="flex flex-col gap-3">
                  <div>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">
                        Đã hoàn thành {progress.summary.completed}/{progress.summary.total} mục tiêu
                      </span>
                      <strong className="text-2xl font-bold leading-none text-primary tabular-nums">
                        {formatNumberVi(completionPercent)}%
                      </strong>
                    </div>
                    <Progress
                      value={completionPercent}
                      aria-label="Tỷ lệ hoàn thành mục tiêu"
                      className="mt-2.5 h-1.5 bg-[color:var(--learner-dot-inactive)]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-status-info-border bg-status-info-bg px-2.5 py-1 font-medium text-status-info-fg tabular-nums">
                        <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
                        Đang học {progress.summary.in_progress}
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 font-medium text-muted-foreground tabular-nums">
                        <span
                          className="size-1.5 rounded-full bg-muted-foreground/60"
                          aria-hidden="true"
                        />
                        Chưa bắt đầu {progress.summary.not_started}
                      </span>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium tabular-nums',
                          progress.summary.overdue > 0
                            ? 'border-status-danger-border bg-status-danger-bg text-status-danger-fg'
                            : 'border-border bg-card text-muted-foreground',
                        )}
                      >
                        <span
                          className={cn(
                            'size-1.5 rounded-full',
                            progress.summary.overdue > 0
                              ? 'bg-destructive'
                              : 'bg-muted-foreground/60',
                          )}
                          aria-hidden="true"
                        />
                        Quá hạn {progress.summary.overdue}
                      </span>
                    </div>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      Cập nhật đến {stageDate(progress.as_of_date)}
                    </span>
                  </div>

                  {(progress.prior_completed_count > 0 || progress.suggested_mode) && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {progress.prior_completed_count > 0 && (
                        <div className="inline-flex items-center gap-1.5 rounded-xl border border-status-success-border/80 bg-learner-teal-soft/80 px-3 py-1.5 text-xs font-medium text-learner-teal">
                          <IconCheck size={14} stroke={2} aria-hidden="true" />
                          <span>
                            Đã hoàn thành trước đó: {progress.prior_completed_count} mục tiêu ở các
                            phiên bản trước.
                          </span>
                        </div>
                      )}
                      {progress.suggested_mode && (
                        <span className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground">
                          Gợi ý điều chỉnh:{' '}
                          <strong className="font-semibold text-foreground">
                            {adaptationModeNames[progress.suggested_mode]}
                          </strong>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {skillSummaries.length > 0 && (
              <div className="flex flex-col justify-start gap-3 rounded-2xl border border-border bg-[color:var(--learner-panel-bg)] p-4 shadow-none">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    Đích kỹ năng
                  </span>
                  {progress &&
                    progress.summary.total > 0 &&
                    progress.summary.completed === progress.summary.total && (
                      <Badge
                        variant="success"
                        className="text-[11px]"
                        icon={<IconCircleCheck size={12} stroke={2} aria-hidden="true" />}
                      >
                        Hoàn thành toàn bộ chặng
                      </Badge>
                    )}
                </div>

                <div className="flex flex-col gap-3">
                  {skillSummaries.map((summary) => {
                    const theme = getLearnerSkillMeta(summary.skill);
                    const currentPct =
                      summary.currentScore !== null
                        ? Math.round(
                            (normalizeScore(summary.currentScore, activeRubric) ?? 0) * 100,
                          )
                        : Math.round((summary.progressRatio ?? 0) * 100);
                    const targetRatio =
                      summary.targetScore !== null
                        ? normalizeScore(summary.targetScore, activeRubric)
                        : null;
                    const targetPct =
                      targetRatio !== null
                        ? Math.min(98, Math.max(2, Math.round(targetRatio * 100)))
                        : null;
                    const readout =
                      summary.currentScore !== null && summary.targetScore !== null
                        ? `${formatNumberVi(summary.currentScore)} → ${formatScoreWithUnit(summary.targetScore, activeRubric)}`
                        : summary.targetScore !== null
                          ? `Đích ${formatScoreWithUnit(summary.targetScore, activeRubric)}`
                          : `${summary.completedCount}/${summary.itemCount} mục tiêu`;

                    return (
                      <div key={summary.skill} className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                            <span className={theme.textClass}>
                              {renderSkillIcon(summary.skill, 14)}
                            </span>
                            <span>{formatSkillLabel(summary.skill)}</span>
                          </span>
                          <span className="font-semibold text-foreground tabular-nums">
                            {readout}
                          </span>
                        </div>
                        <div
                          className="relative h-2 w-full rounded-full bg-secondary"
                          aria-hidden="true"
                        >
                          <div
                            className={cn(
                              'h-full rounded-full transition-opacity duration-200',
                              theme.barClass,
                            )}
                            style={{ width: `${currentPct}%` }}
                          />
                          {targetPct !== null && (
                            <span
                              className="absolute top-1/2 h-3.5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground/75"
                              style={{ left: `${targetPct}%` }}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        <JourneyPathMap
          enrollment={enrollment}
          plan={typedPlan}
          progress={progress}
          rubric={activeRubric}
          baselineAssessment={baselineAssessment}
          currentSkillScores={currentSkillScores}
          checkpoints={checkpoints}
          selectedNodeId={selectedNodeId}
          onSelectNode={handleSelectPathNode}
        />

        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h3 className="text-base font-semibold tracking-tight text-foreground">
                Chặng mục tiêu
              </h3>
              <span className="inline-flex items-center rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-secondary-foreground tabular-nums">
                {typedPlan.items.length} bước
              </span>
            </div>

            {showFilters && progress && (
              <ToggleGroup
                type="single"
                value={filter}
                onValueChange={(value) => {
                  if (value) setFilter(value as MilestoneFilter);
                }}
                aria-label="Lọc chặng mục tiêu"
              >
                <ToggleGroupItem value="all" className="px-3 text-xs">
                  Tất cả
                </ToggleGroupItem>
                <ToggleGroupItem value="in_progress" className="px-3 text-xs">
                  Đang học
                </ToggleGroupItem>
                <ToggleGroupItem value="completed" className="px-3 text-xs">
                  Hoàn thành
                </ToggleGroupItem>
                {progress.summary.overdue > 0 && (
                  <ToggleGroupItem value="overdue" className="px-3 text-xs">
                    Quá hạn
                  </ToggleGroupItem>
                )}
              </ToggleGroup>
            )}
          </div>

          {visibleItems.length === 0 ? (
            <div className="mt-4">
              <Empty
                action={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-xl"
                    onClick={() => setFilter('all')}
                  >
                    Hiện tất cả mục tiêu
                  </Button>
                }
              >
                Không có mục tiêu nào thuộc bộ lọc này.
              </Empty>
            </div>
          ) : (
            <ol className="plan-list relative m-0 mt-4 flex list-none flex-col gap-3 p-0">
              {visibleItems.map((item, index) => {
                const state = progress?.items.find((row) => row.item_id === item.id) as
                  StageItemWithRequirement | undefined;
                const visualState = resolveMilestoneState(state);
                const theme = getLearnerSkillMeta(item.skill);
                const requirement = state?.goal_requirement ?? item.goal_requirement ?? null;
                const qualifyingCount = state?.qualifying_evidence_count ?? 0;
                const ready =
                  requirement !== null && qualifyingCount >= requirement.min_evidence_count;
                const currentSkillScore = currentSkillScores.get(item.skill) ?? null;
                const relativeDate =
                  progress && item.target_date
                    ? formatRelativeTargetDate(
                        daysUntilTarget(item.target_date, progress.as_of_date),
                      )
                    : null;
                const isSpotlight = spotlightId === item.id;
                const isSelected = selectedNodeId === item.id;
                const hasConnector = index < visibleItems.length - 1;

                return (
                  <li
                    key={item.id}
                    id={'roadmap-item-' + item.id}
                    aria-label={'Mục tiêu ' + item.sequence_no}
                    className="relative flex items-stretch gap-3 sm:gap-4"
                  >
                    <div className="flex w-9 shrink-0 flex-col items-center pt-1">
                      <TimelineStepNode sequenceNo={item.sequence_no} state={visualState} />
                      {hasConnector && (
                        <span
                          aria-hidden="true"
                          className={cn(
                            'mt-1.5 w-0.5 flex-1 rounded-full',
                            visualState === 'completed' ? 'bg-learner-teal/45' : 'bg-border',
                          )}
                        />
                      )}
                    </div>

                    <div
                      className={cn(
                        'min-w-0 flex-1 rounded-2xl border p-4 transition-colors',
                        milestoneSurfaceClasses(visualState, isSelected),
                      )}
                    >
                      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                        <div className="flex min-w-0 flex-1 flex-col gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                                theme.chipClass,
                              )}
                            >
                              {renderSkillIcon(item.skill, 14)}
                              <span>{formatSkillLabel(item.skill)}</span>
                            </span>
                            {state && (
                              <Badge
                                variant={
                                  state.status === 'completed'
                                    ? 'success'
                                    : state.status === 'in_progress'
                                      ? 'info'
                                      : 'secondary'
                                }
                                className={cn('pill', state.status === 'completed' && 'positive')}
                              >
                                {stageNames[state.status]}
                              </Badge>
                            )}
                            {state?.overdue && (
                              <Badge
                                variant="destructive"
                                icon={<IconAlertTriangle size={12} stroke={2} aria-hidden="true" />}
                              >
                                Quá ngày dự kiến
                              </Badge>
                            )}
                          </div>

                          <h4 className="text-[15px] font-semibold leading-snug text-foreground">
                            {item.objective}
                          </h4>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                            {item.target_score !== null && (
                              <>
                                <span className="inline-flex items-center gap-1 font-medium text-foreground tabular-nums">
                                  <IconTargetArrow
                                    size={14}
                                    stroke={1.75}
                                    className="text-primary"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    Điểm mục tiêu{' '}
                                    {formatScoreWithUnit(item.target_score, activeRubric)}
                                  </span>
                                </span>
                                {currentSkillScore !== null && (
                                  <span className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 font-medium text-foreground tabular-nums">
                                    Hiện tại {formatNumberVi(currentSkillScore)}
                                  </span>
                                )}
                              </>
                            )}

                            {item.target_date ? (
                              <span className="inline-flex flex-wrap items-center gap-1.5 tabular-nums">
                                <IconCalendar size={14} stroke={1.75} aria-hidden="true" />
                                <span>{calendarDate(item.target_date)}</span>
                                {relativeDate && visualState !== 'completed' && (
                                  <span
                                    className={cn(
                                      'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold',
                                      relativeDate.tone === 'danger'
                                        ? 'bg-status-danger-bg text-status-danger-fg'
                                        : relativeDate.tone === 'warning'
                                          ? 'bg-status-warning-bg text-status-warning-fg'
                                          : 'bg-secondary text-muted-foreground',
                                    )}
                                  >
                                    {relativeDate.label}
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span>Chưa đặt ngày dự kiến</span>
                            )}
                          </div>

                          {requirement && (
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              <Badge
                                variant={ready ? 'success' : 'warning'}
                                className={cn('pill', ready ? 'positive' : 'pending')}
                                icon={
                                  ready ? (
                                    <IconCheck size={13} stroke={2} aria-hidden="true" />
                                  ) : (
                                    <IconClock size={13} stroke={2} aria-hidden="true" />
                                  )
                                }
                              >
                                {state
                                  ? `Bằng chứng: ${qualifyingCount}/${requirement.min_evidence_count} (${attainmentRequirementLabel(requirement.required_attainment)})`
                                  : `Yêu cầu: tối thiểu ${requirement.min_evidence_count} bằng chứng (${attainmentRequirementLabel(requirement.required_attainment)})`}
                              </Badge>
                              {state && (
                                <span className="text-xs text-muted-foreground">
                                  {ready
                                    ? 'Đủ điều kiện hoàn thành'
                                    : `Cần thêm ${requirement.min_evidence_count - qualifyingCount} bằng chứng`}
                                </span>
                              )}
                            </div>
                          )}

                          {state && (state.reason || state.updated_at) && (
                            <div className="rounded-xl border border-border/70 bg-background/80 px-3 py-2 text-xs text-muted-foreground">
                              {state.reason && <p className="text-foreground">{state.reason}</p>}
                              {state.updated_at && (
                                <small className="block tabular-nums">
                                  Cập nhật {fullDay(state.updated_at)} ·{' '}
                                  {timeLabel(state.updated_at)}
                                </small>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2 md:flex-col md:items-end">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="rounded-xl"
                            aria-label={'Xem bằng chứng · ' + item.objective}
                            onClick={() => setEvidenceItem(item.id)}
                          >
                            <IconFileCheck
                              data-icon="inline-start"
                              stroke={1.75}
                              aria-hidden="true"
                            />
                            <span>Xem bằng chứng</span>
                            {qualifyingCount > 0 && (
                              <span className="ml-0.5 inline-flex size-5 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold text-foreground tabular-nums">
                                {qualifyingCount}
                              </span>
                            )}
                          </Button>

                          {isPublished && (
                            <>
                              <Button
                                variant={isSpotlight ? 'default' : 'outline'}
                                size="sm"
                                className="rounded-xl"
                                asChild
                              >
                                <Link
                                  aria-label={'Tự luyện AI · ' + item.objective}
                                  to={buildPracticeHref(enrollment, item)}
                                >
                                  <IconMessageChatbot
                                    data-icon="inline-start"
                                    stroke={1.75}
                                    aria-hidden="true"
                                  />
                                  <span>Tự luyện AI</span>
                                </Link>
                              </Button>
                              <Button variant="outline" size="sm" className="rounded-xl" asChild>
                                <Link
                                  aria-label={'Sổ từ mục tiêu · ' + item.objective}
                                  to={buildVocabHref(enrollment, item)}
                                >
                                  <span>Sổ từ mục tiêu</span>
                                </Link>
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </Card>

      {evidenceItem && (
        <Modal
          title="Bằng chứng học tập"
          busy={evidenceBusy}
          close={() => {
            setEvidenceBusy(false);
            setEvidenceItem(undefined);
          }}
        >
          <GoalEvidence itemId={evidenceItem} editable={false} busyChanged={setEvidenceBusy} />
        </Modal>
      )}
    </>
  );
}
