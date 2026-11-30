import { useEffect, useEffectEvent, useState, type FormEvent } from 'react';
import { IconCheck, IconCopy, IconQrcode, IconRefresh } from '@tabler/icons-react';
import { ApiError, collectPages, request, timeoutSignal, useAction, useLoad } from '../../api';
import type { Enrollment, Output } from '../../api';
import { DemoCardCheckoutPanel } from '../../billing-demo-checkout';
import { VietQrSvg } from '../../billing-orders';
import { bankNameFromBin, billingErrorMessage, formatVnd } from '../../billing-types';
import type { PaymentOrder, PaymentOrderStatus } from '../../billing-types';
import { errorCode, errorMessage } from '../../copy';
import { fullDay, timeLabel } from '../../dates';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/admin/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/admin/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/admin/ui/empty';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/admin/ui/field';
import { Input } from '@/admin/ui/input';
import { Textarea } from '@/admin/ui/textarea';
import { LoadState } from '../../ui';
import { hasAdminPermission, useAdminUser } from '../admin-permissions';

const ORDER_STATUS_LABELS: Record<PaymentOrderStatus, string> = {
  pending: 'Chờ chuyển khoản',
  paid: 'Đã thanh toán',
  expired: 'Hết hạn',
  cancelled: 'Đã hủy',
};

const ORDER_STATUS_VARIANTS: Record<PaymentOrderStatus, 'warning' | 'success' | 'danger'> = {
  pending: 'warning',
  paid: 'success',
  expired: 'danger',
  cancelled: 'danger',
};

const ORDER_POLL_MS = 5_000;
type OrderQuote = Output<'/api/v1/enrollments/{id}/payment-order-quote'>;

function CompactCopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={`Sao chép ${label}`}
      onClick={() => void handleCopy()}
    >
      {copied ? <IconCheck /> : <IconCopy />}
    </Button>
  );
}

