import { useState } from 'react';
import { IconDownload, IconMessageReport, IconSearch, IconUsers } from '@tabler/icons-react';
import { request, useLoad } from '../api';
import type { Output } from '../api';
import { fullDay } from '../dates';
import { useCursorHistory } from '../cursor-history';
import { Alert, AlertDescription } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/admin/ui/empty';
import { Input } from '@/admin/ui/input';
import { Label } from '@/admin/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/ui/table';
import { LoadState } from '../ui';
import { AdminSelect } from './admin-select';
import { buildCsvDocument } from './quality-csv';

type OverviewResponse = Output<'/api/v1/reports/teaching-quality/overview'>;
type FeedbackInboxResponse = Output<'/api/v1/reports/teaching-quality/feedback'>;

const percentFormat = new Intl.NumberFormat('vi-VN', {
  style: 'percent',
  maximumFractionDigits: 1,
});
const numberFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

function triggerCsvDownload(filename: string, csv: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AdminQualityOverviewTab({
  from,
  to,
  onSelectTeacher,
}: {
  from: string;
  to: string;
  onSelectTeacher: (teacherId: string) => void;
}) {
  const fromIso = from ? new Date(`${from}T00:00:00+07:00`).toISOString() : '';
  const toIso = to
    ? new Date(new Date(`${to}T00:00:00+07:00`).getTime() + 86_400_000).toISOString()
    : '';

  const { result, reload } = useLoad(
    fromIso && toIso ? `quality:overview:${fromIso}:${toIso}` : '',
    (signal) =>
      request<OverviewResponse>(
        '/reports/teaching-quality/overview?' + new URLSearchParams({ from: fromIso, to: toIso }),
        { signal },
      ),
  );

  const items = result.state === 'ready' ? result.data.items : [];

  function exportCsv() {
    const csv = buildCsvDocument(
      [
        'Giảng viên',
        'Hoàn thành',
        'Vắng',
        'Tổng hủy',
        'HV tự hủy',
        'Quá hạn chưa chấm',
        'Tỷ lệ hoàn thành chung',
        'Tỷ lệ hoàn thành GV',
        'Phản hồi',
        'Hài lòng TB',
        'Phù hợp TB',
      ],
      items.map((item) => [
        item.display_name,
        item.completed,
        item.no_show,
        item.cancelled,
        item.student_cancelled,
        item.pending_overdue,
        item.completion_rate === null ? '' : `${Math.round(item.completion_rate * 1000) / 10}%`,
        item.teacher_completion_rate === null
          ? ''
          : `${Math.round(item.teacher_completion_rate * 1000) / 10}%`,
        item.feedback_count ?? '',
        item.average_satisfaction ?? '',
        item.average_content_fit ?? '',
      ]),
    );
    triggerCsvDownload(`chat-luong-giang-day-${from}-${to}.csv`, csv);
  }

  return (
    <Card className="gap-0 py-0" aria-label="Bảng so sánh chất lượng đa giảng viên">
      <CardHeader className="flex flex-col gap-3 border-b px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-0.5">
          <CardTitle className="text-base font-semibold">So sánh toàn đội ngũ</CardTitle>
          <CardDescription>
            Tổng hợp hiệu suất buổi dạy và phản hồi học viên của toàn bộ giảng viên đang hoạt động.
          </CardDescription>
        </div>
        {items.length > 0 && (
          <Button type="button" variant="outline" size="sm" onClick={exportCsv}>
            <IconDownload data-icon="inline-start" />
            Xuất CSV
          </Button>
        )}
      </CardHeader>
      <CardContent className="p-4">
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : items.length === 0 ? (
          <Empty className="border border-dashed py-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <IconUsers />
              </EmptyMedia>
              <EmptyTitle className="text-sm font-medium">Chưa có giảng viên</EmptyTitle>
              <EmptyDescription className="text-xs">
                Chưa có dữ liệu giảng dạy trong khoảng ngày đã chọn.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Giảng viên</TableHead>
                  <TableHead className="text-right">Đã dạy</TableHead>
                  <TableHead className="text-right">HV tự hủy</TableHead>
                  <TableHead className="text-right">HT chung</TableHead>
                  <TableHead className="text-right">HT giảng viên</TableHead>
                  <TableHead className="text-right">Hài lòng</TableHead>
                  <TableHead className="text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((row) => (
                  <TableRow key={row.teacher_id}>
                    <TableCell className="font-medium text-foreground">
                      {row.display_name}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {numberFormat.format(row.completed)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {numberFormat.format(row.student_cancelled)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {row.completion_rate !== null
                        ? percentFormat.format(row.completion_rate)
                        : '—'}
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {row.teacher_completion_rate !== null
                        ? percentFormat.format(row.teacher_completion_rate)
                        : '—'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {row.average_satisfaction !== null
                        ? `${numberFormat.format(row.average_satisfaction)} / 5`
                        : 'Chưa đủ mẫu'}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => onSelectTeacher(row.teacher_id)}
                      >
                        <IconSearch data-icon="inline-start" />
                        Chi tiết
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function AdminQualityInboxTab() {
  const [maxRating, setMaxRating] = useState('5');
  const [fromDay, setFromDay] = useState('');
  const [toDay, setToDay] = useState('');
  const [cursor, setCursor] = useState('');
  const { previous, pushCursor, popCursor, clearHistory } = useCursorHistory(
    `quality-inbox:${maxRating}:${fromDay}:${toDay}`,
    cursor,
  );

  const fromIso = fromDay ? new Date(`${fromDay}T00:00:00+07:00`).toISOString() : '';
  const toIso = toDay
    ? new Date(new Date(`${toDay}T00:00:00+07:00`).getTime() + 86_400_000).toISOString()
    : '';
  const invalidRange = Boolean(fromIso && toIso && Date.parse(toIso) <= Date.parse(fromIso));

  const queryParams = new URLSearchParams({ limit: '25' });
  if (maxRating !== '5') queryParams.set('max_rating', maxRating);
  if (fromIso && !invalidRange) queryParams.set('from', fromIso);
  if (toIso && !invalidRange) queryParams.set('to', toIso);
  if (cursor) queryParams.set('cursor', cursor);

  const { result, reload } = useLoad(`quality:inbox:${queryParams.toString()}`, (signal) =>
    invalidRange
      ? Promise.resolve(null)
      : request<FeedbackInboxResponse>(`/reports/teaching-quality/feedback?${queryParams}`, {
          signal,
        }),
  );

  const items = result.state === 'ready' && result.data ? result.data.items : [];
  const nextCursor = result.state === 'ready' && result.data ? result.data.next_cursor : null;

  function exportInboxCsv() {
    const csv = buildCsvDocument(
      ['Ngày', 'Giảng viên', 'Học viên', 'Hài lòng', 'Phù hợp', 'Nhận xét'],
      items.map((item) => [
        fullDay(item.created_at),
        item.teacher_name,
        item.student_name,
        item.satisfaction,
        item.content_fit,
        item.comment,
      ]),
    );
    triggerCsvDownload('hop-thu-phan-hoi-giang-day.csv', csv);
  }

  return (
    <Card className="gap-0 py-0" aria-label="Hộp thư phản hồi sau buổi học">
      <CardHeader className="flex flex-col gap-3 border-b px-4 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <CardTitle className="text-base font-semibold">Hộp thư phản hồi học viên</CardTitle>
            <CardDescription>
              Theo dõi trực tiếp nhận xét sau buổi học và lọc nhanh các buổi có điểm đánh giá thấp.
            </CardDescription>
          </div>
          {items.length > 0 && (
            <Button type="button" variant="outline" size="sm" onClick={exportInboxCsv}>
              <IconDownload data-icon="inline-start" />
              Xuất CSV
            </Button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="inbox-max-rating" className="text-xs">
              Mức điểm tối đa
            </Label>
            <AdminSelect
              id="inbox-max-rating"
              value={maxRating}
              onChange={(event) => {
                setMaxRating(event.target.value);
                clearHistory();
                setCursor('');
              }}
            >
              <option value="5">Tất cả (1–5 sao)</option>
              <option value="3">Cần chú ý (từ 3 sao trở xuống)</option>
              <option value="2">Cảnh báo thấp (từ 2 sao trở xuống)</option>
            </AdminSelect>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="inbox-from" className="text-xs">
              Từ ngày
            </Label>
            <Input
              id="inbox-from"
              type="date"
              value={fromDay}
              onChange={(event) => {
                setFromDay(event.target.value);
                clearHistory();
                setCursor('');
              }}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="inbox-to" className="text-xs">
              Đến ngày
            </Label>
            <Input
              id="inbox-to"
              type="date"
              value={toDay}
              onChange={(event) => {
                setToDay(event.target.value);
                clearHistory();
                setCursor('');
              }}
            />
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-4">
        {invalidRange ? (
          <Alert variant="destructive">
            <AlertDescription>Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.</AlertDescription>
          </Alert>
        ) : result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : items.length === 0 ? (
          <Empty className="border border-dashed py-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <IconMessageReport />
              </EmptyMedia>
              <EmptyTitle className="text-sm font-medium">Chưa có phản hồi phù hợp</EmptyTitle>
              <EmptyDescription className="text-xs">
                Thử đổi bộ lọc điểm đánh giá hoặc khoảng ngày để xem thêm phản hồi.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ngày</TableHead>
                    <TableHead>Giảng viên</TableHead>
                    <TableHead>Học viên</TableHead>
                    <TableHead>Điểm</TableHead>
                    <TableHead>Nhận xét</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => {
                    const low = Math.min(item.satisfaction, item.content_fit) <= 2;
                    return (
                      <TableRow key={item.lesson_id}>
                        <TableCell className="whitespace-nowrap tabular-nums text-xs">
                          {fullDay(item.created_at)}
                        </TableCell>
                        <TableCell className="font-medium text-foreground">
                          {item.teacher_name}
                        </TableCell>
                        <TableCell>{item.student_name}</TableCell>
                        <TableCell className="whitespace-nowrap tabular-nums">
                          <Badge variant={low ? 'danger' : 'secondary'}>
                            HL {item.satisfaction}/5 · PH {item.content_fit}/5
                          </Badge>
                        </TableCell>
                        <TableCell className="max-w-md whitespace-normal text-sm">
                          {item.comment || (
                            <span className="text-muted-foreground">Không có nhận xét</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            {(cursor || nextCursor) && (
              <div className="flex items-center gap-2">
                {cursor && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setCursor(popCursor())}
                  >
                    {previous.length ? 'Trang trước' : 'Về đầu danh sách'}
                  </Button>
                )}
                {nextCursor && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      pushCursor(nextCursor);
                      setCursor(nextCursor);
                    }}
                  >
                    Trang sau
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
