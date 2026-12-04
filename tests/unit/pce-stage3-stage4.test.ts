import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database, SqlClient, Transaction } from '../../apps/api/src/shared/database/database';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';
import {
  AiProviderException,
  type AiProviderRegistry,
  type StructuredJsonRequest,
} from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import {
  LessonNotesService,
  type Stage4RemedialTrigger,
} from '../../apps/api/src/modules/learning/application/lesson-notes.service';
import type { NotesRepository } from '../../apps/api/src/modules/learning/infrastructure/notes.repository';
import {
  BookingService,
  type Stage3PreLessonTrigger,
} from '../../apps/api/src/modules/scheduling/booking.service';
import type { AvailabilityRepository } from '../../apps/api/src/modules/scheduling/availability.repository';
import type { LessonRepository } from '../../apps/api/src/modules/scheduling/lesson.repository';
import { CurriculumPlannerService } from '../../apps/api/src/modules/pce/application/curriculum-planner.service';
import type { LearningMaterialRetrieverService } from '../../apps/api/src/modules/pce/application/learning-material-retriever.service';
import { PceApprovalService } from '../../apps/api/src/modules/pce/application/pce-approval.service';
import { PceContentGeneratorService } from '../../apps/api/src/modules/pce/application/pce-content-generator.service';
import { validatePceOutput } from '../../apps/api/src/modules/pce/domain/pce-quality-validator.policy';
import type {
  LearningContentIndexEntry,
  RetrievalBundle,
  Stage3PreLessonContent,
  Stage4RemedialContent,
} from '../../apps/api/src/modules/pce/domain/pce.types';
import {
  PceRepository,
  type LearnerEvidenceBundle,
  type LessonGenerationContext,
  type Stage3PersistInput,
  type Stage4PersistInput,
} from '../../apps/api/src/modules/pce/infrastructure/pce.repository';

function makeActor(role: 'student' | 'teacher' | 'admin', id = randomUUID()): Actor {
  return {
    id,
    email: `${role}-${id.slice(0, 6)}@example.invalid`,
    roles: [role],
    permissions:
      role === 'admin' ? ['academics.view', 'academics.manage', 'scheduling.manage'] : [],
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
      scenario: 'Họp cập nhật tiến độ dự án với khách hàng',
      scenario_choice: 'work_meeting',
      capacity: { mode: 'known', days: 3, minutes: 60 },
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
        total_correct: 21,
        total_questions: 40,
        total_percent: 53,
        listening_correct: 8,
        listening_total: 20,
        reading_correct: 13,
        reading_total: 20,
        indicative_band: 'B1',
        evidence_disclaimer: 'preliminary_pending_teacher_confirmation',
        elapsed_seconds: 1200,
        part_breakdown: [
          { part: 1, skill: 'listening', label: 'Part 1', correct: 2, total: 3, percent: 67 },
          { part: 2, skill: 'listening', label: 'Part 2', correct: 2, total: 5, percent: 40 },
          { part: 3, skill: 'listening', label: 'Part 3', correct: 2, total: 6, percent: 33 },
          { part: 4, skill: 'listening', label: 'Part 4', correct: 2, total: 6, percent: 33 },
          { part: 5, skill: 'reading', label: 'Part 5', correct: 5, total: 8, percent: 63 },
          { part: 6, skill: 'reading', label: 'Part 6', correct: 3, total: 4, percent: 75 },
          { part: 7, skill: 'reading', label: 'Part 7', correct: 5, total: 8, percent: 63 },
        ],
        cefr_breakdown: [
          { band: 'A1_A2', correct: 8, total: 10, percent: 80 },
          { band: 'B1', correct: 9, total: 14, percent: 64 },
          { band: 'B2', correct: 4, total: 11, percent: 36 },
          { band: 'C1', correct: 0, total: 5, percent: 0 },
        ],
        strengths: [6],
        priority_gaps: [3, 4],
      },
      interview: {
        goal: 'work',
        scenario: 'Họp cập nhật tiến độ dự án với khách hàng',
        scenario_choice: 'work_meeting',
        barrier: 'listening',
        deadline: 'month',
        capacity: { mode: 'known', days: 3, minutes: 60 },
      },
    },
  };
}

