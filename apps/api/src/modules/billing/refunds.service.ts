import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import {
  isAdminWithAnyPermission,
  isAdminWithPermission,
  requirePermission,
} from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import type { SqlClient } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import type { ValidationIssue } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { enrollmentFor, lockEnrollmentWithoutRoleCheck } from '../academics/academics.public';
import { appendAudit } from '../audit/audit.public';
import {
  deliverAdminNotification,
  deliverNotificationAndEmail,
} from '../notifications/notifications.public';
import type {
  creditLotsOutput,
  refundActionInput,
  refundCreateInput,
  refundQuery,
  refundQuoteOutput,
  refundRequestOutput,
  refundSettlementInput,
  refundWithBalanceOutput,
} from './billing.dto';
import { detailedCreditBalance } from './billing.public';
import { computeFifoRefundPlan } from './payment.policy';
import { RefundsRepository } from './refunds.repository';
import type { RefundAllocationRow, RefundRequestRow } from './refunds.repository';

export type CreditLotsDto = z.infer<typeof creditLotsOutput>;
export type RefundQuoteDto = z.infer<typeof refundQuoteOutput>;
export type RefundRequestDto = z.infer<typeof refundRequestOutput>;
export type RefundWithBalanceDto = z.infer<typeof refundWithBalanceOutput>;

function toRefundDto(
  row: RefundRequestRow,
  allocations: readonly RefundAllocationRow[],
): RefundRequestDto {
  const { student_display_name, ...rest } = row;
  return {
    ...rest,
    ...(student_display_name ? { student_display_name } : {}),
    allocations: allocations.map((alloc) => ({
      lot_id: alloc.lot_id,
      payment_id: alloc.payment_id,
      units: alloc.units,
      amount_vnd: alloc.amount_vnd,
    })),
  };
}

