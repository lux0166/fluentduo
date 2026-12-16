import { useEffect, useEffectEvent, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router';
import {
  IconArrowUpRight,
  IconBulb,
  IconCheck,
  IconClock,
  IconHelpCircle,
  IconKeyboard,
  IconLanguage,
  IconMessageChatbot,
  IconMicrophone,
  IconPlayerStop,
  IconSend,
  IconShare,
  IconSparkles,
  IconVolume,
  IconVolumeOff,
} from '@tabler/icons-react';
import { AI_REQUEST_TIMEOUT_MS, listPath, request, useAction, useLoad } from './api';
import type { Output } from './api';
import { convertAudioBlobToWav } from './audio-wav-encoder';
import { errorMessage } from './copy';
import { fullDay, timeLabel } from './dates';
import {
  CEFR_SPEED_OPTIONS,
  CONVERSATION_ERROR_CATEGORY_LABELS,
  countConversationErrors,
  extractLiveMicroCorrections,
  filterIeltsTopicsByPart,
  formatConversationDuration,
  formatTurnProgressLabel,
  getCefrPlaybackRate,
  isMeaningfulMicroCorrection,
  mapCefrToDifficultyBand,
  RESCUE_MESSAGE_TEXT,
  ROLEPLAY_PRESETS,
  shouldToggleSpacebarMic,
  speakBrowserEnglish,
  stopBrowserSpeech,
  type CefrSpeedCode,
  type ConversationScenarioKind,
  type ConversationStudioMode,
  type IeltsPartFilter,
} from './practice-conversation-utils';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Empty, LoadState, Notice } from './ui';

type ConversationView = Output<'/api/v1/ai-practice/conversations/{id}'>;
type ConversationList = Output<'/api/v1/ai-practice/conversations'>;
type ConversationAudio = Output<'/api/v1/ai-practice/conversations/{id}/turns/{turnId}/audio'>;
type ShareConversationResponse = Output<
  '/api/v1/ai-practice/conversations/{id}/share-with-teacher',
  'post'
>;

interface ActiveCaptureHandle {
  stop: (submit?: boolean) => void;
}

const STUDIO_MODE_OPTIONS: ReadonlyArray<{
  mode: ConversationStudioMode;
  label: string;
  hint: string;
}> = [
  { mode: 'free', label: 'Nói tự do', hint: 'Chủ đề mở hoặc điểm yếu' },
  { mode: 'roleplay', label: 'Nhập vai', hint: 'Tình huống thực tế 1-1' },
  { mode: 'ielts', label: 'Chủ đề IELTS', hint: 'Part 1, Part 2 và Part 3' },
];

const IELTS_PART_CHIPS: ReadonlyArray<{ value: IeltsPartFilter; label: string }> = [
  { value: 'all', label: 'Tất cả' },
  { value: 'part1', label: 'Part 1' },
  { value: 'part2', label: 'Part 2' },
  { value: 'part3', label: 'Part 3' },
];

