import { expect, test } from '@playwright/test';
import type { Page, Route } from '@playwright/test';

const uid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const NOW = '2026-12-15T09:00:00Z';
const TODAY_VN = '2026-12-15';
const FORBIDDEN_FSRS_RE = /\bFSRS\b/i;

const studentUser = {
  id: uid(11),
  display_name: 'Trần Minh Châu',
  email: 'minhchau-s45@example.invalid',
  roles: ['student'],
  permissions: [],
  admin_roles: [],
  status: 'active',
  version: 1,
  must_change_password: false,
  created_at: '2026-11-01T00:00:00Z',
};

const teacherId = uid(12);
const enrollment = {
  id: uid(13),
  student_id: studentUser.id,
  mentor_id: teacherId,
  course_id: uid(14),
  student_display_name: studentUser.display_name,
  course_title_snapshot: 'IELTS Giao tiếp & Shadowing 1–1',
  agreed_price_vnd: 9_600_000,
  package_units_snapshot: 12,
  status: 'active',
  onboarding_policy_snapshot: 'flexible',
  onboarding_status: 'ready',
  version: 1,
  created_at: '2026-11-01T00:00:00Z',
};

const readingSessionId = uid(31);
const convId = uid(32);
const paperPracticeId = uid(41);
const paperBeginnerId = uid(42);
const paperWritingTask2Id = uid(43);
const attemptPracticeId = uid(51);
const attemptExamId = uid(52);
const attemptGradedExamId = uid(53);
const qReadId = uid(61);

const rubric = {
  version: 'ielts-academic-v1',
  title: 'IELTS Học thuật',
  scale_label: 'Band 0.0 – 9.0',
  unit_label: 'band',
  scale_min: 0,
  scale_max: 9,
  step: 0.5,
};

interface MockDictionaryEntry {
  word: string;
  normalized: string;
  ipa: string;
  audio_hint: { us: string; uk: string };
  pos: string;
  primary_meaning_vi: string;
  meanings: Array<{
    pos: string;
    definition_vi: string;
    example_en: string;
    example_vi: string;
  }>;
  collocations: Array<{ phrase: string; meaning_vi: string }>;
  word_family: string[];
  vietnamese_pitfall: string | null;
  confusable_pair: { other_word: string; distinction_vi: string } | null;
  source: 'lexicon' | 'ai_live' | 'fallback';
}

const DICTIONARY_ENTRIES: Record<string, MockDictionaryEntry> = {
  affect: {
    word: 'affect',
    normalized: 'affect',
    ipa: '/əˈfekt/',
    audio_hint: { us: '/əˈfekt/', uk: '/əˈfekt/' },
    pos: 'verb',
    primary_meaning_vi: 'ảnh hưởng đến, tác động đến',
    meanings: [
      {
        pos: 'verb',
        definition_vi: 'Gây tác động trực tiếp lên sự việc hoặc con người.',
        example_en: 'Traffic delays directly affect urban commuters.',
        example_vi: 'Kẹt xe ảnh hưởng trực tiếp tới người đi làm ở đô thị.',
      },
    ],
    collocations: [{ phrase: 'directly affect', meaning_vi: 'ảnh hưởng trực tiếp' }],
    word_family: ['effect', 'effective', 'affected'],
    vietnamese_pitfall: 'Không thêm giới từ "to" sau "affect".',
    confusable_pair: {
      other_word: 'effect',
      distinction_vi: '"affect" là động từ tác động, còn "effect" thường là danh từ kết quả.',
    },
    source: 'lexicon',
  },
  effect: {
    word: 'effect',
    normalized: 'effect',
    ipa: '/ɪˈfekt/',
    audio_hint: { us: '/ɪˈfekt/', uk: '/ɪˈfekt/' },
    pos: 'noun',
    primary_meaning_vi: 'tác động, hiệu quả, kết quả',
    meanings: [
      {
        pos: 'noun',
        definition_vi: 'Kết quả hoặc thay đổi tạo ra bởi một nguyên nhân.',
        example_en: 'Daily shadowing has a clear effect on fluency.',
        example_vi: 'Shadowing hằng ngày tạo hiệu quả rõ rệt cho độ trôi chảy.',
      },
    ],
    collocations: [{ phrase: 'have an effect on', meaning_vi: 'có tác động lên' }],
    word_family: ['affect', 'effective', 'effectively'],
    vietnamese_pitfall: 'Dùng với động từ "have": have an effect on.',
    confusable_pair: {
      other_word: 'affect',
      distinction_vi: '"effect" là danh từ kết quả, còn "affect" là động từ tác động.',
    },
    source: 'lexicon',
  },
  effective: {
    word: 'effective',
    normalized: 'effective',
    ipa: '/ɪˈfek.tɪv/',
    audio_hint: { us: '/ɪˈfek.tɪv/', uk: '/ɪˈfek.tɪv/' },
    pos: 'adjective',
    primary_meaning_vi: 'hiệu quả, mang lại kết quả tốt',
    meanings: [
      {
        pos: 'adjective',
        definition_vi: 'Đạt được kết quả như mong đợi.',
        example_en: 'Short daily sessions are highly effective.',
        example_vi: 'Các phiên học ngắn mỗi ngày mang lại hiệu quả cao.',
      },
    ],
    collocations: [{ phrase: 'highly effective', meaning_vi: 'rất hiệu quả' }],
    word_family: ['effect', 'effectively', 'effectiveness'],
    vietnamese_pitfall: null,
    confusable_pair: null,
    source: 'lexicon',
  },
  sustainable: {
    word: 'sustainable',
    normalized: 'sustainable',
    ipa: '/səˈsteɪ.nə.bəl/',
    audio_hint: { us: '/səˈsteɪ.nə.bəl/', uk: '/səˈsteɪ.nə.bəl/' },
    pos: 'adjective',
    primary_meaning_vi: 'bền vững, duy trì lâu dài',
    meanings: [
      {
        pos: 'adjective',
        definition_vi: 'Duy trì được lâu dài mà không làm cạn kiệt nguồn lực.',
        example_en: 'Cities invest in sustainable public transit.',
        example_vi: 'Các thành phố đầu tư giao thông công cộng bền vững.',
      },
    ],
    collocations: [{ phrase: 'sustainable transit', meaning_vi: 'giao thông bền vững' }],
    word_family: ['sustain', 'sustainability'],
    vietnamese_pitfall: null,
    confusable_pair: null,
    source: 'lexicon',
  },
  resilient: {
    word: 'resilient',
    normalized: 'resilient',
    ipa: '/rɪˈzɪl.jənt/',
    audio_hint: { us: '/rɪˈzɪl.jənt/', uk: '/rɪˈzɪl.jənt/' },
    pos: 'adjective',
    primary_meaning_vi: 'kiên cường, phục hồi nhanh',
    meanings: [
      {
        pos: 'adjective',
        definition_vi: 'Phục hồi nhanh trước áp lực và thay đổi.',
        example_en: 'Coastal planners build resilient bridges.',
        example_vi: 'Người quy hoạch ven biển xây dựng các cây cầu bền vững.',
      },
    ],
    collocations: [{ phrase: 'resilient network', meaning_vi: 'mạng lưới vững vàng' }],
    word_family: ['resilience'],
    vietnamese_pitfall: null,
    confusable_pair: {
      other_word: 'resistant',
      distinction_vi: '"resilient" là phục hồi nhanh, còn "resistant" là chống chịu.',
    },
    source: 'lexicon',
  },
};

