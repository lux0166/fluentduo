import { z } from 'zod';
import { id, instant, pageInput, text, version } from '../../bootstrap/input';
import {
  GATEWAY_PROVIDERS,
  MIN_PAYMENT_ORDER_UNITS,
  MAX_PAYMENT_ORDER_UNITS,
} from './payment.policy';

const count = z.number().int().nonnegative();
const money = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const gatewayProviderSchema = z.enum(GATEWAY_PROVIDERS);
export const voucherCodeSchema = z
  .string()
  .trim()
  .min(2)
  .max(40)
  .regex(/^[A-Za-z0-9_-]+$/);

export const paymentInput = z
  .object({
    enrollment_id: id,
    amount_vnd: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    credit_units: z.number().int().min(1).max(1000),
    method: z.enum(['cash', 'bank_transfer', 'complimentary']),
    reference: text(200),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.method === 'complimentary' && value.amount_vnd !== 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['amount_vnd'],
        message: 'Giao dịch tặng / miễn phí phải có số tiền bằng 0 VND.',
      });
    } else if (value.method !== 'complimentary' && value.amount_vnd < 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['amount_vnd'],
        message: 'Số tiền thanh toán phải lớn hơn 0 VND.',
      });
    }
  });
export const paymentAction = z.object({ version, reason: text(1000) }).strict();
export const paymentQuery = pageInput
  .extend({
    enrollment_id: id.optional(),
    status: z.enum(['pending', 'confirmed', 'voided']).optional(),
  })
  .strict();

export const paymentOrderStatusSchema = z.enum(['pending', 'paid', 'expired', 'cancelled']);
export const paymentOrderInput = z
  .object({
    enrollment_id: id,
    credit_units: z.number().int().min(MIN_PAYMENT_ORDER_UNITS).max(MAX_PAYMENT_ORDER_UNITS),
    voucher_code: voucherCodeSchema.optional(),
    gateway_provider: gatewayProviderSchema.optional(),
  })
  .strict();
export const paymentOrderQuery = pageInput
  .extend({
    enrollment_id: id.optional(),
    status: paymentOrderStatusSchema.optional(),
  })
  .strict();
export const paymentOrderCancelInput = z.object({ version, reason: text(1000) }).strict();
export const paymentOrderQuoteQuery = z
  .object({
    credit_units: z.coerce
      .number()
      .int()
      .min(MIN_PAYMENT_ORDER_UNITS)
      .max(MAX_PAYMENT_ORDER_UNITS)
      .optional(),
    voucher_code: voucherCodeSchema.optional(),
  })
  .strict();
export const paymentOrderQuoteOutput = z
  .object({
    qr_valid_minutes: z.number().int().positive().optional(),
    available: z.boolean(),
    can_choose_credit_units: z.boolean(),
    blocked_code: z.string().nullable(),
    amount_vnd: money.nullable(),
    gross_amount_vnd: money.nullable().optional(),
    discount_vnd: money.optional(),
    voucher_code: z.string().nullable().optional(),
    voucher_blocked_code: z.string().nullable().optional(),
    collection_enabled: z.boolean().optional(),
    available_gateways: z.array(gatewayProviderSchema).optional(),
    credit_units: count,
    min_credit_units: count,
    max_credit_units: count,
  })
  .strict();
export const paymentOrderOutput = z
  .object({
    id,
    enrollment_id: id,
    created_by: id,
    provider: z.string(),
    gateway_provider: gatewayProviderSchema,
    checkout_url: z.string().nullable(),
    voucher_code: z.string().nullable(),
    discount_vnd: money,
    order_code: z.string(),
    bank_bin: z.string(),
    account_number: z.string(),
    account_name: z.string(),
    amount_vnd: money,
    credit_units: count,
    status: paymentOrderStatusSchema,
    can_cancel: z.boolean().optional(),
    sandbox_checkout_available: z.boolean().optional(),
    payment_id: id.nullable(),
    qr_payload: z.string(),
    transfer_content: z.string(),
    expires_at: instant,
    paid_at: instant.nullable(),
    cancelled_at: instant.nullable(),
    version,
    created_at: instant,
  })
  .strict();

