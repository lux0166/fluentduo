import { createHash, randomInt } from 'node:crypto';
import type { QuickCheckBlueprint } from './assessment.schemas';
import { quickCheckBlueprintIds } from './assessment.schemas';
import { DEEP_LISTENING_GROUPS, DEEP_LISTENING_QUESTIONS } from './bank/deep-listening-bank';
import { DEEP_READING_GROUPS, DEEP_READING_QUESTIONS } from './bank/deep-reading-bank';
import type {
  DeepCefrDiagnostic,
  DeepCefrLevel,
  DeepDiagnosticResult,
  DeepExamSnapshot,
  DeepExamView,
  DeepGroupView,
  DeepOptionKey,
  DeepPartDiagnostic,
  DeepPartMetaView,
  DeepPartNumber,
  DeepQuestionOptionView,
  DeepQuestionRecord,
  DeepQuestionView,
  DeepStimulusGroupRecord,
} from './deep-assessment.types';
import type { ConversationProposal } from './first-conversation.schemas';

export const DEEP_BLUEPRINT_ID = 'deep-placement-v1' as const;
export const DEEP_BANK_VERSION = 'deep-v1' as const;
export const DEEP_RECOMMENDED_MINUTES = 25;

export const DEEP_PART_META: Readonly<
  Record<DeepPartNumber, Omit<DeepPartMetaView, 'question_count'>>
> = {
  1: {
    part: 1,
    skill: 'listening',
    title: 'Part 1 · Mô tả tranh',
    instruction: 'Quan sát ảnh, nghe 4 câu mô tả (A–D) và chọn câu mô tả chính xác nhất.',
  },
  2: {
    part: 2,
    skill: 'listening',
    title: 'Part 2 · Hỏi – Đáp',
    instruction: 'Nghe một câu hỏi và 3 phản hồi (A–C), chọn câu phản hồi tự nhiên nhất.',
  },
  3: {
    part: 3,
    skill: 'listening',
    title: 'Part 3 · Hội thoại ngắn',
    instruction: 'Nghe đoạn hội thoại giữa hai người và trả lời 3 câu hỏi đi kèm.',
  },
  4: {
    part: 4,
    skill: 'listening',
    title: 'Part 4 · Bài nói ngắn',
    instruction: 'Nghe thông báo hoặc bài nói ngắn và trả lời 3 câu hỏi đi kèm.',
  },
  5: {
    part: 5,
    skill: 'reading',
    title: 'Part 5 · Hoàn thành câu',
    instruction: 'Chọn từ hoặc cụm từ phù hợp nhất về ngữ pháp và từ vựng để điền vào chỗ trống.',
  },
  6: {
    part: 6,
    skill: 'reading',
    title: 'Part 6 · Điền đoạn văn',
    instruction:
      'Đọc đoạn thông báo hoặc email và chọn phương án khớp ngữ cảnh cho từng chỗ trống.',
  },
  7: {
    part: 7,
    skill: 'reading',
    title: 'Part 7 · Đọc hiểu văn bản',
    instruction: 'Đọc văn bản đơn và văn bản kép, đối chiếu dẫn chứng để chọn câu trả lời đúng.',
  },
};

const ALL_GROUPS: readonly DeepStimulusGroupRecord[] = [
  ...DEEP_LISTENING_GROUPS,
  ...DEEP_READING_GROUPS,
];
const ALL_QUESTIONS: readonly DeepQuestionRecord[] = [
  ...DEEP_LISTENING_QUESTIONS,
  ...DEEP_READING_QUESTIONS,
];

const GROUP_BY_ID = new Map<string, DeepStimulusGroupRecord>(ALL_GROUPS.map((g) => [g.groupId, g]));
const QUESTION_BY_ID = new Map<string, DeepQuestionRecord>(ALL_QUESTIONS.map((q) => [q.id, q]));
const QUESTIONS_BY_GROUP = new Map<string, DeepQuestionRecord[]>();
for (const q of ALL_QUESTIONS) {
  const list = QUESTIONS_BY_GROUP.get(q.groupId) ?? [];
  list.push(q);
  QUESTIONS_BY_GROUP.set(q.groupId, list);
}

