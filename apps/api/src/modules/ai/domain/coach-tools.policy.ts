import { z } from 'zod';
import { ERROR_CATEGORIES, SKILLS, type Skill } from '../../learning/learning.public';

const COACH_CARD_CATEGORIES = [...ERROR_CATEGORIES, 'comprehension', 'coherence'] as const;

export const COACH_ENTITY_TYPES = [
  'exam_attempt',
  'exam_paper',
  'assignment',
  'lesson',
  'review_card',
  'roadmap_module',
] as const;
export type CoachEntityType = (typeof COACH_ENTITY_TYPES)[number];

export const COACH_TOOL_NAMES = [
  'generate_exam',
  'create_fsrs_cards',
  'start_adaptive_test',
] as const;
export type CoachToolName = (typeof COACH_TOOL_NAMES)[number];

const examTrackSchema = z.enum(['ielts', 'toeic', 'cefr', 'general']);
const cefrLevelSchema = z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
const skillSchema = z.enum(SKILLS);

export const generateExamToolArgsSchema = z
  .object({
    exam_track: examTrackSchema.default('ielts'),
    cefr_level: cefrLevelSchema.default('B1'),
    focus_skills: z.array(skillSchema).min(1).max(4).default(['reading', 'writing']),
    question_count: z.coerce.number().int().min(4).max(20).optional(),
    topic_hint: z.string().trim().max(120).optional(),
    generation_mode: z.enum(['retrieval_first', 'retrieval_only', 'generate_only']).optional(),
  })
  .strict();

export const createFsrsCardsToolArgsSchema = z
  .object({
    cards: z
      .array(
        z
          .object({
            prompt_front: z.string().trim().min(1).max(500),
            answer_back: z.string().trim().min(1).max(1000),
            example_sentence: z.string().trim().max(500).nullable().optional(),
            skill: skillSchema.default('reading'),
            category: z.enum(COACH_CARD_CATEGORIES).default('vocabulary'),
          })
          .strict(),
      )
      .min(1)
      .max(5),
  })
  .strict();

export const startAdaptiveTestToolArgsSchema = z
  .object({
    exam_track: examTrackSchema.default('ielts'),
    focus_skills: z
      .array(z.enum(['listening', 'reading']))
      .min(1)
      .max(2)
      .default(['listening', 'reading']),
  })
  .strict();

export const coachToolCallSchema = z.discriminatedUnion('name', [
  z.object({ name: z.literal('generate_exam'), args: generateExamToolArgsSchema }).strict(),
  z.object({ name: z.literal('create_fsrs_cards'), args: createFsrsCardsToolArgsSchema }).strict(),
  z
    .object({ name: z.literal('start_adaptive_test'), args: startAdaptiveTestToolArgsSchema })
    .strict(),
]);
export type CoachToolCall = z.infer<typeof coachToolCallSchema>;

