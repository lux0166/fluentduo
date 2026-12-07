import type { OnboardingStatus } from '../../academics/onboarding.policy';
import type { StageProgress } from '../../learning/domain/stage-model';
import { shiftCalendarDate, vietnamDate } from '../../learning/domain/adaptive-plan-policy';

export type StageStatus = StageProgress['status'];
import { SKILLS } from '../../learning/learning.public';
import type { Skill } from '../../learning/learning.public';
import type { PracticeRecommendationItem, PracticeSkill } from '../ai-practice.dto';

export type RoadmapPhase =
  | 'awaiting_diagnostic'
  | 'awaiting_plan'
  | 'active_plan'
  | 'reassessment_due'
  | 'plan_completed'
  | 'paused'
  | 'closed';

export type DailyStepKind =
  | 'diagnostic_onboarding'
  | 'reassessment_checkpoint'
  | 'homework_due'
  | 'lesson_prep'
  | 'review_cards'
  | 'ai_practice';

export interface StudyStreakSummary {
  current_streak_days: number;
  longest_streak_days: number;
  studied_today: boolean;
  last_activity_date: string | null;
}

export interface WeeklyStudyDay {
  date: string;
  is_today: boolean;
  is_future: boolean;
  active: boolean;
  activity_count: number;
}

export interface WeeklyStudyWindow {
  week_start_date: string;
  week_end_date: string;
  target_days: number;
  active_days: number;
  remaining_days: number;
  goal_met: boolean;
  days: WeeklyStudyDay[];
}

export interface ActivityHeatmapDay {
  date: string;
  activity_count: number;
}

export interface ActivityHeatmapWindow {
  startDate: string;
  endDate: string;
  todayKey: string;
  sinceIso: string;
  untilExclusiveIso: string;
  weeks: number;
}

export interface DailyActivityCount {
  date_key: string;
  activity_count: number;
}

export type ActivityHeatmapInput = Date | string | DailyActivityCount;

export interface StudyStageItem {
  item_id: string;
  sequence_no: number;
  skill: Skill;
  objective: string;
  target_date: string | null;
  status: StageStatus;
  overdue: boolean;
}

export interface StageSummaryLike {
  items: StudyStageItem[];
  summary: {
    total: number;
    completed: number;
    in_progress: number;
    not_started: number;
    overdue: number;
    completion_percent: number;
  };
}

export interface OpenReassessmentCheckpoint {
  id: string;
  trigger_kind: 'date' | 'completed_lessons';
  due_date: string | null;
  completed_lessons: number | null;
  baseline_completed_count: number;
  completed_lessons_now: number;
}

export interface RoadmapFocusGoal {
  id: string;
  sequence_no: number;
  skill: Skill;
  objective: string;
  status: StageStatus;
  overdue: boolean;
  target_date: string | null;
}

export interface RoadmapFocusSummary {
  phase: RoadmapPhase;
  plan_id: string | null;
  plan_revision: number | null;
  plan_goal: string | null;
  completion_percent: number;
  completed_goals: number;
  total_goals: number;
  overdue_goals: number;
  focus_goal: RoadmapFocusGoal | null;
  goals?: RoadmapFocusGoal[];
  reassessment_due: boolean;
}

export interface DailyStudyStep {
  step_id: string;
  kind: DailyStepKind;
  title: string;
  detail: string;
  estimated_minutes: number;
  status: 'pending' | 'completed';
  action_href: string;
  blocked_reason: string | null;
}

export interface DailyStudyPlan {
  estimated_total_minutes: number;
  completed_steps: number;
  total_steps: number;
  steps: DailyStudyStep[];
}

export interface SkillProgressPoint {
  date: string;
  score: number;
  normalized_score: number;
  rubric_version: string;
  unit_label: string;
}

export interface PracticeSkillProgressItem {
  skill: PracticeSkill;
  baseline_score: number | null;
  baseline_normalized: number | null;
  latest_practice_score: number | null;
  previous_practice_score: number | null;
  delta: number | null;
  scale_max: number | null;
  unit_label: string | null;
  completed_attempts_count: number;
  points: SkillProgressPoint[];
}

