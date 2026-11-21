import { AppError } from '../../../shared/errors/app-error';
import { SKILLS } from './learning-policy';
import type { Skill, SkillScore } from './learning-policy';

export type RubricProgram = 'legacy_internal' | 'general_communication' | 'ielts_academic';
export type AggregationRule = 'direct_skill' | 'mean_integer' | 'mean_half_band';
export type ReviewStatus = 'legacy' | 'pending_specialist_review' | 'approved';
export type AttainmentLevel = 'needs_practice' | 'with_support' | 'independent';
export type RequiredAttainment = 'with_support' | 'independent';
export type CefrLevel = 'Pre-A1' | 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

export const CEFR_LEVELS: readonly CefrLevel[] = [
  'Pre-A1',
  'A1',
  'A2',
  'B1',
  'B2',
  'C1',
  'C2',
] as const;

export interface RubricCriterion {
  id: string;
  rubric_version: string;
  skill: Skill;
  task_code: string;
  criterion_code: string;
  title: string;
  description: string;
  display_order: number;
  weight: number;
}

export interface RubricMetadata {
  version: string;
  program: RubricProgram;
  title: string;
  scale_min: number;
  scale_max: number;
  step: number;
  unit_label: string;
  aggregation_rule: AggregationRule;
  review_status: ReviewStatus;
}

export interface RubricDefinition extends RubricMetadata {
  source_reference: string;
  active: boolean;
  criteria: RubricCriterion[];
}

export interface CriterionScoreInput {
  criterion_id: string;
  score: number;
  rationale: string;
}

export interface CriterionScoreDetail {
  criterion_id: string;
  skill: Skill;
  task_code: string;
  criterion_code: string;
  title: string;
  score: number;
  rationale: string;
}

export interface GoalRequirement {
  min_evidence_count: number;
  required_attainment: RequiredAttainment;
}

export interface EvidenceReadiness {
  required_count: number;
  required_attainment: RequiredAttainment;
  qualifying_count: number;
  ready: boolean;
  missing_count: number;
}

const HUNDREDTHS_TOLERANCE = 1e-6;

export function toRubricMetadata(rubric: RubricMetadata): RubricMetadata {
  return {
    version: rubric.version,
    program: rubric.program,
    title: rubric.title,
    scale_min: rubric.scale_min,
    scale_max: rubric.scale_max,
    step: rubric.step,
    unit_label: rubric.unit_label,
    aggregation_rule: rubric.aggregation_rule,
    review_status: rubric.review_status,
  };
}

export function toHundredths(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  const scaled = value * 100;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) >= HUNDREDTHS_TOLERANCE) return null;
  return rounded;
}

export function isValidRubricScore(
  value: number,
  rubric: Pick<RubricMetadata, 'scale_min' | 'scale_max' | 'step'>,
): boolean {
  const scoreH = toHundredths(value);
  const minH = toHundredths(rubric.scale_min);
  const maxH = toHundredths(rubric.scale_max);
  const stepH = toHundredths(rubric.step);
  if (scoreH === null || minH === null || maxH === null || stepH === null || stepH <= 0) {
    return false;
  }
  return scoreH >= minH && scoreH <= maxH && (scoreH - minH) % stepH === 0;
}

export function assertRubricScore(
  value: number,
  rubric: Pick<RubricMetadata, 'scale_min' | 'scale_max' | 'step'>,
  code = 'INVALID_RUBRIC_SCORE',
): void {
  if (!isValidRubricScore(value, rubric)) {
    throw new AppError(422, code);
  }
}

export function validateTargetScore(
  score: number | null,
  rubric?: Pick<RubricMetadata, 'scale_min' | 'scale_max' | 'step'>,
): void {
  if (score === null) return;
  const bounds = rubric ?? { scale_min: 0, scale_max: 100, step: 0.01 };
  assertRubricScore(score, bounds, 'INVALID_TARGET_SCORE');
}

export function aggregateCriterionScores(
  scores: readonly { score: number }[],
  rule: AggregationRule,
): number {
  if (scores.length === 0) throw new AppError(422, 'INCOMPLETE_CRITERIA');
  let totalH = 0;
  for (const item of scores) {
    const h = toHundredths(item.score);
    if (h === null) throw new AppError(422, 'INVALID_RUBRIC_SCORE');
    totalH += h;
  }
  const avgH = totalH / scores.length;
  if (rule === 'mean_integer') return Math.round(avgH / 100);
  if (rule === 'mean_half_band') return Math.round((avgH * 2) / 100) / 2;
  return Math.round(avgH) / 100;
}

