import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { IconCheck, IconCopy, IconQrcode, IconRefresh } from '@tabler/icons-react';
import { ApiError, collectPages, request, timeoutSignal, useAction, useLoad } from './api';
import type { Enrollment, Output } from './api';
import { errorCode, errorMessage } from './copy';
import { fullDay, timeLabel } from './dates';
import { Empty, Field, LoadState, Modal, Notice } from './ui';
import { bankNameFromBin, billingErrorMessage, formatVnd, generateQrMatrix } from './billing-types';
import type { PaymentOrder, PaymentOrderStatus } from './billing-types';
import './billing.css';

const ORDER_STATUS_LABELS: Record<PaymentOrderStatus, string> = {
  pending: 'Chờ chuyển khoản',
  paid: 'Đã thanh toán',
  expired: 'Hết hạn',
  cancelled: 'Đã hủy',
};
const ORDER_POLL_MS = 5_000;
type OrderQuote = Output<'/api/v1/enrollments/{id}/payment-order-quote'>;

function CopyFieldButton({ value, label }: { value: string; label: string }) {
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
    <button
      type="button"
      className="button secondary billing-copy-btn"
      aria-label={`Sao chép ${label}`}
      onClick={() => void handleCopy()}
    >
      {copied ? (
        <IconCheck size={16} aria-hidden="true" />
      ) : (
        <IconCopy size={16} aria-hidden="true" />
      )}
      <span>{copied ? 'Đã sao chép' : 'Sao chép'}</span>
    </button>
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
      className="qr-svg"
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      role="img"
      aria-label={`Mã VietQR cho lệnh ${orderCode}`}
      shapeRendering="crispEdges"
    >
      <rect x={0} y={0} width={viewSize} height={viewSize} fill="#ffffff" />
      <path d={pathData} fill="#0d1c4d" />
    </svg>
  );
}

