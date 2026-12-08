import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { instant, parse, text } from '../../bootstrap/input';
import { AppError } from '../../shared/errors/app-error';

const ORDER_CODE_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ORDER_CODE_REGEX = /(?<![A-Z0-9])FD[A-Z0-9]{8,20}(?![A-Z0-9])/g;
export const MIN_PAYMENT_ORDER_UNITS = 1;
export const MAX_PAYMENT_ORDER_UNITS = 1000;
export const DEFAULT_PAYMENT_ORDER_UNITS = 4;

export const GATEWAY_PROVIDERS = [
  'vietqr_sepay',
  'vietqr_sandbox',
  'vnpay',
  'momo',
  'stripe',
] as const;
export type GatewayProvider = (typeof GATEWAY_PROVIDERS)[number];

export interface VoucherDiscountInput {
  discount_type: 'percent' | 'fixed_vnd';
  discount_value: number;
  max_discount_vnd: number | null;
}

export interface VoucherEligibilityInput {
  active: boolean;
  valid_from: Date | string;
  valid_until: Date | string | null;
  course_id: string | null;
  min_order_vnd: number;
  max_uses: number | null;
  used_count: number;
}

/** Computes post-voucher VND pricing, flooring payable amount at 1 VND for gateway/DB checks. */
export function computeVoucherDiscountVnd(
  grossAmountVnd: number,
  voucher: VoucherDiscountInput,
): { discount_vnd: number; final_amount_vnd: number } {
  if (!Number.isSafeInteger(grossAmountVnd) || grossAmountVnd < 1) {
    throw new AppError(422, 'INVALID_ORDER_AMOUNT');
  }
  let rawDiscount =
    voucher.discount_type === 'percent'
      ? Math.floor((grossAmountVnd * voucher.discount_value) / 100)
      : voucher.discount_value;
  if (voucher.max_discount_vnd !== null) {
    rawDiscount = Math.min(rawDiscount, voucher.max_discount_vnd);
  }
  const discountVnd = Math.min(Math.max(0, rawDiscount), Math.max(0, grossAmountVnd - 1));
  return {
    discount_vnd: discountVnd,
    final_amount_vnd: grossAmountVnd - discountVnd,
  };
}

/** Validates whether a promo voucher can be applied to the target order snapshot. */
export function validateVoucherEligibility(
  voucher: VoucherEligibilityInput,
  context: { now: Date; courseId: string; grossAmountVnd: number },
): { valid: true } | { valid: false; reason_code: string } {
  if (!voucher.active) {
    return { valid: false, reason_code: 'VOUCHER_INACTIVE' };
  }
  const validFromMs = new Date(voucher.valid_from).getTime();
  if (context.now.getTime() < validFromMs) {
    return { valid: false, reason_code: 'VOUCHER_NOT_STARTED' };
  }
  if (voucher.valid_until !== null) {
    const validUntilMs = new Date(voucher.valid_until).getTime();
    if (context.now.getTime() >= validUntilMs) {
      return { valid: false, reason_code: 'VOUCHER_EXPIRED' };
    }
  }
  if (voucher.course_id !== null && voucher.course_id !== context.courseId) {
    return { valid: false, reason_code: 'VOUCHER_COURSE_MISMATCH' };
  }
  if (context.grossAmountVnd < voucher.min_order_vnd) {
    return { valid: false, reason_code: 'VOUCHER_MIN_ORDER_NOT_MET' };
  }
  if (voucher.max_uses !== null && voucher.used_count >= voucher.max_uses) {
    return { valid: false, reason_code: 'VOUCHER_EXHAUSTED' };
  }
  return { valid: true };
}

export const DEMO_TEST_CARDS = {
  approved: '4242424242424242',
  declined: '4000000000000002',
  amount_mismatch: '4000000000000099',
} as const;

export type DemoCardOutcome = 'approved' | 'declined' | 'amount_mismatch';

export interface DemoCardInput {
  cardNumber: string;
  cardholderName: string;
  expiry: string;
  cvv: string;
}

