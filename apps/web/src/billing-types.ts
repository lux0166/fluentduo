import type { paths } from '@fluentduo/contracts';

export type PaymentOrder =
  paths['/api/v1/payment-orders/{id}']['get']['responses'][200]['content']['application/json'];
export type PaymentOrderStatus = PaymentOrder['status'];
export type GatewayProvider = PaymentOrder['gateway_provider'];
export type OrderQuote =
  paths['/api/v1/enrollments/{id}/payment-order-quote']['get']['responses'][200]['content']['application/json'] & {
    collection_enabled?: boolean;
    available_gateways?: GatewayProvider[];
  };
export type PromoVoucher =
  paths['/api/v1/admin/vouchers']['get']['responses'][200]['content']['application/json']['items'][number];
export type VoucherValidation =
  paths['/api/v1/vouchers/validate']['post']['responses'][200]['content']['application/json'];
export type ReferralSummary =
  paths['/api/v1/referrals/me']['get']['responses'][200]['content']['application/json'];
export type CreditTransfer =
  paths['/api/v1/admin/credits/transfers']['get']['responses'][200]['content']['application/json']['items'][number];

export type WebhookEventStatus = 'received' | 'matched' | 'needs_review' | 'reconciled' | 'ignored';

export interface WebhookEvent {
  id: string;
  provider: string;
  account_number: string;
  provider_tx_id: string;
  amount_vnd: number;
  transfer_content: string;
  occurred_at: string;
  status: WebhookEventStatus;
  verification_mode: 'live_hmac' | 'sandbox_fixture';
  exception_code: string | null;
  order_id: string | null;
  payment_id: string | null;
  reconciled_by: string | null;
  reconciled_at: string | null;
  reconciliation_note: string | null;
  version: number;
  received_at: string;
}

export interface DetailedCreditBalance {
  available: number;
  lesson_reserved: number;
  refund_held: number;
  consumed: number;
  refunded: number;
}

export interface CreditLot {
  id: string;
  payment_id: string;
  enrollment_id: string;
  total_units: number;
  remaining_units: number;
  held_units: number;
  refunded_units: number;
  expired_units: number;
  transferred_units: number;
  expires_at: string | null;
  amount_vnd: number;
  lot_source: 'confirmed_payment' | 'legacy_unreconciled';
  payment_reference: string;
  payment_method: 'cash' | 'bank_transfer' | 'complimentary';
  confirmation_source: 'manual_admin' | 'webhook_auto' | 'reconcile_admin';
  payment_version: number;
  created_at: string;
}

export interface CreditLotsResponse {
  enrollment_id: string;
  legacy_blocked: boolean;
  blocking_payment_ids: string[];
  balance: DetailedCreditBalance;
  lots: CreditLot[];
}

export interface RefundAllocation {
  lot_id: string;
  payment_id: string;
  units: number;
  amount_vnd: number;
}

export interface RefundQuote {
  enrollment_id: string;
  requested_units: number;
  max_refundable_units: number;
  amount_vnd: number;
  legacy_blocked: boolean;
  blocking_payment_ids: string[];
  balance: DetailedCreditBalance;
  allocations: RefundAllocation[];
}

export type RefundStatus =
  'pending' | 'approved' | 'reconciliation_required' | 'rejected' | 'cancelled' | 'paid';

export interface RefundRequest {
  id: string;
  enrollment_id: string;
  requested_by: string;
  units: number;
  amount_vnd: number;
  reason: string;
  status: RefundStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  paid_by: string | null;
  paid_at: string | null;
  payout_reference: string | null;
  bank_bin?: string | null;
  bank_name?: string | null;
  bank_account_number?: string | null;
  bank_account_holder?: string | null;
  version: number;
  created_at: string;
  allocations: RefundAllocation[];
}

export interface RefundWithBalance extends RefundRequest {
  balance: DetailedCreditBalance;
}

