import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const NOW = '2026-12-09T09:00:00.000Z';
const studentId = '11111111-1111-4111-8111-111111111111';
const generationId = 'a1b2c3d4-e5f6-4789-8abc-def012345678';

const studentUser = {
  id: studentId,
  display_name: 'Học Viên AI',
  email: 'student-ai-placement@example.invalid',
  roles: ['student'],
  permissions: [],
  must_change_password: false,
};

async function countNavyElements(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const nodes = Array.from(document.querySelectorAll(sel));
    return nodes.filter((el) => {
      const s = getComputedStyle(el);
      return (
        s.color.includes('13, 28, 77') ||
        s.backgroundColor.includes('13, 28, 77') ||
        s.borderTopColor.includes('13, 28, 77')
      );
    }).length;
  }, selector);
}

function buildMockAiExam(revealReview: boolean, responses: Record<string, 'a' | 'b' | 'c' | 'd'>) {
  const questions = [
    {
      id: 'q1',
      order_index: 1,
      section: 'grammar_vocab',
      cefr: 'A2',
      prompt: 'During the fintech compliance briefing, the team ______ the updated checklist.',
      options: [
        { key: 'a', text: 'reviewed' },
        { key: 'b', text: 'reviewing' },
        { key: 'c', text: 'was review' },
        { key: 'd', text: 'reviews to' },
      ],
      correct: 'a' as const,
      explanation_vi: 'Hành động hoàn tất trong buổi họp dùng quá khứ đơn "reviewed".',
    },
    {
      id: 'q2',
      order_index: 2,
      section: 'grammar_vocab',
      cefr: 'B1',
      prompt: 'We need a ______ deployment plan before signing off with clients.',
      options: [
        { key: 'a', text: 'reliable' },
        { key: 'b', text: 'reliably' },
        { key: 'c', text: 'reliance' },
        { key: 'd', text: 'rely' },
      ],
      correct: 'a' as const,
      explanation_vi: 'Trước danh từ cần tính từ "reliable".',
    },
    {
      id: 'q3',
      order_index: 3,
      section: 'grammar_vocab',
      cefr: 'B2',
      prompt: 'Had the product lead noticed the mismatch earlier, we ______ the release on time.',
      options: [
        { key: 'a', text: 'would have shipped' },
        { key: 'b', text: 'will ship' },
        { key: 'c', text: 'shipped' },
        { key: 'd', text: 'would shipping' },
      ],
      correct: 'a' as const,
      explanation_vi: 'Đảo ngữ điều kiện loại 3 đi với "would have + V3".',
    },
    {
      id: 'q4',
      order_index: 4,
      section: 'grammar_vocab',
      cefr: 'C1',
      prompt:
        'To ______ operational risk during peak traffic, engineers added a secondary failover.',
      options: [
        { key: 'a', text: 'mitigate' },
        { key: 'b', text: 'provoke' },
        { key: 'c', text: 'accumulate' },
        { key: 'd', text: 'postpone' },
      ],
      correct: 'a' as const,
      explanation_vi: '"Mitigate risk" là collocation chuẩn nghĩa là giảm thiểu rủi ro.',
    },
    {
      id: 'q5',
      order_index: 5,
      section: 'reading',
      cefr: 'A2',
      prompt: 'By what time should regional leads send their audit confirmation?',
      options: [
        { key: 'a', text: 'By 4:00 P.M. Wednesday' },
        { key: 'b', text: 'On Sunday morning' },
        { key: 'c', text: 'Next quarter' },
        { key: 'd', text: 'At midnight Friday' },
      ],
      correct: 'a' as const,
      explanation_vi: 'Đoạn văn nêu rõ hạn chót là 4:00 P.M. Wednesday.',
    },
    {
      id: 'q6',
      order_index: 6,
      section: 'reading',
      cefr: 'B1',
      prompt: 'Why did the operations team divide the rollout into two phases?',
      options: [
        { key: 'a', text: 'To verify settlement logs without delaying the launch' },
        { key: 'b', text: 'To cancel all international accounts' },
        { key: 'c', text: 'To reduce engineering staff' },
        { key: 'd', text: 'To postpone training until winter' },
      ],
      correct: 'a' as const,
      explanation_vi: 'Chia 2 giai đoạn để kiểm tra log thanh toán mà không phải hoãn ra mắt.',
    },
    {
      id: 'q7',
      order_index: 7,
      section: 'reading',
      cefr: 'B2',
      prompt: 'What is implied about the initial onboarding manual?',
      options: [
        { key: 'a', text: 'It lacked clear escalation steps for regional partners' },
        { key: 'b', text: 'It was already translated into ten languages' },
        { key: 'c', text: 'It was deleted by mistake' },
        { key: 'd', text: 'It only covered office supplies' },
      ],
      correct: 'a' as const,
      explanation_vi: 'Đoạn văn đề cập việc bổ sung quy trình báo cáo sự cố còn thiếu.',
    },
    {
      id: 'q8',
      order_index: 8,
      section: 'pragmatics',
      cefr: 'A2',
      context_line: 'Manager: "Could you walk me through the updated payment rollout?"',
      prompt: 'Which reply is the most natural and helpful?',
      options: [
        {
          key: 'a',
          text: 'Sure, let me highlight the two milestones first and take your questions.',
        },
        { key: 'b', text: 'Yes, I walked past the office park this morning.' },
        { key: 'c', text: 'No, the printer is on the third floor.' },
        { key: 'd', text: 'Thank you for bringing lunch yesterday.' },
      ],
      correct: 'a' as const,
      explanation_vi: '"Walk someone through" nghĩa là trình bày từng bước rõ ràng.',
    },
    {
      id: 'q9',
      order_index: 9,
      section: 'pragmatics',
      cefr: 'B1',
      context_line: 'Partner: "We are worried that extra checks could delay Thursday sign-off."',
      prompt: 'How should you respond constructively?',
      options: [
        {
          key: 'a',
          text: 'I understand the concern—we will run priority checks today so Thursday stays on track.',
        },
        { key: 'b', text: 'You should stop emailing us before Thursday.' },
        { key: 'c', text: 'That is solely your department’s problem.' },
        { key: 'd', text: 'Let us skip all checks indefinitely.' },
      ],
      correct: 'a' as const,
      explanation_vi: 'Ghi nhận lo ngại và đưa giải pháp cụ thể giúp hợp tác hiệu quả.',
    },
    {
      id: 'q10',
      order_index: 10,
      section: 'pragmatics',
      cefr: 'B2',
      context_line:
        'Director: "What trade-off should we watch if we accelerate the launch by one week?"',
      prompt: 'Which reply communicates executive nuance clearly?',
      options: [
        {
          key: 'a',
          text: 'Launching sooner captures Q4 demand, though we should keep a QA buffer for edge cases.',
        },
        { key: 'b', text: 'Everything is flawless so no trade-offs exist.' },
        { key: 'c', text: 'I misplaced the document from last autumn.' },
        { key: 'd', text: 'Maybe someone else knows the weather forecast.' },
      ],
      correct: 'a' as const,
      explanation_vi: 'Cân bằng giữa lợi ích kinh doanh và dự phòng kiểm định chất lượng.',
    },
  ];

  return {
    version: 'ai-placement-v1',
    generation_id: generationId,
    generated_at: NOW,
    provenance: 'ai_live',
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    theme_label: 'Ngân hàng số & vận hành tài chính · điều chỉnh mốc tiến độ',
    recommended_minutes: 10,
    total_questions: 10,
    reading_passage: {
      label: 'Thông báo nội bộ · Internal Memo',
      heading: 'Two-Phase Payment Compliance Rollout',
      body:
        'Our fintech compliance unit is preparing a two-phase rollout to strengthen cross-border settlement checks. ' +
        'Because the initial onboarding manual lacked clear escalation steps for regional partners, coordinators added a concise handover checklist. ' +
        'Dividing verification into two phases lets specialists verify settlement logs without delaying the launch. ' +
        'All regional leads must submit their audit confirmation by 4:00 P.M. Wednesday.',
      ...(revealReview
        ? {
            translation_vi:
              'Bộ phận tuân thủ fintech đang triển khai quy trình kiểm tra thanh toán xuyên biên giới theo hai giai đoạn và yêu cầu các trưởng nhóm xác nhận trước 16:00 thứ Tư.',
          }
        : {}),
    },
    questions: questions.map((q) => ({
      id: q.id,
      order_index: q.order_index,
      section: q.section,
      cefr: q.cefr,
      ...(q.context_line ? { context_line: q.context_line } : {}),
      prompt: q.prompt,
      options: q.options,
      ...(revealReview
        ? {
            review: {
              user_answer: responses[q.id] ?? null,
              correct_answer: q.correct,
              is_correct: responses[q.id] === q.correct,
              explanation_vi: q.explanation_vi,
            },
          }
        : {}),
    })),
    writing_task: {
      title_vi: 'Viết email cập nhật tiến độ triển khai thanh toán',
      scenario_context_vi:
        'Bạn phụ trách điều phối kiểm định tuân thủ và cần gửi cập nhật ngắn bằng tiếng Anh cho đối tác.',
      prompt_en:
        'Write a 40–100 word English email explaining the two-phase rollout status, one key risk check, and the Wednesday 4:00 P.M. deadline.',
      instruction_vi: 'Viết 3–5 câu tiếng Anh tự nhiên. AI sẽ chấm trực tiếp 4 tiêu chí.',
      min_words: 30,
      max_words: 150,
      rubric_focus: [
        'Nêu rõ tiến độ hai giai đoạn',
        'Liên kết mạch lạc lý do và mốc thời gian',
        'Từ vựng và ngữ pháp chính xác',
      ],
    },
  };
}

