import type { Output } from '../api';

export type ExamHubResponse = Output<'/api/v1/exams/student-hub'>;
export type ExamPaperSummary = ExamHubResponse['assigned_exams'][number];
export type ExamPaperDetail = Output<'/api/v1/exams/papers/{id}'>;
export type ExamQuestion = ExamPaperDetail['questions'][number];
export type ExamAttachment = ExamPaperDetail['attachments'][number];
export type ExamAttempt = Output<'/api/v1/exams/attempts/{id}'>['attempt'];
export type ExamAttemptRunnerData = Output<'/api/v1/exams/attempts/{id}'>;
export type EnrollmentKnowledgeGraph = Output<'/api/v1/enrollments/{id}/knowledge-graph'>;
export type ExamTrack = ExamPaperSummary['exam_track'];
export type ExamQuestionType = ExamQuestion['question_type'];
export type ExamSkill = ExamQuestion['skill'];
export type ExamGradingDetail = ExamAttempt['grading_details'][string];
export type ExamPostSubmitSummary = NonNullable<ExamAttempt['post_submit_summary']>;
export type ExamAdaptiveSummary = NonNullable<ExamAttempt['adaptive_summary']>;
export type ExamRubricCriterionGrade = NonNullable<ExamGradingDetail['criterion_scores']>[number];
export type ExamHighlightedError = NonNullable<ExamGradingDetail['highlighted_errors']>[number];
export type ExamAiSuggestion = NonNullable<ExamGradingDetail['ai_suggestion']>;
export type ExamQuestionRubric = NonNullable<ExamQuestion['rubric']>;
export type ExamQuestionProvenance = NonNullable<ExamQuestion['provenance']>;
export type ExamGenerationMode = 'retrieval_first' | 'retrieval_only' | 'generate_only';
export type ExamCefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

export const SKILL_SECTION_ORDER: readonly ExamSkill[] = [
  'listening',
  'speaking',
  'reading',
  'writing',
];

const SKILL_SECTION_LABELS: Record<ExamSkill, string> = {
  listening: 'Nghe hiểu',
  speaking: 'Nói',
  reading: 'Đọc hiểu',
  writing: 'Viết',
};

const SKILL_WEIGHTS: Record<ExamSkill, number> = {
  listening: 28,
  reading: 34,
  writing: 22,
  speaking: 16,
};

export interface ExamSkillBlueprintItem {
  skill: ExamSkill;
  label: string;
  count: number;
  percent: number;
}

export function resolveExamSkillSectionLabel(skill: ExamSkill): string {
  return SKILL_SECTION_LABELS[skill];
}

export function computeExamSkillBlueprint(
  questionCount: number,
  selectedSkills: readonly ExamSkill[],
): ExamSkillBlueprintItem[] {
  const uniqueSkills = SKILL_SECTION_ORDER.filter((s) => selectedSkills.includes(s));
  const total = Math.max(4, Math.min(40, Math.round(questionCount || 10)));
  if (uniqueSkills.length === 0) {
    return [{ skill: 'reading', label: SKILL_SECTION_LABELS.reading, count: total, percent: 100 }];
  }
  const only = uniqueSkills[0];
  if (uniqueSkills.length === 1 && only) {
    return [{ skill: only, label: SKILL_SECTION_LABELS[only], count: total, percent: 100 }];
  }

  const productiveSkills = uniqueSkills.filter((s) => s === 'writing' || s === 'speaking');
  const objectiveSkills = uniqueSkills.filter((s) => s === 'reading' || s === 'listening');
  const bySkill: Partial<Record<ExamSkill, number>> = {};
  const weightSum = uniqueSkills.reduce((acc, s) => acc + SKILL_WEIGHTS[s], 0);
  let allocated = 0;
  for (const skill of uniqueSkills) {
    const share = Math.max(1, Math.round((total * SKILL_WEIGHTS[skill]) / weightSum));
    bySkill[skill] = share;
    allocated += share;
  }

  if (objectiveSkills.length > 0 && productiveSkills.length > 0) {
    const maxProductiveTotal = Math.max(
      productiveSkills.length,
      Math.min(14, Math.round(total * 0.35)),
    );
    let prodSum = productiveSkills.reduce((acc, s) => acc + (bySkill[s] ?? 0), 0);
    while (prodSum > maxProductiveTotal) {
      const largestProd = [...productiveSkills].sort(
        (a, b) => (bySkill[b] ?? 0) - (bySkill[a] ?? 0),
      )[0];
      if (!largestProd || (bySkill[largestProd] ?? 0) <= 1) break;
      bySkill[largestProd] = (bySkill[largestProd] ?? 1) - 1;
      prodSum -= 1;
      allocated -= 1;
    }
  }

  const adjustPool = objectiveSkills.length > 0 ? objectiveSkills : uniqueSkills;
  let cursor = 0;
  while (allocated < total) {
    const s = adjustPool[cursor % adjustPool.length];
    if (!s) break;
    bySkill[s] = (bySkill[s] ?? 0) + 1;
    allocated += 1;
    cursor += 1;
  }
  while (allocated > total) {
    const largest = [...uniqueSkills].sort((a, b) => (bySkill[b] ?? 0) - (bySkill[a] ?? 0))[0];
    if (!largest || (bySkill[largest] ?? 0) <= 1) break;
    bySkill[largest] = (bySkill[largest] ?? 1) - 1;
    allocated -= 1;
  }

  return uniqueSkills.map((skill) => {
    const count = bySkill[skill] ?? 0;
    return {
      skill,
      label: SKILL_SECTION_LABELS[skill],
      count,
      percent: total > 0 ? Math.round((count / total) * 100) : 0,
    };
  });
}

export function estimateExamDurationMinutes(
  questionCount: number,
  selectedSkills: readonly ExamSkill[],
): number {
  const blueprint = computeExamSkillBlueprint(questionCount, selectedSkills);
  let minutes = 0;
  for (const item of blueprint) {
    const perQuestion =
      item.skill === 'writing'
        ? 3
        : item.skill === 'speaking'
          ? 2.2
          : item.skill === 'reading'
            ? 1.25
            : 1.1;
    minutes += item.count * perQuestion;
  }
  return Math.max(5, Math.min(120, Math.round(minutes / 5) * 5 || 10));
}

