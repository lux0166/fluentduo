import { useMemo, useState } from 'react';
import { IconCheck, IconCopy, IconQrcode, IconRefresh } from '@tabler/icons-react';
import { collectPages, useAction, useLoad } from './api';
import type { Enrollment } from './api';
import { errorMessage } from './copy';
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
  return (
    <div className="qr-card" data-testid="vietqr-card">
      <div className="qr-svg-wrap">
        <VietQrSvg payload={order.qr_payload} orderCode={order.order_code} />
      </div>
      <div className="qr-meta">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">VietQR Napas247</p>
            <h3>{order.order_code}</h3>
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
        </div>

        <dl>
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
              <dt>Số tiền</dt>
              <dd className="qr-value">{formatVnd(order.amount_vnd)}</dd>
            </div>
            <CopyFieldButton value={String(order.amount_vnd)} label="số tiền" />
          </div>
          <div className="qr-field">
            <div>
              <dt>Nội dung chuyển khoản</dt>
              <dd className="qr-value">{order.transfer_content}</dd>
            </div>
            <CopyFieldButton value={order.transfer_content} label="nội dung chuyển khoản" />
          </div>
          <div className="qr-field">
            <div>
              <dt>Số buổi nhận được</dt>
              <dd className="qr-value">{order.credit_units} buổi</dd>
            </div>
          </div>
          <div className="qr-field">
            <div>
              <dt>Hạn thanh toán</dt>
              <dd className="qr-value">
                {fullDay(order.expires_at)} · {timeLabel(order.expires_at)}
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
}: {
  enrollment: Enrollment;
  onOrderPaid?: () => void;
}) {
  const [units, setUnits] = useState(Math.min(4, enrollment.package_units_snapshot));
  const [selectedId, setSelectedId] = useState<string>();
  const [cancelTarget, setCancelTarget] = useState<PaymentOrder>();
  const [cancelReason, setCancelReason] = useState('');
  const [notice, setNotice] = useState('');
  const createAction = useAction();
  const cancelAction = useAction();

  const { result, reload } = useLoad(`payment-orders:${enrollment.id}`, (signal) =>
    collectPages<PaymentOrder>('/payment-orders', { enrollment_id: enrollment.id }, signal),
  );

  const canCreate =
    enrollment.status !== 'closed' &&
    enrollment.agreed_price_vnd !== undefined &&
    enrollment.agreed_price_vnd > 0;

  const estimatedAmount = useMemo(() => {
    if (!canCreate || enrollment.agreed_price_vnd === undefined) return 0;
    return Math.round(
      (enrollment.agreed_price_vnd * Math.max(1, units)) / enrollment.package_units_snapshot,
    );
  }, [canCreate, enrollment.agreed_price_vnd, enrollment.package_units_snapshot, units]);

  const orders = result.state === 'ready' ? result.data : [];
  const activeOrder =
    orders.find((order) => order.id === selectedId) ??
    orders.find((order) => order.status === 'pending') ??
    orders[0];

  function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    setNotice('');
    void createAction.run(
      async () => {
        const created = await createAction.send<PaymentOrder>(
          '/payment-orders',
          {
            method: 'POST',
            body: { enrollment_id: enrollment.id, credit_units: units },
          },
          true,
        );
        setSelectedId(created.id);
        setNotice(`Đã tạo mã VietQR cho lệnh ${created.order_code}.`);
        reload();
      },
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  function handleCancelSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!cancelTarget) return;
    void cancelAction.run(
      async () => {
        await cancelAction.send(
          `/payment-orders/${cancelTarget.id}/cancellations`,
          {
            method: 'POST',
            body: { version: cancelTarget.version, reason: cancelReason.trim() },
          },
          true,
        );
        setCancelTarget(undefined);
        setCancelReason('');
        setNotice('Đã hủy lệnh thanh toán.');
        reload();
      },
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  return (
    <section className="panel billing-stack" aria-label="Học phí và mã VietQR">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Thanh toán chuyển khoản</p>
          <h2>Học phí &amp; VietQR</h2>
          <p>Quét mã VietQR hoặc chuyển khoản đúng nội dung để hệ thống tự động cộng buổi học.</p>
        </div>
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            reload();
            onOrderPaid?.();
          }}
        >
          <IconRefresh size={18} aria-hidden="true" />
          <span>Làm mới</span>
        </button>
      </div>

      {notice && <Notice>{notice}</Notice>}
      {createAction.error && <Notice error>{createAction.error}</Notice>}

      {canCreate ? (
        <form className="form-grid" onSubmit={handleCreate}>
          <Field
            id={`qr-units-${enrollment.id}`}
            label="Số buổi muốn mua"
            help={`Tạm tính: ${formatVnd(estimatedAmount)} (giá chính xác được tính trên máy chủ).`}
          >
            <input
              id={`qr-units-${enrollment.id}`}
              type="number"
              min={1}
              max={1000}
              step={1}
              value={units}
              onChange={(event) => setUnits(Math.max(1, Number(event.target.value) || 1))}
              required
            />
          </Field>
          <div className="form-actions">
            <button type="submit" className="button primary" disabled={createAction.busy}>
              <IconQrcode size={18} aria-hidden="true" />
              <span>{createAction.busy ? 'Đang tạo mã…' : 'Tạo mã VietQR thanh toán'}</span>
            </button>
          </div>
        </form>
      ) : (
        <Notice error>
          {enrollment.status === 'closed'
            ? 'Hồ sơ học đã kết thúc nên không thể tạo mã thanh toán mới.'
            : 'Hồ sơ chưa có mức học phí hợp lệ để tạo mã VietQR.'}
        </Notice>
      )}

      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : orders.length === 0 ? (
        <Empty>Chưa có lệnh chuyển khoản VietQR nào cho hồ sơ này.</Empty>
      ) : (
        <div className="billing-stack">
          {activeOrder && (
            <VietQrCard
              order={activeOrder}
              {...(activeOrder.status === 'pending' && {
                onCancel: () => {
                  cancelAction.clearError();
                  setCancelReason('');
                  setCancelTarget(activeOrder);
                },
              })}
            />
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
                  Xem mã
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
                disabled={cancelAction.busy || !cancelReason.trim()}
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
