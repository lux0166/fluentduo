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

const GENERAL_COMM_CRITERION_LOCALIZATION: Record<string, { title: string; description: string }> =
  {
    main_idea_comprehension: {
      title: 'Hiểu ý chính & ngữ cảnh',
      description:
        'Nhận diện chủ đề trọng tâm, tình huống và mục đích người nói trong giao tiếp hằng ngày và công việc.',
    },
    detail_accuracy: {
      title: 'Nắm bắt chi tiết cụ thể',
      description:
        'Ghi nhận chính xác thông tin quan trọng, con số, lịch trình và yêu cầu hành động trực tiếp.',
    },
    pragmatic_inference: {
      title: 'Suy luận ý định & sắc thái',
      description: 'Diễn giải thái độ người nói, mức độ lịch sự và hàm ý trong ngữ cảnh giao tiếp.',
    },
    discourse_tracking: {
      title: 'Theo dõi mạch nói & lượt lời',
      description:
        'Theo kịp tốc độ nói tự nhiên, phần làm rõ ý và chuyển tiếp giữa các lượt trao đổi.',
    },
    communicative_fluency: {
      title: 'Độ trôi chảy & mạch lạc',
      description:
        'Duy trì nhịp nói tự nhiên, kết nối ý logic và phản hồi không bị ngắt quãng gây gián đoạn.',
    },
    lexical_appropriacy: {
      title: 'Vốn từ & tính phù hợp',
      description: 'Sử dụng từ vựng giao tiếp hằng ngày và công việc phù hợp cùng cụm từ tự nhiên.',
    },
    grammatical_control: {
      title: 'Kiểm soát & đa dạng ngữ pháp',
      description: 'Kiểm soát cấu trúc câu và thì động từ đủ chính xác để truyền đạt ý rõ ràng.',
    },
    pronunciation_intelligibility: {
      title: 'Phát âm & độ dễ hiểu',
      description: 'Phát âm rõ ràng các âm, trọng âm từ và ngữ điệu giúp người nghe dễ tiếp nhận.',
    },
    gist_structure: {
      title: 'Hiểu ý tổng quát & bố cục',
      description: 'Nắm được mục đích chung của văn bản và cách các đoạn tổ chức thông tin.',
    },
    detail_extraction: {
      title: 'Tìm thông tin & chi tiết chính',
      description:
        'Xác định hiệu quả các yêu cầu trực tiếp, điều kiện ràng buộc và dữ kiện hỗ trợ.',
    },
    inference_purpose: {
      title: 'Suy luận & mục đích tác giả',
      description: 'Suy ra hàm ý, sắc thái và hệ quả logic của văn bản từ ngữ cảnh.',
    },
    contextual_vocabulary: {
      title: 'Từ vựng theo ngữ cảnh',
      description:
        'Xác định nghĩa của thành ngữ hoặc thuật ngữ công việc dựa vào ngữ cảnh xung quanh.',
    },
    task_fulfillment: {
      title: 'Đáp ứng yêu cầu & rõ ý',
      description: 'Giải quyết đầy đủ các ý của đề bài với lý do hoặc ví dụ minh họa phù hợp.',
    },
    organization_cohesion: {
      title: 'Bố cục & tính liên kết',
      description: 'Tổ chức đoạn văn mạch lạc với phương tiện liên kết và quy chiếu rõ ràng.',
    },
    vocabulary_register: {
      title: 'Từ vựng & văn phong phù hợp',
      description: 'Chọn lọc từ ngữ chính xác và văn phong phù hợp với đối tượng người đọc.',
    },
    grammar_mechanics: {
      title: 'Độ chính xác ngữ pháp & chính tả',
      description: 'Viết câu đa dạng, đúng ngữ pháp, dấu câu và chính tả chuẩn xác.',
    },
  };

