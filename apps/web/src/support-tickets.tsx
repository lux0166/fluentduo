import { useEffect, useMemo, useRef, useState } from 'react';
import { IconClock, IconLifebuoy, IconPlus, IconRefresh, IconSend } from '@tabler/icons-react';
import { request, useAction, useLoad } from './api';
import type { Enrollment, Input, Output, User } from './api';
import { errorMessage } from './copy';
import { calendarDate, timeLabel } from './dates';
import { cn } from './lib/utils';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { Input as TextInput } from './components/ui/input';
import { NativeSelect } from './components/ui/native-select';
import { Textarea } from './components/ui/textarea';
import { Empty, Field, Heading, LoadState, Modal, Notice } from './ui';
import { useRealtimeStream } from './realtime';

export type SupportTicketPage = Output<'/api/v1/support-tickets'>;
export type SupportTicketSummary = SupportTicketPage['items'][number];
export type SupportTicketDetail = Output<'/api/v1/support-tickets/{id}'>;
export type SupportTicketMessage = Output<'/api/v1/support-tickets/{id}/messages', 'post', 201>;
export type SupportCategory = SupportTicketSummary['category'];
export type SupportTicketStatus = SupportTicketSummary['status'];
export type SupportTicketPriority = SupportTicketSummary['priority'];

export const TICKET_CATEGORY_LABELS: Record<SupportCategory, string> = {
  billing: 'Học phí & Thanh toán',
  scheduling: 'Lịch học & Đổi lịch',
  technical: 'Kỹ thuật & Phòng học',
  teacher_change: 'Đổi giáo viên',
  complaint: 'Khiếu nại / Góp ý',
  other: 'Khác',
};

export const TICKET_STATUS_LABELS: Record<SupportTicketStatus, string> = {
  open: 'Mới tiếp nhận',
  in_progress: 'Đang xử lý',
  waiting_user: 'Chờ phản hồi',
  resolved: 'Đã giải quyết',
  closed: 'Đã đóng',
};

export const TICKET_STATUS_VARIANT: Record<
  SupportTicketStatus,
  'info' | 'warning' | 'secondary' | 'success' | 'outline'
> = {
  open: 'info',
  in_progress: 'warning',
  waiting_user: 'secondary',
  resolved: 'success',
  closed: 'outline',
};

export const TICKET_PRIORITY_LABELS: Record<SupportTicketPriority, string> = {
  low: 'Thấp',
  normal: 'Bình thường',
  high: 'Cao',
  urgent: 'Khẩn cấp',
};

export const TICKET_PRIORITY_VARIANT: Record<
  SupportTicketPriority,
  'outline' | 'secondary' | 'warning' | 'destructive'
> = {
  low: 'outline',
  normal: 'secondary',
  high: 'warning',
  urgent: 'destructive',
};

/**
 * Keep the currently selected ticket stable while a newly created ticket's list reload is still in flight,
 * preventing an immediate selection reset that aborts the detail fetch.
 */
export function resolveSelectedTicketId(
  tickets: ReadonlyArray<{ id: string }>,
  selectedId: string,
  pendingCreatedId: string | null,
): string {
  if (pendingCreatedId && selectedId === pendingCreatedId) {
    return pendingCreatedId;
  }
  if (tickets.length === 0) return '';
  if (selectedId && tickets.some((ticket) => ticket.id === selectedId)) {
    return selectedId;
  }
  return tickets[0]?.id ?? '';
}

