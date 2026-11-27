import { useState } from 'react';
import { IconRefresh } from '@tabler/icons-react';
import { collectPages, listPath, request, useLoad } from './api';
import type { Enrollment, Output } from './api';
import { formatVnd } from './billing-types';
import { usePageCursor } from './cursor-history';
import { calendarDate, timeLabel } from './dates';
import { PaymentStatusBadge } from './status-badges';
import { Empty, Field, Heading, LoadState, PageControls, TextLink } from './ui';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { InfoTip } from '@/components/ui/info-tip';
import { NativeSelect } from '@/components/ui/native-select';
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
    <div className="flex flex-col gap-5">
      <Heading
        title="Học phí cần xử lý"
        hint="Xem các giao dịch và yêu cầu hoàn tiền trên toàn trung tâm."
        aside={<TextLink to="/admin/thanh-toan">Thanh toán theo hồ sơ</TextLink>}
      />
      <Card aria-label="Hàng đợi xử lý học phí">
        <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
          <div className="max-w-sm">
            <Field id="billing-work-queue" label="Hàng đợi">
              <NativeSelect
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
              </NativeSelect>
            </Field>
          </div>
          {result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: reload })}
            />
          ) : result.data.items.length ? (
            <div className="divide-y divide-border border-t border-border">
              {result.data.items.map((row) => {
                const name =
                  enrollmentNames.result.state === 'ready'
                    ? enrollmentNames.result.data.get(row.enrollment_id)
                    : undefined;
                return (
                  <div
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                    key={row.id}
                  >
                    <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                      <strong className="block text-sm font-semibold text-foreground">
                        {name || 'Hồ sơ ' + row.enrollment_id.slice(-8)}
                      </strong>
                      <span className="block text-xs tabular-nums text-muted-foreground">
                        {formatVnd(row.amount_vnd)} · {calendarDate(row.created_at)} ·{' '}
                        {timeLabel(row.created_at)}
                      </span>
                      {'reference' in row && (
                        <span className="block truncate font-mono text-xs text-muted-foreground">
                          {row.reference}
                        </span>
                      )}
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
              })}
            </div>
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
    <Card aria-labelledby="student-payment-records">
      <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <h2
              id="student-payment-records"
              className="text-base font-semibold tracking-tight text-foreground"
            >
              Giao dịch ghi nhận
            </h2>
            <InfoTip label="Thông tin giao dịch ghi nhận">
              Xem tình trạng các khoản thu do trung tâm ghi nhận.
            </InfoTip>
          </div>
          <Button variant="outline" size="sm" type="button" onClick={reload}>
            <IconRefresh data-icon="inline-start" aria-hidden="true" />
            <span>Làm mới giao dịch</span>
          </Button>
        </div>
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : result.data.items.length ? (
          <div className="divide-y divide-border border-t border-border">
            {result.data.items.map((record) => (
              <div
                className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                key={record.id}
              >
                <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                  <strong className="block text-sm font-semibold tabular-nums text-foreground">
                    {formatVnd(record.amount_vnd)} · {record.credit_units} buổi
                  </strong>
                  <span className="block text-xs text-muted-foreground">
                    {record.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'} ·{' '}
                    {calendarDate(record.created_at)}
                  </span>
                  <span className="block truncate font-mono text-xs text-muted-foreground">
                    {record.reference}
                  </span>
                </div>
                <PaymentStatusBadge status={record.status} />
              </div>
            ))}
          </div>
        ) : (
          <Empty>Chưa có giao dịch ghi nhận cho hồ sơ này.</Empty>
        )}
        <PageControls
          label="Trang giao dịch"
          previous={pages.previous}
          next={next ? () => pages.next(next) : undefined}
        />
      </CardContent>
    </Card>
  );
}
