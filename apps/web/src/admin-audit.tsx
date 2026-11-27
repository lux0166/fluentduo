import { useRef, useState } from 'react';
import { IconFilter } from '@tabler/icons-react';
import { listPath, request, useLoad } from './api';
import type { Output } from './api';
import { calendarDate, timeLabel } from './dates';
import { defaultHistoryRange, historyRange } from './history-data';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { Input } from './components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './components/ui/table';
import { Empty, Field, Heading, LoadState, Notice, TextLink } from './ui';

type AuditPage = Output<'/api/v1/audit-events'>;
const MAX_AUDIT_DAYS = 90;
const entityLabels: Record<string, string> = {
  user: 'Tài khoản',
  admission: 'Hồ sơ đăng ký',
  enrollment: 'Hồ sơ học',
  course: 'Khóa học',
  payment: 'Giao dịch',
  payment_order: 'Lệnh VietQR',
};
const actionLabels: Record<string, string> = {
  user_created: 'Tạo tài khoản',
  user_updated: 'Cập nhật tài khoản',
  password_reset: 'Đặt lại mật khẩu',
  admission_reviewed: 'Xét duyệt hồ sơ đăng ký',
  'course.created': 'Tạo khóa học',
  'course.updated': 'Cập nhật khóa học',
  'payment.created': 'Ghi nhận giao dịch',
  'payment.confirmed': 'Xác nhận thanh toán',
  'payment.voided': 'Hủy giao dịch',
  'ai.consent.updated': 'Cập nhật quyền đồng thuận AI',
};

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
    <>
      <Heading
        title="Nhật ký kiểm toán"
        hint="Tính cả hai ngày đã chọn theo giờ Việt Nam, tối đa 90 ngày."
        aside={<TextLink to="/admin">Về tổng quan</TextLink>}
      />
      <Card aria-labelledby="audit-filter-title">
        <CardHeader className="pb-2">
          <CardTitle id="audit-filter-title" className="text-sm">
            Lọc sự kiện
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-col gap-3"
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
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field id="audit-from" label="Từ ngày">
                <Input
                  id="audit-from"
                  name="from"
                  type="date"
                  required
                  defaultValue={initialRange.from}
                />
              </Field>
              <Field id="audit-to" label="Đến ngày">
                <Input
                  id="audit-to"
                  name="to"
                  type="date"
                  required
                  defaultValue={initialRange.to}
                />
              </Field>
              <Field id="audit-type" label="Loại đối tượng">
                <Input
                  id="audit-type"
                  name="entityType"
                  list="audit-entity-types"
                  pattern="[a-z_]{1,64}"
                  maxLength={64}
                />
                <datalist id="audit-entity-types">
                  {Object.entries(entityLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </datalist>
              </Field>
              <Field id="audit-entity" label="Mã đối tượng (UUID)">
                <Input
                  id="audit-entity"
                  name="entityId"
                  pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
                  maxLength={36}
                />
              </Field>
            </div>
            {validation && <Notice error>{validation}</Notice>}
            <div className="flex justify-end">
              <Button type="submit">
                <IconFilter data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                Áp dụng bộ lọc
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="mt-5" aria-labelledby="audit-results">
        <CardHeader>
          <CardTitle id="audit-results" tabIndex={-1} ref={heading}>
            Sự kiện kiểm toán
          </CardTitle>
        </CardHeader>
        <CardContent>
          {result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: reload })}
            />
          ) : result.data.items.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Hành động</TableHead>
                  <TableHead>Đối tượng</TableHead>
                  <TableHead>Thời gian</TableHead>
                  <TableHead>Mã đối chiếu</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.data.items.map((event) => (
                  <TableRow key={event.id}>
                    <TableCell>
                      <div className="font-semibold text-foreground">
                        {actionLabels[event.action] ?? event.action}
                      </div>
                      {event.safe_metadata.reason && (
                        <p className="mt-0.5 whitespace-pre-wrap text-xs text-muted-foreground">
                          {event.safe_metadata.reason}
                        </p>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">
                        {entityLabels[event.entity_type] ?? event.entity_type}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                      <time dateTime={event.created_at}>
                        {calendarDate(event.created_at)} · {timeLabel(event.created_at)}
                      </time>
                    </TableCell>
                    <TableCell className="text-xs">
                      <details>
                        <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-md px-2 font-medium text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                          Mã đối chiếu
                        </summary>
                        <dl className="flex flex-col gap-1 mt-1.5 font-mono text-[0.6875rem] text-muted-foreground">
                          <div>
                            <dt className="inline">Đối tượng: </dt>
                            <dd className="inline break-all">{event.entity_id ?? 'Không có'}</dd>
                          </div>
                          <div>
                            <dt className="inline">Người thực hiện: </dt>
                            <dd className="inline break-all">{event.actor_id ?? 'Hệ thống'}</dd>
                          </div>
                          <div>
                            <dt className="inline">Truy vết: </dt>
                            <dd className="inline break-all">{event.trace_id}</dd>
                          </div>
                        </dl>
                      </details>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <Empty>Không có sự kiện khớp với bộ lọc.</Empty>
          )}
          {(cursors.length > 0 || (result.state === 'ready' && result.data.next_cursor)) && (
            <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-border pt-4">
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
    </>
  );
}
