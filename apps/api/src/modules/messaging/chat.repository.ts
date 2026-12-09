import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { Database, type SqlClient } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { AppError } from '../../shared/errors/app-error';

export interface ChatThreadRow {
  id: string;
  enrollment_id: string;
  student_id: string;
  teacher_id: string;
  student_name: string;
  teacher_name: string;
  course_title: string;
  last_message_at: string | null;
  last_message_body: string | null;
  last_message_sender_id: string | null;
  unread_count: number;
  created_at: string;
}

export interface ChatMessageRow {
  id: string;
  thread_id: string;
  sender_id: string;
  sender_name: string;
  body: string;
  attachment_id: string | null;
  read_at: string | null;
  created_at: string;
}

export interface ThreadAuthRow {
  id: string;
  enrollment_id: string;
  student_id: string;
  teacher_id: string;
  enrollment_status: 'active' | 'paused' | 'closed';
  last_student_email_notified_at: Date | null;
  last_teacher_email_notified_at: Date | null;
}

interface ChatThreadQueryRow extends ChatThreadRow {
  activity_at: string;
}

const ISO_UTC = (col: string) =>
  `to_char(${col} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

const NULLABLE_ISO_UTC = (col: string) =>
  `CASE WHEN ${col} IS NULL THEN NULL ELSE ${ISO_UTC(col)} END`;

const THREAD_PARTICIPATION_EXISTS = `
  (
    EXISTS (
      SELECT 1 FROM enrollments e
      WHERE e.id = t.enrollment_id
        AND e.student_id = t.student_id
        AND e.mentor_id = t.teacher_id
    )
    OR EXISTS (
      SELECT 1 FROM lesson_details ld
      WHERE ld.enrollment_id = t.enrollment_id
        AND ld.student_id = t.student_id
        AND ld.teacher_id = t.teacher_id
        AND ld.status IN ('scheduled', 'completed')
    )
  )
