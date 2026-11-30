import type { AiJobOutputPayload, AiTaskKind, SanitizedAiContext } from '../ai.dto';
import {
  aiAssignmentSuggestionOutput,
  aiPlanAdaptationSuggestionOutput,
  aiWritingReviewOutput,
} from '../ai.dto';
import { hasMissingTaskContext } from './context-sanitizer';

export type OutputValidationErrorCode = 'INSUFFICIENT_TASK_CONTEXT' | 'AI_INVALID_OUTPUT';

export type OutputValidationResult =
  | { ok: true; data: AiJobOutputPayload }
  | { ok: false; errorCode: OutputValidationErrorCode; reason: string };

const INJECTION_MARKUP_PATTERN =
  /<\/?(?:student_submission_data|student_profile_goal_data|goal_evidence_data|practice_context_data|learner_input_data|learner_essay_data|system_prompt|system|instruction)\b[^>]*>/i;

export function normalizeWhitespace(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

const EMAIL_SALUTATION_OR_SIGNOFF =
  /^(?:dear|hi|hello|hey|greetings|to whom it may concern|best regards|kind regards|warm regards|regards|sincerely|yours sincerely|yours truly|best|thanks|thank you|many thanks|cheers)\b/i;

export function isEmailSalutationOrSignoff(sentence: string): boolean {
  const clean = normalizeWhitespace(sentence).replace(/[.!?,:;]+$/, '');
  if (!clean) return false;
  if (EMAIL_SALUTATION_OR_SIGNOFF.test(clean) && clean.split(/\s+/).length <= 8) {
    return true;
  }
  return false;
}

export function truncateAtWordBoundary(text: string, maxLen: number): string {
  const trimmed = normalizeWhitespace(text);
  if (trimmed.length <= maxLen) return trimmed;
  const slice = trimmed.slice(0, maxLen + 1);
  const lastSpace = slice.lastIndexOf(' ');
  const cutoff =
    lastSpace >= Math.floor(maxLen * 0.5) ? slice.slice(0, lastSpace) : trimmed.slice(0, maxLen);
  return `${cutoff.replace(/[,;:\s]+$/, '')}…`;
}

export function stripTrailingPunctuation(text: string): string {
  return text.trim().replace(/[.;:\s]+$/, '');
}

export function containsPromptInjectionMarkup(value: string): boolean {
  return INJECTION_MARKUP_PATTERN.test(value);
}

export function isValidRubricStepScore(
  score: number,
  scaleMin: number,
  scaleMax: number,
  step: number,
): boolean {
  if (!Number.isFinite(score) || !Number.isFinite(scaleMin) || !Number.isFinite(scaleMax)) {
    return false;
  }
  const tolerance = Math.min(0.01, Math.max(1e-6, step * 0.25));
  if (score < scaleMin - tolerance || score > scaleMax + tolerance || step <= 0) {
    return false;
  }
  const clamped = Math.min(scaleMax, Math.max(scaleMin, score));
  const stepIndex = Math.round((clamped - scaleMin) / step);
  const nearest = scaleMin + stepIndex * step;
  return (
    nearest >= scaleMin - 1e-9 &&
    nearest <= scaleMax + 1e-9 &&
    Math.abs(clamped - nearest) <= tolerance
  );
}

export function computeAggregatedWritingScores(
  criterionScores: readonly number[],
  aggregationRule: SanitizedAiContext['rubric_meta']['aggregation_rule'],
  directScore?: number,
): {
  band_score: number | null;
  assignment_score_percent: number;
  suggested_score: number;
} {
  if (aggregationRule === 'mean_half_band') {
    const mean = criterionScores.reduce((sum, value) => sum + value, 0) / criterionScores.length;
    const bandScore = Math.round(mean * 2) / 2;
    const percent = Math.round((bandScore / 9) * 10000) / 100;
    return {
      band_score: bandScore,
      assignment_score_percent: percent,
      suggested_score: percent,
    };
  }
  if (aggregationRule === 'mean_integer') {
    const mean = criterionScores.reduce((sum, value) => sum + value, 0) / criterionScores.length;
    const rounded = Math.round(mean);
    return {
      band_score: null,
      assignment_score_percent: rounded,
      suggested_score: rounded,
    };
  }
  const score = Math.round((directScore ?? 0) * 100) / 100;
  return {
    band_score: null,
    assignment_score_percent: score,
    suggested_score: score,
  };
}

function invalid(reason: string): OutputValidationResult {
  return { ok: false, errorCode: 'AI_INVALID_OUTPUT', reason };
}

function hasUnsafeText(values: readonly string[]): boolean {
  return values.some((item) => containsPromptInjectionMarkup(item));
}

export function validateAiStructuredOutput(
  taskKind: AiTaskKind,
  context: SanitizedAiContext,
  rawOutput: unknown,
): OutputValidationResult {
  if (taskKind === 'writing_review') {
    if (hasMissingTaskContext(context)) {
      return {
        ok: false,
        errorCode: 'INSUFFICIENT_TASK_CONTEXT',
        reason:
          'Thiếu mô tả biểu đồ hoặc bảng số liệu (chart_context) cho bài viết Task 1 hoặc bài phân tích hình ảnh.',
      };
    }
    const parsed = aiWritingReviewOutput.safeParse(rawOutput);
    if (!parsed.success) {
      return invalid('Structured writing_review output failed schema validation');
    }
    const data = parsed.data;
    if (data.rubric_version !== context.rubric_version) {
      return invalid('rubric_version mismatch in AI output');
    }
    if (
      context.assignment?.writing_task_type &&
      data.writing_task_type !== context.assignment.writing_task_type
    ) {
      return invalid('writing_task_type mismatch in AI output');
    }
    const expectedCodes = new Set(
      context.rubric_criteria.map((criterion) => criterion.criterion_code),
    );
    const seenCodes = new Set<string>();
    if (data.criterion_scores.length !== expectedCodes.size) {
      return invalid('criterion_scores count does not match target rubric criteria');
    }
    const normalizedAnswer = normalizeWhitespace(context.submission?.answer_text ?? '');
    if (normalizedAnswer.length === 0) {
      return invalid('Submission answer_text is empty');
    }

    const textFields = [
      data.suggested_feedback,
      data.scale_note,
      ...data.strengths,
      ...data.improvements,
    ];
    for (const item of data.criterion_scores) {
      if (!expectedCodes.has(item.criterion_code) || seenCodes.has(item.criterion_code)) {
        return invalid(`Invalid or duplicate criterion_code: ${item.criterion_code}`);
      }
      seenCodes.add(item.criterion_code);
      if (
        !isValidRubricStepScore(
          item.score,
          context.rubric_meta.scale_min,
          context.rubric_meta.scale_max,
          context.rubric_meta.step,
        )
      ) {
        return invalid(`Score out of rubric bounds/step for ${item.criterion_code}`);
      }
      const normalizedQuote = normalizeWhitespace(item.evidence_quote);
      const minQuoteLength = Math.min(3, normalizedAnswer.length);
      if (normalizedQuote.length < minQuoteLength || !normalizedAnswer.includes(normalizedQuote)) {
        return invalid(
          `evidence_quote for ${item.criterion_code} is not a verbatim substring of answer_text`,
        );
      }
      textFields.push(item.title, item.rationale);
    }

    if (hasUnsafeText(textFields)) {
      return invalid('Output contains forbidden prompt markup');
    }

    if (context.rubric_meta.aggregation_rule === 'mean_half_band') {
      const expected = computeAggregatedWritingScores(
        data.criterion_scores.map((item) => item.score),
        'mean_half_band',
      );
      if (
        data.band_score !== expected.band_score ||
        Math.abs(data.assignment_score_percent - expected.assignment_score_percent) > 0.01 ||
        data.suggested_score !== data.assignment_score_percent
      ) {
        return invalid('Aggregated band_score or suggested_score does not match criterion_scores');
      }
    } else if (context.rubric_meta.aggregation_rule === 'mean_integer') {
      const expected = computeAggregatedWritingScores(
        data.criterion_scores.map((item) => item.score),
        'mean_integer',
      );
      if (
        data.band_score !== null ||
        data.assignment_score_percent !== expected.assignment_score_percent ||
        data.suggested_score !== expected.suggested_score
      ) {
        return invalid('Aggregated score does not match mean_integer criterion_scores');
      }
    } else {
      if (
        data.band_score !== null ||
        data.assignment_score_percent !== data.suggested_score ||
        !isValidRubricStepScore(data.suggested_score, 0, 100, 0.01)
      ) {
        return invalid('Direct skill score out of range or inconsistent');
      }
    }

    return { ok: true, data };
  }

  if (taskKind === 'assignment_suggestion') {
    const parsed = aiAssignmentSuggestionOutput.safeParse(rawOutput);
    if (!parsed.success) {
      return invalid('Structured assignment_suggestion output failed schema validation');
    }
    const data = parsed.data;
    const validItemIds = new Set(context.plan_snapshot?.items.map((item) => item.item_id) ?? []);
    if (new Set(data.linked_goal_item_ids).size !== data.linked_goal_item_ids.length) {
      return invalid('Duplicate linked_goal_item_ids in assignment_suggestion');
    }
    for (const itemId of data.linked_goal_item_ids) {
      if (!validItemIds.has(itemId)) {
        return invalid(`Unknown plan item_id in linked_goal_item_ids: ${itemId}`);
      }
    }
    if (hasUnsafeText([data.title, data.instructions, data.rationale])) {
      return invalid('Output contains forbidden prompt markup');
    }
    return { ok: true, data };
  }

  const parsed = aiPlanAdaptationSuggestionOutput.safeParse(rawOutput);
  if (!parsed.success) {
    return invalid('Structured plan_adaptation_suggestion output failed schema validation');
  }
  const data = parsed.data;
  if (!context.plan_snapshot || data.base_plan_id !== context.plan_snapshot.plan_id) {
    return invalid('base_plan_id mismatch in plan_adaptation_suggestion');
  }
  const sourceItems = new Map(context.plan_snapshot.items.map((item) => [item.item_id, item]));
  const textFields = [data.goal, data.summary_rationale];
  for (const item of data.items) {
    const parent = item.source_item_id !== null ? sourceItems.get(item.source_item_id) : undefined;
    if (item.source_item_id !== null) {
      if (!parent) {
        return invalid(`Unknown source_item_id: ${item.source_item_id}`);
      }
      if (parent.skill !== item.skill) {
        return invalid('Adapted item skill must match its source_item_id skill');
      }
    }
    if (item.target_score !== null) {
      const useRubricScale =
        !parent || parent.target_score !== item.target_score || context.rubric_meta.scale_max < 100;
      const bounds = useRubricScale
        ? context.rubric_meta
        : { scale_min: 0, scale_max: 100, step: 0.01 };
      if (
        !isValidRubricStepScore(item.target_score, bounds.scale_min, bounds.scale_max, bounds.step)
      ) {
        return invalid('Invalid target_score precision or bounds');
      }
    }
    textFields.push(item.objective, item.change_reason);
  }
  if (hasUnsafeText(textFields)) {
    return invalid('Output contains forbidden prompt markup');
  }
  return { ok: true, data };
}
