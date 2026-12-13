import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { z } from 'zod';
import { firstPurchaseOrderMentorChanged } from '../academics/first-purchase.policy';
import { PlatformSettingsService } from '../admin/platform-settings.service';
import type { Actor } from '../../shared/authorization/actor';
import { requireAnyPermission, requirePermission } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { AppConfig, SANDBOX_WEBHOOK_FALLBACK_SECRET } from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import type { SqlClient } from '../../shared/database/database';
import {
  dispatchPaymentConfirmedEmail,
  isTransactionalEmailEnabled,
} from '../../shared/email/transactional-email';
import { Pagination } from '../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { RealtimeBusService } from '../../shared/realtime/realtime-bus.service';
import { enrollmentFor } from '../academics/academics.public';
import { appendAudit } from '../audit/audit.public';
import { deliverNotificationAndEmail } from '../notifications/notifications.public';
import type {
  lotVerificationInput,
  webhookEventOutput,
  webhookEventQuery,
  webhookPayloadInput,
  webhookReceiptOutput,
  webhookResolutionInput,
} from './billing.dto';
import {
  extractDistinctOrderCodes,
  verifySePayApiKey,
  verifyWebhookSignature,
} from './payment.policy';
import type { GatewayProvider } from './payment.policy';
import { GatewayAdapterRegistry } from './gateways/payment-gateway.adapter';
import { resolveReferralRewardPolicy, rewardReferrerOnFirstPaymentInTx } from './vouchers.service';
import { PCE_PAYMENT_SETTLED_TRIGGER, type PaidEnrollmentPceTrigger } from './billing.public';
import { WebhookReconciliationRepository } from './webhook-reconciliation.repository';
import type { CreditLotRow, WebhookEventRow } from './webhook-reconciliation.repository';

export type WebhookEventDto = z.infer<typeof webhookEventOutput>;
export type WebhookReceiptDto = z.infer<typeof webhookReceiptOutput>;

function toWebhookEventDto(row: WebhookEventRow): WebhookEventDto {
  return {
    id: row.id,
    provider: row.provider,
    account_number: row.account_number,
    provider_tx_id: row.provider_tx_id,
    amount_vnd: row.amount_vnd,
    transfer_content: row.transfer_content,
    occurred_at: row.occurred_at,
    status: row.status,
    verification_mode: row.verification_mode,
    exception_code: row.exception_code,
    order_id: row.order_id,
    payment_id: row.payment_id,
    reconciled_by: row.reconciled_by,
    reconciled_at: row.reconciled_at,
    reconciliation_note: row.reconciliation_note,
    version: row.version,
    received_at: row.received_at,
  };
}

function toReceiptDto(row: WebhookEventRow, duplicate: boolean): WebhookReceiptDto {
  return {
    id: row.id,
    status: row.status,
    duplicate,
    order_id: row.order_id,
    payment_id: row.payment_id,
    exception_code: row.exception_code,
  };
}

function readStringField(payload: Record<string, unknown>, key: string): string {
  const value = payload[key];
  return typeof value === 'string' ? value : '';
}

