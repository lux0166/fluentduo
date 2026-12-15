import { normalizeEnglishForComparison, tokenizeNormalizedWords } from './sentence-drill-utils';

export type PhraseCategory =
  'collocations' | 'phrasal_verbs' | 'verb_patterns' | 'sentence_starters';

export type PhraseStudioStep = 'learn' | 'flashcards' | 'practice' | 'use';
export type PhraseStepNumber = 1 | 2 | 3 | 4;

export interface PhraseContrastPair {
  readonly wrongLabel: string;
  readonly wrongExample: string;
  readonly rightLabel: string;
  readonly rightExample: string;
}

export interface PhraseCategoryMeta {
  readonly id: PhraseCategory;
  readonly label: string;
  readonly deckName: string;
  readonly contrastPair: PhraseContrastPair;
}

export interface PhraseStepMeta {
  readonly id: PhraseStudioStep;
  readonly stepNumber: PhraseStepNumber;
  readonly label: string;
}

export const PHRASE_CATEGORIES: readonly PhraseCategoryMeta[] = [
  {
    id: 'collocations',
    label: 'Collocations & Idioms',
    deckName: 'Cụm từ cố định',
    contrastPair: {
      wrongLabel: 'Dịch từng chữ',
      wrongExample: 'I did a lot of mistakes.',
      rightLabel: 'Tự nhiên',
      rightExample: 'I made a lot of mistakes.',
    },
  },
  {
    id: 'phrasal_verbs',
    label: 'Phrasal Verbs',
    deckName: 'Cụm động từ',
    contrastPair: {
      wrongLabel: 'Đúng nhưng cứng',
      wrongExample: 'We postponed the meeting.',
      rightLabel: 'Tự nhiên khi nói',
      rightExample: 'We put off the meeting.',
    },
  },
  {
    id: 'verb_patterns',
    label: 'Verb Patterns',
    deckName: 'Mẫu động từ',
    contrastPair: {
      wrongLabel: 'Sai mẫu',
      wrongExample: 'I avoid to eat late.',
      rightLabel: 'Đúng mẫu',
      rightExample: 'I avoid eating late.',
    },
  },
  {
    id: 'sentence_starters',
    label: 'Sentence Starters',
    deckName: 'Khung mở đầu câu',
    contrastPair: {
      wrongLabel: 'Câu đơn giản',
      wrongExample: 'I think it is bad.',
      rightLabel: 'Khung câu mạch lạc',
      rightExample: 'From my perspective, this trend is largely negative.',
    },
  },
] as const;

export const PHRASE_STUDIO_STEPS: readonly PhraseStepMeta[] = [
  { id: 'learn', stepNumber: 1, label: '1. Học cụm' },
  { id: 'flashcards', stepNumber: 2, label: '2. Lật thẻ' },
  { id: 'practice', stepNumber: 3, label: '3. Luyện tập' },
  { id: 'use', stepNumber: 4, label: '4. Tự đặt câu' },
] as const;

const DEFAULT_PHRASE_CATEGORY: PhraseCategoryMeta = {
  id: 'collocations',
  label: 'Collocations & Idioms',
  deckName: 'Cụm từ cố định',
  contrastPair: {
    wrongLabel: 'Dịch từng chữ',
    wrongExample: 'I did a lot of mistakes.',
    rightLabel: 'Tự nhiên',
    rightExample: 'I made a lot of mistakes.',
  },
};

export function getPhraseCategoryMeta(category: PhraseCategory): PhraseCategoryMeta {
  return PHRASE_CATEGORIES.find((item) => item.id === category) ?? DEFAULT_PHRASE_CATEGORY;
}

export function isPhraseCategory(raw: string | null | undefined): raw is PhraseCategory {
  return (
    raw === 'collocations' ||
    raw === 'phrasal_verbs' ||
    raw === 'verb_patterns' ||
    raw === 'sentence_starters'
  );
}