export const demoCardCheckoutInput = z
  .object({
    version,
    card_number: text(32),
    cardholder_name: text(80),
    expiry: z
      .string()
      .trim()
      .regex(/^(0[1-9]|1[0-2])\/\d{2}$/),
    cvv: z
      .string()
      .trim()
      .regex(/^\d{3}$/),
  })
  .strict();

export const webhookEventStatusSchema = z.enum([
  'received',
  'matched',
  'needs_review',
  'reconciled',
  'ignored',
]);
export const webhookPayloadInput = z
  .object({
    provider_tx_id: text(128),
    account_number: text(64),
    transfer_direction: z.enum(['in', 'out']),
    currency: text(16),
    amount_vnd: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    transfer_content: z.string().max(1000).default(''),
    occurred_at: instant,
  })
  .passthrough();
export const webhookEventQuery = pageInput
  .extend({
    status: webhookEventStatusSchema.optional(),
  })
  .strict();
export const webhookResolutionInput = z
  .object({
    action: z.enum(['reconcile', 'ignore']),
    order_id: id.optional(),
    learner_consented_to_mentor_change: z.literal(true).optional(),
    version,
    reason: text(1000),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.action === 'reconcile' && !data.order_id) {
      ctx.addIssue({
        code: 'custom',
        path: ['order_id'],
        message: 'order_id is required when action is reconcile',
      });
    }
  });
export const webhookReceiptOutput = z
  .object({
    id,
    status: webhookEventStatusSchema,
    duplicate: z.boolean(),
    order_id: id.nullable(),
    payment_id: id.nullable(),
    exception_code: z.string().nullable(),
  })
  .strict();
export const demoCardCheckoutOutput = z
  .object({
    order: paymentOrderOutput,
    webhook_event: webhookReceiptOutput,
    scenario: z.enum(['approved', 'amount_mismatch']),
  })
  .strict();
export const webhookEventOutput = z
  .object({
    id,
    provider: z.string(),
    account_number: z.string(),
    provider_tx_id: z.string(),
    amount_vnd: money,
    transfer_content: z.string(),
    occurred_at: instant,
    status: webhookEventStatusSchema,
    verification_mode: z.enum(['live_hmac', 'sandbox_fixture']),
    exception_code: z.string().nullable(),
    order_id: id.nullable(),
    payment_id: id.nullable(),
    reconciled_by: id.nullable(),
    reconciled_at: instant.nullable(),
    reconciliation_note: z.string().nullable(),
    version,
    received_at: instant,
  })
  .strict();

export const lotVerificationInput = z.object({ version, reason: text(1000) }).strict();
export const detailedCreditBalanceOutput = z
  .object({
    available: count,
    lesson_reserved: count,
    refund_held: count,
    consumed: count,
    refunded: count,
  })
  .strict();
export const creditLotOutput = z
  .object({
    id,
    payment_id: id,
    enrollment_id: id,
    total_units: count,
    remaining_units: count,
    held_units: count,
    refunded_units: count,
    expired_units: count,
    transferred_units: count,
    expires_at: instant.nullable(),
    amount_vnd: money,
    lot_source: z.enum(['confirmed_payment', 'legacy_unreconciled']),
    payment_reference: z.string(),
    payment_method: z.enum(['cash', 'bank_transfer', 'complimentary']),
    confirmation_source: z.enum(['manual_admin', 'webhook_auto', 'reconcile_admin']),
    payment_version: version,
    created_at: instant,
  })
  .strict();
export const creditLotsOutput = z
  .object({
    enrollment_id: id,
    legacy_blocked: z.boolean(),
    blocking_payment_ids: z.array(id),
    balance: detailedCreditBalanceOutput,
    lots: z.array(creditLotOutput),
  })
  .strict();

export const refundStatusSchema = z.enum([
  'pending',
  'approved',
  'reconciliation_required',
  'rejected',
  'cancelled',
  'paid',
]);
export const refundQuoteQuery = z
  .object({
    units: z.coerce.number().int().min(1).max(1000).optional(),
  })
  .strict();
