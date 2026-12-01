import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { requireRole } from '../../../shared/authorization/actor';
import type { Actor } from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
import { Pagination } from '../../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { Idempotency } from '../../../shared/idempotency/idempotency';
import { enrollmentFor } from '../../academics/academics.public';
import { appendAudit } from '../../audit/audit.public';
import { lessonFor } from '../../scheduling/scheduling.public';
import { AssignmentsRepository } from '../infrastructure/assignments.repository';
import { GoalEvidenceRepository } from '../infrastructure/goal-evidence.repository';
import type { ActivityKind, Goal } from '../infrastructure/goal-evidence.repository';
import { TeachingContextRepository } from '../infrastructure/teaching-context.repository';
import type { EvidenceInput, GoalLinksInput } from '../presentation/goal-evidence.contract';
import { AssignmentContentStore } from './assignment-content.store';

@Injectable()
export class GoalEvidenceService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(GoalEvidenceRepository) private readonly repo: GoalEvidenceRepository,
    @Inject(AssignmentsRepository) private readonly assignments: AssignmentsRepository,
    @Inject(TeachingContextRepository) private readonly context: TeachingContextRepository,
    @Optional()
    @Inject(AssignmentContentStore)
    private readonly contentStore?: AssignmentContentStore,
  ) {}
  private async mentor(sql: SqlClient, actor: Actor, enrollmentId: string) {
    return (
      actor.roles.includes('teacher') &&
      (
        await sql.query(
          'SELECT id FROM enrollments WHERE id=$1 AND mentor_id=$2 AND student_id<>$2',
          [enrollmentId, actor.id],
        )
      ).rowCount === 1
    );
  }
  private async canReadContext(sql: SqlClient, actor: Actor, enrollmentId: string) {
    try {
      await enrollmentFor(sql, actor, enrollmentId);
      return true;
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'NOT_FOUND') throw error;
      return (
        actor.roles.includes('teacher') &&
        Boolean(await this.context.authorizedProfile(sql, enrollmentId, actor.id, false))
      );
    }
  }
  private async activity(
    sql: SqlClient,
    actor: Actor,
    kind: ActivityKind,
    id: string,
    write = false,
  ) {
    if (write) requireRole(actor, 'teacher');
    if (kind === 'lesson') {
      const prior = await lessonFor(sql, actor, id);
      if (write) {
        const enr = required(
          (
            await sql.query<{ status: string }>(
              'SELECT status FROM enrollments WHERE id=$1 FOR UPDATE',
              [prior.enrollment_id],
            )
          ).rows[0],
        );
        const lesson = await lessonFor(sql, actor, id, 'teach', true);
        if (enr.status === 'closed' || lesson.status === 'cancelled')
          throw new AppError(409, 'INVALID_STATE');
        return {
          ...lesson,
          can_edit:
            actor.roles.includes('teacher') &&
            lesson.teacher_id === actor.id &&
            lesson.student_id !== actor.id,
        };
      }
      return {
        ...prior,
        can_edit:
          actor.roles.includes('teacher') &&
          prior.teacher_id === actor.id &&
          prior.student_id !== actor.id &&
          prior.status !== 'cancelled',
      };
    }
    const prior = required(await this.assignments.find(sql, id));
    const owns = actor.roles.includes('teacher') && prior.teacher_id === actor.id;
    if (!owns) await enrollmentFor(sql, actor, prior.enrollment_id, write ? 'mentor' : 'read');
    if (write) {
      const enr = required(
        (
          await sql.query<{ status: string; student_id: string }>(
            'SELECT status,student_id FROM enrollments WHERE id=$1 FOR UPDATE',
            [prior.enrollment_id],
          )
        ).rows[0],
      );
      if (owns && enr.student_id === actor.id) throw new AppError(404, 'NOT_FOUND');
      // Recheck mentor authority after taking the handover lock.
      if (!owns) await enrollmentFor(sql, actor, prior.enrollment_id, 'mentor');
      if (enr.status === 'closed') throw new AppError(409, 'INVALID_STATE');
    }
    const assignment = write ? required(await this.assignments.find(sql, id, true)) : prior;
    return {
      ...assignment,
      can_edit: owns || (await this.mentor(sql, actor, prior.enrollment_id)),
    };
  }
  private async linksProjection(sql: SqlClient, actor: Actor, kind: ActivityKind, id: string) {
    const activity = await this.activity(sql, actor, kind, id);
    const links = await this.repo.linked(sql, kind, id);
    const evidence = await this.repo.activityEvidence(sql, kind, id);
    const submission = kind === 'assignment' ? await this.assignments.submission(sql, id) : null;
    const sourceKind = kind === 'lesson' ? 'lesson' : 'submission';
    const sourceId = kind === 'lesson' ? id : submission?.id;
    const source = sourceId ? await this.repo.source(sql, sourceKind, sourceId, 'speaking') : null;
    return {
      version: activity.version,
      can_edit: activity.can_edit,
      source:
        activity.can_edit && source?.ready && source.version
          ? {
              source_kind: sourceKind,
              source_id: source.id,
              source_version: source.version,
              submission_attempt_no: source.attempt_no ?? null,
              title: source.title,
              source_excerpt: source.excerpt,
              source_score: source.score,
            }
          : null,
      items: links.map((item) => ({
        ...item,
        evidence: evidence.find((row) => row.item_id === item.id) ?? null,
        can_record: Boolean(
          activity.can_edit &&
          source?.ready &&
          (!evidence.some((row) => row.item_id === item.id) ||
            (sourceKind === 'submission' &&
              !evidence.some(
                (row) => row.item_id === item.id && row.source_version === source.version,
              ))),
        ),
      })),
      available_items:
        activity.can_edit || (await this.canReadContext(sql, actor, activity.enrollment_id))
          ? await this.repo.currentGoals(sql, activity.enrollment_id)
          : [],
    };
  }
  getLinks(actor: Actor, kind: ActivityKind, id: string) {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      return this.linksProjection(tx, actor, kind, id);
    });
  }
  putLinks(actor: Actor, kind: ActivityKind, id: string, input: GoalLinksInput) {
    return this.db.transaction(async (tx) => {
      const activity = await this.activity(tx, actor, kind, id, true);
      checkVersion(activity.version, input.version);
      const linked = await this.repo.linked(tx, kind, id);
      const current = await this.repo.currentGoals(tx, activity.enrollment_id);
      const allowed = new Set([...linked, ...current].map((item) => item.id));
      for (const itemId of input.item_ids)
        if (!allowed.has(itemId)) {
          const goal = await this.repo.goal(tx, itemId);
          if (goal?.enrollment_id === activity.enrollment_id && goal.published_at)
            throw new AppError(409, 'GOAL_NOT_CURRENT');
          throw new AppError(404, 'NOT_FOUND');
        }
      const evidence = await this.repo.activityEvidence(tx, kind, id);
      if (evidence.some((row) => !input.item_ids.includes(row.item_id)))
        throw new AppError(409, 'GOAL_HAS_EVIDENCE');
      await this.repo.replaceLinks(tx, kind, id, input.item_ids);
      await appendAudit(tx, actor, 'learning_goal.links_updated', kind, id, {
        previous_version: activity.version,
        version: activity.version + 1,
      });
      return this.linksProjection(tx, actor, kind, id);
    });
  }
  async list(actor: Actor, itemId: string, limit: number, cursor?: string) {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const goal = required(await this.repo.goal(tx, itemId));
      if (!goal.published_at || !(await this.canReadContext(tx, actor, goal.enrollment_id)))
        throw new AppError(404, 'NOT_FOUND');
      const scope = `goal-evidence:${actor.id}:${itemId}`;
      const before = this.pages.read(cursor, scope);
      const lineage = await this.repo.lineage(tx, itemId);
      const mentor = await this.mentor(tx, actor, goal.enrollment_id);
      return {
        ...this.pages.page(await this.repo.list(tx, itemId, limit + 1, before), limit, scope),
        lineage: lineage.slice(0, 100),
        lineage_truncated: lineage.length > 100,
        source_options: actor.roles.includes('teacher')
          ? await this.repo.options(tx, goal, actor.id, mentor)
          : [],
      };
    });
  }
  private async authorizeSource(sql: SqlClient, actor: Actor, goal: Goal, input: EvidenceInput) {
    requireRole(actor, 'teacher');
    const prior = required(
      await this.repo.source(sql, input.source_kind, input.source_id, goal.skill),
    );
    if (!goal.published_at || prior.enrollment_id !== goal.enrollment_id)
      throw new AppError(404, 'NOT_FOUND');
    const enr = required(
      (
        await sql.query<{ status: string; student_id: string }>(
          'SELECT status,student_id FROM enrollments WHERE id=$1 FOR UPDATE',
          [goal.enrollment_id],
        )
      ).rows[0],
    );
    const mentor = await this.mentor(sql, actor, goal.enrollment_id);
    if (
      enr.student_id === actor.id ||
      (!mentor && (input.source_kind === 'assessment' || prior.owner_id !== actor.id))
    )
      throw new AppError(404, 'NOT_FOUND');
    if (enr.status === 'closed') throw new AppError(409, 'INVALID_STATE');
    const source = required(
      await this.repo.source(sql, input.source_kind, input.source_id, goal.skill, true),
    );
    if (input.source_kind !== 'assessment') {
      const kind = input.source_kind === 'lesson' ? 'lesson' : 'assignment';
      const id =
        kind === 'lesson'
          ? source.id
          : required(await this.repo.submissionAssignment(sql, source.id));
      if (!(await this.repo.hasLink(sql, kind, id, goal.id))) throw new AppError(404, 'NOT_FOUND');
    }
    return source;
  }
  record(actor: Actor, itemId: string, input: EvidenceInput, key: unknown) {
    return this.idem.execute(
      actor,
      `POST /learning-plan-items/${itemId}/evidence`,
      key,
      input,
      async (tx) => {
        const goal = required(await this.repo.goal(tx, itemId));
        const source = await this.authorizeSource(tx, actor, goal, input);
        if (!source.ready || !source.version) throw new AppError(409, 'EVIDENCE_SOURCE_NOT_READY');
        checkVersion(source.version, input.source_version);
        if (
          input.source_kind === 'submission' &&
          this.contentStore?.isActive &&
          (source.content_r2_key || source.feedback_r2_key)
        ) {
          const [answer, feedback] = await Promise.all([
            this.contentStore.readTextOrFallback(source.answer_text ?? '', source.content_r2_key),
            this.contentStore.readTextOrFallback(source.feedback ?? '', source.feedback_r2_key),
          ]);
          source.excerpt = `${answer.slice(0, 3000)}\n${feedback.slice(0, 1900)}`;
        }
        const id = randomUUID();
        if (
          !(await this.repo.insert(
            tx,
            id,
            itemId,
            input.source_kind,
            source,
            input.attainment,
            input.comment,
            actor.id,
            this.clock.now(),
          ))
        )
          throw new AppError(409, 'EVIDENCE_ALREADY_RECORDED');
        await appendAudit(
          tx,
          actor,
          'learning_goal.evidence_recorded',
          'learning_plan',
          goal.plan_id,
          { item_id: itemId },
        );
        return { status: 201, body: required(await this.repo.find(tx, id)) };
      },
      async (tx) => {
        const goal = required(await this.repo.goal(tx, itemId));
        await this.authorizeSource(tx, actor, goal, input);
      },
    );
  }
}
