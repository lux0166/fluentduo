import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  IconCheck,
  IconDownload,
  IconExternalLink,
  IconMessageCircle,
  IconPaperclip,
  IconRefresh,
  IconSearch,
  IconSend,
  IconX,
} from '@tabler/icons-react';
import { isSessionLogoutInProgress, request, useAction, useLoad } from './api';
import type { Output, User } from './api';
import { uploadChatAttachment, type LearningAttachmentView } from './classroom-booking-api';
import { errorCode, errorMessage } from './copy';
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
type EnrollmentStatusView = Pick<Output<'/api/v1/enrollments/{id}'>, 'id' | 'status'>;

const POLL_INTERVAL_MS = 10_000;

const unreadChatListeners = new Set<() => void>();

export function notifyUnreadChatChanged(): void {
  unreadChatListeners.forEach((listener) => listener());
}

export function subscribeUnreadChatChanged(listener: () => void): () => void {
  unreadChatListeners.add(listener);
  return () => {
    unreadChatListeners.delete(listener);
  };
}

export function applyChatReadReceipt<
  T extends { thread_id: string; sender_id: string; read_at: string | null },
>(messages: readonly T[], receipt: { thread_id: string; reader_id: string; read_at: string }): T[] {
  if (!receipt.thread_id || !receipt.reader_id || !receipt.read_at) {
    return [...messages];
  }
  return messages.map((msg) => {
    if (
      msg.thread_id === receipt.thread_id &&
      msg.sender_id !== receipt.reader_id &&
      msg.read_at === null
    ) {
      return { ...msg, read_at: receipt.read_at };
    }
    return msg;
  });
}

export function chatAttachmentUrls(attachmentId: string): {
  contentUrl: string;
  downloadUrl: string;
} {
  const encoded = encodeURIComponent(attachmentId);
  return {
    contentUrl: `/api/v1/attachments/${encoded}/content`,
    downloadUrl: `/api/v1/attachments/${encoded}/content?download=1`,
  };
}

export function formatUnreadBadgeCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '';
  const floored = Math.floor(count);
  return floored > 99 ? '99+' : String(floored);
}

