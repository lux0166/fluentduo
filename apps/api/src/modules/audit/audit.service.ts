import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { requireRole } from '../../shared/authorization/actor';
import { Database } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { Clock } from '../../shared/clock/clock';
import { AppError } from '../../shared/errors/app-error';
import { AuditRepository } from './infrastructure/audit.repository';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_AUDIT_WINDOW_MS = 90 * DAY_MS;
const METADATA_KEYS = new Set([
  'reason',
  'status',
  'roles',
  'version',
  'supersedes_id',
  'previous_score',
  'new_score',
  'attendance',
]);
function redactedMetadata(input: unknown): Record<string, string | number | boolean | null> {
  const output: Record<string, string | number | boolean | null> = {};
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return output;
  for (const [key, value] of Object.entries(input)) {
    if (!METADATA_KEYS.has(key)) continue;
    if (
      value === null ||
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value))
    )
      output[key] = value;
    else if (typeof value === 'string') output[key] = value.slice(0, 2000);
  }
  return output;
}
export interface AuditInput {
  entity_type?: string | undefined;
  entity_id?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  limit: number;
  cursor?: string | undefined;
}
@Injectable()
export class AuditService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Pagination) private readonly pagination: Pagination,
    @Inject(AuditRepository) private readonly repo: AuditRepository,
  ) {}
  async list(actor: Actor, input: AuditInput) {
    requireRole(actor, 'admin');
    // Calendar-day defaults keep the signed filter scope stable across pagination requests.
    const defaultEnd = (Math.floor(this.clock.now().getTime() / DAY_MS) + 1) * DAY_MS;
    const to = input.to ? new Date(input.to).getTime() : defaultEnd;
    const from = input.from ? new Date(input.from).getTime() : to - MAX_AUDIT_WINDOW_MS;
    if (
      !Number.isFinite(from) ||
      !Number.isFinite(to) ||
      to <= from ||
      to - from > MAX_AUDIT_WINDOW_MS
    )
      throw new AppError(422, 'INVALID_AUDIT_WINDOW');
    const filter = {
      entity_type: input.entity_type,
      entity_id: input.entity_id,
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
    };
    const scope = JSON.stringify([
      'audit',
      actor.id,
      filter.entity_type ?? null,
      filter.entity_id ?? null,
      filter.from,
      filter.to,
    ]);
    const cursor = this.pagination.read(input.cursor, scope);
    const page = this.pagination.page(
      await this.repo.list(this.db, filter, input.limit + 1, cursor),
      input.limit,
      scope,
    );
    return {
      ...page,
      items: page.items.map((row) => ({
        ...row,
        safe_metadata: redactedMetadata(row.safe_metadata),
      })),
    };
  }
}
