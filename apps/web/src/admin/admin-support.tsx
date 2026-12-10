import { useEffect, useMemo, useState } from 'react';
import {
  IconCheck,
  IconClock,
  IconLifebuoy,
  IconLock,
  IconRefresh,
  IconSend,
  IconUserCheck,
} from '@tabler/icons-react';
import { listPath, request, useAction, useLoad } from '../api';
import type { Output, User } from '../api';
import { errorMessage } from '../copy';
import { calendarDate, timeLabel } from '../dates';
import { cn } from '../lib/utils';
import {
  TICKET_CATEGORY_LABELS,
  TICKET_PRIORITY_LABELS,
  TICKET_PRIORITY_VARIANT,
  TICKET_STATUS_LABELS,
  TICKET_STATUS_VARIANT,
  type SupportCategory,
  type SupportTicketDetail,
  type SupportTicketMessage,
  type SupportTicketPage,
  type SupportTicketPriority,
  type SupportTicketStatus,
} from '../support-tickets';
import { Empty, Heading, LoadState, Notice } from '../ui';
import { useRealtimeStream } from '../realtime';
import { hasAdminPermission } from './admin-permissions';
import { AdminSelect } from './admin-select';
import { Alert, AlertDescription } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { Textarea } from './ui/textarea';

type UsersPage = Output<'/api/v1/users'>;

