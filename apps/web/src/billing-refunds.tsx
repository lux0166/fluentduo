import { useState } from 'react';
import {
  IconAlertTriangle,
  IconCash,
  IconCheck,
  IconRefresh,
  IconShieldCheck,
  IconX,
} from '@tabler/icons-react';
import { collectPages, request, useAction, useLoad } from './api';
import type { Enrollment } from './api';
import { errorMessage, legacyBlockedNotice } from './copy';
import { fullDay } from './dates';
import { Empty, Field, LoadState, Modal, Notice } from './ui';
import { billingErrorMessage, formatVnd } from './billing-types';
import type {
  CreditLot,
  CreditLotsResponse,
  RefundQuote,
  RefundRequest,
  RefundStatus,
} from './billing-types';
import './billing.css';

const REFUND_STATUS_LABELS: Record<RefundStatus, string> = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt · Chờ chi trả',
  reconciliation_required: 'Cần đối soát chuyển khoản',
  rejected: 'Đã từ chối',
  cancelled: 'Đã hủy',
  paid: 'Đã hoàn tiền',
};

type RefundModalKind =
  | { kind: 'cancel'; refund: RefundRequest }
  | { kind: 'approve'; refund: RefundRequest }
  | { kind: 'uncertain'; refund: RefundRequest }
  | { kind: 'reject'; refund: RefundRequest }
  | { kind: 'settle'; refund: RefundRequest }
  | { kind: 'verify_lot'; lot: CreditLot };

