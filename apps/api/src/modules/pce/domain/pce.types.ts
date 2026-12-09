import { z } from 'zod';
import {
  examQuestionRubricSchema,
  type ExamQuestionRubric,
  type ValidatableAttachmentRef,
  type ValidatableQuestion,
} from '../../exams/content-validation.policy';
import { aiEvaluationResultSchema } from '../../first-conversation/ai-assessment.types';
import {
  deepDiagnosticResultSchema,
  listeningResult,
  speakingResult,
} from '../../first-conversation/assessment.schemas';
import { conversationGoal } from '../../first-conversation/first-conversation.schemas';
import { SKILLS, type Skill } from '../../learning/learning.public';

export const CEFR_BANDS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export const cefrBandSchema = z.enum(CEFR_BANDS);
export type CefrBand = z.infer<typeof cefrBandSchema>;

export const CEFR_BAND_RANK: Readonly<Record<CefrBand, number>> = {
  A1: 1,
  A2: 2,
  B1: 3,
  B2: 4,
  C1: 5,
  C2: 6,
};

export function cefrBandFromRank(rank: number): CefrBand {
  if (rank <= 1) return 'A1';
  if (rank === 2) return 'A2';
  if (rank === 3) return 'B1';
  if (rank === 4) return 'B2';
  if (rank === 5) return 'C1';
  return 'C2';
}

export function adjacentCefrBands(band: CefrBand, maxDistance = 1): CefrBand[] {
  const targetRank = CEFR_BAND_RANK[band];
  return CEFR_BANDS.filter((b) => Math.abs(CEFR_BAND_RANK[b] - targetRank) <= maxDistance);
}

export const pceSkillSchema = z.enum(SKILLS);
export type PceSkill = Skill;

export const PCE_ASSESSMENT_MODES = ['ai_unique', 'full', 'quick', 'policy_skip'] as const;
export const pceAssessmentModeSchema = z.enum(PCE_ASSESSMENT_MODES);
export type PceAssessmentMode = z.infer<typeof pceAssessmentModeSchema>;

export const PCE_STAGES = [
  'stage_1_roadmap',
  'stage_2_module',
  'stage_3_pre_lesson',
  'stage_4_remedial',
  'stage_5_module_eval',
  'stage_6_final_report',
] as const;
export const pceStageSchema = z.enum(PCE_STAGES);
export type PceStage = z.infer<typeof pceStageSchema>;

export const PCE_PACKAGE_TYPES = [
  'syllabus',
  'lesson_plan',
  'reading',
  'audio_dialogue',
  'practice',
  'assessment',
  'competency_report',
] as const;
export const pcePackageTypeSchema = z.enum(PCE_PACKAGE_TYPES);
export type PcePackageType = z.infer<typeof pcePackageTypeSchema>;

export const PCE_REVIEW_STATUSES = [
  'preview_only',
  'pending_review',
  'approved',
  'rejected',
  'auto_released',
] as const;
export const pceReviewStatusSchema = z.enum(PCE_REVIEW_STATUSES);
export type PceReviewStatus = z.infer<typeof pceReviewStatusSchema>;

export const PCE_FRAMEWORK_STATUSES = [
  'draft_preview',
  'pending_review',
  'approved',
  'active',
  'superseded',
] as const;
export const pceFrameworkStatusSchema = z.enum(PCE_FRAMEWORK_STATUSES);
export type PceFrameworkStatus = z.infer<typeof pceFrameworkStatusSchema>;

export const PCE_MODULE_STATUSES = [
  'outlined',
  'generating',
  'pending_review',
  'approved',
  'completed',
] as const;
export const pceModuleStatusSchema = z.enum(PCE_MODULE_STATUSES);
export type PceModuleStatus = z.infer<typeof pceModuleStatusSchema>;

export const PCE_LESSON_STATUSES = ['outlined', 'pending_review', 'approved', 'delivered'] as const;
export const pceLessonStatusSchema = z.enum(PCE_LESSON_STATUSES);
export type PceLessonStatus = z.infer<typeof pceLessonStatusSchema>;

export const PCE_PACKAGE_PROVENANCES = [
  'bank_only',
  'hybrid',
  'ai_only',
  'deterministic_fallback',
] as const;
export const pcePackageProvenanceSchema = z.enum(PCE_PACKAGE_PROVENANCES);
export type PcePackageProvenance = z.infer<typeof pcePackageProvenanceSchema>;

