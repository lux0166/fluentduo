import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import { Database, type SqlClient } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { AppError } from '../../shared/errors/app-error';
import type {
  SUPPORT_CATEGORIES,
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_STATUSES,
  supportTicketQuery,
} from './messaging.dto';

export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];
export type SupportTicketStatus = (typeof SUPPORT_TICKET_STATUSES)[number];
export type SupportTicketPriority = (typeof SUPPORT_TICKET_PRIORITIES)[number];

export interface SupportTicketSummaryRow {
  id: string;
  ticket_code: string;
  requester_id: string;
  requester_name: string;
  requester_role: 'student' | 'teacher';
  category: SupportCategory;
  enrollment_id: string | null;
  lesson_id: string | null;
  subject: string;
  status: SupportTicketStatus;
  priority: SupportTicketPriority;
  assigned_to: string | null;
  assigned_to_name: string | null;
  sla_due_at: string;
  version: number;
  created_at: string;
  updated_at: string;
  message_count: number;
  last_message_at: string | null;
}

export interface SupportTicketMessageRow {
  id: string;
  ticket_id: string;
  author_id: string;
  author_name: string;
  is_internal_note: boolean;
  body: string;
  created_at: string;
}

export interface SupportTicketDetailRow extends SupportTicketSummaryRow {
  messages: SupportTicketMessageRow[];
}

