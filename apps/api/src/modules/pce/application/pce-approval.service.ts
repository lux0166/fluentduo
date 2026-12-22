import { PlacementRecommendationService } from '../../first-conversation/placement-recommendation.service';
import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import {
  isAdminWithAnyPermission,
  isAdminWithPermission,
  requireRole,
} from '../../../shared/authorization/actor';
import {
  MemoryThrottleStore,
  Throttle,
  ThrottleStore,
} from '../../../shared/authorization/throttle-store';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { AiSettingsService } from '../../ai/application/ai-settings.service';
import { appendAudit } from '../../audit/audit.public';
import { resolveEnrollmentViewerAccess } from '../../academics/academics.public';
import {
  buildDefaultRubricForQuestion,
  examQuestionRubricSchema,
  type ContentValidationReport,
} from '../../exams/content-validation.policy';
import { KanbanService } from '../../learning/application/kanban.service';
import { SKILLS, type Skill } from '../../learning/learning.public';
import { deliverNotification } from '../../notifications/notifications.public';
import {
  evaluateModuleAdaptation,
  scoreObjectiveStage5Answers,
  type Stage5StudentAnswerValue,
} from '../domain/difficulty-calibration.policy';
import { analyzeLearnerGaps } from '../domain/knowledge-gap-analyzer.policy';
import { validatePceOutput } from '../domain/pce-quality-validator.policy';
import {
  learnerGapProfileSchema,
  roadmapDraftSchema,
  roadmapModuleOutlineSchema,
  stage3PreLessonContentSchema,
  stage4RemedialContentSchema,
  stage5ModuleEvalContentSchema,
  stage6CompetencyReportContentSchema,
  type PcePackageProvenance,
} from '../domain/pce.types';
import {
  PceRepository,
  type CurriculumFrameworkRow,
  type CurriculumLessonRow,
  type CurriculumModuleRow,
  type LearningContentIndexRow,
  type LearningPackageItemWithContentRow,
  type LearningPackageRow,
  type PceModuleEvaluationRow,
} from '../infrastructure/pce.repository';
import {
  pceValidationReportSchema,
  type CompetencyReportQuery,
  type GenerateLessonPceInput,
  type GenerateStage1RoadmapOutput,
  type GenerateStage3PackageOutput,
  type GenerateStage4PackageOutput,
  type GenerateStage5EvalOutput,
  type GenerateStage6ReportOutput,
  type GradeModuleEvaluationInput,
  type GradeModuleEvaluationOutput,
  type LessonPcePackagesOutput,
  type PceCitationView,
  type PceFrameworkView,
  type PceLessonView,
  type PceModuleEvaluationView,
  type PceModuleView,
  type PcePackageItemView,
  type PcePackageView,
  type PceValidationReportDto,
  type ReviewPceModuleInput,
  type ReviewPceModuleOutput,
  type ReviewPcePackageInput,
  type ReviewPcePackageOutput,
  type StartContinuationInput,
  type StartContinuationOutput,
  type StudentCompetencyReportOutput,
  type StudentPceRoadmapOutput,
  type StudentPceRoadmapQuery,
  type SubmitModuleEvaluationInput,
  type SubmitModuleEvaluationOutput,
  type TeacherEnrollmentEvaluationsOutput,
  type TeacherReviewQueueItem,
  type TeacherReviewQueueOutput,
  type TeacherReviewQueuePackageItem,
  type UpdateRemedialPolicyInput,
  type UpdateRemedialPolicyOutput,
} from '../presentation/pce.dto';
import { CurriculumPlannerService } from './curriculum-planner.service';
import { PceAsyncTriggerService } from './pce-async-trigger.service';
import { STAGE1_PREVIEW_DISCLAIMER } from './pce-content-generator.service';

const APPROVED_NOTICE =
  'Chương trình học đã được giáo viên xác nhận và đồng bộ vào lộ trình học tập.';
const SKILL_SET = new Set<string>(SKILLS);

function streamUrlForContent(contentIndexId: string | null, r2Key: string | null): string | null {
  if (!contentIndexId || !r2Key) return null;
  return `/api/v1/pce/content-assets/${contentIndexId}/stream`;
}

function normalizeValidationReport(raw: unknown): PceValidationReportDto {
  const parsed = pceValidationReportSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const fallbackAxis = { passed: true, score: 100, notes: [], issues: [] };
  return {
    passed: true,
    validated_at: new Date().toISOString(),
    axes: {
      difficulty: fallbackAxis,
      accuracy: fallbackAxis,
      copyright: fallbackAxis,
      rubric: fallbackAxis,
    },
    issues: [],
  };
}