interface MockReviewCard {
  id: string;
  enrollment_id: string;
  student_id: string;
  source_type: string;
  source_id: string | null;
  skill: string;
  category: string;
  prompt_front: string;
  answer_back: string;
  example_sentence: string | null;
  learning_plan_item_id: string | null;
  deck_name: string | null;
  leitner_box: number;
  fsrs_state: string;
  fsrs_stability: number;
  fsrs_difficulty: number;
  fsrs_retrievability: number;
  due_at: string;
  last_reviewed_at: string | null;
  repetitions: number;
  lapses: number;
  status: string;
  is_due: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

const initialReviewCards: MockReviewCard[] = [
  {
    id: uid(101),
    enrollment_id: enrollment.id,
    student_id: studentUser.id,
    source_type: 'lesson_error',
    source_id: uid(199),
    skill: 'speaking',
    category: 'grammar',
    prompt_front: 'I work here since 2022',
    answer_back: 'I have worked here since 2022',
    example_sentence: 'I have worked here since 2022.',
    learning_plan_item_id: null,
    deck_name: null,
    leitner_box: 1,
    fsrs_state: 'learning',
    fsrs_stability: 3.1,
    fsrs_difficulty: 5.2,
    fsrs_retrievability: 0.9,
    due_at: NOW,
    last_reviewed_at: null,
    repetitions: 1,
    lapses: 0,
    status: 'active',
    is_due: true,
    version: 1,
    created_at: '2026-12-12T09:00:00Z',
    updated_at: '2026-12-12T09:00:00Z',
  },
  {
    id: uid(102),
    enrollment_id: enrollment.id,
    student_id: studentUser.id,
    source_type: 'ai_practice_error',
    source_id: uid(198),
    skill: 'speaking',
    category: 'vocabulary',
    prompt_front: 'make a quick decision',
    answer_back: 'đưa ra quyết định nhanh',
    example_sentence: 'We had to make a quick decision before noon.',
    learning_plan_item_id: null,
    deck_name: 'Lỗi nói AI',
    leitner_box: 2,
    fsrs_state: 'review',
    fsrs_stability: 12.0,
    fsrs_difficulty: 4.5,
    fsrs_retrievability: 0.93,
    due_at: NOW,
    last_reviewed_at: '2026-12-13T09:00:00Z',
    repetitions: 2,
    lapses: 0,
    status: 'active',
    is_due: true,
    version: 1,
    created_at: '2026-12-11T09:00:00Z',
    updated_at: '2026-12-13T09:00:00Z',
  },
];

const readingSession = {
  id: readingSessionId,
  enrollment_id: enrollment.id,
  student_id: studentUser.id,
  skill: 'reading',
  mode: 'skill_practice',
  difficulty_band: 'core',
  status: 'in_progress',
  topic_title: 'Urban Transit Resilience',
  focus_goal_id: null,
  source_lesson_error_id: null,
  source_takeaway_id: null,
  writing_task_type: null,
  speaking_part_kind: null,
  resolved_rubric: rubric,
  prompt_payload: {
    skill: 'reading',
    difficulty_band: 'core',
    passage_title: 'Sustainable Transit for Resilient Cities',
    instructions: 'Đọc đoạn văn và chọn đáp án đúng.',
    passage_text:
      'Sustainable public transit networks directly affect how resilient coastal communities remain during severe weather. Planners monitor transit demand closely so commuters avoid unexpected delays.',
    questions: [
      {
        question_id: 'q1',
        prompt: 'What helps coastal communities stay resilient?',
        options: [
          { key: 'A', text: 'Sustainable public transit networks' },
          { key: 'B', text: 'Closing evening bus routes' },
          { key: 'C', text: 'Cancelling commuter trains' },
          { key: 'D', text: 'Removing cycling lanes' },
        ],
        correct_option: 'A',
        explanation:
          'Đoạn [1] nêu rõ mạng lưới giao thông công cộng bền vững giúp cộng đồng kiên cường.',
      },
    ],
  },
  attempts: [],
  error_code: null,
  version: 1,
  created_at: NOW,
  updated_at: NOW,
};

const sentenceDrillsPayload = {
  enrollment_id: enrollment.id,
  items: [
    {
      id: 'drill-1',
      english: 'I have worked at this studio since 2022.',
      vietnamese: 'Tôi đã làm việc tại xưởng này từ năm 2022.',
      tokens: ['I', 'have', 'worked', 'at', 'this', 'studio', 'since', '2022'],
      focus_tag: 'tense',
      source_kind: 'lesson_error',
      source_label: 'Lỗi buổi học 1–1',
      hint: 'Dùng Hiện tại hoàn thành với since.',
    },
  ],
};

function makePhraseModules() {
  return [
    {
      module_key: 'colloc-make-do',
      group: 'collocations',
      group_label_vi: 'Collocations & Idioms',
      title_vi: 'Phân biệt Make và Do trong giao tiếp hằng ngày',
      subtitle_vi: 'Tránh lỗi dịch từng chữ từ tiếng Việt sang tiếng Anh.',
      cefr_level: 'B1',
      estimated_minutes: 8,
      contrast_pair: {
        wrong_en: 'I did a lot of mistakes in my report.',
        right_en: 'I made a lot of mistakes in my report.',
        note_vi: 'Trong tiếng Anh, "mistakes" và "decisions" luôn đi với động từ "make".',
      },
      rules_vi: ['Dùng "make" cho quyết định, sai lầm và kết quả tạo ra.'],
      phrases: [
        {
          id: 'p1',
          phrase_en: 'make a mistake',
          meaning_vi: 'mắc lỗi',
          ipa: '/meɪk ə mɪˈsteɪk/',
          example_en: 'Everyone can make a mistake when speaking quickly.',
          example_vi: 'Ai cũng có thể mắc lỗi khi nói nhanh.',
          vietnamese_trap_vi: 'Không dùng "do a mistake".',
        },
        {
          id: 'p2',
          phrase_en: 'make a decision',
          meaning_vi: 'đưa ra quyết định',
          ipa: '/meɪk ə dɪˈsɪʒ.ən/',
          example_en: 'We need to make a decision before Friday.',
          example_vi: 'Chúng ta cần đưa ra quyết định trước thứ Sáu.',
          vietnamese_trap_vi: null,
        },
        {
          id: 'p3',
          phrase_en: 'do homework',
          meaning_vi: 'làm bài tập về nhà',
          ipa: '/duː ˈhəʊm.wɜːk/',
          example_en: 'She prefers to do homework in the evening.',
          example_vi: 'Cô ấy thích làm bài tập vào buổi tối.',
          vietnamese_trap_vi: null,
        },
        {
          id: 'p4',
          phrase_en: 'make progress',
          meaning_vi: 'tiến bộ',
          ipa: '/meɪk ˈprəʊ.ɡres/',
          example_en: 'You will make progress with daily practice.',
          example_vi: 'Bạn sẽ tiến bộ khi luyện tập hằng ngày.',
          vietnamese_trap_vi: null,
        },
        {
          id: 'p5',
          phrase_en: 'do research',
          meaning_vi: 'làm nghiên cứu, tìm hiểu',
          ipa: '/duː rɪˈsɜːtʃ/',
          example_en: 'Let us do research on local market trends.',
          example_vi: 'Hãy nghiên cứu về xu hướng thị trường địa phương.',
          vietnamese_trap_vi: null,
        },
      ],
      practice_questions: [
        {
          id: 'pq1',
          prompt_vi: 'Chọn cụm tự nhiên khi nói "mắc một lỗi nhỏ".',
          sentence_with_blank: 'I ___ a small mistake in the email.',
          options: ['made', 'did', 'took'],
          correct_option: 'made',
          explanation_vi: 'Mistake luôn đi với make (quá khứ: made).',
        },
        {
          id: 'pq2',
          prompt_vi: 'Chọn cụm phù hợp cho "đưa ra quyết định".',
          sentence_with_blank: 'The team needs to ___ a decision today.',
          options: ['make', 'do', 'give'],
          correct_option: 'make',
          explanation_vi: 'Cụm chuẩn là make a decision.',
        },
        {
          id: 'pq3',
          prompt_vi: 'Chọn động từ đi với "research".',
          sentence_with_blank: 'We should ___ some research first.',
          options: ['do', 'make', 'build'],
          correct_option: 'do',
          explanation_vi: 'Research đi với động từ do.',
        },
      ],
      use_prompt: {
        prompt_vi: 'Viết câu tiếng Anh tự nhiên dùng các cụm mục tiêu dưới đây.',
        target_phrases: ['make a decision'],
        model_sentences: ['I want to make a decision about my study plan this weekend.'],
      },
      completed_steps: [] as number[],
      practice_score_pct: null as number | null,
      learner_sentences: [] as Array<{ phrase_en: string; sentence_en: string }>,
      assigned_by_teacher_id: teacherId,
      assigned_at: NOW,
      assigned_note: 'Ôn kỹ cặp Make/Do trước buổi nói thứ Năm.',
      completed_at: null as string | null,
      updated_at: NOW,
    },
    {
      module_key: 'colloc-work-time',
      group: 'collocations',
      group_label_vi: 'Collocations & Idioms',
      title_vi: 'Cụm từ quản lý thời hạn công việc',
      subtitle_vi: 'Diễn đạt tiến độ dự án rõ ràng.',
      cefr_level: 'B2',
      estimated_minutes: 10,
      contrast_pair: {
        wrong_en: 'We must finish the deadline.',
        right_en: 'We must meet the deadline.',
        note_vi: 'Đi với deadline dùng meet / miss, không dùng finish.',
      },
      rules_vi: ['Dùng meet a deadline (đúng hạn) và miss a deadline (trễ hạn).'],
      phrases: [
        {
          id: 'w1',
          phrase_en: 'meet a deadline',
          meaning_vi: 'hoàn thành đúng hạn',
          ipa: null,
          example_en: 'Our team worked together to meet the deadline.',
          example_vi: 'Nhóm đã phối hợp để hoàn thành đúng hạn.',
          vietnamese_trap_vi: null,
        },
        {
          id: 'w2',
          phrase_en: 'ahead of schedule',
          meaning_vi: 'sớm hơn tiến độ',
          ipa: null,
          example_en: 'We delivered the draft ahead of schedule.',
          example_vi: 'Chúng tôi bàn giao bản nháp sớm hơn tiến độ.',
          vietnamese_trap_vi: null,
        },
        {
          id: 'w3',
          phrase_en: 'behind schedule',
          meaning_vi: 'chậm tiến độ',
          ipa: null,
          example_en: 'The project is slightly behind schedule.',
          example_vi: 'Dự án hơi chậm tiến độ.',
          vietnamese_trap_vi: null,
        },
        {
          id: 'w4',
          phrase_en: 'set a priority',
          meaning_vi: 'đặt ưu tiên',
          ipa: null,
          example_en: 'Let us set a clear priority for today.',
          example_vi: 'Hãy đặt ưu tiên rõ ràng cho hôm nay.',
          vietnamese_trap_vi: null,
        },
        {
          id: 'w5',
          phrase_en: 'save time',
          meaning_vi: 'tiết kiệm thời gian',
          ipa: null,
          example_en: 'Templates save time during weekly reporting.',
          example_vi: 'Biểu mẫu giúp tiết kiệm thời gian báo cáo tuần.',
          vietnamese_trap_vi: null,
        },
      ],
      practice_questions: [
        {
          id: 'wq1',
          prompt_vi: 'Chọn động từ đi với deadline.',
          sentence_with_blank: 'We will ___ the deadline.',
          options: ['meet', 'finish'],
          correct_option: 'meet',
          explanation_vi: 'Meet a deadline.',
        },
        {
          id: 'wq2',
          prompt_vi: 'Chọn cụm sớm hơn tiến độ.',
          sentence_with_blank: 'The shipment arrived ___ schedule.',
          options: ['ahead of', 'before of'],
          correct_option: 'ahead of',
          explanation_vi: 'Ahead of schedule.',
        },
        {
          id: 'wq3',
          prompt_vi: 'Chọn cụm tiết kiệm thời gian.',
          sentence_with_blank: 'Shortcuts help us ___ time.',
          options: ['save', 'keep'],
          correct_option: 'save',
          explanation_vi: 'Save time.',
        },
      ],
      use_prompt: {
        prompt_vi: 'Đặt câu với meet a deadline.',
        target_phrases: ['meet a deadline'],
        model_sentences: ['We organized our tasks early to meet a deadline.'],
      },
      completed_steps: [] as number[],
      practice_score_pct: null as number | null,
      learner_sentences: [] as Array<{ phrase_en: string; sentence_en: string }>,
      assigned_by_teacher_id: null,
      assigned_at: null,
      assigned_note: null,
      completed_at: null as string | null,
      updated_at: null as string | null,
    },
  ];
}

function makeVideoDrills() {
  const emptyProgress = (mode: string, total: number) => ({
    mode,
    completed_segments: 0,
    total_segments: total,
    best_score_pct: null as number | null,
    last_segment_index: 0,
    attempts_count: 0,
    completed_at: null as string | null,
    updated_at: null as string | null,
  });

  return [
    {
      video_key: 'teacher-cafe-order',
      title: 'Ordering Coffee Naturally',
      title_vi: 'Gọi đồ uống tự nhiên tại quán cà phê',
      cefr_level: 'A2',
      topic: 'Giao tiếp hằng ngày',
      duration_seconds: 48,
      speaker_accent: 'US',
      source_url: null,
      is_teacher_assigned: true,
      assigned_by_teacher_id: teacherId,
      lesson_id: null,
      teacher_note: 'Chú ý ngữ điệu câu hỏi lịch sự.',
      segments: [
        {
          start_sec: 0,
          end_sec: 12,
          text_en: 'Could I have an iced latte with oat milk please?',
          text_vi: 'Cho tôi một ly latte đá với sữa yến mạch được không?',
          focus_words: ['iced', 'latte', 'oat'],
        },
        {
          start_sec: 12,
          end_sec: 24,
          text_en: 'Sure, would you like less sugar today?',
          text_vi: 'Chắc chắn rồi, hôm nay bạn có muốn ít đường không?',
          focus_words: ['less', 'sugar'],
        },
      ],
      questions: [
        {
          id: 'vq1',
          prompt_en: 'What milk does the customer request?',
          prompt_vi: 'Khách hàng yêu cầu loại sữa nào?',
          options: ['Oat milk', 'Whole milk', 'Almond milk'],
          correct_index: 0,
          explanation_vi: 'Khách gọi "an iced latte with oat milk".',
        },
      ],
      progress_by_mode: {
        dictation: emptyProgress('dictation', 2),
        shadowing: emptyProgress('shadowing', 2),
        sentence_builder: emptyProgress('sentence_builder', 2),
        comprehension: emptyProgress('comprehension', 1),
      },
    },
    {
      video_key: 'b2-sync-clip',
      title: 'Leading a Weekly Product Sync',
      title_vi: 'Điều phối buổi họp tiến độ sản phẩm',
      cefr_level: 'B2',
      topic: 'Công sở',
      duration_seconds: 95,
      speaker_accent: 'UK',
      source_url: null,
      is_teacher_assigned: false,
      assigned_by_teacher_id: null,
      lesson_id: null,
      teacher_note: null,
      segments: [
        {
          start_sec: 0,
          end_sec: 15,
          text_en: 'Let us align on this week milestones first.',
          text_vi: 'Hãy thống nhất các cột mốc tuần này trước.',
          focus_words: ['align', 'milestones'],
        },
      ],
      questions: [
        {
          id: 'vq2',
          prompt_en: 'What is the first agenda item?',
          prompt_vi: 'Nội dung đầu tiên của buổi họp là gì?',
          options: ['Weekly milestones', 'Budget cuts'],
          correct_index: 0,
          explanation_vi: 'Người nói mở đầu bằng "align on this week milestones".',
        },
      ],
      progress_by_mode: {
        dictation: emptyProgress('dictation', 1),
        shadowing: emptyProgress('shadowing', 1),
        sentence_builder: emptyProgress('sentence_builder', 1),
        comprehension: emptyProgress('comprehension', 1),
      },
    },
  ];
}

const primaryExamPaper = {
  id: paperPracticeId,
  title: 'IELTS Academic Reading Passage 01',
  summary: 'Luyện đọc hiểu đoạn văn trình độ trung cấp.',
  source_type: 'practice_bank',
  visibility: 'public_bank',
  exam_track: 'ielts',
  cefr_level: 'B2',
  focus_skills: ['reading'],
  duration_minutes: 30,
  is_timed: true,
  pass_percent: 70,
  question_count: 1,
  attachment_count: 0,
  attempts_count: 1,
  best_percent: 82,
  latest_attempt_id: attemptGradedExamId,
  latest_attempt_status: 'graded',
  wrong_question_count: 0,
  assignment: null,
  learning_package: null,
};

const examPapers = [
  primaryExamPaper,
  {
    id: paperBeginnerId,
    title: 'General Listening Part 1 Starter',
    summary: 'Bài nghe làm quen trình độ A2.',
    source_type: 'practice_bank',
    visibility: 'public_bank',
    exam_track: 'general',
    cefr_level: 'A2',
    focus_skills: ['listening'],
    duration_minutes: 15,
    is_timed: true,
    pass_percent: 70,
    question_count: 1,
    attachment_count: 0,
    attempts_count: 0,
    best_percent: null,
    latest_attempt_id: null,
    latest_attempt_status: null,
    wrong_question_count: 0,
    assignment: null,
    learning_package: null,
  },
  {
    id: paperWritingTask2Id,
    title: 'IELTS Writing Task 2 Opinion Essay',
    summary: 'Luyện viết luận trình độ C1.',
    source_type: 'practice_bank',
    visibility: 'public_bank',
    exam_track: 'ielts',
    cefr_level: 'C1',
    focus_skills: ['writing'],
    duration_minutes: 40,
    is_timed: true,
    pass_percent: 70,
    question_count: 1,
    attachment_count: 0,
    attempts_count: 0,
    best_percent: null,
    latest_attempt_id: null,
    latest_attempt_status: null,
    wrong_question_count: 0,
    assignment: null,
    learning_package: null,
  },
];

const primaryReadQuestion = {
  id: qReadId,
  order_index: 1,
  skill: 'reading',
  question_type: 'mcq',
  passage:
    'Sustainable public transit networks directly affect how resilient coastal cities remain.',
  prompt: 'Which factor directly affects coastal city resilience?',
  options: [
    { key: 'A', text: 'Sustainable public transit networks' },
    { key: 'B', text: 'Closing commuter bridges' },
  ],
  correct_answer: 'A',
  explanation: 'Đoạn văn nêu rõ mạng lưới giao thông bền vững tác động trực tiếp.',
  points: 2,
  transcript: null,
  audio_attachment_id: null,
  provenance: 'retrieved',
  source_paper_id: paperPracticeId,
};

interface CaptureState {
  batchCalls: string[][];
  singleLookupCalls: string[];
  translateSelectionCalls: Array<Record<string, unknown>>;
  reviewCardPosts: Array<Record<string, unknown>>;
  reviewCardPatches: Array<{ id: string; body: Record<string, unknown> }>;
  conversationPosts: Array<Record<string, unknown>>;
  conversationTurnPosts: Array<Record<string, unknown>>;
  shareWithTeacherCalls: string[];
  phraseProgressPuts: Array<{ moduleKey: string; body: Record<string, unknown> }>;
  videoProgressPuts: Array<{ videoKey: string; body: Record<string, unknown> }>;
  studentProfilePatches: Array<Record<string, unknown>>;
}

async function installBrowserMediaMocks(page: Page) {
  await page.addInitScript(() => {
    const spoken: Array<{ text: string; lang: string; rate: number; cancelled: boolean }> = [];
    const speechLog = { spoken, cancelCount: 0, recognitionStarts: 0 };
    (window as unknown as { __sprint45Speech: typeof speechLog }).__sprint45Speech = speechLog;

    class MockUtterance {
      text: string;
      lang = 'en-US';
      rate = 1;
      voice: SpeechSynthesisVoice | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    let activeTimer: number | null = null;
    const synth = {
      cancel: () => {
        speechLog.cancelCount += 1;
        if (activeTimer !== null) {
          window.clearTimeout(activeTimer);
          activeTimer = null;
          const last = spoken[spoken.length - 1];
          if (last) last.cancelled = true;
        }
      },
      getVoices: () => [
        { name: 'US English', lang: 'en-US', default: true, localService: true, voiceURI: 'us' },
        { name: 'UK English', lang: 'en-GB', default: false, localService: true, voiceURI: 'uk' },
      ],
      speak: (u: MockUtterance) => {
        spoken.push({ text: u.text, lang: u.lang, rate: u.rate, cancelled: false });
        activeTimer = window.setTimeout(() => {
          activeTimer = null;
          u.onend?.();
        }, 40);
      },
    };

    class MockSpeechRecognition {
      lang = 'en-US';
      continuous = false;
      interimResults = true;
      onresult: ((e: unknown) => void) | null = null;
      onerror: (() => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        speechLog.recognitionStarts += 1;
      }
      stop() {
        this.onend?.();
      }
    }

    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      configurable: true,
      writable: true,
      value: MockUtterance,
    });
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      writable: true,
      value: synth,
    });
    Object.defineProperty(window, 'SpeechRecognition', {
      configurable: true,
      writable: true,
      value: MockSpeechRecognition,
    });
  });
}

