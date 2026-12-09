import { SKILLS, type Skill } from '../../learning/learning.public';
import {
  CEFR_BAND_RANK,
  cefrBandFromRank,
  type CefrBand,
  type DifficultyEnvelope,
  type LearnerGapProfile,
  type ModuleAdaptationSummary,
  type PceMasteryDecision,
  type ScaffoldingLevel,
  type Stage5ModuleEvalContent,
} from './pce.types';

const CEFR_BASE_SCORE: Readonly<Record<CefrBand, number>> = {
  A1: 25,
  A2: 42,
  B1: 57,
  B2: 72,
  C1: 84,
  C2: 94,
};

function roundToNearestFive(value: number): number {
  return Math.round(value / 5) * 5;
}

/**
 * Pure domain policy computing an i+1 CEFR difficulty envelope for a target curriculum module.
 * - Advances each skill by i+1 from its current CEFR level (plus steady multi-module progression).
 * - Calibrates scaffolding level (high | moderate | light) from entry CEFR, score profile, and gap severity.
 * - Balances listening/reading ratio toward the weaker receptive skill while respecting learner barriers.
 * - Sets realistic module & lesson durations aligned to learner weekly time budget.
 */
export function calibrateTargetDifficulty(
  profile: LearnerGapProfile,
  moduleIndex: number,
): DifficultyEnvelope {
  const safeModuleIndex = Math.max(1, Math.min(24, Math.floor(moduleIndex)));
  // Module 1..2: +1 band (i+1), Module 3..4: +2 bands, Module 5..6: +3 bands, capped at C2.
  const progressionOffset = 1 + Math.floor((safeModuleIndex - 1) / 2);

  const entryRank = CEFR_BAND_RANK[profile.entry_cefr];
  const targetRank = Math.min(6, entryRank + progressionOffset);
  const targetCefr = cefrBandFromRank(targetRank);
  const allowedMinCefr = cefrBandFromRank(Math.max(1, targetRank - 1));
  const allowedMaxCefr = cefrBandFromRank(Math.min(6, targetRank + 1));

  const skillTargets: Record<Skill, CefrBand> = {
    listening: cefrBandFromRank(
      Math.min(
        6,
        CEFR_BAND_RANK[profile.skill_cefr.listening ?? profile.entry_cefr] + progressionOffset,
      ),
    ),
    speaking: cefrBandFromRank(
      Math.min(
        6,
        CEFR_BAND_RANK[profile.skill_cefr.speaking ?? profile.entry_cefr] + progressionOffset,
      ),
    ),
    reading: cefrBandFromRank(
      Math.min(
        6,
        CEFR_BAND_RANK[profile.skill_cefr.reading ?? profile.entry_cefr] + progressionOffset,
      ),
    ),
    writing: cefrBandFromRank(
      Math.min(
        6,
        CEFR_BAND_RANK[profile.skill_cefr.writing ?? profile.entry_cefr] + progressionOffset,
      ),
    ),
  };

  const measuredSkillScores = SKILLS.map((skill) => profile.skill_scores[skill]).filter(
    (score): score is number => typeof score === 'number' && Number.isFinite(score),
  );
  const avgSkillScore =
    measuredSkillScores.length > 0
      ? measuredSkillScores.reduce((sum, score) => sum + score, 0) / measuredSkillScores.length
      : CEFR_BASE_SCORE[profile.entry_cefr];
  const highSeverityGaps = profile.priority_gaps.filter((g) => g.severity === 'high').length;

  let scaffoldingLevel: ScaffoldingLevel = 'moderate';
  if (
    (entryRank <= 2 && safeModuleIndex <= 2) ||
    avgSkillScore < 48 ||
    (highSeverityGaps >= 3 && safeModuleIndex === 1) ||
    (profile.confidence === 'low' && safeModuleIndex === 1)
  ) {
    scaffoldingLevel = 'high';
  } else if (
    (entryRank >= 4 && avgSkillScore >= 70 && highSeverityGaps === 0) ||
    (safeModuleIndex >= 4 && entryRank >= 3 && highSeverityGaps === 0)
  ) {
    scaffoldingLevel = 'light';
  }

  let listeningWeight = Math.max(10, 100 - (profile.skill_scores.listening ?? 50));
  let readingWeight = Math.max(10, 100 - (profile.skill_scores.reading ?? 50));
  if (
    profile.goal_synthesis.barrier === 'listening' ||
    profile.goal_synthesis.focus_skills[0] === 'listening'
  ) {
    listeningWeight += 12;
  }
  if (
    profile.goal_synthesis.primary_goal === 'study' ||
    profile.goal_synthesis.primary_goal === 'ielts'
  ) {
    readingWeight += 6;
  }

  const rawListeningShare = listeningWeight / (listeningWeight + readingWeight);
  const clampedListening = Math.max(0.3, Math.min(0.7, rawListeningShare));
  const listeningRatio = Math.round(clampedListening * 100) / 100;
  const readingRatio = Math.round((1 - listeningRatio) * 100) / 100;

  const targetLessonMinutes = Math.max(
    30,
    Math.min(60, roundToNearestFive(profile.goal_synthesis.session_minutes)),
  );

  let recommendedLessonsCount = 4;
  if (profile.goal_synthesis.deadline === 'week' || profile.goal_synthesis.weekly_minutes < 90) {
    recommendedLessonsCount = 3;
  } else if (scaffoldingLevel === 'high' || highSeverityGaps >= 3) {
    recommendedLessonsCount = 5;
  }

  const guidedSelfStudyMinutes = Math.round(profile.goal_synthesis.weekly_minutes * 0.5);
  const targetModuleMinutes = Math.max(
    targetLessonMinutes * recommendedLessonsCount,
    Math.min(1200, targetLessonMinutes * recommendedLessonsCount + guidedSelfStudyMinutes),
  );

  const rationale =
    `Module ${safeModuleIndex} áp dụng chuẩn i+1 từ ${profile.entry_cefr} → ${targetCefr} ` +
    `(Nghe ${skillTargets.listening}, Nói ${skillTargets.speaking}, Đọc ${skillTargets.reading}, Viết ${skillTargets.writing}), ` +
    `mức hỗ trợ ${scaffoldingLevel}, tỷ trọng Nghe/Đọc ${Math.round(listeningRatio * 100)}/${Math.round(readingRatio * 100)}%.`;

  return {
    module_index: safeModuleIndex,
    entry_cefr: profile.entry_cefr,
    target_cefr: targetCefr,
    allowed_min_cefr: allowedMinCefr,
    allowed_max_cefr: allowedMaxCefr,
    skill_targets: skillTargets,
    scaffolding_level: scaffoldingLevel,
    receptive_ratio: {
      listening: listeningRatio,
      reading: readingRatio,
    },
    target_module_minutes: targetModuleMinutes,
    target_lesson_minutes: targetLessonMinutes,
    recommended_lessons_count: recommendedLessonsCount,
    rationale: rationale.slice(0, 600),
  };
}

