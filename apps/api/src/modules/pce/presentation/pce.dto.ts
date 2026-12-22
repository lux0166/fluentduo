import { z } from 'zod';
import { id, version } from '../../../bootstrap/input';
import { aiProfileSummarySchema } from '../../first-conversation/first-conversation.schemas';
import {
  cefrBandSchema,
  moduleAdaptationSummarySchema,
  pceAssessmentModeSchema,
  pceContentSourceKindSchema,
  pceEvaluationStatusSchema,
  pceFrameworkProvenanceSchema,
  pceFrameworkStatusSchema,
  pceLessonStatusSchema,
  pceMasteryDecisionSchema,
  pceModuleStatusSchema,
  pcePackageProvenanceSchema,
  pcePackageTypeSchema,
  pceReviewStatusSchema,
  pceStageSchema,
} from '../domain/pce.types';

export const pceValidationIssueSchema = z.strictObject({
  axis: z.enum(['difficulty', 'accuracy', 'copyright', 'rubric']),
  path: z.string(),
  reason: z.string(),
  message: z.string(),
});

export const pceValidationAxisSchema = z.strictObject({
  passed: z.boolean(),
  score: z.number(),
  notes: z.array(z.string()),
  issues: z.array(pceValidationIssueSchema),
});

export const pceValidationReportSchema = z.strictObject({
  passed: z.boolean(),
  validated_at: z.string(),
  axes: z.strictObject({
    difficulty: pceValidationAxisSchema,
    accuracy: pceValidationAxisSchema,
    copyright: pceValidationAxisSchema,
    rubric: pceValidationAxisSchema,
  }),
  issues: z.array(pceValidationIssueSchema),
});

export const pceLessonViewSchema = z.strictObject({
  id,
  lesson_index: z.number().int().min(1),
  booked_lesson_id: id.nullable(),
  title: z.string(),
  plan: z.record(z.string(), z.unknown()),
  status: pceLessonStatusSchema,
  created_at: z.string(),
  updated_at: z.string(),
});

export const pceModuleViewSchema = z.strictObject({
  id,
  framework_id: id,
  module_index: z.number().int().min(1),
  title: z.string(),
  target_cefr: cefrBandSchema,
  learning_objectives: z.array(z.string()),
  topics: z.array(z.string()),
  status: pceModuleStatusSchema,
  synced_plan_id: id.nullable(),
  approved_by: id.nullable(),
  approved_at: z.string().nullable(),
  version,
  adapted_from_evaluation_id: id.nullable().optional(),
  adaptation_notes: z.string().nullable().optional(),
  created_at: z.string(),
  updated_at: z.string(),
  lessons: z.array(pceLessonViewSchema),
});

export const pcePackageItemViewSchema = z.strictObject({
  id,
  content_index_id: id.nullable(),
  item_order: z.number().int().min(0),
  item_kind: z.string(),
  source_origin: z.enum(['retrieved', 'generated']),
  title: z.string().nullable(),
  source_kind: pceContentSourceKindSchema.nullable(),
  cefr_level: cefrBandSchema.nullable(),
  license: z.string().nullable(),
  mime_type: z.string().nullable(),
  stream_url: z.string().nullable(),
  payload: z.record(z.string(), z.unknown()),
});

export const pcePackageViewSchema = z.strictObject({
  id,
  student_id: id,
  enrollment_id: id.nullable(),
  framework_id: id,
  module_id: id.nullable(),
  lesson_id: id.nullable(),
  booked_lesson_id: id.nullable().optional(),
  synced_assignment_id: id.nullable().optional(),
  stage: pceStageSchema,
  package_type: pcePackageTypeSchema,
  title: z.string(),
  content: z.record(z.string(), z.unknown()),
  provenance: pcePackageProvenanceSchema,
  validation_report: pceValidationReportSchema,
  review_status: pceReviewStatusSchema,
  reviewed_by: id.nullable(),
  review_note: z.string().nullable(),
  reviewed_at: z.string().nullable(),
  version,
  created_at: z.string(),
  updated_at: z.string(),
  items: z.array(pcePackageItemViewSchema),
});

