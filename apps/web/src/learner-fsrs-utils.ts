import type { Skill } from './assessment-data';

export type StudyMode = 'flashcard' | 'mcq' | 'cloze';
export type FsrsRating = 'again' | 'hard' | 'good' | 'easy';
export type FsrsState = 'new' | 'learning' | 'review' | 'relearning';

export interface FsrsIntervalPreviewLike {
  interval_days: number;
  interval_minutes: number;
  due_at?: string;
  next_state?: FsrsState;
}

export interface FsrsReviewCardLike {
  id: string;
  source_type:
    | 'lesson_error'
    | 'lesson_takeaway'
    | 'ai_practice_error'
    | 'learner_saved'
    | 'teacher_pushed'
    | 'exam_error'
    | 'homework_error';
  skill: Skill;
  category: string;
  prompt_front: string;
  answer_back: string;
  example_sentence: string | null;
  leitner_box: number;
  due_at: string;
  status: 'active' | 'mastered' | 'archived';
  is_due: boolean;
  fsrs_state?: FsrsState;
  fsrs_stability?: number;
  fsrs_difficulty?: number;
  fsrs_retrievability?: number;
  interval_previews?: Record<FsrsRating, FsrsIntervalPreviewLike>;
}

export interface NormalizedReviewCard {
  promptFront: string;
  targetAnswer: string;
  explanation: string;
  ttsText: string;
  isTakeaway: boolean;
  isVocab: boolean;
}

export interface McqChoice {
  id: string;
  text: string;
  isCorrect: boolean;
}

export interface ClozePrompt {
  prompt: string;
  answer: string;
  hint: string;
}

export function stripOptionPrefix(text: string): string {
  return (text ?? '').replace(/^[A-D]\.\s+/u, '').trim();
}

function extractQuotedText(text: string): string | null {
  const match = /"([^"]{1,240})"/.exec(text);
  return match?.[1]?.trim() || null;
}

function isVocabularyReviewCard(card: FsrsReviewCardLike): boolean {
  if (card.source_type === 'lesson_takeaway') return false;
  if (card.source_type === 'learner_saved' || card.source_type === 'teacher_pushed') {
    return card.category === 'vocabulary' || !extractQuotedText(card.prompt_front);
  }
  return false;
}

export function normalizeReviewCard(card: FsrsReviewCardLike): NormalizedReviewCard {
  const cleanedBack = stripOptionPrefix(card.answer_back);
  const cleanedExample = card.example_sentence ? stripOptionPrefix(card.example_sentence) : '';

  if (card.source_type === 'lesson_takeaway') {
    const quotedPhrase = extractQuotedText(card.prompt_front);
    const targetAnswer = quotedPhrase || cleanedExample || cleanedBack;
    return {
      promptFront: card.prompt_front.trim(),
      targetAnswer,
      explanation: cleanedBack,
      ttsText: cleanedExample || targetAnswer,
      isTakeaway: true,
      isVocab: false,
    };
  }

  if (isVocabularyReviewCard(card)) {
    const lines = cleanedBack
      .split(/\r?\n+/)
      .map((line) => line.trim())
      .filter(Boolean);
    const firstLine = lines[0] ?? cleanedBack;
    const extraLines = lines.slice(1).join('\n');
    const separatorIdx = firstLine.indexOf(' — ');
    const meaningPart = separatorIdx >= 0 ? firstLine.slice(0, separatorIdx).trim() : firstLine;
    const targetAnswer = meaningPart || firstLine || cleanedBack;
    const detailFromDash = separatorIdx >= 0 ? firstLine.slice(separatorIdx + 3).trim() : '';
    const noteParts = [detailFromDash, extraLines].filter(Boolean).join('\n');
    return {
      promptFront: card.prompt_front.trim(),
      targetAnswer,
      explanation: noteParts || cleanedExample || cleanedBack,
      ttsText: cleanedExample || card.prompt_front.trim(),
      isTakeaway: false,
      isVocab: true,
    };
  }

  const separatorIdx = cleanedBack.indexOf(' — ');
  const correctionPart =
    separatorIdx >= 0 ? cleanedBack.slice(0, separatorIdx).trim() : cleanedBack;
  const explanationPart =
    separatorIdx >= 0 ? cleanedBack.slice(separatorIdx + 3).trim() : cleanedBack;

  const targetAnswer = cleanedExample || stripOptionPrefix(correctionPart);
  return {
    promptFront: card.prompt_front.trim(),
    targetAnswer,
    explanation: explanationPart || cleanedBack,
    ttsText: cleanedExample || targetAnswer,
    isTakeaway: false,
    isVocab: false,
  };
}