export type Stage5StudentAnswerValue = number | string | null | undefined;

export interface Stage5ObjectiveScoringResult {
  objective_score_pct: number | null;
  answered_count: number;
  total_objective_count: number;
  correct_count: number;
  earned_points: number;
  total_objective_points: number;
  per_skill_objective_scores: Partial<Record<Skill, number>>;
  weak_topics: string[];
  mastered_topics: string[];
}

function parseMcqOptionIndex(
  raw: Stage5StudentAnswerValue,
  options: readonly string[] | undefined,
): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0) {
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) {
      return Number.parseInt(trimmed, 10);
    }
    if (/^[a-f]$/i.test(trimmed)) {
      return trimmed.toLowerCase().charCodeAt(0) - 97;
    }
    if (options && options.length > 0) {
      const lowered = trimmed.toLowerCase();
      const idx = options.findIndex((opt) => opt.trim().toLowerCase() === lowered);
      if (idx >= 0) return idx;
    }
  }
  return null;
}

/**
 * Pure deterministic scorer for Stage 5 objective MCQ items.
 * Grades every `question_kind === 'mcq'` item against `correct_option_index` and returns
 * weighted overall objective percentage, answered/total counts, per-skill percentages,
 * and topic-level mastered vs weak lists.
 */
export function scoreObjectiveStage5Answers(
  content: Stage5ModuleEvalContent,
  answers: Readonly<Record<string, Stage5StudentAnswerValue>>,
): Stage5ObjectiveScoringResult {
  let totalObjectiveCount = 0;
  let answeredCount = 0;
  let correctCount = 0;
  let earnedPoints = 0;
  let totalObjectivePoints = 0;

  const skillPoints = new Map<Skill, { earned: number; total: number }>();
  const weakTopicSet = new Set<string>();
  const masteredTopicSet = new Set<string>();

  for (const q of content.questions) {
    if (q.question_kind !== 'mcq' || typeof q.correct_option_index !== 'number') {
      continue;
    }
    totalObjectiveCount += 1;
    totalObjectivePoints += q.points;

    const bucket = skillPoints.get(q.skill) ?? { earned: 0, total: 0 };
    bucket.total += q.points;

    const studentIdx = parseMcqOptionIndex(answers[q.id], q.options);
    if (studentIdx !== null) {
      answeredCount += 1;
    }

    const isCorrect = studentIdx !== null && studentIdx === q.correct_option_index;
    const topic = q.target_topic.trim();
    if (isCorrect) {
      correctCount += 1;
      earnedPoints += q.points;
      bucket.earned += q.points;
      if (topic) masteredTopicSet.add(topic);
    } else if (topic) {
      weakTopicSet.add(topic);
    }

    skillPoints.set(q.skill, bucket);
  }

  for (const weakTopic of weakTopicSet) {
    masteredTopicSet.delete(weakTopic);
  }

  const perSkillObjectiveScores: Partial<Record<Skill, number>> = {};
  for (const [skill, bucket] of skillPoints.entries()) {
    if (bucket.total > 0) {
      perSkillObjectiveScores[skill] = Math.round((bucket.earned / bucket.total) * 10000) / 100;
    }
  }

  const objectiveScorePct =
    totalObjectivePoints > 0
      ? Math.round((earnedPoints / totalObjectivePoints) * 10000) / 100
      : null;

  return {
    objective_score_pct: objectiveScorePct,
    answered_count: answeredCount,
    total_objective_count: totalObjectiveCount,
    correct_count: correctCount,
    earned_points: Math.round(earnedPoints * 100) / 100,
    total_objective_points: Math.round(totalObjectivePoints * 100) / 100,
    per_skill_objective_scores: perSkillObjectiveScores,
    weak_topics: Array.from(weakTopicSet),
    mastered_topics: Array.from(masteredTopicSet),
  };
}