export const refundAllocationOutput = z
  .object({
    lot_id: id,
    payment_id: id,
    units: count,
    amount_vnd: money,
  })
  .strict();
export const refundQuoteOutput = z
  .object({
    enrollment_id: id,
    requested_units: count,
    max_refundable_units: count,
    amount_vnd: money,
    legacy_blocked: z.boolean(),
    blocking_payment_ids: z.array(id),
    balance: detailedCreditBalanceOutput,
    allocations: z.array(refundAllocationOutput),
  })
  .strict();
export const refundCreateInput = z
  .object({
    enrollment_id: id,
    units: z.number().int().min(1).max(1000),
    reason: text(2000),
    bank_bin: text(20).optional(),
    bank_name: text(120).optional(),
    bank_account_number: text(64).optional(),
    bank_account_holder: text(120).optional(),
  })
  .strict();
export const refundQuery = pageInput
  .extend({
    enrollment_id: id.optional(),
    status: refundStatusSchema.optional(),
  })
  .strict();
export const refundActionInput = z.object({ version, reason: text(1000) }).strict();
export const refundSettlementInput = z
  .object({
    version,
    payout_reference: text(128),
    reason: text(1000),
  })
  .strict();
export const refundRequestOutput = z
  .object({
    id,
    enrollment_id: id,
    requested_by: id,
    units: count,
    amount_vnd: money,
    reason: z.string(),
    status: refundStatusSchema,
    reviewed_by: id.nullable(),
    reviewed_at: instant.nullable(),
    review_note: z.string().nullable(),
    paid_by: id.nullable(),
    paid_at: instant.nullable(),
    payout_reference: z.string().nullable(),
    bank_bin: z.string().nullable(),
    bank_name: z.string().nullable(),
    bank_account_number: z.string().nullable(),
    bank_account_holder: z.string().nullable(),
    version,
    created_at: instant,
    student_display_name: z.string().optional(),
    allocations: z.array(refundAllocationOutput),
  })
  .strict();
export const refundWithBalanceOutput = refundRequestOutput
  .extend({
    balance: detailedCreditBalanceOutput,
  })
  .strict();

export const periodMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const payrollRunStatusSchema = z.enum(['draft', 'approved', 'paid']);
export const payrollPayoutStatusSchema = z.enum(['pending', 'paid']);

export const payrollRunCreateInput = z
  .object({
    period_month: periodMonthSchema,
    no_show_pay_ratio: z.number().min(0).max(1).default(0.5),
    late_cancel_pay_ratio: z.number().min(0).max(1).default(0.5),
  })
  .strict();

export const payrollRunQuery = pageInput
  .extend({
    status: payrollRunStatusSchema.optional(),
  })
  .strict();

