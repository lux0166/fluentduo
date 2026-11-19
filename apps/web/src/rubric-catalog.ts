import { request, useLoad } from './api';
import type { Output, Plan } from './api';
import type { StageItem } from './stage-data';

export type RubricSkill = 'listening' | 'speaking' | 'reading' | 'writing';
export type RubricProgram = 'legacy_internal' | 'general_communication' | 'ielts_academic';
export type AggregationRule = 'direct_skill' | 'mean_integer' | 'mean_half_band';
export type ReviewStatus = 'legacy' | 'pending_specialist_review' | 'approved';
export type RequiredAttainment = 'with_support' | 'independent';

export interface RubricCriterion {
  id: string;
  rubric_version: string;
  skill: RubricSkill;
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

export interface CriterionScore {
  criterion_id: string;
  skill: RubricSkill;
  task_code: string;
  criterion_code: string;
  title: string;
  score: number;
  rationale: string;
}

export interface CriterionScorePayload {
  criterion_id: string;
  score: number;
  rationale: string;
}

export interface GoalRequirement {
  min_evidence_count: number;
  required_attainment: RequiredAttainment;
}

export type BaseAssessment = Output<'/api/v1/assessments/{id}'>;
export type AssessmentWithRubric = BaseAssessment & {
  criterion_scores?: CriterionScore[];
  rubric?: RubricMetadata;
};

export type PlanWithRequirement = Omit<Plan, 'items'> & {
  items: (Plan['items'][number] & { goal_requirement?: GoalRequirement | null })[];
};

export type StageItemWithRequirement = StageItem & {
  goal_requirement?: GoalRequirement | null;
  qualifying_evidence_count?: number;
};

export type ProgressResponse = Output<'/api/v1/enrollments/{id}/progress'>;
export type ProgressWithRubric = ProgressResponse & {
  rubric?: RubricMetadata;
};

export type CheckpointItem =
  Output<'/api/v1/enrollments/{id}/reassessment-checkpoints'>['items'][number];
export type CheckpointWithRubric = Omit<CheckpointItem, 'comparison'> & {
  rubric?: RubricMetadata;
  comparison?: (NonNullable<CheckpointItem['comparison']> & { rubric?: RubricMetadata }) | null;
};

const viNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

export const FALLBACK_RUBRICS: Record<string, RubricMetadata> = {
  'internal-v1': {
    version: 'internal-v1',
    program: 'legacy_internal',
    title: 'Thang điểm nội bộ',
    scale_min: 0,
    scale_max: 100,
    step: 0.01,
    unit_label: 'điểm',
    aggregation_rule: 'direct_skill',
    review_status: 'legacy',
  },
  'historical-demo-v0': {
    version: 'historical-demo-v0',
    program: 'legacy_internal',
    title: 'Historical demo rubric',
    scale_min: 0,
    scale_max: 100,
    step: 0.01,
    unit_label: 'điểm',
    aggregation_rule: 'direct_skill',
    review_status: 'legacy',
  },
  'general-comm-v1': {
    version: 'general-comm-v1',
    program: 'general_communication',
    title: 'General Communication v1',
    scale_min: 0,
    scale_max: 100,
    step: 1,
    unit_label: 'điểm',
    aggregation_rule: 'mean_integer',
    review_status: 'pending_specialist_review',
  },
  'ielts-academic-v1': {
    version: 'ielts-academic-v1',
    program: 'ielts_academic',
    title: 'IELTS Academic v1',
    scale_min: 0,
    scale_max: 9,
    step: 0.5,
    unit_label: 'band',
    aggregation_rule: 'mean_half_band',
    review_status: 'pending_specialist_review',
  },
};

export function resolveRubricMetadata(
  version: string,
  catalog?: readonly RubricMetadata[],
  attached?: RubricMetadata,
): RubricMetadata {
  if (attached && attached.version === version) return attached;
  const match = catalog?.find((row) => row.version === version);
  if (match) return match;
  return (
    FALLBACK_RUBRICS[version] ?? {
      version,
      program: 'legacy_internal',
      title: version,
      scale_min: 0,
      scale_max: 100,
      step: 0.01,
      unit_label: 'điểm',
      aggregation_rule: 'direct_skill',
      review_status: 'legacy',
    }
  );
}

export async function loadRubrics(
  signal: AbortSignal,
  includeInactive = false,
): Promise<RubricDefinition[]> {
  const path = includeInactive ? '/rubrics?include_inactive=true' : '/rubrics';
  const payload = await request<{ items: RubricDefinition[] } | RubricDefinition[]>(path, {
    signal,
  });
  return Array.isArray(payload) ? payload : payload.items;
}

export function useRubrics(includeInactive = false) {
  return useLoad('rubrics:' + String(includeInactive), (signal) =>
    loadRubrics(signal, includeInactive),
  );
}

export function toHundredths(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  const scaled = value * 100;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) >= 1e-6) return null;
  return rounded;
}

