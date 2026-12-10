import { useMemo, useRef, useState } from 'react';
import { IconSearch } from '@tabler/icons-react';
import { listPath, request, useLoad } from './api';
import type { Output } from './api';
import { AUDIT_ENTITY_LABELS, formatAuditAction, formatAuditEntity } from './admin/audit-labels';
import { calendarDate, timeLabel } from './dates';
import { defaultHistoryRange, historyRange } from './history-data';
import { Empty, Heading, LoadState, Notice, TextLink } from './ui';
import { AdminSelect } from '@/admin/admin-select';
import { AdminSystemSubnav } from '@/admin/admin-subnav';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/admin/ui/card';
import { Input } from '@/admin/ui/input';
import { Label } from '@/admin/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/admin/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/ui/table';
import './learning-history.css';

type AuditPage = Output<'/api/v1/audit-events'>;
type AuditEvent = AuditPage['items'][number];

const MAX_AUDIT_DAYS = 90;

function actionBadgeVariant(action: string): 'success' | 'warning' | 'danger' | 'secondary' {
  if (action.includes('rejected') || action.includes('blocked') || action.includes('failed')) {
    return 'danger';
  }
  if (action.includes('cancelled') || action.includes('voided') || action.includes('revoked')) {
    return 'warning';
  }
  if (
    action.includes('confirmed') ||
    action.includes('approved') ||
    action.includes('accepted') ||
    action.includes('succeeded') ||
    action.includes('published') ||
    action.includes('completed')
  ) {
    return 'success';
  }
  return 'secondary';
}

