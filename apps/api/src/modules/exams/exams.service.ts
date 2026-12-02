import { Inject, Injectable, Optional } from '@nestjs/common';
import type { z } from 'zod';
import { isAdminWithAnyPermission, isAdminWithPermission } from '../../shared/authorization/actor';
import type { Actor } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { enrollmentFor } from '../academics/academics.public';
import { AiProviderException, AiProviderRegistry } from '../ai/infrastructure/ai-provider';
import { KnowledgeGraphService } from '../ai/application/knowledge-graph.service';
import type { KnowledgeGraphAiSnapshot } from '../ai/knowledge-graph.dto';
import { appendAudit } from '../audit/audit.public';
import type { Skill } from '../learning/learning.public';
import { deliverNotification } from '../notifications/notifications.public';
import type {
  assignExamPaperInput,
  checkPracticeQuestionInput,
  createTeacherPaperInput,
  generateAiExamInput,
  saveAttemptAnswersInput,
  startExamAttemptInput,
  submitExamAttemptInput,
  teacherAttemptsQuery,
  teacherGradeAttemptInput,
  updateTeacherPaperInput,
} from './exams.dto';
import {
  applyTeacherManualGrades,
  buildAiExamPrompt,
  buildFixtureAiExamDraft,
  buildFixtureEssayGrade,
  computePercentScore,
  gradeAttemptObjective,
  gradeObjectiveQuestion,
  maskQuestionForStudent,
  roundScore,
  validateAiExamDraft,
  type ExamQuestionRecord,
  type QuestionGradingDetail,
} from './exams.policy';
import {
  ExamsRepository,
  type ExamAssignmentRow,
  type ExamAttemptRow,
  type ExamPaperRow,
} from './exams.repository';

function mapAiError(error: unknown): never {
  if (error instanceof AiProviderException) {
    if (error.code === 'AI_DISABLED') throw new AppError(503, 'AI_DISABLED');
    if (error.code === 'AI_PROVIDER_TIMEOUT') throw new AppError(504, 'AI_TIMEOUT');
    throw new AppError(502, 'AI_PROVIDER_ERROR');
  }
  throw error;
}

function extractKgFocusTopics(snapshot: KnowledgeGraphAiSnapshot | null): string[] {
  if (!snapshot) return [];
  const raw = [
    ...snapshot.weak_criteria.map((c) => c.title),
    ...snapshot.recurring_errors.map((e) => e.pattern),
    ...snapshot.at_risk_fsrs_topics.map((t) => t.label),
  ]
    .map((s) => s.trim())
    .filter(Boolean);
  return Array.from(new Set(raw)).slice(0, 6);
}

function normalizeQuestionInputs(questions: z.infer<typeof createTeacherPaperInput>['questions']) {
  return questions.map((q) => {
    const cleanOptions = (q.options ?? []).map((opt) => ({
      key: opt.key.trim(),
      text: opt.text.trim(),
    }));
    const rawCorrect = q.correct_answer?.trim() || null;
    if (q.question_type === 'mcq' || q.question_type === 'true_false') {
      if (cleanOptions.length < 2 || !rawCorrect) {
        throw new AppError(422, 'VALIDATION_FAILED');
      }
      if (!cleanOptions.some((o) => o.key.toLowerCase() === rawCorrect.toLowerCase())) {
        throw new AppError(422, 'VALIDATION_FAILED');
      }
    } else if (q.question_type === 'short_answer' && !rawCorrect) {
      throw new AppError(422, 'VALIDATION_FAILED');
    }
    return {
      skill: q.skill,
      question_type: q.question_type,
      passage: q.passage?.trim() || null,
      prompt: q.prompt.trim(),
      options: cleanOptions,
      correct_answer: q.question_type === 'essay' ? null : rawCorrect,
      explanation: (q.explanation ?? '').trim(),
      points: q.points,
    };
  });
}

function summarizePaperAttempts(
  paperId: string,
  attempts: readonly ExamAttemptRow[],
): {
  attempts_count: number;
  wrong_question_count: number;
  best_percent: number | null;
  latest_attempt_id: string | null;
  latest_attempt_status: ExamAttemptRow['status'] | null;
} {
  const paperAttempts = attempts.filter((a) => a.paper_id === paperId);
  const [latest] = paperAttempts;
  if (!latest) {
    return {
      attempts_count: 0,
      wrong_question_count: 0,
      best_percent: null,
      latest_attempt_id: null,
      latest_attempt_status: null,
    };
  }
  const finished = paperAttempts.filter((a) => a.status === 'submitted' || a.status === 'graded');
  const bestPercent = finished.length
    ? Math.max(...finished.map((a) => Number(a.percent_score)))
    : null;
  const wrongIds = new Set<string>();
  const latestFinished = finished[0];
  if (latestFinished) {
    for (const [qId, detail] of Object.entries(latestFinished.grading_details ?? {})) {
      if (detail && detail.is_correct === false && detail.needs_manual === false) {
        wrongIds.add(qId);
      }
    }
  }
  return {
    attempts_count: paperAttempts.length,
    wrong_question_count: wrongIds.size,
    best_percent: bestPercent,
    latest_attempt_id: latest.id,
    latest_attempt_status: latest.status,
  };
}