const BILLING_ERRORS: Record<string, string> = {
  BILLING_COLLECTION_DISABLED:
    'Hệ thống hiện đang tạm dừng tiếp nhận thanh toán trực tuyến. Vui lòng liên hệ trung tâm để được hướng dẫn.',
  BILLING_BANK_NOT_CONFIGURED:
    'Chưa cấu hình tài khoản ngân hàng nhận chuyển khoản. Vui lòng liên hệ trung tâm để được hỗ trợ.',
  GATEWAY_NOT_ENABLED:
    'Cổng thanh toán này hiện chưa được kích hoạt. Vui lòng chọn phương thức thanh toán khác.',
  ENROLLMENT_CLOSED: 'Hồ sơ học đã kết thúc nên không thể tạo lệnh thanh toán mới.',
  INVALID_ORDER_AMOUNT: 'Học phí hồ sơ chưa hợp lệ để tạo mã chuyển khoản.',
  ORDER_EXPIRED: 'Lệnh thanh toán đã hết hạn. Hãy tạo mã VietQR mới.',
  ORDER_ALREADY_PAID: 'Lệnh thanh toán này đã được ghi nhận thanh toán.',
  ORDER_NOT_PENDING: 'Lệnh thanh toán không còn ở trạng thái chờ.',
  AMOUNT_MISMATCH: 'Số tiền giao dịch không khớp với lệnh thanh toán đã chọn.',
  LEGACY_LOT_RECONCILIATION_REQUIRED:
    'Hồ sơ có giao dịch cũ chưa đối soát nguồn thu. Cần quản trị xác minh trước khi hoàn tiền.',
  PAYOUT_REFERENCE_EXISTS: 'Mã chi trả này đã được sử dụng cho một giao dịch hoàn tiền khác.',
  INVALID_WEBHOOK_SIGNATURE: 'Chữ ký webhook không hợp lệ.',
  VOUCHER_NOT_FOUND: 'Mã giảm giá không tồn tại.',
  VOUCHER_INACTIVE: 'Mã giảm giá hiện đã ngừng áp dụng.',
  VOUCHER_NOT_STARTED: 'Mã giảm giá chưa đến thời gian áp dụng.',
  VOUCHER_EXPIRED: 'Mã giảm giá đã hết hạn sử dụng.',
  VOUCHER_EXHAUSTED: 'Mã giảm giá đã hết lượt sử dụng.',
  VOUCHER_COURSE_MISMATCH: 'Mã giảm giá không áp dụng cho khóa học này.',
  VOUCHER_MIN_ORDER_NOT_MET: 'Giá trị đơn hàng chưa đạt mức tối thiểu của mã giảm giá.',
  VOUCHER_CODE_EXISTS: 'Mã giảm giá này đã tồn tại.',
  REFERRAL_CODE_NOT_FOUND: 'Mã giới thiệu không tồn tại.',
  SELF_REFERRAL_NOT_ALLOWED: 'Bạn không thể tự nhập mã giới thiệu của chính mình.',
  REFERRAL_ALREADY_APPLIED: 'Bạn đã áp dụng mã giới thiệu trước đó rồi.',
  REFERRAL_FIRST_PAYMENT_ALREADY_COMPLETED:
    'Mã giới thiệu chỉ áp dụng trước khi bạn hoàn tất thanh toán đầu tiên.',
  CREDIT_TRANSFER_STUDENT_MISMATCH: 'Hai hồ sơ chuyển buổi phải thuộc cùng một học viên.',
};

export function isVietQrGateway(provider: string): boolean {
  return provider === 'vietqr_sepay' || provider === 'vietqr_sandbox';
}

export function isBillingPauseCode(code: string | null | undefined): boolean {
  return (
    code === 'BILLING_COLLECTION_DISABLED' ||
    code === 'BILLING_BANK_NOT_CONFIGURED' ||
    code === 'GATEWAY_NOT_ENABLED'
  );
}

export function resolveEnabledGateways(
  quote?: {
    collection_enabled?: boolean | undefined;
    available_gateways?: readonly GatewayProvider[] | undefined;
    blocked_code?: string | null | undefined;
  } | null,
): { collectionEnabled: boolean; gateways: GatewayProvider[] } {
  if (
    quote?.collection_enabled === false ||
    quote?.blocked_code === 'BILLING_COLLECTION_DISABLED'
  ) {
    return { collectionEnabled: false, gateways: [] };
  }
  if (Array.isArray(quote?.available_gateways)) {
    const seen = new Set<GatewayProvider>();
    const gateways: GatewayProvider[] = [];
    for (const provider of quote.available_gateways) {
      if (!seen.has(provider)) {
        seen.add(provider);
        gateways.push(provider);
      }
    }
    return { collectionEnabled: true, gateways };
  }
  if (quote?.blocked_code === 'BILLING_BANK_NOT_CONFIGURED') {
    return { collectionEnabled: true, gateways: [] };
  }
  return { collectionEnabled: true, gateways: ['vietqr_sepay'] };
}

