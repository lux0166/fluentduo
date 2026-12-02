import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import {
  isAdminWithAnyPermission,
  isAdminWithPermission,
  requireRole,
} from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import { Pagination } from '../../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { appendAudit } from '../../audit/audit.public';
import { ResourcesRepository } from '../infrastructure/resources.repository';
import type { TeachingResourceRow } from '../infrastructure/resources.repository';
import type {
  CloneTemplateInput,
  TeachingResourceEditInput,
  TeachingResourceInput,
  TeachingResourceOutput,
  TeachingResourceQuery,
} from '../presentation/resources.contract';
import { AssignmentsService } from './assignments.service';

@Injectable()
export class ResourcesService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Pagination) private readonly pagination: Pagination,
    @Inject(ResourcesRepository) private readonly repo: ResourcesRepository,
    @Inject(AssignmentsService) private readonly assignments: AssignmentsService,
  ) {}

  private requireReadAccess(actor: Actor): void {
    if (
      actor.roles.includes('teacher') ||
      isAdminWithAnyPermission(actor, 'academics.manage', 'academics.view')
    ) {
      return;
    }
    throw new AppError(403, 'FORBIDDEN');
  }

  private requireWriteAccess(actor: Actor): void {
    if (actor.roles.includes('teacher') || isAdminWithPermission(actor, 'academics.manage')) {
      return;
    }
    throw new AppError(403, 'FORBIDDEN');
  }

  private canReadRow(actor: Actor, row: TeachingResourceRow): boolean {
    return row.owner_id === actor.id || row.visibility === 'shared_center';
  }

  private canEditRow(actor: Actor, row: TeachingResourceRow): boolean {
    if (row.owner_id === actor.id) return true;
    return row.visibility === 'shared_center' && isAdminWithPermission(actor, 'academics.manage');
  }

  private toOutput(actor: Actor, row: TeachingResourceRow): TeachingResourceOutput {
    return {
      ...row,
      can_edit: this.canEditRow(actor, row),
    };
  }

  async list(actor: Actor, query: TeachingResourceQuery) {
    this.requireReadAccess(actor);
    const scope = JSON.stringify([
      'teaching-resources',
      actor.id,
      query.kind ?? null,
      query.visibility ?? null,
      query.skill ?? null,
      query.cefr_level ?? null,
      query.q ?? null,
    ]);
    const after = this.pagination.read(query.cursor, scope);
    const rows = await this.repo.list(
      this.db,
      {
        actorId: actor.id,
        kind: query.kind ?? null,
        visibility: query.visibility ?? null,
        skill: query.skill ?? null,
        cefrLevel: query.cefr_level ?? null,
        q: query.q ? query.q : null,
      },
      query.limit + 1,
      after?.created_at ?? null,
      after?.id ?? null,
    );
    const page = this.pagination.page(
      rows.map((row) => ({ ...row, created_at: row.updated_at })),
      query.limit,
      scope,
    );
    return {
      next_cursor: page.next_cursor,
      items: page.items.map((item, idx) => {
        const original = rows[idx] ?? item;
        return this.toOutput(actor, original);
      }),
    };
  }

  async get(actor: Actor, id: string): Promise<TeachingResourceOutput> {
    this.requireReadAccess(actor);
    const row = required(await this.repo.find(this.db, id));
    if (!this.canReadRow(actor, row)) throw new AppError(404, 'NOT_FOUND');
    return this.toOutput(actor, row);
  }

  async create(actor: Actor, input: TeachingResourceInput): Promise<TeachingResourceOutput> {
    this.requireWriteAccess(actor);
    const now = this.clock.now();
    return this.db.transaction(async (tx) => {
      const row = await this.repo.create(
        tx,
        {
          owner_id: actor.id,
          visibility: input.visibility,
          kind: input.kind,
          title: input.title,
          skill: input.skill ?? null,
          cefr_level: input.cefr_level ?? null,
          content_json: input.content_json,
        },
        now,
      );
      await appendAudit(tx, actor, 'teaching_resource.created', 'teaching_resource', row.id, {
        kind: row.kind,
        visibility: row.visibility,
      });
      return this.toOutput(actor, row);
    });
  }

  async update(
    actor: Actor,
    id: string,
    input: TeachingResourceEditInput,
  ): Promise<TeachingResourceOutput> {
    this.requireWriteAccess(actor);
    const now = this.clock.now();
    return this.db.transaction(async (tx) => {
      const row = required(await this.repo.find(tx, id, true));
      if (!this.canEditRow(actor, row)) throw new AppError(404, 'NOT_FOUND');
      checkVersion(row.version, input.version);
      const updated = await this.repo.update(
        tx,
        id,
        {
          visibility: input.visibility ?? row.visibility,
          kind: input.kind ?? row.kind,
          title: input.title ?? row.title,
          skill: input.skill !== undefined ? input.skill : row.skill,
          cefr_level: input.cefr_level !== undefined ? input.cefr_level : row.cefr_level,
          content_json: input.content_json ?? row.content_json,
        },
        now,
      );
      await appendAudit(tx, actor, 'teaching_resource.updated', 'teaching_resource', id, {
        previous_version: row.version,
        version: updated.version,
      });
      return this.toOutput(actor, updated);
    });
  }

  async remove(actor: Actor, id: string): Promise<void> {
    this.requireWriteAccess(actor);
    const now = this.clock.now();
    await this.db.transaction(async (tx) => {
      const row = required(await this.repo.find(tx, id, true));
      if (!this.canEditRow(actor, row)) throw new AppError(404, 'NOT_FOUND');
      const deleted = await this.repo.softDelete(tx, id, now);
      if (!deleted) throw new AppError(404, 'NOT_FOUND');
      await appendAudit(tx, actor, 'teaching_resource.deleted', 'teaching_resource', id, {
        previous_version: row.version,
        version: row.version + 1,
      });
    });
  }

  async cloneToAssignment(actor: Actor, templateId: string, input: CloneTemplateInput) {
    requireRole(actor, 'teacher');
    const template = required(await this.repo.find(this.db, templateId));
    if (!this.canReadRow(actor, template)) throw new AppError(404, 'NOT_FOUND');

    const rawInstructions = template.content_json.instructions;
    const rawDescription = template.content_json.description;
    const templateInstructions =
      typeof rawInstructions === 'string' && rawInstructions.trim().length > 0
        ? rawInstructions.trim().slice(0, 10000)
        : typeof rawDescription === 'string' && rawDescription.trim().length > 0
          ? rawDescription.trim().slice(0, 10000)
          : template.title;

    const title = input.title ?? template.title;
    const instructions = input.instructions ?? templateInstructions;
    const focusSkill =
      input.focus_skill !== undefined ? input.focus_skill : (template.skill ?? undefined);

    return this.assignments.create(
      actor,
      {
        enrollment_id: input.enrollment_id,
        ...(input.lesson_id !== undefined && { lesson_id: input.lesson_id }),
        ...(focusSkill !== undefined && { focus_skill: focusSkill }),
        title,
        instructions,
        due_at: input.due_at,
      },
      { templateId: template.id },
    );
  }
}
