import { useState } from 'react';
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

export function AdminAudit() {
  const [filter, setFilter] = useState('all');
  const events = [
    {
      id: 'payment',
      actor: 'Quản trị viên',
      action: 'Xác nhận khoản thu',
      resource: 'Minh Anh · FD-MA-202610',
      at: '05/10/2026 · 09:15',
      type: 'payment',
    },
    {
      id: 'plan',
      actor: 'Ngọc Anh',
      action: 'Công bố lộ trình',
      resource: 'Minh Anh · Bản 2',
      at: '20/10/2026 · 18:00',
      type: 'learning',
    },
  ].filter((item) => filter === 'all' || item.type === filter);
  return (
    <div className="flex flex-col gap-6">
      <Select value={filter} onValueChange={setFilter}>
        <SelectTrigger aria-label="Lọc nhật ký" className="min-h-11 w-52">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectItem value="all">Tất cả hoạt động</SelectItem>
            <SelectItem value="payment">Học phí</SelectItem>
            <SelectItem value="learning">Học tập</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
      <Table>
        <caption className="sr-only">Nhật ký hệ thống mẫu</caption>
        <TableHeader>
          <TableRow>
            <TableHead>Thời gian</TableHead>
            <TableHead>Người thực hiện</TableHead>
            <TableHead>Hoạt động</TableHead>
            <TableHead>Đối tượng</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {events.map((event) => (
            <TableRow key={event.id}>
              <TableCell className="min-w-44 text-sm">{event.at}</TableCell>
              <TableCell>{event.actor}</TableCell>
              <TableCell className="min-w-40">{event.action}</TableCell>
              <TableCell className="min-w-48">{event.resource}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