const PERM_4: readonly (readonly [DeepOptionKey, DeepOptionKey, DeepOptionKey, DeepOptionKey])[] = [
  ['a', 'b', 'c', 'd'],
  ['a', 'b', 'd', 'c'],
  ['a', 'c', 'b', 'd'],
  ['a', 'c', 'd', 'b'],
  ['a', 'd', 'b', 'c'],
  ['a', 'd', 'c', 'b'],
  ['b', 'a', 'c', 'd'],
  ['b', 'a', 'd', 'c'],
  ['b', 'c', 'a', 'd'],
  ['b', 'c', 'd', 'a'],
  ['b', 'd', 'a', 'c'],
  ['b', 'd', 'c', 'a'],
  ['c', 'a', 'b', 'd'],
  ['c', 'a', 'd', 'b'],
  ['c', 'b', 'a', 'd'],
  ['c', 'b', 'd', 'a'],
  ['c', 'd', 'a', 'b'],
  ['c', 'd', 'b', 'a'],
  ['d', 'a', 'b', 'c'],
  ['d', 'a', 'c', 'b'],
  ['d', 'b', 'a', 'c'],
  ['d', 'b', 'c', 'a'],
  ['d', 'c', 'a', 'b'],
  ['d', 'c', 'b', 'a'],
];

const DISPLAY_KEYS_4: readonly DeepOptionKey[] = ['a', 'b', 'c', 'd'];
const DISPLAY_KEYS_3: readonly DeepOptionKey[] = ['a', 'b', 'c'];

function pickLeastUsed<T extends string>(
  pool: readonly T[],
  count: number,
  usage: ReadonlyMap<string, number>,
  nextInt: (maxExclusive: number) => number,
): T[] {
  const remaining = [...pool];
  const picked: T[] = [];
  for (let i = 0; i < count && remaining.length > 0; i++) {
    let minUsage = Number.POSITIVE_INFINITY;
    for (const id of remaining) {
      const u = usage.get(id) ?? 0;
      if (u < minUsage) minUsage = u;
    }
    const candidates = remaining.filter((id) => (usage.get(id) ?? 0) === minUsage);
    const chosen = candidates[nextInt(candidates.length)] ?? candidates[0];
    if (!chosen) break;
    picked.push(chosen);
    const idx = remaining.indexOf(chosen);
    if (idx >= 0) remaining.splice(idx, 1);
  }
  return picked;
}

function pickSpeakingForm(
  usage: ReadonlyMap<QuickCheckBlueprint, number>,
  nextInt: (maxExclusive: number) => number,
): QuickCheckBlueprint {
  const counts = quickCheckBlueprintIds.map((id) => usage.get(id) ?? 0);
  const minCount = Math.min(...counts);
  const candidates = quickCheckBlueprintIds.filter((id) => (usage.get(id) ?? 0) === minCount);
  return candidates[nextInt(candidates.length)] ?? candidates[0] ?? 'quick-check-v1';
}

/**
 * Assembles a frozen 40-question, 7-Part deep placement exam snapshot with strict CEFR stratification
 * (10 A1–A2, 14 B1, 11 B2, 5 C1), contiguous multi-question groups, and least-used anti-duplicate balancing.
 */