export interface EvaluateModuleAdaptationInput {
  profile: LearnerGapProfile;
  currentModuleIndex: number;
  currentModuleCefr: CefrBand;
  overallScore: number;
  passThreshold?: number | undefined;
  skillScores: Partial<Record<Skill, number | undefined>>;
  weakTopics?: readonly string[] | undefined;
  masteredTopics?: readonly string[] | undefined;
  moduleTopics?: readonly string[] | undefined;
}

export interface ModuleAdaptationResult {
  summary: ModuleAdaptationSummary;
  nextEnvelope: DifficultyEnvelope;
  prioritizedTopics: string[];
}

function clampUnitScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value * 100) / 100));
}

function deduplicateCleanTopics(items: readonly string[], maxItems = 12): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean.slice(0, 160));
    if (out.length >= maxItems) break;
  }
  return out;
}

const SCAFFOLDING_VI: Readonly<Record<ScaffoldingLevel, string>> = {
  high: 'hỗ trợ cao',
  moderate: 'hỗ trợ vừa phải',
  light: 'hỗ trợ nhẹ',
};

/**
 * Pure deterministic adaptive engine for Stage 5 -> Module N+1 progression:
 * - overallScore >= 85           => 'accelerate' (+1 CEFR bounded <= C2, scaffolding 'light')
 * - overallScore >= passThreshold => 'advance'    (target CEFR bounded <= +1, scaffolding 'moderate')
 * - overallScore < passThreshold  => 'reinforce'  (hold CEFR at current level, scaffolding 'high', weak topics first)
 */
