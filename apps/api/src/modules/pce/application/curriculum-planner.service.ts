import {
  buildSkillProfile,
  proposeNextTask,
  officeGoal,
  catalog,
} from '../domain/placement-evidence.policy';
import { PlacementRecommendationService } from '../../first-conversation/placement-recommendation.service';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import { AppError } from '../../../shared/errors/app-error';
import type { Stage2ModuleTrigger } from '../../academics/enrollment-requests.service';
import { AiSettingsService } from '../../ai/application/ai-settings.service';
import type { PaidEnrollmentPceTrigger } from '../../billing/billing.public';
import type { ContentValidationReport } from '../../exams/content-validation.policy';
import type {
  AiProfileSummary,
  Stage1FrameworkTrigger,
} from '../../first-conversation/first-conversation.schemas';
import {
  deriveStudentProfileSyncFromOnboarding,
  syncStudentProfileFromOnboarding,
} from '../../first-conversation/profile-sync.policy';
import { KanbanService } from '../../learning/application/kanban.service';
import type { Stage4RemedialTrigger } from '../../learning/application/lesson-notes.service';
import { SKILLS, type Skill } from '../../learning/learning.public';
import { deliverNotification } from '../../notifications/notifications.public';
import type { Stage3PreLessonTrigger } from '../../scheduling/booking.service';
import {
  applyContentFitToEnvelope,
  calibrateTargetDifficulty,
  type ContentFitCalibrationState,
  type ModuleAdaptationResult,
} from '../domain/difficulty-calibration.policy';
import {
  analyzeLearnerGaps,
  extractRemedialTargetsFromLessonErrors,
  type Stage6ModuleEvalEvidence,
} from '../domain/knowledge-gap-analyzer.policy';
import {
  learnerGapProfileSchema,
  roadmapDraftSchema,
  roadmapModuleOutlineSchema,
  type CefrBand,
  type DifficultyEnvelope,
  type LearnerGapProfile,
  type LessonErrorSignal,
  type PceFrameworkProvenance,
  type PcePackageProvenance,
  type RankedContentCandidate,
  type RoadmapDraft,
  type Stage3PreLessonContent,
  type Stage4RemedialContent,
  type Stage5ModuleEvalContent,
  type Stage6CompetencyReportContent,
} from '../domain/pce.types';
import {
  PceRepository,
  type CurriculumModuleRow,
  type PceModuleEvaluationRow,
} from '../infrastructure/pce.repository';
import { LearningMaterialRetrieverService } from './learning-material-retriever.service';
import { PceContentGeneratorService } from './pce-content-generator.service';

const SKILL_SET = new Set<string>(SKILLS);

export interface Stage1GenerationResult {
  framework_id: string;
  status: 'draft_preview' | 'pending_review' | 'approved' | 'active';
  provenance: PceFrameworkProvenance;
  validation_report: ContentValidationReport;
  profile_summary?: AiProfileSummary;
}

export interface Stage2GenerationResult {
  framework_id: string;
  module_id: string;
  status: 'pending_review';
  provenance: PcePackageProvenance;
  retrieved_count: number;
  generated_count: number;
  validation_report: ContentValidationReport;
}

export interface Stage3GenerationResult {
  lesson_id: string;
  package_id: string;
  curriculum_lesson_id: string | null;
  review_status: 'pending_review';
  provenance: PcePackageProvenance;
  retrieved_count: number;
  generated_count: number;
  content: Stage3PreLessonContent;
  validation_report: ContentValidationReport;
}

export interface Stage4GenerationResult {
  lesson_id: string;
  package_id: string;
  review_status: 'auto_released' | 'pending_review';
  auto_released: boolean;
  synced_assignment_id: string | null;
  provenance: PcePackageProvenance;
  retrieved_count: number;
  generated_count: number;
  content: Stage4RemedialContent;
  validation_report: ContentValidationReport;
}

export interface Stage5GenerationResult {
  module_id: string;
  evaluation: PceModuleEvaluationRow;
  package_id: string;
  provenance: PcePackageProvenance;
  retrieved_count: number;
  generated_count: number;
  content: Stage5ModuleEvalContent;
  validation_report: ContentValidationReport;
}

export interface AdaptedModuleDraftResult {
  module: CurriculumModuleRow;
  lesson_ids: string[];
  package_ids: string[];
  provenance: PcePackageProvenance;
}

export interface Stage6GenerationResult {
  enrollment_id: string;
  framework_id: string;
  package_id: string;
  provenance: PcePackageProvenance;
  content: Stage6CompetencyReportContent;
  validation_report: ContentValidationReport;
}

