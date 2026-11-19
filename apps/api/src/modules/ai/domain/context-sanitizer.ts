import { createHash } from 'node:crypto';
import { canonicalJson } from '../../../shared/idempotency/idempotency';
import type { Skill } from '../../learning/learning.public';
import type { AiTaskKind, SanitizedAiContext, WritingTaskType } from '../ai.dto';

export interface RawRubricMeta {
  version: string;
  program: 'legacy_internal' | 'general_communication' | 'ielts_academic';
  title: string;
  scale_min: number;
  scale_max: number;
  step: number;
  unit_label: string;
  aggregation_rule: 'direct_skill' | 'mean_integer' | 'mean_half_band';
}

export interface RawRubricCriterion {
  criterion_code: string;
  title: string;
  description: string;
}

export interface RawPlanItemInput {
  item_id: string;
  skill: Skill;
  objective: string;
  target_score: number | null;
  target_date: string | null;
  stage_status: 'not_started' | 'in_progress' | 'completed';
  goal_requirement: {
    min_evidence_count: number;
    required_attainment: 'with_support' | 'independent';
  } | null;
}

export interface RawPlanSnapshotInput {
  plan_id: string;
  revision: number;
  version: number;
  status: 'draft' | 'published' | 'retired';
  goal: string;
  items: readonly RawPlanItemInput[];
}

export interface RawGoalEvidenceInput {
  item_id: string;
  attainment: 'needs_practice' | 'with_support' | 'independent';
  source_kind: 'lesson' | 'submission' | 'assessment';
  source_excerpt: string;
  comment: string;
}

export interface RawAssignmentInput {
  id: string;
  title: string;
  instructions: string;
  writing_task_type: WritingTaskType | null;
  chart_context: string | null;
}

export interface RawSubmissionInput {
  id: string;
  version: number;
  attempt_no: number;
  answer_text: string;
  reviewed_at: Date | string | null;
  mentor_id: string;
}

export interface RawAiContextInput {
  task_kind: AiTaskKind;
  enrollment_id: string;
  mentor_id: string;
  rubric: RawRubricMeta;
  rubric_criteria: readonly RawRubricCriterion[];
  student_target_description: string;
  plan_snapshot: RawPlanSnapshotInput | null;
  goal_evidence_excerpts: readonly RawGoalEvidenceInput[];
  assignment: RawAssignmentInput | null;
  submission: RawSubmissionInput | null;
  focus_skill: Skill | null;
  teacher_guidance: string | null;
  consent_version?: number;
}

const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const SECRET_PATTERN =
  /\b(?:Bearer\s+[A-Za-z0-9._-]+|sk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{10,}|AIza[0-9A-Za-z_-]{20,})\b/gi;
const VN_PHONE_PATTERN = /(?:\+84|0(?:3|5|7|8|9))(?:\d[\s.-]?){7,8}\d\b/g;
const LABELED_CONTACT_PATTERN =
  /\b(?:phone|tel|hotline|contact|sđt|điện thoại|liên hệ)\s*[:=]\s*\+?\d[\d\s.-]{6,14}\d/gi;

const EXPLICIT_VISUAL_PATTERN =
  /\b(?:bar\s+chart|line\s+graph|pie\s+chart|flow\s*chart|bar\s+graph|scatter\s+plot|histogram|infographic)\b/i;
const VI_VISUAL_PATTERN =
  /(?:biểu\s*đồ|đồ\s*thị|bảng\s*số\s*liệu|sơ\s*đồ\s*quy\s*trình|lưu\s*đồ)/iu;
const EN_VISUAL_VERB_NOUN_PATTERN =
  /\b(?:describe|summari[sz]e|report|compare|illustrate|explain|analys[ez]|outline|depict|present|show(?:s|ing)?)\b[^.!?\n]{0,60}\b(?:chart|graph|table|diagram|map|figure|process)\b/i;
const EN_VISUAL_NOUN_VERB_PATTERN =
  /\b(?:chart|graph|table|diagram|map)\b[^.!?\n]{0,40}\b(?:below|above|illustrates|shows|presents|summarizes|compares|depicts)\b/i;
const VI_VISUAL_VERB_NOUN_PATTERN =
  /(?:mô\s*tả|miêu\s*tả|tóm\s*tắt|phân\s*tích|so\s*sánh)[^.!?\n]{0,50}(?:biểu\s*đồ|đồ\s*thị|bảng|sơ\s*đồ|bản\s*đồ|hình)/iu;

export function scrubSensitiveText(value: string): string {
  return value
    .replaceAll(EMAIL_PATTERN, '[REDACTED_EMAIL]')
    .replaceAll(SECRET_PATTERN, '[REDACTED_SECRET]')
    .replaceAll(LABELED_CONTACT_PATTERN, '[REDACTED_CONTACT]')
    .replaceAll(VN_PHONE_PATTERN, '[REDACTED_PHONE]');
}

function clampText(value: string, maxChars: number): string {
  const trimmed = scrubSensitiveText(value).trim();
  return trimmed.length <= maxChars ? trimmed : trimmed.slice(0, maxChars).trimEnd();
}

export function hasVisualChartPrompt(title: string, instructions: string): boolean {
  const combined = `${title}\n${instructions}`;
  return (
    EXPLICIT_VISUAL_PATTERN.test(combined) ||
    VI_VISUAL_PATTERN.test(combined) ||
    EN_VISUAL_VERB_NOUN_PATTERN.test(combined) ||
    EN_VISUAL_NOUN_VERB_PATTERN.test(combined) ||
    VI_VISUAL_VERB_NOUN_PATTERN.test(combined)
  );
}

