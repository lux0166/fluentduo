import { request, useLoad } from './api';
import type { Output, Plan } from './api';
import type { StageItem } from './stage-data';

export type RubricSkill = 'listening' | 'speaking' | 'reading' | 'writing';
export type RubricProgram = 'legacy_internal' | 'general_communication' | 'ielts_academic';
export type AggregationRule = 'direct_skill' | 'mean_integer' | 'mean_half_band';
export type ReviewStatus = 'legacy' | 'pending_specialist_review' | 'approved';
export type RequiredAttainment = 'with_support' | 'independent';
export type CefrLevel = 'Pre-A1' | 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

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
  overall_score?: number | null;
  cefr_level?: CefrLevel | null;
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

export const DEFAULT_NUMERIC_SCALE_RUBRIC: RubricMetadata = {
  version: 'internal-v1',
  program: 'legacy_internal',
  title: 'Thang điểm nội bộ',
  scale_min: 0,
  scale_max: 100,
  step: 0.01,
  unit_label: 'điểm',
  aggregation_rule: 'direct_skill',
  review_status: 'legacy',
};

export function resolveRubricMetadata(
  version: string,
  catalog?: readonly RubricMetadata[],
  attached?: RubricMetadata,
): RubricMetadata {
  if (attached && attached.version === version) return attached;
  const match = catalog?.find((row) => row.version === version);
  if (match) return match;
  if (version === DEFAULT_NUMERIC_SCALE_RUBRIC.version) return DEFAULT_NUMERIC_SCALE_RUBRIC;
  return {
    version,
    program: 'legacy_internal',
    title: version,
    scale_min: 0,
    scale_max: 100,
    step: 0.01,
    unit_label: 'điểm',
    aggregation_rule: 'direct_skill',
    review_status: 'legacy',
  };
}

