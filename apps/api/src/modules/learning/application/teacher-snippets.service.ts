import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { requireRole } from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { appendAudit } from '../../audit/audit.public';
import type { Skill } from '../domain/learning-policy';
import {
  feedbackSnippetListOutput,
  feedbackSnippetOutput,
} from '../presentation/teacher-dashboard.contract';
import type {
  FeedbackSnippet,
  FeedbackSnippetCreateInput,
  FeedbackSnippetList,
  FeedbackSnippetPatchInput,
} from '../presentation/teacher-dashboard.contract';
import { verifyActiveTeacher } from './teacher-dashboard.service';

const MAX_SNIPPETS_PER_TEACHER = 50;

const TS = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${alias}`;

const SNIPPET_COLUMNS = `id, teacher_id, title, body, skill, category, version, ${TS('created_at', 'created_at')}, ${TS('updated_at', 'updated_at')}`;

@Injectable()
export class TeacherSnippetsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async list(actor: Actor): Promise<FeedbackSnippetList> {
    requireRole(actor, 'teacher');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await verifyActiveTeacher(tx, actor.id);

      const rows = (
        await tx.query<FeedbackSnippet>(
          `SELECT ${SNIPPET_COLUMNS}
           FROM teacher_feedback_snippets
           WHERE teacher_id = $1
           ORDER BY updated_at DESC, id DESC`,
          [actor.id],
        )
      ).rows;

      return feedbackSnippetListOutput.parse({ items: rows });
    });
  }

  async create(actor: Actor, input: FeedbackSnippetCreateInput): Promise<FeedbackSnippet> {
    requireRole(actor, 'teacher');
    return this.db.transaction(async (tx) => {
      await verifyActiveTeacher(tx, actor.id);
      await tx.query('SELECT user_id FROM teacher_profiles WHERE user_id = $1 FOR UPDATE', [
        actor.id,
      ]);

      const countRow = (
        await tx.query<{ count: number }>(
          'SELECT COUNT(*)::int AS count FROM teacher_feedback_snippets WHERE teacher_id = $1',
          [actor.id],
        )
      ).rows[0];
      if ((countRow?.count ?? 0) >= MAX_SNIPPETS_PER_TEACHER) {
        throw new AppError(409, 'SNIPPET_LIMIT_REACHED');
      }

      const snippetId = randomUUID();
      const now = this.clock.now();
      const created = (
        await tx.query<FeedbackSnippet>(
          `INSERT INTO teacher_feedback_snippets
             (id, teacher_id, title, body, skill, category, version, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $7)
           RETURNING ${SNIPPET_COLUMNS}`,
          [
            snippetId,
            actor.id,
            input.title,
            input.body,
            input.skill ?? null,
            input.category ?? null,
            now,
          ],
        )
      ).rows[0];

      const parsed = feedbackSnippetOutput.parse(required(created));
      await appendAudit(tx, actor, 'teacher_snippet.created', 'teacher_snippet', snippetId, {
        version: 1,
      });
      return parsed;
    });
  }

  async patch(
    actor: Actor,
    snippetId: string,
    input: FeedbackSnippetPatchInput,
  ): Promise<FeedbackSnippet> {
    requireRole(actor, 'teacher');
    return this.db.transaction(async (tx) => {
      await verifyActiveTeacher(tx, actor.id);

      const row = (
        await tx.query<{
          id: string;
          teacher_id: string;
          title: string;
          body: string;
          skill: Skill | null;
          category: string | null;
          version: number;
        }>(
          `SELECT id, teacher_id, title, body, skill, category, version
           FROM teacher_feedback_snippets
           WHERE id = $1
           FOR UPDATE`,
          [snippetId],
        )
      ).rows[0];

      if (!row || row.teacher_id !== actor.id) throw new AppError(404, 'NOT_FOUND');
      checkVersion(row.version, input.version);

      const nextTitle = input.title !== undefined ? input.title : row.title;
      const nextBody = input.body !== undefined ? input.body : row.body;
      const nextSkill = input.skill !== undefined ? input.skill : row.skill;
      const nextCategory = input.category !== undefined ? input.category : row.category;
      const now = this.clock.now();

      const updated = (
        await tx.query<FeedbackSnippet>(
          `UPDATE teacher_feedback_snippets
           SET title = $2,
               body = $3,
               skill = $4,
               category = $5,
               version = version + 1,
               updated_at = $6
           WHERE id = $1
           RETURNING ${SNIPPET_COLUMNS}`,
          [snippetId, nextTitle, nextBody, nextSkill, nextCategory, now],
        )
      ).rows[0];

      const parsed = feedbackSnippetOutput.parse(required(updated));
      await appendAudit(tx, actor, 'teacher_snippet.updated', 'teacher_snippet', snippetId, {
        previous_version: row.version,
        version: parsed.version,
      });
      return parsed;
    });
  }

  async remove(actor: Actor, snippetId: string, expectedVersion: number): Promise<void> {
    requireRole(actor, 'teacher');
    return this.db.transaction(async (tx) => {
      await verifyActiveTeacher(tx, actor.id);

      const row = (
        await tx.query<{ id: string; teacher_id: string; version: number }>(
          `SELECT id, teacher_id, version
           FROM teacher_feedback_snippets
           WHERE id = $1
           FOR UPDATE`,
          [snippetId],
        )
      ).rows[0];

      if (!row || row.teacher_id !== actor.id) throw new AppError(404, 'NOT_FOUND');
      checkVersion(row.version, expectedVersion);

      await tx.query('DELETE FROM teacher_feedback_snippets WHERE id = $1', [snippetId]);
      await appendAudit(tx, actor, 'teacher_snippet.deleted', 'teacher_snippet', snippetId, {
        version: row.version,
      });
    });
  }
}
