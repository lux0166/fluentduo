import { IconArrowLeft } from '@tabler/icons-react';
import { Link, useSearchParams } from 'react-router';
import { listPath, request, useLoad } from './api';
import type { Output, Payment } from './api';
import { formatVnd, paymentMethodLabel } from './billing-types';
import { usePageCursor } from './cursor-history';
import { calendarDate, timeLabel } from './dates';
import { Empty, LoadState, PageControls } from './ui';
import { AdminSelect } from '@/admin/admin-select';
import { AdminFinanceSubnav } from '@/admin/admin-subnav';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/admin/ui/card';
import { Empty as ShadcnEmpty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/admin/ui/empty';
import { Label } from '@/admin/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/ui/table';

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

const queueBadgeVariant: Record<QueueKey, 'warning' | 'info' | 'danger'> = {
  payments: 'warning',
  pending: 'warning',
  approved: 'info',
  reconciliation_required: 'danger',
};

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
  const items = result.state === 'ready' ? result.data.items : [];

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <AdminFinanceSubnav active="queue" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Học phí cần xử lý</h1>
          <p className="text-sm text-muted-foreground">
            Giao dịch và hoàn tiền chờ xử lý toàn trung tâm.
          </p>
        </div>
        <Button asChild variant="outline" size="sm" className="self-start sm:self-auto">
          <Link to="/admin/thanh-toan">
            <IconArrowLeft data-icon="inline-start" />
            Thanh toán theo hồ sơ
          </Link>
        </Button>
      </div>

      <Card className="gap-0 py-0" aria-label="Hàng đợi xử lý học phí">
        <CardHeader className="flex flex-col gap-3 border-b px-4 py-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-col gap-0.5">
            <CardTitle className="text-base font-semibold">{workQueues[queue]}</CardTitle>
            {result.state === 'ready' && (
              <CardDescription className="tabular-nums">{items.length} hồ sơ</CardDescription>
            )}
          </div>
          <div className="flex flex-col gap-1.5 sm:w-64">
            <Label
              htmlFor="billing-work-queue"
              className="text-xs font-medium text-muted-foreground"
            >
              Hàng đợi
            </Label>
            <AdminSelect
              id="billing-work-queue"
              value={queue}
              onChange={(event) => {
                const nextQueue = parseQueue(event.target.value);
                pages.reset();
                setSearchParams(nextQueue === 'payments' ? {} : { 'hang-doi': nextQueue });
              }}
            >
              {Object.entries(workQueues).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </AdminSelect>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {result.state !== 'ready' ? (
            <div className="p-4">
              <LoadState
                {...(result.state === 'error' && { message: result.message, retry: reload })}
              />
            </div>
          ) : items.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">Học viên</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead className="text-right">Số tiền</TableHead>
                  <TableHead>Thời gian</TableHead>
                  <TableHead>Mã tham chiếu</TableHead>
                  <TableHead className="px-4 text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((row) => {
                  const name =
                    ('student_display_name' in row && typeof row.student_display_name === 'string'
                      ? row.student_display_name
                      : undefined) ?? 'Hồ sơ ' + row.enrollment_id.slice(-8);
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="px-4 font-medium text-foreground">{name}</TableCell>
                      <TableCell>
                        <Badge variant={queueBadgeVariant[queue]}>{workQueues[queue]}</Badge>
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {formatVnd(row.amount_vnd)}
                      </TableCell>
                      <TableCell className="text-muted-foreground tabular-nums">
                        {calendarDate(row.created_at)} · {timeLabel(row.created_at)}
                      </TableCell>
                      <TableCell>
                        {'reference' in row && row.reference ? (
                          <span className="font-mono text-xs text-muted-foreground">
                            {row.reference}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="px-4 text-right">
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
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : (
            <div className="p-4">
              <ShadcnEmpty className="border border-dashed py-8 md:py-8">
                <EmptyHeader>
                  <EmptyTitle className="text-base font-medium">Hàng đợi trống</EmptyTitle>
                  <EmptyDescription>Không có hồ sơ trong hàng đợi này.</EmptyDescription>
                </EmptyHeader>
              </ShadcnEmpty>
            </div>
          )}
        </CardContent>

        {(pages.previous || next) && (
          <CardFooter className="flex items-center justify-end gap-2 border-t px-4 py-3">
            <nav aria-label="Trang hàng đợi học phí" className="flex items-center gap-2">
              {pages.previous && (
                <Button type="button" variant="outline" size="sm" onClick={pages.previous}>
                  Trang trước
                </Button>
              )}
              {next && (
                <Button type="button" variant="outline" size="sm" onClick={() => pages.next(next)}>
                  Trang sau
                </Button>
              )}
            </nav>
          </CardFooter>
        )}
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
                {paymentMethodLabel(record.method)} · {calendarDate(record.created_at)}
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
