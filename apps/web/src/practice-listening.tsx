import { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconCheck,
  IconHeadphones,
  IconPlayerPlay,
  IconPlayerStop,
  IconVolume,
} from '@tabler/icons-react';
import { request, UPLOAD_TIMEOUT_MS, useAction } from './api';
import type { Output } from './api';
import { errorMessage } from './copy';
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

const DIFFICULTY_LABELS: Record<PracticeSession['difficulty_band'], string> = {
  foundation: 'Nền tảng',
  core: 'Trọng tâm',
  stretch: 'Mở rộng',
};

const LISTENING_WAVE_BARS = [
  28, 52, 74, 44, 88, 66, 38, 92, 60, 48, 82, 54, 34, 78, 64, 46, 90, 58, 36, 70, 50, 84, 42, 62,
] as const;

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
}: {
  session: PracticeSession;
  audioMode?: 'browser_only' | 'provider_audio';
  isVisible?: boolean;
  onSessionUpdated: (next: PracticeSession) => void;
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
  const [serverAudio, setServerAudio] = useState<{
    url: string;
    durationSeconds: number;
    providerName: ListeningAudioResponse['provider_name'];
  } | null>(null);
  const [serverAudioLoading, setServerAudioLoading] = useState(false);
  const [serverAudioError, setServerAudioError] = useState('');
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
    setServerAudioError('');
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

  async function startServerAudioPlayback() {
    if (!prompt || serverAudioLoading) return;
    stopPlayback();
    const gen = playbackGenRef.current;
    const playback = new AbortController();
    playbackRequestRef.current = playback;
    setServerAudioError('');
    let audioUrl = serverAudio?.url ?? null;

    if (!audioUrl) {
      setServerAudioLoading(true);
      try {
        const res = await request<ListeningAudioResponse>(
          `/ai-practice/sessions/${encodeURIComponent(session.id)}/audio`,
          { signal: playback.signal, timeoutMs: UPLOAD_TIMEOUT_MS },
        );
        if (playback.signal.aborted || playbackGenRef.current !== gen) {
          return;
        }
        const url = base64ToBlobUrl(res.audio_base64, res.mime_type);
        if (serverAudioUrlRef.current) {
          URL.revokeObjectURL(serverAudioUrlRef.current);
        }
        serverAudioUrlRef.current = url;
        setServerAudio({
          url,
          durationSeconds: res.duration_seconds,
          providerName: res.provider_name,
        });
        audioUrl = url;
      } catch (caught) {
        if (!playback.signal.aborted && playbackGenRef.current === gen) {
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

    playbackTimerRef.current = window.setTimeout(() => {
      playbackTimerRef.current = null;
      if (playback.signal.aborted || playbackGenRef.current !== gen) return;
      const el = audioElRef.current;
      if (!el || !audioUrl) {
        setIsPlaying(false);
        return;
      }
      el.playbackRate = playbackRate;
      el.currentTime = 0;
      void el.play().catch(() => {
        // Headless browsers or autoplay policies may block programmatic play; native <audio controls> remains available
        if (!playback.signal.aborted && playbackGenRef.current === gen) {
          setIsPlaying(false);
        }
      });
    }, 0);
  }

  function startPlayback() {
    if (!prompt) return;
    if (audioMode === 'provider_audio') {
      void startServerAudioPlayback();
      return;
    }
    stopPlayback();
    setIsPlaying(true);
    setPlayCount((c) => c + 1);
    setActiveSegmentIdx(0);

    const segments = prompt.segments;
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

        let idx = 0;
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

  return (
    <div className="practice-writing-layout" data-testid="practice-listening-workspace">
      <div className="practice-workspace-header">
        <div>
          <h3>{prompt.scenario_title}</h3>
          <p className="muted">
            Luyện Nghe · {DIFFICULTY_LABELS[prompt.difficulty_band]} · {prompt.instructions}
          </p>
        </div>
        <div className="practice-badge-row">
          <span className="pill">{session.resolved_rubric.title}</span>
          <span className="pill">Lượt {attempts.length}/3</span>
          {session.status === 'completed' && <span className="pill positive">Đã hoàn thành</span>}
        </div>
      </div>

      {localNotice && <Notice>{localNotice}</Notice>}
      {submitAction.error && <Notice error>{submitAction.error}</Notice>}
      {completeAction.error && <Notice error>{completeAction.error}</Notice>}

      <div className="learner-fleet-canvas-grid">
        <div className="learner-canvas-span-5">
          <section
            className="practice-audio-card"
            aria-label="Trình phát bài nghe AI"
            data-testid="listening-audio-player"
          >
            <div className="practice-workspace-header">
              <div className="practice-badge-row">
                <IconHeadphones size={20} aria-hidden="true" />
                <strong>Trình phát giọng đọc hội thoại ({totalSegmentsCount} lượt thoại)</strong>
              </div>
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
              </div>
            </div>

            <div
              className="flex h-16 items-center gap-1 rounded-xl border border-border bg-[color:var(--learner-panel-bg)] px-3 py-2"
              aria-hidden="true"
            >
              {LISTENING_WAVE_BARS.map((height, idx) => {
                const activeLimit =
                  activeSegmentIdx !== null && totalSegmentsCount > 0
                    ? Math.round(
                        ((activeSegmentIdx + 1) / totalSegmentsCount) * LISTENING_WAVE_BARS.length,
                      )
                    : playCount > 0
                      ? Math.round(LISTENING_WAVE_BARS.length * 0.45)
                      : 0;
                const lit = idx < activeLimit;
                return (
                  <span
                    key={idx}
                    className={cn(
                      'flex-1 rounded-full transition-colors',
                      lit
                        ? 'bg-[color:var(--learner-teal)]'
                        : 'bg-[color:var(--learner-dot-inactive)]',
                    )}
                    style={{ height: `${height}%` }}
                  />
                );
              })}
            </div>

            <p style={{ margin: 0 }}>{prompt.context_preview}</p>

            {serverAudioError && <Notice error>{serverAudioError}</Notice>}

            <div className="practice-audio-controls">
              {!isPlaying ? (
                <Button
                  type="button"
                  disabled={serverAudioLoading}
                  onClick={startPlayback}
                  data-testid="listening-play-btn"
                  className="learner-btn-yellow"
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
                  onClick={stopPlayback}
                  data-testid="listening-stop-btn"
                >
                  <IconPlayerStop data-icon="inline-start" aria-hidden="true" />
                  <span>Dừng phát</span>
                </Button>
              )}

              <div className="practice-speed-group" role="group" aria-label="Tốc độ phát giọng đọc">
                <Button
                  type="button"
                  variant={playbackRate === 0.75 ? 'secondary' : 'outline'}
                  className={playbackRate === 0.75 ? 'active-speed' : undefined}
                  aria-pressed={playbackRate === 0.75}
                  onClick={() => setPlaybackRate(0.75)}
                >
                  0.75x
                </Button>
                <Button
                  type="button"
                  variant={playbackRate === 0.85 ? 'secondary' : 'outline'}
                  className={playbackRate === 0.85 ? 'active-speed' : undefined}
                  aria-pressed={playbackRate === 0.85}
                  onClick={() => setPlaybackRate(0.85)}
                >
                  0.85x (Chậm rõ)
                </Button>
                <Button
                  type="button"
                  variant={playbackRate === 1.0 ? 'secondary' : 'outline'}
                  className={playbackRate === 1.0 ? 'active-speed' : undefined}
                  aria-pressed={playbackRate === 1.0}
                  onClick={() => setPlaybackRate(1.0)}
                >
                  1.0x (Chuẩn)
                </Button>
                <Button
                  type="button"
                  variant={playbackRate === 1.2 ? 'secondary' : 'outline'}
                  className={playbackRate === 1.2 ? 'active-speed' : undefined}
                  aria-pressed={playbackRate === 1.2}
                  onClick={() => setPlaybackRate(1.2)}
                >
                  1.2x
                </Button>
              </div>
            </div>

            {prompt.segments.length > 0 && (
              <div className="flex flex-col gap-1.5" aria-label="Mốc lượt thoại bài nghe">
                {prompt.segments.map((seg, idx) => {
                  const isCurrent = activeSegmentIdx === idx;
                  return (
                    <div
                      key={`${seg.speaker_label}-${idx}`}
                      className={cn(
                        'flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs',
                        isCurrent
                          ? 'border-[color:var(--learner-teal)] bg-[color:var(--learner-teal-soft)] font-semibold text-[color:var(--learner-accent-ink)]'
                          : 'border-border bg-[color:var(--learner-panel-bg)] text-muted-foreground',
                      )}
                    >
                      <span>
                        Lượt {idx + 1} · {seg.speaker_label}
                      </span>
                      <span className="tabular-nums">
                        {isCurrent ? 'Đang phát' : `#${idx + 1}`}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {audioMode === 'provider_audio' && serverAudio && (
              <div>
                <audio
                  ref={audioElRef}
                  controls
                  src={serverAudio.url}
                  data-testid="listening-server-audio"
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

            {!revealedAudioScript && (
              <p className="muted" style={{ margin: 0, fontSize: 'var(--fd-text-xs)' }}>
                Lời thoại nguyên văn (transcript) và đáp án các câu chưa đúng đang được ẩn trong lúc
                làm bài để đảm bảo tính khách quan; sẽ tự động mở khóa khi bạn đúng toàn bộ, hoàn
                tất lượt cuối (3/3) hoặc bấm Hoàn thành phiên.
              </p>
            )}
          </section>
        </div>

        <div className="learner-canvas-span-7">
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

          {revealedAudioScript && (
            <article
              className="practice-passage-card"
              aria-label="Lời thoại đầy đủ (Transcript)"
              data-testid="listening-transcript-revealed"
            >
              <div className="practice-badge-row">
                <IconVolume size={18} aria-hidden="true" />
                <strong>Lời thoại đầy đủ (Transcript mở khóa sau khi nộp bài)</strong>
              </div>
              <p className="practice-passage-text">{revealedAudioScript}</p>
            </article>
          )}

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
                        (resultForQuestion && isPickedInViewed && resultForQuestion.is_correct) ||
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
                            {resultForQuestion.is_correct ? 'Chính xác' : 'Chưa đúng'} (Bạn chọn:{' '}
                            {resultForQuestion.selected_option})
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

            <div className="form-actions flex flex-wrap gap-2">
              {canSubmitAttempt ? (
                <Button
                  type="submit"
                  className="learner-btn-yellow"
                  disabled={!allAnswered || submitAction.busy}
                >
                  <IconHeadphones data-icon="inline-start" aria-hidden="true" />
                  <span>
                    {submitAction.busy
                      ? 'Đang chấm bài…'
                      : `Nộp bài Nghe (lượt ${attempts.length + 1}/3 · đã chọn ${answeredCount}/${prompt.questions.length})`}
                  </span>
                </Button>
              ) : (
                <span className="muted">
                  {session.status === 'completed'
                    ? 'Phiên luyện Nghe đã hoàn thành.'
                    : 'Bạn đã sử dụng tối đa 3 lượt trả lời cho bài nghe này.'}
                </span>
              )}

              {canComplete && (
                <Button
                  type="button"
                  variant="outline"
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
          </form>
        </div>
      </div>
    </div>
  );
}
