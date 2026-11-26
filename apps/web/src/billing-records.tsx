import { Link, useSearchParams } from 'react-router';
import { listPath, request, useLoad } from './api';
import type { Output, Payment } from './api';
import { formatVnd } from './billing-types';
import { usePageCursor } from './cursor-history';
import { calendarDate, timeLabel } from './dates';
import { Empty, Heading, LoadState, PageControls, TextLink } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';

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

type QueueKey = keyof typeof workQueues;
type PaymentsPage = Output<'/api/v1/payment-records'>;
type RefundsPage = Output<'/api/v1/refund-requests'>;

function parseQueue(value: string | null): QueueKey {
  if (value && value in workQueues) {
    return value as QueueKey;
  }
  return 'payments';
}

export function AdminBillingQueue() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queue = parseQueue(searchParams.get('hang-doi'));
  const pages = usePageCursor();
  const { result, reload } = useLoad<PaymentsPage | RefundsPage>(
    `${queue}:${pages.cursor ?? ''}`,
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
  const next = result.state === 'ready' ? result.data.next_cursor : null;
  return (
    <div className="flex flex-col gap-5">
      <Heading
        title="Học phí cần xử lý"
        description="Xem các giao dịch và yêu cầu hoàn tiền trên toàn trung tâm."
        aside={<TextLink to="/admin/thanh-toan">Thanh toán theo hồ sơ</TextLink>}
      />
      <Card className="gap-4 py-4 shadow-none" aria-label="Hàng đợi xử lý học phí">
        <CardHeader className="flex flex-col gap-3 px-4 pb-0 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="text-base font-semibold">{workQueues[queue]}</CardTitle>
          </div>
          <div className="flex flex-col gap-1.5 sm:w-64">
            <Label htmlFor="billing-work-queue" className="text-xs text-muted-foreground">
              Hàng đợi
            </Label>
            <select
              id="billing-work-queue"
              value={queue}
              onChange={(event) => {
                const nextQueue = parseQueue(event.target.value);
                pages.reset();
                setSearchParams(nextQueue === 'payments' ? {} : { 'hang-doi': nextQueue });
              }}
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {Object.entries(workQueues).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-2.5 px-4">
          {result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: reload })}
            />
          ) : result.data.items.length ? (
            result.data.items.map((row) => {
              const name =
                ('student_display_name' in row && typeof row.student_display_name === 'string'
                  ? row.student_display_name
                  : undefined) ?? 'Hồ sơ ' + row.enrollment_id.slice(-8);
              return (
                <div
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/50 p-3"
                  key={row.id}
                >
                  <div className="min-w-0 space-y-0.5 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="font-semibold">{name}</strong>
                      <Badge variant="outline" className="text-[11px]">
                        {workQueues[queue]}
                      </Badge>
                    </div>
                    <div className="text-xs text-muted-foreground tabular-nums">
                      {formatVnd(row.amount_vnd)} · {calendarDate(row.created_at)} ·{' '}
                      {timeLabel(row.created_at)}
                    </div>
                    {'reference' in row && row.reference && (
                      <div className="font-mono text-xs text-muted-foreground">{row.reference}</div>
                    )}
                  </div>
                  <Button asChild variant="outline" size="sm">
                    <Link
                      to={
                        '/admin/thanh-toan?ho-so=' +
                        row.enrollment_id +
                        (queue === 'payments' ? '#giao-dich' : '#hoan-tien')
                      }
                    >
                      Mở hồ sơ để xử lý
                    </Link>
                  </Button>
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
        </CardContent>
      </Card>
    </div>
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
