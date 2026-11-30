import { useState } from 'react';
import { Link } from 'react-router';
import { IconArrowLeft, IconCashBanknote } from '@tabler/icons-react';
import { request, useLoad } from '../../api';
import type { Output } from '../../api';
import { formatVnd } from '../../billing-types';
import { dateKey } from '../../dates';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/admin/ui/empty';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/ui/card';
import { Input } from '@/admin/ui/input';
import { Label } from '@/admin/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/ui/table';
import { LoadState } from '../../ui';

type AdminPayrollSummary = Output<'/api/v1/admin/payroll/teaching-summary'>;

export function AdminPayrollPage() {
  const [month, setMonth] = useState(() => dateKey().slice(0, 7));
  const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);

  const { result, reload } = useLoad(
    'admin:payroll:' + (validMonth ? month : 'invalid'),
    (signal) => {
      if (!validMonth) return Promise.resolve(null);
      return request<AdminPayrollSummary>(
        '/admin/payroll/teaching-summary?' + new URLSearchParams({ month }),
        { signal },
      );
    },
  );

  const data = result.state === 'ready' ? result.data : null;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Thù lao giảng viên</h1>
          <p className="text-sm text-muted-foreground">
            Tổng hợp giờ dạy hoàn thành theo tháng (giờ Việt Nam) và mức thù lao tạm tính.
          </p>
        </div>
        <Button asChild variant="outline" size="sm" className="self-start sm:self-auto">
          <Link to="/admin/thanh-toan">
            <IconArrowLeft data-icon="inline-start" />
            Về quản lý thanh toán
          </Link>
        </Button>
      </div>

      <Card className="gap-0 py-0" aria-label="Bảng tổng hợp thù lao giảng viên">
        <CardHeader className="flex flex-col gap-3 border-b px-4 py-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-col gap-0.5">
            <CardTitle className="text-base font-semibold">
              Bảng công tháng {validMonth ? month : '—'}
            </CardTitle>
            <CardDescription>
              {data ? `${data.items.length} giảng viên đang hoạt động` : 'Chọn tháng cần tra cứu'}
            </CardDescription>
          </div>
          <div className="flex flex-col gap-1.5 sm:w-52">
            <Label htmlFor="admin-payroll-month" className="text-xs">
              Tháng (giờ Việt Nam)
            </Label>
            <Input
              id="admin-payroll-month"
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
            />
          </div>
        </CardHeader>

        <CardContent className="p-4">
          {!validMonth ? (
            <p className="text-sm text-muted-foreground">
              Chọn tháng hợp lệ theo định dạng YYYY-MM.
            </p>
          ) : result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: reload })}
            />
          ) : data && data.items.length > 0 ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Giảng viên</TableHead>
                    <TableHead className="text-right">Buổi hoàn thành</TableHead>
                    <TableHead className="text-right">Giờ dạy</TableHead>
                    <TableHead className="text-right">Đơn giá / giờ</TableHead>
                    <TableHead className="text-right">Thù lao tạm tính</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((item) => (
                    <TableRow key={item.teacher_id}>
                      <TableCell className="font-medium text-foreground">
                        {item.display_name}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {item.completed_lessons}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {item.taught_hours}g
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {item.hourly_rate_vnd !== null ? (
                          formatVnd(item.hourly_rate_vnd)
                        ) : (
                          <span className="text-muted-foreground">Chưa cấu hình</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {item.estimated_payout_vnd !== null ? (
                          formatVnd(item.estimated_payout_vnd)
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <Empty className="border border-dashed p-6">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <IconCashBanknote />
                </EmptyMedia>
                <EmptyTitle className="text-sm font-medium">Chưa có giảng viên</EmptyTitle>
                <EmptyDescription className="text-xs">
                  Chưa có tài khoản giảng viên hoạt động trong kỳ đã chọn.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
