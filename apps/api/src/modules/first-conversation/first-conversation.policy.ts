import type {
  AiProfileSummary,
  ConversationCapacity,
  ConversationAnswers,
  ConversationGoal,
  ConversationGuidance,
  ConversationProposal,
  OnboardingAssessmentMode,
  ScenarioChoice,
} from './first-conversation.schemas';

type Activity = Omit<ConversationProposal['activities'][number], 'minutes'>;
type Scenario = ConversationGuidance['scenarios'][number] & {
  activity: Activity;
  replaces?: number;
};

const defaultSamples: Record<ConversationGoal, ConversationGuidance['sample']> = {
  work: {
    english: 'Could you clarify what you mean by that?',
    vietnamese: 'Bạn có thể giải thích rõ hơn ý đó được không? Dùng khi cần hỏi lại ở chỗ làm.',
  },
  communication: {
    english: 'What do you like to do in your free time?',
    vietnamese: 'Bạn thích làm gì khi rảnh? Dùng để mở đầu một cuộc trò chuyện.',
  },
  study: {
    english: 'Could you give me an example?',
    vietnamese: 'Bạn có thể cho mình một ví dụ được không? Dùng khi một ý còn khó hiểu.',
  },
  ielts: {
    english: 'One reason I think this is…',
    vietnamese: 'Một lý do mình nghĩ như vậy là… Thử dùng khi nêu lý do trong phần Nói.',
  },
  travel: {
    english: 'Could you help me with this?',
    vietnamese: 'Bạn có thể giúp mình việc này được không? Dùng khi cần nhờ giúp đỡ lúc đi xa.',
  },
  explore: {
    english: 'Could you say that again, please?',
    vietnamese: 'Bạn có thể nói lại được không? Thử dùng khi bạn muốn nghe rõ hơn.',
  },
};