export interface PhraseModuleSortable {
  readonly group: PhraseCategory;
  readonly assigned_by_teacher_id?: string | null | undefined;
}

export function filterAndSortPhraseModules<T extends PhraseModuleSortable>(
  modules: readonly T[],
  group: PhraseCategory,
): T[] {
  const filtered = modules.filter((mod) => mod.group === group);
  const assigned: T[] = [];
  const rest: T[] = [];
  for (const mod of filtered) {
    if (mod.assigned_by_teacher_id) assigned.push(mod);
    else rest.push(mod);
  }
  return [...assigned, ...rest];
}

export function mergeCompletedPhraseSteps(
  existingSteps: readonly number[] | null | undefined,
  stepToAdd: PhraseStepNumber,
): number[] {
  const set = new Set<number>();
  for (const step of existingSteps ?? []) {
    if (step >= 1 && step <= 4 && Number.isInteger(step)) set.add(step);
  }
  set.add(stepToAdd);
  return [...set].sort((a, b) => a - b);
}

export function computePhraseModuleCompletionPercent(
  completedSteps: readonly number[] | null | undefined,
): number {
  if (!completedSteps || completedSteps.length === 0) return 0;
  const uniqueValid = new Set(
    completedSteps.filter((step) => Number.isInteger(step) && step >= 1 && step <= 4),
  );
  return Math.round((uniqueValid.size / 4) * 100);
}

export interface PhraseExerciseCheckInput {
  readonly kind?: 'choice' | 'fill' | undefined;
  readonly correctAnswer: string;
  readonly acceptedAnswers?: readonly string[] | undefined;
}

export interface PhraseExerciseEvaluation {
  readonly isCorrect: boolean;
  readonly expectedDisplay: string;
  readonly feedbackVi: string;
}

export function evaluatePhraseExerciseAnswer(
  exercise: PhraseExerciseCheckInput,
  userAnswer: string,
): PhraseExerciseEvaluation {
  const expectedDisplay = exercise.correctAnswer.trim();
  const normalizedUser = normalizeEnglishForComparison(userAnswer, { expandContractions: true });
  if (!normalizedUser) {
    return {
      isCorrect: false,
      expectedDisplay,
      feedbackVi: 'Hãy chọn hoặc nhập đáp án trước khi kiểm tra.',
    };
  }

  const candidates = [exercise.correctAnswer, ...(exercise.acceptedAnswers ?? [])]
    .map((candidate) => normalizeEnglishForComparison(candidate, { expandContractions: true }))
    .filter(Boolean);

  const isCorrect = candidates.includes(normalizedUser);
  return {
    isCorrect,
    expectedDisplay,
    feedbackVi: isCorrect ? 'Chính xác.' : `Chưa khớp. Đáp án tự nhiên là "${expectedDisplay}".`,
  };
}