const GENERAL_COMM_SEED_TEXT: Record<string, { title: string; description: string }> = {
  main_idea_comprehension: {
    title: 'Main Idea & Context Comprehension',
    description:
      'Identifies central topic, situation, and speaker goals in everyday and workplace exchanges.',
  },
  detail_accuracy: {
    title: 'Specific Detail Accuracy',
    description: 'Captures key facts, numbers, schedules, and explicit action items accurately.',
  },
  pragmatic_inference: {
    title: 'Intent, Tone & Pragmatic Inference',
    description: 'Interprets speaker attitude, politeness level, and implied meaning.',
  },
  discourse_tracking: {
    title: 'Connected Speech & Turn Tracking',
    description: 'Follows natural speech pace, clarifications, and transitions across turns.',
  },
  communicative_fluency: {
    title: 'Communicative Fluency & Coherence',
    description:
      'Maintains flow, connects ideas logically, and responds without disruptive hesitation.',
  },
  lexical_appropriacy: {
    title: 'Lexical Range & Appropriacy',
    description: 'Uses relevant everyday and workplace vocabulary with natural collocations.',
  },
  grammatical_control: {
    title: 'Grammatical Range & Control',
    description:
      'Controls sentence structures and tense choices accurately enough for clear meaning.',
  },
  pronunciation_intelligibility: {
    title: 'Pronunciation & Intelligibility',
    description: 'Articulates sounds, word stress, and intonation clearly for listeners.',
  },
  gist_structure: {
    title: 'Gist & Text Structure Understanding',
    description: 'Grasps overall purpose and how sections or paragraphs organize information.',
  },
  detail_extraction: {
    title: 'Key Information & Detail Extraction',
    description: 'Locates explicit requirements, constraints, and supporting facts efficiently.',
  },
  inference_purpose: {
    title: 'Inference & Writer Purpose',
    description: 'Infers implicit intent, tone, and logical consequences from context.',
  },
  contextual_vocabulary: {
    title: 'Vocabulary in Context',
    description: 'Determines meaning of idiomatic or workplace terms using surrounding clues.',
  },
  task_fulfillment: {
    title: 'Message Clarity & Task Fulfillment',
    description:
      'Addresses all prompt points clearly with appropriate supporting reasons or examples.',
  },
  organization_cohesion: {
    title: 'Organization & Cohesion',
    description: 'Structures paragraphs logically using clear linking devices and referencing.',
  },
  vocabulary_register: {
    title: 'Vocabulary & Register Appropriacy',
    description: 'Selects precise vocabulary and tone suited to the target audience.',
  },
  grammar_mechanics: {
    title: 'Grammar Accuracy & Mechanics',
    description:
      'Produces varied, accurate sentence structures with clean punctuation and spelling.',
  },
};

export function localizeRubricCriterionTitle(
  criterionCode: string,
  fallbackTitle = criterionCode,
  rubricVersion?: string,
): string {
  if (rubricVersion !== undefined && rubricVersion !== 'general-comm-v1') {
    return fallbackTitle;
  }
  const seedTitle = GENERAL_COMM_SEED_TEXT[criterionCode]?.title;
  if (fallbackTitle !== criterionCode && fallbackTitle !== seedTitle) {
    return fallbackTitle;
  }
  return GENERAL_COMM_CRITERION_LOCALIZATION[criterionCode]?.title ?? fallbackTitle;
}

export function localizeRubricCriterionDescription(
  criterionCode: string,
  fallbackDescription = '',
  rubricVersion?: string,
): string {
  if (rubricVersion !== undefined && rubricVersion !== 'general-comm-v1') {
    return fallbackDescription;
  }
  const seedDescription = GENERAL_COMM_SEED_TEXT[criterionCode]?.description;
  if (fallbackDescription !== '' && fallbackDescription !== seedDescription) {
    return fallbackDescription;
  }
  return GENERAL_COMM_CRITERION_LOCALIZATION[criterionCode]?.description ?? fallbackDescription;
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
