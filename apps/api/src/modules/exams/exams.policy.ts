import type { Skill } from '../learning/learning.public';
import { containsPromptInjectionMarkup } from '../ai/domain/output-validator';
import {
  buildDefaultRubricForQuestion,
  examQuestionRubricSchema,
  type ExamQuestionRubric,
} from './content-validation.policy';
import type {
  CefrLevel,
  ExamAiSuggestion,
  ExamHighlightedError,
  ExamOption,
  ExamQuestionProvenance,
  ExamQuestionType,
  ExamRubricCriterionGrade,
  ExamTrack,
} from './exams.dto';

export interface ExamQuestionRecord {
  id: string;
  order_index: number;
  skill: Skill;
  question_type: ExamQuestionType;
  passage: string | null;
  prompt: string;
  options: ExamOption[];
  correct_answer: string | null;
  accepted_answers?: string[] | undefined;
  explanation: string;
  points: number;
  rubric?: ExamQuestionRubric | null | undefined;
  cefr_level?: CefrLevel | undefined;
  topics?: string[] | undefined;
  transcript?: string | null | undefined;
  audio_attachment_id?: string | null | undefined;
  provenance?: ExamQuestionProvenance | undefined;
  source_paper_id?: string | null | undefined;
  source_attribution?: string | null | undefined;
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
  rubric?: ExamQuestionRubric | null | undefined;
  transcript?: string | null | undefined;
  audio_attachment_id?: string | null | undefined;
  provenance?: ExamQuestionProvenance | undefined;
  source_paper_id?: string | null | undefined;
}

