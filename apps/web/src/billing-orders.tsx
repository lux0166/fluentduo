import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import {
  IconCheck,
  IconCircleCheck,
  IconCircleX,
  IconClock,
  IconCopy,
  IconExternalLink,
  IconFileTypePdf,
  IconQrcode,
  IconRefresh,
} from '@tabler/icons-react';
import { ApiError, collectPages, request, timeoutSignal, useAction, useLoad } from './api';
import type { Enrollment } from './api';
import { errorCode, errorMessage } from './copy';
import { fullDay, timeLabel } from './dates';
import { Empty, Field, LoadState, Modal, Notice } from './ui';
import {
  bankNameFromBin,
  billingErrorMessage,
  formatVnd,
  gatewayProviderLabel,
  gatewaySubmitLabel,
  generateQrMatrix,
  hasRenderableVietQrDetails,
  isBillingPauseCode,
  isVietQrGateway,
  resolveEnabledGateways,
} from './billing-types';
import type {
  GatewayProvider,
  OrderQuote,
  PaymentOrder,
  PaymentOrderStatus,
} from './billing-types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { InfoTip } from '@/components/ui/info-tip';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

const ORDER_STATUS_LABELS: Record<PaymentOrderStatus, string> = {
  pending: 'Chờ chuyển khoản',
  paid: 'Đã thanh toán',
  expired: 'Hết hạn',
  cancelled: 'Đã hủy',
};
const ORDER_POLL_MS = 5_000;

export function OrderStatusBadge({
  status,
  live = false,
}: {
  status: PaymentOrderStatus;
  live?: boolean;
}) {
  const Icon = status === 'paid' ? IconCircleCheck : status === 'pending' ? IconClock : IconCircleX;
  return (
    <Badge
      aria-live={live ? 'polite' : undefined}
      aria-atomic={live ? 'true' : undefined}
      variant={status === 'paid' ? 'success' : status === 'pending' ? 'warning' : 'destructive'}
      className={
        'pill ' + (status === 'paid' ? 'positive' : status === 'pending' ? 'pending' : 'danger')
      }
    >
      <Icon size={14} aria-hidden="true" />
      <span>{ORDER_STATUS_LABELS[status]}</span>
    </Badge>
  );
}

function CopyFieldButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
    };
  }, []);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = undefined;
      }, 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="shrink-0"
      aria-label={copied ? `Đã sao chép ${label}` : `Sao chép ${label}`}
      onClick={() => void handleCopy()}
    >
      {copied ? (
        <IconCheck data-icon="inline-start" aria-hidden="true" />
      ) : (
        <IconCopy data-icon="inline-start" aria-hidden="true" />
      )}
      <span>{copied ? 'Đã sao chép' : 'Sao chép'}</span>
    </Button>
  );
}

export function VietQrSvg({ payload, orderCode }: { payload: string; orderCode: string }) {
  const matrix = useMemo(() => generateQrMatrix(payload), [payload]);
  const size = matrix.length;
  const quietZone = 4;
  const viewSize = size + quietZone * 2;
  const pathData = useMemo(() => {
    let d = '';
    for (let r = 0; r < size; r++) {
      const row = matrix[r];
      if (!row) continue;
      for (let c = 0; c < size; c++) {
        if (row[c]) {
          d += `M${c + quietZone},${r + quietZone}h1v1h-1z`;
        }
      }
    }
    return d;
  }, [matrix, size]);

  return (
    <svg
      className="size-44 rounded-lg border border-border bg-card p-1.5 sm:size-48"
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      role="img"
      aria-label={`Mã VietQR cho lệnh ${orderCode}`}
      shapeRendering="crispEdges"
    >
      <rect x={0} y={0} width={viewSize} height={viewSize} fill="#ffffff" />
      <path d={pathData} fill="#0f172a" />
    </svg>
  );
}