export function computeSkillDelta(initial: number, final: number, rule: AggregationRule): number {
  if (rule === 'mean_integer') return Math.round(final - initial);
  if (rule === 'mean_half_band') return Math.round((final - initial) * 2) / 2;
  return Math.round((final - initial) * 100) / 100;
}

/**
 * Official IELTS Overall Band rounding:
 * average of 4 skills rounded to the nearest 0.5 (.25 -> .5, .75 -> next whole band).
 * Uses integer hundredths math to eliminate floating-point drift.
 */
export function computeIeltsOverallBand(
  scores: readonly { skill: Skill; score: number }[],
): number | null {
  const bySkill = new Map<Skill, number>();
  for (const item of scores) {
    bySkill.set(item.skill, item.score);
  }
  if (SKILLS.some((skill) => !bySkill.has(skill))) {
    return null;
  }
  let sumH = 0;
  for (const skill of SKILLS) {
    const score = bySkill.get(skill);
    if (score === undefined) return null;
    const h = toHundredths(score);
    if (h === null || h < 0 || h > 900) return null;
    sumH += h;
  }
  const avgH = sumH / 4;
  return Math.min(9, Math.max(0, Math.floor((avgH + 25) / 50) * 0.5));
}

/**
 * Official Cambridge English / IELTS to CEFR alignment scale.
 */
export function mapIeltsBandToCefr(overallBand: number): CefrLevel {
  if (overallBand >= 8.5) return 'C2';
  if (overallBand >= 7.0) return 'C1';
  if (overallBand >= 5.5) return 'B2';
  if (overallBand >= 4.0) return 'B1';
  if (overallBand >= 3.0) return 'A2';
  if (overallBand >= 2.0) return 'A1';
  return 'Pre-A1';
}

/**
 * Reference CEFR alignment for 0–100 General Communication / internal percentage scale.
 */
export function mapGeneralScoreToCefr(score100: number): CefrLevel {
  if (score100 >= 90) return 'C2';
  if (score100 >= 80) return 'C1';
  if (score100 >= 65) return 'B2';
  if (score100 >= 50) return 'B1';
  if (score100 >= 35) return 'A2';
  if (score100 >= 20) return 'A1';
  return 'Pre-A1';
}

/**
 * Official IELTS Writing composite band: Task 1 carries 1/3 weight and Task 2 carries 2/3 weight,
 * rounded to the nearest 0.5 band (.25 -> .5, .75 -> next whole band).
 */
export function computeWeightedIeltsWritingBand(task1Band: number, task2Band: number): number {
  const ieltsScale = { scale_min: 0, scale_max: 9, step: 0.5 };
  assertRubricScore(task1Band, ieltsScale);
  assertRubricScore(task2Band, ieltsScale);
  const t1H = toHundredths(task1Band);
  const t2H = toHundredths(task2Band);
  if (t1H === null || t2H === null) {
    throw new AppError(422, 'INVALID_RUBRIC_SCORE');
  }
  const weightedH = (t1H + 2 * t2H) / 3;
  return Math.min(9, Math.max(0, Math.floor((weightedH + 25) / 50) * 0.5));
}

export function computeAssessmentOverallSummary(
  rubric: Pick<RubricMetadata, 'program' | 'aggregation_rule' | 'scale_min' | 'scale_max'>,
  scores: readonly { skill: Skill; score: number }[],
): { overall_score: number; cefr_level: CefrLevel } | null {
  const bySkill = new Map<Skill, number>();
  for (const item of scores) {
    bySkill.set(item.skill, item.score);
  }
  if (SKILLS.some((skill) => !bySkill.has(skill))) {
    return null;
  }
  if (rubric.program === 'ielts_academic') {
    const overallBand = computeIeltsOverallBand(scores);
    if (overallBand === null) return null;
    return {
      overall_score: overallBand,
      cefr_level: mapIeltsBandToCefr(overallBand),
    };
  }
  const fourScores = SKILLS.map((skill) => ({ score: bySkill.get(skill) ?? 0 }));
  const overall = aggregateCriterionScores(fourScores, rubric.aggregation_rule);
  const span = rubric.scale_max - rubric.scale_min;
  const normalized100 = span > 0 ? ((overall - rubric.scale_min) / span) * 100 : overall;
  return {
    overall_score: overall,
    cefr_level: mapGeneralScoreToCefr(normalized100),
  };
}

