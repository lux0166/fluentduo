import type { OnboardingStatus } from '../../academics/onboarding.policy';
import type { StageProgress } from '../../learning/domain/stage-model';
import { shiftCalendarDate, vietnamDate } from '../../learning/domain/adaptive-plan-policy';

export type StageStatus = StageProgress['status'];
import { SKILLS } from '../../learning/learning.public';
import type { Skill } from '../../learning/learning.public';
import type {
  PracticeRecommendationItem,
  PracticeSkill,
  StudyActivityCountsByKind,
  StudyActivityItemView,
  StudyActivityKind,
  StudySummaryDailyActivity14dItem,
  StudySummaryInProgressItem,
} from '../ai-practice.dto';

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

export const LONG_TERM_STABILITY_DAYS = 21;

export interface VocabStabilityBuckets {
  long_term_mastered_count: number;
  learning_count: number;
}

export function computeVocabStabilityBuckets(
  cards: ReadonlyArray<{ status: string; fsrs_stability: number }>,
  thresholdDays = LONG_TERM_STABILITY_DAYS,
): VocabStabilityBuckets {
  let longTermMastered = 0;
  let learning = 0;
  for (const card of cards) {
    if (card.status === 'archived') continue;
    const stability = Number.isFinite(card.fsrs_stability) ? card.fsrs_stability : 0;
    if (stability >= thresholdDays) {
      longTermMastered += 1;
    } else if (card.status === 'active') {
      learning += 1;
    }
  }
  return {
    long_term_mastered_count: longTermMastered,
    learning_count: learning,
  };
}

export interface DailyActivity14dWindow {
  startDate: string;
  endDate: string;
  sinceIso: string;
  untilExclusiveIso: string;
}

export function computeDailyActivity14dWindow(now: Date): DailyActivity14dWindow {
  const endDate = toVietnamDateKey(now);
  const startDate = shiftCalendarDate(endDate, -13);
  const nextDayKey = shiftCalendarDate(endDate, 1);
  return {
    startDate,
    endDate,
    sinceIso: new Date(`${startDate}T00:00:00+07:00`).toISOString(),
    untilExclusiveIso: new Date(`${nextDayKey}T00:00:00+07:00`).toISOString(),
  };
}

export interface RawDailyActivityEvent {
  occurred_at: Date | string;
  kind:
    | 'lesson'
    | 'assignment'
    | 'ai_practice'
    | 'review_log'
    | 'exam'
    | 'ai_conversation'
    | 'pce_evaluation';
}

export function computeDailyActivity14d(
  events: readonly RawDailyActivityEvent[],
  now: Date,
): StudySummaryDailyActivity14dItem[] {
  const { startDate, endDate } = computeDailyActivity14dWindow(now);
  const buckets = new Map<string, StudySummaryDailyActivity14dItem>();

  for (let i = 0; i < 14; i += 1) {
    const date = shiftCalendarDate(startDate, i);
    buckets.set(date, {
      date,
      lesson_1v1: 0,
      homework: 0,
      vocab: 0,
      ai_practice: 0,
      exam: 0,
      total: 0,
    });
  }

  for (const ev of events) {
    let key: string;
    try {
      key = toVietnamDateKey(ev.occurred_at);
    } catch {
      continue;
    }
    if (key < startDate || key > endDate) continue;
    const day = buckets.get(key);
    if (!day) continue;
    switch (ev.kind) {
      case 'lesson':
        day.lesson_1v1 += 1;
        break;
      case 'assignment':
        day.homework += 1;
        break;
      case 'review_log':
        day.vocab += 1;
        break;
      case 'ai_practice':
      case 'ai_conversation':
        day.ai_practice += 1;
        break;
      case 'exam':
      case 'pce_evaluation':
        day.exam += 1;
        break;
    }
    day.total += 1;
  }

  return [...buckets.values()];
}

export interface RawInProgressExamAttempt {
  id: string;
  paper_title: string;
  attempt_mode: string;
  answered_count: number;
  total_questions: number;
  started_at: string;
}

export interface RawInProgressPracticeSession {
  id: string;
  enrollment_id: string;
  skill: PracticeSkill;
  topic_title: string;
  status: string;
  created_at: string;
}

const EXAM_MODE_LABELS_VI: Readonly<Record<string, string>> = {
  exam: 'Thi thử',
  practice: 'Luyện tập',
  retry_wrong: 'Làm lại câu sai',
  adaptive: 'Đề thích ứng',
};

