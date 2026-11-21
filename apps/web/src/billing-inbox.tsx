import { useState } from 'react';
import { IconCheck, IconEyeOff, IconRefresh, IconShieldCheck } from '@tabler/icons-react';
import { collectPages, request, useAction, useLoad } from './api';
import type { Enrollment } from './api';
import { errorMessage } from './copy';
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
import './billing.css';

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
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');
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
          ? request<CreditLotsResponse>(`/enrollments/${enrollment.id}/credit-lots`, { signal })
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
    setChosenOrderId(undefined);
    setReconcileTarget(event);
  }

  function handleResolve(mode: 'reconcile' | 'ignore', event: React.FormEvent) {
    event.preventDefault();
    const target = mode === 'reconcile' ? reconcileTarget : ignoreTarget;
    if (!target) return;
    void action.run(
      async () => {
        await action.send(
          `/billing/webhook-events/${target.id}/resolutions`,
          {
            method: 'POST',
            body: {
              action: mode,
              ...(mode === 'reconcile' ? { order_id: selectedOrderId } : {}),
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
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  function handleVerifyLegacy(event: React.FormEvent) {
    event.preventDefault();
    if (!verifyTarget) return;
    void action.run(
      async () => {
        await action.send(`/payment-records/${verifyTarget.payment_id}/lot-verifications`, {
          method: 'POST',
          body: { version: verifyTarget.payment_version, reason: reason.trim() },
        });
        setVerifyTarget(undefined);
        setReason('');
        setNotice('Đã xác minh nguồn thu cho lô buổi học cũ.');
        reload();
        onChanged?.();
      },
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  return (
    <section className="panel billing-stack" aria-label="Hộp thư đối soát chuyển khoản">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Webhook &amp; Đối soát</p>
          <h2>Hộp thư đối soát chuyển khoản</h2>
          <p>Theo dõi giao dịch ngân hàng tự động và xử lý các ngoại lệ cần đối soát.</p>
        </div>
        <button type="button" className="button secondary" onClick={reload}>
          <IconRefresh size={18} aria-hidden="true" />
          <span>Làm mới</span>
        </button>
      </div>

      {notice && <Notice>{notice}</Notice>}

      <div className="billing-tabs" role="group" aria-label="Lọc trạng thái webhook">
        {FILTER_TABS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            className="billing-tab"
            aria-pressed={filter === tab.value}
            onClick={() => setFilter(tab.value)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {legacyLots.length > 0 && (
        <div className="refund-quote-box">
          <strong>Giao dịch cũ cần xác minh nguồn thu ({legacyLots.length})</strong>
          {legacyLots.map((lot) => (
            <div className="list-row" key={lot.id}>
              <div className="row-copy">
                <strong>
                  {lot.payment_reference} · {formatVnd(lot.amount_vnd)} ({lot.total_units} buổi)
                </strong>
                <span>Trạng thái lô: Dữ liệu cũ chưa đối soát</span>
              </div>
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  action.clearError();
                  setReason('');
                  setVerifyTarget(lot);
                }}
              >
                <IconShieldCheck size={18} aria-hidden="true" />
                <span>Xác minh nguồn thu</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : result.data.events.length === 0 ? (
        <Empty>Không có sự kiện chuyển khoản nào trong mục này.</Empty>
      ) : (
        <div>
          {result.data.events.map((item) => (
            <div className="list-row" key={item.id}>
              <div className="row-copy">
                <strong>
                  {item.provider_tx_id} · {formatVnd(item.amount_vnd)} · STK {item.account_number}
                </strong>
                <span>
                  Nội dung: {item.transfer_content || '(trống)'} · {fullDay(item.occurred_at)}{' '}
                  {timeLabel(item.occurred_at)}
                </span>
                {item.exception_code && (
                  <span>
                    Lý do ngoại lệ:{' '}
                    {WEBHOOK_EXCEPTION_LABELS[item.exception_code] ?? item.exception_code}
                  </span>
                )}
                {item.reconciliation_note && <span>Ghi chú: {item.reconciliation_note}</span>}
              </div>
              <span
                className={
                  'pill ' +
                  (item.status === 'matched' || item.status === 'reconciled'
                    ? 'positive'
                    : item.status === 'needs_review'
                      ? 'pending'
                      : '')
                }
              >
                {WEBHOOK_STATUS_LABELS[item.status]}
              </span>
              {item.status === 'needs_review' && (
                <div className="billing-actions">
                  <button
                    type="button"
                    className="button primary"
                    onClick={() => openReconcileModal(item)}
                  >
                    <IconCheck size={17} aria-hidden="true" />
                    <span>Đối soát với lệnh</span>
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => {
                      action.clearError();
                      setReason('');
                      setIgnoreTarget(item);
                    }}
                  >
                    <IconEyeOff size={17} aria-hidden="true" />
                    <span>Bỏ qua</span>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {reconcileTarget && result.state === 'ready' && (
        <Modal
          title="Đối soát giao dịch với lệnh thanh toán"
          close={() => setReconcileTarget(undefined)}
          busy={action.busy}
          initialFocusId="reconcile-order-select"
        >
          <p>
            Giao dịch <strong>{reconcileTarget.provider_tx_id}</strong> số tiền{' '}
            <strong>{formatVnd(reconcileTarget.amount_vnd)}</strong>.
          </p>
          <form onSubmit={(event) => handleResolve('reconcile', event)}>
            <Field id="reconcile-order-select" label="Lệnh thanh toán mục tiêu">
              <select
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
                      {order.order_code} · {formatVnd(order.amount_vnd)} ({order.credit_units} buổi)
                      {order.amount_vnd === reconcileTarget.amount_vnd ? ' — Khớp số tiền' : ''}
                    </option>
                  ))}
              </select>
            </Field>
            {missingLinkedOrderId && linkedOrder.result.state === 'loading' && (
              <Notice>Đang tìm lệnh thanh toán liên kết…</Notice>
            )}
            {missingLinkedOrderId && linkedOrder.result.state === 'error' && (
              <div className="form-actions">
                <Notice error>{linkedOrder.result.message}</Notice>
                <button type="button" className="button secondary" onClick={linkedOrder.reload}>
                  Thử tìm lệnh liên kết
                </button>
              </div>
            )}
            <Field id="reconcile-reason" label="Ghi chú đối soát">
              <textarea
                id="reconcile-reason"
                value={reason}
                maxLength={1000}
                required
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
            {action.error && <Notice error>{action.error}</Notice>}
            <div className="form-actions">
              <button
                type="button"
                className="button secondary"
                disabled={action.busy}
                onClick={() => setReconcileTarget(undefined)}
              >
                Quay lại
              </button>
              <button
                type="submit"
                className="button primary"
                disabled={action.busy || !selectedOrderId || !reason.trim()}
              >
                {action.busy ? 'Đang đối soát…' : 'Xác nhận đối soát'}
              </button>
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
          <p>
            Giao dịch <strong>{ignoreTarget.provider_tx_id}</strong> (
            {formatVnd(ignoreTarget.amount_vnd)}) sẽ được chuyển sang trạng thái bỏ qua và không
            cộng buổi học.
          </p>
          <form onSubmit={(event) => handleResolve('ignore', event)}>
            <Field id="ignore-reason" label="Lý do bỏ qua">
              <textarea
                id="ignore-reason"
                value={reason}
                maxLength={1000}
                required
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
            {action.error && <Notice error>{action.error}</Notice>}
            <div className="form-actions">
              <button
                type="button"
                className="button secondary"
                disabled={action.busy}
                onClick={() => setIgnoreTarget(undefined)}
              >
                Quay lại
              </button>
              <button
                type="submit"
                className="button destructive"
                disabled={action.busy || !reason.trim()}
              >
                {action.busy ? 'Đang xử lý…' : 'Xác nhận bỏ qua'}
              </button>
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
          <p>
            Xác nhận giao dịch <strong>{verifyTarget.payment_reference}</strong> (
            {formatVnd(verifyTarget.amount_vnd)}, {verifyTarget.total_units} buổi) đủ điều kiện tính
            hoàn tiền theo thứ tự FIFO.
          </p>
          <form onSubmit={handleVerifyLegacy}>
            <Field id="verify-lot-reason" label="Ghi chú xác minh">
              <textarea
                id="verify-lot-reason"
                value={reason}
                maxLength={1000}
                required
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
            {action.error && <Notice error>{action.error}</Notice>}
            <div className="form-actions">
              <button
                type="button"
                className="button secondary"
                disabled={action.busy}
                onClick={() => setVerifyTarget(undefined)}
              >
                Quay lại
              </button>
              <button
                type="submit"
                className="button primary"
                disabled={action.busy || !reason.trim()}
              >
                {action.busy ? 'Đang xác minh…' : 'Xác minh lô buổi học'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
