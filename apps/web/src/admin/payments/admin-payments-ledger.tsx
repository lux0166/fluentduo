import { useState } from 'react';
import { Link } from 'react-router';
import { IconChevronDown, IconHistory } from '@tabler/icons-react';
import { listPath, request, useLoad } from '../../api';
import type { Output } from '../../api';
import { calendarDate, timeLabel } from '../../dates';
import { cn } from '@/lib/utils';
import { Button } from '@/admin/ui/button';
import { Card } from '@/admin/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/admin/ui/collapsible';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/admin/ui/empty';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/ui/table';
import { LoadState } from '../../ui';

type Ledger = Output<'/api/v1/enrollments/{id}/credit-ledger'>;

const MOVEMENT_LABELS: Record<Ledger['items'][number]['kind'], string> = {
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

function LedgerTable({ enrollmentId, revision }: { enrollmentId: string; revision: number }) {
  const [cursors, setCursors] = useState<string[]>([]);
  const path = listPath('/enrollments/' + enrollmentId + '/credit-ledger', {
    limit: '20',
    cursor: cursors.at(-1),
  });
  const { result, reload } = useLoad(path + ':' + revision, (signal) =>
    request<Ledger>(path, { signal }),
  );

  if (result.state !== 'ready') {
    return (
      <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {result.data.items.length > 0 ? (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Biến động</TableHead>
                <TableHead>Thời điểm</TableHead>
                <TableHead className="text-right">Còn lại</TableHead>
                <TableHead className="text-right">Giữ chỗ</TableHead>
                <TableHead className="text-right">Đã dùng</TableHead>
                <TableHead className="text-right">Liên kết</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.data.items.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="font-medium">{MOVEMENT_LABELS[entry.kind]}</TableCell>
                  <TableCell className="text-xs text-muted-foreground tabular-nums">
                    {calendarDate(entry.created_at)} · {timeLabel(entry.created_at)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {signedNumber.format(entry.available_delta)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {signedNumber.format(entry.reserved_delta)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {signedNumber.format(entry.consumed_delta)}
                  </TableCell>
                  <TableCell className="text-right">
                    {entry.lesson_id ? (
                      <Link
                        className="text-xs text-foreground underline-offset-4 hover:underline"
                        to={
                          '/admin/lich-su?ho-so=' +
                          enrollmentId +
                          '&loai=lesson&noi-dung=' +
                          entry.lesson_id
                        }
                      >
                        Xem buổi học
                      </Link>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <Empty className="border border-dashed p-6 md:p-6">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <IconHistory />
            </EmptyMedia>
            <EmptyTitle className="text-sm font-medium">Chưa có biến động</EmptyTitle>
            <EmptyDescription className="text-xs">
              Chưa có biến động số buổi trong trang này.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {(cursors.length > 0 || result.data.next_cursor) && (
        <div className="flex items-center justify-end gap-2">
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
          {result.data.next_cursor && (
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
      )}
    </div>
  );
}

/** Collapsible shadcn Credit Ledger card lazily fetching session movements on expand. */
export function AdminCreditLedgerCard({
  enrollmentId,
  revision = 0,
  defaultOpen = false,
}: {
  enrollmentId: string;
  revision?: number | undefined;
  defaultOpen?: boolean | undefined;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <Card className="py-0">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted/40"
          >
            <span>Lịch sử biến động số buổi học</span>
            <IconChevronDown
              className={cn(
                'size-4 shrink-0 text-muted-foreground transition-transform duration-150',
                open && 'rotate-180',
              )}
            />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="border-t border-border p-4">
          {open && (
            <LedgerTable key={enrollmentId} enrollmentId={enrollmentId} revision={revision} />
          )}
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}
