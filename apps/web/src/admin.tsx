import { useEffect, useRef, useState } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router';
import { IconArrowRight, IconReceipt, IconUser } from '@tabler/icons-react';
import { collectPages, readStudentProfile, request, useAction, useLoad } from './api';
import type { Enrollment, Input, Output, Payment } from './api';
import { copy, errorCode, errorMessage } from './copy';
import { fullDay } from './dates';
import { EnrollmentArea } from './enrollments';
import { EnrollmentManagement } from './enrollment-management';
import { StudentProfile } from './student-profile';
import { Balance, Empty, Field, Heading, LoadState, Modal, Notice, TextLink } from './ui';
import { AdmissionsAdmin } from './admissions-admin';
import { Courses } from './courses';
import { EnrollmentSetup } from './enrollment-setup';
import { LearningProgress } from './learning-progress';
import { LearningLinks } from './learning-links';
import { LearningHistory } from './learning-history';
import { AccountsEntry } from './accounts-entry';
import { AdminDashboard } from './admin-dashboard';
import { AdminAudit } from './admin-audit';
import { AdminAcademics, AdminAssignmentDetail } from './admin-academics';
import { AdminAiJobDetail, AdminAiJobs } from './admin-ai-jobs';
import { AdminAiConsent } from './ai-consent';
import { RubricDirectory } from './rubric-directory';
import {
  AdminAvailability,
  AdminLesson,
  AdminSchedule,
  AdminScheduleBooking,
} from './admin-schedule';
import type { AccountsProps } from './accounts-data';
import { WebhookInboxPanel } from './billing-inbox';
import { PaymentOrdersPanel } from './billing-orders';
import { CreditLedger } from './credit-ledger';
import { AdminBillingQueue } from './billing-records';
import { RefundsPanel } from './billing-refunds';

