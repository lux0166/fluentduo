import type { CefrLevel, ExamQuestionType, ExamTrack } from './exams.dto';
import type { ExamQuestionRecord } from './exams.policy';

export const CAT_MIN_ITEMS = 6;
export const CAT_MAX_ITEMS = 16;
export const CAT_SE_THRESHOLD = 0.35;
export const CAT_QUADRATURE_POINTS = 41;
export const CAT_THETA_MIN = -3.0;
export const CAT_THETA_MAX = 3.0;

export type AdaptiveSkill = 'listening' | 'reading';

export interface AdaptiveResponseRecord {
  b: number;
  is_correct: boolean;
}

export interface AdaptivePoolItem {
  question_id: string;
  paper_id: string;
  content_r2_key: string | null;
  skill: AdaptiveSkill;
  question_type: ExamQuestionType;
  cefr_level: CefrLevel;
  exam_track: ExamTrack;
  b: number;
  points: number;
  audio_attachment_id: string | null;
}

export interface AdaptiveHistoryEntry {
  question_id: string;
  paper_id: string;
  skill: AdaptiveSkill;
  cefr_level: CefrLevel;
  exam_track: ExamTrack;
  b: number;
  is_correct: boolean;
  theta_after: number;
  se_after: number;
}

export interface AdaptiveState {
  target_track: ExamTrack;
  focus_skills: AdaptiveSkill[];
  theta: number;
  se: number;
  estimated_cefr: CefrLevel;
  min_items: number;
  max_items: number;
  se_threshold: number;
  is_complete: boolean;
  current_question_id: string | null;
  history: AdaptiveHistoryEntry[];
  candidate_pool: AdaptivePoolItem[];
  served_questions: Record<string, ExamQuestionRecord>;
}

export interface AdaptiveSummaryView {
  target_track: ExamTrack;
  focus_skills: AdaptiveSkill[];
  theta: number;
  se: number;
  estimated_cefr: CefrLevel;
  confidence_percent: number;
  answered_count: number;
  min_items: number;
  max_items: number;
  se_threshold: number;
  is_complete: boolean;
  current_question_id: string | null;
  history: AdaptiveHistoryEntry[];
}

const CEFR_DIFFICULTY_B: Record<CefrLevel, number> = {
  A1: -2.0,
  A2: -1.4,
  B1: -0.5,
  B2: 0.4,
  C1: 1.3,
  C2: 2.1,
};

