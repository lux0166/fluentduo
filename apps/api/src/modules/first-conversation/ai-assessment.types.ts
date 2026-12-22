import { z } from 'zod';

export const AI_PLACEMENT_V1_BLUEPRINT_ID = 'ai-placement-v1' as const;
export const AI_PLACEMENT_V2_BLUEPRINT_ID = 'ai-placement-v2' as const;
export const AI_PLACEMENT_BLUEPRINT_ID = AI_PLACEMENT_V2_BLUEPRINT_ID;
export const AI_PLACEMENT_BLUEPRINT_IDS = [
  AI_PLACEMENT_V1_BLUEPRINT_ID,
  AI_PLACEMENT_V2_BLUEPRINT_ID,
] as const;

export const AI_PLACEMENT_V1_RECOMMENDED_MINUTES = 10;
export const AI_PLACEMENT_RECOMMENDED_MINUTES = 25;

export const aiPlacementVersionSchema = z.enum(AI_PLACEMENT_BLUEPRINT_IDS);
export type AiPlacementVersion = z.infer<typeof aiPlacementVersionSchema>;

export function isAiPlacementBlueprint(
  blueprint: string | null | undefined,
): blueprint is AiPlacementVersion {
  return blueprint === AI_PLACEMENT_V1_BLUEPRINT_ID || blueprint === AI_PLACEMENT_V2_BLUEPRINT_ID;
}

export const aiV2SectionKeySchema = z.enum([
  'grammar_vocab',
  'cloze',
  'reading_single',
  'reading_double',
  'pragmatics',
]);
export type AiV2SectionKey = z.infer<typeof aiV2SectionKeySchema>;

export const aiSectionKeySchema = z.enum([
  'grammar_vocab',
  'cloze',
  'reading_single',
  'reading_double',
  'pragmatics',
  'reading',
]);
export type AiSectionKey = z.infer<typeof aiSectionKeySchema>;

export const aiCefrLevelSchema = z.enum(['A1', 'A2', 'B1', 'B2', 'C1']);
export type AiCefrLevel = z.infer<typeof aiCefrLevelSchema>;

export const aiOptionKeySchema = z.enum(['a', 'b', 'c', 'd']);
export type AiOptionKey = z.infer<typeof aiOptionKeySchema>;

export const aiQuestionIdPattern = /^q(?:[1-9]|[12][0-9]|30)$/;
export const aiQuestionIdSchema = z.string().regex(aiQuestionIdPattern);

export const aiPassageKindSchema = z.enum(['cloze', 'single', 'double_a', 'double_b']);
export type AiPassageKind = z.infer<typeof aiPassageKindSchema>;

export const aiPassageIdPattern = /^[a-z0-9_-]{2,40}$/;
export const aiPassageIdSchema = z.string().regex(aiPassageIdPattern);

export const aiWritingTaskIdSchema = z.enum(['task1', 'task2']);
export type AiWritingTaskId = z.infer<typeof aiWritingTaskIdSchema>;

export const aiResponsesSchema = z.record(z.string(), aiOptionKeySchema).refine(
  (value) => {
    const keys = Object.keys(value);
    return keys.length <= 30 && keys.every((key) => aiQuestionIdPattern.test(key));
  },
  { message: 'Invalid AI placement responses' },
);

export const aiFlaggedSchema = z.array(aiQuestionIdSchema).max(30);

export const aiWritingDraftsSchema = z.strictObject({
  task1: z.string().max(4000).optional(),
  task2: z.string().max(4000).optional(),
});
export type AiWritingDrafts = z.infer<typeof aiWritingDraftsSchema>;

export const aiWritingDraftsViewSchema = z.strictObject({
  task1: z.string(),
  task2: z.string(),
});
export type AiWritingDraftsView = z.infer<typeof aiWritingDraftsViewSchema>;