/** Evaluates allowlisted sandbox test cards/CVVs without accepting real card numbers. */
export function evaluateDemoCardPayment(
  input: DemoCardInput,
  now: Date,
): { outcome: DemoCardOutcome; last4: string } {
  const digits = input.cardNumber.replace(/[\s-]+/g, '');
  const allowedCards: readonly string[] = Object.values(DEMO_TEST_CARDS);
  if (!allowedCards.includes(digits)) {
    throw new AppError(422, 'DEMO_CARD_UNSUPPORTED');
  }
  if (input.cardholderName.trim().length < 2) {
    throw new AppError(422, 'VALIDATION_FAILED');
  }
  const cvv = input.cvv.trim();
  if (!/^\d{3}$/.test(cvv)) {
    throw new AppError(422, 'INVALID_DEMO_CVV');
  }
  const expiryMatch = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(input.expiry.trim());
  if (!expiryMatch || !expiryMatch[1] || !expiryMatch[2]) {
    throw new AppError(422, 'DEMO_CARD_EXPIRED');
  }
  const expMonth = Number(expiryMatch[1]);
  const expYear = 2000 + Number(expiryMatch[2]);
  const nowYear = now.getUTCFullYear();
  const nowMonth = now.getUTCMonth() + 1;
  if (expYear < nowYear || (expYear === nowYear && expMonth < nowMonth)) {
    throw new AppError(422, 'DEMO_CARD_EXPIRED');
  }

  const outcome: DemoCardOutcome =
    digits === DEMO_TEST_CARDS.declined || cvv === '000'
      ? 'declined'
      : digits === DEMO_TEST_CARDS.amount_mismatch || cvv === '999'
        ? 'amount_mismatch'
        : 'approved';

  return { outcome, last4: digits.slice(-4) };
}

export interface VietQrPayloadInput {
  bankBin: string;
  accountNumber: string;
  amountVnd: number;
  orderCode: string;
}

export interface EmvTlvNode {
  tag: string;
  value: string;
}

export interface FifoLotInput {
  id: string;
  payment_id: string;
  total_units: number;
  remaining_units: number;
  held_units: number;
  refunded_units: number;
  expired_units?: number | undefined;
  transferred_units?: number | undefined;
  amount_vnd: number;
  payment_method?: 'cash' | 'bank_transfer' | 'complimentary' | undefined;
  lot_source: 'confirmed_payment' | 'legacy_unreconciled';
  created_at: Date | string;
  allocated_vnd?: number;
}

export interface FifoLotSummary {
  lot: FifoLotInput;
  lesson_used_units: number;
  refundable_units: number;
  used_before: number;
}

export interface FifoAllocation {
  lot_id: string;
  payment_id: string;
  units: number;
  amount_vnd: number;
  lot_total_units: number;
  lot_amount_vnd: number;
}

export interface FifoRefundPlan {
  max_refundable_units: number;
  requested_units: number;
  sufficient: boolean;
  legacy_blocked: boolean;
  legacy_payment_ids: string[];
  amount_vnd: number;
  allocations: FifoAllocation[];
  lots: FifoLotSummary[];
}

export function generateOrderCode(randomLength = 12): string {
  let suffix = '';
  for (let i = 0; i < randomLength; i++) {
    suffix += ORDER_CODE_ALPHABET[randomInt(0, ORDER_CODE_ALPHABET.length)] ?? '0';
  }
  return `FD${suffix}`;
}

export function computeOrderAmountVnd(
  agreedPriceVnd: number,
  packageUnitsSnapshot: number,
  creditUnits: number,
): number {
  if (
    !Number.isSafeInteger(agreedPriceVnd) ||
    agreedPriceVnd <= 0 ||
    !Number.isSafeInteger(packageUnitsSnapshot) ||
    packageUnitsSnapshot <= 0 ||
    !Number.isSafeInteger(creditUnits) ||
    creditUnits <= 0
  ) {
    throw new AppError(422, 'INVALID_ORDER_AMOUNT');
  }
  const amount = Math.round((agreedPriceVnd * creditUnits) / packageUnitsSnapshot);
  if (!Number.isSafeInteger(amount) || amount < 1) {
    throw new AppError(422, 'INVALID_ORDER_AMOUNT');
  }
  return amount;
}