export interface QuestionGradingDetail {
  awarded_points: number;
  max_points: number;
  is_correct: boolean | null;
  needs_manual: boolean;
  comment: string | null;
  grading_mode?: 'deterministic' | 'ai_rubric' | 'ai_partial_rubric' | 'manual' | undefined;
  criterion_scores?: ExamRubricCriterionGrade[] | undefined;
  strengths?: string[] | undefined;
  improvements?: string[] | undefined;
  highlighted_errors?: ExamHighlightedError[] | undefined;
  suggested_band?: number | null | undefined;
  ai_suggestion?: ExamAiSuggestion | null | undefined;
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
  accepted_answers?: string[] | undefined;
  explanation: string;
  points: number;
  rubric?: ExamQuestionRubric | null | undefined;
  cefr_level?: CefrLevel | undefined;
  topics?: string[] | undefined;
  transcript?: string | null | undefined;
  audio_attachment_id?: string | null | undefined;
  provenance?: ExamQuestionProvenance | undefined;
  source_paper_id?: string | null | undefined;
  source_attribution?: string | null | undefined;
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
    .replace(/[-–—]+/g, ' ')
    .replace(/(?<!\d)\.|\.(?!\d)|[,!?;:'"()[\]]+/g, '')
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
  const actual = normalizeShortAnswer(submittedRaw);
  let isCorrect = false;
  if (actual.length > 0) {
    if (question.question_type === 'short_answer') {
      const accepted = [question.correct_answer, ...(question.accepted_answers ?? [])]
        .map((candidate) => normalizeShortAnswer(candidate))
        .filter(Boolean);
      isCorrect = accepted.includes(actual);
    } else {
      const expected = normalizeShortAnswer(question.correct_answer);
      isCorrect = expected.length > 0 && actual === expected;
    }
  }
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
  let maskedRubric: ExamQuestionRubric | null | undefined = question.rubric;
  if (maskedRubric && !revealAnswers && maskedRubric.sample_answer !== undefined) {
    const { sample_answer: _hidden, ...rest } = maskedRubric;
    void _hidden;
    maskedRubric = rest;
  }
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
    ...(maskedRubric !== undefined ? { rubric: maskedRubric } : {}),
    ...(question.transcript !== undefined
      ? { transcript: revealAnswers ? question.transcript : null }
      : {}),
    ...(question.audio_attachment_id !== undefined
      ? { audio_attachment_id: question.audio_attachment_id }
      : {}),
    ...(question.provenance !== undefined ? { provenance: question.provenance } : {}),
    ...(question.source_paper_id !== undefined
      ? { source_paper_id: question.source_paper_id }
      : {}),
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
    const prior = details[question.id];
    details[question.id] = {
      ...(prior?.criterion_scores ? { criterion_scores: prior.criterion_scores } : {}),
      ...(prior?.strengths ? { strengths: prior.strengths } : {}),
      ...(prior?.improvements ? { improvements: prior.improvements } : {}),
      ...(prior?.highlighted_errors ? { highlighted_errors: prior.highlighted_errors } : {}),
      ...(prior?.suggested_band !== undefined ? { suggested_band: prior.suggested_band } : {}),
      ...(prior?.ai_suggestion !== undefined ? { ai_suggestion: prior.ai_suggestion } : {}),
      awarded_points: roundScore(entry.awarded_points),
      max_points: question.points,
      is_correct: entry.awarded_points >= question.points * 0.7,
      needs_manual: false,
      grading_mode: 'manual',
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
  if (!Array.isArray(obj.questions) || obj.questions.length < 1 || obj.questions.length > 40) {
    return { ok: false, reason: 'Questions must contain 1..40 items' };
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

    let parsedRubric: ExamQuestionRubric | null | undefined;
    if (q.rubric !== undefined && q.rubric !== null) {
      const checkedRubric = examQuestionRubricSchema.safeParse(q.rubric);
      if (!checkedRubric.success) {
        return { ok: false, reason: 'Invalid question rubric structure' };
      }
      if (
        checkedRubric.data.criteria.some(
          (c) =>
            containsPromptInjectionMarkup(c.title) || containsPromptInjectionMarkup(c.description),
        ) ||
        (checkedRubric.data.sample_answer &&
          containsPromptInjectionMarkup(checkedRubric.data.sample_answer))
      ) {
        return { ok: false, reason: 'Prompt injection markup detected in rubric' };
      }
      parsedRubric = checkedRubric.data;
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
      ...(parsedRubric !== undefined ? { rubric: parsedRubric } : {}),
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

  const primaryObjectiveSkill: Skill = input.focus_skills.includes('reading')
    ? 'reading'
    : (input.focus_skills.find((s) => s !== 'listening') ?? 'reading');

  const questions: AiExamDraftQuestion[] = [
    {
      skill:
        primaryObjectiveSkill === 'writing' || primaryObjectiveSkill === 'speaking'
          ? 'reading'
          : primaryObjectiveSkill,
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
      provenance: 'generated',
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
      provenance: 'generated',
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
      provenance: 'generated',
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
      provenance: 'generated',
    },
  ];

  const wantsSpeaking = input.focus_skills.includes('speaking');
  const wantsWriting = input.focus_skills.includes('writing');

  if (wantsSpeaking) {
    questions.push({
      skill: 'speaking',
      question_type: 'essay',
      passage: null,
      prompt: `Speaking Cue Card (${input.cefr_level}) — Describe a practical situation related to "${safeTopic}". Outline your response (60–110 words) covering what happened, how you handled it, and what you learned.`,
      options: [],
      correct_answer: null,
      explanation:
        'Trả lời mạch lạc theo 3 phần (bối cảnh, hành động, bài học), sử dụng từ nối tự nhiên và từ vựng đúng chủ đề.',
      points: 4,
      rubric: buildDefaultRubricForQuestion('speaking', input.exam_track, 4),
      provenance: 'generated',
    });
  }
  if (wantsWriting || (!wantsSpeaking && input.exam_track !== 'toeic')) {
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
      rubric: buildDefaultRubricForQuestion('writing', input.exam_track, 4),
      provenance: 'generated',
    });
  } else if (!wantsSpeaking) {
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
      provenance: 'generated',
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

export function buildFixtureGapQuestions(input: {
  exam_track: ExamTrack;
  cefr_level: CefrLevel;
  missing_by_skill: Partial<Record<Skill, number>>;
  topic_hint?: string | undefined;
  weak_topics: string[];
  existing_prompts?: readonly string[] | undefined;
}): AiExamDraft {
  const trackLabel = input.exam_track.toUpperCase();
  const topicText =
    input.topic_hint?.trim() || input.weak_topics[0] || 'Workplace & Academic Communication';
  const safeTopic = topicText.replace(/[<>]/g, '').slice(0, 80);
  const existingSet = new Set((input.existing_prompts ?? []).map((p) => p.trim().toLowerCase()));
  const questions: AiExamDraftQuestion[] = [];

  const readingPool: AiExamDraftQuestion[] = [
    {
      skill: 'reading',
      question_type: 'mcq',
      passage: `Case studies on ${safeTopic} emphasize that documenting key decisions immediately after meetings prevents costly misunderstandings across distributed teams.`,
      prompt: `According to the brief passage on ${safeTopic}, why should teams document key decisions right after meetings?`,
      options: [
        { key: 'A', text: 'To prevent costly misunderstandings across distributed teams' },
        { key: 'B', text: 'To replace all spoken collaboration with emails' },
        { key: 'C', text: 'To extend project deadlines automatically' },
        { key: 'D', text: 'To eliminate the need for quarterly reviews' },
      ],
      correct_answer: 'A',
      explanation:
        'Đoạn văn nêu rõ việc ghi lại quyết định ngay sau cuộc họp giúp ngăn hiểu nhầm tốn kém ("prevents costly misunderstandings").',
      points: 1,
      cefr_level: input.cefr_level,
      provenance: 'generated',
    },
    {
      skill: 'reading',
      question_type: 'true_false',
      passage: `Case studies on ${safeTopic} emphasize that documenting key decisions immediately after meetings prevents costly misunderstandings across distributed teams.`,
      prompt: `True or False: Delaying written summaries after meetings helps distributed teams avoid misunderstandings regarding ${safeTopic}.`,
      options: [
        { key: 'true', text: 'Đúng (True)' },
        { key: 'false', text: 'Sai (False)' },
      ],
      correct_answer: 'false',
      explanation: 'Đoạn văn khẳng định cần ghi chép ngay ("immediately"), không phải trì hoãn.',
      points: 1,
      cefr_level: input.cefr_level,
      provenance: 'generated',
    },
    {
      skill: 'reading',
      question_type: 'mcq',
      passage: null,
      prompt: `Choose the most accurate collocation for ${safeTopic}: "Managers should ___ measurable benchmarks before evaluating quarterly outcomes."`,
      options: [
        { key: 'A', text: 'define' },
        { key: 'B', text: 'ignore' },
        { key: 'C', text: 'scatter' },
        { key: 'D', text: 'confuse' },
      ],
      correct_answer: 'A',
      explanation:
        '"define measurable benchmarks" là collocation tự nhiên nghĩa là xác định tiêu chuẩn đo lường.',
      points: 1,
      cefr_level: input.cefr_level,
      provenance: 'generated',
    },
    {
      skill: 'reading',
      question_type: 'short_answer',
      passage: null,
      prompt: `Fill in ONE preposition: "Long-term progress in ${safeTopic} depends ___ consistent daily reflection."`,
      options: [],
      correct_answer: 'on',
      explanation: 'Cấu trúc chuẩn là "depend on + N/V-ing".',
      points: 1,
      cefr_level: input.cefr_level,
      provenance: 'generated',
    },
    {
      skill: 'reading',
      question_type: 'mcq',
      passage: null,
      prompt: `Select the grammatically accurate connector for ${safeTopic}: "___ the tight timeline, the team verified every source before publication."`,
      options: [
        { key: 'A', text: 'Despite' },
        { key: 'B', text: 'Although' },
        { key: 'C', text: 'Because' },
        { key: 'D', text: 'Unless' },
      ],
      correct_answer: 'A',
      explanation: 'Trước cụm danh từ ("the tight timeline") cần dùng giới từ "Despite".',
      points: 1,
      cefr_level: input.cefr_level,
      provenance: 'generated',
    },
    {
      skill: 'reading',
      question_type: 'short_answer',
      passage: null,
      prompt: `Write ONE word to complete the academic phrase: "The report draws a clear distinction ___ verified data and raw estimates."`,
      options: [],
      correct_answer: 'between',
      explanation: 'Cụm từ cố định "draw a distinction between A and B".',
      points: 1,
      cefr_level: input.cefr_level,
      provenance: 'generated',
    },
    {
      skill: 'reading',
      question_type: 'mcq',
      passage: `An internal review of ${safeTopic} workflows revealed that breaking complex projects into two-week checkpoints cut rework hours by nearly 35%.`,
      prompt: `Based on the review of ${safeTopic} workflows, what helped reduce rework hours by nearly 35%?`,
      options: [
        { key: 'A', text: 'Dividing complex work into two-week checkpoints' },
        { key: 'B', text: 'Skipping milestone checks until final delivery' },
        { key: 'C', text: 'Doubling the number of weekly status meetings' },
        { key: 'D', text: 'Removing written specifications altogether' },
      ],
      correct_answer: 'A',
      explanation:
        'Đoạn văn chỉ rõ việc chia nhỏ dự án thành các mốc kiểm tra 2 tuần ("two-week checkpoints") giúp giảm 35% giờ làm lại.',
      points: 1,
      cefr_level: input.cefr_level,
      provenance: 'generated',
    },
    {
      skill: 'reading',
      question_type: 'true_false',
      passage: `An internal review of ${safeTopic} workflows revealed that breaking complex projects into two-week checkpoints cut rework hours by nearly 35%.`,
      prompt: `True or False: Introducing two-week checkpoints increased rework hours in ${safeTopic} projects.`,
      options: [
        { key: 'true', text: 'Đúng (True)' },
        { key: 'false', text: 'Sai (False)' },
      ],
      correct_answer: 'false',
      explanation:
        'Các mốc kiểm tra 2 tuần giúp giảm ("cut") gần 35% giờ làm lại, không phải tăng.',
      points: 1,
      cefr_level: input.cefr_level,
      provenance: 'generated',
    },
    {
      skill: 'reading',
      question_type: 'mcq',
      passage: null,
      prompt: `Select the most precise verb form for ${safeTopic}: "All updated compliance guidelines must be ___ before the client rollout begins."`,
      options: [
        { key: 'A', text: 'approved' },
        { key: 'B', text: 'approving' },
        { key: 'C', text: 'approval' },
        { key: 'D', text: 'approve' },
      ],
      correct_answer: 'A',
      explanation: 'Cấu trúc bị động sau động từ khuyết thiếu "must be + V3/ed" -> "approved".',
      points: 1,
      cefr_level: input.cefr_level,
      provenance: 'generated',
    },
    {
      skill: 'reading',
      question_type: 'short_answer',
      passage: null,
      prompt: `Fill ONE word to complete the transition: "In addition ___ written feedback, mentors hold brief weekly check-ins."`,
      options: [],
      correct_answer: 'to',
      explanation: 'Cụm giới từ chuẩn là "in addition to + N/V-ing".',
      points: 1,
      cefr_level: input.cefr_level,
      provenance: 'generated',
    },
  ];

  const writingPool: AiExamDraftQuestion[] = [
    {
      skill: 'writing',
      question_type: 'essay',
      passage: null,
      prompt: `Write a structured response (${input.exam_track === 'ielts' ? '120–180' : '70–110'} words) on "${safeTopic}": state a clear stance, give two concrete supporting arguments, and conclude concisely.`,
      options: [],
      correct_answer: null,
      explanation:
        'Bài viết cần mở đầu nêu lập trường rõ, phát triển 2 luận điểm có ví dụ thực tế và kết luận súc tích.',
      points: 4,
      cefr_level: input.cefr_level,
      rubric: buildDefaultRubricForQuestion('writing', input.exam_track, 4),
      provenance: 'generated',
    },
    {
      skill: 'writing',
      question_type: 'essay',
      passage: null,
      prompt: `Draft a concise formal recommendation (80–120 words) addressing one recurring bottleneck in "${safeTopic}" and proposing a measurable action plan.`,
      options: [],
      correct_answer: null,
      explanation:
        'Cần xác định đúng vấn đề trọng tâm, đề xuất kế hoạch hành động đo lường được và dùng văn phong trang trọng nhất quán.',
      points: 4,
      cefr_level: input.cefr_level,
      rubric: buildDefaultRubricForQuestion('writing', input.exam_track, 4),
      provenance: 'generated',
    },
    {
      skill: 'writing',
      question_type: 'essay',
      passage: null,
      prompt: `Compare two contrasting approaches to "${safeTopic}" (90–140 words): explain one advantage of each approach and justify which fits beginners better.`,
      options: [],
      correct_answer: null,
      explanation:
        'So sánh cân bằng hai hướng tiếp cận, dùng liên từ tương phản hợp lý và đưa ra kết luận có lý do thuyết phục.',
      points: 4,
      cefr_level: input.cefr_level,
      rubric: buildDefaultRubricForQuestion('writing', input.exam_track, 4),
      provenance: 'generated',
    },
    {
      skill: 'writing',
      question_type: 'essay',
      passage: null,
      prompt: `Write a brief follow-up email (70–110 words) summarizing two outcomes from a recent "${safeTopic}" session and confirming next week's milestones.`,
      options: [],
      correct_answer: null,
      explanation:
        'Email cần rõ ràng, có lời mở đầu lịch sự, tóm tắt đủ hai kết quả đạt được và xác nhận mốc kế tiếp cụ thể.',
      points: 4,
      cefr_level: input.cefr_level,
      rubric: buildDefaultRubricForQuestion('writing', input.exam_track, 4),
      provenance: 'generated',
    },
  ];

  const speakingPool: AiExamDraftQuestion[] = [
    {
      skill: 'speaking',
      question_type: 'essay',
      passage: null,
      prompt: `Speaking Part 2 Cue Card (${trackLabel} · ${input.cefr_level}): Describe an experience connected to "${safeTopic}". Write out your 1–2 minute spoken response (60–120 words) including context, key actions, and why it mattered.`,
      options: [],
      correct_answer: null,
      explanation:
        'Bài nói cần có câu dẫn tự nhiên, chi tiết cụ thể theo trình tự logic, collocation tự nhiên và kết luận cảm nhận cá nhân.',
      points: 4,
      cefr_level: input.cefr_level,
      rubric: buildDefaultRubricForQuestion('speaking', input.exam_track, 4),
      provenance: 'generated',
    },
    {
      skill: 'speaking',
      question_type: 'essay',
      passage: null,
      prompt: `Speaking Discussion (${trackLabel} · ${input.cefr_level}): How is "${safeTopic}" changing the way people learn or collaborate today? Prepare a structured 70–120 word spoken answer with one example.`,
      options: [],
      correct_answer: null,
      explanation:
        'Trả lời trực tiếp câu hỏi thảo luận, so sánh xu hướng trước và nay kèm một ví dụ thực tế rõ ràng.',
      points: 4,
      cefr_level: input.cefr_level,
      rubric: buildDefaultRubricForQuestion('speaking', input.exam_track, 4),
      provenance: 'generated',
    },
    {
      skill: 'speaking',
      question_type: 'essay',
      passage: null,
      prompt: `Speaking Problem-Solving (${trackLabel} · ${input.cefr_level}): A teammate feels overwhelmed preparing for a "${safeTopic}" deadline. Prepare a calm 65–110 word spoken response offering two practical steps to help.`,
      options: [],
      correct_answer: null,
      explanation:
        'Giọng điệu khích lệ tự nhiên, nêu hai bước hành động rõ ràng và kết thúc bằng câu xác nhận hỗ trợ.',
      points: 4,
      cefr_level: input.cefr_level,
      rubric: buildDefaultRubricForQuestion('speaking', input.exam_track, 4),
      provenance: 'generated',
    },
    {
      skill: 'speaking',
      question_type: 'essay',
      passage: null,
      prompt: `Speaking Future Outlook (${trackLabel} · ${input.cefr_level}): What skill related to "${safeTopic}" will become most valuable over the next five years? Explain your view in 65–110 words.`,
      options: [],
      correct_answer: null,
      explanation:
        'Nêu dự đoán rõ ràng, sử dụng cấu trúc tương lai chính xác và bổ sung một ví dụ minh họa thuyết phục.',
      points: 4,
      cefr_level: input.cefr_level,
      rubric: buildDefaultRubricForQuestion('speaking', input.exam_track, 4),
      provenance: 'generated',
    },
  ];

  const takeFromPool = (pool: AiExamDraftQuestion[], count: number) => {
    let taken = 0;
    for (const item of pool) {
      if (taken >= count) break;
      const key = item.prompt.trim().toLowerCase();
      if (existingSet.has(key)) continue;
      existingSet.add(key);
      questions.push(item);
      taken += 1;
    }
  };

  if ((input.missing_by_skill.reading ?? 0) > 0) {
    takeFromPool(readingPool, input.missing_by_skill.reading ?? 0);
  }
  if ((input.missing_by_skill.writing ?? 0) > 0) {
    takeFromPool(writingPool, input.missing_by_skill.writing ?? 0);
  }
  if ((input.missing_by_skill.speaking ?? 0) > 0) {
    takeFromPool(speakingPool, input.missing_by_skill.speaking ?? 0);
  }
  // AI cannot synthesize verified binary listening audio on the fly; fill any uncovered listening
  // gap safely with reading comprehension on the same topic instead of emitting audio-less listening.
  if ((input.missing_by_skill.listening ?? 0) > 0) {
    takeFromPool(readingPool, input.missing_by_skill.listening ?? 0);
  }

  return {
    title: `Đề kiểm tra ${trackLabel} (${input.cefr_level}) · ${safeTopic}`,
    summary: input.weak_topics.length
      ? `Học liệu cá nhân hóa theo điểm yếu Knowledge Graph (${input.weak_topics.slice(0, 2).join(', ')}).`
      : `Học liệu cá nhân hóa ${trackLabel} trình độ ${input.cefr_level}.`,
    questions,
  };
}

const AI_EXAM_RUBRIC_JSON_SCHEMA: Record<string, unknown> = {
  type: ['object', 'null'],
  additionalProperties: false,
  required: ['scale', 'criteria'],
  properties: {
    scale: { type: 'string' },
    criteria: {
      type: 'array',
      minItems: 1,
      maxItems: 4,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['code', 'title', 'description', 'max_points'],
        properties: {
          code: { type: 'string' },
          title: { type: 'string' },
          description: { type: 'string' },
          max_points: { type: 'number', minimum: 0.5, maximum: 100 },
        },
      },
    },
  },
};

export function buildAiExamGapPrompt(input: {
  exam_track: ExamTrack;
  cefr_level: CefrLevel;
  missing_by_skill: Partial<Record<Skill, number>>;
  duration_minutes: number;
  objective?: string | undefined;
  topic_hint?: string | undefined;
  weak_topics: string[];
  existing_prompts: readonly string[];
}): { system: string; user: string; jsonSchema: Record<string, unknown> } {
  const effectiveMissing: Partial<Record<Skill, number>> = {};
  let totalNeeded = 0;
  for (const [skill, count] of Object.entries(input.missing_by_skill) as Array<
    [Skill, number | undefined]
  >) {
    if (!count || count <= 0) continue;
    // Never ask LLM to invent listening questions without verified R2 audio assets.
    const targetSkill: Skill = skill === 'listening' ? 'reading' : skill;
    effectiveMissing[targetSkill] = (effectiveMissing[targetSkill] ?? 0) + count;
    totalNeeded += count;
  }
  const safeCount = Math.max(1, Math.min(12, totalNeeded));

  const system = [
    'You are FluentDuo Senior Assessment Author.',
    'Generate ONLY the missing gap questions requested in missing_by_skill to complement retrieved practice-bank questions.',
    'Do NOT repeat or paraphrase any prompt listed in existing_prompts.',
    'Do NOT generate "listening" skill questions (listening items require verified audio assets from R2).',
    'Keep passages concise (40-110 words), unambiguous, and free of HTML/XML tags.',
    'MCQ must have 4 options ("A","B","C","D") with unique texts and exact correct_answer.',
    'true_false must have 2 options ("true","false") and correct_answer "true" or "false".',
    'short_answer must have empty options [] and a 1-2 word exact correct_answer.',
    'For objective questions set rubric: null. For essay questions (writing or speaking), set options: [], correct_answer: null, points: 4, and include a structured rubric with 2-4 criteria.',
    'Write explanations in clear concise Vietnamese explaining WHY the answer is correct.',
  ].join(' ');

  const user = JSON.stringify({
    exam_track: input.exam_track,
    cefr_level: input.cefr_level,
    missing_by_skill: effectiveMissing,
    question_count: safeCount,
    duration_minutes: input.duration_minutes,
    objective: input.objective ?? null,
    topic_hint: input.topic_hint ?? null,
    learner_weak_topics: input.weak_topics,
    existing_prompts: input.existing_prompts.slice(0, 12),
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
        minItems: 1,
        maxItems: Math.max(safeCount, 12),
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
            'rubric',
          ],
          properties: {
            skill: { enum: ['reading', 'writing', 'speaking'] },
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
            rubric: AI_EXAM_RUBRIC_JSON_SCHEMA,
          },
        },
      },
    },
  };

  return { system, user, jsonSchema };
}

export function buildAiExamPrompt(input: {
  exam_track: ExamTrack;
  cefr_level: CefrLevel;
  focus_skills: Skill[];
  duration_minutes: number;
  question_count?: number | undefined;
  objective?: string | undefined;
  topic_hint?: string | undefined;
  weak_topics: string[];
}): { system: string; user: string; jsonSchema: Record<string, unknown> } {
  const defaultCount = input.duration_minutes >= 20 ? 6 : 5;
  const questionCount =
    typeof input.question_count === 'number' && Number.isFinite(input.question_count)
      ? Math.max(4, Math.min(15, Math.round(input.question_count)))
      : defaultCount;
  const system = [
    'You are FluentDuo Senior Assessment Author.',
    'Generate a cohesive English proficiency mini-exam strictly matching the JSON schema.',
    'Do NOT generate "listening" skill questions (listening items require verified audio assets from R2).',
    'Keep passages concise (40-90 words), unambiguous, and free of any HTML/XML tags.',
    'MCQ must have 4 options with keys "A","B","C","D" and correct_answer matching one key.',
    'true_false must have 2 options with keys "true","false" and correct_answer "true" or "false".',
    'short_answer must have empty options [] and a 1-2 word exact correct_answer.',
    'For objective questions set rubric: null. Include 1 essay question (points: 4, correct_answer: null, options: [], with structured rubric) when "writing" or "speaking" is in focus_skills.',
    'Write explanations in clear concise Vietnamese explaining WHY the answer is correct.',
  ].join(' ');

  const user = JSON.stringify({
    exam_track: input.exam_track,
    cefr_level: input.cefr_level,
    focus_skills: input.focus_skills,
    duration_minutes: input.duration_minutes,
    question_count: questionCount,
    objective: input.objective ?? null,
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
        maxItems: Math.max(questionCount, 15),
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
            'rubric',
          ],
          properties: {
            skill: { enum: ['reading', 'writing', 'speaking'] },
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
            rubric: AI_EXAM_RUBRIC_JSON_SCHEMA,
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
