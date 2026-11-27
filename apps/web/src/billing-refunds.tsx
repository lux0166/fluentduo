import { useState } from 'react';
import {
  IconAlertTriangle,
  IconCash,
  IconCheck,
  IconCircleCheck,
  IconCircleX,
  IconClock,
  IconRefresh,
  IconShieldCheck,
  IconX,
} from '@tabler/icons-react';
import { collectPages, request, useAction, useLoad } from './api';
import type { Enrollment } from './api';
import { errorCode, errorMessage } from './copy';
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
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { InfoTip } from '@/components/ui/info-tip';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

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

export function RefundStatusBadge({ status }: { status: RefundStatus }) {
  const positive = status === 'paid' || status === 'approved';
  const pending = status === 'pending' || status === 'reconciliation_required';
  const Icon = positive ? IconCircleCheck : pending ? IconClock : IconCircleX;
  return (
    <Badge
      variant={positive ? 'success' : pending ? 'warning' : 'destructive'}
      className={cn('pill', positive ? 'positive' : pending ? 'pending' : 'danger')}
    >
      <Icon size={14} aria-hidden="true" />
      <span>{REFUND_STATUS_LABELS[status]}</span>
    </Badge>
  );
}

export function RefundsPanel({
  enrollment,
  role,
  onChanged,
}: {
  enrollment: Enrollment;
  role: 'student' | 'admin';
  onChanged?: () => void;
}) {
  const [quoteUnitsText, setQuoteUnitsText] = useState('1');
  const [requestReason, setRequestReason] = useState('');
  const [modal, setModal] = useState<RefundModalKind>();
  const [actionReason, setActionReason] = useState('');
  const [payoutRef, setPayoutRef] = useState('');
  const [notice, setNotice] = useState('');
  const [panelError, setPanelError] = useState('');
  const createAction = useAction();
  const modalAction = useAction();

  const baseLoad = useLoad(`refunds:${enrollment.id}`, async (signal) => {
    const [lotsData, refunds, defaultQuote] = await Promise.all([
      request<CreditLotsResponse>(`/enrollments/${encodeURIComponent(enrollment.id)}/credit-lots`, {
        signal,
      }),
      collectPages<RefundRequest>('/refund-requests', { enrollment_id: enrollment.id }, signal),
      request<RefundQuote>(`/enrollments/${encodeURIComponent(enrollment.id)}/refund-quote`, {
        signal,
      }),
    ]);
    return { lotsData, refunds, defaultQuote };
  });

  const maxRefundable =
    baseLoad.result.state === 'ready' ? baseLoad.result.data.defaultQuote.max_refundable_units : 0;
  const trimmedUnits = quoteUnitsText.trim();
  const parsedUnits = /^\d+$/.test(trimmedUnits) ? Number(trimmedUnits) : null;
  const validUnits =
    parsedUnits !== null && parsedUnits >= 1 && parsedUnits <= maxRefundable ? parsedUnits : null;
  const unitsError =
    maxRefundable >= 1 && validUnits === null
      ? `Nhập số buổi nguyên từ 1 đến ${maxRefundable}.`
      : undefined;

  const quoteLoad = useLoad(
    `refund-quote:${enrollment.id}:${maxRefundable}:${validUnits ?? 'invalid'}`,
    async (signal) => {
      if (maxRefundable < 1 || validUnits === null) return null;
      return request<RefundQuote>(
        `/enrollments/${encodeURIComponent(enrollment.id)}/refund-quote?units=${validUnits}`,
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
    if (validUnits === null || quoteLoad.result.state !== 'ready' || !quoteLoad.result.data) return;
    setNotice('');
    setPanelError('');
    void createAction.run(
      async () => {
        await createAction.send(
          '/refund-requests',
          {
            method: 'POST',
            body: {
              enrollment_id: enrollment.id,
              units: validUnits,
              reason: requestReason.trim(),
            },
          },
          true,
        );
        setRequestReason('');
        setQuoteUnitsText('1');
        setNotice('Đã tạo yêu cầu hoàn tiền và tạm giữ số buổi tương ứng.');
        refreshAll();
      },
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  function openModal(next: RefundModalKind) {
    modalAction.clearError();
    setPanelError('');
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
          await modalAction.send(
            `/payment-records/${encodeURIComponent(modal.lot.payment_id)}/lot-verifications`,
            {
              method: 'POST',
              body: { version: modal.lot.payment_version, reason: actionReason.trim() },
            },
          );
          setNotice('Đã xác minh lô buổi học cũ.');
        } else if (modal.kind === 'settle') {
          await modalAction.send(
            `/refund-requests/${encodeURIComponent(modal.refund.id)}/settlements`,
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
          await modalAction.send(
            `/refund-requests/${encodeURIComponent(modal.refund.id)}/uncertain-transfers`,
            {
              method: 'POST',
              body: { version: modal.refund.version, reason: actionReason.trim() },
            },
          );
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
            `/refund-requests/${encodeURIComponent(modal.refund.id)}/${suffix}`,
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
      (caught) => {
        const code = errorCode(caught);
        const msg = billingErrorMessage(caught, errorMessage);
        if (code === 'VERSION_CONFLICT' || code === 'INVALID_STATE') {
          setModal(undefined);
          setPanelError(msg + ' Danh sách đã được tải lại với phiên bản mới nhất.');
          refreshAll();
        }
        return msg;
      },
    );
  }

  return (
    <Card aria-label="Hoàn tiền theo thứ tự FIFO">
      <CardContent className="flex flex-col gap-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Hoàn tiền &amp; Phân bổ FIFO
            </h2>
            <InfoTip label="Thông tin hoàn tiền FIFO">
              Hoàn tiền theo thứ tự thanh toán, từ cũ đến mới.
            </InfoTip>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={refreshAll}>
            <IconRefresh data-icon="inline-start" aria-hidden="true" />
            <span>Làm mới</span>
          </Button>
        </div>

        {notice && <Notice>{notice}</Notice>}
        {panelError && <Notice error>{panelError}</Notice>}

        {baseLoad.result.state !== 'ready' ? (
          <LoadState
            {...(baseLoad.result.state === 'error' && {
              message: baseLoad.result.message,
              retry: baseLoad.reload,
            })}
          />
        ) : (
          <div className="flex flex-col gap-5">
            <dl
              className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5"
              aria-label="Chi tiết số dư buổi học"
            >
              <div className="balance-chip rounded-lg border border-border bg-muted/40 px-3 py-2.5">
                <dt className="text-xs font-medium text-muted-foreground">Buổi còn lại</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums text-foreground">
                  {baseLoad.result.data.lotsData.balance.available}
                </dd>
              </div>
              <div className="balance-chip rounded-lg border border-border bg-muted/40 px-3 py-2.5">
                <dt className="text-xs font-medium text-muted-foreground">Giữ cho buổi học</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums text-foreground">
                  {baseLoad.result.data.lotsData.balance.lesson_reserved}
                </dd>
              </div>
              <div className="balance-chip rounded-lg border border-border bg-muted/40 px-3 py-2.5">
                <dt className="text-xs font-medium text-muted-foreground">Đang giữ chờ hoàn</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums text-foreground">
                  {baseLoad.result.data.lotsData.balance.refund_held}
                </dd>
              </div>
              <div className="balance-chip rounded-lg border border-border bg-muted/40 px-3 py-2.5">
                <dt className="text-xs font-medium text-muted-foreground">Buổi đã sử dụng</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums text-foreground">
                  {baseLoad.result.data.lotsData.balance.consumed}
                </dd>
              </div>
              <div className="balance-chip rounded-lg border border-border bg-muted/40 px-3 py-2.5">
                <dt className="text-xs font-medium text-muted-foreground">Buổi đã hoàn tiền</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums text-foreground">
                  {baseLoad.result.data.lotsData.balance.refunded}
                </dd>
              </div>
            </dl>

            {baseLoad.result.data.lotsData.legacy_blocked && (
              <Notice error>
                Hồ sơ có giao dịch cũ chưa đối soát nguồn thu nên tạm khóa tạo yêu cầu hoàn tiền.
                {role === 'admin'
                  ? ' Hãy xác minh các lô dữ liệu cũ bên dưới trước khi tiếp tục.'
                  : ' Vui lòng liên hệ quản trị viên để xác minh nguồn thu.'}
              </Notice>
            )}

            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-foreground">Các lô buổi học (FIFO)</h3>
              {baseLoad.result.data.lotsData.lots.length === 0 ? (
                <Empty>Chưa có lô thanh toán đã xác nhận cho hồ sơ này.</Empty>
              ) : (
                <div className="divide-y divide-border border-t border-border">
                  {baseLoad.result.data.lotsData.lots.map((lot) => (
                    <div
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                      key={lot.id}
                    >
                      <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                        <strong className="block text-sm font-semibold tabular-nums text-foreground">
                          {lot.payment_reference} · {formatVnd(lot.amount_vnd)} ({lot.total_units}{' '}
                          buổi)
                        </strong>
                        <span className="block text-xs tabular-nums text-muted-foreground">
                          Còn {lot.remaining_units} · Đang giữ hoàn {lot.held_units} · Đã hoàn{' '}
                          {lot.refunded_units} · {fullDay(lot.created_at)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={lot.lot_source === 'confirmed_payment' ? 'success' : 'warning'}
                          className={cn(
                            'pill',
                            lot.lot_source === 'confirmed_payment' ? 'positive' : 'pending',
                          )}
                        >
                          {lot.lot_source === 'confirmed_payment'
                            ? 'Đã xác thực'
                            : 'Dữ liệu cũ chưa đối soát'}
                        </Badge>
                        {role === 'admin' && lot.lot_source === 'legacy_unreconciled' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openModal({ kind: 'verify_lot', lot })}
                          >
                            <IconShieldCheck data-icon="inline-start" aria-hidden="true" />
                            <span>Xác minh lô</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-3 border-t border-border pt-5">
              <h3 className="text-sm font-semibold text-foreground">
                Dự tính &amp; gửi yêu cầu hoàn tiền
              </h3>
              {maxRefundable < 1 ? (
                <Empty>Hiện không có buổi khả dụng nào có thể hoàn tiền.</Empty>
              ) : (
                <form className="flex flex-col gap-4" onSubmit={handleCreateRefund}>
                  <div className="max-w-xs">
                    <Field
                      id={`refund-units-${enrollment.id}`}
                      label="Số buổi muốn hoàn"
                      help={`Tối đa có thể hoàn: ${maxRefundable} buổi.`}
                      error={unitsError}
                    >
                      <Input
                        id={`refund-units-${enrollment.id}`}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={maxRefundable}
                        step={1}
                        value={quoteUnitsText}
                        onChange={(event) => setQuoteUnitsText(event.target.value)}
                        required
                      />
                    </Field>
                  </div>

                  {validUnits !== null && quoteLoad.result.state === 'loading' && (
                    <div
                      className="flex flex-col gap-2 rounded-lg bg-muted/50 px-3.5 py-2.5"
                      role="status"
                    >
                      <Skeleton className="h-5 w-48" />
                      <Skeleton className="h-3.5 w-36" />
                    </div>
                  )}

                  {validUnits !== null && quoteLoad.result.state === 'error' && (
                    <LoadState message={quoteLoad.result.message} retry={quoteLoad.reload} />
                  )}

                  {quoteLoad.result.state === 'ready' && quoteLoad.result.data && (
                    <div
                      className="flex flex-col gap-1 rounded-lg bg-muted/50 px-3.5 py-2.5 text-sm"
                      aria-live="polite"
                    >
                      <strong className="block font-semibold tabular-nums text-foreground">
                        Số tiền hoàn dự kiến: {formatVnd(quoteLoad.result.data.amount_vnd)}
                      </strong>
                      {quoteLoad.result.data.allocations.map((alloc) => (
                        <span
                          key={alloc.lot_id}
                          className="block text-xs tabular-nums text-muted-foreground"
                        >
                          Lô {alloc.lot_id.slice(0, 8)}…: {alloc.units} buổi →{' '}
                          {formatVnd(alloc.amount_vnd)}
                        </span>
                      ))}
                    </div>
                  )}

                  <Field id={`refund-reason-${enrollment.id}`} label="Lý do hoàn tiền">
                    <Textarea
                      id={`refund-reason-${enrollment.id}`}
                      value={requestReason}
                      maxLength={2000}
                      required
                      onChange={(event) => setRequestReason(event.target.value)}
                    />
                  </Field>
                  {createAction.error && <Notice error>{createAction.error}</Notice>}
                  <div>
                    <Button
                      type="submit"
                      disabled={
                        createAction.busy ||
                        baseLoad.result.data.lotsData.legacy_blocked ||
                        validUnits === null ||
                        quoteLoad.result.state !== 'ready' ||
                        !quoteLoad.result.data ||
                        !requestReason.trim()
                      }
                    >
                      <IconCash data-icon="inline-start" aria-hidden="true" />
                      <span>{createAction.busy ? 'Đang gửi…' : 'Gửi yêu cầu hoàn tiền'}</span>
                    </Button>
                  </div>
                </form>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-foreground">Danh sách yêu cầu hoàn tiền</h3>
              {baseLoad.result.data.refunds.length === 0 ? (
                <Empty>Chưa có yêu cầu hoàn tiền nào cho hồ sơ này.</Empty>
              ) : (
                <div className="divide-y divide-border border-t border-border">
                  {baseLoad.result.data.refunds.map((refund) => (
                    <div
                      className="flex flex-wrap items-start justify-between gap-3 py-3.5"
                      key={refund.id}
                    >
                      <div className="flex flex-col gap-1 min-w-0 flex-1">
                        <strong className="block text-sm font-semibold tabular-nums text-foreground">
                          {refund.units} buổi · {formatVnd(refund.amount_vnd)}
                        </strong>
                        <span className="block text-xs text-muted-foreground">
                          Lý do: {refund.reason} · {fullDay(refund.created_at)}
                        </span>
                        {refund.review_note && (
                          <span className="block text-xs text-muted-foreground">
                            Ghi chú xử lý: {refund.review_note}
                          </span>
                        )}
                        {refund.payout_reference && (
                          <span className="block font-mono text-xs text-muted-foreground">
                            Mã chi trả: {refund.payout_reference}
                          </span>
                        )}
                        <span className="block text-xs tabular-nums text-muted-foreground">
                          {refund.allocations
                            .map((a) => `${a.units} buổi (${formatVnd(a.amount_vnd)})`)
                            .join(' + ')}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <RefundStatusBadge status={refund.status} />
                        {((role === 'student' && refund.status === 'pending') ||
                          (role === 'admin' &&
                            ['pending', 'approved', 'reconciliation_required'].includes(
                              refund.status,
                            ))) && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openModal({ kind: 'cancel', refund })}
                          >
                            Hủy yêu cầu
                          </Button>
                        )}
                        {role === 'admin' &&
                          ['pending', 'reconciliation_required'].includes(refund.status) && (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => openModal({ kind: 'approve', refund })}
                            >
                              <IconCheck data-icon="inline-start" aria-hidden="true" />
                              <span>Duyệt hoàn tiền</span>
                            </Button>
                          )}
                        {role === 'admin' && ['pending', 'approved'].includes(refund.status) && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openModal({ kind: 'uncertain', refund })}
                          >
                            <IconAlertTriangle data-icon="inline-start" aria-hidden="true" />
                            <span>Cần đối soát</span>
                          </Button>
                        )}
                        {role === 'admin' &&
                          ['pending', 'approved', 'reconciliation_required'].includes(
                            refund.status,
                          ) && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openModal({ kind: 'reject', refund })}
                            >
                              <IconX data-icon="inline-start" aria-hidden="true" />
                              <span>Từ chối</span>
                            </Button>
                          )}
                        {role === 'admin' &&
                          ['approved', 'reconciliation_required'].includes(refund.status) && (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => openModal({ kind: 'settle', refund })}
                            >
                              <IconCash data-icon="inline-start" aria-hidden="true" />
                              <span>Xác nhận chi trả</span>
                            </Button>
                          )}
                      </div>
                    </div>
                  ))}
                </div>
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
            <form className="flex flex-col gap-4" onSubmit={handleModalSubmit}>
              {modal.kind === 'settle' && (
                <Field id="payout-ref-input" label="Mã giao dịch chi trả">
                  <Input
                    id="payout-ref-input"
                    value={payoutRef}
                    maxLength={128}
                    required
                    onChange={(event) => setPayoutRef(event.target.value)}
                  />
                </Field>
              )}
              <Field id="refund-action-reason" label="Lý do / Ghi chú">
                <Textarea
                  id="refund-action-reason"
                  value={actionReason}
                  maxLength={1000}
                  required
                  onChange={(event) => setActionReason(event.target.value)}
                />
              </Field>
              {modalAction.error && <Notice error>{modalAction.error}</Notice>}
              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={modalAction.busy}
                  onClick={() => setModal(undefined)}
                >
                  Quay lại
                </Button>
                <Button
                  type="submit"
                  variant={
                    modal.kind === 'reject' || modal.kind === 'cancel' ? 'destructive' : 'default'
                  }
                  disabled={
                    modalAction.busy ||
                    !actionReason.trim() ||
                    (modal.kind === 'settle' && !payoutRef.trim())
                  }
                >
                  {modalAction.busy ? 'Đang xử lý…' : 'Xác nhận'}
                </Button>
              </div>
            </form>
          </Modal>
        )}
      </CardContent>
    </Card>
  );
}
