import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { collectPages, request, useAction, useLoad } from '../api';
import type { Input, Output } from '../api';
import { calendarDate, fullDay, timeLabel } from '../dates';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { Heading, LoadState, Notice } from '../ui';

const queue = '/admin/enrollment-requests';
const changeQueue = '/admin/enrollment-change-requests';
type Request = Output<'/api/v1/admin/enrollment-requests'>['items'][number];
type Review = Input<'/api/v1/admin/enrollment-requests/{id}', 'patch'>;
type Metrics = Output<'/api/v1/admin/enrollment-requests/metrics'>;
type ChangeRequest = Output<'/api/v1/admin/enrollment-change-requests'>['items'][number];
type ChangeReview = Input<'/api/v1/admin/enrollment-change-requests/{id}/review'>;

const changeKindLabels: Record<ChangeRequest['kind'], string> = {
  change_mentor: 'Đổi giáo viên',
  pause: 'Xin bảo lưu',
  resume: 'Xin học lại',
};

const changeStatusLabels: Record<ChangeRequest['status'], string> = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  rejected: 'Từ chối',
  withdrawn: 'Đã rút',
};

const changeStatusVariants: Record<
  ChangeRequest['status'],
  'warning' | 'success' | 'destructive' | 'secondary'
> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'destructive',
  withdrawn: 'secondary',
};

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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{row.student_name}</CardTitle>
          {row.request_kind === 'trial' && <Badge variant="info">Học thử 1-1</Badge>}
          {row.request_kind === 'upgrade' && <Badge variant="outline">Nâng cấp</Badge>}
        </div>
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

function ChangeRequestReviewCard({
  row,
  onReviewed,
}: {
  row: ChangeRequest;
  onReviewed: (notice: string) => void;
}) {
  const [note, setNote] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const action = useAction();

  function submitReview(body: ChangeReview) {
    return action.run(async () => {
      await action.send(changeQueue + '/' + row.id + '/review', { method: 'POST', body }, true);
      setNote('');
      setRejecting(false);
      onReviewed(
        body.action === 'approve'
          ? 'Đã chấp thuận yêu cầu ' + changeKindLabels[row.kind].toLowerCase() + '.'
          : 'Đã từ chối yêu cầu ' + changeKindLabels[row.kind].toLowerCase() + '.',
      );
    });
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>{row.student_name}</CardTitle>
            <Badge variant="outline">{changeKindLabels[row.kind]}</Badge>
          </div>
          <Badge variant={changeStatusVariants[row.status]}>{changeStatusLabels[row.status]}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          {fullDay(row.created_at)} · {timeLabel(row.created_at)}
        </p>
      </CardHeader>
      <CardContent className="grid gap-3">
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Khóa học</dt>
            <dd className="font-medium">{row.course_title}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Giáo viên hiện tại</dt>
            <dd>{row.current_mentor_name}</dd>
          </div>
          {row.requested_mentor_name && (
            <div>
              <dt className="text-muted-foreground">Giáo viên đề xuất mới</dt>
              <dd className="font-medium">{row.requested_mentor_name}</dd>
            </div>
          )}
          {row.pause_until && (
            <div>
              <dt className="text-muted-foreground">Dự kiến học lại</dt>
              <dd className="tabular-nums">{calendarDate(row.pause_until)}</dd>
            </div>
          )}
        </dl>

        <div className="rounded-md border border-border bg-muted/30 p-3 text-sm">
          <span className="font-medium">Lý do học viên: </span>
          {row.reason}
        </div>

        {row.admin_note && (
          <div className="rounded-md border border-border bg-background p-2.5 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">Ghi chú duyệt: </span>
            {row.admin_note}
          </div>
        )}

        {action.error && <Notice error>{action.error}</Notice>}

        {row.status === 'pending' &&
          (rejecting ? (
            <form
              className="grid gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (!note.trim()) return;
                void submitReview({
                  action: 'reject',
                  version: row.version,
                  admin_note: note.trim(),
                });
              }}
            >
              <label className="grid gap-1 text-sm">
                Lý do từ chối
                <textarea
                  className="w-full rounded-md border bg-background p-2 text-sm"
                  rows={2}
                  required
                  maxLength={1000}
                  value={note}
                  disabled={action.busy}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="destructive" disabled={action.busy || !note.trim()}>
                  Xác nhận từ chối
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={action.busy}
                  onClick={() => setRejecting(false)}
                >
                  Hủy
                </Button>
              </div>
            </form>
          ) : (
            <div className="grid gap-2">
              <label className="grid gap-1 text-xs text-muted-foreground">
                Ghi chú phản hồi (không bắt buộc khi duyệt)
                <input
                  type="text"
                  className="w-full rounded-md border bg-background px-3 py-1.5 text-sm text-foreground"
                  maxLength={1000}
                  value={note}
                  disabled={action.busy}
                  placeholder="Nhập ghi chú gửi học viên…"
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={action.busy}
                  onClick={() =>
                    void submitReview({
                      action: 'approve',
                      version: row.version,
                      ...(note.trim() ? { admin_note: note.trim() } : {}),
                    })
                  }
                >
                  {action.busy ? 'Đang xử lý…' : 'Chấp thuận'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={action.busy}
                  onClick={() => setRejecting(true)}
                >
                  Từ chối
                </Button>
              </div>
            </div>
          ))}
      </CardContent>
    </Card>
  );
}