const IRREGULAR_VERB_FORMS: Readonly<Record<string, readonly string[]>> = {
  be: ['am', 'is', 'are', 'was', 'were', 'been', 'being'],
  begin: ['begins', 'began', 'begun', 'beginning'],
  break: ['breaks', 'broke', 'broken', 'breaking'],
  bring: ['brings', 'brought', 'bringing'],
  build: ['builds', 'built', 'building'],
  catch: ['catches', 'caught', 'catching'],
  choose: ['chooses', 'chose', 'chosen', 'choosing'],
  come: ['comes', 'came', 'coming'],
  cut: ['cuts', 'cutting'],
  do: ['does', 'did', 'done', 'doing'],
  draw: ['draws', 'drew', 'drawn', 'drawing'],
  fall: ['falls', 'fell', 'fallen', 'falling'],
  feel: ['feels', 'felt', 'feeling'],
  find: ['finds', 'found', 'finding'],
  get: ['gets', 'got', 'gotten', 'getting'],
  give: ['gives', 'gave', 'given', 'giving'],
  go: ['goes', 'went', 'gone', 'going'],
  grow: ['grows', 'grew', 'grown', 'growing'],
  have: ['has', 'had', 'having'],
  hold: ['holds', 'held', 'holding'],
  keep: ['keeps', 'kept', 'keeping'],
  know: ['knows', 'knew', 'known', 'knowing'],
  lay: ['lays', 'laid', 'laying'],
  lead: ['leads', 'led', 'leading'],
  leave: ['leaves', 'left', 'leaving'],
  let: ['lets', 'letting'],
  lose: ['loses', 'lost', 'losing'],
  make: ['makes', 'made', 'making'],
  meet: ['meets', 'met', 'meeting'],
  pay: ['pays', 'paid', 'paying'],
  put: ['puts', 'putting'],
  run: ['runs', 'ran', 'running'],
  say: ['says', 'said', 'saying'],
  see: ['sees', 'saw', 'seen', 'seeing'],
  send: ['sends', 'sent', 'sending'],
  set: ['sets', 'setting'],
  show: ['shows', 'showed', 'shown', 'showing'],
  speak: ['speaks', 'spoke', 'spoken', 'speaking'],
  spend: ['spends', 'spent', 'spending'],
  stand: ['stands', 'stood', 'standing'],
  take: ['takes', 'took', 'taken', 'taking'],
  tell: ['tells', 'told', 'telling'],
  think: ['thinks', 'thought', 'thinking'],
  turn: ['turns', 'turned', 'turning'],
  win: ['wins', 'won', 'winning'],
  write: ['writes', 'wrote', 'written', 'writing'],
};

function expandWordVariants(baseWord: string): Set<string> {
  const forms = new Set<string>([baseWord]);
  const irregular = IRREGULAR_VERB_FORMS[baseWord];
  if (irregular) {
    for (const form of irregular) forms.add(form);
  }
  forms.add(`${baseWord}s`);
  forms.add(`${baseWord}es`);
  forms.add(`${baseWord}ed`);
  forms.add(`${baseWord}d`);
  forms.add(`${baseWord}ing`);
  if (baseWord.endsWith('e') && baseWord.length > 2) {
    forms.add(`${baseWord.slice(0, -1)}ing`);
  }
  if (baseWord.endsWith('y') && baseWord.length > 2) {
    forms.add(`${baseWord.slice(0, -1)}ies`);
    forms.add(`${baseWord.slice(0, -1)}ied`);
  }
  if (baseWord.length >= 3) {
    const last = baseWord[baseWord.length - 1];
    if (last && 'bdfglmnprt'.includes(last)) {
      forms.add(`${baseWord}${last}ed`);
      forms.add(`${baseWord}${last}ing`);
    }
  }
  return forms;
}

const SKIPPABLE_PHRASE_PLACEHOLDERS = new Set([
  'sb',
  'sth',
  'someone',
  'something',
  'oneself',
  'v',
  'ing',
  'ving',
]);

function sentenceUsesTargetPhrase(
  sentenceTokens: readonly string[],
  targetPhrase: string,
): boolean {
  const cleanedTarget = targetPhrase
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(?:V-ing|to\s+V|sb\/sth|sb|sth)\b/gi, ' ');
  const targetTokens = tokenizeNormalizedWords(cleanedTarget).filter(
    (tok) => !SKIPPABLE_PHRASE_PLACEHOLDERS.has(tok),
  );
  if (targetTokens.length === 0) return sentenceTokens.length > 0;

  const variantSets = targetTokens.map((tok) => expandWordVariants(tok));

  for (let start = 0; start < sentenceTokens.length; start += 1) {
    const firstWord = sentenceTokens[start];
    if (!firstWord || !variantSets[0]?.has(firstWord)) continue;
    let cursor = start + 1;
    let matchedAll = true;
    for (let t = 1; t < variantSets.length; t += 1) {
      const variants = variantSets[t];
      let foundIdx = -1;
      const maxReach = Math.min(sentenceTokens.length - 1, cursor + 2);
      for (let scan = cursor; scan <= maxReach; scan += 1) {
        const candidate = sentenceTokens[scan];
        if (candidate && variants?.has(candidate)) {
          foundIdx = scan;
          break;
        }
      }
      if (foundIdx === -1) {
        matchedAll = false;
        break;
      }
      cursor = foundIdx + 1;
    }
    if (matchedAll) return true;
  }

  return false;
}