const formatMoney = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
const paymentStatus: Record<Payment['status'], string> = {
  pending: 'Chờ xác nhận',
  confirmed: 'Đã xác nhận',
  voided: 'Đã hủy',
};
const enrollmentStatus: Record<Enrollment['status'], string> = {
  active: 'Đang học',
  paused: 'Tạm dừng',
  closed: 'Đã kết thúc',
};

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
    <>
      <LearningLinks role="admin" enrollment={enrollment} />
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <div className="hero-grid">
          <section className="panel">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Hồ sơ học</p>
                <h2>{result.data.student.display_name}</h2>
              </div>
              <span className={'pill ' + (enrollment.status === 'active' ? 'positive' : '')}>
                {enrollmentStatus[enrollment.status]}
              </span>
            </div>
            <dl className="detail-list">
              <div>
                <dt>Khóa học</dt>
                <dd>{enrollment.course_title_snapshot}</dd>
              </div>
              <div>
                <dt>Giáo viên phụ trách</dt>
                <dd>{result.data.teacher?.display_name ?? 'Chưa có thông tin'}</dd>
              </div>
              {enrollment.agreed_price_vnd !== undefined && (
                <div>
                  <dt>Học phí thỏa thuận</dt>
                  <dd>{formatMoney.format(enrollment.agreed_price_vnd)}</dd>
                </div>
              )}
            </dl>
            <TextLink to={'/admin/thanh-toan?ho-so=' + enrollment.id}>Xem thanh toán</TextLink>
          </section>
          <Balance credits={result.data.credits} detailed={result.data.detailedCredits} />
        </div>
      )}
      <AdminAiConsent key={enrollment.id} enrollment={enrollment} />
      <EnrollmentManagement enrollment={enrollment} updated={updated} />
      <StudentProfile key={enrollment.student_id} studentId={enrollment.student_id} />
    </>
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
      <p>
        <strong>{studentName}</strong> · {enrollment.course_title_snapshot}
        <br />
        Mã hồ sơ {enrollment.id}
      </p>
      <p className="muted">
        Nhập thông tin giao dịch đã nhận. Số buổi chỉ được cộng sau khi xác nhận.
      </p>
      <form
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
        <div className="form-grid">
          <Field id="payment-amount" label="Số tiền (VND)">
            <input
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
            <input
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
          <select id="payment-method" name="method">
            <option value="cash">Tiền mặt</option>
            <option value="bank_transfer">Chuyển khoản</option>
          </select>
        </Field>
        <Field id="payment-reference" label="Mã tham chiếu" error={referenceError}>
          <input
            id="payment-reference"
            name="reference"
            maxLength={200}
            required
            onChange={() => setReferenceError('')}
          />
        </Field>
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="form-actions">
          <button className="button secondary" type="button" onClick={close} disabled={action.busy}>
            Quay lại
          </button>
          <button className="button primary" disabled={action.busy}>
            {action.busy ? 'Đang ghi nhận…' : 'Ghi nhận thanh toán'}
          </button>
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
    <>
      <Heading
        title="Thanh toán"
        description="Ghi nhận giao dịch và theo dõi số buổi của học viên."
        aside={
          <div className="form-actions">
            <TextLink to="/admin/thanh-toan/cho-xu-ly">Học phí cần xử lý</TextLink>
            {(enrollment.can_record_payment ?? enrollment.status !== 'closed') && (
              <button
                className="button primary"
                onClick={() => setRecord(true)}
                disabled={!studentName}
              >
                Ghi nhận thanh toán
                <IconArrowRight size={18} aria-hidden="true" />
              </button>
            )}
          </div>
        }
      />
      {message && <Notice>{message}</Notice>}
      {conflict && <Notice error>{conflict}</Notice>}
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <div className="hero-grid payments-grid">
          <section className="panel" id="giao-dich">
            <div className="panel-heading">
              <div>
                <h2>Giao dịch</h2>
                <p>
                  {result.data.student.display_name} · {enrollment.course_title_snapshot}
                </p>
              </div>
              <span className="tile-icon">
                <IconUser size={21} aria-hidden="true" />
              </span>
            </div>
            {result.data.payments.length ? (
              result.data.payments.map((payment) => (
                <div className="list-row payment-row" key={payment.id}>
                  <span className="tile-icon">
                    <IconReceipt size={21} aria-hidden="true" />
                  </span>
                  <div className="row-copy">
                    <strong>
                      {formatMoney.format(payment.amount_vnd)} · {payment.credit_units} buổi
                    </strong>
                    <span>
                      {payment.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'} ·{' '}
                      {fullDay(payment.created_at)}
                    </span>
                    <span>{payment.reference}</span>
                  </div>
                  <span
                    className={
                      'pill ' +
                      (payment.status === 'confirmed'
                        ? 'positive'
                        : payment.status === 'pending'
                          ? 'pending'
                          : '')
                    }
                  >
                    {paymentStatus[payment.status]}
                  </span>
                  {(payment.can_confirm || payment.can_void) && (
                    <div className="form-actions payment-actions">
                      {payment.can_confirm && (
                        <button
                          className="button secondary"
                          onClick={() => openAction(payment, 'confirm')}
                        >
                          Xác nhận thanh toán
                        </button>
                      )}
                      {payment.can_void && (
                        <button
                          className="button secondary"
                          onClick={() => openAction(payment, 'void')}
                        >
                          Hủy giao dịch
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))
            ) : (
              <Empty>Chưa có giao dịch cho hồ sơ này.</Empty>
            )}
          </section>
          <Balance credits={result.data.credits} detailed={result.data.detailedCredits} />
        </div>
      )}
      <div className="section-gap">
        <WebhookInboxPanel
          key={enrollment.id + ':' + inboxSync}
          enrollment={enrollment}
          onChanged={() => {
            reload();
            setRefundSync((n) => n + 1);
            setOrderSync((n) => n + 1);
          }}
        />
      </div>
      <div className="section-gap" id="hoan-tien">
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
      <div className="section-gap">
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
          <p>
            <strong>{target.payment.reference}</strong> ·{' '}
            {formatMoney.format(target.payment.amount_vnd)} · {target.payment.credit_units} buổi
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
              <textarea
                id="payment-action-reason"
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
                onClick={() => setTarget(undefined)}
                disabled={action.busy}
              >
                Quay lại
              </button>
              <button
                className={'button ' + (voiding ? 'destructive' : 'primary')}
                disabled={action.busy || !reason.trim()}
              >
                {action.busy
                  ? voiding
                    ? 'Đang hủy…'
                    : 'Đang xác nhận…'
                  : voiding
                    ? 'Xác nhận hủy giao dịch'
                    : actionTitle}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

function AdminFiles() {
  const { state, search } = useLocation();
  return (
    <>
      <Heading
        title="Hồ sơ học"
        description="Xem thông tin học viên, khóa học và số buổi."
        aside={
          <div className="form-actions">
            <Link className="button secondary" to="/admin/chat-luong">
              Chất lượng giảng dạy
            </Link>
            <Link className="button primary" to="/admin/ho-so-moi">
              Tạo hồ sơ học
              <IconArrowRight size={18} aria-hidden="true" />
            </Link>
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
    </>
  );
}

function AdminIndex() {
  const { search } = useLocation();
  return new URLSearchParams(search).has('ho-so') ? <AdminFiles /> : <AdminDashboard />;
}

export function AdminArea(props: AccountsProps) {
  return (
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
              description: 'Theo dõi lịch sử lộ trình, đánh giá và bài tập.',
            }}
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
              description: 'Theo dõi kết quả đánh giá và thay đổi qua từng giai đoạn.',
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
          <>
            <Heading
              title="Đối soát chuyển khoản"
              description="Kiểm tra giao dịch chuyển khoản cần rà soát."
              aside={<TextLink to="/admin">Về tổng quan</TextLink>}
            />
            <WebhookInboxPanel />
          </>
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
              description: 'Ghi nhận giao dịch và theo dõi số buổi của học viên.',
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
  );
}