const SKILL_NAMES_VI: Record<PracticeSkill, string> = {
  listening: 'Nghe',
  speaking: 'Nói',
  reading: 'Đọc',
  writing: 'Viết',
};

export function toVietnamDateKey(input: Date | string): string {
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    return input;
  }
  const date = typeof input === 'string' ? new Date(input) : input;
  if (!Number.isFinite(date.getTime())) {
    throw new Error('Invalid activity timestamp');
  }
  return vietnamDate(date);
}

export function normalizeScorePercent(score: number, scaleMin: number, scaleMax: number): number {
  if (!(scaleMax > scaleMin)) return 0;
  const pct = ((score - scaleMin) / (scaleMax - scaleMin)) * 100;
  return Math.round(Math.max(0, Math.min(100, pct)) * 100) / 100;
}

export function computeStudyStreak(
  activityInstants: readonly (Date | string)[],
  now: Date,
): StudyStreakSummary {
  const todayKey = toVietnamDateKey(now);
  const yesterdayKey = shiftCalendarDate(todayKey, -1);

  const uniqueKeys = new Set<string>();
  for (const instant of activityInstants) {
    const key = toVietnamDateKey(instant);
    if (key <= todayKey) {
      uniqueKeys.add(key);
    }
  }

  const studiedToday = uniqueKeys.has(todayKey);
  let currentStreak = 0;
  let cursor: string | null = studiedToday
    ? todayKey
    : uniqueKeys.has(yesterdayKey)
      ? yesterdayKey
      : null;

  while (cursor && uniqueKeys.has(cursor)) {
    currentStreak += 1;
    cursor = shiftCalendarDate(cursor, -1);
  }

  const sortedKeys = [...uniqueKeys].sort();
  let longestStreak = 0;
  let run = 0;
  let previousKey: string | null = null;
  for (const key of sortedKeys) {
    if (previousKey && shiftCalendarDate(previousKey, 1) === key) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    previousKey = key;
  }

  return {
    current_streak_days: currentStreak,
    longest_streak_days: longestStreak,
    studied_today: studiedToday,
    last_activity_date: sortedKeys.length > 0 ? (sortedKeys[sortedKeys.length - 1] ?? null) : null,
  };
}

export function computeWeeklyStudyWindow(
  activityInstants: readonly (Date | string)[],
  weeklyGoalDays: number,
  now: Date,
): WeeklyStudyWindow {
  const todayKey = toVietnamDateKey(now);
  const utcDay = new Date(`${todayKey}T00:00:00Z`).getUTCDay();
  const mondayOffset = utcDay === 0 ? -6 : 1 - utcDay;
  const weekStartDate = shiftCalendarDate(todayKey, mondayOffset);
  const weekEndDate = shiftCalendarDate(weekStartDate, 6);

  const counts = new Map<string, number>();
  for (const instant of activityInstants) {
    const key = toVietnamDateKey(instant);
    if (key >= weekStartDate && key <= weekEndDate) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }

  const days: WeeklyStudyDay[] = [];
  let activeDays = 0;
  for (let i = 0; i < 7; i += 1) {
    const date = shiftCalendarDate(weekStartDate, i);
    const activityCount = counts.get(date) ?? 0;
    const active = activityCount > 0;
    if (active) activeDays += 1;
    days.push({
      date,
      is_today: date === todayKey,
      is_future: date > todayKey,
      active,
      activity_count: activityCount,
    });
  }

  const safeTarget = Math.min(7, Math.max(1, Math.trunc(weeklyGoalDays)));
  return {
    week_start_date: weekStartDate,
    week_end_date: weekEndDate,
    target_days: safeTarget,
    active_days: activeDays,
    remaining_days: Math.max(0, safeTarget - activeDays),
    goal_met: activeDays >= safeTarget,
    days,
  };
}

