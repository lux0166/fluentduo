import { AI_REQUEST_TIMEOUT_MS, ApiError, request } from '@/api';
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

export interface DictionaryConfusablePair {
  other_word: string;
  distinction_vi: string;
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
  confusable_pair?: DictionaryConfusablePair | null;
  source: DictionarySource;
}

export interface SelectionTranslationPhrase {
  phrase: string;
  meaning_vi: string;
}

export interface SelectionTranslationResult {
  source_text: string;
  translated_vi: string;
  key_phrases: SelectionTranslationPhrase[];
  grammar_note_vi: string | null;
  source: 'ai_live' | 'fallback';
}

export type SpeechAccent = 'US' | 'UK';

export interface ClickableTextToken {
  type: 'word' | 'text';
  value: string;
  start: number;
  end: number;
  normalized?: string;
}

export interface QuickConfusablePair {
  primary: string;
  other: string;
  label: string;
}

export const QUICK_CONFUSABLE_PAIRS: readonly QuickConfusablePair[] = [
  { primary: 'affect', other: 'effect', label: 'affect / effect' },
  { primary: 'borrow', other: 'lend', label: 'borrow / lend' },
  { primary: 'raise', other: 'rise', label: 'raise / rise' },
  { primary: 'advice', other: 'advise', label: 'advice / advise' },
] as const;

type CreateReviewCardBody = Input<'/api/v1/ai-practice/review-cards', 'post'>;
type CreateReviewCardResponse = Output<'/api/v1/ai-practice/review-cards', 'post', 201>;
type BatchDictionaryResponse = Output<'/api/v1/ai-practice/dictionary/batch', 'post'>;
type TranslateSelectionResponse = Output<
  '/api/v1/ai-practice/dictionary/translate-selection',
  'post'
>;

const MAX_CACHE_ENTRIES = 120;
const MAX_SELECTION_CACHE_ENTRIES = 40;
const MAX_BATCH_WORDS = 24;
const MAX_RECENT_LOOKUPS = 8;
const RECENT_LOOKUPS_STORAGE_KEY = 'fluentduo:recent-dictionary-lookups:v1';
const CUSTOM_DECKS_STORAGE_PREFIX = 'fluentduo:custom-vocab-decks:v1:';

