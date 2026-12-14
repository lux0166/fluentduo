import { ApiError, request } from '@/api';
import type { Input, Output } from '@/api';
import type { Skill } from '@/assessment-data';

export interface DictionaryMeaning {
  pos: string;
  definition_vi: string;
  example_en: string;
  example_vi: string;
}

export interface DictionaryCollocation {
  phrase: string;
  meaning_vi: string;
}

export interface DictionaryAudioHint {
  us: string;
  uk: string;
}

export type DictionarySource = 'lexicon' | 'ai_live' | 'fallback';

export interface DictionaryEntry {
  word: string;
  normalized: string;
  ipa: string;
  audio_hint: DictionaryAudioHint;
  pos: string;
  primary_meaning_vi: string;
  meanings: DictionaryMeaning[];
  collocations: DictionaryCollocation[];
  word_family: string[];
  vietnamese_pitfall?: string | null;
  source: DictionarySource;
}

export type SpeechAccent = 'US' | 'UK';

export interface ClickableTextToken {
  type: 'word' | 'text';
  value: string;
  start: number;
  end: number;
  normalized?: string;
}

type CreateReviewCardBody = Input<'/api/v1/ai-practice/review-cards', 'post'>;
type CreateReviewCardResponse = Output<'/api/v1/ai-practice/review-cards', 'post', 201>;

const MAX_CACHE_ENTRIES = 100;
const lookupCache = new Map<string, DictionaryEntry>();

const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'st',
  'vs',
  'etc',
  'eg',
  'ie',
  'fig',
  'no',
  'u.s',
  'u.k',
  'e.g',
  'i.e',
]);

interface LocalLexiconSeed {
  ipa: string;
  pos: string;
  primary_meaning_vi: string;
  meanings: DictionaryMeaning[];
  collocations: DictionaryCollocation[];
  word_family: string[];
  vietnamese_pitfall?: string | null;
}