export const payrollItemAdjustmentInput = z
  .object({
    bonus_vnd: money.optional(),
    deduction_vnd: money.optional(),
    adjustment_note: z
      .string()
      .trim()
      .max(1000)
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    version: version.optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.bonus_vnd !== undefined || v.deduction_vnd !== undefined || v.adjustment_note !== undefined,
  );

export const payrollRunApproveInput = z
  .object({
    version: version.optional(),
    note: text(1000).optional(),
  })
  .strict();

export const payrollItemSettleInput = z
  .object({
    payout_reference: text(128),
    version: version.optional(),
  })
  .strict();

export const payrollItemOutput = z
  .object({
    id,
    run_id: id,
    teacher_id: id,
    teacher_display_name: z.string(),
    teacher_status: z.string(),
    completed_lessons: count,
    student_noshow_lessons: count,
    late_cancel_lessons: count,
    taught_hours: z.number().nonnegative().max(Number.MAX_SAFE_INTEGER),
    hourly_rate_snapshot_vnd: money,
    base_payout_vnd: money,
    noshow_payout_vnd: money,
    bonus_vnd: money,
    deduction_vnd: money,
    adjustment_note: z.string().nullable(),
    final_payout_vnd: money,
    payout_status: payrollPayoutStatusSchema,
    payout_reference: z.string().nullable(),
    paid_at: instant.nullable(),
    version,
    bank_bin: z.string().nullable(),
    bank_name: z.string().nullable(),
    bank_account_number: z.string().nullable(),
    bank_account_holder: z.string().nullable(),
    run_status: payrollRunStatusSchema.optional(),
  })
  .strict();

export const payrollRunOutput = z
  .object({
    id,
    period_month: periodMonthSchema,
    status: payrollRunStatusSchema,
    no_show_pay_ratio: z.number().min(0).max(1),
    late_cancel_pay_ratio: z.number().min(0).max(1),
    total_payout_vnd: money,
    approved_by: id.nullable(),
    approved_at: instant.nullable(),
    paid_at: instant.nullable(),
    version,
    created_at: instant,
    item_count: count.optional(),
    paid_item_count: count.optional(),
  })
  .strict();

export const payrollRunDetailOutput = payrollRunOutput
  .extend({
    items: z.array(payrollItemOutput),
  })
  .strict();

export const teacherPayslipSummaryOutput = z
  .object({
    run_id: id,
    item_id: id,
    period_month: periodMonthSchema,
    run_status: z.enum(['approved', 'paid']),
    no_show_pay_ratio: z.number().min(0).max(1),
    late_cancel_pay_ratio: z.number().min(0).max(1),
    completed_lessons: count,
    student_noshow_lessons: count,
    late_cancel_lessons: count,
    taught_hours: z.number().nonnegative().max(Number.MAX_SAFE_INTEGER),
    hourly_rate_snapshot_vnd: money,
    base_payout_vnd: money,
    noshow_payout_vnd: money,
    bonus_vnd: money,
    deduction_vnd: money,
    adjustment_note: z.string().nullable(),
    final_payout_vnd: money,
    payout_status: payrollPayoutStatusSchema,
    payout_reference: z.string().nullable(),
    paid_at: instant.nullable(),
    approved_at: instant.nullable(),
  })
  .strict();

export const teacherPayslipListOutput = z
  .object({
    items: z.array(teacherPayslipSummaryOutput),
  })
  .strict();

export const teacherPayslipLessonOutput = z
  .object({
    lesson_id: id,
    enrollment_id: id,
    student_display_name: z.string(),
    course_title: z.string(),
    starts_at: instant,
    ends_at: instant,
    status: z.string(),
    cancellation_policy: z.string().nullable(),
    duration_hours: z.number().nonnegative().max(Number.MAX_SAFE_INTEGER),
    payout_category: z.enum(['completed', 'student_noshow', 'late_cancel']),
    payout_vnd: money,
  })
  .strict();

export const teacherPayslipDetailOutput = teacherPayslipSummaryOutput
  .extend({
    bank_bin: z.string().nullable(),
    bank_name: z.string().nullable(),
    bank_account_number: z.string().nullable(),
    bank_account_holder: z.string().nullable(),
    lessons: z.array(teacherPayslipLessonOutput),
  })
  .strict();

export const voucherDiscountTypeSchema = z.enum(['percent', 'fixed_vnd']);

export const promoVoucherQuery = pageInput
  .extend({
    active: z.enum(['true', 'false']).optional(),
    q: z.string().trim().max(80).optional(),
  })
  .strict();

export const promoVoucherCreateInput = z
  .object({
    code: voucherCodeSchema,
    discount_type: voucherDiscountTypeSchema,
    discount_value: z.number().int().positive(),
    max_discount_vnd: z.number().int().positive().nullable().optional(),
    min_order_vnd: money.default(0),
    max_uses: z.number().int().positive().nullable().optional(),
    valid_from: instant.optional(),
    valid_until: instant.nullable().optional(),
    course_id: id.nullable().optional(),
    active: z.boolean().default(true),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.discount_type === 'percent' && val.discount_value > 100) {
      ctx.addIssue({
        code: 'custom',
        path: ['discount_value'],
        message: 'Percent discount cannot exceed 100',
      });
    }
    if (
      val.valid_from &&
      val.valid_until &&
      Date.parse(val.valid_until) <= Date.parse(val.valid_from)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['valid_until'],
        message: 'valid_until must be after valid_from',
      });
    }
  });

