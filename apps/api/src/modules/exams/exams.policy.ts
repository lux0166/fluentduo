import type { Skill } from '../learning/learning.public';
import { containsPromptInjectionMarkup } from '../ai/domain/output-validator';
import type { CefrLevel, ExamOption, ExamQuestionType, ExamTrack } from './exams.dto';

export interface ExamQuestionRecord {
  id: string;
  order_index: number;
  skill: Skill;
  question_type: ExamQuestionType;
  passage: string | null;
  prompt: string;
  options: ExamOption[];
  correct_answer: string | null;
  explanation: string;
  points: number;
}

export interface MaskedExamQuestion {
  id: string;
  order_index: number;
  skill: Skill;
  question_type: ExamQuestionType;
  passage: string | null;
  prompt: string;
  options: ExamOption[];
  correct_answer: string | null;
  explanation: string | null;
  points: number;
}

export interface QuestionGradingDetail {
  awarded_points: number;
  max_points: number;
  is_correct: boolean | null;
  needs_manual: boolean;
  comment: string | null;
}

export interface AttemptObjectiveGradingResult {
  details: Record<string, QuestionGradingDetail>;
  autoScore: number;
  maxScore: number;
  percentScore: number;
  wrongQuestionIds: string[];
  needsManualReview: boolean;
}

export interface AiExamDraftQuestion {
  skill: Skill;
  question_type: ExamQuestionType;
  passage: string | null;
  prompt: string;
  options: ExamOption[];
  correct_answer: string | null;
  explanation: string;
  points: number;
}

export interface AiExamDraft {
  title: string;
  summary: string;
  questions: AiExamDraftQuestion[];
}

export interface AiEssayGradeCandidate {
  awarded_points: number;
  comment: string;
}

const EXPIRATION_GRACE_MS = 30_000;

