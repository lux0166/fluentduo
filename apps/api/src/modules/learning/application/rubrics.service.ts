import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { requirePermission } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
import { AppError } from '../../../shared/errors/app-error';
import { appendAudit } from '../../audit/audit.public';
import type { RubricDefinition } from '../domain/rubrics';
import { RubricsRepository } from '../infrastructure/rubrics.repository';

@Injectable()
export class RubricsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(RubricsRepository) private readonly repo: RubricsRepository = new RubricsRepository(),
  ) {}

  async list(includeInactive = false) {
    return {
      items: await this.repo.list(this.db, includeInactive),
    };
  }

  async find(version: string, sql: SqlClient = this.db) {
    return this.repo.find(sql, version);
  }

  async approve(actor: Actor, version: string): Promise<RubricDefinition> {
    requirePermission(actor, 'academics.manage');
    return this.db.transaction(async (tx) => {
      const existing = await this.repo.find(tx, version);
      if (!existing) throw new AppError(404, 'NOT_FOUND');
      if (existing.review_status !== 'pending_specialist_review') {
        throw new AppError(409, 'INVALID_STATE');
      }
      const updated = await this.repo.approve(tx, version);
      if (!updated) throw new AppError(409, 'INVALID_STATE');
      await appendAudit(tx, actor, 'rubric.approved', 'rubric', null, {
        rubric_version: version,
        previous_review_status: existing.review_status,
        review_status: updated.review_status,
      });
      return updated;
    });
  }
}
