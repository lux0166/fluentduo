import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { IconArrowRight, IconCheck, IconPlus, IconReceipt, IconX } from '@tabler/icons-react';
import { collectPages, readStudentProfile, request, useAction, useLoad } from '../api';
import type { Enrollment, Input, Output, Payment } from '../api';
import { copy, errorCode, errorMessage } from '../copy';
import { fullDay } from '../dates';
import { WebhookInboxPanel } from '../billing-inbox';
import { PaymentOrdersPanel } from '../billing-orders';
import { RefundsPanel } from '../billing-refunds';
import { CreditLedger } from '../credit-ledger';
import { formatVnd } from '../billing-types';
import { Balance, Empty, LoadState, Modal } from '../ui';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input as TextInput } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

const PAYMENT_STATUS_LABELS: Record<Payment['status'], string> = {
  pending: 'Chờ xác nhận',
  confirmed: 'Đã xác nhận',
  voided: 'Đã hủy',
};

type PaymentTab = 'all' | 'giao-dich' | 'vietqr' | 'hoan-tien' | 'so-buoi' | 'doi-soat';

function resolveTabFromHash(hash: string): PaymentTab {
  switch (hash) {
    case '#giao-dich':
    case '#vietqr':
    case '#hoan-tien':
    case '#so-buoi':
    case '#doi-soat':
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

  useEffect(() => {
    if (!open) {
      setReferenceError('');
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
      amount_vnd: Number(fields.get('amount')),
      credit_units: Number(fields.get('credits')),
      method: fields.get('method') === 'cash' ? 'cash' : 'bank_transfer',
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
            <strong>{studentName}</strong> · {enrollment.course_title_snapshot} · Mã hồ sơ{' '}
            <span className="font-mono text-xs">{enrollment.id.slice(-8)}</span>
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="payment-amount">Số tiền (VND)</FieldLabel>
              <TextInput
                id="payment-amount"
                name="amount"
                type="number"
                min={1}
                max={Number.MAX_SAFE_INTEGER}
                step={1}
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
            <select
              id="payment-method"
              name="method"
              defaultValue="bank_transfer"
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <option value="cash">Tiền mặt</option>
              <option value="bank_transfer">Chuyển khoản</option>
            </select>
          </Field>

          <Field>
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
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Tabbed Admin Finance Hub for an enrollment's payments, VietQR orders, refunds, credit ledger, and reconciliation inbox. */
export function AdminPaymentsHub({ enrollment }: { enrollment: Enrollment }) {
  const { hash, search } = useLocation();
  const navigate = useNavigate();
  const [recordOpen, setRecordOpen] = useState(false);
  const [target, setTarget] = useState<{ payment: Payment; kind: 'confirm' | 'void' }>();
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [conflict, setConflict] = useState('');
  const [inboxSync, setInboxSync] = useState(0);
  const [orderSync, setOrderSync] = useState(0);
  const [refundSync, setRefundSync] = useState(0);
  const action = useAction();

  const activeTab = resolveTabFromHash(hash);
  const voiding = target?.kind === 'void';
  const actionTitle = voiding ? 'Hủy giao dịch' : 'Xác nhận thanh toán';

  const { result, reload } = useLoad(`admin-payments:${enrollment.id}`, async (signal) => {
    const [payments, credits, student] = await Promise.all([
      collectPages<Payment>('/payment-records', { enrollment_id: enrollment.id }, signal),
      request<Output<'/api/v1/enrollments/{id}/credit-ledger'>>(
        `/enrollments/${enrollment.id}/credit-ledger?limit=1`,
        { signal },
      ),
      readStudentProfile(enrollment.student_id, signal),
    ]);
    return {
      payments,
      credits: credits.totals,
      detailedCredits: credits.detailed_totals,
      student,
    };
  });

  const studentName =
    enrollment.student_display_name ??
    (result.state === 'ready' ? result.data.student.display_name : '');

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
    activeTab === 'all' || activeTab === section;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={activeTab} onValueChange={handleTabChange}>
          <TabsList className="h-auto flex-wrap">
            <TabsTrigger value="all">Tất cả</TabsTrigger>
            <TabsTrigger value="giao-dich">Giao dịch</TabsTrigger>
            <TabsTrigger value="doi-soat">Đối soát</TabsTrigger>
            <TabsTrigger value="hoan-tien">Hoàn tiền</TabsTrigger>
            <TabsTrigger value="vietqr">VietQR</TabsTrigger>
            <TabsTrigger value="so-buoi">Sổ buổi</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/thanh-toan/cho-xu-ly">Học phí cần xử lý</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/thanh-toan/doi-soat">Đối soát chuyển khoản</Link>
          </Button>
          {(enrollment.can_record_payment ?? enrollment.status !== 'closed') && (
            <Button
              type="button"
              size="sm"
              onClick={() => setRecordOpen(true)}
              disabled={!studentName}
              className="gap-1.5"
            >
              <IconPlus className="size-4" data-icon="inline-start" />
              <span>Ghi nhận thanh toán</span>
              <IconArrowRight className="size-3.5" data-icon="inline-end" />
            </Button>
          )}
        </div>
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

      {show('giao-dich') && (
        <div id="giao-dich">
          {result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: reload })}
            />
          ) : (
            <div className="grid gap-4 xl:grid-cols-3">
              <Card className="xl:col-span-2 gap-4 py-4 shadow-none">
                <CardHeader className="px-4 pb-0">
                  <CardTitle className="text-base font-semibold">Giao dịch</CardTitle>
                  <CardDescription className="text-xs">
                    {result.data.student.display_name} · {enrollment.course_title_snapshot}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-2.5 px-4">
                  {result.data.payments.length > 0 ? (
                    result.data.payments.map((payment) => (
                      <div
                        key={payment.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/50 p-3"
                      >
                        <div className="flex min-w-0 items-start gap-3">
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
                            <IconReceipt className="size-4" />
                          </span>
                          <div className="min-w-0 space-y-0.5 text-sm">
                            <div className="font-semibold tabular-nums">
                              {formatVnd(payment.amount_vnd)} · {payment.credit_units} buổi
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {payment.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'} ·{' '}
                              {fullDay(payment.created_at)}
                            </div>
                            <div className="truncate font-mono text-xs text-muted-foreground">
                              {payment.reference}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant={
                              payment.status === 'confirmed'
                                ? 'default'
                                : payment.status === 'pending'
                                  ? 'outline'
                                  : 'secondary'
                            }
                          >
                            {PAYMENT_STATUS_LABELS[payment.status]}
                          </Badge>

                          {payment.can_confirm && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openAction(payment, 'confirm')}
                              className="gap-1"
                            >
                              <IconCheck className="size-3.5" data-icon="inline-start" />
                              <span>Xác nhận thanh toán</span>
                            </Button>
                          )}
                          {payment.can_void && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openAction(payment, 'void')}
                              className="gap-1 text-destructive hover:text-destructive"
                            >
                              <IconX className="size-3.5" data-icon="inline-start" />
                              <span>Hủy giao dịch</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    ))
                  ) : (
                    <Empty>Chưa có giao dịch cho hồ sơ này.</Empty>
                  )}
                </CardContent>
              </Card>

              <Balance credits={result.data.credits} detailed={result.data.detailedCredits} />
            </div>
          )}
        </div>
      )}

      {show('doi-soat') && (
        <div id="doi-soat">
          <WebhookInboxPanel
            key={`${enrollment.id}:${inboxSync}`}
            enrollment={enrollment}
            onChanged={() => {
              reload();
              setRefundSync((n) => n + 1);
              setOrderSync((n) => n + 1);
            }}
          />
        </div>
      )}

      {show('hoan-tien') && (
        <div id="hoan-tien">
          <RefundsPanel
            key={`${enrollment.id}:${refundSync}`}
            enrollment={enrollment}
            role="admin"
            onChanged={() => {
              reload();
              setInboxSync((n) => n + 1);
            }}
          />
        </div>
      )}

      {show('vietqr') && (
        <div id="vietqr">
          <PaymentOrdersPanel
            enrollment={enrollment}
            role="admin"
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

      {show('so-buoi') && (
        <div id="so-buoi">
          <CreditLedger
            enrollmentId={enrollment.id}
            role="admin"
            revision={refundSync + inboxSync}
          />
        </div>
      )}

      {studentName && (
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

      {target && (
        <Modal
          title={actionTitle}
          close={() => setTarget(undefined)}
          busy={action.busy}
          initialFocusId="payment-action-reason"
        >
          <p>
            <strong>{target.payment.reference}</strong> · {formatVnd(target.payment.amount_vnd)} ·{' '}
            {target.payment.credit_units} buổi
          </p>
          <p>
            <strong>{studentName}</strong> · {enrollment.course_title_snapshot}
            <br />
            Mã hồ sơ {enrollment.id}
          </p>
          <p>
            {voiding
              ? 'Giao dịch sẽ chuyển sang Đã hủy. Số buổi của học viên giữ nguyên.'
              : 'Xác nhận sẽ cộng số buổi này vào hồ sơ học viên.'}
          </p>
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
            className="flex flex-col gap-3"
          >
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
            <div className="form-actions">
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
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