export const PCE_FRAMEWORK_PROVENANCES = ['ai_live', 'deterministic_fallback'] as const;
export const pceFrameworkProvenanceSchema = z.enum(PCE_FRAMEWORK_PROVENANCES);
export type PceFrameworkProvenance = z.infer<typeof pceFrameworkProvenanceSchema>;

export const PCE_PROVENANCES = [
  'bank_only',
  'hybrid',
  'ai_only',
  'ai_live',
  'deterministic_fallback',
] as const;
export const pceProvenanceSchema = z.enum(PCE_PROVENANCES);
export type PceProvenance = z.infer<typeof pceProvenanceSchema>;

export const PCE_CONTENT_SOURCE_KINDS = ['exam_paper', 'teaching_resource', 'r2_asset'] as const;
export const pceContentSourceKindSchema = z.enum(PCE_CONTENT_SOURCE_KINDS);
export type PceContentSourceKind = z.infer<typeof pceContentSourceKindSchema>;

export const PCE_CONTENT_REVIEW_STATUSES = ['verified', 'draft', 'retired'] as const;
export const pceContentReviewStatusSchema = z.enum(PCE_CONTENT_REVIEW_STATUSES);
export type PceContentReviewStatus = z.infer<typeof pceContentReviewStatusSchema>;

export const SCAFFOLDING_LEVELS = ['high', 'moderate', 'light'] as const;
export const scaffoldingLevelSchema = z.enum(SCAFFOLDING_LEVELS);
export type ScaffoldingLevel = z.infer<typeof scaffoldingLevelSchema>;

export const PCE_EVALUATION_STATUSES = ['draft', 'assigned', 'submitted', 'graded'] as const;
export const pceEvaluationStatusSchema = z.enum(PCE_EVALUATION_STATUSES);
export type PceEvaluationStatus = z.infer<typeof pceEvaluationStatusSchema>;

export const PCE_MASTERY_DECISIONS = ['advance', 'reinforce', 'accelerate'] as const;
export const pceMasteryDecisionSchema = z.enum(PCE_MASTERY_DECISIONS);
export type PceMasteryDecision = z.infer<typeof pceMasteryDecisionSchema>;

export const STAGE5_QUESTION_KINDS = ['mcq', 'short_answer', 'speaking_prompt'] as const;
export const stage5QuestionKindSchema = z.enum(STAGE5_QUESTION_KINDS);
export type Stage5QuestionKind = z.infer<typeof stage5QuestionKindSchema>;

const pceBarrierSchema = z.enum([
  'finding_words',
  'confidence',
  'listening',
  'organizing',
  'unsure',
]);
const pceDeadlineSchema = z.enum(['week', 'month', 'later', 'no_deadline']);
const pceScenarioChoiceSchema = z.enum([
  'work_interview',
  'work_meeting',
  'work_presentation',
  'work_email',
  'work_customer',
  'communication_introduction',
  'communication_small_talk',
  'study_classroom',
  'study_materials',
  'ielts_speaking',
  'ielts_listening',
  'ielts_reading',
  'ielts_writing',
  'travel_directions',
  'travel_check_in',
  'other',
]);

export const learnerCapacityInputSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('unknown') }).strict(),
  z
    .object({
      mode: z.literal('known'),
      days: z.number().int().min(0).max(7).nullable(),
      minutes: z.number().int().min(0).max(180).nullable(),
    })
    .strict(),
]);

export const PCE_ERROR_CATEGORIES = [
  'pronunciation',
  'grammar',
  'vocabulary',
  'fluency',
  'comprehension',
  'coherence',
] as const;
export const pceErrorCategorySchema = z.enum(PCE_ERROR_CATEGORIES);
export type PceErrorCategory = z.infer<typeof pceErrorCategorySchema>;

export const learnerKgErrorInputSchema = z
  .object({
    skill: pceSkillSchema.optional(),
    category: pceErrorCategorySchema,
    pattern: z.string().trim().min(1).max(300),
    count: z.number().int().min(1).max(100).optional(),
    severity: z.enum(['low', 'medium', 'high']).optional(),
  })
  .strict();

export const lessonErrorSignalSchema = z
  .object({
    id: z.string().trim().min(1).max(120).optional(),
    skill: pceSkillSchema.optional(),
    category: pceErrorCategorySchema,
    pattern: z.string().trim().min(1).max(300),
    severity: z.enum(['low', 'medium', 'high']).optional(),
    notes: z.string().trim().max(500).nullable().optional(),
    count: z.number().int().min(1).max(100).optional(),
  })
  .strict();
export type LessonErrorSignal = z.infer<typeof lessonErrorSignalSchema>;

