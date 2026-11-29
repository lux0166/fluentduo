import { useState } from 'react';
import {
  IconCheck,
  IconCircleCheck,
  IconClock,
  IconEyeOff,
  IconRefresh,
  IconShieldCheck,
} from '@tabler/icons-react';
import { collectPages, request, useAction, useLoad } from './api';
import type { Enrollment } from './api';
import { errorCode, errorMessage } from './copy';
import { fullDay, timeLabel } from './dates';
import { Empty, Field, LoadState, Modal, Notice } from './ui';
import { WEBHOOK_EXCEPTION_LABELS, billingErrorMessage, formatVnd } from './billing-types';
import type {
  CreditLot,
  CreditLotsResponse,
  PaymentOrder,
  WebhookEvent,
  WebhookEventStatus,
} from './billing-types';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { InfoTip } from '@/components/ui/info-tip';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';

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
  { value: 'matched', label: 'Đã khớp tự động' },
  { value: 'reconciled', label: 'Đã đối soát tay' },
  { value: 'ignored', label: 'Đã bỏ qua' },
];

export function WebhookInboxPanel({
  enrollment,
  onChanged,
}: {
  enrollment?: Enrollment;
  onChanged?: () => void;
}) {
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
      const [events, orders, lotsResponse] = await Promise.all([
        collectPages<WebhookEvent>(
          '/billing/webhook-events',
          filter === 'all' ? {} : { status: filter },
          signal,
        ),
        Promise.all(
          ['pending', 'expired'].map((status) =>
            collectPages<PaymentOrder>('/payment-orders', { status }, signal),
          ),
        ).then((pages) =>
          [...new Map(pages.flat().map((order) => [order.id, order])).values()].sort(
            (a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id),
          ),
        ),
        enrollment
          ? request<CreditLotsResponse>(
              `/enrollments/${encodeURIComponent(enrollment.id)}/credit-lots`,
              { signal },
            )
          : Promise.resolve(null),
      ]);
      return { events, orders, lotsResponse };
    },
  );

  const legacyLots =
    result.state === 'ready' && result.data.lotsResponse
      ? result.data.lotsResponse.lots.filter((lot) => lot.lot_source === 'legacy_unreconciled')
      : [];

  const listedOrders = result.state === 'ready' ? result.data.orders : [];
  const linkedOrderId = reconcileTarget?.order_id;
  const matchingOrder = listedOrders.find((order) => order.id === linkedOrderId);
  const missingLinkedOrderId = linkedOrderId && !matchingOrder ? linkedOrderId : undefined;
  const linkedOrder = useLoad(missingLinkedOrderId ?? '', (signal) =>
    missingLinkedOrderId
      ? request<PaymentOrder>('/payment-orders/' + encodeURIComponent(missingLinkedOrderId), {
          signal,
        })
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
    setPanelError('');
    setReason('');
    setChosenOrderId(undefined);
    setConsentRequiredFor(undefined);
    setReconcileTarget(event);
  }

  function handleResolve(mode: 'reconcile' | 'ignore', event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = mode === 'reconcile' ? reconcileTarget : ignoreTarget;
    if (!target) return;
    const learnerConsented =
      mode === 'reconcile' && new FormData(event.currentTarget).has('mentor-consent');
    void action.run(
      async () => {
        await action.send(
          `/billing/webhook-events/${encodeURIComponent(target.id)}/resolutions`,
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
        onChanged?.();
      },
      (caught) => {
        const code = errorCode(caught);
        if (code === 'MENTOR_CHANGE_CONSENT_REQUIRED') setConsentRequiredFor(selectedOrderId);
        const msg = billingErrorMessage(caught, errorMessage);
        if (code === 'VERSION_CONFLICT' || code === 'INVALID_STATE') {
          setReconcileTarget(undefined);
          setIgnoreTarget(undefined);
          setPanelError(msg + ' Hộp thư đã được tải lại với phiên bản mới nhất.');
          reload();
        }
        return msg;
      },
    );
  }

  function handleVerifyLegacy(event: React.FormEvent) {
    event.preventDefault();
    if (!verifyTarget) return;
    void action.run(
      async () => {
        await action.send(
          `/payment-records/${encodeURIComponent(verifyTarget.payment_id)}/lot-verifications`,
          {
            method: 'POST',
            body: { version: verifyTarget.payment_version, reason: reason.trim() },
          },
        );
        setVerifyTarget(undefined);
        setReason('');
        setNotice('Đã xác minh nguồn thu cho lô buổi học cũ.');
        reload();
        onChanged?.();
      },
      (caught) => {
        const code = errorCode(caught);
        const msg = billingErrorMessage(caught, errorMessage);
        if (code === 'VERSION_CONFLICT' || code === 'INVALID_STATE') {
          setVerifyTarget(undefined);
          setPanelError(msg + ' Dữ liệu đã được tải lại với phiên bản mới nhất.');
          reload();
        }
        return msg;
      },
    );
  }

  return (
    <Card aria-label="Hộp thư đối soát chuyển khoản">
      <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Hộp thư đối soát chuyển khoản
            </h2>
            <InfoTip label="Thông tin hộp thư đối soát">
              Theo dõi giao dịch ngân hàng tự động và xử lý các ngoại lệ cần đối soát.
            </InfoTip>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={reload}>
            <IconRefresh data-icon="inline-start" aria-hidden="true" />
            <span>Làm mới</span>
          </Button>
        </div>

        {notice && <Notice>{notice}</Notice>}
        {panelError && <Notice error>{panelError}</Notice>}

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc trạng thái webhook">
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.value;
            return (
              <Button
                key={tab.value}
                type="button"
                size="sm"
                variant={active ? 'default' : 'outline'}
                aria-pressed={active}
                onClick={() => setFilter(tab.value)}
              >
                {tab.label}
              </Button>
            );
          })}
        </div>

        {legacyLots.length > 0 && (
          <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-4">
            <strong className="block text-sm font-semibold text-foreground">
              Giao dịch cũ cần xác minh nguồn thu ({legacyLots.length})
            </strong>
            <div className="divide-y divide-border">
              {legacyLots.map((lot) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-0"
                  key={lot.id}
                >
                  <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                    <strong className="block text-sm font-semibold tabular-nums text-foreground">
                      {lot.payment_reference} · {formatVnd(lot.amount_vnd)} ({lot.total_units} buổi)
                    </strong>
                    <span className="block text-xs text-muted-foreground">
                      Trạng thái lô: Dữ liệu cũ chưa đối soát
                    </span>
                  </div>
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
                    <IconShieldCheck data-icon="inline-start" aria-hidden="true" />
                    <span>Xác minh nguồn thu</span>
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : result.data.events.length === 0 ? (
          <Empty>Không có sự kiện chuyển khoản nào trong mục này.</Empty>
        ) : (
          <div className="divide-y divide-border border-t border-border">
            {result.data.events.map((item) => {
              const positive = item.status === 'matched' || item.status === 'reconciled';
              const pending = item.status === 'needs_review';
              return (
                <div
                  className="list-row flex flex-wrap items-start justify-between gap-3 border-t-0 py-3.5"
                  key={item.id}
                >
                  <div className="flex flex-col gap-1 min-w-0 flex-1">
                    <strong className="block text-sm font-semibold tabular-nums text-foreground">
                      {item.provider_tx_id} · {formatVnd(item.amount_vnd)} · STK{' '}
                      {item.account_number}
                    </strong>
                    <span className="block text-xs text-muted-foreground">
                      Nội dung: {item.transfer_content || '(trống)'} · {fullDay(item.occurred_at)}{' '}
                      {timeLabel(item.occurred_at)}
                    </span>
                    {item.exception_code && (
                      <span className="block text-xs font-medium text-status-warning-fg">
                        Lý do ngoại lệ:{' '}
                        {WEBHOOK_EXCEPTION_LABELS[item.exception_code] ?? item.exception_code}
                      </span>
                    )}
                    {item.reconciliation_note && (
                      <span className="block text-xs text-muted-foreground">
                        Ghi chú: {item.reconciliation_note}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={positive ? 'success' : pending ? 'warning' : 'secondary'}
                      className={cn(
                        'pill',
                        positive && 'positive',
                        !positive && pending && 'pending',
                      )}
                    >
                      {positive ? (
                        <IconCircleCheck size={14} aria-hidden="true" />
                      ) : pending ? (
                        <IconClock size={14} aria-hidden="true" />
                      ) : null}
                      <span>{WEBHOOK_STATUS_LABELS[item.status]}</span>
                    </Badge>
                    {item.status === 'needs_review' && (
                      <>
                        <Button type="button" size="sm" onClick={() => openReconcileModal(item)}>
                          <IconCheck data-icon="inline-start" aria-hidden="true" />
                          <span>Đối soát với lệnh</span>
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
                          <IconEyeOff data-icon="inline-start" aria-hidden="true" />
                          <span>Bỏ qua</span>
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {reconcileTarget && result.state === 'ready' && (
          <Modal
            title="Đối soát giao dịch với lệnh thanh toán"
            close={() => setReconcileTarget(undefined)}
            busy={action.busy}
            initialFocusId="reconcile-order-select"
          >
            <p className="text-sm text-muted-foreground">
              Giao dịch{' '}
              <strong className="text-foreground">{reconcileTarget.provider_tx_id}</strong> số tiền{' '}
              <strong className="tabular-nums text-foreground">
                {formatVnd(reconcileTarget.amount_vnd)}
              </strong>
              .
            </p>
            <form
              className="flex flex-col gap-4 mt-4"
              onSubmit={(event) => handleResolve('reconcile', event)}
            >
              <Field id="reconcile-order-select" label="Lệnh thanh toán mục tiêu">
                <NativeSelect
                  id="reconcile-order-select"
                  value={selectedOrderId}
                  required
                  onChange={(event) => setChosenOrderId(event.target.value)}
                >
                  <option value="">Chọn lệnh thanh toán…</option>
                  {reconcileOrders
                    .filter((order) => order.status === 'pending' || order.status === 'expired')
                    .map((order) => (
                      <option key={order.id} value={order.id}>
                        {order.order_code} · {formatVnd(order.amount_vnd)} ({order.credit_units}{' '}
                        buổi)
                        {order.amount_vnd === reconcileTarget.amount_vnd ? ' — Khớp số tiền' : ''}
                      </option>
                    ))}
                </NativeSelect>
              </Field>
              {missingLinkedOrderId && linkedOrder.result.state === 'loading' && (
                <Notice>Đang tìm lệnh thanh toán liên kết…</Notice>
              )}
              {missingLinkedOrderId && linkedOrder.result.state === 'error' && (
                <div className="flex flex-col gap-2">
                  <Notice error>{linkedOrder.result.message}</Notice>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="self-start"
                    onClick={linkedOrder.reload}
                  >
                    Thử tìm lệnh liên kết
                  </Button>
                </div>
              )}
              <Field id="reconcile-reason" label="Ghi chú đối soát">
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
              {action.error && <Notice error>{action.error}</Notice>}
              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={action.busy}
                  onClick={() => setReconcileTarget(undefined)}
                >
                  Quay lại
                </Button>
                <Button type="submit" disabled={action.busy || !selectedOrderId || !reason.trim()}>
                  {action.busy ? 'Đang đối soát…' : 'Xác nhận đối soát'}
                </Button>
              </div>
            </form>
          </Modal>
        )}

        {ignoreTarget && (
          <Modal
            title="Bỏ qua giao dịch webhook"
            close={() => setIgnoreTarget(undefined)}
            busy={action.busy}
            initialFocusId="ignore-reason"
          >
            <p className="text-sm text-muted-foreground">
              Giao dịch <strong className="text-foreground">{ignoreTarget.provider_tx_id}</strong> (
              {formatVnd(ignoreTarget.amount_vnd)}) sẽ được chuyển sang trạng thái bỏ qua và không
              cộng buổi học.
            </p>
            <form
              className="flex flex-col gap-4 mt-4"
              onSubmit={(event) => handleResolve('ignore', event)}
            >
              <Field id="ignore-reason" label="Lý do bỏ qua">
                <Textarea
                  id="ignore-reason"
                  value={reason}
                  maxLength={1000}
                  required
                  onChange={(event) => setReason(event.target.value)}
                />
              </Field>
              {action.error && <Notice error>{action.error}</Notice>}
              <div className="flex flex-wrap justify-end gap-2 pt-2">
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
              </div>
            </form>
          </Modal>
        )}

        {verifyTarget && (
          <Modal
            title="Xác minh nguồn thu lô cũ"
            close={() => setVerifyTarget(undefined)}
            busy={action.busy}
            initialFocusId="verify-lot-reason"
          >
            <p className="text-sm text-muted-foreground">
              Xác nhận giao dịch{' '}
              <strong className="text-foreground">{verifyTarget.payment_reference}</strong> (
              {formatVnd(verifyTarget.amount_vnd)}, {verifyTarget.total_units} buổi) đủ điều kiện
              tính hoàn tiền theo thứ tự FIFO.
            </p>
            <form className="flex flex-col gap-4 mt-4" onSubmit={handleVerifyLegacy}>
              <Field id="verify-lot-reason" label="Ghi chú xác minh">
                <Textarea
                  id="verify-lot-reason"
                  value={reason}
                  maxLength={1000}
                  required
                  onChange={(event) => setReason(event.target.value)}
                />
              </Field>
              {action.error && <Notice error>{action.error}</Notice>}
              <div className="flex flex-wrap justify-end gap-2 pt-2">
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
              </div>
            </form>
          </Modal>
        )}
      </CardContent>
    </Card>
  );
}
