import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import {
  IconCamera,
  IconCameraOff,
  IconExternalLink,
  IconMicrophone,
  IconMicrophoneOff,
  IconPhoneOff,
  IconRefresh,
  IconSend,
  IconUsers,
  IconVideo,
} from '@tabler/icons-react';
import { request, safeHttpsUrl, useAction, useLoad } from './api';
import type { Lesson, Output, User } from './api';
import { formatWaitDurationVi, getClassroomWindowState } from './classroom-window';
import { errorCode, errorMessage } from './copy';
import { fullDay, timeLabel, timeRange } from './dates';
import { LessonAgendaPanel } from './lesson-agenda';
import { LessonNotes } from './lesson-notes';
import { LessonVocabPushPanel, StudentLessonVocabList } from './lesson-vocab-push';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input as TextInput } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Empty, Heading, LoadState, Notice, TextLink } from './ui';

type TokenResponse = Output<'/api/v1/lessons/{id}/classroom/token', 'post'>;
type AttendanceResponse = Output<'/api/v1/lessons/{id}/attendance-log'>;
type ThreadsPage = Output<'/api/v1/chat/threads'>;
type MessagesPage = Output<'/api/v1/chat/threads/{id}/messages'>;

type SidebarTab = 'agenda' | 'notes' | 'vocab' | 'chat';

function formatPresenceSeconds(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  if (mins <= 0) return `${seconds} giây`;
  return `${mins} phút`;
}

function QuickLessonChat({ user, enrollmentId }: { user: User; enrollmentId: string }) {
  const [draft, setDraft] = useState('');
  const action = useAction();

  const threadsLoad = useLoad(
    `classroom-chat-threads:${user.id}:${enrollmentId}`,
    (signal) => request<ThreadsPage>('/chat/threads?limit=50', { signal }),
    { retainOnReload: true },
  );

  const thread = useMemo(() => {
    const items =
      threadsLoad.result.state === 'ready' && Array.isArray(threadsLoad.result.data?.items)
        ? threadsLoad.result.data.items
        : [];
    return items.find((item) => item.enrollment_id === enrollmentId) ?? items[0];
  }, [threadsLoad.result, enrollmentId]);

  const messagesLoad = useLoad(
    thread ? `classroom-chat-messages:${thread.id}` : 'classroom-chat-messages:none',
    async (signal) => {
      if (!thread) return { items: [], next_cursor: null } satisfies MessagesPage;
      return request<MessagesPage>(
        `/chat/threads/${encodeURIComponent(thread.id)}/messages?limit=30`,
        { signal },
      );
    },
    { retainOnReload: true },
  );

  const messages = useMemo(() => {
    const raw =
      messagesLoad.result.state === 'ready' && Array.isArray(messagesLoad.result.data?.items)
        ? messagesLoad.result.data.items
        : [];
    return [...raw].sort(
      (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id),
    );
  }, [messagesLoad.result]);

  if (threadsLoad.result.state === 'loading') return <LoadState />;
  if (!thread) {
    return <Empty>Chưa có luồng chat trực tiếp cho hồ sơ học này.</Empty>;
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex max-h-72 flex-col gap-2 overflow-y-auto rounded-xl border border-border bg-muted/25 p-3">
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
                <p className="mt-0.5 whitespace-pre-wrap">{msg.body}</p>
                <p className="mt-1 text-[10px] opacity-70">{timeLabel(msg.created_at)}</p>
              </div>
            );
          })
        )}
      </div>
      {action.error && <Notice error>{action.error}</Notice>}
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = draft.trim();
          if (!trimmed || action.busy) return;
          void action.run(async () => {
            await action.send(
              `/chat/threads/${encodeURIComponent(thread.id)}/messages`,
              { method: 'POST', body: { body: trimmed } },
              true,
            );
            setDraft('');
            messagesLoad.reload();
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
    </div>
  );
}