export interface ExamSectionGroup {
  sectionNumber: number;
  skill: ExamSkill;
  label: string;
  estimatedMinutes: number;
  items: Array<{
    question: ExamQuestion;
    globalIndex: number;
    sectionIndex: number;
    displayNumber: number;
  }>;
}

export function groupExamQuestionsBySkill(
  questions: readonly ExamQuestion[],
  totalDurationMinutes: number,
): ExamSectionGroup[] {
  const buckets = new Map<ExamSkill, Array<{ question: ExamQuestion; globalIndex: number }>>();
  for (const [globalIndex, question] of questions.entries()) {
    const list = buckets.get(question.skill) ?? [];
    list.push({ question, globalIndex });
    buckets.set(question.skill, list);
  }

  const orderedSkills = SKILL_SECTION_ORDER.filter((s) => (buckets.get(s)?.length ?? 0) > 0);
  const totalQ = Math.max(1, questions.length);
  let runningNumber = 0;

  return orderedSkills.map((skill, idx) => {
    const rawItems = buckets.get(skill) ?? [];
    const items = rawItems.map((entry, sectionIndex) => {
      runningNumber += 1;
      return {
        ...entry,
        sectionIndex,
        displayNumber: runningNumber,
      };
    });
    const estimatedMinutes = Math.max(
      2,
      Math.round((items.length / totalQ) * Math.max(5, totalDurationMinutes)),
    );
    return {
      sectionNumber: idx + 1,
      skill,
      label: SKILL_SECTION_LABELS[skill],
      estimatedMinutes,
      items,
    };
  });
}

export function resolveExamQuestionTip(
  question: Pick<ExamQuestion, 'skill' | 'question_type'>,
): string {
  if (question.skill === 'listening') {
    return 'Tập trung vào mục đích chính và từ khóa chuyển ý của đoạn hội thoại, không bị phân tán bởi các chi tiết phụ.';
  }
  if (question.skill === 'speaking') {
    return 'Trả lời trực tiếp câu hỏi ở câu đầu, phát triển 2 ý có ví dụ cụ thể và dùng từ nối tự nhiên.';
  }
  if (question.skill === 'writing') {
    return 'Nêu rõ quan điểm ngay mở đoạn, mỗi luận điểm kèm 1 ví dụ cụ thể và rà lại ngữ pháp trước khi chuyển câu.';
  }
  if (question.question_type === 'true_false') {
    return 'Đối chiếu từng cụm khẳng định trong câu hỏi với câu gốc trong đoạn văn, chú ý các từ phủ định và trạng từ chỉ tần suất.';
  }
  if (question.question_type === 'short_answer') {
    return 'Kiểm tra đúng dạng từ (danh từ, động từ, giới từ) và giới hạn số từ được yêu cầu trong câu hỏi.';
  }
  return 'Đọc kỹ câu hỏi trước khi quay lại đoạn văn, loại trừ các phương án chứa thông tin suy diễn ngoài bài.';
}

export function resolveExamGenerationModeLabel(mode: ExamGenerationMode): string {
  if (mode === 'retrieval_only') return 'Chỉ từ kho đề chuẩn hóa';
  if (mode === 'generate_only') return 'AI biên soạn mới hoàn toàn';
  return 'Tự động (Ưu tiên kho đề chuẩn hóa + AI bổ sung)';
}

export function clampExamDurationInput(
  raw: string,
  min: number,
  max: number,
  fallback: number,
): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const parsed = Math.trunc(Number(trimmed));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export type QuestionNodeStatus =
  'correct' | 'wrong' | 'pending' | 'flagged' | 'answered' | 'unanswered';

export interface TeacherDraftQuestion {
  id?: string | undefined;
  skill: ExamSkill;
  question_type: ExamQuestionType;
  passage: string;
  prompt: string;
  options: Array<{ key: string; text: string }>;
  correct_answer: string;
  explanation: string;
  points: number;
  rubric?: ExamQuestionRubric | null | undefined;
  transcript?: string | null | undefined;
  audio_attachment_id?: string | null | undefined;
  provenance?: ExamQuestionProvenance | undefined;
  source_paper_id?: string | null | undefined;
}

export const BEAUTIFUL_SHADOW_SM =
  'shadow-[0px_2px_3px_-1px_rgba(0,0,0,0.1),0px_1px_0px_0px_rgba(25,28,33,0.02),0px_0px_0px_1px_rgba(25,28,33,0.08)]';

export const BEAUTIFUL_SHADOW_MD =
  'shadow-[0px_0px_0px_1px_rgba(0,0,0,0.06),0px_1px_1px_-0.5px_rgba(0,0,0,0.06),0px_3px_3px_-1.5px_rgba(0,0,0,0.06),_0px_6px_6px_-3px_rgba(0,0,0,0.06),0px_12px_12px_-6px_rgba(0,0,0,0.06),0px_24px_24px_-12px_rgba(0,0,0,0.06)]';

export const BEAUTIFUL_SHADOW_LG =
  'shadow-[0_2.8px_2.2px_rgba(0,_0,_0,_0.034),_0_6.7px_5.3px_rgba(0,_0,_0,_0.048),_0_12.5px_10px_rgba(0,_0,_0,_0.06),_0_22.3px_17.9px_rgba(0,_0,_0,_0.072),_0_41.8px_33.4px_rgba(0,_0,_0,_0.086),_0_100px_80px_rgba(0,_0,_0,_0.12)]';

const TRACK_LABELS: Record<ExamTrack, string> = {
  ielts: 'IELTS',
  toeic: 'TOEIC',
  cefr: 'Chuẩn CEFR',
  general: 'Giao tiếp tổng hợp',
};

const SKILL_LABELS: Record<ExamSkill, string> = {
  reading: 'Đọc & Từ vựng',
  writing: 'Viết',
  listening: 'Nghe',
  speaking: 'Nói',
};

const TYPE_LABELS: Record<ExamQuestionType, string> = {
  mcq: 'Trắc nghiệm',
  true_false: 'Đúng / Sai',
  short_answer: 'Điền từ',
  essay: 'Tự luận',
};

export function resolveExamTrackLabel(track: ExamTrack): string {
  return TRACK_LABELS[track];
}

export function resolveExamSkillLabel(skill: ExamSkill): string {
  return SKILL_LABELS[skill];
}

export function resolveQuestionTypeLabel(type: ExamQuestionType): string {
  return TYPE_LABELS[type];
}

