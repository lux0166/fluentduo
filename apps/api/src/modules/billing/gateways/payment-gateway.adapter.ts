import { createHmac, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { AppConfig, SANDBOX_WEBHOOK_FALLBACK_SECRET } from '../../../shared/config/app-config';
import { AppError } from '../../../shared/errors/app-error';
import {
  normalizeWebhookPayload,
  verifyWebhookSignature,
  type GatewayProvider,
  type NormalizedWebhookPayload,
} from '../payment.policy';

export interface GatewayCheckoutRequest {
  orderId: string;
  orderCode: string;
  amountVnd: number;
  creditUnits: number;
  expiresAt: Date;
  appOrigin: string;
}

export interface GatewayWebhookVerificationContext {
  rawBody: Buffer;
  body: unknown;
  headers: Record<string, string | string[] | undefined>;
  secret: string;
}

export interface PaymentGatewayAdapter {
  readonly provider: GatewayProvider;
  isCheckoutEnabled(): boolean;
  buildCheckoutUrl(input: GatewayCheckoutRequest): string | null;
  verifyWebhookSignature(ctx: GatewayWebhookVerificationContext): boolean;
  normalizeWebhookPayload(
    body: unknown,
    defaultAccountNumber: string,
    now: Date,
  ): {
    input: NormalizedWebhookPayload;
    rawObject: Record<string, unknown>;
  };
}

function headerValue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const direct = headers[name.toLowerCase()] ?? headers[name];
  if (Array.isArray(direct)) return direct[0];
  return typeof direct === 'string' ? direct : undefined;
}

