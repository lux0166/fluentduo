import { expect, test } from '@playwright/test';
import type { Locator, Page, Route } from '@playwright/test';

const uid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const NOW = '2026-12-14T09:00:00Z';
const TODAY_VN = '2026-12-14';
const FORBIDDEN_JARGON_RE = /\b(FSRS|PCE|JSON|SSE)\b/i;

const studentUser = {
  id: uid(1),
  display_name: 'Nguyễn Minh Anh',
  email: 'minhanh-loop@example.invalid',
  roles: ['student'],
  permissions: [],
  admin_roles: [],
  status: 'active',
  version: 1,
  must_change_password: false,
  created_at: '2026-11-01T00:00:00Z',
};

const teacherId = uid(3);
const enrollment = {
  id: uid(2),
  student_id: studentUser.id,
  mentor_id: teacherId,
  course_id: uid(4),
  student_display_name: studentUser.display_name,
  course_title_snapshot: 'IELTS Giao tiếp & Học thuật 1–1',
  agreed_price_vnd: 9_600_000,
  package_units_snapshot: 12,
  status: 'active',
  onboarding_policy_snapshot: 'flexible',
  onboarding_status: 'ready',
  version: 1,
  created_at: '2026-11-01T00:00:00Z',
};

const lessonId = uid(20);
const readingSessionId = uid(30);
const paperFullId = uid(40);
const attemptInProgressId = uid(41);
const attemptGradedId = uid(42);
const attemptNewPracticeId = uid(43);
const qListenId = uid(50);
const qReadId = uid(51);
const qWriteId = uid(52);
const qSpeakId = uid(53);

const rubric = {
  version: 'ielts-academic-v1',
  title: 'IELTS Học thuật',
  scale_label: 'Band 0.0 – 9.0',
  unit_label: 'band',
  scale_min: 0,
  scale_max: 9,
  step: 0.5,
};

interface DictionaryMockEntry {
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
  source: 'lexicon' | 'ai_live' | 'fallback';
}

const DICTIONARY_MOCKS: Record<string, DictionaryMockEntry> = {
  resilient: {
    word: 'resilient',
    normalized: 'resilient',
    ipa: '/rɪˈzɪl.jənt/',
    audio_hint: { us: '/rɪˈzɪl.jənt/', uk: '/rɪˈzɪl.jənt/' },
    pos: 'adjective',
    primary_meaning_vi: 'kiên cường, phục hồi nhanh sau khó khăn',
    meanings: [
      {
        pos: 'adjective',
        definition_vi: 'Có khả năng phục hồi nhanh trước áp lực hoặc biến động.',
        example_en: 'Small businesses stayed resilient despite rising costs.',
        example_vi: 'Các doanh nghiệp nhỏ vẫn trụ vững dù chi phí tăng cao.',
      },
    ],
    collocations: [
      { phrase: 'economically resilient', meaning_vi: 'vững vàng về kinh tế' },
      { phrase: 'resilient community', meaning_vi: 'cộng đồng có sức bật tốt' },
    ],
    word_family: ['resilience', 'resiliently'],
    vietnamese_pitfall: 'Tránh nhầm với "resistant" (chống lại, không chịu tác động).',
    source: 'lexicon',
  },
  fluctuate: {
    word: 'fluctuate',
    normalized: 'fluctuate',
    ipa: '/ˈflʌk.tʃu.eɪt/',
    audio_hint: { us: '/ˈflʌk.tʃu.eɪt/', uk: '/ˈflʌk.tʃu.eɪt/' },
    pos: 'verb',
    primary_meaning_vi: 'dao động, tăng giảm thất thường',
    meanings: [
      {
        pos: 'verb',
        definition_vi: 'Thay đổi lên xuống liên tục trong một khoảng thời gian.',
        example_en: 'Fuel prices fluctuate sharply throughout the year.',
        example_vi: 'Giá nhiên liệu dao động mạnh trong suốt cả năm.',
      },
    ],
    collocations: [{ phrase: 'fluctuate sharply', meaning_vi: 'dao động mạnh' }],
    word_family: ['fluctuation', 'fluctuating'],
    vietnamese_pitfall: 'Không viết "fluctuate up and down" vì từ này đã mang nghĩa lên xuống.',
    source: 'lexicon',
  },
  sustainable: {
    word: 'sustainable',
    normalized: 'sustainable',
    ipa: '/səˈsteɪ.nə.bəl/',
    audio_hint: { us: '/səˈsteɪ.nə.bəl/', uk: '/səˈsteɪ.nə.bəl/' },
    pos: 'adjective',
    primary_meaning_vi: 'bền vững, duy trì được lâu dài',
    meanings: [
      {
        pos: 'adjective',
        definition_vi: 'Có thể duy trì lâu dài mà không làm cạn kiệt tài nguyên.',
        example_en: 'Cities invest in sustainable public transit networks.',
        example_vi: 'Các thành phố đầu tư vào mạng lưới giao thông công cộng bền vững.',
      },
    ],
    collocations: [{ phrase: 'sustainable transit', meaning_vi: 'giao thông bền vững' }],
    word_family: ['sustain', 'sustainability'],
    vietnamese_pitfall: 'Trọng âm rơi vào âm tiết thứ hai /səˈsteɪ/.',
    source: 'lexicon',
  },
};

