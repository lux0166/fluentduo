import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  IconCamera,
  IconCameraOff,
  IconClock,
  IconExternalLink,
  IconMicrophone,
  IconMicrophoneOff,
  IconPhoneOff,
  IconRefresh,
  IconScreenShare,
  IconScreenShareOff,
  IconSend,
  IconUsers,
  IconVideo,
  IconVolume,
} from '@tabler/icons-react';
import {
  isSessionLogoutInProgress,
  registerPreLogoutHook,
  request,
  safeHttpsUrl,
  useAction,
  useLoad,
} from './api';
import type { Enrollment, Lesson, Output, User } from './api';
import {
  getLessonAttendanceLog,
  issueClassroomToken,
  recordClassroomPresence,
  sendClassroomSignal,
  type ClassroomAttendanceLogResponse,
  type ClassroomTokenResponse,
} from './classroom-booking-api';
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
  computeLivePresenceSeconds,
  formatWaitDurationVi,
  getClassroomWindowState,
} from './classroom-window';
import { errorCode, errorMessage } from './copy';
import { fullDay, getUserTimezone, timeLabel, timeRange, timezoneDisplayLabel } from './dates';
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
import { Empty, Heading, LoadState, Notice, TextLink } from './ui';

type ThreadsPage = Output<'/api/v1/chat/threads'>;
type MessagesPage = Output<'/api/v1/chat/threads/{id}/messages'>;

type SidebarTab = 'agenda' | 'scratchpad' | 'notes' | 'vocab' | 'chat';

const STATUS_BADGE_LABELS: Record<
  WebRtcConnectionStatus,
  { label: string; variant: 'info' | 'success' | 'warning' | 'destructive' | 'secondary' }
> = {
  idle: { label: 'Chưa kết nối', variant: 'secondary' },
  waiting_peer: { label: 'Đang chờ người học/giáo viên vào lớp', variant: 'info' },
  connecting: { label: 'Đang thiết lập kết nối P2P…', variant: 'info' },
  connected: { label: 'Đã kết nối trực tiếp 1-1', variant: 'success' },
  reconnecting: { label: 'Đang kết nối lại…', variant: 'warning' },
  failed: { label: 'Kết nối P2P gián đoạn', variant: 'destructive' },
  disconnected: { label: 'Đã ngắt kết nối', variant: 'secondary' },
};

function resolveStatusBadgeMeta(
  status: WebRtcConnectionStatus,
  role: 'student' | 'teacher',
): { label: string; variant: 'info' | 'success' | 'warning' | 'destructive' | 'secondary' } {
  if (status === 'waiting_peer') {
    return {
      label: role === 'teacher' ? 'Đang chờ học viên vào lớp' : 'Đang chờ giáo viên vào lớp',
      variant: 'info',
    };
  }
  return STATUS_BADGE_LABELS[status];
}

function formatPresenceSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins <= 0) return `${secs} giây`;
  return secs > 0 ? `${mins} phút ${secs} giây` : `${mins} phút`;
}

export function hasActiveRemoteVideo(
  remoteStream: Pick<MediaStream, 'getVideoTracks'> | null,
  remoteMedia: PeerMediaState,
  remoteMediaKnown = false,
): boolean {
  if (!remoteStream) return false;
  if (remoteMediaKnown) {
    return remoteMedia.video || remoteMedia.screen;
  }
  if (remoteMedia.video || remoteMedia.screen) return true;
  const videoTracks =
    typeof remoteStream.getVideoTracks === 'function' ? remoteStream.getVideoTracks() : [];
  return videoTracks.some((track) => track.readyState === 'live' && track.enabled && !track.muted);
}