export function gatewayProviderLabel(provider: string): string {
  switch (provider) {
    case 'vnpay':
      return 'VNPay';
    case 'momo':
      return 'Ví MoMo';
    case 'stripe':
      return 'Thẻ quốc tế (Stripe)';
    default:
      return 'VietQR Napas247';
  }
}

export function gatewaySubmitLabel(provider: GatewayProvider, busy: boolean): string {
  if (isVietQrGateway(provider)) {
    return busy ? 'Đang tạo mã…' : 'Tạo mã VietQR thanh toán';
  }
  if (busy) return 'Đang tạo liên kết…';
  switch (provider) {
    case 'vnpay':
      return 'Thanh toán qua VNPay';
    case 'momo':
      return 'Thanh toán qua Ví MoMo';
    case 'stripe':
      return 'Thanh toán qua Stripe';
    default:
      return `Thanh toán qua ${gatewayProviderLabel(provider)}`;
  }
}

export function hasRenderableVietQrDetails(
  order: Pick<PaymentOrder, 'gateway_provider' | 'qr_payload' | 'bank_bin' | 'account_number'>,
): boolean {
  return (
    isVietQrGateway(order.gateway_provider) &&
    order.qr_payload.trim().length > 0 &&
    /^\d{6}$/.test(order.bank_bin.trim()) &&
    /^[A-Z0-9]{6,24}$/.test(order.account_number.trim())
  );
}

export function billingErrorMessage(error: unknown, fallback: (err: unknown) => string): string {
  const code = error instanceof Error && 'code' in error ? String(error.code) : '';
  if (BILLING_ERRORS[code]) return BILLING_ERRORS[code];
  return fallback(error);
}

const vndFormatter = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });

export function formatVnd(amount: number): string {
  return vndFormatter.format(amount);
}

const PAYMENT_METHOD_LABELS = {
  cash: 'Tiền mặt',
  bank_transfer: 'Chuyển khoản',
  complimentary: 'Tặng / Miễn phí',
} as const;

export function paymentMethodLabel(method: 'cash' | 'bank_transfer' | 'complimentary'): string {
  return PAYMENT_METHOD_LABELS[method] ?? method;
}

const BANK_NAMES: Record<string, string> = {
  '970422': 'MB Bank',
  '970436': 'Vietcombank',
  '970415': 'VietinBank',
  '970418': 'BIDV',
  '970407': 'Techcombank',
  '970432': 'VPBank',
  '970423': 'TPBank',
  '970403': 'Sacombank',
  '970416': 'ACB',
};

export function bankNameFromBin(bin: string): string {
  return BANK_NAMES[bin] ?? `Ngân hàng (${bin})`;
}

export const WEBHOOK_EXCEPTION_LABELS: Record<string, string> = {
  MENTOR_CHANGED: 'Giáo viên phụ trách đã đổi sau khi tạo mã VietQR',
  ORDER_CODE_NOT_FOUND: 'Không tìm thấy mã đơn hợp lệ trong nội dung chuyển khoản',
  AMBIGUOUS_ORDER_CODE: 'Nội dung chứa nhiều hơn một mã đơn',
  AMOUNT_MISMATCH: 'Số tiền chuyển khoản không khớp với lệnh thanh toán',
  ORDER_EXPIRED: 'Giao dịch phát sinh sau thời điểm hết hạn của lệnh',
  ORDER_ALREADY_PAID: 'Lệnh thanh toán đã được xác nhận trước đó',
  ORDER_NOT_PENDING: 'Lệnh thanh toán đã bị hủy hoặc không ở trạng thái chờ',
  ACCOUNT_MISMATCH: 'Số tài khoản nhận không khớp cấu hình trung tâm',
  ENROLLMENT_CLOSED: 'Hồ sơ học đã kết thúc',
  DIRECTION_NOT_IN: 'Giao dịch không phải tiền vào',
  CURRENCY_MISMATCH: 'Loại tiền tệ không phải VND',
};

