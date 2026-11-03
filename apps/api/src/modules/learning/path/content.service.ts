import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { requireRole } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import { Pagination } from '../../../shared/database/pagination';
import { Clock } from '../../../shared/clock/clock';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { Idempotency } from '../../../shared/idempotency/idempotency';
import { appendAudit } from '../../audit/audit.public';
import { ContentRepository } from './content.repository';
import type { LearningContent } from './content.repository';
import type { ContentInput, ContentEdit, ContentQuery } from './content.contract';
@Injectable()
export class ContentService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(ContentRepository) private readonly repo: ContentRepository,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Pagination) private readonly pagination: Pagination,
  ) {}
  async list(actor: Actor, input: ContentQuery) {
    requireRole(actor, 'teacher', 'admin');
    const scope =
      !input.q && !input.status && !input.support_level
        ? `learning-content:${actor.id}:${input.competency_code ?? ''}`
        : JSON.stringify([
            'learning-content',
            actor.id,
            input.competency_code ?? '',
            input.q ?? '',
            input.status ?? '',
            input.support_level ?? '',
          ]);
    const cursor = this.pagination.read(input.cursor, scope);
    const rows = await this.repo.list(this.db, actor.id, input, input.limit + 1, cursor);
    const redacted = rows.map((row) => this.response(actor, row));
    return this.pagination.page(redacted, input.limit, scope);
  }
  async detail(actor: Actor, id: string) {
    requireRole(actor, 'teacher', 'admin');
    const row = required(await this.repo.find(this.db, id));
    if (row.author_id !== actor.id && row.status !== 'published')
      throw new AppError(404, 'NOT_FOUND');
    return this.response(actor, row);
  }
  private response(actor: Actor, row: LearningContent) {
    return row.author_id === actor.id ? row : { ...row, correct_index: null, explanation: null };
  }
  async create(actor: Actor, input: ContentInput) {
    requireRole(actor, 'teacher');
    return this.db.transaction(async (tx) => {
      if (!(await this.repo.competencyExists(tx, input.competency_code)))
        throw new AppError(422, 'UNKNOWN_COMPETENCY');
      const row = required(await this.repo.create(tx, actor.id, input, this.clock.now()));
      await appendAudit(tx, actor, 'learning_content.created', 'learning_content', row.id, {
        version: row.version,
      });
      return row;
    });
  }
  async edit(actor: Actor, id: string, input: ContentEdit) {
    requireRole(actor, 'teacher');
    return this.db.transaction(async (tx) => {
      const current = required(await this.repo.find(tx, id, true));
      if (current.author_id !== actor.id) throw new AppError(404, 'NOT_FOUND');
      checkVersion(current.version, input.version);
      if (current.status !== 'draft') throw new AppError(409, 'IMMUTABLE_PUBLISHED');
      if (!(await this.repo.competencyExists(tx, input.competency_code)))
        throw new AppError(422, 'UNKNOWN_COMPETENCY');
      const row = required(await this.repo.edit(tx, id, input));
      await appendAudit(tx, actor, 'learning_content.updated', 'learning_content', id, {
        version: row.version,
      });
      return row;
    });
  }
  action(
    actor: Actor,
    id: string,
    input: { version: number },
    state: 'published' | 'retired',
    key: unknown,
  ) {
    requireRole(actor, 'teacher');
    return this.idem.execute(
      actor,
      `POST /learning-content/${id}/${state}`,
      key,
      input,
      async (tx) => {
        const current = required(await this.repo.find(tx, id, true));
        if (current.author_id !== actor.id) throw new AppError(404, 'NOT_FOUND');
        checkVersion(current.version, input.version);
        if (current.status !== (state === 'published' ? 'draft' : 'published'))
          throw new AppError(409, 'INVALID_STATE');
        const row = required(await this.repo.state(tx, id, state));
        await appendAudit(tx, actor, `learning_content.${state}`, 'learning_content', id, {
          version: row.version,
        });
        return { status: 200, body: row };
      },
      async (tx) => {
        const current = required(await this.repo.find(tx, id));
        if (current.author_id !== actor.id) throw new AppError(404, 'NOT_FOUND');
      },
    );
  }
}
