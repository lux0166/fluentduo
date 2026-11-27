export type RecallMode = 'flip' | 'cloze' | 'typed';
export type RecallVerdict = 'exact' | 'close' | 'miss';
export type SuggestedRating = 'again' | 'hard' | 'good' | 'easy';

export interface ClozeChallenge {
  maskedSentence: string;
  missingWords: string[];
  hint: string;
}

export interface RecallEvaluation {
  verdict: RecallVerdict;
  similarity: number;
  suggestedRating: SuggestedRating;
  feedbackVi: string;
}

const STOPWORDS = new Set([
  'about',
  'after',
  'again',
  'also',
  'among',
  'around',
  'because',
  'before',
  'being',
  'between',
  'could',
  'every',
  'first',
  'from',
  'have',
  'into',
  'just',
  'like',
  'more',
  'most',
  'other',
  'over',
  'same',
  'should',
  'some',
  'such',
  'than',
  'that',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'through',
  'under',
  'very',
  'were',
  'what',
  'when',
  'where',
  'which',
  'while',
  'will',
  'with',
  'would',
  'your',
]);

export function normalizeRecallText(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replaceAll('\u2019', "'")
    .replace(/[^\p{L}\p{N}']+/gu, ' ')
    .replace(/(^|\s)'+|'+(\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const VIETNAMESE_CHAR_RE =
  /[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬĐÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴ]/;

export function containsVietnameseDiacritics(text: string): boolean {
  return VIETNAMESE_CHAR_RE.test(text);
}

export function extractTargetAnswer(card: {
  answer_back: string;
  example_sentence: string | null;
}): string {
  const example = card.example_sentence?.trim();
  if (example) return example;
  const beforeDash = card.answer_back.split(/\s+[—–-]\s+/)[0]?.trim();
  return beforeDash || card.answer_back.trim();
}

export function extractSpeechText(card: {
  prompt_front: string;
  answer_back: string;
  example_sentence: string | null;
}): { text: string; lang: 'en-US' | 'vi-VN' } {
  const example = card.example_sentence?.trim();
  if (example && !containsVietnameseDiacritics(example)) {
    return { text: example, lang: 'en-US' };
  }
  const backCore = card.answer_back.split(/\s+[—–-]\s+/)[0]?.trim() || card.answer_back.trim();
  if (backCore && !containsVietnameseDiacritics(backCore)) {
    return { text: backCore, lang: 'en-US' };
  }
  const front = card.prompt_front.trim();
  if (front && !containsVietnameseDiacritics(front)) {
    return { text: front, lang: 'en-US' };
  }
  const fallback = extractTargetAnswer(card);
  return { text: fallback, lang: containsVietnameseDiacritics(fallback) ? 'vi-VN' : 'en-US' };
}

export function resolveTypedRecallTarget(card: {
  prompt_front: string;
  answer_back: string;
  example_sentence: string | null;
}): { target: string; promptLabel: string } {
  const example = card.example_sentence?.trim();
  const normalizedFront = normalizeRecallText(card.prompt_front);
  const normalizedExample = example ? normalizeRecallText(example) : '';
  const exampleHiddenFromFront =
    Boolean(normalizedExample) && !normalizedFront.includes(normalizedExample);

  if (example && exampleHiddenFromFront) {
    return {
      target: example,
      promptLabel: containsVietnameseDiacritics(example)
        ? 'Nhập lại đáp án hoặc câu ví dụ chuẩn trước khi lật thẻ.'
        : 'Nhập lại cụm từ/câu đúng bằng tiếng Anh trước khi xem đáp án.',
    };
  }

  const backCore = card.answer_back.split(/\s+[—–-]\s+/)[0]?.trim() || card.answer_back.trim();
  return {
    target: backCore,
    promptLabel: containsVietnameseDiacritics(backCore)
      ? 'Nhập lại nghĩa hoặc đáp án đúng trước khi xem mặt sau.'
      : 'Nhập lại cụm từ/câu đúng bằng tiếng Anh trước khi xem đáp án.',
  };
}

export function buildClozeChallenge(card: {
  prompt_front: string;
  answer_back: string;
  example_sentence: string | null;
}): ClozeChallenge | null {
  const sourceSentence = extractTargetAnswer(card);
  const rawTokens = sourceSentence.split(/\s+/).filter(Boolean);
  if (rawTokens.length < 3) return null;

  interface Candidate {
    index: number;
    clean: string;
    raw: string;
  }

  const candidates: Candidate[] = [];
  for (let i = 0; i < rawTokens.length; i += 1) {
    const raw = rawTokens[i] ?? '';
    const clean = raw.replace(/^[^\p{L}']+|[^\p{L}']+$/gu, '');
    if (clean.length >= 4 && /^[\p{L}']+$/u.test(clean) && !STOPWORDS.has(clean.toLowerCase())) {
      candidates.push({ index: i, clean, raw });
    }
  }

  if (candidates.length === 0) return null;

  // Pick 1 meaningful word, or 2 non-adjacent words on long sentences
  const sortedByLength = [...candidates].sort(
    (a, b) => b.clean.length - a.clean.length || a.index - b.index,
  );
  const first = sortedByLength[0];
  if (!first) return null;

  const chosen: Candidate[] = [first];
  if (rawTokens.length >= 9 && candidates.length >= 4) {
    const second = sortedByLength.find((c) => Math.abs(c.index - first.index) >= 2);
    if (second) chosen.push(second);
  }
  chosen.sort((a, b) => a.index - b.index);

  const chosenByIndex = new Map(chosen.map((c) => [c.index, c]));
  const maskedTokens = rawTokens.map((token, idx) => {
    const match = chosenByIndex.get(idx);
    if (!match) return token;
    return token.replace(match.clean, '_____');
  });

  const missingWords = chosen.map((c) => c.clean);
  const hint = missingWords
    .map(
      (word) =>
        `${word.slice(0, 1)}${'_'.repeat(Math.max(2, word.length - 1))} (${word.length} chữ)`,
    )
    .join(' · ');

  return {
    maskedSentence: maskedTokens.join(' '),
    missingWords,
    hint,
  };
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = Array.from({ length: b.length + 1 }, (_, idx) => idx);
  const curr = new Array<number>(b.length + 1).fill(0);

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    const chA = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j += 1) {
      const cost = chA === b.charCodeAt(j - 1) ? 0 : 1;
      const del = (prev[j] ?? 0) + 1;
      const ins = (curr[j - 1] ?? 0) + 1;
      const sub = (prev[j - 1] ?? 0) + cost;
      curr[j] = Math.min(del, ins, sub);
    }
    for (let j = 0; j <= b.length; j += 1) {
      prev[j] = curr[j] ?? 0;
    }
  }
  return prev[b.length] ?? 0;
}

export function evaluateRecallAnswer(userInput: string, expected: string): RecallEvaluation {
  const actual = normalizeRecallText(userInput);
  const target = normalizeRecallText(expected);

  if (!actual) {
    return {
      verdict: 'miss',
      similarity: 0,
      suggestedRating: 'again',
      feedbackVi: 'Bạn chưa nhập câu trả lời để kiểm tra.',
    };
  }
  if (!target) {
    return {
      verdict: 'miss',
      similarity: 0,
      suggestedRating: 'good',
      feedbackVi: 'Không có mẫu đối chiếu chuẩn; hãy tự kiểm tra mặt sau.',
    };
  }
  if (actual === target) {
    return {
      verdict: 'exact',
      similarity: 1,
      suggestedRating: 'easy',
      feedbackVi: 'Chính xác! Bạn nhớ rất chắc cụm này.',
    };
  }

  const maxLen = Math.max(actual.length, target.length);
  const distance = levenshtein(actual, target);
  const similarity = Math.round(Math.max(0, 1 - distance / maxLen) * 100) / 100;

  if (similarity >= 0.8 || (distance <= 2 && target.length >= 6)) {
    return {
      verdict: 'close',
      similarity,
      suggestedRating: 'good',
      feedbackVi: 'Gần đúng — chỉ lệch nhỏ về chính tả hoặc dấu cách.',
    };
  }

  if (similarity >= 0.5) {
    return {
      verdict: 'miss',
      similarity,
      suggestedRating: 'hard',
      feedbackVi: 'Chưa khớp hoàn toàn. Xem đáp án bên dưới rồi chọn Khó hoặc Ôn lại.',
    };
  }

  return {
    verdict: 'miss',
    similarity,
    suggestedRating: 'again',
    feedbackVi: 'Chưa đúng. Chọn Ôn lại (1 ngày) để hệ thống nhắc sớm hơn.',
  };
}
