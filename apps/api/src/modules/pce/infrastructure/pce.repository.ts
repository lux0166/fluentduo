import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { isAdminWithAnyPermission } from '../../../shared/authorization/actor';
import { Transaction, type SqlClient } from '../../../shared/database/database';
import { AppError, checkVersion } from '../../../shared/errors/app-error';
import type {
  ContentValidationReport,
  ExamQuestionRubric,
} from '../../exams/content-validation.policy';
import type { AiEvaluationResult } from '../../first-conversation/ai-assessment.types';
import type { ListeningResult, SpeakingResult } from '../../first-conversation/assessment.schemas';
import type { DeepDiagnosticResult } from '../../first-conversation/deep-assessment.types';
import {
  aiProfileSummarySchema,
  conversationAnswers,
  type AiProfileSummary,
  type ConversationAnswers,
} from '../../first-conversation/first-conversation.schemas';
import { SKILLS, type Skill } from '../../learning/learning.public';
import {
  scoreObjectiveStage5Answers,
  type Stage5ObjectiveScoringResult,
  type Stage5StudentAnswerValue,
} from '../domain/difficulty-calibration.policy';
import {
  cefrBandSchema,
  stage5ModuleEvalContentSchema,
  stage6CompetencyReportContentSchema,
  type CefrBand,
  type LearnerEvidenceInput,
  type LearnerGapProfile,
  type ModuleCurriculumDraft,
  type PceAssessmentMode,
  type PceContentReviewStatus,
  type PceContentSourceKind,
  type PceEvaluationStatus,
  type PceFrameworkProvenance,
  type PceFrameworkStatus,
  type PceLessonStatus,
  type PceMasteryDecision,
  type PceModuleStatus,
  type PcePackageProvenance,
  type PcePackageType,
  type PceReviewStatus,
  type PceStage,
  type RankedContentCandidate,
  type RoadmapDraft,
  type Stage3PreLessonContent,
  type Stage4RemedialContent,
  type Stage5ModuleEvalContent,
  type Stage6CompetencyReportContent,
} from '../domain/pce.types';

// A flag rollback must not let a legacy generator replace an approved pilot module.
// Check the current row inside each write, including a concurrent ON CONFLICT.
const replaceableModule = `(curriculum_modules.placement_decision_id IS NULL OR
 (curriculum_modules.synced_plan_id IS NULL AND curriculum_modules.status IN ('outlined','generating','pending_review')))`;

const TS = (column: string, alias: string) =>
  `CASE WHEN ${column} IS NULL THEN NULL ELSE to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END AS ${alias}`;

const SKILL_SET = new Set<string>(SKILLS);

