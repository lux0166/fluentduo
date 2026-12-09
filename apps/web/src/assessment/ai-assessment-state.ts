export type AiPlacementVersion = 'ai-placement-v1' | 'ai-placement-v2';

export type AiQuestionSection =
  'grammar_vocab' | 'cloze' | 'reading_single' | 'reading_double' | 'pragmatics' | 'reading';

export type AiWritingTaskId = 'task1' | 'task2';

export type AiWritingDraftsState = {
  task1: string;
  task2: string;
};

export interface AiExamPartDescriptor {
  id: string;
  partLabel: string;
  label: string;
  sections: readonly AiQuestionSection[];
  isWriting?: boolean;
}

export interface AiPassageItemLike {
  id: string;
  kind: 'cloze' | 'single' | 'double_a' | 'double_b';
  group_key?: string | undefined;
  label: string;
  heading: string;
  body: string;
  translation_vi?: string | undefined;
}

export interface AiReadingPassageFallbackLike {
  label: string;
  heading: string;
  body: string;
  translation_vi?: string | undefined;
}

export type ClozeSegment =
  { type: 'text'; text: string } | { type: 'blank'; number: number; raw: string };

export const AI_SECTION_LABELS_VI: Readonly<Record<AiQuestionSection, string>> = {
  grammar_vocab: 'Ngữ pháp & Từ vựng',
  cloze: 'Điền đoạn văn',
  reading_single: 'Đọc hiểu văn bản đơn',
  reading_double: 'Đọc hiểu văn bản kép',
  pragmatics: 'Giao tiếp tình huống',
  reading: 'Đọc hiểu văn bản',
};

const V2_EXAM_PARTS: readonly AiExamPartDescriptor[] = [
  {
    id: 'part1',
    partLabel: 'Part 1',
    label: 'Ngữ pháp & Từ vựng',
    sections: ['grammar_vocab'],
  },
  {
    id: 'part2',
    partLabel: 'Part 2',
    label: 'Điền đoạn',
    sections: ['cloze'],
  },
  {
    id: 'part3',
    partLabel: 'Part 3',
    label: 'Đọc đơn',
    sections: ['reading_single'],
  },
  {
    id: 'part4',
    partLabel: 'Part 4',
    label: 'Đọc kép & Giao tiếp',
    sections: ['reading_double', 'pragmatics'],
  },
  {
    id: 'part5',
    partLabel: 'Part 5',
    label: 'Viết',
    sections: [],
    isWriting: true,
  },
];

const V1_EXAM_PARTS: readonly AiExamPartDescriptor[] = [
  {
    id: 'grammar_vocab',
    partLabel: 'Part 1',
    label: 'Ngữ pháp & Từ vựng',
    sections: ['grammar_vocab'],
  },
  {
    id: 'reading',
    partLabel: 'Part 2',
    label: 'Đọc hiểu',
    sections: ['reading'],
  },
  {
    id: 'pragmatics',
    partLabel: 'Part 3',
    label: 'Giao tiếp',
    sections: ['pragmatics'],
  },
  {
    id: 'writing',
    partLabel: 'Part 4',
    label: 'Viết',
    sections: [],
    isWriting: true,
  },
];

export function countAiEnglishWords(text: string): number {
  const matches = text.match(/\b(?:[a-zA-Z]{2,}|[aAI])\b/g);
  return matches ? matches.length : 0;
}

export function formatAiExamShortCode(generationId: string): string {
  return generationId.replace(/-/g, '').slice(0, 8).toUpperCase();
}

export function describeAiWritingReadiness(
  wordCount: number,
  minWords: number,
  minRequired = 10,
): 'empty' | 'too_short' | 'minimum_met' | 'target_met' {
  if (wordCount <= 0) return 'empty';
  if (wordCount < minRequired) return 'too_short';
  if (wordCount < minWords) return 'minimum_met';
  return 'target_met';
}

export function getAiExamParts(version: AiPlacementVersion): readonly AiExamPartDescriptor[] {
  return version === 'ai-placement-v2' ? V2_EXAM_PARTS : V1_EXAM_PARTS;
}

export function resolvePartForQuestionSection(
  version: AiPlacementVersion,
  section: AiQuestionSection,
): AiExamPartDescriptor {
  const parts = getAiExamParts(version);
  return (
    parts.find((part) => part.sections.includes(section)) ??
    parts[0] ?? {
      id: 'part1',
      partLabel: 'Part 1',
      label: 'Ngữ pháp & Từ vựng',
      sections: ['grammar_vocab'],
    }
  );
}

export function getReviewSectionFilterLabel(
  version: AiPlacementVersion,
  section: AiQuestionSection,
): string {
  if (version === 'ai-placement-v2') {
    switch (section) {
      case 'grammar_vocab':
        return 'Part 1: Ngữ pháp';
      case 'cloze':
        return 'Part 2: Điền đoạn';
      case 'reading_single':
        return 'Part 3: Đọc đơn';
      case 'reading_double':
        return 'Part 4: Đọc kép';
      case 'pragmatics':
        return 'Part 4: Giao tiếp';
      case 'reading':
        return 'Đọc hiểu';
    }
  }
  switch (section) {
    case 'grammar_vocab':
      return 'Part 1: Ngữ pháp';
    case 'reading':
      return 'Part 2: Đọc hiểu';
    case 'pragmatics':
      return 'Part 3: Giao tiếp';
    case 'cloze':
      return 'Điền đoạn';
    case 'reading_single':
      return 'Đọc đơn';
    case 'reading_double':
      return 'Đọc kép';
  }
}