function buildMockEvaluation(provenance: 'objective_only_fallback' | 'ai_live') {
  if (provenance === 'objective_only_fallback') {
    return {
      version: 'ai-placement-v1',
      provenance: 'objective_only_fallback',
      provider: 'deterministic_objective',
      model: 'objective_scorer',
      graded_at: NOW,
      generation_id: generationId,
      theme_label: 'Ngân hàng số & vận hành tài chính · điều chỉnh mốc tiến độ',
      elapsed_seconds: 180,
      total_correct: 9,
      total_questions: 10,
      total_percent: 90,
      section_breakdown: [
        {
          section: 'grammar_vocab',
          label: 'Ngữ pháp & Từ vựng',
          correct: 4,
          total: 4,
          percent: 100,
        },
        { section: 'reading', label: 'Đọc hiểu văn bản', correct: 3, total: 3, percent: 100 },
        { section: 'pragmatics', label: 'Phản xạ giao tiếp', correct: 2, total: 3, percent: 67 },
      ],
      cefr_breakdown: [
        { band: 'A1_A2', correct: 3, total: 3, percent: 100 },
        { band: 'B1', correct: 3, total: 3, percent: 100 },
        { band: 'B2', correct: 2, total: 3, percent: 67 },
        { band: 'C1', correct: 1, total: 1, percent: 100 },
      ],
      writing: {
        status: 'pending_ai_retry',
        word_count: 42,
        score: null,
        cefr: null,
        criteria: null,
        corrections: [],
        feedback_vi:
          'Bài viết của bạn đã được lưu an toàn. AI đang tạm bận — hãy bấm "Chấm lại bài viết bằng AI".',
      },
      indicative_band: 'B2',
      skill_scores: { grammar_vocab: 100, reading: 100, pragmatics: 67, writing: null },
      strengths_vi: ['Ngữ pháp & Từ vựng đạt 4/4 (100%)'],
      priority_gaps_vi: ['Cần củng cố Phản xạ giao tiếp (2/3, 67%)'],
      overall_feedback_vi: 'Bạn đạt 9/10 câu trắc nghiệm (90%), trình độ sơ bộ B2.',
      evidence_disclaimer: 'preliminary_pending_teacher_confirmation',
    };
  }

  return {
    version: 'ai-placement-v1',
    provenance: 'ai_live',
    provider: 'openai_compatible',
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    graded_at: NOW,
    generation_id: generationId,
    theme_label: 'Ngân hàng số & vận hành tài chính · điều chỉnh mốc tiến độ',
    elapsed_seconds: 180,
    total_correct: 9,
    total_questions: 10,
    total_percent: 90,
    section_breakdown: [
      { section: 'grammar_vocab', label: 'Ngữ pháp & Từ vựng', correct: 4, total: 4, percent: 100 },
      { section: 'reading', label: 'Đọc hiểu văn bản', correct: 3, total: 3, percent: 100 },
      { section: 'pragmatics', label: 'Phản xạ giao tiếp', correct: 2, total: 3, percent: 67 },
    ],
    cefr_breakdown: [
      { band: 'A1_A2', correct: 3, total: 3, percent: 100 },
      { band: 'B1', correct: 3, total: 3, percent: 100 },
      { band: 'B2', correct: 2, total: 3, percent: 67 },
      { band: 'C1', correct: 1, total: 1, percent: 100 },
    ],
    writing: {
      status: 'scored',
      word_count: 42,
      score: 82,
      cefr: 'B2',
      criteria: {
        task_achievement: { score: 86, note_vi: 'Bao quát đủ tiến độ 2 giai đoạn và hạn thứ Tư.' },
        coherence: { score: 82, note_vi: 'Bố cục email mạch lạc, chuyển ý rõ ràng.' },
        lexical_resource: { score: 80, note_vi: 'Dùng tốt từ vựng vận hành và tuân thủ.' },
        grammar_accuracy: {
          score: 80,
          note_vi: 'Câu văn chắc, chỉ cần chỉnh nhỏ giới từ thời gian.',
        },
      },
      corrections: [
        {
          original: 'submit in Wednesday 4 PM',
          improved: 'submit by 4:00 P.M. on Wednesday',
          reason_vi: 'Dùng "by + giờ + on + thứ" để diễn đạt hạn chót chuẩn tự nhiên.',
        },
      ],
      feedback_vi: 'Email ngắn gọn, lịch sự và thể hiện rõ năng lực viết công việc mức B2.',
    },
    indicative_band: 'B2',
    skill_scores: { grammar_vocab: 100, reading: 100, pragmatics: 67, writing: 82 },
    strengths_vi: [
      'Làm chủ cấu trúc ngữ pháp và đọc hiểu B2–C1',
      'Bài viết email trình bày rõ ràng, đúng trọng tâm công việc',
    ],
    priority_gaps_vi: ['Tăng sắc thái ngoại giao trong câu phản xạ giao tiếp cấp quản lý'],
    overall_feedback_vi:
      'Bạn đạt kết quả rất ấn tượng ở bài đánh giá AI độc nhất (9/10 trắc nghiệm, Viết 82/100) ở mức B2.',
    evidence_disclaimer: 'preliminary_pending_teacher_confirmation',
  };
}

