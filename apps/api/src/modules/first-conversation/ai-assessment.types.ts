import { z } from 'zod';

export const AI_PLACEMENT_BLUEPRINT_ID = 'ai-placement-v1' as const;
export const AI_PLACEMENT_RECOMMENDED_MINUTES = 10;

export const aiSectionKeySchema = z.enum(['grammar_vocab', 'reading', 'pragmatics']);
export type AiSectionKey = z.infer<typeof aiSectionKeySchema>;

export const aiCefrLevelSchema = z.enum(['A1', 'A2', 'B1', 'B2', 'C1']);
export type AiCefrLevel = z.infer<typeof aiCefrLevelSchema>;

export const aiOptionKeySchema = z.enum(['a', 'b', 'c', 'd']);
export type AiOptionKey = z.infer<typeof aiOptionKeySchema>;

export const aiQuestionIdPattern = /^q(?:[1-9]|10)$/;
export const aiQuestionIdSchema = z.string().regex(aiQuestionIdPattern);

export const aiResponsesSchema = z.record(z.string(), aiOptionKeySchema).refine(
  (value) => {
    const keys = Object.keys(value);
    return keys.length <= 10 && keys.every((key) => aiQuestionIdPattern.test(key));
  },
  { message: 'Invalid AI placement responses' },
);

export const aiFlaggedSchema = z.array(aiQuestionIdSchema).max(10);

export const aiExamQuestionSnapshotSchema = z.strictObject({
  id: aiQuestionIdSchema,
  section: aiSectionKeySchema,
  cefr: aiCefrLevelSchema,
  subskill: z.string().trim().min(2).max(60),
  context_line: z.string().trim().min(1).max(320).optional(),
  prompt: z.string().trim().min(6).max(400),
  options: z.strictObject({
    a: z.string().trim().min(1).max(220),
    b: z.string().trim().min(1).max(220),
    c: z.string().trim().min(1).max(220),
    d: z.string().trim().min(1).max(220),
  }),
  correct_answer: aiOptionKeySchema,
  explanation_vi: z.string().trim().min(8).max(400),
});
export type AiExamQuestionSnapshot = z.infer<typeof aiExamQuestionSnapshotSchema>;

export const aiReadingPassageSnapshotSchema = z.strictObject({
  label: z.string().trim().min(2).max(120),
  heading: z.string().trim().min(4).max(200),
  body: z.string().trim().min(120).max(2200),
  translation_vi: z.string().trim().min(40).max(2600),
});
export type AiReadingPassageSnapshot = z.infer<typeof aiReadingPassageSnapshotSchema>;

export const aiWritingTaskSnapshotSchema = z.strictObject({
  title_vi: z.string().trim().min(4).max(180),
  scenario_context_vi: z.string().trim().min(10).max(500),
  prompt_en: z.string().trim().min(15).max(500),
  instruction_vi: z.string().trim().min(10).max(400),
  min_words: z.number().int().min(15).max(120),
  max_words: z.number().int().min(40).max(300),
  rubric_focus: z.array(z.string().trim().min(3).max(140)).min(2).max(4),
});
export type AiWritingTaskSnapshot = z.infer<typeof aiWritingTaskSnapshotSchema>;

export const aiExamSnapshotSchema = z.strictObject({
  version: z.literal(AI_PLACEMENT_BLUEPRINT_ID),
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
  order_index: z.number().int().min(1).max(10),
  section: aiSectionKeySchema,
  cefr: aiCefrLevelSchema,
  context_line: z.string().optional(),
  prompt: z.string(),
  options: z.array(aiQuestionOptionViewSchema),
  review: aiQuestionReviewViewSchema.optional(),
});

export const aiReadingPassageViewSchema = z.strictObject({
  label: z.string(),
  heading: z.string(),
  body: z.string(),
  translation_vi: z.string().optional(),
});

export const aiExamViewSchema = z.strictObject({
  version: z.literal(AI_PLACEMENT_BLUEPRINT_ID),
  generation_id: z.string(),
  generated_at: z.string(),
  provenance: z.enum(['ai_live', 'fixture']),
  model: z.string(),
  theme_label: z.string(),
  recommended_minutes: z.number().int().min(1),
  total_questions: z.number().int().min(1),
  reading_passage: aiReadingPassageViewSchema,
  questions: z.array(aiQuestionViewSchema),
  writing_task: aiWritingTaskSnapshotSchema,
});
export type AiExamView = z.infer<typeof aiExamViewSchema>;

export const aiWritingCorrectionSchema = z.strictObject({
  original: z.string().trim().min(1).max(240),
  improved: z.string().trim().min(1).max(260),
  reason_vi: z.string().trim().min(4).max(300),
});
export type AiWritingCorrection = z.infer<typeof aiWritingCorrectionSchema>;

export const aiWritingCriterionSchema = z.strictObject({
  score: z.number().int().min(0).max(100),
  note_vi: z.string().trim().min(4).max(240),
});

export const aiWritingEvaluationSchema = z.strictObject({
  status: z.enum(['scored', 'insufficient', 'not_attempted', 'pending_ai_retry']),
  word_count: z.number().int().min(0).max(2000),
  score: z.number().int().min(0).max(100).nullable(),
  cefr: aiCefrLevelSchema.nullable(),
  criteria: z
    .strictObject({
      task_achievement: aiWritingCriterionSchema,
      coherence: aiWritingCriterionSchema,
      lexical_resource: aiWritingCriterionSchema,
      grammar_accuracy: aiWritingCriterionSchema,
    })
    .nullable(),
  corrections: z.array(aiWritingCorrectionSchema).max(5),
  feedback_vi: z.string().trim().min(4).max(600),
});
export type AiWritingEvaluation = z.infer<typeof aiWritingEvaluationSchema>;

export const aiSectionDiagnosticSchema = z.strictObject({
  section: aiSectionKeySchema,
  label: z.string(),
  correct: z.number().int().min(0).max(10),
  total: z.number().int().min(0).max(10),
  percent: z.number().int().min(0).max(100),
});

export const aiCefrDiagnosticSchema = z.strictObject({
  band: z.enum(['A1_A2', 'B1', 'B2', 'C1']),
  correct: z.number().int().min(0).max(10),
  total: z.number().int().min(0).max(10),
  percent: z.number().int().min(0).max(100),
});

export const aiEvaluationResultSchema = z.strictObject({
  version: z.literal(AI_PLACEMENT_BLUEPRINT_ID),
  provenance: z.enum(['ai_live', 'fixture', 'objective_only_fallback']),
  provider: z.string(),
  model: z.string(),
  graded_at: z.string(),
  generation_id: z.string(),
  theme_label: z.string(),
  elapsed_seconds: z.number().int().min(0).max(7200),
  total_correct: z.number().int().min(0).max(10),
  total_questions: z.number().int().min(1).max(10),
  total_percent: z.number().int().min(0).max(100),
  section_breakdown: z.array(aiSectionDiagnosticSchema),
  cefr_breakdown: z.array(aiCefrDiagnosticSchema),
  writing: aiWritingEvaluationSchema,
  indicative_band: aiCefrLevelSchema,
  skill_scores: z.strictObject({
    grammar_vocab: z.number().int().min(0).max(100),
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