export const coachToolResultOutputSchema = z
  .object({
    tool_name: z.enum(COACH_TOOL_NAMES),
    status: z.enum(['ok', 'error']),
    title: z.string(),
    summary: z.string(),
    action_label: z.string().nullable().optional(),
    action_to: z.string().nullable().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
export type CoachToolResult = z.infer<typeof coachToolResultOutputSchema>;

export const SENTINEL_THOUGHT = '<<<THOUGHT>>>';
export const SENTINEL_ANSWER = '<<<ANSWER>>>';
export const SENTINEL_META = '<<<META_JSON>>>';
const ALL_MARKERS = [SENTINEL_THOUGHT, SENTINEL_ANSWER, SENTINEL_META] as const;
const MAX_MARKER_LEN = Math.max(...ALL_MARKERS.map((m) => m.length));

export type CoachSentinelParseEvent =
  { type: 'thought'; text: string } | { type: 'delta'; text: string };

type ParserSection = 'init' | 'thought' | 'answer' | 'meta';

function longestMarkerPrefixSuffix(text: string): number {
  const maxCheck = Math.min(text.length, MAX_MARKER_LEN - 1);
  for (let len = maxCheck; len >= 1; len -= 1) {
    const suffix = text.slice(text.length - len);
    if (ALL_MARKERS.some((marker) => marker.startsWith(suffix))) {
      return len;
    }
  }
  return 0;
}

function findEarliestMarker(
  text: string,
): { marker: (typeof ALL_MARKERS)[number]; index: number } | null {
  let best: { marker: (typeof ALL_MARKERS)[number]; index: number } | null = null;
  for (const marker of ALL_MARKERS) {
    const idx = text.indexOf(marker);
    if (idx !== -1 && (best === null || idx < best.index)) {
      best = { marker, index: idx };
    }
  }
  return best;
}

export interface CoachSentinelStreamParser {
  push(chunk: string): CoachSentinelParseEvent[];
  flush(): {
    events: CoachSentinelParseEvent[];
    thoughtSummary: string;
    answer: string;
    metaJson: Record<string, unknown> | null;
  };
}

export function createCoachSentinelStreamParser(): CoachSentinelStreamParser {
  let section: ParserSection = 'init';
  let buffer = '';
  let thoughtAcc = '';
  let answerAcc = '';
  let metaAcc = '';

  const emitToSection = (text: string, out: CoachSentinelParseEvent[]) => {
    if (!text) return;
    if (section === 'thought') {
      thoughtAcc += text;
      out.push({ type: 'thought', text });
    } else if (section === 'answer') {
      answerAcc += text;
      out.push({ type: 'delta', text });
    } else if (section === 'meta') {
      metaAcc += text;
    }
  };

  const drainBuffer = (isFinal: boolean, out: CoachSentinelParseEvent[]) => {
    for (;;) {
      const hit = findEarliestMarker(buffer);
      if (hit) {
        const before = buffer.slice(0, hit.index);
        if (before) {
          if (section === 'init') {
            // Plain text before first marker treated as answer if non-whitespace
            if (before.trim().length > 0) {
              section = 'answer';
              emitToSection(before, out);
            }
          } else {
            emitToSection(before, out);
          }
        }
        buffer = buffer.slice(hit.index + hit.marker.length);
        if (hit.marker === SENTINEL_THOUGHT) section = 'thought';
        else if (hit.marker === SENTINEL_ANSWER) section = 'answer';
        else section = 'meta';
        continue;
      }

      if (isFinal) {
        if (buffer.length > 0) {
          if (section === 'init') {
            section = 'answer';
          }
          emitToSection(buffer, out);
          buffer = '';
        }
        break;
      }

      const keepLen = longestMarkerPrefixSuffix(buffer);
      if (section === 'init') {
        // Wait until either we have enough chars to know no sentinel starts here, or buffer doesn't start with '<'
        const trimmedStart = buffer.trimStart();
        if (trimmedStart.length === 0) break;
        if (
          ALL_MARKERS.some((m) => m.startsWith(trimmedStart)) &&
          trimmedStart.length < MAX_MARKER_LEN
        ) {
          break;
        }
        section = 'answer';
      }

      const safeEmitLen = buffer.length - keepLen;
      if (safeEmitLen <= 0) break;
      const safePart = buffer.slice(0, safeEmitLen);
      buffer = buffer.slice(safeEmitLen);
      emitToSection(safePart, out);
      break;
    }
  };

  return {
    push(chunk: string): CoachSentinelParseEvent[] {
      if (!chunk) return [];
      buffer += chunk;
      const out: CoachSentinelParseEvent[] = [];
      drainBuffer(false, out);
      return out;
    },
    flush() {
      const out: CoachSentinelParseEvent[] = [];
      drainBuffer(true, out);
      let metaJson: Record<string, unknown> | null = null;
      const trimmedMeta = metaAcc.trim();
      if (trimmedMeta) {
        const jsonStart = trimmedMeta.indexOf('{');
        const jsonEnd = trimmedMeta.lastIndexOf('}');
        if (jsonStart !== -1 && jsonEnd > jsonStart) {
          try {
            const parsed = JSON.parse(trimmedMeta.slice(jsonStart, jsonEnd + 1)) as unknown;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              metaJson = parsed as Record<string, unknown>;
            }
          } catch {
            metaJson = null;
          }
        }
      }
      return {
        events: out,
        thoughtSummary: thoughtAcc.trim(),
        answer: answerAcc.trim(),
        metaJson,
      };
    },
  };
}

function normalizeVietnameseText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase();
}