export function assembleDeepExamSnapshot(
  recentGroupUsage: ReadonlyMap<string, number>,
  seed: string,
  speakingUsage: ReadonlyMap<QuickCheckBlueprint, number>,
  nextInt: (maxExclusive: number) => number = (max) => randomInt(max),
): DeepExamSnapshot {
  const part1Pool = DEEP_LISTENING_GROUPS.filter((g) => g.part === 1).map((g) => g.groupId);
  const part2A2Pool = DEEP_LISTENING_QUESTIONS.filter((q) => q.part === 2 && q.cefr === 'A2').map(
    (q) => q.groupId,
  );
  const part2B1Pool = DEEP_LISTENING_QUESTIONS.filter((q) => q.part === 2 && q.cefr === 'B1').map(
    (q) => q.groupId,
  );
  const part3Pool = DEEP_LISTENING_GROUPS.filter((g) => g.part === 3).map((g) => g.groupId);
  const part4Groups = DEEP_LISTENING_GROUPS.filter((g) => g.part === 4);
  const part4WithC1 = part4Groups
    .filter((g) => (QUESTIONS_BY_GROUP.get(g.groupId) ?? []).some((q) => q.cefr === 'C1'))
    .map((g) => g.groupId);
  const part4NoC1 = part4Groups
    .filter((g) => !(QUESTIONS_BY_GROUP.get(g.groupId) ?? []).some((q) => q.cefr === 'C1'))
    .map((g) => g.groupId);

  const part5LowPool = DEEP_READING_QUESTIONS.filter(
    (q) => q.part === 5 && (q.cefr === 'A1' || q.cefr === 'A2'),
  ).map((q) => q.groupId);
  const part5B1Pool = DEEP_READING_QUESTIONS.filter((q) => q.part === 5 && q.cefr === 'B1').map(
    (q) => q.groupId,
  );
  const part5B2Pool = DEEP_READING_QUESTIONS.filter((q) => q.part === 5 && q.cefr === 'B2').map(
    (q) => q.groupId,
  );
  const part5C1Pool = DEEP_READING_QUESTIONS.filter((q) => q.part === 5 && q.cefr === 'C1').map(
    (q) => q.groupId,
  );

  const part6Pool = DEEP_READING_GROUPS.filter((g) => g.part === 6).map((g) => g.groupId);
  const part7SinglePool = DEEP_READING_GROUPS.filter(
    (g) => g.part === 7 && g.passages?.length === 1,
  ).map((g) => g.groupId);
  const part7DoublePool = DEEP_READING_GROUPS.filter(
    (g) => g.part === 7 && g.passages?.length === 2,
  ).map((g) => g.groupId);

  const selectedGroups = [
    ...pickLeastUsed(part1Pool, 3, recentGroupUsage, nextInt),
    ...pickLeastUsed(part2A2Pool, 2, recentGroupUsage, nextInt),
    ...pickLeastUsed(part2B1Pool, 3, recentGroupUsage, nextInt),
    ...pickLeastUsed(part3Pool, 2, recentGroupUsage, nextInt),
    ...pickLeastUsed(part4NoC1, 1, recentGroupUsage, nextInt),
    ...pickLeastUsed(part4WithC1, 1, recentGroupUsage, nextInt),
    ...pickLeastUsed(part5LowPool, 3, recentGroupUsage, nextInt),
    ...pickLeastUsed(part5B1Pool, 2, recentGroupUsage, nextInt),
    ...pickLeastUsed(part5B2Pool, 2, recentGroupUsage, nextInt),
    ...pickLeastUsed(part5C1Pool, 1, recentGroupUsage, nextInt),
    ...pickLeastUsed(part6Pool, 1, recentGroupUsage, nextInt),
    ...pickLeastUsed(part7SinglePool, 1, recentGroupUsage, nextInt),
    ...pickLeastUsed(part7DoublePool, 1, recentGroupUsage, nextInt),
  ];

  const itemIds: string[] = [];
  for (const gid of selectedGroups) {
    const qs = QUESTIONS_BY_GROUP.get(gid) ?? [];
    for (const q of qs) {
      itemIds.push(q.id);
    }
  }

  return {
    bank_version: DEEP_BANK_VERSION,
    seed,
    speaking_form: pickSpeakingForm(speakingUsage, nextInt),
    group_ids: selectedGroups,
    item_ids: itemIds,
  };
}

function optionPermutationFor(
  question: DeepQuestionRecord,
  studentId: string,
  seed: string,
): readonly DeepOptionKey[] {
  // CRITICAL: Parts 1 & 2 are audio-only where spoken audio reads "(A)... (B)... (C)... (D)...".
  // Never permute keys for audioOnlyOptions so spoken letters always match displayed radio buttons.
  if (question.audioOnlyOptions) {
    return question.part === 2 ? DISPLAY_KEYS_3 : DISPLAY_KEYS_4;
  }
  const digest = createHash('sha256').update(`${studentId}:${seed}:${question.id}`).digest();
  const idx = (digest[0] ?? 0) % PERM_4.length;
  return PERM_4[idx] ?? DISPLAY_KEYS_4;
}

