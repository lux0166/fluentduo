import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router';
import { IconArrowRight, IconReceipt, IconUser } from '@tabler/icons-react';
import { collectPages, readStudentProfile, request, useAction, useLoad } from './api';
import type { Enrollment, Input, Output, Payment } from './api';
import { copy, errorCode, errorMessage } from './copy';
import { fullDay } from './dates';
import { EnrollmentArea } from './enrollments';
import { Balance, Empty, Field, Heading, LoadState, Modal, Notice, TextLink } from './ui';
import { LearningLinks } from './learning-links';
import { AdminDashboard } from './admin-dashboard';
import type { AccountsProps } from './accounts-data';
import { EnrollmentStatusBadge, PaymentStatusBadge } from './status-badges';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input as TextInput } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';

const EnrollmentManagement = lazy(() =>
  import('./enrollment-management').then((m) => ({ default: m.EnrollmentManagement })),
);
const StudentProfile = lazy(() =>
  import('./student-profile').then((m) => ({ default: m.StudentProfile })),
);
const AdmissionsAdmin = lazy(() =>
  import('./admissions-admin').then((m) => ({ default: m.AdmissionsAdmin })),
);
const Courses = lazy(() => import('./courses').then((m) => ({ default: m.Courses })));
const EnrollmentSetup = lazy(() =>
  import('./enrollment-setup').then((m) => ({ default: m.EnrollmentSetup })),
);
const LearningProgress = lazy(() =>
  import('./learning-progress').then((m) => ({ default: m.LearningProgress })),
);
const LearningHistory = lazy(() =>
  import('./learning-history').then((m) => ({ default: m.LearningHistory })),
);
const AccountsEntry = lazy(() =>
  import('./accounts-entry').then((m) => ({ default: m.AccountsEntry })),
);
const AdminAudit = lazy(() => import('./admin-audit').then((m) => ({ default: m.AdminAudit })));
const AdminAcademics = lazy(() =>
  import('./admin-academics').then((m) => ({ default: m.AdminAcademics })),
);
const AdminAssignmentDetail = lazy(() =>
  import('./admin-academics').then((m) => ({ default: m.AdminAssignmentDetail })),
);
const AdminAiJobs = lazy(() => import('./admin-ai-jobs').then((m) => ({ default: m.AdminAiJobs })));
const AdminAiJobDetail = lazy(() =>
  import('./admin-ai-jobs').then((m) => ({ default: m.AdminAiJobDetail })),
);
const AdminAiConsent = lazy(() =>
  import('./ai-consent').then((m) => ({ default: m.AdminAiConsent })),
);
const RubricDirectory = lazy(() =>
  import('./rubric-directory').then((m) => ({ default: m.RubricDirectory })),
);
const AdminSchedule = lazy(() =>
  import('./admin-schedule').then((m) => ({ default: m.AdminSchedule })),
);
const AdminScheduleBooking = lazy(() =>
  import('./admin-schedule').then((m) => ({ default: m.AdminScheduleBooking })),
);
const AdminAvailability = lazy(() =>
  import('./admin-schedule').then((m) => ({ default: m.AdminAvailability })),
);
const AdminLesson = lazy(() =>
  import('./admin-schedule').then((m) => ({ default: m.AdminLesson })),
);
const WebhookInboxPanel = lazy(() =>
  import('./billing-inbox').then((m) => ({ default: m.WebhookInboxPanel })),
);
const PaymentOrdersPanel = lazy(() =>
  import('./billing-orders').then((m) => ({ default: m.PaymentOrdersPanel })),
);
const CreditLedger = lazy(() =>
  import('./credit-ledger').then((m) => ({ default: m.CreditLedger })),
);
const AdminBillingQueue = lazy(() =>
  import('./billing-records').then((m) => ({ default: m.AdminBillingQueue })),
);
const RefundsPanel = lazy(() =>
  import('./billing-refunds').then((m) => ({ default: m.RefundsPanel })),
);

const formatMoney = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });

function AdminFile({
  enrollment,
  updated,
}: {
  enrollment: Enrollment;
  updated: (row: Enrollment) => void;
}) {
  const { result, reload } = useLoad(enrollment.id + ':' + enrollment.version, async (signal) => {
    const [student, teachers, credits] = await Promise.all([
      readStudentProfile(enrollment.student_id, signal),
      collectPages<Output<'/api/v1/users'>['items'][number]>('/users', { role: 'teacher' }, signal),
      request<Output<'/api/v1/enrollments/{id}/credit-ledger'>>(
        '/enrollments/' + enrollment.id + '/credit-ledger?limit=1',
        { signal },
      ),
    ]);
    return {
      student,
      teacher: teachers.find(({ id }) => id === enrollment.mentor_id),
      credits: credits.totals,
      detailedCredits: credits.detailed_totals,
    };
  });
  return (
    <div className="flex flex-col gap-5">
      <LearningLinks role="admin" enrollment={enrollment} />
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(18rem,0.8fr)]">
          <Card>
            <CardContent className="flex flex-col gap-5 p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span
                    className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-foreground"
                    aria-hidden="true"
                  >
                    <IconUser size={19} />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold tracking-tight text-foreground">
                      {result.data.student.display_name}
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      {enrollment.course_title_snapshot}
                    </p>
                  </div>
                </div>
                <EnrollmentStatusBadge status={enrollment.status} />
              </div>

              <dl className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
                <div className="flex flex-col gap-0.5">
                  <dt className="text-xs font-medium text-muted-foreground">Khóa học</dt>
                  <dd className="text-sm font-medium text-foreground">
                    {enrollment.course_title_snapshot}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5">
                  <dt className="text-xs font-medium text-muted-foreground">Giáo viên phụ trách</dt>
                  <dd className="text-sm font-medium text-foreground">
                    {result.data.teacher?.display_name ?? 'Chưa có thông tin'}
                  </dd>
                </div>
                {enrollment.agreed_price_vnd !== undefined && (
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-xs font-medium text-muted-foreground">
                      Học phí thỏa thuận
                    </dt>
                    <dd className="text-sm font-semibold tabular-nums text-foreground">
                      {formatMoney.format(enrollment.agreed_price_vnd)}
                    </dd>
                  </div>
                )}
              </dl>

              <div className="border-t border-border pt-3">
                <TextLink to={'/admin/thanh-toan?ho-so=' + enrollment.id}>Xem thanh toán</TextLink>
              </div>
            </CardContent>
          </Card>
          <Balance credits={result.data.credits} detailed={result.data.detailedCredits} />
        </div>
      )}
      <AdminAiConsent key={enrollment.id} enrollment={enrollment} />
      <EnrollmentManagement enrollment={enrollment} updated={updated} />
      <StudentProfile key={enrollment.student_id} studentId={enrollment.student_id} />
    </div>
  );
}