const LOCAL_FALLBACK_LEXICON: Readonly<Record<string, LocalLexiconSeed>> = {
  resilient: {
    ipa: '/rɪˈzɪl.jənt/',
    pos: 'adj',
    primary_meaning_vi: 'kiên cường, phục hồi nhanh sau khó khăn',
    meanings: [
      {
        pos: 'adj',
        definition_vi: 'có khả năng phục hồi nhanh trước áp lực hoặc thay đổi',
        example_en: 'Small businesses stayed resilient despite rising costs.',
        example_vi: 'Các doanh nghiệp nhỏ vẫn trụ vững dù chi phí tăng cao.',
      },
    ],
    collocations: [
      { phrase: 'economically resilient', meaning_vi: 'vững vàng về kinh tế' },
      { phrase: 'resilient team', meaning_vi: 'đội ngũ giàu sức bật' },
    ],
    word_family: ['resilience', 'resiliently'],
    vietnamese_pitfall:
      'Tránh nhầm với "resistant" (chống lại, không chịu tác động); "resilient" nhấn mạnh khả năng phục hồi.',
  },
  fluctuate: {
    ipa: '/ˈflʌk.tʃu.eɪt/',
    pos: 'verb',
    primary_meaning_vi: 'dao động, tăng giảm thất thường',
    meanings: [
      {
        pos: 'verb',
        definition_vi: 'thay đổi lên xuống liên tục trong một khoảng thời gian',
        example_en: 'Fuel prices fluctuate widely throughout the year.',
        example_vi: 'Giá nhiên liệu dao động mạnh trong suốt năm.',
      },
    ],
    collocations: [
      { phrase: 'fluctuate sharply', meaning_vi: 'dao động mạnh' },
      { phrase: 'fluctuate between X and Y', meaning_vi: 'dao động giữa X và Y' },
    ],
    word_family: ['fluctuation', 'fluctuating'],
    vietnamese_pitfall:
      'Không viết "fluctuate up and down" vì bản thân "fluctuate" đã mang nghĩa lên xuống.',
  },
  'take off': {
    ipa: '/teɪk ɒf/',
    pos: 'phrasal verb',
    primary_meaning_vi: 'cất cánh; phát triển nhanh; cởi (áo, giày)',
    meanings: [
      {
        pos: 'phrasal verb',
        definition_vi: 'bắt đầu tăng trưởng hoặc thành công nhanh chóng',
        example_en: 'Her online English course really took off last year.',
        example_vi: 'Khóa học tiếng Anh trực tuyến của cô ấy phát triển rất nhanh năm ngoái.',
      },
      {
        pos: 'phrasal verb',
        definition_vi: 'rời mặt đất (máy bay cất cánh)',
        example_en: 'The flight will take off in twenty minutes.',
        example_vi: 'Chuyến bay sẽ cất cánh sau 20 phút nữa.',
      },
    ],
    collocations: [
      { phrase: 'take off a jacket', meaning_vi: 'cởi áo khoác' },
      { phrase: 'sales take off', meaning_vi: 'doanh số tăng vọt' },
    ],
    word_family: ['takeoff'],
    vietnamese_pitfall:
      'Khi dùng với đại từ ("it", "them"), đặt đại từ ở giữa: "take it off", không viết "take off it".',
  },
  affect: {
    ipa: '/əˈfekt/',
    pos: 'verb',
    primary_meaning_vi: 'ảnh hưởng đến, tác động đến',
    meanings: [
      {
        pos: 'verb',
        definition_vi: 'gây ra thay đổi hoặc tác động lên ai đó/điều gì đó',
        example_en: 'Lack of sleep can directly affect your focus.',
        example_vi: 'Thiếu ngủ có thể ảnh hưởng trực tiếp tới sự tập trung của bạn.',
      },
    ],
    collocations: [
      { phrase: 'directly affect', meaning_vi: 'ảnh hưởng trực tiếp' },
      { phrase: 'adversely affect', meaning_vi: 'tác động bất lợi' },
    ],
    word_family: ['effect', 'effective', 'affected'],
    vietnamese_pitfall:
      'Người Việt hay viết "affect to something"; đúng là "affect something" (không cần giới từ "to").',
  },
  effect: {
    ipa: '/ɪˈfekt/',
    pos: 'noun',
    primary_meaning_vi: 'tác động, hiệu quả, kết quả',
    meanings: [
      {
        pos: 'noun',
        definition_vi: 'kết quả hoặc sự thay đổi do một nguyên nhân tạo ra',
        example_en: 'Daily reading has a positive effect on vocabulary.',
        example_vi: 'Đọc mỗi ngày mang lại tác động tích cực cho vốn từ vựng.',
      },
    ],
    collocations: [
      { phrase: 'have an effect on', meaning_vi: 'có tác động lên' },
      { phrase: 'side effect', meaning_vi: 'tác dụng phụ' },
    ],
    word_family: ['affect', 'effective', 'effectively'],
    vietnamese_pitfall:
      'Thường dùng với động từ "have" và giới từ "on": "have an effect on", không nhầm với động từ "affect".',
  },
  collaborate: {
    ipa: '/kəˈlæb.ə.reɪt/',
    pos: 'verb',
    primary_meaning_vi: 'hợp tác, cộng tác cùng nhau',
    meanings: [
      {
        pos: 'verb',
        definition_vi: 'làm việc chung với người hoặc nhóm khác để hoàn thành mục tiêu',
        example_en: 'Our product team collaborates closely with engineers.',
        example_vi: 'Nhóm sản phẩm của chúng tôi phối hợp chặt chẽ với đội kỹ sư.',
      },
    ],
    collocations: [
      { phrase: 'collaborate closely with', meaning_vi: 'hợp tác chặt chẽ với' },
      { phrase: 'collaborate on a project', meaning_vi: 'cùng làm một dự án' },
    ],
    word_family: ['collaboration', 'collaborative', 'collaborator'],
    vietnamese_pitfall:
      'Dùng giới từ "with" trước người và "on" trước công việc: "collaborate with her on the report".',
  },
  sustainable: {
    ipa: '/səˈsteɪ.nə.bəl/',
    pos: 'adj',
    primary_meaning_vi: 'bền vững, duy trì được lâu dài',
    meanings: [
      {
        pos: 'adj',
        definition_vi: 'có thể duy trì lâu dài mà không gây cạn kiệt nguồn lực',
        example_en: 'Cities are investing in sustainable public transport.',
        example_vi: 'Các thành phố đang đầu tư vào giao thông công cộng bền vững.',
      },
    ],
    collocations: [
      { phrase: 'sustainable growth', meaning_vi: 'tăng trưởng bền vững' },
      { phrase: 'sustainable habit', meaning_vi: 'thói quen duy trì bền bỉ' },
    ],
    word_family: ['sustain', 'sustainability', 'sustainably'],
    vietnamese_pitfall: 'Trọng âm rơi vào âm tiết thứ hai /səˈsteɪ/, tránh đọc nhấn âm đầu.',
  },
  'look forward to': {
    ipa: '/lʊk ˈfɔː.wəd tuː/',
    pos: 'phrasal verb',
    primary_meaning_vi: 'mong đợi, háo hức chờ đợi',
    meanings: [
      {
        pos: 'phrasal verb',
        definition_vi: 'mong chờ một sự kiện hoặc cơ hội sắp tới với tâm thế tích cực',
        example_en: 'I look forward to hearing your feedback.',
        example_vi: 'Tôi rất mong nhận được phản hồi từ bạn.',
      },
    ],
    collocations: [
      { phrase: 'look forward to meeting', meaning_vi: 'mong được gặp' },
      { phrase: 'look forward to hearing from you', meaning_vi: 'mong sớm nhận hồi âm' },
    ],
    word_family: ['looking forward to'],
    vietnamese_pitfall:
      'Sau "look forward to" phải dùng danh từ hoặc V-ing ("to hearing"), không dùng động từ nguyên mẫu ("to hear").',
  },
};

