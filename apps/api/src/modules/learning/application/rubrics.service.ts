import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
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
}