export function normalizeShortAnswer(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/[.,!?;:'"()[\]]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function gradeObjectiveQuestion(
  question: ExamQuestionRecord,
  submittedRaw: string | null | undefined,
): QuestionGradingDetail {
  if (question.question_type === 'essay') {
    return {
      awarded_points: 0,
      max_points: question.points,
      is_correct: null,
      needs_manual: true,
      comment: null,
    };
  }
  const expected = normalizeShortAnswer(question.correct_answer);
  const actual = normalizeShortAnswer(submittedRaw);
  const isCorrect = expected.length > 0 && actual.length > 0 && actual === expected;
  return {
    awarded_points: isCorrect ? question.points : 0,
    max_points: question.points,
    is_correct: isCorrect,
    needs_manual: false,
    comment: null,
  };
}

export function roundScore(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computePercentScore(totalScore: number, maxScore: number): number {
  if (maxScore <= 0) return 0;
  return Math.min(100, Math.max(0, roundScore((totalScore / maxScore) * 100)));
}

export function gradeAttemptObjective(
  questions: readonly ExamQuestionRecord[],
  answers: Readonly<Record<string, string>>,
): AttemptObjectiveGradingResult {
  const details: Record<string, QuestionGradingDetail> = {};
  let autoScore = 0;
  let maxScore = 0;
  const wrongQuestionIds: string[] = [];
  let needsManualReview = false;

  for (const question of questions) {
    maxScore += question.points;
    const detail = gradeObjectiveQuestion(question, answers[question.id]);
    details[question.id] = detail;
    if (detail.needs_manual) {
      needsManualReview = true;
    } else {
      autoScore += detail.awarded_points;
      if (detail.is_correct === false) {
        wrongQuestionIds.push(question.id);
      }
    }
  }

  const roundedAuto = roundScore(autoScore);
  return {
    details,
    autoScore: roundedAuto,
    maxScore,
    percentScore: computePercentScore(roundedAuto, maxScore),
    wrongQuestionIds,
    needsManualReview,
  };
}

export function maskQuestionForStudent(
  question: ExamQuestionRecord,
  revealAnswers: boolean,
): MaskedExamQuestion {
  return {
    id: question.id,
    order_index: question.order_index,
    skill: question.skill,
    question_type: question.question_type,
    passage: question.passage,
    prompt: question.prompt,
    options: question.options,
    correct_answer: revealAnswers ? question.correct_answer : null,
    explanation: revealAnswers ? question.explanation : null,
    points: question.points,
  };
}

export function isAttemptExpired(
  expiresAt: Date | null,
  now: Date,
  withGraceWindow = false,
): boolean {
  if (!expiresAt) return false;
  const threshold = expiresAt.getTime() + (withGraceWindow ? EXPIRATION_GRACE_MS : 0);
  return now.getTime() > threshold;
}

export function applyTeacherManualGrades(
  questions: readonly ExamQuestionRecord[],
  existingDetails: Readonly<Record<string, QuestionGradingDetail>>,
  autoScore: number,
  grades: ReadonlyArray<{ question_id: string; awarded_points: number; comment: string }>,
): {
  details: Record<string, QuestionGradingDetail>;
  manualScore: number;
  totalScore: number;
  maxScore: number;
  percentScore: number;
  needsTeacherReview: boolean;
} {
  const questionMap = new Map(questions.map((q) => [q.id, q]));
  const details: Record<string, QuestionGradingDetail> = { ...existingDetails };

  for (const entry of grades) {
    const question = questionMap.get(entry.question_id);
    if (!question) {
      throw new Error(`UNKNOWN_QUESTION:${entry.question_id}`);
    }
    if (!Number.isFinite(entry.awarded_points) || entry.awarded_points < 0) {
      throw new Error(`NEGATIVE_POINTS:${entry.question_id}`);
    }
    if (entry.awarded_points > question.points) {
      throw new Error(`EXCEEDS_MAX_POINTS:${entry.question_id}`);
    }
    details[question.id] = {
      awarded_points: roundScore(entry.awarded_points),
      max_points: question.points,
      is_correct: entry.awarded_points >= question.points * 0.7,
      needs_manual: false,
      comment: entry.comment.trim() || null,
    };
  }

  let manualScore = 0;
  let maxScore = 0;
  let remainingManual = false;
  for (const question of questions) {
    maxScore += question.points;
    const detail = details[question.id];
    if (question.question_type === 'essay') {
      if (!detail || detail.needs_manual) {
        remainingManual = true;
      } else {
        manualScore += detail.awarded_points;
      }
    }
  }

  const roundedManual = roundScore(manualScore);
  const totalScore = roundScore(autoScore + roundedManual);
  return {
    details,
    manualScore: roundedManual,
    totalScore,
    maxScore,
    percentScore: computePercentScore(totalScore, maxScore),
    needsTeacherReview: remainingManual,
  };
}

export function validateAiExamDraft(
  candidate: unknown,
): { ok: true; data: AiExamDraft } | { ok: false; reason: string } {
  if (!candidate || typeof candidate !== 'object') {
    return { ok: false, reason: 'Candidate must be an object' };
  }
  const obj = candidate as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const summary = typeof obj.summary === 'string' ? obj.summary.trim() : '';
  if (title.length < 3 || title.length > 160) {
    return { ok: false, reason: 'Invalid exam title length' };
  }
  if (containsPromptInjectionMarkup(title) || containsPromptInjectionMarkup(summary)) {
    return { ok: false, reason: 'Prompt injection markup detected in header' };
  }
  if (!Array.isArray(obj.questions) || obj.questions.length < 1 || obj.questions.length > 20) {
    return { ok: false, reason: 'Questions must contain 1..20 items' };
  }

  const normalizedQuestions: AiExamDraftQuestion[] = [];
  const validSkills = new Set<string>(['speaking', 'listening', 'reading', 'writing']);
  const validTypes = new Set<string>(['mcq', 'true_false', 'short_answer', 'essay']);

  for (const rawQ of obj.questions) {
    if (!rawQ || typeof rawQ !== 'object') {
      return { ok: false, reason: 'Question item must be an object' };
    }
    const q = rawQ as Record<string, unknown>;
    const skill = typeof q.skill === 'string' ? q.skill.trim() : '';
    const qType = typeof q.question_type === 'string' ? q.question_type.trim() : '';
    const prompt = typeof q.prompt === 'string' ? q.prompt.trim() : '';
    const passage = typeof q.passage === 'string' && q.passage.trim() ? q.passage.trim() : null;
    const explanation = typeof q.explanation === 'string' ? q.explanation.trim() : '';
    const points = typeof q.points === 'number' && Number.isInteger(q.points) ? q.points : 0;

    if (!validSkills.has(skill) || !validTypes.has(qType)) {
      return { ok: false, reason: 'Invalid question skill or type' };
    }
    if (prompt.length < 2 || prompt.length > 2000) {
      return { ok: false, reason: 'Invalid prompt length' };
    }
    if (
      containsPromptInjectionMarkup(prompt) ||
      (passage && containsPromptInjectionMarkup(passage)) ||
      containsPromptInjectionMarkup(explanation)
    ) {
      return { ok: false, reason: 'Prompt injection markup detected in question' };
    }
    if (points < 1 || points > 20) {
      return { ok: false, reason: 'Invalid question points' };
    }

    const rawOptions = Array.isArray(q.options) ? q.options : [];
    const options: ExamOption[] = [];
    for (const opt of rawOptions) {
      if (!opt || typeof opt !== 'object') {
        return { ok: false, reason: 'Option must be an object' };
      }
      const key =
        typeof (opt as Record<string, unknown>).key === 'string'
          ? String((opt as Record<string, unknown>).key).trim()
          : '';
      const textVal =
        typeof (opt as Record<string, unknown>).text === 'string'
          ? String((opt as Record<string, unknown>).text).trim()
          : '';
      if (!key || !textVal) {
        return { ok: false, reason: 'Option missing key or text' };
      }
      options.push({ key, text: textVal });
    }

    let correctAnswer =
      typeof q.correct_answer === 'string' && q.correct_answer.trim()
        ? q.correct_answer.trim()
        : null;

    if (qType === 'mcq' || qType === 'true_false') {
      if (options.length < 2) {
        return { ok: false, reason: `${qType} requires at least 2 options` };
      }
      const expectedKey = correctAnswer?.toLowerCase();
      if (!expectedKey || !options.some((o) => o.key.toLowerCase() === expectedKey)) {
        return { ok: false, reason: `${qType} correct_answer must match an option key` };
      }
    } else if (qType === 'short_answer') {
      if (!correctAnswer) {
        return { ok: false, reason: 'short_answer requires correct_answer' };
      }
    } else if (qType === 'essay') {
      correctAnswer = null;
    }

    normalizedQuestions.push({
      skill: skill as Skill,
      question_type: qType as ExamQuestionType,
      passage,
      prompt,
      options,
      correct_answer: correctAnswer,
      explanation,
      points,
    });
  }

  return {
    ok: true,
    data: {
      title,
      summary,
      questions: normalizedQuestions,
    },
  };
}

export function buildFixtureAiExamDraft(input: {
  exam_track: ExamTrack;
  cefr_level: CefrLevel;
  focus_skills: Skill[];
  duration_minutes: number;
  topic_hint?: string | undefined;
  weak_topics: string[];
}): AiExamDraft {
  const trackLabel = input.exam_track.toUpperCase();
  const topicText =
    input.topic_hint?.trim() || input.weak_topics[0] || 'Workplace & Academic Communication';
  const safeTopic = topicText.replace(/[<>]/g, '').slice(0, 80);

  const questions: AiExamDraftQuestion[] = [
    {
      skill: input.focus_skills[0] ?? 'reading',
      question_type: 'mcq',
      passage: `Recent pilot programs focused on ${safeTopic} show that structured weekly review raises retention rates by 28% when learners test themselves immediately after reading key notes.`,
      prompt: `According to the passage on ${safeTopic}, what drives the 28% improvement in retention?`,
      options: [
        { key: 'A', text: 'Skipping weekly review cycles completely' },
        { key: 'B', text: 'Testing comprehension shortly after studying notes' },
        { key: 'C', text: 'Reading silently without checking answers' },
        { key: 'D', text: 'Memorizing isolated words out of context' },
      ],
      correct_answer: 'B',
      explanation:
        'Đoạn văn nêu rõ việc tự kiểm tra ngay sau khi đọc ghi chú ("test themselves immediately") tạo mức cải thiện 28%.',
      points: 1,
    },
    {
      skill: 'reading',
      question_type: 'true_false',
      passage: `Recent pilot programs focused on ${safeTopic} show that structured weekly review raises retention rates by 28% when learners test themselves immediately after reading key notes.`,
      prompt: 'True or False: Weekly review programs produced a measurable decrease in retention.',
      options: [
        { key: 'true', text: 'Đúng (True)' },
        { key: 'false', text: 'Sai (False)' },
      ],
      correct_answer: 'false',
      explanation: 'Tỷ lệ ghi nhớ tăng 28% ("raises retention rates"), không phải giảm.',
      points: 1,
    },
    {
      skill: 'reading',
      question_type: 'mcq',
      passage: null,
      prompt: `Choose the most natural collocation for ${safeTopic}: "Teams should ___ clear milestones before launching a shared initiative."`,
      options: [
        { key: 'A', text: 'establish' },
        { key: 'B', text: 'collapse' },
        { key: 'C', text: 'hesitate' },
        { key: 'D', text: 'omit' },
      ],
      correct_answer: 'A',
      explanation:
        '"establish clear milestones" là cụm động từ chuẩn chỉ việc đặt cột mốc rõ ràng.',
      points: 1,
    },
    {
      skill: 'reading',
      question_type: 'short_answer',
      passage: null,
      prompt:
        'Fill in ONE word: "Constructive feedback relies ___ specific examples rather than vague praise."',
      options: [],
      correct_answer: 'on',
      explanation: 'Động từ "rely" luôn đi với giới từ "on" (dựa vào).',
      points: 1,
    },
  ];

  if (input.exam_track !== 'toeic') {
    questions.push({
      skill: 'writing',
      question_type: 'essay',
      passage: null,
      prompt: `Write a focused 70–100 word response on "${safeTopic}": state one practical challenge learners face and one actionable habit that solves it.`,
      options: [],
      correct_answer: null,
      explanation:
        'Bài viết cần mở đầu trực diện vào thách thức, đưa ra giải pháp cụ thể kèm ví dụ và giữ đúng thì động từ.',
      points: 4,
    });
  } else {
    questions.push({
      skill: 'reading',
      question_type: 'mcq',
      passage: null,
      prompt:
        'Please circulate the revised timeline ___ all department leads no later than 5:00 PM today.',
      options: [
        { key: 'A', text: 'among' },
        { key: 'B', text: 'between' },
        { key: 'C', text: 'while' },
        { key: 'D', text: 'during' },
      ],
      correct_answer: 'A',
      explanation: 'Với nhiều trưởng bộ phận ("all department leads"), dùng giới từ "among".',
      points: 1,
    });
  }

  return {
    title: `Đề kiểm tra ${trackLabel} (${input.cefr_level}) · ${safeTopic}`,
    summary: input.weak_topics.length
      ? `Đề AI tổng hợp từ điểm yếu Knowledge Graph (${input.weak_topics.slice(0, 2).join(', ')}) trong ${input.duration_minutes} phút.`
      : `Đề kiểm tra ${trackLabel} trình độ ${input.cefr_level} thời lượng ${input.duration_minutes} phút.`,
    questions,
  };
}

export function buildAiExamPrompt(input: {
  exam_track: ExamTrack;
  cefr_level: CefrLevel;
  focus_skills: Skill[];
  duration_minutes: number;
  topic_hint?: string | undefined;
  weak_topics: string[];
}): { system: string; user: string; jsonSchema: Record<string, unknown> } {
  const questionCount = input.duration_minutes >= 20 ? 6 : 5;
  const system = [
    'You are FluentDuo Senior Assessment Author.',
    'Generate a cohesive English proficiency mini-exam strictly matching the JSON schema.',
    'Keep passages concise (40-90 words), unambiguous, and free of any HTML/XML tags.',
    'MCQ must have 4 options with keys "A","B","C","D" and correct_answer matching one key.',
    'true_false must have 2 options with keys "true","false" and correct_answer "true" or "false".',
    'short_answer must have empty options [] and a 1-2 word exact correct_answer.',
    'Include 1 essay question (points: 4, correct_answer: null, options: []) when "writing" is in focus_skills.',
    'Write explanations in clear concise Vietnamese explaining WHY the answer is correct.',
  ].join(' ');

  const user = JSON.stringify({
    exam_track: input.exam_track,
    cefr_level: input.cefr_level,
    focus_skills: input.focus_skills,
    duration_minutes: input.duration_minutes,
    question_count: questionCount,
    topic_hint: input.topic_hint ?? null,
    learner_weak_topics: input.weak_topics,
  });

  const jsonSchema: Record<string, unknown> = {
    type: 'object',
    additionalProperties: false,
    required: ['title', 'summary', 'questions'],
    properties: {
      title: { type: 'string' },
      summary: { type: 'string' },
      questions: {
        type: 'array',
        minItems: 4,
        maxItems: 8,
        items: {
          type: 'object',
          additionalProperties: false,
          required: [
            'skill',
            'question_type',
            'passage',
            'prompt',
            'options',
            'correct_answer',
            'explanation',
            'points',
          ],
          properties: {
            skill: { enum: ['reading', 'writing', 'listening', 'speaking'] },
            question_type: { enum: ['mcq', 'true_false', 'short_answer', 'essay'] },
            passage: { type: ['string', 'null'] },
            prompt: { type: 'string' },
            options: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['key', 'text'],
                properties: {
                  key: { type: 'string' },
                  text: { type: 'string' },
                },
              },
            },
            correct_answer: { type: ['string', 'null'] },
            explanation: { type: 'string' },
            points: { type: 'integer', minimum: 1, maximum: 10 },
          },
        },
      },
    },
  };

  return { system, user, jsonSchema };
}

export function buildFixtureEssayGrade(maxPoints: number, answer: string): AiEssayGradeCandidate {
  const words = answer.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) {
    return {
      awarded_points: 0,
      comment: 'Chưa có bài viết cho câu tự luận này.',
    };
  }
  const ratio = words >= 55 ? 0.85 : words >= 30 ? 0.7 : 0.45;
  const awarded = roundScore(maxPoints * ratio);
  return {
    awarded_points: Math.min(maxPoints, awarded),
    comment:
      words >= 55
        ? 'Bài viết đủ ý và có cấu trúc rõ ràng; nên đa dạng thêm liên từ học thuật để đạt điểm tối đa.'
        : 'Bài viết đã nêu được ý chính nhưng còn ngắn; hãy bổ sung ví dụ minh họa và câu kết.',
  };
}
