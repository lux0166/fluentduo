import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithAnyPermission, isAdminWithPermission } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import {
  AppConfig,
  SANDBOX_BILLING_BANK_ACCOUNT,
  SANDBOX_BILLING_BANK_ACCOUNT_NAME,
  SANDBOX_BILLING_BANK_BIN,
} from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import {
  dispatchPaymentConfirmedEmail,
  isTransactionalEmailEnabled,
} from '../../shared/email/transactional-email';
import { Pagination } from '../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { RealtimeBusService } from '../../shared/realtime/realtime-bus.service';
import { enrollmentFor } from '../academics/academics.public';
import { checkFirstPurchaseOrder, firstPurchaseBooking } from '../academics/first-purchase.policy';
import { appendAudit } from '../audit/audit.public';
import { PlatformSettingsService } from '../admin/platform-settings.service';
import { AvailabilityRepository } from '../scheduling/availability.repository';
import type {
  demoCardCheckoutInput,
  paymentOrderCancelInput,
  paymentOrderInput,
  paymentOrderOutput,
  paymentOrderQuery,
} from './billing.dto';
import {
  buildVietQrPayload,
  computeOrderAmountVnd,
  DEFAULT_PAYMENT_ORDER_UNITS,
  evaluateDemoCardPayment,
  generateOrderCode,
  MAX_PAYMENT_ORDER_UNITS,
  MIN_PAYMENT_ORDER_UNITS,
} from './payment.policy';
import type { GatewayProvider } from './payment.policy';
import { PCE_PAYMENT_SETTLED_TRIGGER, type PaidEnrollmentPceTrigger } from './billing.public';
import { GatewayAdapterRegistry } from './gateways/payment-gateway.adapter';
import { PaymentOrdersRepository } from './payment-orders.repository';
import type { PaymentOrderRow } from './payment-orders.repository';
import { VouchersService, releaseVoucherRedemptionForOrderInTx } from './vouchers.service';
import { WebhookReconciliationService } from './webhook-reconciliation.service';

export type PaymentOrderDto = z.infer<typeof paymentOrderOutput>;

export function isVietQrGatewayProvider(provider: string): boolean {
  return provider === 'vietqr_sepay' || provider === 'vietqr_sandbox';
}

export function canCancelPaymentOrder(actor: Actor, enrollmentStudentId: string): boolean {
  return (
    isAdminWithPermission(actor, 'billing.manage') ||
    (actor.roles.includes('student') && actor.id === enrollmentStudentId)
  );
}

export function toPaymentOrderDto(
  row: Omit<
    PaymentOrderRow,
    'gateway_provider' | 'checkout_url' | 'voucher_code' | 'discount_vnd'
  > &
    Partial<
      Pick<PaymentOrderRow, 'gateway_provider' | 'checkout_url' | 'voucher_code' | 'discount_vnd'>
    >,
  canCancel = true,
  sandboxCheckoutEnabled?: boolean,
  isProduction = false,
): PaymentOrderDto {
  const gatewayProvider = row.gateway_provider ?? (row.provider as GatewayProvider);
  const isVietQr = isVietQrGatewayProvider(gatewayProvider);
  const isBlockedProdPlaceholder =
    isProduction && row.account_number.trim() === SANDBOX_BILLING_BANK_ACCOUNT;
  const hasValidVietQrBank =
    isVietQr &&
    !isBlockedProdPlaceholder &&
    /^\d{6}$/.test(row.bank_bin) &&
    /^[A-Z0-9]{6,24}$/.test(row.account_number);
  return {
    ...row,
    gateway_provider: gatewayProvider,
    checkout_url: row.checkout_url ?? null,
    voucher_code: row.voucher_code ?? null,
    discount_vnd: row.discount_vnd ?? 0,
    bank_bin: hasValidVietQrBank ? row.bank_bin : '',
    account_number: hasValidVietQrBank ? row.account_number : '',
    account_name: hasValidVietQrBank ? row.account_name : '',
    can_cancel: row.status === 'pending' && canCancel,
    ...(sandboxCheckoutEnabled !== undefined && {
      sandbox_checkout_available:
        row.status === 'pending' && row.provider === 'vietqr_sandbox' && sandboxCheckoutEnabled,
    }),
    qr_payload: hasValidVietQrBank
      ? buildVietQrPayload({
          bankBin: row.bank_bin,
          accountNumber: row.account_number,
          amountVnd: row.amount_vnd,
          orderCode: row.order_code,
        })
      : '',
    transfer_content: row.order_code,
  };
}

