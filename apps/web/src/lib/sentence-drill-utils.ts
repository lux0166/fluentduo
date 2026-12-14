export type DiffSegmentStatus = 'correct' | 'missing' | 'extra' | 'substituted';

export interface DictationDiffToken {
  readonly expected?: string | undefined;
  readonly actual?: string | undefined;
  readonly status: DiffSegmentStatus;
}

export interface DictationEvaluation {
  readonly isExact: boolean;
  readonly accuracyPercent: number;
  readonly matchedCount: number;
  readonly expectedCount: number;
  readonly missingWords: readonly string[];
  readonly extraWords: readonly string[];
  readonly tokens: readonly DictationDiffToken[];
}

export interface OrderChip {
  readonly id: string;
  readonly text: string;
  readonly expectedIndex: number;
}

export interface WordOrderSlotResult {
  readonly index: number;
  readonly actual: string;
  readonly expected: string;
  readonly isCorrect: boolean;
}

export interface WordOrderEvaluation {
  readonly isComplete: boolean;
  readonly isCorrect: boolean;
  readonly accuracyPercent: number;
  readonly slotResults: readonly WordOrderSlotResult[];
}

export type TranslationStatus = 'exact' | 'close' | 'retry';

export interface TranslationEvaluation {
  readonly status: TranslationStatus;
  readonly accuracyPercent: number;
  readonly diff: DictationEvaluation;
  readonly missingKeywords: readonly string[];
  readonly feedbackVi: string;
}