export const aiExamQuestionSnapshotSchema = z.strictObject({
  id: aiQuestionIdSchema,
  section: aiSectionKeySchema,
  cefr: aiCefrLevelSchema,
  subskill: z.string().trim().min(2).max(60),
  passage_id: aiPassageIdSchema.optional(),
  context_line: z.string().trim().min(1).max(360).optional(),
  prompt: z.string().trim().min(4).max(450),
  options: z.strictObject({
    a: z.string().trim().min(1).max(240),
    b: z.string().trim().min(1).max(240),
    c: z.string().trim().min(1).max(240),
    d: z.string().trim().min(1).max(240),
  }),
  correct_answer: aiOptionKeySchema,
  explanation_vi: z.string().trim().min(6).max(450),
});
export type AiExamQuestionSnapshot = z.infer<typeof aiExamQuestionSnapshotSchema>;

export const aiPassageSnapshotSchema = z.strictObject({
  id: aiPassageIdSchema,
  kind: aiPassageKindSchema,
  group_key: z.string().trim().min(2).max(40).optional(),
  label: z.string().trim().min(2).max(120),
  heading: z.string().trim().min(4).max(200),
  body: z.string().trim().min(60).max(2600),
  translation_vi: z.string().trim().min(30).max(3200),
});
export type AiPassageSnapshot = z.infer<typeof aiPassageSnapshotSchema>;

export const aiReadingPassageSnapshotSchema = z.strictObject({
  label: z.string().trim().min(2).max(120),
  heading: z.string().trim().min(4).max(200),
  body: z.string().trim().min(60).max(2600),
  translation_vi: z.string().trim().min(30).max(3200),
});
export type AiReadingPassageSnapshot = z.infer<typeof aiReadingPassageSnapshotSchema>;

export const aiWritingTaskSnapshotSchema = z.strictObject({
  id: aiWritingTaskIdSchema.optional(),
  weight: z.number().min(0.1).max(1).optional(),
  title_vi: z.string().trim().min(4).max(180),
  scenario_context_vi: z.string().trim().min(10).max(500),
  prompt_en: z.string().trim().min(15).max(600),
  instruction_vi: z.string().trim().min(10).max(450),
  min_words: z.number().int().min(15).max(200),
  max_words: z.number().int().min(40).max(400),
  rubric_focus: z.array(z.string().trim().min(3).max(160)).min(2).max(4),
});
export type AiWritingTaskSnapshot = z.infer<typeof aiWritingTaskSnapshotSchema>;

export const aiWritingTaskItemSchema = z.strictObject({
  id: aiWritingTaskIdSchema,
  weight: z.number().min(0.1).max(1),
  title_vi: z.string().trim().min(4).max(180),
  scenario_context_vi: z.string().trim().min(10).max(500),
  prompt_en: z.string().trim().min(15).max(600),
  instruction_vi: z.string().trim().min(10).max(450),
  min_words: z.number().int().min(15).max(200),
  max_words: z.number().int().min(40).max(400),
  rubric_focus: z.array(z.string().trim().min(3).max(160)).min(2).max(4),
});
export type AiWritingTaskItem = z.infer<typeof aiWritingTaskItemSchema>;

export const aiExamSnapshotV1Schema = z.strictObject({
  version: z.literal(AI_PLACEMENT_V1_BLUEPRINT_ID),
  generation_id: z.string().uuid(),
  generated_at: z.string().min(10).max(64),
  provenance: z.enum(['ai_live', 'fixture']),
  provider: z.string().trim().min(1).max(80),
  model: z.string().trim().min(1).max(140),
  theme_key: z.string().trim().min(3).max(160),
  theme_label: z.string().trim().min(4).max(180),
  target_goal: z.string().trim().min(2).max(60),
  prompt_fingerprint: z.string().trim().min(16).max(128),
  reading_passage: aiReadingPassageSnapshotSchema,
  questions: z.array(aiExamQuestionSnapshotSchema).length(10),
  writing_task: aiWritingTaskSnapshotSchema,
  speaking_prompt: z.string().trim().min(15).max(450),
});
export type AiExamSnapshotV1 = z.infer<typeof aiExamSnapshotV1Schema>;

