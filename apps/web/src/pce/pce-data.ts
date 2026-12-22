import {
  AI_REQUEST_TIMEOUT_MS,
  ApiError,
  registerSessionCacheClearer,
  request,
  type Input,
  type Output,
} from '../api';
import type { PlacementCefrLevel } from '../curriculum-recommendation';
import type { AiProfileSummary } from '../first-conversation-data';
import type { TrialTrackId } from '../trial-lesson-data';

export type PceRoadmapResponse = Output<'/api/v1/student/pce/roadmap'>;
export type PceFrameworkView = NonNullable<PceRoadmapResponse['framework']>;
export type PceModuleView = PceRoadmapResponse['modules'][number];
export type PceLessonView = PceModuleView['lessons'][number];
export type PceLearningPackageView = PceRoadmapResponse['packages'][number];
export type PcePackageItemView = PceLearningPackageView['items'][number];
export type PceValidationReport = PceFrameworkView['validation_report'];
export type PceGenerateRoadmapResponse = Output<
  '/api/v1/student/pce/roadmap/generate',
  'post',
  201
>;

export type PceReviewQueueResponse = Output<'/api/v1/teacher/pce/review-queue'>;
export type PceReviewQueueItem = PceReviewQueueResponse['items'][number];
export type PceReviewQueuePackageItem = PceReviewQueueResponse['packages'][number];
export type PceCitationView = PceReviewQueueItem['retrieved_citations'][number];
export type PceReviewModuleInput = Input<'/api/v1/teacher/pce/modules/{moduleId}/review', 'patch'>;
export type PceReviewModuleResponse = Output<
  '/api/v1/teacher/pce/modules/{moduleId}/review',
  'patch'
>;

export type PceLessonPackagesResponse = Output<'/api/v1/lessons/{lessonId}/pce-packages'>;
export type PceGenerateLessonInput = Input<
  '/api/v1/teacher/pce/lessons/{lessonId}/stage3/generate',
  'post'
>;
export type PceGenerateStage3Response = Output<
  '/api/v1/teacher/pce/lessons/{lessonId}/stage3/generate',
  'post',
  201
>;
export type PceGenerateStage4Response = Output<
  '/api/v1/teacher/pce/lessons/{lessonId}/stage4/generate',
  'post',
  201
>;
export type PceReviewPackageInput = Input<
  '/api/v1/teacher/pce/packages/{packageId}/review',
  'patch'
>;
export type PceReviewPackageResponse = Output<
  '/api/v1/teacher/pce/packages/{packageId}/review',
  'patch'
>;
export type PceUpdateRemedialPolicyResponse = Output<
  '/api/v1/teacher/pce/enrollments/{enrollmentId}/remedial-policy',
  'patch'
>;

export type PceStudentCompetencyReportResponse = Output<'/api/v1/student/pce/competency-report'>;
export type PceModuleEvaluationView = PceStudentCompetencyReportResponse['evaluations'][number];
export type PceEvaluationStatus = PceModuleEvaluationView['status'];
export type PceMasteryDecision = NonNullable<PceModuleEvaluationView['mastery_decision']>;
export type PceSubmitEvaluationInput = Input<
  '/api/v1/student/pce/evaluations/{evaluationId}/submit',
  'post'
>;
export type PceSubmitEvaluationResponse = Output<
  '/api/v1/student/pce/evaluations/{evaluationId}/submit',
  'post'
>;
export type PceGradeEvaluationInput = Input<
  '/api/v1/teacher/pce/evaluations/{evaluationId}/grade',
  'post'
>;
export type PceGradeEvaluationResponse = Output<
  '/api/v1/teacher/pce/evaluations/{evaluationId}/grade',
  'post'
>;
export type PceGenerateStage5Response = Output<
  '/api/v1/teacher/pce/modules/{moduleId}/stage5/generate',
  'post',
  201
>;
export type PceGenerateStage6Response = Output<
  '/api/v1/teacher/pce/enrollments/{enrollmentId}/stage6/generate',
  'post',
  201
>;
export type PceStartContinuationInput = Input<
  '/api/v1/student/pce/competency-report/start-continuation',
  'post'
>;
export type PceStartContinuationResponse = Output<
  '/api/v1/student/pce/competency-report/start-continuation',
  'post',
  201
>;
export type PceTeacherEnrollmentEvaluationsResponse =
  Output<'/api/v1/teacher/pce/enrollments/{enrollmentId}/evaluations'>;

export type PceCefrBand = PceFrameworkView['entry_cefr'];
export type PceAssessmentMode = PceFrameworkView['assessment_mode'];
export type PceFrameworkStatus = PceFrameworkView['status'];
export type PceModuleStatus = PceModuleView['status'];
export type PceReviewStatus = PceLearningPackageView['review_status'];
export type PceProvenance = PceLearningPackageView['provenance'] | PceFrameworkView['provenance'];

export interface PcePriorityGap {
  id?: string | undefined;
  skill?: string | undefined;
  topic?: string | undefined;
  label: string;
  severity?: 'high' | 'medium' | 'low' | undefined;
  score?: number | undefined;
}

export interface PceGoalSynthesis {
  primary_goal?: string | undefined;
  focus_skills?: string[] | undefined;
  weekly_minutes?: number | undefined;
  weekly_days?: number | undefined;
  session_minutes?: number | undefined;
  barrier?: string | null | undefined;
  deadline?: string | null | undefined;
  scenario_summary?: string | null | undefined;
}

export type PceCoreSkill = 'listening' | 'speaking' | 'reading' | 'writing';

export interface PceKgSeedNode {
  node_key: string;
  skill?: string | undefined;
  category?: string | undefined;
  label: string;
  mastery_state: 'weak' | 'in_progress' | 'mastered' | 'unassessed';
  mastery_score: number;
  priority?: number | undefined;
  evidence_source?: string | undefined;
}

export interface PceLearnerProfile {
  entry_cefr?: PceCefrBand | undefined;
  target_cefr?: PceCefrBand | undefined;
  skill_scores?: Partial<Record<PceCoreSkill, number>> | undefined;
  skill_cefr?: Partial<Record<PceCoreSkill, PceCefrBand>> | undefined;
  estimated_skills?: PceCoreSkill[] | undefined;
  strengths?: string[] | undefined;
  priority_gaps?: PcePriorityGap[] | undefined;
  weak_topics?: string[] | undefined;
  kg_seed_nodes?: PceKgSeedNode[] | undefined;
  goal_synthesis?: PceGoalSynthesis | undefined;
  evidence_summary?: string | undefined;
}

export interface PceSpiderAxis {
  id: string;
  shortLabel: string;
  fullLabel: string;
  score: number;
  target: number;
  state: 'mastered' | 'in_progress' | 'weak';
  cefr?: PceCefrBand | undefined;
}

export interface PceSpiderModel {
  mode: 'deep_7part' | 'skills_4';
  title: string;
  targetScore: number;
  targetCefr: PceCefrBand;
  axes: PceSpiderAxis[];
}

export interface PceSkillBarItem {
  skill: PceCoreSkill;
  label: string;
  score: number;
  target: number;
  cefr?: PceCefrBand | undefined;
  estimated?: boolean | undefined;
  state: 'mastered' | 'in_progress' | 'weak';
}

