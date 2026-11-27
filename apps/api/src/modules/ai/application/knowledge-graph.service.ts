import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { isAdminWithAnyPermission } from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
import { AppError } from '../../../shared/errors/app-error';
import {
  buildKnowledgeGraphAiSnapshot,
  buildLearnerKnowledgeGraph,
} from '../domain/knowledge-graph-policy';
import { KnowledgeGraphRepository } from '../infrastructure/knowledge-graph.repository';
import type { KnowledgeGraphAiSnapshot, KnowledgeGraphView } from '../knowledge-graph.dto';

@Injectable()
export class KnowledgeGraphService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(KnowledgeGraphRepository) private readonly repo: KnowledgeGraphRepository,
  ) {}

  async getGraph(actor: Actor, enrollmentId: string): Promise<KnowledgeGraphView> {
    if (
      !isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage') &&
      !actor.roles.includes('student') &&
      !actor.roles.includes('teacher')
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await this.repo.findAuthorizedEnrollment(tx, enrollmentId, actor);
      if (!enrollment) {
        throw new AppError(404, 'NOT_FOUND');
      }
      const signals = await this.repo.loadSignals(tx, enrollment);
      return buildLearnerKnowledgeGraph(signals, this.clock.now());
    });
  }

  async loadAiSnapshot(
    tx: SqlClient,
    enrollmentId: string,
    now: Date,
  ): Promise<KnowledgeGraphAiSnapshot | null> {
    const enrollment = await this.repo.findEnrollmentForAi(tx, enrollmentId);
    if (!enrollment) return null;
    const signals = await this.repo.loadSignals(tx, enrollment);
    const hasAnySignal =
      signals.skill_scores.length > 0 ||
      signals.criterion_scores.length > 0 ||
      signals.plan_items.length > 0 ||
      signals.lesson_errors.length > 0 ||
      signals.lesson_takeaways.length > 0 ||
      signals.review_cards.length > 0 ||
      signals.recent_practice_scores.length > 0;
    if (!hasAnySignal) return null;
    const graph = buildLearnerKnowledgeGraph(signals, now);
    return buildKnowledgeGraphAiSnapshot(graph);
  }
}