export function RefundsPanel({
  enrollment,
  role,
  onChanged,
}: {
  enrollment: Enrollment;
  role: 'student' | 'admin';
  onChanged?: () => void;
}) {
  const [quoteUnits, setQuoteUnits] = useState(1);
  const [requestReason, setRequestReason] = useState('');
  const [modal, setModal] = useState<RefundModalKind>();
  const [actionReason, setActionReason] = useState('');
  const [payoutRef, setPayoutRef] = useState('');
  const [notice, setNotice] = useState('');
  const createAction = useAction();
  const modalAction = useAction();

  const baseLoad = useLoad(`refunds:${enrollment.id}`, async (signal) => {
    const [lotsData, refunds, defaultQuote] = await Promise.all([
      request<CreditLotsResponse>(`/enrollments/${enrollment.id}/credit-lots`, { signal }),
      collectPages<RefundRequest>('/refund-requests', { enrollment_id: enrollment.id }, signal),
      request<RefundQuote>(`/enrollments/${enrollment.id}/refund-quote`, { signal }),
    ]);
    return { lotsData, refunds, defaultQuote };
  });

  const maxRefundable =
    baseLoad.result.state === 'ready' ? baseLoad.result.data.defaultQuote.max_refundable_units : 0;
  const activeQuoteUnits = Math.min(Math.max(1, quoteUnits), Math.max(1, maxRefundable));

  const quoteLoad = useLoad(
    `refund-quote:${enrollment.id}:${maxRefundable}:${activeQuoteUnits}`,
    async (signal) => {
      if (maxRefundable < 1) return null;
      return request<RefundQuote>(
        `/enrollments/${enrollment.id}/refund-quote?units=${activeQuoteUnits}`,
        { signal },
      );
    },
  );

  function refreshAll() {
    baseLoad.reload();
    quoteLoad.reload();
    onChanged?.();
  }

  function handleCreateRefund(event: React.FormEvent) {
    event.preventDefault();
    setNotice('');
    void createAction.run(
      async () => {
        await createAction.send(
          '/refund-requests',
          {
            method: 'POST',
            body: {
              enrollment_id: enrollment.id,
              units: activeQuoteUnits,
              reason: requestReason.trim(),
            },
          },
          true,
        );
        setRequestReason('');
        setNotice('Đã tạo yêu cầu hoàn tiền và tạm giữ số buổi tương ứng.');
        refreshAll();
      },
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  function openModal(next: RefundModalKind) {
    modalAction.clearError();
    setActionReason('');
    setPayoutRef('');
    setModal(next);
  }

  function handleModalSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!modal) return;
    void modalAction.run(
      async () => {
        if (modal.kind === 'verify_lot') {
          await modalAction.send(`/payment-records/${modal.lot.payment_id}/lot-verifications`, {
            method: 'POST',
            body: { version: modal.lot.payment_version, reason: actionReason.trim() },
          });
          setNotice('Đã xác minh lô buổi học cũ.');
        } else if (modal.kind === 'settle') {
          await modalAction.send(
            `/refund-requests/${modal.refund.id}/settlements`,
            {
              method: 'POST',
              body: {
                version: modal.refund.version,
                payout_reference: payoutRef.trim(),
                reason: actionReason.trim(),
              },
            },
            true,
          );
          setNotice('Đã xác nhận chi trả hoàn tiền.');
        } else if (modal.kind === 'uncertain') {
          await modalAction.send(`/refund-requests/${modal.refund.id}/uncertain-transfers`, {
            method: 'POST',
            body: { version: modal.refund.version, reason: actionReason.trim() },
          });
          setNotice(
            'Đã chuyển yêu cầu sang trạng thái cần đối soát và giữ nguyên phần buổi giữ chỗ.',
          );
        } else {
          const suffix =
            modal.kind === 'cancel'
              ? 'cancellations'
              : modal.kind === 'approve'
                ? 'approvals'
                : 'rejections';
          await modalAction.send(
            `/refund-requests/${modal.refund.id}/${suffix}`,
            {
              method: 'POST',
              body: { version: modal.refund.version, reason: actionReason.trim() },
            },
            true,
          );
          setNotice(
            modal.kind === 'approve'
              ? 'Đã duyệt yêu cầu hoàn tiền.'
              : modal.kind === 'reject'
                ? 'Đã từ chối yêu cầu và hoàn lại số buổi khả dụng.'
                : 'Đã hủy yêu cầu và hoàn lại số buổi khả dụng.',
          );
        }
        setModal(undefined);
        refreshAll();
      },
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  return (
    <section className="panel billing-stack" aria-label="Hoàn tiền theo thứ tự FIFO">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Quản lý hoàn tiền</p>
          <h2>Hoàn tiền &amp; Phân bổ FIFO</h2>
          <p>
            Tính hoàn tiền theo từng lô thanh toán từ cũ đến mới để bảo toàn chính xác từng đồng.
          </p>
        </div>
        <button type="button" className="button secondary" onClick={refreshAll}>
          <IconRefresh size={18} aria-hidden="true" />
          <span>Làm mới</span>
        </button>
      </div>

      {notice && <Notice>{notice}</Notice>}

      {baseLoad.result.state !== 'ready' ? (
        <LoadState
          {...(baseLoad.result.state === 'error' && {
            message: baseLoad.result.message,
            retry: baseLoad.reload,
          })}
        />
      ) : (
        <div className="billing-stack">
          <dl className="balance-breakdown" aria-label="Chi tiết số dư buổi học">
            <div className="balance-chip">
              <dt>Buổi còn lại</dt>
              <dd>{baseLoad.result.data.lotsData.balance.available}</dd>
            </div>
            <div className="balance-chip">
              <dt>Giữ cho buổi học</dt>
              <dd>{baseLoad.result.data.lotsData.balance.lesson_reserved}</dd>
            </div>
            <div className="balance-chip">
              <dt>Đang giữ chờ hoàn</dt>
              <dd>{baseLoad.result.data.lotsData.balance.refund_held}</dd>
            </div>
            <div className="balance-chip">
              <dt>Buổi đã sử dụng</dt>
              <dd>{baseLoad.result.data.lotsData.balance.consumed}</dd>
            </div>
            <div className="balance-chip">
              <dt>Buổi đã hoàn tiền</dt>
              <dd>{baseLoad.result.data.lotsData.balance.refunded}</dd>
            </div>
          </dl>

          {baseLoad.result.data.lotsData.legacy_blocked && (
            <Notice error>
              Hồ sơ có giao dịch cũ chưa đối soát nguồn thu nên tạm khóa tạo yêu cầu hoàn tiền.
              {legacyBlockedNotice(
                role,
                baseLoad.result.data.lotsData.lots.some(
                  (lot) => lot.lot_source === 'legacy_unreconciled',
                ),
              )}
            </Notice>
          )}

          <div>
            <h3>Các lô buổi học (FIFO)</h3>
            {baseLoad.result.data.lotsData.lots.length === 0 ? (
              <Empty>Chưa có lô thanh toán đã xác nhận cho hồ sơ này.</Empty>
            ) : (
              baseLoad.result.data.lotsData.lots.map((lot) => (
                <div className="list-row" key={lot.id}>
                  <div className="row-copy">
                    <strong>
                      {lot.payment_reference} · {formatVnd(lot.amount_vnd)} ({lot.total_units} buổi)
                    </strong>
                    <span>
                      Còn {lot.remaining_units} · Đang giữ hoàn {lot.held_units} · Đã hoàn{' '}
                      {lot.refunded_units} · {fullDay(lot.created_at)}
                    </span>
                  </div>
                  <span
                    className={
                      'pill ' + (lot.lot_source === 'confirmed_payment' ? 'positive' : 'pending')
                    }
                  >
                    {lot.lot_source === 'confirmed_payment'
                      ? 'Đã xác thực'
                      : 'Dữ liệu cũ chưa đối soát'}
                  </span>
                  {role === 'admin' && lot.lot_source === 'legacy_unreconciled' && (
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => openModal({ kind: 'verify_lot', lot })}
                    >
                      <IconShieldCheck size={17} aria-hidden="true" />
                      <span>Xác minh lô</span>
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="refund-quote-box">
            <h3>Dự tính &amp; gửi yêu cầu hoàn tiền</h3>
            {maxRefundable < 1 ? (
              <Empty>Hiện không có buổi khả dụng nào có thể hoàn tiền.</Empty>
            ) : (
              <form onSubmit={handleCreateRefund}>
                <div className="form-grid">
                  <Field
                    id={`refund-units-${enrollment.id}`}
                    label="Số buổi muốn hoàn"
                    help={`Tối đa có thể hoàn: ${maxRefundable} buổi.`}
                  >
                    <input
                      id={`refund-units-${enrollment.id}`}
                      type="number"
                      min={1}
                      max={maxRefundable}
                      step={1}
                      value={activeQuoteUnits}
                      onChange={(event) =>
                        setQuoteUnits(Math.max(1, Number(event.target.value) || 1))
                      }
                      required
                    />
                  </Field>
                </div>

                {quoteLoad.result.state === 'ready' && quoteLoad.result.data && (
                  <div className="allocation-list" aria-live="polite">
                    <strong>
                      Số tiền hoàn dự kiến: {formatVnd(quoteLoad.result.data.amount_vnd)}
                    </strong>
                    {quoteLoad.result.data.allocations.map((alloc) => (
                      <span key={alloc.lot_id}>
                        Lô {alloc.lot_id.slice(0, 8)}…: {alloc.units} buổi →{' '}
                        {formatVnd(alloc.amount_vnd)}
                      </span>
                    ))}
                  </div>
                )}

                <Field id={`refund-reason-${enrollment.id}`} label="Lý do hoàn tiền">
                  <textarea
                    id={`refund-reason-${enrollment.id}`}
                    value={requestReason}
                    maxLength={2000}
                    required
                    onChange={(event) => setRequestReason(event.target.value)}
                  />
                </Field>
                {createAction.error && <Notice error>{createAction.error}</Notice>}
                <div className="form-actions">
                  <button
                    type="submit"
                    className="button primary"
                    disabled={
                      createAction.busy ||
                      baseLoad.result.data.lotsData.legacy_blocked ||
                      !requestReason.trim()
                    }
                  >
                    <IconCash size={18} aria-hidden="true" />
                    <span>{createAction.busy ? 'Đang gửi…' : 'Gửi yêu cầu hoàn tiền'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>

          <div>
            <h3>Danh sách yêu cầu hoàn tiền</h3>
            {baseLoad.result.data.refunds.length === 0 ? (
              <Empty>Chưa có yêu cầu hoàn tiền nào cho hồ sơ này.</Empty>
            ) : (
              baseLoad.result.data.refunds.map((refund) => (
                <div className="list-row" key={refund.id}>
                  <div className="row-copy">
                    <strong>
                      {refund.units} buổi · {formatVnd(refund.amount_vnd)}
                    </strong>
                    <span>
                      Lý do: {refund.reason} · {fullDay(refund.created_at)}
                    </span>
                    {refund.review_note && <span>Ghi chú xử lý: {refund.review_note}</span>}
                    {refund.payout_reference && <span>Mã chi trả: {refund.payout_reference}</span>}
                    <span className="allocation-list">
                      {refund.allocations
                        .map((a) => `${a.units} buổi (${formatVnd(a.amount_vnd)})`)
                        .join(' + ')}
                    </span>
                  </div>
                  <span
                    className={
                      'pill ' +
                      (refund.status === 'paid' || refund.status === 'approved'
                        ? 'positive'
                        : refund.status === 'pending' || refund.status === 'reconciliation_required'
                          ? 'pending'
                          : 'danger')
                    }
                  >
                    {REFUND_STATUS_LABELS[refund.status]}
                  </span>
                  <div className="billing-actions">
                    {((role === 'student' && refund.status === 'pending') ||
                      (role === 'admin' &&
                        ['pending', 'approved', 'reconciliation_required'].includes(
                          refund.status,
                        ))) && (
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => openModal({ kind: 'cancel', refund })}
                      >
                        Hủy yêu cầu
                      </button>
                    )}
                    {role === 'admin' &&
                      ['pending', 'reconciliation_required'].includes(refund.status) && (
                        <button
                          type="button"
                          className="button primary"
                          onClick={() => openModal({ kind: 'approve', refund })}
                        >
                          <IconCheck size={17} aria-hidden="true" />
                          <span>Duyệt hoàn tiền</span>
                        </button>
                      )}
                    {role === 'admin' && ['pending', 'approved'].includes(refund.status) && (
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => openModal({ kind: 'uncertain', refund })}
                      >
                        <IconAlertTriangle size={17} aria-hidden="true" />
                        <span>Cần đối soát</span>
                      </button>
                    )}
                    {role === 'admin' &&
                      ['pending', 'approved', 'reconciliation_required'].includes(
                        refund.status,
                      ) && (
                        <button
                          type="button"
                          className="button secondary"
                          onClick={() => openModal({ kind: 'reject', refund })}
                        >
                          <IconX size={17} aria-hidden="true" />
                          <span>Từ chối</span>
                        </button>
                      )}
                    {role === 'admin' &&
                      ['approved', 'reconciliation_required'].includes(refund.status) && (
                        <button
                          type="button"
                          className="button primary"
                          onClick={() => openModal({ kind: 'settle', refund })}
                        >
                          <IconCash size={17} aria-hidden="true" />
                          <span>Xác nhận chi trả</span>
                        </button>
                      )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {modal && (
        <Modal
          title={
            modal.kind === 'verify_lot'
              ? 'Xác minh lô buổi học cũ'
              : modal.kind === 'approve'
                ? 'Duyệt yêu cầu hoàn tiền'
                : modal.kind === 'reject'
                  ? 'Từ chối yêu cầu hoàn tiền'
                  : modal.kind === 'uncertain'
                    ? 'Đánh dấu cần đối soát chuyển khoản'
                    : modal.kind === 'settle'
                      ? 'Xác nhận đã chi trả hoàn tiền'
                      : 'Hủy yêu cầu hoàn tiền'
          }
          close={() => setModal(undefined)}
          busy={modalAction.busy}
          initialFocusId={modal.kind === 'settle' ? 'payout-ref-input' : 'refund-action-reason'}
        >
          <form onSubmit={handleModalSubmit}>
            {modal.kind === 'settle' && (
              <Field id="payout-ref-input" label="Mã giao dịch chi trả">
                <input
                  id="payout-ref-input"
                  value={payoutRef}
                  maxLength={128}
                  required
                  onChange={(event) => setPayoutRef(event.target.value)}
                />
              </Field>
            )}
            <Field id="refund-action-reason" label="Lý do / Ghi chú">
              <textarea
                id="refund-action-reason"
                value={actionReason}
                maxLength={1000}
                required
                onChange={(event) => setActionReason(event.target.value)}
              />
            </Field>
            {modalAction.error && <Notice error>{modalAction.error}</Notice>}
            <div className="form-actions">
              <button
                type="button"
                className="button secondary"
                disabled={modalAction.busy}
                onClick={() => setModal(undefined)}
              >
                Quay lại
              </button>
              <button
                type="submit"
                className={
                  'button ' +
                  (modal.kind === 'reject' || modal.kind === 'cancel' ? 'destructive' : 'primary')
                }
                disabled={
                  modalAction.busy ||
                  !actionReason.trim() ||
                  (modal.kind === 'settle' && !payoutRef.trim())
                }
              >
                {modalAction.busy ? 'Đang xử lý…' : 'Xác nhận'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
