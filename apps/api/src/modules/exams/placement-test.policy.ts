import type { Skill } from '../learning/learning.public';
import type { CefrLevel, ExamOption, ExamQuestionType, ExamTrack } from './exams.dto';
import { normalizeShortAnswer, type ExamQuestionRecord } from './exams.policy';
import type {
  PlacementEstimatedLevel,
  PlacementTargetLevel,
  PlacementTrack,
} from './placement-test.dto';

export interface PlacementPaperCandidate {
  id: string;
  title: string;
  exam_track: ExamTrack;
  cefr_level: CefrLevel;
  content_r2_key: string | null;
  loaded_from_r2: boolean;
  questions: ExamQuestionRecord[];
}

export interface SelectedPlacementQuestion {
  id: string;
  paper_id: string;
  paper_title: string;
  order_index: number;
  cefr_level: CefrLevel;
  skill: Skill;
  question_type: ExamQuestionType;
  passage: string | null;
  prompt: string;
  options: ExamOption[];
  correct_answer: string;
  explanation: string;
  points: number;
  r2_key: string | null;
  loaded_from_r2: boolean;
}

export interface PlacementTrackConfig {
  title: string;
  subtitle: string;
  estimatedMinutes: number;
  preferredCefr: readonly CefrLevel[];
  preferredTracks: readonly ExamTrack[];
}

export const PLACEMENT_TRACK_META: Readonly<Record<PlacementTrack, PlacementTrackConfig>> = {
  general: {
    title: 'General English · Kiểm tra tổng quát',
    subtitle: 'Đánh giá nền tảng đọc hiểu, ngữ pháp và phản xạ câu từ A1 đến C1.',
    estimatedMinutes: 12,
    preferredCefr: ['A1', 'A2', 'B1', 'B2', 'C1'],
    preferredTracks: ['cefr', 'general'],
  },
  schools: {
    title: 'For Schools · Nền tảng học thuật',
    subtitle: 'Kiểm tra khả năng đọc hiểu văn bản chuẩn, từ vựng và chia thì từ A1 đến B1.',
    estimatedMinutes: 10,
    preferredCefr: ['A1', 'A2', 'B1'],
    preferredTracks: ['cefr', 'general'],
  },
  business: {
    title: 'Business English · Tiếng Anh công việc',
    subtitle: 'Đánh giá đọc hiểu email, thông báo công sở và diễn đạt tình huống từ A2 đến C2.',
    estimatedMinutes: 12,
    preferredCefr: ['A2', 'B1', 'B2', 'C1', 'C2'],
    preferredTracks: ['general', 'cefr', 'toeic'],
  },
  ielts: {
    title: 'IELTS & Exam · Chuẩn chứng chỉ quốc tế',
    subtitle: 'Thử thách đọc hiểu phân tích số liệu, suy luận học thuật và sửa câu từ B1 đến C2.',
    estimatedMinutes: 15,
    preferredCefr: ['B1', 'B2', 'C1', 'C2'],
    preferredTracks: ['ielts', 'cefr', 'toeic'],
  },
};

const CEFR_RANK: Readonly<Record<CefrLevel, number>> = {
  A1: 1,
  A2: 2,
  B1: 3,
  B2: 4,
  C1: 5,
  C2: 6,
};

const TARGET_LEVEL_BY_ESTIMATED: Readonly<Record<PlacementEstimatedLevel, PlacementTargetLevel>> = {
  A1: 'A2',
  A2: 'B1',
  B1: 'B2',
  B2: 'C1',
};

function isAutoGradableQuestion(q: ExamQuestionRecord): boolean {
  return (
    (q.question_type === 'mcq' ||
      q.question_type === 'true_false' ||
      q.question_type === 'short_answer') &&
    typeof q.correct_answer === 'string' &&
    q.correct_answer.trim().length > 0 &&
    q.prompt.trim() !== '[R2]'
  );
}