export const learnerEvidenceInputSchema = z
  .object({
    student_id: z.string().trim().min(1).max(120).optional(),
    assessment_mode: pceAssessmentModeSchema,
    deep_diagnostic: deepDiagnosticResultSchema.nullable().optional(),
    ai_evaluation: aiEvaluationResultSchema.nullable().optional(),
    quick_check: z
      .object({
        listening_result: listeningResult.nullable().optional(),
        speaking_result: speakingResult.nullable().optional(),
      })
      .strict()
      .nullable()
      .optional(),
    policy_skip: z
      .object({
        declared_cefr: cefrBandSchema.nullable().optional(),
        declared_ielts_band: z.number().min(1).max(9).nullable().optional(),
        declared_certificate: z.string().trim().max(240).nullable().optional(),
        skip_reason: z.string().trim().max(500).nullable().optional(),
      })
      .strict()
      .nullable()
      .optional(),
    interview: z
      .object({
        goal: conversationGoal.nullable().optional(),
        target_band: z.number().min(1).max(9).nullable().optional(),
        target_cefr: cefrBandSchema.nullable().optional(),
        scenario: z.string().trim().max(2000).nullable().optional(),
        scenario_choice: pceScenarioChoiceSchema.nullable().optional(),
        barrier: pceBarrierSchema.nullable().optional(),
        deadline: pceDeadlineSchema.nullable().optional(),
        capacity: learnerCapacityInputSchema.nullable().optional(),
      })
      .strict()
      .nullable()
      .optional(),
    kg_errors: z.array(learnerKgErrorInputSchema).max(60).optional(),
    fsrs_summary: z
      .object({
        avg_stability_days: z.number().min(0).nullable().optional(),
        due_count: z.number().int().min(0).optional(),
        at_risk_count: z.number().int().min(0).optional(),
        weak_topics: z.array(z.string().trim().min(1).max(160)).max(30).optional(),
      })
      .strict()
      .nullable()
      .optional(),
    recent_exam_scores: z
      .array(
        z
          .object({
            skill: pceSkillSchema,
            percent: z.number().min(0).max(100),
            cefr_level: cefrBandSchema.optional(),
          })
          .strict(),
      )
      .max(20)
      .optional(),
    existing_skill_scores: z
      .object({
        listening: z.number().min(0).max(100).optional(),
        speaking: z.number().min(0).max(100).optional(),
        reading: z.number().min(0).max(100).optional(),
        writing: z.number().min(0).max(100).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type LearnerEvidenceInput = z.infer<typeof learnerEvidenceInputSchema>;

export const learnerPriorityGapSchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    skill: pceSkillSchema,
    topic: z.string().trim().min(1).max(160),
    label: z.string().trim().min(1).max(240),
    severity: z.enum(['high', 'medium', 'low']),
    score: z.number().min(0).max(100),
    source: z.enum([
      'ai_placement',
      'deep_7part',
      'quick_check',
      'policy_skip',
      'interview_barrier',
      'kg_error',
      'exam_history',
    ]),
  })
  .strict();
export type LearnerPriorityGap = z.infer<typeof learnerPriorityGapSchema>;

export const kgSeedNodeSchema = z
  .object({
    node_key: z.string().trim().min(1).max(140),
    skill: pceSkillSchema,
    category: z.string().trim().min(1).max(80),
    label: z.string().trim().min(1).max(200),
    mastery_state: z.enum(['weak', 'in_progress', 'mastered', 'unassessed']),
    mastery_score: z.number().min(0).max(100),
    priority: z.number().int().min(0).max(10),
    evidence_source: z.string().trim().min(1).max(80),
  })
  .strict();
export type KgSeedNode = z.infer<typeof kgSeedNodeSchema>;

export const learnerGoalSynthesisSchema = z
  .object({
    primary_goal: z.string().trim().min(1).max(80),
    focus_skills: z.array(pceSkillSchema).min(1).max(4),
    weekly_minutes: z.number().int().min(30).max(1680),
    weekly_days: z.number().int().min(1).max(7),
    session_minutes: z.number().int().min(15).max(180),
    barrier: z.string().trim().max(80).nullable(),
    deadline: z.string().trim().max(80).nullable(),
    scenario_summary: z.string().trim().max(300).nullable(),
  })
  .strict();
export type LearnerGoalSynthesis = z.infer<typeof learnerGoalSynthesisSchema>;

const skillScoresRecordSchema = z
  .object({
    listening: z.number().min(0).max(100),
    speaking: z.number().min(0).max(100),
    reading: z.number().min(0).max(100),
    writing: z.number().min(0).max(100),
  })
  .strict();

const learnerSkillScoresRecordSchema = z
  .object({
    listening: z.number().min(0).max(100).nullable(),
    speaking: z.number().min(0).max(100).nullable(),
    reading: z.number().min(0).max(100).nullable(),
    writing: z.number().min(0).max(100).nullable(),
  })
  .strict();

const skillCefrRecordSchema = z
  .object({
    listening: cefrBandSchema,
    speaking: cefrBandSchema,
    reading: cefrBandSchema,
    writing: cefrBandSchema,
  })
  .strict();

const learnerSkillCefrRecordSchema = z
  .object({
    listening: cefrBandSchema.nullable(),
    speaking: cefrBandSchema.nullable(),
    reading: cefrBandSchema.nullable(),
    writing: cefrBandSchema.nullable(),
  })
  .strict();

export const learnerGapProfileSchema = z
  .object({
    assessment_mode: pceAssessmentModeSchema,
    entry_cefr: cefrBandSchema,
    target_cefr: cefrBandSchema,
    confidence: z.enum(['high', 'moderate', 'low']),
    skill_scores: learnerSkillScoresRecordSchema,
    skill_cefr: learnerSkillCefrRecordSchema,
    estimated_skills: z.array(pceSkillSchema).optional(),
    strengths: z.array(z.string().trim().min(1).max(200)),
    priority_gaps: z.array(learnerPriorityGapSchema),
    weak_topics: z.array(z.string().trim().min(1).max(160)),
    kg_seed_nodes: z.array(kgSeedNodeSchema),
    goal_synthesis: learnerGoalSynthesisSchema,
    evidence_summary: z.string().trim().min(1).max(800),
  })
  .strict();
export type LearnerGapProfile = z.infer<typeof learnerGapProfileSchema>;

export const difficultyEnvelopeSchema = z
  .object({
    module_index: z.number().int().min(1).max(24),
    entry_cefr: cefrBandSchema,
    target_cefr: cefrBandSchema,
    allowed_min_cefr: cefrBandSchema,
    allowed_max_cefr: cefrBandSchema,
    skill_targets: skillCefrRecordSchema,
    scaffolding_level: scaffoldingLevelSchema,
    receptive_ratio: z
      .object({
        listening: z.number().min(0).max(1),
        reading: z.number().min(0).max(1),
      })
      .strict(),
    target_module_minutes: z.number().int().min(60).max(1200),
    target_lesson_minutes: z.number().int().min(15).max(180),
    recommended_lessons_count: z.number().int().min(1).max(12),
    rationale: z.string().trim().min(1).max(600),
  })
  .strict();
export type DifficultyEnvelope = z.infer<typeof difficultyEnvelopeSchema>;

export const lessonOutlineDraftSchema = z
  .object({
    lesson_index: z.number().int().min(1).max(30),
    title: z.string().trim().min(2).max(200),
    target_cefr: cefrBandSchema,
    focus_skills: z.array(pceSkillSchema).min(1).max(4),
    duration_minutes: z.number().int().min(15).max(180),
    learning_objectives: z.array(z.string().trim().min(1).max(300)).min(1).max(8),
    topics: z.array(z.string().trim().min(1).max(120)).max(10),
    warm_up: z.string().trim().min(2).max(600),
    core_tasks: z.array(z.string().trim().min(2).max(600)).min(1).max(8),
    wrap_up: z.string().trim().min(2).max(600),
    homework_hint: z.string().trim().max(500).optional(),
  })
  .strict();
export type LessonOutlineDraft = z.infer<typeof lessonOutlineDraftSchema>;

export const moduleCurriculumDraftSchema = z
  .object({
    module_index: z.number().int().min(1).max(24),
    title: z.string().trim().min(2).max(200),
    summary: z.string().trim().min(2).max(1000),
    entry_cefr: cefrBandSchema,
    target_cefr: cefrBandSchema,
    scaffolding_level: scaffoldingLevelSchema,
    estimated_weeks: z.number().int().min(1).max(16),
    learning_objectives: z.array(z.string().trim().min(1).max(300)).min(1).max(12),
    topics: z.array(z.string().trim().min(1).max(120)).min(1).max(16),
    focus_skills: z.array(pceSkillSchema).min(1).max(4),
    lessons: z.array(lessonOutlineDraftSchema).min(1).max(12),
    rubric: examQuestionRubricSchema.nullable().optional(),
  })
  .strict();
export type ModuleCurriculumDraft = z.infer<typeof moduleCurriculumDraftSchema>;

export const roadmapMilestoneDraftSchema = z
  .object({
    module_index: z.number().int().min(1).max(24),
    title: z.string().trim().min(2).max(200),
    target_cefr: cefrBandSchema,
    focus_skills: z.array(pceSkillSchema).min(1).max(4),
    key_outcome: z.string().trim().min(2).max(400),
    estimated_weeks: z.number().int().min(1).max(16),
  })
  .strict();

export const roadmapModuleOutlineSchema = z
  .object({
    module_index: z.number().int().min(1).max(24),
    title: z.string().trim().min(2).max(200),
    target_cefr: cefrBandSchema,
    learning_objectives: z.array(z.string().trim().min(1).max(300)).min(1).max(10),
    topics: z.array(z.string().trim().min(1).max(120)).min(1).max(12),
    focus_skills: z.array(pceSkillSchema).min(1).max(4),
    estimated_lessons: z.number().int().min(1).max(12),
  })
  .strict();

export const roadmapDraftSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    summary: z.string().trim().min(2).max(1200),
    entry_cefr: cefrBandSchema,
    target_cefr: cefrBandSchema,
    total_weeks: z.number().int().min(1).max(52),
    weekly_cadence: z
      .object({
        sessions_per_week: z.number().int().min(1).max(7),
        minutes_per_session: z.number().int().min(15).max(180),
        self_study_minutes_per_week: z.number().int().min(0).max(1200),
      })
      .strict(),
    milestones: z.array(roadmapMilestoneDraftSchema).min(1).max(12),
    module_outlines: z.array(roadmapModuleOutlineSchema).min(1).max(12),
    disclaimer: z.string().trim().min(2).max(300),
  })
  .strict();