export interface LearnerPhraseSentenceEvaluation {
  readonly isValid: boolean;
  readonly usesTargetPhrase: boolean;
  readonly wordCount: number;
  readonly feedbackVi: string;
}

export function evaluateLearnerPhraseSentence(
  sentence: string,
  targetPhrase: string,
): LearnerPhraseSentenceEvaluation {
  const tokens = tokenizeNormalizedWords(sentence, { expandContractions: false });
  const wordCount = tokens.length;

  if (wordCount === 0) {
    return {
      isValid: false,
      usesTargetPhrase: false,
      wordCount: 0,
      feedbackVi: 'Hãy viết một câu hoàn chỉnh có chứa cụm từ mục tiêu.',
    };
  }

  const usesTargetPhrase = sentenceUsesTargetPhrase(tokens, targetPhrase);
  if (wordCount < 4) {
    return {
      isValid: false,
      usesTargetPhrase,
      wordCount,
      feedbackVi: 'Câu còn ngắn. Hãy viết câu hoàn chỉnh tối thiểu 4 từ có ngữ cảnh rõ ràng.',
    };
  }

  if (!usesTargetPhrase) {
    return {
      isValid: false,
      usesTargetPhrase: false,
      wordCount,
      feedbackVi: `Chưa thấy cụm "${targetPhrase}" trong câu của bạn. Hãy đưa cụm từ này vào câu.`,
    };
  }

  return {
    isValid: true,
    usesTargetPhrase: true,
    wordCount,
    feedbackVi: 'Đã dùng đúng cụm mục tiêu. Đối chiếu thêm với câu mẫu bên dưới.',
  };
}

export interface BuildPhraseReviewCardInput {
  readonly enrollmentId: string;
  readonly phrase: string;
  readonly meaningVi: string;
  readonly exampleEn: string;
  readonly exampleVi?: string | null | undefined;
  readonly moduleTitle: string;
  readonly category: PhraseCategory;
}

function shortenPhraseDeckTitle(category: PhraseCategory, moduleTitle: string): string {
  const shortPrefix: Record<PhraseCategory, string> = {
    collocations: 'Cụm từ',
    phrasal_verbs: 'Cụm ĐT',
    verb_patterns: 'Mẫu ĐT',
    sentence_starters: 'Mở đầu',
  };
  const cleanTitle = moduleTitle
    .trim()
    .replace(/^Phân biệt\s+/i, '')
    .replace(/\s+trong giao tiếp hằng ngày$/i, '')
    .replace(/\s+trong công việc$/i, '')
    .replace(/\s+thường gặp$/i, '')
    .trim();
  const full = `${shortPrefix[category]}: ${cleanTitle || moduleTitle.trim()}`;
  if (full.length <= 34) return full;
  return `${full.slice(0, 31).trimEnd()}…`;
}

export function buildPhraseReviewCardPayload(input: BuildPhraseReviewCardInput) {
  const deckName = shortenPhraseDeckTitle(input.category, input.moduleTitle);
  const backParts = [input.meaningVi.trim()];
  if (input.exampleVi?.trim()) {
    backParts.push(`VD: ${input.exampleVi.trim()}`);
  }
  return {
    enrollment_id: input.enrollmentId,
    skill: 'speaking' as const,
    category: 'vocabulary' as const,
    prompt_front: input.phrase.trim().slice(0, 500),
    answer_back: backParts.join(' — ').slice(0, 1000),
    example_sentence: input.exampleEn.trim().slice(0, 500),
    deck_name: deckName,
  };
}
