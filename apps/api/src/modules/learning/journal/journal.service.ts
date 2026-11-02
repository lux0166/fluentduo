import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../../shared/authorization/actor';
import { requireRole } from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
import { Pagination } from '../../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { Idempotency } from '../../../shared/idempotency/idempotency';
import { isCurrentMentor, lockAuthorizedEnrollment } from '../../academics/academics.public';
import { appendAudit } from '../../audit/audit.public';
import { lessonFor } from '../../scheduling/scheduling.public';
import type { Lesson } from '../../scheduling/scheduling.public';
import { JournalRepository } from './journal.repository';
import type { Agenda, FollowUp } from './journal.repository';
import { JournalSourcesRepository } from './journal-sources.repository';
import { MAX_LESSON_FOLLOW_UPS } from './journal.contract';
import type {
  AgendaInput,
  FollowUpInput,
  JournalRevisionQuery,
  JournalSource,
  PreparationInput,
  SourceQuery,
  followUpCancellationInput,
  followUpCompletionInput,
} from './journal.contract';

@Injectable()
export class JournalService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(JournalRepository) private readonly repo: JournalRepository,
    @Inject(JournalSourcesRepository) private readonly sourceRepo: JournalSourcesRepository,
  ) {}
  private async lock(
    sql: SqlClient,
    actor: Actor,
    id: string,
    permission: 'read' | 'teach' = 'read',
  ) {
    const ref = await lessonFor(sql, actor, id, permission);
    await lockAuthorizedEnrollment(sql, ref.enrollment_id);
    return lessonFor(sql, actor, id, permission, true);
  }
  private windowOpen(lesson: Lesson, now: Date) {
    return lesson.status === 'scheduled' && now.getTime() < new Date(lesson.starts_at).getTime();
  }
  private assertOpen(lesson: Lesson, now: Date) {
    if (!this.windowOpen(lesson, now)) throw new AppError(409, 'JOURNAL_CLOSED');
  }
  private student(actor: Actor, lesson: Lesson) {
    if (!actor.roles.includes('student') || actor.id !== lesson.student_id)
      throw new AppError(404, 'NOT_FOUND');
  }
  private assignee(actor: Actor, lesson: Lesson, action: FollowUp) {
    const id = action.owner_role === 'student' ? lesson.student_id : lesson.teacher_id;
    return actor.id === id && actor.roles.includes(action.owner_role);
  }
  private presentAction(row: FollowUp, actor: Actor, lesson: Lesson, now: Date) {
    return {
      ...row,
      assignee_id: row.owner_role === 'student' ? lesson.student_id : lesson.teacher_id,
      overdue: row.status === 'open' && new Date(row.due_at).getTime() < now.getTime(),
      can_complete: row.status === 'open' && this.assignee(actor, lesson, row),
      can_cancel:
        row.status === 'open' && actor.roles.includes('teacher') && actor.id === lesson.teacher_id,
    };
  }
  private async presentAgenda(sql: SqlClient, row: Agenda) {
    const sources = await this.repo.sources(sql, row.lesson_id, [row.version]);
    return {
      ...row,
      sources: sources.map(({ kind, id, version, label, is_current }) => ({
        kind,
        id,
        version,
        label,
        is_current,
      })),
    };
  }
  get(actor: Actor, id: string) {
    return this.db.transaction(async (tx) => {
      const lesson = await this.lock(tx, actor, id);
      const preparation = await this.repo.preparation(tx, id);
      const agenda = await this.repo.agenda(tx, id);
      const actions = await this.repo.actions(tx, id);
      const preparationUsed = agenda?.preparation_version
        ? agenda.preparation_version === preparation?.version
          ? preparation
          : await this.repo.preparation(tx, id, agenda.preparation_version)
        : null;
      const now = this.clock.now();
      const teacher = actor.roles.includes('teacher') && actor.id === lesson.teacher_id;
      return {
        lesson_id: id,
        preparation,
        agenda: agenda ? await this.presentAgenda(tx, agenda) : null,
        preparation_used: preparationUsed,
        preparation_changed:
          agenda !== null && (agenda.preparation_version ?? 0) !== (preparation?.version ?? 0),
        follow_up_actions: actions.map((row) => this.presentAction(row, actor, lesson, now)),
        can_prepare:
          actor.roles.includes('student') &&
          actor.id === lesson.student_id &&
          this.windowOpen(lesson, now),
        can_set_agenda: teacher && this.windowOpen(lesson, now),
        can_create_follow_up:
          teacher && lesson.status === 'completed' && actions.length < MAX_LESSON_FOLLOW_UPS,
        can_link_learning_sources:
          teacher && (await isCurrentMentor(tx, actor, lesson.enrollment_id)),
        server_time: now.toISOString(),
      };
    });
  }
  revisions(actor: Actor, id: string, input: JournalRevisionQuery) {
    return this.db.transaction(async (tx) => {
      await this.lock(tx, actor, id);
      const scope = JSON.stringify(['journal-revisions', actor.id, id, input.kind]);
      const rows = await this.repo.revisions(
        tx,
        id,
        input.kind,
        input.limit + 1,
        this.pages.read(input.cursor, scope),
      );
      const sources = await this.repo.sources(
        tx,
        id,
        rows.flatMap((row) => ('focus' in row ? [row.version] : [])),
      );
      const records = rows.map((row) =>
        'focus' in row
          ? {
              ...row,
              kind: 'agenda' as const,
              sources: sources
                .filter((source) => source.agenda_version === row.version)
                .map(({ kind, id, version, label, is_current }) => ({
                  kind,
                  id,
                  version,
                  label,
                  is_current,
                })),
            }
          : { ...row, kind: 'preparation' as const },
      );
      return this.pages.page(records, input.limit, scope);
    });
  }
  candidates(actor: Actor, id: string, input: SourceQuery) {
    requireRole(actor, 'teacher');
    return this.db.transaction(async (tx) => {
      const lesson = await this.lock(tx, actor, id, 'teach');
      const mentor = await isCurrentMentor(tx, actor, lesson.enrollment_id);
      if (!mentor && input.kind !== 'assignment') throw new AppError(404, 'NOT_FOUND');
      const scope = JSON.stringify([
        'agenda-sources',
        actor.id,
        id,
        input.kind,
        input.q ?? null,
        mentor,
      ]);
      return this.pages.page(
        await this.sourceRepo.list(
          tx,
          lesson,
          actor.id,
          mentor,
          input,
          this.pages.read(input.cursor, scope),
        ),
        input.limit,
        scope,
      );
    });
  }
  prepare(actor: Actor, id: string, input: PreparationInput, key: unknown) {
    requireRole(actor, 'student');
    return this.idem.execute(
      actor,
      `PUT /lessons/${id}/preparation`,
      key,
      input,
      async (tx) => {
        const lesson = await this.lock(tx, actor, id);
        this.student(actor, lesson);
        const now = this.clock.now();
        this.assertOpen(lesson, now);
        const prior = await this.repo.preparation(tx, id);
        checkVersion(prior?.version ?? 0, input.version);
        const created = required(await this.repo.createPreparation(tx, id, input, now));
        await appendAudit(tx, actor, 'lesson_preparation.created', 'lesson', id, {
          previous_version: input.version,
          version: created.version,
        });
        return { status: 200, body: created };
      },
      async (tx) => this.student(actor, await this.lock(tx, actor, id)),
    );
  }
  agenda(actor: Actor, id: string, input: AgendaInput, key: unknown) {
    requireRole(actor, 'teacher');
    return this.idem.execute(
      actor,
      `PUT /lessons/${id}/agenda`,
      key,
      input,
      async (tx) => {
        const lesson = await this.lock(tx, actor, id, 'teach');
        const now = this.clock.now();
        this.assertOpen(lesson, now);
        const prior = await this.repo.agenda(tx, id);
        checkVersion(prior?.version ?? 0, input.version);
        const preparation = await this.repo.preparation(tx, id);
        if (input.preparation_version !== (preparation?.version ?? null))
          throw new AppError(409, 'STALE_PREPARATION');
        const mentor = await isCurrentMentor(tx, actor, lesson.enrollment_id);
        if (!mentor && input.sources.some((ref) => ref.kind !== 'assignment'))
          throw new AppError(404, 'NOT_FOUND');
        const sources: JournalSource[] = [];
        for (const ref of [...input.sources].sort((a, b) => a.kind.localeCompare(b.kind)))
          sources.push(await this.sourceRepo.resolve(tx, lesson, actor.id, mentor, ref));
        const writeTime = this.clock.now();
        this.assertOpen(lesson, writeTime);
        const created = required(await this.repo.createAgenda(tx, id, input, sources, writeTime));
        await appendAudit(tx, actor, 'lesson_agenda.created', 'lesson', id, {
          previous_version: input.version,
          version: created.version,
          preparation_version: input.preparation_version,
        });
        return { status: 200, body: { ...created, sources } };
      },
      async (tx) => {
        await this.lock(tx, actor, id, 'teach');
      },
    );
  }
  createAction(actor: Actor, id: string, input: FollowUpInput, key: unknown) {
    requireRole(actor, 'teacher');
    return this.idem.execute(
      actor,
      `POST /lessons/${id}/follow-up-actions`,
      key,
      input,
      async (tx) => {
        const lesson = await this.lock(tx, actor, id, 'teach');
        if (lesson.status !== 'completed') throw new AppError(409, 'INVALID_STATE');
        const now = this.clock.now();
        if (new Date(input.due_at).getTime() <= now.getTime())
          throw new AppError(422, 'INVALID_DEADLINE');
        const actions = await this.repo.actions(tx, id);
        if (actions.length >= MAX_LESSON_FOLLOW_UPS)
          throw new AppError(409, 'FOLLOW_UP_LIMIT_REACHED');
        const created = required(
          await this.repo.createAction(tx, id, actions.length + 1, input, now),
        );
        await appendAudit(tx, actor, 'lesson_follow_up.created', 'lesson', id, {
          action_id: created.id,
          version: created.version,
          owner_role: created.owner_role,
          follow_up_status: 'open',
        });
        return { status: 201, body: this.presentAction(created, actor, lesson, now) };
      },
      async (tx) => {
        await this.lock(tx, actor, id, 'teach');
      },
    );
  }
  completeAction(
    actor: Actor,
    id: string,
    actionId: string,
    input: z.infer<typeof followUpCompletionInput>,
    key: unknown,
  ) {
    requireRole(actor, 'student', 'teacher');
    return this.idem.execute(
      actor,
      `POST /lessons/${id}/follow-up-actions/${actionId}/completions`,
      key,
      input,
      async (tx) => {
        const lesson = await this.lock(tx, actor, id);
        const row = required(await this.repo.action(tx, id, actionId, true));
        if (!this.assignee(actor, lesson, row)) throw new AppError(404, 'NOT_FOUND');
        checkVersion(row.version, input.version);
        if (row.status !== 'open') throw new AppError(409, 'INVALID_STATE');
        const now = this.clock.now();
        const updated = required(
          await this.repo.closeAction(tx, row, 'completed', input.result_text, now),
        );
        await appendAudit(tx, actor, 'lesson_follow_up.completed', 'lesson', id, {
          action_id: row.id,
          previous_version: row.version,
          version: updated.version,
          owner_role: row.owner_role,
          follow_up_status: 'completed',
        });
        return { status: 200, body: this.presentAction(updated, actor, lesson, now) };
      },
      async (tx) => {
        const lesson = await this.lock(tx, actor, id);
        if (!this.assignee(actor, lesson, required(await this.repo.action(tx, id, actionId))))
          throw new AppError(404, 'NOT_FOUND');
      },
    );
  }
  cancelAction(
    actor: Actor,
    id: string,
    actionId: string,
    input: z.infer<typeof followUpCancellationInput>,
    key: unknown,
  ) {
    requireRole(actor, 'teacher');
    return this.idem.execute(
      actor,
      `POST /lessons/${id}/follow-up-actions/${actionId}/cancellations`,
      key,
      input,
      async (tx) => {
        const lesson = await this.lock(tx, actor, id, 'teach');
        const row = required(await this.repo.action(tx, id, actionId, true));
        checkVersion(row.version, input.version);
        if (row.status !== 'open') throw new AppError(409, 'INVALID_STATE');
        const now = this.clock.now();
        const updated = required(
          await this.repo.closeAction(tx, row, 'cancelled', input.reason, now),
        );
        await appendAudit(tx, actor, 'lesson_follow_up.cancelled', 'lesson', id, {
          action_id: row.id,
          previous_version: row.version,
          version: updated.version,
          owner_role: row.owner_role,
          follow_up_status: 'cancelled',
        });
        return { status: 200, body: this.presentAction(updated, actor, lesson, now) };
      },
      async (tx) => {
        await this.lock(tx, actor, id, 'teach');
        required(await this.repo.action(tx, id, actionId));
      },
    );
  }
}