export async function loadRubrics(
  signal: AbortSignal,
  includeInactive = false,
): Promise<RubricDefinition[]> {
  const path = includeInactive ? '/rubrics?include_inactive=true' : '/rubrics';
  const payload = await request<{ items?: RubricDefinition[] } | RubricDefinition[]>(path, {
    signal,
  });
  if (Array.isArray(payload)) return payload;
  return Array.isArray(payload?.items) ? payload.items : [];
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

const RUBRIC_DISPLAY_TITLES: Readonly<Record<string, string>> = {
  'internal-v1': 'Thang điểm nội bộ',
  'general-comm-v1': 'Giao tiếp tổng quát v1',
};

export function formatRubricTitle(rubric: Pick<RubricMetadata, 'version' | 'title'>): string {
  const mapped = RUBRIC_DISPLAY_TITLES[rubric.version];
  if (mapped) return mapped;
  if (rubric.title.trim().toLowerCase() === 'general communication v1') {
    return 'Giao tiếp tổng quát v1';
  }
  return rubric.title;
}

export function formatScaleSubtitle(
  rubric: Pick<RubricMetadata, 'version' | 'title' | 'scale_min' | 'scale_max' | 'unit_label'>,
): string {
  if (rubric.version === 'internal-v1') {
    return 'Thang điểm nội bộ · 0–100';
  }
  return (
    formatRubricTitle(rubric) +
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
    if (value > rubric.scale_max) {
      return viNumber.format(value) + (value <= 100 ? '%' : ' điểm');
    }
    return 'Band ' + viNumber.format(value) + '/' + viNumber.format(rubric.scale_max);
  }
  return viNumber.format(value) + '/' + viNumber.format(rubric.scale_max);
}

const CRITERION_TITLE_VI: Readonly<Record<string, string>> = {
  fluency_coherence: 'Độ trôi chảy & Mạch lạc',
  fluency_and_coherence: 'Độ trôi chảy & Mạch lạc',
  communicative_fluency: 'Độ trôi chảy & Mạch lạc',
  lexical_resource: 'Vốn từ vựng',
  lexical_appropriacy: 'Vốn từ vựng & Độ phù hợp',
  grammatical_range_accuracy: 'Ngữ pháp & Độ chính xác',
  grammatical_range_and_accuracy: 'Ngữ pháp & Độ chính xác',
  grammatical_control: 'Ngữ pháp & Độ chính xác',
  pronunciation: 'Phát âm',
  pronunciation_intelligibility: 'Phát âm & Độ rõ tiếng',
  task_response: 'Hoàn thành yêu cầu đề bài',
  task_achievement: 'Hoàn thành yêu cầu bài viết',
  task_fulfillment: 'Hoàn thành yêu cầu bài viết',
  coherence_cohesion: 'Mạch lạc & Liên kết',
  coherence_and_cohesion: 'Mạch lạc & Liên kết',
  organization_cohesion: 'Bố cục & Liên kết',
  vocabulary_register: 'Từ vựng & Văn phong',
  grammar_mechanics: 'Ngữ pháp & Chính tả',
  main_idea_comprehension: 'Nắm ý chính & Ngữ cảnh',
  detail_accuracy: 'Độ chính xác chi tiết',
  pragmatic_inference: 'Suy luận ý định & Giọng điệu',
  discourse_tracking: 'Theo dõi mạch hội thoại',
  gist_structure: 'Ý chính & Bố cục văn bản',
  detail_extraction: 'Tìm thông tin chi tiết',
  inference_purpose: 'Suy luận & Mục đích tác giả',
  contextual_vocabulary: 'Từ vựng theo ngữ cảnh',
  factual_detail_capture: 'Nắm chi tiết & Dữ kiện',
  main_idea_speaker_purpose: 'Ý chính & Mục đích người nói',
  attitude_opinion_tracking: 'Theo dõi thái độ & Quan điểm',
  academic_discourse_following: 'Theo dõi lập luận học thuật',
  factual_information_locating: 'Định vị thông tin & Dẫn chứng',
  inference_writer_views: 'Suy luận quan điểm tác giả',
  summary_structure_synthesis: 'Tổng hợp ý chính & Cấu trúc',
  academic_lexis_cohesion: 'Từ vựng học thuật & Liên kết',
  grammar: 'Ngữ pháp',
  vocabulary: 'Từ vựng',
  fluency: 'Độ trôi chảy',
  coherence: 'Mạch lạc',
  comprehension: 'Đọc hiểu',
};

export function formatCriterionDisplayTitle(criterionCode: string, fallbackTitle: string): string {
  const key = criterionCode.trim().toLowerCase();
  if (key && CRITERION_TITLE_VI[key]) {
    return CRITERION_TITLE_VI[key];
  }
  const normalizedTitle = fallbackTitle.trim().toLowerCase();
  if (
    normalizedTitle === 'fluency and coherence' ||
    normalizedTitle === 'communicative fluency & coherence'
  ) {
    return 'Độ trôi chảy & Mạch lạc';
  }
  if (normalizedTitle === 'lexical resource') return 'Vốn từ vựng';
  if (normalizedTitle === 'lexical range & appropriacy') return 'Vốn từ vựng & Độ phù hợp';
  if (
    normalizedTitle === 'grammatical range and accuracy' ||
    normalizedTitle === 'grammatical range & control'
  ) {
    return 'Ngữ pháp & Độ chính xác';
  }
  if (normalizedTitle === 'pronunciation') return 'Phát âm';
  if (normalizedTitle === 'pronunciation & intelligibility') return 'Phát âm & Độ rõ tiếng';
  if (normalizedTitle === 'task response') return 'Hoàn thành yêu cầu đề bài';
  if (
    normalizedTitle === 'task achievement' ||
    normalizedTitle === 'message clarity & task fulfillment'
  ) {
    return 'Hoàn thành yêu cầu bài viết';
  }
  if (normalizedTitle === 'coherence and cohesion') return 'Mạch lạc & Liên kết';
  if (normalizedTitle === 'organization & cohesion') return 'Bố cục & Liên kết';
  if (normalizedTitle === 'vocabulary & register appropriacy') return 'Từ vựng & Văn phong';
  if (normalizedTitle === 'grammar accuracy & mechanics') return 'Ngữ pháp & Chính tả';
  return fallbackTitle;
}

export function formatCriterionScore(
  value: number,
  rubric: Pick<RubricMetadata, 'scale_max' | 'unit_label'>,
): string {
  if (rubric.unit_label === 'band') {
    if (value > rubric.scale_max) {
      return viNumber.format(value) + (value <= 100 ? '%' : ' điểm');
    }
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

export function formatEvidenceScore(
  score: number,
  source: { source_rubric_version?: string | null; source_unit_label?: string | null },
  rubrics?: readonly RubricMetadata[],
): string {
  if (source.source_rubric_version && source.source_unit_label === 'band') {
    const matched = rubrics?.find((row) => row.version === source.source_rubric_version);
    if (matched) return formatScoreWithUnit(score, matched);
    return 'Band ' + viNumber.format(score);
  }
  return score + '/100';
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

const ALL_RUBRIC_SKILLS: readonly RubricSkill[] = ['listening', 'speaking', 'reading', 'writing'];

export function computeIeltsOverallBandClient(
  scores: readonly { skill: RubricSkill; score: number }[],
): number | null {
  const bySkill = new Map<RubricSkill, number>();
  for (const item of scores) {
    bySkill.set(item.skill, item.score);
  }
  if (ALL_RUBRIC_SKILLS.some((skill) => !bySkill.has(skill))) return null;
  let sumH = 0;
  for (const skill of ALL_RUBRIC_SKILLS) {
    const score = bySkill.get(skill);
    if (score === undefined) return null;
    const h = toHundredths(score);
    if (h === null || h < 0 || h > 900) return null;
    sumH += h;
  }
  const avgH = sumH / 4;
  return Math.min(9, Math.max(0, Math.floor((avgH + 25) / 50) * 0.5));
}

export function mapIeltsBandToCefrClient(overallBand: number): CefrLevel {
  if (overallBand >= 8.5) return 'C2';
  if (overallBand >= 7.0) return 'C1';
  if (overallBand >= 5.5) return 'B2';
  if (overallBand >= 4.0) return 'B1';
  if (overallBand >= 3.0) return 'A2';
  if (overallBand >= 2.0) return 'A1';
  return 'Pre-A1';
}

export function mapGeneralScoreToCefrClient(score100: number): CefrLevel {
  if (score100 >= 90) return 'C2';
  if (score100 >= 80) return 'C1';
  if (score100 >= 65) return 'B2';
  if (score100 >= 50) return 'B1';
  if (score100 >= 35) return 'A2';
  if (score100 >= 20) return 'A1';
  return 'Pre-A1';
}

export function computeWeightedIeltsWritingBandClient(
  task1Band: number,
  task2Band: number,
): number | null {
  const ieltsScale = { scale_min: 0, scale_max: 9, step: 0.5 };
  if (
    !isScoreInRubricScale(task1Band, ieltsScale) ||
    !isScoreInRubricScale(task2Band, ieltsScale)
  ) {
    return null;
  }
  const t1H = toHundredths(task1Band);
  const t2H = toHundredths(task2Band);
  if (t1H === null || t2H === null) return null;
  const weightedH = (t1H + 2 * t2H) / 3;
  return Math.min(9, Math.max(0, Math.floor((weightedH + 25) / 50) * 0.5));
}

export function computeAssessmentOverallSummaryClient(
  rubric: Pick<RubricMetadata, 'program' | 'aggregation_rule' | 'scale_min' | 'scale_max'>,
  scores: readonly { skill: RubricSkill; score: number }[],
): { overall_score: number; cefr_level: CefrLevel } | null {
  const bySkill = new Map<RubricSkill, number>();
  for (const item of scores) {
    bySkill.set(item.skill, item.score);
  }
  if (ALL_RUBRIC_SKILLS.some((skill) => !bySkill.has(skill))) return null;
  if (rubric.program === 'ielts_academic') {
    const overallBand = computeIeltsOverallBandClient(scores);
    if (overallBand === null) return null;
    return { overall_score: overallBand, cefr_level: mapIeltsBandToCefrClient(overallBand) };
  }
  const vals = ALL_RUBRIC_SKILLS.map((skill) => bySkill.get(skill) ?? 0);
  const overall = aggregateCriterionScoresClient(vals, rubric.aggregation_rule);
  if (overall === null) return null;
  const span = rubric.scale_max - rubric.scale_min;
  const normalized100 = span > 0 ? ((overall - rubric.scale_min) / span) * 100 : overall;
  return { overall_score: overall, cefr_level: mapGeneralScoreToCefrClient(normalized100) };
}