export const aiExamSnapshotV2Schema = z.strictObject({
  version: z.literal(AI_PLACEMENT_V2_BLUEPRINT_ID),
  generation_id: z.string().uuid(),
  generated_at: z.string().min(10).max(64),
  provenance: z.enum(['ai_live', 'fixture', 'bank']),
  provider: z.string().trim().min(1).max(80),
  model: z.string().trim().min(1).max(140),
  theme_key: z.string().trim().min(3).max(160),
  theme_label: z.string().trim().min(4).max(180),
  target_goal: z.string().trim().min(2).max(60),
  prompt_fingerprint: z.string().trim().min(16).max(128),
  passages: z.array(aiPassageSnapshotSchema).length(6),
  reading_passage: aiReadingPassageSnapshotSchema,
  questions: z.array(aiExamQuestionSnapshotSchema).length(30),
  writing_tasks: z.array(aiWritingTaskItemSchema).length(2),
  writing_task: aiWritingTaskSnapshotSchema,
  speaking_prompt: z.string().trim().min(15).max(450),
});
export type AiExamSnapshotV2 = z.infer<typeof aiExamSnapshotV2Schema>;

export const aiExamSnapshotSchema = z.discriminatedUnion('version', [
  aiExamSnapshotV1Schema,
  aiExamSnapshotV2Schema,
]);
export type AiExamSnapshot = z.infer<typeof aiExamSnapshotSchema>;

export const aiQuestionOptionViewSchema = z.strictObject({
  key: aiOptionKeySchema,
  text: z.string(),
});

export const aiQuestionReviewViewSchema = z.strictObject({
  user_answer: aiOptionKeySchema.nullable(),
  correct_answer: aiOptionKeySchema,
  is_correct: z.boolean(),
  explanation_vi: z.string(),
});

export const aiQuestionViewSchema = z.strictObject({
  id: aiQuestionIdSchema,
  order_index: z.number().int().min(1).max(30),
  section: aiSectionKeySchema,
  cefr: aiCefrLevelSchema,
  passage_id: z.string().optional(),
  context_line: z.string().optional(),
  prompt: z.string(),
  options: z.array(aiQuestionOptionViewSchema),
  review: aiQuestionReviewViewSchema.optional(),
});

export const aiPassageViewSchema = z.strictObject({
  id: z.string(),
  kind: aiPassageKindSchema,
  group_key: z.string().optional(),
  label: z.string(),
  heading: z.string(),
  body: z.string(),
  translation_vi: z.string().optional(),
});
export type AiPassageView = z.infer<typeof aiPassageViewSchema>;

export const aiReadingPassageViewSchema = z.strictObject({
  label: z.string(),
  heading: z.string(),
  body: z.string(),
  translation_vi: z.string().optional(),
});

export const aiExamViewSchema = z.strictObject({
  version: aiPlacementVersionSchema,
  generation_id: z.string(),
  generated_at: z.string(),
  provenance: z.enum(['ai_live', 'fixture', 'bank']),
  model: z.string(),
  theme_label: z.string(),
  recommended_minutes: z.number().int().min(1),
  total_questions: z.number().int().min(1),
  passages: z.array(aiPassageViewSchema),
  reading_passage: aiReadingPassageViewSchema,
  questions: z.array(aiQuestionViewSchema),
  writing_tasks: z.array(aiWritingTaskItemSchema),
  writing_task: aiWritingTaskSnapshotSchema,
});
export type AiExamView = z.infer<typeof aiExamViewSchema>;

export const aiWritingCorrectionSchema = z.strictObject({
  task_id: aiWritingTaskIdSchema.optional(),
  original: z.string().trim().min(1).max(240),
  improved: z.string().trim().min(1).max(260),
  reason_vi: z.string().trim().min(4).max(300),
});
export type AiWritingCorrection = z.infer<typeof aiWritingCorrectionSchema>;

export const aiWritingCriterionSchema = z.strictObject({
  score: z.number().int().min(0).max(100),
  note_vi: z.string().trim().min(4).max(240),
});