const scenarios: Record<ConversationGoal, readonly Scenario[]> = {
  work: [
    {
      id: 'work_interview',
      label: 'Phỏng vấn',
      sample: {
        english: 'One project I’m proud of is…',
        vietnamese: 'Một dự án tôi tự hào là… Dùng để dẫn vào một ví dụ cụ thể khi phỏng vấn.',
      },
      activity: {
        title: 'Kể về một dự án khi phỏng vấn',
        instruction:
          'Dùng “One project I’m proud of is…” rồi nói tiếp bạn đã làm gì và kết quả ra sao.',
      },
    },
    {
      id: 'work_meeting',
      label: 'Họp với đồng nghiệp',
      sample: {
        english: 'Could we agree on the next step?',
        vietnamese: 'Mình có thể thống nhất bước tiếp theo không? Dùng để chốt việc cuối buổi họp.',
      },
      activity: {
        title: 'Chốt bước tiếp theo trong cuộc họp',
        instruction:
          'Dùng câu mẫu rồi đề xuất một việc cụ thể, người thực hiện và thời điểm hoàn thành.',
      },
    },
    {
      id: 'work_presentation',
      label: 'Thuyết trình',
      sample: {
        english: 'Let me walk you through what we found.',
        vietnamese:
          'Để tôi trình bày lần lượt những gì chúng tôi tìm thấy. Dùng để dẫn vào phần kết quả.',
      },
      activity: {
        title: 'Mở phần kết quả khi thuyết trình',
        instruction:
          'Dùng “Let me walk you through what we found.” rồi nói tiếp một phát hiện và vì sao nó đáng chú ý.',
      },
    },
    {
      id: 'work_email',
      label: 'Viết email, tin nhắn',
      sample: {
        english: 'I’m writing to follow up on our discussion.',
        vietnamese:
          'Tôi viết để trao đổi tiếp về nội dung đã bàn. Dùng khi mở email sau một cuộc trao đổi.',
      },
      activity: {
        title: 'Viết email sau một cuộc trao đổi',
        instruction:
          'Viết ba câu gồm mục đích, một chi tiết cần nhắc lại và việc bạn muốn người nhận làm tiếp.',
      },
    },
    {
      id: 'work_customer',
      label: 'Trao đổi với khách hàng',
      sample: {
        english: 'Could you tell me what you need most right now?',
        vietnamese:
          'Anh/chị có thể cho tôi biết điều cần nhất lúc này không? Dùng để làm rõ nhu cầu của khách.',
      },
      activity: {
        title: 'Làm rõ nhu cầu của khách hàng',
        instruction:
          'Dùng câu mẫu để hỏi, sau đó tập nhắc lại nhu cầu của khách bằng một câu để kiểm tra mình hiểu đúng.',
      },
    },
  ],
  communication: [
    {
      id: 'communication_introduction',
      label: 'Làm quen',
      sample: {
        english: 'Hi, I’m An. How do you know everyone here?',
        vietnamese:
          'Chào bạn, mình là An. Bạn quen mọi người ở đây thế nào? Dùng khi gặp một nhóm mới.',
      },
      activity: {
        title: 'Bắt chuyện với một người mới',
        instruction:
          'Thay tên trong câu mẫu bằng tên của bạn rồi tập đáp lại khi người kia giới thiệu.',
      },
    },
    {
      id: 'communication_small_talk',
      label: 'Trò chuyện ngắn',
      sample: {
        english: 'How has your week been so far?',
        vietnamese: 'Tuần này của bạn thế nào? Dùng để mở chuyện khi gặp lại ai đó.',
      },
      activity: {
        title: 'Bắt đầu một cuộc trò chuyện ngắn',
        instruction:
          'Hỏi bằng câu mẫu rồi nghĩ ra một câu hỏi tiếp nối về câu trả lời bạn có thể nghe.',
      },
      replaces: 1,
    },
  ],
  study: [
    {
      id: 'study_classroom',
      label: 'Hỏi bài',
      sample: {
        english: 'Could you explain that step again?',
        vietnamese:
          'Bạn có thể giải thích lại bước đó được không? Dùng khi chưa theo kịp một bước trong bài.',
      },
      activity: {
        title: 'Hỏi lại một bước trong bài',
        instruction:
          'Chọn một chỗ chưa hiểu và xác định bạn muốn nghe lại bước nào. Đặt câu hỏi bằng mẫu trên.',
      },
      replaces: 1,
    },
    {
      id: 'study_materials',
      label: 'Đọc tài liệu',
      sample: {
        english: 'The main point of this paragraph is…',
        vietnamese: 'Ý chính của đoạn này là… Dùng để kiểm tra mình đã hiểu một đoạn tài liệu.',
      },
      activity: {
        title: 'Tìm ý chính khi đọc tài liệu',
        instruction: 'Đọc một đoạn ngắn rồi dùng câu mẫu để tóm tắt ý chính bằng lời của bạn.',
      },
      replaces: 2,
    },
  ],
  ielts: [
    {
      id: 'ielts_speaking',
      label: 'Nói',
      sample: {
        english: 'I remember it clearly because…',
        vietnamese: 'Mình nhớ rất rõ vì… Dùng khi muốn giải thích thêm về một kỷ niệm.',
      },
      activity: {
        title: 'Trả lời một câu hỏi IELTS Speaking',
        instruction: 'Kể về một nơi bạn thích. Nêu lý do, rồi thêm một ví dụ cụ thể.',
      },
    },
    {
      id: 'ielts_listening',
      label: 'Nghe',
      sample: {
        english: 'The meeting was moved to Thursday.',
        vietnamese: 'Buổi họp đã chuyển sang thứ Năm. Thử nghe ngày mới trong câu.',
      },
      activity: {
        title: 'Nghe và ghi lại thông tin chính',
        instruction: 'Thử một đoạn Nghe ngắn. Kiểm tra tên, số hoặc thời gian mình đã ghi.',
      },
    },
    {
      id: 'ielts_reading',
      label: 'Đọc',
      sample: {
        english: 'The author suggests that…',
        vietnamese: 'Tác giả cho rằng… Dùng để tóm tắt một ý trong đoạn văn.',
      },
      activity: {
        title: 'Tìm bằng chứng trong đoạn đọc',
        instruction: 'Chọn một câu hỏi và gạch chân cụm từ trong bài hỗ trợ câu trả lời của bạn.',
      },
    },
    {
      id: 'ielts_writing',
      label: 'Viết',
      sample: {
        english: 'One advantage of this approach is…',
        vietnamese: 'Một lợi ích của cách này là… Dùng để giới thiệu một luận điểm.',
      },
      activity: {
        title: 'Viết đoạn ngắn theo một luận điểm',
        instruction: 'Nêu một ý, giải thích lý do và thêm ví dụ bằng ba hoặc bốn câu.',
      },
    },
  ],
  travel: [
    {
      id: 'travel_directions',
      label: 'Hỏi đường',
      sample: {
        english: 'Is it within walking distance?',
        vietnamese: 'Có thể đi bộ tới đó không? Dùng để hỏi thêm sau khi được chỉ đường.',
      },
      activity: {
        title: 'Hỏi đường đến một địa điểm',
        instruction:
          'Chọn một điểm đến, hỏi đường tới đó rồi dùng câu mẫu để hỏi xem có đi bộ được không.',
      },
    },
    {
      id: 'travel_check_in',
      label: 'Nhận phòng',
      sample: {
        english: 'I have a reservation under Nguyen.',
        vietnamese: 'Tôi đã đặt phòng dưới tên Nguyễn. Dùng khi đến quầy lễ tân.',
      },
      activity: {
        title: 'Nói thông tin khi nhận phòng',
        instruction: 'Thay họ trong câu mẫu bằng họ của bạn, rồi nói thêm ngày nhận phòng.',
      },
      replaces: 2,
    },
  ],
  explore: [],
};