function PaymentForm({
  enrollment,
  studentName,
  close,
  saved,
}: {
  enrollment: Enrollment;
  studentName: string;
  close: () => void;
  saved: () => void;
}) {
  const action = useAction();
  const [referenceError, setReferenceError] = useState('');
  return (
    <Modal title="Ghi nhận thanh toán" close={close} busy={action.busy}>
      <div className="rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-sm">
        <p className="font-medium text-foreground">
          <strong>{studentName}</strong> · {enrollment.course_title_snapshot}
        </p>
        <p className="mt-0.5 font-mono text-xs text-muted-foreground">Mã hồ sơ {enrollment.id}</p>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Nhập thông tin giao dịch đã nhận. Số buổi chỉ được cộng sau khi xác nhận.
      </p>
      <form
        className="flex flex-col gap-4 mt-4"
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const reference = String(fields.get('reference')).trim();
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
              saved();
            },
            (caught) => {
              if (errorCode(caught) === 'PAYMENT_REFERENCE_EXISTS') {
                setReferenceError(errorMessage(caught));
                return '';
              }
              return errorMessage(caught);
            },
          );
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="payment-amount" label="Số tiền (VND)">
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
          <Field id="payment-credits" label="Số buổi">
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
        <Field id="payment-method" label="Phương thức">
          <NativeSelect id="payment-method" name="method">
            <option value="cash">Tiền mặt</option>
            <option value="bank_transfer">Chuyển khoản</option>
          </NativeSelect>
        </Field>
        <Field id="payment-reference" label="Mã tham chiếu" error={referenceError}>
          <TextInput
            id="payment-reference"
            name="reference"
            maxLength={200}
            required
            onChange={() => setReferenceError('')}
          />
        </Field>
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="outline" type="button" onClick={close} disabled={action.busy}>
            Quay lại
          </Button>
          <Button type="submit" disabled={action.busy}>
            {action.busy ? 'Đang ghi nhận…' : 'Ghi nhận thanh toán'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function Payments({ enrollment }: { enrollment: Enrollment }) {
  const { hash, key } = useLocation();
  const scrolledTo = useRef('');
  const [record, setRecord] = useState(false);
  const [target, setTarget] = useState<{ payment: Payment; kind: 'confirm' | 'void' }>();
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [conflict, setConflict] = useState('');
  const [inboxSync, setInboxSync] = useState(0);
  const [orderSync, setOrderSync] = useState(0);
  const [refundSync, setRefundSync] = useState(0);
  const action = useAction();
  const voiding = target?.kind === 'void';
  const actionTitle = voiding ? 'Hủy giao dịch' : 'Xác nhận thanh toán';

  function openAction(payment: Payment, kind: 'confirm' | 'void') {
    setReason('');
    setMessage('');
    setConflict('');
    action.clearError();
    setTarget({ payment, kind });
  }
  const { result, reload } = useLoad(enrollment.id, async (signal) => {
    const [payments, credits, student] = await Promise.all([
      collectPages<Payment>('/payment-records', { enrollment_id: enrollment.id }, signal),
      request<Output<'/api/v1/enrollments/{id}/credit-ledger'>>(
        '/enrollments/' + enrollment.id + '/credit-ledger?limit=1',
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
  useEffect(() => {
    if (
      result.state !== 'ready' ||
      scrolledTo.current === key ||
      !['#giao-dich', '#hoan-tien'].includes(hash)
    )
      return;
    scrolledTo.current = key;
    document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'center' });
  }, [hash, key, result.state]);
  const studentName =
    enrollment.student_display_name ??
    (result.state === 'ready' ? result.data.student.display_name : '');
  return (
    <div className="flex flex-col gap-5">
      <Heading
        title="Thanh toán"
        hint="Ghi nhận giao dịch và theo dõi số buổi của học viên."
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <TextLink to="/admin/thanh-toan/cho-xu-ly">Học phí cần xử lý</TextLink>
            {(enrollment.can_record_payment ?? enrollment.status !== 'closed') && (
              <Button type="button" onClick={() => setRecord(true)} disabled={!studentName}>
                <span>Ghi nhận thanh toán</span>
                <IconArrowRight data-icon="inline-end" aria-hidden="true" />
              </Button>
            )}
          </div>
        }
      />
      {message && <Notice>{message}</Notice>}
      {conflict && <Notice error>{conflict}</Notice>}
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(18rem,0.75fr)]">
          <Card id="giao-dich">
            <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold tracking-tight text-foreground">
                    Giao dịch
                  </h2>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {result.data.student.display_name} · {enrollment.course_title_snapshot}
                  </p>
                </div>
                <span
                  className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-foreground"
                  aria-hidden="true"
                >
                  <IconUser size={18} />
                </span>
              </div>
              {result.data.payments.length ? (
                <div className="divide-y divide-border border-t border-border">
                  {result.data.payments.map((payment) => (
                    <div
                      className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                      key={payment.id}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span
                          className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/60 text-foreground"
                          aria-hidden="true"
                        >
                          <IconReceipt size={18} />
                        </span>
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <strong className="block text-sm font-semibold tabular-nums text-foreground">
                            {formatMoney.format(payment.amount_vnd)} · {payment.credit_units} buổi
                          </strong>
                          <span className="block text-xs text-muted-foreground">
                            {payment.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'} ·{' '}
                            {fullDay(payment.created_at)}
                          </span>
                          <span className="block truncate font-mono text-xs text-muted-foreground">
                            {payment.reference}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <PaymentStatusBadge status={payment.status} />
                        {payment.can_confirm && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openAction(payment, 'confirm')}
                          >
                            Xác nhận thanh toán
                          </Button>
                        )}
                        {payment.can_void && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openAction(payment, 'void')}
                          >
                            Hủy giao dịch
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty>Chưa có giao dịch cho hồ sơ này.</Empty>
              )}
            </CardContent>
          </Card>
          <Balance credits={result.data.credits} detailed={result.data.detailedCredits} />
        </div>
      )}
      <WebhookInboxPanel
        key={enrollment.id + ':' + inboxSync}
        enrollment={enrollment}
        onChanged={() => {
          reload();
          setRefundSync((n) => n + 1);
          setOrderSync((n) => n + 1);
        }}
      />
      <div id="hoan-tien">
        <RefundsPanel
          key={enrollment.id + ':' + refundSync}
          enrollment={enrollment}
          role="admin"
          onChanged={() => {
            reload();
            setInboxSync((n) => n + 1);
          }}
        />
      </div>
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
      <CreditLedger enrollmentId={enrollment.id} role="admin" revision={refundSync + inboxSync} />
      {record && studentName && (
        <PaymentForm
          enrollment={enrollment}
          studentName={studentName}
          close={() => setRecord(false)}
          saved={() => {
            setRecord(false);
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
          <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-sm">
            <p className="font-medium tabular-nums text-foreground">
              <strong>{target.payment.reference}</strong> ·{' '}
              {formatMoney.format(target.payment.amount_vnd)} · {target.payment.credit_units} buổi
            </p>
            <p className="text-muted-foreground">
              <strong>{studentName}</strong> · {enrollment.course_title_snapshot}
            </p>
            <p className="font-mono text-xs text-muted-foreground">Mã hồ sơ {enrollment.id}</p>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            {voiding
              ? 'Giao dịch sẽ chuyển sang Đã hủy. Số buổi của học viên giữ nguyên.'
              : 'Xác nhận sẽ cộng số buổi này vào hồ sơ học viên.'}
          </p>
          <form
            className="flex flex-col gap-4 mt-4"
            onSubmit={(event) => {
              event.preventDefault();
              void action.run(
                async () => {
                  const body: Input<'/api/v1/payment-records/{id}/confirmations'> = {
                    version: target.payment.version,
                    reason: reason.trim(),
                  };
                  await action.send(
                    '/payment-records/' +
                      target.payment.id +
                      (voiding ? '/voids' : '/confirmations'),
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
            <Field id="payment-action-reason" label={voiding ? 'Lý do hủy' : 'Lý do xác nhận'}>
              <Textarea
                id="payment-action-reason"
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

function AdminFiles() {
  const { state, search } = useLocation();
  return (
    <div className="flex flex-col gap-5">
      <Heading
        title="Hồ sơ học"
        hint="Xem thông tin học viên, khóa học và số buổi."
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline">
              <Link to="/admin/chat-luong">Chất lượng giảng dạy</Link>
            </Button>
            <Button asChild>
              <Link to="/admin/ho-so-moi">
                <span>Tạo hồ sơ học</span>
                <IconArrowRight data-icon="inline-end" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        }
      />
      {state?.createdEnrollmentId &&
        state.createdEnrollmentId === new URLSearchParams(search).get('ho-so') && (
          <Notice>
            Đã tạo hồ sơ học. Hãy ghi nhận và xác nhận thanh toán để cấp số buổi cho học viên.
          </Notice>
        )}
      <EnrollmentArea scope="admin:files">
        {(enrollment, updated) => <AdminFile enrollment={enrollment} updated={updated} />}
      </EnrollmentArea>
    </div>
  );
}

function AdminIndex() {
  const { search } = useLocation();
  return new URLSearchParams(search).has('ho-so') ? <AdminFiles /> : <AdminDashboard />;
}

export function AdminArea(props: AccountsProps) {
  return (
    <Suspense fallback={<LoadState />}>
      <Routes>
        <Route path="tai-khoan" element={<AccountsEntry {...props} />} />
        <Route path="kiem-toan" element={<AdminAudit />} />
        <Route
          path="danh-gia"
          element={<AdminAcademics key="assessments" view="assessments" actor={props.actor} />}
        />
        <Route
          path="lo-trinh"
          element={<AdminAcademics key="plans" view="plans" actor={props.actor} />}
        />
        <Route
          path="bai-tap"
          element={<AdminAcademics key="assignments" view="assignments" actor={props.actor} />}
        />
        <Route path="bai-tap/:id" element={<AdminAssignmentDetail />} />
        <Route path="thang-danh-gia" element={<RubricDirectory role="admin" />} />
        <Route path="tac-vu-ai" element={<AdminAiJobs />} />
        <Route path="tac-vu-ai/:id" element={<AdminAiJobDetail />} />
        <Route path="lich-hoc" element={<AdminSchedule />} />
        <Route path="lich-hoc/dat" element={<AdminScheduleBooking />} />
        <Route path="gio-ranh" element={<AdminAvailability />} />
        <Route path="buoi-hoc/:id" element={<AdminLesson actor={props.actor} />} />
        <Route
          path="lich-su"
          element={
            <EnrollmentArea
              scope="admin:history"
              heading={{
                title: 'Nhật ký thay đổi',
                hint: 'Theo dõi lịch sử lộ trình, đánh giá và bài tập.',
              }}
              resetParamsOnEnrollmentChange={['tu', 'den', 'nhom', 'sau', 'loai', 'noi-dung']}
            >
              {(enrollment) => <LearningHistory enrollment={enrollment} role="admin" />}
            </EnrollmentArea>
          }
        />
        <Route
          path="tien-bo"
          element={
            <EnrollmentArea
              scope="admin:progress"
              heading={{
                title: 'Tiến bộ học tập',
                hint: 'Theo dõi kết quả đánh giá và thay đổi qua từng giai đoạn.',
              }}
            >
              {(enrollment) => <LearningProgress enrollment={enrollment} role="admin" />}
            </EnrollmentArea>
          }
        />
        <Route path="dang-ky" element={<AdmissionsAdmin />} />
        <Route path="khoa-hoc" element={<Courses />} />
        <Route path="ho-so-moi" element={<EnrollmentSetup />} />
        <Route path="ho-so" element={<AdminFiles />} />
        <Route index element={<AdminIndex />} />
        <Route
          path="thanh-toan/doi-soat"
          element={
            <div className="flex flex-col gap-5">
              <Heading
                title="Đối soát chuyển khoản"
                hint="Kiểm tra giao dịch chuyển khoản cần rà soát."
                aside={
                  <TextLink direction="back" to="/admin">
                    Về tổng quan
                  </TextLink>
                }
              />
              <WebhookInboxPanel />
            </div>
          }
        />
        <Route path="thanh-toan/cho-xu-ly" element={<AdminBillingQueue />} />
        <Route
          path="thanh-toan"
          element={
            <EnrollmentArea
              scope="admin:payments"
              heading={{
                title: 'Thanh toán',
                hint: 'Ghi nhận giao dịch và theo dõi số buổi của học viên.',
              }}
            >
              {(enrollment) => <Payments enrollment={enrollment} />}
            </EnrollmentArea>
          }
        />
        <Route
          path="*"
          element={
            <Empty action={<TextLink to="/admin">Về trang chính</TextLink>}>
              Không tìm thấy trang này.
            </Empty>
          }
        />
      </Routes>
    </Suspense>
  );
}