export function evaluateModuleAdaptation(
  input: EvaluateModuleAdaptationInput,
): ModuleAdaptationResult {
  const passThreshold = Math.max(40, Math.min(90, input.passThreshold ?? 65));
  const overallScore = clampUnitScore(input.overallScore);
  const safeCurrentIndex = Math.max(1, Math.min(23, Math.floor(input.currentModuleIndex)));
  const nextModuleIndex = Math.min(24, safeCurrentIndex + 1);
  const currentRank = CEFR_BAND_RANK[input.currentModuleCefr];
  const entryRank = CEFR_BAND_RANK[input.profile.entry_cefr];
  const targetRank = CEFR_BAND_RANK[input.profile.target_cefr];

  const fallbackBaseline = CEFR_BASE_SCORE[input.profile.entry_cefr];
  const baselineSkillScores: Record<Skill, number> = {
    listening: input.profile.skill_scores.listening ?? fallbackBaseline,
    speaking: input.profile.skill_scores.speaking ?? fallbackBaseline,
    reading: input.profile.skill_scores.reading ?? fallbackBaseline,
    writing: input.profile.skill_scores.writing ?? fallbackBaseline,
  };

  const updatedSkillScores: Record<Skill, number> = {
    listening:
      typeof input.skillScores.listening === 'number'
        ? clampUnitScore(input.skillScores.listening)
        : baselineSkillScores.listening,
    speaking:
      typeof input.skillScores.speaking === 'number'
        ? clampUnitScore(input.skillScores.speaking)
        : baselineSkillScores.speaking,
    reading:
      typeof input.skillScores.reading === 'number'
        ? clampUnitScore(input.skillScores.reading)
        : baselineSkillScores.reading,
    writing:
      typeof input.skillScores.writing === 'number'
        ? clampUnitScore(input.skillScores.writing)
        : baselineSkillScores.writing,
  };

  const scoreDeltaBySkill: Record<Skill, number> = {
    listening:
      Math.round((updatedSkillScores.listening - baselineSkillScores.listening) * 100) / 100,
    speaking: Math.round((updatedSkillScores.speaking - baselineSkillScores.speaking) * 100) / 100,
    reading: Math.round((updatedSkillScores.reading - baselineSkillScores.reading) * 100) / 100,
    writing: Math.round((updatedSkillScores.writing - baselineSkillScores.writing) * 100) / 100,
  };

  let masteryDecision: PceMasteryDecision;
  let recommendedNextRank: number;
  let recommendedScaffolding: ScaffoldingLevel;

  if (overallScore >= 85) {
    masteryDecision = 'accelerate';
    recommendedNextRank = Math.min(6, currentRank + 1);
    recommendedScaffolding = 'light';
  } else if (overallScore >= passThreshold) {
    masteryDecision = 'advance';
    const desiredAdvance = targetRank > currentRank ? currentRank + 1 : currentRank;
    recommendedNextRank = Math.min(
      6,
      Math.max(currentRank, Math.min(currentRank + 1, desiredAdvance)),
    );
    recommendedScaffolding = 'moderate';
  } else {
    masteryDecision = 'reinforce';
    recommendedNextRank = currentRank;
    recommendedScaffolding = 'high';
  }

  const achievedCefr: CefrBand =
    overallScore >= passThreshold
      ? cefrBandFromRank(Math.max(entryRank, currentRank))
      : cefrBandFromRank(Math.max(1, Math.min(entryRank, currentRank)));
  const recommendedNextCefr = cefrBandFromRank(recommendedNextRank);
  const allowedMinCefr = cefrBandFromRank(Math.max(1, recommendedNextRank - 1));
  const allowedMaxCefr = cefrBandFromRank(Math.min(6, recommendedNextRank + 1));

  const weakRemainingTopics = deduplicateCleanTopics(input.weakTopics ?? [], 12);
  const weakSet = new Set(weakRemainingTopics.map((t) => t.toLowerCase()));
  const masteredTopics = deduplicateCleanTopics(
    (input.masteredTopics ?? []).filter((t) => !weakSet.has(t.trim().toLowerCase())),
    12,
  );
  const masteredSet = new Set(masteredTopics.map((t) => t.toLowerCase()));

  const remainingProfileTopics = [
    ...input.profile.weak_topics,
    ...(input.moduleTopics ?? []),
  ].filter((t) => !masteredSet.has(t.trim().toLowerCase()));
  const prioritizedTopics = deduplicateCleanTopics(
    masteryDecision === 'reinforce'
      ? [...weakRemainingTopics, ...remainingProfileTopics]
      : [...weakRemainingTopics, ...remainingProfileTopics],
    12,
  );

  const updatedProfile: LearnerGapProfile = {
    ...input.profile,
    entry_cefr: achievedCefr,
    skill_scores: updatedSkillScores,
    weak_topics: prioritizedTopics,
  };
  const baseNextEnvelope = calibrateTargetDifficulty(updatedProfile, nextModuleIndex);

  const skillTargets: Record<Skill, CefrBand> = {
    listening: recommendedNextCefr,
    speaking: recommendedNextCefr,
    reading: recommendedNextCefr,
    writing: recommendedNextCefr,
  };
  for (const skill of SKILLS) {
    const score = updatedSkillScores[skill];
    if (masteryDecision === 'reinforce') {
      skillTargets[skill] =
        score < passThreshold
          ? cefrBandFromRank(Math.max(1, recommendedNextRank))
          : recommendedNextCefr;
    } else if (masteryDecision === 'accelerate' && score >= 85) {
      skillTargets[skill] = cefrBandFromRank(
        Math.min(6, Math.min(recommendedNextRank + 1, CEFR_BAND_RANK[allowedMaxCefr])),
      );
    } else if (score < passThreshold) {
      skillTargets[skill] = cefrBandFromRank(Math.max(1, recommendedNextRank - 1));
    } else {
      skillTargets[skill] = recommendedNextCefr;
    }
  }

  let receptiveRatio = baseNextEnvelope.receptive_ratio;
  if (masteryDecision === 'accelerate') {
    const balancedListening =
      Math.round(Math.max(0.4, Math.min(0.6, baseNextEnvelope.receptive_ratio.listening)) * 100) /
      100;
    receptiveRatio = {
      listening: balancedListening,
      reading: Math.round((1 - balancedListening) * 100) / 100,
    };
  }

  const recommendedLessonsCount =
    masteryDecision === 'reinforce'
      ? Math.max(4, baseNextEnvelope.recommended_lessons_count)
      : masteryDecision === 'accelerate'
        ? Math.min(4, baseNextEnvelope.recommended_lessons_count)
        : baseNextEnvelope.recommended_lessons_count;

  const targetModuleMinutes = Math.max(
    baseNextEnvelope.target_lesson_minutes * recommendedLessonsCount,
    Math.min(
      1200,
      baseNextEnvelope.target_lesson_minutes * recommendedLessonsCount +
        Math.round(input.profile.goal_synthesis.weekly_minutes * 0.5),
    ),
  );

  const roundedScore = Math.round(overallScore);
  const rationaleVi =
    masteryDecision === 'accelerate'
      ? `Đạt ${roundedScore}/100: tăng tốc lên ${recommendedNextCefr}, giảm gợi ý và ưu tiên thực hành chủ động.`
      : masteryDecision === 'advance'
        ? `Đạt ${roundedScore}/100: chuyển tiếp sang ${recommendedNextCefr} với hướng dẫn vừa phải theo lộ trình.`
        : `Đạt ${roundedScore}/100 (dưới ngưỡng ${Math.round(passThreshold)}): giữ mức ${recommendedNextCefr}, tăng hỗ trợ và ôn lại điểm yếu.`;

  const envelopeRationale =
    `Module ${nextModuleIndex} điều chỉnh từ kết quả ${roundedScore}/100 sang ${recommendedNextCefr} ` +
    `(${SCAFFOLDING_VI[recommendedScaffolding]}, Nghe/Đọc ${Math.round(receptiveRatio.listening * 100)}/${Math.round(receptiveRatio.reading * 100)}%).`;

  const summary: ModuleAdaptationSummary = {
    mastery_decision: masteryDecision,
    overall_score: overallScore,
    achieved_cefr: achievedCefr,
    score_delta_by_skill: scoreDeltaBySkill,
    weak_remaining_topics: weakRemainingTopics,
    mastered_topics: masteredTopics,
    recommended_next_cefr: recommendedNextCefr,
    recommended_scaffolding: recommendedScaffolding,
    adaptation_rationale_vi: rationaleVi.slice(0, 200),
  };

  const nextEnvelope: DifficultyEnvelope = {
    ...baseNextEnvelope,
    module_index: nextModuleIndex,
    entry_cefr: achievedCefr,
    target_cefr: recommendedNextCefr,
    allowed_min_cefr: allowedMinCefr,
    allowed_max_cefr: allowedMaxCefr,
    skill_targets: skillTargets,
    scaffolding_level: recommendedScaffolding,
    receptive_ratio: receptiveRatio,
    recommended_lessons_count: recommendedLessonsCount,
    target_module_minutes: targetModuleMinutes,
    rationale: envelopeRationale.slice(0, 600),
  };

  return {
    summary,
    nextEnvelope,
    prioritizedTopics,
  };
}

