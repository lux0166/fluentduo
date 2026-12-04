export const TRIAL_LESSON_PATH = '/hoc-thu';
export const TRIAL_AUDIO_PATH = '/audio/quick-check-listening-v1.wav';
export const TRIAL_STORAGE_KEY = 'fluentduo:trial-lesson-v1';

export type TrialTrackId = 'career' | 'communication' | 'exam';
export type TrialStep = 'pick' | 'listening' | 'reading' | 'writing' | 'speaking' | 'summary';
export type TrialOptionKey = 'a' | 'b' | 'c';

export interface TrialChoiceQuestion {
  id: string;
  prompt: string;
  options: Record<TrialOptionKey, string>;
  correctOption: TrialOptionKey;
  explanation: string;
}

export interface TrialCorrectionQuestion {
  id: string;
  prompt: string;
  beforeSnippet?: string;
  wrongWord?: string;
  rightWord?: string;
  options: Record<TrialOptionKey, string>;
  correctOption: TrialOptionKey;
  explanation: string;
}

export interface TrialWritingPrompt {
  prompt: string;
  sourceSentence: string;
  starterHint: string;
  minWords: number;
  requiredGroups: ReadonlyArray<{
    label: string;
    pattern: string;
  }>;
  pitfalls: ReadonlyArray<{
    pattern: string;
    message: string;
  }>;
  modelAnswer: string;
}

export interface TrialSpeakingPrompt {
  prompt: string;
  frame: readonly [string, string, string];
  sampleSentence: string;
  selfChecks: readonly [string, string, string];
}

export interface TrialTrack {
  id: TrialTrackId;
  title: string;
  subtitle: string;
  durationLabel: string;
  registrationGoal: string;
  listening: {
    intro: string;
    audioPath: string;
    transcriptNote: string;
    questions: readonly [TrialChoiceQuestion, TrialChoiceQuestion];
  };
  reading: {
    intro: string;
    passage: string;
    questions: readonly [TrialCorrectionQuestion, TrialCorrectionQuestion];
  };
  writing: TrialWritingPrompt;
  speaking: TrialSpeakingPrompt;
}

export interface TrialWritingEvaluation {
  status: 'incomplete' | 'needs_revision' | 'strong';
  wordCount: number;
  matchedHints: string[];
  feedback: string;
  suggestions: string[];
}

export interface TrialDraft {
  trackId: TrialTrackId | null;
  step: TrialStep;
  listeningAnswers: Record<string, TrialOptionKey>;
  listeningChecked: boolean;
  readingAnswers: Record<string, TrialOptionKey>;
  readingChecked: boolean;
  writingText: string;
  writingChecked: boolean;
  speakingChecks: [boolean, boolean, boolean];
  speakingRecorded: boolean;
}

export interface TrialSummary {
  trackId: TrialTrackId;
  trackTitle: string;
  listeningScore: { correct: number; total: number; answered: number };
  readingScore: { correct: number; total: number; answered: number };
  writingEvaluation: TrialWritingEvaluation;
  speakingCheckedCount: number;
  speakingRecorded: boolean;
  nextSteps: string[];
}

export const TRIAL_TRACK_ORDER: readonly TrialTrackId[] = ['career', 'communication', 'exam'];