@Injectable()
export class PaymentOrdersService {
  private readonly logger = new Logger(PaymentOrdersService.name);

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(PaymentOrdersRepository) private readonly repo: PaymentOrdersRepository,
    @Optional()
    @Inject(AvailabilityRepository)
    private readonly availability: AvailabilityRepository = new AvailabilityRepository(),
    @Optional()
    @Inject(WebhookReconciliationService)
    private readonly webhooks?: WebhookReconciliationService,
    @Optional()
    @Inject(PlatformSettingsService)
    private readonly platformSettings?: PlatformSettingsService,
    @Optional()
    @Inject(VouchersService)
    private readonly vouchers?: VouchersService,
    @Optional()
    @Inject(GatewayAdapterRegistry)
    private readonly gateways: GatewayAdapterRegistry = new GatewayAdapterRegistry(),
    @Optional()
    @Inject(RealtimeBusService)
    private readonly realtime?: RealtimeBusService,
    @Optional()
    @Inject(PCE_PAYMENT_SETTLED_TRIGGER)
    private readonly pcePaymentTrigger?: PaidEnrollmentPceTrigger,
  ) {}

  private isSandboxCheckoutEnabled(): boolean {
    return (
      this.config.env.NODE_ENV !== 'production' &&
      this.config.env.BILLING_WEBHOOK_PROVIDER === 'vietqr_sandbox'
    );
  }

  private isProduction(): boolean {
    return this.config.env.NODE_ENV === 'production';
  }

  private isCollectionEnabled(): boolean {
    return this.config.env.BILLING_COLLECTION_ENABLED !== false;
  }

  private resolveVietQrBankConfig(
    vietqrBank?: {
      bank_bin?: string | undefined;
      bank_account?: string | undefined;
      bank_account_name?: string | undefined;
    } | null,
  ): { bankBin: string; accountNumber: string; accountName: string } | null {
    const isProduction = this.isProduction();
    const bankBin =
      vietqrBank?.bank_bin?.trim() ||
      this.config.env.BILLING_BANK_BIN?.trim() ||
      (isProduction ? '' : SANDBOX_BILLING_BANK_BIN);
    const accountNumber =
      vietqrBank?.bank_account?.trim() ||
      this.config.env.BILLING_BANK_ACCOUNT?.trim() ||
      (isProduction ? '' : SANDBOX_BILLING_BANK_ACCOUNT);
    const accountName =
      vietqrBank?.bank_account_name?.trim() ||
      this.config.env.BILLING_BANK_ACCOUNT_NAME?.trim() ||
      (isProduction ? '' : SANDBOX_BILLING_BANK_ACCOUNT_NAME);
    if (
      !/^\d{6}$/.test(bankBin) ||
      !/^[A-Z0-9]{6,24}$/.test(accountNumber) ||
      !accountName ||
      (isProduction && accountNumber === SANDBOX_BILLING_BANK_ACCOUNT)
    ) {
      return null;
    }
    return { bankBin, accountNumber, accountName };
  }

  private async resolveBillingCapabilities(): Promise<{
    collectionEnabled: boolean;
    vietqrBank: { bankBin: string; accountNumber: string; accountName: string } | null;
    availableGateways: GatewayProvider[];
  }> {
    if (!this.isCollectionEnabled()) {
      return {
        collectionEnabled: false,
        vietqrBank: null,
        availableGateways: [],
      };
    }
    const rawBank = await this.platformSettings?.getVietQrBankConfig();
    const vietqrBank = this.resolveVietQrBankConfig(rawBank);
    const availableGateways: GatewayProvider[] = [];
    if (vietqrBank) {
      const vietqrProvider: GatewayProvider =
        this.config.env.BILLING_WEBHOOK_PROVIDER ?? 'vietqr_sandbox';
      if (!this.isProduction() || vietqrProvider !== 'vietqr_sandbox') {
        availableGateways.push(vietqrProvider);
      }
    }
    if (!this.isProduction()) {
      for (const external of this.gateways.listEnabledExternalGateways()) {
        availableGateways.push(external);
      }
    }
    return {
      collectionEnabled: true,
      vietqrBank,
      availableGateways,
    };
  }

  async quote(actor: Actor, enrollmentId: string, units?: number, voucherCode?: string) {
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
    const enrollment = await enrollmentFor(this.db, actor, enrollmentId, 'billing');
    const purchase = await firstPurchaseBooking(this.db, enrollment.id);
    const capabilities = await this.resolveBillingCapabilities();
    const creditUnits =
      units ??
      (purchase && !purchase.paid
        ? enrollment.package_units_snapshot
        : Math.min(DEFAULT_PAYMENT_ORDER_UNITS, enrollment.package_units_snapshot));
    const limits = {
      credit_units: creditUnits,
      min_credit_units: MIN_PAYMENT_ORDER_UNITS,
      max_credit_units: MAX_PAYMENT_ORDER_UNITS,
      can_choose_credit_units:
        enrollment.status !== 'closed' &&
        capabilities.collectionEnabled &&
        capabilities.availableGateways.length > 0,
      collection_enabled: capabilities.collectionEnabled,
      available_gateways: capabilities.availableGateways,
    };
    try {
      if (enrollment.status === 'closed') throw new AppError(409, 'ENROLLMENT_CLOSED');
      if (!capabilities.collectionEnabled) {
        throw new AppError(503, 'BILLING_COLLECTION_DISABLED');
      }
      if (capabilities.availableGateways.length === 0) {
        throw new AppError(503, 'BILLING_BANK_NOT_CONFIGURED');
      }
      const policyConfig = await this.platformSettings?.getSchedulingPolicy();
      const firstPurchase = await checkFirstPurchaseOrder(
        this.db,
        this.availability,
        enrollment,
        this.clock.now(),
        purchase,
        false,
        this.config.env.MEETING_LINK_PROVIDER !== 'manual',
        policyConfig,
      );
      const grossAmountVnd = computeOrderAmountVnd(
        enrollment.agreed_price_vnd,
        enrollment.package_units_snapshot,
        creditUnits,
      );
      let finalAmountVnd = grossAmountVnd;
      let discountVnd = 0;
      let resolvedVoucherCode: string | null = null;
      let voucherBlockedCode: string | null = null;
      if (voucherCode && this.vouchers) {
        const preview = await this.vouchers.previewDiscount(this.db, {
          code: voucherCode,
          courseId: enrollment.course_id,
          grossAmountVnd,
          now: this.clock.now(),
        });
        if (preview.valid) {
          finalAmountVnd = preview.final_amount_vnd;
          discountVnd = preview.discount_vnd;
          resolvedVoucherCode = preview.code;
        } else {
          voucherBlockedCode = preview.blocked_code;
        }
      }
      return {
        ...limits,
        ...(firstPurchase && { qr_valid_minutes: this.config.env.BILLING_ORDER_TTL_MINUTES }),
        available: true,
        blocked_code: null,
        amount_vnd: finalAmountVnd,
        gross_amount_vnd: grossAmountVnd,
        discount_vnd: discountVnd,
        voucher_code: resolvedVoucherCode,
        voucher_blocked_code: voucherBlockedCode,
      };
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      return {
        ...limits,
        available: false,
        blocked_code: error.code,
        amount_vnd: null,
        gross_amount_vnd: null,
        discount_vnd: 0,
        voucher_code: null,
        voucher_blocked_code: null,
      };
    }
  }

  create(actor: Actor, input: z.infer<typeof paymentOrderInput>, key: unknown) {
    const canManage = isAdminWithPermission(actor, 'billing.manage');
    if (!canManage && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    if (!this.isCollectionEnabled()) {
      throw new AppError(503, 'BILLING_COLLECTION_DISABLED');
    }
    return this.idem.execute(
      actor,
      'POST /payment-orders',
      key,
      input,
      async (tx) => {
        const vietqrBank = await this.platformSettings?.getVietQrBankConfig();
        const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'billing', true);
        if (!canManage && enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        if (enrollment.status === 'closed') throw new AppError(409, 'ENROLLMENT_CLOSED');
        const now = this.clock.now();
        const policyConfig = await this.platformSettings?.getSchedulingPolicy();
        const firstPurchase = await checkFirstPurchaseOrder(
          tx,
          this.availability,
          enrollment,
          now,
          await firstPurchaseBooking(tx, enrollment.id),
          true,
          this.config.env.MEETING_LINK_PROVIDER !== 'manual',
          policyConfig,
        );
        const grossAmountVnd = computeOrderAmountVnd(
          enrollment.agreed_price_vnd,
          enrollment.package_units_snapshot,
          input.credit_units,
        );
        let amountVnd = grossAmountVnd;
        let discountVnd = 0;
        let voucherId: string | null = null;
        let voucherCode: string | null = null;
        if (input.voucher_code) {
          if (!this.vouchers) {
            throw new AppError(500, 'VOUCHERS_UNAVAILABLE');
          }
          const claimed = await this.vouchers.claimVoucherInTx(tx, {
            code: input.voucher_code,
            courseId: enrollment.course_id,
            grossAmountVnd,
            now,
          });
          amountVnd = claimed.final_amount_vnd;
          discountVnd = claimed.discount_vnd;
          voucherId = claimed.voucher.id;
          voucherCode = claimed.voucher.code;
        }
        const expiresAt = new Date(
          now.getTime() + this.config.env.BILLING_ORDER_TTL_MINUTES * 60_000,
        );
        const gatewayProvider = input.gateway_provider ?? this.config.env.BILLING_WEBHOOK_PROVIDER;
        if (this.isProduction() && gatewayProvider === 'vietqr_sandbox') {
          throw new AppError(422, 'VALIDATION_FAILED');
        }
        const isVietQr = isVietQrGatewayProvider(gatewayProvider);
        const resolvedBank = this.resolveVietQrBankConfig(vietqrBank);
        if (isVietQr && !resolvedBank) {
          throw new AppError(503, 'BILLING_BANK_NOT_CONFIGURED');
        }
        if (
          !isVietQr &&
          (this.isProduction() || !this.gateways.isGatewayCheckoutEnabled(gatewayProvider))
        ) {
          throw new AppError(503, 'GATEWAY_NOT_ENABLED');
        }
        const orderCode = generateOrderCode(12);
        const adapter = this.gateways.getAdapter(gatewayProvider);
        const checkoutUrl = !isVietQr
          ? (adapter?.buildCheckoutUrl({
              orderId: orderCode,
              orderCode,
              amountVnd,
              creditUnits: input.credit_units,
              expiresAt,
              appOrigin: this.config.env.APP_ORIGIN,
            }) ?? null)
          : null;
        if (!isVietQr && !checkoutUrl) {
          throw new AppError(503, 'GATEWAY_NOT_ENABLED');
        }
        const row = await this.repo.create(tx, {
          enrollment_id: enrollment.id,
          created_by: actor.id,
          provider: gatewayProvider,
          gateway_provider: gatewayProvider,
          checkout_url: checkoutUrl,
          voucher_code: voucherCode,
          discount_vnd: discountVnd,
          order_code: orderCode,
          bank_bin: resolvedBank?.bankBin ?? SANDBOX_BILLING_BANK_BIN,
          account_number: resolvedBank?.accountNumber ?? 'GATEWAY000',
          account_name: resolvedBank?.accountName ?? gatewayProvider.toUpperCase(),
          amount_vnd: amountVnd,
          credit_units: input.credit_units,
          expires_at: expiresAt,
          created_at: now,
        });
        if (voucherId && this.vouchers) {
          await this.vouchers.recordRedemptionInTx(tx, {
            voucherId,
            orderId: row.id,
            studentId: enrollment.student_id,
            discountVnd,
            now,
          });
        }
        if (firstPurchase) {
          await tx.query(
            'INSERT INTO first_purchase_order_mentors(order_id,mentor_id) VALUES($1,$2)',
            [row.id, enrollment.mentor_id],
          );
        }
        await appendAudit(tx, actor, 'payment_order.created', 'payment_order', row.id, {
          status: row.status,
          version: row.version,
          ...(voucherCode ? { voucher_code: voucherCode, discount_vnd: discountVnd } : {}),
          gateway_provider: gatewayProvider,
        });
        return {
          status: 201,
          body: toPaymentOrderDto(row, true, this.isSandboxCheckoutEnabled(), this.isProduction()),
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

  async list(actor: Actor, input: z.infer<typeof paymentOrderQuery>) {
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
      const scope = `payment_orders:${actor.id}:${input.enrollment_id ?? ''}:${input.status ?? ''}`;
      const cursor = this.pages.read(input.cursor, scope);
      const rows = await this.repo.list(tx, actor, {
        enrollment_id: input.enrollment_id,
        status: input.status,
        cursor_created_at: cursor?.created_at ?? null,
        cursor_id: cursor?.id ?? null,
        limit: input.limit,
        now: this.clock.now(),
      });
      return this.pages.page(
        rows.map(({ enrollment_student_id, ...row }) =>
          toPaymentOrderDto(
            row,
            canCancelPaymentOrder(actor, enrollment_student_id),
            this.isSandboxCheckoutEnabled(),
            this.isProduction(),
          ),
        ),
        input.limit,
        scope,
      );
    });
  }

  async get(actor: Actor, orderId: string): Promise<PaymentOrderDto> {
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
      const row = required(await this.repo.findById(tx, orderId, this.clock.now(), false));
      const enrollment = await enrollmentFor(tx, actor, row.enrollment_id, 'billing');
      return toPaymentOrderDto(
        row,
        canCancelPaymentOrder(actor, enrollment.student_id),
        this.isSandboxCheckoutEnabled(),
        this.isProduction(),
      );
    });
  }

  cancel(
    actor: Actor,
    orderId: string,
    input: z.infer<typeof paymentOrderCancelInput>,
    key: unknown,
  ) {
    const canManage = isAdminWithPermission(actor, 'billing.manage');
    if (!canManage && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.idem.execute(
      actor,
      `POST /payment-orders/${orderId}/cancellations`,
      key,
      input,
      async (tx) => {
        const enrollmentId = await this.repo.findEnrollmentId(tx, orderId);
        const enrollment = await enrollmentFor(tx, actor, enrollmentId, 'billing', true);
        if (!canManage && enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        const now = this.clock.now();
        const order = required(await this.repo.findById(tx, orderId, now, true));
        checkVersion(order.version, input.version);
        if (order.status !== 'pending') {
          throw new AppError(409, 'INVALID_STATE');
        }
        const updated = await this.repo.markCancelled(tx, order.id, now);
        await releaseVoucherRedemptionForOrderInTx(tx, order.id, now);
        await appendAudit(tx, actor, 'payment_order.cancelled', 'payment_order', order.id, {
          status: updated.status,
          reason: input.reason,
          version: updated.version,
        });
        return {
          status: 200,
          body: toPaymentOrderDto(
            updated,
            true,
            this.isSandboxCheckoutEnabled(),
            this.isProduction(),
          ),
        };
      },
      async (tx) => {
        const canManageReplay = isAdminWithPermission(actor, 'billing.manage');
        if (!canManageReplay && !actor.roles.includes('student')) {
          throw new AppError(403, 'FORBIDDEN');
        }
        const enrollmentId = await this.repo.findEnrollmentId(tx, orderId);
        const enrollment = await enrollmentFor(tx, actor, enrollmentId, 'billing', true);
        if (!canManageReplay && enrollment.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );
  }

  demoCheckout(
    actor: Actor,
    orderId: string,
    input: z.infer<typeof demoCardCheckoutInput>,
    key: unknown,
  ) {
    if (!this.isSandboxCheckoutEnabled() || !this.webhooks) {
      throw new AppError(404, 'NOT_FOUND');
    }
    const webhooks = this.webhooks;
    const canManage = isAdminWithPermission(actor, 'billing.manage');
    if (!canManage && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const postCommit: {
      checkout: {
        studentId: string;
        orderId: string;
        orderCode: string;
        enrollmentId: string;
        paymentId: string;
        amountVnd: number;
        creditUnits: number;
        reference: string;
      } | null;
    } = { checkout: null };
    return this.idem
      .execute(
        actor,
        `POST /payment-orders/${orderId}/demo-checkout`,
        key,
        input,
        async (tx) => {
          const enrollmentId = await this.repo.findEnrollmentId(tx, orderId);
          const enrollment = await enrollmentFor(tx, actor, enrollmentId, 'billing', true);
          if (!canManage && enrollment.student_id !== actor.id) {
            throw new AppError(404, 'NOT_FOUND');
          }
          const now = this.clock.now();
          const order = required(await this.repo.findById(tx, orderId, now, true));
          checkVersion(order.version, input.version);
          if (order.status !== 'pending') {
            throw new AppError(409, 'INVALID_STATE');
          }
          if (order.provider !== 'vietqr_sandbox') {
            throw new AppError(404, 'NOT_FOUND');
          }
          const evaluated = evaluateDemoCardPayment(
            {
              cardNumber: input.card_number,
              cardholderName: input.cardholder_name,
              expiry: input.expiry,
              cvv: input.cvv,
            },
            now,
          );
          if (evaluated.outcome === 'declined') {
            throw new AppError(422, 'DEMO_CARD_DECLINED');
          }
          const amountVnd =
            evaluated.outcome === 'amount_mismatch'
              ? order.amount_vnd > 1000
                ? order.amount_vnd - 1000
                : order.amount_vnd + 1000
              : order.amount_vnd;
          const providerTxId = `DEMO-${order.order_code}-${randomUUID().slice(0, 8).toUpperCase()}`;
          const webhookInput = {
            provider_tx_id: providerTxId,
            account_number: order.account_number,
            transfer_direction: 'in' as const,
            currency: 'VND',
            amount_vnd: amountVnd,
            transfer_content: `DEMO CARD ${order.order_code}`,
            occurred_at: now.toISOString(),
          };
          const receipt = await webhooks.receiveWebhookInTx(
            tx,
            'vietqr_sandbox',
            'sandbox_fixture',
            webhookInput,
            {
              ...webhookInput,
              demo_card_last4: evaluated.last4,
              demo_scenario: evaluated.outcome,
            },
          );
          const updated = required(await this.repo.findById(tx, orderId, now, false));
          await appendAudit(tx, actor, 'payment_order.demo_checkout', 'payment_order', order.id, {
            status: updated.status,
            version: updated.version,
            mode: evaluated.outcome,
          });
          if (receipt.status === 'matched' && receipt.payment_id) {
            postCommit.checkout = {
              studentId: enrollment.student_id,
              orderId: order.id,
              orderCode: order.order_code,
              paymentId: receipt.payment_id,
              enrollmentId: order.enrollment_id,
              amountVnd: order.amount_vnd,
              creditUnits: order.credit_units,
              reference: `WEBHOOK:vietqr_sandbox:${providerTxId}`,
            };
          }
          return {
            status: 200,
            body: {
              order: toPaymentOrderDto(
                updated,
                canCancelPaymentOrder(actor, enrollment.student_id),
                this.isSandboxCheckoutEnabled(),
                this.isProduction(),
              ),
              webhook_event: receipt,
              scenario: evaluated.outcome,
            },
          };
        },
        async (tx) => {
          if (!this.isSandboxCheckoutEnabled()) {
            throw new AppError(404, 'NOT_FOUND');
          }
          const canManageReplay = isAdminWithPermission(actor, 'billing.manage');
          if (!canManageReplay && !actor.roles.includes('student')) {
            throw new AppError(403, 'FORBIDDEN');
          }
          const enrollmentId = await this.repo.findEnrollmentId(tx, orderId);
          const enrollment = await enrollmentFor(tx, actor, enrollmentId, 'billing', true);
          if (!canManageReplay && enrollment.student_id !== actor.id) {
            throw new AppError(404, 'NOT_FOUND');
          }
        },
      )
      .then(async (result) => {
        if (postCommit.checkout) {
          const payment = postCommit.checkout;
          if (payment.amountVnd > 0 && this.pcePaymentTrigger) {
            try {
              await this.pcePaymentTrigger.onPaidEnrollmentSettled(
                payment.enrollmentId,
                payment.studentId,
              );
            } catch (error) {
              this.logger.warn(
                `Non-blocking post-payment PCE sync failed for enrollment ${payment.enrollmentId}: ${error instanceof Error ? error.message : 'unknown'}`,
              );
            }
          }
          if (this.realtime) {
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
              confirmationSourceLabel: 'Thanh toán thẻ Sandbox',
            });
          }
        }
        return result;
      });
  }
}