export const CEFR_SCALE_ORDER: readonly PceCefrBand[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export const CEFR_TARGET_SCORE: Readonly<Record<PceCefrBand, number>> = {
  A1: 30,
  A2: 45,
  B1: 60,
  B2: 75,
  C1: 86,
  C2: 95,
};

const CORE_SKILL_ORDER: readonly PceCoreSkill[] = ['listening', 'reading', 'speaking', 'writing'];

const DEEP_PART_SHORT_AXIS: Readonly<Record<number, string>> = {
  1: 'Mô tả tranh',
  2: 'Hỏi – đáp',
  3: 'Hội thoại',
  4: 'Bài nói ngắn',
  5: 'Ngữ pháp',
  6: 'Điền đoạn văn',
  7: 'Đọc hiểu',
};

export interface PceRoadmapModuleOutline {
  module_index: number;
  title: string;
  target_cefr: PceCefrBand;
  learning_objectives?: string[] | undefined;
  topics?: string[] | undefined;
  focus_skills?: string[] | undefined;
  estimated_lessons?: number | undefined;
}

export interface PceRoadmapMilestone {
  module_index: number;
  title: string;
  target_cefr: PceCefrBand;
  focus_skills?: string[] | undefined;
  key_outcome?: string | undefined;
  estimated_weeks?: number | undefined;
}

export interface PceRoadmapData {
  title?: string | undefined;
  summary?: string | undefined;
  entry_cefr?: PceCefrBand | undefined;
  target_cefr?: PceCefrBand | undefined;
  total_weeks?: number | undefined;
  weekly_cadence?:
    | {
        sessions_per_week?: number | undefined;
        minutes_per_session?: number | undefined;
        self_study_minutes_per_week?: number | undefined;
      }
    | undefined;
  milestones?: PceRoadmapMilestone[] | undefined;
  module_outlines?: PceRoadmapModuleOutline[] | undefined;
  disclaimer?: string | undefined;
}

export interface PceLessonPlanData {
  duration_minutes?: number | undefined;
  learning_objectives?: string[] | undefined;
  warm_up?: string | undefined;
  core_tasks?: string[] | undefined;
  wrap_up?: string | undefined;
}

export interface PceStage3WarmUp {
  minutes: number;
  prompt: string;
  focus: string;
}

export interface PceStage3CoreTask {
  minutes: number;
  title: string;
  teacher_cue: string;
  student_task: string;
}

export interface PceStage3WrapUp {
  minutes: number;
  takeaway_check: string;
}

export interface PceStage3Drill {
  skill: string;
  title: string;
  cefr_level?: PceCefrBand | undefined;
  instructions: string;
  prompt: string;
  estimated_minutes?: number | undefined;
}

export interface PceStage3Plan {
  duration_minutes?: number | undefined;
  target_cefr?: PceCefrBand | undefined;
  focus_skills: string[];
  objectives: string[];
  warm_up?: PceStage3WarmUp | undefined;
  core_tasks: PceStage3CoreTask[];
  wrap_up?: PceStage3WrapUp | undefined;
  student_prep?: string | undefined;
  practice_drills: PceStage3Drill[];
}

export interface PceStage3TimelineSegment {
  key: 'warm_up' | 'core' | 'wrap_up';
  label: string;
  minutes: number;
  percent: number;
}

export interface PceStage4ErrorFocus {
  skill: string;
  category: string;
  pattern: string;
}

export interface PceStage4Drill {
  drill_kind: string;
  skill: string;
  title: string;
  cefr_level?: PceCefrBand | undefined;
  target_error_pattern?: string | undefined;
  instructions: string;
  prompt: string;
  answer_hint?: string | undefined;
  estimated_minutes?: number | undefined;
}

export interface PceStage4Remedial {
  summary?: string | undefined;
  target_cefr?: PceCefrBand | undefined;
  focus_skills: string[];
  error_focus: PceStage4ErrorFocus[];
  drills: PceStage4Drill[];
  estimated_total_minutes?: number | undefined;
}

export type PceStage5QuestionKind = 'mcq' | 'short_answer' | 'speaking_prompt';

export interface PceStage5Question {
  id: string;
  skill: PceCoreSkill | string;
  question_kind: PceStage5QuestionKind;
  prompt: string;
  options: string[];
  correct_option_index?: number | undefined;
  rubric_criteria?: string | undefined;
  cefr_level?: PceCefrBand | undefined;
  points: number;
  target_topic?: string | undefined;
}

export interface PceStage5EvalContent {
  summary?: string | undefined;
  target_cefr?: PceCefrBand | undefined;
  focus_skills: string[];
  pass_threshold?: number | undefined;
  estimated_minutes?: number | undefined;
  questions: PceStage5Question[];
}

export interface PceEvaluationAdaptation {
  mastery_decision?: PceMasteryDecision | undefined;
  overall_score?: number | undefined;
  achieved_cefr?: PceCefrBand | undefined;
  recommended_next_cefr?: PceCefrBand | undefined;
  weak_remaining_topics: string[];
  mastered_topics: string[];
  adaptation_rationale_vi?: string | undefined;
}

export interface PceStage6SkillDelta {
  entry: number;
  exit: number;
  delta: number;
}

export interface PceStage6Milestone {
  module_index: number;
  title: string;
  target_cefr: PceCefrBand;
  focus_skills: string[];
  estimated_lessons: number;
}

export interface PceStage6ContinuationRoadmap {
  next_target_cefr: PceCefrBand;
  recommended_weeks: number;
  recommended_track_title: string;
  focus_skills: string[];
  next_milestones: PceStage6Milestone[];
}

export interface PceStage6ReportContent {
  summary?: string | undefined;
  entry_cefr: PceCefrBand;
  exit_cefr: PceCefrBand;
  cefr_gain_steps: number;
  entry_skill_scores: Record<PceCoreSkill, number>;
  exit_skill_scores: Record<PceCoreSkill, number>;
  skill_deltas: Record<PceCoreSkill, PceStage6SkillDelta>;
  completed_modules_count: number;
  total_lessons_completed: number;
  key_achievements: string[];
  remaining_focus: string[];
  continuation_roadmap?: PceStage6ContinuationRoadmap | undefined;
}

export interface PceBadgeMeta {
  label: string;
  tone: 'success' | 'warning' | 'destructive' | 'info' | 'secondary';
}

export interface PceValidationAxisSummary {
  key: 'difficulty' | 'accuracy' | 'copyright' | 'rubric';
  label: string;
  passed: boolean;
  note?: string | undefined;
}

export const PCE_SKILL_LABELS: Readonly<Record<string, string>> = {
  listening: 'Nghe',
  speaking: 'Nói',
  reading: 'Đọc',
  writing: 'Viết',
  vocabulary: 'Từ vựng',
  grammar: 'Ngữ pháp',
};

const MODULE_PREFIX_RE = /^(?:module|chặng|m)\s*\d+\s*[:·\u2013\u2014-]\s*/i;

const PCE_GOAL_LABELS_VI: Readonly<Record<string, string>> = {
  general_english: 'Tiếng Anh giao tiếp',
  communication: 'Tiếng Anh giao tiếp',
  daily_communication: 'Tiếng Anh giao tiếp',
  explore: 'Tiếng Anh giao tiếp',
  work: 'Tiếng Anh công việc',
  career: 'Tiếng Anh công việc',
  business: 'Tiếng Anh công việc',
  business_english: 'Tiếng Anh công việc',
  study: 'Tiếng Anh học thuật',
  academic: 'Tiếng Anh học thuật',
  ielts: 'luyện thi IELTS',
  toeic: 'luyện thi TOEIC',
  toefl: 'luyện thi TOEFL',
  exam: 'luyện thi chứng chỉ',
  exam_prep: 'luyện thi chứng chỉ',
  study_abroad: 'du học',
  travel: 'du lịch',
  interview: 'phỏng vấn',
  work_interview: 'phỏng vấn công việc',
};

const PCE_SNAKE_PHRASE_LABELS_VI: Readonly<Record<string, string>> = {
  general_english: 'Tiếng Anh giao tiếp',
  study_abroad: 'du học',
  work_interview: 'phỏng vấn công việc',
  work_meeting: 'họp nhóm công sở',
  work_presentation: 'thuyết trình báo cáo',
  work_email: 'viết email công việc',
  work_customer: 'trao đổi khách hàng',
  communication_introduction: 'làm quen giao tiếp',
  communication_small_talk: 'trò chuyện ngắn',
  study_classroom: 'hỏi đáp trên lớp',
  study_materials: 'đọc tài liệu học thuật',
  ielts_speaking: 'IELTS Nói',
  ielts_listening: 'IELTS Nghe',
  ielts_reading: 'IELTS Đọc',
  ielts_writing: 'IELTS Viết',
  travel_directions: 'hỏi đường du lịch',
  travel_check_in: 'nhận phòng & lễ tân',
};

const GOAL_AFTER_PREFIX_RE =
  /(mục\s+tiêu\s*:?\s+)(general_english|study_abroad|work_interview|work|communication|study|ielts|toeic|toefl|travel|interview|explore|career|exam)\b/giu;
const RAW_SNAKE_TOKEN_RE =
  /\b(general_english|study_abroad|work_interview|work_meeting|work_presentation|work_email|work_customer|communication_introduction|communication_small_talk|study_classroom|study_materials|ielts_speaking|ielts_listening|ielts_reading|ielts_writing|travel_directions|travel_check_in)\b/giu;
const DANGLING_PART_RE = /(?:\s*[·•—–\-:]\s*|\s+)Part\s*$/iu;
const FSRS_TOKEN_RE = /\s*\bFSRS\b/gi;

function findPartNumberFromContexts(
  contextTexts?: readonly (string | null | undefined)[],
): string | null {
  if (!contextTexts) return null;
  for (const ctx of contextTexts) {
    if (!ctx) continue;
    const match = /\bPart\s*(\d+)\b/i.exec(ctx) ?? /\bpart_(\d+)\b/i.exec(ctx);
    if (match?.[1]) return match[1];
  }
  return null;
}

export function sanitizePceDisplayText(
  raw: string,
  contextTexts?: readonly (string | null | undefined)[],
): string {
  const collapsed = raw.trim().replace(/\s+/g, ' ');
  if (!collapsed) return '';

  let result = collapsed.replace(
    GOAL_AFTER_PREFIX_RE,
    (_matched, prefix: string, key: string) =>
      `${prefix}${PCE_GOAL_LABELS_VI[key.toLowerCase()] ?? 'Tiếng Anh giao tiếp'}`,
  );

  result = result.replace(
    RAW_SNAKE_TOKEN_RE,
    (key) => PCE_SNAKE_PHRASE_LABELS_VI[key.toLowerCase()] ?? key,
  );

  result = result.replace(FSRS_TOKEN_RE, '');

  if (DANGLING_PART_RE.test(result)) {
    const partNum = findPartNumberFromContexts(contextTexts);
    const base = result
      .replace(DANGLING_PART_RE, '')
      .replace(/[\s·•—–\-:,;]+$/u, '')
      .trim();
    if (base) {
      result = partNum ? `${base} · Part ${partNum}` : base;
    }
  }

  return result
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

export function stripModulePrefix(
  title: string,
  contextTexts?: readonly (string | null | undefined)[],
): string {
  const cleaned = title.trim().replace(MODULE_PREFIX_RE, '').trim();
  return sanitizePceDisplayText(cleaned || title.trim(), contextTexts);
}

export function compactChipLabel(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return '';
  const compact = trimmed
    .replace(/\s*\((?!\d+%?\)|Part\s*\d+\))[^)]+\)/giu, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s·•—–\-:,;]+$/u, '')
    .trim();
  return compact || trimmed;
}

export function formatPceSkill(skill: string): string {
  return PCE_SKILL_LABELS[skill.toLowerCase()] ?? skill;
}

export function normalizeProvenanceBadge(
  provenance: PceProvenance | undefined,
): PceBadgeMeta | null {
  switch (provenance) {
    case 'hybrid':
      return { label: 'Kho học liệu + AI', tone: 'info' };
    case 'bank_only':
      return { label: 'Kho học liệu chuẩn', tone: 'success' };
    case 'deterministic_fallback':
      return { label: 'Bản dự phòng', tone: 'warning' };
    case 'ai_live':
    case 'ai_only':
      return { label: 'Biên soạn cá nhân', tone: 'secondary' };
    default:
      return null;
  }
}

export function normalizeStudentProvenanceBadge(
  provenance: PceProvenance | undefined,
): PceBadgeMeta | null {
  switch (provenance) {
    case 'hybrid':
    case 'bank_only':
      return { label: 'Giáo trình tuyển chọn', tone: 'info' };
    case 'ai_live':
    case 'ai_only':
      return { label: 'Biên soạn cá nhân', tone: 'secondary' };
    case 'deterministic_fallback':
    default:
      return null;
  }
}

export function normalizeFrameworkStatusBadge(
  status: PceFrameworkStatus | PceModuleStatus | PceReviewStatus | undefined,
): PceBadgeMeta {
  switch (status) {
    case 'draft_preview':
    case 'preview_only':
      return { label: 'Chờ GV xác nhận', tone: 'warning' };
    case 'pending_review':
      return { label: 'Chờ duyệt', tone: 'warning' };
    case 'approved':
    case 'active':
      return { label: 'Đã duyệt', tone: 'success' };
    case 'auto_released':
      return { label: 'Tự phát hành', tone: 'success' };
    case 'completed':
      return { label: 'Hoàn thành', tone: 'success' };
    case 'rejected':
      return { label: 'Cần sửa', tone: 'destructive' };
    case 'generating':
      return { label: 'Đang tạo', tone: 'secondary' };
    case 'superseded':
      return { label: 'Bản cũ', tone: 'secondary' };
    case 'outlined':
    default:
      return { label: 'Dự kiến', tone: 'secondary' };
  }
}