`;

@Injectable()
export class ChatRepository {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pages: Pagination,
  ) {}

  async ensureEligibleThreads(tx: SqlClient, actor: Actor, now: Date): Promise<void> {
    const isStudent = actor.roles.includes('student');
    const isTeacher = actor.roles.includes('teacher');
    if (!isStudent && !isTeacher) return;

    await tx.query(
      `WITH eligible AS (
         SELECT e.id AS enrollment_id, e.student_id, e.mentor_id AS teacher_id
         FROM enrollments e
         WHERE e.status IN ('active', 'paused')
           AND e.student_id <> e.mentor_id
           AND (($2::boolean AND e.student_id = $1) OR ($3::boolean AND e.mentor_id = $1))
         UNION
         SELECT ld.enrollment_id, ld.student_id, ld.teacher_id
         FROM lesson_details ld
         JOIN enrollments e ON e.id = ld.enrollment_id
         WHERE e.status IN ('active', 'paused')
           AND ld.status IN ('scheduled', 'completed')
           AND ld.student_id <> ld.teacher_id
           AND (($2::boolean AND ld.student_id = $1) OR ($3::boolean AND ld.teacher_id = $1))
       )
       INSERT INTO chat_threads (id, enrollment_id, student_id, teacher_id, created_at)
       SELECT gen_random_uuid(), el.enrollment_id, el.student_id, el.teacher_id, $4
       FROM eligible el
       ON CONFLICT (enrollment_id, teacher_id) DO NOTHING`,
      [actor.id, isStudent, isTeacher, now],
    );
  }

  async listThreads(
    sql: SqlClient,
    actor: Actor,
    input: { limit: number; cursor?: string | undefined },
  ) {
    const isStudent = actor.roles.includes('student');
    const isTeacher = actor.roles.includes('teacher');
    const scope = `chat-threads:${actor.id}:${isStudent ? 's' : ''}${isTeacher ? 't' : ''}`;
    const cursor = this.pages.read(input.cursor, scope);

    const rows = (
      await sql.query<ChatThreadQueryRow>(
        `SELECT
           t.id,
           t.enrollment_id,
           t.student_id,
           t.teacher_id,
           su.display_name AS student_name,
           tu.display_name AS teacher_name,
           e.course_title_snapshot AS course_title,
           ${NULLABLE_ISO_UTC('t.last_message_at')} AS last_message_at,
           lm.body AS last_message_body,
           lm.sender_id AS last_message_sender_id,
           (
             SELECT COUNT(*)::int
             FROM chat_messages cm
             WHERE cm.thread_id = t.id
               AND cm.sender_id <> $1
               AND cm.read_at IS NULL
           ) AS unread_count,
           ${ISO_UTC('t.created_at')} AS created_at,
           ${ISO_UTC('COALESCE(t.last_message_at, t.created_at)')} AS activity_at
         FROM chat_threads t
         JOIN enrollments e ON e.id = t.enrollment_id
         JOIN users su ON su.id = t.student_id
         JOIN users tu ON tu.id = t.teacher_id
         LEFT JOIN LATERAL (
           SELECT m.body, m.sender_id
           FROM chat_messages m
           WHERE m.thread_id = t.id
           ORDER BY m.created_at DESC, m.id DESC
           LIMIT 1
         ) lm ON TRUE
         WHERE (($2::boolean AND t.student_id = $1) OR ($3::boolean AND t.teacher_id = $1))
           AND ${THREAD_PARTICIPATION_EXISTS}
           AND (
             $4::timestamptz IS NULL
             OR (COALESCE(t.last_message_at, t.created_at), t.id) < ($4::timestamptz, $5::uuid)
           )
         ORDER BY COALESCE(t.last_message_at, t.created_at) DESC, t.id DESC
         LIMIT $6`,
        [
          actor.id,
          isStudent,
          isTeacher,
          cursor?.created_at ?? null,
          cursor?.id ?? null,
          input.limit + 1,
        ],
      )
    ).rows;

    const paged = this.pages.page(
      rows.map((row) => ({ ...row, created_at: row.activity_at })),
      input.limit,
      scope,
    );
    return {
      next_cursor: paged.next_cursor,
      items: paged.items.map((item, index): ChatThreadRow => {
        const original = rows[index];
        return {
          id: item.id,
          enrollment_id: item.enrollment_id,
          student_id: item.student_id,
          teacher_id: item.teacher_id,
          student_name: item.student_name,
          teacher_name: item.teacher_name,
          course_title: item.course_title,
          last_message_at: item.last_message_at,
          last_message_body: item.last_message_body,
          last_message_sender_id: item.last_message_sender_id,
          unread_count: item.unread_count,
          created_at: original ? original.created_at : item.created_at,
        };
      }),
    };
  }

  async countUnread(
    sql: SqlClient,
    actor: Actor,
  ): Promise<{ unread_chat_count: number; unread_threads_count: number }> {
    const isStudent = actor.roles.includes('student');
    const isTeacher = actor.roles.includes('teacher');
    if (!isStudent && !isTeacher) {
      return { unread_chat_count: 0, unread_threads_count: 0 };
    }
    const row = (
      await sql.query<{ unread_chat_count: number; unread_threads_count: number }>(
        `SELECT
           COUNT(cm.id)::int AS unread_chat_count,
           COUNT(DISTINCT cm.thread_id)::int AS unread_threads_count
         FROM chat_threads t
         JOIN chat_messages cm
           ON cm.thread_id = t.id
          AND cm.sender_id <> $1
          AND cm.read_at IS NULL
         WHERE (($2::boolean AND t.student_id = $1) OR ($3::boolean AND t.teacher_id = $1))
           AND ${THREAD_PARTICIPATION_EXISTS}`,
        [actor.id, isStudent, isTeacher],
      )
    ).rows[0];
    return {
      unread_chat_count: row?.unread_chat_count ?? 0,
      unread_threads_count: row?.unread_threads_count ?? 0,
    };
  }

  async requireAuthorizedThread(
    sql: SqlClient,
    actor: Actor,
    threadId: string,
    lock = false,
  ): Promise<ThreadAuthRow> {
    const isStudent = actor.roles.includes('student');
    const isTeacher = actor.roles.includes('teacher');
    const row = (
      await sql.query<ThreadAuthRow>(
        `SELECT
           t.id,
           t.enrollment_id,
           t.student_id,
           t.teacher_id,
           e.status AS enrollment_status,
           t.last_student_email_notified_at,
           t.last_teacher_email_notified_at
         FROM chat_threads t
         JOIN enrollments e ON e.id = t.enrollment_id
         WHERE t.id = $1
           AND (($3::boolean AND t.student_id = $2) OR ($4::boolean AND t.teacher_id = $2))
           AND ${THREAD_PARTICIPATION_EXISTS}
         ${lock ? 'FOR UPDATE OF t' : ''}`,
        [threadId, actor.id, isStudent, isTeacher],
      )
    ).rows[0];
    if (!row) throw new AppError(404, 'NOT_FOUND');
    return row;
  }

  async verifyAttachmentForEnrollment(
    sql: SqlClient,
    attachmentId: string,
    enrollmentId: string,
  ): Promise<boolean> {
    const res = await sql.query(
      `SELECT 1
       FROM learning_attachments
       WHERE id = $1
         AND enrollment_id = $2
         AND deleted_at IS NULL
       LIMIT 1`,
      [attachmentId, enrollmentId],
    );
    return (res.rowCount ?? 0) === 1;
  }

  async markEmailNotified(
    tx: SqlClient,
    threadId: string,
    recipientRole: 'student' | 'teacher',
    now: Date,
  ): Promise<void> {
    const column =
      recipientRole === 'student'
        ? 'last_student_email_notified_at'
        : 'last_teacher_email_notified_at';
    await tx.query(`UPDATE chat_threads SET ${column} = $2 WHERE id = $1`, [threadId, now]);
  }

  async listMessages(
    actor: Actor,
    threadId: string,
    input: { limit: number; cursor?: string | undefined },
  ) {
    await this.requireAuthorizedThread(this.db, actor, threadId, false);
    const scope = `chat-messages:${threadId}`;
    const cursor = this.pages.read(input.cursor, scope);

    const rows = (
      await this.db.query<ChatMessageRow>(
        `SELECT
           m.id,
           m.thread_id,
           m.sender_id,
           u.display_name AS sender_name,
           m.body,
           m.attachment_id,
           ${NULLABLE_ISO_UTC('m.read_at')} AS read_at,
           ${ISO_UTC('m.created_at')} AS created_at
         FROM chat_messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.thread_id = $1
           AND ($2::timestamptz IS NULL OR (m.created_at, m.id) < ($2::timestamptz, $3::uuid))
         ORDER BY m.created_at DESC, m.id DESC
         LIMIT $4`,
        [threadId, cursor?.created_at ?? null, cursor?.id ?? null, input.limit + 1],
      )
    ).rows;

    return this.pages.page(rows, input.limit, scope);
  }

  async insertMessage(
    tx: SqlClient,
    input: {
      threadId: string;
      senderId: string;
      body: string;
      attachmentId?: string | undefined;
      now: Date;
    },
  ): Promise<ChatMessageRow> {
    const id = randomUUID();
    await tx.query(
      `INSERT INTO chat_messages (id, thread_id, sender_id, body, attachment_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, input.threadId, input.senderId, input.body, input.attachmentId ?? null, input.now],
    );
    await tx.query(`UPDATE chat_threads SET last_message_at = $2 WHERE id = $1`, [
      input.threadId,
      input.now,
    ]);
    const row = (
      await tx.query<ChatMessageRow>(
        `SELECT
           m.id,
           m.thread_id,
           m.sender_id,
           u.display_name AS sender_name,
           m.body,
           m.attachment_id,
           ${NULLABLE_ISO_UTC('m.read_at')} AS read_at,
           ${ISO_UTC('m.created_at')} AS created_at
         FROM chat_messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.id = $1`,
        [id],
      )
    ).rows[0];
    if (!row) throw new Error('Failed to load inserted chat message');
    return row;
  }

  async markThreadRead(
    tx: SqlClient,
    threadId: string,
    readerId: string,
    now: Date,
  ): Promise<number> {
    const result = await tx.query(
      `UPDATE chat_messages
       SET read_at = $3
       WHERE thread_id = $1
         AND sender_id <> $2
         AND read_at IS NULL`,
      [threadId, readerId, now],
    );
    return result.rowCount ?? 0;
  }
}
