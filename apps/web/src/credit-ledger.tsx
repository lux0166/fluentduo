import { useState } from 'react';
import { Link } from 'react-router';
import { IconChevronDown, IconHistory } from '@tabler/icons-react';
import { listPath, request, useLoad } from './api';
import type { Output } from './api';
import { calendarDate, timeLabel } from './dates';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './components/ui/table';
import { Empty, LoadState } from './ui';

type Ledger = Output<'/api/v1/enrollments/{id}/credit-ledger'>;
const movementLabels: Record<Ledger['items'][number]['kind'], string> = {
  grant: 'Cộng buổi sau thanh toán',
  reserve: 'Giữ chỗ buổi học',
  release: 'Trả lại buổi đã giữ',
  consume: 'Ghi nhận buổi đã sử dụng',
  refund_hold: 'Giữ buổi chờ hoàn tiền',
  refund_release: 'Trả lại buổi giữ để hoàn tiền',
  refund_paid: 'Hoàn tiền',
  dispute_refund: 'Hoàn buổi do khiếu nại / GV vắng',
  admin_compensation: 'Tặng buổi bù từ quản trị',
  expiry: 'Hết hạn sử dụng buổi học',
  transfer_out: 'Chuyển buổi sang hồ sơ khác',
  transfer_in: 'Nhận buổi chuyển từ hồ sơ khác',
};
const signedNumber = new Intl.NumberFormat('vi-VN', { signDisplay: 'exceptZero' });

export function CreditLedgerTable({
  enrollmentId,
  role,
  revision,
}: {
  enrollmentId: string;
  role: 'admin' | 'student';
  revision: number;
}) {
  const [cursors, setCursors] = useState<string[]>([]);
  const path = listPath('/enrollments/' + enrollmentId + '/credit-ledger', {
    limit: '20',
    cursor: cursors.at(-1),
  });
  const { result, reload } = useLoad(path + ':' + revision, (signal) =>
    request<Ledger>(path, { signal }),
  );

  return (
    <div className="flex flex-col gap-3 mt-4">
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : result.data.items.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Biến động</TableHead>
              <TableHead>Thời gian</TableHead>
              <TableHead className="text-right">Còn lại</TableHead>
              <TableHead className="text-right">Giữ chỗ</TableHead>
              <TableHead className="text-right">Đã dùng</TableHead>
              <TableHead className="text-right">Chi tiết</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.data.items.map((entry) => (
              <TableRow key={entry.id}>
                <TableCell className="font-medium">{movementLabels[entry.kind]}</TableCell>
                <TableCell className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                  <time dateTime={entry.created_at}>
                    {calendarDate(entry.created_at)} · {timeLabel(entry.created_at)}
                  </time>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  <Badge
                    variant={
                      entry.available_delta > 0
                        ? 'success'
                        : entry.available_delta < 0
                          ? 'warning'
                          : 'secondary'
                    }
                  >
                    {signedNumber.format(entry.available_delta)}
                  </Badge>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {signedNumber.format(entry.reserved_delta)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {signedNumber.format(entry.consumed_delta)}
                </TableCell>
                <TableCell className="text-right">
                  {entry.lesson_id && (
                    <Link
                      className="text-xs font-semibold text-foreground underline-offset-4 hover:underline"
                      to={
                        role === 'admin'
                          ? '/admin/lich-su?ho-so=' +
                            enrollmentId +
                            '&loai=lesson&noi-dung=' +
                            entry.lesson_id
                          : '/student/lich-hoc/' + entry.lesson_id
                      }
                    >
                      Xem buổi học
                    </Link>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <Empty>Chưa có biến động số buổi trong trang này.</Empty>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {cursors.length > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCursors(cursors.slice(0, -1))}
          >
            Trang trước
          </Button>
        )}
        {result.state === 'ready' && result.data.next_cursor && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const next = result.data.next_cursor;
              if (next && !cursors.includes(next)) setCursors([...cursors, next]);
            }}
          >
            Trang sau
          </Button>
        )}
      </div>
    </div>
  );
}

export function CreditLedger({
  enrollmentId,
  role,
  revision = 0,
}: {
  enrollmentId: string;
  role: 'admin' | 'student';
  revision?: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="group rounded-xl border border-border bg-card p-5"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2">
          <IconHistory size={17} stroke={1.75} aria-hidden="true" />
          Lịch sử biến động số buổi học
        </span>
        <IconChevronDown
          size={17}
          stroke={1.75}
          aria-hidden="true"
          className="text-muted-foreground transition-transform group-open:rotate-180"
        />
      </summary>
      {open && <CreditLedgerTable enrollmentId={enrollmentId} role={role} revision={revision} />}
    </details>
  );
}
