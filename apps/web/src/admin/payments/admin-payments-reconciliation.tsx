import { useState, type FormEvent } from 'react';
import { IconCheck, IconEyeOff, IconRefresh, IconShieldCheck } from '@tabler/icons-react';
import { collectPages, request, useAction, useLoad } from '../../api';
import type { Enrollment } from '../../api';
import { WEBHOOK_EXCEPTION_LABELS, billingErrorMessage, formatVnd } from '../../billing-types';
import type {
  CreditLot,
  CreditLotsResponse,
  PaymentOrder,
  WebhookEvent,
  WebhookEventStatus,
} from '../../billing-types';
import { errorCode, errorMessage } from '../../copy';
import { fullDay, timeLabel } from '../../dates';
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
import { Field, FieldGroup, FieldLabel } from '@/admin/ui/field';
import { Tabs, TabsList, TabsTrigger } from '@/admin/ui/tabs';
import { Textarea } from '@/admin/ui/textarea';
import { LoadState } from '../../ui';
import { hasAdminPermission, useAdminUser } from '../admin-permissions';

const WEBHOOK_STATUS_LABELS: Record<WebhookEventStatus, string> = {
  received: 'Đang tiếp nhận',
  matched: 'Đã khớp tự động',
  needs_review: 'Cần rà soát',
  reconciled: 'Đã đối soát tay',
  ignored: 'Đã bỏ qua',
};

const FILTER_TABS: ReadonlyArray<{ value: WebhookEventStatus | 'all'; label: string }> = [
  { value: 'needs_review', label: 'Cần rà soát' },
  { value: 'all', label: 'Tất cả' },
  { value: 'matched', label: 'Đã khớp' },
  { value: 'reconciled', label: 'Đối soát tay' },
  { value: 'ignored', label: 'Đã bỏ qua' },
];

const SELECT_CLASS =
  'h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