async function setupSprint45Routes(page: Page): Promise<CaptureState> {
  const capture: CaptureState = {
    batchCalls: [],
    singleLookupCalls: [],
    translateSelectionCalls: [],
    reviewCardPosts: [],
    reviewCardPatches: [],
    conversationPosts: [],
    conversationTurnPosts: [],
    shareWithTeacherCalls: [],
    phraseProgressPuts: [],
    videoProgressPuts: [],
    studentProfilePatches: [],
  };

  let cards = initialReviewCards.map((c) => ({ ...c }));
  let phraseModules = makePhraseModules();
  let videoDrills = makeVideoDrills();
  let studentProfile = {
    user_id: studentUser.id,
    display_name: studentUser.display_name,
    contact: '0909123456',
    target_description: 'Đạt IELTS 7.0',
    timezone: 'Asia/Ho_Chi_Minh',
    weekly_study_goal_days: 4,
    daily_study_minutes: 30,
    study_purposes: ['Giao tiếp hằng ngày'],
    evening_reminder_enabled: false,
    cefr_target: 'B2',
    target_deadline: '2027-06-30',
    preferred_skills: ['speaking', 'reading'],
    version: 1,
  };

  let activeConversation: Record<string, unknown> | null = null;
  let convTurns: Array<Record<string, unknown>> = [];

  await page.route('**/api/v1/**', async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/v1', '');
    const method = req.method();

    if (path === '/auth/me') return route.fulfill({ json: studentUser });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/teachers') {
      return route.fulfill({
        json: {
          items: [{ user_id: teacherId, display_name: 'Nguyễn Lan Anh', specialty: 'IELTS' }],
          next_cursor: null,
        },
      });
    }
    if (path === '/enrollments') {
      return route.fulfill({ json: { items: [enrollment], next_cursor: null } });
    }
    if (path === `/enrollments/${enrollment.id}`) {
      return route.fulfill({ json: enrollment });
    }
    if (path === `/enrollments/${enrollment.id}/ai-consent`) {
      return route.fulfill({ json: { allowed: true, can_update: true, version: 1 } });
    }
    if (
      path === `/enrollments/${enrollment.id}/learning-plans` ||
      path === '/learning-plans' ||
      path === '/assignments' ||
      path === '/lessons' ||
      path === '/assessments' ||
      path === '/reassessment-checkpoints' ||
      path === '/ai-practice/coach/threads'
    ) {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path.startsWith('/pce/')) {
      return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND' } } });
    }
    if (path === `/students/${studentUser.id}` && method === 'GET') {
      return route.fulfill({ json: studentProfile });
    }
    if (path === `/students/${studentUser.id}` && method === 'PATCH') {
      const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.studentProfilePatches.push(body);
      studentProfile = {
        ...studentProfile,
        ...(typeof body.daily_study_minutes === 'number'
          ? { daily_study_minutes: body.daily_study_minutes }
          : {}),
        ...(Array.isArray(body.study_purposes)
          ? { study_purposes: body.study_purposes as string[] }
          : {}),
        ...(typeof body.evening_reminder_enabled === 'boolean'
          ? { evening_reminder_enabled: body.evening_reminder_enabled }
          : {}),
        version: studentProfile.version + 1,
      };
      return route.fulfill({ json: studentProfile });
    }
    if (path === '/ai-practice/study-summary') {
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          as_of_date: TODAY_VN,
          timezone: 'Asia/Ho_Chi_Minh',
          streak: {
            current_streak_days: 5,
            longest_streak_days: 8,
            studied_today: true,
            last_activity_date: TODAY_VN,
          },
          weekly_goal: {
            week_start_date: '2026-12-14',
            week_end_date: '2026-12-20',
            target_days: 4,
            active_days: 2,
            remaining_days: 2,
            goal_met: false,
            days: [
              {
                date: TODAY_VN,
                is_today: true,
                is_future: false,
                active: true,
                activity_count: 2,
              },
            ],
          },
          roadmap: {
            has_published_plan: false,
            plan_id: null,
            plan_revision: null,
            goal_summary: null,
            completed_items: 0,
            total_items: 0,
            overdue_items: 0,
            next_item: null,
            open_reassessment_checkpoint: null,
          },
          daily_plan: { date: TODAY_VN, completed_steps: 1, total_steps: 2, steps: [] },
          vocab_deck: {
            due_count: cards.filter((c) => c.is_due).length,
            active_count: cards.length,
            mastered_count: 1,
            learner_saved_count: cards.filter((c) => c.source_type === 'learner_saved').length,
            reviewed_today_count: 3,
            long_term_mastered_count: 1,
            learning_count: 1,
          },
          skill_progress: [],
          activity_heatmap: [],
          daily_activity_14d: [],
          in_progress_items: [],
          total_study_minutes: 180,
          total_lessons_completed: 4,
          all_time_active_days: 10,
        },
      });
    }
    if (path === '/ai-practice/recommendations') {
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          ai_enabled: true,
          ai_consent_allowed: true,
          ai_consent_version: 1,
          execution_mode: 'fixture',
          audio_mode: 'browser_only',
          supported_audio_mimes: [],
          onboarding_status: 'ready',
          practice_access: 'full',
          resolved_rubric: rubric,
          weakest_skills: ['speaking', 'reading'],
          due_review_count: cards.length,
          daily_limit: 10,
          daily_used: 1,
          recommendations: [],
        },
      });
    }
    if (path === '/ai-practice/sessions' && method === 'GET') {
      return route.fulfill({ json: { items: [readingSession], next_cursor: null } });
    }
    if (path === `/ai-practice/sessions/${readingSessionId}`) {
      return route.fulfill({ json: readingSession });
    }
    if (path === '/ai-practice/dictionary/batch' && method === 'POST') {
      const body = (req.postDataJSON() ?? {}) as { words?: string[] };
      const words = Array.isArray(body.words) ? body.words : [];
      capture.batchCalls.push(words);
      const items: Record<string, MockDictionaryEntry> = {};
      for (const raw of words) {
        const key = raw.trim().toLowerCase();
        items[key] = DICTIONARY_ENTRIES[key] ?? {
          word: raw,
          normalized: key,
          ipa: `/${key}/`,
          audio_hint: { us: `/${key}/`, uk: `/${key}/` },
          pos: 'noun',
          primary_meaning_vi: `nghĩa tiếng Việt của ${key}`,
          meanings: [
            {
              pos: 'noun',
              definition_vi: `Định nghĩa mẫu cho ${key}.`,
              example_en: `This sentence uses ${key} naturally.`,
              example_vi: `Câu ví dụ dùng từ ${key}.`,
            },
          ],
          collocations: [],
          word_family: [],
          vietnamese_pitfall: null,
          confusable_pair: null,
          source: 'lexicon',
        };
      }
      return route.fulfill({ json: { items } });
    }
    if (path === '/ai-practice/dictionary' && method === 'GET') {
      const word = (url.searchParams.get('word') ?? '').trim().toLowerCase();
      capture.singleLookupCalls.push(word);
      const entry = DICTIONARY_ENTRIES[word] ?? {
        word,
        normalized: word,
        ipa: `/${word}/`,
        audio_hint: { us: `/${word}/`, uk: `/${word}/` },
        pos: 'verb',
        primary_meaning_vi: `nghĩa tiếng Việt cho ${word}`,
        meanings: [
          {
            pos: 'verb',
            definition_vi: `Giải thích cho ${word}.`,
            example_en: `Example with ${word}.`,
            example_vi: `Ví dụ với ${word}.`,
          },
        ],
        collocations: [],
        word_family: [],
        vietnamese_pitfall: null,
        confusable_pair: null,
        source: 'lexicon',
      };
      return route.fulfill({ json: entry });
    }
    if (path === '/ai-practice/dictionary/translate-selection' && method === 'POST') {
      const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.translateSelectionCalls.push(body);
      return route.fulfill({
        json: {
          source_text: String(body.text ?? ''),
          translated_vi:
            'Mạng lưới giao thông công cộng bền vững ảnh hưởng trực tiếp tới khả năng phục hồi của cộng đồng ven biển.',
          key_phrases: [
            { phrase: 'sustainable public transit', meaning_vi: 'giao thông công cộng bền vững' },
            { phrase: 'directly affect', meaning_vi: 'ảnh hưởng trực tiếp' },
          ],
          grammar_note_vi: 'Động từ "affect" đi trực tiếp với tân ngữ, không dùng giới từ "to".',
          source: 'fallback',
        },
      });
    }
    if (path === '/ai-practice/review-cards' && method === 'GET') {
      const deckFilter = url.searchParams.get('deck_name');
      const filtered = deckFilter
        ? cards.filter((c) => (c.deck_name ?? '').toLowerCase() === deckFilter.toLowerCase())
        : cards;
      return route.fulfill({
        json: {
          items: filtered,
          next_cursor: null,
          summary: {
            due_count: filtered.filter((c) => c.is_due).length,
            active_count: filtered.length,
            mastered_count: 1,
            archived_count: 0,
            long_term_mastered_count: 1,
            learning_count: 1,
            box_counts: { box_1: 1, box_2: 1, box_3: 0, box_4: 0, box_5: 0 },
            fsrs_counts: { new_count: 0, learning_count: 1, relearning_count: 0, review_count: 1 },
          },
        },
      });
    }
    if (path === '/ai-practice/review-cards' && method === 'POST') {
      const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.reviewCardPosts.push(body);
      const created: MockReviewCard = {
        id: uid(500 + capture.reviewCardPosts.length),
        enrollment_id: enrollment.id,
        student_id: studentUser.id,
        source_type: 'learner_saved',
        source_id: null,
        skill: String(body.skill ?? 'reading'),
        category: String(body.category ?? 'vocabulary'),
        prompt_front: String(body.prompt_front ?? ''),
        answer_back: String(body.answer_back ?? ''),
        example_sentence: typeof body.example_sentence === 'string' ? body.example_sentence : null,
        learning_plan_item_id: null,
        deck_name: typeof body.deck_name === 'string' ? body.deck_name : null,
        leitner_box: 1,
        fsrs_state: 'new',
        fsrs_stability: 0.4,
        fsrs_difficulty: 5.0,
        fsrs_retrievability: 1.0,
        due_at: NOW,
        last_reviewed_at: null,
        repetitions: 0,
        lapses: 0,
        status: 'active',
        is_due: true,
        version: 1,
        created_at: NOW,
        updated_at: NOW,
      };
      cards = [created, ...cards];
      return route.fulfill({ status: 201, json: { card: created } });
    }
    if (path.startsWith('/ai-practice/review-cards/') && method === 'PATCH') {
      const cardId = path.split('/').pop() ?? '';
      const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.reviewCardPatches.push({ id: cardId, body });
      cards = cards.map((card) =>
        card.id === cardId
          ? {
              ...card,
              ...(Object.hasOwn(body, 'deck_name')
                ? { deck_name: (body.deck_name as string | null) ?? null }
                : {}),
              version: card.version + 1,
            }
          : card,
      );
      const updated = cards.find((c) => c.id === cardId) ?? cards[0];
      return route.fulfill({ json: { card: updated } });
    }
    if (path === '/ai-practice/conversations' && method === 'GET') {
      return route.fulfill({
        json: { items: activeConversation ? [activeConversation] : [], next_cursor: null },
      });
    }
    if (path === '/ai-practice/conversations' && method === 'POST') {
      const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.conversationPosts.push(body);
      convTurns = [
        {
          id: uid(701),
          conversation_id: convId,
          turn_number: 1,
          speaker: 'assistant',
          content_text: 'Hi! Could you give me a quick update on this week deliverables?',
          input_modality: null,
          micro_correction: null,
          vietnamese_hint: 'Cập nhật ngắn gọn tiến độ tuần này bằng tiếng Anh.',
          suggested_replies: ['We finished the design review ahead of schedule.'],
          created_at: NOW,
        },
      ];
      activeConversation = {
        id: convId,
        enrollment_id: enrollment.id,
        student_id: studentUser.id,
        scenario_kind: body.scenario_kind ?? 'workplace',
        topic_title: String(body.topic_hint ?? 'Họp khách hàng'),
        persona_name: 'Alex · Client Lead',
        difficulty_band: body.difficulty_band ?? 'foundation',
        cefr_speed: body.cefr_speed ?? 'A2',
        role_description: body.role_description ?? null,
        shared_with_teacher_at: null,
        error_count: 0,
        duration_seconds: 125,
        target_phrases: ['ahead of schedule', 'meet the deadline'],
        status: 'active',
        turn_count: 1,
        student_turn_count: 0,
        max_student_turns: 8,
        summary_payload: null,
        provider_name: 'deterministic_fixture',
        model_name: 'fluentduo-fixture-v1',
        version: 1,
        created_at: NOW,
        completed_at: null,
        turns: convTurns,
      };
      return route.fulfill({ status: 201, json: activeConversation });
    }
    if (path === `/ai-practice/conversations/${convId}/turns` && method === 'POST') {
      const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.conversationTurnPosts.push(body);
      const text = String(body.content_text ?? '');
      const isRescue = text.toLowerCase().includes('dịch giúp');
      const nextNum = convTurns.length + 1;
      convTurns = [
        ...convTurns,
        {
          id: uid(700 + nextNum),
          conversation_id: convId,
          turn_number: nextNum,
          speaker: 'student',
          content_text: text,
          input_modality: body.input_modality ?? 'typed',
          micro_correction: isRescue
            ? { has_error: false, category: null, natural_version: null, short_tip_vi: null }
            : {
                has_error: true,
                category: 'grammar',
                natural_version: 'We finished the draft ahead of schedule.',
                short_tip_vi: 'Dùng "ahead of schedule" thay cho "before schedule".',
              },
          vietnamese_hint: null,
          suggested_replies: [],
          created_at: NOW,
        },
        {
          id: uid(700 + nextNum + 1),
          conversation_id: convId,
          turn_number: nextNum + 1,
          speaker: 'assistant',
          content_text: isRescue
            ? 'Bạn có thể nói: "We completed the main task on time, and only one item needs review."'
            : 'Great progress! When will the final version be ready?',
          input_modality: null,
          micro_correction: null,
          vietnamese_hint: isRescue
            ? 'Gợi ý tiếng Việt: Nhắc 1 hạng mục đã xong và 1 điểm đang rà soát.'
            : 'Nêu mốc bàn giao cuối tuần.',
          suggested_replies: ['The final version will be ready by Thursday afternoon.'],
          created_at: NOW,
        },
      ];
      activeConversation = {
        ...activeConversation,
        turn_count: convTurns.length,
        student_turn_count: convTurns.filter((t) => t.speaker === 'student').length,
        error_count: convTurns.filter(
          (t) =>
            t.speaker === 'student' &&
            Boolean((t.micro_correction as { has_error?: boolean } | null)?.has_error),
        ).length,
        turns: convTurns,
      };
      return route.fulfill({ status: 201, json: activeConversation });
    }
    if (path === `/ai-practice/conversations/${convId}/finish` && method === 'POST') {
      activeConversation = {
        ...activeConversation,
        status: 'completed',
        completed_at: '2026-12-15T09:03:05Z',
        duration_seconds: 185,
        error_count: 1,
        summary_payload: {
          estimated_score: 6.5,
          scale_max: 9,
          unit_label: 'band',
          cefr_level: 'B2',
          overall_comment_vi: 'Phản xạ rõ ý, cần ôn cụm diễn đạt tiến độ.',
          strengths: ['Trả lời mạch lạc, giữ đúng bối cảnh họp khách hàng.'],
          errors: [
            {
              category: 'grammar',
              learner_expression: 'We finish before schedule',
              corrected_expression: 'We finished ahead of schedule',
              explanation: 'Dùng thì quá khứ đơn và cụm ahead of schedule.',
            },
          ],
          takeaways: ['ahead of schedule'],
          next_focus_vi: 'Ôn lại thẻ nói vừa đồng bộ.',
          created_review_cards_count: 1,
        },
        turns: convTurns,
      };
      return route.fulfill({ json: activeConversation });
    }
    if (path === `/ai-practice/conversations/${convId}/share-with-teacher` && method === 'POST') {
      capture.shareWithTeacherCalls.push(convId);
      activeConversation = {
        ...activeConversation,
        shared_with_teacher_at: '2026-12-15T09:04:00Z',
      };
      return route.fulfill({
        json: {
          ...activeConversation,
          synced_review_cards_count: 1,
          already_shared: false,
        },
      });
    }
    if (path === '/ai-practice/sentence-drills') {
      return route.fulfill({ json: sentenceDrillsPayload });
    }
    if (path === '/ai-practice/phrase-modules' && method === 'GET') {
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          groups: [
            {
              key: 'collocations',
              label_vi: 'Collocations & Idioms',
              description_vi: 'Cụm từ tự nhiên hay dùng.',
              contrast_pair: {
                wrong_en: 'I did a lot of mistakes.',
                right_en: 'I made a lot of mistakes.',
                note_vi: 'Mistake đi với make.',
              },
              completed_count: phraseModules.filter(
                (m) => m.group === 'collocations' && m.completed_steps.length >= 4,
              ).length,
              total_count: 2,
            },
            {
              key: 'phrasal_verbs',
              label_vi: 'Phrasal Verbs',
              description_vi: 'Cụm động từ thực tế.',
              contrast_pair: {
                wrong_en: 'We postponed the meeting.',
                right_en: 'We put off the meeting.',
                note_vi: 'Put off tự nhiên hơn trong hội thoại.',
              },
              completed_count: 0,
              total_count: 1,
            },
            {
              key: 'verb_patterns',
              label_vi: 'Verb Patterns',
              description_vi: 'Mẫu động từ.',
              contrast_pair: {
                wrong_en: 'I avoid to eat late.',
                right_en: 'I avoid eating late.',
                note_vi: 'Avoid + V-ing.',
              },
              completed_count: 0,
              total_count: 1,
            },
            {
              key: 'sentence_starters',
              label_vi: 'Sentence Starters',
              description_vi: 'Khung mở đầu câu.',
              contrast_pair: {
                wrong_en: 'I think it is bad.',
                right_en: 'From my perspective, this trend is negative.',
                note_vi: 'Mở đầu mạch lạc.',
              },
              completed_count: 0,
              total_count: 1,
            },
          ],
          items: phraseModules,
        },
      });
    }
    if (
      path.startsWith('/ai-practice/phrase-modules/') &&
      path.endsWith('/progress') &&
      method === 'PUT'
    ) {
      const moduleKey = decodeURIComponent(path.split('/')[3] ?? '');
      const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.phraseProgressPuts.push({ moduleKey, body });
      phraseModules = phraseModules.map((mod) => {
        if (mod.module_key !== moduleKey) return mod;
        const steps = Array.isArray(body.completed_steps)
          ? (body.completed_steps as number[])
          : mod.completed_steps;
        return {
          ...mod,
          completed_steps: steps,
          practice_score_pct:
            typeof body.practice_score_pct === 'number'
              ? body.practice_score_pct
              : mod.practice_score_pct,
          learner_sentences: Array.isArray(body.learner_sentences)
            ? (body.learner_sentences as Array<{ phrase_en: string; sentence_en: string }>)
            : mod.learner_sentences,
          completed_at: body.mark_completed || steps.length >= 4 ? NOW : mod.completed_at,
          updated_at: NOW,
        };
      });
      const updated = phraseModules.find((m) => m.module_key === moduleKey) ?? phraseModules[0];
      return route.fulfill({ json: updated });
    }
    if (path === '/ai-practice/video-drills' && method === 'GET') {
      return route.fulfill({ json: { enrollment_id: enrollment.id, items: videoDrills } });
    }
    if (
      path.startsWith('/ai-practice/video-drills/') &&
      path.endsWith('/progress') &&
      method === 'PUT'
    ) {
      const videoKey = decodeURIComponent(path.split('/')[3] ?? '');
      const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.videoProgressPuts.push({ videoKey, body });
      const mode = String(body.mode ?? 'shadowing') as
        'dictation' | 'shadowing' | 'sentence_builder' | 'comprehension';
      const updatedMode = {
        mode,
        completed_segments: Number(body.completed_segments ?? 1),
        total_segments: Number(body.total_segments ?? 1),
        best_score_pct: typeof body.score_pct === 'number' ? body.score_pct : 100,
        last_segment_index: Number(body.last_segment_index ?? 0),
        attempts_count: 1,
        completed_at: null,
        updated_at: NOW,
      };
      videoDrills = videoDrills.map((clip) =>
        clip.video_key === videoKey
          ? {
              ...clip,
              progress_by_mode: {
                ...clip.progress_by_mode,
                [mode]: updatedMode,
              },
            }
          : clip,
      );
      return route.fulfill({ json: updatedMode });
    }
    if (path === '/exams/student-hub') {
      return route.fulfill({
        json: {
          assigned_exams: [],
          ai_exams: [],
          practice_bank: examPapers,
          recent_attempts: [
            {
              id: attemptGradedExamId,
              paper_id: paperPracticeId,
              paper_title: primaryExamPaper.title,
              source_type: 'practice_bank',
              exam_track: 'ielts',
              cefr_level: 'B2',
              duration_minutes: 30,
              pass_percent: 70,
              enrollment_id: enrollment.id,
              student_id: studentUser.id,
              student_name: studentUser.display_name,
              assignment_id: null,
              attempt_mode: 'exam',
              status: 'graded',
              question_ids: [qReadId],
              answers: { [qReadId]: 'A' },
              grading_details: { [qReadId]: { earned: 2, max: 2, is_correct: true } },
              auto_score: 8.2,
              manual_score: null,
              total_score: 8.2,
              max_score: 10,
              percent_score: 82,
              passed: true,
              needs_teacher_review: false,
              teacher_feedback: '',
              reviewed_by: null,
              reviewed_at: null,
              started_at: '2026-12-14T08:00:00Z',
              expires_at: null,
              submitted_at: '2026-12-14T08:25:00Z',
              post_submit_summary: {
                completed_at: '2026-12-14T08:25:00Z',
                skill_percents: { reading: 82 },
                fsrs_cards_created: 2,
                kg_synced: true,
                pce_synced: true,
                weak_skills: [],
              },
              adaptive_summary: null,
              version: 2,
            },
          ],
          summary: {
            pending_assigned: 0,
            avg_percent: 82,
            completed_count: 1,
            wrong_questions_total: 0,
          },
          kg_focus_topics: ['Đọc hiểu'],
        },
      });
    }
    if (path === `/exams/attempts/${attemptPracticeId}`) {
      return route.fulfill({
        json: {
          attempt: {
            id: attemptPracticeId,
            paper_id: paperPracticeId,
            paper_title: primaryExamPaper.title,
            source_type: 'practice_bank',
            exam_track: 'ielts',
            cefr_level: 'B2',
            duration_minutes: 30,
            pass_percent: 70,
            enrollment_id: enrollment.id,
            student_id: studentUser.id,
            student_name: studentUser.display_name,
            assignment_id: null,
            attempt_mode: 'practice',
            status: 'in_progress',
            question_ids: [qReadId],
            answers: {},
            grading_details: {},
            auto_score: 0,
            manual_score: null,
            total_score: 0,
            max_score: 2,
            percent_score: 0,
            passed: false,
            needs_teacher_review: false,
            teacher_feedback: '',
            reviewed_by: null,
            reviewed_at: null,
            started_at: NOW,
            expires_at: null,
            submitted_at: null,
            post_submit_summary: null,
            adaptive_summary: null,
            version: 1,
          },
          paper: { ...primaryExamPaper, questions: [primaryReadQuestion], attachments: [] },
          questions: [primaryReadQuestion],
          attachments: [],
        },
      });
    }
    if (path === `/exams/attempts/${attemptExamId}`) {
      return route.fulfill({
        json: {
          attempt: {
            id: attemptExamId,
            paper_id: paperPracticeId,
            paper_title: primaryExamPaper.title,
            source_type: 'practice_bank',
            exam_track: 'ielts',
            cefr_level: 'B2',
            duration_minutes: 30,
            pass_percent: 70,
            enrollment_id: enrollment.id,
            student_id: studentUser.id,
            student_name: studentUser.display_name,
            assignment_id: null,
            attempt_mode: 'exam',
            status: 'in_progress',
            question_ids: [qReadId],
            answers: {},
            grading_details: {},
            auto_score: 0,
            manual_score: null,
            total_score: 0,
            max_score: 2,
            percent_score: 0,
            passed: false,
            needs_teacher_review: false,
            teacher_feedback: '',
            reviewed_by: null,
            reviewed_at: null,
            started_at: NOW,
            expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
            submitted_at: null,
            post_submit_summary: null,
            adaptive_summary: null,
            version: 1,
          },
          paper: { ...primaryExamPaper, questions: [primaryReadQuestion], attachments: [] },
          questions: [primaryReadQuestion],
          attachments: [],
        },
      });
    }
    if (path === `/exams/attempts/${attemptGradedExamId}`) {
      return route.fulfill({
        json: {
          attempt: {
            id: attemptGradedExamId,
            paper_id: paperPracticeId,
            paper_title: primaryExamPaper.title,
            source_type: 'practice_bank',
            exam_track: 'ielts',
            cefr_level: 'B2',
            duration_minutes: 30,
            pass_percent: 70,
            enrollment_id: enrollment.id,
            student_id: studentUser.id,
            student_name: studentUser.display_name,
            assignment_id: null,
            attempt_mode: 'exam',
            status: 'graded',
            question_ids: [qReadId],
            answers: { [qReadId]: 'A' },
            grading_details: { [qReadId]: { earned: 2, max: 2, is_correct: true } },
            auto_score: 2,
            manual_score: null,
            total_score: 2,
            max_score: 2,
            percent_score: 100,
            passed: true,
            needs_teacher_review: false,
            teacher_feedback: '',
            reviewed_by: null,
            reviewed_at: null,
            started_at: '2026-12-14T08:00:00Z',
            expires_at: null,
            submitted_at: '2026-12-14T08:25:00Z',
            post_submit_summary: {
              completed_at: '2026-12-14T08:25:00Z',
              skill_percents: { reading: 100 },
              fsrs_cards_created: 2,
              kg_synced: true,
              pce_synced: true,
              weak_skills: [],
            },
            adaptive_summary: null,
            version: 2,
          },
          paper: { ...primaryExamPaper, questions: [primaryReadQuestion], attachments: [] },
          questions: [primaryReadQuestion],
          attachments: [],
        },
      });
    }

    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  return capture;
}