export function classifyExamAttachmentKind(mimeType: string): 'audio' | 'image' | 'pdf' | 'file' {
  const clean = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (clean.startsWith('audio/')) return 'audio';
  if (clean.startsWith('image/')) return 'image';
  if (clean === 'application/pdf') return 'pdf';
  return 'file';
}

export function resolveQuestionAttachments(
  question: Pick<ExamQuestion, 'id' | 'audio_attachment_id'>,
  attachments: readonly ExamAttachment[],
): ExamAttachment[] {
  const out: ExamAttachment[] = [];
  const seen = new Set<string>();
  for (const att of attachments) {
    const matchesQuestion =
      att.question_id === question.id ||
      (Boolean(question.audio_attachment_id) && att.id === question.audio_attachment_id);
    if (!matchesQuestion || seen.has(att.id)) continue;
    seen.add(att.id);
    out.push(att);
  }
  return out;
}

export function resolveGlobalPaperAttachments(
  questions: readonly Pick<ExamQuestion, 'id' | 'audio_attachment_id'>[],
  attachments: readonly ExamAttachment[],
): ExamAttachment[] {
  const boundAudioIds = new Set<string>();
  for (const q of questions) {
    if (q.audio_attachment_id) boundAudioIds.add(q.audio_attachment_id);
  }
  return attachments.filter((att) => att.question_id === null && !boundAudioIds.has(att.id));
}

export function getRemainingSeconds(expiresAt: string | null, nowMs: number): number | null {
  if (!expiresAt) return null;
  const target = Date.parse(expiresAt);
  if (!Number.isFinite(target)) return null;
  return Math.max(0, Math.floor((target - nowMs) / 1000));
}

export function formatCountdownSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function computeAttemptProgress(
  questionIds: readonly string[],
  answers: Readonly<Record<string, string>>,
): { answeredCount: number; totalCount: number; percent: number } {
  const totalCount = questionIds.length;
  if (totalCount === 0) return { answeredCount: 0, totalCount: 0, percent: 0 };
  const answeredCount = questionIds.filter((qId) => (answers[qId] ?? '').trim().length > 0).length;
  return {
    answeredCount,
    totalCount,
    percent: Math.round((answeredCount / totalCount) * 100),
  };
}

export function resolveQuestionStatus(input: {
  questionId: string;
  answers: Readonly<Record<string, string>>;
  flagged: ReadonlySet<string>;
  details: Readonly<Record<string, ExamGradingDetail>>;
}): QuestionNodeStatus {
  const detail = input.details[input.questionId];
  if (detail) {
    if (detail.needs_manual) return 'pending';
    if (detail.is_correct === true) return 'correct';
    if (detail.is_correct === false) return 'wrong';
  }
  if (input.flagged.has(input.questionId)) return 'flagged';
  if ((input.answers[input.questionId] ?? '').trim().length > 0) return 'answered';
  return 'unanswered';
}

export function validateTeacherExamForm(input: {
  title: string;
  durationMinutes: number;
  questions: readonly TeacherDraftQuestion[];
}): string | null {
  if (input.title.trim().length < 2) {
    return 'Vui lòng nhập tiêu đề đề kiểm tra.';
  }
  if (
    !Number.isFinite(input.durationMinutes) ||
    input.durationMinutes < 5 ||
    input.durationMinutes > 180
  ) {
    return 'Thời lượng làm bài cần nằm trong khoảng 5–180 phút.';
  }
  if (input.questions.length === 0) {
    return 'Cần ít nhất 1 câu hỏi trong đề kiểm tra.';
  }
  for (const [i, q] of input.questions.entries()) {
    const idx = i + 1;
    if (q.prompt.trim().length < 2) {
      return `Câu ${idx} chưa có nội dung câu hỏi.`;
    }
    if (q.question_type === 'mcq' || q.question_type === 'true_false') {
      if (q.options.length < 2 || q.options.some((o) => o.text.trim().length === 0)) {
        return `Câu ${idx} cần đủ nội dung các phương án trắc nghiệm.`;
      }
      if (!q.options.some((o) => o.key.toLowerCase() === q.correct_answer.trim().toLowerCase())) {
        return `Câu ${idx} chưa chọn đáp án đúng hợp lệ.`;
      }
    } else if (q.question_type === 'short_answer' && q.correct_answer.trim().length === 0) {
      return `Câu ${idx} (Điền từ) cần nhập đáp án đúng.`;
    }
  }
  return null;
}

export interface HighlightedErrorSegment {
  text: string;
  error?: ExamHighlightedError;
}

export function computeRubricCriterionPercent(score: number, maxScore: number): number {
  if (!Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((score / maxScore) * 100)));
}

export function buildHighlightedErrorSegments(
  answerText: string,
  errors: readonly ExamHighlightedError[] | undefined,
): HighlightedErrorSegment[] {
  if (!answerText) return [];
  if (!errors || errors.length === 0) return [{ text: answerText }];

  const lowerAnswer = answerText.toLowerCase();
  const matches: Array<{ start: number; end: number; error: ExamHighlightedError }> = [];
  for (const err of errors) {
    const q = err.quote.trim();
    if (!q) continue;
    const idx = lowerAnswer.indexOf(q.toLowerCase());
    if (idx === -1) continue;
    matches.push({ start: idx, end: idx + q.length, error: err });
  }
  if (matches.length === 0) return [{ text: answerText }];

  matches.sort((a, b) => a.start - b.start || b.end - a.end);
  const nonOverlapping: typeof matches = [];
  let cursor = 0;
  for (const m of matches) {
    if (m.start < cursor) continue;
    nonOverlapping.push(m);
    cursor = m.end;
  }

  const segments: HighlightedErrorSegment[] = [];
  let pos = 0;
  for (const m of nonOverlapping) {
    if (m.start > pos) {
      segments.push({ text: answerText.slice(pos, m.start) });
    }
    segments.push({ text: answerText.slice(m.start, m.end), error: m.error });
    pos = m.end;
  }
  if (pos < answerText.length) {
    segments.push({ text: answerText.slice(pos) });
  }
  return segments;
}

export type ExamHubTab = 'assigned' | 'ai' | 'bank' | 'history';

