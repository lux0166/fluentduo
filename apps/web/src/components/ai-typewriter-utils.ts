export const AI_TUTOR_NAME = 'Alex';
export const AI_TUTOR_LABEL = 'Alex · Gia sư AI';

export function splitTypewriterChunks(text: string, wordsPerChunk = 2): string[] {
  const normalized = text.trim();
  if (!normalized) return [];
  const step = Math.max(1, Math.floor(wordsPerChunk));
  const tokens = normalized.match(/\S+\s*/g);
  if (!tokens || tokens.length === 0) return [normalized];

  const chunks: string[] = [];
  let acc = '';
  for (let i = 0; i < tokens.length; i += step) {
    acc += tokens.slice(i, i + step).join('');
    chunks.push(acc);
  }
  const last = chunks[chunks.length - 1];
  if (last !== normalized) {
    chunks[chunks.length - 1] = normalized;
  }
  return chunks;
}

export interface DeepResultAiSummaryInput {
  indicativeBand: string;
  totalCorrect: number;
  totalQuestions: number;
  listeningCorrect: number;
  listeningTotal: number;
  readingCorrect: number;
  readingTotal: number;
  strengthLabels: readonly string[];
  gapLabels: readonly string[];
  hasSpeakingScore: boolean;
}

export function buildDeepResultAiSummary(input: DeepResultAiSummaryInput): string {
  const lead = `Chào bạn, mình là ${AI_TUTOR_NAME}. Dựa trên ${input.totalCorrect}/${input.totalQuestions} câu Nghe–Đọc (Nghe ${input.listeningCorrect}/${input.listeningTotal}, Đọc ${input.readingCorrect}/${input.readingTotal}), trình độ sơ bộ của bạn là ${input.indicativeBand}.`;

  const strengthText =
    input.strengthLabels.length > 0
      ? ` Điểm mạnh nổi bật ở ${input.strengthLabels.slice(0, 2).join(' và ')}.`
      : '';
  const gapText =
    input.gapLabels.length > 0
      ? ` Chặng đầu sẽ ưu tiên củng cố ${input.gapLabels.slice(0, 2).join(' và ')}.`
      : ' Chặng đầu sẽ củng cố đồng đều phản xạ Nghe–Đọc theo mục tiêu của bạn.';

  const unmeasuredNote = input.hasSpeakingScore
    ? ' Riêng kỹ năng Viết chưa đo trực tiếp trong bài test và sẽ được giáo viên xác nhận ở buổi học thử 1–1.'
    : ' Hai kỹ năng Nói và Viết chưa đo trực tiếp trong bài test và sẽ được giáo viên xác nhận ở buổi học thử 1–1.';

  return `${lead}${strengthText}${gapText}${unmeasuredNote}`;
}

export interface ProposalAiSummaryInput {
  entryCefr: string;
  targetCefr: string;
  totalWeeks?: number | undefined;
  sessionsPerWeek?: number | undefined;
  strengths: readonly string[];
  priorityGapLabels: readonly string[];
  estimatedSkillLabels: readonly string[];
}

export function buildProposalAiSummary(input: ProposalAiSummaryInput): string {
  const cadenceParts: string[] = [];
  if (input.totalWeeks && input.totalWeeks > 0) {
    cadenceParts.push(`dự kiến ${input.totalWeeks} tuần`);
  }
  if (input.sessionsPerWeek && input.sessionsPerWeek > 0) {
    cadenceParts.push(`${input.sessionsPerWeek} buổi/tuần`);
  }
  const cadenceSuffix = cadenceParts.length > 0 ? ` (${cadenceParts.join(', ')})` : '';

  const lead = `Chào bạn, mình là ${AI_TUTOR_NAME} — mình đã dựng lộ trình cá nhân ${input.entryCefr} → ${input.targetCefr}${cadenceSuffix}.`;
  const focusText =
    input.priorityGapLabels.length > 0
      ? ` Trọng tâm đầu tiên tập trung vào ${input.priorityGapLabels.slice(0, 2).join(' và ')}.`
      : '';
  const estimatedText =
    input.estimatedSkillLabels.length > 0
      ? ` Các kỹ năng ${input.estimatedSkillLabels.join(', ')} hiện đang ở mức ước lượng và sẽ được giáo viên xác nhận lại khi học thử 1–1.`
      : ' Giáo viên sẽ rà soát và xác nhận chi tiết từng chặng học cùng bạn.';

  return `${lead}${focusText}${estimatedText}`;
}

export interface LiveAiEvaluationSummaryInput {
  headline?: string | undefined;
  assessment_commentary?: string | undefined;
  goals?: readonly string[] | undefined;
  barriers?: readonly string[] | undefined;
  recommended_focus?: string | undefined;
  provenance?: 'ai_live' | 'deterministic_fallback' | undefined;
}

export interface LiveAiEvaluationPlanInput {
  title?: string | undefined;
  summary?: string | undefined;
}

export function buildLiveAiEvaluationText(
  summary: LiveAiEvaluationSummaryInput | null | undefined,
  plan: LiveAiEvaluationPlanInput | null | undefined,
): string | null {
  if (!summary || summary.provenance !== 'ai_live') return null;
  const parts: string[] = [];
  const pushUnique = (raw: string | undefined) => {
    const clean = raw?.trim();
    if (!clean) return;
    const normalized = clean.toLowerCase();
    if (parts.some((existing) => existing.toLowerCase().includes(normalized))) return;
    const punctuated = /[.!?…]$/.test(clean) ? clean : `${clean}.`;
    parts.push(punctuated);
  };
  if (summary.assessment_commentary?.trim()) {
    pushUnique(summary.assessment_commentary);
  } else if (summary.headline?.trim()) {
    pushUnique(summary.headline);
  }
  pushUnique(summary.recommended_focus);
  pushUnique(plan?.summary);
  return parts.length > 0 ? parts.join(' ') : null;
}

export interface QuickResultFallbackInput {
  correct: number;
  total: number;
  mainIdea: number;
  details: number;
  hasSpeakingScore: boolean;
}

export function buildQuickResultFallbackSummary(input: QuickResultFallbackInput): string {
  const lead = `Bạn đã trả lời đúng ${input.correct}/${input.total} câu phần Nghe nhanh (Hiểu ý chính ${input.mainIdea}/2, Nắm chi tiết ${input.details}/2).`;
  const unmeasured = input.hasSpeakingScore
    ? ' Các kỹ năng Đọc và Viết chưa đo trực tiếp và sẽ được giáo viên xác nhận ở buổi học thử 1–1.'
    : ' Các kỹ năng Nói, Đọc và Viết chưa đo trực tiếp và sẽ được giáo viên xác nhận ở buổi học thử 1–1.';
  return `${lead}${unmeasured}`;
}