export function normalizeLookupTerm(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^["'“”‘’()[\]{},.!?;:]+|["'“”‘’()[\]{},.!?;:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 80);
}

export function isEnglishLookupQuery(raw: string): boolean {
  const term = normalizeLookupTerm(raw);
  if (term.length < 2 || term.length > 60) return false;
  if (!/^[A-Za-z][A-Za-z\s'-]*[A-Za-z]$/.test(term)) return false;
  const words = term.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 4) return false;
  const letterCount = term.replace(/[^A-Za-z]/g, '').length;
  return letterCount >= 2;
}

function isSentenceBoundary(text: string, punctIdx: number): boolean {
  const ch = text[punctIdx];
  if (ch === '\n' || ch === '!' || ch === '?') return true;
  if (ch !== '.') return false;

  const prevChar = punctIdx > 0 ? text[punctIdx - 1] : '';
  const nextChar = punctIdx + 1 < text.length ? text[punctIdx + 1] : '';
  if (/\d/.test(prevChar ?? '') && /\d/.test(nextChar ?? '')) {
    return false;
  }

  const prefix = text.slice(Math.max(0, punctIdx - 8), punctIdx);
  const wordMatch = /([A-Za-z]+(?:\.[A-Za-z]+)*)$/.exec(prefix);
  if (wordMatch?.[1] && ABBREVIATIONS.has(wordMatch[1].toLowerCase())) {
    return false;
  }

  if (nextChar && !/[\s"'”’)\]]/.test(nextChar)) {
    return false;
  }
  return true;
}

export function extractSentenceAroundWord(
  text: string,
  wordStartIndex: number,
  wordLength = 1,
): string {
  if (!text) return '';
  const clampedStart = Math.max(0, Math.min(text.length - 1, wordStartIndex));
  const clampedEnd = Math.max(clampedStart, Math.min(text.length, clampedStart + wordLength));

  let start = 0;
  for (let i = clampedStart - 1; i >= 0; i -= 1) {
    if (isSentenceBoundary(text, i)) {
      start = i + 1;
      break;
    }
  }

  let end = text.length;
  for (let i = clampedEnd; i < text.length; i += 1) {
    if (isSentenceBoundary(text, i)) {
      end = text[i] === '\n' ? i : i + 1;
      while (end < text.length && /["'”’)\]]/.test(text[end] ?? '')) {
        end += 1;
      }
      break;
    }
  }

  const rawSentence = text
    .slice(start, end)
    .replace(/\s+/g, ' ')
    .replace(/^["'“‘(\[\s-]+/, (m) => (m.includes('"') || m.includes('“') ? m.trimStart() : ''))
    .trim();

  if (rawSentence.length <= 500) {
    return rawSentence;
  }

  const relativeWordOffset = Math.max(0, clampedStart - start);
  const windowStart = Math.max(0, relativeWordOffset - 200);
  const windowEnd = Math.min(rawSentence.length, windowStart + 497);
  const prefix = windowStart > 0 ? '…' : '';
  const suffix = windowEnd < rawSentence.length ? '…' : '';
  return `${prefix}${rawSentence.slice(windowStart, windowEnd).trim()}${suffix}`.slice(0, 500);
}

const ENGLISH_WORD_TOKEN_RE = /(?<![\p{L}])[A-Za-z]{2,}(?:['’-][A-Za-z]+)*(?![\p{L}])/gu;

export function tokenizeClickableText(text: string): ClickableTextToken[] {
  if (!text) return [];
  const tokens: ClickableTextToken[] = [];
  let lastIndex = 0;
  ENGLISH_WORD_TOKEN_RE.lastIndex = 0;

  let match: RegExpExecArray | null = ENGLISH_WORD_TOKEN_RE.exec(text);
  while (match !== null) {
    const start = match.index;
    const value = match[0];
    const end = start + value.length;

    if (start > lastIndex) {
      tokens.push({
        type: 'text',
        value: text.slice(lastIndex, start),
        start: lastIndex,
        end: start,
      });
    }

    tokens.push({
      type: 'word',
      value,
      start,
      end,
      normalized: normalizeLookupTerm(value).toLowerCase(),
    });

    lastIndex = end;
    match = ENGLISH_WORD_TOKEN_RE.exec(text);
  }

  if (lastIndex < text.length) {
    tokens.push({
      type: 'text',
      value: text.slice(lastIndex),
      start: lastIndex,
      end: text.length,
    });
  }

  return tokens;
}

export function buildLocalFallbackEntry(rawWord: string): DictionaryEntry {
  const clean = normalizeLookupTerm(rawWord) || rawWord.trim();
  const normalized = clean.toLowerCase();
  const seeded = LOCAL_FALLBACK_LEXICON[normalized];
  if (seeded) {
    return {
      word: clean,
      normalized,
      ipa: seeded.ipa,
      audio_hint: { us: clean, uk: clean },
      pos: seeded.pos,
      primary_meaning_vi: seeded.primary_meaning_vi,
      meanings: seeded.meanings,
      collocations: seeded.collocations,
      word_family: seeded.word_family,
      vietnamese_pitfall: seeded.vietnamese_pitfall ?? null,
      source: 'fallback',
    };
  }

  const stemGuess = normalized.replace(/(?:ing|ed|es|s|ly)$/i, '');
  const wordFamily =
    stemGuess.length >= 3 && stemGuess !== normalized ? [stemGuess, normalized] : [normalized];

  return {
    word: clean,
    normalized,
    ipa: '',
    audio_hint: { us: clean, uk: clean },
    pos: 'term',
    primary_meaning_vi: `Chưa có định nghĩa sẵn cho "${clean}". Bạn vẫn có thể nghe phát âm và lưu kèm câu ngữ cảnh vào sổ từ.`,
    meanings: [],
    collocations: [],
    word_family: wordFamily,
    vietnamese_pitfall: null,
    source: 'fallback',
  };
}

function cacheEntry(key: string, entry: DictionaryEntry): void {
  lookupCache.delete(key);
  lookupCache.set(key, entry);
  if (lookupCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = lookupCache.keys().next().value;
    if (oldestKey) lookupCache.delete(oldestKey);
  }
}

export function clearDictionaryCache(): void {
  lookupCache.clear();
}

export async function lookupDictionaryWord(
  rawWord: string,
  signal?: AbortSignal,
): Promise<DictionaryEntry> {
  const clean = normalizeLookupTerm(rawWord);
  if (!clean) {
    return buildLocalFallbackEntry(rawWord);
  }
  const cacheKey = clean.toLowerCase();
  const cached = lookupCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  try {
    const res = await request<DictionaryEntry>(
      `/ai-practice/dictionary?word=${encodeURIComponent(clean)}`,
      signal ? { signal } : {},
    );
    if (res && typeof res.word === 'string' && typeof res.primary_meaning_vi === 'string') {
      cacheEntry(cacheKey, res);
      return res;
    }
    return buildLocalFallbackEntry(clean);
  } catch (caught) {
    if (signal?.aborted || (caught instanceof DOMException && caught.name === 'AbortError')) {
      throw caught;
    }
    if (caught instanceof ApiError && caught.status === 401) {
      throw caught;
    }
    return buildLocalFallbackEntry(clean);
  }
}

export function speakWordWithAccent(text: string, accent: SpeechAccent = 'US'): boolean {
  const clean = text.trim();
  if (!clean || typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(clean);
    const targetLang = accent === 'UK' ? 'en-GB' : 'en-US';
    utterance.lang = targetLang;
    utterance.rate = 0.92;

    const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    const exactVoice = voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase());
    const regionVoice =
      exactVoice ??
      voices.find((v) =>
        accent === 'UK'
          ? v.lang.toLowerCase().startsWith('en-gb')
          : v.lang.toLowerCase().startsWith('en-us'),
      ) ??
      voices.find((v) => v.lang.toLowerCase().startsWith('en'));
    if (regionVoice) {
      utterance.voice = regionVoice;
    }
    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export function buildReviewCardPayloadFromDictionary(input: {
  enrollmentId: string;
  entry: DictionaryEntry;
  exampleSentence?: string | null | undefined;
  skill?: Skill | undefined;
  sourceLabel?: string | undefined;
}): CreateReviewCardBody {
  const frontParts = [input.entry.word.trim()];
  if (input.entry.ipa.trim()) {
    frontParts.push(input.entry.ipa.trim());
  }
  const promptFront = frontParts.join(' ').slice(0, 500);

  const meaningLines: string[] = [];
  const posPrefix = input.entry.pos && input.entry.pos !== 'term' ? `(${input.entry.pos}) ` : '';
  meaningLines.push(`${posPrefix}${input.entry.primary_meaning_vi.trim()}`);

  const topCollocation = input.entry.collocations[0];
  if (topCollocation?.phrase) {
    meaningLines.push(`Cụm hay gặp: ${topCollocation.phrase} (${topCollocation.meaning_vi})`);
  }
  if (input.entry.vietnamese_pitfall?.trim()) {
    meaningLines.push(`Lưu ý: ${input.entry.vietnamese_pitfall.trim()}`);
  }
  if (input.sourceLabel?.trim()) {
    meaningLines.push(`Nguồn: ${input.sourceLabel.trim()}`);
  }

  const answerBack = meaningLines.join('\n').slice(0, 1000);
  const rawExample =
    input.exampleSentence?.trim() || input.entry.meanings[0]?.example_en?.trim() || '';
  const exampleSentence = rawExample ? rawExample.slice(0, 500) : undefined;

  return {
    enrollment_id: input.enrollmentId,
    skill: input.skill ?? 'reading',
    category: 'vocabulary',
    prompt_front: promptFront,
    answer_back: answerBack,
    ...(exampleSentence ? { example_sentence: exampleSentence } : {}),
  };
}

export async function saveWordToReviewDeck(input: {
  enrollmentId: string;
  entry: DictionaryEntry;
  exampleSentence?: string | null | undefined;
  skill?: Skill | undefined;
  sourceLabel?: string | undefined;
}): Promise<CreateReviewCardResponse> {
  const body = buildReviewCardPayloadFromDictionary(input);
  const key =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return request<CreateReviewCardResponse>('/ai-practice/review-cards', {
    method: 'POST',
    body,
    key,
  });
}