export function resolveDefaultExamHubTab(
  explicitTabParam: string | null | undefined,
  counts?: { assigned: number; bank: number; ai: number } | null,
): ExamHubTab {
  if (
    explicitTabParam === 'assigned' ||
    explicitTabParam === 'ai' ||
    explicitTabParam === 'bank' ||
    explicitTabParam === 'history'
  ) {
    return explicitTabParam;
  }
  if (counts && counts.assigned === 0) {
    if (counts.bank > 0) return 'bank';
    if (counts.ai > 0) return 'ai';
  }
  return 'assigned';
}

export function summarizePostSubmitLoop(summary: ExamPostSubmitSummary): {
  fsrsLabel: string;
  kgSynced: boolean;
  pceSynced: boolean;
  skillEntries: Array<{ skill: ExamSkill; label: string; percent: number }>;
} {
  const skillEntries: Array<{ skill: ExamSkill; label: string; percent: number }> = [];
  for (const skill of SKILL_SECTION_ORDER) {
    const pct = summary.skill_percents[skill];
    if (typeof pct === 'number' && Number.isFinite(pct)) {
      skillEntries.push({
        skill,
        label: SKILL_SECTION_LABELS[skill],
        percent: Math.round(pct),
      });
    }
  }
  return {
    fsrsLabel:
      summary.fsrs_cards_created > 0
        ? `+${summary.fsrs_cards_created} thẻ ôn tập mới`
        : 'Không phát sinh thẻ lỗi mới',
    kgSynced: summary.kg_synced,
    pceSynced: summary.pce_synced,
    skillEntries,
  };
}

export function createEmptyTeacherQuestion(type: ExamQuestionType = 'mcq'): TeacherDraftQuestion {
  if (type === 'true_false') {
    return {
      skill: 'reading',
      question_type: 'true_false',
      passage: '',
      prompt: '',
      options: [
        { key: 'true', text: 'Đúng (True)' },
        { key: 'false', text: 'Sai (False)' },
      ],
      correct_answer: 'true',
      explanation: '',
      points: 1,
    };
  }
  if (type === 'short_answer') {
    return {
      skill: 'reading',
      question_type: 'short_answer',
      passage: '',
      prompt: '',
      options: [],
      correct_answer: '',
      explanation: '',
      points: 1,
    };
  }
  if (type === 'essay') {
    return {
      skill: 'writing',
      question_type: 'essay',
      passage: '',
      prompt: '',
      options: [],
      correct_answer: '',
      explanation: '',
      points: 5,
    };
  }
  return {
    skill: 'reading',
    question_type: 'mcq',
    passage: '',
    prompt: '',
    options: [
      { key: 'A', text: '' },
      { key: 'B', text: '' },
      { key: 'C', text: '' },
      { key: 'D', text: '' },
    ],
    correct_answer: 'A',
    explanation: '',
    points: 1,
  };
}

export function examQuestionToStudioDraft(q: ExamQuestion): TeacherDraftQuestion {
  return {
    id: q.id,
    skill: q.skill,
    question_type: q.question_type,
    passage: q.passage ?? '',
    prompt: q.prompt,
    options: q.options.map((opt) => ({ key: opt.key, text: opt.text })),
    correct_answer: q.correct_answer ?? '',
    explanation: q.explanation ?? '',
    points: q.points,
    ...(q.rubric !== undefined ? { rubric: q.rubric } : {}),
    ...(q.transcript !== undefined ? { transcript: q.transcript } : {}),
    ...(q.audio_attachment_id !== undefined ? { audio_attachment_id: q.audio_attachment_id } : {}),
    ...(q.provenance !== undefined ? { provenance: q.provenance } : {}),
    ...(q.source_paper_id !== undefined ? { source_paper_id: q.source_paper_id } : {}),
  };
}

export function serializeTeacherStudioQuestions(questions: readonly TeacherDraftQuestion[]) {
  return questions.map((q) => ({
    ...(q.id ? { id: q.id } : {}),
    skill: q.skill,
    question_type: q.question_type,
    passage: q.passage.trim() || null,
    prompt: q.prompt.trim(),
    options:
      q.question_type === 'mcq' || q.question_type === 'true_false'
        ? q.options.map((o) => ({ key: o.key.trim(), text: o.text.trim() }))
        : [],
    correct_answer: q.question_type === 'essay' ? null : q.correct_answer.trim() || null,
    explanation: q.explanation.trim(),
    points: Math.max(1, Math.min(100, Math.round(Number(q.points) || 1))),
    ...(q.rubric !== undefined ? { rubric: q.rubric } : {}),
    ...(q.transcript !== undefined ? { transcript: q.transcript } : {}),
    ...(q.audio_attachment_id !== undefined ? { audio_attachment_id: q.audio_attachment_id } : {}),
    ...(q.provenance !== undefined ? { provenance: q.provenance } : {}),
    ...(q.source_paper_id !== undefined ? { source_paper_id: q.source_paper_id } : {}),
  }));
}

export function computeCatProgressSummary(summary: ExamAdaptiveSummary): {
  estimatedCefr: ExamCefrLevel;
  confidencePercent: number;
  answeredCount: number;
  maxItems: number;
  progressPercent: number;
  cefrTrail: Array<{ questionId: string; cefr: ExamCefrLevel; isCorrect: boolean }>;
  statusLabel: string;
} {
  const confidencePercent = Math.max(0, Math.min(100, Math.round(summary.confidence_percent)));
  const progressPercent = Math.max(
    0,
    Math.min(100, Math.round((summary.answered_count / Math.max(1, summary.max_items)) * 100)),
  );
  const cefrTrail = summary.history.map((h) => ({
    questionId: h.question_id,
    cefr: h.cefr_level,
    isCorrect: h.is_correct,
  }));
  const statusLabel = summary.is_complete
    ? `Đã chốt trình độ ước lượng ${summary.estimated_cefr}`
    : summary.answered_count < summary.min_items
      ? `Câu ${summary.answered_count + 1} · Cần tối thiểu ${summary.min_items} câu để chốt`
      : `Câu ${summary.answered_count + 1}/${summary.max_items} · Độ tin cậy ${confidencePercent}%`;
  return {
    estimatedCefr: summary.estimated_cefr,
    confidencePercent,
    answeredCount: summary.answered_count,
    maxItems: summary.max_items,
    progressPercent,
    cefrTrail,
    statusLabel,
  };
}