export function studentFrameworkStatusLabel(
  status: PceFrameworkStatus | PceModuleStatus | PceReviewStatus | undefined,
  hasEnrollment = true,
): PceBadgeMeta {
  switch (status) {
    case 'draft_preview':
    case 'preview_only':
      if (!hasEnrollment) {
        return { label: 'Đề xuất AI sơ bộ · Chưa ghi danh', tone: 'info' };
      }
      return { label: 'Giáo viên đang xem xét', tone: 'warning' };
    case 'pending_review':
      return { label: 'Giáo viên đang xem xét', tone: 'warning' };
    case 'approved':
    case 'active':
      return { label: 'Giáo viên đã duyệt', tone: 'success' };
    default:
      return normalizeFrameworkStatusBadge(status);
  }
}

export function hasSkillLevelSpread(
  profile: ReturnType<typeof extractFrameworkProfile>,
  entryCefr: PceCefrBand,
): boolean {
  const skillCefr = profile?.skill_cefr;
  if (!skillCefr) return false;
  const estimated = resolveEstimatedSkills(profile);
  return CORE_SKILL_ORDER.some((skill) => {
    if (estimated.has(skill)) return false;
    const band = skillCefr[skill];
    return Boolean(band && band !== entryCefr);
  });
}

export function extractFrameworkProfile(
  framework: PceFrameworkView | null | undefined,
): PceLearnerProfile | null {
  if (!framework || !isRecord(framework.learner_profile)) return null;
  const raw = framework.learner_profile;
  const rawGaps = Array.isArray(raw.priority_gaps) ? raw.priority_gaps : [];
  const priority_gaps: PcePriorityGap[] = rawGaps.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const rawLabel = asString(entry.label);
    if (!rawLabel) return [];
    const label = sanitizePceDisplayText(rawLabel);
    if (!label) return [];
    const rawSeverity = asString(entry.severity);
    const severity: PcePriorityGap['severity'] =
      rawSeverity === 'high' || rawSeverity === 'medium' || rawSeverity === 'low'
        ? rawSeverity
        : undefined;
    return [
      {
        label,
        ...(asString(entry.id) ? { id: asString(entry.id) } : {}),
        ...(asString(entry.skill) ? { skill: asString(entry.skill) } : {}),
        ...(asString(entry.topic) ? { topic: asString(entry.topic) } : {}),
        ...(severity ? { severity } : {}),
        ...(asNumber(entry.score) !== undefined ? { score: asNumber(entry.score) } : {}),
      },
    ];
  });
  const rawGoal = isRecord(raw.goal_synthesis) ? raw.goal_synthesis : undefined;
  const goal_synthesis: PceGoalSynthesis | undefined = rawGoal
    ? {
        ...(asString(rawGoal.primary_goal) ? { primary_goal: asString(rawGoal.primary_goal) } : {}),
        focus_skills: asStringArray(rawGoal.focus_skills),
        ...(asNumber(rawGoal.weekly_minutes) !== undefined
          ? { weekly_minutes: asNumber(rawGoal.weekly_minutes) }
          : {}),
        ...(asNumber(rawGoal.weekly_days) !== undefined
          ? { weekly_days: asNumber(rawGoal.weekly_days) }
          : {}),
        ...(asNumber(rawGoal.session_minutes) !== undefined
          ? { session_minutes: asNumber(rawGoal.session_minutes) }
          : {}),
      }
    : undefined;

  const rawSkillScores = isRecord(raw.skill_scores) ? raw.skill_scores : undefined;
  let skill_scores: Partial<Record<PceCoreSkill, number>> | undefined;
  if (rawSkillScores) {
    const parsedScores: Partial<Record<PceCoreSkill, number>> = {};
    for (const sk of CORE_SKILL_ORDER) {
      const val = asNumber(rawSkillScores[sk]);
      if (val !== undefined) parsedScores[sk] = Math.max(0, Math.min(100, Math.round(val)));
    }
    if (Object.keys(parsedScores).length > 0) skill_scores = parsedScores;
  }

  const rawSkillCefr = isRecord(raw.skill_cefr) ? raw.skill_cefr : undefined;
  let skill_cefr: Partial<Record<PceCoreSkill, PceCefrBand>> | undefined;
  if (rawSkillCefr) {
    const parsedCefr: Partial<Record<PceCoreSkill, PceCefrBand>> = {};
    for (const sk of CORE_SKILL_ORDER) {
      const band = asString(rawSkillCefr[sk]);
      if (band && CEFR_SCALE_ORDER.includes(band as PceCefrBand)) {
        parsedCefr[sk] = band as PceCefrBand;
      }
    }
    if (Object.keys(parsedCefr).length > 0) skill_cefr = parsedCefr;
  }

  const rawKgNodes = Array.isArray(raw.kg_seed_nodes) ? raw.kg_seed_nodes : [];
  const kg_seed_nodes: PceKgSeedNode[] = rawKgNodes.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const nodeKey = asString(entry.node_key);
    const label = asString(entry.label);
    const score = asNumber(entry.mastery_score);
    if (!nodeKey || !label || score === undefined) return [];
    const rawState = asString(entry.mastery_state);
    const mastery_state: PceKgSeedNode['mastery_state'] =
      rawState === 'weak' ||
      rawState === 'in_progress' ||
      rawState === 'mastered' ||
      rawState === 'unassessed'
        ? rawState
        : score >= 65
          ? 'mastered'
          : score >= 45
            ? 'in_progress'
            : 'weak';
    return [
      {
        node_key: nodeKey,
        label: sanitizePceDisplayText(label),
        mastery_state,
        mastery_score: Math.max(0, Math.min(100, Math.round(score))),
        ...(asString(entry.skill) ? { skill: asString(entry.skill) } : {}),
        ...(asString(entry.category) ? { category: asString(entry.category) } : {}),
        ...(asNumber(entry.priority) !== undefined ? { priority: asNumber(entry.priority) } : {}),
        ...(asString(entry.evidence_source)
          ? { evidence_source: asString(entry.evidence_source) }
          : {}),
      },
    ];
  });

  const rawEstimatedSkills = Array.isArray(raw.estimated_skills) ? raw.estimated_skills : undefined;
  const estimated_skills: PceCoreSkill[] | undefined = rawEstimatedSkills
    ? rawEstimatedSkills
        .map((item) => asString(item)?.toLowerCase())
        .filter((sk): sk is PceCoreSkill =>
          Boolean(sk && CORE_SKILL_ORDER.includes(sk as PceCoreSkill)),
        )
    : undefined;

  const rawEvidenceSummary = asString(raw.evidence_summary);
  const evidenceSummary = rawEvidenceSummary ? sanitizePceDisplayText(rawEvidenceSummary) : '';

  return {
    ...(asString(raw.entry_cefr) && CEFR_SCALE_ORDER.includes(raw.entry_cefr as PceCefrBand)
      ? { entry_cefr: raw.entry_cefr as PceCefrBand }
      : {}),
    ...(asString(raw.target_cefr) && CEFR_SCALE_ORDER.includes(raw.target_cefr as PceCefrBand)
      ? { target_cefr: raw.target_cefr as PceCefrBand }
      : {}),
    ...(skill_scores ? { skill_scores } : {}),
    ...(skill_cefr ? { skill_cefr } : {}),
    ...(estimated_skills !== undefined ? { estimated_skills } : {}),
    strengths: asStringArray(raw.strengths)
      .map((item) => sanitizePceDisplayText(item))
      .filter(Boolean),
    priority_gaps,
    weak_topics: asStringArray(raw.weak_topics),
    ...(kg_seed_nodes.length > 0 ? { kg_seed_nodes } : {}),
    ...(goal_synthesis ? { goal_synthesis } : {}),
    ...(evidenceSummary ? { evidence_summary: evidenceSummary } : {}),
  };
}

function classifyMasteryState(
  score: number,
  targetScore: number,
): 'mastered' | 'in_progress' | 'weak' {
  if (score >= targetScore) return 'mastered';
  if (score >= Math.round(targetScore * 0.65)) return 'in_progress';
  return 'weak';
}

function parseDeepPartNumber(nodeKey: string): number | null {
  const match = /^seed:deep:part_(\d+)$/i.exec(nodeKey.trim());
  if (!match?.[1]) return null;
  const num = Number.parseInt(match[1], 10);
  return Number.isFinite(num) && num >= 1 && num <= 7 ? num : null;
}

export function buildPceSpiderModel(
  profile: PceLearnerProfile | null | undefined,
  entryCefr: PceCefrBand,
  targetCefr: PceCefrBand,
): PceSpiderModel {
  const targetScore = CEFR_TARGET_SCORE[targetCefr] ?? 60;
  const entryScore = CEFR_TARGET_SCORE[entryCefr] ?? 42;

  const deepNodes = (profile?.kg_seed_nodes ?? [])
    .map((node) => ({ part: parseDeepPartNumber(node.node_key), node }))
    .filter((item): item is { part: number; node: PceKgSeedNode } => item.part !== null)
    .sort((a, b) => a.part - b.part);

  if (deepNodes.length >= 5) {
    return {
      mode: 'deep_7part',
      title:
        deepNodes.length === 7
          ? 'Đánh giá đầu vào Nghe – Đọc tổng quát (7 phần)'
          : `Đánh giá đầu vào Nghe – Đọc (${deepNodes.length} phần)`,
      targetScore,
      targetCefr,
      axes: deepNodes.map(({ part, node }) => ({
        id: `part-${part}`,
        shortLabel: DEEP_PART_SHORT_AXIS[part] ?? `Phần ${part}`,
        fullLabel: compactChipLabel(node.label),
        score: node.mastery_score,
        target: targetScore,
        state: classifyMasteryState(node.mastery_score, targetScore),
      })),
    };
  }

  const gapBySkill = new Map<PceCoreSkill, number>();
  for (const gap of profile?.priority_gaps ?? []) {
    if (!gap.skill || gap.score === undefined) continue;
    const sk = gap.skill.toLowerCase() as PceCoreSkill;
    if (!CORE_SKILL_ORDER.includes(sk)) continue;
    const prev = gapBySkill.get(sk);
    if (prev === undefined || gap.score < prev) gapBySkill.set(sk, Math.round(gap.score));
  }

  const estimatedSet = resolveEstimatedSkills(profile);
  const axes: PceSpiderAxis[] = CORE_SKILL_ORDER.map((skill) => {
    const isEstimated = estimatedSet.has(skill);
    const score = profile?.skill_scores?.[skill] ?? gapBySkill.get(skill) ?? entryScore;
    const cefr = isEstimated ? undefined : profile?.skill_cefr?.[skill];
    return {
      id: skill,
      shortLabel: formatPceSkill(skill),
      fullLabel: formatPceSkill(skill),
      score,
      target: targetScore,
      state: classifyMasteryState(score, targetScore),
      ...(cefr ? { cefr } : {}),
    };
  });

  return {
    mode: 'skills_4',
    title: 'Năng lực 4 kỹ năng',
    targetScore,
    targetCefr,
    axes,
  };
}

