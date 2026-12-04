import { z } from 'zod';
import { id, instant, text, version } from '../../bootstrap/input';
import { SKILLS } from '../learning/learning.public';
import { examQuestionRubricSchema, examRubricCriterionSchema } from './content-validation.policy';

export { examQuestionRubricSchema, examRubricCriterionSchema };
export type { ExamQuestionRubric, ExamRubricCriterion } from './content-validation.policy';

export const EXAM_SOURCES = ['teacher', 'ai', 'bank'] as const;
export type ExamSourceType = (typeof EXAM_SOURCES)[number];

export const EXAM_PROVENANCE_MODES = ['retrieved', 'hybrid', 'generated'] as const;
export type ExamProvenanceMode = (typeof EXAM_PROVENANCE_MODES)[number];

export const EXAM_GENERATION_MODES = ['retrieval_first', 'generate_only'] as const;
export type ExamGenerationMode = (typeof EXAM_GENERATION_MODES)[number];

export const EXAM_QUESTION_PROVENANCES = ['retrieved', 'generated', 'bank', 'teacher'] as const;
export type ExamQuestionProvenance = (typeof EXAM_QUESTION_PROVENANCES)[number];

export const EXAM_STATUSES = ['draft', 'published', 'archived'] as const;
export type ExamStatus = (typeof EXAM_STATUSES)[number];

export const EXAM_VISIBILITIES = ['library', 'assigned', 'private'] as const;
export type ExamVisibility = (typeof EXAM_VISIBILITIES)[number];

export const EXAM_TRACKS = ['ielts', 'toeic', 'cefr', 'general'] as const;
export type ExamTrack = (typeof EXAM_TRACKS)[number];

export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export type CefrLevel = (typeof CEFR_LEVELS)[number];

export const EXAM_QUESTION_TYPES = ['mcq', 'true_false', 'short_answer', 'essay'] as const;
export type ExamQuestionType = (typeof EXAM_QUESTION_TYPES)[number];

export const EXAM_ATTEMPT_MODES = ['exam', 'practice', 'retry_wrong'] as const;
export type ExamAttemptMode = (typeof EXAM_ATTEMPT_MODES)[number];

export const EXAM_ATTEMPT_STATUSES = ['in_progress', 'submitted', 'graded', 'expired'] as const;
export type ExamAttemptStatus = (typeof EXAM_ATTEMPT_STATUSES)[number];

const skillSchema = z.enum(SKILLS);

export const examOptionSchema = z
  .object({
    key: z.string().trim().min(1).max(32),
    text: z.string().trim().min(1).max(500),
  })
  .strict();
export type ExamOption = z.infer<typeof examOptionSchema>;

export const examQuestionInputSchema = z
  .object({
    skill: skillSchema,
    question_type: z.enum(EXAM_QUESTION_TYPES),
    passage: z.string().trim().max(6000).nullable().optional(),
    prompt: text(2000),
    options: z.array(examOptionSchema).max(6).default([]),
    correct_answer: z.string().trim().max(500).nullable().optional(),
    explanation: z.string().trim().max(2000).default(''),
    points: z.coerce.number().int().min(1).max(100).default(1),
  })
  .strict();
export type ExamQuestionInput = z.infer<typeof examQuestionInputSchema>;

export const createTeacherPaperInput = z
  .object({
    title: text(160),
    summary: z.string().trim().max(600).default(''),
    exam_track: z.enum(EXAM_TRACKS).default('general'),
    cefr_level: z.enum(CEFR_LEVELS).default('B1'),
    duration_minutes: z.coerce.number().int().min(5).max(180).default(20),
    pass_percent: z.coerce.number().int().min(1).max(100).default(70),
    is_timed: z.boolean().default(true),
    visibility: z.enum(['library', 'assigned']).default('assigned'),
    status: z.enum(['draft', 'published']).default('published'),
    questions: z.array(examQuestionInputSchema).min(1).max(50),
  })
  .strict();

export const updateTeacherPaperInput = z
  .object({
    version,
    title: text(160).optional(),
    summary: z.string().trim().max(600).optional(),
    exam_track: z.enum(EXAM_TRACKS).optional(),
    cefr_level: z.enum(CEFR_LEVELS).optional(),
    duration_minutes: z.coerce.number().int().min(5).max(180).optional(),
    pass_percent: z.coerce.number().int().min(1).max(100).optional(),
    is_timed: z.boolean().optional(),
    visibility: z.enum(['library', 'assigned']).optional(),
    status: z.enum(EXAM_STATUSES).optional(),
    questions: z.array(examQuestionInputSchema).min(1).max(50).optional(),
  })
  .strict();