const KG_SKILL_SHORT_VI: Record<ExamSkill, string> = {
  listening: 'Nghe',
  speaking: 'Nói',
  reading: 'Đọc',
  writing: 'Viết',
};

export function extractTeacherKgWeakTopics(
  graph:
    | {
        summary?: { top_weaknesses?: readonly string[] } | null;
        nodes?: ReadonlyArray<{
          kind: string;
          skill: ExamSkill | null;
          mastery_state: string;
          mastery_score: number | null;
          label: string;
          short_label: string;
        }> | null;
      }
    | null
    | undefined,
  maxItems = 4,
): string[] {
  if (!graph || maxItems <= 0) return [];
  const limit = Math.max(0, Math.trunc(maxItems));
  const out: string[] = [];
  const seen = new Set<string>();
  const pushTopic = (raw: string | null | undefined) => {
    const clean = (raw ?? '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };

  for (const weakness of graph.summary?.top_weaknesses ?? []) {
    if (out.length >= limit) break;
    pushTopic(weakness);
  }

  if (out.length < limit && graph.nodes && graph.nodes.length > 0) {
    const weakNodes = [...graph.nodes]
      .filter((n) => n.kind !== 'center' && n.mastery_state === 'weak')
      .sort((a, b) => (a.mastery_score ?? 50) - (b.mastery_score ?? 50));
    for (const node of weakNodes) {
      if (out.length >= limit) break;
      const isPrefixedChild = Boolean(node.skill) && node.kind !== 'skill';
      const baseLabel = (
        isPrefixedChild ? node.short_label || node.label : node.label || node.short_label
      ).trim();
      if (!baseLabel) continue;
      const formatted =
        isPrefixedChild && node.skill
          ? `${KG_SKILL_SHORT_VI[node.skill]}: ${baseLabel}`
          : baseLabel;
      pushTopic(formatted);
    }
  }

  return out;
}

const ENGLISH_SKILL_TO_VI: Record<string, string> = {
  speaking: 'Nói',
  reading: 'Đọc',
  writing: 'Viết',
  listening: 'Nghe',
};

const CRAWLER_SUMMARY_PATTERN =
  /^(IELTS|TOEIC|CEFR|General)\s+(Speaking|Reading|Writing|Listening)\s+\(([^)]+)\)\s+from\s+(.+?)\s+\(([^)]+)\)\.\s+(\d+)\s+verified questions\.?$/i;

const TECHNICAL_TITLE_SUFFIX_PATTERN =
  /\s*\((?:[a-z0-9]+(?:-[a-z0-9]+){2,}|Word Atlas CC-BY-4\.0|WAV\s*\+\s*WebVTT)\)\s*$/i;

const DATASET_SPLIT_TAG_PATTERN = /\s*\((?:test|train|validation)\)(?=\s*(?:·|$))/gi;

const CRAWLER_SUBTAG_LABELS: Record<string, string | null> = {
  'ielts practice set': null,
  'ielts academic': 'Học thuật',
  'ielts vocabulary grammar': 'Từ vựng & Ngữ pháp',
};

function formatCrawlerSubtag(raw: string): string | null {
  const normalized = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (Object.hasOwn(CRAWLER_SUBTAG_LABELS, normalized)) {
    return CRAWLER_SUBTAG_LABELS[normalized] ?? null;
  }
  if (/^(?:a1|a2|b1|b2|c1|c2|band\s*\d+(?:\.\d+)?)$/i.test(normalized)) {
    return raw
      .trim()
      .toUpperCase()
      .replace(/^BAND\s*/, 'Band ');
  }
  return null;
}

export interface ExamPaperDisplayInfo {
  title: string;
  summary: string | null;
  attribution: string | null;
}

/**
 * Clean dataset-crawler technical slugs/licenses/splits out of exam titles and localize English crawler summaries
 * while preserving legitimate CEFR/band indicators (e.g. `(B1–B2)`, `(Band 8)`).
 */