export function resolveEstimatedSkills(
  profile: PceLearnerProfile | null | undefined,
): ReadonlySet<PceCoreSkill> {
  const estimated = new Set<PceCoreSkill>(
    Array.isArray(profile?.estimated_skills) ? profile.estimated_skills : [],
  );
  if (profile?.skill_scores && Object.keys(profile.skill_scores).length > 0) {
    for (const skill of CORE_SKILL_ORDER) {
      if (profile.skill_scores[skill] === undefined) {
        estimated.add(skill);
      }
    }
    return estimated;
  }
  if (Array.isArray(profile?.estimated_skills)) {
    return estimated;
  }
  const deepCount = (profile?.kg_seed_nodes ?? []).filter(
    (node) => parseDeepPartNumber(node.node_key) !== null,
  ).length;
  if (deepCount >= 5) {
    return new Set<PceCoreSkill>(['writing']);
  }
  return estimated;
}

export function buildPceSkillBars(
  profile: PceLearnerProfile | null | undefined,
  entryCefr: PceCefrBand,
  targetCefr: PceCefrBand,
): PceSkillBarItem[] {
  const targetScore = CEFR_TARGET_SCORE[targetCefr] ?? 60;
  const entryScore = CEFR_TARGET_SCORE[entryCefr] ?? 42;
  const estimatedSet = resolveEstimatedSkills(profile);
  const gapBySkill = new Map<PceCoreSkill, number>();
  for (const gap of profile?.priority_gaps ?? []) {
    if (!gap.skill || gap.score === undefined) continue;
    const sk = gap.skill.toLowerCase() as PceCoreSkill;
    if (!CORE_SKILL_ORDER.includes(sk)) continue;
    const prev = gapBySkill.get(sk);
    if (prev === undefined || gap.score < prev) gapBySkill.set(sk, Math.round(gap.score));
  }

  return CORE_SKILL_ORDER.map((skill) => {
    const isEstimated = estimatedSet.has(skill);
    const score = profile?.skill_scores?.[skill] ?? gapBySkill.get(skill) ?? entryScore;
    const cefr = isEstimated ? undefined : profile?.skill_cefr?.[skill];
    return {
      skill,
      label: formatPceSkill(skill),
      score,
      target: targetScore,
      estimated: isEstimated,
      state: classifyMasteryState(score, targetScore),
      ...(cefr ? { cefr } : {}),
    };
  });
}

export function buildSpiderPolygon(
  values: readonly number[],
  cx: number,
  cy: number,
  radius: number,
): {
  points: Array<{ x: number; y: number; angle: number }>;
  polygonPoints: string;
} {
  const count = values.length;
  if (count === 0) return { points: [], polygonPoints: '' };
  const points = values.map((raw, idx) => {
    const clamped = Math.max(0, Math.min(100, raw)) / 100;
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / count;
    const x = Math.round((cx + Math.cos(angle) * radius * clamped) * 10) / 10;
    const y = Math.round((cy + Math.sin(angle) * radius * clamped) * 10) / 10;
    return { x, y, angle };
  });
  return {
    points,
    polygonPoints: points.map((pt) => `${pt.x},${pt.y}`).join(' '),
  };
}

export function extractOutlineGapScore(
  outline: PceRoadmapModuleOutline,
  profile: PceLearnerProfile | null | undefined,
): number | null {
  const partSources = [outline.title, ...(outline.learning_objectives ?? [])];
  for (const src of partSources) {
    const partMatch = /\bPart\s*(\d+)\b/i.exec(src);
    if (partMatch?.[1]) {
      const partNum = Number.parseInt(partMatch[1], 10);
      const node = profile?.kg_seed_nodes?.find(
        (item) => item.node_key.toLowerCase() === `seed:deep:part_${partNum}`,
      );
      if (node) return node.mastery_score;
    }
  }
  const primarySkill = outline.focus_skills?.[0]?.toLowerCase() as PceCoreSkill | undefined;
  if (
    primarySkill &&
    !resolveEstimatedSkills(profile).has(primarySkill) &&
    profile?.skill_scores?.[primarySkill] !== undefined
  ) {
    return profile.skill_scores[primarySkill] ?? null;
  }
  return null;
}

export function extractFrameworkRoadmap(
  framework: PceFrameworkView | null | undefined,
): PceRoadmapData | null {
  if (!framework || !isRecord(framework.roadmap)) return null;
  const raw = framework.roadmap;
  const rawCadence = isRecord(raw.weekly_cadence) ? raw.weekly_cadence : undefined;
  const rawMilestones = Array.isArray(raw.milestones) ? raw.milestones : [];
  const rawOutlines = Array.isArray(raw.module_outlines) ? raw.module_outlines : [];

  const outlineObjectivesByIndex = new Map<number, string[]>();
  for (const entry of rawOutlines) {
    if (!isRecord(entry)) continue;
    const moduleIndex = asNumber(entry.module_index);
    if (!moduleIndex) continue;
    outlineObjectivesByIndex.set(moduleIndex, [
      ...asStringArray(entry.learning_objectives),
      ...asStringArray(entry.topics),
    ]);
  }

  const milestoneOutcomeByIndex = new Map<number, string>();
  for (const entry of rawMilestones) {
    if (!isRecord(entry)) continue;
    const moduleIndex = asNumber(entry.module_index);
    const outcome = asString(entry.key_outcome);
    if (moduleIndex && outcome) milestoneOutcomeByIndex.set(moduleIndex, outcome);
  }

  const milestones: PceRoadmapMilestone[] = rawMilestones.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const moduleIndex = asNumber(entry.module_index);
    const rawTitle = asString(entry.title);
    const targetCefr = asString(entry.target_cefr) as PceCefrBand | undefined;
    if (!moduleIndex || !rawTitle || !targetCefr) return [];
    const rawOutcome = asString(entry.key_outcome);
    const contexts = [rawOutcome, ...(outlineObjectivesByIndex.get(moduleIndex) ?? [])];
    const title = stripModulePrefix(rawTitle, contexts);
    const keyOutcome = rawOutcome ? sanitizePceDisplayText(rawOutcome, contexts) : undefined;
    return [
      {
        module_index: moduleIndex,
        title,
        target_cefr: targetCefr,
        focus_skills: asStringArray(entry.focus_skills),
        ...(keyOutcome ? { key_outcome: keyOutcome } : {}),
        ...(asNumber(entry.estimated_weeks) !== undefined
          ? { estimated_weeks: asNumber(entry.estimated_weeks) }
          : {}),
      },
    ];
  });
  const module_outlines: PceRoadmapModuleOutline[] = rawOutlines.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const moduleIndex = asNumber(entry.module_index);
    const rawTitle = asString(entry.title);
    const targetCefr = asString(entry.target_cefr) as PceCefrBand | undefined;
    if (!moduleIndex || !rawTitle || !targetCefr) return [];
    const rawObjectives = asStringArray(entry.learning_objectives);
    const topics = asStringArray(entry.topics);
    const contexts = [...rawObjectives, milestoneOutcomeByIndex.get(moduleIndex), ...topics];
    const title = stripModulePrefix(rawTitle, contexts);
    const learning_objectives = rawObjectives
      .map((line) => sanitizePceDisplayText(line, contexts))
      .filter(Boolean);
    return [
      {
        module_index: moduleIndex,
        title,
        target_cefr: targetCefr,
        learning_objectives,
        topics,
        focus_skills: asStringArray(entry.focus_skills),
        ...(asNumber(entry.estimated_lessons) !== undefined
          ? { estimated_lessons: asNumber(entry.estimated_lessons) }
          : {}),
      },
    ];
  });

  const rawTitle = asString(raw.title);
  const cleanTitle = rawTitle ? sanitizePceDisplayText(rawTitle) : undefined;
  const rawSummary = asString(raw.summary);
  const cleanSummary = rawSummary ? sanitizePceDisplayText(rawSummary) : undefined;

  return {
    ...(cleanTitle ? { title: cleanTitle } : {}),
    ...(cleanSummary ? { summary: cleanSummary } : {}),
    ...(asNumber(raw.total_weeks) !== undefined ? { total_weeks: asNumber(raw.total_weeks) } : {}),
    ...(rawCadence
      ? {
          weekly_cadence: {
            ...(asNumber(rawCadence.sessions_per_week) !== undefined
              ? { sessions_per_week: asNumber(rawCadence.sessions_per_week) }
              : {}),
            ...(asNumber(rawCadence.minutes_per_session) !== undefined
              ? { minutes_per_session: asNumber(rawCadence.minutes_per_session) }
              : {}),
            ...(asNumber(rawCadence.self_study_minutes_per_week) !== undefined
              ? { self_study_minutes_per_week: asNumber(rawCadence.self_study_minutes_per_week) }
              : {}),
          },
        }
      : {}),
    milestones,
    module_outlines,
    ...(asString(raw.disclaimer) ? { disclaimer: asString(raw.disclaimer) } : {}),
  };
}