const lookupCache = new Map<string, DictionaryEntry>();
const selectionTranslationCache = new Map<string, SelectionTranslationResult>();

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
  confusable_pair?: DictionaryConfusablePair | null;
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
    confusable_pair: {
      other_word: 'resistant',
      distinction_vi:
        '"resilient" là phục hồi nhanh sau áp lực, còn "resistant" là chống chịu hoặc kháng lại tác động.',
    },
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
    confusable_pair: {
      other_word: 'effect',
      distinction_vi:
        '"affect" thường là động từ (tác động lên), còn "effect" thường là danh từ (kết quả, tác động).',
    },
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
    confusable_pair: {
      other_word: 'affect',
      distinction_vi:
        '"effect" là danh từ chỉ kết quả ("have an effect on"), còn "affect" là động từ ("affect something").',
    },
  },
  borrow: {
    ipa: '/ˈbɒr.əʊ/',
    pos: 'verb',
    primary_meaning_vi: 'mượn (từ ai đó)',
    meanings: [
      {
        pos: 'verb',
        definition_vi: 'lấy tạm đồ vật hoặc tiền từ người khác và sẽ trả lại',
        example_en: 'Can I borrow your charger for ten minutes?',
        example_vi: 'Tôi mượn sạc của bạn mười phút được không?',
      },
    ],
    collocations: [
      { phrase: 'borrow from someone', meaning_vi: 'mượn từ ai đó' },
      { phrase: 'borrow money', meaning_vi: 'vay, mượn tiền' },
    ],
    word_family: ['borrower', 'borrowing'],
    vietnamese_pitfall:
      'Không nói "borrow me your pen"; dùng "borrow something from someone" hoặc "lend me your pen".',
    confusable_pair: {
      other_word: 'lend',
      distinction_vi:
        '"borrow" là đi mượn (nhận về), còn "lend" là cho mượn (đưa ra cho người khác).',
    },
  },
  lend: {
    ipa: '/lend/',
    pos: 'verb',
    primary_meaning_vi: 'cho mượn, cho vay',
    meanings: [
      {
        pos: 'verb',
        definition_vi: 'đưa tạm đồ vật hoặc tiền cho người khác dùng trong một thời gian',
        example_en: 'Could you lend me your notebook after class?',
        example_vi: 'Bạn cho mình mượn vở ghi chép sau buổi học được không?',
      },
    ],
    collocations: [
      { phrase: 'lend someone a hand', meaning_vi: 'giúp ai đó một tay' },
      { phrase: 'lend money to', meaning_vi: 'cho ai vay tiền' },
    ],
    word_family: ['lender', 'lending'],
    vietnamese_pitfall:
      'Quá khứ của "lend" là "lent", không thêm "-ed"; đi với hai tân ngữ: "lend me a pen".',
    confusable_pair: {
      other_word: 'borrow',
      distinction_vi:
        '"lend" là cho ai đó mượn ("lend me a book"), còn "borrow" là mình mượn từ ai ("borrow a book from you").',
    },
  },
  raise: {
    ipa: '/reɪz/',
    pos: 'verb',
    primary_meaning_vi: 'nâng lên, tăng lên, nêu ra (cần tân ngữ)',
    meanings: [
      {
        pos: 'verb',
        definition_vi: 'đưa cái gì đó lên mức cao hơn hoặc nêu ra một vấn đề',
        example_en: 'The company plans to raise salaries next quarter.',
        example_vi: 'Công ty dự kiến tăng lương vào quý tới.',
      },
    ],
    collocations: [
      { phrase: 'raise a question', meaning_vi: 'nêu ra một câu hỏi' },
      { phrase: 'raise awareness', meaning_vi: 'nâng cao nhận thức' },
    ],
    word_family: ['raised', 'raising'],
    vietnamese_pitfall:
      '"raise" là ngoại động từ, luôn cần tân ngữ phía sau ("raise prices", không nói "prices raise").',
    confusable_pair: {
      other_word: 'rise',
      distinction_vi:
        '"raise" cần tân ngữ (ai đó làm tăng cái gì), còn "rise" là nội động từ (tự tăng lên, không có tân ngữ).',
    },
  },
  rise: {
    ipa: '/raɪz/',
    pos: 'verb',
    primary_meaning_vi: 'tăng lên, mọc lên, đứng dậy (tự xảy ra)',
    meanings: [
      {
        pos: 'verb',
        definition_vi: 'tự di chuyển lên cao hơn hoặc tăng về số lượng mà không cần tân ngữ',
        example_en: 'Housing costs continue to rise in major cities.',
        example_vi: 'Chi phí nhà ở tiếp tục tăng tại các thành phố lớn.',
      },
    ],
    collocations: [
      { phrase: 'rise sharply', meaning_vi: 'tăng mạnh' },
      { phrase: 'give rise to', meaning_vi: 'gây ra, dẫn đến' },
    ],
    word_family: ['rising', 'risen'],
    vietnamese_pitfall:
      'Quá khứ bất quy tắc: rise - rose - risen; không dùng dạng bị động cho "rise".',
    confusable_pair: {
      other_word: 'raise',
      distinction_vi:
        '"rise" tự tăng lên ("prices rose"), còn "raise" là hành động tác động làm tăng ("they raised prices").',
    },
  },
  advice: {
    ipa: '/ədˈvaɪs/',
    pos: 'noun',
    primary_meaning_vi: 'lời khuyên (danh từ không đếm được)',
    meanings: [
      {
        pos: 'noun',
        definition_vi: 'ý kiến gợi ý về việc ai đó nên làm trong một tình huống',
        example_en: 'My teacher gave me practical advice on pronunciation.',
        example_vi: 'Giáo viên đã cho tôi lời khuyên thực tế về phát âm.',
      },
    ],
    collocations: [
      { phrase: 'a piece of advice', meaning_vi: 'một lời khuyên' },
      { phrase: 'follow advice', meaning_vi: 'làm theo lời khuyên' },
    ],
    word_family: ['advise', 'adviser', 'advisable'],
    vietnamese_pitfall:
      '"advice" không đếm được: không viết "an advice" hay "advices"; dùng "a piece of advice" hoặc "some advice".',
    confusable_pair: {
      other_word: 'advise',
      distinction_vi:
        '"advice" (đuôi -ce, âm /s/) là danh từ không đếm được, còn "advise" (đuôi -se, âm /z/) là động từ.',
    },
  },
  advise: {
    ipa: '/ədˈvaɪz/',
    pos: 'verb',
    primary_meaning_vi: 'khuyên nhủ, tư vấn',
    meanings: [
      {
        pos: 'verb',
        definition_vi: 'đưa ra lời khuyên hoặc khuyến nghị cho ai đó làm gì',
        example_en: 'She advised me to record myself speaking for two minutes daily.',
        example_vi: 'Cô ấy khuyên tôi tự ghi âm nói hai phút mỗi ngày.',
      },
    ],
    collocations: [
      { phrase: 'advise someone to do', meaning_vi: 'khuyên ai làm gì' },
      { phrase: 'advise against', meaning_vi: 'khuyên không nên' },
    ],
    word_family: ['advice', 'adviser', 'advisory'],
    vietnamese_pitfall:
      'Có tân ngữ thì dùng "advise someone to V", không có tân ngữ thì dùng "advise V-ing".',
    confusable_pair: {
      other_word: 'advice',
      distinction_vi:
        '"advise" (âm /z/) là động từ khuyên bảo, còn "advice" (âm /s/) là danh từ chỉ lời khuyên.',
    },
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

const STANDALONE_ENGLISH_WORD_RE = /(?<![\p{L}])[A-Za-z]+(?:['’-][A-Za-z]+)*(?![\p{L}])/gu;
const ANY_WORD_TOKEN_RE = /[\p{L}]+(?:['’-][\p{L}]+)*/gu;

export function countEnglishWords(text: string): number {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 0;
  const matches = cleaned.match(STANDALONE_ENGLISH_WORD_RE);
  return matches ? matches.length : 0;
}

export function isSelectionTranslatable(text: string): boolean {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2 || cleaned.length > 500) return false;
  const englishMatches = cleaned.match(STANDALONE_ENGLISH_WORD_RE) ?? [];
  if (englishMatches.length < 4) return false;
  const allWordMatches = cleaned.match(ANY_WORD_TOKEN_RE) ?? [];
  if (allWordMatches.length === 0) return false;
  return englishMatches.length / allWordMatches.length >= 0.5;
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
      confusable_pair: seeded.confusable_pair ?? null,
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
    confusable_pair: null,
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

function cacheSelectionTranslation(key: string, result: SelectionTranslationResult): void {
  selectionTranslationCache.delete(key);
  selectionTranslationCache.set(key, result);
  if (selectionTranslationCache.size > MAX_SELECTION_CACHE_ENTRIES) {
    const oldestKey = selectionTranslationCache.keys().next().value;
    if (oldestKey) selectionTranslationCache.delete(oldestKey);
  }
}

export function clearDictionaryCache(): void {
  lookupCache.clear();
  selectionTranslationCache.clear();
}

function enrichWithLocalConfusable(entry: DictionaryEntry): DictionaryEntry {
  if (entry.confusable_pair) return entry;
  const seeded = LOCAL_FALLBACK_LEXICON[entry.normalized.toLowerCase()];
  if (seeded?.confusable_pair) {
    return { ...entry, confusable_pair: seeded.confusable_pair };
  }
  return entry;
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
      { timeoutMs: AI_REQUEST_TIMEOUT_MS, ...(signal ? { signal } : {}) },
    );
    if (res && typeof res.word === 'string' && typeof res.primary_meaning_vi === 'string') {
      const enriched = enrichWithLocalConfusable(res);
      cacheEntry(cacheKey, enriched);
      return enriched;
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

export async function lookupDictionaryBatch(
  words: readonly string[],
  signal?: AbortSignal,
): Promise<Record<string, DictionaryEntry>> {
  const results: Record<string, DictionaryEntry> = {};
  const missingByKey = new Map<string, string>();

  for (const raw of words) {
    const clean = normalizeLookupTerm(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    const cached = lookupCache.get(key);
    if (cached) {
      results[key] = cached;
      continue;
    }
    if (!missingByKey.has(key) && missingByKey.size < MAX_BATCH_WORDS) {
      missingByKey.set(key, clean);
    }
  }

  if (missingByKey.size === 0) {
    return results;
  }

  const missingWords = Array.from(missingByKey.values());
  try {
    const res = await request<BatchDictionaryResponse>('/ai-practice/dictionary/batch', {
      method: 'POST',
      body: { words: missingWords },
      ...(signal ? { signal } : {}),
    });
    const returned = res && typeof res.items === 'object' && res.items ? res.items : {};
    for (const [key, original] of missingByKey.entries()) {
      const candidate = returned[key] ?? returned[original];
      if (
        candidate &&
        typeof candidate.word === 'string' &&
        typeof candidate.primary_meaning_vi === 'string'
      ) {
        const enriched = enrichWithLocalConfusable(candidate);
        cacheEntry(key, enriched);
        results[key] = enriched;
      } else {
        const fallback = buildLocalFallbackEntry(original);
        cacheEntry(key, fallback);
        results[key] = fallback;
      }
    }
    return results;
  } catch (caught) {
    if (signal?.aborted || (caught instanceof DOMException && caught.name === 'AbortError')) {
      throw caught;
    }
    if (caught instanceof ApiError && caught.status === 401) {
      throw caught;
    }
    for (const [key, original] of missingByKey.entries()) {
      results[key] = buildLocalFallbackEntry(original);
    }
    return results;
  }
}

function buildFallbackSelectionTranslation(sourceText: string): SelectionTranslationResult {
  const lowered = sourceText.toLowerCase();
  const keyPhrases: SelectionTranslationPhrase[] = [];
  for (const [term, seed] of Object.entries(LOCAL_FALLBACK_LEXICON)) {
    if (lowered.includes(term) && keyPhrases.length < 4) {
      keyPhrases.push({ phrase: term, meaning_vi: seed.primary_meaning_vi });
    }
  }
  return {
    source_text: sourceText,
    translated_vi:
      'Chưa tải được bản dịch trực tuyến lúc này. Bạn có thể chạm từng từ để xem nghĩa chi tiết hoặc lưu câu vào sổ tay.',
    key_phrases: keyPhrases,
    grammar_note_vi: null,
    source: 'fallback',
  };
}

export async function translateSelection(
  text: string,
  contextSentence?: string | null,
  signal?: AbortSignal,
): Promise<SelectionTranslationResult> {
  const cleanText = text.replace(/\s+/g, ' ').trim().slice(0, 500);
  const cleanContext = contextSentence?.replace(/\s+/g, ' ').trim().slice(0, 600) || '';
  if (!cleanText) {
    return buildFallbackSelectionTranslation('');
  }

  const cacheKey = `${cleanText.toLowerCase()}||${cleanContext.toLowerCase()}`;
  const cached = selectionTranslationCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  try {
    const res = await request<TranslateSelectionResponse>(
      '/ai-practice/dictionary/translate-selection',
      {
        method: 'POST',
        timeoutMs: AI_REQUEST_TIMEOUT_MS,
        body: {
          text: cleanText,
          ...(cleanContext ? { context_sentence: cleanContext } : {}),
        },
        ...(signal ? { signal } : {}),
      },
    );
    if (res && typeof res.translated_vi === 'string') {
      const normalized: SelectionTranslationResult = {
        source_text: res.source_text || cleanText,
        translated_vi: res.translated_vi,
        key_phrases: Array.isArray(res.key_phrases) ? res.key_phrases : [],
        grammar_note_vi: typeof res.grammar_note_vi === 'string' ? res.grammar_note_vi : null,
        source: res.source === 'ai_live' ? 'ai_live' : 'fallback',
      };
      cacheSelectionTranslation(cacheKey, normalized);
      return normalized;
    }
    return buildFallbackSelectionTranslation(cleanText);
  } catch (caught) {
    if (signal?.aborted || (caught instanceof DOMException && caught.name === 'AbortError')) {
      throw caught;
    }
    if (caught instanceof ApiError && caught.status === 401) {
      throw caught;
    }
    return buildFallbackSelectionTranslation(cleanText);
  }
}

function getDefaultStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readRecentDictionaryLookups(storage?: Pick<Storage, 'getItem'> | null): string[] {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return [];
  try {
    const raw = store.getItem(RECENT_LOOKUPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const clean = normalizeLookupTerm(item);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
      if (out.length >= MAX_RECENT_LOOKUPS) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function recordRecentDictionaryLookup(
  word: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
): string[] {
  const clean = normalizeLookupTerm(word);
  const store = storage === undefined ? getDefaultStorage() : storage;
  const existing = readRecentDictionaryLookups(store);
  if (!clean || !isEnglishLookupQuery(clean)) {
    return existing;
  }
  const key = clean.toLowerCase();
  const next = [clean, ...existing.filter((item) => item.toLowerCase() !== key)].slice(
    0,
    MAX_RECENT_LOOKUPS,
  );
  if (store) {
    try {
      store.setItem(RECENT_LOOKUPS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota / privacy errors
    }
  }
  return next;
}

export function readCustomVocabDecks(
  enrollmentId: string | null | undefined,
  storage?: Pick<Storage, 'getItem'> | null,
): string[] {
  if (!enrollmentId) return [];
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return [];
  try {
    const raw = store.getItem(`${CUSTOM_DECKS_STORAGE_PREFIX}${enrollmentId}`);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const clean = item.trim().slice(0, 80);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
    }
    return out;
  } catch {
    return [];
  }
}

export function saveCustomVocabDeck(
  enrollmentId: string | null | undefined,
  rawName: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
): string[] {
  const clean = rawName.trim().replace(/\s+/g, ' ').slice(0, 80);
  const store = storage === undefined ? getDefaultStorage() : storage;
  const existing = readCustomVocabDecks(enrollmentId, store);
  if (!enrollmentId || !clean) return existing;
  const key = clean.toLowerCase();
  const existingMatch = existing.find((item) => item.toLowerCase() === key);
  const canonical = existingMatch ?? clean;
  const next = [canonical, ...existing.filter((item) => item.toLowerCase() !== key)].slice(0, 40);
  if (store) {
    try {
      store.setItem(`${CUSTOM_DECKS_STORAGE_PREFIX}${enrollmentId}`, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export type AutoDeckKey = 'lesson_1v1' | 'ai_errors';

export type VocabDeckSelection =
  { kind: 'all' } | { kind: 'auto'; key: AutoDeckKey } | { kind: 'custom'; name: string };

export interface VocabDeckListItem {
  id: string;
  label: string;
  kind: 'auto' | 'custom';
  key?: AutoDeckKey;
  name?: string;
  count: number;
}

export interface DeckCardLike {
  source_type: string;
  deck_name?: string | null | undefined;
}

function normalizeAutoDeckAlias(name: string | null | undefined): AutoDeckKey | null {
  const normalized = (name ?? '').trim().toLowerCase().replace(/[–—-]/g, '-').replace(/\s+/g, ' ');
  if (normalized === 'buổi học 1-1' || normalized === 'buổi học 1 1') {
    return 'lesson_1v1';
  }
  if (normalized === 'tự luyện ai') {
    return 'ai_errors';
  }
  return null;
}

function isLessonAutoCard(card: DeckCardLike): boolean {
  const alias = normalizeAutoDeckAlias(card.deck_name);
  if (alias === 'lesson_1v1') return true;
  if (card.deck_name && card.deck_name.trim().length > 0 && alias === null) return false;
  return card.source_type === 'lesson_error' || card.source_type === 'lesson_takeaway';
}

function isAiAutoCard(card: DeckCardLike): boolean {
  const alias = normalizeAutoDeckAlias(card.deck_name);
  if (alias === 'ai_errors') return true;
  if (card.deck_name && card.deck_name.trim().length > 0 && alias === null) return false;
  return card.source_type === 'ai_practice_error';
}

const DICTIONARY_POS_LABELS: Readonly<Record<string, string>> = {
  noun: 'Danh từ',
  n: 'Danh từ',
  verb: 'Động từ',
  v: 'Động từ',
  'modal verb': 'Động từ khuyết thiếu',
  modal: 'Động từ khuyết thiếu',
  'auxiliary verb': 'Trợ động từ',
  adj: 'Tính từ',
  adjective: 'Tính từ',
  adv: 'Trạng từ',
  adverb: 'Trạng từ',
  'phrasal verb': 'Cụm động từ',
  idiom: 'Thành ngữ',
  prep: 'Giới từ',
  preposition: 'Giới từ',
  conj: 'Liên từ',
  conjunction: 'Liên từ',
  pron: 'Đại từ',
  pronoun: 'Đại từ',
  det: 'Từ hạn định',
  determiner: 'Từ hạn định',
  interjection: 'Thán từ',
  phrase: 'Cụm từ',
  vocabulary: 'Từ vựng',
};

export function formatDictionaryPosLabel(pos: string): string {
  const raw = pos.trim();
  if (!raw || raw.toLowerCase() === 'term') return '';
  const exact = DICTIONARY_POS_LABELS[raw.toLowerCase()];
  if (exact) return exact;
  const parts = raw
    .split(/[,/;]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length > 1) {
    const mapped = parts
      .map((part) => DICTIONARY_POS_LABELS[part.toLowerCase()] ?? part)
      .filter((label, idx, arr) => arr.indexOf(label) === idx);
    return mapped.join(', ');
  }
  return raw;
}

export function mergeCustomDeckNames(
  existing: readonly string[],
  incoming: readonly string[],
  preferIncomingCasing = false,
): string[] {
  const indexByKey = new Map<string, number>();
  const merged: string[] = [];
  for (const raw of existing) {
    const clean = raw.trim().slice(0, 80);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (indexByKey.has(key)) continue;
    indexByKey.set(key, merged.length);
    merged.push(clean);
  }
  for (const raw of incoming) {
    const clean = raw.trim().slice(0, 80);
    if (!clean) continue;
    const key = clean.toLowerCase();
    const existingIdx = indexByKey.get(key);
    if (existingIdx !== undefined) {
      if (preferIncomingCasing && merged[existingIdx] !== clean) {
        merged[existingIdx] = clean;
      }
      continue;
    }
    indexByKey.set(key, merged.length);
    merged.push(clean);
  }
  return merged;
}

export function buildVocabDeckList(
  cards: readonly DeckCardLike[],
  customDecks: readonly string[],
): VocabDeckListItem[] {
  const lessonCount = cards.filter(isLessonAutoCard).length;
  const aiErrorCount = cards.filter(isAiAutoCard).length;

  const items: VocabDeckListItem[] = [
    {
      id: 'auto:lesson_1v1',
      label: 'Buổi học 1–1',
      kind: 'auto',
      key: 'lesson_1v1',
      count: lessonCount,
    },
    {
      id: 'auto:ai_errors',
      label: 'Tự luyện AI',
      kind: 'auto',
      key: 'ai_errors',
      count: aiErrorCount,
    },
  ];

  const customCounts = new Map<string, { displayName: string; count: number }>();
  for (const card of cards) {
    const trimmed = card.deck_name?.trim().slice(0, 80) ?? '';
    if (!trimmed || normalizeAutoDeckAlias(trimmed) !== null) continue;
    const key = trimmed.toLowerCase();
    const prev = customCounts.get(key);
    if (prev) {
      prev.count += 1;
    } else {
      customCounts.set(key, { displayName: trimmed, count: 1 });
    }
  }
  for (const name of customDecks) {
    const trimmed = name.trim().slice(0, 80);
    if (!trimmed || normalizeAutoDeckAlias(trimmed) !== null) continue;
    const key = trimmed.toLowerCase();
    if (!customCounts.has(key)) {
      customCounts.set(key, { displayName: trimmed, count: 0 });
    }
  }

  for (const [key, value] of customCounts.entries()) {
    items.push({
      id: `custom:${key}`,
      label: value.displayName,
      kind: 'custom',
      name: value.displayName,
      count: value.count,
    });
  }

  return items;
}

export function filterCardsByDeckSelection<T extends DeckCardLike>(
  cards: readonly T[],
  selection: VocabDeckSelection,
): T[] {
  if (selection.kind === 'all') return [...cards];
  if (selection.kind === 'auto') {
    if (selection.key === 'lesson_1v1') {
      return cards.filter(isLessonAutoCard);
    }
    return cards.filter(isAiAutoCard);
  }
  const target = selection.name.trim().toLowerCase();
  return cards.filter((c) => (c.deck_name ?? '').trim().toLowerCase() === target);
}

export function clampFloatingPopoverPosition(
  anchorRect: { top: number; bottom: number; left: number; right: number },
  viewportWidth: number,
  viewportHeight: number,
  popoverWidth: number,
  popoverHeight: number,
  padding = 12,
): { top: number; left: number; placement: 'above' | 'below' } {
  const safeWidth = Math.min(popoverWidth, Math.max(160, viewportWidth - padding * 2));
  const anchorCenterX = (anchorRect.left + anchorRect.right) / 2;
  const rawLeft = anchorCenterX - safeWidth / 2;
  const maxLeft = Math.max(padding, viewportWidth - safeWidth - padding);
  const left = Math.round(Math.max(padding, Math.min(rawLeft, maxLeft)));

  const spaceBelow = viewportHeight - anchorRect.bottom - padding;
  const spaceAbove = anchorRect.top - padding;
  const gap = 8;

  if (spaceBelow >= popoverHeight + gap || spaceBelow >= spaceAbove) {
    const rawTop = anchorRect.bottom + gap;
    const maxTop = Math.max(padding, viewportHeight - popoverHeight - padding);
    return {
      top: Math.round(Math.max(padding, Math.min(rawTop, maxTop))),
      left,
      placement: 'below',
    };
  }

  const rawTop = anchorRect.top - popoverHeight - gap;
  return {
    top: Math.round(Math.max(padding, rawTop)),
    left,
    placement: 'above',
  };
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
  deckName?: string | null | undefined;
}): CreateReviewCardBody {
  const frontParts = [input.entry.word.trim()];
  if (input.entry.ipa.trim()) {
    frontParts.push(input.entry.ipa.trim());
  }
  const promptFront = frontParts.join(' ').slice(0, 500);

  const meaningLines: string[] = [];
  const localizedPos = formatDictionaryPosLabel(input.entry.pos);
  const posPrefix = localizedPos ? `(${localizedPos}) ` : '';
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
  const cleanDeck = input.deckName?.trim().slice(0, 80) || '';

  return {
    enrollment_id: input.enrollmentId,
    skill: input.skill ?? 'reading',
    category: 'vocabulary',
    prompt_front: promptFront,
    answer_back: answerBack,
    ...(exampleSentence ? { example_sentence: exampleSentence } : {}),
    ...(cleanDeck ? { deck_name: cleanDeck } : {}),
  };
}

export function buildReviewCardPayloadFromSelection(input: {
  enrollmentId: string;
  translation: SelectionTranslationResult;
  contextSentence?: string | null | undefined;
  skill?: Skill | undefined;
  sourceLabel?: string | undefined;
  deckName?: string | null | undefined;
}): CreateReviewCardBody {
  const promptFront = input.translation.source_text.trim().slice(0, 500);
  const backLines: string[] = [input.translation.translated_vi.trim()];

  if (input.translation.key_phrases.length > 0) {
    const phraseSummary = input.translation.key_phrases
      .slice(0, 3)
      .map((item) => `${item.phrase} (${item.meaning_vi})`)
      .join('; ');
    backLines.push(`Cụm nổi bật: ${phraseSummary}`);
  }
  if (input.translation.grammar_note_vi?.trim()) {
    backLines.push(`Ngữ pháp: ${input.translation.grammar_note_vi.trim()}`);
  }
  if (input.sourceLabel?.trim()) {
    backLines.push(`Nguồn: ${input.sourceLabel.trim()}`);
  }

  const answerBack = backLines.join('\n').slice(0, 1000);
  const rawExample = input.contextSentence?.trim() || promptFront;
  const exampleSentence = rawExample ? rawExample.slice(0, 500) : undefined;
  const cleanDeck = input.deckName?.trim().slice(0, 80) || '';

  return {
    enrollment_id: input.enrollmentId,
    skill: input.skill ?? 'reading',
    category: 'vocabulary',
    prompt_front: promptFront,
    answer_back: answerBack,
    ...(exampleSentence ? { example_sentence: exampleSentence } : {}),
    ...(cleanDeck ? { deck_name: cleanDeck } : {}),
  };
}

function makeIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function saveWordToReviewDeck(input: {
  enrollmentId: string;
  entry: DictionaryEntry;
  exampleSentence?: string | null | undefined;
  skill?: Skill | undefined;
  sourceLabel?: string | undefined;
  deckName?: string | null | undefined;
}): Promise<CreateReviewCardResponse> {
  const body = buildReviewCardPayloadFromDictionary(input);
  return request<CreateReviewCardResponse>('/ai-practice/review-cards', {
    method: 'POST',
    body,
    key: makeIdempotencyKey(),
  });
}

export async function saveSelectionToReviewDeck(input: {
  enrollmentId: string;
  translation: SelectionTranslationResult;
  contextSentence?: string | null | undefined;
  skill?: Skill | undefined;
  sourceLabel?: string | undefined;
  deckName?: string | null | undefined;
}): Promise<CreateReviewCardResponse> {
  const body = buildReviewCardPayloadFromSelection(input);
  return request<CreateReviewCardResponse>('/ai-practice/review-cards', {
    method: 'POST',
    body,
    key: makeIdempotencyKey(),
  });
}