export function isValidDeepOptionForQuestion(questionId: string, option: DeepOptionKey): boolean {
  const q = QUESTION_BY_ID.get(questionId);
  if (!q) return false;
  return q.part === 2 ? option !== 'd' : true;
}

export function expectedAnswersForDeepExam(
  snapshot: DeepExamSnapshot,
  studentId: string,
): Record<string, DeepOptionKey> {
  const mapped: Record<string, DeepOptionKey> = {};
  for (const itemId of snapshot.item_ids) {
    const q = QUESTION_BY_ID.get(itemId);
    if (!q) continue;
    const perm = optionPermutationFor(q, studentId, snapshot.seed);
    const displayedKeys = q.part === 2 ? DISPLAY_KEYS_3 : DISPLAY_KEYS_4;
    const pos = perm.indexOf(q.correctAnswer);
    mapped[itemId] = displayedKeys[pos >= 0 ? pos : 0] ?? 'a';
  }
  return mapped;
}

function extractPart2SpokenQuestion(group?: DeepStimulusGroupRecord): string | undefined {
  if (!group || group.part !== 2 || !group.transcriptEn) return undefined;
  const firstLine = group.transcriptEn.split('\n').find((line) => /^Q:\s*/.test(line.trim()));
  return firstLine ? firstLine.trim().replace(/^Q:\s*/, '') : undefined;
}

function interpolatePart6Markers(text: string, questionOrderIndices: readonly number[]): string {
  return text.replace(/\{\{(\d+)\}\}/g, (match, rawIdx: string) => {
    const pos = Number(rawIdx) - 1;
    const num = questionOrderIndices[pos];
    return typeof num === 'number' ? `[${num}]` : match;
  });
}

/**
 * Projects a frozen exam snapshot into a safe learner DTO.
 * When revealReview is false, strips all answer keys, transcripts, translations, explanations,
 * Part 2 spoken English question stems, and spoken option texts for Parts 1–2.
 */