export function buildInProgressStudyItems(input: {
  enrollmentId: string;
  examAttempts: readonly RawInProgressExamAttempt[];
  practiceSessions: readonly RawInProgressPracticeSession[];
  limit?: number;
}): StudySummaryInProgressItem[] {
  const maxItems = Math.max(0, Math.min(10, Math.trunc(input.limit ?? 4)));
  const items: StudySummaryInProgressItem[] = [];

  for (const attempt of input.examAttempts) {
    const modeLabel = EXAM_MODE_LABELS_VI[attempt.attempt_mode] ?? 'Luyện đề';
    const progressPart =
      attempt.total_questions > 0
        ? `Đã làm ${Math.max(0, Math.min(attempt.answered_count, attempt.total_questions))}/${attempt.total_questions} câu`
        : 'Đang làm dở';
    items.push({
      kind: 'exam',
      id: attempt.id,
      title: attempt.paper_title.trim() || 'Bài luyện đề',
      subtitle: `${modeLabel} · ${progressPart}`,
      href: `/student/de-thi/lam-bai/${attempt.id}`,
      started_at: attempt.started_at,
    });
  }

  for (const session of input.practiceSessions) {
    const skillLabel = SKILL_NAMES_VI[session.skill];
    const cleanTitle = session.topic_title.trim() || `Tự luyện ${skillLabel}`;
    const stateLabel = session.status === 'in_progress' ? 'Đang làm dở' : 'Chưa hoàn thành';
    items.push({
      kind: 'ai_practice',
      id: session.id,
      title: cleanTitle,
      subtitle: `Tự luyện ${skillLabel} · ${stateLabel}`,
      href: `/student/tu-luyen?ho-so=${encodeURIComponent(input.enrollmentId)}&phien=${encodeURIComponent(session.id)}`,
      started_at: session.created_at,
    });
  }

  items.sort((a, b) => {
    const timeDiff = Date.parse(b.started_at) - Date.parse(a.started_at);
    if (Number.isFinite(timeDiff) && timeDiff !== 0) return timeDiff;
    return b.id.localeCompare(a.id);
  });

  return items.slice(0, maxItems);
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
      title: 'Đặt buổi đánh giá đầu vào',
      detail: input.hasAvailableCredits
        ? 'Hoàn thành buổi đầu để mở lộ trình học.'
        : 'Kiểm tra số buổi còn lại trước khi đặt lịch.',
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
      title: 'Đến mốc tái đánh giá năng lực',
      detail: 'Xem lại mục tiêu và chốt lịch đánh giá mới.',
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
        ? `Sửa bài: ${input.urgentAssignment.title}`
        : `Bài tập: ${input.urgentAssignment.title}`,
      detail: 'Nộp đúng hạn để giáo viên chấm điểm.',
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
      title: 'Chuẩn bị buổi học 1–1 sắp tới',
      detail: 'Ghi nhanh câu hỏi cần giáo viên giải đáp.',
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
          ? `Ôn ${input.dueReviewCount} thẻ từ đến hạn`
          : `Đã ôn ${input.reviewedTodayCount} thẻ hôm nay`,
      detail: 'Ôn ngắn để giữ nhịp nhớ từ vựng.',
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
    const cleanedTopic = preferredRec.topic_title
      .trim()
      .replace(/^Luyện\s+/i, '')
      .replace(/^(?:đọc|nghe|viết|nói)\s+theo\s+mục\s+tiêu\s*:\s*/i, '');
    const normalizedTopic =
      cleanedTopic.length > 0
        ? cleanedTopic.charAt(0).toUpperCase() + cleanedTopic.slice(1)
        : preferredRec.topic_title.trim();
    steps.push({
      step_id: `step-practice-${preferredRec.recommendation_id}`,
      kind: 'ai_practice',
      title: `Luyện ${SKILL_NAMES_VI[preferredRec.skill]}: ${normalizedTopic}`,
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

export interface RawStudyActivityRecord {
  id: string;
  kind: StudyActivityKind;
  entity_id: string;
  occurred_at: string;
  title: string | null;
  skill: Skill | null;
  score: number | null;
  score_max: number | null;
  unit_label: string | null;
  status: string | null;
  duration_minutes: number | null;
  has_notes: boolean | null;
  attempt_no: number | null;
  extra_score: number | null;
  extra_max: number | null;
  turn_count: number | null;
  achieved_cefr: string | null;
  mastery_decision: string | null;
  summary_payload: unknown;
}

export function emptyStudyActivityCounts(): StudyActivityCountsByKind {
  return {
    lesson: 0,
    assignment: 0,
    ai_practice: 0,
    review_log: 0,
    exam: 0,
    ai_conversation: 0,
    pce_evaluation: 0,
    assessment: 0,
    learning_plan: 0,
    goal_evidence: 0,
  };
}

export function resolveStudyActivityWindow(
  input: { date?: string | undefined; from?: string | undefined; to?: string | undefined },
  now: Date,
): { date: string | null; fromIso: string; toExclusiveIso: string } {
  if (input.date) {
    const nextDay = shiftCalendarDate(input.date, 1);
    return {
      date: input.date,
      fromIso: new Date(`${input.date}T00:00:00+07:00`).toISOString(),
      toExclusiveIso: new Date(`${nextDay}T00:00:00+07:00`).toISOString(),
    };
  }
  if (input.from && input.to) {
    return {
      date: null,
      fromIso: new Date(input.from).toISOString(),
      toExclusiveIso: new Date(input.to).toISOString(),
    };
  }
  const todayKey = toVietnamDateKey(now);
  const startKey = shiftCalendarDate(todayKey, -29);
  const nextDayKey = shiftCalendarDate(todayKey, 1);
  return {
    date: null,
    fromIso: new Date(`${startKey}T00:00:00+07:00`).toISOString(),
    toExclusiveIso: new Date(`${nextDayKey}T00:00:00+07:00`).toISOString(),
  };
}

function formatNumberVi(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
}

function formatScoreWithUnitVi(
  score: number,
  scoreMax: number | null,
  unitLabel: string | null,
): string {
  const unit = (unitLabel ?? '').trim().toLowerCase();
  if (unit === 'band') {
    return scoreMax
      ? `Band ${formatNumberVi(score)}/${formatNumberVi(scoreMax)}`
      : `Band ${formatNumberVi(score)}`;
  }
  if (unit === '%') {
    return `${Math.round(score)}%`;
  }
  if (scoreMax && scoreMax > 0) {
    return `${formatNumberVi(score)}/${formatNumberVi(scoreMax)}`;
  }
  return unitLabel ? `${formatNumberVi(score)} ${unitLabel}` : formatNumberVi(score);
}

const REVIEW_RATING_LABELS_VI: Readonly<Record<string, string>> = {
  again: 'Cần ôn lại',
  hard: 'Hơi khó',
  good: 'Nhớ tốt',
  easy: 'Rất chắc',
};

const MASTERY_DECISION_LABELS_VI: Readonly<Record<string, string>> = {
  advance: 'Đạt yêu cầu chặng',
  reinforce: 'Cần củng cố thêm',
  accelerate: 'Vượt mục tiêu chặng',
};

const ATTAINMENT_LABELS_VI: Readonly<Record<string, string>> = {
  independent: 'Đạt độc lập',
  with_support: 'Đạt có hỗ trợ',
  needs_practice: 'Cần luyện thêm',
};

export function formatStudyActivityRecord(row: RawStudyActivityRecord): StudyActivityItemView {
  const cleanTitle = (row.title ?? '').trim();
  const safeScore =
    typeof row.score === 'number' && Number.isFinite(row.score)
      ? Math.round(row.score * 100) / 100
      : null;
  const safeMax =
    typeof row.score_max === 'number' && Number.isFinite(row.score_max) && row.score_max > 0
      ? Math.round(row.score_max * 100) / 100
      : null;

  let title = cleanTitle;
  let resultLabel: string | null = null;
  let score = safeScore;
  let scoreMax = safeMax;
  let unitLabel = row.unit_label;

  switch (row.kind) {
    case 'lesson': {
      title = cleanTitle || 'Buổi học 1–1';
      const parts: string[] = [];
      if (typeof row.duration_minutes === 'number' && row.duration_minutes > 0) {
        parts.push(`${Math.round(row.duration_minutes)} phút`);
      }
      parts.push(row.has_notes ? 'Có nhận xét' : 'Đã hoàn thành');
      resultLabel = parts.join(' · ');
      break;
    }
    case 'assignment': {
      title = cleanTitle || 'Bài tập';
      if (safeScore !== null) {
        resultLabel = `Đã chấm · ${formatNumberVi(safeScore)}/100`;
        scoreMax = 100;
        unitLabel = 'điểm';
      } else if (typeof row.attempt_no === 'number' && row.attempt_no > 1) {
        resultLabel = `Đã nộp lại (lần ${row.attempt_no})`;
      } else {
        resultLabel = 'Đã nộp bài';
      }
      break;
    }
    case 'ai_practice': {
      const skillPrefix = row.skill ? `Tự luyện ${SKILL_NAMES_VI[row.skill]}` : 'Tự luyện AI';
      title = cleanTitle || skillPrefix;
      resultLabel =
        safeScore !== null
          ? formatScoreWithUnitVi(safeScore, safeMax, row.unit_label)
          : 'Đã hoàn thành';
      break;
    }
    case 'review_log': {
      title = cleanTitle || 'Thẻ ghi nhớ';
      resultLabel = (row.status && REVIEW_RATING_LABELS_VI[row.status]) || 'Đã ôn thẻ';
      break;
    }
    case 'exam': {
      title = cleanTitle || 'Bài kiểm tra';
      const extraScore =
        typeof row.extra_score === 'number' && Number.isFinite(row.extra_score)
          ? row.extra_score
          : null;
      const extraMax =
        typeof row.extra_max === 'number' && Number.isFinite(row.extra_max) && row.extra_max > 0
          ? row.extra_max
          : null;
      if (safeScore !== null && extraScore !== null && extraMax !== null) {
        resultLabel = `${Math.round(safeScore)}% (${formatNumberVi(extraScore)}/${formatNumberVi(extraMax)})`;
      } else if (safeScore !== null) {
        resultLabel = `${Math.round(safeScore)}%`;
      } else if (row.status === 'submitted') {
        resultLabel = 'Đã nộp · Chờ chấm điểm';
      } else {
        resultLabel = 'Đã nộp bài';
      }
      break;
    }
    case 'ai_conversation': {
      title = cleanTitle || 'Hội thoại AI';
      const summary =
        row.summary_payload &&
        typeof row.summary_payload === 'object' &&
        !Array.isArray(row.summary_payload)
          ? (row.summary_payload as Record<string, unknown>)
          : null;
      const estScore =
        summary &&
        typeof summary.estimated_score === 'number' &&
        Number.isFinite(summary.estimated_score)
          ? Math.round(summary.estimated_score * 100) / 100
          : null;
      const summaryUnit =
        summary && typeof summary.unit_label === 'string' && summary.unit_label.trim()
          ? summary.unit_label.trim()
          : null;
      const summaryCefr =
        summary && typeof summary.cefr_level === 'string' && summary.cefr_level.trim()
          ? summary.cefr_level.trim()
          : null;
      if (estScore !== null) {
        score = estScore;
        unitLabel = summaryUnit;
      }
      const parts: string[] = [];
      if (estScore !== null) {
        parts.push(formatScoreWithUnitVi(estScore, null, summaryUnit));
      }
      if (summaryCefr) parts.push(summaryCefr);
      if (typeof row.turn_count === 'number' && row.turn_count > 0) {
        parts.push(`${row.turn_count} lượt thoại`);
      }
      if (parts.length === 0) {
        parts.push(row.status === 'completed' ? 'Đã hoàn thành' : 'Đang luyện tập');
      }
      resultLabel = parts.join(' · ');
      break;
    }
    case 'pce_evaluation': {
      title = cleanTitle || 'Đánh giá cuối chặng';
      const parts: string[] = [];
      if (safeScore !== null) {
        parts.push(`${formatNumberVi(safeScore)}/100`);
        scoreMax = 100;
        unitLabel = 'điểm';
      }
      if (row.achieved_cefr) parts.push(`Đạt ${row.achieved_cefr}`);
      const decisionLabel = row.mastery_decision
        ? MASTERY_DECISION_LABELS_VI[row.mastery_decision]
        : undefined;
      if (decisionLabel) {
        parts.push(decisionLabel);
      }
      resultLabel = parts.length > 0 ? parts.join(' · ') : 'Đã nộp bài';
      break;
    }
    case 'assessment': {
      title = cleanTitle || 'Đánh giá năng lực';
      resultLabel =
        safeScore !== null
          ? formatScoreWithUnitVi(safeScore, safeMax, row.unit_label)
          : 'Đã công bố kết quả';
      break;
    }
    case 'learning_plan': {
      title = cleanTitle || 'Lộ trình học tập';
      resultLabel =
        typeof row.attempt_no === 'number' && row.attempt_no > 0
          ? `Lộ trình phiên bản ${row.attempt_no}`
          : 'Đã công bố lộ trình';
      break;
    }
    case 'goal_evidence': {
      title = cleanTitle || 'Mục tiêu học tập';
      const parts: string[] = [];
      const attainmentLabel = row.status ? ATTAINMENT_LABELS_VI[row.status] : undefined;
      if (attainmentLabel) {
        parts.push(attainmentLabel);
      }
      if (safeScore !== null) {
        parts.push(`${formatNumberVi(safeScore)}/100`);
      }
      resultLabel = parts.length > 0 ? parts.join(' · ') : 'Đã ghi minh chứng';
      break;
    }
  }

  return {
    id: row.id,
    kind: row.kind,
    entity_id: row.entity_id,
    occurred_at: row.occurred_at,
    title,
    skill: row.skill,
    result_label: resultLabel,
    score,
    score_max: scoreMax,
    unit_label: unitLabel,
    status: row.status,
  };
}