export function findConversationScenario(
  goal: ConversationGoal,
  choice: ScenarioChoice | null | undefined,
) {
  return scenarios[goal].find((scenario) => scenario.id === choice);
}

const notePatterns: Partial<Record<ScenarioChoice, RegExp>> = {
  work_interview: /phỏng vấn|interview/u,
  work_meeting: /cuộc họp|buổi họp|meeting/u,
  work_presentation: /thuyết trình|trình bày|presentation/u,
  work_email: /email|thư điện tử|tin nhắn/u,
  work_customer: /khách hàng|customer|client/u,
  communication_introduction: /làm quen|gặp người mới/u,
  communication_small_talk: /trò chuyện ngắn|small talk/u,
  study_classroom: /hỏi bài|hỏi trong lớp|hỏi giáo viên/u,
  study_materials: /đọc tài liệu|đọc giáo trình/u,
  travel_directions: /hỏi đường|chỉ đường/u,
  travel_check_in: /nhận phòng|check.in/u,
};

export function getConversationGuidance(
  goal: ConversationGoal,
  note?: string,
): ConversationGuidance {
  const normalized = note?.normalize('NFC').toLocaleLowerCase('vi') ?? '';
  // A meeting can be the setting for a presentation. Prefer the stated task to its setting.
  const negatesIntent = /(?:không|chưa)\s+(?:muốn|cần|định|phải)/u.test(normalized);
  const matches = negatesIntent
    ? []
    : scenarios[goal].filter(({ id }) => notePatterns[id]?.test(normalized));
  const candidates =
    matches.length > 1 ? matches.filter(({ id }) => id !== 'work_meeting') : matches;
  return {
    sample: defaultSamples[goal],
    scenarios: scenarios[goal].map(({ id, label, sample }) => ({ id, label, sample })),
    suggested: candidates.length === 1 ? (candidates[0]?.id ?? null) : null,
  };
}