export function prepareAssessmentScores(
  rubric: RubricMetadata,
  criteria: readonly RubricCriterion[],
  skillScores: readonly SkillScore[],
  criterionScores: readonly CriterionScoreInput[],
  requireComplete: boolean,
): { scores: SkillScore[]; criterionScores: CriterionScoreInput[] } {
  if (new Set(skillScores.map((s) => s.skill)).size !== skillScores.length) {
    throw new AppError(422, 'DUPLICATE_SKILL');
  }
  for (const entry of skillScores) {
    assertRubricScore(entry.score, rubric);
  }
  if (new Set(criterionScores.map((c) => c.criterion_id)).size !== criterionScores.length) {
    throw new AppError(422, 'DUPLICATE_CRITERION');
  }
  if (rubric.aggregation_rule === 'direct_skill') {
    if (criterionScores.length > 0) throw new AppError(422, 'INVALID_CRITERION');
    if (
      requireComplete &&
      (skillScores.length !== SKILLS.length ||
        SKILLS.some((skill) => !skillScores.some((entry) => entry.skill === skill)))
    ) {
      throw new AppError(422, 'INCOMPLETE_RUBRIC');
    }
    return { scores: [...skillScores], criterionScores: [] };
  }

  const criterionMap = new Map(criteria.map((c) => [c.id, c]));
  const grouped = new Map<Skill, { input: CriterionScoreInput; meta: RubricCriterion }[]>();
  for (const entry of criterionScores) {
    const meta = criterionMap.get(entry.criterion_id);
    if (!meta) throw new AppError(422, 'INVALID_CRITERION');
    assertRubricScore(entry.score, rubric);
    const list = grouped.get(meta.skill) ?? [];
    list.push({ input: entry, meta });
    grouped.set(meta.skill, list);
  }

  const skillMap = new Map<Skill, SkillScore>(skillScores.map((s) => [s.skill, s]));
  const completedSkills = new Set<Skill>();

  for (const [skill, entries] of grouped) {
    const taskCodes = new Set(entries.map((e) => e.meta.task_code));
    if (taskCodes.size > 1) throw new AppError(422, 'MIXED_RUBRIC_TASKS');
    const chosenTask = entries[0]?.meta.task_code;
    if (!chosenTask) continue;
    const expectedCriteria = criteria.filter(
      (c) => c.skill === skill && c.task_code === chosenTask,
    );
    const completeForSkill =
      expectedCriteria.length > 0 &&
      entries.length === expectedCriteria.length &&
      expectedCriteria.every((expected) => entries.some((e) => e.meta.id === expected.id));

    if (!completeForSkill) {
      if (requireComplete) throw new AppError(422, 'INCOMPLETE_CRITERIA');
      continue;
    }

    completedSkills.add(skill);
    const aggregated = aggregateCriterionScores(
      entries.map((e) => ({ score: e.input.score })),
      rubric.aggregation_rule,
    );
    const existing = skillMap.get(skill);
    if (existing) {
      if (toHundredths(existing.score) !== toHundredths(aggregated)) {
        throw new AppError(422, 'SKILL_SCORE_MISMATCH');
      }
    } else {
      skillMap.set(skill, { skill, score: aggregated, rationale: '' });
    }
  }

  if (requireComplete) {
    if (skillMap.size !== SKILLS.length || SKILLS.some((skill) => !skillMap.has(skill))) {
      throw new AppError(422, 'INCOMPLETE_RUBRIC');
    }
    if (SKILLS.some((skill) => !completedSkills.has(skill))) {
      throw new AppError(422, 'INCOMPLETE_CRITERIA');
    }
  }

  const normalizedScores: SkillScore[] = [];
  for (const entry of skillScores) {
    const current = skillMap.get(entry.skill);
    if (current) normalizedScores.push(current);
  }
  for (const skill of SKILLS) {
    if (!skillScores.some((entry) => entry.skill === skill)) {
      const computed = skillMap.get(skill);
      if (computed) normalizedScores.push(computed);
    }
  }

  return {
    scores: normalizedScores,
    criterionScores: [...criterionScores],
  };
}

export function isQualifyingAttainment(
  attainment: AttainmentLevel,
  required: RequiredAttainment,
): boolean {
  if (required === 'independent') return attainment === 'independent';
  return attainment === 'with_support' || attainment === 'independent';
}

export function evaluateGoalEvidenceReadiness(
  requirement: GoalRequirement | null,
  attainmentsAcrossLineage: readonly AttainmentLevel[],
): EvidenceReadiness | null {
  if (!requirement) return null;
  const qualifying = attainmentsAcrossLineage.filter((level) =>
    isQualifyingAttainment(level, requirement.required_attainment),
  ).length;
  return {
    required_count: requirement.min_evidence_count,
    required_attainment: requirement.required_attainment,
    qualifying_count: qualifying,
    ready: qualifying >= requirement.min_evidence_count,
    missing_count: Math.max(0, requirement.min_evidence_count - qualifying),
  };
}
