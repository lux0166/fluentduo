import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { z } from 'zod';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import {
  dispatchPaymentConfirmedEmail,
  isTransactionalEmailEnabled,
} from '../../shared/email/transactional-email';
import { Pagination } from '../../shared/database/pagination';
import type { Actor } from '../../shared/authorization/actor';
import {
  isAdminWithAnyPermission,
  isAdminWithPermission,
  requirePermission,
} from '../../shared/authorization/actor';
import { AppError } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { enrollmentFor } from '../academics/academics.public';
import {
  creditBalance,
  detailedCreditBalance,
  PCE_PAYMENT_SETTLED_TRIGGER,
  type PaidEnrollmentPceTrigger,
} from './billing.public';
import { BillingRepository, PAYMENT_COLUMNS } from './billing.repository';
import type { Payment } from './billing.repository';
import type { paymentAction, paymentInput, paymentQuery } from './billing.dto';

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(BillingRepository) private readonly repo: BillingRepository,
    @Optional() @Inject(AppConfig) private readonly config?: AppConfig,
    @Optional() @Inject(Clock) private readonly clock: Clock = new Clock(),
    @Optional()
    @Inject(PCE_PAYMENT_SETTLED_TRIGGER)
    private readonly pcePaymentTrigger?: PaidEnrollmentPceTrigger,
  ) {}
  create(actor: Actor, input: z.infer<typeof paymentInput>, key: unknown) {
    requirePermission(actor, 'billing.manage');
    return this.idem.execute(
      actor,
      'POST /payment-records',
      key,
      input,
      async (tx) => ({
        status: 201,
        body: await this.repo.create(tx, actor, input),
      }),
      () => requirePermission(actor, 'billing.manage'),
    );
  }
  action(
    actor: Actor,
    id: string,
    input: z.infer<typeof paymentAction>,
    kind: 'confirm' | 'void',
    key: unknown,
  ) {
    requirePermission(actor, 'billing.manage');
    if (!z.uuid().safeParse(id).success) throw new AppError(422, 'VALIDATION_FAILED');
    const operation =
      kind === 'confirm'
        ? `POST /payment-records/${id}/confirmations`
        : `POST /payment-records/${id}/voids`;
    let confirmedPayment: Payment | null = null;
    return this.idem
      .execute(
        actor,
        operation,
        key,
        input,
        async (tx) => {
          const body = await this.repo.action(tx, actor, id, input, kind, this.clock.now());
          if (kind === 'confirm') {
            confirmedPayment = body;
          }
          return { status: 200, body };
        },
        () => requirePermission(actor, 'billing.manage'),
      )
      .then(async (result) => {
        if (confirmedPayment) {
          const payment = confirmedPayment as Payment;
          if (
            payment.method !== 'complimentary' &&
            payment.amount_vnd > 0 &&
            this.pcePaymentTrigger
          ) {
            try {
              await this.pcePaymentTrigger.onPaidEnrollmentSettled(payment.enrollment_id);
            } catch (error) {
              this.logger.warn(
                `Non-blocking post-payment PCE sync failed for enrollment ${payment.enrollment_id}: ${error instanceof Error ? error.message : 'unknown'}`,
              );
            }
          }
          if (isTransactionalEmailEnabled(this.config)) {
            await dispatchPaymentConfirmedEmail(this.db, this.config.env, {
              paymentId: payment.id,
              enrollmentId: payment.enrollment_id,
              amountVnd: payment.amount_vnd,
              creditUnits: payment.credit_units,
              reference: payment.reference,
              confirmationSourceLabel: 'Xác nhận thủ công bởi quản trị viên',
            });
          }
        }
        return result;
      });
  }
  async list(actor: Actor, input: z.infer<typeof paymentQuery>) {
    const canAdminRead = isAdminWithAnyPermission(
      actor,
      'billing.view',
      'billing.manage',
      'billing.refunds.approve',
    );
    if (!canAdminRead && !actor.roles.includes('student')) throw new AppError(403, 'FORBIDDEN');
    if (input.enrollment_id) await enrollmentFor(this.db, actor, input.enrollment_id, 'billing');
    const scope =
      `payments:${actor.id}:${input.enrollment_id ?? ''}` +
      (input.status ? ':' + input.status : '');
    const c = this.pages.read(input.cursor, scope);
    const canManage = isAdminWithPermission(actor, 'billing.manage');
    const rows = (
      await this.db.query<
        Payment & { can_confirm: boolean; can_void: boolean; student_display_name?: string | null }
      >(
        `SELECT ($8 AND p.status='pending' AND e.status<>'closed') AS can_confirm, ($8 AND p.status='pending') AS can_void, CASE WHEN $1 THEN s.display_name ELSE NULL END AS student_display_name, ${PAYMENT_COLUMNS.split(
          ',',
        )
          .map((c) =>
            c === 'created_at'
              ? `to_char(p.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`
              : `p.${c}`,
          )
          .join(
            ',',
          )} FROM payment_records p JOIN enrollments e ON e.id=p.enrollment_id JOIN users s ON s.id=e.student_id WHERE ($1 OR e.student_id=$2) AND ($3::uuid IS NULL OR p.enrollment_id=$3) AND ($4::timestamptz IS NULL OR (p.created_at,p.id)<($4::timestamptz,$5::uuid)) AND ($7::text IS NULL OR p.status=$7) ORDER BY p.created_at DESC,p.id DESC LIMIT $6`,
        [
          canAdminRead,
          actor.id,
          input.enrollment_id ?? null,
          c?.created_at ?? null,
          c?.id ?? null,
          input.limit + 1,
          input.status ?? null,
          canManage,
        ],
      )
    ).rows.map(({ student_display_name, ...row }) => ({
      ...row,
      ...(canAdminRead && student_display_name && { student_display_name }),
    }));
    return this.pages.page(rows, input.limit, scope);
  }
  async ledger(
    actor: Actor,
    enrollmentId: string,
    input: { limit: number; cursor?: string | undefined },
  ) {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await enrollmentFor(tx, actor, enrollmentId, 'billing');
      const scope = `ledger:${actor.id}:${enrollmentId}`;
      const c = this.pages.read(input.cursor, scope);
      const rows = (
        await tx.query<{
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
      const totals = await creditBalance(tx, enrollmentId);
      const detailed_totals = await detailedCreditBalance(tx, enrollmentId);
      return {
        ...this.pages.page(rows, input.limit, scope),
        totals,
        detailed_totals,
      };
    });
  }
}