function fraction(part: number, total: number) {
  return total ? `${part}/${total} (${Math.round((part / total) * 100)}%)` : 'Chưa có dữ liệu';
}

export function EnrollmentRequestsAdmin() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'changes' ? 'changes' : 'enrollments';
  const [notice, setNotice] = useState('');
  const [activeTab, setActiveTab] = useState<'enrollments' | 'changes'>(initialTab);
  const [changeFilter, setChangeFilter] = useState<'pending' | 'all'>('pending');

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab === 'changes' || paramTab === 'enrollments') {
      setActiveTab(paramTab);
    }
  }, [searchParams]);

  const rows = useLoad(queue, (signal) => collectPages<Request>(queue, {}, signal));
  const metrics = useLoad(queue + ':metrics', (signal) =>
    request<Metrics>(queue + '/metrics', { signal }),
  );
  const changeRows = useLoad(changeQueue + ':' + changeFilter, (signal) =>
    collectPages<ChangeRequest>(
      changeQueue,
      changeFilter === 'pending' ? { status: 'pending' } : {},
      signal,
    ),
  );

  function refresh() {
    rows.reload();
    metrics.reload();
    changeRows.reload();
  }

  const stats = metrics.result.state === 'ready' ? metrics.result.data : undefined;

  return (
    <div className="grid gap-5">
      <Heading
        title="Lịch sử ghi danh tự phục vụ & Thay đổi hồ sơ"
        description="Học viên tự chọn 1 buổi học thử 1–1 miễn phí (kích hoạt ngay) hoặc mua gói học qua VietQR. Mục bên dưới chỉ hiển thị các yêu cầu tồn đọng cũ nếu có và yêu cầu đổi giáo viên / bảo lưu."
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

      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          const next = value === 'changes' ? 'changes' : 'enrollments';
          setActiveTab(next);
          setSearchParams(
            (prev) => {
              const updated = new URLSearchParams(prev);
              if (next === 'changes') {
                updated.set('tab', 'changes');
              } else {
                updated.delete('tab');
              }
              return updated;
            },
            { replace: true },
          );
        }}
      >
        <TabsList aria-label="Loại yêu cầu học vụ">
          <TabsTrigger value="enrollments">Lịch sử ghi danh tự phục vụ</TabsTrigger>
          <TabsTrigger value="changes">Yêu cầu đổi GV / Bảo lưu</TabsTrigger>
        </TabsList>

        <TabsContent value="enrollments" className="grid gap-5 pt-3">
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
            <Notice>
              Ghi danh tự phục vụ đang hoạt động tự động (học thử 1 buổi kích hoạt ngay, gói trả phí
              mở sau khi VietQR được xác nhận). Hiện không có yêu cầu cần duyệt thủ công.
            </Notice>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Lịch sử ghi danh tự phục vụ trong 30 ngày qua</CardTitle>
            </CardHeader>
            <CardContent>
              {stats ? (
                <dl className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <dt className="text-sm text-muted-foreground">
                      Thời gian chờ duyệt trung bình
                    </dt>
                    <dd>
                      {stats.average_approval_minutes === null
                        ? 'Chưa có dữ liệu'
                        : Math.round(stats.average_approval_minutes) + ' phút'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-sm text-muted-foreground">
                      Hoàn thành buổi đầu trong 14 ngày
                    </dt>
                    <dd>{fraction(stats.completed_within_14_days, stats.mature_requests)}</dd>
                  </div>
                  <div>
                    <dt className="text-sm text-muted-foreground">
                      Đã thanh toán nhưng chưa đặt buổi
                    </dt>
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
        </TabsContent>

        <TabsContent value="changes" className="grid gap-4 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={changeFilter === 'pending' ? 'default' : 'outline'}
              onClick={() => setChangeFilter('pending')}
            >
              Chờ duyệt
            </Button>
            <Button
              type="button"
              size="sm"
              variant={changeFilter === 'all' ? 'default' : 'outline'}
              onClick={() => setChangeFilter('all')}
            >
              Tất cả
            </Button>
          </div>

          {changeRows.result.state !== 'ready' ? (
            <LoadState
              {...(changeRows.result.state === 'error' && {
                message: changeRows.result.message,
                retry: changeRows.reload,
              })}
            />
          ) : changeRows.result.data.length ? (
            <div className="grid gap-3">
              {changeRows.result.data.map((row) => (
                <ChangeRequestReviewCard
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
            <Notice>Hiện không có yêu cầu đổi giáo viên hoặc bảo lưu nào.</Notice>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