function timingSafeHexEqual(expectedHex: string, providedHex: string): boolean {
  if (!/^[0-9a-f]+$/i.test(expectedHex) || !/^[0-9a-f]+$/i.test(providedHex)) {
    return false;
  }
  const expected = Buffer.from(expectedHex.toLowerCase(), 'hex');
  const provided = Buffer.from(providedHex.toLowerCase(), 'hex');
  return (
    expected.length > 0 &&
    expected.length === provided.length &&
    timingSafeEqual(expected, provided)
  );
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function formatVnPayTimestamp(date: Date): string {
  const gmt7 = new Date(date.getTime() + 7 * 3_600_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    String(gmt7.getUTCFullYear()) +
    pad(gmt7.getUTCMonth() + 1) +
    pad(gmt7.getUTCDate()) +
    pad(gmt7.getUTCHours()) +
    pad(gmt7.getUTCMinutes()) +
    pad(gmt7.getUTCSeconds())
  );
}

function parseVnPayDate(raw: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(raw.trim());
  if (!m) throw new AppError(422, 'VALIDATION_FAILED');
  return new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+07:00`).toISOString();
}

export function buildVnPayCanonicalQuery(params: Record<string, unknown>): string {
  const entries = Object.entries(params)
    .filter(
      ([k, v]) =>
        k.startsWith('vnp_') &&
        k !== 'vnp_SecureHash' &&
        k !== 'vnp_SecureHashType' &&
        v !== undefined &&
        v !== null &&
        String(v) !== '',
    )
    .sort(([a], [b]) => a.localeCompare(b));
  return entries
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
}

export function signVnPayParams(params: Record<string, unknown>, secret: string): string {
  const query = buildVnPayCanonicalQuery(params);
  return createHmac('sha512', secret).update(query, 'utf8').digest('hex');
}

export function signMoMoIpnPayload(
  payload: Record<string, unknown>,
  accessKey: string,
  secret: string,
): string {
  const rawSignature = [
    `accessKey=${accessKey}`,
    `amount=${String(payload.amount ?? '')}`,
    `extraData=${String(payload.extraData ?? '')}`,
    `message=${String(payload.message ?? '')}`,
    `orderId=${String(payload.orderId ?? '')}`,
    `orderInfo=${String(payload.orderInfo ?? '')}`,
    `orderType=${String(payload.orderType ?? '')}`,
    `partnerCode=${String(payload.partnerCode ?? '')}`,
    `payType=${String(payload.payType ?? '')}`,
    `requestId=${String(payload.requestId ?? '')}`,
    `responseTime=${String(payload.responseTime ?? '')}`,
    `resultCode=${String(payload.resultCode ?? '')}`,
    `transId=${String(payload.transId ?? '')}`,
  ].join('&');
  return createHmac('sha256', secret).update(rawSignature, 'utf8').digest('hex');
}

export function signStripeWebhookPayload(
  rawBody: string | Buffer,
  secret: string,
  timestampSeconds = Math.floor(Date.now() / 1000),
): string {
  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  const sig = createHmac('sha256', secret)
    .update(`${timestampSeconds}.${bodyStr}`, 'utf8')
    .digest('hex');
  return `t=${timestampSeconds},v1=${sig}`;
}

export class VnPayGatewayAdapter implements PaymentGatewayAdapter {
  readonly provider = 'vnpay' as const;
  constructor(
    private readonly options: {
      tmnCode?: string;
      hashSecret?: string;
      returnUrl?: string;
      isProduction?: boolean;
    } = {},
  ) {}

  isCheckoutEnabled(): boolean {
    // Only sandbox checkout URL generation is implemented; never emit sandbox URLs in production or without real credentials.
    return Boolean(!this.options.isProduction && this.options.tmnCode && this.options.hashSecret);
  }

  buildCheckoutUrl(input: GatewayCheckoutRequest): string | null {
    if (!this.isCheckoutEnabled() || !this.options.tmnCode || !this.options.hashSecret) {
      return null;
    }
    const returnUrl = this.options.returnUrl ?? `${input.appOrigin}/student/hoc-phi`;
    const params: Record<string, string> = {
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: this.options.tmnCode,
      vnp_Amount: String(input.amountVnd * 100),
      vnp_CurrCode: 'VND',
      vnp_TxnRef: input.orderCode,
      vnp_OrderInfo: `FluentDuo ${input.orderCode}`,
      vnp_OrderType: 'education',
      vnp_Locale: 'vn',
      vnp_ReturnUrl: returnUrl,
      vnp_CreateDate: formatVnPayTimestamp(new Date(input.expiresAt.getTime() - 30 * 60_000)),
      vnp_ExpireDate: formatVnPayTimestamp(input.expiresAt),
    };
    const query = buildVnPayCanonicalQuery(params);
    const hash = signVnPayParams(params, this.options.hashSecret);
    return `https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?${query}&vnp_SecureHash=${hash}`;
  }

  verifyWebhookSignature(ctx: GatewayWebhookVerificationContext): boolean {
    if (!ctx.secret) return false;
    const record = asRecord(ctx.body);
    if (typeof record.vnp_SecureHash === 'string') {
      const expected = signVnPayParams(record, ctx.secret);
      return timingSafeHexEqual(expected, record.vnp_SecureHash);
    }
    return verifyWebhookSignature(
      ctx.rawBody,
      headerValue(ctx.headers, 'x-webhook-signature'),
      ctx.secret,
    );
  }

  normalizeWebhookPayload(
    body: unknown,
    defaultAccountNumber: string,
    now: Date,
  ): { input: NormalizedWebhookPayload; rawObject: Record<string, unknown> } {
    const record = asRecord(body);
    if ('vnp_TxnRef' in record || 'vnp_Amount' in record) {
      const txnRef = String(record.vnp_TxnRef ?? '').trim();
      const amountRaw = Number(record.vnp_Amount ?? 0);
      const txNo = String(record.vnp_TransactionNo ?? txnRef).trim();
      const responseCode = String(record.vnp_ResponseCode ?? '');
      const payDateRaw = typeof record.vnp_PayDate === 'string' ? record.vnp_PayDate : '';
      if (!txnRef || !txNo || !Number.isFinite(amountRaw) || amountRaw < 100) {
        throw new AppError(422, 'VALIDATION_FAILED');
      }
      const input: NormalizedWebhookPayload = {
        provider_tx_id: txNo,
        account_number: defaultAccountNumber,
        transfer_direction: responseCode === '00' ? 'in' : 'out',
        currency: 'VND',
        amount_vnd: Math.round(amountRaw / 100),
        transfer_content: `${txnRef} ${String(record.vnp_OrderInfo ?? '')}`.trim(),
        occurred_at: payDateRaw ? parseVnPayDate(payDateRaw) : now.toISOString(),
      };
      return {
        input,
        rawObject: {
          ...record,
          transfer_direction: input.transfer_direction,
          currency: input.currency,
        },
      };
    }
    return normalizeWebhookPayload('vnpay', body);
  }
}

export class MoMoGatewayAdapter implements PaymentGatewayAdapter {
  readonly provider = 'momo' as const;
  constructor(
    private readonly options: {
      partnerCode?: string;
      accessKey?: string;
      secretKey?: string;
      redirectUrl?: string;
      isProduction?: boolean;
    } = {},
  ) {}

  isCheckoutEnabled(): boolean {
    // Only non-production test redirect URL generation is implemented; never emit test-payment.momo.vn in production or without credentials.
    return Boolean(
      !this.options.isProduction &&
      this.options.partnerCode &&
      this.options.accessKey &&
      this.options.secretKey,
    );
  }

  buildCheckoutUrl(input: GatewayCheckoutRequest): string | null {
    if (!this.isCheckoutEnabled() || !this.options.partnerCode) {
      return null;
    }
    const redirectUrl = this.options.redirectUrl ?? `${input.appOrigin}/student/hoc-phi`;
    const params = new URLSearchParams({
      partnerCode: this.options.partnerCode,
      orderId: input.orderCode,
      amount: String(input.amountVnd),
      orderInfo: `Thanh toan ${input.orderCode}`,
      redirectUrl,
    });
    return `https://test-payment.momo.vn/v2/gateway/pay?${params.toString()}`;
  }

  verifyWebhookSignature(ctx: GatewayWebhookVerificationContext): boolean {
    if (!ctx.secret) return false;
    const record = asRecord(ctx.body);
    if (typeof record.signature === 'string') {
      const accessKey =
        this.options.accessKey ?? (typeof record.accessKey === 'string' ? record.accessKey : '');
      const expected = signMoMoIpnPayload(record, accessKey, ctx.secret);
      return timingSafeHexEqual(expected, record.signature);
    }
    return verifyWebhookSignature(
      ctx.rawBody,
      headerValue(ctx.headers, 'x-webhook-signature'),
      ctx.secret,
    );
  }

  normalizeWebhookPayload(
    body: unknown,
    defaultAccountNumber: string,
    now: Date,
  ): { input: NormalizedWebhookPayload; rawObject: Record<string, unknown> } {
    const record = asRecord(body);
    if ('orderId' in record && 'transId' in record) {
      const orderId = String(record.orderId ?? '').trim();
      const transId = String(record.transId ?? '').trim();
      const amount = Number(record.amount ?? 0);
      const resultCode = Number(record.resultCode ?? -1);
      const responseTime = Number(record.responseTime ?? now.getTime());
      if (!orderId || !transId || !Number.isSafeInteger(amount) || amount < 1) {
        throw new AppError(422, 'VALIDATION_FAILED');
      }
      const input: NormalizedWebhookPayload = {
        provider_tx_id: transId,
        account_number: defaultAccountNumber,
        transfer_direction: resultCode === 0 ? 'in' : 'out',
        currency: 'VND',
        amount_vnd: amount,
        transfer_content: `${orderId} ${String(record.orderInfo ?? '')}`.trim(),
        occurred_at: Number.isFinite(responseTime)
          ? new Date(responseTime).toISOString()
          : now.toISOString(),
      };
      return {
        input,
        rawObject: {
          ...record,
          transfer_direction: input.transfer_direction,
          currency: input.currency,
        },
      };
    }
    return normalizeWebhookPayload('momo', body);
  }
}

