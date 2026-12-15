import type { Skill } from '../../learning/learning.public';
import type {
  PracticeErrorCategory,
  ReviewCardSourceType,
  SentenceDrillItemView,
} from '../ai-practice.dto';
import { scrubSensitiveText } from './context-sanitizer';
import { normalizeWhitespace } from './output-validator';

export interface SentenceDrillLessonErrorSource {
  id: string;
  category: string;
  learner_expression: string;
  corrected_expression: string;
  explanation: string;
  lesson_date?: string | null;
}

export interface SentenceDrillReviewCardSource {
  id: string;
  source_type: ReviewCardSourceType;
  skill: Skill;
  category: PracticeErrorCategory;
  prompt_front: string;
  answer_back: string;
  example_sentence: string | null;
}

export interface SentenceDrillGoalSource {
  id: string;
  skill: Skill;
  objective: string;
  sequence_no: number;
}

export interface BuildSentenceDrillsInput {
  enrollmentId: string;
  lessonErrors: readonly SentenceDrillLessonErrorSource[];
  reviewCards: readonly SentenceDrillReviewCardSource[];
  goals: readonly SentenceDrillGoalSource[];
  cefrLevel?: string | null;
  limit?: number;
}

const VIETNAMESE_DIACRITIC_REGEX =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ]/;

