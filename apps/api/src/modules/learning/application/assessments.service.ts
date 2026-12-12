import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import { Pagination } from '../../../shared/database/pagination';
import type { SqlClient, Transaction } from '../../../shared/database/database';
import { Clock } from '../../../shared/clock/clock';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { Idempotency } from '../../../shared/idempotency/idempotency';
import { enrollmentFor } from '../../academics/academics.public';
import { lessonInEnrollment } from '../../scheduling/scheduling.public';
import { appendAudit } from '../../audit/audit.public';
import { deliverNotification } from '../../notifications/notifications.public';
import { AssessmentsRepository } from '../infrastructure/assessments.repository';
import { RubricsRepository } from '../infrastructure/rubrics.repository';
import type {
  AssessmentInput,
  AssessmentEdit,
  CorrectionInput,
} from '../presentation/learning-input';
import { canReadLearningDrafts } from '../domain/learning-policy';
import {
  computeAssessmentOverallSummary,
  prepareAssessmentScores,
  toRubricMetadata,
} from '../domain/rubrics';
import { KanbanService } from './kanban.service';

@Injectable()
export class AssessmentsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AssessmentsRepository) private readonly repo: AssessmentsRepository,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Pagination) private readonly pagination: Pagination,
    @Inject(RubricsRepository)
    private readonly rubrics: RubricsRepository = new RubricsRepository(),
    @Optional()
    @Inject(KanbanService)
    private readonly kanban?: KanbanService,
  ) {}
  private async projection(sql: SqlClient, id: string) {
    const row = required(await this.repo.find(sql, id));
    const scores = await this.repo.scores(sql, id);
    const criterionScores = await this.repo.criterionScores(sql, id);
    const rubric = await this.rubrics.find(sql, row.rubric_version);
    const summary = rubric ? computeAssessmentOverallSummary(rubric, scores) : null;
    return {
      ...row,
      scores,
      criterion_scores: criterionScores,
      ...(rubric ? { rubric: toRubricMetadata(rubric) } : {}),
      overall_score: summary?.overall_score ?? null,
      cefr_level: summary?.cefr_level ?? null,
    };
  }
  private async writable(tx: Transaction, actor: Actor, id: string) {
    const existing = required(await this.repo.find(tx, id));
    const enrollment = await enrollmentFor(tx, actor, existing.enrollment_id, 'mentor', true);
    if (enrollment.status === 'closed') throw new AppError(409, 'INVALID_STATE');
    return required(await this.repo.find(tx, id, true));
  }
  async get(actor: Actor, id: string) {
    const row = required(await this.repo.find(this.db, id));
    const enrollment = await enrollmentFor(this.db, actor, row.enrollment_id);
    if (row.status === 'draft' && !canReadLearningDrafts(actor, enrollment.mentor_id))
      throw new AppError(404, 'NOT_FOUND');
    return this.projection(this.db, id);
  }
  async list(actor: Actor, enrollmentId: string, limit: number, cursor?: string) {
    const enrollment = await enrollmentFor(this.db, actor, enrollmentId);
    const drafts = canReadLearningDrafts(actor, enrollment.mentor_id);
    const scope = `assessments:${actor.id}:${enrollmentId}:${drafts}`;
    const after = this.pagination.read(cursor, scope);
    const rows = await this.repo.list(
      this.db,
      enrollmentId,
      drafts,
      limit + 1,
      after?.created_at ?? null,
      after?.id ?? null,
    );
    const result = this.pagination.page(rows, limit, scope);
    const ids = result.items.map((row) => row.id);
    const scores = await this.repo.scoresFor(this.db, ids);
    const criterionScores = await this.repo.criterionScoresFor(this.db, ids);
    const rubricMap = await this.rubrics.findMany(
      this.db,
      result.items.map((row) => row.rubric_version),
    );
    return {
      ...result,
      items: result.items.map((row) => {
        const rubric = rubricMap.get(row.rubric_version);
        const rowScores = scores.get(row.id) ?? [];
        const summary = rubric ? computeAssessmentOverallSummary(rubric, rowScores) : null;
        return {
          ...row,
          scores: rowScores,
          criterion_scores: criterionScores.get(row.id) ?? [],
          ...(rubric ? { rubric } : {}),
          overall_score: summary?.overall_score ?? null,
          cefr_level: summary?.cefr_level ?? null,
        };
      }),
    };
  }
  async create(actor: Actor, input: AssessmentInput) {
    return this.db.transaction(async (tx) => {
      const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'mentor', true);
      if (enrollment.status === 'closed') throw new AppError(409, 'INVALID_STATE');
      if (input.lesson_id) {
        await lessonInEnrollment(tx, input.enrollment_id, input.lesson_id);
      }
      const rubric = await this.rubrics.find(tx, input.rubric_version);
      if (!rubric || !rubric.active) throw new AppError(422, 'INVALID_RUBRIC');
      const prepared = prepareAssessmentScores(
        rubric,
        rubric.criteria,
        input.scores,
        input.criterion_scores ?? [],
        false,
      );
      const id = await this.repo.create(tx, {
        ...input,
        lesson_id: input.lesson_id ?? null,
        assessor_id: actor.id,
        assessed_at: this.clock.now(),
      });
      await this.repo.replaceScores(tx, id, prepared.scores);
      if (prepared.criterionScores.length) {
        await this.repo.replaceCriterionScores(tx, id, prepared.criterionScores);
      }
      await appendAudit(tx, actor, 'assessment.created', 'assessment', id, { version: 1 });
      return this.projection(tx, id);
    });
  }
  async edit(actor: Actor, id: string, input: AssessmentEdit) {
    return this.db.transaction(async (tx) => {
      const current = await this.writable(tx, actor, id);
      checkVersion(current.version, input.version);
      if (current.status !== 'draft') throw new AppError(409, 'IMMUTABLE_PUBLISHED');
      const rubric = required(await this.rubrics.find(tx, current.rubric_version));
      const nextCriteria =
        input.criterion_scores ??
        (await this.repo.criterionScores(tx, id)).map((row) => ({
          criterion_id: row.criterion_id,
          score: row.score,
          rationale: row.rationale,
        }));
      const prepared = prepareAssessmentScores(
        rubric,
        rubric.criteria,
        input.scores,
        nextCriteria,
        false,
      );
      await this.repo.replaceScores(tx, id, prepared.scores);
      if (input.criterion_scores !== undefined) {
        await this.repo.replaceCriterionScores(tx, id, prepared.criterionScores);
      }
      await this.repo.edit(tx, id, actor.id, input.comment);
      await appendAudit(tx, actor, 'assessment.updated', 'assessment', id, {
        previous_version: current.version,
        version: current.version + 1,
      });
      return this.projection(tx, id);
    });
  }
  async publish(actor: Actor, id: string, input: { version: number }, key: unknown) {
    return this.idem.execute(
      actor,
      `POST /assessments/${id}/publications`,
      key,
      input,
      async (tx) => {
        const current = await this.writable(tx, actor, id);
        checkVersion(current.version, input.version);
        if (current.status !== 'draft') throw new AppError(409, 'INVALID_STATE');
        const rubric = required(await this.rubrics.find(tx, current.rubric_version));
        const storedScores = await this.repo.scores(tx, id);
        const storedCriteria = (await this.repo.criterionScores(tx, id)).map((row) => ({
          criterion_id: row.criterion_id,
          score: row.score,
          rationale: row.rationale,
        }));
        prepareAssessmentScores(rubric, rubric.criteria, storedScores, storedCriteria, true);
        if (current.supersedes_id) {
          const parent = required(await this.repo.find(tx, current.supersedes_id, true));
          if (parent.status !== 'published' || (await this.repo.hasSuccessor(tx, parent.id, true)))
            throw new AppError(409, 'ALREADY_SUPERSEDED');
        }
        await this.repo.publish(tx, id, actor.id, this.clock.now());
        await appendAudit(tx, actor, 'assessment.published', 'assessment', id, {
          previous_version: current.version,
          version: current.version + 1,
        });
        const target = (
          await tx.query<{ student_id: string }>('SELECT student_id FROM enrollments WHERE id=$1', [
            current.enrollment_id,
          ])
        ).rows[0];
        if (target) {
          await deliverNotification(tx, {
            userId: target.student_id,
            lessonId: current.lesson_id,
            dedupeKey: `assessment:${id}:published:${target.student_id}`,
            title: 'Kết quả đánh giá năng lực mới',
            body: 'Giáo viên vừa công bố kết quả đánh giá năng lực cho bạn.',
            actionUrl: `/student/tien-bo?ho-so=${current.enrollment_id}`,
            entityType: 'enrollment',
            entityId: current.enrollment_id,
            now: this.clock.now(),
          });
        }
        await this.kanban?.syncEnrollmentRoadmap(tx, current.enrollment_id);
        return { status: 200, body: await this.projection(tx, id) };
      },
      async (tx) => {
        const prior = required(await this.repo.find(tx, id));
        await enrollmentFor(tx, actor, prior.enrollment_id, 'mentor', true);
      },
    );
  }
  async correct(actor: Actor, id: string, input: CorrectionInput) {
    return this.db.transaction(async (tx) => {
      const current = await this.writable(tx, actor, id);
      if (current.status !== 'published') throw new AppError(409, 'INVALID_STATE');
      if (await this.repo.hasSuccessor(tx, id)) throw new AppError(409, 'ALREADY_SUPERSEDED');
      const rubric = required(await this.rubrics.find(tx, current.rubric_version));
      const prepared = prepareAssessmentScores(
        rubric,
        rubric.criteria,
        input.scores,
        input.criterion_scores ?? [],
        false,
      );
      const replacementId = await this.repo.create(tx, {
        enrollment_id: current.enrollment_id,
        lesson_id: current.lesson_id,
        assessor_id: actor.id,
        rubric_version: current.rubric_version,
        assessed_at: current.assessed_at,
        comment: input.comment,
        supersedes_id: id,
        correction_reason: input.reason,
      });
      await this.repo.replaceScores(tx, replacementId, prepared.scores);
      if (prepared.criterionScores.length) {
        await this.repo.replaceCriterionScores(tx, replacementId, prepared.criterionScores);
      }
      await appendAudit(tx, actor, 'assessment.correction_created', 'assessment', replacementId, {
        supersedes_id: id,
        reason: input.reason,
        version: 1,
      });
      return this.projection(tx, replacementId);
    });
  }
}
