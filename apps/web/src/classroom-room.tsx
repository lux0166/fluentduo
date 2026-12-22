import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  IconBook,
  IconCamera,
  IconCameraOff,
  IconChalkboard,
  IconChevronDown,
  IconChevronUp,
  IconClipboardList,
  IconClock,
  IconExternalLink,
  IconLogout,
  IconMessageCircle,
  IconMicrophone,
  IconMicrophoneOff,
  IconMoon,
  IconNotes,
  IconPhoneOff,
  IconRefresh,
  IconScreenShare,
  IconScreenShareOff,
  IconSend,
  IconSun,
  IconUser,
  IconVideo,
  IconVolume,
  IconX,
} from '@tabler/icons-react';
import {
  collectPages,
  isSessionLogoutInProgress,
  registerPreLogoutHook,
  request,
  safeHttpsUrl,
  useAction,
  useLoad,
} from './api';
import type { Assignment, Enrollment, Lesson, Output, User } from './api';
import {
  getLessonAttendanceLog,
  issueClassroomToken,
  recordClassroomPresence,
  sendClassroomSignal,
  type ClassroomAttendanceLogResponse,
  type ClassroomTokenResponse,
} from './classroom-booking-api';
import { ClassroomAssignmentsPanel } from './classroom-assignments-panel';
import { ClassroomScratchpad } from './classroom-scratchpad';
import {
  attachMediaStreamToVideoElement,
  ClassroomWebRtcController,
  formatLessonTimer,
  isWebRtcSupported,
  playSpeakerTestTone,
  resolveClassroomConnectionMode,
  resolveQuickChatThread,
  type PeerMediaState,
  type WebRtcConnectionStatus,
} from './classroom-webrtc';
import {
  parseWhiteboardDataChannelMessage,
  serializeWhiteboardDataChannelMessage,
  type WhiteboardRealtimeMessage,
} from './classroom-whiteboard-model';
import {
  CLASSROOM_CLOSE_AFTER_END_MS,
  CLASSROOM_OPEN_BEFORE_START_MS,
  computeLivePresenceSeconds,
  formatWaitDurationVi,
  getClassroomWindowState,
} from './classroom-window';
import { errorCode, errorMessage } from './copy';
import { fullDay, timeLabel, timeRange } from './dates';
import { applyLearnerThemeToDocument, useLearnerTheme } from './learner-theme';
import { applyTeacherThemeToDocument, useTeacherTheme } from './teacher-theme';
import { LessonAgendaPanel } from './lesson-agenda';
import { LessonAttachmentsPanel } from './lesson-attachments-panel';
import { LessonNotes } from './lesson-notes';
import { LessonVocabPushPanel, StudentLessonVocabList } from './lesson-vocab-push';
import { LessonPcePanel } from './pce/lesson-pce-panel';
import { useRealtimeStream } from './realtime';
import { getUserInitials } from './components/shell/user-initials';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input as TextInput } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Brand, Empty, LoadState, Notice } from './ui';

const ClassroomWhiteboard = lazy(() =>
  import('./classroom-whiteboard').then((m) => ({ default: m.ClassroomWhiteboard })),
);

type ThreadsPage = Output<'/api/v1/chat/threads'>;
type MessagesPage = Output<'/api/v1/chat/threads/{id}/messages'>;

type StageMode = 'video' | 'whiteboard';
type DrawerKind = 'assignments' | 'scratchpad' | 'tools' | 'chat';
type ToolsTab = 'content' | 'notes' | 'vocab';

const DRAWER_TITLES: Record<DrawerKind, string> = {
  assignments: 'Bài tập',
  scratchpad: 'Bảng chung',
  tools: 'Tài liệu & Nhận xét',
  chat: 'Tin nhắn',
};

function formatCompactDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function isNarrowViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth < 768;
}

export function hasActiveRemoteVideo(
  remoteStream: Pick<MediaStream, 'getVideoTracks'> | null,
  remoteMedia: PeerMediaState,
  remoteMediaKnown = false,
): boolean {
  if (!remoteStream) return false;
  const videoTracks =
    typeof remoteStream.getVideoTracks === 'function' ? remoteStream.getVideoTracks() : [];
  const hasLiveUnmutedVideo = videoTracks.some(
    (track) => track.readyState === 'live' && track.enabled && !track.muted,
  );
  if (!hasLiveUnmutedVideo) return false;
  if (remoteMediaKnown) {
    return remoteMedia.video || remoteMedia.screen;
  }
  return true;
}

export function ClassroomCameraOffOverlay({
  role,
  peerConnected,
  peerName,
  localName,
  remoteMedia,
  localMicEnabled,
  localCamEnabled,
  hideLocalTile = false,
}: {
  role: 'student' | 'teacher';
  peerConnected: boolean;
  peerName: string;
  localName: string;
  remoteMedia: PeerMediaState;
  localMicEnabled: boolean;
  localCamEnabled: boolean;
  hideLocalTile?: boolean;
}) {
  const peerRoleLabel = role === 'teacher' ? 'Học viên' : 'Giáo viên';
  const resolvedPeerName = peerName.trim() || peerRoleLabel;
  const peerInitials = getUserInitials(resolvedPeerName, role === 'teacher' ? 'HV' : 'GV');
  const localInitials = getUserInitials(localName, role === 'teacher' ? 'GV' : 'HV');

  return (
    <>
      <div
        className="flex flex-col items-center gap-3 px-6 text-center"
        data-testid="classroom-camera-off-stage"
      >
        {peerConnected ? (
          <>
            <div
              className="flex size-24 items-center justify-center rounded-full border border-zinc-700 bg-zinc-800 text-2xl font-semibold tracking-wide text-zinc-100"
              aria-hidden="true"
            >
              {peerInitials}
            </div>
            <p className="m-0 text-base font-semibold text-zinc-100">{resolvedPeerName}</p>
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900/90 px-3 py-1 text-zinc-200">
                {remoteMedia.audio ? (
                  <IconMicrophone size={14} stroke={1.75} aria-hidden="true" />
                ) : (
                  <IconMicrophoneOff size={14} stroke={1.75} aria-hidden="true" />
                )}
                <span>{remoteMedia.audio ? 'Micro đang bật' : 'Đã tắt micro'}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900/90 px-3 py-1 text-zinc-300">
                <IconCameraOff size={14} stroke={1.75} aria-hidden="true" />
                <span>Camera đang tắt</span>
              </span>
            </div>
          </>
        ) : (
          <>
            <div
              className="flex size-20 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900 text-zinc-300"
              aria-hidden="true"
            >
              <IconVideo size={28} stroke={1.75} />
            </div>
            <p className="m-0 text-base font-semibold text-zinc-100">
              {role === 'teacher' ? 'Chờ học viên vào lớp' : 'Chờ giáo viên vào lớp'}
            </p>
            <p className="m-0 text-xs text-zinc-400">{resolvedPeerName}</p>
          </>
        )}
      </div>

      {!hideLocalTile && !localCamEnabled && (
        <div
          className="absolute right-3 bottom-3 flex items-center gap-2 rounded-xl border border-zinc-700/80 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-100 shadow-lg"
          data-testid="classroom-local-avatar"
        >
          <span
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-xs font-semibold text-zinc-100"
            aria-hidden="true"
          >
            {localInitials}
          </span>
          <div className="flex flex-col leading-tight">
            <span className="font-medium text-zinc-100">Bạn</span>
            <span className="inline-flex items-center gap-1 text-[11px] text-zinc-300">
              {localMicEnabled ? (
                <IconMicrophone size={12} stroke={1.75} aria-hidden="true" />
              ) : (
                <IconMicrophoneOff size={12} stroke={1.75} aria-hidden="true" />
              )}
              <span>{localMicEnabled ? 'Mic bật' : 'Mic tắt'}</span>
            </span>
          </div>
        </div>
      )}
    </>
  );
}