export function requiresChartContext(
  assignment: Pick<RawAssignmentInput, 'title' | 'instructions' | 'writing_task_type'> | null,
): boolean {
  if (!assignment) return false;
  if (assignment.writing_task_type === 'ielts_writing_task1') return true;
  return hasVisualChartPrompt(assignment.title, assignment.instructions);
}

export function hasMissingTaskContext(
  context: Pick<SanitizedAiContext, 'task_kind' | 'assignment'>,
): boolean {
  if (context.task_kind !== 'writing_review' || !context.assignment) return false;
  if (!requiresChartContext(context.assignment)) return false;
  return !context.assignment.chart_context || context.assignment.chart_context.trim().length === 0;
}

export function buildSanitizedAiContext(
  raw: RawAiContextInput,
  maxInputChars = 12000,
): SanitizedAiContext {
  const safeMaxChars = Math.max(100, Math.min(50000, Math.trunc(maxInputChars)));
  const rawAnswer = raw.submission ? scrubSensitiveText(raw.submission.answer_text).trim() : '';
  const answerTruncated = rawAnswer.length > safeMaxChars;
  const boundedAnswer = answerTruncated ? rawAnswer.slice(0, safeMaxChars).trimEnd() : rawAnswer;

  const planSnapshot = raw.plan_snapshot
    ? {
        plan_id: raw.plan_snapshot.plan_id,
        revision: raw.plan_snapshot.revision,
        version: raw.plan_snapshot.version,
        goal: clampText(raw.plan_snapshot.goal, 2000),
        items: raw.plan_snapshot.items.slice(0, 100).map((item) => ({
          item_id: item.item_id,
          skill: item.skill,
          objective: clampText(item.objective, 1000),
          target_score: item.target_score,
          target_date: item.target_date,
          stage_status: item.stage_status,
          goal_requirement: item.goal_requirement
            ? {
                min_evidence_count: item.goal_requirement.min_evidence_count,
                required_attainment: item.goal_requirement.required_attainment,
              }
            : null,
        })),
      }
    : null;

  const evidenceExcerpts = raw.goal_evidence_excerpts.slice(0, 15).map((excerpt) => ({
    item_id: excerpt.item_id,
    attainment: excerpt.attainment,
    source_kind: excerpt.source_kind,
    source_excerpt: clampText(excerpt.source_excerpt, 600),
    comment: clampText(excerpt.comment, 400),
  }));

  const assignment = raw.assignment
    ? {
        id: raw.assignment.id,
        title: clampText(raw.assignment.title, 250),
        instructions: clampText(raw.assignment.instructions, 4000),
        writing_task_type: raw.assignment.writing_task_type,
        chart_context:
          raw.assignment.chart_context && raw.assignment.chart_context.trim().length > 0
            ? clampText(raw.assignment.chart_context, 4000)
            : null,
      }
    : null;

  const submission = raw.submission
    ? {
        id: raw.submission.id,
        version: raw.submission.version,
        attempt_no: raw.submission.attempt_no,
        answer_text: boundedAnswer,
        answer_truncated: answerTruncated,
        original_char_count: rawAnswer.length,
        mentor_id: raw.submission.mentor_id,
      }
    : null;

  const guidance =
    raw.teacher_guidance && raw.teacher_guidance.trim().length > 0
      ? clampText(raw.teacher_guidance, 1000)
      : null;

  return {
    schema_version: 1,
    task_kind: raw.task_kind,
    enrollment_id: raw.enrollment_id,
    scope_label: `enrollment:${raw.enrollment_id.slice(0, 8)}`,
    program: raw.rubric.program,
    rubric_version: raw.rubric.version,
    rubric_meta: {
      title: raw.rubric.title,
      scale_min: raw.rubric.scale_min,
      scale_max: raw.rubric.scale_max,
      step: raw.rubric.step,
      unit_label: raw.rubric.unit_label,
      aggregation_rule: raw.rubric.aggregation_rule,
    },
    rubric_criteria: raw.rubric_criteria.map((criterion) => ({
      criterion_code: criterion.criterion_code,
      title: criterion.title,
      description: clampText(criterion.description, 500),
      scale_min: raw.rubric.scale_min,
      scale_max: raw.rubric.scale_max,
      step: raw.rubric.step,
    })),
    student_target_description: clampText(raw.student_target_description, 1000),
    plan_snapshot: planSnapshot,
    goal_evidence_excerpts: evidenceExcerpts,
    assignment,
    submission,
    focus_skill: raw.focus_skill,
    teacher_guidance: guidance,
    source_snapshot: {
      mentor_id: raw.mentor_id,
      plan_id: raw.plan_snapshot?.plan_id ?? null,
      plan_version: raw.plan_snapshot?.version ?? null,
      plan_status: raw.plan_snapshot?.status ?? null,
      submission_id: raw.submission?.id ?? null,
      submission_version: raw.submission?.version ?? null,
      submission_reviewed: raw.submission ? raw.submission.reviewed_at !== null : null,
      ...(raw.consent_version !== undefined && { consent_version: raw.consent_version }),
    },
  };
}

export function computeContextHash(taskKind: AiTaskKind, context: SanitizedAiContext): string {
  return createHash('sha256')
    .update(canonicalJson({ task_kind: taskKind, context }))
    .digest('hex');
}