export type ContentFitPaceSignal = 'ease_off' | 'balanced' | 'ready_to_stretch';

export interface ContentFitCalibrationState {
  rolling_content_fit: number | null;
  sample_count: number;
  cefr_adjustment: -1 | 0 | 1;
  scaffolding_bias: ScaffoldingLevel;
  pace_signal: ContentFitPaceSignal;
}

/**
 * Pure domain policy translating recent student `lesson_feedback.content_fit` (1..5)
 * ratings into bounded PCE difficulty & scaffolding calibration signals.
 */
export function computeContentFitCalibration(
  ratings: readonly number[],
): ContentFitCalibrationState {
  const valid = ratings
    .filter((value) => typeof value === 'number' && Number.isFinite(value))
    .map((value) => Math.max(1, Math.min(5, Math.round(value))))
    .slice(0, 5);

  if (valid.length === 0) {
    return {
      rolling_content_fit: null,
      sample_count: 0,
      cefr_adjustment: 0,
      scaffolding_bias: 'moderate',
      pace_signal: 'balanced',
    };
  }

  const avg = Math.round((valid.reduce((sum, n) => sum + n, 0) / valid.length) * 100) / 100;
  if (avg <= 2.3) {
    return {
      rolling_content_fit: avg,
      sample_count: valid.length,
      cefr_adjustment: -1,
      scaffolding_bias: 'high',
      pace_signal: 'ease_off',
    };
  }
  if (avg >= 4.6 && valid.length >= 2) {
    return {
      rolling_content_fit: avg,
      sample_count: valid.length,
      cefr_adjustment: 1,
      scaffolding_bias: 'light',
      pace_signal: 'ready_to_stretch',
    };
  }
  return {
    rolling_content_fit: avg,
    sample_count: valid.length,
    cefr_adjustment: 0,
    scaffolding_bias: 'moderate',
    pace_signal: 'balanced',
  };
}