export function ClassroomCameraOffOverlay({
  role,
  peerConnected,
  peerName,
  localName,
  remoteMedia,
  localMicEnabled,
  localCamEnabled,
}: {
  role: 'student' | 'teacher';
  peerConnected: boolean;
  peerName: string;
  localName: string;
  remoteMedia: PeerMediaState;
  localMicEnabled: boolean;
  localCamEnabled: boolean;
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
              className="flex size-20 items-center justify-center rounded-full border border-slate-700 bg-slate-800 text-xl font-semibold tracking-wide text-slate-100"
              aria-hidden="true"
            >
              {peerInitials}
            </div>
            <div className="flex flex-col items-center gap-1">
              <p className="m-0 text-sm font-semibold text-slate-100">{resolvedPeerName}</p>
              <p className="m-0 text-xs text-slate-300">{peerRoleLabel} đang trong lớp</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900/90 px-3 py-1 text-slate-200">
                {remoteMedia.audio ? (
                  <IconMicrophone size={14} stroke={1.75} aria-hidden="true" />
                ) : (
                  <IconMicrophoneOff size={14} stroke={1.75} aria-hidden="true" />
                )}
                <span>{remoteMedia.audio ? 'Micro đang bật' : 'Đã tắt micro'}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900/90 px-3 py-1 text-slate-300">
                <IconCameraOff size={14} stroke={1.75} aria-hidden="true" />
                <span>Camera đang tắt</span>
              </span>
            </div>
          </>
        ) : (
          <>
            <IconVideo size={28} stroke={1.75} className="text-slate-300" aria-hidden="true" />
            <p className="m-0 text-sm font-semibold">
              {role === 'teacher'
                ? 'Đang chờ học viên tham gia phòng học'
                : 'Đang chờ giáo viên tham gia phòng học'}
            </p>
            <p className="m-0 max-w-md text-xs text-slate-300">
              Phòng học P2P 1-1 sẵn sàng cho {localName}. Thời gian tham gia của bạn đang được tự
              động ghi nhận.
            </p>
          </>
        )}
      </div>

      {!localCamEnabled && (
        <div
          className="absolute right-3 bottom-3 flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/90 px-2.5 py-2 text-xs text-slate-100"
          data-testid="classroom-local-avatar"
        >
          <span
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-slate-100"
            aria-hidden="true"
          >
            {localInitials}
          </span>
          <div className="flex flex-col leading-tight">
            <span className="font-medium text-slate-100">Bạn</span>
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-300">
              {localMicEnabled ? (
                <IconMicrophone size={12} stroke={1.75} aria-hidden="true" />
              ) : (
                <IconMicrophoneOff size={12} stroke={1.75} aria-hidden="true" />
              )}
              <span>{localMicEnabled ? 'Mic bật' : 'Mic tắt'} · Camera tắt</span>
            </span>
          </div>
        </div>
      )}
    </>
  );
}