export const TRIAL_TRACKS: Record<TrialTrackId, TrialTrack> = {
  career: {
    id: 'career',
    title: 'Tiếng Anh công việc & phỏng vấn',
    subtitle: 'Luyện nghe chốt lịch họp, sửa lỗi chia thì khi kể dự án và viết câu báo cáo gọn rõ.',
    durationLabel: '~5 phút',
    registrationGoal: 'Tiếng Anh cho công việc và phỏng vấn',
    listening: {
      intro:
        'Nghe đoạn trao đổi ngắn giữa hai đồng nghiệp về buổi họp sắp tới rồi chọn đáp án đúng.',
      audioPath: TRIAL_AUDIO_PATH,
      transcriptNote:
        'Hai đồng nghiệp trao đổi về việc đổi lịch buổi họp nhóm sang thứ Sáu lúc 10 giờ sáng vì phòng họp cũ đã có người đặt trước, và mỗi người cần mang theo một bản cập nhật ngắn.',
      questions: [
        {
          id: 'purpose',
          prompt: 'Hai người đang bàn chủ yếu về việc gì?',
          options: {
            a: 'Đổi lịch buổi trao đổi của nhóm',
            b: 'Tuyển thêm người cho nhóm',
            c: 'Chọn một dự án mới',
          },
          correctOption: 'a',
          explanation:
            'Cuộc hội thoại xoay quanh việc dời lịch buổi trao đổi nhóm sang thời điểm khác.',
        },
        {
          id: 'time',
          prompt: 'Lịch họp mới được chốt vào lúc nào?',
          options: {
            a: 'Thứ Năm lúc 2 giờ chiều',
            b: 'Thứ Sáu lúc 10 giờ sáng',
            c: 'Thứ Sáu lúc 2 giờ chiều',
          },
          correctOption: 'b',
          explanation: 'Hai người thống nhất chuyển sang thứ Sáu lúc 10 giờ sáng.',
        },
      ],
    },
    reading: {
      intro: 'Đọc đoạn ghi chú bàn giao công việc ngắn và chọn cách diễn đạt chính xác hơn.',
      passage:
        'Last month, our team welcomed two new engineers. I design the onboarding guide to help them set up their laptops in 20 minutes. After that, our lead asked me to share a quick update in Friday’s standup.',
      questions: [
        {
          id: 'past-verb',
          prompt: 'Từ nào cần sửa trong câu kể việc đã làm tháng trước?',
          beforeSnippet: 'I design the onboarding guide last month.',
          wrongWord: 'design',
          rightWord: 'designed',
          options: {
            a: 'Đổi "design" thành "designed"',
            b: 'Đổi "onboarding" thành "onboarded"',
            c: 'Đổi "month" thành "months"',
          },
          correctOption: 'a',
          explanation:
            'Khi kể việc đã hoàn thành trong quá khứ ("last month"), động từ cần chia ở quá khứ đơn: "designed".',
        },
        {
          id: 'status-update',
          prompt: 'Câu nào cập nhật tiến độ cho quản lý rõ ràng và tự nhiên nhất?',
          options: {
            a: 'Maybe onboarding is finish soon, I think.',
            b: 'I finished the onboarding guide yesterday and shared it with the team.',
            c: 'Guide onboarding yesterday finish by me.',
          },
          correctOption: 'b',
          explanation:
            'Câu này nêu rõ hành động đã xong ("finished"), mốc thời gian ("yesterday") và kết quả cụ thể.',
        },
      ],
    },
    writing: {
      prompt: 'Viết lại câu dưới đây ở thì quá khứ để kể lại một việc bạn đã hoàn thành cùng nhóm.',
      sourceSentence: 'I help the team finish the report yesterday.',
      starterHint:
        'Gợi ý: Dùng động từ quá khứ (ví dụ: helped, finished, updated) và nêu rõ team hoặc report/project.',
      minWords: 6,
      requiredGroups: [
        {
          label: 'Dùng động từ quá khứ phù hợp (ví dụ: helped, finished, completed, updated)',
          pattern: '\\b(helped|finished|completed|built|designed|updated|led|prepared|shared)\\b',
        },
        {
          label: 'Nhắc tới công việc hoặc nhóm (ví dụ: team, report, project, guide, onboarding)',
          pattern: '\\b(team|report|project|guide|onboarding|task|meeting)\\b',
        },
      ],
      pitfalls: [
        {
          pattern: '\\bi\\s+help\\b',
          message:
            'Bạn vẫn đang dùng "I help" ở hiện tại. Với việc đã làm hôm qua, hãy đổi sang "I helped".',
        },
      ],
      modelAnswer: 'Yesterday, I helped the team finish the onboarding report.',
    },
    speaking: {
      prompt: 'Thử giới thiệu ngắn một phần việc bạn đã làm gần đây trong 3 câu tiếng Anh.',
      frame: [
        'Ý chính: Nêu tên dự án hoặc nhiệm vụ bạn phụ trách',
        'Chi tiết: Dùng thì quá khứ kể một việc cụ thể bạn đã làm',
        'Câu kết: Nêu kết quả hoặc điều đồng đội dùng được từ việc đó',
      ],
      sampleSentence:
        'Last month, I helped my team update the onboarding guide so new members could start faster.',
      selfChecks: [
        'Mình đã nói thành tiếng trọn vẹn cả 3 ý ngắn',
        'Mình đã dùng động từ ở thì quá khứ khi kể việc đã làm',
        'Mình ngắt nghỉ giữa các cụm từ để người nghe dễ theo dõi',
      ],
    },
  },
  communication: {
    id: 'communication',
    title: 'Giao tiếp hằng ngày',
    subtitle: 'Luyện nghe lý do thay đổi kế hoạch, hỏi đáp tự nhiên và viết tin nhắn hẹn lại lịch.',
    durationLabel: '~5 phút',
    registrationGoal: 'Giao tiếp hằng ngày',
    listening: {
      intro:
        'Nghe đoạn hội thoại ngắn về một buổi hẹn phải thay đổi kế hoạch rồi chọn thông tin chính xác.',
      audioPath: TRIAL_AUDIO_PATH,
      transcriptNote:
        'Kế hoạch gặp mặt phải dời lịch do phòng họp đã được đặt cho việc khác; trước buổi gặp mới, mọi người chỉ cần chuẩn bị một bản cập nhật ngắn.',
      questions: [
        {
          id: 'reason',
          prompt: 'Vì sao hai người phải thay đổi kế hoạch?',
          options: {
            a: 'Một thành viên nghỉ ốm',
            b: 'Phòng họp đã được đặt cho việc khác',
            c: 'Nhóm chưa hoàn thành công việc',
          },
          correctOption: 'b',
          explanation: 'Phòng họp đã có lịch đặt trước nên hai người cần chọn thời điểm khác.',
        },
        {
          id: 'preparation',
          prompt: 'Mỗi người cần chuẩn bị gì cho buổi gặp mới?',
          options: {
            a: 'Một câu hỏi về dự án',
            b: 'Một bản cập nhật ngắn',
            c: 'Một bản báo cáo đầy đủ',
          },
          correctOption: 'b',
          explanation: 'Hai người chỉ cần chuẩn bị một bản cập nhật ngắn, không cần báo cáo dài.',
        },
      ],
    },
    reading: {
      intro: 'Đọc đoạn tin nhắn hẹn gặp ngắn và chọn cách phản hồi lịch sự, tự nhiên.',
      passage:
        'Hi Minh, our usual cafe is closed for repairs this Thursday. Could we move our coffee chat to Friday morning instead? Let me know what time works best for you.',
      questions: [
        {
          id: 'polite-ask',
          prompt: 'Câu nào sửa lỗi diễn đạt để hỏi đổi lịch tự nhiên hơn?',
          beforeSnippet: 'We move our coffee chat to Friday?',
          wrongWord: 'We move',
          rightWord: 'Could we move',
          options: {
            a: 'Could we move our coffee chat to Friday?',
            b: 'Move coffee chat Friday by us?',
            c: 'Did we moving our coffee chat Friday?',
          },
          correctOption: 'a',
          explanation:
            '"Could we + động từ nguyên mẫu...?" là cách đề nghị đổi lịch nhẹ nhàng, tự nhiên.',
        },
        {
          id: 'follow-up',
          prompt:
            'Khi muốn hỏi tiếp để duy trì hội thoại sau lời kể của bạn bè, câu nào phù hợp nhất?',
          options: {
            a: 'Finish talking now.',
            b: 'How did you solve it in the end?',
            c: 'Tell me nothing more.',
          },
          correctOption: 'b',
          explanation:
            'Một câu hỏi mở ngắn như "How did you solve it...?" giúp cuộc trò chuyện tiếp nối tự nhiên.',
        },
      ],
    },
    writing: {
      prompt:
        'Viết một tin nhắn ngắn (1–2 câu tiếng Anh) xin dời buổi hẹn sang ngày khác và đề xuất giờ mới.',
      sourceSentence: 'Sorry, I busy Thursday. Meet Friday 10 AM?',
      starterHint:
        'Gợi ý: Mở đầu lịch sự (Sorry / Hi / Could we) + động từ đổi hẹn (move / reschedule / meet) + ngày hoặc giờ mới.',
      minWords: 6,
      requiredGroups: [
        {
          label: 'Có lời mở đầu hoặc cách hỏi lịch sự (ví dụ: Could, Can, Would, Sorry, Hi)',
          pattern: '\\b(could|can|would|sorry|hi|hello|please)\\b',
        },
        {
          label:
            'Có ý đổi lịch và thời gian mới (ví dụ: move, reschedule, meet, Friday, tomorrow, morning)',
          pattern:
            '\\b(move|reschedule|change|meet|monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|morning|afternoon|evening|am|pm)\\b',
        },
      ],
      pitfalls: [
        {
          pattern: '\\bi\\s+busy\\b',
          message: 'Thiếu động từ to-be sau "I": hãy viết "I am busy" hoặc "I’m busy".',
        },
      ],
      modelAnswer: 'Sorry, I’m busy this Thursday. Could we meet on Friday at 10 AM instead?',
    },
    speaking: {
      prompt: 'Thực hành nói lời hẹn lại một cuộc trò chuyện với bạn hoặc đồng nghiệp.',
      frame: [
        'Mở lời: Chào ngắn và nói lý do cần đổi giờ',
        'Đề xuất: Hỏi xem thứ Sáu hoặc khung giờ mới có tiện không',
        'Xác nhận: Nhắc lại một chi tiết nhỏ trước khi kết thúc',
      ],
      sampleSentence:
        'Hi! Something came up on Thursday, so could we move our coffee chat to Friday at 10 AM?',
      selfChecks: [
        'Mình đã mở đầu lịch sự và nêu rõ thời gian mới',
        'Mình lên giọng nhẹ ở cuối câu hỏi "Could we...?"',
        'Mình nói trôi chảy mà không phải dừng giữa cụm từ',
      ],
    },
  },
  exam: {
    id: 'exam',
    title: 'Luyện thi & học thuật',
    subtitle:
      'Luyện nghe nắm ý chính, tìm dẫn chứng trong đoạn đọc và viết câu nêu lý do mạch lạc.',
    durationLabel: '~5 phút',
    registrationGoal: 'Chuẩn bị cho kỳ thi',
    listening: {
      intro: 'Nghe đoạn hội thoại một lần và xác định mục đích chính cùng chi tiết chuẩn bị.',
      audioPath: TRIAL_AUDIO_PATH,
      transcriptNote:
        'Mục đích của cuộc trao đổi là đổi lịch họp nhóm, và yêu cầu chuẩn bị cho mỗi thành viên là một bản cập nhật ngắn.',
      questions: [
        {
          id: 'purpose',
          prompt: 'Ý chính (gist) của đoạn hội thoại là gì?',
          options: {
            a: 'Đổi lịch buổi trao đổi của nhóm',
            b: 'Tuyển thêm người cho nhóm',
            c: 'Chọn một dự án mới',
          },
          correctOption: 'a',
          explanation: 'Nắm ý chính ngay câu mở đầu giúp tránh bị nhiễu bởi chi tiết phụ.',
        },
        {
          id: 'preparation',
          prompt: 'Chi tiết chính xác về phần chuẩn bị của mỗi người là gì?',
          options: {
            a: 'Một câu hỏi về dự án',
            b: 'Một bản cập nhật ngắn',
            c: 'Một bản báo cáo đầy đủ',
          },
          correctOption: 'b',
          explanation:
            'Trong bài thi nghe, hãy phân biệt "short update" (bản cập nhật ngắn) với "full report" (báo cáo đầy đủ).',
        },
      ],
    },
    reading: {
      intro: 'Đọc đoạn ngắn dưới đây, đối chiếu dẫn chứng và chọn câu chuẩn xác về mặt ngữ pháp.',
      passage:
        'Regular short speaking practice helps learners recall vocabulary faster than occasional long cramming sessions. When learners review mistakes within 24 hours, they remember correct sentence patterns more reliably.',
      questions: [
        {
          id: 'evidence',
          prompt: 'Theo đoạn văn, yếu tố nào giúp ghi nhớ mẫu câu đúng chắc chắn hơn?',
          options: {
            a: 'Học dồn nhiều giờ vào cuối tuần',
            b: 'Xem lại lỗi sai trong vòng 24 giờ',
            c: 'Chỉ học từ vựng mới mà không nói',
          },
          correctOption: 'b',
          explanation: 'Dẫn chứng nằm ở câu thứ hai: "review mistakes within 24 hours".',
        },
        {
          id: 'academic-grammar',
          prompt: 'Cách sửa nào giúp câu nêu quan điểm đúng ngữ pháp và mạch lạc hơn?',
          beforeSnippet: 'Short practice help learners remember words better.',
          wrongWord: 'help',
          rightWord: 'helps',
          options: {
            a: 'Đổi "help" thành "helps" vì chủ ngữ số ít ("Short practice")',
            b: 'Đổi "learners" thành "learner"',
            c: 'Bỏ từ "better"',
          },
          correctOption: 'a',
          explanation:
            'Cụm danh từ không đếm được "Short practice" đi với động từ chia số ít "helps".',
        },
      ],
    },
    writing: {
      prompt:
        'Viết 1–2 câu nêu quan điểm vì sao luyện tập ngắn mỗi ngày hiệu quả hơn học dồn, có dùng từ nối chỉ nguyên nhân.',
      sourceSentence: 'Daily short practice is effective. Learners remember better.',
      starterHint:
        'Gợi ý: Kết nối hai ý bằng từ nối như because, since, as, so, hoặc therefore (tối thiểu 8 từ).',
      minWords: 8,
      requiredGroups: [
        {
          label:
            'Nêu được chủ đề luyện tập / học hằng ngày (practice, daily, study, learners, vocabulary)',
          pattern: '\\b(practice|daily|study|learn|learners|vocabulary|words|speaking|short)\\b',
        },
        {
          label: 'Có từ nối lập luận (because, since, as, therefore, so, for example)',
          pattern: '\\b(because|since|as|therefore|so|for example|such as)\\b',
        },
      ],
      pitfalls: [
        {
          pattern: '\\bpractice\\s+help\\b',
          message: 'Lưu ý chia động từ số ít sau "practice": viết "practice helps".',
        },
      ],
      modelAnswer:
        'Daily short practice is effective because learners review vocabulary regularly and remember patterns better.',
    },
    speaking: {
      prompt:
        'Trả lời ngắn theo khung 3 bước (Quan điểm → Ví dụ → Kết luận) về thói quen học tiếng Anh.',
      frame: [
        'Quan điểm: Nêu lựa chọn của bạn (ví dụ: luyện 15 phút mỗi ngày)',
        'Ví dụ: Kể một cách ôn tập cụ thể như nghe lại câu vừa sửa',
        'Kết luận: Chốt lại lợi ích rõ nhất với bản thân',
      ],
      sampleSentence:
        'I prefer practicing 15 minutes every day because reviewing small mistakes right away helps me speak more naturally.',
      selfChecks: [
        'Mình đã nêu rõ quan điểm ngay ở câu đầu tiên',
        'Mình có dùng ít nhất một từ nối nguyên nhân hoặc ví dụ ("because", "for example")',
        'Mình kết thúc bằng một câu chốt ngắn gọn',
      ],
    },
  },
};

