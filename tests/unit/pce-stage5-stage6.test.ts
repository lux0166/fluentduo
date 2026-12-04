import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import type { Database, SqlClient, Transaction } from '../../apps/api/src/shared/database/database';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { buildLearnerKnowledgeGraph } from '../../apps/api/src/modules/ai/domain/knowledge-graph-policy';
import { KnowledgeGraphRepository } from '../../apps/api/src/modules/ai/infrastructure/knowledge-graph.repository';
import {
  AiProviderException,
  type AiProviderRegistry,
  type StructuredJsonRequest,
} from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { CurriculumPlannerService } from '../../apps/api/src/modules/pce/application/curriculum-planner.service';
import type { LearningMaterialRetrieverService } from '../../apps/api/src/modules/pce/application/learning-material-retriever.service';
import { PceApprovalService } from '../../apps/api/src/modules/pce/application/pce-approval.service';
import { PceContentGeneratorService } from '../../apps/api/src/modules/pce/application/pce-content-generator.service';
import { validatePceOutput } from '../../apps/api/src/modules/pce/domain/pce-quality-validator.policy';
import type {
  LearningContentIndexEntry,
  RetrievalBundle,
  Stage5ModuleEvalContent,
  Stage6CompetencyReportContent,
} from '../../apps/api/src/modules/pce/domain/pce.types';
import {
  PceRepository,
  type AdaptedNextModulePersistInput,
  type CurriculumFrameworkRow,
  type CurriculumModuleRow,
  type EnrollmentStage6Context,
  type LearnerEvidenceBundle,
  type ModuleEvaluationContext,
  type PceModuleEvaluationRow,
  type Stage1PersistInput,
  type Stage2PersistInput,
  type Stage5PersistInput,
  type Stage6PersistInput,
} from '../../apps/api/src/modules/pce/infrastructure/pce.repository';

function makeActor(role: 'student' | 'teacher' | 'admin', id: string = randomUUID()): Actor {
  return {
    id,
    email: `${role}-${id.slice(0, 6)}@example.invalid`,
    roles: [role],
    permissions: role === 'admin' ? ['academics.view', 'academics.manage'] : [],
    display_name: `${role} user`,
    session_id: randomUUID(),
    csrf_token_hash: 'test-csrf',
    must_change_password: false,
  };
}

function makeFakeDatabase(): Database {
  const tx = {
    query: async () => ({ rows: [], rowCount: 0 }),
  } as unknown as Transaction;
  return {
    query: async () => ({ rows: [], rowCount: 0 }),
    transaction: async <T>(fn: (client: Transaction) => Promise<T>) => fn(tx),
  } as unknown as Database;
}

function makeEvidenceBundle(studentId: string): LearnerEvidenceBundle {
  return {
    sourceAssessmentId: studentId,
    answers: {
      goal: 'work',
      scenario: 'Họp cập nhật tiến độ và báo cáo email tiếng Anh',
      scenario_choice: 'work_meeting',
      capacity: { mode: 'known', days: 3, minutes: 45 },
      barrier: 'listening',
      deadline: 'month',
    },
    assessmentMode: 'policy_skip',
    policySkipReason: 'Internal placement B1',
    courseTitle: 'Business Communication 1-1',
    recentlyUsedContentIds: [],
    evidenceInput: {
      student_id: studentId,
      assessment_mode: 'policy_skip',
      policy_skip: {
        declared_cefr: 'B1',
        skip_reason: 'Internal placement B1',
      },
      interview: {
        goal: 'work',
        target_cefr: 'B2',
        scenario: 'Họp cập nhật tiến độ và báo cáo email tiếng Anh',
        scenario_choice: 'work_meeting',
        barrier: 'listening',
        deadline: 'month',
        capacity: { mode: 'known', days: 3, minutes: 45 },
      },
    },
  };
}

function makeVerifiedBankBundle(): { entry: LearningContentIndexEntry; bundle: RetrievalBundle } {
  const entry: LearningContentIndexEntry = {
    id: randomUUID(),
    source_kind: 'exam_paper',
    source_id: randomUUID(),
    r2_key: 'fluentduo/learning-content/b1-module-eval.json',
    mime_type: 'application/json',
    title: 'B1 Kiểm tra hội thoại công sở & email tiến độ',
    summary: 'Ngân hàng câu hỏi đọc hiểu và nghe phản hồi công sở B1',
    cefr_level: 'B1',
    skills: ['reading', 'listening', 'speaking'],
    topics: ['work_meeting', 'work_email'],
    license: 'FluentDuo-Internal',
    source_metadata: { publisher: 'FluentDuo Open Corpus' },
    validation_summary: { passed: true },
    review_status: 'verified',
  };
  return {
    entry,
    bundle: {
      retrieved: [
        {
          entry,
          score: 92,
          matched_skills: ['reading', 'listening'],
          matched_topics: ['work_meeting'],
          cefr_distance: 0,
          is_recently_used: false,
        },
      ],
      missingSlots: [
        {
          skill: 'speaking',
          count: 1,
          target_cefr: 'B1',
          suggested_topics: ['work_meeting'],
        },
      ],
      missingTotal: 1,
      requestedTotal: 2,
      provenanceHint: 'hybrid',
      sourceContentIds: [entry.id],
    },
  };
}

function makeStage5Content(): Stage5ModuleEvalContent {
  return {
    summary: 'Đánh giá cuối Module 1 kiểm tra đọc hiểu email, nghe lịch họp và báo cáo 1-1.',
    target_cefr: 'B1',
    focus_skills: ['reading', 'listening', 'speaking'],
    pass_threshold: 65,
    estimated_minutes: 25,
    questions: [
      {
        id: 'q1',
        skill: 'reading',
        question_kind: 'mcq',
        prompt: 'Which sentence correctly uses passive voice for plural reports?',
        options: [
          'The weekly reports was submitted on Monday.',
          'The weekly reports were submitted on Monday.',
          'The weekly reports is submitting on Monday.',
        ],
        correct_option_index: 1,
        rubric_criteria: 'Chọn đúng câu chia bị động số nhiều với trợ động từ were.',
        cefr_level: 'B1',
        points: 30,
        target_topic: 'Passive voice in status reports',
      },
      {
        id: 'q2',
        skill: 'listening',
        question_kind: 'mcq',
        prompt: 'Why was the client review shifted to Thursday?',
        options: [
          'The QA environment needed a security patch.',
          'The client asked for a shorter agenda.',
          'The conference room was unavailable.',
        ],
        correct_option_index: 0,
        rubric_criteria: 'Nhận diện chính xác nguyên nhân đổi lịch trong thông báo ngắn.',
        cefr_level: 'B1',
        points: 30,
        target_topic: 'Listening for schedule changes',
      },
      {
        id: 'q3',
        skill: 'speaking',
        question_kind: 'speaking_prompt',
        prompt: 'Give a 60-second status update covering progress, one blocker, and next step.',
        rubric_criteria: 'Trình bày đủ 3 ý theo cấu trúc rõ ràng, phát âm rõ âm cuối.',
        cefr_level: 'B1',
        points: 40,
        target_topic: 'Structured workplace status update',
      },
    ],
  };
}

