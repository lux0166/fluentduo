import { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconBookmarkPlus,
  IconCheck,
  IconHeadphones,
  IconPlayerPlay,
  IconPlayerStop,
  IconVolume,
} from '@tabler/icons-react';
import { AI_REQUEST_TIMEOUT_MS, request, useAction } from './api';
import type { Output } from './api';
import { errorMessage } from './copy';
import { PracticeCardEditor } from './practice-card-editor';
import type { CardEditorInitial, PlanGoalOption } from './practice-card-editor';
import { Empty, Notice } from './ui';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

type PracticeSession = Output<'/api/v1/ai-practice/sessions/{id}'>;
type PracticeAttempt = PracticeSession['attempts'][number];
type AttemptSubmitResponse = Output<'/api/v1/ai-practice/sessions/{id}/attempts', 'post', 201>;
type ListeningAudioResponse = Output<'/api/v1/ai-practice/sessions/{id}/audio'>;
type OptionKey = 'A' | 'B' | 'C' | 'D';

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/ogg',
  'audio/webm',
  'audio/mp4',
  'audio/aac',
  'audio/flac',
]);

export function sanitizeAudioMimeType(mimeType: string): string {
  const base = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!ALLOWED_AUDIO_MIMES.has(base)) {
    throw new Error('Định dạng âm thanh không được hỗ trợ.');
  }
  return base;
}

function base64ToBlobUrl(base64: string, mimeType: string): string {
  const safeMime = sanitizeAudioMimeType(mimeType);
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return URL.createObjectURL(new Blob([bytes], { type: safeMime }));
}

const LISTENING_WAVE_BARS = [
  28, 52, 74, 44, 88, 66, 38, 92, 60, 48, 82, 54, 34, 78, 64, 46, 90, 58, 36, 70, 50, 84, 42, 62,
  72, 48, 80, 56,
] as const;

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function formatDeltaBadge(
  delta: number | null,
  unitLabel: string,
): {
  text: string;
  tone: 'positive' | 'neutral' | 'negative';
} | null {
  if (delta === null) return null;
  if (delta > 0) {
    return { text: `+${delta} ${unitLabel} so với lượt trước`, tone: 'positive' };
  }
  if (delta < 0) {
    return { text: `${delta} ${unitLabel} so với lượt trước`, tone: 'negative' };
  }
  return { text: `Giữ nguyên (${delta} ${unitLabel}) so với lượt trước`, tone: 'neutral' };
}