interface QrVersionSpec {
  version: number;
  dataCodewords: number;
  ecPerBlock: number;
  group1Blocks: number;
  group1Data: number;
  group2Blocks: number;
  group2Data: number;
  alignments: readonly number[];
}

const QR_VERSIONS_L: readonly QrVersionSpec[] = [
  {
    version: 1,
    dataCodewords: 19,
    ecPerBlock: 7,
    group1Blocks: 1,
    group1Data: 19,
    group2Blocks: 0,
    group2Data: 0,
    alignments: [],
  },
  {
    version: 2,
    dataCodewords: 34,
    ecPerBlock: 10,
    group1Blocks: 1,
    group1Data: 34,
    group2Blocks: 0,
    group2Data: 0,
    alignments: [6, 18],
  },
  {
    version: 3,
    dataCodewords: 55,
    ecPerBlock: 15,
    group1Blocks: 1,
    group1Data: 55,
    group2Blocks: 0,
    group2Data: 0,
    alignments: [6, 22],
  },
  {
    version: 4,
    dataCodewords: 80,
    ecPerBlock: 20,
    group1Blocks: 1,
    group1Data: 80,
    group2Blocks: 0,
    group2Data: 0,
    alignments: [6, 26],
  },
  {
    version: 5,
    dataCodewords: 108,
    ecPerBlock: 26,
    group1Blocks: 1,
    group1Data: 108,
    group2Blocks: 0,
    group2Data: 0,
    alignments: [6, 30],
  },
  {
    version: 6,
    dataCodewords: 136,
    ecPerBlock: 18,
    group1Blocks: 2,
    group1Data: 68,
    group2Blocks: 0,
    group2Data: 0,
    alignments: [6, 34],
  },
  {
    version: 7,
    dataCodewords: 156,
    ecPerBlock: 20,
    group1Blocks: 2,
    group1Data: 78,
    group2Blocks: 0,
    group2Data: 0,
    alignments: [6, 22, 38],
  },
  {
    version: 8,
    dataCodewords: 194,
    ecPerBlock: 24,
    group1Blocks: 2,
    group1Data: 97,
    group2Blocks: 0,
    group2Data: 0,
    alignments: [6, 24, 42],
  },
  {
    version: 9,
    dataCodewords: 232,
    ecPerBlock: 30,
    group1Blocks: 2,
    group1Data: 116,
    group2Blocks: 0,
    group2Data: 0,
    alignments: [6, 26, 46],
  },
  {
    version: 10,
    dataCodewords: 274,
    ecPerBlock: 18,
    group1Blocks: 2,
    group1Data: 68,
    group2Blocks: 2,
    group2Data: 69,
    alignments: [6, 28, 50],
  },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255] ?? 0;
  }
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[((GF_LOG[a] ?? 0) + (GF_LOG[b] ?? 0)) % 255] ?? 0;
}