export function crc16Ccitt(input: string): string {
  let crc = 0xffff;
  const bytes = Buffer.from(input, 'utf8');
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function tlv(tag: string, value: string): string {
  if (!/^\d{2}$/.test(tag)) {
    throw new Error(`Invalid EMVCo tag: ${tag}`);
  }
  const length = Buffer.byteLength(value, 'utf8');
  if (length > 99) {
    throw new Error(`EMVCo TLV value exceeds 99 bytes for tag ${tag}`);
  }
  return `${tag}${String(length).padStart(2, '0')}${value}`;
}

export function buildVietQrPayload(input: VietQrPayloadInput): string {
  if (!/^\d{6}$/.test(input.bankBin)) {
    throw new AppError(422, 'INVALID_BANK_BIN');
  }
  if (!/^[A-Z0-9]{6,24}$/.test(input.accountNumber)) {
    throw new AppError(422, 'INVALID_BANK_ACCOUNT');
  }
  if (!Number.isSafeInteger(input.amountVnd) || input.amountVnd <= 0) {
    throw new AppError(422, 'INVALID_ORDER_AMOUNT');
  }
  const beneficiary = tlv('00', input.bankBin) + tlv('01', input.accountNumber);
  const merchantAccountInfo =
    tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', 'QRIBFTTA');
  const additionalData = tlv('08', input.orderCode);
  const body =
    tlv('00', '01') +
    tlv('01', '12') +
    tlv('38', merchantAccountInfo) +
    tlv('53', '704') +
    tlv('54', String(input.amountVnd)) +
    tlv('58', 'VN') +
    tlv('62', additionalData) +
    '6304';
  return `${body}${crc16Ccitt(body)}`;
}

export function parseEmvQrTlv(payload: string): EmvTlvNode[] {
  const nodes: EmvTlvNode[] = [];
  let offset = 0;
  while (offset < payload.length) {
    if (offset + 4 > payload.length) {
      throw new Error('Truncated EMVCo TLV header');
    }
    const tag = payload.slice(offset, offset + 2);
    const lenRaw = payload.slice(offset + 2, offset + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenRaw)) {
      throw new Error('Malformed EMVCo TLV tag or length');
    }
    const len = Number(lenRaw);
    const valueStart = offset + 4;
    const valueEnd = valueStart + len;
    if (valueEnd > payload.length) {
      throw new Error('Truncated EMVCo TLV value');
    }
    nodes.push({ tag, value: payload.slice(valueStart, valueEnd) });
    offset = valueEnd;
  }
  return nodes;
}

export function verifyEmvQrCrc(payload: string): boolean {
  if (payload.length < 8) return false;
  const crcPrefix = payload.slice(-8, -4);
  if (crcPrefix !== '6304') return false;
  const crcActual = payload.slice(-4);
  const crcExpected = crc16Ccitt(payload.slice(0, -4));
  return crcActual === crcExpected;
}

export function verifyWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | string[] | undefined,
  secret: string,
): boolean {
  if (!secret || typeof signatureHeader !== 'string') return false;
  const match = /^sha256=([0-9a-f]{64})$/i.exec(signatureHeader.trim());
  if (!match || !match[1]) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  const provided = Buffer.from(match[1], 'hex');
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}

export function verifySePayApiKey(
  authorizationHeader: string | string[] | undefined,
  secret: string,
): boolean {
  if (!secret || typeof authorizationHeader !== 'string') return false;
  const match = /^Apikey\s+(\S+)$/i.exec(authorizationHeader.trim());
  if (!match || !match[1]) return false;
  const expectedBytes = Buffer.from(secret, 'utf8');
  const providedBytes = Buffer.from(match[1], 'utf8');
  const expectedHash = createHash('sha256').update(expectedBytes).digest();
  const providedHash = createHash('sha256').update(providedBytes).digest();
  return (
    timingSafeEqual(expectedHash, providedHash) &&
    expectedBytes.length === providedBytes.length &&
    timingSafeEqual(expectedBytes, providedBytes)
  );
}