function makeLessonContext(
  overrides: {
    autoRelease?: boolean;
    errorItems?: LessonGenerationContext['error_items'];
  } = {},
): LessonGenerationContext {
  const bookedLessonId = randomUUID();
  const enrollmentId = randomUUID();
  const teacherId = randomUUID();
  const studentId = randomUUID();
  const frameworkId = randomUUID();
  const moduleId = randomUUID();
  const curriculumLessonId = randomUUID();
  const nowIso = '2026-12-05T09:00:00.000Z';

  return {
    lesson: {
      id: bookedLessonId,
      enrollment_id: enrollmentId,
      teacher_id: teacherId,
      student_id: studentId,
      student_name: 'Minh Học Viên',
      starts_at: '2026-12-06T09:00:00.000Z',
      ends_at: '2026-12-06T10:00:00.000Z',
      duration_minutes: 60,
      status: 'scheduled',
    },
    enrollment: {
      id: enrollmentId,
      mentor_id: teacherId,
      auto_release_remedial: overrides.autoRelease ?? false,
      course_title: 'Business Communication 1-1',
      status: 'active',
    },
    framework: {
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
      approved_by: teacherId,
      approved_at: nowIso,
      version: 2,
      created_at: nowIso,
      updated_at: nowIso,
    },
    module: {
      id: moduleId,
      framework_id: frameworkId,
      module_index: 1,
      title: 'Phản xạ họp nhóm công sở',
      target_cefr: 'B1',
      learning_objectives_json: [
        'Nghe nắm bắt đầu việc và mốc thời gian trong cuộc họp',
        'Trình bày báo cáo tiến độ rõ ràng theo khung 3 ý',
      ],
      topics_json: ['work_meeting', 'listening_short_conversations'],
      status: 'approved',
      synced_plan_id: null,
      approved_by: teacherId,
      approved_at: nowIso,
      version: 2,
      created_at: nowIso,
      updated_at: nowIso,
    },
    curriculum_lesson: {
      id: curriculumLessonId,
      module_id: moduleId,
      lesson_index: 1,
      booked_lesson_id: null,
      title: 'Nghe và chốt hành động cuộc họp',
      plan_json: {
        target_cefr: 'B1',
        focus_skills: ['listening', 'speaking'],
        duration_minutes: 60,
        learning_objectives: ['Nghe hiểu mốc thời hạn và phản hồi chốt việc trong 90 giây'],
        topics: ['work_meeting'],
      },
      status: 'approved',
      created_at: nowIso,
      updated_at: nowIso,
    },
    lesson_note: {
      summary: 'Học viên nắm được mạch họp nhưng còn lỗi chia bị động và bỏ âm cuối /s/.',
      strengths: 'Bố cục trình bày ý chính rõ ràng',
      improvements: 'Cần củng cố câu bị động thì quá khứ và âm cuối /s/',
    },
    error_items: overrides.errorItems ?? [
      {
        id: randomUUID(),
        sequence_no: 1,
        category: 'grammar',
        learner_expression: 'The reports was sent yesterday',
        corrected_expression: 'The reports were sent yesterday',
        explanation: 'Chủ ngữ số nhiều đi với trợ động từ were trong câu bị động.',
      },
      {
        id: randomUUID(),
        sequence_no: 2,
        category: 'pronunciation',
        learner_expression: 'She check the schedule every Monday',
        corrected_expression: 'She checks the schedule every Monday',
        explanation: 'Cần phát âm rõ âm cuối /s/ ở động từ ngôi thứ ba số ít.',
      },
    ],
    takeaways: [
      {
        id: randomUUID(),
        sequence_no: 1,
        phrase: 'Let me confirm the revised deadline',
        usage_note: 'Dùng khi xác nhận lại thời hạn mới trong cuộc họp.',
      },
    ],
    recently_used_content_ids: [],
  };
}

