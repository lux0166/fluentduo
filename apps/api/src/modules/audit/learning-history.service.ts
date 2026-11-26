import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithAnyPermission } from '../../shared/authorization/actor';
import { Database } from '../../shared/database/database';
import { Clock } from '../../shared/clock/clock';
import { Pagination } from '../../shared/database/pagination';
import { AppError, required } from '../../shared/errors/app-error';
import { enrollmentFor } from '../academics/academics.public';
import { auditWindow } from './audit-window';
import { LEARNING_HISTORY_ACTIONS, learningHistoryEvent } from './learning-history.contract';
import type { LearningHistoryInput } from './learning-history.contract';
import { learningMetadata } from './learning-history.policy';
import { LearningHistoryRepository } from './infrastructure/learning-history.repository';

@Injectable()
export class LearningHistoryService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(LearningHistoryRepository) private readonly repo: LearningHistoryRepository,
  ) {}
  async list(actor: Actor, enrollmentId: string, input: LearningHistoryInput) {
    const canAdminRead = isAdminWithAnyPermission(
      actor,
      'academics.view',
      'academics.manage',
      'audit.view',
    );
    if (!canAdminRead && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    if (canAdminRead) {
      required(
        (
          await this.db.query<{ id: string }>('SELECT id FROM enrollments WHERE id=$1', [
            enrollmentId,
          ])
        ).rows[0],
      );
    } else {
      await enrollmentFor(this.db, actor, enrollmentId, 'mentor');
    }
    const filter = {
      enrollment_id: enrollmentId,
      actor_id: actor.id,
      admin: canAdminRead,
      entity_type: input.entity_type,
      entity_id: input.entity_id,
      ...auditWindow(this.clock.now(), input),
      actions: LEARNING_HISTORY_ACTIONS,
    };
    const scope = JSON.stringify([
      'learning-history',
      actor.id,
      filter.admin,
      enrollmentId,
      filter.entity_type ?? null,
      filter.entity_id ?? null,
      filter.from,
      filter.to,
    ]);
    const cursor = this.pages.read(input.cursor, scope);
    const page = this.pages.page(
      await this.repo.list(this.db, filter, input.limit + 1, cursor),
      input.limit,
      scope,
    );
    return {
      ...page,
      items: page.items.map((row) =>
        learningHistoryEvent.parse({ ...row, safe_metadata: learningMetadata(row.safe_metadata) }),
      ),
    };
  }
}