export function computeActivityHeatmapWindow(now: Date, weeks = 36): ActivityHeatmapWindow {
  const safeWeeks = Math.max(1, Math.min(52, Math.trunc(weeks)));
  const todayKey = toVietnamDateKey(now);
  const utcDay = new Date(`${todayKey}T00:00:00Z`).getUTCDay();
  const mondayOffset = utcDay === 0 ? -6 : 1 - utcDay;
  const currentWeekStart = shiftCalendarDate(todayKey, mondayOffset);
  const startDate = shiftCalendarDate(currentWeekStart, -(safeWeeks - 1) * 7);
  const endDate = shiftCalendarDate(currentWeekStart, 6);
  const nextDayKey = shiftCalendarDate(todayKey, 1);

  return {
    startDate,
    endDate,
    todayKey,
    sinceIso: new Date(`${startDate}T00:00:00+07:00`).toISOString(),
    untilExclusiveIso: new Date(`${nextDayKey}T00:00:00+07:00`).toISOString(),
    weeks: safeWeeks,
  };
}

export function computeActivityHeatmap(
  activities: readonly ActivityHeatmapInput[],
  now: Date,
  weeks = 36,
): ActivityHeatmapDay[] {
  const {
    startDate,
    endDate,
    todayKey,
    weeks: safeWeeks,
  } = computeActivityHeatmapWindow(now, weeks);

  const counts = new Map<string, number>();
  for (const entry of activities) {
    if (typeof entry === 'object' && entry !== null && !(entry instanceof Date)) {
      const key = toVietnamDateKey(entry.date_key);
      const increment = Number.isFinite(entry.activity_count)
        ? Math.max(0, Math.trunc(entry.activity_count))
        : 0;
      if (increment > 0 && key >= startDate && key <= endDate && key <= todayKey) {
        counts.set(key, (counts.get(key) ?? 0) + increment);
      }
      continue;
    }
    const key = toVietnamDateKey(entry);
    if (key >= startDate && key <= endDate && key <= todayKey) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }

  const totalDays = safeWeeks * 7;
  const days: ActivityHeatmapDay[] = [];
  for (let i = 0; i < totalDays; i += 1) {
    const date = shiftCalendarDate(startDate, i);
    days.push({
      date,
      activity_count: counts.get(date) ?? 0,
    });
  }
  return days;
}

function isReassessmentDue(
  checkpoint: OpenReassessmentCheckpoint | null,
  todayKey: string,
): boolean {
  if (!checkpoint) return false;
  if (checkpoint.trigger_kind === 'date') {
    return checkpoint.due_date !== null && checkpoint.due_date <= todayKey;
  }
  return (
    checkpoint.completed_lessons !== null &&
    checkpoint.completed_lessons_now - checkpoint.baseline_completed_count >=
      checkpoint.completed_lessons
  );
}

function selectFocusGoal(stageSummary: StageSummaryLike): RoadmapFocusGoal | null {
  const incomplete = stageSummary.items.filter((item) => item.status !== 'completed');
  if (incomplete.length === 0) return null;

  const sorted = [...incomplete].sort((a, b) => {
    if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
    if (a.overdue && b.overdue) {
      const aDate = a.target_date ?? '9999-12-31';
      const bDate = b.target_date ?? '9999-12-31';
      if (aDate !== bDate) return aDate < bDate ? -1 : 1;
    }
    const aProgressRank = a.status === 'in_progress' ? 0 : 1;
    const bProgressRank = b.status === 'in_progress' ? 0 : 1;
    if (aProgressRank !== bProgressRank) return aProgressRank - bProgressRank;
    return a.sequence_no - b.sequence_no;
  });

  const first = sorted[0];
  if (!first) return null;
  return {
    id: first.item_id,
    sequence_no: first.sequence_no,
    skill: first.skill,
    objective: first.objective,
    status: first.status,
    overdue: first.overdue,
    target_date: first.target_date,
  };
}