export function PracticeConversationWorkspace({
  enrollmentId,
  aiEnabled,
  aiConsentAllowed,
  audioMode,
  initialTopicHint = '',
  onCompleted,
}: {
  enrollmentId: string;
  aiEnabled: boolean;
  aiConsentAllowed: boolean;
  audioMode: 'browser_only' | 'provider_audio';
  initialTopicHint?: string;
  onCompleted?: () => void;
}) {
  const [studioMode, setStudioMode] = useState<ConversationStudioMode>('free');
  const [freeFocusWeakness, setFreeFocusWeakness] = useState(true);
  const [selectedRoleplayId, setSelectedRoleplayId] = useState<string>(
    ROLEPLAY_PRESETS[0]?.id ?? 'cafe',
  );
  const [ieltsPart, setIeltsPart] = useState<IeltsPartFilter>('all');
  const [selectedIeltsTopicId, setSelectedIeltsTopicId] = useState<string>('');
  const [cefrSpeed, setCefrSpeed] = useState<CefrSpeedCode>('B1');
  const [topicHint, setTopicHint] = useState(initialTopicHint);
  const [roleDescription, setRoleDescription] = useState('');
  const [activeConv, setActiveConv] = useState<ConversationView | null>(null);
  const [typedDraft, setTypedDraft] = useState('');
  const [showTextComposer, setShowTextComposer] = useState(false);
  const [autoReadAi, setAutoReadAi] = useState(false);
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>({});
  const [revealedCorrections, setRevealedCorrections] = useState<Record<string, boolean>>({});
  const [isRecording, setIsRecording] = useState(false);
  const [captureNotice, setCaptureNotice] = useState('');
  const [shareNotice, setShareNotice] = useState('');
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [playingTurnId, setPlayingTurnId] = useState<string | null>(null);

  const captureRef = useRef<ActiveCaptureHandle | null>(null);
  const acquiringMicRef = useRef(false);
  const unmountedRef = useRef(false);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const lastSpokenTurnRef = useRef<string | null>(null);
  const turnsScrollRef = useRef<HTMLDivElement | null>(null);
  const topicInputId = useId();
  const roleDescInputId = useId();
  const textInputId = useId();

  const createAction = useAction();
  const turnAction = useAction();
  const finishAction = useAction();
  const shareAction = useAction();

  const listQueryPath = listPath('/ai-practice/conversations', {
    enrollment_id: enrollmentId,
    limit: '8',
  });
  const history = useLoad(listQueryPath, (signal) =>
    request<ConversationList>(listQueryPath, { signal }),
  );

  const selectedRoleplay = useMemo(
    () => ROLEPLAY_PRESETS.find((item) => item.id === selectedRoleplayId) ?? ROLEPLAY_PRESETS[0],
    [selectedRoleplayId],
  );
  const visibleIeltsTopics = useMemo(() => filterIeltsTopicsByPart(ieltsPart), [ieltsPart]);
  const activeCefrSpeed: CefrSpeedCode = activeConv?.cefr_speed ?? cefrSpeed;

  useEffect(() => {
    if (initialTopicHint) {
      setTopicHint(initialTopicHint);
    }
  }, [initialTopicHint]);

  useEffect(() => {
    captureRef.current?.stop(false);
    captureRef.current = null;
    acquiringMicRef.current = false;
    setIsRecording(false);
    setShareNotice('');
    if (activeConv?.cefr_speed) {
      setCefrSpeed(activeConv.cefr_speed);
    }
  }, [activeConv?.id]);

  useEffect(() => {
    if (!activeConv || activeConv.status !== 'active' || !aiEnabled || !aiConsentAllowed) {
      captureRef.current?.stop(false);
      captureRef.current = null;
      acquiringMicRef.current = false;
      setIsRecording(false);
    }
  }, [activeConv?.status, aiEnabled, aiConsentAllowed]);

  useEffect(() => {
    const container = turnsScrollRef.current;
    if (!container) return;
    container.scrollTop = container.scrollHeight;
  }, [activeConv?.id, activeConv?.turns.length]);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      acquiringMicRef.current = false;
      captureRef.current?.stop(false);
      captureRef.current = null;
      stopBrowserSpeech();
      if (audioElRef.current) {
        audioElRef.current.pause();
        audioElRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (history.result.state === 'ready' && !activeConv && history.result.data.items.length > 0) {
      const latestActive = history.result.data.items.find((c) => c.status === 'active');
      if (latestActive) {
        setActiveConv(latestActive);
      }
    }
  }, [history.result.state === 'ready' ? history.result.data.items : null]);

  useEffect(() => {
    if (!autoReadAi || !activeConv) return;
    const lastTurn = activeConv.turns[activeConv.turns.length - 1];
    if (lastTurn && lastTurn.speaker === 'assistant' && lastSpokenTurnRef.current !== lastTurn.id) {
      lastSpokenTurnRef.current = lastTurn.id;
      void playTurnAudio(activeConv.id, lastTurn.id, lastTurn.content_text);
    }
  }, [activeConv?.turns.length, autoReadAi]);

  async function playTurnAudio(conversationId: string, turnId: string, fallbackText: string) {
    const rate = getCefrPlaybackRate(activeCefrSpeed);
    setPlayingTurnId(turnId);
    stopBrowserSpeech();
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current = null;
    }
    if (audioMode === 'provider_audio') {
      try {
        const res = await request<ConversationAudio>(
          `/ai-practice/conversations/${encodeURIComponent(conversationId)}/turns/${encodeURIComponent(turnId)}/audio`,
          { timeoutMs: AI_REQUEST_TIMEOUT_MS },
        );
        const bytes = Uint8Array.from(atob(res.audio_base64), (c) => c.charCodeAt(0));
        const blob = new Blob([bytes], { type: res.mime_type });
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.playbackRate = rate;
        audioElRef.current = audio;
        audio.onended = () => {
          URL.revokeObjectURL(url);
          setPlayingTurnId((cur) => (cur === turnId ? null : cur));
        };
        await audio.play();
        return;
      } catch {
        // Fall through cleanly to browser speech synthesis
      }
    }
    speakBrowserEnglish(fallbackText, rate);
    window.setTimeout(() => {
      setPlayingTurnId((cur) => (cur === turnId ? null : cur));
    }, 1800);
  }

  function resolveStartPayload(): {
    scenario_kind: ConversationScenarioKind;
    topic_hint?: string;
    role_description?: string;
  } {
    const customTopic = topicHint.trim().slice(0, 200);
    const customRoleDesc = roleDescription.trim().slice(0, 240);

    if (studioMode === 'roleplay') {
      const preset = selectedRoleplay;
      return {
        scenario_kind: preset?.scenarioKind ?? 'daily_life',
        ...(customTopic || preset?.topicHint
          ? { topic_hint: (customTopic || preset?.topicHint || '').slice(0, 200) }
          : {}),
        ...(customRoleDesc || preset?.roleDescription
          ? { role_description: (customRoleDesc || preset?.roleDescription || '').slice(0, 240) }
          : {}),
      };
    }

    if (studioMode === 'ielts') {
      const ieltsTopic = visibleIeltsTopics.find((t) => t.id === selectedIeltsTopicId);
      const partSuffix =
        ieltsPart === 'part1'
          ? 'IELTS Speaking Part 1'
          : ieltsPart === 'part2'
            ? 'IELTS Speaking Part 2'
            : ieltsPart === 'part3'
              ? 'IELTS Speaking Part 3'
              : 'IELTS Speaking Part 1–3';
      return {
        scenario_kind: 'ielts_speaking',
        topic_hint: (customTopic || ieltsTopic?.topicHint || partSuffix).slice(0, 200),
        ...(customRoleDesc || ieltsTopic?.roleDescription
          ? {
              role_description: (customRoleDesc || ieltsTopic?.roleDescription || '').slice(0, 240),
            }
          : {}),
      };
    }

    return {
      scenario_kind: freeFocusWeakness ? 'weakness_focus' : 'free_talk',
      ...(customTopic ? { topic_hint: customTopic } : {}),
      ...(customRoleDesc ? { role_description: customRoleDesc } : {}),
    };
  }

  function handleStartConversation(event: FormEvent) {
    event.preventDefault();
    setCaptureNotice('');
    setShareNotice('');
    const resolved = resolveStartPayload();
    const difficultyBand = mapCefrToDifficultyBand(cefrSpeed);
    void createAction.run(
      async () => {
        const created = await createAction.send<ConversationView>(
          '/ai-practice/conversations',
          {
            method: 'POST',
            timeoutMs: AI_REQUEST_TIMEOUT_MS,
            body: {
              enrollment_id: enrollmentId,
              scenario_kind: resolved.scenario_kind,
              difficulty_band: difficultyBand,
              cefr_speed: cefrSpeed,
              ...(resolved.topic_hint ? { topic_hint: resolved.topic_hint } : {}),
              ...(resolved.role_description ? { role_description: resolved.role_description } : {}),
            },
          },
          true,
        );
        setActiveConv({
          ...created,
          cefr_speed: created.cefr_speed ?? cefrSpeed,
        });
        history.reload();
      },
      (caught) => errorMessage(caught),
    );
  }

  function sendTextTurn(content: string, modality: 'typed' | 'speech_recognition' = 'typed') {
    if (!activeConv || activeConv.status !== 'active') return;
    const clean = content.trim();
    if (!clean) return;
    setCaptureNotice('');
    void turnAction.run(
      async () => {
        const updated = await turnAction.send<ConversationView>(
          `/ai-practice/conversations/${encodeURIComponent(activeConv.id)}/turns`,
          {
            method: 'POST',
            timeoutMs: AI_REQUEST_TIMEOUT_MS,
            body: {
              content_text: clean,
              input_modality: modality,
            },
          },
          true,
        );
        setActiveConv({
          ...updated,
          cefr_speed: updated.cefr_speed ?? activeConv.cefr_speed ?? cefrSpeed,
        });
        setTypedDraft('');
        history.reload();
      },
      (caught) => errorMessage(caught),
    );
  }

  async function computeAudioFingerprint(wavBlob: Blob, transcriptText?: string): Promise<string> {
    const cleanTranscript = transcriptText?.trim() ?? '';
    if (typeof crypto !== 'undefined' && typeof crypto.subtle?.digest === 'function') {
      try {
        const digest = await crypto.subtle.digest('SHA-256', await wavBlob.arrayBuffer());
        const hex = Array.from(
          new Uint8Array(digest),
          (b) => (b < 16 ? '0' : '') + b.toString(16),
        ).join('');
        return `${hex}:${cleanTranscript}`;
      } catch {
        // Fall through to size/type fingerprint
      }
    }
    return `${wavBlob.size}:${wavBlob.type}:${cleanTranscript}`;
  }

  function sendAudioBlobTurn(wavBlob: Blob, transcriptText?: string) {
    if (!activeConv || activeConv.status !== 'active') return;
    setCaptureNotice('');
    void turnAction.run(
      async () => {
        const form = new FormData();
        form.append('audio', wavBlob, 'turn.wav');
        if (transcriptText?.trim()) {
          form.append('transcript_text', transcriptText.trim());
        }
        const fingerprint = await computeAudioFingerprint(wavBlob, transcriptText);
        const updated = await turnAction.sendFormData<ConversationView>(
          `/ai-practice/conversations/${encodeURIComponent(activeConv.id)}/turns/audio`,
          form,
          fingerprint,
        );
        setActiveConv({
          ...updated,
          cefr_speed: updated.cefr_speed ?? activeConv.cefr_speed ?? cefrSpeed,
        });
        history.reload();
      },
      (caught) => errorMessage(caught),
    );
  }

  function handleToggleMicrophone() {
    if (isRecording) {
      captureRef.current?.stop(true);
      return;
    }
    if (
      acquiringMicRef.current ||
      !activeConv ||
      activeConv.status !== 'active' ||
      turnAction.busy
    ) {
      return;
    }
    setCaptureNotice('');

    if (
      audioMode === 'provider_audio' &&
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function' &&
      typeof MediaRecorder === 'function'
    ) {
      let cancelled = false;
      let submitOnStop = true;
      let activeRecorder: MediaRecorder | null = null;
      acquiringMicRef.current = true;
      const handle: ActiveCaptureHandle = {
        stop: (submit = true) => {
          submitOnStop = submit;
          if (!submit) cancelled = true;
          if (activeRecorder && activeRecorder.state !== 'inactive') {
            activeRecorder.stop();
          }
        },
      };
      captureRef.current = handle;
      void navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then((stream) => {
          if (captureRef.current === handle) acquiringMicRef.current = false;
          if (cancelled || unmountedRef.current || captureRef.current !== handle) {
            stream.getTracks().forEach((t) => t.stop());
            if (captureRef.current === handle) captureRef.current = null;
            return;
          }
          const chunks: BlobPart[] = [];
          try {
            const recorder = new MediaRecorder(stream);
            activeRecorder = recorder;
            recorder.ondataavailable = (e) => {
              if (e.data.size > 0) chunks.push(e.data);
            };
            recorder.onstop = () => {
              stream.getTracks().forEach((t) => t.stop());
              if (captureRef.current === handle) captureRef.current = null;
              if (unmountedRef.current) return;
              setIsRecording(false);
              if (!submitOnStop) return;
              const rawBlob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
              if (rawBlob.size < 256) return;
              void convertAudioBlobToWav(rawBlob)
                .then((wav) => {
                  if (!submitOnStop || unmountedRef.current) return;
                  if (!wav) {
                    setCaptureNotice(
                      'Âm thanh quá ngắn hoặc không rõ, bạn có thể thử lại hoặc gõ chữ.',
                    );
                    return;
                  }
                  sendAudioBlobTurn(wav);
                })
                .catch(() => {
                  if (!submitOnStop || unmountedRef.current) return;
                  setCaptureNotice(
                    'Không chuyển đổi được âm thanh micro, bạn có thể thử lại hoặc gõ chữ.',
                  );
                });
            };
            recorder.start();
            setIsRecording(true);
          } catch {
            stream.getTracks().forEach((t) => t.stop());
            if (captureRef.current === handle) captureRef.current = null;
            if (!unmountedRef.current) {
              setIsRecording(false);
              setShowTextComposer(true);
              setCaptureNotice(
                'Không khởi tạo được bộ ghi âm micro. Bạn có thể chuyển sang gõ chữ.',
              );
            }
          }
        })
        .catch(() => {
          if (captureRef.current === handle) {
            acquiringMicRef.current = false;
            captureRef.current = null;
          }
          if (unmountedRef.current) return;
          setIsRecording(false);
          setShowTextComposer(true);
          setCaptureNotice(
            'Chưa cấp quyền micro. Bạn có thể chuyển sang gõ chữ hoặc mở lại quyền micro.',
          );
        });
      return;
    }

    const win = window as unknown as Record<string, unknown>;
    const SpeechRecCtor = (win.SpeechRecognition ?? win.webkitSpeechRecognition) as
      | (new () => {
          lang: string;
          continuous: boolean;
          interimResults: boolean;
          onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
        })
      | undefined;

    if (!SpeechRecCtor) {
      setShowTextComposer(true);
      setCaptureNotice(
        'Trình duyệt chưa hỗ trợ nhận diện giọng nói trực tiếp. Hãy dùng ô gõ chữ bên dưới hoặc chọn câu gợi ý.',
      );
      return;
    }

    let finalTranscript = '';
    let submitOnStop = true;
    const rec = new SpeechRecCtor();
    const handle: ActiveCaptureHandle = {
      stop: (submit = true) => {
        submitOnStop = submit;
        try {
          rec.stop();
        } catch {
          // Ignore SpeechRecognition stop race on teardown
        }
      },
    };
    rec.lang = 'en-US';
    rec.continuous = false;
    rec.interimResults = true;
    rec.onresult = (event) => {
      const parts: string[] = [];
      for (let i = 0; i < event.results.length; i += 1) {
        const text = event.results[i]?.[0]?.transcript;
        if (text) parts.push(text);
      }
      finalTranscript = parts.join(' ').trim();
      setTypedDraft(finalTranscript);
    };
    rec.onerror = () => {
      if (captureRef.current === handle) captureRef.current = null;
      if (unmountedRef.current) return;
      setIsRecording(false);
      if (!submitOnStop) return;
      setShowTextComposer(true);
      setCaptureNotice('Không thu được giọng nói. Bạn có thể gõ trực tiếp hoặc thử lại.');
    };
    rec.onend = () => {
      if (captureRef.current === handle) captureRef.current = null;
      if (unmountedRef.current) return;
      setIsRecording(false);
      if (submitOnStop && finalTranscript.trim()) {
        sendTextTurn(finalTranscript.trim(), 'speech_recognition');
      }
    };
    captureRef.current = handle;
    try {
      rec.start();
      setIsRecording(true);
    } catch {
      if (captureRef.current === handle) captureRef.current = null;
      setIsRecording(false);
      setShowTextComposer(true);
      setCaptureNotice('Không khởi động được nhận diện giọng nói. Bạn có thể gõ chữ.');
    }
  }

  const handleSpacebarToggle = useEffectEvent(() => {
    handleToggleMicrophone();
  });

  const reachedTurnCap =
    activeConv !== null && activeConv.student_turn_count >= activeConv.max_student_turns;

  useEffect(() => {
    if (!activeConv || activeConv.status !== 'active' || reachedTurnCap) return;

    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const shouldToggle = shouldToggleSpacebarMic(event, {
        active: true,
        busy: turnAction.busy,
        targetTagName: target?.tagName ?? null,
        isContentEditable: Boolean(target?.isContentEditable),
        insideInteractive: Boolean(
          target?.closest(
            'button, a, summary, [role="button"], [role="radio"], [role="tab"], [role="combobox"], [role="dialog"]',
          ),
        ),
      });
      if (!shouldToggle) return;
      event.preventDefault();
      handleSpacebarToggle();
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeConv?.id, activeConv?.status, reachedTurnCap, turnAction.busy]);

  function handleFinishConversation() {
    if (!activeConv || activeConv.status !== 'active') return;
    captureRef.current?.stop(false);
    captureRef.current = null;
    acquiringMicRef.current = false;
    setIsRecording(false);
    void finishAction.run(
      async () => {
        const finished = await finishAction.send<ConversationView>(
          `/ai-practice/conversations/${encodeURIComponent(activeConv.id)}/finish`,
          { method: 'POST', body: {}, timeoutMs: AI_REQUEST_TIMEOUT_MS },
          true,
        );
        setActiveConv(finished);
        history.reload();
        onCompleted?.();
      },
      (caught) => errorMessage(caught),
    );
  }

  function handleShareWithTeacher(conv: ConversationView) {
    if (shareAction.busy || conv.shared_with_teacher_at) return;
    setShareNotice('');
    setSharingId(conv.id);
    void shareAction.run(
      async () => {
        try {
          const updated = await shareAction.send<ShareConversationResponse>(
            `/ai-practice/conversations/${encodeURIComponent(conv.id)}/share-with-teacher`,
            { method: 'POST' },
            true,
          );
          const sharedAt = updated.shared_with_teacher_at ?? new Date().toISOString();
          if (activeConv?.id === conv.id) {
            setActiveConv((prev) =>
              prev ? { ...prev, ...updated, shared_with_teacher_at: sharedAt } : prev,
            );
          }
          setShareNotice(
            'Đã gửi danh sách lỗi cho giáo viên 1–1 và đồng bộ vào bộ thẻ "Lỗi nói AI".',
          );
          history.reload();
          onCompleted?.();
        } finally {
          setSharingId(null);
        }
      },
      (caught) => {
        setSharingId(null);
        return errorMessage(caught);
      },
    );
  }

  if (!aiEnabled) {
    return (
      <Notice>
        Chế độ AI hiện đang tắt trên hệ thống. Vui lòng quay lại sau hoặc luyện bài tập từ giáo
        viên.
      </Notice>
    );
  }

  if (!aiConsentAllowed) {
    return (
      <Card className="rounded-3xl border-border/80 bg-card shadow-xs">
        <CardContent className="flex flex-col gap-3 p-6">
          <h2 className="text-base font-semibold text-foreground">Chưa bật AI</h2>
          <p className="text-sm text-muted-foreground">
            Bật quyền AI trong Hồ sơ để trò chuyện 1-1.
          </p>
          <div>
            <Button asChild variant="outline">
              <Link to="/student/ho-so">
                Mở cài đặt
                <IconArrowUpRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const latestAssistantTurn = activeConv
    ? [...activeConv.turns].reverse().find((t) => t.speaker === 'assistant')
    : undefined;
  const liveCorrections = activeConv ? extractLiveMicroCorrections(activeConv.turns) : [];

  return (
    <div className="flex flex-col gap-5" data-testid="practice-conversation-workspace">
      {!activeConv ? (
        <>
          <Card className="rounded-3xl border-border/80 bg-card shadow-xs">
            <CardContent className="flex flex-col gap-5 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold tracking-tight text-foreground">
                  Luyện nói 1-1 với AI
                </h2>
                {audioMode === 'provider_audio' && <Badge variant="outline">Micro trực tiếp</Badge>}
              </div>

              {createAction.error && <Notice error>{createAction.error}</Notice>}

              {/* 3-Mode Selector */}
              <div
                className="grid grid-cols-1 gap-2 sm:grid-cols-3"
                role="radiogroup"
                aria-label="Chọn chế độ luyện nói"
                data-testid="speaking-mode-selector"
              >
                {STUDIO_MODE_OPTIONS.map((opt) => {
                  const selected = studioMode === opt.mode;
                  return (
                    <button
                      key={opt.mode}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-testid={`speaking-mode-${opt.mode}`}
                      onClick={() => setStudioMode(opt.mode)}
                      className={cn(
                        'flex min-h-14 cursor-pointer flex-col items-start justify-center gap-0.5 rounded-2xl border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                        selected
                          ? 'border-primary bg-learner-accent-soft/75 text-foreground shadow-2xs'
                          : 'border-border bg-muted/25 text-foreground hover:bg-muted/50',
                      )}
                    >
                      <span className="text-sm font-semibold">{opt.label}</span>
                      <span className="text-xs text-muted-foreground">{opt.hint}</span>
                    </button>
                  );
                })}
              </div>

              {/* Mode-Specific Panel */}
              {studioMode === 'free' && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-pressed={freeFocusWeakness}
                    onClick={() => setFreeFocusWeakness(true)}
                    className={cn(
                      'inline-flex min-h-10 cursor-pointer items-center rounded-full border px-3.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                      freeFocusWeakness
                        ? 'border-primary bg-primary font-semibold text-primary-foreground'
                        : 'border-border bg-card text-foreground hover:bg-muted',
                    )}
                  >
                    Bám theo điểm yếu
                  </button>
                  <button
                    type="button"
                    aria-pressed={!freeFocusWeakness}
                    onClick={() => setFreeFocusWeakness(false)}
                    className={cn(
                      'inline-flex min-h-10 cursor-pointer items-center rounded-full border px-3.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                      !freeFocusWeakness
                        ? 'border-primary bg-primary font-semibold text-primary-foreground'
                        : 'border-border bg-card text-foreground hover:bg-muted',
                    )}
                  >
                    Trò chuyện tự do
                  </button>
                </div>
              )}

              {studioMode === 'roleplay' && (
                <div className="flex flex-col gap-3" data-testid="speaking-roleplay-grid">
                  <div
                    className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
                    role="radiogroup"
                    aria-label="Chọn tình huống nhập vai"
                  >
                    {ROLEPLAY_PRESETS.map((preset) => {
                      const active = selectedRoleplayId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-testid={`roleplay-card-${preset.id}`}
                          onClick={() => {
                            setSelectedRoleplayId(preset.id);
                            setTopicHint(preset.topicHint);
                            setRoleDescription(preset.roleDescription);
                          }}
                          className={cn(
                            'flex cursor-pointer flex-col items-start gap-1 rounded-2xl border p-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                            active
                              ? 'border-primary bg-learner-accent-soft/65 text-foreground'
                              : 'border-border bg-card text-foreground hover:bg-muted/45',
                          )}
                        >
                          <span className="text-sm font-semibold">{preset.title}</span>
                          <span className="text-xs font-medium text-muted-foreground">
                            {preset.roleLabel}
                          </span>
                          <span className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                            {preset.roleDescription}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {studioMode === 'ielts' && (
                <div className="flex flex-col gap-3" data-testid="speaking-ielts-panel">
                  <div
                    className="flex flex-wrap items-center gap-1.5"
                    role="group"
                    aria-label="Lọc phần thi IELTS Speaking"
                  >
                    {IELTS_PART_CHIPS.map((chip) => {
                      const active = ieltsPart === chip.value;
                      return (
                        <button
                          key={chip.value}
                          type="button"
                          aria-pressed={active}
                          data-testid={`ielts-part-chip-${chip.value}`}
                          onClick={() => setIeltsPart(chip.value)}
                          className={cn(
                            'inline-flex min-h-10 cursor-pointer items-center rounded-full border px-3.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                            active
                              ? 'border-primary bg-primary font-semibold text-primary-foreground'
                              : 'border-border bg-card text-foreground hover:bg-muted',
                          )}
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {visibleIeltsTopics.map((topic) => {
                      const active = selectedIeltsTopicId === topic.id;
                      return (
                        <button
                          key={topic.id}
                          type="button"
                          aria-pressed={active}
                          data-testid={`ielts-topic-${topic.id}`}
                          onClick={() => {
                            setSelectedIeltsTopicId(topic.id);
                            setTopicHint(topic.topicHint);
                            setRoleDescription(topic.roleDescription);
                          }}
                          className={cn(
                            'flex cursor-pointer flex-col items-start gap-1 rounded-2xl border p-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                            active
                              ? 'border-primary bg-learner-accent-soft/65 text-foreground'
                              : 'border-border bg-card text-foreground hover:bg-muted/45',
                          )}
                        >
                          <Badge variant="secondary" className="text-[11px]">
                            {topic.partLabel}
                          </Badge>
                          <span className="text-sm font-semibold">{topic.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* CEFR Speed / Difficulty Selector */}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold text-muted-foreground">
                  Trình độ &amp; tốc độ nói
                </span>
                <div
                  className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                  role="radiogroup"
                  aria-label="Chọn tốc độ và trình độ CEFR"
                  data-testid="cefr-speed-selector"
                >
                  {CEFR_SPEED_OPTIONS.map((opt) => {
                    const selected = cefrSpeed === opt.code;
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        data-testid={`cefr-speed-${opt.code}`}
                        onClick={() => setCefrSpeed(opt.code)}
                        className={cn(
                          'flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                          selected
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-card text-foreground hover:bg-muted',
                        )}
                      >
                        <span className="flex items-center gap-1.5 font-semibold">
                          <span>{opt.code}</span>
                          <span
                            className={cn(
                              'font-normal',
                              selected ? 'text-primary-foreground/90' : 'text-muted-foreground',
                            )}
                          >
                            {opt.levelLabel}
                          </span>
                        </span>
                        <span
                          className={cn(
                            'tabular-nums',
                            selected ? 'text-primary-foreground/85' : 'text-muted-foreground',
                          )}
                        >
                          {opt.playbackRate}x
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <form className="flex flex-col gap-3" onSubmit={handleStartConversation}>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="min-w-0">
                    <label
                      htmlFor={topicInputId}
                      className="mb-1.5 block text-xs font-semibold text-muted-foreground"
                    >
                      Chủ đề (tùy chọn)
                    </label>
                    <Input
                      id={topicInputId}
                      value={topicHint}
                      onChange={(e) => setTopicHint(e.target.value)}
                      maxLength={200}
                      placeholder="Ví dụ: phỏng vấn, đặt phòng khách sạn…"
                    />
                  </div>
                  <div className="min-w-0">
                    <label
                      htmlFor={roleDescInputId}
                      className="mb-1.5 block text-xs font-semibold text-muted-foreground"
                    >
                      Bối cảnh / Vai trò (tùy chọn)
                    </label>
                    <Input
                      id={roleDescInputId}
                      value={roleDescription}
                      onChange={(e) => setRoleDescription(e.target.value)}
                      maxLength={240}
                      placeholder="Mô tả ngắn vai trò của bạn trong cuộc hội thoại…"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button type="submit" disabled={createAction.busy} className="shrink-0">
                    <IconMessageChatbot data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                    {createAction.busy ? 'Đang mở…' : 'Bắt đầu'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card
            className="rounded-3xl border-border/80 bg-card shadow-xs"
            data-testid="conversation-history-section"
          >
            <CardContent className="flex flex-col gap-3 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">Buổi đã nói</h3>
              </div>
              {shareNotice && <Notice>{shareNotice}</Notice>}
              {shareAction.error && <Notice error>{shareAction.error}</Notice>}
              {history.result.state !== 'ready' ? (
                <LoadState
                  {...(history.result.state === 'error' && {
                    message: history.result.message,
                    retry: history.reload,
                  })}
                />
              ) : history.result.data.items.length === 0 ? (
                <Empty>Chưa có buổi nói nào.</Empty>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {history.result.data.items.map((item) => {
                    const durationText = formatConversationDuration(
                      item.duration_seconds,
                      item.created_at,
                      item.completed_at,
                    );
                    const errCount = countConversationErrors(item);
                    const isShared = Boolean(item.shared_with_teacher_at);
                    return (
                      <div
                        key={item.id}
                        data-testid="conversation-history-item"
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/80 bg-muted/20 px-4 py-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-foreground">
                              {item.topic_title}
                            </span>
                            <Badge variant="outline">{item.persona_name}</Badge>
                            {item.cefr_speed && (
                              <Badge variant="secondary">{item.cefr_speed}</Badge>
                            )}
                            <Badge variant={item.status === 'completed' ? 'success' : 'secondary'}>
                              {item.status === 'completed'
                                ? 'Hoàn thành'
                                : item.status === 'active'
                                  ? 'Đang mở'
                                  : 'Đã đóng'}
                            </Badge>
                            <Badge
                              variant={errCount > 0 ? 'warning' : 'outline'}
                              data-testid="conversation-error-count-badge"
                              className="tabular-nums"
                            >
                              {errCount > 0 ? `${errCount} lỗi cần sửa` : '0 lỗi'}
                            </Badge>
                            {isShared && (
                              <Badge variant="success" data-testid="conversation-shared-badge">
                                Đã gửi GV 1–1
                              </Badge>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted-foreground tabular-nums">
                            <span>
                              {fullDay(item.created_at)} {timeLabel(item.created_at)}
                            </span>
                            <span>
                              {formatTurnProgressLabel(
                                item.student_turn_count,
                                item.max_student_turns,
                              )}
                            </span>
                            {durationText && (
                              <span className="inline-flex items-center gap-1">
                                <IconClock size={13} stroke={1.75} aria-hidden="true" />
                                <span>{durationText}</span>
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {item.status === 'completed' && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isShared || sharingId === item.id}
                              data-testid="share-conversation-teacher-btn"
                              onClick={() => handleShareWithTeacher(item)}
                            >
                              {isShared ? (
                                <IconCheck
                                  data-icon="inline-start"
                                  stroke={1.8}
                                  aria-hidden="true"
                                />
                              ) : (
                                <IconShare
                                  data-icon="inline-start"
                                  stroke={1.8}
                                  aria-hidden="true"
                                />
                              )}
                              <span>
                                {isShared
                                  ? 'Đã gửi GV 1–1'
                                  : sharingId === item.id
                                    ? 'Đang gửi…'
                                    : 'Gửi lỗi cho giáo viên 1–1'}
                              </span>
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setActiveConv(item)}
                          >
                            {item.status === 'active' ? 'Tiếp tục' : 'Xem lại'}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : (
        <Card
          className="overflow-hidden rounded-3xl border-border/80 bg-card shadow-xs"
          data-testid="active-conversation-stage"
        >
          <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
            {/* Top Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{activeConv.persona_name}</Badge>
                  <Badge variant="secondary" className="tabular-nums">
                    {formatTurnProgressLabel(
                      activeConv.student_turn_count,
                      activeConv.max_student_turns,
                    )}
                  </Badge>
                  <Badge variant="outline" className="tabular-nums">
                    {activeCefrSpeed} ({getCefrPlaybackRate(activeCefrSpeed)}x)
                  </Badge>
                </div>
                <h2 className="mt-1.5 text-base font-semibold text-foreground">
                  {activeConv.topic_title}
                </h2>
                {activeConv.role_description && (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {activeConv.role_description}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeConv.status === 'active' && (
                  <div
                    className="flex items-center gap-1 rounded-full border border-border bg-muted/25 p-1"
                    role="group"
                    aria-label="Điều chỉnh tốc độ đọc"
                  >
                    {CEFR_SPEED_OPTIONS.map((opt) => (
                      <button
                        key={opt.code}
                        type="button"
                        aria-pressed={activeCefrSpeed === opt.code}
                        onClick={() => {
                          setCefrSpeed(opt.code);
                          setActiveConv((prev) =>
                            prev ? { ...prev, cefr_speed: opt.code } : prev,
                          );
                        }}
                        className={cn(
                          'min-h-8 cursor-pointer rounded-full px-2.5 text-xs font-semibold transition-colors',
                          activeCefrSpeed === opt.code
                            ? 'bg-primary text-primary-foreground'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {opt.code}
                      </button>
                    ))}
                  </div>
                )}

                {activeConv.target_phrases.length > 0 && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button type="button" variant="outline" size="sm">
                        <IconSparkles data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                        Cụm từ ({activeConv.target_phrases.length})
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent workspaceShell="learner" align="end" className="w-72">
                      <p className="text-xs font-semibold text-foreground">Nên dùng</p>
                      <ul className="mt-2 flex flex-col gap-1.5 text-xs text-muted-foreground">
                        {activeConv.target_phrases.map((phrase) => (
                          <li
                            key={phrase}
                            className="rounded-lg border border-border bg-muted/30 px-2.5 py-1.5 font-medium text-foreground"
                          >
                            {phrase}
                          </li>
                        ))}
                      </ul>
                    </PopoverContent>
                  </Popover>
                )}

                {activeConv.status === 'active' ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={finishAction.busy}
                    onClick={handleFinishConversation}
                  >
                    <IconCheck data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                    {finishAction.busy ? 'Đang lưu…' : 'Tổng kết'}
                  </Button>
                ) : (
                  <Button type="button" variant="outline" onClick={() => setActiveConv(null)}>
                    Phiên mới
                  </Button>
                )}
              </div>
            </div>

            {(turnAction.error ||
              finishAction.error ||
              shareAction.error ||
              captureNotice ||
              shareNotice) && (
              <Notice error={Boolean(turnAction.error || finishAction.error || shareAction.error)}>
                {turnAction.error ||
                  finishAction.error ||
                  shareAction.error ||
                  captureNotice ||
                  shareNotice}
              </Notice>
            )}

            {/* Conversation Stream + Live Micro-Correction Panel */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
              <div
                ref={turnsScrollRef}
                role="log"
                aria-live="polite"
                aria-label="Lịch sử hội thoại 1-1 với AI"
                className="flex max-h-[460px] flex-col gap-3 overflow-y-auto rounded-2xl border border-border/70 bg-background/50 p-4"
              >
                {activeConv.turns.map((turn) => {
                  const isAssistant = turn.speaker === 'assistant';
                  const hintOpen = Boolean(revealedHints[turn.id]);
                  const hasMicroFix = Boolean(
                    turn.micro_correction?.has_error &&
                    isMeaningfulMicroCorrection(
                      turn.content_text,
                      turn.micro_correction.natural_version,
                    ),
                  );
                  const fixOpen = Boolean(revealedCorrections[turn.id]);

                  return (
                    <div
                      key={turn.id}
                      className={cn(
                        'flex flex-col gap-1.5',
                        isAssistant ? 'items-start' : 'items-end',
                      )}
                    >
                      <div
                        className={cn(
                          'max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed sm:max-w-[80%]',
                          isAssistant
                            ? 'border border-border bg-card text-foreground shadow-2xs'
                            : 'bg-primary text-primary-foreground shadow-xs',
                        )}
                      >
                        <p className="m-0">{turn.content_text}</p>
                      </div>

                      {isAssistant && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => playTurnAudio(activeConv.id, turn.id, turn.content_text)}
                          >
                            <IconVolume data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                            {playingTurnId === turn.id ? 'Đang phát…' : 'Nghe lại'}
                          </Button>
                          {turn.vietnamese_hint && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-expanded={hintOpen}
                              onClick={() =>
                                setRevealedHints((prev) => ({ ...prev, [turn.id]: !prev[turn.id] }))
                              }
                            >
                              <IconLanguage
                                data-icon="inline-start"
                                stroke={1.75}
                                aria-hidden="true"
                              />
                              {hintOpen ? 'Ẩn gợi ý' : 'Dịch gợi ý'}
                            </Button>
                          )}
                        </div>
                      )}

                      {isAssistant && hintOpen && turn.vietnamese_hint && (
                        <p className="m-0 max-w-[85%] rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                          {turn.vietnamese_hint}
                        </p>
                      )}

                      {!isAssistant && hasMicroFix && turn.micro_correction && (
                        <div className="flex max-w-[85%] flex-col items-end gap-1">
                          <button
                            type="button"
                            aria-expanded={fixOpen}
                            onClick={() =>
                              setRevealedCorrections((prev) => ({
                                ...prev,
                                [turn.id]: !prev[turn.id],
                              }))
                            }
                            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-status-warning-border bg-status-warning-bg px-3.5 py-1.5 text-xs font-medium text-status-warning-fg"
                          >
                            <span>
                              Sửa tự nhiên hơn (
                              {CONVERSATION_ERROR_CATEGORY_LABELS[
                                turn.micro_correction.category ?? 'grammar'
                              ] ?? 'Gợi ý'}
                              )
                            </span>
                          </button>
                          {fixOpen && (
                            <div className="rounded-xl border border-border bg-card px-3.5 py-2.5 text-left text-xs shadow-2xs">
                              <p className="m-0 font-semibold text-status-success-fg">
                                {turn.micro_correction.natural_version}
                              </p>
                              {turn.micro_correction.short_tip_vi && (
                                <p className="mt-1 mb-0 text-muted-foreground">
                                  {turn.micro_correction.short_tip_vi}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Live Side Micro-Correction Feedback Panel */}
              <aside
                aria-label="Góp ý sửa câu trực tiếp"
                data-testid="conversation-live-feedback-panel"
                className="flex max-h-[460px] flex-col gap-2.5 overflow-y-auto rounded-2xl border border-border/75 bg-muted/20 p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="m-0 text-xs font-semibold text-foreground">Góp ý sửa câu</h3>
                  <Badge
                    variant={liveCorrections.length > 0 ? 'warning' : 'secondary'}
                    className="tabular-nums"
                  >
                    {liveCorrections.length} mục
                  </Badge>
                </div>

                {liveCorrections.length === 0 ? (
                  <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                    Khi bạn nói có lỗi ngữ pháp hoặc cách diễn đạt chưa tự nhiên, câu gợi ý sẽ hiện
                    ngay tại đây.
                  </p>
                ) : (
                  <ul className="m-0 flex list-none flex-col gap-2 p-0">
                    {liveCorrections.map((item) => (
                      <li
                        key={item.turnId}
                        className="flex flex-col gap-1 rounded-xl border border-border bg-card p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <Badge variant="outline" className="text-[11px]">
                            {CONVERSATION_ERROR_CATEGORY_LABELS[item.category] ?? 'Gợi ý'}
                          </Badge>
                        </div>
                        <p className="m-0 text-muted-foreground line-through">{item.learnerText}</p>
                        <p className="m-0 font-semibold text-status-success-fg">
                          {item.naturalVersion}
                        </p>
                        {item.tipVi && (
                          <p className="m-0 leading-relaxed text-muted-foreground">{item.tipVi}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </aside>
            </div>

            {/* Active Voice Dock */}
            {activeConv.status === 'active' && (
              <div className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-muted/20 p-4">
                {reachedTurnCap ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="m-0 text-sm font-medium text-foreground">
                      Đã đủ {activeConv.max_student_turns} lượt. Bấm tổng kết để lưu lỗi vào thẻ ôn.
                    </p>
                    <Button
                      type="button"
                      disabled={finishAction.busy}
                      onClick={handleFinishConversation}
                    >
                      {finishAction.busy ? 'Đang lưu…' : 'Tổng kết'}
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button type="button" variant="outline" size="sm">
                              <IconBulb data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                              Gợi ý
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent workspaceShell="learner" align="start" className="w-80">
                            <p className="m-0 text-xs font-semibold text-foreground">Chọn để gửi</p>
                            <div className="mt-2 flex flex-col gap-1.5">
                              {(latestAssistantTurn?.suggested_replies ?? []).map((reply) => (
                                <button
                                  key={reply}
                                  type="button"
                                  disabled={turnAction.busy}
                                  onClick={() => sendTextTurn(reply, 'typed')}
                                  className="min-h-11 cursor-pointer rounded-xl border border-border bg-muted/25 px-3 py-2 text-left text-xs text-foreground transition-colors hover:bg-muted"
                                >
                                  {reply}
                                </button>
                              ))}
                            </div>
                          </PopoverContent>
                        </Popover>

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={turnAction.busy}
                          data-testid="conversation-rescue-btn"
                          onClick={() => sendTextTurn(RESCUE_MESSAGE_TEXT, 'typed')}
                        >
                          <IconHelpCircle
                            data-icon="inline-start"
                            stroke={1.75}
                            aria-hidden="true"
                          />
                          <span>Bí ý? Nói "dịch giúp"</span>
                        </Button>
                      </div>

                      <div className="flex flex-col items-center gap-1">
                        <Button
                          type="button"
                          size="icon"
                          variant={isRecording ? 'destructive' : 'default'}
                          className={cn(
                            'size-14 rounded-full shadow-md transition-colors',
                            isRecording && 'ring-4 ring-destructive/25',
                          )}
                          aria-label={isRecording ? 'Dừng ghi âm và gửi' : 'Nhấn để nói với AI'}
                          disabled={turnAction.busy}
                          onClick={handleToggleMicrophone}
                        >
                          {isRecording ? (
                            <IconPlayerStop stroke={2} aria-hidden="true" />
                          ) : (
                            <IconMicrophone stroke={2} aria-hidden="true" />
                          )}
                        </Button>
                        <span
                          className="text-[11px] font-medium text-muted-foreground"
                          data-testid="spacebar-ptt-hint"
                        >
                          {turnAction.busy
                            ? 'Đang trả lời…'
                            : isRecording
                              ? 'Đang nghe… nhấn Space để dừng'
                              : 'Nhấn Space hoặc micro để nói'}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant={showTextComposer ? 'secondary' : 'outline'}
                          size="sm"
                          onClick={() => setShowTextComposer((v) => !v)}
                        >
                          <IconKeyboard data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                          Gõ
                        </Button>
                        <Button
                          type="button"
                          variant={autoReadAi ? 'secondary' : 'outline'}
                          size="icon"
                          aria-pressed={autoReadAi}
                          aria-label={autoReadAi ? 'Tắt tự đọc câu AI' : 'Bật tự đọc câu AI'}
                          title={autoReadAi ? 'Đang tự đọc câu AI' : 'Bật tự đọc câu AI'}
                          onClick={() => setAutoReadAi((v) => !v)}
                        >
                          {autoReadAi ? (
                            <IconVolume stroke={1.75} aria-hidden="true" />
                          ) : (
                            <IconVolumeOff stroke={1.75} aria-hidden="true" />
                          )}
                        </Button>
                      </div>
                    </div>

                    {showTextComposer && (
                      <form
                        className="flex items-center gap-2 pt-1"
                        onSubmit={(e) => {
                          e.preventDefault();
                          sendTextTurn(typedDraft, 'typed');
                        }}
                      >
                        <label htmlFor={textInputId} className="sr-only">
                          Nhập câu trả lời tiếng Anh
                        </label>
                        <Input
                          id={textInputId}
                          value={typedDraft}
                          onChange={(e) => setTypedDraft(e.target.value)}
                          placeholder="Nhập tiếng Anh…"
                          maxLength={2000}
                        />
                        <Button
                          type="submit"
                          disabled={turnAction.busy || typedDraft.trim().length === 0}
                        >
                          <IconSend data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                          Gửi
                        </Button>
                      </form>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Completed Debrief Card */}
            {activeConv.status === 'completed' && activeConv.summary_payload && (
              <div
                className="flex flex-col gap-4 rounded-2xl border border-status-success-border bg-status-success-bg/35 p-4 sm:p-5"
                data-testid="conversation-debrief-card"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="m-0 text-xs font-semibold text-status-success-fg">Tổng kết</p>
                    <p className="mt-0.5 mb-0 text-lg font-bold text-foreground tabular-nums">
                      {activeConv.summary_payload.estimated_score}/
                      {activeConv.summary_payload.scale_max} {activeConv.summary_payload.unit_label}{' '}
                      ({activeConv.summary_payload.cefr_level})
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="success">
                      +{activeConv.summary_payload.created_review_cards_count} thẻ ôn tập
                    </Badge>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        Boolean(activeConv.shared_with_teacher_at) || sharingId === activeConv.id
                      }
                      data-testid="debrief-share-teacher-btn"
                      onClick={() => handleShareWithTeacher(activeConv)}
                    >
                      {activeConv.shared_with_teacher_at ? (
                        <IconCheck data-icon="inline-start" stroke={1.8} aria-hidden="true" />
                      ) : (
                        <IconShare data-icon="inline-start" stroke={1.8} aria-hidden="true" />
                      )}
                      <span>
                        {activeConv.shared_with_teacher_at
                          ? 'Đã gửi giáo viên 1–1'
                          : sharingId === activeConv.id
                            ? 'Đang gửi…'
                            : 'Gửi lỗi cho giáo viên 1–1'}
                      </span>
                    </Button>
                  </div>
                </div>

                <p className="m-0 text-sm text-foreground">
                  {activeConv.summary_payload.overall_comment_vi}
                </p>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-border bg-card p-3.5 text-xs">
                    <p className="m-0 font-semibold text-foreground">Tốt</p>
                    <ul className="mt-1.5 mb-0 flex list-disc flex-col gap-1 pl-4 text-muted-foreground">
                      {activeConv.summary_payload.strengths.map((st, idx) => (
                        <li key={idx}>{st}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-border bg-card p-3.5 text-xs">
                    <p className="m-0 font-semibold text-foreground">Cần sửa</p>
                    {activeConv.summary_payload.errors.length === 0 ? (
                      <p className="mt-1.5 mb-0 text-muted-foreground">Không có lỗi đáng chú ý.</p>
                    ) : (
                      <ul className="mt-1.5 mb-0 flex flex-col gap-1.5">
                        {activeConv.summary_payload.errors.map((err, idx) => (
                          <li key={idx} className="text-muted-foreground">
                            <span className="font-medium text-status-success-fg">
                              {err.corrected_expression}
                            </span>
                            : {err.explanation}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <p className="m-0 text-xs font-medium text-muted-foreground">
                    Tiếp theo: {activeConv.summary_payload.next_focus_vi}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button asChild variant="outline" size="sm">
                      <Link to={`/student/nang-luc?ho-so=${encodeURIComponent(enrollmentId)}`}>
                        Bản đồ tri thức
                        <IconArrowUpRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
                      </Link>
                    </Button>
                    <Button type="button" size="sm" onClick={() => setActiveConv(null)}>
                      Phiên mới
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