export type RoadmapDraft = z.infer<typeof roadmapDraftSchema>;

export const stage3WarmUpSchema = z
  .object({
    minutes: z.number().int().min(1).max(45),
    prompt: z.string().trim().min(4).max(300),
    focus: z.string().trim().min(2).max(180),
  })
  .strict();
export type Stage3WarmUp = z.infer<typeof stage3WarmUpSchema>;

export const stage3CoreTaskSchema = z
  .object({
    minutes: z.number().int().min(3).max(150),
    title: z.string().trim().min(2).max(160),
    teacher_cue: z.string().trim().min(4).max(400),
    student_task: z.string().trim().min(4).max(400),
  })
  .strict();
export type Stage3CoreTask = z.infer<typeof stage3CoreTaskSchema>;

export const stage3WrapUpSchema = z
  .object({
    minutes: z.number().int().min(1).max(45),
    takeaway_check: z.string().trim().min(4).max(300),
  })
  .strict();
export type Stage3WrapUp = z.infer<typeof stage3WrapUpSchema>;

export const stage3DrillSchema = z
  .object({
    skill: pceSkillSchema,
    title: z.string().trim().min(2).max(160),
    cefr_level: cefrBandSchema,
    instructions: z.string().trim().min(4).max(400),
    prompt: z.string().trim().min(4).max(800),
    estimated_minutes: z.number().int().min(1).max(60),
  })
  .strict();
