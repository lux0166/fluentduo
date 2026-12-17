import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import {
  IconArrowRight,
  IconCalendar,
  IconChartRadar,
  IconCheck,
  IconChevronDown,
  IconCircle,
  IconCircleCheck,
  IconClipboardCheck,
  IconEdit,
  IconFlame,
  IconLock,
  IconMap2,
  IconPlayerPlay,
  IconVideo,
} from '@tabler/icons-react';
import {
  cacheStudentProfile,
  request,
  timeoutSignal,
  type Assignment,
  type Enrollment,
  type Input,
  type Lesson,
  type Output,
  type Plan,
  type StudentProfile,
} from './api';
import type { Assessment } from './assessment-data';
import { assignmentDeadline } from './assignment-state';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Textarea } from './components/ui/textarea';
import { errorCode, errorMessage } from './copy';
import { fullDay, timeRange } from './dates';
import { cn } from './lib/utils';
import {
  extractFrameworkProfile,
  extractFrameworkRoadmap,
  hasSkillLevelSpread,
  type PceRoadmapResponse,
} from './pce/pce-data';
import { PceRadarModalContent } from './pce/student-roadmap-view';
import type { ProgressTimelineOutput, StudySummaryOutput } from './progress-timeline-api';
import { ProgressTimelineChart } from './progress-timeline-chart';
import {
  buildImprovementAreas,
  buildRoadmapScoreboard,
  buildRoadmapStages,
  buildWeeklyRhythm,
  sanitizeRoadmapCopy,
  type RoadmapSkillKey,
} from './roadmap-hub-model';
import type { RubricMetadata } from './rubric-catalog';
import type { StageReport } from './stage-data';
import { Field, Modal, Notice } from './ui';

type RecommendationsOutput = Output<'/api/v1/ai-practice/recommendations'>;
type StudentPatchBody = Input<'/api/v1/students/{id}', 'patch'>;
type DailyPlanStep = StudySummaryOutput['daily_plan']['steps'][number];

const CEFR_OPTIONS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
type CefrOption = (typeof CEFR_OPTIONS)[number];
const WEEKLY_DAY_OPTIONS = [1, 2, 3, 4, 5, 6, 7] as const;

export interface StudentRoadmapProfileInput {
  user_id?: string | undefined;
  display_name?: string | undefined;
  target_description?: string | null | undefined;
  weekly_study_goal_days?: number | null | undefined;
  cefr_target?: StudentProfile['cefr_target'] | string | null | undefined;
  target_deadline?: string | null | undefined;
  version?: number | undefined;
}

export interface StudentRoadmapUpcomingLesson {
  lesson: Lesson;
  mentorName?: string | null | undefined;
}

export interface StudentRoadmapHubProps {
  enrollment: Enrollment;
  roadmap: PceRoadmapResponse | null;
  plan?: Plan | undefined;
  latestAssessment?: Assessment | undefined;
  rubric?: RubricMetadata | undefined;
  studentProfile?: StudentRoadmapProfileInput | null | undefined;
  onProfileUpdated?: ((updated?: StudentProfile) => void) | undefined;
  studySummary?: StudySummaryOutput | null | undefined;
  upcomingLesson?: StudentRoadmapUpcomingLesson | Lesson | null | undefined;
  pendingAssignments?: readonly Assignment[] | null | undefined;
  progressTimeline?: ProgressTimelineOutput | null | undefined;
  weakestSkills?: RecommendationsOutput['weakest_skills'] | null | undefined;
  stageProgress?: StageReport | null | undefined;
  testId?: string | undefined;
  children?: ReactNode | undefined;
}

function normalizeCefrOption(raw: string | null | undefined): CefrOption | null {
  if (!raw) return null;
  const upper = raw.trim().toUpperCase();
  return (CEFR_OPTIONS as readonly string[]).includes(upper) ? (upper as CefrOption) : null;
}

function normalizeCompareText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function dailyStepActionLabel(kind: DailyPlanStep['kind']): string {
  switch (kind) {
    case 'homework_due':
      return 'Làm bài';
    case 'review_cards':
      return 'Ôn ngay';
    case 'ai_practice':
      return 'Luyện ngay';
    case 'lesson_prep':
      return 'Xem buổi';
    case 'diagnostic_onboarding':
      return 'Đặt lịch';
    case 'reassessment_checkpoint':
      return 'Xem mốc';
    default:
      return 'Bắt đầu';
  }
}

function skillPillToneClass(skill: RoadmapSkillKey | null): string {
  switch (skill) {
    case 'listening':
      return 'border-transparent bg-learner-skill-listening-bg text-learner-skill-listening-fg';
    case 'reading':
      return 'border-transparent bg-learner-skill-reading-bg text-learner-skill-reading-fg';
    case 'writing':
      return 'border-transparent bg-learner-skill-writing-bg text-learner-skill-writing-fg';
    case 'speaking':
      return 'border-transparent bg-learner-skill-speaking-bg text-learner-skill-speaking-fg';
    default:
      return 'border-border bg-secondary text-secondary-foreground';
  }
}

function skillBarPercent(scoreLabel: string, measured: boolean): number | null {
  if (!measured) return null;
  const fracMatch = /^(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/.exec(scoreLabel);
  if (fracMatch?.[1] && fracMatch[2]) {
    const num = Number(fracMatch[1].replace(',', '.'));
    const den = Number(fracMatch[2].replace(',', '.'));
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Math.max(6, Math.min(100, Math.round((num / den) * 100)));
    }
  }
  const plainMatch = /^(\d+(?:[.,]\d+)?)/.exec(scoreLabel);
  if (plainMatch?.[1]) {
    const val = Number(plainMatch[1].replace(',', '.'));
    if (Number.isFinite(val)) {
      if (val <= 9) return Math.max(8, Math.min(100, Math.round((val / 9) * 100)));
      if (val <= 100) return Math.max(6, Math.min(100, Math.round(val)));
    }
  }
  return null;
}

function resolveUpcomingLessonEntry(
  input: StudentRoadmapUpcomingLesson | Lesson | null | undefined,
  fallbackMentorName: string | null | undefined,
): { lesson: Lesson; mentorName: string | null } | null {
  if (!input) return null;
  if ('lesson' in input) {
    return {
      lesson: input.lesson,
      mentorName: input.mentorName?.trim() || fallbackMentorName?.trim() || null,
    };
  }
  return {
    lesson: input,
    mentorName: fallbackMentorName?.trim() || null,
  };
}

