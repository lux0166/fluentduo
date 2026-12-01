import { useState, type FormEvent } from 'react';
import {
  IconAlertTriangle,
  IconCash,
  IconCheck,
  IconChevronDown,
  IconPlus,
  IconReceiptRefund,
  IconRefresh,
  IconShieldCheck,
  IconX,
} from '@tabler/icons-react';
import { collectPages, request, useAction, useLoad } from '../../api';
import type { Enrollment } from '../../api';
import { billingErrorMessage, formatVnd } from '../../billing-types';
import type {
  CreditLot,
  CreditLotsResponse,
  RefundQuote,
  RefundRequest,
  RefundStatus,
} from '../../billing-types';
import { errorCode, errorMessage } from '../../copy';
import { fullDay } from '../../dates';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/admin/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/admin/ui/collapsible';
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

const REFUND_STATUS_LABELS: Record<RefundStatus, string> = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt · Chờ chi trả',
  reconciliation_required: 'Cần đối soát chuyển khoản',
  rejected: 'Đã từ chối',
  cancelled: 'Đã hủy',
  paid: 'Đã hoàn tiền',
};

const REFUND_STATUS_VARIANTS: Record<RefundStatus, 'warning' | 'success' | 'danger' | 'secondary'> =
  {
    pending: 'warning',
    approved: 'success',
    reconciliation_required: 'warning',
    rejected: 'danger',
    cancelled: 'secondary',
    paid: 'success',
  };

type RefundModalKind =
  | { kind: 'cancel'; refund: RefundRequest }
  | { kind: 'approve'; refund: RefundRequest }
  | { kind: 'uncertain'; refund: RefundRequest }
  | { kind: 'reject'; refund: RefundRequest }
  | { kind: 'settle'; refund: RefundRequest }
  | { kind: 'verify_lot'; lot: CreditLot };