export function isTrialTrackId(value: unknown): value is TrialTrackId {
  return value === 'career' || value === 'communication' || value === 'exam';
}

export function isTrialStep(value: unknown): value is TrialStep {
  return (
    value === 'pick' ||
    value === 'listening' ||
    value === 'reading' ||
    value === 'writing' ||
    value === 'speaking' ||
    value === 'summary'
  );
}

export function registrationGoalForTrack(trackId: TrialTrackId): string {
  return TRIAL_TRACKS[trackId].registrationGoal;
}

export function createInitialTrialDraft(): TrialDraft {
  return {
    trackId: null,
    step: 'pick',
    listeningAnswers: {},
    listeningChecked: false,
    readingAnswers: {},
    readingChecked: false,
    writingText: '',
    writingChecked: false,
    speakingChecks: [false, false, false],
    speakingRecorded: false,
  };
}

export function scoreChoiceQuestions(
  questions: readonly { id: string; correctOption: TrialOptionKey }[],
  answers: Readonly<Record<string, TrialOptionKey>>,
): { correct: number; total: number; answered: number } {
  let correct = 0;
  let answered = 0;
  for (const question of questions) {
    const selected = answers[question.id];
    if (selected !== undefined) {
      answered += 1;
      if (selected === question.correctOption) {
        correct += 1;
      }
    }
  }
  return { correct, total: questions.length, answered };
}