export function ClassroomRoomPage({ user, role }: { user: User; role: 'student' | 'teacher' }) {
  const newTabHintId = useId();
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
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaNotice, setMediaNotice] = useState('');
  const [mediaStream, setMediaStream] = useState<MediaStream | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(true);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const lessonLoad = useLoad(`classroom-lesson:${lessonId}`, (signal) =>
    request<Lesson>(`/lessons/${encodeURIComponent(lessonId)}`, { signal }),
  );
  const loadedLesson = lessonLoad.result.state === 'ready' ? lessonLoad.result.data : null;
  const windowState = loadedLesson ? getClassroomWindowState(loadedLesson, nowMs) : null;

  useEffect(() => {
    if (windowState?.state !== 'too_early') return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [windowState?.state]);

  const tokenLoad = useLoad(
    `classroom-token:${lessonId}:${windowState?.state ?? 'pending'}`,
    async (signal) => {
      if (!loadedLesson || !windowState) {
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
        const data = await request<TokenResponse>(
          `/lessons/${encodeURIComponent(lessonId)}/classroom/token`,
          { method: 'POST', signal },
        );
        if (!data || typeof data.token !== 'string' || typeof data.room_url !== 'string') {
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
          code: errorCode(caught) ?? 'REQUEST_FAILED',
          message: errorMessage(caught),
        };
      }
    },
    { retainOnReload: true },
  );

  const attendanceLoad = useLoad(
    `classroom-attendance:${lessonId}`,
    async (signal) => {
      try {
        const data = await request<Partial<AttendanceResponse>>(
          `/lessons/${encodeURIComponent(lessonId)}/attendance-log`,
          { signal },
        );
        if (!data || !data.summary || !data.summary.student || !data.summary.teacher) {
          return null;
        }
        return data as AttendanceResponse;
      } catch {
        return null;
      }
    },
    { retainOnReload: true },
  );

  useEffect(() => {
    const videoEl = videoRef.current;
    if (videoEl) {
      videoEl.srcObject = mediaStream;
    }
  }, [mediaStream]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    };
  }, [lessonId]);

  async function toggleMic() {
    if (mediaBusy) return;
    setMediaNotice('');
    const nextEnabled = !micEnabled;
    const currentStream = mediaStreamRef.current;

    if (!currentStream) {
      setMicEnabled(nextEnabled);
      return;
    }

    const audioTracks = currentStream.getAudioTracks();
    if (!nextEnabled) {
      audioTracks.forEach((track) => {
        track.enabled = false;
      });
      setMicEnabled(false);
      return;
    }

    const liveAudioTracks = audioTracks.filter((track) => track.readyState === 'live');
    if (liveAudioTracks.length > 0) {
      liveAudioTracks.forEach((track) => {
        track.enabled = true;
      });
      setMicEnabled(true);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMediaNotice('Trình duyệt hoặc môi trường hiện tại không hỗ trợ micro cục bộ.');
      return;
    }

    setMediaBusy(true);
    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const newTracks = audioStream.getAudioTracks();
      if (!mountedRef.current || mediaStreamRef.current !== currentStream) {
        newTracks.forEach((track) => track.stop());
        return;
      }
      audioTracks.forEach((track) => {
        currentStream.removeTrack(track);
      });
      newTracks.forEach((track) => {
        track.enabled = true;
        currentStream.addTrack(track);
      });
      if (newTracks.length === 0) {
        setMediaNotice('Không tìm thấy thiết bị micro hoạt động.');
        return;
      }
      setMicEnabled(true);
    } catch {
      if (mountedRef.current) {
        setMediaNotice('Không thể truy cập micro. Kiểm tra quyền trình duyệt rồi thử lại.');
      }
    } finally {
      if (mountedRef.current) {
        setMediaBusy(false);
      }
    }
  }

  async function toggleCameraPreview() {
    if (mediaBusy) return;
    setMediaNotice('');
    if (camEnabled && mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
      setMediaStream(null);
      setCamEnabled(false);
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMediaNotice('Trình duyệt hoặc môi trường hiện tại không hỗ trợ camera/micro cục bộ.');
      return;
    }
    setMediaBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: micEnabled,
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.getAudioTracks().forEach((track) => {
        track.enabled = micEnabled;
      });
      mediaStreamRef.current = stream;
      setMediaStream(stream);
      setCamEnabled(true);
    } catch {
      if (mountedRef.current) {
        setMediaNotice('Không thể truy cập camera/micro. Kiểm tra quyền trình duyệt rồi thử lại.');
      }
    } finally {
      if (mountedRef.current) {
        setMediaBusy(false);
      }
    }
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

  const lesson = lessonLoad.result.data;
  const canTeach =
    role === 'teacher' &&
    user.roles.includes('teacher') &&
    user.id === lesson.teacher_id &&
    user.id !== lesson.student_id;
  const fallbackMeet = safeHttpsUrl(lesson.meeting_url);
  const tokenResult = tokenLoad.result.state === 'ready' ? tokenLoad.result.data : null;
  const attendance = attendanceLoad.result.state === 'ready' ? attendanceLoad.result.data : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TextLink direction="back" to={backHref}>
          Về chi tiết buổi học
        </TextLink>
        <div className="flex items-center gap-2">
          {tokenResult?.state === 'ready' && (
            <Badge variant="info" className="pill">
              Phòng học sẵn sàng
            </Badge>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const nextNow = Date.now();
              setNowMs(nextNow);
              if (
                windowState?.state === 'open' &&
                getClassroomWindowState(lesson, nextNow).state === 'open'
              ) {
                tokenLoad.reload();
              }
              attendanceLoad.reload();
            }}
          >
            <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            <span>Làm mới kết nối</span>
          </Button>
        </div>
      </div>

      <Heading
        title="Phòng học 1-1 trực tiếp"
        description={`${fullDay(lesson.starts_at)} · ${timeRange(lesson.starts_at, lesson.ends_at)} (${lesson.duration_minutes} phút)`}
      />

      {windowState?.state === 'too_early' ? (
        <Card data-testid="classroom-waiting-card">
          <CardContent className="flex flex-col gap-4 p-6">
            <Notice tone="warning">
              Phòng học mở lúc {timeLabel(windowState.opensAtIso)} ngày{' '}
              {fullDay(windowState.opensAtIso)} (trước giờ học 15 phút, còn khoảng{' '}
              {formatWaitDurationVi(windowState.minutesUntilOpen)}).
            </Notice>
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
              <Button variant="outline" asChild>
                <Link to={backHref}>Về chi tiết buổi học</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : tokenResult?.state === 'ready' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(340px,1fr)]">
          <div className="flex flex-col gap-4" data-testid="classroom-video-stage">
            <Card>
              <CardContent className="flex flex-col gap-4 p-4 sm:p-5">
                <div className="relative flex aspect-video w-full flex-col items-center justify-center overflow-hidden rounded-2xl border border-border bg-slate-950 text-slate-100">
                  {camEnabled && mediaStream ? (
                    <video
                      ref={videoRef}
                      autoPlay
                      muted
                      playsInline
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 px-6 text-center">
                      <IconVideo
                        size={28}
                        stroke={1.75}
                        className="text-slate-300"
                        aria-hidden="true"
                      />
                      <p className="text-sm font-semibold">Sẵn sàng vào lớp học 1-1</p>
                      <p className="max-w-md text-xs text-slate-300">
                        Phòng học đã sẵn sàng cho {user.display_name}. Bật camera để kiểm tra hình
                        ảnh trước khi bắt đầu.
                      </p>
                    </div>
                  )}
                </div>

                {mediaNotice && <Notice>{mediaNotice}</Notice>}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant={micEnabled ? 'outline' : 'destructive'}
                      size="sm"
                      aria-pressed={micEnabled}
                      disabled={mediaBusy}
                      onClick={() => void toggleMic()}
                    >
                      {micEnabled ? (
                        <IconMicrophone data-icon="inline-start" stroke={1.75} aria-hidden="true" />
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
                      aria-pressed={camEnabled}
                      disabled={mediaBusy}
                      onClick={() => void toggleCameraPreview()}
                    >
                      {camEnabled ? (
                        <IconCamera data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                      ) : (
                        <IconCameraOff data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                      )}
                      <span>{camEnabled ? 'Tắt camera' : 'Bật camera'}</span>
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {fallbackMeet && (
                      <>
                        <Button variant="outline" size="sm" asChild>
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
                    <Button variant="destructive" size="sm" asChild>
                      <Link to={backHref}>
                        <IconPhoneOff data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                        <span>Rời phòng</span>
                      </Link>
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                  <span>Kết nối trực tiếp 1-1 đã sẵn sàng</span>
                  <span className="tabular-nums">
                    Phiên học có hiệu lực tới {timeLabel(tokenResult.data.expires_at)}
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
                {attendance ? (
                  <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                    <span>
                      Giáo viên:{' '}
                      <strong className="text-foreground">
                        {formatPresenceSeconds(attendance.summary.teacher.total_present_seconds)}
                      </strong>
                    </span>
                    <span>
                      Học viên:{' '}
                      <strong className="text-foreground">
                        {formatPresenceSeconds(attendance.summary.student.total_present_seconds)}
                      </strong>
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

          <aside className="flex flex-col gap-3" data-testid="classroom-sidebar">
            <Card>
              <CardContent className="p-4">
                <Tabs
                  value={activeTab}
                  onValueChange={(next) => setActiveTab(next as SidebarTab)}
                  className="flex flex-col gap-4"
                >
                  <TabsList
                    aria-label="Công cụ trong phòng học"
                    className="flex h-auto w-full flex-wrap justify-start gap-1 rounded-2xl p-1"
                  >
                    <TabsTrigger value="agenda" className="min-h-11 flex-1 px-2.5 text-xs">
                      Nội dung buổi học
                    </TabsTrigger>
                    <TabsTrigger value="notes" className="min-h-11 flex-1 px-2.5 text-xs">
                      Ghi chú
                    </TabsTrigger>
                    <TabsTrigger value="vocab" className="min-h-11 flex-1 px-2.5 text-xs">
                      Từ vựng
                    </TabsTrigger>
                    <TabsTrigger value="chat" className="min-h-11 flex-1 px-2.5 text-xs">
                      Chat nhanh
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="agenda" className="mt-0">
                    <LessonAgendaPanel lesson={lesson} revision={lesson.version} />
                  </TabsContent>
                  <TabsContent value="notes" className="mt-0">
                    <LessonNotes
                      key={lesson.id}
                      lessonId={lesson.id}
                      canEdit={canTeach}
                      revision={lesson.version}
                      hasNotes={lesson.has_notes}
                    />
                  </TabsContent>
                  <TabsContent value="vocab" className="mt-0">
                    {canTeach ? (
                      <LessonVocabPushPanel
                        lessonId={lesson.id}
                        enrollmentId={lesson.enrollment_id}
                        revision={lesson.version}
                        canTeach={canTeach}
                        enrollmentClosed={false}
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
                    <QuickLessonChat user={user} enrollmentId={lesson.enrollment_id} />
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