function ClassroomAccountMenu({
  user,
  role,
  onLogout,
  darkSurface = false,
}: {
  user: User;
  role: 'student' | 'teacher';
  onLogout?: (() => Promise<void>) | undefined;
  darkSurface?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const action = useAction();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const initials = getUserInitials(user.display_name, role === 'teacher' ? 'GV' : 'HV');

  useEffect(() => {
    if (!open) return;
    function handleOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  if (!onLogout) return null;

  return (
    <div ref={containerRef} className="relative">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-testid="classroom-account-menu-btn"
        aria-label="Tài khoản"
        aria-expanded={open}
        aria-haspopup="menu"
        title={user.display_name}
        className={cn(
          'rounded-full',
          darkSurface
            ? 'text-zinc-200 hover:bg-zinc-800 hover:text-zinc-100'
            : 'text-foreground hover:bg-muted',
        )}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span
          className={cn(
            'flex size-8 items-center justify-center rounded-full text-xs font-semibold',
            darkSurface
              ? 'border border-zinc-700 bg-zinc-800 text-zinc-100'
              : 'border border-border bg-muted text-foreground',
          )}
          aria-hidden="true"
        >
          {initials}
        </span>
      </Button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-12 z-50 flex w-56 flex-col gap-2 rounded-xl border border-border bg-card p-3 text-foreground shadow-xl"
        >
          <div className="flex flex-col gap-0.5 border-b border-border pb-2">
            <span className="truncate text-sm font-semibold text-foreground">
              {user.display_name}
            </span>
            <span className="truncate text-xs text-muted-foreground">{user.email}</span>
          </div>
          {action.error && <Notice error>{action.error}</Notice>}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={action.busy}
            className="w-full justify-start text-status-danger-fg hover:bg-status-danger-bg hover:text-status-danger-fg"
            onClick={() => void action.run(onLogout)}
          >
            <IconLogout data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            <span>Đăng xuất</span>
          </Button>
        </div>
      )}
    </div>
  );
}

function QuickLessonChat({
  user,
  enrollmentId,
  lessonTeacherId,
  enrollmentClosed,
}: {
  user: User;
  enrollmentId: string;
  lessonTeacherId: string;
  enrollmentClosed: boolean;
}) {
  const [draft, setDraft] = useState('');
  const [localMessages, setLocalMessages] = useState<MessagesPage['items']>([]);
  const action = useAction();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastMarkedRef = useRef('');
  const recentSentIdsRef = useRef<Map<string, number>>(new Map());
  const threadsTimerRef = useRef<number | null>(null);
  const messagesTimerRef = useRef<number | null>(null);

  const threadsLoad = useLoad(
    `classroom-chat-threads:${user.id}:${enrollmentId}:${lessonTeacherId}`,
    (signal) =>
      isSessionLogoutInProgress()
        ? Promise.resolve({ items: [], next_cursor: null } satisfies ThreadsPage)
        : request<ThreadsPage>('/chat/threads?limit=50', { signal }),
    { retainOnReload: true },
  );

  const thread = useMemo(() => {
    const items =
      threadsLoad.result.state === 'ready' && Array.isArray(threadsLoad.result.data?.items)
        ? threadsLoad.result.data.items
        : [];
    return resolveQuickChatThread(items, enrollmentId, lessonTeacherId);
  }, [threadsLoad.result, enrollmentId, lessonTeacherId]);

  const messagesLoad = useLoad(
    thread ? `classroom-chat-messages:${thread.id}` : 'classroom-chat-messages:none',
    async (signal) => {
      if (!thread || isSessionLogoutInProgress())
        return { items: [], next_cursor: null } satisfies MessagesPage;
      return request<MessagesPage>(
        `/chat/threads/${encodeURIComponent(thread.id)}/messages?limit=30`,
        { signal },
      );
    },
    { retainOnReload: true },
  );
  const reloadThreads = threadsLoad.reload;
  const reloadMessages = messagesLoad.reload;

  useEffect(
    () => () => {
      if (threadsTimerRef.current !== null) window.clearTimeout(threadsTimerRef.current);
      if (messagesTimerRef.current !== null) window.clearTimeout(messagesTimerRef.current);
    },
    [],
  );

  const scheduleQuickReload = useCallback(
    (which: 'both' | 'threads' | 'messages', delayMs = 180) => {
      if (isSessionLogoutInProgress()) return;
      if (which === 'both' || which === 'threads') {
        if (threadsTimerRef.current !== null) window.clearTimeout(threadsTimerRef.current);
        threadsTimerRef.current = window.setTimeout(() => {
          threadsTimerRef.current = null;
          if (!isSessionLogoutInProgress()) reloadThreads();
        }, delayMs);
      }
      if (which === 'both' || which === 'messages') {
        if (messagesTimerRef.current !== null) window.clearTimeout(messagesTimerRef.current);
        messagesTimerRef.current = window.setTimeout(() => {
          messagesTimerRef.current = null;
          if (!isSessionLogoutInProgress()) reloadMessages();
        }, delayMs);
      }
    },
    [reloadThreads, reloadMessages],
  );

  useRealtimeStream(
    {
      'chat.message': (payload) => {
        if (isSessionLogoutInProgress()) return;
        const now = Date.now();
        for (const [id, exp] of recentSentIdsRef.current) {
          if (exp <= now) recentSentIdsRef.current.delete(id);
        }
        const msgId = typeof payload.message_id === 'string' ? payload.message_id : '';
        const isOwnEcho = Boolean(msgId && recentSentIdsRef.current.has(msgId));
        if (!thread || payload.thread_id === thread.id) {
          scheduleQuickReload(isOwnEcho ? 'threads' : 'both', 180);
        }
      },
      'chat.read': (payload) => {
        if (isSessionLogoutInProgress()) return;
        if (thread && payload.thread_id === thread.id) {
          scheduleQuickReload('messages', 220);
        }
      },
    },
    { userId: user.id },
  );

  const messages = useMemo(() => {
    const raw =
      messagesLoad.result.state === 'ready' && Array.isArray(messagesLoad.result.data?.items)
        ? messagesLoad.result.data.items
        : [];
    const seen = new Set<string>();
    const merged: MessagesPage['items'] = [];
    for (const msg of [...raw, ...localMessages]) {
      if (seen.has(msg.id)) continue;
      seen.add(msg.id);
      merged.push(msg);
    }
    return merged.sort(
      (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id),
    );
  }, [messagesLoad.result, localMessages]);

  useEffect(() => {
    const container = scrollRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages.length, thread?.id]);

  useEffect(() => {
    if (!thread || isSessionLogoutInProgress()) return;
    const latestUnread = [...messages]
      .reverse()
      .find((msg) => msg.sender_id !== user.id && msg.read_at === null);
    if (thread.unread_count === 0 && !latestUnread) return;
    const key = `${thread.id}:${thread.unread_count}:${latestUnread?.id ?? ''}`;
    if (lastMarkedRef.current === key) return;
    lastMarkedRef.current = key;
    void request(`/chat/threads/${encodeURIComponent(thread.id)}/reads`, { method: 'POST' })
      .then(() => {
        if (!isSessionLogoutInProgress()) scheduleQuickReload('threads', 150);
      })
      .catch(() => undefined);
  }, [thread, messages, user.id, scheduleQuickReload]);

  if (threadsLoad.result.state === 'loading') return <LoadState />;
  if (!thread) {
    return <Empty>Chưa có luồng tin nhắn cho buổi học này.</Empty>;
  }

  return (
    <div className="flex h-full min-h-64 flex-col gap-3">
      <div
        ref={scrollRef}
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto rounded-xl border border-border bg-muted/25 p-3"
        role="log"
        aria-label="Tin nhắn trong lớp"
      >
        {messages.length === 0 ? (
          <p className="text-xs text-muted-foreground">Chưa có tin nhắn.</p>
        ) : (
          messages.map((msg) => {
            const mine = msg.sender_id === user.id;
            return (
              <div
                key={msg.id}
                className={
                  mine
                    ? 'self-end rounded-xl bg-primary px-3 py-2 text-xs text-primary-foreground'
                    : 'self-start rounded-xl border border-border bg-card px-3 py-2 text-xs text-foreground'
                }
              >
                <p className="font-semibold opacity-80">{msg.sender_name}</p>
                <p className="mt-0.5 whitespace-pre-wrap break-words">{msg.body}</p>
                <p className="mt-1 text-[10px] opacity-70 tabular-nums">
                  {timeLabel(msg.created_at)}
                  {mine && msg.read_at ? ' · Đã xem' : ''}
                </p>
              </div>
            );
          })
        )}
      </div>
      {action.error && <Notice error>{action.error}</Notice>}
      {enrollmentClosed ? (
        <Notice tone="info">Hồ sơ đã kết thúc, không thể gửi tin nhắn mới.</Notice>
      ) : (
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = draft.trim();
            if (!trimmed || action.busy) return;
            void action.run(async () => {
              const sent = await action.send<MessagesPage['items'][number]>(
                `/chat/threads/${encodeURIComponent(thread.id)}/messages`,
                { method: 'POST', body: { body: trimmed } },
                true,
              );
              if (sent?.id) {
                recentSentIdsRef.current.set(sent.id, Date.now() + 5_000);
                setLocalMessages((prev) =>
                  prev.some((item) => item.id === sent.id) ? prev : [...prev, sent],
                );
              }
              setDraft('');
              scheduleQuickReload(sent?.id ? 'threads' : 'both', 180);
            });
          }}
        >
          <TextInput
            aria-label="Nhập tin nhắn"
            placeholder="Nhập tin nhắn…"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            disabled={action.busy}
          />
          <Button type="submit" size="sm" disabled={action.busy || !draft.trim()}>
            <IconSend data-icon="inline-start" stroke={1.9} aria-hidden="true" />
            <span>Gửi</span>
          </Button>
        </form>
      )}
    </div>
  );
}