export interface NormalizedWebhookPayload {
  [key: string]: unknown;
  provider_tx_id: string;
  account_number: string;
  transfer_direction: 'in' | 'out';
  currency: string;
  amount_vnd: number;
  transfer_content: string;
  occurred_at: string;
}

const canonicalWebhookSchema = z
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

const sepayRawPayloadSchema = z
  .object({
    id: z.union([z.number().int().positive(), text(128)]),
    accountNumber: text(64),
    transferType: z.enum(['in', 'out']),
    transferAmount: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    content: z.string().max(1000).nullable().optional(),
    transactionDate: text(64),
    currency: text(16).optional(),
  })
  .passthrough();

export function parseSePayTransactionDate(raw: string): string {
  const trimmed = raw.trim();
  const vnMatch = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(trimmed);
  if (vnMatch) {
    const year = Number(vnMatch[1]);
    const month = Number(vnMatch[2]);
    const day = Number(vnMatch[3]);
    const hour = Number(vnMatch[4]);
    const minute = Number(vnMatch[5]);
    const second = Number(vnMatch[6]);
    const calendarCheck = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    if (
      calendarCheck.getUTCFullYear() !== year ||
      calendarCheck.getUTCMonth() !== month - 1 ||
      calendarCheck.getUTCDate() !== day ||
      calendarCheck.getUTCHours() !== hour ||
      calendarCheck.getUTCMinutes() !== minute ||
      calendarCheck.getUTCSeconds() !== second
    ) {
      throw new AppError(422, 'VALIDATION_FAILED');
    }
    const isoVn = `${vnMatch[1]}-${vnMatch[2]}-${vnMatch[3]}T${vnMatch[4]}:${vnMatch[5]}:${vnMatch[6]}+07:00`;
    return new Date(isoVn).toISOString();
  }
  const iso = parse(instant, trimmed);
  return new Date(iso).toISOString();
}

function isSePayCamelCasePayload(body: unknown): boolean {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return false;
  const record = body as Record<string, unknown>;
  return (
    !('provider_tx_id' in record) &&
    ('accountNumber' in record ||
      'transferType' in record ||
      'transferAmount' in record ||
      'transactionDate' in record)
  );
}

export function normalizeWebhookPayload(
  provider: string,
  body: unknown,
): { input: NormalizedWebhookPayload; rawObject: Record<string, unknown> } {
  const rawRecord: Record<string, unknown> =
    typeof body === 'object' && body !== null && !Array.isArray(body)
      ? Object.fromEntries(Object.entries(body))
      : {};

  if (provider === 'vietqr_sepay' && isSePayCamelCasePayload(body)) {
    const parsed = parse(sepayRawPayloadSchema, body);
    const input: NormalizedWebhookPayload = {
      provider_tx_id: String(parsed.id),
      account_number: parsed.accountNumber,
      transfer_direction: parsed.transferType,
      currency: parsed.currency ?? 'VND',
      amount_vnd: parsed.transferAmount,
      transfer_content: parsed.content ?? '',
      occurred_at: parseSePayTransactionDate(parsed.transactionDate),
    };
    return {
      input,
      rawObject: {
        ...rawRecord,
        transfer_direction: input.transfer_direction,
        currency: input.currency,
      },
    };
  }

  const parsed = parse(canonicalWebhookSchema, body);
  const input: NormalizedWebhookPayload = {
    provider_tx_id: parsed.provider_tx_id,
    account_number: parsed.account_number,
    transfer_direction: parsed.transfer_direction,
    currency: parsed.currency,
    amount_vnd: parsed.amount_vnd,
    transfer_content: parsed.transfer_content,
    occurred_at: parsed.occurred_at,
  };
  return {
    input,
    rawObject: Object.keys(rawRecord).length > 0 ? rawRecord : { ...input },
  };
}

