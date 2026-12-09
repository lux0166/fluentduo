import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';

export type AttachmentOwnerKind =
  'assignment' | 'submission' | 'lesson' | 'lesson_note' | 'library_resource' | 'chat_thread';

export interface LearningAttachmentRow {
  id: string;
  owner_kind: AttachmentOwnerKind;
  owner_id: string;
  assignment_id: string | null;
  lesson_id: string | null;
  resource_id: string | null;
  chat_thread_id?: string | null;
  enrollment_id: string | null;
  uploaded_by: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  r2_key: string;
  created_at: string;
}

const ATTACHMENT_COLUMNS = `id,owner_kind,owner_id,assignment_id,lesson_id,resource_id,chat_thread_id,enrollment_id,uploaded_by,file_name,mime_type,size_bytes,sha256,r2_key,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`;

@Injectable()
export class AttachmentsRepository {
  async listByOwner(
    sql: SqlClient,
    ownerKind: AttachmentOwnerKind,
    ownerId: string,
  ): Promise<LearningAttachmentRow[]> {
    return (
      await sql.query<LearningAttachmentRow>(
        `SELECT ${ATTACHMENT_COLUMNS}
         FROM learning_attachments
         WHERE owner_kind=$1 AND owner_id=$2 AND deleted_at IS NULL
         ORDER BY created_at ASC, id ASC`,
        [ownerKind, ownerId],
      )
    ).rows;
  }

  async findById(
    sql: SqlClient,
    attachmentId: string,
    lock = false,
  ): Promise<LearningAttachmentRow | null> {
    if (lock) {
      await sql.query('SELECT id FROM learning_attachments WHERE id=$1 FOR UPDATE', [attachmentId]);
    }
    return (
      (
        await sql.query<LearningAttachmentRow>(
          `SELECT ${ATTACHMENT_COLUMNS}
           FROM learning_attachments
           WHERE id=$1 AND deleted_at IS NULL`,
          [attachmentId],
        )
      ).rows[0] ?? null
    );
  }

  async countByOwner(
    sql: SqlClient,
    ownerKind: AttachmentOwnerKind,
    ownerId: string,
  ): Promise<number> {
    const row = (
      await sql.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt
         FROM learning_attachments
         WHERE owner_kind=$1 AND owner_id=$2 AND deleted_at IS NULL`,
        [ownerKind, ownerId],
      )
    ).rows[0];
    return row?.cnt ?? 0;
  }

  async insert(
    sql: SqlClient,
    input: {
      id: string;
      owner_kind: AttachmentOwnerKind;
      owner_id: string;
      assignment_id: string | null;
      lesson_id?: string | null | undefined;
      resource_id?: string | null | undefined;
      enrollment_id: string | null;
      uploaded_by: string;
      file_name: string;
      mime_type: string;
      size_bytes: number;
      sha256: string;
      r2_key: string;
      created_at: Date;
    },
  ): Promise<LearningAttachmentRow> {
    const row = (
      await sql.query<LearningAttachmentRow>(
        `INSERT INTO learning_attachments
           (id,owner_kind,owner_id,assignment_id,lesson_id,resource_id,enrollment_id,uploaded_by,file_name,mime_type,size_bytes,sha256,r2_key,created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         RETURNING ${ATTACHMENT_COLUMNS}`,
        [
          input.id,
          input.owner_kind,
          input.owner_id,
          input.assignment_id,
          input.lesson_id ?? null,
          input.resource_id ?? null,
          input.enrollment_id,
          input.uploaded_by,
          input.file_name,
          input.mime_type,
          input.size_bytes,
          input.sha256,
          input.r2_key,
          input.created_at,
        ],
      )
    ).rows[0];
    if (!row) throw new Error('Inserted attachment row missing');
    return row;
  }

  async softDelete(
    sql: SqlClient,
    attachmentId: string,
    actorId: string,
    now: Date,
  ): Promise<boolean> {
    const res = await sql.query(
      `UPDATE learning_attachments
       SET deleted_at=$2, deleted_by=$3
       WHERE id=$1 AND deleted_at IS NULL`,
      [attachmentId, now, actorId],
    );
    return (res.rowCount ?? 0) === 1;
  }
}
