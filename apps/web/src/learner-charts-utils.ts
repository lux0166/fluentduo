import type { Plan } from './api';
import { extractFrameworkRoadmap, type PceRoadmapResponse } from './pce/pce-data';
import { assessmentSkills, type Assessment, type Skill } from './assessment-data';
import { calendarDate } from './dates';
import {
  computeAssessmentOverallSummaryClient,
  type CefrLevel,
  type ProgressWithRubric,
  type RubricMetadata,
} from './rubric-catalog';
import type { StageReport } from './stage-data';

export const CEFR_LEVELS: readonly CefrLevel[] = ['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

const RADAR_ANGLES_DEG: Record<Skill, number> = {
  listening: -90,
  speaking: 0,
  reading: 90,
  writing: 180,
};

export interface RadarVertex {
  skill: Skill;
  x: number;
  y: number;
  value: number | null;
  ratio: number;
}

export interface TrendPoint {
  id: string;
  assessedAt: string;
  label: string;
  overall: number | null;
  scores: Partial<Record<Skill, number>>;
  isBaseline: boolean;
  isLatest: boolean;
}

export interface EfficacyMetrics {
  overallBaseline: number | null;
  overallLatest: number | null;
  overallDelta: number | null;
  strongestGain: {
    skill: Skill;
    delta: number;
    baseline: number;
    latest: number;
  } | null;
  attendanceRate: number | null;
  assignmentRate: number | null;
  completedGoals: number;
  totalGoals: number;
  priorCompletedGoals: number;
}

export function normalizeScore(
  value: number | null | undefined,
  rubric: Pick<RubricMetadata, 'scale_min' | 'scale_max'>,
): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const span = rubric.scale_max - rubric.scale_min;
  if (!Number.isFinite(span) || span <= 0) return null;
  const ratio = (value - rubric.scale_min) / span;
  return Math.min(1, Math.max(0, ratio));
}

export function cefrBandIndex(level: CefrLevel | null | undefined): number {
  return level ? CEFR_LEVELS.indexOf(level) : -1;
}

export function effectivePublishedAssessments(
  rows: readonly Assessment[],
  rubricVersion?: string,
): Assessment[] {
  const published = rows.filter((row) => row.status === 'published');
  const replaced = new Set(published.map((row) => row.supersedes_id).filter(Boolean));
  return published
    .filter((row) => {
      if (replaced.has(row.id)) return false;
      if (rubricVersion !== undefined) {
        return (row.rubric_version ?? 'internal-v1') === rubricVersion;
      }
      return true;
    })
    .sort(
      (a, b) =>
        a.assessed_at.localeCompare(b.assessed_at) ||
        a.created_at.localeCompare(b.created_at) ||
        a.id.localeCompare(b.id),
    );
}

export function findBaselineAssessment(
  rows: readonly Assessment[],
  rubricVersion: string,
): Assessment | undefined {
  return effectivePublishedAssessments(rows, rubricVersion)[0];
}

export function buildRadarPolygonPoints(
  scores: ReadonlyMap<Skill, number>,
  rubric: Pick<RubricMetadata, 'scale_min' | 'scale_max'>,
  cx: number,
  cy: number,
  radius: number,
): RadarVertex[] {
  return assessmentSkills.map((skill) => {
    const raw = scores.get(skill);
    const value = raw !== undefined && Number.isFinite(raw) ? raw : null;
    const ratio = normalizeScore(value, rubric) ?? 0;
    const rad = (RADAR_ANGLES_DEG[skill] * Math.PI) / 180;
    const r = radius * ratio;
    return {
      skill,
      x: Math.round((cx + r * Math.cos(rad)) * 100) / 100,
      y: Math.round((cy + r * Math.sin(rad)) * 100) / 100,
      value,
      ratio,
    };
  });
}