function extractTrack(norm: string): 'ielts' | 'toeic' | 'cefr' | 'general' {
  if (/\bielts\b/.test(norm)) return 'ielts';
  if (/\btoeic\b/.test(norm)) return 'toeic';
  if (/\bcefr\b/.test(norm)) return 'cefr';
  return 'ielts';
}

function extractCefr(raw: string): 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' {
  const match = /\b(A1|A2|B1|B2|C1|C2)\b/i.exec(raw);
  return (match?.[1]?.toUpperCase() as 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2') ?? 'B1';
}

function extractSkills(norm: string): Skill[] {
  const found: Skill[] = [];
  if (/(nghe|listening)/.test(norm)) found.push('listening');
  if (/(doc|reading)/.test(norm)) found.push('reading');
  if (/(viet|writing)/.test(norm)) found.push('writing');
  if (/(noi|speaking)/.test(norm)) found.push('speaking');
  return found.length > 0 ? found : ['reading', 'writing'];
}

export function detectLikelyToolIntent(question: string): CoachToolCall | null {
  const clean = question.trim();
  if (!clean) return null;
  const norm = normalizeVietnameseText(clean);

  // 1. Adaptive CAT test intent
  if (
    /(thi thich ung|kiem tra thich ung|test cat|kiem tra cat|adaptive test|do trinh do thich ung|bai thi cat)/.test(
      norm,
    )
  ) {
    const skills = extractSkills(norm).filter(
      (s): s is 'listening' | 'reading' => s === 'listening' || s === 'reading',
    );
    return {
      name: 'start_adaptive_test',
      args: {
        exam_track: extractTrack(norm),
        focus_skills: skills.length > 0 ? skills : ['listening', 'reading'],
      },
    };
  }

  // 2. Create FSRS cards intent
  if (
    /(tao the fsrs|them the fsrs|luu vao so tu|them vao so tu|tao flashcard|tao the on tap|create flashcard|save to deck)/.test(
      norm,
    )
  ) {
    const cards: Array<{
      prompt_front: string;
      answer_back: string;
      example_sentence?: string | null;
      skill: Skill;
      category:
        'vocabulary' | 'grammar' | 'pronunciation' | 'fluency' | 'comprehension' | 'coherence';
    }> = [];

    // Try extracting quoted pair: "term" - meaning  or  "term": meaning
    const pairPattern = /["“]([^"”]{1,120})["”]\s*(?:[-–—:]|nghia la)\s*([^;\n.]{2,200})/gi;
    let m: RegExpExecArray | null;
    while ((m = pairPattern.exec(clean)) !== null && cards.length < 5) {
      const front = m[1]?.trim();
      const back = m[2]?.trim();
      if (front && back) {
        cards.push({
          prompt_front: front,
          answer_back: back,
          skill: 'reading',
          category: 'vocabulary',
        });
      }
    }

    // Fallback: extract after colon `:` if no quotes matched
    if (cards.length === 0) {
      const colonIdx = clean.indexOf(':');
      const tail = colonIdx >= 0 ? clean.slice(colonIdx + 1).trim() : '';
      const dashParts = tail.split(/\s*[-–—]\s*/);
      if (dashParts.length >= 2 && dashParts[0] && dashParts[1]) {
        cards.push({
          prompt_front: dashParts[0]
            .replace(/^["“]|["”]$/g, '')
            .trim()
            .slice(0, 160),
          answer_back: dashParts.slice(1).join(' - ').trim().slice(0, 320),
          skill: 'reading',
          category: 'vocabulary',
        });
      }
    }

    if (cards.length > 0) {
      return {
        name: 'create_fsrs_cards',
        args: { cards },
      };
    }
  }

  // 3. Generate exam intent
  const hasExplicitExamCreation =
    /(tao 1 de|tao mot de|tao de thi|sinh de|lap de thi|generate exam|create.*exam|tao bai thi thu|tao bai kiem tra|tao de luyen)/.test(
      norm,
    );
  const hasGenericCreateWithExamKeyword =
    /(tao cho toi|tao giup|lap cho toi|lam cho toi)/.test(norm) &&
    (/(de thi|bai thi|thi thu|kiem tra|de luyen|de ielts|de toeic|de cefr|\bmock\b|\bexam\b|\btest\b)/.test(
      norm,
    ) ||
      /\b\d+\s*de\b/.test(norm));
  if (hasExplicitExamCreation || hasGenericCreateWithExamKeyword) {
    const countMatch = /\b([4-9]|1[0-9]|20)\s*(?:cau|questions?)\b/.exec(norm);
    const questionCount = countMatch?.[1] ? Number(countMatch[1]) : undefined;
    return {
      name: 'generate_exam',
      args: {
        exam_track: extractTrack(norm),
        cefr_level: extractCefr(clean),
        focus_skills: extractSkills(norm),
        ...(questionCount !== undefined ? { question_count: questionCount } : {}),
        generation_mode: 'retrieval_first',
      },
    };
  }

  return null;
}