function buildDailyActivity14d() {
  const days: Array<{
    date: string;
    lesson_1v1: number;
    homework: number;
    vocab: number;
    ai_practice: number;
    exam: number;
    total: number;
  }> = [];
  const base = Date.parse('2026-12-01T00:00:00Z');
  for (let i = 0; i < 14; i += 1) {
    const date = new Date(base + i * 86_400_000).toISOString().slice(0, 10);
    const lesson_1v1 = i === 13 || i === 9 ? 1 : 0;
    const homework = i === 12 ? 1 : 0;
    const vocab = i >= 10 ? 2 : i === 5 ? 1 : 0;
    const ai_practice = i === 13 || i === 11 ? 1 : 0;
    const exam = i === 12 ? 1 : 0;
    const total = lesson_1v1 + homework + vocab + ai_practice + exam;
    days.push({ date, lesson_1v1, homework, vocab, ai_practice, exam, total });
  }
  return days;
}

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
    source_type: 'learner_saved',
    source_id: null,
    skill: 'reading',
    category: 'vocabulary',
    prompt_front: 'sustainable /səˈsteɪ.nə.bəl/',
    answer_back: 'bền vững, duy trì lâu dài',
    example_sentence: 'Cities invest in sustainable public transit networks.',
    learning_plan_item_id: null,
    leitner_box: 4,
    fsrs_state: 'review',
    fsrs_stability: 28.5,
    fsrs_difficulty: 4.1,
    fsrs_retrievability: 0.95,
    due_at: NOW,
    last_reviewed_at: '2026-12-10T09:00:00Z',
    repetitions: 5,
    lapses: 0,
    status: 'active',
    is_due: true,
    version: 1,
    created_at: '2026-11-15T09:00:00Z',
    updated_at: '2026-12-10T09:00:00Z',
  },
  {
    id: uid(102),
    enrollment_id: enrollment.id,
    student_id: studentUser.id,
    source_type: 'lesson_error',
    source_id: uid(199),
    skill: 'speaking',
    category: 'grammar',
    prompt_front: 'Sửa lỗi thì động từ: I work here since 2022',
    answer_back: 'I have worked here since 2022 (dùng Hiện tại hoàn thành với since).',
    example_sentence: 'I have worked at this studio since 2022.',
    learning_plan_item_id: null,
    leitner_box: 1,
    fsrs_state: 'learning',
    fsrs_stability: 3.2,
    fsrs_difficulty: 5.4,
    fsrs_retrievability: 0.89,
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
    id: uid(103),
    enrollment_id: enrollment.id,
    student_id: studentUser.id,
    source_type: 'teacher_pushed',
    source_id: null,
    skill: 'writing',
    category: 'vocabulary',
    prompt_front: 'mitigate congestion',
    answer_back: 'giảm thiểu tình trạng ùn tắc giao thông',
    example_sentence: null,
    learning_plan_item_id: null,
    leitner_box: 2,
    fsrs_state: 'review',
    fsrs_stability: 8.0,
    fsrs_difficulty: 4.8,
    fsrs_retrievability: 0.91,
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
  mode: 'goal_rehearsal',
  difficulty_band: 'core',
  status: 'in_progress',
  topic_title: 'Sustainable Urban Mobility',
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
    instructions: 'Đọc kỹ bài và chọn đáp án đúng nhất cho từng câu hỏi.',
    passage_text: [
      'Expanding sustainable transit networks helps commuters reduce daily emissions. Planners also prioritize resilient infrastructure along busy coastal routes.',
      'Energy demand can fluctuate sharply during summer heatwaves. Smart grid batteries help municipalities stabilize supply throughout peak hours.',
      'Transparent public dashboards encourage residents to collaborate on neighborhood cycling lanes and safer pedestrian crossings.',
    ].join('\n\n'),
    questions: [
      {
        question_id: 'q1',
        prompt: 'Why do urban planners invest in sustainable transit networks?',
        options: [
          { key: 'A', text: 'To reduce daily emissions for commuters.' },
          { key: 'B', text: 'To replace all pedestrian sidewalks.' },
          { key: 'C', text: 'To increase summer fuel demand.' },
          { key: 'D', text: 'To eliminate cycling lanes.' },
        ],
        correct_option: 'A',
        explanation: 'Đoạn [1] nêu rõ mạng lưới giao thông bền vững giúp giảm phát thải hằng ngày.',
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
      id: 'lesson-error-1',
      english: 'I have worked at this studio since 2022.',
      vietnamese: 'Tôi đã làm việc tại xưởng này từ năm 2022 tới nay.',
      tokens: ['I', 'have', 'worked', 'at', 'this', 'studio', 'since', '2022'],
      focus_tag: 'tense',
      source_kind: 'lesson_error',
      source_label: 'Lỗi buổi học 1–1 · 12/12',
      hint: 'Tránh nhầm: "I work at this studio since 2022"',
    },
    {
      id: 'review-card-1',
      english: 'Cities invest in sustainable public transit networks.',
      vietnamese: 'Các thành phố đầu tư vào mạng lưới giao thông công cộng bền vững.',
      tokens: ['Cities', 'invest', 'in', 'sustainable', 'public', 'transit', 'networks'],
      focus_tag: 'preposition',
      source_kind: 'review_card',
      source_label: 'Sổ tay · Từ bạn đã lưu',
      hint: 'Cụm từ khóa: invest in + danh từ.',
    },
  ],
};

const examPaperFull = {
  id: paperFullId,
  title: 'IELTS Academic Mini-Mock 01',
  summary: 'Đề tổng hợp 4 kỹ năng L/R/W/S chuẩn định dạng học thuật.',
  source_type: 'practice_bank',
  visibility: 'public_bank',
  exam_track: 'ielts',
  cefr_level: 'B2',
  focus_skills: ['listening', 'reading', 'writing', 'speaking'],
  duration_minutes: 45,
  is_timed: true,
  pass_percent: 70,
  question_count: 4,
  attachment_count: 0,
  attempts_count: 1,
  best_percent: 78,
  latest_attempt_id: attemptGradedId,
  latest_attempt_status: 'graded',
  wrong_question_count: 0,
  assignment: null,
  learning_package: null,
};

const examHubPayload = {
  assigned_exams: [],
  ai_exams: [],
  practice_bank: [examPaperFull],
  recent_attempts: [
    {
      id: attemptInProgressId,
      paper_id: uid(49),
      paper_title: 'TOEIC Reading Sprint 02',
      source_type: 'practice_bank',
      exam_track: 'toeic',
      cefr_level: 'B1',
      duration_minutes: 25,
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
      max_score: 10,
      percent_score: 0,
      passed: false,
      needs_teacher_review: false,
      teacher_feedback: '',
      reviewed_by: null,
      reviewed_at: null,
      started_at: '2026-12-14T08:00:00Z',
      expires_at: '2026-12-15T08:00:00Z',
      submitted_at: null,
      post_submit_summary: null,
      adaptive_summary: null,
      version: 1,
    },
    {
      id: attemptGradedId,
      paper_id: paperFullId,
      paper_title: examPaperFull.title,
      source_type: 'practice_bank',
      exam_track: 'ielts',
      cefr_level: 'B2',
      duration_minutes: 45,
      pass_percent: 70,
      enrollment_id: enrollment.id,
      student_id: studentUser.id,
      student_name: studentUser.display_name,
      assignment_id: null,
      attempt_mode: 'practice',
      status: 'graded',
      question_ids: [qListenId, qReadId, qWriteId, qSpeakId],
      answers: { [qListenId]: 'A', [qReadId]: 'B' },
      grading_details: {},
      auto_score: 7.8,
      manual_score: null,
      total_score: 7.8,
      max_score: 10,
      percent_score: 78,
      passed: true,
      needs_teacher_review: false,
      teacher_feedback: '',
      reviewed_by: null,
      reviewed_at: null,
      started_at: '2026-12-13T08:00:00Z',
      expires_at: null,
      submitted_at: '2026-12-13T08:40:00Z',
      post_submit_summary: {
        skill_percents: {
          listening: 85,
          reading: 70,
        },
        fsrs_cards_created: 0,
        weak_skills: [],
      },
      adaptive_summary: null,
      version: 2,
    },
  ],
  summary: {
    pending_assigned: 0,
    avg_percent: 78,
    completed_count: 1,
    wrong_questions_total: 0,
  },
  kg_focus_topics: ['Thì động từ'],
};