test('Sprint 4: batch reading dictionary (P3-1), selection translate (>=4 words), confusable jump, Ctrl+K recent lookups, and custom vocab decks', async ({
  page,
}) => {
  await installBrowserMediaMocks(page);
  const capture = await setupSprint45Routes(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/tu-luyen?ho-so=${enrollment.id}&phien=${readingSessionId}`);

  await expect(page.getByTestId('practice-reading-workspace')).toBeVisible();
  await expect.poll(() => capture.batchCalls.length).toBeGreaterThanOrEqual(1);
  expect(capture.singleLookupCalls).toEqual([]);

  // Bilingual view shows preloaded keyword glosses immediately with zero loading flicker
  await page.getByTestId('reading-mode-bilingual').click();
  await expect(page.getByTestId('reading-bilingual-support-1')).toBeVisible();
  await expect(page.getByTestId('reading-bilingual-support-1')).not.toContainText('Đang tra nghĩa');

  // Single-word lookup: confusable pair jump + word family + save with custom deck
  await page.locator('[data-lookup-token="affect"]').first().click();
  await expect(page.getByTestId('word-lookup-confusable')).toBeVisible();
  await page.getByTestId('word-lookup-confusable-jump').click();
  await expect(page.getByTestId('word-lookup-card')).toHaveAttribute('data-lookup-word', 'effect');
  await expect(page.getByTestId('word-lookup-family')).toBeVisible();
  await page
    .getByTestId('word-lookup-family-chip')
    .filter({ hasText: /^effective$/ })
    .click();
  await expect(page.getByTestId('word-lookup-card')).toHaveAttribute(
    'data-lookup-word',
    'effective',
  );
  await page.getByTestId('word-lookup-deck-select').selectOption('__create_new_deck__');
  await page.getByLabel('Tên bộ thẻ mới').fill('IELTS Reading');
  await page.getByTestId('word-lookup-save-btn').click();
  await expect(page.getByText('Đã lưu vào sổ từ')).toBeVisible();
  expect(capture.reviewCardPosts.some((p) => p.deck_name === 'IELTS Reading')).toBe(true);
  await page.keyboard.press('Escape');

  // Selection translation on >= 4 English words + viewport clamp + save + dismiss on passage click
  await page.evaluate(() => {
    const para = document.querySelector('[data-selection-translate="enabled"] p');
    if (!para) throw new Error('Reading paragraph missing');
    const tokens = Array.from(para.querySelectorAll('[data-lookup-token]'));
    const firstToken = tokens[0];
    const sixthToken = tokens[5];
    if (!firstToken || !sixthToken) throw new Error('Expected >= 6 reading tokens');
    const range = document.createRange();
    range.setStartBefore(firstToken);
    range.setEndAfter(sixthToken);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    para.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });

  const trigger = page.getByTestId('selection-translate-trigger');
  await expect(trigger).toBeVisible();
  const triggerBox = await trigger.boundingBox();
  if (!triggerBox) throw new Error('Expected selection translate trigger bounding box');
  expect(triggerBox.x).toBeGreaterThanOrEqual(0);
  expect(triggerBox.y).toBeGreaterThanOrEqual(0);
  expect(triggerBox.x + triggerBox.width).toBeLessThanOrEqual(1440);

  await trigger.locator('button').first().click();
  const popover = page.getByTestId('selection-translate-popover');
  await expect(popover).toBeVisible();
  await expect(page.getByTestId('selection-translate-vi')).toContainText(
    'Mạng lưới giao thông công cộng bền vững',
  );
  await expect(popover).toContainText('Cụm từ nổi bật');
  await expect(popover).toContainText('Ghi chú ngữ pháp');
  await page.getByTestId('selection-translate-save-btn').click();
  await expect(page.getByText('Đã lưu vào Sổ tay')).toBeVisible();

  // Clicking collapsed text inside the wrapped passage dismisses the expanded translation dialog
  await page.evaluate(() => {
    window.getSelection()?.removeAllRanges();
    const para = document.querySelector('[data-selection-translate="enabled"] p');
    para?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await expect(popover).toHaveCount(0);

  // Command palette (Ctrl+K): recent lookups + quick confusable pairs + no orphaned headings
  await page.keyboard.press('Control+k');
  const palette = page.getByTestId('learner-command-palette');
  await expect(palette).toBeVisible();
  await expect(palette.getByText('Tra gần đây')).toBeVisible();
  await expect(palette.getByText('Cặp từ dễ nhầm')).toBeVisible();
  await palette.getByTestId('command-palette-confusable-chip').first().click();
  await expect(palette.getByTestId('word-lookup-confusable')).toBeVisible();
  await page.keyboard.press('Escape');

  // Custom Vocab Decks (`Bộ từ của tôi`) + inline move + unified review queue + zero FSRS jargon
  await page.goto(`/student/on-tap?ho-so=${enrollment.id}`);
  const deckRegion = page.getByTestId('practice-review-deck');
  await expect(deckRegion).toBeVisible();
  expect(await deckRegion.innerText()).not.toMatch(FORBIDDEN_FSRS_RE);

  await page.getByTestId('create-deck-btn').click();
  await page.locator('#create-deck-name-input').fill('IELTS Speaking');
  await page.getByTestId('create-deck-submit-btn').click();
  await expect(
    page.getByTestId('deck-filter-custom').filter({ hasText: 'IELTS Speaking' }),
  ).toBeVisible();

  await page.getByTestId('deck-filter-all').click();
  await page.getByRole('radio', { name: 'Danh sách' }).click();
  await page.getByTestId('card-move-deck-select').first().selectOption('IELTS Speaking');
  await expect
    .poll(() =>
      capture.reviewCardPatches.some((patch) => patch.body.deck_name === 'IELTS Speaking'),
    )
    .toBe(true);

  await page.getByTestId('unified-review-today-btn').click();
  await expect(page.getByTestId('deck-filter-all')).toHaveAttribute('aria-pressed', 'true');
});

test('Sprint 4: AI Speaking 3-mode studio, CEFR speed, Spacebar PTT safety, Vietnamese rescue, and share-with-teacher', async ({
  page,
}) => {
  await installBrowserMediaMocks(page);
  const capture = await setupSprint45Routes(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  // Legacy ?che-do=tro-chuyen seamlessly redirects to /student/luyen-noi
  await page.goto(`/student/tu-luyen?ho-so=${enrollment.id}&che-do=tro-chuyen`);
  await expect(page).toHaveURL(new RegExp(`/student/luyen-noi\\?ho-so=${enrollment.id}`));
  await expect(
    page.getByRole('heading', { level: 1, name: 'Luyện nói với AI', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.learner-folder-tabs')).toHaveCount(0);
  const convWorkspace = page.getByTestId('practice-conversation-workspace');
  await expect(convWorkspace).toBeVisible();

  // Verify 3 modes + roleplay cards + IELTS part filter + CEFR speed selector
  await page.getByTestId('speaking-mode-ielts').click();
  await expect(page.getByTestId('ielts-part-chip-part2')).toBeVisible();
  await page.getByTestId('speaking-mode-roleplay').click();
  await page.getByTestId('roleplay-card-client_meeting').click();
  await page.getByTestId('cefr-speed-A2').click();

  await page.getByRole('button', { name: 'Bắt đầu' }).click();
  await expect(page.getByTestId('active-conversation-stage')).toBeVisible();
  expect(capture.conversationPosts[0]?.cefr_speed).toBe('A2');
  expect(capture.conversationPosts[0]?.difficulty_band).toBe('foundation');
  expect(String(capture.conversationPosts[0]?.role_description ?? '')).toContain('khách hàng');

  // Spacebar PTT MUST NOT trigger while typing inside textarea
  await page.getByRole('button', { name: 'Gõ' }).click();
  const replyBox = page.getByLabel('Nhập câu trả lời tiếng Anh');
  await replyBox.focus();
  await page.keyboard.type('hello world');
  const startsWhileTyping = await page.evaluate(
    () =>
      (window as unknown as { __sprint45Speech: { recognitionStarts: number } }).__sprint45Speech
        .recognitionStarts,
  );
  expect(startsWhileTyping).toBe(0);
  await expect(replyBox).toHaveValue('hello world');

  // Spacebar PTT triggers when focus is outside interactive controls
  await replyBox.blur();
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
  });
  await page.keyboard.press('Space');
  const startsAfterSpace = await page.evaluate(
    () =>
      (window as unknown as { __sprint45Speech: { recognitionStarts: number } }).__sprint45Speech
        .recognitionStarts,
  );
  expect(startsAfterSpace).toBe(1);
  // Stop recording cleanly
  await page.keyboard.press('Space');

  // Vietnamese rescue chip ("dịch giúp")
  await page.getByRole('button', { name: /Bí ý\? Nói "dịch giúp"/ }).click();
  await expect
    .poll(() => capture.conversationTurnPosts.some((p) => p.content_text === 'dịch giúp'))
    .toBe(true);
  await expect(page.getByText(/We completed the main task on time/)).toBeVisible();

  // Finish conversation -> zero FSRS jargon + share with teacher 1-1
  await page.getByRole('button', { name: 'Tổng kết' }).click();
  const debrief = page.getByTestId('conversation-debrief-card');
  await expect(debrief).toBeVisible();
  await expect(debrief).toContainText('+1 thẻ ôn tập');
  expect(await debrief.innerText()).not.toMatch(FORBIDDEN_FSRS_RE);

  await page.getByTestId('debrief-share-teacher-btn').click();
  await expect.poll(() => capture.shareWithTeacherCalls.length).toBe(1);
  await expect(page.getByTestId('debrief-share-teacher-btn')).toContainText('Đã gửi giáo viên 1–1');
});

test('Sprint 5: P3-2 Vietnamese sentence drill placeholders, 4-step Phrase Studio, and 4-mode Video Shadowing Studio', async ({
  page,
}) => {
  await installBrowserMediaMocks(page);
  const capture = await setupSprint45Routes(page);

  await page.setViewportSize({ width: 1440, height: 900 });

  // P3-2: Sentence Drill Vietnamese placeholders via legacy redirect -> /student/luyen-cau
  await page.goto(`/student/tu-luyen?ho-so=${enrollment.id}&che-do=luyen-cau`);
  await expect(page).toHaveURL(new RegExp(`/student/luyen-cau\\?ho-so=${enrollment.id}`));
  await expect(
    page.getByRole('heading', { level: 1, name: 'Chép & dịch câu', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.learner-folder-tabs')).toHaveCount(0);
  await expect(page.getByTestId('sentence-drill-studio')).toBeVisible();
  await expect(page.getByTestId('sentence-topic-grid')).toBeVisible();
  await page.getByTestId('sentence-topic-card-everyday-questions').click();
  await expect(page.getByTestId('sentence-topic-modal')).toBeVisible();
  await page.getByTestId('sentence-modal-start-dictation').click();
  await expect(page.getByTestId('drill-dictation-input')).toHaveAttribute(
    'placeholder',
    'Nhập câu tiếng Anh bạn nghe được...',
  );
  await page.getByTestId('drill-mode-translate').click();
  await expect(page.getByTestId('drill-translate-input')).toHaveAttribute(
    'placeholder',
    'Nhập bản dịch tiếng Anh...',
  );

  // Phrase Studio: Return to Study Hub -> open Cụm từ thực chiến standalone Focus Page
  await page.getByTestId('learner-focus-return').click();
  await expect(page).toHaveURL(/\/student\/tu-luyen/);
  await page.getByTestId('study-hub-studio-phrases').click();
  await expect(page).toHaveURL(/\/student\/cum-tu/);
  await expect(page.locator('[data-learner-surface="focus"]')).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Cụm từ thực chiến', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.learner-folder-tabs')).toHaveCount(0);
  await expect(page.getByTestId('phrase-studio')).toBeVisible();
  await expect(page.getByTestId('phrase-contrast-banner')).toContainText(
    'I made a lot of mistakes.',
  );
  await expect(
    page
      .getByTestId('phrase-module-card-colloc-make-do')
      .getByTestId('phrase-teacher-assigned-badge'),
  ).toBeVisible();
  await expect(
    page
      .getByTestId('phrase-module-card-colloc-work-time')
      .getByTestId('phrase-teacher-assigned-badge'),
  ).toHaveCount(0);

  await page.getByTestId('phrase-open-module-colloc-make-do').click();
  await expect(page.getByTestId('phrase-step-learn')).toBeVisible();
  await page.getByTestId('phrase-save-card-p1').click();
  await expect.poll(() => capture.reviewCardPosts.length).toBe(1);
  await page.getByTestId('phrase-complete-learn-btn').click();

  await expect(page.getByTestId('phrase-step-flashcards')).toBeVisible();
  await page.getByTestId('phrase-flashcard-flip-btn').click();
  await page.getByTestId('phrase-complete-flashcards-btn').click();

  await expect(page.getByTestId('phrase-step-practice')).toBeVisible();
  await page.getByTestId('phrase-practice-q-1').getByRole('radio', { name: 'made' }).click();
  await page.getByTestId('phrase-practice-q-2').getByRole('radio', { name: 'make' }).click();
  await page.getByTestId('phrase-practice-q-3').getByRole('radio', { name: 'do' }).click();
  await page.getByTestId('phrase-complete-practice-btn').click();

  await expect(page.getByTestId('phrase-step-use')).toBeVisible();
  await page
    .getByTestId('phrase-use-input-0')
    .fill('I need to make a decision about my study routine tonight.');
  await page.getByTestId('phrase-use-save-btn').click();
  await expect.poll(() => capture.phraseProgressPuts.length).toBe(4);
  const lastPhrasePut = capture.phraseProgressPuts.at(-1);
  expect(lastPhrasePut?.moduleKey).toBe('colloc-make-do');
  expect(lastPhrasePut?.body.mark_completed).toBe(true);
  await expect(page.getByTestId('phrase-model-sentences')).toBeVisible();

  // Video Shadowing Studio: Return to Study Hub -> open Video & Shadowing standalone Focus Page
  await page.getByTestId('learner-focus-return').click();
  await expect(page).toHaveURL(/\/student\/tu-luyen/);
  await page.getByTestId('study-hub-studio-video').click();
  await expect(page).toHaveURL(/\/student\/video/);
  await expect(page.locator('[data-learner-surface="focus"]')).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Video & Shadowing', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.learner-folder-tabs')).toHaveCount(0);
  await expect(page.getByTestId('video-shadowing-studio')).toBeVisible();
  await expect(page.getByTestId('video-progress-bars-teacher-cafe-order')).toContainText(
    'Chép chính tả',
  );
  await expect(page.getByTestId('video-progress-bars-teacher-cafe-order')).toContainText(
    'Shadowing',
  );
  await expect(page.getByTestId('video-progress-bars-teacher-cafe-order')).toContainText('Xếp câu');
  await expect(page.getByTestId('video-progress-bars-teacher-cafe-order')).toContainText(
    'Trắc nghiệm',
  );

  await page.getByTestId('video-cefr-B2').click();
  await expect(page.getByTestId('video-drill-card-b2-sync-clip')).toBeVisible();
  await expect(page.getByTestId('video-drill-card-teacher-cafe-order')).toHaveCount(0);
  await page.getByTestId('video-cefr-all').click();

  await page.getByTestId('video-open-shadowing-teacher-cafe-order').click();
  await expect(page.getByTestId('video-drill-player')).toBeVisible();

  // Speed 0.75x + loop + clicking synced transcript segment #2 plays audio WITHOUT immediate cancellation
  await page.getByTestId('video-speed-0.75').click();
  await page.getByTestId('video-loop-toggle').click();
  await expect(page.getByTestId('video-loop-toggle')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('video-synced-transcript').getByRole('button', { name: /#2/ }).click();
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const log = (
          window as unknown as {
            __sprint45Speech: { spoken: Array<{ text: string; rate: number; cancelled: boolean }> };
          }
        ).__sprint45Speech;
        const last = log.spoken[log.spoken.length - 1];
        return last ? { text: last.text, rate: last.rate, cancelled: last.cancelled } : null;
      }),
    )
    .toEqual({
      text: 'Sure, would you like less sugar today?',
      rate: 0.75,
      cancelled: false,
    });

  // Shadowing mode persistence
  await page.getByTestId('video-shadowing-selfcheck-btn').click();
  await expect
    .poll(() => capture.videoProgressPuts.some((p) => p.body.mode === 'shadowing'))
    .toBe(true);

  // Dictation mode persistence
  await page.getByTestId('video-mode-tab-dictation').click();
  await page.getByTestId('video-dictation-input').fill('Sure, would you like less sugar today?');
  await page.getByTestId('video-dictation-check-btn').click();
  await expect
    .poll(() => capture.videoProgressPuts.some((p) => p.body.mode === 'dictation'))
    .toBe(true);

  // Comprehension MCQ mode persistence
  await page.getByTestId('video-mode-tab-comprehension').click();
  await page.getByRole('radio', { name: /Oat milk/ }).click();
  await page.getByTestId('video-quiz-submit-btn').click();
  await expect
    .poll(() => capture.videoProgressPuts.some((p) => p.body.mode === 'comprehension'))
    .toBe(true);
});

test('Sprint 5: Exam Hub 4-skill KPIs/tiers/task-types, CRITICAL practice-only vs mock-disabled lookup, and Student Profile cadence round-trip', async ({
  page,
}) => {
  await installBrowserMediaMocks(page);
  const capture = await setupSprint45Routes(page);

  await page.setViewportSize({ width: 1440, height: 900 });

  // Exam Hub: 4-skill switcher + 4 real KPIs + 3 difficulty tiers + task-type chips
  await page.goto(`/student/de-thi?ho-so=${enrollment.id}&tab=bank`);
  await expect(page.getByTestId('exams-skill-switcher')).toBeVisible();
  await expect(page.getByTestId('exams-kpi-available')).toHaveText('3');
  await expect(page.getByTestId('exams-kpi-completed')).toHaveText('1');
  await expect(page.getByTestId('exams-kpi-latest')).toHaveText('82%');
  await expect(page.getByTestId('exams-kpi-best')).toHaveText('82%');

  await page.getByTestId('exams-skill-switch-writing').click();
  await expect(page.getByTestId('exams-kpi-available')).toHaveText('1');
  await expect(page.getByTestId('exams-task-type-task_2')).toBeVisible();
  await page.getByTestId('exams-skill-switch-all').click();

  await page.getByTestId('exams-difficulty-tier-beginner').click();
  await expect(page.getByText('General Listening Part 1 Starter')).toBeVisible();
  await expect(page.getByText('IELTS Writing Task 2 Opinion Essay')).toHaveCount(0);

  // CRITICAL: Practice mode enables ClickableTextWithLookup + SelectionTranslateWrapper
  await page.goto(`/student/de-thi/lam-bai/${attemptPracticeId}`);
  const practiceRegion = page.getByTestId('exam-practice-lookup-region');
  await expect(practiceRegion).toHaveAttribute('data-practice-lookup', 'enabled');
  await expect(practiceRegion.locator('[data-selection-translate="enabled"]')).toHaveCount(1);
  await expect(practiceRegion.getByTestId('clickable-text-with-lookup').first()).toBeVisible();
  await practiceRegion.locator('[data-lookup-token="affect"]').first().click();
  await expect(page.getByTestId('word-lookup-popover')).toBeVisible();

  // CRITICAL: Mock/exam mode STRICTLY disables ClickableTextWithLookup and SelectionTranslateWrapper
  await page.goto(`/student/de-thi/lam-bai/${attemptExamId}`);
  const examRegion = page.getByTestId('exam-practice-lookup-region');
  await expect(examRegion).toHaveAttribute('data-practice-lookup', 'disabled');
  await expect(examRegion.locator('[data-selection-translate="enabled"]')).toHaveCount(0);
  await expect(examRegion.getByTestId('clickable-text-with-lookup')).toHaveCount(0);
  await expect(page.getByTestId('word-lookup-popover')).toHaveCount(0);

  // Graded exam review view also has zero FSRS jargon and zero lookup leak in exam mode
  await page.goto(`/student/de-thi/lam-bai/${attemptGradedExamId}`);
  await expect(page.getByText('Đã đồng bộ sau bài thi:')).toBeVisible();
  expect(await page.locator('main').innerText()).not.toMatch(FORBIDDEN_FSRS_RE);

  // Student Profile: daily_study_minutes, study_purposes, evening_reminder_enabled round-trip
  await page.goto('/student/ho-so');
  await expect(page.getByTestId('student-profile-daily-minutes')).toHaveText('30 phút/ngày');
  await expect(page.getByTestId('student-profile-evening-reminder')).toHaveText('Đang tắt');

  await page.getByRole('button', { name: 'Sửa thông tin học viên' }).click();
  await page.getByTestId('profile-daily-minutes-45').click();
  await page.getByTestId('profile-study-purpose-1').click();
  await page.getByTestId('profile-evening-reminder-toggle').check();
  await expect(
    page.getByText('Gửi tối đa 1 email lúc 19h nếu trong ngày bạn chưa học.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Lưu thông tin học viên' }).click();

  await expect.poll(() => capture.studentProfilePatches.length).toBe(1);
  expect(capture.studentProfilePatches[0]).toMatchObject({
    daily_study_minutes: 45,
    evening_reminder_enabled: true,
  });
  expect(capture.studentProfilePatches[0]?.study_purposes).toContain('Công việc');
  await expect(page.getByTestId('student-profile-daily-minutes')).toHaveText('45 phút/ngày');
  await expect(page.getByTestId('student-profile-evening-reminder')).toContainText('Đang bật');
});

test('Dedicated 3-group sidebar routes, legacy query redirects, P3-2 mobile 390px subnav, and P3-3 sans-serif gloss', async ({
  page,
}) => {
  await installBrowserMediaMocks(page);
  await setupSprint45Routes(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/tu-luyen?ho-so=${enrollment.id}&phien=${readingSessionId}`);
  await expect(page).toHaveURL(new RegExp(`/student/tu-luyen/phien/${readingSessionId}`));
  await expect(page.locator('[data-learner-surface="focus"]')).toBeVisible();
  await expect(page.locator('.learner-fleet-rail')).toHaveCount(0);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Luyện Đọc', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.learner-folder-tabs')).toHaveCount(0);
  await expect(page.locator('[aria-label="Chế độ Tự luyện AI"]')).toHaveCount(0);

  // P3-3: Vietnamese bilingual gloss box uses sans-serif font, NOT serif Georgia
  await page.getByTestId('reading-mode-bilingual').click();
  const supportFont = await page
    .getByTestId('reading-bilingual-support-1')
    .evaluate((el) => getComputedStyle(el).fontFamily);
  expect(supportFont.toLowerCase()).not.toContain('georgia');

  // Return to Study Selector Hub -> verify streamlined 3-group 7-link dashboard sidebar & every studio opens standalone with Return button
  await page.getByTestId('learner-focus-return').click();
  await expect(page).toHaveURL(new RegExp(`/student/tu-luyen\\?ho-so=${enrollment.id}`));
  await expect(
    page.getByRole('heading', { level: 1, name: 'Chọn ôn tập', exact: true }),
  ).toBeVisible();
  const navRail = page.locator('.learner-fleet-rail nav.nav-dock');
  await expect(navRail.getByTestId('learner-rail-group-hoc-1-1')).toBeVisible();
  await expect(navRail.getByTestId('learner-rail-group-tu-luyen')).toBeVisible();
  await expect(navRail.getByTestId('learner-rail-group-ca-nhan')).toBeVisible();
  await expect(navRail.locator('a')).toHaveCount(7);

  for (const [cardTestId, expectedUrlPart, expectedH1] of [
    ['study-hub-skill-listening', '/student/tu-luyen/nghe', 'Luyện Nghe'],
    ['study-hub-skill-speaking', '/student/tu-luyen/noi', 'Luyện Nói'],
    ['study-hub-skill-reading', '/student/tu-luyen/doc', 'Luyện Đọc'],
    ['study-hub-skill-writing', '/student/tu-luyen/viet', 'Luyện Viết'],
    ['study-hub-studio-sentence', '/student/luyen-cau', 'Chép & dịch câu'],
    ['study-hub-studio-phrases', '/student/cum-tu', 'Cụm từ thực chiến'],
    ['study-hub-studio-video', '/student/video', 'Video & Shadowing'],
    ['study-hub-studio-speaking-ai', '/student/luyen-noi', 'Luyện nói với AI'],
    ['study-hub-studio-review', '/student/on-tap', 'Ôn tập & Sổ tay'],
  ] as const) {
    await page.getByTestId(cardTestId).click();
    await expect(page).toHaveURL(new RegExp(expectedUrlPart));
    await expect(page.locator('[data-learner-surface="focus"]')).toBeVisible();
    await expect(page.locator('.learner-fleet-rail')).toHaveCount(0);
    await expect(page.locator('.learner-folder-tabs')).toHaveCount(0);
    await expect(
      page.getByRole('heading', { level: 1, name: expectedH1, exact: true }),
    ).toBeVisible();
    await page.getByTestId('learner-focus-return').click();
    await expect(page).toHaveURL(new RegExp(`/student/tu-luyen\\?ho-so=${enrollment.id}`));
  }

  // Verify legacy query redirects preserve &module=, &clip=, and #hash fragments
  await page.goto(`/student/tu-luyen?ho-so=${enrollment.id}&che-do=cum-tu&module=colloc-make-do`);
  await expect(page).toHaveURL(/\/student\/cum-tu\?.*module=colloc-make-do/);
  await expect(page.getByTestId('phrase-module-workspace')).toBeVisible();

  await page.goto(
    `/student/tu-luyen?ho-so=${enrollment.id}&che-do=video&clip=teacher-cafe-order#transcript`,
  );
  await expect(page).toHaveURL(/\/student\/video\?.*clip=teacher-cafe-order#transcript$/);
  await expect(page.getByTestId('video-drill-player')).toBeVisible();

  // Keyboard-only rail navigation on dashboard: Enter navigates cleanly without latching collapsed state on subsequent Tab focus
  await page.goto(`/student/tu-luyen?ho-so=${enrollment.id}`);
  await page.mouse.move(900, 450);
  const examNavLink = navRail.getByRole('link', { name: 'Thi & Luyện đề', exact: true });
  await examNavLink.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/student\/de-thi/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Thi & Luyện đề', exact: true }),
  ).toBeVisible();
  const billingNavLink = navRail.getByRole('link', { name: 'Học phí', exact: true });
  await billingNavLink.focus();
  await expect
    .poll(async () =>
      navRail.evaluate((el) => ({
        width: Math.round(el.getBoundingClientRect().width),
        collapsedAttr: el.getAttribute('data-collapsed-after-click'),
      })),
    )
    .toEqual({ width: 232, collapsedAttr: null });

  // Short laptop viewport (1280x720): bottom theme/profile capsule stays inside viewport cleanly
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`/student/hoc-phi?ho-so=${enrollment.id}`);
  await expect(navRail).toBeVisible();
  const shortDesktopMetrics = await page.evaluate(() => {
    const nav = document.querySelector('.learner-rail-nav-capsule');
    const active = nav?.querySelector('a[aria-current="page"]');
    const themeBtn = document.querySelector('[data-testid="learner-theme-toggle"]');
    const profileLink = document.querySelector('aside.learner-fleet-rail a[href="/student/ho-so"]');
    const nr = nav?.getBoundingClientRect();
    const ar = active?.getBoundingClientRect();
    return {
      themeInViewport: (themeBtn?.getBoundingClientRect().bottom ?? 9999) <= window.innerHeight,
      profileInViewport:
        (profileLink?.getBoundingClientRect().bottom ?? 9999) <= window.innerHeight,
      activeVisibleInNav: Boolean(nr && ar && ar.top >= nr.top - 1 && ar.bottom <= nr.bottom + 1),
    };
  });
  expect(shortDesktopMetrics.themeInViewport).toBe(true);
  expect(shortDesktopMetrics.profileInViewport).toBe(true);
  expect(shortDesktopMetrics.activeVisibleInNav).toBe(true);

  // P3-2: Mobile 390px hub subnav with 0px horizontal overflow, >= 44px touch targets, and active pill visible
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/student/de-thi?ho-so=${enrollment.id}`);
  const subnav = page.getByTestId('mobile-practice-subnav');
  await expect(subnav).toBeVisible();
  await expect(subnav.getByRole('link')).toHaveCount(2);
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const nav = document.querySelector('[data-testid="mobile-practice-subnav"]');
        const nr = nav?.getBoundingClientRect();
        const active = nav?.querySelector('a[aria-current="page"]');
        const ar = active?.getBoundingClientRect();
        const links = Array.from(
          document.querySelectorAll('[data-testid="mobile-practice-subnav"] a'),
        ).map((el) => {
          const r = el.getBoundingClientRect();
          return { text: el.textContent?.trim(), w: r.width, h: r.height };
        });
        return {
          docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          allAtLeast44: links.every((l) => l.w >= 43.5 && l.h >= 43.5),
          maxHeightOk: Math.max(...links.map((l) => l.h)) <= 52,
          activeFullyVisible: Boolean(nr && ar && ar.left >= nr.left && ar.right <= nr.right),
          activeText: active?.textContent?.trim(),
        };
      }),
    )
    .toEqual({
      docOverflow: false,
      allAtLeast44: true,
      maxHeightOk: true,
      activeFullyVisible: true,
      activeText: 'Thi & Đề',
    });
});

test('NEW-03 & NEW-04 edge cases: deep-link ?den-han=1 / ?bo-the=, multi-page >20 cards, refresh invalidation, and mobile dark WordLookupPopover + Ctrl+K', async ({
  page,
}) => {
  await setupSprint45Routes(page);

  const makeMockCard = (idx: number, overrides: Partial<MockReviewCard>): MockReviewCard => ({
    id: uid(900 + idx),
    enrollment_id: enrollment.id,
    student_id: studentUser.id,
    source_type: 'learner_saved',
    source_id: null,
    skill: 'reading',
    category: 'vocabulary',
    prompt_front: `term_${idx}`,
    answer_back: `nghĩa tiếng Việt số ${idx}`,
    example_sentence: `Example sentence for term_${idx}.`,
    learning_plan_item_id: null,
    deck_name: null,
    leitner_box: 1,
    fsrs_state: 'new',
    fsrs_stability: 0.4,
    fsrs_difficulty: 5.0,
    fsrs_retrievability: 1.0,
    due_at: NOW,
    last_reviewed_at: null,
    repetitions: 0,
    lapses: 0,
    status: 'active',
    is_due: false,
    version: 1,
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  });

  let serverCards: MockReviewCard[] = [
    makeMockCard(1, {
      prompt_front: 'sustainable',
      answer_back: 'bền vững, duy trì lâu dài',
      deck_name: 'IELTS Reading',
      is_due: true,
    }),
    makeMockCard(2, {
      prompt_front: 'could',
      answer_back:
        '(Động từ khuyết thiếu) có thể (lịch sự)\nCụm hay gặp: could you please (bạn vui lòng)\nLưu ý: Sau "could" dùng động từ nguyên mẫu.\nNguồn: Ordering Coffee Like a Local',
      deck_name: 'Lỗi nói AI',
      is_due: false,
    }),
    makeMockCard(3, {
      prompt_front: 'obsolete',
      answer_back: 'đã lưu trữ không được hiện trong trắc nghiệm',
      deck_name: 'Archived Deck',
      status: 'archived',
      is_due: false,
    }),
    ...Array.from({ length: 18 }, (_, i) =>
      makeMockCard(4 + i, {
        prompt_front: `vocab_${4 + i}`,
        answer_back: `nghĩa thứ ${4 + i}`,
        source_type: i % 2 === 0 ? 'lesson_takeaway' : 'ai_practice_error',
        is_due: false,
      }),
    ),
    makeMockCard(22, {
      prompt_front: 'resilient',
      answer_back: 'kiên cường, phục hồi nhanh',
      deck_name: 'Trang 2 Deck',
      is_due: false,
    }),
  ];

  const seenReviewCardLimits: number[] = [];
  await page.route('**/api/v1/ai-practice/review-cards**', async (route) => {
    const req = route.request();
    if (req.method() !== 'GET') {
      return route.fallback();
    }
    const url = new URL(req.url());
    const limit = Number(url.searchParams.get('limit') ?? '20');
    seenReviewCardLimits.push(limit);
    const dueOnly = url.searchParams.get('due_only') === 'true';
    const deckFilter = url.searchParams.get('deck_name');
    const cursor = url.searchParams.get('cursor');

    let filtered = serverCards;
    if (dueOnly) {
      filtered = filtered.filter((c) => c.status === 'active' && c.is_due);
    }
    if (deckFilter) {
      filtered = filtered.filter(
        (c) => (c.deck_name ?? '').toLowerCase() === deckFilter.toLowerCase(),
      );
    }
    const offset = cursor === 'page2' ? 20 : 0;
    const slice = filtered.slice(offset, offset + limit);
    const nextCursor = offset + limit < filtered.length ? 'page2' : null;
    return route.fulfill({
      json: {
        items: slice,
        next_cursor: nextCursor,
        summary: {
          due_count: serverCards.filter((c) => c.status === 'active' && c.is_due).length,
          active_count: serverCards.filter((c) => c.status === 'active').length,
          mastered_count: 0,
          archived_count: serverCards.filter((c) => c.status === 'archived').length,
          long_term_mastered_count: 0,
          learning_count: serverCards.filter((c) => c.status === 'active').length,
          box_counts: { box_1: serverCards.length, box_2: 0, box_3: 0, box_4: 0, box_5: 0 },
          fsrs_counts: {
            new_count: serverCards.length,
            learning_count: 0,
            relearning_count: 0,
            review_count: 0,
          },
        },
      },
    });
  });

  // 1. Cold deep-link ?den-han=1 with only 1 due card out of 22 total cards across 2 pages
  await page.goto(`/student/on-tap?ho-so=${enrollment.id}&den-han=1`);
  const decksBar = page.getByTestId('vocab-decks-bar');
  await expect(decksBar).toBeVisible();
  await expect(decksBar).toContainText('IELTS Reading');
  await expect(decksBar).toContainText('Lỗi nói AI');
  await expect(decksBar).toContainText('Trang 2 Deck');
  expect(seenReviewCardLimits).toContain(100);

  // Switch to MCQ mode on the 1 due card: must render 4 choices, exclude archived distractor, and keep dictionary choice concise
  await page.getByRole('radio', { name: 'Trắc nghiệm' }).click();
  const focusCard = page.getByTestId('fsrs-focus-card');
  const choiceButtons = focusCard.locator('button').filter({ hasText: /^[A-D]/ });
  await expect(choiceButtons).toHaveCount(4);
  const choiceTexts = await choiceButtons.allInnerTexts();
  for (const txt of choiceTexts) {
    expect(txt).not.toContain('đã lưu trữ không được hiện');
    expect(txt).not.toContain('Nguồn:');
  }

  // 2. Cold deep-link ?bo-the=IELTS%20Reading + Refresh (Đồng bộ thẻ) replaces stale cached deck assignments
  await page.goto(`/student/on-tap?ho-so=${enrollment.id}&bo-the=IELTS%20Reading`);
  await expect(decksBar).toContainText('Trang 2 Deck');
  serverCards = serverCards.map((c) =>
    c.deck_name === 'Trang 2 Deck' ? { ...c, deck_name: 'Renamed Server Deck' } : c,
  );
  await page.getByRole('button', { name: 'Đồng bộ thẻ' }).click();
  await expect(decksBar).toContainText('Renamed Server Deck');
  await expect(decksBar).not.toContainText('Trang 2 Deck');

  // 3. Mobile 390x844 + Dark Mode WordLookupPopover geometry & direct save + Ctrl+K inline WordLookupCard
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/student/tu-luyen?ho-so=${enrollment.id}&phien=${readingSessionId}`);
  await page.evaluate(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.setAttribute('data-theme', 'dark');
  });
  await page.locator('[data-lookup-token="affect"]').first().click();
  const lookupPopover = page.getByTestId('word-lookup-popover');
  await expect(lookupPopover).toBeVisible();
  await expect(page.getByTestId('word-lookup-scroll-body')).toBeVisible();
  await expect(page.getByTestId('word-lookup-footer')).toBeVisible();
  const mobilePopoverMetrics = await page.evaluate(() => {
    const pop = document.querySelector('[data-testid="word-lookup-popover"]');
    const scroll = document.querySelector('[data-testid="word-lookup-scroll-body"]');
    const footer = document.querySelector('[data-testid="word-lookup-footer"]');
    const btn = document.querySelector('[data-testid="word-lookup-save-btn"]');
    if (!pop || !scroll || !footer || !btn) return null;
    const pr = pop.getBoundingClientRect();
    const sr = scroll.getBoundingClientRect();
    const fr = footer.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    return {
      footerOutsideScroll: !scroll.contains(footer),
      popoverOverflowY: getComputedStyle(pop).overflowY,
      scrollOverflowY: getComputedStyle(scroll).overflowY,
      gapBetweenScrollAndFooterPx: Math.round(Math.abs(fr.top - sr.bottom)),
      popoverWithinViewportX: pr.left >= 0 && pr.right <= window.innerWidth + 1,
      saveBtnInViewport: br.top >= 0 && br.bottom <= window.innerHeight + 1,
    };
  });
  expect(mobilePopoverMetrics).toEqual({
    footerOutsideScroll: true,
    popoverOverflowY: 'hidden',
    scrollOverflowY: 'auto',
    gapBetweenScrollAndFooterPx: 0,
    popoverWithinViewportX: true,
    saveBtnInViewport: true,
  });
  await page.getByTestId('word-lookup-save-btn').click();
  await expect(page.getByTestId('word-lookup-save-btn')).toContainText('Đã lưu vào sổ từ');
  await page.keyboard.press('Escape');

  // Ctrl+K inline WordLookupCard in Dark Mode renders without scrollBody wrapper
  await page.keyboard.press('Control+k');
  const quickInput = page.locator('#learner-quick-search-input');
  await expect(quickInput).toBeVisible();
  await quickInput.fill('affect');
  await page.keyboard.press('Enter');
  const inlineCard = page
    .getByTestId('command-palette-dictionary-section')
    .getByTestId('word-lookup-card');
  await expect(inlineCard).toBeVisible();
  await expect(inlineCard.getByTestId('word-lookup-scroll-body')).toHaveCount(0);
  await expect(inlineCard.getByTestId('word-lookup-footer')).toBeVisible();
});