const COACH_ERROR_MESSAGES_VI: Readonly<Record<string, string>> = {
  AI_DISABLED: 'Trợ lý AI hiện đang tạm tắt.',
  AI_CONSENT_REQUIRED:
    'Bạn đang tắt quyền đồng thuận AI cho hồ sơ học này. Hãy bật lại trong Quyền riêng tư AI.',
  AI_DAILY_LIMIT: 'Bạn đã dùng hết lượt AI hôm nay. Vui lòng quay lại vào ngày mai.',
  RATE_LIMITED: 'Bạn thao tác hơi nhanh. Hãy đợi một lát rồi thử lại nhé.',
  AI_PROVIDER_TIMEOUT: 'Alex phản hồi quá thời gian cho phép. Bạn hãy thử gửi lại.',
  AI_PROVIDER_ERROR: 'Alex tạm thời gặp sự cố kết nối. Bạn hãy thử lại sau ít phút.',
  AI_INVALID_OUTPUT: 'Alex chưa thể tạo câu trả lời phù hợp lúc này. Bạn hãy thử hỏi lại.',
  NO_R2_EXAM_MATCH:
    'Kho đề chuẩn hóa hiện chưa có câu hỏi khớp yêu cầu. Hãy thử thay đổi kỹ năng hoặc trình độ.',
  FIRST_PURCHASE_PAYMENT_REQUIRED:
    'Hãy hoàn tất thanh toán gói học đầu tiên để mở đầy đủ tính năng này.',
  ENROLLMENT_CLOSED: 'Hồ sơ học này đã kết thúc nên chưa thể thực hiện thao tác.',
  INVALID_STATE: 'Hồ sơ học hiện chưa ở trạng thái hoạt động để thực hiện thao tác này.',
  FORBIDDEN: 'Bạn chưa có quyền thực hiện thao tác này.',
  NOT_FOUND: 'Không tìm thấy dữ liệu liên quan cho yêu cầu của bạn.',
  VALIDATION_ERROR: 'Nội dung yêu cầu chưa hợp lệ. Bạn hãy kiểm tra lại nhé.',
};

const VIETNAMESE_CHAR_RE = /[àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ]/i;

export function formatCoachErrorMessage(
  code: string,
  rawMessage?: string | null,
  fallback = 'Alex tạm thời gặp sự cố kết nối. Bạn hãy thử lại sau ít phút.',
): string {
  const mapped = COACH_ERROR_MESSAGES_VI[code];
  if (mapped) return mapped;
  const trimmed = (rawMessage ?? '').trim();
  if (trimmed && trimmed !== code && VIETNAMESE_CHAR_RE.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}