export function ClassroomRoomPage({
  user,
  role,
  onLogout,
}: {
  user: User;
  role: 'student' | 'teacher';
  onLogout?: (() => Promise<void>) | undefined;
}) {
  const newTabHintId = useId();
  const navigate = useNavigate();
  const lessonId = useParams().id ?? '';
  const [params] = useSearchParams();
  const enrollmentParam = params.get('ho-so');
  const backHref =
    role === 'teacher'
      ? `/teacher/buoi-hoc/${encodeURIComponent(lessonId)}`
      : `/student/lich-hoc/${encodeURIComponent(lessonId)}` +
        (enrollmentParam ? `?ho-so=${encodeURIComponent(enrollmentParam)}` : '');

  const { theme: learnerTheme, toggleTheme: toggleLearnerTheme } = useLearnerTheme();
  const { theme: teacherTheme, toggleTheme: toggleTeacherTheme } = useTeacherTheme();
  const activeTheme = role === 'teacher' ? teacherTheme : learnerTheme;
  const workspaceShellName = role === 'teacher' ? 'teacher' : 'learner';
  const toggleActiveTheme = role === 'teacher' ? toggleTeacherTheme : toggleLearnerTheme;
  useEffect(() => {
    document.title = 'Phòng học 1-1 · FluentDuo';
  }, []);
  useEffect(() => {
    if (role === 'student') {
      applyTeacherThemeToDocument(null);
      applyLearnerThemeToDocument(learnerTheme);
    } else {
      applyLearnerThemeToDocument(null);
      applyTeacherThemeToDocument(teacherTheme);
    }
  }, [role, learnerTheme, teacherTheme]);

  // Pre-join Lobby state (NO token request or WebRTC until user clicks "Tham gia ngay")
  const [hasJoinedRoom, setHasJoinedRoom] = useState(false);
  const [previewMicEnabled, setPreviewMicEnabled] = useState(true);
  const [previewCamEnabled, setPreviewCamEnabled] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewNotice, setPreviewNotice] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [previewMicLevel, setPreviewMicLevel] = useState(0);
  const [previewStream, setPreviewStream] = useState<MediaStream | null>(null);
  const previewStreamRef = useRef<MediaStream | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewAudioCtxRef = useRef<AudioContext | null>(null);
  const previewRafRef = useRef<number | null>(null);

  // Live room preferences transferred on join
  const initialMicPrefRef = useRef(true);
  const initialCamPrefRef = useRef(false);

  // Live stage & drawer state
  const [stageMode, setStageMode] = useState<StageMode>('video');
  const [pipCollapsed, setPipCollapsed] = useState<boolean>(() => isNarrowViewport());
  const [remoteTrackRev, setRemoteTrackRev] = useState(0);
  const [activeDrawer, setActiveDrawer] = useState<DrawerKind | null>(null);
  const [toolsTab, setToolsTab] = useState<ToolsTab>('content');
  const activeDrawerRef = useRef<DrawerKind | null>(null);
  activeDrawerRef.current = activeDrawer;
  const toolsTabRef = useRef<ToolsTab>('content');
  toolsTabRef.current = toolsTab;

  // Live SSE revision & notification counters
  const [agendaRev, setAgendaRev] = useState(0);
  const [notesRev, setNotesRev] = useState(0);
  const [liveHasNotes, setLiveHasNotes] = useState(false);
  const [assignmentRev, setAssignmentRev] = useState(0);
  const [assignmentsCount, setAssignmentsCount] = useState(0);
  const [unreadAssignments, setUnreadAssignments] = useState(0);
  const [unreadTools, setUnreadTools] = useState(false);
  const [unreadChat, setUnreadChat] = useState(0);
  const [remoteWhiteboardMessage, setRemoteWhiteboardMessage] =
    useState<WhiteboardRealtimeMessage | null>(null);

  // Media & WebRTC state
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaNotice, setMediaNotice] = useState('');
  const [rtcError, setRtcError] = useState('');
  const [rtcStatus, setRtcStatus] = useState<WebRtcConnectionStatus>('idle');
  const [peerConnected, setPeerConnected] = useState(false);
  const [localJoinedAtMs, setLocalJoinedAtMs] = useState<number | null>(null);
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);
  const [remoteMedia, setRemoteMedia] = useState<PeerMediaState>({
    audio: false,
    video: false,
    screen: false,
  });
  const [remoteMediaKnown, setRemoteMediaKnown] = useState(false);

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const controllerRef = useRef<ClassroomWebRtcController | null>(null);
  const mountedRef = useRef(true);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const wasEarlyPreviewWhileJoinedRef = useRef(false);
  const latestMediaRef = useRef<PeerMediaState>({ audio: true, video: false, screen: false });
  latestMediaRef.current = { audio: micEnabled, video: camEnabled, screen: screenSharing };

  const [nowMs, setNowMs] = useState(() => Date.now());

  const stopPreviewAudioMeter = useCallback(() => {
    if (previewRafRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(previewRafRef.current);
      previewRafRef.current = null;
    }
    if (previewAudioCtxRef.current) {
      void previewAudioCtxRef.current.close().catch(() => undefined);
      previewAudioCtxRef.current = null;
    }
    setPreviewMicLevel(0);
  }, []);

  const stopPreviewMedia = useCallback(() => {
    stopPreviewAudioMeter();
    previewStreamRef.current?.getTracks().forEach((track) => track.stop());
    previewStreamRef.current = null;
    setPreviewStream(null);
  }, [stopPreviewAudioMeter]);

  const startPreviewAudioMeter = useCallback(
    (stream: MediaStream) => {
      stopPreviewAudioMeter();
      if (stream.getAudioTracks().length === 0 || typeof window === 'undefined') return;
      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      try {
        const ctx = new AudioCtx();
        previewAudioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (const sample of data) {
            const norm = (sample - 128) / 128;
            sum += norm * norm;
          }
          const rms = Math.sqrt(sum / data.length);
          setPreviewMicLevel(Math.min(100, Math.round(rms * 280)));
          previewRafRef.current = window.requestAnimationFrame(tick);
        };
        tick();
      } catch {
        stopPreviewAudioMeter();
      }
    },
    [stopPreviewAudioMeter],
  );

  // Clean up preview media tracks on unmount (if not transferred to live room)
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopPreviewMedia();
    };
  }, [stopPreviewMedia]);

  // Reset room state when navigating to a different lessonId
  useEffect(() => {
    stopPreviewMedia();
    setHasJoinedRoom(false);
    setPreviewMicEnabled(true);
    setPreviewCamEnabled(false);
    setPreviewNotice('');
    setPreviewError('');
    setStageMode('video');
    setPipCollapsed(isNarrowViewport());
    setActiveDrawer(null);
    setToolsTab('content');
    setAgendaRev(0);
    setNotesRev(0);
    setLiveHasNotes(false);
    setAssignmentRev(0);
    setAssignmentsCount(0);
    setUnreadAssignments(0);
    setUnreadTools(false);
    setUnreadChat(0);
    setRemoteWhiteboardMessage(null);
    setMediaNotice('');
    setRtcError('');
    setRtcStatus('idle');
    setPeerConnected(false);
    setLocalJoinedAtMs(null);
  }, [lessonId, stopPreviewMedia]);

  const lessonLoad = useLoad(`classroom-lesson:${lessonId}`, async (signal) => {
    const lesson = await request<Lesson>(`/lessons/${encodeURIComponent(lessonId)}`, { signal });
    if (isSessionLogoutInProgress()) return { lesson, enrollment: null };
    const enrollment = await request<Enrollment>(
      `/enrollments/${encodeURIComponent(lesson.enrollment_id)}`,
      { signal },
    ).catch(() => null);
    return { lesson, enrollment };
  });
  const loadedLesson = lessonLoad.result.state === 'ready' ? lessonLoad.result.data.lesson : null;
  const loadedEnrollment =
    lessonLoad.result.state === 'ready' ? lessonLoad.result.data.enrollment : null;
  const windowState = loadedLesson ? getClassroomWindowState(loadedLesson, nowMs, role) : null;
  const presenceNowMs = nowMs - serverClockOffsetMs;
  const loadedStartMs = loadedLesson ? Date.parse(loadedLesson.starts_at) : Number.NaN;
  const loadedEndMs = loadedLesson ? Date.parse(loadedLesson.ends_at) : Number.NaN;
  const attendanceStartsAtMs = Number.isFinite(loadedStartMs)
    ? loadedStartMs - CLASSROOM_OPEN_BEFORE_START_MS
    : null;
  const attendanceEndsAtMs = Number.isFinite(loadedEndMs)
    ? loadedEndMs + CLASSROOM_CLOSE_AFTER_END_MS
    : null;
  const isEarlyPreview = attendanceStartsAtMs !== null && presenceNowMs < attendanceStartsAtMs;

  useEffect(() => {
    const intervalMs = windowState?.state === 'open' ? 1_000 : 15_000;
    const timer = window.setInterval(() => {
      if (!isSessionLogoutInProgress()) setNowMs(Date.now());
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [windowState?.state]);

  // Pre-load lesson assignments count once joined so the dock badge stays accurate while drawer is closed
  const assignmentCountLoad = useLoad(
    hasJoinedRoom && loadedLesson
      ? `classroom-assignment-count:${loadedLesson.id}:${loadedLesson.enrollment_id}`
      : 'classroom-assignment-count:idle',
    async (signal) => {
      if (!hasJoinedRoom || !loadedLesson || isSessionLogoutInProgress()) return null;
      try {
        const items = await collectPages<Assignment>(
          '/assignments',
          { enrollment_id: loadedLesson.enrollment_id, lesson_id: loadedLesson.id },
          signal,
        );
        return items.filter((item) => item.lesson_id === loadedLesson.id).length;
      } catch {
        return null;
      }
    },
    { retainOnReload: true },
  );
  const reloadAssignmentCount = assignmentCountLoad.reload;

  useEffect(() => {
    if (assignmentRev > 0 && hasJoinedRoom && loadedLesson) {
      reloadAssignmentCount();
    }
  }, [assignmentRev, hasJoinedRoom, loadedLesson, reloadAssignmentCount]);

  useEffect(() => {
    if (
      assignmentCountLoad.result.state === 'ready' &&
      typeof assignmentCountLoad.result.data === 'number'
    ) {
      setAssignmentsCount(assignmentCountLoad.result.data);
    }
  }, [assignmentCountLoad.result]);

  // CRITICAL: Only issue classroom token AFTER the user explicitly clicks "Tham gia ngay"
  const tokenLoad = useLoad(
    `classroom-token:${lessonId}:${hasJoinedRoom ? 'joined' : 'lobby'}:${windowState?.state ?? 'pending'}`,
    async (signal) => {
      if (!hasJoinedRoom || !loadedLesson || !windowState || isSessionLogoutInProgress()) {
        return { state: 'pending' as const };
      }
      if (windowState.state === 'too_early') {
        return {
          state: 'waiting' as const,
          opensAtIso: windowState.opensAtIso,
          minutesUntilOpen: windowState.minutesUntilOpen,
        };
      }
      if (windowState.state === 'closed') {
        return {
          state: 'unavailable' as const,
          code: 'CLASSROOM_CLOSED',
          message: 'Phòng học đã đóng sau khi buổi học kết thúc 30 phút.',
        };
      }
      if (windowState.state === 'cancelled') {
        return {
          state: 'unavailable' as const,
          code: 'INVALID_STATE',
          message: 'Buổi học đã bị hủy.',
        };
      }
      try {
        const data: ClassroomTokenResponse = await issueClassroomToken(lessonId, signal);
        if (!data || !data.session_id || !data.room_id) {
          return {
            state: 'unavailable' as const,
            code: 'CLASSROOM_UNAVAILABLE',
            message: 'Không thể khởi tạo phiên phòng học.',
          };
        }
        return { state: 'ready' as const, data };
      } catch (caught) {
        return {
          state: 'unavailable' as const,
          code: errorCode(caught) || 'REQUEST_FAILED',
          message: errorMessage(caught),
        };
      }
    },
    { retainOnReload: true },
  );

  const attendanceLoad = useLoad(
    `classroom-attendance:${lessonId}`,
    async (signal) => {
      if (isSessionLogoutInProgress()) return null;
      try {
        const data: Partial<ClassroomAttendanceLogResponse> = await getLessonAttendanceLog(
          lessonId,
          signal,
        );
        if (!data || !data.summary || !data.summary.student || !data.summary.teacher) {
          return null;
        }
        return data as ClassroomAttendanceLogResponse;
      } catch {
        return null;
      }
    },
    { retainOnReload: true },
  );
  const reloadAttendance = attendanceLoad.reload;

  // If a student entered early to preview and stays continuously until the official attendance window opens,
  // record their official in-window join right away instead of waiting for the next 30s heartbeat.
  useEffect(() => {
    if (!hasJoinedRoom || !loadedLesson) {
      wasEarlyPreviewWhileJoinedRef.current = false;
      return;
    }
    if (isEarlyPreview) {
      wasEarlyPreviewWhileJoinedRef.current = true;
      return;
    }
    if (!wasEarlyPreviewWhileJoinedRef.current) return;
    wasEarlyPreviewWhileJoinedRef.current = false;
    if (isSessionLogoutInProgress()) return;
    void recordClassroomPresence(loadedLesson.id, {
      action: 'join',
      media: latestMediaRef.current,
    })
      .then((res) => {
        if (!mountedRef.current || isSessionLogoutInProgress()) return;
        const parsedTs = Date.parse(res.occurred_at);
        if (Number.isFinite(parsedTs)) {
          setServerClockOffsetMs(Date.now() - parsedTs);
          setLocalJoinedAtMs(parsedTs);
        }
        setPeerConnected(res.peer_connected);
        reloadAttendance();
      })
      .catch(() => undefined);
  }, [hasJoinedRoom, isEarlyPreview, loadedLesson, reloadAttendance]);

  const tokenResult = tokenLoad.result.state === 'ready' ? tokenLoad.result.data : null;
  const readyToken = hasJoinedRoom && tokenResult?.state === 'ready' ? tokenResult.data : null;
  const connectionMode = readyToken
    ? resolveClassroomConnectionMode(readyToken, isWebRtcSupported())
    : null;

  const attachPreviewVideo = useCallback(
    (el: HTMLVideoElement | null) => {
      previewVideoRef.current = el;
      attachMediaStreamToVideoElement(el, previewStream);
    },
    [previewStream],
  );

  const attachLocalVideo = useCallback(
    (el: HTMLVideoElement | null) => {
      localVideoRef.current = el;
      attachMediaStreamToVideoElement(el, localStream);
    },
    [localStream],
  );

  const attachRemoteVideo = useCallback(
    (el: HTMLVideoElement | null) => {
      remoteVideoRef.current = el;
      attachMediaStreamToVideoElement(el, remoteStream);
    },
    [remoteStream],
  );

  useEffect(() => {
    attachMediaStreamToVideoElement(previewVideoRef.current, previewStream);
  }, [previewStream, previewCamEnabled]);

  useEffect(() => {
    attachMediaStreamToVideoElement(localVideoRef.current, localStream);
  }, [localStream, camEnabled, stageMode, pipCollapsed]);

  useEffect(() => {
    attachMediaStreamToVideoElement(remoteVideoRef.current, remoteStream);
  }, [remoteStream, stageMode, pipCollapsed]);

  useEffect(() => {
    if (!remoteStream || typeof remoteStream.getVideoTracks !== 'function') return;
    const videoTracks = remoteStream.getVideoTracks();
    if (videoTracks.length === 0) return;
    const bump = () => setRemoteTrackRev((prev) => prev + 1);
    for (const track of videoTracks) {
      track.addEventListener?.('mute', bump);
      track.addEventListener?.('unmute', bump);
      track.addEventListener?.('ended', bump);
    }
    return () => {
      for (const track of videoTracks) {
        track.removeEventListener?.('mute', bump);
        track.removeEventListener?.('unmute', bump);
        track.removeEventListener?.('ended', bump);
      }
    };
  }, [remoteStream]);

  const handleIncomingDataChannel = useCallback((raw: string) => {
    const parsed = parseWhiteboardDataChannelMessage(raw);
    if (!parsed) return;
    if (parsed.type === 'wb:stage') {
      const nextMode: StageMode = parsed.open ? 'whiteboard' : 'video';
      setStageMode(nextMode);
      if (nextMode === 'whiteboard' && isNarrowViewport()) {
        setPipCollapsed(true);
      }
      return;
    }
    setRemoteWhiteboardMessage({ ...parsed });
  }, []);

  const handleBroadcastWhiteboard = useCallback((message: WhiteboardRealtimeMessage) => {
    controllerRef.current?.sendDataChannelMessage(serializeWhiteboardDataChannelMessage(message));
  }, []);

  // Connect real WebRTC + DataChannel + presence heartbeat ONLY after joining
  useEffect(() => {
    mountedRef.current = true;
    if (
      !hasJoinedRoom ||
      !readyToken ||
      !loadedLesson ||
      connectionMode !== 'webrtc_p2p' ||
      isSessionLogoutInProgress()
    ) {
      return () => {
        mountedRef.current = false;
      };
    }

    setPeerConnected(readyToken.peer_connected);
    setRtcError('');

    const ctrl = new ClassroomWebRtcController({
      lessonId: loadedLesson.id,
      role: readyToken.participant_role,
      iceServers: readyToken.ice_servers,
      initialPeerConnected: readyToken.peer_connected,
      sendSignal: async (kind, payload) => {
        if (isSessionLogoutInProgress()) return;
        await sendClassroomSignal(loadedLesson.id, { kind, payload });
      },
      sendPresence: async (action, media) => {
        if (action !== 'leave' && isSessionLogoutInProgress()) return;
        const res = await recordClassroomPresence(loadedLesson.id, {
          action,
          ...(media ? { media } : {}),
        });
        if (mountedRef.current && action !== 'leave' && !isSessionLogoutInProgress()) {
          const clientNow = Date.now();
          const parsedTs = Date.parse(res.occurred_at);
          if (Number.isFinite(parsedTs)) {
            setServerClockOffsetMs(clientNow - parsedTs);
            setLocalJoinedAtMs(parsedTs);
          } else {
            setLocalJoinedAtMs(clientNow - serverClockOffsetMs);
          }
          setPeerConnected(res.peer_connected);
          reloadAttendance();
        } else if (mountedRef.current && action === 'leave') {
          setLocalJoinedAtMs(null);
        }
      },
      onStatusChange: (next) => {
        if (mountedRef.current) setRtcStatus(next);
      },
      onPeerConnectedChange: (connected) => {
        if (mountedRef.current) setPeerConnected(connected);
      },
      onRemoteStream: (stream) => {
        if (mountedRef.current) setRemoteStream(stream);
      },
      onRemoteMediaState: (media) => {
        if (mountedRef.current) {
          setRemoteMedia(media);
          setRemoteMediaKnown(true);
        }
      },
      onScreenShareChange: (sharing) => {
        if (mountedRef.current) setScreenSharing(sharing);
      },
      onDataChannelMessage: (raw) => {
        if (mountedRef.current) handleIncomingDataChannel(raw);
      },
      onError: (msg) => {
        if (mountedRef.current) setRtcError(msg);
      },
    });
    controllerRef.current = ctrl;

    let cancelled = false;
    async function bootMediaAndConnect() {
      const wantAudio = initialMicPrefRef.current;
      const wantVideo = initialCamPrefRef.current;
      let initialStream = localStreamRef.current;

      const hasLiveAudio = Boolean(
        initialStream?.getAudioTracks().some((t) => t.readyState === 'live'),
      );
      const hasLiveVideo = Boolean(
        initialStream?.getVideoTracks().some((t) => t.readyState === 'live'),
      );

      if (initialStream) {
        initialStream.getAudioTracks().forEach((track) => {
          track.enabled = wantAudio;
        });
      }

      const needAudio = wantAudio && !hasLiveAudio;
      const needVideo = wantVideo && !hasLiveVideo;

      if (
        (needAudio || needVideo) &&
        typeof navigator !== 'undefined' &&
        navigator.mediaDevices?.getUserMedia
      ) {
        try {
          let acquired: MediaStream;
          try {
            acquired = await navigator.mediaDevices.getUserMedia({
              audio: needAudio,
              video: needVideo,
            });
          } catch {
            if (needAudio && needVideo) {
              acquired = await navigator.mediaDevices.getUserMedia({
                audio: true,
                video: false,
              });
              if (mountedRef.current && !cancelled) setCamEnabled(false);
            } else {
              throw new Error('MEDIA_DENIED');
            }
          }
          if (cancelled || !mountedRef.current || isSessionLogoutInProgress()) {
            acquired.getTracks().forEach((t) => t.stop());
            return;
          }
          const existingLive = initialStream
            ? initialStream.getTracks().filter((t) => t.readyState === 'live')
            : [];
          const mergedTracks = [...existingLive, ...acquired.getTracks()];
          initialStream = mergedTracks.length > 0 ? new MediaStream(mergedTracks) : null;
          localStreamRef.current = initialStream;
          setLocalStream(initialStream);
          if (initialStream) {
            setMicEnabled(
              initialStream.getAudioTracks().some((t) => t.readyState === 'live' && t.enabled),
            );
            setCamEnabled(
              initialStream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled),
            );
          }
        } catch {
          if (mountedRef.current && !cancelled && !isSessionLogoutInProgress()) {
            if (needAudio) setMicEnabled(false);
            if (needVideo) setCamEnabled(false);
            setMediaNotice('Chưa cấp quyền micro hoặc camera. Kiểm tra quyền trình duyệt.');
          }
        }
      }

      if (!cancelled && mountedRef.current && !isSessionLogoutInProgress()) {
        await ctrl.connect(initialStream).catch((err) => {
          if (mountedRef.current && !isSessionLogoutInProgress()) setRtcError(errorMessage(err));
        });
      }
    }

    const unregisterPreLogout = registerPreLogoutHook(async () => {
      cancelled = true;
      if (controllerRef.current === ctrl) {
        controllerRef.current = null;
      }
      await ctrl.disconnect();
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
      if (mountedRef.current) {
        setLocalStream(null);
        setRemoteStream(null);
        setCamEnabled(false);
        setMicEnabled(false);
        setScreenSharing(false);
      }
    });

    void bootMediaAndConnect();

    let pageHideSent = false;
    const handlePageHide = () => {
      if (
        pageHideSent ||
        isSessionLogoutInProgress() ||
        controllerRef.current !== ctrl ||
        !ctrl.isJoined()
      ) {
        return;
      }
      pageHideSent = true;
      void recordClassroomPresence(loadedLesson.id, {
        action: 'leave',
        media: { audio: false, video: false, screen: false },
      }).catch(() => undefined);
    };
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);

    return () => {
      cancelled = true;
      mountedRef.current = false;
      unregisterPreLogout();
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
      if (controllerRef.current === ctrl) {
        controllerRef.current = null;
      }
      void ctrl.disconnect({ skipPresence: isSessionLogoutInProgress() });
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
      setLocalStream(null);
      setRemoteStream(null);
      setRemoteMediaKnown(false);
    };
  }, [
    hasJoinedRoom,
    readyToken?.session_id,
    loadedLesson?.id,
    connectionMode,
    reloadAttendance,
    handleIncomingDataChannel,
  ]);

  // Listen for live classroom signaling, peer presence, agenda, notes, assignments & chat over SSE
  useRealtimeStream(
    {
      'classroom.signal': (payload) => {
        if (payload.lesson_id !== lessonId || !hasJoinedRoom) return;
        void controllerRef.current?.handleSignalEvent(payload);
      },
      'classroom.peer': (payload) => {
        if (payload.lesson_id !== lessonId || isSessionLogoutInProgress()) return;
        reloadAttendance();
        if (hasJoinedRoom) {
          void controllerRef.current?.handlePeerEvent(payload);
        }
      },
      'classroom.agenda': (payload) => {
        if (payload.lesson_id !== lessonId || isSessionLogoutInProgress()) return;
        setAgendaRev((prev) => prev + 1);
        if (activeDrawerRef.current !== 'tools' || toolsTabRef.current !== 'content') {
          setUnreadTools(true);
        }
      },
      'classroom.notes': (payload) => {
        if (payload.lesson_id !== lessonId || isSessionLogoutInProgress()) return;
        setLiveHasNotes(true);
        setNotesRev((prev) => prev + 1);
        if (activeDrawerRef.current !== 'tools' || toolsTabRef.current !== 'notes') {
          setUnreadTools(true);
        }
      },
      'classroom.assignment': (payload) => {
        if (payload.lesson_id !== lessonId || isSessionLogoutInProgress()) return;
        setAssignmentRev((prev) => prev + 1);
        if (activeDrawerRef.current !== 'assignments') {
          setUnreadAssignments((prev) => prev + 1);
        }
      },
      'chat.message': (payload) => {
        if (isSessionLogoutInProgress()) return;
        if (activeDrawerRef.current !== 'chat' && payload.sender_id !== user.id) {
          setUnreadChat((prev) => prev + 1);
        }
      },
    },
    { enabled: Boolean(hasJoinedRoom && loadedLesson), userId: user.id },
  );

  // Lobby media toggle handlers
  async function togglePreviewMic() {
    if (previewBusy) return;
    setPreviewError('');
    const nextEnabled = !previewMicEnabled;
    const current = previewStreamRef.current;
    if (current) {
      const audioTracks = current.getAudioTracks();
      if (!nextEnabled) {
        audioTracks.forEach((track) => {
          track.enabled = false;
        });
        stopPreviewAudioMeter();
        setPreviewMicEnabled(false);
        return;
      }
      const liveAudio = audioTracks.filter((track) => track.readyState === 'live');
      if (liveAudio.length > 0) {
        liveAudio.forEach((track) => {
          track.enabled = true;
        });
        startPreviewAudioMeter(current);
        setPreviewMicEnabled(true);
        return;
      }
    }
    setPreviewMicEnabled(nextEnabled);
  }

  async function togglePreviewCamera() {
    if (previewBusy) return;
    setPreviewError('');
    setPreviewNotice('');
    const current = previewStreamRef.current;

    if (previewCamEnabled && current) {
      current.getVideoTracks().forEach((track) => {
        track.stop();
        current.removeTrack(track);
      });
      const remaining = current.getTracks().filter((track) => track.readyState === 'live');
      const next = remaining.length > 0 ? new MediaStream(remaining) : null;
      previewStreamRef.current = next;
      setPreviewStream(next);
      setPreviewCamEnabled(false);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setPreviewError('Trình duyệt hiện tại không hỗ trợ camera.');
      return;
    }

    setPreviewBusy(true);
    try {
      const acquired = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: !current && previewMicEnabled,
      });
      if (!mountedRef.current || isSessionLogoutInProgress()) {
        acquired.getTracks().forEach((track) => track.stop());
        return;
      }
      const existingAudio = current
        ? current.getAudioTracks().filter((track) => track.readyState === 'live')
        : [];
      const nextTracks: MediaStreamTrack[] = [...existingAudio];
      acquired.getTracks().forEach((track) => {
        if (track.kind === 'audio' && existingAudio.length > 0) {
          track.stop();
          return;
        }
        if (track.kind === 'audio') track.enabled = previewMicEnabled;
        nextTracks.push(track);
      });
      const nextStream = new MediaStream(nextTracks);
      previewStreamRef.current = nextStream;
      setPreviewStream(nextStream);
      setPreviewCamEnabled(true);
      if (previewMicEnabled && nextStream.getAudioTracks().length > 0) {
        startPreviewAudioMeter(nextStream);
      }
    } catch {
      if (mountedRef.current) {
        setPreviewError('Không thể truy cập camera. Kiểm tra quyền trình duyệt.');
      }
    } finally {
      if (mountedRef.current) setPreviewBusy(false);
    }
  }

  async function handleTestSpeaker() {
    if (previewBusy) return;
    setPreviewError('');
    setPreviewNotice('');
    setPreviewBusy(true);
    const ok = await playSpeakerTestTone();
    if (mountedRef.current) {
      setPreviewBusy(false);
      if (ok) {
        setPreviewNotice('Đã phát âm thử qua loa.');
      } else {
        setPreviewError('Không thể phát âm thử loa.');
      }
    }
  }

  function handleEnterRoom() {
    stopPreviewAudioMeter();
    const transferred = previewStreamRef.current;
    previewStreamRef.current = null;
    setPreviewStream(null);

    initialMicPrefRef.current = previewMicEnabled;
    initialCamPrefRef.current = previewCamEnabled;
    setMicEnabled(previewMicEnabled);
    setCamEnabled(previewCamEnabled);

    if (transferred) {
      transferred.getAudioTracks().forEach((track) => {
        track.enabled = previewMicEnabled;
      });
      localStreamRef.current = transferred;
      setLocalStream(transferred);
    }
    setHasJoinedRoom(true);
  }

  function handleBackFromLobby() {
    stopPreviewMedia();
    void navigate(backHref);
  }

  // Live room media toggle handlers
  async function toggleMic() {
    if (mediaBusy || isSessionLogoutInProgress()) return;
    setMediaNotice('');
    const nextEnabled = !micEnabled;
    const currentStream = localStreamRef.current;

    if (currentStream) {
      const audioTracks = currentStream.getAudioTracks();
      if (!nextEnabled) {
        audioTracks.forEach((track) => {
          track.enabled = false;
        });
        setMicEnabled(false);
        await controllerRef.current?.syncMediaState({ audio: false });
        return;
      }
      const liveAudioTracks = audioTracks.filter((track) => track.readyState === 'live');
      if (liveAudioTracks.length > 0) {
        liveAudioTracks.forEach((track) => {
          track.enabled = true;
        });
        setMicEnabled(true);
        await controllerRef.current?.syncMediaState({ audio: true });
        return;
      }
    }

    if (!nextEnabled) {
      setMicEnabled(false);
      await controllerRef.current?.syncMediaState({ audio: false });
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMediaNotice('Trình duyệt hiện tại không hỗ trợ micro.');
      return;
    }

    setMediaBusy(true);
    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const newTracks = audioStream.getAudioTracks();
      if (!mountedRef.current || isSessionLogoutInProgress()) {
        newTracks.forEach((track) => track.stop());
        return;
      }
      const existingNonAudio = currentStream ? currentStream.getVideoTracks() : [];
      newTracks.forEach((track) => {
        track.enabled = true;
      });
      const nextStream = new MediaStream([...existingNonAudio, ...newTracks]);
      localStreamRef.current = nextStream;
      setLocalStream(nextStream);
      setMicEnabled(true);
      controllerRef.current?.attachLocalStream(nextStream);
      await controllerRef.current?.syncMediaState({ audio: true });
    } catch {
      if (mountedRef.current) {
        setMediaNotice('Không thể truy cập micro. Kiểm tra quyền trình duyệt.');
      }
    } finally {
      if (mountedRef.current) setMediaBusy(false);
    }
  }

  async function toggleCamera() {
    if (mediaBusy || isSessionLogoutInProgress()) return;
    setMediaNotice('');
    const currentStream = localStreamRef.current;

    if (camEnabled && currentStream) {
      currentStream.getVideoTracks().forEach((track) => {
        track.stop();
        currentStream.removeTrack(track);
      });
      const remainingTracks = currentStream
        .getTracks()
        .filter((track) => track.readyState === 'live');
      const nextStream = remainingTracks.length > 0 ? new MediaStream(remainingTracks) : null;
      localStreamRef.current = nextStream;
      setCamEnabled(false);
      setLocalStream(nextStream);
      controllerRef.current?.attachLocalStream(nextStream);
      await controllerRef.current?.syncMediaState({ video: false });
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMediaNotice('Trình duyệt hiện tại không hỗ trợ camera.');
      return;
    }

    setMediaBusy(true);
    try {
      const videoStream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: !currentStream && micEnabled,
      });
      if (!mountedRef.current || isSessionLogoutInProgress()) {
        videoStream.getTracks().forEach((track) => track.stop());
        return;
      }
      const existingAudioTracks = currentStream
        ? currentStream.getAudioTracks().filter((track) => track.readyState === 'live')
        : [];
      const nextTracks: MediaStreamTrack[] = [...existingAudioTracks];
      videoStream.getTracks().forEach((track) => {
        if (track.kind === 'audio' && existingAudioTracks.length > 0) {
          track.stop();
          return;
        }
        if (track.kind === 'audio') track.enabled = micEnabled;
        nextTracks.push(track);
      });
      const nextStream = new MediaStream(nextTracks);
      localStreamRef.current = nextStream;
      setLocalStream(nextStream);
      setCamEnabled(true);
      controllerRef.current?.attachLocalStream(nextStream);
      await controllerRef.current?.syncMediaState({ video: true });
    } catch {
      if (mountedRef.current) {
        setMediaNotice('Không thể truy cập camera. Kiểm tra quyền trình duyệt.');
      }
    } finally {
      if (mountedRef.current) setMediaBusy(false);
    }
  }

  async function toggleScreenShare() {
    if (mediaBusy || !controllerRef.current) return;
    setMediaNotice('');
    if (screenSharing) {
      await controllerRef.current.stopScreenShare();
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      setMediaNotice('Trình duyệt hiện tại không hỗ trợ chia sẻ màn hình.');
      return;
    }
    setMediaBusy(true);
    try {
      const shared = await controllerRef.current.startScreenShare();
      if (!shared && mountedRef.current) {
        setMediaNotice('Không thể bắt đầu chia sẻ màn hình.');
      }
    } catch {
      if (mountedRef.current) {
        setMediaNotice('Đã hủy chia sẻ màn hình.');
      }
    } finally {
      if (mountedRef.current) setMediaBusy(false);
    }
  }

  function switchStageMode(nextMode: StageMode) {
    setStageMode(nextMode);
    if (nextMode === 'whiteboard' && isNarrowViewport()) {
      setPipCollapsed(true);
    }
    handleBroadcastWhiteboard({ type: 'wb:stage', open: nextMode === 'whiteboard' });
  }

  function toggleDrawer(kind: DrawerKind) {
    setActiveDrawer((current) => {
      const next = current === kind ? null : kind;
      if (next === 'assignments') setUnreadAssignments(0);
      if (next === 'tools') setUnreadTools(false);
      if (next === 'chat') setUnreadChat(0);
      return next;
    });
  }

  async function handleLeaveRoom() {
    await controllerRef.current?.disconnect().catch(() => undefined);
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    stopPreviewMedia();
    void navigate(backHref);
  }

  // Loading / Error lesson shell
  if (lessonLoad.result.state !== 'ready') {
    return (
      <div
        data-workspace-shell={workspaceShellName}
        data-theme={activeTheme}
        className={cn(
          'flex min-h-dvh w-full flex-col bg-background text-foreground',
          activeTheme === 'dark' && 'dark',
        )}
      >
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4 sm:px-6">
          <Brand dark={activeTheme === 'dark'} />
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-testid="classroom-theme-toggle"
              aria-label={
                activeTheme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'
              }
              title={activeTheme === 'dark' ? 'Giao diện sáng' : 'Giao diện tối'}
              className="rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={toggleActiveTheme}
            >
              {activeTheme === 'dark' ? (
                <IconSun stroke={1.75} aria-hidden="true" />
              ) : (
                <IconMoon stroke={1.75} aria-hidden="true" />
              )}
            </Button>
            <ClassroomAccountMenu user={user} role={role} onLogout={onLogout} />
          </div>
        </header>
        <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-4 px-4 py-8">
          <LoadState
            {...(lessonLoad.result.state === 'error' && {
              message: lessonLoad.result.message,
              retry: lessonLoad.reload,
            })}
          />
          <div>
            <Button variant="outline" asChild>
              <Link to={backHref}>Quay lại</Link>
            </Button>
          </div>
        </main>
      </div>
    );
  }

  const lesson = lessonLoad.result.data.lesson;
  const enrollmentClosed = loadedEnrollment?.status === 'closed';
  const canTeach =
    role === 'teacher' &&
    user.roles.includes('teacher') &&
    user.id === lesson.teacher_id &&
    user.id !== lesson.student_id;
  const studentEnrollmentId =
    role === 'student' && user.roles.includes('student') && user.id === lesson.student_id
      ? lesson.enrollment_id
      : undefined;
  const fallbackMeet = safeHttpsUrl(lesson.meeting_url);
  const externalRoom = safeHttpsUrl(readyToken?.room_url);
  const attendance = attendanceLoad.result.state === 'ready' ? attendanceLoad.result.data : null;
  const teacherLivePresence = computeLivePresenceSeconds({
    serverTotalSeconds: attendance?.summary.teacher.total_present_seconds ?? 0,
    events: attendance?.events,
    role: 'teacher',
    localActiveSinceMs: role === 'teacher' ? localJoinedAtMs : null,
    nowMs: presenceNowMs,
    attendanceStartsAtMs,
    attendanceEndsAtMs,
  });
  const studentLivePresence = computeLivePresenceSeconds({
    serverTotalSeconds: attendance?.summary.student.total_present_seconds ?? 0,
    events: attendance?.events,
    role: 'student',
    localActiveSinceMs: role === 'student' ? localJoinedAtMs : null,
    nowMs: presenceNowMs,
    attendanceStartsAtMs,
    attendanceEndsAtMs,
  });
  const partnerActiveInLobby =
    role === 'teacher' ? studentLivePresence.active : teacherLivePresence.active;
  const timerState = formatLessonTimer(lesson.starts_at, lesson.ends_at, nowMs);
  void remoteTrackRev;
  const showRemoteVideo = hasActiveRemoteVideo(remoteStream, remoteMedia, remoteMediaKnown);
  const lessonTitle = lesson.course_title_snapshot?.trim() || 'Phòng học 1-1';
  const peerDisplayName =
    role === 'teacher'
      ? (lesson.student_display_name ?? 'Học viên')
      : (lesson.teacher_display_name ?? 'Giáo viên');
  const peerInitials = getUserInitials(peerDisplayName, role === 'teacher' ? 'HV' : 'GV');
  const localInitials = getUserInitials(user.display_name, role === 'teacher' ? 'GV' : 'HV');
  const assignmentBadgeCount =
    unreadAssignments > 0 ? unreadAssignments : assignmentsCount > 0 ? assignmentsCount : 0;

  // Step A-1: Too early / Closed / Cancelled views (before joining)
  if (
    !hasJoinedRoom &&
    (windowState?.state === 'too_early' ||
      windowState?.state === 'closed' ||
      windowState?.state === 'cancelled')
  ) {
    return (
      <div
        data-workspace-shell={workspaceShellName}
        data-theme={activeTheme}
        className={cn(
          'flex min-h-dvh w-full flex-col overflow-x-hidden bg-background text-foreground',
          activeTheme === 'dark' && 'dark',
        )}
      >
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4 sm:px-6">
          <Brand dark={activeTheme === 'dark'} />
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-testid="classroom-theme-toggle"
              aria-label={
                activeTheme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'
              }
              title={activeTheme === 'dark' ? 'Giao diện sáng' : 'Giao diện tối'}
              className="rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={toggleActiveTheme}
            >
              {activeTheme === 'dark' ? (
                <IconSun stroke={1.75} aria-hidden="true" />
              ) : (
                <IconMoon stroke={1.75} aria-hidden="true" />
              )}
            </Button>
            <ClassroomAccountMenu user={user} role={role} onLogout={onLogout} />
          </div>
        </header>
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-4 py-8">
          <Card data-testid="classroom-waiting-card">
            <CardContent className="flex flex-col gap-5 p-6">
              <div className="flex flex-col gap-1">
                <h1 className="text-xl font-semibold tracking-tight text-foreground">
                  {lessonTitle}
                </h1>
                <p className="text-sm text-muted-foreground tabular-nums">
                  {fullDay(lesson.starts_at)} · {timeRange(lesson.starts_at, lesson.ends_at)}
                </p>
              </div>

              {windowState.state === 'too_early' ? (
                <Notice tone="warning">
                  Phòng học mở lúc {timeLabel(windowState.opensAtIso)},{' '}
                  {fullDay(windowState.opensAtIso)} (còn khoảng{' '}
                  {formatWaitDurationVi(windowState.minutesUntilOpen)}).
                </Notice>
              ) : (
                <Notice error>
                  {windowState.state === 'cancelled'
                    ? 'Buổi học đã bị hủy.'
                    : 'Phòng học đã đóng sau khi buổi học kết thúc 30 phút.'}
                </Notice>
              )}

              {windowState.state === 'too_early' && (
                <div className="relative flex aspect-video min-h-56 w-full flex-col items-center justify-center overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 text-zinc-100 sm:min-h-0">
                  {previewCamEnabled && previewStream ? (
                    <video
                      ref={attachPreviewVideo}
                      autoPlay
                      muted
                      playsInline
                      className="h-full w-full -scale-x-100 object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 px-4 pb-16 text-center sm:pb-14">
                      <span
                        className="flex size-14 items-center justify-center rounded-full border border-zinc-700 bg-zinc-800 text-base font-semibold text-zinc-100 sm:size-16 sm:text-lg"
                        aria-hidden="true"
                      >
                        {localInitials}
                      </span>
                      <span className="text-xs text-zinc-400">Camera đang tắt</span>
                    </div>
                  )}
                  <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2">
                    <Button
                      type="button"
                      size="icon"
                      variant={previewMicEnabled ? 'secondary' : 'destructive'}
                      className="rounded-full"
                      aria-pressed={previewMicEnabled}
                      aria-label={previewMicEnabled ? 'Micro đang bật' : 'Đã tắt micro'}
                      title={previewMicEnabled ? 'Micro đang bật' : 'Đã tắt micro'}
                      disabled={previewBusy}
                      onClick={() => void togglePreviewMic()}
                    >
                      {previewMicEnabled ? (
                        <IconMicrophone stroke={1.75} aria-hidden="true" />
                      ) : (
                        <IconMicrophoneOff stroke={1.75} aria-hidden="true" />
                      )}
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant={previewCamEnabled ? 'default' : 'secondary'}
                      className="rounded-full"
                      aria-pressed={previewCamEnabled}
                      aria-label={previewCamEnabled ? 'Tắt camera' : 'Bật camera'}
                      title={previewCamEnabled ? 'Tắt camera' : 'Bật camera'}
                      disabled={previewBusy}
                      onClick={() => void togglePreviewCamera()}
                    >
                      {previewCamEnabled ? (
                        <IconCamera stroke={1.75} aria-hidden="true" />
                      ) : (
                        <IconCameraOff stroke={1.75} aria-hidden="true" />
                      )}
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="secondary"
                      className="rounded-full"
                      aria-label="Thử loa"
                      title="Thử loa"
                      disabled={previewBusy}
                      onClick={() => void handleTestSpeaker()}
                    >
                      <IconVolume stroke={1.75} aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              )}

              {previewNotice && <Notice>{previewNotice}</Notice>}
              {previewError && <Notice error>{previewError}</Notice>}

              <div className="flex flex-wrap items-center gap-2">
                {windowState.state === 'too_early' && (
                  <Button type="button" onClick={() => setNowMs(Date.now())}>
                    Kiểm tra lại
                  </Button>
                )}
                {fallbackMeet && windowState.state !== 'cancelled' && (
                  <>
                    <Button variant="outline" asChild>
                      <a
                        href={fallbackMeet.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-describedby={newTabHintId}
                      >
                        <IconExternalLink
                          data-icon="inline-start"
                          stroke={1.75}
                          aria-hidden="true"
                        />
                        <span>Liên kết dự phòng</span>
                      </a>
                    </Button>
                    <span id={newTabHintId} className="sr-only">
                      Mở trong tab mới
                    </span>
                  </>
                )}
                <Button type="button" variant="outline" onClick={handleBackFromLobby}>
                  Quay lại
                </Button>
              </div>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  // Step A-2: Google Meet Pre-Join Lobby (open window, before clicking "Tham gia ngay")
  if (!hasJoinedRoom) {
    return (
      <div
        data-workspace-shell={workspaceShellName}
        data-theme={activeTheme}
        className={cn(
          'flex min-h-dvh w-full flex-col overflow-x-hidden bg-background text-foreground',
          activeTheme === 'dark' && 'dark',
        )}
        data-testid="classroom-lobby"
      >
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-border/70 px-4 sm:px-6">
          <Brand dark={activeTheme === 'dark'} />
          <div className="flex items-center gap-1.5 sm:gap-2">
            <span className="hidden text-xs font-medium text-muted-foreground sm:inline">
              {user.display_name}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-testid="classroom-theme-toggle"
              aria-label={
                activeTheme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'
              }
              title={activeTheme === 'dark' ? 'Giao diện sáng' : 'Giao diện tối'}
              className="rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={toggleActiveTheme}
            >
              {activeTheme === 'dark' ? (
                <IconSun stroke={1.75} aria-hidden="true" />
              ) : (
                <IconMoon stroke={1.75} aria-hidden="true" />
              )}
            </Button>
            <ClassroomAccountMenu user={user} role={role} onLogout={onLogout} />
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-5xl flex-1 items-center justify-center px-4 py-6 sm:px-8">
          <div className="grid w-full grid-cols-1 items-center gap-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(290px,0.85fr)]">
            {/* Left: 16:9 Live Preview */}
            <div className="flex min-w-0 flex-col gap-3">
              <div className="relative flex aspect-video min-h-56 w-full flex-col items-center justify-center overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 text-zinc-100 shadow-lg sm:min-h-0">
                {previewCamEnabled && previewStream ? (
                  <video
                    ref={attachPreviewVideo}
                    autoPlay
                    muted
                    playsInline
                    className="h-full w-full -scale-x-100 object-cover"
                  />
                ) : (
                  <div
                    className="flex flex-col items-center gap-2 px-4 pb-16 text-center sm:gap-3 sm:pb-14"
                    data-testid="lobby-camera-off-identity"
                  >
                    <div
                      className="flex size-16 items-center justify-center rounded-full border border-zinc-700 bg-zinc-800 text-lg font-semibold text-zinc-100 sm:size-24 sm:text-2xl"
                      aria-hidden="true"
                    >
                      {localInitials}
                    </div>
                    <div className="flex flex-col items-center gap-0.5 sm:gap-1">
                      <span className="text-sm font-semibold text-zinc-100">
                        {user.display_name}
                      </span>
                      <span className="text-xs text-zinc-400">Camera đang tắt</span>
                    </div>
                  </div>
                )}

                {previewMicEnabled &&
                  previewStream &&
                  previewStream.getAudioTracks().length > 0 && (
                    <div
                      className="absolute bottom-3 left-3 flex items-center gap-2 rounded-full bg-zinc-900/85 px-2.5 py-1.5 text-xs text-zinc-200 sm:bottom-4 sm:left-4"
                      role="progressbar"
                      aria-label="Mức âm thanh micro"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={previewMicLevel}
                    >
                      <IconMicrophone size={14} stroke={1.75} aria-hidden="true" />
                      <div className="h-1.5 w-14 overflow-hidden rounded-full bg-zinc-700">
                        <div
                          className="h-full rounded-full bg-emerald-400 transition-[width] duration-75"
                          style={{ width: `${previewMicLevel}%` }}
                        />
                      </div>
                    </div>
                  )}

                <div
                  className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2.5 sm:bottom-4 sm:gap-3"
                  data-testid="lobby-preview-controls"
                >
                  <Button
                    type="button"
                    size="icon"
                    variant={previewMicEnabled ? 'secondary' : 'destructive'}
                    className={cn(
                      'size-11 rounded-full sm:size-12',
                      previewMicEnabled &&
                        'border border-zinc-700 bg-zinc-800/90 text-zinc-100 hover:bg-zinc-700',
                    )}
                    aria-pressed={previewMicEnabled}
                    aria-label={previewMicEnabled ? 'Micro đang bật' : 'Đã tắt micro'}
                    title={previewMicEnabled ? 'Micro đang bật' : 'Đã tắt micro'}
                    disabled={previewBusy}
                    onClick={() => void togglePreviewMic()}
                  >
                    {previewMicEnabled ? (
                      <IconMicrophone stroke={1.75} aria-hidden="true" />
                    ) : (
                      <IconMicrophoneOff stroke={1.75} aria-hidden="true" />
                    )}
                  </Button>

                  <Button
                    type="button"
                    size="icon"
                    variant={previewCamEnabled ? 'default' : 'secondary'}
                    className={cn(
                      'size-11 rounded-full sm:size-12',
                      !previewCamEnabled &&
                        'border border-zinc-700 bg-zinc-800/90 text-zinc-100 hover:bg-zinc-700',
                    )}
                    aria-pressed={previewCamEnabled}
                    aria-label={previewCamEnabled ? 'Tắt camera' : 'Bật camera'}
                    title={previewCamEnabled ? 'Tắt camera' : 'Bật camera'}
                    disabled={previewBusy}
                    onClick={() => void togglePreviewCamera()}
                  >
                    {previewCamEnabled ? (
                      <IconCamera stroke={1.75} aria-hidden="true" />
                    ) : (
                      <IconCameraOff stroke={1.75} aria-hidden="true" />
                    )}
                  </Button>

                  <Button
                    type="button"
                    size="icon"
                    variant="secondary"
                    className="size-11 rounded-full border border-zinc-700 bg-zinc-800/90 text-zinc-100 hover:bg-zinc-700 sm:size-12"
                    aria-label="Thử loa"
                    title="Thử loa"
                    disabled={previewBusy}
                    onClick={() => void handleTestSpeaker()}
                  >
                    <IconVolume stroke={1.75} aria-hidden="true" />
                  </Button>
                </div>
              </div>

              {previewNotice && <Notice>{previewNotice}</Notice>}
              {previewError && <Notice error>{previewError}</Notice>}
            </div>

            {/* Right: Concise Lesson Info + Primary CTA */}
            <div className="flex min-w-0 flex-col items-start gap-5">
              <div className="flex flex-col gap-2">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                  {lessonTitle}
                </h1>
                <div className="flex flex-col gap-1.5 text-sm text-muted-foreground">
                  <div className="flex items-center gap-2">
                    <IconUser size={16} stroke={1.75} className="shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {role === 'teacher' ? 'Học viên' : 'Giáo viên'}:{' '}
                      <strong className="font-medium text-foreground">{peerDisplayName}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-2 tabular-nums">
                    <IconClock size={16} stroke={1.75} className="shrink-0" aria-hidden="true" />
                    <span>
                      {fullDay(lesson.starts_at)} · {timeRange(lesson.starts_at, lesson.ends_at)}
                    </span>
                  </div>
                </div>
              </div>

              {partnerActiveInLobby && (
                <div
                  className="inline-flex items-center gap-2 rounded-full border border-status-success-border bg-status-success-bg px-3 py-1.5 text-xs font-medium text-status-success-fg"
                  data-testid="lobby-partner-active"
                >
                  <span
                    className="size-2 shrink-0 rounded-full bg-status-success-fg"
                    aria-hidden="true"
                  />
                  <span>{peerDisplayName} đang trong phòng</span>
                </div>
              )}

              <div className="flex w-full flex-wrap items-center gap-3">
                <Button
                  type="button"
                  size="lg"
                  className="min-h-12 rounded-full px-6 text-sm font-semibold"
                  data-testid="classroom-join-btn"
                  onClick={handleEnterRoom}
                >
                  Tham gia ngay
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="min-h-12 rounded-full px-5"
                  onClick={handleBackFromLobby}
                >
                  Quay lại
                </Button>
              </div>

              {fallbackMeet && (
                <>
                  <a
                    href={fallbackMeet.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-describedby={newTabHintId}
                    className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                  >
                    <IconExternalLink size={14} stroke={1.75} aria-hidden="true" />
                    <span>Liên kết dự phòng ({fallbackMeet.host})</span>
                  </a>
                  <span id={newTabHintId} className="sr-only">
                    Mở trong tab mới
                  </span>
                </>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Step B: Full-Viewport Live Room
  const connectionIndicator =
    rtcStatus === 'connected'
      ? { label: 'Đã kết nối', dotClass: 'bg-emerald-400', textClass: 'text-emerald-300' }
      : rtcStatus === 'reconnecting'
        ? { label: 'Đang kết nối lại', dotClass: 'bg-amber-400', textClass: 'text-amber-300' }
        : rtcStatus === 'failed'
          ? { label: 'Mất kết nối', dotClass: 'bg-rose-400', textClass: 'text-rose-300' }
          : null;

  return (
    <div
      data-workspace-shell={workspaceShellName}
      data-theme={activeTheme}
      className={cn(
        'flex h-dvh w-full flex-col overflow-hidden bg-zinc-950 text-zinc-100',
        activeTheme === 'dark' && 'dark',
      )}
      data-testid="classroom-live-stage"
    >
      {/* Slim Top Bar (~52px) */}
      <header className="flex h-13 shrink-0 items-center justify-between gap-2 border-b border-zinc-800/80 bg-zinc-950/95 px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <h1
            data-testid="classroom-live-title"
            className="sr-only sm:not-sr-only sm:m-0 sm:min-w-0 sm:truncate sm:text-sm sm:font-semibold sm:text-zinc-100"
          >
            {lessonTitle}
          </h1>
          <Badge
            variant={
              timerState.phase === 'overtime'
                ? 'warning'
                : timerState.phase === 'live'
                  ? 'success'
                  : 'secondary'
            }
            className="shrink-0 tabular-nums"
            data-testid="classroom-lesson-timer"
          >
            <IconClock size={13} stroke={1.9} aria-hidden="true" />
            <span>{timerState.label}</span>
          </Badge>

          {readyToken && connectionMode === 'webrtc_p2p' && connectionIndicator && (
            <span
              className={cn(
                'hidden items-center gap-1.5 text-xs font-medium md:inline-flex',
                connectionIndicator.textClass,
              )}
              data-testid="classroom-connection-status"
            >
              <span
                className={cn('size-2 shrink-0 rounded-full', connectionIndicator.dotClass)}
                aria-hidden="true"
              />
              <span>{connectionIndicator.label}</span>
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {isEarlyPreview ? (
            <div
              className="hidden items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-xs text-zinc-300 lg:inline-flex"
              data-testid="classroom-preview-attendance-badge"
              aria-label="Chế độ xem trước phòng học"
            >
              <span className="size-1.5 rounded-full bg-amber-400" aria-hidden="true" />
              <span>Xem trước · Chưa tính điểm danh</span>
            </div>
          ) : (
            (attendance || localJoinedAtMs !== null) && (
              <div
                className="hidden items-center gap-2.5 rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-xs text-zinc-300 tabular-nums lg:inline-flex"
                aria-label="Thời gian có mặt"
              >
                <span className="inline-flex items-center gap-1">
                  {teacherLivePresence.active && (
                    <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                  )}
                  <span>GV {formatCompactDuration(teacherLivePresence.seconds)}</span>
                </span>
                <span className="text-zinc-600" aria-hidden="true">
                  ·
                </span>
                <span className="inline-flex items-center gap-1">
                  {studentLivePresence.active && (
                    <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                  )}
                  <span>HV {formatCompactDuration(studentLivePresence.seconds)}</span>
                </span>
              </div>
            )
          )}

          {readyToken && (
            <div
              role="group"
              aria-label="Chế độ hiển thị"
              className="hidden items-center rounded-full border border-zinc-800 bg-zinc-900 p-0.5 sm:inline-flex"
            >
              <button
                type="button"
                aria-pressed={stageMode === 'video'}
                onClick={() => switchStageMode('video')}
                className={cn(
                  'min-h-11 cursor-pointer rounded-full px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                  stageMode === 'video'
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-300 hover:text-zinc-100',
                )}
              >
                Video
              </button>
              <button
                type="button"
                aria-pressed={stageMode === 'whiteboard'}
                onClick={() => switchStageMode('whiteboard')}
                className={cn(
                  'min-h-11 cursor-pointer rounded-full px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                  stageMode === 'whiteboard'
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-300 hover:text-zinc-100',
                )}
              >
                Bảng trắng
              </button>
            </div>
          )}

          {readyToken && connectionMode === 'webrtc_p2p' && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Kết nối lại"
              title="Kết nối lại"
              className="rounded-full text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
              onClick={() => {
                const nextNow = Date.now();
                setNowMs(nextNow);
                if (controllerRef.current) {
                  void controllerRef.current.reconnect().catch(() => undefined);
                } else if (
                  windowState?.state === 'open' &&
                  getClassroomWindowState(lesson, nextNow, role).state === 'open'
                ) {
                  tokenLoad.reload();
                }
                attendanceLoad.reload();
              }}
            >
              <IconRefresh stroke={1.75} aria-hidden="true" />
            </Button>
          )}

          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-testid="classroom-theme-toggle"
            aria-label={
              activeTheme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'
            }
            title={activeTheme === 'dark' ? 'Giao diện sáng' : 'Giao diện tối'}
            className="rounded-full text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
            onClick={toggleActiveTheme}
          >
            {activeTheme === 'dark' ? (
              <IconSun stroke={1.75} aria-hidden="true" />
            ) : (
              <IconMoon stroke={1.75} aria-hidden="true" />
            )}
          </Button>

          <ClassroomAccountMenu user={user} role={role} onLogout={onLogout} darkSurface />
        </div>
      </header>

      {/* Center Stage: Main Stage + Optional Slide-Over Drawer */}
      <div className="flex min-h-0 flex-1 gap-3 overflow-hidden p-2 sm:p-3">
        <main
          className="relative flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900"
          data-testid="classroom-video-stage"
        >
          {tokenLoad.result.state === 'loading' || tokenResult?.state === 'pending' ? (
            <div className="p-6">
              <LoadState />
            </div>
          ) : tokenResult?.state === 'unavailable' ? (
            <div className="flex max-w-md flex-col items-center gap-4 p-6 text-center">
              <Notice tone={tokenResult.code === 'CLASSROOM_NOT_OPEN_YET' ? 'warning' : 'error'}>
                {tokenResult.message}
              </Notice>
              <div className="flex flex-wrap justify-center gap-2">
                <Button
                  type="button"
                  onClick={() => {
                    setNowMs(Date.now());
                    tokenLoad.reload();
                  }}
                >
                  Thử lại
                </Button>
                {fallbackMeet && (
                  <>
                    <Button variant="outline" asChild>
                      <a
                        href={fallbackMeet.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-describedby={newTabHintId}
                      >
                        <IconExternalLink
                          data-icon="inline-start"
                          stroke={1.75}
                          aria-hidden="true"
                        />
                        <span>Liên kết dự phòng</span>
                      </a>
                    </Button>
                    <span id={newTabHintId} className="sr-only">
                      Mở trong tab mới
                    </span>
                  </>
                )}
                <Button type="button" variant="outline" onClick={() => void handleLeaveRoom()}>
                  Quay lại
                </Button>
              </div>
            </div>
          ) : readyToken ? (
            <>
              {stageMode === 'whiteboard' ? (
                <div className="relative h-full w-full min-h-0 min-w-0">
                  <Suspense
                    fallback={
                      <div className="flex h-full w-full items-center justify-center">
                        <LoadState />
                      </div>
                    }
                  >
                    <ClassroomWhiteboard
                      lessonId={lesson.id}
                      userId={user.id}
                      readOnly={lesson.status !== 'scheduled'}
                      variant="live"
                      remoteMessage={remoteWhiteboardMessage}
                      onBroadcastMessage={handleBroadcastWhiteboard}
                      className="h-full w-full"
                    />
                  </Suspense>

                  {/* Keep remote audio playing even when PiP stack is collapsed */}
                  {pipCollapsed && remoteStream && (
                    <video
                      ref={attachRemoteVideo}
                      autoPlay
                      playsInline
                      className="pointer-events-none absolute size-0 opacity-0"
                    />
                  )}

                  {/* Floating Video PiP Stack in Whiteboard Mode */}
                  <div className="absolute right-3 bottom-3 z-20 flex flex-col items-end gap-2">
                    <button
                      type="button"
                      data-testid="classroom-pip-toggle"
                      aria-expanded={!pipCollapsed}
                      aria-label={pipCollapsed ? 'Hiện khung video' : 'Ẩn khung video'}
                      title={pipCollapsed ? 'Hiện khung video' : 'Ẩn khung video'}
                      onClick={() => setPipCollapsed((prev) => !prev)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900/90 px-3 text-xs font-medium text-zinc-100 shadow-md transition-colors hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {pipCollapsed ? (
                        <IconChevronUp size={15} stroke={1.75} aria-hidden="true" />
                      ) : (
                        <IconChevronDown size={15} stroke={1.75} aria-hidden="true" />
                      )}
                      <span>{pipCollapsed ? 'Hiện video' : 'Ẩn video'}</span>
                    </button>

                    {!pipCollapsed && (
                      <div className="flex flex-col gap-2">
                        {/* Remote PiP Tile */}
                        <div className="relative flex aspect-video w-36 items-center justify-center overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950 shadow-lg sm:w-44">
                          {remoteStream && (
                            <video
                              ref={attachRemoteVideo}
                              autoPlay
                              playsInline
                              className={cn(
                                'h-full w-full object-cover',
                                !showRemoteVideo &&
                                  'pointer-events-none absolute inset-0 opacity-0',
                              )}
                            />
                          )}
                          {!showRemoteVideo && (
                            <span
                              className="mb-4 flex size-10 items-center justify-center rounded-full bg-zinc-800 text-xs font-semibold text-zinc-100"
                              aria-hidden="true"
                            >
                              {peerInitials}
                            </span>
                          )}
                          <span
                            data-testid="classroom-remote-pip-name"
                            className="absolute bottom-1.5 left-1.5 max-w-[calc(100%-0.75rem)] truncate rounded-md bg-zinc-950/80 px-1.5 py-0.5 text-[10px] font-medium text-zinc-100"
                          >
                            {peerDisplayName}
                          </span>
                        </div>

                        {/* Local PiP Tile */}
                        <div className="relative flex aspect-video w-28 items-center justify-center overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950 shadow-lg sm:w-36">
                          {camEnabled && localStream ? (
                            <video
                              ref={attachLocalVideo}
                              autoPlay
                              muted
                              playsInline
                              className="h-full w-full -scale-x-100 object-cover"
                            />
                          ) : (
                            <div className="flex items-center gap-1.5 px-2 text-xs text-zinc-200">
                              <span
                                className="flex size-7 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-[11px] font-semibold"
                                aria-hidden="true"
                              >
                                {localInitials}
                              </span>
                              <span className="truncate text-[11px]">Bạn</span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : connectionMode === 'fallback' ? (
                <div className="flex max-w-md flex-col items-center gap-3 p-6 text-center">
                  <Notice tone="warning">Trình duyệt chưa hỗ trợ gọi video trực tiếp.</Notice>
                  {fallbackMeet && (
                    <>
                      <Button asChild>
                        <a
                          href={fallbackMeet.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-describedby={newTabHintId}
                        >
                          <IconExternalLink
                            data-icon="inline-start"
                            stroke={1.75}
                            aria-hidden="true"
                          />
                          <span>Mở phòng dự phòng</span>
                        </a>
                      </Button>
                      <span id={newTabHintId} className="sr-only">
                        Mở trong tab mới
                      </span>
                    </>
                  )}
                </div>
              ) : connectionMode === 'external_provider' && externalRoom ? (
                <div className="flex max-w-md flex-col items-center gap-3 p-6 text-center">
                  <p className="text-sm font-semibold text-zinc-100">
                    Phòng học trực tuyến đã sẵn sàng.
                  </p>
                  <Button asChild>
                    <a
                      href={externalRoom.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-describedby={newTabHintId}
                    >
                      <IconExternalLink data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                      <span>Mở phòng video</span>
                    </a>
                  </Button>
                  <span id={newTabHintId} className="sr-only">
                    Mở trong tab mới
                  </span>
                </div>
              ) : (
                <>
                  {remoteStream && (
                    <video
                      ref={attachRemoteVideo}
                      autoPlay
                      playsInline
                      className={cn(
                        'h-full w-full object-contain sm:object-cover',
                        !showRemoteVideo && 'pointer-events-none absolute inset-0 opacity-0',
                      )}
                    />
                  )}

                  {!showRemoteVideo && (
                    <ClassroomCameraOffOverlay
                      role={role}
                      peerConnected={peerConnected}
                      peerName={peerDisplayName}
                      localName={user.display_name}
                      remoteMedia={remoteMedia}
                      localMicEnabled={micEnabled}
                      localCamEnabled={camEnabled}
                    />
                  )}

                  {peerConnected && (
                    <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                      <span className="inline-flex items-center rounded-full border border-zinc-700/80 bg-zinc-950/80 px-3 py-1 text-xs font-medium text-zinc-100">
                        {peerDisplayName}
                      </span>
                      {remoteMedia.screen && (
                        <span className="inline-flex items-center rounded-full border border-sky-500/40 bg-zinc-950/85 px-3 py-1 text-xs font-medium text-sky-200">
                          Đang chia sẻ màn hình
                        </span>
                      )}
                      {showRemoteVideo && !remoteMedia.audio && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-zinc-700/80 bg-zinc-950/80 px-2.5 py-1 text-xs text-zinc-200">
                          <IconMicrophoneOff size={13} stroke={1.75} aria-hidden="true" />
                          <span>Đã tắt micro</span>
                        </span>
                      )}
                    </div>
                  )}

                  {camEnabled && localStream && (
                    <div className="absolute right-3 bottom-3 w-40 overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950 shadow-xl sm:w-56">
                      <video
                        ref={attachLocalVideo}
                        autoPlay
                        muted
                        playsInline
                        className="aspect-video w-full -scale-x-100 object-cover"
                      />
                    </div>
                  )}

                  {showRemoteVideo && !camEnabled && (
                    <div
                      className="absolute right-3 bottom-3 flex items-center gap-2 rounded-xl border border-zinc-700/80 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-100 shadow-lg"
                      data-testid="classroom-local-avatar"
                    >
                      <span
                        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-xs font-semibold text-zinc-100"
                        aria-hidden="true"
                      >
                        {localInitials}
                      </span>
                      <div className="flex flex-col leading-tight">
                        <span className="font-medium text-zinc-100">Bạn</span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-zinc-300">
                          {micEnabled ? (
                            <IconMicrophone size={12} stroke={1.75} aria-hidden="true" />
                          ) : (
                            <IconMicrophoneOff size={12} stroke={1.75} aria-hidden="true" />
                          )}
                          <span>{micEnabled ? 'Mic bật' : 'Mic tắt'}</span>
                        </span>
                      </div>
                    </div>
                  )}
                </>
              )}

              {(rtcError || mediaNotice) && (
                <div className="pointer-events-auto absolute top-3 left-1/2 z-30 w-full max-w-md -translate-x-1/2 px-3">
                  {rtcError && <Notice error>{rtcError}</Notice>}
                  {!rtcError && mediaNotice && <Notice tone="info">{mediaNotice}</Notice>}
                </div>
              )}
            </>
          ) : null}
        </main>

        {/* Slide-Over Side Drawer (closed by default) */}
        {activeDrawer !== null && (
          <aside
            data-testid="classroom-sidebar"
            aria-label={DRAWER_TITLES[activeDrawer]}
            className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-card text-foreground md:static md:inset-auto md:z-auto md:h-full md:w-[360px] md:shrink-0 md:rounded-2xl md:border md:border-border md:shadow-xl lg:w-[390px]"
          >
            <div className="flex h-13 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
              <h2 className="m-0 text-sm font-semibold text-foreground">
                {DRAWER_TITLES[activeDrawer]}
              </h2>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Đóng bảng bên"
                title="Đóng"
                className="rounded-full"
                onClick={() => setActiveDrawer(null)}
              >
                <IconX stroke={1.75} aria-hidden="true" />
              </Button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {activeDrawer === 'assignments' && (
                <ClassroomAssignmentsPanel
                  lessonId={lesson.id}
                  enrollmentId={lesson.enrollment_id}
                  role={role}
                  canTeach={canTeach}
                  enrollmentClosed={enrollmentClosed}
                  lessonCancelled={lesson.status === 'cancelled'}
                  refreshToken={assignmentRev}
                  onCountChange={setAssignmentsCount}
                />
              )}

              {activeDrawer === 'scratchpad' && (
                <ClassroomScratchpad
                  lessonId={lesson.id}
                  userId={user.id}
                  readOnly={lesson.status !== 'scheduled'}
                />
              )}

              {activeDrawer === 'tools' && (
                <Tabs
                  value={toolsTab}
                  onValueChange={(next) => setToolsTab(next as ToolsTab)}
                  className="flex flex-col gap-4"
                >
                  <TabsList
                    aria-label="Công cụ buổi học"
                    className="flex h-auto w-full flex-nowrap items-stretch justify-between gap-1 rounded-xl p-1"
                  >
                    <TabsTrigger value="content" className="min-h-11 flex-1 px-2 text-xs">
                      Nội dung
                    </TabsTrigger>
                    <TabsTrigger value="notes" className="min-h-11 flex-1 px-2 text-xs">
                      Nhận xét
                    </TabsTrigger>
                    <TabsTrigger value="vocab" className="min-h-11 flex-1 px-2 text-xs">
                      Từ vựng
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="content" className="mt-0 flex flex-col gap-4">
                    <LessonAgendaPanel lesson={lesson} revision={lesson.version + agendaRev} />
                    <LessonPcePanel
                      verificationOpen={Date.parse(lesson.starts_at) <= nowMs}
                      lessonId={lesson.id}
                      role={role}
                      canManage={canTeach && lesson.status !== 'cancelled' && !enrollmentClosed}
                    />
                    <LessonAttachmentsPanel
                      lessonId={lesson.id}
                      canUpload={canTeach && lesson.status !== 'cancelled' && !enrollmentClosed}
                      refreshKey={lesson.version}
                    />
                  </TabsContent>

                  <TabsContent value="notes" className="mt-0">
                    <LessonNotes
                      key={lesson.id}
                      lessonId={lesson.id}
                      canEdit={canTeach && !enrollmentClosed && lesson.status !== 'cancelled'}
                      revision={lesson.version + notesRev}
                      hasNotes={lesson.has_notes || liveHasNotes}
                      studentEnrollmentId={studentEnrollmentId}
                    />
                  </TabsContent>

                  <TabsContent value="vocab" className="mt-0">
                    {canTeach ? (
                      <LessonVocabPushPanel
                        lessonId={lesson.id}
                        enrollmentId={lesson.enrollment_id}
                        revision={lesson.version}
                        canTeach={canTeach}
                        enrollmentClosed={enrollmentClosed}
                        lessonCancelled={lesson.status === 'cancelled'}
                      />
                    ) : (
                      <StudentLessonVocabList
                        lessonId={lesson.id}
                        enrollmentId={lesson.enrollment_id}
                        revision={lesson.version}
                      />
                    )}
                  </TabsContent>
                </Tabs>
              )}

              {activeDrawer === 'chat' && (
                <QuickLessonChat
                  user={user}
                  enrollmentId={lesson.enrollment_id}
                  lessonTeacherId={lesson.teacher_id}
                  enrollmentClosed={enrollmentClosed}
                />
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Bottom Floating Control Dock */}
      <footer className="flex w-full shrink-0 justify-center px-2 pt-1 pb-2.5 sm:px-4">
        <div
          data-testid="classroom-floating-dock"
          role="toolbar"
          aria-label="Điều khiển phòng học"
          className="flex max-w-full items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/95 px-2 py-1.5 shadow-xl sm:gap-2 sm:px-2.5"
        >
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] sm:flex-initial sm:gap-2">
            {/* 1. Micro */}
            <Button
              type="button"
              size="icon"
              variant={micEnabled ? 'secondary' : 'destructive'}
              className={cn(
                'shrink-0 rounded-full',
                micEnabled && 'border border-zinc-700 bg-zinc-800 text-zinc-100 hover:bg-zinc-700',
              )}
              aria-pressed={micEnabled}
              aria-label={micEnabled ? 'Micro đang bật' : 'Đã tắt micro'}
              title={micEnabled ? 'Micro đang bật' : 'Đã tắt micro'}
              disabled={mediaBusy || !readyToken || connectionMode !== 'webrtc_p2p'}
              onClick={() => void toggleMic()}
            >
              {micEnabled ? (
                <IconMicrophone stroke={1.75} aria-hidden="true" />
              ) : (
                <IconMicrophoneOff stroke={1.75} aria-hidden="true" />
              )}
            </Button>

            {/* 2. Camera */}
            <Button
              type="button"
              size="icon"
              variant={camEnabled ? 'default' : 'secondary'}
              className={cn(
                'shrink-0 rounded-full',
                !camEnabled && 'border border-zinc-700 bg-zinc-800 text-zinc-100 hover:bg-zinc-700',
              )}
              aria-pressed={camEnabled}
              aria-label={camEnabled ? 'Tắt camera' : 'Bật camera'}
              title={camEnabled ? 'Tắt camera' : 'Bật camera'}
              disabled={mediaBusy || !readyToken || connectionMode !== 'webrtc_p2p'}
              onClick={() => void toggleCamera()}
            >
              {camEnabled ? (
                <IconCamera stroke={1.75} aria-hidden="true" />
              ) : (
                <IconCameraOff stroke={1.75} aria-hidden="true" />
              )}
            </Button>

            {/* 3. Chia sẻ màn hình */}
            <Button
              type="button"
              size="icon"
              variant={screenSharing ? 'default' : 'secondary'}
              className={cn(
                'shrink-0 rounded-full',
                !screenSharing &&
                  'border border-zinc-700 bg-zinc-800 text-zinc-100 hover:bg-zinc-700',
              )}
              aria-pressed={screenSharing}
              aria-label={screenSharing ? 'Dừng chia sẻ' : 'Chia sẻ màn hình'}
              title={screenSharing ? 'Dừng chia sẻ' : 'Chia sẻ màn hình'}
              disabled={mediaBusy || !readyToken || connectionMode !== 'webrtc_p2p'}
              onClick={() => void toggleScreenShare()}
            >
              {screenSharing ? (
                <IconScreenShareOff stroke={1.75} aria-hidden="true" />
              ) : (
                <IconScreenShare stroke={1.75} aria-hidden="true" />
              )}
            </Button>

            <span className="hidden h-6 w-px shrink-0 bg-zinc-800 sm:block" aria-hidden="true" />

            {/* 4. Bảng trắng */}
            <Button
              type="button"
              size="icon"
              data-testid="dock-whiteboard-btn"
              variant={stageMode === 'whiteboard' ? 'default' : 'secondary'}
              className={cn(
                'shrink-0 rounded-full',
                stageMode === 'whiteboard'
                  ? 'bg-accent-brand text-accent-brand-foreground hover:bg-accent-brand/90'
                  : 'border border-zinc-700 bg-zinc-800 text-zinc-100 hover:bg-zinc-700',
              )}
              aria-pressed={stageMode === 'whiteboard'}
              aria-label="Bảng trắng"
              title="Bảng trắng"
              disabled={!readyToken}
              onClick={() => switchStageMode(stageMode === 'whiteboard' ? 'video' : 'whiteboard')}
            >
              <IconChalkboard stroke={1.75} aria-hidden="true" />
            </Button>

            {/* 5. Bài tập */}
            <Button
              type="button"
              size="icon"
              data-testid="dock-assignments-btn"
              variant={activeDrawer === 'assignments' ? 'default' : 'secondary'}
              className={cn(
                'relative shrink-0 rounded-full',
                activeDrawer !== 'assignments' &&
                  'border border-zinc-700 bg-zinc-800 text-zinc-100 hover:bg-zinc-700',
              )}
              aria-pressed={activeDrawer === 'assignments'}
              aria-label="Bài tập"
              title="Bài tập"
              onClick={() => toggleDrawer('assignments')}
            >
              <IconClipboardList stroke={1.75} aria-hidden="true" />
              {assignmentBadgeCount > 0 && (
                <span
                  data-testid="dock-assignments-badge"
                  className="absolute top-0 right-0 flex min-w-4.5 items-center justify-center rounded-full bg-accent-brand px-1 text-[10px] font-semibold leading-4.5 text-accent-brand-foreground tabular-nums"
                >
                  {assignmentBadgeCount > 9 ? '9+' : assignmentBadgeCount}
                </span>
              )}
            </Button>

            {/* 6. Bảng chung */}
            <Button
              type="button"
              size="icon"
              data-testid="dock-scratchpad-btn"
              variant={activeDrawer === 'scratchpad' ? 'default' : 'secondary'}
              className={cn(
                'shrink-0 rounded-full',
                activeDrawer !== 'scratchpad' &&
                  'border border-zinc-700 bg-zinc-800 text-zinc-100 hover:bg-zinc-700',
              )}
              aria-pressed={activeDrawer === 'scratchpad'}
              aria-label="Bảng chung"
              title="Bảng chung"
              onClick={() => toggleDrawer('scratchpad')}
            >
              <IconNotes stroke={1.75} aria-hidden="true" />
            </Button>

            {/* 7. Tài liệu & Nhận xét */}
            <Button
              type="button"
              size="icon"
              data-testid="dock-tools-btn"
              variant={activeDrawer === 'tools' ? 'default' : 'secondary'}
              className={cn(
                'relative shrink-0 rounded-full',
                activeDrawer !== 'tools' &&
                  'border border-zinc-700 bg-zinc-800 text-zinc-100 hover:bg-zinc-700',
              )}
              aria-pressed={activeDrawer === 'tools'}
              aria-label="Tài liệu & Nhận xét"
              title="Tài liệu & Nhận xét"
              onClick={() => toggleDrawer('tools')}
            >
              <IconBook stroke={1.75} aria-hidden="true" />
              {unreadTools && (
                <span
                  className="absolute top-1 right-1 size-2 rounded-full bg-accent-brand"
                  aria-hidden="true"
                />
              )}
            </Button>

            {/* 8. Chat */}
            <Button
              type="button"
              size="icon"
              data-testid="dock-chat-btn"
              variant={activeDrawer === 'chat' ? 'default' : 'secondary'}
              className={cn(
                'relative shrink-0 rounded-full',
                activeDrawer !== 'chat' &&
                  'border border-zinc-700 bg-zinc-800 text-zinc-100 hover:bg-zinc-700',
              )}
              aria-pressed={activeDrawer === 'chat'}
              aria-label="Chat"
              title="Chat"
              onClick={() => toggleDrawer('chat')}
            >
              <IconMessageCircle stroke={1.75} aria-hidden="true" />
              {unreadChat > 0 && (
                <span
                  data-testid="dock-chat-badge"
                  className="absolute top-0 right-0 flex min-w-4.5 items-center justify-center rounded-full bg-accent-brand px-1 text-[10px] font-semibold leading-4.5 text-accent-brand-foreground tabular-nums"
                >
                  {unreadChat > 9 ? '9+' : unreadChat}
                </span>
              )}
            </Button>
          </div>

          <span className="h-6 w-px shrink-0 bg-zinc-800" aria-hidden="true" />

          {/* 9. Rời phòng (always anchored on the right even on 390px/320px mobile) */}
          <Button
            type="button"
            data-testid="dock-leave-btn"
            variant="destructive"
            className="min-h-11 min-w-11 shrink-0 rounded-full px-3 sm:px-4"
            aria-label="Rời phòng"
            title="Rời phòng"
            onClick={() => void handleLeaveRoom()}
          >
            <IconPhoneOff data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            <span className="hidden sm:inline">Rời phòng</span>
          </Button>
        </div>
      </footer>
    </div>
  );
}