export function formatExamPaperDisplay(
  rawTitle: string,
  rawSummary?: string | null,
): ExamPaperDisplayInfo {
  let title = rawTitle
    .trim()
    .replace(DATASET_SPLIT_TAG_PATTERN, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  let attribution: string | null = null;

  const suffixMatch = title.match(TECHNICAL_TITLE_SUFFIX_PATTERN);
  if (suffixMatch) {
    const inner = suffixMatch[0]
      .trim()
      .replace(/^\(|\)$/g, '')
      .trim();
    if (/CC-BY/i.test(inner)) {
      attribution = inner;
    }
    title = title.slice(0, suffixMatch.index).trim();
  }

  let summary: string | null = rawSummary?.trim() || null;
  if (summary) {
    const crawlerMatch = summary.match(CRAWLER_SUMMARY_PATTERN);
    if (crawlerMatch) {
      const [, track, skillEn, level, sourceName, license, questionCount] = crawlerMatch;
      const skillVi = ENGLISH_SKILL_TO_VI[(skillEn ?? '').toLowerCase()] ?? skillEn ?? '';
      const trackDisplay = (track ?? '').toLowerCase() === 'general' ? 'Tiếng Anh' : track;
      const subtag = formatCrawlerSubtag(level ?? '');
      const scope =
        subtag === 'Từ vựng & Ngữ pháp'
          ? `${trackDisplay} ${subtag}`
          : subtag
            ? `${trackDisplay} ${skillVi} (${subtag})`
            : `${trackDisplay} ${skillVi}`;
      summary = `Đề luyện ${scope} · ${questionCount} câu hỏi đã kiểm duyệt.`;
      attribution = `${sourceName} (${license})`;
    }
  }

  return { title, summary, attribution };
}

export const EXAM_SHORTCUT_SKILL_ORDER: readonly ExamSkill[] = [
  'listening',
  'reading',
  'writing',
  'speaking',
];

export const EXAM_SKILL_SHORT_CODES: Readonly<Record<ExamSkill, 'L' | 'R' | 'W' | 'S'>> = {
  listening: 'L',
  reading: 'R',
  writing: 'W',
  speaking: 'S',
};

export const EXAM_SKILL_SHORT_LABELS: Readonly<Record<ExamSkill, string>> = {
  listening: 'Nghe',
  reading: 'Đọc',
  writing: 'Viết',
  speaking: 'Nói',
};

export type ExamLaunchMode = 'exam' | 'practice';

export type ExamHistoryStatusFilter = 'all' | 'submitted' | 'in_progress';

export interface ExamSkillShortcut {
  skill: ExamSkill;
  code: 'L' | 'R' | 'W' | 'S';
  label: string;
  chipLabel: string;
  bestPercent: number | null;
  scoreDisplay: string;
}

export interface ExamAttemptModeMeta {
  mode: ExamAttempt['attempt_mode'];
  label: string;
  shortDescription: string;
  countsTowardProgress: boolean;
}

const ATTEMPT_MODE_META: Readonly<Record<ExamAttempt['attempt_mode'], ExamAttemptModeMeta>> = {
  exam: {
    mode: 'exam',
    label: 'Thi thử',
    shortDescription: 'Bấm giờ làm bài và tính vào xu hướng tiến bộ.',
    countsTowardProgress: true,
  },
  practice: {
    mode: 'practice',
    label: 'Luyện tập',
    shortDescription: 'Không giới hạn thời gian, thoải mái ôn từng kỹ năng.',
    countsTowardProgress: false,
  },
  retry_wrong: {
    mode: 'retry_wrong',
    label: 'Ôn câu sai',
    shortDescription: 'Làm lại các câu từng trả lời chưa đúng.',
    countsTowardProgress: false,
  },
  adaptive: {
    mode: 'adaptive',
    label: 'Thích ứng',
    shortDescription: 'Độ khó tự điều chỉnh theo từng câu trả lời.',
    countsTowardProgress: true,
  },
};

export function resolveExamAttemptModeMeta(mode: ExamAttempt['attempt_mode']): ExamAttemptModeMeta {
  return ATTEMPT_MODE_META[mode];
}

export function resolveExamAttemptModeLabel(mode: ExamAttempt['attempt_mode']): string {
  return ATTEMPT_MODE_META[mode].label;
}

export function isSubmittedExamAttemptStatus(status: ExamAttempt['status']): boolean {
  return status === 'submitted' || status === 'graded' || status === 'expired';
}

export function filterExamAttemptsByStatus<T extends Pick<ExamAttempt, 'status'>>(
  attempts: readonly T[],
  filter: ExamHistoryStatusFilter,
): T[] {
  if (filter === 'all') return [...attempts];
  if (filter === 'in_progress') {
    return attempts.filter((attempt) => attempt.status === 'in_progress');
  }
  return attempts.filter((attempt) => isSubmittedExamAttemptStatus(attempt.status));
}

export function countExamAttemptsByStatus(attempts: readonly Pick<ExamAttempt, 'status'>[]): {
  all: number;
  submitted: number;
  inProgress: number;
} {
  let submitted = 0;
  let inProgress = 0;
  for (const attempt of attempts) {
    if (attempt.status === 'in_progress') {
      inProgress += 1;
    } else if (isSubmittedExamAttemptStatus(attempt.status)) {
      submitted += 1;
    }
  }
  return {
    all: attempts.length,
    submitted,
    inProgress,
  };
}

export function getResumableExamAttempts<
  T extends Pick<ExamAttempt, 'id' | 'status' | 'started_at'>,
>(attempts: readonly T[], limit = 3): T[] {
  const maxItems = Math.max(0, Math.trunc(limit));
  if (maxItems === 0) return [];
  return [...attempts]
    .filter((attempt) => attempt.status === 'in_progress')
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
    .slice(0, maxItems);
}

function isExamSkill(value: string): value is ExamSkill {
  return (
    value === 'listening' || value === 'reading' || value === 'writing' || value === 'speaking'
  );
}

export function derivePaperSkillShortcuts(
  paper: Pick<ExamPaperSummary, 'id' | 'focus_skills' | 'best_percent'>,
  attempts: readonly Pick<
    ExamAttempt,
    'paper_id' | 'status' | 'percent_score' | 'post_submit_summary'
  >[],
): ExamSkillShortcut[] {
  const orderedSkills = EXAM_SHORTCUT_SKILL_ORDER.filter((skill) =>
    paper.focus_skills.includes(skill),
  );
  if (orderedSkills.length === 0) return [];

  const finishedPaperAttempts = attempts.filter(
    (attempt) => attempt.paper_id === paper.id && isSubmittedExamAttemptStatus(attempt.status),
  );
  const isSingleSkillPaper = orderedSkills.length === 1;

  return orderedSkills.map((skill) => {
    const perSkillScores: number[] = [];
    for (const attempt of finishedPaperAttempts) {
      const raw = attempt.post_submit_summary?.skill_percents?.[skill];
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        perSkillScores.push(Math.min(100, Math.max(0, Math.round(raw))));
      }
    }

    let bestPercent: number | null = null;
    if (perSkillScores.length > 0) {
      bestPercent = Math.max(...perSkillScores);
    } else if (isSingleSkillPaper) {
      const attemptScores = finishedPaperAttempts
        .map((attempt) => attempt.percent_score)
        .filter((score) => typeof score === 'number' && Number.isFinite(score))
        .map((score) => Math.min(100, Math.max(0, Math.round(score))));
      if (attemptScores.length > 0) {
        bestPercent = Math.max(...attemptScores);
      } else if (typeof paper.best_percent === 'number' && Number.isFinite(paper.best_percent)) {
        bestPercent = Math.min(100, Math.max(0, Math.round(paper.best_percent)));
      }
    }

    const code = EXAM_SKILL_SHORT_CODES[skill];
    const label = EXAM_SKILL_SHORT_LABELS[skill];
    return {
      skill,
      code,
      label,
      chipLabel: `${label} (${code})`,
      bestPercent,
      scoreDisplay: bestPercent !== null ? `${bestPercent}%` : '—',
    };
  });
}

export function resolveExamAttemptSkills(
  attempt: Pick<ExamAttempt, 'paper_id' | 'adaptive_summary' | 'post_submit_summary'>,
  papersById?: ReadonlyMap<string, Pick<ExamPaperSummary, 'focus_skills'>>,
): ExamSkill[] {
  const adaptiveSkills = attempt.adaptive_summary?.focus_skills;
  if (adaptiveSkills && adaptiveSkills.length > 0) {
    return EXAM_SHORTCUT_SKILL_ORDER.filter((skill) =>
      (adaptiveSkills as readonly string[]).includes(skill),
    );
  }

  const summaryKeys = Object.keys(attempt.post_submit_summary?.skill_percents ?? {}).filter(
    isExamSkill,
  );
  if (summaryKeys.length > 0) {
    return EXAM_SHORTCUT_SKILL_ORDER.filter((skill) => summaryKeys.includes(skill));
  }

  const paperSkills = papersById?.get(attempt.paper_id)?.focus_skills ?? [];
  if (paperSkills.length > 0) {
    return EXAM_SHORTCUT_SKILL_ORDER.filter((skill) => paperSkills.includes(skill));
  }

  return [];
}