function GoalEditModal({
  studentId,
  initialProfile,
  fallbackCefr,
  fallbackWeeklyDays,
  onClose,
  onSaved,
}: {
  studentId: string;
  initialProfile: StudentRoadmapProfileInput | null;
  fallbackCefr: CefrOption | null;
  fallbackWeeklyDays: number;
  onClose: () => void;
  onSaved: (updated: StudentProfile) => void;
}) {
  const [baseline, setBaseline] = useState<{
    cefr_target: CefrOption | null;
    weekly_study_goal_days: number;
    target_description: string;
    version: number | null;
  }>(() => ({
    cefr_target: normalizeCefrOption(initialProfile?.cefr_target),
    weekly_study_goal_days:
      typeof initialProfile?.weekly_study_goal_days === 'number' &&
      Number.isInteger(initialProfile.weekly_study_goal_days) &&
      initialProfile.weekly_study_goal_days >= 1 &&
      initialProfile.weekly_study_goal_days <= 7
        ? initialProfile.weekly_study_goal_days
        : fallbackWeeklyDays,
    target_description: initialProfile?.target_description?.trim() ?? '',
    version:
      typeof initialProfile?.version === 'number' && initialProfile.version >= 1
        ? initialProfile.version
        : null,
  }));

  const [cefrTarget, setCefrTarget] = useState<CefrOption | ''>(
    () => normalizeCefrOption(initialProfile?.cefr_target) ?? fallbackCefr ?? '',
  );
  const [weeklyDays, setWeeklyDays] = useState<number>(() =>
    typeof initialProfile?.weekly_study_goal_days === 'number' &&
    Number.isInteger(initialProfile.weekly_study_goal_days) &&
    initialProfile.weekly_study_goal_days >= 1 &&
    initialProfile.weekly_study_goal_days <= 7
      ? initialProfile.weekly_study_goal_days
      : fallbackWeeklyDays,
  );
  const [targetDescription, setTargetDescription] = useState<string>(
    () => initialProfile?.target_description ?? '',
  );
  const [loadingProfile, setLoadingProfile] = useState(
    () => !(typeof initialProfile?.version === 'number' && initialProfile.version >= 1),
  );
  const [saving, setSaving] = useState(false);
  const [fieldError, setFieldError] = useState<{
    target_description?: string;
    weekly_study_goal_days?: string;
  }>({});
  const [submitError, setSubmitError] = useState('');

  useEffect(() => {
    if (baseline.version !== null) return;
    const controller = new AbortController();
    setLoadingProfile(true);
    void request<StudentProfile>('/students/' + encodeURIComponent(studentId), {
      signal: controller.signal,
    })
      .then((fresh) => {
        if (controller.signal.aborted) return;
        cacheStudentProfile(fresh);
        const freshCefr = normalizeCefrOption(fresh.cefr_target);
        const freshDays =
          typeof fresh.weekly_study_goal_days === 'number' &&
          Number.isInteger(fresh.weekly_study_goal_days) &&
          fresh.weekly_study_goal_days >= 1 &&
          fresh.weekly_study_goal_days <= 7
            ? fresh.weekly_study_goal_days
            : fallbackWeeklyDays;
        setBaseline({
          cefr_target: freshCefr,
          weekly_study_goal_days: freshDays,
          target_description: fresh.target_description.trim(),
          version: fresh.version,
        });
        setCefrTarget(freshCefr ?? fallbackCefr ?? '');
        setWeeklyDays(freshDays);
        setTargetDescription(fresh.target_description);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setSubmitError(errorMessage(caught));
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingProfile(false);
        }
      });
    return () => controller.abort();
  }, [baseline.version, fallbackCefr, fallbackWeeklyDays, studentId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || loadingProfile) return;

    const trimmedDescription = targetDescription.trim();
    const nextCefr: CefrOption | null = cefrTarget || null;
    const nextErrors: { target_description?: string; weekly_study_goal_days?: string } = {};

    if (trimmedDescription.length > 2000) {
      nextErrors.target_description = 'Mục tiêu học không được dài quá 2.000 ký tự.';
    }
    if (!Number.isInteger(weeklyDays) || weeklyDays < 1 || weeklyDays > 7) {
      nextErrors.weekly_study_goal_days = 'Chọn từ 1 đến 7 ngày mỗi tuần.';
    }

    setFieldError(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    setSubmitError('');
    try {
      let currentBaseline = baseline;
      if (currentBaseline.version === null) {
        const fresh = await request<StudentProfile>('/students/' + encodeURIComponent(studentId), {
          signal: timeoutSignal(),
        });
        cacheStudentProfile(fresh);
        currentBaseline = {
          cefr_target: normalizeCefrOption(fresh.cefr_target),
          weekly_study_goal_days:
            typeof fresh.weekly_study_goal_days === 'number' &&
            fresh.weekly_study_goal_days >= 1 &&
            fresh.weekly_study_goal_days <= 7
              ? fresh.weekly_study_goal_days
              : 4,
          target_description: fresh.target_description.trim(),
          version: fresh.version,
        };
        setBaseline(currentBaseline);
      }

      const buildPatch = (base: typeof currentBaseline): StudentPatchBody | null => {
        if (base.version === null) return null;
        const cefrChanged = nextCefr !== base.cefr_target;
        const daysChanged = weeklyDays !== base.weekly_study_goal_days;
        const descChanged = trimmedDescription !== base.target_description;
        if (!cefrChanged && !daysChanged && !descChanged) return null;
        return {
          version: base.version,
          ...(cefrChanged && { cefr_target: nextCefr }),
          ...(daysChanged && { weekly_study_goal_days: weeklyDays }),
          ...(descChanged && { target_description: trimmedDescription }),
        };
      };

      const body = buildPatch(currentBaseline);
      if (!body) {
        setSubmitError('Chưa có thay đổi nào để lưu.');
        setSaving(false);
        return;
      }

      const sendPatch = async (payload: StudentPatchBody) => {
        const updated = await request<StudentProfile>(
          '/students/' + encodeURIComponent(studentId),
          {
            method: 'PATCH',
            body: payload,
          },
        );
        cacheStudentProfile(updated);
        return updated;
      };

      let updated: StudentProfile;
      try {
        updated = await sendPatch(body);
      } catch (caught: unknown) {
        if (errorCode(caught) === 'VERSION_CONFLICT') {
          const fresh = await request<StudentProfile>(
            '/students/' + encodeURIComponent(studentId),
            { signal: timeoutSignal() },
          );
          cacheStudentProfile(fresh);
          const refreshedBaseline = {
            cefr_target: normalizeCefrOption(fresh.cefr_target),
            weekly_study_goal_days:
              typeof fresh.weekly_study_goal_days === 'number' &&
              fresh.weekly_study_goal_days >= 1 &&
              fresh.weekly_study_goal_days <= 7
                ? fresh.weekly_study_goal_days
                : 4,
            target_description: fresh.target_description.trim(),
            version: fresh.version,
          };
          setBaseline(refreshedBaseline);
          const retryBody = buildPatch(refreshedBaseline);
          if (!retryBody) {
            onSaved(fresh);
            return;
          }
          updated = await sendPatch(retryBody);
        } else {
          throw caught;
        }
      }

      onSaved(updated);
    } catch (caught: unknown) {
      setSubmitError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  const locked = saving || loadingProfile;

  return (
    <Modal
      title="Sửa mục tiêu học"
      initialFocusId="roadmap-goal-description"
      busy={saving}
      close={onClose}
    >
      <form className="grid gap-4" noValidate onSubmit={(event) => void handleSubmit(event)}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field id="roadmap-goal-cefr" label="Trình độ CEFR mục tiêu">
            <select
              id="roadmap-goal-cefr"
              disabled={locked}
              value={cefrTarget}
              onChange={(event) => setCefrTarget(event.target.value as CefrOption | '')}
              className="min-h-11 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Chưa chọn</option>
              {CEFR_OPTIONS.map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
          </Field>

          <Field
            id="roadmap-goal-days"
            label="Số ngày học mỗi tuần"
            error={fieldError.weekly_study_goal_days}
          >
            <select
              id="roadmap-goal-days"
              disabled={locked}
              value={String(weeklyDays)}
              onChange={(event) => setWeeklyDays(Number(event.target.value))}
              className="min-h-11 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground tabular-nums focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
            >
              {WEEKLY_DAY_OPTIONS.map((days) => (
                <option key={days} value={days}>
                  {days} ngày/tuần
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field
          id="roadmap-goal-description"
          label="Mô tả mục tiêu"
          help="Tối đa 2.000 ký tự."
          error={fieldError.target_description}
        >
          <Textarea
            id="roadmap-goal-description"
            rows={3}
            maxLength={2000}
            disabled={locked}
            value={targetDescription}
            onChange={(event) => setTargetDescription(event.target.value)}
            aria-invalid={Boolean(fieldError.target_description)}
          />
        </Field>

        {submitError && <Notice error>{submitError}</Notice>}

        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={saving}
            onClick={onClose}
          >
            Hủy
          </Button>
          <Button type="submit" className="min-h-11" disabled={locked}>
            {saving ? 'Đang lưu…' : 'Lưu mục tiêu'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function StudentRoadmapHub({
  enrollment,
  roadmap,
  plan,
  latestAssessment,
  rubric,
  studentProfile,
  onProfileUpdated,
  studySummary,
  upcomingLesson,
  pendingAssignments,
  progressTimeline,
  weakestSkills,
  stageProgress,
  testId,
  children,
}: StudentRoadmapHubProps) {
  const location = useLocation();
  const returnTo = `${location.pathname}${location.search}`;
  const newTabHintId = useId();
  const [editGoalOpen, setEditGoalOpen] = useState(false);
  const [radarOpen, setRadarOpen] = useState(false);
  const [expandedStageSelection, setExpandedStageSelection] = useState<string | null>(null);
  const [savedProfileState, setSavedProfileState] = useState<{
    studentId: string;
    profile: StudentProfile;
  } | null>(null);

  const effectiveProfile: StudentRoadmapProfileInput | null =
    savedProfileState?.studentId === enrollment.student_id
      ? savedProfileState.profile
      : (studentProfile ?? null);

  const normalizedProfileForModel = effectiveProfile
    ? {
        target_description: effectiveProfile.target_description ?? '',
        cefr_target: normalizeCefrOption(effectiveProfile.cefr_target),
        target_deadline: effectiveProfile.target_deadline ?? null,
        weekly_study_goal_days:
          typeof effectiveProfile.weekly_study_goal_days === 'number' &&
          Number.isFinite(effectiveProfile.weekly_study_goal_days)
            ? effectiveProfile.weekly_study_goal_days
            : 4,
      }
    : null;

  const studentVisibleRoadmap: PceRoadmapResponse | null = roadmap
    ? {
        ...roadmap,
        modules: roadmap.modules.filter(
          (mod) => mod.status === 'approved' || mod.status === 'completed',
        ),
        packages: roadmap.packages.filter(
          (pkg) => pkg.review_status === 'approved' || pkg.review_status === 'auto_released',
        ),
      }
    : null;

  const scoreboard = buildRoadmapScoreboard({
    roadmap: studentVisibleRoadmap,
    latestAssessment,
    rubric,
    studentProfile: normalizedProfileForModel,
    plan,
    stageReport: stageProgress,
    studySummary,
    hasEnrollment: true,
  });

  const stageModel = buildRoadmapStages({
    roadmap: studentVisibleRoadmap,
    plan,
    stageReport: stageProgress,
    studySummary,
    latestAssessment,
    rubric,
  });

  const profileGoalDays =
    typeof effectiveProfile?.weekly_study_goal_days === 'number' &&
    Number.isInteger(effectiveProfile.weekly_study_goal_days) &&
    effectiveProfile.weekly_study_goal_days >= 1 &&
    effectiveProfile.weekly_study_goal_days <= 7
      ? effectiveProfile.weekly_study_goal_days
      : null;

  const studySummaryForWeekly =
    studySummary && studySummary.weekly_goal && profileGoalDays !== null
      ? {
          ...studySummary,
          weekly_goal: {
            ...studySummary.weekly_goal,
            target_days: profileGoalDays,
            remaining_days: Math.max(0, profileGoalDays - studySummary.weekly_goal.active_days),
            goal_met: studySummary.weekly_goal.active_days >= profileGoalDays,
          },
        }
      : studySummary;

  const weeklyRhythm = buildWeeklyRhythm(
    studySummaryForWeekly,
    profileGoalDays ?? scoreboard.weeklySessions,
  );

  const improvementAreas = buildImprovementAreas({
    enrollmentId: enrollment.id,
    roadmap: studentVisibleRoadmap,
    weakestSkills,
    maxItems: 4,
  });

  const framework = studentVisibleRoadmap?.framework ?? null;
  const pceProfile = extractFrameworkProfile(framework);
  const pceRoadmapData = extractFrameworkRoadmap(framework);
  const roadmapSummary = sanitizeRoadmapCopy(pceRoadmapData?.summary);
  const hasLevelSpread = framework ? hasSkillLevelSpread(pceProfile, framework.entry_cefr) : false;

  const defaultOpenStageId =
    stageModel.stages[stageModel.activeStageIndex]?.id ?? stageModel.stages[0]?.id ?? null;
  const resolvedOpenStageId =
    expandedStageSelection === '__none__' ? null : (expandedStageSelection ?? defaultOpenStageId);
  const journeyPercent =
    stageModel.totalCount > 0
      ? Math.round(
          ((stageModel.completedCount + (stageModel.activeStageIndex >= 0 ? 0.25 : 0)) /
            stageModel.totalCount) *
            100,
        )
      : 0;

  const dailySteps = studySummary?.daily_plan?.steps ?? [];
  const totalDailySteps = studySummary?.daily_plan?.total_steps ?? dailySteps.length;
  const completedDailySteps =
    studySummary?.daily_plan?.completed_steps ??
    dailySteps.filter((step) => step.status === 'completed').length;
  const allDailyStepsDone = totalDailySteps > 0 && completedDailySteps >= totalDailySteps;

  const paceBadge: { label: string; variant: 'success' | 'warning' | 'info' } | null = studySummary
    ? allDailyStepsDone
      ? { label: 'Đã xong hôm nay', variant: 'success' }
      : weeklyRhythm.paceStatus === 'behind'
        ? { label: 'Đang chậm', variant: 'warning' }
        : { label: 'Đúng tiến độ', variant: 'info' }
    : null;

  const vocabDeck = studySummary?.vocab_deck ?? null;
  const vocabDueCount = vocabDeck?.due_count ?? 0;
  const vocabTotalCards = (vocabDeck?.active_count ?? 0) + (vocabDeck?.mastered_count ?? 0);

  const nextLessonEntry = resolveUpcomingLessonEntry(
    upcomingLesson,
    enrollment.mentor_display_name,
  );
  const pendingList = pendingAssignments ?? [];
  const visibleAssignments = pendingList.slice(0, 2);

  const enrollmentParam = encodeURIComponent(enrollment.id);
  const practiceBaseHref = `/student/tu-luyen?ho-so=${enrollmentParam}`;
  const vocabHref = `/student/tu-luyen?ho-so=${enrollmentParam}&muc=so-tu`;
  const scheduleHref = `/student/lich-hoc?ho-so=${enrollmentParam}`;
  const journalHref = `/student/lich-su-hoc?ho-so=${enrollmentParam}`;
  const competencyHref = `/student/nang-luc?ho-so=${enrollmentParam}`;
  const assignmentsHref = `/student/bai-tap?ho-so=${enrollmentParam}`;
  const progressHref = `/student/tien-bo?ho-so=${enrollmentParam}`;

  const timelinePoints = progressTimeline?.points ?? [];
  const hasTimelineChart = Boolean(progressTimeline && timelinePoints.length >= 2);
  const firstPendingStepId = dailySteps.find((step) => step.status !== 'completed')?.step_id;

  const hasTimelineMeta =
    scoreboard.totalWeeks !== null ||
    scoreboard.weeklySessions !== null ||
    scoreboard.remainingDays !== null;

  const stageCounterLabel =
    stageModel.currentWeek !== null && stageModel.totalWeeks !== null
      ? `Tuần ${stageModel.currentWeek}/${stageModel.totalWeeks}`
      : stageModel.totalCount > 0
        ? `Chặng ${stageModel.activeStageIndex >= 0 ? stageModel.activeStageIndex + 1 : stageModel.totalCount}/${stageModel.totalCount}`
        : null;

  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid={testId}>
      <span id={newTabHintId} className="sr-only">
        Mở trong tab mới
      </span>

      {/* Section 1: Compact Journey Header Banner */}
      <section
        data-testid="roadmap-scoreboard"
        aria-label="Mục tiêu và năng lực hiện tại"
        className="overflow-hidden rounded-xl border border-border bg-[color:var(--learner-surface-card)]"
      >
        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between sm:px-5 sm:py-4">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-full bg-accent-brand/12 px-2.5 py-0.5 text-xs font-bold tracking-tight text-[color:var(--brand-coral)] tabular-nums">
                {scoreboard.currentLabel} → {scoreboard.targetLabel}
              </span>
              <h2 className="m-0 text-lg font-semibold leading-snug tracking-tight text-foreground sm:text-xl">
                {scoreboard.title}
              </h2>
              {scoreboard.statusBadge && (
                <Badge variant={scoreboard.statusBadge.tone}>{scoreboard.statusBadge.label}</Badge>
              )}
            </div>

            {roadmapSummary &&
              normalizeCompareText(roadmapSummary) !== normalizeCompareText(scoreboard.title) && (
                <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                  {roadmapSummary}
                </p>
              )}

            {hasTimelineMeta && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                {scoreboard.totalWeeks !== null && (
                  <span>Dự kiến {scoreboard.totalWeeks} tuần</span>
                )}
                {scoreboard.weeklySessions !== null && (
                  <span>{scoreboard.weeklySessions} buổi/tuần</span>
                )}
                {scoreboard.remainingDays !== null && (
                  <span>
                    {scoreboard.remainingDays > 0
                      ? `Còn ${scoreboard.remainingDays} ngày`
                      : scoreboard.remainingDays === 0
                        ? 'Đến hạn hôm nay'
                        : `Quá hạn ${Math.abs(scoreboard.remainingDays)} ngày`}
                  </span>
                )}
                {stageModel.totalCount > 0 && (
                  <span className="font-medium text-foreground">
                    Tiến độ lộ trình: {stageModel.completedCount}/{stageModel.totalCount} chặng
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11"
              data-testid="roadmap-edit-goal-btn"
              onClick={() => setEditGoalOpen(true)}
            >
              <IconEdit data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              <span>Sửa mục tiêu</span>
            </Button>

            {framework ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-11"
                data-testid="roadmap-radar-toggle-btn"
                onClick={() => setRadarOpen(true)}
              >
                <IconChartRadar data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                <span>Hồ sơ năng lực</span>
              </Button>
            ) : (
              <Button variant="ghost" size="sm" className="min-h-11" asChild>
                <Link to={competencyHref}>
                  <IconChartRadar data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                  <span>Hồ sơ năng lực</span>
                </Link>
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-px border-t border-border bg-border lg:grid-cols-4">
          {scoreboard.skills.map((cell) => {
            const pct = skillBarPercent(cell.scoreLabel, cell.measured);
            return (
              <div
                key={cell.skill}
                className="flex min-w-0 flex-col justify-between gap-1.5 bg-[color:var(--learner-surface-card)] px-4 py-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">{cell.label}</span>
                  {cell.measured && cell.cefrLabel ? (
                    <Badge variant="outline" className="px-2 py-0 text-xs tabular-nums">
                      {cell.cefrLabel}
                    </Badge>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">{cell.helperText}</span>
                  )}
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <span
                    className={cn(
                      'text-sm font-semibold tracking-tight tabular-nums',
                      cell.measured ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  >
                    {cell.scoreLabel}
                  </span>
                  {cell.measured && (
                    <span className="truncate text-[11px] text-muted-foreground">
                      {cell.helperText}
                    </span>
                  )}
                </div>

                <div
                  className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
                  aria-hidden="true"
                >
                  {pct !== null && (
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {framework && hasLevelSpread && (
          <div className="border-t border-border bg-muted/30 px-4 py-2 text-xs text-muted-foreground sm:px-5">
            Trình độ chung {framework.entry_cefr} tính trên toàn bài; từng kỹ năng có thể cao hoặc
            thấp hơn.
          </div>
        )}
      </section>

      {/* Section 2: 2-Column Interactive Roadmap Workspace (Left: Learning Path, Right: Sticky Next Actions) */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.85fr)]">
        {/* Left Primary Column: Connected Interactive Learning Path */}
        <div className="flex min-w-0 flex-col gap-4">
          <section
            data-testid="roadmap-stages-section"
            aria-label="Các giai đoạn"
            className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-[color:var(--learner-surface-card)] p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-accent-brand/12 text-[color:var(--brand-coral)]"
                >
                  <IconMap2 size={17} stroke={1.9} />
                </span>
                <div className="flex flex-col">
                  <h2 className="m-0 text-base font-semibold tracking-tight text-foreground">
                    Bản đồ lộ trình học
                  </h2>
                  {stageModel.stages.length > 0 && (
                    <span className="text-xs text-muted-foreground">
                      Bấm từng chặng để xem bài sẽ học tiếp theo và luyện ngay
                    </span>
                  )}
                </div>
              </div>
              {stageCounterLabel && (
                <div className="flex items-center gap-2 tabular-nums">
                  <span className="text-xs font-semibold text-foreground">{stageCounterLabel}</span>
                  {stageModel.totalCount > 0 && (
                    <Badge variant="outline" className="text-xs">
                      {journeyPercent}%
                    </Badge>
                  )}
                </div>
              )}
            </div>

            {stageModel.stages.length > 0 ? (
              <>
                <div className="flex gap-1.5" aria-hidden="true">
                  {stageModel.stages.map((stage) => (
                    <span
                      key={stage.id}
                      className={cn(
                        'h-2 flex-1 rounded-full transition-colors duration-200',
                        stage.state === 'completed'
                          ? 'bg-primary'
                          : stage.state === 'current'
                            ? 'bg-accent-brand'
                            : 'bg-muted',
                      )}
                    />
                  ))}
                </div>

                <ol
                  aria-label="Các giai đoạn lộ trình"
                  className="m-0 flex list-none flex-col gap-3 p-0"
                >
                  {stageModel.stages.map((stage, stagePos) => {
                    const isCurrent = stage.state === 'current';
                    const isCompleted = stage.state === 'completed';
                    const isLast = stagePos === stageModel.stages.length - 1;
                    const isExpanded = resolvedOpenStageId === stage.id;
                    const stagePracticeHref = stage.primarySkill
                      ? `/student/tu-luyen?ho-so=${enrollmentParam}&ky-nang=${stage.primarySkill}`
                      : practiceBaseHref;
                    const stepTitleKeys = new Set(
                      stage.steps.map((step) => normalizeCompareText(step.title)),
                    );
                    const distinctObjectives = stage.objectives.filter(
                      (obj) => !stepTitleKeys.has(normalizeCompareText(obj)),
                    );

                    return (
                      <li
                        key={stage.id}
                        data-stage-state={stage.state}
                        aria-current={isCurrent ? 'step' : undefined}
                        className="relative flex min-w-0 gap-3"
                      >
                        {/* Left Milestone Rail */}
                        <div className="flex shrink-0 flex-col items-center" aria-hidden="true">
                          <span
                            className={cn(
                              'flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums transition-colors',
                              isCompleted
                                ? 'bg-primary text-primary-foreground'
                                : isCurrent
                                  ? 'bg-[color:var(--brand-coral)] text-[color:var(--fd-color-on-ink)] ring-4 ring-accent-brand/15'
                                  : 'border-2 border-border bg-card text-muted-foreground',
                            )}
                          >
                            {isCompleted ? <IconCheck size={16} stroke={2.4} /> : stage.index}
                          </span>
                          {!isLast && (
                            <span
                              className={cn(
                                'mt-1.5 w-0.5 flex-1 rounded-full',
                                isCompleted ? 'bg-primary/45' : 'bg-border',
                              )}
                            />
                          )}
                        </div>

                        {/* Interactive Stage Card */}
                        <div
                          className={cn(
                            'flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border transition-colors duration-150',
                            isCurrent
                              ? 'border-accent-brand/55 bg-accent-brand/[0.04] shadow-xs'
                              : isCompleted
                                ? 'border-primary/30 bg-card'
                                : 'border-border bg-card',
                          )}
                        >
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            data-testid={`roadmap-stage-toggle-${stage.index}`}
                            onClick={() =>
                              setExpandedStageSelection(isExpanded ? '__none__' : stage.id)
                            }
                            className="flex min-h-11 w-full cursor-pointer items-start justify-between gap-3 p-4 text-left transition-colors hover:bg-muted/30 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                              <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                                <span
                                  className={cn(
                                    'pce-module-code font-semibold',
                                    isCurrent ? 'text-[color:var(--brand-coral)]' : 'text-primary',
                                  )}
                                >
                                  Chặng {stage.index}
                                </span>
                                {stage.weekRangeLabel && (
                                  <span className="text-muted-foreground">
                                    {stage.weekRangeLabel}
                                  </span>
                                )}
                                {stage.lessonsCount !== null && (
                                  <span className="text-muted-foreground">
                                    · {stage.lessonsCount} buổi
                                  </span>
                                )}
                                {isCurrent ? (
                                  <span className="inline-flex items-center rounded-full bg-[color:var(--brand-coral)] px-2.5 py-0.5 text-[11px] font-semibold text-[color:var(--fd-color-on-ink)] whitespace-nowrap">
                                    Đang học
                                  </span>
                                ) : isCompleted ? (
                                  <Badge variant="success">Hoàn thành</Badge>
                                ) : null}
                                {stage.targetCefr && (
                                  <Badge variant="outline" className="px-2 py-0 text-[11px]">
                                    Đích {stage.targetCefr}
                                  </Badge>
                                )}
                              </div>

                              <h3 className="m-0 text-sm font-semibold leading-snug text-foreground sm:text-[15px]">
                                {stage.title}
                              </h3>

                              {stage.focusSkills.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                  {stage.focusSkills.slice(0, 3).map((sk) => (
                                    <Badge
                                      key={`${stage.id}-${sk.label}`}
                                      variant="outline"
                                      className={cn(
                                        'px-2 py-0 text-[11px]',
                                        skillPillToneClass(sk.key),
                                      )}
                                    >
                                      {sk.label}
                                    </Badge>
                                  ))}
                                </div>
                              )}

                              {stage.outcomeLabel && (
                                <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                                  {stage.outcomeLabel}
                                </p>
                              )}
                            </div>

                            <IconChevronDown
                              size={18}
                              stroke={1.85}
                              aria-hidden="true"
                              className={cn(
                                'mt-1 shrink-0 text-muted-foreground transition-transform duration-200',
                                isExpanded && 'rotate-180 text-foreground',
                              )}
                            />
                          </button>

                          {isExpanded && (
                            <div
                              data-testid={`roadmap-stage-body-${stage.index}`}
                              className="flex flex-col gap-3.5 border-t border-border/80 bg-card/85 px-4 py-3.5"
                            >
                              {stage.steps.length > 0 && (
                                <div className="flex flex-col gap-2">
                                  <span className="text-xs font-semibold text-foreground">
                                    Nội dung sẽ học trong chặng {stage.index}
                                  </span>
                                  <ul className="m-0 flex list-none flex-col divide-y divide-border/70 overflow-hidden rounded-lg border border-border/70 bg-card p-0">
                                    {stage.steps.map((step) => {
                                      const isNextStep = step.status === 'next';
                                      const isStepDone = step.status === 'completed';
                                      const stepHref = step.skill
                                        ? `/student/tu-luyen?ho-so=${enrollmentParam}&ky-nang=${step.skill}`
                                        : stagePracticeHref;

                                      return (
                                        <li
                                          key={step.id}
                                          className={cn(
                                            'flex flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 transition-colors',
                                            isNextStep
                                              ? 'bg-accent-brand/[0.05]'
                                              : 'bg-transparent',
                                          )}
                                        >
                                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                            <span
                                              aria-hidden="true"
                                              className={cn(
                                                'flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums',
                                                isStepDone
                                                  ? 'bg-primary text-primary-foreground'
                                                  : isNextStep
                                                    ? 'bg-[color:var(--brand-coral)] text-[color:var(--fd-color-on-ink)]'
                                                    : 'border border-border bg-card text-muted-foreground',
                                              )}
                                            >
                                              {isStepDone ? (
                                                <IconCheck size={13} stroke={2.4} />
                                              ) : isNextStep ? (
                                                <IconPlayerPlay size={11} stroke={2.4} />
                                              ) : (
                                                step.index
                                              )}
                                            </span>
                                            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                                              <span
                                                className={cn(
                                                  'text-xs font-medium leading-snug sm:text-sm',
                                                  isStepDone
                                                    ? 'text-muted-foreground line-through'
                                                    : 'text-foreground',
                                                )}
                                              >
                                                {step.title}
                                              </span>
                                              {isNextStep && (
                                                <Badge
                                                  variant="info"
                                                  className="px-2 py-0 text-[11px]"
                                                >
                                                  Bước tiếp theo
                                                </Badge>
                                              )}
                                              {step.skillLabel && (
                                                <span className="text-[11px] text-muted-foreground">
                                                  · {step.skillLabel}
                                                </span>
                                              )}
                                            </div>
                                          </div>

                                          {!isStepDone && (isCurrent || isNextStep) && (
                                            <Button
                                              variant={isNextStep ? 'default' : 'outline'}
                                              size="sm"
                                              className="min-h-11 shrink-0"
                                              asChild
                                            >
                                              <Link to={stepHref} state={{ returnTo }}>
                                                <span>
                                                  {isNextStep ? 'Luyện bước này' : 'Luyện'}
                                                </span>
                                                <IconArrowRight
                                                  data-icon="inline-end"
                                                  stroke={1.8}
                                                  aria-hidden="true"
                                                />
                                              </Link>
                                            </Button>
                                          )}
                                        </li>
                                      );
                                    })}
                                  </ul>
                                </div>
                              )}

                              <div
                                data-testid={`roadmap-stage-eval-checkpoint-${stage.index}`}
                                className={cn(
                                  'flex flex-wrap items-center justify-between gap-2.5 rounded-lg border px-3 py-2.5',
                                  isCompleted
                                    ? 'border-primary/25 bg-primary/5'
                                    : 'border-border/70 bg-muted/35',
                                )}
                              >
                                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                                  <span
                                    aria-hidden="true"
                                    className={cn(
                                      'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full',
                                      isCompleted
                                        ? 'bg-primary text-primary-foreground'
                                        : 'border border-border bg-card text-muted-foreground',
                                    )}
                                  >
                                    {isCompleted ? (
                                      <IconClipboardCheck size={13} stroke={2.1} />
                                    ) : (
                                      <IconLock size={13} stroke={2} />
                                    )}
                                  </span>
                                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                    <span className="text-xs font-semibold text-foreground">
                                      Bài kiểm tra cuối Chặng {stage.index}
                                    </span>
                                    <span className="text-[11px] leading-relaxed text-muted-foreground">
                                      {isCompleted
                                        ? 'Đã hoàn thành đánh giá cuối chặng.'
                                        : stage.isPreviewOnly
                                          ? 'Mở khóa sau khi giáo viên duyệt chặng và phát đề kiểm tra.'
                                          : isLast
                                            ? 'Giáo viên giao đề khi học xong chặng để mở Báo cáo năng lực & lộ trình bậc tiếp theo.'
                                            : `Giáo viên giao đề khi học xong chặng để AI tự điều chỉnh Chặng ${stage.index + 1}.`}
                                    </span>
                                  </div>
                                </div>
                                <Badge
                                  variant={isCompleted ? 'success' : 'outline'}
                                  className="shrink-0 text-[11px]"
                                >
                                  {isCompleted
                                    ? 'Đã đạt'
                                    : stage.isPreviewOnly
                                      ? 'Chờ mở khóa'
                                      : 'Chờ giáo viên giao'}
                                </Badge>
                              </div>

                              {distinctObjectives.length > 0 && (
                                <div className="flex flex-col gap-1.5">
                                  <span className="text-xs font-semibold text-foreground">
                                    Kết quả đầu ra chặng {stage.index}
                                  </span>
                                  <ul className="m-0 flex list-none flex-col gap-1 p-0">
                                    {distinctObjectives.map((obj) => (
                                      <li
                                        key={obj}
                                        className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground"
                                      >
                                        <IconCircleCheck
                                          size={14}
                                          stroke={1.9}
                                          className="mt-0.5 shrink-0 text-primary"
                                          aria-hidden="true"
                                        />
                                        <span>{obj}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/80 pt-3">
                                {stage.currentPercent !== null && stage.targetPercent !== null ? (
                                  <div className="flex min-w-[160px] flex-1 flex-col gap-1">
                                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                                      <span className="text-muted-foreground">Mức hiện tại</span>
                                      <span className="font-medium text-foreground">
                                        {stage.currentPercent}% →{' '}
                                        {stage.targetCefr ?? `${stage.targetPercent}%`}
                                      </span>
                                    </div>
                                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                      <div
                                        className={cn(
                                          'h-full rounded-full',
                                          isCurrent ? 'bg-accent-brand' : 'bg-primary',
                                        )}
                                        style={{
                                          width: `${Math.max(4, Math.min(100, stage.currentPercent))}%`,
                                        }}
                                      />
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-xs text-muted-foreground">
                                    {stage.isPreviewOnly
                                      ? 'Khung đề xuất AI · Giáo viên xác nhận chi tiết sau buổi 1–1'
                                      : 'Đã mở theo lộ trình học của bạn'}
                                  </span>
                                )}

                                <Button
                                  variant={isCurrent ? 'default' : 'outline'}
                                  size="sm"
                                  className="min-h-11 shrink-0"
                                  asChild
                                >
                                  <Link to={stagePracticeHref} state={{ returnTo }}>
                                    <span>Luyện chặng {stage.index}</span>
                                    <IconArrowRight
                                      data-icon="inline-end"
                                      stroke={1.8}
                                      aria-hidden="true"
                                    />
                                  </Link>
                                </Button>
                              </div>
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </>
            ) : (
              <p className="m-0 text-sm text-muted-foreground">
                Chưa có giai đoạn lộ trình nào được thiết lập cho hồ sơ này.
              </p>
            )}
          </section>

          {children}

          {/* Insights: Weaknesses & Progress Timeline */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <section
              data-testid="roadmap-weaknesses-card"
              aria-label="Cần cải thiện"
              className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-[color:var(--learner-surface-card)] p-4 sm:p-5"
            >
              <h2 className="m-0 text-base font-semibold tracking-tight text-foreground">
                Cần cải thiện
              </h2>

              {improvementAreas.length > 0 ? (
                <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
                  {improvementAreas.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
                    >
                      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                        <Badge variant="outline" className={skillPillToneClass(item.skill)}>
                          {item.skillLabel}
                        </Badge>
                        <span className="text-sm font-medium leading-snug text-foreground">
                          {item.label}
                        </span>
                      </div>
                      <Button variant="outline" size="sm" className="min-h-11 shrink-0" asChild>
                        <Link to={item.practiceHref} state={{ returnTo }}>
                          Luyện ngay
                        </Link>
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="flex flex-1 flex-col items-start justify-between gap-3">
                  <p className="m-0 text-sm leading-relaxed text-muted-foreground">
                    Chưa ghi nhận điểm yếu cụ thể. Hoàn thành bài đánh giá hoặc phiên tự luyện để
                    nhận gợi ý trọng tâm.
                  </p>
                  <Button variant="outline" size="sm" className="min-h-11" asChild>
                    <Link to={practiceBaseHref}>Tự luyện ngay</Link>
                  </Button>
                </div>
              )}
            </section>

            <section
              data-testid="roadmap-progress-card"
              aria-label="Tiến bộ theo thời gian"
              className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-[color:var(--learner-surface-card)] p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="m-0 text-base font-semibold tracking-tight text-foreground">
                  Tiến bộ theo thời gian
                </h2>
                <Link
                  to={progressHref}
                  className="inline-flex min-h-11 items-center gap-1 rounded-md px-1 text-xs font-medium text-primary underline-offset-4 transition-colors duration-150 hover:underline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>Xem chi tiết tiến bộ</span>
                  <IconArrowRight size={14} stroke={1.8} aria-hidden="true" />
                </Link>
              </div>

              {hasTimelineChart && progressTimeline ? (
                <ProgressTimelineChart
                  timeline={progressTimeline}
                  enrollmentId={enrollment.id}
                  role="student"
                  compact
                />
              ) : (
                <div className="flex flex-1 flex-col justify-center rounded-lg bg-muted/35 p-4">
                  <p className="m-0 text-sm leading-relaxed text-muted-foreground">
                    {timelinePoints.length === 1 && timelinePoints[0]
                      ? `Đã ghi nhận 1 mốc đánh giá (${timelinePoints[0].label}). Biểu đồ xu hướng sẽ hiển thị khi có từ 2 mốc trở lên.`
                      : 'Chưa đủ dữ liệu để vẽ xu hướng. Biểu đồ sẽ cập nhật sau ít nhất 2 mốc đánh giá hoặc bài kiểm tra.'}
                  </p>
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Right Sticky Companion Column: Unified Hairline Panel for Next Steps, 1-1 Session, Vocab & Weekly Rhythm */}
        <aside
          aria-label="Hành động hôm nay và lớp 1–1"
          className="flex min-w-0 flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-[color:var(--learner-surface-card)] lg:sticky lg:top-4"
        >
          <section
            data-testid="roadmap-today-tasks"
            aria-label="Việc hôm nay"
            className="flex min-w-0 flex-col gap-3 p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="m-0 text-base font-semibold tracking-tight text-foreground">
                Bước tiếp theo hôm nay
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                {totalDailySteps > 0 && (
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">
                    {completedDailySteps}/{totalDailySteps} việc
                  </span>
                )}
                {paceBadge && <Badge variant={paceBadge.variant}>{paceBadge.label}</Badge>}
              </div>
            </div>

            {dailySteps.length > 0 ? (
              <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">
                {dailySteps.map((step) => {
                  const done = step.status === 'completed';
                  const cleanTitle = sanitizeRoadmapCopy(step.title) || step.title;
                  const cleanDetail = sanitizeRoadmapCopy(step.detail);
                  const showDetail =
                    Boolean(cleanDetail) &&
                    normalizeCompareText(cleanDetail) !== normalizeCompareText(cleanTitle);
                  const isPrimaryStep = !done && step.step_id === firstPendingStepId;

                  return (
                    <li
                      key={step.step_id}
                      className="flex flex-wrap items-center justify-between gap-2.5 py-3 first:pt-1 last:pb-0"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        {done ? (
                          <IconCircleCheck
                            size={18}
                            stroke={1.9}
                            className="mt-0.5 shrink-0 text-primary"
                            aria-hidden="true"
                          />
                        ) : (
                          <IconCircle
                            size={18}
                            stroke={1.75}
                            className="mt-0.5 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                        )}
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span
                            className={cn(
                              'text-sm font-medium leading-snug',
                              done ? 'text-muted-foreground line-through' : 'text-foreground',
                            )}
                          >
                            {cleanTitle}
                          </span>
                          {showDetail && (
                            <span className="line-clamp-2 text-xs text-muted-foreground">
                              {cleanDetail}
                            </span>
                          )}
                        </div>
                      </div>

                      {done ? (
                        <Badge variant="secondary" className="shrink-0">
                          Đã xong
                        </Badge>
                      ) : (
                        <Button
                          variant={isPrimaryStep ? 'default' : 'outline'}
                          size="sm"
                          className="min-h-11 shrink-0"
                          asChild
                        >
                          <Link to={step.action_href} state={{ returnTo }}>
                            {dailyStepActionLabel(step.kind)}
                          </Link>
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="m-0 text-sm text-muted-foreground">
                  Chưa có nhiệm vụ bắt buộc hôm nay. Bạn có thể tự luyện thêm theo mục tiêu.
                </p>
                <Button variant="outline" size="sm" className="min-h-11 shrink-0" asChild>
                  <Link to={practiceBaseHref}>Luyện ngay</Link>
                </Button>
              </div>
            )}
          </section>

          <section
            data-testid="roadmap-1v1-card"
            aria-label="Lớp 1–1 và bài tập"
            className="flex min-w-0 flex-col gap-3.5 p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="m-0 text-base font-semibold tracking-tight text-foreground">
                Lớp 1–1 &amp; Bài tập
              </h2>
              <Link
                to={journalHref}
                className="inline-flex min-h-11 items-center gap-1 rounded-md px-1 text-xs font-medium text-primary underline-offset-4 transition-colors duration-150 hover:underline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>Lịch sử buổi học</span>
                <IconArrowRight size={14} stroke={1.8} aria-hidden="true" />
              </Link>
            </div>

            {nextLessonEntry ? (
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium text-foreground tabular-nums">
                    {fullDay(nextLessonEntry.lesson.starts_at)}
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {timeRange(nextLessonEntry.lesson.starts_at, nextLessonEntry.lesson.ends_at)}
                  </span>
                  {nextLessonEntry.mentorName && (
                    <span className="text-xs text-muted-foreground">
                      Giáo viên: {nextLessonEntry.mentorName}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {nextLessonEntry.lesson.status === 'scheduled' && (
                    <Button size="sm" className="min-h-11" asChild>
                      <Link
                        to={`/student/lop-hoc/${encodeURIComponent(nextLessonEntry.lesson.id)}?ho-so=${enrollmentParam}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-describedby={newTabHintId}
                      >
                        <IconVideo data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                        <span>Vào lớp học</span>
                      </Link>
                    </Button>
                  )}
                  <Button variant="outline" size="sm" className="min-h-11" asChild>
                    <Link
                      to={`/student/lich-hoc/${encodeURIComponent(nextLessonEntry.lesson.id)}?ho-so=${enrollmentParam}`}
                    >
                      Chi tiết buổi
                    </Link>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-start gap-2.5">
                <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                  Chưa có buổi học 1–1 nào được đặt lịch.
                </p>
                <Button variant="outline" size="sm" className="min-h-11" asChild>
                  <Link to={scheduleHref}>
                    <IconCalendar data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                    <span>Đặt lịch học 1–1</span>
                  </Link>
                </Button>
              </div>
            )}

            <div className="flex flex-col gap-2 border-t border-border pt-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">Bài tập cần làm</span>
                {pendingList.length > 0 && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {pendingList.length} bài
                  </span>
                )}
              </div>

              {visibleAssignments.length > 0 ? (
                <ul className="m-0 flex list-none flex-col divide-y divide-border/70 p-0">
                  {visibleAssignments.map((task) => (
                    <li
                      key={task.id}
                      className="flex items-center justify-between gap-2.5 py-2.5 first:pt-1 last:pb-0"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate text-sm font-medium text-foreground">
                          {task.title}
                        </span>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {assignmentDeadline(task)}
                        </span>
                      </div>
                      <Button variant="outline" size="sm" className="min-h-11 shrink-0" asChild>
                        <Link to={assignmentsHref}>Làm bài</Link>
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 text-xs text-muted-foreground">Không có bài tập tồn</p>
              )}
            </div>
          </section>

          <section
            data-testid="roadmap-vocab-strip"
            aria-label="Ôn từ vựng"
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <h2 className="m-0 text-sm font-semibold text-foreground">Ôn từ vựng</h2>
              <p className="m-0 text-xs text-muted-foreground tabular-nums">
                {vocabTotalCards === 0
                  ? 'Chưa có thẻ từ nào'
                  : vocabDueCount > 0
                    ? `${vocabDueCount} thẻ cần ôn hôm nay`
                    : `Đã ôn hết thẻ đến hạn (${vocabTotalCards} thẻ)`}
              </p>
            </div>
            <Button
              variant={vocabDueCount > 0 ? 'default' : 'outline'}
              size="sm"
              className="min-h-11 shrink-0"
              asChild
            >
              <Link to={vocabHref} state={{ returnTo }}>
                {vocabDueCount > 0 ? 'Ôn từ' : 'Học từ'}
              </Link>
            </Button>
          </section>

          <section
            data-testid="roadmap-weekly-rhythm"
            aria-label="Tuần này"
            className="flex min-w-0 flex-col gap-3 p-4 sm:p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="m-0 text-base font-semibold tracking-tight text-foreground">
                Tuần này
              </h2>
              <span className="text-xs font-semibold text-foreground tabular-nums">
                {weeklyRhythm.activeDaysCount}/{weeklyRhythm.goalDays} ngày
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <IconFlame
                  size={15}
                  stroke={1.85}
                  className="shrink-0 text-[color:var(--brand-coral)]"
                  aria-hidden="true"
                />
                <span>{weeklyRhythm.streakDays} ngày liên tiếp</span>
              </span>
              <span className="text-muted-foreground">
                Dài nhất {weeklyRhythm.longestStreakDays} ngày
              </span>
            </div>

            <div
              role="list"
              aria-label="Nhịp độ học 7 ngày trong tuần"
              className="grid grid-cols-7 gap-1.5"
            >
              {weeklyRhythm.days.map((day) => (
                <span
                  key={day.key}
                  role="listitem"
                  aria-label={`${day.label}${day.isToday ? ' (Hôm nay)' : ''}: ${day.active ? 'Đã học' : 'Chưa học'}`}
                  className={cn(
                    'flex h-9 items-center justify-center rounded-lg border text-xs font-semibold transition-colors duration-150 tabular-nums',
                    day.active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-muted/60 text-muted-foreground',
                    day.isToday &&
                      'ring-2 ring-accent-brand ring-offset-1 ring-offset-[color:var(--learner-surface-card)]',
                    day.isToday && !day.active && 'bg-card text-foreground',
                  )}
                >
                  {day.label}
                </span>
              ))}
            </div>
          </section>
        </aside>
      </div>

      {/* Goal Edit Modal */}
      {editGoalOpen && (
        <GoalEditModal
          studentId={enrollment.student_id}
          initialProfile={effectiveProfile}
          fallbackCefr={normalizeCefrOption(scoreboard.targetLabel)}
          fallbackWeeklyDays={scoreboard.weeklySessions ?? 4}
          onClose={() => setEditGoalOpen(false)}
          onSaved={(updated) => {
            setSavedProfileState({ studentId: enrollment.student_id, profile: updated });
            setEditGoalOpen(false);
            onProfileUpdated?.(updated);
          }}
        />
      )}

      {/* Competency Radar Modal */}
      {radarOpen && studentVisibleRoadmap && framework && (
        <Modal title="Hồ sơ năng lực" close={() => setRadarOpen(false)}>
          <PceRadarModalContent roadmap={studentVisibleRoadmap} />
          <div className="mt-4 flex justify-end border-t border-border pt-3">
            <Link
              to={competencyHref}
              onClick={() => setRadarOpen(false)}
              className="inline-flex min-h-11 items-center gap-1 rounded-md px-1 text-sm font-medium text-primary underline-offset-4 transition-colors duration-150 hover:underline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Xem đầy đủ phiếu đánh giá từ giáo viên</span>
              <IconArrowRight size={15} stroke={1.8} aria-hidden="true" />
            </Link>
          </div>
        </Modal>
      )}
    </div>
  );
}