export type Stage3Drill = z.infer<typeof stage3DrillSchema>;

export const stage3PreLessonContentSchema = z
  .object({
    duration_minutes: z.number().int().min(15).max(180),
    objectives: z.array(z.string().trim().min(2).max(240)).min(1).max(4),
    warm_up: stage3WarmUpSchema,
    core_tasks: z.array(stage3CoreTaskSchema).min(1).max(4),
    wrap_up: stage3WrapUpSchema,
    student_prep: z.string().trim().min(1).max(180),
    practice_drills: z.array(stage3DrillSchema).min(0).max(4),
    target_cefr: cefrBandSchema,
    focus_skills: z.array(pceSkillSchema).min(1).max(4),
  })
  .strict();
export type Stage3PreLessonContent = z.infer<typeof stage3PreLessonContentSchema>;

export const STAGE4_REMEDIAL_DRILL_KINDS = [
  'error_fix',
  'sentence_build',
  'listening_check',
  'speaking_cue',
  'vocab_recall',
] as const;
export const stage4RemedialDrillKindSchema = z.enum(STAGE4_REMEDIAL_DRILL_KINDS);
export type Stage4RemedialDrillKind = z.infer<typeof stage4RemedialDrillKindSchema>;

export const stage4ErrorFocusSchema = z
  .object({
    skill: pceSkillSchema,
    category: pceErrorCategorySchema,
    pattern: z.string().trim().min(1).max(240),
  })
  .strict();