const activities: Record<ConversationGoal, readonly Activity[]> = {
  ielts: [
    {
      title: 'Tập trả lời theo ý, lý do và ví dụ',
      instruction: 'Chọn một chủ đề quen thuộc và thử nói trong một phút.',
    },
    {
      title: 'Ghi lại phần cần luyện thêm',
      instruction: 'Chọn một câu khiến bạn ngập ngừng, sửa câu đó rồi thử nói lại.',
    },
  ],
  work: [
    {
      title: 'Giới thiệu công việc của bạn',
      instruction:
        'Nói ba câu về vai trò, một việc bạn làm và lý do việc đó quan trọng. Thử bắt đầu bằng “I work on…”',
    },
    {
      title: 'Kể về một dự án',
      instruction: 'Chọn một dự án và nói theo ba ý. Vấn đề là gì, bạn đã làm gì, kết quả ra sao?',
    },
    {
      title: 'Hỏi lại để làm rõ',
      instruction:
        'Luyện nói “Could you clarify what you mean by…?” rồi thử thay phần cuối bằng một chủ đề công việc của bạn.',
    },
  ],
  communication: [
    {
      title: 'Mở đầu một cuộc trò chuyện',
      instruction:
        'Nói lời chào, giới thiệu bản thân bằng một câu và hỏi người kia một câu đơn giản.',
    },
    {
      title: 'Đặt một câu hỏi tiếp nối',
      instruction:
        'Giả sử người kia kể về sở thích của họ. Thử hỏi “How did you get into that?” và nói thêm một câu liên quan.',
    },
    {
      title: 'Kể lại một việc hôm nay',
      instruction:
        'Nói ba câu. Việc gì đã xảy ra, bạn cảm thấy thế nào và bạn sẽ làm gì tiếp theo?',
    },
  ],
  study: [
    {
      title: 'Giải thích một chủ đề bạn đang học',
      instruction: 'Chọn một khái niệm và giải thích bằng hai câu đơn giản, sau đó thêm một ví dụ.',
    },
    {
      title: 'Hỏi một câu trong lớp',
      instruction: 'Chọn một chỗ bạn chưa hiểu và luyện hỏi “Could you give an example of…?”',
    },
    {
      title: 'Tóm tắt ý chính',
      instruction:
        'Lấy một đoạn ngắn từ tài liệu bạn đang học và tự nói hoặc viết một câu tóm tắt bằng tiếng Anh.',
    },
  ],
  travel: [
    {
      title: 'Hỏi đường',
      instruction:
        'Thay địa điểm trong “How do I get to the station?” bằng nơi bạn muốn đến và luyện nói cả câu.',
    },
    {
      title: 'Xác nhận một thông tin',
      instruction: 'Chọn một giờ hoặc một địa điểm và luyện hỏi lại bằng “Did you say…?”',
    },
    {
      title: 'Nhận phòng',
      instruction:
        'Tập nói tên, ngày nhận phòng và một yêu cầu ngắn. Thử bắt đầu với “I have a reservation under…”',
    },
  ],
  explore: [
    {
      title: 'Thử một tình huống gần gũi',
      instruction:
        'Chọn một việc bạn muốn làm bằng tiếng Anh, như chào hỏi hoặc hỏi đường. Thử nói một câu rồi ghi lại chỗ bạn muốn được giúp.',
    },
  ],
};