export function VietQrCard({ order, onCancel }: { order: PaymentOrder; onCancel?: () => void }) {
  const pending = order.status === 'pending';
  return (
    <div className={'qr-card' + (pending ? '' : ' qr-card-summary')} data-testid="vietqr-card">
      {pending && (
        <div className="qr-svg-wrap">
          <VietQrSvg payload={order.qr_payload} orderCode={order.order_code} />
        </div>
      )}
      <div className="qr-meta">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">VietQR Napas247</p>
            <h3>{order.order_code}</h3>
          </div>
          <span
            aria-live="polite"
            aria-atomic="true"
            className={
              'pill ' +
              (order.status === 'paid'
                ? 'positive'
                : order.status === 'pending'
                  ? 'pending'
                  : 'danger')
            }
          >
            {ORDER_STATUS_LABELS[order.status]}
          </span>
        </div>

        <dl>
          {pending && (
            <>
              <div className="qr-field">
                <div>
                  <dt>Ngân hàng</dt>
                  <dd className="qr-value">{bankNameFromBin(order.bank_bin)}</dd>
                </div>
              </div>
              <div className="qr-field">
                <div>
                  <dt>Số tài khoản</dt>
                  <dd className="qr-value">{order.account_number}</dd>
                </div>
                <CopyFieldButton value={order.account_number} label="số tài khoản" />
              </div>
              <div className="qr-field">
                <div>
                  <dt>Chủ tài khoản</dt>
                  <dd className="qr-value">{order.account_name}</dd>
                </div>
              </div>
              <div className="qr-field">
                <div>
                  <dt>Nội dung chuyển khoản</dt>
                  <dd className="qr-value">{order.transfer_content}</dd>
                </div>
                <CopyFieldButton value={order.transfer_content} label="nội dung chuyển khoản" />
              </div>
            </>
          )}
          <div className="qr-field">
            <div>
              <dt>Số tiền</dt>
              <dd className="qr-value">{formatVnd(order.amount_vnd)}</dd>
            </div>
            {pending && <CopyFieldButton value={String(order.amount_vnd)} label="số tiền" />}
          </div>
          <div className="qr-field">
            <div>
              <dt>
                {pending || order.status === 'paid' ? 'Số buổi nhận được' : 'Số buổi của lệnh'}
              </dt>
              <dd className="qr-value">{order.credit_units} buổi</dd>
            </div>
          </div>
          <div className="qr-field">
            <div>
              <dt>{order.paid_at ? 'Thời điểm thanh toán' : 'Hạn thanh toán'}</dt>
              <dd className="qr-value">
                {fullDay(order.paid_at ?? order.expires_at)} ·{' '}
                {timeLabel(order.paid_at ?? order.expires_at)}
              </dd>
            </div>
          </div>
        </dl>

        {order.status === 'pending' && onCancel && (
          <div className="billing-actions">
            <button type="button" className="button secondary" onClick={onCancel}>
              Hủy lệnh chuyển khoản
            </button>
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
  const [selectedId, setSelectedId] = useState<string>();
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

  function handleCreate(event: React.FormEvent) {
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
        setNotice(`Đã tạo mã VietQR cho lệnh ${created.order_code}.`);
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
    <section
      className="panel billing-stack"
      aria-label={role === 'admin' ? 'Lệnh thanh toán VietQR' : 'Học phí và mã VietQR'}
    >
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Thanh toán chuyển khoản</p>
          <h2>{role === 'admin' ? 'Lệnh thanh toán VietQR' : 'Học phí & VietQR'}</h2>
          <p>
            {role === 'admin'
              ? 'Theo dõi lệnh chuyển khoản của hồ sơ học này.'
              : 'Quét mã VietQR hoặc chuyển khoản đúng nội dung để hệ thống tự động cộng buổi học.'}
          </p>
        </div>
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            reload();
            defaults.reload();
            customQuote.reload();
            onOrderPaid?.();
          }}
        >
          <IconRefresh size={18} aria-hidden="true" />
          <span>Làm mới</span>
        </button>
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
      ) : defaults.result.data.can_choose_credit_units ? (
        <form className="form-grid" onSubmit={handleCreate}>
          <Field
            id={`qr-units-${enrollment.id}`}
            label={role === 'admin' ? 'Số buổi học viên muốn mua' : 'Số buổi muốn mua'}
            help={quote?.amount_vnd != null ? 'Tạm tính ' + formatVnd(quote.amount_vnd) : undefined}
          >
            <input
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
          <div className="form-actions">
            <button
              type="submit"
              className="button primary"
              disabled={createAction.busy || !quote?.available}
            >
              <IconQrcode size={18} aria-hidden="true" />
              <span>{createAction.busy ? 'Đang tạo mã…' : 'Tạo mã VietQR thanh toán'}</span>
            </button>
          </div>
        </form>
      ) : (
        <Notice error>
          {billingErrorMessage(
            new ApiError(defaults.result.data.blocked_code ?? 'REQUEST_FAILED', 409),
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
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : orders.length === 0 ? (
        <Empty>Chưa có lệnh chuyển khoản VietQR nào cho hồ sơ này.</Empty>
      ) : (
        <div className="billing-stack">
          {activeOrder && (
            <>
              {pendingId && (
                <p className="muted" role="status">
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
            </>
          )}

          <div>
            <h3>Lịch sử lệnh VietQR</h3>
            {orders.map((order) => (
              <div className="list-row" key={order.id}>
                <div className="row-copy">
                  <strong>
                    {order.order_code} · {formatVnd(order.amount_vnd)} ({order.credit_units} buổi)
                  </strong>
                  <span>
                    Tạo lúc {fullDay(order.created_at)} · Hạn {fullDay(order.expires_at)}{' '}
                    {timeLabel(order.expires_at)}
                  </span>
                </div>
                <span
                  className={
                    'pill ' +
                    (order.status === 'paid'
                      ? 'positive'
                      : order.status === 'pending'
                        ? 'pending'
                        : 'danger')
                  }
                >
                  {ORDER_STATUS_LABELS[order.status]}
                </span>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => setSelectedId(order.id)}
                >
                  {order.status === 'pending' ? 'Xem mã' : 'Xem chi tiết'}
                </button>
              </div>
            ))}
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
          <p>
            Lệnh thanh toán {formatVnd(cancelTarget.amount_vnd)} cho {cancelTarget.credit_units}{' '}
            buổi sẽ bị hủy và không thể tự động đối soát nữa.
          </p>
          <form onSubmit={handleCancelSubmit}>
            <Field id="cancel-order-reason" label="Lý do hủy">
              <textarea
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
            <div className="form-actions">
              <button
                type="button"
                className="button secondary"
                disabled={cancelAction.busy}
                onClick={() => setCancelTarget(undefined)}
              >
                Quay lại
              </button>
              <button
                type="submit"
                className="button destructive"
                disabled={cancelAction.busy || !cancelReason.trim() || !canCancelTarget}
              >
                {cancelAction.busy ? 'Đang hủy…' : 'Xác nhận hủy lệnh'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
