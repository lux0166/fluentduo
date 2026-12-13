import assert from 'node:assert/strict';
import { test } from 'node:test';
import type {
  AiProviderRegistry,
  StructuredJsonRequest,
} from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import {
  adaptTextForOneOnOne,
  PceContentGeneratorService,
} from '../../apps/api/src/modules/pce/application/pce-content-generator.service';
import {
  learnerGoalSynthesisSchema,
  roadmapDraftSchema,
  type DifficultyEnvelope,
  type LearnerGapProfile,
  type RetrievalBundle,
} from '../../apps/api/src/modules/pce/domain/pce.types';

function makeProfile(overrides?: Partial<LearnerGapProfile>): LearnerGapProfile {
  return {
    assessment_mode: 'quick',
    entry_cefr: 'A1',
    target_cefr: 'A2',
    confidence: 'low',
    skill_scores: { listening: 25, speaking: 30, reading: 30, writing: 25 },
    skill_cefr: { listening: 'A1', speaking: 'A1', reading: 'A1', writing: 'A1' },
    estimated_skills: ['speaking', 'reading', 'writing'],
    strengths: [],
    priority_gaps: [
      {
        id: 'gap-listening',
        skill: 'listening',
        topic: 'daily_communication',
        label: 'Nghe hiểu ý chính hội thoại',
        severity: 'high',
        score: 25,
        source: 'quick_check',
      },
    ],
    weak_topics: ['daily_communication'],
    kg_seed_nodes: [],
    goal_synthesis: {
      primary_goal: 'communication',
      focus_skills: ['listening', 'speaking'],
      weekly_minutes: 5,
      weekly_days: 1,
      session_minutes: 5,
      barrier: 'listening',
      deadline: 'flexible',
      scenario_summary: 'Giao tiếp hàng ngày',
    },
    evidence_summary: 'Hoàn thành bài kiểm tra nhanh 4 câu Nghe.',
    ...overrides,
  };
}

function makeEnvelope(): DifficultyEnvelope {
  return {
    module_index: 1,
    entry_cefr: 'A2',
    target_cefr: 'B1',
    allowed_min_cefr: 'A2',
    allowed_max_cefr: 'B2',
    scaffolding_level: 'moderate',
    skill_targets: { listening: 'B1', speaking: 'B1', reading: 'B1', writing: 'B1' },
    receptive_ratio: { listening: 0.5, reading: 0.5 },
    target_lesson_minutes: 60,
    recommended_lessons_count: 4,
    target_module_minutes: 240,
    rationale: 'Chuẩn B1 1-1',
  };
}

const EMPTY_RETRIEVAL: RetrievalBundle = {
  retrieved: [],
  missingSlots: [],
  missingTotal: 0,
  requestedTotal: 0,
  provenanceHint: 'ai_only',
  sourceContentIds: [],
};

test('UAT-16: adaptTextForOneOnOne converts group-class classmate phrasing into 1-on-1 teacher interaction', () => {
  assert.equal(
    adaptTextForOneOnOne('Nghe đoạn thoại và ghi lại ý chính, sau đó so sánh với bạn học.'),
    'Nghe đoạn thoại và ghi lại ý chính, sau đó trao đổi trực tiếp với giáo viên.',
  );
  assert.equal(
    adaptTextForOneOnOne('Thảo luận nhóm 3 phút rồi trình bày trước cả lớp.'),
    'Trao đổi trực tiếp với giáo viên 3 phút rồi trình bày cùng giáo viên.',
  );
  assert.equal(
    adaptTextForOneOnOne('Đóng vai hội thoại công sở với bạn cùng lớp.'),
    'Đóng vai hội thoại công sở trực tiếp với giáo viên.',
  );
  assert.equal(
    adaptTextForOneOnOne('Listen and compare notes with a classmate.'),
    'Listen and discuss directly with your teacher.',
  );
});

