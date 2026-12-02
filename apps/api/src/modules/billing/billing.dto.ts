import { z } from 'zod';
import { id, instant, pageInput, text, version } from '../../bootstrap/input';
import { MIN_PAYMENT_ORDER_UNITS, MAX_PAYMENT_ORDER_UNITS } from './payment.policy';

const count = z.number().int().nonnegative();
const money = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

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
  })
  .strict();
export const paymentOrderQuoteOutput = z
  .object({
    qr_valid_minutes: z.number().int().positive().optional(),
    available: z.boolean(),
    can_choose_credit_units: z.boolean(),
    blocked_code: z.string().nullable(),
    amount_vnd: money.nullable(),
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