function makeModuleEvaluationContext(
  options: {
    moduleIndex?: number;
    totalModules?: number;
  } = {},
): ModuleEvaluationContext {
  const frameworkId = randomUUID();
  const moduleId = randomUUID();
  const enrollmentId = randomUUID();
  const teacherId = randomUUID();
  const studentId = randomUUID();
  const nowIso = '2026-12-06T09:00:00.000Z';
  const moduleIndex = options.moduleIndex ?? 1;
  const totalModules = options.totalModules ?? 3;

  const framework: CurriculumFrameworkRow = {
    id: frameworkId,
    student_id: studentId,
    enrollment_id: enrollmentId,
    source_assessment_id: studentId,
    assessment_mode: 'policy_skip',
    status: 'active',
    entry_cefr: 'B1',
    target_cefr: 'B2',
    learner_profile_json: {
      assessment_mode: 'policy_skip',
      entry_cefr: 'B1',
      target_cefr: 'B2',
      confidence: 'moderate',
      skill_scores: { listening: 52, speaking: 54, reading: 58, writing: 50 },
      skill_cefr: { listening: 'B1', speaking: 'B1', reading: 'B1', writing: 'B1' },
      strengths: ['Đọc email ngắn'],
      priority_gaps: [],
      weak_topics: ['work_meeting', 'work_email'],
      kg_seed_nodes: [],
      goal_synthesis: {
        primary_goal: 'work',
        focus_skills: ['listening', 'speaking', 'reading', 'writing'],
        weekly_minutes: 135,
        weekly_days: 3,
        session_minutes: 45,
        barrier: 'listening',
        deadline: 'month',
        scenario_summary: 'Họp cập nhật tiến độ dự án',
      },
      evidence_summary: 'Đánh giá đầu vào B1 -> B2',
    },
    roadmap_json: {
      module_outlines: Array.from({ length: totalModules }, (_, idx) => ({
        module_index: idx + 1,
        title: `Chặng ${idx + 1} · Giao tiếp công việc`,
        target_cefr: idx === 0 ? 'B1' : 'B2',
        learning_objectives: [`Nâng phản xạ công việc chặng ${idx + 1}`],
        topics: ['work_meeting', 'work_email'],
        focus_skills: ['listening', 'speaking'],
        estimated_lessons: 4,
      })),
    },
    validation_report_json: { passed: true },
    provenance: 'deterministic_fallback',
    approved_by: teacherId,
    approved_at: nowIso,
    version: 2,
    final_report_package_id: null,
    continuation_framework_id: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const mod: CurriculumModuleRow = {
    id: moduleId,
    framework_id: frameworkId,
    module_index: moduleIndex,
    title: 'Phản xạ họp nhóm công sở',
    target_cefr: 'B1',
    learning_objectives_json: [
      'Nghe nắm bắt đầu việc và mốc thời hạn trong cuộc họp',
      'Trình bày báo cáo tiến độ rõ ràng trong 90 giây',
    ],
    topics_json: ['work_meeting', 'work_email'],
    status: 'approved',
    synced_plan_id: null,
    approved_by: teacherId,
    approved_at: nowIso,
    version: 2,
    adapted_from_evaluation_id: null,
    adaptation_notes: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  return {
    module: mod,
    framework,
    enrollment: {
      id: enrollmentId,
      mentor_id: teacherId,
      student_id: studentId,
      student_name: 'Minh Học Viên',
      course_title: 'Business Communication 1-1',
      status: 'active',
    },
    framework_modules: [mod],
    completed_lessons_count: 4,
    prior_evaluations: [],
    recently_used_content_ids: [],
  };
}

test('Stage 5 generation runs Retrieval-First before OpenRouter live JSON (maxTokens=4096), validates 4 axes, and falls back dynamically on 429', async () => {
  const ctx = makeModuleEvaluationContext();
  const { bundle } = makeVerifiedBankBundle();
  const callOrder: string[] = [];
  const persisted: Stage5PersistInput[] = [];
  let capturedMaxTokens: number | undefined;

  const fakeRetriever = {
    async retrieveForObjective() {
      callOrder.push('retrieve');
      return bundle;
    },
  } as unknown as LearningMaterialRetrieverService;

  const liveProviders = {
    modeSummary: () => ({
      ai_enabled: true,
      execution_mode: 'live',
      provider: 'openai_compatible',
      model: 'recursive/flint-v1.1:free',
      daily_limit: 50,
    }),
    async generateStructuredJson<T>(request: StructuredJsonRequest<T>) {
      callOrder.push('generate');
      capturedMaxTokens = request.maxTokens;
      const candidate = {
        title: 'Đánh giá cuối Module 1 · Phản xạ họp nhóm (B1)',
        content: makeStage5Content(),
      };
      const checked = request.validate(candidate);
      assert.equal(checked.ok, true);
      return {
        data: checked.ok ? checked.data : (candidate as T),
        provider: 'openai_compatible' as const,
        model: 'recursive/flint-v1.1:free',
        usage: { input_tokens: 310, output_tokens: 460, latency_ms: 880 },
      };
    },
  } as unknown as AiProviderRegistry;

  const fakeRepo = {
    loadModuleEvaluationContext: async () => ctx,
    loadLearnerEvidence: async () => makeEvidenceBundle(ctx.enrollment.student_id),
    upsertStage5ModuleEvaluation: async (_tx: SqlClient, input: Stage5PersistInput) => {
      persisted.push(input);
      const pkgId = randomUUID();
      const evalRow: PceModuleEvaluationRow = {
        id: randomUUID(),
        framework_id: input.frameworkId,
        module_id: input.moduleId,
        enrollment_id: input.enrollmentId,
        student_id: input.studentId,
        package_id: pkgId,
        status: 'draft',
        student_answers_json: {},
        skill_scores_json: {},
        overall_score: null,
        achieved_cefr: null,
        mastery_decision: null,
        adaptation_summary_json: {},
        next_module_id: null,
        teacher_feedback: null,
        graded_by: null,
        submitted_at: null,
        graded_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      return { evaluation: evalRow, packageId: pkgId };
    },
  } as unknown as PceRepository;

  const plannerLive = new CurriculumPlannerService(
    makeFakeDatabase(),
    fakeRepo,
    fakeRetriever,
    new PceContentGeneratorService(liveProviders),
  );

  const liveRes = await plannerLive.generateStage5ModuleEval(ctx.module.id);
  assert.deepEqual(callOrder, ['retrieve', 'generate']);
  assert.equal(capturedMaxTokens, 4096);
  assert.equal(liveRes.evaluation.status, 'draft');
  assert.equal(liveRes.provenance, 'hybrid');
  assert.equal(liveRes.validation_report.passed, true);
  assert.equal(persisted.length, 1);

  // Fallback on 429 must still pass 4-axis validation with zero English enum leaks
  const failingProviders = {
    modeSummary: () => ({
      ai_enabled: true,
      execution_mode: 'live',
      provider: 'openai_compatible',
      model: 'recursive/flint-v1.1:free',
      daily_limit: 50,
    }),
    async generateStructuredJson() {
      throw new AiProviderException('AI_PROVIDER_ERROR', 'OpenRouter returned HTTP 429', true);
    },
  } as unknown as AiProviderRegistry;

  const plannerFallback = new CurriculumPlannerService(
    makeFakeDatabase(),
    fakeRepo,
    fakeRetriever,
    new PceContentGeneratorService(failingProviders),
  );
  const fbRes = await plannerFallback.generateStage5ModuleEval(ctx.module.id);
  assert.equal(fbRes.validation_report.passed, true);
  assert.ok(fbRes.content.questions.length >= 2);
  assert.ok(fbRes.content.questions.some((q) => q.question_kind === 'mcq'));
  const check = validatePceOutput({
    stage: 'stage_5_module_eval',
    package_type: 'assessment',
    title: persisted[1]?.title ?? 'Đánh giá cuối Module',
    target_cefr: fbRes.content.target_cefr,
    stage5_content: fbRes.content,
    retrieved_items: bundle.retrieved.map((r) => r.entry),
  });
  assert.equal(check.passed, true, JSON.stringify(check.issues));
});

test('Approving Stage 5 transitions evaluation draft -> assigned; student submission scores MCQs; approving Stage 6 links final_report_package_id', async () => {
  const studentId = randomUUID();
  const otherStudentId = randomUUID();
  const teacherId = randomUUID();
  const enrollmentId = randomUUID();
  const frameworkId = randomUUID();
  const moduleId = randomUUID();
  const stage5PkgId = randomUUID();
  const stage6PkgId = randomUUID();
  const evaluationId = randomUUID();
  const nowIso = '2026-12-06T10:00:00.000Z';

  let evalStatus: 'draft' | 'assigned' | 'submitted' | 'graded' = 'draft';
  let stage5ReviewStatus: 'pending_review' | 'approved' | 'rejected' = 'pending_review';
  let stage5Version = 1;
  let stage6ReviewStatus: 'pending_review' | 'approved' | 'rejected' = 'pending_review';
  let stage6Version = 1;
  let linkedFinalReportPkgId: string | null = null;
  let storedAnswers: Record<string, unknown> = {};
  let storedSkillScores: Record<string, unknown> = {};
  let storedOverallScore: number | null = null;

  const stage5Content = makeStage5Content();

  const fakeSql: SqlClient = {
    async query<T extends object>(sql: string, values?: readonly unknown[]) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.includes('FROM learning_packages lp') && q.includes('WHERE lp.id = $1')) {
        const pkgId = String(values?.[0] ?? '');
        if (pkgId === stage5PkgId) {
          return {
            rows: [
              {
                id: stage5PkgId,
                student_id: studentId,
                enrollment_id: enrollmentId,
                framework_id: frameworkId,
                module_id: moduleId,
                lesson_id: null,
                booked_lesson_id: null,
                synced_assignment_id: null,
                stage: 'stage_5_module_eval',
                package_type: 'assessment',
                title: 'Đánh giá cuối Module 1',
                content_json: stage5Content as unknown as Record<string, unknown>,
                provenance: 'hybrid',
                validation_report_json: { passed: true },
                review_status: stage5ReviewStatus,
                reviewed_by: null,
                review_note: null,
                reviewed_at: null,
                version: stage5Version,
                created_at: nowIso,
                updated_at: nowIso,
                mentor_id: teacherId,
                lesson_teacher_id: null,
                enrollment_status: 'active',
              },
            ] as T[],
            rowCount: 1,
          };
        }
        if (pkgId === stage6PkgId) {
          return {
            rows: [
              {
                id: stage6PkgId,
                student_id: studentId,
                enrollment_id: enrollmentId,
                framework_id: frameworkId,
                module_id: null,
                lesson_id: null,
                booked_lesson_id: null,
                synced_assignment_id: null,
                stage: 'stage_6_final_report',
                package_type: 'competency_report',
                title: 'Báo cáo năng lực cuối chương trình',
                content_json: {},
                provenance: 'deterministic_fallback',
                validation_report_json: { passed: true },
                review_status: stage6ReviewStatus,
                reviewed_by: null,
                review_note: null,
                reviewed_at: null,
                version: stage6Version,
                created_at: nowIso,
                updated_at: nowIso,
                mentor_id: teacherId,
                lesson_teacher_id: null,
                enrollment_status: 'active',
              },
            ] as T[],
            rowCount: 1,
          };
        }
      }
      if (q.startsWith('UPDATE learning_packages') && q.includes("review_status = 'approved'")) {
        const pkgId = String(values?.[0] ?? '');
        if (pkgId === stage5PkgId) {
          stage5ReviewStatus = 'approved';
          stage5Version += 1;
        } else if (pkgId === stage6PkgId) {
          stage6ReviewStatus = 'approved';
          stage6Version += 1;
        }
        return { rows: [] as T[], rowCount: 1 };
      }
      if (q.startsWith('UPDATE pce_module_evaluations') && q.includes("SET status = 'assigned'")) {
        if (evalStatus === 'draft') evalStatus = 'assigned';
        return { rows: [] as T[], rowCount: 1 };
      }
      if (
        q.startsWith('UPDATE curriculum_frameworks') &&
        q.includes('SET final_report_package_id = $2')
      ) {
        linkedFinalReportPkgId = String(values?.[1] ?? '');
        return { rows: [] as T[], rowCount: 1 };
      }
      if (q.includes('FROM pce_module_evaluations ev') && q.includes('WHERE ev.id = $1')) {
        return {
          rows: [
            {
              id: evaluationId,
              framework_id: frameworkId,
              module_id: moduleId,
              enrollment_id: enrollmentId,
              student_id: studentId,
              package_id: stage5PkgId,
              status: evalStatus,
              student_answers_json: storedAnswers,
              skill_scores_json: storedSkillScores,
              overall_score: storedOverallScore,
              achieved_cefr: null,
              mastery_decision: null,
              adaptation_summary_json: {},
              next_module_id: null,
              teacher_feedback: null,
              graded_by: null,
              submitted_at: evalStatus === 'submitted' ? nowIso : null,
              graded_at: null,
              created_at: nowIso,
              updated_at: nowIso,
              mentor_id: teacherId,
              module_index: 1,
              module_title: 'Phản xạ họp nhóm công sở',
              module_target_cefr: 'B1',
              module_topics_json: ['work_meeting'],
              package_content_json: stage5Content as unknown as Record<string, unknown>,
            },
          ] as T[],
          rowCount: 1,
        };
      }
      if (q.startsWith('UPDATE pce_module_evaluations') && q.includes("status = 'submitted'")) {
        evalStatus = 'submitted';
        storedAnswers = JSON.parse(String(values?.[1] ?? '{}')) as Record<string, unknown>;
        storedSkillScores = JSON.parse(String(values?.[2] ?? '{}')) as Record<string, unknown>;
        storedOverallScore =
          values?.[3] !== null && values?.[3] !== undefined ? Number(values[3]) : null;
        return { rows: [] as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const repo = new PceRepository();
  const approval = new PceApprovalService(
    {
      query: fakeSql.query.bind(fakeSql),
      transaction: async <T>(fn: (tx: Transaction) => Promise<T>) => fn(fakeSql as Transaction),
    } as unknown as Database,
    new Clock(),
    repo,
    {} as CurriculumPlannerService,
  );

  // 1. Before approval, student cannot submit a draft evaluation -> 409 INVALID_STATE
  await assert.rejects(
    () =>
      approval.submitStudentModuleEvaluation(makeActor('student', studentId), evaluationId, {
        answers: { q1: 1, q2: 0 },
      }),
    (err: unknown) => err instanceof AppError && err.status === 409,
  );

  // 2. Teacher approves Stage 5 package -> evaluation transitions draft -> assigned!
  const approvedStage5 = await approval.reviewPackage(
    makeActor('teacher', teacherId),
    stage5PkgId,
    {
      action: 'approve',
      expected_version: 1,
    },
  );
  assert.equal(approvedStage5.package.review_status, 'approved');
  assert.equal(evalStatus, 'assigned');

  // 3. Another student gets 403 FORBIDDEN on submit
  await assert.rejects(
    () =>
      approval.submitStudentModuleEvaluation(makeActor('student', otherStudentId), evaluationId, {
        answers: { q1: 1, q2: 0 },
      }),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );

  // 4. Owning student submits answers (q1 right, q2 wrong -> 50% objective MCQ) -> submitted!
  const submitted = await approval.submitStudentModuleEvaluation(
    makeActor('student', studentId),
    evaluationId,
    { answers: { q1: 1, q2: 2, q3: 'Completed sprint tasks, awaiting QA sign-off.' } },
  );
  assert.equal(submitted.evaluation.status, 'submitted');
  assert.equal(submitted.objective_scoring.objective_score_pct, 50);
  assert.equal(submitted.objective_scoring.per_skill_objective_scores.reading, 100);
  assert.equal(submitted.objective_scoring.per_skill_objective_scores.listening, 0);

  // 5. Teacher approves Stage 6 report -> links curriculum_frameworks.final_report_package_id!
  const approvedStage6 = await approval.reviewPackage(
    makeActor('teacher', teacherId),
    stage6PkgId,
    {
      action: 'approve',
      expected_version: 1,
    },
  );
  assert.equal(approvedStage6.package.review_status, 'approved');
  assert.equal(linkedFinalReportPkgId, stage6PkgId);
});

test('Teacher grading Stage 5: advance drafts adapted Module N+1, reinforce holds CEFR with high scaffolding, and final module auto-drafts Stage 6 report', async () => {
  const { bundle } = makeVerifiedBankBundle();

  const runGradeScenario = async (scenario: {
    moduleIndex: number;
    totalModules: number;
    skillScores: { listening: number; speaking: number; reading: number; writing: number };
    overallScore: number;
  }) => {
    const ctx = makeModuleEvaluationContext({
      moduleIndex: scenario.moduleIndex,
      totalModules: scenario.totalModules,
    });
    const evaluationId = randomUUID();
    const stage5PkgId = randomUUID();
    const nowIso = '2026-12-06T12:00:00.000Z';

    const adaptedPersisted: AdaptedNextModulePersistInput[] = [];
    const stage6Persisted: Stage6PersistInput[] = [];
    let gradedRow: PceModuleEvaluationRow | null = null;
    let stage6PkgRow: Record<string, unknown> | null = null;

    const fakeRetriever = {
      retrieveForObjective: async () => bundle,
    } as unknown as LearningMaterialRetrieverService;

    const fakeRepo = {
      loadModuleEvaluationContext: async () => ctx,
      loadLearnerEvidence: async () => makeEvidenceBundle(ctx.enrollment.student_id),
      loadEnrollmentStage6Context: async (): Promise<EnrollmentStage6Context> => ({
        enrollment: ctx.enrollment,
        framework: ctx.framework,
        modules: ctx.framework_modules,
        evaluations: gradedRow ? [gradedRow] : [],
        completed_lessons_count: 8,
        recently_used_content_ids: [],
      }),
      findEvaluationWithContext: async () => ({
        evaluation: {
          id: evaluationId,
          framework_id: ctx.framework.id,
          module_id: ctx.module.id,
          enrollment_id: ctx.enrollment.id,
          student_id: ctx.enrollment.student_id,
          package_id: stage5PkgId,
          status: 'submitted' as const,
          student_answers_json: { q1: 1, q2: 2 },
          skill_scores_json: { reading: 100, listening: 0 },
          overall_score: 50,
          achieved_cefr: null,
          mastery_decision: null,
          adaptation_summary_json: {},
          next_module_id: null,
          teacher_feedback: null,
          graded_by: null,
          submitted_at: nowIso,
          graded_at: null,
          created_at: nowIso,
          updated_at: nowIso,
        },
        mentor_id: ctx.enrollment.mentor_id,
        module_index: ctx.module.module_index,
        module_title: ctx.module.title,
        module_target_cefr: ctx.module.target_cefr,
        module_topics_json: ctx.module.topics_json,
        package_content_json: makeStage5Content() as unknown as Record<string, unknown>,
      }),
      gradeModuleEvaluation: async (
        _tx: SqlClient,
        _evalId: string,
        teacherId: string,
        input: {
          skillScores: Record<string, number>;
          overallScore: number;
          achievedCefr: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
          masteryDecision: 'advance' | 'reinforce' | 'accelerate';
          adaptationSummary: Record<string, unknown>;
          teacherFeedback: string | null;
        },
      ) => {
        gradedRow = {
          id: evaluationId,
          framework_id: ctx.framework.id,
          module_id: ctx.module.id,
          enrollment_id: ctx.enrollment.id,
          student_id: ctx.enrollment.student_id,
          package_id: stage5PkgId,
          status: 'graded',
          student_answers_json: { q1: 1, q2: 2 },
          skill_scores_json: input.skillScores,
          overall_score: input.overallScore,
          achieved_cefr: input.achievedCefr,
          mastery_decision: input.masteryDecision,
          adaptation_summary_json: input.adaptationSummary,
          next_module_id: null,
          teacher_feedback: input.teacherFeedback,
          graded_by: teacherId,
          submitted_at: nowIso,
          graded_at: nowIso,
          created_at: nowIso,
          updated_at: nowIso,
        };
        return gradedRow;
      },
      upsertAdaptedNextModule: async (_tx: SqlClient, input: AdaptedNextModulePersistInput) => {
        adaptedPersisted.push(input);
        const nextModId = randomUUID();
        if (gradedRow) gradedRow.next_module_id = nextModId;
        const modRow: CurriculumModuleRow = {
          id: nextModId,
          framework_id: input.frameworkId,
          module_index: input.moduleDraft.module_index,
          title: input.moduleDraft.title,
          target_cefr: input.moduleDraft.target_cefr,
          learning_objectives_json: input.moduleDraft.learning_objectives,
          topics_json: input.moduleDraft.topics,
          status: 'pending_review',
          synced_plan_id: null,
          approved_by: null,
          approved_at: null,
          version: 1,
          adapted_from_evaluation_id: input.evaluationId,
          adaptation_notes: input.adaptationNotes,
          created_at: nowIso,
          updated_at: nowIso,
        };
        return { module: modRow, lessonIds: ['l1', 'l2', 'l3'], packageIds: ['p1', 'p2'] };
      },
      upsertStage6CompetencyReport: async (_tx: SqlClient, input: Stage6PersistInput) => {
        stage6Persisted.push(input);
        const pkgId = randomUUID();
        stage6PkgRow = {
          id: pkgId,
          student_id: input.studentId,
          enrollment_id: input.enrollmentId,
          framework_id: input.frameworkId,
          module_id: null,
          lesson_id: null,
          booked_lesson_id: null,
          synced_assignment_id: null,
          stage: 'stage_6_final_report',
          package_type: 'competency_report',
          title: input.title,
          content_json: input.content as unknown as Record<string, unknown>,
          provenance: input.provenance,
          validation_report_json: input.validationReport as unknown as Record<string, unknown>,
          review_status: 'pending_review',
          reviewed_by: null,
          review_note: null,
          reviewed_at: null,
          version: 1,
          created_at: nowIso,
          updated_at: nowIso,
        };
        return { packageId: pkgId };
      },
      findPackageById: async () => stage6PkgRow,
      listLessonsByModuleIds: async () => new Map(),
      listPackageItemsByPackageIds: async () => new Map(),
    } as unknown as PceRepository;

    const planner = new CurriculumPlannerService(
      makeFakeDatabase(),
      fakeRepo,
      fakeRetriever,
      new PceContentGeneratorService(undefined),
    );
    const approval = new PceApprovalService(makeFakeDatabase(), new Clock(), fakeRepo, planner);

    const result = await approval.gradeTeacherModuleEvaluation(
      makeActor('teacher', ctx.enrollment.mentor_id),
      evaluationId,
      {
        skill_scores: scenario.skillScores,
        overall_score: scenario.overallScore,
        teacher_feedback: 'Đã hoàn thành tốt mục tiêu chặng học.',
      },
    );

    return { result, adaptedPersisted, stage6Persisted };
  };

  // Case A: advance (76/100 on Module 1 of 3) -> drafts adapted Module 2 at B2 (moderate scaffolding)
  const adv = await runGradeScenario({
    moduleIndex: 1,
    totalModules: 3,
    skillScores: { listening: 74, speaking: 78, reading: 80, writing: 72 },
    overallScore: 76,
  });
  assert.equal(adv.result.evaluation.status, 'graded');
  assert.equal(adv.result.adaptation.mastery_decision, 'advance');
  assert.ok(adv.result.next_module);
  assert.equal(adv.result.next_module.module_index, 2);
  assert.equal(adv.result.next_module.target_cefr, 'B2');
  assert.equal(adv.result.next_module.status, 'pending_review');
  assert.equal(adv.result.next_module.adapted_from_evaluation_id, adv.result.evaluation.id);
  assert.equal(adv.result.final_report_package, null);

  // Case B: reinforce (50/100 on Module 1 of 3) -> holds CEFR at B1 with high scaffolding!
  const rein = await runGradeScenario({
    moduleIndex: 1,
    totalModules: 3,
    skillScores: { listening: 46, speaking: 52, reading: 54, writing: 48 },
    overallScore: 50,
  });
  assert.equal(rein.result.adaptation.mastery_decision, 'reinforce');
  assert.equal(rein.result.adaptation.recommended_scaffolding, 'high');
  assert.equal(rein.result.adaptation.recommended_next_cefr, 'B1');
  assert.ok(rein.result.next_module);
  assert.equal(rein.result.next_module.target_cefr, 'B1');
  assert.equal(rein.adaptedPersisted[0]?.moduleDraft.scaffolding_level, 'high');

  // Case C: final module (Module 3 of 3) -> auto-drafts Stage 6 Competency Report (pending_review)!
  const fin = await runGradeScenario({
    moduleIndex: 3,
    totalModules: 3,
    skillScores: { listening: 82, speaking: 80, reading: 84, writing: 76 },
    overallScore: 81,
  });
  assert.equal(fin.result.next_module, null);
  assert.ok(fin.result.final_report_package);
  assert.equal(fin.result.final_report_package.stage, 'stage_6_final_report');
  assert.equal(fin.result.final_report_package.review_status, 'pending_review');
  assert.equal(fin.stage6Persisted.length, 1);
  assert.equal(fin.stage6Persisted[0]?.validationReport.passed, true);
});

test('Student competency report RBAC hides draft evaluations & pending_review Stage 6 report, and startContinuationFramework is idempotent', async () => {
  const studentId = randomUUID();
  const enrollmentId = randomUUID();
  const frameworkId = randomUUID();
  const reportPkgId = randomUUID();
  const nowIso = '2026-12-06T14:00:00.000Z';

  const approvedReportContent: Stage6CompetencyReportContent = {
    summary: 'Hoàn thành 2 chặng (8 buổi), trình độ B1 → B2, nổi bật ở Nghe (+24 điểm).',
    entry_cefr: 'B1',
    exit_cefr: 'B2',
    cefr_gain_steps: 1,
    entry_skill_scores: { listening: 52, speaking: 54, reading: 58, writing: 50 },
    exit_skill_scores: { listening: 76, speaking: 74, reading: 78, writing: 70 },
    skill_deltas: {
      listening: { entry: 52, exit: 76, delta: 24 },
      speaking: { entry: 54, exit: 74, delta: 20 },
      reading: { entry: 58, exit: 78, delta: 20 },
      writing: { entry: 50, exit: 70, delta: 20 },
    },
    completed_modules_count: 2,
    total_lessons_completed: 8,
    key_achievements: ['Nâng trình độ từ B1 lên B2 (+1 bậc CEFR)'],
    remaining_focus: ['Củng cố Viết (70/100)'],
    continuation_roadmap: {
      next_target_cefr: 'C1',
      recommended_weeks: 12,
      recommended_track_title: 'Tiếng Anh công việc B2 → C1',
      focus_skills: ['writing', 'speaking'],
      next_milestones: [
        {
          module_index: 1,
          title: 'Viết báo cáo điều hành C1',
          target_cefr: 'C1',
          focus_skills: ['writing', 'speaking'],
          estimated_lessons: 4,
        },
        {
          module_index: 2,
          title: 'Thuyết trình và phản biện chiến lược C1',
          target_cefr: 'C1',
          focus_skills: ['speaking', 'listening'],
          estimated_lessons: 4,
        },
      ],
    },
  };

  let createdContinuationId: string | null = null;
  let frameworkInsertCount = 0;

  const evalRows = [
    {
      id: randomUUID(),
      framework_id: frameworkId,
      module_id: randomUUID(),
      enrollment_id: enrollmentId,
      student_id: studentId,
      package_id: randomUUID(),
      status: 'draft',
      student_answers_json: {},
      skill_scores_json: {},
      overall_score: null,
      achieved_cefr: null,
      mastery_decision: null,
      adaptation_summary_json: {},
      next_module_id: null,
      teacher_feedback: null,
      graded_by: null,
      submitted_at: null,
      graded_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: randomUUID(),
      framework_id: frameworkId,
      module_id: randomUUID(),
      enrollment_id: enrollmentId,
      student_id: studentId,
      package_id: randomUUID(),
      status: 'assigned',
      student_answers_json: {},
      skill_scores_json: {},
      overall_score: null,
      achieved_cefr: null,
      mastery_decision: null,
      adaptation_summary_json: {},
      next_module_id: null,
      teacher_feedback: null,
      graded_by: null,
      submitted_at: null,
      graded_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];

  let reportReviewStatus: 'pending_review' | 'approved' = 'pending_review';

  const fakeSql: SqlClient = {
    async query<T extends object>(sql: string, values?: readonly unknown[]) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.includes('FROM curriculum_frameworks') && q.includes('WHERE id = $1')) {
        const fwId = String(values?.[0] ?? '');
        if (fwId === createdContinuationId) {
          return {
            rows: [
              {
                id: createdContinuationId,
                student_id: studentId,
                enrollment_id: null,
                source_assessment_id: null,
                assessment_mode: 'full',
                status: 'draft_preview',
                entry_cefr: 'B2',
                target_cefr: 'C1',
                learner_profile_json: {},
                roadmap_json: {},
                validation_report_json: { passed: true },
                provenance: 'deterministic_fallback',
                approved_by: null,
                approved_at: null,
                version: 1,
                final_report_package_id: null,
                continuation_framework_id: null,
                created_at: nowIso,
                updated_at: nowIso,
              },
            ] as T[],
            rowCount: 1,
          };
        }
        return {
          rows: [
            {
              id: frameworkId,
              student_id: studentId,
              enrollment_id: enrollmentId,
              source_assessment_id: studentId,
              assessment_mode: 'full',
              status: 'active',
              entry_cefr: 'B1',
              target_cefr: 'B2',
              learner_profile_json: {},
              roadmap_json: {},
              validation_report_json: { passed: true },
              provenance: 'deterministic_fallback',
              approved_by: null,
              approved_at: null,
              version: 2,
              final_report_package_id: reportReviewStatus === 'approved' ? reportPkgId : null,
              continuation_framework_id: createdContinuationId,
              created_at: nowIso,
              updated_at: nowIso,
            },
          ] as T[],
          rowCount: 1,
        };
      }
      if (q.includes('FROM curriculum_frameworks') && q.includes('WHERE student_id = $1')) {
        return {
          rows: [
            {
              id: frameworkId,
              student_id: studentId,
              enrollment_id: enrollmentId,
              source_assessment_id: studentId,
              assessment_mode: 'full',
              status: 'active',
              entry_cefr: 'B1',
              target_cefr: 'B2',
              learner_profile_json: {},
              roadmap_json: {},
              validation_report_json: { passed: true },
              provenance: 'deterministic_fallback',
              approved_by: null,
              approved_at: null,
              version: 2,
              final_report_package_id: reportReviewStatus === 'approved' ? reportPkgId : null,
              continuation_framework_id: createdContinuationId,
              created_at: nowIso,
              updated_at: nowIso,
            },
          ] as T[],
          rowCount: 1,
        };
      }
      if (q.includes('FROM pce_module_evaluations')) {
        const studentOnly = values?.[1] === true;
        const rows = studentOnly ? evalRows.filter((e) => e.status !== 'draft') : evalRows;
        return { rows: rows as T[], rowCount: rows.length };
      }
      if (q.includes('FROM learning_packages') && q.includes("stage = 'stage_6_final_report'")) {
        const studentOnly = values?.includes(true);
        if (studentOnly && reportReviewStatus !== 'approved') {
          return { rows: [] as T[], rowCount: 0 };
        }
        return {
          rows: [
            {
              id: reportPkgId,
              student_id: studentId,
              enrollment_id: enrollmentId,
              framework_id: frameworkId,
              module_id: null,
              lesson_id: null,
              booked_lesson_id: null,
              synced_assignment_id: null,
              stage: 'stage_6_final_report',
              package_type: 'competency_report',
              title: 'Báo cáo năng lực B1 → B2',
              content_json: approvedReportContent as unknown as Record<string, unknown>,
              provenance: 'deterministic_fallback',
              validation_report_json: { passed: true },
              review_status: reportReviewStatus,
              reviewed_by: null,
              review_note: null,
              reviewed_at: reportReviewStatus === 'approved' ? nowIso : null,
              version: 1,
              created_at: nowIso,
              updated_at: nowIso,
            },
          ] as T[],
          rowCount: 1,
        };
      }
      if (q.includes('FROM learning_packages lp') && q.includes('WHERE lp.id = $1')) {
        return {
          rows: [
            {
              id: reportPkgId,
              student_id: studentId,
              enrollment_id: enrollmentId,
              framework_id: frameworkId,
              module_id: null,
              lesson_id: null,
              booked_lesson_id: null,
              synced_assignment_id: null,
              stage: 'stage_6_final_report',
              package_type: 'competency_report',
              title: 'Báo cáo năng lực B1 → B2',
              content_json: approvedReportContent as unknown as Record<string, unknown>,
              provenance: 'deterministic_fallback',
              validation_report_json: { passed: true },
              review_status: reportReviewStatus,
              reviewed_by: null,
              review_note: null,
              reviewed_at: reportReviewStatus === 'approved' ? nowIso : null,
              version: 1,
              created_at: nowIso,
              updated_at: nowIso,
            },
          ] as T[],
          rowCount: 1,
        };
      }
      if (q.startsWith('INSERT INTO curriculum_frameworks')) {
        frameworkInsertCount += 1;
        createdContinuationId = String(values?.[0] ?? randomUUID());
        return { rows: [] as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const repo = new PceRepository();
  const approval = new PceApprovalService(
    {
      query: fakeSql.query.bind(fakeSql),
      transaction: async <T>(fn: (tx: Transaction) => Promise<T>) => fn(fakeSql as Transaction),
    } as unknown as Database,
    new Clock(),
    repo,
    {} as CurriculumPlannerService,
  );

  // 1. Before Stage 6 approval: student sees ONLY 'assigned' eval (not 'draft') and competency_report === null!
  const beforeApprove = await approval.getCompetencyReportView(makeActor('student', studentId));
  assert.equal(beforeApprove.evaluations.length, 1);
  assert.equal(beforeApprove.evaluations[0]?.status, 'assigned');
  assert.equal(beforeApprove.active_evaluation?.status, 'assigned');
  assert.equal(beforeApprove.competency_report, null);

  // 2. After Stage 6 approval: student sees approved competency_report & starts continuation idempotently!
  reportReviewStatus = 'approved';
  const afterApprove = await approval.getCompetencyReportView(makeActor('student', studentId));
  assert.equal(afterApprove.competency_report?.id, reportPkgId);

  const firstStart = await approval.startStudentContinuation(makeActor('student', studentId), {
    report_package_id: reportPkgId,
  });
  assert.equal(frameworkInsertCount, 1);
  assert.equal(firstStart.framework.status, 'draft_preview');
  assert.equal(firstStart.framework.entry_cefr, 'B2');
  assert.equal(firstStart.framework.target_cefr, 'C1');

  const secondStart = await approval.startStudentContinuation(makeActor('student', studentId), {
    report_package_id: reportPkgId,
  });
  assert.equal(frameworkInsertCount, 1, 'Continuation framework creation MUST be idempotent');
  assert.equal(secondStart.continuation_framework_id, firstStart.continuation_framework_id);
});

test('KnowledgeGraphRepository.loadSignals incorporates graded pce_module_evaluations scores and adaptation topics into Knowledge Graph', async () => {
  const enrollmentId = randomUUID();
  const studentId = randomUUID();
  const mentorId = randomUUID();

  const fakeSql: SqlClient = {
    async query<T extends object>(sql: string) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.includes('FROM rubric_definitions')) {
        return {
          rows: [
            {
              version: 'general-comm-v1',
              title: 'General Communication v1',
              scale_min: 0,
              scale_max: 100,
              unit_label: 'điểm',
            },
          ] as T[],
          rowCount: 1,
        };
      }
      if (q.includes('FROM pce_module_evaluations')) {
        return {
          rows: [
            {
              id: randomUUID(),
              skill_scores_json: { listening: 82, speaking: 78, reading: 86, writing: 54 },
              adaptation_summary_json: {
                weak_remaining_topics: ['Executive summary cohesion'],
                mastered_topics: ['Passive voice in status reports'],
              },
              achieved_cefr: 'B2',
              graded_at: new Date('2026-12-06T12:00:00Z'),
              module_index: 2,
              module_title: 'Báo cáo & điều phối họp B2',
            },
          ] as T[],
          rowCount: 1,
        };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const kgRepo = new KnowledgeGraphRepository();
  const signals = await kgRepo.loadSignals(fakeSql, {
    id: enrollmentId,
    student_id: studentId,
    mentor_id: mentorId,
    course_title_snapshot: 'Business Communication 1-1',
    course_code: 'BIZ-101',
    target_description: 'B2 Workplace',
    learner_label: 'Minh',
  });

  const listening = signals.skill_scores.find((s) => s.skill === 'listening');
  const writing = signals.skill_scores.find((s) => s.skill === 'writing');
  assert.equal(listening?.score, 82);
  assert.equal(writing?.score, 54);
  assert.ok(
    signals.criterion_scores.some(
      (c) => c.task_code === 'pce_module_eval' && c.title === 'Executive summary cohesion',
    ),
  );

  const graph = buildLearnerKnowledgeGraph(signals, new Date('2026-12-06T15:00:00Z'));
  const listeningNode = graph.nodes.find((n) => n.id === 'skill:listening');
  const writingNode = graph.nodes.find((n) => n.id === 'skill:writing');
  assert.equal(listeningNode?.mastery_state, 'mastered');
  assert.equal(writingNode?.mastery_state, 'weak');
});

test('Regression #1: regenerating adapted Module N>=2 updates target module by id, preserves adaptation metadata, restores status on failure, and approve notification uses actual module_index', async () => {
  const studentId = randomUUID();
  const teacherId = randomUUID();
  const enrollmentId = randomUUID();
  const frameworkId = randomUUID();
  const eval1Id = randomUUID();
  const module1Id = randomUUID();
  const module2Id = randomUUID();
  const nowIso = '2026-12-06T16:00:00.000Z';

  const module2Row: CurriculumModuleRow = {
    id: module2Id,
    framework_id: frameworkId,
    module_index: 2,
    title: 'Củng cố Nghe & Viết B1',
    target_cefr: 'B1',
    learning_objectives_json: ['Nắm ý chính hội thoại công sở'],
    topics_json: ['work_meeting', 'email_clarity'],
    status: 'pending_review',
    synced_plan_id: null,
    approved_by: null,
    approved_at: null,
    version: 1,
    adapted_from_evaluation_id: eval1Id,
    adaptation_notes: 'Củng cố Nghe & Viết B1 sau đánh giá Module 1.',
    created_at: nowIso,
    updated_at: nowIso,
  };

  const fwRow: CurriculumFrameworkRow = {
    id: frameworkId,
    student_id: studentId,
    enrollment_id: enrollmentId,
    source_assessment_id: studentId,
    assessment_mode: 'full',
    status: 'active',
    entry_cefr: 'B1',
    target_cefr: 'B2',
    learner_profile_json: {},
    roadmap_json: {
      module_outlines: [
        {
          module_index: 1,
          title: 'Nền tảng hội thoại',
          target_cefr: 'B1',
          learning_objectives: ['Nghe ý chính'],
          topics: ['work_meeting'],
          focus_skills: ['listening', 'speaking'],
          estimated_lessons: 4,
        },
        {
          module_index: 2,
          title: 'Nghe & viết báo cáo',
          target_cefr: 'B2',
          learning_objectives: ['Viết email chốt việc rõ ràng'],
          topics: ['work_email', 'email_clarity'],
          focus_skills: ['listening', 'writing'],
          estimated_lessons: 4,
        },
      ],
    },
    validation_report_json: { passed: true },
    provenance: 'deterministic_fallback',
    approved_by: teacherId,
    approved_at: nowIso,
    version: 1,
    final_report_package_id: null,
    continuation_framework_id: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const savedStage2Inputs: Stage2PersistInput[] = [];
  const executedSqls: Array<{ sql: string; params: unknown[] }> = [];

  const fakeRepoImpl = new PceRepository();
  const realDbQuery: SqlClient['query'] = async <T extends object>(
    sql: string,
    params: unknown[] = [],
  ) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    executedSqls.push({ sql: q, params });
    if (q.startsWith('UPDATE curriculum_modules SET status = $2') && params[0] === module2Id) {
      module2Row.status = params[1] as CurriculumModuleRow['status'];
      module2Row.version += 1;
      return { rows: [] as T[], rowCount: 1 };
    }
    if (q.startsWith('UPDATE curriculum_modules SET status =') && params[0] === module2Id) {
      module2Row.status = 'generating';
      module2Row.version += 1;
      return { rows: [] as T[], rowCount: 1 };
    }
    if (
      q.startsWith('UPDATE curriculum_modules SET title = $3') &&
      params[0] === module2Id &&
      params[1] === frameworkId
    ) {
      module2Row.title = String(params[2]);
      module2Row.target_cefr = params[3] as CurriculumModuleRow['target_cefr'];
      module2Row.status = 'pending_review';
      module2Row.version += 1;
      return { rows: [{ id: module2Id }] as T[], rowCount: 1 };
    }
    if (q.includes('SELECT COALESCE(MAX(revision), 0) AS max_rev FROM learning_plans')) {
      return { rows: [{ max_rev: 1 }] as T[], rowCount: 1 };
    }
    if (q.includes('INSERT INTO curriculum_modules')) {
      throw new Error(
        `Unexpected INSERT INTO curriculum_modules when regenerating existing moduleId ${module2Id}`,
      );
    }
    return { rows: [] as T[], rowCount: 0 };
  };

  const fakeDb = {
    query: realDbQuery,
    transaction: async <T>(fn: (tx: Transaction) => Promise<T>) =>
      fn({ query: realDbQuery } as unknown as Transaction),
  } as unknown as Database;

  const fakeRepo = {
    loadLearnerEvidence: async () => makeEvidenceBundle(studentId),
    findFrameworkByEnrollment: async () => fwRow,
    findLatestUnboundDraftFrameworkForStudent: async () => null,
    findModuleWithContext: async () => ({
      module: { ...module2Row },
      framework_id: frameworkId,
      framework_status: fwRow.status,
      framework_entry_cefr: fwRow.entry_cefr,
      framework_target_cefr: fwRow.target_cefr,
      framework_learner_profile_json: fwRow.learner_profile_json,
      student_id: studentId,
      enrollment_id: enrollmentId,
      mentor_id: teacherId,
      course_title: 'Business Communication 1-1',
    }),
    saveStage2ModuleArtifacts: async (tx: SqlClient, input: Stage2PersistInput) => {
      savedStage2Inputs.push(input);
      return fakeRepoImpl.saveStage2ModuleArtifacts(tx, input);
    },
    listLessonsByModuleIds: async () => new Map(),
  } as unknown as PceRepository;

  const fakeRetriever = {
    async retrieveForObjective() {
      return {
        retrieved: [],
        missingSlots: [
          {
            skill: 'writing' as const,
            count: 1,
            target_cefr: 'B1' as const,
            suggested_topics: ['email_clarity'],
          },
        ],
        missingTotal: 1,
        requestedTotal: 1,
        provenanceHint: 'ai_only' as const,
        sourceContentIds: [],
      };
    },
  } as unknown as LearningMaterialRetrieverService;

  const planner = new CurriculumPlannerService(
    fakeDb,
    fakeRepo,
    fakeRetriever,
    new PceContentGeneratorService(undefined),
  );
  const approval = new PceApprovalService(fakeDb, new Clock(), fakeRepo, planner);

  // 1) Successful regeneration of adapted Module 2 updates Module 2 by id (never touching Module 1)
  const regenerated = await approval.reviewModule(makeActor('teacher', teacherId), module2Id, {
    action: 'regenerate',
    version: module2Row.version,
    review_note: 'Bổ sung bài nghe họp nhóm ngắn hơn',
  });
  assert.equal(regenerated.module.id, module2Id);
  assert.equal(regenerated.module.module_index, 2);
  assert.equal(regenerated.module.target_cefr, 'B1');
  assert.equal(regenerated.module.status, 'pending_review');
  assert.equal(regenerated.module.adapted_from_evaluation_id, eval1Id);
  assert.equal(
    regenerated.module.adaptation_notes,
    'Củng cố Nghe & Viết B1 sau đánh giá Module 1.',
  );
  assert.equal(savedStage2Inputs.length, 1);
  assert.equal(savedStage2Inputs[0]?.moduleId, module2Id);
  assert.equal(savedStage2Inputs[0]?.moduleDraft.module_index, 2);
  assert.equal(savedStage2Inputs[0]?.adaptedFromEvaluationId, eval1Id);
  assert.ok(
    !executedSqls.some(
      (entry) =>
        entry.sql.includes('DELETE FROM curriculum_lessons') && entry.params[0] === module1Id,
    ),
    'Module 1 lessons must NEVER be touched when regenerating Module 2',
  );

  // 2) If regeneration throws, Module 2 status MUST be restored from 'generating' back to 'pending_review'
  const failingRetriever = {
    async retrieveForObjective() {
      throw new Error('Transient retrieval outage');
    },
  } as unknown as LearningMaterialRetrieverService;
  const failingPlanner = new CurriculumPlannerService(
    fakeDb,
    fakeRepo,
    failingRetriever,
    new PceContentGeneratorService(undefined),
  );
  const failingApproval = new PceApprovalService(fakeDb, new Clock(), fakeRepo, failingPlanner);

  await assert.rejects(
    () =>
      failingApproval.reviewModule(makeActor('teacher', teacherId), module2Id, {
        action: 'regenerate',
        version: module2Row.version,
      }),
    /Transient retrieval outage/,
  );
  assert.equal(
    module2Row.status,
    'pending_review',
    'Failed regeneration MUST restore prior pending_review status instead of stranding in generating',
  );

  // 3) Approving Module 2 sends notification referencing Module 2 (not hardcoded Module 1)
  executedSqls.length = 0;
  await approval.reviewModule(makeActor('teacher', teacherId), module2Id, {
    action: 'approve',
    version: module2Row.version,
  });
  const notifInsert = executedSqls.find((e) => e.sql.includes('INSERT INTO notifications'));
  assert.ok(notifInsert, 'Approval should deliver student notification');
  assert.ok(
    notifInsert.params.some((p) => typeof p === 'string' && p.includes('Module 2')),
    `Expected Module 2 notification title, got params: ${JSON.stringify(notifInsert.params)}`,
  );
  assert.ok(
    !notifInsert.params.some((p) => typeof p === 'string' && p.includes('Module 1')),
    'Approval notification for Module 2 must NOT hardcode Module 1',
  );
});

test('Regression #2: triggerStage2Module1 selects unbound continuation draft without hijacking Enrollment 1 framework, and bindFrameworkToEnrollment rejects cross-enrollment hijack', async () => {
  const studentId = randomUUID();
  const enr1Id = randomUUID();
  const enr2Id = randomUUID();
  const enr3Id = randomUUID();
  const fw1Id = randomUUID();
  const fw2Id = randomUUID();
  const fw3Id = randomUUID();
  const nowIso = '2026-12-06T16:30:00.000Z';

  const fw1Active: CurriculumFrameworkRow = {
    id: fw1Id,
    student_id: studentId,
    enrollment_id: enr1Id,
    source_assessment_id: studentId,
    assessment_mode: 'full',
    status: 'active',
    entry_cefr: 'B1',
    target_cefr: 'B2',
    learner_profile_json: {},
    roadmap_json: { module_outlines: [] },
    validation_report_json: { passed: true },
    provenance: 'deterministic_fallback',
    approved_by: randomUUID(),
    approved_at: nowIso,
    version: 2,
    final_report_package_id: randomUUID(),
    continuation_framework_id: fw2Id,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const fw2Continuation: CurriculumFrameworkRow = {
    id: fw2Id,
    student_id: studentId,
    enrollment_id: null,
    source_assessment_id: null,
    assessment_mode: 'full',
    status: 'draft_preview',
    entry_cefr: 'B2',
    target_cefr: 'C1',
    learner_profile_json: {},
    roadmap_json: {
      module_outlines: [
        {
          module_index: 1,
          title: 'Viết báo cáo điều hành C1',
          target_cefr: 'C1',
          learning_objectives: ['Viết tổng hợp ngắn gọn chuẩn C1'],
          topics: ['executive_summary'],
          focus_skills: ['writing', 'speaking'],
          estimated_lessons: 4,
        },
      ],
    },
    validation_report_json: { passed: true },
    provenance: 'deterministic_fallback',
    approved_by: null,
    approved_at: null,
    version: 1,
    final_report_package_id: null,
    continuation_framework_id: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const boundCalls: Array<{ frameworkId: string; enrollmentId: string }> = [];
  const stage1Bootstraps: Stage1PersistInput[] = [];
  let unboundDraft: CurriculumFrameworkRow | null = fw2Continuation;
  const frameworksById = new Map<string, CurriculumFrameworkRow>([
    [fw1Id, fw1Active],
    [fw2Id, fw2Continuation],
  ]);

  const fakeRepo = {
    loadLearnerEvidence: async () => makeEvidenceBundle(studentId),
    findFrameworkByEnrollment: async (_sql: SqlClient, enrId: string) =>
      enrId === enr1Id ? fw1Active : null,
    findLatestFrameworkForStudent: async () => fw1Active, // Would hijack fw1 if mistakenly called!
    findLatestUnboundDraftFrameworkForStudent: async () => unboundDraft,
    findFrameworkById: async (_sql: SqlClient, id: string) => frameworksById.get(id) ?? null,
    upsertStage1Framework: async (_tx: SqlClient, input: Stage1PersistInput) => {
      stage1Bootstraps.push(input);
      const created: CurriculumFrameworkRow = {
        ...fw2Continuation,
        id: fw3Id,
        enrollment_id: null,
        status: 'draft_preview',
        roadmap_json: input.roadmap as unknown as Record<string, unknown>,
      };
      frameworksById.set(fw3Id, created);
      unboundDraft = created;
      return { frameworkId: fw3Id, moduleIds: [randomUUID()], packageId: randomUUID() };
    },
    updateSessionAiProfileSummary: async () => undefined,
    bindFrameworkToEnrollment: async (
      _tx: SqlClient,
      frameworkId: string,
      enrollmentId: string,
    ) => {
      boundCalls.push({ frameworkId, enrollmentId });
      const fw = frameworksById.get(frameworkId);
      if (fw) {
        fw.enrollment_id = enrollmentId;
        fw.status = 'pending_review';
      }
      if (unboundDraft?.id === frameworkId) {
        unboundDraft = null;
      }
    },
    saveStage2ModuleArtifacts: async () => ({
      moduleId: randomUUID(),
      lessonIds: [randomUUID()],
      packageIds: [randomUUID()],
    }),
  } as unknown as PceRepository;

  const fakeRetriever = {
    async retrieveForObjective() {
      return {
        retrieved: [],
        missingSlots: [],
        missingTotal: 0,
        requestedTotal: 1,
        provenanceHint: 'ai_only' as const,
        sourceContentIds: [],
      };
    },
  } as unknown as LearningMaterialRetrieverService;

  const planner = new CurriculumPlannerService(
    makeFakeDatabase(),
    fakeRepo,
    fakeRetriever,
    new PceContentGeneratorService(undefined),
  );

  // Case A: Enrolling in Enrollment 2 binds unbound continuation draft fw2, NEVER hijacking fw1!
  const res2 = await planner.triggerStage2Module1(enr2Id, studentId);
  assert.equal(res2.framework_id, fw2Id);
  assert.deepEqual(boundCalls, [{ frameworkId: fw2Id, enrollmentId: enr2Id }]);
  assert.equal(fw1Active.enrollment_id, enr1Id, 'Enrollment 1 framework must remain bound to enr1');

  // Case B: Enrolling in Enrollment 3 with no unbound draft bootstraps fresh fw3 instead of hijacking fw1/fw2!
  const res3 = await planner.triggerStage2Module1(enr3Id, studentId);
  assert.equal(res3.framework_id, fw3Id);
  assert.equal(stage1Bootstraps.length, 1);
  assert.deepEqual(boundCalls[1], { frameworkId: fw3Id, enrollmentId: enr3Id });
  assert.equal(fw1Active.enrollment_id, enr1Id);

  // Case C: SQL-level guard in PceRepository.bindFrameworkToEnrollment rejects hijack (0 updated rows -> 409)
  const repoImpl = new PceRepository();
  const capturedBindSql: string[] = [];
  const hijackSql: SqlClient = {
    async query<T extends object>(sql: string) {
      capturedBindSql.push(sql.replace(/\s+/g, ' ').trim());
      return { rows: [] as T[], rowCount: 0 };
    },
  };
  await assert.rejects(
    () => repoImpl.bindFrameworkToEnrollment(hijackSql, fw1Id, enr2Id),
    (err: unknown) => err instanceof AppError && err.status === 409 && err.code === 'INVALID_STATE',
  );
  assert.ok(
    capturedBindSql[0]?.includes('(enrollment_id IS NULL OR enrollment_id = $2)'),
    `bindFrameworkToEnrollment SQL must guard enrollment_id ownership; got: ${capturedBindSql[0]}`,
  );
});