/**
 * Applies content-fit calibration adjustments to a PCE DifficultyEnvelope while
 * preserving CEFR bounds (A1..C2).
 */
export function applyContentFitToEnvelope(
  envelope: DifficultyEnvelope,
  calibration: ContentFitCalibrationState | null | undefined,
): DifficultyEnvelope {
  if (!calibration || calibration.sample_count <= 0 || calibration.pace_signal === 'balanced') {
    return envelope;
  }

  const baseRank = CEFR_BAND_RANK[envelope.target_cefr];
  const adjustedRank = Math.max(1, Math.min(6, baseRank + calibration.cefr_adjustment));
  const nextTargetCefr = cefrBandFromRank(adjustedRank);
  const nextMinCefr = cefrBandFromRank(Math.max(1, adjustedRank - 1));
  const nextMaxCefr = cefrBandFromRank(Math.min(6, adjustedRank + 1));

  const noteVi =
    calibration.pace_signal === 'ease_off'
      ? ` Hiệu chỉnh theo phản hồi nội dung (${calibration.rolling_content_fit}/5): hạ nhịp sang ${nextTargetCefr}, tăng hỗ trợ.`
      : ` Hiệu chỉnh theo phản hồi nội dung (${calibration.rolling_content_fit}/5): tăng thử thách sang ${nextTargetCefr}.`;

  return {
    ...envelope,
    target_cefr: nextTargetCefr,
    allowed_min_cefr: nextMinCefr,
    allowed_max_cefr: nextMaxCefr,
    scaffolding_level: calibration.scaffolding_bias,
    rationale: `${envelope.rationale}${noteVi}`.slice(0, 600),
  };
}