export function resolveRoadmapFocus(input: {
  enrollmentStatus: 'active' | 'paused' | 'closed';
  onboardingStatus: OnboardingStatus;
  publishedPlan: {
    id: string;
    revision: number;
    goal: string;
    stageSummary: StageSummaryLike;
  } | null;
  openReassessmentCheckpoint: OpenReassessmentCheckpoint | null;
  now: Date;
}): RoadmapFocusSummary {
  const todayKey = toVietnamDateKey(input.now);
  const reassessmentDue = isReassessmentDue(input.openReassessmentCheckpoint, todayKey);
  const plan = input.publishedPlan;

  let phase: RoadmapPhase;
  if (input.enrollmentStatus === 'closed') {
    phase = 'closed';
  } else if (input.enrollmentStatus === 'paused') {
    phase = 'paused';
  } else if (input.onboardingStatus === 'awaiting_diagnostic') {
    phase = 'awaiting_diagnostic';
  } else if (input.onboardingStatus === 'awaiting_plan') {
    phase = 'awaiting_plan';
  } else if (reassessmentDue) {
    phase = 'reassessment_due';
  } else if (!plan) {
    phase = 'awaiting_plan';
  } else if (
    plan.stageSummary.summary.total > 0 &&
    plan.stageSummary.summary.completed === plan.stageSummary.summary.total
  ) {
    phase = 'plan_completed';
  } else {
    phase = 'active_plan';
  }

  const goals: RoadmapFocusGoal[] = plan
    ? [...plan.stageSummary.items]
        .sort((a, b) => a.sequence_no - b.sequence_no)
        .map((item) => ({
          id: item.item_id,
          sequence_no: item.sequence_no,
          skill: item.skill,
          objective: item.objective,
          status: item.status,
          overdue: item.overdue,
          target_date: item.target_date,
        }))
    : [];

  return {
    phase,
    plan_id: plan?.id ?? null,
    plan_revision: plan?.revision ?? null,
    plan_goal: plan?.goal ?? null,
    completion_percent: plan?.stageSummary.summary.completion_percent ?? 0,
    completed_goals: plan?.stageSummary.summary.completed ?? 0,
    total_goals: plan?.stageSummary.summary.total ?? 0,
    overdue_goals: plan?.stageSummary.summary.overdue ?? 0,
    focus_goal: plan ? selectFocusGoal(plan.stageSummary) : null,
    goals,
    reassessment_due: reassessmentDue,
  };
}

