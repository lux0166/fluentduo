import { useState } from 'react';
import { collectPages, listPath, request, useLoad } from './api';
import type { Enrollment, Output, Payment } from './api';
import { formatVnd } from './billing-types';
import { usePageCursor } from './cursor-history';
import { calendarDate, timeLabel } from './dates';
import { Empty, Field, Heading, LoadState, PageControls, TextLink } from './ui';

const paymentStatus = {
  pending: 'Chờ xác nhận',
  confirmed: 'Đã xác nhận',
  voided: 'Đã hủy',
} satisfies Record<Payment['status'], string>;
const workQueues = {
  payments: 'Giao dịch chờ xác nhận',
  pending: 'Hoàn tiền chờ duyệt',
  approved: 'Hoàn tiền chờ chi trả',
  reconciliation_required: 'Hoàn tiền cần đối soát',
} as const;

type PaymentsPage = Output<'/api/v1/payment-records'>;
type RefundsPage = Output<'/api/v1/refund-requests'>;

export function AdminBillingQueue() {
  const [queue, setQueue] = useState<keyof typeof workQueues>('payments');
  const pages = usePageCursor();
  const { result, reload } = useLoad<PaymentsPage | RefundsPage>(
    queue + ':' + (pages.cursor ?? ''),
    (signal) => {
      const params = { limit: '25', cursor: pages.cursor };
      return queue === 'payments'
        ? request<PaymentsPage>(listPath('/payment-records', { ...params, status: 'pending' }), {
            signal,
          })
        : request<RefundsPage>(listPath('/refund-requests', { ...params, status: queue }), {
            signal,
          });
    },
  );
  const enrollmentNames = useLoad('billing-queue-names', async (signal) => {
    const rows = await collectPages<Enrollment>('/enrollments', {}, signal);
    return new Map(rows.map((row) => [row.id, row.student_display_name]));
  });
  const next = result.state === 'ready' ? result.data.next_cursor : null;
  return (
    <>
      <Heading
        title="Học phí cần xử lý"
        description="Xem các giao dịch và yêu cầu hoàn tiền trên toàn trung tâm."
        aside={<TextLink to="/admin/thanh-toan">Thanh toán theo hồ sơ</TextLink>}
      />
      <section className="panel" aria-label="Hàng đợi xử lý học phí">
        <Field id="billing-work-queue" label="Hàng đợi">
          <select
            id="billing-work-queue"
            value={queue}
            onChange={(event) => {
              setQueue(event.target.value as keyof typeof workQueues);
              pages.reset();
            }}
          >
            {Object.entries(workQueues).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : result.data.items.length ? (
          result.data.items.map((row) => {
            const name =
              enrollmentNames.result.state === 'ready'
                ? enrollmentNames.result.data.get(row.enrollment_id)
                : undefined;
            return (
              <div className="list-row payment-row" key={row.id}>
                <div className="row-copy">
                  <strong>{name || 'Hồ sơ ' + row.enrollment_id.slice(-8)}</strong>
                  <span>
                    {formatVnd(row.amount_vnd)} · {calendarDate(row.created_at)} ·{' '}
                    {timeLabel(row.created_at)}
                  </span>
                  {'reference' in row && <span>{row.reference}</span>}
                </div>
                <TextLink
                  to={
                    '/admin/thanh-toan?ho-so=' +
                    row.enrollment_id +
                    (queue === 'payments' ? '#giao-dich' : '#hoan-tien')
                  }
                >
                  Mở hồ sơ để xử lý
                </TextLink>
              </div>
            );
          })
        ) : (
          <Empty>Không có hồ sơ trong hàng đợi này.</Empty>
        )}
        <PageControls
          label="Trang hàng đợi học phí"
          previous={pages.previous}
          next={next ? () => pages.next(next) : undefined}
        />
      </section>
    </>
  );
}

export function StudentPaymentRecords({
  enrollmentId,
  revision,
}: {
  enrollmentId: string;
  revision: number;
}) {
  const pages = usePageCursor();
  const path = listPath('/payment-records', {
    enrollment_id: enrollmentId,
    limit: '10',
    cursor: pages.cursor,
  });
  const { result, reload } = useLoad(path + ':' + revision, (signal) =>
    request<PaymentsPage>(path, { signal }),
  );
  const next = result.state === 'ready' ? result.data.next_cursor : null;
  return (
    <section className="panel section-gap" aria-labelledby="student-payment-records">
      <div className="panel-heading">
        <div>
          <h2 id="student-payment-records">Giao dịch ghi nhận</h2>
          <p>Xem tình trạng các khoản thu do trung tâm ghi nhận.</p>
        </div>
        <button className="button secondary" type="button" onClick={reload}>
          Làm mới giao dịch
        </button>
      </div>
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : result.data.items.length ? (
        result.data.items.map((record) => (
          <div className="list-row payment-row" key={record.id}>
            <div className="row-copy">
              <strong>
                {formatVnd(record.amount_vnd)} · {record.credit_units} buổi
              </strong>
              <span>
                {record.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'} ·{' '}
                {calendarDate(record.created_at)}
              </span>
              <span>{record.reference}</span>
            </div>
            <span
              className={
                'pill ' +
                (record.status === 'confirmed'
                  ? 'positive'
                  : record.status === 'pending'
                    ? 'pending'
                    : '')
              }
            >
              {paymentStatus[record.status]}
            </span>
          </div>
        ))
      ) : (
        <Empty>Chưa có giao dịch ghi nhận cho hồ sơ này.</Empty>
      )}
      <PageControls
        label="Trang giao dịch"
        previous={pages.previous}
        next={next ? () => pages.next(next) : undefined}
      />
    </section>
  );
}