export function normalizeStudentRoadmapResponse(raw: unknown): PceRoadmapResponse | null {
  if (!isRecord(raw) || !('framework' in raw)) return null;
  const framework = isRecord(raw.framework) ? (raw.framework as PceFrameworkView) : null;
  return {
    framework,
    modules: Array.isArray(raw.modules) ? (raw.modules as PceModuleView[]) : [],
    packages: Array.isArray(raw.packages) ? (raw.packages as PceLearningPackageView[]) : [],
    notice: typeof raw.notice === 'string' ? raw.notice : null,
    ...('ai_profile_summary' in raw
      ? {
          ai_profile_summary: isRecord(raw.ai_profile_summary)
            ? (raw.ai_profile_summary as AiProfileSummary)
            : null,
        }
      : {}),
  };
}

export function extractRoadmapAiProfileSummary(
  roadmap: PceRoadmapResponse | null | undefined,
  fallback?: AiProfileSummary | null | undefined,
): AiProfileSummary | null {
  const candidate = roadmap?.ai_profile_summary ?? fallback ?? null;
  if (!isRecord(candidate)) return null;
  const headline = asString(candidate.headline);
  if (!headline) return null;
  const commentary = asString(candidate.assessment_commentary);
  const recommendedFocus = asString(candidate.recommended_focus) ?? '';
  const provenance =
    candidate.provenance === 'ai_live' || candidate.provenance === 'deterministic_fallback'
      ? candidate.provenance
      : 'deterministic_fallback';
  return {
    headline: sanitizePceDisplayText(headline),
    ...(commentary ? { assessment_commentary: sanitizePceDisplayText(commentary) } : {}),
    goals: asStringArray(candidate.goals)
      .map((item) => sanitizePceDisplayText(item))
      .filter(Boolean),
    barriers: asStringArray(candidate.barriers)
      .map((item) => sanitizePceDisplayText(item))
      .filter(Boolean),
    recommended_focus: sanitizePceDisplayText(recommendedFocus),
    provenance,
  };
}

export function extractLessonPlan(lesson: PceLessonView): PceLessonPlanData {
  if (!isRecord(lesson.plan)) return {};
  return {
    ...(asNumber(lesson.plan.duration_minutes) !== undefined
      ? { duration_minutes: asNumber(lesson.plan.duration_minutes) }
      : {}),
    learning_objectives: asStringArray(lesson.plan.learning_objectives),
    ...(asString(lesson.plan.warm_up) ? { warm_up: asString(lesson.plan.warm_up) } : {}),
    core_tasks: asStringArray(lesson.plan.core_tasks),
    ...(asString(lesson.plan.wrap_up) ? { wrap_up: asString(lesson.plan.wrap_up) } : {}),
  };
}

const DRILL_KIND_LABELS: Readonly<Record<string, string>> = {
  error_fix: 'Sửa lỗi',
  sentence_build: 'Ghép câu',
  listening_check: 'Nghe hiểu',
  speaking_cue: 'Luyện nói',
  vocab_recall: 'Từ vựng',
};

const ERROR_CATEGORY_LABELS: Readonly<Record<string, string>> = {
  pronunciation: 'Phát âm',
  grammar: 'Ngữ pháp',
  vocabulary: 'Từ vựng',
  fluency: 'Trôi chảy',
  comprehension: 'Hiểu ý',
  coherence: 'Mạch lạc',
};

const PACKAGE_STAGE_LABELS: Readonly<Record<PceLearningPackageView['stage'], string>> = {
  stage_1_roadmap: 'Lộ trình',
  stage_2_module: 'Học liệu chặng học',
  stage_3_pre_lesson: 'Giáo án trước buổi',
  stage_4_remedial: 'Bài tập sau buổi',
  stage_5_module_eval: 'Đánh giá chặng học',
  stage_6_final_report: 'Báo cáo tổng kết',
};

export function isStudentVisiblePackage(
  pkg: PceLearningPackageView | null | undefined,
): pkg is PceLearningPackageView {
  return Boolean(
    pkg && (pkg.review_status === 'approved' || pkg.review_status === 'auto_released'),
  );
}

export function formatDrillKind(kind: string): string {
  return DRILL_KIND_LABELS[kind.toLowerCase()] ?? kind;
}

export function formatErrorCategory(category: string): string {
  return ERROR_CATEGORY_LABELS[category.toLowerCase()] ?? category;
}

export function formatPackageStageLabel(stage: PceLearningPackageView['stage']): string {
  return PACKAGE_STAGE_LABELS[stage] ?? stage;
}

function asCefrBand(value: unknown): PceCefrBand | undefined {
  const str = asString(value);
  return str && CEFR_SCALE_ORDER.includes(str as PceCefrBand) ? (str as PceCefrBand) : undefined;
}

export function extractStage3Plan(
  pkg: Pick<PceLearningPackageView, 'content'> | null | undefined,
): PceStage3Plan | null {
  if (!pkg || !isRecord(pkg.content)) return null;
  const raw = pkg.content;

  const rawWarmUp = isRecord(raw.warm_up) ? raw.warm_up : undefined;
  const warmUpMinutes = rawWarmUp ? asNumber(rawWarmUp.minutes) : undefined;
  const warmUpPrompt = rawWarmUp ? asString(rawWarmUp.prompt) : undefined;
  const warmUpFocus = rawWarmUp ? asString(rawWarmUp.focus) : undefined;
  const warm_up: PceStage3WarmUp | undefined =
    rawWarmUp && (warmUpPrompt || warmUpFocus)
      ? {
          minutes: warmUpMinutes !== undefined && warmUpMinutes > 0 ? Math.round(warmUpMinutes) : 0,
          prompt: warmUpPrompt ?? '',
          focus: warmUpFocus ?? '',
        }
      : undefined;

  const rawCoreTasks = Array.isArray(raw.core_tasks) ? raw.core_tasks : [];
  const core_tasks: PceStage3CoreTask[] = rawCoreTasks.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const title = asString(entry.title);
    if (!title) return [];
    const mins = asNumber(entry.minutes);
    return [
      {
        minutes: mins !== undefined && mins > 0 ? Math.round(mins) : 0,
        title,
        teacher_cue: asString(entry.teacher_cue) ?? '',
        student_task: asString(entry.student_task) ?? '',
      },
    ];
  });

  const rawWrapUp = isRecord(raw.wrap_up) ? raw.wrap_up : undefined;
  const wrapUpMinutes = rawWrapUp ? asNumber(rawWrapUp.minutes) : undefined;
  const wrapUpCheck = rawWrapUp ? asString(rawWrapUp.takeaway_check) : undefined;
  const wrap_up: PceStage3WrapUp | undefined =
    rawWrapUp && wrapUpCheck
      ? {
          minutes: wrapUpMinutes !== undefined && wrapUpMinutes > 0 ? Math.round(wrapUpMinutes) : 0,
          takeaway_check: wrapUpCheck,
        }
      : undefined;

  const rawDrills = Array.isArray(raw.practice_drills) ? raw.practice_drills : [];
  const practice_drills: PceStage3Drill[] = rawDrills.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const title = asString(entry.title);
    const prompt = asString(entry.prompt);
    if (!title || !prompt) return [];
    const cefr = asCefrBand(entry.cefr_level);
    const mins = asNumber(entry.estimated_minutes);
    return [
      {
        skill: asString(entry.skill) ?? '',
        title,
        ...(cefr ? { cefr_level: cefr } : {}),
        instructions: asString(entry.instructions) ?? '',
        prompt,
        ...(mins !== undefined && mins > 0 ? { estimated_minutes: Math.round(mins) } : {}),
      },
    ];
  });

  const duration_minutes = asNumber(raw.duration_minutes);
  const target_cefr = asCefrBand(raw.target_cefr);
  const focus_skills = asStringArray(raw.focus_skills);
  const objectives = asStringArray(raw.objectives);
  const student_prep = asString(raw.student_prep);

  if (
    !warm_up &&
    core_tasks.length === 0 &&
    !wrap_up &&
    objectives.length === 0 &&
    !student_prep &&
    practice_drills.length === 0
  ) {
    return null;
  }

  return {
    ...(duration_minutes !== undefined && duration_minutes > 0
      ? { duration_minutes: Math.round(duration_minutes) }
      : {}),
    ...(target_cefr ? { target_cefr } : {}),
    focus_skills,
    objectives,
    ...(warm_up ? { warm_up } : {}),
    core_tasks,
    ...(wrap_up ? { wrap_up } : {}),
    ...(student_prep ? { student_prep } : {}),
    practice_drills,
  };
}

export function computeStage3Timeline(
  plan: PceStage3Plan | null | undefined,
): PceStage3TimelineSegment[] {
  if (!plan) return [];
  const warmUpMinutes = Math.max(0, plan.warm_up?.minutes ?? 0);
  const coreMinutes = plan.core_tasks.reduce((sum, task) => sum + Math.max(0, task.minutes), 0);
  const wrapUpMinutes = Math.max(0, plan.wrap_up?.minutes ?? 0);
  const total = warmUpMinutes + coreMinutes + wrapUpMinutes;
  if (total <= 0) return [];

  const candidates: Array<{
    key: PceStage3TimelineSegment['key'];
    label: string;
    minutes: number;
  }> = [
    { key: 'warm_up', label: 'Khởi động', minutes: warmUpMinutes },
    { key: 'core', label: 'Trọng tâm', minutes: coreMinutes },
    { key: 'wrap_up', label: 'Tổng kết', minutes: wrapUpMinutes },
  ];
  const rawSegments = candidates.filter((seg) => seg.minutes > 0);

  return rawSegments.map((seg) => ({
    ...seg,
    percent: Math.max(10, Math.round((seg.minutes / total) * 100)),
  }));
}

