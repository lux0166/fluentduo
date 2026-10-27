import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatVnd, staffPayments } from './staff-data';

export function AdminPayments() {
  const [status, setStatus] = useState('all');
  const payments = staffPayments.filter((item) => status === 'all' || item.status === status);
  return (
    <div className="flex flex-col gap-6">
      <Select value={status} onValueChange={setStatus}>
        <SelectTrigger aria-label="Lọc trạng thái học phí" className="min-h-11 w-52">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectItem value="all">Tất cả</SelectItem>
            <SelectItem value="pending">Chờ xác nhận</SelectItem>
            <SelectItem value="confirmed">Đã xác nhận</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
      <Table>
        <caption className="sr-only">Khoản thu mẫu</caption>
        <TableHeader>
          <TableRow>
            <TableHead>Học viên</TableHead>
            <TableHead className="text-right">Số tiền</TableHead>
            <TableHead className="text-right">Số buổi cấp</TableHead>
            <TableHead>Trạng thái</TableHead>
            <TableHead>
              <span className="sr-only">Chi tiết khoản thu</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {payments.map((payment) => (
            <TableRow key={payment.id}>
              <TableCell className="font-medium">{payment.student}</TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">
                {formatVnd(payment.amountVnd)}
              </TableCell>
              <TableCell className="text-right tabular-nums">{payment.units}</TableCell>
              <TableCell>
                <Badge variant={payment.status === 'pending' ? 'outline' : 'secondary'}>
                  {payment.status === 'pending' ? 'Chờ xác nhận' : 'Đã xác nhận'}
                </Badge>
              </TableCell>
              <TableCell>
                <Dialog>
                  <DialogTrigger asChild>
                    <Button variant="outline">Chi tiết</Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Khoản thu · {payment.student}</DialogTitle>
                      <DialogDescription>{payment.reference}</DialogDescription>
                    </DialogHeader>
                    <dl className="detail-list">
                      <div>
                        <dt>Khóa học</dt>
                        <dd>{payment.course}</dd>
                      </div>
                      <div>
                        <dt>Số tiền</dt>
                        <dd>{formatVnd(payment.amountVnd)}</dd>
                      </div>
                      <div>
                        <dt>Số buổi cấp</dt>
                        <dd>{payment.units}</dd>
                      </div>
                      <div>
                        <dt>Trạng thái</dt>
                        <dd>{payment.status === 'pending' ? 'Chờ xác nhận' : 'Đã xác nhận'}</dd>
                      </div>
                    </dl>
                    {payment.status === 'pending' && (
                      <>
                        <p className="text-sm leading-relaxed">
                          Xác nhận khoản thu sẽ cấp {payment.units} buổi cho đăng ký học tương ứng.
                        </p>
                        <Button disabled>Xác nhận khoản thu</Button>
                        <p className="text-xs text-muted-foreground">
                          Bản thử: chưa ghi nhận thanh toán.
                        </p>
                      </>
                    )}
                  </DialogContent>
                </Dialog>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