export function AdminAudit() {
  const [initialRange] = useState(defaultHistoryRange);
  const [filters, setFilters] = useState({ ...initialRange, entityType: '', entityId: '' });
  const [quickSearch, setQuickSearch] = useState('');
  const [actorFilter, setActorFilter] = useState('');
  const [cursors, setCursors] = useState<string[]>([]);
  const [validation, setValidation] = useState('');
  const [selectedEvent, setSelectedEvent] = useState<AuditEvent | null>(null);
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

  const items = result.state === 'ready' ? result.data.items : [];
  const filteredItems = useMemo(() => {
    const keyword = quickSearch.trim().toLowerCase();
    const actorKeyword = actorFilter.trim().toLowerCase();
    return items.filter((event) => {
      if (actorKeyword) {
        const actorValue = [event.actor_display_name ?? '', event.actor_id ?? 'hệ thống']
          .join(' ')
          .toLowerCase();
        if (!actorValue.includes(actorKeyword)) return false;
      }
      if (!keyword) return true;
      const haystack = [
        formatAuditAction(event.action),
        event.action,
        formatAuditEntity(event.entity_type),
        event.entity_id ?? '',
        event.actor_display_name ?? '',
        event.actor_id ?? '',
        event.safe_metadata.reason ?? '',
        event.trace_id,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(keyword);
    });
  }, [items, actorFilter, quickSearch]);

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <AdminSystemSubnav active="audit" />
      <Heading
        title="Nhật ký kiểm toán"
        description="Tra cứu các sự kiện quản trị hệ thống."
        aside={<TextLink to="/admin">Về tổng quan</TextLink>}
      />

      <Card aria-labelledby="audit-results" className="gap-0 overflow-hidden py-0">
        <CardHeader className="flex flex-col gap-4 border-b px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="audit-results"
                tabIndex={-1}
                ref={heading}
                data-slot="card-title"
                className="text-base leading-none font-semibold text-foreground outline-none"
              >
                Sự kiện kiểm toán
              </h2>
              <CardDescription className="mt-1 text-xs">
                Tối đa {MAX_AUDIT_DAYS} ngày theo giờ Việt Nam.
              </CardDescription>
            </div>
            {result.state === 'ready' && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {filteredItems.length} sự kiện
              </span>
            )}
          </div>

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
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex min-w-0 flex-col gap-1">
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
              <div className="flex min-w-0 flex-col gap-1">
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
              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="audit-type" className="text-xs text-muted-foreground">
                  Loại đối tượng
                </Label>
                <AdminSelect id="audit-type" name="entityType" defaultValue="">
                  <option value="">Tất cả đối tượng</option>
                  {Object.entries(AUDIT_ENTITY_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </AdminSelect>
              </div>
              <div className="flex min-w-0 flex-col gap-1">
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

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto]">
              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="audit-search" className="text-xs text-muted-foreground">
                  Tìm nhanh trên trang
                </Label>
                <div className="relative">
                  <IconSearch className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                  <Input
                    id="audit-search"
                    type="search"
                    value={quickSearch}
                    onChange={(event) => setQuickSearch(event.target.value)}
                    placeholder="Hành động, lý do, mã truy vết…"
                    className="h-9 pl-8"
                  />
                </div>
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="audit-actor" className="text-xs text-muted-foreground">
                  Người thực hiện
                </Label>
                <Input
                  id="audit-actor"
                  value={actorFilter}
                  onChange={(event) => setActorFilter(event.target.value)}
                  placeholder="Tên, UUID hoặc Hệ thống…"
                  className="h-9 text-xs"
                />
              </div>

              <div className="flex items-end">
                <Button type="submit" size="sm" className="h-9 w-full sm:w-auto">
                  Áp dụng bộ lọc
                </Button>
              </div>
            </div>

            {validation && <Notice error>{validation}</Notice>}
          </form>
        </CardHeader>

        <CardContent className="p-0">
          {result.state !== 'ready' ? (
            <div className="p-6">
              <LoadState
                {...(result.state === 'error' && { message: result.message, retry: reload })}
              />
            </div>
          ) : filteredItems.length ? (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="px-4">Thời gian</TableHead>
                  <TableHead className="px-4">Người thực hiện</TableHead>
                  <TableHead className="px-4">Hành động</TableHead>
                  <TableHead className="px-4">Đối tượng</TableHead>
                  <TableHead className="px-4 text-right">Chi tiết</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredItems.map((event) => (
                  <TableRow key={event.id}>
                    <TableCell className="px-4 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                      <time dateTime={event.created_at}>
                        {calendarDate(event.created_at)} · {timeLabel(event.created_at)}
                      </time>
                    </TableCell>
                    <TableCell className="px-4">
                      {event.actor_display_name ? (
                        <div className="flex flex-col gap-0.5">
                          <span className="text-sm font-medium text-foreground">
                            {event.actor_display_name}
                          </span>
                          {event.actor_id && (
                            <span
                              title={event.actor_id}
                              className="font-mono text-xs text-muted-foreground"
                            >
                              {event.actor_id.slice(0, 8)}…
                            </span>
                          )}
                        </div>
                      ) : event.actor_id ? (
                        <span
                          title={event.actor_id}
                          className="font-mono text-xs text-muted-foreground"
                        >
                          {event.actor_id.slice(0, 8)}…
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">Hệ thống</span>
                      )}
                    </TableCell>
                    <TableCell className="px-4">
                      <Badge variant={actionBadgeVariant(event.action)}>
                        {formatAuditAction(event.action)}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-4">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-sm font-medium text-foreground">
                          {formatAuditEntity(event.entity_type)}
                        </span>
                        {event.entity_id && (
                          <span
                            title={event.entity_id}
                            className="font-mono text-xs text-muted-foreground"
                          >
                            {event.entity_id.slice(0, 8)}…
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="px-4 text-right">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setSelectedEvent(event)}
                      >
                        Xem chi tiết
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <div className="p-6">
              <Empty>Không có sự kiện khớp với bộ lọc.</Empty>
            </div>
          )}

          {(cursors.length > 0 || (result.state === 'ready' && result.data.next_cursor)) && (
            <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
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

      <Sheet open={selectedEvent !== null} onOpenChange={(open) => !open && setSelectedEvent(null)}>
        <SheetContent side="right" className="w-full gap-5 overflow-y-auto p-6 sm:max-w-lg">
          {selectedEvent && (
            <>
              <SheetHeader className="p-0 pr-8">
                <SheetTitle className="text-lg font-semibold">
                  Chi tiết sự kiện kiểm toán
                </SheetTitle>
                <SheetDescription className="text-sm text-muted-foreground">
                  {formatAuditAction(selectedEvent.action)}
                </SheetDescription>
              </SheetHeader>

              <dl className="divide-y divide-border rounded-lg border border-border text-sm">
                <div className="grid gap-1 px-3.5 py-2.5 sm:grid-cols-[130px_minmax(0,1fr)] sm:items-center sm:gap-3">
                  <dt className="text-xs font-medium text-muted-foreground">Hành động</dt>
                  <dd className="flex flex-col gap-0.5">
                    <Badge variant={actionBadgeVariant(selectedEvent.action)}>
                      {formatAuditAction(selectedEvent.action)}
                    </Badge>
                    <span className="font-mono text-xs text-muted-foreground">
                      {selectedEvent.action}
                    </span>
                  </dd>
                </div>
                <div className="grid gap-1 px-3.5 py-2.5 sm:grid-cols-[130px_minmax(0,1fr)] sm:items-center sm:gap-3">
                  <dt className="text-xs font-medium text-muted-foreground">Loại đối tượng</dt>
                  <dd className="text-foreground">
                    {formatAuditEntity(selectedEvent.entity_type)}
                  </dd>
                </div>
                <div className="grid gap-1 px-3.5 py-2.5 sm:grid-cols-[130px_minmax(0,1fr)] sm:items-center sm:gap-3">
                  <dt className="text-xs font-medium text-muted-foreground">Mã đối tượng</dt>
                  <dd className="font-mono text-xs break-all text-foreground">
                    {selectedEvent.entity_id ?? 'Không có'}
                  </dd>
                </div>
                <div className="grid gap-1 px-3.5 py-2.5 sm:grid-cols-[130px_minmax(0,1fr)] sm:items-center sm:gap-3">
                  <dt className="text-xs font-medium text-muted-foreground">Người thực hiện</dt>
                  <dd className="flex flex-col gap-0.5 text-foreground">
                    {selectedEvent.actor_display_name && (
                      <span className="font-medium">{selectedEvent.actor_display_name}</span>
                    )}
                    <span className="font-mono text-xs break-all text-muted-foreground">
                      {selectedEvent.actor_id ?? 'Hệ thống'}
                    </span>
                  </dd>
                </div>
                <div className="grid gap-1 px-3.5 py-2.5 sm:grid-cols-[130px_minmax(0,1fr)] sm:items-center sm:gap-3">
                  <dt className="text-xs font-medium text-muted-foreground">Mã truy vết</dt>
                  <dd className="font-mono text-xs break-all text-foreground">
                    {selectedEvent.trace_id}
                  </dd>
                </div>
                <div className="grid gap-1 px-3.5 py-2.5 sm:grid-cols-[130px_minmax(0,1fr)] sm:items-center sm:gap-3">
                  <dt className="text-xs font-medium text-muted-foreground">Thời điểm</dt>
                  <dd className="text-foreground tabular-nums">
                    {calendarDate(selectedEvent.created_at)} · {timeLabel(selectedEvent.created_at)}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-col gap-2">
                <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  Dữ liệu kèm theo
                </h3>
                <pre className="max-h-80 overflow-auto rounded-lg border border-border bg-muted/40 p-3 font-mono text-xs leading-relaxed text-foreground">
                  {JSON.stringify(selectedEvent.safe_metadata, null, 2)}
                </pre>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