@Injectable()
export class CurriculumPlannerService
  implements
    Stage1FrameworkTrigger,
    Stage2ModuleTrigger,
    PaidEnrollmentPceTrigger,
    Stage3PreLessonTrigger,
    Stage4RemedialTrigger
{
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(PceRepository) private readonly repo: PceRepository,
    @Inject(LearningMaterialRetrieverService)
    private readonly retriever: LearningMaterialRetrieverService,
    @Inject(PceContentGeneratorService)
    private readonly generator: PceContentGeneratorService,
    @Optional() @Inject(Clock) private readonly clock?: Clock,
    @Optional() @Inject(KanbanService) private readonly kanban?: KanbanService,
    @Optional() @Inject(AiSettingsService) private readonly aiSettings?: AiSettingsService,
    @Optional()
    @Inject(PlacementRecommendationService)
    private readonly placement?: PlacementRecommendationService,
  ) {}

  private async loadContentFitCalibration(
    frameworkId: string | null,
  ): Promise<ContentFitCalibrationState | null> {
    if (!frameworkId || typeof this.db?.query !== 'function') return null;
    try {
      const row = (
        await this.db.query<{ difficulty_calibration_json: Record<string, unknown> | null }>(
          'SELECT difficulty_calibration_json FROM curriculum_frameworks WHERE id = $1 LIMIT 1',
          [frameworkId],
        )
      ).rows[0];
      const raw = row?.difficulty_calibration_json;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      const sampleCount = Number(raw['sample_count'] ?? 0);
      const adj = Number(raw['cefr_adjustment'] ?? 0);
      const bias = raw['scaffolding_bias'];
      const pace = raw['pace_signal'];
      if (
        !Number.isFinite(sampleCount) ||
        sampleCount <= 0 ||
        (adj !== -1 && adj !== 0 && adj !== 1) ||
        (bias !== 'high' && bias !== 'moderate' && bias !== 'light') ||
        (pace !== 'ease_off' && pace !== 'balanced' && pace !== 'ready_to_stretch')
      ) {
        return null;
      }
      const rollingRaw = raw['rolling_content_fit'];
      return {
        rolling_content_fit:
          typeof rollingRaw === 'number' && Number.isFinite(rollingRaw) ? rollingRaw : null,
        sample_count: Math.trunc(sampleCount),
        cefr_adjustment: adj,
        scaffolding_bias: bias,
        pace_signal: pace,
      };
    } catch {
      return null;
    }
  }

  private async isAiConsentAllowed(
    studentId: string,
    enrollmentId?: string | null,
  ): Promise<boolean> {
    try {
      if (typeof this.db?.query !== 'function') return true;
      const row = enrollmentId
        ? (
            await this.db.query<{ allowed: boolean }>(
              'SELECT allowed FROM ai_consents WHERE enrollment_id = $1 LIMIT 1',
              [enrollmentId],
            )
          ).rows[0]
        : (
            await this.db.query<{ allowed: boolean }>(
              `SELECT ac.allowed
               FROM ai_consents ac
               JOIN enrollments e ON e.id = ac.enrollment_id
               WHERE e.student_id = $1
               ORDER BY ac.updated_at DESC
               LIMIT 1`,
              [studentId],
            )
          ).rows[0];
      if (row) return Boolean(row.allowed);
      if (this.aiSettings) {
        const defaultPolicy = await this.aiSettings.resolveConsentDefault(this.db);
        return defaultPolicy === 'allowed';
      }
      return true;
    } catch {
      return true;
    }
  }

  async generateStage1Framework(
    studentId: string,
    options: NonNullable<Parameters<Stage1FrameworkTrigger['generateStage1Framework']>[1]> = {},
  ): Promise<Stage1GenerationResult> {
    let existingForUpgrade: Awaited<
      ReturnType<PceRepository['findLatestFrameworkForStudent']>
    > | null = null;
    // Do not overwrite an already enrolled/active framework if triggered manually post-enrollment
    if (options.forceRefresh || options.upgradeFallbackOnly) {
      const existing = await this.repo.findLatestFrameworkForStudent(this.db, studentId);
      if (existing) {
        const existingValidation =
          existing.validation_report_json as unknown as ContentValidationReport;
        const asExistingResult = (): Stage1GenerationResult => ({
          framework_id: existing.id,
          status: existing.status === 'superseded' ? 'draft_preview' : existing.status,
          provenance: existing.provenance,
          validation_report: existingValidation,
        });
        if (existing.enrollment_id !== null && existing.status !== 'draft_preview') {
          return asExistingResult();
        }
        if (options.upgradeFallbackOnly) {
          if (existing.provenance === 'ai_live') {
            return asExistingResult();
          }
          const liveEnabled =
            typeof this.generator.isLiveTextEnabled === 'function'
              ? await this.generator.isLiveTextEnabled()
              : false;
          if (!liveEnabled) {
            return asExistingResult();
          }
          existingForUpgrade = existing;
        }
      }
    }

    const bundle = await this.repo.loadLearnerEvidence(this.db, studentId);
    const placement = (await this.placement?.load(this.db, studentId)) ?? null;
    // The shared preview stays provisional even when a teacher already has private evidence.
    const preview = placement
      ? await proposeNextTask(buildSkillProfile([]), officeGoal, catalog)
      : undefined;
    const profile = analyzeLearnerGaps(bundle.evidenceInput, preview);

    const moduleCount =
      profile.goal_synthesis.deadline === 'week' || profile.goal_synthesis.weekly_minutes < 90
        ? 3
        : 4;
    const envelopes: DifficultyEnvelope[] = [];
    for (let idx = 1; idx <= moduleCount; idx += 1) {
      envelopes.push(calibrateTargetDifficulty(profile, idx));
    }

    let verifiedMaterials: RankedContentCandidate[] = [];
    try {
      if (!options.placementCommit && typeof this.retriever?.retrieveForObjective === 'function') {
        const previewRetrieval = await this.retriever.retrieveForObjective({
          target_cefr: profile.target_cefr,
          skills: profile.goal_synthesis.focus_skills,
          topics: profile.weak_topics.slice(0, 8),
          max_items: 8,
          recently_used_content_ids: bundle.recentlyUsedContentIds,
        });
        verifiedMaterials = previewRetrieval.retrieved;
      }
    } catch {
      verifiedMaterials = [];
    }

    const allowLiveAi =
      !placement && !options.placementCommit && (await this.isAiConsentAllowed(studentId, null));
    const generated = await this.generator.generateStage1Roadmap({
      placement: preview,
      profile,
      envelopes,
      answers: bundle.answers,
      policySkipReason: bundle.policySkipReason,
      deepDiagnostic: bundle.evidenceInput.deep_diagnostic ?? null,
      aiEvaluation: bundle.evidenceInput.ai_evaluation ?? null,
      quickListening: bundle.evidenceInput.quick_check?.listening_result ?? null,
      verifiedMaterials,
      allowLiveAi,
    });

    if (options.upgradeFallbackOnly && existingForUpgrade && generated.provenance !== 'ai_live') {
      return {
        framework_id: existingForUpgrade.id,
        status:
          existingForUpgrade.status === 'superseded' ? 'draft_preview' : existingForUpgrade.status,
        provenance: existingForUpgrade.provenance,
        validation_report:
          existingForUpgrade.validation_report_json as unknown as ContentValidationReport,
      };
    }

    const saved = await this.db.transaction(async (tx) => {
      // Fence and consume the lease in the same transaction as the preview.
      await options.placementCommit?.(tx);
      await this.placement?.recheck(tx, studentId, undefined, placement);
      if (
        placement &&
        (
          await tx.query(
            "SELECT 1 FROM curriculum_frameworks WHERE student_id=$1 AND status<>'superseded' AND enrollment_id IS NOT NULL LIMIT 1 FOR SHARE",
            [studentId],
          )
        ).rowCount
      )
        throw new AppError(409, 'IMMUTABLE_PUBLISHED');
      const persisted = await this.repo.upsertStage1Framework(tx, {
        studentId,
        sourceAssessmentId: bundle.sourceAssessmentId,
        assessmentMode: bundle.assessmentMode,
        profile,
        roadmap: generated.roadmap,
        validationReport: generated.validationReport,
        provenance: generated.provenance,
      });
      await this.repo.updateSessionAiProfileSummary(tx, studentId, generated.profileSummary);
      const profileSync = deriveStudentProfileSyncFromOnboarding({
        answers: bundle.answers,
        targetCefr: profile.target_cefr,
        focusSkills: profile.goal_synthesis.focus_skills,
        sessionsPerWeek: generated.roadmap.weekly_cadence.sessions_per_week,
      });
      await syncStudentProfileFromOnboarding(tx, studentId, profileSync);
      return persisted;
    });

    return {
      framework_id: saved.frameworkId,
      status: 'draft_preview',
      provenance: generated.provenance,
      validation_report: generated.validationReport,
      profile_summary: generated.profileSummary,
    };
  }

  async hasTrialFramework(studentId: string, excludeEnrollmentId: string): Promise<boolean> {
    const trialFramework = await this.repo.findTrialFrameworkForStudent(
      this.db,
      studentId,
      excludeEnrollmentId,
    );
    return Boolean(trialFramework?.enrollment_id);
  }

  async adoptTrialFramework(
    enrollmentId: string,
    studentId: string,
  ): Promise<{ transferred: boolean; hasModules: boolean }> {
    const existing = await this.repo.findFrameworkByEnrollment(this.db, enrollmentId);
    if (existing) {
      return { transferred: false, hasModules: false };
    }
    const trialFramework = await this.repo.findTrialFrameworkForStudent(
      this.db,
      studentId,
      enrollmentId,
    );
    if (!trialFramework || !trialFramework.enrollment_id) {
      return { transferred: false, hasModules: false };
    }
    const fromEnrollmentId = trialFramework.enrollment_id;
    try {
      const modules = await this.db.transaction(async (tx) => {
        await this.repo.transferFrameworkToEnrollment(
          tx,
          trialFramework.id,
          fromEnrollmentId,
          enrollmentId,
        );
        return this.repo.listModulesByFramework(tx, trialFramework.id);
      });
      return { transferred: true, hasModules: modules.length > 0 };
    } catch (error) {
      if (error instanceof AppError && error.status === 409 && error.code === 'INVALID_STATE') {
        // Concurrent settlement already transferred this trial framework to another paid enrollment.
        return { transferred: false, hasModules: false };
      }
      throw error;
    }
  }

  async onPaidEnrollmentSettled(
    enrollmentId: string,
    studentId?: string,
  ): Promise<{ transferred: boolean; hasModules: boolean }> {
    let resolvedStudentId = studentId;
    if (!resolvedStudentId) {
      const enrRes = await this.db.query<{ student_id: string }>(
        'SELECT student_id FROM enrollments WHERE id = $1 LIMIT 1',
        [enrollmentId],
      );
      resolvedStudentId = enrRes.rows[0]?.student_id;
    }
    if (!resolvedStudentId) {
      return { transferred: false, hasModules: false };
    }

    const adopted = await this.adoptTrialFramework(enrollmentId, resolvedStudentId);
    if (adopted.transferred) {
      if (!adopted.hasModules) {
        await this.triggerStage2Module1(enrollmentId, resolvedStudentId);
      }
      return adopted;
    }

    const existing = await this.repo.findFrameworkByEnrollment(this.db, enrollmentId);
    if (existing) {
      return adopted;
    }

    const unboundDraft = await this.repo.findLatestUnboundDraftFrameworkForStudent(
      this.db,
      resolvedStudentId,
    );
    const isSelfEnrolledPaidReq =
      (
        await this.db.query<{ id: string }>(
          `SELECT id
           FROM enrollment_requests
           WHERE enrollment_id = $1
             AND request_kind IN ('standard', 'upgrade')
           LIMIT 1`,
          [enrollmentId],
        )
      ).rows.length > 0;
    if (unboundDraft || isSelfEnrolledPaidReq) {
      await this.triggerStage2Module1(enrollmentId, resolvedStudentId);
    }
    return adopted;
  }

  async triggerStage2Module1(
    enrollmentId: string,
    studentId: string,
    options: {
      expected?: { decision: string; draft: string | null };
      teacherGuidance?: string | null | undefined;
      moduleId?: string | null | undefined;
      moduleIndex?: number | null | undefined;
      targetCefrOverride?: CefrBand | null | undefined;
      adaptedFromEvaluationId?: string | null | undefined;
      adaptationNotes?: string | null | undefined;
      existingTopics?: readonly string[] | null | undefined;
    } = {},
  ): Promise<Stage2GenerationResult> {
    let framework =
      (await this.repo.findFrameworkByEnrollment(this.db, enrollmentId)) ??
      (await this.repo.findLatestUnboundDraftFrameworkForStudent(this.db, studentId));

    if (!framework) {
      const bootstrapped = await this.generateStage1Framework(studentId, {
        trigger: 'enrollment_bootstrap',
      });
      framework =
        (typeof this.repo.findFrameworkById === 'function'
          ? await this.repo.findFrameworkById(this.db, bootstrapped.framework_id)
          : null) ??
        (await this.repo.findLatestUnboundDraftFrameworkForStudent(this.db, studentId));
    }

    if (!framework) {
      throw new Error(`Unable to resolve curriculum framework for student ${studentId}`);
    }
    const activeFramework = framework;

    if (activeFramework.enrollment_id !== enrollmentId) {
      await this.db.transaction(async (tx) => {
        await this.repo.bindFrameworkToEnrollment(tx, activeFramework.id, enrollmentId);
      });
    }

    const existingTargetModule =
      options.moduleId &&
      options.moduleIndex == null &&
      typeof this.repo.findModuleWithContext === 'function'
        ? await this.repo.findModuleWithContext(this.db, options.moduleId)
        : null;

    const targetModuleIndex = Math.max(
      1,
      Math.trunc(options.moduleIndex ?? existingTargetModule?.module.module_index ?? 1),
    );
    const effectiveAdaptedFromEvaluationId =
      options.adaptedFromEvaluationId ??
      existingTargetModule?.module.adapted_from_evaluation_id ??
      null;
    const effectiveAdaptationNotes =
      options.adaptationNotes ?? existingTargetModule?.module.adaptation_notes ?? null;
    const effectiveTargetCefrOverride =
      options.targetCefrOverride ??
      (effectiveAdaptedFromEvaluationId
        ? (existingTargetModule?.module.target_cefr ?? null)
        : null);
    const existingTopics = options.existingTopics ?? existingTargetModule?.module.topics_json ?? [];

    const bundle = await this.repo.loadLearnerEvidence(this.db, studentId, enrollmentId);
    const placement = (await this.placement?.load(this.db, studentId, enrollmentId)) ?? null;
    const rec = targetModuleIndex === 1 ? placement?.recommendation : undefined;
    const original = placement
      ? await this.repo.placementDraftVersion(
          this.db,
          activeFramework.id,
          enrollmentId,
          studentId,
          targetModuleIndex,
        )
      : null;
    if (
      options.expected &&
      (placement?.decisionId !== options.expected.decision || original !== options.expected.draft)
    )
      throw new AppError(409, 'VERSION_CONFLICT');
    if (placement && options.moduleId && !original?.startsWith(options.moduleId + ':'))
      throw new AppError(409, 'VERSION_CONFLICT');
    const profile = analyzeLearnerGaps(bundle.evidenceInput, rec);
    const contentFitCalibration = await this.loadContentFitCalibration(activeFramework.id);
    const baseEnvelope = applyContentFitToEnvelope(
      calibrateTargetDifficulty(profile, targetModuleIndex),
      contentFitCalibration,
    );
    const envelope: DifficultyEnvelope = effectiveTargetCefrOverride
      ? { ...baseEnvelope, target_cefr: effectiveTargetCefrOverride }
      : baseEnvelope;

    const parsedRoadmap = roadmapDraftSchema.safeParse(activeFramework.roadmap_json);
    const roadmapOutlines: RoadmapDraft['module_outlines'] = parsedRoadmap.success
      ? parsedRoadmap.data.module_outlines
      : Array.isArray(activeFramework.roadmap_json?.['module_outlines'])
        ? (activeFramework.roadmap_json['module_outlines'] as unknown[])
            .map((item) => roadmapModuleOutlineSchema.safeParse(item))
            .filter(
              (
                parsed,
              ): parsed is {
                success: true;
                data: RoadmapDraft['module_outlines'][number];
              } => parsed.success,
            )
            .map((parsed) => parsed.data)
        : [];

    const targetOutline: RoadmapDraft['module_outlines'][number] | null =
      roadmapOutlines.find((m) => m.module_index === targetModuleIndex) ??
      (targetModuleIndex === 1 ? (roadmapOutlines[0] ?? null) : null);

    const retrievalSkills: Skill[] = rec
      ? [rec.skill]
      : targetOutline?.focus_skills && targetOutline.focus_skills.length > 0
        ? [...targetOutline.focus_skills]
        : profile.goal_synthesis.focus_skills.slice(0, 2);

    const retrievalTopics = Array.from(
      new Set([
        ...(rec ? [rec.task_id] : []),
        ...existingTopics,
        ...(targetOutline?.topics ?? []),
        ...profile.weak_topics.slice(0, 5),
      ]),
    ).slice(0, 12);

    const slotCounts: Partial<Record<Skill, number>> = {};
    for (const skill of retrievalSkills.slice(0, 3)) {
      slotCounts[skill] = 1;
    }

    // RETRIEVAL-FIRST: Always query verified learning_content_index before invoking AI Generator.
    const retrieval = await this.retriever.retrieveForObjective({
      target_cefr: envelope.target_cefr,
      skills: retrievalSkills,
      topics: retrievalTopics,
      slot_counts: slotCounts,
      recently_used_content_ids: bundle.recentlyUsedContentIds,
    });

    const combinedGuidance = [
      rec?.hint ?? '',
      effectiveAdaptationNotes?.trim() || '',
      options.teacherGuidance?.trim() || '',
    ]
      .filter(Boolean)
      .join(' · ');

    const allowLiveAi = !placement && (await this.isAiConsentAllowed(studentId, enrollmentId));
    const stage2 = await this.generator.generateStage2Module1({
      placement: rec,
      profile,
      envelope,
      retrieval,
      moduleOutline: targetOutline,
      courseTitle: bundle.courseTitle,
      teacherGuidance: combinedGuidance || null,
      allowLiveAi,
    });

    const persisted = await this.db.transaction(async (tx) => {
      await this.placement?.recheck(tx, studentId, enrollmentId, placement);
      if (
        placement &&
        original !==
          (await this.repo.placementDraftVersion(
            tx,
            activeFramework.id,
            enrollmentId,
            studentId,
            targetModuleIndex,
            true,
          ))
      )
        throw new AppError(409, 'VERSION_CONFLICT');
      const saved = await this.repo.saveStage2ModuleArtifacts(tx, {
        deferProfile: !!placement,
        frameworkId: activeFramework.id,
        enrollmentId,
        studentId,
        profile,
        moduleDraft: {
          ...stage2.moduleDraft,
          module_index: targetModuleIndex,
          target_cefr: envelope.target_cefr,
        },
        retrievedItems: retrieval.retrieved,
        generatedItems: stage2.generatedItems,
        provenance: stage2.provenance,
        syllabusValidation: stage2.syllabusValidation,
        practiceValidation: stage2.practiceValidation,
        rubric: stage2.rubric,
        moduleId: options.moduleId ?? null,
        adaptedFromEvaluationId: effectiveAdaptedFromEvaluationId,
        adaptationNotes: effectiveAdaptationNotes,
      });
      if (placement)
        await tx.query(
          'UPDATE curriculum_modules SET placement_review_required=TRUE,placement_decision_id=$2 WHERE id=$1',
          [saved.moduleId, placement.decisionId],
        );
      return saved;
    });

    return {
      framework_id: activeFramework.id,
      module_id: persisted.moduleId,
      status: 'pending_review',
      provenance: stage2.provenance,
      retrieved_count: retrieval.retrieved.length,
      generated_count: stage2.generatedItems.length,
      validation_report: stage2.practiceValidation,
    };
  }

  private async ensureFrameworkForLesson(
    studentId: string,
    enrollmentId: string,
    existingFrameworkId: string | null,
  ): Promise<string> {
    if (existingFrameworkId) return existingFrameworkId;
    const unboundDraft =
      typeof this.repo.findLatestUnboundDraftFrameworkForStudent === 'function'
        ? await this.repo.findLatestUnboundDraftFrameworkForStudent(this.db, studentId)
        : null;
    if (unboundDraft) {
      await this.db.transaction(async (tx) => {
        await this.repo.bindFrameworkToEnrollment(tx, unboundDraft.id, enrollmentId);
      });
      return unboundDraft.id;
    }
    const bootstrapped = await this.generateStage1Framework(studentId, {
      trigger: 'lesson_bootstrap',
    });
    await this.db.transaction(async (tx) => {
      await this.repo.bindFrameworkToEnrollment(tx, bootstrapped.framework_id, enrollmentId);
    });
    return bootstrapped.framework_id;
  }

  async generateStage3PreLesson(
    bookedLessonId: string,
    options: { teacherGuidance?: string | null } = {},
  ): Promise<Stage3GenerationResult> {
    const ctx = await this.repo.loadLessonGenerationContext(this.db, bookedLessonId);
    if (!ctx) {
      throw new AppError(404, 'NOT_FOUND');
    }
    if (ctx.lesson.status !== 'scheduled') {
      throw new AppError(409, 'INVALID_STATE');
    }

    const frameworkId = await this.ensureFrameworkForLesson(
      ctx.lesson.student_id,
      ctx.lesson.enrollment_id,
      ctx.framework?.id ?? null,
    );

    const bundle = await this.repo.loadLearnerEvidence(
      this.db,
      ctx.lesson.student_id,
      ctx.lesson.enrollment_id,
    );
    const profile = analyzeLearnerGaps(bundle.evidenceInput);
    const contentFitCalibration = await this.loadContentFitCalibration(frameworkId);
    const envelope = applyContentFitToEnvelope(
      calibrateTargetDifficulty(profile, ctx.module?.module_index ?? 1),
      contentFitCalibration,
    );

    const planJson = ctx.curriculum_lesson?.plan_json ?? null;
    const planSkills = Array.isArray(planJson?.['focus_skills'])
      ? (planJson['focus_skills'] as unknown[]).filter(
          (s): s is Skill => typeof s === 'string' && SKILL_SET.has(s),
        )
      : [];
    const retrievalSkills: Skill[] =
      planSkills.length > 0
        ? planSkills.slice(0, 3)
        : profile.goal_synthesis.focus_skills.slice(0, 2);

    const planTopics = Array.isArray(planJson?.['topics'])
      ? (planJson['topics'] as unknown[]).filter(
          (t): t is string => typeof t === 'string' && t.trim().length > 0,
        )
      : [];
    const retrievalTopics = Array.from(
      new Set([
        ...planTopics,
        ...(ctx.module?.topics_json ?? []),
        ...profile.weak_topics.slice(0, 4),
      ]),
    ).slice(0, 12);

    const slotCounts: Partial<Record<Skill, number>> = {};
    for (const skill of retrievalSkills.slice(0, 2)) {
      slotCounts[skill] = 1;
    }

    const recentlyUsed = Array.from(
      new Set([...ctx.recently_used_content_ids, ...bundle.recentlyUsedContentIds]),
    );

    // RETRIEVAL-FIRST: Always query verified learning_content_index before invoking Stage 3 generator.
    const retrieval = await this.retriever.retrieveForObjective({
      target_cefr: ctx.module?.target_cefr ?? envelope.target_cefr,
      skills: retrievalSkills,
      topics: retrievalTopics,
      slot_counts: slotCounts,
      recently_used_content_ids: recentlyUsed,
    });

    const allowLiveAi = await this.isAiConsentAllowed(
      ctx.lesson.student_id,
      ctx.lesson.enrollment_id,
    );
    const stage3 = await this.generator.generateStage3PreLesson({
      profile,
      envelope: {
        ...envelope,
        target_cefr: ctx.module?.target_cefr ?? envelope.target_cefr,
      },
      retrieval,
      durationMinutes: ctx.lesson.duration_minutes,
      moduleTitle: ctx.module?.title ?? null,
      moduleObjectives: ctx.module?.learning_objectives_json ?? [],
      moduleTopics: ctx.module?.topics_json ?? [],
      curriculumLessonTitle: ctx.curriculum_lesson?.title ?? null,
      curriculumLessonPlan: planJson,
      courseTitle: ctx.enrollment.course_title,
      teacherGuidance: options.teacherGuidance ?? null,
      allowLiveAi,
    });

    const persisted = await this.db.transaction(async (tx) =>
      this.repo.upsertStage3PreLessonPackage(tx, {
        bookedLessonId: ctx.lesson.id,
        enrollmentId: ctx.lesson.enrollment_id,
        studentId: ctx.lesson.student_id,
        frameworkId,
        moduleId: ctx.module?.id ?? null,
        curriculumLessonId: ctx.curriculum_lesson?.id ?? null,
        title: stage3.title,
        content: stage3.content,
        retrievedItems: retrieval.retrieved,
        provenance: stage3.provenance,
        validationReport: stage3.validationReport,
      }),
    );

    return {
      lesson_id: ctx.lesson.id,
      package_id: persisted.packageId,
      curriculum_lesson_id: persisted.curriculumLessonId,
      review_status: 'pending_review',
      provenance: stage3.provenance,
      retrieved_count: retrieval.retrieved.length,
      generated_count: stage3.content.practice_drills.length,
      content: stage3.content,
      validation_report: stage3.validationReport,
    };
  }

  triggerStage3PreLesson(bookedLessonId: string): Promise<Stage3GenerationResult> {
    return this.generateStage3PreLesson(bookedLessonId);
  }

  async generateStage4Remedial(
    bookedLessonId: string,
    options: { teacherGuidance?: string | null } = {},
  ): Promise<Stage4GenerationResult> {
    const ctx = await this.repo.loadLessonGenerationContext(this.db, bookedLessonId);
    if (!ctx) {
      throw new AppError(404, 'NOT_FOUND');
    }

    const frameworkId = await this.ensureFrameworkForLesson(
      ctx.lesson.student_id,
      ctx.lesson.enrollment_id,
      ctx.framework?.id ?? null,
    );

    const bundle = await this.repo.loadLearnerEvidence(
      this.db,
      ctx.lesson.student_id,
      ctx.lesson.enrollment_id,
    );
    const profile = analyzeLearnerGaps(bundle.evidenceInput);

    const lessonErrors: LessonErrorSignal[] = ctx.error_items.map((item) => {
      const learnerExpr = item.learner_expression.trim();
      const correctedExpr = item.corrected_expression.trim();
      const pattern =
        learnerExpr && correctedExpr && learnerExpr.toLowerCase() !== correctedExpr.toLowerCase()
          ? `${learnerExpr} → ${correctedExpr}`.slice(0, 240)
          : (correctedExpr || learnerExpr).slice(0, 240);
      return {
        id: item.id,
        category: item.category,
        pattern,
        notes: item.explanation.trim() || null,
        count: 1,
      };
    });

    const targetPlan = extractRemedialTargetsFromLessonErrors({
      errors: lessonErrors,
      fallbackGaps: profile.priority_gaps,
      entryCefr: ctx.framework?.entry_cefr ?? profile.entry_cefr,
      targetCefr: ctx.module?.target_cefr ?? profile.target_cefr,
      maxTargets: 5,
    });

    const retrievalSkills: Skill[] =
      targetPlan.focus_skills.length > 0
        ? targetPlan.focus_skills.slice(0, 3)
        : profile.goal_synthesis.focus_skills.slice(0, 2);

    const slotCounts: Partial<Record<Skill, number>> = {};
    for (const skill of retrievalSkills.slice(0, 2)) {
      slotCounts[skill] = 1;
    }

    const recentlyUsed = Array.from(
      new Set([...ctx.recently_used_content_ids, ...bundle.recentlyUsedContentIds]),
    );

    // RETRIEVAL-FIRST: Always query verified learning_content_index before invoking Stage 4 generator.
    const retrieval = await this.retriever.retrieveForObjective({
      target_cefr: targetPlan.target_cefr,
      skills: retrievalSkills,
      topics: targetPlan.weak_topics.slice(0, 12),
      slot_counts: slotCounts,
      recently_used_content_ids: recentlyUsed,
    });

    const allowLiveAi = await this.isAiConsentAllowed(
      ctx.lesson.student_id,
      ctx.lesson.enrollment_id,
    );
    const stage4 = await this.generator.generateStage4Remedial({
      profile,
      targetPlan,
      retrieval,
      lessonSummary: ctx.lesson_note?.summary ?? null,
      moduleTitle: ctx.module?.title ?? null,
      teacherGuidance: options.teacherGuidance ?? null,
      allowLiveAi,
    });

    const now = this.clock?.now() ?? new Date();
    const autoRelease = ctx.enrollment.auto_release_remedial;

    const persisted = await this.db.transaction(async (tx) => {
      const saved = await this.repo.upsertStage4RemedialPackage(tx, {
        bookedLessonId: ctx.lesson.id,
        enrollmentId: ctx.lesson.enrollment_id,
        studentId: ctx.lesson.student_id,
        teacherId: ctx.lesson.teacher_id,
        frameworkId,
        moduleId: ctx.module?.id ?? null,
        curriculumLessonId: ctx.curriculum_lesson?.id ?? null,
        title: stage4.title,
        content: stage4.content,
        rubric: stage4.rubric,
        retrievedItems: retrieval.retrieved,
        provenance: stage4.provenance,
        validationReport: stage4.validationReport,
        autoRelease,
        now,
      });

      if (autoRelease && saved.syncedAssignmentId) {
        await this.kanban?.syncEnrollmentAssignment(
          tx,
          ctx.lesson.enrollment_id,
          saved.syncedAssignmentId,
        );
      }
      if (autoRelease) {
        await deliverNotification(tx, {
          userId: ctx.lesson.student_id,
          lessonId: ctx.lesson.id,
          dedupeKey: `pce:stage4:${saved.packageId}:auto_released`,
          title: 'Bài luyện củng cố sau buổi học đã sẵn sàng',
          body: `Hệ thống đã phát hành gói bài củng cố "${stage4.title}" cho buổi học vừa qua.`,
          actionUrl: `/student/lich-hoc/${ctx.lesson.id}`,
          entityType: 'lesson',
          entityId: ctx.lesson.id,
          now,
        });
      }
      return saved;
    });

    return {
      lesson_id: ctx.lesson.id,
      package_id: persisted.packageId,
      review_status: persisted.reviewStatus,
      auto_released: persisted.reviewStatus === 'auto_released',
      synced_assignment_id: persisted.syncedAssignmentId,
      provenance: stage4.provenance,
      retrieved_count: retrieval.retrieved.length,
      generated_count: stage4.content.drills.length,
      content: stage4.content,
      validation_report: stage4.validationReport,
    };
  }

  triggerStage4Remedial(bookedLessonId: string): Promise<Stage4GenerationResult> {
    return this.generateStage4Remedial(bookedLessonId);
  }

  async generateStage5ModuleEval(
    moduleId: string,
    options: { teacherGuidance?: string | null } = {},
  ): Promise<Stage5GenerationResult> {
    const ctx = await this.repo.loadModuleEvaluationContext(this.db, moduleId);
    if (!ctx) {
      throw new AppError(404, 'NOT_FOUND');
    }

    const bundle = await this.repo.loadLearnerEvidence(
      this.db,
      ctx.enrollment.student_id,
      ctx.enrollment.id,
    );
    const profile = analyzeLearnerGaps(bundle.evidenceInput);
    const baseEnvelope = calibrateTargetDifficulty(profile, ctx.module.module_index);
    const envelope: DifficultyEnvelope = {
      ...baseEnvelope,
      target_cefr: ctx.module.target_cefr,
    };

    const parsedRoadmap = roadmapDraftSchema.safeParse(ctx.framework.roadmap_json);
    const outline = parsedRoadmap.success
      ? parsedRoadmap.data.module_outlines.find((m) => m.module_index === ctx.module.module_index)
      : undefined;
    const focusSkills: Skill[] =
      outline?.focus_skills && outline.focus_skills.length > 0
        ? [...outline.focus_skills]
        : profile.goal_synthesis.focus_skills.slice(0, 3);

    const retrievalTopics = Array.from(
      new Set([...ctx.module.topics_json, ...profile.weak_topics.slice(0, 4)]),
    ).slice(0, 12);

    const slotCounts: Partial<Record<Skill, number>> = {};
    for (const skill of focusSkills.slice(0, 2)) {
      slotCounts[skill] = 1;
    }

    const recentlyUsed = Array.from(
      new Set([...ctx.recently_used_content_ids, ...bundle.recentlyUsedContentIds]),
    );

    // RETRIEVAL-FIRST: Always query verified learning_content_index before invoking Stage 5 generator.
    const retrieval = await this.retriever.retrieveForObjective({
      target_cefr: ctx.module.target_cefr,
      skills: focusSkills,
      topics: retrievalTopics,
      slot_counts: slotCounts,
      recently_used_content_ids: recentlyUsed,
    });

    const allowLiveAi = await this.isAiConsentAllowed(ctx.enrollment.student_id, ctx.enrollment.id);
    const stage5 = await this.generator.generateStage5ModuleEval({
      profile,
      envelope,
      retrieval,
      moduleIndex: ctx.module.module_index,
      moduleTitle: ctx.module.title,
      moduleObjectives: ctx.module.learning_objectives_json,
      moduleTopics: ctx.module.topics_json,
      focusSkills,
      teacherGuidance: options.teacherGuidance ?? null,
      allowLiveAi,
    });

    const persisted = await this.db.transaction(async (tx) =>
      this.repo.upsertStage5ModuleEvaluation(tx, {
        frameworkId: ctx.framework.id,
        moduleId: ctx.module.id,
        enrollmentId: ctx.enrollment.id,
        studentId: ctx.enrollment.student_id,
        title: stage5.title,
        content: stage5.content,
        rubric: stage5.rubric,
        retrievedItems: retrieval.retrieved,
        provenance: stage5.provenance,
        validationReport: stage5.validationReport,
      }),
    );

    return {
      module_id: ctx.module.id,
      evaluation: persisted.evaluation,
      package_id: persisted.packageId,
      provenance: stage5.provenance,
      retrieved_count: retrieval.retrieved.length,
      generated_count: stage5.content.questions.length,
      content: stage5.content,
      validation_report: stage5.validationReport,
    };
  }

  async draftAdaptedNextModule(params: {
    evaluationId: string;
    frameworkId: string;
    enrollmentId: string;
    studentId: string;
    profile: LearnerGapProfile;
    adaptation: ModuleAdaptationResult;
    roadmapOutline?: RoadmapDraft['module_outlines'][number] | null | undefined;
    courseTitle?: string | null | undefined;
    teacherGuidance?: string | null | undefined;
    recentlyUsedContentIds?: readonly string[] | undefined;
  }): Promise<AdaptedModuleDraftResult> {
    const nextEnv = params.adaptation.nextEnvelope;
    const placement =
      (await this.placement?.load(this.db, params.studentId, params.enrollmentId)) ?? null;
    const original = placement
      ? await this.repo.placementDraftVersion(
          this.db,
          params.frameworkId,
          params.enrollmentId,
          params.studentId,
          nextEnv.module_index,
        )
      : null;
    const retrievalSkills: Skill[] =
      params.roadmapOutline?.focus_skills && params.roadmapOutline.focus_skills.length > 0
        ? [...params.roadmapOutline.focus_skills]
        : params.profile.goal_synthesis.focus_skills.slice(0, 2);

    const retrievalTopics = Array.from(
      new Set([...params.adaptation.prioritizedTopics, ...(params.roadmapOutline?.topics ?? [])]),
    ).slice(0, 12);

    const slotCounts: Partial<Record<Skill, number>> = {};
    for (const skill of retrievalSkills.slice(0, 2)) {
      slotCounts[skill] = 1;
    }

    // RETRIEVAL-FIRST: Query verified R2/bank materials aligned to adapted CEFR & weak topics.
    const retrieval = await this.retriever.retrieveForObjective({
      target_cefr: nextEnv.target_cefr,
      skills: retrievalSkills,
      topics: retrievalTopics,
      slot_counts: slotCounts,
      recently_used_content_ids: [...(params.recentlyUsedContentIds ?? [])],
    });

    const combinedGuidance = [
      params.adaptation.summary.adaptation_rationale_vi,
      params.teacherGuidance?.trim() || '',
    ]
      .filter(Boolean)
      .join(' · ');

    const allowLiveAi = await this.isAiConsentAllowed(params.studentId, params.enrollmentId);
    const adaptedDraft = await this.generator.generateStage2Module1({
      profile: {
        ...params.profile,
        entry_cefr: params.adaptation.summary.achieved_cefr,
        weak_topics:
          params.adaptation.prioritizedTopics.length > 0
            ? params.adaptation.prioritizedTopics
            : params.profile.weak_topics,
      },
      envelope: nextEnv,
      retrieval,
      moduleOutline: params.roadmapOutline ?? null,
      courseTitle: params.courseTitle ?? null,
      teacherGuidance: combinedGuidance || null,
      allowLiveAi,
    });

    const persisted = await this.db.transaction(async (tx) => {
      await this.placement?.recheck(tx, params.studentId, params.enrollmentId, placement);
      if (
        placement &&
        original !==
          (await this.repo.placementDraftVersion(
            tx,
            params.frameworkId,
            params.enrollmentId,
            params.studentId,
            nextEnv.module_index,
            true,
          ))
      )
        throw new AppError(409, 'VERSION_CONFLICT');
      const saved = await this.repo.upsertAdaptedNextModule(tx, {
        evaluationId: params.evaluationId,
        frameworkId: params.frameworkId,
        enrollmentId: params.enrollmentId,
        studentId: params.studentId,
        profile: params.profile,
        moduleDraft: {
          ...adaptedDraft.moduleDraft,
          module_index: nextEnv.module_index,
          target_cefr: nextEnv.target_cefr,
          scaffolding_level: nextEnv.scaffolding_level,
        },
        adaptationNotes: params.adaptation.summary.adaptation_rationale_vi,
        retrievedItems: retrieval.retrieved,
        generatedItems: adaptedDraft.generatedItems,
        provenance: adaptedDraft.provenance,
        syllabusValidation: adaptedDraft.syllabusValidation,
        practiceValidation: adaptedDraft.practiceValidation,
        rubric: adaptedDraft.rubric,
      });
      if (placement)
        await tx.query(
          'UPDATE curriculum_modules SET placement_review_required=TRUE,placement_decision_id=$2 WHERE id=$1',
          [saved.module.id, placement.decisionId],
        );
      return saved;
    });

    return {
      module: persisted.module,
      lesson_ids: persisted.lessonIds,
      package_ids: persisted.packageIds,
      provenance: adaptedDraft.provenance,
    };
  }

  async generateStage6CompetencyReport(
    enrollmentId: string,
    options: { teacherGuidance?: string | null } = {},
  ): Promise<Stage6GenerationResult> {
    const ctx = await this.repo.loadEnrollmentStage6Context(this.db, enrollmentId);
    if (!ctx) {
      throw new AppError(404, 'NOT_FOUND');
    }

    const frameworkId = await this.ensureFrameworkForLesson(
      ctx.enrollment.student_id,
      ctx.enrollment.id,
      ctx.framework?.id ?? null,
    );
    const framework = ctx.framework ?? (await this.repo.findFrameworkById(this.db, frameworkId));
    if (!framework) {
      throw new AppError(404, 'NOT_FOUND');
    }

    const bundle = await this.repo.loadLearnerEvidence(
      this.db,
      ctx.enrollment.student_id,
      ctx.enrollment.id,
    );
    const fallbackProfile = analyzeLearnerGaps(bundle.evidenceInput);
    const parsedStoredProfile = learnerGapProfileSchema.safeParse(framework.learner_profile_json);
    const entryProfile = parsedStoredProfile.success ? parsedStoredProfile.data : fallbackProfile;

    const moduleById = new Map(ctx.modules.map((m) => [m.id, m]));
    const gradedEvaluations: Stage6ModuleEvalEvidence[] = ctx.evaluations
      .filter((ev) => ev.status === 'graded' && ev.overall_score !== null && ev.achieved_cefr)
      .map((ev) => {
        const mod = moduleById.get(ev.module_id);
        const rawSkillScores = ev.skill_scores_json ?? {};
        const parsedSkills: Partial<Record<Skill, number>> = {};
        for (const skill of SKILLS) {
          const val = rawSkillScores[skill];
          if (typeof val === 'number' && Number.isFinite(val)) {
            parsedSkills[skill] = val;
          }
        }
        const adapt = ev.adaptation_summary_json ?? {};
        const mastered = Array.isArray(adapt['mastered_topics'])
          ? (adapt['mastered_topics'] as unknown[]).filter(
              (t): t is string => typeof t === 'string',
            )
          : [];
        const weak = Array.isArray(adapt['weak_remaining_topics'])
          ? (adapt['weak_remaining_topics'] as unknown[]).filter(
              (t): t is string => typeof t === 'string',
            )
          : [];
        return {
          module_index: mod?.module_index ?? 1,
          module_title: mod?.title,
          overall_score: Number(ev.overall_score ?? 0),
          achieved_cefr: ev.achieved_cefr ?? framework.entry_cefr,
          skill_scores: parsedSkills,
          mastered_topics: mastered,
          weak_remaining_topics: weak,
        };
      });

    const completedModulesCount = Math.max(
      gradedEvaluations.length,
      ctx.modules.filter((m) => m.status === 'completed').length,
    );

    const allowLiveAi = await this.isAiConsentAllowed(ctx.enrollment.student_id, ctx.enrollment.id);
    const stage6 = await this.generator.generateStage6CompetencyReport({
      entryProfile: {
        ...entryProfile,
        entry_cefr: framework.entry_cefr,
        target_cefr: framework.target_cefr,
      },
      moduleEvaluations: gradedEvaluations,
      completedModulesCount,
      totalLessonsCompleted: ctx.completed_lessons_count,
      courseTitle: ctx.enrollment.course_title,
      teacherGuidance: options.teacherGuidance ?? null,
      allowLiveAi,
    });

    const persisted = await this.db.transaction(async (tx) =>
      this.repo.upsertStage6CompetencyReport(tx, {
        frameworkId: framework.id,
        enrollmentId: ctx.enrollment.id,
        studentId: ctx.enrollment.student_id,
        title: stage6.title,
        content: stage6.content,
        retrievedItems: [],
        provenance: stage6.provenance,
        validationReport: stage6.validationReport,
      }),
    );

    return {
      enrollment_id: ctx.enrollment.id,
      framework_id: framework.id,
      package_id: persisted.packageId,
      provenance: stage6.provenance,
      content: stage6.content,
      validation_report: stage6.validationReport,
    };
  }
}