export function formatExamSkillListShort(skills: readonly ExamSkill[]): string {
  if (skills.length === 0) return '—';
  return skills
    .map((skill) => `${EXAM_SKILL_SHORT_LABELS[skill]} (${EXAM_SKILL_SHORT_CODES[skill]})`)
    .join(', ');
}

export function canPracticeExamPaper(
  paper: Pick<ExamPaperSummary, 'visibility' | 'source_type' | 'attempts_count'>,
): boolean {
  return paper.visibility !== 'assigned' || paper.attempts_count > 0;
}

export function buildExamAttemptLaunchUrl(
  attemptId: string,
  focusSkill?: ExamSkill | null,
  enrollmentId?: string | null,
): string {
  const base = `/student/de-thi/lam-bai/${encodeURIComponent(attemptId)}`;
  const params = new URLSearchParams();
  if (focusSkill) params.set('ky-nang', focusSkill);
  if (enrollmentId) params.set('ho-so', enrollmentId);
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

export function parseFocusSkillParam(raw: string | null | undefined): ExamSkill | null {
  if (!raw) return null;
  const clean = raw.trim().toLowerCase();
  return isExamSkill(clean) ? clean : null;
}

export function resolveExamAttemptResultSummary(
  attempt: Pick<
    ExamAttempt,
    | 'status'
    | 'needs_teacher_review'
    | 'auto_score'
    | 'total_score'
    | 'max_score'
    | 'percent_score'
    | 'passed'
  >,
): {
  label: string;
  detail: string | null;
  badgeVariant: 'warning' | 'info' | 'success' | 'secondary';
} {
  if (attempt.status === 'in_progress') {
    return {
      label: 'Đang làm',
      detail: null,
      badgeVariant: 'warning',
    };
  }
  if (attempt.needs_teacher_review) {
    return {
      label: `${attempt.auto_score}/${attempt.max_score} điểm`,
      detail: 'Chờ chấm tự luận',
      badgeVariant: 'info',
    };
  }
  return {
    label: `${attempt.percent_score}%`,
    detail: `${attempt.total_score}/${attempt.max_score} điểm`,
    badgeVariant: attempt.passed ? 'success' : 'secondary',
  };
}

export type ExamDifficultyTier = 'all' | 'beginner' | 'intermediate' | 'advanced';

export type ExamTaskTypeId =
  | 'task_1'
  | 'task_2'
  | 'part_1'
  | 'part_2'
  | 'part_3'
  | 'part_4'
  | 'part_5_7'
  | 'reading_passage'
  | 'vocab_grammar'
  | 'full_mock';

export interface ExamTaskTypeOption {
  readonly id: ExamTaskTypeId;
  readonly label: string;
  readonly count: number;
}

export interface ExamSkillKpiSummary {
  readonly availableCount: number;
  readonly completedCount: number;
  readonly latestPercent: number | null;
  readonly bestPercent: number | null;
}

const DIFFICULTY_TIER_LABELS: Readonly<Record<ExamDifficultyTier, string>> = {
  all: 'Tất cả',
  beginner: 'Làm quen',
  intermediate: 'Trung cấp',
  advanced: 'Nâng cao',
};

export const EXAM_DIFFICULTY_TIER_OPTIONS: ReadonlyArray<{
  id: ExamDifficultyTier;
  label: string;
}> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'beginner', label: 'Làm quen' },
  { id: 'intermediate', label: 'Trung cấp' },
  { id: 'advanced', label: 'Nâng cao' },
];

const EXAM_TASK_TYPE_CATALOG: ReadonlyArray<{ id: ExamTaskTypeId; label: string }> = [
  { id: 'task_1', label: 'Task 1' },
  { id: 'task_2', label: 'Task 2' },
  { id: 'part_1', label: 'Part 1' },
  { id: 'part_2', label: 'Part 2' },
  { id: 'part_3', label: 'Part 3' },
  { id: 'part_4', label: 'Part 4' },
  { id: 'part_5_7', label: 'Part 5–7' },
  { id: 'reading_passage', label: 'Đọc hiểu đoạn văn' },
  { id: 'vocab_grammar', label: 'Từ vựng & Ngữ pháp' },
  { id: 'full_mock', label: 'Đề tổng hợp' },
];

export function resolveExamDifficultyTier(
  cefrLevel: ExamCefrLevel,
): Exclude<ExamDifficultyTier, 'all'> {
  if (cefrLevel === 'A1' || cefrLevel === 'A2') return 'beginner';
  if (cefrLevel === 'C1' || cefrLevel === 'C2') return 'advanced';
  return 'intermediate';
}

export function resolveExamDifficultyTierLabel(tier: ExamDifficultyTier): string {
  return DIFFICULTY_TIER_LABELS[tier];
}

export function isExamPracticeLookupEnabled(attemptMode: string | null | undefined): boolean {
  return attemptMode === 'practice';
}

export function formatLearnerSyncCardsLabel(cardsCreated: number): string {
  const count = Math.max(0, Math.trunc(cardsCreated));
  return count > 0 ? `+${count} thẻ ôn tập mới` : 'Không phát sinh thẻ lỗi mới';
}