/** Shadcn FIFO Refunds card with progressive-disclosure create dialog and compact lot collapsible. */
export function AdminRefundsCard({
  enrollment,
  onChanged,
}: {
  enrollment: Enrollment;
  onChanged?: (() => void) | undefined;
}) {
  const adminUser = useAdminUser();
  const canManageBilling =
    adminUser === undefined || hasAdminPermission(adminUser, 'billing.manage');
  const canApproveRefunds =
    adminUser === undefined || hasAdminPermission(adminUser, 'billing.refunds.approve');
  const [quoteUnitsInput, setQuoteUnitsInput] = useState('1');
  const [requestReason, setRequestReason] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [lotsExpanded, setLotsExpanded] = useState<boolean>();
  const [modal, setModal] = useState<RefundModalKind>();
  const [actionReason, setActionReason] = useState('');
  const [payoutRef, setPayoutRef] = useState('');
  const [notice, setNotice] = useState('');
  const [panelError, setPanelError] = useState('');
  const createAction = useAction();
  const modalAction = useAction();

  const baseLoad = useLoad(`refunds:${enrollment.id}`, async (signal) => {
    const [lotsData, refunds] = await Promise.all([
      request<CreditLotsResponse>(`/enrollments/${enrollment.id}/credit-lots`, { signal }),
      collectPages<RefundRequest>('/refund-requests', { enrollment_id: enrollment.id }, signal),
    ]);
    return { lotsData, refunds };
  });

  const defaultQuoteLoad = useLoad(`refund-default-quote:${enrollment.id}`, (signal) =>
    request<RefundQuote>(`/enrollments/${enrollment.id}/refund-quote`, { signal }),
  );

  const maxRefundable =
    defaultQuoteLoad.result.state === 'ready'
      ? defaultQuoteLoad.result.data.max_refundable_units
      : 0;
  const trimmedUnits = quoteUnitsInput.trim();
  const parsedUnits = /^\d+$/.test(trimmedUnits) ? Number.parseInt(trimmedUnits, 10) : null;
  const validUnits =
    parsedUnits !== null && parsedUnits >= 1 && parsedUnits <= maxRefundable ? parsedUnits : null;

  const quoteLoad = useLoad(
    createOpen && maxRefundable >= 1 && validUnits !== null
      ? `refund-quote:${enrollment.id}:${maxRefundable}:${validUnits}`
      : '',
    async (signal) => {
      if (!createOpen || maxRefundable < 1 || validUnits === null) return null;
      return request<RefundQuote>(
        `/enrollments/${enrollment.id}/refund-quote?units=${validUnits}`,
        { signal },
      );
    },
  );
  const readyQuote =
    validUnits !== null &&
    quoteLoad.result.state === 'ready' &&
    quoteLoad.result.data !== null &&
    quoteLoad.result.data.requested_units === validUnits
      ? quoteLoad.result.data
      : null;
  const quoteReady = readyQuote !== null;

  function refreshAll() {
    baseLoad.reload();
    defaultQuoteLoad.reload();
    if (createOpen && validUnits !== null) quoteLoad.reload();
    onChanged?.();
  }

  function handleCreateRefund(event: FormEvent) {
    event.preventDefault();
    if (!quoteReady || validUnits === null) return;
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
        setQuoteUnitsInput('1');
        setCreateOpen(false);
        setNotice('Đã tạo yêu cầu hoàn tiền theo thứ tự FIFO.');
        refreshAll();
      },
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  function openModal(next: RefundModalKind) {
    modalAction.clearError();
    setActionReason('');
    setPayoutRef('');
    setNotice('');
    setPanelError('');
    setModal(next);
  }

  function handleModalSubmit(event: FormEvent) {
    event.preventDefault();
    if (!modal) return;
    setPanelError('');
    void modalAction.run(
      async () => {
        try {
          if (modal.kind === 'verify_lot') {
            await modalAction.send(`/payment-records/${modal.lot.payment_id}/lot-verifications`, {
              method: 'POST',
              body: { version: modal.lot.payment_version, reason: actionReason.trim() },
            });
            setNotice('Đã xác minh lô dữ liệu cũ và mở lại chức năng hoàn tiền FIFO.');
          } else if (modal.kind === 'uncertain') {
            await modalAction.send(`/refund-requests/${modal.refund.id}/uncertain-transfers`, {
              method: 'POST',
              body: { version: modal.refund.version, reason: actionReason.trim() },
            });
            setNotice('Đã chuyển yêu cầu sang trạng thái cần đối soát chuyển khoản.');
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
            setNotice('Đã xác nhận chi trả hoàn tiền thành công.');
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
        } catch (caught) {
          if (errorCode(caught) === 'VERSION_CONFLICT') {
            setModal(undefined);
            setPanelError(
              'Dữ liệu đã thay đổi ở nơi khác. Hệ thống đã tải phiên bản mới nhất, vui lòng kiểm tra lại.',
            );
            refreshAll();
            return;
          }
          throw caught;
        }
      },
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  const readyData = baseLoad.result.state === 'ready' ? baseLoad.result.data : undefined;
  const lotsOpen = lotsExpanded ?? Boolean(readyData?.lotsData.legacy_blocked);

  return (
    <section aria-label="Hoàn tiền theo thứ tự FIFO">
      <Card className="gap-4 py-4">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 px-4 pb-0">
          <div className="flex flex-col gap-1">
            <h2 data-slot="card-title" className="text-base leading-none font-semibold">
              Hoàn tiền &amp; Phân bổ FIFO
            </h2>
            <CardDescription className="text-xs">
              Hoàn tiền theo thứ tự thanh toán, từ cũ đến mới.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {canManageBilling && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={
                  !readyData ||
                  defaultQuoteLoad.result.state !== 'ready' ||
                  maxRefundable < 1 ||
                  readyData.lotsData.legacy_blocked
                }
                onClick={() => {
                  createAction.clearError();
                  setPanelError('');
                  setQuoteUnitsInput('1');
                  setCreateOpen(true);
                }}
              >
                <IconPlus data-icon="inline-start" />
                Tạo yêu cầu hoàn tiền
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={refreshAll}
              aria-label="Làm mới hoàn tiền"
            >
              <IconRefresh />
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-4 px-4">
          {readyData && defaultQuoteLoad.result.state === 'error' && (
            <Alert variant="destructive">
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  Không thể tải hạn mức hoàn tiền dự kiến ({defaultQuoteLoad.result.message}). Các
                  lô buổi học và yêu cầu hiện có vẫn khả dụng bên dưới.
                </span>
                <Button type="button" variant="outline" size="sm" onClick={defaultQuoteLoad.reload}>
                  Thử lại
                </Button>
              </AlertDescription>
            </Alert>
          )}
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

          {baseLoad.result.state !== 'ready' ? (
            <LoadState
              {...(baseLoad.result.state === 'error' && {
                message: baseLoad.result.message,
                retry: baseLoad.reload,
              })}
            />
          ) : (
            <>
              <dl
                className="grid grid-cols-2 gap-2 sm:grid-cols-5"
                aria-label="Chi tiết số dư buổi học"
              >
                <div className="balance-chip flex flex-col gap-0.5 rounded-lg border border-border bg-muted/40 px-3 py-2">
                  <dt className="text-[11px] text-muted-foreground">Buổi còn lại</dt>
                  <dd className="text-base font-semibold tabular-nums">
                    {baseLoad.result.data.lotsData.balance.available}
                  </dd>
                </div>
                <div className="balance-chip flex flex-col gap-0.5 rounded-lg border border-border bg-muted/40 px-3 py-2">
                  <dt className="text-[11px] text-muted-foreground">Giữ cho buổi học</dt>
                  <dd className="text-base font-semibold tabular-nums">
                    {baseLoad.result.data.lotsData.balance.lesson_reserved}
                  </dd>
                </div>
                <div className="balance-chip flex flex-col gap-0.5 rounded-lg border border-border bg-muted/40 px-3 py-2">
                  <dt className="text-[11px] text-muted-foreground">Đang giữ chờ hoàn</dt>
                  <dd className="text-base font-semibold tabular-nums">
                    {baseLoad.result.data.lotsData.balance.refund_held}
                  </dd>
                </div>
                <div className="balance-chip flex flex-col gap-0.5 rounded-lg border border-border bg-muted/40 px-3 py-2">
                  <dt className="text-[11px] text-muted-foreground">Buổi đã sử dụng</dt>
                  <dd className="text-base font-semibold tabular-nums">
                    {baseLoad.result.data.lotsData.balance.consumed}
                  </dd>
                </div>
                <div className="balance-chip flex flex-col gap-0.5 rounded-lg border border-border bg-muted/40 px-3 py-2">
                  <dt className="text-[11px] text-muted-foreground">Buổi đã hoàn tiền</dt>
                  <dd className="text-base font-semibold tabular-nums">
                    {baseLoad.result.data.lotsData.balance.refunded}
                  </dd>
                </div>
              </dl>

              {baseLoad.result.data.lotsData.legacy_blocked && (
                <Alert variant="destructive">
                  <IconAlertTriangle />
                  <AlertDescription>
                    Hồ sơ có giao dịch cũ chưa đối soát nguồn thu nên tạm khóa tạo yêu cầu hoàn
                    tiền. Hãy xác minh các lô dữ liệu cũ bên dưới trước khi tiếp tục.
                  </AlertDescription>
                </Alert>
              )}

              <div className="flex flex-col gap-2">
                <h3 className="text-sm font-medium text-foreground">Danh sách yêu cầu hoàn tiền</h3>
                {baseLoad.result.data.refunds.length === 0 ? (
                  <Empty className="border border-dashed p-6 md:p-6">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <IconReceiptRefund />
                      </EmptyMedia>
                      <EmptyTitle className="text-sm font-medium">Chưa có yêu cầu</EmptyTitle>
                      <EmptyDescription className="text-xs">
                        Chưa có yêu cầu hoàn tiền nào cho hồ sơ này.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <div className="flex flex-col gap-2">
                    {baseLoad.result.data.refunds.map((refund) => (
                      <div
                        key={refund.id}
                        className="flex flex-col gap-2.5 rounded-lg border border-border bg-background/50 p-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex min-w-0 flex-col gap-0.5 text-sm">
                            <span className="font-medium text-foreground tabular-nums">
                              {refund.units} buổi · {formatVnd(refund.amount_vnd)}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              Lý do: {refund.reason} · {fullDay(refund.created_at)}
                            </span>
                            {refund.review_note && (
                              <span className="text-xs text-muted-foreground">
                                Ghi chú xử lý: {refund.review_note}
                              </span>
                            )}
                            {(refund.bank_name ||
                              refund.bank_account_number ||
                              refund.bank_account_holder) && (
                              <span className="text-xs text-muted-foreground">
                                Tài khoản nhận:{' '}
                                {[
                                  refund.bank_name,
                                  refund.bank_account_number,
                                  refund.bank_account_holder,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            )}
                            {refund.payout_reference && (
                              <span className="text-xs text-muted-foreground">
                                Mã chi trả: {refund.payout_reference}
                              </span>
                            )}
                            {refund.allocations.length > 0 && (
                              <span className="text-xs text-muted-foreground tabular-nums">
                                {refund.allocations
                                  .map((a) => `${a.units} buổi (${formatVnd(a.amount_vnd)})`)
                                  .join(' + ')}
                              </span>
                            )}
                          </div>
                          <Badge variant={REFUND_STATUS_VARIANTS[refund.status]}>
                            {REFUND_STATUS_LABELS[refund.status]}
                          </Badge>
                        </div>

                        {canApproveRefunds && (
                          <div className="flex flex-wrap items-center gap-2">
                            {['pending', 'reconciliation_required'].includes(refund.status) && (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => openModal({ kind: 'approve', refund })}
                              >
                                <IconCheck data-icon="inline-start" />
                                Duyệt hoàn tiền
                              </Button>
                            )}
                            {['approved', 'reconciliation_required'].includes(refund.status) && (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => openModal({ kind: 'settle', refund })}
                              >
                                <IconCash data-icon="inline-start" />
                                Xác nhận chi trả
                              </Button>
                            )}
                            {['pending', 'approved'].includes(refund.status) && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => openModal({ kind: 'uncertain', refund })}
                              >
                                <IconAlertTriangle data-icon="inline-start" />
                                Cần đối soát
                              </Button>
                            )}
                            {['pending', 'approved', 'reconciliation_required'].includes(
                              refund.status,
                            ) && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => openModal({ kind: 'reject', refund })}
                              >
                                <IconX data-icon="inline-start" />
                                Từ chối
                              </Button>
                            )}
                            {['pending', 'approved', 'reconciliation_required'].includes(
                              refund.status,
                            ) && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => openModal({ kind: 'cancel', refund })}
                              >
                                Hủy yêu cầu
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <Collapsible open={lotsOpen} onOpenChange={setLotsExpanded}>
                <div className="rounded-lg border border-border">
                  <CollapsibleTrigger asChild>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted/50"
                    >
                      <span>
                        Các lô buổi học (FIFO) ({baseLoad.result.data.lotsData.lots.length})
                      </span>
                      <IconChevronDown
                        className={cn(
                          'size-4 text-muted-foreground transition-transform duration-150',
                          lotsOpen && 'rotate-180',
                        )}
                      />
                    </button>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="border-t border-border p-3">
                    {baseLoad.result.data.lotsData.lots.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        Chưa có lô thanh toán đã xác nhận cho hồ sơ này.
                      </p>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {baseLoad.result.data.lotsData.lots.map((lot) => (
                          <div
                            key={lot.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background/60 px-3 py-2"
                          >
                            <div className="flex min-w-0 flex-col gap-0.5 text-xs">
                              <span className="font-medium text-foreground tabular-nums">
                                {lot.payment_reference} · {formatVnd(lot.amount_vnd)} (
                                {lot.total_units} buổi)
                              </span>
                              <span className="text-muted-foreground tabular-nums">
                                Còn {lot.remaining_units} · Đang giữ hoàn {lot.held_units} · Đã hoàn{' '}
                                {lot.refunded_units} · {fullDay(lot.created_at)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <Badge
                                variant={
                                  lot.lot_source === 'confirmed_payment' ? 'success' : 'warning'
                                }
                              >
                                {lot.lot_source === 'confirmed_payment'
                                  ? 'Đã xác thực'
                                  : 'Dữ liệu cũ chưa đối soát'}
                              </Badge>
                              {canManageBilling && lot.lot_source === 'legacy_unreconciled' && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openModal({ kind: 'verify_lot', lot })}
                                >
                                  <IconShieldCheck data-icon="inline-start" />
                                  Xác minh lô
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CollapsibleContent>
                </div>
              </Collapsible>
            </>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={createOpen}
        onOpenChange={(next) => !next && !createAction.busy && setCreateOpen(false)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Dự tính &amp; gửi yêu cầu hoàn tiền</DialogTitle>
            <DialogDescription>
              Tính giá trị hoàn tiền theo các lô thanh toán gần nhất còn khả dụng.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateRefund}>
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor={`refund-units-${enrollment.id}`}>Số buổi muốn hoàn</FieldLabel>
                <Input
                  id={`refund-units-${enrollment.id}`}
                  type="number"
                  min={1}
                  max={Math.max(1, maxRefundable)}
                  step={1}
                  value={quoteUnitsInput}
                  onChange={(event) => setQuoteUnitsInput(event.target.value)}
                  required
                />
                <FieldDescription>Tối đa có thể hoàn: {maxRefundable} buổi.</FieldDescription>
              </Field>

              {quoteLoad.result.state === 'loading' && (
                <Alert role="status">
                  <AlertDescription>Đang tính số tiền hoàn dự kiến…</AlertDescription>
                </Alert>
              )}

              {quoteLoad.result.state === 'error' && (
                <div className="flex flex-col gap-2">
                  <Alert variant="destructive">
                    <AlertDescription>{quoteLoad.result.message}</AlertDescription>
                  </Alert>
                  <Button type="button" variant="outline" size="sm" onClick={quoteLoad.reload}>
                    Thử lại
                  </Button>
                </div>
              )}

              {readyQuote && (
                <div
                  className="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 p-3 text-xs"
                  aria-live="polite"
                >
                  <span className="font-medium text-foreground tabular-nums">
                    Số tiền hoàn dự kiến: {formatVnd(readyQuote.amount_vnd)}
                  </span>
                  {readyQuote.allocations.map((alloc) => (
                    <span key={alloc.lot_id} className="text-muted-foreground tabular-nums">
                      Lô {alloc.lot_id.slice(0, 8)}…: {alloc.units} buổi →{' '}
                      {formatVnd(alloc.amount_vnd)}
                    </span>
                  ))}
                </div>
              )}

              <Field>
                <FieldLabel htmlFor={`refund-reason-${enrollment.id}`}>Lý do hoàn tiền</FieldLabel>
                <Textarea
                  id={`refund-reason-${enrollment.id}`}
                  value={requestReason}
                  maxLength={2000}
                  required
                  onChange={(event) => setRequestReason(event.target.value)}
                />
              </Field>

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
                <Button
                  type="submit"
                  disabled={
                    createAction.busy ||
                    !quoteReady ||
                    Boolean(readyData?.lotsData.legacy_blocked) ||
                    !requestReason.trim()
                  }
                >
                  <IconCash data-icon="inline-start" />
                  {createAction.busy ? 'Đang gửi…' : 'Gửi yêu cầu hoàn tiền'}
                </Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(modal)}
        onOpenChange={(next) => !next && !modalAction.busy && setModal(undefined)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {modal?.kind === 'verify_lot'
                ? 'Xác minh lô buổi học cũ'
                : modal?.kind === 'approve'
                  ? 'Duyệt yêu cầu hoàn tiền'
                  : modal?.kind === 'reject'
                    ? 'Từ chối yêu cầu hoàn tiền'
                    : modal?.kind === 'uncertain'
                      ? 'Đánh dấu cần đối soát chuyển khoản'
                      : modal?.kind === 'settle'
                        ? 'Xác nhận đã chi trả hoàn tiền'
                        : 'Hủy yêu cầu hoàn tiền'}
            </DialogTitle>
          </DialogHeader>
          {modal && (
            <form onSubmit={handleModalSubmit}>
              <FieldGroup className="gap-4">
                {modal.kind === 'settle' && (
                  <>
                    <div
                      className="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 p-3 text-xs"
                      data-testid="refund-settle-bank-info"
                    >
                      <span className="font-semibold text-foreground">
                        Thông tin tài khoản nhận hoàn tiền ({formatVnd(modal.refund.amount_vnd)})
                      </span>
                      {modal.refund.bank_name ||
                      modal.refund.bank_account_number ||
                      modal.refund.bank_account_holder ? (
                        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                          {modal.refund.bank_name && (
                            <>
                              <dt className="text-muted-foreground">Ngân hàng</dt>
                              <dd className="font-medium text-foreground">
                                {modal.refund.bank_name}
                              </dd>
                            </>
                          )}
                          {modal.refund.bank_account_number && (
                            <>
                              <dt className="text-muted-foreground">Số tài khoản</dt>
                              <dd className="font-mono font-medium text-foreground">
                                {modal.refund.bank_account_number}
                              </dd>
                            </>
                          )}
                          {modal.refund.bank_account_holder && (
                            <>
                              <dt className="text-muted-foreground">Chủ tài khoản</dt>
                              <dd className="font-medium text-foreground">
                                {modal.refund.bank_account_holder}
                              </dd>
                            </>
                          )}
                          {modal.refund.bank_bin && (
                            <>
                              <dt className="text-muted-foreground">Mã BIN</dt>
                              <dd className="font-mono text-foreground">{modal.refund.bank_bin}</dd>
                            </>
                          )}
                        </dl>
                      ) : (
                        <span className="text-muted-foreground">
                          Yêu cầu này chưa có thông tin tài khoản ngân hàng người nhận.
                        </span>
                      )}
                    </div>
                    <Field>
                      <FieldLabel htmlFor="payout-ref-input">Mã giao dịch chi trả</FieldLabel>
                      <Input
                        id="payout-ref-input"
                        value={payoutRef}
                        maxLength={128}
                        required
                        onChange={(event) => setPayoutRef(event.target.value)}
                      />
                    </Field>
                  </>
                )}
                <Field>
                  <FieldLabel htmlFor="refund-action-reason">Lý do / Ghi chú</FieldLabel>
                  <Textarea
                    id="refund-action-reason"
                    value={actionReason}
                    maxLength={1000}
                    required
                    onChange={(event) => setActionReason(event.target.value)}
                  />
                </Field>
                {modalAction.error && (
                  <Alert variant="destructive">
                    <AlertDescription>{modalAction.error}</AlertDescription>
                  </Alert>
                )}
                <DialogFooter>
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
                </DialogFooter>
              </FieldGroup>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