@Injectable()
export class RefundsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(RefundsRepository) private readonly repo: RefundsRepository,
  ) {}

  private async loadEnrollmentFifoState(sql: SqlClient, enrollmentId: string, lockLots: boolean) {
    const lots = await this.repo.listLotsForEnrollment(sql, enrollmentId, lockLots);
    const missingLotPaymentIds = await this.repo.findConfirmedPaymentsWithoutLots(
      sql,
      enrollmentId,
    );
    const balance = await detailedCreditBalance(sql, enrollmentId);
    const allocatedVnd = await this.repo.allocatedVndByLot(sql, enrollmentId);
    const fifoInputs = lots.map((lot) => ({
      ...lot,
      allocated_vnd: allocatedVnd.get(lot.id) ?? 0,
    }));
    const legacyPaymentIds = [
      ...new Set([
        ...lots
          .filter((lot) => lot.lot_source === 'legacy_unreconciled')
          .map((lot) => lot.payment_id),
        ...missingLotPaymentIds,
      ]),
    ];
    return {
      lots,
      fifoInputs,
      balance,
      legacyBlocked: legacyPaymentIds.length > 0,
      blockingPaymentIds: legacyPaymentIds,
    };
  }

  async creditLots(actor: Actor, enrollmentId: string): Promise<CreditLotsDto> {
    if (
      !isAdminWithAnyPermission(
        actor,
        'billing.view',
        'billing.manage',
        'billing.refunds.approve',
      ) &&
      !actor.roles.includes('student')
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await enrollmentFor(tx, actor, enrollmentId, 'billing');
      const state = await this.loadEnrollmentFifoState(tx, enrollmentId, false);
      return {
        enrollment_id: enrollmentId,
        legacy_blocked: state.legacyBlocked,
        blocking_payment_ids: state.blockingPaymentIds,
        balance: state.balance,
        lots: state.lots,
      };
    });
  }

  async quote(actor: Actor, enrollmentId: string, units?: number): Promise<RefundQuoteDto> {
    if (
      !isAdminWithAnyPermission(
        actor,
        'billing.view',
        'billing.manage',
        'billing.refunds.approve',
      ) &&
      !actor.roles.includes('student')
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await enrollmentFor(tx, actor, enrollmentId, 'billing');
      const state = await this.loadEnrollmentFifoState(tx, enrollmentId, false);
      const plan = computeFifoRefundPlan(
        state.fifoInputs,
        state.balance.consumed + state.balance.lesson_reserved,
        units,
      );
      if (
        units !== undefined &&
        !plan.sufficient &&
        (!state.legacyBlocked || units > state.balance.available)
      ) {
        throw new AppError(409, 'INSUFFICIENT_CREDITS');
      }
      return {
        enrollment_id: enrollmentId,
        requested_units: units ?? plan.requested_units,
        max_refundable_units: plan.max_refundable_units,
        amount_vnd: state.legacyBlocked && !plan.sufficient ? 0 : plan.amount_vnd,
        legacy_blocked: state.legacyBlocked,
        blocking_payment_ids: state.blockingPaymentIds,
        balance: state.balance,
        allocations:
          state.legacyBlocked && !plan.sufficient
            ? []
            : plan.allocations.map((alloc) => ({
                lot_id: alloc.lot_id,
                payment_id: alloc.payment_id,
                units: alloc.units,
                amount_vnd: alloc.amount_vnd,
              })),
      };
    });
  }

  create(actor: Actor, input: z.infer<typeof refundCreateInput>, key: unknown) {
    const canManage = isAdminWithPermission(actor, 'billing.manage');
    if (!canManage && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    if (!canManage) {
      const missing: ValidationIssue[] = [];
      if (!input.bank_name) missing.push({ path: ['bank_name'], code: 'TOO_SMALL' });
      if (!input.bank_account_number) {
        missing.push({ path: ['bank_account_number'], code: 'TOO_SMALL' });
      }
      if (!input.bank_account_holder) {
        missing.push({ path: ['bank_account_holder'], code: 'TOO_SMALL' });
      }
      if (missing.length > 0) {
        throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', missing);
      }
    }
    return this.idem.execute(
      actor,
      'POST /refund-requests',
      key,
      input,
      async (tx) => {
        const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'billing', true);
        if (!canManage && enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        const state = await this.loadEnrollmentFifoState(tx, enrollment.id, true);
        if (state.legacyBlocked) {
          throw new AppError(409, 'LEGACY_LOT_RECONCILIATION_REQUIRED');
        }
        const plan = computeFifoRefundPlan(
          state.fifoInputs,
          state.balance.consumed + state.balance.lesson_reserved,
          input.units,
        );
        if (!plan.sufficient || plan.allocations.length === 0 || plan.amount_vnd <= 0) {
          throw new AppError(409, 'INSUFFICIENT_CREDITS');
        }

        const now = this.clock.now();
        const created = await this.repo.createRefund(tx, {
          enrollment_id: enrollment.id,
          requested_by: actor.id,
          units: input.units,
          amount_vnd: plan.amount_vnd,
          reason: input.reason,
          bank_bin: input.bank_bin ?? null,
          bank_name: input.bank_name ?? null,
          bank_account_number: input.bank_account_number ?? null,
          bank_account_holder: input.bank_account_holder ?? null,
          created_at: now,
        });
        await this.repo.insertAllocationsAndHoldLots(tx, created.id, plan.allocations);
        await this.repo.insertCreditMovement(tx, created.id, 'hold', actor.id, now);
        await appendAudit(tx, actor, 'refund.requested', 'refund_request', created.id, {
          status: created.status,
          reason: input.reason,
          version: created.version,
        });
        if (!canManage) {
          await deliverAdminNotification(tx, {
            dedupePrefix: `refund:${created.id}:requested`,
            title: 'Yêu cầu hoàn buổi mới',
            body: 'Học viên vừa gửi yêu cầu hoàn buổi học. Hãy kiểm tra và xử lý trong mục Hoàn tiền.',
            now,
            permissions: ['billing.refunds.approve', 'billing.manage', 'billing.view'],
            actionUrl: `/admin/thanh-toan?ho-so=${enrollment.id}#hoan-tien`,
            entityType: 'enrollment',
            entityId: enrollment.id,
          });
        }
        const balance = await detailedCreditBalance(tx, enrollment.id);
        return {
          status: 201,
          body: {
            ...created,
            allocations: plan.allocations.map((alloc) => ({
              lot_id: alloc.lot_id,
              payment_id: alloc.payment_id,
              units: alloc.units,
              amount_vnd: alloc.amount_vnd,
            })),
            balance,
          } satisfies RefundWithBalanceDto,
        };
      },
      async (tx) => {
        const canManageReplay = isAdminWithPermission(actor, 'billing.manage');
        if (!canManageReplay && !actor.roles.includes('student')) {
          throw new AppError(403, 'FORBIDDEN');
        }
        const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'billing', true);
        if (!canManageReplay && enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );
  }

  async list(actor: Actor, input: z.infer<typeof refundQuery>) {
    if (
      !isAdminWithAnyPermission(
        actor,
        'billing.view',
        'billing.manage',
        'billing.refunds.approve',
      ) &&
      !actor.roles.includes('student')
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      if (input.enrollment_id) {
        await enrollmentFor(tx, actor, input.enrollment_id, 'billing');
      }
      const scope = `refund_requests:${actor.id}:${input.enrollment_id ?? ''}:${input.status ?? ''}`;
      const cursor = this.pages.read(input.cursor, scope);
      const rows = await this.repo.list(tx, actor, {
        enrollment_id: input.enrollment_id,
        status: input.status,
        cursor_created_at: cursor?.created_at ?? null,
        cursor_id: cursor?.id ?? null,
        limit: input.limit,
      });
      const paged = this.pages.page(rows, input.limit, scope);
      const allocations = await this.repo.allocationsForRefunds(
        tx,
        paged.items.map((item) => item.id),
      );
      return {
        next_cursor: paged.next_cursor,
        items: paged.items.map((item) => toRefundDto(item, allocations.get(item.id) ?? [])),
      };
    });
  }

  cancel(actor: Actor, refundId: string, input: z.infer<typeof refundActionInput>, key: unknown) {
    const canApprove = isAdminWithPermission(actor, 'billing.refunds.approve');
    if (!canApprove && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.idem.execute(
      actor,
      `POST /refund-requests/${refundId}/cancellations`,
      key,
      input,
      async (tx) => {
        const enrollmentId = await this.repo.findEnrollmentId(tx, refundId);
        const enrollment = await lockEnrollmentWithoutRoleCheck(tx, enrollmentId);
        if (!canApprove && enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        const refund = required(await this.repo.findById(tx, refundId, true));
        checkVersion(refund.version, input.version);
        const allowedStatuses = canApprove
          ? ['pending', 'approved', 'reconciliation_required']
          : ['pending'];
        if (!allowedStatuses.includes(refund.status)) {
          throw new AppError(409, 'INVALID_STATE');
        }
        const now = this.clock.now();
        const updated = await this.repo.markCancelled(tx, refund.id, input.reason);
        const allocations = await this.repo.releaseLotsForRefund(tx, refund.id);
        await this.repo.insertCreditMovement(tx, refund.id, 'release', actor.id, now);
        await appendAudit(tx, actor, 'refund.cancelled', 'refund_request', refund.id, {
          status: updated.status,
          reason: input.reason,
          version: updated.version,
        });
        const balance = await detailedCreditBalance(tx, enrollmentId);
        return {
          status: 200,
          body: { ...toRefundDto(updated, allocations), balance } satisfies RefundWithBalanceDto,
        };
      },
      async (tx) => {
        const canApproveReplay = isAdminWithPermission(actor, 'billing.refunds.approve');
        if (!canApproveReplay && !actor.roles.includes('student')) {
          throw new AppError(403, 'FORBIDDEN');
        }
        const enrollmentId = await this.repo.findEnrollmentId(tx, refundId);
        const enrollment = await lockEnrollmentWithoutRoleCheck(tx, enrollmentId);
        if (!canApproveReplay && enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );
  }

  approve(actor: Actor, refundId: string, input: z.infer<typeof refundActionInput>, key: unknown) {
    requirePermission(actor, 'billing.refunds.approve');
    return this.idem.execute(
      actor,
      `POST /refund-requests/${refundId}/approvals`,
      key,
      input,
      async (tx) => {
        const enrollmentId = await this.repo.findEnrollmentId(tx, refundId);
        const enrollment = await lockEnrollmentWithoutRoleCheck(tx, enrollmentId);
        const refund = required(await this.repo.findById(tx, refundId, true));
        checkVersion(refund.version, input.version);
        if (!['pending', 'reconciliation_required'].includes(refund.status)) {
          throw new AppError(409, 'INVALID_STATE');
        }
        const now = this.clock.now();
        const updated = await this.repo.markApproved(tx, refund.id, actor.id, now, input.reason);
        const allocations =
          (await this.repo.allocationsForRefunds(tx, [refund.id])).get(refund.id) ?? [];
        await appendAudit(tx, actor, 'refund.approved', 'refund_request', refund.id, {
          status: updated.status,
          reason: input.reason,
          version: updated.version,
        });
        await deliverNotificationAndEmail(tx, {
          userId: enrollment.student_id,
          dedupeKey: `refund:${refund.id}:approved:${enrollment.student_id}`,
          title: 'Yêu cầu hoàn buổi đã được duyệt',
          body: 'Yêu cầu hoàn buổi học của bạn đã được phê duyệt và đang chờ chuyển khoản.',
          templateKey: 'refund.approved',
          category: 'billing',
          actionUrl: `/student/hoc-phi?ho-so=${enrollment.id}`,
          entityType: 'enrollment',
          entityId: enrollment.id,
          payload: {
            refund_id: refund.id,
            units: refund.units,
            amount_vnd: refund.amount_vnd,
          },
          now,
        });
        const balance = await detailedCreditBalance(tx, enrollmentId);
        return {
          status: 200,
          body: { ...toRefundDto(updated, allocations), balance } satisfies RefundWithBalanceDto,
        };
      },
      () => requirePermission(actor, 'billing.refunds.approve'),
    );
  }

  markUncertainTransfer(
    actor: Actor,
    refundId: string,
    input: z.infer<typeof refundActionInput>,
  ): Promise<RefundWithBalanceDto> {
    requirePermission(actor, 'billing.refunds.approve');
    return this.db.transaction(async (tx) => {
      const enrollmentId = await this.repo.findEnrollmentId(tx, refundId);
      await lockEnrollmentWithoutRoleCheck(tx, enrollmentId);
      const refund = required(await this.repo.findById(tx, refundId, true));
      checkVersion(refund.version, input.version);
      if (!['pending', 'approved'].includes(refund.status)) {
        throw new AppError(409, 'INVALID_STATE');
      }
      const now = this.clock.now();
      const updated = await this.repo.markReconciliationRequired(
        tx,
        refund.id,
        actor.id,
        now,
        input.reason,
      );
      const allocations =
        (await this.repo.allocationsForRefunds(tx, [refund.id])).get(refund.id) ?? [];
      await appendAudit(tx, actor, 'refund.reconciliation_required', 'refund_request', refund.id, {
        status: updated.status,
        reason: input.reason,
        version: updated.version,
      });
      const balance = await detailedCreditBalance(tx, enrollmentId);
      return { ...toRefundDto(updated, allocations), balance };
    });
  }

  reject(actor: Actor, refundId: string, input: z.infer<typeof refundActionInput>, key: unknown) {
    requirePermission(actor, 'billing.refunds.approve');
    return this.idem.execute(
      actor,
      `POST /refund-requests/${refundId}/rejections`,
      key,
      input,
      async (tx) => {
        const enrollmentId = await this.repo.findEnrollmentId(tx, refundId);
        const enrollment = await lockEnrollmentWithoutRoleCheck(tx, enrollmentId);
        const refund = required(await this.repo.findById(tx, refundId, true));
        checkVersion(refund.version, input.version);
        if (!['pending', 'approved', 'reconciliation_required'].includes(refund.status)) {
          throw new AppError(409, 'INVALID_STATE');
        }
        const now = this.clock.now();
        const updated = await this.repo.markRejected(tx, refund.id, actor.id, now, input.reason);
        const allocations = await this.repo.releaseLotsForRefund(tx, refund.id);
        await this.repo.insertCreditMovement(tx, refund.id, 'release', actor.id, now);
        await appendAudit(tx, actor, 'refund.rejected', 'refund_request', refund.id, {
          status: updated.status,
          reason: input.reason,
          version: updated.version,
        });
        await deliverNotificationAndEmail(tx, {
          userId: enrollment.student_id,
          dedupeKey: `refund:${refund.id}:rejected:${enrollment.student_id}`,
          title: 'Yêu cầu hoàn buổi bị từ chối',
          body: 'Yêu cầu hoàn buổi học của bạn không được phê duyệt. Số buổi đã được trả lại vào tài khoản.',
          templateKey: 'refund.rejected',
          category: 'billing',
          actionUrl: `/student/hoc-phi?ho-so=${enrollment.id}`,
          entityType: 'enrollment',
          entityId: enrollment.id,
          payload: { refund_id: refund.id, units: refund.units },
          now,
        });
        const balance = await detailedCreditBalance(tx, enrollmentId);
        return {
          status: 200,
          body: { ...toRefundDto(updated, allocations), balance } satisfies RefundWithBalanceDto,
        };
      },
      () => requirePermission(actor, 'billing.refunds.approve'),
    );
  }

  settle(
    actor: Actor,
    refundId: string,
    input: z.infer<typeof refundSettlementInput>,
    key: unknown,
  ) {
    requirePermission(actor, 'billing.refunds.approve');
    return this.idem.execute(
      actor,
      `POST /refund-requests/${refundId}/settlements`,
      key,
      input,
      async (tx) => {
        const enrollmentId = await this.repo.findEnrollmentId(tx, refundId);
        const enrollment = await lockEnrollmentWithoutRoleCheck(tx, enrollmentId);
        const refund = required(await this.repo.findById(tx, refundId, true));
        checkVersion(refund.version, input.version);
        if (!['approved', 'reconciliation_required'].includes(refund.status)) {
          throw new AppError(409, 'INVALID_STATE');
        }
        const now = this.clock.now();
        const updated = await this.repo.markPaid(
          tx,
          refund.id,
          actor.id,
          now,
          input.payout_reference,
          input.reason,
        );
        const allocations = await this.repo.settleLotsForRefund(tx, refund.id);
        await this.repo.insertCreditMovement(tx, refund.id, 'paid', actor.id, now);
        await appendAudit(tx, actor, 'refund.paid', 'refund_request', refund.id, {
          status: updated.status,
          reason: input.reason,
          version: updated.version,
        });
        await deliverNotificationAndEmail(tx, {
          userId: enrollment.student_id,
          dedupeKey: `refund:${refund.id}:paid:${enrollment.student_id}`,
          title: 'Đã hoàn tiền thành công',
          body: 'Khoản hoàn tiền cho yêu cầu hoàn buổi học của bạn đã được thanh toán.',
          templateKey: 'refund.paid',
          category: 'billing',
          actionUrl: `/student/hoc-phi?ho-so=${enrollment.id}`,
          entityType: 'enrollment',
          entityId: enrollment.id,
          payload: {
            refund_id: refund.id,
            units: refund.units,
            amount_vnd: refund.amount_vnd,
          },
          now,
        });
        const balance = await detailedCreditBalance(tx, enrollmentId);
        return {
          status: 200,
          body: { ...toRefundDto(updated, allocations), balance } satisfies RefundWithBalanceDto,
        };
      },
      () => requirePermission(actor, 'billing.refunds.approve'),
    );
  }
}
