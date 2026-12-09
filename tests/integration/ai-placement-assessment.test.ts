import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { AdmissionsService } from '../../apps/api/src/modules/admissions/admissions.service';
import {
  AiProviderException,
  AiProviderRegistry,
  type StructuredJsonRequest,
} from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import {
  buildFixtureAiExam,
  expectedAnswersForAiExam,
  pickFreshThemeSeed,
  type RawGeneratedAiExam,
} from '../../apps/api/src/modules/first-conversation/ai-assessment.policy';
import {
  AI_PLACEMENT_BLUEPRINT_ID,
  type AiExamSnapshot,
} from '../../apps/api/src/modules/first-conversation/ai-assessment.types';
import { FirstConversationAssessmentService } from '../../apps/api/src/modules/first-conversation/assessment.service';
import { FirstConversationService } from '../../apps/api/src/modules/first-conversation/first-conversation.service';
import { testApp } from '../helpers/test-app';

function buildUniqueMockLiveExam(tag: string, seedOffset: number): RawGeneratedAiExam {
  const seed = pickFreshThemeSeed({ goal: 'work' }, [], () => seedOffset % 6);
  const fixture = buildFixtureAiExam({
    generationId: randomUUID(),
    generatedAt: '2026-12-09T10:00:00.000Z',
    themeSeed: seed,
    answers: { goal: 'work' },
  });
  const distinctTopics = [
    ['maritime', 'customs', 'manifest', 'inspection'],
    ['telemetry', 'firmware', 'calibration', 'laboratory'],
    ['quarterly', 'ledger', 'reconciliation', 'auditors'],
    ['solar', 'microgrid', 'inverter', 'substation'],
    ['botanical', 'conservatory', 'irrigation', 'skylights'],
    ['acoustic', 'pavilion', 'chamber', 'rehearsal'],
    ['clinical', 'triage', 'pharmacy', 'dispatch'],
    ['orbital', 'antenna', 'spectrum', 'uplink'],
    ['textile', 'mill', 'weaving', 'dyeing'],
    ['canyon', 'geology', 'sediment', 'survey'],
  ] as const;

  const isB = tag === 'zephyr';
  const readingPassage = isB
    ? {
        label: 'Thông báo nghiên cứu · Zephyr',
        heading: 'Alpine Botanical Conservatory Solar Retrofit Schedule',
        body:
          'Curators at the northern mountain greenhouse announced a winter glazing retrofit designed to retain nocturnal warmth for rare orchids and highland ferns. ' +
          'Engineers will install double-pane cedar frames along the eastern atrium between November tenth and December fourth while guided tours shift temporarily to the sculpture courtyard. ' +
          'Volunteers assisting with seedling transport should check in with botanical director Hannah Lin every Tuesday morning at nine o clock to collect insulated trays and humidity sensors.',
        translation_vi:
          'Ban quản lý nhà kính thông báo kế hoạch nâng cấp kính giữ nhiệt mùa đông cho các loài lan quý và sắp xếp lại lộ trình tham quan tạm thời.',
      }
    : {
        label: `Bản tin riêng ${tag}`,
        heading: `Original Dispatch ${tag}: Harbor Telemetry Operations`,
        body:
          `Bulletin ${tag}: Coordinators across ${tag}alpha harbor and ${tag}beta observatory reviewed logistics milestones for our seasonal deployment. ` +
          `Because two regional archives required clearer telemetry logs before Friday noon, lead analyst ${tag}mina proposed separating hardware verification from client training. ` +
          `This two-track workflow enables engineers to audit sensor reliability while trainers prepare concise onboarding handbooks without delaying next month's launch. ` +
          `Please submit your verification memo by 2:30 P.M. Thursday and note any cross-border customs constraint.`,
        translation_vi: `Bản tin ${tag}: Nhóm điều phối đề xuất tách kiểm định phần cứng và đào tạo khách hàng thành hai luồng song song để đảm bảo hạn nộp trước 14:30 thứ Năm.`,
      };

  return {
    theme_label: `Chủ đề riêng ${tag} · ${seed.labelVi}`,
    reading_passage: readingPassage,
    questions: fixture.questions.map((q, idx) => {
      const [w1, w2, w3, w4] = distinctTopics[idx] ?? ['alpha', 'beta', 'gamma', 'delta'];
      return {
        ...q,
        ...(q.context_line !== undefined
          ? {
              context_line: isB
                ? `Curator ${idx}: "Would you summarize the ${w4} ${w3} gallery timeline for ${w2}?"`
                : `Speaker ${tag}${idx}: "Could you clarify the ${tag}${w1} ${w2} schedule for ${tag}${w3}?"`,
            }
          : {}),
        prompt: isB
          ? `During the ${w4} ${w3} seminar, researchers ______ the ${w1} ${w2} archive carefully.`
          : `Regarding the ${tag}${w1} ${w2} briefing, specialists ______ the ${tag}${w3} ${w4} checklist promptly.`,
        options: {
          a: `calibrated-${tag}-${idx}`,
          b: `deferred-${tag}-${idx}`,
          c: `misplaced-${tag}-${idx}`,
          d: `neglected-${tag}-${idx}`,
        },
        correct_answer: 'a',
        explanation_vi: `Giải thích riêng cho câu ${idx + 1} của đề ${tag}.`,
      };
    }),
    writing_task: {
      ...fixture.writing_task,
      title_vi: `Email tình huống riêng ${tag}`,
      prompt_en: isB
        ? 'Draft a polite 40-90 word note to conservatory volunteers explaining the courtyard tour shift and Tuesday nine o clock tray pickup.'
        : `Write a concise 40-90 word English update for ${tag}omega regarding ${tag}sigma verification before Thursday 2:30 P.M.`,
    },
    speaking_prompt: isB
      ? 'Describe in 45 seconds how you would welcome international visitors during the conservatory courtyard relocation.'
      : `Explain in 45 seconds how you coordinate ${tag}omega verification across teams.`,
  };
}

