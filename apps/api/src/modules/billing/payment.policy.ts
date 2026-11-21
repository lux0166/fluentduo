import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { AppError } from '../../shared/errors/app-error';

const ORDER_CODE_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ORDER_CODE_REGEX = /(?<![A-Z0-9])FD[A-Z0-9]{8,20}(?![A-Z0-9])/g;
export const MIN_PAYMENT_ORDER_UNITS = 1;
export const MAX_PAYMENT_ORDER_UNITS = 1000;
export const DEFAULT_PAYMENT_ORDER_UNITS = 4;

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
  amount_vnd: number;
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
    const refundableUnits = Math.max(0, lot.remaining_units - lessonUsedInLot);
    const usedBefore = lessonUsedInLot + lot.held_units + lot.refunded_units;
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
