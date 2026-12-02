import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { R2StorageService } from '../../shared/storage/r2-storage.service';
import type { ExamOption } from './exams.dto';
import type { ExamQuestionRecord, QuestionGradingDetail } from './exams.policy';
import type { ExamAttemptRow } from './exams.repository';

export interface StoredPaperQuestionsResult {
  r2Key: string | null;
  sha256: string | null;
  inlineQuestions: Array<ExamQuestionRecord & { id: string }>;
  fullQuestions: Array<ExamQuestionRecord & { id: string }>;
}

export interface StoredAttemptAnswersResult {
  inlineAnswers: Record<string, string>;
  r2Key: string | null;
  sha256: string | null;
}

export interface StoredAttemptGradingResult {
  inlineGrading: Record<string, QuestionGradingDetail>;
  inlineFeedback: string;
  r2Key: string | null;
  sha256: string | null;
}

export interface SerializedPaperPayload {
  version: 1;
  questions: Array<{
    id: string;
    order_index: number;
    skill: ExamQuestionRecord['skill'];
    question_type: ExamQuestionRecord['question_type'];
    passage: string | null;
    prompt: string;
    options: ExamOption[];
    correct_answer: string | null;
    explanation: string;
    points: number;
  }>;
}

export function toR2QuestionIndex(question: ExamQuestionRecord): ExamQuestionRecord {
  return {
    ...question,
    passage: null,
    prompt: '[R2]',
    options: [],
    correct_answer: null,
    explanation: '',
  };
}

interface SerializedGradingPayload {
  version: 1;
  grading_details: Record<string, QuestionGradingDetail>;
  teacher_feedback: string;
}

@Injectable()
export class ExamContentStore {
  constructor(@Optional() @Inject(R2StorageService) private readonly storage?: R2StorageService) {}

  get isActive(): boolean {
    return Boolean(this.storage?.isEnabled());
  }

  async deleteBestEffort(key: string | null | undefined): Promise<void> {
    if (!key || !this.storage?.isEnabled()) return;
    await this.storage.deleteObject(key).catch(() => void 0);
  }

  async writePaperQuestions(
    paperId: string,
    questions: ReadonlyArray<{
      id?: string;
      skill: ExamQuestionRecord['skill'];
      question_type: ExamQuestionRecord['question_type'];
      passage: string | null;
      prompt: string;
      options: ExamOption[];
      correct_answer: string | null;
      explanation: string;
      points: number;
    }>,
  ): Promise<StoredPaperQuestionsResult> {
    const withIds: Array<ExamQuestionRecord & { id: string }> = questions.map((q, idx) => ({
      id: q.id ?? randomUUID(),
      order_index: idx + 1,
      skill: q.skill,
      question_type: q.question_type,
      passage: q.passage,
      prompt: q.prompt,
      options: q.options,
      correct_answer: q.correct_answer,
      explanation: q.explanation,
      points: q.points,
    }));

    if (!this.storage?.isEnabled()) {
      return {
        r2Key: null,
        sha256: null,
        inlineQuestions: withIds,
        fullQuestions: withIds,
      };
    }

    const payload: SerializedPaperPayload = {
      version: 1,
      questions: withIds,
    };
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const stored = await this.storage.putObject({
      relativeKey: `exams/${paperId}/paper-${randomUUID()}.json`,
      body,
      contentType: 'application/json; charset=utf-8',
    });

    return {
      r2Key: stored.key,
      sha256: stored.sha256,
      inlineQuestions: withIds.map(toR2QuestionIndex),
      fullQuestions: withIds,
    };
  }