export function extractStage4Remedial(
  pkg: Pick<PceLearningPackageView, 'content'> | null | undefined,
): PceStage4Remedial | null {
  if (!pkg || !isRecord(pkg.content)) return null;
  const raw = pkg.content;

  const rawErrors = Array.isArray(raw.error_focus) ? raw.error_focus : [];
  const error_focus: PceStage4ErrorFocus[] = rawErrors.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const pattern = asString(entry.pattern);
    const category = asString(entry.category);
    if (!pattern || !category) return [];
    return [
      {
        skill: asString(entry.skill) ?? '',
        category,
        pattern,
      },
    ];
  });

  const rawDrills = Array.isArray(raw.drills) ? raw.drills : [];
  const drills: PceStage4Drill[] = rawDrills.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const title = asString(entry.title);
    const prompt = asString(entry.prompt);
    if (!title || !prompt) return [];
    const cefr = asCefrBand(entry.cefr_level);
    const mins = asNumber(entry.estimated_minutes);
    const targetPattern = asString(entry.target_error_pattern);
    const hint = asString(entry.answer_hint);
    return [
      {
        drill_kind: asString(entry.drill_kind) ?? 'error_fix',
        skill: asString(entry.skill) ?? '',
        title,
        ...(cefr ? { cefr_level: cefr } : {}),
        ...(targetPattern ? { target_error_pattern: targetPattern } : {}),
        instructions: asString(entry.instructions) ?? '',
        prompt,
        ...(hint ? { answer_hint: hint } : {}),
        ...(mins !== undefined && mins > 0 ? { estimated_minutes: Math.round(mins) } : {}),
      },
    ];
  });

  const summary = asString(raw.summary);
  const target_cefr = asCefrBand(raw.target_cefr);
  const focus_skills = asStringArray(raw.focus_skills);
  const estimated_total_minutes = asNumber(raw.estimated_total_minutes);

  if (!summary && error_focus.length === 0 && drills.length === 0) {
    return null;
  }

  return {
    ...(summary ? { summary } : {}),
    ...(target_cefr ? { target_cefr } : {}),
    focus_skills,
    error_focus,
    drills,
    ...(estimated_total_minutes !== undefined && estimated_total_minutes > 0
      ? { estimated_total_minutes: Math.round(estimated_total_minutes) }
      : {}),
  };
}

const QUESTION_KIND_LABELS: Readonly<Record<string, string>> = {
  mcq: 'Trắc nghiệm',
  short_answer: 'Trả lời ngắn',
  speaking_prompt: 'Luyện nói',
};

export function formatQuestionKind(kind: string): string {
  return QUESTION_KIND_LABELS[kind.toLowerCase()] ?? kind;
}

export function formatMasteryDecision(
  decision: PceMasteryDecision | null | undefined,
): PceBadgeMeta | null {
  switch (decision) {
    case 'advance':
      return { label: 'Đạt tiến độ', tone: 'success' };
    case 'accelerate':
      return { label: 'Tăng tốc', tone: 'info' };
    case 'reinforce':
      return { label: 'Củng cố thêm', tone: 'warning' };
    default:
      return null;
  }
}

export function formatEvaluationStatus(status: PceEvaluationStatus | undefined): PceBadgeMeta {
  switch (status) {
    case 'assigned':
      return { label: 'Cần hoàn thành', tone: 'warning' };
    case 'submitted':
      return { label: 'Chờ giáo viên chấm', tone: 'info' };
    case 'graded':
      return { label: 'Đã chấm', tone: 'success' };
    case 'draft':
    default:
      return { label: 'Bản nháp', tone: 'secondary' };
  }
}

export function isStudentVisibleEvaluation(
  evaluation: PceModuleEvaluationView | null | undefined,
): evaluation is PceModuleEvaluationView {
  return Boolean(
    evaluation &&
    (evaluation.status === 'assigned' ||
      evaluation.status === 'submitted' ||
      evaluation.status === 'graded'),
  );
}

export function isStudentVisibleStage6Report(
  pkg: PceLearningPackageView | null | undefined,
): pkg is PceLearningPackageView {
  return Boolean(pkg && pkg.review_status === 'approved');
}

function parseCoreSkillScores(raw: unknown): Record<PceCoreSkill, number> | null {
  if (!isRecord(raw)) return null;
  const listening = asNumber(raw.listening);
  const speaking = asNumber(raw.speaking);
  const reading = asNumber(raw.reading);
  const writing = asNumber(raw.writing);
  if (
    listening === undefined ||
    speaking === undefined ||
    reading === undefined ||
    writing === undefined
  ) {
    return null;
  }
  return {
    listening: Math.max(0, Math.min(100, Math.round(listening))),
    speaking: Math.max(0, Math.min(100, Math.round(speaking))),
    reading: Math.max(0, Math.min(100, Math.round(reading))),
    writing: Math.max(0, Math.min(100, Math.round(writing))),
  };
}

export function extractEvaluationSkillScores(
  raw: Record<string, unknown> | null | undefined,
): Partial<Record<PceCoreSkill, number>> {
  if (!isRecord(raw)) return {};
  const result: Partial<Record<PceCoreSkill, number>> = {};
  for (const sk of CORE_SKILL_ORDER) {
    const val = asNumber(raw[sk]);
    if (val !== undefined) {
      result[sk] = Math.max(0, Math.min(100, Math.round(val)));
    }
  }
  return result;
}

export function extractObjectiveScorePct(
  evaluation: Pick<PceModuleEvaluationView, 'adaptation_summary' | 'overall_score'>,
): number | null {
  if (isRecord(evaluation.adaptation_summary)) {
    const obj = isRecord(evaluation.adaptation_summary.objective_scoring)
      ? evaluation.adaptation_summary.objective_scoring
      : evaluation.adaptation_summary;
    const pct = asNumber(obj.objective_score_pct);
    if (pct !== undefined) return Math.round(pct);
  }
  if (typeof evaluation.overall_score === 'number' && Number.isFinite(evaluation.overall_score)) {
    return Math.round(evaluation.overall_score);
  }
  return null;
}

export function extractEvaluationAdaptation(
  raw: Record<string, unknown> | null | undefined,
): PceEvaluationAdaptation | null {
  if (!isRecord(raw)) return null;
  const decisionRaw = asString(raw.mastery_decision);
  const mastery_decision: PceMasteryDecision | undefined =
    decisionRaw === 'advance' || decisionRaw === 'reinforce' || decisionRaw === 'accelerate'
      ? decisionRaw
      : undefined;
  const overall_score = asNumber(raw.overall_score);
  const achieved_cefr = asCefrBand(raw.achieved_cefr);
  const recommended_next_cefr = asCefrBand(raw.recommended_next_cefr);
  const weak_remaining_topics = asStringArray(raw.weak_remaining_topics);
  const mastered_topics = asStringArray(raw.mastered_topics);
  const adaptation_rationale_vi = asString(raw.adaptation_rationale_vi);

  if (
    !mastery_decision &&
    overall_score === undefined &&
    !adaptation_rationale_vi &&
    weak_remaining_topics.length === 0 &&
    mastered_topics.length === 0
  ) {
    return null;
  }

  return {
    ...(mastery_decision ? { mastery_decision } : {}),
    ...(overall_score !== undefined ? { overall_score: Math.round(overall_score) } : {}),
    ...(achieved_cefr ? { achieved_cefr } : {}),
    ...(recommended_next_cefr ? { recommended_next_cefr } : {}),
    weak_remaining_topics,
    mastered_topics,
    ...(adaptation_rationale_vi ? { adaptation_rationale_vi } : {}),
  };
}

export function extractStage5Eval(
  pkg: Pick<PceLearningPackageView, 'content'> | null | undefined,
): PceStage5EvalContent | null {
  if (!pkg || !isRecord(pkg.content)) return null;
  const raw = pkg.content;

  const rawQuestions = Array.isArray(raw.questions) ? raw.questions : [];
  const questions: PceStage5Question[] = rawQuestions.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const id = asString(entry.id);
    const prompt = asString(entry.prompt);
    if (!id || !prompt) return [];
    const kindRaw = asString(entry.question_kind);
    const question_kind: PceStage5QuestionKind =
      kindRaw === 'mcq' || kindRaw === 'short_answer' || kindRaw === 'speaking_prompt'
        ? kindRaw
        : 'short_answer';
    const options = asStringArray(entry.options);
    const correctIdx = asNumber(entry.correct_option_index);
    const rubric = asString(entry.rubric_criteria);
    const cefr = asCefrBand(entry.cefr_level);
    const pts = asNumber(entry.points);
    const topic = asString(entry.target_topic);
    return [
      {
        id,
        skill: asString(entry.skill) ?? 'reading',
        question_kind,
        prompt,
        options,
        ...(correctIdx !== undefined ? { correct_option_index: Math.round(correctIdx) } : {}),
        ...(rubric ? { rubric_criteria: rubric } : {}),
        ...(cefr ? { cefr_level: cefr } : {}),
        points: pts !== undefined && pts > 0 ? Math.round(pts) : 10,
        ...(topic ? { target_topic: topic } : {}),
      },
    ];
  });

  if (questions.length === 0) return null;

  const summary = asString(raw.summary);
  const target_cefr = asCefrBand(raw.target_cefr);
  const focus_skills = asStringArray(raw.focus_skills);
  const pass_threshold = asNumber(raw.pass_threshold);
  const estimated_minutes = asNumber(raw.estimated_minutes);

  return {
    ...(summary ? { summary } : {}),
    ...(target_cefr ? { target_cefr } : {}),
    focus_skills,
    ...(pass_threshold !== undefined ? { pass_threshold: Math.round(pass_threshold) } : {}),
    ...(estimated_minutes !== undefined && estimated_minutes > 0
      ? { estimated_minutes: Math.round(estimated_minutes) }
      : {}),
    questions,
  };
}

