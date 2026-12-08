import { isSafeOutboundHttpsUrl } from '../../../shared/config/app-config';
import { containsPromptInjectionMarkup } from '../../ai/domain/output-validator';
import {
  APPROVED_OPEN_LICENSES,
  examQuestionRubricSchema,
  hasVerifiedAudioForQuestion,
  normalizeApprovedLicense,
  type ContentValidationAxisResult,
  type ContentValidationIssue,
  type ContentValidationReport,
  type ExamQuestionRubric,
} from '../../exams/content-validation.policy';
import { SKILLS } from '../../learning/learning.public';
import {
  CEFR_BAND_RANK,
  stage3PreLessonContentSchema,
  stage4RemedialContentSchema,
  stage5ModuleEvalContentSchema,
  stage6CompetencyReportContentSchema,
  type CefrBand,
  type PceArtifactValidationInput,
  type Stage3PreLessonContent,
  type Stage4RemedialContent,
  type Stage5ModuleEvalContent,
  type Stage6CompetencyReportContent,
} from './pce.types';

const PLACEHOLDER_EXACT_RE =
  /^(?:todo|tbd|placeholder|lorem ipsum|\?{3,}|coming soon|insert question|insert text|sample prompt|n\/a)$/i;

const PLACEHOLDER_INLINE_RE =
  /(?:\b(?:lorem\s+ipsum|coming\s+soon|insert\s+(?:question|text|content|objective|passage))\b|\b(?:todo|tbd)\s*:|\[(?:todo|tbd|placeholder)\])/i;

const COPYRIGHT_LEAK_RE =
  /\b(?:cambridge\s+ielts\s+\d+\s+pdf|ets\s+official\s+confidential|leaked\s+(?:ielts|toeic)\s+exam|all\s+rights\s+reserved\s+do\s+not\s+distribute|reproduced\s+without\s+permission|©\s*cambridge\s+university\s+press|©\s*educational\s+testing\s+service|copyrighted\s+material\s+do\s+not\s+copy)\b/i;

const SCRIPT_OR_DANGEROUS_MARKUP_RE = /<\s*\/?\s*script\b|javascript:/i;

const HALLUCINATED_URL_RE =
  /\bhttps?:\/\/(?:example\.com|example\.org|localhost|127\.0\.0\.1)(?:[:/][^\s]*)?/i;

const INTERNAL_SNAKE_ENUM_RE =
  /\b(?:stage_[1-6]_[a-z_]+|pending_review|preview_only|auto_released|deterministic_fallback|policy_skip|deep_7part|interview_barrier|kg_error|bank_only|ai_only|ai_live|error_fix|sentence_build|listening_check|speaking_cue|vocab_recall|short_answer|speaking_prompt)\b/i;

const ENUM_LABELED_SCAFFOLD_RE =
  /(?:mức(?:\s+độ|\s+hỗ\s+trợ)?|độ\s+(?:khó|ưu\s+tiên|nghiêm\s+trọng)|hỗ\s+trợ|ưu\s+tiên|scaffolding|severity|level|priority|difficulty)\s*[:=\-(]?\s*\b(?:high|moderate|light)\b/iu;

const ENUM_TAGGED_SCAFFOLD_RE = /(?:[:([]\s*)\b(?:high|moderate|light)\b(?:\s*[)\]])?/i;

const BARE_SCAFFOLD_ENUM_RE = /\b(?:high|moderate|light)\b/i;

const VIETNAMESE_CHAR_RE = /[\u00C0-\u1EF9]/u;

const GROUNDING_STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'into',
  'cho',
  'voi',
  'cua',
  'trong',
  'cac',
  'mot',
  'khi',
]);

function normalizeGroundingText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractGroundingTokens(raw: string): string[] {
  return Array.from(
    new Set(
      normalizeGroundingText(raw)
        .split(/[\s/]+/)
        .filter((token) => token.length >= 3 && !GROUNDING_STOP_WORDS.has(token)),
    ),
  );
}

function isDrillGroundedInErrorFocus(
  drill: Stage4RemedialContent['drills'][number],
  errorFocus: readonly Stage4RemedialContent['error_focus'][number][],
): boolean {
  const drillPattern = normalizeGroundingText(drill.target_error_pattern);
  const drillTokens = new Set(extractGroundingTokens(drill.target_error_pattern));
  for (const ef of errorFocus) {
    const efPattern = normalizeGroundingText(ef.pattern);
    if (
      drillPattern.length >= 3 &&
      efPattern.length >= 3 &&
      (drillPattern.includes(efPattern) || efPattern.includes(drillPattern))
    ) {
      return true;
    }
    const efTokens = extractGroundingTokens(ef.pattern);
    if (efTokens.length > 0) {
      const matched = efTokens.filter((tok) => drillTokens.has(tok)).length;
      if (matched >= Math.min(2, efTokens.length) || matched / efTokens.length >= 0.5) {
        return true;
      }
    }
  }
  return false;
}

function hasEnglishEnumLeak(text: string, mode: 'vietnamese_copy' | 'prompt_copy'): boolean {
  if (!text.trim()) return false;
  if (
    INTERNAL_SNAKE_ENUM_RE.test(text) ||
    ENUM_LABELED_SCAFFOLD_RE.test(text) ||
    ENUM_TAGGED_SCAFFOLD_RE.test(text)
  ) {
    return true;
  }
  if (mode === 'vietnamese_copy' && VIETNAMESE_CHAR_RE.test(text)) {
    const outsideQuotes = text.replace(/"[^"]*"|'[^']*'/g, ' ');
    if (BARE_SCAFFOLD_ENUM_RE.test(outsideQuotes)) {
      return true;
    }
  }
  return false;
}

function isPlaceholderOrCorrupted(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return (
    trimmed.includes('\uFFFD') ||
    PLACEHOLDER_EXACT_RE.test(trimmed) ||
    PLACEHOLDER_INLINE_RE.test(trimmed)
  );
}

function hasForbiddenPromptOrScriptMarkup(text: string): boolean {
  return containsPromptInjectionMarkup(text) || SCRIPT_OR_DANGEROUS_MARKUP_RE.test(text);
}