export type Stage4ErrorFocus = z.infer<typeof stage4ErrorFocusSchema>;

export const stage4RemedialDrillSchema = z
  .object({
    drill_kind: stage4RemedialDrillKindSchema,
    skill: pceSkillSchema,
    title: z.string().trim().min(2).max(160),
    cefr_level: cefrBandSchema,
    target_error_pattern: z.string().trim().min(1).max(240),
    instructions: z.string().trim().min(4).max(400),
    prompt: z.string().trim().min(4).max(800),
    answer_hint: z.string().trim().min(1).max(400),
    estimated_minutes: z.number().int().min(1).max(60),
  })
  .strict();
export type Stage4RemedialDrill = z.infer<typeof stage4RemedialDrillSchema>;

export const stage4RemedialContentSchema = z
  .object({
    summary: z.string().trim().min(4).max(200),
    target_cefr: cefrBandSchema,
    focus_skills: z.array(pceSkillSchema).min(1).max(4),
    error_focus: z.array(stage4ErrorFocusSchema).min(1).max(5),
    drills: z.array(stage4RemedialDrillSchema).min(1).max(6),
    estimated_total_minutes: z.number().int().min(2).max(180),
  })
  .strict();
export type Stage4RemedialContent = z.infer<typeof stage4RemedialContentSchema>;

export const stage5QuestionSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    skill: pceSkillSchema,
    question_kind: stage5QuestionKindSchema,
    prompt: z.string().trim().min(4).max(800),
    options: z.array(z.string().trim().min(1).max(240)).max(6).optional(),
    correct_option_index: z.number().int().min(0).max(5).optional(),
    rubric_criteria: z.string().trim().min(4).max(400),
    cefr_level: cefrBandSchema,
    points: z.number().min(1).max(100),
    target_topic: z.string().trim().min(1).max(160),
  })
  .strict();
export type Stage5Question = z.infer<typeof stage5QuestionSchema>;

export const stage5ModuleEvalContentSchema = z
  .object({
    summary: z.string().trim().min(4).max(200),
    target_cefr: cefrBandSchema,
    focus_skills: z.array(pceSkillSchema).min(1).max(4),
    pass_threshold: z.number().min(40).max(90),
    estimated_minutes: z.number().int().min(5).max(90),
    questions: z.array(stage5QuestionSchema).min(2).max(10),
  })
  .strict();
export type Stage5ModuleEvalContent = z.infer<typeof stage5ModuleEvalContentSchema>;

const skillDeltaNumbersRecordSchema = z
  .object({
    listening: z.number().min(-100).max(100),
    speaking: z.number().min(-100).max(100),
    reading: z.number().min(-100).max(100),
    writing: z.number().min(-100).max(100),
  })
  .strict();

export const moduleAdaptationSummarySchema = z
  .object({
    mastery_decision: pceMasteryDecisionSchema,
    overall_score: z.number().min(0).max(100),
    achieved_cefr: cefrBandSchema,
    score_delta_by_skill: skillDeltaNumbersRecordSchema,
    weak_remaining_topics: z.array(z.string().trim().min(1).max(160)).max(12),
    mastered_topics: z.array(z.string().trim().min(1).max(160)).max(12),
    recommended_next_cefr: cefrBandSchema,
    recommended_scaffolding: scaffoldingLevelSchema,
    adaptation_rationale_vi: z.string().trim().min(4).max(200),
  })
  .strict();
export type ModuleAdaptationSummary = z.infer<typeof moduleAdaptationSummarySchema>;

export const stage6SkillDeltaSchema = z
  .object({
    entry: z.number().min(0).max(100),
    exit: z.number().min(0).max(100),
    delta: z.number().min(-100).max(100),
  })
  .strict();
export type Stage6SkillDelta = z.infer<typeof stage6SkillDeltaSchema>;

export const stage6ContinuationMilestoneSchema = z
  .object({
    module_index: z.number().int().min(1).max(24),
    title: z.string().trim().min(2).max(160),
    target_cefr: cefrBandSchema,
    focus_skills: z.array(pceSkillSchema).min(1).max(4),
    estimated_lessons: z.number().int().min(1).max(12),
  })
  .strict();
export type Stage6ContinuationMilestone = z.infer<typeof stage6ContinuationMilestoneSchema>;

