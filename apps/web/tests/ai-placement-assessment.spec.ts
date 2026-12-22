import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const NOW = '2026-12-09T09:00:00.000Z';
const studentId = '11111111-1111-4111-8111-111111111111';
const generationIdV2 = 'a1b2c3d4-e5f6-4789-8abc-def012345678';
const generationIdV1 = 'b2c3d4e5-f6a7-4890-9bcd-ef0123456789';

const studentUser = {
  id: studentId,
  display_name: 'Học Viên Kiểm Thử',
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

async function countHeavyFontNodes(page: Page, rootTestId: string) {
  return page.evaluate(
    (testId) =>
      Array.from(document.querySelectorAll(`[data-testid="${testId}"] *`)).filter(
        (el) => Number(getComputedStyle(el).fontWeight) >= 800,
      ).length,
    rootTestId,
  );
}

async function expectNoOverflowAtViewports(page: Page, widths: readonly number[]) {
  for (const width of widths) {
    const height = width >= 1200 ? 900 : width >= 700 ? 1024 : width >= 380 ? 844 : 640;
    await page.setViewportSize({ width, height });
    const result = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(
      result.scrollWidth,
      `Horizontal overflow at ${width}px: scrollWidth=${result.scrollWidth} > innerWidth=${result.innerWidth}`,
    ).toBeLessThanOrEqual(result.innerWidth);
  }
}

type MockOption = 'a' | 'b' | 'c' | 'd';

function buildMockAiExamV2(revealReview: boolean, responses: Record<string, MockOption>) {
  const passages = [
    {
      id: 'p_cloze_1',
      kind: 'cloze' as const,
      label: 'Ghi chú bàn giao · Internal Note',
      heading: 'Weekly Compliance Handover Note',
      body:
        'Coordinators publish each sprint brief on Monday morning [1] regional teams can validate dependencies early. ' +
        'Members update one shared tracker [2] sending scattered attachments. ' +
        'All updated records are then distributed [3] partner offices before Friday.',
      translation_vi:
        'Điều phối viên phát hành bản tóm tắt mỗi sáng thứ Hai để các nhóm khu vực rà soát sớm, cập nhật trên bảng theo dõi chung thay vì gửi nhiều tệp rời và phân phối tới toàn bộ văn phòng đối tác.',
    },
    {
      id: 'p_cloze_2',
      kind: 'cloze' as const,
      label: 'Bản tin đồng bộ · Sync Bulletin',
      heading: 'Cross-Team Release Sync Bulletin',
      body:
        'Structured agendas help international teams coordinate much faster [1] ad-hoc threads. ' +
        'Every call closes with a brief summary, [2] keeps action owners aligned across time zones. ' +
        'Notes are archived within two hours [3] each review concludes.',
      translation_vi:
        'Chương trình họp rõ ràng giúp các nhóm phối hợp nhanh hơn hẳn chuỗi tin nhắn rời rạc, chốt đầu việc rõ ràng và lưu biên bản trong vòng hai giờ sau khi kết thúc.',
    },
    {
      id: 'p_single_1',
      kind: 'single' as const,
      label: 'Thông báo nội bộ · Operations Brief',
      heading: 'Two-Phase Payment Compliance Rollout',
      body:
        'Our fintech compliance unit is preparing a two-phase rollout to strengthen cross-border settlement checks. ' +
        'Because the initial onboarding manual lacked clear escalation dates, coordinators added an explicit handover table. ' +
        'Splitting verification into two short sprints lets specialists validate logs without delaying the launch. ' +
        'Regional leads must submit their status confirmation by 4:00 P.M. Wednesday.',
      translation_vi:
        'Bộ phận tuân thủ triển khai kiểm tra thanh toán xuyên biên giới theo hai đợt ngắn nhằm xác thực log mà không làm trễ lịch ra mắt và yêu cầu xác nhận trước 16:00 thứ Tư.',
    },
    {
      id: 'p_single_2',
      kind: 'single' as const,
      label: 'Báo cáo thử nghiệm · Pilot Digest',
      heading: 'Structured Exception Tracker Evaluation',
      body:
        'During the six-week pilot across four hubs, average exception turnaround dropped from forty-two hours to nineteen hours after teams adopted one structured ticket form. ' +
        'However, auditors noted that twelve percent of closed tickets still omitted root-cause tags needed for quarterly forecasting. ' +
        'Before scaling in January, product leads will add a mandatory two-field verification check.',
      translation_vi:
        'Trong 6 tuần thử nghiệm, thời gian xử lý giảm từ 42 giờ xuống 19 giờ nhờ biểu mẫu thống nhất, nhưng kiểm toán lưu ý 12% phiếu còn thiếu nhãn nguyên nhân gốc nên sẽ bổ sung bước kiểm tra bắt buộc.',
    },
    {
      id: 'p_double_a',
      kind: 'double_a' as const,
      group_key: 'double_1',
      label: 'Lịch trình gốc · Forum Schedule',
      heading: 'Friday Partner Forum Agenda',
      body:
        '08:30 — Registration and printed briefing packs at Harbor Hall Room 4B.\n' +
        '09:00 — Session 1 led by Daniel Sato on Q4 settlement readiness.\n' +
        '10:30 — Session 2 live Q&A with regional account managers.',
      translation_vi:
        'Lịch ban đầu: 08:30 nhận tài liệu in tại Phòng 4B; 09:00 Phiên 1 do Daniel Sato chủ trì; 10:30 Phiên 2 hỏi đáp trực tiếp.',
    },
    {
      id: 'p_double_b',
      kind: 'double_b' as const,
      group_key: 'double_1',
      label: 'Email cập nhật · Logistics Update',
      heading: 'Venue Update for Friday Partner Forum',
      body:
        'Due to higher registration, both Friday sessions have moved from Room 4B to Riverview Auditorium on Floor 2. ' +
        'Printed packs are canceled following last night’s checklist revision; please download the annotated PDF from the portal before 08:45.',
      translation_vi:
        'Do lượng đăng ký tăng, cả hai phiên chuyển từ Phòng 4B sang Hội trường Riverview tầng 2. Tài liệu giấy bị hủy; người tham dự tải PDF trước 08:45.',
    },
  ];

  const questions: Array<{
    id: string;
    order_index: number;
    section: 'grammar_vocab' | 'cloze' | 'reading_single' | 'reading_double' | 'pragmatics';
    cefr: 'A2' | 'B1' | 'B2' | 'C1';
    passage_id?: string;
    context_line?: string;
    prompt: string;
    options: Array<{ key: MockOption; text: string }>;
    correct: MockOption;
    explanation_vi: string;
  }> = [
    // Part 1: 8 grammar_vocab (q1..q8)
    ...[
      {
        cefr: 'A2' as const,
        prompt: 'During yesterday’s compliance briefing, the team ______ the updated checklist.',
        options: ['reviewed', 'reviewing', 'was review', 'reviews to'],
        exp: 'Mốc "yesterday" dùng quá khứ đơn "reviewed".',
      },
      {
        cefr: 'A2' as const,
        prompt: 'All revised settlement forms must be uploaded ______ Friday afternoon.',
        options: ['by', 'since', 'among', 'between'],
        exp: 'Giới từ "by" chỉ hạn chót trước một mốc thời gian.',
      },
      {
        cefr: 'B1' as const,
        prompt: 'We need a ______ deployment plan before signing off with clients.',
        options: ['reliable', 'reliably', 'reliance', 'rely'],
        exp: 'Trước danh từ cần tính từ "reliable".',
      },
      {
        cefr: 'B1' as const,
        prompt: '______ the test server paused briefly, analysts finished the audit on time.',
        options: ['Although', 'Despite', 'Because of', 'During'],
        exp: 'Trước mệnh đề đầy đủ chỉ sự nhượng bộ dùng "Although".',
      },
      {
        cefr: 'B2' as const,
        prompt: 'Had the product lead noticed the mismatch earlier, we ______ the release on time.',
        options: ['would have shipped', 'will ship', 'shipped', 'would shipping'],
        exp: 'Đảo ngữ điều kiện loại 3 đi với "would have + V3".',
      },
      {
        cefr: 'B2' as const,
        prompt: 'Coordinators agreed to ______ temporary buffers into the rollout schedule.',
        options: ['build', 'say', 'happen', 'arrive'],
        exp: '"Build buffers into a schedule" là collocation tự nhiên.',
      },
      {
        cefr: 'C1' as const,
        prompt: 'To ______ operational risk during peak traffic, engineers added failover nodes.',
        options: ['mitigate', 'provoke', 'accumulate', 'postpone'],
        exp: '"Mitigate risk" là cụm chuẩn C1 mang nghĩa giảm thiểu rủi ro.',
      },
      {
        cefr: 'C1' as const,
        prompt: 'Not until the second sprint closed ______ the underlying billing mismatch.',
        options: [
          'did the auditors uncover',
          'the auditors uncovered',
          'have uncovered auditors',
          'the auditors did uncover',
        ],
        exp: 'Đảo ngữ phủ định "Not until ... + did + S + V".',
      },
    ].map((item, idx) => ({
      id: `q${idx + 1}`,
      order_index: idx + 1,
      section: 'grammar_vocab' as const,
      cefr: item.cefr,
      prompt: item.prompt,
      options: (['a', 'b', 'c', 'd'] as const).map((key, oIdx) => ({
        key,
        text: item.options[oIdx] ?? '',
      })),
      correct: 'a' as const,
      explanation_vi: item.exp,
    })),

    // Part 2: 6 cloze (q9..q14: 3 for p_cloze_1, 3 for p_cloze_2)
    ...[
      {
        pid: 'p_cloze_1',
        blank: 1,
        cefr: 'A2' as const,
        opts: ['so that', 'unless', 'because of', 'whereas'],
        exp: '"So that" mở đầu mệnh đề chỉ mục đích.',
      },
      {
        pid: 'p_cloze_1',
        blank: 2,
        cefr: 'B1' as const,
        opts: ['instead of', 'in order to', 'as soon as', 'even though'],
        exp: 'Trước danh động từ chỉ sự thay thế dùng "instead of".',
      },
      {
        pid: 'p_cloze_1',
        blank: 3,
        cefr: 'B2' as const,
        opts: ['across', 'until', 'despite', 'beside'],
        exp: '"Distributed across partner offices" diễn tả phạm vi phân phối.',
      },
      {
        pid: 'p_cloze_2',
        blank: 1,
        cefr: 'B1' as const,
        opts: ['than', 'that', 'from', 'as'],
        exp: 'So sánh hơn "faster than" dùng "than".',
      },
      {
        pid: 'p_cloze_2',
        blank: 2,
        cefr: 'B2' as const,
        opts: ['which', 'who', 'where', 'what'],
        exp: '"Which" sau dấu phẩy thay cho cả mệnh đề trước.',
      },
      {
        pid: 'p_cloze_2',
        blank: 3,
        cefr: 'C1' as const,
        opts: ['after', 'during', 'without', 'despite'],
        exp: '"Within two hours after" chỉ thời gian ngay sau sự kiện.',
      },
    ].map((item, idx) => ({
      id: `q${9 + idx}`,
      order_index: 9 + idx,
      section: 'cloze' as const,
      cefr: item.cefr,
      passage_id: item.pid,
      prompt: `Select the best expression to complete blank [${item.blank}] in the passage.`,
      options: (['a', 'b', 'c', 'd'] as const).map((key, oIdx) => ({
        key,
        text: item.opts[oIdx] ?? '',
      })),
      correct: 'a' as const,
      explanation_vi: item.exp,
    })),

    // Part 3: 8 reading_single (q15..q22: 4 for p_single_1, 4 for p_single_2)
    ...[
      {
        pid: 'p_single_1',
        cefr: 'A2' as const,
        prompt: 'By what time should regional leads submit their status confirmation?',
        opts: ['By 4:00 P.M. Wednesday', 'On Sunday morning', 'Next quarter', 'Friday midnight'],
        exp: 'Đoạn 1 nêu hạn chót là 4:00 P.M. Wednesday.',
      },
      {
        pid: 'p_single_1',
        cefr: 'B1' as const,
        prompt: 'Why did coordinators divide verification into two short sprints?',
        opts: [
          'To validate logs without delaying the launch',
          'To cancel international accounts',
          'To reduce team headcount',
          'To postpone training until winter',
        ],
        exp: 'Chia hai đợt giúp xác thực log mà không làm trễ ra mắt.',
      },
      {
        pid: 'p_single_1',
        cefr: 'B2' as const,
        prompt: 'What was missing from the initial onboarding manual?',
        opts: [
          'Clear escalation dates',
          'Ten language translations',
          'Office supply inventories',
          'Travel expense policies',
        ],
        exp: 'Đoạn văn nêu "lacked clear escalation dates".',
      },
      {
        pid: 'p_single_1',
        cefr: 'C1' as const,
        prompt: 'What is the main purpose of adding the handover table?',
        opts: [
          'To clarify responsibility timelines during escalation',
          'To replace cross-border settlement checks',
          'To eliminate weekly regional reports',
          'To delay partner onboarding by one month',
        ],
        exp: 'Bảng bàn giao nhằm làm rõ mốc phụ trách khi xử lý sự cố.',
      },
      {
        pid: 'p_single_2',
        cefr: 'A2' as const,
        prompt: 'What was the average exception turnaround after adopting the structured form?',
        opts: ['Nineteen hours', 'Forty-two hours', 'Six weeks', 'Twelve hours'],
        exp: 'Thời gian giảm từ 42 giờ xuống 19 giờ.',
      },
      {
        pid: 'p_single_2',
        cefr: 'B1' as const,
        prompt: 'What helped the four hubs process exceptions more quickly?',
        opts: [
          'Adopting one structured ticket form',
          'Hiring twelve new auditors',
          'Canceling quarterly forecasts',
          'Moving back to informal chat threads',
        ],
        exp: 'Nhóm chuyển sang một biểu mẫu ticket thống nhất.',
      },
      {
        pid: 'p_single_2',
        cefr: 'B2' as const,
        prompt: 'What concern did auditors raise after reviewing the pilot?',
        opts: [
          'Twelve percent of closed tickets lacked root-cause tags',
          'Turnaround increased past forty-two hours',
          'Two hubs refused to join the pilot',
          'The portal went offline in January',
        ],
        exp: 'Kiểm toán viên nêu 12% phiếu đóng thiếu nhãn nguyên nhân gốc.',
      },
      {
        pid: 'p_single_2',
        cefr: 'C1' as const,
        prompt:
          'Why will product leads add a mandatory two-field verification check before January?',
        opts: [
          'To keep root-cause forecasting data complete before full scaling',
          'To remove structured ticket forms permanently',
          'To extend pilot testing for another year',
          'To let teams skip escalation logging',
        ],
        exp: 'Bước kiểm tra bắt buộc giúp đảm bảo đủ dữ liệu dự báo trước khi mở rộng.',
      },
    ].map((item, idx) => ({
      id: `q${15 + idx}`,
      order_index: 15 + idx,
      section: 'reading_single' as const,
      cefr: item.cefr,
      passage_id: item.pid,
      prompt: item.prompt,
      options: (['a', 'b', 'c', 'd'] as const).map((key, oIdx) => ({
        key,
        text: item.opts[oIdx] ?? '',
      })),
      correct: 'a' as const,
      explanation_vi: item.exp,
    })),

    // Part 4a: 4 reading_double (q23..q26 referencing p_double_a)
    ...[
      {
        cefr: 'B1' as const,
        prompt: 'Based on both documents, where will Daniel Sato lead Session 1 on Friday?',
        opts: [
          'Riverview Auditorium on Floor 2',
          'Harbor Hall Room 4B',
          'Regional Training Annex',
          'The Ground Floor Lobby',
        ],
        exp: 'Email cập nhật ở Văn bản 2 chuyển địa điểm sang Riverview Auditorium tầng 2.',
      },
      {
        cefr: 'B2' as const,
        prompt: 'Which item from the original agenda was canceled in the logistics update?',
        opts: [
          'Printed briefing packs at 08:30',
          'Session 2 live Q&A at 10:30',
          'Daniel Sato’s Q4 briefing',
          'Portal access for regional managers',
        ],
        exp: 'Văn bản 2 thông báo hủy phát tài liệu bản in.',
      },
      {
        cefr: 'B2' as const,
        prompt: 'What should attendees do before 08:45 on Friday according to both texts?',
        opts: [
          'Download the annotated PDF and proceed to Floor 2',
          'Collect printed folders in Room 4B',
          'Reschedule Session 1 to afternoon',
          'Email Daniel Sato for a paper handout',
        ],
        exp: 'Người tham dự tải PDF trước 08:45 và đến Hội trường Riverview tầng 2.',
      },
      {
        cefr: 'C1' as const,
        prompt: 'What is implied about the checklist revision mentioned in the email?',
        opts: [
          'It happened too late to print updated packs before Friday morning',
          'It canceled the Q&A with account managers',
          'It reduced registration numbers for Session 1',
          'It moved the forum to next quarter',
        ],
        exp: 'Bản sửa mới diễn ra tối hôm trước nên không kịp in tài liệu giấy.',
      },
    ].map((item, idx) => ({
      id: `q${23 + idx}`,
      order_index: 23 + idx,
      section: 'reading_double' as const,
      cefr: item.cefr,
      passage_id: 'p_double_a',
      prompt: item.prompt,
      options: (['a', 'b', 'c', 'd'] as const).map((key, oIdx) => ({
        key,
        text: item.opts[oIdx] ?? '',
      })),
      correct: 'a' as const,
      explanation_vi: item.exp,
    })),

    // Part 4b: 4 pragmatics (q27..q30)
    ...[
      {
        cefr: 'A2' as const,
        ctx: 'Manager: "Could you walk me through the updated payment rollout?"',
        prompt: 'Which reply is the most natural and helpful?',
        opts: [
          'Sure, let me highlight the two milestones first and take your questions.',
          'Yes, I walked past the office park this morning.',
          'No, the printer is on the third floor.',
          'Thank you for bringing lunch yesterday.',
        ],
        exp: '"Walk someone through" nghĩa là trình bày từng bước rõ ràng.',
      },
      {
        cefr: 'B1' as const,
        ctx: 'Partner: "We are worried that extra checks could delay Thursday sign-off."',
        prompt: 'How should you respond constructively?',
        opts: [
          'I understand the concern—we will run priority checks today so Thursday stays on track.',
          'You should stop emailing us before Thursday.',
          'That issue belongs only to your department.',
          'Let us skip all checks indefinitely.',
        ],
        exp: 'Ghi nhận lo ngại và nêu phương án ưu tiên cụ thể.',
      },
      {
        cefr: 'B2' as const,
        ctx: 'Director: "What trade-off should we watch if we accelerate launch by one week?"',
        prompt: 'Which reply communicates executive nuance clearly?',
        opts: [
          'Launching sooner captures Q4 demand, though we should keep a QA buffer for edge cases.',
          'Everything is flawless so no trade-offs exist.',
          'I misplaced the document from last autumn.',
          'Maybe the weather forecast will decide.',
        ],
        exp: 'Cân bằng giữa lợi ích kinh doanh và dự phòng kiểm định chất lượng.',
      },
      {
        cefr: 'C1' as const,
        ctx: 'Sponsor: "Why wait until January if pilot turnaround already dropped to nineteen hours?"',
        prompt: 'Which reply defends data quality tactfully?',
        opts: [
          'The speed gain is encouraging, yet closing missing root-cause tags now prevents forecasting errors after launch.',
          'Because you clearly skipped paragraph two of the digest.',
          'Nineteen hours is meaningless so let us stop the pilot.',
          'We simply prefer waiting until next summer regardless of data.',
        ],
        exp: 'Ghi nhận kết quả thử nghiệm và giải thích trực diện lợi ích quản trị rủi ro.',
      },
    ].map((item, idx) => ({
      id: `q${27 + idx}`,
      order_index: 27 + idx,
      section: 'pragmatics' as const,
      cefr: item.cefr,
      context_line: item.ctx,
      prompt: item.prompt,
      options: (['a', 'b', 'c', 'd'] as const).map((key, oIdx) => ({
        key,
        text: item.opts[oIdx] ?? '',
      })),
      correct: 'a' as const,
      explanation_vi: item.exp,
    })),
  ];

  const writingTasks = [
    {
      id: 'task1' as const,
      weight: 0.4,
      title_vi: 'Task 1 · Viết email cập nhật tiến độ tuân thủ',
      scenario_context_vi:
        'Bạn phụ trách điều phối kiểm định tuân thủ và cần gửi cập nhật ngắn bằng tiếng Anh cho đối tác.',
      prompt_en:
        'Write a 50–120 word English email explaining the two-phase rollout status, one priority risk check, and the Wednesday 4:00 P.M. deadline.',
      instruction_vi: 'Viết 50–120 từ tiếng Anh rõ bối cảnh, ưu tiên và mốc thời gian.',
      min_words: 50,
      max_words: 120,
      rubric_focus: [
        'Nêu đủ tiến độ hai giai đoạn và mốc hạn thứ Tư',
        'Văn phong lịch sự, mạch lạc',
        'Từ vựng và ngữ pháp chính xác',
      ],
    },
    {
      id: 'task2' as const,
      weight: 0.6,
      title_vi: 'Task 2 · Nêu quan điểm về tốc độ và kiểm định chất lượng',
      scenario_context_vi:
        'Trình bày quan điểm của bạn về việc cân bằng giữa tốc độ ra mắt và độ chính xác dữ liệu.',
      prompt_en:
        'Write a 100–220 word English paragraph discussing whether teams should prioritize faster rollout or stricter data verification before scaling. Give two concrete reasons and acknowledge one counterargument.',
      instruction_vi: 'Viết 100–220 từ nêu rõ lập trường, 2 dẫn chứng và 1 góc nhìn phản biện.',
      min_words: 100,
      max_words: 220,
      rubric_focus: [
        'Lập trường rõ ràng, bám sát yêu cầu đánh đổi',
        'Liên kết ý chặt chẽ bằng từ nối hợp lý',
        'Đa dạng cấu trúc câu và từ vựng chuẩn xác',
      ],
    },
  ];

  const primarySinglePassage = passages[2] ?? passages[0];
  const primaryWritingTask = writingTasks[0];

  return {
    version: 'ai-placement-v2' as const,
    generation_id: generationIdV2,
    generated_at: NOW,
    provenance: 'ai_live' as const,
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    theme_label: 'Ngân hàng số & vận hành tài chính · điều chỉnh mốc tiến độ',
    recommended_minutes: 25,
    total_questions: 30,
    passages: passages.map((p) => ({
      id: p.id,
      kind: p.kind,
      ...(p.group_key ? { group_key: p.group_key } : {}),
      label: p.label,
      heading: p.heading,
      body: p.body,
      ...(revealReview ? { translation_vi: p.translation_vi } : {}),
    })),
    reading_passage: {
      label: primarySinglePassage?.label ?? '',
      heading: primarySinglePassage?.heading ?? '',
      body: primarySinglePassage?.body ?? '',
      ...(revealReview && primarySinglePassage
        ? { translation_vi: primarySinglePassage.translation_vi }
        : {}),
    },
    questions: questions.map((q) => ({
      id: q.id,
      order_index: q.order_index,
      section: q.section,
      cefr: q.cefr,
      ...(q.passage_id ? { passage_id: q.passage_id } : {}),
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
    writing_tasks: writingTasks,
    writing_task: primaryWritingTask,
  };
}

function buildMockEvaluationV2(provenance: 'objective_only_fallback' | 'ai_live') {
  const baseSections = [
    { section: 'grammar_vocab', label: 'Ngữ pháp & Từ vựng', correct: 8, total: 8, percent: 100 },
    { section: 'cloze', label: 'Điền đoạn văn', correct: 6, total: 6, percent: 100 },
    {
      section: 'reading_single',
      label: 'Đọc hiểu văn bản đơn',
      correct: 8,
      total: 8,
      percent: 100,
    },
    { section: 'reading_double', label: 'Đọc hiểu văn bản kép', correct: 3, total: 4, percent: 75 },
    { section: 'pragmatics', label: 'Giao tiếp tình huống', correct: 3, total: 4, percent: 75 },
  ];
  const baseCefr = [
    { band: 'A1_A2', correct: 8, total: 8, percent: 100 },
    { band: 'B1', correct: 8, total: 8, percent: 100 },
    { band: 'B2', correct: 7, total: 8, percent: 88 },
    { band: 'C1', correct: 5, total: 6, percent: 83 },
  ];

  if (provenance === 'objective_only_fallback') {
    return {
      version: 'ai-placement-v2',
      provenance: 'objective_only_fallback',
      provider: 'deterministic_objective',
      model: 'objective_scorer',
      graded_at: NOW,
      generation_id: generationIdV2,
      theme_label: 'Ngân hàng số & vận hành tài chính · điều chỉnh mốc tiến độ',
      elapsed_seconds: 620,
      total_correct: 28,
      total_questions: 30,
      total_percent: 93,
      section_breakdown: baseSections,
      cefr_breakdown: baseCefr,
      writing: {
        status: 'pending_ai_retry',
        word_count: 160,
        score: null,
        cefr: null,
        criteria: null,
        tasks: [
          {
            task_id: 'task1',
            title_vi: 'Task 1 · Viết email cập nhật tiến độ tuân thủ',
            weight: 0.4,
            status: 'pending_ai_retry',
            word_count: 54,
            score: null,
            cefr: null,
            criteria: null,
            feedback_vi: 'Task 1 đã được lưu và đang chờ chấm chi tiết.',
          },
          {
            task_id: 'task2',
            title_vi: 'Task 2 · Nêu quan điểm về tốc độ và kiểm định chất lượng',
            weight: 0.6,
            status: 'pending_ai_retry',
            word_count: 106,
            score: null,
            cefr: null,
            criteria: null,
            feedback_vi: 'Task 2 đã được lưu và đang chờ chấm chi tiết.',
          },
        ],
        corrections: [],
        feedback_vi: 'Cả hai bài viết đã được lưu. Chọn chấm lại để nhận điểm 4 tiêu chí.',
      },
      indicative_band: 'B2',
      skill_scores: {
        grammar_vocab: 100,
        cloze: 100,
        reading_single: 100,
        reading_double: 75,
        reading: 92,
        pragmatics: 75,
        writing: null,
      },
      strengths_vi: ['Nắm chắc ngữ pháp, điền đoạn và đọc hiểu văn bản đơn (22/22 câu)'],
      priority_gaps_vi: ['Cần chú ý suy luận liên văn bản và sắc thái phản hồi C1'],
      overall_feedback_vi: 'Bạn đạt 28/30 câu trắc nghiệm (93%), trình độ sơ bộ B2.',
      evidence_disclaimer: 'preliminary_pending_teacher_confirmation',
    };
  }

  return {
    version: 'ai-placement-v2',
    provenance: 'ai_live',
    provider: 'openai_compatible',
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    graded_at: NOW,
    generation_id: generationIdV2,
    theme_label: 'Ngân hàng số & vận hành tài chính · điều chỉnh mốc tiến độ',
    elapsed_seconds: 620,
    total_correct: 28,
    total_questions: 30,
    total_percent: 93,
    section_breakdown: baseSections,
    cefr_breakdown: baseCefr,
    writing: {
      status: 'scored',
      word_count: 160,
      score: 84,
      cefr: 'B2',
      criteria: {
        task_achievement: { score: 86, note_vi: 'Trả lời đầy đủ yêu cầu ở cả Task 1 và Task 2.' },
        coherence: { score: 84, note_vi: 'Lập luận mạch lạc, phân tách ý và kết luận rõ ràng.' },
        lexical_resource: {
          score: 82,
          note_vi: 'Dùng tốt từ vựng vận hành và tuân thủ trong ngữ cảnh thực tế.',
        },
        grammar_accuracy: {
          score: 84,
          note_vi: 'Cấu trúc câu ổn định, chỉ cần chỉnh nhỏ giới từ chỉ thời gian.',
        },
      },
      tasks: [
        {
          task_id: 'task1',
          title_vi: 'Task 1 · Viết email cập nhật tiến độ tuân thủ',
          weight: 0.4,
          status: 'scored',
          word_count: 54,
          score: 81,
          cefr: 'B2',
          criteria: {
            task_achievement: { score: 84, note_vi: 'Nêu đủ tiến độ 2 giai đoạn và hạn thứ Tư.' },
            coherence: { score: 82, note_vi: 'Bố cục email ngắn gọn, chuyển ý hợp lý.' },
            lexical_resource: { score: 78, note_vi: 'Từ vựng đúng ngữ cảnh công việc.' },
            grammar_accuracy: { score: 80, note_vi: 'Cần sửa giới từ thời gian trước ngày.' },
          },
          feedback_vi: 'Email ngắn gọn, lịch sự và truyền đạt đủ mốc kiểm tra tuân thủ.',
        },
        {
          task_id: 'task2',
          title_vi: 'Task 2 · Nêu quan điểm về tốc độ và kiểm định chất lượng',
          weight: 0.6,
          status: 'scored',
          word_count: 106,
          score: 86,
          cefr: 'C1',
          criteria: {
            task_achievement: {
              score: 88,
              note_vi: 'Nêu rõ lập trường kèm 2 dẫn chứng và 1 phản biện ngắn.',
            },
            coherence: { score: 86, note_vi: 'Dùng từ nối lập luận rõ giữa hai vế đánh đổi.' },
            lexical_resource: { score: 85, note_vi: 'Từ vựng phân tích sắc nét và ít lặp.' },
            grammar_accuracy: { score: 85, note_vi: 'Sử dụng mệnh đề phụ và câu ghép chắc tay.' },
          },
          feedback_vi: 'Đoạn lập luận cân bằng giữa tốc độ triển khai và chất lượng dữ liệu.',
        },
      ],
      corrections: [
        {
          task_id: 'task1',
          original: 'submit in Wednesday 4 PM',
          improved: 'submit by 4:00 P.M. on Wednesday',
          reason_vi: 'Dùng "by + giờ + on + thứ" để diễn đạt hạn chót tự nhiên.',
        },
        {
          task_id: 'task2',
          original: 'helps teams avoid big mistake',
          improved: 'enables teams to prevent costly forecasting errors',
          reason_vi: 'Chọn cụm động từ và danh từ cụ thể hơn trong văn phong lập luận.',
        },
      ],
      feedback_vi: 'Cả hai bài Viết thể hiện năng lực diễn đạt tốt ở mức B2–C1.',
    },
    indicative_band: 'B2',
    skill_scores: {
      grammar_vocab: 100,
      cloze: 100,
      reading_single: 100,
      reading_double: 75,
      reading: 92,
      pragmatics: 75,
      writing: 84,
    },
    strengths_vi: [
      'Đạt 28/30 câu trắc nghiệm (93%), vững ngữ pháp và đọc hiểu',
      'Task 2 lập luận cân bằng và có ví dụ cụ thể (86/100)',
    ],
    priority_gaps_vi: ['Rà soát kỹ chi tiết suy luận liên văn bản ở Part 4'],
    overall_feedback_vi:
      'Kết quả bài kiểm tra đầu vào ghi nhận trình độ sơ bộ B2 (28/30 trắc nghiệm, Viết 84/100).',
    evidence_disclaimer: 'preliminary_pending_teacher_confirmation',
  };
}

function buildLegacyV1ExamAndEvaluation() {
  const passage = {
    id: 'p_v1_reading',
    kind: 'single' as const,
    label: 'Thông báo nội bộ · Legacy Memo',
    heading: 'Legacy Compliance Update',
    body: 'Regional leads must confirm settlement logs by 4:00 P.M. Wednesday before the phase-two launch.',
    translation_vi: 'Các trưởng nhóm khu vực cần xác nhận nhật ký thanh toán trước 16:00 thứ Tư.',
  };
  const questions = Array.from({ length: 10 }, (_, idx) => {
    const num = idx + 1;
    const section = num <= 4 ? 'grammar_vocab' : num <= 7 ? 'reading' : 'pragmatics';
    return {
      id: `q${num}`,
      order_index: num,
      section,
      cefr: num <= 3 ? 'A2' : num <= 6 ? 'B1' : num <= 9 ? 'B2' : 'C1',
      ...(section === 'reading' ? { passage_id: 'p_v1_reading' } : {}),
      ...(section === 'pragmatics' ? { context_line: 'Colleague: "Is the checklist ready?"' } : {}),
      prompt: `Legacy question ${num} prompt text`,
      options: [
        { key: 'a', text: 'Correct choice' },
        { key: 'b', text: 'Distractor B' },
        { key: 'c', text: 'Distractor C' },
        { key: 'd', text: 'Distractor D' },
      ],
      review: {
        user_answer: num === 10 ? 'b' : 'a',
        correct_answer: 'a',
        is_correct: num !== 10,
        explanation_vi: `Giải thích cho câu legacy ${num}.`,
      },
    };
  });

  return {
    exam: {
      version: 'ai-placement-v1',
      generation_id: generationIdV1,
      generated_at: NOW,
      provenance: 'ai_live',
      model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
      theme_label: 'Hồ sơ cũ 10 câu · vận hành tài chính',
      recommended_minutes: 10,
      total_questions: 10,
      passages: [passage],
      reading_passage: {
        label: passage.label,
        heading: passage.heading,
        body: passage.body,
        translation_vi: passage.translation_vi,
      },
      questions,
      writing_tasks: [
        {
          id: 'task1',
          weight: 1,
          title_vi: 'Viết email cập nhật ngắn (v1)',
          scenario_context_vi: 'Gửi cập nhật tiến độ cho đối tác.',
          prompt_en: 'Write a short email confirming the Wednesday deadline.',
          instruction_vi: 'Viết 30–150 từ tiếng Anh.',
          min_words: 30,
          max_words: 150,
          rubric_focus: ['Đúng trọng tâm', 'Mạch lạc'],
        },
      ],
      writing_task: {
        id: 'task1',
        weight: 1,
        title_vi: 'Viết email cập nhật ngắn (v1)',
        scenario_context_vi: 'Gửi cập nhật tiến độ cho đối tác.',
        prompt_en: 'Write a short email confirming the Wednesday deadline.',
        instruction_vi: 'Viết 30–150 từ tiếng Anh.',
        min_words: 30,
        max_words: 150,
        rubric_focus: ['Đúng trọng tâm', 'Mạch lạc'],
      },
    },
    evaluation: {
      version: 'ai-placement-v1',
      provenance: 'ai_live',
      provider: 'openai_compatible',
      model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
      graded_at: NOW,
      generation_id: generationIdV1,
      theme_label: 'Hồ sơ cũ 10 câu · vận hành tài chính',
      elapsed_seconds: 210,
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
        { section: 'pragmatics', label: 'Giao tiếp tình huống', correct: 2, total: 3, percent: 67 },
      ],
      cefr_breakdown: [
        { band: 'A1_A2', correct: 3, total: 3, percent: 100 },
        { band: 'B1', correct: 3, total: 3, percent: 100 },
        { band: 'B2', correct: 3, total: 3, percent: 100 },
        { band: 'C1', correct: 0, total: 1, percent: 0 },
      ],
      writing: {
        status: 'scored',
        word_count: 38,
        score: 82,
        cefr: 'B2',
        criteria: {
          task_achievement: { score: 84, note_vi: 'Trả lời đủ ý chính.' },
          coherence: { score: 82, note_vi: 'Mạch lạc.' },
          lexical_resource: { score: 80, note_vi: 'Từ vựng rõ ràng.' },
          grammar_accuracy: { score: 82, note_vi: 'Ngữ pháp ổn định.' },
        },
        corrections: [],
        feedback_vi: 'Bài viết ngắn rõ ý ở mức B2.',
      },
      indicative_band: 'B2',
      skill_scores: { grammar_vocab: 100, reading: 100, pragmatics: 67, writing: 82 },
      strengths_vi: ['Đạt 9/10 câu trắc nghiệm'],
      priority_gaps_vi: ['Cải thiện phản hồi giao tiếp mức C1'],
      overall_feedback_vi: 'Hồ sơ cũ 10 câu đạt trình độ sơ bộ B2.',
      evidence_disclaimer: 'preliminary_pending_teacher_confirmation',
    },
  };
}

test('AI Placement v2 full flow: clean onboarding, 5-Part gateway, 30 MCQ (Part 1-4) + Dual Writing (Part 5), zero leak, fallback retry, TRF zero model slug, 30-item review, zero Navy/heavy/overflow at 1440/768/390/320', async ({
  page,
}) => {
  let assessmentVersion = 1;
  let started = false;
  let submitted = false;
  let gradingProvenance: 'objective_only_fallback' | 'ai_live' = 'objective_only_fallback';
  let responses: Record<string, MockOption> = {};
  let writingDraft = '';
  let writingDrafts: { task1: string; task2: string } = { task1: '', task2: '' };
  let lastSavedDrafts: { task1?: string; task2?: string } | null = null;
  let submittedDraftsPayload: { task1?: string; task2?: string } | null = null;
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
        blueprint: 'ai-placement-v2',
        ai_assessment_available: true,
        speaking_mode: 'unavailable',
        listening: null,
        deep_exam: null,
        ai_exam: started ? buildMockAiExamV2(submitted, responses) : null,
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
              writing_drafts: writingDrafts,
              ai_evaluation: submitted ? buildMockEvaluationV2(gradingProvenance) : null,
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
        responses = (body.responses as Record<string, MockOption>) ?? responses;
        writingDraft = typeof body.writing_draft === 'string' ? body.writing_draft : writingDraft;
        if (body.writing_drafts && typeof body.writing_drafts === 'object') {
          const wd = body.writing_drafts as { task1?: string; task2?: string };
          lastSavedDrafts = wd;
          writingDrafts = {
            task1: wd.task1 ?? writingDrafts.task1,
            task2: wd.task2 ?? writingDrafts.task2,
          };
        }
        assessmentVersion += 1;
      } else if (body.action === 'submit_ai_assessment') {
        responses = (body.responses as Record<string, MockOption>) ?? responses;
        writingDraft = typeof body.writing_draft === 'string' ? body.writing_draft : writingDraft;
        if (body.writing_drafts && typeof body.writing_drafts === 'object') {
          const wd = body.writing_drafts as { task1?: string; task2?: string };
          submittedDraftsPayload = wd;
          writingDrafts = {
            task1: wd.task1 ?? writingDrafts.task1,
            task2: wd.task2 ?? writingDrafts.task2,
          };
        }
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

  // 1. Portrait step shows clean 3-mode selector with "Kiểm tra năng lực đầu vào"
  const modeSelector = page.getByTestId('pce-assessment-mode-selector');
  await expect(modeSelector).toBeVisible();
  await expect(modeSelector.getByText('Kiểm tra năng lực đầu vào', { exact: true })).toBeVisible();
  await expect(modeSelector.getByText('30 câu + 2 bài Viết · ~25 phút')).toBeVisible();
  await expect(page.getByRole('radio', { name: /Kiểm tra năng lực đầu vào/ })).toBeChecked();

  await page.getByRole('link', { name: /Bắt đầu kiểm tra đầu vào/ }).click();
  await expect(page).toHaveURL(/\/student\/bat-dau\/danh-gia$/);

  // 2. 5-Part Gateway table & zero AI-slop
  const gateway = page.getByTestId('ai-unique-gateway');
  await expect(gateway).toBeVisible();
  await expect(gateway).toContainText('30 câu trắc nghiệm');
  await expect(gateway).toContainText('2 bài Viết (Task 1 & Task 2)');
  await expect(gateway).toContainText('Thời lượng gợi ý: 25 phút');
  await expect(gateway).toContainText('Part 5');
  await expect(gateway).not.toContainText('văn bản nguyên bản');
  await expect(gateway).not.toContainText('chống trùng lặp');

  // 3. Start v2 exam -> assert zero pre-submit leak across all 6 passages & 30 questions
  await page.getByRole('button', { name: /Bắt đầu làm bài/ }).click();
  await expect(page.getByTestId('ai-assessment-workspace')).toBeVisible();
  await expect(page.getByTestId('ai-exam-code')).toContainText('#A1B2C3D4');
  await expect(page.getByTestId('ai-assessment-workspace')).toContainText('/ 25:00');
  await expect(page.locator('.aw-omr-tile')).toHaveCount(30);
  expect(await countHeavyFontNodes(page, 'ai-assessment-workspace')).toBe(0);

  expect(preSubmitAssessmentJson.includes('correct_answer')).toBe(false);
  expect(preSubmitAssessmentJson.includes('explanation_vi')).toBe(false);
  expect(preSubmitAssessmentJson.includes('translation_vi')).toBe(false);

  // 4. Complete all 30 MCQ across Parts 1-4, checking split panes & double passage tabs
  for (let i = 1; i <= 30; i++) {
    if (i === 9) {
      await expect(page.getByTestId('ai-reading-passage')).toContainText(
        'Weekly Compliance Handover Note',
      );
      await expect(page.getByTestId('ai-cloze-active-blank')).toHaveText('[1]');
    }
    if (i === 12) {
      await expect(page.getByTestId('ai-reading-passage')).toContainText(
        'Cross-Team Release Sync Bulletin',
      );
      await expect(page.getByTestId('ai-cloze-active-blank')).toHaveText('[1]');
    }
    if (i === 15) {
      await expect(page.getByTestId('ai-reading-passage')).toContainText(
        'Two-Phase Payment Compliance Rollout',
      );
    }
    if (i === 19) {
      await expect(page.getByTestId('ai-reading-passage')).toContainText(
        'Structured Exception Tracker Evaluation',
      );
    }
    if (i === 23) {
      await expect(page.getByTestId('ai-double-passage-tabs')).toBeVisible();
      await expect(page.getByTestId('ai-double-doc-1')).toContainText(
        'Friday Partner Forum Agenda',
      );
      await expect(page.getByTestId('ai-double-doc-2')).toContainText(
        'Venue Update for Friday Partner Forum',
      );
      await page.getByRole('tab', { name: 'Văn bản 2' }).click();
      await expect(page.getByTestId('ai-double-doc-1')).toHaveCount(0);
      await expect(page.getByTestId('ai-double-doc-2')).toBeVisible();
      await page.getByRole('tab', { name: 'Xem cả 2' }).click();
      await expect(page.getByTestId('ai-double-doc-1')).toBeVisible();
      await expect(page.getByTestId('ai-double-doc-2')).toBeVisible();
    }
    if (i === 27) {
      await expect(page.getByTestId('ai-pragmatics-context')).toContainText(
        'walk me through the updated payment rollout',
      );
    }

    const choice: MockOption = i === 26 || i === 30 ? 'b' : 'a';
    await page.locator(`input[type="radio"][value="${choice}"]`).first().check({ force: true });
    if (i < 30) {
      await page.getByRole('button', { name: 'Câu tiếp theo' }).click();
    } else {
      await page.getByRole('button', { name: /Sang Part 5: Viết/ }).click();
    }
  }

  // 5. Part 5 Dual Writing: fill Task 1 and Task 2, verify save_ai_draft sends writing_drafts
  await expect(page.getByTestId('ai-writing-card')).toBeVisible();
  await expect(page.getByTestId('ai-writing-task-tabs')).toBeVisible();

  const task1Text =
    'Dear partner, our compliance team is moving forward with the two-phase rollout to validate cross-border settlement logs accurately before launch. We added a clear escalation checklist so regional coordinators can flag discrepancies immediately. Please submit in Wednesday 4 PM so we can finalize approval on schedule without delaying partner onboarding across regional hubs.';
  await page.getByTestId('ai-writing-textarea-task1').fill(task1Text);
  await expect(page.getByTestId('ai-writing-word-count')).toContainText('54 từ');

  await page.getByRole('button', { name: /Sang Task 2/ }).click();
  const task2Text =
    'When scaling operational systems across international hubs, teams should prioritize structured data verification over rushing early delivery. First, incomplete records distort quarterly forecasting and create hidden manual rework that erodes initial speed gains. Second, adding a brief mandatory check during ticket closure protects partner trust without significantly slowing daily turnaround. Critics often argue that stricter verification delays market momentum during peak quarters. Although speed matters in competitive markets, a measured two-day quality buffer helps teams avoid big mistake after launch. In conclusion, disciplined verification ensures sustainable delivery speed and reliable cross-border operations over the long term for every regional stakeholder involved in weekly reviews.';
  await page.getByTestId('ai-writing-textarea-task2').fill(task2Text);
  await expect(page.getByTestId('ai-writing-word-count')).toContainText('106 từ');

  await page.getByRole('button', { name: 'Lưu tiến độ' }).click();
  await expect.poll(() => Boolean(lastSavedDrafts?.task1 && lastSavedDrafts?.task2)).toBe(true);

  // Check zero overflow on active CBT workspace across 1440, 768, 390, 320
  await expectNoOverflowAtViewports(page, [1440, 768, 390, 320]);
  await page.setViewportSize({ width: 1440, height: 900 });

  // 6. Submit dialog shows 30/30 MCQ + Task 1 & Task 2 word counts, ZERO Navy
  await page.getByTestId('ai-writing-card').getByRole('button', { name: 'Nộp bài thi' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('30/30 câu trắc nghiệm');
  await expect(dialog).toContainText('Task 1: 54 từ');
  await expect(dialog).toContainText('Task 2: 106 từ');
  expect(await countNavyElements(page, '.aw-shell, .aw-shell *, .aw-dialog, .aw-dialog *')).toBe(0);

  // 7. Submit -> fallback -> retry upgrades to ai_live with ZERO model slug on UI
  await dialog.getByRole('button', { name: 'Nộp bài thi' }).click();
  await expect
    .poll(() => Boolean(submittedDraftsPayload?.task1 && submittedDraftsPayload?.task2))
    .toBe(true);
  await expect(page.getByTestId('ai-results-view')).toBeVisible();
  await expect(page.getByTestId('ai-grading-provenance')).toHaveText(
    'Đã chấm trắc nghiệm · Chờ chấm bài Viết',
  );

  await page.getByRole('button', { name: 'Chấm lại bài viết bằng AI' }).first().click();
  await expect.poll(() => retryCalls).toBe(1);
  await expect(page.getByTestId('ai-grading-provenance')).toHaveText('Đã chấm xong');
  await expect(page.getByTestId('ai-writing-score-badge')).toContainText('84/100 · B2');

  // Verify ZERO raw model slug or forbidden slop anywhere in rendered body
  const resultsBodyText = await page.locator('body').innerText();
  expect(resultsBodyText).not.toContain('nvidia/');
  expect(resultsBodyText.toLowerCase()).not.toContain('nemotron');
  expect(resultsBodyText.toLowerCase()).not.toContain('độc nhất');
  expect(resultsBodyText).not.toContain('Alex · Gia sư AI');

  // Verify dual writing breakdown switcher (Tổng hợp / Task 1 / Task 2) & submitted drafts
  const writingTabs = page.getByTestId('ai-writing-result-tabs');
  await expect(writingTabs).toBeVisible();
  await expect(page.getByTestId('ai-writing-corrections')).toContainText(
    'submit by 4:00 P.M. on Wednesday',
  );
  await expect(page.getByTestId('ai-writing-corrections')).toContainText(
    'enables teams to prevent costly forecasting errors',
  );
  await writingTabs.getByRole('tab', { name: 'Task 1 (40%)' }).click();
  await expect(page.getByTestId('ai-writing-score-badge')).toContainText('81/100 · B2');
  await writingTabs.getByRole('tab', { name: 'Task 2 (60%)' }).click();
  await expect(page.getByTestId('ai-writing-score-badge')).toContainText('86/100 · C1');

  await page.getByRole('button', { name: /Bài viết đã nộp/ }).click();
  await expect(page.getByTestId('ai-submitted-drafts')).toContainText('Task 1 (54 từ)');
  await expect(page.getByTestId('ai-submitted-drafts')).toContainText('Task 2 (106 từ)');

  expect(await countNavyElements(page, '.aw-shell, .aw-shell *')).toBe(0);
  expect(await countHeavyFontNodes(page, 'ai-results-view')).toBe(0);
  await expectNoOverflowAtViewports(page, [1440, 768, 390, 320]);
  await page.setViewportSize({ width: 1440, height: 900 });

  // 8. Review tab: 30 questions, 5-section filters, all 6 passages & Vietnamese translations
  await page.getByRole('tab', { name: /Đáp án và giải thích \(30 câu\)/ }).click();
  await expect(page.getByTestId('ai-review-workspace')).toBeVisible();
  await expect(page.locator('[data-testid^="ai-review-item-"]')).toHaveCount(30);

  await page.getByRole('button', { name: 'Hiện bản dịch tiếng Việt' }).click();
  await expect(page.getByText('Bản dịch tiếng Việt:').first()).toBeVisible();

  await page.getByRole('button', { name: 'Câu sai (2)' }).click();
  await expect(page.locator('[data-testid^="ai-review-item-"]')).toHaveCount(2);
  await page.getByRole('button', { name: 'Part 1: Ngữ pháp' }).click();
  await expect(page.locator('[data-testid^="ai-review-item-"]')).toHaveCount(8);
  await page.getByRole('button', { name: 'Part 2: Điền đoạn' }).click();
  await expect(page.locator('[data-testid^="ai-review-item-"]')).toHaveCount(6);
  await page.getByRole('button', { name: 'Part 3: Đọc đơn' }).click();
  await expect(page.locator('[data-testid^="ai-review-item-"]')).toHaveCount(8);
  await page.getByRole('button', { name: 'Part 4: Đọc kép' }).click();
  await expect(page.locator('[data-testid^="ai-review-item-"]')).toHaveCount(4);
  await page.getByRole('button', { name: 'Part 4: Giao tiếp' }).click();
  await expect(page.locator('[data-testid^="ai-review-item-"]')).toHaveCount(4);

  await expectNoOverflowAtViewports(page, [1440, 768, 390, 320]);
});

test('Legacy ai-placement-v1 (10-question) snapshot renders backward-compatibly on TRF and Review without model leak or overflow', async ({
  page,
}) => {
  const { exam, evaluation } = buildLegacyV1ExamAndEvaluation();

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/api/v1/auth/csrf') {
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    }
    if (path === '/api/v1/student/first-conversation/assessment' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          mode: 'ai_unique',
          onboarding_step: 'portrait',
          onboarding_version: 4,
          blueprint: 'ai-placement-v1',
          ai_assessment_available: true,
          speaking_mode: 'unavailable',
          listening: null,
          deep_exam: null,
          ai_exam: exam,
          speaking_prompt: 'Describe your project handover process.',
          session: {
            version: 3,
            evidence_revision: 1,
            listening_answers: {},
            listening_result: null,
            responses: { q1: 'a', q10: 'b' },
            flagged_questions: [],
            diagnostic_result: null,
            writing_draft:
              'Dear team, we completed the initial compliance checks and will confirm all regional logs before 4:00 P.M. Wednesday.',
            writing_drafts: { task1: '', task2: '' },
            ai_evaluation: evaluation,
            started_at: NOW,
            submitted_at: NOW,
            consent: false,
            consent_matches_mode: false,
            speaking_status: 'not_started',
            speaking_result: null,
            can_upload: false,
          },
        },
      });
    }
    if (path === '/api/v1/student/pce/roadmap') {
      return route.fulfill({ json: { framework: null, modules: [], packages: [], notice: null } });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student/bat-dau/danh-gia');

  await expect(page.getByTestId('ai-results-view')).toBeVisible();
  await expect(page.getByTestId('ai-grading-provenance')).toHaveText('Đã chấm xong');
  await expect(page.getByTestId('ai-writing-score-badge')).toContainText('82/100 · B2');
  await expect(page.getByTestId('ai-results-view')).toContainText('9/10');
  await expect(page.getByTestId('ai-writing-result-tabs')).toHaveCount(0);

  const bodyText = await page.locator('body').innerText();
  expect(bodyText).not.toContain('nvidia/');
  expect(bodyText.toLowerCase()).not.toContain('nemotron');

  await page.getByRole('tab', { name: /Đáp án và giải thích \(10 câu\)/ }).click();
  await expect(page.getByTestId('ai-review-workspace')).toBeVisible();
  await expect(page.locator('[data-testid^="ai-review-item-"]')).toHaveCount(10);
  await expect(page.getByRole('button', { name: 'Part 2: Đọc hiểu' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Part 3: Giao tiếp' })).toBeVisible();

  await page.getByRole('button', { name: 'Hiện bản dịch tiếng Việt' }).click();
  await expect(page.getByText('Bản dịch tiếng Việt:')).toBeVisible();

  expect(await countNavyElements(page, '.aw-shell, .aw-shell *')).toBe(0);
  expect(await countHeavyFontNodes(page, 'ai-results-view')).toBe(0);
  await expectNoOverflowAtViewports(page, [1440, 390, 320]);
});

test('pilot links opened before a profile is complete return to onboarding', async ({ page }) => {
  test.skip(process.env.PLACEMENT_TEST_BUILD !== 'true', 'Pilot build only');
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.slice(7);
    if (path === '/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/student/first-conversation/assessment')
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    if (path === '/student/first-conversation')
      return route.fulfill({
        json: {
          available: true,
          step: 'goal',
          answers: {},
          version: 1,
          assessment_enabled: true,
          assessment_mode: 'ai_unique',
        },
      });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });
  await page.goto('/student/bat-dau/danh-gia');
  await expect(page).toHaveURL(/\/student\/bat-dau$/);
  await expect(page.getByRole('radio', { name: 'Công việc' })).toBeVisible();
});

test('bankStartAndResume, pendingWritingRefresh and backKeepsRoadmap for pilot attempts', async ({
  page,
}) => {
  let started = false,
    reads = 0;
  let grading = 'not_applicable';
  const actions: string[] = [];
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.slice(7);
    if (path === '/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (req.method() === 'PATCH') {
      const action = req.postDataJSON().action;
      actions.push(action);
      if (action === 'start') started = true;
      if (action === 'retry_ai_grading') grading = 'running';
      return route.fulfill({ status: 204 });
    }
    if (path === '/student/first-conversation/assessment') {
      reads++;
      const submitted = grading !== 'not_applicable';
      return route.fulfill({
        json: {
          mode: 'ai_unique',
          onboarding_step: 'completed',
          onboarding_version: 4,
          blueprint: 'ai-placement-v2',
          ai_assessment_available: true,
          speaking_mode: 'unavailable',
          listening: null,
          deep_exam: null,
          ...(started
            ? { attempt_id: generationIdV2, exam_source: 'bank', grading_state: grading }
            : {}),
          ai_exam: started ? buildMockAiExamV2(false, {}) : null,
          session: started
            ? {
                version: 3,
                evidence_revision: submitted ? 1 : 0,
                listening_answers: {},
                listening_result: null,
                responses: {},
                flagged_questions: [],
                diagnostic_result: null,
                writing_draft: '',
                writing_drafts: { task1: '', task2: '' },
                ai_evaluation: submitted
                  ? buildMockEvaluationV2(
                      grading === 'scored' ? 'ai_live' : 'objective_only_fallback',
                    )
                  : null,
                started_at: NOW,
                submitted_at: submitted ? NOW : null,
                consent: false,
                consent_matches_mode: false,
                speaking_status: 'not_started',
                speaking_result: null,
                can_upload: false,
              }
            : null,
        },
      });
    }
    if (path === '/student/first-conversation')
      return route.fulfill({
        json: { available: true, step: 'completed', offer_pending: false, answers: {}, version: 4 },
      });
    if (path === '/student/pce/roadmap')
      return route.fulfill({
        json: {
          framework: {
            id: generationIdV2,
            status: 'draft_preview',
            assessment_mode: 'ai_unique',
            entry_cefr: 'B2',
            target_cefr: 'C1',
            learner_profile: {
              skill_scores: { reading: 94, writing: null },
              skill_cefr: { reading: 'C1' },
              estimated_skills: ['listening', 'speaking', 'writing'],
            },
            roadmap: {},
          },
          modules: [],
          packages: [],
          notice: null,
        },
      });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });
  await page.goto('/student/bat-dau/danh-gia');
  await page.getByRole('button', { name: /Bắt đầu làm bài/ }).click();
  await expect(page.getByTestId('ai-assessment-workspace')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('ai-exam-code')).toContainText('#A1B2C3D4');
  await expect(page.getByText('Đề từ ngân hàng câu hỏi')).toBeVisible();
  expect(actions.filter((a) => a === 'start')).toHaveLength(1);
  grading = 'pending';
  await page.reload();
  const retry = page.getByRole('button', { name: 'Thử chấm lại bài viết' });
  await expect(page.getByText('Đã nhận bài viết, đang chờ chấm')).toBeVisible();
  const profile = page.getByTestId('pce-student-roadmap');
  const writingRow = profile.locator('.pce-bar-row').filter({ hasText: 'Viết' });
  await expect(writingRow).toContainText('Chờ chấm');
  await expect(retry).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoOverflowAtViewports(page, [390, 320]);
  if (process.env.PLACEMENT_SCREENSHOTS) {
    await page.getByText('Đã nhận bài viết, đang chờ chấm').scrollIntoViewIfNeeded();
    await page.screenshot({
      path: process.env.PLACEMENT_SCREENSHOTS + '/writing-pending.png',
      animations: 'disabled',
    });
  }
  grading = 'retryable';
  await expect(retry).toBeVisible({ timeout: 9000 });
  // A queued retry can complete while the learner stays on the results page.
  grading = 'scored';
  await expect(page.getByTestId('ai-writing-score-badge')).toContainText('84/100', {
    timeout: 9000,
  });
  await expect(writingRow).toContainText('84/100');
  await expect(writingRow).toContainText('B2');
  await expect(profile.locator('svg[aria-label]')).toHaveAttribute('aria-label', /Viết 84\/100/);
  await expect(page.getByText('Câu đọc hiểu đúng', { exact: true })).toBeVisible();
  await expect(profile.getByText('Chỉ số Đọc tổng hợp', { exact: true })).toBeVisible();
  await profile.getByText('Chỉ số Đọc tổng hợp', { exact: true }).click();
  await expect(profile).toContainText('35% đọc văn bản đơn');
  await expect(profile.locator('.pce-bar-row').filter({ hasText: 'Đọc' })).toContainText('94/100');
  await expectNoOverflowAtViewports(page, [1440, 768, 390, 320]);
  await page.setViewportSize({ width: 1440, height: 900 });
  if (process.env.PLACEMENT_SCREENSHOTS) {
    await profile.screenshot({
      path: process.env.PLACEMENT_SCREENSHOTS + '/assessment-profile.png',
      animations: 'disabled',
    });
  }
  await page.reload();
  await expect(writingRow).toContainText('84/100');
  expect(actions).not.toContain('retry_ai_grading');
  grading = 'retryable';
  await page.reload();
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(retry).toHaveCount(0);
  expect(actions.filter((a) => a === 'retry_ai_grading')).toHaveLength(1);
  grading = 'scored';
  await expect(page.getByTestId('ai-writing-score-badge')).toContainText('84/100', {
    timeout: 9000,
  });
  await expect(writingRow).toContainText('84/100');
  const done = reads;
  await page.waitForTimeout(3000);
  expect(reads).toBe(done);
  await page.getByRole('button', { name: 'Về đề xuất lộ trình' }).first().click();
  await expect(page).toHaveURL(/\/student\/de-xuat/);
  expect(actions).not.toContain('refresh_proposal');
});
