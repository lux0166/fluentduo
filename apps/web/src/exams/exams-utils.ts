import type { Output } from '../api';

export type ExamHubResponse = Output<'/api/v1/exams/student-hub'>;
export type ExamPaperSummary = ExamHubResponse['assigned_exams'][number];
export type ExamPaperDetail = Output<'/api/v1/exams/papers/{id}'>;
export type ExamQuestion = ExamPaperDetail['questions'][number];
export type ExamAttachment = ExamPaperDetail['attachments'][number];
export type ExamAttempt = Output<'/api/v1/exams/attempts/{id}'>['attempt'];
export type ExamAttemptRunnerData = Output<'/api/v1/exams/attempts/{id}'>;
export type ExamTrack = ExamPaperSummary['exam_track'];
export type ExamQuestionType = ExamQuestion['question_type'];
export type ExamSkill = ExamQuestion['skill'];
export type ExamGradingDetail = ExamAttempt['grading_details'][string];

export type QuestionNodeStatus =
  'correct' | 'wrong' | 'pending' | 'flagged' | 'answered' | 'unanswered';

export interface TeacherDraftQuestion {
  skill: ExamSkill;
  question_type: ExamQuestionType;
  passage: string;
  prompt: string;
  options: Array<{ key: string; text: string }>;
  correct_answer: string;
  explanation: string;
  points: number;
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