export function buildTrendSeries(
  rows: readonly Assessment[],
  rubric: RubricMetadata,
): TrendPoint[] {
  const chain = effectivePublishedAssessments(rows, rubric.version);
  return chain.map((row, index) => {
    const scores: Partial<Record<Skill, number>> = {};
    for (const entry of row.scores) {
      if (Number.isFinite(entry.score)) {
        scores[entry.skill] = entry.score;
      }
    }
    const computed = computeAssessmentOverallSummaryClient(rubric, row.scores);
    const overall =
      row.overall_score !== undefined &&
      row.overall_score !== null &&
      Number.isFinite(row.overall_score)
        ? row.overall_score
        : (computed?.overall_score ?? null);
    return {
      id: row.id,
      assessedAt: row.assessed_at,
      label: calendarDate(row.assessed_at),
      overall,
      scores,
      isBaseline: index === 0,
      isLatest: index === chain.length - 1,
    };
  });
}

export function computeEfficacyMetrics(
  progress: ProgressWithRubric,
  rubric: RubricMetadata,
  stageReport?: StageReport | null,
): EfficacyMetrics {
  const overallBaseline = progress.baseline
    ? (computeAssessmentOverallSummaryClient(rubric, progress.baseline.scores)?.overall_score ??
      null)
    : null;
  const overallLatest = progress.latest
    ? (computeAssessmentOverallSummaryClient(rubric, progress.latest.scores)?.overall_score ?? null)
    : null;

  const overallDelta =
    progress.comparison_available && overallBaseline !== null && overallLatest !== null
      ? Math.round((overallLatest - overallBaseline) * 100) / 100
      : null;

  let strongestGain: EfficacyMetrics['strongestGain'] = null;
  if (progress.comparison_available) {
    for (const row of progress.skills) {
      if (
        row.delta !== null &&
        row.delta !== undefined &&
        row.baseline !== null &&
        row.latest !== null &&
        row.delta > 0 &&
        (!strongestGain || row.delta > strongestGain.delta)
      ) {
        strongestGain = {
          skill: row.skill,
          delta: row.delta,
          baseline: row.baseline,
          latest: row.latest,
        };
      }
    }
  }

  const lessonDenom = progress.lessons.completed + progress.lessons.no_show;
  const attendanceRate =
    lessonDenom > 0 ? Math.round((progress.lessons.completed / lessonDenom) * 100) : null;

  const assignmentRate =
    progress.assignments.assigned > 0
      ? Math.min(
          100,
          Math.round((progress.assignments.submitted / progress.assignments.assigned) * 100),
        )
      : null;

  return {
    overallBaseline,
    overallLatest,
    overallDelta,
    strongestGain,
    attendanceRate,
    assignmentRate,
    completedGoals: stageReport?.summary.completed ?? 0,
    totalGoals: stageReport?.summary.total ?? 0,
    priorCompletedGoals: stageReport?.prior_completed_count ?? 0,
  };
}

export function extractPlanTargetMap(
  plan: Plan | undefined,
  planRubricVersion: string | undefined,
  activeRubricVersion: string,
): ReadonlyMap<Skill, number> {
  const targets = new Map<Skill, number>();
  if (!plan || (planRubricVersion ?? 'internal-v1') !== activeRubricVersion) return targets;
  for (const item of plan.items) {
    if (item.target_score !== null && Number.isFinite(item.target_score)) {
      const prev = targets.get(item.skill);
      if (prev === undefined || item.target_score > prev) {
        targets.set(item.skill, item.target_score);
      }
    }
  }
  return targets;
}

