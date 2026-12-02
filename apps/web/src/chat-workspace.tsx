import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  IconCheck,
  IconMessageCircle,
  IconRefresh,
  IconSearch,
  IconSend,
} from '@tabler/icons-react';
import { request, useAction, useLoad } from './api';
import type { Output, User } from './api';
import { errorMessage } from './copy';
import { calendarDate, timeLabel } from './dates';
import { cn } from './lib/utils';
import { useRealtimeStream } from './realtime';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { Input } from './components/ui/input';
import { Textarea } from './components/ui/textarea';
import { Empty, Heading, LoadState, Notice } from './ui';

type ThreadsPage = Output<'/api/v1/chat/threads'>;
type ChatThread = ThreadsPage['items'][number];
type MessagesPage = Output<'/api/v1/chat/threads/{id}/messages'>;
type ChatMessage = MessagesPage['items'][number];

const POLL_INTERVAL_MS = 10_000;

export function ChatWorkspace({ user, role }: { user: User; role: 'student' | 'teacher' }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedThreadId = searchParams.get('thread') ?? '';
  const requestedEnrollmentId = searchParams.get('ho-so') ?? '';

  const [selectedId, setSelectedId] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState('');
  const [draft, setDraft] = useState('');
  const [olderMessages, setOlderMessages] = useState<ChatMessage[]>([]);
  const [olderCursor, setOlderCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const action = useAction();
  const markReadInFlight = useRef<string>('');
  const lastMarkedSnapshot = useRef<string>('');

  const threadsLoad = useLoad(
    `chat-threads:${user.id}:${role}`,
    (signal) => request<ThreadsPage>('/chat/threads?limit=50', { signal }),
    { retainOnReload: true },
  );
  const reloadThreads = threadsLoad.reload;

  const threads = useMemo(() => {
    const raw = threadsLoad.result.state === 'ready' ? threadsLoad.result.data.items : [];
    return [...raw].sort((a, b) => {
      const aTime = Date.parse(a.last_message_at ?? a.created_at);
      const bTime = Date.parse(b.last_message_at ?? b.created_at);
      return bTime - aTime;
    });
  }, [threadsLoad.result]);

  useEffect(() => {
    if (threads.length === 0) return;
    if (selectedId && threads.some((t) => t.id === selectedId)) return;
    const byThread = requestedThreadId
      ? threads.find((t) => t.id === requestedThreadId)
      : undefined;
    const byEnrollment = requestedEnrollmentId
      ? threads.find((t) => t.enrollment_id === requestedEnrollmentId)
      : undefined;
    const next = byThread ?? byEnrollment ?? threads[0];
    if (next) {
      setSelectedId(next.id);
    }
  }, [threads, selectedId, requestedThreadId, requestedEnrollmentId]);

  const selectedThread: ChatThread | undefined = useMemo(
    () => threads.find((t) => t.id === selectedId),
    [threads, selectedId],
  );

  useEffect(() => {
    setOlderMessages([]);
    setOlderCursor(null);
  }, [selectedId]);

  const messagesLoad = useLoad(
    selectedId ? `chat-messages:${selectedId}` : 'chat-messages:none',
    async (signal) => {
      if (!selectedId) {
        return { items: [], next_cursor: null } satisfies MessagesPage;
      }
      return request<MessagesPage>(
        `/chat/threads/${encodeURIComponent(selectedId)}/messages?limit=50`,
        { signal },
      );
    },
    { retainOnReload: true },
  );
  const reloadMessages = messagesLoad.reload;

  const combinedMessages = useMemo(() => {
    const latest = messagesLoad.result.state === 'ready' ? messagesLoad.result.data.items : [];
    const seen = new Set<string>();
    const merged: ChatMessage[] = [];
    for (const msg of [...latest, ...olderMessages]) {
      if (seen.has(msg.id)) continue;
      seen.add(msg.id);
      merged.push(msg);
    }
    return merged.sort(
      (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id),
    );
  }, [messagesLoad.result, olderMessages]);

  const nextMessagesCursor =
    olderMessages.length > 0
      ? olderCursor
      : messagesLoad.result.state === 'ready'
        ? messagesLoad.result.data.next_cursor
        : null;

  const markSelectedRead = useCallback(
    async (threadId: string) => {
      if (!threadId || markReadInFlight.current === threadId) return;
      markReadInFlight.current = threadId;
      try {
        await request(`/chat/threads/${encodeURIComponent(threadId)}/reads`, { method: 'POST' });
        reloadThreads();
      } catch {
        // Ignore transient read errors during background refresh
      } finally {
        if (markReadInFlight.current === threadId) {
          markReadInFlight.current = '';
        }
      }
    },
    [reloadThreads],
  );

  useEffect(() => {
    if (!selectedThread) return;
    const latestOtherUnread = [...combinedMessages]
      .reverse()
      .find((m) => m.sender_id !== user.id && m.read_at === null);
    if (selectedThread.unread_count === 0 && !latestOtherUnread) return;
    const snapshot = `${selectedThread.id}:${selectedThread.unread_count}:${latestOtherUnread?.id ?? ''}`;
    if (lastMarkedSnapshot.current === snapshot) return;
    lastMarkedSnapshot.current = snapshot;
    void markSelectedRead(selectedThread.id);
  }, [selectedThread, combinedMessages, user.id, markSelectedRead]);

  const { connected: sseConnected } = useRealtimeStream(
    {
      'chat.message': (payload) => {
        reloadThreads();
        if (!selectedId || payload.thread_id === selectedId) {
          reloadMessages();
        }
      },
    },
    { userId: user.id },
  );

  // 10s polling fallback only when SSE stream is disconnected
  useEffect(() => {
    if (sseConnected) return;
    const timer = window.setInterval(() => {
      reloadThreads();
      if (selectedId) {
        reloadMessages();
      }
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [sseConnected, selectedId, reloadThreads, reloadMessages]);

  const filteredThreads = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter((t) => {
      const counterpart = role === 'student' ? t.teacher_name : t.student_name;
      return counterpart.toLowerCase().includes(q) || t.course_title.toLowerCase().includes(q);
    });
  }, [threads, searchTerm, role]);

  function selectThread(thread: ChatThread) {
    setSelectedId(thread.id);
    action.clearError();
    const next = new URLSearchParams(searchParams);
    next.set('thread', thread.id);
    setSearchParams(next, { replace: true });
  }

  async function handleLoadOlder() {
    if (!selectedId || !nextMessagesCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await request<MessagesPage>(
        `/chat/threads/${encodeURIComponent(selectedId)}/messages?limit=50&cursor=${encodeURIComponent(nextMessagesCursor)}`,
      );
      setOlderMessages((prev) => [...prev, ...page.items]);
      setOlderCursor(page.next_cursor);
    } finally {
      setLoadingOlder(false);
    }
  }

  function handleSend(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!selectedThread || !trimmed || action.busy) return;
    void action.run(
      async () => {
        await action.send<ChatMessage>(
          `/chat/threads/${encodeURIComponent(selectedThread.id)}/messages`,
          { method: 'POST', body: { body: trimmed } },
          true,
        );
        setDraft('');
        messagesLoad.reload();
        threadsLoad.reload();
      },
      (err) => errorMessage(err),
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Heading
        title="Tin nhắn 1-1"
        description={
          role === 'student'
            ? 'Trao đổi trực tiếp với giáo viên phụ trách lộ trình hoặc giáo viên đứng lớp.'
            : 'Nhắn tin trực tiếp với học viên trong các khóa học và buổi học bạn phụ trách.'
        }
        aside={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              threadsLoad.reload();
              if (selectedId) messagesLoad.reload();
            }}
          >
            <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            <span>Làm mới</span>
          </Button>
        }
      />

      {threadsLoad.result.state !== 'ready' ? (
        <LoadState
          {...(threadsLoad.result.state === 'error' && {
            message: threadsLoad.result.message,
            retry: threadsLoad.reload,
          })}
        />
      ) : threads.length === 0 ? (
        <Empty>
          Chưa có cuộc hội thoại nào. Cuộc hội thoại sẽ tự động mở khi bạn có hồ sơ học hoặc buổi
          học 1-1 đang hoạt động.
        </Empty>
      ) : (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
          <Card className="flex min-w-0 flex-col gap-0 overflow-hidden py-0">
            <CardHeader className="border-b border-border px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base">Hội thoại ({threads.length})</CardTitle>
              </div>
              <div className="relative mt-2">
                <IconSearch
                  size={15}
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  aria-label="Tìm kiếm hội thoại"
                  placeholder={role === 'student' ? 'Tìm tên giáo viên…' : 'Tìm tên học viên…'}
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  className="pl-8"
                />
              </div>
            </CardHeader>
            <CardContent className="flex max-h-[540px] flex-col divide-y divide-border overflow-y-auto p-0">
              {filteredThreads.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">
                  Không tìm thấy hội thoại phù hợp.
                </p>
              ) : (
                filteredThreads.map((thread) => {
                  const counterpart =
                    role === 'student' ? thread.teacher_name : thread.student_name;
                  const active = thread.id === selectedId;
                  return (
                    <button
                      key={thread.id}
                      type="button"
                      onClick={() => selectThread(thread)}
                      aria-current={active ? 'true' : undefined}
                      className={cn(
                        'flex w-full cursor-pointer flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                        active && 'bg-muted/80',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="truncate text-sm font-semibold text-foreground">
                          {counterpart}
                        </strong>
                        {thread.unread_count > 0 && (
                          <Badge variant="default" className="shrink-0 tabular-nums">
                            {thread.unread_count}
                          </Badge>
                        )}
                      </div>
                      <span className="truncate text-xs text-muted-foreground">
                        {thread.course_title}
                      </span>
                      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span className="truncate">
                          {thread.last_message_body ?? 'Chưa có tin nhắn'}
                        </span>
                        {thread.last_message_at && (
                          <span className="shrink-0 tabular-nums">
                            {timeLabel(thread.last_message_at)}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </CardContent>
          </Card>

          <Card className="flex min-h-[460px] min-w-0 flex-col gap-0 overflow-hidden py-0">
            {!selectedThread ? (
              <CardContent className="flex flex-1 items-center justify-center p-6">
                <Empty>Chọn một hội thoại ở cột bên trái để bắt đầu nhắn tin.</Empty>
              </CardContent>
            ) : (
              <>
                <CardHeader className="flex flex-row items-center justify-between gap-3 border-b border-border px-4 py-3">
                  <div className="min-w-0">
                    <CardTitle className="flex items-center gap-2 truncate text-base">
                      <IconMessageCircle size={18} stroke={1.75} aria-hidden="true" />
                      <span className="truncate">
                        {role === 'student'
                          ? selectedThread.teacher_name
                          : selectedThread.student_name}
                      </span>
                    </CardTitle>
                    <p className="truncate text-xs text-muted-foreground">
                      {selectedThread.course_title}
                    </p>
                  </div>
                  <Badge variant="outline" className="shrink-0 text-xs">
                    {sseConnected ? 'Trực tuyến (SSE)' : 'Cập nhật mỗi 10s'}
                  </Badge>
                </CardHeader>

                <CardContent className="flex flex-1 flex-col justify-between gap-4 p-4">
                  <div
                    className="flex max-h-[420px] flex-col gap-3 overflow-y-auto pr-1"
                    role="log"
                    aria-label="Lịch sử tin nhắn"
                  >
                    {nextMessagesCursor && (
                      <div className="flex justify-center">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={loadingOlder}
                          onClick={() => void handleLoadOlder()}
                        >
                          {loadingOlder ? 'Đang tải…' : 'Tải tin nhắn cũ hơn'}
                        </Button>
                      </div>
                    )}

                    {messagesLoad.result.state === 'loading' && combinedMessages.length === 0 ? (
                      <LoadState />
                    ) : messagesLoad.result.state === 'error' ? (
                      <LoadState
                        message={messagesLoad.result.message}
                        retry={messagesLoad.reload}
                      />
                    ) : combinedMessages.length === 0 ? (
                      <div className="py-8 text-center text-sm text-muted-foreground">
                        Hãy gửi tin nhắn đầu tiên để trao đổi với{' '}
                        {role === 'student' ? 'giáo viên' : 'học viên'}.
                      </div>
                    ) : (
                      combinedMessages.map((msg) => {
                        const mine = msg.sender_id === user.id;
                        return (
                          <div
                            key={msg.id}
                            className={cn(
                              'flex flex-col gap-1',
                              mine ? 'items-end' : 'items-start',
                            )}
                          >
                            <div
                              className={cn(
                                'max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words shadow-2xs',
                                mine
                                  ? 'bg-primary text-primary-foreground'
                                  : 'border border-border bg-muted/60 text-foreground',
                              )}
                            >
                              {!mine && (
                                <p className="mb-1 text-xs font-semibold opacity-80">
                                  {msg.sender_name}
                                </p>
                              )}
                              <p>{msg.body}</p>
                            </div>
                            <div className="flex items-center gap-1.5 px-1 text-[0.7rem] text-muted-foreground tabular-nums">
                              <span>
                                {calendarDate(msg.created_at)} · {timeLabel(msg.created_at)}
                              </span>
                              {mine && msg.read_at && (
                                <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400">
                                  <IconCheck size={12} stroke={2} aria-hidden="true" />
                                  Đã xem
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {action.error && <Notice error>{action.error}</Notice>}

                  <form
                    onSubmit={handleSend}
                    className="flex flex-col gap-2 border-t border-border pt-3"
                  >
                    <label htmlFor="chat-message-input" className="sr-only">
                      Nội dung tin nhắn
                    </label>
                    <Textarea
                      id="chat-message-input"
                      aria-label="Nội dung tin nhắn"
                      rows={2}
                      maxLength={4000}
                      placeholder="Nhập tin nhắn… (Ctrl + Enter để gửi)"
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                          event.preventDefault();
                          handleSend(event);
                        }
                      }}
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {draft.trim().length}/4000
                      </span>
                      <Button type="submit" disabled={action.busy || !draft.trim()}>
                        <IconSend data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                        <span>{action.busy ? 'Đang gửi…' : 'Gửi tin nhắn'}</span>
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