test('UAT-16: generateStage3PreLesson instructs 1-on-1 context in prompt and sanitizes leaked classmate copy in AI output', async () => {
  let capturedSystemPrompt = '';
  const fakeProviders = {
    modeSummary: () => ({ ai_enabled: true, execution_mode: 'live' }),
    generateStructuredJson: async (req: StructuredJsonRequest<unknown>) => {
      capturedSystemPrompt = req.system;
      const aiPayload = {
        title: 'Giáo án 1–1 · Nghe hiểu tình huống đời sống',
        content: {
          duration_minutes: 60,
          target_cefr: 'B1',
          focus_skills: ['listening', 'reading'],
          objectives: ['Nghe và nắm ý chính trong đoạn thoại B1'],
          warm_up: {
            minutes: 10,
            focus: 'Kích hoạt từ khóa',
            prompt: 'Giáo viên phát đoạn thoại ngắn, học viên ghi lại từ khóa.',
          },
          core_tasks: [
            {
              minutes: 25,
              title: 'Nghe hiểu tình huống đời sống Bộ 2',
              teacher_cue: 'Phát đoạn thoại, dừng lại để học viên ghi chú ý chính.',
              student_task: 'Nghe đoạn thoại và ghi lại ý chính, sau đó so sánh với bạn học.',
            },
            {
              minutes: 15,
              title: 'Đọc hiểu Đúng / Sai theo dẫn chứng',
              teacher_cue: 'Cung cấp đoạn văn liên quan và hỏi lại dẫn chứng.',
              student_task: 'Đọc đoạn văn và thảo luận với bạn cùng lớp về câu trả lời.',
            },
          ],
          wrap_up: {
            minutes: 10,
            takeaway_check: 'Học viên tóm tắt một điều mới học được.',
          },
          student_prep: 'Xem lại từ vựng trước giờ học.',
          practice_drills: [],
        },
      };
      return {
        provider: 'openrouter_live',
        model: 'test-model',
        data: aiPayload,
        usage: { input_tokens: 100, output_tokens: 100 },
      };
    },
  } as unknown as AiProviderRegistry;

  const service = new PceContentGeneratorService(fakeProviders);

  const generated = await service.generateStage3PreLesson({
    profile: makeProfile({
      entry_cefr: 'A2',
      target_cefr: 'B1',
      goal_synthesis: {
        primary_goal: 'work',
        focus_skills: ['listening', 'reading'],
        weekly_minutes: 120,
        weekly_days: 3,
        session_minutes: 40,
        barrier: 'listening',
        deadline: 'month',
        scenario_summary: 'Công việc hàng ngày',
      },
    }),
    envelope: makeEnvelope(),
    retrieval: EMPTY_RETRIEVAL,
    durationMinutes: 60,
    courseTitle: 'Tiếng Anh Công Việc 1–1',
    allowLiveAi: true,
  });

  assert.match(capturedSystemPrompt, /1-1|1–1/);
  assert.match(capturedSystemPrompt, /bạn học/i);

  const task0 = generated.content.core_tasks[0]?.student_task ?? '';
  const task1 = generated.content.core_tasks[1]?.student_task ?? '';
  assert.equal(task0.includes('bạn học'), false, `Unexpected group-class text: ${task0}`);
  assert.ok(task0.includes('trao đổi trực tiếp với giáo viên'), `Got: ${task0}`);
  assert.equal(task1.includes('bạn cùng lớp'), false, `Unexpected group-class text: ${task1}`);
  assert.ok(task1.includes('giáo viên'), `Got: ${task1}`);
});

test('UAT-07 coordination: PCE schemas and Stage 1 roadmap preserve valid 5-minute and 10-minute daily capacity', async () => {
  const goal5 = learnerGoalSynthesisSchema.safeParse({
    primary_goal: 'communication',
    focus_skills: ['listening', 'speaking'],
    weekly_minutes: 5,
    weekly_days: 1,
    session_minutes: 5,
    barrier: 'listening',
    deadline: 'flexible',
    scenario_summary: null,
  });
  assert.equal(goal5.success, true, '1d x 5m capacity must pass learnerGoalSynthesisSchema');

  const draft5 = roadmapDraftSchema.safeParse({
    title: 'Lộ trình giao tiếp 1–1',
    summary: 'Tập trung luyện nghe cơ bản 5 phút mỗi ngày.',
    entry_cefr: 'A1',
    target_cefr: 'A2',
    total_weeks: 12,
    weekly_cadence: {
      sessions_per_week: 1,
      minutes_per_session: 5,
      self_study_minutes_per_week: 5,
    },
    milestones: [
      {
        module_index: 1,
        title: 'Nền tảng giao tiếp',
        target_cefr: 'A2',
        focus_skills: ['listening'],
        key_outcome: 'Nghe hiểu câu ngắn',
        estimated_weeks: 6,
      },
    ],
    module_outlines: [
      {
        module_index: 1,
        title: 'Nền tảng giao tiếp',
        target_cefr: 'A2',
        learning_objectives: ['Nghe ý chính câu ngắn'],
        topics: ['daily_communication'],
        focus_skills: ['listening'],
        estimated_lessons: 3,
      },
    ],
    disclaimer: 'Đề xuất AI sơ bộ, giáo viên xác nhận khi ghi danh',
  });
  assert.equal(draft5.success, true, '5-minute session cadence must pass roadmapDraftSchema');

  const service = new PceContentGeneratorService();
  const stage1 = await service.generateStage1Roadmap({
    profile: makeProfile(),
    envelopes: [makeEnvelope()],
    allowLiveAi: false,
  });
  assert.equal(stage1.roadmap.weekly_cadence.sessions_per_week, 1);
  assert.equal(stage1.roadmap.weekly_cadence.minutes_per_session, 5);
  assert.ok(stage1.roadmap.weekly_cadence.self_study_minutes_per_week <= 10);
});