const examRunnerQuestions = [
  {
    id: qListenId,
    order_index: 1,
    skill: 'listening',
    question_type: 'mcq',
    passage: null,
    prompt: 'Listening Q1: What time does the coastal shuttle depart?',
    options: [
      { key: 'A', text: '7:30 AM' },
      { key: 'B', text: '8:45 AM' },
    ],
    correct_answer: null,
    explanation: null,
    points: 2,
    transcript: null,
    audio_attachment_id: null,
    provenance: 'retrieved',
    source_paper_id: paperFullId,
  },
  {
    id: qReadId,
    order_index: 2,
    skill: 'reading',
    question_type: 'mcq',
    passage: 'Coastal transit routes remain resilient when planners combine rail and bus lines.',
    prompt: 'Reading Q2: Which factor keeps coastal transit resilient?',
    options: [
      { key: 'A', text: 'Combining rail and bus lines' },
      { key: 'B', text: 'Closing evening stations' },
    ],
    correct_answer: null,
    explanation: null,
    points: 2,
    provenance: 'retrieved',
    source_paper_id: paperFullId,
  },
  {
    id: qWriteId,
    order_index: 3,
    skill: 'writing',
    question_type: 'essay',
    passage: null,
    prompt: 'Writing Q3: Summarize why public transit improves air quality.',
    options: [],
    correct_answer: null,
    explanation: null,
    points: 3,
    provenance: 'retrieved',
    source_paper_id: paperFullId,
  },
  {
    id: qSpeakId,
    order_index: 4,
    skill: 'speaking',
    question_type: 'speaking',
    passage: null,
    prompt: 'Speaking Q4: Describe a daily habit that keeps you focused.',
    options: [],
    correct_answer: null,
    explanation: null,
    points: 3,
    provenance: 'retrieved',
    source_paper_id: paperFullId,
  },
];

const completedLesson = {
  id: lessonId,
  enrollment_id: enrollment.id,
  student_id: studentUser.id,
  teacher_id: teacherId,
  availability_id: uid(21),
  starts_at: '2026-12-12T12:00:00Z',
  ends_at: '2026-12-12T13:00:00Z',
  ended_at: '2026-12-12T13:00:00Z',
  status: 'completed',
  lesson_kind: 'regular',
  meeting_url: 'https://meet.example.invalid/lesson-20',
  has_notes: true,
  has_feedback: false,
  rescheduled_from_id: null,
  reschedule_count: 0,
  version: 2,
  created_at: '2026-12-01T08:00:00Z',
  actions: {
    can_reschedule: false,
    reschedule_block: null,
    reschedule_notice_hours: 12,
    cancellation: null,
  },
};

const lessonNotePayload = {
  lesson_id: lessonId,
  summary:
    'Today you stayed resilient during timed speaking drills. Your energy levels fluctuate less when you outline two quick ideas first.',
  strengths: 'Strong pronunciation on sustainable collocations.',
  improvements: 'Review present perfect vs past simple with exact time markers.',
  visibility: 'shared_with_student',
  error_items: [
    {
      id: uid(25),
      sequence_no: 1,
      category: 'grammar',
      learner_expression: 'I work here since 2022.',
      corrected_expression: 'I have worked here since 2022.',
      explanation: 'Use present perfect with since to connect past and present.',
    },
  ],
  takeaways: [
    {
      id: uid(26),
      sequence_no: 1,
      phrase: 'stay resilient under pressure',
      usage_note: 'Useful when describing how teams handle tight deadlines.',
    },
  ],
  version: 1,
  updated_at: '2026-12-12T13:30:00Z',
};

interface CaptureLog {
  dictionaryCalls: string[];
  reviewCardPosts: Array<Record<string, unknown>>;
  examStartPosts: Array<Record<string, unknown>>;
}

async function installSpeechMock(page: Page) {
  await page.addInitScript(() => {
    const spoken: Array<{ text: string; lang: string; rate: number }> = [];
    (window as unknown as { __spokenUtterances: typeof spoken }).__spokenUtterances = spoken;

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

    const synth = {
      cancel: () => undefined,
      getVoices: () => [
        { name: 'US English', lang: 'en-US', default: true, localService: true, voiceURI: 'us' },
        { name: 'UK English', lang: 'en-GB', default: false, localService: true, voiceURI: 'uk' },
      ],
      speak: (u: MockUtterance) => {
        spoken.push({ text: u.text, lang: u.lang, rate: u.rate });
        window.setTimeout(() => u.onend?.(), 15);
      },
    };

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
  });
}