async function createOnboardedStudent(
  ctx: Awaited<ReturnType<typeof testApp>>,
  admin: Awaited<ReturnType<Awaited<ReturnType<typeof testApp>>['actor']>>,
  templateStudent: Awaited<ReturnType<Awaited<ReturnType<typeof testApp>>['actor']>>,
  label: string,
) {
  const admissions = ctx.app.get(AdmissionsService);
  const conversations = ctx.app.get(FirstConversationService);
  const email = `ai-place-${label.toLowerCase()}-${randomUUID()}@example.invalid`;
  const intake = await admissions.submit(
    {
      kind: 'student',
      email,
      display_name: `AI Placement ${label}`,
      motivation: 'Thuyết trình công việc',
      availability: 'Tối thứ 3, 5',
      consent: true,
    },
    randomUUID(),
  );
  const accepted = await admissions.decide(admin, intake.receipt_code, {
    status: 'accepted',
    version: 1,
    note: 'AI placement test',
    temporary_password: 'Ai-placement-temp-password',
  });
  assert.ok(accepted.user_id);
  const student = { ...templateStudent, email, id: accepted.user_id };

  await conversations.update(
    student,
    { action: 'answer', version: 1, answer: { step: 'goal', goal: 'work' } },
    randomUUID(),
  );
  await conversations.update(
    student,
    {
      action: 'answer',
      version: 2,
      answer: { step: 'scenario', scenario: 'Báo cáo quý', scenario_choice: 'work_presentation' },
    },
    randomUUID(),
  );
  await conversations.update(
    student,
    {
      action: 'answer',
      version: 3,
      answer: { step: 'time', capacity: { mode: 'known', days: 3, minutes: 20 } },
    },
    randomUUID(),
  );
  return student;
}

async function setupAiTestEnv(t: TestContext) {
  const ctx = await testApp(process.env, {
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'live',
    AI_PROVIDER: 'openai_compatible',
    AI_AUDIO_MODE: 'browser_only',
    AI_API_URL: 'https://integrate.api.nvidia.com/v1',
    AI_API_KEY: 'integration-test-live-key',
    AI_MODEL: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
  });
  t.after(() => ctx.close());
  ctx.config.env.FIRST_CONVERSATION_ENABLED = true;
  ctx.config.env.FIRST_CONVERSATION_ASSESSMENT_ENABLED = true;
  const admin = await ctx.actor('admin');
  const templateStudent = await ctx.actor('student');
  const assessments = ctx.app.get(FirstConversationAssessmentService);
  const conversations = ctx.app.get(FirstConversationService);
  const providers = ctx.app.get(AiProviderRegistry);
  return { ctx, admin, templateStudent, assessments, conversations, providers };
}