function normalizeAnswerToken(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/[.,!?;:'"()[\]]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function validateStructuredRubric(
  rubric: ExamQuestionRubric,
  path: string,
  rubricIssues: ContentValidationIssue[],
): void {
  const parsed = examQuestionRubricSchema.safeParse(rubric);
  if (!parsed.success) {
    rubricIssues.push({
      axis: 'rubric',
      path,
      reason: 'invalid_rubric',
      message: parsed.error.issues[0]?.message ?? 'Invalid structured rubric payload',
    });
    return;
  }

  const data = parsed.data;
  if (
    data.min_words !== undefined &&
    data.max_words !== undefined &&
    data.min_words > data.max_words
  ) {
    rubricIssues.push({
      axis: 'rubric',
      path: `${path}.min_words`,
      reason: 'invalid_rubric',
      message: 'Rubric min_words cannot exceed max_words',
    });
  }

  const seenCodes = new Set<string>();
  for (const [idx, criterion] of data.criteria.entries()) {
    const codeKey = criterion.code.toLowerCase();
    if (seenCodes.has(codeKey)) {
      rubricIssues.push({
        axis: 'rubric',
        path: `${path}.criteria.${idx}.code`,
        reason: 'invalid_rubric',
        message: `Duplicate rubric criterion code "${criterion.code}"`,
      });
    }
    seenCodes.add(codeKey);

    if (
      hasForbiddenPromptOrScriptMarkup(criterion.title) ||
      hasForbiddenPromptOrScriptMarkup(criterion.description) ||
      (criterion.band_descriptors ?? []).some((d) => hasForbiddenPromptOrScriptMarkup(d))
    ) {
      rubricIssues.push({
        axis: 'rubric',
        path: `${path}.criteria.${idx}`,
        reason: 'prompt_injection',
        message: 'Prompt injection or forbidden markup detected in rubric criterion',
      });
    }

    if (
      isPlaceholderOrCorrupted(criterion.title) ||
      isPlaceholderOrCorrupted(criterion.description)
    ) {
      rubricIssues.push({
        axis: 'rubric',
        path: `${path}.criteria.${idx}`,
        reason: 'invalid_rubric',
        message: 'Rubric criterion contains placeholder text',
      });
    }
  }

  if (data.sample_answer && hasForbiddenPromptOrScriptMarkup(data.sample_answer)) {
    rubricIssues.push({
      axis: 'rubric',
      path: `${path}.sample_answer`,
      reason: 'prompt_injection',
      message: 'Prompt injection or forbidden markup detected in rubric sample answer',
    });
  }
}

function checkCefrDrift(
  actualCefr: CefrBand,
  baselineCefr: CefrBand,
  allowedMin: CefrBand | null,
  allowedMax: CefrBand | null,
  path: string,
  issues: ContentValidationIssue[],
): void {
  const actualRank = CEFR_BAND_RANK[actualCefr];
  const baselineRank = CEFR_BAND_RANK[baselineCefr];
  const minRank = allowedMin ? CEFR_BAND_RANK[allowedMin] : Math.max(1, baselineRank - 1);
  const maxRank = allowedMax ? CEFR_BAND_RANK[allowedMax] : Math.min(6, baselineRank + 1);

  if (Math.abs(actualRank - baselineRank) > 1 || actualRank < minRank || actualRank > maxRank) {
    issues.push({
      axis: 'difficulty',
      path,
      reason: 'cefr_drift',
      message: `CEFR level ${actualCefr} drifts beyond allowed envelope around ${baselineCefr} (${allowedMin ?? '±1'}..${allowedMax ?? '±1'})`,
    });
  }
}

/**
 * 4-axis PCE content validator enforcing difficulty alignment, accuracy/safety,
 * open-license copyright compliance, and grading rubric completeness.
 * Returns the canonical ContentValidationReport shape shared with modules/exams.
 */
export function validatePceOutput(input: PceArtifactValidationInput): ContentValidationReport {
  const difficultyIssues: ContentValidationIssue[] = [];
  const accuracyIssues: ContentValidationIssue[] = [];
  const copyrightIssues: ContentValidationIssue[] = [];
  const rubricIssues: ContentValidationIssue[] = [];

  const difficultyNotes: string[] = [];
  const accuracyNotes: string[] = [];
  const copyrightNotes: string[] = [];
  const rubricNotes: string[] = [];

  const envelope = input.difficulty_envelope ?? null;
  const baselineCefr: CefrBand = envelope?.target_cefr ?? input.target_cefr;
  const allowedMinCefr: CefrBand | null = envelope?.allowed_min_cefr ?? null;
  const allowedMaxCefr: CefrBand | null = envelope?.allowed_max_cefr ?? null;

  // Collect all text entries once so placeholder, injection, URL, and copyright scans cover 100% of fields.
  const allTextEntries: Array<{ path: string; text: string }> = [
    { path: 'title', text: input.title },
  ];
  const enumLeakEntries: Array<{
    path: string;
    text: string;
    mode: 'vietnamese_copy' | 'prompt_copy';
  }> = [];

  if (
    input.stage === 'stage_1_roadmap' ||
    input.stage === 'stage_3_pre_lesson' ||
    input.stage === 'stage_4_remedial' ||
    input.stage === 'stage_5_module_eval' ||
    input.stage === 'stage_6_final_report'
  ) {
    enumLeakEntries.push({ path: 'title', text: input.title, mode: 'vietnamese_copy' });
    if (input.summary) {
      enumLeakEntries.push({ path: 'summary', text: input.summary, mode: 'vietnamese_copy' });
    }
    for (const [idx, obj] of (input.learning_objectives ?? []).entries()) {
      enumLeakEntries.push({
        path: `learning_objectives.${idx}`,
        text: obj,
        mode: 'vietnamese_copy',
      });
    }
  }

  let parsedStage3: Stage3PreLessonContent | null = null;
  if (input.stage === 'stage_3_pre_lesson') {
    if (input.stage3_content !== undefined && input.stage3_content !== null) {
      const stage3Parse = stage3PreLessonContentSchema.safeParse(input.stage3_content);
      if (!stage3Parse.success) {
        const firstIssue = stage3Parse.error.issues[0];
        const subPath = firstIssue?.path.length ? `.${firstIssue.path.join('.')}` : '';
        accuracyIssues.push({
          axis: 'accuracy',
          path: `stage3_content${subPath}`,
          reason: 'invalid_stage3_content',
          message: firstIssue?.message ?? 'Stage 3 pre-lesson content failed schema validation',
        });
      } else {
        parsedStage3 = stage3Parse.data;
        for (const [idx, obj] of parsedStage3.objectives.entries()) {
          allTextEntries.push({ path: `stage3_content.objectives.${idx}`, text: obj });
          enumLeakEntries.push({
            path: `stage3_content.objectives.${idx}`,
            text: obj,
            mode: 'vietnamese_copy',
          });
        }
        allTextEntries.push(
          { path: 'stage3_content.warm_up.prompt', text: parsedStage3.warm_up.prompt },
          { path: 'stage3_content.warm_up.focus', text: parsedStage3.warm_up.focus },
          {
            path: 'stage3_content.wrap_up.takeaway_check',
            text: parsedStage3.wrap_up.takeaway_check,
          },
          { path: 'stage3_content.student_prep', text: parsedStage3.student_prep },
        );
        enumLeakEntries.push(
          {
            path: 'stage3_content.warm_up.focus',
            text: parsedStage3.warm_up.focus,
            mode: 'vietnamese_copy',
          },
          {
            path: 'stage3_content.wrap_up.takeaway_check',
            text: parsedStage3.wrap_up.takeaway_check,
            mode: 'vietnamese_copy',
          },
          {
            path: 'stage3_content.student_prep',
            text: parsedStage3.student_prep,
            mode: 'vietnamese_copy',
          },
        );
        for (const [idx, task] of parsedStage3.core_tasks.entries()) {
          const base = `stage3_content.core_tasks.${idx}`;
          allTextEntries.push(
            { path: `${base}.title`, text: task.title },
            { path: `${base}.teacher_cue`, text: task.teacher_cue },
            { path: `${base}.student_task`, text: task.student_task },
          );
          enumLeakEntries.push(
            { path: `${base}.title`, text: task.title, mode: 'vietnamese_copy' },
            { path: `${base}.teacher_cue`, text: task.teacher_cue, mode: 'vietnamese_copy' },
          );
        }
        for (const [idx, drill] of parsedStage3.practice_drills.entries()) {
          const base = `stage3_content.practice_drills.${idx}`;
          allTextEntries.push(
            { path: `${base}.title`, text: drill.title },
            { path: `${base}.instructions`, text: drill.instructions },
            { path: `${base}.prompt`, text: drill.prompt },
          );
          enumLeakEntries.push(
            { path: `${base}.title`, text: drill.title, mode: 'vietnamese_copy' },
            { path: `${base}.instructions`, text: drill.instructions, mode: 'vietnamese_copy' },
            { path: `${base}.prompt`, text: drill.prompt, mode: 'prompt_copy' },
          );
        }
      }
    } else if (
      input.package_type === 'lesson_plan' &&
      (input.lessons?.length ?? 0) === 0 &&
      (input.module?.lessons.length ?? 0) === 0
    ) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: 'stage3_content',
        reason: 'invalid_stage3_content',
        message: 'Stage 3 lesson_plan requires stage3_content or structured lesson outline fields',
      });
    }
  }

  let parsedStage4: Stage4RemedialContent | null = null;
  if (input.stage === 'stage_4_remedial') {
    if (input.stage4_content === undefined || input.stage4_content === null) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: 'stage4_content',
        reason: 'invalid_stage4_content',
        message: 'Stage 4 remedial packages require structured stage4_content',
      });
    } else {
      const stage4Parse = stage4RemedialContentSchema.safeParse(input.stage4_content);
      if (!stage4Parse.success) {
        const firstIssue = stage4Parse.error.issues[0];
        const subPath = firstIssue?.path.length ? `.${firstIssue.path.join('.')}` : '';
        accuracyIssues.push({
          axis: 'accuracy',
          path: `stage4_content${subPath}`,
          reason: 'invalid_stage4_content',
          message: firstIssue?.message ?? 'Stage 4 remedial content failed schema validation',
        });
      } else {
        parsedStage4 = stage4Parse.data;
        allTextEntries.push({ path: 'stage4_content.summary', text: parsedStage4.summary });
        enumLeakEntries.push({
          path: 'stage4_content.summary',
          text: parsedStage4.summary,
          mode: 'vietnamese_copy',
        });
        for (const [idx, ef] of parsedStage4.error_focus.entries()) {
          allTextEntries.push({
            path: `stage4_content.error_focus.${idx}.pattern`,
            text: ef.pattern,
          });
        }
        for (const [idx, drill] of parsedStage4.drills.entries()) {
          const base = `stage4_content.drills.${idx}`;
          allTextEntries.push(
            { path: `${base}.title`, text: drill.title },
            { path: `${base}.target_error_pattern`, text: drill.target_error_pattern },
            { path: `${base}.instructions`, text: drill.instructions },
            { path: `${base}.prompt`, text: drill.prompt },
            { path: `${base}.answer_hint`, text: drill.answer_hint },
          );
          enumLeakEntries.push(
            { path: `${base}.title`, text: drill.title, mode: 'vietnamese_copy' },
            { path: `${base}.instructions`, text: drill.instructions, mode: 'vietnamese_copy' },
            { path: `${base}.answer_hint`, text: drill.answer_hint, mode: 'vietnamese_copy' },
            { path: `${base}.prompt`, text: drill.prompt, mode: 'prompt_copy' },
          );
        }
      }
    }
  }

  let parsedStage5: Stage5ModuleEvalContent | null = null;
  if (input.stage === 'stage_5_module_eval') {
    if (input.stage5_content !== undefined && input.stage5_content !== null) {
      const stage5Parse = stage5ModuleEvalContentSchema.safeParse(input.stage5_content);
      if (!stage5Parse.success) {
        const firstIssue = stage5Parse.error.issues[0];
        const subPath = firstIssue?.path.length ? `.${firstIssue.path.join('.')}` : '';
        accuracyIssues.push({
          axis: 'accuracy',
          path: `stage5_content${subPath}`,
          reason: 'invalid_stage5_content',
          message:
            firstIssue?.message ?? 'Stage 5 module evaluation content failed schema validation',
        });
      } else {
        parsedStage5 = stage5Parse.data;
        allTextEntries.push({ path: 'stage5_content.summary', text: parsedStage5.summary });
        enumLeakEntries.push({
          path: 'stage5_content.summary',
          text: parsedStage5.summary,
          mode: 'vietnamese_copy',
        });
        for (const [idx, q] of parsedStage5.questions.entries()) {
          const base = `stage5_content.questions.${idx}`;
          allTextEntries.push(
            { path: `${base}.prompt`, text: q.prompt },
            { path: `${base}.rubric_criteria`, text: q.rubric_criteria },
            { path: `${base}.target_topic`, text: q.target_topic },
          );
          enumLeakEntries.push(
            { path: `${base}.prompt`, text: q.prompt, mode: 'prompt_copy' },
            { path: `${base}.rubric_criteria`, text: q.rubric_criteria, mode: 'vietnamese_copy' },
            { path: `${base}.target_topic`, text: q.target_topic, mode: 'vietnamese_copy' },
          );
          for (const [oIdx, opt] of (q.options ?? []).entries()) {
            allTextEntries.push({ path: `${base}.options.${oIdx}`, text: opt });
          }
        }
      }
    } else if ((input.questions?.length ?? 0) === 0) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: 'stage5_content',
        reason: 'invalid_stage5_content',
        message: 'Stage 5 module evaluation requires stage5_content or structured questions',
      });
    }
  }

  let parsedStage6: Stage6CompetencyReportContent | null = null;
  if (input.stage === 'stage_6_final_report') {
    if (input.stage6_content === undefined || input.stage6_content === null) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: 'stage6_content',
        reason: 'invalid_stage6_content',
        message: 'Stage 6 competency report requires structured stage6_content',
      });
    } else {
      const stage6Parse = stage6CompetencyReportContentSchema.safeParse(input.stage6_content);
      if (!stage6Parse.success) {
        const firstIssue = stage6Parse.error.issues[0];
        const subPath = firstIssue?.path.length ? `.${firstIssue.path.join('.')}` : '';
        accuracyIssues.push({
          axis: 'accuracy',
          path: `stage6_content${subPath}`,
          reason: 'invalid_stage6_content',
          message:
            firstIssue?.message ?? 'Stage 6 competency report content failed schema validation',
        });
      } else {
        parsedStage6 = stage6Parse.data;
        allTextEntries.push(
          { path: 'stage6_content.summary', text: parsedStage6.summary },
          {
            path: 'stage6_content.continuation_roadmap.recommended_track_title',
            text: parsedStage6.continuation_roadmap.recommended_track_title,
          },
        );
        enumLeakEntries.push(
          {
            path: 'stage6_content.summary',
            text: parsedStage6.summary,
            mode: 'vietnamese_copy',
          },
          {
            path: 'stage6_content.continuation_roadmap.recommended_track_title',
            text: parsedStage6.continuation_roadmap.recommended_track_title,
            mode: 'vietnamese_copy',
          },
        );
        for (const [idx, ach] of parsedStage6.key_achievements.entries()) {
          allTextEntries.push({ path: `stage6_content.key_achievements.${idx}`, text: ach });
          enumLeakEntries.push({
            path: `stage6_content.key_achievements.${idx}`,
            text: ach,
            mode: 'vietnamese_copy',
          });
        }
        for (const [idx, focus] of parsedStage6.remaining_focus.entries()) {
          allTextEntries.push({ path: `stage6_content.remaining_focus.${idx}`, text: focus });
          enumLeakEntries.push({
            path: `stage6_content.remaining_focus.${idx}`,
            text: focus,
            mode: 'vietnamese_copy',
          });
        }
        for (const [idx, ms] of parsedStage6.continuation_roadmap.next_milestones.entries()) {
          const path = `stage6_content.continuation_roadmap.next_milestones.${idx}.title`;
          allTextEntries.push({ path, text: ms.title });
          enumLeakEntries.push({ path, text: ms.title, mode: 'vietnamese_copy' });
        }
      }
    }
  }
  if (input.summary) {
    allTextEntries.push({ path: 'summary', text: input.summary });
  }
  for (const [idx, obj] of (input.learning_objectives ?? []).entries()) {
    allTextEntries.push({ path: `learning_objectives.${idx}`, text: obj });
  }
  for (const [idx, block] of (input.text_blocks ?? []).entries()) {
    const blockPath = block.path ?? `text_blocks.${idx}`;
    allTextEntries.push({ path: blockPath, text: block.text });
    if (input.stage === 'stage_1_roadmap') {
      enumLeakEntries.push({ path: blockPath, text: block.text, mode: 'vietnamese_copy' });
    }
  }

  const allLessons = [...(input.lessons ?? []), ...(input.module?.lessons ?? [])];
  for (const [idx, lesson] of allLessons.entries()) {
    const base = `lessons.${idx}`;
    allTextEntries.push(
      { path: `${base}.title`, text: lesson.title },
      { path: `${base}.warm_up`, text: lesson.warm_up },
      { path: `${base}.wrap_up`, text: lesson.wrap_up },
    );
    if (lesson.homework_hint) {
      allTextEntries.push({ path: `${base}.homework_hint`, text: lesson.homework_hint });
    }
    for (const [loIdx, lo] of lesson.learning_objectives.entries()) {
      allTextEntries.push({ path: `${base}.learning_objectives.${loIdx}`, text: lo });
    }
    for (const [taskIdx, task] of lesson.core_tasks.entries()) {
      allTextEntries.push({ path: `${base}.core_tasks.${taskIdx}`, text: task });
    }
  }

  if (input.module) {
    allTextEntries.push(
      { path: 'module.title', text: input.module.title },
      { path: 'module.summary', text: input.module.summary },
    );
    for (const [idx, lo] of input.module.learning_objectives.entries()) {
      allTextEntries.push({ path: `module.learning_objectives.${idx}`, text: lo });
    }
  }

  if (input.roadmap) {
    allTextEntries.push(
      { path: 'roadmap.title', text: input.roadmap.title },
      { path: 'roadmap.summary', text: input.roadmap.summary },
      { path: 'roadmap.disclaimer', text: input.roadmap.disclaimer },
    );
    if (input.stage === 'stage_1_roadmap') {
      enumLeakEntries.push(
        { path: 'roadmap.title', text: input.roadmap.title, mode: 'vietnamese_copy' },
        { path: 'roadmap.summary', text: input.roadmap.summary, mode: 'vietnamese_copy' },
      );
    }
    for (const [idx, ms] of input.roadmap.milestones.entries()) {
      allTextEntries.push(
        { path: `roadmap.milestones.${idx}.title`, text: ms.title },
        { path: `roadmap.milestones.${idx}.key_outcome`, text: ms.key_outcome },
      );
      if (input.stage === 'stage_1_roadmap') {
        enumLeakEntries.push(
          { path: `roadmap.milestones.${idx}.title`, text: ms.title, mode: 'vietnamese_copy' },
          {
            path: `roadmap.milestones.${idx}.key_outcome`,
            text: ms.key_outcome,
            mode: 'vietnamese_copy',
          },
        );
      }
    }
    for (const [idx, mo] of input.roadmap.module_outlines.entries()) {
      allTextEntries.push({ path: `roadmap.module_outlines.${idx}.title`, text: mo.title });
      if (input.stage === 'stage_1_roadmap') {
        enumLeakEntries.push({
          path: `roadmap.module_outlines.${idx}.title`,
          text: mo.title,
          mode: 'vietnamese_copy',
        });
      }
      for (const [loIdx, lo] of mo.learning_objectives.entries()) {
        allTextEntries.push({
          path: `roadmap.module_outlines.${idx}.learning_objectives.${loIdx}`,
          text: lo,
        });
        if (input.stage === 'stage_1_roadmap') {
          enumLeakEntries.push({
            path: `roadmap.module_outlines.${idx}.learning_objectives.${loIdx}`,
            text: lo,
            mode: 'vietnamese_copy',
          });
        }
      }
    }
  }

  for (const [idx, q] of (input.questions ?? []).entries()) {
    const qPath = `questions.${idx}`;
    allTextEntries.push({ path: `${qPath}.prompt`, text: q.prompt });
    if (q.passage) allTextEntries.push({ path: `${qPath}.passage`, text: q.passage });
    if (q.explanation) allTextEntries.push({ path: `${qPath}.explanation`, text: q.explanation });
    if (q.transcript) allTextEntries.push({ path: `${qPath}.transcript`, text: q.transcript });
    for (const [oIdx, opt] of q.options.entries()) {
      allTextEntries.push({ path: `${qPath}.options.${oIdx}`, text: opt.text });
    }
  }

  // ==================== AXIS 1: DIFFICULTY ====================
  if (envelope) {
    checkCefrDrift(
      input.target_cefr,
      envelope.target_cefr,
      envelope.allowed_min_cefr,
      envelope.allowed_max_cefr,
      'target_cefr',
      difficultyIssues,
    );
  }

  for (const [idx, block] of (input.text_blocks ?? []).entries()) {
    if (block.cefr_level) {
      checkCefrDrift(
        block.cefr_level,
        baselineCefr,
        allowedMinCefr,
        allowedMaxCefr,
        block.path ?? `text_blocks.${idx}.cefr_level`,
        difficultyIssues,
      );
    }
  }

  for (const [idx, lesson] of allLessons.entries()) {
    checkCefrDrift(
      lesson.target_cefr,
      baselineCefr,
      allowedMinCefr,
      allowedMaxCefr,
      `lessons.${idx}.target_cefr`,
      difficultyIssues,
    );
    if (lesson.duration_minutes < 5 || lesson.duration_minutes > 180) {
      difficultyIssues.push({
        axis: 'difficulty',
        path: `lessons.${idx}.duration_minutes`,
        reason: 'invalid_duration',
        message: 'Lesson duration must be between 5 and 180 minutes',
      });
    }
  }

  if (input.module) {
    checkCefrDrift(
      input.module.target_cefr,
      baselineCefr,
      allowedMinCefr,
      allowedMaxCefr,
      'module.target_cefr',
      difficultyIssues,
    );
  }

  if (input.roadmap) {
    const entryRank = CEFR_BAND_RANK[input.roadmap.entry_cefr];
    const targetRank = CEFR_BAND_RANK[input.roadmap.target_cefr];
    let prevRank = entryRank;
    for (const [idx, ms] of input.roadmap.milestones.entries()) {
      const rank = CEFR_BAND_RANK[ms.target_cefr];
      if (
        rank - prevRank > 1 ||
        rank < Math.max(1, entryRank - 1) ||
        rank > Math.min(6, targetRank + 1)
      ) {
        difficultyIssues.push({
          axis: 'difficulty',
          path: `roadmap.milestones.${idx}.target_cefr`,
          reason: 'cefr_drift',
          message: `Roadmap milestone ${ms.module_index} CEFR (${ms.target_cefr}) jumps more than 1 band`,
        });
      }
      prevRank = rank;
    }
  }

  for (const [idx, item] of (input.retrieved_items ?? []).entries()) {
    checkCefrDrift(
      item.cefr_level,
      baselineCefr,
      allowedMinCefr,
      allowedMaxCefr,
      `retrieved_items.${idx}.cefr_level`,
      difficultyIssues,
    );
  }

  for (const [idx, q] of (input.questions ?? []).entries()) {
    if (q.cefr_level && q.cefr_level in CEFR_BAND_RANK) {
      checkCefrDrift(
        q.cefr_level as CefrBand,
        baselineCefr,
        allowedMinCefr,
        allowedMaxCefr,
        `questions.${idx}.cefr_level`,
        difficultyIssues,
      );
    }
  }

  if (parsedStage3) {
    checkCefrDrift(
      parsedStage3.target_cefr,
      baselineCefr,
      allowedMinCefr,
      allowedMaxCefr,
      'stage3_content.target_cefr',
      difficultyIssues,
    );
    for (const [idx, drill] of parsedStage3.practice_drills.entries()) {
      checkCefrDrift(
        drill.cefr_level,
        baselineCefr,
        allowedMinCefr,
        allowedMaxCefr,
        `stage3_content.practice_drills.${idx}.cefr_level`,
        difficultyIssues,
      );
    }
    const segmentMinutes =
      parsedStage3.warm_up.minutes +
      parsedStage3.core_tasks.reduce((sum, task) => sum + task.minutes, 0) +
      parsedStage3.wrap_up.minutes;
    if (segmentMinutes > Math.round(parsedStage3.duration_minutes * 1.5)) {
      difficultyIssues.push({
        axis: 'difficulty',
        path: 'stage3_content.duration_minutes',
        reason: 'invalid_duration',
        message: `Stage 3 segment minutes (${segmentMinutes}) significantly exceed lesson duration (${parsedStage3.duration_minutes})`,
      });
    }
  }

  if (parsedStage4) {
    checkCefrDrift(
      parsedStage4.target_cefr,
      baselineCefr,
      allowedMinCefr,
      allowedMaxCefr,
      'stage4_content.target_cefr',
      difficultyIssues,
    );
    for (const [idx, drill] of parsedStage4.drills.entries()) {
      checkCefrDrift(
        drill.cefr_level,
        baselineCefr,
        allowedMinCefr,
        allowedMaxCefr,
        `stage4_content.drills.${idx}.cefr_level`,
        difficultyIssues,
      );
    }
  }

  if (parsedStage5) {
    checkCefrDrift(
      parsedStage5.target_cefr,
      baselineCefr,
      allowedMinCefr,
      allowedMaxCefr,
      'stage5_content.target_cefr',
      difficultyIssues,
    );
    for (const [idx, q] of parsedStage5.questions.entries()) {
      checkCefrDrift(
        q.cefr_level,
        baselineCefr,
        allowedMinCefr,
        allowedMaxCefr,
        `stage5_content.questions.${idx}.cefr_level`,
        difficultyIssues,
      );
    }
  }

  if (parsedStage6) {
    const exitRank = CEFR_BAND_RANK[parsedStage6.exit_cefr];
    const nextRank = CEFR_BAND_RANK[parsedStage6.continuation_roadmap.next_target_cefr];
    if (nextRank < exitRank || nextRank - exitRank > 1) {
      difficultyIssues.push({
        axis: 'difficulty',
        path: 'stage6_content.continuation_roadmap.next_target_cefr',
        reason: 'cefr_drift',
        message: `Continuation target CEFR (${parsedStage6.continuation_roadmap.next_target_cefr}) must be within +0..+1 band of exit CEFR (${parsedStage6.exit_cefr})`,
      });
    }
    let prevRank = exitRank;
    for (const [idx, ms] of parsedStage6.continuation_roadmap.next_milestones.entries()) {
      const rank = CEFR_BAND_RANK[ms.target_cefr];
      if (rank - prevRank > 1 || rank < exitRank || rank > Math.min(6, nextRank + 1)) {
        difficultyIssues.push({
          axis: 'difficulty',
          path: `stage6_content.continuation_roadmap.next_milestones.${idx}.target_cefr`,
          reason: 'cefr_drift',
          message: `Continuation milestone ${ms.module_index} CEFR (${ms.target_cefr}) jumps more than 1 band`,
        });
      }
      prevRank = rank;
    }
  }

  for (const entry of allTextEntries) {
    if (isPlaceholderOrCorrupted(entry.text)) {
      difficultyIssues.push({
        axis: 'difficulty',
        path: entry.path,
        reason: 'low_quality_text',
        message: `Field "${entry.path}" contains placeholder or corrupted copy`,
      });
    }
  }

  difficultyNotes.push(
    `Stage ${input.stage} · ${input.package_type} · CEFR ${input.target_cefr}` +
      (envelope ? ` (khung chuẩn ${envelope.allowed_min_cefr}–${envelope.allowed_max_cefr})` : ''),
  );

  // ==================== AXIS 2: ACCURACY ====================
  if (input.title.trim().length < 3) {
    accuracyIssues.push({
      axis: 'accuracy',
      path: 'title',
      reason: 'empty_title',
      message: 'Artifact title must be at least 3 characters',
    });
  }

  for (const entry of allTextEntries) {
    if (hasForbiddenPromptOrScriptMarkup(entry.text)) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: entry.path,
        reason: 'prompt_injection',
        message: `Prompt injection or forbidden script markup detected in "${entry.path}"`,
      });
    }
    if (HALLUCINATED_URL_RE.test(entry.text)) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: entry.path,
        reason: 'hallucinated_url',
        message: `Placeholder or non-public URL detected in "${entry.path}"`,
      });
    }
  }

  for (const entry of enumLeakEntries) {
    if (hasEnglishEnumLeak(entry.text, entry.mode)) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: entry.path,
        reason: 'english_enum_leak',
        message: `Raw English/internal enum token leaked into learner-facing copy at "${entry.path}"`,
      });
    }
  }

  if (parsedStage4) {
    const groundedCount = parsedStage4.drills.filter((drill) =>
      isDrillGroundedInErrorFocus(drill, parsedStage4.error_focus),
    ).length;
    if (groundedCount === 0) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: 'stage4_content.drills',
        reason: 'ungrounded_remedial_drill',
        message: 'At least one Stage 4 remedial drill must be grounded in error_focus patterns',
      });
    }
  }

  if (parsedStage5) {
    const seenIds = new Set<string>();
    for (const [idx, q] of parsedStage5.questions.entries()) {
      const base = `stage5_content.questions.${idx}`;
      if (seenIds.has(q.id)) {
        accuracyIssues.push({
          axis: 'accuracy',
          path: `${base}.id`,
          reason: 'duplicate_question',
          message: `Duplicate Stage 5 question id "${q.id}"`,
        });
      }
      seenIds.add(q.id);

      if (q.question_kind === 'mcq') {
        const opts = q.options ?? [];
        const uniqueOpts = new Set(opts.map((o) => o.trim().toLowerCase()));
        if (opts.length < 2 || uniqueOpts.size !== opts.length) {
          accuracyIssues.push({
            axis: 'accuracy',
            path: `${base}.options`,
            reason: 'invalid_mcq_options',
            message: 'Stage 5 MCQ questions require at least 2 distinct options',
          });
        }
        if (
          typeof q.correct_option_index !== 'number' ||
          !Number.isInteger(q.correct_option_index) ||
          q.correct_option_index < 0 ||
          q.correct_option_index >= opts.length
        ) {
          accuracyIssues.push({
            axis: 'accuracy',
            path: `${base}.correct_option_index`,
            reason: 'invalid_correct_option_index',
            message: 'Stage 5 MCQ correct_option_index must point to a valid option index',
          });
        }
      }
    }
  }

  if (parsedStage6) {
    const expectedGain =
      CEFR_BAND_RANK[parsedStage6.exit_cefr] - CEFR_BAND_RANK[parsedStage6.entry_cefr];
    if (parsedStage6.cefr_gain_steps !== expectedGain) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: 'stage6_content.cefr_gain_steps',
        reason: 'inconsistent_cefr_gain',
        message: `cefr_gain_steps (${parsedStage6.cefr_gain_steps}) does not match exit_cefr - entry_cefr (${expectedGain})`,
      });
    }
    for (const skill of SKILLS) {
      const sd = parsedStage6.skill_deltas[skill];
      const entryScore = parsedStage6.entry_skill_scores[skill];
      const exitScore = parsedStage6.exit_skill_scores[skill];
      if (
        Math.abs(sd.entry - entryScore) > 0.01 ||
        Math.abs(sd.exit - exitScore) > 0.01 ||
        Math.abs(sd.delta - (sd.exit - sd.entry)) > 0.01
      ) {
        accuracyIssues.push({
          axis: 'accuracy',
          path: `stage6_content.skill_deltas.${skill}`,
          reason: 'inconsistent_skill_delta',
          message: `Skill delta for "${skill}" must equal exit - entry and match entry/exit skill scores`,
        });
      }
    }
  }

  const normalizeObjectives = (items: readonly string[] | undefined): string[] =>
    (items ?? []).map((item) => item.trim()).filter((item) => item.length > 0);

  const topObjectives = normalizeObjectives(input.learning_objectives);
  const moduleObjectives = normalizeObjectives(input.module?.learning_objectives);
  const lessonObjectives = allLessons.flatMap((l) => normalizeObjectives(l.learning_objectives));
  const roadmapObjectives = (input.roadmap?.module_outlines ?? []).flatMap((m) =>
    normalizeObjectives(m.learning_objectives),
  );

  if (input.learning_objectives !== undefined && topObjectives.length === 0) {
    accuracyIssues.push({
      axis: 'accuracy',
      path: 'learning_objectives',
      reason: 'empty_learning_objectives',
      message: 'Learning objectives list must contain at least one non-empty objective',
    });
  }
  if (input.module && moduleObjectives.length === 0) {
    accuracyIssues.push({
      axis: 'accuracy',
      path: 'module.learning_objectives',
      reason: 'empty_learning_objectives',
      message: 'Module curriculum must include at least one learning objective',
    });
  }
  for (const [idx, lesson] of allLessons.entries()) {
    if (normalizeObjectives(lesson.learning_objectives).length === 0) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: `lessons.${idx}.learning_objectives`,
        reason: 'empty_learning_objectives',
        message: 'Each lesson outline must include at least one learning objective',
      });
    }
  }
  if (input.roadmap) {
    if (input.roadmap.module_outlines.length === 0) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: 'roadmap.module_outlines',
        reason: 'empty_learning_objectives',
        message: 'Roadmap must contain at least one module outline with learning objectives',
      });
    }
    for (const [idx, outline] of input.roadmap.module_outlines.entries()) {
      if (normalizeObjectives(outline.learning_objectives).length === 0) {
        accuracyIssues.push({
          axis: 'accuracy',
          path: `roadmap.module_outlines.${idx}.learning_objectives`,
          reason: 'empty_learning_objectives',
          message: 'Each roadmap module outline must define learning objectives',
        });
      }
    }
  }

  const stage3Objectives = normalizeObjectives(parsedStage3?.objectives);
  const stage4ObjectiveCount = parsedStage4 ? parsedStage4.error_focus.length : 0;
  const stage5ObjectiveCount = parsedStage5 ? parsedStage5.questions.length : 0;
  const stage6ObjectiveCount = parsedStage6 ? parsedStage6.key_achievements.length : 0;

  const totalEffectiveObjectives =
    topObjectives.length +
    moduleObjectives.length +
    lessonObjectives.length +
    roadmapObjectives.length +
    stage3Objectives.length +
    stage4ObjectiveCount +
    stage5ObjectiveCount +
    stage6ObjectiveCount;
  if (
    input.require_objectives !== false &&
    totalEffectiveObjectives === 0 &&
    input.learning_objectives === undefined &&
    input.stage !== 'stage_4_remedial' &&
    input.stage !== 'stage_5_module_eval' &&
    input.stage !== 'stage_6_final_report'
  ) {
    accuracyIssues.push({
      axis: 'accuracy',
      path: 'learning_objectives',
      reason: 'empty_learning_objectives',
      message: 'PCE artifact must declare at least one learning objective',
    });
  }

  const attachments = input.attachments ?? [];
  const seenQuestionFingerprints = new Set<string>();
  for (const [idx, q] of (input.questions ?? []).entries()) {
    const qPath = `questions.${idx}`;
    if (q.skill === 'listening' && !hasVerifiedAudioForQuestion(q, attachments)) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: `${qPath}.skill`,
        reason: 'missing_audio',
        message: 'Listening questions require a separately verified audio asset',
      });
    }

    const answer = normalizeAnswerToken(q.correct_answer);
    const keys = q.options.map((opt) => normalizeAnswerToken(opt.key));
    const uniqueKeys = new Set(keys);
    const texts = q.options.map((opt) => opt.text.trim().toLowerCase());
    const uniqueTexts = new Set(texts);

    const validChoiceStructure =
      (q.question_type === 'mcq' &&
        keys.length >= 2 &&
        uniqueKeys.size === keys.length &&
        keys.every(Boolean) &&
        uniqueTexts.size === texts.length &&
        texts.every(Boolean) &&
        uniqueKeys.has(answer)) ||
      (q.question_type === 'true_false' &&
        keys.length === 2 &&
        uniqueKeys.has('true') &&
        uniqueKeys.has('false') &&
        uniqueKeys.has(answer)) ||
      (q.question_type === 'short_answer' && keys.length === 0 && Boolean(answer)) ||
      (q.question_type === 'essay' && keys.length === 0 && q.correct_answer == null);

    if (!validChoiceStructure) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: `${qPath}.correct_answer`,
        reason: q.question_type !== 'essay' && !answer ? 'missing_answer' : 'invalid_answer',
        message: 'Question answer key and choices must match the question type',
      });
    }

    const fp = `${q.skill}|${q.question_type}|${(q.passage ?? '').trim().toLowerCase()}|${q.prompt.trim().toLowerCase()}|${texts.join('|')}`;
    if (seenQuestionFingerprints.has(fp)) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: `${qPath}.prompt`,
        reason: 'duplicate_question',
        message: 'Duplicate question detected inside PCE package',
      });
    } else {
      seenQuestionFingerprints.add(fp);
    }
  }

  accuracyNotes.push(
    `${totalEffectiveObjectives} mục tiêu học tập · ${(input.questions ?? []).length} câu hỏi kiểm tra`,
  );

  // ==================== AXIS 3: COPYRIGHT ====================
  let verifiedRetrievedCount = 0;
  for (const [idx, item] of (input.retrieved_items ?? []).entries()) {
    const itemPath = `retrieved_items.${idx}`;
    if (item.review_status !== 'verified') {
      copyrightIssues.push({
        axis: 'copyright',
        path: `${itemPath}.review_status`,
        reason: 'unverified_source',
        message: `Retrieved content "${item.title}" has non-verified status "${item.review_status}"`,
      });
    }
    const normalizedLic = normalizeApprovedLicense(item.license);
    if (!normalizedLic) {
      copyrightIssues.push({
        axis: 'copyright',
        path: `${itemPath}.license`,
        reason: 'unapproved_license',
        message: `License "${item.license}" is not in approved allowlist (${APPROVED_OPEN_LICENSES.join(', ')})`,
      });
    } else if (item.review_status === 'verified') {
      verifiedRetrievedCount += 1;
    }
    if (COPYRIGHT_LEAK_RE.test(item.title)) {
      copyrightIssues.push({
        axis: 'copyright',
        path: `${itemPath}.title`,
        reason: 'copyright_violation',
        message: 'Retrieved item title contains restricted third-party copyright marker',
      });
    }
  }

  for (const [idx, source] of (input.sources ?? []).entries()) {
    const sPath = `sources.${idx}`;
    const sourceText = `${source.publisher ?? ''} ${source.title ?? ''} ${source.usage ?? ''}`;
    if (hasForbiddenPromptOrScriptMarkup(sourceText)) {
      accuracyIssues.push({
        axis: 'accuracy',
        path: sPath,
        reason: 'prompt_injection',
        message: 'Prompt injection or forbidden markup detected in source citation',
      });
    }
    if (COPYRIGHT_LEAK_RE.test(sourceText)) {
      copyrightIssues.push({
        axis: 'copyright',
        path: `${sPath}.usage`,
        reason: 'copyright_violation',
        message: 'Detected disallowed third-party copyrighted exam markers in source citation',
      });
    }
    if (Boolean(source.url) !== Boolean(source.rights_url)) {
      copyrightIssues.push({
        axis: 'copyright',
        path: `${sPath}.rights_url`,
        reason: 'missing_rights_url',
        message: 'External sources require both source URL and rights reference URL',
      });
    }
    if (source.url && !isSafeOutboundHttpsUrl(source.url)) {
      copyrightIssues.push({
        axis: 'copyright',
        path: `${sPath}.url`,
        reason: 'invalid_source_url',
        message: 'Source URL must be a safe public HTTPS URL',
      });
    }
    if (source.rights_url && !isSafeOutboundHttpsUrl(source.rights_url)) {
      copyrightIssues.push({
        axis: 'copyright',
        path: `${sPath}.rights_url`,
        reason: 'invalid_rights_url',
        message: 'Rights reference URL must be a safe public HTTPS URL',
      });
    }
    if (source.license) {
      const normalized = normalizeApprovedLicense(source.license);
      if (!normalized) {
        copyrightIssues.push({
          axis: 'copyright',
          path: `${sPath}.license`,
          reason: 'unapproved_license',
          message: `Source license "${source.license}" is not in the approved open/internal license allowlist`,
        });
      } else if (source.url && normalized === 'FluentDuo-Internal') {
        copyrightIssues.push({
          axis: 'copyright',
          path: `${sPath}.license`,
          reason: 'unapproved_license',
          message: 'External URL sources cannot declare FluentDuo-Internal license',
        });
      }
    } else if (source.url) {
      copyrightIssues.push({
        axis: 'copyright',
        path: `${sPath}.license`,
        reason: 'unapproved_license',
        message: 'External source citation must declare an approved open license',
      });
    }
  }

  for (const entry of allTextEntries) {
    if (COPYRIGHT_LEAK_RE.test(entry.text)) {
      copyrightIssues.push({
        axis: 'copyright',
        path: entry.path,
        reason: 'copyright_violation',
        message: `Restricted third-party copyright leak marker detected in "${entry.path}"`,
      });
    }
  }

  copyrightNotes.push(
    `Allowlist ${APPROVED_OPEN_LICENSES.length} giấy phép chuẩn · ${verifiedRetrievedCount} học liệu R2/ngân hàng xác thực`,
  );

  // ==================== AXIS 4: RUBRIC ====================
  const hasPackageRubric = Boolean(input.rubric);
  if (input.rubric) {
    validateStructuredRubric(input.rubric, 'rubric', rubricIssues);
  }
  if (input.module?.rubric) {
    validateStructuredRubric(input.module.rubric, 'module.rubric', rubricIssues);
  }

  const questions = input.questions ?? [];
  let productiveCount = 0;
  let rubricCoveredProductive = 0;
  for (const [idx, q] of questions.entries()) {
    const qPath = `questions.${idx}`;
    if (q.rubric) {
      validateStructuredRubric(q.rubric, `${qPath}.rubric`, rubricIssues);
    }
    const isProductive =
      q.question_type === 'essay' || q.skill === 'speaking' || q.skill === 'writing';
    if (isProductive) {
      productiveCount += 1;
      if (q.rubric || hasPackageRubric) {
        rubricCoveredProductive += 1;
      } else if (
        q.question_type === 'essay' ||
        input.package_type === 'practice' ||
        input.package_type === 'assessment'
      ) {
        rubricIssues.push({
          axis: 'rubric',
          path: `${qPath}.rubric`,
          reason: 'missing_rubric',
          message:
            'Productive/essay practice or assessment items require a structured grading rubric',
        });
      }
    }
  }

  if (parsedStage5) {
    for (const [idx, q] of parsedStage5.questions.entries()) {
      const criteria = q.rubric_criteria.trim();
      if (!criteria) {
        rubricIssues.push({
          axis: 'rubric',
          path: `stage5_content.questions.${idx}.rubric_criteria`,
          reason: 'missing_rubric',
          message: 'Stage 5 evaluation question must include non-empty rubric_criteria',
        });
      } else if (isPlaceholderOrCorrupted(criteria)) {
        rubricIssues.push({
          axis: 'rubric',
          path: `stage5_content.questions.${idx}.rubric_criteria`,
          reason: 'invalid_rubric',
          message: 'Stage 5 rubric_criteria contains placeholder or corrupted copy',
        });
      }
    }
  }

  const stage5HasQuestionRubrics =
    parsedStage5 !== null &&
    parsedStage5.questions.length > 0 &&
    parsedStage5.questions.every((q) => q.rubric_criteria.trim().length > 0);

  const requiresRubricByType =
    input.package_type === 'practice' ||
    input.package_type === 'assessment' ||
    input.stage === 'stage_4_remedial' ||
    input.require_rubric === true;
  if (requiresRubricByType) {
    if (input.require_rubric === true && !hasPackageRubric) {
      rubricIssues.push({
        axis: 'rubric',
        path: 'rubric',
        reason: 'missing_rubric',
        message: 'A structured grading rubric is required for this PCE artifact',
      });
    } else if (questions.length === 0 && !hasPackageRubric && !stage5HasQuestionRubrics) {
      rubricIssues.push({
        axis: 'rubric',
        path: 'rubric',
        reason: 'missing_rubric',
        message: `${input.package_type} packages require a structured grading rubric`,
      });
    }
  }

  rubricNotes.push(
    hasPackageRubric
      ? 'Có rubric chấm điểm cấu trúc ở cấp gói học liệu'
      : productiveCount > 0
        ? `${rubricCoveredProductive}/${productiveCount} mục sản sinh có rubric cấu trúc`
        : 'Không yêu cầu rubric tự luận cho loại tài liệu này',
  );

  const buildAxis = (
    issues: ContentValidationIssue[],
    notes: string[],
  ): ContentValidationAxisResult => ({
    passed: issues.length === 0,
    score: issues.length === 0 ? 100 : Math.max(0, 100 - issues.length * 25),
    notes,
    issues,
  });

  const axes = {
    difficulty: buildAxis(difficultyIssues, difficultyNotes),
    accuracy: buildAxis(accuracyIssues, accuracyNotes),
    copyright: buildAxis(copyrightIssues, copyrightNotes),
    rubric: buildAxis(rubricIssues, rubricNotes),
  };

  const issues = [...difficultyIssues, ...accuracyIssues, ...copyrightIssues, ...rubricIssues];

  return {
    passed: issues.length === 0,
    validated_at: input.nowIso ?? new Date().toISOString(),
    axes,
    issues,
  };
}