export function SupportTicketsPage({ user, role }: { user: User; role: 'student' | 'teacher' }) {
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [creating, setCreating] = useState(false);

  const [category, setCategory] = useState<SupportCategory>('billing');
  const [priority, setPriority] = useState<SupportTicketPriority>('normal');
  const [enrollmentId, setEnrollmentId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [replyText, setReplyText] = useState('');
  const [feedback, setFeedback] = useState('');

  const listAction = useAction();
  const createAction = useAction();
  const pendingCreatedIdRef = useRef<string | null>(null);

  const listPath = statusFilter
    ? `/support-tickets?limit=50&status=${encodeURIComponent(statusFilter)}`
    : '/support-tickets?limit=50';

  const ticketsLoad = useLoad(
    `support-tickets:${user.id}:${statusFilter}`,
    (signal) => request<SupportTicketPage>(listPath, { signal }),
    { retainOnReload: true },
  );

  const enrollmentsLoad = useLoad(`support-enrollments:${user.id}:${role}`, (signal) =>
    request<{ items: Enrollment[] }>('/enrollments?limit=50', { signal }).catch(() => ({
      items: [] as Enrollment[],
    })),
  );

  const tickets = useMemo(
    () => (ticketsLoad.result.state === 'ready' ? ticketsLoad.result.data.items : []),
    [ticketsLoad.result],
  );

  useEffect(() => {
    const pendingId = pendingCreatedIdRef.current;
    if (pendingId && tickets.some((t) => t.id === pendingId)) {
      pendingCreatedIdRef.current = null;
    }
    const nextId = resolveSelectedTicketId(tickets, selectedId, pendingCreatedIdRef.current);
    if (nextId !== selectedId) {
      setSelectedId(nextId);
    }
  }, [tickets, selectedId]);

  const detailLoad = useLoad(
    selectedId ? `support-ticket-detail:${selectedId}` : 'support-ticket-detail:none',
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
        ticketsLoad.reload();
        if (!selectedId || payload.ticket_id === selectedId) {
          detailLoad.reload();
        }
      },
    },
    { userId: user.id },
  );

  function handleCreateTicket(event: React.FormEvent) {
    event.preventDefault();
    if (!subject.trim() || !body.trim() || createAction.busy) return;
    setFeedback('');
    void createAction.run(
      async () => {
        const payload: Input<'/api/v1/support-tickets'> = {
          category,
          priority,
          subject: subject.trim(),
          body: body.trim(),
          requester_role: role,
          ...(enrollmentId ? { enrollment_id: enrollmentId } : {}),
        };
        const created = await createAction.send<SupportTicketDetail>(
          '/support-tickets',
          { method: 'POST', body: payload },
          true,
        );
        setCreating(false);
        setSubject('');
        setBody('');
        setEnrollmentId('');
        pendingCreatedIdRef.current = created.id;
        const alreadySelected = selectedId === created.id;
        setSelectedId(created.id);
        setFeedback(`Đã tạo yêu cầu hỗ trợ ${created.ticket_code}.`);
        ticketsLoad.reload();
        if (alreadySelected) {
          detailLoad.reload();
        }
      },
      (err) => errorMessage(err),
    );
  }

  function handleReply(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = replyText.trim();
    if (!detail || !trimmed || listAction.busy) return;
    setFeedback('');
    void listAction.run(
      async () => {
        await listAction.send<SupportTicketMessage>(
          `/support-tickets/${encodeURIComponent(detail.id)}/messages`,
          { method: 'POST', body: { body: trimmed, is_internal_note: false } },
        );
        setReplyText('');
        detailLoad.reload();
        ticketsLoad.reload();
      },
      (err) => errorMessage(err),
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Heading
        title="Hỗ trợ & Yêu cầu"
        description="Gửi yêu cầu hỗ trợ đến đội ngũ quản trị và theo dõi phản hồi trực tiếp."
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                ticketsLoad.reload();
                if (selectedId) detailLoad.reload();
              }}
            >
              <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              <span>Làm mới</span>
            </Button>
            <Button
              type="button"
              onClick={() => {
                createAction.clearError();
                setCreating(true);
              }}
            >
              <IconPlus data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              <span>Tạo yêu cầu hỗ trợ</span>
            </Button>
          </div>
        }
      />

      {feedback && <Notice>{feedback}</Notice>}

      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="ticket-status-filter" className="text-xs font-medium text-muted-foreground">
          Trạng thái
        </label>
        <div className="w-56">
          <NativeSelect
            id="ticket-status-filter"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="">Tất cả trạng thái</option>
            {(Object.keys(TICKET_STATUS_LABELS) as SupportTicketStatus[]).map((status) => (
              <option key={status} value={status}>
                {TICKET_STATUS_LABELS[status]}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      {ticketsLoad.result.state !== 'ready' ? (
        <LoadState
          {...(ticketsLoad.result.state === 'error' && {
            message: ticketsLoad.result.message,
            retry: ticketsLoad.reload,
          })}
        />
      ) : tickets.length === 0 ? (
        <Empty
          action={
            <Button type="button" onClick={() => setCreating(true)}>
              Tạo yêu cầu hỗ trợ
            </Button>
          }
        >
          Bạn chưa có yêu cầu hỗ trợ nào.
        </Empty>
      ) : (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
          <Card className="flex min-w-0 flex-col gap-0 overflow-hidden py-0">
            <CardHeader className="border-b border-border px-4 py-3">
              <CardTitle className="text-base">Danh sách yêu cầu ({tickets.length})</CardTitle>
            </CardHeader>
            <CardContent className="flex max-h-[560px] flex-col divide-y divide-border overflow-y-auto p-0">
              {tickets.map((ticket) => {
                const active = ticket.id === selectedId;
                return (
                  <button
                    key={ticket.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(ticket.id);
                      listAction.clearError();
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
                      <Badge variant={TICKET_STATUS_VARIANT[ticket.status]}>
                        {TICKET_STATUS_LABELS[ticket.status]}
                      </Badge>
                    </div>
                    <strong className="line-clamp-2 text-sm font-semibold text-foreground">
                      {ticket.subject}
                    </strong>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{TICKET_CATEGORY_LABELS[ticket.category]}</span>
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
                <Empty>Chọn một yêu cầu để xem chi tiết.</Empty>
              </CardContent>
            ) : (
              <>
                <CardHeader className="flex flex-col gap-2 border-b border-border px-5 py-4">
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
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
                      <IconClock size={14} stroke={1.75} aria-hidden="true" />
                      Thời hạn phản hồi: {calendarDate(detail.sla_due_at)} ·{' '}
                      {timeLabel(detail.sla_due_at)}
                    </span>
                  </div>
                  <CardTitle className="text-lg">{detail.subject}</CardTitle>
                  <p className="text-xs text-muted-foreground">
                    Phân loại: {TICKET_CATEGORY_LABELS[detail.category]}
                    {detail.assigned_to_name ? ` · Phụ trách: ${detail.assigned_to_name}` : ''}
                  </p>
                </CardHeader>

                <CardContent className="flex flex-col gap-4 p-5">
                  <div className="flex flex-col gap-3">
                    {detail.messages.map((msg) => {
                      const isMine = msg.author_id === user.id;
                      return (
                        <div
                          key={msg.id}
                          className={cn(
                            'rounded-xl border px-4 py-3 text-sm',
                            isMine
                              ? 'border-border bg-card'
                              : 'border-status-success-border bg-status-success-bg/60',
                          )}
                        >
                          <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                            <strong className="font-semibold text-foreground">
                              {msg.author_name}
                              {!isMine && ' · Hỗ trợ FluentDuo'}
                            </strong>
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

                  {listAction.error && <Notice error>{listAction.error}</Notice>}

                  {detail.status === 'closed' ? (
                    <Notice>
                      Yêu cầu hỗ trợ này đã đóng. Nếu bạn cần hỗ trợ thêm, hãy tạo yêu cầu mới.
                    </Notice>
                  ) : (
                    <form
                      onSubmit={handleReply}
                      className="flex flex-col gap-3 border-t border-border pt-4"
                    >
                      <label
                        htmlFor="ticket-reply-input"
                        className="text-sm font-medium text-foreground"
                      >
                        Phản hồi thêm
                      </label>
                      <Textarea
                        id="ticket-reply-input"
                        rows={3}
                        maxLength={4000}
                        placeholder="Nhập nội dung phản hồi cho đội ngũ hỗ trợ…"
                        value={replyText}
                        onChange={(event) => setReplyText(event.target.value)}
                      />
                      <div className="flex justify-end">
                        <Button type="submit" disabled={listAction.busy || !replyText.trim()}>
                          <IconSend data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                          <span>{listAction.busy ? 'Đang gửi…' : 'Gửi phản hồi'}</span>
                        </Button>
                      </div>
                    </form>
                  )}
                </CardContent>
              </>
            )}
          </Card>
        </div>
      )}

      {creating && (
        <Modal
          title="Tạo yêu cầu hỗ trợ"
          busy={createAction.busy}
          close={() => setCreating(false)}
          initialFocusId="ticket-subject"
        >
          <form className="grid gap-4" onSubmit={handleCreateTicket}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="ticket-category" label="Danh mục">
                <NativeSelect
                  id="ticket-category"
                  value={category}
                  onChange={(event) => setCategory(event.target.value as SupportCategory)}
                >
                  {(Object.keys(TICKET_CATEGORY_LABELS) as SupportCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {TICKET_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="ticket-priority" label="Mức độ ưu tiên">
                <NativeSelect
                  id="ticket-priority"
                  value={priority}
                  onChange={(event) => setPriority(event.target.value as SupportTicketPriority)}
                >
                  {(Object.keys(TICKET_PRIORITY_LABELS) as SupportTicketPriority[]).map((p) => (
                    <option key={p} value={p}>
                      {TICKET_PRIORITY_LABELS[p]}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>

            {enrollmentsLoad.result.state === 'ready' &&
              enrollmentsLoad.result.data.items.length > 0 && (
                <Field id="ticket-enrollment" label="Hồ sơ học liên quan (tùy chọn)">
                  <NativeSelect
                    id="ticket-enrollment"
                    value={enrollmentId}
                    onChange={(event) => setEnrollmentId(event.target.value)}
                  >
                    <option value="">Không gắn hồ sơ cụ thể</option>
                    {enrollmentsLoad.result.data.items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.course_title_snapshot}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              )}

            <Field id="ticket-subject" label="Tiêu đề">
              <TextInput
                id="ticket-subject"
                required
                maxLength={200}
                placeholder="Tóm tắt ngắn gọn vấn đề bạn gặp phải"
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
              />
            </Field>

            <Field id="ticket-body" label="Mô tả chi tiết">
              <Textarea
                id="ticket-body"
                required
                rows={4}
                maxLength={4000}
                placeholder="Mô tả rõ tình huống, mã giao dịch hoặc thời gian buổi học liên quan…"
                value={body}
                onChange={(event) => setBody(event.target.value)}
              />
            </Field>

            {createAction.error && <Notice error>{createAction.error}</Notice>}

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={createAction.busy}
                onClick={() => setCreating(false)}
              >
                Hủy
              </Button>
              <Button type="submit" disabled={createAction.busy || !subject.trim() || !body.trim()}>
                {createAction.busy ? 'Đang gửi…' : 'Gửi yêu cầu'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