function toLessonView(row: CurriculumLessonRow): PceLessonView {
  return {
    id: row.id,
    lesson_index: Number(row.lesson_index),
    booked_lesson_id: row.booked_lesson_id,
    title: row.title,
    plan: row.plan_json ?? {},
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function toModuleView(
  row: CurriculumModuleRow,
  lessons: readonly CurriculumLessonRow[],
): PceModuleView {
  return {
    id: row.id,
    framework_id: row.framework_id,
    module_index: Number(row.module_index),
    title: row.title,
    target_cefr: row.target_cefr,
    learning_objectives: Array.isArray(row.learning_objectives_json)
      ? row.learning_objectives_json
      : [],
    topics: Array.isArray(row.topics_json) ? row.topics_json : [],
    status: row.status,
    synced_plan_id: row.synced_plan_id,
    approved_by: row.approved_by,
    approved_at: row.approved_at,
    version: Number(row.version),
    adapted_from_evaluation_id: row.adapted_from_evaluation_id ?? null,
    adaptation_notes: row.adaptation_notes ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    lessons: lessons.map(toLessonView),
  };
}

function toPackageItemView(row: LearningPackageItemWithContentRow): PcePackageItemView {
  const payloadTitle =
    typeof row.payload_json?.['title'] === 'string' ? row.payload_json['title'] : null;
  return {
    id: row.id,
    content_index_id: row.content_index_id,
    item_order: Number(row.item_order),
    item_kind: row.item_kind,
    source_origin: row.source_origin,
    title: row.content_title ?? payloadTitle,
    source_kind: row.content_source_kind,
    cefr_level: row.content_cefr_level,
    license: row.content_license,
    mime_type: row.content_mime_type,
    stream_url: streamUrlForContent(row.content_index_id, row.content_r2_key),
    payload: row.payload_json ?? {},
  };
}

function toPackageView(
  row: LearningPackageRow,
  items: readonly LearningPackageItemWithContentRow[],
): PcePackageView {
  return {
    id: row.id,
    student_id: row.student_id,
    enrollment_id: row.enrollment_id,
    framework_id: row.framework_id,
    module_id: row.module_id,
    lesson_id: row.lesson_id,
    booked_lesson_id: row.booked_lesson_id ?? null,
    synced_assignment_id: row.synced_assignment_id ?? null,
    stage: row.stage,
    package_type: row.package_type,
    title: row.title,
    content: row.content_json ?? {},
    provenance: row.provenance,
    validation_report: normalizeValidationReport(row.validation_report_json),
    review_status: row.review_status,
    reviewed_by: row.reviewed_by,
    review_note: row.review_note,
    reviewed_at: row.reviewed_at,
    version: Number(row.version),
    created_at: row.created_at,
    updated_at: row.updated_at,
    items: items.map(toPackageItemView),
  };
}

function extractCitationsFromPackageItems(
  items: readonly LearningPackageItemWithContentRow[],
  fallbackCefr: PceCitationView['cefr_level'],
): PceCitationView[] {
  const citationMap = new Map<string, PceCitationView>();
  for (const item of items) {
    if (item.source_origin !== 'retrieved' || !item.content_index_id) continue;
    if (citationMap.has(item.content_index_id)) continue;
    citationMap.set(item.content_index_id, {
      content_index_id: item.content_index_id,
      source_kind: item.content_source_kind ?? 'r2_asset',
      title: item.content_title ?? 'Tài liệu xác thực R2',
      cefr_level: item.content_cefr_level ?? fallbackCefr,
      license: item.content_license ?? 'FluentDuo-Internal',
      mime_type: item.content_mime_type ?? 'application/octet-stream',
      r2_key: item.content_r2_key,
      stream_url: streamUrlForContent(item.content_index_id, item.content_r2_key),
    });
  }
  return [...citationMap.values()];
}

function selectFeaturedStagePackage(
  packages: readonly PcePackageView[],
  stage: 'stage_3_pre_lesson' | 'stage_4_remedial',
): PcePackageView | null {
  const matching = packages.filter((p) => p.stage === stage);
  if (matching.length === 0) return null;
  return matching.find((p) => p.review_status !== 'rejected') ?? matching[0] ?? null;
}

function toFrameworkView(row: CurriculumFrameworkRow): PceFrameworkView {
  return {
    id: row.id,
    student_id: row.student_id,
    enrollment_id: row.enrollment_id,
    assessment_mode: row.assessment_mode,
    status: row.status,
    entry_cefr: row.entry_cefr,
    target_cefr: row.target_cefr,
    learner_profile: row.learner_profile_json ?? {},
    roadmap: row.roadmap_json ?? {},
    validation_report: normalizeValidationReport(row.validation_report_json),
    provenance: row.provenance,
    approved_by: row.approved_by,
    approved_at: row.approved_at,
    version: Number(row.version),
    final_report_package_id: row.final_report_package_id ?? null,
    continuation_framework_id: row.continuation_framework_id ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function toEvaluationView(
  row: PceModuleEvaluationRow,
  pkg?: PcePackageView | null,
): PceModuleEvaluationView {
  return {
    id: row.id,
    framework_id: row.framework_id,
    module_id: row.module_id,
    enrollment_id: row.enrollment_id,
    student_id: row.student_id,
    package_id: row.package_id,
    status: row.status,
    student_answers: row.student_answers_json ?? {},
    skill_scores: row.skill_scores_json ?? {},
    overall_score: row.overall_score,
    achieved_cefr: row.achieved_cefr,
    mastery_decision: row.mastery_decision,
    adaptation_summary: row.adaptation_summary_json ?? {},
    next_module_id: row.next_module_id,
    teacher_feedback: row.teacher_feedback,
    graded_by: row.graded_by,
    submitted_at: row.submitted_at,
    graded_at: row.graded_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    ...(pkg !== undefined ? { package: pkg } : {}),
  };
}

function inferSkillForObjective(
  objective: string,
  fallbackSkills: readonly Skill[],
  index: number,
): Skill {
  const lower = objective.toLowerCase();
  if (/(listening|nghe|hội thoại|bài nói|audio)/u.test(lower)) return 'listening';
  if (/(writing|viết|email|báo cáo|đoạn văn)/u.test(lower)) return 'writing';
  if (/(reading|đọc|ngữ pháp|part 5|part 6|part 7|văn bản)/u.test(lower)) return 'reading';
  if (/(speaking|nói|phản xạ|trình bày|họp|giao tiếp|phát âm)/u.test(lower)) return 'speaking';
  return fallbackSkills[index % fallbackSkills.length] ?? 'speaking';
}

function extractFocusSkillsFromProfile(profileJson: Record<string, unknown>): Skill[] {
  const goalSynth = profileJson['goal_synthesis'];
  if (goalSynth && typeof goalSynth === 'object' && !Array.isArray(goalSynth)) {
    const raw = (goalSynth as Record<string, unknown>)['focus_skills'];
    if (Array.isArray(raw)) {
      const valid = raw.filter((s): s is Skill => typeof s === 'string' && SKILL_SET.has(s));
      if (valid.length > 0) return valid;
    }
  }
  return ['speaking', 'listening', 'reading', 'writing'];
}

const PCE_MANUAL_GEN_LIMIT_PER_HOUR = 30;
const PCE_MANUAL_GEN_WINDOW_MS = 60 * 60 * 1000;
const PCE_DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function vnDateKey(now: Date): string {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  return `${vn.getUTCFullYear()}-${String(vn.getUTCMonth() + 1).padStart(2, '0')}-${String(vn.getUTCDate()).padStart(2, '0')}`;
}

@Injectable()
export class PceApprovalService {
  private readonly manualGenThrottle: Throttle;
  private readonly throttleStore: ThrottleStore;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(PceRepository) private readonly repo: PceRepository,
    @Inject(CurriculumPlannerService) private readonly planner: CurriculumPlannerService,
    @Optional() @Inject(KanbanService) private readonly kanban?: KanbanService,
    @Optional()
    @Inject(ThrottleStore)
    throttleStore: ThrottleStore = new MemoryThrottleStore(),
    @Optional() @Inject(AiSettingsService) private readonly aiSettings?: AiSettingsService,
    @Optional()
    @Inject(PceAsyncTriggerService)
    private readonly asyncTrigger?: PceAsyncTriggerService,
    @Optional()
    @Inject(PlacementRecommendationService)
    private readonly placement?: PlacementRecommendationService,
  ) {
    this.throttleStore = throttleStore;
    this.manualGenThrottle = new Throttle(
      throttleStore,
      PCE_MANUAL_GEN_LIMIT_PER_HOUR,
      PCE_MANUAL_GEN_WINDOW_MS,
    );
  }

  private async enforceManualGenerationQuota(actor: Actor): Promise<void> {
    const now = this.clock.now();
    await this.manualGenThrottle.hit(`pce-manual-gen:user:${actor.id}`, now.getTime());
    if (!this.aiSettings) return;
    const cfg = await this.aiSettings.getEffective().catch(() => null);
    if (!cfg || !cfg.ai_enabled || cfg.execution_mode !== 'live') return;
    const isLearner =
      actor.roles.includes('student') &&
      !actor.roles.includes('teacher') &&
      !isAdminWithPermission(actor, 'academics.manage');
    const dailyLimit = Math.max(
      1,
      Number(isLearner ? cfg.learner_daily_limit : cfg.daily_user_limit),
    );
    const dailyThrottle = new Throttle(this.throttleStore, dailyLimit, PCE_DAILY_WINDOW_MS);
    try {
      await dailyThrottle.hit(`pce-manual-daily:${actor.id}:${vnDateKey(now)}`, now.getTime());
    } catch (err) {
      if (err instanceof AppError && err.code === 'RATE_LIMITED') {
        throw new AppError(429, 'AI_DAILY_LIMIT');
      }
      throw err;
    }
  }

  async getStudentRoadmap(
    actor: Actor,
    query: StudentPceRoadmapQuery = {},
  ): Promise<StudentPceRoadmapOutput> {
    let targetStudentId = actor.id;
    let canSeeDrafts = false;
    let framework: CurriculumFrameworkRow | null = null;
    if (query.enrollment_id) {
      const access = await resolveEnrollmentViewerAccess(this.db, actor, query.enrollment_id);
      targetStudentId = access.studentId;
      canSeeDrafts = access.canSeeDrafts;
      framework = await this.repo.findFrameworkByEnrollment(this.db, query.enrollment_id);
    } else {
      requireRole(actor, 'student');
      framework = await this.repo.findLatestFrameworkForStudent(this.db, actor.id);
    }
    const aiProfileSummary =
      typeof this.repo.findSessionAiProfileSummary === 'function'
        ? await this.repo.findSessionAiProfileSummary(this.db, targetStudentId).catch(() => null)
        : null;
    if (!framework) {
      return {
        framework: null,
        modules: [],
        packages: [],
        notice: null,
        ai_profile_summary: aiProfileSummary,
      };
    }

    // STRICT HITL GATE for students: Students NEVER see 'outlined', 'generating', or 'pending_review' modules/packages.
    // Assigned mentors, active lesson teachers, and admins may inspect the full roadmap including drafts.
    const [modules, visiblePackages] = await Promise.all([
      this.repo.listModulesByFramework(
        this.db,
        framework.id,
        canSeeDrafts ? undefined : ['approved', 'completed'],
      ),
      this.repo.listPackagesByFramework(this.db, framework.id, {
        studentVisibleOnly: !canSeeDrafts,
      }),
    ]);

    const moduleIds = modules.map((m) => m.id);
    const [lessonsByModule, itemsByPackage] = await Promise.all([
      this.repo.listLessonsByModuleIds(
        this.db,
        moduleIds,
        canSeeDrafts ? undefined : ['approved', 'delivered'],
      ),
      this.repo.listPackageItemsByPackageIds(
        this.db,
        visiblePackages.map((p) => p.id),
      ),
    ]);

    const approvedModulesCount = modules.filter(
      (m) => m.status === 'approved' || m.status === 'completed',
    ).length;

    return {
      framework: toFrameworkView(framework),
      modules: modules.map((m) => toModuleView(m, lessonsByModule.get(m.id) ?? [])),
      packages: visiblePackages.map((p) => toPackageView(p, itemsByPackage.get(p.id) ?? [])),
      notice: approvedModulesCount > 0 ? APPROVED_NOTICE : STAGE1_PREVIEW_DISCLAIMER,
      ai_profile_summary: aiProfileSummary,
    };
  }

  async generateStudentRoadmap(actor: Actor): Promise<GenerateStage1RoadmapOutput> {
    requireRole(actor, 'student');
    await this.enforceManualGenerationQuota(actor);
    const result = await this.planner.generateStage1Framework(actor.id, {
      trigger: 'student_manual_refresh',
      forceRefresh: true,
    });
    return {
      framework_id: result.framework_id,
      status: result.status,
      provenance: result.provenance,
      profile_summary: result.profile_summary ?? null,
    };
  }

  async listTeacherReviewQueue(actor: Actor): Promise<TeacherReviewQueueOutput> {
    const canView =
      actor.roles.includes('teacher') ||
      isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
    if (!canView) {
      throw new AppError(403, 'FORBIDDEN');
    }

    const [queueRows, pendingPackageRows] = await Promise.all([
      this.repo.listTeacherReviewQueue(this.db, actor),
      this.repo.listTeacherPendingPackages(this.db, actor),
    ]);

    let items: TeacherReviewQueueItem[] = [];
    if (queueRows.length > 0) {
      const moduleIds = queueRows.map((r) => r.module.id);
      const frameworkIds = Array.from(new Set(queueRows.map((r) => r.module.framework_id)));

      const [lessonsByModule, packagesByFrameworkList] = await Promise.all([
        this.repo.listLessonsByModuleIds(this.db, moduleIds),
        Promise.all(
          frameworkIds.map((fwId) =>
            this.repo.listPackagesByFramework(this.db, fwId, {
              moduleIds,
              reviewStatuses: ['pending_review', 'rejected'],
            }),
          ),
        ),
      ]);

      const allPackages = packagesByFrameworkList.flat();
      const itemsByPackage = await this.repo.listPackageItemsByPackageIds(
        this.db,
        allPackages.map((p) => p.id),
      );

      const packagesByModule = new Map<string, LearningPackageRow[]>();
      for (const pkg of allPackages) {
        if (!pkg.module_id) continue;
        const list = packagesByModule.get(pkg.module_id) ?? [];
        list.push(pkg);
        packagesByModule.set(pkg.module_id, list);
      }

      items = queueRows.map((row) => {
        const rawModPackages = packagesByModule.get(row.module.id) ?? [];
        const isRejectedModule = row.module.status === 'outlined';
        let modPackages: LearningPackageRow[];
        if (isRejectedModule) {
          const teacherRejected = rawModPackages.filter(
            (p) =>
              p.stage === 'stage_2_module' &&
              p.review_status === 'rejected' &&
              p.reviewed_by !== null,
          );
          const candidates = (
            teacherRejected.length > 0
              ? teacherRejected
              : rawModPackages.filter(
                  (p) => p.stage === 'stage_2_module' && p.review_status === 'rejected',
                )
          ).sort(
            (a, b) =>
              (b.reviewed_at ?? b.updated_at).localeCompare(a.reviewed_at ?? a.updated_at) ||
              b.created_at.localeCompare(a.created_at) ||
              b.id.localeCompare(a.id),
          );
          const latestReviewedAt = candidates[0]?.reviewed_at ?? null;
          modPackages = latestReviewedAt
            ? candidates.filter((p) => p.reviewed_at === latestReviewedAt)
            : candidates.slice(0, 2);
        } else {
          modPackages = rawModPackages.filter((p) => p.review_status === 'pending_review');
        }
        const packageViews = modPackages.map((pkg) =>
          toPackageView(pkg, itemsByPackage.get(pkg.id) ?? []),
        );

        const modItems = modPackages.flatMap((pkg) => itemsByPackage.get(pkg.id) ?? []);
        const citations = extractCitationsFromPackageItems(modItems, row.module.target_cefr);

        const primaryPkg =
          modPackages.find((p) => p.package_type === 'practice') ??
          modPackages.find((p) => p.package_type === 'syllabus') ??
          modPackages[0];
        const primaryProvenance: PcePackageProvenance =
          primaryPkg?.provenance ?? 'deterministic_fallback';
        const primaryValidation = normalizeValidationReport(
          primaryPkg?.validation_report_json ?? row.framework_validation_report_json,
        );
        const rejectedNote = isRejectedModule
          ? (modPackages.find((p) => Boolean(p.review_note))?.review_note ?? null)
          : null;

        return {
          module: toModuleView(row.module, lessonsByModule.get(row.module.id) ?? []),
          enrollment_id: row.enrollment_id,
          student_id: row.student_id,
          student_name: row.student_name,
          course_title: row.course_title,
          entry_cefr: row.entry_cefr,
          target_cefr: row.module.target_cefr,
          assessment_mode: row.assessment_mode,
          provenance: primaryProvenance,
          validation_report: primaryValidation,
          retrieved_citations: citations,
          packages: packageViews,
          review_status: isRejectedModule ? 'rejected' : 'pending_review',
          review_note: rejectedNote,
          can_regenerate: true,
        };
      });
    }

    let packages: TeacherReviewQueuePackageItem[] = [];
    if (pendingPackageRows.length > 0) {
      const pendingItemsByPackage = await this.repo.listPackageItemsByPackageIds(
        this.db,
        pendingPackageRows.map((row) => row.package.id),
      );
      packages = pendingPackageRows.map((row) => {
        const pkgItems = pendingItemsByPackage.get(row.package.id) ?? [];
        const contentCefr =
          typeof row.package.content_json['target_cefr'] === 'string' &&
          ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(
            String(row.package.content_json['target_cefr']),
          )
            ? (row.package.content_json['target_cefr'] as PceCitationView['cefr_level'])
            : 'B1';
        return {
          package: toPackageView(row.package, pkgItems),
          booked_lesson_id: row.booked_lesson_id,
          lesson_starts_at: row.lesson_starts_at,
          enrollment_id: row.enrollment_id,
          student_id: row.student_id,
          student_name: row.student_name,
          course_title: row.course_title,
          auto_release_remedial: row.auto_release_remedial,
          validation_report: normalizeValidationReport(row.package.validation_report_json),
          retrieved_citations: extractCitationsFromPackageItems(pkgItems, contentCefr),
        };
      });
    }

    return { items, packages, total: items.length + packages.length };
  }

  async reviewModule(
    actor: Actor,
    moduleId: string,
    input: ReviewPceModuleInput,
  ): Promise<ReviewPceModuleOutput> {
    const isAdmin = isAdminWithPermission(actor, 'academics.manage');
    const isTeacher = actor.roles.includes('teacher');
    if (!isTeacher && !isAdmin) {
      throw new AppError(403, 'FORBIDDEN');
    }

    if (input.action === 'regenerate') {
      const precheck = required(await this.repo.findModuleWithContext(this.db, moduleId, false));
      if (!precheck.enrollment_id || !precheck.mentor_id) {
        throw new AppError(409, 'INVALID_STATE');
      }
      if (!isAdmin && (precheck.mentor_id !== actor.id || precheck.student_id === actor.id)) {
        throw new AppError(403, 'FORBIDDEN');
      }
      checkVersion(precheck.module.version, input.version);
      if (precheck.module.status !== 'pending_review' && precheck.module.status !== 'outlined') {
        throw new AppError(409, 'INVALID_STATE');
      }
      await this.enforceManualGenerationQuota(actor);
      const target = await this.db.transaction(async (tx) => {
        const ctx = required(await this.repo.findModuleWithContext(tx, moduleId, true));
        if (!ctx.enrollment_id || !ctx.mentor_id) {
          throw new AppError(409, 'INVALID_STATE');
        }
        if (!isAdmin && (ctx.mentor_id !== actor.id || ctx.student_id === actor.id)) {
          throw new AppError(403, 'FORBIDDEN');
        }
        checkVersion(ctx.module.version, input.version);
        if (ctx.module.status !== 'pending_review' && ctx.module.status !== 'outlined') {
          throw new AppError(409, 'INVALID_STATE');
        }
        await tx.query(
          `UPDATE curriculum_modules
           SET status = 'generating', version = version + 1, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [moduleId],
        );
        return {
          enrollmentId: ctx.enrollment_id,
          studentId: ctx.student_id,
          previousStatus: ctx.module.status,
          moduleIndex: ctx.module.module_index,
          targetCefr: ctx.module.target_cefr,
          adaptedFromEvaluationId: ctx.module.adapted_from_evaluation_id ?? null,
          adaptationNotes: ctx.module.adaptation_notes ?? null,
          existingTopics: ctx.module.topics_json,
        };
      });

      try {
        await this.planner.triggerStage2Module1(target.enrollmentId, target.studentId, {
          teacherGuidance: input.review_note ?? null,
          moduleId,
          moduleIndex: target.moduleIndex,
          targetCefrOverride: target.adaptedFromEvaluationId ? target.targetCefr : null,
          adaptedFromEvaluationId: target.adaptedFromEvaluationId,
          adaptationNotes: target.adaptationNotes,
          existingTopics: target.existingTopics,
        });
      } catch (error) {
        try {
          await this.db.query(
            `UPDATE curriculum_modules
             SET status = $2, version = version + 1, updated_at = CURRENT_TIMESTAMP
             WHERE id = $1
               AND status = 'generating'`,
            [moduleId, target.previousStatus],
          );
        } catch {
          // Best-effort status recovery; preserve original error
        }
        throw error;
      }

      const refreshed = required(await this.repo.findModuleWithContext(this.db, moduleId));
      const lessonsMap = await this.repo.listLessonsByModuleIds(this.db, [moduleId]);
      return {
        module: toModuleView(refreshed.module, lessonsMap.get(moduleId) ?? []),
        synced_plan_id: refreshed.module.synced_plan_id,
      };
    }

    return this.db.transaction(async (tx) => {
      const ctx = required(await this.repo.findModuleWithContext(tx, moduleId, true));
      if (!ctx.enrollment_id || !ctx.mentor_id) {
        throw new AppError(409, 'INVALID_STATE');
      }
      if (!isAdmin && (ctx.mentor_id !== actor.id || ctx.student_id === actor.id)) {
        throw new AppError(403, 'FORBIDDEN');
      }
      checkVersion(ctx.module.version, input.version);
      if (ctx.module.status !== 'pending_review') {
        throw new AppError(409, 'INVALID_STATE');
      }

      const now = this.clock.now();

      if (input.action === 'reject') {
        await tx.query(
          `UPDATE curriculum_modules
           SET status = 'outlined', version = version + 1, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [moduleId],
        );
        await tx.query(
          `UPDATE curriculum_lessons
           SET status = 'outlined', updated_at = CURRENT_TIMESTAMP
           WHERE module_id = $1 AND status = 'pending_review'`,
          [moduleId],
        );
        await tx.query(
          `UPDATE learning_packages
           SET review_status = 'rejected',
               reviewed_by = $2,
               review_note = $3,
               reviewed_at = $4,
               version = version + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE module_id = $1
             AND stage = 'stage_2_module'
             AND review_status = 'pending_review'`,
          [moduleId, actor.id, input.review_note ?? null, now],
        );
        await appendAudit(tx, actor, 'pce.module.rejected', 'curriculum_module', moduleId, {
          enrollment_id: ctx.enrollment_id,
          review_note: input.review_note ?? null,
        });
        const updated = required(await this.repo.findModuleWithContext(tx, moduleId));
        const lessonsMap = await this.repo.listLessonsByModuleIds(tx, [moduleId]);
        return {
          module: toModuleView(updated.module, lessonsMap.get(moduleId) ?? []),
          synced_plan_id: updated.module.synced_plan_id,
        };
      }

      // action === 'approve': atomically edit (optional), sync to published learning_plans + items, release Module 1
      const finalTitle = (input.title?.trim() || ctx.module.title).slice(0, 200);
      const finalObjectives =
        input.learning_objectives && input.learning_objectives.length > 0
          ? input.learning_objectives.map((o) => o.trim()).filter(Boolean)
          : ctx.module.learning_objectives_json;
      const effectiveObjectives =
        finalObjectives.length > 0
          ? finalObjectives
          : [`Hoàn thành mục tiêu ${finalTitle} (${ctx.module.target_cefr})`];
      const finalTopics =
        input.topics !== undefined
          ? input.topics.map((t) => t.trim()).filter(Boolean)
          : ctx.module.topics_json;

      // Serialize published plan creation against the enrollment row (protects revision & one_published_plan_idx)
      await tx.query('SELECT id FROM enrollments WHERE id = $1 FOR UPDATE', [ctx.enrollment_id]);

      const publication = await this.placement?.authorizePublication(
        tx,
        ctx.student_id,
        ctx.enrollment_id,
        'curriculum_modules',
        moduleId,
      );
      const decisionId = publication?.id;
      const firstRecommendation =
        ctx.module.module_index === 1 ? publication?.recommendation : undefined;
      // A teacher can publish the verified plan before approving the first module.
      // Reuse that exact revision so its other skills, deadlines and progress survive.
      const verifiedPlan =
        firstRecommendation && decisionId
          ? (
              await tx.query<{ id: string; revision: number }>(
                `SELECT id, revision FROM learning_plans
             WHERE enrollment_id=$1 AND status='published'
               AND placement_review_required AND placement_decision_id=$2 FOR UPDATE`,
                [ctx.enrollment_id, decisionId],
              )
            ).rows[0]
          : undefined;
      let planId: string;
      let planRevision: number;
      if (verifiedPlan) {
        planId = verifiedPlan.id;
        planRevision = verifiedPlan.revision;
      } else {
        let planAuthorId = ctx.mentor_id;
        if (isTeacher && actor.id === ctx.mentor_id) {
          planAuthorId = actor.id;
        } else {
          const hasTeacherProfile = await tx.query<{ user_id: string }>(
            'SELECT user_id FROM teacher_profiles WHERE user_id = $1',
            [actor.id],
          );
          if (hasTeacherProfile.rows[0]) {
            planAuthorId = actor.id;
          }
        }

        const revRes = await tx.query<{ next_rev: number }>(
          'SELECT COALESCE(MAX(revision), 0)::int + 1 AS next_rev FROM learning_plans WHERE enrollment_id = $1',
          [ctx.enrollment_id],
        );
        planRevision = Number(revRes.rows[0]?.next_rev ?? 1);

        // Respect one_published_plan_idx by retiring any existing published plan first
        await tx.query(
          `UPDATE learning_plans
         SET status = 'retired', version = version + 1
         WHERE enrollment_id = $1 AND status = 'published'`,
          [ctx.enrollment_id],
        );

        planId = randomUUID();
        const planGoal = `${finalTitle} (${ctx.module.target_cefr})`.slice(0, 500);
        await tx.query(
          `INSERT INTO learning_plans (id, enrollment_id, author_id, revision, goal, status, published_at)
         VALUES ($1, $2, $3, $4, $5, 'published', $6)`,
          [planId, ctx.enrollment_id, planAuthorId, planRevision, planGoal, now],
        );

        if (decisionId)
          await tx.query('UPDATE learning_plans SET placement_decision_id=$2 WHERE id=$1', [
            planId,
            decisionId,
          ]);
        const fallbackSkills = firstRecommendation
          ? [firstRecommendation.skill]
          : extractFocusSkillsFromProfile(ctx.framework_learner_profile_json);
        for (const [idx, objective] of effectiveObjectives.entries()) {
          const skill = inferSkillForObjective(objective, fallbackSkills, idx);
          await tx.query(
            `INSERT INTO learning_plan_items (id, plan_id, sequence_no, skill, objective, target_score, target_date)
           VALUES ($1, $2, $3, $4, $5, NULL, NULL)`,
            [randomUUID(), planId, idx + 1, skill, objective.slice(0, 500)],
          );
        }
      }
      await tx.query(
        `UPDATE curriculum_modules
         SET title = $2,
             learning_objectives_json = $3::jsonb,
             topics_json = $4::jsonb,
             status = 'approved',
             synced_plan_id = $5,
             approved_by = $6,
             approved_at = $7,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [
          moduleId,
          finalTitle,
          JSON.stringify(effectiveObjectives),
          JSON.stringify(finalTopics),
          planId,
          actor.id,
          now,
        ],
      );

      await tx.query(
        `UPDATE curriculum_lessons
         SET status = 'approved', updated_at = CURRENT_TIMESTAMP
         WHERE module_id = $1 AND status = 'pending_review'`,
        [moduleId],
      );

      await tx.query(
        `UPDATE learning_packages
         SET review_status = 'approved',
             reviewed_by = $2,
             review_note = $3,
             reviewed_at = $4,
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE module_id = $1
           AND stage = 'stage_2_module'
           AND review_status = 'pending_review'`,
        [moduleId, actor.id, input.review_note ?? null, now],
      );

      // Only the reviewed module updates the visible outline. A pending draft
      // and its private recommendation never replace an approved roadmap.
      if (firstRecommendation) {
        const bundle = await this.repo.loadLearnerEvidence(tx, ctx.student_id, ctx.enrollment_id);
        const approvedProfile = analyzeLearnerGaps(bundle.evidenceInput, firstRecommendation);
        const framework = required(await this.repo.findFrameworkById(tx, ctx.framework_id, true));
        const parsed = roadmapDraftSchema.safeParse(framework.roadmap_json);
        if (parsed.success) {
          const outline = parsed.data.module_outlines.find((item) => item.module_index === 1);
          const milestone = parsed.data.milestones.find((item) => item.module_index === 1);
          const focus = [firstRecommendation.skill];
          if (outline) {
            outline.title = finalTitle;
            outline.learning_objectives = effectiveObjectives.slice(0, 10);
            outline.topics = finalTopics.length
              ? finalTopics.slice(0, 12)
              : [firstRecommendation.task_id];
            outline.focus_skills = focus;
          }
          if (milestone) {
            milestone.title = finalTitle;
            const outcome = effectiveObjectives.at(-1);
            milestone.key_outcome =
              outcome && outcome.length >= 2 ? outcome : firstRecommendation.success_criterion;
            milestone.focus_skills = focus;
          }
          await tx.query(
            'UPDATE curriculum_frameworks SET roadmap_json=$2, learner_profile_json=$3 WHERE id=$1',
            [
              ctx.framework_id,
              JSON.stringify(roadmapDraftSchema.parse(parsed.data)),
              JSON.stringify(approvedProfile),
            ],
          );
        }
      }
      await tx.query(
        `UPDATE curriculum_frameworks
         SET status = 'active',
             approved_by = COALESCE(approved_by, $2),
             approved_at = COALESCE(approved_at, $3),
             version = version + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [ctx.framework_id, actor.id, now],
      );

      await appendAudit(tx, actor, 'pce.module.approved', 'curriculum_module', moduleId, {
        enrollment_id: ctx.enrollment_id,
        synced_plan_id: planId,
        revision: planRevision,
      });

      await deliverNotification(tx, {
        userId: ctx.student_id,
        dedupeKey: `pce:module:${moduleId}:approved:${planId}`,
        title: `Giáo trình Module ${ctx.module.module_index} đã được giáo viên phê duyệt`,
        body: `Giáo viên đã xác nhận "${finalTitle}" và đồng bộ vào lộ trình học tập của bạn.`,
        actionUrl: `/student/lo-trinh?ho-so=${ctx.enrollment_id}`,
        entityType: 'enrollment',
        entityId: ctx.enrollment_id,
        now,
      });

      await this.kanban?.syncEnrollmentRoadmap(tx, ctx.enrollment_id);

      const updated = required(await this.repo.findModuleWithContext(tx, moduleId));
      const lessonsMap = await this.repo.listLessonsByModuleIds(tx, [moduleId]);
      return {
        module: toModuleView(updated.module, lessonsMap.get(moduleId) ?? []),
        synced_plan_id: planId,
      };
    });
  }

  async resolveStreamableContent(
    actor: Actor,
    contentId: string,
  ): Promise<LearningContentIndexRow & { r2_key: string }> {
    const isAdmin = isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
    const isTeacher = actor.roles.includes('teacher');
    const isStudent = actor.roles.includes('student');
    if (!isAdmin && !isTeacher && !isStudent) {
      throw new AppError(403, 'FORBIDDEN');
    }

    const entry = await this.repo.findContentIndexById(this.db, contentId);
    if (!entry || !entry.r2_key) {
      throw new AppError(404, 'NOT_FOUND');
    }

    if (!isAdmin && !isTeacher && entry.review_status !== 'verified') {
      throw new AppError(403, 'FORBIDDEN');
    }

    return entry as LearningContentIndexRow & { r2_key: string };
  }

  async getLessonPcePackages(actor: Actor, lessonId: string): Promise<LessonPcePackagesOutput> {
    const result = await this.repo.listLessonPcePackages(this.db, lessonId, actor);
    const itemsByPackage = await this.repo.listPackageItemsByPackageIds(
      this.db,
      result.packages.map((p) => p.id),
    );
    const packageViews = result.packages.map((pkg) =>
      toPackageView(pkg, itemsByPackage.get(pkg.id) ?? []),
    );

    return {
      ...((await this.placement?.invitedLesson(this.db, lessonId, actor))
        ? { placement_enabled: true }
        : {}),
      lesson_id: result.lesson_id,
      enrollment_id: result.enrollment_id,
      auto_release_remedial: result.auto_release_remedial,
      stage3_package: selectFeaturedStagePackage(packageViews, 'stage_3_pre_lesson'),
      stage4_package: selectFeaturedStagePackage(packageViews, 'stage_4_remedial'),
      packages: packageViews,
    };
  }

  private async assertTeacherOwnsLesson(actor: Actor, lessonId: string): Promise<void> {
    const isAdmin = isAdminWithAnyPermission(actor, 'academics.manage', 'scheduling.manage');
    const isTeacher = actor.roles.includes('teacher');
    if (!isTeacher && !isAdmin) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const ctx = await this.repo.loadLessonGenerationContext(this.db, lessonId);
    if (!ctx) {
      throw new AppError(404, 'NOT_FOUND');
    }
    if (
      !isAdmin &&
      (ctx.lesson.student_id === actor.id ||
        (ctx.lesson.teacher_id !== actor.id && ctx.enrollment.mentor_id !== actor.id))
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
  }

  async generateStage3PackageForLesson(
    actor: Actor,
    lessonId: string,
    input: GenerateLessonPceInput = {},
  ): Promise<GenerateStage3PackageOutput> {
    await this.assertTeacherOwnsLesson(actor, lessonId);
    await this.enforceManualGenerationQuota(actor);
    await this.asyncTrigger?.waitForTarget('stage_3_pre_lesson', lessonId);
    const generated = await this.planner.generateStage3PreLesson(lessonId, {
      teacherGuidance: input.teacher_guidance ?? null,
    });
    const pkg = required(await this.repo.findPackageById(this.db, generated.package_id));
    const itemsByPackage = await this.repo.listPackageItemsByPackageIds(this.db, [pkg.id]);
    return {
      lesson_id: lessonId,
      package: toPackageView(pkg, itemsByPackage.get(pkg.id) ?? []),
      provenance: generated.provenance,
      retrieved_count: generated.retrieved_count,
      generated_count: generated.generated_count,
    };
  }

  async generateStage4PackageForLesson(
    actor: Actor,
    lessonId: string,
    input: GenerateLessonPceInput = {},
  ): Promise<GenerateStage4PackageOutput> {
    await this.assertTeacherOwnsLesson(actor, lessonId);
    await this.enforceManualGenerationQuota(actor);
    await this.asyncTrigger?.waitForTarget('stage_4_remedial', lessonId);
    const generated = await this.planner.generateStage4Remedial(lessonId, {
      teacherGuidance: input.teacher_guidance ?? null,
    });
    const pkg = required(await this.repo.findPackageById(this.db, generated.package_id));
    const itemsByPackage = await this.repo.listPackageItemsByPackageIds(this.db, [pkg.id]);
    return {
      lesson_id: lessonId,
      package: toPackageView(pkg, itemsByPackage.get(pkg.id) ?? []),
      provenance: generated.provenance,
      auto_released: generated.auto_released,
      synced_assignment_id: generated.synced_assignment_id,
      retrieved_count: generated.retrieved_count,
      generated_count: generated.generated_count,
    };
  }

  async reviewPackage(
    actor: Actor,
    packageId: string,
    input: ReviewPcePackageInput,
  ): Promise<ReviewPcePackageOutput> {
    const isAdmin = isAdminWithPermission(actor, 'academics.manage');
    const isTeacher = actor.roles.includes('teacher');
    if (!isTeacher && !isAdmin) {
      throw new AppError(403, 'FORBIDDEN');
    }

    if (input.action === 'regenerate') {
      const target = await this.db.transaction(async (tx) => {
        const ctx = required(await this.repo.findPackageWithContext(tx, packageId, true));
        const ownsPackage =
          ctx.package.student_id !== actor.id &&
          (ctx.lesson_teacher_id === actor.id || ctx.mentor_id === actor.id);
        if (!isAdmin && !ownsPackage) {
          throw new AppError(403, 'FORBIDDEN');
        }
        checkVersion(ctx.package.version, input.expected_version);
        if (
          (ctx.package.stage === 'stage_3_pre_lesson' ||
            ctx.package.stage === 'stage_4_remedial') &&
          !ctx.package.booked_lesson_id
        ) {
          throw new AppError(409, 'INVALID_STATE');
        }
        if (ctx.package.stage === 'stage_5_module_eval' && !ctx.package.module_id) {
          throw new AppError(409, 'INVALID_STATE');
        }
        if (ctx.package.stage === 'stage_6_final_report' && !ctx.package.enrollment_id) {
          throw new AppError(409, 'INVALID_STATE');
        }
        if (
          ctx.package.stage !== 'stage_3_pre_lesson' &&
          ctx.package.stage !== 'stage_4_remedial' &&
          ctx.package.stage !== 'stage_5_module_eval' &&
          ctx.package.stage !== 'stage_6_final_report'
        ) {
          throw new AppError(409, 'INVALID_STATE');
        }
        return {
          bookedLessonId: ctx.package.booked_lesson_id,
          moduleId: ctx.package.module_id,
          enrollmentId: ctx.package.enrollment_id,
          stage: ctx.package.stage,
        };
      });

      await this.enforceManualGenerationQuota(actor);

      let regeneratedPackageId: string;
      if (target.stage === 'stage_3_pre_lesson' && target.bookedLessonId) {
        const res = await this.planner.generateStage3PreLesson(target.bookedLessonId, {
          teacherGuidance: input.review_note ?? null,
        });
        regeneratedPackageId = res.package_id;
      } else if (target.stage === 'stage_4_remedial' && target.bookedLessonId) {
        const res = await this.planner.generateStage4Remedial(target.bookedLessonId, {
          teacherGuidance: input.review_note ?? null,
        });
        regeneratedPackageId = res.package_id;
      } else if (target.stage === 'stage_5_module_eval' && target.moduleId) {
        const res = await this.planner.generateStage5ModuleEval(target.moduleId, {
          teacherGuidance: input.review_note ?? null,
        });
        regeneratedPackageId = res.package_id;
      } else if (target.stage === 'stage_6_final_report' && target.enrollmentId) {
        const res = await this.planner.generateStage6CompetencyReport(target.enrollmentId, {
          teacherGuidance: input.review_note ?? null,
        });
        regeneratedPackageId = res.package_id;
      } else {
        throw new AppError(409, 'INVALID_STATE');
      }

      const refreshedPkg = required(await this.repo.findPackageById(this.db, regeneratedPackageId));
      const itemsMap = await this.repo.listPackageItemsByPackageIds(this.db, [refreshedPkg.id]);
      return {
        package: toPackageView(refreshedPkg, itemsMap.get(refreshedPkg.id) ?? []),
        synced_assignment_id: refreshedPkg.synced_assignment_id ?? null,
      };
    }

    const reviewAction: 'approve' | 'reject' = input.action;
    return this.db.transaction(async (tx) => {
      const now = this.clock.now();
      let validatedContent: Record<string, unknown> | undefined = input.content;
      let refreshedValidation: ContentValidationReport | undefined = undefined;

      if (reviewAction === 'approve' && input.content !== undefined) {
        const ctx = required(await this.repo.findPackageWithContext(tx, packageId, true));
        const finalTitle = (input.title?.trim() || ctx.package.title).slice(0, 200);
        if (ctx.package.stage === 'stage_3_pre_lesson') {
          const parsed = stage3PreLessonContentSchema.safeParse(input.content);
          if (!parsed.success) {
            throw new AppError(422, 'VALIDATION_FAILED');
          }
          validatedContent = parsed.data as unknown as Record<string, unknown>;
          refreshedValidation = validatePceOutput({
            stage: 'stage_3_pre_lesson',
            package_type: 'lesson_plan',
            title: finalTitle,
            target_cefr: parsed.data.target_cefr,
            stage3_content: parsed.data,
          });
        } else if (ctx.package.stage === 'stage_4_remedial') {
          const { rubric: incomingRubric, ...stage4Candidate } = input.content;
          const parsed = stage4RemedialContentSchema.safeParse(stage4Candidate);
          if (!parsed.success) {
            throw new AppError(422, 'VALIDATION_FAILED');
          }
          const existingRubric = examQuestionRubricSchema.safeParse(
            incomingRubric ?? ctx.package.content_json['rubric'],
          );
          const effectiveRubric = existingRubric.success
            ? existingRubric.data
            : buildDefaultRubricForQuestion('writing', 'general', 20);
          validatedContent = {
            ...parsed.data,
            rubric: effectiveRubric,
          };
          refreshedValidation = validatePceOutput({
            stage: 'stage_4_remedial',
            package_type: 'practice',
            title: finalTitle,
            target_cefr: parsed.data.target_cefr,
            stage4_content: parsed.data,
            rubric: effectiveRubric,
          });
        } else if (ctx.package.stage === 'stage_5_module_eval') {
          const { rubric: incomingRubric, ...stage5Candidate } = input.content;
          const parsed = stage5ModuleEvalContentSchema.safeParse(stage5Candidate);
          if (!parsed.success) {
            throw new AppError(422, 'VALIDATION_FAILED');
          }
          const existingRubric = examQuestionRubricSchema.safeParse(
            incomingRubric ?? ctx.package.content_json['rubric'],
          );
          const effectiveRubric = existingRubric.success
            ? existingRubric.data
            : buildDefaultRubricForQuestion('speaking', 'general', 20);
          validatedContent = {
            ...parsed.data,
            rubric: effectiveRubric,
          };
          refreshedValidation = validatePceOutput({
            stage: 'stage_5_module_eval',
            package_type: 'assessment',
            title: finalTitle,
            target_cefr: parsed.data.target_cefr,
            stage5_content: parsed.data,
            rubric: effectiveRubric,
          });
        } else if (ctx.package.stage === 'stage_6_final_report') {
          const parsed = stage6CompetencyReportContentSchema.safeParse(input.content);
          if (!parsed.success) {
            throw new AppError(422, 'VALIDATION_FAILED');
          }
          validatedContent = parsed.data as unknown as Record<string, unknown>;
          refreshedValidation = validatePceOutput({
            stage: 'stage_6_final_report',
            package_type: 'competency_report',
            title: finalTitle,
            target_cefr: parsed.data.exit_cefr,
            stage6_content: parsed.data,
          });
        }
      }

      const result = await this.repo.reviewLearningPackage(tx, packageId, actor.id, {
        action: reviewAction,
        expected_version: input.expected_version,
        title: input.title,
        review_note: input.review_note,
        content: validatedContent,
        validation_report: refreshedValidation,
        now,
        isAdmin,
      });

      await appendAudit(
        tx,
        actor,
        reviewAction === 'approve' ? 'pce.package.approved' : 'pce.package.rejected',
        'learning_package',
        packageId,
        {
          stage: result.package.stage,
          booked_lesson_id: result.package.booked_lesson_id,
          synced_assignment_id: result.synced_assignment_id,
          review_note: input.review_note ?? null,
        },
      );

      if (reviewAction === 'approve') {
        if (
          result.package.stage === 'stage_4_remedial' &&
          result.synced_assignment_id &&
          result.package.enrollment_id
        ) {
          await this.kanban?.syncEnrollmentAssignment(
            tx,
            result.package.enrollment_id,
            result.synced_assignment_id,
          );
        }
        const approvedNotifTitle =
          result.package.stage === 'stage_3_pre_lesson'
            ? 'Giáo án chuẩn bị trước buổi học đã sẵn sàng'
            : result.package.stage === 'stage_5_module_eval'
              ? 'Bài đánh giá cuối chặng đã sẵn sàng'
              : result.package.stage === 'stage_6_final_report'
                ? 'Báo cáo năng lực cuối chương trình đã sẵn sàng'
                : 'Bài luyện củng cố sau buổi học đã được duyệt';
        const approvedActionUrl = result.package.booked_lesson_id
          ? `/student/lich-hoc/${result.package.booked_lesson_id}`
          : result.package.enrollment_id
            ? `/student/lo-trinh?ho-so=${result.package.enrollment_id}`
            : '/student/lo-trinh';
        await deliverNotification(tx, {
          userId: result.package.student_id,
          lessonId: result.package.booked_lesson_id ?? null,
          dedupeKey: `pce:package:${result.package.id}:approved:v${result.package.version}`,
          title: approvedNotifTitle,
          body: `Giáo viên đã phê duyệt "${result.package.title}".`,
          actionUrl: approvedActionUrl,
          entityType: result.package.booked_lesson_id ? 'lesson' : 'enrollment',
          entityId: result.package.booked_lesson_id ?? result.package.enrollment_id ?? null,
          now,
        });
      }

      const itemsMap = await this.repo.listPackageItemsByPackageIds(tx, [result.package.id]);
      return {
        package: toPackageView(result.package, itemsMap.get(result.package.id) ?? []),
        synced_assignment_id: result.synced_assignment_id,
      };
    });
  }

  async updateEnrollmentRemedialPolicy(
    actor: Actor,
    enrollmentId: string,
    input: UpdateRemedialPolicyInput,
  ): Promise<UpdateRemedialPolicyOutput> {
    const isAdmin = isAdminWithPermission(actor, 'academics.manage');
    const isTeacher = actor.roles.includes('teacher');
    if (!isTeacher && !isAdmin) {
      throw new AppError(403, 'FORBIDDEN');
    }

    return this.db.transaction(async (tx) => {
      const updated = await this.repo.updateEnrollmentAutoReleaseRemedial(
        tx,
        enrollmentId,
        actor.id,
        input.auto_release_remedial,
        isAdmin,
      );
      await appendAudit(
        tx,
        actor,
        'pce.enrollment.remedial_policy_updated',
        'enrollment',
        enrollmentId,
        {
          auto_release_remedial: updated.auto_release_remedial,
        },
      );
      return updated;
    });
  }

  async generateStage5EvalForModule(
    actor: Actor,
    moduleId: string,
    input: GenerateLessonPceInput = {},
  ): Promise<GenerateStage5EvalOutput> {
    const isAdmin = isAdminWithPermission(actor, 'academics.manage');
    const isTeacher = actor.roles.includes('teacher');
    if (!isTeacher && !isAdmin) {
      throw new AppError(403, 'FORBIDDEN');
    }

    const ctx = await this.repo.loadModuleEvaluationContext(this.db, moduleId);
    if (!ctx) {
      throw new AppError(404, 'NOT_FOUND');
    }
    if (
      !isAdmin &&
      (ctx.enrollment.mentor_id !== actor.id || ctx.enrollment.student_id === actor.id)
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    await this.enforceManualGenerationQuota(actor);

    const generated = await this.planner.generateStage5ModuleEval(moduleId, {
      teacherGuidance: input.teacher_guidance ?? null,
    });
    const pkg = required(await this.repo.findPackageById(this.db, generated.package_id));
    const itemsByPackage = await this.repo.listPackageItemsByPackageIds(this.db, [pkg.id]);
    const pkgView = toPackageView(pkg, itemsByPackage.get(pkg.id) ?? []);

    return {
      module_id: moduleId,
      evaluation: toEvaluationView(generated.evaluation, pkgView),
      package: pkgView,
      provenance: generated.provenance,
    };
  }

  async submitStudentModuleEvaluation(
    actor: Actor,
    evaluationId: string,
    input: SubmitModuleEvaluationInput,
  ): Promise<SubmitModuleEvaluationOutput> {
    requireRole(actor, 'student');
    return this.db.transaction(async (tx) => {
      const now = this.clock.now();
      const result = await this.repo.submitModuleEvaluation(
        tx,
        evaluationId,
        actor.id,
        input.answers,
        now,
      );
      await appendAudit(
        tx,
        actor,
        'pce.evaluation.submitted',
        'pce_module_evaluation',
        evaluationId,
        {
          objective_score_pct: result.objective_scoring.objective_score_pct,
          answered_count: result.objective_scoring.answered_count,
        },
      );
      return {
        evaluation: toEvaluationView(result.evaluation),
        objective_scoring: result.objective_scoring,
      };
    });
  }

  async gradeTeacherModuleEvaluation(
    actor: Actor,
    evaluationId: string,
    input: GradeModuleEvaluationInput,
  ): Promise<GradeModuleEvaluationOutput> {
    const isAdmin = isAdminWithPermission(actor, 'academics.manage');
    const isTeacher = actor.roles.includes('teacher');
    if (!isTeacher && !isAdmin) {
      throw new AppError(403, 'FORBIDDEN');
    }

    const evalCtx = await this.repo.findEvaluationWithContext(this.db, evaluationId);
    if (!evalCtx) {
      throw new AppError(404, 'NOT_FOUND');
    }
    if (
      !isAdmin &&
      (evalCtx.mentor_id !== actor.id || evalCtx.evaluation.student_id === actor.id)
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    if (evalCtx.evaluation.status !== 'assigned' && evalCtx.evaluation.status !== 'submitted') {
      throw new AppError(409, 'INVALID_STATE');
    }

    const modCtx = await this.repo.loadModuleEvaluationContext(
      this.db,
      evalCtx.evaluation.module_id,
    );
    if (!modCtx) {
      throw new AppError(404, 'NOT_FOUND');
    }

    const bundle = await this.repo.loadLearnerEvidence(
      this.db,
      modCtx.enrollment.student_id,
      modCtx.enrollment.id,
    );
    const fallbackProfile = analyzeLearnerGaps(bundle.evidenceInput);
    const parsedStoredProfile = learnerGapProfileSchema.safeParse(
      modCtx.framework.learner_profile_json,
    );
    const profile = parsedStoredProfile.success ? parsedStoredProfile.data : fallbackProfile;

    let passThreshold = 65;
    let weakTopics: string[] = [];
    let masteredTopics: string[] = [];
    if (evalCtx.package_content_json) {
      const { rubric: _ignored, ...stage5Candidate } = evalCtx.package_content_json;
      void _ignored;
      const parsedStage5 = stage5ModuleEvalContentSchema.safeParse(stage5Candidate);
      if (parsedStage5.success) {
        passThreshold = parsedStage5.data.pass_threshold;
        const answers = evalCtx.evaluation.student_answers_json as Record<
          string,
          Stage5StudentAnswerValue
        >;
        const scored = scoreObjectiveStage5Answers(parsedStage5.data, answers);
        weakTopics = scored.weak_topics;
        masteredTopics = scored.mastered_topics;
      }
    }

    const computedOverall =
      typeof input.overall_score === 'number'
        ? Math.round(input.overall_score * 100) / 100
        : Math.round(
            ((input.skill_scores.listening +
              input.skill_scores.speaking +
              input.skill_scores.reading +
              input.skill_scores.writing) /
              4) *
              100,
          ) / 100;

    const adaptationResult = evaluateModuleAdaptation({
      profile,
      currentModuleIndex: evalCtx.module_index,
      currentModuleCefr: evalCtx.module_target_cefr,
      overallScore: computedOverall,
      passThreshold,
      skillScores: input.skill_scores,
      weakTopics,
      masteredTopics,
      moduleTopics: evalCtx.module_topics_json,
    });

    const now = this.clock.now();
    const gradedEval = await this.db.transaction(async (tx) => {
      const graded = await this.repo.gradeModuleEvaluation(tx, evaluationId, actor.id, {
        skillScores: input.skill_scores,
        overallScore: computedOverall,
        achievedCefr: adaptationResult.summary.achieved_cefr,
        masteryDecision: adaptationResult.summary.mastery_decision,
        adaptationSummary: adaptationResult.summary as unknown as Record<string, unknown>,
        teacherFeedback: input.teacher_feedback?.trim() || null,
        now,
        isAdmin,
      });
      await appendAudit(tx, actor, 'pce.evaluation.graded', 'pce_module_evaluation', evaluationId, {
        module_id: evalCtx.evaluation.module_id,
        overall_score: computedOverall,
        mastery_decision: adaptationResult.summary.mastery_decision,
        achieved_cefr: adaptationResult.summary.achieved_cefr,
      });
      await deliverNotification(tx, {
        userId: evalCtx.evaluation.student_id,
        dedupeKey: `pce:eval:${evaluationId}:graded`,
        title: `Kết quả đánh giá Chặng ${evalCtx.module_index}`,
        body: `Giáo viên đã chấm điểm Chặng ${evalCtx.module_index}: ${Math.round(computedOverall)}/100 (${adaptationResult.summary.achieved_cefr}).`,
        actionUrl: `/student/tien-bo?ho-so=${modCtx.enrollment.id}`,
        entityType: 'enrollment',
        entityId: modCtx.enrollment.id,
        now,
      });
      return graded;
    });

    // Determine whether this module is the final module of the framework
    const rawOutlines = Array.isArray(modCtx.framework.roadmap_json['module_outlines'])
      ? (modCtx.framework.roadmap_json['module_outlines'] as unknown[])
      : [];
    const parsedOutlines = rawOutlines
      .map((item) => roadmapModuleOutlineSchema.safeParse(item))
      .filter((r) => r.success)
      .map((r) => r.data);
    const totalPlannedModules = Math.max(parsedOutlines.length, modCtx.framework_modules.length);
    const isFinalModule = totalPlannedModules > 0 && evalCtx.module_index >= totalPlannedModules;

    let nextModuleView: PceModuleView | null = null;
    let finalReportView: PcePackageView | null = null;

    if (!isFinalModule) {
      const nextIndex = evalCtx.module_index + 1;
      const nextOutline = parsedOutlines.find((m) => m.module_index === nextIndex) ?? null;
      const draftedNext = await this.planner.draftAdaptedNextModule({
        evaluationId,
        frameworkId: modCtx.framework.id,
        enrollmentId: modCtx.enrollment.id,
        studentId: modCtx.enrollment.student_id,
        profile,
        adaptation: adaptationResult,
        roadmapOutline: nextOutline,
        courseTitle: modCtx.enrollment.course_title,
        teacherGuidance: input.teacher_feedback ?? null,
        recentlyUsedContentIds: modCtx.recently_used_content_ids,
      });
      const lessonsMap = await this.repo.listLessonsByModuleIds(this.db, [draftedNext.module.id]);
      nextModuleView = toModuleView(
        draftedNext.module,
        lessonsMap.get(draftedNext.module.id) ?? [],
      );
      gradedEval.next_module_id = draftedNext.module.id;
    } else {
      const generatedReport = await this.planner.generateStage6CompetencyReport(
        modCtx.enrollment.id,
        { teacherGuidance: input.teacher_feedback ?? null },
      );
      const reportPkg = await this.repo.findPackageById(this.db, generatedReport.package_id);
      if (reportPkg) {
        const itemsMap = await this.repo.listPackageItemsByPackageIds(this.db, [reportPkg.id]);
        finalReportView = toPackageView(reportPkg, itemsMap.get(reportPkg.id) ?? []);
      }
    }

    return {
      evaluation: toEvaluationView(gradedEval),
      adaptation: adaptationResult.summary,
      next_module: nextModuleView,
      final_report_package: finalReportView,
    };
  }

  async generateStage6ReportForEnrollment(
    actor: Actor,
    enrollmentId: string,
    input: GenerateLessonPceInput = {},
  ): Promise<GenerateStage6ReportOutput> {
    const isAdmin = isAdminWithPermission(actor, 'academics.manage');
    const isTeacher = actor.roles.includes('teacher');
    if (!isTeacher && !isAdmin) {
      throw new AppError(403, 'FORBIDDEN');
    }

    const ctx = await this.repo.loadEnrollmentStage6Context(this.db, enrollmentId);
    if (!ctx) {
      throw new AppError(404, 'NOT_FOUND');
    }
    if (
      !isAdmin &&
      (ctx.enrollment.mentor_id !== actor.id || ctx.enrollment.student_id === actor.id)
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    await this.enforceManualGenerationQuota(actor);

    const generated = await this.planner.generateStage6CompetencyReport(enrollmentId, {
      teacherGuidance: input.teacher_guidance ?? null,
    });
    const pkg = required(await this.repo.findPackageById(this.db, generated.package_id));
    const itemsMap = await this.repo.listPackageItemsByPackageIds(this.db, [pkg.id]);

    return {
      enrollment_id: enrollmentId,
      framework_id: generated.framework_id,
      package: toPackageView(pkg, itemsMap.get(pkg.id) ?? []),
      provenance: generated.provenance,
    };
  }

  private async hydrateEvaluationViews(
    evaluations: readonly PceModuleEvaluationRow[],
    canSeeDraftPackages: boolean,
  ): Promise<PceModuleEvaluationView[]> {
    const pkgIds = Array.from(
      new Set(evaluations.map((e) => e.package_id).filter((pid): pid is string => Boolean(pid))),
    );
    const pkgById = new Map<string, PcePackageView>();
    if (pkgIds.length > 0) {
      const pkgRows = (
        await Promise.all(pkgIds.map((pid) => this.repo.findPackageById(this.db, pid)))
      ).filter((row): row is LearningPackageRow => Boolean(row));
      const visibleRows = canSeeDraftPackages
        ? pkgRows
        : pkgRows.filter(
            (p) => p.review_status === 'approved' || p.review_status === 'auto_released',
          );
      const itemsMap = await this.repo.listPackageItemsByPackageIds(
        this.db,
        visibleRows.map((p) => p.id),
      );
      for (const row of visibleRows) {
        pkgById.set(row.id, toPackageView(row, itemsMap.get(row.id) ?? []));
      }
    }

    return evaluations.map((ev) =>
      toEvaluationView(ev, ev.package_id ? (pkgById.get(ev.package_id) ?? null) : null),
    );
  }

  async getCompetencyReportView(
    actor: Actor,
    query: CompetencyReportQuery = {},
  ): Promise<StudentCompetencyReportOutput> {
    const res = await this.repo.getStudentCompetencyReportView(this.db, actor, {
      enrollmentId: query.enrollment_id ?? null,
      studentId: query.student_id ?? null,
    });

    if (!res.framework) {
      return {
        framework_id: null,
        enrollment_id: null,
        entry_cefr: null,
        target_cefr: null,
        evaluations: [],
        active_evaluation: null,
        competency_report: null,
        continuation_framework_id: null,
      };
    }

    const evalViews = await this.hydrateEvaluationViews(res.evaluations, res.can_see_drafts);
    const activeEvaluation =
      [...evalViews].reverse().find((ev) => ev.status === 'assigned') ??
      [...evalViews].reverse().find((ev) => ev.status === 'submitted') ??
      null;

    let reportView: PcePackageView | null = null;
    if (res.competency_report) {
      const itemsMap = await this.repo.listPackageItemsByPackageIds(this.db, [
        res.competency_report.id,
      ]);
      reportView = toPackageView(
        res.competency_report,
        itemsMap.get(res.competency_report.id) ?? [],
      );
    }

    return {
      framework_id: res.framework.id,
      enrollment_id: res.framework.enrollment_id,
      entry_cefr: res.framework.entry_cefr,
      target_cefr: res.framework.target_cefr,
      evaluations: evalViews,
      active_evaluation: activeEvaluation,
      competency_report: reportView,
      continuation_framework_id: res.framework.continuation_framework_id ?? null,
    };
  }

  async startStudentContinuation(
    actor: Actor,
    input: StartContinuationInput = {},
  ): Promise<StartContinuationOutput> {
    requireRole(actor, 'student');
    return this.db.transaction(async (tx) => {
      const started = await this.repo.startContinuationFramework(
        tx,
        actor.id,
        input.report_package_id ?? null,
        STAGE1_PREVIEW_DISCLAIMER,
      );
      if (!started.already_existed) {
        await appendAudit(
          tx,
          actor,
          'pce.continuation.started',
          'curriculum_framework',
          started.continuation_framework_id,
          {
            report_package_id: input.report_package_id ?? null,
            entry_cefr: started.framework.entry_cefr,
            target_cefr: started.framework.target_cefr,
          },
        );
      }
      return {
        continuation_framework_id: started.continuation_framework_id,
        framework: toFrameworkView(started.framework),
      };
    });
  }

  async listTeacherEnrollmentEvaluations(
    actor: Actor,
    enrollmentId: string,
  ): Promise<TeacherEnrollmentEvaluationsOutput> {
    const res = await this.repo.listEnrollmentEvaluations(this.db, enrollmentId, actor);
    const evalViews = await this.hydrateEvaluationViews(res.evaluations, true);
    return {
      enrollment_id: res.enrollment_id,
      framework_id: res.framework_id,
      evaluations: evalViews,
    };
  }
}
