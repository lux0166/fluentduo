import type { Plan } from './api';
import type { Assessment, Skill } from './assessment-data';
import { calendarDate } from './dates';
import type { RubricMetadata } from './rubric-catalog';
import { isCalendarDate } from './stage-data';
import type { StageItem, StageReport } from './stage-data';

export type MilestoneFilter = 'all' | 'in_progress' | 'not_started' | 'completed' | 'overdue';

export type MilestoneVisualState = 'completed' | 'overdue' | 'in_progress' | 'not_started';

export interface SkillTargetSummary {
  skill: Skill;
  currentScore: number | null;
  targetScore: number | null;
  itemCount: number;
  completedCount: number;
  progressRatio: number | null;
}

const DAY_MS = 86_400_000;

function indexStageItems(progress?: StageReport): ReadonlyMap<string, StageItem> {
  const map = new Map<string, StageItem>();
  if (!progress) return map;
  for (const row of progress.items) {
    map.set(row.item_id, row);
  }
  return map;
}

export function milestoneProgressPercent(
  state: MilestoneVisualState,
  qualifying: number | undefined,
  minimum: number | undefined,
  score: number | null,
  target: number | null,
): number | null {
  if (state === 'completed') return 100;
  const ratio = (value: number, total: number) =>
    Math.max(0, Math.min(100, Math.round((value / total) * 100)));
  if (minimum !== undefined && minimum > 0) {
    return qualifying === undefined ? null : ratio(qualifying, minimum);
  }
  return score !== null && target !== null && target > 0 ? ratio(score, target) : null;
}

export function resolveMilestoneState(stage?: StageItem): MilestoneVisualState {
  if (stage?.status === 'completed') return 'completed';
  if (stage?.overdue) return 'overdue';
  if (stage?.status === 'in_progress') return 'in_progress';
  return 'not_started';
}

export function findSpotlightItemId(
  items: readonly Plan['items'][number][],
  progress?: StageReport,
): string | undefined {
  if (items.length === 0) return undefined;
  const stageMap = indexStageItems(progress);

  const overdue = items.find((item) => {
    const stage = stageMap.get(item.id);
    return stage?.status !== 'completed' && Boolean(stage?.overdue);
  });
  if (overdue) return overdue.id;

  const inProgress = items.find((item) => stageMap.get(item.id)?.status === 'in_progress');
  if (inProgress) return inProgress.id;

  const notStarted = items.find((item) => {
    const stage = stageMap.get(item.id);
    return !stage || stage.status === 'not_started';
  });
  return notStarted?.id;
}

export function daysUntilTarget(
  targetDate: string | null | undefined,
  asOfDate: string | null | undefined,
): number | null {
  if (!targetDate || !asOfDate) return null;
  const targetClean = targetDate.trim();
  const asOfClean = asOfDate.trim();
  if (!isCalendarDate(targetClean) || !isCalendarDate(asOfClean)) return null;
  const targetMs = Date.parse(targetClean + 'T00:00:00Z');
  const asOfMs = Date.parse(asOfClean + 'T00:00:00Z');
  if (!Number.isFinite(targetMs) || !Number.isFinite(asOfMs)) return null;
  return Math.round((targetMs - asOfMs) / DAY_MS);
}

export function formatRelativeTargetDate(
  days: number | null,
): { label: string; tone: 'muted' | 'warning' | 'danger' } | null {
  if (days === null || !Number.isFinite(days)) return null;
  if (days < 0) return { label: `Trễ ${Math.abs(days)} ngày`, tone: 'danger' };
  if (days === 0) return { label: 'Hôm nay', tone: 'warning' };
  if (days <= 7) return { label: `Còn ${days} ngày`, tone: 'warning' };
  return { label: `Còn ${days} ngày`, tone: 'muted' };
}

export function skillScoreMap(
  assessment: Assessment | undefined,
  rubric: RubricMetadata,
): ReadonlyMap<Skill, number> {
  const scores = new Map<Skill, number>();
  if (!assessment) return scores;
  const assessmentRubricVersion = assessment.rubric_version ?? 'internal-v1';
  if (assessmentRubricVersion !== rubric.version) return scores;
  for (const row of assessment.scores) {
    if (Number.isFinite(row.score)) {
      scores.set(row.skill, row.score);
    }
  }
  return scores;
}

export function buildSkillTargetSummaries(
  plan: Plan,
  progress: StageReport | undefined,
  assessment: Assessment | undefined,
  rubric: RubricMetadata,
): SkillTargetSummary[] {
  const stageMap = indexStageItems(progress);
  const currentScores = skillScoreMap(assessment, rubric);

  const buckets = new Map<
    Skill,
    { targetScore: number | null; itemCount: number; completedCount: number }
  >();

  for (const item of plan.items) {
    const existing = buckets.get(item.skill) ?? {
      targetScore: null,
      itemCount: 0,
      completedCount: 0,
    };
    existing.itemCount += 1;
    if (stageMap.get(item.id)?.status === 'completed') {
      existing.completedCount += 1;
    }
    if (item.target_score !== null && Number.isFinite(item.target_score)) {
      existing.targetScore =
        existing.targetScore === null
          ? item.target_score
          : Math.max(existing.targetScore, item.target_score);
    }
    buckets.set(item.skill, existing);
  }

  const summaries: SkillTargetSummary[] = [];
  for (const [skill, bucket] of buckets.entries()) {
    const currentScore = currentScores.get(skill) ?? null;
    const { targetScore, itemCount, completedCount } = bucket;

    let progressRatio: number | null = null;
    if (currentScore !== null && targetScore !== null) {
      if (currentScore >= targetScore) {
        progressRatio = 1;
      } else if (targetScore > rubric.scale_min) {
        const raw = (currentScore - rubric.scale_min) / (targetScore - rubric.scale_min);
        progressRatio = Math.max(0, Math.min(1, raw));
      }
    } else if (progress && itemCount > 0) {
      progressRatio = Math.max(0, Math.min(1, completedCount / itemCount));
    }

    summaries.push({
      skill,
      currentScore,
      targetScore,
      itemCount,
      completedCount,
      progressRatio,
    });
  }
  return summaries;
}

export function filterMilestones(
  items: readonly Plan['items'][number][],
  progress: StageReport | undefined,
  filter: MilestoneFilter,
): Plan['items'][number][] {
  if (filter === 'all') return [...items];
  const stageMap = indexStageItems(progress);
  return items.filter((item) => {
    const stage = stageMap.get(item.id);
    if (filter === 'completed') return stage?.status === 'completed';
    if (filter === 'overdue') return stage?.status !== 'completed' && Boolean(stage?.overdue);
    if (filter === 'in_progress') return stage?.status === 'in_progress';
    return !stage || stage.status === 'not_started';
  });
}

export function formatVersionOptionLabel(plan: Plan): string {
  const statusLabel = plan.status === 'published' ? 'Đang áp dụng' : 'Phiên bản trước';
  const datePart = plan.published_at ? ` · ${calendarDate(plan.published_at)}` : '';
  return `Phiên bản ${plan.revision} · ${statusLabel}${datePart}`;
}