function makeVerifiedR2Bundle(): { entry: LearningContentIndexEntry; bundle: RetrievalBundle } {
  const entry: LearningContentIndexEntry = {
    id: randomUUID(),
    source_kind: 'r2_asset',
    source_id: null,
    r2_key: 'fluentduo/learning-content/b1-standup-audio.wav',
    mime_type: 'audio/wav',
    title: 'B1 Hội thoại họp nhóm cập nhật tiến độ',
    summary: 'Hội thoại công sở xoay quanh thay đổi lịch bàn giao và phân công việc',
    cefr_level: 'B1',
    skills: ['listening', 'speaking'],
    topics: ['work_meeting', 'listening_short_conversations'],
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
          score: 94,
          matched_skills: ['listening', 'speaking'],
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

test('Stage 3 runs Retrieval-First before OpenRouter live JSON (maxTokens=4096), validates 4 axes, binds curriculum_lesson, and saves pending_review', async () => {
  const ctx = makeLessonContext();
  const { entry, bundle } = makeVerifiedR2Bundle();
  const callOrder: string[] = [];
  const persistedStage3: Stage3PersistInput[] = [];
  let capturedMaxTokens: number | undefined;
  let capturedModelTier: string | undefined;

  const fakeRetriever = {
    async retrieveForObjective() {
      callOrder.push('retrieve');
      return bundle;
    },
  } as unknown as LearningMaterialRetrieverService;

  const liveStage3Content: Stage3PreLessonContent = {
    duration_minutes: 60,
    objectives: [
      'Nghe bắt đủ 3 mốc thời gian và người phụ trách trong cuộc họp',
      'Trình bày cập nhật tiến độ ngắn gọn trong 90 giây',
    ],
    warm_up: {
      minutes: 8,
      prompt: 'Nhắc lại 3 cụm từ chốt đầu việc đã chuẩn bị và đặt câu ngắn.',
      focus: 'Kích hoạt từ vựng họp nhóm công sở',
    },
    core_tasks: [
      {
        minutes: 22,
        title: 'Phân tích hội thoại cập nhật tiến độ',
        teacher_cue: 'Mở audio R2 hai lượt, dừng sau mỗi mốc thời hạn để kiểm tra chi tiết.',
        student_task: 'Ghi nhanh người phụ trách, hạn chót mới và hành động tiếp theo.',
      },
      {
        minutes: 22,
        title: 'Thực hành báo cáo 1-1 theo tình huống',
        teacher_cue: 'Đặt 2 câu hỏi nối tiếp về rủi ro tiến độ và sửa ngay lỗi thì động từ.',
        student_task: 'Báo cáo ngắn theo khung Hiện trạng, Vướng mắc và Đề xuất.',
      },
    ],
    wrap_up: {
      minutes: 8,
      takeaway_check: 'Tóm tắt 3 mẫu câu chốt việc và 1 lỗi cần tránh ở buổi sau.',
    },
    student_prep: 'Nghe trước đoạn hội thoại 2 phút và chuẩn bị 3 gạch đầu dòng tiến độ tuần này.',
    practice_drills: [
      {
        skill: 'speaking',
        title: 'Luyện chốt thời hạn mới',
        cefr_level: 'B1',
        instructions: 'Nói 3 câu xác nhận lại mốc bàn giao mới với đồng nghiệp.',
        prompt: 'Confirm that the design handoff moved from Tuesday to Thursday afternoon.',
        estimated_minutes: 6,
      },
    ],
    target_cefr: 'B1',
    focus_skills: ['listening', 'speaking'],
  };

  const fakeProviders = {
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
      capturedModelTier = request.modelTier;
      const candidate = {
        title: 'Giáo án 1-1 · Chốt tiến độ họp nhóm',
        content: liveStage3Content,
      };
      const checked = request.validate(candidate);
      assert.equal(checked.ok, true);
      return {
        data: checked.ok ? checked.data : (candidate as T),
        provider: 'openai_compatible' as const,
        model: 'recursive/flint-v1.1:free',
        usage: { input_tokens: 300, output_tokens: 420, latency_ms: 900 },
      };
    },
  } as unknown as AiProviderRegistry;

  const fakeRepo = {
    loadLessonGenerationContext: async () => ctx,
    loadLearnerEvidence: async () => makeEvidenceBundle(ctx.lesson.student_id),
    upsertStage3PreLessonPackage: async (_tx: SqlClient, input: Stage3PersistInput) => {
      persistedStage3.push(input);
      return {
        packageId: randomUUID(),
        curriculumLessonId: input.curriculumLessonId,
        version: 1,
      };
    },
  } as unknown as PceRepository;

  const planner = new CurriculumPlannerService(
    makeFakeDatabase(),
    fakeRepo,
    fakeRetriever,
    new PceContentGeneratorService(fakeProviders),
  );

  const result = await planner.generateStage3PreLesson(ctx.lesson.id);
  assert.deepEqual(callOrder, ['retrieve', 'generate']);
  assert.equal(capturedMaxTokens, 4096);
  assert.equal(capturedModelTier, 'deep');
  assert.equal(result.review_status, 'pending_review');
  assert.equal(result.provenance, 'hybrid');
  assert.equal(result.retrieved_count, 1);
  assert.equal(result.validation_report.passed, true);
  assert.equal(persistedStage3.length, 1);
  assert.equal(persistedStage3[0]?.bookedLessonId, ctx.lesson.id);
  assert.equal(persistedStage3[0]?.curriculumLessonId, ctx.curriculum_lesson?.id);
  assert.ok(persistedStage3[0]?.retrievedItems.some((r) => r.entry.id === entry.id));
});

test('Stage 3 dynamic fallback on OpenRouter 429 builds concise Vietnamese pre-lesson plan from real module objectives and verified R2 assets with zero English leaks', async () => {
  const ctx = makeLessonContext();
  const { bundle } = makeVerifiedR2Bundle();
  const persistedStage3: Stage3PersistInput[] = [];

  const fakeRetriever = {
    retrieveForObjective: async () => bundle,
  } as unknown as LearningMaterialRetrieverService;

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

  const fakeRepo = {
    loadLessonGenerationContext: async () => ctx,
    loadLearnerEvidence: async () => makeEvidenceBundle(ctx.lesson.student_id),
    upsertStage3PreLessonPackage: async (_tx: SqlClient, input: Stage3PersistInput) => {
      persistedStage3.push(input);
      return {
        packageId: randomUUID(),
        curriculumLessonId: input.curriculumLessonId,
        version: 1,
      };
    },
  } as unknown as PceRepository;

  const planner = new CurriculumPlannerService(
    makeFakeDatabase(),
    fakeRepo,
    fakeRetriever,
    new PceContentGeneratorService(failingProviders),
  );

  const result = await planner.generateStage3PreLesson(ctx.lesson.id);
  assert.equal(result.review_status, 'pending_review');
  assert.equal(result.validation_report.passed, true);
  assert.equal(persistedStage3.length, 1);

  const saved = persistedStage3[0];
  assert.ok(saved);
  assert.ok(saved.content.student_prep.length <= 180);
  assert.ok(saved.content.objectives.length >= 1 && saved.content.objectives.length <= 4);
  assert.ok(saved.content.core_tasks.length >= 1 && saved.content.core_tasks.length <= 4);

  // Validate 4 axes explicitly and ensure zero English enum leaks
  const check = validatePceOutput({
    stage: 'stage_3_pre_lesson',
    package_type: 'lesson_plan',
    title: saved.title,
    target_cefr: saved.content.target_cefr,
    stage3_content: saved.content,
    retrieved_items: bundle.retrieved.map((r) => r.entry),
  });
  assert.equal(check.passed, true, JSON.stringify(check.issues));
  assert.doesNotMatch(saved.title, /\b(high|moderate|light)\b/i);
  assert.doesNotMatch(saved.content.student_prep, /\b(high|moderate|light)\b/i);
});

test('Stage 4 grounds drills strictly in real lesson errors and honors auto_release_remedial=false (pending_review) vs true (auto_released)', async () => {
  const { bundle } = makeVerifiedR2Bundle();

  const runStage4 = async (autoRelease: boolean, withLiveAi: boolean) => {
    const ctx = makeLessonContext({ autoRelease });
    const persistedStage4: Stage4PersistInput[] = [];
    const callOrder: string[] = [];

    const fakeRetriever = {
      async retrieveForObjective() {
        callOrder.push('retrieve');
        return bundle;
      },
    } as unknown as LearningMaterialRetrieverService;

    const liveStage4Content: Stage4RemedialContent = {
      summary: 'Củng cố 2 lỗi sau buổi học: bị động số nhiều và âm cuối /s/.',
      target_cefr: 'B1',
      focus_skills: ['writing', 'speaking'],
      error_focus: [
        {
          skill: 'writing',
          category: 'grammar',
          pattern: 'The reports was sent yesterday → The reports were sent yesterday',
        },
        {
          skill: 'speaking',
          category: 'pronunciation',
          pattern: 'She check the schedule every Monday → She checks the schedule every Monday',
        },
      ],
      drills: [
        {
          drill_kind: 'error_fix',
          skill: 'writing',
          title: 'Sửa câu bị động chủ ngữ số nhiều',
          cefr_level: 'B1',
          target_error_pattern: 'The reports was sent yesterday → The reports were sent yesterday',
          instructions: 'Sửa trợ động từ bị động cho phù hợp với chủ ngữ số nhiều.',
          prompt: 'Correct the sentence: "The reports was sent yesterday by the ops team."',
          answer_hint: 'Dùng "were sent" vì chủ ngữ "reports" là số nhiều.',
          estimated_minutes: 6,
        },
        {
          drill_kind: 'speaking_cue',
          skill: 'speaking',
          title: 'Luyện âm cuối /s/ động từ ngôi thứ ba',
          cefr_level: 'B1',
          target_error_pattern:
            'She check the schedule every Monday → She checks the schedule every Monday',
          instructions: 'Đọc rõ âm cuối /s/ trong 3 câu báo cáo lịch làm việc.',
          prompt: 'Read aloud: "She checks the schedule every Monday and updates the client."',
          answer_hint: 'Bật rõ âm cuối /s/ ở "checks" và "updates".',
          estimated_minutes: 5,
        },
      ],
      estimated_total_minutes: 11,
    };

    const fakeProviders = {
      modeSummary: () => ({
        ai_enabled: withLiveAi,
        execution_mode: withLiveAi ? 'live' : 'disabled',
        provider: withLiveAi ? 'openai_compatible' : 'disabled',
        model: 'recursive/flint-v1.1:free',
        daily_limit: 50,
      }),
      async generateStructuredJson<T>(request: StructuredJsonRequest<T>) {
        callOrder.push('generate');
        assert.equal(request.maxTokens, 4096);
        const candidate = {
          title: 'Bài củng cố sau buổi học · Bị động & âm cuối /s/',
          content: liveStage4Content,
        };
        const checked = request.validate(candidate);
        assert.equal(checked.ok, true);
        return {
          data: checked.ok ? checked.data : (candidate as T),
          provider: 'openai_compatible' as const,
          model: 'recursive/flint-v1.1:free',
          usage: { input_tokens: 280, output_tokens: 390, latency_ms: 820 },
        };
      },
    } as unknown as AiProviderRegistry;

    const fakeRepo = {
      loadLessonGenerationContext: async () => ctx,
      loadLearnerEvidence: async () => makeEvidenceBundle(ctx.lesson.student_id),
      upsertStage4RemedialPackage: async (_tx: SqlClient, input: Stage4PersistInput) => {
        persistedStage4.push(input);
        return {
          packageId: randomUUID(),
          reviewStatus: input.autoRelease
            ? ('auto_released' as const)
            : ('pending_review' as const),
          version: 1,
          syncedAssignmentId: input.autoRelease ? randomUUID() : null,
        };
      },
    } as unknown as PceRepository;

    const planner = new CurriculumPlannerService(
      makeFakeDatabase(),
      fakeRepo,
      fakeRetriever,
      new PceContentGeneratorService(fakeProviders),
    );

    const result = await planner.generateStage4Remedial(ctx.lesson.id);
    return { result, persisted: persistedStage4[0], callOrder };
  };

  // Case 1: auto_release_remedial = false (live AI) -> pending_review
  const manual = await runStage4(false, true);
  assert.deepEqual(manual.callOrder, ['retrieve', 'generate']);
  assert.equal(manual.result.review_status, 'pending_review');
  assert.equal(manual.result.auto_released, false);
  assert.equal(manual.result.validation_report.passed, true);
  assert.equal(manual.persisted?.autoRelease, false);

  // Case 2: auto_release_remedial = true (dynamic fallback grounded strictly in real lesson errors) -> auto_released
  const auto = await runStage4(true, false);
  assert.equal(auto.result.review_status, 'auto_released');
  assert.equal(auto.result.auto_released, true);
  assert.equal(auto.result.validation_report.passed, true);
  assert.equal(auto.persisted?.autoRelease, true);
  assert.ok(auto.persisted);
  assert.ok(auto.persisted.content.error_focus.length >= 2);
  assert.ok(auto.persisted.content.drills.length >= 2);
  assert.ok(
    auto.persisted.content.drills.some((d) =>
      d.target_error_pattern.toLowerCase().includes('reports'),
    ),
  );
  assert.ok(auto.persisted.content.summary.length <= 200);
});

test('Stage 4 fallback with 0 recorded lesson errors derives drills strictly from real learner priority_gaps (zero filler)', async () => {
  const ctx = makeLessonContext({ autoRelease: false, errorItems: [] });
  const persistedStage4: Stage4PersistInput[] = [];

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

  const fakeRepo = {
    loadLessonGenerationContext: async () => ctx,
    loadLearnerEvidence: async () => makeEvidenceBundle(ctx.lesson.student_id),
    upsertStage4RemedialPackage: async (_tx: SqlClient, input: Stage4PersistInput) => {
      persistedStage4.push(input);
      return {
        packageId: randomUUID(),
        reviewStatus: 'pending_review' as const,
        version: 1,
        syncedAssignmentId: null,
      };
    },
  } as unknown as PceRepository;

  const planner = new CurriculumPlannerService(
    makeFakeDatabase(),
    fakeRepo,
    fakeRetriever,
    new PceContentGeneratorService(undefined),
  );

  const result = await planner.generateStage4Remedial(ctx.lesson.id);
  assert.equal(result.validation_report.passed, true);
  assert.equal(result.review_status, 'pending_review');
  const saved = persistedStage4[0];
  assert.ok(saved);
  assert.ok(saved.content.error_focus.length >= 1);
  assert.ok(
    saved.content.error_focus.some((ef) => /Part [34]|Nghe/iu.test(ef.pattern)),
    `Expected fallback from real deep diagnostic gaps, got: ${JSON.stringify(saved.content.error_focus)}`,
  );
});

test('Student RBAC hides pending_review and rejected packages on listLessonPcePackages while teacher sees all statuses and auto_release_remedial', async () => {
  const lessonId = randomUUID();
  const enrollmentId = randomUUID();
  const teacherId = randomUUID();
  const otherTeacherId = randomUUID();
  const studentId = randomUUID();
  const frameworkId = randomUUID();
  const nowIso = '2026-12-05T10:00:00.000Z';

  const stage3PendingId = randomUUID();
  const stage4AutoReleasedId = randomUUID();
  const stage4RejectedId = randomUUID();

  const allPackageRows = [
    {
      id: stage3PendingId,
      student_id: studentId,
      enrollment_id: enrollmentId,
      framework_id: frameworkId,
      module_id: null,
      lesson_id: null,
      booked_lesson_id: lessonId,
      synced_assignment_id: null,
      stage: 'stage_3_pre_lesson',
      package_type: 'lesson_plan',
      title: 'Bản nháp giáo án chưa duyệt',
      content_json: { target_cefr: 'B1' },
      provenance: 'deterministic_fallback',
      validation_report_json: { passed: true },
      review_status: 'pending_review',
      reviewed_by: null,
      review_note: null,
      reviewed_at: null,
      version: 1,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: stage4AutoReleasedId,
      student_id: studentId,
      enrollment_id: enrollmentId,
      framework_id: frameworkId,
      module_id: null,
      lesson_id: null,
      booked_lesson_id: lessonId,
      synced_assignment_id: null,
      stage: 'stage_4_remedial',
      package_type: 'practice',
      title: 'Bài củng cố tự phát hành',
      content_json: { target_cefr: 'B1' },
      provenance: 'deterministic_fallback',
      validation_report_json: { passed: true },
      review_status: 'auto_released',
      reviewed_by: null,
      review_note: null,
      reviewed_at: nowIso,
      version: 1,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: stage4RejectedId,
      student_id: studentId,
      enrollment_id: enrollmentId,
      framework_id: frameworkId,
      module_id: null,
      lesson_id: null,
      booked_lesson_id: lessonId,
      synced_assignment_id: null,
      stage: 'stage_4_remedial',
      package_type: 'practice',
      title: 'Bản củng cố đã từ chối',
      content_json: { target_cefr: 'B1' },
      provenance: 'deterministic_fallback',
      validation_report_json: { passed: true },
      review_status: 'rejected',
      reviewed_by: teacherId,
      review_note: 'Cần sửa thêm',
      reviewed_at: nowIso,
      version: 2,
      created_at: '2026-12-05T09:00:00.000Z',
      updated_at: '2026-12-05T09:00:00.000Z',
    },
  ];

  const fakeSql: SqlClient = {
    async query<T extends object>(sql: string, values?: readonly unknown[]) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.includes('FROM lesson_details')) {
        return {
          rows: [
            {
              lesson_id: lessonId,
              enrollment_id: enrollmentId,
              teacher_id: teacherId,
              student_id: studentId,
              mentor_id: teacherId,
              auto_release_remedial: true,
            },
          ] as T[],
          rowCount: 1,
        };
      }
      if (q.includes('FROM learning_packages')) {
        const studentVisibleOnly = values?.[1] === true;
        const filtered = studentVisibleOnly
          ? allPackageRows.filter(
              (p) => p.review_status === 'approved' || p.review_status === 'auto_released',
            )
          : allPackageRows;
        return { rows: filtered as T[], rowCount: filtered.length };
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

  // 1. Student sees ONLY auto_released Stage 4 — pending_review Stage 3 and rejected Stage 4 MUST NOT leak!
  const studentRes = await approval.getLessonPcePackages(makeActor('student', studentId), lessonId);
  assert.equal(studentRes.lesson_id, lessonId);
  assert.equal(studentRes.auto_release_remedial, true);
  assert.equal(studentRes.stage3_package, null);
  assert.equal(studentRes.stage4_package?.id, stage4AutoReleasedId);
  assert.equal(studentRes.packages.length, 1);
  assert.ok(studentRes.packages.every((p) => p.review_status === 'auto_released'));

  // 2. Assigned teacher sees ALL statuses including pending_review & rejected
  const teacherRes = await approval.getLessonPcePackages(makeActor('teacher', teacherId), lessonId);
  assert.equal(teacherRes.packages.length, 3);
  assert.equal(teacherRes.stage3_package?.id, stage3PendingId);
  assert.equal(teacherRes.stage4_package?.id, stage4AutoReleasedId);

  // 3. Unassigned teacher receives 403 FORBIDDEN
  await assert.rejects(
    () => approval.getLessonPcePackages(makeActor('teacher', otherTeacherId), lessonId),
    (err: unknown) => err instanceof AppError && err.status === 403 && err.code === 'FORBIDDEN',
  );
});

test('Teacher package review enforces 403 ownership, 409 VERSION_CONFLICT on stale expected_version, and extended review-queue includes packages alongside items', async () => {
  const teacherId = randomUUID();
  const otherTeacherId = randomUUID();
  const studentId = randomUUID();
  const enrollmentId = randomUUID();
  const lessonId = randomUUID();
  const frameworkId = randomUUID();
  const packageId = randomUUID();
  const nowIso = '2026-12-05T11:00:00.000Z';

  let currentVersion = 2;
  let currentStatus: 'pending_review' | 'approved' | 'rejected' = 'pending_review';
  let currentAutoRelease = false;

  const fakeSql: SqlClient = {
    async query<T extends object>(sql: string, values?: readonly unknown[]) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.includes('FROM learning_packages lp') && q.includes('WHERE lp.id = $1')) {
        return {
          rows: [
            {
              id: packageId,
              student_id: studentId,
              enrollment_id: enrollmentId,
              framework_id: frameworkId,
              module_id: null,
              lesson_id: null,
              booked_lesson_id: lessonId,
              synced_assignment_id: null,
              stage: 'stage_3_pre_lesson',
              package_type: 'lesson_plan',
              title: 'Giáo án buổi 1',
              content_json: { target_cefr: 'B1' },
              provenance: 'hybrid',
              validation_report_json: { passed: true },
              review_status: currentStatus,
              reviewed_by: null,
              review_note: null,
              reviewed_at: null,
              version: currentVersion,
              created_at: nowIso,
              updated_at: nowIso,
              mentor_id: teacherId,
              lesson_teacher_id: teacherId,
              enrollment_status: 'active',
            },
          ] as T[],
          rowCount: 1,
        };
      }
      if (q.startsWith('UPDATE learning_packages') && q.includes("review_status = 'approved'")) {
        currentStatus = 'approved';
        currentVersion += 1;
        return { rows: [] as T[], rowCount: 1 };
      }
      if (q.includes('SELECT id, mentor_id, student_id, auto_release_remedial FROM enrollments')) {
        return {
          rows: [
            {
              id: enrollmentId,
              mentor_id: teacherId,
              student_id: studentId,
              auto_release_remedial: currentAutoRelease,
            },
          ] as T[],
          rowCount: 1,
        };
      }
      if (q.startsWith('UPDATE enrollments SET auto_release_remedial')) {
        currentAutoRelease = Boolean(values?.[1]);
        return { rows: [] as T[], rowCount: 1 };
      }
      if (q.includes('FROM curriculum_modules m') && q.includes("m.status = 'pending_review'")) {
        return { rows: [] as T[], rowCount: 0 };
      }
      if (
        q.includes('FROM learning_packages lp') &&
        q.includes("lp.stage IN ('stage_3_pre_lesson', 'stage_4_remedial')")
      ) {
        return {
          rows: [
            {
              id: packageId,
              student_id: studentId,
              enrollment_id: enrollmentId,
              framework_id: frameworkId,
              module_id: null,
              lesson_id: null,
              booked_lesson_id: lessonId,
              synced_assignment_id: null,
              stage: 'stage_3_pre_lesson',
              package_type: 'lesson_plan',
              title: 'Giáo án buổi 1',
              content_json: { target_cefr: 'B1' },
              provenance: 'hybrid',
              validation_report_json: { passed: true },
              review_status: 'pending_review',
              reviewed_by: null,
              review_note: null,
              reviewed_at: null,
              version: currentVersion,
              created_at: nowIso,
              updated_at: nowIso,
              student_name: 'Minh Học Viên',
              lesson_starts_at: '2026-12-06T09:00:00.000Z',
              auto_release_remedial: currentAutoRelease,
              course_title: 'Business Communication 1-1',
            },
          ] as T[],
          rowCount: 1,
        };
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

  // 1. Extended review queue includes pending Stage 3/4 packages alongside items
  const queue = await approval.listTeacherReviewQueue(makeActor('teacher', teacherId));
  assert.deepEqual(queue.items, []);
  assert.equal(queue.packages.length, 1);
  assert.equal(queue.total, 1);
  assert.equal(queue.packages[0]?.package.id, packageId);
  assert.equal(queue.packages[0]?.booked_lesson_id, lessonId);
  assert.equal(queue.packages[0]?.student_name, 'Minh Học Viên');

  // 2. Unassigned teacher gets 403 on package review & remedial policy update
  await assert.rejects(
    () =>
      approval.reviewPackage(makeActor('teacher', otherTeacherId), packageId, {
        action: 'approve',
        expected_version: 2,
      }),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );
  await assert.rejects(
    () =>
      approval.updateEnrollmentRemedialPolicy(makeActor('teacher', otherTeacherId), enrollmentId, {
        auto_release_remedial: true,
      }),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );

  // 3. Stale expected_version returns 409 VERSION_CONFLICT
  await assert.rejects(
    () =>
      approval.reviewPackage(makeActor('teacher', teacherId), packageId, {
        action: 'approve',
        expected_version: 1,
      }),
    (err: unknown) =>
      err instanceof AppError && err.status === 409 && err.code === 'VERSION_CONFLICT',
  );

  // 4. Valid approve advances version & marks approved
  const approved = await approval.reviewPackage(makeActor('teacher', teacherId), packageId, {
    action: 'approve',
    expected_version: 2,
    review_note: 'Đã rà soát nội dung giáo án',
  });
  assert.equal(approved.package.review_status, 'approved');
  assert.equal(approved.package.version, 3);

  // 5. Teacher can toggle enrollment auto_release_remedial cleanly
  const policy = await approval.updateEnrollmentRemedialPolicy(
    makeActor('teacher', teacherId),
    enrollmentId,
    { auto_release_remedial: true },
  );
  assert.equal(policy.enrollment_id, enrollmentId);
  assert.equal(policy.auto_release_remedial, true);
});

test('BookingService.book and LessonNotesService.put invoke Stage 3 & Stage 4 hooks post-commit without failing or rolling back when PCE throws', async () => {
  const studentId = randomUUID();
  const teacherId = randomUUID();
  const enrollmentId = randomUUID();
  const availabilityId = randomUUID();
  const lessonId = randomUUID();

  const stage3Calls: string[] = [];
  const stage4Calls: string[] = [];

  const failingStage3: Stage3PreLessonTrigger = {
    async triggerStage3PreLesson(bookedLessonId: string) {
      stage3Calls.push(bookedLessonId);
      throw new Error('Simulated Stage 3 OpenRouter 503');
    },
  };

  const failingStage4: Stage4RemedialTrigger = {
    async triggerStage4Remedial(bookedLessonId: string) {
      stage4Calls.push(bookedLessonId);
      throw new Error('Simulated Stage 4 OpenRouter timeout');
    },
  };

  // --- BookingService.book hook test ---
  const now = new Date('2026-12-05T08:00:00.000Z');
  const start = new Date('2026-12-07T09:00:00.000Z');
  const end = new Date('2026-12-07T10:00:00.000Z');

  const bookingSql: SqlClient = {
    async query<T extends object>(sql: string) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.includes('FROM enrollments')) {
        return {
          rows: [
            {
              id: enrollmentId,
              student_id: studentId,
              mentor_id: teacherId,
              course_id: randomUUID(),
              course_title_snapshot: 'Business 1-1',
              package_units_snapshot: 10,
              agreed_price_vnd: 1000000,
              onboarding_policy_snapshot: 'flexible',
              onboarding_status: 'ready',
              status: 'active',
              version: 1,
              created_at: now,
            },
          ] as T[],
          rowCount: 1,
        };
      }
      if (q.includes('FROM credit_entries')) {
        return {
          rows: [{ available: 10, reserved: 1, consumed: 0 }] as T[],
          rowCount: 1,
        };
      }
      if (q.includes('FROM invoices') || q.includes('FROM enrollment_requests')) {
        return { rows: [] as T[], rowCount: 0 };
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
      return fn(bookingSql as Transaction);
    },
  } as unknown as Idempotency;

  const fakeAvailabilities = {
    lock: async () => ({
      id: availabilityId,
      teacher_id: teacherId,
      starts_at: new Date('2026-12-07T08:00:00.000Z'),
      ends_at: new Date('2026-12-07T12:00:00.000Z'),
    }),
  } as unknown as AvailabilityRepository;

  const fakeLessons = {
    activeUserWithRole: async () => true,
    courseDurationForEnrollment: async () => 60,
    checkTeacherBufferAndDailyCap: async () => undefined,
    teacherDefaultMeetingUrl: async () => 'https://meet.example.invalid/room',
    create: async () => ({
      id: lessonId,
      enrollment_id: enrollmentId,
      student_id: studentId,
      teacher_id: teacherId,
      availability_id: availabilityId,
      starts_at: start,
      ends_at: end,
      duration_minutes: 60,
      status: 'scheduled',
      lesson_kind: 'regular',
      meeting_url: 'https://meet.example.invalid/room',
      cancellation_policy: null,
      cancellation_reason: null,
      cancelled_at: null,
      ended_at: null,
      version: 1,
      created_at: now,
      rescheduled_from_id: null,
      reschedule_count: 0,
      series_id: null,
    }),
  } as unknown as LessonRepository;

  const fixedClock = { now: () => now } as unknown as Clock;
  const bookingService = new BookingService(
    fakeIdem,
    fixedClock,
    fakeAvailabilities,
    fakeLessons,
    {
      query: bookingSql.query.bind(bookingSql),
      transaction: async <T>(fn: (tx: Transaction) => Promise<T>) => fn(bookingSql as Transaction),
    } as unknown as Database,
    undefined,
    new AppConfig({
      NODE_ENV: 'test',
      APP_ORIGIN: 'https://fluentduo.test',
      DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/fluentduo_test',
      CSRF_SECRET: 'unit-test-csrf-secret-at-least-32-characters',
    }),
    undefined,
    failingStage3,
  );

  const booked = await bookingService.book(
    makeActor('student', studentId),
    {
      enrollment_id: enrollmentId,
      availability_id: availabilityId,
      starts_at: start.toISOString(),
    },
    randomUUID(),
  );
  assert.equal(booked.status, 201);
  assert.equal((booked.body as { id: string }).id, lessonId);
  assert.deepEqual(stage3Calls, [lessonId]);

  // --- LessonNotesService.put hook test ---
  const notesSql: SqlClient = {
    async query<T extends object>(sql: string) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.includes('FROM lesson_details')) {
        return {
          rows: [
            {
              id: lessonId,
              enrollment_id: enrollmentId,
              student_id: studentId,
              teacher_id: teacherId,
              availability_id: availabilityId,
              starts_at: start,
              ends_at: end,
              duration_minutes: 60,
              status: 'completed',
              lesson_kind: 'regular',
              meeting_url: null,
              cancellation_policy: null,
              cancellation_reason: null,
              cancelled_at: null,
              ended_at: end,
              version: 2,
              created_at: now,
              rescheduled_from_id: null,
              reschedule_count: 0,
              series_id: null,
            },
          ] as T[],
          rowCount: 1,
        };
      }
      if (q.includes('SELECT status FROM enrollments')) {
        return { rows: [{ status: 'active' }] as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const savedNote = {
    lesson_id: lessonId,
    teacher_id: teacherId,
    summary: 'Hoàn thành phần báo cáo tiến độ',
    strengths: 'Trôi chảy tốt',
    improvements: 'Cần sửa lỗi câu bị động',
    error_items: [
      {
        id: randomUUID(),
        sequence_no: 1,
        category: 'grammar' as const,
        learner_expression: 'The reports was sent',
        corrected_expression: 'The reports were sent',
        explanation: 'Chủ ngữ số nhiều đi với were',
      },
    ],
    takeaways: [],
    version: 1,
    updated_at: now,
  };

  const fakeNotesRepo = {
    find: async () => null,
    put: async () => savedNote,
  } as unknown as NotesRepository;

  const lessonNotesService = new LessonNotesService(
    {
      query: notesSql.query.bind(notesSql),
      transaction: async <T>(fn: (tx: Transaction) => Promise<T>) => fn(notesSql as Transaction),
    } as unknown as Database,
    fixedClock,
    fakeNotesRepo,
    failingStage4,
  );

  const noteResult = await lessonNotesService.put(makeActor('teacher', teacherId), lessonId, {
    version: 0,
    summary: savedNote.summary,
    strengths: savedNote.strengths,
    improvements: savedNote.improvements,
    error_items: [
      {
        category: 'grammar',
        learner_expression: 'The reports was sent',
        corrected_expression: 'The reports were sent',
        explanation: 'Chủ ngữ số nhiều đi với were',
      },
    ],
  });
  assert.equal(noteResult.lesson_id, lessonId);
  assert.equal(noteResult.version, 1);
  assert.deepEqual(stage4Calls, [lessonId]);
});