export function extractStage6Report(
  pkg: Pick<PceLearningPackageView, 'content'> | null | undefined,
): PceStage6ReportContent | null {
  if (!pkg || !isRecord(pkg.content)) return null;
  const raw = pkg.content;

  const entry_cefr = asCefrBand(raw.entry_cefr);
  const exit_cefr = asCefrBand(raw.exit_cefr);
  const entry_skill_scores = parseCoreSkillScores(raw.entry_skill_scores);
  const exit_skill_scores = parseCoreSkillScores(raw.exit_skill_scores);
  if (!entry_cefr || !exit_cefr || !entry_skill_scores || !exit_skill_scores) {
    return null;
  }

  const rawDeltas = isRecord(raw.skill_deltas) ? raw.skill_deltas : undefined;
  const buildDelta = (skill: PceCoreSkill): PceStage6SkillDelta => {
    const row = rawDeltas && isRecord(rawDeltas[skill]) ? rawDeltas[skill] : undefined;
    const entry = asNumber(row?.entry) ?? entry_skill_scores[skill];
    const exit = asNumber(row?.exit) ?? exit_skill_scores[skill];
    const delta = asNumber(row?.delta) ?? exit - entry;
    return {
      entry: Math.round(entry),
      exit: Math.round(exit),
      delta: Math.round(delta),
    };
  };

  const skill_deltas: Record<PceCoreSkill, PceStage6SkillDelta> = {
    listening: buildDelta('listening'),
    speaking: buildDelta('speaking'),
    reading: buildDelta('reading'),
    writing: buildDelta('writing'),
  };

  const rawCont = isRecord(raw.continuation_roadmap) ? raw.continuation_roadmap : undefined;
  let continuation_roadmap: PceStage6ContinuationRoadmap | undefined;
  if (rawCont) {
    const nextTarget = asCefrBand(rawCont.next_target_cefr);
    const trackTitle = asString(rawCont.recommended_track_title);
    const weeks = asNumber(rawCont.recommended_weeks);
    const rawMilestones = Array.isArray(rawCont.next_milestones) ? rawCont.next_milestones : [];
    const next_milestones: PceStage6Milestone[] = rawMilestones.flatMap((entry) => {
      if (!isRecord(entry)) return [];
      const moduleIndex = asNumber(entry.module_index);
      const title = asString(entry.title);
      const targetCefr = asCefrBand(entry.target_cefr);
      const estLessons = asNumber(entry.estimated_lessons);
      if (!moduleIndex || !title || !targetCefr) return [];
      return [
        {
          module_index: Math.round(moduleIndex),
          title,
          target_cefr: targetCefr,
          focus_skills: asStringArray(entry.focus_skills),
          estimated_lessons:
            estLessons !== undefined && estLessons > 0 ? Math.round(estLessons) : 4,
        },
      ];
    });
    if (nextTarget && trackTitle) {
      continuation_roadmap = {
        next_target_cefr: nextTarget,
        recommended_weeks: weeks !== undefined && weeks > 0 ? Math.round(weeks) : 8,
        recommended_track_title: trackTitle,
        focus_skills: asStringArray(rawCont.focus_skills),
        next_milestones,
      };
    }
  }

  const summary = asString(raw.summary);
  const cefr_gain_steps =
    asNumber(raw.cefr_gain_steps) ??
    CEFR_SCALE_ORDER.indexOf(exit_cefr) - CEFR_SCALE_ORDER.indexOf(entry_cefr);
  const completed_modules_count = Math.max(
    0,
    Math.round(asNumber(raw.completed_modules_count) ?? 0),
  );
  const total_lessons_completed = Math.max(
    0,
    Math.round(asNumber(raw.total_lessons_completed) ?? 0),
  );

  return {
    ...(summary ? { summary } : {}),
    entry_cefr,
    exit_cefr,
    cefr_gain_steps: Math.round(cefr_gain_steps),
    entry_skill_scores,
    exit_skill_scores,
    skill_deltas,
    completed_modules_count,
    total_lessons_completed,
    key_achievements: asStringArray(raw.key_achievements),
    remaining_focus: asStringArray(raw.remaining_focus),
    ...(continuation_roadmap ? { continuation_roadmap } : {}),
  };
}

export function extractValidationAxes(
  report:
    | Partial<PceValidationReport>
    | {
        passed?: boolean | undefined;
        difficulty_ok?: boolean | undefined;
        accuracy_ok?: boolean | undefined;
        copyright_ok?: boolean | undefined;
        rubric_ok?: boolean | undefined;
      }
    | null
    | undefined,
): PceValidationAxisSummary[] {
  const defs: ReadonlyArray<{
    key: 'difficulty' | 'accuracy' | 'copyright' | 'rubric';
    label: string;
    flag: 'difficulty_ok' | 'accuracy_ok' | 'copyright_ok' | 'rubric_ok';
  }> = [
    { key: 'difficulty', label: 'Độ khó', flag: 'difficulty_ok' },
    { key: 'accuracy', label: 'Chính xác', flag: 'accuracy_ok' },
    { key: 'copyright', label: 'Bản quyền', flag: 'copyright_ok' },
    { key: 'rubric', label: 'Thang chấm điểm', flag: 'rubric_ok' },
  ];

  const reportRecord: Record<string, unknown> | undefined = isRecord(report)
    ? (report as Record<string, unknown>)
    : undefined;
  const axesRecord = reportRecord && isRecord(reportRecord.axes) ? reportRecord.axes : undefined;

  return defs.map(({ key, label, flag }) => {
    const axis = axesRecord && isRecord(axesRecord[key]) ? axesRecord[key] : undefined;
    const passed =
      typeof axis?.passed === 'boolean'
        ? axis.passed
        : typeof reportRecord?.[flag] === 'boolean'
          ? Boolean(reportRecord[flag])
          : Boolean(reportRecord?.passed);
    const issues = Array.isArray(axis?.issues) ? axis.issues : [];
    const notes = asStringArray(axis?.notes);
    const firstIssue = isRecord(issues[0]) ? asString(issues[0].message) : undefined;
    const note = firstIssue ?? notes[0];
    return {
      key,
      label,
      passed,
      ...(note ? { note } : {}),
    };
  });
}

export function contentAssetStreamUrl(contentId: string): string {
  return '/api/v1/pce/content-assets/' + encodeURIComponent(contentId) + '/stream';
}

export function resolvePackageItemTitle(item: PcePackageItemView): string {
  if (item.title && item.title.trim()) return item.title.trim();
  const payloadTitle = asString(item.payload.title);
  if (payloadTitle) return payloadTitle;
  return item.item_kind;
}

export function resolvePackageItemMime(item: PcePackageItemView): string {
  if (item.mime_type && item.mime_type.trim()) return item.mime_type.trim();
  return asString(item.payload.mime_type) ?? '';
}

export function resolvePackageItemLicense(item: PcePackageItemView): string {
  if (item.license && item.license.trim()) return item.license.trim();
  return asString(item.payload.license) ?? '';
}

export function resolvePackageItemStreamUrl(
  item: Pick<PcePackageItemView, 'stream_url' | 'content_index_id'>,
): string | null {
  if (item.stream_url && item.stream_url.startsWith('/api/v1/pce/content-assets/')) {
    return item.stream_url;
  }
  if (item.content_index_id) {
    return contentAssetStreamUrl(item.content_index_id);
  }
  return null;
}

export function isAudioAssetMime(mime: string | null | undefined): boolean {
  if (!mime) return false;
  return mime.split(';')[0]?.trim().toLowerCase().startsWith('audio/') ?? false;
}

export function isPdfAssetMime(mime: string | null | undefined): boolean {
  if (!mime) return false;
  return (mime.split(';')[0]?.trim().toLowerCase() ?? '') === 'application/pdf';
}

export function parseObjectivesText(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function parseTopicsText(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function mapCefrToPlacementLevel(
  cefr: string | null | undefined,
): PlacementCefrLevel | null {
  if (
    cefr === 'A1' ||
    cefr === 'A2' ||
    cefr === 'B1' ||
    cefr === 'B2' ||
    cefr === 'C1' ||
    cefr === 'C2'
  ) {
    return cefr;
  }
  return null;
}

export function mapGoalToTrialTrack(goal: string | null | undefined): TrialTrackId | null {
  if (!goal) return null;
  const normalized = goal.trim().toLowerCase();
  if (normalized === 'work' || normalized === 'career') return 'career';
  if (normalized === 'ielts' || normalized === 'exam' || normalized === 'study') return 'exam';
  if (normalized === 'communication' || normalized === 'travel' || normalized === 'explore') {
    return 'communication';
  }
  return null;
}

const ROADMAP_CACHE_TTL_MS = 2_000;
const cachedRoadmaps = new Map<string, { value: PceRoadmapResponse | null; expiresAt: number }>();
const roadmapInFlight = new Map<
  string,
  {
    promise: Promise<PceRoadmapResponse | null>;
    controller: AbortController;
    callers: number;
    generation: number;
  }
>();
let roadmapCacheGeneration = 0;

export function invalidateStudentPceRoadmapCache() {
  roadmapCacheGeneration += 1;
  cachedRoadmaps.clear();
  for (const entry of roadmapInFlight.values()) {
    entry.controller.abort();
  }
  roadmapInFlight.clear();
}

registerSessionCacheClearer(invalidateStudentPceRoadmapCache);

export function loadStudentPceRoadmap(
  signal?: AbortSignal,
  enrollmentId?: string,
  options?: { force?: boolean },
): Promise<PceRoadmapResponse | null> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  const cacheKey = enrollmentId ?? '__default__';
  if (!options?.force) {
    const cached = cachedRoadmaps.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return Promise.resolve(cached.value);
    }
  } else {
    cachedRoadmaps.delete(cacheKey);
    const prev = roadmapInFlight.get(cacheKey);
    if (prev) {
      prev.controller.abort();
      roadmapInFlight.delete(cacheKey);
    }
  }

  let entry = roadmapInFlight.get(cacheKey);
  if (!entry) {
    const generation = roadmapCacheGeneration;
    const controller = new AbortController();
    const path = enrollmentId
      ? '/student/pce/roadmap?enrollment_id=' + encodeURIComponent(enrollmentId)
      : '/student/pce/roadmap';
    const created = {
      controller,
      callers: 0,
      generation,
      promise: Promise.resolve<PceRoadmapResponse | null>(null),
    };
    created.promise = request<PceRoadmapResponse>(path, { signal: controller.signal })
      .catch((error: unknown) => {
        if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
          return null;
        }
        throw error;
      })
      .then((raw) => {
        const value = normalizeStudentRoadmapResponse(raw);
        if (roadmapCacheGeneration === generation) {
          cachedRoadmaps.set(cacheKey, {
            value,
            expiresAt: Date.now() + ROADMAP_CACHE_TTL_MS,
          });
        }
        return value;
      })
      .finally(() => {
        if (roadmapInFlight.get(cacheKey) === created) {
          roadmapInFlight.delete(cacheKey);
        }
      });
    entry = created;
    roadmapInFlight.set(cacheKey, entry);
  }

  entry.callers += 1;
  const activeEntry = entry;
  return new Promise<PceRoadmapResponse | null>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      activeEntry.callers = Math.max(0, activeEntry.callers - 1);
      if (activeEntry.callers === 0) {
        activeEntry.controller.abort();
        if (roadmapInFlight.get(cacheKey) === activeEntry) {
          roadmapInFlight.delete(cacheKey);
        }
      }
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    activeEntry.promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