export function presentDeepExamForLearner(
  snapshot: DeepExamSnapshot,
  studentId: string,
  revealReview: boolean,
  responses: Readonly<Record<string, DeepOptionKey>> = {},
): DeepExamView {
  const expected = revealReview ? expectedAnswersForDeepExam(snapshot, studentId) : null;
  const partCounts = new Map<DeepPartNumber, number>();
  const questions: DeepQuestionView[] = [];
  const seenGroupIds: string[] = [];
  const seenGroupSet = new Set<string>();
  const groupQuestionIndices = new Map<string, number[]>();

  for (const itemId of snapshot.item_ids) {
    const q = QUESTION_BY_ID.get(itemId);
    if (!q) continue;
    const orderIndex = questions.length + 1;
    if (!seenGroupSet.has(q.groupId)) {
      seenGroupSet.add(q.groupId);
      seenGroupIds.push(q.groupId);
    }
    const gIndices = groupQuestionIndices.get(q.groupId) ?? [];
    gIndices.push(orderIndex);
    groupQuestionIndices.set(q.groupId, gIndices);
    partCounts.set(q.part, (partCounts.get(q.part) ?? 0) + 1);

    const perm = optionPermutationFor(q, studentId, snapshot.seed);
    const displayedKeys = q.part === 2 ? DISPLAY_KEYS_3 : DISPLAY_KEYS_4;
    const options: DeepQuestionOptionView[] = displayedKeys.map((displayKey, idx) => {
      const sourceKey = perm[idx] ?? displayKey;
      const text = q.audioOnlyOptions && !revealReview ? '' : (q.options[sourceKey] ?? '');
      return { key: displayKey, text };
    });

    const promptText =
      q.part === 6 ? q.prompt.replace(/\{\{\d+\}\}/g, `[${orderIndex}]`) : q.prompt;

    const qView: DeepQuestionView = {
      id: q.id,
      order_index: orderIndex,
      part: q.part,
      skill: q.skill,
      group_id: q.groupId,
      cefr: q.cefr,
      prompt: promptText,
      audio_only_options: q.audioOnlyOptions,
      options,
    };

    if (revealReview && expected) {
      const correct = expected[q.id] ?? 'a';
      const userAnswer = responses[q.id] ?? null;
      const spokenPromptEn =
        q.part === 2 ? extractPart2SpokenQuestion(GROUP_BY_ID.get(q.groupId)) : undefined;
      qView.review = {
        user_answer: userAnswer,
        correct_answer: correct,
        is_correct: userAnswer === correct,
        explanation_vi: q.explanationVi,
        ...(spokenPromptEn && { spoken_prompt_en: spokenPromptEn }),
      };
    }

    questions.push(qView);
  }

  const groups: DeepGroupView[] = [];
  for (const gid of seenGroupIds) {
    const g = GROUP_BY_ID.get(gid);
    if (!g) continue;
    const orderIndices = groupQuestionIndices.get(gid) ?? [];
    const groupView: DeepGroupView = {
      group_id: g.groupId,
      part: g.part,
      skill: g.skill,
      title: g.title,
      ...(g.audioPath && { audio_path: g.audioPath }),
      ...(g.imagePath && { image_path: g.imagePath }),
      ...(g.imagePath && {
        image_alt: revealReview ? (g.imageAlt ?? g.title) : `Ảnh minh họa ${g.title}`,
      }),
      ...(g.passages && {
        passages: g.passages.map((p) => ({
          ...p,
          body: g.part === 6 ? interpolatePart6Markers(p.body, orderIndices) : p.body,
        })),
      }),
      ...(revealReview && g.transcriptEn && { transcript_en: g.transcriptEn }),
      ...(revealReview && g.translationVi && { translation_vi: g.translationVi }),
    };
    groups.push(groupView);
  }

  const parts: DeepPartMetaView[] = ([1, 2, 3, 4, 5, 6, 7] as const).map((p) => ({
    ...DEEP_PART_META[p],
    question_count: partCounts.get(p) ?? 0,
  }));

  return {
    bank_version: snapshot.bank_version,
    recommended_minutes: DEEP_RECOMMENDED_MINUTES,
    total_questions: questions.length,
    parts,
    groups,
    questions,
  };
}

export function calibrateIndicativeBand(
  totalPercent: number,
  cefrBreakdown: readonly DeepCefrDiagnostic[],
): DeepCefrLevel {
  const byBand = new Map(cefrBreakdown.map((b) => [b.band, b]));
  const c1 = byBand.get('C1');
  const b2 = byBand.get('B2');
  const b1 = byBand.get('B1');
  const a1a2 = byBand.get('A1_A2');
  const hasFoundation = Boolean(a1a2 && a1a2.total > 0);

  const upperTotal = (b2?.total ?? 0) + (c1?.total ?? 0);
  const upperCorrect = (b2?.correct ?? 0) + (c1?.correct ?? 0);
  const upperPct = upperTotal > 0 ? Math.round((upperCorrect / upperTotal) * 100) : 0;

  const midUpTotal = (b1?.total ?? 0) + upperTotal;
  const midUpCorrect = (b1?.correct ?? 0) + upperCorrect;
  const midUpPct = midUpTotal > 0 ? Math.round((midUpCorrect / midUpTotal) * 100) : 0;

  const a1a2Pct = a1a2 && a1a2.total > 0 ? a1a2.percent : 0;
  const b1Pct = b1 && b1.total > 0 ? b1.percent : 0;
  const b2Pct = b2 && b2.total > 0 ? b2.percent : 0;
  const c1Pct = c1 && c1.total > 0 ? c1.percent : 0;

  if (totalPercent >= 85 && upperPct >= 75 && c1Pct >= 60) return 'C1';
  if (totalPercent >= 70 && (b2Pct >= 55 || upperPct >= 55)) return 'B2';
  if (totalPercent >= 50 && (b1Pct >= 45 || midUpPct >= 45)) return 'B1';
  if (totalPercent >= 30 && (!hasFoundation || a1a2Pct >= 50)) return 'A2';
  return 'A1';
}