export function evaluateTrialWriting(
  prompt: TrialWritingPrompt,
  rawInput: string,
): TrialWritingEvaluation {
  const normalized = rawInput.trim().slice(0, 600);
  const words = normalized ? normalized.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const lower = normalized.toLowerCase();

  if (wordCount < prompt.minWords) {
    return {
      status: 'incomplete',
      wordCount,
      matchedHints: [],
      feedback: `Câu hiện có ${wordCount} từ, cần tối thiểu ${prompt.minWords} từ để kiểm tra đủ ý.`,
      suggestions: [prompt.starterHint],
    };
  }

  const matchedHints: string[] = [];
  const suggestions: string[] = [];

  for (const pitfall of prompt.pitfalls) {
    if (new RegExp(pitfall.pattern, 'i').test(lower)) {
      suggestions.push(pitfall.message);
    }
  }

  for (const group of prompt.requiredGroups) {
    if (new RegExp(group.pattern, 'i').test(lower)) {
      matchedHints.push(group.label);
    } else {
      suggestions.push(group.label);
    }
  }

  if (suggestions.length === 0 && matchedHints.length === prompt.requiredGroups.length) {
    return {
      status: 'strong',
      wordCount,
      matchedHints,
      feedback: 'Câu viết rõ ý, đủ cấu trúc gợi ý và đúng trọng tâm bài tập.',
      suggestions: [],
    };
  }

  return {
    status: 'needs_revision',
    wordCount,
    matchedHints,
    feedback: 'Bạn đã viết đủ độ dài, hãy chỉnh thêm 1–2 điểm dưới đây để câu tự nhiên hơn.',
    suggestions,
  };
}