/** Selects up to maxQuestions deterministic questions from R2/DB bank papers matching the placement track. */
export function selectPlacementQuestions(
  candidates: readonly PlacementPaperCandidate[],
  track: PlacementTrack,
  maxQuestions = 12,
): SelectedPlacementQuestion[] {
  const meta = PLACEMENT_TRACK_META[track];
  const preferredCefrSet = new Set<CefrLevel>(meta.preferredCefr);

  const prioritized = candidates
    .map((paper) => {
      const cefrIndex = meta.preferredCefr.indexOf(paper.cefr_level);
      const trackIndex = meta.preferredTracks.indexOf(paper.exam_track);
      const inRange = preferredCefrSet.has(paper.cefr_level);
      const rank =
        (paper.content_r2_key ? 1000 : 0) +
        (inRange ? 500 : 0) +
        (trackIndex >= 0 ? (meta.preferredTracks.length - trackIndex) * 50 : 0) +
        (cefrIndex >= 0 ? meta.preferredCefr.length - cefrIndex : 0);
      return { paper, rank };
    })
    .filter(({ paper }) => paper.questions.some(isAutoGradableQuestion))
    .sort((a, b) => {
      const rankDiff = b.rank - a.rank;
      if (rankDiff !== 0) return rankDiff;
      const cefrDiff = CEFR_RANK[a.paper.cefr_level] - CEFR_RANK[b.paper.cefr_level];
      if (cefrDiff !== 0) return cefrDiff;
      return a.paper.id.localeCompare(b.paper.id);
    });

  const matchingOnly = prioritized.filter((entry) => preferredCefrSet.has(entry.paper.cefr_level));
  const pool = matchingOnly.length > 0 ? matchingOnly : prioritized;

  const r2Preferred = pool.filter((entry) => entry.paper.content_r2_key !== null);
  const chosenPool = r2Preferred.length >= 2 ? r2Preferred : pool;

  if (chosenPool.length === 0 || maxQuestions <= 0) {
    return [];
  }

  // Sort chosen papers from lower CEFR to higher CEFR so learner progresses naturally A1 -> C2.
  const orderedPapers = [...chosenPool]
    .map((entry) => entry.paper)
    .sort((a, b) => {
      const cefrDiff = CEFR_RANK[a.cefr_level] - CEFR_RANK[b.cefr_level];
      if (cefrDiff !== 0) return cefrDiff;
      return a.id.localeCompare(b.id);
    });

  // Allocate even quota per paper (keeping reading passages contiguous).
  const baseQuota = Math.max(2, Math.floor(maxQuestions / orderedPapers.length));
  const selected: SelectedPlacementQuestion[] = [];
  const usedIds = new Set<string>();

  for (const paper of orderedPapers) {
    if (selected.length >= maxQuestions) break;
    const gradable = [...paper.questions]
      .filter(isAutoGradableQuestion)
      .sort((a, b) => a.order_index - b.order_index);
    const takeCount = Math.min(baseQuota, gradable.length, maxQuestions - selected.length);
    for (let i = 0; i < takeCount; i += 1) {
      const q = gradable[i];
      if (!q || usedIds.has(q.id)) continue;
      usedIds.add(q.id);
      selected.push({
        id: q.id,
        paper_id: paper.id,
        paper_title: paper.title,
        order_index: selected.length + 1,
        cefr_level: paper.cefr_level,
        skill: q.skill,
        question_type: q.question_type,
        passage: q.passage,
        prompt: q.prompt,
        options: q.options,
        correct_answer: q.correct_answer ?? '',
        explanation: q.explanation,
        points: Math.max(1, q.points),
        r2_key: paper.content_r2_key,
        loaded_from_r2: paper.loaded_from_r2,
      });
    }
  }

  // Fill remaining slots up to maxQuestions if any paper had extra questions.
  if (selected.length < maxQuestions) {
    for (const paper of orderedPapers) {
      if (selected.length >= maxQuestions) break;
      const gradable = [...paper.questions]
        .filter(isAutoGradableQuestion)
        .sort((a, b) => a.order_index - b.order_index);
      for (const q of gradable) {
        if (selected.length >= maxQuestions) break;
        if (usedIds.has(q.id)) continue;
        usedIds.add(q.id);
        selected.push({
          id: q.id,
          paper_id: paper.id,
          paper_title: paper.title,
          order_index: selected.length + 1,
          cefr_level: paper.cefr_level,
          skill: q.skill,
          question_type: q.question_type,
          passage: q.passage,
          prompt: q.prompt,
          options: q.options,
          correct_answer: q.correct_answer ?? '',
          explanation: q.explanation,
          points: Math.max(1, q.points),
          r2_key: paper.content_r2_key,
          loaded_from_r2: paper.loaded_from_r2,
        });
      }
    }
  }

  return selected;
}

function isAnswerCorrect(question: SelectedPlacementQuestion, rawUserAnswer: string): boolean {
  if (!rawUserAnswer.trim()) return false;
  if (question.question_type === 'short_answer') {
    const normalizedExpected = normalizeShortAnswer(question.correct_answer);
    const normalizedActual = normalizeShortAnswer(rawUserAnswer);
    return Boolean(normalizedExpected) && normalizedActual === normalizedExpected;
  }
  return rawUserAnswer.trim().toLowerCase() === question.correct_answer.trim().toLowerCase();
}