/** Shadcn VietQR order card for Admin payment management with Create Dialog and live 5s polling. */
export function AdminVietQrCard({
  enrollment,
  onOrderPaid,
  onOrdersChanged,
  revision = 0,
}: {
  enrollment: Enrollment;
  onOrderPaid?: (() => void) | undefined;
  onOrdersChanged?: (() => void) | undefined;
  revision?: number | undefined;
}) {
  const adminUser = useAdminUser();
  const canManageBilling =
    adminUser === undefined || hasAdminPermission(adminUser, 'billing.manage');
  const [units, setUnits] = useState<string>();
  const [selectedId, setSelectedId] = useState<string>();
  const [createOpen, setCreateOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<PaymentOrder>();
  const [cancelReason, setCancelReason] = useState('');
  const [notice, setNotice] = useState('');
  const [polledOrders, setPolledOrders] = useState<Record<string, PaymentOrder>>({});
  const [failedPollId, setFailedPollId] = useState<string>();
  const createAction = useAction();
  const cancelAction = useAction();

  const { result, reload } = useLoad(
    `payment-orders:${enrollment.id}:${revision}`,
    (signal) =>
      collectPages<PaymentOrder>('/payment-orders', { enrollment_id: enrollment.id }, signal),
    { retainOnReload: true },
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

  function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (!quote?.available) return;
    setNotice('');
    void createAction.run(
      async () => {
        const created = await createAction.send<PaymentOrder>(
          '/payment-orders',
          {
            method: 'POST',
            body: { enrollment_id: enrollment.id, credit_units: quote.credit_units },
          },
          true,
        );
        setSelectedId(created.id);
        setCreateOpen(false);
        setNotice(`Đã tạo mã VietQR cho lệnh ${created.order_code}.`);
        onOrdersChanged?.();
        reload();
      },
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  function handleCancelSubmit(event: FormEvent) {
    event.preventDefault();
    if (!cancelTarget || !canCancelTarget) return;
    void cancelAction.run(
      async () => {
        const cancelled = await cancelAction.send<PaymentOrder>(
          `/payment-orders/${cancelTarget.id}/cancellations`,
          {
            method: 'POST',
            body: { version: cancelTarget.version, reason: cancelReason.trim() },
          },
          true,
        );
        const resolvedCancelled: PaymentOrder =
          cancelled && cancelled.id
            ? cancelled
            : {
                ...cancelTarget,
                status: 'cancelled',
                can_cancel: false,
                version: cancelTarget.version + 1,
              };
        setPolledOrders((previous) => ({ ...previous, [resolvedCancelled.id]: resolvedCancelled }));
        setSelectedId(resolvedCancelled.id);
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
    <section aria-label="Lệnh thanh toán VietQR">
      <Card className="gap-4 py-4">
        <CardHeader className="flex flex-row items-start justify-between gap-3 px-4 pb-0">
          <div className="flex flex-col gap-1">
            <h2 data-slot="card-title" className="text-base leading-none font-semibold">
              Lệnh thanh toán VietQR
            </h2>
            <CardDescription className="text-xs">
              Tạo và theo dõi lệnh chuyển khoản của hồ sơ học này.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {canManageBilling && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  createAction.clearError();
                  setCreateOpen(true);
                }}
              >
                <IconQrcode data-icon="inline-start" />
                Tạo mã VietQR
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={() => {
                reload();
                defaults.reload();
                customQuote.reload();
                onOrderPaid?.();
              }}
              aria-label="Làm mới VietQR"
            >
              <IconRefresh />
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-3 px-4">
          {notice && (
            <Alert>
              <AlertDescription>{notice}</AlertDescription>
            </Alert>
          )}

          {result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: reload })}
            />
          ) : orders.length === 0 ? (
            <Empty className="border border-dashed p-6 md:p-6">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <IconQrcode />
                </EmptyMedia>
                <EmptyTitle className="text-sm font-medium">Chưa có mã chuyển khoản</EmptyTitle>
                <EmptyDescription className="text-xs">
                  Chưa có lệnh chuyển khoản VietQR nào cho hồ sơ này.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="flex flex-col gap-3">
              {activeOrder && (
                <>
                  {pendingId && (
                    <p className="text-xs text-muted-foreground" role="status">
                      {failedPollId === pendingId
                        ? 'Chưa thể kiểm tra trạng thái. Hệ thống sẽ thử lại. Bạn cũng có thể bấm Làm mới.'
                        : 'Trạng thái tự cập nhật trong khi bạn mở trang này.'}
                    </p>
                  )}

                  <div
                    data-testid="vietqr-card"
                    className="flex flex-col gap-3 rounded-lg border border-border bg-background/60 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
                          VietQR Napas247
                        </span>
                        <h3 className="font-mono text-sm font-semibold">
                          {activeOrder.order_code}
                        </h3>
                      </div>
                      <Badge
                        aria-live="polite"
                        aria-atomic="true"
                        variant={ORDER_STATUS_VARIANTS[activeOrder.status]}
                      >
                        {ORDER_STATUS_LABELS[activeOrder.status]}
                      </Badge>
                    </div>

                    {activeOrder.status === 'pending' && (
                      <div className="flex justify-center rounded-lg border border-border bg-white p-3">
                        <VietQrSvg
                          payload={activeOrder.qr_payload}
                          orderCode={activeOrder.order_code}
                        />
                      </div>
                    )}

                    <dl className="flex flex-col gap-2 text-xs">
                      {activeOrder.status === 'pending' && (
                        <>
                          <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
                            <dt className="text-muted-foreground">Ngân hàng</dt>
                            <dd className="font-medium text-foreground">
                              {bankNameFromBin(activeOrder.bank_bin)}
                            </dd>
                          </div>
                          <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
                            <dt className="text-muted-foreground">Số tài khoản</dt>
                            <dd className="flex items-center gap-1 font-mono font-medium text-foreground">
                              <span>{activeOrder.account_number}</span>
                              <CompactCopyButton
                                value={activeOrder.account_number}
                                label="số tài khoản"
                              />
                            </dd>
                          </div>
                          <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
                            <dt className="text-muted-foreground">Chủ tài khoản</dt>
                            <dd className="font-medium text-foreground">
                              {activeOrder.account_name}
                            </dd>
                          </div>
                          <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
                            <dt className="text-muted-foreground">Nội dung CK</dt>
                            <dd className="flex items-center gap-1 font-mono font-medium text-foreground">
                              <span className="truncate">{activeOrder.transfer_content}</span>
                              <CompactCopyButton
                                value={activeOrder.transfer_content}
                                label="nội dung chuyển khoản"
                              />
                            </dd>
                          </div>
                        </>
                      )}

                      <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
                        <dt className="text-muted-foreground">Số tiền</dt>
                        <dd className="flex items-center gap-1 font-medium text-foreground tabular-nums">
                          <span>{formatVnd(activeOrder.amount_vnd)}</span>
                          {activeOrder.status === 'pending' && (
                            <CompactCopyButton
                              value={String(activeOrder.amount_vnd)}
                              label="số tiền"
                            />
                          )}
                        </dd>
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
                        <dt className="text-muted-foreground">
                          {activeOrder.status === 'pending' || activeOrder.status === 'paid'
                            ? 'Số buổi nhận được'
                            : 'Số buổi của lệnh'}
                        </dt>
                        <dd className="font-medium text-foreground tabular-nums">
                          {activeOrder.credit_units} buổi
                        </dd>
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
                        <dt className="text-muted-foreground">
                          {activeOrder.paid_at ? 'Thời điểm thanh toán' : 'Hạn thanh toán'}
                        </dt>
                        <dd className="text-foreground tabular-nums">
                          {fullDay(activeOrder.paid_at ?? activeOrder.expires_at)} ·{' '}
                          {timeLabel(activeOrder.paid_at ?? activeOrder.expires_at)}
                        </dd>
                      </div>
                    </dl>

                    {canManageBilling &&
                      activeOrder.status === 'pending' &&
                      activeOrder.sandbox_checkout_available === true && (
                        <DemoCardCheckoutPanel
                          order={activeOrder}
                          onSettled={(res) => {
                            setPolledOrders((previous) => ({
                              ...previous,
                              [res.order.id]: res.order,
                            }));
                            setSelectedId(res.order.id);
                            if (res.scenario === 'approved') {
                              setNotice(
                                `Thanh toán thẻ demo thành công cho lệnh ${res.order.order_code} — đã tự động cộng ${res.order.credit_units} buổi học.`,
                              );
                            } else {
                              setNotice(
                                `Đã gửi giao dịch demo lệch số tiền (${res.webhook_event.exception_code ?? 'AMOUNT_MISMATCH'}) vào Hộp thư đối soát Admin.`,
                              );
                            }
                            onOrdersChanged?.();
                            onOrderPaid?.();
                            reload();
                          }}
                          onErrorRefresh={reload}
                        />
                      )}

                    {canManageBilling &&
                      activeOrder.status === 'pending' &&
                      activeOrder.can_cancel && (
                        <div className="pt-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              cancelAction.clearError();
                              setCancelReason('');
                              setCancelTarget(activeOrder);
                            }}
                          >
                            Hủy lệnh chuyển khoản
                          </Button>
                        </div>
                      )}
                  </div>
                </>
              )}

              {orders.length > 1 && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">
                    Các lệnh gần đây ({orders.length})
                  </span>
                  <div className="flex flex-col gap-1.5">
                    {orders.map((order) => (
                      <button
                        key={order.id}
                        type="button"
                        onClick={() => setSelectedId(order.id)}
                        className={cn(
                          'flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-xs transition-colors',
                          order.id === activeOrder?.id
                            ? 'border-primary bg-primary/5 text-foreground'
                            : 'border-border bg-background/40 text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                        )}
                      >
                        <span className="font-mono font-medium text-foreground tabular-nums">
                          {order.order_code} · {formatVnd(order.amount_vnd)}
                        </span>
                        <Badge variant={ORDER_STATUS_VARIANTS[order.status]}>
                          {ORDER_STATUS_LABELS[order.status]}
                        </Badge>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={createOpen}
        onOpenChange={(next) => !next && !createAction.busy && setCreateOpen(false)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tạo lệnh thanh toán VietQR</DialogTitle>
            <DialogDescription>
              Sinh mã QR chuyển khoản định danh để tự động cộng buổi học khi nhận tiền.
            </DialogDescription>
          </DialogHeader>

          {defaults.result.state !== 'ready' ? (
            <LoadState
              {...(defaults.result.state === 'error' && {
                message: defaults.result.message,
                retry: defaults.reload,
              })}
            />
          ) : defaults.result.data.can_choose_credit_units ? (
            <form onSubmit={handleCreate}>
              <FieldGroup className="gap-4">
                <Field>
                  <FieldLabel htmlFor={`qr-units-${enrollment.id}`}>
                    Số buổi học viên muốn mua
                  </FieldLabel>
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
                  {quote?.amount_vnd != null && (
                    <FieldDescription className="tabular-nums">
                      Tạm tính {formatVnd(quote.amount_vnd)}
                    </FieldDescription>
                  )}
                </Field>

                {customQuantity !== undefined && customQuote.result.state === 'error' && (
                  <Alert variant="destructive">
                    <AlertDescription>{customQuote.result.message}</AlertDescription>
                  </Alert>
                )}

                {initialQuote?.can_choose_credit_units && quote?.blocked_code && (
                  <Alert variant="destructive">
                    <AlertDescription>
                      {billingErrorMessage(new ApiError(quote.blocked_code, 422), errorMessage)}
                    </AlertDescription>
                  </Alert>
                )}

                {createAction.error && (
                  <Alert variant="destructive">
                    <AlertDescription>{createAction.error}</AlertDescription>
                  </Alert>
                )}

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={createAction.busy}
                    onClick={() => setCreateOpen(false)}
                  >
                    Quay lại
                  </Button>
                  <Button type="submit" disabled={createAction.busy || !quote?.available}>
                    <IconQrcode data-icon="inline-start" />
                    {createAction.busy ? 'Đang tạo mã…' : 'Tạo mã VietQR thanh toán'}
                  </Button>
                </DialogFooter>
              </FieldGroup>
            </form>
          ) : (
            <div className="flex flex-col gap-4">
              <Alert variant="destructive">
                <AlertDescription>
                  {billingErrorMessage(
                    new ApiError(defaults.result.data.blocked_code ?? 'REQUEST_FAILED', 409),
                    errorMessage,
                  )}
                </AlertDescription>
              </Alert>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                  Đóng
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(next) => !next && !cancelAction.busy && setCancelTarget(undefined)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Hủy lệnh thanh toán VietQR</DialogTitle>
            {cancelTarget && (
              <DialogDescription>
                Lệnh <span className="font-mono font-medium">{cancelTarget.order_code}</span> (
                {formatVnd(cancelTarget.amount_vnd)}) sẽ ngừng nhận chuyển khoản tự động.
              </DialogDescription>
            )}
          </DialogHeader>
          <form onSubmit={handleCancelSubmit}>
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor="cancel-order-reason">Lý do hủy lệnh</FieldLabel>
                <Textarea
                  id="cancel-order-reason"
                  value={cancelReason}
                  maxLength={1000}
                  required
                  onChange={(event) => setCancelReason(event.target.value)}
                />
              </Field>
              {cancelAction.error && (
                <Alert variant="destructive">
                  <AlertDescription>{cancelAction.error}</AlertDescription>
                </Alert>
              )}
              <DialogFooter>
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
                  disabled={cancelAction.busy || !canCancelTarget || !cancelReason.trim()}
                >
                  {cancelAction.busy ? 'Đang hủy…' : 'Xác nhận hủy lệnh'}
                </Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
