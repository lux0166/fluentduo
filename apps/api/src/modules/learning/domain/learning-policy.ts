import { AppError, checkVersion } from '../../../shared/errors/app-error';
import { isAdminWithAnyPermission } from '../../../shared/authorization/actor';
import type { Actor } from '../../../shared/authorization/actor';
import type { AggregationRule } from './rubrics';

export const SKILLS = ['listening', 'speaking', 'reading', 'writing'] as const;
export type Skill = (typeof SKILLS)[number];
export const ERROR_CATEGORIES = ['pronunciation', 'grammar', 'vocabulary', 'fluency'] as const;
export type ErrorCategory = (typeof ERROR_CATEGORIES)[number];
export interface SkillScore {
  skill: Skill;
  score: number;
  rationale: string;
}
export const CURRENT_RUBRIC = 'internal-v1';

export function validateScores(scores: readonly SkillScore[], complete = false): void {
  if (new Set(scores.map((score) => score.skill)).size !== scores.length)
    throw new AppError(422, 'DUPLICATE_SKILL');
  if (
    complete &&
    (scores.length !== SKILLS.length ||
      SKILLS.some((skill) => !scores.some((score) => score.skill === skill)))
  )
    throw new AppError(422, 'INCOMPLETE_RUBRIC');
}

export function assertSubmissionEditable(
  actualVersion: number | null,
  expectedVersion: number,
  reviewedAt: Date | null,
  deadline: Date,
  now: Date,
): void {
  checkVersion(actualVersion ?? 0, expectedVersion);
  if (reviewedAt) throw new AppError(409, 'SUBMISSION_ALREADY_REVIEWED');
  if (now.getTime() >= deadline.getTime()) throw new AppError(409, 'DEADLINE_PASSED');
}

export function planStatusForStudent(status: string | undefined): 'published' | 'retired' {
  if (status === undefined || status === 'published') return 'published';
  if (status === 'retired') return 'retired';
  throw new AppError(422, 'INVALID_PLAN_STATUS_FILTER');
}

export function canReadLearningDrafts(actor: Actor, mentorId: string): boolean {
  return (
    isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage') ||
    (actor.roles.includes('teacher') && actor.id === mentorId)
  );
}

export interface Measurement {
  id: string;
  assessed_at: Date;
  scores: SkillScore[];
}
export function compareMeasurements(
  measurements: Measurement[],
  rule: AggregationRule = 'direct_skill',
) {
  const baseline = measurements[0] ?? null;
  const latest = measurements.at(-1) ?? null;
  return {
    baseline,
    latest,
    comparison_available: measurements.length > 1,
    skills: SKILLS.map((skill) => {
      const initial = baseline?.scores.find((score) => score.skill === skill)?.score ?? null;
      const final = latest?.scores.find((score) => score.skill === skill)?.score ?? null;
      let delta: number | null = null;
      if (measurements.length > 1 && initial !== null && final !== null) {
        if (rule === 'mean_integer') delta = Math.round(final - initial);
        else if (rule === 'mean_half_band') delta = Math.round((final - initial) * 2) / 2;
        else delta = Math.round((final - initial) * 100) / 100;
      }
      return {
        skill,
        baseline: initial,
        latest: final,
        delta,
      };
    }),
  };
}