/** Grades placement answers and calibrates estimated CEFR band from level-weighted mastery. */
export function gradePlacementSubmission(
  questions: readonly SelectedPlacementQuestion[],
  answers: Readonly<Record<string, string>>,
) {
  let score = 0;
  let totalPoints = 0;
  let correctCount = 0;

  const cefrCounts = new Map<CefrLevel, { correct: number; total: number }>();
  const skillCounts = new Map<Skill, { correct: number; total: number }>();

  const questionReviews = questions.map((question) => {
    const rawAnswer = answers[question.id] ?? '';
    const isCorrect = isAnswerCorrect(question, rawAnswer);
    totalPoints += question.points;
    if (isCorrect) {
      score += question.points;
      correctCount += 1;
    }

    const cefrEntry = cefrCounts.get(question.cefr_level) ?? { correct: 0, total: 0 };
    cefrEntry.total += 1;
    if (isCorrect) cefrEntry.correct += 1;
    cefrCounts.set(question.cefr_level, cefrEntry);

    const skillEntry = skillCounts.get(question.skill) ?? { correct: 0, total: 0 };
    skillEntry.total += 1;
    if (isCorrect) skillEntry.correct += 1;
    skillCounts.set(question.skill, skillEntry);

    return {
      id: question.id,
      cefr_level: question.cefr_level,
      skill: question.skill,
      prompt: question.prompt,
      user_answer: rawAnswer.trim(),
      correct_answer: question.correct_answer,
      is_correct: isCorrect,
      explanation: question.explanation,
    };
  });

  const percent = totalPoints > 0 ? Math.round((score / totalPoints) * 100) : 0;

  const cefrBreakdown = (['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const)
    .filter((lvl) => cefrCounts.has(lvl))
    .map((lvl) => {
      const stat = cefrCounts.get(lvl) ?? { correct: 0, total: 0 };
      return {
        cefr_level: lvl,
        correct: stat.correct,
        total: stat.total,
        percent: stat.total > 0 ? Math.round((stat.correct / stat.total) * 100) : 0,
      };
    });

  const skillBreakdown = (['listening', 'reading', 'writing', 'speaking'] as const)
    .filter((skill) => skillCounts.has(skill))
    .map((skill) => {
      const stat = skillCounts.get(skill) ?? { correct: 0, total: 0 };
      return {
        skill,
        correct: stat.correct,
        total: stat.total,
        percent: stat.total > 0 ? Math.round((stat.correct / stat.total) * 100) : 0,
      };
    });

  const upperStats = cefrBreakdown.filter((b) => CEFR_RANK[b.cefr_level] >= 4);
  const b1Stats = cefrBreakdown.filter((b) => CEFR_RANK[b.cefr_level] >= 3);
  const a2Stats = cefrBreakdown.filter((b) => CEFR_RANK[b.cefr_level] >= 2);

  const passRatio = (entries: typeof cefrBreakdown) => {
    const totals = entries.reduce(
      (acc, cur) => ({ correct: acc.correct + cur.correct, total: acc.total + cur.total }),
      { correct: 0, total: 0 },
    );
    return totals.total > 0 ? totals.correct / totals.total : null;
  };

  const upperRatio = passRatio(upperStats);
  const b1Ratio = passRatio(b1Stats);
  const a2Ratio = passRatio(a2Stats);

  let estimatedLevel: PlacementEstimatedLevel = 'A1';
  if (percent >= 75 && (upperRatio === null || upperRatio >= 0.6)) {
    estimatedLevel = 'B2';
  } else if (percent >= 55 && (b1Ratio === null || b1Ratio >= 0.5)) {
    estimatedLevel = 'B1';
  } else if (percent >= 35 || (a2Ratio !== null && a2Ratio >= 0.5 && percent >= 25)) {
    estimatedLevel = 'A2';
  }

  return {
    score,
    total_points: totalPoints,
    percent,
    correct_count: correctCount,
    total_questions: questions.length,
    estimated_level: estimatedLevel,
    recommended_target_level: TARGET_LEVEL_BY_ESTIMATED[estimatedLevel],
    cefr_breakdown: cefrBreakdown,
    skill_breakdown: skillBreakdown,
    question_reviews: questionReviews,
  };
}