export class StripeGatewayAdapter implements PaymentGatewayAdapter {
  readonly provider = 'stripe' as const;
  constructor(
    private readonly options: {
      secretKey?: string;
      webhookSecret?: string;
      successUrl?: string;
      isProduction?: boolean;
    } = {},
  ) {}

  isCheckoutEnabled(): boolean {
    // No live Stripe Checkout Sessions API call is wired yet; disable in production and when credentials are absent.
    return Boolean(
      !this.options.isProduction && this.options.secretKey && this.options.webhookSecret,
    );
  }

  buildCheckoutUrl(input: GatewayCheckoutRequest): string | null {
    if (!this.isCheckoutEnabled()) {
      return null;
    }
    const successUrl = this.options.successUrl ?? `${input.appOrigin}/student/hoc-phi`;
    const params = new URLSearchParams({
      client_reference_id: input.orderCode,
      amount_total: String(input.amountVnd),
      currency: 'vnd',
      success_url: successUrl,
    });
    return `https://checkout.stripe.com/c/pay/${encodeURIComponent(input.orderCode)}?${params.toString()}`;
  }

  verifyWebhookSignature(ctx: GatewayWebhookVerificationContext): boolean {
    if (!ctx.secret) return false;
    const stripeHeader = headerValue(ctx.headers, 'stripe-signature');
    if (stripeHeader) {
      const parts = stripeHeader.split(',').map((p) => p.trim());
      const tPart = parts.find((p) => p.startsWith('t='));
      const v1Parts = parts.filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
      const timestamp = tPart ? tPart.slice(2) : '';
      if (!/^\d+$/.test(timestamp) || v1Parts.length === 0) return false;
      const signedPayload = `${timestamp}.${ctx.rawBody.toString('utf8')}`;
      const expected = createHmac('sha256', ctx.secret).update(signedPayload, 'utf8').digest('hex');
      return v1Parts.some((v1) => timingSafeHexEqual(expected, v1));
    }
    return verifyWebhookSignature(
      ctx.rawBody,
      headerValue(ctx.headers, 'x-webhook-signature'),
      ctx.secret,
    );
  }