export const stage6ContinuationRoadmapSchema = z
  .object({
    next_target_cefr: cefrBandSchema,
    recommended_weeks: z.number().int().min(4).max(36),
    recommended_track_title: z.string().trim().min(2).max(160),
    focus_skills: z.array(pceSkillSchema).min(1).max(4),
    next_milestones: z.array(stage6ContinuationMilestoneSchema).min(1).max(4),
  })
  .strict();
export type Stage6ContinuationRoadmap = z.infer<typeof stage6ContinuationRoadmapSchema>;

export const stage6CompetencyReportContentSchema = z
  .object({
    summary: z.string().trim().min(4).max(200),
    entry_cefr: cefrBandSchema,
    exit_cefr: cefrBandSchema,
    cefr_gain_steps: z.number().int().min(-5).max(5),
    entry_skill_scores: skillScoresRecordSchema,
    exit_skill_scores: skillScoresRecordSchema,
    skill_deltas: z
      .object({
        listening: stage6SkillDeltaSchema,
        speaking: stage6SkillDeltaSchema,
        reading: stage6SkillDeltaSchema,
        writing: stage6SkillDeltaSchema,
      })
      .strict(),
    completed_modules_count: z.number().int().min(0).max(50),
    total_lessons_completed: z.number().int().min(0).max(500),
    key_achievements: z.array(z.string().trim().min(2).max(200)).min(1).max(4),
    remaining_focus: z.array(z.string().trim().min(2).max(200)).min(0).max(3),
    continuation_roadmap: stage6ContinuationRoadmapSchema,
  })
  .strict();
export type Stage6CompetencyReportContent = z.infer<typeof stage6CompetencyReportContentSchema>;

export const learningContentIndexEntrySchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    source_kind: pceContentSourceKindSchema,
    source_id: z.string().trim().min(1).max(120).nullable(),
    r2_key: z.string().trim().min(1).max(500).nullable(),
    mime_type: z.string().trim().min(1).max(120),
    title: z.string().trim().min(1).max(300),
    summary: z.string().max(1000).optional(),
    cefr_level: cefrBandSchema,
    skills: z.array(pceSkillSchema),
    topics: z.array(z.string().trim().min(1).max(160)),
    license: z.string().trim().min(1).max(120),
    source_metadata: z.record(z.string(), z.unknown()).default({}),
    validation_summary: z.record(z.string(), z.unknown()).nullable().optional(),
    review_status: pceContentReviewStatusSchema,
  })
  .strict();
export type LearningContentIndexEntry = z.infer<typeof learningContentIndexEntrySchema>;

export const retrievalQuerySchema = z
  .object({
    target_cefr: cefrBandSchema,
    skills: z.array(pceSkillSchema).min(1).max(4),
    topics: z.array(z.string().trim().min(1).max(160)).max(24).default([]),
    preferred_source_kinds: z.array(pceContentSourceKindSchema).max(3).optional(),
    slot_counts: z
      .object({
        listening: z.number().int().min(0).max(20).optional(),
        speaking: z.number().int().min(0).max(20).optional(),
        reading: z.number().int().min(0).max(20).optional(),
        writing: z.number().int().min(0).max(20).optional(),
      })
      .strict()
      .optional(),
    max_items: z.number().int().min(1).max(24).optional(),
    exclude_content_ids: z.array(z.string().trim().min(1).max(120)).max(200).optional(),
    recently_used_content_ids: z.array(z.string().trim().min(1).max(120)).max(200).optional(),
    require_r2_backed: z.boolean().optional(),
  })
  .strict();
export type RetrievalQuery = z.input<typeof retrievalQuerySchema>;
export type NormalizedRetrievalQuery = z.output<typeof retrievalQuerySchema>;

export const rankedContentCandidateSchema = z
  .object({
    entry: learningContentIndexEntrySchema,
    score: z.number(),
    matched_skills: z.array(pceSkillSchema),
    matched_topics: z.array(z.string()),
    cefr_distance: z.number().int().min(0).max(5),
    is_recently_used: z.boolean(),
  })
  .strict();
export type RankedContentCandidate = z.infer<typeof rankedContentCandidateSchema>;

export const missingContentSlotSchema = z
  .object({
    skill: pceSkillSchema,
    count: z.number().int().min(1).max(20),
    target_cefr: cefrBandSchema,
    suggested_topics: z.array(z.string()),
  })
  .strict();
export type MissingContentSlot = z.infer<typeof missingContentSlotSchema>;

