import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { Skill } from '../domain/learning-policy';

export type ResourceVisibility = 'private' | 'shared_center';
export type ResourceKind = 'assignment_template' | 'lesson_material' | 'worksheet';

export interface TeachingResourceRow {
  id: string;
  owner_id: string;
  visibility: ResourceVisibility;
  kind: ResourceKind;
  title: string;
  skill: Skill | null;
  cefr_level: string | null;
  content_json: Record<string, unknown>;
  version: number;
  created_at: string;
  updated_at: string;
}

const RESOURCE_COLUMNS = `id, owner_id, visibility, kind, title, skill, cefr_level, content_json, version,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
  to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at`;

@Injectable()
export class ResourcesRepository {
  async find(sql: SqlClient, id: string, lock = false): Promise<TeachingResourceRow | null> {
    if (lock) {
      await sql.query('SELECT id FROM teaching_resources WHERE id=$1 FOR UPDATE', [id]);
    }
    return (
      (
        await sql.query<TeachingResourceRow>(
          `SELECT ${RESOURCE_COLUMNS} FROM teaching_resources WHERE id=$1 AND deleted_at IS NULL`,
          [id],
        )
      ).rows[0] ?? null
    );
  }

  async list(
    sql: SqlClient,
    filter: {
      actorId: string;
      kind: ResourceKind | null;
      visibility: ResourceVisibility | null;
      skill: Skill | null;
      cefrLevel: string | null;
      q: string | null;
    },
    limit: number,
    beforeUpdatedAt: string | null,
    beforeId: string | null,
  ): Promise<TeachingResourceRow[]> {
    const pattern = filter.q ? `%${filter.q.replace(/[%_\\]/g, '\\$&')}%` : null;
    return (
      await sql.query<TeachingResourceRow>(
        `SELECT ${RESOURCE_COLUMNS}
         FROM teaching_resources
         WHERE deleted_at IS NULL
           AND (owner_id = $1 OR visibility = 'shared_center')
           AND ($2::text IS NULL OR kind = $2)
           AND ($3::text IS NULL OR visibility = $3)
           AND ($4::text IS NULL OR skill = $4)
           AND ($5::text IS NULL OR cefr_level = $5)
           AND ($6::text IS NULL OR title ILIKE $6 ESCAPE '\\')
           AND ($7::timestamptz IS NULL OR (updated_at, id) < ($7::timestamptz, $8::uuid))
         ORDER BY updated_at DESC, id DESC
         LIMIT $9`,
        [
          filter.actorId,
          filter.kind,
          filter.visibility,
          filter.skill,
          filter.cefrLevel,
          pattern,
          beforeUpdatedAt,
          beforeId,
          limit,
        ],
      )
    ).rows;
  }

  async create(
    sql: SqlClient,
    data: {
      owner_id: string;
      visibility: ResourceVisibility;
      kind: ResourceKind;
      title: string;
      skill: Skill | null;
      cefr_level: string | null;
      content_json: Record<string, unknown>;
    },
    now: Date,
  ): Promise<TeachingResourceRow> {
    const id = randomUUID();
    const row = (
      await sql.query<TeachingResourceRow>(
        `INSERT INTO teaching_resources
           (id, owner_id, visibility, kind, title, skill, cefr_level, content_json, version, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 1, $9, $9)
         RETURNING ${RESOURCE_COLUMNS}`,
        [
          id,
          data.owner_id,
          data.visibility,
          data.kind,
          data.title,
          data.skill,
          data.cefr_level,
          JSON.stringify(data.content_json),
          now,
        ],
      )
    ).rows[0];
    if (!row) throw new Error('Inserted teaching_resource row missing');
    return row;
  }

  async update(
    sql: SqlClient,
    id: string,
    data: {
      visibility: ResourceVisibility;
      kind: ResourceKind;
      title: string;
      skill: Skill | null;
      cefr_level: string | null;
      content_json: Record<string, unknown>;
    },
    now: Date,
  ): Promise<TeachingResourceRow> {
    const row = (
      await sql.query<TeachingResourceRow>(
        `UPDATE teaching_resources
         SET visibility = $2,
             kind = $3,
             title = $4,
             skill = $5,
             cefr_level = $6,
             content_json = $7::jsonb,
             version = version + 1,
             updated_at = $8
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING ${RESOURCE_COLUMNS}`,
        [
          id,
          data.visibility,
          data.kind,
          data.title,
          data.skill,
          data.cefr_level,
          JSON.stringify(data.content_json),
          now,
        ],
      )
    ).rows[0];
    if (!row) throw new Error('Updated teaching_resource row missing');
    return row;
  }

  async softDelete(sql: SqlClient, id: string, now: Date): Promise<boolean> {
    const res = await sql.query(
      `UPDATE teaching_resources
       SET deleted_at = $2, updated_at = $2, version = version + 1
       WHERE id = $1 AND deleted_at IS NULL`,
      [id, now],
    );
    return (res.rowCount ?? 0) === 1;
  }
}