function rsGeneratorPoly(ecCount: number): number[] {
  let poly = [1];
  for (let i = 0; i < ecCount; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    const factor = GF_EXP[i] ?? 1;
    for (let j = 0; j < poly.length; j++) {
      const coeff = poly[j] ?? 0;
      next[j] = (next[j] ?? 0) ^ coeff;
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(coeff, factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: readonly number[], ecCount: number): number[] {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Array<number>(data.length + ecCount).fill(0);
  for (let i = 0; i < data.length; i++) res[i] = data[i] ?? 0;
  for (let i = 0; i < data.length; i++) {
    const factor = res[i] ?? 0;
    if (factor === 0) continue;
    for (let j = 0; j < gen.length; j++) {
      res[i + j] = (res[i + j] ?? 0) ^ gfMul(gen[j] ?? 0, factor);
    }
  }
  return res.slice(data.length);
}

function bchFormatBits(mask: number): number {
  const data = (0b01 << 3) | mask;
  let rem = data << 10;
  for (let bit = 14; bit >= 10; bit--) {
    if ((rem & (1 << bit)) !== 0) rem ^= 0x537 << (bit - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function bchVersionBits(version: number): number {
  let rem = version << 12;
  for (let bit = 17; bit >= 12; bit--) {
    if ((rem & (1 << bit)) !== 0) rem ^= 0x1f25 << (bit - 12);
  }
  return (version << 12) | rem;
}

function applyMaskPattern(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
  }
}

function scorePenalty(modules: readonly boolean[][]): number {
  const n = modules.length;
  let penalty = 0;
  for (let r = 0; r < n; r++) {
    let runLen = 1;
    for (let c = 1; c < n; c++) {
      if (modules[r]?.[c] === modules[r]?.[c - 1]) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < n; c++) {
    let runLen = 1;
    for (let r = 1; r < n; r++) {
      if (modules[r]?.[c] === modules[r - 1]?.[c]) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const val = modules[r]?.[c];
      if (
        val === modules[r]?.[c + 1] &&
        val === modules[r + 1]?.[c] &&
        val === modules[r + 1]?.[c + 1]
      ) {
        penalty += 3;
      }
    }
  }
  let dark = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (modules[r]?.[c]) dark++;
    }
  }
  const pct = (dark * 100) / (n * n);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  return penalty + k * 10;
}

/**
 * Generates an ISO/IEC 18004 QR Code matrix (Byte mode, EC Level L, Versions 1..10)
 * in pure TypeScript with zero external network calls or third-party QR dependencies.
 */
export function generateQrMatrix(payload: string): boolean[][] {
  const bytes = new TextEncoder().encode(payload);
  const spec = QR_VERSIONS_L.find((entry) => {
    const countBits = entry.version >= 10 ? 16 : 8;
    const totalBits = 4 + countBits + bytes.length * 8;
    return Math.ceil(totalBits / 8) <= entry.dataCodewords;
  });
  if (!spec) {
    throw new Error('Payload exceeds QR version 10-L capacity');
  }

  const bits: number[] = [];
  const pushBits = (val: number, width: number) => {
    for (let i = width - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.version >= 10 ? 16 : 8);
  for (const byte of bytes) pushBits(byte, 8);
  const maxBits = spec.dataCodewords * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < termLen; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  let padIndex = 0;
  while (bits.length < maxBits) {
    pushBits(padIndex % 2 === 0 ? 0xec : 0x11, 8);
    padIndex++;
  }

  const dataBytes: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let b = 0; b < 8; b++) val = (val << 1) | (bits[i + b] ?? 0);
    dataBytes.push(val);
  }

  const blocks: number[][] = [];
  const ecs: number[][] = [];
  let cursor = 0;
  for (let i = 0; i < spec.group1Blocks; i++) {
    const slice = dataBytes.slice(cursor, cursor + spec.group1Data);
    cursor += spec.group1Data;
    blocks.push(slice);
    ecs.push(rsComputeEc(slice, spec.ecPerBlock));
  }
  for (let i = 0; i < spec.group2Blocks; i++) {
    const slice = dataBytes.slice(cursor, cursor + spec.group2Data);
    cursor += spec.group2Data;
    blocks.push(slice);
    ecs.push(rsComputeEc(slice, spec.ecPerBlock));
  }

  const interleaved: number[] = [];
  const maxDataLen = Math.max(...blocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const block of blocks) {
      const byte = block[i];
      if (byte !== undefined) interleaved.push(byte);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const ec of ecs) {
      const byte = ec[i];
      if (byte !== undefined) interleaved.push(byte);
    }
  }

  const size = spec.version * 4 + 17;
  const baseModules: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false),
  );
  const isFunction: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false),
  );
  const setFn = (r: number, c: number, dark: boolean) => {
    const modRow = baseModules[r];
    const fnRow = isFunction[r];
    if (modRow && fnRow) {
      modRow[c] = dark;
      fnRow[c] = true;
    }
  };

  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const isCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFn(r, c, inOuter && (isBorder || isCenter));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i++) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }

  for (const rCenter of spec.alignments) {
    for (const cCenter of spec.alignments) {
      const overlapsFinder =
        (rCenter <= 8 && cCenter <= 8) ||
        (rCenter <= 8 && cCenter >= size - 9) ||
        (rCenter >= size - 9 && cCenter <= 8);
      if (overlapsFinder) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const isEdge = Math.abs(dr) === 2 || Math.abs(dc) === 2;
          setFn(rCenter + dr, cCenter + dc, isEdge || (dr === 0 && dc === 0));
        }
      }
    }
  }

  // Reserve format info & dark module
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      setFn(8, i, false);
      setFn(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFn(8, size - 1 - i, false);
    if (i < 7) setFn(size - 1 - i, 8, false);
  }
  setFn(size - 8, 8, true);

  if (spec.version >= 7) {
    const vBits = bchVersionBits(spec.version);
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >> i) & 1) === 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setFn(r, c, bit);
      setFn(c, r, bit);
    }
  }

  const streamBits: number[] = [];
  for (const byte of interleaved) {
    for (let b = 7; b >= 0; b--) streamBits.push((byte >> b) & 1);
  }
  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let offset = 0; offset < 2; offset++) {
        const c = col - offset;
        if (isFunction[r]?.[c]) continue;
        const dark = bitIdx < streamBits.length ? streamBits[bitIdx] === 1 : false;
        bitIdx++;
        const modRow = baseModules[r];
        if (modRow) modRow[c] = dark;
      }
    }
    upward = !upward;
  }

  let bestMatrix: boolean[][] | undefined;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseModules.map((row, r) =>
      row.map((val, c) => (isFunction[r]?.[c] ? val : applyMaskPattern(mask, r, c) ? !val : val)),
    );
    const fmt = bchFormatBits(mask);
    for (let i = 0; i < 15; i++) {
      const bit = ((fmt >> i) & 1) === 1;
      const r1 = i < 6 ? i : i < 8 ? i + 1 : size - 15 + i;
      const c1 = 8;
      const row1 = candidate[r1];
      if (row1) row1[c1] = bit;

      const r2 = 8;
      const c2 = i < 8 ? size - 1 - i : i < 9 ? 15 - i : 14 - i;
      const row2 = candidate[r2];
      if (row2) row2[c2] = bit;
    }
    const penalty = scorePenalty(candidate);
    if (penalty < bestScore) {
      bestScore = penalty;
      bestMatrix = candidate;
    }
  }

  return bestMatrix ?? baseModules;
}