test('AI Unique Placement flow: 3-mode selector, zero pre-submit leak, active MCQ + Writing workspace, fallback retry to live AI grading, review tab, zero Navy and zero overflow', async ({
  page,
}) => {
  let assessmentVersion = 1;
  let started = false;
  let submitted = false;
  let gradingProvenance: 'objective_only_fallback' | 'ai_live' = 'objective_only_fallback';
  let responses: Record<string, 'a' | 'b' | 'c' | 'd'> = {};
  let writingDraft = '';
  let retryCalls = 0;
  let preSubmitAssessmentJson = '';

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf') {
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    }

    if (path === '/api/v1/student/first-conversation' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          available: true,
          step: 'portrait',
          offer_pending: true,
          answers: {
            goal: 'work',
            scenario_choice: 'work_presentation',
            capacity: { mode: 'known', days: 3, minutes: 20 },
          },
          goal_hint: null,
          guidance: null,
          proposal: null,
          version: 4,
          assessment_enabled: true,
          ai_assessment_available: true,
          assessment_mode: 'ai_unique',
          assessment_revision: submitted ? 1 : 0,
          assessment_pending: false,
          assessment_consent: false,
          assessment_satisfied: submitted,
          stage1_framework_id: null,
          ai_profile_summary: null,
        },
      });
    }

    if (path === '/api/v1/student/first-conversation/assessment' && req.method() === 'GET') {
      const payload = {
        mode: 'ai_unique',
        onboarding_step: 'portrait',
        onboarding_version: 4,
        blueprint: 'ai-placement-v1',
        ai_assessment_available: true,
        speaking_mode: 'unavailable',
        listening: null,
        deep_exam: null,
        ai_exam: started ? buildMockAiExam(submitted, responses) : null,
        speaking_prompt: 'Explain how you handle a tight project milestone change.',
        session: started
          ? {
              version: assessmentVersion,
              evidence_revision: submitted ? 1 : 0,
              listening_answers: {},
              listening_result: null,
              responses,
              flagged_questions: [],
              diagnostic_result: null,
              writing_draft: writingDraft,
              ai_evaluation: submitted ? buildMockEvaluation(gradingProvenance) : null,
              started_at: NOW,
              submitted_at: submitted ? NOW : null,
              consent: false,
              consent_matches_mode: false,
              speaking_status: 'not_started',
              speaking_result: null,
              can_upload: false,
            }
          : null,
      };
      if (started && !submitted) {
        preSubmitAssessmentJson = JSON.stringify(payload);
      }
      return route.fulfill({ json: payload });
    }

    if (path === '/api/v1/student/first-conversation/assessment' && req.method() === 'PATCH') {
      const body = req.postDataJSON() as Record<string, unknown>;
      if (body.action === 'start') {
        started = true;
      } else if (body.action === 'save_ai_draft') {
        responses = (body.responses as Record<string, 'a' | 'b' | 'c' | 'd'>) ?? responses;
        writingDraft = typeof body.writing_draft === 'string' ? body.writing_draft : writingDraft;
        assessmentVersion += 1;
      } else if (body.action === 'submit_ai_assessment') {
        responses = (body.responses as Record<string, 'a' | 'b' | 'c' | 'd'>) ?? responses;
        writingDraft = typeof body.writing_draft === 'string' ? body.writing_draft : writingDraft;
        submitted = true;
        assessmentVersion += 1;
      } else if (body.action === 'retry_ai_grading') {
        retryCalls += 1;
        gradingProvenance = 'ai_live';
        assessmentVersion += 1;
      }
      return route.fulfill({ status: 204 });
    }

    if (path === '/api/v1/student/pce/roadmap') {
      return route.fulfill({ json: { framework: null, modules: [], packages: [], notice: null } });
    }

    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student/bat-dau');

  // 1. Portrait step shows 3-mode selector with AI Unique as default
  const modeSelector = page.getByTestId('pce-assessment-mode-selector');
  await expect(modeSelector).toBeVisible();
  await expect(modeSelector.getByText('Đánh giá AI độc nhất', { exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: /Đánh giá AI độc nhất/ })).toBeChecked();

  await page.getByRole('link', { name: /Bắt đầu đánh giá AI độc nhất/ }).click();
  await expect(page).toHaveURL(/\/student\/bat-dau\/danh-gia$/);
  await expect(page.getByTestId('ai-unique-gateway')).toBeVisible();

  // 2. Start AI unique exam and assert zero pre-submit answer/explanation/translation leak
  await page.getByRole('button', { name: /Bắt đầu làm bài/ }).click();
  await expect(page.getByTestId('ai-assessment-workspace')).toBeVisible();
  await expect(page.getByTestId('ai-exam-theme-strip')).toContainText('Ngân hàng số');
  await expect(page.getByTestId('ai-exam-code')).toContainText('#A1B2C3D4');

  // Verify zero extra-heavy font weights (unslop-ui U19) inside active CBT exam workspace
  const heavyActiveNodes = await page.evaluate(
    () =>
      Array.from(document.querySelectorAll('[data-testid="ai-assessment-workspace"] *')).filter(
        (el) => Number(getComputedStyle(el).fontWeight) >= 800,
      ).length,
  );
  expect(heavyActiveNodes).toBe(0);

  expect(preSubmitAssessmentJson.includes('correct_answer')).toBe(false);
  expect(preSubmitAssessmentJson.includes('explanation_vi')).toBe(false);
  expect(preSubmitAssessmentJson.includes('translation_vi')).toBe(false);

  // 3. Answer Q1..Q10 across all 3 sections
  for (let i = 1; i <= 10; i++) {
    if (i === 5) {
      await expect(page.getByTestId('ai-reading-passage')).toContainText(
        'Two-Phase Payment Compliance Rollout',
      );
    }
    const choice = i === 10 ? 'b' : 'a';
    await page.locator(`input[type="radio"][value="${choice}"]`).first().check({ force: true });
    if (i < 10) {
      await page.getByRole('button', { name: 'Câu tiếp theo' }).click();
    } else {
      await page.getByRole('button', { name: /Sang Part 4: Viết/ }).click();
    }
  }

  // 4. Write English response & check live word counter
  await expect(page.getByTestId('ai-writing-card')).toBeVisible();
  const sampleEssay =
    'Dear partner, our compliance team is moving forward with the two-phase rollout to verify cross-border settlement logs accurately. We added a clearer escalation checklist for every regional coordinator. Please submit in Wednesday 4 PM so we can finalize approval on schedule.';
  await page.getByTestId('ai-writing-textarea').fill(sampleEssay);
  await expect(page.getByTestId('ai-writing-word-count')).toContainText('42 từ');

  // 5. Open submit confirmation dialog and verify ZERO Navy in .aw-shell and .aw-dialog
  await page.getByTestId('ai-writing-card').getByRole('button', { name: 'Nộp bài thi' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('10/10 câu trắc nghiệm');
  await expect(dialog).toContainText('42 từ tiếng Anh');
  expect(await countNavyElements(page, '.aw-shell, .aw-shell *, .aw-dialog, .aw-dialog *')).toBe(0);

  // 6. Submit -> lands in objective_only_fallback -> retry upgrades to live AI grading
  await dialog.getByRole('button', { name: 'Nộp bài thi' }).click();
  await expect(page.getByTestId('ai-results-view')).toBeVisible();
  await expect(page.getByTestId('ai-grading-provenance')).toContainText('Tạm chấm trắc nghiệm');

  await page.getByRole('button', { name: 'Chấm lại bài viết bằng AI' }).first().click();
  await expect.poll(() => retryCalls).toBe(1);
  await expect(page.getByTestId('ai-grading-provenance')).toContainText(
    'Chấm trực tiếp (nvidia/nemotron-3.5-super-vl-120b-a12b)',
  );
  await expect(page.getByTestId('ai-writing-score-badge')).toContainText('82/100 · B2');
  await expect(page.getByTestId('ai-writing-corrections')).toContainText(
    'submit by 4:00 P.M. on Wednesday',
  );
  expect(await countNavyElements(page, '.aw-shell, .aw-shell *')).toBe(0);
  const heavyResultsNodes = await page.evaluate(
    () =>
      Array.from(document.querySelectorAll('[data-testid="ai-results-view"] *')).filter(
        (el) => Number(getComputedStyle(el).fontWeight) >= 800,
      ).length,
  );
  expect(heavyResultsNodes).toBe(0);

  // 7. Review tab unlocks Vietnamese passage translation and per-question explanations
  await page.getByRole('tab', { name: /Đáp án và giải thích/ }).click();
  await expect(page.getByTestId('ai-review-workspace')).toBeVisible();
  await page.getByRole('button', { name: 'Hiện bản dịch tiếng Việt' }).click();
  await expect(page.getByText('Bản dịch tiếng Việt:')).toBeVisible();
  await expect(page.getByText('Giải thích:').first()).toBeVisible();

  // 8. Zero horizontal overflow on desktop 1440x900 and mobile 390x844
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
