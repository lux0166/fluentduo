import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import {
  IconCheck,
  IconClockHour4,
  IconCoins,
  IconCreditCard,
  IconPlus,
  IconReceipt,
  IconSearch,
  IconWallet,
  IconX,
} from '@tabler/icons-react';
import {
  ApiError,
  collectPages,
  listPath,
  readStudentProfile,
  request,
  useAction,
  useLoad,
} from '../api';
import type { Enrollment, Input, Output, Payment } from '../api';
import { formatVnd, paymentMethodLabel } from '../billing-types';
import { copy, errorCode, errorMessage } from '../copy';
import { useCursorHistory } from '../cursor-history';
import { calendarDate } from '../dates';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/admin/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/admin/ui/empty';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/admin/ui/field';
import { Input as TextInput } from '@/admin/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/admin/ui/tabs';
import { Textarea } from '@/admin/ui/textarea';
import { LoadState } from '../ui';
import { hasAdminPermission, useAdminUser } from './admin-permissions';
import { AdminFinanceSubnav } from './admin-subnav';
import { AdminSelect } from './admin-select';
import { AdminCreditLedgerCard } from './payments/admin-payments-ledger';
import { AdminReconciliationCard } from './payments/admin-payments-reconciliation';
import { AdminRefundsCard } from './payments/admin-payments-refunds';
import { AdminVietQrCard } from './payments/admin-payments-vietqr';
import { AdminVouchersCard } from './payments/admin-vouchers';
import { AdminCreditTransferCard } from './payments/admin-credit-transfer';

type EnrollmentPage = Output<'/api/v1/enrollments'>;
type PaymentTab =
  'all' | 'giao-dich' | 'doi-soat' | 'hoan-tien' | 'vietqr' | 'so-buoi' | 'khuyen-mai';

const PAYMENT_STATUS_LABELS: Record<Payment['status'], string> = {
  pending: 'Chờ xác nhận',
  confirmed: 'Đã xác nhận',
  voided: 'Đã hủy',
};

const PAYMENT_STATUS_VARIANTS: Record<Payment['status'], 'warning' | 'success' | 'secondary'> = {
  pending: 'warning',
  confirmed: 'success',
  voided: 'secondary',
};

function resolveTabFromHash(hash: string): PaymentTab {
  switch (hash) {
    case '#giao-dich':
    case '#vietqr':
    case '#hoan-tien':
    case '#so-buoi':
    case '#doi-soat':
    case '#khuyen-mai':
      return hash.slice(1) as PaymentTab;
    default:
      return 'all';
  }
}