const CONTRACTION_EXPANSIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bcan't\b/g, 'cannot'],
  [/\bwon't\b/g, 'will not'],
  [/\bdon't\b/g, 'do not'],
  [/\bdoesn't\b/g, 'does not'],
  [/\bdidn't\b/g, 'did not'],
  [/\bisn't\b/g, 'is not'],
  [/\baren't\b/g, 'are not'],
  [/\bwasn't\b/g, 'was not'],
  [/\bweren't\b/g, 'were not'],
  [/\bhaven't\b/g, 'have not'],
  [/\bhasn't\b/g, 'has not'],
  [/\bhadn't\b/g, 'had not'],
  [/\bwouldn't\b/g, 'would not'],
  [/\bshouldn't\b/g, 'should not'],
  [/\bcouldn't\b/g, 'could not'],
  [/\bi'm\b/g, 'i am'],
  [/\bi've\b/g, 'i have'],
  [/\bi'll\b/g, 'i will'],
  [/\bi'd\b/g, 'i would'],
  [/\bwe're\b/g, 'we are'],
  [/\bwe've\b/g, 'we have'],
  [/\bwe'll\b/g, 'we will'],
  [/\bthey're\b/g, 'they are'],
  [/\bthey've\b/g, 'they have'],
  [/\byou're\b/g, 'you are'],
  [/\byou've\b/g, 'you have'],
  [/\bit's\b/g, 'it is'],
  [/\bthat's\b/g, 'that is'],
  [/\bthere's\b/g, 'there is'],
  [/\bhe's\b/g, 'he is'],
  [/\bshe's\b/g, 'she is'],
];

const FUNCTION_WORDS = new Set([
  'a',
  'an',
  'the',
  'to',
  'of',
  'in',
  'on',
  'at',
  'for',
  'is',
  'are',
  'am',
  'was',
  'were',
  'be',
  'and',
  'or',
  'i',
  'you',
  'we',
  'they',
  'he',
  'she',
  'it',
]);

export function normalizeEnglishForComparison(
  text: string,
  options: { expandContractions?: boolean } = {},
): string {
  let normalized = text
    .replace(/[’‘`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[-–—]/g, ' ')
    .toLowerCase();

  if (options.expandContractions) {
    for (const [pattern, replacement] of CONTRACTION_EXPANSIONS) {
      normalized = normalized.replace(pattern, replacement);
    }
  }

  return normalized
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/(^|\s)'+|'+(\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeNormalizedWords(
  text: string,
  options: { expandContractions?: boolean } = {},
): string[] {
  const normalized = normalizeEnglishForComparison(text, options);
  return normalized ? normalized.split(' ') : [];
}

function splitDisplayWords(text: string): string[] {
  return text
    .replace(/[’‘`]/g, "'")
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/^[^a-zA-Z0-9']+|[^a-zA-Z0-9']+$/g, ''))
    .filter(Boolean);
}

export function evaluateDictation(
  expectedSentence: string,
  userInput: string,
  options: { expandContractions?: boolean } = {},
): DictationEvaluation {
  const expectedDisplay = options.expandContractions
    ? tokenizeNormalizedWords(expectedSentence, { expandContractions: true })
    : splitDisplayWords(expectedSentence);
  const actualDisplay = options.expandContractions
    ? tokenizeNormalizedWords(userInput, { expandContractions: true })
    : splitDisplayWords(userInput);

  const expectedNorm = expectedDisplay.map((w) => normalizeEnglishForComparison(w, options));
  const actualNorm = actualDisplay.map((w) => normalizeEnglishForComparison(w, options));

  const m = expectedNorm.length;
  const n = actualNorm.length;

  if (m === 0) {
    return {
      isExact: n === 0,
      accuracyPercent: n === 0 ? 100 : 0,
      matchedCount: 0,
      expectedCount: 0,
      missingWords: [],
      extraWords: actualDisplay,
      tokens: actualDisplay.map((actual) => ({ actual, status: 'extra' as const })),
    };
  }

  // LCS DP table
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i -= 1) {
    const row = dp[i];
    const nextRow = dp[i + 1];
    if (!row || !nextRow) continue;
    for (let j = n - 1; j >= 0; j -= 1) {
      if (expectedNorm[i] === actualNorm[j]) {
        row[j] = (nextRow[j + 1] ?? 0) + 1;
      } else {
        row[j] = Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0);
      }
    }
  }

  const rawTokens: DictationDiffToken[] = [];
  let i = 0;
  let j = 0;
  let matchedCount = 0;

  while (i < m && j < n) {
    if (expectedNorm[i] === actualNorm[j]) {
      rawTokens.push({
        expected: expectedDisplay[i],
        actual: actualDisplay[j],
        status: 'correct',
      });
      matchedCount += 1;
      i += 1;
      j += 1;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      rawTokens.push({ expected: expectedDisplay[i], status: 'missing' });
      i += 1;
    } else {
      rawTokens.push({ actual: actualDisplay[j], status: 'extra' });
      j += 1;
    }
  }

  while (i < m) {
    rawTokens.push({ expected: expectedDisplay[i], status: 'missing' });
    i += 1;
  }
  while (j < n) {
    rawTokens.push({ actual: actualDisplay[j], status: 'extra' });
    j += 1;
  }

  // Pair adjacent missing + extra into a single 'substituted' diff token for readable UI feedback.
  const mergedTokens: DictationDiffToken[] = [];
  for (let idx = 0; idx < rawTokens.length; idx += 1) {
    const current = rawTokens[idx];
    const next = rawTokens[idx + 1];
    if (!current) continue;
    if (current.status === 'missing' && next?.status === 'extra') {
      mergedTokens.push({
        expected: current.expected,
        actual: next.actual,
        status: 'substituted',
      });
      idx += 1;
    } else if (current.status === 'extra' && next?.status === 'missing') {
      mergedTokens.push({
        expected: next.expected,
        actual: current.actual,
        status: 'substituted',
      });
      idx += 1;
    } else {
      mergedTokens.push(current);
    }
  }

  const missingWords: string[] = [];
  const extraWords: string[] = [];
  for (const token of mergedTokens) {
    if (token.status === 'missing' && token.expected) {
      missingWords.push(token.expected);
    } else if (token.status === 'extra' && token.actual) {
      extraWords.push(token.actual);
    } else if (token.status === 'substituted') {
      if (token.expected) missingWords.push(token.expected);
      if (token.actual) extraWords.push(token.actual);
    }
  }

  const denominator = Math.max(m, n);
  const accuracyPercent = denominator === 0 ? 100 : Math.round((matchedCount / denominator) * 100);
  const isExact = matchedCount === m && n === m;

  return {
    isExact,
    accuracyPercent,
    matchedCount,
    expectedCount: m,
    missingWords,
    extraWords,
    tokens: mergedTokens,
  };
}

export function extractSentenceOrderTokens(
  englishSentence: string,
  providedTokens?: readonly string[] | null,
): string[] {
  if (providedTokens && providedTokens.length >= 2) {
    const cleaned = providedTokens.map((t) => t.trim()).filter(Boolean);
    if (cleaned.length >= 2) return cleaned;
  }
  return englishSentence
    .trim()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createSeededRandom(seed: number): () => number {
  let state = seed || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildShuffledOrderChips(
  englishSentence: string,
  providedTokens?: readonly string[] | null,
  seedKey?: string | number,
): OrderChip[] {
  const orderedTokens = extractSentenceOrderTokens(englishSentence, providedTokens);
  const chips: OrderChip[] = orderedTokens.map((text, index) => ({
    id: `tok-${index}`,
    text,
    expectedIndex: index,
  }));

  if (chips.length <= 1) return chips;

  const uniqueTexts = new Set(chips.map((c) => normalizeEnglishForComparison(c.text)));
  if (uniqueTexts.size <= 1) return chips;

  const seed = typeof seedKey === 'number' ? seedKey : hashSeed(seedKey ?? englishSentence);
  const rand = createSeededRandom(seed);
  const shuffled = [...chips];

  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const current = shuffled[i];
    const swap = shuffled[j];
    if (current && swap) {
      shuffled[i] = swap;
      shuffled[j] = current;
    }
  }

  // Ensure shuffled output differs from the original sentence order whenever possible.
  const sameAsOriginal = shuffled.every(
    (chip, idx) =>
      normalizeEnglishForComparison(chip.text) ===
      normalizeEnglishForComparison(orderedTokens[idx] ?? ''),
  );
  if (sameAsOriginal) {
    const first = shuffled[0];
    const swapIdx = shuffled.findIndex(
      (chip) =>
        normalizeEnglishForComparison(chip.text) !==
        normalizeEnglishForComparison(first?.text ?? ''),
    );
    if (first && swapIdx > 0) {
      const target = shuffled[swapIdx];
      if (target) {
        shuffled[0] = target;
        shuffled[swapIdx] = first;
      }
    }
  }

  return shuffled;
}

export function evaluateWordOrder(
  expectedTokens: readonly string[],
  selectedTokens: readonly string[],
): WordOrderEvaluation {
  const total = expectedTokens.length;
  const isComplete = selectedTokens.length === total && total > 0;
  const slotResults: WordOrderSlotResult[] = [];
  let correctSlots = 0;

  for (let i = 0; i < Math.max(total, selectedTokens.length); i += 1) {
    const expected = expectedTokens[i] ?? '';
    const actual = selectedTokens[i] ?? '';
    const isCorrect =
      expected.length > 0 &&
      normalizeEnglishForComparison(expected) === normalizeEnglishForComparison(actual);
    if (isCorrect) correctSlots += 1;
    slotResults.push({ index: i, actual, expected, isCorrect });
  }

  const accuracyPercent = total === 0 ? 100 : Math.round((correctSlots / total) * 100);
  const isCorrect = isComplete && correctSlots === total;

  return {
    isComplete,
    isCorrect,
    accuracyPercent,
    slotResults,
  };
}

export function evaluateTranslation(
  expectedEnglish: string,
  userEnglish: string,
): TranslationEvaluation {
  const diff = evaluateDictation(expectedEnglish, userEnglish, { expandContractions: true });
  const missingKeywords = diff.missingWords.filter(
    (word) => !FUNCTION_WORDS.has(word.toLowerCase()),
  );

  let status: TranslationStatus;
  let feedbackVi: string;
  if (diff.isExact) {
    status = 'exact';
    feedbackVi = 'Chính xác hoàn toàn. Câu dịch khớp trọn vẹn cấu trúc chuẩn.';
  } else if (diff.accuracyPercent >= 75) {
    status = 'close';
    feedbackVi =
      missingKeywords.length > 0
        ? `Gần đúng (${diff.accuracyPercent}%). Hãy bổ sung hoặc sửa: ${missingKeywords.slice(0, 3).join(', ')}.`
        : `Gần đúng (${diff.accuracyPercent}%). Chú ý mạo từ, giới từ hoặc thì động từ trong câu mẫu.`;
  } else {
    status = 'retry';
    feedbackVi =
      diff.expectedCount > 0 && userEnglish.trim().length === 0
        ? 'Hãy nhập câu tiếng Anh trước khi kiểm tra.'
        : `Đạt ${diff.accuracyPercent}%. Đối chiếu câu mẫu và thử viết lại một lượt nữa.`;
  }

  return {
    status,
    accuracyPercent: diff.accuracyPercent,
    diff,
    missingKeywords,
    feedbackVi,
  };
}