export function tokenizeSentenceForDrill(sentence: string): string[] {
  const cleaned = normalizeWhitespace(scrubSensitiveText(sentence));
  if (!cleaned) return [];
  const rawParts = cleaned.split(/\s+/);
  const tokens: string[] = [];
  for (const part of rawParts) {
    const stripped = part
      .replace(/^["'“”‘’([{]+/, '')
      .replace(/["'“”‘’)\]}.,!?;:]+$/, '')
      .trim();
    if (stripped.length > 0) {
      tokens.push(stripped);
    }
  }
  return tokens;
}

export function isCleanEnglishDrillSentence(sentence: string | null | undefined): boolean {
  if (!sentence) return false;
  const cleaned = normalizeWhitespace(scrubSensitiveText(sentence));
  if (cleaned.length < 14 || cleaned.length > 220) return false;
  if (VIETNAMESE_DIACRITIC_REGEX.test(cleaned)) return false;
  const tokens = tokenizeSentenceForDrill(cleaned);
  if (tokens.length < 4 || tokens.length > 24) return false;
  const latinTokens = tokens.filter((t) => /[A-Za-z]/.test(t));
  return latinTokens.length / tokens.length >= 0.7;
}

function dedupeKey(english: string): string {
  return english
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanSentenceDisplay(raw: string): string {
  const cleaned = normalizeWhitespace(scrubSensitiveText(raw))
    .replace(/^["'“”]+/, '')
    .replace(/["'“”]+$/, '')
    .trim();
  if (!cleaned) return '';
  const withCap = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  return /[.!?]$/.test(withCap) ? withCap : `${withCap}.`;
}

function truncateText(text: string, maxLen: number): string {
  const cleaned = normalizeWhitespace(scrubSensitiveText(text));
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

export function inferDrillFocusTag(category: string, textHint: string): string {
  const lower = `${category} ${textHint}`.toLowerCase();
  if (/\b(a|an|the)\b|article|mạo từ/.test(lower)) return 'article';
  if (
    /preposition|giới từ|\b(in|on|at|for|to|of)\b/.test(lower) &&
    /giới từ|preposition|depend|impact|look forward/.test(lower)
  ) {
    return 'preposition';
  }
  if (/past|present perfect|tense|thì|yesterday|since|already/.test(lower)) return 'tense';
  if (/passive|bị động/.test(lower)) return 'passive';
  if (/conditional|nếu|would|if\b/.test(lower)) return 'conditional';
  if (/subject|chia động từ|số ít|số nhiều|agreement/.test(lower)) return 'subject_verb';
  if (
    category === 'vocabulary' ||
    category === 'grammar' ||
    category === 'pronunciation' ||
    category === 'fluency'
  ) {
    return category;
  }
  return 'grammar';
}

function formatLessonDateShort(dateKey: string | null | undefined): string {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return '';
  const [, month, day] = dateKey.split('-');
  return month && day ? ` · ${day}/${month}` : '';
}

const REVIEW_CARD_SOURCE_LABELS: Readonly<Record<ReviewCardSourceType, string>> = {
  lesson_error: 'Sổ tay · Lỗi buổi 1–1',
  lesson_takeaway: 'Sổ tay · Cụm từ buổi 1–1',
  teacher_pushed: 'Sổ tay · Giáo viên gửi',
  learner_saved: 'Sổ tay · Từ bạn đã lưu',
  exam_error: 'Sổ tay · Lỗi luyện đề',
  homework_error: 'Sổ tay · Lỗi bài tập',
  ai_practice_error: 'Sổ tay · Lỗi tự luyện',
};

function cleanPromptFrontForHint(promptFront: string): string {
  const cleaned = normalizeWhitespace(scrubSensitiveText(promptFront))
    .replace(/^Sửa lỗi buổi học\s*\([^)]*\)\s*:\s*/i, '')
    .replace(/^Khắc phục lỗi tự luyện\s*:\s*/i, '')
    .replace(/^Ghi nhớ\s*&\s*đặt câu với cụm từ\s*:\s*/i, '')
    .replace(/^["'“”]+|["'“”]+$/g, '')
    .trim();
  return truncateText(cleaned || promptFront, 90);
}

interface GoalTemplate {
  english: string;
  vietnamese: string;
  focus_tag: string;
}

const GOAL_DRILL_TEMPLATES: ReadonlyArray<{
  pattern: RegExp;
  templates: readonly GoalTemplate[];
}> = [
  {
    pattern: /ielts|task\s*2|essay|viết luận|argument|opinion/i,
    templates: [
      {
        english: 'Governments should allocate more funding to public parks and reliable transit.',
        vietnamese:
          'Chính phủ nên phân bổ thêm ngân sách cho công viên công cộng và giao thông đáng tin cậy.',
        focus_tag: 'vocabulary',
      },
      {
        english:
          'Although technology saves time, face-to-face communication remains indispensable.',
        vietnamese:
          'Dù công nghệ giúp tiết kiệm thời gian, giao tiếp trực tiếp vẫn không thể thiếu.',
        focus_tag: 'coherence',
      },
    ],
  },
  {
    pattern: /task\s*1|biểu đồ|chart|graph|trend|số liệu/i,
    templates: [
      {
        english:
          'Electricity consumption rose steadily before fluctuating slightly in the final quarter.',
        vietnamese: 'Mức tiêu thụ điện tăng đều trước khi dao động nhẹ trong quý cuối cùng.',
        focus_tag: 'tense',
      },
      {
        english: 'Renewable energy accounted for nearly thirty percent of total output last year.',
        vietnamese: 'Năng lượng tái tạo chiếm gần ba mươi phần trăm tổng sản lượng năm ngoái.',
        focus_tag: 'preposition',
      },
    ],
  },
  {
    pattern: /work|business|email|meeting|công sở|phỏng vấn|interview|presentation|thuyết trình/i,
    templates: [
      {
        english: 'I am writing to follow up on the project timeline we discussed on Tuesday.',
        vietnamese:
          'Tôi viết email này để trao đổi tiếp về tiến độ dự án mà chúng ta đã bàn hôm thứ Ba.',
        focus_tag: 'preposition',
      },
      {
        english: 'Please share the meeting agenda early so every stakeholder can prepare.',
        vietnamese: 'Vui lòng gửi sớm nội dung cuộc họp để các bên liên quan có thể chuẩn bị.',
        focus_tag: 'vocabulary',
      },
    ],
  },
  {
    pattern: /speaking|nói|pronunciation|phát âm|fluency|trôi chảy|part\s*[123]/i,
    templates: [
      {
        english: 'In my free time, I usually walk in the park to unwind after a long workday.',
        vietnamese:
          'Vào thời gian rảnh, tôi thường đi bộ trong công viên để thư giãn sau một ngày làm việc dài.',
        focus_tag: 'fluency',
      },
      {
        english: 'One memorable habit that helped my English is reviewing ten words every morning.',
        vietnamese: 'Một thói quen đáng nhớ giúp tiếng Anh của tôi tiến bộ là ôn mười từ mỗi sáng.',
        focus_tag: 'grammar',
      },
    ],
  },
  {
    pattern: /reading|đọc|listening|nghe|toeic/i,
    templates: [
      {
        english:
          'Skimming the opening sentence of each paragraph helps you spot the main idea quickly.',
        vietnamese: 'Đọc lướt câu mở đầu của mỗi đoạn giúp bạn nhận ra ý chính nhanh chóng.',
        focus_tag: 'grammar',
      },
      {
        english:
          'All passengers should check the departure board carefully before heading to the gate.',
        vietnamese:
          'Tất cả hành khách nên kiểm tra kỹ bảng giờ khởi hành trước khi ra cổng lên máy bay.',
        focus_tag: 'vocabulary',
      },
    ],
  },
];

interface StarterDrillTemplate {
  id: string;
  english: string;
  vietnamese: string;
  focus_tag: string;
  hint: string;
}

const STARTER_DRILLS_BY_CEFR: Readonly<
  Record<'A2' | 'B1' | 'B2', readonly StarterDrillTemplate[]>
> = {
  A2: [
    {
      id: 'starter-a2-1',
      english: 'I usually practice English for fifteen minutes before breakfast.',
      vietnamese: 'Tôi thường luyện tiếng Anh mười lăm phút trước bữa sáng.',
      focus_tag: 'tense',
      hint: 'Thì hiện tại đơn với trạng từ tần suất usually.',
    },
    {
      id: 'starter-a2-2',
      english: 'Could you please speak a little slower so I can take notes?',
      vietnamese: 'Bạn có thể nói chậm lại một chút để tôi ghi chú được không?',
      focus_tag: 'fluency',
      hint: 'Mẫu câu nhờ lịch sự với Could you please + V.',
    },
    {
      id: 'starter-a2-3',
      english: 'Yesterday we visited a quiet library near the city centre.',
      vietnamese: 'Hôm qua chúng tôi đã ghé một thư viện yên tĩnh gần trung tâm thành phố.',
      focus_tag: 'tense',
      hint: 'Thì quá khứ đơn với dấu hiệu thời gian yesterday.',
    },
    {
      id: 'starter-a2-4',
      english: 'She is looking forward to meeting her teacher this Friday.',
      vietnamese: 'Cô ấy rất mong được gặp giáo viên vào thứ Sáu này.',
      focus_tag: 'preposition',
      hint: 'Cấu trúc look forward to + V-ing.',
    },
    {
      id: 'starter-a2-5',
      english: 'Taking short notes during class helps me remember new phrases.',
      vietnamese: 'Ghi chú ngắn trong giờ học giúp tôi nhớ các cụm từ mới.',
      focus_tag: 'subject_verb',
      hint: 'Chủ ngữ V-ing đi với động từ chia số ít (helps).',
    },
    {
      id: 'starter-a2-6',
      english: 'Can I borrow your dictionary for a few minutes after class?',
      vietnamese: 'Mình mượn từ điển của bạn vài phút sau buổi học được không?',
      focus_tag: 'vocabulary',
      hint: 'Phân biệt borrow (mượn) với lend (cho mượn).',
    },
  ],
  B1: [
    {
      id: 'starter-b1-1',
      english: 'Consistent daily review has a direct impact on long-term vocabulary memory.',
      vietnamese: 'Ôn tập đều đặn mỗi ngày có tác động trực tiếp đến trí nhớ từ vựng dài hạn.',
      focus_tag: 'preposition',
      hint: 'Cụm chuẩn: have a direct impact on + N.',
    },
    {
      id: 'starter-b1-2',
      english: 'I look forward to hearing your feedback on my updated writing draft.',
      vietnamese: 'Tôi rất mong nhận được nhận xét của bạn về bản viết đã chỉnh sửa.',
      focus_tag: 'preposition',
      hint: 'Sau look forward to luôn dùng V-ing (hearing).',
    },
    {
      id: 'starter-b1-3',
      english: 'Could you remind me to submit the homework before six this evening?',
      vietnamese: 'Bạn nhắc tôi nộp bài tập trước sáu giờ tối nay được không?',
      focus_tag: 'vocabulary',
      hint: 'Dùng remind somebody to V thay vì remember me.',
    },
    {
      id: 'starter-b1-4',
      english: 'Although the schedule was tight, our team met the Friday deadline.',
      vietnamese: 'Mặc dù lịch trình gấp, nhóm chúng tôi vẫn kịp hạn chót thứ Sáu.',
      focus_tag: 'coherence',
      hint: 'Không dùng "but" trong cùng câu đã có "Although".',
    },
    {
      id: 'starter-b1-5',
      english: 'My teacher gave me useful advice on organizing my speaking answers.',
      vietnamese: 'Giáo viên đã cho tôi lời khuyên hữu ích về cách sắp xếp câu trả lời nói.',
      focus_tag: 'article',
      hint: 'Advice là danh từ không đếm được — không thêm a/an hay -s.',
    },
    {
      id: 'starter-b1-6',
      english: 'Don’t put off reviewing yesterday’s mistakes until the night before your test.',
      vietnamese: 'Đừng trì hoãn việc xem lại lỗi hôm qua đến tận đêm trước ngày thi.',
      focus_tag: 'vocabulary',
      hint: 'Phrasal verb put off + V-ing = trì hoãn làm gì.',
    },
  ],
  B2: [
    {
      id: 'starter-b2-1',
      english: 'Municipalities are upgrading public transit to mitigate peak-hour congestion.',
      vietnamese:
        'Các chính quyền đô thị đang nâng cấp giao thông công cộng để giảm ùn tắc giờ cao điểm.',
      focus_tag: 'vocabulary',
      hint: 'Collocation học thuật: upgrade transit + mitigate congestion.',
    },
    {
      id: 'starter-b2-2',
      english: 'Empirical studies underscore the value of active recall over passive rereading.',
      vietnamese:
        'Các nghiên cứu thực nghiệm nhấn mạnh giá trị của việc chủ động gợi nhớ hơn là đọc lại thụ động.',
      focus_tag: 'vocabulary',
      hint: 'Động từ học thuật underscore = nhấn mạnh tầm quan trọng.',
    },
    {
      id: 'starter-b2-3',
      english: 'Had we shared the agenda earlier, the team would have reached consensus faster.',
      vietnamese: 'Nếu chúng ta chia sẻ nội dung họp sớm hơn, cả nhóm đã đạt đồng thuận nhanh hơn.',
      focus_tag: 'conditional',
      hint: 'Đảo ngữ câu điều kiện loại 3: Had + S + V3, S + would have + V3.',
    },
    {
      id: 'starter-b2-4',
      english: 'Remote work has had a profound impact on how teams collaborate across time zones.',
      vietnamese:
        'Làm việc từ xa đã tạo tác động sâu rộng lên cách các nhóm phối hợp xuyên múi giờ.',
      focus_tag: 'tense',
      hint: 'Hiện tại hoàn thành "has had" diễn tả tác động kéo dài tới hiện tại.',
    },
    {
      id: 'starter-b2-5',
      english: 'Fuel prices fluctuated sharply throughout the year before stabilizing in December.',
      vietnamese:
        'Giá nhiên liệu dao động mạnh suốt cả năm trước khi ổn định lại vào tháng Mười Hai.',
      focus_tag: 'tense',
      hint: 'Fluctuate là nội động từ, không chia bị động.',
    },
    {
      id: 'starter-b2-6',
      english:
        'Although automation streamlines routine duties, creative problem-solving remains indispensable.',
      vietnamese:
        'Dù tự động hóa tinh gọn công việc lặp lại, kỹ năng giải quyết vấn đề sáng tạo vẫn không thể thiếu.',
      focus_tag: 'coherence',
      hint: 'Mệnh đề nhượng bộ với Although + cặp từ vựng công sở B2.',
    },
  ],
};

function resolveStarterCefrTier(cefrLevel: string | null | undefined): 'A2' | 'B1' | 'B2' {
  const upper = (cefrLevel ?? '').trim().toUpperCase();
  if (upper === 'A1' || upper === 'A2') return 'A2';
  if (upper === 'B2' || upper === 'C1' || upper === 'C2') return 'B2';
  return 'B1';
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasVietnameseDiacritics(text: string): boolean {
  return /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(text);
}

function extractSafeVietnameseCue(
  rawText: string,
  englishSentence: string,
  fallbackCue: string,
): string {
  let cleaned = normalizeWhitespace(scrubSensitiveText(rawText));
  if (!cleaned) return fallbackCue;

  const bareEnglish = normalizeWhitespace(englishSentence)
    .replace(/[.?!]+$/g, '')
    .trim();
  if (bareEnglish.length >= 4) {
    const exactRe = new RegExp(escapeRegExp(bareEnglish) + '[.?!]*', 'gi');
    cleaned = cleaned.replace(exactRe, ' ');
  }

  cleaned = normalizeWhitespace(cleaned)
    .replace(/^[\s\-–—:|,.;/]+/, '')
    .replace(/[\s\-–—:|]+$/, '')
    .trim();

  if (cleaned.startsWith('(') && cleaned.endsWith(')') && cleaned.length > 2) {
    const inner = cleaned.slice(1, -1).trim();
    if (!inner.includes('(') && !inner.includes(')')) {
      cleaned = inner;
    }
  }

  if (cleaned.length < 4) {
    return fallbackCue;
  }

  // Guard against near-duplicate English answers leaking when punctuation/case varied slightly
  const englishTokens = new Set(
    bareEnglish
      .toLowerCase()
      .split(/[^a-z0-9']+/)
      .filter((t) => t.length >= 2),
  );
  const cleanedTokens = cleaned
    .toLowerCase()
    .split(/[^a-z0-9']+/)
    .filter((t) => t.length >= 2);
  if (englishTokens.size >= 3 && cleanedTokens.length >= 3 && !hasVietnameseDiacritics(cleaned)) {
    const overlap = cleanedTokens.filter((t) => englishTokens.has(t)).length;
    if (overlap / englishTokens.size >= 0.7) {
      return fallbackCue;
    }
  }

  return truncateText(cleaned, 180);
}

export function buildSentenceDrills(input: BuildSentenceDrillsInput): SentenceDrillItemView[] {
  const targetLimit = Math.max(1, Math.min(12, Math.trunc(input.limit ?? 6)));
  const items: SentenceDrillItemView[] = [];
  const seen = new Set<string>();

  const tryPush = (candidate: SentenceDrillItemView): boolean => {
    if (items.length >= targetLimit) return false;
    const key = dedupeKey(candidate.english);
    if (!key || seen.has(key) || candidate.tokens.length < 3) return false;
    seen.add(key);
    items.push(candidate);
    return true;
  };

  // 1. Real recent 1-1 lesson errors (highest pedagogical priority)
  for (const err of input.lessonErrors) {
    if (items.length >= targetLimit) break;
    if (!isCleanEnglishDrillSentence(err.corrected_expression)) continue;
    const english = cleanSentenceDisplay(err.corrected_expression);
    const tokens = tokenizeSentenceForDrill(english);
    if (tokens.length < 4) continue;
    const vietnamese = extractSafeVietnameseCue(
      err.explanation,
      english,
      'Diễn đạt đúng từ phần sửa lỗi buổi học 1–1.',
    );
    const cleanWrong = truncateText(err.learner_expression, 80);
    tryPush({
      id: `lesson-error-${err.id}`,
      english,
      vietnamese,
      tokens,
      focus_tag: inferDrillFocusTag(err.category, `${err.corrected_expression} ${err.explanation}`),
      source_kind: 'lesson_error',
      source_label: `Lỗi buổi học 1–1${formatLessonDateShort(err.lesson_date)}`,
      hint: cleanWrong ? `Tránh nhầm: "${cleanWrong}"` : 'Gõ lại câu đã sửa từ buổi học 1–1.',
    });
  }

  // 2. Real review cards with clean English example_sentence
  for (const card of input.reviewCards) {
    if (items.length >= targetLimit) break;
    if (!isCleanEnglishDrillSentence(card.example_sentence)) continue;
    const english = cleanSentenceDisplay(card.example_sentence ?? '');
    const tokens = tokenizeSentenceForDrill(english);
    if (tokens.length < 4) continue;
    const fallbackHint = `Diễn đạt tự nhiên theo gợi ý từ sổ ôn tập (${cleanPromptFrontForHint(card.prompt_front)}).`;
    const vietnamese = extractSafeVietnameseCue(card.answer_back, english, fallbackHint);
    tryPush({
      id: `review-card-${card.id}`,
      english,
      vietnamese,
      tokens,
      focus_tag: inferDrillFocusTag(card.category, `${card.prompt_front} ${card.answer_back}`),
      source_kind: 'review_card',
      source_label: REVIEW_CARD_SOURCE_LABELS[card.source_type] ?? 'Sổ tay học tập',
      hint: `Từ khóa: ${cleanPromptFrontForHint(card.prompt_front)}`,
    });
  }

  // 3. Active learning plan goals -> real goal-aligned communicative drill sentences
  for (const goal of input.goals) {
    if (items.length >= targetLimit) break;
    const matchedGroup =
      GOAL_DRILL_TEMPLATES.find((group) => group.pattern.test(`${goal.skill} ${goal.objective}`)) ??
      GOAL_DRILL_TEMPLATES[GOAL_DRILL_TEMPLATES.length - 1];
    if (!matchedGroup) continue;
    for (let idx = 0; idx < matchedGroup.templates.length; idx += 1) {
      if (items.length >= targetLimit) break;
      const tpl = matchedGroup.templates[idx];
      if (!tpl) continue;
      const tokens = tokenizeSentenceForDrill(tpl.english);
      const added = tryPush({
        id: `goal-${goal.id}-${idx + 1}`,
        english: tpl.english,
        vietnamese: tpl.vietnamese,
        tokens,
        focus_tag: tpl.focus_tag,
        source_kind: 'goal',
        source_label: `Mục tiêu lộ trình #${goal.sequence_no}`,
        hint: truncateText(goal.objective, 110),
      });
      if (added) break;
    }
  }

  // 4. CEFR-calibrated starter fallback ONLY when student has fewer than 5 real items
  const realCount = items.length;
  const starterThreshold = Math.min(5, targetLimit);
  if (realCount < starterThreshold) {
    const tier = resolveStarterCefrTier(input.cefrLevel);
    const desiredTotal = Math.min(targetLimit, Math.max(starterThreshold, targetLimit));
    const starters = STARTER_DRILLS_BY_CEFR[tier];
    for (const tpl of starters) {
      if (items.length >= desiredTotal) break;
      tryPush({
        id: tpl.id,
        english: tpl.english,
        vietnamese: tpl.vietnamese,
        tokens: tokenizeSentenceForDrill(tpl.english),
        focus_tag: tpl.focus_tag,
        source_kind: 'starter',
        source_label: `Mẫu luyện chuẩn ${tier}`,
        hint: tpl.hint,
      });
    }
  }

  return items;
}
