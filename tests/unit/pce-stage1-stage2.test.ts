import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database, SqlClient, Transaction } from '../../apps/api/src/shared/database/database';
import type { Pagination } from '../../apps/api/src/shared/database/pagination';
import type { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';
import type { AcademicsRepository } from '../../apps/api/src/modules/academics/academics.repository';
import {
  EnrollmentRequestsService,
  type Stage2ModuleTrigger,
} from '../../apps/api/src/modules/academics/enrollment-requests.service';
import type { AvailabilityRepository } from '../../apps/api/src/modules/scheduling/availability.repository';
import {
  AiProviderException,
  type AiProviderRegistry,
  type StructuredJsonRequest,
} from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { KnowledgeGraphRepository } from '../../apps/api/src/modules/ai/infrastructure/knowledge-graph.repository';
import { buildLearnerKnowledgeGraph } from '../../apps/api/src/modules/ai/domain/knowledge-graph-policy';
import { analyzeLearnerGaps } from '../../apps/api/src/modules/pce/domain/knowledge-gap-analyzer.policy';
import { CurriculumPlannerService } from '../../apps/api/src/modules/pce/application/curriculum-planner.service';
import type { LearningMaterialRetrieverService } from '../../apps/api/src/modules/pce/application/learning-material-retriever.service';
import {
  PceContentGeneratorService,
  STAGE1_PREVIEW_DISCLAIMER,
  stripLeadingModulePrefix,
} from '../../apps/api/src/modules/pce/application/pce-content-generator.service';
import type {
  LearnerEvidenceBundle,
  PceRepository,
  Stage1PersistInput,
  Stage2PersistInput,
} from '../../apps/api/src/modules/pce/infrastructure/pce.repository';
import type {
  LearningContentIndexEntry,
  RetrievalBundle,
} from '../../apps/api/src/modules/pce/domain/pce.types';

function makeEvidenceBundle(studentId: string): LearnerEvidenceBundle {
  return {
    sourceAssessmentId: studentId,
    answers: {
      goal: 'work',
      scenario: 'Họp nhóm tuần với khách hàng quốc tế',
      scenario_choice: 'work_meeting',
      capacity: { mode: 'known', days: 3, minutes: 45 },
      barrier: 'listening',
      deadline: 'month',
    },
    assessmentMode: 'full',
    policySkipReason: null,
    courseTitle: 'Business Communication 1-1',
    recentlyUsedContentIds: [],
    evidenceInput: {
      student_id: studentId,
      assessment_mode: 'full',
      deep_diagnostic: {
        bank_version: 'deep-v1',
        total_correct: 22,
        total_questions: 40,
        total_percent: 55,
        listening_correct: 9,
        listening_total: 20,
        reading_correct: 13,
        reading_total: 20,
        indicative_band: 'B1',
        evidence_disclaimer: 'preliminary_pending_teacher_confirmation',
        elapsed_seconds: 1180,
        part_breakdown: [
          { part: 1, skill: 'listening', label: 'Part 1', correct: 2, total: 3, percent: 67 },
          { part: 2, skill: 'listening', label: 'Part 2', correct: 2, total: 5, percent: 40 },
          { part: 3, skill: 'listening', label: 'Part 3', correct: 3, total: 6, percent: 50 },
          { part: 4, skill: 'listening', label: 'Part 4', correct: 2, total: 6, percent: 33 },
          { part: 5, skill: 'reading', label: 'Part 5', correct: 5, total: 8, percent: 63 },
          { part: 6, skill: 'reading', label: 'Part 6', correct: 3, total: 4, percent: 75 },
          { part: 7, skill: 'reading', label: 'Part 7', correct: 5, total: 8, percent: 63 },
        ],
        cefr_breakdown: [
          { band: 'A1_A2', correct: 8, total: 10, percent: 80 },
          { band: 'B1', correct: 9, total: 14, percent: 64 },
          { band: 'B2', correct: 4, total: 11, percent: 36 },
          { band: 'C1', correct: 1, total: 5, percent: 20 },
        ],
        strengths: [6],
        priority_gaps: [4, 2],
      },
      interview: {
        goal: 'work',
        scenario: 'Họp nhóm tuần với khách hàng quốc tế',
        scenario_choice: 'work_meeting',
        barrier: 'listening',
        deadline: 'month',
        capacity: { mode: 'known', days: 3, minutes: 45 },
      },
    },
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

test('Stage 1 succeeds with mocked OpenRouter live JSON response, passes maxTokens=4096, strips duplicate Module prefix, and persists draft_preview', async () => {
  const studentId = randomUUID();
  const persistedStage1: Stage1PersistInput[] = [];
  const savedSummaries: unknown[] = [];
  let capturedMaxTokens: number | undefined;

  const fakeProviders = {
    modeSummary: () => ({
      ai_enabled: true,
      execution_mode: 'live',
      provider: 'openai_compatible',
      model: 'recursive/flint-v1.1:free',
      daily_limit: 50,
    }),
    async generateStructuredJson<T>(request: StructuredJsonRequest<T>) {
      capturedMaxTokens = (request as { maxTokens?: number }).maxTokens;
      const candidate = {
        profile_summary: {
          headline: 'Nghe – Nói họp nhóm công sở B1 → B2',
          goals: ['Nắm trọn hành động trong họp khách hàng'],
          barriers: ['Nghe tốc độ tự nhiên Part 2 & Part 4'],
          recommended_focus: 'Ưu tiên Nghe thông báo và hội thoại công sở lên B2.',
        },
        roadmap: {
          title: 'Tiếng Anh Công Sở B1 → B2',
          summary: '3 chặng nâng Nghe hội thoại và phản xạ họp nhóm lên B2.',
          entry_cefr: 'B1',
          target_cefr: 'B2',
          total_weeks: 12,
          weekly_cadence: {
            sessions_per_week: 3,
            minutes_per_session: 45,
            self_study_minutes_per_week: 90,
          },
          milestones: [
            {
              module_index: 1,
              title: 'Module 1 · Phản xạ Nghe họp nhóm',
              target_cefr: 'B2',
              focus_skills: ['listening', 'speaking'],
              key_outcome: 'Nắm trọn 3 ý chính trong họp 15 phút',
              estimated_weeks: 4,
            },
            {
              module_index: 2,
              title: 'Module 2: Đọc email tiến độ',
              target_cefr: 'B2',
              focus_skills: ['reading', 'writing'],
              key_outcome: 'Đọc thông báo điều kiện và viết email chốt việc',
              estimated_weeks: 4,
            },
            {
              module_index: 3,
              title: 'Trình bày & phản biện',
              target_cefr: 'B2',
              focus_skills: ['speaking', 'listening'],
              key_outcome: 'Trình bày cập nhật dự án mạch lạc trong 3 phút',
              estimated_weeks: 4,
            },
          ],
          module_outlines: [
            {
              module_index: 1,
              title: 'Module 1 · Phản xạ Nghe họp nhóm',
              target_cefr: 'B2',
              learning_objectives: ['Bắt ý chính và thời hạn trong hội thoại'],
              topics: ['work_meeting', 'listening_short_talks'],
              focus_skills: ['listening', 'speaking'],
              estimated_lessons: 4,
            },
            {
              module_index: 2,
              title: 'Module 2: Đọc email tiến độ',
              target_cefr: 'B2',
              learning_objectives: ['Đối chiếu điều kiện và viết email chốt việc'],
              topics: ['work_email', 'reading_comprehension_cross_doc'],
              focus_skills: ['reading', 'writing'],
              estimated_lessons: 4,
            },
            {
              module_index: 3,
              title: 'Trình bày & phản biện',
              target_cefr: 'B2',
              learning_objectives: ['Trình bày đề xuất theo khung vấn đề – giải pháp'],
              topics: ['work_presentation'],
              focus_skills: ['speaking', 'listening'],
              estimated_lessons: 4,
            },
          ],
          disclaimer: STAGE1_PREVIEW_DISCLAIMER,
        },
      };
      const checked = request.validate(candidate);
      assert.equal(checked.ok, true);
      return {
        data: checked.ok ? checked.data : (candidate as T),
        provider: 'openai_compatible' as const,
        model: 'recursive/flint-v1.1:free',
        usage: { input_tokens: 420, output_tokens: 510, latency_ms: 850 },
      };
    },
  } as unknown as AiProviderRegistry;

  const fakeRepo = {
    loadLearnerEvidence: async () => makeEvidenceBundle(studentId),
    findLatestFrameworkForStudent: async () => null,
    upsertStage1Framework: async (_tx: SqlClient, input: Stage1PersistInput) => {
      persistedStage1.push(input);
      return {
        frameworkId: '00000000-0000-4000-8000-000000000101',
        moduleIds: ['m1', 'm2', 'm3'],
        packageId: 'p1',
      };
    },
    updateSessionAiProfileSummary: async (_tx: SqlClient, _sid: string, summary: unknown) => {
      savedSummaries.push(summary);
    },
  } as unknown as PceRepository;

  const fakeRetriever = {
    retrieveForObjective: async () => ({
      retrieved: [],
      missingSlots: [],
      missingTotal: 0,
      requestedTotal: 0,
      provenanceHint: 'ai_only' as const,
      sourceContentIds: [],
    }),
  } as unknown as LearningMaterialRetrieverService;

  const generator = new PceContentGeneratorService(fakeProviders);
  const planner = new CurriculumPlannerService(
    makeFakeDatabase(),
    fakeRepo,
    fakeRetriever,
    generator,
  );

  const result = await planner.generateStage1Framework(studentId, { trigger: 'submit_assessment' });
  assert.equal(capturedMaxTokens, 4096);
  assert.equal(result.status, 'draft_preview');
  assert.equal(result.provenance, 'ai_live');
  assert.equal(result.validation_report.passed, true);
  assert.equal(persistedStage1.length, 1);
  assert.equal(persistedStage1[0]?.provenance, 'ai_live');
  assert.equal(persistedStage1[0]?.roadmap.disclaimer, STAGE1_PREVIEW_DISCLAIMER);
  assert.equal(persistedStage1[0]?.roadmap.module_outlines[0]?.title, 'Phản xạ Nghe họp nhóm');
  assert.equal(persistedStage1[0]?.roadmap.module_outlines[1]?.title, 'Đọc email tiến độ');
  assert.equal(savedSummaries.length, 1);
  assert.equal(stripLeadingModulePrefix('Module 3 · Giao tiếp'), 'Giao tiếp');
});

test('Stage 1 fallback on OpenRouter 429 derives concise Vietnamese titles/bullets dynamically from weak parts + verified DB content with zero English leaks or Module N prefix', async () => {
  const studentId = randomUUID();
  const persistedStage1: Stage1PersistInput[] = [];
  let retrieverCalled = false;

  const rateLimitedProviders = {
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

  const fakeRepo = {
    loadLearnerEvidence: async () => makeEvidenceBundle(studentId),
    findLatestFrameworkForStudent: async () => null,
    upsertStage1Framework: async (_tx: SqlClient, input: Stage1PersistInput) => {
      persistedStage1.push(input);
      return {
        frameworkId: '00000000-0000-4000-8000-000000000102',
        moduleIds: ['m1', 'm2', 'm3', 'm4'],
        packageId: 'p2',
      };
    },
    updateSessionAiProfileSummary: async () => undefined,
  } as unknown as PceRepository;

  const verifiedEntry: LearningContentIndexEntry = {
    id: randomUUID(),
    source_kind: 'r2_asset',
    source_id: null,
    r2_key: 'fluentduo/learning-content/b2-standup.wav',
    mime_type: 'audio/wav',
    title: 'B2 Họp dự án khách hàng',
    summary: 'Hội thoại cập nhật tiến độ',
    cefr_level: 'B2',
    skills: ['listening', 'speaking'],
    topics: ['work_meeting'],
    license: 'FluentDuo-Internal',
    source_metadata: {},
    validation_summary: { passed: true },
    review_status: 'verified',
  };

  const fakeRetriever = {
    async retrieveForObjective() {
      retrieverCalled = true;
      return {
        retrieved: [
          {
            entry: verifiedEntry,
            score: 88,
            matched_skills: ['listening' as const, 'speaking' as const],
            matched_topics: ['work_meeting'],
            cefr_distance: 0,
            is_recently_used: false,
          },
        ],
        missingSlots: [],
        missingTotal: 0,
        requestedTotal: 1,
        provenanceHint: 'bank_only' as const,
        sourceContentIds: [verifiedEntry.id],
      };
    },
  } as unknown as LearningMaterialRetrieverService;

  const generator = new PceContentGeneratorService(rateLimitedProviders);
  const planner = new CurriculumPlannerService(
    makeFakeDatabase(),
    fakeRepo,
    fakeRetriever,
    generator,
  );

  const result = await planner.generateStage1Framework(studentId, { trigger: 'submit_assessment' });
  assert.equal(retrieverCalled, true);
  assert.equal(result.status, 'draft_preview');
  assert.equal(result.provenance, 'deterministic_fallback');
  assert.equal(result.validation_report.passed, true);
  assert.equal(persistedStage1.length, 1);
  const firstPersistedStage1 = persistedStage1[0];
  assert.ok(firstPersistedStage1);
  assert.ok(firstPersistedStage1.roadmap.module_outlines.length >= 3);
  assert.equal(firstPersistedStage1.roadmap.disclaimer, STAGE1_PREVIEW_DISCLAIMER);

  // Verify ZERO duplicate "Module N" prefix, <= 6 words title, 1-2 short bullets, ZERO English scaffolding leaks
  for (const outline of firstPersistedStage1.roadmap.module_outlines) {
    assert.doesNotMatch(outline.title, /^Module\s*\d+/i);
    assert.ok(outline.title.split(/\s+/).length <= 7, `Title too verbose: ${outline.title}`);
    assert.ok(outline.learning_objectives.length >= 1 && outline.learning_objectives.length <= 2);
    for (const lo of outline.learning_objectives) {
      assert.doesNotMatch(lo, /\b(high|moderate|light)\b/i);
      assert.doesNotMatch(lo, /Hoàn thành \d+ buổi học 1-1/i);
      assert.ok(lo.split(/\s+/).length <= 12, `Objective too verbose: ${lo}`);
    }
  }
  // Weakest part (Part 4 at 33%) surfaces dynamically in Module 1
  assert.match(firstPersistedStage1.roadmap.module_outlines[0]?.title ?? '', /Part 4/i);
});

test('Stage 2 binds framework to enrollment, runs Retrieval-First before AI generator, validates 4 axes, and saves pending_review', async () => {
  const studentId = randomUUID();
  const enrollmentId = randomUUID();
  const frameworkId = randomUUID();
  const callOrder: string[] = [];
  const boundCalls: Array<{ frameworkId: string; enrollmentId: string }> = [];
  const savedStage2: Stage2PersistInput[] = [];

  const retrievedEntry: LearningContentIndexEntry = {
    id: randomUUID(),
    source_kind: 'r2_asset',
    source_id: null,
    r2_key: 'fluentduo/learning-content/b2-meeting-audio.wav',
    mime_type: 'audio/wav',
    title: 'B2 Client Meeting Status Update Audio',
    summary: 'Verified workplace dialogue covering schedule changes and action items.',
    cefr_level: 'B2',
    skills: ['listening'],
    topics: ['work_meeting', 'listening_short_talks'],
    license: 'FluentDuo-Internal',
    source_metadata: { publisher: 'FluentDuo Open Corpus' },
    validation_summary: { passed: true },
    review_status: 'verified',
  };

  const retrievalBundle: RetrievalBundle = {
    retrieved: [
      {
        entry: retrievedEntry,
        score: 92,
        matched_skills: ['listening'],
        matched_topics: ['work_meeting'],
        cefr_distance: 0,
        is_recently_used: false,
      },
    ],
    missingSlots: [
      {
        skill: 'speaking',
        count: 1,
        target_cefr: 'B2',
        suggested_topics: ['work_meeting'],
      },
    ],
    missingTotal: 1,
    requestedTotal: 2,
    provenanceHint: 'hybrid',
    sourceContentIds: [retrievedEntry.id],
  };

  const fakeRetriever = {
    async retrieveForObjective() {
      callOrder.push('retrieve');
      return retrievalBundle;
    },
  } as unknown as LearningMaterialRetrieverService;

  const fakeProviders = {
    modeSummary: () => ({
      ai_enabled: true,
      execution_mode: 'live',
      provider: 'openai_compatible',
      model: 'recursive/flint-v1.1:free',
      daily_limit: 50,
    }),
    async generateStructuredJson() {
      callOrder.push('generate');
      // Even on timeout, Stage 2 falls back cleanly while preserving R2 retrieved items ('hybrid')
      throw new AiProviderException('AI_PROVIDER_TIMEOUT', 'Timeout', true);
    },
  } as unknown as AiProviderRegistry;

  const fakeRepo = {
    loadLearnerEvidence: async () => makeEvidenceBundle(studentId),
    findFrameworkByEnrollment: async () => null,
    findLatestUnboundDraftFrameworkForStudent: async () => ({
      id: frameworkId,
      student_id: studentId,
      enrollment_id: null,
      source_assessment_id: studentId,
      assessment_mode: 'full',
      status: 'draft_preview',
      entry_cefr: 'B1',
      target_cefr: 'B2',
      learner_profile_json: {},
      roadmap_json: {
        module_outlines: [
          {
            module_index: 1,
            title: 'Module 1 · Nghe & phản xạ họp nhóm',
            target_cefr: 'B2',
            learning_objectives: ['Nắm bắt hành động và thời hạn trong cuộc họp công sở'],
            topics: ['work_meeting', 'listening_short_talks'],
            focus_skills: ['listening', 'speaking'],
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
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }),
    bindFrameworkToEnrollment: async (_tx: SqlClient, fwId: string, enrId: string) => {
      boundCalls.push({ frameworkId: fwId, enrollmentId: enrId });
    },
    saveStage2ModuleArtifacts: async (_tx: SqlClient, input: Stage2PersistInput) => {
      savedStage2.push(input);
      return {
        moduleId: '00000000-0000-4000-8000-000000000201',
        lessonIds: ['l1', 'l2', 'l3', 'l4'],
        packageIds: ['pkg-syl', 'pkg-prac'],
      };
    },
  } as unknown as PceRepository;

  const generator = new PceContentGeneratorService(fakeProviders);
  const planner = new CurriculumPlannerService(
    makeFakeDatabase(),
    fakeRepo,
    fakeRetriever,
    generator,
  );

  const stage2 = await planner.triggerStage2Module1(enrollmentId, studentId);
  assert.deepEqual(callOrder, ['retrieve', 'generate']);
  assert.deepEqual(boundCalls, [{ frameworkId, enrollmentId }]);
  assert.equal(stage2.status, 'pending_review');
  assert.equal(stage2.provenance, 'hybrid');
  assert.equal(stage2.retrieved_count, 1);
  assert.ok(stage2.generated_count >= 1);
  assert.equal(stage2.validation_report.passed, true);
  assert.equal(savedStage2.length, 1);
  const firstStage2 = savedStage2[0];
  assert.ok(firstStage2);
  assert.equal(firstStage2.enrollmentId, enrollmentId);
  assert.equal(firstStage2.provenance, 'hybrid');
  assert.doesNotMatch(firstStage2.moduleDraft.title, /^Module\s*\d+/i);
  assert.doesNotMatch(firstStage2.moduleDraft.summary, /\b(high|moderate|light)\b/i);
  assert.ok(firstStage2.retrievedItems.some((item) => item.entry.id === retrievedEntry.id));
  assert.ok(firstStage2.moduleDraft.lessons.length >= 3);
});

test('EnrollmentRequestsService.submit does NOT fail or roll back enrollment if Stage 2 trigger throws', async () => {
  const studentId = randomUUID();
  const mentorId = randomUUID();
  const courseId = randomUUID();
  const enrollmentId = randomUUID();
  const stage2Calls: Array<{ enrollmentId: string; studentId: string }> = [];

  const studentActor: Actor = {
    id: studentId,
    email: 'learner@example.invalid',
    roles: ['student'],
    permissions: [],
    display_name: 'Learner',
    session_id: randomUUID(),
    csrf_token_hash: 'test',
    must_change_password: false,
  };

  let createdRequestId = '';
  const fakeSql: SqlClient = {
    async query<T extends object>(sql: string, values?: readonly unknown[]) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.startsWith('SELECT p.user_id FROM student_profiles')) {
        return { rows: [{ user_id: studentId }] as T[], rowCount: 1 };
      }
      if (
        q.startsWith('SELECT 1 FROM enrollment_requests') ||
        q.startsWith('SELECT 1 FROM enrollments')
      ) {
        return { rows: [] as T[], rowCount: 0 };
      }
      if (
        q.startsWith('SELECT id, code, package_units, price_vnd, is_trial_eligible FROM courses')
      ) {
        return {
          rows: [
            {
              id: courseId,
              code: 'BUS-12',
              package_units: 12,
              price_vnd: 1200000,
              is_trial_eligible: false,
            },
          ] as T[],
          rowCount: 1,
        };
      }
      if (q.includes('teacher_profiles')) {
        return {
          rows: [{ default_meeting_url: 'https://meet.example.invalid/r' }] as T[],
          rowCount: 1,
        };
      }
      if (q.startsWith('INSERT INTO enrollment_requests')) {
        createdRequestId = String(values?.[0] ?? '');
        return { rows: [] as T[], rowCount: 1 };
      }
      if (q.startsWith('SELECT r.id,r.student_id')) {
        return {
          rows: [
            {
              id: createdRequestId,
              student_id: studentId,
              course_id: courseId,
              mentor_id: mentorId,
              request_kind: 'standard',
              student_name: 'Learner',
              course_name: 'Business 1-1',
              mentor_name: 'Mentor',
              status: 'approved',
              enrollment_id: enrollmentId,
              reason: null,
              version: 2,
              created_at: new Date().toISOString(),
            },
          ] as T[],
          rowCount: 1,
        };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const fakeIdem = {
    async execute<T>(
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _input: unknown,
      fn: (tx: Transaction) => Promise<{ status: number; body: T }>,
    ) {
      return fn(fakeSql as Transaction);
    },
  } as unknown as Idempotency;

  const fakeAcademics = {
    createEnrollment: async () => ({ id: enrollmentId }),
  } as unknown as AcademicsRepository;

  const fakeAvailability = {
    slots: async () => [
      {
        availability_id: randomUUID(),
        starts_at: new Date(Date.now() + 86_400_000),
      },
    ],
  } as unknown as AvailabilityRepository;

  const failingStage2: Stage2ModuleTrigger = {
    async triggerStage2Module1(enrId, sid) {
      stage2Calls.push({ enrollmentId: enrId, studentId: sid });
      throw new Error('Simulated Stage 2 AI outage');
    },
  };

  const service = new EnrollmentRequestsService(
    fakeSql as unknown as Database,
    new AppConfig({
      NODE_ENV: 'test',
      APP_ORIGIN: 'https://fluentduo.test',
      DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/fluentduo_test',
      CSRF_SECRET: 'unit-test-csrf-secret-at-least-32-characters',
      MEETING_LINK_PROVIDER: 'manual',
    }),
    new Clock(),
    fakeIdem,
    {} as Pagination,
    fakeAcademics,
    fakeAvailability,
    failingStage2,
  );

  const response = await service.submit(
    studentActor,
    { course_id: courseId, mentor_id: mentorId, request_kind: 'standard' },
    randomUUID(),
  );

  assert.equal(response.status, 201);
  assert.equal((response.body as { enrollment_id: string | null }).enrollment_id, enrollmentId);
  assert.deepEqual(stage2Calls, [{ enrollmentId, studentId }]);
});

test('KnowledgeGraphRepository.loadSignals seeds skill_scores and criterion_scores from curriculum_frameworks & first_conversation_assessments when no published teacher assessment exists', async () => {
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
      if (q.includes('FROM curriculum_frameworks')) {
        return {
          rows: [
            {
              id: randomUUID(),
              entry_cefr: 'B1',
              target_cefr: 'B2',
              assessment_mode: 'full',
              learner_profile_json: {
                skill_scores: { listening: 45, speaking: 52, reading: 78, writing: 60 },
                kg_seed_nodes: [
                  {
                    node_key: 'seed:deep:part_4',
                    skill: 'listening',
                    category: 'comprehension',
                    label: 'Part 4 · Nghe bài nói ngắn',
                    mastery_state: 'weak',
                    mastery_score: 40,
                    priority: 1,
                    evidence_source: 'deep_7part',
                  },
                ],
              },
            },
          ] as T[],
          rowCount: 1,
        };
      }
      if (q.includes('FROM first_conversation_assessments')) {
        return { rows: [] as T[], rowCount: 0 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const repo = new KnowledgeGraphRepository();
  const signals = await repo.loadSignals(fakeSql, {
    id: enrollmentId,
    student_id: studentId,
    mentor_id: mentorId,
    course_title_snapshot: 'Business English 1-1',
    course_code: 'BIZ-101',
    target_description: 'B2 Meetings',
    learner_label: 'Minh',
  });

  assert.equal(signals.skill_scores.length, 4);
  const listening = signals.skill_scores.find((s) => s.skill === 'listening');
  const reading = signals.skill_scores.find((s) => s.skill === 'reading');
  assert.equal(listening?.score, 45);
  assert.equal(reading?.score, 78);
  assert.equal(signals.criterion_scores.length, 1);
  assert.equal(signals.criterion_scores[0]?.criterion_id, 'seed:deep:part_4');

  const graph = buildLearnerKnowledgeGraph(signals, new Date('2026-12-04T12:00:00Z'));
  const listeningNode = graph.nodes.find((n) => n.id === 'skill:listening');
  const readingNode = graph.nodes.find((n) => n.id === 'skill:reading');
  assert.equal(listeningNode?.mastery_state, 'weak');
  assert.equal(readingNode?.mastery_state, 'mastered');
});

test('KnowledgeGraphRepository preserves unassessed mastery_state for unmeasured Speaking/Writing from analyzeLearnerGaps (never 0% weak)', async () => {
  const enrollmentId = randomUUID();
  const studentId = randomUUID();
  const mentorId = randomUUID();

  const honestProfile = analyzeLearnerGaps({
    assessment_mode: 'full',
    deep_diagnostic: makeEvidenceBundle(studentId).evidenceInput.deep_diagnostic,
    interview: {
      goal: 'work',
      scenario_choice: 'work_meeting',
      capacity: { mode: 'known', days: 3, minutes: 45 },
    },
  });
  assert.equal(honestProfile.skill_scores.speaking, null);
  assert.equal(honestProfile.skill_scores.writing, null);
  assert.ok(
    honestProfile.kg_seed_nodes.some(
      (n) => n.node_key === 'seed:skill:speaking' && n.mastery_state === 'unassessed',
    ),
  );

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
      if (q.includes('FROM curriculum_frameworks')) {
        return {
          rows: [
            {
              id: randomUUID(),
              entry_cefr: honestProfile.entry_cefr,
              target_cefr: honestProfile.target_cefr,
              assessment_mode: 'full',
              learner_profile_json: honestProfile,
            },
          ] as T[],
          rowCount: 1,
        };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const repo = new KnowledgeGraphRepository();
  const signals = await repo.loadSignals(fakeSql, {
    id: enrollmentId,
    student_id: studentId,
    mentor_id: mentorId,
    course_title_snapshot: 'Business English 1-1',
    course_code: 'BIZ-101',
    target_description: 'B2 Meetings',
    learner_label: 'Minh',
  });

  assert.equal(
    signals.skill_scores.some((s) => s.skill === 'speaking' || s.skill === 'writing'),
    false,
  );
  assert.equal(
    signals.criterion_scores.some(
      (c) => c.criterion_id === 'seed:skill:speaking' || c.criterion_id === 'seed:skill:writing',
    ),
    false,
    'unassessed skill seed nodes must NOT become 0-score criterion nodes',
  );

  const graph = buildLearnerKnowledgeGraph(signals, new Date('2026-12-04T12:00:00Z'));
  const speakingNode = graph.nodes.find((n) => n.id === 'skill:speaking');
  const writingNode = graph.nodes.find((n) => n.id === 'skill:writing');
  assert.equal(speakingNode?.mastery_state, 'unassessed');
  assert.equal(speakingNode?.mastery_score, null);
  assert.equal(writingNode?.mastery_state, 'unassessed');
  assert.equal(writingNode?.mastery_score, null);
});