export function buildTrialSummary(track: TrialTrack, draft: TrialDraft): TrialSummary {
  const listeningScore = scoreChoiceQuestions(track.listening.questions, draft.listeningAnswers);
  const readingScore = scoreChoiceQuestions(track.reading.questions, draft.readingAnswers);
  const writingEvaluation = evaluateTrialWriting(track.writing, draft.writingText);
  const speakingCheckedCount = draft.speakingChecks.filter(Boolean).length;
  const nextSteps: string[] = [];

  if (listeningScore.correct < listeningScore.total) {
    nextSteps.push(
      'Nghe lại đoạn hội thoại ngắn và ghi chú mốc thời gian hoặc yêu cầu chuẩn bị trước khi chọn đáp án.',
    );
  }
  if (readingScore.correct < readingScore.total) {
    nextSteps.push(
      'Khi đọc lại câu của mình, kiểm tra thì của động từ và cụm mở đầu lịch sự trước khi gửi.',
    );
  }
  if (writingEvaluation.status !== 'strong') {
    nextSteps.push(
      'Thử viết lại câu ngắn theo mẫu đối chiếu để giữ đủ động từ chính và từ khóa ngữ cảnh.',
    );
  }
  if (speakingCheckedCount < 3) {
    nextSteps.push('Đọc thành tiếng theo khung 3 ý và tự thu âm 1 lần để nghe lại nhịp ngắt nghỉ.');
  }
  if (nextSteps.length === 0) {
    nextSteps.push(
      'Bạn đã hoàn thành tốt bài thử ngắn; bước tiếp theo là đặt đánh giá 1-1 với giáo viên để nhận lộ trình chi tiết.',
    );
  }

  return {
    trackId: track.id,
    trackTitle: track.title,
    listeningScore,
    readingScore,
    writingEvaluation,
    speakingCheckedCount,
    speakingRecorded: draft.speakingRecorded,
    nextSteps,
  };
}