export function VietQrCard({
  order,
  onCancel,
}: {
  order: PaymentOrder;
  onCancel?: (() => void) | undefined;
}) {
  const pending = order.status === 'pending';
  const isVietQrOrder = isVietQrGateway(order.gateway_provider);
  const showVietQr = pending && hasRenderableVietQrDetails(order);
  const gatewayLabel = gatewayProviderLabel(order.gateway_provider);
  return (
    <div
      className={
        'rounded-lg border border-border bg-muted/30 p-4 sm:p-5 ' +
        (showVietQr ? 'grid gap-5 md:grid-cols-[auto_minmax(0,1fr)] md:items-start' : '')
      }
      data-testid="vietqr-card"
    >
      {showVietQr && (
        <div className="flex flex-col items-center gap-2">
          <VietQrSvg payload={order.qr_payload} orderCode={order.order_code} />
          <span className="text-xs font-medium text-muted-foreground">{gatewayLabel}</span>
        </div>
      )}
      <div className="flex flex-col gap-4 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-mono text-base font-semibold text-foreground">
              {order.order_code}
            </h3>
            {!showVietQr && <Badge variant="outline">{gatewayLabel}</Badge>}
            {order.voucher_code && (
              <Badge variant="secondary" className="font-mono text-xs whitespace-nowrap">
                {order.voucher_code} (-{formatVnd(order.discount_vnd)})
              </Badge>
            )}
          </div>
          <OrderStatusBadge status={order.status} live />
        </div>

        {pending && isVietQrOrder && !showVietQr && (
          <Notice tone="warning">
            Thông tin chuyển khoản VietQR cho lệnh này hiện không khả dụng. Vui lòng hủy lệnh hoặc
            liên hệ trung tâm để được hỗ trợ.
          </Notice>
        )}

        {pending && !isVietQrOrder && !order.checkout_url && (
          <Notice tone="warning">
            Liên kết cổng thanh toán {gatewayLabel} hiện không khả dụng. Vui lòng hủy lệnh hoặc chọn
            phương thức thanh toán khác.
          </Notice>
        )}

        <dl className="divide-y divide-border border-t border-border text-sm">
          {showVietQr && (
            <>
              <div className="flex flex-col gap-0.5 py-2.5">
                <dt className="text-xs text-muted-foreground">Ngân hàng</dt>
                <dd className="font-medium text-foreground">{bankNameFromBin(order.bank_bin)}</dd>
              </div>
              <div className="flex flex-col gap-1 py-2.5">
                <dt className="text-xs text-muted-foreground">Số tài khoản</dt>
                <dd className="flex flex-wrap items-center justify-between gap-2 font-mono font-semibold text-foreground">
                  <span className="min-w-0 break-all">{order.account_number}</span>
                  <CopyFieldButton value={order.account_number} label="số tài khoản" />
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 py-2.5">
                <dt className="text-xs text-muted-foreground">Chủ tài khoản</dt>
                <dd className="font-medium text-foreground">{order.account_name}</dd>
              </div>
              <div className="flex flex-col gap-1 py-2.5">
                <dt className="text-xs text-muted-foreground">Nội dung chuyển khoản</dt>
                <dd className="flex flex-wrap items-center justify-between gap-2 font-mono font-semibold text-foreground">
                  <span className="min-w-0 break-all">{order.transfer_content}</span>
                  <CopyFieldButton value={order.transfer_content} label="nội dung chuyển khoản" />
                </dd>
              </div>
            </>
          )}
          <div className="flex flex-col gap-1 py-2.5">
            <dt className="text-xs text-muted-foreground">Số tiền</dt>
            <dd className="flex flex-wrap items-center justify-between gap-2 font-semibold tabular-nums text-foreground">
              <span className="whitespace-nowrap">{formatVnd(order.amount_vnd)}</span>
              {showVietQr && <CopyFieldButton value={String(order.amount_vnd)} label="số tiền" />}
            </dd>
          </div>
          {order.discount_vnd > 0 && (
            <div className="flex flex-col gap-0.5 py-2.5">
              <dt className="text-xs text-muted-foreground">Ưu đãi đã áp dụng</dt>
              <dd className="font-medium tabular-nums text-status-success-fg">
                <span className="whitespace-nowrap">-{formatVnd(order.discount_vnd)}</span> (
                {order.voucher_code})
              </dd>
            </div>
          )}
          <div className="flex flex-col gap-0.5 py-2.5">
            <dt className="text-xs text-muted-foreground">
              {pending || order.status === 'paid' ? 'Số buổi nhận được' : 'Số buổi của lệnh'}
            </dt>
            <dd className="font-medium tabular-nums text-foreground">{order.credit_units} buổi</dd>
          </div>
          <div className="flex flex-col gap-0.5 py-2.5 last:pb-0">
            <dt className="text-xs text-muted-foreground">
              {order.paid_at ? 'Thời điểm thanh toán' : 'Hạn thanh toán'}
            </dt>
            <dd className="font-medium tabular-nums text-foreground">
              {fullDay(order.paid_at ?? order.expires_at)} ·{' '}
              {timeLabel(order.paid_at ?? order.expires_at)}
            </dd>
          </div>
        </dl>

        {pending && order.checkout_url && (
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <a
                href={order.checkout_url}
                target="_blank"
                rel="noopener noreferrer"
                aria-describedby={`gateway-tab-${order.id}`}
              >
                <IconExternalLink data-icon="inline-start" aria-hidden="true" />
                <span>Mở cổng thanh toán {gatewayLabel}</span>
              </a>
            </Button>
            <span id={`gateway-tab-${order.id}`} className="sr-only">
              Mở trang thanh toán ở tab mới
            </span>
          </div>
        )}

        {order.status === 'paid' && order.payment_id && (
          <div className="border-t border-border pt-3">
            <Button asChild variant="outline" size="sm">
              <a
                href={`/api/v1/payment-records/${encodeURIComponent(order.payment_id)}/invoice.pdf`}
                target="_blank"
                rel="noopener noreferrer"
                aria-describedby={`order-invoice-tab-${order.id}`}
              >
                <IconFileTypePdf data-icon="inline-start" aria-hidden="true" />
                <span>Tải hóa đơn PDF</span>
              </a>
            </Button>
            <span id={`order-invoice-tab-${order.id}`} className="sr-only">
              Mở hóa đơn PDF ở tab mới
            </span>
          </div>
        )}

        {order.status === 'pending' && onCancel && (
          <div className="border-t border-border pt-3">
            <Button type="button" variant="outline" size="sm" onClick={onCancel}>
              {isVietQrOrder ? 'Hủy lệnh chuyển khoản' : 'Hủy lệnh thanh toán'}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

export function PaymentOrdersPanel({
  enrollment,
  onOrderPaid,
  onOrdersChanged,
  revision = 0,
  role = 'student',
}: {
  enrollment: Enrollment;
  onOrderPaid?: () => void;
  onOrdersChanged?: () => void;
  revision?: number;
  role?: 'admin' | 'student';
}) {
  const [units, setUnits] = useState<string>();
  const [gatewayProvider, setGatewayProvider] = useState<'default' | GatewayProvider>('default');
  const [selectedId, setSelectedId] = useState<string>();
  const [cancelTarget, setCancelTarget] = useState<PaymentOrder>();
  const [cancelReason, setCancelReason] = useState('');
  const [notice, setNotice] = useState('');
  const [polledOrders, setPolledOrders] = useState<Record<string, PaymentOrder>>({});
  const [failedPollId, setFailedPollId] = useState<string>();
  const createAction = useAction();
  const cancelAction = useAction();

  const { result, reload } = useLoad(`payment-orders:${enrollment.id}:${revision}`, (signal) =>
    collectPages<PaymentOrder>('/payment-orders', { enrollment_id: enrollment.id }, signal),
  );

  const quotePath = '/enrollments/' + enrollment.id + '/payment-order-quote';
  const defaults = useLoad(quotePath + ':' + enrollment.version, (signal) =>
    request<OrderQuote>(quotePath, { signal }),
  );
  const initialQuote = defaults.result.state === 'ready' ? defaults.result.data : undefined;
  const quantity = units === undefined ? initialQuote?.credit_units : Number(units);
  const customQuantity =
    initialQuote &&
    quantity !== undefined &&
    Number.isInteger(quantity) &&
    quantity >= initialQuote.min_credit_units &&
    quantity <= initialQuote.max_credit_units &&
    quantity !== initialQuote.credit_units
      ? quantity
      : undefined;
  const customQuote = useLoad(
    quotePath + ':' + enrollment.version + ':' + customQuantity,
    (signal) =>
      customQuantity === undefined
        ? Promise.resolve(null)
        : request<OrderQuote>(quotePath + '?credit_units=' + customQuantity, { signal }),
  );
  const quote =
    quantity === initialQuote?.credit_units
      ? initialQuote
      : customQuote.result.state === 'ready'
        ? customQuote.result.data
        : undefined;

  const { collectionEnabled, gateways: enabledGateways } = resolveEnabledGateways(
    quote ?? initialQuote,
  );
  const selectedGateway: GatewayProvider | undefined =
    gatewayProvider !== 'default' && enabledGateways.includes(gatewayProvider)
      ? gatewayProvider
      : enabledGateways[0];
  const blockedQuoteCode =
    defaults.result.state === 'ready'
      ? (defaults.result.data.blocked_code ??
        (!collectionEnabled
          ? 'BILLING_COLLECTION_DISABLED'
          : enabledGateways.length === 0
            ? 'BILLING_BANK_NOT_CONFIGURED'
            : 'REQUEST_FAILED'))
      : 'REQUEST_FAILED';

  const orders =
    result.state === 'ready'
      ? result.data.map((order) => {
          const latest = polledOrders[order.id];
          return latest && latest.version >= order.version ? latest : order;
        })
      : [];
  const activeOrder =
    orders.find((order) => order.id === selectedId) ??
    orders.find((order) => order.status === 'pending') ??
    orders[0];
  const canCancelTarget = orders.some(
    ({ id, can_cancel }) => id === cancelTarget?.id && can_cancel,
  );
  const pendingId = activeOrder?.status === 'pending' ? activeOrder.id : undefined;
  const applyOrderStatus = useEffectEvent((order: PaymentOrder) => {
    setPolledOrders((previous) => ({ ...previous, [order.id]: order }));
    setSelectedId(order.id);
    if (order.status === 'paid') onOrderPaid?.();
  });

  useEffect(() => {
    if (!pendingId) return;
    const controller = new AbortController();
    let timer: number;
    let delay = ORDER_POLL_MS;

    async function checkStatus() {
      if (!document.hidden) {
        try {
          const order = await request<PaymentOrder>('/payment-orders/' + pendingId, {
            signal: AbortSignal.any([controller.signal, timeoutSignal()]),
          });
          if (controller.signal.aborted) return;
          setFailedPollId(undefined);
          if (order.status !== 'pending') {
            applyOrderStatus(order);
            return;
          }
          delay = ORDER_POLL_MS;
        } catch {
          if (controller.signal.aborted) return;
          setFailedPollId(pendingId);
          delay = Math.min(delay * 2, 30_000);
        }
      }
      timer = window.setTimeout(() => void checkStatus(), delay);
    }

    timer = window.setTimeout(() => void checkStatus(), delay);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [pendingId]);

  function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    if (!quote?.available || !collectionEnabled || !selectedGateway) return;
    const explicitGateway =
      Array.isArray(quote.available_gateways) && quote.available_gateways.includes(selectedGateway)
        ? selectedGateway
        : gatewayProvider !== 'default'
          ? gatewayProvider
          : undefined;
    setNotice('');
    void createAction.run(
      async () => {
        const created = await createAction.send<PaymentOrder>(
          '/payment-orders',
          {
            method: 'POST',
            body: {
              enrollment_id: enrollment.id,
              credit_units: quote.credit_units,
              ...(explicitGateway ? { gateway_provider: explicitGateway } : {}),
            },
          },
          true,
        );
        setSelectedId(created.id);
        setNotice(
          isVietQrGateway(created.gateway_provider)
            ? `Đã tạo mã VietQR cho lệnh ${created.order_code}.`
            : `Đã tạo lệnh ${gatewayProviderLabel(created.gateway_provider)} ${created.order_code}.`,
        );
        onOrdersChanged?.();
        reload();
      },
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  function handleCancelSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!cancelTarget || !canCancelTarget) return;
    void cancelAction.run(
      async () => {
        await cancelAction.send(
          `/payment-orders/${encodeURIComponent(cancelTarget.id)}/cancellations`,
          {
            method: 'POST',
            body: { version: cancelTarget.version, reason: cancelReason.trim() },
          },
          true,
        );
        setCancelTarget(undefined);
        setCancelReason('');
        setNotice('Đã hủy lệnh thanh toán.');
        onOrdersChanged?.();
        reload();
      },
      (caught) => {
        if (['VERSION_CONFLICT', 'INVALID_STATE'].includes(errorCode(caught))) reload();
        return billingErrorMessage(caught, errorMessage);
      },
    );
  }

  return (
    <Card aria-label={role === 'admin' ? 'Lệnh thanh toán VietQR' : 'Học phí và mã VietQR'}>
      <CardContent className="flex flex-col gap-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              {role === 'admin' ? 'Lệnh thanh toán VietQR' : 'Học phí & VietQR'}
            </h2>
            <InfoTip label="Thông tin thanh toán VietQR">
              {role === 'admin'
                ? 'Theo dõi lệnh chuyển khoản VietQR của hồ sơ học này.'
                : 'Quét mã VietQR hoặc chuyển khoản đúng nội dung để hệ thống tự động cộng buổi học.'}
            </InfoTip>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              reload();
              onOrderPaid?.();
            }}
          >
            <IconRefresh data-icon="inline-start" aria-hidden="true" />
            <span>Làm mới</span>
          </Button>
        </div>

        {notice && <Notice>{notice}</Notice>}
        {createAction.error && <Notice error>{createAction.error}</Notice>}

        {defaults.result.state !== 'ready' ? (
          <LoadState
            {...(defaults.result.state === 'error' && {
              message: defaults.result.message,
              retry: defaults.reload,
            })}
          />
        ) : defaults.result.data.can_choose_credit_units &&
          collectionEnabled &&
          enabledGateways.length > 0 &&
          selectedGateway ? (
          <form
            className="grid items-end gap-3 border-t border-border pt-4 sm:grid-cols-[minmax(0,14rem)_minmax(0,12rem)_auto]"
            onSubmit={handleCreate}
          >
            <Field
              id={`qr-units-${enrollment.id}`}
              label={role === 'admin' ? 'Số buổi học viên muốn mua' : 'Số buổi muốn mua'}
              help={
                quote?.amount_vnd != null ? 'Tạm tính ' + formatVnd(quote.amount_vnd) : undefined
              }
            >
              <Input
                id={`qr-units-${enrollment.id}`}
                type="number"
                min={defaults.result.data.min_credit_units}
                max={defaults.result.data.max_credit_units}
                step={1}
                value={units ?? String(defaults.result.data.credit_units)}
                onChange={(event) => setUnits(event.target.value)}
                required
              />
            </Field>
            <Field id={`qr-gateway-${enrollment.id}`} label="Cổng thanh toán">
              <select
                id={`qr-gateway-${enrollment.id}`}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                value={selectedGateway}
                onChange={(event) => setGatewayProvider(event.target.value as GatewayProvider)}
              >
                {enabledGateways.map((provider) => (
                  <option key={provider} value={provider}>
                    {gatewayProviderLabel(provider)}
                  </option>
                ))}
              </select>
            </Field>
            <div className="sm:pb-0.5">
              <Button type="submit" disabled={createAction.busy || !quote?.available}>
                {isVietQrGateway(selectedGateway) ? (
                  <IconQrcode data-icon="inline-start" aria-hidden="true" />
                ) : (
                  <IconExternalLink data-icon="inline-start" aria-hidden="true" />
                )}
                <span>{gatewaySubmitLabel(selectedGateway, createAction.busy)}</span>
              </Button>
            </div>
          </form>
        ) : (
          <Notice
            tone={isBillingPauseCode(blockedQuoteCode) || !collectionEnabled ? 'warning' : 'error'}
          >
            {billingErrorMessage(
              new ApiError(
                blockedQuoteCode,
                isBillingPauseCode(blockedQuoteCode) || !collectionEnabled ? 503 : 409,
              ),
              errorMessage,
            )}
          </Notice>
        )}

        {customQuantity !== undefined && customQuote.result.state === 'error' && (
          <LoadState message={customQuote.result.message} retry={customQuote.reload} />
        )}
        {initialQuote?.can_choose_credit_units && quote?.blocked_code && (
          <Notice error>
            {billingErrorMessage(new ApiError(quote.blocked_code, 422), errorMessage)}
          </Notice>
        )}

        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : orders.length === 0 ? (
          <Empty>Chưa có lệnh chuyển khoản VietQR nào cho hồ sơ này.</Empty>
        ) : (
          <div className="flex flex-col gap-5">
            {activeOrder && (
              <div className="flex flex-col gap-2.5">
                {pendingId && (
                  <p className="text-xs text-muted-foreground" role="status">
                    {failedPollId === pendingId
                      ? 'Chưa thể kiểm tra trạng thái. Hệ thống sẽ thử lại. Bạn cũng có thể bấm Làm mới.'
                      : 'Trạng thái tự cập nhật trong khi bạn mở trang này.'}
                  </p>
                )}
                <VietQrCard
                  order={activeOrder}
                  {...(activeOrder.can_cancel && {
                    onCancel: () => {
                      cancelAction.clearError();
                      setCancelReason('');
                      setCancelTarget(activeOrder);
                    },
                  })}
                />
              </div>
            )}

            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-foreground">Lịch sử lệnh VietQR</h3>
              <div className="divide-y divide-border border-t border-border">
                {orders.map((order) => (
                  <div
                    className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                    key={order.id}
                  >
                    <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                      <strong className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm font-semibold tabular-nums text-foreground">
                        <span className="font-mono whitespace-nowrap">{order.order_code}</span>
                        <span className="whitespace-nowrap">{formatVnd(order.amount_vnd)}</span>
                        <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
                          ({order.credit_units} buổi)
                        </span>
                      </strong>
                      <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground tabular-nums">
                        <span className="whitespace-nowrap">
                          Tạo lúc {fullDay(order.created_at)}
                        </span>
                        <span className="whitespace-nowrap">
                          · Hạn {fullDay(order.expires_at)} {timeLabel(order.expires_at)}
                        </span>
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                      <OrderStatusBadge status={order.status} />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setSelectedId(order.id)}
                      >
                        {order.status === 'pending' ? 'Xem mã' : 'Xem chi tiết'}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {cancelTarget && (
          <Modal
            title={`Hủy lệnh ${cancelTarget.order_code}`}
            close={() => setCancelTarget(undefined)}
            busy={cancelAction.busy}
            initialFocusId="cancel-order-reason"
          >
            <p className="text-sm text-muted-foreground">
              Lệnh thanh toán {formatVnd(cancelTarget.amount_vnd)} cho {cancelTarget.credit_units}{' '}
              buổi sẽ bị hủy và không thể tự động đối soát nữa.
            </p>
            <form className="flex flex-col gap-4 mt-4" onSubmit={handleCancelSubmit}>
              <Field id="cancel-order-reason" label="Lý do hủy">
                <Textarea
                  id="cancel-order-reason"
                  value={cancelReason}
                  maxLength={1000}
                  required
                  onChange={(event) => setCancelReason(event.target.value)}
                />
              </Field>
              {!canCancelTarget && result.state === 'ready' && (
                <Notice error>
                  Lệnh đã thay đổi trạng thái. Kiểm tra chi tiết lệnh trước khi tiếp tục.
                </Notice>
              )}
              {cancelAction.error && <Notice error>{cancelAction.error}</Notice>}
              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={cancelAction.busy}
                  onClick={() => setCancelTarget(undefined)}
                >
                  Quay lại
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={cancelAction.busy || !cancelReason.trim() || !canCancelTarget}
                >
                  {cancelAction.busy ? 'Đang hủy…' : 'Xác nhận hủy lệnh'}
                </Button>
              </div>
            </form>
          </Modal>
        )}
      </CardContent>
    </Card>
  );
}
