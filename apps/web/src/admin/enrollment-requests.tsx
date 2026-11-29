import { useState } from 'react';
import { Link } from 'react-router';
import { collectPages, request, useAction, useLoad } from '../api';
import type { Input, Output } from '../api';
import { fullDay, timeLabel } from '../dates';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Heading, LoadState, Notice } from '../ui';

const queue = '/admin/enrollment-requests';
type Request = Output<'/api/v1/admin/enrollment-requests'>['items'][number];
type Review = Input<'/api/v1/admin/enrollment-requests/{id}', 'patch'>;
type Metrics = Output<'/api/v1/admin/enrollment-requests/metrics'>;

function ReviewCard({ row, onReviewed }: { row: Request; onReviewed: (notice: string) => void }) {
  const [returning, setReturning] = useState(false);
  const [reason, setReason] = useState('');
  const action = useAction();

  function review(body: Review) {
    return action.run(async () => {
      await action.send(queue + '/' + row.id, { method: 'PATCH', body }, true);
      onReviewed(
        body.action === 'approve'
          ? 'Đã duyệt ghi danh và tạo hồ sơ học.'
          : 'Đã gửi yêu cầu chọn lại.',
      );
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{row.student_name}</CardTitle>
        <p className="text-sm text-muted-foreground">
          {fullDay(row.created_at)} · {timeLabel(row.created_at)}
        </p>
      </CardHeader>
      <CardContent className="grid gap-4">
        <dl className="grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-muted-foreground">Gói học</dt>
            <dd>{row.course_name}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">Giáo viên học viên đã chọn</dt>
            <dd>{row.mentor_name}</dd>
          </div>
        </dl>
        {action.error && <Notice error>{action.error}</Notice>}
        {returning ? (
          <form
            className="grid gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (reason.trim())
                void review({
                  action: 'needs_change',
                  version: row.version,
                  reason: reason.trim(),
                });
            }}
          >
            <label className="grid gap-1">
              Lý do gửi cho học viên
              <textarea
                className="w-full rounded-md border bg-background p-2"
                rows={3}
                value={reason}
                disabled={action.busy}
                maxLength={1000}
                required
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={action.busy || !reason.trim()}>
                Gửi yêu cầu chọn lại
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={action.busy}
                onClick={() => setReturning(false)}
              >
                Hủy
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={action.busy}
              onClick={() => void review({ action: 'approve', version: row.version })}
            >
              {action.busy ? 'Đang xử lý…' : 'Duyệt ghi danh'}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={action.busy}
              onClick={() => setReturning(true)}
            >
              Yêu cầu chọn lại
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function fraction(part: number, total: number) {
  return total ? `${part}/${total} (${Math.round((part / total) * 100)}%)` : 'Chưa có dữ liệu';
}

export function EnrollmentRequestsAdmin() {
  const [notice, setNotice] = useState('');
  const rows = useLoad(queue, (signal) => collectPages<Request>(queue, {}, signal));
  const metrics = useLoad(queue + ':metrics', (signal) =>
    request<Metrics>(queue + '/metrics', { signal }),
  );
  function refresh() {
    rows.reload();
    metrics.reload();
  }
  const stats = metrics.result.state === 'ready' ? metrics.result.data : undefined;
  return (
    <div className="grid gap-5">
      <Heading
        title="Yêu cầu ghi danh"
        aside={
          <Button type="button" variant="outline" onClick={refresh}>
            Làm mới
          </Button>
        }
      />
      <Link to="/admin/ho-so" className="text-sm underline">
        Về hồ sơ học
      </Link>
      {notice && <Notice>{notice}</Notice>}
      {rows.result.state !== 'ready' ? (
        <LoadState
          {...(rows.result.state === 'error' && {
            message: rows.result.message,
            retry: rows.reload,
          })}
        />
      ) : rows.result.data.length ? (
        <div className="grid gap-3">
          {rows.result.data.map((row) => (
            <ReviewCard
              key={row.id + ':' + row.version}
              row={row}
              onReviewed={(message) => {
                setNotice(message);
                refresh();
              }}
            />
          ))}
        </div>
      ) : (
        <Notice>Hiện không có yêu cầu chờ duyệt.</Notice>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Ghi danh trong 30 ngày qua</CardTitle>
        </CardHeader>
        <CardContent>
          {stats ? (
            <dl className="grid gap-4 sm:grid-cols-3">
              <div>
                <dt className="text-sm text-muted-foreground">Thời gian chờ duyệt trung bình</dt>
                <dd>
                  {stats.average_approval_minutes === null
                    ? 'Chưa có dữ liệu'
                    : Math.round(stats.average_approval_minutes) + ' phút'}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">Hoàn thành buổi đầu trong 14 ngày</dt>
                <dd>{fraction(stats.completed_within_14_days, stats.mature_requests)}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">Đã thanh toán nhưng chưa đặt buổi</dt>
                <dd>{fraction(stats.paid_without_booking, stats.paid)}</dd>
              </div>
            </dl>
          ) : (
            <LoadState
              {...(metrics.result.state === 'error' && {
                message: metrics.result.message,
                retry: metrics.reload,
              })}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