export function inferExamPaperTaskTypes(
  paper: Pick<ExamPaperSummary, 'title' | 'summary' | 'exam_track' | 'focus_skills'>,
): ExamTaskTypeId[] {
  const combined = `${paper.title} ${paper.summary ?? ''}`.toLowerCase();
  const matched = new Set<ExamTaskTypeId>();

  if (
    /\btask\s*1\b/.test(combined) ||
    (paper.focus_skills.includes('writing') &&
      /\b(bar\s+chart|line\s+graph|pie\s+chart|process|table|map|chart|diagram|report|letter)\b/.test(
        combined,
      ))
  ) {
    matched.add('task_1');
  }
  if (
    /\btask\s*2\b/.test(combined) ||
    (paper.focus_skills.includes('writing') &&
      /\b(opinion|discussion|essay|argumentative|advantage|disadvantage)\b/.test(combined))
  ) {
    matched.add('task_2');
  }
  if (
    /\bpart\s*1\b/.test(combined) ||
    (paper.focus_skills.includes('speaking') && /\binterview\b/.test(combined))
  ) {
    matched.add('part_1');
  }
  if (/\bpart\s*2\b/.test(combined) || /\bcue\s*card\b/.test(combined)) {
    matched.add('part_2');
  }
  if (
    /\bpart\s*3\b/.test(combined) ||
    (paper.focus_skills.includes('speaking') && /\bdiscussion\b/.test(combined))
  ) {
    matched.add('part_3');
  }
  if (/\bpart\s*4\b/.test(combined)) {
    matched.add('part_4');
  }
  if (/\bpart\s*[567]\b/.test(combined) || /\bpart\s*5\s*[-–]\s*7\b/.test(combined)) {
    matched.add('part_5_7');
  }
  if (
    /\b(passage|reading\s+comprehension|true\s*\/?\s*false|matching\s+headings)\b/.test(combined) ||
    (paper.focus_skills.includes('reading') &&
      paper.focus_skills.length === 1 &&
      !matched.has('part_5_7') &&
      !/\b(vocabulary|grammar|từ vựng|ngữ pháp)\b/.test(combined))
  ) {
    matched.add('reading_passage');
  }
  if (/\b(vocabulary|grammar|từ vựng|ngữ pháp)\b/.test(combined)) {
    matched.add('vocab_grammar');
  }
  if (paper.focus_skills.length >= 2 || /\b(full\s+test|mock|tổng hợp)\b/.test(combined)) {
    matched.add('full_mock');
  }

  return EXAM_TASK_TYPE_CATALOG.map((item) => item.id).filter((id) => matched.has(id));
}

export function collectAvailableExamTaskTypes(
  papers: ReadonlyArray<
    Pick<ExamPaperSummary, 'title' | 'summary' | 'exam_track' | 'focus_skills'>
  >,
  skillFilter: 'all' | ExamSkill,
): ExamTaskTypeOption[] {
  const counts = new Map<ExamTaskTypeId, number>();
  for (const paper of papers) {
    if (skillFilter !== 'all' && !paper.focus_skills.includes(skillFilter)) continue;
    for (const taskType of inferExamPaperTaskTypes(paper)) {
      counts.set(taskType, (counts.get(taskType) ?? 0) + 1);
    }
  }

  return EXAM_TASK_TYPE_CATALOG.filter((item) => (counts.get(item.id) ?? 0) > 0).map((item) => ({
    id: item.id,
    label: item.label,
    count: counts.get(item.id) ?? 0,
  }));
}

export function filterExamPapers<
  T extends Pick<
    ExamPaperSummary,
    'title' | 'summary' | 'exam_track' | 'cefr_level' | 'focus_skills'
  >,
>(input: {
  papers: readonly T[];
  trackFilter: 'all' | ExamTrack;
  skillFilter: 'all' | ExamSkill;
  difficultyTier: ExamDifficultyTier;
  taskType: 'all' | ExamTaskTypeId;
}): T[] {
  return input.papers.filter((paper) => {
    if (input.trackFilter !== 'all' && paper.exam_track !== input.trackFilter) return false;
    if (input.skillFilter !== 'all' && !paper.focus_skills.includes(input.skillFilter))
      return false;
    if (
      input.difficultyTier !== 'all' &&
      resolveExamDifficultyTier(paper.cefr_level) !== input.difficultyTier
    ) {
      return false;
    }
    if (input.taskType !== 'all' && !inferExamPaperTaskTypes(paper).includes(input.taskType)) {
      return false;
    }
    return true;
  });
}

export function computeExamSkillKpis(
  papers: ReadonlyArray<Pick<ExamPaperSummary, 'id' | 'focus_skills'>>,
  attempts: ReadonlyArray<
    Pick<
      ExamAttempt,
      | 'paper_id'
      | 'status'
      | 'started_at'
      | 'percent_score'
      | 'post_submit_summary'
      | 'adaptive_summary'
    >
  >,
  skillFilter: 'all' | ExamSkill,
): ExamSkillKpiSummary {
  const uniquePapers = new Map<string, Pick<ExamPaperSummary, 'id' | 'focus_skills'>>();
  for (const paper of papers) {
    uniquePapers.set(paper.id, paper);
  }

  const availableCount =
    skillFilter === 'all'
      ? uniquePapers.size
      : Array.from(uniquePapers.values()).filter((p) => p.focus_skills.includes(skillFilter))
          .length;

  const finishedSorted = [...attempts]
    .filter((att) => isSubmittedExamAttemptStatus(att.status))
    .sort((a, b) => {
      const aTime = Date.parse(a.post_submit_summary?.completed_at ?? a.started_at);
      const bTime = Date.parse(b.post_submit_summary?.completed_at ?? b.started_at);
      return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
    });

  const matchedScores: number[] = [];
  let completedCount = 0;

  for (const att of finishedSorted) {
    if (skillFilter === 'all') {
      completedCount += 1;
      if (typeof att.percent_score === 'number' && Number.isFinite(att.percent_score)) {
        matchedScores.push(Math.min(100, Math.max(0, Math.round(att.percent_score))));
      }
      continue;
    }

    const attSkills = resolveExamAttemptSkills(att, uniquePapers);
    if (!attSkills.includes(skillFilter)) continue;

    completedCount += 1;
    const rawSkillPct = att.post_submit_summary?.skill_percents?.[skillFilter];
    if (typeof rawSkillPct === 'number' && Number.isFinite(rawSkillPct)) {
      matchedScores.push(Math.min(100, Math.max(0, Math.round(rawSkillPct))));
    } else if (
      attSkills.length === 1 &&
      typeof att.percent_score === 'number' &&
      Number.isFinite(att.percent_score)
    ) {
      matchedScores.push(Math.min(100, Math.max(0, Math.round(att.percent_score))));
    }
  }

  return {
    availableCount,
    completedCount,
    latestPercent: matchedScores.length > 0 ? (matchedScores[0] ?? null) : null,
    bestPercent: matchedScores.length > 0 ? Math.max(...matchedScores) : null,
  };
}