export const promoVoucherUpdateInput = z
  .object({
    version,
    active: z.boolean().optional(),
    max_uses: z.number().int().positive().nullable().optional(),
    valid_until: instant.nullable().optional(),
    min_order_vnd: money.optional(),
    max_discount_vnd: z.number().int().positive().nullable().optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.active !== undefined ||
      v.max_uses !== undefined ||
      v.valid_until !== undefined ||
      v.min_order_vnd !== undefined ||
      v.max_discount_vnd !== undefined,
  );

export const promoVoucherOutput = z
  .object({
    id,
    code: z.string(),
    discount_type: voucherDiscountTypeSchema,
    discount_value: count,
    max_discount_vnd: money.nullable(),
    min_order_vnd: money,
    max_uses: count.nullable(),
    used_count: count,
    valid_from: instant,
    valid_until: instant.nullable(),
    course_id: id.nullable(),
    active: z.boolean(),
    version,
    created_at: instant,
    updated_at: instant,
  })
  .strict();

export const voucherValidationInput = z
  .object({
    code: voucherCodeSchema,
    enrollment_id: id,
    credit_units: z.number().int().min(MIN_PAYMENT_ORDER_UNITS).max(MAX_PAYMENT_ORDER_UNITS),
  })
  .strict();

export const voucherValidationOutput = z
  .object({
    valid: z.boolean(),
    code: z.string(),
    discount_type: voucherDiscountTypeSchema.nullable(),
    discount_value: count.nullable(),
    max_discount_vnd: money.nullable(),
    gross_amount_vnd: money,
    discount_vnd: money,
    final_amount_vnd: money,
    blocked_code: z.string().nullable(),
  })
  .strict();

export const referralApplyInput = z
  .object({
    code: z
      .string()
      .trim()
      .min(4)
      .max(32)
      .regex(/^[A-Za-z0-9_-]+$/)
      .transform((v) => v.toUpperCase()),
  })
  .strict();

export const referralRewardOutput = z
  .object({
    id,
    referred_student_id: id,
    referred_display_name: z.string(),
    status: z.enum(['pending', 'rewarded', 'cancelled']),
    reward_voucher_code: z.string().nullable(),
    reward_credit_units: count,
    rewarded_at: instant.nullable(),
    created_at: instant,
  })
  .strict();

export const referralRewardPolicyOutput = z
  .object({
    discount_vnd: money,
    min_order_vnd: money,
    valid_days: z.number().int().positive(),
  })
  .strict();

export const referralSummaryOutput = z
  .object({
    code: z.string(),
    applied_referral_code: z.string().nullable(),
    referral_count: count,
    rewarded_count: count,
    reward_policy: referralRewardPolicyOutput,
    rewards: z.array(referralRewardOutput),
  })
  .strict();

export const referralApplyOutput = z
  .object({
    id,
    referral_code: z.string(),
    status: z.enum(['pending', 'rewarded', 'cancelled']),
    reward_credit_units: count,
    created_at: instant,
  })
  .strict();

export const creditTransferCreateInput = z
  .object({
    from_enrollment_id: id,
    to_enrollment_id: id,
    units: z.number().int().min(1).max(1000),
    reason: text(1000),
  })
  .strict()
  .refine((v) => v.from_enrollment_id !== v.to_enrollment_id, {
    path: ['to_enrollment_id'],
    message: 'Source and target enrollments must differ',
  });

export const creditTransferAllocationOutput = z
  .object({
    lot_id: id,
    units: count,
    amount_vnd: money,
  })
  .strict();

export const creditTransferOutput = z
  .object({
    id,
    student_id: id,
    from_enrollment_id: id,
    to_enrollment_id: id,
    units: count,
    amount_vnd: money,
    reason: z.string(),
    actor_id: id,
    created_at: instant,
    allocations: z.array(creditTransferAllocationOutput),
  })
  .strict();

export const creditTransferQuery = pageInput
  .extend({
    student_id: id.optional(),
    enrollment_id: id.optional(),
  })
  .strict();