export const aiWritingCriteriaSetSchema = z.strictObject({
  task_achievement: aiWritingCriterionSchema,
  coherence: aiWritingCriterionSchema,
  lexical_resource: aiWritingCriterionSchema,
  grammar_accuracy: aiWritingCriterionSchema,
});
export type AiWritingCriteriaSet = z.infer<typeof aiWritingCriteriaSetSchema>;

export const aiWritingTaskEvaluationSchema = z.strictObject({
  task_id: aiWritingTaskIdSchema,
  title_vi: z.string().trim().min(2).max(180),
  weight: z.number().min(0.1).max(1),
  status: z.enum(['scored', 'insufficient', 'not_attempted', 'pending_ai_retry']),
  word_count: z.number().int().min(0).max(2000),
  score: z.number().int().min(0).max(100).nullable(),
  cefr: aiCefrLevelSchema.nullable(),
  criteria: aiWritingCriteriaSetSchema.nullable(),
  feedback_vi: z.string().trim().min(4).max(600),
});
export type AiWritingTaskEvaluation = z.infer<typeof aiWritingTaskEvaluationSchema>;

export const aiWritingEvaluationSchema = z.strictObject({
  status: z.enum(['scored', 'insufficient', 'not_attempted', 'pending_ai_retry']),
  word_count: z.number().int().min(0).max(4000),
  score: z.number().int().min(0).max(100).nullable(),
  cefr: aiCefrLevelSchema.nullable(),
  criteria: aiWritingCriteriaSetSchema.nullable(),
  tasks: z.array(aiWritingTaskEvaluationSchema).max(2).optional(),
  corrections: z.array(aiWritingCorrectionSchema).max(6),
  feedback_vi: z.string().trim().min(4).max(800),
});
export type AiWritingEvaluation = z.infer<typeof aiWritingEvaluationSchema>;

export const aiSectionDiagnosticSchema = z.strictObject({
  section: aiSectionKeySchema,
  label: z.string(),
  correct: z.number().int().min(0).max(30),
  total: z.number().int().min(0).max(30),
  percent: z.number().int().min(0).max(100),
});

export const aiCefrDiagnosticSchema = z.strictObject({
  band: z.enum(['A1_A2', 'B1', 'B2', 'C1']),
  correct: z.number().int().min(0).max(30),
  total: z.number().int().min(0).max(30),
  percent: z.number().int().min(0).max(100),
});

export const aiEvaluationResultSchema = z.strictObject({
  version: aiPlacementVersionSchema,
  provenance: z.enum(['ai_live', 'fixture', 'objective_only_fallback']),
  provider: z.string(),
  model: z.string(),
  graded_at: z.string(),
  generation_id: z.string(),
  theme_label: z.string(),
  elapsed_seconds: z.number().int().min(0).max(7200),
  total_correct: z.number().int().min(0).max(30),
  total_questions: z.number().int().min(1).max(30),
  total_percent: z.number().int().min(0).max(100),
  section_breakdown: z.array(aiSectionDiagnosticSchema),
  cefr_breakdown: z.array(aiCefrDiagnosticSchema),
  writing: aiWritingEvaluationSchema,
  indicative_band: aiCefrLevelSchema,
  skill_scores: z.strictObject({
    grammar_vocab: z.number().int().min(0).max(100),
    cloze: z.number().int().min(0).max(100).optional(),
    reading_single: z.number().int().min(0).max(100).optional(),
    reading_double: z.number().int().min(0).max(100).optional(),
    reading: z.number().int().min(0).max(100),
    pragmatics: z.number().int().min(0).max(100),
    writing: z.number().int().min(0).max(100).nullable(),
  }),
  strengths_vi: z.array(z.string().trim().min(2).max(200)).max(4),
  priority_gaps_vi: z.array(z.string().trim().min(2).max(200)).max(4),
  overall_feedback_vi: z.string().trim().min(8).max(900),
  evidence_disclaimer: z.literal('preliminary_pending_teacher_confirmation'),
});
export type AiEvaluationResult = z.infer<typeof aiEvaluationResultSchema>;