export const retrievalBundleSchema = z
  .object({
    retrieved: z.array(rankedContentCandidateSchema),
    missingSlots: z.array(missingContentSlotSchema),
    missingTotal: z.number().int().min(0),
    requestedTotal: z.number().int().min(0),
    provenanceHint: z.enum(['bank_only', 'hybrid', 'ai_only']),
    sourceContentIds: z.array(z.string()),
  })
  .strict();
export type RetrievalBundle = z.infer<typeof retrievalBundleSchema>;

export const pceValidationSourceRefSchema = z
  .object({
    publisher: z.string().trim().max(160).optional(),
    title: z.string().trim().max(300).optional(),
    url: z.string().trim().max(500).nullable().optional(),
    rights_url: z.string().trim().max(500).nullable().optional(),
    license: z.string().trim().max(120).nullable().optional(),
    usage: z.string().trim().max(600).nullable().optional(),
  })
  .strict();
export type PceValidationSourceRef = z.infer<typeof pceValidationSourceRefSchema>;

export const pceValidationTextBlockSchema = z
  .object({
    path: z.string().trim().max(120).optional(),
    text: z.string(),
    cefr_level: cefrBandSchema.nullable().optional(),
  })
  .strict();
export type PceValidationTextBlock = z.infer<typeof pceValidationTextBlockSchema>;

export const pceArtifactValidationInputSchema = z
  .object({
    stage: pceStageSchema,
    package_type: pcePackageTypeSchema,
    title: z.string(),
    summary: z.string().nullable().optional(),
    target_cefr: cefrBandSchema,
    difficulty_envelope: difficultyEnvelopeSchema
      .pick({
        target_cefr: true,
        allowed_min_cefr: true,
        allowed_max_cefr: true,
      })
      .nullable()
      .optional(),
    learning_objectives: z.array(z.string()).optional(),
    text_blocks: z.array(pceValidationTextBlockSchema).optional(),
    lessons: z.array(lessonOutlineDraftSchema).optional(),
    roadmap: roadmapDraftSchema.nullable().optional(),
    module: moduleCurriculumDraftSchema.nullable().optional(),
    stage3_content: stage3PreLessonContentSchema.nullable().optional(),
    stage4_content: stage4RemedialContentSchema.nullable().optional(),
    stage5_content: stage5ModuleEvalContentSchema.nullable().optional(),
    stage6_content: stage6CompetencyReportContentSchema.nullable().optional(),
    retrieved_items: z
      .array(
        learningContentIndexEntrySchema.pick({
          id: true,
          title: true,
          license: true,
          review_status: true,
          cefr_level: true,
          source_metadata: true,
        }),
      )
      .optional(),
    sources: z.array(pceValidationSourceRefSchema).optional(),
    rubric: examQuestionRubricSchema.nullable().optional(),
    require_objectives: z.boolean().optional(),
    require_rubric: z.boolean().optional(),
    nowIso: z.string().optional(),
  })
  .strict();

export interface PceArtifactValidationInput {
  stage: PceStage;
  package_type: PcePackageType;
  title: string;
  summary?: string | null | undefined;
  target_cefr: CefrBand;
  difficulty_envelope?:
    | Pick<DifficultyEnvelope, 'target_cefr' | 'allowed_min_cefr' | 'allowed_max_cefr'>
    | null
    | undefined;
  learning_objectives?: readonly string[] | undefined;
  text_blocks?: readonly PceValidationTextBlock[] | undefined;
  lessons?: readonly LessonOutlineDraft[] | undefined;
  roadmap?: RoadmapDraft | null | undefined;
  module?: ModuleCurriculumDraft | null | undefined;
  stage3_content?: Stage3PreLessonContent | Record<string, unknown> | null | undefined;
  stage4_content?: Stage4RemedialContent | Record<string, unknown> | null | undefined;
  stage5_content?: Stage5ModuleEvalContent | Record<string, unknown> | null | undefined;
  stage6_content?: Stage6CompetencyReportContent | Record<string, unknown> | null | undefined;
  retrieved_items?:
    | ReadonlyArray<
        Pick<
          LearningContentIndexEntry,
          'id' | 'title' | 'license' | 'review_status' | 'cefr_level' | 'source_metadata'
        >
      >
    | undefined;
  sources?: readonly PceValidationSourceRef[] | undefined;
  questions?: readonly ValidatableQuestion[] | undefined;
  attachments?: readonly ValidatableAttachmentRef[] | undefined;
  rubric?: ExamQuestionRubric | null | undefined;
  require_objectives?: boolean | undefined;
  require_rubric?: boolean | undefined;
  nowIso?: string | undefined;
}