/** Shadcn Reconciliation Inbox card for bank webhook exceptions and legacy lot verification. */
export function AdminReconciliationCard({
  enrollment,
  onChanged,
  hideWhenEmpty = false,
}: {
  enrollment?: Enrollment | undefined;
  onChanged?: (() => void) | undefined;
  hideWhenEmpty?: boolean | undefined;
}) {
  const adminUser = useAdminUser();
  const canManageBilling =
    adminUser === undefined || hasAdminPermission(adminUser, 'billing.manage');
  const [filter, setFilter] = useState<WebhookEventStatus | 'all'>('needs_review');
  const [reconcileTarget, setReconcileTarget] = useState<WebhookEvent>();
  const [ignoreTarget, setIgnoreTarget] = useState<WebhookEvent>();
  const [verifyTarget, setVerifyTarget] = useState<CreditLot>();
  const [chosenOrderId, setChosenOrderId] = useState<string>();
  const [consentRequiredFor, setConsentRequiredFor] = useState<string>();
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');
  const [panelError, setPanelError] = useState('');
  const action = useAction();

  const { result, reload } = useLoad(
    `webhook-inbox:${filter}:${enrollment?.id ?? 'all'}`,
    async (signal) => {
      const [events, lotsResponse] = await Promise.all([
        collectPages<WebhookEvent>(
          '/billing/webhook-events',
          filter === 'all' ? {} : { status: filter },
          signal,
        ),
        enrollment
          ? request<CreditLotsResponse>(`/enrollments/${enrollment.id}/credit-lots`, { signal })
          : Promise.resolve(null),
      ]);
      return { events, lotsResponse };
    },
  );

  const ordersLoad = useLoad(`reconcile-orders:${enrollment?.id ?? 'all'}`, async (signal) => {
    const pages = await Promise.all(
      ['pending', 'expired'].map((status) =>
        collectPages<PaymentOrder>('/payment-orders', { status }, signal),
      ),
    );
    return [...new Map(pages.flat().map((order) => [order.id, order])).values()].sort(
      (a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id),
    );
  });

  const legacyLots =
    result.state === 'ready' && Array.isArray(result.data.lotsResponse?.lots)
      ? result.data.lotsResponse.lots.filter((lot) => lot.lot_source === 'legacy_unreconciled')
      : [];

  const listedOrders = ordersLoad.result.state === 'ready' ? ordersLoad.result.data : [];
  const linkedOrderId = reconcileTarget?.order_id;
  const matchingOrder = listedOrders.find((order) => order.id === linkedOrderId);
  const missingLinkedOrderId = linkedOrderId && !matchingOrder ? linkedOrderId : undefined;
  const linkedOrder = useLoad(missingLinkedOrderId ?? '', (signal) =>
    missingLinkedOrderId
      ? request<PaymentOrder>('/payment-orders/' + missingLinkedOrderId, { signal })
      : Promise.resolve(null),
  );
  const loadedOrder = linkedOrder.result.state === 'ready' ? linkedOrder.result.data : null;
  const eligibleLoadedOrder =
    loadedOrder && (loadedOrder.status === 'pending' || loadedOrder.status === 'expired')
      ? loadedOrder
      : null;
  const selectedOrderId = chosenOrderId ?? matchingOrder?.id ?? eligibleLoadedOrder?.id ?? '';
  const reconcileOrders = eligibleLoadedOrder
    ? [eligibleLoadedOrder, ...listedOrders]
    : listedOrders;

  function openReconcileModal(event: WebhookEvent) {
    action.clearError();
    setReason('');
    setNotice('');
    setPanelError('');
    setChosenOrderId(undefined);
    setConsentRequiredFor(undefined);
    setReconcileTarget(event);
  }

  function handleResolve(mode: 'reconcile' | 'ignore', event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = mode === 'reconcile' ? reconcileTarget : ignoreTarget;
    if (!target) return;
    const learnerConsented =
      mode === 'reconcile' && new FormData(event.currentTarget).has('mentor-consent');
    setNotice('');
    setPanelError('');
    void action.run(
      async () => {
        try {
          await action.send(
            `/billing/webhook-events/${target.id}/resolutions`,
            {
              method: 'POST',
              body: {
                action: mode,
                ...(mode === 'reconcile' ? { order_id: selectedOrderId } : {}),
                ...(learnerConsented && { learner_consented_to_mentor_change: true }),
                version: target.version,
                reason: reason.trim(),
              },
            },
            true,
          );
          setReconcileTarget(undefined);
          setIgnoreTarget(undefined);
          setReason('');
          setNotice(
            mode === 'reconcile'
              ? 'Đã đối soát giao dịch và cộng buổi học cho học viên.'
              : 'Đã đánh dấu bỏ qua giao dịch webhook.',
          );
          reload();
          ordersLoad.reload();
          onChanged?.();
        } catch (caught) {
          if (errorCode(caught) === 'MENTOR_CHANGE_CONSENT_REQUIRED')
            setConsentRequiredFor(selectedOrderId);
          if (errorCode(caught) === 'VERSION_CONFLICT') {
            setReconcileTarget(undefined);
            setIgnoreTarget(undefined);
            setReason('');
            setPanelError(
              'Dữ liệu đã thay đổi ở nơi khác. Hệ thống đã tải phiên bản mới nhất, vui lòng kiểm tra lại.',
            );
            reload();
            ordersLoad.reload();
            onChanged?.();
            return;
          }
          throw caught;
        }
      },
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  function handleVerifyLegacy(event: FormEvent) {
    event.preventDefault();
    if (!verifyTarget) return;
    setNotice('');
    setPanelError('');
    void action.run(
      async () => {
        try {
          await action.send(`/payment-records/${verifyTarget.payment_id}/lot-verifications`, {
            method: 'POST',
            body: { version: verifyTarget.payment_version, reason: reason.trim() },
          });
          setVerifyTarget(undefined);
          setReason('');
          setNotice('Đã xác minh nguồn thu cho lô buổi học cũ.');
          reload();
          ordersLoad.reload();
          onChanged?.();
        } catch (caught) {
          if (errorCode(caught) === 'VERSION_CONFLICT') {
            setVerifyTarget(undefined);
            setReason('');
            setPanelError(
              'Dữ liệu đã thay đổi ở nơi khác. Hệ thống đã tải phiên bản mới nhất, vui lòng kiểm tra lại.',
            );
            reload();
            ordersLoad.reload();
            onChanged?.();
            return;
          }
          throw caught;
        }
      },
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  if (
    hideWhenEmpty &&
    !notice &&
    (result.state !== 'ready' || (result.data.events.length === 0 && legacyLots.length === 0))
  ) {
    return null;
  }

  return (
    <section aria-label="Hộp thư đối soát chuyển khoản">
      <Card className="gap-4 py-4">
        <CardHeader className="flex flex-row items-start justify-between gap-3 px-4 pb-0">
          <div className="flex flex-col gap-1">
            <h2 data-slot="card-title" className="text-base leading-none font-semibold">
              Hộp thư đối soát chuyển khoản
            </h2>
            <CardDescription className="text-xs">
              Theo dõi giao dịch ngân hàng tự động và xử lý ngoại lệ.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={() => {
              reload();
              ordersLoad.reload();
            }}
            aria-label="Làm mới hộp thư đối soát"
          >
            <IconRefresh />
          </Button>
        </CardHeader>

        <CardContent className="flex flex-col gap-3 px-4">
          {notice && (
            <Alert role="status">
              <AlertDescription>{notice}</AlertDescription>
            </Alert>
          )}
          {panelError && (
            <Alert variant="destructive">
              <AlertDescription>{panelError}</AlertDescription>
            </Alert>
          )}

          <Tabs
            value={filter}
            onValueChange={(next) => setFilter(next as WebhookEventStatus | 'all')}
          >
            <TabsList className="h-auto w-full flex-wrap justify-start">
              {FILTER_TABS.map((tab) => (
                <TabsTrigger key={tab.value} value={tab.value} className="text-xs">
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          {legacyLots.length > 0 && (
            <Alert>
              <IconShieldCheck />
              <AlertDescription className="flex w-full flex-col gap-2">
                <span className="font-medium text-foreground">
                  Giao dịch cũ cần xác minh nguồn thu ({legacyLots.length})
                </span>
                <div className="flex w-full flex-col gap-2">
                  {legacyLots.map((lot) => (
                    <div
                      key={lot.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background/60 px-3 py-2"
                    >
                      <div className="flex min-w-0 flex-col gap-0.5 text-xs">
                        <span className="font-medium text-foreground tabular-nums">
                          {lot.payment_reference} · {formatVnd(lot.amount_vnd)} ({lot.total_units}{' '}
                          buổi)
                        </span>
                        <span className="text-muted-foreground">
                          Trạng thái lô: Dữ liệu cũ chưa đối soát
                        </span>
                      </div>
                      {canManageBilling && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            action.clearError();
                            setReason('');
                            setVerifyTarget(lot);
                          }}
                        >
                          <IconShieldCheck data-icon="inline-start" />
                          Xác minh nguồn thu
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </AlertDescription>
            </Alert>
          )}

          {result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: reload })}
            />
          ) : result.data.events.length === 0 ? (
            <Empty className="border border-dashed p-6 md:p-6">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <IconCheck />
                </EmptyMedia>
                <EmptyTitle className="text-sm font-medium">Chưa có giao dịch cần xử lý</EmptyTitle>
                <EmptyDescription className="text-xs">
                  Không có sự kiện chuyển khoản nào trong mục này.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="flex flex-col gap-2">
              {result.data.events.map((item) => (
                <div
                  key={item.id}
                  className="list-row flex flex-col gap-2.5 rounded-lg border border-border bg-background/50 p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-col gap-0.5 text-sm">
                      <span className="font-medium text-foreground tabular-nums">
                        {item.provider_tx_id} · {formatVnd(item.amount_vnd)} · STK{' '}
                        {item.account_number}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Nội dung: {item.transfer_content || '(trống)'} · {fullDay(item.occurred_at)}{' '}
                        {timeLabel(item.occurred_at)}
                      </span>
                      {item.exception_code && (
                        <span className="text-xs text-destructive">
                          Lý do ngoại lệ:{' '}
                          {WEBHOOK_EXCEPTION_LABELS[item.exception_code] ?? item.exception_code}
                        </span>
                      )}
                      {item.reconciliation_note && (
                        <span className="text-xs text-muted-foreground">
                          Ghi chú: {item.reconciliation_note}
                        </span>
                      )}
                    </div>
                    <Badge
                      variant={
                        item.status === 'matched' || item.status === 'reconciled'
                          ? 'success'
                          : item.status === 'needs_review'
                            ? 'warning'
                            : 'secondary'
                      }
                    >
                      {WEBHOOK_STATUS_LABELS[item.status]}
                    </Badge>
                  </div>

                  {canManageBilling && item.status === 'needs_review' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="button" size="sm" onClick={() => openReconcileModal(item)}>
                        <IconCheck data-icon="inline-start" />
                        Đối soát với lệnh
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          action.clearError();
                          setReason('');
                          setIgnoreTarget(item);
                        }}
                      >
                        <IconEyeOff data-icon="inline-start" />
                        Bỏ qua
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(reconcileTarget)}
        onOpenChange={(next) => !next && !action.busy && setReconcileTarget(undefined)}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Đối soát giao dịch với lệnh thanh toán</DialogTitle>
            {reconcileTarget && (
              <DialogDescription>
                Giao dịch{' '}
                <span className="font-mono font-medium">{reconcileTarget.provider_tx_id}</span> số
                tiền <span className="tabular-nums">{formatVnd(reconcileTarget.amount_vnd)}</span>.
              </DialogDescription>
            )}
          </DialogHeader>

          {reconcileTarget && result.state === 'ready' && (
            <form onSubmit={(event) => handleResolve('reconcile', event)}>
              <FieldGroup className="gap-4">
                <Field>
                  <FieldLabel htmlFor="reconcile-order-select">Lệnh thanh toán mục tiêu</FieldLabel>
                  {ordersLoad.result.state === 'loading' ? (
                    <Alert>
                      <AlertDescription>Đang tải danh sách lệnh thanh toán…</AlertDescription>
                    </Alert>
                  ) : ordersLoad.result.state === 'error' ? (
                    <div className="flex flex-col gap-2">
                      <Alert variant="destructive">
                        <AlertDescription>{ordersLoad.result.message}</AlertDescription>
                      </Alert>
                      <Button type="button" variant="outline" size="sm" onClick={ordersLoad.reload}>
                        Thử tải lại danh sách lệnh
                      </Button>
                    </div>
                  ) : (
                    <select
                      id="reconcile-order-select"
                      value={selectedOrderId}
                      required
                      onChange={(event) => setChosenOrderId(event.target.value)}
                      className={SELECT_CLASS}
                    >
                      <option value="">Chọn lệnh thanh toán…</option>
                      {reconcileOrders
                        .filter((order) => order.status === 'pending' || order.status === 'expired')
                        .map((order) => (
                          <option key={order.id} value={order.id}>
                            {order.order_code} · {formatVnd(order.amount_vnd)} ({order.credit_units}{' '}
                            buổi)
                            {order.amount_vnd === reconcileTarget.amount_vnd
                              ? ' — Khớp số tiền'
                              : ''}
                          </option>
                        ))}
                    </select>
                  )}
                </Field>

                {missingLinkedOrderId && linkedOrder.result.state === 'loading' && (
                  <Alert>
                    <AlertDescription>Đang tìm lệnh thanh toán liên kết…</AlertDescription>
                  </Alert>
                )}

                {missingLinkedOrderId && linkedOrder.result.state === 'error' && (
                  <div className="flex flex-col gap-2">
                    <Alert variant="destructive">
                      <AlertDescription>{linkedOrder.result.message}</AlertDescription>
                    </Alert>
                    <Button type="button" variant="outline" size="sm" onClick={linkedOrder.reload}>
                      Thử tìm lệnh liên kết
                    </Button>
                  </div>
                )}

                <Field>
                  <FieldLabel htmlFor="reconcile-reason">Ghi chú đối soát</FieldLabel>
                  <Textarea
                    id="reconcile-reason"
                    value={reason}
                    maxLength={1000}
                    required
                    onChange={(event) => setReason(event.target.value)}
                  />
                </Field>
                {(reconcileTarget.exception_code === 'MENTOR_CHANGED' ||
                  consentRequiredFor === selectedOrderId) && (
                  <label key={selectedOrderId} className="flex items-start gap-2 text-sm">
                    <input type="checkbox" name="mentor-consent" required className="mt-1" />
                    Học viên đã đồng ý dùng khoản thanh toán này với giáo viên phụ trách mới.
                  </label>
                )}

                {action.error && (
                  <Alert variant="destructive">
                    <AlertDescription>{action.error}</AlertDescription>
                  </Alert>
                )}

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={action.busy}
                    onClick={() => setReconcileTarget(undefined)}
                  >
                    Quay lại
                  </Button>
                  <Button
                    type="submit"
                    disabled={action.busy || !selectedOrderId || !reason.trim()}
                  >
                    {action.busy ? 'Đang đối soát…' : 'Xác nhận đối soát'}
                  </Button>
                </DialogFooter>
              </FieldGroup>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(ignoreTarget)}
        onOpenChange={(next) => !next && !action.busy && setIgnoreTarget(undefined)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Bỏ qua giao dịch webhook</DialogTitle>
            {ignoreTarget && (
              <DialogDescription>
                Giao dịch{' '}
                <span className="font-mono font-medium">{ignoreTarget.provider_tx_id}</span> (
                {formatVnd(ignoreTarget.amount_vnd)}) sẽ chuyển sang trạng thái bỏ qua và không cộng
                buổi học.
              </DialogDescription>
            )}
          </DialogHeader>
          <form onSubmit={(event) => handleResolve('ignore', event)}>
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor="ignore-reason">Lý do bỏ qua</FieldLabel>
                <Textarea
                  id="ignore-reason"
                  value={reason}
                  maxLength={1000}
                  required
                  onChange={(event) => setReason(event.target.value)}
                />
              </Field>
              {action.error && (
                <Alert variant="destructive">
                  <AlertDescription>{action.error}</AlertDescription>
                </Alert>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={action.busy}
                  onClick={() => setIgnoreTarget(undefined)}
                >
                  Quay lại
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={action.busy || !reason.trim()}
                >
                  {action.busy ? 'Đang xử lý…' : 'Xác nhận bỏ qua'}
                </Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(verifyTarget)}
        onOpenChange={(next) => !next && !action.busy && setVerifyTarget(undefined)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Xác minh nguồn thu lô cũ</DialogTitle>
            {verifyTarget && (
              <DialogDescription>
                Xác nhận giao dịch{' '}
                <span className="font-medium text-foreground">
                  {verifyTarget.payment_reference}
                </span>{' '}
                ({formatVnd(verifyTarget.amount_vnd)}, {verifyTarget.total_units} buổi) đủ điều kiện
                tính hoàn tiền theo thứ tự FIFO.
              </DialogDescription>
            )}
          </DialogHeader>
          <form onSubmit={handleVerifyLegacy}>
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor="verify-lot-reason">Ghi chú xác minh</FieldLabel>
                <Textarea
                  id="verify-lot-reason"
                  value={reason}
                  maxLength={1000}
                  required
                  onChange={(event) => setReason(event.target.value)}
                />
              </Field>
              {action.error && (
                <Alert variant="destructive">
                  <AlertDescription>{action.error}</AlertDescription>
                </Alert>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={action.busy}
                  onClick={() => setVerifyTarget(undefined)}
                >
                  Quay lại
                </Button>
                <Button type="submit" disabled={action.busy || !reason.trim()}>
                  {action.busy ? 'Đang xác minh…' : 'Xác minh lô buổi học'}
                </Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