export function extractDistinctOrderCodes(transferContent: string): string[] {
  const normalized = transferContent.toUpperCase();
  const matches = normalized.match(ORDER_CODE_REGEX);
  if (!matches) return [];
  return [...new Set(matches)];
}

export function computeProRataLotRefundVnd(
  amountVnd: number,
  totalUnits: number,
  usedBefore: number,
  takeUnits: number,
): number {
  if (takeUnits <= 0 || totalUnits <= 0 || amountVnd <= 0) return 0;
  const amount = BigInt(amountVnd);
  const total = BigInt(totalUnits);
  const start = BigInt(usedBefore);
  const end = BigInt(usedBefore + takeUnits);
  return Number((amount * end) / total - (amount * start) / total);
}

/**
 * Allocates consumed + lesson-reserved units across lots in chronological FIFO order
 * (`created_at ASC, id ASC`), then computes per-lot refundable units and exact
 * cumulative pro-rata integer VND rounding for a refund request.
 */
export function computeFifoRefundPlan(
  lots: readonly FifoLotInput[],
  consumedAndReservedUnits: number,
  requestedUnits?: number,
): FifoRefundPlan {
  let remainingLessonUse = Math.max(0, consumedAndReservedUnits);
  const lotSummaries: FifoLotSummary[] = [];

  for (const lot of lots) {
    const lessonUsedInLot = Math.min(lot.remaining_units, remainingLessonUse);
    remainingLessonUse -= lessonUsedInLot;
    const isNonRefundableComplimentary =
      lot.amount_vnd <= 0 || lot.payment_method === 'complimentary';
    const refundableUnits = isNonRefundableComplimentary
      ? 0
      : Math.max(0, lot.remaining_units - lessonUsedInLot);
    const usedBefore =
      lessonUsedInLot +
      lot.held_units +
      lot.refunded_units +
      (lot.expired_units ?? 0) +
      (lot.transferred_units ?? 0);
    lotSummaries.push({
      lot,
      lesson_used_units: lessonUsedInLot,
      refundable_units: refundableUnits,
      used_before: usedBefore,
    });
  }

  const legacyPaymentIds = lots
    .filter((lot) => lot.lot_source === 'legacy_unreconciled')
    .map((lot) => lot.payment_id);
  const maxRefundableUnits = lotSummaries.reduce((sum, item) => sum + item.refundable_units, 0);
  const targetUnits = requestedUnits === undefined ? maxRefundableUnits : requestedUnits;
  const sufficient = targetUnits >= 0 && targetUnits <= maxRefundableUnits;

  const allocations: FifoAllocation[] = [];
  let totalAmountVnd = 0;

  if (sufficient && targetUnits > 0) {
    let remainingToRefund = targetUnits;
    for (const summary of lotSummaries) {
      if (remainingToRefund <= 0) break;
      if (summary.refundable_units <= 0) continue;
      const take = Math.min(summary.refundable_units, remainingToRefund);
      let amountVnd = computeProRataLotRefundVnd(
        summary.lot.amount_vnd,
        summary.lot.total_units,
        summary.used_before,
        take,
      );
      if (summary.lot.allocated_vnd !== undefined) {
        const cap = Math.max(0, summary.lot.amount_vnd - summary.lot.allocated_vnd);
        if (amountVnd > cap) amountVnd = cap;
      }
      allocations.push({
        lot_id: summary.lot.id,
        payment_id: summary.lot.payment_id,
        units: take,
        amount_vnd: amountVnd,
        lot_total_units: summary.lot.total_units,
        lot_amount_vnd: summary.lot.amount_vnd,
      });
      totalAmountVnd += amountVnd;
      remainingToRefund -= take;
    }
  }

  return {
    max_refundable_units: maxRefundableUnits,
    requested_units: targetUnits,
    sufficient,
    legacy_blocked: legacyPaymentIds.length > 0,
    legacy_payment_ids: legacyPaymentIds,
    amount_vnd: totalAmountVnd,
    allocations,
    lots: lotSummaries,
  };
}