export function scoreDeepAssessment(
  snapshot: DeepExamSnapshot,
  studentId: string,
  responses: Readonly<Record<string, DeepOptionKey>>,
  elapsedSeconds: number,
): DeepDiagnosticResult {
  const expected = expectedAnswersForDeepExam(snapshot, studentId);
  const partStats = new Map<DeepPartNumber, { correct: number; total: number }>();
  const cefrStats = new Map<DeepCefrDiagnostic['band'], { correct: number; total: number }>([
    ['A1_A2', { correct: 0, total: 0 }],
    ['B1', { correct: 0, total: 0 }],
    ['B2', { correct: 0, total: 0 }],
    ['C1', { correct: 0, total: 0 }],
  ]);

  let listeningCorrect = 0;
  let listeningTotal = 0;
  let readingCorrect = 0;
  let readingTotal = 0;

  for (const itemId of snapshot.item_ids) {
    const q = QUESTION_BY_ID.get(itemId);
    if (!q) continue;
    const isCorrect = responses[itemId] !== undefined && responses[itemId] === expected[itemId];

    if (q.skill === 'listening') {
      listeningTotal += 1;
      if (isCorrect) listeningCorrect += 1;
    } else {
      readingTotal += 1;
      if (isCorrect) readingCorrect += 1;
    }

    const pStat = partStats.get(q.part) ?? { correct: 0, total: 0 };
    pStat.total += 1;
    if (isCorrect) pStat.correct += 1;
    partStats.set(q.part, pStat);

    const bandKey: DeepCefrDiagnostic['band'] =
      q.cefr === 'A1' || q.cefr === 'A2' ? 'A1_A2' : q.cefr;
    const cStat = cefrStats.get(bandKey) ?? { correct: 0, total: 0 };
    cStat.total += 1;
    if (isCorrect) cStat.correct += 1;
    cefrStats.set(bandKey, cStat);
  }

  const totalQuestions = listeningTotal + readingTotal;
  const totalCorrect = listeningCorrect + readingCorrect;
  const totalPercent = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;

  const partBreakdown: DeepPartDiagnostic[] = ([1, 2, 3, 4, 5, 6, 7] as const).map((part) => {
    const stat = partStats.get(part) ?? { correct: 0, total: 0 };
    return {
      part,
      skill: DEEP_PART_META[part].skill,
      label: DEEP_PART_META[part].title,
      correct: stat.correct,
      total: stat.total,
      percent: stat.total > 0 ? Math.round((stat.correct / stat.total) * 100) : 0,
    };
  });

  const cefrBreakdown: DeepCefrDiagnostic[] = (['A1_A2', 'B1', 'B2', 'C1'] as const).map((band) => {
    const stat = cefrStats.get(band) ?? { correct: 0, total: 0 };
    return {
      band,
      correct: stat.correct,
      total: stat.total,
      percent: stat.total > 0 ? Math.round((stat.correct / stat.total) * 100) : 0,
    };
  });

  const sortedByPerf = [...partBreakdown].filter((p) => p.total > 0);
  const priorityGapRows = [...sortedByPerf]
    .sort((a, b) => a.percent - b.percent || a.part - b.part)
    .filter((p) => p.percent < 80)
    .slice(0, 2);
  const priorityGaps = priorityGapRows.map((p) => p.part);
  const gapSet = new Set<DeepPartNumber>(priorityGaps);
  const minGapPercent = priorityGapRows[0]?.percent ?? -1;

  const strengths = [...sortedByPerf]
    .sort((a, b) => b.percent - a.percent || a.part - b.part)
    .filter(
      (p) =>
        p.percent >= 60 &&
        !gapSet.has(p.part) &&
        (priorityGapRows.length === 0 || p.percent > minGapPercent),
    )
    .slice(0, 2)
    .map((p) => p.part);

  return {
    bank_version: snapshot.bank_version,
    total_correct: totalCorrect,
    total_questions: totalQuestions,
    total_percent: totalPercent,
    listening_correct: listeningCorrect,
    listening_total: listeningTotal,
    reading_correct: readingCorrect,
    reading_total: readingTotal,
    indicative_band: calibrateIndicativeBand(totalPercent, cefrBreakdown),
    evidence_disclaimer: 'preliminary_pending_teacher_confirmation',
    elapsed_seconds: Math.max(0, Math.min(7200, Math.round(elapsedSeconds))),
    part_breakdown: partBreakdown,
    cefr_breakdown: cefrBreakdown,
    strengths,
    priority_gaps: priorityGaps,
  };
}