export function AdminSupportPage({ user }: { user: User }) {
  const canManage = hasAdminPermission(user, 'support.manage');
  const canListAdmins = hasAdminPermission(user, 'users.view');

  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [assignedFilter, setAssignedFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedId, setSelectedId] = useState('');

  const [editStatus, setEditStatus] = useState<SupportTicketStatus>('open');
  const [editPriority, setEditPriority] = useState<SupportTicketPriority>('normal');
  const [editAssignedTo, setEditAssignedTo] = useState<string>('');
  const [composerTab, setComposerTab] = useState<'public' | 'internal'>('public');
  const [publicReply, setPublicReply] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [feedback, setFeedback] = useState('');

  const action = useAction();

  const queryPath = listPath('/support-tickets', {
    limit: '50',
    status: statusFilter || undefined,
    category: categoryFilter || undefined,
    assigned_to: assignedFilter || undefined,
    q: searchTerm.trim() || undefined,
  });

  const queueLoad = useLoad(
    queryPath,
    (signal) => request<SupportTicketPage>(queryPath, { signal }),
    { retainOnReload: true },
  );

  const adminsLoad = useLoad(`admin-support-staff:${user.id}`, async (signal) => {
    if (!canListAdmins) return { items: [user] };
    return request<UsersPage>('/users?role=admin&limit=50', { signal }).catch(() => ({
      items: [user],
    }));
  });

  const tickets = useMemo(
    () => (queueLoad.result.state === 'ready' ? queueLoad.result.data.items : []),
    [queueLoad.result],
  );

  useEffect(() => {
    if (tickets.length === 0) {
      setSelectedId('');
      return;
    }
    if (!selectedId || !tickets.some((t) => t.id === selectedId)) {
      setSelectedId(tickets[0]?.id ?? '');
    }
  }, [tickets, selectedId]);

  const detailLoad = useLoad(
    selectedId ? `admin-support-detail:${selectedId}` : 'admin-support-detail:none',
    async (signal) => {
      if (!selectedId) return null as SupportTicketDetail | null;
      return request<SupportTicketDetail>(`/support-tickets/${encodeURIComponent(selectedId)}`, {
        signal,
      });
    },
    { retainOnReload: true },
  );

  const detail = detailLoad.result.state === 'ready' ? detailLoad.result.data : null;

  useRealtimeStream(
    {
      'ticket.updated': (payload) => {
        queueLoad.reload();
        if (!selectedId || payload.ticket_id === selectedId) {
          detailLoad.reload();
        }
      },
    },
    { userId: user.id },
  );

  useEffect(() => {
    if (!detail) return;
    setEditStatus(detail.status);
    setEditPriority(detail.priority);
    setEditAssignedTo(detail.assigned_to ?? '');
  }, [detail]);

  const adminChoices = useMemo(() => {
    const list = adminsLoad.result.state === 'ready' ? adminsLoad.result.data.items : [user];
    if (!list.some((item) => item.id === user.id)) {
      return [user, ...list];
    }
    return list;
  }, [adminsLoad.result, user]);

  function handleClaim() {
    if (!detail || !canManage || action.busy) return;
    setFeedback('');
    void action.run(
      async () => {
        const updated = await action.send<SupportTicketDetail>(
          `/support-tickets/${encodeURIComponent(detail.id)}`,
          {
            method: 'PATCH',
            body: {
              version: detail.version,
              assigned_to: user.id,
              status: detail.status === 'open' ? 'in_progress' : detail.status,
            },
          },
        );
        setFeedback(`Đã nhận xử lý ticket ${updated.ticket_code}.`);
        detailLoad.reload();
        queueLoad.reload();
      },
      (err) => errorMessage(err),
    );
  }

  function handleSaveMeta(event: React.FormEvent) {
    event.preventDefault();
    if (!detail || !canManage || action.busy) return;
    setFeedback('');
    void action.run(
      async () => {
        const updated = await action.send<SupportTicketDetail>(
          `/support-tickets/${encodeURIComponent(detail.id)}`,
          {
            method: 'PATCH',
            body: {
              version: detail.version,
              status: editStatus,
              priority: editPriority,
              assigned_to: editAssignedTo ? editAssignedTo : null,
            },
          },
        );
        setFeedback(`Đã cập nhật ticket ${updated.ticket_code}.`);
        detailLoad.reload();
        queueLoad.reload();
      },
      (err) => errorMessage(err),
    );
  }

  function handleSendMessage(isInternal: boolean) {
    if (!detail || !canManage || action.busy) return;
    const text = (isInternal ? internalNote : publicReply).trim();
    if (!text) return;
    setFeedback('');
    void action.run(
      async () => {
        await action.send<SupportTicketMessage>(
          `/support-tickets/${encodeURIComponent(detail.id)}/messages`,
          {
            method: 'POST',
            body: {
              body: text,
              is_internal_note: isInternal,
            },
          },
        );
        if (isInternal) {
          setInternalNote('');
          setFeedback('Đã lưu ghi chú nội bộ.');
        } else {
          setPublicReply('');
          setFeedback('Đã gửi phản hồi công khai đến người dùng.');
        }
        detailLoad.reload();
        queueLoad.reload();
      },
      (err) => errorMessage(err),
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Heading
        title="Hỗ trợ & Ticket"
        description="Theo dõi hàng đợi ticket hỗ trợ, SLA xử lý, phản hồi công khai và ghi chú nội bộ."
        aside={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              queueLoad.reload();
              if (selectedId) detailLoad.reload();
            }}
          >
            <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            <span>Làm mới</span>
          </Button>
        }
      />

      {feedback && (
        <Alert
          role="status"
          className="border-emerald-200/80 bg-emerald-50/70 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"
        >
          <IconCheck className="size-4" aria-hidden="true" />
          <AlertDescription className="text-current">{feedback}</AlertDescription>
        </Alert>
      )}

      {action.error && <Notice error>{action.error}</Notice>}

      <Card className="py-4">
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="admin-support-search" className="text-xs text-muted-foreground">
              Tìm kiếm
            </Label>
            <Input
              id="admin-support-search"
              type="search"
              placeholder="Mã ticket, tiêu đề, người gửi…"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="admin-support-status" className="text-xs text-muted-foreground">
              Trạng thái
            </Label>
            <AdminSelect
              id="admin-support-status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="">Tất cả trạng thái</option>
              {(Object.keys(TICKET_STATUS_LABELS) as SupportTicketStatus[]).map((status) => (
                <option key={status} value={status}>
                  {TICKET_STATUS_LABELS[status]}
                </option>
              ))}
            </AdminSelect>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="admin-support-category" className="text-xs text-muted-foreground">
              Danh mục
            </Label>
            <AdminSelect
              id="admin-support-category"
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
            >
              <option value="">Tất cả danh mục</option>
              {(Object.keys(TICKET_CATEGORY_LABELS) as SupportCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {TICKET_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </AdminSelect>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="admin-support-assignee" className="text-xs text-muted-foreground">
              Người phụ trách
            </Label>
            <AdminSelect
              id="admin-support-assignee"
              value={assignedFilter}
              onChange={(event) => setAssignedFilter(event.target.value)}
            >
              <option value="">Tất cả nhân sự</option>
              <option value={user.id}>Được gán cho tôi</option>
              {adminChoices
                .filter((a) => a.id !== user.id)
                .map((admin) => (
                  <option key={admin.id} value={admin.id}>
                    {admin.display_name}
                  </option>
                ))}
            </AdminSelect>
          </div>
        </CardContent>
      </Card>

      {queueLoad.result.state !== 'ready' ? (
        <LoadState
          {...(queueLoad.result.state === 'error' && {
            message: queueLoad.result.message,
            retry: queueLoad.reload,
          })}
        />
      ) : tickets.length === 0 ? (
        <Empty>Không có yêu cầu hỗ trợ nào khớp bộ lọc hiện tại.</Empty>
      ) : (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
          <Card className="flex min-w-0 flex-col gap-0 overflow-hidden py-0">
            <CardHeader className="border-b border-border px-4 py-3">
              <CardTitle className="text-base">Hàng đợi Ticket ({tickets.length})</CardTitle>
            </CardHeader>
            <CardContent className="flex max-h-[680px] flex-col divide-y divide-border overflow-y-auto p-0">
              {tickets.map((ticket) => {
                const active = ticket.id === selectedId;
                const overdue =
                  ticket.status !== 'resolved' &&
                  ticket.status !== 'closed' &&
                  Date.parse(ticket.sla_due_at) < Date.now();
                return (
                  <button
                    key={ticket.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(ticket.id);
                      action.clearError();
                    }}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'flex w-full cursor-pointer flex-col gap-1.5 px-4 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                      active && 'bg-muted/80',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-muted-foreground">
                        {ticket.ticket_code}
                      </span>
                      <div className="flex items-center gap-1">
                        {overdue && <Badge variant="danger">Quá SLA</Badge>}
                        <Badge variant={TICKET_STATUS_VARIANT[ticket.status]}>
                          {TICKET_STATUS_LABELS[ticket.status]}
                        </Badge>
                      </div>
                    </div>
                    <strong className="line-clamp-2 text-sm font-semibold text-foreground">
                      {ticket.subject}
                    </strong>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        {ticket.requester_name} (
                        {ticket.requester_role === 'student' ? 'Học viên' : 'Giáo viên'})
                      </span>
                      <Badge variant={TICKET_PRIORITY_VARIANT[ticket.priority]}>
                        {TICKET_PRIORITY_LABELS[ticket.priority]}
                      </Badge>
                    </div>
                  </button>
                );
              })}
            </CardContent>
          </Card>

          <Card className="flex min-w-0 flex-col gap-0 overflow-hidden py-0">
            {!selectedId || detailLoad.result.state === 'loading' ? (
              <CardContent className="p-6">
                <LoadState />
              </CardContent>
            ) : detailLoad.result.state === 'error' ? (
              <CardContent className="p-6">
                <LoadState message={detailLoad.result.message} retry={detailLoad.reload} />
              </CardContent>
            ) : !detail ? (
              <CardContent className="p-6">
                <Empty>Chọn một ticket để xử lý.</Empty>
              </CardContent>
            ) : (
              <>
                <CardHeader className="flex flex-col gap-3 border-b border-border px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <IconLifebuoy size={18} stroke={1.75} aria-hidden="true" />
                      <span className="font-mono text-xs font-semibold text-muted-foreground">
                        {detail.ticket_code}
                      </span>
                      <Badge variant={TICKET_STATUS_VARIANT[detail.status]}>
                        {TICKET_STATUS_LABELS[detail.status]}
                      </Badge>
                      <Badge variant={TICKET_PRIORITY_VARIANT[detail.priority]}>
                        {TICKET_PRIORITY_LABELS[detail.priority]}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
                        <IconClock size={14} stroke={1.75} aria-hidden="true" />
                        SLA: {calendarDate(detail.sla_due_at)} · {timeLabel(detail.sla_due_at)}
                      </span>
                      {canManage && detail.assigned_to !== user.id && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={action.busy}
                          onClick={handleClaim}
                        >
                          <IconUserCheck
                            data-icon="inline-start"
                            stroke={1.75}
                            aria-hidden="true"
                          />
                          <span>Nhận xử lý</span>
                        </Button>
                      )}
                    </div>
                  </div>
                  <CardTitle className="text-lg">{detail.subject}</CardTitle>
                  <p className="text-xs text-muted-foreground">
                    Người gửi: <strong>{detail.requester_name}</strong> (
                    {detail.requester_role === 'student' ? 'Học viên' : 'Giáo viên'}) · Danh mục:{' '}
                    {TICKET_CATEGORY_LABELS[detail.category]}
                    {detail.assigned_to_name ? ` · Phụ trách: ${detail.assigned_to_name}` : ''}
                  </p>

                  {canManage && (
                    <form
                      onSubmit={handleSaveMeta}
                      className="grid gap-3 rounded-xl border border-border bg-muted/40 p-3 sm:grid-cols-2 sm:items-end 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.25fr)_auto]"
                    >
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="ticket-edit-status" className="text-xs">
                          Trạng thái
                        </Label>
                        <AdminSelect
                          id="ticket-edit-status"
                          value={editStatus}
                          onChange={(event) =>
                            setEditStatus(event.target.value as SupportTicketStatus)
                          }
                        >
                          {(Object.keys(TICKET_STATUS_LABELS) as SupportTicketStatus[]).map((s) => (
                            <option key={s} value={s}>
                              {TICKET_STATUS_LABELS[s]}
                            </option>
                          ))}
                        </AdminSelect>
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="ticket-edit-priority" className="text-xs">
                          Ưu tiên
                        </Label>
                        <AdminSelect
                          id="ticket-edit-priority"
                          value={editPriority}
                          onChange={(event) =>
                            setEditPriority(event.target.value as SupportTicketPriority)
                          }
                        >
                          {(Object.keys(TICKET_PRIORITY_LABELS) as SupportTicketPriority[]).map(
                            (p) => (
                              <option key={p} value={p}>
                                {TICKET_PRIORITY_LABELS[p]}
                              </option>
                            ),
                          )}
                        </AdminSelect>
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="ticket-edit-assignee" className="text-xs">
                          Phụ trách
                        </Label>
                        <AdminSelect
                          id="ticket-edit-assignee"
                          value={editAssignedTo}
                          onChange={(event) => setEditAssignedTo(event.target.value)}
                        >
                          <option value="">Chưa phân công</option>
                          {adminChoices.map((admin) => (
                            <option key={admin.id} value={admin.id}>
                              {admin.display_name}
                            </option>
                          ))}
                        </AdminSelect>
                      </div>
                      <Button type="submit" size="sm" disabled={action.busy}>
                        Cập nhật
                      </Button>
                    </form>
                  )}
                </CardHeader>

                <CardContent className="flex flex-col gap-5 p-5">
                  <div className="flex flex-col gap-3">
                    {detail.messages.map((msg) => {
                      const isInternal = msg.is_internal_note;
                      const isRequester = msg.author_id === detail.requester_id;
                      return (
                        <div
                          key={msg.id}
                          className={cn(
                            'rounded-xl border px-4 py-3 text-sm',
                            isInternal
                              ? 'border-amber-300/90 bg-amber-50/80 dark:border-amber-500/40 dark:bg-amber-500/10'
                              : isRequester
                                ? 'border-border bg-card'
                                : 'border-emerald-200/80 bg-emerald-50/50 dark:border-emerald-500/30 dark:bg-emerald-500/10',
                          )}
                        >
                          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2">
                              <strong className="font-semibold text-foreground">
                                {msg.author_name}
                              </strong>
                              {isInternal && (
                                <Badge variant="warning" className="gap-1">
                                  <IconLock size={11} stroke={2} aria-hidden="true" />
                                  Ghi chú nội bộ
                                </Badge>
                              )}
                            </div>
                            <span className="text-muted-foreground tabular-nums">
                              {calendarDate(msg.created_at)} · {timeLabel(msg.created_at)}
                            </span>
                          </div>
                          <p className="whitespace-pre-wrap break-words text-foreground">
                            {msg.body}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  {canManage && (
                    <Tabs
                      value={composerTab}
                      onValueChange={(value) => setComposerTab(value as 'public' | 'internal')}
                      className="border-t border-border pt-4"
                    >
                      <TabsList>
                        <TabsTrigger value="public">Trả lời người dùng</TabsTrigger>
                        <TabsTrigger value="internal">Ghi chú nội bộ</TabsTrigger>
                      </TabsList>

                      <TabsContent value="public" className="mt-3 flex flex-col gap-3">
                        <p className="text-xs text-muted-foreground">
                          Phản hồi này sẽ hiển thị trực tiếp cho{' '}
                          {detail.requester_role === 'student' ? 'học viên' : 'giáo viên'} và gửi
                          thông báo qua hệ thống.
                        </p>
                        <Label htmlFor="admin-public-reply">Nội dung trả lời công khai</Label>
                        <Textarea
                          id="admin-public-reply"
                          rows={3}
                          maxLength={4000}
                          placeholder="Nhập phản hồi gửi tới người dùng…"
                          value={publicReply}
                          onChange={(event) => setPublicReply(event.target.value)}
                        />
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            disabled={action.busy || !publicReply.trim()}
                            onClick={() => handleSendMessage(false)}
                          >
                            <IconSend data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                            <span>{action.busy ? 'Đang gửi…' : 'Gửi phản hồi'}</span>
                          </Button>
                        </div>
                      </TabsContent>

                      <TabsContent value="internal" className="mt-3 flex flex-col gap-3">
                        <Alert className="border-amber-300/80 bg-amber-50/70 text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                          <IconLock className="size-4" aria-hidden="true" />
                          <AlertDescription className="text-current">
                            Chỉ hiển thị cho quản trị viên — Học viên và giáo viên không thấy ghi
                            chú này.
                          </AlertDescription>
                        </Alert>
                        <Label htmlFor="admin-internal-note">Nội dung ghi chú nội bộ</Label>
                        <Textarea
                          id="admin-internal-note"
                          rows={3}
                          maxLength={4000}
                          placeholder="Ghi nhận kết quả kiểm tra hoặc bàn giao nội bộ…"
                          value={internalNote}
                          onChange={(event) => setInternalNote(event.target.value)}
                        />
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={action.busy || !internalNote.trim()}
                            onClick={() => handleSendMessage(true)}
                          >
                            <IconLock data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                            <span>{action.busy ? 'Đang lưu…' : 'Lưu ghi chú nội bộ'}</span>
                          </Button>
                        </div>
                      </TabsContent>
                    </Tabs>
                  )}
                </CardContent>
              </>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
