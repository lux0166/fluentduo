import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';

export interface AuditEvent {
  id: string;
  actor_id: string | null;
  actor_display_name: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  trace_id: string;
  safe_metadata: unknown;
  created_at: string;
}
export interface AuditFilter {
  entity_type?: string | undefined;
  entity_id?: string | undefined;
  from: string;
  to: string;
}
@Injectable()
export class AuditRepository {
  async list(
    sql: SqlClient,
    filter: AuditFilter,
    limit: number,
    cursor: { id: string; created_at: string } | null,
  ) {
    return (
      await sql.query<AuditEvent>(
        `SELECT a.id,a.actor_id,u.display_name AS actor_display_name,a.action,a.entity_type,a.entity_id,a.trace_id,a.safe_metadata,to_char(a.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
         FROM audit_events a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE a.created_at>=$1 AND a.created_at<$2
           AND ($3::text IS NULL OR a.entity_type=$3)
           AND ($4::uuid IS NULL OR a.entity_id=$4)
           AND ($5::timestamptz IS NULL OR (a.created_at,a.id)<($5,$6::uuid))
         ORDER BY a.created_at DESC,a.id DESC LIMIT $7`,
        [
          filter.from,
          filter.to,
          filter.entity_type ?? null,
          filter.entity_id ?? null,
          cursor?.created_at ?? null,
          cursor?.id ?? null,
          limit,
        ],
      )
    ).rows;
  }
}