const ISO_UTC = (col: string) =>
  `to_char(${col} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

const NULLABLE_ISO_UTC = (col: string) =>
  `CASE WHEN ${col} IS NULL THEN NULL ELSE ${ISO_UTC(col)} END`;

function ticketSelect(includeInternalNotes: boolean): string {
  const noteFilter = includeInternalNotes ? '' : 'AND m.is_internal_note = FALSE';
  return `
    SELECT
      t.id,
      t.ticket_code,
      t.requester_id,
      ru.display_name AS requester_name,
      t.requester_role,
      t.category,
      t.enrollment_id,
      t.lesson_id,
      t.subject,
      t.status,
      t.priority,
      t.assigned_to,
      au.display_name AS assigned_to_name,
      ${ISO_UTC('t.sla_due_at')} AS sla_due_at,
      t.version,
      ${ISO_UTC('t.created_at')} AS created_at,
      ${ISO_UTC('t.updated_at')} AS updated_at,
      (
        SELECT COUNT(*)::int
        FROM support_ticket_messages m
        WHERE m.ticket_id = t.id ${noteFilter}
      ) AS message_count,
      (
        SELECT ${NULLABLE_ISO_UTC('MAX(m.created_at)')}
        FROM support_ticket_messages m
        WHERE m.ticket_id = t.id ${noteFilter}
      ) AS last_message_at
    FROM support_tickets t
    JOIN users ru ON ru.id = t.requester_id
    LEFT JOIN users au ON au.id = t.assigned_to
  `;
}

@Injectable()
export class TicketsRepository {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pages: Pagination,
  ) {}

  async verifyParticipantLinks(
    sql: SqlClient,
    actor: Actor,
    enrollmentId?: string,
    lessonId?: string,
  ): Promise<void> {
    if (enrollmentId) {
      const enr = await sql.query<{ id: string }>(
        `SELECT e.id
         FROM enrollments e
         WHERE e.id = $1
           AND (
             e.student_id = $2
             OR e.mentor_id = $2
             OR EXISTS (
               SELECT 1 FROM lesson_details ld
               WHERE ld.enrollment_id = e.id AND (ld.student_id = $2 OR ld.teacher_id = $2)
             )
           )`,
        [enrollmentId, actor.id],
      );
      if (enr.rowCount !== 1) throw new AppError(404, 'NOT_FOUND');
    }
    if (lessonId) {
      const les = (
        await sql.query<{ enrollment_id: string }>(
          `SELECT enrollment_id
           FROM lesson_details
           WHERE id = $1 AND (student_id = $2 OR teacher_id = $2)`,
          [lessonId, actor.id],
        )
      ).rows[0];
      if (!les) throw new AppError(404, 'NOT_FOUND');
      if (enrollmentId && les.enrollment_id !== enrollmentId) {
        throw new AppError(422, 'LESSON_ENROLLMENT_MISMATCH');
      }
    }
  }

  async createTicket(
    tx: SqlClient,
    input: {
      id: string;
      ticketCode: string;
      requesterId: string;
      requesterRole: 'student' | 'teacher';
      category: SupportCategory;
      enrollmentId: string | null;
      lessonId: string | null;
      subject: string;
      priority: SupportTicketPriority;
      slaDueAt: Date;
      now: Date;
    },
  ): Promise<void> {
    await tx.query(
      `INSERT INTO support_tickets (
         id, ticket_code, requester_id, requester_role, category,
         enrollment_id, lesson_id, subject, status, priority,
         sla_due_at, version, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'open',$9,$10,1,$11,$11)`,
      [
        input.id,
        input.ticketCode,
        input.requesterId,
        input.requesterRole,
        input.category,
        input.enrollmentId,
        input.lessonId,
        input.subject,
        input.priority,
        input.slaDueAt,
        input.now,
      ],
    );
  }

  async insertMessage(
    tx: SqlClient,
    input: {
      ticketId: string;
      authorId: string;
      isInternalNote: boolean;
      body: string;
      now: Date;
      touchUpdatedAt?: boolean;
    },
  ): Promise<SupportTicketMessageRow> {
    const id = randomUUID();
    await tx.query(
      `INSERT INTO support_ticket_messages (id, ticket_id, author_id, is_internal_note, body, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, input.ticketId, input.authorId, input.isInternalNote, input.body, input.now],
    );
    if (input.touchUpdatedAt !== false) {
      await tx.query(`UPDATE support_tickets SET updated_at = $2 WHERE id = $1`, [
        input.ticketId,
        input.now,
      ]);
    }
    const row = (
      await tx.query<SupportTicketMessageRow>(
        `SELECT
           m.id,
           m.ticket_id,
           m.author_id,
           u.display_name AS author_name,
           m.is_internal_note,
           m.body,
           ${ISO_UTC('m.created_at')} AS created_at
         FROM support_ticket_messages m
         JOIN users u ON u.id = m.author_id
         WHERE m.id = $1`,
        [id],
      )
    ).rows[0];
    if (!row) throw new Error('Failed to load inserted support ticket message');
    return row;
  }

  async listTickets(
    sql: SqlClient,
    options: {
      scopeActorId: string | null;
      includeInternalNotes: boolean;
      filter: z.infer<typeof supportTicketQuery>;
    },
  ) {
    const { scopeActorId, includeInternalNotes, filter } = options;
    const scope =
      `support-tickets:${scopeActorId ?? 'admin'}:${filter.status ?? ''}:${filter.category ?? ''}:${filter.priority ?? ''}:${filter.assigned_to ?? ''}` +
      (filter.q ? `:${filter.q}` : '');
    const cursor = this.pages.read(filter.cursor, scope);
    const pattern = filter.q ? `%${filter.q.replace(/[\\%_]/g, '\\$&')}%` : null;

    const rows = (
      await sql.query<SupportTicketSummaryRow>(
        `${ticketSelect(includeInternalNotes)}
         WHERE ($1::uuid IS NULL OR t.requester_id = $1)
           AND ($2::text IS NULL OR t.status = $2)
           AND ($3::text IS NULL OR t.category = $3)
           AND ($4::text IS NULL OR t.priority = $4)
           AND ($5::uuid IS NULL OR t.assigned_to = $5)
           AND ($6::text IS NULL OR t.ticket_code ILIKE $6 ESCAPE '\\' OR t.subject ILIKE $6 ESCAPE '\\' OR ru.display_name ILIKE $6 ESCAPE '\\')
           AND ($7::timestamptz IS NULL OR (t.created_at, t.id) < ($7::timestamptz, $8::uuid))
         ORDER BY t.created_at DESC, t.id DESC
         LIMIT $9`,
        [
          scopeActorId,
          filter.status ?? null,
          filter.category ?? null,
          filter.priority ?? null,
          filter.assigned_to ?? null,
          pattern,
          cursor?.created_at ?? null,
          cursor?.id ?? null,
          filter.limit + 1,
        ],
      )
    ).rows;

    return this.pages.page(rows, filter.limit, scope);
  }

  async findTicketSummary(
    sql: SqlClient,
    ticketId: string,
    includeInternalNotes: boolean,
    lock = false,
  ): Promise<SupportTicketSummaryRow | null> {
    if (lock) {
      await sql.query('SELECT id FROM support_tickets WHERE id = $1 FOR UPDATE', [ticketId]);
    }
    const row = (
      await sql.query<SupportTicketSummaryRow>(
        `${ticketSelect(includeInternalNotes)} WHERE t.id = $1`,
        [ticketId],
      )
    ).rows[0];
    return row ?? null;
  }

  async listMessages(
    sql: SqlClient,
    ticketId: string,
    includeInternalNotes: boolean,
  ): Promise<SupportTicketMessageRow[]> {
    const internalFilter = includeInternalNotes ? '' : 'AND m.is_internal_note = FALSE';
    return (
      await sql.query<SupportTicketMessageRow>(
        `SELECT
           m.id,
           m.ticket_id,
           m.author_id,
           u.display_name AS author_name,
           m.is_internal_note,
           m.body,
           ${ISO_UTC('m.created_at')} AS created_at
         FROM support_ticket_messages m
         JOIN users u ON u.id = m.author_id
         WHERE m.ticket_id = $1 ${internalFilter}
         ORDER BY m.created_at ASC, m.id ASC`,
        [ticketId],
      )
    ).rows;
  }

  async isActiveAdmin(sql: SqlClient, userId: string): Promise<boolean> {
    const res = await sql.query(
      `SELECT 1
       FROM users u
       JOIN user_roles r ON r.user_id = u.id
       WHERE u.id = $1 AND u.status = 'active' AND r.role = 'admin'
       LIMIT 1`,
      [userId],
    );
    return res.rowCount === 1;
  }

  async listSupportAdminIds(sql: SqlClient): Promise<string[]> {
    const res = await sql.query<{ id: string }>(
      `SELECT DISTINCT u.id
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN user_admin_roles uar ON uar.user_id = u.id
       JOIN admin_role_permissions arp ON arp.role_id = uar.role_id
       WHERE ur.role = 'admin'
         AND u.status = 'active'
         AND arp.permission IN ('support.view', 'support.manage')
       ORDER BY u.id`,
    );
    return res.rows.map((row) => row.id);
  }

  async updateTicket(
    tx: SqlClient,
    ticketId: string,
    patch: {
      status?: SupportTicketStatus | undefined;
      priority?: SupportTicketPriority | undefined;
      assigned_to?: string | null | undefined;
      hasAssignedTo: boolean;
      now: Date;
    },
  ): Promise<void> {
    await tx.query(
      `UPDATE support_tickets
       SET status = COALESCE($2, status),
           priority = COALESCE($3, priority),
           assigned_to = CASE WHEN $4 THEN $5::uuid ELSE assigned_to END,
           version = version + 1,
           updated_at = $6
       WHERE id = $1`,
      [
        ticketId,
        patch.status ?? null,
        patch.priority ?? null,
        patch.hasAssignedTo,
        patch.assigned_to ?? null,
        patch.now,
      ],
    );
  }
}