export function isFreeTrialBillingEnrollment(enrollment: {
  agreed_price_vnd?: number | null | undefined;
}): boolean {
  return enrollment.agreed_price_vnd === 0;
}

export function formatPaymentReferenceLabel(reference: string | null | undefined): string {
  const trimmed = reference?.trim() ?? '';
  if (!trimmed) return 'Không có mã tham chiếu';
  if (/^TRIAL-/i.test(trimmed)) return 'Gói học thử 1-1 miễn phí';
  return trimmed;
}

export interface LotDisplayAllocation {
  available: number;
  reserved: number;
  consumed: number;
  held: number;
}

/**
 * Mirrors backend FIFO allocation (`computeFifoRefundPlan`):
 * `lot.remaining_units` already excludes held/refunded/expired/transferred units,
 * while `balance.consumed` and `balance.lesson_reserved` are allocated oldest-to-newest.
 */
export function computeLotDisplayAllocations(
  lots: ReadonlyArray<Pick<CreditLot, 'id' | 'remaining_units' | 'held_units'>>,
  balance: Pick<DetailedCreditBalance, 'consumed' | 'lesson_reserved'>,
): Map<string, LotDisplayAllocation> {
  let remainingConsumed = Math.max(0, balance.consumed);
  let remainingReserved = Math.max(0, balance.lesson_reserved);
  const allocations = new Map<string, LotDisplayAllocation>();

  for (const lot of lots) {
    const lotUnits = Math.max(0, lot.remaining_units);
    const consumedInLot = Math.min(lotUnits, remainingConsumed);
    remainingConsumed -= consumedInLot;
    const reservedInLot = Math.min(lotUnits - consumedInLot, remainingReserved);
    remainingReserved -= reservedInLot;
    const availableInLot = Math.max(0, lotUnits - consumedInLot - reservedInLot);

    allocations.set(lot.id, {
      available: availableInLot,
      reserved: reservedInLot,
      consumed: consumedInLot,
      held: Math.max(0, lot.held_units),
    });
  }

  return allocations;
}