function deterministicScore(seed: string, itemId: string): number {
  let hash = 2166136261;
  const combined = `${seed}:${itemId}`;
  for (let i = 0; i < combined.length; i += 1) {
    hash ^= combined.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function buildMcqChoices(
  card: FsrsReviewCardLike,
  pool: readonly FsrsReviewCardLike[],
): McqChoice[] | null {
  const current = normalizeReviewCard(card);
  const correctKey = current.targetAnswer.toLowerCase();
  if (!correctKey) return null;

  const seen = new Set<string>([correctKey]);
  const distractors: Array<{ id: string; text: string }> = [];

  const sortedPool = [...pool].sort((a, b) => {
    const sameTypeA = a.source_type === card.source_type ? 0 : 1;
    const sameTypeB = b.source_type === card.source_type ? 0 : 1;
    if (sameTypeA !== sameTypeB) return sameTypeA - sameTypeB;
    const sameSkillA = a.skill === card.skill ? 0 : 1;
    const sameSkillB = b.skill === card.skill ? 0 : 1;
    if (sameSkillA !== sameSkillB) return sameSkillA - sameSkillB;
    return deterministicScore(card.id, a.id) - deterministicScore(card.id, b.id);
  });

  const promptLower = current.promptFront.toLowerCase();
  for (const candidate of sortedPool) {
    if (candidate.id === card.id) continue;
    const normalized = normalizeReviewCard(candidate);
    const text =
      current.isVocab && !normalized.isVocab
        ? normalized.explanation || normalized.targetAnswer
        : normalized.targetAnswer;
    const key = text.toLowerCase();
    if (!key || seen.has(key)) continue;
    if (current.isVocab && promptLower.length >= 3 && key.includes(promptLower)) continue;
    seen.add(key);
    distractors.push({ id: candidate.id, text });
    if (distractors.length === 3) break;
  }

  if (distractors.length < 3) {
    return null;
  }

  const all: McqChoice[] = [
    { id: card.id, text: current.targetAnswer, isCorrect: true },
    ...distractors.map((d) => ({ id: d.id, text: d.text, isCorrect: false })),
  ];

  return all.sort((a, b) => deterministicScore(card.id, a.id) - deterministicScore(card.id, b.id));
}

export function mergeReviewCardPool<T extends { id: string }>(
  cached: readonly T[],
  incoming: readonly T[],
): T[] {
  if (incoming.length === 0) return [...cached];
  if (cached.length === 0) return [...incoming];
  const byId = new Map<string, T>();
  for (const card of cached) {
    byId.set(card.id, card);
  }
  for (const card of incoming) {
    byId.set(card.id, card);
  }
  return [...byId.values()];
}

export function buildMcqDistractorPool<
  T extends { id: string; status?: 'active' | 'mastered' | 'archived' | undefined },
>(filteredItems: readonly T[], allDeckItems: readonly T[]): T[] {
  if (allDeckItems.length === 0) return [...filteredItems];
  const includeArchivedExtras =
    filteredItems.length > 0 && filteredItems.every((card) => card.status === 'archived');
  const byId = new Map<string, T>();
  for (const card of filteredItems) {
    byId.set(card.id, card);
  }
  for (const card of allDeckItems) {
    if (!includeArchivedExtras && card.status === 'archived') continue;
    if (!byId.has(card.id)) {
      byId.set(card.id, card);
    }
  }
  return [...byId.values()];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildClozePrompt(card: FsrsReviewCardLike): ClozePrompt {
  const normalized = normalizeReviewCard(card);
  const answer = normalized.targetAnswer;

  if (normalized.isTakeaway) {
    const example = card.example_sentence ? stripOptionPrefix(card.example_sentence) : '';
    const maskedExample =
      example && answer && example.toLowerCase().includes(answer.toLowerCase())
        ? example.replace(new RegExp(escapeRegExp(answer), 'i'), '______')
        : '';
    return {
      prompt: maskedExample || `Điền cụm từ phù hợp cho nghĩa: "${normalized.explanation}"`,
      answer,
      hint: maskedExample ? normalized.explanation : `Bắt đầu bằng "${answer.slice(0, 1)}…"`,
    };
  }

  if (normalized.isVocab) {
    const vocabAnswer = normalized.promptFront;
    const example = card.example_sentence ? stripOptionPrefix(card.example_sentence) : '';
    const maskedExample =
      example && vocabAnswer && example.toLowerCase().includes(vocabAnswer.toLowerCase())
        ? example.replace(new RegExp(escapeRegExp(vocabAnswer), 'i'), '______')
        : '';
    return {
      prompt: maskedExample || `Điền từ/cụm từ tiếng Anh cho nghĩa: "${normalized.targetAnswer}"`,
      answer: vocabAnswer,
      hint: maskedExample
        ? normalized.targetAnswer
        : `Gợi ý bắt đầu bằng "${vocabAnswer.slice(0, 1)}…"`,
    };
  }

  const wrongQuote = extractQuotedText(card.prompt_front);
  return {
    prompt: wrongQuote ? `Viết lại phần đúng thay cho "${wrongQuote}"` : normalized.promptFront,
    answer,
    hint: normalized.explanation !== answer ? normalized.explanation : '',
  };
}

function normalizeAnswerForMatch(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^["'“”‘’]+|["'“”‘’.,!?;:]+$/g, '')
    .replace(/\s+/g, ' ');
}

export function checkClozeAnswer(userInput: string, expected: string): boolean {
  const cleanInput = normalizeAnswerForMatch(userInput);
  const cleanExpected = normalizeAnswerForMatch(expected);
  if (!cleanInput || !cleanExpected) return false;
  return cleanInput === cleanExpected;
}

export function formatFsrsIntervalLabel(
  preview?: FsrsIntervalPreviewLike,
  fallbackDays = 1,
): string {
  if (!preview) {
    if (fallbackDays <= 0) return 'Ôn lại';
    return `${fallbackDays} ngày`;
  }
  if (preview.interval_days >= 30) {
    const months = Math.round(preview.interval_days / 30);
    return `${Math.max(1, months)} tháng`;
  }
  if (preview.interval_days >= 1) {
    return `${preview.interval_days} ngày`;
  }
  if (preview.interval_minutes >= 60) {
    return `${Math.max(1, Math.round(preview.interval_minutes / 60))} giờ`;
  }
  return `${Math.max(1, preview.interval_minutes)} phút`;
}

export function fsrsStateLabel(state?: FsrsState): string {
  switch (state) {
    case 'learning':
      return 'Đang học';
    case 'review':
      return 'Ôn tập';
    case 'relearning':
      return 'Học lại';
    case 'new':
    default:
      return 'Thẻ mới';
  }
}

export function fsrsSourceTypeLabel(sourceType: FsrsReviewCardLike['source_type']): string {
  switch (sourceType) {
    case 'lesson_error':
      return 'Lỗi buổi học';
    case 'lesson_takeaway':
      return 'Cụm từ buổi học';
    case 'ai_practice_error':
      return 'Lỗi tự luyện AI';
    case 'learner_saved':
      return 'Tự lưu';
    case 'teacher_pushed':
      return 'Giảng viên gửi';
    case 'exam_error':
      return 'Lỗi bài thi thử';
    case 'homework_error':
      return 'Lỗi bài tập về nhà';
  }
}