export function extractClozeBlankNumber(
  prompt: string,
  indexWithinPassage?: number,
): number | null {
  const match = prompt.match(/\[(\d+)\]/);
  if (match?.[1]) {
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  if (indexWithinPassage !== undefined && indexWithinPassage >= 0) {
    return indexWithinPassage + 1;
  }
  return null;
}

export function splitClozePassageBody(body: string): ClozeSegment[] {
  const parts = body.split(/(\[\d+\])/g);
  const segments: ClozeSegment[] = [];
  for (const part of parts) {
    if (!part) continue;
    const blankMatch = part.match(/^\[(\d+)\]$/);
    if (blankMatch?.[1]) {
      segments.push({
        type: 'blank',
        number: Number.parseInt(blankMatch[1], 10),
        raw: part,
      });
    } else {
      segments.push({ type: 'text', text: part });
    }
  }
  return segments;
}

export function initWritingDrafts(session: {
  writing_draft?: string | null | undefined;
  writing_drafts?: { task1?: string | undefined; task2?: string | undefined } | null | undefined;
}): AiWritingDraftsState {
  const rawTask1 = session.writing_drafts?.task1 ?? '';
  const rawTask2 = session.writing_drafts?.task2 ?? '';
  const fallback = session.writing_draft ?? '';
  const task1 = rawTask1.length > 0 || rawTask2.length > 0 ? rawTask1 : fallback;
  return {
    task1: task1.slice(0, 4000),
    task2: rawTask2.slice(0, 4000),
  };
}

export function mergeWritingDraftsLocalWins(
  server: AiWritingDraftsState,
  local: AiWritingDraftsState,
): AiWritingDraftsState {
  return {
    task1: (local.task1.length > 0 ? local.task1 : server.task1).slice(0, 4000),
    task2: (local.task2.length > 0 ? local.task2 : server.task2).slice(0, 4000),
  };
}

export function combineWritingDraftsForCompat(drafts: AiWritingDraftsState, isV2: boolean): string {
  if (!isV2 || drafts.task2.trim().length === 0) {
    return drafts.task1.slice(0, 4000);
  }
  if (drafts.task1.trim().length === 0) {
    return drafts.task2.slice(0, 4000);
  }
  return `[Task 1]\n${drafts.task1.trim()}\n\n[Task 2]\n${drafts.task2.trim()}`.slice(0, 4000);
}

export function countCompletedWritingTasks(
  drafts: AiWritingDraftsState,
  minRequiredPerTask = 15,
): number {
  let completed = 0;
  if (countAiEnglishWords(drafts.task1) >= minRequiredPerTask) completed += 1;
  if (countAiEnglishWords(drafts.task2) >= minRequiredPerTask) completed += 1;
  return completed;
}

export function resolvePassagesForQuestion<T extends AiPassageItemLike>(
  exam: {
    passages?: readonly T[] | undefined;
    reading_passage?: AiReadingPassageFallbackLike | undefined;
  },
  question: {
    section: AiQuestionSection;
    passage_id?: string | undefined;
  },
): AiPassageItemLike[] {
  const passages = exam.passages ?? [];

  if (question.section === 'reading_double') {
    const anchor =
      (question.passage_id ? passages.find((p) => p.id === question.passage_id) : undefined) ??
      passages.find((p) => p.kind === 'double_a');
    if (anchor?.group_key) {
      const grouped = passages.filter((p) => p.group_key === anchor.group_key);
      if (grouped.length > 0) {
        return [...grouped].sort((a, b) => {
          if (a.kind === 'double_a' && b.kind !== 'double_a') return -1;
          if (b.kind === 'double_a' && a.kind !== 'double_a') return 1;
          return 0;
        });
      }
    }
    const doubles = passages.filter((p) => p.kind === 'double_a' || p.kind === 'double_b');
    if (doubles.length > 0) return [...doubles];
  }

  if (question.passage_id) {
    const exact = passages.find((p) => p.id === question.passage_id);
    if (exact) return [exact];
  }

  if (question.section === 'cloze') {
    const firstCloze = passages.find((p) => p.kind === 'cloze');
    if (firstCloze) return [firstCloze];
  }

  if (question.section === 'reading_single' || question.section === 'reading') {
    const firstSingle = passages.find((p) => p.kind === 'single');
    if (firstSingle) return [firstSingle];
    if (exam.reading_passage) {
      return [
        {
          id: 'p_v1_reading',
          kind: 'single',
          label: exam.reading_passage.label,
          heading: exam.reading_passage.heading,
          body: exam.reading_passage.body,
          ...(exam.reading_passage.translation_vi !== undefined
            ? { translation_vi: exam.reading_passage.translation_vi }
            : {}),
        },
      ];
    }
  }

  return [];
}