function toPaperSummaryDto(
  row: ExamPaperRow,
  attempts: readonly ExamAttemptRow[] = [],
  assignment: ExamAssignmentRow | null = null,
) {
  const stats = summarizePaperAttempts(row.id, attempts);
  return {
    id: row.id,
    source_type: row.source_type,
    status: row.status,
    visibility: row.visibility,
    title: row.title,
    summary: row.summary,
    exam_track: row.exam_track,
    cefr_level: row.cefr_level,
    focus_skills: row.focus_skills,
    duration_minutes: row.duration_minutes,
    pass_percent: row.pass_percent,
    is_timed: row.is_timed,
    author_id: row.author_id,
    author_name: row.author_name,
    enrollment_id: row.enrollment_id,
    total_points: row.total_points,
    question_count: row.question_count,
    attempts_count: stats.attempts_count,
    wrong_question_count: stats.wrong_question_count,
    best_percent: stats.best_percent,
    latest_attempt_id: stats.latest_attempt_id,
    latest_attempt_status: stats.latest_attempt_status,
    assignment: assignment
      ? {
          id: assignment.id,
          due_at: assignment.due_at ? assignment.due_at.toISOString() : null,
          max_attempts: assignment.max_attempts,
          note: assignment.note,
        }
      : null,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
    version: row.version,
  };
}

function toAttemptDto(row: ExamAttemptRow) {
  return {
    id: row.id,
    paper_id: row.paper_id,
    paper_title: row.paper_title,
    source_type: row.source_type,
    exam_track: row.exam_track,
    cefr_level: row.cefr_level,
    duration_minutes: row.duration_minutes,
    pass_percent: row.pass_percent,
    enrollment_id: row.enrollment_id,
    student_id: row.student_id,
    student_name: row.student_name,
    assignment_id: row.assignment_id,
    attempt_mode: row.attempt_mode,
    status: row.status,
    question_ids: row.question_ids,
    answers: row.answers ?? {},
    grading_details: row.grading_details ?? {},
    auto_score: Number(row.auto_score),
    manual_score: row.manual_score === null ? null : Number(row.manual_score),
    total_score: Number(row.total_score),
    max_score: Number(row.max_score),
    percent_score: Number(row.percent_score),
    passed: Number(row.percent_score) >= row.pass_percent,
    needs_teacher_review: row.needs_teacher_review,
    teacher_feedback: row.teacher_feedback ?? '',
    reviewed_by: row.reviewed_by,
    reviewed_at: row.reviewed_at ? row.reviewed_at.toISOString() : null,
    started_at: row.started_at.toISOString(),
    expires_at: row.expires_at ? row.expires_at.toISOString() : null,
    submitted_at: row.submitted_at ? row.submitted_at.toISOString() : null,
    version: row.version,
  };
}

function canReadTeacherPapers(actor: Actor): boolean {
  return (
    isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage') ||
    actor.roles.includes('teacher')
  );
}