export function buildDailyStudyPlan(input: {
  enrollmentId: string;
  mentorId: string;
  hasAvailableCredits: boolean;
  hasScheduledDiagnosticLesson: boolean;
  roadmap: RoadmapFocusSummary;
  urgentAssignment: {
    id: string;
    title: string;
    submission_state: string;
  } | null;
  upcomingLesson48h: {
    id: string;
    has_student_prep: boolean;
  } | null;
  dueReviewCount: number;
  reviewedTodayCount: number;
  practiceAttemptSkillsToday: readonly PracticeSkill[];
  recommendations: readonly PracticeRecommendationItem[];
}): DailyStudyPlan {
  if (input.roadmap.phase === 'closed' || input.roadmap.phase === 'paused') {
    return {
      estimated_total_minutes: 0,
      completed_steps: 0,
      total_steps: 0,
      steps: [],
    };
  }

  const steps: DailyStudyStep[] = [];
  const profileQuery = `ho-so=${encodeURIComponent(input.enrollmentId)}`;

  if (input.roadmap.phase === 'awaiting_diagnostic') {
    steps.push({
      step_id: 'step-diagnostic',
      kind: 'diagnostic_onboarding',
      title: 'Đặt buổi đánh giá đầu vào với giáo viên phụ trách',
      detail: input.hasAvailableCredits
        ? 'Hoàn thành buổi đầu tiên để mở khóa lộ trình học và mục tiêu cá nhân hóa.'
        : 'Kiểm tra học phí và số buổi còn lại trước khi đặt buổi đánh giá đầu vào.',
      estimated_minutes: 5,
      status: input.hasScheduledDiagnosticLesson ? 'completed' : 'pending',
      action_href: input.hasScheduledDiagnosticLesson
        ? `/student/lich-hoc?${profileQuery}`
        : input.hasAvailableCredits
          ? `/student/lich-hoc?${profileQuery}&dat=1&giao-vien=${encodeURIComponent(input.mentorId)}`
          : `/student/hoc-phi?${profileQuery}`,
      blocked_reason: null,
    });
  }

  if (input.roadmap.phase === 'reassessment_due') {
    steps.push({
      step_id: 'step-reassessment',
      kind: 'reassessment_checkpoint',
      title: 'Đến mốc tái đánh giá năng lực theo lộ trình',
      detail: 'Xem lại mục tiêu hiện tại và phối hợp với giáo viên cho lần đánh giá tiếp theo.',
      estimated_minutes: 5,
      status: 'pending',
      action_href: `/student/lo-trinh?${profileQuery}`,
      blocked_reason: null,
    });
  }

  if (input.urgentAssignment) {
    const needsRevision = input.urgentAssignment.submission_state === 'revision_requested';
    steps.push({
      step_id: `step-homework-${input.urgentAssignment.id}`,
      kind: 'homework_due',
      title: needsRevision
        ? `Sửa bài theo yêu cầu: ${input.urgentAssignment.title}`
        : `Hoàn thành bài tập: ${input.urgentAssignment.title}`,
      detail: 'Nộp bài đúng hạn để giáo viên chấm điểm và cập nhật bằng chứng mục tiêu.',
      estimated_minutes: 10,
      status: 'pending',
      action_href: `/student/bai-tap/${encodeURIComponent(input.urgentAssignment.id)}?${profileQuery}`,
      blocked_reason: null,
    });
  }

  if (input.upcomingLesson48h && !input.upcomingLesson48h.has_student_prep) {
    steps.push({
      step_id: `step-prep-${input.upcomingLesson48h.id}`,
      kind: 'lesson_prep',
      title: 'Chuẩn bị câu hỏi cho buổi học 1–1 sắp tới',
      detail: 'Ghi chú trước phần bạn còn vướng mắc để giáo viên tập trung xử lý trên lớp.',
      estimated_minutes: 4,
      status: 'pending',
      action_href: `/student/lich-hoc/${encodeURIComponent(input.upcomingLesson48h.id)}?${profileQuery}`,
      blocked_reason: null,
    });
  }

  if (input.dueReviewCount > 0 || input.reviewedTodayCount > 0) {
    steps.push({
      step_id: 'step-review-cards',
      kind: 'review_cards',
      title:
        input.dueReviewCount > 0
          ? `Ôn tập ${input.dueReviewCount} thẻ từ & lỗi đến hạn`
          : `Đã ôn ${input.reviewedTodayCount} thẻ trong sổ từ hôm nay`,
      detail: 'Kết hợp nghe mẫu, điền từ hoặc gõ đáp án để đẩy thẻ lên giai đoạn ôn FSRS cao hơn.',
      estimated_minutes:
        input.dueReviewCount > 0
          ? Math.min(8, Math.max(3, Math.ceil(input.dueReviewCount / 2)))
          : 3,
      status: input.dueReviewCount === 0 && input.reviewedTodayCount > 0 ? 'completed' : 'pending',
      action_href:
        `/student/tu-luyen?${profileQuery}&muc=so-tu` +
        (input.dueReviewCount > 0 ? '&den-han=1' : ''),
      blocked_reason: null,
    });
  }

  const runnableRecs = input.recommendations.filter((rec) => rec.runnable);
  const focusSkill = input.roadmap.focus_goal?.skill;
  const preferredRec =
    (focusSkill ? runnableRecs.find((rec) => rec.skill === focusSkill) : undefined) ??
    runnableRecs[0];

  if (preferredRec) {
    const goalId =
      preferredRec.focus_goal_id ??
      (input.roadmap.focus_goal?.skill === preferredRec.skill ? input.roadmap.focus_goal.id : null);
    steps.push({
      step_id: `step-practice-${preferredRec.recommendation_id}`,
      kind: 'ai_practice',
      title: `Luyện ${SKILL_NAMES_VI[preferredRec.skill]}: ${preferredRec.topic_title}`,
      detail: preferredRec.rationale,
      estimated_minutes: 8,
      status: input.practiceAttemptSkillsToday.includes(preferredRec.skill)
        ? 'completed'
        : 'pending',
      action_href:
        `/student/tu-luyen?${profileQuery}&muc=luyen-bai&ky-nang=${preferredRec.skill}` +
        (goalId ? `&muc-tieu=${encodeURIComponent(goalId)}` : ''),
      blocked_reason: null,
    });
  }

  const limitedSteps = steps.slice(0, 4);
  return {
    estimated_total_minutes: limitedSteps.reduce((sum, s) => sum + s.estimated_minutes, 0),
    completed_steps: limitedSteps.filter((s) => s.status === 'completed').length,
    total_steps: limitedSteps.length,
    steps: limitedSteps,
  };
}