  async readPaperQuestionsOrFallback(
    inlineQuestions: readonly ExamQuestionRecord[],
    contentR2Key: string | null | undefined,
  ): Promise<ExamQuestionRecord[]> {
    if (!contentR2Key || !this.storage?.isEnabled()) {
      return [...inlineQuestions];
    }
    try {
      const obj = await this.storage.getObject(contentR2Key);
      const parsed = JSON.parse(obj.body.toString('utf8')) as Partial<SerializedPaperPayload>;
      if (!parsed || !Array.isArray(parsed.questions)) {
        return [...inlineQuestions];
      }
      const byId = new Map(parsed.questions.map((q) => [q.id, q]));
      if (inlineQuestions.length === 0) {
        return [...parsed.questions];
      }
      return inlineQuestions.map((row) => {
        const hit = byId.get(row.id);
        if (!hit) return row;
        return {
          ...row,
          passage: hit.passage ?? null,
          prompt: typeof hit.prompt === 'string' && hit.prompt ? hit.prompt : row.prompt,
          options: Array.isArray(hit.options) ? hit.options : row.options,
          correct_answer: hit.correct_answer ?? null,
          explanation: typeof hit.explanation === 'string' ? hit.explanation : row.explanation,
        };
      });
    } catch {
      return [...inlineQuestions];
    }
  }

  async writeAttemptAnswers(
    paperId: string,
    attemptId: string,
    answers: Record<string, string>,
  ): Promise<StoredAttemptAnswersResult> {
    if (!this.storage?.isEnabled()) {
      return { inlineAnswers: answers, r2Key: null, sha256: null };
    }
    const body = Buffer.from(JSON.stringify({ version: 1, answers }), 'utf8');
    const stored = await this.storage.putObject({
      relativeKey: `exams/${paperId}/attempts/${attemptId}/answers-${randomUUID()}.json`,
      body,
      contentType: 'application/json; charset=utf-8',
    });
    return {
      inlineAnswers: {},
      r2Key: stored.key,
      sha256: stored.sha256,
    };
  }

  async writeAttemptGrading(
    paperId: string,
    attemptId: string,
    gradingDetails: Record<string, QuestionGradingDetail>,
    teacherFeedback: string,
  ): Promise<StoredAttemptGradingResult> {
    if (!this.storage?.isEnabled()) {
      return {
        inlineGrading: gradingDetails,
        inlineFeedback: teacherFeedback,
        r2Key: null,
        sha256: null,
      };
    }
    const payload: SerializedGradingPayload = {
      version: 1,
      grading_details: gradingDetails,
      teacher_feedback: teacherFeedback,
    };
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const stored = await this.storage.putObject({
      relativeKey: `exams/${paperId}/attempts/${attemptId}/grading-${randomUUID()}.json`,
      body,
      contentType: 'application/json; charset=utf-8',
    });
    return {
      inlineGrading: {},
      inlineFeedback: '',
      r2Key: stored.key,
      sha256: stored.sha256,
    };
  }

  async hydrateAttempt(row: ExamAttemptRow): Promise<ExamAttemptRow> {
    if (!this.storage?.isEnabled()) return row;
    let answers = row.answers;
    let gradingDetails = row.grading_details;
    let teacherFeedback = row.teacher_feedback;

    if (row.answers_r2_key) {
      try {
        const obj = await this.storage.getObject(row.answers_r2_key);
        const parsed = JSON.parse(obj.body.toString('utf8')) as {
          answers?: Record<string, string>;
        };
        if (parsed && parsed.answers && typeof parsed.answers === 'object') {
          answers = parsed.answers;
        }
      } catch {
        // Keep inline fallback if object cannot be read.
      }
    }

    if (row.grading_r2_key) {
      try {
        const obj = await this.storage.getObject(row.grading_r2_key);
        const parsed = JSON.parse(obj.body.toString('utf8')) as Partial<SerializedGradingPayload>;
        if (parsed && parsed.grading_details && typeof parsed.grading_details === 'object') {
          gradingDetails = parsed.grading_details;
        }
        if (typeof parsed?.teacher_feedback === 'string') {
          teacherFeedback = parsed.teacher_feedback;
        }
      } catch {
        // Keep inline fallback if object cannot be read.
      }
    }

    return {
      ...row,
      answers,
      grading_details: gradingDetails,
      teacher_feedback: teacherFeedback,
    };
  }

  async hydrateAttempts(rows: readonly ExamAttemptRow[]): Promise<ExamAttemptRow[]> {
    if (!this.storage?.isEnabled()) return [...rows];
    return Promise.all(rows.map((row) => this.hydrateAttempt(row)));
  }
}