async function setupLearningLoopRoutes(page: Page): Promise<CaptureLog> {
  const capture: CaptureLog = {
    dictionaryCalls: [],
    reviewCardPosts: [],
    examStartPosts: [],
  };
  let cards: MockReviewCard[] = initialReviewCards.map((card) => ({ ...card }));
  let startedAttemptMode: 'exam' | 'practice' = 'practice';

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
          items: [{ user_id: teacherId, display_name: 'Trần Thu Lan', specialty: 'IELTS' }],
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
    if (
      path === `/enrollments/${enrollment.id}/credit-ledger` ||
      path === `/enrollments/${enrollment.id}/credits`
    ) {
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          totals: { available: 7, reserved: 1, consumed: 4 },
          detailed_totals: { available: 7, lesson_reserved: 1, refund_held: 0, consumed: 4 },
        },
      });
    }
    if (path === `/enrollments/${enrollment.id}/progress`) {
      return route.fulfill({
        json: {
          rubric_version: 'internal-v1',
          comparison_available: false,
          baseline: null,
          latest: null,
          skills: [],
          lessons: { completed: 6, no_show: 0, cancelled: 0, rescheduled: 0, scheduled: 1 },
          assignments: { assigned: 0, submitted: 0, reviewed: 0 },
        },
      });
    }
    if (path === `/enrollments/${enrollment.id}/learning-plans`) {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === `/enrollments/${enrollment.id}/ai-consent`) {
      return route.fulfill({ json: { allowed: true, can_update: true, version: 1 } });
    }
    if (path === '/lessons') {
      return route.fulfill({ json: { items: [completedLesson], next_cursor: null } });
    }
    if (path === `/lessons/${lessonId}`) {
      return route.fulfill({ json: completedLesson });
    }
    if (path === `/lessons/${lessonId}/notes`) {
      return route.fulfill({ json: lessonNotePayload });
    }
    if (
      path === `/lessons/${lessonId}/feedback` ||
      path === `/lessons/${lessonId}/agenda` ||
      path === `/lessons/${lessonId}/recording` ||
      path === `/lessons/${lessonId}/attendance-log`
    ) {
      return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND' } } });
    }
    if (path === `/lessons/${lessonId}/goals` || path === `/lessons/${lessonId}/attachments`) {
      return route.fulfill({ json: { items: [] } });
    }
    if (path === `/lessons/${lessonId}/pce-packages`) {
      return route.fulfill({ json: { items: [] } });
    }
    if (path === '/assignments') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/learning-plans') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/assessments') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/reassessment-checkpoints') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (
      path === '/student-profile' ||
      path === '/students/me' ||
      path === `/students/${studentUser.id}`
    ) {
      return route.fulfill({
        json: {
          user_id: studentUser.id,
          display_name: studentUser.display_name,
          contact: '0901234567',
          target_description: 'Đạt IELTS 6.5',
          weekly_study_goal_days: 4,
          version: 1,
          updated_at: NOW,
        },
      });
    }
    if (path.startsWith('/pce/')) {
      return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND' } } });
    }
    if (path === '/ai-practice/study-summary') {
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          as_of_date: TODAY_VN,
          timezone: 'Asia/Ho_Chi_Minh',
          streak: {
            current_streak_days: 4,
            longest_streak_days: 7,
            studied_today: true,
            last_activity_date: TODAY_VN,
          },
          weekly_goal: {
            week_start_date: '2026-12-14',
            week_end_date: '2026-12-20',
            target_days: 4,
            active_days: 1,
            remaining_days: 3,
            goal_met: false,
            days: [
              {
                date: '2026-12-14',
                is_today: true,
                is_future: false,
                active: true,
                activity_count: 3,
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
          daily_plan: {
            date: TODAY_VN,
            completed_steps: 1,
            total_steps: 2,
            steps: [],
          },
          vocab_deck: {
            due_count: cards.filter((c) => c.is_due).length,
            active_count: cards.length,
            mastered_count: 3,
            learner_saved_count: 2,
            reviewed_today_count: 5,
            long_term_mastered_count: 3,
            learning_count: 2,
          },
          skill_progress: [],
          activity_heatmap: [],
          daily_activity_14d: buildDailyActivity14d(),
          in_progress_items: [
            {
              kind: 'exam',
              id: attemptInProgressId,
              title: 'TOEIC Reading Sprint 02',
              subtitle: 'Thi thử · Đã làm 4/10 câu',
              href: `/student/de-thi/lam-bai/${attemptInProgressId}`,
              started_at: '2026-12-14T08:00:00Z',
            },
            {
              kind: 'ai_practice',
              id: readingSessionId,
              title: 'Sustainable Urban Mobility',
              subtitle: 'Tự luyện Đọc · Đang làm dở',
              href: `/student/tu-luyen?ho-so=${enrollment.id}&phien=${readingSessionId}`,
              started_at: '2026-12-14T07:30:00Z',
            },
          ],
          total_study_minutes: 240,
          total_lessons_completed: 6,
          all_time_active_days: 14,
        },
      });
    }
    if (path === '/ai-practice/study-activities') {
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          items: [
            {
              id: 'act-lesson-1',
              kind: 'lesson',
              entity_id: lessonId,
              occurred_at: '2026-12-12T13:00:00Z',
              title: 'Buổi học 1–1 · IELTS Giao tiếp',
              skill: 'speaking',
              score: null,
              score_max: null,
              unit_label: null,
              status: 'completed',
              duration_minutes: 60,
              has_notes: true,
              attempt_no: null,
              extra_score: null,
              extra_max: null,
              turn_count: null,
              achieved_cefr: null,
              mastery_decision: null,
              summary_payload: null,
            },
          ],
          counts_by_kind: {
            lesson: 1,
            assignment: 0,
            ai_practice: 0,
            review_log: 0,
            exam: 0,
            ai_conversation: 0,
            pce_evaluation: 0,
            milestone: 0,
          },
          total_count: 1,
        },
      });
    }
    if (path === '/ai-practice/dictionary') {
      const word = (url.searchParams.get('word') ?? '').trim().toLowerCase();
      capture.dictionaryCalls.push(word);
      const found = DICTIONARY_MOCKS[word];
      if (found) return route.fulfill({ json: found });
      return route.fulfill({
        json: {
          word: word || 'term',
          normalized: word || 'term',
          ipa: '/tɜːrm/',
          audio_hint: { us: word || 'term', uk: word || 'term' },
          pos: 'noun',
          primary_meaning_vi: `Nghĩa tiếng Việt chuẩn cho ${word || 'term'}`,
          meanings: [
            {
              pos: 'noun',
              definition_vi: `Giải thích chi tiết cho ${word || 'term'}.`,
              example_en: `We reviewed "${word || 'term'}" in context.`,
              example_vi: `Chúng tôi đã ôn "${word || 'term'}" trong ngữ cảnh.`,
            },
          ],
          collocations: [],
          word_family: [],
          vietnamese_pitfall: null,
          source: 'fallback',
        },
      });
    }
    if (path === '/ai-practice/review-cards' && method === 'GET') {
      return route.fulfill({
        json: {
          items: cards,
          next_cursor: null,
          summary: {
            due_count: cards.filter((c) => c.is_due).length,
            active_count: cards.length,
            mastered_count: 3,
            archived_count: 0,
            long_term_mastered_count: 3,
            learning_count: 2,
            box_counts: { box_1: 1, box_2: 1, box_3: 0, box_4: 1, box_5: 0 },
            fsrs_counts: { new_count: 0, learning_count: 1, relearning_count: 0, review_count: 2 },
          },
        },
      });
    }
    if (path === '/ai-practice/review-cards' && method === 'POST') {
      const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.reviewCardPosts.push(body);
      const created = {
        id: uid(500 + capture.reviewCardPosts.length),
        enrollment_id: enrollment.id,
        student_id: studentUser.id,
        source_type: 'learner_saved',
        source_id: null,
        skill: (body.skill as string) ?? 'reading',
        category: (body.category as string) ?? 'vocabulary',
        prompt_front: String(body.prompt_front ?? ''),
        answer_back: String(body.answer_back ?? ''),
        example_sentence: typeof body.example_sentence === 'string' ? body.example_sentence : null,
        learning_plan_item_id: null,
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
          weakest_skills: ['reading', 'speaking'],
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
    if (path === '/ai-practice/sentence-drills') {
      return route.fulfill({ json: sentenceDrillsPayload });
    }
    if (path === '/exams/student-hub') {
      return route.fulfill({ json: examHubPayload });
    }
    if (path === `/exams/papers/${paperFullId}/attempts` && method === 'POST') {
      const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
      capture.examStartPosts.push(body);
      startedAttemptMode = body.attempt_mode === 'exam' ? 'exam' : 'practice';
      return route.fulfill({
        status: 201,
        json: { attempt: { id: attemptNewPracticeId } },
      });
    }
    if (path === `/exams/attempts/${attemptNewPracticeId}`) {
      return route.fulfill({
        json: {
          attempt: {
            id: attemptNewPracticeId,
            paper_id: paperFullId,
            paper_title: examPaperFull.title,
            source_type: 'practice_bank',
            exam_track: 'ielts',
            cefr_level: 'B2',
            duration_minutes: 45,
            pass_percent: 70,
            enrollment_id: enrollment.id,
            student_id: studentUser.id,
            student_name: studentUser.display_name,
            assignment_id: null,
            attempt_mode: startedAttemptMode,
            status: 'in_progress',
            question_ids: [qListenId, qReadId, qWriteId, qSpeakId],
            answers: {},
            grading_details: {},
            auto_score: 0,
            manual_score: null,
            total_score: 0,
            max_score: 10,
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
          paper: {
            ...examPaperFull,
            questions: examRunnerQuestions,
            attachments: [],
          },
          questions: examRunnerQuestions,
          attachments: [],
        },
      });
    }
    if (path === '/ai-practice/coach/threads') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    if (path === '/kanban/board') {
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          columns: { todo: [], in_progress: [], in_review: [], done: [] },
        },
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  return capture;
}

async function measureContrast(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 21;

    const toRgba = (cssColor: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000000';
      ctx.fillStyle = cssColor;
      ctx.fillRect(0, 0, 1, 1);
      const data = ctx.getImageData(0, 0, 1, 1).data;
      return [data[0] ?? 0, data[1] ?? 0, data[2] ?? 0, (data[3] ?? 255) / 255];
    };

    const blend = (
      fg: [number, number, number, number],
      bg: [number, number, number, number],
    ): [number, number, number, number] => {
      const a = fg[3];
      return [
        fg[0] * a + bg[0] * (1 - a),
        fg[1] * a + bg[1] * (1 - a),
        fg[2] * a + bg[2] * (1 - a),
        1,
      ];
    };

    const chain: Array<[number, number, number, number]> = [];
    let cur: Element | null = element;
    while (cur) {
      const bgStr = getComputedStyle(cur).backgroundColor;
      if (bgStr && bgStr !== 'transparent' && bgStr !== 'rgba(0, 0, 0, 0)') {
        const rgba = toRgba(bgStr);
        if (rgba[3] > 0.01) chain.push(rgba);
      }
      cur = cur.parentElement;
    }

    const rootBg = toRgba(getComputedStyle(document.documentElement).backgroundColor);
    let bg: [number, number, number, number] =
      rootBg[3] > 0.5 ? [rootBg[0], rootBg[1], rootBg[2], 1] : [255, 255, 255, 1];
    for (let i = chain.length - 1; i >= 0; i -= 1) {
      const layer = chain[i];
      if (layer) bg = blend(layer, bg);
    }

    const rawFg = toRgba(getComputedStyle(element).color);
    const fg = rawFg[3] < 0.99 ? blend(rawFg, bg) : rawFg;

    const lum = (rgb: [number, number, number, number]) =>
      rgb.slice(0, 3).reduce((acc, ch, i) => {
        const s = ch / 255;
        const lin = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        return acc + lin * ([0.2126, 0.7152, 0.0722][i] ?? 0);
      }, 0);

    const l1 = lum(fg);
    const l2 = lum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  });
}

