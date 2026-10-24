import { randomUUID } from 'node:crypto';
import type { SqlClient } from '../../shared/database/database';
import type { Actor } from '../../shared/authorization/actor';
import { requestContext } from '../../shared/observability/request-context';

export async function appendAudit(
  tx: SqlClient,
  actor: Pick<Actor, 'id'> | null,
  action: string,
  entityType: string,
  entityId: string | null,
  metadata: Record<string, string | number | boolean | null> = {},
  traceId = requestContext.getStore()?.traceId ?? randomUUID(),
): Promise<void> {
  await tx.query(
    `INSERT INTO audit_events (id, actor_id, action, entity_type, entity_id, trace_id, safe_metadata) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      randomUUID(),
      actor?.id ?? null,
      action,
      entityType,
      entityId,
      traceId,
      JSON.stringify(metadata),
    ],
  );
}