export function parseScoreText(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+(?:[.,]\d{1,2})?$/.test(trimmed)) return null;
  const numeric = Number(trimmed.replace(',', '.'));
  return Number.isFinite(numeric) ? numeric : null;
}

export function isScoreInRubricScale(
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

export function scoreValidationMessage(
  rubric: Pick<RubricMetadata, 'scale_min' | 'scale_max' | 'step' | 'unit_label'>,
): string {
  if (rubric.scale_min === 0 && rubric.scale_max === 100 && rubric.step === 0.01) {
    return 'Nhập điểm từ 0 đến 100, tối đa hai chữ số thập phân.';
  }
  if (rubric.step === 1) {
    return (
      'Nhập số nguyên từ ' +
      viNumber.format(rubric.scale_min) +
      ' đến ' +
      viNumber.format(rubric.scale_max) +
      '.'
    );
  }
  if (rubric.unit_label === 'band') {
    return (
      'Nhập band từ ' +
      viNumber.format(rubric.scale_min) +
      ' đến ' +
      viNumber.format(rubric.scale_max) +
      ' theo bước ' +
      viNumber.format(rubric.step) +
      ' (ví dụ 6,5).'
    );
  }
  return (
    'Nhập điểm từ ' +
    viNumber.format(rubric.scale_min) +
    ' đến ' +
    viNumber.format(rubric.scale_max) +
    ' theo bước ' +
    viNumber.format(rubric.step) +
    '.'
  );
}

export function validateScoreText(
  raw: string,
  rubric: Pick<RubricMetadata, 'scale_min' | 'scale_max' | 'step' | 'unit_label'>,
): { value: number | null; error?: string } {
  const parsed = parseScoreText(raw);
  if (parsed === null || !isScoreInRubricScale(parsed, rubric)) {
    return { value: null, error: scoreValidationMessage(rubric) };
  }
  return { value: parsed };
}

export function aggregateCriterionScoresClient(
  scores: readonly number[],
  rule: AggregationRule,
): number | null {
  if (!scores.length) return null;
  let totalH = 0;
  for (const item of scores) {
    const h = toHundredths(item);
    if (h === null) return null;
    totalH += h;
  }
  const avgH = totalH / scores.length;
  if (rule === 'mean_integer') return Math.round(avgH / 100);
  if (rule === 'mean_half_band') return Math.round((avgH * 2) / 100) / 2;
  return Math.round(avgH) / 100;
}

export function formatNumberVi(value: number): string {
  return viNumber.format(value);
}

export function formatScaleSubtitle(
  rubric: Pick<RubricMetadata, 'version' | 'title' | 'scale_min' | 'scale_max' | 'unit_label'>,
): string {
  if (rubric.version === 'internal-v1') {
    return 'Thang điểm nội bộ · 0–100';
  }
  return (
    rubric.title +
    ' · ' +
    viNumber.format(rubric.scale_min) +
    '–' +
    viNumber.format(rubric.scale_max) +
    ' ' +
    rubric.unit_label
  );
}

export function formatScoreWithUnit(
  value: number,
  rubric: Pick<RubricMetadata, 'scale_max' | 'unit_label'>,
): string {
  if (rubric.unit_label === 'band') {
    return 'Band ' + viNumber.format(value) + '/' + viNumber.format(rubric.scale_max);
  }
  return viNumber.format(value) + '/' + viNumber.format(rubric.scale_max);
}

export function formatCriterionScore(
  value: number,
  rubric: Pick<RubricMetadata, 'scale_max' | 'unit_label'>,
): string {
  if (rubric.unit_label === 'band') {
    return viNumber.format(value) + ' band';
  }
  return viNumber.format(value) + '/' + viNumber.format(rubric.scale_max);
}

export function formatDeltaWithUnit(
  delta: number | null | undefined,
  rubric: Pick<RubricMetadata, 'unit_label'>,
): string {
  if (delta == null) return 'Chưa có so sánh';
  if (delta === 0) return 'Không đổi';
  const unit = rubric.unit_label === 'band' ? 'band' : 'điểm';
  return (delta > 0 ? 'Tăng ' : 'Giảm ') + viNumber.format(Math.abs(delta)) + ' ' + unit;
}

export function formatCheckpointScore(
  value: number | null,
  rubric: Pick<RubricMetadata, 'unit_label'>,
): string {
  if (value === null) return 'Chưa có điểm';
  if (rubric.unit_label === 'band') return viNumber.format(value) + ' band';
  return viNumber.format(value);
}

export function formatCheckpointDelta(
  delta: number,
  rubric: Pick<RubricMetadata, 'unit_label'>,
): string {
  const unit = rubric.unit_label === 'band' ? 'band' : 'điểm';
  return (delta > 0 ? '+' : '') + viNumber.format(delta) + ' ' + unit;
}

const TASK_LABELS: Record<string, string> = {
  ielts_writing_task1: 'Writing Task 1 (Biểu đồ / Quy trình)',
  ielts_writing_task2: 'Writing Task 2 (Bài luận)',
  ielts_speaking_full: 'Speaking (Parts 1–3)',
  ielts_listening_academic: 'Listening Academic (Sections 1–4)',
  ielts_reading_academic: 'Reading Academic (Passages 1–3)',
  general_listening: 'Tiêu chí Nghe',
  general_speaking: 'Tiêu chí Nói',
  general_reading: 'Tiêu chí Đọc',
  general_writing: 'Tiêu chí Viết',
};

export function taskDisplayLabel(taskCode: string): string {
  return TASK_LABELS[taskCode] ?? taskCode;
}

export function attainmentRequirementLabel(level: RequiredAttainment): string {
  return level === 'independent' ? 'Tự thực hiện' : 'Thực hiện khi có hỗ trợ';
}

export function taskCodesForSkill(
  criteria: readonly RubricCriterion[],
  skill: RubricSkill,
): string[] {
  const codes: string[] = [];
  for (const row of criteria) {
    if (row.skill === skill && !codes.includes(row.task_code)) {
      codes.push(row.task_code);
    }
  }
  return codes;
}

export function hasCompleteCriteriaForAssessment(
  assessment: AssessmentWithRubric,
  rubric?: RubricDefinition,
): boolean {
  const skills: RubricSkill[] = ['listening', 'speaking', 'reading', 'writing'];
  if (!skills.every((skill) => assessment.scores.some((score) => score.skill === skill))) {
    return false;
  }
  const rule = rubric?.aggregation_rule ?? assessment.rubric?.aggregation_rule;
  if (rule === 'direct_skill' || (!rule && assessment.rubric_version === 'internal-v1')) {
    return true;
  }
  const criterionScores = assessment.criterion_scores;
  if (!criterionScores) return true;
  if (!rubric || !rubric.criteria.length) {
    return criterionScores.length >= 4;
  }
  for (const skill of skills) {
    const entries = criterionScores.filter((item) => item.skill === skill);
    if (!entries.length) return false;
    const tasks = new Set(entries.map((item) => item.task_code));
    if (tasks.size !== 1) return false;
    const [taskCode] = tasks;
    const expected = rubric.criteria.filter(
      (criterion) => criterion.skill === skill && criterion.task_code === taskCode,
    );
    if (
      !expected.length ||
      !expected.every((criterion) => entries.some((entry) => entry.criterion_id === criterion.id))
    ) {
      return false;
    }
  }
  return true;
}
