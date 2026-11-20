import { collectPages } from './api';
import type { AssessmentWithRubric, RubricDefinition } from './rubric-catalog';
import { hasCompleteCriteriaForAssessment } from './rubric-catalog';

export type Assessment = AssessmentWithRubric;
export type Skill = Assessment['scores'][number]['skill'];
export const skillNames = { listening: 'Nghe', speaking: 'Nói', reading: 'Đọc', writing: 'Viết' };
export const assessmentSkills = ['listening', 'speaking', 'reading', 'writing'] as const;

export function loadAssessments(enrollmentId: string, signal: AbortSignal) {
  return collectPages<Assessment>('/assessments', { enrollment_id: enrollmentId }, signal);
}

export function latestAssessment(rows: readonly Assessment[]) {
  const replaced = new Set(
    rows.filter((row) => row.status === 'published').map((row) => row.supersedes_id),
  );
  return rows
    .filter((row) => row.status === 'published' && !replaced.has(row.id))
    .sort(
      (a, b) =>
        b.assessed_at.localeCompare(a.assessed_at) ||
        b.created_at.localeCompare(a.created_at) ||
        b.id.localeCompare(a.id),
    )[0];
}

export function completeAssessment(row: Assessment, rubric?: RubricDefinition) {
  return hasCompleteCriteriaForAssessment(row, rubric);
}