@Injectable()
export class ExamsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(ExamsRepository) private readonly repo: ExamsRepository,
    @Optional() @Inject(KnowledgeGraphService) private readonly kg?: KnowledgeGraphService,
    @Optional() @Inject(AiProviderRegistry) private readonly ai?: AiProviderRegistry,
  ) {}

  async listStudentHub(actor: Actor, enrollmentId: string) {
    if (
      !isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage') &&
      !actor.roles.includes('student')
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const now = this.clock.now();
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await enrollmentFor(tx, actor, enrollmentId, 'read');
      const [assignedRows, aiPapers, bankPapers, attempts, kgSnapshot] = await Promise.all([
        this.repo.listAssignedPapersForEnrollment(tx, enrollment.id),
        this.repo.listAiPapersForEnrollment(tx, enrollment.id),
        this.repo.listPracticeBankPapers(tx),
        this.repo.listAttemptsForEnrollment(tx, enrollment.id),
        this.kg ? this.kg.loadAiSnapshot(tx, enrollment.id, now) : Promise.resolve(null),
      ]);

      const assignedIds = new Set(assignedRows.map((r) => r.paper.id));
      const assigned_exams = assignedRows.map((item) =>
        toPaperSummaryDto(item.paper, attempts, item.assignment),
      );
      const ai_exams = aiPapers.map((p) => toPaperSummaryDto(p, attempts));
      const practice_bank = bankPapers
        .filter((p) => !assignedIds.has(p.id) || p.visibility === 'library')
        .map((p) => toPaperSummaryDto(p, attempts));

      const gradedAttempts = attempts.filter(
        (a) => a.status === 'graded' || a.status === 'submitted',
      );
      const pendingAssigned = assigned_exams.filter((e) => e.attempts_count === 0).length;
      const avgPercent = gradedAttempts.length
        ? roundScore(
            gradedAttempts.reduce((acc, a) => acc + Number(a.percent_score), 0) /
              gradedAttempts.length,
          )
        : null;

      const wrongTotal = new Map<string, number>();
      for (const summary of [...assigned_exams, ...ai_exams, ...practice_bank]) {
        wrongTotal.set(summary.id, summary.wrong_question_count);
      }
      const wrong_questions_total = Array.from(wrongTotal.values()).reduce((a, b) => a + b, 0);

      return {
        assigned_exams,
        ai_exams,
        practice_bank,
        recent_attempts: attempts.slice(0, 15).map(toAttemptDto),
        summary: {
          pending_assigned: pendingAssigned,
          avg_percent: avgPercent,
          completed_count: gradedAttempts.length,
          wrong_questions_total,
        },
        kg_focus_topics: extractKgFocusTopics(kgSnapshot),
      };
    });
  }

  async generateAiExam(actor: Actor, input: z.infer<typeof generateAiExamInput>) {
    if (!isAdminWithPermission(actor, 'academics.manage') && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const now = this.clock.now();
    const { enrollmentId, weakTopics } = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'read');
      if (enrollment.status === 'closed') throw new AppError(409, 'ENROLLMENT_CLOSED');
      const snapshot = this.kg ? await this.kg.loadAiSnapshot(tx, enrollment.id, now) : null;
      return {
        enrollmentId: enrollment.id,
        weakTopics: extractKgFocusTopics(snapshot),
      };
    });

    let draft = buildFixtureAiExamDraft({
      exam_track: input.exam_track,
      cefr_level: input.cefr_level,
      focus_skills: input.focus_skills,
      duration_minutes: input.duration_minutes,
      topic_hint: input.topic_hint,
      weak_topics: weakTopics,
    });
    let providerLabel = 'deterministic_fixture';
    let modelLabel = 'fluentduo-fixture-v1';

    if (this.ai) {
      if (!this.ai.isEnabled()) {
        throw new AppError(503, 'AI_DISABLED');
      }
      const prompt = buildAiExamPrompt({
        exam_track: input.exam_track,
        cefr_level: input.cefr_level,
        focus_skills: input.focus_skills,
        duration_minutes: input.duration_minutes,
        topic_hint: input.topic_hint,
        weak_topics: weakTopics,
      });
      try {
        const result = await this.ai.generateStructuredJson({
          modelTier: 'deep',
          system: prompt.system,
          user: prompt.user,
          schemaName: 'fluentduo_ai_exam',
          jsonSchema: prompt.jsonSchema,
          temperature: 0.35,
          fixtureOutput: () => draft,
          validate: (raw) => {
            const checked = validateAiExamDraft(raw);
            if (!checked.ok) {
              return { ok: false, errorCode: 'AI_INVALID_OUTPUT', reason: checked.reason };
            }
            return { ok: true, data: checked.data };
          },
        });
        draft = result.data;
        providerLabel = result.provider;
        modelLabel = result.model;
      } catch (error) {
        mapAiError(error);
      }
    }

    return this.db.transaction(async (tx) => {
      const enrollment = await enrollmentFor(tx, actor, enrollmentId, 'read', true);
      if (enrollment.status === 'closed') throw new AppError(409, 'ENROLLMENT_CLOSED');
      const focusSkills = Array.from(new Set<Skill>(draft.questions.map((q) => q.skill)));
      const paper = await this.repo.insertPaperWithQuestions(tx, {
        source_type: 'ai',
        status: 'published',
        visibility: 'private',
        title: draft.title,
        summary: draft.summary,
        exam_track: input.exam_track,
        cefr_level: input.cefr_level,
        focus_skills: focusSkills,
        duration_minutes: input.duration_minutes,
        pass_percent: 70,
        is_timed: true,
        author_id: null,
        enrollment_id: enrollment.id,
        ai_metadata: {
          provider: providerLabel,
          model: modelLabel,
          weak_topics: weakTopics,
        },
        questions: draft.questions,
      });
      await appendAudit(tx, actor, 'exam.ai_generated', 'exam_paper', paper.id, {
        enrollment_id: enrollment.id,
        exam_track: input.exam_track,
        question_count: paper.question_count,
      });
      const questions = await this.repo.listPaperQuestions(tx, paper.id);
      const masked = questions.map((q) => maskQuestionForStudent(q, false));
      return {
        ...toPaperSummaryDto(paper),
        questions: masked,
      };
    });
  }

  async listTeacherPapers(actor: Actor) {
    if (!canReadTeacherPapers(actor)) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const [papers, pending] = await Promise.all([
        this.repo.listTeacherPapers(tx, actor.id),
        this.repo.countTeacherPendingReview(tx, actor.id),
      ]);
      return {
        papers: papers.map((p) => toPaperSummaryDto(p)),
        pending_review_count: pending,
      };
    });
  }

  async createTeacherPaper(actor: Actor, input: z.infer<typeof createTeacherPaperInput>) {
    if (!isAdminWithPermission(actor, 'academics.manage') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const questions = normalizeQuestionInputs(input.questions);
    const focusSkills = Array.from(new Set<Skill>(questions.map((q) => q.skill)));
    return this.db.transaction(async (tx) => {
      const paper = await this.repo.insertPaperWithQuestions(tx, {
        source_type: 'teacher',
        status: input.status,
        visibility: input.visibility,
        title: input.title,
        summary: input.summary,
        exam_track: input.exam_track,
        cefr_level: input.cefr_level,
        focus_skills: focusSkills,
        duration_minutes: input.duration_minutes,
        pass_percent: input.pass_percent,
        is_timed: input.is_timed,
        author_id: actor.id,
        enrollment_id: null,
        ai_metadata: null,
        questions,
      });
      await appendAudit(tx, actor, 'exam.created', 'exam_paper', paper.id, {
        question_count: paper.question_count,
        visibility: paper.visibility,
      });
      const storedQuestions = await this.repo.listPaperQuestions(tx, paper.id);
      return {
        ...toPaperSummaryDto(paper),
        questions: storedQuestions.map((q) => maskQuestionForStudent(q, true)),
      };
    });
  }

  async updateTeacherPaper(
    actor: Actor,
    paperId: string,
    input: z.infer<typeof updateTeacherPaperInput>,
  ) {
    if (!isAdminWithPermission(actor, 'academics.manage') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const normalizedQuestions = input.questions
      ? normalizeQuestionInputs(input.questions)
      : undefined;
    const focusSkills = normalizedQuestions
      ? Array.from(new Set<Skill>(normalizedQuestions.map((q) => q.skill)))
      : undefined;
    const totalPoints = normalizedQuestions
      ? normalizedQuestions.reduce((acc, q) => acc + q.points, 0)
      : undefined;

    return this.db.transaction(async (tx) => {
      const existing = required(await this.repo.findPaper(tx, paperId, true));
      if (existing.source_type !== 'teacher') throw new AppError(409, 'INVALID_STATE');
      if (!isAdminWithPermission(actor, 'academics.manage') && existing.author_id !== actor.id) {
        throw new AppError(403, 'FORBIDDEN');
      }
      checkVersion(existing.version, input.version);
      const updated = required(
        await this.repo.updatePaper(tx, paperId, {
          title: input.title,
          summary: input.summary,
          exam_track: input.exam_track,
          cefr_level: input.cefr_level,
          focus_skills: focusSkills,
          duration_minutes: input.duration_minutes,
          pass_percent: input.pass_percent,
          is_timed: input.is_timed,
          visibility: input.visibility,
          status: input.status,
          total_points: totalPoints,
          ...(normalizedQuestions ? { questions: normalizedQuestions } : {}),
        }),
      );
      await appendAudit(tx, actor, 'exam.updated', 'exam_paper', paperId, {
        version: updated.version,
      });
      const storedQuestions = await this.repo.listPaperQuestions(tx, paperId);
      return {
        ...toPaperSummaryDto(updated),
        questions: storedQuestions.map((q) => maskQuestionForStudent(q, true)),
      };
    });
  }

  async assignPaper(actor: Actor, paperId: string, input: z.infer<typeof assignExamPaperInput>) {
    if (!isAdminWithPermission(actor, 'academics.manage') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const now = this.clock.now();
    return this.db.transaction(async (tx) => {
      const paper = required(await this.repo.findPaper(tx, paperId, true));
      if (paper.status !== 'published') throw new AppError(409, 'INVALID_STATE');
      if (
        paper.source_type === 'teacher' &&
        !isAdminWithPermission(actor, 'academics.manage') &&
        paper.author_id !== actor.id
      ) {
        throw new AppError(403, 'FORBIDDEN');
      }
      const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'mentor', true);
      if (enrollment.status === 'closed') throw new AppError(409, 'ENROLLMENT_CLOSED');
      const assignment = await this.repo.upsertAssignment(tx, {
        paper_id: paper.id,
        enrollment_id: enrollment.id,
        assigned_by: actor.id,
        due_at: input.due_at ? new Date(input.due_at) : null,
        max_attempts: input.max_attempts,
        note: input.note,
      });
      await deliverNotification(tx, {
        userId: enrollment.student_id,
        dedupeKey: `exam:${paper.id}:assigned:${enrollment.id}:${assignment.created_at.toISOString()}`,
        title: `Đề kiểm tra mới: ${paper.title}`,
        body: `Giảng viên đã giao đề kiểm tra (${paper.question_count} câu · ${paper.duration_minutes} phút). Hãy vào mục Thi & Luyện đề để làm bài.`,
        now,
      });
      await appendAudit(tx, actor, 'exam.assigned', 'exam_assignment', assignment.id, {
        paper_id: paper.id,
        enrollment_id: enrollment.id,
      });
      return {
        id: assignment.id,
        paper_id: assignment.paper_id,
        enrollment_id: assignment.enrollment_id,
        assigned_by: assignment.assigned_by,
        due_at: assignment.due_at ? assignment.due_at.toISOString() : null,
        max_attempts: assignment.max_attempts,
        note: assignment.note,
        created_at: assignment.created_at.toISOString(),
      };
    });
  }

  async listTeacherPendingAttempts(actor: Actor, query: z.infer<typeof teacherAttemptsQuery>) {
    if (!canReadTeacherPapers(actor)) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const needsReview =
      query.needs_review === 'true' ? true : query.needs_review === 'false' ? false : undefined;
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const attempts = await this.repo.listTeacherAttempts(tx, actor.id, needsReview);
      return {
        attempts: attempts.map(toAttemptDto),
      };
    });
  }

  async getPaper(actor: Actor, paperId: string) {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const paper = required(await this.repo.findPaper(tx, paperId));
      const isStaffAuthor =
        isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage') ||
        (actor.roles.includes('teacher') &&
          (paper.author_id === actor.id || paper.visibility === 'library'));
      if (!isStaffAuthor) {
        if (!actor.roles.includes('student')) throw new AppError(403, 'FORBIDDEN');
        if (paper.visibility === 'private' && paper.enrollment_id) {
          await enrollmentFor(tx, actor, paper.enrollment_id, 'read');
        } else if (paper.visibility === 'assigned') {
          const check = await tx.query<{ id: string }>(
            `SELECT ea.id FROM exam_assignments ea
             JOIN enrollments e ON e.id = ea.enrollment_id
             WHERE ea.paper_id = $1 AND e.student_id = $2
             LIMIT 1`,
            [paper.id, actor.id],
          );
          if (!check.rows[0]) throw new AppError(403, 'FORBIDDEN');
        }
      }
      const questions = await this.repo.listPaperQuestions(tx, paper.id);
      return {
        ...toPaperSummaryDto(paper),
        questions: questions.map((q) => maskQuestionForStudent(q, isStaffAuthor)),
      };
    });
  }

  async startAttempt(actor: Actor, paperId: string, input: z.infer<typeof startExamAttemptInput>) {
    if (!isAdminWithPermission(actor, 'academics.manage') && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const now = this.clock.now();
    return this.db.transaction(async (tx) => {
      const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'read', true);
      if (enrollment.status === 'closed') throw new AppError(409, 'ENROLLMENT_CLOSED');
      const paper = required(await this.repo.findPaper(tx, paperId, true));
      if (paper.status !== 'published') throw new AppError(409, 'INVALID_STATE');
      if (paper.visibility === 'private' && paper.enrollment_id !== enrollment.id) {
        throw new AppError(403, 'FORBIDDEN');
      }

      const assignment = await this.repo.findAssignment(tx, paper.id, enrollment.id);
      if (paper.visibility === 'assigned' && !assignment) {
        throw new AppError(403, 'FORBIDDEN');
      }
      if (input.attempt_mode === 'exam' && paper.visibility === 'assigned' && assignment) {
        const allAttempts = await this.repo.listAttemptsForEnrollment(tx, enrollment.id);
        const usedAttempts = allAttempts.filter(
          (a) => a.paper_id === paper.id && a.attempt_mode === 'exam',
        ).length;
        if (usedAttempts >= assignment.max_attempts) {
          throw new AppError(409, 'MAX_ATTEMPTS_REACHED');
        }
      }

      const allQuestions = await this.repo.listPaperQuestions(tx, paper.id);
      if (allQuestions.length === 0) throw new AppError(409, 'EMPTY_EXAM_PAPER');

      let selectedQuestions = allQuestions;
      if (input.attempt_mode === 'retry_wrong') {
        const allAttempts = await this.repo.listAttemptsForEnrollment(tx, enrollment.id);
        const latestFinished = allAttempts.find(
          (a) => a.paper_id === paper.id && (a.status === 'graded' || a.status === 'submitted'),
        );
        const wrongSet = new Set<string>();
        if (latestFinished) {
          for (const [qId, detail] of Object.entries(latestFinished.grading_details ?? {})) {
            if (detail && detail.is_correct === false && detail.needs_manual === false) {
              wrongSet.add(qId);
            }
          }
        }
        selectedQuestions = allQuestions.filter((q) => wrongSet.has(q.id));
        if (selectedQuestions.length === 0) {
          throw new AppError(409, 'NO_WRONG_QUESTIONS');
        }
      }

      const maxScore = selectedQuestions.reduce((acc, q) => acc + q.points, 0);
      const expiresAt =
        input.attempt_mode === 'exam' && paper.is_timed
          ? new Date(now.getTime() + paper.duration_minutes * 60_000)
          : null;

      const attempt = await this.repo.insertAttempt(tx, {
        paper_id: paper.id,
        enrollment_id: enrollment.id,
        student_id: enrollment.student_id,
        assignment_id: assignment?.id ?? null,
        attempt_mode: input.attempt_mode,
        question_ids: selectedQuestions.map((q) => q.id),
        max_score: maxScore,
        started_at: now,
        expires_at: expiresAt,
      });

      await appendAudit(tx, actor, 'exam.attempt_started', 'exam_attempt', attempt.id, {
        paper_id: paper.id,
        attempt_mode: attempt.attempt_mode,
      });

      return {
        attempt: toAttemptDto(attempt),
        paper: toPaperSummaryDto(paper, [], assignment),
        questions: selectedQuestions.map((q) => maskQuestionForStudent(q, false)),
      };
    });
  }

  async getAttempt(actor: Actor, attemptId: string) {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const attempt = required(await this.repo.findAttempt(tx, attemptId));
      const paper = required(await this.repo.findPaper(tx, attempt.paper_id));
      const enrollment = await enrollmentFor(tx, actor, attempt.enrollment_id, 'read');
      const isTeacherOrAdmin =
        isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage') ||
        (actor.roles.includes('teacher') &&
          (enrollment.mentor_id === actor.id || paper.author_id === actor.id));
      if (!isTeacherOrAdmin && attempt.student_id !== actor.id) {
        throw new AppError(403, 'FORBIDDEN');
      }

      const allQuestions = await this.repo.listPaperQuestions(tx, paper.id);
      const idSet = new Set(attempt.question_ids);
      const questions = idSet.size > 0 ? allQuestions.filter((q) => idSet.has(q.id)) : allQuestions;
      const attemptFinished =
        attempt.status === 'submitted' ||
        attempt.status === 'graded' ||
        attempt.status === 'expired';
      const masked = questions.map((q) => {
        const checkedInPractice =
          attempt.attempt_mode !== 'exam' && Boolean(attempt.grading_details?.[q.id]);
        const reveal = isTeacherOrAdmin || attemptFinished || checkedInPractice;
        return maskQuestionForStudent(q, reveal);
      });

      return {
        attempt: toAttemptDto(attempt),
        paper: toPaperSummaryDto(paper),
        questions: masked,
      };
    });
  }

  async saveAttemptAnswers(
    actor: Actor,
    attemptId: string,
    input: z.infer<typeof saveAttemptAnswersInput>,
  ) {
    return this.db.transaction(async (tx) => {
      const attempt = required(await this.repo.findAttempt(tx, attemptId, true));
      await enrollmentFor(tx, actor, attempt.enrollment_id, 'read');
      if (attempt.student_id !== actor.id && !isAdminWithPermission(actor, 'academics.manage')) {
        throw new AppError(403, 'FORBIDDEN');
      }
      if (attempt.status !== 'in_progress') {
        throw new AppError(409, 'INVALID_STATE');
      }
      const merged = { ...(attempt.answers ?? {}), ...input.answers };
      const updated = required(await this.repo.updateAttemptDraftAnswers(tx, attempt.id, merged));
      return toAttemptDto(updated);
    });
  }

  async checkPracticeQuestion(
    actor: Actor,
    attemptId: string,
    input: z.infer<typeof checkPracticeQuestionInput>,
  ) {
    return this.db.transaction(async (tx) => {
      const attempt = required(await this.repo.findAttempt(tx, attemptId, true));
      await enrollmentFor(tx, actor, attempt.enrollment_id, 'read');
      if (attempt.student_id !== actor.id && !isAdminWithPermission(actor, 'academics.manage')) {
        throw new AppError(403, 'FORBIDDEN');
      }
      if (attempt.status !== 'in_progress') throw new AppError(409, 'INVALID_STATE');
      if (attempt.attempt_mode === 'exam') {
        throw new AppError(409, 'EXAM_MODE_HIDES_SOLUTIONS');
      }
      const allQuestions = await this.repo.listPaperQuestions(tx, attempt.paper_id);
      const question = allQuestions.find(
        (q) => q.id === input.question_id && attempt.question_ids.includes(q.id),
      );
      if (!question) throw new AppError(404, 'NOT_FOUND');

      const detail = gradeObjectiveQuestion(question, input.answer);
      const nextAnswers = { ...(attempt.answers ?? {}), [question.id]: input.answer };
      const nextDetails: Record<string, QuestionGradingDetail> = {
        ...(attempt.grading_details ?? {}),
        [question.id]: detail,
      };
      await this.repo.updateAttemptDraftAnswers(tx, attempt.id, nextAnswers, nextDetails);
      return {
        question_id: question.id,
        is_correct: Boolean(detail.is_correct),
        awarded_points: detail.awarded_points,
        max_points: detail.max_points,
        correct_answer: question.correct_answer,
        explanation: question.explanation,
      };
    });
  }

  async submitAttempt(
    actor: Actor,
    attemptId: string,
    input: z.infer<typeof submitExamAttemptInput>,
  ) {
    const now = this.clock.now();
    const prep = await this.db.transaction(async (tx) => {
      const attempt = required(await this.repo.findAttempt(tx, attemptId, true));
      const enrollment = await enrollmentFor(tx, actor, attempt.enrollment_id, 'read');
      if (attempt.student_id !== actor.id && !isAdminWithPermission(actor, 'academics.manage')) {
        throw new AppError(403, 'FORBIDDEN');
      }
      if (attempt.status !== 'in_progress') throw new AppError(409, 'INVALID_STATE');
      const paper = required(await this.repo.findPaper(tx, attempt.paper_id));
      const allQuestions = await this.repo.listPaperQuestions(tx, paper.id);
      const idSet = new Set(attempt.question_ids);
      const activeQuestions =
        idSet.size > 0 ? allQuestions.filter((q) => idSet.has(q.id)) : allQuestions;

      const mergedAnswers: Record<string, string> = {
        ...(attempt.answers ?? {}),
        ...(input.answers ?? {}),
      };
      const objectiveResult = gradeAttemptObjective(activeQuestions, mergedAnswers);

      // Save merged answers inside tx1 before optional AI grading outside transaction.
      const needsAiEssayGrade =
        objectiveResult.needsManualReview &&
        (paper.source_type === 'ai' || paper.source_type === 'bank') &&
        Boolean(this.ai?.isEnabled());

      if (!needsAiEssayGrade) {
        const finalStatus = objectiveResult.needsManualReview ? 'submitted' : 'graded';
        const finalized = required(
          await this.repo.finalizeAttemptSubmission(tx, attempt.id, {
            status: finalStatus,
            answers: mergedAnswers,
            grading_details: objectiveResult.details,
            auto_score: objectiveResult.autoScore,
            manual_score: objectiveResult.needsManualReview ? null : 0,
            total_score: objectiveResult.autoScore,
            max_score: objectiveResult.maxScore,
            percent_score: objectiveResult.percentScore,
            needs_teacher_review: objectiveResult.needsManualReview,
            submitted_at: now,
          }),
        );
        if (objectiveResult.needsManualReview && paper.source_type === 'teacher') {
          const teacherRecipient = paper.author_id ?? enrollment.mentor_id;
          await deliverNotification(tx, {
            userId: teacherRecipient,
            dedupeKey: `exam_attempt:${attempt.id}:submitted`,
            title: `Bài thi chờ chấm tự luận: ${paper.title}`,
            body: `Học viên đã nộp bài kiểm tra có phần tự luận cần giảng viên chấm điểm.`,
            now,
          });
        }
        await appendAudit(tx, actor, 'exam.attempt_submitted', 'exam_attempt', attempt.id, {
          status: finalStatus,
          percent_score: objectiveResult.percentScore,
        });
        return {
          done: {
            attempt: toAttemptDto(finalized),
            paper: toPaperSummaryDto(paper),
            questions: activeQuestions.map((q) => maskQuestionForStudent(q, true)),
          },
        };
      }

      await this.repo.updateAttemptDraftAnswers(tx, attempt.id, mergedAnswers);
      return {
        pendingAi: {
          attemptId: attempt.id,
          paperId: paper.id,
          activeQuestions,
          mergedAnswers,
          objectiveResult,
        },
      };
    });

    if (prep.done || !prep.pendingAi) {
      if (prep.done) return prep.done;
      throw new AppError(500, 'INTERNAL_ERROR');
    }

    const {
      activeQuestions,
      mergedAnswers,
      objectiveResult,
      attemptId: lockedAttemptId,
    } = prep.pendingAi;
    const finalDetails: Record<string, QuestionGradingDetail> = { ...objectiveResult.details };
    let manualScore = 0;
    let remainingManual = false;

    for (const q of activeQuestions) {
      if (q.question_type !== 'essay') continue;
      const studentAnswer = (mergedAnswers[q.id] ?? '').trim();
      if (!studentAnswer) {
        finalDetails[q.id] = {
          awarded_points: 0,
          max_points: q.points,
          is_correct: false,
          needs_manual: false,
          comment: 'Học viên để trống câu tự luận.',
        };
        continue;
      }
      const aiGrade = await this.gradeEssayWithAi(q, studentAnswer);
      if (aiGrade) {
        const clamped = Math.min(q.points, Math.max(0, roundScore(aiGrade.awarded_points)));
        manualScore += clamped;
        finalDetails[q.id] = {
          awarded_points: clamped,
          max_points: q.points,
          is_correct: clamped >= q.points * 0.7,
          needs_manual: false,
          comment: aiGrade.comment,
        };
      } else {
        remainingManual = true;
      }
    }

    const roundedManual = roundScore(manualScore);
    const totalScore = roundScore(objectiveResult.autoScore + roundedManual);
    const percentScore = computePercentScore(totalScore, objectiveResult.maxScore);

    return this.db.transaction(async (tx) => {
      const attempt = required(await this.repo.findAttempt(tx, lockedAttemptId, true));
      const paper = required(await this.repo.findPaper(tx, attempt.paper_id));
      const finalized = required(
        await this.repo.finalizeAttemptSubmission(tx, attempt.id, {
          status: remainingManual ? 'submitted' : 'graded',
          answers: mergedAnswers,
          grading_details: finalDetails,
          auto_score: objectiveResult.autoScore,
          manual_score: remainingManual ? null : roundedManual,
          total_score: totalScore,
          max_score: objectiveResult.maxScore,
          percent_score: percentScore,
          needs_teacher_review: remainingManual,
          submitted_at: this.clock.now(),
        }),
      );
      await appendAudit(tx, actor, 'exam.attempt_submitted', 'exam_attempt', attempt.id, {
        status: finalized.status,
        percent_score: percentScore,
        ai_essay_graded: !remainingManual,
      });
      return {
        attempt: toAttemptDto(finalized),
        paper: toPaperSummaryDto(paper),
        questions: activeQuestions.map((q) => maskQuestionForStudent(q, true)),
      };
    });
  }

  private async gradeEssayWithAi(
    question: ExamQuestionRecord,
    answer: string,
  ): Promise<{ awarded_points: number; comment: string } | null> {
    if (!this.ai || !this.ai.isEnabled()) return null;
    try {
      const result = await this.ai.generateStructuredJson({
        modelTier: 'fast',
        system:
          'You are an English writing examiner. Grade the student paragraph fairly from 0 to max_points and provide concise actionable feedback in Vietnamese.',
        user: JSON.stringify({
          prompt: question.prompt,
          rubric_notes: question.explanation,
          max_points: question.points,
          student_answer: answer,
        }),
        schemaName: 'fluentduo_essay_grade',
        jsonSchema: {
          type: 'object',
          additionalProperties: false,
          required: ['awarded_points', 'comment'],
          properties: {
            awarded_points: { type: 'number', minimum: 0, maximum: question.points },
            comment: { type: 'string' },
          },
        },
        temperature: 0.2,
        fixtureOutput: () => buildFixtureEssayGrade(question.points, answer),
        validate: (raw) => {
          if (!raw || typeof raw !== 'object') {
            return { ok: false, errorCode: 'AI_INVALID_OUTPUT', reason: 'Must be object' };
          }
          const rec = raw as Record<string, unknown>;
          const pts = typeof rec.awarded_points === 'number' ? rec.awarded_points : NaN;
          const comment = typeof rec.comment === 'string' ? rec.comment.trim() : '';
          if (!Number.isFinite(pts) || pts < 0 || pts > question.points || !comment) {
            return {
              ok: false,
              errorCode: 'AI_INVALID_OUTPUT',
              reason: 'Invalid score or comment',
            };
          }
          return { ok: true, data: { awarded_points: pts, comment } };
        },
      });
      return result.data;
    } catch {
      return null;
    }
  }

  async gradeAttemptByTeacher(
    actor: Actor,
    attemptId: string,
    input: z.infer<typeof teacherGradeAttemptInput>,
  ) {
    if (!isAdminWithPermission(actor, 'academics.manage') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const now = this.clock.now();
    return this.db.transaction(async (tx) => {
      const attempt = required(await this.repo.findAttempt(tx, attemptId, true));
      const paper = required(await this.repo.findPaper(tx, attempt.paper_id));
      const enrollment = await enrollmentFor(tx, actor, attempt.enrollment_id, 'mentor', true);
      if (
        !isAdminWithPermission(actor, 'academics.manage') &&
        paper.author_id !== actor.id &&
        enrollment.mentor_id !== actor.id
      ) {
        throw new AppError(403, 'FORBIDDEN');
      }
      if (attempt.status === 'in_progress') {
        throw new AppError(409, 'INVALID_STATE');
      }
      const allQuestions = await this.repo.listPaperQuestions(tx, paper.id);
      const idSet = new Set(attempt.question_ids);
      const activeQuestions =
        idSet.size > 0 ? allQuestions.filter((q) => idSet.has(q.id)) : allQuestions;

      let computed;
      try {
        computed = applyTeacherManualGrades(
          activeQuestions,
          attempt.grading_details ?? {},
          Number(attempt.auto_score),
          input.grades,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (
          msg.startsWith('EXCEEDS_MAX_POINTS:') ||
          msg.startsWith('NEGATIVE_POINTS:') ||
          msg.startsWith('UNKNOWN_QUESTION:')
        ) {
          throw new AppError(422, 'VALIDATION_FAILED');
        }
        throw err;
      }

      const updated = required(
        await this.repo.applyTeacherReview(tx, attempt.id, {
          grading_details: computed.details,
          manual_score: computed.manualScore,
          total_score: computed.totalScore,
          max_score: computed.maxScore,
          percent_score: computed.percentScore,
          needs_teacher_review: computed.needsTeacherReview,
          teacher_feedback: input.teacher_feedback,
          reviewed_by: actor.id,
          reviewed_at: now,
        }),
      );
      if (!computed.needsTeacherReview) {
        await deliverNotification(tx, {
          userId: attempt.student_id,
          dedupeKey: `exam_attempt:${attempt.id}:graded:${updated.version}`,
          title: `Đã có điểm bài kiểm tra: ${paper.title}`,
          body: `Giảng viên đã chấm xong phần tự luận (${computed.percentScore}%). Vào Thi & Luyện đề để xem nhận xét chi tiết.`,
          now,
        });
      }
      await appendAudit(tx, actor, 'exam.attempt_graded', 'exam_attempt', attempt.id, {
        total_score: computed.totalScore,
        percent_score: computed.percentScore,
      });
      return toAttemptDto(updated);
    });
  }
}