function roundTo(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function difficultyForCefr(cefr: CefrLevel, questionType?: ExamQuestionType): number {
  const base = CEFR_DIFFICULTY_B[cefr] ?? 0;
  const typeOffset =
    questionType === 'short_answer' ? 0.12 : questionType === 'true_false' ? -0.08 : 0;
  return roundTo(base + typeOffset, 2);
}

export function thetaToCefr(theta: number): CefrLevel {
  if (theta < -1.5) return 'A1';
  if (theta < -0.95) return 'A2';
  if (theta < -0.05) return 'B1';
  if (theta < 0.85) return 'B2';
  if (theta < 1.65) return 'C1';
  return 'C2';
}

export function raschProbability(theta: number, b: number): number {
  const diff = Math.max(-20, Math.min(20, theta - b));
  return 1 / (1 + Math.exp(-diff));
}

export function computeAdaptiveConfidencePercent(se: number): number {
  const clampedSe = Math.max(0, Math.min(1, Number.isFinite(se) ? se : 1));
  return Math.round((1 - clampedSe) * 100);
}

export function estimateThetaEap(responses: readonly AdaptiveResponseRecord[]): {
  theta: number;
  se: number;
  estimated_cefr: CefrLevel;
  confidence_percent: number;
} {
  const step = (CAT_THETA_MAX - CAT_THETA_MIN) / (CAT_QUADRATURE_POINTS - 1);
  const nodes: number[] = [];
  const logWeights: number[] = [];

  for (let i = 0; i < CAT_QUADRATURE_POINTS; i += 1) {
    const x = CAT_THETA_MIN + i * step;
    nodes.push(x);
    // Standard normal prior N(0, 1) log-density up to additive constant.
    let logW = -0.5 * x * x;
    for (const r of responses) {
      const p = raschProbability(x, r.b);
      const clampedP = Math.max(1e-9, Math.min(1 - 1e-9, p));
      logW += r.is_correct ? Math.log(clampedP) : Math.log(1 - clampedP);
    }
    logWeights.push(logW);
  }

  const maxLogW = Math.max(...logWeights);
  let sumW = 0;
  let sumX = 0;
  const weights: number[] = [];
  for (let i = 0; i < nodes.length; i += 1) {
    const w = Math.exp((logWeights[i] ?? -Infinity) - maxLogW);
    weights.push(w);
    sumW += w;
    sumX += w * (nodes[i] ?? 0);
  }

  const mean = sumW > 0 ? sumX / sumW : 0;
  let sumVar = 0;
  for (let i = 0; i < nodes.length; i += 1) {
    const diff = (nodes[i] ?? 0) - mean;
    sumVar += (weights[i] ?? 0) * diff * diff;
  }
  const variance = sumW > 0 ? Math.max(0.0001, sumVar / sumW) : 1;
  const theta = roundTo(mean, 3);
  const se = roundTo(Math.sqrt(variance), 3);

  return {
    theta,
    se,
    estimated_cefr: thetaToCefr(theta),
    confidence_percent: computeAdaptiveConfidencePercent(se),
  };
}

export function selectNextAdaptiveItem(input: {
  pool: readonly AdaptivePoolItem[];
  askedQuestionIds: ReadonlySet<string>;
  theta: number;
  targetTrack: ExamTrack;
  focusSkills: readonly AdaptiveSkill[];
  askedSkillCounts: Record<AdaptiveSkill, number>;
}): AdaptivePoolItem | null {
  const skillFilter = new Set<AdaptiveSkill>(input.focusSkills);
  const eligible = input.pool.filter(
    (item) => !input.askedQuestionIds.has(item.question_id) && skillFilter.has(item.skill),
  );
  if (eligible.length === 0) return null;

  const activeSkills = input.focusSkills.length > 0 ? input.focusSkills : (['reading'] as const);
  const counts = activeSkills.map((skill) => input.askedSkillCounts[skill] ?? 0);
  const minCount = Math.min(...counts);
  const maxCount = Math.max(...counts);
  const needsBalance = activeSkills.length > 1 && maxCount > minCount;

  let best: AdaptivePoolItem | null = null;
  let bestScore = -Infinity;

  for (const item of eligible) {
    const p = raschProbability(input.theta, item.b);
    // Normalize 1-PL Fisher information I(theta) = P(1-P) into [0, 1] by multiplying by 4.
    const normalizedInfo = 4 * p * (1 - p);
    const sameTrack =
      item.exam_track === input.targetTrack ||
      (input.targetTrack === 'general' && item.exam_track === 'cefr');
    const diff = Math.abs(input.theta - item.b);
    // +0.35 same-track bonus when difficulty is reasonably close; shrinks at boundary levels
    // so cross-track fallback wins cleanly when the target track lacks A2 or C1/C2 items.
    const trackBonus = sameTrack ? (diff <= 0.75 ? 0.35 : 0.1) : 0;
    const skillBonus =
      needsBalance && (input.askedSkillCounts[item.skill] ?? 0) === minCount ? 0.25 : 0;
    const score = normalizedInfo + trackBonus + skillBonus;

    if (
      score > bestScore + 1e-9 ||
      (Math.abs(score - bestScore) <= 1e-9 && best !== null && item.question_id < best.question_id)
    ) {
      bestScore = score;
      best = item;
    }
  }

  return best;
}

export function shouldStopAdaptiveTest(
  answeredCount: number,
  se: number,
  remainingPoolCount: number,
): boolean {
  if (remainingPoolCount <= 0) return true;
  if (answeredCount >= CAT_MAX_ITEMS) return true;
  if (answeredCount >= CAT_MIN_ITEMS && se <= CAT_SE_THRESHOLD) return true;
  return false;
}

export function toAdaptiveSummary(
  state: AdaptiveState | null | undefined,
): AdaptiveSummaryView | null {
  if (!state) return null;
  return {
    target_track: state.target_track,
    focus_skills: state.focus_skills,
    theta: state.theta,
    se: state.se,
    estimated_cefr: state.estimated_cefr,
    confidence_percent: computeAdaptiveConfidencePercent(state.se),
    answered_count: state.history.length,
    min_items: state.min_items,
    max_items: state.max_items,
    se_threshold: state.se_threshold,
    is_complete: state.is_complete,
    current_question_id: state.current_question_id,
    history: state.history,
  };
}