function ClassroomPreflightCheck() {
  const [testing, setTesting] = useState(false);
  const [speakerTesting, setSpeakerTesting] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [devices, setDevices] = useState<{ mics: number; cams: number; speakers: number } | null>(
    null,
  );
  const [stream, setStream] = useState<MediaStream | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopPreview = useCallback(() => {
    if (rafRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setStream(null);
    setMicLevel(0);
  }, []);

  useEffect(() => {
    const el = videoRef.current;
    if (el) el.srcObject = stream;
  }, [stream]);

  useEffect(() => stopPreview, [stopPreview]);

  async function runDeviceCheck() {
    if (testing) return;
    setError('');
    setNotice('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError('Trình duyệt hiện tại không hỗ trợ kiểm tra micro và camera.');
      return;
    }
    setTesting(true);
    stopPreview();
    try {
      let acquired: MediaStream;
      try {
        acquired = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      } catch {
        acquired = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      }
      streamRef.current = acquired;
      setStream(acquired);

      if (navigator.mediaDevices.enumerateDevices) {
        const list = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        setDevices({
          mics: list.filter((d) => d.kind === 'audioinput').length,
          cams: list.filter((d) => d.kind === 'videoinput').length,
          speakers: list.filter((d) => d.kind === 'audiooutput').length,
        });
      }

      if (acquired.getAudioTracks().length > 0 && typeof window !== 'undefined') {
        const AudioCtx =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(acquired);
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
            setMicLevel(Math.min(100, Math.round(rms * 280)));
            rafRef.current = window.requestAnimationFrame(tick);
          };
          tick();
        }
      }
      setNotice('Đã kiểm tra thiết bị. Hãy thử nói vào micro để xem thanh tín hiệu.');
    } catch {
      setError('Không thể truy cập micro hoặc camera. Kiểm tra quyền trình duyệt rồi thử lại.');
    } finally {
      setTesting(false);
    }
  }

  async function handleTestSpeaker() {
    if (speakerTesting) return;
    setSpeakerTesting(true);
    setError('');
    const ok = await playSpeakerTestTone();
    setSpeakerTesting(false);
    if (ok) {
      setNotice(
        'Đã phát âm báo thử qua loa. Nếu bạn nghe thấy tiếng bíp ngắn, loa hoạt động bình thường.',
      );
    } else {
      setError('Không thể phát âm thử loa trên trình duyệt hiện tại.');
    }
  }

  return (
    <div
      className="flex flex-col gap-3 rounded-xl border border-border bg-muted/25 p-4"
      data-testid="classroom-preflight-check"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            Kiểm tra micro, camera và loa trước khi vào lớp
          </h2>
          <p className="text-xs text-muted-foreground">
            Kiểm tra thiết bị sẵn sàng ngay trong phòng chờ để không gián đoạn đầu giờ.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={testing}
            onClick={() => (stream ? stopPreview() : void runDeviceCheck())}
          >
            <IconCamera data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            <span>
              {testing ? 'Đang kiểm tra…' : stream ? 'Tắt kiểm tra' : 'Thử micro & camera'}
            </span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={speakerTesting}
            onClick={() => void handleTestSpeaker()}
          >
            <IconVolume data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            <span>{speakerTesting ? 'Đang phát…' : 'Thử loa'}</span>
          </Button>
        </div>
      </div>

      {stream && (
        <div className="grid gap-3 sm:grid-cols-[200px_minmax(0,1fr)]">
          <div className="flex aspect-video items-center justify-center overflow-hidden rounded-lg border border-border bg-slate-950 text-slate-200">
            {stream.getVideoTracks().length > 0 ? (
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="px-2 text-center text-xs">Không có tín hiệu camera</span>
            )}
          </div>
          <div className="flex flex-col justify-center gap-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">Tín hiệu micro</span>
              <span className="tabular-nums text-muted-foreground">{micLevel}%</span>
            </div>
            <div
              className="h-2.5 w-full overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label="Mức âm thanh micro"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={micLevel}
            >
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-75"
                style={{ width: `${micLevel}%` }}
              />
            </div>
            {devices && (
              <p className="text-muted-foreground tabular-nums">
                Phát hiện: {devices.mics} micro · {devices.cams} camera · {devices.speakers} thiết
                bị loa.
              </p>
            )}
          </div>
        </div>
      )}

      {notice && <Notice>{notice}</Notice>}
      {error && <Notice error>{error}</Notice>}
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
    return (
      <Empty>Chưa có luồng chat trực tiếp giữa bạn và giáo viên đứng lớp của buổi học này.</Empty>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        ref={scrollRef}
        className="flex max-h-72 flex-col gap-2 overflow-y-auto rounded-xl border border-border bg-muted/25 p-3"
        role="log"
        aria-label="Tin nhắn nhanh trong lớp"
      >
        {messages.length === 0 ? (
          <p className="text-xs text-muted-foreground">Chưa có tin nhắn nào trong lớp.</p>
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
        <Notice tone="info">Hồ sơ học đã kết thúc nên không thể gửi tin nhắn mới.</Notice>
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
            aria-label="Nhập tin nhắn nhanh"
            placeholder="Nhắn nhanh trong lớp..."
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

export function ClassroomRoomPage({ user, role }: { user: User; role: 'student' | 'teacher' }) {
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

  const [activeTab, setActiveTab] = useState<SidebarTab>('agenda');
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

  const [nowMs, setNowMs] = useState(() => Date.now());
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
  const windowState = loadedLesson ? getClassroomWindowState(loadedLesson, nowMs) : null;

  useEffect(() => {
    const intervalMs = windowState?.state === 'open' ? 1_000 : 15_000;
    const timer = window.setInterval(() => {
      if (!isSessionLogoutInProgress()) setNowMs(Date.now());
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [windowState?.state]);

  const tokenLoad = useLoad(
    `classroom-token:${lessonId}:${windowState?.state ?? 'pending'}`,
    async (signal) => {
      if (!loadedLesson || !windowState || isSessionLogoutInProgress()) {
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
          message: 'Buổi học đã bị hủy nên không thể mở phòng học.',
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

  const tokenResult = tokenLoad.result.state === 'ready' ? tokenLoad.result.data : null;
  const readyToken = tokenResult?.state === 'ready' ? tokenResult.data : null;
  const connectionMode = readyToken
    ? resolveClassroomConnectionMode(readyToken, isWebRtcSupported())
    : null;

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
    attachMediaStreamToVideoElement(localVideoRef.current, localStream);
  }, [localStream, camEnabled]);

  useEffect(() => {
    attachMediaStreamToVideoElement(remoteVideoRef.current, remoteStream);
  }, [remoteStream]);

  // Connect real WebRTC P2P + presence heartbeat when token is ready
  useEffect(() => {
    mountedRef.current = true;
    if (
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
      onError: (msg) => {
        if (mountedRef.current) setRtcError(msg);
      },
    });
    controllerRef.current = ctrl;

    let cancelled = false;
    async function bootMediaAndConnect() {
      let initialStream = localStreamRef.current;
      if (
        !initialStream &&
        typeof navigator !== 'undefined' &&
        navigator.mediaDevices?.getUserMedia
      ) {
        try {
          initialStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          if (cancelled || !mountedRef.current || isSessionLogoutInProgress()) {
            initialStream.getTracks().forEach((t) => t.stop());
            return;
          }
          localStreamRef.current = initialStream;
          setLocalStream(initialStream);
          setMicEnabled(true);
        } catch {
          if (mountedRef.current && !cancelled && !isSessionLogoutInProgress()) {
            setMicEnabled(false);
            setMediaNotice(
              'Chưa cấp quyền micro. Bạn vẫn có thể nghe và bật micro/camera sau khi cấp quyền.',
            );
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
  }, [readyToken?.session_id, loadedLesson?.id, connectionMode, reloadAttendance]);

  // Listen for WebRTC signaling & peer presence over SSE
  useRealtimeStream(
    {
      'classroom.signal': (payload) => {
        if (payload.lesson_id !== lessonId) return;
        void controllerRef.current?.handleSignalEvent(payload);
      },
      'classroom.peer': (payload) => {
        if (payload.lesson_id !== lessonId || isSessionLogoutInProgress()) return;
        reloadAttendance();
        void controllerRef.current?.handlePeerEvent(payload);
      },
    },
    { enabled: Boolean(readyToken && connectionMode === 'webrtc_p2p'), userId: user.id },
  );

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
      setMediaNotice('Trình duyệt hiện tại không hỗ trợ micro cục bộ.');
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
        setMediaNotice('Không thể truy cập micro. Kiểm tra quyền trình duyệt rồi thử lại.');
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
      setMediaNotice('Trình duyệt hiện tại không hỗ trợ camera cục bộ.');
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
        setMediaNotice('Không thể truy cập camera. Kiểm tra quyền trình duyệt rồi thử lại.');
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
        setMediaNotice('Bạn đã hủy chia sẻ màn hình hoặc trình duyệt chưa cấp quyền.');
      }
    } finally {
      if (mountedRef.current) setMediaBusy(false);
    }
  }

  async function handleLeaveRoom() {
    await controllerRef.current?.disconnect().catch(() => undefined);
    void navigate(backHref);
  }

  if (lessonLoad.result.state !== 'ready') {
    return (
      <div className="flex flex-col gap-4">
        <TextLink direction="back" to={backHref}>
          Về chi tiết buổi học
        </TextLink>
        <LoadState
          {...(lessonLoad.result.state === 'error' && {
            message: lessonLoad.result.message,
            retry: lessonLoad.reload,
          })}
        />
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
  const presenceNowMs = nowMs - serverClockOffsetMs;
  const teacherLivePresence = computeLivePresenceSeconds({
    serverTotalSeconds: attendance?.summary.teacher.total_present_seconds ?? 0,
    events: attendance?.events,
    role: 'teacher',
    localActiveSinceMs: role === 'teacher' ? localJoinedAtMs : null,
    nowMs: presenceNowMs,
  });
  const studentLivePresence = computeLivePresenceSeconds({
    serverTotalSeconds: attendance?.summary.student.total_present_seconds ?? 0,
    events: attendance?.events,
    role: 'student',
    localActiveSinceMs: role === 'student' ? localJoinedAtMs : null,
    nowMs: presenceNowMs,
  });
  const timerState = formatLessonTimer(lesson.starts_at, lesson.ends_at, nowMs);
  const statusMeta = resolveStatusBadgeMeta(rtcStatus, role);
  const viewerTzLabel = timezoneDisplayLabel(getUserTimezone());
  const showRemoteVideo = hasActiveRemoteVideo(remoteStream, remoteMedia, remoteMediaKnown);
  const peerDisplayName =
    role === 'teacher'
      ? (lesson.student_display_name ?? 'Học viên')
      : (lesson.teacher_display_name ?? 'Giáo viên');

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TextLink direction="back" to={backHref}>
          Về chi tiết buổi học
        </TextLink>
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant={
              timerState.phase === 'overtime'
                ? 'warning'
                : timerState.phase === 'live'
                  ? 'success'
                  : 'secondary'
            }
            className="pill tabular-nums"
            data-testid="classroom-lesson-timer"
          >
            <IconClock size={14} stroke={1.9} aria-hidden="true" />
            <span>{timerState.label}</span>
          </Badge>
          {readyToken && connectionMode === 'webrtc_p2p' && (
            <Badge variant={statusMeta.variant} className="pill">
              {statusMeta.label}
            </Badge>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const nextNow = Date.now();
              setNowMs(nextNow);
              if (controllerRef.current) {
                void controllerRef.current.reconnect().catch(() => undefined);
              } else if (
                windowState?.state === 'open' &&
                getClassroomWindowState(lesson, nextNow).state === 'open'
              ) {
                tokenLoad.reload();
              }
              attendanceLoad.reload();
            }}
          >
            <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            <span>Kết nối lại</span>
          </Button>
        </div>
      </div>

      <Heading
        title="Phòng học 1-1 trực tiếp"
        description={`${fullDay(lesson.starts_at)} · ${timeRange(lesson.starts_at, lesson.ends_at)} (${lesson.duration_minutes} phút · ${viewerTzLabel})`}
      />

      {windowState?.state === 'too_early' ? (
        <Card data-testid="classroom-waiting-card">
          <CardContent className="flex flex-col gap-4 p-6">
            <Notice tone="warning">
              Phòng học mở lúc {timeLabel(windowState.opensAtIso)} ngày{' '}
              {fullDay(windowState.opensAtIso)} (trước giờ học 15 phút, còn khoảng{' '}
              {formatWaitDurationVi(windowState.minutesUntilOpen)}).
            </Notice>
            <ClassroomPreflightCheck />
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                onClick={() => {
                  setNowMs(Date.now());
                }}
              >
                Kiểm tra lại phòng học
              </Button>
              <Button variant="outline" asChild>
                <Link to={backHref}>Về chi tiết buổi học</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : tokenLoad.result.state === 'loading' || tokenResult?.state === 'pending' ? (
        <LoadState />
      ) : tokenResult?.state === 'unavailable' ? (
        <Card>
          <CardContent className="flex flex-col gap-4 p-6">
            <Notice tone={tokenResult.code === 'CLASSROOM_NOT_OPEN_YET' ? 'warning' : 'error'}>
              {tokenResult.message}
            </Notice>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                onClick={() => {
                  const nextNow = Date.now();
                  setNowMs(nextNow);
                  if (
                    windowState?.state === 'open' &&
                    getClassroomWindowState(lesson, nextNow).state === 'open'
                  ) {
                    tokenLoad.reload();
                  }
                }}
              >
                Thử vào lại phòng học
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
                      <IconExternalLink data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                      <span>Mở liên kết dự phòng ({fallbackMeet.host})</span>
                    </a>
                  </Button>
                  <span id={newTabHintId} className="sr-only">
                    Mở trong tab mới
                  </span>
                </>
              )}
              <Button variant="outline" asChild>
                <Link to={backHref}>Về chi tiết buổi học</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : readyToken ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(390px,1fr)] xl:grid-cols-[minmax(0,1.35fr)_minmax(410px,1fr)]">
          <div className="flex flex-col gap-4" data-testid="classroom-video-stage">
            <Card>
              <CardContent className="flex flex-col gap-4 p-4 sm:p-5">
                {connectionMode === 'fallback' ? (
                  <div className="flex flex-col gap-3 rounded-2xl border border-border bg-muted/30 p-5">
                    <Notice tone="warning">
                      Trình duyệt này chưa hỗ trợ WebRTC P2P trực tiếp. Bạn có thể chuyển sang liên
                      kết phòng học dự phòng bên dưới.
                    </Notice>
                    {fallbackMeet ? (
                      <div>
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
                            <span>Mở phòng dự phòng ({fallbackMeet.host})</span>
                          </a>
                        </Button>
                        <span id={newTabHintId} className="sr-only">
                          Mở trong tab mới
                        </span>
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Buổi học này chưa có liên kết dự phòng. Hãy dùng trình duyệt hiện đại
                        (Chrome, Edge, Safari, Firefox) để tham gia trực tiếp.
                      </p>
                    )}
                  </div>
                ) : connectionMode === 'external_provider' && externalRoom ? (
                  <div className="flex flex-col gap-3 rounded-2xl border border-border bg-muted/30 p-5">
                    <p className="text-sm font-semibold text-foreground">
                      Phòng học trực tuyến ({readyToken.provider}) đã sẵn sàng.
                    </p>
                    <div>
                      <Button asChild>
                        <a
                          href={externalRoom.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-describedby={newTabHintId}
                        >
                          <IconExternalLink
                            data-icon="inline-start"
                            stroke={1.75}
                            aria-hidden="true"
                          />
                          <span>Mở phòng video ({externalRoom.host})</span>
                        </a>
                      </Button>
                      <span id={newTabHintId} className="sr-only">
                        Mở trong tab mới
                      </span>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="relative flex aspect-video max-h-[340px] w-full flex-col items-center justify-center overflow-hidden rounded-2xl border border-border bg-slate-950 text-slate-100 xl:max-h-[420px]">
                      {remoteStream && (
                        <video
                          ref={attachRemoteVideo}
                          autoPlay
                          playsInline
                          className={cn(
                            'h-full w-full object-cover',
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
                          <Badge variant="secondary" className="bg-slate-900/80 text-slate-100">
                            {role === 'teacher' ? 'Học viên trực tuyến' : 'Giáo viên trực tuyến'}
                          </Badge>
                          {remoteMedia.screen && (
                            <Badge variant="info" className="bg-slate-900/85 text-slate-100">
                              Đang chia sẻ màn hình
                            </Badge>
                          )}
                          {showRemoteVideo && !remoteMedia.audio && (
                            <Badge variant="secondary" className="bg-slate-900/80 text-slate-200">
                              Đang tắt micro
                            </Badge>
                          )}
                        </div>
                      )}

                      {camEnabled && localStream && (
                        <div className="absolute right-3 bottom-3 w-36 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-lg sm:w-44">
                          <video
                            ref={attachLocalVideo}
                            autoPlay
                            muted
                            playsInline
                            className="aspect-video w-full object-cover"
                          />
                        </div>
                      )}
                    </div>

                    {rtcError && <Notice error>{rtcError}</Notice>}
                    {mediaNotice && <Notice tone="info">{mediaNotice}</Notice>}

                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          variant={micEnabled ? 'outline' : 'destructive'}
                          size="sm"
                          className="px-2.5 text-xs"
                          aria-pressed={micEnabled}
                          disabled={mediaBusy}
                          onClick={() => void toggleMic()}
                        >
                          {micEnabled ? (
                            <IconMicrophone
                              data-icon="inline-start"
                              stroke={1.75}
                              aria-hidden="true"
                            />
                          ) : (
                            <IconMicrophoneOff
                              data-icon="inline-start"
                              stroke={1.75}
                              aria-hidden="true"
                            />
                          )}
                          <span>{micEnabled ? 'Micro đang bật' : 'Đã tắt micro'}</span>
                        </Button>
                        <Button
                          type="button"
                          variant={camEnabled ? 'default' : 'outline'}
                          size="sm"
                          className="px-2.5 text-xs"
                          aria-pressed={camEnabled}
                          disabled={mediaBusy}
                          onClick={() => void toggleCamera()}
                        >
                          {camEnabled ? (
                            <IconCamera data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                          ) : (
                            <IconCameraOff
                              data-icon="inline-start"
                              stroke={1.75}
                              aria-hidden="true"
                            />
                          )}
                          <span>{camEnabled ? 'Tắt camera' : 'Bật camera'}</span>
                        </Button>
                        <Button
                          type="button"
                          variant={screenSharing ? 'default' : 'outline'}
                          size="sm"
                          className="px-2.5 text-xs"
                          aria-pressed={screenSharing}
                          disabled={mediaBusy}
                          onClick={() => void toggleScreenShare()}
                        >
                          {screenSharing ? (
                            <IconScreenShareOff
                              data-icon="inline-start"
                              stroke={1.75}
                              aria-hidden="true"
                            />
                          ) : (
                            <IconScreenShare
                              data-icon="inline-start"
                              stroke={1.75}
                              aria-hidden="true"
                            />
                          )}
                          <span>{screenSharing ? 'Dừng chia sẻ' : 'Chia sẻ màn hình'}</span>
                        </Button>
                      </div>

                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        className="px-3 text-xs"
                        onClick={() => void handleLeaveRoom()}
                      >
                        <IconPhoneOff data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                        <span>Rời phòng</span>
                      </Button>
                    </div>
                  </>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                  <div className="flex flex-wrap items-center gap-3">
                    <span>Phòng học 1-1 mã hóa trực tiếp (WebRTC P2P)</span>
                    {fallbackMeet && (
                      <>
                        <a
                          href={fallbackMeet.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-describedby={newTabHintId}
                          className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
                        >
                          <IconExternalLink size={13} stroke={1.75} aria-hidden="true" />
                          <span>Liên kết dự phòng ({fallbackMeet.host})</span>
                        </a>
                        <span id={newTabHintId} className="sr-only">
                          Mở trong tab mới
                        </span>
                      </>
                    )}
                  </div>
                  <span className="tabular-nums">
                    Phiên học có hiệu lực tới {timeLabel(readyToken.expires_at)}
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <IconUsers size={18} stroke={1.75} aria-hidden="true" />
                  <span>Điểm danh tự động</span>
                </div>
                {attendance || localJoinedAtMs !== null ? (
                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      {teacherLivePresence.active && (
                        <span
                          className="size-2 rounded-full bg-status-success-fg"
                          aria-hidden="true"
                        />
                      )}
                      Giáo viên:{' '}
                      <strong className="text-foreground">
                        {formatPresenceSeconds(teacherLivePresence.seconds)}
                      </strong>
                      {teacherLivePresence.active && (
                        <span className="text-status-success-fg">(Đang trong lớp)</span>
                      )}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      {studentLivePresence.active && (
                        <span
                          className="size-2 rounded-full bg-status-success-fg"
                          aria-hidden="true"
                        />
                      )}
                      Học viên:{' '}
                      <strong className="text-foreground">
                        {formatPresenceSeconds(studentLivePresence.seconds)}
                      </strong>
                      {studentLivePresence.active && (
                        <span className="text-status-success-fg">(Đang trong lớp)</span>
                      )}
                    </span>
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    Hệ thống tự động ghi nhận thời gian tham gia của giáo viên và học viên.
                  </span>
                )}
              </CardContent>
            </Card>
          </div>

          <aside className="flex flex-col gap-3 pb-4" data-testid="classroom-sidebar">
            <Card>
              <CardContent className="p-4">
                <Tabs
                  value={activeTab}
                  onValueChange={(next) => setActiveTab(next as SidebarTab)}
                  className="flex flex-col gap-4"
                >
                  <TabsList
                    aria-label="Công cụ trong phòng học"
                    className="flex h-auto w-full flex-nowrap items-stretch justify-between gap-0.5 overflow-x-auto rounded-2xl p-1 [scrollbar-width:none]"
                  >
                    <TabsTrigger
                      value="agenda"
                      className="min-h-11 flex-1 px-1.5 text-[11px] sm:text-xs xl:px-2"
                    >
                      Nội dung
                    </TabsTrigger>
                    <TabsTrigger
                      value="scratchpad"
                      className="min-h-11 flex-1 px-1.5 text-[11px] sm:text-xs xl:px-2"
                    >
                      Bảng chung
                    </TabsTrigger>
                    <TabsTrigger
                      value="notes"
                      className="min-h-11 flex-1 px-1.5 text-[11px] sm:text-xs xl:px-2"
                    >
                      Nhận xét
                    </TabsTrigger>
                    <TabsTrigger
                      value="vocab"
                      className="min-h-11 flex-1 px-1.5 text-[11px] sm:text-xs xl:px-2"
                    >
                      Từ vựng
                    </TabsTrigger>
                    <TabsTrigger
                      value="chat"
                      className="min-h-11 flex-1 px-1.5 text-[11px] sm:text-xs xl:px-2"
                    >
                      Chat
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="agenda" className="mt-0 flex flex-col gap-4">
                    <LessonAgendaPanel lesson={lesson} revision={lesson.version} />
                    <LessonPcePanel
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
                  <TabsContent value="scratchpad" className="mt-0">
                    <ClassroomScratchpad
                      lessonId={lesson.id}
                      userId={user.id}
                      readOnly={lesson.status === 'cancelled'}
                    />
                  </TabsContent>
                  <TabsContent value="notes" className="mt-0">
                    <LessonNotes
                      key={lesson.id}
                      lessonId={lesson.id}
                      canEdit={canTeach && !enrollmentClosed && lesson.status !== 'cancelled'}
                      revision={lesson.version}
                      hasNotes={lesson.has_notes}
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
                  <TabsContent value="chat" className="mt-0">
                    <QuickLessonChat
                      user={user}
                      enrollmentId={lesson.enrollment_id}
                      lessonTeacherId={lesson.teacher_id}
                      enrollmentClosed={enrollmentClosed}
                    />
                  </TabsContent>
                </Tabs>
              </CardContent>
            </Card>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