export const assignExamPaperInput = z
  .object({
    enrollment_id: id,
    due_at: instant.nullable().optional(),
    max_attempts: z.coerce.number().int().min(1).max(20).default(2),
    note: z.string().trim().max(500).default(''),
  })
  .strict();

export const generateAiExamInput = z
  .object({
    enrollment_id: id,
    exam_track: z.enum(EXAM_TRACKS).default('ielts'),
    cefr_level: z.enum(CEFR_LEVELS).default('B2'),
    focus_skills: z.array(skillSchema).min(1).max(4).default(['reading', 'writing']),
    duration_minutes: z.coerce.number().int().min(5).max(90).default(15),
    topic_hint: z.string().trim().max(120).optional(),
    generation_mode: z.enum(EXAM_GENERATION_MODES).default('retrieval_first'),
  })
  .strict();

export const startExamAttemptInput = z
  .object({
    enrollment_id: id,
    attempt_mode: z.enum(EXAM_ATTEMPT_MODES).default('exam'),
  })
  .strict();

export const saveAttemptAnswersInput = z
  .object({
    answers: z.record(z.string().max(64), z.string().max(5000)),
  })
  .strict();

export const checkPracticeQuestionInput = z
  .object({
    question_id: id,
    answer: z.string().max(5000),
  })
  .strict();

export const submitExamAttemptInput = z
  .object({
    answers: z.record(z.string().max(64), z.string().max(5000)).optional(),
  })
  .strict();

export const teacherGradeAttemptInput = z
  .object({
    grades: z
      .array(
        z
          .object({
            question_id: id,
            awarded_points: z.number().min(0).max(100),
            comment: z.string().trim().max(1000).default(''),
          })
          .strict(),
      )
      .min(1)
      .max(50),
    teacher_feedback: z.string().trim().max(2000).default(''),
  })
  .strict();

export const studentExamHubQuery = z
  .object({
    enrollment_id: id,
  })
  .strict();

export const teacherAttemptsQuery = z
  .object({
    needs_review: z.enum(['true', 'false']).optional(),
  })
  .strict();

export const examAttachmentContentQuery = z
  .object({
    download: z.enum(['1', 'true', '0', 'false']).optional(),
  })
  .strict();

export const examAttachmentUploadQuery = z
  .object({
    question_id: id.optional(),
  })
  .strict();

export const examAttachmentOutputSchema = z
  .object({
    id,
    paper_id: id,
    question_id: id.nullable(),
    file_name: z.string(),
    mime_type: z.string(),
    size_bytes: z.number().int().min(1),
    sha256: z.string(),
    uploaded_by: id.nullable(),
    created_at: z.string(),
    content_url: z.string(),
    download_url: z.string(),
    can_delete: z.boolean(),
  })
  .strict();

export const examAttachmentListOutputSchema = z
  .object({
    items: z.array(examAttachmentOutputSchema),
  })
  .strict();

export const examQuestionOutputSchema = z
  .object({
    id,
    order_index: z.number().int().min(1),
    skill: skillSchema,
    question_type: z.enum(EXAM_QUESTION_TYPES),
    passage: z.string().nullable(),
    prompt: z.string(),
    options: z.array(examOptionSchema),
    correct_answer: z.string().nullable(),
    explanation: z.string().nullable(),
    points: z.number().int().min(1),
    rubric: examQuestionRubricSchema.nullable().optional(),
    transcript: z.string().nullable().optional(),
    audio_attachment_id: id.nullable().optional(),
    provenance: z.enum(EXAM_QUESTION_PROVENANCES).optional(),
    source_paper_id: id.nullable().optional(),
  })
  .strict();

export const contentValidationSummaryOutputSchema = z
  .object({
    passed: z.boolean(),
    difficulty_ok: z.boolean(),
    accuracy_ok: z.boolean(),
    copyright_ok: z.boolean(),
    rubric_ok: z.boolean(),
    summary: z.string(),
  })
  .strict();

export const learningPackageMetaOutputSchema = z
  .object({
    strategy: z.enum(EXAM_GENERATION_MODES),
    provenance: z.enum(EXAM_PROVENANCE_MODES),
    retrieved_count: z.number().int().min(0),
    generated_count: z.number().int().min(0),
    source_paper_ids: z.array(id),
    weak_topics_targeted: z.array(z.string()),
    validation: contentValidationSummaryOutputSchema,
  })
  .strict();

export const examAssignmentSummaryOutputSchema = z
  .object({
    id,
    due_at: z.string().nullable(),
    max_attempts: z.number().int().min(1),
    note: z.string(),
  })
  .strict();