export function buildFirstConversationProposal(
  goal: ConversationGoal,
  capacity: ConversationCapacity,
  choice?: ScenarioChoice | null,
  context: Pick<ConversationAnswers, 'deadline' | 'barrier'> = {},
): ConversationProposal {
  const selected = findConversationScenario(goal, choice);
  const options = selected
    ? [
        selected.activity,
        ...activities[goal].filter((_, index) => index !== (selected.replaces ?? 0)),
      ]
    : activities[goal];
  const scenarioReason = selected
    ? 'Hoạt động đầu tiên giúp bạn luyện tình huống ' +
      selected.label.toLocaleLowerCase('vi') +
      ' mà bạn đã chọn. '
    : '';
  const support: Partial<Record<NonNullable<ConversationAnswers['barrier']>, string>> = {
    finding_words:
      'Trước khi làm, ghi ba từ hoặc cụm từ bạn muốn dùng và tập đặt một câu với chúng.',
    confidence: 'Tập một lượt riêng trước, nói chậm và thử lại nếu cần.',
    listening: 'Nếu có câu nào nghe chưa rõ, tập hỏi lại rồi nhắc lại một ý bạn đã hiểu.',
    organizing: 'Trước khi nói hoặc viết, ghi một ý chính và một ví dụ ngắn.',
  };
  const hint = context.barrier ? support[context.barrier] : undefined;
  const immediate = context.deadline === 'week';
  const practice = options.map((activity, index) => {
    if (index === 0 && hint) {
      return { ...activity, instruction: hint + ' ' + activity.instruction };
    }
    if (index === 1 && immediate) {
      return {
        title: 'Tập lại tình huống bạn sắp gặp',
        instruction:
          'Thử lại bài đầu với một ví dụ gần việc bạn sắp làm. Tự kiểm tra xem ý chính đã rõ chưa.',
      };
    }
    if (index === 1 && context.deadline === 'month') {
      return {
        title: 'Thử lại với một ví dụ khác',
        instruction:
          'Giữ cùng tình huống nhưng đổi ví dụ hoặc câu hỏi. Dùng lại cách diễn đạt đã luyện ở lượt đầu.',
      };
    }
    return activity;
  });
  const deadlineReason = immediate
    ? 'Bạn sắp cần dùng tiếng Anh, nên lượt đầu ưu tiên tình huống gần nhất. '
    : '';
  if (goal === 'explore' || capacity.mode === 'unknown' || !capacity.days || !capacity.minutes) {
    return {
      goal,
      kind: 'optional',
      reason:
        goal === 'explore'
          ? 'Thử một tình huống nhỏ để tìm điều bạn muốn học trước.'
          : deadlineReason + scenarioReason + 'Bạn có thể thử khi có thời gian.',
      activities: practice.slice(0, 1).map((activity) => ({ ...activity, minutes: null })),
    };
  }

  const duration = Math.min(10, capacity.minutes);
  return {
    goal,
    kind: 'scheduled',
    reason:
      deadlineReason +
      (scenarioReason
        ? scenarioReason + 'Thời lượng dựa trên quỹ thời gian bạn đã chọn.'
        : 'Các hoạt động đi theo mục tiêu của bạn và vừa với thời gian bạn có thể dành mỗi ngày.'),
    activities: practice
      .slice(0, capacity.days)
      .map((activity) => ({ ...activity, minutes: duration })),
  };
}

const GOAL_LABELS_VI: Readonly<Record<ConversationGoal, string>> = {
  work: 'Tiếng Anh công việc & trao đổi chuyên môn',
  communication: 'Giao tiếp phản xạ đời sống hằng ngày',
  study: 'Học tập học thuật & đọc hiểu tài liệu',
  ielts: 'Luyện thi IELTS mục tiêu',
  travel: 'Giao tiếp thực tế khi đi du lịch và công tác',
  explore: 'Khám phá nền tảng tiếng Anh 1-1',
};

const BARRIER_LABELS_VI: Readonly<Record<NonNullable<ConversationAnswers['barrier']>, string>> = {
  finding_words: 'Chậm phản xạ gọi từ vựng và cách diễn đạt tự nhiên',
  confidence: 'Còn ngại nói và thiếu tự tin khi tương tác trực tiếp',
  listening: 'Khó theo kịp tốc độ nói tự nhiên và nối âm',
  organizing: 'Khó sắp xếp bố cục ý mạch lạc khi nói và viết',
  unsure: 'Cần xác định điểm yếu ưu tiên rõ ràng hơn',
};