export function resolveProgressRoadmapKpi(
  metrics: {
    overallDelta: number | null;
    completedGoals: number;
    totalGoals: number;
    priorCompletedGoals: number;
  },
  pceRoadmap?: PceRoadmapResponse | null,
): { value: string; subtitle: string } {
  const trendSubtitle =
    metrics.overallDelta !== null
      ? metrics.overallDelta > 0
        ? 'Đang đi đúng hướng'
        : metrics.overallDelta < 0
          ? 'Cần ôn tập thêm'
          : 'Giữ vững phong độ'
      : 'Theo dõi theo chặng';

  if (metrics.totalGoals > 0) {
    return {
      value: `${metrics.completedGoals}/${metrics.totalGoals} mục tiêu`,
      subtitle:
        metrics.priorCompletedGoals > 0
          ? `+${metrics.priorCompletedGoals} ở phiên bản trước`
          : trendSubtitle,
    };
  }

  const framework =
    pceRoadmap && typeof pceRoadmap.framework === 'object' && pceRoadmap.framework !== null
      ? pceRoadmap.framework
      : null;
  if (framework) {
    const modules = Array.isArray(pceRoadmap?.modules) ? pceRoadmap.modules : [];
    const activeModules = modules.filter(
      (mod) => mod.status === 'approved' || mod.status === 'completed',
    );
    const allLessons = activeModules.flatMap((mod) =>
      Array.isArray(mod.lessons) ? mod.lessons : [],
    );
    const deliveredLessons = allLessons.filter((lesson) => lesson.status === 'delivered').length;
    const currentModule =
      activeModules.find((mod) => mod.status !== 'completed') ??
      activeModules[activeModules.length - 1] ??
      modules[0];
    const plan = extractFrameworkRoadmap(framework);
    const outlineCount =
      activeModules.length > 0
        ? activeModules.length
        : (plan?.module_outlines?.length ?? modules.length);
    const cefrPair = `${framework.entry_cefr} → ${framework.target_cefr}`;
    const value =
      allLessons.length > 0
        ? `Chặng ${currentModule?.module_index ?? 1} · ${deliveredLessons}/${allLessons.length} bài`
        : outlineCount > 0
          ? `${outlineCount} chặng · ${cefrPair}`
          : `Lộ trình ${cefrPair}`;
    const statusTail =
      metrics.overallDelta !== null
        ? trendSubtitle
        : activeModules.length > 0
          ? 'Đã duyệt'
          : 'Chờ duyệt';
    return {
      value,
      subtitle: `Lộ trình ${cefrPair} · ${statusTail}`,
    };
  }

  if (metrics.priorCompletedGoals > 0) {
    return {
      value: `${metrics.priorCompletedGoals} mục tiêu trước`,
      subtitle: trendSubtitle,
    };
  }

  return {
    value: 'Chưa có lộ trình',
    subtitle: 'Chờ giáo viên thiết lập lộ trình',
  };
}

/**
 * Selects the weakest genuinely measured skill for dashboard highlight.
 * Never selects an unmeasured skill (`latest == null`), even when AI recommendations suggest one.
 */
export function selectPriorityMeasuredSkill(
  skills: ReadonlyArray<{ skill: Skill; latest: number | null }> | undefined,
  weakestSkillCode?: Skill | undefined,
): Skill | undefined {
  if (!skills || skills.length === 0) return undefined;
  const measured = skills.filter(
    (row): row is { skill: Skill; latest: number } =>
      typeof row.latest === 'number' && Number.isFinite(row.latest),
  );
  if (measured.length === 0) return undefined;
  if (weakestSkillCode && measured.some((row) => row.skill === weakestSkillCode)) {
    return weakestSkillCode;
  }
  return [...measured].sort((a, b) => a.latest - b.latest)[0]?.skill;
}

/**
 * Resolves a human status label for the highlighted measured skill on the learner dashboard
 * so high scores (e.g. 100/100) are never mislabelled as "Cần cải thiện".
 */
export function resolvePrioritySkillStatusLabel(
  score: number,
  scale: { scale_min: number; scale_max: number },
): string {
  const span = scale.scale_max - scale.scale_min;
  const ratio = span > 0 ? (score - scale.scale_min) / span : 0;
  if (ratio >= 0.85) return 'Đang giữ tốt';
  if (ratio >= 0.7) return 'Khá ổn';
  return 'Cần cải thiện';
}