test('two learners with identical profiles get 100% unique AI exams, zero pre-submit leak, anti-duplication retry, fallback grading recovery, and live integrity on upstream failure', async (t) => {
  const { ctx, admin, templateStudent, assessments, conversations, providers } =
    await setupAiTestEnv(t);

  const studentA = await createOnboardedStudent(ctx, admin, templateStudent, 'studentA');
  const studentB = await createOnboardedStudent(ctx, admin, templateStudent, 'studentB');
  const studentC = await createOnboardedStudent(ctx, admin, templateStudent, 'studentC');

  // Entering portrait with live AI active automatically defaults to ai_unique
  const convA = await conversations.get(studentA);
  assert.equal(convA.available, true);
  assert.equal(convA.assessment_mode, 'ai_unique');
  assert.equal(convA.ai_assessment_available, true);

  const examA = buildUniqueMockLiveExam('apollo', 0);
  const examB = buildUniqueMockLiveExam('zephyr', 3);

  let examGenCallCount = 0;
  let failGradingOnce = true;
  let forceExamGenerationFailure = false;

  t.mock.method(
    providers,
    'generateStructuredJson',
    async (request: StructuredJsonRequest<unknown>) => {
      if (request.schemaName === 'ai_unique_placement_exam_v1') {
        if (forceExamGenerationFailure) {
          throw new AiProviderException('AI_PROVIDER_ERROR', 'Simulated upstream 502');
        }
        examGenCallCount += 1;
        // Call 1 (Student A): return examA.
        // Call 2 (Student B attempt 1): deliberately return examA to prove anti-duplication retry triggers!
        // Call 3 (Student B attempt 2): return completely distinct examB.
        const raw = examGenCallCount <= 2 ? examA : examB;
        const checked = request.validate(raw);
        assert.equal(checked.ok, true, checked.ok ? '' : checked.reason);
        return {
          provider: 'openai_compatible',
          model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
          data: checked.ok ? checked.data : null,
          usage: { input_tokens: 400, output_tokens: 1200, latency_ms: 50 },
        };
      }
      if (request.schemaName === 'ai_placement_grading_v1') {
        if (failGradingOnce) {
          failGradingOnce = false;
          throw new AiProviderException('AI_PROVIDER_ERROR', 'Transient grading error');
        }
        const rawGrading = {
          writing_evaluation: {
            score: 84,
            cefr: 'B2',
            criteria: {
              task_achievement: { score: 86, note_vi: 'Trả lời đầy đủ yêu cầu về tiến độ.' },
              coherence: { score: 84, note_vi: 'Mạch lạc, có từ nối rõ ràng.' },
              lexical_resource: { score: 82, note_vi: 'Từ vựng công sở tự nhiên.' },
              grammar_accuracy: { score: 84, note_vi: 'Ngữ pháp ổn định, ít lỗi.' },
            },
            corrections: [
              {
                original: 'will sends the memo',
                improved: 'will send the memo',
                reason_vi: 'Sau trợ động từ "will" dùng động từ nguyên mẫu không thêm "s".',
              },
            ],
            feedback_vi: 'Bài viết súc tích, rõ ý và phù hợp giao tiếp công việc mức B2.',
          },
          overall_cefr: 'B2',
          strengths_vi: ['Làm chủ tốt ngữ pháp và đọc hiểu công việc'],
          priority_gaps_vi: ['Rà soát chia động từ sau modal verbs khi viết nhanh'],
          overall_feedback_vi:
            'Kết quả bài đánh giá AI độc nhất cho thấy bạn đạt nền tảng B2 vững chắc.',
        };
        const checked = request.validate(rawGrading);
        assert.equal(checked.ok, true, checked.ok ? '' : checked.reason);
        return {
          provider: 'openai_compatible',
          model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
          data: checked.ok ? checked.data : null,
          usage: { input_tokens: 300, output_tokens: 450, latency_ms: 40 },
        };
      }
      // PCE Stage 1 roadmap calls return deterministic fixture cleanly
      return {
        provider: 'deterministic_fixture',
        model: 'fixture',
        data: await request.fixtureOutput(),
        usage: { input_tokens: 10, output_tokens: 10, latency_ms: 5 },
      };
    },
  );

  // 1. Start Student A -> receives examA with ZERO pre-submit leaks
  await assessments.update(studentA, { action: 'start', mode: 'ai_unique' }, randomUUID());
  const viewA = await assessments.get(studentA);
  assert.equal(viewA.mode, 'ai_unique');
  assert.equal(viewA.blueprint, AI_PLACEMENT_BLUEPRINT_ID);
  assert.ok(viewA.ai_exam);
  assert.equal(viewA.ai_exam.questions.length, 10);
  const preSubmitA = JSON.stringify(viewA);
  assert.equal(preSubmitA.includes('correct_answer'), false);
  assert.equal(preSubmitA.includes('explanation_vi'), false);
  assert.equal(preSubmitA.includes('translation_vi'), false);
  assert.equal(viewA.session?.ai_evaluation, null);

  // 2. Start Student B -> Attempt 1 duplicates examA, Jaccard guard rejects & retries -> Attempt 2 succeeds with examB!
  await assessments.update(studentB, { action: 'start', mode: 'ai_unique' }, randomUUID());
  assert.equal(
    examGenCallCount,
    3,
    'Anti-duplication Jaccard guard must retry when AI duplicates prior exam',
  );
  const viewB = await assessments.get(studentB);
  assert.ok(viewB.ai_exam);
  assert.notEqual(viewA.ai_exam.generation_id, viewB.ai_exam.generation_id);
  assert.notEqual(viewA.ai_exam.reading_passage.heading, viewB.ai_exam.reading_passage.heading);
  assert.notEqual(viewA.ai_exam.writing_task.prompt_en, viewB.ai_exam.writing_task.prompt_en);

  const promptsA = new Set(viewA.ai_exam.questions.map((q) => q.prompt));
  for (const qB of viewB.ai_exam.questions) {
    assert.equal(
      promptsA.has(qB.prompt),
      false,
      `Overlapping prompt between A and B: ${qB.prompt}`,
    );
  }

  // 3. Strict live integrity: upstream failure on Student C MUST throw 503 AI_ASSESSMENT_UNAVAILABLE (NEVER fallback to static bank!)
  forceExamGenerationFailure = true;
  await assert.rejects(
    () => assessments.update(studentC, { action: 'start', mode: 'ai_unique' }, randomUUID()),
    { code: 'AI_ASSESSMENT_UNAVAILABLE', status: 503 },
  );
  forceExamGenerationFailure = false;

  // 4. Draft save + Submit on Student A: first grading fails transiently -> preserves answers with objective_only_fallback
  const snapRes = await ctx.fixtures.query<{ ai_exam_snapshot: AiExamSnapshot }>(
    'SELECT ai_exam_snapshot FROM first_conversation_assessments WHERE student_id=$1',
    [studentA.id],
  );
  const snapA = snapRes.rows[0]?.ai_exam_snapshot;
  assert.ok(snapA);
  const expectedA = expectedAnswersForAiExam(snapA, studentA.id);
  const writingText =
    'Dear team, we completed the apollo verification checklist today and will sends the memo before Thursday 2:30 P.M. Please share any regional customs constraint so our operations lead can finalize approval.';

  const q1Expected = expectedA['q1'];
  assert.ok(q1Expected);

  await assessments.update(
    studentA,
    {
      action: 'save_ai_draft',
      version: 1,
      responses: { q1: q1Expected },
      writing_draft: writingText,
      flagged: ['q4'],
    },
    randomUUID(),
  );

  await assessments.update(
    studentA,
    {
      action: 'submit_ai_assessment',
      version: 2,
      responses: expectedA,
      writing_draft: writingText,
      elapsed_seconds: 210,
    },
    randomUUID(),
  );

  const afterFallback = await assessments.get(studentA);
  assert.equal(afterFallback.session?.ai_evaluation?.provenance, 'objective_only_fallback');
  assert.equal(afterFallback.session?.ai_evaluation?.total_correct, 10);
  assert.equal(afterFallback.session?.ai_evaluation?.writing.status, 'pending_ai_retry');
  assert.equal(afterFallback.session?.writing_draft, writingText);

  // 5. Retry AI grading upgrades cleanly to ai_live with 4-criterion score + inline corrections + review unlock
  assert.ok(afterFallback.session);
  await assessments.update(
    studentA,
    { action: 'retry_ai_grading', version: afterFallback.session.version },
    randomUUID(),
  );
  const afterRetry = await assessments.get(studentA);
  assert.equal(afterRetry.session?.ai_evaluation?.provenance, 'ai_live');
  assert.equal(afterRetry.session?.ai_evaluation?.writing.status, 'scored');
  assert.equal(afterRetry.session?.ai_evaluation?.writing.score, 84);
  assert.equal(afterRetry.session?.ai_evaluation?.writing.corrections.length, 1);
  assert.ok(afterRetry.ai_exam?.reading_passage.translation_vi);
  assert.ok(afterRetry.ai_exam?.questions.every((q) => q.review?.is_correct === true));
});
