import { useState } from 'react';
import type { SessionUser } from '@/lib/auth/session-user';
import { useLiveData } from '@/lib/http/use-api-data';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { parseAudit, dateTime } from './admin-model';
import { AdminDenied, DataStatus } from './admin-status';
export function AdminAuditPage({ user }: { user: SessionUser }) {
  return user.roles.includes('admin') ? <Audit /> : <AdminDenied />;
}
function Audit() {
  const [window, setWindow] = useState(() => {
    const to = new Date();
    return new URLSearchParams({
      from: new Date(to.getTime() - 7 * 86400000).toISOString(),
      to: to.toISOString(),
    }).toString();
  });
  const [revision, setRevision] = useState(0),
    [filter, setFilter] = useState('');
  const [cursor, setCursor] = useState<string | null>(null),
    [previous, setPrevious] = useState<(string | null)[]>([]);
  const reload = () => {
    const to = new Date();
    setWindow(
      new URLSearchParams({
        from: new Date(to.getTime() - 7 * 86400000).toISOString(),
        to: to.toISOString(),
      }).toString(),
    );
    setCursor(null);
    setPrevious([]);
    setRevision((n) => n + 1);
  };
  const data = useLiveData(
    `/audit-events?limit=100&${window}${filter ? `&entity_type=${encodeURIComponent(filter)}` : ''}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    parseAudit,
    revision,
  );
  return (
    <div className="flex flex-col gap-7">
      <h1 tabIndex={-1}>Nhật ký</h1>
      <label className="flex max-w-xs flex-col gap-2 text-sm">
        Nhóm dữ liệu
        <select
          className="min-h-11 rounded-lg border border-input bg-card px-3"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setCursor(null);
            setPrevious([]);
          }}
        >
          <option value="">Tất cả</option>
          <option value="enrollment">Đăng ký học</option>
          <option value="lesson">Buổi học</option>
          <option value="payment">Khoản thu</option>
          <option value="user">Tài khoản</option>
          <option value="learning_plan">Lộ trình</option>
        </select>
      </label>
      <p className="text-sm text-muted-foreground">7 ngày gần nhất · Giờ Việt Nam</p>
      <Button variant="outline" className="self-start" onClick={reload}>
        Tải lại nhật ký
      </Button>
      <DataStatus {...data} reload={reload} />
      <Table aria-label="Nhật ký hệ thống">
        <TableHeader>
          <TableRow>
            <TableHead>Thời điểm</TableHead>
            <TableHead>Thao tác</TableHead>
            <TableHead>Đối tượng</TableHead>
            <TableHead>Lý do</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.data?.items.map((row) => (
            <TableRow key={row.id}>
              <TableCell>{dateTime(row.createdAt)}</TableCell>
              <TableCell>{row.action}</TableCell>
              <TableCell className="whitespace-normal break-all">
                {row.entityType}
                <br />
                {row.entityId ?? '—'}
              </TableCell>
              <TableCell className="min-w-48 whitespace-normal">{row.reason ?? '—'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {data.data?.items.length === 0 && <p>Chưa có sự kiện phù hợp.</p>}
      <div className="flex gap-3">
        <Button
          variant="outline"
          disabled={data.loading || !previous.length}
          onClick={() => {
            setCursor(previous.at(-1) ?? null);
            setPrevious((items) => items.slice(0, -1));
          }}
        >
          Trang trước
        </Button>
        <Button
          variant="outline"
          disabled={data.loading || !data.data?.nextCursor}
          onClick={() => {
            setPrevious((items) => [...items, cursor]);
            setCursor(data.data?.nextCursor ?? null);
          }}
        >
          Trang sau
        </Button>
      </div>
    </div>
  );
}