export function PracticeListeningWorkspace({
  session,
  audioMode = 'browser_only',
  isVisible = true,
  onSessionUpdated,
  canSaveVocab = false,
  planGoals = [],
  onCardSaved,
}: {
  session: PracticeSession;
  audioMode?: 'browser_only' | 'provider_audio';
  isVisible?: boolean;
  onSessionUpdated: (next: PracticeSession) => void;
  canSaveVocab?: boolean;
  planGoals?: readonly PlanGoalOption[];
  onCardSaved?: () => void;
}) {
  const prompt = session.prompt_payload?.skill === 'listening' ? session.prompt_payload : null;
  const attempts = useMemo(
    () => [...session.attempts].sort((a, b) => a.attempt_number - b.attempt_number),
    [session.attempts],
  );
  const latestAttempt = attempts[attempts.length - 1];
  const [viewedAttemptNum, setViewedAttemptNum] = useState<number | null>(
    latestAttempt?.attempt_number ?? null,
  );
  const [answers, setAnswers] = useState<Record<string, OptionKey>>({});
  const [localNotice, setLocalNotice] = useState('');
  const [playbackRate, setPlaybackRate] = useState<0.75 | 0.85 | 1.0 | 1.2>(1.0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playCount, setPlayCount] = useState(0);
  const [activeSegmentIdx, setActiveSegmentIdx] = useState<number | null>(null);
  const [rightView, setRightView] = useState<'questions' | 'transcript'>('questions');
  const [audioCurrentSec, setAudioCurrentSec] = useState(0);
  const [audioDurationSec, setAudioDurationSec] = useState(0);
  const [saveCardInitial, setSaveCardInitial] = useState<CardEditorInitial | null>(null);
  const [serverAudio, setServerAudio] = useState<{
    url: string;
    durationSeconds: number;
    providerName: ListeningAudioResponse['provider_name'];
  } | null>(null);
  const [serverAudioLoading, setServerAudioLoading] = useState(false);
  const [serverAudioError, setServerAudioError] = useState('');
  const [serverAudioFallbackNote, setServerAudioFallbackNote] = useState('');
  const playbackTimerRef = useRef<number | null>(null);
  const startWatchdogRef = useRef<number | null>(null);
  const playbackGenRef = useRef(0);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const playbackRequestRef = useRef<AbortController | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const serverAudioUrlRef = useRef<string | null>(null);
  const wasVisibleRef = useRef(isVisible);

  const submitAction = useAction();
  const completeAction = useAction();

  const ttsSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function';

  function clearPlaybackTimers() {
    if (playbackTimerRef.current !== null) {
      window.clearTimeout(playbackTimerRef.current);
      playbackTimerRef.current = null;
    }
    if (startWatchdogRef.current !== null) {
      window.clearTimeout(startWatchdogRef.current);
      startWatchdogRef.current = null;
    }
  }

  function stopPlayback() {
    playbackGenRef.current += 1;
    playbackRequestRef.current?.abort();
    playbackRequestRef.current = null;
    setServerAudioLoading(false);
    clearPlaybackTimers();
    utteranceRef.current = null;
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser speechSynthesis cancellation errors
      }
    }
    setIsPlaying(false);
    setActiveSegmentIdx(null);
  }

  useEffect(() => {
    stopPlayback();
    setAnswers({});
    setLocalNotice('');
    setPlayCount(0);
    setRightView('questions');
    setAudioCurrentSec(0);
    setAudioDurationSec(0);
    setSaveCardInitial(null);
    setServerAudioError('');
    setServerAudioFallbackNote('');
    setServerAudioLoading(false);
    if (serverAudioUrlRef.current) {
      URL.revokeObjectURL(serverAudioUrlRef.current);
      serverAudioUrlRef.current = null;
    }
    setServerAudio(null);
    setViewedAttemptNum(latestAttempt?.attempt_number ?? null);
    return () => {
      stopPlayback();
      if (serverAudioUrlRef.current) {
        URL.revokeObjectURL(serverAudioUrlRef.current);
        serverAudioUrlRef.current = null;
      }
    };
  }, [session.id]);

  useEffect(() => {
    const wasVisible = wasVisibleRef.current;
    wasVisibleRef.current = isVisible;
    if (!wasVisible || isVisible) return;
    const hasActivePlayback =
      isPlaying ||
      playbackRequestRef.current !== null ||
      utteranceRef.current !== null ||
      Boolean(audioElRef.current && !audioElRef.current.paused);
    if (hasActivePlayback) {
      stopPlayback();
    }
  }, [isVisible]);

  useEffect(() => {
    if (audioElRef.current) {
      audioElRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  useEffect(() => {
    if (latestAttempt) {
      setViewedAttemptNum(latestAttempt.attempt_number);
    }
  }, [latestAttempt?.id]);

  if (!prompt) {
    return (
      <Empty>
        {session.status === 'queued'
          ? 'Hệ thống đang chuẩn bị bài nghe và câu hỏi luyện tập…'
          : session.status === 'expired'
            ? 'Phiên luyện Nghe này đã hết hạn (quá 7 ngày). Hãy tạo phiên mới để tiếp tục luyện tập.'
            : 'Không tìm thấy nội dung bài nghe cho phiên này.'}
      </Empty>
    );
  }

  const totalSegmentsCount = prompt.segment_count ?? prompt.segments.length;

  const viewedAttempt: PracticeAttempt | undefined =
    attempts.find((a) => a.attempt_number === viewedAttemptNum) ?? latestAttempt;
  const viewedFeedback =
    viewedAttempt?.ai_feedback_payload?.kind === 'listening_feedback'
      ? viewedAttempt.ai_feedback_payload
      : null;

  const hasSucceededAttempt = attempts.some((a) => a.status === 'succeeded');
  const canSubmitAttempt =
    (session.status === 'ready' || session.status === 'in_progress') && attempts.length < 3;
  const canComplete = session.status === 'in_progress' && hasSucceededAttempt;

  const answeredCount = prompt.questions.filter((q) => Boolean(answers[q.question_id])).length;
  const allAnswered = prompt.questions.length > 0 && answeredCount === prompt.questions.length;

  const revealedAudioScript = viewedFeedback?.audio_script ?? prompt.audio_script ?? null;
  const canViewTranscriptTab = Boolean(revealedAudioScript || hasSucceededAttempt);

  async function startServerAudioPlayback(startSegmentIndex = 0) {
    if (!prompt || serverAudioLoading) return;
    stopPlayback();
    const gen = playbackGenRef.current;
    const playback = new AbortController();
    playbackRequestRef.current = playback;
    setServerAudioError('');
    setServerAudioFallbackNote('');
    let audioUrl = serverAudio?.url ?? null;
    let knownDuration = serverAudio?.durationSeconds ?? 0;

    if (!audioUrl) {
      setServerAudioLoading(true);
      try {
        const res = await request<ListeningAudioResponse>(
          `/ai-practice/sessions/${encodeURIComponent(session.id)}/audio`,
          { signal: playback.signal, timeoutMs: AI_REQUEST_TIMEOUT_MS },
        );
        if (playback.signal.aborted || playbackGenRef.current !== gen) {
          return;
        }
        const url = base64ToBlobUrl(res.audio_base64, res.mime_type);
        if (serverAudioUrlRef.current) {
          URL.revokeObjectURL(serverAudioUrlRef.current);
        }
        serverAudioUrlRef.current = url;
        knownDuration = res.duration_seconds;
        setAudioDurationSec(res.duration_seconds);
        setServerAudio({
          url,
          durationSeconds: res.duration_seconds,
          providerName: res.provider_name,
        });
        audioUrl = url;
      } catch (caught) {
        if (!playback.signal.aborted && playbackGenRef.current === gen) {
          if (ttsSupported && prompt.segments.length > 0) {
            setServerAudioLoading(false);
            setServerAudioFallbackNote(
              'Âm thanh máy chủ tạm bận, đang phát bằng giọng đọc trình duyệt.',
            );
            startBrowserPlayback(startSegmentIndex);
            return;
          }
          setServerAudioError(errorMessage(caught));
        }
        return;
      } finally {
        if (!playback.signal.aborted && playbackGenRef.current === gen) {
          setServerAudioLoading(false);
        }
      }
    }

    if (playback.signal.aborted || playbackGenRef.current !== gen) return;
    setPlayCount((c) => c + 1);
    setIsPlaying(true);
    if (prompt.segments.length > 0) {
      setActiveSegmentIdx(Math.max(0, Math.min(startSegmentIndex, prompt.segments.length - 1)));
    }

    playbackTimerRef.current = window.setTimeout(() => {
      playbackTimerRef.current = null;
      if (playback.signal.aborted || playbackGenRef.current !== gen) return;
      const el = audioElRef.current;
      if (!el || !audioUrl) {
        setIsPlaying(false);
        return;
      }
      el.playbackRate = playbackRate;
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : knownDuration;
      const targetTime =
        startSegmentIndex > 0 && totalSegmentsCount > 0 && dur > 0
          ? (startSegmentIndex / totalSegmentsCount) * dur
          : 0;
      el.currentTime = targetTime;
      setAudioCurrentSec(targetTime);
      void el.play().catch(() => {
        // Headless browsers or autoplay policies may block programmatic play; native <audio controls> remains available
        if (!playback.signal.aborted && playbackGenRef.current === gen) {
          setIsPlaying(false);
        }
      });
    }, 0);
  }

  function startBrowserPlayback(startSegmentIndex = 0) {
    if (!prompt) return;
    stopPlayback();
    setIsPlaying(true);
    setPlayCount((c) => c + 1);
    const segments = prompt.segments;
    const initialIdx =
      segments.length > 0 ? Math.max(0, Math.min(startSegmentIndex, segments.length - 1)) : 0;
    setActiveSegmentIdx(initialIdx);

    const gen = playbackGenRef.current;
    if (ttsSupported && segments.length > 0) {
      try {
        const allVoices = window.speechSynthesis.getVoices?.() ?? [];
        const enVoices = allVoices.filter((v) => v.lang.toLowerCase().startsWith('en'));
        const speakerIndexMap = new Map<string, number>();
        for (const seg of segments) {
          if (!speakerIndexMap.has(seg.speaker_label)) {
            speakerIndexMap.set(seg.speaker_label, speakerIndexMap.size);
          }
        }

        let idx = initialIdx;
        const speakNext = () => {
          if (playbackGenRef.current !== gen) return;
          clearPlaybackTimers();
          const seg = segments[idx];
          if (!seg) {
            setIsPlaying(false);
            setActiveSegmentIdx(null);
            return;
          }
          setActiveSegmentIdx(idx);
          const speakerIdx = speakerIndexMap.get(seg.speaker_label) ?? 0;
          const utterance = new window.SpeechSynthesisUtterance(seg.text);
          utterance.lang = 'en-US';
          utterance.rate = playbackRate;
          if (enVoices.length >= 2) {
            utterance.voice = enVoices[speakerIdx % enVoices.length] ?? null;
          } else {
            if (enVoices[0]) utterance.voice = enVoices[0];
            utterance.pitch = speakerIdx % 2 === 0 ? 1.0 : 1.12;
          }

          let started = false;
          let settled = false;
          const detachUtterance = () => {
            utterance.onstart = null;
            utterance.onend = null;
            utterance.onerror = null;
          };
          const settleAndAdvance = (fromTimeout: boolean) => {
            if (settled || playbackGenRef.current !== gen) return;
            settled = true;
            detachUtterance();
            clearPlaybackTimers();
            if (fromTimeout) {
              utteranceRef.current = null;
              try {
                window.speechSynthesis.cancel();
              } catch {
                // Ignore browser speechSynthesis cancellation errors
              }
            }
            idx += 1;
            if (idx < segments.length) {
              speakNext();
            } else {
              utteranceRef.current = null;
              setIsPlaying(false);
              setActiveSegmentIdx(null);
            }
          };

          utterance.onstart = () => {
            if (settled || playbackGenRef.current !== gen) return;
            started = true;
            if (startWatchdogRef.current !== null) {
              window.clearTimeout(startWatchdogRef.current);
              startWatchdogRef.current = null;
            }
            const estimatedMs = Math.max(
              15000,
              Math.round(((seg.text.length / 8) * 1000) / playbackRate) + 10000,
            );
            playbackTimerRef.current = window.setTimeout(() => {
              settleAndAdvance(true);
            }, estimatedMs);
          };
          utterance.onend = () => {
            settleAndAdvance(false);
          };
          utterance.onerror = () => {
            if (settled || playbackGenRef.current !== gen) return;
            settled = true;
            detachUtterance();
            clearPlaybackTimers();
            utteranceRef.current = null;
            setIsPlaying(false);
            setActiveSegmentIdx(null);
          };

          // Watchdog if headless browser speechSynthesis never fires onstart
          startWatchdogRef.current = window.setTimeout(() => {
            if (settled || playbackGenRef.current !== gen || started) return;
            settled = true;
            detachUtterance();
            utteranceRef.current = null;
            try {
              window.speechSynthesis.cancel();
            } catch {
              // Ignore
            }
            setIsPlaying(false);
            setActiveSegmentIdx(null);
          }, 3500);

          utteranceRef.current = utterance;
          window.speechSynthesis.speak(utterance);
        };
        speakNext();
        return;
      } catch {
        // Fallback to simulated timer below
      }
    }

    playbackTimerRef.current = window.setTimeout(() => {
      if (playbackGenRef.current !== gen) return;
      setIsPlaying(false);
      setActiveSegmentIdx(null);
    }, 1200);
  }

  function startPlayback(startSegmentIndex = 0) {
    if (!prompt) return;
    if (audioMode === 'provider_audio') {
      void startServerAudioPlayback(startSegmentIndex);
      return;
    }
    startBrowserPlayback(startSegmentIndex);
  }

  function seekRelative(deltaSec: number) {
    if (!prompt) return;
    if (audioMode === 'provider_audio' && audioElRef.current) {
      const el = audioElRef.current;
      const dur =
        Number.isFinite(el.duration) && el.duration > 0
          ? el.duration
          : (serverAudio?.durationSeconds ?? 0);
      const next = Math.max(
        0,
        Math.min(dur > 0 ? dur : el.currentTime + deltaSec, el.currentTime + deltaSec),
      );
      el.currentTime = next;
      setAudioCurrentSec(next);
      return;
    }
    if (prompt.segments.length === 0) return;
    const currentIdx = activeSegmentIdx ?? 0;
    const nextIdx = Math.max(
      0,
      Math.min(prompt.segments.length - 1, currentIdx + (deltaSec < 0 ? -1 : 1)),
    );
    if (isPlaying) {
      startPlayback(nextIdx);
    } else {
      setActiveSegmentIdx(nextIdx);
    }
  }

  function handleSelect(questionId: string, key: OptionKey) {
    setAnswers((prev) => ({ ...prev, [questionId]: key }));
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!prompt || !allAnswered || !canSubmitAttempt) return;
    stopPlayback();
    setLocalNotice('');
    const payload = {
      answers: prompt.questions.map((q) => ({
        question_id: q.question_id,
        selected_option: answers[q.question_id] as OptionKey,
      })),
    };
    void submitAction.run(
      async () => {
        const res = await submitAction.send<AttemptSubmitResponse>(
          `/ai-practice/sessions/${encodeURIComponent(session.id)}/attempts`,
          {
            method: 'POST',
            body: payload,
          },
          true,
        );
        onSessionUpdated(res.session);
        setViewedAttemptNum(res.attempt.attempt_number);
        const fb =
          res.attempt.ai_feedback_payload?.kind === 'listening_feedback'
            ? res.attempt.ai_feedback_payload
            : null;
        const scriptUnlocked = Boolean(res.session.status === 'completed' || fb?.audio_script);
        setLocalNotice(
          scriptUnlocked
            ? `Đã chấm lượt ${res.attempt.attempt_number}/3 và mở khóa bản lời thoại (transcript) cùng đáp án chi tiết.`
            : `Đã chấm lượt ${res.attempt.attempt_number}/3. Bạn có thể nghe lại để cải thiện điểm, hoặc bấm Hoàn thành để mở khóa transcript và đáp án đầy đủ.`,
        );
      },
      (caught) => errorMessage(caught),
    );
  }

  function handleComplete() {
    if (!canComplete) return;
    stopPlayback();
    setLocalNotice('');
    void completeAction.run(
      async () => {
        const updated = await completeAction.send<PracticeSession>(
          `/ai-practice/sessions/${encodeURIComponent(session.id)}/complete`,
          {
            method: 'POST',
            body: {},
          },
          true,
        );
        onSessionUpdated(updated);
        setLocalNotice('Đã hoàn thành phiên luyện Nghe và mở khóa lời thoại cùng đáp án đầy đủ.');
      },
      (caught) => errorMessage(caught),
    );
  }

  const deltaBadge = viewedFeedback
    ? formatDeltaBadge(viewedFeedback.delta_from_previous, viewedFeedback.unit_label)
    : null;
  const estimatedDurationSec =
    audioDurationSec > 0
      ? audioDurationSec
      : (serverAudio?.durationSeconds ?? Math.max(15, prompt.segments.length * 18));
  const displayCurrentSec =
    audioCurrentSec > 0
      ? audioCurrentSec
      : activeSegmentIdx !== null && prompt.segments.length > 0
        ? Math.round(((activeSegmentIdx + 1) / prompt.segments.length) * estimatedDurationSec)
        : 0;
  const waveProgressRatio =
    estimatedDurationSec > 0
      ? Math.min(1, displayCurrentSec / estimatedDurationSec)
      : playCount > 0
        ? 0.45
        : 0;
  const waveLitCount = Math.round(waveProgressRatio * LISTENING_WAVE_BARS.length);

  return (
    <div className="practice-writing-layout" data-testid="practice-listening-workspace">
      {localNotice && <Notice>{localNotice}</Notice>}
      {submitAction.error && <Notice error>{submitAction.error}</Notice>}
      {completeAction.error && <Notice error>{completeAction.error}</Notice>}

      <div className="learner-fleet-canvas-grid">
        <div className="learner-canvas-span-5 lg:sticky lg:top-4 lg:self-start">
          <section
            className="fleet-canvas-card"
            aria-label="Trình phát bài nghe AI"
            data-testid="listening-audio-player"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <IconHeadphones size={18} stroke={1.8} aria-hidden="true" />
                <h3 className="m-0 truncate text-sm font-semibold text-foreground">
                  {prompt.scenario_title}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {audioMode === 'browser_only' && (
                  <span className="pill" data-testid="listening-audio-source-badge">
                    Audio mẫu · Giọng đọc trình duyệt
                  </span>
                )}
                <span className="text-xs font-semibold text-status-warning-fg tabular-nums">
                  {formatClock(displayCurrentSec)} / {formatClock(estimatedDurationSec)}
                </span>
              </div>
            </div>

            <div className="fleet-wave-shell" aria-hidden="true">
              {LISTENING_WAVE_BARS.map((height, idx) => (
                <span
                  key={idx}
                  className={cn(
                    'flex-1 rounded-full transition-colors',
                    idx < waveLitCount
                      ? 'bg-[color:var(--learner-teal)]'
                      : 'bg-[color:var(--learner-dot-inactive)]',
                  )}
                  style={{ height: `${height}%` }}
                />
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                className="fleet-pill-btn"
                aria-label="Tua lùi 5 giây"
                onClick={() => seekRelative(-5)}
              >
                -5s
              </button>

              {!isPlaying ? (
                <Button
                  type="button"
                  disabled={serverAudioLoading}
                  onClick={() => startPlayback(0)}
                  data-testid="listening-play-btn"
                  className="rounded-full"
                >
                  <IconPlayerPlay data-icon="inline-start" aria-hidden="true" />
                  <span>
                    {serverAudioLoading
                      ? 'Đang tải âm thanh máy chủ…'
                      : playCount > 0
                        ? 'Nghe lại đoạn hội thoại'
                        : 'Phát bài nghe'}
                  </span>
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-full"
                  onClick={stopPlayback}
                  data-testid="listening-stop-btn"
                >
                  <IconPlayerStop data-icon="inline-start" aria-hidden="true" />
                  <span>Dừng phát</span>
                </Button>
              )}

              <button
                type="button"
                className="fleet-pill-btn"
                aria-label="Tua tới 5 giây"
                onClick={() => seekRelative(5)}
              >
                +5s
              </button>
            </div>

            <div className="practice-speed-group" role="group" aria-label="Tốc độ phát giọng đọc">
              <Button
                type="button"
                variant={playbackRate === 0.75 ? 'secondary' : 'outline'}
                className={playbackRate === 0.75 ? 'active-speed rounded-full' : 'rounded-full'}
                aria-pressed={playbackRate === 0.75}
                onClick={() => setPlaybackRate(0.75)}
              >
                0.75x
              </Button>
              <Button
                type="button"
                variant={playbackRate === 0.85 ? 'secondary' : 'outline'}
                className={playbackRate === 0.85 ? 'active-speed rounded-full' : 'rounded-full'}
                aria-pressed={playbackRate === 0.85}
                onClick={() => setPlaybackRate(0.85)}
              >
                0.85x (Chậm rõ)
              </Button>
              <Button
                type="button"
                variant={playbackRate === 1.0 ? 'secondary' : 'outline'}
                className={playbackRate === 1.0 ? 'active-speed rounded-full' : 'rounded-full'}
                aria-pressed={playbackRate === 1.0}
                onClick={() => setPlaybackRate(1.0)}
              >
                1.0x (Chuẩn)
              </Button>
              <Button
                type="button"
                variant={playbackRate === 1.2 ? 'secondary' : 'outline'}
                className={playbackRate === 1.2 ? 'active-speed rounded-full' : 'rounded-full'}
                aria-pressed={playbackRate === 1.2}
                onClick={() => setPlaybackRate(1.2)}
              >
                1.2x
              </Button>
            </div>

            {prompt.segments.length > 0 && (
              <div className="flex flex-col gap-1.5" aria-label="Mốc lượt thoại bài nghe">
                {prompt.segments.map((seg, idx) => {
                  const isCurrent = activeSegmentIdx === idx;
                  return (
                    <button
                      key={`${seg.speaker_label}-${idx}`}
                      type="button"
                      onClick={() => startPlayback(idx)}
                      className={cn(
                        'flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                        isCurrent
                          ? 'border-[color:var(--learner-teal)] bg-[color:var(--learner-teal-soft)] font-semibold text-[color:var(--learner-accent-ink)]'
                          : 'border-border bg-[color:var(--learner-panel-bg)] text-foreground hover:bg-muted/60',
                      )}
                    >
                      <span>
                        Lượt {idx + 1} · {seg.speaker_label}
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        {isCurrent ? 'Đang phát' : `#${idx + 1}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="practice-badge-row">
              <span className="pill">
                {audioMode === 'provider_audio'
                  ? 'Âm thanh máy chủ (WAV)'
                  : 'Giọng đọc trình duyệt'}
              </span>
              <span className="pill">Đã phát: {playCount} lần</span>
              <span className="pill">Tốc độ: {playbackRate}x</span>
              {serverAudio && (
                <span className="pill">Thời lượng: {serverAudio.durationSeconds}s</span>
              )}
              {session.status === 'completed' && (
                <span className="pill positive">Đã hoàn thành</span>
              )}
            </div>

            {serverAudioFallbackNote && <Notice tone="info">{serverAudioFallbackNote}</Notice>}
            {serverAudioError && <Notice error>{serverAudioError}</Notice>}

            {audioMode === 'provider_audio' && serverAudio && (
              <div>
                <audio
                  ref={audioElRef}
                  controls
                  src={serverAudio.url}
                  data-testid="listening-server-audio"
                  onLoadedMetadata={(e) => {
                    const d = e.currentTarget.duration;
                    if (Number.isFinite(d) && d > 0) setAudioDurationSec(d);
                  }}
                  onTimeUpdate={(e) => setAudioCurrentSec(e.currentTarget.currentTime)}
                  onEnded={() => setIsPlaying(false)}
                  onPause={() => setIsPlaying(false)}
                  onPlay={() => setIsPlaying(true)}
                  style={{ width: '100%' }}
                />
              </div>
            )}

            {isPlaying && activeSegmentIdx !== null && prompt.segments[activeSegmentIdx] && (
              <div className="practice-audio-live-status" role="status">
                <IconVolume size={18} aria-hidden="true" />
                <span>
                  Đang phát lượt thoại {activeSegmentIdx + 1}/{prompt.segments.length} (
                  {prompt.segments[activeSegmentIdx].speaker_label})…
                </span>
              </div>
            )}
          </section>

          <section className="fleet-canvas-card" aria-label="Từ khóa gợi ý">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-sm font-semibold text-foreground">Từ khóa gợi ý</strong>
              {canSaveVocab && (
                <button
                  type="button"
                  className="fleet-pill-btn"
                  onClick={() =>
                    setSaveCardInitial({
                      skill: 'listening',
                      category: 'vocabulary',
                      prompt_front: prompt.scenario_title.slice(0, 120),
                      learning_plan_item_id: session.focus_goal_id,
                    })
                  }
                >
                  <IconBookmarkPlus size={15} stroke={1.75} aria-hidden="true" />
                  <span>+ Lưu vào sổ từ</span>
                </button>
              )}
            </div>
            <p className="m-0 text-xs leading-relaxed text-muted-foreground">
              {prompt.context_preview}
            </p>
          </section>
        </div>

        <div className="learner-canvas-span-7">
          <div className="fleet-canvas-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-base font-semibold text-foreground">
                Nghe hiểu và trả lời
              </strong>
              <div className="fleet-segmented" role="group" aria-label="Chế độ xem bài nghe">
                <button
                  type="button"
                  className="fleet-segmented-btn"
                  aria-pressed={!canViewTranscriptTab || rightView === 'questions'}
                  onClick={() => setRightView('questions')}
                >
                  Trả lời
                </button>
                {canViewTranscriptTab && (
                  <button
                    type="button"
                    className="fleet-segmented-btn"
                    aria-pressed={rightView === 'transcript'}
                    onClick={() => setRightView('transcript')}
                  >
                    Transcript
                  </button>
                )}
              </div>
            </div>

            {revealedAudioScript ? (
              <article
                className="fleet-row-wrap flex flex-col gap-2"
                aria-label="Lời thoại đầy đủ (Transcript)"
                data-testid="listening-transcript-revealed"
              >
                <div className="practice-badge-row">
                  <IconVolume size={18} aria-hidden="true" />
                  <strong className="text-sm font-semibold text-foreground">
                    Lời thoại đầy đủ (Transcript mở khóa sau khi nộp bài)
                  </strong>
                </div>
                <p className="practice-passage-text">{revealedAudioScript}</p>
              </article>
            ) : (
              canViewTranscriptTab &&
              rightView === 'transcript' && (
                <p className="m-0 rounded-xl border border-dashed border-border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
                  Lời thoại nguyên văn (transcript) và đáp án các câu chưa đúng đang được ẩn trong
                  lúc làm bài để đảm bảo tính khách quan; sẽ tự động mở khóa khi bạn đúng toàn bộ,
                  hoàn tất lượt cuối (3/3) hoặc bấm Hoàn thành phiên.
                </p>
              )
            )}

            {(!canViewTranscriptTab || rightView === 'questions' || !revealedAudioScript) && (
              <form className="practice-question-list" onSubmit={handleSubmit}>
                {prompt.questions.map((question, idx) => {
                  const selected = answers[question.question_id];
                  const resultForQuestion = viewedFeedback?.question_results.find(
                    (r) => r.question_id === question.question_id,
                  );
                  const revealedCorrectOption =
                    question.correct_option ?? resultForQuestion?.correct_option ?? null;

                  return (
                    <fieldset key={question.question_id} className="practice-question-card">
                      <legend>
                        Câu {idx + 1}: {question.prompt}
                      </legend>
                      <div className="practice-options-stack">
                        {question.options.map((opt) => {
                          const isPickedInDraft = selected === opt.key;
                          const isPickedInViewed = resultForQuestion?.selected_option === opt.key;
                          const isCorrectOption = revealedCorrectOption === opt.key;
                          const isWrongPick =
                            resultForQuestion && isPickedInViewed && !resultForQuestion.is_correct;
                          const isRightPick =
                            (resultForQuestion &&
                              isPickedInViewed &&
                              resultForQuestion.is_correct) ||
                            isCorrectOption;

                          const stateClass = isRightPick
                            ? ' correct'
                            : isWrongPick
                              ? ' incorrect'
                              : isPickedInDraft
                                ? ' selected'
                                : '';

                          return (
                            <label
                              key={opt.key}
                              className={`practice-option-label${stateClass}`}
                              htmlFor={`listen-q-${session.id}-${question.question_id}-${opt.key}`}
                            >
                              <input
                                id={`listen-q-${session.id}-${question.question_id}-${opt.key}`}
                                type="radio"
                                name={`listen-q-${session.id}-${question.question_id}`}
                                value={opt.key}
                                checked={isPickedInDraft}
                                disabled={!canSubmitAttempt || submitAction.busy}
                                onChange={() => handleSelect(question.question_id, opt.key)}
                              />
                              <span>
                                <strong>{opt.key}.</strong> {opt.text}
                              </span>
                            </label>
                          );
                        })}
                      </div>

                      {(resultForQuestion || question.explanation) && (
                        <div className="practice-question-explanation">
                          <div className="practice-badge-row" style={{ marginBottom: 4 }}>
                            {resultForQuestion && (
                              <span
                                className={cn(
                                  'pill',
                                  resultForQuestion.is_correct ? 'positive' : 'danger',
                                )}
                              >
                                {resultForQuestion.is_correct ? 'Chính xác' : 'Chưa đúng'} (Bạn
                                chọn: {resultForQuestion.selected_option})
                              </span>
                            )}
                            {revealedCorrectOption && (
                              <span className="pill positive">Đáp án: {revealedCorrectOption}</span>
                            )}
                          </div>
                          <p style={{ margin: 0 }}>
                            {question.explanation ?? resultForQuestion?.explanation}
                          </p>
                        </div>
                      )}
                    </fieldset>
                  );
                })}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {canSubmitAttempt ? (
                      <Button
                        type="submit"
                        disabled={!allAnswered || submitAction.busy}
                        className="rounded-full"
                      >
                        <IconHeadphones data-icon="inline-start" aria-hidden="true" />
                        <span>
                          {submitAction.busy
                            ? 'Đang chấm bài…'
                            : `Nộp bài Nghe (lượt ${attempts.length + 1}/3 · đã chọn ${answeredCount}/${prompt.questions.length})`}
                        </span>
                      </Button>
                    ) : (
                      <span className="muted text-xs">
                        {session.status === 'completed'
                          ? 'Phiên luyện Nghe đã hoàn thành.'
                          : 'Bạn đã sử dụng tối đa 3 lượt trả lời cho bài nghe này.'}
                      </span>
                    )}

                    {canComplete && (
                      <Button
                        type="button"
                        variant="outline"
                        className="rounded-full"
                        disabled={completeAction.busy}
                        onClick={handleComplete}
                      >
                        <IconCheck data-icon="inline-start" aria-hidden="true" />
                        <span>
                          {completeAction.busy
                            ? 'Đang hoàn tất…'
                            : 'Hoàn thành & mở khóa transcript/đáp án'}
                        </span>
                      </Button>
                    )}
                  </div>

                  {viewedFeedback && (
                    <span className="fleet-teal-pill tabular-nums">
                      Đúng {viewedFeedback.correct_count}/{viewedFeedback.total_questions} câu
                    </span>
                  )}
                </div>
              </form>
            )}

            {attempts.length > 0 && (
              <Tabs
                value={String(viewedAttempt?.attempt_number ?? '')}
                onValueChange={(value) => setViewedAttemptNum(Number(value))}
              >
                <TabsList className="practice-attempt-tabs" aria-label="Các lượt nộp bài Nghe">
                  {attempts.map((att) => (
                    <TabsTrigger
                      key={att.id}
                      value={String(att.attempt_number)}
                      className="practice-attempt-tab"
                    >
                      Lượt {att.attempt_number}
                    </TabsTrigger>
                  ))}
                </TabsList>
                {attempts.map((att) => (
                  <TabsContent key={att.id} value={String(att.attempt_number)}>
                    {viewedFeedback && (
                      <section className="ai-score-summary" aria-label="Kết quả lượt làm bài Nghe">
                        <div className="ai-score-highlight">
                          <strong>
                            {viewedFeedback.correct_count}/{viewedFeedback.total_questions} câu đúng
                          </strong>
                          <span>
                            ({viewedFeedback.score_percent}% · {viewedFeedback.rubric_score}{' '}
                            {viewedFeedback.unit_label})
                          </span>
                        </div>
                        {deltaBadge && (
                          <span className={`practice-delta-badge ${deltaBadge.tone}`}>
                            {deltaBadge.text}
                          </span>
                        )}
                        <p style={{ margin: 0, width: '100%' }}>{viewedFeedback.summary}</p>
                      </section>
                    )}
                  </TabsContent>
                ))}
              </Tabs>
            )}
          </div>
        </div>
      </div>

      {saveCardInitial && (
        <PracticeCardEditor
          enrollmentId={session.enrollment_id}
          initial={saveCardInitial}
          planGoals={planGoals}
          onClose={() => setSaveCardInitial(null)}
          onSaved={() => {
            setSaveCardInitial(null);
            setLocalNotice('Đã lưu thẻ vào sổ từ ôn tập.');
            onCardSaved?.();
          }}
        />
      )}
    </div>
  );
}