function PaymentFormDialog({
  enrollment,
  studentName,
  open,
  onClose,
  onSaved,
}: {
  enrollment: Enrollment;
  studentName: string;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const action = useAction();
  const [referenceError, setReferenceError] = useState('');
  const [method, setMethod] = useState<'cash' | 'bank_transfer' | 'complimentary'>('bank_transfer');
  const [amountInput, setAmountInput] = useState('');

  useEffect(() => {
    if (!open) {
      setReferenceError('');
      setMethod('bank_transfer');
      setAmountInput('');
      action.clearError();
    }
  }, [open, action]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const reference = String(fields.get('reference') ?? '').trim();
    if (!reference) {
      setReferenceError('Nhập mã tham chiếu của giao dịch.');
      return;
    }
    const body: Input<'/api/v1/payment-records'> = {
      enrollment_id: enrollment.id,
      amount_vnd: method === 'complimentary' ? 0 : Number(fields.get('amount')),
      credit_units: Number(fields.get('credits')),
      method,
      reference,
    };
    void action.run(
      async () => {
        await action.send('/payment-records', { method: 'POST', body }, true);
        onSaved();
      },
      (caught) => {
        if (errorCode(caught) === 'PAYMENT_REFERENCE_EXISTS') {
          setReferenceError(errorMessage(caught));
          return '';
        }
        return errorMessage(caught);
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !action.busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Ghi nhận thanh toán</DialogTitle>
          <DialogDescription>
            <span className="font-medium text-foreground">{studentName}</span> ·{' '}
            {enrollment.course_title_snapshot} · Mã hồ sơ{' '}
            <span className="font-mono text-xs">{enrollment.id}</span>
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit}>
          <FieldGroup className="gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="payment-amount">Số tiền (VND)</FieldLabel>
                <TextInput
                  id="payment-amount"
                  name="amount"
                  type="number"
                  min={method === 'complimentary' ? 0 : 1}
                  max={method === 'complimentary' ? 0 : Number.MAX_SAFE_INTEGER}
                  step={1}
                  value={method === 'complimentary' ? '0' : amountInput}
                  readOnly={method === 'complimentary'}
                  onChange={(event) => setAmountInput(event.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="payment-credits">Số buổi</FieldLabel>
                <TextInput
                  id="payment-credits"
                  name="credits"
                  type="number"
                  min={1}
                  max={1000}
                  step={1}
                  required
                />
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="payment-method">Phương thức</FieldLabel>
              <AdminSelect
                id="payment-method"
                name="method"
                value={method}
                onChange={(event) => {
                  const next = event.target.value as 'cash' | 'bank_transfer' | 'complimentary';
                  setMethod(next);
                  if (next === 'complimentary') setAmountInput('0');
                }}
              >
                <option value="cash">Tiền mặt</option>
                <option value="bank_transfer">Chuyển khoản</option>
                <option value="complimentary">Tặng / Miễn phí (0 VND)</option>
              </AdminSelect>
            </Field>

            <Field data-invalid={referenceError ? true : undefined}>
              <FieldLabel htmlFor="payment-reference">Mã tham chiếu</FieldLabel>
              <TextInput
                id="payment-reference"
                name="reference"
                maxLength={200}
                required
                aria-invalid={referenceError ? true : undefined}
                onChange={() => setReferenceError('')}
              />
              {referenceError && <FieldError>{referenceError}</FieldError>}
            </Field>

            {action.error && (
              <Alert variant="destructive">
                <AlertDescription>{action.error}</AlertDescription>
              </Alert>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={action.busy}>
                Quay lại
              </Button>
              <Button type="submit" disabled={action.busy}>
                {action.busy ? 'Đang ghi nhận…' : 'Ghi nhận thanh toán'}
              </Button>
            </DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Bento shadcn Admin Finance Hub for an enrollment's payments, reconciliation, FIFO refunds, VietQR, and ledger. */
export function AdminPaymentsHub({
  enrollment,
  recordOpen: controlledRecordOpen,
  onRecordOpenChange,
  onStudentNameResolved,
}: {
  enrollment: Enrollment;
  recordOpen?: boolean | undefined;
  onRecordOpenChange?: ((open: boolean) => void) | undefined;
  onStudentNameResolved?: ((name: string) => void) | undefined;
}) {
  const { hash, search } = useLocation();
  const navigate = useNavigate();
  const adminUser = useAdminUser();
  const canManageBilling =
    adminUser === undefined || hasAdminPermission(adminUser, 'billing.manage');
  const [internalRecordOpen, setInternalRecordOpen] = useState(false);
  const [target, setTarget] = useState<{ payment: Payment; kind: 'confirm' | 'void' }>();
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [conflict, setConflict] = useState('');
  const [inboxSync, setInboxSync] = useState(0);
  const [orderSync, setOrderSync] = useState(0);
  const [refundSync, setRefundSync] = useState(0);
  const action = useAction();

  const recordOpen = controlledRecordOpen ?? internalRecordOpen;
  const setRecordOpen = onRecordOpenChange ?? setInternalRecordOpen;

  const activeTab = resolveTabFromHash(hash);
  const voiding = target?.kind === 'void';
  const actionTitle = voiding ? 'Hủy giao dịch' : 'Xác nhận thanh toán';

  const { result, reload } = useLoad(`admin-payments:${enrollment.id}`, async (signal) => {
    const [payments, credits, student, refunds] = await Promise.all([
      collectPages<Payment>('/payment-records', { enrollment_id: enrollment.id }, signal),
      request<Output<'/api/v1/enrollments/{id}/credit-ledger'>>(
        `/enrollments/${enrollment.id}/credit-ledger?limit=1`,
        { signal },
      ),
      enrollment.student_display_name
        ? Promise.resolve(null)
        : readStudentProfile(enrollment.student_id, signal).catch(() => null),
      collectPages<{ status: string }>(
        '/refund-requests',
        { enrollment_id: enrollment.id },
        signal,
      ).catch(() => []),
    ]);
    return {
      payments,
      credits: credits.totals,
      detailedCredits: credits.detailed_totals,
      student,
      activeRefundCount: refunds.filter((item) =>
        ['pending', 'approved', 'reconciliation_required'].includes(item.status),
      ).length,
    };
  });

  const resolvedStudentName =
    result.state === 'ready' ? (result.data.student?.display_name ?? '') : '';
  const studentName = enrollment.student_display_name ?? resolvedStudentName;

  useEffect(() => {
    if (resolvedStudentName && onStudentNameResolved) {
      onStudentNameResolved(resolvedStudentName);
    }
  }, [resolvedStudentName, onStudentNameResolved]);

  function handleTabChange(next: string) {
    const nextHash = next === 'all' ? '' : `#${next}`;
    void navigate(`/admin/thanh-toan${search}${nextHash}`, { replace: true });
  }

  function openAction(payment: Payment, kind: 'confirm' | 'void') {
    setReason('');
    setMessage('');
    setConflict('');
    action.clearError();
    setTarget({ payment, kind });
  }

  const show = (section: Exclude<PaymentTab, 'all'>) =>
    activeTab === 'all' ? section !== 'khuyen-mai' : activeTab === section;

  const payments = result.state === 'ready' ? result.data.payments : [];
  const activeRefundCount = result.state === 'ready' ? result.data.activeRefundCount : 0;
  const credits = result.state === 'ready' ? result.data.credits : undefined;
  const confirmedPayments = payments.filter((p) => p.status === 'confirmed');
  const pendingPayments = payments.filter((p) => p.status === 'pending');
  const confirmedTotal = confirmedPayments.reduce((sum, p) => sum + p.amount_vnd, 0);
  const pendingTotal = pendingPayments.reduce((sum, p) => sum + p.amount_vnd, 0);

  return (
    <div className="flex flex-col gap-4">
      <section
        aria-label="Tóm tắt tài chính hồ sơ"
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        <Card className="gap-2 py-3.5">
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
            <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Buổi còn lại
            </CardTitle>
            <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <IconCoins className="size-4" />
            </span>
          </CardHeader>
          <CardContent className="flex flex-col gap-0.5 px-4">
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {credits ? credits.available : (enrollment.credits_available ?? '—')}
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">
              {credits
                ? `${credits.reserved} giữ chỗ · ${credits.consumed} đã dùng`
                : 'Đang theo dõi số dư buổi'}
            </p>
          </CardContent>
        </Card>

        <Card className="gap-2 py-3.5">
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
            <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Đã thu xác nhận
            </CardTitle>
            <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <IconWallet className="size-4" />
            </span>
          </CardHeader>
          <CardContent className="flex flex-col gap-0.5 px-4">
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {result.state === 'ready' ? formatVnd(confirmedTotal) : '—'}
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">
              {result.state === 'ready'
                ? `${confirmedPayments.length} giao dịch đã xác nhận`
                : 'Đang đồng bộ giao dịch'}
            </p>
          </CardContent>
        </Card>

        <Card className="gap-2 py-3.5">
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
            <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Chờ xác nhận
            </CardTitle>
            <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <IconClockHour4 className="size-4" />
            </span>
          </CardHeader>
          <CardContent className="flex flex-col gap-0.5 px-4">
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {result.state === 'ready' ? formatVnd(pendingTotal) : '—'}
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">
              {result.state === 'ready'
                ? `${pendingPayments.length} giao dịch chờ xử lý`
                : 'Đang tải giao dịch'}
            </p>
          </CardContent>
        </Card>

        <Card className="gap-2 py-3.5">
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
            <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Tổng giao dịch
            </CardTitle>
            <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <IconCreditCard className="size-4" />
            </span>
          </CardHeader>
          <CardContent className="flex flex-col gap-0.5 px-4">
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {result.state === 'ready' ? payments.length : '—'}
            </div>
            <p className="truncate text-xs text-muted-foreground tabular-nums">
              {enrollment.agreed_price_vnd !== undefined
                ? `Học phí gói ${formatVnd(enrollment.agreed_price_vnd)}`
                : enrollment.course_title_snapshot}
            </p>
          </CardContent>
        </Card>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={activeTab} onValueChange={handleTabChange}>
          <TabsList className="h-auto flex-wrap">
            <TabsTrigger value="all">Tổng quan</TabsTrigger>
            <TabsTrigger value="giao-dich">Giao dịch</TabsTrigger>
            <TabsTrigger value="hoan-tien">
              Hoàn tiền{activeRefundCount > 0 ? ` (${activeRefundCount})` : ''}
            </TabsTrigger>
            <TabsTrigger value="vietqr">Thanh toán QR</TabsTrigger>
            <TabsTrigger value="so-buoi">Số buổi học</TabsTrigger>
          </TabsList>
        </Tabs>

        {controlledRecordOpen === undefined &&
          canManageBilling &&
          (enrollment.can_record_payment ?? enrollment.status !== 'closed') && (
            <Button
              type="button"
              size="sm"
              onClick={() => setRecordOpen(true)}
              disabled={!studentName}
            >
              <IconPlus data-icon="inline-start" />
              Ghi nhận thanh toán
            </Button>
          )}
      </div>

      {message && (
        <Alert>
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
      {conflict && (
        <Alert variant="destructive">
          <AlertDescription>{conflict}</AlertDescription>
        </Alert>
      )}

      <div
        className={cn(
          'grid items-start gap-4',
          activeTab === 'all' ? 'xl:grid-cols-12' : 'grid-cols-1',
        )}
      >
        {(show('giao-dich') || show('hoan-tien') || show('so-buoi')) && (
          <div
            className={cn('flex min-w-0 flex-col gap-4', activeTab === 'all' && 'xl:col-span-7')}
          >
            {show('giao-dich') && (
              <div id="giao-dich">
                <Card className="gap-3 py-4">
                  <CardHeader className="px-4 pb-0">
                    <CardTitle className="text-base font-semibold">Giao dịch</CardTitle>
                    <CardDescription className="text-xs">
                      {studentName || 'Học viên'} · {enrollment.course_title_snapshot}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="px-4">
                    {result.state !== 'ready' ? (
                      <LoadState
                        {...(result.state === 'error' && {
                          message: result.message,
                          retry: reload,
                        })}
                      />
                    ) : result.data.payments.length > 0 ? (
                      <div className="overflow-x-auto">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Mã &amp; ngày</TableHead>
                              <TableHead>Số tiền / buổi</TableHead>
                              <TableHead>Trạng thái</TableHead>
                              <TableHead className="text-right">Thao tác</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {result.data.payments.map((payment) => (
                              <TableRow key={payment.id}>
                                <TableCell className="max-w-[230px]">
                                  <div
                                    title={payment.reference}
                                    className="truncate font-mono text-xs text-foreground"
                                  >
                                    {payment.reference}
                                  </div>
                                  <div
                                    title={`${paymentMethodLabel(payment.method)} · ${calendarDate(payment.created_at)}`}
                                    className="truncate text-xs text-muted-foreground tabular-nums"
                                  >
                                    {paymentMethodLabel(payment.method)} ·{' '}
                                    {calendarDate(payment.created_at)}
                                  </div>
                                </TableCell>
                                <TableCell className="tabular-nums">
                                  <div className="font-medium text-foreground">
                                    {formatVnd(payment.amount_vnd)}
                                  </div>
                                  <div className="text-xs text-muted-foreground">
                                    {payment.credit_units} buổi
                                  </div>
                                </TableCell>
                                <TableCell>
                                  <Badge variant={PAYMENT_STATUS_VARIANTS[payment.status]}>
                                    {PAYMENT_STATUS_LABELS[payment.status]}
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-right">
                                  <div className="flex flex-wrap justify-end gap-1.5">
                                    {canManageBilling && payment.can_confirm && (
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="xs"
                                        onClick={() => openAction(payment, 'confirm')}
                                      >
                                        <IconCheck data-icon="inline-start" />
                                        Xác nhận thanh toán
                                      </Button>
                                    )}
                                    {canManageBilling && payment.can_void && (
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="xs"
                                        onClick={() => openAction(payment, 'void')}
                                        className="text-destructive hover:text-destructive"
                                      >
                                        <IconX data-icon="inline-start" />
                                        Hủy giao dịch
                                      </Button>
                                    )}
                                    {(!canManageBilling ||
                                      (!payment.can_confirm && !payment.can_void)) &&
                                      payment.status !== 'confirmed' && (
                                        <span className="text-xs text-muted-foreground">—</span>
                                      )}
                                    {payment.status === 'confirmed' && (
                                      <>
                                        <Button asChild variant="outline" size="xs">
                                          <a
                                            href={`/api/v1/payment-records/${encodeURIComponent(payment.id)}/invoice.pdf`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            aria-describedby={`admin-invoice-tab-${payment.id}`}
                                          >
                                            Hóa đơn PDF
                                          </a>
                                        </Button>
                                        <span
                                          id={`admin-invoice-tab-${payment.id}`}
                                          className="sr-only"
                                        >
                                          Mở hóa đơn PDF ở tab mới
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    ) : (
                      <Empty className="border border-dashed p-6 md:p-6">
                        <EmptyHeader>
                          <EmptyMedia variant="icon">
                            <IconReceipt />
                          </EmptyMedia>
                          <EmptyTitle className="text-sm font-medium">Chưa có giao dịch</EmptyTitle>
                          <EmptyDescription className="text-xs">
                            Chưa có giao dịch cho hồ sơ này.
                          </EmptyDescription>
                        </EmptyHeader>
                      </Empty>
                    )}
                  </CardContent>
                </Card>
              </div>
            )}

            {show('hoan-tien') && (
              <div id="hoan-tien">
                <AdminRefundsCard
                  key={`${enrollment.id}:${refundSync}`}
                  enrollment={enrollment}
                  onChanged={() => {
                    reload();
                    setInboxSync((n) => n + 1);
                  }}
                />
              </div>
            )}

            {show('so-buoi') && (
              <div id="so-buoi">
                <AdminCreditLedgerCard
                  enrollmentId={enrollment.id}
                  revision={refundSync + inboxSync}
                  defaultOpen={activeTab === 'so-buoi'}
                />
              </div>
            )}
          </div>
        )}

        {(show('doi-soat') || show('vietqr')) && (
          <div
            className={cn('flex min-w-0 flex-col gap-4', activeTab === 'all' && 'xl:col-span-5')}
          >
            {show('doi-soat') && (
              <div id="doi-soat">
                <AdminReconciliationCard
                  key={`${enrollment.id}:${inboxSync}`}
                  enrollment={enrollment}
                  hideWhenEmpty={activeTab === 'all'}
                  onChanged={() => {
                    reload();
                    setRefundSync((n) => n + 1);
                    setOrderSync((n) => n + 1);
                  }}
                />
              </div>
            )}

            {show('vietqr') && (
              <div id="vietqr">
                <AdminVietQrCard
                  enrollment={enrollment}
                  revision={orderSync}
                  onOrdersChanged={() => setInboxSync((n) => n + 1)}
                  onOrderPaid={() => {
                    reload();
                    setRefundSync((n) => n + 1);
                    setInboxSync((n) => n + 1);
                  }}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {activeTab === 'khuyen-mai' && (
        <div id="khuyen-mai" className="flex flex-col gap-5">
          <AdminVouchersCard />
          <AdminCreditTransferCard
            enrollment={enrollment}
            onTransferred={() => {
              reload();
              setRefundSync((n) => n + 1);
              setInboxSync((n) => n + 1);
            }}
          />
        </div>
      )}

      {studentName && canManageBilling && (
        <PaymentFormDialog
          enrollment={enrollment}
          studentName={studentName}
          open={recordOpen}
          onClose={() => setRecordOpen(false)}
          onSaved={() => {
            setRecordOpen(false);
            setMessage('Đã ghi nhận thanh toán. Giao dịch đang chờ xác nhận.');
            reload();
            setRefundSync((n) => n + 1);
          }}
        />
      )}

      <Dialog
        open={Boolean(target)}
        onOpenChange={(next) => !next && !action.busy && setTarget(undefined)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{actionTitle}</DialogTitle>
            {target && (
              <DialogDescription>
                <span className="font-mono font-medium text-foreground">
                  {target.payment.reference}
                </span>{' '}
                · {formatVnd(target.payment.amount_vnd)} · {target.payment.credit_units} buổi (
                {studentName})
              </DialogDescription>
            )}
          </DialogHeader>

          {target && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void action.run(
                  async () => {
                    const body: Input<'/api/v1/payment-records/{id}/confirmations'> = {
                      version: target.payment.version,
                      reason: reason.trim(),
                    };
                    await action.send(
                      `/payment-records/${target.payment.id}/${voiding ? 'voids' : 'confirmations'}`,
                      { method: 'POST', body },
                      true,
                    );
                    setTarget(undefined);
                    setMessage(voiding ? 'Đã hủy giao dịch.' : copy.paymentConfirmed);
                    reload();
                    setRefundSync((n) => n + 1);
                  },
                  (caught) => {
                    if (['VERSION_CONFLICT', 'INVALID_STATE'].includes(errorCode(caught))) {
                      setTarget(undefined);
                      setConflict(
                        'Giao dịch đã thay đổi. Kiểm tra trạng thái mới trước khi thử lại.',
                      );
                      reload();
                      setRefundSync((n) => n + 1);
                      return '';
                    }
                    return errorMessage(caught);
                  },
                );
              }}
            >
              <FieldGroup className="gap-4">
                <p className="text-sm text-muted-foreground">
                  {voiding
                    ? 'Giao dịch sẽ chuyển sang Đã hủy. Số buổi của học viên giữ nguyên.'
                    : 'Xác nhận sẽ cộng số buổi này vào hồ sơ học viên.'}
                </p>

                <Field>
                  <FieldLabel htmlFor="payment-action-reason">
                    {voiding ? 'Lý do hủy' : 'Lý do xác nhận'}
                  </FieldLabel>
                  <Textarea
                    id="payment-action-reason"
                    value={reason}
                    maxLength={1000}
                    onChange={(event) => setReason(event.target.value)}
                    required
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
                    onClick={() => setTarget(undefined)}
                    disabled={action.busy}
                  >
                    Quay lại
                  </Button>
                  <Button
                    type="submit"
                    variant={voiding ? 'destructive' : 'default'}
                    disabled={action.busy || !reason.trim()}
                  >
                    {action.busy
                      ? voiding
                        ? 'Đang hủy…'
                        : 'Đang xác nhận…'
                      : voiding
                        ? 'Xác nhận hủy giao dịch'
                        : actionTitle}
                  </Button>
                </DialogFooter>
              </FieldGroup>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Complete shadcn Admin Payments page owning enrollment selection, header CTAs, and Bento Finance Hub. */
export function AdminPaymentsPage() {
  const [params, setParams] = useSearchParams();
  const adminUser = useAdminUser();
  const canManageBilling =
    adminUser === undefined || hasAdminPermission(adminUser, 'billing.manage');
  const [recordEnrollmentId, setRecordEnrollmentId] = useState<string | null>(null);
  const [resolvedStudentNames, setResolvedStudentNames] = useState<Record<string, string>>({});

  const selected = params.get('ho-so');
  const query = params.get('tim-ho-so') ?? '';
  const cursor = params.get('sau-ho-so') ?? '';

  const { previous, pushCursor, popCursor } = useCursorHistory(
    JSON.stringify(['enrollment', 'admin:payments', query]),
    cursor,
  );

  const list = useLoad(JSON.stringify(['admin:payments', query, cursor]), (signal) =>
    request<EnrollmentPage>(
      listPath('/enrollments', { q: query || undefined, cursor: cursor || undefined }),
      { signal },
    ),
  );

  const detail = useLoad(JSON.stringify(['admin:payments', selected]), async (signal) => {
    if (!selected) return null;
    try {
      return await request<Enrollment>('/enrollments/' + encodeURIComponent(selected), { signal });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  });

  const page = list.result.state === 'ready' ? list.result.data : undefined;
  const firstActive = page?.items.find(({ status }) => status === 'active');
  const findDefault = !query && !cursor && !firstActive && Boolean(page?.next_cursor);
  const active = useLoad(JSON.stringify(['admin:payments', findDefault]), (signal) =>
    findDefault
      ? request<EnrollmentPage>(listPath('/enrollments', { status: 'active', limit: '1' }), {
          signal,
        })
      : Promise.resolve(null),
  );

  const defaultEnrollment = findDefault
    ? ((active.result.state === 'ready' ? active.result.data?.items[0] : undefined) ??
      (active.result.state === 'loading' ? undefined : page?.items[0]))
    : (firstActive ?? page?.items[0]);
  const current = selected
    ? detail.result.state === 'ready'
      ? (detail.result.data ?? undefined)
      : undefined
    : defaultEnrollment;

  const items = page?.items ? [...page.items] : [];
  if (current && !items.some((item) => item.id === current.id)) items.unshift(current);

  function browse(nextQuery: string, nextCursor: string) {
    const next = new URLSearchParams(params);
    if (current) next.set('ho-so', current.id);
    if (nextQuery) next.set('tim-ho-so', nextQuery);
    else next.delete('tim-ho-so');
    if (nextCursor) next.set('sau-ho-so', nextCursor);
    else next.delete('sau-ho-so');
    setParams(next);
  }

  const headerStudentName = current
    ? (current.student_display_name ?? resolvedStudentNames[current.student_id] ?? '')
    : '';
  const listLoading = !selected && list.result.state === 'loading';
  const loadingDefault = !selected && findDefault && active.result.state === 'loading';
  const listError =
    !selected && list.result.state === 'error'
      ? { message: list.result.message, retry: list.reload }
      : selected && detail.result.state === 'error'
        ? { message: detail.result.message, retry: detail.reload }
        : undefined;

  return (
    <div className="flex flex-col gap-5">
      <AdminFinanceSubnav active="payments" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Thanh toán</h1>
          <p className="text-sm text-muted-foreground">
            {current
              ? [headerStudentName, current.course_title_snapshot].filter(Boolean).join(' · ')
              : 'Ghi nhận thanh toán, tạo mã VietQR và theo dõi số buổi học.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/thanh-toan/cho-xu-ly">Học phí cần xử lý</Link>
          </Button>
          {current &&
            canManageBilling &&
            (current.can_record_payment ?? current.status !== 'closed') && (
              <Button
                type="button"
                size="sm"
                onClick={() => setRecordEnrollmentId(current.id)}
                disabled={!headerStudentName}
              >
                <IconPlus data-icon="inline-start" />
                Ghi nhận thanh toán
              </Button>
            )}
        </div>
      </div>

      <Card className="py-3">
        <CardContent className="flex flex-col gap-2.5 px-4 lg:flex-row lg:items-center lg:justify-between">
          <form
            key={query}
            onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              browse(String(fields.get('query') ?? '').trim(), '');
            }}
            className="flex min-w-0 flex-1 items-center gap-2"
          >
            <TextInput
              id="enrollment-query"
              name="query"
              type="search"
              maxLength={120}
              defaultValue={query}
              placeholder="Tìm theo tên học viên hoặc mã hồ sơ..."
              aria-label="Tìm theo tên học viên hoặc mã hồ sơ"
              className="min-w-0 flex-1"
            />
            <Button type="submit" variant="outline" size="sm">
              <IconSearch data-icon="inline-start" />
              Tìm hồ sơ
            </Button>
          </form>

          {items.length > 0 && (
            <div className="flex min-w-0 items-center gap-2 lg:w-[360px]">
              <label htmlFor="enrollment" className="sr-only">
                Hồ sơ học
              </label>
              <AdminSelect
                id="enrollment"
                aria-label="Hồ sơ học"
                value={current?.id ?? ''}
                onChange={(event) => {
                  const next = new URLSearchParams(params);
                  next.set('ho-so', event.target.value);
                  setParams(next);
                }}
              >
                {!current && (
                  <option value="" disabled>
                    Chọn hồ sơ học
                  </option>
                )}
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {[item.student_display_name, item.course_title_snapshot, item.id]
                      .filter(Boolean)
                      .join(' · ')}
                  </option>
                ))}
              </AdminSelect>
            </div>
          )}

          {(cursor || page?.next_cursor) && (
            <div className="flex items-center gap-2">
              {cursor && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => browse(query, popCursor())}
                >
                  {previous.length ? 'Trang trước' : 'Về trang đầu'}
                </Button>
              )}
              {page?.next_cursor && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const nextCursor = page.next_cursor ?? '';
                    pushCursor(nextCursor);
                    browse(query, nextCursor);
                  }}
                >
                  Trang sau
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {selected && list.result.state === 'error' && (
        <LoadState message={list.result.message} retry={list.reload} />
      )}

      {current ? (
        <AdminPaymentsHub
          key={current.id}
          enrollment={current}
          recordOpen={
            recordEnrollmentId === current.id &&
            Boolean(current.can_record_payment ?? current.status !== 'closed')
          }
          onRecordOpenChange={(nextOpen) => setRecordEnrollmentId(nextOpen ? current.id : null)}
          onStudentNameResolved={(name) =>
            setResolvedStudentNames((prev) =>
              prev[current.student_id] === name ? prev : { ...prev, [current.student_id]: name },
            )
          }
        />
      ) : listLoading || (selected && detail.result.state === 'loading') || loadingDefault ? (
        <LoadState />
      ) : listError ? (
        <LoadState message={listError.message} retry={listError.retry} />
      ) : query && page?.items.length === 0 ? (
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyTitle className="text-base font-medium">Không tìm thấy hồ sơ</EmptyTitle>
            <EmptyDescription>Không có hồ sơ phù hợp với tìm kiếm.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyTitle className="text-base font-medium">
              {selected ? 'Không tìm thấy hồ sơ' : 'Chưa có hồ sơ học'}
            </EmptyTitle>
            <EmptyDescription>
              {selected
                ? 'Hồ sơ này không có trong danh sách của bạn. Chọn một hồ sơ khác ở phía trên.'
                : 'Chưa có hồ sơ học. Các đăng ký mới nằm trong mục Hồ sơ đăng ký.'}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  );
}