  normalizeWebhookPayload(
    body: unknown,
    defaultAccountNumber: string,
    now: Date,
  ): { input: NormalizedWebhookPayload; rawObject: Record<string, unknown> } {
    const record = asRecord(body);
    if (
      typeof record.type === 'string' &&
      typeof record.data === 'object' &&
      record.data !== null
    ) {
      const dataObj = asRecord(asRecord(record.data).object);
      const eventId = String(record.id ?? dataObj.id ?? '').trim();
      const amount = Number(dataObj.amount_total ?? dataObj.amount_received ?? dataObj.amount ?? 0);
      const metadata = asRecord(dataObj.metadata);
      const refCode = String(
        dataObj.client_reference_id ?? metadata.order_code ?? dataObj.description ?? '',
      ).trim();
      const createdSec = Number(record.created ?? 0);
      const currency = String(dataObj.currency ?? 'vnd').toUpperCase();
      if (!eventId || !Number.isSafeInteger(amount) || amount < 1) {
        throw new AppError(422, 'VALIDATION_FAILED');
      }
      const isPaidEvent =
        record.type === 'checkout.session.completed' || record.type === 'payment_intent.succeeded';
      const input: NormalizedWebhookPayload = {
        provider_tx_id: eventId,
        account_number: defaultAccountNumber,
        transfer_direction: isPaidEvent ? 'in' : 'out',
        currency,
        amount_vnd: amount,
        transfer_content: refCode,
        occurred_at:
          Number.isFinite(createdSec) && createdSec > 0
            ? new Date(createdSec * 1000).toISOString()
            : now.toISOString(),
      };
      return {
        input,
        rawObject: {
          ...record,
          transfer_direction: input.transfer_direction,
          currency: input.currency,
        },
      };
    }
    return normalizeWebhookPayload('stripe', body);
  }
}