export interface CurriculumFrameworkRow {
  id: string;
  student_id: string;
  enrollment_id: string | null;
  source_assessment_id: string | null;
  assessment_mode: PceAssessmentMode;
  status: PceFrameworkStatus;
  entry_cefr: CefrBand;
  target_cefr: CefrBand;
  learner_profile_json: Record<string, unknown>;
  roadmap_json: Record<string, unknown>;
  validation_report_json: Record<string, unknown>;
  provenance: PceFrameworkProvenance;
  approved_by: string | null;
  approved_at: string | null;
  version: number;
  final_report_package_id?: string | null;
  continuation_framework_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CurriculumModuleRow {
  id: string;
  framework_id: string;
  module_index: number;
  title: string;
  target_cefr: CefrBand;
  learning_objectives_json: string[];
  topics_json: string[];
  status: PceModuleStatus;
  synced_plan_id: string | null;
  approved_by: string | null;
  approved_at: string | null;
  version: number;
  adapted_from_evaluation_id?: string | null;
  adaptation_notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CurriculumLessonRow {
  id: string;
  module_id: string;
  lesson_index: number;
  booked_lesson_id: string | null;
  title: string;
  plan_json: Record<string, unknown>;
  status: PceLessonStatus;
  created_at: string;
  updated_at: string;
}

export interface LearningPackageRow {
  id: string;
  student_id: string;
  enrollment_id: string | null;
  framework_id: string;
  module_id: string | null;
  lesson_id: string | null;
  booked_lesson_id: string | null;
  synced_assignment_id: string | null;
  stage: PceStage;
  package_type: PcePackageType;
  title: string;
  content_json: Record<string, unknown>;
  provenance: PcePackageProvenance;
  validation_report_json: Record<string, unknown>;
  review_status: PceReviewStatus;
  reviewed_by: string | null;
  review_note: string | null;
  reviewed_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface LearningPackageItemWithContentRow {
  id: string;
  package_id: string;
  content_index_id: string | null;
  item_order: number;
  item_kind: string;
  source_origin: 'retrieved' | 'generated';
  payload_json: Record<string, unknown>;
  created_at: string;
  content_source_kind: PceContentSourceKind | null;
  content_title: string | null;
  content_cefr_level: CefrBand | null;
  content_license: string | null;
  content_mime_type: string | null;
  content_r2_key: string | null;
}

export interface LearningContentIndexRow {
  id: string;
  source_kind: PceContentSourceKind;
  source_id: string | null;
  r2_key: string | null;
  mime_type: string;
  title: string;
  summary: string;
  cefr_level: CefrBand;
  skills: string[];
  topics: string[];
  license: string;
  source_metadata: Record<string, unknown> | null;
  validation_summary: Record<string, unknown> | null;
  review_status: PceContentReviewStatus;
}

export interface TeacherReviewQueueRow {
  module: CurriculumModuleRow;
  enrollment_id: string;
  student_id: string;
  student_name: string;
  mentor_id: string;
  course_title: string;
  entry_cefr: CefrBand;
  framework_target_cefr: CefrBand;
  assessment_mode: PceAssessmentMode;
  framework_validation_report_json: Record<string, unknown>;
  framework_learner_profile_json: Record<string, unknown>;
}

export interface ModuleWithContextRow {
  module: CurriculumModuleRow;
  framework_id: string;
  framework_status: PceFrameworkStatus;
  framework_entry_cefr: CefrBand;
  framework_target_cefr: CefrBand;
  framework_learner_profile_json: Record<string, unknown>;
  student_id: string;
  enrollment_id: string | null;
  mentor_id: string | null;
  course_title: string | null;
}

export interface LearnerEvidenceBundle {
  sourceAssessmentId: string | null;
  answers: ConversationAnswers;
  assessmentMode: PceAssessmentMode;
  policySkipReason: string | null;
  courseTitle: string | null;
  recentlyUsedContentIds: string[];
  evidenceInput: LearnerEvidenceInput;
}

export interface Stage1PersistInput {
  studentId: string;
  sourceAssessmentId: string | null;
  assessmentMode: PceAssessmentMode;
  profile: LearnerGapProfile;
  roadmap: RoadmapDraft;
  validationReport: ContentValidationReport;
  provenance: PceFrameworkProvenance;
}

export interface PceGeneratedPackageItem {
  item_kind: string;
  skill: Skill;
  title: string;
  cefr_level: CefrBand;
  instructions: string;
  prompt: string;
  target_topics: string[];
  estimated_minutes: number;
}

export interface Stage2PersistInput {
  deferProfile?: boolean;
  frameworkId: string;
  enrollmentId: string;
  studentId: string;
  profile: LearnerGapProfile;
  moduleDraft: ModuleCurriculumDraft;
  retrievedItems: readonly RankedContentCandidate[];
  generatedItems: readonly PceGeneratedPackageItem[];
  provenance: PcePackageProvenance;
  syllabusValidation: ContentValidationReport;
  practiceValidation: ContentValidationReport;
  rubric: ExamQuestionRubric;
  moduleId?: string | null | undefined;
  adaptedFromEvaluationId?: string | null | undefined;
  adaptationNotes?: string | null | undefined;
}

export interface LessonNoteSnapshot {
  summary: string;
  strengths: string;
  improvements: string;
}

export interface LessonErrorItemSnapshot {
  id: string;
  sequence_no: number;
  category: 'pronunciation' | 'grammar' | 'vocabulary' | 'fluency';
  learner_expression: string;
  corrected_expression: string;
  explanation: string;
}

export interface LessonTakeawaySnapshot {
  id: string;
  sequence_no: number;
  phrase: string;
  usage_note: string;
}

export interface LessonGenerationContext {
  lesson: {
    id: string;
    enrollment_id: string;
    teacher_id: string;
    student_id: string;
    student_name: string;
    starts_at: string;
    ends_at: string;
    duration_minutes: number;
    status: string;
  };
  enrollment: {
    id: string;
    mentor_id: string;
    auto_release_remedial: boolean;
    course_title: string;
    status: string;
  };
  framework: CurriculumFrameworkRow | null;
  module: CurriculumModuleRow | null;
  curriculum_lesson: CurriculumLessonRow | null;
  lesson_note: LessonNoteSnapshot | null;
  error_items: LessonErrorItemSnapshot[];
  takeaways: LessonTakeawaySnapshot[];
  recently_used_content_ids: string[];
}

export interface Stage3PersistInput {
  bookedLessonId: string;
  enrollmentId: string;
  studentId: string;
  frameworkId: string;
  moduleId: string | null;
  curriculumLessonId: string | null;
  title: string;
  content: Stage3PreLessonContent;
  retrievedItems: readonly RankedContentCandidate[];
  provenance: PcePackageProvenance;
  validationReport: ContentValidationReport;
}

export interface Stage4PersistInput {
  bookedLessonId: string;
  enrollmentId: string;
  studentId: string;
  teacherId: string;
  frameworkId: string;
  moduleId: string | null;
  curriculumLessonId: string | null;
  title: string;
  content: Stage4RemedialContent;
  rubric: ExamQuestionRubric;
  retrievedItems: readonly RankedContentCandidate[];
  provenance: PcePackageProvenance;
  validationReport: ContentValidationReport;
  autoRelease: boolean;
  now?: Date | undefined;
}

export interface LessonPcePackagesResult {
  lesson_id: string;
  enrollment_id: string;
  teacher_id: string;
  student_id: string;
  auto_release_remedial: boolean;
  can_see_drafts: boolean;
  packages: LearningPackageRow[];
}

export interface TeacherPendingPackageRow {
  package: LearningPackageRow;
  booked_lesson_id: string | null;
  lesson_starts_at: string | null;
  enrollment_id: string;
  student_id: string;
  student_name: string;
  course_title: string;
  auto_release_remedial: boolean;
}

export interface PackageWithContextRow {
  package: LearningPackageRow;
  mentor_id: string | null;
  lesson_teacher_id: string | null;
  enrollment_status: string | null;
}

export interface ReviewLearningPackageInput {
  action: 'approve' | 'reject';
  expected_version: number;
  title?: string | undefined;
  review_note?: string | undefined;
  content?: Record<string, unknown> | undefined;
  validation_report?: ContentValidationReport | undefined;
  now: Date;
  isAdmin?: boolean | undefined;
}

export interface PceModuleEvaluationRow {
  id: string;
  framework_id: string;
  module_id: string;
  enrollment_id: string;
  student_id: string;
  package_id: string | null;
  status: PceEvaluationStatus;
  student_answers_json: Record<string, unknown>;
  skill_scores_json: Record<string, unknown>;
  overall_score: number | null;
  achieved_cefr: CefrBand | null;
  mastery_decision: PceMasteryDecision | null;
  adaptation_summary_json: Record<string, unknown>;
  next_module_id: string | null;
  teacher_feedback: string | null;
  graded_by: string | null;
  submitted_at: string | null;
  graded_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ModuleEvaluationContext {
  module: CurriculumModuleRow;
  framework: CurriculumFrameworkRow;
  enrollment: {
    id: string;
    mentor_id: string;
    student_id: string;
    student_name: string;
    course_title: string;
    status: string;
  };
  framework_modules: CurriculumModuleRow[];
  completed_lessons_count: number;
  prior_evaluations: PceModuleEvaluationRow[];
  recently_used_content_ids: string[];
}

export interface EnrollmentStage6Context {
  enrollment: {
    id: string;
    mentor_id: string;
    student_id: string;
    student_name: string;
    course_title: string;
    status: string;
  };
  framework: CurriculumFrameworkRow | null;
  modules: CurriculumModuleRow[];
  evaluations: PceModuleEvaluationRow[];
  completed_lessons_count: number;
  recently_used_content_ids: string[];
}

export interface Stage5PersistInput {
  frameworkId: string;
  moduleId: string;
  enrollmentId: string;
  studentId: string;
  title: string;
  content: Stage5ModuleEvalContent;
  rubric: ExamQuestionRubric;
  retrievedItems: readonly RankedContentCandidate[];
  provenance: PcePackageProvenance;
  validationReport: ContentValidationReport;
}

export interface EvaluationWithContextRow {
  evaluation: PceModuleEvaluationRow;
  mentor_id: string;
  module_index: number;
  module_title: string;
  module_target_cefr: CefrBand;
  module_topics_json: string[];
  package_content_json: Record<string, unknown> | null;
}

export interface GradeModuleEvaluationRepoInput {
  skillScores: Record<Skill, number>;
  overallScore: number;
  achievedCefr: CefrBand;
  masteryDecision: PceMasteryDecision;
  adaptationSummary: Record<string, unknown>;
  teacherFeedback: string | null;
  now: Date;
  isAdmin?: boolean | undefined;
}

export interface AdaptedNextModulePersistInput {
  evaluationId: string;
  frameworkId: string;
  enrollmentId: string;
  studentId: string;
  profile: LearnerGapProfile;
  moduleDraft: ModuleCurriculumDraft;
  adaptationNotes: string;
  retrievedItems: readonly RankedContentCandidate[];
  generatedItems: readonly PceGeneratedPackageItem[];
  provenance: PcePackageProvenance;
  syllabusValidation: ContentValidationReport;
  practiceValidation: ContentValidationReport;
  rubric: ExamQuestionRubric;
}

export interface Stage6PersistInput {
  frameworkId: string;
  enrollmentId: string;
  studentId: string;
  title: string;
  content: Stage6CompetencyReportContent;
  retrievedItems: readonly RankedContentCandidate[];
  provenance: PcePackageProvenance;
  validationReport: ContentValidationReport;
}

export interface StudentCompetencyReportRepoResult {
  framework: CurriculumFrameworkRow | null;
  evaluations: PceModuleEvaluationRow[];
  competency_report: LearningPackageRow | null;
  can_see_drafts: boolean;
}

function formatRemedialAssignmentInstructions(
  title: string,
  content: Record<string, unknown>,
): string {
  const lines: string[] = [];
  const summary = typeof content['summary'] === 'string' ? content['summary'].trim() : '';
  if (summary) {
    lines.push(summary);
  } else {
    lines.push(title);
  }
  const rawDrills = Array.isArray(content['drills']) ? content['drills'] : [];
  for (const [idx, item] of rawDrills.entries()) {
    if (!item || typeof item !== 'object') continue;
    const drill = item as Record<string, unknown>;
    const drillTitle = typeof drill['title'] === 'string' ? drill['title'].trim() : '';
    const instructions =
      typeof drill['instructions'] === 'string' ? drill['instructions'].trim() : '';
    const prompt = typeof drill['prompt'] === 'string' ? drill['prompt'].trim() : '';
    const parts = [
      `${idx + 1}. ${drillTitle || `Bài luyện ${idx + 1}`}`,
      instructions,
      prompt ? `Yêu cầu: ${prompt}` : '',
    ].filter(Boolean);
    lines.push(parts.join('\n'));
  }
  return lines.join('\n\n').slice(0, 3800);
}

@Injectable()
export class PceRepository {
  async loadLearnerEvidence(
    sql: SqlClient,
    studentId: string,
    enrollmentId?: string | null,
  ): Promise<LearnerEvidenceBundle> {
    // Pool reads can overlap. Approval uses one transaction connection.
    let previous: Promise<unknown> = Promise.resolve();
    const query = <T extends object>(statement: string, values: readonly unknown[]) => {
      if (!(sql instanceof Transaction)) return sql.query<T>(statement, values);
      const pending = previous.then(() => sql.query<T>(statement, values));
      previous = pending;
      return pending;
    };
    const [sessionRes, assessmentRes, recentExamsRes, recentContentRes] = await Promise.all([
      query<{
        answers: unknown;
        assessment_mode: PceAssessmentMode | null;
        policy_skip_reason: string | null;
      }>(
        `SELECT answers, assessment_mode, policy_skip_reason
         FROM first_conversation_sessions
         WHERE student_id = $1`,
        [studentId],
      ),
      query<{
        student_id: string;
        blueprint: string;
        listening_result: ListeningResult | null;
        speaking_result: SpeakingResult | null;
        diagnostic_result: DeepDiagnosticResult | null;
        ai_evaluation: AiEvaluationResult | null;
      }>(
        `SELECT student_id, blueprint, listening_result, speaking_result, diagnostic_result, ai_evaluation
         FROM first_conversation_assessments
         WHERE student_id = $1`,
        [studentId],
      ),
      query<{
        percent_score: number;
        cefr_level: string;
        focus_skills: string[] | null;
      }>(
        `SELECT a.percent_score::float8 AS percent_score, ep.cefr_level, ep.focus_skills
         FROM exam_attempts a
         JOIN exam_papers ep ON ep.id = a.paper_id
         WHERE a.student_id = $1
           AND a.status IN ('submitted', 'graded')
         ORDER BY a.started_at DESC, a.id DESC
         LIMIT 10`,
        [studentId],
      ),
      query<{ content_index_id: string }>(
        `SELECT DISTINCT lpi.content_index_id
         FROM learning_package_items lpi
         JOIN learning_packages lp ON lp.id = lpi.package_id
         WHERE lp.student_id = $1
           AND lpi.content_index_id IS NOT NULL
         LIMIT 50`,
        [studentId],
      ),
    ]);

    const sessionRow = sessionRes.rows[0] ?? null;
    const parsedAnswers = conversationAnswers.safeParse(sessionRow?.answers ?? {});
    const answers: ConversationAnswers = parsedAnswers.success ? parsedAnswers.data : {};
    const assessmentRow = assessmentRes.rows[0] ?? null;

    let assessmentMode: PceAssessmentMode = sessionRow?.assessment_mode ?? 'full';
    if (assessmentRow?.ai_evaluation) {
      assessmentMode = 'ai_unique';
    } else if (
      !sessionRow &&
      assessmentRow &&
      !assessmentRow.diagnostic_result &&
      assessmentRow.listening_result
    ) {
      assessmentMode = 'quick';
    }

    const recentExamScores: NonNullable<LearnerEvidenceInput['recent_exam_scores']> = [];
    for (const row of recentExamsRes.rows) {
      const cefrParsed = cefrBandSchema.safeParse(row.cefr_level);
      const skills = Array.isArray(row.focus_skills)
        ? row.focus_skills.filter((s): s is Skill => SKILL_SET.has(s))
        : [];
      for (const skill of skills.length > 0 ? skills : (['reading'] as const)) {
        if (recentExamScores.length >= 20) break;
        recentExamScores.push({
          skill,
          percent: Math.max(0, Math.min(100, Number(row.percent_score) || 0)),
          ...(cefrParsed.success ? { cefr_level: cefrParsed.data } : {}),
        });
      }
    }

    let courseTitle: string | null = null;
    let kgErrors: LearnerEvidenceInput['kg_errors'] = undefined;
    let fsrsSummary: LearnerEvidenceInput['fsrs_summary'] = undefined;

    if (enrollmentId) {
      const [enrRes, errRes, fsrsRes] = await Promise.all([
        query<{ course_title_snapshot: string }>(
          `SELECT course_title_snapshot FROM enrollments WHERE id = $1`,
          [enrollmentId],
        ),
        query<{
          category: 'pronunciation' | 'grammar' | 'vocabulary' | 'fluency';
          pattern: string;
          cnt: number;
        }>(
          `SELECT ei.category,
                  COALESCE(NULLIF(BTRIM(ei.corrected_expression), ''), ei.learner_expression) AS pattern,
                  COUNT(*)::int AS cnt
           FROM lesson_error_items ei
           JOIN lesson_notes ln ON ln.lesson_id = ei.lesson_id
           JOIN lessons l ON l.id = ln.lesson_id
           WHERE l.enrollment_id = $1 AND l.status = 'completed'
           GROUP BY ei.category, 2
           ORDER BY cnt DESC, 2 ASC
           LIMIT 15`,
          [enrollmentId],
        ),
        query<{
          avg_stability: number | null;
          due_count: number;
          at_risk_count: number;
        }>(
          `SELECT AVG(fsrs_stability)::float8 AS avg_stability,
                  COUNT(*) FILTER (WHERE status = 'active' AND due_at <= CURRENT_TIMESTAMP)::int AS due_count,
                  COUNT(*) FILTER (WHERE status = 'active' AND (lapses >= 2 OR fsrs_state = 'relearning'))::int AS at_risk_count
           FROM ai_practice_review_cards
           WHERE enrollment_id = $1 AND status <> 'archived'`,
          [enrollmentId],
        ),
      ]);
      courseTitle = enrRes.rows[0]?.course_title_snapshot ?? null;
      if (errRes.rows.length > 0) {
        kgErrors = errRes.rows
          .filter((r) => r.pattern && r.pattern.trim().length > 0)
          .map((r) => ({
            category: r.category,
            pattern: r.pattern.trim().slice(0, 280),
            count: Math.max(1, Math.min(100, Number(r.cnt) || 1)),
          }));
      }
      const fsrsRow = fsrsRes.rows[0];
      if (
        fsrsRow &&
        (fsrsRow.due_count > 0 || fsrsRow.at_risk_count > 0 || fsrsRow.avg_stability !== null)
      ) {
        fsrsSummary = {
          avg_stability_days: fsrsRow.avg_stability,
          due_count: Number(fsrsRow.due_count) || 0,
          at_risk_count: Number(fsrsRow.at_risk_count) || 0,
        };
      }
    }

    const evidenceInput: LearnerEvidenceInput = {
      student_id: studentId,
      assessment_mode: assessmentMode,
      deep_diagnostic: assessmentRow?.diagnostic_result ?? null,
      ai_evaluation: assessmentRow?.ai_evaluation ?? null,
      quick_check:
        assessmentRow && (assessmentRow.listening_result || assessmentRow.speaking_result)
          ? {
              listening_result: assessmentRow.listening_result,
              speaking_result: assessmentRow.speaking_result,
            }
          : null,
      policy_skip:
        assessmentMode === 'policy_skip' ||
        answers.declared_certificate ||
        sessionRow?.policy_skip_reason
          ? {
              declared_certificate: answers.declared_certificate ?? null,
              skip_reason: sessionRow?.policy_skip_reason ?? null,
            }
          : null,
      interview: {
        goal: answers.goal ?? null,
        target_band: answers.target_band ?? null,
        scenario: answers.scenario ?? null,
        scenario_choice: answers.scenario_choice ?? null,
        barrier: answers.barrier ?? null,
        deadline: answers.deadline ?? null,
        capacity: answers.capacity ?? null,
      },
      ...(kgErrors ? { kg_errors: kgErrors } : {}),
      ...(fsrsSummary ? { fsrs_summary: fsrsSummary } : {}),
      ...(recentExamScores.length > 0 ? { recent_exam_scores: recentExamScores } : {}),
    };

    return {
      sourceAssessmentId: assessmentRow ? assessmentRow.student_id : null,
      answers,
      assessmentMode,
      policySkipReason: sessionRow?.policy_skip_reason ?? null,
      courseTitle,
      recentlyUsedContentIds: recentContentRes.rows.map((r) => r.content_index_id),
      evidenceInput,
    };
  }

  async upsertStage1Framework(
    sql: SqlClient,
    input: Stage1PersistInput,
  ): Promise<{ frameworkId: string; moduleIds: string[]; packageId: string }> {
    await sql.query(
      `UPDATE curriculum_frameworks
       SET status = 'superseded', version = version + 1, updated_at = CURRENT_TIMESTAMP
       WHERE student_id = $1
         AND enrollment_id IS NULL
         AND status = 'draft_preview'`,
      [input.studentId],
    );

    const frameworkId = randomUUID();
    await sql.query(
      `INSERT INTO curriculum_frameworks (
         id, student_id, enrollment_id, source_assessment_id, assessment_mode,
         status, entry_cefr, target_cefr, learner_profile_json, roadmap_json,
         validation_report_json, provenance
       ) VALUES (
         $1, $2, NULL, $3, $4,
         'draft_preview', $5, $6, $7::jsonb, $8::jsonb,
         $9::jsonb, $10
       )`,
      [
        frameworkId,
        input.studentId,
        input.sourceAssessmentId,
        input.assessmentMode,
        input.profile.entry_cefr,
        input.profile.target_cefr,
        JSON.stringify(input.profile),
        JSON.stringify(input.roadmap),
        JSON.stringify(input.validationReport),
        input.provenance,
      ],
    );

    const moduleIds: string[] = [];
    for (const outline of input.roadmap.module_outlines) {
      const modId = randomUUID();
      await sql.query(
        `INSERT INTO curriculum_modules (
           id, framework_id, module_index, title, target_cefr,
           learning_objectives_json, topics_json, status
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6::jsonb, $7::jsonb, 'outlined'
         )`,
        [
          modId,
          frameworkId,
          outline.module_index,
          outline.title.slice(0, 200),
          outline.target_cefr,
          JSON.stringify(outline.learning_objectives),
          JSON.stringify(outline.topics),
        ],
      );
      moduleIds.push(modId);
    }

    const packageId = randomUUID();
    const pkgProvenance: PcePackageProvenance =
      input.provenance === 'ai_live' ? 'ai_only' : 'deterministic_fallback';
    await sql.query(
      `INSERT INTO learning_packages (
         id, student_id, enrollment_id, framework_id, module_id, lesson_id,
         stage, package_type, title, content_json, provenance,
         validation_report_json, review_status
       ) VALUES (
         $1, $2, NULL, $3, NULL, NULL,
         'stage_1_roadmap', 'syllabus', $4, $5::jsonb, $6,
         $7::jsonb, 'preview_only'
       )`,
      [
        packageId,
        input.studentId,
        frameworkId,
        input.roadmap.title.slice(0, 200),
        JSON.stringify({
          roadmap: input.roadmap,
          disclaimer: input.roadmap.disclaimer,
        }),
        pkgProvenance,
        JSON.stringify(input.validationReport),
      ],
    );

    return { frameworkId, moduleIds, packageId };
  }

  async updateSessionAiProfileSummary(
    sql: SqlClient,
    studentId: string,
    summary: AiProfileSummary,
  ): Promise<void> {
    await sql.query(
      `UPDATE first_conversation_sessions
       SET ai_profile_summary = $2::jsonb
       WHERE student_id = $1`,
      [studentId, JSON.stringify(summary)],
    );
  }

  async findSessionAiProfileSummary(
    sql: SqlClient,
    studentId: string,
  ): Promise<AiProfileSummary | null> {
    const res = await sql.query<{ ai_profile_summary: unknown }>(
      `SELECT ai_profile_summary
       FROM first_conversation_sessions
       WHERE student_id = $1
       LIMIT 1`,
      [studentId],
    );
    const raw = res.rows[0]?.ai_profile_summary;
    if (!raw || typeof raw !== 'object') return null;
    const parsed = aiProfileSummarySchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  }

  async findLatestFrameworkForStudent(
    sql: SqlClient,
    studentId: string,
  ): Promise<CurriculumFrameworkRow | null> {
    const res = await sql.query<CurriculumFrameworkRow>(
      `SELECT id, student_id, enrollment_id, source_assessment_id, assessment_mode, status,
              entry_cefr, target_cefr, learner_profile_json, roadmap_json,
              validation_report_json, provenance, approved_by,
              ${TS('approved_at', 'approved_at')},
              version, final_report_package_id, continuation_framework_id,
              ${TS('created_at', 'created_at')},
              ${TS('updated_at', 'updated_at')}
       FROM curriculum_frameworks
       WHERE student_id = $1
         AND status <> 'superseded'
       ORDER BY (enrollment_id IS NOT NULL) DESC,
                (status IN ('active', 'approved', 'pending_review')) DESC,
                created_at DESC,
                id DESC
       LIMIT 1`,
      [studentId],
    );
    return res.rows[0] ?? null;
  }

  async findLatestUnboundDraftFrameworkForStudent(
    sql: SqlClient,
    studentId: string,
  ): Promise<CurriculumFrameworkRow | null> {
    const res = await sql.query<CurriculumFrameworkRow>(
      `SELECT id, student_id, enrollment_id, source_assessment_id, assessment_mode, status,
              entry_cefr, target_cefr, learner_profile_json, roadmap_json,
              validation_report_json, provenance, approved_by,
              ${TS('approved_at', 'approved_at')},
              version, final_report_package_id, continuation_framework_id,
              ${TS('created_at', 'created_at')},
              ${TS('updated_at', 'updated_at')}
       FROM curriculum_frameworks
       WHERE student_id = $1
         AND enrollment_id IS NULL
         AND status = 'draft_preview'
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [studentId],
    );
    return res.rows[0] ?? null;
  }

  async findFrameworkByEnrollment(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<CurriculumFrameworkRow | null> {
    const res = await sql.query<CurriculumFrameworkRow>(
      `SELECT id, student_id, enrollment_id, source_assessment_id, assessment_mode, status,
              entry_cefr, target_cefr, learner_profile_json, roadmap_json,
              validation_report_json, provenance, approved_by,
              ${TS('approved_at', 'approved_at')},
              version, final_report_package_id, continuation_framework_id,
              ${TS('created_at', 'created_at')},
              ${TS('updated_at', 'updated_at')}
       FROM curriculum_frameworks
       WHERE enrollment_id = $1
         AND status <> 'superseded'
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [enrollmentId],
    );
    return res.rows[0] ?? null;
  }

  async findTrialFrameworkForStudent(
    sql: SqlClient,
    studentId: string,
    excludeEnrollmentId: string,
  ): Promise<CurriculumFrameworkRow | null> {
    const res = await sql.query<CurriculumFrameworkRow>(
      `SELECT f.id, f.student_id, f.enrollment_id, f.source_assessment_id, f.assessment_mode,
              f.status, f.entry_cefr, f.target_cefr, f.learner_profile_json, f.roadmap_json,
              f.validation_report_json, f.provenance, f.approved_by,
              ${TS('f.approved_at', 'approved_at')},
              f.version, f.final_report_package_id, f.continuation_framework_id,
              ${TS('f.created_at', 'created_at')},
              ${TS('f.updated_at', 'updated_at')}
       FROM curriculum_frameworks f
       JOIN enrollment_requests r ON r.enrollment_id = f.enrollment_id
       WHERE f.student_id = $1
         AND f.enrollment_id IS NOT NULL
         AND f.enrollment_id <> $2
         AND r.request_kind = 'trial'
         AND f.status <> 'superseded'
       ORDER BY f.created_at DESC, f.id DESC
       LIMIT 1`,
      [studentId, excludeEnrollmentId],
    );
    return res.rows[0] ?? null;
  }

  async transferFrameworkToEnrollment(
    sql: SqlClient,
    frameworkId: string,
    fromEnrollmentId: string,
    toEnrollmentId: string,
  ): Promise<void> {
    // Lock both enrollments in deterministic UUID order to prevent deadlocks with concurrent
    // module approvals on fromEnrollmentId and serialize learning_plans revisions on toEnrollmentId.
    const lockOrder = [fromEnrollmentId, toEnrollmentId].sort();
    await sql.query(
      'SELECT id FROM enrollments WHERE id = ANY($1::uuid[]) ORDER BY id ASC FOR UPDATE',
      [lockOrder],
    );

    const res = await sql.query<{ id: string }>(
      `UPDATE curriculum_frameworks
       SET enrollment_id = $3,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
         AND enrollment_id = $2
       RETURNING id`,
      [frameworkId, fromEnrollmentId, toEnrollmentId],
    );
    if (res.rows.length === 0) {
      throw new AppError(409, 'INVALID_STATE');
    }

    await sql.query(
      `UPDATE learning_packages
       SET enrollment_id = $3,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE framework_id = $1
         AND (enrollment_id = $2 OR enrollment_id IS NULL)`,
      [frameworkId, fromEnrollmentId, toEnrollmentId],
    );

    await sql.query(
      `UPDATE pce_module_evaluations
       SET enrollment_id = $3,
           updated_at = CURRENT_TIMESTAMP
       WHERE framework_id = $1
         AND enrollment_id = $2`,
      [frameworkId, fromEnrollmentId, toEnrollmentId],
    );

    const plansToTransfer = (
      await sql.query<{ id: string; status: string }>(
        `SELECT lp.id, lp.status
         FROM learning_plans lp
         WHERE lp.enrollment_id = $2
           AND lp.id IN (
             SELECT cm.synced_plan_id
             FROM curriculum_modules cm
             WHERE cm.framework_id = $1
               AND cm.synced_plan_id IS NOT NULL
           )
         ORDER BY lp.revision ASC, lp.created_at ASC, lp.id ASC
         FOR UPDATE OF lp`,
        [frameworkId, fromEnrollmentId],
      )
    ).rows;

    if (plansToTransfer.length > 0) {
      if (plansToTransfer.some((plan) => plan.status === 'published')) {
        await sql.query(
          `UPDATE learning_plans
           SET status = 'retired', version = version + 1
           WHERE enrollment_id = $1
             AND status = 'published'`,
          [toEnrollmentId],
        );
      }
      const maxRevRes = await sql.query<{ max_rev: number }>(
        `SELECT COALESCE(MAX(revision), 0)::int AS max_rev
         FROM learning_plans
         WHERE enrollment_id = $1`,
        [toEnrollmentId],
      );
      let nextRevision = Number(maxRevRes.rows[0]?.max_rev ?? 0);
      for (const plan of plansToTransfer) {
        nextRevision += 1;
        await sql.query(
          `UPDATE learning_plans
           SET enrollment_id = $2,
               revision = $3,
               version = version + 1
           WHERE id = $1`,
          [plan.id, toEnrollmentId, nextRevision],
        );
      }
    }
  }

  async findFrameworkById(
    sql: SqlClient,
    frameworkId: string,
    lock = false,
  ): Promise<CurriculumFrameworkRow | null> {
    const res = await sql.query<CurriculumFrameworkRow>(
      `SELECT id, student_id, enrollment_id, source_assessment_id, assessment_mode, status,
              entry_cefr, target_cefr, learner_profile_json, roadmap_json,
              validation_report_json, provenance, approved_by,
              ${TS('approved_at', 'approved_at')},
              version, final_report_package_id, continuation_framework_id,
              ${TS('created_at', 'created_at')},
              ${TS('updated_at', 'updated_at')}
       FROM curriculum_frameworks
       WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
      [frameworkId],
    );
    return res.rows[0] ?? null;
  }

  async bindFrameworkToEnrollment(
    sql: SqlClient,
    frameworkId: string,
    enrollmentId: string,
  ): Promise<void> {
    const res = await sql.query<{ id: string }>(
      `UPDATE curriculum_frameworks
       SET enrollment_id = $2,
           status = CASE WHEN status = 'draft_preview' THEN 'pending_review' ELSE status END,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
         AND (enrollment_id IS NULL OR enrollment_id = $2)
       RETURNING id`,
      [frameworkId, enrollmentId],
    );
    if (res.rows.length === 0) {
      throw new AppError(409, 'INVALID_STATE');
    }
  }

  // Called before generation and again under the write transaction. The
  // framework lock also serializes two generators targeting an empty slot.
  async placementDraftVersion(
    sql: SqlClient,
    frameworkId: string,
    enrollment: string,
    student: string,
    index: number,
    lock = false,
  ) {
    const framework = await sql.query(
      `SELECT id FROM curriculum_frameworks WHERE id=$1 AND enrollment_id=$2 AND student_id=$3 AND status<>'superseded' ${lock ? 'FOR UPDATE' : ''}`,
      [frameworkId, enrollment, student],
    );
    if (!framework.rowCount) throw new AppError(409, 'VERSION_CONFLICT');
    const row = (
      await sql.query<{
        id: string;
        version: number;
        status: string;
        synced_plan_id: string | null;
      }>(
        `SELECT id,status,version,synced_plan_id FROM curriculum_modules WHERE framework_id=$1 AND module_index=$2 ${lock ? 'FOR UPDATE' : ''}`,
        [frameworkId, index],
      )
    ).rows[0];
    if (!row) return null;
    if (!['outlined', 'pending_review', 'generating'].includes(row.status) || row.synced_plan_id)
      throw new AppError(409, 'IMMUTABLE_PUBLISHED');
    const lessons = await sql.query<{ status: string }>(
      `SELECT status FROM curriculum_lessons WHERE module_id=$1 ${lock ? 'FOR UPDATE' : ''}`,
      [row.id],
    );
    if (lessons.rows.some((l) => l.status === 'delivered' || l.status === 'approved'))
      throw new AppError(409, 'IMMUTABLE_PUBLISHED');
    return row.id + ':' + row.version;
  }

  async saveStage2ModuleArtifacts(
    sql: SqlClient,
    input: Stage2PersistInput,
  ): Promise<{ moduleId: string; lessonIds: string[]; packageIds: string[] }> {
    const modDraft = input.moduleDraft;
    let moduleId: string | undefined;

    if (input.moduleId) {
      const updateRes = await sql.query<{ id: string }>(
        `UPDATE curriculum_modules
         SET title = $3,
             target_cefr = $4,
             learning_objectives_json = $5::jsonb,
             topics_json = $6::jsonb,
             adapted_from_evaluation_id = COALESCE($7, adapted_from_evaluation_id),
             adaptation_notes = COALESCE($8, adaptation_notes),
             status = 'pending_review',
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
           AND framework_id = $2 AND ${replaceableModule}
         RETURNING id`,
        [
          input.moduleId,
          input.frameworkId,
          modDraft.title.slice(0, 200),
          modDraft.target_cefr,
          JSON.stringify(modDraft.learning_objectives),
          JSON.stringify(modDraft.topics),
          input.adaptedFromEvaluationId ?? null,
          input.adaptationNotes ?? null,
        ],
      );
      moduleId = updateRes.rows[0]?.id;
      if (!moduleId) throw new AppError(409, 'IMMUTABLE_PUBLISHED');
    }

    if (!moduleId) {
      const moduleRes = await sql.query<{ id: string }>(
        `INSERT INTO curriculum_modules (
           id, framework_id, module_index, title, target_cefr,
           learning_objectives_json, topics_json, status,
           adapted_from_evaluation_id, adaptation_notes
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6::jsonb, $7::jsonb, 'pending_review',
           $8, $9
         )
         ON CONFLICT (framework_id, module_index) DO UPDATE
         SET title = EXCLUDED.title,
             target_cefr = EXCLUDED.target_cefr,
             learning_objectives_json = EXCLUDED.learning_objectives_json,
             topics_json = EXCLUDED.topics_json,
             adapted_from_evaluation_id = COALESCE(EXCLUDED.adapted_from_evaluation_id, curriculum_modules.adapted_from_evaluation_id),
             adaptation_notes = COALESCE(EXCLUDED.adaptation_notes, curriculum_modules.adaptation_notes),
             status = 'pending_review',
             version = curriculum_modules.version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE ${replaceableModule}
         RETURNING id`,
        [
          input.moduleId ?? randomUUID(),
          input.frameworkId,
          modDraft.module_index,
          modDraft.title.slice(0, 200),
          modDraft.target_cefr,
          JSON.stringify(modDraft.learning_objectives),
          JSON.stringify(modDraft.topics),
          input.adaptedFromEvaluationId ?? null,
          input.adaptationNotes ?? null,
        ],
      );
      moduleId = moduleRes.rows[0]?.id;
    }

    if (!moduleId) {
      throw new AppError(409, 'IMMUTABLE_PUBLISHED');
    }

    // Replace draft lessons cleanly on Stage 2 generation / regeneration
    await sql.query(`DELETE FROM curriculum_lessons WHERE module_id = $1`, [moduleId]);

    const lessonIds: string[] = [];
    for (const lesson of modDraft.lessons) {
      const lessonId = randomUUID();
      await sql.query(
        `INSERT INTO curriculum_lessons (
           id, module_id, lesson_index, title, plan_json, status
         ) VALUES (
           $1, $2, $3, $4, $5::jsonb, 'pending_review'
         )`,
        [
          lessonId,
          moduleId,
          lesson.lesson_index,
          lesson.title.slice(0, 200),
          JSON.stringify({
            target_cefr: lesson.target_cefr,
            focus_skills: lesson.focus_skills,
            duration_minutes: lesson.duration_minutes,
            learning_objectives: lesson.learning_objectives,
            topics: lesson.topics,
            warm_up: lesson.warm_up,
            core_tasks: lesson.core_tasks,
            wrap_up: lesson.wrap_up,
            ...(lesson.homework_hint ? { homework_hint: lesson.homework_hint } : {}),
          }),
        ],
      );
      lessonIds.push(lessonId);
    }

    // Retire any prior pending Stage 2 packages for this module so the teacher sees the latest clean draft
    await sql.query(
      `UPDATE learning_packages
       SET review_status = 'rejected',
           review_note = COALESCE(review_note, 'Replaced by regenerated Module draft'),
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE module_id = $1
         AND stage = 'stage_2_module'
         AND review_status = 'pending_review'`,
      [moduleId],
    );

    const syllabusPkgId = randomUUID();
    await sql.query(
      `INSERT INTO learning_packages (
         id, student_id, enrollment_id, framework_id, module_id, lesson_id,
         stage, package_type, title, content_json, provenance,
         validation_report_json, review_status
       ) VALUES (
         $1, $2, $3, $4, $5, NULL,
         'stage_2_module', 'syllabus', $6, $7::jsonb, $8,
         $9::jsonb, 'pending_review'
       )`,
      [
        syllabusPkgId,
        input.studentId,
        input.enrollmentId,
        input.frameworkId,
        moduleId,
        `Giáo trình ${modDraft.title}`.slice(0, 200),
        JSON.stringify({
          summary: modDraft.summary,
          entry_cefr: modDraft.entry_cefr,
          target_cefr: modDraft.target_cefr,
          scaffolding_level: modDraft.scaffolding_level,
          estimated_weeks: modDraft.estimated_weeks,
          learning_objectives: modDraft.learning_objectives,
          topics: modDraft.topics,
          focus_skills: modDraft.focus_skills,
          lessons_count: modDraft.lessons.length,
        }),
        input.provenance,
        JSON.stringify(input.syllabusValidation),
      ],
    );

    const practicePkgId = randomUUID();
    await sql.query(
      `INSERT INTO learning_packages (
         id, student_id, enrollment_id, framework_id, module_id, lesson_id,
         stage, package_type, title, content_json, provenance,
         validation_report_json, review_status
       ) VALUES (
         $1, $2, $3, $4, $5, NULL,
         'stage_2_module', 'practice', $6, $7::jsonb, $8,
         $9::jsonb, 'pending_review'
       )`,
      [
        practicePkgId,
        input.studentId,
        input.enrollmentId,
        input.frameworkId,
        moduleId,
        `Học liệu & bài luyện tập ${modDraft.title}`.slice(0, 200),
        JSON.stringify({
          target_cefr: modDraft.target_cefr,
          retrieved_count: input.retrievedItems.length,
          generated_count: input.generatedItems.length,
          rubric: input.rubric,
        }),
        input.provenance,
        JSON.stringify(input.practiceValidation),
      ],
    );

    let itemOrder = 0;
    for (const candidate of input.retrievedItems) {
      await sql.query(
        `INSERT INTO learning_package_items (
           id, package_id, content_index_id, item_order, item_kind, source_origin, payload_json
         ) VALUES (
           $1, $2, $3, $4, $5, 'retrieved', $6::jsonb
         )`,
        [
          randomUUID(),
          practicePkgId,
          candidate.entry.id,
          itemOrder,
          candidate.entry.mime_type.startsWith('audio/')
            ? 'audio_dialogue'
            : candidate.entry.source_kind,
          JSON.stringify({
            title: candidate.entry.title,
            summary: candidate.entry.summary ?? '',
            cefr_level: candidate.entry.cefr_level,
            matched_skills: candidate.matched_skills,
            matched_topics: candidate.matched_topics,
            license: candidate.entry.license,
            score: candidate.score,
          }),
        ],
      );
      itemOrder += 1;
    }

    for (const generated of input.generatedItems) {
      await sql.query(
        `INSERT INTO learning_package_items (
           id, package_id, content_index_id, item_order, item_kind, source_origin, payload_json
         ) VALUES (
           $1, $2, NULL, $3, $4, 'generated', $5::jsonb
         )`,
        [
          randomUUID(),
          practicePkgId,
          itemOrder,
          generated.item_kind.slice(0, 64),
          JSON.stringify({
            title: generated.title,
            skill: generated.skill,
            cefr_level: generated.cefr_level,
            instructions: generated.instructions,
            prompt: generated.prompt,
            target_topics: generated.target_topics,
            estimated_minutes: generated.estimated_minutes,
          }),
        ],
      );
      itemOrder += 1;
    }

    if (!input.deferProfile)
      await sql.query(
        `UPDATE curriculum_frameworks
       SET learner_profile_json = $2::jsonb,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
        [input.frameworkId, JSON.stringify(input.profile)],
      );

    return {
      moduleId,
      lessonIds,
      packageIds: [syllabusPkgId, practicePkgId],
    };
  }

  async listModulesByFramework(
    sql: SqlClient,
    frameworkId: string,
    statuses?: readonly PceModuleStatus[],
  ): Promise<CurriculumModuleRow[]> {
    const res = await sql.query<CurriculumModuleRow>(
      `SELECT id, framework_id, module_index, title, target_cefr,
              learning_objectives_json, topics_json, status, synced_plan_id,
              approved_by, ${TS('approved_at', 'approved_at')}, version,
              adapted_from_evaluation_id, adaptation_notes,
              ${TS('created_at', 'created_at')},
              ${TS('updated_at', 'updated_at')}
       FROM curriculum_modules
       WHERE framework_id = $1
         AND ($2::text[] IS NULL OR status = ANY($2::text[]))
       ORDER BY module_index ASC, id ASC`,
      [frameworkId, statuses ? [...statuses] : null],
    );
    return res.rows;
  }

  async listLessonsByModuleIds(
    sql: SqlClient,
    moduleIds: readonly string[],
    statuses?: readonly PceLessonStatus[],
  ): Promise<Map<string, CurriculumLessonRow[]>> {
    const grouped = new Map<string, CurriculumLessonRow[]>();
    if (moduleIds.length === 0) return grouped;
    const res = await sql.query<CurriculumLessonRow>(
      `SELECT id, module_id, lesson_index, booked_lesson_id, title, plan_json, status,
              ${TS('created_at', 'created_at')},
              ${TS('updated_at', 'updated_at')}
       FROM curriculum_lessons
       WHERE module_id = ANY($1::uuid[])
         AND ($2::text[] IS NULL OR status = ANY($2::text[]))
       ORDER BY module_id, lesson_index ASC`,
      [moduleIds, statuses ? [...statuses] : null],
    );
    for (const row of res.rows) {
      const list = grouped.get(row.module_id) ?? [];
      list.push(row);
      grouped.set(row.module_id, list);
    }
    return grouped;
  }

  async listPackagesByFramework(
    sql: SqlClient,
    frameworkId: string,
    options: {
      studentVisibleOnly?: boolean;
      moduleIds?: readonly string[];
      reviewStatuses?: readonly PceReviewStatus[];
    } = {},
  ): Promise<LearningPackageRow[]> {
    const res = await sql.query<LearningPackageRow>(
      `SELECT id, student_id, enrollment_id, framework_id, module_id, lesson_id,
              booked_lesson_id, synced_assignment_id,
              stage, package_type, title, content_json, provenance,
              validation_report_json, review_status, reviewed_by, review_note,
              ${TS('reviewed_at', 'reviewed_at')}, version,
              ${TS('created_at', 'created_at')},
              ${TS('updated_at', 'updated_at')}
       FROM learning_packages
       WHERE framework_id = $1
         AND ($2::boolean = FALSE OR (
           (stage = 'stage_1_roadmap' AND review_status = 'preview_only')
           OR review_status IN ('approved', 'auto_released')
         ))
         AND ($3::uuid[] IS NULL OR module_id = ANY($3::uuid[]))
         AND ($4::text[] IS NULL OR review_status = ANY($4::text[]))
       ORDER BY created_at ASC, id ASC`,
      [
        frameworkId,
        Boolean(options.studentVisibleOnly),
        options.moduleIds ? [...options.moduleIds] : null,
        options.reviewStatuses ? [...options.reviewStatuses] : null,
      ],
    );
    return res.rows;
  }

  async listPackageItemsByPackageIds(
    sql: SqlClient,
    packageIds: readonly string[],
  ): Promise<Map<string, LearningPackageItemWithContentRow[]>> {
    const grouped = new Map<string, LearningPackageItemWithContentRow[]>();
    if (packageIds.length === 0) return grouped;
    const res = await sql.query<LearningPackageItemWithContentRow>(
      `SELECT lpi.id, lpi.package_id, lpi.content_index_id, lpi.item_order, lpi.item_kind,
              lpi.source_origin, lpi.payload_json,
              ${TS('lpi.created_at', 'created_at')},
              lci.source_kind AS content_source_kind,
              lci.title AS content_title,
              lci.cefr_level AS content_cefr_level,
              lci.license AS content_license,
              lci.mime_type AS content_mime_type,
              lci.r2_key AS content_r2_key
       FROM learning_package_items lpi
       LEFT JOIN learning_content_index lci ON lci.id = lpi.content_index_id
       WHERE lpi.package_id = ANY($1::uuid[])
       ORDER BY lpi.package_id, lpi.item_order ASC`,
      [packageIds],
    );
    for (const row of res.rows) {
      const list = grouped.get(row.package_id) ?? [];
      list.push(row);
      grouped.set(row.package_id, list);
    }
    return grouped;
  }

  async listTeacherReviewQueue(sql: SqlClient, actor: Actor): Promise<TeacherReviewQueueRow[]> {
    const isAdmin = isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
    const res = await sql.query<{
      m_id: string;
      m_framework_id: string;
      m_module_index: number;
      m_title: string;
      m_target_cefr: CefrBand;
      m_learning_objectives_json: string[];
      m_topics_json: string[];
      m_status: PceModuleStatus;
      m_synced_plan_id: string | null;
      m_approved_by: string | null;
      m_approved_at: string | null;
      m_version: number;
      m_adapted_from_evaluation_id: string | null;
      m_adaptation_notes: string | null;
      m_created_at: string;
      m_updated_at: string;
      enrollment_id: string;
      student_id: string;
      student_name: string;
      mentor_id: string;
      course_title: string;
      entry_cefr: CefrBand;
      framework_target_cefr: CefrBand;
      assessment_mode: PceAssessmentMode;
      framework_validation_report_json: Record<string, unknown>;
      framework_learner_profile_json: Record<string, unknown>;
    }>(
      `SELECT m.id AS m_id, m.framework_id AS m_framework_id, m.module_index AS m_module_index,
              m.title AS m_title, m.target_cefr AS m_target_cefr,
              m.learning_objectives_json AS m_learning_objectives_json,
              m.topics_json AS m_topics_json, m.status AS m_status,
              m.synced_plan_id AS m_synced_plan_id, m.approved_by AS m_approved_by,
              ${TS('m.approved_at', 'm_approved_at')}, m.version AS m_version,
              m.adapted_from_evaluation_id AS m_adapted_from_evaluation_id,
              m.adaptation_notes AS m_adaptation_notes,
              ${TS('m.created_at', 'm_created_at')},
              ${TS('m.updated_at', 'm_updated_at')},
              e.id AS enrollment_id, f.student_id, u.display_name AS student_name,
              e.mentor_id, e.course_title_snapshot AS course_title,
              f.entry_cefr, f.target_cefr AS framework_target_cefr,
              f.assessment_mode,
              f.validation_report_json AS framework_validation_report_json,
              f.learner_profile_json AS framework_learner_profile_json
       FROM curriculum_modules m
       JOIN curriculum_frameworks f ON f.id = m.framework_id
       JOIN enrollments e ON e.id = f.enrollment_id
       JOIN users u ON u.id = f.student_id
       WHERE (
         m.status = 'pending_review'
         OR (
           m.status = 'outlined'
           AND EXISTS (
             SELECT 1
             FROM learning_packages lp
             WHERE lp.module_id = m.id
               AND lp.stage = 'stage_2_module'
               AND lp.review_status = 'rejected'
               AND lp.reviewed_by IS NOT NULL
           )
         )
       )
         AND f.status <> 'superseded'
         AND ($1::boolean OR (e.mentor_id = $2 AND e.student_id <> $2))
       ORDER BY (m.status = 'pending_review') DESC, m.updated_at DESC, m.id DESC
       LIMIT 100`,
      [isAdmin, actor.id],
    );

    return res.rows.map((r) => ({
      module: {
        id: r.m_id,
        framework_id: r.m_framework_id,
        module_index: Number(r.m_module_index),
        title: r.m_title,
        target_cefr: r.m_target_cefr,
        learning_objectives_json: Array.isArray(r.m_learning_objectives_json)
          ? r.m_learning_objectives_json
          : [],
        topics_json: Array.isArray(r.m_topics_json) ? r.m_topics_json : [],
        status: r.m_status,
        synced_plan_id: r.m_synced_plan_id,
        approved_by: r.m_approved_by,
        approved_at: r.m_approved_at,
        version: Number(r.m_version),
        adapted_from_evaluation_id: r.m_adapted_from_evaluation_id ?? null,
        adaptation_notes: r.m_adaptation_notes ?? null,
        created_at: r.m_created_at,
        updated_at: r.m_updated_at,
      },
      enrollment_id: r.enrollment_id,
      student_id: r.student_id,
      student_name: r.student_name,
      mentor_id: r.mentor_id,
      course_title: r.course_title,
      entry_cefr: r.entry_cefr,
      framework_target_cefr: r.framework_target_cefr,
      assessment_mode: r.assessment_mode,
      framework_validation_report_json: r.framework_validation_report_json ?? {},
      framework_learner_profile_json: r.framework_learner_profile_json ?? {},
    }));
  }

  async findModuleWithContext(
    sql: SqlClient,
    moduleId: string,
    lock = false,
  ): Promise<ModuleWithContextRow | null> {
    const res = await sql.query<{
      m_id: string;
      m_framework_id: string;
      m_module_index: number;
      m_title: string;
      m_target_cefr: CefrBand;
      m_learning_objectives_json: string[];
      m_topics_json: string[];
      m_status: PceModuleStatus;
      m_synced_plan_id: string | null;
      m_approved_by: string | null;
      m_approved_at: string | null;
      m_version: number;
      m_adapted_from_evaluation_id: string | null;
      m_adaptation_notes: string | null;
      m_created_at: string;
      m_updated_at: string;
      framework_status: PceFrameworkStatus;
      framework_entry_cefr: CefrBand;
      framework_target_cefr: CefrBand;
      framework_learner_profile_json: Record<string, unknown>;
      student_id: string;
      enrollment_id: string | null;
      mentor_id: string | null;
      course_title: string | null;
    }>(
      `SELECT m.id AS m_id, m.framework_id AS m_framework_id, m.module_index AS m_module_index,
              m.title AS m_title, m.target_cefr AS m_target_cefr,
              m.learning_objectives_json AS m_learning_objectives_json,
              m.topics_json AS m_topics_json, m.status AS m_status,
              m.synced_plan_id AS m_synced_plan_id, m.approved_by AS m_approved_by,
              ${TS('m.approved_at', 'm_approved_at')}, m.version AS m_version,
              m.adapted_from_evaluation_id AS m_adapted_from_evaluation_id,
              m.adaptation_notes AS m_adaptation_notes,
              ${TS('m.created_at', 'm_created_at')},
              ${TS('m.updated_at', 'm_updated_at')},
              f.status AS framework_status, f.entry_cefr AS framework_entry_cefr,
              f.target_cefr AS framework_target_cefr,
              f.learner_profile_json AS framework_learner_profile_json,
              f.student_id, f.enrollment_id,
              e.mentor_id, e.course_title_snapshot AS course_title
       FROM curriculum_modules m
       JOIN curriculum_frameworks f ON f.id = m.framework_id
       LEFT JOIN enrollments e ON e.id = f.enrollment_id
       WHERE m.id = $1${lock ? ' FOR UPDATE OF m' : ''}`,
      [moduleId],
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      module: {
        id: r.m_id,
        framework_id: r.m_framework_id,
        module_index: Number(r.m_module_index),
        title: r.m_title,
        target_cefr: r.m_target_cefr,
        learning_objectives_json: Array.isArray(r.m_learning_objectives_json)
          ? r.m_learning_objectives_json
          : [],
        topics_json: Array.isArray(r.m_topics_json) ? r.m_topics_json : [],
        status: r.m_status,
        synced_plan_id: r.m_synced_plan_id,
        approved_by: r.m_approved_by,
        approved_at: r.m_approved_at,
        version: Number(r.m_version),
        adapted_from_evaluation_id: r.m_adapted_from_evaluation_id ?? null,
        adaptation_notes: r.m_adaptation_notes ?? null,
        created_at: r.m_created_at,
        updated_at: r.m_updated_at,
      },
      framework_id: r.m_framework_id,
      framework_status: r.framework_status,
      framework_entry_cefr: r.framework_entry_cefr,
      framework_target_cefr: r.framework_target_cefr,
      framework_learner_profile_json: r.framework_learner_profile_json ?? {},
      student_id: r.student_id,
      enrollment_id: r.enrollment_id,
      mentor_id: r.mentor_id,
      course_title: r.course_title,
    };
  }

  async findContentIndexById(
    sql: SqlClient,
    contentId: string,
  ): Promise<LearningContentIndexRow | null> {
    const res = await sql.query<LearningContentIndexRow>(
      `SELECT id, source_kind, source_id, r2_key, mime_type, title,
              COALESCE(summary, '') AS summary,
              cefr_level, skills, topics, license,
              source_metadata, validation_summary, review_status
       FROM learning_content_index
       WHERE id = $1`,
      [contentId],
    );
    return res.rows[0] ?? null;
  }

  async loadLessonGenerationContext(
    sql: SqlClient,
    bookedLessonId: string,
  ): Promise<LessonGenerationContext | null> {
    const lessonRes = await sql.query<{
      lesson_id: string;
      enrollment_id: string;
      teacher_id: string;
      student_id: string;
      student_name: string;
      starts_at: string;
      ends_at: string;
      duration_minutes: number;
      lesson_status: string;
      mentor_id: string;
      auto_release_remedial: boolean;
      course_title: string;
      enrollment_status: string;
    }>(
      `SELECT l.id AS lesson_id, l.enrollment_id, l.teacher_id, l.student_id,
              u.display_name AS student_name,
              ${TS('l.starts_at', 'starts_at')},
              ${TS('l.ends_at', 'ends_at')},
              l.duration_minutes, l.status AS lesson_status,
              e.mentor_id, e.auto_release_remedial,
              e.course_title_snapshot AS course_title,
              e.status AS enrollment_status
       FROM lesson_details l
       JOIN enrollments e ON e.id = l.enrollment_id
       JOIN users u ON u.id = l.student_id
       WHERE l.id = $1`,
      [bookedLessonId],
    );
    const base = lessonRes.rows[0];
    if (!base) return null;

    const framework =
      (await this.findFrameworkByEnrollment(sql, base.enrollment_id)) ??
      (await this.findLatestFrameworkForStudent(sql, base.student_id));

    const [noteRes, errorsRes, takeawaysRes, recentContentRes] = await Promise.all([
      sql.query<LessonNoteSnapshot>(
        `SELECT summary, strengths, improvements
         FROM lesson_notes
         WHERE lesson_id = $1`,
        [bookedLessonId],
      ),
      sql.query<LessonErrorItemSnapshot>(
        `SELECT id, sequence_no, category, learner_expression, corrected_expression, explanation
         FROM lesson_error_items
         WHERE lesson_id = $1
         ORDER BY sequence_no ASC`,
        [bookedLessonId],
      ),
      sql.query<LessonTakeawaySnapshot>(
        `SELECT id, sequence_no, phrase, usage_note
         FROM lesson_takeaways
         WHERE lesson_id = $1
         ORDER BY sequence_no ASC`,
        [bookedLessonId],
      ),
      sql.query<{ content_index_id: string }>(
        `SELECT DISTINCT lpi.content_index_id
         FROM learning_package_items lpi
         JOIN learning_packages lp ON lp.id = lpi.package_id
         WHERE lp.student_id = $1
           AND lpi.content_index_id IS NOT NULL
         LIMIT 50`,
        [base.student_id],
      ),
    ]);

    let activeModule: CurriculumModuleRow | null = null;
    let curriculumLesson: CurriculumLessonRow | null = null;

    if (framework) {
      const modRes = await sql.query<CurriculumModuleRow>(
        `SELECT id, framework_id, module_index, title, target_cefr,
                learning_objectives_json, topics_json, status, synced_plan_id,
                approved_by, ${TS('approved_at', 'approved_at')}, version,
                ${TS('created_at', 'created_at')},
                ${TS('updated_at', 'updated_at')}
         FROM curriculum_modules
         WHERE framework_id = $1
         ORDER BY (status = 'approved') DESC,
                  (status = 'pending_review') DESC,
                  (status = 'outlined') DESC,
                  module_index ASC,
                  id ASC
         LIMIT 1`,
        [framework.id],
      );
      activeModule = modRes.rows[0] ?? null;

      const boundRes = await sql.query<CurriculumLessonRow>(
        `SELECT cl.id, cl.module_id, cl.lesson_index, cl.booked_lesson_id, cl.title,
                cl.plan_json, cl.status,
                ${TS('cl.created_at', 'created_at')},
                ${TS('cl.updated_at', 'updated_at')}
         FROM curriculum_lessons cl
         JOIN curriculum_modules cm ON cm.id = cl.module_id
         WHERE cm.framework_id = $1
           AND cl.booked_lesson_id = $2
         ORDER BY cl.lesson_index ASC
         LIMIT 1`,
        [framework.id, bookedLessonId],
      );
      curriculumLesson = boundRes.rows[0] ?? null;

      if (!curriculumLesson && activeModule) {
        const nextUnboundRes = await sql.query<CurriculumLessonRow>(
          `SELECT id, module_id, lesson_index, booked_lesson_id, title, plan_json, status,
                  ${TS('created_at', 'created_at')},
                  ${TS('updated_at', 'updated_at')}
           FROM curriculum_lessons
           WHERE module_id = $1
             AND booked_lesson_id IS NULL
           ORDER BY lesson_index ASC, id ASC
           LIMIT 1`,
          [activeModule.id],
        );
        curriculumLesson = nextUnboundRes.rows[0] ?? null;
      }
    }

    return {
      lesson: {
        id: base.lesson_id,
        enrollment_id: base.enrollment_id,
        teacher_id: base.teacher_id,
        student_id: base.student_id,
        student_name: base.student_name,
        starts_at: base.starts_at,
        ends_at: base.ends_at,
        duration_minutes: Number(base.duration_minutes) || 60,
        status: base.lesson_status,
      },
      enrollment: {
        id: base.enrollment_id,
        mentor_id: base.mentor_id,
        auto_release_remedial: Boolean(base.auto_release_remedial),
        course_title: base.course_title,
        status: base.enrollment_status,
      },
      framework,
      module: activeModule,
      curriculum_lesson: curriculumLesson,
      lesson_note: noteRes.rows[0] ?? null,
      error_items: errorsRes.rows,
      takeaways: takeawaysRes.rows,
      recently_used_content_ids: recentContentRes.rows.map((r) => r.content_index_id),
    };
  }

  async createSyncedRemedialAssignment(
    sql: SqlClient,
    params: {
      enrollmentId: string;
      bookedLessonId: string | null;
      teacherId: string;
      title: string;
      content: Record<string, unknown>;
      now: Date;
    },
  ): Promise<string | null> {
    const teacherCheck = await sql.query<{ user_id: string }>(
      `SELECT user_id FROM teacher_profiles WHERE user_id = $1`,
      [params.teacherId],
    );
    if (!teacherCheck.rows[0]) return null;

    const assignmentId = randomUUID();
    const dueAt = new Date(params.now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const focusSkills = Array.isArray(params.content['focus_skills'])
      ? (params.content['focus_skills'] as unknown[]).filter(
          (s): s is Skill => typeof s === 'string' && SKILL_SET.has(s),
        )
      : [];
    const focusSkill: Skill | null = focusSkills[0] ?? null;
    const instructions = formatRemedialAssignmentInstructions(params.title, params.content);

    await sql.query(
      `INSERT INTO assignments (
         id, enrollment_id, teacher_id, title, instructions, focus_skill, due_at, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        assignmentId,
        params.enrollmentId,
        params.teacherId,
        params.title.slice(0, 200),
        instructions,
        focusSkill,
        dueAt,
        params.now,
      ],
    );
    if (params.bookedLessonId) {
      await sql.query(`INSERT INTO assignment_lessons (assignment_id, lesson_id) VALUES ($1, $2)`, [
        assignmentId,
        params.bookedLessonId,
      ]);
    }
    return assignmentId;
  }

  async upsertStage3PreLessonPackage(
    sql: SqlClient,
    input: Stage3PersistInput,
  ): Promise<{ packageId: string; curriculumLessonId: string | null; version: number }> {
    // Follow the global lock hierarchy (enrollments -> lessons) so concurrent
    // cancel/reschedule/settlement transactions cannot AB-BA deadlock with the
    // learning_packages.enrollment_id FK check.
    await sql.query('SELECT id FROM enrollments WHERE id = $1 FOR KEY SHARE', [input.enrollmentId]);
    const lessonStatusRow = (
      await sql.query<{ status: string }>('SELECT status FROM lessons WHERE id = $1 FOR SHARE', [
        input.bookedLessonId,
      ])
    ).rows[0];
    if (!lessonStatusRow || lessonStatusRow.status !== 'scheduled') {
      throw new AppError(409, 'INVALID_STATE');
    }

    if (input.curriculumLessonId) {
      await sql.query(
        `UPDATE curriculum_lessons
         SET booked_lesson_id = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
           AND (booked_lesson_id IS NULL OR booked_lesson_id = $2)`,
        [input.curriculumLessonId, input.bookedLessonId],
      );
    }

    await sql.query(
      `UPDATE learning_packages
       SET review_status = 'rejected',
           review_note = COALESCE(review_note, 'Replaced by regenerated Stage 3 pre-lesson draft'),
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE booked_lesson_id = $1
         AND stage = 'stage_3_pre_lesson'
         AND review_status = 'pending_review'`,
      [input.bookedLessonId],
    );

    const packageId = randomUUID();
    await sql.query(
      `INSERT INTO learning_packages (
         id, student_id, enrollment_id, framework_id, module_id, lesson_id, booked_lesson_id,
         stage, package_type, title, content_json, provenance,
         validation_report_json, review_status, version
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7,
         'stage_3_pre_lesson', 'lesson_plan', $8, $9::jsonb, $10,
         $11::jsonb, 'pending_review', 1
       )`,
      [
        packageId,
        input.studentId,
        input.enrollmentId,
        input.frameworkId,
        input.moduleId,
        input.curriculumLessonId,
        input.bookedLessonId,
        input.title.slice(0, 200),
        JSON.stringify(input.content),
        input.provenance,
        JSON.stringify(input.validationReport),
      ],
    );

    let itemOrder = 0;
    for (const candidate of input.retrievedItems) {
      await sql.query(
        `INSERT INTO learning_package_items (
           id, package_id, content_index_id, item_order, item_kind, source_origin, payload_json
         ) VALUES (
           $1, $2, $3, $4, $5, 'retrieved', $6::jsonb
         )`,
        [
          randomUUID(),
          packageId,
          candidate.entry.id,
          itemOrder,
          candidate.entry.mime_type.startsWith('audio/')
            ? 'audio_dialogue'
            : candidate.entry.source_kind,
          JSON.stringify({
            title: candidate.entry.title,
            summary: candidate.entry.summary ?? '',
            cefr_level: candidate.entry.cefr_level,
            matched_skills: candidate.matched_skills,
            matched_topics: candidate.matched_topics,
            license: candidate.entry.license,
            score: candidate.score,
          }),
        ],
      );
      itemOrder += 1;
    }

    for (const drill of input.content.practice_drills) {
      await sql.query(
        `INSERT INTO learning_package_items (
           id, package_id, content_index_id, item_order, item_kind, source_origin, payload_json
         ) VALUES (
           $1, $2, NULL, $3, 'pre_lesson_drill', 'generated', $4::jsonb
         )`,
        [
          randomUUID(),
          packageId,
          itemOrder,
          JSON.stringify({
            skill: drill.skill,
            title: drill.title,
            cefr_level: drill.cefr_level,
            instructions: drill.instructions,
            prompt: drill.prompt,
            estimated_minutes: drill.estimated_minutes,
          }),
        ],
      );
      itemOrder += 1;
    }

    return {
      packageId,
      curriculumLessonId: input.curriculumLessonId,
      version: 1,
    };
  }

  async upsertStage4RemedialPackage(
    sql: SqlClient,
    input: Stage4PersistInput,
  ): Promise<{
    packageId: string;
    reviewStatus: 'auto_released' | 'pending_review';
    version: number;
    syncedAssignmentId: string | null;
  }> {
    await sql.query(
      `UPDATE learning_packages
       SET review_status = 'rejected',
           review_note = COALESCE(review_note, 'Replaced by regenerated Stage 4 remedial draft'),
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE booked_lesson_id = $1
         AND stage = 'stage_4_remedial'
         AND review_status = 'pending_review'`,
      [input.bookedLessonId],
    );

    const reviewStatus: 'auto_released' | 'pending_review' = input.autoRelease
      ? 'auto_released'
      : 'pending_review';
    const now = input.now ?? new Date();
    const contentPayload: Record<string, unknown> = {
      ...input.content,
      rubric: input.rubric,
    };

    let syncedAssignmentId: string | null = null;
    if (input.autoRelease) {
      syncedAssignmentId = await this.createSyncedRemedialAssignment(sql, {
        enrollmentId: input.enrollmentId,
        bookedLessonId: input.bookedLessonId,
        teacherId: input.teacherId,
        title: input.title,
        content: contentPayload,
        now,
      });
    }

    const packageId = randomUUID();
    await sql.query(
      `INSERT INTO learning_packages (
         id, student_id, enrollment_id, framework_id, module_id, lesson_id,
         booked_lesson_id, synced_assignment_id,
         stage, package_type, title, content_json, provenance,
         validation_report_json, review_status, reviewed_at, version
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8,
         'stage_4_remedial', 'practice', $9, $10::jsonb, $11,
         $12::jsonb, $13, $14, 1
       )`,
      [
        packageId,
        input.studentId,
        input.enrollmentId,
        input.frameworkId,
        input.moduleId,
        input.curriculumLessonId,
        input.bookedLessonId,
        syncedAssignmentId,
        input.title.slice(0, 200),
        JSON.stringify(contentPayload),
        input.provenance,
        JSON.stringify(input.validationReport),
        reviewStatus,
        input.autoRelease ? now : null,
      ],
    );

    let itemOrder = 0;
    for (const candidate of input.retrievedItems) {
      await sql.query(
        `INSERT INTO learning_package_items (
           id, package_id, content_index_id, item_order, item_kind, source_origin, payload_json
         ) VALUES (
           $1, $2, $3, $4, $5, 'retrieved', $6::jsonb
         )`,
        [
          randomUUID(),
          packageId,
          candidate.entry.id,
          itemOrder,
          candidate.entry.mime_type.startsWith('audio/')
            ? 'audio_dialogue'
            : candidate.entry.source_kind,
          JSON.stringify({
            title: candidate.entry.title,
            summary: candidate.entry.summary ?? '',
            cefr_level: candidate.entry.cefr_level,
            matched_skills: candidate.matched_skills,
            matched_topics: candidate.matched_topics,
            license: candidate.entry.license,
            score: candidate.score,
          }),
        ],
      );
      itemOrder += 1;
    }

    for (const drill of input.content.drills) {
      await sql.query(
        `INSERT INTO learning_package_items (
           id, package_id, content_index_id, item_order, item_kind, source_origin, payload_json
         ) VALUES (
           $1, $2, NULL, $3, $4, 'generated', $5::jsonb
         )`,
        [
          randomUUID(),
          packageId,
          itemOrder,
          drill.drill_kind,
          JSON.stringify({
            drill_kind: drill.drill_kind,
            skill: drill.skill,
            title: drill.title,
            cefr_level: drill.cefr_level,
            target_error_pattern: drill.target_error_pattern,
            instructions: drill.instructions,
            prompt: drill.prompt,
            answer_hint: drill.answer_hint,
            estimated_minutes: drill.estimated_minutes,
          }),
        ],
      );
      itemOrder += 1;
    }

    return {
      packageId,
      reviewStatus,
      version: 1,
      syncedAssignmentId,
    };
  }

  async findPackageById(sql: SqlClient, packageId: string): Promise<LearningPackageRow | null> {
    const res = await sql.query<LearningPackageRow>(
      `SELECT lp.id, lp.student_id, lp.enrollment_id, lp.framework_id, lp.module_id, lp.lesson_id,
              lp.booked_lesson_id, lp.synced_assignment_id,
              lp.stage, lp.package_type, lp.title, lp.content_json, lp.provenance,
              lp.validation_report_json, lp.review_status, lp.reviewed_by, lp.review_note,
              ${TS('lp.reviewed_at', 'reviewed_at')}, lp.version,
              ${TS('lp.created_at', 'created_at')},
              ${TS('lp.updated_at', 'updated_at')}
       FROM learning_packages lp
       WHERE lp.id = $1`,
      [packageId],
    );
    return res.rows[0] ?? null;
  }

  async findPackageWithContext(
    sql: SqlClient,
    packageId: string,
    lock = false,
  ): Promise<PackageWithContextRow | null> {
    const res = await sql.query<
      LearningPackageRow & {
        mentor_id: string | null;
        lesson_teacher_id: string | null;
        enrollment_status: string | null;
      }
    >(
      `SELECT lp.id, lp.student_id, lp.enrollment_id, lp.framework_id, lp.module_id, lp.lesson_id,
              lp.booked_lesson_id, lp.synced_assignment_id,
              lp.stage, lp.package_type, lp.title, lp.content_json, lp.provenance,
              lp.validation_report_json, lp.review_status, lp.reviewed_by, lp.review_note,
              ${TS('lp.reviewed_at', 'reviewed_at')}, lp.version,
              ${TS('lp.created_at', 'created_at')},
              ${TS('lp.updated_at', 'updated_at')},
              e.mentor_id,
              l.teacher_id AS lesson_teacher_id,
              e.status AS enrollment_status
       FROM learning_packages lp
       LEFT JOIN enrollments e ON e.id = lp.enrollment_id
       LEFT JOIN lesson_details l ON l.id = lp.booked_lesson_id
       WHERE lp.id = $1${lock ? ' FOR UPDATE OF lp' : ''}`,
      [packageId],
    );
    const row = res.rows[0];
    if (!row) return null;
    const { mentor_id, lesson_teacher_id, enrollment_status, ...pkg } = row;
    return {
      package: {
        ...pkg,
        version: Number(pkg.version),
      },
      mentor_id,
      lesson_teacher_id,
      enrollment_status,
    };
  }

  async listLessonPcePackages(
    sql: SqlClient,
    bookedLessonId: string,
    actor: Actor,
  ): Promise<LessonPcePackagesResult> {
    const lessonRes = await sql.query<{
      lesson_id: string;
      enrollment_id: string;
      teacher_id: string;
      student_id: string;
      mentor_id: string;
      auto_release_remedial: boolean;
    }>(
      `SELECT l.id AS lesson_id, l.enrollment_id, l.teacher_id, l.student_id,
              e.mentor_id, e.auto_release_remedial
       FROM lesson_details l
       JOIN enrollments e ON e.id = l.enrollment_id
       WHERE l.id = $1`,
      [bookedLessonId],
    );
    const lesson = lessonRes.rows[0];
    if (!lesson) {
      throw new AppError(404, 'NOT_FOUND');
    }

    const isAdmin = isAdminWithAnyPermission(
      actor,
      'scheduling.view',
      'scheduling.manage',
      'academics.view',
      'academics.manage',
      'quality.view',
    );
    const isTeacherOwner =
      actor.roles.includes('teacher') &&
      lesson.student_id !== actor.id &&
      (lesson.teacher_id === actor.id || lesson.mentor_id === actor.id);
    const isStudentOwner = actor.roles.includes('student') && lesson.student_id === actor.id;

    if (!isAdmin && !isTeacherOwner && !isStudentOwner) {
      throw new AppError(403, 'FORBIDDEN');
    }

    const canSeeDrafts = isAdmin || isTeacherOwner;
    const studentVisibleOnly = !canSeeDrafts;

    const pkgRes = await sql.query<LearningPackageRow>(
      `SELECT id, student_id, enrollment_id, framework_id, module_id, lesson_id,
              booked_lesson_id, synced_assignment_id,
              stage, package_type, title, content_json, provenance,
              validation_report_json, review_status, reviewed_by, review_note,
              ${TS('reviewed_at', 'reviewed_at')}, version,
              ${TS('created_at', 'created_at')},
              ${TS('updated_at', 'updated_at')}
       FROM learning_packages
       WHERE booked_lesson_id = $1
         AND stage IN ('stage_3_pre_lesson', 'stage_4_remedial')
         AND ($2::boolean = FALSE OR review_status IN ('approved', 'auto_released'))
       ORDER BY created_at DESC, id DESC`,
      [bookedLessonId, studentVisibleOnly],
    );

    return {
      lesson_id: lesson.lesson_id,
      enrollment_id: lesson.enrollment_id,
      teacher_id: lesson.teacher_id,
      student_id: lesson.student_id,
      auto_release_remedial: Boolean(lesson.auto_release_remedial),
      can_see_drafts: canSeeDrafts,
      packages: pkgRes.rows.map((p) => ({
        ...p,
        version: Number(p.version),
      })),
    };
  }

  async listTeacherPendingPackages(
    sql: SqlClient,
    actorOrTeacherId: Actor | string,
  ): Promise<TeacherPendingPackageRow[]> {
    const isAdmin =
      typeof actorOrTeacherId === 'string'
        ? false
        : isAdminWithAnyPermission(actorOrTeacherId, 'academics.view', 'academics.manage');
    const actorId = typeof actorOrTeacherId === 'string' ? actorOrTeacherId : actorOrTeacherId.id;

    const res = await sql.query<
      LearningPackageRow & {
        student_name: string;
        lesson_starts_at: string | null;
        auto_release_remedial: boolean;
        course_title: string;
      }
    >(
      `SELECT lp.id, lp.student_id, lp.enrollment_id, lp.framework_id, lp.module_id, lp.lesson_id,
              lp.booked_lesson_id, lp.synced_assignment_id,
              lp.stage, lp.package_type, lp.title, lp.content_json, lp.provenance,
              lp.validation_report_json, lp.review_status, lp.reviewed_by, lp.review_note,
              ${TS('lp.reviewed_at', 'reviewed_at')}, lp.version,
              ${TS('lp.created_at', 'created_at')},
              ${TS('lp.updated_at', 'updated_at')},
              u.display_name AS student_name,
              ${TS('l.starts_at', 'lesson_starts_at')},
              e.auto_release_remedial,
              e.course_title_snapshot AS course_title
       FROM learning_packages lp
       JOIN enrollments e ON e.id = lp.enrollment_id
       JOIN users u ON u.id = lp.student_id
       LEFT JOIN lesson_details l ON l.id = lp.booked_lesson_id
       WHERE (lp.stage IN ('stage_3_pre_lesson', 'stage_4_remedial')
              OR lp.stage IN ('stage_5_module_eval', 'stage_6_final_report'))
         AND lp.review_status = 'pending_review'
         AND (lp.stage <> 'stage_3_pre_lesson' OR lp.booked_lesson_id IS NULL OR l.status = 'scheduled')
         AND ($1::boolean OR ((l.teacher_id = $2 OR e.mentor_id = $2) AND lp.student_id <> $2))
       ORDER BY lp.updated_at DESC, lp.id DESC
       LIMIT 100`,
      [isAdmin, actorId],
    );

    return res.rows.map((r) => {
      const { student_name, lesson_starts_at, auto_release_remedial, course_title, ...pkg } = r;
      return {
        package: {
          ...pkg,
          version: Number(pkg.version),
        },
        booked_lesson_id: pkg.booked_lesson_id,
        lesson_starts_at,
        enrollment_id: pkg.enrollment_id ?? '',
        student_id: pkg.student_id,
        student_name,
        course_title,
        auto_release_remedial: Boolean(auto_release_remedial),
      };
    });
  }

  async reviewLearningPackage(
    sql: SqlClient,
    packageId: string,
    teacherId: string,
    input: ReviewLearningPackageInput,
  ): Promise<{ package: LearningPackageRow; synced_assignment_id: string | null }> {
    const ctx = await this.findPackageWithContext(sql, packageId, true);
    if (!ctx) {
      throw new AppError(404, 'NOT_FOUND');
    }

    const ownsPackage =
      ctx.package.student_id !== teacherId &&
      (ctx.lesson_teacher_id === teacherId || ctx.mentor_id === teacherId);
    if (!input.isAdmin && !ownsPackage) {
      throw new AppError(403, 'FORBIDDEN');
    }

    checkVersion(ctx.package.version, input.expected_version);
    if (ctx.package.review_status !== 'pending_review') {
      throw new AppError(409, 'INVALID_STATE');
    }

    if (input.action === 'reject') {
      await sql.query(
        `UPDATE learning_packages
         SET review_status = 'rejected',
             reviewed_by = $2,
             review_note = $3,
             reviewed_at = $4,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [packageId, teacherId, input.review_note ?? null, input.now],
      );
      const updated = await this.findPackageById(sql, packageId);
      if (!updated) {
        throw new AppError(404, 'NOT_FOUND');
      }
      return {
        package: { ...updated, version: Number(updated.version) },
        synced_assignment_id: updated.synced_assignment_id,
      };
    }

    const finalTitle = (input.title?.trim() || ctx.package.title).slice(0, 200);
    const finalContent = input.content ?? ctx.package.content_json;
    const finalValidation = input.validation_report ?? ctx.package.validation_report_json;

    let syncedAssignmentId = ctx.package.synced_assignment_id;
    if (
      ctx.package.stage === 'stage_4_remedial' &&
      !syncedAssignmentId &&
      ctx.package.enrollment_id &&
      ctx.enrollment_status !== 'closed'
    ) {
      const assignmentTeacherId = ctx.lesson_teacher_id ?? ctx.mentor_id ?? teacherId;
      syncedAssignmentId = await this.createSyncedRemedialAssignment(sql, {
        enrollmentId: ctx.package.enrollment_id,
        bookedLessonId: ctx.package.booked_lesson_id,
        teacherId: assignmentTeacherId,
        title: finalTitle,
        content: finalContent,
        now: input.now,
      });
    }

    await sql.query(
      `UPDATE learning_packages
       SET title = $2,
           content_json = $3::jsonb,
           validation_report_json = $4::jsonb,
           review_status = 'approved',
           reviewed_by = $5,
           review_note = $6,
           reviewed_at = $7,
           synced_assignment_id = COALESCE($8, synced_assignment_id),
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [
        packageId,
        finalTitle,
        JSON.stringify(finalContent),
        JSON.stringify(finalValidation),
        teacherId,
        input.review_note ?? null,
        input.now,
        syncedAssignmentId,
      ],
    );

    if (ctx.package.stage === 'stage_3_pre_lesson' && ctx.package.lesson_id) {
      await sql.query(
        `UPDATE curriculum_lessons
         SET status = 'approved',
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND status IN ('outlined', 'pending_review')`,
        [ctx.package.lesson_id],
      );
    }

    if (ctx.package.stage === 'stage_5_module_eval') {
      await sql.query(
        `UPDATE pce_module_evaluations
         SET status = 'assigned',
             updated_at = CURRENT_TIMESTAMP
         WHERE package_id = $1 AND status = 'draft'`,
        [packageId],
      );
    }

    if (ctx.package.stage === 'stage_6_final_report') {
      await sql.query(
        `UPDATE curriculum_frameworks
         SET final_report_package_id = $2,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [ctx.package.framework_id, packageId],
      );
    }

    const updated = await this.findPackageById(sql, packageId);
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND');
    }
    return {
      package: { ...updated, version: Number(updated.version) },
      synced_assignment_id: updated.synced_assignment_id ?? syncedAssignmentId,
    };
  }

  async updateEnrollmentAutoReleaseRemedial(
    sql: SqlClient,
    enrollmentId: string,
    teacherId: string,
    enabled: boolean,
    isAdmin = false,
  ): Promise<{ enrollment_id: string; auto_release_remedial: boolean }> {
    const res = await sql.query<{
      id: string;
      mentor_id: string;
      student_id: string;
      auto_release_remedial: boolean;
    }>(
      `SELECT id, mentor_id, student_id, auto_release_remedial
       FROM enrollments
       WHERE id = $1 FOR UPDATE`,
      [enrollmentId],
    );
    const enrollment = res.rows[0];
    if (!enrollment) {
      throw new AppError(404, 'NOT_FOUND');
    }
    if (!isAdmin && (enrollment.mentor_id !== teacherId || enrollment.student_id === teacherId)) {
      throw new AppError(403, 'FORBIDDEN');
    }

    await sql.query(
      `UPDATE enrollments
       SET auto_release_remedial = $2
       WHERE id = $1`,
      [enrollmentId, enabled],
    );

    return {
      enrollment_id: enrollment.id,
      auto_release_remedial: enabled,
    };
  }

  private mapEvaluationRow(row: PceModuleEvaluationRow): PceModuleEvaluationRow {
    return {
      ...row,
      student_answers_json: row.student_answers_json ?? {},
      skill_scores_json: row.skill_scores_json ?? {},
      overall_score:
        row.overall_score !== null && row.overall_score !== undefined
          ? Number(row.overall_score)
          : null,
      adaptation_summary_json: row.adaptation_summary_json ?? {},
    };
  }

  async loadModuleEvaluationContext(
    sql: SqlClient,
    moduleId: string,
  ): Promise<ModuleEvaluationContext | null> {
    const modCtx = await this.findModuleWithContext(sql, moduleId);
    if (!modCtx || !modCtx.enrollment_id || !modCtx.mentor_id) {
      return null;
    }

    const [framework, enrRes, frameworkModules, completedLessonsRes, priorEvalsRes, recentRes] =
      await Promise.all([
        this.findFrameworkById(sql, modCtx.framework_id),
        sql.query<{
          id: string;
          mentor_id: string;
          student_id: string;
          student_name: string;
          course_title: string;
          status: string;
        }>(
          `SELECT e.id, e.mentor_id, e.student_id, u.display_name AS student_name,
                  e.course_title_snapshot AS course_title, e.status
           FROM enrollments e
           JOIN users u ON u.id = e.student_id
           WHERE e.id = $1`,
          [modCtx.enrollment_id],
        ),
        this.listModulesByFramework(sql, modCtx.framework_id),
        sql.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt
           FROM lessons
           WHERE enrollment_id = $1 AND status = 'completed'`,
          [modCtx.enrollment_id],
        ),
        sql.query<PceModuleEvaluationRow>(
          `SELECT id, framework_id, module_id, enrollment_id, student_id, package_id, status,
                  student_answers_json, skill_scores_json,
                  overall_score::float8 AS overall_score,
                  achieved_cefr, mastery_decision, adaptation_summary_json, next_module_id,
                  teacher_feedback, graded_by,
                  ${TS('submitted_at', 'submitted_at')},
                  ${TS('graded_at', 'graded_at')},
                  ${TS('created_at', 'created_at')},
                  ${TS('updated_at', 'updated_at')}
           FROM pce_module_evaluations
           WHERE framework_id = $1
           ORDER BY created_at ASC, id ASC`,
          [modCtx.framework_id],
        ),
        sql.query<{ content_index_id: string }>(
          `SELECT DISTINCT lpi.content_index_id
           FROM learning_package_items lpi
           JOIN learning_packages lp ON lp.id = lpi.package_id
           WHERE lp.student_id = $1
             AND lpi.content_index_id IS NOT NULL
           LIMIT 50`,
          [modCtx.student_id],
        ),
      ]);

    const enrollment = enrRes.rows[0];
    if (!framework || !enrollment) return null;

    return {
      module: modCtx.module,
      framework,
      enrollment,
      framework_modules: frameworkModules,
      completed_lessons_count: Number(completedLessonsRes.rows[0]?.cnt ?? 0),
      prior_evaluations: priorEvalsRes.rows.map((r) => this.mapEvaluationRow(r)),
      recently_used_content_ids: recentRes.rows.map((r) => r.content_index_id),
    };
  }

  async loadEnrollmentStage6Context(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<EnrollmentStage6Context | null> {
    const enrRes = await sql.query<{
      id: string;
      mentor_id: string;
      student_id: string;
      student_name: string;
      course_title: string;
      status: string;
    }>(
      `SELECT e.id, e.mentor_id, e.student_id, u.display_name AS student_name,
              e.course_title_snapshot AS course_title, e.status
       FROM enrollments e
       JOIN users u ON u.id = e.student_id
       WHERE e.id = $1`,
      [enrollmentId],
    );
    const enrollment = enrRes.rows[0];
    if (!enrollment) return null;

    const framework =
      (await this.findFrameworkByEnrollment(sql, enrollmentId)) ??
      (await this.findLatestFrameworkForStudent(sql, enrollment.student_id));

    const [modules, evalsRes, completedLessonsRes, recentRes] = await Promise.all([
      framework ? this.listModulesByFramework(sql, framework.id) : Promise.resolve([]),
      sql.query<PceModuleEvaluationRow>(
        `SELECT ev.id, ev.framework_id, ev.module_id, ev.enrollment_id, ev.student_id,
                ev.package_id, ev.status, ev.student_answers_json, ev.skill_scores_json,
                ev.overall_score::float8 AS overall_score,
                ev.achieved_cefr, ev.mastery_decision, ev.adaptation_summary_json,
                ev.next_module_id, ev.teacher_feedback, ev.graded_by,
                ${TS('ev.submitted_at', 'submitted_at')},
                ${TS('ev.graded_at', 'graded_at')},
                ${TS('ev.created_at', 'created_at')},
                ${TS('ev.updated_at', 'updated_at')}
         FROM pce_module_evaluations ev
         JOIN curriculum_modules m ON m.id = ev.module_id
         WHERE ev.enrollment_id = $1
         ORDER BY m.module_index ASC, ev.created_at ASC, ev.id ASC`,
        [enrollmentId],
      ),
      sql.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt
         FROM lessons
         WHERE enrollment_id = $1 AND status = 'completed'`,
        [enrollmentId],
      ),
      sql.query<{ content_index_id: string }>(
        `SELECT DISTINCT lpi.content_index_id
         FROM learning_package_items lpi
         JOIN learning_packages lp ON lp.id = lpi.package_id
         WHERE lp.student_id = $1
           AND lpi.content_index_id IS NOT NULL
         LIMIT 50`,
        [enrollment.student_id],
      ),
    ]);

    return {
      enrollment,
      framework,
      modules,
      evaluations: evalsRes.rows.map((r) => this.mapEvaluationRow(r)),
      completed_lessons_count: Number(completedLessonsRes.rows[0]?.cnt ?? 0),
      recently_used_content_ids: recentRes.rows.map((r) => r.content_index_id),
    };
  }

  async upsertStage5ModuleEvaluation(
    sql: SqlClient,
    input: Stage5PersistInput,
  ): Promise<{ evaluation: PceModuleEvaluationRow; packageId: string }> {
    await sql.query(
      `UPDATE learning_packages
       SET review_status = 'rejected',
           review_note = COALESCE(review_note, 'Replaced by regenerated Stage 5 evaluation draft'),
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE module_id = $1
         AND stage = 'stage_5_module_eval'
         AND review_status = 'pending_review'`,
      [input.moduleId],
    );

    const packageId = randomUUID();
    const contentPayload: Record<string, unknown> = {
      ...input.content,
      rubric: input.rubric,
    };

    await sql.query(
      `INSERT INTO learning_packages (
         id, student_id, enrollment_id, framework_id, module_id, lesson_id, booked_lesson_id,
         stage, package_type, title, content_json, provenance,
         validation_report_json, review_status, version
       ) VALUES (
         $1, $2, $3, $4, $5, NULL, NULL,
         'stage_5_module_eval', 'assessment', $6, $7::jsonb, $8,
         $9::jsonb, 'pending_review', 1
       )`,
      [
        packageId,
        input.studentId,
        input.enrollmentId,
        input.frameworkId,
        input.moduleId,
        input.title.slice(0, 200),
        JSON.stringify(contentPayload),
        input.provenance,
        JSON.stringify(input.validationReport),
      ],
    );

    let itemOrder = 0;
    for (const candidate of input.retrievedItems) {
      await sql.query(
        `INSERT INTO learning_package_items (
           id, package_id, content_index_id, item_order, item_kind, source_origin, payload_json
         ) VALUES (
           $1, $2, $3, $4, $5, 'retrieved', $6::jsonb
         )`,
        [
          randomUUID(),
          packageId,
          candidate.entry.id,
          itemOrder,
          candidate.entry.mime_type.startsWith('audio/')
            ? 'audio_dialogue'
            : candidate.entry.source_kind,
          JSON.stringify({
            title: candidate.entry.title,
            summary: candidate.entry.summary ?? '',
            cefr_level: candidate.entry.cefr_level,
            matched_skills: candidate.matched_skills,
            matched_topics: candidate.matched_topics,
            license: candidate.entry.license,
            score: candidate.score,
          }),
        ],
      );
      itemOrder += 1;
    }

    for (const q of input.content.questions) {
      await sql.query(
        `INSERT INTO learning_package_items (
           id, package_id, content_index_id, item_order, item_kind, source_origin, payload_json
         ) VALUES (
           $1, $2, NULL, $3, $4, 'generated', $5::jsonb
         )`,
        [
          randomUUID(),
          packageId,
          itemOrder,
          q.question_kind,
          JSON.stringify({
            id: q.id,
            skill: q.skill,
            question_kind: q.question_kind,
            prompt: q.prompt,
            ...(q.options ? { options: q.options } : {}),
            ...(typeof q.correct_option_index === 'number'
              ? { correct_option_index: q.correct_option_index }
              : {}),
            rubric_criteria: q.rubric_criteria,
            cefr_level: q.cefr_level,
            points: q.points,
            target_topic: q.target_topic,
          }),
        ],
      );
      itemOrder += 1;
    }

    const existingDraft = await sql.query<{ id: string }>(
      `SELECT id FROM pce_module_evaluations
       WHERE module_id = $1 AND status = 'draft'
       ORDER BY created_at DESC LIMIT 1`,
      [input.moduleId],
    );

    let evaluationId: string;
    if (existingDraft.rows[0]) {
      evaluationId = existingDraft.rows[0].id;
      await sql.query(
        `UPDATE pce_module_evaluations
         SET package_id = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [evaluationId, packageId],
      );
    } else {
      evaluationId = randomUUID();
      await sql.query(
        `INSERT INTO pce_module_evaluations (
           id, framework_id, module_id, enrollment_id, student_id, package_id, status
         ) VALUES (
           $1, $2, $3, $4, $5, $6, 'draft'
         )`,
        [
          evaluationId,
          input.frameworkId,
          input.moduleId,
          input.enrollmentId,
          input.studentId,
          packageId,
        ],
      );
    }

    const evalRes = await sql.query<PceModuleEvaluationRow>(
      `SELECT id, framework_id, module_id, enrollment_id, student_id, package_id, status,
              student_answers_json, skill_scores_json,
              overall_score::float8 AS overall_score,
              achieved_cefr, mastery_decision, adaptation_summary_json, next_module_id,
              teacher_feedback, graded_by,
              ${TS('submitted_at', 'submitted_at')},
              ${TS('graded_at', 'graded_at')},
              ${TS('created_at', 'created_at')},
              ${TS('updated_at', 'updated_at')}
       FROM pce_module_evaluations
       WHERE id = $1`,
      [evaluationId],
    );
    const savedEval = evalRes.rows[0];
    if (!savedEval) {
      throw new Error('Failed to persist pce_module_evaluations row');
    }
    return {
      evaluation: this.mapEvaluationRow(savedEval),
      packageId,
    };
  }

  async findEvaluationWithContext(
    sql: SqlClient,
    evaluationId: string,
    lock = false,
  ): Promise<EvaluationWithContextRow | null> {
    const res = await sql.query<
      PceModuleEvaluationRow & {
        mentor_id: string;
        module_index: number;
        module_title: string;
        module_target_cefr: CefrBand;
        module_topics_json: string[];
        package_content_json: Record<string, unknown> | null;
      }
    >(
      `SELECT ev.id, ev.framework_id, ev.module_id, ev.enrollment_id, ev.student_id,
              ev.package_id, ev.status, ev.student_answers_json, ev.skill_scores_json,
              ev.overall_score::float8 AS overall_score,
              ev.achieved_cefr, ev.mastery_decision, ev.adaptation_summary_json,
              ev.next_module_id, ev.teacher_feedback, ev.graded_by,
              ${TS('ev.submitted_at', 'submitted_at')},
              ${TS('ev.graded_at', 'graded_at')},
              ${TS('ev.created_at', 'created_at')},
              ${TS('ev.updated_at', 'updated_at')},
              e.mentor_id,
              m.module_index,
              m.title AS module_title,
              m.target_cefr AS module_target_cefr,
              m.topics_json AS module_topics_json,
              lp.content_json AS package_content_json
       FROM pce_module_evaluations ev
       JOIN curriculum_modules m ON m.id = ev.module_id
       JOIN enrollments e ON e.id = ev.enrollment_id
       LEFT JOIN learning_packages lp ON lp.id = ev.package_id
       WHERE ev.id = $1${lock ? ' FOR UPDATE OF ev' : ''}`,
      [evaluationId],
    );
    const row = res.rows[0];
    if (!row) return null;
    const {
      mentor_id,
      module_index,
      module_title,
      module_target_cefr,
      module_topics_json,
      package_content_json,
      ...evalFields
    } = row;
    return {
      evaluation: this.mapEvaluationRow(evalFields),
      mentor_id,
      module_index: Number(module_index),
      module_title,
      module_target_cefr,
      module_topics_json: Array.isArray(module_topics_json) ? module_topics_json : [],
      package_content_json: package_content_json ?? null,
    };
  }

  async submitModuleEvaluation(
    sql: SqlClient,
    evaluationId: string,
    studentId: string,
    answers: Readonly<Record<string, Stage5StudentAnswerValue>>,
    now: Date,
  ): Promise<{
    evaluation: PceModuleEvaluationRow;
    objective_scoring: Stage5ObjectiveScoringResult;
  }> {
    const ctx = await this.findEvaluationWithContext(sql, evaluationId, true);
    if (!ctx) {
      throw new AppError(404, 'NOT_FOUND');
    }
    if (ctx.evaluation.student_id !== studentId) {
      throw new AppError(403, 'FORBIDDEN');
    }
    if (ctx.evaluation.status !== 'assigned') {
      throw new AppError(409, 'INVALID_STATE');
    }

    let objectiveScoring: Stage5ObjectiveScoringResult = {
      objective_score_pct: null,
      answered_count: 0,
      total_objective_count: 0,
      correct_count: 0,
      earned_points: 0,
      total_objective_points: 0,
      per_skill_objective_scores: {},
      weak_topics: [],
      mastered_topics: [],
    };

    if (ctx.package_content_json) {
      const { rubric: _ignoredRubric, ...stage5Candidate } = ctx.package_content_json;
      void _ignoredRubric;
      const parsed = stage5ModuleEvalContentSchema.safeParse(stage5Candidate);
      if (parsed.success) {
        objectiveScoring = scoreObjectiveStage5Answers(parsed.data, answers);
      }
    }

    await sql.query(
      `UPDATE pce_module_evaluations
       SET student_answers_json = $2::jsonb,
           skill_scores_json = $3::jsonb,
           overall_score = $4,
           status = 'submitted',
           submitted_at = $5,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [
        evaluationId,
        JSON.stringify(answers),
        JSON.stringify(objectiveScoring.per_skill_objective_scores),
        objectiveScoring.objective_score_pct,
        now,
      ],
    );

    const refreshed = await this.findEvaluationWithContext(sql, evaluationId);
    if (!refreshed) {
      throw new AppError(404, 'NOT_FOUND');
    }
    return {
      evaluation: refreshed.evaluation,
      objective_scoring: objectiveScoring,
    };
  }

  async gradeModuleEvaluation(
    sql: SqlClient,
    evaluationId: string,
    teacherId: string,
    input: GradeModuleEvaluationRepoInput,
  ): Promise<PceModuleEvaluationRow> {
    const ctx = await this.findEvaluationWithContext(sql, evaluationId, true);
    if (!ctx) {
      throw new AppError(404, 'NOT_FOUND');
    }
    if (
      !input.isAdmin &&
      (ctx.mentor_id !== teacherId || ctx.evaluation.student_id === teacherId)
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    if (ctx.evaluation.status !== 'assigned' && ctx.evaluation.status !== 'submitted') {
      throw new AppError(409, 'INVALID_STATE');
    }

    await sql.query(
      `UPDATE pce_module_evaluations
       SET skill_scores_json = $2::jsonb,
           overall_score = $3,
           achieved_cefr = $4,
           mastery_decision = $5,
           adaptation_summary_json = $6::jsonb,
           teacher_feedback = $7,
           graded_by = $8,
           graded_at = $9,
           status = 'graded',
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [
        evaluationId,
        JSON.stringify(input.skillScores),
        input.overallScore,
        input.achievedCefr,
        input.masteryDecision,
        JSON.stringify(input.adaptationSummary),
        input.teacherFeedback,
        teacherId,
        input.now,
      ],
    );

    await sql.query(
      `UPDATE curriculum_modules
       SET status = 'completed',
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [ctx.evaluation.module_id],
    );

    const refreshed = await this.findEvaluationWithContext(sql, evaluationId);
    if (!refreshed) {
      throw new AppError(404, 'NOT_FOUND');
    }
    return refreshed.evaluation;
  }

  async upsertAdaptedNextModule(
    sql: SqlClient,
    input: AdaptedNextModulePersistInput,
  ): Promise<{ module: CurriculumModuleRow; lessonIds: string[]; packageIds: string[] }> {
    const modDraft = input.moduleDraft;
    const moduleRes = await sql.query<CurriculumModuleRow>(
      `INSERT INTO curriculum_modules (
         id, framework_id, module_index, title, target_cefr,
         learning_objectives_json, topics_json, status,
         adapted_from_evaluation_id, adaptation_notes
       ) VALUES (
         $1, $2, $3, $4, $5,
         $6::jsonb, $7::jsonb, 'pending_review',
         $8, $9
       )
       ON CONFLICT (framework_id, module_index) DO UPDATE
       SET title = EXCLUDED.title,
           target_cefr = EXCLUDED.target_cefr,
           learning_objectives_json = EXCLUDED.learning_objectives_json,
           topics_json = EXCLUDED.topics_json,
           status = 'pending_review',
           adapted_from_evaluation_id = EXCLUDED.adapted_from_evaluation_id,
           adaptation_notes = EXCLUDED.adaptation_notes,
           version = curriculum_modules.version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE ${replaceableModule}
       RETURNING id, framework_id, module_index, title, target_cefr,
                 learning_objectives_json, topics_json, status, synced_plan_id,
                 approved_by, ${TS('approved_at', 'approved_at')}, version,
                 adapted_from_evaluation_id, adaptation_notes,
                 ${TS('created_at', 'created_at')},
                 ${TS('updated_at', 'updated_at')}`,
      [
        randomUUID(),
        input.frameworkId,
        modDraft.module_index,
        modDraft.title.slice(0, 200),
        modDraft.target_cefr,
        JSON.stringify(modDraft.learning_objectives),
        JSON.stringify(modDraft.topics),
        input.evaluationId,
        input.adaptationNotes.slice(0, 500),
      ],
    );
    const modRow = moduleRes.rows[0];
    if (!modRow) {
      throw new AppError(409, 'IMMUTABLE_PUBLISHED');
    }

    await sql.query(`DELETE FROM curriculum_lessons WHERE module_id = $1`, [modRow.id]);

    const lessonIds: string[] = [];
    for (const lesson of modDraft.lessons) {
      const lessonId = randomUUID();
      await sql.query(
        `INSERT INTO curriculum_lessons (
           id, module_id, lesson_index, title, plan_json, status
         ) VALUES (
           $1, $2, $3, $4, $5::jsonb, 'pending_review'
         )`,
        [
          lessonId,
          modRow.id,
          lesson.lesson_index,
          lesson.title.slice(0, 200),
          JSON.stringify({
            target_cefr: lesson.target_cefr,
            focus_skills: lesson.focus_skills,
            duration_minutes: lesson.duration_minutes,
            learning_objectives: lesson.learning_objectives,
            topics: lesson.topics,
            warm_up: lesson.warm_up,
            core_tasks: lesson.core_tasks,
            wrap_up: lesson.wrap_up,
            ...(lesson.homework_hint ? { homework_hint: lesson.homework_hint } : {}),
          }),
        ],
      );
      lessonIds.push(lessonId);
    }

    await sql.query(
      `UPDATE learning_packages
       SET review_status = 'rejected',
           review_note = COALESCE(review_note, 'Replaced by adapted Module draft'),
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE module_id = $1
         AND stage = 'stage_2_module'
         AND review_status = 'pending_review'`,
      [modRow.id],
    );

    const syllabusPkgId = randomUUID();
    await sql.query(
      `INSERT INTO learning_packages (
         id, student_id, enrollment_id, framework_id, module_id, lesson_id,
         stage, package_type, title, content_json, provenance,
         validation_report_json, review_status
       ) VALUES (
         $1, $2, $3, $4, $5, NULL,
         'stage_2_module', 'syllabus', $6, $7::jsonb, $8,
         $9::jsonb, 'pending_review'
       )`,
      [
        syllabusPkgId,
        input.studentId,
        input.enrollmentId,
        input.frameworkId,
        modRow.id,
        `Giáo trình ${modDraft.title}`.slice(0, 200),
        JSON.stringify({
          summary: modDraft.summary,
          entry_cefr: modDraft.entry_cefr,
          target_cefr: modDraft.target_cefr,
          scaffolding_level: modDraft.scaffolding_level,
          estimated_weeks: modDraft.estimated_weeks,
          learning_objectives: modDraft.learning_objectives,
          topics: modDraft.topics,
          focus_skills: modDraft.focus_skills,
          lessons_count: modDraft.lessons.length,
          adapted_from_evaluation_id: input.evaluationId,
          adaptation_notes: input.adaptationNotes,
        }),
        input.provenance,
        JSON.stringify(input.syllabusValidation),
      ],
    );

    const practicePkgId = randomUUID();
    await sql.query(
      `INSERT INTO learning_packages (
         id, student_id, enrollment_id, framework_id, module_id, lesson_id,
         stage, package_type, title, content_json, provenance,
         validation_report_json, review_status
       ) VALUES (
         $1, $2, $3, $4, $5, NULL,
         'stage_2_module', 'practice', $6, $7::jsonb, $8,
         $9::jsonb, 'pending_review'
       )`,
      [
        practicePkgId,
        input.studentId,
        input.enrollmentId,
        input.frameworkId,
        modRow.id,
        `Học liệu & bài luyện tập ${modDraft.title}`.slice(0, 200),
        JSON.stringify({
          target_cefr: modDraft.target_cefr,
          retrieved_count: input.retrievedItems.length,
          generated_count: input.generatedItems.length,
          rubric: input.rubric,
        }),
        input.provenance,
        JSON.stringify(input.practiceValidation),
      ],
    );

    let itemOrder = 0;
    for (const candidate of input.retrievedItems) {
      await sql.query(
        `INSERT INTO learning_package_items (
           id, package_id, content_index_id, item_order, item_kind, source_origin, payload_json
         ) VALUES (
           $1, $2, $3, $4, $5, 'retrieved', $6::jsonb
         )`,
        [
          randomUUID(),
          practicePkgId,
          candidate.entry.id,
          itemOrder,
          candidate.entry.mime_type.startsWith('audio/')
            ? 'audio_dialogue'
            : candidate.entry.source_kind,
          JSON.stringify({
            title: candidate.entry.title,
            summary: candidate.entry.summary ?? '',
            cefr_level: candidate.entry.cefr_level,
            matched_skills: candidate.matched_skills,
            matched_topics: candidate.matched_topics,
            license: candidate.entry.license,
            score: candidate.score,
          }),
        ],
      );
      itemOrder += 1;
    }

    for (const generated of input.generatedItems) {
      await sql.query(
        `INSERT INTO learning_package_items (
           id, package_id, content_index_id, item_order, item_kind, source_origin, payload_json
         ) VALUES (
           $1, $2, NULL, $3, $4, 'generated', $5::jsonb
         )`,
        [
          randomUUID(),
          practicePkgId,
          itemOrder,
          generated.item_kind.slice(0, 64),
          JSON.stringify({
            title: generated.title,
            skill: generated.skill,
            cefr_level: generated.cefr_level,
            instructions: generated.instructions,
            prompt: generated.prompt,
            target_topics: generated.target_topics,
            estimated_minutes: generated.estimated_minutes,
          }),
        ],
      );
      itemOrder += 1;
    }

    await sql.query(
      `UPDATE pce_module_evaluations
       SET next_module_id = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [input.evaluationId, modRow.id],
    );

    return {
      module: {
        ...modRow,
        module_index: Number(modRow.module_index),
        version: Number(modRow.version),
      },
      lessonIds,
      packageIds: [syllabusPkgId, practicePkgId],
    };
  }

  async upsertStage6CompetencyReport(
    sql: SqlClient,
    input: Stage6PersistInput,
  ): Promise<{ packageId: string }> {
    await sql.query(
      `UPDATE learning_packages
       SET review_status = 'rejected',
           review_note = COALESCE(review_note, 'Replaced by regenerated Stage 6 competency report'),
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE framework_id = $1
         AND stage = 'stage_6_final_report'
         AND review_status = 'pending_review'`,
      [input.frameworkId],
    );

    const packageId = randomUUID();
    await sql.query(
      `INSERT INTO learning_packages (
         id, student_id, enrollment_id, framework_id, module_id, lesson_id, booked_lesson_id,
         stage, package_type, title, content_json, provenance,
         validation_report_json, review_status, version
       ) VALUES (
         $1, $2, $3, $4, NULL, NULL, NULL,
         'stage_6_final_report', 'competency_report', $5, $6::jsonb, $7,
         $8::jsonb, 'pending_review', 1
       )`,
      [
        packageId,
        input.studentId,
        input.enrollmentId,
        input.frameworkId,
        input.title.slice(0, 200),
        JSON.stringify(input.content),
        input.provenance,
        JSON.stringify(input.validationReport),
      ],
    );

    let itemOrder = 0;
    for (const candidate of input.retrievedItems) {
      await sql.query(
        `INSERT INTO learning_package_items (
           id, package_id, content_index_id, item_order, item_kind, source_origin, payload_json
         ) VALUES (
           $1, $2, $3, $4, $5, 'retrieved', $6::jsonb
         )`,
        [
          randomUUID(),
          packageId,
          candidate.entry.id,
          itemOrder,
          candidate.entry.mime_type.startsWith('audio/')
            ? 'audio_dialogue'
            : candidate.entry.source_kind,
          JSON.stringify({
            title: candidate.entry.title,
            summary: candidate.entry.summary ?? '',
            cefr_level: candidate.entry.cefr_level,
            matched_skills: candidate.matched_skills,
            matched_topics: candidate.matched_topics,
            license: candidate.entry.license,
            score: candidate.score,
          }),
        ],
      );
      itemOrder += 1;
    }

    for (const milestone of input.content.continuation_roadmap.next_milestones) {
      await sql.query(
        `INSERT INTO learning_package_items (
           id, package_id, content_index_id, item_order, item_kind, source_origin, payload_json
         ) VALUES (
           $1, $2, NULL, $3, 'continuation_milestone', 'generated', $4::jsonb
         )`,
        [randomUUID(), packageId, itemOrder, JSON.stringify(milestone)],
      );
      itemOrder += 1;
    }

    return { packageId };
  }

  async startContinuationFramework(
    sql: SqlClient,
    studentId: string,
    reportPackageId?: string | null,
    disclaimer = 'Đề xuất AI sơ bộ, giáo viên xác nhận khi ghi danh',
  ): Promise<{
    continuation_framework_id: string;
    framework: CurriculumFrameworkRow;
    already_existed: boolean;
  }> {
    let reportPkg: LearningPackageRow | null = null;
    if (reportPackageId) {
      reportPkg = await this.findPackageById(sql, reportPackageId);
    } else {
      const latestReportRes = await sql.query<LearningPackageRow>(
        `SELECT lp.id, lp.student_id, lp.enrollment_id, lp.framework_id, lp.module_id, lp.lesson_id,
                lp.booked_lesson_id, lp.synced_assignment_id,
                lp.stage, lp.package_type, lp.title, lp.content_json, lp.provenance,
                lp.validation_report_json, lp.review_status, lp.reviewed_by, lp.review_note,
                ${TS('lp.reviewed_at', 'reviewed_at')}, lp.version,
                ${TS('lp.created_at', 'created_at')},
                ${TS('lp.updated_at', 'updated_at')}
         FROM learning_packages lp
         WHERE lp.student_id = $1
           AND lp.stage = 'stage_6_final_report'
           AND lp.review_status = 'approved'
         ORDER BY lp.reviewed_at DESC NULLS LAST, lp.created_at DESC, lp.id DESC
         LIMIT 1`,
        [studentId],
      );
      reportPkg = latestReportRes.rows[0] ?? null;
    }

    if (!reportPkg) {
      throw new AppError(404, 'NOT_FOUND');
    }
    if (reportPkg.student_id !== studentId) {
      throw new AppError(403, 'FORBIDDEN');
    }
    if (reportPkg.stage !== 'stage_6_final_report' || reportPkg.review_status !== 'approved') {
      throw new AppError(409, 'INVALID_STATE');
    }

    const sourceFramework = await this.findFrameworkById(sql, reportPkg.framework_id, true);
    if (!sourceFramework) {
      throw new AppError(404, 'NOT_FOUND');
    }

    // Idempotent: return existing continuation framework if already started
    if (sourceFramework.continuation_framework_id) {
      const existing = await this.findFrameworkById(sql, sourceFramework.continuation_framework_id);
      if (existing) {
        return {
          continuation_framework_id: existing.id,
          framework: existing,
          already_existed: true,
        };
      }
    }

    const parsedReport = stage6CompetencyReportContentSchema.safeParse(reportPkg.content_json);
    if (!parsedReport.success) {
      throw new AppError(409, 'INVALID_STATE');
    }
    const report = parsedReport.data;
    const cont = report.continuation_roadmap;

    const continuationId = randomUUID();
    const weeksPerMilestone = Math.max(
      2,
      Math.min(12, Math.round(cont.recommended_weeks / Math.max(1, cont.next_milestones.length))),
    );
    const continuationRoadmap: RoadmapDraft = {
      title: cont.recommended_track_title.slice(0, 200),
      summary: `Lộ trình tiếp nối ${report.exit_cefr} → ${cont.next_target_cefr} (${cont.recommended_weeks} tuần) dựa trên báo cáo năng lực đã xác nhận.`,
      entry_cefr: report.exit_cefr,
      target_cefr: cont.next_target_cefr,
      total_weeks: Math.max(4, Math.min(52, cont.recommended_weeks)),
      weekly_cadence: {
        sessions_per_week: 3,
        minutes_per_session: 45,
        self_study_minutes_per_week: 90,
      },
      milestones: cont.next_milestones.map((ms) => ({
        module_index: ms.module_index,
        title: ms.title,
        target_cefr: ms.target_cefr,
        focus_skills: ms.focus_skills,
        key_outcome: `Đạt mục tiêu ${ms.title} ở mức ${ms.target_cefr}`,
        estimated_weeks: weeksPerMilestone,
      })),
      module_outlines: cont.next_milestones.map((ms, idx) => ({
        module_index: ms.module_index,
        title: ms.title,
        target_cefr: ms.target_cefr,
        learning_objectives: [
          report.remaining_focus[idx] ?? `Nâng năng lực ${ms.title} lên ${ms.target_cefr}`,
        ],
        topics: report.remaining_focus.length > 0 ? report.remaining_focus.slice(0, 3) : [ms.title],
        focus_skills: ms.focus_skills,
        estimated_lessons: ms.estimated_lessons,
      })),
      disclaimer,
    };

    const nextLearnerProfile: Record<string, unknown> = {
      ...(sourceFramework.learner_profile_json ?? {}),
      entry_cefr: report.exit_cefr,
      target_cefr: cont.next_target_cefr,
      skill_scores: report.exit_skill_scores,
      weak_topics: report.remaining_focus,
      continuation_from_framework_id: sourceFramework.id,
      continuation_from_report_id: reportPkg.id,
    };

    const fwProvenance: PceFrameworkProvenance =
      reportPkg.provenance === 'ai_only' || reportPkg.provenance === 'hybrid'
        ? 'ai_live'
        : 'deterministic_fallback';

    await sql.query(
      `INSERT INTO curriculum_frameworks (
         id, student_id, enrollment_id, source_assessment_id, assessment_mode,
         status, entry_cefr, target_cefr, learner_profile_json, roadmap_json,
         validation_report_json, provenance
       ) VALUES (
         $1, $2, NULL, NULL, 'full',
         'draft_preview', $3, $4, $5::jsonb, $6::jsonb,
         $7::jsonb, $8
       )`,
      [
        continuationId,
        studentId,
        report.exit_cefr,
        cont.next_target_cefr,
        JSON.stringify(nextLearnerProfile),
        JSON.stringify(continuationRoadmap),
        JSON.stringify(reportPkg.validation_report_json ?? { passed: true }),
        fwProvenance,
      ],
    );

    for (const outline of continuationRoadmap.module_outlines) {
      await sql.query(
        `INSERT INTO curriculum_modules (
           id, framework_id, module_index, title, target_cefr,
           learning_objectives_json, topics_json, status
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6::jsonb, $7::jsonb, 'outlined'
         )`,
        [
          randomUUID(),
          continuationId,
          outline.module_index,
          outline.title.slice(0, 200),
          outline.target_cefr,
          JSON.stringify(outline.learning_objectives),
          JSON.stringify(outline.topics),
        ],
      );
    }

    await sql.query(
      `INSERT INTO learning_packages (
         id, student_id, enrollment_id, framework_id, module_id, lesson_id,
         stage, package_type, title, content_json, provenance,
         validation_report_json, review_status
       ) VALUES (
         $1, $2, NULL, $3, NULL, NULL,
         'stage_1_roadmap', 'syllabus', $4, $5::jsonb, $6,
         $7::jsonb, 'preview_only'
       )`,
      [
        randomUUID(),
        studentId,
        continuationId,
        continuationRoadmap.title.slice(0, 200),
        JSON.stringify({ roadmap: continuationRoadmap, disclaimer }),
        fwProvenance === 'ai_live' ? 'ai_only' : 'deterministic_fallback',
        JSON.stringify(reportPkg.validation_report_json ?? { passed: true }),
      ],
    );

    await sql.query(
      `UPDATE curriculum_frameworks
       SET continuation_framework_id = $2,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [sourceFramework.id, continuationId],
    );

    const created = await this.findFrameworkById(sql, continuationId);
    if (!created) {
      throw new Error('Failed to load created continuation framework');
    }

    return {
      continuation_framework_id: continuationId,
      framework: created,
      already_existed: false,
    };
  }

  async getStudentCompetencyReportView(
    sql: SqlClient,
    actor: Actor,
    options: { enrollmentId?: string | null; studentId?: string | null } = {},
  ): Promise<StudentCompetencyReportRepoResult> {
    const isAdmin = isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
    const isTeacher = actor.roles.includes('teacher');
    const isStudent = actor.roles.includes('student');
    if (!isAdmin && !isTeacher && !isStudent) {
      throw new AppError(403, 'FORBIDDEN');
    }

    let framework: CurriculumFrameworkRow | null = null;
    let canSeeDrafts = isAdmin;

    if (options.enrollmentId) {
      const enrRes = await sql.query<{
        id: string;
        student_id: string;
        mentor_id: string;
        has_teacher_lesson: boolean;
      }>(
        `SELECT e.id,
                e.student_id,
                e.mentor_id,
                CASE
                  WHEN $3::boolean THEN EXISTS(
                    SELECT 1 FROM lesson_details l
                    WHERE l.enrollment_id = e.id AND l.teacher_id = $2 AND l.status <> 'cancelled'
                  )
                  ELSE FALSE
                END AS has_teacher_lesson
         FROM enrollments e
         WHERE e.id = $1`,
        [options.enrollmentId, actor.id, isTeacher],
      );
      const enr = enrRes.rows[0];
      if (!enr) {
        throw new AppError(404, 'NOT_FOUND');
      }
      const isTeacherOwner =
        isTeacher &&
        enr.student_id !== actor.id &&
        (enr.mentor_id === actor.id || Boolean(enr.has_teacher_lesson));
      const isStudentOwner = isStudent && enr.student_id === actor.id;
      if (!isAdmin && !isTeacherOwner && !isStudentOwner) {
        throw new AppError(403, 'FORBIDDEN');
      }
      canSeeDrafts = isAdmin || isTeacherOwner;
      framework =
        (await this.findFrameworkByEnrollment(sql, enr.id)) ??
        (await this.findLatestFrameworkForStudent(sql, enr.student_id));
    } else if ((isAdmin || isTeacher) && options.studentId && options.studentId !== actor.id) {
      if (!isAdmin) {
        const ownsStudent = await sql.query<{ id: string }>(
          `SELECT id FROM enrollments WHERE student_id = $1 AND mentor_id = $2 LIMIT 1`,
          [options.studentId, actor.id],
        );
        if (!ownsStudent.rows[0]) {
          throw new AppError(403, 'FORBIDDEN');
        }
      }
      canSeeDrafts = true;
      framework = await this.findLatestFrameworkForStudent(sql, options.studentId);
    } else {
      if (!isStudent) {
        throw new AppError(403, 'FORBIDDEN');
      }
      canSeeDrafts = false;
      framework = await this.findLatestFrameworkForStudent(sql, actor.id);
    }

    if (!framework) {
      return {
        framework: null,
        evaluations: [],
        competency_report: null,
        can_see_drafts: canSeeDrafts,
      };
    }

    const studentOnly = !canSeeDrafts;
    const [evalRes, reportRes] = await Promise.all([
      sql.query<PceModuleEvaluationRow>(
        `SELECT id, framework_id, module_id, enrollment_id, student_id, package_id, status,
                student_answers_json, skill_scores_json,
                overall_score::float8 AS overall_score,
                achieved_cefr, mastery_decision, adaptation_summary_json, next_module_id,
                teacher_feedback, graded_by,
                ${TS('submitted_at', 'submitted_at')},
                ${TS('graded_at', 'graded_at')},
                ${TS('created_at', 'created_at')},
                ${TS('updated_at', 'updated_at')}
         FROM pce_module_evaluations
         WHERE framework_id = $1
           AND ($2::boolean = FALSE OR status IN ('assigned', 'submitted', 'graded'))
         ORDER BY created_at ASC, id ASC`,
        [framework.id, studentOnly],
      ),
      sql.query<LearningPackageRow>(
        `SELECT lp.id, lp.student_id, lp.enrollment_id, lp.framework_id, lp.module_id, lp.lesson_id,
                lp.booked_lesson_id, lp.synced_assignment_id,
                lp.stage, lp.package_type, lp.title, lp.content_json, lp.provenance,
                lp.validation_report_json, lp.review_status, lp.reviewed_by, lp.review_note,
                ${TS('lp.reviewed_at', 'reviewed_at')}, lp.version,
                ${TS('lp.created_at', 'created_at')},
                ${TS('lp.updated_at', 'updated_at')}
         FROM learning_packages lp
         WHERE lp.framework_id = $1
           AND lp.stage = 'stage_6_final_report'
           AND ($2::boolean = FALSE OR lp.review_status = 'approved')
         ORDER BY (lp.review_status = 'approved') DESC, lp.created_at DESC, lp.id DESC
         LIMIT 1`,
        [framework.id, studentOnly],
      ),
    ]);

    const reportRow = reportRes.rows[0] ?? null;
    return {
      framework,
      evaluations: evalRes.rows.map((r) => this.mapEvaluationRow(r)),
      competency_report: reportRow ? { ...reportRow, version: Number(reportRow.version) } : null,
      can_see_drafts: canSeeDrafts,
    };
  }

  async listEnrollmentEvaluations(
    sql: SqlClient,
    enrollmentId: string,
    actor: Actor,
  ): Promise<{
    enrollment_id: string;
    framework_id: string | null;
    evaluations: PceModuleEvaluationRow[];
  }> {
    const isAdmin = isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
    const isTeacher = actor.roles.includes('teacher');
    if (!isAdmin && !isTeacher) {
      throw new AppError(403, 'FORBIDDEN');
    }

    const enrRes = await sql.query<{ id: string; mentor_id: string; student_id: string }>(
      `SELECT id, mentor_id, student_id FROM enrollments WHERE id = $1`,
      [enrollmentId],
    );
    const enr = enrRes.rows[0];
    if (!enr) {
      throw new AppError(404, 'NOT_FOUND');
    }
    if (!isAdmin && (enr.mentor_id !== actor.id || enr.student_id === actor.id)) {
      throw new AppError(403, 'FORBIDDEN');
    }

    const [framework, evalRes] = await Promise.all([
      this.findFrameworkByEnrollment(sql, enrollmentId),
      sql.query<PceModuleEvaluationRow>(
        `SELECT ev.id, ev.framework_id, ev.module_id, ev.enrollment_id, ev.student_id,
                ev.package_id, ev.status, ev.student_answers_json, ev.skill_scores_json,
                ev.overall_score::float8 AS overall_score,
                ev.achieved_cefr, ev.mastery_decision, ev.adaptation_summary_json,
                ev.next_module_id, ev.teacher_feedback, ev.graded_by,
                ${TS('ev.submitted_at', 'submitted_at')},
                ${TS('ev.graded_at', 'graded_at')},
                ${TS('ev.created_at', 'created_at')},
                ${TS('ev.updated_at', 'updated_at')}
         FROM pce_module_evaluations ev
         JOIN curriculum_modules m ON m.id = ev.module_id
         WHERE ev.enrollment_id = $1
         ORDER BY m.module_index ASC, ev.created_at DESC, ev.id DESC`,
        [enrollmentId],
      ),
    ]);

    return {
      enrollment_id: enrollmentId,
      framework_id: framework?.id ?? null,
      evaluations: evalRes.rows.map((r) => this.mapEvaluationRow(r)),
    };
  }
}