export function computePracticeSkillProgress(
  attempts: ReadonlyArray<{
    skill: PracticeSkill;
    score: number;
    scale_min: number;
    scale_max: number;
    unit_label: string;
    rubric_version: string;
    completed_at: string;
  }>,
  latestAssessmentScores: ReadonlyArray<{
    skill: Skill;
    score: number;
    scale_min: number;
    scale_max: number;
    unit_label: string;
  }>,
): PracticeSkillProgressItem[] {
  interface TrackedProgressPoint {
    point: SkillProgressPoint;
    scaleMin: number;
    scaleMax: number;
  }

  const baselineMap = new Map(latestAssessmentScores.map((row) => [row.skill, row]));
  const bySkill = new Map<PracticeSkill, TrackedProgressPoint[]>();
  const scaleBySkill = new Map<PracticeSkill, { scaleMax: number; unitLabel: string }>();

  for (const row of attempts) {
    const normalized = normalizeScorePercent(row.score, row.scale_min, row.scale_max);
    const list = bySkill.get(row.skill) ?? [];
    list.push({
      point: {
        date: toVietnamDateKey(row.completed_at),
        score: Math.round(row.score * 100) / 100,
        normalized_score: normalized,
        rubric_version: row.rubric_version,
        unit_label: row.unit_label,
      },
      scaleMin: row.scale_min,
      scaleMax: row.scale_max,
    });
    bySkill.set(row.skill, list);
    scaleBySkill.set(row.skill, { scaleMax: row.scale_max, unitLabel: row.unit_label });
  }

  return SKILLS.map((skill) => {
    const baseline = baselineMap.get(skill);
    const allTracked = bySkill.get(skill) ?? [];
    const trackedSlice = allTracked.slice(-8);
    const points = trackedSlice.map((entry) => entry.point);
    const latestEntry = trackedSlice.length > 0 ? trackedSlice[trackedSlice.length - 1] : undefined;
    const prevEntry = trackedSlice.length > 1 ? trackedSlice[trackedSlice.length - 2] : undefined;
    const latest = latestEntry?.point;
    const previous = prevEntry?.point;
    const scaleInfo = scaleBySkill.get(skill);

    const baselineNormalized =
      baseline && baseline.scale_max > baseline.scale_min
        ? normalizeScorePercent(baseline.score, baseline.scale_min, baseline.scale_max)
        : null;

    const latestScore = latest?.score ?? null;
    const prevScore = previous?.score ?? null;
    const prevCompatible = Boolean(
      latestEntry &&
      prevEntry &&
      latestEntry.point.rubric_version === prevEntry.point.rubric_version &&
      latestEntry.point.unit_label === prevEntry.point.unit_label &&
      latestEntry.scaleMin === prevEntry.scaleMin &&
      latestEntry.scaleMax === prevEntry.scaleMax,
    );
    const baselineCompatible = Boolean(
      latestEntry &&
      baseline &&
      latestEntry.point.unit_label === baseline.unit_label &&
      latestEntry.scaleMin === baseline.scale_min &&
      latestEntry.scaleMax === baseline.scale_max,
    );

    const delta =
      latestScore !== null && prevScore !== null
        ? prevCompatible
          ? Math.round((latestScore - prevScore) * 100) / 100
          : null
        : latestScore !== null && baseline && baselineCompatible
          ? Math.round((latestScore - baseline.score) * 100) / 100
          : null;

    return {
      skill,
      baseline_score: baseline ? Math.round(baseline.score * 100) / 100 : null,
      baseline_normalized: baselineNormalized,
      latest_practice_score: latestScore,
      previous_practice_score: prevCompatible ? prevScore : null,
      delta,
      scale_max: latest
        ? (scaleInfo?.scaleMax ?? baseline?.scale_max ?? null)
        : (baseline?.scale_max ?? null),
      unit_label: latest?.unit_label ?? baseline?.unit_label ?? null,
      completed_attempts_count: allTracked.length,
      points,
    };
  });
}