export const pceFrameworkViewSchema = z.strictObject({
  id,
  student_id: id,
  enrollment_id: id.nullable(),
  assessment_mode: pceAssessmentModeSchema,
  status: pceFrameworkStatusSchema,
  entry_cefr: cefrBandSchema,
  target_cefr: cefrBandSchema,
  learner_profile: z.record(z.string(), z.unknown()),
  roadmap: z.record(z.string(), z.unknown()),
  validation_report: pceValidationReportSchema,
  provenance: pceFrameworkProvenanceSchema,
  approved_by: id.nullable(),
  approved_at: z.string().nullable(),
  version,
  final_report_package_id: id.nullable().optional(),
  continuation_framework_id: id.nullable().optional(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const studentPceRoadmapQuerySchema = z.strictObject({
  enrollment_id: id.optional(),
});

export const studentPceRoadmapOutputSchema = z.strictObject({
  framework: pceFrameworkViewSchema.nullable(),
  modules: z.array(pceModuleViewSchema),
  packages: z.array(pcePackageViewSchema),
  notice: z.string().nullable(),
  ai_profile_summary: aiProfileSummarySchema.nullable().optional(),
});

export const generateStage1RoadmapOutputSchema = z.strictObject({
  framework_id: id,
  status: pceFrameworkStatusSchema,
  provenance: pceFrameworkProvenanceSchema,
  profile_summary: aiProfileSummarySchema.nullable().optional(),
});

export const pceCitationViewSchema = z.strictObject({
  content_index_id: id,
  source_kind: pceContentSourceKindSchema,
  title: z.string(),
  cefr_level: cefrBandSchema,
  license: z.string(),
  mime_type: z.string(),
  r2_key: z.string().nullable(),
  stream_url: z.string().nullable(),
});

export const teacherReviewQueueItemSchema = z.strictObject({
  module: pceModuleViewSchema,
  enrollment_id: id,
  student_id: id,
  student_name: z.string(),
  course_title: z.string(),
  entry_cefr: cefrBandSchema,
  target_cefr: cefrBandSchema,
  assessment_mode: pceAssessmentModeSchema,
  provenance: pcePackageProvenanceSchema,
  validation_report: pceValidationReportSchema,
  retrieved_citations: z.array(pceCitationViewSchema),
  packages: z.array(pcePackageViewSchema),
  review_status: z.enum(['pending_review', 'rejected']).optional(),
  review_note: z.string().nullable().optional(),
  can_regenerate: z.boolean().optional(),
});

export const teacherReviewQueuePackageItemSchema = z.strictObject({
  package: pcePackageViewSchema,
  booked_lesson_id: id.nullable(),
  lesson_starts_at: z.string().nullable(),
  enrollment_id: id,
  student_id: id,
  student_name: z.string(),
  course_title: z.string(),
  auto_release_remedial: z.boolean(),
  validation_report: pceValidationReportSchema,
  retrieved_citations: z.array(pceCitationViewSchema),
});

export const teacherReviewQueueOutputSchema = z.strictObject({
  items: z.array(teacherReviewQueueItemSchema),
  packages: z.array(teacherReviewQueuePackageItemSchema),
  total: z.number().int().min(0),
});

export const reviewPceModuleInputSchema = z.strictObject({
  action: z.enum(['approve', 'reject', 'regenerate']),
  version,
  title: z.string().trim().min(2).max(200).optional(),
  learning_objectives: z.array(z.string().trim().min(1).max(300)).min(1).max(12).optional(),
  topics: z.array(z.string().trim().min(1).max(120)).max(16).optional(),
  review_note: z.string().trim().max(1000).optional(),
});

export const regeneratePceModuleInputSchema = z.strictObject({
  version,
  review_note: z.string().trim().max(1000).optional(),
});

export const reviewPceModuleOutputSchema = z.strictObject({
  module: pceModuleViewSchema,
  synced_plan_id: id.nullable(),
});

export const lessonPcePackagesOutputSchema = z.strictObject({
  placement_enabled: z.boolean().optional(),
  lesson_id: id,
  enrollment_id: id,
  auto_release_remedial: z.boolean(),
  stage3_package: pcePackageViewSchema.nullable(),
  stage4_package: pcePackageViewSchema.nullable(),
  packages: z.array(pcePackageViewSchema),
});

export const generateLessonPceInputSchema = z.strictObject({
  teacher_guidance: z.string().trim().max(1000).optional(),
});

export const generateStage3PackageOutputSchema = z.strictObject({
  lesson_id: id,
  package: pcePackageViewSchema,
  provenance: pcePackageProvenanceSchema,
  retrieved_count: z.number().int().min(0),
  generated_count: z.number().int().min(0),
});

export const generateStage4PackageOutputSchema = z.strictObject({
  lesson_id: id,
  package: pcePackageViewSchema,
  provenance: pcePackageProvenanceSchema,
  auto_released: z.boolean(),
  synced_assignment_id: id.nullable(),
  retrieved_count: z.number().int().min(0),
  generated_count: z.number().int().min(0),
});

export const reviewPcePackageInputSchema = z.strictObject({
  action: z.enum(['approve', 'reject', 'regenerate']),
  expected_version: version,
  title: z.string().trim().min(2).max(200).optional(),
  review_note: z.string().trim().max(1000).optional(),
  content: z.record(z.string(), z.unknown()).optional(),
});

export const reviewPcePackageOutputSchema = z.strictObject({
  package: pcePackageViewSchema,
  synced_assignment_id: id.nullable(),
});

export const updateRemedialPolicyInputSchema = z.strictObject({
  auto_release_remedial: z.boolean(),
});

export const updateRemedialPolicyOutputSchema = z.strictObject({
  enrollment_id: id,
  auto_release_remedial: z.boolean(),
});

export const pceModuleEvaluationViewSchema = z.strictObject({
  id,
  framework_id: id,
  module_id: id,
  enrollment_id: id,
  student_id: id,
  package_id: id.nullable(),
  status: pceEvaluationStatusSchema,
  student_answers: z.record(z.string(), z.unknown()),
  skill_scores: z.record(z.string(), z.unknown()),
  overall_score: z.number().nullable(),
  achieved_cefr: cefrBandSchema.nullable(),
  mastery_decision: pceMasteryDecisionSchema.nullable(),
  adaptation_summary: z.record(z.string(), z.unknown()),
  next_module_id: id.nullable(),
  teacher_feedback: z.string().nullable(),
  graded_by: id.nullable(),
  submitted_at: z.string().nullable(),
  graded_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  package: pcePackageViewSchema.nullable().optional(),
});

export const stage5ObjectiveScoringViewSchema = z.strictObject({
  objective_score_pct: z.number().nullable(),
  answered_count: z.number().int().min(0),
  total_objective_count: z.number().int().min(0),
  correct_count: z.number().int().min(0),
  earned_points: z.number().min(0),
  total_objective_points: z.number().min(0),
  per_skill_objective_scores: z.record(z.string(), z.number()),
  weak_topics: z.array(z.string()),
  mastered_topics: z.array(z.string()),
});

export const generateStage5EvalOutputSchema = z.strictObject({
  module_id: id,
  evaluation: pceModuleEvaluationViewSchema,
  package: pcePackageViewSchema,
  provenance: pcePackageProvenanceSchema,
});

export const submitModuleEvaluationInputSchema = z.strictObject({
  answers: z.record(z.string(), z.union([z.string(), z.number()])),
});

export const submitModuleEvaluationOutputSchema = z.strictObject({
  evaluation: pceModuleEvaluationViewSchema,
  objective_scoring: stage5ObjectiveScoringViewSchema,
});

export const gradeModuleEvaluationInputSchema = z.strictObject({
  skill_scores: z.strictObject({
    listening: z.number().min(0).max(100),
    speaking: z.number().min(0).max(100),
    reading: z.number().min(0).max(100),
    writing: z.number().min(0).max(100),
  }),
  overall_score: z.number().min(0).max(100).optional(),
  teacher_feedback: z.string().trim().max(2000).optional(),
});

export const gradeModuleEvaluationOutputSchema = z.strictObject({
  evaluation: pceModuleEvaluationViewSchema,
  adaptation: moduleAdaptationSummarySchema,
  next_module: pceModuleViewSchema.nullable(),
  final_report_package: pcePackageViewSchema.nullable(),
});

export const generateStage6ReportOutputSchema = z.strictObject({
  enrollment_id: id,
  framework_id: id,
  package: pcePackageViewSchema,
  provenance: pcePackageProvenanceSchema,
});

export const competencyReportQuerySchema = z.strictObject({
  enrollment_id: id.optional(),
  student_id: id.optional(),
});

export const studentCompetencyReportOutputSchema = z.strictObject({
  framework_id: id.nullable(),
  enrollment_id: id.nullable(),
  entry_cefr: cefrBandSchema.nullable(),
  target_cefr: cefrBandSchema.nullable(),
  evaluations: z.array(pceModuleEvaluationViewSchema),
  active_evaluation: pceModuleEvaluationViewSchema.nullable(),
  competency_report: pcePackageViewSchema.nullable(),
  continuation_framework_id: id.nullable(),
});

export const startContinuationInputSchema = z.strictObject({
  report_package_id: id.optional(),
});

export const startContinuationOutputSchema = z.strictObject({
  continuation_framework_id: id,
  framework: pceFrameworkViewSchema,
});

export const teacherEnrollmentEvaluationsOutputSchema = z.strictObject({
  enrollment_id: id,
  framework_id: id.nullable(),
  evaluations: z.array(pceModuleEvaluationViewSchema),
});

export type PceValidationReportDto = z.infer<typeof pceValidationReportSchema>;
export type PceLessonView = z.infer<typeof pceLessonViewSchema>;
export type PceModuleView = z.infer<typeof pceModuleViewSchema>;
export type PcePackageItemView = z.infer<typeof pcePackageItemViewSchema>;
export type PcePackageView = z.infer<typeof pcePackageViewSchema>;
export type PceFrameworkView = z.infer<typeof pceFrameworkViewSchema>;
export type StudentPceRoadmapQuery = z.infer<typeof studentPceRoadmapQuerySchema>;
export type StudentPceRoadmapOutput = z.infer<typeof studentPceRoadmapOutputSchema>;
export type GenerateStage1RoadmapOutput = z.infer<typeof generateStage1RoadmapOutputSchema>;
export type PceCitationView = z.infer<typeof pceCitationViewSchema>;
export type TeacherReviewQueueItem = z.infer<typeof teacherReviewQueueItemSchema>;
export type TeacherReviewQueuePackageItem = z.infer<typeof teacherReviewQueuePackageItemSchema>;
export type TeacherReviewQueueOutput = z.infer<typeof teacherReviewQueueOutputSchema>;
export type ReviewPceModuleInput = z.infer<typeof reviewPceModuleInputSchema>;
export type RegeneratePceModuleInput = z.infer<typeof regeneratePceModuleInputSchema>;
export type ReviewPceModuleOutput = z.infer<typeof reviewPceModuleOutputSchema>;
export type LessonPcePackagesOutput = z.infer<typeof lessonPcePackagesOutputSchema>;
export type GenerateLessonPceInput = z.infer<typeof generateLessonPceInputSchema>;
export type GenerateStage3PackageOutput = z.infer<typeof generateStage3PackageOutputSchema>;
export type GenerateStage4PackageOutput = z.infer<typeof generateStage4PackageOutputSchema>;
export type ReviewPcePackageInput = z.infer<typeof reviewPcePackageInputSchema>;
export type ReviewPcePackageOutput = z.infer<typeof reviewPcePackageOutputSchema>;
export type UpdateRemedialPolicyInput = z.infer<typeof updateRemedialPolicyInputSchema>;
export type UpdateRemedialPolicyOutput = z.infer<typeof updateRemedialPolicyOutputSchema>;
export type PceModuleEvaluationView = z.infer<typeof pceModuleEvaluationViewSchema>;
export type Stage5ObjectiveScoringView = z.infer<typeof stage5ObjectiveScoringViewSchema>;
export type GenerateStage5EvalOutput = z.infer<typeof generateStage5EvalOutputSchema>;
export type SubmitModuleEvaluationInput = z.infer<typeof submitModuleEvaluationInputSchema>;
export type SubmitModuleEvaluationOutput = z.infer<typeof submitModuleEvaluationOutputSchema>;
export type GradeModuleEvaluationInput = z.infer<typeof gradeModuleEvaluationInputSchema>;
export type GradeModuleEvaluationOutput = z.infer<typeof gradeModuleEvaluationOutputSchema>;
export type GenerateStage6ReportOutput = z.infer<typeof generateStage6ReportOutputSchema>;
export type CompetencyReportQuery = z.infer<typeof competencyReportQuerySchema>;
export type StudentCompetencyReportOutput = z.infer<typeof studentCompetencyReportOutputSchema>;
export type StartContinuationInput = z.infer<typeof startContinuationInputSchema>;
export type StartContinuationOutput = z.infer<typeof startContinuationOutputSchema>;
export type TeacherEnrollmentEvaluationsOutput = z.infer<
  typeof teacherEnrollmentEvaluationsOutputSchema
>;