@Injectable()
export class WebhookReconciliationService {
  private readonly logger = new Logger(WebhookReconciliationService.name);

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(WebhookReconciliationRepository)
    private readonly repo: WebhookReconciliationRepository,
    @Optional()
    @Inject(PlatformSettingsService)
    private readonly platformSettings?: PlatformSettingsService,
    @Optional()
    @Inject(GatewayAdapterRegistry)
    private readonly gateways?: GatewayAdapterRegistry,
    @Optional()
    @Inject(RealtimeBusService)
    private readonly realtime?: RealtimeBusService,
    @Optional()
    @Inject(PCE_PAYMENT_SETTLED_TRIGGER)
    private readonly pcePaymentTrigger?: PaidEnrollmentPceTrigger,
  ) {}

  private async notifyPcePaymentSettled(
    enrollmentId: string,
    studentId?: string | null,
  ): Promise<void> {
    if (!this.pcePaymentTrigger) return;
    try {
      await this.pcePaymentTrigger.onPaidEnrollmentSettled(enrollmentId, studentId ?? undefined);
    } catch (error) {
      this.logger.warn(
        `Non-blocking post-payment PCE sync failed for enrollment ${enrollmentId}: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  authenticateWebhook(
    provider: string,
    rawBody: Buffer,
    signatureHeader: string | string[] | undefined,
    authorizationHeader?: string | string[] | undefined,
    body?: unknown,
    headers: Record<string, string | string[] | undefined> = {},
  ): 'live_hmac' | 'sandbox_fixture' {
    const isProduction = this.config.env.NODE_ENV === 'production';
    const isGatewayProvider = provider === 'vnpay' || provider === 'momo' || provider === 'stripe';
    if (
      (!isGatewayProvider && provider !== this.config.env.BILLING_WEBHOOK_PROVIDER) ||
      (isProduction && provider === 'vietqr_sandbox')
    ) {
      throw new AppError(404, 'NOT_FOUND');
    }

    if (isGatewayProvider) {
      const registry = this.gateways ?? new GatewayAdapterRegistry(this.config);
      const adapter = registry.getAdapter(provider as GatewayProvider);
      if (!adapter) throw new AppError(404, 'NOT_FOUND');
      const { secret, verificationMode } = registry.resolveWebhookSecret(
        provider as GatewayProvider,
      );
      if (
        !adapter.verifyWebhookSignature({
          rawBody,
          body,
          headers: {
            ...headers,
            ...(signatureHeader !== undefined ? { 'x-webhook-signature': signatureHeader } : {}),
          },
          secret,
        })
      ) {
        throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE');
      }
      return verificationMode;
    }

    const configuredSecret = this.config.env.BILLING_WEBHOOK_SECRET;
    if (
      isProduction &&
      (!configuredSecret || configuredSecret === SANDBOX_WEBHOOK_FALLBACK_SECRET)
    ) {
      throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE');
    }
    const secret =
      configuredSecret ??
      (!isProduction && provider === 'vietqr_sandbox' ? SANDBOX_WEBHOOK_FALLBACK_SECRET : '');
    if (
      provider === 'vietqr_sepay' &&
      signatureHeader === undefined &&
      authorizationHeader !== undefined
    ) {
      if (!verifySePayApiKey(authorizationHeader, secret)) {
        throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE');
      }
      return 'live_hmac';
    }
    if (!verifyWebhookSignature(rawBody, signatureHeader, secret)) {
      throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE');
    }
    return configuredSecret ? 'live_hmac' : 'sandbox_fixture';
  }

  async receiveWebhook(
    provider: string,
    verificationMode: 'live_hmac' | 'sandbox_fixture',
    input: z.infer<typeof webhookPayloadInput>,
    rawObject: Record<string, unknown>,
  ): Promise<WebhookReceiptDto> {
    const inbox = await this.repo.insertInboxEvent(this.db, {
      provider,
      account_number: input.account_number,
      provider_tx_id: input.provider_tx_id,
      amount_vnd: input.amount_vnd,
      transfer_content: input.transfer_content,
      occurred_at: input.occurred_at,
      raw_payload: rawObject,
      verification_mode: verificationMode,
    });
    if (!inbox.inserted) {
      if (inbox.event.status === 'received') {
        const reconciled = await this.reconcileEvent(inbox.event.id, false);
        return toReceiptDto(reconciled, true);
      }
      return toReceiptDto(inbox.event, true);
    }
    const processed = await this.reconcileEvent(inbox.event.id, false);
    return toReceiptDto(processed, false);
  }

  async receiveWebhookInTx(
    tx: SqlClient,
    provider: string,
    verificationMode: 'live_hmac' | 'sandbox_fixture',
    input: z.infer<typeof webhookPayloadInput>,
    rawObject: Record<string, unknown>,
  ): Promise<WebhookReceiptDto> {
    const inbox = await this.repo.insertInboxEvent(tx, {
      provider,
      account_number: input.account_number,
      provider_tx_id: input.provider_tx_id,
      amount_vnd: input.amount_vnd,
      transfer_content: input.transfer_content,
      occurred_at: input.occurred_at,
      raw_payload: rawObject,
      verification_mode: verificationMode,
    });
    if (!inbox.inserted) {
      if (inbox.event.status === 'received') {
        const reconciled = await this.reconcileEventInTx(tx, inbox.event.id, false);
        return toReceiptDto(reconciled, true);
      }
      return toReceiptDto(inbox.event, true);
    }
    const processed = await this.reconcileEventInTx(tx, inbox.event.id, false);
    return toReceiptDto(processed, false);
  }

  async reconcileEvent(eventId: string, skipLocked = true): Promise<WebhookEventRow> {
    const postCommit: {
      matched: {
        paymentId: string;
        enrollmentId: string;
        orderId: string;
        orderCode: string;
        studentId: string | null;
        amountVnd: number;
        creditUnits: number;
        reference: string;
      } | null;
    } = { matched: null };
    const row = await this.db.transaction((tx) =>
      this.reconcileEventInTx(tx, eventId, skipLocked, (matched) => {
        postCommit.matched = matched;
      }),
    );
    if (postCommit.matched) {
      const payment = postCommit.matched;
      if (payment.amountVnd > 0) {
        await this.notifyPcePaymentSettled(payment.enrollmentId, payment.studentId);
      }
      if (this.realtime && payment.studentId) {
        await this.realtime.publishAfterCommit(payment.studentId, 'payment_order.updated', {
          order_id: payment.orderId,
          order_code: payment.orderCode,
          enrollment_id: payment.enrollmentId,
          payment_id: payment.paymentId,
          status: 'paid',
        });
      }
      if (isTransactionalEmailEnabled(this.config)) {
        await dispatchPaymentConfirmedEmail(this.db, this.config.env, {
          paymentId: payment.paymentId,
          enrollmentId: payment.enrollmentId,
          amountVnd: payment.amountVnd,
          creditUnits: payment.creditUnits,
          reference: payment.reference,
          confirmationSourceLabel: 'Đối soát chuyển khoản tự động',
        });
      }
    }
    return row;
  }

  private async reconcileEventInTx(
    tx: SqlClient,
    eventId: string,
    skipLocked: boolean,
    onMatched?: (payment: {
      paymentId: string;
      enrollmentId: string;
      orderId: string;
      orderCode: string;
      studentId: string | null;
      amountVnd: number;
      creditUnits: number;
      reference: string;
    }) => void,
  ): Promise<WebhookEventRow> {
    const locked = await this.repo.lockReceivedForWorker(tx, eventId, skipLocked);
    if (!locked) {
      return required(await this.repo.findById(tx, eventId, false));
    }
    if (locked.status !== 'received') {
      return locked;
    }
    const event = locked;

    const direction = readStringField(event.raw_payload, 'transfer_direction');
    const currency = readStringField(event.raw_payload, 'currency').toUpperCase();
    if (direction !== 'in') {
      return this.repo.markNeedsReview(tx, event.id, null, 'DIRECTION_NOT_IN');
    }
    if (currency !== 'VND') {
      return this.repo.markNeedsReview(tx, event.id, null, 'CURRENCY_MISMATCH');
    }
    const expectedAccount =
      (await this.platformSettings?.getVietQrBankConfig())?.bank_account ||
      this.config.env.BILLING_BANK_ACCOUNT;
    const isExternalGateway =
      event.provider === 'vnpay' || event.provider === 'momo' || event.provider === 'stripe';
    if (!isExternalGateway && (!expectedAccount || event.account_number !== expectedAccount)) {
      return this.repo.markNeedsReview(tx, event.id, null, 'ACCOUNT_MISMATCH');
    }

    const codes = extractDistinctOrderCodes(event.transfer_content);
    if (codes.length === 0) {
      return this.repo.markNeedsReview(tx, event.id, null, 'ORDER_CODE_NOT_FOUND');
    }
    if (codes.length > 1) {
      return this.repo.markNeedsReview(tx, event.id, null, 'AMBIGUOUS_ORDER_CODE');
    }

    const orderCode = codes[0];
    if (!orderCode) {
      return this.repo.markNeedsReview(tx, event.id, null, 'ORDER_CODE_NOT_FOUND');
    }

    const orderRef = await this.repo.findOrderRefByCode(tx, orderCode);
    if (!orderRef) {
      return this.repo.markNeedsReview(tx, event.id, null, 'ORDER_CODE_NOT_FOUND');
    }

    const enrollment = await this.repo.lockEnrollmentStatus(tx, orderRef.enrollment_id);
    if (!enrollment) {
      return this.repo.markNeedsReview(tx, event.id, orderRef.id, 'ENROLLMENT_NOT_FOUND');
    }
    const order = await this.repo.findOrderByIdForUpdate(tx, orderRef.id);
    if (!order) {
      return this.repo.markNeedsReview(tx, event.id, null, 'ORDER_CODE_NOT_FOUND');
    }
    if (order.status === 'paid') {
      return this.repo.markNeedsReview(tx, event.id, order.id, 'ORDER_ALREADY_PAID');
    }
    if (await firstPurchaseOrderMentorChanged(tx, order.id)) {
      return this.repo.markNeedsReview(tx, event.id, order.id, 'MENTOR_CHANGED');
    }
    if (order.status !== 'pending') {
      return this.repo.markNeedsReview(
        tx,
        event.id,
        order.id,
        order.status === 'expired' ? 'ORDER_EXPIRED' : 'ORDER_NOT_PENDING',
      );
    }
    if (Date.parse(event.occurred_at) > order.expires_at.getTime()) {
      return this.repo.markNeedsReview(tx, event.id, order.id, 'ORDER_EXPIRED');
    }
    if (enrollment.status === 'closed') {
      return this.repo.markNeedsReview(tx, event.id, order.id, 'ENROLLMENT_CLOSED');
    }
    if (event.amount_vnd !== order.amount_vnd) {
      return this.repo.markNeedsReview(tx, event.id, order.id, 'AMOUNT_MISMATCH');
    }

    const now = this.clock.now();
    const reference = `WEBHOOK:${event.provider}:${event.provider_tx_id}`;
    const paymentId = await this.repo.createConfirmedPaymentAndGrant(tx, {
      enrollment_id: order.enrollment_id,
      amount_vnd: order.amount_vnd,
      credit_units: order.credit_units,
      reference,
      confirmation_source: 'webhook_auto',
      confirmed_by: null,
      confirmed_at: now,
    });
    await this.repo.markOrderPaid(tx, order.id, paymentId, now);
    await rewardReferrerOnFirstPaymentInTx(tx, {
      enrollmentId: order.enrollment_id,
      paymentId,
      now,
      policy: resolveReferralRewardPolicy(this.config),
    });
    const matched = await this.repo.markWebhookMatched(tx, event.id, order.id, paymentId);
    await appendAudit(tx, null, 'payment.webhook_matched', 'payment', paymentId, {
      status: 'confirmed',
      version: 1,
    });
    const studentId = await this.notifyConfirmedPayment(
      tx,
      order.enrollment_id,
      paymentId,
      order.credit_units,
      now,
    );
    onMatched?.({
      paymentId,
      enrollmentId: order.enrollment_id,
      orderId: order.id,
      orderCode,
      studentId,
      amountVnd: order.amount_vnd,
      creditUnits: order.credit_units,
      reference,
    });
    return matched;
  }

  async listEvents(actor: Actor, input: z.infer<typeof webhookEventQuery>) {
    requireAnyPermission(actor, 'billing.view', 'billing.manage', 'billing.refunds.approve');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const scope = `webhook_events:${actor.id}:${input.status ?? ''}`;
      const cursor = this.pages.read(input.cursor, scope);
      const rows = await this.repo.listEvents(tx, {
        status: input.status,
        cursor_received_at: cursor?.created_at ?? null,
        cursor_id: cursor?.id ?? null,
        limit: input.limit,
      });
      const paged = this.pages.page(
        rows.map((row) => ({ ...toWebhookEventDto(row), created_at: row.received_at })),
        input.limit,
        scope,
      );
      return {
        next_cursor: paged.next_cursor,
        items: paged.items.map((item) => {
          const { created_at: omitted, ...rest } = item;
          void omitted;
          return rest;
        }),
      };
    });
  }

  async resolve(
    actor: Actor,
    eventId: string,
    input: z.infer<typeof webhookResolutionInput>,
    key: unknown,
  ) {
    requirePermission(actor, 'billing.manage');
    const postCommit: {
      resolved: {
        paymentId: string;
        enrollmentId: string;
        orderId: string;
        studentId: string | null;
        amountVnd: number;
        creditUnits: number;
        reference: string;
      } | null;
    } = { resolved: null };
    const result = await this.idem.execute(
      actor,
      `POST /billing/webhook-events/${eventId}/resolutions`,
      key,
      input,
      async (tx) => {
        const event = required(await this.repo.findById(tx, eventId, true));
        checkVersion(event.version, input.version);
        if (event.status !== 'needs_review') {
          throw new AppError(409, 'INVALID_STATE');
        }
        const now = this.clock.now();

        if (input.action === 'ignore') {
          const ignored = await this.repo.markWebhookIgnored(
            tx,
            event.id,
            actor.id,
            now,
            input.reason,
          );
          await appendAudit(tx, actor, 'webhook_event.ignored', 'payment_webhook_event', event.id, {
            status: 'ignored',
            reason: input.reason,
            version: ignored.version,
          });
          return { status: 200, body: toWebhookEventDto(ignored) };
        }

        const orderId = input.order_id;
        if (!orderId) throw new AppError(422, 'VALIDATION_FAILED');
        const orderRef = required(await this.repo.findOrderRefById(tx, orderId));
        const enrollment = required(
          await this.repo.lockEnrollmentStatus(tx, orderRef.enrollment_id),
        );
        const order = required(await this.repo.findOrderByIdForUpdate(tx, orderRef.id));
        if (order.status === 'paid') throw new AppError(409, 'ORDER_ALREADY_PAID');
        if (order.status === 'cancelled') throw new AppError(409, 'INVALID_STATE');
        if (enrollment.status === 'closed') throw new AppError(409, 'ENROLLMENT_CLOSED');
        if (event.amount_vnd !== order.amount_vnd) throw new AppError(409, 'AMOUNT_MISMATCH');
        const mentorChanged =
          event.exception_code === 'MENTOR_CHANGED' ||
          (await firstPurchaseOrderMentorChanged(tx, order.id));
        if (mentorChanged && !input.learner_consented_to_mentor_change)
          throw new AppError(409, 'MENTOR_CHANGE_CONSENT_REQUIRED');

        const reference = `WEBHOOK:${event.provider}:${event.provider_tx_id}`;
        const paymentId = await this.repo.createConfirmedPaymentAndGrant(tx, {
          enrollment_id: order.enrollment_id,
          amount_vnd: order.amount_vnd,
          credit_units: order.credit_units,
          reference,
          confirmation_source: 'reconcile_admin',
          confirmed_by: actor.id,
          confirmed_at: now,
        });
        await this.repo.markOrderPaid(tx, order.id, paymentId, now);
        await rewardReferrerOnFirstPaymentInTx(tx, {
          enrollmentId: order.enrollment_id,
          paymentId,
          now,
          policy: resolveReferralRewardPolicy(this.config),
        });
        const reconciled = await this.repo.markWebhookReconciled(
          tx,
          event.id,
          order.id,
          paymentId,
          actor.id,
          now,
          input.reason,
        );
        await appendAudit(
          tx,
          actor,
          'webhook_event.reconciled',
          'payment_webhook_event',
          event.id,
          {
            status: 'reconciled',
            reason: input.reason,
            ...(mentorChanged && { learner_consented_to_mentor_change: true }),
            version: reconciled.version,
          },
        );
        await appendAudit(tx, actor, 'payment.reconciled', 'payment', paymentId, {
          status: 'confirmed',
          reason: input.reason,
          version: 1,
        });
        const studentId = await this.notifyConfirmedPayment(
          tx,
          order.enrollment_id,
          paymentId,
          order.credit_units,
          now,
        );
        postCommit.resolved = {
          paymentId,
          enrollmentId: order.enrollment_id,
          orderId: order.id,
          studentId,
          amountVnd: order.amount_vnd,
          creditUnits: order.credit_units,
          reference,
        };
        return { status: 200, body: toWebhookEventDto(reconciled) };
      },
      () => requirePermission(actor, 'billing.manage'),
    );
    if (postCommit.resolved) {
      const payment = postCommit.resolved;
      if (payment.amountVnd > 0) {
        await this.notifyPcePaymentSettled(payment.enrollmentId, payment.studentId);
      }
      if (this.realtime && payment.studentId) {
        await this.realtime.publishAfterCommit(payment.studentId, 'payment_order.updated', {
          order_id: payment.orderId,
          enrollment_id: payment.enrollmentId,
          payment_id: payment.paymentId,
          status: 'paid',
        });
      }
      if (isTransactionalEmailEnabled(this.config)) {
        await dispatchPaymentConfirmedEmail(this.db, this.config.env, {
          paymentId: payment.paymentId,
          enrollmentId: payment.enrollmentId,
          amountVnd: payment.amountVnd,
          creditUnits: payment.creditUnits,
          reference: payment.reference,
          confirmationSourceLabel: 'Đối soát chuyển khoản bởi quản trị viên',
        });
      }
    }
    return result;
  }

  private async notifyConfirmedPayment(
    tx: SqlClient,
    enrollmentId: string,
    paymentId: string,
    creditUnits: number,
    now: Date,
  ): Promise<string | null> {
    const enrollment = (
      await tx.query<{ student_id: string }>('SELECT student_id FROM enrollments WHERE id=$1', [
        enrollmentId,
      ])
    ).rows[0];
    if (!enrollment) return null;
    await deliverNotificationAndEmail(tx, {
      userId: enrollment.student_id,
      dedupeKey: `payment:${paymentId}:confirmed:${enrollment.student_id}`,
      title: 'Đã xác nhận học phí',
      body: `Khoản thanh toán ${creditUnits} buổi học đã được xác nhận và cộng vào số buổi còn lại của bạn.`,
      templateKey: 'payment.confirmed',
      category: 'billing',
      actionUrl: `/student/hoc-phi?ho-so=${enrollmentId}`,
      entityType: 'enrollment',
      entityId: enrollmentId,
      payload: { payment_id: paymentId, credit_units: creditUnits },
      now,
    });
    return enrollment.student_id;
  }

  verifyLegacyLot(
    actor: Actor,
    paymentId: string,
    input: z.infer<typeof lotVerificationInput>,
  ): Promise<CreditLotRow> {
    requirePermission(actor, 'billing.manage');
    return this.db.transaction(async (tx) => {
      const meta = required(await this.repo.findPaymentMeta(tx, paymentId));
      await enrollmentFor(tx, actor, meta.enrollment_id, 'billing', true);
      const payment = required(await this.repo.lockPaymentForVerification(tx, paymentId));
      checkVersion(payment.version, input.version);
      if (payment.status !== 'confirmed') {
        throw new AppError(409, 'INVALID_STATE');
      }
      const existingLot = await this.repo.findLotByPaymentId(tx, payment.id);
      if (existingLot && existingLot.lot_source === 'confirmed_payment') {
        throw new AppError(409, 'INVALID_STATE');
      }
      const verified = existingLot
        ? await this.repo.verifyLot(tx, existingLot.id)
        : await this.repo.insertVerifiedLot(tx, {
            id: payment.id,
            enrollment_id: payment.enrollment_id,
            credit_units: payment.credit_units,
            amount_vnd: payment.amount_vnd,
            confirmed_at: payment.confirmed_at ?? payment.created_at,
          });
      await appendAudit(tx, actor, 'payment_lot.verified', 'payment', payment.id, {
        reason: input.reason,
        version: payment.version,
      });
      return verified;
    });
  }
}
