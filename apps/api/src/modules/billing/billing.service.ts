import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Database } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import type { Actor } from '../../shared/authorization/actor';
import { isAdmin, requireRole } from '../../shared/authorization/actor';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { enrollmentFor } from '../academics/academics.public';
import { creditBalance } from './billing.public';
import { BillingRepository } from './billing.repository';
import type { paymentAction, paymentInput, paymentQuery } from './billing.dto';

@Injectable()
export class BillingService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(BillingRepository) private readonly repo: BillingRepository,
  ) {}
  create(actor: Actor, input: z.infer<typeof paymentInput>, key: unknown) {
    requireRole(actor, 'admin');
    return this.idem.execute(
      actor,
      'POST /payment-records',
      key,
      input,
      async (tx) => ({
        status: 201,
        body: await this.repo.create(tx, actor, input),
      }),
      () => requireRole(actor, 'admin'),
    );
  }
  action(
    actor: Actor,
    id: string,
    input: z.infer<typeof paymentAction>,
    kind: 'confirm' | 'void',
    key: unknown,
  ) {
    requireRole(actor, 'admin');
    if (kind === 'confirm')
      return this.idem.execute(
        actor,
        `POST /payment-records/${id}/confirmations`,
        key,
        input,
        async (tx) => ({ status: 200, body: await this.repo.action(tx, actor, id, input, kind) }),
        () => requireRole(actor, 'admin'),
      );
    return this.db.transaction(async (tx) => ({
      status: 200,
      body: await this.repo.action(tx, actor, id, input, kind),
    }));
  }
  async list(actor: Actor, input: z.infer<typeof paymentQuery>) {
    requireRole(actor, 'admin', 'student');
    if (input.enrollment_id) await enrollmentFor(this.db, actor, input.enrollment_id, 'billing');
    const scope =
      input.q || input.status
        ? JSON.stringify([
            'payments-search',
            actor.id,
            isAdmin(actor),
            input.enrollment_id ?? null,
            input.status ?? null,
            input.q ?? null,
          ])
        : `payments:${actor.id}:${input.enrollment_id ?? ''}`;
    const c = this.pages.read(input.cursor, scope);
    const rows = await this.repo.list(this.db, actor, input, c);
    return this.pages.page(rows, input.limit, scope);
  }
  async ledger(
    actor: Actor,
    enrollmentId: string,
    input: { limit: number; cursor?: string | undefined },
  ) {
    await enrollmentFor(this.db, actor, enrollmentId, 'billing');
    const scope = `ledger:${actor.id}:${enrollmentId}`;
    const c = this.pages.read(input.cursor, scope);
    const rows = (
      await this.db.query<{
        id: string;
        created_at: Date;
        kind: string;
        lesson_id: string | null;
        payment_id: string | null;
        available_delta: number;
        reserved_delta: number;
        consumed_delta: number;
      }>(
        `SELECT id,lesson_id,payment_id,kind,available_delta,reserved_delta,consumed_delta,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at FROM credit_entries WHERE enrollment_id=$1 AND ($2::timestamptz IS NULL OR (created_at,id)<($2::timestamptz,$3::uuid)) ORDER BY created_at DESC,id DESC LIMIT $4`,
        [enrollmentId, c?.created_at ?? null, c?.id ?? null, input.limit + 1],
      )
    ).rows;
    return {
      ...this.pages.page(rows, input.limit, scope),
      totals: await creditBalance(this.db, enrollmentId),
    };
  }
}