const PART_COACHING_TIP: Readonly<Record<DeepPartNumber, string>> = {
  1: 'Kết quả Part 1 (Nghe mô tả tranh) cho thấy bạn nên củng cố động từ hành động và giới từ vị trí trong tình huống công sở.',
  2: 'Kết quả Part 2 (Nghe hỏi – đáp) cho thấy cần luyện thêm phản xạ câu hỏi Wh- và câu trả lời gián tiếp không lặp từ.',
  3: 'Kết quả Part 3 (Nghe hội thoại) cho thấy bạn nên luyện đọc lướt câu hỏi trước khi nghe và ghi nhanh lý do – bước tiếp theo.',
  4: 'Kết quả Part 4 (Nghe bài nói ngắn) cho thấy nên rèn kỹ năng bắt từ khóa mục đích và thông tin điều kiện trong thông báo dài.',
  5: 'Kết quả Đọc Part 5 cho thấy nên ưu tiên củng cố ngữ pháp lõi (từ loại, liên từ, thì động từ) và collocation công việc.',
  6: 'Kết quả Đọc Part 6 cho thấy nên luyện thêm liên kết mạch văn và chọn câu nối phù hợp ngữ cảnh email/thông báo.',
  7: 'Kết quả Đọc Part 7 cho thấy bạn cần luyện kỹ thuật đọc lướt tìm dẫn chứng và đối chiếu chéo thông tin giữa hai văn bản.',
};

export function applyDeepEvidence(
  proposal: ConversationProposal,
  contextVersion: number,
  diagnostic: DeepDiagnosticResult,
  revision: number,
  speakingCriteria?: {
    task: 'observed' | 'needs_practice' | 'insufficient';
    organization: 'observed' | 'needs_practice' | 'insufficient';
    intelligibility: 'observed' | 'needs_practice' | 'insufficient';
  } | null,
): ConversationProposal {
  const mode = speakingCriteria
    ? ('deep_diagnostic_speaking' as const)
    : ('deep_diagnostic' as const);
  const weakestPart = diagnostic.priority_gaps[0];
  let tip = weakestPart ? PART_COACHING_TIP[weakestPart] : '';

  if (!tip && speakingCriteria?.task === 'needs_practice') {
    tip =
      'Từ phần Nói, bài đầu ưu tiên trả lời đúng trọng tâm. Bắt đầu bằng một câu trả lời trực tiếp trước khi thêm chi tiết.';
  } else if (!tip && speakingCriteria?.organization === 'needs_practice') {
    tip = 'Từ phần Nói, bài đầu hỗ trợ sắp xếp ý. Dùng khung ý chính → ví dụ → kết luận.';
  } else if (!tip && speakingCriteria?.intelligibility === 'needs_practice') {
    tip =
      'Từ phần Nói, bài đầu hỗ trợ độ dễ hiểu. Hãy chia câu thành cụm ngắn và ngắt nghỉ giữa các ý.';
  }

  const summaryNote = `Mức ước lượng sơ bộ ${diagnostic.indicative_band} (${diagnostic.total_correct}/${diagnostic.total_questions} câu Nghe–Đọc).`;
  const lead = tip ? `${summaryNote} ${tip}` : summaryNote;
  const first = proposal.activities[0];

  return {
    ...proposal,
    reason: `${lead} ${proposal.reason}`,
    ...(first && {
      activities: [
        { ...first, instruction: `${tip || summaryNote} ${first.instruction}` },
        ...proposal.activities.slice(1),
      ],
    }),
    basis: { mode, context_version: contextVersion, assessment_revision: revision },
  };
}
