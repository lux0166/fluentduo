import { useRef, useState } from 'react';
import type { SessionUser } from '@/lib/auth/session-user';
import { useLiveData } from '@/lib/http/use-api-data';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table';
import { DataStatus } from '@/components/live/data-state';
import { parseEnrollments, parseLedger, dateTime } from './scheduling-model';
import { LessonDetails } from './lesson-detail';
export function CreditsPage({ user }: { user: SessionUser }) {
  return user.roles.some((r) => r === 'admin' || r === 'student') ? (
    <Credits user={user} />
  ) : (
    <p role="alert">Tài khoản không có quyền xem số buổi của học viên.</p>
  );
}
function Credits({ user }: { user: SessionUser }) {
  const [selected, setSelected] = useState('');
  const data = useLiveData('/enrollments?limit=100', parseEnrollments, 0, true);
  return (
    <div className="flex flex-col gap-7">
      <h1 tabIndex={-1}>Số buổi</h1>
      <DataStatus {...data} reload={() => window.location.reload()} />
      <label className="flex max-w-xl flex-col gap-2 text-sm">
        Đăng ký học
        <select
          className="min-h-11 w-full rounded-lg border border-input bg-card px-3"
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
        >
          <option value="">Chọn đăng ký học</option>
          {data.data?.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
      </label>
      {selected && <Ledger key={selected} enrollmentId={selected} user={user} />}
    </div>
  );
}
function Ledger({ enrollmentId, user }: { enrollmentId: string; user: SessionUser }) {
  const [cursor, setCursor] = useState<string | null>(null),
    [previous, setPrevious] = useState<(string | null)[]>([]),
    [revision, setRevision] = useState(0),
    [selected, setSelected] = useState<string | null>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const data = useLiveData(
    `/enrollments/${enrollmentId}/credit-ledger?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    parseLedger,
    revision,
  );
  const labels = {
      grant: 'Cấp buổi',
      reserve: 'Giữ lịch',
      release: 'Hoàn buổi',
      consume: 'Sử dụng buổi',
    },
    delta = (n: number) => new Intl.NumberFormat('vi-VN', { signDisplay: 'exceptZero' }).format(n);
  return (
    <div className="flex flex-col gap-7">
      <DataStatus {...data} reload={() => setRevision((n) => n + 1)} />
      {data.data && (
        <>
          <dl className="credit-summary">
            <div>
              <dt>Có thể đặt</dt>
              <dd>{data.data.totals.available}</dd>
            </div>
            <div>
              <dt>Đang giữ lịch</dt>
              <dd>{data.data.totals.reserved}</dd>
            </div>
            <div>
              <dt>Đã sử dụng</dt>
              <dd>{data.data.totals.consumed}</dd>
            </div>
          </dl>
          <h2 className="text-lg font-semibold">Lịch sử số buổi</h2>
          <Table aria-label="Biến động số buổi">
            <TableHeader>
              <TableRow>
                <TableHead>Ngày</TableHead>
                <TableHead>Nội dung</TableHead>
                <TableHead className="text-right">Có thể đặt</TableHead>
                <TableHead className="text-right">Đang giữ</TableHead>
                <TableHead className="text-right">Đã dùng</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.data.items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>{dateTime(item.time)}</TableCell>
                  <TableCell>
                    {item.lessonId ? (
                      <Button
                        variant="link"
                        onClick={(e) => {
                          trigger.current = e.currentTarget;
                          setSelected(item.lessonId);
                        }}
                      >
                        {labels[item.kind]} · Xem buổi học
                      </Button>
                    ) : (
                      labels[item.kind]
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{delta(item.available)}</TableCell>
                  <TableCell className="text-right tabular-nums">{delta(item.reserved)}</TableCell>
                  <TableCell className="text-right tabular-nums">{delta(item.consumed)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex gap-3">
            <Button
              variant="outline"
              disabled={!previous.length}
              onClick={() => {
                setCursor(previous.at(-1) ?? null);
                setPrevious((values) => values.slice(0, -1));
              }}
            >
              Trang trước
            </Button>
            <Button
              variant="outline"
              disabled={!data.data.nextCursor}
              onClick={() => {
                setPrevious((values) => [...values, cursor]);
                setCursor(data.data?.nextCursor ?? null);
              }}
            >
              Trang sau
            </Button>
          </div>
        </>
      )}
      <LessonDetails
        id={selected}
        user={user}
        onClose={() => setSelected(null)}
        onChanged={() => setRevision((n) => n + 1)}
        restoreFocus={() => trigger.current?.focus()}
      />
    </div>
  );
}