@Injectable()
export class GatewayAdapterRegistry {
  private readonly adapters: Map<GatewayProvider, PaymentGatewayAdapter>;

  constructor(@Optional() @Inject(AppConfig) private readonly config?: AppConfig) {
    const env = config?.env;
    const isProduction = env?.NODE_ENV === 'production';
    this.adapters = new Map<GatewayProvider, PaymentGatewayAdapter>([
      [
        'vnpay',
        new VnPayGatewayAdapter({
          isProduction,
          ...(env?.VNPAY_TMN_CODE ? { tmnCode: env.VNPAY_TMN_CODE } : {}),
          ...(env?.VNPAY_HASH_SECRET ? { hashSecret: env.VNPAY_HASH_SECRET } : {}),
          ...(env?.VNPAY_RETURN_URL ? { returnUrl: env.VNPAY_RETURN_URL } : {}),
        }),
      ],
      [
        'momo',
        new MoMoGatewayAdapter({
          isProduction,
          ...(env?.MOMO_PARTNER_CODE ? { partnerCode: env.MOMO_PARTNER_CODE } : {}),
          ...(env?.MOMO_ACCESS_KEY ? { accessKey: env.MOMO_ACCESS_KEY } : {}),
          ...(env?.MOMO_SECRET_KEY ? { secretKey: env.MOMO_SECRET_KEY } : {}),
          ...(env?.MOMO_REDIRECT_URL ? { redirectUrl: env.MOMO_REDIRECT_URL } : {}),
        }),
      ],
      [
        'stripe',
        new StripeGatewayAdapter({
          isProduction,
          ...(env?.STRIPE_SECRET_KEY ? { secretKey: env.STRIPE_SECRET_KEY } : {}),
          ...(env?.STRIPE_WEBHOOK_SECRET ? { webhookSecret: env.STRIPE_WEBHOOK_SECRET } : {}),
          ...(env?.STRIPE_SUCCESS_URL ? { successUrl: env.STRIPE_SUCCESS_URL } : {}),
        }),
      ],
    ]);
  }

  getAdapter(provider: GatewayProvider): PaymentGatewayAdapter | undefined {
    return this.adapters.get(provider);
  }

  isGatewayCheckoutEnabled(provider: GatewayProvider): boolean {
    return this.adapters.get(provider)?.isCheckoutEnabled() ?? false;
  }

  listEnabledExternalGateways(): GatewayProvider[] {
    return (['vnpay', 'momo', 'stripe'] as const).filter((provider) =>
      this.isGatewayCheckoutEnabled(provider),
    );
  }

  resolveWebhookSecret(provider: GatewayProvider): {
    secret: string;
    verificationMode: 'live_hmac' | 'sandbox_fixture';
  } {
    const env = this.config?.env;
    const isProduction = env?.NODE_ENV === 'production';
    const providerSecret =
      provider === 'vnpay'
        ? env?.VNPAY_HASH_SECRET
        : provider === 'momo'
          ? env?.MOMO_SECRET_KEY
          : provider === 'stripe'
            ? env?.STRIPE_WEBHOOK_SECRET
            : env?.BILLING_WEBHOOK_SECRET;

    if (providerSecret) {
      if (isProduction && providerSecret === SANDBOX_WEBHOOK_FALLBACK_SECRET) {
        return { secret: '', verificationMode: 'live_hmac' };
      }
      return { secret: providerSecret, verificationMode: 'live_hmac' };
    }
    if (!isProduction) {
      const fallback = env?.BILLING_WEBHOOK_SECRET ?? SANDBOX_WEBHOOK_FALLBACK_SECRET;
      return {
        secret: fallback,
        verificationMode: env?.BILLING_WEBHOOK_SECRET ? 'live_hmac' : 'sandbox_fixture',
      };
    }
    return { secret: '', verificationMode: 'live_hmac' };
  }
}