test('Focus Mode hardening: session route Bài mới escape, isolated Exam AI coach popup, dark-mode Listening WCAG contrast, and Today/Assignment/StudyHub Return flows', async ({
  page,
}) => {
  await setupSprint45Routes(page);

  const assignmentId = '00000000-0000-4000-8000-000000000971';
  const listeningSessionTwoId = '00000000-0000-4000-8000-000000000972';
  const examAttemptInProgressId = '00000000-0000-4000-8000-000000000973';
  const examAttemptSubmittedId = '00000000-0000-4000-8000-000000000974';

  const listeningSession = {
    id: listeningSessionTwoId,
    enrollment_id: enrollment.id,
    student_id: studentUser.id,
    skill: 'listening',
    mode: 'skill_practice',
    difficulty_band: 'core',
    status: 'ready',
    topic_title: 'Weekly Product Sync Audio',
    resolved_rubric: rubric,
    prompt_payload: {
      skill: 'listening',
      scenario_title: 'Weekly Product Sync Audio',
      segments: [{ speaker_label: 'Lead', text: 'Let us align on Q4 milestones today.' }],
      questions: [
        {
          id: 'lq1',
          type: 'mcq',
          prompt: 'What is the main topic?',
          options: ['Q4 milestones', 'Office relocation'],
        },
      ],
    },
    attempts: [],
    version: 1,
    created_at: NOW,
    updated_at: NOW,
  };

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    if (pathname === `/api/v1/enrollments/${enrollment.id}/credit-ledger`) {
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          totals: { available: 8, reserved: 0, consumed: 2 },
          detailed_totals: {
            paid_available: 8,
            paid_reserved: 0,
            paid_consumed: 2,
            trial_available: 0,
            trial_reserved: 0,
            trial_consumed: 0,
          },
        },
      });
    }
    if (pathname === `/api/v1/ai-practice/sessions/${listeningSessionTwoId}`) {
      return route.fulfill({ json: listeningSession });
    }
    if (pathname === '/api/v1/ai-practice/sessions') {
      const skillFilter = url.searchParams.get('skill');
      const items = !skillFilter || skillFilter === 'listening' ? [listeningSession] : [];
      return route.fulfill({ json: { items, next_cursor: null } });
    }
    if (pathname === '/api/v1/ai-practice/study-summary') {
      return route.fulfill({
        json: {
          as_of_date: '2026-12-17',
          streak: { current_streak_days: 3, longest_streak_days: 6, studied_today: false },
          weekly_goal: {
            active_days: 2,
            target_days: 4,
            days: [
              {
                date: '2026-12-14',
                active: true,
                is_today: false,
                is_future: false,
                activity_count: 1,
              },
              {
                date: '2026-12-15',
                active: true,
                is_today: false,
                is_future: false,
                activity_count: 1,
              },
              {
                date: '2026-12-16',
                active: false,
                is_today: false,
                is_future: false,
                activity_count: 0,
              },
              {
                date: '2026-12-17',
                active: false,
                is_today: true,
                is_future: false,
                activity_count: 0,
              },
              {
                date: '2026-12-18',
                active: false,
                is_today: false,
                is_future: true,
                activity_count: 0,
              },
              {
                date: '2026-12-19',
                active: false,
                is_today: false,
                is_future: true,
                activity_count: 0,
              },
              {
                date: '2026-12-20',
                active: false,
                is_today: false,
                is_future: true,
                activity_count: 0,
              },
            ],
          },
          vocab_deck: { due_count: 2, total_count: 5 },
          daily_plan: {
            completed_steps: 0,
            total_steps: 1,
            estimated_total_minutes: 5,
            steps: [
              {
                step_id: 'step-vocab-1',
                kind: 'vocab',
                title: 'Ôn 2 thẻ từ đến hạn',
                detail: 'Giữ nhịp ghi nhớ mỗi ngày',
                estimated_minutes: 5,
                status: 'pending',
                action_href: `/student/on-tap?ho-so=${enrollment.id}&den-han=1`,
              },
            ],
          },
          roadmap: {
            total_goals: 0,
            completed_goals: 0,
            completion_percent: 0,
            phase: 'active_plan',
          },
          daily_activity_14d: [],
          skill_progress: [],
        },
      });
    }
    if (pathname === `/api/v1/assignments/${assignmentId}`) {
      return route.fulfill({
        json: {
          id: assignmentId,
          enrollment_id: enrollment.id,
          teacher_id: '00000000-0000-4000-8000-000000000099',
          focus_skill: 'listening',
          title: 'Nghe tóm tắt cuộc họp Sprint',
          instructions: 'Nghe và ghi lại 3 đầu việc.',
          due_at: '2026-12-20T10:00:00Z',
          action_due_at: '2026-12-20T10:00:00Z',
          submission_state: 'not_submitted',
          created_at: NOW,
          version: 1,
        },
      });
    }
    if (pathname === `/api/v1/exams/attempts/${examAttemptInProgressId}`) {
      return route.fulfill({
        json: {
          attempt: {
            id: examAttemptInProgressId,
            paper_id: 'paper-focus-1',
            enrollment_id: enrollment.id,
            attempt_mode: 'exam',
            status: 'in_progress',
            answers: {},
            started_at: NOW,
            expires_at: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
            percent_score: 0,
            total_score: 0,
            max_score: 10,
            passed: false,
            needs_teacher_review: false,
          },
          paper: {
            id: 'paper-focus-1',
            title: 'B1 Timed Focus Check',
            summary: '',
            exam_track: 'general',
            cefr_level: 'B1',
            duration_minutes: 20,
            pass_percent: 70,
            source_type: 'bank',
            focus_skills: ['reading'],
          },
          questions: [
            {
              id: 'fq1',
              skill: 'reading',
              question_type: 'mcq',
              prompt: 'Choose the best summary.',
              options: ['Option A', 'Option B'],
              points: 10,
            },
          ],
          attachments: [],
        },
      });
    }
    if (pathname === `/api/v1/exams/attempts/${examAttemptSubmittedId}`) {
      return route.fulfill({
        json: {
          attempt: {
            id: examAttemptSubmittedId,
            paper_id: 'paper-focus-1',
            enrollment_id: enrollment.id,
            attempt_mode: 'exam',
            status: 'graded',
            answers: { fq1: 'Option B' },
            grading_details: {
              fq1: { is_correct: false, needs_manual: false, score: 0, max_points: 10 },
            },
            started_at: NOW,
            submitted_at: NOW,
            percent_score: 0,
            total_score: 0,
            max_score: 10,
            passed: false,
            needs_teacher_review: false,
          },
          paper: {
            id: 'paper-focus-1',
            title: 'B1 Timed Focus Check',
            summary: '',
            exam_track: 'general',
            cefr_level: 'B1',
            duration_minutes: 20,
            pass_percent: 70,
            source_type: 'bank',
            focus_skills: ['reading'],
          },
          questions: [
            {
              id: 'fq1',
              skill: 'reading',
              question_type: 'mcq',
              prompt: 'Choose the best summary.',
              options: ['Option A', 'Option B'],
              points: 10,
            },
          ],
          attachments: [],
        },
      });
    }
    if (pathname.includes('/coach/threads')) {
      return route.fulfill({ json: { items: [] } });
    }
    if (pathname === '/api/v1/ai-practice/coach-ask/stream') {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (pathname === '/api/v1/ai-practice/coach-ask') {
      return route.fulfill({
        json: {
          id: 'coach-debrief-1',
          question:
            'Hãy chữa chi tiết các câu sai và nhận xét bài tự luận trong bài thi này giúp mình nhé.',
          thought_summary: 'Đã đối chiếu câu sai',
          answer: 'Câu 1 chọn Option A vì đoạn văn nhấn mạnh ý tổng hợp chính.',
          provider_name: 'openai',
          model_name: 'gpt-4o-mini',
        },
      });
    }
    return route.fallback();
  });

  // 1. Direct session route (/student/tu-luyen/phien/:id): clicking "Bài mới" escapes cleanly to /student/tu-luyen/nghe (no trap!)
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/student/tu-luyen/phien/${listeningSessionTwoId}?ho-so=${enrollment.id}`);
  await expect(page.getByTestId('practice-new-session-btn')).toBeVisible();
  await page.getByTestId('practice-new-session-btn').click();
  await expect(page).toHaveURL(new RegExp(`/student/tu-luyen/nghe\\?ho-so=${enrollment.id}$`));
  await expect(page.getByTestId('practice-new-session-btn')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Tạo bài Nghe mới', exact: true })).toBeVisible();

  // 2. Dark Mode Listening chip & header icon contrast must be >= 4.5:1 (was 1.69:1 before fix)
  await page.getByTestId('learner-theme-toggle').click();
  await expect(
    page.locator('[data-workspace-shell="learner"][data-learner-theme="dark"]'),
  ).toBeVisible();
  const darkContrast = await page.evaluate(() => {
    const parseRgb = (s: string): [number, number, number] => {
      const m = s.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
      return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
    };
    const lum = ([r, g, b]: [number, number, number]) => {
      const [lr, lg, lb] = [r, g, b].map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * (lr ?? 0) + 0.7152 * (lg ?? 0) + 0.0722 * (lb ?? 0);
    };
    const chip = document.querySelector(
      '[data-testid="skill-practice-page-listening"] span[aria-hidden="true"]',
    );
    if (!chip) return 0;
    const cs = getComputedStyle(chip);
    const l1 = lum(parseRgb(cs.color));
    const l2 = lum(parseRgb(cs.backgroundColor));
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  });
  expect(darkContrast).toBeGreaterThanOrEqual(4.5);
  await page.getByTestId('learner-theme-toggle').click();

  // 3. Dashboard AI Coach popup must NEVER leak into Focus Mode or active Timed Exams,
  //    while post-submission Exam debrief still opens AI Coach on-demand (desktop + 390px mobile)
  await page.goto(`/student?ho-so=${enrollment.id}`);
  await page.getByTestId('learner-ai-fab').click();
  await expect(page.getByTestId('learner-ai-popup')).toBeVisible();

  await page.goto(`/student/de-thi/lam-bai/${examAttemptInProgressId}?ho-so=${enrollment.id}`);
  await expect(page.locator('[data-learner-surface="focus"]')).toBeVisible();
  await expect(page.getByTestId('learner-ai-popup')).toHaveCount(0);

  await page.goto(`/student/de-thi/lam-bai/${examAttemptSubmittedId}?ho-so=${enrollment.id}`);
  await expect(page.getByTestId('learner-ai-popup')).toHaveCount(0);
  await page.getByRole('button', { name: 'Xem giải thích chi tiết' }).click();
  await expect(page.getByTestId('learner-ai-popup')).toBeVisible();
  await expect(page.getByTestId('learner-ai-popup')).toContainText(
    'Câu 1 chọn Option A vì đoạn văn nhấn mạnh ý tổng hợp chính.',
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('learner-ai-popup')).toBeVisible();
  const mobileDebriefOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(mobileDebriefOverflow).toBe(false);
  await page.getByTestId('learner-ai-close').click();
  await expect(page.getByTestId('learner-ai-popup')).toHaveCount(0);

  // 4. Today Daily Plan -> Focus Mode returns to "Về Hôm nay" (/student?ho-so=...)
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => localStorage.removeItem('fluentduo:learner-ai-open'));
  await page.goto(`/student?ho-so=${enrollment.id}`);
  await page.locator('[data-testid="student-daily-plan"] a.daily-step-row').first().click();
  await expect(page).toHaveURL(/\/student\/on-tap/);
  await expect(page.getByTestId('learner-focus-return')).toContainText('Về Hôm nay');
  await page.getByTestId('learner-focus-return').click();
  await expect(page).toHaveURL(new RegExp(`/student\\?ho-so=${enrollment.id}$`));

  // 5. Assignment Detail -> "Luyện Nghe với AI" -> Return goes to "Về bài tập" (/student/bai-tap), never traps in a loop
  await page.goto(`/student/bai-tap/${assignmentId}?ho-so=${enrollment.id}`);
  await expect(page.locator('[data-learner-surface="focus"]')).toBeVisible();
  await page.getByRole('link', { name: 'Luyện Nghe với AI', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/student/tu-luyen/nghe\\?ho-so=${enrollment.id}`));
  await expect(page.getByTestId('learner-focus-return')).toContainText('Về bài tập');
  await page.getByTestId('learner-focus-return').click();
  await expect(page).toHaveURL(new RegExp(`/student/bai-tap\\?ho-so=${enrollment.id}`));

  // 6. Study Hub ?muc=tien-bo resets cleanly when clicking sidebar "Chọn ôn tập" (/student/tu-luyen)
  await page.goto(`/student/tu-luyen?ho-so=${enrollment.id}&muc=tien-bo`);
  await expect(page.getByRole('tab', { name: 'Tiến bộ 4 kỹ năng', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page
    .locator('.learner-fleet-rail nav.nav-dock')
    .getByRole('link', { name: 'Chọn ôn tập', exact: true })
    .click();
  await expect(page.getByRole('tab', { name: 'Gợi ý cho bạn', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});