export function buildDeterministicAiProfileSummary(
  answers: ConversationAnswers,
  options: {
    assessmentMode?: OnboardingAssessmentMode | undefined;
    policySkipReason?: string | null | undefined;
    declaredCertificate?: string | null | undefined;
  } = {},
): AiProfileSummary {
  const goal = answers.goal ?? 'explore';
  const goalLabel = GOAL_LABELS_VI[goal];
  const scenarioMatch = findConversationScenario(goal, answers.scenario_choice);
  const certificate = options.declaredCertificate?.trim() || answers.declared_certificate?.trim();

  const goals: string[] = [
    answers.target_band ? `${goalLabel} (mục tiêu Band ${answers.target_band})` : goalLabel,
  ];
  if (scenarioMatch) {
    goals.push(`Ưu tiên tình huống: ${scenarioMatch.label}`);
  } else if (answers.scenario?.trim()) {
    goals.push(answers.scenario.trim().slice(0, 180));
  }
  if (certificate) {
    goals.push(`Nền tảng kê khai: ${certificate.slice(0, 140)}`);
  }

  const barriers: string[] = [];
  if (answers.barrier && answers.barrier in BARRIER_LABELS_VI) {
    barriers.push(BARRIER_LABELS_VI[answers.barrier]);
  }
  if (answers.deadline === 'week') {
    barriers.push('Thời hạn ngắn trong 1 tuần — cần tập trung tình huống cốt lõi ngay');
  } else if (answers.deadline === 'month') {
    barriers.push('Mốc sử dụng trong 1 tháng — cần tiến độ gọn theo từng tuần');
  }
  if (
    answers.capacity?.mode === 'known' &&
    typeof answers.capacity.minutes === 'number' &&
    answers.capacity.minutes <= 20
  ) {
    barriers.push('Quỹ thời gian mỗi buổi ngắn — ưu tiên bài luyện tập trọng tâm');
  }
  if (barriers.length === 0) {
    barriers.push('Cần duy trì nhịp luyện tập đều đặn kết hợp phản hồi trực tiếp 1-1');
  }

  const headline =
    options.assessmentMode === 'policy_skip'
      ? `Hồ sơ mục tiêu ${goalLabel}${certificate ? ` (${certificate})` : ''} — bỏ qua kiểm tra theo chính sách`
      : `Hồ sơ mục tiêu ${goalLabel}${scenarioMatch ? ` · ${scenarioMatch.label}` : ''}`;

  const recommendedFocus =
    answers.barrier === 'listening'
      ? 'Ưu tiên luyện nghe hiểu ý chính – chi tiết kết hợp hội thoại thực tế trước khi mở rộng nói.'
      : answers.barrier === 'organizing'
        ? 'Ưu tiên cấu trúc lập luận theo khung Ý chính → Lý do → Ví dụ cho cả nói và viết.'
        : answers.barrier === 'finding_words' || answers.barrier === 'confidence'
          ? 'Ưu tiên mẫu câu phản xạ theo tình huống thực tế và thực hành đối thoại 1-1 có dẫn dắt.'
          : options.assessmentMode === 'policy_skip'
            ? 'Khởi động trực tiếp Module 1 theo nền tảng kê khai và hiệu chỉnh cùng giáo viên trong buổi 1-1 đầu tiên.'
            : 'Kết hợp củng cố lỗ hổng từ đánh giá đầu vào với bài tập bám sát tình huống mục tiêu.';

  return {
    headline: headline.slice(0, 300),
    goals: goals.slice(0, 6),
    barriers: barriers.slice(0, 6),
    recommended_focus: recommendedFocus.slice(0, 400),
    provenance: 'deterministic_fallback',
  };
}
