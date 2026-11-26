import { useRef, useState } from 'react';
import { listPath, request, useLoad } from './api';
import type { Output } from './api';
import { AUDIT_ENTITY_LABELS, formatAuditAction, formatAuditEntity } from './admin/audit-labels';
import { calendarDate, timeLabel } from './dates';
import { defaultHistoryRange, historyRange } from './history-data';
import { Empty, Heading, LoadState, Notice, TextLink } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import './learning-history.css';

type AuditPage = Output<'/api/v1/audit-events'>;
const MAX_AUDIT_DAYS = 90;

export function AdminAudit() {
  const [initialRange] = useState(defaultHistoryRange);
  const [filters, setFilters] = useState({ ...initialRange, entityType: '', entityId: '' });
  const [cursors, setCursors] = useState<string[]>([]);
  const [validation, setValidation] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const range = historyRange(filters.from, filters.to, MAX_AUDIT_DAYS);
  const path = listPath('/audit-events', {
    from: range.from,
    to: range.to,
    entity_type: filters.entityType || undefined,
    entity_id: filters.entityId || undefined,
    limit: '25',
    cursor: cursors.at(-1),
  });
  const { result, reload } = useLoad(path, (signal) => request<AuditPage>(path, { signal }));

  return (
    <div className="flex flex-col gap-5">
      <Heading
        title="Nhật ký kiểm toán"
        description="Tra cứu các sự kiện quản trị trên toàn hệ thống."
        aside={<TextLink to="/admin">Về tổng quan</TextLink>}
      />

      <Card aria-labelledby="audit-filter-title" className="gap-4 py-4 shadow-none">
        <CardHeader className="px-4 pb-0">
          <CardTitle id="audit-filter-title" className="text-base font-semibold">
            Lọc sự kiện
          </CardTitle>
          <CardDescription className="text-xs">
            Tính cả hai ngày đã chọn theo giờ Việt Nam (tối đa {MAX_AUDIT_DAYS} ngày).
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4">
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              const from = String(fields.get('from'));
              const to = String(fields.get('to'));
              const entityType = String(fields.get('entityType')).trim();
              const entityId = String(fields.get('entityId')).trim();
              const dateError = historyRange(from, to, MAX_AUDIT_DAYS).error;
              if (dateError) {
                setValidation(dateError);
                return;
              }
              setValidation('');
              setFilters({ from, to, entityType, entityId });
              setCursors([]);
              reload();
              heading.current?.focus();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex flex-col gap-1">
                <Label htmlFor="audit-from" className="text-xs text-muted-foreground">
                  Từ ngày
                </Label>
                <Input
                  id="audit-from"
                  name="from"
                  type="date"
                  required
                  defaultValue={initialRange.from}
                  className="h-9"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="audit-to" className="text-xs text-muted-foreground">
                  Đến ngày
                </Label>
                <Input
                  id="audit-to"
                  name="to"
                  type="date"
                  required
                  defaultValue={initialRange.to}
                  className="h-9"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="audit-type" className="text-xs text-muted-foreground">
                  Loại đối tượng
                </Label>
                <Input
                  id="audit-type"
                  name="entityType"
                  list="audit-entity-types"
                  pattern="[a-z_]{1,64}"
                  maxLength={64}
                  placeholder="Ví dụ: payment"
                  className="h-9"
                />
                <datalist id="audit-entity-types">
                  {Object.entries(AUDIT_ENTITY_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </datalist>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="audit-entity" className="text-xs text-muted-foreground">
                  Mã đối tượng (UUID)
                </Label>
                <Input
                  id="audit-entity"
                  name="entityId"
                  pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
                  maxLength={36}
                  placeholder="UUID đối tượng…"
                  className="h-9 font-mono text-xs"
                />
              </div>
            </div>
            {validation && <Notice error>{validation}</Notice>}
            <div className="flex justify-end">
              <Button type="submit" size="sm">
                Áp dụng bộ lọc
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card aria-labelledby="audit-results" className="gap-4 py-4 shadow-none">
        <CardHeader className="px-4 pb-0">
          <CardTitle
            id="audit-results"
            tabIndex={-1}
            ref={heading}
            className="text-base font-semibold"
          >
            Sự kiện kiểm toán
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 px-4">
          {result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: reload })}
            />
          ) : result.data.items.length ? (
            <div className="overflow-x-auto rounded-lg border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Hành động</TableHead>
                    <TableHead>Đối tượng</TableHead>
                    <TableHead>Lý do / Chi tiết</TableHead>
                    <TableHead>Thời điểm</TableHead>
                    <TableHead className="text-right">Đối chiếu</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.data.items.map((event) => (
                    <TableRow key={event.id}>
                      <TableCell className="font-medium">
                        {formatAuditAction(event.action)}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{formatAuditEntity(event.entity_type)}</Badge>
                      </TableCell>
                      <TableCell className="max-w-xs text-sm text-muted-foreground">
                        {event.safe_metadata.reason ?? '—'}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap tabular-nums">
                        <time dateTime={event.created_at}>
                          {calendarDate(event.created_at)} · {timeLabel(event.created_at)}
                        </time>
                      </TableCell>
                      <TableCell className="text-right">
                        <details className="inline-block text-left">
                          <summary className="cursor-pointer text-xs font-medium text-foreground hover:underline">
                            Mã đối chiếu
                          </summary>
                          <dl className="mt-2 space-y-1 rounded-md border border-border bg-muted/40 p-2.5 text-xs">
                            <div>
                              <dt className="text-muted-foreground">Mã đối tượng</dt>
                              <dd className="font-mono break-all">
                                {event.entity_id ?? 'Không có'}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground">Mã người thực hiện</dt>
                              <dd className="font-mono break-all">
                                {event.actor_id ?? 'Hệ thống'}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-muted-foreground">Mã truy vết</dt>
                              <dd className="font-mono break-all">{event.trace_id}</dd>
                            </div>
                          </dl>
                        </details>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <Empty>Không có sự kiện khớp với bộ lọc.</Empty>
          )}
          {(cursors.length > 0 || (result.state === 'ready' && result.data.next_cursor)) && (
            <div className="flex items-center justify-end gap-2">
              {cursors.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setCursors((previous) => previous.slice(0, -1));
                    heading.current?.focus();
                  }}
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
                    const cursor = result.data.next_cursor;
                    if (cursor && !cursors.includes(cursor)) setCursors([...cursors, cursor]);
                    heading.current?.focus();
                  }}
                >
                  Trang sau
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