function isOptionKey(value: unknown): value is TrialOptionKey {
  return value === 'a' || value === 'b' || value === 'c';
}

function sanitizeAnswers(raw: unknown): Record<string, TrialOptionKey> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, TrialOptionKey> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (isOptionKey(value)) {
      result[key] = value;
    }
  }
  return result;
}

export function readTrialDraft(
  storage: Pick<Storage, 'getItem'> | undefined = typeof sessionStorage !== 'undefined'
    ? sessionStorage
    : undefined,
): TrialDraft {
  const initial = createInitialTrialDraft();
  if (!storage) return initial;
  try {
    const rawText = storage.getItem(TRIAL_STORAGE_KEY);
    if (!rawText) return initial;
    const parsed: unknown = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return initial;
    const record = parsed as Record<string, unknown>;
    const trackId = isTrialTrackId(record.trackId) ? record.trackId : null;
    const step = isTrialStep(record.step) ? record.step : 'pick';
    if (!trackId && step !== 'pick') return initial;

    const checksRaw = Array.isArray(record.speakingChecks) ? record.speakingChecks : [];
    const speakingChecks: [boolean, boolean, boolean] = [
      Boolean(checksRaw[0]),
      Boolean(checksRaw[1]),
      Boolean(checksRaw[2]),
    ];

    return {
      trackId,
      step: trackId ? step : 'pick',
      listeningAnswers: sanitizeAnswers(record.listeningAnswers),
      listeningChecked: Boolean(record.listeningChecked),
      readingAnswers: sanitizeAnswers(record.readingAnswers),
      readingChecked: Boolean(record.readingChecked),
      writingText: typeof record.writingText === 'string' ? record.writingText.slice(0, 600) : '',
      writingChecked: Boolean(record.writingChecked),
      speakingChecks,
      speakingRecorded: Boolean(record.speakingRecorded),
    };
  } catch {
    return initial;
  }
}

export function writeTrialDraft(
  draft: TrialDraft,
  storage: Pick<Storage, 'setItem'> | undefined = typeof sessionStorage !== 'undefined'
    ? sessionStorage
    : undefined,
): void {
  if (!storage) return;
  try {
    storage.setItem(TRIAL_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota or restricted-mode failures.
  }
}

export function clearTrialDraft(
  storage: Pick<Storage, 'removeItem'> | undefined = typeof sessionStorage !== 'undefined'
    ? sessionStorage
    : undefined,
): void {
  if (!storage) return;
  try {
    storage.removeItem(TRIAL_STORAGE_KEY);
  } catch {
    // Ignore storage access failures.
  }
}