export const examPaperSummaryOutputSchema = z
  .object({
    id,
    source_type: z.enum(EXAM_SOURCES),
    status: z.enum(EXAM_STATUSES),
    visibility: z.enum(EXAM_VISIBILITIES),
    title: z.string(),
    summary: z.string(),
    exam_track: z.enum(EXAM_TRACKS),
    cefr_level: z.enum(CEFR_LEVELS),
    focus_skills: z.array(skillSchema),
    duration_minutes: z.number().int().min(5),
    pass_percent: z.number().int().min(1).max(100),
    is_timed: z.boolean(),
    author_id: id.nullable(),
    author_name: z.string().nullable(),
    enrollment_id: id.nullable(),
    total_points: z.number().int().min(0),
    question_count: z.number().int().min(0),
    attachment_count: z.number().int().min(0),
    stored_in_r2: z.boolean(),
    attempts_count: z.number().int().min(0),
    wrong_question_count: z.number().int().min(0),
    best_percent: z.number().min(0).max(100).nullable(),
    latest_attempt_id: id.nullable(),
    latest_attempt_status: z.enum(EXAM_ATTEMPT_STATUSES).nullable(),
    assignment: examAssignmentSummaryOutputSchema.nullable(),
    learning_package: learningPackageMetaOutputSchema.nullable().optional(),
    created_at: z.string(),
    updated_at: z.string(),
    version,
  })
  .strict();

export const examPaperDetailOutputSchema = examPaperSummaryOutputSchema.extend({
  questions: z.array(examQuestionOutputSchema),
  attachments: z.array(examAttachmentOutputSchema),
});

export const examGradingDetailOutputSchema = z
  .object({
    awarded_points: z.number().min(0),
    max_points: z.number().min(0),
    is_correct: z.boolean().nullable(),
    needs_manual: z.boolean(),
    comment: z.string().nullable(),
  })
  .strict();

export const examAttemptOutputSchema = z
  .object({
    id,
    paper_id: id,
    paper_title: z.string(),
    source_type: z.enum(EXAM_SOURCES),
    exam_track: z.enum(EXAM_TRACKS),
    cefr_level: z.enum(CEFR_LEVELS),
    duration_minutes: z.number().int().min(5),
    pass_percent: z.number().int().min(1).max(100),
    enrollment_id: id,
    student_id: id,
    student_name: z.string().nullable(),
    assignment_id: id.nullable(),
    attempt_mode: z.enum(EXAM_ATTEMPT_MODES),
    status: z.enum(EXAM_ATTEMPT_STATUSES),
    question_ids: z.array(id),
    answers: z.record(z.string(), z.string()),
    grading_details: z.record(z.string(), examGradingDetailOutputSchema),
    auto_score: z.number().min(0),
    manual_score: z.number().min(0).nullable(),
    total_score: z.number().min(0),
    max_score: z.number().min(0),
    percent_score: z.number().min(0).max(100),
    passed: z.boolean(),
    needs_teacher_review: z.boolean(),
    teacher_feedback: z.string(),
    reviewed_by: id.nullable(),
    reviewed_at: z.string().nullable(),
    started_at: z.string(),
    expires_at: z.string().nullable(),
    submitted_at: z.string().nullable(),
    version,
  })
  .strict();

export const examAttemptRunnerOutputSchema = z
  .object({
    attempt: examAttemptOutputSchema,
    paper: examPaperSummaryOutputSchema,
    questions: z.array(examQuestionOutputSchema),
    attachments: z.array(examAttachmentOutputSchema),
  })
  .strict();

export const examAssignmentRecordOutputSchema = z
  .object({
    id,
    paper_id: id,
    enrollment_id: id,
    assigned_by: id,
    due_at: z.string().nullable(),
    max_attempts: z.number().int().min(1),
    note: z.string(),
    created_at: z.string(),
  })
  .strict();

export const studentExamHubOutputSchema = z
  .object({
    assigned_exams: z.array(examPaperSummaryOutputSchema),
    ai_exams: z.array(examPaperSummaryOutputSchema),
    practice_bank: z.array(examPaperSummaryOutputSchema),
    recent_attempts: z.array(examAttemptOutputSchema),
    summary: z
      .object({
        pending_assigned: z.number().int().min(0),
        avg_percent: z.number().min(0).max(100).nullable(),
        completed_count: z.number().int().min(0),
        wrong_questions_total: z.number().int().min(0),
      })
      .strict(),
    kg_focus_topics: z.array(z.string()),
  })
  .strict();

export const teacherPapersOutputSchema = z
  .object({
    papers: z.array(examPaperSummaryOutputSchema),
    pending_review_count: z.number().int().min(0),
  })
  .strict();

export const teacherAttemptsOutputSchema = z
  .object({
    attempts: z.array(examAttemptOutputSchema),
  })
  .strict();