export async function generateStudentPceRoadmap(options?: {
  signal?: AbortSignal;
}): Promise<PceGenerateRoadmapResponse> {
  const response = await request<PceGenerateRoadmapResponse>('/student/pce/roadmap/generate', {
    method: 'POST',
    timeoutMs: AI_REQUEST_TIMEOUT_MS,
    ...(options?.signal ? { signal: options.signal } : {}),
  });
  invalidateStudentPceRoadmapCache();
  return response;
}

export function loadTeacherPceReviewQueue(signal?: AbortSignal): Promise<PceReviewQueueResponse> {
  return request<PceReviewQueueResponse>('/teacher/pce/review-queue', signal ? { signal } : {});
}

export function reviewTeacherPceModule(
  moduleId: string,
  body: PceReviewModuleInput,
  idempotencyKey?: string,
): Promise<PceReviewModuleResponse> {
  return request<PceReviewModuleResponse>(
    '/teacher/pce/modules/' + encodeURIComponent(moduleId) + '/review',
    {
      method: 'PATCH',
      body,
      ...(body.action === 'regenerate' ? { timeoutMs: AI_REQUEST_TIMEOUT_MS } : {}),
      ...(idempotencyKey ? { key: idempotencyKey } : {}),
    },
  );
}

export async function loadLessonPcePackages(
  lessonId: string,
  signal?: AbortSignal,
): Promise<PceLessonPackagesResponse | null> {
  try {
    const data = await request<PceLessonPackagesResponse>(
      '/lessons/' + encodeURIComponent(lessonId) + '/pce-packages',
      signal ? { signal } : {},
    );
    if (!isRecord(data) || typeof data.lesson_id !== 'string') {
      return null;
    }
    return data;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
      return null;
    }
    throw error;
  }
}

export function generateTeacherStage3Package(
  lessonId: string,
  body?: PceGenerateLessonInput,
  idempotencyKey?: string,
): Promise<PceGenerateStage3Response> {
  return request<PceGenerateStage3Response>(
    '/teacher/pce/lessons/' + encodeURIComponent(lessonId) + '/stage3/generate',
    {
      method: 'POST',
      body: body ?? {},
      timeoutMs: AI_REQUEST_TIMEOUT_MS,
      ...(idempotencyKey ? { key: idempotencyKey } : {}),
    },
  );
}

export function generateTeacherStage4Package(
  lessonId: string,
  body?: PceGenerateLessonInput,
  idempotencyKey?: string,
): Promise<PceGenerateStage4Response> {
  return request<PceGenerateStage4Response>(
    '/teacher/pce/lessons/' + encodeURIComponent(lessonId) + '/stage4/generate',
    {
      method: 'POST',
      body: body ?? {},
      timeoutMs: AI_REQUEST_TIMEOUT_MS,
      ...(idempotencyKey ? { key: idempotencyKey } : {}),
    },
  );
}

export function reviewTeacherPcePackage(
  packageId: string,
  body: PceReviewPackageInput,
  idempotencyKey?: string,
): Promise<PceReviewPackageResponse> {
  return request<PceReviewPackageResponse>(
    '/teacher/pce/packages/' + encodeURIComponent(packageId) + '/review',
    {
      method: 'PATCH',
      body,
      ...(body.action === 'regenerate' ? { timeoutMs: AI_REQUEST_TIMEOUT_MS } : {}),
      ...(idempotencyKey ? { key: idempotencyKey } : {}),
    },
  );
}

export function updateEnrollmentRemedialPolicy(
  enrollmentId: string,
  autoReleaseRemedial: boolean,
): Promise<PceUpdateRemedialPolicyResponse> {
  return request<PceUpdateRemedialPolicyResponse>(
    '/teacher/pce/enrollments/' + encodeURIComponent(enrollmentId) + '/remedial-policy',
    {
      method: 'PATCH',
      body: { auto_release_remedial: autoReleaseRemedial },
    },
  );
}

export async function loadStudentCompetencyReport(
  enrollmentId?: string,
  signal?: AbortSignal,
): Promise<PceStudentCompetencyReportResponse | null> {
  try {
    const query = enrollmentId ? '?enrollment_id=' + encodeURIComponent(enrollmentId) : '';
    const data = await request<PceStudentCompetencyReportResponse>(
      '/student/pce/competency-report' + query,
      signal ? { signal } : {},
    );
    if (!isRecord(data) || !Array.isArray(data.evaluations)) {
      return null;
    }
    return data;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
      return null;
    }
    throw error;
  }
}

export function submitStudentModuleEvaluation(
  evaluationId: string,
  answers: PceSubmitEvaluationInput['answers'],
  idempotencyKey?: string,
): Promise<PceSubmitEvaluationResponse> {
  return request<PceSubmitEvaluationResponse>(
    '/student/pce/evaluations/' + encodeURIComponent(evaluationId) + '/submit',
    {
      method: 'POST',
      body: { answers },
      ...(idempotencyKey ? { key: idempotencyKey } : {}),
    },
  );
}

export function startContinuationRoadmap(
  reportPackageId?: string,
  idempotencyKey?: string,
): Promise<PceStartContinuationResponse> {
  const body: PceStartContinuationInput = reportPackageId
    ? { report_package_id: reportPackageId }
    : {};
  return request<PceStartContinuationResponse>(
    '/student/pce/competency-report/start-continuation',
    {
      method: 'POST',
      body,
      ...(idempotencyKey ? { key: idempotencyKey } : {}),
    },
  );
}

export function generateTeacherStage5Eval(
  moduleId: string,
  body?: PceGenerateLessonInput,
  idempotencyKey?: string,
): Promise<PceGenerateStage5Response> {
  return request<PceGenerateStage5Response>(
    '/teacher/pce/modules/' + encodeURIComponent(moduleId) + '/stage5/generate',
    {
      method: 'POST',
      body: body ?? {},
      timeoutMs: AI_REQUEST_TIMEOUT_MS,
      ...(idempotencyKey ? { key: idempotencyKey } : {}),
    },
  );
}

export function gradeTeacherModuleEvaluation(
  evaluationId: string,
  body: PceGradeEvaluationInput,
  idempotencyKey?: string,
): Promise<PceGradeEvaluationResponse> {
  return request<PceGradeEvaluationResponse>(
    '/teacher/pce/evaluations/' + encodeURIComponent(evaluationId) + '/grade',
    {
      method: 'POST',
      body,
      timeoutMs: AI_REQUEST_TIMEOUT_MS,
      ...(idempotencyKey ? { key: idempotencyKey } : {}),
    },
  );
}

export function generateTeacherStage6Report(
  enrollmentId: string,
  body?: PceGenerateLessonInput,
  idempotencyKey?: string,
): Promise<PceGenerateStage6Response> {
  return request<PceGenerateStage6Response>(
    '/teacher/pce/enrollments/' + encodeURIComponent(enrollmentId) + '/stage6/generate',
    {
      method: 'POST',
      body: body ?? {},
      timeoutMs: AI_REQUEST_TIMEOUT_MS,
      ...(idempotencyKey ? { key: idempotencyKey } : {}),
    },
  );
}

export async function loadTeacherEnrollmentEvaluations(
  enrollmentId: string,
  signal?: AbortSignal,
): Promise<PceTeacherEnrollmentEvaluationsResponse | null> {
  try {
    const data = await request<PceTeacherEnrollmentEvaluationsResponse>(
      '/teacher/pce/enrollments/' + encodeURIComponent(enrollmentId) + '/evaluations',
      signal ? { signal } : {},
    );
    if (
      !isRecord(data) ||
      typeof data.enrollment_id !== 'string' ||
      !Array.isArray(data.evaluations)
    ) {
      return null;
    }
    return data;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
      return null;
    }
    throw error;
  }
}

export type PlacementView = Output<'/api/v1/lessons/{id}/placement-verification'>;
export type TeacherPlacement = Extract<PlacementView, { context: string }>;
export type PlacementObservation = Input<'/api/v1/lessons/{id}/placement-observations'>;
export type PlacementDecision = Input<'/api/v1/lessons/{id}/placement-decision'>;

export function placementPath(
  lessonId: string,
  operation: 'verification' | 'observations' | 'decision',
) {
  return '/lessons/' + encodeURIComponent(lessonId) + '/placement-' + operation;
}
export async function loadPlacement(lessonId: string, signal: AbortSignal) {
  try {
    const result = await request<PlacementView>(placementPath(lessonId, 'verification'), {
      signal,
    });
    return result && ['provisional', 'review_required', 'confirmed'].includes(result.status)
      ? result
      : null;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return null;
    throw error;
  }
}

// Keep pilot forms off in ordinary production builds.
export const placementUiEnabled =
  import.meta.env?.DEV ||
  import.meta.env?.MODE === 'placement-test' ||
  import.meta.env?.MODE === 'placement-canary';
const placementReasons = new Map([
  [
    'warm-up',
    'Giáo viên sẽ kiểm tra Đọc và Nói qua một tình huống đổi lịch họp trong buổi học thử hoặc buổi đầu của gói học.',
  ],
  ['read-changes', 'Luyện phân biệt lịch cũ và lịch mới để chọn đúng ngày, giờ trong thông báo.'],
  ['recheck-reading', 'Đối chiếu hai thông báo để kiểm tra lại cách bạn nhận ra thay đổi về lịch.'],
  ['confirm-aloud', 'Luyện nói lại ngày và giờ để người nghe xác nhận đúng lịch.'],
  [
    'recheck-speaking',
    'Thử để lại lời nhắn trong tình huống mới để kiểm tra khả năng tự xác nhận lịch.',
  ],
  ['conditional-schedule', 'Luyện thương lượng giờ họp khi một trong hai bên cần đổi lịch.'],
]);
export function placementTopic(topics?: readonly string[]) {
  return placementUiEnabled ? topics?.find((topic) => placementReasons.has(topic)) : undefined;
}
export function placementRoadmapStep(roadmap?: PceRoadmapResponse | null) {
  const framework = roadmap?.framework;
  if (!framework || !placementUiEnabled) return null;
  const outline = extractFrameworkRoadmap(framework)?.module_outlines?.find(
    (item) => item.module_index === 1,
  );
  // Existing roadmaps can have a generic warm-up. Require the matching profile evidence too.
  const topic = placementTopic(outline?.topics);
  if (!topic || !extractFrameworkProfile(framework)?.weak_topics?.includes(topic)) return null;
  const provisional = topic === 'warm-up';
  if (!provisional && framework.status !== 'active') return null;
  return { provisional, reason: placementReasons.get(topic) };
}