async function assertNoHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow: ${JSON.stringify(metrics)}`,
  ).toBeLessThanOrEqual(metrics.clientWidth);
}

async function assertTouchTargetsAtLeast44(page: Page, selector: string) {
  const failures = await page.evaluate((sel) => {
    return Array.from(document.querySelectorAll(sel))
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return false;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none') return false;
        return rect.height < 43.5;
      })
      .map((el) => ({
        text: (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 60),
        height: Math.round(el.getBoundingClientRect().height * 10) / 10,
      }));
  }, selector);
  expect(failures, `Sub-44px targets matching ${selector}`).toEqual([]);
}

test('Sprint 1: /student/on-tap KPIs + Unified Notebook filters, /student resume + 14d chart, Ctrl+K dictionary lookup', async ({
  page,
}) => {
  await installSpeechMock(page);
  const capture = await setupLearningLoopRoutes(page);
  await page.setViewportSize({ width: 1440, height: 900 });

  // 1. /student/on-tap: zero FSRS jargon, 4 KPIs, Unified Notebook filters & example_sentence
  await page.goto(`/student/on-tap?ho-so=${enrollment.id}`);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Ôn tập & Sổ tay', exact: true }),
  ).toBeVisible();
  const mainTextOnTap = await page.locator('main').innerText();
  expect(mainTextOnTap).not.toMatch(FORBIDDEN_JARGON_RE);

  const summaryGrid = page.getByTestId('fsrs-summary');
  await expect(summaryGrid).toContainText('Đến hạn hôm nay');
  await expect(summaryGrid).toContainText('Đã ôn hôm nay');
  await expect(summaryGrid).toContainText('Đang học');
  const longTermKpi = page.getByTestId('kpi-long-term-mastered');
  await expect(longTermKpi).toContainText('Đã thuộc lâu (≥ 21 ngày)');
  await expect(longTermKpi).toContainText('3');

  // Switch to List view and exercise Unified Notebook filter pills
  await page.getByRole('radio', { name: 'Danh sách' }).click();
  await expect(page.getByTestId('leitner-review-card')).toHaveCount(3);
  await expect(page.getByTestId('notebook-card-context').first()).toContainText(
    'Cities invest in sustainable public transit networks.',
  );

  await page.getByTestId('notebook-filter-vocabulary').click();
  await expect(page.getByTestId('leitner-review-card')).toHaveCount(2);

  await page.getByTestId('notebook-filter-errors_grammar').click();
  await expect(page.getByTestId('leitner-review-card')).toHaveCount(1);
  await expect(page.getByTestId('leitner-review-card').first()).toContainText(
    'I have worked at this studio since 2022.',
  );

  await page.getByTestId('notebook-filter-with_notes').click();
  await expect(page.getByTestId('leitner-review-card')).toHaveCount(2);

  await page.getByTestId('notebook-filter-all').click();
  await expect(page.getByTestId('leitner-review-card')).toHaveCount(3);

  // Open Grammar Guide Sheet from a notebook error/grammar card tag and save to notebook
  await page.getByTestId('notebook-grammar-tag-btn').first().click();
  const sheet = page.getByTestId('grammar-guide-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId('grammar-guide-pitfalls')).toContainText('Lỗi người Việt hay mắc');
  await sheet.getByTestId('grammar-guide-save-btn').click();
  await expect(sheet.getByTestId('grammar-guide-save-btn')).toContainText('Đã lưu vào sổ tay');
  expect(capture.reviewCardPosts.some((p) => p.category === 'grammar')).toBe(true);
  await sheet.getByRole('button', { name: 'Đóng', exact: true }).click();
  await expect(sheet).toBeHidden();

  // 2. /student Today Dashboard: Bài đang làm resume card + 14-day stacked activity chart
  await page.goto(`/student?ho-so=${enrollment.id}`);
  const inProgressCard = page.getByTestId('dashboard-in-progress-card');
  await expect(inProgressCard).toBeVisible();
  await expect(inProgressCard).toContainText('Bài đang làm');
  await expect(inProgressCard).toContainText('TOEIC Reading Sprint 02');
  await expect(inProgressCard).toContainText('Sustainable Urban Mobility');

  const chart14d = page.getByTestId('dashboard-activity-14d');
  await expect(chart14d).toBeVisible();
  await expect(chart14d).toContainText('14 ngày qua');
  await expect(chart14d.locator('[data-activity-date]')).toHaveCount(14);
  for (const label of ['Buổi 1–1', 'Bài tập GV', 'Từ vựng', 'Tự luyện AI', 'Luyện đề']) {
    await expect(chart14d).toContainText(label);
  }
  const mainTextDash = await page.locator('main').innerText();
  expect(mainTextDash).not.toMatch(FORBIDDEN_JARGON_RE);

  // 3. Ctrl+K instant dictionary lookup + save
  await page.keyboard.press('Control+k');
  const searchInput = page.getByPlaceholder('Tìm tính năng hoặc tra từ tiếng Anh…');
  await expect(searchInput).toBeVisible();
  await searchInput.fill('resilient');
  await expect(page.getByTestId('command-palette-lookup-btn')).toContainText('resilient');
  await expect(page.getByText('Đi nhanh tới màn hình học')).toHaveCount(0);
  await searchInput.press('Enter');

  const lookupCard = page.getByTestId('word-lookup-card');
  await expect(lookupCard).toBeVisible();
  await expect(lookupCard).toContainText('/rɪˈzɪl.jənt/');
  await expect(lookupCard).toContainText('kiên cường');
  await expect(lookupCard).toContainText('economically resilient');
  await lookupCard.getByRole('button', { name: /Nghe phát âm Anh Mỹ/ }).click();
  await lookupCard.getByTestId('word-lookup-save-btn').click();
  await expect(lookupCard.getByTestId('word-lookup-save-btn')).toContainText('Đã lưu vào sổ từ');
  expect(capture.dictionaryCalls).toContain('resilient');
  expect(
    capture.reviewCardPosts.some(
      (p) => p.category === 'vocabulary' && String(p.prompt_front).includes('resilient'),
    ),
  ).toBe(true);
});

test('Sprint 2A: Click-to-lookup word popover + save with context sentence in Lesson Notes, Learning Journal & Reading', async ({
  page,
}) => {
  await installSpeechMock(page);
  const capture = await setupLearningLoopRoutes(page);
  await page.setViewportSize({ width: 1440, height: 900 });

  // 1. Lesson Notes (/student/lich-hoc/:id): click word -> popover -> save with exact context sentence
  await page.goto(`/student/lich-hoc/${lessonId}?ho-so=${enrollment.id}`);
  const noteContent = page.getByTestId('lesson-note-content');
  await expect(noteContent).toBeVisible();
  await noteContent.locator('[data-lookup-token="resilient"]').first().click();

  const popover = page.getByTestId('word-lookup-popover');
  await expect(popover).toBeVisible();
  await expect(popover).toContainText('/rɪˈzɪl.jənt/');
  await expect(popover).toContainText('Today you stayed resilient during timed speaking drills.');
  await popover.getByTestId('word-lookup-save-btn').click();
  await expect(popover.getByTestId('word-lookup-save-btn')).toContainText('Đã lưu vào sổ từ');
  const lessonSave = capture.reviewCardPosts[capture.reviewCardPosts.length - 1];
  expect(lessonSave?.example_sentence).toBe(
    'Today you stayed resilient during timed speaking drills.',
  );

  // 2. Learning Journal (/student/lich-su-hoc): expand Xem nhận xét -> click-to-lookup works
  await page.goto(`/student/lich-su-hoc?ho-so=${enrollment.id}`);
  await page.getByTestId('journal-lesson-notes-toggle').first().click();
  const preview = page.getByTestId('journal-lesson-notes-preview');
  await expect(preview).toBeVisible();
  await preview.locator('[data-lookup-token="fluctuate"]').first().click();
  await expect(page.getByTestId('word-lookup-popover')).toContainText('/ˈflʌk.tʃu.eɪt/');

  // 3. Reading (/student/tu-luyen?phien=<readingId>): click word -> save with exact paragraph sentence
  await page.goto(`/student/tu-luyen?ho-so=${enrollment.id}&phien=${readingSessionId}`);
  const para1 = page.getByTestId('reading-paragraph-1');
  await expect(para1).toBeVisible();
  await para1.locator('[data-lookup-token="sustainable"]').first().click();
  const readingPopover = page.getByTestId('word-lookup-popover');
  await expect(readingPopover).toBeVisible();
  await expect(readingPopover).toContainText('/səˈsteɪ.nə.bəl/');
  await readingPopover.getByTestId('word-lookup-save-btn').click();
  await expect(readingPopover.getByTestId('word-lookup-save-btn')).toContainText(
    'Đã lưu vào sổ từ',
  );
  const readingSave = capture.reviewCardPosts[capture.reviewCardPosts.length - 1];
  expect(readingSave?.example_sentence).toBe(
    'Expanding sustainable transit networks helps commuters reduce daily emissions.',
  );
});

test('Sprint 2B: /student/de-thi L/R/W/S shortcut pills, Thi thử vs Luyện tập mode selector, ?ky-nang jump & filterable Lịch sử làm bài', async ({
  page,
}) => {
  await installSpeechMock(page);
  const capture = await setupLearningLoopRoutes(page);
  await page.setViewportSize({ width: 1440, height: 900 });

  // 1. /student/de-thi: Bài đang làm strip + L/R/W/S shortcut pills + Thi thử vs Luyện tập mode selector + jump to ?ky-nang=reading
  await page.goto(`/student/de-thi?ho-so=${enrollment.id}&tab=bank`);
  await expect(page.getByTestId('exams-in-progress-strip')).toContainText(
    'TOEIC Reading Sprint 02',
  );
  const shortcuts = page.getByTestId('exam-card-skill-shortcuts').first();
  await expect(shortcuts.getByTestId('exam-skill-shortcut-l')).toContainText('85%');
  await expect(shortcuts.getByTestId('exam-skill-shortcut-r')).toContainText('70%');
  await expect(shortcuts.getByTestId('exam-skill-shortcut-w')).toContainText('—');
  await expect(shortcuts.getByTestId('exam-skill-shortcut-s')).toContainText('—');

  await shortcuts.getByTestId('exam-skill-shortcut-r').click();
  const modeDialog = page.getByTestId('exam-mode-selector-dialog');
  await expect(modeDialog).toBeVisible();
  await expect(modeDialog.getByTestId('exam-mode-option-exam')).toContainText('Thi thử');
  await expect(modeDialog.getByTestId('exam-mode-option-practice')).toContainText('Luyện tập');
  await modeDialog.getByTestId('exam-mode-option-exam').click();
  await expect(modeDialog.getByTestId('exam-mode-option-exam')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await modeDialog.getByTestId('exam-mode-option-practice').click();
  await expect(modeDialog.getByTestId('exam-mode-option-practice')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await modeDialog.getByTestId('exam-mode-confirm-btn').click();

  await expect(page).toHaveURL(
    new RegExp(`/student/de-thi/lam-bai/${attemptNewPracticeId}\\?ky-nang=reading`),
  );
  expect(capture.examStartPosts[0]?.attempt_mode).toBe('practice');
  await expect(page.locator('main')).toContainText(
    'Reading Q2: Which factor keeps coastal transit resilient?',
  );

  // 5. /student/de-thi?tab=history: unified filterable Lịch sử làm bài table
  await page.goto(`/student/de-thi?ho-so=${enrollment.id}&tab=history`);
  const historyWrap = page.getByTestId('exams-attempt-history');
  await expect(historyWrap.getByTestId('exams-history-row')).toHaveCount(2);

  await historyWrap.getByTestId('exams-history-filter-submitted').click();
  await expect(historyWrap.getByTestId('exams-history-row')).toHaveCount(1);
  await expect(historyWrap.getByTestId('exams-history-row').first()).toContainText('78%');

  await historyWrap.getByTestId('exams-history-filter-in-progress').click();
  await expect(historyWrap.getByTestId('exams-history-row')).toHaveCount(1);
  await expect(historyWrap.getByTestId('exams-history-row').first()).toContainText(
    'TOEIC Reading Sprint 02',
  );

  await historyWrap.getByTestId('exams-history-filter-all').click();
  await expect(historyWrap.getByTestId('exams-history-row')).toHaveCount(2);
});

test('Sprint 3: Bilingual paragraph reading [1]..[n], 5-min Sentence Drill Studio & Grammar Guide Sheet from teacher error tag', async ({
  page,
}) => {
  await installSpeechMock(page);
  const capture = await setupLearningLoopRoutes(page);
  await page.setViewportSize({ width: 1440, height: 900 });

  // 1. Bilingual paragraph reading [1]..[3] + Song ngữ / Chỉ tiếng Anh + US/UK per-paragraph audio + Từ vựng tab
  await page.goto(`/student/tu-luyen?ho-so=${enrollment.id}&phien=${readingSessionId}`);
  await expect(page.getByTestId('reading-paragraph-1')).toContainText('[1]');
  await expect(page.getByTestId('reading-paragraph-2')).toContainText('[2]');
  await expect(page.getByTestId('reading-paragraph-3')).toContainText('[3]');

  await expect(page.getByTestId('reading-bilingual-support-1')).toHaveCount(0);
  await page.getByTestId('reading-mode-bilingual').click();
  await expect(page.getByTestId('reading-bilingual-support-1')).toBeVisible();
  await expect(page.getByTestId('reading-bilingual-support-1')).toContainText(
    'Nghĩa từ khóa đoạn [1]',
  );

  await page.getByTestId('reading-accent-uk').click();
  await page.getByTestId('reading-paragraph-audio-1').click();
  const spoken = await page.evaluate(
    () =>
      (
        window as unknown as {
          __spokenUtterances: Array<{ text: string; lang: string; rate: number }>;
        }
      ).__spokenUtterances,
  );
  expect(spoken.length).toBeGreaterThanOrEqual(1);
  expect(spoken[spoken.length - 1]?.lang).toBe('en-GB');
  expect(spoken[spoken.length - 1]?.text).toContain('Expanding sustainable transit networks');

  await page.getByTestId('reading-mode-en').click();
  await expect(page.getByTestId('reading-bilingual-support-1')).toHaveCount(0);

  await page.getByTestId('reading-tab-vocab').click();
  await expect(page.getByTestId('reading-vocab-panel')).toBeVisible();
  await page
    .getByRole('button', { name: /trong đoạn 2/ })
    .first()
    .click();
  await expect(page.getByTestId('reading-paragraph-2')).toBeVisible();

  // 2. 5-Minute Sentence Drill Studio: Return from standalone Reading page to Study Hub, then launch /student/luyen-cau
  await page.getByTestId('learner-focus-return').click();
  await expect(page).toHaveURL(/\/student\/tu-luyen/);
  await page.getByTestId('study-hub-studio-sentence').click();
  await expect(page).toHaveURL(/\/student\/luyen-cau/);
  await expect(page.locator('[data-learner-surface="focus"]')).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Chép & dịch câu', exact: true }),
  ).toBeVisible();
  const studio = page.getByTestId('sentence-drill-studio');
  await expect(studio).toBeVisible();
  await expect(studio.getByTestId('sentence-topic-grid')).toBeVisible();
  await expect(studio.locator('[data-testid^="sentence-topic-card-"]')).toHaveCount(8);

  // Clicking topic 01 opens level & mode picker modal, launches topic drill, and returns cleanly
  await studio.getByTestId('sentence-topic-card-everyday-questions').click();
  const topicModal = page.getByTestId('sentence-topic-modal');
  await expect(topicModal).toBeVisible();
  await topicModal.getByTestId('sentence-modal-level-intermediate').click();
  await topicModal.getByTestId('sentence-modal-start-dictation').click();
  await expect(topicModal).toHaveCount(0);
  await expect(studio.getByTestId('drill-back-topics-btn')).toBeVisible();
  await studio.getByTestId('drill-back-topics-btn').click();
  await expect(studio.getByTestId('sentence-topic-grid')).toBeVisible();

  // Launch personalized 1-1 lesson-error drill set from catalog banner
  await expect(studio.getByTestId('sentence-personal-drill-card')).toContainText(
    'Lỗi buổi học 1–1',
  );
  await studio.getByTestId('sentence-personal-drill-open-btn').click();
  await expect(studio.getByTestId('drill-source-badge')).toContainText('Lỗi buổi học 1–1');

  // Mode 1: Chép chính tả
  await studio.getByTestId('drill-play-audio').click();
  await studio.getByTestId('drill-play-slow').click();
  await studio
    .getByTestId('drill-dictation-input')
    .fill('I have worked at this studio since 2022.');
  await studio.getByTestId('drill-check-btn').click();
  await expect(studio.getByTestId('drill-feedback')).toContainText('Chính xác 100%');

  // Mode 2: Xếp câu
  await studio.getByTestId('drill-mode-order').click();
  const chips = studio.getByTestId('drill-order-chip');
  const chipCount = await chips.count();
  expect(chipCount).toBe(8);
  for (let i = 0; i < chipCount; i += 1) {
    await chips.nth(i).click();
  }
  await studio.getByTestId('drill-check-btn').click();
  await expect(studio.getByTestId('drill-feedback')).toBeVisible();

  // Mode 3: Dịch câu
  await studio.getByTestId('drill-mode-translate').click();
  await expect(studio.getByTestId('drill-vietnamese-prompt')).toContainText(
    'Tôi đã làm việc tại xưởng này từ năm 2022 tới nay.',
  );
  await studio
    .getByTestId('drill-translate-input')
    .fill('I have worked at this studio since 2022.');
  await studio.getByTestId('drill-check-btn').click();
  await expect(studio.getByTestId('drill-feedback')).toContainText('Chính xác 100%');

  // Clicking teacher error tag opens Grammar Guide Sheet ("Lỗi người Việt hay mắc") + 1-click "Lưu vào sổ tay"
  await studio.getByTestId('drill-focus-grammar-btn').click();
  const grammarSheet = page.getByTestId('grammar-guide-sheet');
  await expect(grammarSheet).toBeVisible();
  await expect(grammarSheet.getByTestId('grammar-guide-pitfalls')).toContainText(
    'Lỗi người Việt hay mắc',
  );
  await expect(grammarSheet).toContainText('Sai:');
  await expect(grammarSheet).toContainText('Đúng:');
  await grammarSheet.getByTestId('grammar-guide-save-btn').click();
  await expect(grammarSheet.getByTestId('grammar-guide-save-btn')).toContainText(
    'Đã lưu vào sổ tay',
  );
  expect(capture.reviewCardPosts.some((p) => p.category === 'grammar')).toBe(true);
});

for (const theme of ['light', 'dark'] as const) {
  test(`Desktop 1440px + Mobile 390px (${theme}): zero overflow, >=44px touch targets, WCAG AA >=4.5:1 contrast`, async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    await installSpeechMock(page);
    await page.addInitScript((mode) => {
      window.localStorage.setItem('fluentduo:learner-theme', mode);
    }, theme);
    await setupLearningLoopRoutes(page);

    // Desktop 1440px: overflow + zero jargon + WCAG AA contrast >= 4.5:1
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.goto(`/student?ho-so=${enrollment.id}`);
    await expect(page.getByTestId('dashboard-in-progress-card')).toBeVisible();
    await expect(page.getByTestId('dashboard-activity-14d')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    expect(await page.locator('main').innerText()).not.toMatch(FORBIDDEN_JARGON_RE);

    await page.goto(`/student/on-tap?ho-so=${enrollment.id}`);
    await expect(page.getByTestId('kpi-long-term-mastered')).toBeVisible();
    await page.getByRole('radio', { name: 'Danh sách' }).click();
    await assertNoHorizontalOverflow(page);
    expect(await page.locator('main').innerText()).not.toMatch(FORBIDDEN_JARGON_RE);
    for (const loc of [
      page.getByTestId('notebook-filter-all'),
      page.getByTestId('notebook-filter-vocabulary'),
      page.getByTestId('kpi-long-term-mastered').locator('strong'),
      page.getByTestId('notebook-grammar-tag-btn').first().locator('span').first(),
    ]) {
      const ratio = await measureContrast(loc);
      expect(ratio, `Contrast fail (${theme}) on /student/on-tap`).toBeGreaterThanOrEqual(4.5);
    }

    await page.goto(`/student/de-thi?ho-so=${enrollment.id}&tab=history`);
    await expect(page.getByTestId('exams-attempt-history')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    expect(await page.locator('main').innerText()).not.toMatch(FORBIDDEN_JARGON_RE);
    for (const loc of [
      page.getByTestId('exams-history-filter-all'),
      page.getByTestId('exams-history-filter-submitted'),
    ]) {
      const ratio = await measureContrast(loc);
      expect(ratio, `Contrast fail (${theme}) on /student/de-thi history`).toBeGreaterThanOrEqual(
        4.5,
      );
    }

    await page.goto(`/student/tu-luyen?ho-so=${enrollment.id}&che-do=luyen-cau`);
    await expect(page).toHaveURL(new RegExp(`/student/luyen-cau\\?ho-so=${enrollment.id}`));
    await expect(page.getByTestId('sentence-drill-studio')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.getByTestId('sentence-personal-drill-open-btn').click();
    await assertNoHorizontalOverflow(page);
    for (const loc of [
      page.getByTestId('drill-mode-dictation'),
      page.getByTestId('drill-source-badge'),
      page.getByTestId('drill-focus-grammar-btn'),
    ]) {
      const ratio = await measureContrast(loc);
      expect(ratio, `Contrast fail (${theme}) on Sentence Drill Studio`).toBeGreaterThanOrEqual(
        4.5,
      );
    }

    await page.getByTestId('drill-focus-grammar-btn').click();
    const grammarSheet = page.getByTestId('grammar-guide-sheet');
    await expect(grammarSheet).toBeVisible();
    for (const loc of [
      grammarSheet.getByTestId('grammar-guide-save-btn'),
      grammarSheet
        .getByTestId('grammar-guide-pitfalls')
        .locator('span', { hasText: 'Sai:' })
        .first(),
      grammarSheet
        .getByTestId('grammar-guide-pitfalls')
        .locator('span', { hasText: 'Đúng:' })
        .first(),
    ]) {
      const ratio = await measureContrast(loc);
      expect(ratio, `Contrast fail (${theme}) on GrammarGuideSheet`).toBeGreaterThanOrEqual(4.5);
    }

    await page.goto(`/student/tu-luyen?ho-so=${enrollment.id}&phien=${readingSessionId}`);
    await expect(page.getByTestId('reading-paragraph-1')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page
      .getByTestId('reading-paragraph-1')
      .locator('[data-lookup-token="sustainable"]')
      .first()
      .click();
    const lookupPopover = page.getByTestId('word-lookup-popover');
    await expect(lookupPopover).toBeVisible();
    expect(
      await measureContrast(lookupPopover.getByTestId('word-lookup-save-btn')),
      `Contrast fail (${theme}) on WordLookupPopover save`,
    ).toBeGreaterThanOrEqual(4.5);

    // Mobile 390px: zero horizontal overflow + >= 44px touch targets
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto(`/student?ho-so=${enrollment.id}`);
    await expect(page.getByTestId('dashboard-in-progress-card')).toBeVisible();
    await expect(page.getByTestId('dashboard-activity-14d')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.goto(`/student/on-tap?ho-so=${enrollment.id}`);
    await expect(page.getByTestId('notebook-filter-pills')).toBeVisible();
    await page.getByRole('radio', { name: 'Danh sách' }).click();
    await assertNoHorizontalOverflow(page);
    await assertTouchTargetsAtLeast44(page, '[data-testid="notebook-filter-pills"] button');
    await assertTouchTargetsAtLeast44(page, '[data-testid="notebook-grammar-tag-btn"]');

    await page.goto(`/student/de-thi?ho-so=${enrollment.id}&tab=bank`);
    await expect(page.getByTestId('exam-card-skill-shortcuts')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await assertTouchTargetsAtLeast44(
      page,
      '[data-testid="exam-card-skill-shortcuts"] button, [data-testid="exam-card-skill-shortcuts"] a',
    );

    await page.goto(`/student/de-thi?ho-so=${enrollment.id}&tab=history`);
    await expect(page.getByTestId('exams-history-mobile-card')).toHaveCount(2);
    await assertNoHorizontalOverflow(page);
    await assertTouchTargetsAtLeast44(
      page,
      '[data-testid="exams-attempt-history"] button, [data-testid="exams-attempt-history"] a',
    );

    await page.goto(`/student/tu-luyen?ho-so=${enrollment.id}&phien=${readingSessionId}`);
    await expect(page.getByTestId('reading-paragraph-1')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await assertTouchTargetsAtLeast44(
      page,
      '[data-testid="reading-bilingual-toggle"] button, [data-testid="reading-accent-toggle"] button, [data-testid="reading-paragraph-audio-1"]',
    );

    await page.goto(`/student/tu-luyen?ho-so=${enrollment.id}&che-do=luyen-cau`);
    await expect(page).toHaveURL(new RegExp(`/student/luyen-cau\\?ho-so=${enrollment.id}`));
    await expect(page.getByTestId('sentence-drill-studio')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.getByTestId('sentence-personal-drill-open-btn').click();
    await page.getByTestId('drill-mode-order').click();
    await assertNoHorizontalOverflow(page);
    await assertTouchTargetsAtLeast44(
      page,
      '[data-testid="sentence-drill-mode-bar"] button, [data-testid="drill-focus-grammar-btn"], [data-testid="drill-order-chip"]',
    );

    await page.goto(`/student/lich-hoc/${lessonId}?ho-so=${enrollment.id}`);
    await expect(page.getByTestId('lesson-note-content')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    expect(pageErrors).toEqual([]);
  });
}