function formatAttachmentSize(sizeBytes: number): string {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return '';
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`;
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ChatWorkspace({ user, role }: { user: User; role: 'student' | 'teacher' }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedThreadId = searchParams.get('thread') ?? '';
  const requestedEnrollmentId = searchParams.get('ho-so') ?? '';

  const [selectedId, setSelectedId] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState('');
  const [draft, setDraft] = useState('');
  const [olderMessages, setOlderMessages] = useState<ChatMessage[]>([]);
  const [optimisticMessages, setOptimisticMessages] = useState<ChatMessage[]>([]);
  const [olderCursor, setOlderCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<LearningAttachmentView | null>(null);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [attachmentError, setAttachmentError] = useState('');
  const [attachmentMetaById, setAttachmentMetaById] = useState<
    Record<string, LearningAttachmentView>
  >({});
  const [readReceipts, setReadReceipts] = useState<
    Array<{ thread_id: string; reader_id: string; read_at: string }>
  >([]);
  const [closedEnrollments, setClosedEnrollments] = useState<Record<string, boolean>>({});

  const action = useAction();
  const markReadInFlight = useRef<string>('');
  const lastMarkedSnapshot = useRef<string>('');
  const messageLogRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastScrolledKeyRef = useRef<string>('');
  const loadingOlderRef = useRef(false);
  const recentSentIdsRef = useRef<Map<string, number>>(new Map());
  const threadsReloadTimerRef = useRef<number | null>(null);
  const messagesReloadTimerRef = useRef<number | null>(null);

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
    setOptimisticMessages([]);
    setOlderCursor(null);
    setPendingAttachment(null);
    setAttachmentError('');
    setReadReceipts([]);
    lastScrolledKeyRef.current = '';
  }, [selectedId]);

  const enrollmentLoad = useLoad(
    selectedThread ? `chat-enrollment:${selectedThread.enrollment_id}` : '',
    async (signal) => {
      if (!selectedThread) return null;
      try {
        return await request<EnrollmentStatusView>(
          `/enrollments/${encodeURIComponent(selectedThread.enrollment_id)}`,
          { signal },
        );
      } catch (caught) {
        if (signal.aborted) throw caught;
        return null;
      }
    },
    { retainOnReload: true },
  );

  const isEnrollmentClosed = Boolean(
    selectedThread &&
    (closedEnrollments[selectedThread.enrollment_id] ||
      (enrollmentLoad.result.state === 'ready' &&
        enrollmentLoad.result.data?.id === selectedThread.enrollment_id &&
        enrollmentLoad.result.data?.status === 'closed')),
  );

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

  useEffect(
    () => () => {
      if (threadsReloadTimerRef.current !== null) {
        window.clearTimeout(threadsReloadTimerRef.current);
      }
      if (messagesReloadTimerRef.current !== null) {
        window.clearTimeout(messagesReloadTimerRef.current);
      }
    },
    [],
  );

  const scheduleThreadsReload = useCallback(
    (delayMs = 180) => {
      if (isSessionLogoutInProgress()) return;
      if (threadsReloadTimerRef.current !== null) {
        window.clearTimeout(threadsReloadTimerRef.current);
      }
      threadsReloadTimerRef.current = window.setTimeout(() => {
        threadsReloadTimerRef.current = null;
        if (!isSessionLogoutInProgress()) reloadThreads();
      }, delayMs);
    },
    [reloadThreads],
  );

  const scheduleMessagesReload = useCallback(
    (delayMs = 180) => {
      if (isSessionLogoutInProgress()) return;
      if (messagesReloadTimerRef.current !== null) {
        window.clearTimeout(messagesReloadTimerRef.current);
      }
      messagesReloadTimerRef.current = window.setTimeout(() => {
        messagesReloadTimerRef.current = null;
        if (!isSessionLogoutInProgress()) reloadMessages();
      }, delayMs);
    },
    [reloadMessages],
  );

  const combinedMessages = useMemo(() => {
    const latest = messagesLoad.result.state === 'ready' ? messagesLoad.result.data.items : [];
    const seen = new Set<string>();
    const merged: ChatMessage[] = [];
    for (const msg of [...latest, ...optimisticMessages, ...olderMessages]) {
      if (seen.has(msg.id)) continue;
      seen.add(msg.id);
      merged.push(msg);
    }
    const sorted = merged.sort(
      (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id),
    );
    return readReceipts.reduce(
      (acc, receipt) => applyChatReadReceipt(acc, receipt),
      sorted as ChatMessage[],
    );
  }, [messagesLoad.result, optimisticMessages, olderMessages, readReceipts]);

  const lastMessageId = combinedMessages.at(-1)?.id ?? '';

  useEffect(() => {
    if (!selectedId || loadingOlderRef.current) return;
    const scrollKey = `${selectedId}:${lastMessageId}:${combinedMessages.length}`;
    if (!lastMessageId || lastScrolledKeyRef.current === scrollKey) return;
    lastScrolledKeyRef.current = scrollKey;
    const node = messageLogRef.current;
    if (node) {
      node.scrollTop = node.scrollHeight;
    }
  }, [selectedId, lastMessageId, combinedMessages.length]);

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
        scheduleThreadsReload(120);
        notifyUnreadChatChanged();
      } catch {
        // Ignore transient read errors during background refresh
      } finally {
        if (markReadInFlight.current === threadId) {
          markReadInFlight.current = '';
        }
      }
    },
    [scheduleThreadsReload],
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

  const handleChatMessageEvent = useEffectEvent((payload: Record<string, unknown>) => {
    if (isSessionLogoutInProgress()) return;
    const now = Date.now();
    for (const [msgId, expiresAt] of recentSentIdsRef.current) {
      if (expiresAt <= now) recentSentIdsRef.current.delete(msgId);
    }
    const eventMessageId = typeof payload.message_id === 'string' ? payload.message_id : '';
    const isOwnEcho = Boolean(eventMessageId && recentSentIdsRef.current.has(eventMessageId));
    scheduleThreadsReload(180);
    if (!isOwnEcho) {
      notifyUnreadChatChanged();
      if (!selectedId || payload.thread_id === selectedId) {
        scheduleMessagesReload(180);
      }
    }
  });

  const handleChatReadEvent = useEffectEvent((payload: Record<string, unknown>) => {
    if (isSessionLogoutInProgress()) return;
    const threadId = typeof payload.thread_id === 'string' ? payload.thread_id : '';
    const readerId = typeof payload.reader_id === 'string' ? payload.reader_id : '';
    const readAt =
      typeof payload.read_at === 'string' && payload.read_at
        ? payload.read_at
        : new Date().toISOString();
    if (threadId && readerId && threadId === selectedId) {
      setReadReceipts((prev) => [
        ...prev,
        { thread_id: threadId, reader_id: readerId, read_at: readAt },
      ]);
      scheduleMessagesReload(220);
    }
    scheduleThreadsReload(220);
    notifyUnreadChatChanged();
  });

  const { connected: sseConnected } = useRealtimeStream(
    {
      'chat.message': handleChatMessageEvent,
      'chat.read': handleChatReadEvent,
    },
    { userId: user.id },
  );

  // 10s polling fallback only when SSE stream is disconnected
  useEffect(() => {
    if (sseConnected) return;
    const timer = window.setInterval(() => {
      if (isSessionLogoutInProgress()) return;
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
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      const page = await request<MessagesPage>(
        `/chat/threads/${encodeURIComponent(selectedId)}/messages?limit=50&cursor=${encodeURIComponent(nextMessagesCursor)}`,
      );
      setOlderMessages((prev) => [...prev, ...page.items]);
      setOlderCursor(page.next_cursor);
    } finally {
      setLoadingOlder(false);
      window.setTimeout(() => {
        loadingOlderRef.current = false;
      }, 0);
    }
  }

  async function handleAttachmentChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !selectedThread || isEnrollmentClosed) return;
    setAttachmentError('');
    setUploadingAttachment(true);
    try {
      const uploaded = await uploadChatAttachment(selectedThread.id, file);
      setPendingAttachment(uploaded);
      setAttachmentMetaById((prev) => ({ ...prev, [uploaded.id]: uploaded }));
    } catch (caught) {
      const code = errorCode(caught);
      if (code === 'ENROLLMENT_CLOSED') {
        setClosedEnrollments((prev) => ({ ...prev, [selectedThread.enrollment_id]: true }));
        setAttachmentError('Hồ sơ học đã đóng nên không thể tải thêm tệp đính kèm.');
      } else if (code === 'R2_STORAGE_DISABLED') {
        setAttachmentError('Tính năng lưu trữ tệp đính kèm chưa được bật trên máy chủ.');
      } else {
        setAttachmentError(errorMessage(caught));
      }
    } finally {
      setUploadingAttachment(false);
    }
  }

  function handleSend(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!selectedThread || isEnrollmentClosed || action.busy || uploadingAttachment) return;
    if (!trimmed && !pendingAttachment) return;
    const bodyText =
      trimmed || `Đã gửi tệp đính kèm: ${pendingAttachment?.file_name ?? 'Tệp đính kèm'}`;
    const attachmentId = pendingAttachment?.id;
    setAttachmentError('');
    void action.run(
      async () => {
        const sent = await action.send<ChatMessage>(
          `/chat/threads/${encodeURIComponent(selectedThread.id)}/messages`,
          {
            method: 'POST',
            body: {
              body: bodyText,
              ...(attachmentId ? { attachment_id: attachmentId } : {}),
            },
          },
          true,
        );
        if (sent?.id) {
          recentSentIdsRef.current.set(sent.id, Date.now() + 5_000);
          setOptimisticMessages((prev) =>
            prev.some((item) => item.id === sent.id) ? prev : [...prev, sent],
          );
        }
        setDraft('');
        setPendingAttachment(null);
        scheduleThreadsReload(180);
        if (!sent?.id) {
          scheduleMessagesReload(180);
        }
      },
      (err) => {
        if (errorCode(err) === 'ENROLLMENT_CLOSED') {
          setClosedEnrollments((prev) => ({ ...prev, [selectedThread.enrollment_id]: true }));
          return 'Hồ sơ học của hội thoại này đã đóng nên không thể gửi thêm tin nhắn.';
        }
        return errorMessage(err);
      },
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
                        'flex min-h-11 w-full cursor-pointer flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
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
                    {sseConnected ? 'Đã kết nối trực tiếp' : 'Cập nhật mỗi 10s'}
                  </Badge>
                </CardHeader>

                <CardContent className="flex flex-1 flex-col justify-between gap-4 p-4">
                  <span id="chat-attachment-new-tab-hint" className="sr-only">
                    Mở tệp đính kèm trong tab mới
                  </span>
                  <div
                    ref={messageLogRef}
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
                        const attachmentMeta = msg.attachment_id
                          ? attachmentMetaById[msg.attachment_id]
                          : undefined;
                        const attachmentUrls = msg.attachment_id
                          ? chatAttachmentUrls(msg.attachment_id)
                          : null;
                        const isImageAttachment = Boolean(
                          attachmentMeta?.mime_type.startsWith('image/'),
                        );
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
                              {attachmentUrls && (
                                <div
                                  className={cn(
                                    'mt-2 flex flex-col gap-2 rounded-lg border px-2.5 py-2 text-xs',
                                    mine
                                      ? 'border-primary-foreground/25 bg-primary-foreground/10 text-primary-foreground'
                                      : 'border-border bg-background/80 text-foreground',
                                  )}
                                >
                                  {isImageAttachment && (
                                    <img
                                      src={attachmentUrls.contentUrl}
                                      alt={attachmentMeta?.file_name ?? 'Ảnh đính kèm'}
                                      className="max-h-48 w-auto rounded-md object-contain"
                                      loading="lazy"
                                    />
                                  )}
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="inline-flex min-w-0 items-center gap-1 font-medium">
                                      <IconPaperclip size={13} stroke={1.75} aria-hidden="true" />
                                      <span className="truncate">
                                        {attachmentMeta?.file_name ?? 'Tệp đính kèm'}
                                      </span>
                                    </span>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <a
                                        href={attachmentUrls.contentUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        aria-describedby="chat-attachment-new-tab-hint"
                                        className="inline-flex items-center gap-1 underline underline-offset-2"
                                      >
                                        <IconExternalLink
                                          size={12}
                                          stroke={1.75}
                                          aria-hidden="true"
                                        />
                                        <span>Xem tệp</span>
                                      </a>
                                      <a
                                        href={attachmentUrls.downloadUrl}
                                        download
                                        className="inline-flex items-center gap-1 underline underline-offset-2"
                                      >
                                        <IconDownload size={12} stroke={1.75} aria-hidden="true" />
                                        <span>Tải xuống</span>
                                      </a>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 px-1 text-[0.7rem] text-muted-foreground tabular-nums">
                              <span>
                                {calendarDate(msg.created_at)} · {timeLabel(msg.created_at)}
                              </span>
                              {mine && msg.read_at && (
                                <span className="inline-flex items-center gap-0.5 text-status-success-fg">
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

                  {isEnrollmentClosed && (
                    <Notice>
                      Hồ sơ học của hội thoại này đã đóng. Bạn vẫn có thể xem lại lịch sử tin nhắn
                      nhưng không thể gửi thêm nội dung mới.
                    </Notice>
                  )}

                  {attachmentError && <Notice error>{attachmentError}</Notice>}
                  {action.error && <Notice error>{action.error}</Notice>}

                  <form
                    onSubmit={handleSend}
                    className="flex flex-col gap-2 border-t border-border pt-3"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      className="sr-only"
                      aria-label="Chọn tệp đính kèm cho tin nhắn"
                      disabled={isEnrollmentClosed || uploadingAttachment || action.busy}
                      onChange={(event) => void handleAttachmentChange(event)}
                    />
                    {pendingAttachment && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-xs">
                        <span className="inline-flex min-w-0 items-center gap-1.5 text-foreground">
                          <IconPaperclip size={14} stroke={1.75} aria-hidden="true" />
                          <span className="truncate font-medium">
                            {pendingAttachment.file_name}
                          </span>
                          {pendingAttachment.size_bytes > 0 && (
                            <span className="shrink-0 text-muted-foreground tabular-nums">
                              ({formatAttachmentSize(pendingAttachment.size_bytes)})
                            </span>
                          )}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="Gỡ tệp đính kèm"
                          onClick={() => setPendingAttachment(null)}
                        >
                          <IconX stroke={1.75} aria-hidden="true" />
                        </Button>
                      </div>
                    )}
                    <label htmlFor="chat-message-input" className="sr-only">
                      Nội dung tin nhắn
                    </label>
                    <Textarea
                      id="chat-message-input"
                      aria-label="Nội dung tin nhắn"
                      rows={2}
                      maxLength={4000}
                      disabled={isEnrollmentClosed}
                      placeholder={
                        isEnrollmentClosed
                          ? 'Hội thoại đã khóa do hồ sơ học đã đóng.'
                          : 'Nhập tin nhắn… (Ctrl + Enter để gửi)'
                      }
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                          event.preventDefault();
                          handleSend(event);
                        }
                      }}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isEnrollmentClosed || uploadingAttachment || action.busy}
                          onClick={() => fileInputRef.current?.click()}
                        >
                          <IconPaperclip
                            data-icon="inline-start"
                            stroke={1.75}
                            aria-hidden="true"
                          />
                          <span>{uploadingAttachment ? 'Đang tải tệp…' : 'Đính kèm tệp'}</span>
                        </Button>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {draft.trim().length}/4000
                        </span>
                      </div>
                      <Button
                        type="submit"
                        disabled={
                          isEnrollmentClosed ||
                          uploadingAttachment ||
                          action.busy ||
                          (!draft.trim() && !pendingAttachment)
                        }
                      >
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
